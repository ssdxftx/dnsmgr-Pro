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
check('404 页给三条出口', (nf.match(/router\.push\(/g) || []).length >= 2);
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
check('缺 Line/TTL 会被识别并标出', /recordinfoOk/.test(schModel) && /缺 Line\/TTL/.test(schView));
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
check('吊销后按真实状态刷新，不再本地写成 -1', !/target\.status = -1/.test(ctView) && /res\.msg \|\| '吊销失败'/.test(ctView) && /await load\(\)/.test(ctView));
check('批量结果展示真实 applied / skipped 原因 / job_id，不再编 auditId', !/auditId/.test(ctView) && /skipped\.length/.test(ctView) && /jobId: Number\(d\.job_id/.test(ctView) && /d\.skipped/.test(ctView));
check('DNS 抽屉逐条展示期望值与当前解析，不再编查询解析器单值', /期望值/.test(ctView) && /当前解析/.test(ctView) && /detectedText\(r\)/.test(ctView) && /调度器已重试/.test(ctView));
check('操作日志按后端文本日志逐行解析', /parseCertLog\(raw\)/.test(ctView) && /function parseCertLog/.test(ctModel) && /function parseLine/.test(ctModel));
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
check('图谱接口边来自真实外键，按可见范围过滤私有账户与共享内容', p0GraphRoute.includes("kind: 'covers'") && p0GraphRoute.includes("kind: 'deploys'") && p0GraphRoute.includes("kind: 'uses'") && p0Insight.includes('listVisibleAccounts') && p0Insight.includes('getEffectivePermissions') && p0Insight.includes('Number(a.deploy) === 1'));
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
check('事件路由与夜间静默在真实发送前生效，并按渠道记录投递日志', p1MsgNotice.includes('allowedNotifyChannels(eventKey)') && p1MsgNotice.includes('logNotifyChannel') && p1MsgNotice.includes('allowedNotifyChannels(eventKey)') && (p1MsgNotice.match(/logNotifyChannel\(/g) || []).length >= 3 && p1NotifyPrefs.includes('inQuietWindow') && p1NotifyPrefs.includes('notify_route') && p1NotifyRoute.includes("'/api/notify/deliveries/:id/resend'"));
check('通知页面去掉虚构聚合窗口与熔断文案，渠道参数对齐真实字段', !/聚合窗口|全局上限|已熔断/.test(p1NotifyView) && p1NotifyModel.includes("'wechat'") && p1NotifyModel.includes("'qqbot'") && p1NotifyView.includes("key: 'appToken'") && p1NotifyView.includes('retryAttempts'));
check('站点安全能力表明确不支持并返回 400，不写无效本地状态', p1SiteSec.includes('siteSecurityCapability') && p1SiteSecRoute.includes('仅支持账号级安全配置') && p1SiteSecRoute.includes("reply.code(400)") && p1SitesLib.includes('security: {') && p1SitesLib.includes('supported: secCap.supported'));
check('站点安全页按能力表展示原因并禁用开关，不再伪造拦截数字', p1SitesView.includes("supported") && p1SitesView.includes('该厂商仅支持账号级安全配置') && p1SitesView.includes('!sec?.supported') && p1SitesModel.includes('supported: boolean') && p1SitesView.includes(':disabled="!canProtect"'));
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
check('站点策略页只允许两类动作，提示走真实返回，去掉虚构的「全部重试」', p3SiteView.includes('SUPPORTED_ACTION_META') && p3SiteView.includes('首期只支持强制 HTTPS 与缓存时长') && p3SiteView.includes('res?.msg') && !p3SiteView.includes("actText: '全部重试'") && p3SiteView.includes("toast(res?.msg || `下发完成"));
check('变更审批接口：规则种子 / 提交 / 决策 / 执行 / 撤回 / 复核 / 规则开关，四眼原则与未命中不进入审批', ['/api/approvals/overview', '/api/approvals/submit', '/api/approvals/decision', '/api/approvals/execute', '/api/approvals/withdraw', '/api/approvals/review', '/api/approvals/rule'].every((p) => p3ApprRoute.includes(p)) && p3ApprRoute.includes('不能批自己发起的变更') && p3ApprRoute.includes('未命中规则不进入审批') && p3ApprRoute.includes('requireLoginPassword(Number(req.user.uid), req.body?.password') && p3ApprRoute.includes("url: '/api/domains/batch-del'") && p3ApprRoute.includes('audit(req'));
check('审批执行只调现有执行器：重输密码后以执行人身份签发短令牌调原接口，未接入类型明确拒绝', p3ApprRoute.includes("if (key !== 'domain.delete')") && p3ApprRoute.includes('暂未接入自动执行器') && p3ApprRoute.includes("type: 'session'") && p3ApprRoute.includes("expiresIn: '60s'") && p3ApprRoute.includes('app.inject('));
check('审批页执行弹窗要求登录密码、提交支持执行参数 JSON', p3ApprView.includes("modal === 'execute'") && p3ApprView.includes('execPwd') && p3ApprView.includes('/approvals/execute') && p3ApprView.includes('password: execPwd.value') && p3ApprView.includes('draft.payload') && p3ApprView.includes('登录密码（执行前二次确认）'));
check('单点登录只做 OIDC 授权码 + PKCE：发现文档、state/nonce、S256、id_token 验签、一次性 ticket', p3SsoRoute.includes('/api/sso/overview') && p3SsoRoute.includes('/api/sso/save') && p3SsoRoute.includes('/api/sso/test') && p3SsoRoute.includes('/api/auth/sso/start') && p3SsoRoute.includes('/api/auth/sso/callback') && p3SsoRoute.includes('/api/auth/sso/exchange') && p3SsoRoute.includes('code_challenge_method') && p3SsoRoute.includes("'S256'") && p3SsoLib.includes('verifyIdToken') && p3SsoLib.includes('nonce') && p3SsoRoute.includes('首期只支持 OIDC') && p3SsoRoute.includes('ticket_hash'));
check('SSO 密钥只写不读：加密落库、概览不回显；state / ticket 只存哈希', p3SsoRoute.includes('encryptText(inputSecret)') && p3SsoRoute.includes('clientSecret: \'\'') === false && p3SsoLib.includes('clientSecret: \'\'') && p3SsoRoute.includes('sha256(state)') && p3SsoRoute.includes('sha256(ticket)') && p3SsoRoute.includes("WHERE id = ? AND used = 0"));
check('强制 SSO 下普通账号密码登录被拒，本地超级管理员保留应急入口', p3AuthRoute.includes('pol.forceSso && Number(user.is_super || 0) !== 1') && p3AuthRoute.includes('已启用强制单点登录'));
check('SSO 页面：SAML / LDAP 置灰并标二期，登录页接入 SSO 入口与 ticket 交换', p3SsoModel.includes('disabled: true') && p3SsoView.includes(':disabled="p.disabled"') && p3LoginView.includes('/auth/sso/status') && p3LoginView.includes('sso_ticket') && p3LoginView.includes('/auth/sso/exchange') && p3LoginView.includes('本地超级管理员应急登录'));
check('目录同步：SCIM 只读拉取、overview 只算差异、apply 才写用户表并记录 run', p3DirRoute.includes('/api/directory/overview') && p3DirRoute.includes('/api/directory/apply') && p3DirRoute.includes('/api/directory/source') && p3DirLib.includes("fetchAll('Users')") && p3DirLib.includes("fetchAll('Groups')") && p3DirLib.includes('startIndex=') && p3DirRoute.includes("table('directory_run')") && p3DirRoute.includes('audit(req'));
check('目录同步保护：本地超管与 SSO 绑定账号不被停用，停用递增值让会话立即失效', p3DirLib.includes('本地超级管理员账号不会被目录同步停用') && p3DirLib.includes('已绑定单点登录的账号不会被目录同步停用') && p3DirRoute.includes('status = 0, token_version = token_version + 1') && p3DirRoute.includes('invalidateAuthUser'));
check('目录同步页：配置弹窗保存 SCIM 源、真实拉取提示、应用结果展示跳过原因', p3DirView.includes('openCfg') && p3DirView.includes('saveCfg') && p3DirView.includes("'/directory/source'") && p3DirView.includes('SCIM 2.0（只读拉取）') && p3DirView.includes('skippedList') && !p3DirView.includes('已从 3 个源重新拉取') && p3DirModel.includes("scim: { label: 'SCIM'"));
check('依赖编排按方案 A 收起：导航移除、路由跳到任务中心、缺口说明保留、任务页不再调用', !p3Nav.includes("'/v2/chains'") && p3Router.includes("path: 'chains'") && p3ChainsView.includes("router.replace('/v2/tasks')") && p3Unbacked.includes("prefix: '/api/chains'") && p3Unbacked.includes('已决定砍掉') && !p3Tasks.includes('/chains/overview'));
check('P3 新表 11 张有迁移与 schema：site_rule / approval_request / sso_provider / user_identity / directory_source 等', p3Migrate.includes('ensureP3Tables') && p3Migrate.includes("table('site_rule')") && p3Migrate.includes("table('approval_request')") && p3Migrate.includes("table('sso_provider')") && p3Migrate.includes("table('user_identity')") && p3Migrate.includes("table('directory_source')") && p3Schema.includes('dnsmgr_site_rule_apply') && p3Schema.includes('dnsmgr_approval_rule') && p3Schema.includes('dnsmgr_sso_ticket') && p3Schema.includes('dnsmgr_directory_run'));
check('P3 路由注册、审计目录与匿名写白名单（SSO 交换）齐全', p3Index.includes('siteRuleRoutes') && p3Index.includes('approvalRoutes') && p3Index.includes('ssoRoutes') && p3Index.includes('directoryRoutes') && p3Catalog.includes("'POST /api/site-rules/save'") && p3Catalog.includes("'POST /api/approvals/execute'") && p3Catalog.includes("'POST /api/directory/apply'") && p3Catalog.includes("'POST /api/auth/sso/exchange'") && p3Hooks.includes("'/api/auth/sso/exchange'"));
check('P3 自检已注册并接入 CI', read(join(ROOT, '..', 'backend', 'package.json')).includes('check:p3-api') && read(join(ROOT, '..', '.github', 'workflows', 'ci.yml')).includes('check:p3-api'));
check('mock 对齐 P3：目录源配置 / SSO 公开状态 / 审批执行要密码', mockSrc.includes("if (path === '/api/auth/sso/status')") && mockSrc.includes("if (path === '/api/directory/source')") && mockSrc.includes('DIR_SOURCE') && mockSrc.includes("if (!body.password) return json({}, -1, '请输入登录密码"));
check('缺口清单只剩依赖编排 1 组，其余四组前缀已删除', !p3Unbacked.includes("'/api/site-rules'") && !p3Unbacked.includes("'/api/approvals'") && !p3Unbacked.includes("'/api/sso'") && !p3Unbacked.includes("'/api/directory'") && p3Unbacked.includes("'/api/chains'"));

console.log(`\n\x1b[1m结果：${pass} 项通过，${fails.length} 项失败\x1b[0m\n`);
console.log(`\n\x1b[1m结果：${pass} 项通过，${fails.length} 项失败\x1b[0m\n`);
if (fails.length) {
  for (const f of fails) console.log(`  \x1b[31m✗ ${f.name}\x1b[0m — ${f.detail}`);
  process.exit(1);
}
