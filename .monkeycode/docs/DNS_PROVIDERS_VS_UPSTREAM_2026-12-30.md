# DNS 服务商 API 与上游最新版对比报告

- 报告日期：2026-12-30
- 上游项目：`https://github.com/netcccyun/dnsmgr`
- 上游基线：`21135012a59c8ec0209c5c61c8d4372836745c55`（2026-12-29，最新 tag `2.22` 之后的提交）
- 本项目：`/root/dsh-standalone/workspaces/dns-pro/repo`
- 对比范围：两个项目共有的 22 个 DNS provider；上游新增的 `dynadot` 不计入共有范围，但单独说明
- 对比方式：最新上游源码 vs 本项目源码；结合已有 API 审计报告、官方接口文档和 2.22..HEAD 的增量 diff
- 限制：本轮为静态对比，未使用真实厂商账号执行新增、修改、删除、启停操作

## 1. 结论摘要

22 个共有 provider 的主 API 地址、Action/路径、HTTP 方法、签名方式和主要请求字段整体正确，未发现“服务商 API 整体写错”的情况。最新上游从 `2.22` 到 `HEAD` 的安全加固，本项目大多已经具备。

本轮确认 2 个需要处理的移植问题：

1. **GoEdge 自定义/公共线路查询参数与最新上游相反**：Pro 仍传 `nsClusterId/nsDomainId`，上游要求空对象。v1.3.x 会返回空线路，记录中的 `id:48` 等线路编码没有显示名；请求被拒绝时 Pro 还会把整个线路列表置空。
2. **Cloudflare URI 记录编辑会重置优先级/权重**：列表只保留 `data.target`，编辑保存时 `convertValue()` 回退为 `priority=10, weight=1`，静默改写用户配置。这是 Pro 新增 URI 功能的重构 bug，不是上游 API 参数问题。

另有 1 个跨厂商结构性差异：

- `getRecordLine()` 在 Pro 统一返回“展示名 -> 线路值”的扁平 Map，上游返回“线路值 -> {name, parent}”；路由再把 `parent` 固定为 `null`。功能可用，但线路父子层级丢失。这是旧报告已记录的 M-05 设计差异，不是本轮新增 bug。

范围说明：

- 最新上游新增 `app/lib/dns/dynadot.php`（947 行），Pro 没有 `dynadot` provider；因为不是共有 provider，本轮不评价其 API 正确性，但建议单独评估是否补齐。

## 2. 最新上游相对 2.22 的变化与本项目状态

上游 `git diff 2.22..HEAD -- app/lib/dns/` 的主要变化：

| Provider | 上游变化 | 本项目状态 |
|---|---|---|
| aliyun | `convertLineCode()` 增加 `$line !== null` 保护 | Pro 为 TypeScript，线路值不会走 PHP `array_key_exists(null)` 路径；无需对应修改 |
| baidu | update/delete/status 前增加 `checkRecordId()` | Pro 已有 `isSafeRecordId()` 校验 |
| bt | `if ($arr)` 改为 `if (isset($arr['code']))` | Pro 用 `arr && arr.code === 0`，语义等价 |
| cloudflare | get/update/delete/status 前增加 `checkRecordId()`；status 前检查 info | Pro 已有 `isSafeRecordId()`；URI 功能另有本报告 3.2 的问题 |
| dnspod | 线路/类型转换增加 null 保护 | Pro 为 TypeScript 类型，等价安全 |
| dynv6 | update/delete 前增加 `checkRecordId()` | Pro 已有 `isSafeRecordId()` |
| huawei | get/update/delete/status 前增加 `checkRecordId()`；状态前查记录归属 | Pro 已有 `isSafeRecordId()` 和归属校验 |
| jdcloud | update/delete/status 前增加 `checkRecordId()` | Pro 已有 `isSafeRecordId()` |
| qingcloud | `parseRecordId()`、`getZoneRecord()` 校验记录 ID 和 zone 归属 | Pro 已有同名逻辑 |
| dynadot | 全新 provider | Pro 未实现（非共有范围） |

GoEdge 的空对象要求不是本轮新增：`2.22` 版本已有注释，最新 HEAD 仍保持。旧审计报告“至少传入 `nsClusterId`”的建议与上游实现方向相反，不能直接套用。

## 3. 需要处理的问题

### 3.1 GoEdge：`findAllNSRoutes` 请求参数错误

- Pro：`backend/src/lib/dns/providers/goedge.ts:358`

```ts
const data = await this.request('/NSRouteService/findAllNSRoutes',
  this.withUserId({ nsClusterId: this.nsClusterId, nsDomainId: Number(this.domainid) }));
```

- 上游：`app/lib/dns/goedge.php:243-247`

```php
// GoEdge returns the domain's custom/public routes only when this
// request is an empty object. Filtering by cluster/domain yields
// an empty response on v1.3.x, leaving record codes like id:48
// without their display names.
$this->appendRoutes($lines, $this->request('/NSRouteService/findAllNSRoutes', []));
```

影响：

- GoEdge v1.3.x 按 `nsClusterId/nsDomainId` 过滤时返回空，域名自定义线路和公共线路不会进入 `getRecordLine()` 的 Map。
- 记录本身仍使用 `id:48` 等线路编码，新增/编辑弹窗只能显示原始编码，线路名称缺失。
- Pro 的 `getRecordLine()` 整体包在 try/catch 中；如果该请求被 API 拒绝，整个方法返回 `false`，路由会把 `recordLine` 置为空数组，连默认线路列表也会消失（`goedge.ts:337-375`、`routes/domain.ts:2320`）。

修复建议：

```ts
const data = await this.request('/NSRouteService/findAllNSRoutes', {});
```

不要使用 `withUserId()`，也不要传 `nsClusterId/nsDomainId`；与上游保持一致。修复后应对 GoEdge v1.3.x 和当前版本各做一次线路列表验证，并确认记录线路编码能正确显示名称。

严重度：中高。属于最新上游已有行为的移植遗漏，旧审计建议方向相反。

### 3.2 Cloudflare：URI 记录编辑会丢失 priority/weight

相关位置：

- 列表映射：`backend/src/lib/dns/providers/cloudflare.ts:92-107`
- 更新请求：`backend/src/lib/dns/providers/cloudflare.ts:146-162`
- URI 转换：`backend/src/lib/dns/providers/cloudflare.ts:220-235`
- 启停路径的对照处理：`backend/src/lib/dns/providers/cloudflare.ts:176-192`
- 前端编辑表单：`frontend/src/aurora/views/DomainWorkspace.vue:1419-1422`、`:1462-1468`

问题链路：

1. `extractRow()` 对 `row.type === 'URI'` 执行：

```ts
value = String(row.data?.target ?? row.content ?? '');
```

只保留 target，不保留 `priority` 和 `weight`。

2. 前端 `openEdit()` 用 `form.value = rvalue(r)` 回填，保存时把 `form.value` 原样发送到 `PUT /api/domains/:id/records/:recordId`。
3. `updateDomainRecord()` 对 URI 调用 `convertValue(Value, Type, Name)`。
4. `convertValue()` 只在输入匹配“数字 数字 目标”时解析 priority/weight，否则回退：

```ts
{ priority: 10, weight: 1, target: value.trim() }
```

因此，用户只改备注、TTL 或线路时，URI 记录的优先级/权重也会被重置为 10/1。`setDomainRecordStatus()` 已经专门重新 GET raw record 来保留这两个字段，说明更新路径漏了同样的处理。

影响：Cloudflare URI 记录的 priority/weight 静默丢失；对重定向/转发权重有配置的用户会看到行为变化。上游 Cloudflare provider 不支持 URI 转换，因此这不是“上游 API 参数不一致”，而是 Pro 新增 URI 功能自身的 bug。

修复建议（二选一或组合）：

- 在 `RecordInfo` 中为 URI 额外保存 `priority/weight`，前端编辑时原样回传；或
- `updateDomainRecord()` 对 URI 先 GET 当前 raw data，输入未携带“优先级 权重”时沿用当前值；
- 同时让 `getDomainRecordInfo()`/`extractRow()` 的 URI 展示与回写字段一致，避免“列表能看、编辑回写丢字段”。

严重度：中。数据静默改写，建议优先修复。

### 3.3 跨厂商：`getRecordLine()` 丢失线路父子层级

- Pro 接口：`backend/src/lib/dns/types.ts:74`

```ts
getRecordLine(): Promise<Record<string, string> | false>;
```

- Pro 路由：`backend/src/routes/domain.ts:2320`

```ts
recordLine = Object.entries(lines).map(([name, lineId]) => ({ id: String(lineId), name, parent: null }));
```

- 上游：返回 `线路值 -> { name, parent }`，例如阿里云读取 `FatherCode` 作为 parent。

影响：阿里云、华为、DNSPod、GoEdge、青云、DNSLA、火山、京东云等线路全部扁平化，前端无法展示父子线路。线路值本身可用，属于功能展示缺口；不是厂商 API 调用错误。

修复建议：把接口升级为 `Record<string, { name: string; parent: string | null }>`，路由保留 parent，前端线路选择组件按层级展示。旧报告已将其列为 M-05，建议按独立需求处理。

严重度：低到中（展示/体验差异）。

### 3.4 低优先级：新增记录返回 `'ok'` 而非真实 RecordId

涉及 provider：

- `backend/src/lib/dns/providers/baidu.ts:130`
- `backend/src/lib/dns/providers/bt.ts:178`
- `backend/src/lib/dns/providers/dnsmgr.ts:147`
- `backend/src/lib/dns/providers/henet.ts:361`
- `backend/src/lib/dns/providers/spaceship.ts:220`
- `backend/src/lib/dns/providers/technitium.ts:246`

这些 provider 在厂商没有返回 ID 时用 `'ok'` 作为占位。新增记录路由 `backend/src/routes/domain.ts:1534-1541` 会把该值作为 `recordId` 返回，并可能继续用 `'ok'` 调 `updateDomainRecordRemark()`；对 DNSMGR/Technitium，add 已经把备注传给厂商，因此数据不丢，但 API 契约返回的不是可用记录 ID。

影响：调用方如果立刻用返回的 `recordId` 做后续操作会失败；当前前端通常在保存后刷新列表，所以实际影响有限。严重度：低。建议在路由层对 `'ok'` 做兼容，或让 provider 返回真实 ID/明确空值。

## 4. 旧报告需要修正的地方

1. **阿里云 `GroupId`**：旧对比报告 `DNS_PROVIDERS_VS_UPSTREAM_2.22_REPORT.md` 的 M-02 说 Pro 已接入 `GroupId` 过滤；当前代码 `backend/src/lib/dns/providers/aliyun.ts:54-56` 明确忽略 `GroupId`，注释说明 `DescribeDomainRecords.GroupId` 是域名分组 ID，不是解析记录分组。上游 `app/lib/dns/aliyun.php:75-77` 仍把它当记录分组过滤。按阿里云官方文档，Pro 当前行为更正确；旧报告结论已过时。Pro 仍保留 `getRecordGroups()`/`changeRecordGroup()`（`aliyun.ts:144-155`）调用未公开但网关可识别的记录分组 Action，这一点与上游一致。
2. **GoEdge 线路**：旧 API 审计建议“至少传入 `nsClusterId`”；最新上游明确要求空对象。应改判为 Pro 当前传参是 bug，而不是补参数。
3. **阿里云 ESA `RecordName`**：旧审计说 UpdateRecord 多传 `RecordName`；当前 Pro `backend/src/lib/dns/providers/aliyunesa.ts:135-148` 已不传，旧问题已修复。
4. **备注方法缺失**：上游共享的 22 个 provider 都声明了 `updateDomainRecordRemark()`，但实际只有 aliyun、dnsmgr、dnspod、goedge、qingcloud、technitium 等实现；其余大多直接返回 `false`。Pro 对真正支持备注的 provider 已实现/在 update 中传 Remark，不能仅凭“缺少同名方法”判定为 bug。当前 Pro 缺失方法的 provider 中，aliyunesa/baidu/bt/huoshan/powerdns 在 update 参数里写备注；dnsla/jdcloud/namesilo/spaceship/tencenteo/west/henet 与上游一样不支持备注。

## 5. 共有 22 个 provider 逐项结论

| Provider | Pro 主要 API/Action | 结论 |
|---|---|---|
| aliyun | `DescribeDomains`、`DescribeDomainRecords`、`DescribeSubDomainRecords`、`DescribeRecordLogs`、`Add/Update/DeleteDomainRecord`、`SetDomainRecordStatus`、`DescribeSupportLines`、`DescribeDomainInfo`、权重/记录分组 Action | 主 API 正确；`GroupId` 主动忽略，符合官方语义；记录分组 Action 未公开但网关可识别；线路父子层级丢失 |
| aliyunesa | `ListSites`、`ListRecords`、`GetRecord`、`CreateRecord`、`UpdateRecord`、`DeleteRecord` | 路径/Action 正确；UpdateRecord 已不传多余的 `RecordName`；线路层级丢失 |
| aws | `GET /hostedzone`、`GET/POST /hostedzone/{id}/rrset`、`POST /hostedzone` | SigV4/XML 正确；别名和路由策略记录锁定是 Pro 主动安全设计 |
| baidu | `/v1/dns/zone`、`/v1/dns/zone/{zone}/record` | 路径/方法/`clientToken`/启停参数正确；已有记录 ID 校验 |
| bt | `list_domains`、`record/list`、`record/create/update/delete`、`record/pause/start`、`record/get_views` | 主要接口正确；线路过滤改本地过滤；`get_views` 未见于公开文档，失败会回退默认线路 |
| cloudflare | `/zones`、`/zones/{zone_id}/dns_records` | 路径/认证正确；URI 编辑回写丢 priority/weight（已修复）；已有记录 ID 校验 |
| dnsla | `/api/domainList`、`/api/recordList`、`/api/record`、`/api/recordDisable`、`/api/dnsMeasures`、`/api/availableLine` | 端点/认证正确；备注与上游一样不支持 |
| dnsmgr | `/api/domain`、`/api/record/data/{id}`、`/api/record/add/update/delete/status/remark` | 与自建 dnsmgr 接口一致；新增返回 `'ok'` 占位属低优先级契约问题 |
| dnspod | `DescribeDomainList`、`DescribeRecordList`、`DescribeRecordFilterList`、`Create/Modify/DeleteRecord`、`ModifyRecordStatus`、分组/别名 Action | TC3 签名、Action 正确；日志 IP 展示差异为已知设计 |
| dynv6 | `/zones`、`/zones/by-name/{domain}`、`/zones/{id}/records` | 路径/Bearer 认证正确；已有记录 ID 校验 |
| goedge | `NSDomainService`、`NSRecordService`、`NSRouteService` | `countAllNSRecords` 已修正；`findAllNSRoutes` 传参错误（已修复） |
| henet | `index.cgi` HTML 表单 | 非正式 API，流程与页面字段一致；稳定性依赖页面结构；不支持备注与上游一致 |
| huawei | `/v2/zones`、`/v2.1/zones/{id}/recordsets`、`/v2.1/recordsets/{id}/statuses/set` | 路径/状态值正确；`records` 过滤已改本地过滤；已有记录 ID/归属校验 |
| huoshan | `ListZones`、`ListRecords`、`QueryRecord`、`Create/Update/DeleteRecord`、`UpdateRecordStatus`、`QueryZone`、`ListLines/ListCustomLines`、`CreateZone` | Action/方法/版本与官方 SDK 一致；备注随 update 传递 |
| jdcloud | `/regions/{region}/domain`、`/domain/{id}/ResourceRecord`、`/status`、`/viewTree` | 路径/签名正确；已有记录 ID 校验；部分过滤为本地/继承限制 |
| namesilo | `listDomains`、`dnsListRecords`、`dnsAdd/Update/DeleteRecord` | GET 参数和 `reply.code=300` 成功语义正确；不支持状态/备注与上游一致 |
| powerdns | `/servers/{server_id}/zones`、`/servers/{server_id}/zones/{zone_id}` | 路径/PATCH rrsets 正确；协议可配置 HTTP/HTTPS；备注通过 rrset 写回 |
| qingcloud | `/v1/user/zones`、`/v1/dns/host/`、`/v1/dns/host_info/`、`/v1/record/`、`/v1/dr_id/{id}`、`/v1/change_record_status/`、`/v1/zone/`、`/v1/zone/view/` | 状态码/字段/ID 校验已对齐最新上游；主机展开为主动设计 |
| spaceship | `/domains`、`/dns/records/{domain}` | 路径结构正确；base64 记录 ID 和本地过滤为 Pro 设计；备注/状态不支持与上游一致 |
| technitium | `/zones/list`、`/zones/records/get/add/update/delete`、`/zones/create` | 路径/token 认证正确；稳定内容 ID、APP 先加后删为 Pro 设计；新增返回 `'ok'` 占位低优先级问题 |
| tencenteo | `DescribeZones`、`DescribeDnsRecords`、`CreateDnsRecord`、`ModifyDnsRecords`、`DeleteDnsRecords`、`ModifyDnsRecordsStatus` | 批量接口 `ModifyDnsRecords` 正确；版本/签名正确 |
| west | `/domain/` 下 `getdomains`、`getdnsrecord`、`adddnsrecord`、`moddnsrecord`、`deldnsrecord`、`pause` | Action 正确；`getdomains` 已改 GET；不支持备注与上游一致 |

## 6. 验证边界与建议

- 本报告最初结论来自源码对照和官方接口定义，没有调用真实厂商 API；3.1/3.2 已在后续提交中修复，详见第 7 节。
- 建议先修 3.1 和 3.2，再对 GoEdge/Cloudflare 做真实账号冒烟：
  - GoEdge：确认自定义线路、公共线路和 `id:xx` 线路能显示名称；确认 `findAllNSRoutes` 空对象返回数据。
  - Cloudflare：创建带 priority/weight 的 URI 记录，只改备注/TTL 后确认 priority/weight 不变。
- 3.3 线路层级是跨模块改造，建议单独立项。
- 如果产品要求与最新上游服务商范围完全一致，再评估补齐 `dynadot`；本轮不把它算作共有 provider 的 bug。

## 7. 修复状态

- GoEdge：`backend/src/lib/dns/providers/goedge.ts` 的 `findAllNSRoutes` 已改为传空对象 `{}`，不再把 `nsClusterId`/`nsDomainId` 作为过滤条件。
- Cloudflare：`backend/src/lib/dns/providers/cloudflare.ts` 新增 URI 值解析；只改目标时先读取原始记录，保留现有 `priority`/`weight`；显式输入 `优先级 权重 目标` 仍原样提交。
- 新增记录占位 ID：`backend/src/routes/domain.ts` 在 `recordId === 'ok'` 时不再拿它调用 `updateDomainRecordRemark`；`'ok'` 作为返回值的契约问题仍保留（低优先级）。
- 回归测试：`backend/scripts/check-dns-provider-regressions.ts`，通过 `npm run check:dns-providers` 运行；后端 `tsc --noEmit` 通过。
- 未处理：线路父子层级丢失（3.3，跨模块改造）；`dynadot` 补齐（3.4，范围决策）。
