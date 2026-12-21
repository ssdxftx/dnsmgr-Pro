// 告警中心：把「正在响的事」当成要有人处理的工单，而不是一条消息。
// 所有时间都用「相对现在多少分钟」表达，渲染时才换算成绝对时间，避免日历错位。

export type Sev = 'critical' | 'major' | 'minor' | 'info';
export type AlertState = 'firing' | 'acked' | 'resolved' | 'silenced' | 'false';
export type TargetKind = 'site' | 'domain' | 'cert' | 'task' | 'account';

export type EventKind = 'trigger' | 'check' | 'notify' | 'ack' | 'action' | 'resolve' | 'note';

export interface AlertEvent {
  atMinAgo: number;
  kind: EventKind;
  text: string;
  by?: string;
}

export interface AlertChild {
  id: number;
  atMinAgo: number;
  msg: string;
}

export interface Metric {
  name: string;
  unit: string;
  points: number[];
  threshold: number;
  /** 指标坏的方向：up=越高越坏，down=越低越坏 */
  dir: 'up' | 'down';
}

export interface Alert {
  id: number;
  /** 同因指纹：同一个根因反复响时用它合并 */
  fp: string;
  sev: Sev;
  title: string;
  summary: string;
  target: { kind: TargetKind; id: number | string; name: string };
  startMinAgo: number;
  ackMinAgo?: number | null;
  resolvedMinAgo?: number | null;
  ackBy?: string | null;
  state: AlertState;
  /** 静默总时长（分钟） */
  silenceMin?: number | null;
  /** 静默开始的绝对时刻，用于算真实剩余 */
  silencedAt?: number | null;
  runbook?: string;
  auto: string[];
  events: AlertEvent[];
  metric?: Metric;
  /** 7 天内同因复发次数（含本次） */
  repeat7d: number;
  children?: AlertChild[];
  closeNote?: string;
  falseReason?: string;
  escalatedTo?: string | null;
  /** 凭据类告警的来源类型：决定处置口径与静默上限 */
  credKind?: 'failed' | 'leaked' | 'overdue';
}

export interface AlertRule {
  id: number;
  name: string;
  /** 命中条件的人话描述 */
  when: string;
  /** 动作：抑制 / 合并 / 自动关闭 / 只记录 */
  action: 'silence' | 'merge' | 'close' | 'log';
  minutes?: number;
  hits24h: number;
  enabled: boolean;
  note?: string;
}

export interface AlertSilence {
  id: number;
  target: string;
  by: string;
  reason: string;
  remainMin: number;
  scope: string;
  /** 静默开始的绝对时刻 */
  startedAt?: number;
}

export const SEV_META: Record<Sev, { label: string; short: string; rank: number; sla: number; tone: string }> = {
  critical: { label: '严重', short: 'P1', rank: 4, sla: 5, tone: 'danger' },
  major: { label: '重要', short: 'P2', rank: 3, sla: 15, tone: 'warn' },
  minor: { label: '次要', short: 'P3', rank: 2, sla: 60, tone: 'info' },
  info: { label: '提示', short: 'P4', rank: 1, sla: 240, tone: 'muted' },
};

export const STATE_META: Record<AlertState, { label: string; tone: string }> = {
  firing: { label: '已触发', tone: 'danger' },
  acked: { label: '已认领', tone: 'warn' },
  silenced: { label: '静默中', tone: 'muted' },
  resolved: { label: '已恢复', tone: 'ok' },
  false: { label: '误报', tone: 'muted' },
};

export const TARGET_META: Record<TargetKind, { label: string; path: (a: Alert) => string }> = {
  site: { label: '站点', path: (a) => `/v2/sites/${a.target.id}` },
  domain: { label: '域名', path: (a) => `/v2/domains/${a.target.id}` },
  cert: { label: '证书', path: () => '/v2/certificates' },
  task: { label: '任务', path: () => '/v2/tasks' },
  // 凭据告警点进去不是「看详情」，而是「去换钥匙」——两个页面在这里接上
  account: { label: '解析账户', path: () => '/v2/credentials' },
};

/**
 * 事件类型只有标签，没有图标。
 *
 * 这里原来还有个 icon 字段，装着 ⚠ ⟳ ✉ ✓ ⚙ ● · 七个字符——
 * 全站没有任何一处渲染它（两个页面都只用 label），而其中三个字符
 * 随包字体里根本没有，真渲染出来也是从系统字体借的字形，粗细对不上。
 * 第 79 阶段裁字体子集时被断言翻出来，顺手删了。
 */
export const EVENT_META: Record<EventKind, { label: string }> = {
  trigger: { label: '触发' },
  check: { label: '自动复核' },
  notify: { label: '通知' },
  ack: { label: '认领' },
  action: { label: '自动动作' },
  resolve: { label: '恢复' },
  note: { label: '备注' },
};

/** 分钟数转人话：26 分钟 / 1 小时 12 分 / 2 天 3 小时 */
export function fmtMin(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟`;
  if (m < 60 * 24) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} 小时 ${r} 分` : `${h} 小时`;
  }
  const d = Math.floor(m / 1440);
  const h = Math.round((m % 1440) / 60);
  return h ? `${d} 天 ${h} 小时` : `${d} 天`;
}

/** 秒表：26:14 / 1:02:14，用于「已响多久」的实时跳动 */
export function fmtStopwatch(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

/** 换算成绝对时刻 HH:mm */
export function clockOf(minAgo: number, base: number): string {
  const d = new Date(base - minAgo * 60000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function dateOf(minAgo: number, base: number): string {
  const d = new Date(base - minAgo * 60000);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/** 已响秒数：已恢复的停在恢复那一刻 */
export function elapsedSec(a: Alert, base: number, now: number): number {
  const start = base - a.startMinAgo * 60000;
  const end = a.resolvedMinAgo != null ? base - a.resolvedMinAgo * 60000 : now;
  return Math.max(0, (end - start) / 1000);
}

/** 认领耗时（分钟） */
export function ackMin(a: Alert): number | null {
  if (a.ackMinAgo == null) return null;
  return Math.max(0, a.startMinAgo - a.ackMinAgo);
}

/** 恢复耗时（分钟） */
export function recoverMin(a: Alert): number | null {
  if (a.resolvedMinAgo == null) return null;
  return Math.max(0, a.startMinAgo - a.resolvedMinAgo);
}

/** 认领时限：还没认领且在响的才需要盯着 */
export function slaState(a: Alert, nowMin: number): 'ok' | 'warn' | 'over' | 'done' {
  // 凭据类不走值班 SLA：它不会在 5 分钟内被「认领」解决，只能排期或换钥匙。
  // 硬套 SLA 的结果是那个「超时 N 条」永久为红，然后所有人都学会无视它。
  if (a.target.kind === 'account') return 'done';
  if (a.ackMinAgo != null || a.state === 'resolved' || a.state === 'false') return 'done';
  const sla = SEV_META[a.sev].sla;
  if (nowMin > sla) return 'over';
  if (nowMin > sla * 0.7) return 'warn';
  return 'ok';
}

/** 还差多少分钟到认领时限（负数=已超） */
export function slaLeft(a: Alert, nowMin: number): number {
  return SEV_META[a.sev].sla - nowMin;
}

export type Filter = 'all' | 'open' | 'unacked' | 'resolved';

export function countBy(list: Alert[], f: Filter): number {
  if (f === 'all') return list.length;
  if (f === 'open') return list.filter((a) => a.state === 'firing' || a.state === 'acked' || a.state === 'silenced').length;
  // 「没人接」不含凭据类：它不需要认领，需要排期或换钥匙
  if (f === 'unacked') return list.filter((a) => a.state === 'firing' && a.target.kind !== 'account').length;
  return list.filter((a) => a.state === 'resolved' || a.state === 'false').length;
}

export function filterAlerts(list: Alert[], f: Filter, kw = ''): Alert[] {
  const q = kw.trim().toLowerCase();
  return list
    .filter((a) => {
      if (f === 'open') return a.state === 'firing' || a.state === 'acked' || a.state === 'silenced';
      if (f === 'unacked') return a.state === 'firing' && a.target.kind !== 'account';
      if (f === 'resolved') return a.state === 'resolved' || a.state === 'false';
      return true;
    })
    .filter((a) => {
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.target.name.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const live = (x: Alert) => (x.state === 'resolved' || x.state === 'false' ? 1 : 0);
      if (live(a) !== live(b)) return live(a) - live(b);
      if (live(a) === 0) {
        const r = SEV_META[b.sev].rank - SEV_META[a.sev].rank;
        if (r) return r;
        return a.startMinAgo - b.startMinAgo;
      }
      return a.resolvedMinAgo! - b.resolvedMinAgo!;
    });
}

export interface Storm {
  fp: string;
  title: string;
  count: number;
  spanMin: number;
  target: string;
  sev: Sev;
}

/** 告警风暴：同一指纹 10 分钟内 ≥3 条 */
export function stormOf(list: Alert[]): Storm | null {
  const map = new Map<string, Alert[]>();
  list
    .filter((a) => a.state !== 'resolved' && a.state !== 'false' && a.startMinAgo <= 10)
    .forEach((a) => {
      if (!map.has(a.fp)) map.set(a.fp, []);
      map.get(a.fp)!.push(a);
    });
  let best: Storm | null = null;
  map.forEach((arr, fp) => {
    const total = arr.reduce((n, a) => n + 1 + (a.children?.length || 0), 0);
    if (total < 3) return;
    const span = Math.max(...arr.map((a) => a.startMinAgo)) - Math.min(...arr.map((a) => a.startMinAgo));
    const top = arr.slice().sort((a, b) => SEV_META[b.sev].rank - SEV_META[a.sev].rank)[0];
    if (!best || total > best.count) {
      best = { fp, title: top.title, count: total, spanMin: Math.max(1, span), target: top.target.name, sev: top.sev };
    }
  });
  return best;
}

/** 平均认领（分钟），只算有认领动作的 */
export function mtta(list: Alert[]): number | null {
  const arr = list.map(ackMin).filter((x): x is number => x != null);
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

export function mttr(list: Alert[]): number | null {
  const arr = list.map(recoverMin).filter((x): x is number => x != null);
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

export interface HourBucket {
  hour: number;
  label: string;
  total: number;
  sev: Sev | null;
}

/** 过去 24 小时按小时的告警密度，用于顶部节奏条 */
export function hourBuckets(list: Alert[], base: number): HourBucket[] {
  const nowH = new Date(base).getHours();
  const out: HourBucket[] = [];
  for (let i = 23; i >= 0; i--) {
    const h = (nowH - i + 24) % 24;
    out.push({ hour: h, label: `${String(h).padStart(2, '0')}:00`, total: 0, sev: null });
  }
  const idx = new Map<number, number>();
  out.forEach((b, i) => idx.set(b.hour, i));
  list.forEach((a) => {
    if (a.startMinAgo > 24 * 60) return;
    const d = new Date(base - a.startMinAgo * 60000);
    const i = idx.get(d.getHours());
    if (i == null) return;
    const b = out[i];
    b.total += 1 + (a.children?.length || 0);
    if (!b.sev || SEV_META[a.sev].rank > SEV_META[b.sev].rank) b.sev = a.sev;
  });
  return out;
}

/** 一句话结论：先说要动手的，再说同因 */
export function briefOf(list: Alert[], elapsedMin = 0): { tone: string; title: string; sub: string } {
  const open = list.filter((a) => a.state !== 'resolved' && a.state !== 'false');
  const unacked = list.filter((a) => a.state === 'firing');
  // 与页面上的 isOver 用同一个式子（含页面已停留的时间）。少这一项，结论带会比列表少一条，
  // 两个数字同屏出现时，读的人只会觉得"这系统自己都没算清"。
  const over = unacked.filter((a) => a.target.kind !== 'account' && a.startMinAgo + elapsedMin > SEV_META[a.sev].sla);
  const merged = list.reduce((n, a) => n + (a.children?.length || 0), 0);
  if (!open.length) {
    return { tone: 'calm', title: '当前没有触发中的告警', sub: '已有告警均已关闭，可在恢复记录中查看处理过程。' };
  }
  if (over.length) {
    const worst = over.slice().sort((a, b) => b.startMinAgo - a.startMinAgo)[0];
    return {
      tone: 'danger',
      title: `${over.length} 条已经超过认领时限还没人接`,
      sub: `最久的是「${worst.title}」，已响 ${fmtMin(worst.startMinAgo)}，${SEV_META[worst.sev].label}级时限 ${SEV_META[worst.sev].sla} 分钟。`,
    };
  }
  if (merged) {
    return {
      tone: 'warn',
      title: `${open.length} 条告警已触发，另有 ${merged} 条同因告警已合并`,
      sub: '合并后仅推送一条通知，请优先处理代表项。',
    };
  }
  return {
    tone: 'calm',
    title: `${open.length} 条告警已触发，均已有人认领`,
    sub: '请关注恢复情况，超过认领时限将自动升级至上一级。',
  };
}

/** 建议的处置：按状态给出下一步该做什么，而不是一律「关闭」 */
/** 凭据类告警没有「认领时限」，也不该进「没人接」的名单 */
export function overSlaOf(list: Alert[]): Alert[] {
  return list.filter((a) => a.state === 'firing' && a.target.kind !== 'account' && a.startMinAgo > SEV_META[a.sev].sla);
}

export function nextStepOf(a: Alert): string {
  // 凭据类不适用「等恢复」：认领之后下一步仍然是换钥匙
  if (a.target.kind === 'account' && (a.state === 'firing' || a.state === 'acked')) {
    if (a.credKind === 'leaked') return '泄露处置中：请先完成五步流程，再关闭告警';
    if (a.credKind === 'overdue') return '该凭据仍可调用，因此未触发故障；但长期不轮换会增加泄露风险';
    return '请前往凭据轮换：先验证新凭据，再切换使用';
  }
  if (a.state === 'firing') return `尚未认领，请在 ${SEV_META[a.sev].sla} 分钟内处理`;
  if (a.state === 'acked') return a.resolvedMinAgo == null ? '已认领，等待恢复；无法处理请升级' : '已恢复，请填写处理说明后关闭';
  if (a.state === 'silenced') return `静默剩余 ${fmtMin(a.silenceMin || 0)}，结束后将自动恢复通知`;
  if (a.state === 'false') return '已标记为误报。建议调整告警阈值，避免重复触发';
  return a.closeNote ? `已关闭：${a.closeNote}` : '已关闭';
}

/** 静默时长选项 */
export const SILENCE_OPTIONS = [
  { min: 15, label: '15 分钟', hint: '重启、发版这种短动作' },
  { min: 60, label: '1 小时', hint: '在修但没那么快' },
  { min: 240, label: '4 小时', hint: '已知问题，等上游' },
  { min: 1440, label: '今天', hint: '只压到今天结束' },
];

export function validateSilence(min: number, reason: string, maxMin = 1440): string {
  if (!min) return '请选择静默时长';
  if (maxMin <= 0) return '这类告警不允许静默';
  if (min > maxMin) return `最长可静默 ${Math.round(maxMin / 60)} 小时。静默结束后，若凭据未轮换，告警会再次触发`;
  if (reason.trim().length < 6) return '请填写静默原因（至少 6 个字），便于后续追溯';
  return '';
}

export function validateClose(note: string): string {
  if (note.trim().length < 6) return '请填写处理说明（至少 6 个字）';
  return '';
}
