#!/usr/bin/env node
/**
 * 新版（/v2）健康与性能巡检
 *
 * 这个项目里的性能数字一直是手工测的——换个页面、改一层样式，就不知道有没有退化。
 * 这里把三件事固化下来，改完跑一次：
 *   1. 每条路由能不能打开（有页头、无 JS 报错、有内容）
 *   2. 首屏渲染耗时（从导航到列表/页头可交互）
 *   3. DOM 规模（渲染出来的节点数，用于发现「一次性渲染太多」）
 *
 * 用法：
 *   npm run check:v2                      # 默认 localhost:5173，需要先 npm run dev
 *   npm run check:v2 -- --base=http://x   # 换成别的地址
 *   npm run check:v2 -- --budget=400      # 首屏预算（ms），超出即失败
 *   npm run check:v2 -- --all             # 也检查旧版主要页面
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : fallback;
};
const BASE = arg('base', process.env.V2_BASE || 'http://localhost:5173').replace(/\/$/, '');
const BUDGET = Number(arg('budget', 500));
// 真实后端联调时要换成库里的账号；mock 模式随便填都行
const USER = arg('user', 'ops');
const PASS = arg('pass', 'preview');
const ALL = args.includes('--all');

const V2 = [
  'overview', 'inbox', 'domains', 'runs', 'analytics', 'audit', 'availability', 'users',
  'notify', 'integrations', 'mcp', 'backup', 'settings', 'about', 'sso', 'directory', 'preferences',
  'deploy', 'deploy-accounts', 'graph', 'sites', 'site-rules', 'edge-tasks', 'tasks', 'schedules', 'optimize', 'chains', 'retries',
  'approvals', 'oncall', 'alerts', 'incidents', 'probes', 'schedule', 'certificates', 'providers', 'credentials', 'credentials/revoke',
  'domains/1', 'account/security',
  // 站点详情是最重的页面：默认 tab 与两个新增面板各测一次
  'sites/zone-cf-shop', 'sites/zone-cf-shop?tab=origin', 'sites/zone-cf-shop?tab=security',
];
const LEGACY = ['dashboard', 'domains', 'users', 'logs', 'system-settings'];

// playwright 可能装在项目里，也可能是全局装的（CI 上通常只装一次浏览器）
function loadPlaywright() {
  try {
    return require('playwright');
  } catch {}
  try {
    const { execSync } = require('node:child_process');
    const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return require(`${root}/playwright`);
  } catch {}
  return null;
}

const pw = loadPlaywright();
if (!pw) {
  console.error('需要 playwright：npm i -D playwright，或 npm i -g playwright');
  process.exit(2);
}
const { chromium } = pw;

const routes = [...V2.map((p) => `/v2/${p}`), ...(ALL ? LEGACY.map((p) => `/${p}`) : [])];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

// 登录：mock 或真实后端都走同一个接口。
// 注意 evaluate 的回调跑在页面里，拿不到 Node 的变量——必须显式传进去。
// 上一版直接引用了外面的 USER/PASS，页面里抛 ReferenceError 被 catch 吞掉，
// 于是 44 个页面全部带着 mock-token 去请求真实后端，整齐地 401 到登录页。
await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
const login = await page.evaluate(
  async ({ u, p }) => {
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, password: p }),
      });
      const j = await r.json();
      const d = j?.data ?? j;
      if (!d?.token) return { ok: false, status: r.status, body: JSON.stringify(j).slice(0, 160) };
      localStorage.setItem('dnsmgr_token', d.token);
      if (d.user) localStorage.setItem('dnsmgr_user', JSON.stringify(d.user));
      return { ok: true };
    } catch (e) {
      return { ok: false, status: 0, body: String(e).slice(0, 160) };
    }
  },
  { u: USER, p: PASS },
);
if (!login.ok) {
  console.error(`登录失败（${USER}）：HTTP ${login.status} ${login.body}`);
  await browser.close();
  process.exit(2);
}

// 站点详情的示例 id（zone-cf-shop）只存在于 mock 数据里。真实后端上要换成库里真实存在的站点，
// 否则三条路由永远停在「站点不存在」空态，测不到真正的渲染。
const realSiteId = await page.evaluate(async () => {
  try {
    const r = await fetch('/api/cdn/zones');
    const j = await r.json();
    const z = (j?.data || [])[0];
    return z ? String(z.zone_id || z.zoneId || z.id || z.name || '') : '';
  } catch {
    return '';
  }
});
if (!realSiteId) console.log('（没取到真实站点 id，站点详情仍用示例 id）');

const rows = [];
const problems = [];
// 真实后端联调时，最有价值的信号不是「页面有没有报错」，而是「哪些接口 4xx/5xx」
const apiFails = new Map();
const planned = new Map();
// 与 src/api.ts 的 PLANNED_404 保持一致：这些是「还没接后端」的端点，不是错
const PLANNED_PATHS = new Set([
  '/api/cdn/statistics/traffic',
  '/api/credentials/revoke',
  '/api/optimize/prefer',
]);
const isPlanned = (p) => /\/overview$/.test(p) || PLANNED_PATHS.has(p) || p === '/api/cdn/sites' || p.startsWith('/api/cdn/sites/');

const finalRoutes = routes.map((r) =>
  realSiteId && r.startsWith('/v2/sites/') ? r.replace(/^\/v2\/sites\/[^?]+/, `/v2/sites/${encodeURIComponent(realSiteId)}`) : r,
);

for (const path of finalRoutes) {
  const errors = [];
  const onError = (e) => errors.push(String(e.message || e).slice(0, 100));
  const onResp = (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/')) return;
    if (r.status() < 400) return;
    const k = `${r.request().method()} ${u.pathname} → ${r.status()}`;
    // 404 分两类：设计稿页面还没有后端模型（记进 planned），和真的调错了接口（记进 apiFails）
    if (r.status() === 404 && isPlanned(u.pathname)) planned.set(k, (planned.get(k) || 0) + 1);
    else apiFails.set(k, (apiFails.get(k) || 0) + 1);
  };
  page.on('pageerror', onError);
  page.on('response', onResp);

  await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 12_000 }).catch(() => {
    problems.push(`${path} 打不开（导航超时）`);
  });
  // 等页头出现，但必须有上限：没有页头的页面（白屏/接口全挂）会让 rAF 循环永远不 resolve，
  // 上一版就是这样把一次巡检拖成了 12 分钟还没跑完。
  const stat = await page
    .evaluate(async () => {
      const t0 = performance.now();
      const settled = await new Promise((res) => {
        const deadline = t0 + 6000;
        const tick = () => {
          const ok = document.querySelector('.page-head, .ws-title, .app-page, .empty-state');
          if (ok) return requestAnimationFrame(() => requestAnimationFrame(() => res(true)));
          if (performance.now() > deadline) return res(false);
          requestAnimationFrame(tick);
        };
        tick();
      });
      return { ms: Math.round(performance.now() - t0), dom: document.querySelectorAll('*').length, settled };
    })
    .catch(() => ({ ms: -1, dom: 0, settled: false }));

  page.off('pageerror', onError);
  page.off('response', onResp);
  const head = await page.locator('.page-head, .ws-title, .app-page, .empty-state').count();
  rows.push({ path, ...stat, head, errors: errors.length });

  if (!head) problems.push(`${path} 没有页头（可能白屏）`);
  if (errors.length) problems.push(`${path} JS 报错：${errors[0]}`);
  if (stat.ms > BUDGET) problems.push(`${path} 首屏 ${stat.ms}ms 超过预算 ${BUDGET}ms`);
}

await browser.close();

const pad = (s, n) => String(s).padEnd(n);
console.log(`\n重新巡检 ${BASE} · 预算 ${BUDGET}ms\n`);
console.log(`${pad('路由', 30)}${pad('首屏', 8)}${pad('DOM', 8)}状态`);
for (const r of rows.sort((a, b) => b.ms - a.ms)) {
  const state = r.errors ? 'JS 报错' : r.head ? (r.ms > BUDGET ? '超预算' : 'ok') : '无页头';
  console.log(`${pad(r.path, 30)}${pad(r.ms + 'ms', 8)}${pad(r.dom, 8)}${state}`);
}

if (planned.size) {
  console.log(`\n另有 ${planned.size} 个端点尚未接入后端（已在 api.ts 标注，不计为错误）：`);
  for (const [k, n] of [...planned].sort((a, b) => b[1] - a[1])) console.log(`  · ${k} ×${n}`);
}
if (apiFails.size) {
  console.error(`\n${apiFails.size} 个接口错误：`);
  for (const [k, n] of [...apiFails].sort((a, b) => b[1] - a[1])) console.error(`  - ${k} ×${n}`);
}
if (problems.length) {
  console.error(`\n${problems.length} 个问题：`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
if (apiFails.size) process.exit(1);
console.log(`\n${rows.length} 条路由全部通过`);
