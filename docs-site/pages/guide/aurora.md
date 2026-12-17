---
title: 新版界面与迁移（v1.38.0）
categories:
  - guide
top: 70
---

# 新版界面与迁移（v1.38.0）

从 `v1.38.0` 开始，彩虹 DNS Pro 的前端整体替换为 **Aurora UI**（`/v2/*`）。旧版的 52 个页面不再注册路由，原有书签地址会在前端自动翻译到对应新版页面；后端 `/api/*` 与 `/api/v1/*`、旧版 API 兼容层均不受影响。

本页回答三件事：新版改了哪些入口、旧地址去哪里、`v1.37.8 → v1.38.0` 升级时需要注意什么。

## 访问入口

| 页面 | 地址 | 说明 |
| --- | --- | --- |
| 工作台首页 | `/v2/overview` | 访问 `/` 或 `/dashboard` 会落到这里 |
| 初始化安装 | `/setup` | 未安装时自动进入 |
| 登录 | `/login` | 配置单点登录后会出现企业账号入口；强制 SSO 时本地超管保留应急入口 |
| 注册 | `/register` | 按系统注册策略开放 |
| 接受邀请 | `/accept-invite` | `v1.38.0` 新增，一次性邀请链接落点 |

所有业务页面都挂在 `/v2/*` 下，只有安装、登录、注册、接受邀请四个公开页位于 `/v2` 之外。拼错的 `/v2/*` 地址会进入 404 说明页，不再静默跳回总览。

## 旧地址对照表

旧地址按「精确映射 → 带参数模式 → 前缀兜底」三层翻译，未识别的旧地址会回到 `/v2/overview`，不会出现 404。

### 常用页面

| 旧地址 | 新地址 | 备注 |
| --- | --- | --- |
| `/dashboard` | `/v2/overview` | |
| `/domains` | `/v2/domains` | 域名工作台为 `/v2/domains/:id` |
| `/domains/:id/records/import` | `/v2/domains/:id/import` | 导入记录拆为独立页面 |
| `/domains/:id/records`、`/weight`、`/alias`、`/recordlog` | `/v2/domains/:id` | 旧子页并入工作台对应面板 |
| `/dns-accounts`、`/cdn-accounts` | `/v2/providers` | 服务商与凭据 |
| `/cdn-domains`、`/cdn-zones` | `/v2/sites` | 站点列表 |
| `/cdn-zones/:aid/:zoneId` | `/v2/sites/:zoneId` | 站点工作台 |
| `/cdn-domains/:id/setting` | `/v2/sites` | |
| `/cdn-accounts/:aid/esa-api`、`/esa-console` | `/v2/providers` | |
| `/cloudflare/domains/:id/hostnames` | `/v2/sites` | |
| `/cloudflare/accounts/:id/tunnels` | `/v2/providers` | |
| `/cf-rules` | `/v2/site-rules` | 站点策略 |
| `/statistics`、`/statistics/:detail` | `/v2/analytics` | 维度切换合并在同一页 |
| `/cache-refresh`、`/preheat-tasks` | `/v2/edge-tasks` | 边缘任务 |
| `/dns-check`、`/dm-overview`、`/dm-tasks/*` | `/v2/probes` | 解析监控 |
| `/expire-notice` | `/v2/schedule` | 调度日历 |
| `/optimize-tasks/*`、`/optimize-settings` | `/v2/optimize` | 优选 IP |
| `/schedule-tasks/*` | `/v2/schedules` | 定时变更 |
| `/cert-accounts`、`/cert-cname`、`/cert-orders`、`/cert-settings` | `/v2/certificates` | 申请证书向导为 `/v2/certificates/new` |
| `/deploy-accounts` | `/v2/deploy-accounts` | |
| `/deploy-tasks`、`/deploy-*` | `/v2/deploy` | 部署任务 |
| `/backup` | `/v2/backup` | |
| `/my-backup` | `/v2/backup?tab=mine` | |
| `/my-accounts` | `/v2/backup?tab=vault` | 凭证保险库 |
| `/users` | `/v2/users` | |
| `/system-settings` | `/v2/settings` | 系统参数 |
| `/preferences` | `/v2/preferences` | |
| `/totp` | `/v2/account/security` | 安全设置（TOTP、可信设备、会话、恢复码） |
| `/mcp` | `/v2/mcp` | MCP 接入 |
| `/logs` | `/v2/audit` | 审计日志 |
| `/about` | `/v2/about` | 关于与更新 |

### 前缀兜底

以下旧路径前缀即使不是精确匹配，也会归到对应新版列表页：`/domains` → `/v2/domains`、`/statistics` → `/v2/analytics`、`/cert-` → `/v2/certificates`、`/deploy-` → `/v2/deploy`、`/dm-` → `/v2/probes`、`/optimize-` → `/v2/optimize`、`/schedule-` → `/v2/schedules`、`/cdn-` → `/v2/sites`。

## 新版功能入口

`v1.38.0` 同时把此前前端占位、后端没有对应能力的页面补齐为真实接口。各模块入口与首期边界如下：

| 功能 | 入口 | 谁能操作 | 首期边界 |
| --- | --- | --- | --- |
| 风险与待办 | `/v2/inbox` | 登录用户 | 聚合证书、域名、部署与凭据信号；稍后 / 忽略只影响本人视图 |
| 资产图谱 | `/v2/graph` | 登录用户 | 只画真实外键关系，按可见范围过滤 |
| 告警中心 | `/v2/alerts` | 登录用户 | 告警为派生结果；支持认领、静默、关闭、误报 |
| 值班交接 | `/v2/oncall` | 管理员排班 | 09:00 换班；换班保留替班标记；不含休假顶班与电话外呼 |
| 事故复盘 | `/v2/incidents` | 管理员 / 事故负责人 | 状态只能顺序推进；时间线只拼真实事件，不含虚构曲线 |
| 失败重试 | `/v2/retries` | 管理员管理策略 | 策略启用后才入队；复用异步任务队列，不另造执行器 |
| 站点策略 | `/v2/site-rules` | 管理员 | 首期只支持强制 HTTPS 与缓存时长（至多一条路径条件）；不支持的站点标「不适用」 |
| 变更审批 | `/v2/approvals` | 申请人与审批人 | 四眼原则；首期自动执行器只接「删除域名」，执行需重输密码，其余类型回原页面操作 |
| 单点登录 | `/v2/sso` | 管理员 | 仅支持 OIDC 授权码 + PKCE；SAML / LDAP 选项在页面置灰，暂未支持 |
| 目录同步 | `/v2/directory` | 管理员 | 仅支持 SCIM 2.0 只读拉取与手动应用；不自动停用本地超管与 SSO 绑定账号 |
| 服务商与凭据 | `/v2/providers` | 按账户权限 | 凭据加密落库、脱敏回显；轮换与探测按操作校验 |
| 凭据轮换 | `/v2/credentials` | 管理员 | 轮换计划、排期与回滚窗口 |
| 应急吊销 | `/v2/credentials/revoke` | 管理员 | 按步骤确认并记录核实结果 |
| 部署账户 | `/v2/deploy-accounts` | 管理员 / 账户所有者 | 支持常用部署类型；凭据明文不回显 |
| 通知渠道 | `/v2/notify` | 管理员 | 渠道参数沿用系统参数；支持事件路由、静默与发送记录重发 |
| MCP 接入 | `/v2/mcp` | 管理员 | 令牌复用 API Key；只读模式在协议层拒绝写工具 |
| 运行记录 | `/v2/runs` | 按作业可见性 | 仅失败 / 部分成功且类型有执行器的作业可重跑 |
| 用户与权限 | `/v2/users` | 管理员 | 邀请用户生成一次性链接（72 小时有效）；改角色 / 启停需重输密码 |
| 安全设置 | `/v2/account/security` | 本人 | TOTP、可信设备、登录会话与恢复码 |

::: tip 依赖编排已移除
`/v2/chains` 不再出现在导航中，访问会跳转到任务中心 `/v2/tasks`。原有的定时切换与任务队列继续可用；后续如需恢复编排，只考虑线性前置依赖，不再提供 DAG / 条件分支。
:::

## 从 v1.37.8 升级

### 数据库迁移

- 直接替换镜像或代码后启动即可，启动迁移会自动在现有库上创建 **43 张新表**（旧库实测 47 → 90 张表），无需手工执行 SQL，重复执行迁移幂等。
- 新增表覆盖失败重试、事故复盘、值班、站点策略、变更审批、单点登录、目录同步、告警状态、凭据轮换、部署账户与个人安全等模块。
- 实测原有用户、域名与系统配置在升级后保持不变；仍建议升级前先导出一次整站备份。

### 运行与权限

- 容器运行阶段保持 **root**：兼容既有数据卷中 root 属主的 `/app/data/config.json`（0600）。若自行改为非 root 运行，请先确认 `/app/data` 可读写。
- 敏感操作继续要求重输登录密码（如邀请用户、审批执行、备份还原、MCP 令牌吊销等）。
- 登出全部设备、修改密码、目录同步停用账号都会自增 `token_version`，旧的本地会话与 SSO 会话立即失效。

### 界面与语言

- 业务页面以简体中文为主；登录、注册、安装向导与接受邀请支持简体中文 / English。切换 English 时，偏好设置页会提示「部分页面仍为中文」。
- 旧版「左侧导航 + 顶部栏」改为新版分组侧栏与工作台布局；原有的列表页搜索、筛选、批量操作、空状态与深色主题保持可用。
- 旧地址跳转在浏览器端完成，不依赖后端重定向；外部系统若直接拼接前端地址，建议改用上表的新地址。

### 开发与发布脚本

- 前端校验脚本调整：`check:mobile` 已移除，改用 `check:ui`、`check:shell`、`check:api`、`test:logic`；浏览器巡检使用 `check:v2`。
- `scripts/release.mjs` 的发布前检查已与 CI 对齐，并移除不存在的 `check:format`。

## 常见问题

**旧书签打开后落到总览，是迁移丢了吗？**
不是。无法精确匹配的旧地址会回退到 `/v2/overview`；按上表从导航进入对应模块即可，原数据不受影响。

**为什么原页面里的某些入口不见了？**
旧版中部分入口没有真实后端数据源或能力（例如值班电话外呼、依赖编排、站点级安全三态开关），`v1.38.0` 按真实能力收敛：能做的接通，暂不支持的明确置灰或说明，不在页面上伪造状态。

**升级后需要重新配置通知、SSO 或目录同步吗？**
不需要。渠道配置、系统参数与原有账户数据继续沿用；SSO 与目录同步属于新能力，按需在「单点登录」「目录同步」页面配置后启用。

**旧版 API 客户端需要改吗？**
不需要。`/api/v1` 与兼容别名 `/api` 保持不变，旧版表单签名 API 兼容层（「系统设置 → 旧版接口兼容」）仍默认关闭、按需开启。

---

相关文档：[快速开始](/guide/)、[界面与导航](/guide/interface)、[迁移与兼容](/faq/migration)、[更新日志](https://github.com/ssdxftx/dnsmgr-Pro/blob/main/CHANGELOG.md)
