# Workers 版与服务器版全量差异审计报告

- 报告日期：2026-12-01
- 最后更新：2026-12-06
- 服务器版版本：1.37.9
- Workers 版版本：0.31.0
- 服务器版基线提交：`6ba48ec fix(workers): 完成逐模块契约对齐与安全加固`
- 对比对象：`backend/src/routes/*.ts`、`backend/src/lib/*`、`frontend/src/*`、`workers/src/worker.ts`、`workers/schema.sql`
- 报告性质：差异审计与修复跟踪

状态说明：已完成 = 已在本轮落地并验证；设计排除 = Workers 版明确不提供。

## 1. 审计方法

本次对比覆盖五个层面：

1. 路由路径：提取后端 `app.get/post/put/patch/delete/all` 定义，提取 Workers 版 `path ===`、正则路由和动态 `RegExp`，统一参数占位后逐条比对。
2. 前端调用：扫描 `frontend/src` 中的 `api(...)` 与 `fetch(...)` 调用，核对 Workers 版是否有对应处理。
3. 数据表：比对后端 `schema-init.sql`、`migrate.ts` 与 `workers/schema.sql`、Workers 内建表。
4. 备份范围：比对后端 `backend/src/lib/backup/manifest.ts` 与 Workers `BACKUP_TABLES`。
5. 权限与行为：抽查 CDN、证书、域名、备份、保险库、API Key、MCP 等关键路径的权限和响应字段。

## 2. 结论摘要

Workers 版主链路覆盖完整。认证、用户、API Key、DNS 账户、域名与解析、证书、CDN 账户与加速域名、CDN 高级资源、Cloudflare、部署任务、事件、任务中心、系统设置、旧版 API、快捷登录、Cron 均有实现。

路由级差异集中在四组，当前状态如下：

| 路由组 | 状态 | 影响 |
|---|---|---|
| `GET /api/cdn/domains/options` | 已完成 | 管理员已可在用户编辑页选择 CDN 授权域名，CDN 站点设置和统计筛选恢复正常 |
| `/mcp` | 已完成 | JSON-RPC 主链路、认证、工具列表和核心工具调用可用，报告列出的高级 CDN、站点、证书、Cloudflare、DNS 检测工具组已补齐 |
| `/api/setup/*` | 设计排除 | Workers 版固定返回已安装，安装向导不可用 |
| `/api/vault/*` 部分接口 | 核心已完成 | 销毁、备份排除和状态能力已可用，恢复码入口按能力隐藏 |

厂商覆盖基本对齐：

| 类型 | 后端 | Workers 版 |
|---|---:|---:|
| DNS 厂商 | 22 | 22 |
| CDN 厂商 | 12 | 12 |
| 证书厂商 | 8 | 8 |
| 部署适配器 | 51 | 48 |

部署适配器未移植的 3 个是 `fnos`、`ssh`、`local`，依赖 Workers 不提供的本地文件系统或 SSH 能力。

## 3. P0 问题

### 3.1 `GET /api/cdn/domains/options` 已完成

当前状态：已完成并纳入 contract check。

后端实现：`backend/src/routes/cdn.ts:837`

修复前 Workers 版未实现该路由，请求会落到 `workers/src/worker.ts:30215` 的“接口不存在”404。

前端调用位置：

| 页面 | 位置 | 用途 |
|---|---|---|
| 用户管理 | `frontend/src/views/UserList.vue:412` | CDN 域名授权候选 |
| CDN 站点设置 | `frontend/src/views/CdnZoneSetting.vue:938` | 站点内加速域名列表 |
| 统计详情 | `frontend/src/views/StatisticsDetail.vue:351` | 域名筛选 |

实际影响：

- 管理员编辑用户时，`cdn_permission` 的域名候选为空，新增的 CDN 多租户授权功能无法在界面上完成授权。
- CDN 站点设置页加载域名失败。
- 统计详情页域名筛选为空。
- `workers/scripts/contract-check.mjs` 当前没有覆盖这个路由，因此既有自检不会报错。

修复建议：

- 在 Workers 版新增轻量域名清单接口，复用 `listCdnAccountsForUser` 和 `cdnDomainFilter`。
- 支持 `aid`、`zone_id`、`route`、`kw`、`limit`、`offset` 参数。
- 返回字段与后端保持一致：`id`、`name`、`aid`、`route`、`zone_id`、`status`。
- 将该路由加入 `contract-check.mjs` 的路由断言，并增加前端 `UserList.vue`、`CdnZoneSetting.vue`、`StatisticsDetail.vue` 调用断言。

### 3.2 `/mcp` 已完成

当前状态：已提供 MCP 端点并补齐报告列出的高级工具组。工具总数 44 个，新增 `cdn_rule_*`、`cdn_security_*`、`cdn_edge_*`、`cdn_traffic_*`、`cdn_billing_*`、`cdn_esa_api`、`cdn_zone_manage`、`cdn_cache_manage`、`cert_order_manage`、`cf_rules_manage`、`dnscheck_manage`。

后端实现：`backend/src/routes/mcp.ts:145`

后端 MCP 能力包括：

- JSON-RPC 2.0 请求处理
- API Key 认证和旧版 `Bearer <uid>:<apikey>` 兼容
- 工具注册表与工具调用
- 限流、审计和响应大小限制
- `initialize`、`ping`、`tools/list`、`tools/call`

前端入口：

- `frontend/src/router.ts:65`：`/mcp` 页面
- `frontend/src/layouts/MainLayout.vue:265`：系统菜单“MCP 接口”
- `frontend/src/views/McpAccess.vue:48`：展示 `${origin}/mcp` 地址

修复前 Workers 版没有 `/mcp`，请求会落到静态资源，MCP 客户端拿不到 JSON-RPC 响应。

关联不一致：

- `workers/src/worker.ts:17587` 的 `/api/about` 没有返回 `mcpLegacy`，后端在 `backend/src/routes/about.ts:20` 返回。
- `workers/src/worker.ts:128` 的 `SETTING_KEYS` 没有 `mcp_legacy_enable`，系统设置里的 MCP 旧版兼容开关不会生效。
- Workers 版系统设置的敏感项正则没有 `mcp_legacy_`，后端在 `backend/src/routes/system.ts:48` 包含。

修复建议：

- 完整方案：在 Workers 版实现 `/mcp`，至少覆盖 `initialize`、`ping`、`tools/list`、`tools/call`，并复用现有 API Key 认证和审计。
- 过渡方案：隐藏 MCP 菜单和 `/mcp` 路由，或让页面明确提示“Workers 版暂不支持 MCP”，避免展示死接口。
- 无论采用哪种方案，都应补齐 `about.mcpLegacy` 和 `mcp_legacy_enable` 设置键，保持前后端契约一致。

## 4. P1 问题

### 4.1 整站备份表覆盖不完整（已完成）

当前状态：`BACKUP_TABLES` 已扩展到 37 张并完成整站备份导出验证。

修复前 Workers 版 `BACKUP_TABLES` 在 `workers/src/worker.ts:3091`，包含 22 张业务表。后端备份清单在 `backend/src/lib/backup/manifest.ts:5`，覆盖 33 张表。

修复前遗漏、本轮已补入的业务表：

| 分类 | 已补入表 | 修复前影响 |
|---|---|---|
| CDN 本地站点 | `cdn_zone` | 站点缓存、套餐、自定义配置丢失 |
| CDN 域名配置 | `cdn_domain_setting` | 访问控制、缓存规则等配置丢失 |
| CDN 高级资源 | `cdn_resource` | 函数、KV、规则、安全、共享 CNAME、源站组、负载均衡、四层、多通道、推理、媒体等本地资源丢失 |
| CDN 任务 | `cdn_cache_task`、`cdn_preheat_task` | 刷新和预热任务丢失 |
| 容灾监控 | `dmtask`、`dmlog` | 监控任务和日志丢失 |
| 解析检测 | `dns_check_task` | 检测任务丢失 |
| 优选 IP | `optimizeip` | 优选任务丢失 |
| 定时切换 | `sctask` | 定时切换任务丢失 |
| 事件 | `event_subscription`、`event_delivery` | 事件订阅和投递记录丢失 |
| Cloudflare 规则 | `cf_rule_credential` | 规则凭据丢失，需要重新配置 |
| 日志类 | `cert_link_log`、`record_log` | 证书联动日志、解析操作日志丢失 |

运行态表如 `legacy_nonce`、`qq_nonce`、`totp_replay`、`token_revocation`、`async_job`、`backup_job`、`backup_chunk`、`runtime_meta` 不进入备份可以接受。上述业务表缺失会导致恢复后数据不完整。

修复建议：

- 扩展 `BACKUP_TABLES`，至少加入 `cdn_zone`、`cdn_domain_setting`、`cdn_resource`、`cdn_cache_task`、`cdn_preheat_task`、`dmtask`、`dmlog`、`dns_check_task`、`optimizeip`、`sctask`、`event_subscription`、`event_delivery`、`cf_rule_credential`。
- 评估 `cert_link_log`、`record_log` 是否按日志开关控制。
- 在 `contract-check.mjs` 中增加备份表清单断言，防止后续新增表再次遗漏。
- 增加整站备份导出后恢复的烟测，核对上述表行数。

### 4.2 服务端备份与 Workers 备份格式不兼容（已完成）

当前状态：已支持读取服务器版 `.dnsmgrbk` 归档，需在导入时额外提供服务器版的 32 字节 Base64URL `backup_key`。

实现内容：

- `/api/backup/import` 自动识别 `DNSMGRBK` 文件头，不再把二进制归档当作 Workers 文本信封解析。
- 校验归档版本、`backup_key`、头部 check 和 HMAC 签名，使用 AES-256-GCM 解密并解压归档 JSON。
- 将服务器版表名映射到 Workers 表名，如 `user` → `users`、`config` → `app_setting`。
- 映射 `user.password` → `users.password_hash`，为缺失的 `users.expire_at` 补充默认值。
- 恢复时按目标表实际列过滤，忽略服务器版新增列，避免跨版本列差异导致整表失败。
- 跳过 `user_vault`、`domain_alias`、`cdn_cache_rule` 等 Workers 无对应结构的表，并在 `migration.skipped_tables` 返回。
- 口令加密归档（`kdf.algo = scrypt`）当前返回明确提示，要求使用 `backup_key` 归档或在服务器版导入。

验证：

- 使用服务器版 `writeArchive` 生成含 `announcement`、`user` 表的测试归档。
- 通过 `/api/backup/import` 的 `dry_run=true` 成功解析，返回 `users: 1`、`announcement: 1`，并返回 `migration.source = server-archive`。

### 4.3 保险库接口缺失，前端按钮仍可见（核心已完成）

当前状态：销毁、备份排除、状态能力和前端能力开关已完成；口令模式和恢复码仍按便捷模式限制处理。

Workers 版已实现：

- `GET /api/vault/status`
- `POST /api/vault/init`
- `POST /api/vault/unlock`
- `POST /api/vault/lock`
- `POST /api/vault/backup-exclude`
- `POST /api/vault/upgrade`
- `POST /api/vault/downgrade`

后端还提供：

| 接口 | 后端位置 | 状态 |
|---|---|---|
| `POST /api/vault/passphrase` | `backend/src/routes/vault.ts:122` | 未实现，便捷模式下前端隐藏 |
| `POST /api/vault/recover` | `backend/src/routes/vault.ts:195` | 未实现，便捷模式下前端隐藏 |
| `POST /api/vault/recovery` | `backend/src/routes/vault.ts:220` | 已补入口，便捷模式返回明确提示 |
| `POST /api/vault/destroy` | `backend/src/routes/vault.ts:251` | 已完成私有资产清理 |
| `POST /api/vault/auto-unlock` | `backend/src/routes/vault.ts:276` | 已完成，返回便捷模式状态 |

前端调用：

| 功能 | 位置 | Workers 版表现 |
|---|---|---|
| 修改口令 | `frontend/src/views/MyAccounts.vue:385` | 口令模式按钮隐藏，CF 版不会进入该模式 |
| 设置恢复码 | `frontend/src/views/MyAccounts.vue:438` | 已按 `canSetRecovery` 隐藏 |
| 销毁保险库 | `frontend/src/views/MyAccounts.vue:509` | 已按 `canDestroy` 展示，接口可用 |

此外，`/api/vault/backup-exclude` 原先直接返回成功但状态固定为 `false`，本轮已改为持久化到 `vault_backup_exclude`，并让 `/api/vault/status` 返回真实值。

已实施：

- `destroy` 已完成便捷模式私有资产清理。
- `auto-unlock` 已完成状态返回。
- `backup-exclude` 已持久化，`vault/status` 返回真实值。
- 前端按 `canSetRecovery`、`canDestroy` 控制入口展示。

口令模式取舍：`passphrase` 和 `recover` 在 Workers 版不提供。Workers 运行时不提供 `node:crypto` 的 scrypt，只能用 WebCrypto PBKDF2；免费层单次请求仅 10ms CPU，强 KDF 会超限，弱 KDF 又会降低保险库安全性。因此 Workers 版明确使用便捷模式，私有凭据由平台 `CONFIG_KEY` 加密，前端按 `canSetRecovery=false` 隐藏口令和恢复码入口。

## 5. P2 问题（含完成状态）

| 问题 | 位置 | 影响 | 状态 |
|---|---|---|---|
| `about.mcpLegacy` 缺失 | `workers/src/worker.ts:17587` | 已返回 `mcp_legacy_enable` 真实状态 | 已完成 |
| `mcp_legacy_enable` 不在设置键中 | `workers/src/worker.ts:128` | 系统设置里的 MCP 开关已可保存并生效 | 已完成 |
| 缺少 `Idempotency-Key` | 后端 `backend/src/lib/idempotency.ts` | 已支持 24 小时幂等缓存、请求指纹校验和并发冲突 409 | 已完成 |
| 缺少通用分布式限流 | 后端 `backend/src/lib/rateLimit.ts` | 已通过 D1 `rate_limit` 表对认证写请求和备份、证书、CDN、DNS 检测高成本操作限流 | 已完成 |
| Metrics 不完整 | `workers/src/worker.ts:17512` | 已补充异步任务、通知重试和维护模式指标 | 已完成 |
| 安装器接口缺失 | `workers/src/worker.ts:17571` | Workers 固定已安装，安装向导不可用，属于设计排除 | 设计排除 |
| 保险库口令模式缺失 | `workers/src/worker.ts:18844` | Workers 无 scrypt 且免费层 CPU 预算不足，明确使用便捷模式；凭据由 `CONFIG_KEY` 加密，口令/恢复码入口隐藏 | 设计排除 |
| 异步通知队列缺失 | 后端 `backend/src/lib/monitor/msgNotice.ts` | 已新增 `notification_retry` 队列，失败通道按 1/5/15/30 分钟退避重试，最多 5 次 | 已完成 |
| 操作日志来源不同 | `workers/src/worker.ts:19667` | `/api/logs` 已合并 `audit_log` 和历史 `log` 表，写操作同时落 `audit_log` 与 `log` | 已完成 |

权限行为差异：

- Workers 版高级 CDN 账户页面使用 `visibleCdnAccount`，只允许管理员或私有账户所有者；后端 `canReadCdnAccount` 允许授权共享账户读取。当前这些页面在前端仅管理员可见，影响较低。
- Workers 版域名别名和权重解析统一要求管理员，后端对具备整域名权限的用户开放。前端多为管理员入口，影响较低。

## 6. 已对齐或属于实现替代

以下差异属于表结构或实现方式不同，不构成功能缺失：

| 服务器版 | Workers 版 | 说明 |
|---|---|---|
| `user` | `users` | 表名不同 |
| `config` | `app_setting` | 配置统一存键值表 |
| `cdn_cache_rule` | `cdn_domain_setting.cache` | 缓存规则存 JSON |
| `cdn_stat_data` | `app_setting` | 统计缓存存键值表 |
| `domain_alias` | DNS 厂商 API | 直接调用 DNSPod，不落本地表 |
| `user_vault` | 平台 `CONFIG_KEY` | 仅便捷模式，属于运行时限制 |

已确认对齐的能力：

- `cdn_permission` 表、按域名授权、只读控制、创建权限校验、DNS 自动联动 CNAME。
- CDN 账户列表 `can_edit`、`can_create`、`config_state: delegated`。
- CDN 域名列表 `access`、`access_source`、`can_freecert`、`can_certapply`、`can_certlink`。
- CDN 域名详情 `access` 和写操作权限守卫。
- 用户删除清理 `cdn_permission`。
- 整站备份包含 `cdn_permission`。
- CDN 站点、加速域名、证书、线路切换、刷新预热、高级资源、事件、任务。
- 22 种 DNS 厂商、12 种 CDN 厂商、8 种证书厂商。
- 48/51 部署适配器。
- Cloudflare Tunnel、Cloudflare for SaaS、Cloudflare 规则。
- 旧版 API、快捷登录、Cron、审计、注册、公告、系统设置。

## 7. 修复优先级

1. `GET /api/cdn/domains/options`：P0，已完成，直接阻塞 CDN 多租户授权界面。
2. `/mcp`：P0，已完成，主链路、核心工具和报告列出的高级工具组均可用。
3. 备份表扩展：P1，已完成，避免整站恢复丢失 CDN 配置、任务和事件。
4. 跨版本备份格式：P1，已完成，支持带 `backup_key` 的服务器版归档导入。
5. 保险库按钮与接口：P1，核心已完成，销毁、状态、备份排除和前端能力开关已落地；口令模式属于 Workers 设计排除。
6. P2 项：已完成，`mcpLegacy`、`mcp_legacy_enable`、Idempotency-Key、通用限流、Metrics、异步通知队列和操作日志口径均已处理。

## 8. 验收清单

代码检查：

```bash
cd /workspace/workers
npm run check
```

`contract-check.mjs` 已新增并纳入：

- 路由断言：`/api/cdn/domains/options`、`/mcp`
- 字段断言：`mcpLegacy`
- 设置键断言：`mcp_legacy_enable`
- 备份表断言：`cdn_zone`、`cdn_domain_setting`、`cdn_resource`、`dmtask`、`dns_check_task`、`sctask`、`optimizeip`、`cdn_preheat_task`、`cdn_cache_task`、`event_subscription`、`cf_rule_credential`
- 工程配套断言：Idempotency-Key、分布式限流、服务器版归档解析、通知重试队列、操作日志合并、MCP 高级工具组

运行时烟测：

1. 管理员调用 `/api/cdn/domains/options` 返回可见域名。
2. 管理员在用户编辑页选择 CDN 域名并保存，`cdn_permission` 生效。
3. 普通用户登录后仅能看到授权 CDN 域名，只读授权写操作返回 403。
4. `/mcp` 返回 JSON-RPC 响应，未认证返回 401。
5. 整站备份导出后恢复，核对 CDN 站点、域名配置、高级资源、监控任务、检测任务、定时任务、事件订阅和 Cloudflare 凭据。
6. 保险库“设置恢复码”“销毁保险库”返回明确结果，或按钮在便捷模式下隐藏。
7. `backup-exclude` 保存后刷新页面仍保持设置。

## 9. 结论

报告列出的 P0、P1 和 P2 项已全部落地或给出明确边界：CDN 授权域名清单、MCP 端点及高级工具组、整站备份表、跨版本归档导入、保险库核心能力和工程配套均已补齐。剩余明确边界是保险库口令模式，Workers 版继续使用便捷模式。

## 10. 本轮实施进度

本轮已落地 P0 和 P1 的核心部分：

| 项目 | 状态 | 说明 |
|---|---|---|
| `GET /api/cdn/domains/options` | 已完成 | 支持 `aid`、`zone_id`、`route`、`kw`、`limit`、`offset`，复用 `cdnDomainFilter` 权限过滤 |
| `/mcp` 端点 | 已完成 | 支持 X-API-Key 和旧版 Bearer 认证、`initialize`、`ping`、`tools/list`、`tools/call`、限流和审计，工具总数 44 个 |
| `about.mcpLegacy` | 已完成 | 返回 `mcp_legacy_enable` 的真实状态 |
| `mcp_legacy_enable` 设置 | 已完成 | 加入 `SETTING_KEYS`、默认值和敏感设置二次确认规则 |
| `/mcp` 路由优先级 | 已完成 | 写入 `wrangler.jsonc` 的 `run_worker_first`，避免被静态资源处理器拦截 |
| 整站备份表 | 已完成 | `BACKUP_TABLES` 从 22 张扩展到 37 张，覆盖 CDN 站点与高级资源、监控/检测/定时任务、事件和 Cloudflare 凭据 |
| 保险库备份排除 | 已完成 | `backup-exclude` 持久化到 `vault_backup_exclude`，`vault/status` 返回真实值 |
| 保险库销毁 | 已完成 | 便捷模式下校验登录密码和 `DESTROY` 确认后清理私有账户、域名、CDN、证书、任务、备份和授权 |
| 保险库按钮 | 已完成 | 前端根据 `canSetRecovery`、`canDestroy` 能力字段控制展示，避免点击 404 |
| 合同自检 | 已完成 | 新增 CDN 选项路由、MCP 认证、MCP 工具、保险库持久化、备份表和前端能力断言 |
| MCP 高级工具 | 已完成 | 新增 16 个工具，覆盖高级 CDN、规则、安全、边缘、流量、计费、ESA、站点、缓存、证书订单、Cloudflare 规则和 DNS 检测 |
| 跨版本备份 | 已完成 | 支持带 `backup_key` 的服务器版 `.dnsmgrbk` 归档解析、列过滤和表名映射 |
| Idempotency-Key | 已完成 | 24 小时缓存、请求指纹校验、并发 409 和 `X-Idempotency-Replayed` |
| 分布式限流 | 已完成 | D1 `rate_limit` 固定窗口，覆盖认证写请求及备份、证书、CDN、DNS 检测高成本操作 |
| Metrics 扩展 | 已完成 | 新增异步任务、通知重试和维护模式指标 |
| 通知重试队列 | 已完成 | `notification_retry` + Cron 退避重试，最多 5 次 |
| 操作日志对齐 | 已完成 | `/api/logs` 合并 `audit_log` 与 `log`，写操作双写 |

验证结果：

- `cd /workspace/workers && npm run check` 通过，contract check 为 17 routes、27 fields、93 permission checks、16 frontend checks，`wrangler deploy --dry-run` 成功。
- `cd /workspace/frontend && npm run build` 成功。
- 本地运行时验证通过：管理员登录、CDN 域名轻量清单、MCP `initialize` / `tools/list` / `tools/call`（44 个工具）、X-API-Key 与旧版 Bearer 认证、未认证 401、`about.mcpLegacy`、保险库状态与备份排除持久化、保险库销毁清理私有 CDN 账户、整站备份导出、Idempotency-Key 重放、扩展 Metrics、服务器版归档 dry-run 导入。

明确边界：

- 保险库继续使用便捷模式，`passphrase` 和 `recover` 口令模式不在 Workers 版实现；原因是 Workers 无 scrypt，且免费层 10ms CPU 无法承载强 KDF。前端已按能力字段隐藏入口。
- 服务器版口令加密归档（scrypt）暂不支持在 Workers 解密，需使用 `backup_key` 归档或在服务器版导入。
- MCP 已补齐报告列出的工具组；后端未列入本报告的其他运维工具如 `user_manage`、`system_manage` 仍可按需后续追加。
## 11. 免费层兼容性核验（2026-12-02）

核验依据：Workers Free 为每天 10 万请求、每次调用 10ms CPU、50 个子请求、128MB 内存；Cron Trigger 同样受 10ms CPU 限制；D1 Free 为单库 500MB、账户 5GB、每天 500 万行读取、10 万行写入。

结论：Workers 版默认运行免费层兼容模式，核心登录、DNS/CDN 管理、MCP、ECC 证书和小数据备份可以运行。大型备份、多域名证书、高并发通知和事件分发仍建议使用 Workers Paid。

本轮已修复的免费层问题：

| 问题 | 修复 |
|---|---|
| 生产配置强制 `MOCK_DNS=1` | 从 `wrangler.jsonc` 移除，本地继续通过 `.dev.vars` 启用 |
| 冷启动串行执行 66 条 DDL | 改为单次 `db.batch()`，子请求从 66 降到 1 |
| `/api/system/settings` 读取 72 个设置项产生 72 次查询 | 改为一次 `SELECT key, value FROM app_setting` |
| 整站备份逐表读取 37 次 | 改为单次 `db.batch()` 读取 |
| 恢复时逐表删除并逐表 PRAGMA | 删除改为单次批量，列信息和插入语句按批合并 |
| `audit_log`、`backup_chunk`、`notification_log` 缺少索引 | 新增时间和任务索引，降低 D1 扫描行数 |
| `log`、`notification_log` 不清理 | Cron 按 `audit_retain_days` 同步清理 |
| 通知重试每轮最多 20 条 | 降为 5 条，避免免费层 50 子请求上限 |
| `performance.memory` 在 Workers 不存在 | 移除恒为 0 的堆内存指标 |

默认免费层模式：

| 能力 | 免费层行为 |
|---|---|
| 登录/改密 | 新建密码哈希默认 PBKDF2 5000 次，可用 `PBKDF2_ITERATIONS` 覆盖（1000-100000） |
| 请求体 | API 最大 512KB，MCP 最大 256KB，备份导入 1MB，超过返回 413 |
| 幂等键 | 无 Content-Length 或请求体超过 256KB 时跳过幂等缓存，避免大请求哈希占用 CPU |
| 证书 | ACME 强制 ECC P-256，单订单最多 2 个域名，轮询次数降为 5 次，DNS 等待降为 3 次 |
| 备份 | 站点备份最多 2000 行、1MB，自动排除审计日志；保留最多 3 份、7 天；付费层统一上限 10000 行/8MB |
| 备份导入 | 文件最大 1MB，解压后最大 4MB，恢复前再次校验行数和大小 |
| 定时任务 | 免费层按 15 分钟槽位轮转，每分钟只执行一类任务，每类最多 1 条；关闭 CDN 统计缓存刷新 |
| 日志 | 保留 7 天，免费层跳过 `log` 双写，保留 `audit_log` |
| 通知/事件 | 每轮最多重试 1 条通知，最多分发 2 个事件订阅，事件投递 1 次、5 秒超时 |
| 认证 | 单请求内缓存认证结果，避免重复 JWT 校验和用户查询 |
| 冷启动 | `runtime_meta.schema_version` 命中后跳过 66 条 DDL 和列迁移 |
| 出站 TCP | 免费层禁用直连 SMTP 和 TCP 端口检测，明确提示改用 HTTP/SendCloud/阿里云邮件推送 |
| PFX | 证书详情不再在 Worker 生成 PFX，改由浏览器按需用 node-forge 生成；免费层旧 API 返回明确错误 |
| 分页 | 免费层 CDN 列表最多 2 页；需要逐域名查询详情的场景每页最多 20 行，普通分页最多 20 页，避免子请求超限 |
| 解压 | gzip 解压上限 4MB/16MB，证书 ZIP 最多 50 个文件、10MB |

启用方式：不配置任何变量即免费层。需要满血付费层时设置 `PAID_TIER=1`，或兼容旧配置设置 `FREE_TIER_MODE=0`。

本地已验证：不配置变量时健康检查、登录、`/api/about` 能力返回、系统设置、整站小备份、手动 Cron 均成功；新建用户哈希为 `pbkdf2$5000$...`，免费层证书订单自动落为 ECC 256。设置 `PAID_TIER=1` 后 `/api/about` 返回 `tier=paid`。

仍需 Paid 或功能降级的硬限制：

| 场景 | 证据 | 影响 |
|---|---|---|
| 登录、注册、改密 | 免费模式 5000 次本机约 2.5ms；10 万次约 49ms | 免费模式可运行；旧 10 万次哈希需要先重置密码 |
| ACME 真实证书 | 免费模式强制 ECC 并减少轮询；RSA 2048 约 66ms、RSA 4096 约 1.2s | 免费模式支持小规模 ECC；RSA 和多域名订单需要 Paid |
| 整站备份/恢复 | 全量 JSON、gzip、AES-GCM 在内存中完成；免费模式限制 2000 行/1MB | 小数据可用；大数据需要 Paid 或 wrangler d1 export |
| 备份存储 | 免费模式保留 3 份、7 天，单份 1MB | 占用受控；大量备份仍会挤占 D1 500MB |
| Cron 自动化 | 免费模式每类任务每轮 1 条，关闭统计刷新 | 低频可用；大量到期任务同时触发仍可能超限 |
| 写请求配额 | 免费模式跳过 `log` 双写，保留限流、幂等和 `audit_log` | Free 每天 10 万行写入，适合个人低频管理 |

部署前还需要处理：

- `wrangler.jsonc` 的 `database_id` 当前是全零占位值，实际部署前必须替换为 `wrangler d1 create` 返回的真实 ID。
- 配置 `JWT_SECRET`、`CONFIG_KEY`、`DEMO_ADMIN_PASSWORD` 三个 Secret，缺失时首次请求会失败。
- 需要完整证书、备份、通知和自动化能力时使用 Workers Paid；免费层建议只开放基础 DNS/CDN 查询和轻量管理功能。

## 12. Cloudflare 运行时适配第二轮（2026-12-02）

本轮目标是把 Workers 版从“能跑”推进到“在 Cloudflare 运行时稳定跑”。

| 改动 | 说明 |
|---|---|
| 冷启动缓存 | 首次 bootstrap 成功后写入 `runtime_meta.schema_version`，后续 isolate 只做一次版本查询，跳过 66 条 DDL、列检查和种子写入 |
| Cron 轮转 | 免费层按分钟取模 15 个槽位，每分钟只跑清理/重试和一类任务；证书续签、备份、预热、DNS 检测、监控、部署、到期通知分散执行 |
| 备份双上限 | 免费层 2000 行/1MB，付费层 10000 行/8MB；读取前先 `COUNT(*)`，避免把超大表读进 128MB 内存 |
| 恢复批量 | 恢复插入从每 50 条刷新提升到每 100 条，减少 D1 子请求 |
| 压缩保护 | gzip 解压按块统计并限制输出大小，防止小压缩包解压放大占满内存；证书 ZIP 限制文件数和解压体积 |
| 多域名证书 | 单个证书订单最多 100 个域名，避免 CSR 和证书解析占用过多 CPU |
| 浏览器 PFX | `/api/cert/orders/:id/info` 只返回 PEM，PFX 在前端下载时动态生成，Worker 不再为查看证书详情执行 3DES PKCS#12 |
| 免费层网络能力 | 免费层禁用 `cloudflare:sockets` 的 SMTP 和 TCP 监控，返回可读提示；邮件建议使用 SendCloud/阿里云 API |
| 分页保护 | 免费层 CDN 站点最多 5 个、详情列表最多约 40 个、普通列表最多约 200 个；其他分页最多 20 页；批量 URL 操作最多 20 条；D1 写入按 100 条分批 |
| 请求体保护 | 解析前按 Content-Length 和文本长度双重限制；免费 API 512KB、MCP 256KB、备份导入 1MB；MCP 批量最多 3 条 |
| PBKDF2 上限 | 免费层即使配置 `PBKDF2_ITERATIONS` 也最多 10000，默认 5000，避免双哈希路径超过 10ms |
| ZIP/URL 限制 | 证书压缩包最多 50 个文件、解压后 10MB；CDN 刷新/预热免费层最多 20 条 URL |
| 索引补齐 | 为证书续签、备份计划、预热、DNS 检测、定时切换、优化、监控、域名到期补充索引；为域名、CDN 域名、证书域名、API Key、记录日志补充查询索引 |
| 契约自检 | contract-check 现为 17 routes、27 fields、93 permission checks、16 frontend checks |

本地验证：默认免费层下健康检查、登录、`/api/about`、证书详情、Cron 均返回 200；证书详情响应 `pfx: null`，由前端生成；`npm run check` 与 `npm run build` 通过，dry-run 体积 4277.63 KiB / gzip 700.61 KiB。

仍需注意：

- 免费层 CDN 站点最多同步 5 个；逐域名查询详情的列表最多处理约 40 个域名，完整同步需要 Paid 或分批处理。
- 免费层不支持直连 SMTP 和 TCP 端口监控，相关任务会返回明确失败信息。
- 大量数据的备份/恢复仍应使用 `wrangler d1 export/import`，不要依赖 Worker 内存内备份。


## 13. 单用户化与默认免费（2026-12-02）

Workers 版定位为部署者个人自用，本轮移除多用户体系，并把默认模式改为免费层。

| 项目 | 变更 |
|---|---|
| 默认模式 | 不配置环境变量即免费层；`PAID_TIER=1` 或 `FREE_TIER_MODE=0` 启用付费满血 |
| 登录 | 只允许 `is_super=1` 的唯一管理员登录；其他用户记录在迁移时清理 |
| 管理员 | `users` 表保留一条 `admin` 记录；启动时自动修正为超级管理员 |
| 注册 | 删除 `/api/register`、发码、注册码、邮箱验证码和相关前端页面入口 |
| 用户管理 | 删除 `/api/users`、`/api/user/domains`、用户 CRUD、禁用、重置他人密码、用户列表页面 |
| 权限体系 | 删除 `permission`、`cdn_permission` 表和授权读写；登录会话固定为管理员权限 |
| 公告 | 删除 `announcement` 表和 `/api/announcements`、`/api/system/announcements` 及前端入口 |
| 个人令牌 | 保留 `api_key` 表和单条个人令牌；删除多 Key 列表、scope、legacy Key、批量吊销入口；后端限制最多一个有效令牌 |
| 审计 | 保留审计日志，删除按用户筛选和活跃用户统计 |
| 备份 | 从备份表清单移除 `permission`、`cdn_permission`、`announcement`、`reg_code`、`reg_verify`；保留一条管理员 `users` 记录 |
| 迁移 | `BOOTSTRAP_VERSION` 升到 `2026-12-02.5`，启动时 `DROP TABLE IF EXISTS` 旧多用户表，并清理多余用户、旧版 API Key 字段和多余 API Key |
| 前端 | 删除注册页、用户管理页、系统设置注册/公告标签、登录页注册入口、MCP 旧版认证入口 |

本地验证：默认免费层 `/api/about` 返回 `tier=free`；`PAID_TIER=1` 返回 `tier=paid`；`/api/users`、`/api/register`、`/api/announcements`、`/api/system/announcements` 均返回 404；旧多用户表已从本地 D1 删除；个人令牌可调用 MCP `tools/list`，工具数 44；第二次创建令牌返回“已存在个人令牌”。

## 14. 免费层性能优化（2026-12-02）

在默认免费层基础上继续压缩免费层的 D1 写放大、子请求和 Cron 无效工作。

| 项目 | 变更 |
|---|---|
| DNS 检测 | 免费层单次最多检查 10 条记录；按 `name+type` 复用 DoH 查询，CNAME 代理探测复用同一缓存，避免 200 条记录触发 400+ 子请求 |
| 个人令牌 | `last_used_at` 改为最多 5 分钟更新一次，避免每个 GET/MCP 请求都写 D1 |
| MCP 计数 | 免费层改用 isolate 内存计数；付费层改用带清理的 `rate_limit` 表，不再向 `runtime_meta` 写入每分钟桶 |
| Cron 清理 | 免费层仅在 15 分钟槽位 0 执行日志清理；`last_cron` 每 5 分钟更新一次，减少每分钟 5 次 DELETE 和 1 次写入 |
| JWT 认证 | 用户查询合并吊销子查询，认证从 2 次 D1 读降为 1 次；HMAC CryptoKey 按 secret 缓存 |
| 免费层写限流 | 登录会话写请求使用 isolate 内存限流；付费层保留分布式限流 |
| 设置读取 | `settingGet` 增加 5 秒缓存，`settingSet` 主动失效；维护模式增加 3 秒缓存 |
| 审计 | `json()` 响应带 `x-api-code`，成功写请求不再二次解析响应；免费层审计 detail 上限 4KB；审计写入改由 `ctx.waitUntil` 异步执行 |
| MCP 内层认证 | `mcpCallApi` 通过 `internalAuthCache` 复用已认证用户，内层 `handleApi` 不再重复查 API Key、更新 `last_used_at` 或走 JWT 认证 |
| API Key 查询 | 前缀查询改为 `key_prefix IN (?, ?)`，SQL 直接过滤 `active`、`revoked_at`、`expires_at`，最多取 2 条再做哈希比对 |
| CDN 同步 | 账户域名同步改为 D1 `batch()`，每 100 条提交一次，避免逐域名 UPDATE/INSERT |
| 重依赖懒加载 | `node-forge` 改为 `getForge()` 动态导入；`deployProviders` 改为 `deployProvidersModule()` 动态导入，`yaml`、`fast-xml-parser`、`node-forge` 在首次部署/证书操作时才初始化 |
| MD5 | 新增纯 JS `md5Hex()`，替换 `node-forge` 的 MD5 用法；旧版 API、快捷登录和 DNSMGR 签名不再因 MD5 触发 forge 初始化 |

本地验证：`npm run check` 通过（17 routes、27 fields、93 permission checks、16 frontend checks，dry-run 4277.63 KiB / gzip 700.61 KiB）；免费层本地冒烟通过：个人令牌连续 GET 的 `last_used_at` 不变、MCP `tools/list` 不再新增 `runtime_meta` 计数行、MCP 工具调用复用内层认证、退出登录后旧 JWT 返回 401、异步审计落库、Cron 返回 200；`/api/deploy/providers` 与 MCP `list_provider_types` 均已验证懒加载部署商模块可用。

## 15. 服务器版移植回归核验（2026-12-03）

核验范围：部署商 48 个已移植实现、DNS 22 个厂商、证书 8 个厂商与 ACME 流程、共享 HTTP/TLS/加密工具。重点检查上游地址、方法、字段、签名、重定向、响应解析和 Node API 替换。

已修复的高风险问题：

| 类别 | 问题 | 修复 |
|---|---|---|
| 部署请求 | `safeFetchDeploy` 无条件跟随 3xx，吞掉 AMH、Kangle、Kangleadmin、Qzyun、Upyun、Cloudpanel 登录依赖的 302/Location/Set-Cookie；AliyunNew/AliyunOSS 的 3xx 拒绝失效 | 调用方 `redirect:"manual"` 时原样返回；跨域跳转剥离 `Authorization`/`Cookie`，307/308 跨域丢弃请求体；补 30 秒默认超时和字面量私有/元数据地址拦截 |
| 部署传输 | FTP 未配置 `secure` 时被当成明文 FTP；`insecure` 被静默忽略；不兼容服务器版环境变量 | 默认 FTPS；兼容 `ALLOW_INSECURE_DEPLOY` 与 `DNSMGR_ALLOW_INSECURE_DEPLOY`；`insecure` 明确报不支持；S3 改读 Worker `env` |
| DNS 默认线路 | ACME TXT、云端证书 TXT、CDN CNAME 同步、批量添加硬编码 `default`，华为/JDCloud/BT/青云/DNSLA/腾讯 EO 默认线路错误 | 新增 `defaultRecordLine()`，与服务器版 `DEFAULT_LINES` 对齐；批量添加补 Cloudflare 代理线路判断 |
| Route 53 | 带 `SetIdentifier` 的普通策略记录被当成别名记录，显示一个空值 | 仅 `AliasTarget` 走别名分支；策略记录逐值展示并按锁定记录处理 |
| GoEdge | 更新/删除只按 `nsRecordId` 操作，缺少域名归属校验，可跨域名越权 | 读取记录时校验 `nsDomainId`，更新、删除、启停、备注统一复用 |
| Cloudflare | 编辑暂停记录时提交剥离 `_pause` 的名称，静默重新启用 | 更新前读取当前状态，按 `_pause`/`__root___pause` 还原暂停名称 |
| DNS 字段 | DNSPod、DNSMgr 的 MX 从 `Priority` 读取；DNSPod 只发 `RecordLineId`；Technitium 缺 `APP` | 改读 `MX`；同时发送 `RecordLine` 与 `RecordLineId`；补 Technitium `APP` 读写 |
| DNS 检测 | 只取一页、未过滤暂停/空值、IP 文本比较导致 IPv6 误报 | 分页拉取并去重；跳过禁用和空值记录；补 IPv4/IPv6 二进制归一比较 |
| 证书 Cron | 只处理 `status=0`，云端证书进入 1/2 后永不自动续跑 | 改为 `status IN (0,1,2)`，由 Cron 继续轮询和完成签发 |
| ACME 轮询 | 验证/完成轮询仅 10-40 秒，正常 DNS 传播会误判超时 | 新增 `acmePoll()` 指数退避，免费层 8 次、付费层 10 次 |
| 云端证书密钥 | 腾讯云、阿里云、UCloud 固定申请 RSA-2048 | 按订单 `keytype/keysize` 映射 RSA/ECC 和 2048/3072/384 |
| ACME 密钥 | RSA-4096 被降级为 2048 | CSR 支持 2048/3072/4096 |
| ACME 账户 | 云端 `kid` 失效后不会自愈 | 捕获 `invalid account URL`/`KeyID header`，清空 `ext` 并重新注册 |

仍保留的明确边界：

- Kubernetes 自定义 CA 和客户端证书不移植：Workers `fetch` 无法注入客户端证书或自定义 CA。
- Workers 无法像服务器版一样解析并 pin 目标 IP；已拦截字面量私有/元数据地址和跨域敏感跳转，域名级 DNS rebinding 仍依赖平台网络策略。
- ACME 出站代理/反向代理不移植，Workers 环境不支持配置出站代理。
- FTP `insecure`（关闭证书校验）不支持。
- Cloudflare/Route 53 的 IDN punycode 仍使用普通小写归一，Unicode 域名可能需先转 ASCII。
- DNS 线路目录、DNSMgr 备注回退、Henet Zone ID 回退、ACME 备用链和 openssl PFX 格式仍与服务器版有差异，属于低风险或展示差异。

验证结果：`cd /workspace/workers && npm run check` 通过（17 routes、27 fields、93 permission checks、16 frontend checks，dry-run 4277.63 KiB / gzip 700.61 KiB）。本地 Worker 冒烟通过：`/api/deploy/providers` 返回 51 个部署商、mock 域名记录读取正常、DNS 检测任务可读、MCP `tools/list` 返回 44 个工具、Cron 返回 200。

## 16. 第二轮复查与修复（2026-12-03）

本轮重新从后端路由、CDN/DNS/证书厂商实现和前端调用契约出发做交叉核验，除复核第 15 节修复外，又定位并修复一批移植回归。

| 类别 | 问题 | 修复 |
|---|---|---|
| Cloudflare 记录状态 | `cfUpdateRecord` 用旧记录状态推导暂停状态，导致暂停/恢复全部失效，根记录暂停还会写成 `__root__` 主机 | 新增 `pausedOverride`，单条、批量、MCP 状态修改显式传入目标状态；普通编辑仍保留当前暂停状态 |
| ACME EAB | Workers 默认 `auto`，后端默认 `manual`；`auto` 时也优先使用表单里的旧 KID/Key | 默认改回 `manual`；`auto` 时严格重新获取 EAB，与后端语义一致 |
| 证书失败重试 | Cron 只处理 `status 0/1/2`，忽略 `isauto`、失败状态和退避，失败订单永不自动重试 | 纳入失败状态，限制 `retry2 < 3`，失败后 5 分钟退避；成功清零；ACME/云证书续签失败同样计数 |
| 证书吊销 | 只改本地 `status=4`，云端/ACME 证书仍然有效 | 新增在线吊销：腾讯云、阿里云、UCloud 和 ACME 调用 CA 接口，失败不再伪报成功 |
| 证书导入 | 导入证书的 RSA 密钥位数固定记为 2048 | 从证书 SPKI 解析 RSA 2048/3072/4096 和 ECC 256/384/521 |
| 证书清理 | 重置/删除云证书订单不清理已写入的验证 DNS | 重置和删除前读取云端状态并清理挑战记录 |
| EdgeOne 强制 HTTPS | 改写站点级 `ForceRedirectHTTPS`，影响同一 Zone 的所有域名 | 改为域名级 L7 规则，列表也按规则名识别 |
| EdgeOne 访问控制 | 规则名和条件不带域名，保存一个域名会覆盖/删除同 Zone 其它域名的 ACL | 规则名改为域名前缀，条件追加 `http.request.host`，只替换当前域名规则 |
| CDN 刷新/预热 | 未匹配任何加速域名的 URL 被记为成功；同名域名跨账户时随机选一个 | 未匹配返回失败；同最长后缀命中多个账户时拒绝提交 |
| CDN 建站回源 | 新建加速域名后不应用自定义回源协议、端口和 HOST，界面显示成功但云端仍是默认值 | 创建后调用 `cdnCloudUpdateOrigin`，失败在响应消息中提示可在详情页重试 |
| CDN 站点配置 | 域名级 `zone_setting` 只写本地 `app_setting`，从不更新云端 | EdgeOne 域名级配置改为读取当前 `DescribeL7AccSetting`、计算 diff 后调用 `ModifyL7AccSetting` |
| CDN 访问模式 | 百度、七牛、白山、CDNetworks、金山返回 `white/black`，前端只识别 `whitelist/blacklist` | 统一走 `cdnAccessOut` 归一化 |
| CDN 服务区域 | 云端同步把 `service_area` 固定为 `mainland_china` | 按云端 area 映射 mainland/overseas/global，新增和更新都同步 |
| 腾讯云 CDN | 只判断 `ForceRedirect.Switch=on`，把强制 HTTP 也显示成强制 HTTPS | 同时要求 `RedirectType=https` |
| 域名列表 | 管理员分页只返回当前页 `data`，缺少 `total` 和 `summary`，总数与统计卡片错误 | 增加聚合查询，返回总数、查询失败、通知、记录数、分类数、过期数 |
| 批量解析记录 | 只读取前 500 条建立索引，500 条后的记录无法批量操作；`group` 操作完全缺失 | 按目标记录分页拉取；补 DNSPod `ModifyRecordToGroup` |
| 解析记录搜索 | 列表无本地命中时只搜索 Cloudflare 域名 | 扩展到所有 DNS 厂商，免费层最多扫描 5 个域名，付费层 20 个 |
| 登录失败 | 密码错误返回 HTTP 401，前端当成登录态过期并清空 token | 改为 HTTP 200 + `{code:-1,msg}`，与后端一致 |
| 二次确认 | `/api/auth/reauth` 开启 TOTP 后仍只校验密码 | 强制校验 `current_code/totp_code` 并防重放 |
| 保险库销毁 | 开启 TOTP 后只校验密码；前端弹窗没有动态口令输入 | 后端强制 TOTP；`MyAccounts.vue` 在开启 TOTP 时显示动态口令输入并提交 `current_code` |
| 站点备份导出 | 整站导出未要求登录密码，前后端只在个人备份分支校验 | 导出前统一校验密码，支持前端 `X-Confirm-Password-B64` 头 |
| 备份任务列表 | 缺少 `summary`、`size`、`last_success_at`，前端显示“从未备份” | 补充分状态统计和最近成功时间 |
| 备份导入 | 不检查正在进行的恢复任务，replace 恢复残留运行态表 | 恢复中拒绝导入；replace 时清理日志、通知、限流、nonce 等运行态表 |

验证结果：`cd /workspace/workers && npm run check` 通过（17 routes、27 fields、93 permission checks、16 frontend checks，dry-run 4277.63 KiB / gzip 700.61 KiB）；`cd /workspace/frontend && npm run build` 通过。本地 Worker 冒烟：错误密码返回 HTTP 200 + `code:-1`；管理员登录成功；`/api/domains?limit=2` 返回 `total` 和 `summary`；`/api/backup/jobs` 返回 `summary` 和 `last_success_at`；无密码整站导出返回 400，错误密码头返回 400；正确密码导出成功并已删除测试备份任务；`/api/cert/providers` 中 ZeroSSL/Google 默认值为 `manual`；Cron 返回 200。

仍未对齐的明确项：

- 多用户 CDN 授权/共享账户已随单用户化删除，`cdn_permission` 不再恢复。
- 公告、注册、用户管理属于本轮单用户化设计排除。
- 保险库口令模式和恢复码为设计排除。
- MCP 工具集仍为 44 个，未覆盖后端全部管理工具（监控、定时任务、优选 IP、到期通知、Cloudflare Tunnel/Hostname、证书 CNAME 等）。
- 导入证书目前只修正密钥位数元数据，尚未实现证书公钥与私钥匹配校验。
- ACME 轮询预算仍短于服务器版（约 71 秒免费 / 111 秒付费，后端约 255 秒），慢 DNS 传播仍可能超时。
- 证书重置/删除可以清理云端验证 DNS，但待处理 ACME/云订单的取消仍受限于未持久化上游订单 URL。
- IDN 域名仍未转 punycode。
- 异步任务未持久化 `total/done/failed` 进度字段。
- 部署侧 Kubernetes 自定义 CA/客户端证书和域名级 DNS rebinding 防护仍受 Workers 运行时限制。

## 17. 第三轮逐模块复查（2026-12-04）

本轮按认证、DNS、证书、CDN、部署、备份与前端契约拆分为 6 个只读审计子任务，逐项对照服务器版实现后人工复核并修复。

| 模块 | 修复 |
|---|---|
| 认证/会话 | reauth 令牌增加用途隔离，不能再冒充登录会话；密码确认与 TOTP 增加 10 次/15 分钟限流；密码校验统一接受密码与 `X-Reauth-Token`；API Key 作用域损坏改为 fail-closed；API Key 增加 600 次/分钟限流并校验非法过期时间；旧版快捷登录每次请求校验兼容开关、域名和 SSO；系统设置支持 reauth 令牌；关闭未启用的 TOTP 不再要求动态码；新增 `/api/auth/password` 与前端修改密码入口；MCP 认证失败写审计；审计 CSV 防公式注入；非管理员审计查询按 uid 过滤 |
| DNS | 记录搜索返回 `Domain/_writable`，付费扫描 30 个域名并翻页；`limit=0` 返回全量；阿里云关键字改回 `KeyWord`；新增记录补备注；华为/火山/百度备注改为回读后更新；MX 0 不再被改成 1；DNSPod 线路改为动态读取；监控任务允许 type=0；定时切换校验单次时间；任务记录查找翻页；单条检测复用 IPv6 归一化；域名关键字 LIKE 转义 |
| 证书 | 订单处理增加租约锁；已吊销订单禁止重新处理；签发/续签成功重置 `cert_deploy` 并按 `cdn_domain_id` 自动联动部署；导入证书编辑保留自动续期；导入校验证书/私钥匹配、严格 PEM 和 SAN；证书 DNS 账户同名歧义拒绝；新建订单后台触发处理；腾讯云人工验证后仍调用 `CompleteCertificate`；重置清理锁与通知字段；UCloud 保留已购订单信息（购买后持久化仍受函数结构限制）；续签/部署应用时段窗口；订单支持 id/type 筛选；续签天数 0-60；失败状态细分；CDN 证书候选过滤过期 |
| CDN | 同步不再用 CDN 账户 ID 匹配 DNS 域名，不再清空 `did/status/cname/zone_id`；金山云识别 offline；EdgeOne/ESA 证书能力标记对齐；列表从联动订单推导 `cert_mode`；缓存规则严格校验路径与 TTL；关键字 LIKE 转义；CDNetworks/Wangsu 同步返回明确不支持；删除加速域名解除证书关联；账户删除同时检查 `cdn_domain_id` 与 link 数组 |
| 部署 | 跨域跳转剥离完整敏感头集合；补齐 IPv4-mapped IPv6 私网判断；拒绝过期证书和过期 CDN 候选；部署编辑与重置增加锁条件；执行前先加锁并复检状态；`task.info` 解密移入 try；明文私钥回退；FTP 写入/关闭 30 秒超时；部署 Cron 应用时段窗口 |
| 备份/前端 | 目的地、计划、远端浏览/删除/拉回、计划立即执行全部要求登录密码；远端下载按二进制读取并支持服务器版归档；合并恢复改用 `INSERT OR IGNORE` 避免覆盖；整站 replace 无条件清理审计日志；远端归档按文件名识别 user/site；上传失败改为任务失败；删除备份同时删除远端副本；个人导入恢复 `api_key`；修复 `/api/logs` 列名；端点变更强制重填凭据；计划立即执行检查维护模式并加锁；系统设置校验审计保留天数；MyBackup 增加服务器备份密钥输入；服务器版归档恢复保留当前管理员账号，避免 bcrypt/TOTP 不兼容导致锁死 |

验证结果：`cd /workspace/workers && npm run check` 通过（17 routes、27 fields、107 permission checks、16 frontend checks，dry-run 4379.28 KiB / gzip 718.42 KiB）；`frontend npm run build`、`check:i18n`、`check:format` 通过；后端 `tsc`、`check:mcp`、`check:audit`、`check:backup` 通过。本地 Worker 冒烟通过：reauth 令牌访问普通接口返回 401；`domains?limit=0` 返回全量；记录搜索返回 `Domain/_writable`；`/api/logs?domain=...` 不再 500；备份目的地/计划无密码创建、删除均 400；带 `X-Confirm-Password-B64` 创建和删除成功；密码修改后旧 token 401、新密码登录成功、再改回成功；EAB 默认 manual；Cron 200。

仍未对齐或属于平台边界：

- ESA 的 `certapply` 自动生成通配符订单流程尚未移植，当前仍可用免费证书与已签发订单联动。
- UCloud 购买成功后的 `CertificateID` 尚未在购买点立即持久化；失败重试仍可能重复购买。
- EdgeOne 历史服务器版哈希命名规则未做迁移兼容，纯新部署自洽。
- 华为云完整线路表仍为静态子集，dnsmgr 线路未做动态读取。
- DNS 检测免费 10 条/付费 200 条上限仍存在，结果未显式标记 truncated。
- MCP 工具集仍少于后端完整管理工具；异步任务未持久化 total/done/failed 进度。
- 部署私网/回环目标仍由 Workers 运行时限制拒绝；K8s 自定义 CA/客户端证书不支持。
- 证书待处理订单的上游取消、真实步骤日志、服务端 PFX 仍未完全对齐。

## 18. 边界项对齐（2026-12-06）

本轮逐项处理第 17 节列出的边界，除 Workers 运行时无法提供的部署私网/K8s 客户端证书外，其余均已落地。

| 边界 | 对齐结果 |
|---|---|
| ESA `certapply` 自动通配符订单 | 新增 `cdnApplyWildcardCert`：解析 EdgeOne/ESA 站点作用域，复用或创建根域 + 一级通配符证书订单，创建/复用自动部署任务，立即处理或后台触发签发；签发后通过 `cdn_domain_id` 自动上传绑定。证书覆盖判断支持一级通配符 |
| UCloud 购买点立即持久化 | UCloud 购买成功后立即写入 `cert_order.info` 并标记 `stage=purchased`；后续 CSR/验证记录获取失败时，重试复用已购 `CertificateID`，不再重复购买 |
| EdgeOne 历史哈希命名迁移 | 强制 HTTPS 与访问控制改用服务器版 SHA-1 前 12 位命名；读取同时兼容旧字面量规则，写入时复用旧规则并重命名为哈希名，清理重复旧规则；访问控制 IP 规则后缀对齐为 `ip_acl` |
| 华为云完整线路 | 引入服务器版 `huaweiLines.ts` 全量线路表，替换 6 条静态子集 |
| dnsmgr 动态线路 | 读取 `/api/domain/:id` 的 `recordLine` 动态生成线路，失败回退默认线路 |
| DNS 检测截断标记 | 免费 10 条/付费 200 条上限保留，响应新增 `truncated`；前端检测结果弹窗提示仅检测首批记录 |
| MCP 工具全集 | 新增 21 个 Worker 可执行工具，工具数 65，等于后端 69 个减去单用户化设计排除的 `user_*` 与 `announcement_*` 4 个；新增证书账户/部署/设置/CNAME、Cloudflare Hostname/Tunnel、容灾、优选IP、定时切换、到期提醒、操作日志、域名分类、系统管理 |
| 证书上游取消与步骤日志 | 重置/删除证书订单时调用腾讯云 `CancelAuditCertificate`、阿里云 `CancelPendingCertificate`、UCloud `CancelCertificateOrder` + `DeleteSSLCertificate`；新增 `cert_order_log` 表，记录购买、验证、签发、失败、重置等步骤，日志接口返回真实步骤 |
| 部署私网/K8s 自定义 CA | 保持 Workers 运行时边界：`fetch`/套接字无法连接私网、回环，也无法注入客户端证书或自定义 CA；继续在配置校验阶段明确拒绝并提示改用公网可达目标或前端证书导出 |

附带修复：API Key 作用域读取此前把 JSON 字符串 `["*"]` 当成逗号分隔文本，导致新建令牌的 MCP 工具列表为空；现改为先解析 JSON，再归一化作用域。

验证结果：`cd /workspace/workers && npm run check` 通过（17 routes、27 fields、107 permission checks、16 frontend checks，dry-run 4379.28 KiB / gzip 718.42 KiB）；`frontend npm run build`、`check:i18n`、`check:format` 通过。本地 Worker 冒烟：MCP `tools/list` 返回 65 个工具，新增工具调用 `operation_log_query`、`cert_settings_query`、`dmonitor_query`、`schedule_query`、`cert_cname_query` 均返回 `code:0`；DNS 检测响应包含 `truncated` 字段。

仍属平台限制：部署私网/回环与 K8s 自定义 CA/客户端证书不支持；免费层服务端生成 PFX 受 10ms CPU 限制，继续由前端生成或使用 PEM。单用户化设计排除的 `user_*`、`announcement_*` 工具不恢复。
