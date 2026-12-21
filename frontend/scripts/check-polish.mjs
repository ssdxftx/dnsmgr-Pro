#!/usr/bin/env node
/**
 * Aurora UI 细节打磨门禁（阶段 0 引入，阶段 14 起默认强制）
 *
 * 扫描 45 个 Aurora 视图、4 个认证页与壳层/共享组件，四类硬门禁：
 *   1. 文案：可见文案中出现孤立缩写（记录 / 到期 / 提醒 / 账户 / 线路 / 权重 / 解析 / 管理）即失败
 *   2. 加载态：骨架 class 只允许登记表中的统一底座 sk-b，出现未登记骨架即失败
 *   3. 异步反馈：调用真正异步处理器（async + await）的按钮必须绑定 loading / disabled / busy。
 *      判定按处理器实现而非按钮文案：
 *        · 剪贴板写入（await navigator.clipboard…）属于 L0 快速动作，结果由 toast / 已复制状态反馈；
 *        · 打开即渲染弹层、内部自带加载态的入口（同步先改 sel / selected / showX 等状态再 await）不要求按钮转圈；
 *        · 其余 async 处理器一律要求按钮具备 busy 绑定。
 *   4. 按压覆盖：所有 <button> 必须有按压规则（全局 button 规则兜底）；非 button 的可点击元素
 *      必须有 :active 按压规则（遮罩 / scrim 与仅用于阻止冒泡的空 @click.stop 除外）。
 *
 * 用法：
 *   npm run check:polish                  # 默认即强制门禁（阶段 14 起，失败退出 1）
 *   npm run check:polish -- --report      # 只输出待修清单，不失败（排查用）
 *   npm run check:polish -- --strict      # 与默认一致，保留旧参数兼容
 *   npm run check:polish -- --json=path --md=path   # 输出机器可读明细与逐页问题表
 */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const aurora = join(src, 'aurora');

const argv = process.argv.slice(2);
const strict = argv.includes('--strict') || !argv.includes('--report');
const argOf = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
};
const jsonOut = argOf('json');
const mdOut = argOf('md');
const reportOnly = argv.includes('--report');

/* ---------------- 口径 ---------------- */
// 阶段 3 起术语表集中在 src/aurora/terms.ts，检查脚本直接解析，避免文档与代码漂移
const termsSource = readFileSync(join(aurora, 'terms.ts'), 'utf8');
const parseStringArray = (name) => {
  const m = termsSource.match(new RegExp(`export const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`));
  if (!m) throw new Error(`terms.ts 缺少 ${name}`);
  return [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
};
// 孤立缩写：可见文案中单独成词即视为问题（上下文完整写法见 terms.ts 与 docs/aurora-terms.md）
const BANNED_TERMS = parseStringArray('BANNED_TERMS');
// 上下文完整、允许保留的写法（用于说明，不参与扫描）
const ALLOWED_PHRASES = parseStringArray('ALLOWED_PHRASES');
if (!BANNED_TERMS.length) throw new Error('terms.ts 的 BANNED_TERMS 为空');

// 阶段 0 冻结的历史骨架 class 登记：新出现的骨架 class 不在表里即视为新增问题。
// 阶段 4–9 逐页收敛；阶段 10 收缩：Alerts / Incidents 改为结构镜像骨架。
// 阶段 11 收缩：Approvals / Mcp 工具清单改为结构镜像骨架。
// 阶段 4–12 已把 45 个页面与共享组件的骨架全部收敛为统一的 .sk-b 镜像骨架；
// 阶段 12 移除最后一组历史 class（Audit / Users / Backup / Chains / TaskEditModal 等），
// 本表只保留统一底座 .sk-b，后续阶段禁止再引入任何旧式骨架 class。
const LEGACY_SKELETON_CLASSES = new Set([
  'sk-b',
]);

// 已有按压样式的受控基础类：从全局样式 :active 规则自动提取，另补充阶段 1 之前已存在的手写类
const BASE_BUTTON_CLASSES = new Set(['btn']);

// 疑似会写数据的动作动词（用于找「异步按钮但没有 disabled/loading」）
const ASYNC_ACTION_RE = /(save|submit|create|add|del|remove|delete|apply|run|test|toggle|revoke|rotate|sync|import|export|send|backup|restore|confirm|exec|pause|resume|retry|enable|disable|switch|next|finish|copy|move|bind|unbind|upload|download)/i;

/* ---------------- 阶段映射 ---------------- */
const STAGE_MAP = {
  Overview: 4, Inbox: 4,
  Domains: 5, DomainWorkspace: 5, RecordImport: 5, RecordCopy: 5,
  Providers: 6, Credentials: 6, Revoke: 6, DeployAccounts: 6,
  Sites: 7, SiteWorkspace: 7, SiteRules: 7, EdgeTasks: 7,
  Certificates: 8, CertificateWizard: 8,
  Tasks: 9, Runs: 9, Schedules: 9, Schedule: 9, PreferIp: 9, Probes: 9, Availability: 9, Analytics: 9,
  Alerts: 10, OnCall: 10, Incidents: 10, Retries: 10,
  Approvals: 11, Sso: 11, Directory: 11, Integrations: 11, Mcp: 11, Notify: 11, Graph: 11,
  Backup: 12, Audit: 12, Users: 12, AccountSecurity: 12, Settings: 12, Preferences: 12, About: 12, NotFound: 12, Deploy: 12,
  Chains: 12,
  Login: 13, Register: 13, Setup: 13, AcceptInvite: 13, AuroraShell: 13, AuthLayout: 13,
};

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = [
  ...walk(aurora).filter((f) => f.endsWith('.vue')),
  ...['Login', 'Register', 'Setup', 'AcceptInvite'].map((n) => join(src, 'views', `${n}.vue`)).filter(existsSync),
];

/* ---------------- 通用解析 ---------------- */
const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const trimText = (s) => s.replace(/\s+/g, ' ').trim();

function templateOf(text) {
  const a = text.indexOf('<template>');
  const b = text.lastIndexOf('</template>');
  if (a < 0 || b < 0) return '';
  return stripComments(text.slice(a + '<template>'.length, b));
}
function scriptOf(text) {
  const a = text.indexOf('<script');
  if (a < 0) return '';
  const start = text.indexOf('>', a) + 1;
  const b = text.indexOf('</script>', start);
  return b < 0 ? '' : text.slice(start, b);
}
function styleOf(text) {
  let out = '';
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) out += `${m[1]}\n`;
  return out;
}

/* ---------------- 异步处理器判定（阶段 14） ---------------- */
function braceBlock(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return '';
}

/**
 * 把脚本里的函数分成三组：
 *   asyncSet     真正需要按钮转圈的异步处理器（async + await）
 *   clipboardSet 剪贴板写入（<200ms，结果走 toast / 已复制状态，L0 不显示转圈）
 *   surfaceSet   同步先打开弹层 / 抽屉（sel / selected / showX / xOpen 赋值），加载态由弹层内部承担
 */
function handlerGroups(script) {
  const asyncSet = new Set();
  const clipboardSet = new Set();
  const surfaceSet = new Set();
  const classify = (name, body) => {
    if (!body || !/\bawait\b/.test(body)) return;
    const beforeAwait = body.slice(0, body.indexOf('await'));
    const withoutClipboard = body.replace(/await\s+(?:navigator\.)?clipboard[^;]*;?/g, '');
    if (/clipboard/.test(body) && !/\bawait\b/.test(withoutClipboard)) {
      clipboardSet.add(name);
      return;
    }
    const surfaceSignal = /(?:^|[^\w$])(?:[A-Za-z_$]*Open|selected|sel|cur|detail|editing|show[A-Z][\w$]*)\s*(?:\.value)?\s*=/;
    if (surfaceSignal.test(beforeAwait)) {
      surfaceSet.add(name);
      return;
    }
    asyncSet.add(name);
  };
  for (const m of script.matchAll(/async\s+function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    const open = script.indexOf('{', m.index);
    if (open >= 0) classify(m[1], braceBlock(script, open));
  }
  for (const m of script.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*async\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*/g)) {
    const start = m.index + m[0].length;
    const body = script[start] === '{' ? braceBlock(script, start) : script.slice(start, script.indexOf('\n', start));
    classify(m[1], body);
  }
  return { asyncSet, clipboardSet, surfaceSet };
}

function calledNames(expr) {
  const out = new Set();
  const t = String(expr || '').trim();
  if (/^[A-Za-z_$][\w$]*$/.test(t)) out.add(t);
  for (const m of t.matchAll(/(?:^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) out.add(m[1]);
  return [...out];
}

// 开始标签解析：支持跨行与带引号属性
const TAG_RE = /<([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
function parseStartTags(tpl) {
  const tags = [];
  for (const m of tpl.matchAll(TAG_RE)) {
    const name = m[1].toLowerCase();
    if (name === 'template' || name === 'script' || name === 'style') continue;
    const attrText = m[2] || '';
    const attrs = {};
    for (const am of attrText.matchAll(/([:@#]?[\w.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      const key = am[1];
      const val = am[2] ?? am[3] ?? am[4] ?? '';
      attrs[key] = val;
    }
    tags.push({ name, attrs, raw: m[0] });
  }
  return tags;
}

// 从 class / :class 中取类名 token（含 :class 表达式里的字符串字面量）
function classesOf(attrs) {
  const out = [];
  const addFrom = (v) => {
    if (!v) return;
    // 静态 class
    for (const tok of v.split(/\s+/)) if (tok && /^[A-Za-z][\w-]*$/.test(tok)) out.push(tok);
  };
  addFrom(attrs.class || '');
  const dyn = attrs[':class'] || '';
  if (dyn) {
    // 字符串字面量 + 对象键名
    for (const s of dyn.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)) {
      const lit = s[1] ?? s[2] ?? s[3] ?? '';
      for (const tok of lit.split(/\s+/)) if (tok && /^[A-Za-z][\w-]*$/.test(tok)) out.push(tok);
    }
    for (const k of dyn.matchAll(/(?:^|[{,\s])([A-Za-z][\w-]*)\s*:/g)) out.push(k[1]);
  }
  return [...new Set(out)];
}

const SKELETON_RE = /(?:^|[-_])(sk|skel|skeleton|shimmer)(?:$|[-_])/i;
const isSkeletonClass = (c) => SKELETON_RE.test(c);

function lineOf(text, idx) {
  return text.slice(0, idx).split('\n').length;
}

/* ---------------- 全局样式里的 :active 覆盖 ---------------- */
// 解析 aurora.css 与各 vue <style> 中带 :active 的类，作为「已有按压规则」集合
function collectActiveClasses(css) {
  const set = new Set();
  for (const m of css.matchAll(/([^{}]+):active[^{]*\{/g)) {
    for (const c of m[1].matchAll(/\.([A-Za-z][\w-]*)/g)) set.add(c[1]);
  }
  return set;
}

/* ---------------- 扫描 ---------------- */
const pageReports = [];
const skeletonClassMap = new Map();
const termHits = [];
const buttonNoClass = [];
const asyncNoBusy = [];
const nonButtonClicks = [];

const fileCss = new Map();
for (const f of files) {
  fileCss.set(f, readFileSync(f, 'utf8'));
}
const globalCss = readFileSync(join(aurora, 'aurora.css'), 'utf8');
const activeClasses = new Set([...BASE_BUTTON_CLASSES, ...collectActiveClasses(globalCss)]);
// 阶段 1 起 aurora.css 有全局 <button>:active 缩放规则，所有原生 button 都受其覆盖
const globalButtonPress = [...globalCss.matchAll(/([^{}]+):active[^{]*\{([^}]*)\}/g)].some(
  ([, sel, body]) => /\bbutton\b/.test(sel) && /transform\s*:\s*scale\(/.test(body),
);
for (const f of files) {
  for (const c of collectActiveClasses(styleOf(fileCss.get(f)))) activeClasses.add(c);
}

for (const file of files) {
  const text = fileCss.get(file);
  const rel = relative(src, file).replace(/\\/g, '/');
  const baseName = rel.split('/').pop().replace(/\.vue$/, '');
  const stage = STAGE_MAP[baseName] ?? (rel.includes('/components/') ? 2 : 3);
  const tpl = templateOf(text);
  const script = scriptOf(text);
  const handlers = handlerGroups(script);
  const tags = parseStartTags(tpl);

  const page = {
    file: rel,
    name: baseName,
    kind: rel.includes('/components/') ? '组件' : rel.startsWith('views/') ? '认证页' : baseName === 'AuroraShell' || baseName === 'AuthLayout' ? '壳层' : '页面',
    stage,
    terms: [],
    skeletons: {},
    buttons: 0,
    buttonsWithPress: 0,
    buttonsNoClass: 0,
    asyncButtons: 0,
    asyncNoBusy: 0,
    nonButtonClicks: 0,
    lines: text.split('\n').length,
  };

  /* ---- 1. 文案 ---- */
  // 1a. 文本节点：>记录<
  // 文本节点正则只匹配不含 < > { } 的纯文本段
  for (const m of tpl.matchAll(/>([^<>]+)</g)) {
    const t = trimText(m[1]);
    if (!t || t.length > 12) continue;
    if (BANNED_TERMS.includes(t)) {
      const idx = m.index || 0;
      const hit = {
        file: rel,
        line: lineOf(tpl, idx) + text.slice(0, text.indexOf('<template>')).split('\n').length - 1,
        kind: '文本',
        text: t,
        context: tpl.slice(Math.max(0, idx - 30), idx + 40).replace(/\s+/g, ' '),
      };
      page.terms.push(hit);
      termHits.push(hit);
    }
  }
  // 1b. 可见属性
  for (const tag of tags) {
    for (const attr of ['data-l', 'placeholder', 'title', 'aria-label', 'label']) {
      const v = tag.attrs[attr];
      if (!v) continue;
      const t = trimText(v);
      if (BANNED_TERMS.includes(t)) {
        const idx = tpl.indexOf(tag.raw);
        const hit = { file: rel, line: lineOf(tpl, Math.max(0, idx)) + 1, kind: `属性 ${attr}`, text: t, context: tag.raw.slice(0, 80) };
        page.terms.push(hit);
        termHits.push(hit);
      }
    }
  }
  // 1c. 脚本里的文案字段字面量
  for (const m of script.matchAll(/(?:label|text|title|placeholder|desc|name)\s*:\s*['"]([^'"]{1,12})['"]/g)) {
    const t = trimText(m[1]);
    if (BANNED_TERMS.includes(t)) {
      const hit = { file: rel, line: lineOf(script, m.index || 0), kind: '脚本字段', text: t, context: m[0].slice(0, 80) };
      page.terms.push(hit);
      termHits.push(hit);
    }
  }

  /* ---- 2. 骨架 ---- */
  for (const tag of tags) {
    for (const c of classesOf(tag.attrs)) {
      if (!isSkeletonClass(c)) continue;
      page.skeletons[c] = (page.skeletons[c] || 0) + 1;
      if (!skeletonClassMap.has(c)) skeletonClassMap.set(c, { files: new Map(), count: 0 });
      const rec = skeletonClassMap.get(c);
      rec.count += 1;
      rec.files.set(rel, (rec.files.get(rel) || 0) + 1);
    }
  }

  /* ---- 3. 按钮与可点击元素 ---- */
  for (const tag of tags) {
    const cls = classesOf(tag.attrs);
    // 只写 @click.stop / @click.prevent 且没有处理器的是阻止冒泡，不算可点击动作
    const clickEntries = Object.entries(tag.attrs).filter(([k, v]) => k.startsWith('@click') && String(v).trim() !== '');
    const hasClick = clickEntries.length > 0;
    // AButton 是统一按钮组件（渲染为 .btn，自带按压 / loading / disabled），按 button 统计
    const isAButton = tag.name === 'abutton';
    if (tag.name === 'button' || isAButton) {
      page.buttons += 1;
      const hasPress = isAButton || globalButtonPress || cls.some((c) => activeClasses.has(c));
      if (hasPress) page.buttonsWithPress += 1;
      if (!cls.length && !isAButton) {
        page.buttonsNoClass += 1;
        buttonNoClass.push({ file: rel, raw: tag.raw.slice(0, 140) });
      }
      if (hasClick) {
        const clickExpr = clickEntries.map(([, v]) => v).join(' ');
        const names = calledNames(clickExpr);
        const looksAsync = names.some((n) => handlers.asyncSet.has(n));
        if (looksAsync) {
          page.asyncButtons += 1;
          // loading / disabled 属性存在即视为已绑定（值叫什么不重要）；:class 里的 busy 标记或点击表达式自带 busy 也算
          const hasBusy =
            ['disabled', ':disabled', 'loading', ':loading', 'aria-busy', ':aria-busy'].some((k) => k in tag.attrs) ||
            /is-busy|busy|loading/i.test(clickExpr) ||
            /\bbusy\b|\bloading\b/i.test(tag.attrs[':class'] || '');
          if (!hasBusy) {
            page.asyncNoBusy += 1;
            asyncNoBusy.push({ file: rel, click: clickExpr.slice(0, 80), handlers: names.filter((n) => handlers.asyncSet.has(n)).join(','), raw: tag.raw.slice(0, 160) });
          }
        }
      }
    } else if (hasClick && !('role' in tag.attrs) && !Object.keys(tag.attrs).some((k) => k === 'v-row' || k.startsWith('v-row.'))) {
      // 非 button 的可点击元素（不含 label / 表单控件 / 链接）必须有 :active 按压规则：
      // 要么在全局按压选择器里，要么自带 .cls:active 规则。
      if (!['label', 'input', 'select', 'textarea', 'form', 'a'].includes(tag.name)) {
        const skip = /overlay|backdrop|modal-mask|scrim/i.test(tag.attrs.class || '') || cls.some((c) => /overlay|backdrop|scrim/i.test(c));
        if (!skip) {
          const hasPress = cls.some((c) => activeClasses.has(c));
          if (!hasPress) {
            page.nonButtonClicks += 1;
            nonButtonClicks.push({ file: rel, tag: tag.name, classes: cls.join(' '), raw: tag.raw.slice(0, 140) });
          }
        }
      }
    }
  }

  pageReports.push(page);
}

/* ---------------- 表头 / 移动端标签一致性（阶段 3 引入） ---------------- */
// 每个 <table> 内 data-l 的值必须能在同表 th 文本里找到，保证桌面表头与移动端标签一致
const labelMismatches = [];
for (const file of files) {
  const text = fileCss.get(file);
  const rel = relative(src, file).replace(/\\/g, '/');
  const tables = text.match(/<table[\s\S]*?<\/table>/g) || [];
  for (const table of tables) {
    const ths = [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)]
      .map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const thSet = new Set(ths);
    const labels = [...new Set([...table.matchAll(/data-l="([^"]+)"/g)].map((m) => m[1]))];
    for (const label of labels) {
      if (!thSet.has(label)) {
        labelMismatches.push({ file: rel, label, headers: ths });
      }
    }
  }
}

/* ---------------- 汇总 ---------------- */
const totals = {
  files: pageReports.length,
  terms: termHits.length,
  termPages: pageReports.filter((p) => p.terms.length).length,
  skeletons: skeletonClassMap.size,
  skeletonFiles: pageReports.filter((p) => Object.keys(p.skeletons).length).length,
  skeletonUses: [...skeletonClassMap.values()].reduce((a, b) => a + b.count, 0),
  buttons: pageReports.reduce((a, p) => a + p.buttons, 0),
  buttonsWithPress: pageReports.reduce((a, p) => a + p.buttonsWithPress, 0),
  buttonsNoClass: pageReports.reduce((a, p) => a + p.buttonsNoClass, 0),
  asyncButtons: pageReports.reduce((a, p) => a + p.asyncButtons, 0),
  asyncNoBusy: pageReports.reduce((a, p) => a + p.asyncNoBusy, 0),
  nonButtonClicks: pageReports.reduce((a, p) => a + p.nonButtonClicks, 0),
  labelMismatches: labelMismatches.length,
};

const unknownSkeletons = [...skeletonClassMap.keys()].filter((c) => !LEGACY_SKELETON_CLASSES.has(c));

const jsonData = {
  generatedAt: new Date().toISOString(),
  totals,
  globalButtonPress,
  bannedTerms: BANNED_TERMS,
  allowedPhrases: ALLOWED_PHRASES,
  skeletons: [...skeletonClassMap.entries()].map(([cls, rec]) => ({
    cls,
    count: rec.count,
    registered: LEGACY_SKELETON_CLASSES.has(cls),
    files: [...rec.files.entries()].map(([f, n]) => ({ file: f, count: n })),
  })),
  pages: pageReports,
  details: { termHits, buttonNoClass, asyncNoBusy, nonButtonClicks, labelMismatches },
};

/* ---------------- 控制台输出 ---------------- */
console.log(`Aurora UI 打磨基线：${totals.files} 个文件（页面 / 认证页 / 壳层 / 组件）`);
console.log(`  文案孤立缩写：${totals.terms} 处，涉及 ${totals.termPages} 个页面`);
if (totals.terms) {
  const byWord = {};
  for (const h of termHits) byWord[h.text] = (byWord[h.text] || 0) + 1;
  console.log(`    分布：${Object.entries(byWord).map(([k, v]) => `${k}×${v}`).join('  ')}`);
}
console.log(`  骨架 class：${totals.skeletons} 套，${totals.skeletonFiles} 个文件共 ${totals.skeletonUses} 处；未登记 ${unknownSkeletons.length} 套`);
if (unknownSkeletons.length) console.log(`    未登记：${unknownSkeletons.join(', ')}`);
console.log(`  按钮：${totals.buttons} 个，有按压规则 ${totals.buttonsWithPress}（${((totals.buttonsWithPress / Math.max(1, totals.buttons)) * 100).toFixed(1)}%${globalButtonPress ? '，含全局 button 规则' : ''}），无任何 class ${totals.buttonsNoClass}（已由全局规则兜底）`);
console.log(`  异步按钮（async + await）：${totals.asyncButtons} 个，未绑定 loading/disabled/busy ${totals.asyncNoBusy}`);
console.log(`  非 button 可点击元素缺按压规则：${totals.nonButtonClicks} 处（遮罩与空 @click.stop 除外）`);
console.log(`  桌面表头 / 移动端标签不一致：${totals.labelMismatches} 处`);
if (totals.labelMismatches) {
  for (const m of labelMismatches.slice(0, 20)) console.log(`    ${m.file}：data-l="${m.label}" 不在表头 [${m.headers.join(' / ')}]`);
}

const urgentPages = pageReports
  .filter((p) => p.terms.length >= 3 || p.skeletons && Object.keys(p.skeletons).length > 1)
  .sort((a, b) => b.terms.length - a.terms.length)
  .slice(0, 6);
if (urgentPages.length) {
  console.log('  文案 / 骨架问题最集中的页面：');
  for (const p of urgentPages) console.log(`    ${p.file}  文案 ${p.terms.length} 处，骨架类 ${Object.keys(p.skeletons).length} 套`);
}

/* ---------------- Markdown 输出 ---------------- */
if (mdOut) {
  const severityOf = (p) => {
    let score = 0;
    if (p.terms.length >= 3) score += 3;
    else if (p.terms.length > 0) score += 1;
    if (Object.keys(p.skeletons).length > 1) score += 3;
    else if (Object.keys(p.skeletons).length === 1) score += 1;
    if (!globalButtonPress && p.buttons >= 5 && p.buttonsWithPress / p.buttons < 0.3) score += 2;
    if (p.asyncNoBusy >= 3) score += 1;
    if (p.nonButtonClicks >= 2) score += 1;
    if (score >= 6) return '高';
    if (score >= 3) return '中';
    return '低';
  };
  const pagesSorted = [...pageReports].sort((a, b) => a.stage - b.stage || b.terms.length - a.terms.length || a.name.localeCompare(b.name));
  const lines = [];
  lines.push('# Aurora UI 细节打磨 · 基线问题表（阶段 0）');
  lines.push('');
  lines.push(`> 生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`);
  lines.push(`> 扫描范围：${totals.files} 个 Vue 文件（45 个 Aurora 页面、4 个认证页、壳层与共享组件）`);
  lines.push(`> 重跑命令：\`cd frontend && npm run check:polish -- --md=<输出路径>\` / \`npm run check:polish -- --strict\``);
  lines.push('');
  lines.push('## 一、总量');
  lines.push('');
  lines.push('| 项目 | 数量 | 说明 |');
  lines.push('| --- | ---: | --- |');
  lines.push(`| 文案孤立缩写 | ${totals.terms} 处 / ${totals.termPages} 页 | 记录 / 到期 / 提醒 / 账户 / 线路 / 权重 / 解析 / 管理 单独成词 |`);
  lines.push(`| 骨架 class 套数 | ${totals.skeletons} 套 / ${totals.skeletonFiles} 个文件 / ${totals.skeletonUses} 处 | 未登记 ${unknownSkeletons.length} 套 |`);
  lines.push(`| \`<button>\` 总数 | ${totals.buttons} 个 | 有按压规则 ${totals.buttonsWithPress} 个（${((totals.buttonsWithPress / Math.max(1, totals.buttons)) * 100).toFixed(1)}%${globalButtonPress ? '，含全局 button 规则' : ''}）；无任何 class ${totals.buttonsNoClass} 个 |`);
  lines.push(`| 异步按钮缺 busy | ${totals.asyncNoBusy} / ${totals.asyncButtons} 个 | 点击表达式像写操作，但标签未见 disabled / loading / busy 绑定（待人工复核） |`);
  lines.push(`| 非 button 可点击元素缺按压 | ${totals.nonButtonClicks} 处 | \`div / span / tr\` 等上的 \`@click\`，需按压与键盘可达性 |`);
  lines.push(`| 表头 / 移动端标签不一致 | ${totals.labelMismatches} 处 | 同表 \`data-l\` 必须在 \`th\` 文本中出现 |`);
  lines.push('');
  lines.push('## 二、逐页问题表');
  lines.push('');
  lines.push('| 阶段 | 页面 / 文件 | 文案 | 骨架 | 按钮（有按压 / 总数） | 疑似无 busy | 非按钮点击 | 严重度 |');
  lines.push('| ---: | --- | ---: | --- | ---: | ---: | ---: | --- |');
  for (const p of pagesSorted) {
    const sk = Object.keys(p.skeletons);
    const skText = sk.length ? `${sk.length} 套：${sk.slice(0, 3).join('、')}${sk.length > 3 ? '…' : ''}` : '—';
    lines.push(
      `| ${p.stage} | \`${p.file}\`${p.kind === '组件' ? '（组件）' : ''} | ${p.terms.length || '—'} | ${skText} | ${p.buttonsWithPress} / ${p.buttons} | ${p.asyncNoBusy || '—'} | ${p.nonButtonClicks || '—'} | ${severityOf(p)} |`,
    );
  }
  lines.push('');
  lines.push('## 三、文案孤立缩写明细');
  lines.push('');
  if (!termHits.length) lines.push('（无）');
  else {
    lines.push('| 文件 | 行 | 位置 | 文案 | 上下文 |');
    lines.push('| --- | ---: | --- | --- | --- |');
    for (const h of termHits) {
      const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
      lines.push(`| \`${h.file}\` | ${h.line} | ${h.kind} | ${esc(h.text)} | \`${esc(h.context)}\` |`);
    }
  }
  lines.push('');
  lines.push('## 四、骨架 class 清单');
  lines.push('');
  lines.push('| class | 使用次数 | 登记 | 文件 |');
  lines.push('| --- | ---: | --- | --- |');
  for (const s of jsonData.skeletons.sort((a, b) => b.count - a.count)) {
    lines.push(`| \`${s.cls}\` | ${s.count} | ${s.registered ? '已登记（历史遗留）' : '未登记'} | ${s.files.map((f) => `\`${f.file}\`×${f.count}`).join('、')} |`);
  }
  lines.push('');
  lines.push('## 五、疑似异步按钮缺 busy 明细（抽样前 80 条）');
  lines.push('');
  lines.push('| 文件 | 点击表达式 |');
  lines.push('| --- | --- |');
  for (const b of asyncNoBusy.slice(0, 80)) lines.push(`| \`${b.file}\` | \`${String(b.click).replace(/\|/g, '\\|')}\` |`);
  lines.push('');
  lines.push('## 六、完全没有 class 的按钮');
  lines.push('');
  if (!buttonNoClass.length) lines.push('（无）');
  else {
    lines.push('| 文件 | 标签 |');
    lines.push('| --- | --- |');
    const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
    for (const b of buttonNoClass) lines.push(`| \`${b.file}\` | \`${esc(b.raw)}\` |`);
  }
  lines.push('');
  lines.push('## 七、非 button 的 `@click` 元素（抽样前 60 条）');
  lines.push('');
  lines.push('| 文件 | 标签 |');
  lines.push('| --- | --- |');
  const esc2 = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  for (const b of nonButtonClicks.slice(0, 60)) lines.push(`| \`${b.file}\` | \`${esc2(b.raw)}\` |`);
  lines.push('');
  lines.push('## 八、桌面表头与移动端标签不一致');
  lines.push('');
  if (!labelMismatches.length) lines.push('（无）');
  else {
    lines.push('| 文件 | data-l 值 | 同表表头 |');
    lines.push('| --- | --- | --- |');
    for (const m of labelMismatches) lines.push(`| \`${m.file}\` | ${m.label} | ${m.headers.join(' / ') || '—'} |`);
  }
  lines.push('');
  writeFileSync(mdOut, `${lines.join('\n')}\n`);
  console.log(`  已写入问题表：${mdOut}`);
}

if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify(jsonData, null, 2));
  console.log(`  已写入 JSON：${jsonOut}`);
}

/* ---------------- 严格模式 ---------------- */
if (strict) {
  const fails = [];
  if (totals.terms > 0) fails.push(`可见文案仍有 ${totals.terms} 处孤立缩写`);
  if (totals.labelMismatches > 0) fails.push(`有 ${totals.labelMismatches} 处 data-l 与桌面表头不一致`);
  if (unknownSkeletons.length) fails.push(`出现未登记的骨架 class：${unknownSkeletons.join(', ')}`);
  if (totals.buttonsWithPress < totals.buttons) fails.push(`有 ${totals.buttons - totals.buttonsWithPress} 个 <button> 没有按压反馈`);
  if (totals.asyncNoBusy > 0) fails.push(`有 ${totals.asyncNoBusy} 个异步按钮未绑定 loading / disabled / busy`);
  if (totals.nonButtonClicks > 0) fails.push(`有 ${totals.nonButtonClicks} 个非 button 可点击元素缺少 :active 按压规则`);
  if (fails.length) {
    console.error('check:polish 未通过：');
    for (const f of fails) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('check:polish 通过：孤立缩写 0、标签一致、骨架白名单内、异步按钮均有 busy、可点击元素均有按压规则。');
}
