// 个人偏好：账号级，不是浏览器级。
//
// 为什么落库：主题、密度、语言这些现在存在 localStorage，换台机器就没了；
// 更麻烦的是「同一台机器几个人轮流用」，A 的偏好会跟着 B 走。
//
// 存的是一份 JSON，不是 16 个列：偏好会增删字段（这半年已经加过 quietFrom/To），
// 每加一个改一次表结构不划算。代价是必须自己校验——所以下面有一张规则表，
// 逐字段裁：类型不对、取值不在枚举里、超长的，一律丢掉并回退到默认。
//
// 丢字段而不是报错，是因为前端先上了新字段、后端还没跟上，是常态。
// 那种时候保存不该失败，只是那个字段暂时不生效。

import { query, table } from '../../db.js';

export type ThemePref = 'dark' | 'light' | 'system';
export type DensityPref = 'compact' | 'cozy' | 'wide';

export interface PrefValues {
  theme: ThemePref;
  density: DensityPref;
  motion: boolean;
  lang: 'zh-CN' | 'en-US';
  tz: 'browser' | 'Asia/Shanghai' | 'UTC';
  timeFormat: '24' | '12';
  dateFormat: 'ymd' | 'dmy';
  landing: string;
  pageSize: 25 | 50 | 100;
  rowOpen: 'drawer' | 'page';
  browserNotify: boolean;
  sound: boolean;
  importantOnly: boolean;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
}

/** 前端 DEFAULTS 的镜像。两边都改才算改完——但这里只做兜底，不当真值用 */
export const DEFAULTS: PrefValues = {
  theme: 'dark',
  density: 'cozy',
  motion: true,
  lang: 'zh-CN',
  tz: 'Asia/Shanghai',
  timeFormat: '24',
  dateFormat: 'ymd',
  landing: '/v2/overview',
  pageSize: 25,
  rowOpen: 'drawer',
  browserNotify: true,
  sound: false,
  importantOnly: true,
  quiet: true,
  quietFrom: '23:00',
  quietTo: '08:00',
};

type Rule =
  | { kind: 'enum'; values: readonly any[] }
  | { kind: 'bool' }
  | { kind: 'time' }
  | { kind: 'text'; max: number };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const RULES: Record<string, Rule> = {
  theme: { kind: 'enum', values: ['dark', 'light', 'system'] },
  density: { kind: 'enum', values: ['compact', 'cozy', 'wide'] },
  motion: { kind: 'bool' },
  lang: { kind: 'enum', values: ['zh-CN', 'en-US'] },
  tz: { kind: 'enum', values: ['browser', 'Asia/Shanghai', 'UTC'] },
  timeFormat: { kind: 'enum', values: ['24', '12'] },
  dateFormat: { kind: 'enum', values: ['ymd', 'dmy'] },
  // 落地页只允许站内四个主入口：允许任意字符串就等于允许存 javascript: 这类东西，
  // 虽然这里只用来 router.push，但没必要留这个口子
  landing: { kind: 'enum', values: ['/v2/overview', '/v2/domains', '/v2/tasks', '/v2/sites'] },
  pageSize: { kind: 'enum', values: [25, 50, 100] },
  rowOpen: { kind: 'enum', values: ['drawer', 'page'] },
  browserNotify: { kind: 'bool' },
  sound: { kind: 'bool' },
  importantOnly: { kind: 'bool' },
  quiet: { kind: 'bool' },
  quietFrom: { kind: 'time' },
  quietTo: { kind: 'time' },
};

/** 逐字段裁：留下合法的，丢掉非法的，未传的字段不出现（调用方据此判断「没改」） */
export function sanitizePrefs(input: any): Partial<PrefValues> {
  const out: Record<string, any> = {};
  if (!input || typeof input !== 'object') return out;
  for (const [key, rule] of Object.entries(RULES)) {
    const v = (input as any)[key];
    if (v === undefined || v === null) continue;
    if (rule.kind === 'bool') {
      if (typeof v === 'boolean') out[key] = v;
      continue;
    }
    if (rule.kind === 'enum') {
      if (rule.values.includes(v)) out[key] = v;
      continue;
    }
    if (rule.kind === 'time') {
      const s = String(v);
      if (HHMM.test(s)) out[key] = s;
      continue;
    }
    if (rule.kind === 'text') {
      const s = String(v).slice(0, rule.max);
      if (s) out[key] = s;
    }
  }
  return out as Partial<PrefValues>;
}

export function mergePrefs(saved: any): PrefValues {
  return { ...DEFAULTS, ...sanitizePrefs(saved) };
}

/**
 * 读这个人的偏好。没存过就返回默认值——不写库（读接口不该产生写）。
 * 表不在时也返回默认值：升级过程中先起服务再迁移是常态。
 */
export async function readPrefs(uid: number): Promise<{ prefs: PrefValues; savedAt: string; stored: boolean }> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) return { prefs: { ...DEFAULTS }, savedAt: '', stored: false };
  try {
    const rows = await query<any>(`SELECT prefs, updatetime FROM ${table('user_pref')} WHERE uid = ?`, [id]);
    const row = rows[0];
    if (!row) return { prefs: { ...DEFAULTS }, savedAt: '', stored: false };
    let raw: any = {};
    try {
      raw = JSON.parse(String(row.prefs || '{}'));
    } catch {
      // 存坏了就当没存过：一个坏 JSON 不该让整页偏好打不开
      raw = {};
    }
    return { prefs: mergePrefs(raw), savedAt: String(row.updatetime || ''), stored: true };
  } catch {
    return { prefs: { ...DEFAULTS }, savedAt: '', stored: false };
  }
}

export async function savePrefs(uid: number, patch: any): Promise<{ prefs: PrefValues; changed: string[] }> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) throw new Error('未登录');
  const clean = sanitizePrefs(patch);
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;

  const cur = await readPrefs(id);
  const next = { ...cur.prefs, ...clean };
  // 只记真正变了哪些字段：审计里写「偏好已保存」等于没写
  const changed = Object.keys(clean).filter(
    (k) => JSON.stringify((clean as any)[k]) !== JSON.stringify((cur.prefs as any)[k]),
  );

  await query(
    `INSERT INTO ${table('user_pref')} (uid, prefs, updatetime) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE prefs = VALUES(prefs), updatetime = VALUES(updatetime)`,
    [id, JSON.stringify(next), stamp],
  );
  return { prefs: next, changed };
}
