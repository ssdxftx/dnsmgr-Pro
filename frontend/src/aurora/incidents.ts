// 事故复盘：一次事故不是一条告警，是多条信号、几次变更和一堆人工动作缠在一起。
// 这里把「发生了什么、影响了谁、为什么、下次怎么不犯」放成一条能回放的线。

export type IncSev = 'sev1' | 'sev2' | 'sev3';
export type IncState = 'ongoing' | 'mitigated' | 'reviewing' | 'closed';
export type IncEventKind = 'detect' | 'alert' | 'change' | 'manual' | 'mitigate' | 'recover' | 'note';
export type ActionState = 'todo' | 'doing' | 'done' | 'dropped';

export interface IncRef {
  label: string;
  to: string;
}

export interface IncEvent {
  atMinAgo: number;
  kind: IncEventKind;
  text: string;
  by?: string;
  ref?: IncRef;
  /** 关键节点：会在顶部那条阶段轴上占一个刻度 */
  milestone?: boolean;
}

export interface Why {
  q: string;
  a: string;
}

export interface IncAction {
  id: number;
  text: string;
  owner: string;
  /** 相对今天的天数：负数=已逾期，0=今天到期 */
  dueDay: number;
  state: ActionState;
  note?: string;
}

export interface Incident {
  id: number;
  code: string;
  title: string;
  sev: IncSev;
  state: IncState;
  /** 首次感知（用户受影响）距今多少分钟 */
  startMinAgo: number;
  /** 完全恢复距今多少分钟；未恢复为空 */
  endMinAgo?: number | null;
  summary: string;
  rootCause: string;
  impact: {
    users: number;
    failRate: number;
    requests: number;
    sites: string[];
    /** 是否有对外可见的影响（决定要不要发公告） */
    external: boolean;
  };
  /** 失败率采样，用于详情顶部的小曲线 */
  curve: number[];
  timeline: IncEvent[];
  whys: Why[];
  good: string[];
  bad: string[];
  actions: IncAction[];
  related: string[];
  /** 值班人 */
  owner: string;
  /** 是否已经发过对外公告 */
  announced: boolean;
  /** 当前用户是否可推进状态 / 编辑复盘 / 维护行动项（管理员或负责人） */
  canManage?: boolean;
}

export const SEV_META: Record<IncSev, { label: string; short: string; rank: number; tone: string }> = {
  sev1: { label: '一级 · 全站不可用', short: 'SEV1', rank: 3, tone: 'danger' },
  sev2: { label: '二级 · 部分功能受损', short: 'SEV2', rank: 2, tone: 'warn' },
  sev3: { label: '三级 · 体验下降', short: 'SEV3', rank: 1, tone: 'info' },
};

export const STATE_META: Record<IncState, { label: string; tone: string; hint: string }> = {
  ongoing: { label: '进行中', tone: 'danger', hint: '尚未恢复，需先处理' },
  mitigated: { label: '已缓解', tone: 'warn', hint: '影响已停止，根因尚未修复' },
  reviewing: { label: '复盘中', tone: 'info', hint: '复盘结论撰写中，行动项尚未确定' },
  closed: { label: '已关闭', tone: 'ok', hint: '行动项已排期或已完成' },
};

export const EVENT_META: Record<IncEventKind, { label: string; tone: string }> = {
  detect: { label: '发现', tone: 'info' },
  alert: { label: '告警', tone: 'danger' },
  change: { label: '变更', tone: 'violet' },
  manual: { label: '人工', tone: 'accent' },
  mitigate: { label: '缓解', tone: 'warn' },
  recover: { label: '恢复', tone: 'ok' },
  note: { label: '备注', tone: 'muted' },
};

export const ACTION_META: Record<ActionState, { label: string; tone: string }> = {
  todo: { label: '未开始', tone: 'muted' },
  doing: { label: '进行中', tone: 'warn' },
  done: { label: '已完成', tone: 'ok' },
  dropped: { label: '已放弃', tone: 'muted' },
};

/** 事故持续分钟：进行中的算到「现在」 */
export function durationMin(inc: Incident, elapsedMin: number): number {
  // endMinAgo 越小越新；没恢复的用「负的已过分钟」表示现在之后，这样 start - end = start + elapsed
  const end = inc.endMinAgo != null ? inc.endMinAgo : -elapsedMin;
  return Math.max(1, inc.startMinAgo - end);
}

export function fmtDur(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h < 24) return r ? `${h} 小时 ${r} 分` : `${h} 小时`;
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`;
}

/** 绝对时刻 HH:mm */
export function clockOf(minAgo: number, base: number): string {
  const d = new Date(base - minAgo * 60000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 影响人数：1.2 万 / 3400 人 */
export function fmtPeople(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')} 万`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

/** 关键节点：从时间线里挑出发现 / 缓解 / 恢复三个时刻 */
export function milestones(inc: Incident): { key: IncEventKind; atMinAgo: number; label: string }[] {
  const pick = (k: IncEventKind) => inc.timeline.find((e) => e.kind === k);
  const out: { key: IncEventKind; atMinAgo: number; label: string }[] = [];
  const d = pick('detect') || pick('alert');
  const m = pick('mitigate');
  const r = pick('recover');
  if (d) out.push({ key: d.kind, atMinAgo: d.atMinAgo, label: '发现' });
  if (m) out.push({ key: 'mitigate', atMinAgo: m.atMinAgo, label: '缓解' });
  if (r) out.push({ key: 'recover', atMinAgo: r.atMinAgo, label: '恢复' });
  return out;
}

/** 从受影响（startMinAgo）到某个节点用了多少分钟 */
export function untilMilestone(inc: Incident, atMinAgo: number): number {
  return Math.max(0, inc.startMinAgo - atMinAgo);
}

export interface ActionStats {
  total: number;
  done: number;
  doing: number;
  todo: number;
  overdue: number;
  percent: number;
}

export function actionStats(inc: Incident): ActionStats {
  const list = inc.actions.filter((a) => a.state !== 'dropped');
  const done = list.filter((a) => a.state === 'done').length;
  const doing = list.filter((a) => a.state === 'doing').length;
  const todo = list.filter((a) => a.state === 'todo').length;
  const overdue = list.filter((a) => a.state !== 'done' && a.dueDay < 0).length;
  return {
    total: list.length,
    done,
    doing,
    todo,
    overdue,
    percent: list.length ? Math.round((done / list.length) * 100) : 0,
  };
}

export function allActions(list: Incident[]): IncAction[] {
  return list.flatMap((i) => i.actions.map((a) => ({ ...a, _inc: i.code }) as IncAction & { _inc: string }));
}

/** 到期文案：逾期 3 天 / 今天到期 / 5 天后 */
export function dueText(day: number): string {
  if (day < 0) return `逾期 ${-day} 天`;
  if (day === 0) return '今天到期';
  if (day === 1) return '明天到期';
  return `${day} 天后`;
}

export function dueTone(day: number, state: ActionState): string {
  if (state === 'done' || state === 'dropped') return 'muted';
  if (day < 0) return 'danger';
  if (day <= 2) return 'warn';
  return 'muted';
}

/** 一句话结论：进行中的事故先说要紧的，其余的看行动项 */
export function briefOf(list: Incident[], elapsedMin: number): { tone: string; title: string; sub: string } {
  const live = list.filter((i) => i.state === 'ongoing');
  const review = list.filter((i) => i.state === 'mitigated' || i.state === 'reviewing');
  const overdue = allActions(list).filter((a) => a.state !== 'done' && a.state !== 'dropped' && a.dueDay < 0);
  if (live.length) {
    const w = live.slice().sort((a, b) => SEV_META[b.sev].rank - SEV_META[a.sev].rank)[0];
    return {
      tone: 'danger',
      title: `${live.length} 起事故仍在进行：${w.title}`,
      sub: `已持续 ${fmtDur(durationMin(w, elapsedMin))}，${w.impact.sites.length ? `涉及 ${w.impact.sites.length} 项资源` : '影响范围待补充'}。请优先恢复服务，复盘可在恢复后补充。`,
    };
  }
  if (overdue.length) {
    return {
      tone: 'warn',
      title: `${overdue.length} 条行动项已经逾期`,
      sub: `最久的一项：${overdue[0].text}，逾期 ${-overdue[0].dueDay} 天。行动项需明确负责人与截止时间，否则无法闭环。`,
    };
  }
  if (review.length) {
    return {
      tone: 'accent',
      title: `${review.length} 起事故已缓解，复盘尚未完成`,
      sub: '影响已停止，但根因尚未明确；根因未查清前，同类事故可能再次发生。',
    };
  }
  return {
    tone: 'calm',
    title: '没有进行中的事故，行动项都在期内',
    sub: '最近一起事故已关闭，复盘与行动项排期均可查看。',
  };
}

/** 5 Why 是否写到根因：最后一条的答案不应该再是一句「操作失误」 */
export function whyComplete(whys: Why[]): boolean {
  if (whys.length < 3) return false;
  const last = whys[whys.length - 1].a;
  return !/(操作失误|疏忽|不小心|人为)/.test(last);
}

export interface MonthStat {
  total: number;
  mttr: number;
  mttd: number;
  sev1: number;
}

export function monthStat(list: Incident[], elapsedMin: number): MonthStat {
  const done = list.filter((i) => i.endMinAgo != null);
  const mttr = done.length
    ? done.reduce((n, i) => n + durationMin(i, elapsedMin), 0) / done.length
    : 0;
  const mttd = list.length
    ? list.reduce((n, i) => {
        const d = i.timeline.find((e) => e.kind === 'detect') || i.timeline.find((e) => e.kind === 'alert');
        return n + (d ? untilMilestone(i, d.atMinAgo) : 0);
      }, 0) / list.length
    : 0;
  return { total: list.length, mttr, mttd, sev1: list.filter((i) => i.sev === 'sev1').length };
}

export interface StageMark {
  label: string;
  min: number;
  pct: number;
  tone: string;
  /** 与下一个刻度过近时，小屏上不显示这个标签（颜色段仍保留） */
  hideSm?: boolean;
}

export interface StageView {
  total: number;
  marks: StageMark[];
  segs: { tone: string; pct: number }[];
}

/** 把「受影响 → 发现 → 缓解 → 恢复」摊成一条按比例的时间轴 */
export function stageOf(inc: Incident, elapsedMin: number): StageView {
  const total = durationMin(inc, elapsedMin);
  const d = inc.timeline.find((e) => e.kind === 'detect') || inc.timeline.find((e) => e.kind === 'alert');
  const m = inc.timeline.find((e) => e.kind === 'mitigate');
  const r = inc.timeline.find((e) => e.kind === 'recover');
  const marks: StageMark[] = [{ label: '受影响', min: 0, pct: 0, tone: 'muted' }];
  if (d) {
    const at = untilMilestone(inc, d.atMinAgo);
    marks.push({ label: '发现', min: Math.round(at), pct: Math.min(96, (at / total) * 100), tone: 'danger' });
  }
  if (m) {
    const at = untilMilestone(inc, m.atMinAgo);
    marks.push({ label: '缓解', min: Math.round(at), pct: Math.min(97, (at / total) * 100), tone: 'warn' });
  }
  if (r) {
    marks.push({ label: '恢复', min: Math.round(total), pct: 100, tone: 'ok' });
  } else {
    marks.push({ label: '现在', min: Math.round(total), pct: 100, tone: 'danger' });
  }
  marks.forEach((m, i) => {
    const next = marks[i + 1];
    m.hideSm = !!next && next.pct - m.pct < 16;
  });
  const segs: { tone: string; pct: number }[] = [];
  for (let i = 1; i < marks.length; i++) {
    const pct = Math.max(0, marks[i].pct - marks[i - 1].pct);
    segs.push({ tone: marks[i].tone === 'ok' ? 'post' : marks[i].tone === 'warn' ? 'mid' : 'pre', pct });
  }
  return { total, marks, segs };
}

/** 某条事故和哪些事故同因 */
export function relatedOf(inc: Incident, list: Incident[]): Incident[] {
  return list.filter((x) => inc.related.includes(x.code));
}

/** 复盘完成度：根因、做对做错、行动项三项；没有 5 Why 数据源就不把它算进分母 */
export function reviewScore(inc: Incident): number {
  let n = 0;
  if (inc.rootCause.trim().length > 8) n += 50;
  if (inc.good.length && inc.bad.length) n += 25;
  if (inc.actions.length) n += 25;
  return n;
}
