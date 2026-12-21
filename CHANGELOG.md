# 更新日志

本项目的所有重要变更都记录在此。版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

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

[1.39.2]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.2
[1.39.1]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.1
[1.39.0]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.39.0
[1.38.0]: https://github.com/ssdxftx/dnsmgr-Pro/releases/tag/v1.38.0
