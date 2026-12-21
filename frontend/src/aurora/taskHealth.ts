/**
 * 任务中心的心跳模型。
 *
 * 任务列表能回答「有哪些自动化」，但回答不了「它们还在动吗」。
 * 一个 cron 写错的任务永远显示「已启用」，一个被平台限流停掉的任务
 * 会一直停留在「上次成功」那一刻——这两类问题都长得很健康。
 *
 * 所以这里只用两样东西做判断：上次运行、下次运行。有周期就能算出
 * 「它本该跑几次、实际跑了几次」，剩下的都是文案工作。
 */
import type { TaskVM } from './tasks';

/**
 * `off` 与 `none` 是两件事，别合并：
 * off = 那天它本来就没在跑（停用 / 单次任务），有依据；
 * none = 那天的记录不存在，不知道跑没跑——第 68 阶段之前的历史全是这一种。
 */
export type BeatState = 'success' | 'partial' | 'failed' | 'missed' | 'off' | 'none';

export type HealthState = 'healthy' | 'late' | 'stalled' | 'paused' | 'pending' | 'event' | 'once';

export interface Beat {
  /** 11-30 */
  day: string;
  /** 周一 */
  week: string;
  state: BeatState;
  /** 「03:00 · 41 秒」这类细节，抽屉里用 */
  note: string;
}

export interface TaskHealth {
  key: string;
  state: HealthState;
  label: string;
  tone: string;
  /** 表格「心跳」列的主文案 */
  headline: string;
  /** 副文案，通常是下次运行时间或原因 */
  sub: string;
  sinceMin: number | null;
  periodMin: number | null;
  dueAt: string;
  /** 下次运行已经过去多少分钟；负数表示还没到 */
  lagMin: number;
  /** 这一轮欠了几次 */
  missedRuns: number;
  /** 为什么是现在这个状态——直接写给人看 */
  reason: string;
  beats: Beat[];
  /** 近 7 天按时率 0-100；没有应跑记录时为 null */
  score: number | null;
  success: number;
  partial: number;
  failed: number;
  missed: number;
}

export const HEALTH_META: Record<HealthState, { label: string; tone: string; color: string }> = {
  healthy: { label: '按计划', tone: 'ok', color: 'var(--ok)' },
  late: { label: '执行延迟', tone: 'warn', color: 'var(--warn)' },
  stalled: { label: '已停止调度', tone: 'danger', color: 'var(--danger)' },
  paused: { label: '已暂停', tone: 'neutral', color: 'var(--text-4)' },
  pending: { label: '待首次执行', tone: 'info', color: 'var(--info)' },
  event: { label: '事件触发', tone: 'violet', color: 'var(--violet)' },
  once: { label: '单次待执行', tone: 'info', color: 'var(--info)' },
};

export const BEAT_META: Record<BeatState, { label: string; color: string }> = {
  success: { label: '成功', color: 'var(--ok)' },
  partial: { label: '部分成功', color: 'var(--warn)' },
  failed: { label: '失败', color: 'var(--danger)' },
  missed: { label: '漏执行', color: 'var(--violet)' },
  off: { label: '未运行', color: 'var(--line-2)' },
  none: { label: '无运行记录', color: 'transparent' },
};

/* ---------------- 时间 ---------------- */

/** '2026-12-06 20:00' → 时间戳；空值、'0'、'未运行' 一律当没有 */
export function parseWhen(v: string | null | undefined): number | null {
  const s = String(v || '').trim();
  if (!s || s === '0' || s === '未运行' || s === '无') return null;
  const t = new Date(s.replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : null;
}

/** 周期（分钟）。返回 null 表示这条任务不是按固定周期跑的 */
export function periodOf(schedule: string): number | null {
  const s = String(schedule || '').trim();
  if (!s) return null;
  if (/证书|触发|事件/.test(s)) return null;
  if (/单次/.test(s)) return null;

  const daily = /^每天/.exec(s);
  if (daily) {
    // 「每天 00:00」也可能是「每天两次」——这里按天算，够用了
    const twice = /每天\s*(\d+)\s*次/.exec(s);
    if (twice) return Math.round(1440 / Math.max(1, Number(twice[1])));
    return 1440;
  }
  if (/^每周/.test(s)) return 10080;
  if (/^每小时/.test(s)) return 60;

  const min = /每\s*(\d+)\s*分钟/.exec(s);
  if (min) return Math.max(1, Number(min[1]));
  const hour = /每\s*(\d+)\s*(小时|钟头)/.exec(s);
  if (hour) return Math.max(1, Number(hour[1]) * 60);
  const day = /每\s*(\d+)\s*天/.exec(s);
  if (day) return Math.max(1, Number(day[1]) * 1440);
  if (/每\s*小时/.test(s)) return 60;

  return null;
}

export function relText(min: number | null): string {
  if (min === null || !Number.isFinite(min)) return '—';
  const m = Math.max(0, Math.round(min));
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r && h < 6 ? `${h} 小时 ${r} 分前` : `${h} 小时前`;
  }
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return h && d < 3 ? `${d} 天 ${h} 小时前` : `${d} 天前`;
}

/** 往后看：还有多久 / 已经过去多久 */
export function dueText(min: number): string {
  const m = Math.round(min);
  const abs = Math.abs(m);
  const tail =
    abs < 1 ? '不到 1 分钟' : abs < 60 ? `${abs} 分钟` : abs < 1440 ? `${Math.floor(abs / 60)} 小时` : `${Math.floor(abs / 1440)} 天`;
  return m >= 0 ? `已过 ${tail}` : `还有 ${tail}`;
}

/** 纯时长：92 小时读不出来是几天 */
export function spanText(min: number): string {
  const m = Math.max(1, Math.round(min));
  if (m < 60) return `${m} 分钟`;
  if (m < 1440) return `${Math.floor(m / 60)} 小时${m % 60 ? ` ${m % 60} 分` : ''}`;
  return `${Math.floor(m / 1440)} 天 ${Math.floor((m % 1440) / 60)} 小时`;
}

export function clockOf(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------------- 7 天格子 ---------------- */

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function emptyBeats(now: number): Beat[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now - (6 - i) * 86400000);
    const p = (n: number) => String(n).padStart(2, '0');
    return {
      day: `${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      week: WEEK[d.getDay()],
      state: 'off' as BeatState,
      note: '没有运行',
    };
  });
}

/** 用 mock（或后端）给的 7 字符编码铺格子：s 成功 / p 部分 / f 失败 / m 漏跑 / - 未运行 */
export function decodeBeats(code: string | undefined, now: number, times?: string[], days?: string[]): Beat[] {
  const beats = emptyBeats(now);
  const raw = String(code || '').padEnd(7, '-').slice(-7);
  const year = new Date(now).getFullYear();
  for (let i = 0; i < 7; i += 1) {
    // 后端给的日期优先：跨过零点时前端自己算的 7 天会和记录错开一格
    if (days?.[i]) {
      beats[i].day = days[i];
      const d = new Date(`${year}-${days[i]}T09:00:00`);
      if (Number.isFinite(d.getTime())) beats[i].week = WEEK[d.getDay()];
    }
    const c = raw[i];
    const state: BeatState =
      c === 's' ? 'success'
      : c === 'p' ? 'partial'
      : c === 'f' ? 'failed'
      : c === 'm' ? 'missed'
      : c === '?' ? 'none'
      : 'off';
    beats[i].state = state;
    const t = times?.[i];
    beats[i].note = t || BEAT_META[state].label;
  }
  return beats;
}

/* ---------------- 单任务判定 ---------------- */

function countBeats(beats: Beat[]) {
  let success = 0;
  let partial = 0;
  let failed = 0;
  let missed = 0;
  beats.forEach((b) => {
    if (b.state === 'success') success += 1;
    else if (b.state === 'partial') partial += 1;
    else if (b.state === 'failed') failed += 1;
    else if (b.state === 'missed') missed += 1;
  });
  const due = success + partial + failed + missed;
  return { success, partial, failed, missed, due };
}

export function healthOf(t: TaskVM, now: number, beats: Beat[]): TaskHealth {
  const period = periodOf(t.schedule);
  const last = parseWhen(t.lastRun);
  const next = parseWhen(t.nextRun);
  const sinceMin = last === null ? null : (now - last) / 60000;
  const lagMin = next === null ? NaN : (now - next) / 60000;
  // 从没跑过就不该有节奏记录：否则会出现「从未运行」旁边挂着几个绿格子
  const effBeats = last === null ? beats.map((b) => ({ ...b, state: 'off' as BeatState, note: '没有运行' })) : beats;
  const stat = countBeats(effBeats);
  const score = stat.due ? Math.round((stat.success / stat.due) * 100) : null;

  const base = {
    key: t.key,
    sinceMin,
    periodMin: period,
    dueAt: t.nextRun || '',
    lagMin: Number.isFinite(lagMin) ? lagMin : 0,
    missedRuns: 0,
    beats: effBeats,
    score,
    success: stat.success,
    partial: stat.partial,
    failed: stat.failed,
    missed: stat.missed,
  };

  if (!t.active) {
    // 暂停也要给出「停了多久」：临时暂停变成忘了开，是这一页最常见的坑
    const days = sinceMin === null ? null : Math.floor(sinceMin / 1440);
    return {
      ...base,
      state: 'paused',
      label: '已暂停',
      tone: 'neutral',
      headline: sinceMin === null ? '从未运行' : `已停止 ${relText(sinceMin).replace('前', '').trim()}`,
      sub: '调度已关闭，不会自行触发',
      reason:
        days !== null && days >= 7
          ? `任务已暂停 ${days} 天。如仅需跳过一次执行，请及时恢复；暂停期间依赖该任务的自动化将不会运行。`
          : '调度已关闭，不会自行触发；手动运行不受影响。',
    };
  }

  if (period === null) {
    const isOnce = /单次/.test(t.schedule);
    const isEvent = /证书|触发|事件/.test(t.schedule);
    if (isOnce) {
      return {
        ...base,
        state: 'once',
        label: '待执行',
        tone: 'info',
        headline: next ? clockOf(next) : '未排期',
        sub: next ? dueText(-lagMin) : '单次任务',
        reason: next
          ? `单次任务将在 ${clockOf(next)} 执行一次，完成后不再触发。`
          : '单次任务尚未排定执行时间，不会自动触发。',
      };
    }
    if (isEvent) {
      // 事件触发没有「该跑没跑」，但「上次那一次成了没有」仍然重要：
      // 事件驱动的部署失败一次，就没有下一次自动重试
      // 跳过「未运行」和「无记录」：这两种都不是一次执行结果
      const lastBeat = [...effBeats].reverse().find((b) => b.state !== 'off' && b.state !== 'none');
      const bad = lastBeat?.state === 'failed' || lastBeat?.state === 'partial';
      const stale = sinceMin !== null && sinceMin > 43200;
      const label = bad
        ? lastBeat?.state === 'failed'
          ? '上次失败'
          : '上次部分成功'
        : stale
          ? '久未触发'
          : '事件触发';
      return {
        ...base,
        state: 'event',
        label,
        tone: bad ? (lastBeat?.state === 'failed' ? 'danger' : 'warn') : stale ? 'warn' : 'violet',
        headline: last === null ? '从未触发' : relText(sinceMin),
        sub: last === null ? '上游事件还没发生过' : '由证书事件触发',
        reason: bad
          ? `上次触发结果为${lastBeat?.state === 'failed' ? '失败' : '部分成功'}（${lastBeat?.day}）。事件驱动任务无固定周期，上次执行失败后需手动重新执行。`
          : last === null
            ? '此类任务由证书签发或续期事件触发，上游事件尚未发生，因此从未运行，并非故障。'
            : stale
              ? `已 ${Math.round(sinceMin / 1440)} 天未触发。可能是上游（证书签发 / 续期）长期未发生，或事件未正确接入。`
              : '此类任务由证书签发或续期事件触发，无固定周期，不适用按周期执行的判断标准。',
      };
    }
    return {
      ...base,
      state: 'event',
      label: '手动',
      tone: 'neutral',
      headline: last === null ? '从未运行' : relText(sinceMin),
      sub: '只能手动触发',
      reason: '未配置执行周期，仅支持手动触发。',
    };
  }

  // 有固定周期
  if (last === null) {
    if (next === null) {
      return {
        ...base,
        state: 'pending',
        label: '待首次执行',
        tone: 'info',
        headline: '从未运行',
        sub: '也没有排定下次时间',
        reason: '任务已启用，但尚无执行记录且未计算下次执行时间，请检查调度配置。',
      };
    }
    if (lagMin > 0) {
      return {
        ...base,
        state: 'stalled',
        label: '首次执行未启动',
        tone: 'danger',
        headline: '从未运行',
        sub: `计划执行时间 ${clockOf(next)}`,
        missedRuns: Math.max(1, Math.floor(lagMin / period)),
        reason: `计划于 ${clockOf(next)} 首次执行，已超过预定时间（${dueText(lagMin)}）。请检查调度配置或服务状态。`,
      };
    }
    return {
      ...base,
      state: 'pending',
      label: '待首次执行',
      tone: 'info',
      headline: '从未运行',
      sub: `首次 ${clockOf(next)}`,
      reason: `尚未到达首次执行时间（${clockOf(next)}），当前未运行属正常。`,
    };
  }

  if (next === null) {
    return {
      ...base,
      state: 'stalled',
      label: '未计算下次时间',
      tone: 'danger',
      headline: relText(sinceMin),
      sub: '下次执行时间未设置',
      reason: '上次执行结束后未计算出下次执行时间，任务将不会自动触发，请检查调度配置。',
    };
  }

  if (lagMin <= 0) {
    const dueIn = -lagMin;
    return {
      ...base,
      state: 'healthy',
      label: '按计划',
      tone: 'ok',
      headline: relText(sinceMin),
      sub: `${dueIn < 60 ? `${Math.round(dueIn)} 分钟后` : `${Math.round(dueIn / 60)} 小时后`}执行`,
      reason: `上次执行 ${clockOf(last)}，下次执行 ${clockOf(next)}，执行节奏正常。`,
    };
  }

  // 欠跑次数要看「上次成功之后本该跑几次」：只按 next 算会少算掉中间那几轮
  const missCount = Math.max(Math.floor(lagMin / period), Math.floor((sinceMin ?? 0) / period), 1);

  // 已经过了下次时间，但在容忍窗口内（调度器本来就有秒级抖动）
  if (lagMin <= Math.max(5, period * 0.1)) {
    return {
      ...base,
      state: 'healthy',
      label: '按计划',
      tone: 'ok',
      headline: `已到执行时间`,
      sub: `${clockOf(next)} 批次正在执行`,
      reason: `距计划执行时间仅 ${Math.round(lagMin)} 分钟，处于正常调度误差范围内。`,
    };
  }

  const missed = Math.floor(lagMin / period);
  // 「停摆」要够得上：至少 6 小时或 3 个周期，否则 4 小时没跑就说停摆，标题会失去分量
  if (lagMin > Math.max(360, period * 3)) {
    return {
      ...base,
      state: 'stalled',
      label: '已停止调度',
      tone: 'danger',
      // 「5 天前」读起来像「5 天前跑过一次」，改用「停了 5 天」才说得清现在是什么状态
      headline: `已停止 ${relText(sinceMin).replace('前', '').trim()}`,
      sub: `计划执行时间 ${clockOf(next)}`,
      missedRuns: missCount,
      reason: `已超过计划执行时间 ${spanText(lagMin)}，按周期推算漏执行 ${missCount} 次。请检查调度任务是否正常运行。`,
    };
  }

  return {
    ...base,
    state: 'late',
    label: '执行延迟',
    tone: 'warn',
    headline: relText(sinceMin),
    sub: `计划执行时间 ${clockOf(next)}`,
    missedRuns: missCount,
    reason: `已超过计划执行时间 ${spanText(lagMin)}，任务可能仍在队列中等待。若连续两轮出现，请检查调度服务。`,
  };
}

/* ---------------- 全量 ---------------- */

export interface Fleet {
  total: number;
  active: number;
  healthy: number;
  late: number;
  stalled: number;
  paused: number;
  passive: number;
  /** 近 7 天该跑的次数（按格子统计） */
  due: number;
  onTime: number;
  punctual: number;
  failed: number;
  missed: number;
  partial: number;
  /** 页头那句结论 */
  headline: string;
  note: string;
}

export function fleetOf(list: TaskHealth[]): Fleet {
  const total = list.length;
  const active = list.filter((h) => h.state !== 'paused').length;
  const healthy = list.filter((h) => h.state === 'healthy').length;
  const late = list.filter((h) => h.state === 'late').length;
  const stalled = list.filter((h) => h.state === 'stalled').length;
  const paused = list.filter((h) => h.state === 'paused').length;
  const passive = list.filter((h) => h.state === 'event' || h.state === 'once' || h.state === 'pending').length;

  const due = list.reduce((n, h) => n + h.success + h.partial + h.failed + h.missed, 0);
  const onTime = list.reduce((n, h) => n + h.success, 0);
  const failed = list.reduce((n, h) => n + h.failed, 0);
  const missed = list.reduce((n, h) => n + h.missed, 0);
  const partial = list.reduce((n, h) => n + h.partial, 0);
  const punctual = due ? Math.round((onTime / due) * 100) : 100;

  const parts: string[] = [];
  if (healthy) parts.push(`${healthy} 个按计划`);
  if (late) parts.push(`${late} 个执行延迟`);
  if (stalled) parts.push(`${stalled} 个已停止调度`);
  if (paused) parts.push(`${paused} 个暂停`);

  let headline = '';
  if (stalled) headline = `${stalled} 个已启用任务已停止调度。`;
  else if (late) headline = `${late} 个任务执行延迟，待处理队列可能积压。`;
  else if (due && punctual < 95) headline = `近 7 天按时率 ${punctual}%，有 ${due - onTime} 次未按时完成。`;
  else headline = `${active} 个已启用任务均按计划执行。`;

  return {
    total,
    active,
    healthy,
    late,
    stalled,
    paused,
    passive,
    due,
    onTime,
    punctual,
    failed,
    missed,
    partial,
    headline,
    note: `${active} 个已启用：${parts.join('，') || '暂无'}`,
  };
}

/* ---------------- 按目标分组 ---------------- */

export interface TargetGroup {
  key: string;
  domain: string;
  tasks: TaskVM[];
  health: TaskHealth[];
  worst: HealthState;
  summary: string;
}

/** 任务指向的域名：raw.domain 最可靠，其次 URL 列表，最后从标题里正则捞 */
export function domainOf(t: TaskVM): string {
  const raw = t.raw || {};
  const d = String(raw.domain || raw.domain_name || '').trim();
  if (d) return d.toLowerCase();

  // 预热 / 刷新任务没有 domain 字段，但 urls 里全是同一个站点的地址
  // （兼容三种形状：换行分隔的字符串、字符串数组、{ url } 数组）
  const rawUrls = raw.urls;
  const list = Array.isArray(rawUrls) ? rawUrls : String(rawUrls || '').split('\n');
  for (const u of list) {
    const href = typeof u === 'string' ? u : String(u?.url || '');
    const host = /^https?:\/\/([^/]+)/i.exec(href.trim())?.[1];
    if (host) return host.toLowerCase();
  }

  const m = /([a-z0-9-]+\.)+[a-z]{2,}/i.exec(`${t.title} ${t.target}`);
  return m ? m[0].toLowerCase() : '未绑定域名';
}

const SEVERITY: Record<HealthState, number> = {
  stalled: 5,
  late: 4,
  paused: 2,
  pending: 1,
  event: 0,
  once: 0,
  healthy: 0,
};

export function groupByDomain(tasks: TaskVM[], health: Map<string, TaskHealth>): TargetGroup[] {
  const map = new Map<string, TaskVM[]>();
  tasks.forEach((t) => {
    const d = domainOf(t);
    if (!map.has(d)) map.set(d, []);
    map.get(d)!.push(t);
  });

  return [...map.entries()]
    .map(([domain, list]) => {
      const hs = list.map((t) => health.get(t.key)).filter(Boolean) as TaskHealth[];
      const worst = hs.reduce<HealthState>((w, h) => (SEVERITY[h.state] > SEVERITY[w] ? h.state : w), 'healthy');
      const running = hs.filter((h) => h.state !== 'paused').length;
      const bad = hs.filter((h) => h.state === 'stalled' || h.state === 'late').length;
      return {
        key: domain,
        domain,
        tasks: list,
        health: hs,
        worst,
        summary: bad ? `${list.length} 个自动化 · ${bad} 个异常` : `${list.length} 个自动化 · ${running} 个运行中`,
      };
    })
    .sort((a, b) => SEVERITY[b.worst] - SEVERITY[a.worst] || b.tasks.length - a.tasks.length || a.domain.localeCompare(b.domain));
}

/** 页头那句「该跑 N 次、跑了 M 次」 */
export function cadenceLine(f: Fleet): string {
  if (!f.due) return '近 7 天没有按周期的执行记录';
  return `近 7 天按周期应执行 ${f.due} 次，按时完成 ${f.onTime} 次${
    f.partial ? `，部分成功 ${f.partial} 次` : ''
  }${f.missed ? `，漏执行 ${f.missed} 次` : ''}${f.failed ? `，失败 ${f.failed} 次` : ''}。`;
}
