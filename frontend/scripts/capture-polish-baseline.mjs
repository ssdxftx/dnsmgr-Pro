#!/usr/bin/env node
/**
 * Aurora UI 细节打磨 · 截图基线（阶段 0 引入，后续阶段复用做前后对比）
 *
 * 覆盖 45 个 Aurora 页面 + 4 个认证页，按 390 / 1440 宽 × 浅色 / 深色 四组合，
 * 每页截「加载中（接口延迟 900ms 时的首屏）」与「加载完成」两张 JPEG。
 * 认证页没有数据加载，只截完成态。
 *
 * 默认走 mock 前端（5199）：演示数据完整，页面视觉状态不受外部 DNS 服务商凭据影响。
 * mock 在浏览器内接管 window.fetch，因此通过重写 fetch 的 setter 给 mock 响应加延迟；
 * 真实后端（5198）则用 page.route 延迟 HTTP 接口。
 *
 * 用法：
 *   npm run polish:shots                               # 默认 http://127.0.0.1:5199（mock 前端）
 *   npm run polish:shots -- --only=overview,domains    # 只截指定 slug
 *   npm run polish:shots -- --combo=1440-light         # 只跑一个组合
 *   npm run polish:shots -- --base=http://127.0.0.1:5198 --user=e2e_admin --pass=password123
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const BASE = arg('base', process.env.POLISH_BASE || 'http://127.0.0.1:5199').replace(/\/$/, '');
const IS_MOCK = /:5199\/?$/.test(BASE);
const OUT = resolve(arg('out', '/workspace/dnsmgr-v2/img/polish-baseline'));
const USER = arg('user', IS_MOCK ? 'ops' : 'e2e_admin');
const PASS = arg('pass', IS_MOCK ? 'preview' : 'password123');
const DELAY = Number(arg('delay', 900));
const ONLY = arg('only').split(',').map((s) => s.trim()).filter(Boolean);
const ONLY_COMBO = arg('combo').trim();
const LABEL = arg('label', '阶段 0 基线');
// --fixtures=auth：mock 下给安装 / 注册页提供可渲染的配置响应（默认关闭，保持阶段 0 基线可复现）
const FIXTURES = arg('fixtures');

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

const browser = await pw.chromium.launch();

/* ---------------- 登录与测试数据 ---------------- */
// 必须在浏览器内登录：mock 只在前端层拦截 fetch，Node 直接请求 /api 在 mock 模式下拿不到 mock 响应
async function browserLogin() {
  const bctx = await browser.newContext({ locale: 'zh-CN' });
  const p = await bctx.newPage();
  await p.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await p.waitForTimeout(600);
  const res = await p.evaluate(
    async ({ u, pw }) => {
      try {
        const r = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: u, password: pw }),
        });
        const j = await r.json().catch(() => ({}));
        const d = j?.data ?? j;
        if (d?.token) return { ok: true, token: d.token, user: d.user || {} };
        return { ok: false, status: r.status, body: JSON.stringify(j).slice(0, 160) };
      } catch (e) {
        return { ok: false, status: 0, body: String(e).slice(0, 160) };
      }
    },
    { u: USER, pw: PASS },
  );
  await bctx.close();
  if (!res.ok) throw new Error(`登录失败（${res.status}）：${res.body}`);
  return res;
}
const loginData = await browserLogin();
const TOKEN = loginData.token;
const authHeaders = { Authorization: `Bearer ${TOKEN}` };

let domainId = IS_MOCK ? '101' : '36';
let siteId = IS_MOCK ? 'zone-cf-shop' : '';
if (!IS_MOCK) {
  try {
    const dr = await fetch(`${BASE}/api/domains?limit=1`, { headers: authHeaders }).then((r) => r.json());
    const firstDomain = (dr?.data ?? dr)?.[0];
    if (firstDomain?.id) domainId = String(firstDomain.id);
  } catch {}
  try {
    const sr = await fetch(`${BASE}/api/cdn/sites`, { headers: authHeaders }).then((r) => r.json());
    const list = sr?.data ?? sr;
    const firstSite = Array.isArray(list) ? list[0] : null;
    if (firstSite?.id) siteId = String(firstSite.id);
  } catch {}
}
domainId = arg('domain-id', domainId);
siteId = arg('site-id', siteId || 'zone-cf-shop');

/* ---------------- 页面清单 ---------------- */
const V2_PAGES = [
  ['overview', '/v2/overview'],
  ['inbox', '/v2/inbox'],
  ['domains', '/v2/domains'],
  ['domain-workspace', `/v2/domains/${domainId}`],
  ['record-import', `/v2/domains/${domainId}/import`],
  ['record-copy', `/v2/domains/${domainId}/copy`],
  ['runs', '/v2/runs'],
  ['analytics', '/v2/analytics'],
  ['audit', '/v2/audit'],
  ['availability', '/v2/availability'],
  ['users', '/v2/users'],
  ['notify', '/v2/notify'],
  ['integrations', '/v2/integrations'],
  ['mcp', '/v2/mcp'],
  ['backup', '/v2/backup'],
  ['settings', '/v2/settings'],
  ['about', '/v2/about'],
  ['account-security', '/v2/account/security'],
  ['sso', '/v2/sso'],
  ['directory', '/v2/directory'],
  ['preferences', '/v2/preferences'],
  ['deploy', '/v2/deploy'],
  ['deploy-accounts', '/v2/deploy-accounts'],
  ['graph', '/v2/graph'],
  ['sites', '/v2/sites'],
  ['site-rules', '/v2/site-rules'],
  ['edge-tasks', '/v2/edge-tasks'],
  ['site-workspace', `/v2/sites/${encodeURIComponent(siteId)}`],
  ['tasks', '/v2/tasks'],
  ['schedules', '/v2/schedules'],
  ['optimize', '/v2/optimize'],
  ['chains', '/v2/chains'],
  ['retries', '/v2/retries'],
  ['approvals', '/v2/approvals'],
  ['oncall', '/v2/oncall'],
  ['alerts', '/v2/alerts'],
  ['incidents', '/v2/incidents'],
  ['probes', '/v2/probes'],
  ['schedule', '/v2/schedule'],
  ['certificates', '/v2/certificates'],
  ['certificate-wizard', '/v2/certificates/new'],
  ['providers', '/v2/providers'],
  ['credentials', '/v2/credentials'],
  ['credentials-revoke', '/v2/credentials/revoke'],
  ['not-found', '/v2/nonexistent-baseline'],
].map(([slug, path]) => ({ slug, path, kind: 'v2' }));

const AUTH_PAGES = [
  ['login', '/login'],
  ['register', '/register'],
  ['setup', '/setup'],
  ['accept-invite', '/accept-invite?token=baseline-preview-token'],
].map(([slug, path]) => ({ slug, path, kind: 'auth' }));

let pages = [...V2_PAGES, ...AUTH_PAGES];
if (ONLY.length) pages = pages.filter((p) => ONLY.includes(p.slug));

const COMBOS = [
  { id: '1440-dark', width: 1440, height: 900, theme: 'dark' },
  { id: '1440-light', width: 1440, height: 900, theme: 'light' },
  { id: '390-dark', width: 390, height: 844, theme: 'dark' },
  { id: '390-light', width: 390, height: 844, theme: 'light' },
].filter((c) => !ONLY_COMBO || c.id === ONLY_COMBO);

mkdirSync(OUT, { recursive: true });

const stats = { shots: 0, pages: pages.length, combos: COMBOS.length, errors: [], startedAt: new Date().toISOString(), base: BASE };

async function runCombo(combo) {
  const dir = join(OUT, combo.id);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: combo.width, height: combo.height },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    reducedMotion: 'no-preference',
  });
  await ctx.addInitScript(
    ({ token, user, theme, delay, fixtures }) => {
      try {
        localStorage.setItem('dnsmgr_token', token);
        localStorage.setItem('dnsmgr_user', JSON.stringify(user || {}));
        localStorage.setItem('dnsmgr_aurora_theme', theme);
        localStorage.setItem('dnsmgr_theme', theme);
        localStorage.setItem('dnsmgr_setup_installed_at', String(Date.now()));
      } catch {
        /* ignore */
      }
      // mock 模式：mock 安装时会赋值 window.fetch，用 setter 把 mock 实现包一层延迟
      try {
        const realFetch = window.fetch.bind(window);
        let wrapped = null;
        Object.defineProperty(window, 'fetch', {
          configurable: true,
          get() {
            return wrapped || realFetch;
          },
          set(v) {
            wrapped = async (...a) => {
              if (fixtures === 'auth') {
                const input = a[0];
                const url = String(input?.url || input);
                const json = (data) =>
                  new Response(JSON.stringify({ code: 0, data }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                  });
                if (url.includes('/api/setup/status')) {
                  return json({
                    installed: false,
                    sqlite_available: true,
                    sqlite_path: '/data/dnsmgr.sqlite',
                    data_dir: '/data',
                    default_db_type: 'sqlite',
                  });
                }
                if (url.includes('/api/register/config')) return json({ enable: true, mode: 'email' });
              }
              await new Promise((r) => setTimeout(r, delay));
              return v(...a);
            };
          },
        });
      } catch {
        /* ignore */
      }
    },
    { token: TOKEN, user: loginData.user || {}, theme: combo.theme, delay: DELAY, fixtures: FIXTURES },
  );
  const page = await ctx.newPage();
  page.on('pageerror', (err) => {
    stats.errors.push({ combo: combo.id, page: page.url(), error: String(err.message || err).slice(0, 200) });
  });

  for (const item of pages) {
    const url = `${BASE}${item.path}`;
    const isAuth = item.kind === 'auth';
    try {
      if (!isAuth && !IS_MOCK) {
        // 真实后端：延迟业务接口，制造可截图的「加载中」窗口
        await page.route('**/api/**', async (route) => {
          await new Promise((r) => setTimeout(r, DELAY));
          await route.continue().catch(() => {});
        });
      }
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      if (!isAuth) {
        const SKEL =
          '.aurora-root [class*="sk-"], .aurora-root [class*="skel"], .aurora-root [class*="skeleton"], .aurora-root .sk';
        await page.waitForSelector('.aurora-root .view', { timeout: 6000 }).catch(() => {});
        // 页面挂载后 loading 状态可能是下一帧才置为 true：等骨架出现再截图（最多 1.2s）
        await page.waitForSelector(SKEL, { state: 'attached', timeout: 1200 }).catch(() => {});
        await page.waitForTimeout(150);
        await page.screenshot({ path: join(dir, `${item.slug}-loading.jpg`), type: 'jpeg', quality: 62 });
        stats.shots += 1;
        if (!IS_MOCK) await page.unroute('**/api/**').catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        // mock 的 fetch 不产生真实网络请求，networkidle 不可靠：等到骨架元素全部消失再截图
        await page.waitForFunction((sel) => !document.querySelector(sel), SKEL, { timeout: 9000 }).catch(() => {});
        await page.waitForTimeout(500);
      } else {
        await page.waitForTimeout(900);
      }
      await page.screenshot({ path: join(dir, `${item.slug}-ready.jpg`), type: 'jpeg', quality: 62 });
      stats.shots += 1;
      process.stdout.write(`  ✓ ${combo.id}/${item.slug}\n`);
    } catch (e) {
      stats.errors.push({ combo: combo.id, page: url, error: String(e.message || e).slice(0, 200) });
      process.stdout.write(`  ✗ ${combo.id}/${item.slug}: ${String(e.message || e).slice(0, 120)}\n`);
      if (!isAuth && !IS_MOCK) await page.unroute('**/api/**').catch(() => {});
    }
  }
  await ctx.close();
}

console.log(`截图基线：${BASE}（域名 id=${domainId}，站点 id=${siteId}）→ ${OUT}`);
console.log(`页面 ${pages.length} 个 × 组合 ${COMBOS.length} 个`);
await Promise.all(COMBOS.map((c) => runCombo(c)));
await browser.close();

stats.finishedAt = new Date().toISOString();
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ ...stats, pages: pages.map((p) => `${p.slug}`) }, null, 2));

const lines = [
  `# Aurora UI 细节打磨 · ${LABEL}`,
  '',
  `- 生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
  `- 来源：${BASE}（${IS_MOCK ? 'mock 前端，演示数据' : '真实后端'}）`,
  `- 页面：${pages.length} 个（45 个 Aurora 页面 + 4 个认证页）；组合：${COMBOS.map((c) => c.id).join('、')}`,
  `- 截图：${stats.shots} 张 JPEG（每页「加载中 / 加载完成」各一张，认证页只有完成态${FIXTURES ? `；fixtures=${FIXTURES}` : ''}）`,
  `- 页面 JS 错误：${stats.errors.length} 条`,
  '',
];
if (stats.errors.length) {
  lines.push('| 组合 | 页面 | 错误 |', '| --- | --- | --- |');
  for (const e of stats.errors) lines.push(`| ${e.combo} | ${e.page.replace(BASE, '')} | ${String(e.error).replace(/\|/g, '\\|')} |`);
  lines.push('');
}
lines.push('目录约定：`<组合>/<页面 slug>-loading.jpg` 与 `<组合>/<页面 slug>-ready.jpg`（组合为 `1440-dark` / `1440-light` / `390-dark` / `390-light`）。');
lines.push('');
writeFileSync(join(OUT, 'README.md'), `${lines.join('\n')}\n`);

console.log(`完成：${stats.shots} 张截图，错误 ${stats.errors.length} 条，清单 ${join(OUT, 'manifest.json')}`);
if (stats.errors.length) process.exitCode = 1;
