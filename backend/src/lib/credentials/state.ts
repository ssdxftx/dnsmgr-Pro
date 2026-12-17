// 凭据中心的判定中枢：状态、紧急度、冻结窗口、自动排期。
// 这些规则必须与前端 src/aurora/credentials.ts 完全一致——两边算出不同的「超期天数」，
// 运维就会同时看到两个数字，然后哪个都不信。后端是权威，前端只在 mock 模式下用本地实现。

export type CredState = 'fail' | 'overdue' | 'soon' | 'ok' | 'none' | 'exempt' | 'off';

export interface CredImpact {
  domains: number;
  sites: number;
  certs: number;
}

export interface CredKeyInput {
  key: string;
  source: 'dns' | 'cdn' | 'cert';
  id: number;
  name: string;
  type: string;
  tail: string;
  createdAt: string;
  rotatedAt: string | null;
  cycleDays: number;
  owner: string;
  scope: string;
  impact: CredImpact;
  disabled?: boolean;
  failing?: boolean;
  errorType?: string;
  exempt?: string;
  note?: string;
}

/** 即将到期窗口：14 天内该排期了 */
export const SOON_DAYS = 14;

/** 只报超期 30 天以上：18 把钥匙里 5 把超期，全报就变成运营债清单，没人看 */
export const OVERDUE_ALERT_DAYS = 30;

const pad2 = (n: number) => String(n).padStart(2, '0');

export function dayStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayStr(now = new Date()): string {
  return dayStr(now);
}

/** 一律按本地零点解析，避免 toISOString 的 UTC 偏移把日期挪一天 */
export function parseDay(s: string): Date {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

export function addDays(s: string, n: number): string {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return dayStr(d);
}

/** 从 a 到 b 有多少天（b - a）。与前端 credentials.ts 的 dayDiff 语义保持一致 */
export function dayDiff(a: string, b: string): number {
  const ms = parseDay(b).getTime() - parseDay(a).getTime();
  return Math.round(ms / 86400000);
}

/** 计划日：换过就按上次轮换算，没换过按接入日算；没设周期返回 null */
export function dueDayOf(k: Pick<CredKeyInput, 'createdAt' | 'rotatedAt' | 'cycleDays'>): string | null {
  if (!k.cycleDays) return null;
  const base = k.rotatedAt || k.createdAt;
  if (!base) return null;
  return addDays(String(base).slice(0, 10), Number(k.cycleDays));
}

/** 还差多少天到期（负数=已超期） */
export function leftDaysOf(k: CredKeyInput, today: string): number | null {
  const due = dueDayOf(k);
  // 负数表示已过计划日
  return due ? dayDiff(today, due) : null;
}

/**
 * 判定顺序：停用 > 不轮换 > 失效 > 超期 > 即将到期 > 没有周期 > 正常。
 * 一把钥匙同时「失效」和「超期 300 天」时只能说一个——说失效，那才是今天要处理的事。
 */
export function stateOf(k: CredKeyInput, today: string): CredState {
  if (k.disabled) return 'off';
  if (k.exempt) return 'exempt';
  if (k.failing) return 'fail';
  const left = leftDaysOf(k, today);
  if (left === null) return 'none';
  if (left < 0) return 'overdue';
  if (left <= SOON_DAYS) return 'soon';
  return 'ok';
}

export function leftTextOf(k: CredKeyInput, today: string): string {
  const s = stateOf(k, today);
  if (s === 'off') return k.note || '不参与同步';
  if (s === 'exempt') return k.exempt || '不按周期管理';
  const left = leftDaysOf(k, today);
  if (left === null) return '没设周期';
  if (left < 0) return `超期 ${-left} 天`;
  if (left === 0) return '今天到期';
  return `还剩 ${left} 天`;
}

function impactTotal(i: CredImpact): number {
  return Number(i.domains || 0) + Number(i.sites || 0) + Number(i.certs || 0);
}

/**
 * 紧急度：已失效永远最前；没有任何资源在用的钥匙压到 290——
 * 低于「没有周期」（300）、高于「正常」（100），意思是排在所有有资源的异常之后，但仍在队列里。
 */
export function urgencyOf(k: CredKeyInput, today: string): number {
  const s = stateOf(k, today);
  if (s === 'fail') return 2000;
  if (s === 'exempt' || s === 'off') return 0;
  const left = leftDaysOf(k, today);
  let base = 100;
  if (s === 'overdue' && left !== null) base = 800 + Math.min(300, -left);
  else if (s === 'soon' && left !== null) base = 500 + (SOON_DAYS - left);
  else if (s === 'none') base = 300;
  if (impactTotal(k.impact) === 0) base = Math.min(base, 290);
  return base;
}

/** 冻结窗口：跨年、月末结算、月初报表、周末 */
export function frozenOf(day: string): string | null {
  const d = parseDay(day);
  const md = day.slice(5);
  if (md >= '12-24' || md <= '01-02') return '跨年变更冻结';
  if (md === '11-30' || md === '12-01') return md === '11-30' ? '月末结算，不排变更' : '月初报表，不排变更';
  const w = d.getDay();
  if (w === 0 || w === 6) return '周末，只走值班';
  return null;
}

export interface PlanDay {
  date: string;
  keys: string[];
}

/** 自动排期：先按紧急度排序，再按天分配，每天最多 2 把，跳过冻结窗口，从明天开始 */
export function planOf(keys: CredKeyInput[], today: string, days = 20, perDay = 2): PlanDay[] {
  const queue = keys
    .filter((k) => {
      const s = stateOf(k, today);
      return s !== 'ok' && s !== 'off' && s !== 'exempt' && impactTotal(k.impact) > 0;
    })
    .sort((a, b) => urgencyOf(b, today) - urgencyOf(a, today));
  const out: PlanDay[] = [];
  let cur = addDays(today, 1);
  let i = 0;
  for (let d = 0; d < days * 2 && i < queue.length; d++) {
    if (!frozenOf(cur)) {
      const slice = queue.slice(i, i + perDay).map((k) => k.key);
      if (slice.length) out.push({ date: cur, keys: slice });
      i += slice.length;
    }
    cur = addDays(cur, 1);
  }
  return out;
}
