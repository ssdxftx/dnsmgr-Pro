# 更新日志

本项目的所有重要变更都记录在此。版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [1.39.11] - 2026-12-31

### 安全与权限

- **跨账户聚合隔离**：`insight`、`dashboard`、`pulse`、凭据概览、告警派生、任务健康、事故列表统一按 `permissionMatchesDomain` / 可见证书账户 / 用户私有账户收口，修复同名域名和共享账户数据串户。
- **CDN 站点权限一致**：站点列表/详情按 `resolveCdnZoneAccess` 过滤部分授权并返回 `access`；站点级写操作、日志接口、`/sites/check`、创建站点与 `authAid` 回退逻辑统一。
- **CDN 账户 zones**：`GET /api/cdn/accounts/:id/zones` 按 `cdnAccessForName` 过滤，不再向普通权限用户返回整账户所有 zone。
- **域名分页**：非管理员域名列表按 `visibleDomainCondition` 精确下推，`pageTotal` 使用同条件计数，修复 offset 分页与同名跨账户串户。
- **前端写权限**：`SiteWorkspace` 按站点 `access` 控制写操作；`Sites` 创建表单按 provider 映射 `type/area/instanceId/planId`，非管理员不请求 plan-instances。

### 性能与一致性

- `certIndex` 支持一层通配符并分块查询；`buildSites`/`buildSiteDetail` 减少重复账户/域名查询。
- 凭据、证书、CDN 站点/域名等 IN 查询按 400 分块，避免 SQLite 参数上限。
- `fetchAccountMap`、`dnsDomainNames` 分块；域名搜索 `truncated` 合并 provider 截断标记。
- `DomainWorkspace` CSV 导出防止公式注入；`RulesPanel` 传递 zoneId。

### 验证

- 后端 `tsc --noEmit`、`check:pulse`、`check:sites`、`check:performance`、`check:taskday`、`check:credentials`、`check:alerts`、`check:activity`、`check:lowpriority`、`check:p0-api`、`check:p1-api`、`check:p2-api`、`check:p3-api` 通过。
- 前端 `check:api`、`build` 通过。

## [1.39.10] - 2026-12-30

### 修复

- **GoEdge 线路查询**：`findAllNSRoutes` 改为传空对象，不再按集群/域名过滤，避免 GoEdge v1.3.x 返回空线路列表。
- **Cloudflare URI 记录**：只修改目标时保留已有 `priority`/`weight`，不再回退为默认 `10/1`；显式填写“优先级 权重 目标”仍原样提交。
- **新增记录占位 ID**：部分厂商返回 `'ok'` 而非真实 RecordId 时，不再继续用该值调用备注更新接口。

### 验证

- 后端 `tsc --noEmit`、`check:dns-providers`、`check:lowpriority` 通过。

## [1.39.9] - 2026-12-29

### 安全与权限

- **CDN 权限回退**：`authAid` 改为按 Fastify 路由模板判断，账户级接口（站点创建/检查、套餐实例、分析、诊断、账单、内容标识等）不再因请求额外携带 `zoneId` 回退到 zone 级权限。
- **私有账户隔离**：`getDomainAccessLevel` 先判断私有账户所有者，管理员不再绕过他人私有账户；共享账户仍按管理员全权。
- **域名权限绑定账户**：`permission` 增加 `aid`/`domain_id`，权限匹配按账户/域名 ID；旧数据启动时回填，同名域名在多个账户下保留通配。
- **证书联动**：`logDeployResult` 只标记本次部署任务实际覆盖的域名；共享订单 CAS 冲突时不再回退删除整张订单。
- **删除清理**：CDN 域名/账户删除清理 `cdn_permission`；DNS 域名删除事务内清理 `cdn_domain.did` 关联。
- **数据隔离**：Pulse、任务健康、告警概览/派生、凭据概览、审批 decisions/hits/overview、事故失败任务、值班静默/历史按用户可见性过滤。
- **审批**：服务端计算 `affected` 并强制 production/paid 审批；`decision` 强制校验 `need_roles_json`；默认规则首启单飞；审批页展示实际 `change.payload`。
- **登录/邀请**：登录增加 IP 30 次/分钟限流；`accept-invite` 限流改为 `await`；个人改密保持分布式限流。

### 功能与体验

- **接入站点**：前端改为读取 `/plan-instances`，提交 `instanceId`/`planId`；ESA/EdgeOne 无套餐实例时禁用提交。
- **站点策略**：编辑/禁用先撤销旧目标，删除失败保留 apply 记录，`forceHttps` 不再依据本地状态关闭 HTTPS；站点工作台缺少账户信息时拒绝暂停/添加域名。
- **通知**：重发复用原正文，标题/备注转义；通知日志/概览查询收敛。
- **任务与总览**：任务批量操作限 4 并发；Overview 当前小时定时刷新；证书 CSV 导出转义公式前缀。
- **备份**：导入时 `cdn_permission.aid` 通过 `caidMap` 重映射，manifest 调整 `cdn_account` → `cdn_permission` → `cdn_domain` 顺序。

### 性能

- `fetchProviderRecordMap`、`zoneRecordIdSet`、`resolveCloudZone` 增加重复页保护，避免异常分页导致 O(页数×记录数) 放大。
- `siteRules` 的 `loadRuleSites` 批量化；`sites` 聚合与审计日志按当前用户过滤。

### 验证

- 后端 `tsc --noEmit`；`check:sqlite`、`check:backup-api`、`check:backup-full`、`check:p1-api`、`check:p2-api`、`check:p3-api`、`check:taskday`、`check:activity`、`check:sites`、`check:pulse`、`check:lowpriority`、`check:cert-api`、`check:deploy-api`、`check:alerts`、`check:credentials`、`check:performance`、`check:audit` 通过。
- 前端 `check:api`（631 路由 / 299 调用 / 0 未登记缺口）与 `build` 通过。

## [1.39.8] - 2026-12-29

### 修复

- **API Key 模块权限兜底**：`moduleForPath` 对未映射的 `/api/...` 路径由默认 `general` 改为拒绝；`/api/mcp` 明确归入 `mcp`，只读 key 无法再访问未登记模块。
- **凭据探测 SSRF**：`probeCert` 对自定义 ACME 目录使用 `safeFetch`（强制公网解析与固定 DNS），不再直接 `fetch`。
- **证书订单租约**：`certService` 的状态与结果回写增加 `processid`/`lease_token` 条件，防止超时后旧 worker 覆盖新 worker 的结果。
- **审批并发**：风险范围改由服务端计算；审批决策与执行使用条件更新和 `executing` 中间态，避免重复执行和状态覆盖。
- **重试与清理**：重试入队对重复唯一键幂等，派发与完成增加状态保护；用户清理补齐 `user_identity`、`recovery_code`、`user_pref`、`notify_silence`、审批、重试、SSO ticket 等残留数据。
- **SSO/SCIM/OIDC**：SSO 登录同步身份角色并校验 `passwordFallback`；SCIM/OIDC 请求改用安全抓取，跟随重定向时重新校验目标。
- **其他**：AWS Route53 记录分页游标修复；CDN 服务商分页上限与空页保护；幂等记录过期后不再重放；SQLite `:memory:` 事务/快照使用同一连接；个人密码修改增加分布式限频；值班概览仅返回当前用户可见信息；域名列表/云端域名名称兼容 `Name` 字段。

### 性能

- SQLite 增加执行计划、预编译语句、事务连接复用和 worker 语句缓存。
- 系统密钥密文增加有界解密缓存并在密钥变更时失效；系统 KEK 增加派生缓存。
- `loadConfig` 增加并发单飞；共享解析账户配置增加 5 分钟缓存；私有域名权限展开增加 5 秒缓存并通过权限失效事件清理。
- 任务配置仅在用户保险库加密时查询 DEK；审计详情只序列化一次；前端备份状态轮询增加防重入。

### 使用体验

- 域名页新增真实“接入域名/批量接入”弹窗、域名设置（备注/分类/到期时间/提醒）和管理员新建分类。
- 站点工作台 HTTPS、暂停/恢复、回源、缓存规则、移除站点改为真实 API；添加域名使用真实返回结果并刷新。
- 域名工作台“申请证书”“加入加速”携带上下文预选；站点页支持 `?new=1&domain=`；服务商卡片可编辑账户；任务分组域名可跳转。
- 更新接入、空态、回源范围、缓存规则和证书选项等文案。

### 验证

- 后端 `npx tsc --noEmit`；前端 `npx vue-tsc --noEmit`；前端 `npm run build`。
- 前端 `npm run test:logic`（442 项）、`check:api`（631 路由 / 298 调用 / 0 未登记缺口）、`check:i18n`、`check:ui`、`check:polish`、`check:shell`。
- 后端 `check:mcp`、`check:sqlite`、`check:backup`、`check:backup-api`、`check:cert-api`、`check:deploy-api`、`check:p0-api`、`check:p1-api`、`check:p2-api`、`check:p3-api`、`check:audit`、`check:credentials`、`check:alerts`、`check:activity`、`check:pulse`、`check:taskday`、`check:sites`、`check:personal`、`check:totp`、`check:recovery`、`check:devices`、`check:performance` 通过。
- 修正 `check:activity` 与 `check:taskday` 中“今天执行”夹具使用当前时间，避免在午夜后被误判为昨天。
- `check:v2` 因未安装 Playwright 未执行。

## [1.39.7] - 2026-12-28

### 修复

- **值班静默越权（安全）**：`POST /api/oncall/silence` 与 `/api/oncall/silence/extend` 此前仅校验登录，任何普通用户都能设置「全部告警」的全局静默（最长 24 小时），而该静默在 `scanOncallAlerts` 中对全站告警全局生效。现非管理员只能设置/延长**自己发起、且非全局**的具体范围静默，全局静默仅管理员可用。
- **重试对账任务永久卡死**：`lib/retry/engine.ts` 的 `reconcileRunning` 由 `INNER JOIN` 改为 `LEFT JOIN`，并新增两类兜底——「已置 running 但迟迟未回写 job_id（派发中进程崩溃）」与「对应 async_job 已被清理」，均置为 `exhausted`，避免重试任务永久停留在 `running`。
- **从 DNS 账户拉取域名把本地记录数清零**：部分服务商（如 Cloudflare）`getDomainList` 以 `RecordCount: 0` 占位，`pull` 同步曾把它当作权威覆盖本地 `recordcount`；现仅当上游 `RecordCount > 0` 时才更新（同账户同名、改名、缓存回填三处）。
- **CDN 删除域名时联动证书吊销必定失败**：`revoke()` 在 `certLink` 的 `withMutationLock` 内再次 `takeLock` 同一订单，被 `islock` 条件挡下并报「订单正在处理中」；新增 `revokeLocked()` 复用已持锁路径，`revoke()` 与 `certLink` 联动均改走它。
- **Cloudflare URL 类型记录启停丢失优先级/权重**：`setDomainRecordStatus` 改为先 `GET` 原始记录、按 `data.priority/weight/target` 组装后再回写。
- **DNS 备注单独修改**：Cloudflare 改为 `PATCH { comment }` 真正写入备注；AWS Route53 明确提示「不支持单独修改解析备注」（不再静默空错误）。
- **排序白名单原型键**：域名 / 证书 / 证书账户等排序取值改用 `hasOwn` 判定，避免 `constructor` 等原型键进入 SQL 取值导致 500。
- **MCP `remote_list` 只读绕过**：该动作作用域改为 `{ module:'dns', write:true }`，只读 key 无法再触发写库（`GET /pull`）。
- **前端 IPv6 校验**：`recordImport.ts::isIPv6` 重写，正确处理 8 段、`::` 压缩与 IPv4 映射（`::ffff:1.2.3.4`），拒绝 7 段与多重 `::`。

### 验证

- 后端：`npx tsc --noEmit`、`check:mcp`、`check:sqlite`、`check:p0-api`、`check:p1-api`、`check:p2-api`、`check:p3-api` 通过。
- 前端：`check:ui`、`check:shell`、`check:api`（631 路由 / 287 调用 / 0 未登记缺口）通过；`isIPv6` 14 组边界用例通过。

## [1.39.6] - 2026-12-27

### 修复

- **整站备份无法在其他站点恢复**：整站归档用导出站点的备份密钥加密，而密钥不随归档保存；此前页面既不提供查看/导出密钥的入口，目标站点上传归档时也没有填写源站点密钥的地方，只能靠相同的当前/历史密钥匹配，换站点必然报「备份密钥不匹配」。现补齐跨站点恢复链路：
  - 新增 `POST /api/backup/key/reveal`（仅超级管理员、需再次输入登录密码、分布式限频并写审计），返回当前密钥与最近轮换的历史密钥；「加密密钥」卡片新增「查看密钥」弹窗，支持逐项复制、复制全部历史密钥、下载 `dnsmgr-backup-key.txt`。
  - `/api/backup/import`、`/api/backup/restore`、`/api/backup/restore/verify` 支持显式传入 `backup_key`（兼容 Base64URL / 标准 Base64 与多行多把密钥），与归档头校验值匹配后即可解密；目标站点原有备份密钥不会被归档覆盖；错误提示直接指引到源站点「备份与恢复 → 加密密钥 → 查看密钥」；安装向导同步兼容标准 Base64。
  - 上传归档预检遇到其他站点的归档时保留已选文件并展开「归档密钥」输入区，粘贴密钥后点「用此密钥校验」即可继续替换/合并恢复。
  - `check:backup-full` 增加跨站点密钥匹配与解析断言，`check:backup-api` 增加上传导入携带源密钥预检、密钥查看权限/密码校验断言，`check-shell` 增加界面与接口断言；文档《备份与恢复》补充跨站点恢复步骤。

## [1.39.5] - 2026-12-27

### 修复

- **整站备份覆盖范围不完整（仅 33 / 90 张表）**：核验发现 `manifest.TABLES` 只包含 33 张表，站点安全设置（`site_security`）、站点策略与下发记录（`site_rule` / `site_rule_apply`）、单点登录配置与绑定（`sso_provider` / `user_identity`）、目录同步源与记录（`directory_source` / `directory_run`）、审批规则与单据（`approval_rule` / `approval_request` / `approval_decision`）、重试策略（`retry_policy`）、通知路由与静默时段（`notify_route` / `notify_silence`）、值班表与升级链（`oncall_shift` / `oncall_escalation`）、凭据治理与回滚副本（`cred_meta` / `cred_plan` / `cred_rollback` / `cred_rotation` / `cred_probe` / `cred_probe_log` / `cred_revoke`）、部署账户设置/变更/日志（`deploy_account_meta` / `deploy_account_history` / `deploy_account_log`）、事故记录/待办/时间线（`incident` / `incident_action` / `incident_event`）、用户偏好（`user_pref`）、用户邀请（`user_invite`）、恢复码（`recovery_code`）与旧操作日志（`log`）均不在归档内，整站恢复后会丢失。现全部纳入 `TABLES`（共 65 张业务表），25 张会话/队列/告警运行态与派生缓存表显式登记为 `RUNTIME_TABLES`，替换恢复时一并清空。
  - 导入时按新账户 / 用户 / 规则 / 审批单 / 事故 ID 重映射关联键：站点键 `账户ID:zoneId`（`site_security`、`site_rule.site_ids_json`、`site_rule_apply`）、凭据键 `dns|cdn|cert:账户ID`（`cred_*`）、`deploy_account_*.acc_id`、SSO `user_identity.provider_id`、审批单 `rule_id` 与审批记录 `request_id`、事故待办/时间线 `incident_id`；SSO 客户端密钥、目录同步令牌、凭据回滚副本等密文字段随导出解密、导入按目标 `sys_key` 重新加密；`notify_silence` 非自增主键保留原值写回；合并模式下配置类表按唯一键复用现有记录不覆盖。
  - 「包含审计日志」开关同时控制旧 `log` 操作日志；整站归档跳过 `exclude_from_site_backup` 用户的偏好、恢复码、邀请与日志记录。
  - 新增 `check:backup-full` 并接入 CI：断言数据库全部表恰好等于 `TABLES` + `RUNTIME_TABLES` 且无交集（后续新增表漏登记会直接失败），并用真实 SQLite 对全部新增表执行导出 → 替换恢复往返，校验行数、密文解密与关联 ID 重映射；前端 `TABLE_ORDER` / `TABLE_LABEL` 与文档「备份与恢复」「核心概念」同步更新。
- **备份任务全部失败（`EACCES: permission denied, mkdir '/app/data/tmp/export-…'`）**：备份临时目录原先固定为 `${DNSMGR_DATA_DIR}/tmp`，容器以非 root 运行时若该目录由历史版本/其他用户创建且不可写，手动备份与计划备份都会在导出暂存阶段失败。现 `tmpDir()` 会探测目录可写性，不可写时自动退回系统临时目录（按运行 UID 隔离，可用 `DNSMGR_TMP_DIR` 显式指定），临时文件清理同步覆盖新目录，导入、上传、恢复与导出暂存共享同一解析逻辑；`ensureDataDirs()` 对备份目录与临时目录做实际写入探测，权限不足时返回明确中文错误而非底层 `EACCES`。
- `check:backup` 增加临时区不可写时回退系统临时目录、仍可写出归档、备份目录不可写时给出明确提示三组断言。

## [1.39.4] - 2026-12-26

### 修复

- **解析线路下拉只剩「全部线路」**：`/api/domains/:id/lines` 返回的是 `{ 展示名: 线路代码 }` 对象（Cloudflare 为 `仅DNS: '0'`、`已代理: '1'`，阿里云 / DNSPod / 华为云 / 百度云 / 西部数码 / 火山引擎 / 京东云 / 青云等由各自接口返回），域名工作台此前只按字符串数组解析导致选项被清空；现统一由 `recordLines.ts` 归一对象 / 数组，界面显示展示名、筛选与提交使用线路代码，并同步到记录表、筛选、编辑回显、权重分组与 CSV 导出。
  - 表单线路选项不再混入筛选用的「全部线路」，新增记录默认取 `/quickinfo` 返回的 `defaultLine`（缺失时回退线路首项），不再硬编码「默认」导致非默认线路或自定义线路码提交错误。
  - 对齐 DNSLA 默认线路代码 `0` 与线路列表值，避免默认线路回显异常；mock 的 `/lines` 改为与后端一致的对象结构并补充 `/quickinfo`。
  - `test:logic` 增加线路归一、默认线路与展示名断言（增至 442 项），`check:shell` 增加工作台线路断言（增至 464 项）。

## [1.39.3] - 2026-12-26

### 新增

- **规则引擎全新迭代（站点工作台）**：Aurora v2 站点工作台新增「规则引擎」标签页（腾讯云 EdgeOne / 阿里云 ESA），逻辑与原规则引擎完全一致，界面按官方控制台形态重做：
  - **EdgeOne**：保留 IF / ELSE IF / ELSE 分支、组内「且」组间「或」条件、官方匹配类型与运算符、忽略大小写、官方操作参数表单（含时间单位换算与秒级存储）、官方预制规则 / 常用场景模板 / 空白规则三种新建方式，以及可视化与 JSON 双模式双向同步。
  - **阿里云 ESA**：保留官方规则分类与规则类型选择、可视化条件与表达式双向编辑、按官方动作卡片组织的字段配置（由 `/rule-schema` 官方字段表驱动）。
  - 列表、启停、删除、编辑、分页沿用原后端接口 `/api/cdn/accounts/:aid/rules`、`/rule-configs`、`/rule-schema`，不新增或修改后端接口；上级选择器 Teleport 至主题根容器并限制视口，Esc 只收下拉不关闭编辑弹窗。
  - 新增 `frontend/src/aurora/rules/` 模块（规则元数据、表达式转换、参数控件、编辑器与列表页）；mock 补充演示规则；`test:logic` 增加条件表达式 / 参数结构断言，`check:shell` 增加第 38 节 6 项断言。
  - 视觉细节打磨：修正 ESA 列表标题重复「规则」；类型选择搜索框与首个分类留出间距、仅 1–2 张类型卡时自动铺满对应列数；动作卡片不再被同行拉高，头部开关字段不再在卡片内重复；「执行顺序」跨列并与上方全宽字段对齐、限宽 220px；ESA 匹配条件分段器按内容宽度展示；`--text-4` 辅助文字、代码与占位提示统一提高到 `--text-3` 并放大过小字号；EO 条件建议项只在输入框聚焦时出现、缩短占位文案并压低行高；选择浮层增加 440px 高度上限并内部滚动；增大链接按钮点击区域，移动端分类页签 36px、条件删除/忽略大小写按钮 36px；分类横滑加入吸附与右缘渐隐提示。

### 修复

- **证书详情「最近操作」误报读取失败**：后端 `/cert/orders/:id/log` 在订单没有处理日志或历史日志已清理时返回 `code=-1`、`msg=无日志`，前端此前当成读取失败显示错误条；新增 `parseCertLogResponse` 将「无日志」归一为空记录（显示「暂无操作记录」），真实错误仍保留行内重试与请求序号防串序。
- **证书文件弹窗新增在线预览、复制与 PFX 下载兜底**：验证登录密码后可切换预览证书链 / 私钥并在同一面板一键复制（剪贴板 API 不可用时回退 `execCommand`）；服务端未返回 PFX（容器缺少 openssl 或生成失败）时自动在浏览器本地用 `node-forge` 生成 PKCS#12 并显示随机口令，同时提前生成确保点击下载同步触发；下载链接改为挂载 DOM 后点击并延迟释放 URL，`fullchain.crt`、`private.key`、`cert.pfx` 均可稳定下载；详情入口改为「查看与下载」，mock 证书改为有效自签样例以便验证；`check:shell` 增至 463 项、`test:logic` 增至 435 项。
- **解析线路下拉菜单超出弹窗**：`AuroraMenu` 菜单改为 Teleport 到 `.aurora-root` 并采用 `fixed` 定位，按触发器位置与视口边界计算坐标：水平方向夹在视口内（左/右对齐自动收敛），下方空间不足时向上展开，最大高度受限并在菜单内部滚动；不再被弹窗的 `overflow:auto` 裁切，也继承浅色/深色主题变量。
- **移动端「全部功能」搜索框被挤压**：为顶部标题与搜索框设置 `flex: 0 0 auto`，目录较长时不再参与纵向收缩（此前被压缩到 24px）；搜索框高度调整为 52px，加大上下留白，同步放大圆角、搜索图标与清空按钮，输入框清除默认内边距并统一行高。
- **站点工作台加速域名一直显示证书「未配置」**：站点详情以云端真实证书配置为准（EdgeOne 批量拉取 zone 内域名证书并合并 SSL 证书详情，ESA 一次拉取站点证书列表），本地 `cert_order` 未签发的控制台自带/手动绑定证书也能识别为有效 / 即将到期（平台免费证书无有效期时显示「有效期未知」）；站点级证书同步按云端汇总，云端查询失败时回退本地记录，查询结果缓存 60 秒。
- **站点页流量与命中率长期显示「接入后开始统计」**：站点列表与站点详情新增近 24 小时站点级指标，按该站点下加速域名实时汇总请求数、流量、命中率、回源带宽与趋势（`backend/src/lib/cdn/siteMetrics.ts`，结果缓存 2 分钟）；ESA 等不提供命中数据的服务商显示「—」而不是 0%；空态文案改为「暂未获取到流量统计 / 近 24 小时暂无访问流量」，同时修正顶部说明。
- **站点列表名称显示错误**：站点名不再取 `dns_record`（DNS 解析记录 ID，会显示成十六进制乱码），也不再取 zone 下第一个域名（会显示成子域名）；改为按该站点下所有加速域名的公共主域名推导，单域名站点优先使用已关联的 DNS 主域名，并优先采用最近一次云端返回的 `zoneName`；列表与详情同步修正，`check:sites` 增加对应断言。

## [1.39.2] - 2026-12-21

UI 文案全量审查与修正（仅前端文案，不改接口与交互）。

### 优化

- **去除口语化与拟人表达**：将「钥匙 / 一道门 / 赶走 / 拍板 / 拖不得 / 顺手 / 停摆 / 卡住 / 正在响」等隐喻与口语统一改为业务术语与状态词（凭据、清除缓存、决策、需尽快处理、已停止调度、已触发等）。
- **清理内部信息与阶段用语**：移除界面中的「首期 / 二期 / 这一句只覆盖告警与证书 / 未接入」等研发备注，去掉长期挂在 31 个导航项上的 NEW 标签，并将 `recordinfo`、`nexttime=0`、`last_status` 等字段名改为用户可读表述。
- **统一术语与文案风格**：统一「其他 / 其它」、API 令牌、解析记录、资源等口径；重写页面说明、空态、错误提示与确认弹窗中的说教式长句；将 41 个页面的英文眉标题与设置页英文分组小标题改为中文；修正英文认证页的机翻腔。
- **同步门禁断言**：更新 `test:logic` 与 `check:shell` 中依赖旧文案的断言，检查项数量保持不变。

## [1.39.1] - 2026-12-21

移动端导航重构与触屏交互细节打磨。**不新增或修改后端接口**。

### 优化

- **移动端「全部功能」目录**：底部导航第 5 项由「更多（打开命令面板）」改为「全部」，打开全屏导航页——顶部搜索（按页面名 / 分区 / 路径即时过滤，无结果给出空态与一键清空）、常用入口（告警中心 / 审计日志 / 备份与恢复 / 系统参数 / 个人偏好 / 关于）、6 个分区 40 个页面 2 列平铺（当前页高亮并带 `aria-current`）、底部当前账号与退出登录。弹层带 `dialog` 语义、Esc 关闭、Tab 焦点圈定、关闭后焦点回到触发键；左上角品牌键在手机上同样可打开。目录在 320 宽度自动落成 2 列，搜索框 16px 避免 iOS 聚焦放大页面，适配上下安全区；桌面端布局与导航不变。
- **触屏点击高亮**：全局关闭 `-webkit-tap-highlight-color`（WebKit / Blink 点击时绘制的直角方块高亮），可点击元素加 `touch-action: manipulation`，按压反馈统一走缩放与变暗。
- **焦点轮廓**：移除 `:focus-visible` 强制 `border-radius: 6px` 造成的聚焦形变；为审计行、用户行、总览事件、审批历史、偏好行、计划检查、凭据展开头、值班日历格、目录页签、MCP 客户端、设置 / SSO 开关、告警页签、设置步进按钮与行内文字动作补齐 10 / 8 / 6px 常态圆角，焦点环跟随真实轮廓；告警页签只圆顶部、步进按钮改内侧描边避免被 `overflow:hidden` 裁切。

### 工程与修复

- `scripts/release.mjs` 发布前检查补齐为与 CI 一致的后端自检集（补上 `check:credentials`、`check:alerts`、`check:sqlite`、`check:backup-api`、`check:cert-api`、`check:deploy-api`、`check:activity`、`check:pulse`、`check:taskday`、`check:sites`、`check:personal`、`check:totp`、`check:recovery`、`check:devices` 14 项）。
- 修复 `check:credentials` 的年末日期假设：周末排期用例避开跨年变更冻结窗口（12-24 至 01-02），合法排期用例改取最近可排工作日，自动排期窗口放宽到 40 天。
- 导航命中逻辑收口为 `nav.ts` 的 `isNavItemActive`，桌面侧栏、移动目录与底部导航共用；`check:shell` 扩充至 **455 项**（新增移动端导航 5 项、点击高亮与焦点轮廓 3 项）。

### 验证

- 前端检查：`check:polish`、`check:shell` 455 项、`check:ui` 44 路由、`check:api`、`check:i18n`、`test:logic` 419 项、`vue-tsc`、`build` 全部通过。
- 移动端验收（390 / 320 / 1440）：21 项通过（目录打开、搜索「关于」、跳转与当前页双高亮、Esc / 关闭键、焦点归还与焦点圈、空态清空、320 两列、桌面不受影响）；49 页 390 横向溢出 0；`check:v2` mock 43 路由通过。
- 后端自检：`tsc` 与 20 项 `check:*` 本地全部通过（GitHub Actions CI 转绿）。

## [1.39.0] - 2026-12-21

Aurora UI 细节打磨（阶段 0–14）：统一文案术语、加载态分级、按钮交互反馈与静态门禁。**不新增或修改后端接口**。

### 优化

- **文案术语**：孤立缩写「记录 / 到期 / 提醒 / 账户 / 线路 / 权重 / 解析 / 管理」全站清零（27 → 0），桌面表头、移动端标签、筛选、空态、弹窗与 Toast 统一完整业务术语；认证页登录 / 验证 / 注册文案不再拆字，密码口径统一「至少 8 位」。
- **加载态分级**：45 个业务页与认证页统一首次镜像骨架（49 套碎片骨架收敛为唯一底座 `.sk-b`）、首次失败错误态 + 重试、刷新保留旧数据并叠加顶部进度条与失败 toast；认证页注册配置加载支持镜像骨架与失败重试，壳层汇总计数首次加载使用骨架占位。
- **按钮与反馈**：新增 `AButton` / `AppSpinner` / `TopProgress` / `AsyncBlock`，共享弹窗 / 抽屉 / 确认框 / 菜单 / Toast 统一按压、`loading` 转圈、禁用与焦点环；全站可点击元素按压覆盖 100%（非按钮缺按压 46 → 0），异步按钮统一绑定 `loading/disabled/aria-busy` 并防重复提交；loading 按钮不再被 disabled 压暗，浅色主按钮 hover 保留主题渐变。
- **认证页与壳层**：Login / Register / Setup / AcceptInvite 提交按钮迁到 `AButton`，表单错误统一在提交按钮上方 `.auth-err` 行内呈现，SSO / 应急登录 / 验证码倒计时反馈补齐；`AuthLayout` 主题切换并入统一 `theme-mode` 入口；壳层补充侧栏 / 分区 / 底部导航选中动效与 `aria-current`、抽屉开关与 Esc、命令面板空态与焦点归还、头像菜单分隔线与危险色退出登录；390 窄屏保留头像入口，49 页无横向溢出。
- **无障碍**：统一 `focus-visible` 焦点环、`aria-busy` / `aria-invalid` / `aria-describedby` / `aria-expanded` / `aria-pressed`；Backup 计划名、Preferences 审计号、RecordImport 清除文件名改为语义化 `<button>`。

### 工程与门禁

- `check:polish` 由阶段 0 报告模式转为**默认强制门禁**：文案孤立缩写、标签一致、骨架白名单、异步按钮 busy、可点击元素按压五类任一非 0 退出 1（`--report` 仅排查）；异步按钮按 `async + await` 处理器实现判定，不做逐文件白名单。
- 门禁接入 CI（`.github/workflows/ci.yml`）与 `scripts/release.mjs`；`docs/aurora-terms.md` 更新为默认门禁口径。
- `check:shell` 扩充至 **447 项**；`capture-polish-baseline.mjs` 支持 `--label` 与 `--fixtures=auth`，归档阶段 14 最终截图 376 张与逐页前后对比画廊。
- 修复门禁发现的问题：AccountSecurity 绑定 / 完成二次验证、Schedules 新建 / 编辑计划、DomainWorkspace 与 Users 重新加载补 busy；Alerts 目标、Approvals 标题、Schedule 日程条补按压；Graph 节点按压改用独立 `scale` 属性避免覆盖 SVG 坐标。

### 验证

- 前端检查：`check:polish`（强制）、`check:shell` 447 项、`check:ui` 44 路由、`check:api`、`check:i18n`、`test:logic` 419 项、`vue-tsc`、`build` 全部通过。
- 路由巡检：`check:v2` 在 mock 与真实后端（SQLite 测试库 + 生产构建）下各 43 条路由全部通过。
- 真实后端关键流程 E2E：12 项通过；49 页 390 窄屏横向溢出 0、JS 错误 0；阶段 14 最终截图 376 张、页面 JS 错误 0。
- 详细报告：`/workspace/dnsmgr-UI细节打磨报告.md`；对比画廊：`/workspace/dnsmgr-v2/img/polish-final/compare/index.html`。
- 版本号统一升至 `1.39.0`（前端、后端与文档站点）。

## [1.38.0] - 2026-12-17

Aurora UI 整体替换旧版界面，并把此前登记在 `frontend/src/aurora/unbacked.ts` 的 17 组接口缺口收口为 16 组真实接入、1 组明确移除（依赖编排）。

### 新增

**界面（Aurora UI）**

- 全新 `/v2/*` 工作台取代旧版页面：覆盖总览、风险与待办、域名工作台、CDN 站点、证书、任务中心、备份、审计、告警、凭据、部署账户、通知、系统设置等 45 个页面。
- 浅色/深色主题、桌面/平板/移动端响应式布局；登录、注册、安装向导与接受邀请页支持简体中文 / English。
- 旧地址（`/dashboard`、`/cdn-zones/...` 等）保留兼容跳转；依赖编排 `/v2/chains` 跳转任务中心，导航不再展示。

**接口与能力（16 组）**

- **关于 / 运行记录 / 用户邀请 / 资产图谱 / 风险与待办**（P0）：真实版本与更新检查、失败作业重跑（`POST /api/jobs/:id/retry`）、一次性邀请链接与 `/accept-invite` 页面、按可见范围聚合的资产图谱、按用户隔离的忽略/稍后状态。
- **边缘任务 / MCP 管理 / 通知渠道 / 站点安全**（P1）：边缘任务映射既有刷新预热与计划任务、MCP 令牌与只读模式、六个真实通知渠道与事件路由/静默/重发、站点级安全能力表（不支持的厂商明确拒绝）。
- **失败重试 / 事故复盘 / 值班交接**（P2）：
  - 失败重试：`retry_policy` + `retry_task`，后台扫描失败/部分成功作业按同类规则分类入队、退避重试或耗尽处理；复用 `async_job` 与既有执行器。
  - 事故复盘：`incident` / `incident_action` / `incident_event`，状态机与只拼真实来源的时间线，改进项跟进。
  - 值班交接：排班、换班/替班、催办、升级、值班静默；新告警按当日排班写入通知日志并防重。
- **站点策略 / 变更审批 / 单点登录 / 目录同步**（P3）：
  - 站点策略：首期支持强制 HTTPS 与缓存时长（至多一条路径条件），复用厂商通道下发，逐站点记录 synced / failed / na。
  - 变更审批：4 条默认规则、风险分、四眼原则、驳回/撤回/过期；首期自动执行器支持「删除域名」，执行需重输密码。
  - 单点登录：OIDC 授权码 + PKCE，发现文档、state/nonce、RS256 验签、一次性 ticket；密钥加密落库且只写不读；强制 SSO 保留本地超管应急入口。
  - 目录同步：SCIM 2.0 只读拉取用户与组，差异预览后手动应用；保护本地超管与 SSO 绑定账号，停用即写 `token_version` 使旧会话失效。
- **凭据中心 / 部署账户 / 告警中心 / 任务健康 / 个人设置**：凭据轮换排期与回滚、应急吊销、部署账户加密与验证、派生告警的认领/静默/关闭/误报、逐日任务记录、可信设备与恢复码等。
- **新增数据表 43 张**：启动时由 `migrate.ts` 自动创建，无需手工执行 SQL。

### 变更

- `Dockerfile` 运行阶段恢复为 root，兼容既有部署中 root 属主的 `/app/data/config.json`，避免升级后读取失败。
- `scripts/release.mjs` 发布前检查与 CI 对齐：移除已废弃的 `check:format`，改为执行后端 `tsc`、`check:mcp`、`check:audit`、`check:backup`、`check:p0-api`～`check:p3-api`，前端 `vue-tsc`、`check:i18n`、`check:ui`、`check:shell`、`check:api`、`test:logic` 与构建。
- 审计目录补齐 51 条写路由的精确映射（403 条写路由中 399 条精确映射、4 条安装向导跳过、0 条 fallback）。
- 版本号统一升至 `1.38.0`（前端、后端与文档站点）。

### 升级说明

- 从 `1.37.8` 升级时可直接覆盖镜像/代码，启动迁移会在原库上幂等创建 43 张新表；实测旧库 47 张表 → 90 张表，原有用户、域名与系统配置保持不变。仍建议升级前先导出一次整站备份。
- 既有数据卷无需调整权限；若使用自定义非 root 运行方式，请确认 `/app/data` 可写。
- 依赖编排（`/api/chains`）已移除，导航不再展示，历史 URL 跳转任务中心。
- 前端业务界面目前以中文为主；登录、注册与安装向导支持中英文切换。

### 首期能力边界

- 单点登录仅支持 OIDC；SAML 2.0 与 LDAP 暂未支持（配置页选项置灰）。
- 目录同步仅支持 SCIM 2.0 只读、手动应用，不内置定时同步。
- 站点策略首期仅支持强制 HTTPS 与缓存时长；不支持条件扩展与下发前的 diff 预览。
- 变更审批自动执行器首期仅接入「删除域名」，其余类型执行时提示回原页面操作；紧急通道未启用。
- 事故复盘不包含失败率曲线与影响用户数（缺少对应数据源）；值班交接不包含休假顶班与外呼。
- 流量指标仍为账户级汇总，站点级 zone 维度尚未采集。

### 验证

- 前端检查：`check:api`（630 条后端路由 / 275 个前端调用点 / 剩余 1 组已登记的已移除能力）、`check:shell` 290 项、`test:logic` 419 项、`check:ui`、`check:i18n`、`vue-tsc` 与 `build` 通过。
- 后端检查：`tsc`、`check:mcp`、`check:audit`、`check:backup`、`check:sqlite`、`check:p0-api`～`check:p3-api` 通过。
- 数据兼容：MariaDB 10.11 下 `check:mysql` 与 `check:cross`（SQLite → MySQL → SQLite）通过；`1.37.8` 真实库升级演练通过。
- 浏览器巡检：`check:v2` 在真实后端与 mock 模式下各 43 条 `/v2` 路由通过。

[1.39.10]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.10
[1.39.9]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.9
[1.39.8]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.8
[1.39.7]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.7
[1.39.6]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.6
[1.39.5]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.5
[1.39.4]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.4
[1.39.3]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.3
[1.39.2]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.2
[1.39.1]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.1
[1.39.0]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.0
[1.38.0]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.38.0
