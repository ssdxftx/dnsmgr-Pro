#!/usr/bin/env node
/**
 * Aurora 前端的静态契约检查（不起浏览器，CI 可直接跑）：
 *   A. 路由 ⇄ 页面：每条 /v2 路由的组件文件必须存在
 *   B. 内部链接：代码里出现的 /v2/... 必须能命中一条路由
 *   C. 页面骨架：每个 page 视图的根节点必须是 <section class="view ...">
 *   D. 遮罩层级：出现抽屉就必须有配套的遮罩（不允许 Teleport 到 body 另起一层）
 *   E. 死代码：没有被任何入口引用到的 .vue / .ts 一律报出来
 *
 * 旧壳层下线后这套约束是「新页面不许悄悄长歪」的唯一自动化守卫，
 * 首页、抽屉、弹窗的写法一致性都压在这里。
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const aurora = join(src, 'aurora');

const problems = [];
const notes = [];
const fail = (msg) => problems.push(msg);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/* ---------------- 路由表 ---------------- */
const routerSrc = readFileSync(join(src, 'router.ts'), 'utf8');
const v2Block = routerSrc.slice(routerSrc.indexOf("path: '/v2'"), routerSrc.indexOf('// 旧壳层下线'));
const routeDefs = [];
for (const m of v2Block.matchAll(/\{\s*path:\s*'([^']*)',\s*component:\s*\(\)\s*=>\s*import\('([^']+)'\)/g)) {
  const [, p, imp] = m;
  if (!p || p.startsWith(':')) continue;
  routeDefs.push({ path: `/v2/${p}`, file: resolve(src, imp) });
}

/* ---------------- A. 路由指向的文件是否存在 ---------------- */
for (const r of routeDefs) {
  if (!existsSync(r.file)) fail(`路由 ${r.path} 指向的文件不存在：${relative(src, r.file)}`);
}

/* ---------------- B. 内部链接是否命中路由 ---------------- */
const normalize = (p) =>
  p
    .split('?')[0]
    .split('#')[0]
    .replace(/\$\{[^}]*\}?/g, ':x')
    .replace(/\{[^}]*\}/g, ':x')
    .replace(/:\w+/g, ':x')
    .replace(/\/+$/, '');

const known = new Set(['/v2', ...routeDefs.map((r) => normalize(r.path))]);
const linkFiles = walk(aurora).filter((f) => /\.(vue|ts)$/.test(f));
let linkCount = 0;
for (const file of linkFiles) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/['"`](\/v2\/[^'"`\s)]*)/g)) {
    linkCount += 1;
    if (!known.has(normalize(m[1]))) {
      fail(`${relative(aurora, file)} 里的链接没有对应路由：${m[1]}`);
    }
  }
}

/* ---------------- C/D. 页面骨架与遮罩层级 ---------------- */
const pages = walk(join(aurora, 'views')).filter((f) => f.endsWith('.vue'));
for (const file of pages) {
  const text = readFileSync(file, 'utf8');
  const name = relative(aurora, file);
  const tpl = text.slice(text.indexOf('<template>'), text.indexOf('</template>'));
  const firstTag = tpl.replace('<template>', '').trimStart().slice(0, 220);
  if (!/^<section\b[^>]*class="[^"]*\bview\b/.test(firstTag)) {
    fail(`${name} 根节点不是 <section class="view">：拿不到页面内边距、最大宽度与入场动画`);
  }
  // 抽屉靠 .overlay + .drawer 两层构成；Teleport 到 body 会绕开这个层级
  if (/(?<!:)class="[^"]*\bdrawer\b/.test(text) && !/(?<!:)class="[^"]*\boverlay\b/.test(text)) {
    fail(`${name} 用了 .drawer 却没有配套的 .overlay 遮罩`);
  }
  if (/<Teleport\b/.test(text)) {
    fail(`${name} 用了 <Teleport>：遮罩与抽屉必须在同一层，否则层级和滚动会打架`);
  }
}

/* ---------------- E. 孤立文件（无入口引用） ---------------- */
const EXT = ['.ts', '.vue', '.js'];
function resolveImport(spec, from) {
  let base;
  if (spec.startsWith('@/')) base = join(src, spec.slice(2));
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else return null;
  const cands = [base, ...EXT.map((e) => base + e), ...EXT.map((e) => join(base, `index${e}`))];
  for (const cand of cands) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand;
  }
  return null;
}

const entries = ['main.ts', 'App.vue', 'router.ts'].map((f) => join(src, f)).filter(existsSync);
const seen = new Set();
const queue = [...entries];
while (queue.length) {
  const file = queue.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(?:from\s*|import\(\s*|require\(\s*)['"]([^'"]+)['"]/g)) {
    const dep = resolveImport(m[1], file);
    if (dep && !seen.has(dep)) queue.push(dep);
  }
}

// 语言包是 import.meta.glob 动态汇总的，静态引用图看不到，单独放行
// 术语表 aurora/terms.ts 由 scripts/check-polish.mjs 与文档消费，不是运行时入口，单独放行
const WHITELIST = [/^i18n[\\/]locales[\\/]/, /\.d\.ts$/, /^aurora[\\/]terms\.ts$/];
const orphans = walk(src)
  .filter((f) => /\.(ts|vue)$/.test(f))
  .filter((f) => !seen.has(f))
  .filter((f) => !WHITELIST.some((re) => re.test(relative(src, f))));
for (const f of orphans) fail(`孤立文件（没有任何入口引用）：${relative(src, f)}`);

/* ---------------- 输出 ---------------- */
const pageCount = pages.length;
// 第 76 阶段之后页面里不再出现 class="drawer"，改成数「用了 AuroraDrawer 的页面」
const drawerCount = pages.filter((f) => /<AuroraDrawer/.test(readFileSync(f, 'utf8'))).length;
notes.push(`路由 ${routeDefs.length} 条 · 页面 ${pageCount} 个（带抽屉 ${drawerCount} 个）· 内部链接 ${linkCount} 处 · 模块 ${seen.size} 个`);

if (problems.length) {
  console.error('Aurora 静态检查未通过：');
  for (const p of problems) console.error(`  ✗ ${p}`);
  console.error(notes.join('\n'));
  process.exit(1);
}
console.log('Aurora 静态检查通过');
for (const n of notes) console.log(`  ${n}`);
