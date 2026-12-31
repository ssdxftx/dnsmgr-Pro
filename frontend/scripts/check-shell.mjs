#!/usr/bin/env node
/**
 * 第 65 阶段自检：外壳统一（提示 / 下拉 / 抽屉 / 打印 / 404）。
 *
 * 这一阶段的改动都在「所有页面共用的一层」上，靠点一两个页面看不出问题——
 * 漏掉一个文件里的 useMessage，就只有那一页的提示还是旧的。
 * 所以这里做静态全量扫描：扫的是源码树，不是抽样。
 *
 *   node scripts/check-shell.mjs
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

let pass = 0;
const fails = [];

function ok(name, detail = '') {
  pass++;
  console.log(`  \x1b[32m✓\x1b[0m ${name}${detail ? `  \x1b[90m${detail}\x1b[0m` : ''}`);
}
function bad(name, detail) {
  fails.push({ name, detail });
  console.log(`  \x1b[31m✗\x1b[0m ${name}\n      \x1b[31m${detail}\x1b[0m`);
}
function check(name, cond, detail = '') {
  cond ? ok(name, detail) : bad(name, detail || '断言失败');
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      walk(p, out);
    } else if (/\.(vue|ts|mjs)$/.test(entry)) {
      out.push(p);
    }
  }
  return out;
}

const files = walk(SRC);
const rel = (p) => relative(ROOT, p);
const read = (p) => readFileSync(p, 'utf8');

console.log('\n\x1b[1m1. 提示只剩一套\x1b[0m');

// 排除 toast.ts 自己：它的注释里解释了「为什么要取代 useMessage」
const SELF = /aurora\/toast\.ts$|components\/AuroraMenu\.vue$/;
// 只看代码行：注释里提到 useMessage 是在解释「为什么删」，不该算使用
const codeOf = (f) =>
  read(f)
    .split('\n')
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .join('\n');
const useMessage = files.filter((f) => !SELF.test(f) && /useMessage/.test(codeOf(f)));
check(
  '没有页面再直接用 naive 的 useMessage',
  useMessage.length === 0,
  useMessage.length ? `仍有 ${useMessage.length} 个：${useMessage.map(rel).join(', ')}` : '17 个文件已全部改走 toast()',
);

const naiveMessageCall = files.filter((f) => /\bmessage\.(success|error|warning|info)\(/.test(read(f)));
check('没有残留 message.success/error 调用', naiveMessageCall.length === 0, naiveMessageCall.map(rel).join(', '));

const toastImpl = files.filter((f) => /export const toast\b/.test(read(f)));
check('toast 只有一份实现', toastImpl.length === 1, toastImpl.map(rel).join(', '));

const shell = read(join(SRC, 'aurora/AuroraShell.vue'));
const authLayout = read(join(SRC, 'aurora/AuthLayout.vue'));
check('控制台壳层挂了 ToastHost', /<ToastHost\s*\/>/.test(shell));
check('认证页布局也挂了 ToastHost', /<ToastHost\s*\/>/.test(authLayout));
check('旧的单条 .toast 节点已移除', !/class="toast"\s*:class="\{ show: toastShow \}"/.test(shell));

const toastSrc = read(join(SRC, 'aurora/toast.ts'));
check('toast 做了同文案去重', /dup\b/.test(toastSrc) && /1200/.test(toastSrc), '1.2s 内同文案不叠加');
check('toast 有并发上限', /MAX_VISIBLE/.test(toastSrc));
check('toast 危险类停留更久', /danger:\s*4000/.test(toastSrc));

console.log('\n\x1b[1m2. 下拉菜单不再外挂\x1b[0m');

const nDropdown = files.filter((f) => !SELF.test(f) && /<n-dropdown/i.test(read(f)));
check('模板里没有 <n-dropdown>', nDropdown.length === 0, nDropdown.map(rel).join(', '));

const naiveImport = files.filter((f) => {
  const m = read(f).match(/import \{([^}]*)\} from 'naive-ui'/);
  return m && /NDropdown/.test(m[1]);
});
check('没有 import NDropdown', naiveImport.length === 0, naiveImport.map(rel).join(', '));

const menuUsers = files.filter((f) => /<AuroraMenu/.test(read(f)));
check('AuroraMenu 已被页面使用', menuUsers.length >= 5, `${menuUsers.length} 个文件`);

const menuSrc = read(join(SRC, 'aurora/components/AuroraMenu.vue'));
check('菜单支持分隔线', /divider/.test(menuSrc) && /am-sep/.test(menuSrc), '策略/依赖链菜单靠它分组');
check('菜单支持 disabled', /disabled\?: boolean/.test(menuSrc));
check('点击外部会关闭', /onDocDown/.test(menuSrc));
check('Esc 会关闭', /Escape/.test(menuSrc));

console.log('\n\x1b[1m3. 抽屉有统一模板\x1b[0m');

const drawerSrc = read(join(SRC, 'aurora/components/AuroraDrawer.vue'));
check('AuroraDrawer 存在', drawerSrc.length > 0);
check('抽屉锁页面滚动', /document\.body\.style\.overflow/.test(drawerSrc));
check('抽屉支持 Esc 关闭', /Escape/.test(drawerSrc));
check('抽屉有 aria-modal', /aria-modal="true"/.test(drawerSrc));
check('抽屉头部有语义色（tone）', /t-danger/.test(drawerSrc) && /--sc/.test(drawerSrc));

const drawerUsers = files.filter((f) => /<AuroraDrawer/.test(read(f)));
const drawerUses = drawerUsers.map(read).join('').match(/<AuroraDrawer/g) || [];
check(
  '抽屉全部换成了 AuroraDrawer',
  drawerUsers.length === 19 && drawerUses.length === 22,
  `${drawerUsers.length} 个文件 / ${drawerUses.length} 处（第 82 阶段删快照抽屉 20/22，第 85 阶段优选页加数据源设置抽屉 20/23；第 91 阶段重写关于页删掉许可证抽屉 19/22）`,
);

// 第 76 阶段：最后 13 个文件里的 14 处手写抽屉清零
const handmadeDrawer = files.filter(
  (f) => !/components\/AuroraDrawer\.vue$/.test(f) && /class="drawer show/.test(read(f)),
);
check('没有页面再手写 class="drawer show"', handmadeDrawer.length === 0, handmadeDrawer.map(rel).join(', '));

const asideDrawer = files.filter((f) => /<aside[\s\S]{0,120}?v-sheet/.test(read(f)));
check('没有页面用 <aside v-sheet> 自建抽屉', asideDrawer.length === 0, asideDrawer.map(rel).join(', '));

// 宽度只有四档：再出现 width="548px" 这种就说明又有人开始「随手调」
const inlineWidth = [...drawerUses.join('\n').matchAll(/\bwidth="\d+px"/g)];
check('没有抽屉再传 width 像素值', inlineWidth.length === 0, inlineWidth.map((m) => m[0]).join(', '));

const sizeType = drawerSrc.match(/size\?:\s*([^;]+);/);
const tiers = sizeType ? [...sizeType[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]) : [];
check('宽度只有 sm / md / lg / xl 四档', tiers.join(',') === 'sm,md,lg,xl', tiers.join(' / '));

const tierCss = new Map(
  [...drawerSrc.matchAll(/\.drawer\.dw-([a-z]+)\s*\{\s*width:\s*min\((\d+)px/g)].map((m) => [m[1], Number(m[2])]),
);
check(
  '四档分别是 400 / 500 / 560 / 620',
  tierCss.get('sm') === 400 && tierCss.get('md') === 500 && tierCss.get('lg') === 560 && tierCss.get('xl') === 620,
  [...tierCss].map(([k, v]) => `${k}=${v}`).join(' '),
);

// 绑了 :show 却没绑 @update:show 的抽屉，点遮罩和按 Esc 都关不掉
const unclosable = drawerUsers.filter((f) => {
  const src = read(f);
  return [...src.matchAll(/<AuroraDrawer\b([\s\S]*?)>/g)].some((m) => !/@update:show/.test(m[1]));
});
check('每个抽屉都接了 @update:show，关得掉', unclosable.length === 0, unclosable.map(rel).join(', '));

const noLabel = [...drawerUses].length && drawerUsers.filter((f) => {
  const src = read(f);
  return [...src.matchAll(/<AuroraDrawer\b([\s\S]*?)>/g)].some((m) => !/(^|\s):?title=/.test(m[1]));
});
check('每个抽屉都有标题（同时作为 aria-label）', !noLabel || noLabel.length === 0, noLabel ? noLabel.map(rel).join(', ') : '');

// aria-modal 说「后面那层不可交互」，就得真把焦点关在里面
check('抽屉打开时把焦点搬进来', /rootEl\.value\?\.focus\(\)/.test(drawerSrc) && /tabindex="-1"/.test(drawerSrc));
check('Tab 在抽屉内部循环（焦点陷阱）', /e\.key !== 'Tab'/.test(drawerSrc) && /FOCUSABLE/.test(drawerSrc));
check('关闭后焦点还给触发按钮', /lastFocus/.test(drawerSrc) && /document\.contains\(lastFocus\)/.test(drawerSrc));

// 分叉的头部类名（ch-dhead / rt-dhead / …）：全清，只剩页面内卡片头（in-dhead 不算抽屉）
const splitHeads = files.filter((f) => /class="(?!in-)[a-z]{2}-dhead/.test(read(f)));
check('没有 <page>-dhead 这类分叉头部', splitHeads.length === 0, splitHeads.map(rel).join(', '));

const cssRules = read(join(SRC, 'aurora/aurora.css'));
check(
  'aurora.css 里不再有「按类名罗列」的抽屉补丁',
  !/\.(ch|rt|ap|al|sr|tk)-dhead\b/.test(cssRules),
  '以前写 .drawer-head .icon-btn,.ch-dhead .icon-btn,… 每加一页追一个类名',
);

for (const [name, re] of [
  ['头部图标块', /drawer-ico/],
  ['标签行插槽', /drawer-tags/],
  ['语义色 tone', /t-neutral/],
  ['自定义强调色 accent', /accent\?: string/],
]) {
  check(`AuroraDrawer 支持${name}`, re.test(drawerSrc));
}

console.log('\n\x1b[1m3b. 遮罩与 Esc\x1b[0m');
check('壳层观察遮罩变化并锁背景滚动', /startOverlayWatch/.test(shell) && /ov-lock/.test(shell));
check('锁用 class 而非内联样式', /html\.ov-lock \.viewport/.test(cssRules));
check('Esc 能关掉手写抽屉', /overlay\.show:not\(\[data-esc\]\)/.test(shell), '模拟点一次遮罩');
check('AuroraDrawer 的遮罩自己处理 Esc', /data-esc="self"/.test(drawerSrc));

console.log('\n\x1b[1m3c. 没有组件库，也没有第二套主题\x1b[0m');

// 第 77 阶段：v2 里一个 naive 组件都不剩了，provider 栈与主题覆盖一起删
const anyNaiveImport = files.filter((f) => /from 'naive-ui'/.test(read(f)) && !/^\s*\*/.test(read(f)));
check('没有文件再 import naive-ui', anyNaiveImport.length === 0, anyNaiveImport.map(rel).join(', '));

const naiveTag = files.filter((f) => /<n-[a-z]/.test(read(f).replace(/\/\*[\s\S]*?\*\//g, '')));
check('模板里没有 <n-xxx> 组件', naiveTag.length === 0, naiveTag.map(rel).join(', '));

const pkg = JSON.parse(read(join(ROOT, 'package.json')));
check('package.json 里没有 naive-ui', !pkg.dependencies?.['naive-ui'] && !pkg.devDependencies?.['naive-ui']);
check('自动导入插件也一起删了', !pkg.devDependencies?.['unplugin-vue-components']);

// 主题属性只能有一个写入口：三处各写一份的下场是「偏好页切浅色，body 还是深色」
const themeWriters = files.filter((f) => /dataset\.theme\s*=/.test(read(f)));
check(
  '主题属性只有 theme-mode.ts 一处写入',
  themeWriters.length === 1 && /theme-mode\.ts$/.test(themeWriters[0]),
  themeWriters.map(rel).join(', '),
);

const themeReaders = files.filter((f) => /localStorage\.getItem\('dnsmgr_(aurora_)?theme'\)/.test(read(f)));
check('主题 key 只在 theme-mode.ts 里读', themeReaders.length <= 1, themeReaders.map(rel).join(', '));

// 只看样式与模板：注释里提到这个选择器不算（theme-mode.ts 的说明文字里就有）
const rootThemeAttr = files
  .filter((f) => /\.(vue|css)$/.test(f))
  .filter((f) => /\.aurora-root\[data-theme/.test(read(f)));
check('令牌不再挂在 .aurora-root 上（属性只在 <html>）', rootThemeAttr.length === 0, rootThemeAttr.map(rel).join(', '));

console.log('\n\x1b[1m3d. 键盘走得到每一行\x1b[0m');

/*
 * 这一节守的是「鼠标能点的，键盘也能到」。
 *
 * 之所以要自动扫：v-row 是个指令，忘记 import 不报错，只在控制台留一句
 * "Failed to resolve directive: row"，页面照常渲染，那一页的列表就静默地只剩鼠标能点。
 * 25 个文件用到它时，有 14 个是漏的——人工看不出来。
 */

/** 去掉注释再判断，避免「解释为什么删掉」的文字被当成使用 */
const stripComments = (src) =>
  src.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** 抽 template 区（含 <template> 里的内容，不含 <script>/<style>） */
const templateOf = (src) => {
  const i = src.indexOf('<template>');
  if (i < 0) return '';
  const j = src.lastIndexOf('</template>');
  return src.slice(i + 10, j);
};

const VOID = new Set(['input', 'img', 'br', 'hr', 'col', 'source', 'meta', 'link']);
const missing = [];

for (const f of files.filter((x) => /\.vue$/.test(x))) {
  const t = stripComments(templateOf(read(f)));
  // 只找开标签；属性里的 > 在这套代码里没有出现，简单切分够用
  for (const m of t.matchAll(/<(div|li|tr|td|a|span|article|section|label)\b([^>]*?)\/?>/g)) {
    const tag = m[1];
    const attrs = m[2];
    if (!/@click/.test(attrs)) continue;

    // 只写 .stop / .prevent 的，是替内部控件挡冒泡，本身不是交互
    const handler = attrs.match(/@click(?:\.\w+)*="([^"]*)"/);
    if (!handler || !handler[1].trim()) continue;

    const cls = (attrs.match(/class="([^"]*)"/) || [])[1] || '';
    if (/overlay|mask|scrim/.test(cls)) continue;

    const focusable =
      /\bv-row\b/.test(attrs) ||
      /\btabindex=/.test(attrs) ||
      /role="(button|switch|option|checkbox|tab|link)"/.test(attrs) ||
      (tag === 'a' && /href=/.test(attrs));
    if (focusable) continue;

    missing.push(`${relative(SRC, f)}:${cls.trim().split(/\s+/)[0] || tag}`);
  }
}

/*
 * 三处「故意不做 tab stop」，理由必须写在这：
 *  - panel-scrim  抽屉后面的遮罩，键盘用 Esc 关，不该进 Tab 序列
 *  - al-target    告警卡里的目标名，卡片本身已可聚焦并打开详情，目标在详情里也有
 *  - ev           日历格里的小事件条，格子已可聚焦；当天全部日程在右侧面板列出
 */
const A11Y_ALLOW = new Set([
  'aurora/AuroraShell.vue:panel-scrim',
  'aurora/views/Alerts.vue:al-target',
  'aurora/views/Schedule.vue:ev',
]);
const unexpected = missing.filter((x) => !A11Y_ALLOW.has(x));
check(
  '可点击元素都有键盘路径（白名单外 0 处）',
  unexpected.length === 0,
  unexpected.length ? unexpected.join(', ') : `白名单 ${A11Y_ALLOW.size} 处：${[...A11Y_ALLOW].join(' / ')}`,
);

// 标签改了、选择器没跟着改，是这一轮最容易漏的一种：样式不会报错，只会静默失效
const cssAll = read(join(SRC, 'aurora/aurora.css'));
check('CSS 里不再有 .facet a（筛选项已全部是 button）', !/\.facet a[\s{.:]/.test(cssAll), (cssAll.match(/\.facet a[\s{.:]/g) || []).length + ' 处');

const mainSrc = read(join(SRC, 'main.ts'));
check('v-row 是全局指令，不靠每个页面记得 import', /app\.directive\(\s*'row'/.test(mainSrc));

const a11ySrc = read(join(SRC, 'aurora/a11y.ts'));
check('v-row 响应 Enter / 空格', /'Enter'/.test(a11ySrc) && /' '/.test(a11ySrc));
check('v-row 可以退出 Tab 序列（v-row="false"）', /binding\.value !== false/.test(a11ySrc));
check('v-row 只在焦点落在行本身时响应', /e\.target !== el/.test(a11ySrc));

// 命令面板：最该被键盘用的地方，之前只有 Esc
const shellSrc = read(join(SRC, 'aurora/AuroraShell.vue'));
check('命令面板 ↑↓ 能移动高亮', /@keydown\.down\.prevent="moveCmd\(1\)"/.test(shellSrc) && /@keydown\.up\.prevent="moveCmd\(-1\)"/.test(shellSrc));
check('命令面板回车执行当前项', /@keydown\.enter\.prevent="runCmd"/.test(shellSrc));
check('命令面板对外暴露当前项（aria-activedescendant）', /aria-activedescendant/.test(shellSrc) && /role="listbox"/.test(shellSrc));
check('命令面板换了关键词就回到第一条', /watch\(\s*cmdQuery/.test(shellSrc));

// 抽屉：全站都是 v-if 控制，关闭时组件是被卸载的，焦点归还必须挂在 onBeforeUnmount
const unmountBlock = drawerSrc.slice(drawerSrc.indexOf('onBeforeUnmount('));
check('抽屉卸载时也归还焦点（v-if 关闭的唯一路径）', /restoreFocus\(\)/.test(unmountBlock));

// 日历 42 格不能是 42 个 tab stop
const scheduleSrc = read(join(SRC, 'aurora/views/Schedule.vue'));
check('日历用 roving tabindex，整组只停一次', /:tabindex="c\.date === selected \? 0 : -1"/.test(scheduleSrc));
check('日历方向键可移动焦点', /ArrowRight/.test(scheduleSrc) && /ArrowDown/.test(scheduleSrc));

console.log('\n\x1b[1m3e. 字体只带用得到的字\x1b[0m');

/*
 * 随包的 Inter / Space Grotesk 是完整版，一个 110 kB、一个 26 kB，
 * 里面装着西里尔、希腊、IPA 和几个 emoji —— 中文界面一个都用不上。
 * scripts/subset-fonts.py 把码位裁到「基础区间 + 源码里真的出现过的字符」。
 *
 * 这里守两件事：文件别又变回完整版；改了文案加了新字符之后，字体得跟着补。
 * 后一条最容易漏：少一个字不会报错，只会静默回退到系统字体，字重对不上。
 */
const FONTS = join(SRC, 'aurora/fonts');
const fontFiles = readdirSync(FONTS).filter((f) => f.endsWith('.woff2'));
check('六套字体都在', fontFiles.length === 6, fontFiles.join(', '));

const fontSizes = fontFiles.map((f) => ({ name: f, kb: statSync(join(FONTS, f)).size / 1024 }));
const oversize = fontSizes.filter((f) => f.kb > (f.name.startsWith('inter') ? 30 : 16));
check(
  '每个字体都在子集大小内（Inter ≤ 30 kB / SG ≤ 16 kB）',
  oversize.length === 0,
  oversize.length ? oversize.map((f) => `${f.name} ${f.kb.toFixed(1)}kB`).join(', ') : `合计 ${fontSizes.reduce((a, f) => a + f.kb, 0).toFixed(0)} kB`,
);

const cov = JSON.parse(read(join(FONTS, 'coverage.json')));
const covered = new Set();
for (const face of Object.values(cov.faces)) for (const cp of face.codepoints) covered.add(cp);

// 源码里出现、且不属于 CJK 的字符（中文走系统字体，不需要随包字体覆盖）
const isCjk = (cp) =>
  (cp >= 0x4e00 && cp <= 0x9fff) ||
  (cp >= 0x3400 && cp <= 0x4dbf) ||
  (cp >= 0x3000 && cp <= 0x303f) ||
  (cp >= 0xff00 && cp <= 0xffef);
// 注释里的树形符号（App.vue 那段 provider 栈）不渲染，扫之前先去掉
const codeOnly = (f) =>
  read(f)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !/^\s*\//.test(l))
    .join('\n');
const need = new Map();
for (const f of files.filter((x) => /\.(vue|ts|css)$/.test(x))) {
  for (const ch of codeOnly(f)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x20 || cp === 0x7f || isCjk(cp) || covered.has(cp)) continue;
    if (!need.has(cp)) need.set(cp, `${String.fromCodePoint(cp)} (${relative(SRC, f)})`);
  }
}
check(
  '源码里的字符字体都有（缺字会静默回退）',
  need.size === 0,
  need.size ? [...need.values()].slice(0, 6).join(' · ') + ' — 跑 python3 scripts/subset-fonts.py' : `${covered.size} 个码位`,
);

check('完整版字体在打包目录之外', existsSync(join(ROOT, 'fonts-src/inter-400.woff2')));

console.log('\n\x1b[1m3f. 404 不再被通配吞掉\x1b[0m');

/*
 * 第 80 阶段之前，api.ts 里有一条 /\/overview$/ 的通配：任何以 overview 结尾的
 * 接口 404 都算「还没做」，控制台不报警。二十多个页面各调一个 /xxx/overview，
 * 于是「后端没接」和「接了但挂了」在界面上完全一样。
 *
 * 现在只认 unbacked.ts 里登记过的前缀，其余一律当真错误。
 */
const apiSrc = read(join(SRC, 'api.ts'));
check('api.ts 没有 /overview$ 通配', !apiSrc.includes('overview$/'), '所有以 overview 结尾的 404 都该按真错误处理');
check('已知缺口只认 unbacked.ts 的前缀', /UNBACKED\.some/.test(apiSrc));

const unbackedSrc = read(join(SRC, 'aurora', 'unbacked.ts'));
const groups = [...unbackedSrc.matchAll(/prefix:\s*'([^']+)',\s*kind:\s*'(renamed|missing)'/g)];
check('缺口清单有分组', groups.length === 1, `${groups.length} 组前缀（第 94 阶段接掉 P3 四组、按方案 A 收起依赖编排后剩 1 组）`);
check(
  '每条缺口都写了理由',
  (unbackedSrc.match(/note:\s*'/g) || []).length === groups.length,
  `${(unbackedSrc.match(/note:\s*'/g) || []).length} 条说明`,
);
const navSrc = read(join(SRC, 'aurora/AuroraShell.vue'));
check('侧栏给未接后端的页面打标', /unbackedOf\(item\.path\)/.test(navSrc) && /tag-off/.test(navSrc));

console.log('\n\x1b[1m4. 打印\x1b[0m');

const css = read(join(SRC, 'aurora/aurora.css'));
check('aurora.css 有 @media print', /@media print/.test(css));
const printBlock = css.slice(css.indexOf('@media print'));
for (const [name, re] of [
  ['隐藏侧栏与面板', /\.rail,[\s\S]{0,80}\.panel/],
  ['隐藏底部导航', /\.bottomnav/],
  ['隐藏遮罩与提示', /\.overlay[\s\S]{0,40}\.toast/],
  ['深色变量翻成白纸', /--surface:\s*#fff/],
  ['只打印当前页', /\.view\.is-active/],
  ['展开滚动容器', /overflow:\s*visible\s*!important/],
  ['表格给边框', /border-bottom:\s*1px solid #d0d0d0/],
  ['表头每页重复', /table-header-group/],
  ['行不跨页', /break-inside:\s*avoid/],
]) {
  check(`打印：${name}`, re.test(printBlock));
}

console.log('\n\x1b[1m5. 404\x1b[0m');

const router = read(join(SRC, 'router.ts'));
check(
  '/v2 兜底指向 NotFound 页',
  /pathMatch\(\.\*\)\*/.test(router) && /NotFound\.vue/.test(router),
);
check('404 不再静默跳总览', !/':pathMatch\(\.\.\.\)\*', redirect: '\/v2\/overview'/.test(router));
check('旧地址翻译保留', /legacyTarget/.test(router));

const nf = read(join(SRC, 'aurora/views/NotFound.vue'));
check('404 页显示请求路径', /\{\{\s*path\s*\}\}/.test(nf));
check('404 页给三条出口（回到总览 / 打开页面搜索 / 查看审计日志）', (nf.match(/<AButton\b/g) || []).length >= 3 && nf.includes("go('/v2/overview')") && nf.includes("go('/v2/audit')") && nf.includes('openSearch'));
check('404 页可复制路径', /clipboard\.writeText/.test(nf));

console.log('\n\x1b[1m6. 二次验证\x1b[0m');

/*
 * 这一页之前是「看起来能用」的典型：二维码是种子随机点阵画的，
 * 密钥写死成 JBSW Y3DP EHPK 3PXP，绑定时只提交一个 6 位码。
 * 真实后端要的是 bind_token + 密码，且绑定后必须换掉本地令牌，
 * 否则 token_version 自增会把刚开完 2FA 的用户直接踢下线。
 */
const sec = read(join(SRC, 'aurora/views/AccountSecurity.vue'));
const qrSrc = read(join(SRC, 'aurora/qr.ts'));
const authRoute = read(join(ROOT, '..', 'backend/src/routes/auth.ts'));

check(
  '不再画伪二维码',
  !sec.includes('qrPath(') && !/JBSW Y3DP/.test(sec),
  '种子随机点阵与写死的示例密钥都删掉了',
);
check('二维码由 otpauth 链接生成', /QRCode\.toDataURL/.test(qrSrc));
check(
  '绑定走真实接口',
  sec.includes('/auth/totp-config') && !sec.includes("'/account/totp"),
  '旧的 /account/totp/bind 已不存在',
);
check('绑定时提交登录密码', /action:\s*'bind'/.test(sec) && /password:\s*bindPassword/.test(sec));
check('绑定时提交服务端下发的一次性令牌', /bind_token:\s*bindToken/.test(sec));
check('换绑要当前动态码', /current_code/.test(sec));
check(
  '绑定/关闭后替换本地令牌',
  (sec.match(/setToken\(/g) || []).length >= 2,
  '两个操作都会让 token_version 自增',
);
check('关闭二次验证不再复用通用确认框', /doDisableTotp/.test(sec) && !/totp\/disable/.test(sec));
check('后端关闭时作废恢复码', /revokeAllRecoveryCodes/.test(authRoute));
check('缺口清单不再登记 totp', !unbackedSrc.includes("'/api/account/totp'"));

console.log('\n\x1b[1m7. 系统参数\x1b[0m');

/*
 * 这一页以前整页是设计稿：42 项「登录验证码 / 默认 TTL / 并发上限」，
 * 后端一个键都不认。现在按后端 SETTINGS_KEYS 白名单重建表单，
 * 最容易回退的地方是「前端自己造一套键」或「敏感正则两边不一致」——
 * 前者表现为保存无效，后者表现为后端要密码而前端没弹输入框。
 */
const setView = read(join(SRC, 'aurora/views/Settings.vue'));
const setModel = read(join(SRC, 'aurora/settings.ts'));
const sysRoute = read(join(ROOT, '..', 'backend/src/routes/system.ts'));

check('页面调真实接口', setView.includes('/system/settings') && !setView.includes('/settings/overview') && !setView.includes('/settings/save'));
check('不再引用虚构快照 / 版本', !/SNAPSHOTS|snapOpen|meta\.version/.test(setView), 'v42 / 配置快照都是设计稿里的');

// 后端白名单 → 前端 buildGroups 里登记的键，做集合比对
const keyBlock = sysRoute.slice(sysRoute.indexOf('const SETTINGS_KEYS'), sysRoute.indexOf(']);', sysRoute.indexOf('const SETTINGS_KEYS')));
const backKeys = [...keyBlock.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).filter((k) => k !== 'SETTINGS_KEYS');
const frontKeys = [...setModel.matchAll(/item\(cfg,\s*'([a-z0-9_]+)'/g)].map((m) => m[1]);
const keyMissing = backKeys.filter((k) => k !== 'vcode' && !frontKeys.includes(k));
const keyExtra = frontKeys.filter((k) => !backKeys.includes(k));
check('前端键都在后端白名单里', keyExtra.length === 0, keyExtra.length ? `多出：${keyExtra.join(', ')}` : `${frontKeys.length} 个键`);
check('白名单里可用的键都摆上了', keyMissing.length === 0, keyMissing.length ? `缺：${keyMissing.join(', ')}` : '仅缺 vcode');
check(
  '死开关 vcode 不上页面',
  backKeys.includes('vcode') && !frontKeys.includes('vcode'),
  '后端白名单里有它，但没有任何一处读它',
);

// 敏感正则必须与后端逐字一致
const backRe = (sysRoute.match(/const SENSITIVE_SETTING_RE\s*=\s*\/(.+?)\/;/) || [])[1] || '';
const frontRe = (setModel.match(/export const SENSITIVE_KEY_RE\s*=\s*\/(.+?)\/;/) || [])[1] || '';
check('敏感键正则与后端一致', backRe && backRe === frontRe, backRe ? (backRe === frontRe ? '逐字相同' : '两边不一致') : '未找到');

check('保存时带上登录密码', /body\.password\s*=\s*password\.value/.test(setView));
check('提前拦截：没填密码不提交', /needPassword\.value\s*&&\s*!password\.value/.test(setView));
check('密钥掩码不落进输入框', /kind === 'secret'[\s\S]{0,120}value = base = ''/.test(setModel));
check('密钥留空 = 不改，只有点清除才提交空串', /storedValue[\s\S]{0,200}it\.cleared \? '' :/.test(setModel));
check('有测试发送入口', /testChannel/.test(setView) && /\/system\/mailtest/.test(setView));

console.log('\n\x1b[1m8. 解析容灾\x1b[0m');

/*
 * 这一页原来是「四条线路拨测」：system / alidns / dnspod 各一个值比对不一致。
 * 后端 dmonitor 没有线路概念，它是一条记录 + 主备值 + 检测方式 + 连续失败 N 次动手。
 * 回退的两种典型方式：页面又去调 /api/probes（后端没有），或者改回多线路模型。
 */
const dmView = read(join(SRC, 'aurora/views/Probes.vue'));
const dmModel = read(join(SRC, 'aurora/probes.ts'));
const dmRoute = read(join(ROOT, '..', 'backend/src/routes/dmonitor.ts'));

check('页面调 /dmonitor，不再调 /probes', dmView.includes('/dmonitor/tasks') && !dmView.includes("'/probes/"));
check('缺口清单不再登记 probes', !unbackedSrc.includes("'/api/probes'"));
check('不再有四条线路模型', !/LINE_META|pb-cells|sel\.lines/.test(dmView) && !/ProbeLine/.test(dmModel));
check('四种策略类型都在', (dmModel.match(/value: [0-3], label: '/g) || []).length >= 4 && /仅监控/.test(dmModel) && /主备切换/.test(dmModel));
check('三种检测方式都在', /Ping/.test(dmModel) && /TCP/.test(dmModel) && /HTTP/.test(dmModel));
check('主备切换必填备用值', /主备切换必须填备用值/.test(dmView));
check('超时不能大于间隔（与后端同一条规则）', /超时不能大于检测间隔/.test(dmView));
check('立即检测 / 启停 / 删除三个动作都在', /\/run`/.test(dmView) && /\/active`/.test(dmView) && /api\('DELETE'/.test(dmView));
check('新建时先选域名再拉记录', /\/dmonitor\/domains/.test(dmView) && /\/domains\/\$\{[^}]+\}\/records/.test(dmView));
check('后端确有对应的动作路由', /tasks\/:id\/run/.test(dmRoute) && /tasks\/:id\/active/.test(dmRoute) && /app\.delete\('\/api\/dmonitor\/tasks\/:id'/.test(dmRoute));
check('日志动作随策略类型翻译', /export function actionLabel/.test(dmModel) && /type === 2/.test(dmModel));
check('契约检查会去掉查询串', /split\('\?'\)\[0\]/.test(read(join(ROOT, 'scripts', 'check-api-contract.mjs'))));





console.log('\n\\x1b[1m9. 定时变更\\x1b[0m');

/*
 * 这一页原先整页是设计稿：/api/schedules/overview 一次给 plans/runs/records，
 * 每条计划带「当前值 before」，还写着「记录被人工改过会跳过」。
 * 后端 sctask 只有提交时的 recordinfo 快照，执行时直接调厂商接口，从不比对。
 * 回退点：页面调回 /schedules、前端自己造 before 当实时值、或又写「会跳过」。
 */
const schView = read(join(SRC, 'aurora/views/Schedules.vue'));
const schModel = read(join(SRC, 'aurora/schedules.ts'));
const schRoute = read(join(ROOT, '..', 'backend/src/routes/schedule.ts'));

check('页面调 /schedule/tasks，不再调 /schedules', schView.includes('/schedule/tasks') && !schView.includes("'/schedules"));
check('缺口清单不再登记 schedules', !unbackedSrc.includes("'/api/schedules'"));
check('不再声称「人工改过会跳过」', !/人工改过会跳过|执行会跳过|记录已被人工修改/.test(schView) && schView.includes('不会重新比对当前值'));
check('提交时快照按 recordinfo 解析', /parseRecordInfo/.test(schModel) && /snapshot: info\.value/.test(schModel));
check('switchtype 四种动作双向映射', /actionOfSwitchtype/.test(schModel) && /switchtypeOfAction/.test(schModel) && /return 'enable'/.test(schModel));
check('支持后端三种周期 + 单次', /type PlanPattern = 'once' \| 'daily' \| 'weekly' \| 'monthly'/.test(schModel) && /cycle === 2 \? 'monthly'/.test(schModel));
check('星期转换与后端一致（0=周日 ↔ 7=周日）', /n === 0 \? 7 : n/.test(schModel) && /=== 7 \? 0 :/.test(schModel));
check('保存提交真实字段', /switchtype: switchtypeOfAction\(f\.action\)/.test(schView) && /cycle: f\.pattern === 'weekly' \? 1/.test(schView) && /recordinfo: f\.action === 'modify' \? f\.recordinfo/.test(schView));
check('缺少解析线路或 TTL 会被识别并标出', /recordinfoOk/.test(schModel) && /缺少解析线路或 TTL/.test(schView));
check('启停 / 立即执行 / 删除走真实动作路由', /\/active`/.test(schView) && /\/run`/.test(schView) && /api\('DELETE', `\/schedule\/tasks\//.test(schView));
check('后端确有 monthly 与单次分支', /row\.cycle === 2/.test(read(join(ROOT, '..', 'backend/src/lib/schedule/scheduleService.ts'))) && /t\.getTime\(\) <= Date\.now\(\)/.test(schRoute));
check('近 7 天执行来自任务健康度，不再造 runs 列表', /\/tasks\/health/.test(schView) && /failedDaysOf/.test(schModel) && !/ScheduleRun/.test(schModel));
check('新建时先选域名再拉解析记录', /\/schedule\/domains/.test(schView) && /\/domains\/\$\{[^}]+\}\/records/.test(schView));


console.log('\n\\x1b[1m10. 优选 IP\\x1b[0m');

/*
 * 这一页原先整页是设计稿：/api/optimize/prefer 一次给 tasks/sources/candidates/kpi，
 * 每条任务带三条线路的 IP、延迟、测速曲线、执行历史与积分额度。
 * 后端 optimizeip 只有任务配置 + status(0/1/2) + errmsg + updatetime。
 * 回退点：页面调回 /optimize/prefer，或又在前端编 lines / trend / history 当真实数据。
 */
const opView = read(join(SRC, 'aurora/views/PreferIp.vue'));
const opModel = read(join(SRC, 'aurora/optimize.ts'));
const opRoute = read(join(ROOT, '..', 'backend/src/routes/optimizeip.ts'));
const opSvc = read(join(ROOT, '..', 'backend/src/lib/optimize/optimizeService.ts'));
const mockSrc = read(join(SRC, 'mock/index.ts'));

check('页面调 /optimize/tasks + settings，不再调 prefer/run/save', opView.includes('/optimize/tasks') && opView.includes('/optimize/settings') && !/optimize\/(prefer|overview|save|toggle|delete)/.test(opView) && !/api\('POST', '\/optimize\/run'/.test(opView));
check('缺口清单不再登记 optimize', !unbackedSrc.includes("'/api/optimize'"));
check('不再编造线路 IP / 延迟曲线 / 执行历史', !/avgMs\(|sparkPoints\(|quotaDays\(|\.lines\b|\.trend\b|\.history\b/.test(opModel) && !/\b(sel|t)\.lines\b|changedCount\(|nextIn\(|quotaBrief/.test(opView));
check('状态由 status 0/1/2 推导', /status === 2/.test(opModel) && /status === 1/.test(opModel) && /return 'idle'/.test(opModel));
check('cdn_type 1-4 映射四家厂商', /n === 2\) return 'cloudfront'/.test(opModel) && /n === 3\) return 'gcore'/.test(opModel) && /n === 4\) return 'edgeone'/.test(opModel));
check('type=1 → 默认线路承载，与后端一致', /Number\(r\.type\) === 1 \? 'default' : 'tri'/.test(opModel) && /type === 1 && line === 'CT'/.test(opSvc));
check('ip_type 按 v4 / v6 / v4,v6 处理', /IP_KIND_META/.test(opModel) && /'v4,v6'/.test(opModel) && /ipTypes = String\(row\.ip_type \|\| ''\)\.split\(','\)/.test(opSvc));
check('mock 的 ip_type 也改成后端口径（不再用 ipv4）', !/ip_type: 'ipv4/.test(mockSrc));
check('更新间隔是全局设置，不是每条任务', !/cycleMin/.test(opModel) && !/cycleMin/.test(opView) && /optimize_ip_min/.test(opView) && /10 \* 60|10080/.test(opView));
check('数据源设置四个键都提交', /optimize_ip_api: sForm\.value\.api/.test(opView) && /optimize_ip_key: sForm\.value\.key/.test(opView) && /optimize_ip_proxy: sForm\.value\.proxy/.test(opView) && /optimize_ip_min: Number\(sForm\.value\.min\)/.test(opView));
check('间隔 10-10080 前后端同一条规则', /m < 10 \|\| m > 10080/.test(opView) && /minute < 10 \|\| minute > 10080/.test(opRoute));
check('免费源查余额本地给结论', /!meta\.needsKey/.test(opView) && /无需密钥/.test(opView));
check('三张表的关键字段都与后端对得上', ['cdn_type','ip_type','recordnum','ttl','remark'].every((k) => opView.includes(k)) && /app\.post\('\/api\/optimize\/tasks'/.test(opRoute));
check('任务动作走真实路由（active / run / DELETE）', /\/active`/.test(opView) && /\/run`/.test(opView) && /api\('DELETE', `\/optimize\/tasks\//.test(opView));
check('任务历史改读健康度 optimize-id', /\/tasks\/health/.test(opView) && /optimize-\$\{sel\.value\.id\}/.test(opView));
check('域名下拉来自 /optimize/domains', /\/optimize\/domains/.test(opView));


console.log('\n\x1b[1m11. 流量分析\x1b[0m');

/*
 * 这一页原先把 /cdn/statistics/traffic 当成唯一数据源：一次返回环比、响应码、Top 榜。
 * 后端实际是 overview（每服务商一张卡）+ detail（按服务商目录返回指标序列与 Top）。
 * 回退点：页面调回 traffic、或给缺失指标编 0、或把「不提供」画成空图。
 */
const anView = read(join(SRC, 'aurora/views/Analytics.vue'));
const anModel = read(join(SRC, 'aurora/analytics.ts'));
const cdnRoute = read(join(ROOT, '..', 'backend/src/routes/cdn.ts'));
const mockSrc86 = read(join(SRC, 'mock/index.ts'));

check('页面改用 overview + detail，不再调虚构的 traffic', anView.includes('/cdn/statistics/overview') && anView.includes('/cdn/statistics/detail') && !anView.includes('/cdn/statistics/traffic'));
check('缺口清单不再登记 cdn/statistics', !unbackedSrc.includes("'/api/cdn/statistics'"));
check('请求带上后端支持的组与 Top 维度', /groups:\s*'traffic,bandwidth,request,cache,origin,status,top'/.test(anView) && /top:\s*'domain,url,referer'/.test(anView));
check('时间范围换成 startTime / endTime', /statWindow/.test(anModel) && /statWindow\(/.test(anView) && /startTime: statTime/.test(anModel) && /endTime: statTime/.test(anModel));
check('不再写死「较上一周期」环比', !anView.includes('较上一周期') && !anView.includes('TrafficResp') && !/kpis\.flux\.delta/.test(anView));
check('缺失指标如实写「不提供」，不拿 0 顶替', /hasValue/.test(anModel) && /当前数据源不提供/.test(anView));
check('缓存路径无 Top 时写清原因', /统计缓存只含汇总指标/.test(anView));
check('响应码来自 status 序列', /statusSlices/.test(anModel) && /sc_2xx/.test(anModel) && /fivePeakIndex/.test(anModel));
check('后端确有 overview 与 detail 路由', /app\.get\('\/api\/cdn\/statistics\/overview'/.test(cdnRoute) && /app\.get\('\/api\/cdn\/statistics\/detail'/.test(cdnRoute));
check('mock 按服务商能力过滤 Top 维度', /allowedDims/.test(mockSrc86));

console.log('\n\x1b[1m12. 部署任务\x1b[0m');

/*
 * 这一页原先调 /deploy/overview：带节点、运行记录、跟随续签开关，全是后端没有的概念。
 * 后端 cert_deploy 只有 aid/oid/config/status/active/error/lasttime，执行走 /process、
 * 启停走 /setactive、日志走 /logs、重置走 /reset，保存是 POST/PUT。回退点：又改回 /exec 或 /save，
 * 或把节点明细当真实数据画出来。
 */
const dpView = read(join(SRC, 'aurora/views/Deploy.vue'));
const dpModel = read(join(SRC, 'aurora/deploy.ts'));
const certRoute = read(join(ROOT, '..', 'backend/src/routes/cert.ts'));
const deploySvc = read(join(ROOT, '..', 'backend/src/lib/deployService.ts'));

check('页面改调 /deploy/tasks + process/setactive/logs/reset', dpView.includes("'/deploy/tasks'") && /\/process`/.test(dpView) && /\/setactive`/.test(dpView) && /\/logs`/.test(dpView) && /\/reset`/.test(dpView));
check('不再调 overview / exec / save / toggle', !/deploy\/overview/.test(dpView) && !/\/exec`/.test(dpView) && !/deploy\/tasks\/save/.test(dpView) && !/\/toggle`/.test(dpView));
check('缺口清单不再登记 deploy 与 deploy-accounts', !unbackedSrc.includes("'/api/deploy'") && !unbackedSrc.includes("'/api/deploy-accounts'"));
check('状态由 status 与 active 推导四种', /return 'paused'/.test(dpModel) && /status\) === 1/.test(dpModel) && /status\) < 0/.test(dpModel) && /return 'pending'/.test(dpModel));
check('不再有节点 / 运行记录 / 跟随续签这些后端没有的概念', !/followRenew|DEPLOY_RUNS|\.nodes\b/.test(dpView) && !/followRenew/.test(dpModel));
check('表单支持 textarea / checkbox / select / radio', /f\.type === 'textarea'/.test(dpView) && /f\.type === 'checkbox'/.test(dpView) && /f\.type === 'select'/.test(dpView) && /f\.type === 'radio'/.test(dpView));
check('show 表达式支持引号 / != / &&', dpModel.includes("split('&&')") && dpModel.includes("m[2] === '==' ?"));
check('保存走 POST / PUT，删除走 DELETE', /api\('POST', '\/deploy\/tasks'/.test(dpView) && /api\('PUT', `\/deploy\/tasks\//.test(dpView) && /api\('DELETE', `\/deploy\/tasks\//.test(dpView));
check('执行失败由后端写 status=-1 + error，页面原样展示', /res\?\.code !== 0/.test(dpView) && /dp-log/.test(dpView) && /t\.error/.test(dpView));
check('后端 reset 清掉旧 error', /error = ''/.test(deploySvc) && /SET status = 0/.test(deploySvc));
check('后端确有 process / setactive / reset / logs 路由', /tasks\/:id\/process/.test(certRoute) && /tasks\/:id\/setactive/.test(certRoute) && /tasks\/:id\/reset/.test(certRoute) && /tasks\/:id\/logs/.test(certRoute));
check('mock 部署任务使用后端真实字段与日志路由', /type: 'btpanel'/.test(mockSrc86) && /status: -1/.test(mockSrc86) && mockSrc86.includes('const dlog = path.match'));

console.log('\n\x1b[1m13. 集成与 API\x1b[0m');

/*
 * 这一页原先调 /api/integrations/overview：令牌带 24 小时逐时调用量、成功率、
 * 限流拦截和逐条请求记录，作用域是 6 个虚构的 domains:read / admin 之类。
 * 后端是 /api/api-keys：20 个模块 × read/write/* 的作用域、key_prefix、IP 白名单、
 * 最近使用时间与 IP、旧版 apikey 字段；没有调用量统计，审计只记写操作。
 * 回退点：页面调回 /integrations、又画逐时柱图/成功率、或作用域与后端模块表脱节。
 */
const ivView = read(join(SRC, 'aurora/views/Integrations.vue'));
const ivModel = read(join(SRC, 'aurora/integrations.ts'));
const ivRoute = read(join(ROOT, '..', 'backend/src/routes/apiKeys.ts'));
const ivLib = read(join(ROOT, '..', 'backend/src/lib/apiKeys.ts'));
const mockSrc87 = read(join(SRC, 'mock/index.ts'));

check('页面改调 /api/api-keys 与 /scopes，不再调 /integrations', ivView.includes("'/api-keys'") && ivView.includes("'/api-keys/scopes'") && !ivView.includes('/api/integrations') && !ivView.includes('/integrations/'));
check('缺口清单不再登记 integrations', !unbackedSrc.includes("'/api/integrations'"));
check('后端确有 scopes / list / 创建 / 修改 / 轮换 / 全部停用 / 旧版停用路由', /app\.get\('\/api\/api-keys\/scopes'/.test(ivRoute) && /app\.get\('\/api\/api-keys'/.test(ivRoute) && /app\.post\('\/api\/api-keys'/.test(ivRoute) && /app\.patch\('\/api\/api-keys\/:id'/.test(ivRoute) && /api-keys\/:id\/rotate/.test(ivRoute) && /api-keys\/revoke-all/.test(ivRoute) && /api-keys\/legacy/.test(ivRoute));

const backModules = (/export const API_KEY_MODULES = \[([\s\S]*?)\]/.exec(ivLib) || ['', ''])[1].match(/'([a-z0-9_-]+)'/g) || [];
const frontModules = [...ivModel.matchAll(/\{ key: '([a-z0-9_-]+)', label:/g)].map((m) => m[1]);
check('作用域模块表与后端同序同集合', backModules.length === 21 && backModules.join(',') === frontModules.map((k) => `'${k}'`).join(','), `后端 ${backModules.length} / 前端 ${frontModules.length}`);
check('作用域格式遵循后端 normalizeScopes（mod:read|write|*，全局 *|read|write）', /s === '\*' \|\| s === 'read' \|\| s === 'write'/.test(ivModel) && /if \(d\.mode === 'all'\) return \['\*'\]/.test(ivModel));
check('模块模式生成 mod:read / mod:write / mod:*', /\$\{m\.key\}:\*/.test(ivModel) && /\$\{m\.key\}:read/.test(ivModel) && /\$\{m\.key\}:write/.test(ivModel));
check('不再编造逐时调用量 / 成功率 / 限流拦截', !/calls24h|successRate|throttled24h|errors24h|\.hours\b|fakeSecret/.test(ivModel) && !/calls24h|successRate|throttled24h|errors24h|tk-hours/.test(ivView));
check('状态由 active 与 expires_at 推导', /return 'disabled'/.test(ivModel) && /return 'expired'/.test(ivModel) && /return 'expiring'/.test(ivModel) && /return 'active'/.test(ivModel));
check('列表字段用后端真实名（key_prefix / ip_allowlist / expires_at / last_used_*）', /key_prefix/.test(ivModel) && /ip_allowlist/.test(ivModel) && /last_used_at/.test(ivModel) && /last_used_ip/.test(ivModel) && /row\.key_prefix/.test(ivView) && /row\.ip_allowlist/.test(ivView));
check('写操作走真实路由：POST / PATCH / DELETE / rotate / legacy / revoke-all', /api\('POST', '\/api-keys'/.test(ivView) && /api\('PATCH', `\/api-keys\/\$\{/.test(ivView) && /api\('DELETE', `\/api-keys\/\$\{/.test(ivView) && /api\('POST', `\/api-keys\/\$\{[^}]+\}\/rotate`/.test(ivView) && /api\('DELETE', '\/api-keys\/legacy'/.test(ivView) && /api\('POST', '\/api-keys\/revoke-all'/.test(ivView));
check('写操作都带登录密码（后端 requireLoginPassword）', /password: form\.password/.test(ivView) && (ivView.match(/password: pw/g) || []).length >= 6);
check('一次性明文只用后端返回的 data.key', /res\.data\?\.key/.test(ivView) && /res\.data\.key/.test(ivView) && !/fakeSecret/.test(ivModel + ivView));
check('变更留痕读 /audit/logs?module=apikeys', /\/audit\/logs/.test(ivView) && /module: 'apikeys'/.test(ivView) && /apikey\.create/.test(ivModel) && /apikey\.rotate/.test(ivModel));
check('创建频控常量与后端一致（20 次/小时）', /CREATE_LIMIT_PER_HOUR = 20/.test(ivModel) && /api-key-create:\$\{req\.user\.uid\}`, 20, 60 \* 60_000/.test(ivRoute));
check('作用域卡取自后端 /scopes 的 modules', /scopeRes\.data\?\.modules/.test(ivView) && /serverModules/.test(ivView));
check('旧版 Key 来自 list.legacy', /keysRes\.data\.legacy/.test(ivView) && /legacy\.prefix/.test(ivView) && /legacy\.enabled/.test(ivView));
check('mock 用 api-keys 全套路由并写入审计，不再有 /api/integrations/', /path === '\/api\/api-keys'/.test(mockSrc87) && /MOCK_API_KEYS/.test(mockSrc87) && /mockApiAudit/.test(mockSrc87) && !mockSrc87.includes('/api/integrations'));

console.log('\n\x1b[1m14. 备份与恢复\x1b[0m');

const bkView = read(join(SRC, 'aurora/views/Backup.vue'));
const bkModel = read(join(SRC, 'aurora/backup.ts'));
const bkRoute = read(join(ROOT, '..', 'backend/src/routes/backup.ts'));
const manifestSrc = read(join(ROOT, '..', 'backend/src/lib/backup/manifest.ts'));
const mockSrc88 = read(join(SRC, 'mock/index.ts'));

check('页面改调 /backup/overview 与 /restore/verify，缺口不再登记 backup', bkView.includes("'/backup/overview'") && bkView.includes("'/backup/restore/verify'") && !unbackedSrc.includes("'/api/backup'"));
check('后端确有 overview 与 restore/verify，且只给管理员', /app\.get\('\/api\/backup\/overview'/.test(bkRoute) && /app\.post\('\/api\/backup\/restore\/verify'/.test(bkRoute) && /backup\/overview'[\s\S]{0,200}isAdmin/.test(bkRoute) && /restore\/verify'[\s\S]{0,200}isAdmin/.test(bkRoute));
const bkCode = (s) => s.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
check('删掉虚构概念：恢复演练 / 密钥指纹 / 逐条冲突选择', !/fingerprint|恢复演练|keepCurrent|choices\b|drill/i.test(bkView + bkCode(bkModel)));
check('接口改到真实端点（POST /backup/key、PUT /schedules/:id、POST /destinations）', /api\('POST', '\/backup\/key'/.test(bkView) && !bkView.includes('key/rotate') && /api\('PUT', `\/backup\/schedules\/\$\{/.test(bkView) && !bkView.includes('/toggle') && /api\('POST', '\/backup\/destinations'/.test(bkView) && /api\('PUT', `\/backup\/destinations\/\$\{/.test(bkView));
check('导出带 scope=site / include_logs / dest_id / 登录密码', /scope: 'site'/.test(bkView) && /include_logs: exp\.include_logs/.test(bkView) && /dest_id: Number\(exp\.dest_id\)/.test(bkView) && /password: exp\.password/.test(bkView));
check('下载走真实流接口，不再在前端拼占位文件', /fetch\(`\/api\/backup\/jobs\/\$\{j\.id\}\/download`/.test(bkView) && !/version:\s*3/.test(bkView) && !bkView.includes('占位文件'));
check('校验按后端 dryRun 逐表列行数', /verifyTables/.test(bkModel) && /tableRows/.test(bkView) && /totalRows/.test(bkView) && !/impact\.conflicts/.test(bkView));
check('执行需要确认文本与登录密码（RESTORE / REPLACE）', /requiredConfirm/.test(bkModel) && /'RESTORE'/.test(bkModel) && /'REPLACE'/.test(bkModel) && /confirmTxt\.value !== needConfirm/.test(bkView) && /password: pwd\.value/.test(bkView));
check('替换恢复后提示会话失效，不自动发请求跳走', /sessionInvalid/.test(bkView) && /重新登录/.test(bkView) && /m !== 'replace'/.test(bkView));
check('密钥只显示 configured / managedByEnv', /configured: boolean; managedByEnv: boolean/.test(bkModel) && /key\.managedByEnv/.test(bkView) && !/rotatedAt|\.algo\b/.test(bkModel));
check('跨站点恢复：可查看源站点密钥并在恢复文件时填写归档密钥', /api\('POST', '\/backup\/key\/reveal'/.test(bkView) && /fields\.backup_key = archiveKey\.value/.test(bkView) && /reverifyFile/.test(bkView) && /keyNeeded/.test(bkView) && /keys?ForArchive[\s\S]*explicitKeys|parseBackupKeys/.test(bkRoute) && /parseBackupKeys/.test(read(join(ROOT, '..', 'backend/src/lib/backup/key.ts'))) && /'\/api\/backup\/key\/reveal'/.test(mockSrc88));
check('计划用真实字段，启停走 PUT 带 enabled 与密码', /hour: number;\s*minute: number;\s*weekday: number/.test(bkModel) && /keep_count/.test(bkView) && /keep_days/.test(bkView) && /enabled: next/.test(bkView) && /password: pw/.test(bkView));
check('目的地用 webdav / s3 字段与 last_test_ok / last_test_msg', /DestType = 'webdav' \| 's3'/.test(bkModel) && /last_test_ok/.test(bkModel) && /last_test_msg/.test(bkView) && /password: pw/.test(bkView));
const mBlocks = (/export const TABLES = \[([\s\S]*?)\] as const;/.exec(manifestSrc) || ['', ''])[1];
const backTables = [...mBlocks.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const fBlocks = (/export const TABLE_ORDER = \[([\s\S]*?)\];/.exec(bkModel) || ['', ''])[1];
const frontTables = [...fBlocks.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
check('表顺序与后端 manifest.TABLES 同序同集合', backTables.length > 20 && backTables.join(',') === frontTables.join(','), `后端 ${backTables.length} 表 / 前端 ${frontTables.length} 表`);
check('mock 用真实形状并支持 import dryRun（FormData）', /function backupOverview\(\)/.test(mockSrc88) && /instanceof FormData/.test(mockSrc88) && /dry_run/.test(mockSrc88) && !mockSrc88.includes('/api/backup/key/rotate') && !/\/api\/backup\/schedules\/\d+\/toggle/.test(mockSrc88));
check('后端接口自检已注册并接入 CI', /check:backup-api/.test(read(join(ROOT, '..', 'backend', 'package.json'))) && /check:backup-api/.test(read(join(ROOT, '..', '.github', 'workflows', 'ci.yml'))));

console.log('\n\x1b[1m15. 证书批量续签与 DNS 校验\x1b[0m');

const ctView = read(join(SRC, 'aurora/views/Certificates.vue'));
const ctModel = read(join(SRC, 'aurora/certificates.ts'));
const ctRoute = read(join(ROOT, '..', 'backend/src/routes/cert.ts'));
const ctLib = read(join(ROOT, '..', 'backend/src/lib/cert/dnsCheck.ts'));
const ctTask = read(join(ROOT, '..', 'backend/src/lib/cert/certTaskService.ts'));

check('页面改调 batch-renew 与 dns-check，缺口不再登记 cert/orders', ctView.includes("'/cert/orders/batch-renew'") && ctView.includes('/dns-check') && !unbackedSrc.includes("'/api/cert/orders'"));
check('后端确有批量续签与 DNS 校验路由，且仅管理员', /app\.post\('\/api\/cert\/orders\/batch-renew'/.test(ctRoute) && /app\.post\('\/api\/cert\/orders\/:id\/dns-check'/.test(ctRoute) && /const auth = \{[\s\S]{0,220}checkLevel\(req\.user, 2\)/.test(ctRoute));
check('删掉写死的 DNS 种子、检查历史与尝试次数', !/DNS_CHECKS|dnsCheckOf|dnsCheck\b.*seed|history|attempts/.test(ctModel) && !/DNS_CHECKS|dnsCheckOf|dns-hrow|检查记录/.test(ctView));
check('续签分组用真实字段：aid=0 手动导入 / status 1·2·0·4 阻断 / 负数可重试', /Number\(o\?\.aid\) === 0 \|\| o\?\.type === 'manual'/.test(ctModel) && /st === 4/.test(ctModel) && /st === 1/.test(ctModel) && /st === 2/.test(ctModel) && /st === 0/.test(ctModel) && /if \(st < 0\)/.test(ctModel) && /group: 'now'[\s\S]{0,80}上次签发失败/.test(ctModel));
check('状态映射覆盖 0–4 与负数原因（含已吊销）', /4: '已吊销'/.test(ctModel) && /st === 4\) return \{ key: 'revoked'/.test(ctModel) && /-7\]: '签发证书失败'/.test(ctModel));
check('单张续签对已签发订单传 reset=1，失败订单保留现场重试', /reset: 1/.test(ctView) && /const isIssued = Number\(o\.status\) === 3/.test(ctView) && /Number\(o\.status\) < 0 \? '重试'/.test(ctView));
check('吊销后按真实状态刷新，不再本地写成 -1', !/target\.status = -1/.test(ctView) && /res\?\.msg \|\| '吊销失败'/.test(ctView) && /await load\(true\)/.test(ctView));
check('批量结果展示真实 applied / skipped 原因 / job_id，不再编 auditId', !/auditId/.test(ctView) && /d\?\.skipped/.test(ctView) && /Number\(d\?\.job_id \|\| 0\)/.test(ctView) && /skippedMap/.test(ctView));
check('DNS 抽屉逐条展示期望值与当前解析，不再编查询解析器单值', /期望值/.test(ctView) && /当前解析/.test(ctView) && /detectedText\(r\)/.test(ctView) && /后台已重试/.test(ctView));
check('操作日志按后端文本日志逐行解析，「无日志」归一为空记录而不落到读取失败', /parseCertLogResponse\(res\)/.test(ctView) && /function parseCertLog/.test(ctModel) && /function parseLine/.test(ctModel) && /function parseCertLogResponse/.test(ctModel) && /msg === '无日志'/.test(ctModel) && /操作记录读取失败/.test(ctView));
const ctFilesModal = read(join(SRC, 'aurora/components/CertFilesModal.vue'));
check('证书文件弹窗：验证密码后可在线预览证书链/私钥并复制，服务端无 PFX 时浏览器本地生成兜底，下载链接挂载后延迟释放', ctFilesModal.includes('size="lg"') && ctFilesModal.includes('在线预览') && ctFilesModal.includes('复制证书') && ctFilesModal.includes('复制私钥') && ctFilesModal.includes('copyPreview') && ctFilesModal.includes('证书链已复制') && ctFilesModal.includes('私钥已复制') && ctFilesModal.includes('execCommand(\'copy\')') && ctFilesModal.includes('buildClientPfx') && ctFilesModal.includes('randomPfxPass') && ctFilesModal.includes('void ensurePfx()') && ctFilesModal.includes('document.body.appendChild(a)') && ctFilesModal.includes('setTimeout(() => URL.revokeObjectURL(url), 60_000)') && /async function buildClientPfx/.test(ctModel) && /import\('node-forge'\)/.test(ctModel));
check('后端 DNS 校验只读，非待验证状态不拿残留 dns 去查', /checkable = status === 1 \|\| status === -3 \|\| status === -4/.test(ctRoute) && /checkDnsRecords\(records, localResolve\)/.test(ctRoute) && /flattenDnsList\(decryptConfig\(row\.dns\)/.test(ctRoute) && !/UPDATE[\s\S]{0,80}dns-check/.test(ctRoute));
check('后端判定区分 ok / stale / missing / none 且归一大小写引号尾点', /state: 'ok'/.test(ctLib) && /state: 'stale'/.test(ctLib) && /state: 'missing'/.test(ctLib) && /state: 'none'/.test(ctLib) && /replace\(\/\^"\(\.\*\)"\$\/, '\$1'\)/.test(ctLib) && /replace\(\/\\\.\+\$\/, ''\)/.test(ctLib));
check('批量续签跳过原因覆盖手动导入、已吊销、待验证、待提交、锁定与无权', ['手动导入的证书没有 ACME 通道', '证书已吊销，请重新申请', '仍在等待 DNS 验证', '已在待处理队列中', '订单正在处理中', '证书订单不存在或无权访问'].every((t) => ctRoute.includes(t)));
check('调度器继续推进 isauto=0 的进行中订单，不自动重试其失败订单', /\(isauto = 1 OR status IN \(0, 1, 2\)\)/.test(ctTask));
check('mock 批量续签返回逐条 skipped、重置为待提交并生成 job_id', /skipped\.push\(\{ id, reason:/.test(mockSrc) && /ids: targets, job_id: jobId/.test(mockSrc) && /o\.status = 0;/.test(mockSrc) && /CERT_DNS_MOCK/.test(mockSrc));
check('mock 的 DNS 校验按订单返回 records / actual / matched', /actual: \[\.\.\.r\.actual\]/.test(mockSrc) && /state = mock\.state/.test(mockSrc) && /retry: Number\(order\.retry \|\| 0\)/.test(mockSrc));
check('后端接口自检已注册并接入 CI', /check:cert-api/.test(read(join(ROOT, '..', 'backend', 'package.json'))) && /check:cert-api/.test(read(join(ROOT, '..', '.github', 'workflows', 'ci.yml'))));

console.log('\n\x1b[1m16. 凭据吊销与部署账户\x1b[0m');

const daView = read(join(SRC, 'aurora/views/DeployAccounts.vue'));
const daModel = read(join(SRC, 'aurora/deployAccounts.ts'));
const rvView = read(join(SRC, 'aurora/views/Revoke.vue'));
const rvModel = read(join(SRC, 'aurora/revoke.ts'));
const daRoute = read(join(ROOT, '..', 'backend/src/routes/deployAccounts.ts'));
const crRoute = read(join(ROOT, '..', 'backend/src/routes/credentials.ts'));
const ovLib = read(join(ROOT, '..', 'backend/src/lib/credentials/overview.ts'));
const dpSvc = read(join(ROOT, '..', 'backend/src/lib/deployService.ts'));

check('页面改调真实接口，缺口不再登记 deploy-accounts 与 revoke', daView.includes("'/deploy-accounts/overview'") && daView.includes('/deploy-accounts/save') && rvView.includes("'/credentials/revoke/run'") && rvView.includes("'/credentials/revoke/check'") && !unbackedSrc.includes("'/api/deploy-accounts'") && !unbackedSrc.includes("'/api/credentials/revoke'"));
check('部署账户类型与后端 deployConfig 对齐，不再用 oss/AK 虚构字段', daModel.includes("export type CredType = 'btpanel' | 'qzyun' | 's3storage' | 'ssh'") && !/apiKey|baseUrl|verifyTls|accessKeySecret/.test(daModel + daView));
check('部署凭据只回显尾号与掩码，页面不再提供明文显示', daView.includes('a.tail') && daView.includes('明文不回显') && !/revealed\[|reveal\(|显示凭据/.test(daView) && daRoute.includes('maskConfig(safeConfig)') && daRoute.includes('tail: tailOf'));
check('保存/测试/轮换都真实调用 provider.check()，步骤为两步', daRoute.includes('await provider.check()') && daRoute.includes("name: '连接验证'") && daRoute.includes("name: '配置检查'") && daRoute.includes('function missingFields'));
check('停用真正拦截部署任务：创建与执行都校验 deploy_account_meta', certRoute.includes('deploy_account_meta') && certRoute.includes('部署账户已停用') && dpSvc.includes('deploy_account_meta') && dpSvc.includes('该部署账户已停用'));
check('删除前检查任务引用，掩码回传不覆盖旧密钥', daRoute.includes('个部署任务在用这套凭据') && daRoute.includes('mergeMaskedConfig(cleanConfig') && daRoute.includes('没有可切换的内容'));
check('吊销后端只做本机隔离：清空密钥 + 停用 + 留痕，厂商侧必须人工确认', crRoute.includes('SET config = ?') && crRoute.includes('disabled = 1') && crRoute.includes('本机凭据已清除') && crRoute.includes('厂商侧密钥已禁用') && crRoute.includes('b.confirm === true') && crRoute.includes('const ok = confirmed && cleared'));
check('吊销页面去掉虚构厂商生效时间与自动签发，步骤为真实三步', !/VENDOR_SPEED|speedOf|downtimeOf/.test(rvModel + rvView) && rvModel.includes("new Set([") && rvModel.includes("key: 'clear'") && rvModel.includes("key: 'disable'") && rvModel.includes("key: 'record'") && rvView.includes('厂商控制台'));
check('核实项来自后端，确认厂商禁用才放行善后', rvView.includes("'/credentials/revoke/check'") && rvView.includes('confirmVendor') && rvView.includes('verifyFail') && !rvView.includes('verify.value.map((v, i) => (i === 0 ? v'));
check('部署账户（deploy=1）不再混进凭据中心', ovLib.includes("'deploy'") && ovLib.includes('Number(r.deploy || 0) !== 1'));
check('mock 对齐吊销三步确认流程与部署账户新字段', /本机凭据已清除/.test(mockSrc) && mockSrc.includes('/api/credentials/revoke/check') && mockSrc.includes('s3storage') && mockSrc.includes("tail: '3f9c'"));
check('后端接口自检已注册并接入 CI', read(join(ROOT, '..', 'backend', 'package.json')).includes('check:deploy-api') && read(join(ROOT, '..', '.github', 'workflows', 'ci.yml')).includes('check:deploy-api'));

console.log('\n\x1b[1m17. P0 收尾五组：关于 / 作业重跑 / 邀请 / 图谱 / 待办\x1b[0m');

const p0AboutView = read(join(SRC, 'aurora/views/About.vue'));
const p0AboutModel = read(join(SRC, 'aurora/about.ts'));
const p0AboutRoute = read(join(ROOT, '..', 'backend/src/routes/about.ts'));
const p0UserView = read(join(SRC, 'aurora/views/Users.vue'));
const p0UserModel = read(join(SRC, 'aurora/users.ts'));
const p0UserRoute = read(join(ROOT, '..', 'backend/src/routes/user.ts'));
const p0AuthRoute = read(join(ROOT, '..', 'backend/src/routes/auth.ts'));
const p0AcceptView = read(join(SRC, 'views/AcceptInvite.vue'));
const p0Router = read(join(SRC, 'router.ts'));
const p0JobsRoute = read(join(ROOT, '..', 'backend/src/routes/jobs.ts'));
const p0JobRetry = read(join(ROOT, '..', 'backend/src/lib/jobRetry.ts'));
const p0GraphRoute = read(join(ROOT, '..', 'backend/src/routes/graph.ts'));
const p0InboxRoute = read(join(ROOT, '..', 'backend/src/routes/inbox.ts'));
const p0Insight = read(join(ROOT, '..', 'backend/src/lib/insight.ts'));
const p0InboxView = read(join(SRC, 'aurora/views/Inbox.vue'));

check('关于页改调真实接口，不再有虚构的依赖 / 健康检查 / 更新日志', p0AboutView.includes("api<any>('GET', '/about'") && p0AboutView.includes("'/about/check-update'") && !/CHANGELOG|HEALTH|DEPS|docker compose|镜像摘要|Redis|PostgreSQL/.test(p0AboutView) && p0AboutModel.includes('formatUptime') && p0AboutModel.includes('buildDiagnostics'));
check('关于接口补真实数据库类型，runtime 字段只给管理员', p0AboutRoute.includes('getDbType') && p0AboutRoute.includes("db: String(getDbType()") && p0AboutRoute.includes('checkLevel(req.user, 2)'));
check('用户页改接 /users/overview，角色/启停带当前登录密码并处理错误码', p0UserView.includes("'/users/overview'") && p0UserView.includes('roleLevel(') && p0UserView.includes('password: confirmPwd.value') && p0UserView.includes('confirm_password: invitePwd.value') && p0UserView.includes('res?.code !== 0') && p0UserModel.includes("role === 'viewer' ? 1 : 2"));
check('邀请后端只存 token 哈希、72 小时过期、必须重输登录密码', p0UserRoute.includes('hashInviteToken') && p0UserRoute.includes('72 * 3600 * 1000') && p0UserRoute.includes("'user.invite'") && p0UserRoute.includes('仅超级管理员可邀请超级管理员') && p0UserRoute.includes('token_hash'));
check('接受邀请：公开接口、单次使用、bcrypt 建号、过期拒绝', p0AuthRoute.includes("'/api/auth/accept-invite'") && p0AuthRoute.includes('status = 0') && p0AuthRoute.includes('bcrypt.hash(password, 10)') && p0AuthRoute.includes('邀请链接已过期') && p0AcceptView.includes("'/auth/accept-invite'") && p0Router.includes("path: '/accept-invite'") && p0Router.includes('meta: { public: true }'));
check('作业重跑只接受 failed/partial，按类型登记执行器，未知类型明确拒绝', p0JobsRoute.includes("'/api/jobs/:id/retry'") && p0JobsRoute.includes("status !== 'failed' && status !== 'partial'") && p0JobRetry.includes("type === 'cert.orders.process'") && p0JobRetry.includes("type === 'cert.deploy.process'") && p0JobRetry.includes('该类型的任务不支持从运行记录重跑') && p0JobRetry.includes('canAccessCertOrder'));
check('图谱接口边来自真实外键，按可见范围过滤私有账户与共享内容', p0GraphRoute.includes("kind: 'covers'") && p0GraphRoute.includes("kind: 'deploys'") && p0GraphRoute.includes("kind: 'uses'") && p0Insight.includes('listVisibleAccounts') && p0Insight.includes('visibleDomainCondition') && p0Insight.includes('Number(a.deploy) === 1'));
check('待办实时聚合证书/域名/部署/凭据，忽略稍后只写个人状态表', p0InboxRoute.includes('loadInsightScope') && p0InboxRoute.includes('inbox_state') && p0InboxRoute.includes('snooze_until') && p0InboxRoute.includes("'/api/inbox/snooze'") && p0InboxRoute.includes("'/api/inbox/ignore'") && p0InboxRoute.includes("'/api/inbox/restore'") && p0InboxView.includes('扫描范围') && !p0InboxView.includes('最近 7 天的处理节奏'));
check('新表 user_invite / inbox_state 有建表与幂等迁移', read(join(ROOT, '..', 'backend/src/sql/schema-init.sql')).includes('dnsmgr_user_invite') && read(join(ROOT, '..', 'backend/src/migrate.ts')).includes("table('user_invite')") && read(join(ROOT, '..', 'backend/src/migrate.ts')).includes("table('inbox_state')"));
check('mock 对齐关于、邀请接受与概览接口', mockSrc.includes("if (path === '/api/about')") && mockSrc.includes("'/api/about/check-update'") && mockSrc.includes("'/api/auth/accept-invite'") && mockSrc.includes('MOCK_ABOUT'));
check('缺口清单删除 P0 五组（剩 12 组 / 61 调用点）', !unbackedSrc.includes("'/api/about'") && !unbackedSrc.includes("'/api/inbox'") && !unbackedSrc.includes("'/api/graph'") && !unbackedSrc.includes("'/api/jobs'") && !unbackedSrc.includes("'/api/users/invite'"));
check('P0 接口自检已注册并接入 CI', read(join(ROOT, '..', 'backend', 'package.json')).includes('check:p0-api') && read(join(ROOT, '..', '.github', 'workflows', 'ci.yml')).includes('check:p0-api'));

console.log('\n\x1b[1m18. P1 复用型四组：边缘任务 / MCP / 通知渠道 / 站点安全\x1b[0m');

const p1EdgeRoute = read(join(ROOT, '..', 'backend/src/routes/edge.ts'));
const p1Index = read(join(ROOT, '..', 'backend/src/index.ts'));
const p1McpAdmin = read(join(ROOT, '..', 'backend/src/routes/mcpAdmin.ts'));
const p1McpRoute = read(join(ROOT, '..', 'backend/src/routes/mcp.ts'));
const p1McpRegistry = read(join(ROOT, '..', 'backend/src/mcp/registry.ts'));
const p1McpServer = read(join(ROOT, '..', 'backend/src/mcp/server.ts'));
const p1NotifyRoute = read(join(ROOT, '..', 'backend/src/routes/notify.ts'));
const p1NotifyPrefs = read(join(ROOT, '..', 'backend/src/lib/notifyPrefs.ts'));
const p1MsgNotice = read(join(ROOT, '..', 'backend/src/lib/monitor/msgNotice.ts'));
const p1SiteSec = read(join(ROOT, '..', 'backend/src/lib/cdn/siteSecurity.ts'));
const p1SiteSecRoute = read(join(ROOT, '..', 'backend/src/routes/siteSecurity.ts'));
const p1SitesLib = read(join(ROOT, '..', 'backend/src/lib/cdn/sites.ts'));
const p1EdgeModel = read(join(SRC, 'aurora/edge.ts'));
const p1EdgeView = read(join(SRC, 'aurora/views/EdgeTasks.vue'));
const p1McpModel = read(join(SRC, 'aurora/mcp.ts'));
const p1McpView = read(join(SRC, 'aurora/views/Mcp.vue'));
const p1NotifyModel = read(join(SRC, 'aurora/notify.ts'));
const p1NotifyView = read(join(SRC, 'aurora/views/Notify.vue'));
const p1SitesView = read(join(SRC, 'aurora/views/SiteWorkspace.vue'));
const p1SitesModel = read(join(SRC, 'aurora/sites.ts'));

check('边缘任务映射既有刷新/预热接口，失败也落 cdn_cache_task', p1EdgeRoute.includes("'/api/edge/overview'") && p1EdgeRoute.includes("'/api/edge/submit'") && p1EdgeRoute.includes('/api/cdn/purge') && p1EdgeRoute.includes('/api/cdn/preheat') && p1EdgeRoute.includes('不支持全站刷新') && p1EdgeRoute.includes('duration_ms') && p1Index.includes('edgeRoutes'));
check('边缘页面去掉 32 节点与配额虚构，未运行计划任务不假装成功', !/32 个节点/.test(p1EdgeView) && !p1EdgeView.includes('quotaTotal') && p1EdgeView.includes('同步提交') && p1EdgeModel.includes("lastStatus: 'done' | 'partial' | 'failed' | null") && p1EdgeModel.includes('厂商已受理'));
check('计划任务最近执行结果由调度器与手动执行写回 last_status', read(join(ROOT, '..', 'backend/src/routes/preheat.ts')).includes('last_status') && read(join(ROOT, '..', 'backend/src/lib/cdn/preheatService.ts')).includes('last_status'));
check('MCP 令牌复用 api_key 表并新增 mcp 作用域，创建/吊销都要求登录密码', read(join(ROOT, '..', 'backend/src/lib/apiKeys.ts')).includes("'mcp'") && p1McpAdmin.includes('/api/mcp/client/add') && p1McpAdmin.includes('requireLoginPassword') && p1McpAdmin.includes('hashApiKey(key)') && p1McpAdmin.includes("scopes.push('mcp:*')") && p1McpAdmin.includes('/api/mcp/revoke') && p1McpAdmin.includes('active = 0, revoked_at = NOW()'));
check('MCP 只读模式真实拦截：tools/list 过滤写工具、tools/call 拒绝写动作', p1McpRoute.includes("configGet('mcp_readonly'") && p1McpRegistry.includes('ctx.readonly && action.scope?.write') && p1McpRegistry.includes('if (readonly && action.scope?.write) continue') && p1McpRegistry.includes('describe()') && p1McpServer.includes('describeTools'));
check('MCP 页面向导带密码、真实令牌只显示一次，客户端按 mcp 作用域识别', p1McpView.includes('wPassword') && p1McpView.includes('wIssued') && p1McpView.includes('/mcp/client/add') && p1McpModel.includes('export function scopeAllows') && p1McpView.includes('hasScope(manage.value!, t.scope)'));
check('通知渠道读写既有系统参数，不另建渠道表；掩码回传不覆盖密钥', p1NotifyRoute.includes("configGet(realKey") && p1NotifyRoute.includes('configSet(realKey') && p1NotifyRoute.includes("val === MASK") && p1NotifyRoute.includes("def.switches") && !p1NotifyRoute.includes('notify_channel') && p1NotifyPrefs.includes("host: 'mail_smtp'") && p1NotifyPrefs.includes("url: 'custom_webhook_url'"));
check('事件路由与夜间静默在真实发送前生效，并按渠道记录投递日志', p1MsgNotice.includes('allowedNotifyChannels(eventKey)') && p1MsgNotice.includes('logNotifyChannels(') && (p1MsgNotice.match(/logNotifyChannels\(/g) || []).length >= 3 && p1NotifyPrefs.includes('inQuietWindow') && p1NotifyPrefs.includes('notify_route') && p1NotifyRoute.includes("'/api/notify/deliveries/:id/resend'"));
check('通知页面去掉虚构聚合窗口与熔断文案，渠道参数对齐真实字段', !/聚合窗口|全局上限|已熔断/.test(p1NotifyView) && p1NotifyModel.includes("'wechat'") && p1NotifyModel.includes("'qqbot'") && p1NotifyView.includes("key: 'appToken'") && p1NotifyView.includes('retryAttempts'));
check('站点安全能力表明确不支持并返回 400，不写无效本地状态', p1SiteSec.includes('siteSecurityCapability') && p1SiteSecRoute.includes('仅支持账号级安全配置') && p1SiteSecRoute.includes("reply.code(400)") && p1SitesLib.includes('security: {') && p1SitesLib.includes('supported: secCap.supported'));
check('站点安全页按能力表展示原因并禁用开关，不再伪造拦截数字', p1SitesView.includes("supported") && p1SitesView.includes('该厂商仅支持账号级安全配置') && p1SitesView.includes('!sec?.supported') && p1SitesModel.includes('supported: boolean') && p1SitesView.includes(':disabled="!isAdmin || !canProtect || !!wafBusy"'));
check('mock 对齐真实通知渠道、MCP 作用域与站点安全拒绝', mockSrc.includes("key: 'qqbot'") && mockSrc.includes("'dns:read'") && mockSrc.includes('该厂商仅支持账号级安全配置') && mockSrc.includes('wPassword') === false && mockSrc.includes('if (!body.password) return json({}, -1'));
check('缺口清单删除 P1 四组（剩 8 组 / 43 调用点），P1 自检进 CI', !unbackedSrc.includes("'/api/notify'") && !unbackedSrc.includes("'/api/edge'") && !unbackedSrc.includes("'/api/mcp'") && !unbackedSrc.includes("'/api/cdn/sites/security'") && read(join(ROOT, '..', 'backend', 'package.json')).includes('check:p1-api') && read(join(ROOT, '..', '.github', 'workflows', 'ci.yml')).includes('check:p1-api'));


console.log('\n\x1b[1m19. P2 新表新流程三组：失败重试 / 事故复盘 / 值班交接\x1b[0m');

const p2RetryRoute = read(join(ROOT, '..', 'backend/src/routes/retries.ts'));
const p2RetryEngine = read(join(ROOT, '..', 'backend/src/lib/retry/engine.ts'));
const p2RetryClassify = read(join(ROOT, '..', 'backend/src/lib/retry/classify.ts'));
const p2IncidentRoute = read(join(ROOT, '..', 'backend/src/routes/incidents.ts'));
const p2OncallRoute = read(join(ROOT, '..', 'backend/src/routes/oncall.ts'));
const p2OncallNotify = read(join(ROOT, '..', 'backend/src/lib/oncall/notify.ts'));
const p2Migrate = read(join(ROOT, '..', 'backend/src/migrate.ts'));
const p2Schema = read(join(ROOT, '..', 'backend/src/sql/schema-init.sql'));
const p2Index = read(join(ROOT, '..', 'backend/src/index.ts'));
const p2RetryView = read(join(SRC, 'aurora/views/Retries.vue'));
const p2IncidentView = read(join(SRC, 'aurora/views/Incidents.vue'));
const p2OncallView = read(join(SRC, 'aurora/views/OnCall.vue'));
const p2IncidentModel = read(join(SRC, 'aurora/incidents.ts'));

check('重试接口：策略 CRUD / 队列立即重试与放弃 / 概览，权限与审计齐全', ['/api/retries/overview', '/api/retries/save', '/api/retries/toggle', '/api/retries/delete', '/api/retries/queue'].every((p) => p2RetryRoute.includes(p)) && p2RetryRoute.includes('只有管理员可以修改重试策略') && p2RetryRoute.includes("action !== 'now' && action !== 'drop'") && p2RetryRoute.includes('audit(req'));
check('重试引擎复用 async_job 执行，不为重试另造队列；失败分类与前端同一套规则', p2RetryEngine.includes("buildRetryWorker") && p2RetryEngine.includes('createJob(uid, String(task.task_type)') && p2RetryEngine.includes("table('retry_task')") && p2RetryEngine.includes('supportedJobType') && p2RetryEngine.includes('runRetryTick') && p2RetryClassify.includes("cls: 'rate-limit'") && p2RetryClassify.includes("cls: 'not-ready'"));
check('重试只对可执行类型入队：策略停用/未命中如实记 unmatched/no_retry，不假装在跑', p2RetryEngine.includes("status = 'unmatched'") && p2RetryEngine.includes("'no_retry'") && p2RetryEngine.includes('WHERE id = ? AND status = \'waiting\'') && p2RetryEngine.includes('attempt = attempt') === false && p2RetryEngine.includes('runJobInBackground(jobId, wrapped)'));
check('重试页面权限受 canManage 控制，案例文案不再写死虚构数字', p2RetryView.includes('const canManage = ref(false)') && p2RetryView.includes('v-if="canManage"') && !p2RetryView.includes('5 次失败、2 次重试') && p2RetryView.includes("c.result === 'saved' ? '救回'") && p2RetryView.includes("'/retries/queue'") && p2RetryView.includes("'/retries/save'"));
check('事故接口：记录事故校验真实告警、状态机顺序推进、复盘与改进项落库', p2IncidentRoute.includes("'/api/incidents/overview'") && p2IncidentRoute.includes("'/api/incidents/create'") && p2IncidentRoute.includes("'/api/incidents/state'") && p2IncidentRoute.includes("'/api/incidents/review'") && p2IncidentRoute.includes("'/api/incidents/action'") && p2IncidentRoute.includes('findAlert(req.user, id)') && p2IncidentRoute.includes('NEXT_STATE') && p2IncidentRoute.includes('只能按进行中 → 已缓解 → 复盘中 → 已关闭 推进') && p2IncidentRoute.includes('audit(req'));
check('事故时间线只拼真实事件：人工/状态事件 + 关联告警 ack/关闭 + 失败的作业与部署', p2IncidentRoute.includes("table('incident_event')") && p2IncidentRoute.includes("table('alert_state')") && p2IncidentRoute.includes("table('async_job')") && p2IncidentRoute.includes("table('cert_deploy')") && p2IncidentRoute.includes('认领告警：') && p2IncidentRoute.includes('不受') === false);
check('事故页面去掉虚构曲线/影响人数与 5 Why，补齐新建事故与新增改进项', !p2IncidentView.includes('峰值 {{ peak }}%') && !p2IncidentView.includes('影响的这个时间段') && p2IncidentView.includes('涉及对象') && p2IncidentView.includes("'/incidents/create'") && p2IncidentView.includes('addAction') && p2IncidentView.includes('新增改进项') && p2IncidentView.includes('cur.canManage') && p2IncidentModel.includes('没有 5 Why 数据源就不把它算进分母'));
check('值班接口：排班落库、换班跟到接手人、催办/升级写通知日志、静默到期自动失效', p2OncallRoute.includes("'/api/oncall/overview'") && p2OncallRoute.includes("'/api/oncall/shift'") && p2OncallRoute.includes("'/api/oncall/swap'") && p2OncallRoute.includes("'/api/oncall/nag'") && p2OncallRoute.includes("'/api/oncall/escalate'") && p2OncallRoute.includes("'/api/oncall/silence'") && p2OncallRoute.includes("'/api/oncall/silence/extend'") && p2OncallRoute.includes('cover_for = ?') && p2OncallRoute.includes('WHERE until_at > ?') && p2OncallRoute.includes('logNotifyChannel'));
check('新告警按值班表找一线并写 notification_log，静默/无排班不写已通知', p2OncallNotify.includes('scanOncallAlerts') && p2OncallNotify.includes("table('oncall_shift')") && p2OncallNotify.includes("table('oncall_silence')") && p2OncallNotify.includes("table('oncall_alert_notify')") && p2OncallNotify.includes("logNotifyChannel('oncall', 'oncall.alert'") && p2OncallNotify.includes('silenced += 1'));
check('值班页面去掉电话/消息假动作与写死的人名，排班可点格子编辑、历史来自审计', !p2OncallView.includes('phone') && !p2OncallView.includes("'张予'") && !p2OncallView.includes('已通过${how}呼叫') && !p2OncallView.includes('等对方确认') && p2OncallView.includes("'/oncall/shift'") && p2OncallView.includes('saveShift') && p2OncallView.includes('最近值班动作') && p2OncallView.includes('members') && p2OncallView.includes('canManage'));
check('新表 retry_policy/retry_task/incident/incident_action/incident_event/oncall_* 有建表与幂等迁移', p2Migrate.includes('ensureP2Tables') && p2Migrate.includes("table('retry_task')") && p2Migrate.includes("table('incident_action')") && p2Migrate.includes("table('oncall_shift')") && p2Migrate.includes("table('oncall_alert_notify')") && p2Schema.includes('dnsmgr_retry_policy') && p2Schema.includes('dnsmgr_incident_event') && p2Schema.includes('dnsmgr_oncall_shift') && p2ScheduleOk());
function p2ScheduleOk() {
  return p2Index.includes('startRetryScheduler') && p2Index.includes('startOncallScheduler') && p2Index.includes('retryRoutes') && p2Index.includes('incidentRoutes') && p2Index.includes('oncallRoutes');
}
check('P2 自检已注册并接入 CI', read(join(ROOT, '..', 'backend', 'package.json')).includes('check:p2-api') && read(join(ROOT, '..', '.github', 'workflows', 'ci.yml')).includes('check:p2-api'));
check('mock 对齐 P2：列表带 canManage、支持新建事故/改进项/排班', mockSrc.includes('canManage: true') && mockSrc.includes("'/api/incidents/create'") && mockSrc.includes("'/api/oncall/shift'") && mockSrc.includes('新增行动项') && mockSrc.includes('history: OC_HISTORY.map'));
check('缺口清单删除 P2 三组（剩 5 组 / 26 调用点）', !unbackedSrc.includes("'/api/retries'") && !unbackedSrc.includes("'/api/incidents'") && !unbackedSrc.includes("'/api/oncall'"));


console.log('\n\x1b[1m20. P3：站点策略 / 变更审批 / 单点登录 / 目录同步（依赖编排按方案 A 收起）\x1b[0m');

const p3SiteRoute = read(join(ROOT, '..', 'backend/src/routes/siteRules.ts'));
const p3SiteApply = read(join(ROOT, '..', 'backend/src/lib/siteRules/apply.ts'));
const p3ApprRoute = read(join(ROOT, '..', 'backend/src/routes/approvals.ts'));
const p3SsoRoute = read(join(ROOT, '..', 'backend/src/routes/sso.ts'));
const p3SsoLib = read(join(ROOT, '..', 'backend/src/lib/sso/oidc.ts'));
const p3AuthRoute = read(join(ROOT, '..', 'backend/src/routes/auth.ts'));
const p3DirRoute = read(join(ROOT, '..', 'backend/src/routes/directory.ts'));
const p3DirLib = read(join(ROOT, '..', 'backend/src/lib/directory/scim.ts'));
const p3Migrate = read(join(ROOT, '..', 'backend/src/migrate.ts'));
const p3Schema = read(join(ROOT, '..', 'backend/src/sql/schema-init.sql'));
const p3Index = read(join(ROOT, '..', 'backend/src/index.ts'));
const p3Catalog = read(join(ROOT, '..', 'backend/src/lib/audit/catalog.ts'));
const p3Hooks = read(join(ROOT, '..', 'backend/src/lib/audit/hooks.ts'));
const p3SiteView = read(join(SRC, 'aurora/views/SiteRules.vue'));
const p3ApprView = read(join(SRC, 'aurora/views/Approvals.vue'));
const p3SsoView = read(join(SRC, 'aurora/views/Sso.vue'));
const p3SsoModel = read(join(SRC, 'aurora/sso.ts'));
const p3LoginView = read(join(SRC, 'views/Login.vue'));
const p3DirView = read(join(SRC, 'aurora/views/Directory.vue'));
const p3DirModel = read(join(SRC, 'aurora/directory.ts'));
const p3Nav = read(join(SRC, 'aurora/nav.ts'));
const p3Router = read(join(SRC, 'router.ts'));
const p3Tasks = read(join(SRC, 'aurora/views/Tasks.vue'));
const p3ChainsView = read(join(SRC, 'aurora/views/Chains.vue'));
const p3Unbacked = read(join(SRC, 'aurora/unbacked.ts'));

check('站点策略接口：概览 / 保存 / 启停 / 删除 / 重下发，仅管理员且写审计', ['/api/site-rules/overview', '/api/site-rules/save', '/api/site-rules/toggle', '/api/site-rules/delete', '/api/site-rules/apply'].every((p) => p3SiteRoute.includes(p)) && p3SiteRoute.includes('只有管理员可以修改站点策略') && p3SiteRoute.includes('首期只支持') && p3SiteRoute.includes('audit(req'));
check('站点策略下发复用站点工作台通道：setHttps / setCacheRules，逐站点写 site_rule_apply，缓存按路径合并', p3SiteApply.includes('provider.setHttps') && p3SiteApply.includes('provider.setCacheRules') && p3SiteApply.includes("table('site_rule_apply')") && p3SiteApply.includes("table('cdn_cache_rule')") && p3SiteApply.includes('setSiteRuleApplier') && p3SiteApply.includes("'na', '', '{}'") && p3SiteApply.includes('siteSupportsRules'));
check('站点策略页只允许两类动作，提示走真实返回，去掉虚构的「全部重试」', p3SiteView.includes('SUPPORTED_ACTION_META') && p3SiteView.includes('当前仅支持强制 HTTPS 与缓存时长') && p3SiteView.includes('res?.msg') && !p3SiteView.includes("actText: '全部重试'") && (p3SiteView.includes('已下发 ${synced} 个站点') && p3SiteView.includes("toast(res?.msg || '没有需要重新下发的站点'")));
check('变更审批接口：规则种子 / 提交 / 决策 / 执行 / 撤回 / 复核 / 规则开关，四眼原则与未命中不进入审批', ['/api/approvals/overview', '/api/approvals/submit', '/api/approvals/decision', '/api/approvals/execute', '/api/approvals/withdraw', '/api/approvals/review', '/api/approvals/rule'].every((p) => p3ApprRoute.includes(p)) && p3ApprRoute.includes('不能批自己发起的变更') && p3ApprRoute.includes('未命中规则不进入审批') && p3ApprRoute.includes('requireLoginPassword(Number(req.user.uid), req.body?.password') && p3ApprRoute.includes("url: '/api/domains/batch-del'") && p3ApprRoute.includes('audit(req'));
check('审批执行只调现有执行器：重输密码后以执行人身份签发短令牌调原接口，未接入类型明确拒绝', p3ApprRoute.includes("if (key !== 'domain.delete')") && p3ApprRoute.includes('暂未接入自动执行器') && p3ApprRoute.includes("type: 'session'") && p3ApprRoute.includes("expiresIn: '60s'") && p3ApprRoute.includes('app.inject('));
check('审批页执行弹窗要求登录密码、提交支持执行参数 JSON', p3ApprView.includes("modal === 'execute'") && p3ApprView.includes('execPwd') && p3ApprView.includes('/approvals/execute') && p3ApprView.includes('password: execPwd.value') && p3ApprView.includes('draft.payload') && p3ApprView.includes('登录密码（执行前二次确认）'));
check('单点登录只做 OIDC 授权码 + PKCE：发现文档、state/nonce、S256、id_token 验签、一次性 ticket', p3SsoRoute.includes('/api/sso/overview') && p3SsoRoute.includes('/api/sso/save') && p3SsoRoute.includes('/api/sso/test') && p3SsoRoute.includes('/api/auth/sso/start') && p3SsoRoute.includes('/api/auth/sso/callback') && p3SsoRoute.includes('/api/auth/sso/exchange') && p3SsoRoute.includes('code_challenge_method') && p3SsoRoute.includes("'S256'") && p3SsoLib.includes('verifyIdToken') && p3SsoLib.includes('nonce') && p3SsoRoute.includes('首期只支持 OIDC') && p3SsoRoute.includes('ticket_hash'));
check('SSO 密钥只写不读：加密落库、概览不回显；state / ticket 只存哈希', p3SsoRoute.includes('encryptText(inputSecret)') && p3SsoRoute.includes('clientSecret: \'\'') === false && p3SsoLib.includes('clientSecret: \'\'') && p3SsoRoute.includes('sha256(state)') && p3SsoRoute.includes('sha256(ticket)') && p3SsoRoute.includes("WHERE id = ? AND used = 0"));
check('强制 SSO 下普通账号密码登录被拒，本地超级管理员保留应急入口', p3AuthRoute.includes('pol.forceSso && Number(user.is_super || 0) !== 1') && p3AuthRoute.includes('已启用强制单点登录'));
check('SSO 页面：SAML / LDAP 置灰并标二期，登录页接入 SSO 入口与 ticket 交换', p3SsoModel.includes('disabled: true') && p3SsoView.includes(':disabled="p.disabled"') && p3LoginView.includes('/auth/sso/status') && p3LoginView.includes('sso_ticket') && p3LoginView.includes('/auth/sso/exchange') && p3LoginView.includes('本地超级管理员应急登录'));
check('目录同步：SCIM 只读拉取、overview 只算差异、apply 才写用户表并记录 run', p3DirRoute.includes('/api/directory/overview') && p3DirRoute.includes('/api/directory/apply') && p3DirRoute.includes('/api/directory/source') && p3DirLib.includes("fetchAll('Users')") && p3DirLib.includes("fetchAll('Groups')") && p3DirLib.includes('startIndex=') && p3DirRoute.includes("table('directory_run')") && p3DirRoute.includes('audit(req'));
check('目录同步保护：本地超管与 SSO 绑定账号不被停用，停用递增值让会话立即失效', p3DirLib.includes('本地超级管理员账号不会被目录同步停用') && p3DirLib.includes('已绑定单点登录的账号不会被目录同步停用') && p3DirRoute.includes('status = 0, token_version = token_version + 1') && p3DirRoute.includes('invalidateAuthUser'));
check('目录同步页：配置弹窗保存 SCIM 源、真实拉取提示、应用结果展示跳过原因', p3DirView.includes('openCfg') && p3DirView.includes('saveCfg') && p3DirView.includes("'/directory/source'") && p3DirView.includes('SCIM 2.0（只读同步）') && p3DirView.includes('skippedList') && !p3DirView.includes('已从 3 个源重新拉取') && p3DirModel.includes("scim: { label: 'SCIM'"));
check('依赖编排按方案 A 收起：导航移除、路由跳到任务中心、缺口说明保留、任务页不再调用', !p3Nav.includes("'/v2/chains'") && p3Router.includes("path: 'chains'") && p3ChainsView.includes("router.replace('/v2/tasks')") && p3Unbacked.includes("prefix: '/api/chains'") && p3Unbacked.includes('已决定砍掉') && !p3Tasks.includes('/chains/overview'));
check('P3 新表 11 张有迁移与 schema：site_rule / approval_request / sso_provider / user_identity / directory_source 等', p3Migrate.includes('ensureP3Tables') && p3Migrate.includes("table('site_rule')") && p3Migrate.includes("table('approval_request')") && p3Migrate.includes("table('sso_provider')") && p3Migrate.includes("table('user_identity')") && p3Migrate.includes("table('directory_source')") && p3Schema.includes('dnsmgr_site_rule_apply') && p3Schema.includes('dnsmgr_approval_rule') && p3Schema.includes('dnsmgr_sso_ticket') && p3Schema.includes('dnsmgr_directory_run'));
check('P3 路由注册、审计目录与匿名写白名单（SSO 交换）齐全', p3Index.includes('siteRuleRoutes') && p3Index.includes('approvalRoutes') && p3Index.includes('ssoRoutes') && p3Index.includes('directoryRoutes') && p3Catalog.includes("'POST /api/site-rules/save'") && p3Catalog.includes("'POST /api/approvals/execute'") && p3Catalog.includes("'POST /api/directory/apply'") && p3Catalog.includes("'POST /api/auth/sso/exchange'") && p3Hooks.includes("'/api/auth/sso/exchange'"));
check('P3 自检已注册并接入 CI', read(join(ROOT, '..', 'backend', 'package.json')).includes('check:p3-api') && read(join(ROOT, '..', '.github', 'workflows', 'ci.yml')).includes('check:p3-api'));
check('mock 对齐 P3：目录源配置 / SSO 公开状态 / 审批执行要密码', mockSrc.includes("if (path === '/api/auth/sso/status')") && mockSrc.includes("if (path === '/api/directory/source')") && mockSrc.includes('DIR_SOURCE') && mockSrc.includes("if (!body.password) return json({}, -1, '请输入登录密码"));
check('缺口清单只剩依赖编排 1 组，其余四组前缀已删除', !p3Unbacked.includes("'/api/site-rules'") && !p3Unbacked.includes("'/api/approvals'") && !p3Unbacked.includes("'/api/sso'") && !p3Unbacked.includes("'/api/directory'") && p3Unbacked.includes("'/api/chains'"));

console.log('\n\x1b[1m21. UI 细节打磨基线（阶段 0）\x1b[0m');

const polishScript = read(join(ROOT, 'scripts/check-polish.mjs'));
const polishShots = read(join(ROOT, 'scripts/capture-polish-baseline.mjs'));
const fePackage = JSON.parse(read(join(ROOT, 'package.json')));
check('打磨检查与截图脚本已注册：check:polish / polish:shots', fePackage.scripts['check:polish'] === 'node scripts/check-polish.mjs' && fePackage.scripts['polish:shots'] === 'node scripts/capture-polish-baseline.mjs');
const p0TermsSrc = read(join(SRC, 'aurora/terms.ts'));
check('禁用词口径覆盖 记录 / 到期 / 提醒 / 账户 / 线路 / 权重 / 解析 / 管理，并统一来自 terms.ts', ['记录', '到期', '提醒', '账户', '线路', '权重', '解析', '管理'].every((w) => p0TermsSrc.includes(`'${w}'`)) && polishScript.includes('BANNED_TERMS') && polishScript.includes("terms.ts") && polishScript.includes("parseStringArray('BANNED_TERMS')"));
check('历史骨架 class 基线收口（阶段 12 后仅保留统一底座 sk-b），新骨架 class 会被报为未登记', polishScript.includes('LEGACY_SKELETON_CLASSES') && polishScript.includes("'sk-b'") && polishScript.includes('unknownSkeletons') && !polishScript.includes("'db-sk-brief'") && !polishScript.includes("'ib-sk'") && !polishScript.includes("'tab-skel'") && ['te-skel', 'te-skel-row', 'au-skeleton', 'sk-row', 'heat-skeleton', 'sk-table', 'ch-skel', 'ch-sk', 'ch-sk-b', 'us-skeleton', 'sk-a', 'ud-recent-skeleton', 'jb-sk', 'sr-skel', 'sr-sk', 'site-skel', 'eg-skel', 'ch-skeleton', 'codes-skeleton', 'list-skeleton', 'av-skeleton', 'op-skel', 'pb-skel', 'runs-skeleton', 'cal-skeleton', 'sk-cell', 'sc-skel', 'tk-skel', 'al-skel', 'in-skel', 'ap-sk', 'ap-sk-b', 'mc-skel'].every((c) => !polishScript.includes(`'${c}'`)));
check('check:polish 默认即强制门禁（--report 仅输出清单）：文案 / 骨架 / 异步按钮 / 按压覆盖任一不为 0 退出 1', polishScript.includes("const strict = argv.includes('--strict') || !argv.includes('--report')") && polishScript.includes('if (strict)') && polishScript.includes('asyncNoBusy > 0') && polishScript.includes('nonButtonClicks > 0') && polishScript.includes('unknownSkeletons.length') && fePackage.scripts['check:polish'] === 'node scripts/check-polish.mjs');
check('截图基线脚本覆盖四组合命名与加载中/加载完成两态', ['1440-dark', '1440-light', '390-dark', '390-light'].every((c) => polishShots.includes(`'${c}'`)) && polishShots.includes('-loading.jpg') && polishShots.includes('-ready.jpg') && polishShots.includes('/api/auth/login'));

console.log('\n\x1b[1m22. UI 动效与交互反馈底座（阶段 1）\x1b[0m');

const auroraCss = read(join(SRC, 'aurora/aurora.css'));
check('按压与加载变量：--press-scale / --press-dur / --press-ease / --spin-size / --focus-ring / --load-ease', ['--press-scale', '--press-dur', '--press-ease', '--spin-size', '--spin-width', '--spin-dur', '--focus-ring', '--load-ease'].every((v) => auroraCss.includes(v)));
check('全局按压规则覆盖 button / role=button / .btn / .icon-btn / .tab / .chip / .switch 与卡片行，使用统一缩放并排除 disabled/busy', auroraCss.includes(":is(button, [role='button'], .btn, .icon-btn, .tab, .chip, .switch") && auroraCss.includes('transform: scale(var(--press-scale))') && auroraCss.includes(":not(:disabled):not([aria-disabled='true']):not(.is-busy):active"));
check('busy 转圈：.is-busy 与控件 aria-busy 居中伪元素、a-spin 动画、内容隐身且保留尺寸', auroraCss.includes('@keyframes a-spin') && auroraCss.includes('.is-busy') && auroraCss.includes("aria-busy='true'") && auroraCss.includes('border-top-color: var(--busy-ink)') && auroraCss.includes('color: transparent !important'));
check('加载底座：顶部进度条 a-top-progress / 块级渐显 a-fade-up / 骨架沿用全局 .sk-b + shimmer', auroraCss.includes('@keyframes a-progress') && auroraCss.includes('.a-top-progress') && auroraCss.includes('@keyframes a-fade-up') && auroraCss.includes('.a-fade-up') && auroraCss.includes('animation: shimmer 1.45s linear infinite'));
check('焦点环统一走 --focus-ring', auroraCss.includes('outline:var(--focus-ring)'));
check('reduced-motion 与 data-motion=reduce 关闭按压缩放与 busy 循环动画', auroraCss.includes("html[data-motion='reduce']") && auroraCss.includes('transform: none !important') && auroraCss.includes('@media (prefers-reduced-motion: reduce)') && auroraCss.includes('animation: none !important'));
check('旧 .btn:active 改为统一缩放变量（不再只位移 1px）', auroraCss.includes('.btn:active{transform:scale(var(--press-scale))}') && !auroraCss.includes('.btn:active{transform:translateY(1px)}'));

console.log('\n\x1b[1m23. 共享组件与全站基础件（阶段 2）\x1b[0m');

const p2AButton = read(join(SRC, 'aurora/components/AButton.vue'));
const p2AppSpinner = read(join(SRC, 'aurora/components/AppSpinner.vue'));
const p2TopProgress = read(join(SRC, 'aurora/components/TopProgress.vue'));
const p2AsyncBlock = read(join(SRC, 'aurora/components/AsyncBlock.vue'));
const p2AppModal = read(join(SRC, 'aurora/components/AppModal.vue'));
const p2DrawerSrc = read(join(SRC, 'aurora/components/AuroraDrawer.vue'));
const p2ConfirmSrc = read(join(SRC, 'aurora/components/ConfirmDialog.vue'));
const p2MenuSrc = read(join(SRC, 'aurora/components/AuroraMenu.vue'));
const p2ToastSrc = read(join(SRC, 'aurora/components/ToastHost.vue'));
const p2SchemaSrc = read(join(SRC, 'aurora/components/SchemaForm.vue'));
const p2ShellSrc = read(join(SRC, 'aurora/AuroraShell.vue'));
const p2TaskModal = read(join(SRC, 'aurora/components/TaskEditModal.vue'));
const p2CertModal = read(join(SRC, 'aurora/components/CertFilesModal.vue'));
const p2BulkModal = read(join(SRC, 'aurora/components/BulkScheduleModal.vue'));
const p2RetriesView = read(join(SRC, 'aurora/views/Retries.vue'));
const p2DeployView = read(join(SRC, 'aurora/views/Deploy.vue'));
const p2ProvidersView = read(join(SRC, 'aurora/views/Providers.vue'));
const p2PreferView = read(join(SRC, 'aurora/views/PreferIp.vue'));

check('四个基础件已建立：AButton / AppSpinner / TopProgress / AsyncBlock', [p2AButton, p2AppSpinner, p2TopProgress, p2AsyncBlock].every((x) => x.includes('<template>') && x.includes('<script setup')));
check('AButton：variant / size / loading / disabled，loading 走 .is-busy + aria-busy，禁用期间不派发 click', ['variant?:', 'size?:', 'loading?: boolean', 'disabled?: boolean', "'is-busy': loading", "aria-busy", "emit('click', event)"].every((k) => p2AButton.includes(k)) && p2AButton.includes(':disabled="disabled || loading"'));
check('AppSpinner：未定义本地 keyframes，复用全局 a-spin；role=status + aria-label + reduced-motion 降级', p2AppSpinner.includes('animation: a-spin var(--spin-dur, 0.72s) linear infinite') && p2AppSpinner.includes('role="status"') && p2AppSpinner.includes(':aria-label="ariaLabel"') && p2AppSpinner.includes('prefers-reduced-motion: reduce') && !p2AppSpinner.includes('@keyframes'));
check('TopProgress：默认 160ms 迟滞显示、.on 切换、progressbar 语义；壳层在路由切换时驱动', p2TopProgress.includes('delay?: number') && p2TopProgress.includes('160') && p2TopProgress.includes(':class="{ on: shown }"') && p2TopProgress.includes('role="progressbar"') && p2ShellSrc.includes('TopProgress') && p2ShellSrc.includes('routeLoading') && p2ShellSrc.includes('router.beforeEach') && p2ShellSrc.includes('router.afterEach'));
check('AsyncBlock：首屏 #skeleton 镜像 / 已有数据刷新保留旧内容 + 右上角刷新标记 / 无镜像退回 AppSpinner；dev 未传镜像告警', p2AsyncBlock.includes('name="skeleton"') && p2AsyncBlock.includes('firstLoad') && p2AsyncBlock.includes('hasData') && p2AsyncBlock.includes('a-async-refreshing') && p2AsyncBlock.includes('<AppSpinner') && p2AsyncBlock.includes('[AsyncBlock]'));
check('AppModal：busy 时 footer 标记 is-submitting、aria-busy，弹窗内主按钮/危险按钮自动转圈', p2AppModal.includes("'is-submitting': busy") && p2AppModal.includes(':aria-busy="busy') && auroraCss.includes(':is(.modal-foot, .drawer-foot).is-submitting > :is(.btn-primary, .btn-danger)'));
check('AuroraDrawer：新增 busy / loading / hasData，busy 锁关闭与 Esc，内容接 AsyncBlock，底栏提交转圈', p2DrawerSrc.includes("if (props.busy) return") && p2DrawerSrc.includes(':disabled="busy"') && p2DrawerSrc.includes('<AsyncBlock') && p2DrawerSrc.includes("'is-submitting': busy") && p2DrawerSrc.includes('loading?: boolean') && p2DrawerSrc.includes('hasData?: boolean'));
check('ConfirmDialog：点击确认立即禁用 + 转圈（AButton loading），保留至少 420ms 反馈，失败由调用方保留弹窗', p2ConfirmSrc.includes("import AButton from './AButton.vue'") && p2ConfirmSrc.includes('flashBusy') && p2ConfirmSrc.includes(':loading="pending"') && p2ConfirmSrc.includes("emit('confirm')") && p2ConfirmSrc.includes('420') && p2ConfirmSrc.includes("if (pending.value) return"));
check('共享业务弹窗底栏迁到 AButton：TaskEditModal / CertFilesModal / BulkScheduleModal', [p2TaskModal, p2CertModal, p2BulkModal].every((x) => x.includes("import AButton from './AButton.vue'") && x.includes('<AButton') && x.includes('variant="primary"')) && p2TaskModal.includes(':loading="saving"') && p2CertModal.includes(':loading="busy"') && p2BulkModal.includes(':loading="busy"'));
check('AuroraMenu / ToastHost / SchemaForm：按钮过渡与焦点环走统一 token，错误提示带 a-fade-up', p2MenuSrc.includes('outline: var(--focus-ring') && p2MenuSrc.includes('--press-dur') && p2ToastSrc.includes('transform: scale(var(--press-scale, 0.97))') && p2ToastSrc.includes('--press-dur') && p2SchemaSrc.includes('a-fade-up var(--dur-2, 220ms)') && p2SchemaSrc.includes('--press-dur'));
check('有提交动作的抽屉补齐 :busy（Retries / Deploy / Providers / PreferIp）', /<AuroraDrawer[^]*?:busy="saving"/.test(p2RetriesView) && /<AuroraDrawer[^]*?:busy="saving"/.test(p2DeployView) && /<AuroraDrawer[^]*?:busy="saving"/.test(p2ProvidersView) && /<AuroraDrawer[^]*?:busy="busy"/.test(p2PreferView));
check('AButton 新增大号尺寸 .btn-lg 并沿用全局按压/焦点反馈', auroraCss.includes('.btn-lg{height:42px;padding:0 18px;font-size:14px;border-radius:12px}'));

console.log('\n\x1b[1m24. 术语表与全站文案（阶段 3）\x1b[0m');

const p3dTermsSrc = read(join(SRC, 'aurora/terms.ts'));
const p3dTermsDoc = read(join(ROOT, '..', 'docs/aurora-terms.md'));
const p3dDomains = read(join(SRC, 'aurora/views/Domains.vue'));
const p3dDomainWs = read(join(SRC, 'aurora/views/DomainWorkspace.vue'));
const p3dCerts = read(join(SRC, 'aurora/views/Certificates.vue'));
const p3dDeployAcc = read(join(SRC, 'aurora/views/DeployAccounts.vue'));
const p3dGraph = read(join(SRC, 'aurora/views/Graph.vue'));
const p3dOncall = read(join(SRC, 'aurora/views/OnCall.vue'));
const p3dOverview = read(join(SRC, 'aurora/views/Overview.vue'));
const p3dPrefer = read(join(SRC, 'aurora/views/PreferIp.vue'));
const p3dImport = read(join(SRC, 'aurora/views/RecordImport.vue'));
const p3dSchedules = read(join(SRC, 'aurora/views/Schedules.vue'));
const p3dSites = read(join(SRC, 'aurora/views/Sites.vue'));
const p3dIncidentModel = read(join(SRC, 'aurora/incidents.ts'));
const p3dAlertsModel = read(join(SRC, 'aurora/alerts.ts'));
const p3dApprovalsModel = read(join(SRC, 'aurora/approvals.ts'));
const p3dAuditModel = read(join(SRC, 'aurora/audit.ts'));
const p3dRunsModel = read(join(SRC, 'aurora/runs.ts'));
const p3dCredentialsView = read(join(SRC, 'aurora/views/Credentials.vue'));
const p3dRevokeView = read(join(SRC, 'aurora/views/Revoke.vue'));
const p3dMcpView = read(join(SRC, 'aurora/views/Mcp.vue'));
const p3dSchedulesModel = read(join(SRC, 'aurora/schedules.ts'));
const p3dRecordCopy = read(join(SRC, 'aurora/views/RecordCopy.vue'));

check('术语常量 terms.ts：导出 BANNED_TERMS / TERM_REPLACEMENTS / ALLOWED_PHRASES 三组', p3dTermsSrc.includes('export const BANNED_TERMS') && p3dTermsSrc.includes('export const TERM_REPLACEMENTS') && p3dTermsSrc.includes('export const ALLOWED_PHRASES') && ['解析记录', '到期时间', '到期提醒', '解析线路', '解析权重', '查看解析', '管理域名', '管理站点'].every((x) => p3dTermsSrc.includes(x)));
check('check:polish 的禁用词与允许短语统一从 terms.ts 解析（不硬编码），并新增表头 / 移动端标签一致性检查', polishScript.includes("join(aurora, 'terms.ts')") && polishScript.includes("parseStringArray('BANNED_TERMS')") && polishScript.includes("parseStringArray('ALLOWED_PHRASES')") && !polishScript.includes("const BANNED_TERMS = ['记录'") && polishScript.includes('labelMismatches') && polishScript.includes('data-l="([^"]+)"') && polishScript.includes('桌面表头 / 移动端标签不一致'));
check('术语表文档 docs/aurora-terms.md 记录禁用词、动作命名、逐页落地与检查命令', p3dTermsDoc.includes('禁用词与完整写法') && p3dTermsDoc.includes('查看解析') && p3dTermsDoc.includes('管理域名') && p3dTermsDoc.includes('管理站点') && p3dTermsDoc.includes('阶段 3') && p3dTermsDoc.includes('npm run check:polish') && p3dTermsDoc.includes('terms.ts'));
check('Domains：表头与移动端 data-l 统一为解析记录 / 到期时间 / 到期提醒，按钮改写查看解析 / 管理域名', p3dDomains.includes('<th class="hide-m">解析记录</th>') && p3dDomains.includes('<th>到期时间</th>') && p3dDomains.includes('<th>到期提醒</th>') && p3dDomains.includes('data-l="解析记录"') && p3dDomains.includes('data-l="到期时间"') && p3dDomains.includes('data-l="到期提醒"') && p3dDomains.includes('>查看解析</button>') && p3dDomains.includes('>管理域名</button>') && p3dDomains.includes('到期提醒开启') && !p3dDomains.includes('>解析</button>') && !p3dDomains.includes('>管理</button>'));
check('DomainWorkspace：解析记录表列头 / 表单 / 权重面板 / Tab / CSV 导出统一为解析线路、解析记录值、解析权重', p3dDomainWs.includes('解析线路</th>') && p3dDomainWs.includes('<th>解析记录值</th>') && p3dDomainWs.includes('data-l="解析线路"') && p3dDomainWs.includes('data-l="解析记录值"') && p3dDomainWs.includes('<label>解析线路</label>') && p3dDomainWs.includes('<label>解析权重</label>') && p3dDomainWs.includes('<span>解析记录值</span>') && p3dDomainWs.includes('<label>解析记录值<span class="req">*</span></label>') && p3dDomainWs.includes('<span>解析权重</span>') && p3dDomainWs.includes("label: '解析权重'") && p3dDomainWs.includes('调整解析权重') && p3dDomainWs.includes('保存解析权重') && p3dDomainWs.includes("'解析线路', 'TTL'") && p3dDomainWs.includes("'解析权重', '状态'"));
check('Domains 在完整术语下仍不横向溢出：colgroup 固定列宽 + 操作列压缩 + 账户名 hover 可见', p3dDomains.includes('<colgroup>') && p3dDomains.includes('table-layout: fixed') && p3dDomains.includes('max-width: 104px') && p3dDomains.includes('.dtable td.c-actions .linkbtn') && p3dDomains.includes(':title="d.account_name') && p3dDomains.includes('<col class="hide-m hide-s" style="width: 80px" />'));
check('DomainWorkspace：解析线路按 { 名称: code } 归一并显示名称，表单/筛选/保存使用线路代码', p3dDomainWs.includes('const linesRaw = linesRes?.code === 0 ? linesRes.data : null;') && p3dDomainWs.includes('lineList.value = normalizeLines(linesRaw);') && p3dDomainWs.includes('pickDefaultLine(lineList.value, lineDefault.value)') && p3dDomainWs.includes('formLineOptions') && p3dDomainWs.includes(':options="formLineOptions"') && p3dDomainWs.includes('lineLabelOf(lineList, rline(r))') && p3dDomainWs.includes('lineLabelOf(lineList, form.line)') && p3dDomainWs.includes('const filterLineLabel') && p3dDomainWs.includes('lineLabelOf(lineList.value, filter.line)') && p3dDomainWs.includes('line: form.line,') && !p3dDomainWs.includes('.map((l) => ({ label: l, key: l }))'));
check('动态渲染的短标签同样补全：告警/事故 note→备注、告警目标账户→解析账户、审批/审计/运行/MCP 的 dns→解析记录、凭据来源 DNS 解析 / CDN 加速', p3dIncidentModel.includes("note: { label: '备注'") && p3dAlertsModel.includes("account: { label: '解析账户'") && p3dAlertsModel.includes("note: { label: '备注'") && p3dApprovalsModel.includes("short: '解析记录'") && p3dAuditModel.includes("dns: { label: '解析记录'") && p3dRunsModel.includes("label: '解析记录'") && p3dCredentialsView.includes("dns: 'DNS 解析', cdn: 'CDN 加速'") && p3dRevokeView.includes("dns: 'DNS 解析', cdn: 'CDN 加速'") && p3dMcpView.includes("dns: '解析记录'"));
check('值班页动态告警类型走 kindLabel 映射；调度列表/复制页/优选 IP 的组合文案补全为解析记录 / 解析权重 / 解析线路', p3dOncall.includes('{{ kindLabel(a.kind) }}') && p3dOncall.includes("if (k === '解析') return '解析记录'") && p3dOncall.includes("if (k === '账户') return '解析账户'") && p3dSchedules.includes('解析记录 #{{ p.recordId }}') && p3dRecordCopy.includes('解析权重 {{ v.rec.Weight }}') && p3dPrefer.includes('解析线路模式') && p3dSchedulesModel.includes('解析记录信息（Line / TTL）') && mockSrc.includes("group: '域名与解析'"));
check('其余页面补全：证书到期时间 / 部署账户 / 图谱到期时间 / 总览解析账户 / 偏好解析记录 / 导入解析线路 / 调度解析记录 / 站点 CDN 账户与管理站点', p3dCerts.includes('<th style="width: 186px">到期时间</th>') && p3dCerts.includes('data-l="到期时间"') && p3dCerts.includes('>查看详情</button>') && p3dDeployAcc.includes('<KeyOutline />部署账户</div>') && p3dGraph.includes("label: '到期时间'") && p3dOverview.includes("label: '解析账户'") && p3dPrefer.includes('<span class="op-line-k">解析记录</span>') && p3dImport.includes("label: '解析线路'") && p3dImport.includes('选择解析线路') && p3dSchedules.includes('<span>解析记录</span>') && p3dSites.includes('暂未获取到站点级流量统计') && p3dSites.includes('>管理站点</button>'));
check('值班静默范围按角色给出选项：普通用户默认具体类别，提交值保留后端匹配用的「证书 / 解析 / 解析记录 / 站点 / 任务 / 账户」', p3dOncall.includes("value: '解析', label: '域名解析'") && p3dOncall.includes("value: '账户', label: '解析账户'") && p3dOncall.includes("value: '全部告警', label: '全部告警'") && p3dOncall.includes("silence.target = canManage.value ? '全部告警' : '证书'") && p3dOncall.includes('silenceOptions'));
let p3dPolishOut = '';
let p3dPolishOk = true;
try {
  p3dPolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p3dPolishOk = false;
  p3dPolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('check:polish --strict 实跑通过：0 孤立缩写、0 标签不一致、0 未登记骨架', p3dPolishOk && p3dPolishOut.includes('文案孤立缩写：0 处') && p3dPolishOut.includes('桌面表头 / 移动端标签不一致：0 处') && p3dPolishOut.includes('未登记 0 套'), p3dPolishOk ? '' : p3dPolishOut);

console.log('\n\x1b[1m25. 总览 Overview 与风险待办 Inbox（阶段 4）\x1b[0m');

const p4Overview = read(join(SRC, 'aurora/views/Overview.vue'));
const p4Inbox = read(join(SRC, 'aurora/views/Inbox.vue'));

check('Overview 首屏骨架镜像真实结构：结论条 / 四格（健康度 + 三统计）/ 时间轴 + 侧栏 / 底部两卡，全部用统一 .sk-b', p4Overview.includes('class="db-mirror"') && p4Overview.includes('db-m-brief') && p4Overview.includes('db-m-health') && p4Overview.includes('db-m-stat') && p4Overview.includes('db-m-tl') && p4Overview.includes('db-m-bars') && p4Overview.includes('db-m-events') && p4Overview.includes('db-m-todo') && p4Overview.includes('db-m-quick') && p4Overview.includes('db-m-assets') && p4Overview.includes('db-m-act') && !p4Overview.includes('db-skel') && !p4Overview.includes('db-sk-'));
check('Overview：loading 初始为 true（不再先闪失败态），刷新保留旧数据并提示；顶部进度条 + 刷新按钮转圈', p4Overview.includes('const loading = ref(true)') && p4Overview.includes('let inflight = false') && p4Overview.includes("const keep = '刷新失败，当前显示的是上一次的数据'") && p4Overview.includes('if (p.value) toast(keep') && p4Overview.includes('<TopProgress :active="loading && !!p"') && p4Overview.includes('<AButton :loading="loading" @click="load">') && p4Overview.includes('class="db-toast"') && p4Overview.includes('aria-live="polite"'));
check('Overview 失败态文案与按钮更新：不再声称接口未提供，重试走 AButton loading；未接入卡不再写「还没有表」', !p4Overview.includes('可能后端还没提供') && !p4Overview.includes('/api/dashboard/pulse。其它页面不受影响') && p4Overview.includes('请确认服务状态正常后重试；其他页面不受影响。') && p4Overview.includes('<AButton :loading="loading" @click="load">重试</AButton>') && !p4Overview.includes('还没有表') && p4Overview.includes('事故数据暂未纳入总览') && p4Overview.includes('值班数据暂未纳入总览') && p4Overview.includes('审批数据暂未纳入总览'));
check('Inbox 首屏骨架镜像真实结构：hero 占位 + 左侧分组 / 信号卡（时间块 / 标题 / 说明 / 证据 / 操作）+ 右侧两张说明卡，去除旧 ib-skel / ib-sk', p4Inbox.includes('const MIRROR_CARDS = [3, 2]') && p4Inbox.includes('class="ib-mirror"') && p4Inbox.includes('ib-hero ib-hero-loading') && p4Inbox.includes('ib-m-card') && p4Inbox.includes('ib-m-when') && p4Inbox.includes('ib-m-acts') && p4Inbox.includes('ib-m-panel') && p4Inbox.includes('ib-m-track') && !p4Inbox.includes('ib-skel') && !p4Inbox.includes('class="ib-sk"') && p4Inbox.includes('class="sk-b'));
check('Inbox：首次加载不闪「全部处理完了」，已加载后刷新保留旧列表 + 进度条；首次失败给可重试错误态', p4Inbox.includes('const loaded = ref(false)') && p4Inbox.includes('const loadError = ref') && p4Inbox.includes('v-if="loading && !loaded"') && p4Inbox.includes('<TopProgress :active="loading && loaded"') && p4Inbox.includes('<AButton :loading="loading" @click="load">') && p4Inbox.includes('class="card ib-empty ib-error"') && p4Inbox.includes('扫描失败，请检查服务状态后重试') && p4Inbox.includes('扫描失败，显示的是上一次的结果'));
check('Inbox 动作按钮：稍后 / 忽略 / 恢复走 runAction，行内 is-busy 转圈 + 防连点 + 结果提示，失败不改状态', p4Inbox.includes("const acting = ref<{ id: string; act: 'snooze' | 'ignore' | 'restore'") && p4Inbox.includes('function isActing(') && p4Inbox.includes('async function runAction(') && p4Inbox.includes(":class=\"{ 'is-busy': isActing(sig.id, 'ignore') }\"") && p4Inbox.includes(":class=\"{ 'is-busy': isActing(sig.id, 'restore') }\"") && p4Inbox.includes("isActing(sig.id, 'snooze', o.key)") && p4Inbox.includes('操作失败，状态未改变') && !p4Inbox.includes('s.state = prev'));
check('Inbox 去掉不存在的「每 10 分钟一次」并给 toast 补 role=status', !p4Inbox.includes('每 10 分钟一次') && p4Inbox.includes('只统计「未处理」的条目；稍后或忽略后不计入这里') && p4Inbox.includes('role="status" aria-live="polite"'));
check('旧骨架类已从登记表移除（db-sk-brief / db-sk-grid / db-sk-main / ib-skel / ib-sk / db-skel）', !polishScript.includes("'db-sk-brief'") && !polishScript.includes("'db-sk-grid'") && !polishScript.includes("'db-sk-main'") && !polishScript.includes("'ib-skel'") && !polishScript.includes("'ib-sk'") && !polishScript.includes("'db-skel'") && p4Overview.includes('db-skel') === false);

console.log('\n\x1b[1m26. 域名域：Domains / DomainWorkspace / RecordImport / RecordCopy（阶段 5）\x1b[0m');

const p5Domains = read(join(SRC, 'aurora/views/Domains.vue'));
const p5DomainWs = read(join(SRC, 'aurora/views/DomainWorkspace.vue'));
const p5Import = read(join(SRC, 'aurora/views/RecordImport.vue'));
const p5Copy = read(join(SRC, 'aurora/views/RecordCopy.vue'));

check('Domains：首屏镜像骨架与真实结构一致（KPI 数字 / 说明占位 + 筛选分组 + 7 列表格 8 行），loading 初始 true，不再闪空表', p5Domains.includes('const loading = ref(true)') && p5Domains.includes('const firstLoad = computed') && p5Domains.includes('class="sk-b dm-m-num"') && p5Domains.includes('class="facets" aria-hidden="true"') && p5Domains.includes('<tbody v-if="firstLoad">') && p5Domains.includes('v-for="n in 8"') && p5Domains.includes('dm-m-row') && p5Domains.includes('dm-m-ava') && p5Domains.includes('dm-m-chip') && p5Domains.includes('dm-m-expiry'));
check('Domains：刷新保留旧列表（顶部进度条 + 刷新按钮 AButton loading），失败区分首次错误态与刷新提示；空态可一键清空筛选', p5Domains.includes('<TopProgress :active="loading && loadedOnce"') && p5Domains.includes('<AButton size="sm" :loading="loading" @click="load"><RefreshOutline />刷新列表</AButton>') && p5Domains.includes("toast.error('刷新失败，当前显示的是上一次的域名列表')") && p5Domains.includes('const loadError = ref') && p5Domains.includes('域名列表加载失败') && p5Domains.includes('清空筛选条件') && p5Domains.includes('if (res?.code !== 0) throw') && p5Domains.includes('if (inflight) return'));
check('DomainWorkspace：首屏头部 / 状态带 / 解析记录表镜像骨架（8 列 8 行），loading 初始 true、bootLoading 判断，修复首屏误闪「域名不存在」', p5DomainWs.includes('const loading = ref(true)') && p5DomainWs.includes('const bootLoading = computed') && p5DomainWs.includes('const loadedOnce = ref(false)') && p5DomainWs.includes('ws-m-table') && p5DomainWs.includes('v-for="n in 8"') && p5DomainWs.includes('class="ava sk-b ws-m-ava"') && p5DomainWs.includes('ws-m-ck') && p5DomainWs.includes('ws-m-sw') && p5DomainWs.includes('if (!domainLoaded.value)') && p5DomainWs.includes('域名信息加载失败'));
check('DomainWorkspace：刷新 / 筛选 / 翻页保留旧表格 + 顶部进度条 + 右上刷新标记，失败保留旧数据并提示；首次失败给重试错误态', p5DomainWs.includes('<TopProgress :active="loading && loadedOnce"') && p5DomainWs.includes('v-if="loading && loadedOnce" class="ws-refreshing"') && p5DomainWs.includes('<AppSpinner size="sm" /><span>正在刷新解析记录…</span>') && p5DomainWs.includes("toast.error('刷新失败，当前显示的是上一次的解析记录')") && p5DomainWs.includes('const loadError = ref') && p5DomainWs.includes('重新加载') && p5DomainWs.includes('if (recordsInflight) return') && !p5DomainWs.includes('records.value = [];') && p5DomainWs.includes('await Promise.all([loadDomain(), loadLines(), loadRecords()])'));
check('DomainWorkspace 行内与批量操作：开关 / 批量按钮 / 弹窗底栏全部 AButton 或行内 busy，防连点并校验 res.code', p5DomainWs.includes('const statusBusy = ref<Set<string>>(new Set())') && p5DomainWs.includes(`'is-busy': isStatusBusy(r)`) && p5DomainWs.includes(`const batchBusy = ref<'' | 'open' | 'pause' | 'delete' | 'remark'>('')`) && p5DomainWs.includes(`:loading="batchBusy === 'open'"`) && p5DomainWs.includes(`:loading="batchBusy === 'remark'"`) && p5DomainWs.includes('if (ok) batchRemarkOpen.value = false') && p5DomainWs.includes(`if (res?.code !== 0) throw new Error(res?.msg || '批量操作解析记录失败')`) && p5DomainWs.includes('<AButton variant="primary" :loading="saving" @click="save">') && p5DomainWs.includes('<AButton variant="primary" :loading="weightSaving" :disabled="!draftTotal" @click="saveWeights">保存解析权重</AButton>') && p5DomainWs.includes(`if (res?.code !== 0) throw new Error(res?.msg || '解析记录状态更新失败')`));
check('DomainWorkspace 权重 / 别名 / 变更日志：旧骨架 tab-skel 收敛为结构镜像，刷新保留旧数据，查询 / 加载更多按钮 loading，首次失败可重试', !p5DomainWs.includes('tab-skel') && !p5DomainWs.includes('sk-table') && p5DomainWs.includes('ws-m-wg') && p5DomainWs.includes('ws-m-alias-row') && p5DomainWs.includes('v-if="!loadedTabs.log && logLoading"') && p5DomainWs.includes('const weightError = ref') && p5DomainWs.includes('const aliasError = ref') && p5DomainWs.includes('const logError = ref') && p5DomainWs.includes(`:loading="logLoading && logMode === 'more'"`) && p5DomainWs.includes('if (logLoading.value) return') && p5DomainWs.includes('const pageNo = reset ? 1 : logPage.value') && p5DomainWs.includes('解析权重分组加载失败') && p5DomainWs.includes('域名别名加载失败') && p5DomainWs.includes('变更日志加载失败'));
check('RecordImport：首屏镜像骨架（统计 5 格 + 空态提示）、读取文件时行内转圈并禁用选择 / 示例，提交与取消迁 AButton loading', p5Import.includes('const bootLoading = ref(true)') && p5Import.includes('imp-m-sum') && p5Import.includes('imp-m-empty') && p5Import.includes('imp-m-hint') && p5Import.includes('const reading = ref(false)') && p5Import.includes('class="imp-reading"') && p5Import.includes('<AppSpinner size="sm" /><span>正在读取文件…</span>') && p5Import.includes(':disabled="reading"') && p5Import.includes('<AButton variant="primary" :loading="busy" :disabled="busy || bootLoading || !plan.add" @click="submit">') && p5Import.includes('imp-m-tally') && p5Import.includes('正在准备导入环境') && p5Import.includes('await Promise.all([loadDomain(), loadRecords()])') && p5Import.includes('bootLoading.value = false'));
check('RecordImport：格式错误行可定位（循环滚动 + 高亮），结果与确认框文案补全解析记录', p5Import.includes('stats.invalid') && p5Import.includes('class="imp-invalid"') && p5Import.includes('@click="jumpError"') && p5Import.includes('function jumpError()') && p5Import.includes(':data-src="r.src"') && p5Import.includes(`'is-focus': focusSrc === r.src`) && p5Import.includes('scrollIntoView') && p5Import.includes('删除并导入 ${plan.add} 条解析记录') && p5Import.includes('行格式错误，提交时会跳过'));
check('RecordCopy：首屏源信息 / 记录行 / 统计卡镜像骨架，首次读取失败可重试；目标比对中禁用选择并标注「正在比对…」，失败可重试', p5Copy.includes('const sourceLoading = ref(true)') && p5Copy.includes('const sourceLoaded = ref(false)') && p5Copy.includes('const sourceError = ref') && p5Copy.includes('cp-m-ava') && p5Copy.includes('cp-m-row') && p5Copy.includes('cp-m-tag') && p5Copy.includes('class="sk-b cp-m-num"') && p5Copy.includes('解析记录加载失败') && p5Copy.includes(`if (targetLoading.value) return '正在比对…'`) && p5Copy.includes(':disabled="targetLoading || sourceLoading && !sourceLoaded"') && p5Copy.includes('const targetError = ref') && p5Copy.includes('class="cp-invalid"') && p5Copy.includes('@click="retryTarget"') && p5Copy.includes(`if (res?.code !== 0) throw new Error(res?.msg || '目标域名的解析记录读取失败')`) && p5Copy.includes('if (sourceInflight) return'));
check('RecordCopy：提交 / 取消 / 结果按钮迁 AButton loading，确认框与结果文案补全解析记录；失败保留部分写入明细并刷新目标状态', p5Copy.includes('<AButton variant="primary" :loading="busy" :disabled="busy || !canSubmit" @click="submit">') && p5Copy.includes('删除并复制 ${plan.add} 条解析记录') && p5Copy.includes('toast.ok(`已复制 ${res.added} 条解析记录`)') && p5Copy.includes('if (p && (p.added || p.removed)) loadTarget(tid, true)') && p5Copy.includes(`title: '复制完成'`) && p5Copy.includes('替换目标域名的同名解析记录？'));
let p5PolishOut = '';
let p5PolishOk = true;
try {
  p5PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p5PolishOk = false;
  p5PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 5 旧骨架类已从登记表移除（tab-skel / tab-skel-row）；check:polish 把 AButton 计为受控按钮且 --strict 实跑通过', !polishScript.includes(`'tab-skel'`) && !polishScript.includes(`'tab-skel-row'`) && polishScript.includes('isAButton') && polishScript.includes(`tag.name === 'abutton'`) && p5PolishOk && p5PolishOut.includes('未登记 0 套') && p5PolishOut.includes('文案孤立缩写：0 处') && p5PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'), p5PolishOk ? '' : p5PolishOut);


console.log('\n\x1b[1m27. 服务商与凭据域：Providers / AccountWorkbench / Credentials / Revoke / DeployAccounts（阶段 6）\x1b[0m');

const p6Providers = read(join(SRC, 'aurora/views/Providers.vue'));
const p6Workbench = read(join(SRC, 'aurora/components/AccountWorkbench.vue'));
const p6Credentials = read(join(SRC, 'aurora/views/Credentials.vue'));
const p6CredModel = read(join(SRC, 'aurora/credentials.ts'));
const p6Revoke = read(join(SRC, 'aurora/views/Revoke.vue'));
const p6Deploy = read(join(SRC, 'aurora/views/DeployAccounts.vue'));

check('Providers 首屏镜像骨架：6 张卡片与真实结构一致（logo / 名称 / 能力胶囊 / 三列统计 / 页脚）+ KPI 4 格 + 能力条 6 胶囊，loading 初始 true',
  p6Providers.includes('const loading = ref(true)') && p6Providers.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value)') && p6Providers.includes('class="provider-grid pr-mirror"') && p6Providers.includes('v-for="n in 6"') && p6Providers.includes('class="card pcard pr-m-card"') && ['pr-m-logo', 'pr-m-name', 'pr-m-sub', 'pr-m-cap', 'pr-m-stat', 'pr-m-foot'].every((c) => p6Providers.includes(c)) && p6Providers.includes('v-for="n in 4"') === false && p6Providers.includes('class="sk-b pr-m-num"') && p6Providers.includes('class="cap-pill pr-m-pill sk-b"') && p6Providers.includes('pr-m-card:hover'));
check('Providers 刷新保留旧卡片 + 顶部进度条 + 按钮 loading；首次失败给错误态与重新加载，不误显示「还没有接入服务商」；加载强制绕过 15s GET 缓存',
  p6Providers.includes('<TopProgress :active="loading && loadedOnce" />') && p6Providers.includes('<AButton :loading="loading" @click="load">') && p6Providers.includes("{ force: true }") && p6Providers.includes('if (inflight) return') && p6Providers.includes("toast.error('刷新失败，当前显示的是上一次的服务商账户')") && p6Providers.includes('服务商账户加载失败') && p6Providers.includes('const loadError = ref(false)') && p6Providers.includes('if (dns?.code !== 0 && cdn?.code !== 0 && cert?.code !== 0)') && p6Providers.includes('重新加载') && !p6Providers.includes('pr-skeleton') && !p6Providers.includes('sk-logo') && !p6Providers.includes('sk-line'));
check('Providers 卡片键盘可达：role=button + tabindex=0 + Enter/Space，非按钮点击清零',
  p6Providers.includes('role="button"') && p6Providers.includes('tabindex="0"') && p6Providers.includes('@keydown.enter="selected = a"') && p6Providers.includes('@keydown.space.prevent="selected = a"') && p6Providers.includes(':aria-label="`打开 ${a.name} 的账户工作台`"'));

check('AccountWorkbench 首屏镜像骨架：凭据状态 3 格 + 探测记录 2 行；读取失败给判断条与独立重试入口，不把「还没探测」当结论',
  p6Workbench.includes('const detailFirstLoading = computed(() => loading.value && !detail.value)') && p6Workbench.includes('class="aw-health aw-mirror"') && p6Workbench.includes('class="aw-probes aw-mirror"') && p6Workbench.includes('aw-m-label') && p6Workbench.includes('aw-m-value') && p6Workbench.includes('class="aw-loaderr"') && p6Workbench.includes('const verdictView = computed') && p6Workbench.includes('账户状态读取失败') && p6Workbench.includes('凭据状态读取失败，请重试') && p6Workbench.includes('重新读取') && p6Workbench.includes('if (props.account.members.length && !Object.keys(next).length) {') && p6Workbench.includes("throw new Error('凭据状态接口不可用')"));
check('AccountWorkbench 按钮统一 AButton 与精确 busy：probe / enable / remove / unlock 只让被点按钮转圈，busy 时抽屉底栏与动作互相禁用，异常均有提示并复位',
  p6Workbench.includes("const busyAct = ref<'' | 'probe' | 'rollback' | 'disable' | 'enable' | 'remove' | 'unlock'>('')") && p6Workbench.includes(':loading="busyAct === \'probe\'"') && p6Workbench.includes(':loading="busyAct === \'enable\'"') && p6Workbench.includes(':loading="busyAct === \'remove\'"') && p6Workbench.includes(":loading=\"busyAct === 'unlock'\"") && p6Workbench.includes('const rotateAny = computed') && p6Workbench.includes('<AButton variant="primary" :loading="rotating" :disabled="rotateAny || !tested" @click="doRotate(\'apply\')">验证并切换</AButton>') && p6Workbench.includes(':busy="busy"') && p6Workbench.includes('if (rotateAny.value) return') && ['探测请求没有完成', '回滚请求没有完成', '停用请求没有完成', '恢复启用请求没有完成', '移除请求没有完成', '解锁请求没有完成'].every((t) => p6Workbench.includes(t)));

check('Credentials 首屏镜像骨架：结论带 + KPI 4 格 + 队列 5 行（logo / 标题 / 进度条 / 状态 / 按钮）+ 侧栏两卡，加载不清空旧队列',
  p6Credentials.includes('const firstLoad = computed(() => loading.value && !loadedOnce.value)') && p6Credentials.includes('class="ck-brief ck-brief-mirror"') && p6Credentials.includes('class="ck-grid ck-mirror"') && p6Credentials.includes('v-for="n in 5"') && p6Credentials.includes('class="ck-row ck-m-row"') && ['ck-m-logo', 'ck-m-name', 'ck-m-bar', 'ck-m-chip', 'ck-m-go', 'ck-m-num'].every((c) => p6Credentials.includes(c)) && p6Credentials.includes('<TopProgress :active="loading && loadedOnce" />') && p6Credentials.includes('if (inflight) return') && p6Credentials.includes('toast.error') === false && p6Credentials.includes("messageErr('刷新失败，当前显示的是上一次的体检结果')"));
check('Credentials 首次失败错误态；队列行 role=button 键盘可达；安排弹窗底栏 AButton loading；轻提示补 role=status；保存周期文案与计划返回值校验',
  p6Credentials.includes('class="card ck-error"') && p6Credentials.includes('凭据轮换数据加载失败') && p6Credentials.includes('role="button"') && p6Credentials.includes('@keydown.enter="selected = k"') && p6Credentials.includes('<AButton variant="primary" :loading="saving" :disabled="saving || !!formFrozen" @click="savePlan">排入日程</AButton>') && p6Credentials.includes('role="status" aria-live="polite"') && p6Credentials.includes('if (!scheduling.value || saving.value) return') && p6Credentials.includes("if (res?.code !== 0) throw new Error(res?.msg || '保存失败')"));

check('Revoke 处置记录表：3 行 6 列镜像骨架 + 首次失败行内重试；表体补 data-l 与表头一致；刷新失败保留旧记录',
  p6Revoke.includes('<TopProgress :active="loading && loadedOnce" />') && p6Revoke.includes('v-for="n in 3"') && p6Revoke.includes('class="rv-m-row"') && p6Revoke.includes('rv-m-w1') && p6Revoke.includes('rv-m-chip') && p6Revoke.includes('class="rv-empty rv-loaderr"') && p6Revoke.includes('处置记录读取失败') && p6Revoke.includes('data-l="发现 → 吊销"') && p6Revoke.includes('data-l="结果"') && p6Revoke.includes('if (inflight) return') && p6Revoke.includes("toast.error('刷新失败，当前显示的是上一次的处置记录')") && !p6Revoke.includes('>记录<'));
check('Revoke 向导：按钮全部 AButton，确认吊销/重试/核实/归档都有 loading 与防重；核实失败独立提示不混进执行失败；中止清理全部计时器',
  p6Revoke.includes('const runBusy = ref(false)') && p6Revoke.includes('if (runBusy.value) return') && p6Revoke.includes('function clearRunTimers()') && p6Revoke.includes('clearInterval(stepTimer)') && p6Revoke.includes("const checking = ref<'' | 'recheck' | 'vendor'>('')") && p6Revoke.includes('const checkErr = ref(') && p6Revoke.includes('核实没有完成') && p6Revoke.includes('&lt;b&gt;核实没有完成') === false && p6Revoke.includes('<AButton variant="danger" :loading="runBusy" :disabled="runBusy" @click="run">') && p6Revoke.includes(":loading=\"checking === 'vendor'\"") && p6Revoke.includes('<AButton :loading="saving" :disabled="saving" @click="finish">完成并归档</AButton>') && p6Revoke.includes('if (saving.value) return'));

check('DeployAccounts 首屏镜像骨架：4 张卡片（图标 / 标题 / 状态 / 凭据行 / 到期进度条 / 页脚 / 操作）+ KPI 4 格 + 分类条 5 胶囊 + 下方两卡骨架；加载强制刷新列表',
  p6Deploy.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value)') && p6Deploy.includes('class="da-grid da-mirror"') && p6Deploy.includes('v-for="i in 4"') && p6Deploy.includes('class="da-card da-m-card"') && ['da-m-ico', 'da-m-name', 'da-m-chip', 'da-m-k', 'da-m-bar', 'da-m-use', 'da-m-btn'].every((c) => p6Deploy.includes(c)) && p6Deploy.includes('class="sk-b da-m-kpi"') && p6Deploy.includes('v-for="n in 5"') && p6Deploy.includes('class="sk-b da-m-pill"') && p6Deploy.includes('class="da-lower da-m-lower"') && p6Deploy.includes('<TopProgress :active="loading && loadedOnce" />') && p6Deploy.includes('if (inflight) return') && p6Deploy.includes("if (res?.code !== 0) throw new Error(res?.msg || '部署账户加载失败')"));
check('DeployAccounts 刷新保留旧卡片 + 首次失败错误态 + 全局 toast 统一（移除本地 da-toast）；分类条 / KPI 占位不再显示 0 或空列表',
  p6Deploy.includes('<AButton :loading="loading" @click="load"><RefreshOutline />刷新列表</AButton>') && p6Deploy.includes("toast.error('刷新失败，当前显示的是上一次的部署账户')") && p6Deploy.includes('class="card da-empty da-loaderr"') && p6Deploy.includes('部署账户加载失败') && p6Deploy.includes("import { toast } from '../toast'") && !p6Deploy.includes('class="da-toast"') && !p6Deploy.includes('const toastText') && !p6Deploy.includes('da-skel') && p6Deploy.includes('if (res?.code !== 0) throw new Error(res?.msg || \'部署账户加载失败\')'));
check('DeployAccounts 异步动作防重入：测试连接 / 验证全部（&lt;span class="da-verify-live"&gt; 进度文字）/ 保存 / 轮换 / 启停 / 删除全部 try-finally 复位且 AButton loading；卡片键盘可达、操作区不再用 @click.stop 容器',
  p6Deploy.includes('if (busyId.value || verifyingAll.value) return') && p6Deploy.includes('busyId.value = 0') && p6Deploy.includes('class="da-verify-live"') && p6Deploy.includes('<AButton :loading="verifyingAll" :disabled="verifyingAll || firstLoading" @click="verifyAll">') && p6Deploy.includes('if (saveBusy.value) return') && p6Deploy.includes('const rotateAnyBusy = computed') && p6Deploy.includes(":loading=\"rotateTesting\" :disabled=\"rotateAnyBusy || !rotateFilled\"") && p6Deploy.includes('const statusBusy = ref(0)') && p6Deploy.includes('if (statusBusy.value) return') && p6Deploy.includes('if (!deleting.value || deleteBusy.value) return') && p6Deploy.includes('<AButton variant="danger" :loading="deleteBusy" :disabled="deleteBusy" @click="doDelete">确认删除</AButton>') && p6Deploy.includes('role="button"') && p6Deploy.includes('@keydown.enter="openDetail(a)"') && !p6Deploy.includes('class="da-ops" @click.stop') && p6Deploy.includes('@click.stop="testOne(a)"') && ['验证请求没有完成', '保存请求没有完成', '轮换请求没有完成', '操作请求没有完成', '删除请求没有完成'].every((t) => p6Deploy.includes(t)));

check('阶段 6 文案补全：轮换周期 / 影响范围 / 账户记录 ID 统一完整术语', p6CredModel.includes("label: '未设轮换周期'") && p6CredModel.includes("return '未设轮换周期'") && p6Credentials.includes('未设轮换周期') && p6Credentials.includes('轮换周期 ${k.cycleDays} 天') && p6Workbench.includes('<div class="section-title">影响范围</div>') && p6Workbench.includes('账户记录 ID') && !p6Credentials.includes('承诺周期') && !p6Workbench.includes('影响面'));

let p6PolishOut = '';
let p6PolishOk = true;
try {
  p6PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p6PolishOk = false;
  p6PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 6 旧骨架 6 套已从登记表移除（ck-skeleton / sk-logo / sk-line / da-skel / da-skel-card / pr-skeleton），check:polish --strict 实跑通过',
  ['ck-skeleton', 'sk-logo', 'sk-line', 'da-skel', 'da-skel-card', 'pr-skeleton'].every((c) => !polishScript.includes(`'${c}'`)) && p6PolishOk && p6PolishOut.includes('未登记 0 套') && p6PolishOut.includes('文案孤立缩写：0 处') && p6PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'), p6PolishOk ? '' : p6PolishOut);


console.log('\n\x1b[1m28. 站点与边缘域：Sites / SiteWorkspace / SiteRules / EdgeTasks（阶段 7）\x1b[0m');

const p7Sites = read(join(SRC, 'aurora/views/Sites.vue'));
const p7SitesModel = read(join(SRC, 'aurora/sites.ts'));
const p7Workspace = read(join(SRC, 'aurora/views/SiteWorkspace.vue'));
const p7Rules = read(join(SRC, 'aurora/views/SiteRules.vue'));
const p7Edge = read(join(SRC, 'aurora/views/EdgeTasks.vue'));

check('Sites 首屏镜像骨架：6 张卡片（头像 / 名称 / 图表区 / 三列统计 / 页脚）+ KPI 4 格 + 筛选项计数骨架，刷新按钮 AButton loading 禁用；加载完成卡片键盘可达',
  p7Sites.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value)') && p7Sites.includes('class="site-grid" aria-busy="true"') && p7Sites.includes('v-for="n in 6"') && p7Sites.includes('site-card site-card--mirror') && ['site-m-ava', 'site-m-chart', 'site-m-name', 'site-m-sub', 'site-m-chip', 'site-m-foot'].every((c) => p7Sites.includes(c)) && p7Sites.includes('class="sk-b site-m-kpi-v"') && p7Sites.includes('site-m-facet') && p7Sites.includes('facet-mirror') && p7Sites.includes('<AButton :loading="loading" @click="reload"><RefreshOutline />同步状态</AButton>') && p7Sites.includes('role="button"') && p7Sites.includes('@keydown.space.prevent="openSite(s)"'));
check('Sites 刷新保留旧卡片 + 顶部进度条 + 按钮 loading，失败保留旧数据并 toast；首次失败错误态可重试；回退接口非 0 抛错不返回空列表',
  p7Sites.includes('<TopProgress :active="loading && loadedOnce" />') && p7Sites.includes('if (inflight.value) return') && p7Sites.includes('if (!loadedOnce.value) loadError.value = false') && p7Sites.includes("toast.error('刷新失败，当前显示的是上一次的站点列表')") && p7Sites.includes('站点列表加载失败') && p7Sites.includes('>重新加载</AButton>') && p7Sites.includes('site-loaderr') && p7SitesModel.includes("if (res?.code !== 0) throw new Error(res?.msg || '站点列表加载失败');") && p7Sites.includes('fetchSitesWithStats(force)'));
check('SiteWorkspace 首屏保留壳层（头像 / 头部 / 状态带 4 格 / 6 标签）与内容镜像骨架，不再整页「加载站点…」',
  p7Workspace.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') && p7Workspace.includes('class="sk-b ws-m-ava"') && p7Workspace.includes('v-for="n in 4" :key="n" class="hs"') && p7Workspace.includes('class="tab tab-mirror"') && p7Workspace.includes('class="sk-b ws-m-chart"') && p7Workspace.includes('class="site-metrics"') && p7Workspace.includes('class="ws-side"') && p7Workspace.includes('ws-m-hs-ic') && p7Workspace.includes('aria-label="正在加载站点信息"') && !p7Workspace.includes('加载站点…') && p7Workspace.includes('TopProgress :active="loading && loadedOnce"'));
check('SiteWorkspace Tab 切换保留壳层；刷新保留旧数据 + 进度条 + 按钮 loading，失败保留旧数据 toast；首次失败与「站点不存在」分开；回退接口抛错区分失败',
  p7Workspace.includes('<AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新站点</AButton>') && p7Workspace.includes('async function load(force = false)') && p7Workspace.includes('if (inflight.value) return') && p7Workspace.includes("toast.error('刷新失败，当前显示的是上一次的站点数据')") && p7Workspace.includes('站点加载失败') && p7Workspace.includes('>重新加载</AButton>') && p7Workspace.includes('else if (loadedOnce.value)') && p7Workspace.includes('站点不存在或已移除') && p7SitesModel.includes('export async function fetchSite(id: string, force = false)') && p7SitesModel.includes('throw directErr || e;'));
check('SiteWorkspace 面板按钮统一反馈：复制转圈禁用、规则启停 / 回源保存 / 缓存规则保存 / 刷新缓存 / 移除防重 loading 并 toast；站点级不支持时 WAF 模式按钮禁用',
  p7Workspace.includes("const copyingKey = ref('')") && p7Workspace.includes('async function copy(text: string, key = \'copy\')') && p7Workspace.includes('navigator.clipboard.writeText(text)') && p7Workspace.includes(':class="{ \'is-busy\': copyingKey === `ns:${ns}` }"') && p7Workspace.includes('function flipHttps(d: SiteDomain)') && p7Workspace.includes('async function toggleRule(r: { id: string; name: string; enabled: boolean })') && p7Workspace.includes('async function saveCacheRules()') && p7Workspace.includes('const ruleBusy = ref(\'\')') && p7Workspace.includes('const wafBusy = ref(\'\')') && p7Workspace.includes('const originBusy = ref(false)') && p7Workspace.includes('const pauseBusy = ref(false)') && p7Workspace.includes('const removing = ref(false)') && p7Workspace.includes('async function flipPause()') && p7Workspace.includes('async function saveOrigin()') && p7Workspace.includes(':loading="purging"') && p7Workspace.includes(':busy="originBusy"') && p7Workspace.includes(':busy="removing"') && p7Workspace.includes(':disabled="!isAdmin || !canProtect || !!wafBusy"') && p7Workspace.includes('if (adding.value || !site.value') && p7Workspace.includes('if (purging.value || !site.value)') && ['刷新失败，当前显示的是上一次的站点数据', '站点加载失败', '回源配置已更新', '站点已暂停'].every((t) => p7Workspace.includes(t)));
check('SiteWorkspace 云端证书拿不到有效期时显示「有效期未知」，不显示「— 天后到期」',
  p7Workspace.includes("if (days === null) return { days: '—', caption: '有效期未知', text: c.label") && p7Workspace.includes("if (d.cert === 'valid') return '有效'"));
check('SiteRules 首屏 6 行规则镜像骨架 + KPI 4 格 + 覆盖矩阵骨架（同表头 5 行），刷新按钮 AButton loading；真实行键盘可达、开关独立 busy',
  p7Rules.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') && p7Rules.includes('class="sr-list" aria-busy="true"') && p7Rules.includes('v-for="i in 6"') && p7Rules.includes('sr-rule sr-m-row') && ['sr-m-ico', 'sr-m-title', 'sr-m-cond', 'sr-m-dot', 'sr-m-sw'].every((c) => p7Rules.includes(c)) && p7Rules.includes('class="sk-b sr-m-kpi"') && p7Rules.includes('sr-matrix-mirror') && p7Rules.includes('v-for="r in 5"') && p7Rules.includes('v-for="c in 4"') && p7Rules.includes('<AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新列表</AButton>') && p7Rules.includes('TopProgress :active="loading && loadedOnce"') && p7Rules.includes('role="button"') && p7Rules.includes('@keydown.space.prevent="openDetail(pol)"'));
check('SiteRules 重新下发 AButton loading 并 toast「已下发 N 个站点」；启停 / 删除 / 保存防重，详情改「影响范围」，移除本地 toast，首次失败与刷新失败分开',
  p7Rules.includes('const applying = ref(false)') && p7Rules.includes('const toggleBusy = ref(0)') && p7Rules.includes(':loading="applying" :disabled="applying || firstLoading || !policies.length" @click="applyAll"') && p7Rules.includes('if (applying.value) return') && p7Rules.includes('toast(`已下发 ${synced} 个站点') && p7Rules.includes(":class=\"{ on: pol.enabled, 'is-busy': toggleBusy === pol.id }\"") && p7Rules.includes(':disabled="!!toggleBusy || applying"') && p7Rules.includes('if (toggleBusy.value || applying.value) return') && p7Rules.includes('if (saveBusy.value) return') && p7Rules.includes('if (!deleting.value || delBusy.value) return') && p7Rules.includes('<AButton variant="danger" :loading="delBusy"') && p7Rules.includes('<h4>影响范围</h4>') && !p7Rules.includes('影响面') && p7Rules.includes("import { toast as appToast } from '../toast'") && !p7Rules.includes('sr-toast') && !p7Rules.includes('toastText') && p7Rules.includes("toast('刷新失败，当前显示的是上一次的策略数据', 'danger')") && p7Rules.includes('站点策略加载失败') && p7Rules.includes('sr-loaderr'));
check('EdgeTasks 首屏结论带 / KPI / 5 行任务骨架 / 侧栏三卡骨架，刷新按钮 loading；刷新保留旧列表、失败保留并 toast，首次失败错误态可重试',
  p7Edge.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') && p7Edge.includes('eg-brief eg-brief-mirror') && p7Edge.includes('v-for="i in 5"') && p7Edge.includes('eg-item eg-m-row') && ['eg-m-kind', 'eg-m-track', 'eg-m-title', 'eg-m-sub', 'eg-m-num'].every((c) => p7Edge.includes(c)) && p7Edge.includes('class="sk-b eg-m-kv"') && p7Edge.includes('class="eg-card-line"') && p7Edge.includes('eg-m-bars') && p7Edge.includes('TopProgress :active="loading && loadedOnce"') && p7Edge.includes('<AButton size="sm" :loading="loading" @click="load(true)">') && p7Edge.includes('if (inflight.value) return') && p7Edge.includes("toast('刷新失败，当前显示的是上一次的边缘任务', 'danger')") && p7Edge.includes('边缘任务加载失败') && p7Edge.includes('eg-loaderr') && p7Edge.includes('>重新加载</AButton>'));
check('EdgeTasks 失败行行内重试与抽屉重试 / 复制清单 AButton loading；新建任务 / 计划任务开关防重并 toast；全局 toast 统一',
  p7Edge.includes('const retryBusy = ref(0)') && p7Edge.includes('const copying = ref(false)') && p7Edge.includes('const jobBusyId = ref(0)') && p7Edge.includes('class="eg-retry-btn"') && p7Edge.includes(':class="{ \'is-busy\': retryBusy === t.id }"') && p7Edge.includes('@click.stop="retry(t)"') && p7Edge.includes('if (retryBusy.value || saving.value) return') && p7Edge.includes(':loading="retryBusy === sel.id"') && p7Edge.includes(':loading="copying"') && p7Edge.includes('<AButton variant="primary" :loading="saving" :disabled="saving" @click="submit">') && p7Edge.includes('if (!formOk.value || saving.value) return') && p7Edge.includes(':class="{ on: j.enabled, \'is-busy\': jobBusyId === j.id }"') && p7Edge.includes('if (jobBusyId.value) return') && p7Edge.includes('if (!jobEditing.value || saving.value) return') && p7Edge.includes("import { toast as appToast } from '../toast'") && !p7Edge.includes('eg-toast') && !p7Edge.includes('toastText') && ['重试请求没有完成', '提交请求没有完成', '保存请求没有完成', '操作请求没有完成'].every((t) => p7Edge.includes(t)));

let p7PolishOut = '';
let p7PolishOk = true;
try {
  p7PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p7PolishOk = false;
  p7PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 7 旧骨架 4 套已从登记表移除（eg-skel / sr-skel / sr-sk / site-skel），check:polish --strict 实跑通过，v-row 指令计入键盘可达',
  ['eg-skel', 'sr-skel', 'sr-sk', 'site-skel'].every((c) => !polishScript.includes(`'${c}'`)) && polishScript.includes("k === 'v-row' || k.startsWith('v-row.')") && p7PolishOk && p7PolishOut.includes('未登记 0 套') && p7PolishOut.includes('文案孤立缩写：0 处') && p7PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'), p7PolishOk ? '' : p7PolishOut);


console.log('\n\x1b[1m29. 证书域：Certificates / CertificateWizard（阶段 8）\x1b[0m');

const p8Certs = read(join(SRC, 'aurora/views/Certificates.vue'));
const p8Wizard = read(join(SRC, 'aurora/views/CertificateWizard.vue'));

check('Certificates 首屏镜像骨架：8 行 9 列表格（勾选 / 证书图标 / 名称 / 到期条 / 开关 / 状态胶囊 / 操作）+ KPI 4 格 + 筛选项计数 + 错误态，刷新按钮 AButton loading',
  p8Certs.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p8Certs.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p8Certs.includes('class="dtable fixed cert-mtable"') &&
  p8Certs.includes('v-for="n in 8"') &&
  ['cert-m-cbx', 'cert-m-ico', 'cert-m-name', 'cert-m-bar', 'cert-m-sw', 'cert-m-pill', 'cert-m-act'].every((c) => p8Certs.includes(c)) &&
  p8Certs.includes('class="sk-b cert-m-kpi-v"') && p8Certs.includes('class="sk-b cert-m-kpi-d"') &&
  p8Certs.includes('class="sk-b cert-m-facet"') &&
  p8Certs.includes('<AButton :loading="loading" @click="reload"><RefreshOutline />同步状态</AButton>') &&
  p8Certs.includes('class="empty-state cert-loaderr"') && p8Certs.includes('证书列表加载失败') && p8Certs.includes('>重新加载</AButton>') &&
  !p8Certs.includes('<div v-if="loading" class="sk-table">'));

check('Certificates 加载分级：首屏失败错误态 + KPI 显示「—」不误显空态；刷新保留旧表格 + 顶部进度条，失败保留旧数据并 toast；请求防重与强制刷新',
  p8Certs.includes('const loadFailed = computed(() => loadError.value && !orders.value.length && !firstLoading.value)') &&
  p8Certs.includes('v-if="!loadFailed"') &&
  p8Certs.includes('async function load(force = false)') &&
  p8Certs.includes('if (inflight.value) return') &&
  p8Certs.includes('if (!loadedOnce.value) loadError.value = false') &&
  p8Certs.includes('if (!loadedOnce.value) {') &&
  p8Certs.includes('loadError.value = true;') &&
  p8Certs.includes("toast.error('刷新失败，当前显示的是上一次的证书列表')") &&
  p8Certs.includes("res.msg || '证书列表加载失败'") &&
  p8Certs.includes('const opts = force ? { force: true, cache: false } : undefined;') &&
  p8Certs.includes('async function reload()') &&
  p8Certs.includes('cert-kpi-na'));

check('Certificates 单张操作反馈：续签 / 吊销 / 自动续签独立 busy 与防重入，抽屉底栏 AButton loading，吊销确认框绑定 revokeBusy，完成刷新列表',
  p8Certs.includes('const busy = ref<number | null>(null)') && p8Certs.includes('const revokeBusy = ref(false)') && p8Certs.includes('const autoBusy = ref<number | null>(null)') &&
  p8Certs.includes(':class="{ \'is-busy\': busy === o.id }"') &&
  p8Certs.includes(':class="{ on: Number(o.isauto) === 1, \'is-busy\': autoBusy === o.id }"') &&
  p8Certs.includes(':loading="busy === selected.id"') &&
  p8Certs.includes(':loading="revokeBusy"') &&
  p8Certs.includes(':busy="revokeBusy"') &&
  p8Certs.includes('if (autoBusy.value !== null) return') &&
  p8Certs.includes('if (!revokeTarget.value || revokeBusy.value) return') &&
  p8Certs.includes('revokeBusy.value = false;') &&
  p8Certs.includes("if (res?.code !== undefined && res.code !== 0) throw new Error(res?.msg || '吊销失败')") &&
  p8Certs.includes('await load(true);') &&
  p8Certs.includes("toast.ok(target ? '已开启自动续签' : '已关闭自动续签')"));

check('Certificates 详情抽屉操作记录：读取中 3 行镜像骨架与「读取中…」，失败行内重试，请求序号防旧响应覆盖，打开即加载',
  p8Certs.includes('const logsLoading = ref(false)') && p8Certs.includes('const logsError = ref(false)') &&
  p8Certs.includes('let logReqSeq = 0') &&
  p8Certs.includes('class="log-list log-mirror" aria-busy="true"') &&
  p8Certs.includes('v-for="n in 3"') && p8Certs.includes('cert-m-logdot') && p8Certs.includes('cert-m-logline') && p8Certs.includes('cert-m-logtime') &&
  p8Certs.includes('class="cert-logerr"') && p8Certs.includes('操作记录读取失败') && p8Certs.includes('<AButton size="sm" :loading="logsLoading" @click="retryLogs">重新读取</AButton>') &&
  p8Certs.includes('if (seq !== logReqSeq) return') &&
  p8Certs.includes('await loadLogs(o.id);') &&
  p8Certs.includes('if (!selected.value || logsLoading.value) return'));

check('Certificates DNS 验证抽屉：镜像骨架（状态带 / 挑战记录卡 / 期望值与当前解析）与查询提示，逐行结果 + 一致计数，重新检查保留旧结果并 loading',
  p8Certs.includes('class="dns-body dns-mirror" aria-busy="true" aria-label="正在查询公网 DNS"') &&
  ['dns-m-state-ic', 'dns-m-line', 'dns-m-chip', 'dns-m-host', 'dns-m-val'].every((c) => p8Certs.includes(c)) &&
  p8Certs.includes('<AppSpinner size="sm" label="正在查询公网 DNS…" />') &&
  p8Certs.includes('matchCount') === false && p8Certs.includes('matchedCount') &&
  p8Certs.includes('挑战记录') && p8Certs.includes('一致 {{ matchedCount }} 条') &&
  p8Certs.includes('期望值') && p8Certs.includes('当前解析') && p8Certs.includes('detectedText(r)') &&
  p8Certs.includes('class="chrome"') === false &&
  p8Certs.includes('const dnsError = ref(\'\')') &&
  p8Certs.includes('let dnsReqSeq = 0') &&
  p8Certs.includes('if (seq !== dnsReqSeq) return') &&
  p8Certs.includes('if (seq === dnsReqSeq) dnsChecking.value = false;') &&
  p8Certs.includes(':loading="dnsChecking"') &&
  p8Certs.includes('class="icon-btn sm copy-rec"') &&
  p8Certs.includes('let copyTimer'));

check('Certificates 批量续签：逐条状态进度条（提交中 / 已提交 / 已跳过 / 已签发）+ 后台任务轮询 + 可「后台运行」退出并从批量条「查看进度」回到弹窗',
  p8Certs.includes('const bulkStates = ref<Record<number, BulkRowState>>({})') &&
  p8Certs.includes('const bulkJobRunning = ref(false)') &&
  p8Certs.includes('function pollBulkJob(jobId: number)') &&
  p8Certs.includes("api<any>('GET', `/jobs/${jobId}`, undefined, { cache: false })") &&
  p8Certs.includes('function applyBulkJobResult(job: any)') &&
  p8Certs.includes('function finishBulk(jobMissing = false)') &&
  p8Certs.includes("['success', 'partial', 'failed'].includes(String(job.status))") &&
  p8Certs.includes('function hideBulk()') &&
  p8Certs.includes('if (!bulkRunning.value && bulkDone.value) picked.value = []') &&
  p8Certs.includes('if (!bulkOpen.value) picked.value = []') &&
  p8Certs.includes('class="bl-progress"') && p8Certs.includes('class="bl-pbar"') &&
  p8Certs.includes('class="chip bl-state"') && p8Certs.includes('BL_STATE_META') &&
  p8Certs.includes('function blRowBadge') && p8Certs.includes('function blRowNote') &&
  p8Certs.includes('class="bl-results"') && p8Certs.includes('v-for="row in bulkResultRows"') &&
  p8Certs.includes('后台运行') && p8Certs.includes('查看进度') &&
  p8Certs.includes('const skippedMap = new Map<number, string>') &&
  p8Certs.includes('服务端没有接受这张订单') &&
  p8Certs.includes('clearBulkTimer()') && p8Certs.includes('bulkPollSeq += 1') &&
  p8Certs.includes('onBeforeUnmount(() => {'));

check('Certificates 批量续签结果：保留轮询写入的逐条说明（等待 DNS 验证 / 证书已签发 / 失败原因），skip / fail 分列并 toast 汇总；批量自动续签 AButton loading 与失败计数',
  p8Certs.includes("const keepNote = cur.note && cur.note !== '已提交续签，等待后台处理'") &&
  p8Certs.includes("else if (code === 1) next[id] = { s: 'sent', note: '等待 DNS 验证' }") &&
  p8Certs.includes("if (code === 3) next[id] = { s: 'done', note: '证书已签发' }") &&
  p8Certs.includes('const skipped = bulkPicked.value') && p8Certs.includes('const failed = bulkPicked.value') &&
  p8Certs.includes('toast.ok(`批量续签：${parts.join(\'，\')}`)') &&
  p8Certs.includes(':loading="bulkAutoBusy === 1"') && p8Certs.includes(':loading="bulkAutoBusy === 0"') &&
  p8Certs.includes("if (bulkAutoBusy.value !== null || bulkRunning.value) return") &&
  p8Certs.includes('failed++') && p8Certs.includes('张设置失败') &&
  p8Certs.includes('bulkAutoBusy.value = null'));

check('CertificateWizard 首屏镜像骨架：4 张渠道卡（图标 / 名称 / 说明 / 能力胶囊）+ 右侧订单摘要（4 行 / 3 步流程）+ 步骤底栏，加载失败错误态可重试不误显空态',
  p8Wizard.includes('class="wiz-grid" aria-busy="true" aria-label="正在加载签发渠道与域名"') &&
  p8Wizard.includes('v-for="n in 4"') && p8Wizard.includes('class="ca-card ca-card--mirror"') &&
  ['cw-m-logo', 'cw-m-name', 'cw-m-note', 'cw-m-cap', 'cw-m-next'].every((c) => p8Wizard.includes(c)) &&
  p8Wizard.includes('wiz-side') && p8Wizard.includes('cw-m-flow') &&
  p8Wizard.includes('class="card empty-state wiz-loaderr"') &&
  p8Wizard.includes('申请配置加载失败') && p8Wizard.includes('>重新加载</AButton>') &&
  p8Wizard.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p8Wizard.includes('if (inflight.value) return') &&
  p8Wizard.includes('accounts.value = []') && p8Wizard.includes('domains.value = []'));

check('CertificateWizard 步骤与提交：下一步 / 上一步 / 提交 AButton loading 防重，校验覆盖账户、域名数量与长度，提交失败保留步骤 3 错误提示，结果页与「再申请一张」',
  p8Wizard.includes('<AButton v-if="step > 1" variant="ghost" :disabled="submitting" @click="prev">') &&
  p8Wizard.includes('<AButton v-if="step < 3" variant="primary" :disabled="!canNext" @click="next">') &&
  p8Wizard.includes(':loading="submitting" :disabled="submitting || !canSubmit" @click="submit"') &&
  p8Wizard.includes('const canSubmit = computed(() => !!form.aid && accounts.value.some((a) => a.id === form.aid) && finalDomains.value.length > 0 && !domError.value)') &&
  p8Wizard.includes('if (!canNext.value || step.value >= 3) return') === false &&
  p8Wizard.includes('if (loading.value || submitting.value || !canNext.value || step.value >= 3) return') &&
  p8Wizard.includes('if (!canSubmit.value || submitting.value) return') &&
  p8Wizard.includes('if (id <= 0) throw new Error(\'服务端没有返回证书订单号\')') &&
  p8Wizard.includes('关闭自动续签失败') &&
  p8Wizard.includes('submitError.value = e?.message || \'申请失败，请稍后重试\'') &&
  p8Wizard.includes('cert-success') && p8Wizard.includes('再申请一张') &&
  p8Wizard.includes('const canWildcard = computed(') &&
  p8Wizard.includes('该签发渠道最多绑定 ${maxDomains.value} 个域名'));

check('CertificateWizard 术语统一：签发渠道 / 证书订单（订单摘要、创建证书订单、证书订单 #）、不再混用「签发账户」',
  p8Wizard.includes('01 签发渠道') && p8Wizard.includes('<h3>选择签发渠道</h3>') &&
  p8Wizard.includes('<span class="k">签发渠道</span>') && p8Wizard.includes('<span>签发渠道</span>') &&
  p8Wizard.includes('证书订单摘要') && p8Wizard.includes('创建证书订单') &&
  p8Wizard.includes('证书订单 #{{ result.id }}') &&
  p8Wizard.includes('先到「服务商」里添加') && p8Wizard.includes('还没有可用的签发渠道') &&
  !p8Wizard.includes('签发账户') &&
  p8Wizard.includes('该签发渠道只支持单域名证书'));

let p8PolishOut = '';
let p8PolishOk = true;
try {
  p8PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p8PolishOk = false;
  p8PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 8 新增骨架类（cert-m-* / dns-m-* / cw-m-*）无需登记且 check:polish --strict 实跑通过（孤立缩写 0、标签不一致 0、未登记 0）',
  ['cert-m-kpi-v', 'dns-m-state-ic', 'cw-m-logo'].every((c) => !polishScript.includes(`'${c}'`)) &&
  p8PolishOk && p8PolishOut.includes('未登记 0 套') && p8PolishOut.includes('文案孤立缩写：0 处') && p8PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'),
  p8PolishOk ? '' : p8PolishOut);


console.log('\n\x1b[1m30. 自动化与观测域：Tasks / Runs / Schedules / Schedule / PreferIp / Probes / Availability / Analytics（阶段 9）\x1b[0m');

const p9Tasks = read(join(SRC, 'aurora/views/Tasks.vue'));
const p9TasksModel = read(join(SRC, 'aurora/tasks.ts'));
const p9Runs = read(join(SRC, 'aurora/views/Runs.vue'));
const p9RunsModel = read(join(SRC, 'aurora/runs.ts'));
const p9Schedules = read(join(SRC, 'aurora/views/Schedules.vue'));
const p9Schedule = read(join(SRC, 'aurora/views/Schedule.vue'));
const p9Prefer = read(join(SRC, 'aurora/views/PreferIp.vue'));
const p9Probes = read(join(SRC, 'aurora/views/Probes.vue'));
const p9Avail = read(join(SRC, 'aurora/views/Availability.vue'));
const p9Analytics = read(join(SRC, 'aurora/views/Analytics.vue'));

check('Tasks 首屏镜像骨架：结论带（图标 / 标题 / 3 项统计）+ 8 行 8 列表格（勾选 / 图标 / 名称 / 目标 / 调度 / 心跳 / 7 天格 / 状态 / 操作）+ 类型计数，刷新 AButton loading，按目标视图 3 组 × 3 行骨架',
  p9Tasks.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p9Tasks.includes('class="tk-brief tk-brief--mirror"') && p9Tasks.includes('class="sk-b tk-m-bico"') && p9Tasks.includes('v-for="n in 3"') &&
  p9Tasks.includes('class="dtable fixed tk-table tk-mtable"') && p9Tasks.includes('v-for="n in 8"') &&
  ['tk-m-check', 'tk-m-dot', 'tk-m-name', 'tk-m-chip', 'tk-m-sub', 'tk-m-pulse-t', 'tk-m-beat', 'tk-m-state', 'tk-m-act'].every((c) => p9Tasks.includes(c)) &&
  p9Tasks.includes('class="sk-b tk-m-kindcount"') &&
  p9Tasks.includes('class="card tk-group tk-group--mirror"') && p9Tasks.includes('tk-m-gava') && p9Tasks.includes('tk-grow--mirror') &&
  p9Tasks.includes('<AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新</AButton>'));

check('Tasks 加载分级：首次失败错误态可重试不误显空态；刷新保留旧表格 + 进度条 + toast；任一类任务接口失败即抛错不静默丢列表',
  p9Tasks.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p9Tasks.includes('const loadFailed = computed(() => loadError.value && !tasks.value.length && !firstLoading.value)') &&
  p9Tasks.includes('class="card empty-state tk-loaderr"') && p9Tasks.includes('任务数据加载失败') && p9Tasks.includes('>重新加载</AButton>') &&
  p9Tasks.includes('if (inflight.value) return') &&
  p9Tasks.includes('if (!loadedOnce.value) loadError.value = false') &&
  p9Tasks.includes("toast.error('刷新失败，当前显示的是上一次的任务列表')") &&
  p9TasksModel.includes('failed += 1') && p9TasksModel.includes("if (failed) throw new Error('任务数据加载失败')"));

check('Tasks 操作反馈：行内立即运行 / 启停独立 is-busy + disabled，批量启停 AButton loading 互锁，抽屉底栏 AButton + 运行 loading，flash 计时器清理',
  p9Tasks.includes('const running = ref(\'\')') && p9Tasks.includes('const toggling = ref(\'\')') && p9Tasks.includes('const bulkAct = ref<\'\' | \'on\' | \'off\'>(\'\')') &&
  p9Tasks.includes(':class="{ \'is-busy\': running === t.key }"') && p9Tasks.includes(':class="{ \'is-busy\': toggling === t.key }"') &&
  p9Tasks.includes(':loading="bulkAct === \'on\'"') && p9Tasks.includes('if (bulkAct.value) return') &&
  p9Tasks.includes('if (running.value || toggling.value === t.key) return') && p9Tasks.includes('if (toggling.value || running.value === t.key) return') &&
  p9Tasks.includes(':loading="running === selected.key"') &&
  p9Tasks.includes('if (flashTimer) window.clearTimeout(flashTimer)') &&
  p9Tasks.includes('await load(true, true);'));

check('Runs 首屏镜像骨架：KPI 4 格（值 / 说明）+ 5 行运行行骨架（时间 / 状态点 / 标题副文 / 进度条 / 耗时 / 状态胶囊），刷新 AButton loading；首次失败错误态，刷新保留旧列表 toast',
  p9Runs.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p9Runs.includes('class="sk-b run-m-kpi"') && p9Runs.includes('class="sk-b run-m-kpi-d"') &&
  p9Runs.includes('class="runs-loading"') && p9Runs.includes('v-for="n in 5"') && p9Runs.includes('runs-card--mirror') &&
  ['run-m-time', 'run-m-mark', 'run-m-title', 'run-m-sub', 'run-m-bar', 'run-m-dur', 'run-m-status'].every((c) => p9Runs.includes(c)) &&
  p9Runs.includes('<AButton :loading="loading" @click="load(false, true)">') &&
  p9Runs.includes('class="empty-state runs-loaderr"') && p9Runs.includes('运行记录加载失败') &&
  p9Runs.includes('if (!loadedOnce.value) loadError.value = false') &&
  p9Runs.includes("toast.error('刷新失败，当前显示的是上一次的运行记录')") &&
  p9RunsModel.includes("res.msg || '运行记录加载失败'"));

check('Runs 重跑与刷新提示：重跑按钮 AButton loading，提交后显示新作业横幅（含作业号 / 已出现在列表顶部）+ 列表高亮行，可立即刷新；自动定时刷新并清理计时器',
  p9Runs.includes('const freshJob = ref<number | null>(null)') &&
  p9Runs.includes('class="runs-fresh"') && p9Runs.includes('新作业 <b class="mono">#{{ freshJob }}</b> 已提交') &&
  p9Runs.includes('刷新列表') && p9Runs.includes(':class="{ \'run-fresh\': freshJob === r.id }"') &&
  p9Runs.includes(':loading="retrying"') && p9Runs.includes('const newId = await retryRun(r.id)') &&
  p9Runs.includes('freshJob.value = newId || -1') && p9Runs.includes('freshSeen.value = true') &&
  p9Runs.includes('async function refreshFresh()') && p9Runs.includes('if (freshTimer) window.clearTimeout(freshTimer)') &&
  p9Runs.includes('toast.ok(`已重新提交为作业${label}，稍后会自动出现在列表顶部`)'));

check('Schedules 镜像骨架：结论带 + KPI 4 格 + 未来 7 天议程 7 列 + 5 行计划骨架 + 侧栏三卡骨架；错误态 / 刷新保留 / 全局 toast（移除本地 sc-toast）',
  p9Schedules.includes('<TopProgress :active="loading && loaded" />') &&
  p9Schedules.includes('class="sc-brief sc-brief--mirror"') && p9Schedules.includes('class="sk-b sc-m-bico"') &&
  p9Schedules.includes('class="sk-b sc-m-kpi"') && p9Schedules.includes('class="sk-b sc-m-kpid"') &&
  p9Schedules.includes('class="card sc-agenda sc-agenda--mirror"') && p9Schedules.includes('sc-m-slotrow') &&
  p9Schedules.includes('class="sc-item sc-item--mirror"') && ['sc-m-time', 'sc-m-name', 'sc-m-plan', 'sc-m-state'].every((c) => p9Schedules.includes(c)) &&
  p9Schedules.includes('sc-card--mirror') && p9Schedules.includes('sc-m-siderow') &&
  p9Schedules.includes('class="empty-state sc-loaderr"') && p9Schedules.includes('定时策略加载失败') &&
  p9Schedules.includes("import { toast as appToast } from '../toast'") &&
  !p9Schedules.includes('sc-toast') && p9Schedules.includes("appToast.error('刷新失败，当前显示的是上一次的定时策略')"));

check('Schedules 操作反馈：启停独立 toggling loading，抽屉 / 立即执行弹窗 / 删除确认 / 编辑表单底栏全 AButton loading 防重，表单域名加载失败行内提示',
  p9Schedules.includes('const toggling = ref<number | null>(null)') &&
  p9Schedules.includes(':loading="toggling === sel.id"') && p9Schedules.includes('if (saving.value || toggling.value !== null) return') &&
  p9Schedules.includes('<AButton variant="primary" :loading="saving" :disabled="saving" @click="doRun">现在执行</AButton>') &&
  p9Schedules.includes('<AButton variant="danger" :loading="saving" :disabled="saving" @click="doDelete">删除计划</AButton>') &&
  p9Schedules.includes('<AButton variant="primary" :loading="saving" :disabled="saving" @click="save">') &&
  p9Schedules.includes('class="sc-err" style="margin: 0 0 10px">{{ domainsError }}') &&
  p9Schedules.includes('if (inflight.value) return'));

check('Schedule 调度日历：月视图 42 格 / 周视图 5×7 镜像骨架与 KPI 骨架，加载中不显示误导性日侧栏与 0 计数；视图切换直接用已有数据不闪骨架，刷新保留 + toast + 错误态',
  p9Schedule.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p9Schedule.includes('class="sk-b cal-m-kpi"') && p9Schedule.includes('class="sk-b cal-m-kpid"') &&
  p9Schedule.includes('class="cal-body cal-mgrid"') && p9Schedule.includes('v-for="i in 42"') &&
  p9Schedule.includes('class="cal-cell cal-cell--mirror"') && p9Schedule.includes('cal-m-ev') &&
  p9Schedule.includes('class="week-matrix week-matrix--mirror"') && p9Schedule.includes('class="sk-b cal-m-slot"') &&
  p9Schedule.includes('view === \'month\' && !firstLoading && !loadFailed') &&
  p9Schedule.includes('正在加载调度数据…') &&
  p9Schedule.includes('class="empty-state cal-loaderr"') && p9Schedule.includes('调度日历加载失败') &&
  p9Schedule.includes("toast.error('刷新失败，当前显示的是上一次的调度日历')") &&
  p9Schedule.includes('if (inflight.value) return') &&
  p9Schedule.includes('if (tasks.value.length) slots.value = expandSlots(tasks.value, r.from, r.to)'));

check('Schedule 按钮反馈：刷新 / 立即运行 / 启停 / 批量改时间全部 AButton loading 防重，bulkTarget 独立标记，焦点弹窗与批量条按钮 busy',
  p9Schedule.includes('<AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新</AButton>') &&
  p9Schedule.includes('const toggling = ref(false)') && p9Schedule.includes('const bulkTarget = ref<boolean | null>(null)') &&
  p9Schedule.includes(':loading="bulkTarget === true"') && p9Schedule.includes(':loading="bulkTarget === false"') &&
  p9Schedule.includes('if (bulkBusy.value || !picked.value.size) return') &&
  p9Schedule.includes('if (toggling.value || running.value) return') &&
  p9Schedule.includes(':loading="running" :disabled="running || toggling"') &&
  p9Schedule.includes(':loading="toggling"') &&
  p9Schedule.includes('if (running.value || toggling.value) return;'));

check('PreferIp 镜像骨架：结论带 + KPI 4 格 + 4 张任务卡（名称 / 4 标签 / 两行参数 / 状态）+ 侧栏三卡骨架；错误态 / 刷新保留 / 全局 toast（移除本地 op-toast）',
  p9Prefer.includes('<TopProgress :active="loading && loaded" />') &&
  p9Prefer.includes('class="op-brief op-brief--mirror"') && p9Prefer.includes('class="sk-b op-m-bico"') &&
  p9Prefer.includes('class="sk-b op-m-kpi"') && p9Prefer.includes('class="sk-b op-m-kpid"') &&
  p9Prefer.includes('class="op-item op-item--mirror"') && ['op-m-name', 'op-m-chip', 'op-m-v', 'op-m-state'].every((c) => p9Prefer.includes(c)) &&
  p9Prefer.includes('op-card--mirror') && p9Prefer.includes('op-m-siderow') &&
  p9Prefer.includes('class="empty-state op-loaderr"') && p9Prefer.includes('优选任务加载失败') &&
  p9Prefer.includes("import { toast as appToast } from '../toast'") &&
  !p9Prefer.includes('op-toast') && p9Prefer.includes("appToast.error('刷新失败，当前显示的是上一次的优选任务')"));

check('PreferIp 操作反馈：立即执行 / 启停独立 actBusy，余额查询 querying loading，新建 / 设置保存底栏 AButton loading，接口 code 非 0 不误报成功',
  p9Prefer.includes('const actBusy = ref<\'run\' | \'toggle\' | null>(null)') && p9Prefer.includes('const querying = ref(false)') &&
  p9Prefer.includes(':loading="actBusy === \'run\'"') && p9Prefer.includes(':loading="actBusy === \'toggle\'"') &&
  p9Prefer.includes('if (actBusy.value || busy.value) return') &&
  p9Prefer.includes(':loading="querying"') &&
  p9Prefer.includes('<AButton variant="primary" :loading="busy" :disabled="busy" @click="save">') &&
  p9Prefer.includes(':loading="busy" :disabled="busy || querying" @click="saveSettings"') &&
  p9Prefer.includes("if (res?.code !== 0) throw" ) === false &&
  p9Prefer.includes("appToast.error(res?.msg || '执行失败')") &&
  p9Prefer.includes('if (inflight.value) return'));

check('Probes 解析容灾：结论带 / KPI / 策略行骨架 + 抽屉执行记录 3 行镜像骨架与失败重试，刷新保留 / 错误态 / 全局 toast（移除本地 pb-toast）',
  p9Probes.includes('<TopProgress :active="loading && loaded" />') &&
  p9Probes.includes('class="pb-brief pb-brief--mirror"') && p9Probes.includes('class="sk-b pb-m-bico"') &&
  p9Probes.includes('class="sk-b pb-m-kpi"') && p9Probes.includes('class="sk-b pb-m-kpid"') &&
  p9Probes.includes('class="pb-item pb-item--mirror"') && ['pb-m-name', 'pb-m-dot', 'pb-m-verdict', 'pb-m-when'].every((c) => p9Probes.includes(c)) &&
  p9Probes.includes('class="pb-timeline pb-mirror-logs"') && p9Probes.includes('v-for="n in 3"') && p9Probes.includes('pb-m-logline') &&
  p9Probes.includes('class="pb-logerr"') && p9Probes.includes('执行记录读取失败') && p9Probes.includes('retryLogs') &&
  p9Probes.includes('class="empty-state pb-loaderr"') && p9Probes.includes('容灾策略加载失败') &&
  p9Probes.includes("import { toast as appToast } from '../toast'") && !p9Probes.includes('pb-toast') &&
  p9Probes.includes('if (inflight.value) return') && p9Probes.includes("appToast.error('刷新失败，当前显示的是上一次的容灾策略')"));

check('Probes 操作反馈：立即检测 probing / 启停 toggling 独立 busy 互锁 AButton loading，探测轮询 catch 兜底，删除 / 表单保存防重',
  p9Probes.includes('const toggling = ref(false)') &&
  p9Probes.includes('<AButton size="sm" :loading="probing" :disabled="probing || toggling" @click="runTask(sel)">') &&
  p9Probes.includes(':loading="toggling" :disabled="probing || toggling" @click="toggleTask(sel)"') &&
  p9Probes.includes('if (probing.value || toggling.value) return') &&
  p9Probes.includes('appToast.ok(`已检测「${fqdnOf(t)}」，结果已刷新`)') &&
  p9Probes.includes('appToast.error(e?.message || \'检测失败\')') &&
  p9Probes.includes('<AButton variant="primary" :loading="saving" :disabled="saving" @click="saveForm">') &&
  p9Probes.includes('if (saving.value) return'));

check('Availability 可用性：KPI 4 格（含可用率条）+ 5 行线路矩阵镜像骨架（任务 / 期望 / 3 线路 / 24 轮 / 可用率），刷新保留 / 错误态；立即拨测与全部拨测 AButton loading + 拨测中 x/y 进度 + 失败兜底',
  p9Avail.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p9Avail.includes('class="sk-b av-m-kpi"') && p9Avail.includes('class="sk-b av-m-kpid"') &&
  p9Avail.includes('class="card mx-card av-mxcard"') && p9Avail.includes('v-for="i in 5"') && p9Avail.includes('class="mx-row mx-row--mirror"') &&
  ['av-m-name', 'av-m-exval', 'av-m-lv', 'av-m-histdot', 'av-m-upv'].every((c) => p9Avail.includes(c)) &&
  p9Avail.includes('class="empty-state av-loaderr"') && p9Avail.includes('可用性拨测数据加载失败') &&
  p9Avail.includes('if (inflight.value) return') && p9Avail.includes("toast.error('刷新失败，当前显示的是上一次的可用性数据')") &&
  p9Avail.includes('class="av-progress" role="status"') &&
  p9Avail.includes('<AButton variant="primary" :loading="probingAll"') &&
  p9Avail.includes('<AButton variant="primary" :loading="probing" :disabled="probing" @click="probe(sel)">') &&
  p9Avail.includes('catch (e: any) {') && p9Avail.includes("toast.error(e?.message || '拨测失败')") &&
  p9Avail.includes('type="button"') === false);

check('Analytics 流量分析：镜像骨架与真实尺寸一致（主图 :style chartH、圆环 donutSize、3 榜 5 行），切换服务商保留 KPI 并禁用导出 + 进度条，刷新失败保留旧图表横幅提示，空态文案统一',
  p9Analytics.includes('<TopProgress :active="(loading || detailLoading) && !!overview" />') &&
  p9Analytics.includes(':style="{ height: chartH + \'px\' }"') && p9Analytics.includes('class="sk-b ch-m-plot"') && p9Analytics.includes('ch-m-axis') &&
  p9Analytics.includes(':style="{ width: donutSize + \'px\', height: donutSize + \'px\' }"') &&
  p9Analytics.includes('class="list-mirror"') && p9Analytics.includes('class="sk-b list-m-row"') &&
  p9Analytics.includes('class="src src--mirror"') && p9Analytics.includes('class="src-scroll" aria-busy="true"') &&
  p9Analytics.includes('const firstLoading = computed(() => loading.value && !overview.value && !loadError.value)') &&
  p9Analytics.includes('const loadFailed = computed(() => !!loadError.value && !overview.value && !loading.value)') &&
  p9Analytics.includes('const detailFirst = computed(() => (detailLoading.value || loading.value) && !detail.value && !detailError.value)') &&
  p9Analytics.includes('class="card empty-state tr-loaderr"') && p9Analytics.includes('统计数据加载失败') &&
  p9Analytics.includes('if (hadData) {') && p9Analytics.includes('loadError.value = msg;') &&
  p9Analytics.includes('暂无可展示的统计数据') && p9Analytics.includes('暂无可切换的服务商') &&
  p9Analytics.includes('暂无可展示的 Top 数据') && p9Analytics.includes('暂无可展示的响应码数据') &&
  p9Analytics.includes("if (route === provider.value || detailLoading.value) return") &&
  p9Analytics.includes('<AButton :loading="loading || detailLoading" :disabled="detailLoading" @click="load(true)">') &&
  p9Analytics.includes(':disabled="!detail || detailLoading" @click="exportCsv"'));

check('Analytics 保留既有口径断言：缺失指标写「不提供」、缓存只含汇总指标仍保留，图表骨架在 390 窄屏按 chartH/donutSize 响应',
  p9Analytics.includes('当前数据源不提供') && p9Analytics.includes('统计缓存只含汇总指标') &&
  p9Analytics.includes('const chartH = computed(() => (vw.value < 520 ? 210 : vw.value < 900 ? 240 : 296))') &&
  p9Analytics.includes('const donutSize = computed(() => (vw.value < 520 ? 132 : 152))') &&
  p9Analytics.includes('ch-mirror') && p9Analytics.includes('codes-mirror'));

let p9PolishOut = '';
let p9PolishOk = true;
try {
  p9PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p9PolishOk = false;
  p9PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 9 收缩旧骨架登记表 11 套（ch-skeleton / codes-skeleton / list-skeleton / av-skeleton / op-skel / pb-skel / runs-skeleton / cal-skeleton / sk-cell / sc-skel / tk-skel），check:polish --strict 实跑通过',
  ['ch-skeleton', 'codes-skeleton', 'list-skeleton', 'av-skeleton', 'op-skel', 'pb-skel', 'runs-skeleton', 'cal-skeleton', 'sk-cell', 'sc-skel', 'tk-skel'].every((c) => !polishScript.includes(`'${c}'`)) &&
  p9PolishOk && p9PolishOut.includes('未登记 0 套') && p9PolishOut.includes('文案孤立缩写：0 处') && p9PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'),
  p9PolishOk ? '' : p9PolishOut);


console.log('\n\x1b[1m31. 稳定性与应急域：Alerts / OnCall / Incidents / Retries（阶段 10）\x1b[0m');

const p10Alerts = read(join(SRC, 'aurora/views/Alerts.vue'));
const p10OnCall = read(join(SRC, 'aurora/views/OnCall.vue'));
const p10Incidents = read(join(SRC, 'aurora/views/Incidents.vue'));
const p10Retries = read(join(SRC, 'aurora/views/Retries.vue'));

check('Alerts 镜像骨架与加载分级：结论带 + KPI 4 格 + 24 柱节奏 + 4 条告警条目（严重度 / 标题 / 摘要 / 元信息 / 操作）+ 侧栏 3 卡，首次失败错误态可重试，刷新保留旧列表 + toast + 进度条',
  p10Alerts.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p10Alerts.includes('class="al-brief al-brief--mirror"') && p10Alerts.includes('class="sk-b al-m-bico"') &&
  p10Alerts.includes('class="sk-b al-m-kpi"') && p10Alerts.includes('class="sk-b al-m-kpid"') &&
  p10Alerts.includes('class="al-bars al-bars--mirror"') && p10Alerts.includes('v-for="n in 24"') &&
  p10Alerts.includes('class="al-item al-item--mirror"') && ['al-m-sev', 'al-m-title', 'al-m-sum', 'al-m-meta', 'al-m-act'].every((c) => p10Alerts.includes(c)) &&
  p10Alerts.includes('class="card al-sidecard al-sidecard--mirror"') && p10Alerts.includes('class="sk-b al-m-sidea"') &&
  p10Alerts.includes('class="card empty-state al-loaderr"') && p10Alerts.includes('告警数据加载失败') &&
  p10Alerts.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p10Alerts.includes('const loadFailed = computed(() => loadError.value && !alerts.value.length && !firstLoading.value)') &&
  p10Alerts.includes('if (inflight.value) return') && p10Alerts.includes('if (!loadedOnce.value) loadError.value = false') &&
  p10Alerts.includes("import { toast as appToast } from '../toast'") && !p10Alerts.includes('al-toast') &&
  p10Alerts.includes("appToast.error('刷新失败，当前显示的是上一次的告警列表')"));

check('Alerts 操作反馈：认领 / 静默 / 关单 / 升级 / 规则独立 busy，确认按钮 AButton loading，提示带告警或规则标题；详情抽屉打开后台同步并显示同步指示',
  p10Alerts.includes('const ackBusy = ref<number | null>(null)') && p10Alerts.includes('const silenceBusy = ref(false)') &&
  p10Alerts.includes('const closeBusy = ref(false)') && p10Alerts.includes('const escalateBusy = ref(false)') &&
  p10Alerts.includes('const ruleBusy = ref<number | null>(null)') && p10Alerts.includes('const extendBusy = ref<number | null>(null)') &&
  p10Alerts.includes(':loading="ackBusy === cur.id"') && p10Alerts.includes(':loading="silenceBusy"') &&
  p10Alerts.includes(':loading="closeBusy"') && p10Alerts.includes(':loading="escalateBusy"') &&
  p10Alerts.includes("'is-busy': ruleBusy === r.id") && p10Alerts.includes("'is-busy': extendBusy === s.id") &&
  p10Alerts.includes('async function postAction(') && p10Alerts.includes('if (ackBusy.value !== null) return') &&
  p10Alerts.includes('已认领「${a.title}」') && p10Alerts.includes('已关闭「${f.alert.title}」，恢复记录里能查到') &&
  p10Alerts.includes('已静默「${f.alert.title}」${f.minutes} 分钟，期间仍会记录') &&
  p10Alerts.includes('规则「${r.name}」已停用，告警会按原样推送') &&
  p10Alerts.includes('class="al-detail-sync"') && p10Alerts.includes('正在同步这条告警的最新状态…') &&
  p10Alerts.includes('async function syncDetail()') && p10Alerts.includes('function openDetail(a: Alert) {') && p10Alerts.includes('syncDetail();'));

check('OnCall 镜像骨架与加载分级：结论带 + KPI 4 格 + 在班卡 + 7 天头 × 21 格周班表 + 3 条交接 + 侧栏 4 卡 + 3 条动作记录；首次失败错误态可重试，刷新保留班表不闪骨架 + toast',
  p10OnCall.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p10OnCall.includes('class="oc-brief oc-brief--mirror"') && p10OnCall.includes('class="sk-b oc-m-bico"') &&
  p10OnCall.includes('class="sk-b oc-m-kpi"') && p10OnCall.includes('class="sk-b oc-m-kpid"') &&
  p10OnCall.includes('class="oc-card oc-duty oc-duty--mirror"') && p10OnCall.includes('class="sk-b oc-m-ava"') && p10OnCall.includes('class="sk-b oc-m-progress"') &&
  p10OnCall.includes('class="oc-card oc-week oc-week--mirror"') && p10OnCall.includes('class="sk-b oc-m-daylab"') &&
  p10OnCall.includes('class="oc-cell oc-cell--mirror"') && p10OnCall.includes('class="oc-hitem oc-hitem--mirror"') &&
  p10OnCall.includes('class="oc-card oc-card--mirror"') && p10OnCall.includes('class="oc-his oc-his--mirror"') &&
  p10OnCall.includes('class="card empty-state oc-loaderr"') && p10OnCall.includes('值班与交接数据加载失败') &&
  p10OnCall.includes('if (inflight.value) return') && p10OnCall.includes('if (!loadedOnce.value) loadError.value = false') &&
  p10OnCall.includes("import { toast as appToast } from '../toast'") && !p10OnCall.includes('oc-toast') &&
  p10OnCall.includes("appToast.error('刷新失败，当前显示的是上一次的排班与告警')"));

check('OnCall 操作反馈：排班 / 换班 / 静默 / 升级弹窗底栏 AButton loading，催办与延长静默独立 busy 防重，提示带日期 / 对象 / 接收人',
  p10OnCall.includes('const extendBusy = ref<number | null>(null)') && p10OnCall.includes('if (busy.value) return;') &&
  p10OnCall.includes(':loading="busy === h.id"') && p10OnCall.includes(':disabled="busy !== 0"') &&
  p10OnCall.includes(':loading="acting" :disabled="acting" @click="doSwap"') &&
  p10OnCall.includes(':loading="acting" :disabled="acting" @click="doSilence"') &&
  p10OnCall.includes(':loading="acting" :disabled="acting || !escalateTo" @click="doEscalate"') &&
  p10OnCall.includes(':loading="acting" :disabled="acting || !shiftDraft.username" @click="saveShift"') &&
  p10OnCall.includes(':loading="extendBusy === s.id"') && p10OnCall.includes('if (acting.value) return;') &&
  p10OnCall.includes('if (extendBusy.value !== null) return;') &&
  p10OnCall.includes('已保存排班：${day} · ${who}') && p10OnCall.includes('已换班：${day} 与 ${withWho} 互换') &&
  p10OnCall.includes('已静默「${target}」${minutes} 分钟，期间告警仍会记录') && p10OnCall.includes('已将「${item.title}」升级给 ${to}') &&
  p10OnCall.includes('已催办 ${h.to}：「${h.title}」第 ${h.nags} 次') && p10OnCall.includes('已把「${s.target}」的静默延长 30 分钟'));

check('Incidents 镜像骨架与加载分级：结论带 + KPI 4 格 + 左列 3 条事故 + 右侧详情骨架（标题 / 阶段轴 3 段 / 3 条时间线 / 复盘块）；首次失败错误态可重试，刷新保留列表与详情 + toast',
  p10Incidents.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p10Incidents.includes('class="in-brief in-brief--mirror"') && p10Incidents.includes('class="sk-b in-m-bico"') &&
  p10Incidents.includes('class="sk-b in-m-kpi"') && p10Incidents.includes('class="sk-b in-m-kpid"') &&
  p10Incidents.includes('class="in-item in-item--mirror"') && ['in-m-sev', 'in-m-title', 'in-m-meta', 'in-m-bar', 'in-m-state'].every((c) => p10Incidents.includes(c)) &&
  p10Incidents.includes('class="in-dhead in-dhead--mirror"') && p10Incidents.includes('class="sk-b in-m-dtitle"') &&
  p10Incidents.includes('class="in-tl-row"') && p10Incidents.includes('v-for="n in 3"') && p10Incidents.includes('class="sk-b in-m-block"') &&
  p10Incidents.includes('class="empty-state in-loaderr"') && p10Incidents.includes('事故数据加载失败') &&
  p10Incidents.includes('if (inflight.value) return') && p10Incidents.includes('if (!loadedOnce.value) loadError.value = false') &&
  p10Incidents.includes("import { toast as appToast } from '../toast'") && !p10Incidents.includes('in-toast') && !p10Incidents.includes('in-skel') &&
  p10Incidents.includes("appToast.error('刷新失败，当前显示的是上一次的事故列表')"));

check('Incidents 操作反馈：状态推进 / 保存复盘 / 新增与改期行动项 / 记录事故独立 busy，行动项开关 is-busy 禁用，连点防重，提示带事故编号或行动项文本',
  p10Incidents.includes('const createBusy = ref(false)') && p10Incidents.includes('const reviewBusy = ref(false)') &&
  p10Incidents.includes('const advanceBusy = ref(false)') && p10Incidents.includes('const addBusy = ref(false)') &&
  p10Incidents.includes('const dueBusy = ref(false)') && p10Incidents.includes('const cycleBusy = ref<number | null>(null)') &&
  p10Incidents.includes(':loading="advanceBusy"') && p10Incidents.includes(':loading="reviewBusy"') &&
  p10Incidents.includes(':loading="createBusy"') && p10Incidents.includes(':loading="addBusy"') &&
  p10Incidents.includes(':loading="dueBusy"') && p10Incidents.includes(":class=\"[a.state, { 'is-busy': cycleBusy === a.id }]\"") &&
  p10Incidents.includes('if (!cur.value || cycleBusy.value !== null) return') && p10Incidents.includes('if (createBusy.value) return') &&
  p10Incidents.includes('if (!cur.value || addBusy.value) return') && p10Incidents.includes('if (!cur.value || reviewBusy.value) return') &&
  p10Incidents.includes('if (!cur.value || advanceBusy.value) return') && p10Incidents.includes('if (!cur.value || !dueFor.value || dueBusy.value) return') &&
  p10Incidents.includes('已为 ${code} 添加改进项「${text}」') && p10Incidents.includes('已保存 ${code} 的复盘') &&
  p10Incidents.includes('已把「${title}」推进到「${nextText}」') && p10Incidents.includes('已标记为「${ACTION_META[next].label}」') &&
  p10Incidents.includes('已把「${action.text}」改期到 ${day} 天内'));

check('Retries 镜像骨架与加载分级：结论带 + KPI 4 格 + 6 类失败行 + 3 条队列 + 2 张策略卡 + 5 行效果图 + 3 条案例；首次失败错误态可重试，刷新保留旧数据 + toast',
  p10Retries.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p10Retries.includes('class="rt-brief rt-brief--mirror"') && p10Retries.includes('class="sk-b rt-m-bico"') &&
  p10Retries.includes('class="sk-b rt-m-kpi"') && p10Retries.includes('class="sk-b rt-m-kpid"') &&
  p10Retries.includes('class="card rt-tax rt-tax--mirror"') && p10Retries.includes('v-for="n in 6"') && p10Retries.includes('class="rt-row rt-row--mirror"') &&
  p10Retries.includes('class="card rt-queue rt-queue--mirror"') && p10Retries.includes('class="rt-q rt-q--mirror"') &&
  p10Retries.includes('class="rt-policy rt-policy--mirror"') && p10Retries.includes('class="rt-erow rt-erow--mirror"') &&
  p10Retries.includes('class="rt-case rt-case--mirror"') &&
  p10Retries.includes('class="card empty-state rt-loaderr"') && p10Retries.includes('重试策略与队列加载失败') &&
  p10Retries.includes('if (inflight.value) return') && p10Retries.includes('if (!loadedOnce.value) loadError.value = false') &&
  p10Retries.includes("import { toast as appToast } from '../toast'") && !p10Retries.includes('rt-toast') &&
  p10Retries.includes("appToast.error('刷新失败，当前显示的是上一次的重试策略与队列')"));

check('Retries 操作反馈：队列立即重试 / 放弃 AButton loading 与独立标记防重，策略启停 is-busy、保存删除抽屉确认框 loading，提示带任务或策略名',
  p10Retries.includes("const actingAct = ref<'' | 'now' | 'drop'>('')") && p10Retries.includes('const toggleBusy = ref<number | null>(null)') &&
  p10Retries.includes(":loading=\"acting === q.id && actingAct === 'now'\"") && p10Retries.includes(":loading=\"acting === q.id && actingAct === 'drop'\"") &&
  p10Retries.includes('if (acting.value) return;') && p10Retries.includes("'is-busy': toggleBusy === p.id") &&
  p10Retries.includes('if (toggleBusy.value !== null) return') && p10Retries.includes('if (saving.value) return') &&
  p10Retries.includes(':loading="saving" :disabled="saving" @click="savePolicy"') && p10Retries.includes(':disabled="saving"\n          @click="askDelete(form.id)"') &&
  p10Retries.includes('已立即重试「${q.taskTitle}」') && p10Retries.includes('已放弃「${q.taskTitle}」的下一次重试') &&
  p10Retries.includes("策略「${p.name}」已${next ? '启用' : '停用'}") && p10Retries.includes('已删除策略「${target.name}」') &&
  p10Retries.includes("已保存策略「${name}」") && p10Retries.includes('if (flashTimer) window.clearTimeout(flashTimer)'));

let p10PolishOut = '';
let p10PolishOk = true;
try {
  p10PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p10PolishOk = false;
  p10PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 10 收缩旧骨架登记表 2 套（al-skel / in-skel），check:polish --strict 实跑通过（未登记 0、孤立缩写 0、标签不一致 0）',
  polishScript.includes('阶段 10 收缩') && ['al-skel', 'in-skel'].every((c) => !polishScript.includes(`'${c}'`)) &&
  p10PolishOk && p10PolishOut.includes('未登记 0 套') && p10PolishOut.includes('文案孤立缩写：0 处') && p10PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'),
  p10PolishOk ? '' : p10PolishOut);


console.log('\n\x1b[1m32. 治理与集成域：Approvals / Sso / Directory / Integrations / Mcp / Notify / Graph（阶段 11）\x1b[0m');

const p11Approvals = read(join(SRC, 'aurora/views/Approvals.vue'));
const p11Sso = read(join(SRC, 'aurora/views/Sso.vue'));
const p11Directory = read(join(SRC, 'aurora/views/Directory.vue'));
const p11Integrations = read(join(SRC, 'aurora/views/Integrations.vue'));
const p11Mcp = read(join(SRC, 'aurora/views/Mcp.vue'));
const p11Notify = read(join(SRC, 'aurora/views/Notify.vue'));
const p11Graph = read(join(SRC, 'aurora/views/Graph.vue'));

check('Approvals 镜像骨架与加载分级：结论带 + KPI 4 格 + 2 条审批条目（风险 / 时钟 / 头像 / 操作）+ 自助 3 行 + 侧栏 2 卡 + 历史 3 行；首次失败错误态可重试，刷新保留旧队列 + 进度条 + toast，标签计数骨架期间隐藏',
  p11Approvals.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p11Approvals.includes('class="ap-brief ap-brief--mirror"') && p11Approvals.includes('class="sk-b ap-m-bico"') &&
  p11Approvals.includes('class="sk-b ap-m-kpi"') && p11Approvals.includes('class="sk-b ap-m-kpid"') &&
  p11Approvals.includes('class="ap-item ap-item--mirror"') && p11Approvals.includes('class="sk-b ap-m-clock"') &&
  p11Approvals.includes('class="sk-b ap-m-av"') && p11Approvals.includes('class="sk-b ap-m-act"') &&
  p11Approvals.includes('class="ap-self-row ap-self-row--mirror"') && p11Approvals.includes('ap-sidecard--mirror') &&
  p11Approvals.includes('class="ap-hist ap-hist--mirror"') && p11Approvals.includes('v-if="!firstLoading">{{ waitingMine.length }}') &&
  p11Approvals.includes('class="card empty-state ap-loaderr"') && p11Approvals.includes('审批数据加载失败') &&
  p11Approvals.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p11Approvals.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p11Approvals.includes('if (inflight.value) return') && p11Approvals.includes('if (!loadedOnce.value) loadError.value = false') &&
  p11Approvals.includes("import { toast as appToast } from '../toast'") && !p11Approvals.includes('ap-toast') && !p11Approvals.includes('ap-sk') &&
  p11Approvals.includes("appToast.error('刷新失败，当前显示的是上一次的审批队列')"));

check('Approvals 操作反馈：批准 / 驳回 / 执行 / 复核弹窗 AButton loading 防重，撤回 withdrawBusy、规则开关 ruleBusy is-busy，失败提示带变更标题或规则名，成功带结果',
  p11Approvals.includes('const withdrawBusy = ref<number | null>(null)') && p11Approvals.includes('const ruleBusy = ref<number | null>(null)') &&
  p11Approvals.includes(':loading="acting" :disabled="acting" @click="doApprove"') &&
  p11Approvals.includes(':loading="acting" :disabled="acting || note.trim().length < 8" @click="doReject"') &&
  p11Approvals.includes(':loading="acting" :disabled="acting" @click="doSubmit"') &&
  p11Approvals.includes(':loading="acting" :disabled="acting || !execPwd" @click="doExecute"') &&
  p11Approvals.includes(':loading="acting" :disabled="acting" @click="doReview"') &&
  p11Approvals.includes(':loading="withdrawBusy === detail.id"') && p11Approvals.includes('if (withdrawBusy.value !== null) return') &&
  p11Approvals.includes("'is-busy': ruleBusy === r.id") && p11Approvals.includes('if (ruleBusy.value !== null) return') &&
  p11Approvals.includes('if (!target.value || acting.value) return') &&
  p11Approvals.includes('批准「${t.title}」失败') && p11Approvals.includes('驳回「${t.title}」失败') &&
  p11Approvals.includes('执行「${t.title}」失败') && p11Approvals.includes('已通过「${t.title}」，进入执行窗口') &&
  p11Approvals.includes('审批规则「${r.name}」已启用') && p11Approvals.includes('已撤回申请「${a.no}」'));

check('Sso 镜像骨架与加载分级：KPI 4 格 + 左栏协议 3 卡 / 表单 / 映射规则 / 登录策略 + 右栏 4 卡；首次失败错误态可重试不显空表单，测试连接分步进度 + 保存 loading 防重，移除本地 toast',
  p11Sso.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p11Sso.includes('class="sso-grid sso-grid--mirror"') && p11Sso.includes('class="sk-b sso-m-kpi"') &&
  p11Sso.includes('class="proto proto--mirror"') && p11Sso.includes('class="sk-b sso-m-input"') &&
  p11Sso.includes('class="card sso-m-sidecard"') && p11Sso.includes('class="card empty-state sso-loaderr"') &&
  p11Sso.includes('单点登录配置加载失败') && p11Sso.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p11Sso.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p11Sso.includes('if (inflight.value) return') && p11Sso.includes('if (!loadedOnce.value) loadError.value = false') &&
  p11Sso.includes("import { toast as appToast } from '../toast'") && !p11Sso.includes('sso-toast') &&
  p11Sso.includes("appToast.error('刷新失败，当前显示的是上一次的 SSO 配置')") &&
  p11Sso.includes(':loading="testing"') && p11Sso.includes('class="sso-progress"') && p11Sso.includes('if (testing.value) return;') &&
  p11Sso.includes(':loading="saving"') && p11Sso.includes('if (saving.value) return;') &&
  p11Sso.includes('连接测试通过（${d.ms || 428} ms）') && p11Sso.includes('保存 SSO 配置失败'));

check('Directory 镜像骨架与加载分级：KPI 4 格 + 差异卡（tab / 工具行 / 3 行差异 / 底栏）+ 同步方式卡 + 侧栏 3 卡；首次失败错误态可重试，重新拉取保留旧差异 + 进度条，配置保存与应用的 busy 防重，提示带同步源名称',
  p11Directory.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p11Directory.includes('class="card dt-changes dt-changes--mirror"') && p11Directory.includes('class="dt-row dt-row--mirror"') &&
  p11Directory.includes('class="card dt-plan dt-plan--mirror"') && p11Directory.includes('class="card dt-m-sidecard"') &&
  p11Directory.includes('class="card empty-state dt-loaderr"') && p11Directory.includes('目录同步数据加载失败') &&
  p11Directory.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p11Directory.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p11Directory.includes('async function load(force = false): Promise<boolean>') && p11Directory.includes('if (!loadedOnce.value) loadError.value = false') &&
  p11Directory.includes("import { toast as appToast } from '../toast'") && !p11Directory.includes('dt-toast') &&
  p11Directory.includes('刷新目录差异失败') && p11Directory.includes('if (pulling.value) return;') &&
  p11Directory.includes('const ok = await load(true);') && p11Directory.includes('if (applying.value || !selected.value.size) return;') &&
  p11Directory.includes(':loading="applying"') && p11Directory.includes('if (cfgBusy.value) return;') && p11Directory.includes(':loading="cfgBusy"') &&
  p11Directory.includes('同步源「${cfg.name.trim() || \'未命名\'}」配置已保存') && p11Directory.includes('已应用 ${appliedN} 项目录变更'));

check('Integrations 镜像骨架与加载分级：KPI 4 格 + 4 张令牌卡 + 3 条变更留痕 + 旧版 Key 卡 + 作用域 4 行；首次失败错误态可重试，刷新保留旧令牌 + 进度条，保存 / 确认操作 AButton loading 防重，移除 it-toast 与未用 legacyBusy',
  p11Integrations.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p11Integrations.includes('class="tk tk--mirror"') && p11Integrations.includes('class="sk-b it-m-name"') &&
  p11Integrations.includes('class="cl-row cl-row--mirror"') && p11Integrations.includes('class="sc-row sc-row--mirror"') &&
  p11Integrations.includes('class="sk-b it-m-lgkey"') && p11Integrations.includes('class="card empty-state it-loaderr"') &&
  p11Integrations.includes('令牌与审计数据加载失败') && p11Integrations.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p11Integrations.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p11Integrations.includes('if (inflight.value) return') && p11Integrations.includes('if (!loadedOnce.value) loadError.value = false') &&
  p11Integrations.includes("import { toast as appToast } from '../toast'") && !p11Integrations.includes('it-toast') && !p11Integrations.includes('legacyBusy') &&
  p11Integrations.includes('刷新令牌与审计失败') &&
  p11Integrations.includes(':loading="formBusy"') && p11Integrations.includes('if (formBusy.value) return;') &&
  p11Integrations.includes(':loading="actBusy"') && p11Integrations.includes('if (!a || actBusy.value) return;') &&
  p11Integrations.includes('令牌「${name}」已保存') && p11Integrations.includes('请保存这串一次性密钥') &&
  p11Integrations.includes('${actTitle}${name ? `「${name}」` : \'\'}失败'));

check('Mcp 镜像骨架与加载分级：结论带 + KPI 4 格 + 2 组 × 2 张工具卡 + 侧栏 3 卡；首次失败错误态可重试，刷新保留旧工具 + 进度条，只读开关 / 测试 / 吊销 / 接入独立 busy 防重',
  p11Mcp.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p11Mcp.includes('class="mc-brief mc-brief--mirror"') && p11Mcp.includes('class="sk-b mc-m-kpi"') &&
  p11Mcp.includes('class="mc-tool mc-tool--mirror"') && p11Mcp.includes('class="sk-b mc-m-code"') &&
  p11Mcp.includes('class="card mc-card mc-card--mirror"') && p11Mcp.includes('class="card empty-state mc-loaderr"') &&
  p11Mcp.includes('MCP 接入数据加载失败') && p11Mcp.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p11Mcp.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p11Mcp.includes('if (inflight.value) return') && p11Mcp.includes('if (!loadedOnce.value) loadError.value = false') &&
  p11Mcp.includes("import { toast as appToast } from '../toast'") && !p11Mcp.includes('mc-toast') && !p11Mcp.includes('mc-skel') && !p11Mcp.includes('function flash(') &&
  p11Mcp.includes('刷新 MCP 数据失败') &&
  p11Mcp.includes('const roBusy = ref(false)') && p11Mcp.includes('const testBusy = ref(false)') &&
  p11Mcp.includes('const revokeBusy = ref(false)') && p11Mcp.includes('const addBusy = ref(false)') &&
  p11Mcp.includes('if (roBusy.value) return;') && p11Mcp.includes("'is-busy': roBusy") &&
  p11Mcp.includes(':loading="revokeBusy"') && p11Mcp.includes(':loading="testBusy"') && p11Mcp.includes(':loading="addBusy"') &&
  p11Mcp.includes('if (testBusy.value) return;') && p11Mcp.includes('已开启只读模式，写操作不再暴露给客户端') &&
  p11Mcp.includes('客户端「${c.name}」连通性正常') && p11Mcp.includes('吊销客户端「${c.name}」失败'));

check('Notify 镜像骨架与加载分级：KPI 4 格 + 4 张渠道卡（24 柱）+ 路由表 5 行 × 6 渠 + 移动端路由卡 + 发送记录 4 行 + 侧栏 3 卡；首次失败错误态可重试，刷新保留旧渠道 + 进度条，路由 / 测试 / 静默 / 重发独立 busy 防重',
  p11Notify.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p11Notify.includes('class="ch ch--mirror"') && p11Notify.includes('class="sk-b nt-m-hour"') &&
  p11Notify.includes('class="rt-wrap rt-wrap--mirror"') && p11Notify.includes('class="dl-row dl-row--mirror"') &&
  p11Notify.includes('class="card nt-m-card"') && p11Notify.includes('class="card empty-state nt-loaderr"') &&
  p11Notify.includes('通知渠道与发送记录加载失败') && p11Notify.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p11Notify.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p11Notify.includes('if (inflight.value) return') && p11Notify.includes('if (!loadedOnce.value) loadError.value = false') &&
  p11Notify.includes("import { toast as appToast } from '../toast'") && !p11Notify.includes('nt-toast') && !p11Notify.includes('.ch.sk') &&
  p11Notify.includes('刷新通知数据失败') && p11Notify.includes('class="sk-b nt-m-chip"') &&
  p11Notify.includes('const silBusy = ref(false)') && p11Notify.includes('if (!c.enabled || testState[c.key]?.busy) return;') &&
  p11Notify.includes('if (testingAll.value) return;') && p11Notify.includes('if (routeBusy.value) return;') &&
  p11Notify.includes('if (!data.value || silBusy.value) return;') && p11Notify.includes('if (resending.value) return;') &&
  p11Notify.includes("'is-busy': routeBusy === e.key + '|' + c.key") && p11Notify.includes(':loading="!!testState[c.key]?.busy"') &&
  p11Notify.includes("'is-busy': silBusy") && p11Notify.includes(':loading="!!testState[editing.key]?.busy"') &&
  p11Notify.includes('测试已送达') && p11Notify.includes('夜间静默已开启') && p11Notify.includes('更新「${eventLabel(ev)}」→ ${channelMeta(ch).short} 路由失败'));

check('Graph 镜像骨架与加载分级：KPI 4 格 + 画布 4 列 8 节点 + 洞察 3 卡 + 窄屏链路 3 条；首次失败错误态可重试，刷新保留旧画布 + 进度条 + toast，刷新失败不进入错误态',
  p11Graph.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p11Graph.includes('class="gr-canvas gr-canvas--mirror"') && p11Graph.includes('class="sk-b gr-m-node"') &&
  p11Graph.includes('class="gr-ins gr-ins--mirror"') && p11Graph.includes('class="gr-chain gr-chain--mirror"') &&
  p11Graph.includes('class="card empty-state gr-loaderr"') && p11Graph.includes('资产图谱加载失败') &&
  p11Graph.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p11Graph.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p11Graph.includes('async function load(force = false, silent = false)') && p11Graph.includes('if (inflight.value) return') &&
  p11Graph.includes('if (!loadedOnce.value) loadError.value = false') &&
  p11Graph.includes("import { toast as appToast } from '../toast'") && p11Graph.includes('刷新资产图谱失败') &&
  p11Graph.includes(':disabled="!layout.nodes.length || firstLoading || loadFailed"') && !p11Graph.includes('gr-loading'));

let p11PolishOut = '';
let p11PolishOk = true;
try {
  p11PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p11PolishOk = false;
  p11PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 11 收缩旧骨架登记表 3 套（ap-sk / ap-sk-b / mc-skel），check:polish --strict 实跑通过（未登记 0、孤立缩写 0、标签不一致 0）',
  polishScript.includes('阶段 11 收缩') && ['ap-sk', 'ap-sk-b', 'mc-skel'].every((c) => !polishScript.includes(`'${c}'`)) &&
  p11PolishOk && p11PolishOut.includes('未登记 0 套') && p11PolishOut.includes('文案孤立缩写：0 处') && p11PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'),
  p11PolishOk ? '' : p11PolishOut);

console.log('\n\x1b[1m33. 备份、审计与系统域：About / NotFound / Settings / Preferences / Audit / Users / AccountSecurity / Backup / Deploy / Chains / TaskEditModal（阶段 12）\x1b[0m');

const p12About = read(join(SRC, 'aurora/views/About.vue'));
const p12NotFound = read(join(SRC, 'aurora/views/NotFound.vue'));
const p12Settings = read(join(SRC, 'aurora/views/Settings.vue'));
const p12Prefs = read(join(SRC, 'aurora/views/Preferences.vue'));
const p12Audit = read(join(SRC, 'aurora/views/Audit.vue'));
const p12Users = read(join(SRC, 'aurora/views/Users.vue'));
const p12Security = read(join(SRC, 'aurora/views/AccountSecurity.vue'));
const p12Backup = read(join(SRC, 'aurora/views/Backup.vue'));
const p12Deploy = read(join(SRC, 'aurora/views/Deploy.vue'));
const p12Chains = read(join(SRC, 'aurora/views/Chains.vue'));
const p12TaskEdit = read(join(SRC, 'aurora/components/TaskEditModal.vue'));

check('About 镜像骨架与加载分级：KPI 4 格 + hero（版本行 / 说明 / 4 项事实）+ 更新检查卡 + 诊断信息 5 行 + 侧栏运行环境 6 行与资料 4 行；首次失败错误态可重试，检查更新 / 复制 / 导出走 AButton 与全局 toast，移除 ab-toast',
  p12About.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12About.includes('class="card ab-hero ab-hero--mirror"') && p12About.includes('class="sk-b ab-m-pre"') &&
  p12About.includes('class="ab-kv ab-kv--mirror"') && p12About.includes('class="ab-lk ab-lk--mirror"') &&
  p12About.includes('class="card empty-state ab-loaderr"') && p12About.includes('关于信息加载失败') &&
  p12About.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12About.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12About.includes('if (inflight.value) return;') && p12About.includes('if (!loadedOnce.value) loadError.value = false;') &&
  p12About.includes("import { toast as appToast } from '../toast'") && !p12About.includes('ab-toast') && !p12About.includes('toastTimer') &&
  p12About.includes(':loading="checkingUpdate"') &&
  p12About.includes("appToast.error(res?.msg || '检查更新失败')") &&
  p12About.includes("appToast.error(`刷新关于信息失败：${e?.message || '请稍后重试'}`)") &&
  p12About.includes("appToast.warn('浏览器不允许写入剪贴板，请手动选中')"));

check('NotFound 按钮与文案：三个出口迁到 AButton（回到总览 / 打开页面搜索 / 查看审计日志），复制路径按钮带禁用态与 aria-label、清理计时器，打开搜索给出全局提示',
  p12NotFound.includes('<AButton variant="primary" @click="go(\'/v2/overview\')">') &&
  p12NotFound.includes('<AButton @click="openSearch">') && p12NotFound.includes('打开页面搜索') &&
  p12NotFound.includes('<AButton variant="ghost" @click="go(\'/v2/audit\')">') && p12NotFound.includes('查看审计日志') &&
  p12NotFound.includes(':disabled="copied"') && p12NotFound.includes(':aria-label="copied ? \'路径已复制\' : \'复制请求路径\'"') &&
  p12NotFound.includes("toast.ok('请求路径已复制')") && p12NotFound.includes('window.clearTimeout(copyTimer)') &&
  p12NotFound.includes('onBeforeUnmount(() => window.clearTimeout(copyTimer))') &&
  p12NotFound.includes("toast.info('已打开页面搜索，输入页面名称或关键词')") &&
  p12NotFound.includes('function go(to: string)'));

check('Settings 镜像骨架与加载分级：KPI 4 格 + 9 项分组导航 + 搜索条 + 3 组参数卡（4/3/3 行标签 / 说明 / 键 / 控件）；首次失败错误态可重试，刷新保留旧参数 + 进度条 + toast，测试发送 / 保存条 / 确认弹窗 AButton loading，移除 st-toast',
  p12Settings.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12Settings.includes('class="st-nav st-nav--mirror"') && p12Settings.includes('v-for="n in 9" :key="n" class="sk-b st-m-nav"') &&
  p12Settings.includes('class="card st-group st-group--mirror"') && p12Settings.includes('class="st-row st-row--mirror"') &&
  p12Settings.includes('class="card empty-state st-loaderr"') && p12Settings.includes('系统参数加载失败') &&
  p12Settings.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12Settings.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12Settings.includes('async function load(force = false)') && p12Settings.includes('if (inflight.value) return;') &&
  p12Settings.includes('if (!loadedOnce.value) loadError.value = false;') &&
  p12Settings.includes("import { toast as appToast } from '../toast'") && !p12Settings.includes('st-toast') && !p12Settings.includes('toastTimer') &&
  p12Settings.includes("appToast.error(`刷新系统参数失败：${e?.message || '请稍后重试'}`)") &&
  p12Settings.includes('@click="load(true)"') && p12Settings.includes(':loading="testing === g.test"') &&
  p12Settings.includes(':loading="saving"') && p12Settings.includes('if (saving.value) return;') &&
  p12Settings.includes(':disabled="!confirmed || saving || (needPassword && !password)"') &&
  p12Settings.includes('appToast.ok(`系统参数已保存 ${items.length} 项，立即生效`)'));

check('Preferences 镜像骨架与加载分级：KPI 4 格 + 4 张设置卡（主题 3 卡 / 时区 4 行 / 预览 / 说明）+ 右栏预览 4 行与账户卡；首次失败错误态可重试，保存与撤销走 AButton loading 并防重入，移除 pf-toast',
  p12Prefs.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12Prefs.includes('class="theme pf-m-theme"') && p12Prefs.includes('class="sk-b pf-m-noteli"') &&
  p12Prefs.includes('class="card empty-state pf-loaderr"') && p12Prefs.includes('个人偏好加载失败') &&
  p12Prefs.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12Prefs.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12Prefs.includes('async function load()') && p12Prefs.includes('if (inflight.value) return;') &&
  p12Prefs.includes('if (!loadedOnce.value) loadError.value = false;') &&
  p12Prefs.includes("import { toast as appToast } from '../toast'") && !p12Prefs.includes('pf-toast') && !p12Prefs.includes('toastTimer') &&
  p12Prefs.includes('if (saving.value || !dirtyCount.value) return;') &&
  p12Prefs.includes(':loading="saving"') && p12Prefs.includes("appToast.ok('偏好已保存并同步到其他设备')") &&
  p12Prefs.includes("appToast.error(`保存偏好失败：${e?.message || '请稍后重试'}`)") &&
  p12Prefs.includes("appToast.error(`刷新个人偏好失败：${e?.message || '请稍后重试'}`)") &&
  p12Prefs.includes('window.clearTimeout(savedTipTimer);'));

check('Audit 镜像骨架与加载分级：KPI 4 格 + 日分隔 + 8 行时间轴 + 热力图 7×24 格 + 操作者 4 行 + 动作 6 行；首次失败错误态可重试，筛选 / 加载更多保留旧数据 + pendingReload，活跃度失败三卡可重试，移除 au-skeleton / sk-row / heat-skeleton',
  p12Audit.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12Audit.includes('class="au-day au-day--mirror"') && p12Audit.includes('class="au-row au-row--mirror"') &&
  p12Audit.includes('class="heat--mirror"') && p12Audit.includes('class="actor-row actor-row--mirror"') &&
  p12Audit.includes('class="act-row act-row--mirror"') && !p12Audit.includes('au-skeleton') && !p12Audit.includes('heat-skeleton') && !p12Audit.includes('sk-row') &&
  p12Audit.includes('class="card empty-state au-loaderr"') && p12Audit.includes('审计日志加载失败') &&
  p12Audit.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12Audit.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12Audit.includes('let pendingReload = false;') && p12Audit.includes('if (!more) pendingReload = true;') &&
  p12Audit.includes("import { toast as appToast } from '../toast'") &&
  p12Audit.includes("appToast.error(`刷新审计日志失败：${e?.message || '当前显示的是上一次的结果'}`)") &&
  p12Audit.includes("appToast.error(`加载更多审计日志失败：${e?.message || '请稍后重试'}`)") &&
  p12Audit.includes(':loading="loadingMore"') && p12Audit.includes('const activityError = ref(false)') &&
  p12Audit.includes('class="au-side-err"') && p12Audit.includes('活跃度数据读取失败') &&
  p12Audit.includes('onBeforeUnmount(() => clearTimeout(kwTimer))'));

check('Users 镜像骨架与加载分级：KPI 4 格 + 成员 5 行 + 角色 3 卡 + 权限矩阵 7 行，详情最近操作 3 行骨架；首次失败错误态可重试，邀请 / 角色 / 启停 AButton loading 与防重入，邀请复制与各写操作走全局 toast，移除 us-skeleton / sk-a / ud-recent-skeleton',
  p12Users.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12Users.includes('class="us-row us-row--mirror"') && p12Users.includes('class="rc rc--mirror"') &&
  p12Users.includes('class="mx-row--mirror"') && p12Users.includes('class="ur-row ur-row--mirror"') &&
  !p12Users.includes('us-skeleton') && !p12Users.includes('sk-a ') && !p12Users.includes('ud-recent-skeleton') &&
  p12Users.includes('class="card empty-state us-loaderr"') && p12Users.includes('用户与权限数据加载失败') &&
  p12Users.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12Users.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12Users.includes('async function load(force = false)') && p12Users.includes('if (inflight.value) return;') &&
  p12Users.includes('if (!loadedOnce.value) loadError.value = false;') &&
  p12Users.includes("import { toast as appToast } from '../toast'") &&
  p12Users.includes("appToast.error(`刷新用户与权限失败：${e?.message || '当前显示的是上一次的结果'}`)") &&
  p12Users.includes('if (!sel.value || saving.value) return;') && p12Users.includes(':loading="saving"') &&
  p12Users.includes(':variant="sel.status ? \'danger\' : \'default\'"') &&
  p12Users.includes('const recentError = ref(\'\')') && p12Users.includes('最近操作读取失败') &&
  p12Users.includes(':loading="inviting" :disabled="inviting" @click="submitInvite"') &&
  p12Users.includes("appToast.ok('邀请链接已复制')") &&
  p12Users.includes('window.clearTimeout(copiedTimer);') && p12Users.includes('onBeforeUnmount(() => window.clearTimeout(copiedTimer))'));

check('AccountSecurity 镜像骨架与加载分级：KPI 4 格 + 身份 / 二次验证 / 恢复码 10 格 / 设备与会话 / 评分 5 项 / 密码 / SSO / 登录历史 4 行；移除内置示例账号改为空结构，首次失败错误态可重试，确认框失败保留弹窗，绑定 / 关闭 / 改密 AButton loading 防重入，移除 ac-toast',
  p12Security.includes('function emptyAccount(): AccountSecurity') && p12Security.includes('const data = ref<AccountSecurity>(emptyAccount())') &&
  !p12Security.includes('JSON.parse(JSON.stringify(ACCOUNT))') &&
  p12Security.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12Security.includes('class="ac-avatar ac-m-ava"') && p12Security.includes('class="ac-row ac-row--mirror"') &&
  p12Security.includes('class="ac-check ac-check--mirror"') && p12Security.includes('class="ac-h-row ac-h-row--mirror"') &&
  p12Security.includes('class="card empty-state ac-loaderr"') && p12Security.includes('安全设置加载失败') &&
  p12Security.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12Security.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12Security.includes('async function load(force = false)') && p12Security.includes('if (inflight.value) return;') &&
  p12Security.includes('if (!loadedOnce.value) loadError.value = false;') &&
  p12Security.includes("import { toast as appToast } from '../toast'") && !p12Security.includes('ac-toast') && !p12Security.includes('toastTimer') &&
  p12Security.includes("appToast.error(`刷新安全设置失败：${e?.message || '当前显示的是上一次的结果'}`)") &&
  p12Security.includes('if (bindBusy.value) return;') && p12Security.includes('if (pwdBusy.value) return;') && p12Security.includes('if (offBusy.value) return;') &&
  p12Security.includes('// 失败保留确认弹窗，用户可以修正密码/条件后直接重试') &&
  p12Security.includes("appToast.error(e?.message || '操作失败，请重试')") &&
  p12Security.includes('variant="primary" :loading="bindBusy" :disabled="bindBusy" @click="verifyBind"') &&
  p12Security.includes('variant="danger" :loading="offBusy" :disabled="offBusy" @click="doDisableTotp"') &&
  p12Security.includes('variant="primary" :loading="pwdBusy" :disabled="pwdBusy" @click="savePwd"') &&
  p12Security.includes("appToast.warn('复制失败，请手动选择')"));

check('Backup 镜像骨架与加载分级：KPI 4 格 + 作业 4 行（时间 / 范围 / 大小条 / 目标 / 耗时 / 状态 / 操作）+ 恢复 3 步 + 侧栏存储目标 2 / 计划 2 / 密钥卡；首次失败错误态可重试，刷新保留旧作业 + 进度条，下载 / 预检 / 恢复 / 立即备份 / 确认弹窗 AButton / is-busy，移除 sk / jb-sk / bk-toast',
  p12Backup.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12Backup.includes('class="jb-row jb-row--mirror"') && p12Backup.includes('class="rs-step rs-step--mirror"') &&
  p12Backup.includes('class="ds ds--mirror"') && p12Backup.includes('class="sc-row sc-row--mirror"') &&
  p12Backup.includes('class="sk-b bk-m-keybtn"') && !p12Backup.includes('jb-sk') && !p12Backup.includes('bk-toast') &&
  p12Backup.includes('class="card empty-state bk-loaderr"') && p12Backup.includes('备份与恢复数据加载失败') &&
  p12Backup.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12Backup.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12Backup.includes('async function load(force = false)') && p12Backup.includes('if (inflight.value) return;') &&
  p12Backup.includes('if (!loadedOnce.value) loadError.value = false;') &&
  p12Backup.includes("import { toast as appToast } from '../toast'") &&
  p12Backup.includes('const downloadingId = ref<number | null>(null)') && p12Backup.includes('if (downloadingId.value !== null) return;') &&
  p12Backup.includes("'is-busy': downloadingId === j.id") &&
  p12Backup.includes("'is-busy': phase === 'verifying' && selJobId === p.id && !upFile") &&
  p12Backup.includes('<AButton variant="primary" class="rs-go" :loading="restoring" :disabled="!gateOk || restoring" @click="doRestore">') &&
  p12Backup.includes(':loading="expBusy"') && p12Backup.includes(':loading="actBusy"') &&
  p12Backup.includes(':loading="destBusy"') && p12Backup.includes(':loading="schedBusy"') &&
  p12Backup.includes("appToast.error(`刷新备份概览失败：${e?.message || '当前显示的是上一次的结果'}`)") &&
  p12Backup.includes("if (!f || f.size > 200 * 1024 * 1024)") === false &&
  p12Backup.includes('appToast.error(\'文件超过 200MB 上限，请换用备份目录里的归档恢复\')'));

check('Deploy 镜像骨架与加载分级：KPI 4 格 + 5 行任务 + 侧栏失败任务 2 条与说明 3 行；首次失败错误态可重试（任一接口失败即整次失败），同步状态 load(true) 绕过厂商缓存，部署 / 重试 AButton loading，启停 / 重置 / 日志 is-busy + aria-busy，移除 dp-toast',
  p12Deploy.includes('<TopProgress :active="loading && loadedOnce" />') &&
  p12Deploy.includes('class="dp-row dp-row--mirror"') && p12Deploy.includes('class="dp-fail dp-fail--mirror"') &&
  p12Deploy.includes('class="sk-b dp-m-fact"') && p12Deploy.includes('class="card empty-state dp-loaderr"') &&
  p12Deploy.includes('部署任务加载失败') && !p12Deploy.includes('dp-toast') &&
  p12Deploy.includes('const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value)') &&
  p12Deploy.includes('const loadFailed = computed(() => loadError.value && !loading.value)') &&
  p12Deploy.includes('async function load(force = false)') && p12Deploy.includes('if (inflight.value) return;') &&
  p12Deploy.includes('if (!loadedOnce.value) loadError.value = false;') &&
  p12Deploy.includes("api<any>('GET', '/deploy/providers', {}, { cache: force ? false : 60_000, force })") &&
  p12Deploy.includes('// 任一接口失败都当作整次加载失败：不允许悄悄把账户/证书列表当空') &&
  p12Deploy.includes("import { toast as appToast } from '../toast'") &&
  p12Deploy.includes("appToast.error(`刷新部署任务失败：${e?.message || '当前显示的是上一次的结果'}`)") &&
  p12Deploy.includes(':loading="loading" :disabled="loading" @click="load(true)"') &&
  p12Deploy.includes(':loading="busyId === t.id"') && p12Deploy.includes('const resettingId = ref<number | null>(null)') &&
  p12Deploy.includes('if (resettingId.value !== null) return;') &&
  p12Deploy.includes("'is-busy': togglingId === t.id") && p12Deploy.includes("'is-busy': resettingId === t.id") &&
  p12Deploy.includes("'is-busy': logLoading === t.id") && p12Deploy.includes('if (logLoading.value === id) return;') &&
  p12Deploy.includes('if (saving.value) return;'));

check('Chains 与 TaskEditModal 收尾：依赖编排骨架改为链卡片镜像（头 / 3 步 / 底栏）并移除 ch-toast 与旧骨架；任务编辑弹窗骨架改为字段镜像 te-form，重试按钮迁 AButton',
  p12Chains.includes('class="ch-card ch-card--mirror"') && p12Chains.includes('class="ch-box ch-box--mirror"') &&
  p12Chains.includes('class="sk-b ch-m-no"') && p12Chains.includes('class="ch-list ch-list--mirror"') &&
  !p12Chains.includes('ch-skel') && !p12Chains.includes('ch-sk-b') && !p12Chains.includes('ch-toast') &&
  p12Chains.includes("import { toast as appToast } from '../toast'") &&
  p12Chains.includes("if (tone === 'danger') appToast.error(text);") &&
  p12Chains.includes('const togglingId = ref(0);') && p12Chains.includes('if (togglingId.value) return;') &&
  p12Chains.includes('<AButton variant="primary" :loading="saving" :disabled="saving" @click="save">') &&
  p12TaskEdit.includes('class="te-form te-form--mirror"') && p12TaskEdit.includes('class="sk-b te-m-label"') &&
  !p12TaskEdit.includes('te-skel') && p12TaskEdit.includes('<AButton size="sm" :loading="loading" :disabled="loading" @click="load">重试</AButton>'));

let p12PolishOut = '';
let p12PolishOk = true;
try {
  p12PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs'), '--strict'], { encoding: 'utf8' });
} catch (e) {
  p12PolishOk = false;
  p12PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 500);
}
check('阶段 12 收敛全部剩余旧骨架（登记表仅保留统一底座 sk-b），check:polish --strict 实跑通过（骨架 1 套、未登记 0、孤立缩写 0、标签不一致 0）',
  polishScript.includes('阶段 12 移除最后一组历史 class') &&
  ['te-skel', 'te-skel-row', 'au-skeleton', 'sk-row', 'heat-skeleton', 'sk-table', 'ch-skel', 'ch-sk', 'ch-sk-b', 'us-skeleton', 'sk-a', 'ud-recent-skeleton', 'jb-sk', 'ch-skel'].every((c) => !polishScript.includes(`'${c}'`)) &&
  polishScript.includes('const LEGACY_SKELETON_CLASSES = new Set([\n  \'sk-b\',\n]);') &&
  p12PolishOk && p12PolishOut.includes('未登记 0 套') && p12PolishOut.includes('骨架 class：1 套') &&
  p12PolishOut.includes('文案孤立缩写：0 处') && p12PolishOut.includes('桌面表头 / 移动端标签不一致：0 处'),
  p12PolishOk ? '' : p12PolishOut);


console.log('\n\x1b[1m34. 认证页与全局壳层：Login / Register / Setup / AcceptInvite / AuthLayout / AuroraShell / AuroraMenu（阶段 13）\x1b[0m');

const p13Login = read(join(SRC, 'views/Login.vue'));
const p13Register = read(join(SRC, 'views/Register.vue'));
const p13Setup = read(join(SRC, 'views/Setup.vue'));
const p13Accept = read(join(SRC, 'views/AcceptInvite.vue'));
const p13AuthLayout = read(join(SRC, 'aurora/AuthLayout.vue'));
const p13Announce = read(join(SRC, 'aurora/AuthAnnouncement.vue'));
const p13Shell = read(join(SRC, 'aurora/AuroraShell.vue'));
const p13Menu = read(join(SRC, 'aurora/components/AuroraMenu.vue'));
const p13AuthCss = read(join(SRC, 'aurora/auth.css'));
const p13Zh = read(join(SRC, 'i18n/locales/zh-CN/authViews.ts'));
const p13En = read(join(SRC, 'i18n/locales/en-US/authViews.ts'));

check('Login：提交 / 验证 / SSO 入口全部迁到 AButton（loading + disabled），应急登录改为行内 .btn-link，错误统一在提交按钮上方 .auth-err（role=alert）',
  p13Login.includes("import AButton from '../aurora/components/AButton.vue'") &&
  p13Login.includes('<AButton variant="primary" block :loading="ssoBusy" :disabled="ssoBusy || loadBusy" @click="goSso">') &&
  p13Login.includes('<AButton variant="primary" block type="submit" :loading="loadBusy" :disabled="loadBusy">') &&
  p13Login.includes('class="btn-link" :disabled="ssoBusy" @click="useLocalFallback"') &&
  p13Login.includes('id="lg-err" class="anote danger auth-err" role="alert"') &&
  p13Login.includes("formError.value = t('login.requiredInput')") &&
  p13Login.includes("formError.value = res?.msg || '登录失败，请稍后重试'") &&
  p13Login.includes('if (loadBusy.value) return;') &&
  !p13Login.includes('loadBusy ? `'));

check('Login：SSO 跳转进入 loading 并监听 pageshow 复位，密码显隐 / 动态口令均带 aria 状态',
  p13Login.includes('ssoBusy.value = true') && p13Login.includes("window.addEventListener('pageshow', onPageShow)") &&
  p13Login.includes('if (e.persisted) ssoBusy.value = false') && p13Login.includes("window.removeEventListener('pageshow', onPageShow)") &&
  p13Login.includes(':aria-pressed="showPwd"') && p13Login.includes(':aria-invalid="formError ? \'true\' : undefined"') &&
  p13Login.includes('aria-describedby="formError ? \'lg-err\' : undefined"'));

check('Register：配置加载分级（首次镜像骨架 auth-form-mirror，失败统一错误块 + 重试 AButton 并保留转圈），不再把请求失败当「暂未开放」',
  p13Register.includes('class="auth-form-mirror" aria-hidden="true"') && p13Register.includes('v-for="n in 3"') &&
  p13Register.includes('class="sk-b auth-ph-label"') && p13Register.includes('class="sk-b auth-ph-input"') && p13Register.includes('class="sk-b auth-ph-submit"') &&
  p13Register.includes('v-else-if="loadError"') && p13Register.includes("t('register.configFailed')") &&
  p13Register.includes('<AButton variant="primary" block :loading="loading" :disabled="loading" @click="loadConfig">') &&
  p13Register.includes('const attempted = ref(false)') && p13Register.includes('loading && !attempted') &&
  p13Register.includes('/* 接口失败与「未开放」是两回事：前者给重试，不能直接说暂未开放 */'));

check('Register：发送验证码 / 注册按钮迁到 AButton 并防重入，倒计时与输入统一行内错误，config 失败不误报未开放',
  p13Register.includes('<AButton :loading="sendBusy" :disabled="countdown > 0 || sendBusy" @click="onSendCode">') &&
  p13Register.includes("t('register.resendIn', { n: countdown })") &&
  p13Register.includes('<AButton variant="primary" block type="submit" :loading="registerBusy" :disabled="registerBusy">') &&
  p13Register.includes('if (sendBusy.value || countdown.value > 0) return;') && p13Register.includes('if (registerBusy.value) return;') &&
  p13Register.includes('id="rg-err" class="anote danger auth-err" role="alert"') &&
  p13Register.includes('countdown.value = 0;') && p13Register.includes('clearInterval(timer);'));

check('Setup：四个动作迁到 AButton 且各自独立 busy（测试连接 / 安装 / 导入 / 跳过 / 环境重试），跨按钮互斥禁用，导入失败与主表单错误分块行内呈现',
  p13Setup.includes(':loading="checkBusy" :disabled="checkBusy || installBusy" @click="onCheck"') &&
  p13Setup.includes(':loading="installBusy" :disabled="installBusy || checkBusy" @click="onInstall"') &&
  p13Setup.includes(':loading="importBusy" :disabled="importBusy || skipBusy || !importFile" @click="doImport"') &&
  p13Setup.includes(':loading="skipBusy" :disabled="skipBusy || importBusy" @click="skipImport"') &&
  p13Setup.includes(':loading="probeBusy" :disabled="probeBusy" @click="probeStatus"') &&
  p13Setup.includes('class="anote danger auth-err" role="alert"') &&
  p13Setup.includes('if (checkBusy.value || installBusy.value) return;') &&
  p13Setup.includes('if (!importFile.value || importBusy.value || skipBusy.value) return;') && p13Setup.includes('if (skipBusy.value || importBusy.value) return;') &&
  p13Setup.includes("importError.value = json.msg || t('setup.importFailed')") &&
  p13Setup.includes("toast.ok(t('setup.installedReady'))"));

check('Setup：环境检测重试期间保留错误条（按钮原地转圈），成功后才清除 statusError',
  p13Setup.includes('/* 重试期间保留错误条：按钮在原地转圈，成功后整条消失 */') &&
  p13Setup.includes('statusError.value = true;') && p13Setup.includes('statusError.value = false;') &&
  !p13Setup.includes('probeBusy.value = true;\n  statusError.value = false;'));

check('AcceptInvite：提交 / 去登录按钮迁到 AButton，错误块与其它认证页一致（.anote.danger.auth-err + role=alert），防重入与网络失败行内提示',
  p13Accept.includes('<AButton variant="primary" block type="submit" :loading="busy" :disabled="busy">创建账号</AButton>') &&
  p13Accept.includes('<AButton variant="primary" block @click="router.replace(\'/login\')">去登录</AButton>') &&
  p13Accept.includes('id="ai-err" class="anote danger auth-err" role="alert"') &&
  p13Accept.includes('if (busy.value) return;') && p13Accept.includes("error.value = e?.message || '网络异常，请稍后再试'") &&
  p13Accept.includes('aria-describedby="error ? \'ai-err\' : undefined"'));

check('AuthLayout：主题切换并入统一入口（applyMode/readMode），语言与主题按钮带 aria-pressed / aria-label；公告弹窗按钮迁到 AButton',
  p13AuthLayout.includes("import { applyMode, readMode, type ThemeMode } from '../theme-mode'") &&
  p13AuthLayout.includes('const mode = ref<ThemeMode>(readMode())') && p13AuthLayout.includes('applyMode(next)') &&
  !p13AuthLayout.includes('THEME_KEY') && p13AuthLayout.includes(':aria-pressed="locale === \'zh-CN\'"') &&
  p13AuthLayout.includes(':aria-label="mode === \'dark\' ? \'切换到浅色主题\' : \'切换到深色主题\'"') &&
  p13Announce.includes('<AButton size="sm" variant="ghost" @click="dismiss(item)">') && p13Announce.includes('<AButton size="sm" @click="dismissAll">') &&
  p13Announce.includes("import AButton from './components/AButton.vue'"));

check('AuroraShell：侧栏 / 分区 / 底部导航补 aria-current，抽屉开关 aria-controls + aria-expanded + Esc，顶栏主题 / 搜索 / 铃铛 / 头像菜单补齐无障碍标签与行为',
  p13Shell.includes('id="shell-panel"') && p13Shell.includes('aria-controls="shell-panel"') && p13Shell.includes(':aria-expanded="panelOpen"') &&
  p13Shell.includes(':aria-current="activeSection.key === s.key ? \'page\' : undefined"') &&
  p13Shell.includes(':aria-current="isActive(item) ? \'page\' : undefined"') &&
  p13Shell.includes('ref="searchBtn"') && p13Shell.includes(':aria-expanded="paletteOpen"') &&
  p13Shell.includes(':aria-label="isDark ? \'切换到浅色主题\' : \'切换到深色主题\'"') &&
  p13Shell.includes('aria-label="告警中心"') && p13Shell.includes("@click=\"goPath('/v2/alerts')\"") &&
  p13Shell.includes(':class="{ \'is-active\': route.path.startsWith(\'/v2/alerts\') }"') &&
  p13Shell.includes('<AuroraMenu label="账户菜单" :options="userOptions" @select="onUserSelect">'));

check('AuroraShell：汇总计数读取中显示 sk-b 骨架，命令面板补 dialog 语义 / 空态说明 / Esc 焦点归还，退出登录带分隔线与危险色',
  p13Shell.includes('const summaryPending = ref(true)') && p13Shell.includes('v-if="summaryPending && (item.label === \'域名\' || item.label === \'站点\')"') &&
  p13Shell.includes('class="count count-wait"') && p13Shell.includes('summaryPending.value = false') &&
  p13Shell.includes('role="dialog"') && p13Shell.includes('aria-modal="true"') && p13Shell.includes('aria-label="页面与功能搜索"') &&
  p13Shell.includes('class="cmd-empty"') && p13Shell.includes('换一个页面名称或关键词试试，按 Esc 关闭') &&
  p13Shell.includes('function closePalette()') && p13Shell.includes('nextTick(() => searchBtn.value?.focus())') &&
  p13Shell.includes("{ label: '', key: 'divider', type: 'divider' }") && p13Shell.includes("{ label: '退出登录', key: 'logout', danger: true }"));

check('AuroraMenu：触发器支持 aria-label，菜单项支持 danger 警示色，切换外部点击 / Esc 关闭逻辑保留；菜单挂到主题根容器并 fixed 定位，按视口夹取且可滚动，不会在弹窗里溢出',
  p13Menu.includes(':aria-label="label || undefined"') && p13Menu.includes('label?: string') &&
  p13Menu.includes("'is-danger': opt.danger") && p13Menu.includes('danger?: boolean') &&
  p13Menu.includes('.am-item.is-danger') && p13Menu.includes('onDocDown') && p13Menu.includes('onDocKey') &&
  p13Menu.includes('<Teleport :to="teleportTo">') && p13Menu.includes("querySelector<HTMLElement>('.aurora-root')") &&
  p13Menu.includes('function updatePos()') && p13Menu.includes('Math.min(Math.max(left, margin), Math.max(margin, vw - mw - margin))') &&
  p13Menu.includes('position: fixed;') && p13Menu.includes('overflow-y: auto;') && p13Menu.includes('overscroll-behavior: contain;'));

check('全局样式收口：认证页统一错误块 / 骨架 / 行内文字按钮，窄屏单列只保留一个滚动容器，文件选择器可键盘聚焦',
  p13AuthCss.includes('.auth-err {') && p13AuthCss.includes('.auth-err + .btn-block') &&
  p13AuthCss.includes('.btn-link {') && p13AuthCss.includes('.auth-form-mirror {') && p13AuthCss.includes('.auth-ph-input {') &&
  p13AuthCss.includes('.afile:focus-within') && p13AuthCss.includes('clip: rect(0 0 0 0)') && !p13AuthCss.includes('.afile input {\n  display: none;') &&
  p13AuthCss.includes('overflow-y: auto;') && p13AuthCss.includes('max-height: none;') && p13AuthCss.includes('overflow: visible;') &&
  !p13AuthCss.includes('.auth2 .btn-primary {') && p13AuthCss.includes('.auth2-card .btn-block {') &&
  !p13AuthCss.includes('.auth2 .busy {'));

check('壳层动效与按压：选中指示条 / 导航强调线 / 底部导航顶部条带过渡，搜索无结果空态、按钮 loading 禁用态不被压暗到 42%，浅色主按钮 hover 保留主题渐变',
  auroraCss.includes('.rail-item::before{content:\'\';position:absolute;left:-14px;top:15px;bottom:15px') &&
  auroraCss.includes('.nav-item.is-active{background:var(--surface-2);color:var(--text);box-shadow:inset 0 0 0 1px var(--line),inset 3px 0 0') &&
  auroraCss.includes('.bnav::before{content:\'\';position:absolute;left:50%;top:0;width:18px;height:2px') &&
  auroraCss.includes('.cmd-empty{display:flex;flex-direction:column;') &&
  auroraCss.includes('.btn.is-busy:disabled') && auroraCss.includes('opacity:.88;cursor:progress') &&
  auroraCss.includes('.btn-primary:hover{filter:brightness(1.04)}') && !auroraCss.includes('.btn-primary:hover{filter:brightness(1.04);background:') &&
  auroraCss.includes('.top-avatar, .searchbtn, .cmd-item, .afile'));

check('认证页文案口径：登录 / 验证 / 注册不再拆字，「至少 8 位」与校验一致，新增 resendIn 与 installedReady 中英对称',
  p13Zh.includes('"submit": "登录"') && p13Zh.includes('"verify": "验证"') && p13Zh.includes('"submit": "注册"') &&
  p13Zh.includes('"passwordPlaceholder": "至少 8 位"') && p13En.includes('"passwordPlaceholder": "At least 8 characters"') &&
  p13Zh.includes('"configFailed"') && p13Zh.includes('"resendIn": "{n} 秒后重发"') && p13En.includes('"resendIn": "Resend in {n}s"') &&
  p13Zh.includes('"installedReady"') && p13En.includes('"installedReady"') &&
  !p13Zh.includes('登 录') && !p13Zh.includes('注 册') && !p13Zh.includes('验 证'));


console.log('\n\x1b[1m35. 阶段 14：全量回归与强制门禁\x1b[0m');

const p14ShellScript = read(join(ROOT, 'scripts/check-polish.mjs'));
const p14Css = read(join(SRC, 'aurora/aurora.css'));
const p14Security = read(join(SRC, 'aurora/views/AccountSecurity.vue'));
const p14Schedules = read(join(SRC, 'aurora/views/Schedules.vue'));
const p14DomainWs = read(join(SRC, 'aurora/views/DomainWorkspace.vue'));
const p14Users = read(join(SRC, 'aurora/views/Users.vue'));
const p14Chains = read(join(SRC, 'aurora/views/Chains.vue'));
const p14Alerts = read(join(SRC, 'aurora/views/Alerts.vue'));
const p14Approvals = read(join(SRC, 'aurora/views/Approvals.vue'));
const p14Backup = read(join(SRC, 'aurora/views/Backup.vue'));
const p14Prefs = read(join(SRC, 'aurora/views/Preferences.vue'));
const p14Import = read(join(SRC, 'aurora/views/RecordImport.vue'));
const p14Schedule = read(join(SRC, 'aurora/views/Schedule.vue'));
const p14Graph = read(join(SRC, 'aurora/views/Graph.vue'));
const p14Ci = read(join(ROOT, '..', '.github/workflows/ci.yml'));
const p14Release = read(join(ROOT, '..', 'scripts/release.mjs'));
const p14Docs = read(join(ROOT, '..', 'docs/aurora-terms.md'));

check('阶段 0 检查转为默认强制门禁：文案 / 标签一致 / 骨架白名单 / 异步按钮 busy / 按压覆盖五类任一非 0 退出 1（--report 仅排查，不进门禁）',
  p14ShellScript.includes("const strict = argv.includes('--strict') || !argv.includes('--report')") &&
  p14ShellScript.includes('if (totals.terms > 0)') && p14ShellScript.includes('if (totals.labelMismatches > 0)') &&
  p14ShellScript.includes('unknownSkeletons.length') && p14ShellScript.includes('totals.buttonsWithPress < totals.buttons') &&
  p14ShellScript.includes('if (totals.asyncNoBusy > 0)') && p14ShellScript.includes('if (totals.nonButtonClicks > 0)') &&
  p14ShellScript.includes('const reportOnly = argv.includes') && p14ShellScript.includes('check:polish -- --report'));

check('异步按钮判定按处理器实现：async+await 才计入，剪贴板 L0 与「同步先开弹层」按代码规则识别，不做逐文件白名单',
  p14ShellScript.includes('function handlerGroups(script)') && p14ShellScript.includes('clipboardSet.add(name)') &&
  p14ShellScript.includes('/clipboard/.test(body)') && p14ShellScript.includes('surfaceSignal') &&
  p14ShellScript.includes("asyncNoBusy.push({ file: rel, click: clickExpr.slice(0, 80), handlers:") &&
  p14ShellScript.includes("['disabled', ':disabled', 'loading', ':loading', 'aria-busy', ':aria-busy']") &&
  !p14ShellScript.includes('ASYNC_ALLOW') && !p14ShellScript.includes('NON_BUTTON_ALLOW'));

let p14PolishOut = '';
let p14PolishOk = true;
try {
  p14PolishOut = execFileSync(process.execPath, [join(ROOT, 'scripts/check-polish.mjs')], { encoding: 'utf8' });
} catch (e) {
  p14PolishOk = false;
  p14PolishOut = String(e.stdout || e.stderr || e.message).slice(0, 600);
}
check('门禁实跑（无参数，默认强制）通过：孤立缩写 0、未登记骨架 0、异步按钮未绑定 0、非按钮缺按压 0、标签不一致 0',
  p14PolishOk && p14PolishOut.includes('文案孤立缩写：0 处') && p14PolishOut.includes('未登记 0 套') &&
  p14PolishOut.includes('未绑定 loading/disabled/busy 0') && p14PolishOut.includes('缺按压规则：0 处') &&
  p14PolishOut.includes('桌面表头 / 移动端标签不一致：0 处') && p14PolishOut.includes('check:polish 通过'),
  p14PolishOk ? '' : p14PolishOut);

check('门禁补齐的真实异步按钮：二次验证绑定 / 完成、计划新建与编辑、解析重试、用户最近操作重试均绑定 loading 且防重入',
  p14Security.includes('const bindOpening = ref(false)') && p14Security.includes(':loading="bindOpening" :disabled="bindOpening" @click="startBind(true)"') &&
  p14Security.includes(':loading="bindOpening" :disabled="bindOpening" @click="startBind(false)"') &&
  p14Security.includes(':loading="bindBusy" :disabled="bindBusy" @click="finishBind"') &&
  p14Security.includes('if (bindOpening.value) return;') && p14Security.includes('if (bindBusy.value) return;\n  bindBusy.value = true;') &&
  p14Schedules.includes('const opening = ref(false)') && p14Schedules.includes(':loading="opening" :disabled="opening" @click="openCreate"') &&
  p14Schedules.includes(':loading="opening" :disabled="saving || !!toggling || opening" @click="openEdit(sel)"') &&
  p14Schedules.includes('if (opening.value) return;\n  opening.value = true;') &&
  p14DomainWs.includes('<AButton v-if="!domain && domainLoaded && domainError" size="sm" :loading="loading" :disabled="loading" @click="reloadAll">') &&
  p14DomainWs.includes('if (loading.value) return;\n  await Promise.all([loadDomain(), loadLines(), loadRecords()]);') &&
  p14Users.includes('<AButton size="sm" style="margin-left: 8px" :loading="recentLoading" :disabled="recentLoading" @click="sel && loadRecent(sel)">') &&
  p14Users.includes('v-if="recentLoading && !recentError"') &&
  p14Chains.includes('function openEdit(c?: Chain)') && !p14Chains.includes('async function openEdit'));

check('非按钮可点击元素全部补齐按压：Alerts 目标 / Approvals 标题 / Schedule 日程条进入全局按压选择器，Backup / Preferences / RecordImport 改为语义化按钮',
  p14Css.includes('.cmd-item, .afile, .al-target, .ap-ttl, .ev, .pcard') &&
  p14Alerts.includes('.al-target {\n  display: inline-flex;') && p14Alerts.includes('gap: 4px;') &&
  p14Approvals.includes('<h4 class="ap-ttl" @click="openDetail(a)">') && p14Approvals.includes('line-height: 1.4; cursor: pointer;') &&
  p14Schedule.includes('cursor: pointer;\n  overflow') === false &&
  p14Schedule.includes('.ev {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  padding: 2px 4px;\n  border-radius: 5px;\n  cursor: pointer;') &&
  p14Backup.includes('<button type="button" class="editable" @click="openSched(s)">{{ s.name }}</button>') &&
  !p14Backup.includes('<b class="editable"') && p14Backup.includes('.sc-info .editable {') &&
  p14Prefs.includes('<button type="button" class="pf-audit" @click="goAudit">') && !p14Prefs.includes('<code class="pf-audit"') &&
  p14Import.includes('<button type="button" class="imp-file-x" aria-label="清除已选文件名"') && p14Import.includes('.imp-file .imp-file-x {') &&
  !p14Import.includes('<i @click="fileName = ' + String.fromCharCode(39) + '">'));

check('Graph 节点按压用单独的 scale 属性（不覆盖 SVG transform 坐标），带 reduced-motion 降级；跨 svg 的按压不丢位置',
  p14Graph.includes('transform-box: fill-box;') && p14Graph.includes('transform-origin: center;') &&
  p14Graph.includes('.gn:active {\n  scale: 0.96;\n  opacity: 0.86;\n}') &&
  p14Css.includes('.aurora-root .gn:active { scale: 1; }') && p14Css.includes("html[data-motion='reduce'] .aurora-root .gn:active {\n  scale: 1;\n}"));

check('强制门禁接入 CI 与发布脚本：PR 必跑 check:polish，release 前必过；术语表文档同步为默认门禁口径',
  p14Ci.includes('- name: UI polish gate') && p14Ci.includes('cd frontend && npm run check:polish') &&
  p14Release.includes("runCheck('前端 UI 打磨门禁', 'npm', ['run', 'check:polish', '--silent'], 'frontend')") &&
  p14Docs.includes('npm run check:polish            # 强制门禁（阶段 14 起默认）') &&
  p14Docs.includes('npm run check:polish -- --report   # 只输出待修清单') &&
  p14Docs.includes('加载与异步反馈') && p14Docs.includes('按压覆盖'));


const p14Changelog = read(join(ROOT, '..', 'CHANGELOG.md'));
const p14Shots = read(join(ROOT, 'scripts/capture-polish-baseline.mjs'));
check('阶段 14 文档与归档：CHANGELOG 增 1.39.0 章节并声明无后端接口变更，截图脚本支持 --label / --fixtures=auth 归档最终复核',
  p14Changelog.includes('## [1.39.0] - 2026-12-21') && p14Changelog.includes('不新增或修改后端接口') &&
  p14Changelog.includes('check:polish') && p14Changelog.includes('447 项') &&
  p14Shots.includes("const LABEL = arg('label'") && p14Shots.includes("const FIXTURES = arg('fixtures')") &&
  p14Shots.includes("fixtures === 'auth'") && p14Shots.includes('/api/setup/status') && p14Shots.includes('/api/register/config'));


console.log('\n\x1b[1m36. 细节收口：移动端点击高亮与焦点轮廓圆角\x1b[0m');
const p15BaseCss = read(join(SRC, 'styles/base.css'));
check('触屏点击不再出现系统方形高亮：全局关闭 -webkit-tap-highlight-color，可点击元素用 touch-action: manipulation 去掉双击等待',
  p15BaseCss.includes('-webkit-tap-highlight-color: transparent') && p15BaseCss.includes('touch-action: manipulation') &&
  p15BaseCss.includes('button,\na,\n[role=\'button\'],\n[role=\'tab\'] {'));
check('焦点态不再强制改形状：base.css 的 :focus-visible 只画描边，不再用 border-radius: 6px 把元素临时扳成圆角；圆角由元素自身给出',
  p15BaseCss.includes(':focus-visible {\n  outline: 2px solid #0a7a5c;\n  outline-offset: 2px;\n}') &&
  !/:focus-visible\s*\{[^}]*border-radius/.test(p15BaseCss));
check('焦点轮廓跟随圆角：审计行 / 用户行 / 头像 10px，总览事件 / 审批历史 / 偏好行 / 计划检查 / 凭据展开头 / 值班格 / 目录页签 / MCP / 开关 8px，行内文字动作 6px；告警页签仅顶部圆角，步进按钮用内侧描边不被 overflow 裁成方块',
  auroraCss.includes(':where(.aurora-root) :is(.au-row, .us-row, .am-trigger) { border-radius: 10px; }') &&
  auroraCss.includes(':where(.aurora-root) :is(.db-ev, .ap-hist, .pf-row, .sc-check, .ck-rest-h, .oc-cell, .dt-tab, .mc-client, .st-sw, .pol-sw) { border-radius: 8px; }') &&
  auroraCss.includes(':where(.aurora-root) :is(.in-tl-ref, .ac-link, .al-link, .in-due, .pf-link, .st-reset, .dt-more, .dp-more, .dt-link, .nf-copy, .cl-more) { border-radius: 6px; }') &&
  auroraCss.includes('.aurora-root .al-tabs button { border-radius: 7px 7px 0 0; }') &&
  auroraCss.includes('.aurora-root .st-stepper button { border-radius: 7px; }') &&
  auroraCss.includes('.aurora-root .st-stepper button:focus-visible { outline-offset: -2px; }'));


console.log('\n\x1b[1m37. 移动端导航重构：底部「全部」打开全屏功能目录\x1b[0m');
const mnavVue = read(join(SRC, 'aurora/components/MobileNav.vue'));
const navTs = read(join(SRC, 'aurora/nav.ts'));
check('AuroraShell：底栏第 5 项由「更多（命令面板）」改为「全部（全屏目录）」并挂 MobileNav；左上品牌键也可打开目录，关闭后焦点回到触发键',
  p13Shell.includes('<MobileNav v-model:open="navOpen" />') &&
  p13Shell.includes('ref="navBtn"') && p13Shell.includes('aria-label="全部功能"') &&
  p13Shell.includes('<AppsOutline /><span>全部</span>') && !p13Shell.includes('EllipsisHorizontalOutline') && !p13Shell.includes('<span>更多</span>') &&
  p13Shell.includes("import MobileNav from './components/MobileNav.vue'") &&
  p13Shell.includes('class="mtop-brand"') && p13Shell.includes('aria-label="打开全部功能"') && p13Shell.includes('@click="openNav"') &&
  p13Shell.includes('let navTrigger: HTMLElement | null = null;') && p13Shell.includes('nextTick(() => back?.focus())') &&
  p13Shell.includes("const navTabActive = computed(() => !['overview', 'assets', 'providers', 'automation'].includes(activeSection.value.key))") &&
  p13Shell.includes(':class="{ on: navTabActive || navOpen }"'));
check('导航命中逻辑收口到 nav.ts：isNavItemActive 同时服务桌面侧栏、移动目录与底栏，带 tab / cap 查询参数的入口仍精确匹配',
  navTs.includes('export function isNavItemActive(') && navTs.includes('String(route.query.cap || \'\') === String(cap || \'\')') &&
  p13Shell.includes('return isNavItemActive(route, item);') && !p13Shell.includes('const qtab = params.get(\'tab\');'));
check('MobileNav：全屏 dialog 目录按 6 个分区平铺全部 40 个页面（不再靠搜索才能找到关于），常用入口含 关于 / 系统参数 / 个人偏好，当前页双高亮 + aria-current',
  mnavVue.includes('role="dialog" aria-modal="true" aria-labelledby="mnav-title"') &&
  mnavVue.includes('<h2 id="mnav-title">全部功能</h2>') &&
  mnavVue.includes("const quickPaths = ['/v2/alerts', '/v2/audit', '/v2/backup', '/v2/settings', '/v2/preferences', '/v2/about'];") &&
  mnavVue.includes('v-for="g in groups"') && mnavVue.includes("import { SECTIONS, isNavItemActive, type NavItem } from '../nav';") &&
  mnavVue.includes(':aria-current="isActive(it) ? \'page\' : undefined"') && mnavVue.includes('class="mnav-quick"') &&
  mnavVue.includes('class="mnav-account"') && mnavVue.includes('退出登录'));
check('MobileNav：搜索按页面名 / 分区 / 路径即时过滤并给空态与清空；Esc 关闭、Tab 焦点圈在面板内、路由变化自动收起，手机上不自动聚焦输入框（避免软键盘挡住目录）',
  mnavVue.includes('v-model="q"') && mnavVue.includes("const kw = computed(() => q.value.trim().toLowerCase());") &&
  mnavVue.includes('class="mnav-empty"') && mnavVue.includes('没有找到「{{ q.trim() }}」') &&
  mnavVue.includes("if (e.key === 'Escape')") && mnavVue.includes("if (e.key === 'Tab' && sheetRef.value)") &&
  mnavVue.includes('window.addEventListener(\'keydown\', onKey, true)') && mnavVue.includes('if (props.open) close();') &&
  mnavVue.includes('sheetRef.value?.focus();') && mnavVue.includes('手机'));
check('MobileNav 布局：头部 + 固定搜索 + 可滚内容 + 底部账号条，快捷区 auto-fit（320 落 2 列 / 390 三列），输入 16px 防 iOS 缩放，容器 >760 隐藏；品牌键补齐按钮复位样式',
  mnavVue.includes('grid-template-columns: repeat(auto-fit, minmax(102px, 1fr));') &&
  mnavVue.includes('font-size: 16px;') && mnavVue.includes('overscroll-behavior: contain;') &&
  mnavVue.includes('height: 52px;') && mnavVue.includes('/* 固定不参与纵向收缩：目录很长时搜索框也不能被挤扁 */') &&
  mnavVue.includes('@container (min-width: 761px)') && mnavVue.includes('padding-top: env(safe-area-inset-top);') &&
  mnavVue.includes('calc(10px + env(safe-area-inset-bottom))') &&
  auroraCss.includes('.mtop-brand{display:grid;place-items:center;width:30px;height:30px;padding:0;border:0;') &&
  auroraCss.includes('cursor:pointer;appearance:none}'));

console.log('\n\x1b[1m38. 规则引擎全新迭代：官方控制台形态接入站点工作台\x1b[0m');
const p38Panel = read(join(SRC, 'aurora/rules/RulesPanel.vue'));
const p38Editor = read(join(SRC, 'aurora/rules/RuleEditor.vue'));
const p38Pick = read(join(SRC, 'aurora/rules/PickCards.vue'));
const p38Sheet = read(join(SRC, 'aurora/sheet.ts'));
const p38Preset = read(join(SRC, 'aurora/rules/eoPresetRules.ts'));
const p38Esa = read(join(SRC, 'aurora/rules/esaRuleMeta.ts'));
const p38RulesCss = read(join(SRC, 'aurora/rules/rules.css'));
const p38Act = read(join(SRC, 'aurora/rules/EsaActionConfig.vue'));
const p38Tag = read(join(SRC, 'aurora/rules/TagInput.vue'));

check('站点工作台新增规则引擎标签：仅腾讯云 EdgeOne / 阿里云 ESA 展示，保留站点查询参数定位，首次加载显示镜像骨架',
  p7Workspace.includes('const canRules = computed(() => [\'tencent_edgeone\', \'aliyun_esa\'].includes(String(site.value?.route || \'\')));') &&
  p7Workspace.includes('<button v-if="canRules" class="tab" :class="{ on: tab === \'rules\' }" @click="tab = \'rules\'">规则引擎</button>') &&
  p7Workspace.includes('<RulesPanel :aid="site.accountId ?? 0" :zone-id="siteZoneId" :route="site.route"') &&
  p7Workspace.includes('q === \'rules\'') &&
  p38Panel.includes('class="rp-mirror" aria-busy="true" aria-label="正在加载规则"') &&
  p38Panel.includes('class="sk-b rp-m-name"') && p38Panel.includes('<AddOutline />新建规则'));

check('规则引擎列表对接原后端接口：EO 分页取 /rules，ESA 按官方分类与规则类型取 /rule-configs 与 /rule-schema，启停 / 删除 / 编辑保留审计路径',
  p38Panel.includes('`/cdn/accounts/${props.aid}/rules`') && p38Panel.includes('`/cdn/accounts/${props.aid}/rule-configs`') &&
  p38Panel.includes('`/cdn/accounts/${props.aid}/rule-schema`') &&
  p38Panel.includes('page: page.value') && p38Panel.includes('size: pageSize') &&
  p38Panel.includes('EO_PRESET_RULES') && p38Panel.includes('EO_RULE_TEMPLATES') &&
  p38Panel.includes('ESA_RULE_CATEGORIES') && p38Panel.includes('esaKindsOfCategory') &&
  p38Panel.includes('ruleIds: [String(row.ruleId)]') && p38Panel.includes('`/cdn/accounts/${props.aid}/rules/${encodeURIComponent(String(row.ruleId))}`') &&
  p38Panel.includes('`/cdn/accounts/${props.aid}/rule-configs/${encodeURIComponent(String(row.configId))}`') &&
  p38Panel.includes(':loading="toggleBusy === rowKey(row)"') && p38Panel.includes(':busy="deleting"'));

check('规则编辑器保留旧逻辑：EO IF/ELSE IF/ELSE 分支、组间或组内且、官方匹配类型与操作参数表、时间单位换算、JSON 双向同步与保存裁剪',
  p38Editor.includes('function buildEoRuleItem(display = false)') && p38Editor.includes('root.SubRules = subs') &&
  p38Editor.includes('buildCondition(br.orGroups)') && p38Editor.includes('parseCondition(cond)') &&
  p38Editor.includes('ignoreCaseAble(it.target)') && p38Editor.includes('restoreSeconds(eoActionFields(a.name)') &&
  p38Editor.includes('pruneParams') && p38Editor.includes('timeTransform(fields, a.params, \'toDisplay\')') &&
  p38Editor.includes("const EO_EXPR_SAMPLE = \"${http.request.host} in ['example.com']\"") &&
  p38Editor.includes('ELSE 只允许存在一个且位于最后') && p38Editor.includes('syncFromJson') &&
  p38Preset.includes('function stripHostValues') && p38Preset.includes("const PRESET_TIME_UNIT: TimeUnit = 'h'") &&
  p38Esa.includes("kind: 'HttpsApplicationConfiguration'") && p38Esa.includes("kind: 'CacheRule'"));

check('ESA 规则编辑器按官方控制台：字段/运算符卡片、可视化与表达式双向、动作卡片开关回填、官方字段 schema 驱动',
  p38Editor.includes('<EsaConditionBuilder') && p38Editor.includes('<EsaActionConfig :kind="kind || \'\'" :schema="esaFields" v-model="form.data" />') &&
  p38Editor.includes("out.Rule = 'true'") && p38Editor.includes('buildEsaPayload') &&
  p38Panel.includes('const required = editorSchema.value.fields') === false &&
  p38Panel.includes('请填写必填项：') && p38Editor.includes('defineExpose({ getPayload })'));

check('卡片选择器与浮层：Teleport 到主题根容器、fixed 定位夹取视口、Esc 只关浮层不连带关闭弹窗，支持搜索与分组',
  p38Pick.includes('class="rp-pick-panel" data-floating-menu') && p38Pick.includes("const width = Math.min(Math.max(r.width, 240), Math.max(220, vw - margin * 2), 420);") &&
  p38Pick.includes('e.stopImmediatePropagation()') && p38Pick.includes('searchable') &&
  p38Sheet.includes("target.closest('[data-floating-menu]')") && p38Sheet.includes('卡片选择器等浮层自己处理 Esc'));

check('规则引擎视觉打磨：列表标题不重复「规则」、类型网格少项铺满、搜索框与分组留白、动作卡片不被拉高、执行顺序跨列对齐、辅助文字提高对比度、浮层限高、移动端触控目标',
  p38Panel.includes('<h4 v-if="vendor === \'esa\'">{{ currentKindLabel }}</h4>') && !p38Panel.includes('{{ currentKindLabel }}规则') &&
  p38Panel.includes(':class="kindGridClass(kindsOfCategory.length)"') && p38Panel.includes(':class="kindGridClass(cat.kinds.length)"') &&
  p38RulesCss.includes('.rp-kind-sec {\n  margin-top: 14px;\n}') &&
  p38RulesCss.includes('.rp-kind-grid--two') && p38RulesCss.includes('.rp-kind-grid--one') &&
  p38RulesCss.includes('align-items: start;') &&
  p38RulesCss.includes('.rp-seq {\n  max-width: 220px;\n}') && p38Editor.includes('rp-field rp-field--wide') &&
  p38RulesCss.includes('.rp-field__body > .seg') &&
  !p38RulesCss.includes('var(--text-4)') &&
  p38RulesCss.includes('.rp-tagbox:focus-within .rp-tags-sug') &&
  p38Tag.includes(':aria-label="placeholder || \'输入值后按回车或逗号添加\'"') &&
  p38Pick.includes('const cap = Math.min(440, Math.max(220, Math.round(vh * 0.52)));') &&
  p38Pick.includes('Math.min(Math.floor(below), cap)') &&
  p38Act.includes('.filter((n) => n !== a.toggleField)') && p38Act.includes('function fieldLabel(') &&
  p38RulesCss.includes('.rp-cats::after') && p38RulesCss.includes('scroll-snap-type: x proximity') &&
  p38RulesCss.includes('.rp-cat {\n    height: 36px;\n    padding: 0 14px;\n    font-size: 12.5px;\n  }') &&
  p38RulesCss.includes('.rp-editor .seg button {\n    height: 32px;\n  }'));

console.log(`\n\x1b[1m结果：${pass} 项通过，${fails.length} 项失败\x1b[0m\n`);
if (fails.length) {
  for (const f of fails) console.log(`  \x1b[31m✗ ${f.name}\x1b[0m — ${f.detail}`);
  process.exit(1);
}
