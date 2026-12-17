# DNS 服务商实现与上游 2.22 对比报告

- 报告日期：2026-12-11
- 本项目基线：`6ba48ec` 及当前工作区改动
- 上游基线：`netcccyun/dnsmgr`，`/tmp/dnsmgr-upstream`，HEAD `e105817`，最新 tag `2.22`
- 对比范围：22 个 DNS provider 的元数据、方法集、API Action、线路、TTL、备注、过滤、分页、日志、分组
- 代码状态：报告问题已于 2026-12-11 处理，修复与保留项见第 8 节

## 1. 执行摘要

整体一致性较高：22 个 provider 全部存在，8 个能力标志全部一致，配置字段基本一致，必需接口方法齐全，默认线路值一致，ALIAS 支持范围一致。上一轮对齐的火山引擎、京东云、DNSLA、同系统对接、GoEdge、青云、Technitium、百度云、HE.NET、阿里云改动均已复核。

本轮发现 3 个需要优先处理的分页问题：

1. PowerDNS 记录列表完全忽略分页，新记录接口使用服务端分页时会返回整个 Zone。
2. Spaceship 子域名查询返回全量数据，`total` 仍是整 Zone 数量。
3. 青云子域名查询忽略分页，子域名记录超过一页时后续页重复。

功能缺口集中在阿里云：记录分组未实现，`GroupId` 过滤未接入。另有一个跨厂商问题：前端新增记录时把线路固定为 `default`，默认线路不是 `default` 的厂商在用户不手动选择线路时可能提交无效线路。

上述高、中优先级问题及低风险展示差异已在本次处理中修复，状态见第 8 节。

## 2. 对比方法

本轮采用静态代码对比，重点检查以下维度：

- provider 文件与上游 PHP 文件一一对应关系
- 元数据字段：`name/icon/config/remark/status/redirect/log/weight/page/add/sort`
- 方法集：必需方法与可选能力
- API Action、请求路径、请求方法
- 线路列表、默认线路、线路层级
- 最低 TTL
- 备注写入路径
- 列表过滤参数
- 分页语义与本地切片
- 记录 ID 稳定性与安全校验
- 日志、分组、权重、域名别名等扩展能力

辅助验证：

- 腾讯云 EO `ModifyDnsRecords` 通过腾讯云官方文档确认，当前 Pro 使用的批量接口为官方接口。
- 百度云单条记录返回字段通过公开资料无法完全确认，相关差异标记为“待真实账号验证”。

限制：

- 本轮未使用真实厂商账号发起云端写操作。
- 百度云 `getDomainRecordInfo` 的字段差异需要真实账号或抓包确认。
- 线路层级、分组等差异基于代码路径判断。

## 3. 总体一致性结论

### 3.1 已确认一致

| 项目 | 结论 |
|---|---|
| provider 数量 | 22/22 一致 |
| 元数据能力标志 | `remark/status/redirect/log/weight/page/add/sort` 全部一致 |
| 配置字段 | 基本一致；PowerDNS 额外提供 `protocol` |
| 必需方法 | `getError/check/getDomainList/getDomainRecords/getDomainRecordInfo/addDomainRecord/updateDomainRecord/deleteDomainRecord/setDomainRecordStatus/getRecordLine/addDomain` 齐全 |
| 默认线路 | 与上游 `DnsHelper::$line_name` 的 `DEF` 一致 |
| ALIAS 支持 | `aliyun/henet/powerdns/spaceship` 一致 |
| 最低 TTL | 上游返回非 `false` 的厂商均已实现 |
| API Action | 除腾讯云 EO 使用官方批量接口外，其余基本一致 |
| 记录类型校验 | 仅 ALIAS 需要额外校验，范围一致 |

### 3.2 主动设计差异

以下差异来自 Pro 的安全或架构设计，报告将其列为“主动差异”，不计入缺陷：

| 差异 | Pro 行为 | 上游行为 |
|---|---|---|
| PowerDNS 协议 | 默认 HTTPS，可配置 HTTP | 固定 HTTP |
| 腾讯云 EO 更新 | `ModifyDnsRecords` 批量接口 | `ModifyDnsRecord` 单条接口 |
| 阿里云 ESA 更新 | 更新请求包含 `RecordName` | 更新请求缺少 `RecordName` |
| AWS 更新 | 删除旧记录与写入新记录放在同一个 ChangeBatch | 先删后加 |
| AWS 别名记录 | 显示为锁定行，禁止面板编辑/删除 | 直接跳过 |
| 青云记录列表 | 展开为主机下的具体记录 | 返回主机汇总行 |
| Technitium 记录 ID | 使用稳定内容 ID | 使用数组下标 + 缓存 |
| PowerDNS 记录 ID | 使用稳定内容 ID | 使用 rrset/record 下标 |
| Spaceship 记录 ID | base64 JSON，支持值中包含 `|` | `type|name|address|mx` 字符串 |
| 本地化目标地址 | `safeFetchDeploy`/`netGuard` 限制 | 普通 HTTP 请求 |
| 账户级代理 | `AsyncLocalStorage` 注入代理模式 | 每个客户端构造时传入 |

## 4. 详细发现

各问题的处理状态见第 8 节。严重度定义：

- 高：会导致列表、分页、编辑结果明显错误，或核心功能不可用。
- 中：特定场景功能缺失、数据展示不一致，或需要用户额外操作规避。
- 低：展示、兼容性、边界行为差异。

### 4.1 高严重度

#### H-01 PowerDNS 记录列表忽略分页

- 位置：`backend/src/lib/dns/providers/powerdns.ts:125`
- 现象：`getDomainRecords` 接收 `_PageNumber/_PageSize`，但方法体未使用；`powerdns.ts:191` 直接返回全部过滤结果。
- 影响：新记录接口 `/api/domains/:id/records` 使用服务端分页，前端表格为 `remote` 模式。第 1 页会返回整个 Zone，后续页仍返回同一批数据。
- 对比：Baidu、AWS、Namesilo、Henet、Technitium、Dynv6、Qingcloud 都做了本地切片，PowerDNS 是唯一遗漏。
- 建议：在过滤完成后按 `(PageNumber - 1) * PageSize` 与 `PageSize` 切片，`total` 保持过滤后的真实条数。

#### H-02 Spaceship 子域名查询返回全量且 total 错误

- 位置：`backend/src/lib/dns/providers/spaceship.ts:111`
- 现象：`SubDomain` 分支翻页拉全量并过滤，`spaceship.ts:158` 返回 `{ total: total || list.length, list }`。
- 影响：`total` 仍是整 Zone 总数，`list` 未按页切片。子域名记录超过一页时，前端分页页数与实际数据不一致，后续页重复同一批记录。
- 对比：上游同样只拉第一页，但 Pro 已改为全量拉取，分页语义需要同步补齐。
- 建议：子域名分支返回 `total = list.length`，并按 `PageNumber/PageSize` 切片。

### 4.2 中严重度

#### M-01 青云子域名查询忽略分页

- 位置：`backend/src/lib/dns/providers/qingcloud.ts:165`
- 现象：`SubDomain` 分支直接 `return this.getHostRecords(...)`（`qingcloud.ts:178`），没有按 `PageNumber/PageSize` 切片。
- 影响：子域名记录超过一页时，第 1 页显示全部，后续页重复。
- 建议：对 `getHostRecords` 的结果按页切片，并确认 `total` 使用记录数。

#### M-02 阿里云记录分组未实现

- 位置：`backend/src/lib/dns/providers/aliyun.ts:43`、`aliyun.ts:142`
- 现象：`getDomainRecords` 不接收 `GroupId`；代码明确不实现 `getRecordGroups/changeRecordGroup`。
- 影响：阿里云分组筛选、分组列表、批量换组在 Pro 不可用。
- 对比：上游阿里云读取 `groupid` 并下发 `GroupId`，同时提供分组列表和移动分组接口。
- 处理：已按上游使用的 `DescribeRecordGroups/ChangeRecordGroup` 补齐 `GroupId` 过滤、分组列表和换组；账号未开通分组能力时由接口错误透传。

#### M-03 阿里云编辑弹窗中的备注修改不会落库

- 位置：`backend/src/routes/domain.ts:1514`、`backend/src/lib/dns/providers/aliyun.ts:171`
- 现象：更新路由调用 `provider.updateDomainRecord(...)` 后没有调用 `updateDomainRecordRemark`；阿里云 `updateDomainRecord` 的 `Remark` 参数未使用。
- 影响：用户在编辑弹窗中修改备注后保存，阿里云记录备注不会变化。
- 对比：添加路由会在新增后补调备注接口（`routes/domain.ts:1450`），更新路由缺少同样处理。DNSPod、GoEdge、Technitium 等会在 update 内写备注，不受影响。
- 建议：更新路由在 `remark` 发生变化且 provider 提供 `updateDomainRecordRemark` 时补调一次。

#### M-04 前端新增记录默认线路固定为 default

- 位置：`frontend/src/components/RecordTable.vue:203`、`frontend/src/components/RecordTable.vue:594`
- 现象：`form.line` 初始化为 `'default'`。
- 影响：后端 `defaultRecordLine` 只在 line 为空时生效；前端始终发送 `'default'`。Huawei、JDCloud、Qingcloud、BT、DNSLA、TencentEO 等默认线路不是 `'default'` 的厂商，在用户不手动选择线路时可能提交无效线路。
- 不受影响：Aliyun、DNSPod、West、Cloudflare、AliyunESA 因自身有 `'default'` 映射或只判断 `'1'`。
- 建议：新增弹窗加载线路列表后，把 `form.line` 设置为当前 provider 的实际默认线路；或后端在 line 为 `'default'` 且 provider 默认线路不同时做映射。

#### M-05 线路父子层级丢失

- 位置：`backend/src/lib/dns/types.ts:71`
- 现象：Pro 接口固定为 `Record<string, string>`（展示名 -> 线路值），上游统一为 `线路值 -> { name, parent }`。
- 影响：`routes/domain.ts:2324`、`:2377` 只构建 `id -> name`，不保留 `parent`。华为、阿里云、DNSPod、GoEdge、青云、DNSLA、火山、京东云等线路展示全部扁平化。
- 建议：若要完整对齐，需要把接口升级为带 `parent` 的结构，同时调整路由 `lineMap` 和前端线路选择组件。

#### M-06 百度 getDomainRecordInfo 字段假设与上游不同

- 位置：`backend/src/lib/dns/providers/baidu.ts:90`
- 现象：Pro 使用 `r.rr` 作为主机记录；上游使用 `name` 与 `zone_name` 计算相对名称。
- 影响：若百度单条记录接口返回 `name/zone_name` 而没有 `rr`，Pro 编辑时主机记录会为空。
- 状态：待真实账号验证。
- 建议：使用真实百度云账号调用 `GET /v1/dns/zone/{zone}/record?id=...` 抓取返回结构，再决定字段取值。

#### M-07 Spaceship 列表过滤只支持子域名

- 位置：`backend/src/lib/dns/providers/spaceship.ts:111`
- 现象：`_KeyWord` 未使用，`Value/Type` 未处理。
- 影响：新记录接口把 keyword/value/type 交给 provider，provider 忽略后路由不再本地过滤，这些筛选条件无效。
- 对比：上游同样忽略，属于继承限制。
- 建议：在 `rawItems` 映射为 `RecordInfo` 后补本地过滤。

#### M-08 京东云列表过滤只支持关键字/子域名

- 位置：`backend/src/lib/dns/providers/jdcloud.ts:45`
- 现象：`_Value/_Type/_Line/_Status` 均未使用，仅用 `search` 处理 `SubDomain/KeyWord`。
- 影响：记录值、类型、线路、状态筛选在京东云不可用。
- 对比：上游同样只支持搜索，属于继承限制。

#### M-09 青云列表过滤只支持关键字/子域名

- 位置：`backend/src/lib/dns/providers/qingcloud.ts:165`
- 现象：仅处理 `KeyWord/SubDomain`，`Value/Type/Line/Status` 忽略。
- 影响：记录值、类型、线路、状态筛选在青云不可用。
- 对比：上游同样忽略，属于继承限制。

#### M-10 AWS 别名与路由策略记录展示差异

- 位置：`backend/src/lib/dns/providers/aws.ts:160`
- 现象：Pro 把 `AliasTarget` 和带 `SetIdentifier` 的记录显示为锁定行，`RecordId` 编码锁定标记，编辑/删除会报错。
- 影响：Pro 列表数量、可见记录集与上游不同；用户能看到云端实际存在的别名记录，但无法在面板编辑。
- 判定：主动差异，安全性更高。

#### M-11 青云记录列表语义与上游不同

- 位置：`backend/src/lib/dns/providers/qingcloud.ts:165`
- 现象：上游无子域名时返回“主机汇总行”（含 `Count`，无 Type/Value/真实 RecordId）；Pro 展开所有主机为具体记录，`total` 为记录数，并用 8 路并发缓解 N+1。
- 影响：列表行数、`total`、编辑入口与上游不同；大 Zone 会有额外 API 调用。
- 判定：主动差异。Pro 调度模块明确拒绝主机汇总行（`routes/schedule.ts:42`），无法直接回退。

### 4.3 低严重度

#### L-01 Cloudflare 线路名称仍为英文

- 位置：`backend/src/lib/dns/providers/cloudflare.ts:183`
- 现象：返回 `{ default: '0', proxied: '1' }`，界面显示 `default/proxied`。
- 对比：上游返回 `仅DNS/已代理`。
- 影响：功能正常，展示不一致。

#### L-02 百度“搜索引擎”线路名称缺少“(百度)”

- 位置：`backend/src/lib/dns/providers/baidu.ts:139`
- 现象：Pro 名称为 `搜索引擎`，上游为 `搜索引擎(百度)`。
- 影响：线路值一致，仅展示文案不同。

#### L-03 DNSPod 日志丢弃来源 IP

- 位置：`backend/src/lib/dns/providers/dnspod.ts:193`
- 现象：解析了 `时间(IP) 操作 Uin`，但只保留时间和操作内容，IP 未返回。
- 对比：上游日志结构包含 `ip`。
- 影响：Pro 日志页只有时间和消息两列，属于展示层设计差异。

#### L-04 HE.NET TXT 只剥离一层引号

- 位置：`backend/src/lib/dns/providers/henet.ts:211`
- 现象：使用 `/^"|"$/g`，只去掉首尾各一个引号。
- 对比：上游 `trim($value, '"')` 去掉所有首尾引号。
- 影响：多引号 TXT 记录会有细微差异。

#### L-05 京东云动态线路失败时回退静态线路

- 位置：`backend/src/lib/dns/providers/jdcloud.ts:147`
- 现象：`viewTree` 失败或为空时返回静态 `默认/电信/联通/移动/海外`。
- 对比：上游失败直接返回 `false`。
- 影响：静态 ID 可能与账户实际视图不一致，且会掩盖接口错误。

#### L-06 Cloudflare URI 记录统一显示为 REDIRECT_URL

- 位置：`backend/src/lib/dns/providers/cloudflare.ts:96`
- 现象：所有 `URI` 记录映射为 `REDIRECT_URL`，无法区分 `FORWARD_URL`。
- 对比：上游直接返回 `URI`。
- 影响：添加/更新走 Cloudflare URI，功能可用，类型展示有损。

#### L-07 域名列表关键字在部分厂商被忽略

- 位置：`dnsla.ts`、`namesilo.ts`、`powerdns.ts`
- 现象：`getDomainList` 不使用 `KeyWord`。
- 对比：上游同样忽略，属于继承限制。

#### L-08 getSubDomainRecords 仅阿里云实现

- 位置：`backend/src/lib/dns/providers/aliyun.ts:91`
- 现象：其余厂商依赖 `backend/src/lib/optimize/optimizeService.ts:235` 的通用回退。
- 影响：优化场景行为基本等价，精确子域名接口能力未完全对齐。

## 5. 过滤能力矩阵

下表列出 Pro 当前忽略的过滤参数。除阿里云 `GroupId` 外，其余限制上游同样存在。

| 厂商 | 当前忽略的过滤参数 | 与上游关系 |
|---|---|---|
| Aliyun | `GroupId` | 上游支持，Pro 缺失 |
| AliyunESA | `Value`、`Status` | 一致 |
| TencentEO | `Line`、`Status` | 一致 |
| JDCloud | `Value`、`Type`、`Line`、`Status` | 一致 |
| Qingcloud | `Value`、`Type`、`Line`、`Status` | 一致 |
| BT | 仅取第一个非空过滤条件，组合过滤不支持 | 一致 |
| Spaceship | `KeyWord`、`Value`、`Type` | 一致 |
| PowerDNS | `Line` | 一致 |
| AWS | `Line`、`Status` | 一致 |
| Baidu | `Line` | 一致 |
| Huoshan | `Status` | 一致 |
| West | `Status` | 一致 |
| DNSLA | `Status` | 一致 |
| Namesilo | `Status` | 一致 |
| Dynv6 | `Status` | 一致 |
| Cloudflare | `Status` | 一致 |
| Henet | `Line` | 一致 |
| Technitium | `Line` | 一致 |
| Huawei | 无明显遗漏 | 一致 |
| DNSPod | 无明显遗漏 | 一致 |
| DNSMGR | 无明显遗漏 | 一致 |
| GoEdge | 无明显遗漏 | 一致 |

## 6. 上一轮对齐项复核

| 厂商 | 对齐内容 | 复核结果 |
|---|---|---|
| 火山引擎 | `TRADE_INFO`、`QueryZone`、动态 `ListLines/ListCustomLines`、动态 `getMinTTL` | 通过 |
| 京东云 | `getDomainInfo`、`viewTree` 动态线路、静态回退 | 通过；回退行为保留为 L-05 |
| DNSLA | `getMinTTL` 读取 `/api/dnsMeasures` | 通过 |
| 同系统对接 | `getMinTTL` 读取域名信息 | 通过 |
| GoEdge | `updateDomainRecordRemark` | 通过 |
| 青云 | `updateDomainRecordRemark`、主机展开有界并发 | 通过；分页问题已在 M-01 修复 |
| Technitium | CAA `split(' ', 3)` | 通过 |
| 百度云 | 子域名过滤大小写不敏感 | 通过 |
| HE.NET | 仅 TXT 剥离引号 | 通过；多引号差异已在 L-04 修复 |
| 阿里云 | 移除未公开 `Weight` 参数 | 通过 |

## 7. 验证状态

处理完成后已执行以下验证：

- `backend npx tsc --noEmit`：通过
- `frontend npx vue-tsc --noEmit`：通过
- `frontend npm run build`：通过
- `check-audit-coverage.ts`：323 条写路由，319 条精确映射，4 条安装向导跳过，0 fallback
- `check-backup.ts`：全部通过
- `check-mcp.ts`：管理员 69 个工具 / 452 个动作，普通用户 27 个工具 / 149 个动作
- `check:i18n`：zh-CN 3836 / en-US 3836，源码静态引用 3137 个 key
- `check:format`：13 项通过
- `check:mobile`：55 个视图通过
- 分页逻辑 mock 校验：PowerDNS、Spaceship、青云、京东云通过
- `git diff --check`：无空白错误

## 8. 本次处理结果与剩余事项

### 8.1 已修复

| 编号 | 处理内容 | 关键文件 |
|---|---|---|
| H-01 | PowerDNS 记录列表按 `PageNumber/PageSize` 本地切片 | `backend/src/lib/dns/providers/powerdns.ts` |
| H-02 | Spaceship 子域名分支返回真实 `total` 并按页切片 | `backend/src/lib/dns/providers/spaceship.ts` |
| M-01 | 青云子域名分支按页切片，并统一记录总数语义 | `backend/src/lib/dns/providers/qingcloud.ts` |
| M-02 | 阿里云接入 `GroupId` 过滤、`getRecordGroups`、`changeRecordGroup` | `backend/src/lib/dns/providers/aliyun.ts` |
| M-03 | 记录更新后补调 `updateDomainRecordRemark`，覆盖阿里云独立备注接口 | `backend/src/routes/domain.ts` |
| M-04 | 新增记录使用厂商实际默认线路，导入页同步 | `frontend/src/components/RecordTable.vue`、`frontend/src/views/RecordImport.vue`、`backend/src/routes/domain.ts` |
| M-06 | 百度单条记录优先使用 `rr`，缺失时从 `name/zone_name` 推导 | `backend/src/lib/dns/providers/baidu.ts` |
| M-07 | Spaceship 补齐关键字、值、类型的本地过滤 | `backend/src/lib/dns/providers/spaceship.ts` |
| M-08 | 京东云补齐值、类型、线路、状态的本地过滤 | `backend/src/lib/dns/providers/jdcloud.ts` |
| M-09 | 青云补齐值、类型、线路、状态的本地过滤 | `backend/src/lib/dns/providers/qingcloud.ts` |
| L-01 | Cloudflare 线路展示改为 `仅DNS/已代理` | `backend/src/lib/dns/providers/cloudflare.ts` |
| L-02 | 百度线路展示改为 `搜索引擎(百度)` | `backend/src/lib/dns/providers/baidu.ts` |
| L-04 | HE.NET TXT 去除全部首尾引号 | `backend/src/lib/dns/providers/henet.ts` |

### 8.2 保留项

| 编号 | 原因 |
|---|---|
| M-05 | 线路父子层级需要升级接口结构与前端线路组件，属于跨模块改造，暂不在本次处理范围 |
| M-10 | AWS 别名与路由策略记录显示为锁定行，属于 Pro 的安全设计 |
| M-11 | 青云将主机展开为具体记录，调度模块依赖该语义，属于主动设计 |
| L-03 | DNSPod 日志 IP 需要新增日志字段与前端列，属于展示层设计 |
| L-05 | 京东云线路接口失败时保留静态线路回退，用于提高可用性 |
| L-06 | Cloudflare URI 记录继续映射为 `REDIRECT_URL`，保持现有添加/更新链路 |
| L-07 | 域名列表关键字过滤与上游一致，部分厂商继续忽略 |
| L-08 | 精确子域名接口仅阿里云实现，其余继续走通用回退 |

## 9. 关键代码位置

| 文件 | 说明 |
|---|---|
| `backend/src/lib/dns/providers/powerdns.ts:125` | PowerDNS 记录列表分页入口 |
| `backend/src/lib/dns/providers/powerdns.ts:194` | PowerDNS 分页切片返回 |
| `backend/src/lib/dns/providers/spaceship.ts:111` | Spaceship 记录列表入口 |
| `backend/src/lib/dns/providers/spaceship.ts:121` | Spaceship 本地过滤判定 |
| `backend/src/lib/dns/providers/spaceship.ts:171` | Spaceship 过滤后分页返回 |
| `backend/src/lib/dns/providers/qingcloud.ts:165` | 青云记录过滤辅助 |
| `backend/src/lib/dns/providers/qingcloud.ts:186` | 青云记录列表入口 |
| `backend/src/lib/dns/providers/qingcloud.ts:208` | 青云子域名分页返回 |
| `backend/src/lib/dns/providers/qingcloud.ts:230` | 青云展开后分页返回 |
| `backend/src/lib/dns/providers/aliyun.ts:43` | 阿里云记录列表入口 |
| `backend/src/lib/dns/providers/aliyun.ts:144` | 阿里云分组列表 |
| `backend/src/lib/dns/providers/aliyun.ts:150` | 阿里云记录换组 |
| `backend/src/lib/dns/providers/aliyun.ts:196` | 阿里云独立备注接口 |
| `backend/src/routes/domain.ts:1543` | 更新记录后补调备注 |
| `backend/src/routes/domain.ts:1833` | quickinfo 返回默认线路 |
| `backend/src/routes/domain.ts:2458` | 旧版更新记录后补调备注 |
| `frontend/src/components/RecordTable.vue:434` | 新增记录默认线路选择 |
| `frontend/src/components/RecordTable.vue:604` | 打开新增弹窗 |
| `frontend/src/views/RecordImport.vue:47` | 导入页默认线路 |
| `backend/src/lib/dns/providers/baidu.ts:25` | 百度记录名回退 |
| `backend/src/lib/dns/providers/baidu.ts:159` | 百度线路文案 |
| `backend/src/lib/dns/providers/cloudflare.ts:184` | Cloudflare 线路文案 |
| `backend/src/lib/dns/providers/henet.ts:211` | HE.NET TXT 引号处理 |
| `backend/src/lib/dns/providers/jdcloud.ts:64` | 京东云记录列表入口 |
| `backend/src/lib/dns/types.ts:74` | `getRecordLine` 扁平返回类型 |

## 10. 后续建议

分页、阿里云分组、备注写入、默认线路与过滤能力已完成处理。剩余工作集中在线路父子层级、DNSPod 日志 IP、Cloudflare URI 类型展示与真实百度云字段验证，可按实际需求单独立项。
