/**
 * 批量导入解析：文本 / CSV / BIND 区域文件三种来源，统一成可预览的行。
 *
 * 三条硬规则：
 * 1. 识别到的类型必须与后端一致（IPv4 → A，IPv6 → AAAA，其余 → CNAME），
 *    否则预览说 TXT、提交却写成 CNAME，用户会被误导。
 * 2. 解析出来的每一行都要能解释「为什么不能导入」，而不是只丢一个红色。
 * 3. 同名同类型已有不同值时，交给用户决定「跳过 / 替换」，删除动作在提交前显式确认。
 */

import { api } from '../api';

export type ImportFormat = 'text' | 'csv' | 'zone';
export type RowState = 'ok' | 'dup' | 'conflict' | 'invalid';
export type ConflictMode = 'skip' | 'replace';

export interface ExistingRecord {
  id: string;
  name: string;
  type: string;
  value: string;
  line: string;
}

export interface ImportRow {
  /** 展示序号（跳过注释后的第几条） */
  index: number;
  /** 源文件行号，方便回去改 */
  src: number;
  raw: string;
  name: string;
  value: string;
  type: string;
  /** 行内自带 TTL；null 表示跟随全局参数 */
  ttl: number | null;
  /** 行内自带线路；空串表示跟随全局参数 */
  line: string;
  mx: number | null;
  state: RowState;
  note: string;
  /** replace 模式下将被删除的旧记录 */
  targets: ExistingRecord[];
}

export interface ParseOptions {
  format?: ImportFormat;
  /** 用户指定的类型；为空表示按值自动识别 */
  type?: string;
  /** 域名下已有记录，用于查重与冲突判定 */
  existing?: any[];
  /** 重复处理策略 */
  mode?: ConflictMode;
  /** 当前域名，用于把 BIND 里的绝对域名还原成相对主机记录 */
  domain?: string;
}

export interface ParseResult {
  rows: ImportRow[];
  /** 被忽略的指令行 / SOA 记录 */
  skipped: number;
  format: ImportFormat;
  origin: string;
}

export const RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'SRV', 'CAA', 'REDIRECT_URL', 'FORWARD_URL'];
const TYPE_SET = new Set(RECORD_TYPES);
/** 区域文件里合法、但本系统暂不支持写入的类型 */
const ZONE_ONLY = new Set(['PTR', 'SPF', 'DNSKEY', 'DS', 'NAPTR', 'LOC', 'HINFO', 'RP', 'SSHFP', 'TLSA', 'SVCB', 'HTTPS']);

const V4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function isIPv4(v: string): boolean {
  const m = V4_RE.exec(v);
  if (!m) return false;
  return m.slice(1).every((x) => Number(x) <= 255);
}

export function isIPv6(v: string): boolean {
  let s = String(v || '').trim();
  if (!s.includes(':') || s.split('::').length > 2) return false;
  // 允许结尾内嵌 IPv4（如 ::ffff:1.2.3.4）：先校验并用两个 16bit 组替换，再按段数判断
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (!isIPv4(tail)) return false;
    s = s.slice(0, lastColon + 1) + '0:0';
  }
  if (!/^[0-9a-fA-F:]+$/.test(s)) return false;
  const doubleColon = s.includes('::');
  const parts = s.split(':');
  const groups = parts.filter((p) => p !== '');
  if (!groups.length) return s === '::';
  if (!groups.every((p) => p.length <= 4 && /^[0-9a-fA-F]+$/.test(p))) return false;
  // 含 '::' 表示至少压缩了一组，合法段数须 < 8；不含时必须恰好 8 段
  return doubleColon ? groups.length < 8 : parts.length === 8;
}

export function detectType(value: string): string {
  const v = String(value || '').trim();
  if (isIPv4(v)) return 'A';
  if (isIPv6(v)) return 'AAAA';
  return 'CNAME';
}

/** 600 / 1h / 30m / 1d / 1w → 秒；无法识别返回 null */
export function parseTtl(v: string): number | null {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return null;
  const m = /^(\d+)(s|m|h|d|w)?$/.exec(s);
  if (!m) return null;
  const mul = ({ s: 1, m: 60, h: 3600, d: 86400, w: 604800 } as Record<string, number>)[m[2] || 's'] || 1;
  const n = Number(m[1]) * mul;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(n, 604800);
}

function keyOf(name: string, type: string, value: string) {
  return `${String(name).trim().toLowerCase()}|${String(type).toUpperCase()}|${String(value).trim()}`;
}

function pairOf(name: string, type: string) {
  return `${String(name).trim().toLowerCase()}|${String(type).toUpperCase()}`;
}

function asExisting(r: any): ExistingRecord {
  return {
    id: String(r?.RecordId ?? r?.id ?? ''),
    name: String(r?.Name ?? r?.name ?? ''),
    type: String(r?.Type ?? r?.type ?? '').toUpperCase(),
    value: String(r?.Value ?? r?.value ?? ''),
    line: String(r?.Line ?? r?.line ?? ''),
  };
}

export interface ExistingIndex {
  /** 完全相同的记录：name|type|value */
  same: Map<string, ExistingRecord[]>;
  /** 同名同类型：用于冲突判定 */
  pair: Map<string, ExistingRecord[]>;
}

export function indexExisting(records: any[]): ExistingIndex {
  const same = new Map<string, ExistingRecord[]>();
  const pair = new Map<string, ExistingRecord[]>();
  for (const raw of records || []) {
    const r = asExisting(raw);
    if (!r.name || !r.value) continue;
    const k = keyOf(r.name, r.type, r.value);
    same.set(k, [...(same.get(k) || []), r]);
    const p = pairOf(r.name, r.type);
    pair.set(p, [...(pair.get(p) || []), r]);
  }
  return { same, pair };
}

/** ---------------- 逐字符切分：CSV 引号 / 区域文件引号 ---------------- */

function splitCsv(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else q = false;
      } else cur += c;
      continue;
    }
    if (c === '"' && !cur.trim()) {
      q = true;
      continue;
    }
    if (c === delim) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  out.push(cur.trim());
  return out;
}

function splitTokens(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') {
      q = !q;
      quoted = true;
      cur += c;
      continue;
    }
    if (!q && /\s/.test(c)) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
      continue;
    }
    cur += c;
  }
  if (cur) out.push(cur);
  // 全是空白说明没有有效 token
  return quoted || out.length ? out : [];
}

function stripZoneComment(line: string): string {
  let q = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === ';' && !q) return line.slice(0, i);
  }
  return line;
}

function parenDepth(line: string): number {
  let q = false;
  let d = 0;
  for (const c of line) {
    if (c === '"') q = !q;
    else if (!q && c === '(') d += 1;
    else if (!q && c === ')') d -= 1;
  }
  return d;
}

function unquote(v: string): string {
  const s = String(v || '').trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1);
  return s;
}

/** ---------------- 格式识别 ---------------- */

export function detectFormat(text: string): ImportFormat {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (!lines.length) return 'text';
  if (lines.some((l) => /^\$(ORIGIN|TTL|INCLUDE|GENERATE)\b/i.test(l))) return 'zone';
  if (lines.some((l) => /(^|\s)IN\s+(A|AAAA|CNAME|TXT|MX|NS|SRV|CAA)\s/i.test(l))) return 'zone';
  const head = lines.slice(0, 3);
  if (head.some((l) => (l.match(/,/g) || []).length >= 2 || (l.match(/\t/g) || []).length >= 2)) return 'csv';
  return 'text';
}

/** ---------------- 原始行 ---------------- */

interface RawRow {
  src: number;
  raw: string;
  name: string;
  value: string;
  type: string;
  ttl: number | null;
  line: string;
  mx: number | null;
  fatal?: string;
}

function parseText(text: string, fixed: string): RawRow[] {
  const out: RawRow[] = [];
  const lines = String(text || '').split('\n');
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    // 只按第一个空白切分：TXT / MX / SRV 的值本身可能含空格
    const m = /^(\S+)\s+(.+)$/.exec(line);
    if (!m) {
      out.push({ src: i + 1, raw: line, name: line, value: '', type: fixed || '—', ttl: null, line: '', mx: null, fatal: '缺少记录值，请按「主机记录 记录值」格式填写' });
      return;
    }
    out.push({ src: i + 1, raw: line, name: m[1], value: m[2].trim(), type: fixed, ttl: null, line: '', mx: null });
  });
  return out;
}

/** ---------------- CSV ---------------- */

const COL_ALIASES: Record<string, string[]> = {
  name: ['name', 'host', 'hostname', 'record', 'recordname', '主机记录', '主机', '记录名', '子域名', '域名前缀'],
  type: ['type', 'rtype', 'recordtype', '类型', '记录类型'],
  value: ['value', 'content', 'data', 'target', 'answer', '值', '记录值', '内容', '目标'],
  ttl: ['ttl', 'cache', 'cachetime', '缓存', '缓存时间'],
  line: ['line', 'view', '线路', '线路名称'],
  mx: ['mx', 'priority', 'preference', '优先级'],
  remark: ['remark', 'note', 'comment', '备注'],
};

function normHeader(v: string): string {
  return String(v || '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[\s_\-()（）]/g, '');
}

function colKey(v: string): string | null {
  const h = normHeader(v);
  for (const [key, list] of Object.entries(COL_ALIASES)) {
    if (list.some((a) => normHeader(a) === h)) return key;
  }
  return null;
}

function pickDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 5);
  const score = (d: string) => sample.reduce((n, l) => n + (l.split(d).length - 1), 0);
  const cands = [',', '\t', ';'];
  return cands.reduce((best, d) => (score(d) > score(best) ? d : best), ',');
}

function parseCsv(text: string, fixed: string): RawRow[] {
  const lines = String(text || '').split('\n');
  const body = lines.filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (!body.length) return [];
  const delim = pickDelimiter(body);
  const firstCells = splitCsv(body[0], delim);
  const mapped = firstCells.map(colKey);
  const hasHeader = mapped.filter(Boolean).length >= 2 && mapped.includes('value');
  const idx: Record<string, number> = {};
  if (hasHeader) mapped.forEach((k, i) => { if (k && idx[k] === undefined) idx[k] = i; });

  const out: RawRow[] = [];
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (hasHeader && i === lines.indexOf(body[0])) return;
    const cells = splitCsv(line, delim);

    let name = '';
    let type = fixed;
    let value = '';
    let ttl: number | null = null;
    let lineName = '';
    let mx: number | null = null;

    if (hasHeader) {
      name = cells[idx.name ?? -1] ?? '';
      type = (cells[idx.type ?? -1] ?? '') || fixed;
      value = cells[idx.value ?? -1] ?? '';
      ttl = idx.ttl !== undefined ? parseTtl(cells[idx.ttl]) : null;
      lineName = idx.line !== undefined ? String(cells[idx.line] || '').trim() : '';
      const mxRaw = idx.mx !== undefined ? cells[idx.mx] : '';
      mx = mxRaw && /^\d+$/.test(mxRaw) ? Number(mxRaw) : null;
    } else if (cells.length >= 3 && TYPE_SET.has(String(cells[1] || '').toUpperCase())) {
      name = cells[0];
      type = String(cells[1]).toUpperCase();
      // 三列就是「主机 类型 值」；四列以上按常见导出顺序把第 4 列当 TTL
      value = cells[2];
      if (cells.length >= 4) {
        const t = parseTtl(cells[3]);
        if (t !== null) ttl = t;
      }
    } else if (cells.length >= 2) {
      name = cells[0];
      value = cells.slice(1).join(delim).trim();
    } else {
      name = cells[0] || line;
    }

    out.push({ src: i + 1, raw: line, name: name.trim(), value: value.trim(), type, ttl, line: lineName, mx });
  });
  return out;
}

/** ---------------- BIND 区域文件 ---------------- */

function stripParens(line: string): string {
  let q = false;
  let out = '';
  for (const c of line) {
    if (c === '"') q = !q;
    if (!q && (c === '(' || c === ')')) {
      out += ' ';
      continue;
    }
    out += c;
  }
  return out;
}

function joinZoneLines(text: string): { text: string; src: number; leading: boolean }[] {
  const raw = String(text || '').split('\n');
  const out: { text: string; src: number; leading: boolean }[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const src = i + 1;
    // 行首空格在 BIND 里表示「沿用上一条记录的所有者」，必须先记下来再 trim
    const leading = /^[ \t]/.test(raw[i]);
    let acc = stripZoneComment(raw[i]);
    if (!acc.trim()) continue;
    let depth = parenDepth(acc);
    let line = stripParens(acc);
    while (depth > 0 && i + 1 < raw.length) {
      i += 1;
      const piece = stripZoneComment(raw[i]);
      depth += parenDepth(piece);
      line += ` ${stripParens(piece)}`;
    }
    out.push({ text: line.trim(), src, leading });
  }
  return out;
}

function relName(rawName: string, origin: string, domain: string): string {
  let n = String(rawName || '').trim();
  if (!n || n === '@') return '@';
  n = n.toLowerCase().replace(/\.$/, '');
  const base = String(origin || domain || '')
    .toLowerCase()
    .replace(/\.$/, '');
  if (base) {
    if (n === base) return '@';
    if (n.endsWith(`.${base}`)) return n.slice(0, -(base.length + 1));
  }
  return n;
}

function parseZone(text: string, fixed: string, domain: string): { rows: RawRow[]; skipped: number; origin: string } {
  const lines = joinZoneLines(text);
  let origin = '';
  let defaultTtl: number | null = null;
  let lastOwner = '@';
  let skipped = 0;
  const out: RawRow[] = [];

  for (const item of lines) {
    const line = item.text;
    if (line.startsWith('$')) {
      const m = /^\$(\w+)\s*(.*)$/.exec(line);
      const key = String(m?.[1] || '').toUpperCase();
      if (key === 'ORIGIN') origin = String(m?.[2] || '').trim().toLowerCase();
      else if (key === 'TTL') defaultTtl = parseTtl(String(m?.[2] || ''));
      else skipped += 1;
      continue;
    }

    const tok = splitTokens(line);
    if (!tok.length) continue;

    let i = 0;
    let owner: string | null = null;
    const first = tok[0];
    const firstUp = first.toUpperCase();
    const isKeyword = (t: string) => {
      const u = t.toUpperCase();
      return TYPE_SET.has(u) || ZONE_ONLY.has(u) || /^(IN|CH|HS)$/.test(u) || parseTtl(t) !== null;
    };
    if (!isKeyword(first)) {
      owner = first;
      i = 1;
    } else if ((TYPE_SET.has(firstUp) || ZONE_ONLY.has(firstUp)) && !item.leading && tok.length > 1 && isKeyword(tok[1])) {
      // 「txt IN TXT ...」「ns 3600 IN NS ...」：主机名刚好和类型同名，靠后一个 token 区分
      owner = first;
      i = 1;
    }

    let rowTtl: number | null = null;
    while (i < tok.length) {
      const t = tok[i];
      if (/^(IN|CH|HS)$/i.test(t)) {
        i += 1;
        continue;
      }
      const ttl = parseTtl(t);
      if (ttl !== null && !TYPE_SET.has(t.toUpperCase())) {
        rowTtl = ttl;
        i += 1;
        continue;
      }
      break;
    }

    const rawType = String(tok[i] || '').toUpperCase();
    if (!rawType) {
      out.push({ src: item.src, raw: line, name: owner || lastOwner, value: '', type: '—', ttl: null, line: '', mx: null, fatal: '缺少记录类型' });
      continue;
    }
    if (rawType === 'SOA') {
      skipped += 1;
      continue;
    }
    if (!TYPE_SET.has(rawType)) {
      out.push({
        src: item.src,
        raw: line,
        name: owner || lastOwner,
        value: tok.slice(i + 1).join(' '),
        type: rawType,
        ttl: null,
        line: '',
        mx: null,
        fatal: `${rawType} 类型暂不支持导入`,
      });
      continue;
    }

    const name = relName(owner ?? lastOwner, origin, domain);
    if (owner) lastOwner = owner;

    let rdata = tok.slice(i + 1);
    let mx: number | null = null;
    if (rawType === 'MX' && rdata.length && /^\d+$/.test(rdata[0])) {
      mx = Number(rdata[0]);
      rdata = rdata.slice(1);
    }
    // TXT 的多个引号片段在 BIND 里是拼接关系
    let value = rawType === 'TXT' ? rdata.map(unquote).join('') : unquote(rdata.join(' '));

    out.push({
      src: item.src,
      raw: line,
      name,
      value: value.trim(),
      type: fixed || rawType,
      ttl: rowTtl ?? defaultTtl,
      line: '',
      mx,
    });
  }

  return { rows: out, skipped, origin };
}

/** ---------------- 统一后处理：校验 / 查重 / 冲突 ---------------- */

function finalize(raws: RawRow[], opts: ParseOptions): ImportRow[] {
  const existing = indexExisting(opts.existing || []);
  const mode = opts.mode || 'skip';
  const seen = new Map<string, number>();
  const out: ImportRow[] = [];

  raws.forEach((r, i) => {
    const row: ImportRow = {
      index: i + 1,
      src: r.src,
      raw: r.raw,
      name: r.name,
      value: r.value,
      type: String(r.type || '').toUpperCase(),
      ttl: r.ttl,
      line: r.line,
      mx: r.mx,
      state: 'ok',
      note: '',
      targets: [],
    };

    const fail = (note: string) => {
      row.state = 'invalid';
      row.note = note;
      out.push(row);
    };

    if (r.fatal) return fail(r.fatal);
    if (!row.name) return fail('缺少主机记录');
    if (row.name.length > 255) return fail('主机记录超过 255 个字符');
    if (!row.value) return fail('缺少记录值');
    if (!row.type) row.type = detectType(row.value);
    if (!row.type || row.type === '—') return fail('无法识别记录类型');
    if (!TYPE_SET.has(row.type)) return fail(`${row.type} 类型暂不支持导入`);
    if (row.type === 'A' && !isIPv4(row.value)) return fail('A 解析记录值应为 IPv4 地址');
    if (row.type === 'AAAA' && !isIPv6(row.value)) return fail('AAAA 解析记录值应为 IPv6 地址');
    if (row.type === 'CNAME' && /\s/.test(row.value)) return fail('CNAME 的值不能包含空格');
    if (row.type === 'CNAME' && row.value === row.name) return fail('CNAME 不能指向自己');

    const key = keyOf(row.name, row.type, row.value);
    const twin = seen.get(key);
    if (twin) {
      row.state = 'dup';
      row.note = `与第 ${twin} 行重复，导入时将保留首条`;
      out.push(row);
      return;
    }
    seen.set(key, row.index);

    if (existing.same.has(key)) {
      row.state = 'dup';
      row.note = '已存在完全相同的记录，导入时跳过';
      out.push(row);
      return;
    }

    const samePair = existing.pair.get(pairOf(row.name, row.type)) || [];
    if (mode === 'replace' && samePair.length) {
      row.state = 'conflict';
      row.targets = samePair;
      row.note = `将替换 ${samePair.length} 条同主机记录、同类型的解析记录`;
      out.push(row);
      return;
    }

    row.note = samePair.length ? `同主机记录、同类型已有 ${samePair.length} 条，导入后将并存` : '';
    out.push(row);
  });

  return out;
}

/** 把已有记录（跨域名复制）塞进同一套校验与冲突判定 */
export interface TransferItem {
  name: string;
  type: string;
  value: string;
  ttl?: number | null;
  line?: string;
  mx?: number | null;
  raw?: string;
  src?: number;
}

export function classifyRecords(items: TransferItem[], opts: ParseOptions = {}): ImportRow[] {
  const raws: RawRow[] = items.map((it, i) => ({
    src: it.src ?? i + 1,
    raw: it.raw ?? `${it.name} ${it.value}`,
    name: String(it.name ?? ''),
    value: String(it.value ?? ''),
    type: String(it.type ?? ''),
    ttl: it.ttl ?? null,
    line: String(it.line ?? ''),
    mx: it.mx ?? null,
  }));
  return finalize(raws, opts);
}

/** ---------------- 对外入口 ---------------- */

export function parseRecords(text: string, opts: ParseOptions = {}): ParseResult {
  const format = opts.format || detectFormat(text);
  const fixed = String(opts.type || '').trim().toUpperCase();
  let raws: RawRow[] = [];
  let skipped = 0;
  let origin = '';

  if (format === 'csv') raws = parseCsv(text, fixed);
  else if (format === 'zone') {
    const z = parseZone(text, fixed, String(opts.domain || ''));
    raws = z.rows;
    skipped = z.skipped;
    origin = z.origin;
  } else raws = parseText(text, fixed);

  return { rows: finalize(raws, opts), skipped, format, origin };
}

/** 兼容旧调用：只拿行 */
export function parseImport(text: string, opts: ParseOptions = {}): ImportRow[] {
  return parseRecords(text, opts).rows;
}

export function importStats(rows: ImportRow[]) {
  const ok = rows.filter((r) => r.state === 'ok').length;
  const conflict = rows.filter((r) => r.state === 'conflict').length;
  return {
    total: rows.length,
    ok,
    conflict,
    dup: rows.filter((r) => r.state === 'dup').length,
    invalid: rows.filter((r) => r.state === 'invalid').length,
    ready: ok + conflict,
  };
}

export interface ImportGroup {
  type: string;
  ttl: number;
  line: string;
  mx: number;
  rows: ImportRow[];
}

export interface ImportPlan {
  groups: ImportGroup[];
  /** 需要先删除的旧记录（replace 模式） */
  deletes: ExistingRecord[];
  add: number;
  replaceRows: number;
}

/**
 * 提交计划：同名同类型的不同 TTL / 线路 / MX 会拆成不同分组，
 * 一组一次 batch-add，避免逐条发请求，也不能把 TTL 600 和 60 混在一起写。
 */
export function buildImportPlan(rows: ImportRow[], base: { ttl: number; line: string; mx: number }): ImportPlan {
  const accept = rows.filter((r) => r.state === 'ok' || r.state === 'conflict');
  const del = new Map<string, ExistingRecord>();
  for (const r of accept) for (const t of r.targets) if (t.id) del.set(t.id, t);

  const groups = new Map<string, ImportGroup>();
  for (const r of accept) {
    const ttl = r.ttl ?? base.ttl;
    const line = r.line || base.line || '';
    const mx = r.mx ?? base.mx;
    const k = `${r.type}|${ttl}|${line}|${mx}`;
    if (!groups.has(k)) groups.set(k, { type: r.type, ttl, line, mx, rows: [] });
    groups.get(k)!.rows.push(r);
  }

  return {
    groups: [...groups.values()],
    deletes: [...del.values()],
    add: accept.length,
    replaceRows: accept.filter((r) => r.state === 'conflict').length,
  };
}

/** 后端线路可能是 { 名称: code }，也可能是数组；统一实现见 recordLines.ts */
export { normalizeLines } from './recordLines';

export class ImportPlanError extends Error {
  partial: { added: number; removed: number; failed: number };

  constructor(message: string, partial: { added: number; removed: number; failed: number }) {
    super(message);
    this.name = 'ImportPlanError';
    this.partial = partial;
  }
}

/**
 * 执行提交计划：先删后加，按分组、每 500 条一次请求。
 * 导入与跨域名复制共用，避免两处各写一遍「删几条、写几条、失败几条」。
 */
export async function executeImportPlan(
  domainId: number,
  plan: ImportPlan,
  opt: { remark?: string } = {},
): Promise<{ added: number; removed: number; failed: number }> {
  let added = 0;
  let removed = 0;
  let failed = 0;
  const fail = (msg: string): never => {
    throw new ImportPlanError(msg, { added, removed, failed });
  };

  // 删除失败就不要继续写，避免新旧值同时存在
  for (const d of plan.deletes) {
    const r = await api<any>('DELETE', `/domains/${domainId}/records/${encodeURIComponent(d.id)}`);
    if (r?.code !== 0) fail(r?.msg || `删除旧记录 ${d.name} 失败`);
    removed += 1;
  }

  for (const g of plan.groups) {
    for (let i = 0; i < g.rows.length; i += 500) {
      const chunk = g.rows.slice(i, i + 500);
      const res = await api<any>('POST', `/domains/${domainId}/records/batch-add`, {
        record: chunk.map((r) => `${r.name} ${r.value}`).join('\n'),
        type: g.type,
        line: g.line,
        ttl: g.ttl,
        mx: g.mx,
        remark: opt.remark || '',
      });
      if (res?.code !== 0) fail(res?.msg || '导入失败');
      const m = /成功(\d+)条，失败(\d+)条/.exec(String(res.msg || ''));
      if (m) {
        added += Number(m[1]);
        failed += Number(m[2]);
      } else added += chunk.length;
    }
  }

  return { added, removed, failed };
}
