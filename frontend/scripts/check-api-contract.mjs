#!/usr/bin/env node
/**
 * 前后端接口契约检查。
 *
 * 起因：Aurora 的页面是照着设计稿做的，有 19 个页面的后端一条路由都没有，
 * 而开发期一直开着 VITE_MOCK，所以「页面能用」这件事从来没被证伪过。
 * 等到用真实后端跑一遍，才发现 219 个调用点里有 108 个返回「接口不存在」。
 *
 * 这个脚本不连后端，只做静态比对：
 *   前端  api('GET', '/xxx')  →  /api/xxx
 *   后端  app.get('/api/xxx') / app.get(`/api/xxx/${action}`)
 * 后端路径里的 :id 和 ${...} 都当通配符，能匹配任意一段。
 *
 * 缺口有两种态度：把它实现，或者把它写进 unbacked.ts 并在界面上标出来。
 * 这里不允许「悄悄 404」——没在后端也没在清单里的，直接失败。
 *
 *   node scripts/check-api-contract.mjs          报告
 *   node scripts/check-api-contract.mjs --strict 有未登记缺口时退出码 1
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FRONT = join(ROOT, 'src');
const BACK = join(ROOT, '..', 'backend', 'src');
const STRICT = process.argv.includes('--strict');

const read = (p) => readFileSync(p, 'utf8');
const files = (dir, out = []) => {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) {
      if (e === 'node_modules' || e === 'dist') continue;
      files(p, out);
    } else if (/\.(ts|vue)$/.test(e)) out.push(p);
  }
  return out;
};

// ---------- 后端：抽出所有注册的路由，转成正则 ----------
const backendRoutes = [];
for (const f of files(BACK)) {
  const s = read(f);
  for (const m of s.matchAll(/\bapp\.(get|post|put|patch|delete|all)\(\s*['"`]([^'"`]+)['"`]/g)) {
    const method = m[1].toUpperCase();
    const raw = m[2];
    if (!raw.startsWith('/api/')) continue;
    // ${action} / :id 都当成「一段任意字符」
    const pattern = raw
      .replace(/\$\{[^}]+\}/g, '\u0000')
      .replace(/:[A-Za-z_][A-Za-z0-9_]*/g, '\u0000')
      .split('\u0000')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^/]+');
    backendRoutes.push({ method, raw, re: new RegExp('^' + pattern + '$'), file: relative(BACK, f) });
  }
}

const matches = (method, path) =>
  backendRoutes.some((r) => (r.method === method || r.method === 'ALL') && r.re.test(path));

// ---------- 前端：抽出所有 api(method, url) ----------
const calls = [];
for (const f of files(FRONT)) {
  const s = read(f);
  for (const m of s.matchAll(/api(?:<[^>]*>)?\(\s*['"`](GET|POST|PUT|PATCH|DELETE)['"`]\s*,\s*[`'"]([^`'"]+)/g)) {
    // 去掉查询串：/tasks?limit=20 命中的路由是 /tasks，带 ? 会让正则整体失配
    const raw = m[2].split('?')[0];
    // 拼出来的路径（`${BASE[x]}/accounts`）没法静态判断，跳过并单独统计
    if (!raw.startsWith('/')) continue;
    calls.push({
      method: m[1],
      path: '/api' + raw.replace(/\$\{[^}]+\}/g, '1'),
      file: relative(FRONT, f),
    });
  }
}

// ---------- 登记在案的缺口 ----------
// src/aurora/unbacked.ts 里按前缀登记，一个前缀覆盖它下面所有端点
const declared = [];
try {
  const declText = read(join(FRONT, 'aurora', 'unbacked.ts'));
  for (const m of declText.matchAll(/prefix:\s*'([^']+)',\s*kind:\s*'(renamed|missing)'/g)) {
    declared.push({ prefix: m[1], kind: m[2] });
  }
} catch {
  /* 没有清单文件：所有缺口都算未登记 */
}
const isDeclared = (path) =>
  declared.some((d) => path === d.prefix || path.startsWith(d.prefix + '/'));

// ---------- 比对 ----------
const missing = [];
for (const c of calls) {
  if (matches(c.method, c.path)) continue;
  if (isDeclared(c.path)) continue;
  missing.push(c);
}

// 清单里写了、但后端其实已经有了的（补上后忘了删清单，会让人以为还没接）
// 前缀下只要还有一个端点没实现，就不算过期
const stale = declared
  .filter((d) => {
    const under = calls.filter((c) => c.path === d.prefix || c.path.startsWith(d.prefix + '/'));
    return under.length > 0 && under.every((c) => matches(c.method, c.path));
  })
  .map((d) => d.prefix);

const byFile = new Map();
for (const c of missing) byFile.set(c.file, (byFile.get(c.file) || 0) + 1);

// 已登记缺口按 kind 分布：renamed 是「改路径就能通」，missing 是真没有
const gapCalls = calls.filter((c) => !matches(c.method, c.path) && isDeclared(c.path));
const kindOf = (path) => declared.find((d) => path === d.prefix || path.startsWith(d.prefix + '/'))?.kind;
const renamed = gapCalls.filter((c) => kindOf(c.path) === 'renamed').length;
const absent = gapCalls.filter((c) => kindOf(c.path) === 'missing').length;

console.log(`\n\x1b[1m接口契约\x1b[0m`);
console.log(`  后端路由 ${backendRoutes.length} 条 · 前端调用 ${calls.length} 处`);
console.log(`  已登记缺口 ${declared.length} 组前缀 · 覆盖 ${gapCalls.length} 个调用点（改路径能通 ${renamed} / 真没有 ${absent}）`);
console.log(`  未登记缺口 ${missing.length} 个`);
if (missing.length) {
  console.log('');
  for (const [f, n] of [...byFile].sort((a, b) => b[1] - a[1])) console.log(`    ${String(n).padStart(3)}  ${f}`);
  console.log('\n  这些要么去后端实现，要么写进 src/aurora/unbacked.ts 并在界面上标出来。');
}
if (stale.length) {
  console.log(`\n  \x1b[33m清单里已经能用的（该删了）:\x1b[0m ${stale.join(', ')}`);
}

if (STRICT && (missing.length || stale.length)) process.exit(1);
console.log('');
