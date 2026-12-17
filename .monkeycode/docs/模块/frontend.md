# frontend

Vue 3 SPA。开发时 Vite 5173 代理 `/api` 到 8082；生产构建写入 `frontend/dist`，由 Fastify static 托管。

## 结构

```
frontend/src/
├── main.ts / App.vue
├── router.ts              # 安装检测、登录、管理员前缀
├── api.ts                 # fetch 封装与 token
├── env.d.ts
├── aurora/AuroraShell.vue # v2 外壳：rail + 顶栏 + 抽屉（旧 layouts/MainLayout 已删）
├── stores/auth.ts         # Pinia，实际 token 在 api.ts
├── lib/admin.ts           # ADMIN_PREFIXES
├── lib/back.ts            # useBack(fallback)
├── lib/safe.ts            # 密钥掩码与表单 show 表达式
├── styles/base.css        # 仅文档级 reset（旧 tokens/responsive/ui-consistency 已删）
├── aurora/views/          # 45 个 v2 页面
└── views/                 # 3 个认证页（Login / Register / Setup，套 AuthLayout）
```

`vite.config.ts`：`allowedHosts: ['.monkeycode-ai.online']`；manualChunks 拆 `vendor-vue` / `vendor-ui` / `vendor-charts`；注入 `__APP_VERSION__`、`__BUILD_TIME__`。

## 关键文件

| 文件 | 目的 |
|------|------|
| `router.ts` | 首次 `GET /api/setup/status`；未安装强制 `/setup` |
| `api.ts` | Bearer；GET 把 body 编成 query；401 清 token 跳登录 |
| `lib/admin.ts` | 路径前缀匹配，`level>=2` 才进管理页 |
| `lib/back.ts` | 无历史时 300ms 后 push 父路由 |

## 依赖

**本模块依赖**: 后端 `/api`、naive-ui、vue-router、pinia、echarts、qrcode、`@vicons/ionicons5`

**依赖本模块的**: Dockerfile 第一阶段 `npm run build`

## 规范

- 页面数据一律 `api(method, path, body)`，不要直连 8082
- 管理入口同时改 `ADMIN_PREFIXES` 与 `aurora/nav.ts` 的菜单（旧 `MainLayout` 已删）
- 密钥输入框空提交时后端会保留原值；前端展示用掩码
- 不要调用 `$router.back()` 作为唯一返回手段
- **可点击的东西必须能用键盘点**：列表行 / 卡片加 `v-row`（全局指令，`App.vue` 外的任何组件直接用，不必 import）；轻量筛选、开关、返回这类用 `<button>`，不要用 `<div @click>` 或无 `href` 的 `<a>`。一屏内可点元素超过 30 个时改用 roving tabindex（整组一个 tab stop + 方向键），参考 `Schedule.vue` 的日历
- **新增页面调接口前先跑 `npm run check:api`**：前端调的每个端点，后端要么有路由，要么在 `src/aurora/unbacked.ts` 里按前缀登记（写明 renamed / missing 和原因）。开发期用 `VITE_MOCK=false` 至少走一遍，别只验 mock
- **字体是子集，不是完整版**：`src/aurora/fonts/*.woff2` 只含「基础区间 + 源码里出现过的字符」。改了文案、加了新符号后如果 `npm run check:shell` 报「源码里的字符字体都有」失败，跑 `python3 scripts/subset-fonts.py`（完整版在 `frontend/fonts-src/`，不要往 `src/` 放完整字体）
- **抽屉一律用 `aurora/components/AuroraDrawer.vue`**：宽度只有 `sm|md|lg|xl`（400/500/560/620），不再接受像素直传；`role`/`aria-modal`/`aria-label`/焦点陷阱/滚动锁都在组件里，页面只填内容和底栏
- 弹窗一律用 `AppModal`，二次确认用 `ConfirmDialog`；不要再拼 `.overlay + .modal`

侧栏分组（`aurora/nav.ts`）：概览、资产、服务商、自动化、观测、系统；另有关于。普通用户菜单会被 `requiresAdmin` 过滤。
