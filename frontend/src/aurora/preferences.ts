/**
 * 个人偏好 · 数据模型
 *
 * 这一页的判断标准只有一条：改完能不能立刻看出来。
 * 看不出来的偏好（语言、时区、条数）才需要「实时预览」这一栏替它证明。
 */

export type ThemePref = 'dark' | 'light' | 'system';
export type DensityPref = 'compact' | 'cozy' | 'wide';

export interface Prefs {
  theme: ThemePref;
  density: DensityPref;
  motion: boolean;
  lang: 'zh-CN' | 'en-US';
  tz: 'browser' | 'Asia/Shanghai' | 'UTC';
  timeFormat: '24' | '12';
  dateFormat: 'ymd' | 'dmy';
  landing: '/v2/overview' | '/v2/domains' | '/v2/tasks' | '/v2/sites';
  pageSize: 25 | 50 | 100;
  rowOpen: 'drawer' | 'page';
  browserNotify: boolean;
  sound: boolean;
  importantOnly: boolean;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
}

export const DEFAULTS: Prefs = {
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

export const THEMES: { value: ThemePref; label: string; desc: string; swatch: string[] }[] = [
  { value: 'dark', label: '深色', desc: '默认主题，适合机房与夜班环境，长时间使用不易疲劳', swatch: ['#06080f', '#0d1119', '#2be8b0'] },
  { value: 'light', label: '浅色', desc: '适合白天与投屏场景，对比度符合 WCAG AA 标准', swatch: ['#f6f8fb', '#ffffff', '#0f9d76'] },
  { value: 'system', label: '跟随系统', desc: '跟随操作系统外观设置自动切换深浅主题', swatch: ['#06080f', '#f6f8fb', '#2be8b0'] },
];

export const DENSITIES: { value: DensityPref; label: string; desc: string; rows: number }[] = [
  { value: 'compact', label: '紧凑', desc: '一屏看更多行，适合大表格核对', rows: 7 },
  { value: 'cozy', label: '标准', desc: '默认行高，鼠标与触屏都好点', rows: 6 },
  { value: 'wide', label: '宽松', desc: '行间距更大，触屏为主时更稳', rows: 5 },
];

export const TZS = [
  { value: 'Asia/Shanghai' as const, label: 'Asia/Shanghai · UTC+8', desc: '北京时间，与证书到期、任务日志一致' },
  { value: 'UTC' as const, label: 'UTC · UTC+0', desc: '跨时区协作时用，与服务器日志一致' },
  { value: 'browser' as const, label: '跟随浏览器', desc: '根据当前设备时区自动判断，更换设备后可能不同' },
];

export const LANDINGS = [
  { value: '/v2/overview' as const, label: '总览' },
  { value: '/v2/domains' as const, label: '域名' },
  { value: '/v2/tasks' as const, label: '任务' },
  { value: '/v2/sites' as const, label: '站点' },
];

/*
 * 这里原来有一份 PREFS_META：写死的账号（ops / 运维 / 3 台可信设备）
 * 和一个假的「上次同步时间」。第 70 阶段把账号信息接到 /account/security、
 * 同步时间接到 /preferences 的 savedAt，这份常量就没用了——删掉，
 * 免得以后有人又把它当数据源。
 */

/** 与 DEFAULTS 比较，返回偏离的项数与键 */
export function diffOf(p: Prefs) {
  const keys = Object.keys(DEFAULTS) as (keyof Prefs)[];
  return keys.filter((k) => JSON.stringify(p[k]) !== JSON.stringify(DEFAULTS[k]));
}

export function resolveTheme(t: ThemePref): 'dark' | 'light' {
  if (t !== 'system') return t;
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function tzLabel(t: Prefs['tz']) {
  return TZS.find((x) => x.value === t)?.label.split(' · ')[0] || t;
}

/** 按偏好格式化时间：24/12 小时制 + 日期顺序 */
export function fmtByPref(d: Date, p: Prefs) {
  const pad = (n: number) => String(n).padStart(2, '0');
  let h = d.getHours();
  let suffix = '';
  if (p.timeFormat === '12') {
    suffix = h >= 12 ? ' PM' : ' AM';
    h = h % 12 || 12;
  }
  const time = `${p.timeFormat === '12' ? h : pad(h)}:${pad(d.getMinutes())}${suffix}`;
  const date =
    p.dateFormat === 'ymd'
      ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  return { date, time };
}
