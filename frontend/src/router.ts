import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { getToken } from './api';
import { legacyTarget } from './lib/v2map';

/**
 * 只有三个公开页在 `/v2` 之外：安装向导、登录、注册。
 * 其余旧地址全部由 `legacyTarget` 翻译成 `/v2/*` —— 旧壳层（`layouts/MainLayout.vue`
 * 与 `views/` 下那 52 个页面）不再注册任何路由，也就不再被打包。
 */
const routes: RouteRecordRaw[] = [
  { path: '/setup', component: () => import('./views/Setup.vue'), meta: { public: true } },
  { path: '/login', component: () => import('./views/Login.vue'), meta: { public: true } },
  { path: '/register', component: () => import('./views/Register.vue'), meta: { public: true } },
  { path: '/accept-invite', component: () => import('./views/AcceptInvite.vue'), meta: { public: true } },
  {
    path: '/v2',
    component: () => import('./aurora/AuroraShell.vue'),
    children: [
      { path: '', redirect: '/v2/overview' },
      { path: 'overview', component: () => import('./aurora/views/Overview.vue'), meta: { title: '总览' } },
      { path: 'inbox', component: () => import('./aurora/views/Inbox.vue'), meta: { title: '风险与待办' } },
      { path: 'domains', component: () => import('./aurora/views/Domains.vue'), meta: { title: '域名' } },
      { path: 'domains/:id', component: () => import('./aurora/views/DomainWorkspace.vue'), meta: { title: '解析工作台' } },
      { path: 'domains/:id/import', component: () => import('./aurora/views/RecordImport.vue'), meta: { title: '导入记录' } },
      { path: 'domains/:id/copy', component: () => import('./aurora/views/RecordCopy.vue'), meta: { title: '复制记录' } },
      { path: 'runs', component: () => import('./aurora/views/Runs.vue'), meta: { title: '运行记录' } },
      { path: 'analytics', component: () => import('./aurora/views/Analytics.vue'), meta: { title: '流量分析' } },
      { path: 'audit', component: () => import('./aurora/views/Audit.vue'), meta: { title: '审计日志' } },
      { path: 'availability', component: () => import('./aurora/views/Availability.vue'), meta: { title: '可用性' } },
      { path: 'users', component: () => import('./aurora/views/Users.vue'), meta: { title: '用户与权限' } },
      { path: 'notify', component: () => import('./aurora/views/Notify.vue'), meta: { title: '通知渠道' } },
      { path: 'integrations', component: () => import('./aurora/views/Integrations.vue'), meta: { title: '集成与 API' } },
      { path: 'mcp', component: () => import('./aurora/views/Mcp.vue'), meta: { title: 'MCP 接入' } },
      { path: 'backup', component: () => import('./aurora/views/Backup.vue'), meta: { title: '备份与恢复' } },
      { path: 'settings', component: () => import('./aurora/views/Settings.vue'), meta: { title: '系统参数' } },
      { path: 'about', component: () => import('./aurora/views/About.vue'), meta: { title: '关于' } },
      { path: 'account/security', component: () => import('./aurora/views/AccountSecurity.vue'), meta: { title: '安全设置' } },
      { path: 'sso', component: () => import('./aurora/views/Sso.vue'), meta: { title: '单点登录' } },
      { path: 'directory', component: () => import('./aurora/views/Directory.vue'), meta: { title: '目录同步' } },
      { path: 'preferences', component: () => import('./aurora/views/Preferences.vue'), meta: { title: '个人偏好' } },
      { path: 'deploy', component: () => import('./aurora/views/Deploy.vue'), meta: { title: '部署任务' } },
      { path: 'deploy-accounts', component: () => import('./aurora/views/DeployAccounts.vue'), meta: { title: '部署账户' } },
      { path: 'graph', component: () => import('./aurora/views/Graph.vue'), meta: { title: '资产图谱' } },
      { path: 'sites', component: () => import('./aurora/views/Sites.vue'), meta: { title: '站点' } },
      { path: 'cdn-domains', component: () => import('./aurora/views/CdnDomains.vue'), meta: { title: '加速域名' } },
      { path: 'esa-console', component: () => import('./aurora/views/EsaConsole.vue'), meta: { title: 'ESA 接口控制台' } },
      { path: 'site-rules', component: () => import('./aurora/views/SiteRules.vue'), meta: { title: '站点策略' } },
      { path: 'edge-tasks', component: () => import('./aurora/views/EdgeTasks.vue'), meta: { title: '边缘任务' } },
      { path: 'sites/:id', component: () => import('./aurora/views/SiteWorkspace.vue'), meta: { title: '站点工作台' } },
      { path: 'tasks', component: () => import('./aurora/views/Tasks.vue'), meta: { title: '任务中心' } },
      { path: 'schedules', component: () => import('./aurora/views/Schedules.vue'), meta: { title: '定时变更' } },
      { path: 'optimize', component: () => import('./aurora/views/PreferIp.vue'), meta: { title: '优选 IP' } },
      { path: 'chains', component: () => import('./aurora/views/Chains.vue'), meta: { title: '依赖编排' } },
      { path: 'retries', component: () => import('./aurora/views/Retries.vue'), meta: { title: '失败重试' } },
      { path: 'approvals', component: () => import('./aurora/views/Approvals.vue'), meta: { title: '变更审批' } },
      { path: 'oncall', component: () => import('./aurora/views/OnCall.vue'), meta: { title: '值班交接' } },
      { path: 'alerts', component: () => import('./aurora/views/Alerts.vue'), meta: { title: '告警中心' } },
      { path: 'incidents', component: () => import('./aurora/views/Incidents.vue'), meta: { title: '事故复盘' } },
      { path: 'probes', component: () => import('./aurora/views/Probes.vue'), meta: { title: '解析监控' } },
      { path: 'schedule', component: () => import('./aurora/views/Schedule.vue'), meta: { title: '调度日历' } },
      { path: 'certificates', component: () => import('./aurora/views/Certificates.vue'), meta: { title: '证书' } },
      { path: 'certificates/new', component: () => import('./aurora/views/CertificateWizard.vue'), meta: { title: '申请证书' } },
      { path: 'providers', component: () => import('./aurora/views/Providers.vue'), meta: { title: '服务商与凭据' } },
      { path: 'credentials', component: () => import('./aurora/views/Credentials.vue'), meta: { title: '凭据轮换' } },
      { path: 'credentials/revoke', component: () => import('./aurora/views/Revoke.vue'), meta: { title: '应急吊销' } },
      // 拼错的 /v2/* 交给 404 页解释，不再静默丢回总览
      { path: ':pathMatch(.*)*', component: () => import('./aurora/views/NotFound.vue'), meta: { title: '页面不存在', crumb: '404' } },
    ],
  },
  // 旧壳层下线：所有旧地址在这里一次性翻译，书签不失效、不留 404
  { path: '/:pathMatch(.*)*', redirect: (to) => legacyTarget(to.path, to.query as Record<string, any>) },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

let setupChecked = false;
let setupInstalled = true;
const SETUP_CACHE_KEY = 'dnsmgr_setup_installed_at';
const SETUP_CACHE_TTL = 10 * 60_000;

function readSetupCache(): boolean {
  try {
    const at = Number(localStorage.getItem(SETUP_CACHE_KEY) || 0);
    return Number.isFinite(at) && at > 0 && Date.now() - at < SETUP_CACHE_TTL;
  } catch {
    return false;
  }
}

function writeSetupCache(): void {
  try {
    localStorage.setItem(SETUP_CACHE_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function markSetupInstalled() {
  setupChecked = true;
  setupInstalled = true;
  writeSetupCache();
}

router.beforeEach(async (to, _from, next) => {
  if (to.path === '/setup') return next();
  if (!setupChecked && readSetupCache()) {
    setupChecked = true;
    setupInstalled = true;
  }
  if (!setupChecked || (to.path === '/login' && !setupInstalled)) {
    try {
      // 首次安装状态探测必须有超时：后端无响应时不能让所有路由永久挂起
      const res = await fetch('/api/setup/status', { signal: AbortSignal.timeout(5000) });
      const json = await res.json();
      setupInstalled = json?.data?.installed ?? true;
      setupChecked = true;
      if (setupInstalled) writeSetupCache();
    } catch {
      // 探测失败时保留未知状态：不得 fail-open 为「已安装」，
      // 也不缓存结果，下一次导航会重新探测。未安装时引导到安装页重试。
      setupChecked = false;
      return next('/setup');
    }
  }
  if (!setupInstalled) return next('/setup');
  if (to.meta.public) return next();
  if (!getToken()) return next('/login');
  next();
});

export default router;
