/**
 * 旧路径 → 新版路径
 *
 * 旧壳层已下线：`src/views/` 里那 52 个页面不再注册路由，所有旧地址在这里
 * 一次性翻译成 `/v2/*`。三层匹配，从具体到笼统：
 *
 *   1. 精确表    —— 一条路径一个去处，带 query 的在这里写死
 *   2. 模式表    —— 带 id / aid 的路径，能保住的参数就保住
 *   3. 前缀表    —— 兜底，去对应列表页
 *
 * 都对不上就回总览。不留 404 给旧书签：地址变了不是用户的错。
 */

export interface LegacyTarget {
  path: string;
  query?: Record<string, string>;
}

/** 精确映射：值为字符串时表示只换路径，query 原样带走 */
const EXACT: Record<string, string | LegacyTarget> = {
  '/': { path: '/v2/overview' },
  '/dashboard': '/v2/overview',
  '/my-accounts': { path: '/v2/backup', query: { tab: 'vault' } },
  '/my-backup': { path: '/v2/backup', query: { tab: 'mine' } },
  '/backup': '/v2/backup',
  '/domains': '/v2/domains',
  '/dns-accounts': '/v2/providers',
  '/cdn-accounts': '/v2/providers',
  '/cdn-domains': '/v2/cdn-domains',
  '/cdn-zones': '/v2/sites',
  '/cf-rules': '/v2/site-rules',
  '/statistics': '/v2/analytics',
  '/cache-refresh': '/v2/edge-tasks',
  '/preheat-tasks': '/v2/edge-tasks',
  '/dns-check': '/v2/probes',
  '/dm-overview': '/v2/probes',
  '/dm-tasks': '/v2/probes',
  '/expire-notice': '/v2/schedule',
  '/optimize-tasks': '/v2/optimize',
  '/optimize-settings': '/v2/optimize',
  '/schedule-tasks': '/v2/schedules',
  '/cert-accounts': '/v2/certificates',
  '/cert-cname': '/v2/certificates',
  '/cert-orders': '/v2/certificates',
  '/cert-settings': '/v2/certificates',
  '/deploy-accounts': '/v2/deploy-accounts',
  '/deploy-tasks': '/v2/deploy',
  '/system-settings': '/v2/settings',
  '/preferences': '/v2/preferences',
  '/totp': '/v2/account/security',
  '/mcp': '/v2/mcp',
  '/users': '/v2/users',
  '/logs': '/v2/audit',
  '/about': '/v2/about',
};

interface Pattern {
  re: RegExp;
  to: (m: RegExpMatchArray) => LegacyTarget;
}

/** 带参数的路径：能从旧参数换算出新地址的就换，换不出的回列表页 */
const PATTERNS: Pattern[] = [
  // 域名工作台：导入有独立页面，其余子页都并进了工作台的对应面板
  { re: /^\/domains\/(\d+)\/records\/import$/, to: (m) => ({ path: `/v2/domains/${m[1]}/import` }) },
  { re: /^\/domains\/(\d+)\/(records|weight|alias|recordlog)$/, to: (m) => ({ path: `/v2/domains/${m[1]}` }) },
  { re: /^\/domains\/(\d+)$/, to: (m) => ({ path: `/v2/domains/${m[1]}` }) },

  // 流量分析详情：新版的维度切换在同一页
  { re: /^\/statistics\/[^/]+$/, to: () => ({ path: '/v2/analytics' }) },

  // 账户级子页：新版收进了服务商与凭据
  { re: /^\/cdn-accounts\/\d+\/(esa-api|esa-console)$/, to: () => ({ path: '/v2/providers' }) },
  // zoneId 就是站点在新版里的 id，能直接落到站点工作台
  { re: /^\/cdn-zones\/\d+\/([^/]+)$/, to: (m) => ({ path: `/v2/sites/${decodeURIComponent(m[1])}` }) },
  { re: /^\/cdn-domains\/\d+\/setting$/, to: () => ({ path: '/v2/cdn-domains' }) },

  // Cloudflare 专属页
  { re: /^\/cloudflare\/domains\/\d+\/hostnames$/, to: () => ({ path: '/v2/sites' }) },
  { re: /^\/cloudflare\/accounts\/\d+\/tunnels$/, to: () => ({ path: '/v2/providers' }) },

  // 监控任务：旧版把「列表 / 新建 / 编辑 / 详情」拆成四个路由，新版是一个页面里的抽屉
  { re: /^\/dm-tasks(\/add|\/\d+\/edit|\/\d+)?$/, to: () => ({ path: '/v2/probes' }) },
  // 优选与定时任务同理
  { re: /^\/optimize-tasks(\/add|\/\d+\/edit)?$/, to: () => ({ path: '/v2/optimize' }) },
  { re: /^\/schedule-tasks(\/add|\/\d+\/edit)?$/, to: () => ({ path: '/v2/schedules' }) },
];

/** 前缀兜底：长的先匹配，避免 /cert-orders 被 /cert 抢走 */
const PREFIX: Array<[string, string]> = [
  ['/domains', '/v2/domains'],
  ['/statistics', '/v2/analytics'],
  ['/cert-', '/v2/certificates'],
  ['/deploy-', '/v2/deploy'],
  ['/dm-', '/v2/probes'],
  ['/optimize-', '/v2/optimize'],
  ['/schedule-', '/v2/schedules'],
  ['/cdn-', '/v2/sites'],
];

export function legacyTarget(rawPath: string, query?: Record<string, any>): LegacyTarget {
  const p = String(rawPath || '/').split('?')[0].replace(/\/+$/, '') || '/';
  // 新版路径（含拼错的）一律进总览，不再绕回旧表
  if (p.startsWith('/v2')) return { path: '/v2/overview' };

  const exact = EXACT[p];
  if (typeof exact === 'string') return { path: exact, query: clean(query) };
  if (exact) return { path: exact.path, query: { ...(exact.query || {}), ...clean(query) } };

  for (const rule of PATTERNS) {
    const m = p.match(rule.re);
    if (m) return { ...rule.to(m), query: clean(query) };
  }

  const hit = PREFIX.filter(([from]) => p === from || p.startsWith(from)).sort((a, b) => b[0].length - a[0].length)[0];
  if (hit) return { path: hit[1], query: clean(query) };

  return { path: '/v2/overview' };
}

/** query 里只保留字符串值，路由表类型不希望出现数组/对象 */
function clean(query?: Record<string, any>): Record<string, string> | undefined {
  if (!query) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(query)) {
    if (typeof v === 'string') out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}
