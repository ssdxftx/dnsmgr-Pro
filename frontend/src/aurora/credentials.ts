/**
 * 凭据轮换 · 生命周期模型
 *
 * 服务商页回答「这把钥匙现在开得了门吗」。这里回答时间那个问题：
 * 它已经用了多久、答应过什么时候换、换的那天会不会撞上别的事。
 *
 * 一个必须说清的前提：云厂商的 AccessKey 大多**没有到期日**。
 * 所以界面里不能写「密钥已过期」，只能写「超期 41 天未轮换」——
 * 不换它不会失效，它会一直有效，直到泄露的那天。
 */

export type CredSource = 'dns' | 'cdn' | 'cert';
export type CredScope = 'full' | 'readonly' | 'project';
export type CredState = 'fail' | 'overdue' | 'soon' | 'ok' | 'none' | 'exempt' | 'off';

export interface CredImpact {
  domains: number;
  sites: number;
  certs: number;
}

export interface CredKey {
  key: string;
  source: CredSource;
  id: number;
  name: string;
  /** 服务商键名，用于取 logo 与名称 */
  type: string;
  /** 凭据尾号 */
  tail: string;
  /** 这把钥匙第一次录入的日期 */
  createdAt: string;
  /** 上次轮换日期；null = 从接入起没换过 */
  rotatedAt: string | null;
  /** 承诺的轮换周期（天）；0 = 没设，等于永不轮换 */
  cycleDays: number;
  owner: string;
  scope: CredScope;
  impact: CredImpact;
  disabled?: boolean;
  /** 最近一次探测失败（凭据失效） */
  failing?: boolean;
  /** 失败归因：auth=钥匙坏了、perm=权限不够、net=连不上。告警口径按这个分 */
  errorType?: string;
  /** 按约定不参与轮换的理由（内网自建、无密钥概念） */
  exempt?: string;
  /** 特殊情况：已弃用等 */
  note?: string;
}

/* ---------------- 日期 ---------------- */

const DAY = 86400000;

export function parseDay(s: string): number {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1).getTime();
}

export function todayStr(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(s: string, n: number): string {
  const t = new Date(parseDay(s) + n * DAY);
  return todayStr(t);
}

/** b − a，单位天（四舍五入，抵消夏令时的一小时误差） */
export function dayDiff(a: string, b: string): number {
  return Math.round((parseDay(b) - parseDay(a)) / DAY);
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekdayOf(s: string): string {
  return WEEK[new Date(parseDay(s)).getDay()];
}

/** 5-12 → 05-12；不在今年时带上年份 */
export function shortDate(s: string, today = todayStr()): string {
  if (!s) return '';
  return s.slice(0, 4) === today.slice(0, 4) ? s.slice(5, 10) : s.slice(0, 10);
}

/* ---------------- 状态 ---------------- */

export function impactTotal(i: CredImpact): number {
  return i.domains + i.sites + i.certs;
}

/** 计时起点：换过就从换的那天算，没换过从接入那天算 */
export function baseDayOf(k: CredKey): string {
  return k.rotatedAt || k.createdAt;
}

export function ageDaysOf(k: CredKey, today = todayStr()): number {
  return Math.max(0, dayDiff(k.createdAt, today));
}

/** 计划轮换日；未设轮换周期返回 null */
export function dueDayOf(k: CredKey): string | null {
  if (!k.cycleDays) return null;
  return addDays(baseDayOf(k), k.cycleDays);
}

/** 距离计划日还有几天；负数表示已超期。未设轮换周期返回 null */
export function daysLeftOf(k: CredKey, today = todayStr()): number | null {
  const due = dueDayOf(k);
  return due ? dayDiff(today, due) : null;
}

export function stateOf(k: CredKey, today = todayStr()): CredState {
  if (k.disabled) return 'off';
  if (k.exempt) return 'exempt';
  if (k.failing) return 'fail';
  if (!k.cycleDays) return 'none';
  const left = daysLeftOf(k, today)!;
  if (left < 0) return 'overdue';
  if (left <= 14) return 'soon';
  return 'ok';
}

export const STATE_META: Record<CredState, { label: string; tone: string; hint: string }> = {
  fail: { label: '凭据失效', tone: 'danger', hint: '现在就已经调不通了，影响范围里的资源下一次同步就会报错' },
  overdue: { label: '超期未换', tone: 'danger', hint: '超过轮换周期，但还在生效——不换不会自己失效，只会一直有效下去' },
  soon: { label: '即将到期', tone: 'warn', hint: '在轮换周期内，但已经该排进日程了' },
  ok: { label: '在轮换周期内', tone: 'ok', hint: '距离计划轮换日还有余量' },
  none: { label: '未设轮换周期', tone: 'warn', hint: '从没设过轮换周期，等于承诺一直不换' },
  exempt: { label: '不轮换', tone: 'neutral', hint: '按约定不按轮换周期管理，理由写在条目里' },
  off: { label: '已停用', tone: 'neutral', hint: '不参与同步，也不进轮换队列' },
};

/** 越大越该先处理 */
export function urgencyOf(k: CredKey, today = todayStr()): number {
  const s = stateOf(k, today);
  const left = daysLeftOf(k, today);
  // 已经坏了的排在最前，超期再久也压不过它：一个是「现在就报错」，一个是「将来会报错」
  if (s === 'fail') return 2000;
  if (s === 'exempt' || s === 'off') return 0;

  let base = 0;
  if (s === 'overdue') base = 800 + Math.min(300, -left!);
  else if (s === 'soon') base = 500 + (14 - left!);
  else if (s === 'none') base = 300;
  else base = 100;
  // 没有任何资源在用的钥匙，超期再久也不急：换错了没人受影响，反而可以顺手删掉。
  // 压到 290，意思是「排在所有有资源的异常之后，但仍在队列里，别让它消失」。
  if (impactTotal(k.impact) === 0) base = Math.min(base, 290);
  return base;
}

export function queueOf(keys: CredKey[], today = todayStr()): CredKey[] {
  return keys
    .filter((k) => {
      const s = stateOf(k, today);
      return s !== 'ok' && s !== 'off' && s !== 'exempt';
    })
    .sort((a, b) => urgencyOf(b, today) - urgencyOf(a, today) || impactTotal(b.impact) - impactTotal(a.impact));
}

/* ---------------- 文案 ---------------- */

export function ageTextOf(days: number): string {
  if (days < 1) return '今天';
  if (days < 45) return `${days} 天`;
  if (days < 365) return `${Math.round(days / 30)} 个月`;
  const y = Math.floor(days / 365);
  const m = Math.round((days % 365) / 30);
  return m >= 1 ? `${y} 年 ${m} 个月` : `${y} 年`;
}

/** 状态后面那句具体的话：超期 41 天 / 还剩 6 天 / 未设轮换周期 */
export function leftTextOf(k: CredKey, today = todayStr()): string {
  const s = stateOf(k, today);
  if (s === 'off') return k.note || '不参与同步';
  if (s === 'exempt') return k.exempt || '不按周期管理';
  if (s === 'fail') return '已验证失败';
  if (s === 'none') return '未设轮换周期';
  const left = daysLeftOf(k, today)!;
  if (left < 0) return `超期 ${-left} 天`;
  if (left === 0) return '今天到期';
  return `还剩 ${left} 天`;
}

export const SCOPE_META: Record<CredScope, { label: string; tone: string; hint: string }> = {
  full: { label: '全量权限', tone: 'danger', hint: '这把钥匙能改这个账号下的一切：解析、证书、账单都可能被改写' },
  readonly: { label: '只读', tone: 'ok', hint: '只能读，最坏情况是泄露了别人能看到你的配置' },
  project: { label: '项目级', tone: 'info', hint: '限定在某个项目 / 资源组内，影响范围天然有边界' },
};

/* ---------------- 轮换日程 ---------------- */

export interface PlanDay {
  date: string;
  keys: CredKey[];
  /** 非空表示这天不适合变更 */
  frozen?: string;
}

/** 冻结窗口：不排轮换的日子 */
export function frozenOf(date: string): string | null {
  const d = new Date(parseDay(date));
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  const lastDay = new Date(y, m + 1, 0).getDate();

  if ((m === 11 && day >= 24) || (m === 0 && day <= 2)) return '跨年变更冻结';
  if (day === lastDay) return '月末结算，不排变更';
  if (day === 1) return '月初报表，不排变更';
  const wd = d.getDay();
  if (wd === 0 || wd === 6) return '周末，只走值班';
  return null;
}

/** 同一天最多排几把钥匙：换钥要人盯着，一天两把已经是上限 */
export const PER_DAY = 2;

export function planOf(keys: CredKey[], today = todayStr(), days = 35): PlanDay[] {
  // 先按紧急度排序再排日期：否则「按账户 id 遍历」会让已失效的钥匙排到超期的后面
  const pending = keys
    .filter((k) => {
      const s = stateOf(k, today);
      return s !== 'ok' && s !== 'off' && s !== 'exempt' && impactTotal(k.impact) > 0;
    })
    .sort((a, b) => urgencyOf(b, today) - urgencyOf(a, today));

  const load: Record<string, number> = {};
  const out: PlanDay[] = [];

  for (const k of pending) {
    const due = dueDayOf(k) || addDays(today, 7);
    // 最早明天；已经超期的也从明天开始，不排「昨天」
    let cur = dueDayOf(k) && dayDiff(today, due) > 1 ? due : addDays(today, 1);
    let guard = 0;
    while (guard++ < days) {
      const frozen = frozenOf(cur);
      const used = load[cur] || 0;
      if (!frozen && used < PER_DAY) break;
      cur = addDays(cur, 1);
    }
    if (dayDiff(today, cur) > days) continue;
    load[cur] = (load[cur] || 0) + 1;
    const hit = out.find((p) => p.date === cur);
    if (hit) hit.keys.push(k);
    else out.push({ date: cur, keys: [k] });
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** 排期本身的问题：同一天太挤、撞上冻结 */
export function planWarnings(plan: PlanDay[], today = todayStr()): string[] {
  const out: string[] = [];
  for (const p of plan) {
    if (p.keys.length > PER_DAY) out.push(`${shortDate(p.date, today)} 排了 ${p.keys.length} 把钥匙，建议拆到相邻两天`);
  }
  return out;
}

/** 权限过大的钥匙：全量权限 + 至少 3 个资源靠它活着 */
export function broadKeys(keys: CredKey[]): CredKey[] {
  return keys
    .filter((k) => !k.disabled && k.scope === 'full' && impactTotal(k.impact) >= 3)
    .sort((a, b) => impactTotal(b.impact) - impactTotal(a.impact));
}

/* ---------------- 顶部结论 ---------------- */

export interface CredBrief {
  tone: 'danger' | 'warn' | 'ok';
  title: string;
  sub: string;
}

export function briefOf(keys: CredKey[], today = todayStr()): CredBrief {
  const live = keys.filter((k) => !k.disabled);
  const fail = live.filter((k) => stateOf(k, today) === 'fail');
  const overdue = live.filter((k) => stateOf(k, today) === 'overdue');
  const none = live.filter((k) => stateOf(k, today) === 'none');
  const noImpact = live.filter((k) => impactTotal(k.impact) === 0 && !k.failing);

  if (fail.length) {
    const worst = fail.sort((a, b) => impactTotal(b.impact) - impactTotal(a.impact))[0];
    return {
      tone: 'danger',
      title: `${fail.length} 把钥匙已经调不通`,
      sub: `${worst.name} 名下有 ${impactTotal(worst.impact)} 个资源，下一次同步就会失败——先验证，再轮换。`,
    };
  }
  if (overdue.length) {
    const worst = overdue.sort((a, b) => (daysLeftOf(a, today) || 0) - (daysLeftOf(b, today) || 0))[0];
    return {
      tone: 'danger',
      title: `${overdue.length} 把钥匙超过轮换周期`,
      sub: `最久的是 ${worst.name}，超期 ${-daysLeftOf(worst, today)!} 天。它们还在生效，所以没人会发现。`,
    };
  }
  if (none.length) {
    return {
      tone: 'warn',
      title: `${none.length} 把钥匙没有轮换周期`,
      sub: '未设轮换周期不等于安全：等于它们从接入那天起就不会再换，直到你手动处理。',
    };
  }
  if (noImpact.length) {
    return {
      tone: 'warn',
      title: '全部在轮换周期内',
      sub: `另外 ${noImpact.length} 把钥匙名下已经没有资源，可以顺手删掉，减少泄露面。`,
    };
  }
  return { tone: 'ok', title: '全部在轮换周期内', sub: '最近的计划轮换也在两周以外，暂时不用管。' };
}
