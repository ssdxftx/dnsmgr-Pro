/**
 * 调度日历：把任务的「周期描述」还原成某个日期区间内的具体时刻。
 * 只做前端推演，不写入后端，也不改变任务本身的调度。
 */
import type { TaskKind, TaskVM } from './tasks';

export interface Slot {
  id: string;
  key: string;
  kind: TaskKind;
  title: string;
  target: string;
  date: string;
  times: string[];
  first: string;
  count: number;
  active: boolean;
  status: TaskVM['status'];
  statusText: string;
  recurring: boolean;
  rhythm: 'daily' | 'weekly' | 'interval' | 'once';
  conflict: boolean;
  task: TaskVM;
}

type Rule =
  | { type: 'daily'; at: number }
  | { type: 'weekly'; wd: number; at: number }
  | { type: 'interval'; step: number; anchor: number }
  | { type: 'once'; date: string; at: number }
  | null;

const WD: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
const MAX_PER_DAY = 48;

export const WEEK_LABEL = ['日', '一', '二', '三', '四', '五', '六'];

export function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export function dateKey(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateKey(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function plusDays(s: string, n: number) {
  const d = parseDateKey(s);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

export const addDays = plusDays;

function hmText(min: number) {
  return `${pad2(Math.floor(min / 60))}:${pad2(min % 60)}`;
}

function parseHM(v: any): number | null {
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const n = Number(m[1]) * 60 + Number(m[2]);
  return n >= 0 && n < 1440 ? n : null;
}

/** 从 next / last 运行时间里取「一天中的第几分钟」，用作周期任务的相位锚点 */
function anchorOf(t: TaskVM): number {
  const src = t.nextRun || t.lastRun;
  const m = String(src || '').match(/[ T](\d{2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

function dateOf(t: TaskVM): string {
  const m = String(t.nextRun || t.lastRun || '').match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function ruleOf(t: TaskVM): Rule {
  const raw = t.raw || {};
  if (t.kind === 'optimize') {
    const step = Number(raw.cycle || 0);
    if (step > 0) return { type: 'interval', step, anchor: anchorOf(t) };
  }
  if (t.kind === 'check') {
    const cycle = String(raw.cycle || '');
    if (cycle === 'daily') return { type: 'daily', at: parseHM(raw.run_time) ?? 240 };
    if (cycle === 'interval') return { type: 'interval', step: Math.max(5, Number(raw.interval_min) || 30), anchor: anchorOf(t) };
    if (cycle === 'hourly') return { type: 'interval', step: 60, anchor: anchorOf(t) };
  }
  if (t.kind === 'deploy') return null;

  const s = t.schedule || '';
  let m = s.match(/每天\s*(\d{1,2}):(\d{2})/);
  if (m) return { type: 'daily', at: Number(m[1]) * 60 + Number(m[2]) };
  m = s.match(/每周([一二三四五六日天])\s*(\d{1,2}):(\d{2})/);
  if (m) return { type: 'weekly', wd: WD[m[1]] ?? 1, at: Number(m[2]) * 60 + Number(m[3]) };
  m = s.match(/每\s*(\d+)\s*小时/);
  if (m) return { type: 'interval', step: Number(m[1]) * 60, anchor: anchorOf(t) };
  m = s.match(/每\s*(\d+)\s*分钟/);
  if (m) return { type: 'interval', step: Math.max(5, Number(m[1])), anchor: anchorOf(t) };
  if (/单次/.test(s) || Number(raw.type) === 2) {
    const at = parseHM(t.nextRun || raw.nexttimestr);
    const date = dateOf(t);
    if (date && at !== null) return { type: 'once', date, at };
  }
  return null;
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = from;
  for (let i = 0; i < 400 && cur <= to; i += 1) {
    out.push(cur);
    cur = plusDays(cur, 1);
  }
  return out;
}

/** 展开区间内所有任务的执行时刻，并标记同时段冲突 */
export function expandSlots(tasks: TaskVM[], from: string, to: string): Slot[] {
  const slots: Slot[] = [];
  const days = daysBetween(from, to);

  for (const t of tasks) {
    const rule = ruleOf(t);
    if (!rule) continue;

    for (const date of days) {
      const day = parseDateKey(date);
      let mins: number[] = [];

      if (rule.type === 'daily') mins = [rule.at];
      else if (rule.type === 'weekly') {
        if (day.getDay() === rule.wd) mins = [rule.at];
      } else if (rule.type === 'once') {
        if (rule.date === date) mins = [rule.at];
      } else if (rule.type === 'interval') {
        const step = Math.max(5, rule.step);
        const start = ((rule.anchor % step) + step) % step;
        for (let m = start; m < 1440 && mins.length < MAX_PER_DAY; m += step) mins.push(m);
      }

      if (!mins.length) continue;
      mins = [...new Set(mins)].sort((a, b) => a - b);
      slots.push({
        id: `${t.key}@${date}`,
        key: t.key,
        kind: t.kind,
        title: t.title,
        target: t.target,
        date,
        times: mins.map(hmText),
        first: hmText(mins[0]),
        count: mins.length,
        active: t.active,
        status: t.status,
        statusText: t.statusText,
        recurring: rule.type === 'daily' || rule.type === 'weekly' || rule.type === 'interval',
        rhythm: rule.type,
        conflict: false,
        task: t,
      });
    }
  }

  // 同时段判定：同一分钟里出现两个以上不同任务，视为撞车
  const byDate = new Map<string, Map<number, Set<string>>>();
  for (const s of slots) {
    if (!byDate.has(s.date)) byDate.set(s.date, new Map());
    const map = byDate.get(s.date)!;
    for (const time of s.times) {
      const min = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
      if (!map.has(min)) map.set(min, new Set());
      map.get(min)!.add(s.key);
    }
  }
  for (const s of slots) {
    const map = byDate.get(s.date)!;
    s.conflict = s.times.some((time) => {
      const min = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
      return (map.get(min)?.size || 0) > 1;
    });
  }

  return slots.sort((a, b) => (a.date === b.date ? a.first.localeCompare(b.first) : a.date.localeCompare(b.date)));
}

/** 月视图的 42 格（周一起始），返回日期与是否在当月 */
export function monthCells(year: number, month: number) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return { date: dateKey(d), day: d.getDate(), inMonth: d.getMonth() === month };
  });
}

/** 某一周（周一 → 周日）的 7 天 */
export function weekCells(date: string) {
  const d = parseDateKey(date);
  const offset = (d.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset + i);
    return { date: dateKey(x), day: x.getDate(), wd: x.getDay() };
  });
}

export function monthLabel(year: number, month: number) {
  return `${year} 年 ${month + 1} 月`;
}
