// 前端管理员路由守卫（服务端已强制校验，此处仅收敛管理入口展示）
export const ADMIN_PREFIXES = [
  '/dashboard',
  '/dns-accounts',
  '/expire-notice',
  '/dns-check',
  '/cdn-accounts/',
  '/cdn-domains/',
  '/cdn-zones',
  '/cloudflare',
  '/cache-refresh',
  '/preheat-tasks',
  '/statistics',
  '/dm-',
  '/schedule-',
  '/optimize-',
  '/cert-',
  '/deploy-',
  '/system-settings',
  '/users',
  '/logs',
];

// 普通用户可以进入自己的 CDN 账户与域名列表，以及单个加速域名的配置页；
// 账户级子页面（ESA API/控制台等）和站点页仍仅管理员可进入。
const NON_ADMIN_CDN_PATHS = new Set(['/cdn-accounts', '/cdn-domains']);
const NON_ADMIN_CDN_SETTING = /^\/cdn-domains\/\d+\/setting$/;

export function requiresAdmin(path: string): boolean {
  const p = String(path || '');
  if (NON_ADMIN_CDN_PATHS.has(p) || NON_ADMIN_CDN_SETTING.test(p)) return false;
  return ADMIN_PREFIXES.some((prefix) => p.startsWith(prefix));
}

export function isAdminUser(user: any): boolean {
  return Number(user?.level ?? 0) >= 2;
}