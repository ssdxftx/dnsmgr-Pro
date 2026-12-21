/**
 * 值班与交接。
 *
 * 这一层只解决一个问题：把「现在谁负责」变成可以查的东西。
 * 告警发给谁、交出去的事有没有人接、没人接多久之后找谁——都应该有答案，
 * 而不是存在排班表的 Excel 里和交班时的那句话里。
 */

export type ShiftRole = 'primary' | 'secondary' | 'lead';

export interface Person {
  id: string;
  name: string;
  role: string;
  dept: string;
  /** 头像底色用的色相，前端拼成 hsl */
  hue: number;
}

export interface ShiftSlot {
  role: ShiftRole;
  person: Person;
  /** 替班：原排班人休假或换班 */
  swapped?: boolean;
  note?: string;
  /** 替的是谁 */
  coverFor?: string;
}

export interface ShiftDay {
  /** 相对今天的天数，0 = 今天 */
  offset: number;
  slots: ShiftSlot[];
}

export type HandoffKind = 'watch' | 'todo' | 'incident' | 'change';

export interface HandoffItem {
  id: number;
  kind: HandoffKind;
  title: string;
  /** 为什么留给你 */
  why: string;
  /** 如果不做会怎样。这一句比「为什么」更重要 */
  risk: string;
  from: string;
  to: string;
  /** 多少分钟前交出去的 */
  atMinAgo: number;
  ack: boolean;
  ackAtMinAgo?: number;
  /** 超过这么久没确认就升级 */
  escalateAfterMin: number;
  escalatedTo?: string;
  /** 催过几次 */
  nags: number;
  ref?: { label: string; path: string };
}

export interface EscalationStep {
  level: number;
  afterMin: number;
  who: string;
  how: string;
  note: string;
}

export interface Leave {
  person: string;
  fromOffset: number;
  toOffset: number;
  reason: string;
  /** 顶班的人 */
  cover: string;
}

export interface Silence {
  id: number;
  target: string;
  /** 多少分钟后开始 */
  inMin: number;
  durationMin: number;
  reason: string;
  by: string;
  /** 已延长次数 */
  extended: number;
}

export interface Alarm {
  id: number;
  atMinAgo: number;
  kind: string;
  title: string;
  detail: string;
  /** 响应用时（分钟），没响应则为 undefined */
  ackMin?: number;
  by?: string;
}

export const ROLE_META: Record<ShiftRole, { label: string; short: string; duty: string }> = {
  primary: { label: '一线', short: '一线', duty: '一线：首先接收并判断告警' },
  secondary: { label: '二线', short: '二线', duty: '二线：一线 15 分钟未响应时接手' },
  lead: { label: '负责人', short: '负责人', duty: '负责人：负责停机、回滚及对外沟通的决策' },
};

export const KIND_META: Record<HandoffKind, { label: string; tone: string }> = {
  watch: { label: '观察', tone: 'watch' },
  todo: { label: '待办', tone: 'todo' },
  incident: { label: '事件', tone: 'incident' },
  change: { label: '变更', tone: 'change' },
};

export const SHIFT_START_HOUR = 9;

/* ------------------------------------------------------------------ */
/* 时间                                                                */
/* ------------------------------------------------------------------ */

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 第 offset 天的班次边界：当天 09:00 到次日 09:00 */
export function shiftBounds(offset: number, now: Date): { start: Date; end: Date } {
  const start = new Date(now);
  start.setHours(SHIFT_START_HOUR, 0, 0, 0);
  start.setDate(start.getDate() + offset);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

export function shiftRangeText(offset: number, now: Date): string {
  const { start, end } = shiftBounds(offset, now);
  return `${hhmm(start)} — 次日 ${hhmm(end)}`;
}

/** 当前时间落在哪一天的值班里（9 点前算前一天） */
export function currentOffset(now: Date): number {
  return now.getHours() < SHIFT_START_HOUR ? -1 : 0;
}

/** 离换班还有多少秒 */
export function remainSec(offset: number, now: Date): number {
  return Math.max(0, Math.round((shiftBounds(offset, now).end.getTime() - now.getTime()) / 1000));
}

/** 班次已经跑了多久（0–100） */
export function shiftProgress(offset: number, now: Date): number {
  const { start, end } = shiftBounds(offset, now);
  const total = end.getTime() - start.getTime();
  return Math.min(100, Math.max(0, ((now.getTime() - start.getTime()) / total) * 100));
}

export function fmtDur(sec: number): string {
  if (sec <= 0) return '0 分';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d} 天 ${h % 24} 小时`;
  }
  if (h > 0) return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
  return `${Math.max(1, m)} 分`;
}

export function dayLabel(offset: number, now: Date): string {
  const d = new Date(now);
  d.setDate(d.getDate() + offset);
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  if (offset === 0) return '今天';
  if (offset === 1) return '明天';
  if (offset === 2) return '后天';
  if (offset === -1) return '昨天';
  return wd;
}

export function dateLabel(offset: number, now: Date): string {
  const d = new Date(now);
  d.setDate(d.getDate() + offset);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function atText(minAgo: number): string {
  if (minAgo < 60) return `${minAgo} 分钟前`;
  const h = Math.floor(minAgo / 60);
  const m = minAgo % 60;
  return m ? `${h} 小时 ${m} 分前` : `${h} 小时前`;
}

/* ------------------------------------------------------------------ */
/* 交接状态                                                             */
/* ------------------------------------------------------------------ */

export type AckState = 'ack' | 'wait' | 'overdue';

export function ackState(item: HandoffItem): AckState {
  if (item.ack) return 'ack';
  return item.atMinAgo >= item.escalateAfterMin ? 'overdue' : 'wait';
}

/** 距离升级还有多久（秒）。已升级返回负数 */
export function escalateIn(item: HandoffItem): number {
  return (item.escalateAfterMin - item.atMinAgo) * 60;
}

export function ackSay(item: HandoffItem): string {
  const st = ackState(item);
  if (st === 'ack') return item.ackAtMinAgo !== undefined ? `${atText(item.ackAtMinAgo)}已接手` : '已接手';
  if (st === 'overdue') return `超过 ${fmtDur(item.escalateAfterMin * 60)}未确认`;
  return `还有 ${fmtDur(escalateIn(item))}升级`;
}

export function pendingOf(items: HandoffItem[]): HandoffItem[] {
  return items.filter((x) => !x.ack).sort((a, b) => b.atMinAgo - a.atMinAgo);
}

/* ------------------------------------------------------------------ */
/* 谁在班 / 下一班                                                      */
/* ------------------------------------------------------------------ */

export function slotsOf(days: ShiftDay[], offset: number): ShiftSlot[] {
  return days.find((d) => d.offset === offset)?.slots || [];
}

export function onDuty(days: ShiftDay[], now: Date): ShiftSlot[] {
  return slotsOf(days, currentOffset(now));
}

export function isOnDuty(days: ShiftDay[], name: string, now: Date): boolean {
  return onDuty(days, now).some((s) => s.person.name === name);
}

/** 我下一次值班：先看今天剩下的班，再看后面几天 */
export function nextShiftOf(days: ShiftDay[], name: string, now: Date): { offset: number; slot: ShiftSlot } | null {
  const from = currentOffset(now);
  for (const d of [...days].sort((a, b) => a.offset - b.offset)) {
    if (d.offset < from) continue;
    const slot = d.slots.find((s) => s.person.name === name);
    if (!slot) continue;
    // 今天的班已经结束就不算
    if (d.offset === from && remainSec(d.offset, now) <= 0) continue;
    return { offset: d.offset, slot };
  }
  return null;
}

export function leaveOf(leaves: Leave[], name: string, offset: number): Leave | null {
  return leaves.find((l) => l.person === name && offset >= l.fromOffset && offset <= l.toOffset) || null;
}

/* ------------------------------------------------------------------ */
/* 告警                                                                */
/* ------------------------------------------------------------------ */

export interface AlarmStat {
  total: number;
  acked: number;
  unacked: number;
  avgAckMin: number;
}

export function alarmStat(list: Alarm[]): AlarmStat {
  const acked = list.filter((a) => a.ackMin !== undefined);
  return {
    total: list.length,
    acked: acked.length,
    unacked: list.length - acked.length,
    avgAckMin: acked.length ? acked.reduce((s, a) => s + (a.ackMin || 0), 0) / acked.length : 0,
  };
}

export interface RouteRule {
  kind: string;
  to: ShiftRole;
  note: string;
}

/* ------------------------------------------------------------------ */
/* 校验                                                                */
/* ------------------------------------------------------------------ */

export interface OncallIssue {
  field: string;
  level: 'error' | 'warn';
  text: string;
}

export interface SwapDraft {
  withWho: string;
  offset: number;
  reason: string;
}

export function validateSwap(d: SwapDraft, days: ShiftDay[], me: string): OncallIssue[] {
  const out: OncallIssue[] = [];
  if (!d.withWho) out.push({ field: 'withWho', level: 'error', text: '请选择换班人员' });
  if (!d.reason.trim() || d.reason.trim().length < 6) {
    out.push({ field: 'reason', level: 'error', text: '请填写换班原因（至少 6 个字），便于对方判断是否接受' });
  }
  const mySlot = days.find((x) => x.offset === d.offset)?.slots.find((s) => s.person.name === me);
  if (!mySlot) out.push({ field: 'offset', level: 'error', text: '该日期并非你的排班' });
  if (d.withWho === me) out.push({ field: 'withWho', level: 'error', text: '不能与自己换班' });
  return out;
}

export function validateSilence(minutes: number, reason: string): OncallIssue[] {
  const out: OncallIssue[] = [];
  if (minutes <= 0) out.push({ field: 'minutes', level: 'error', text: '静默时长必须大于 0' });
  if (minutes > 120) {
    out.push({ field: 'minutes', level: 'warn', text: '静默超过 2 小时需负责人确认；长时间静默可能导致告警无法及时发现' });
  }
  if (!reason.trim()) out.push({ field: 'reason', level: 'error', text: '请填写静默原因，便于后续追溯' });
  return out;
}
