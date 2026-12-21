// 总览：不是把九个模块的数字摆在一起，而是回答「今天该先看什么」。

export interface PulseEvent {
  atMinAgo: number;
  kind: 'alert' | 'incident' | 'change' | 'task';
  tone: 'danger' | 'warn' | 'info';
  title: string;
  ref: string;
}

export interface PulseTodo {
  tone: string;
  kind: string;
  title: string;
  meta: string;
  cta: string;
  to: string;
}

export interface Pulse {
  me: { name: string; role: string };
  health: { score: number; level: string; dims?: number; basis?: string };
  counts: { domains: number; sites: number; certs: number; accounts: number; tasks: number };
  now: {
    alerts: {
      available: boolean;
      open: number;
      unacked: number;
      overdue: number;
      top: { title: string; sev: string; startMinAgo: number } | null;
      /** 超时里最久的那条（只有事件型）。结论带用它举例，别拿状态型顶替 */
      overdueTop?: { title: string; sev: string; startMinAgo: number } | null;
    };
    tasks: { available: boolean; total: number; overdue: number; failed: number };
    certs: { available: boolean; total: number; expiring: number; expired: number };
    credentials: { available: boolean; total: number; failing: number };
    /**
     * 以下五项都还没有表。`available: false` 时页面显示「未接入」，
     * 不显示 0——把「没有数据」画成 0，等于告诉运维「今天没人找你」。
     */
    incidents: { available: boolean; live: number; top: { title: string; code: string; minutes: number; users: number } | null };
    approvals: { available: boolean; pending: number; soonest: { title: string; no: string; expireInSec: number } | null };
    oncall: { available: boolean; name: string; role: string; endsInMin: number };
    actions: { available: boolean; overdue: number; open: number };
  };
  timeline: PulseEvent[];
  todos: PulseTodo[];
  activity: { id: number; who: string; what: string; module: string; atMinAgo: number }[];
  /** 还没有数据源的维度名，与 now 里的 available:false 对应 */
  missing?: string[];
}

export function greetingOf(hour: number): string {
  if (hour < 5) return '凌晨好';
  if (hour < 11) return '上午好';
  if (hour < 13) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function dateLineOf(d: Date): string {
  const w = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${w}`;
}

export function fmtSpan(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h < 24) return r ? `${h} 小时 ${r} 分` : `${h} 小时`;
  return `${Math.floor(h / 24)} 天`;
}

export function fmtNum(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')} 万`;
  return String(n);
}

/** 页头那一句：先给结论，再给数字 */
export function leadOf(p: Pulse): string {
  const parts: string[] = [];
  // 事故维度没接入时不能断言「没有未恢复的事故」——那是不知道，不是没有
  if (p.now.incidents.available && p.now.incidents.live) {
    parts.push(`${p.now.incidents.live} 起事故尚未恢复`);
  }
  if (p.now.alerts.open) parts.push(`${p.now.alerts.open} 条告警处于触发状态`);
  const todo = p.todos.length;
  if (!parts.length) {
    const tail = p.now.alerts.available ? '例行巡检与到期提醒均正常运行。' : '';
    return `当前没有触发中的告警。${tail}`;
  }
  return `${parts.join('、')}；${todo ? `${todo} 项待办需处理。` : '当前告警均已有人认领。'}`;
}

export interface Brief {
  tone: string;
  title: string;
  sub: string;
  to: string;
  cta: string;
}

/** 结论带：只讲最该动手的那一件 */
export function briefOf(p: Pulse): Brief {
  const inc = p.now.incidents;
  if (inc.live && inc.top) {
    return {
      tone: 'danger',
      title: `「${inc.top.title}」尚未恢复`,
      sub: `已持续 ${fmtSpan(inc.top.minutes)}，影响 ${fmtNum(inc.top.users)} 位用户。请优先恢复服务。`,
      to: '/v2/incidents',
      cta: '查看进展',
    };
  }
  const a = p.now.alerts;
  if (a.overdue) {
    // 举例必须用「超时的那条」：状态型（证书还有 28 天到期）不进超时列表，拿它举例会自相矛盾
    const worst = a.overdueTop ?? a.top;
    return {
      tone: 'warn',
      title: `${a.overdue} 条告警超过了认领时限`,
      sub: worst ? `最久的是「${worst.title}」，已持续 ${fmtSpan(worst.startMinAgo)}。` : '请查看认领情况。',
      to: '/v2/alerts',
      cta: '去认领',
    };
  }
  if (p.now.approvals.soonest) {
    const s = p.now.approvals.soonest;
    return {
      tone: 'warn',
      title: `有一个变更等你的批准，${Math.max(1, Math.round(s.expireInSec / 3600))} 小时后失效`,
      sub: `${s.no} · ${s.title}`,
      to: '/v2/approvals',
      cta: '去审批',
    };
  }
  if (p.now.actions.overdue) {
    return {
      tone: 'accent',
      title: `${p.now.actions.overdue} 条复盘行动项已经逾期`,
      sub: '复盘中的行动项需明确负责人与截止时间。',
      to: '/v2/incidents',
      cta: '去处理',
    };
  }
  /* 走到这里只是「没有超时告警 / 快过期的审批 / 逾期行动项」，
     不代表没事——证书过期、凭据探测失败、任务漏跑都在 todos 里。
     直接说「没有等你决定的事」会和下面那张待办卡自相矛盾（实测出现过：上面写没有事，下面列 3 条）。 */
  const first = p.todos[0];
  if (first) {
    return { tone: first.tone, title: first.title, sub: first.meta, to: first.to, cta: first.cta };
  }

  /* 兜底那句话只能陈述已知的：审批与行动项还没数据源时，不能替它们打包票 */
  const gaps: string[] = [];
  if (!p.now.approvals.available) gaps.push('审批');
  if (!p.now.actions.available) gaps.push('行动项');
  const sub = a.open
    ? `还有 ${a.open} 条告警处于触发状态，均未超过认领时限${gaps.length ? `；${gaps.join('、')}状态暂不可用` : ''}。`
    : gaps.length
      ? `当前告警均已有人认领。${gaps.join('、')}状态暂不可用，请稍后再查看。`
      : '当前告警均已有人认领，审批无积压，行动项均在期限内。';
  return {
    tone: 'calm',
    title: '今天没有待处理事项',
    sub,
    to: '/v2/availability',
    cta: '查看可用性',
  };
}

export interface Tick {
  label: string;
  pct: number;
}

/** 24 小时轴的刻度：每 3 小时一个，末端是「现在」 */
export function ticksOf(now: Date): Tick[] {
  const out: Tick[] = [];
  for (let i = 8; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 3 * 3600 * 1000);
    out.push({
      label: i === 0 ? '现在' : `${String(d.getHours()).padStart(2, '0')}:00`,
      pct: ((8 - i) / 8) * 100,
    });
  }
  return out;
}

/** 事件在轴上的位置：0 分钟前在最右，24 小时前在最左 */
export function eventPct(atMinAgo: number): number {
  return Math.max(0, Math.min(100, (1 - atMinAgo / 1440) * 100));
}

/** 时间轴上的点会重叠，按顺序上下错开三档 */
export function stackIndex(list: PulseEvent[], i: number): number {
  const p = eventPct(list[i].atMinAgo);
  let n = 0;
  for (let j = 0; j < i; j++) {
    if (Math.abs(eventPct(list[j].atMinAgo) - p) < 1.4) n++;
  }
  return n % 3;
}

export interface HourBar {
  hour: number;
  label: string;
  count: number;
  tone: string;
  h: number;
}

/** 24 小时的密度柱：比散点更能看出「什么时候开始忙」 */
export function hourBars(list: PulseEvent[], now: Date): HourBar[] {
  const nowH = now.getHours();
  const bars: HourBar[] = [];
  for (let i = 23; i >= 0; i--) {
    const h = (nowH - i + 24) % 24;
    bars.push({ hour: h, label: String(h).padStart(2, '0'), count: 0, tone: 'info', h: 0 });
  }
  const idx = new Map<number, number>();
  bars.forEach((b, i) => idx.set(b.hour, i));
  list.forEach((e) => {
    const d = new Date(now.getTime() - e.atMinAgo * 60000);
    const i = idx.get(d.getHours());
    if (i == null) return;
    const b = bars[i];
    b.count += 1;
    if (e.tone === 'danger') b.tone = 'danger';
    else if (e.tone === 'warn' && b.tone !== 'danger') b.tone = 'warn';
  });
  const max = Math.max(1, ...bars.map((b) => b.count));
  bars.forEach((b) => (b.h = b.count ? Math.max(12, (b.count / max) * 100) : 0));
  return bars;
}

export function shortAgo(min: number): string {
  const m = Math.round(min);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}

export function hourOf(atMinAgo: number, now: Date): string {
  const d = new Date(now.getTime() - atMinAgo * 60000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 今日事件计数（按类型） */
export function todayCounts(list: PulseEvent[]) {
  return {
    alert: list.filter((e) => e.kind === 'alert').length,
    incident: list.filter((e) => e.kind === 'incident').length,
    change: list.filter((e) => e.kind === 'change').length,
    task: list.filter((e) => e.kind === 'task').length,
  };
}
