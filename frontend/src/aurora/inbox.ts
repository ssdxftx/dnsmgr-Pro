/**
 * 风险与待办：把六个页面各自报的问题，收成一张有排序的清单。
 *
 * 这一层只做三件事：
 *   1. 定义一条信号长什么样（来源 / 严重度 / 为什么是现在 / 证据）
 *   2. 把「还剩几天」算成人能读的话
 *   3. 分档统计，回答「今天到底该先做哪件」
 */

export type SignalSource = 'cert' | 'domain' | 'deploy' | 'credential';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type SignalState = 'open' | 'snoozed' | 'ignored';

export interface Signal {
  id: string;
  source: SignalSource;
  severity: Severity;
  /** 一句话说清是什么，带具体名字与数字 */
  title: string;
  /** 为什么是现在：不处理的后果，而不是复述标题 */
  why: string;
  /** 证据：日期、状态、是谁配的 */
  evidence: string;
  action: string;
  to: string;
  /** 关键日期：到期日 / 失效日 / 首次发现日 */
  deadline?: string;
  impact: number;
  impactUnit: string;
  since?: string;
  state: SignalState;
  /** 稍后提醒到什么时候 */
  snoozeUntil?: string;
}

export interface InboxOverview {
  signals: Signal[];
  /** 上次汇总时间 */
  scannedAt: string;
}

export const SEVERITY_META: Record<Severity, { label: string; short: string; tone: string; color: string; hint: string }> = {
  critical: {
    label: '正在出问题',
    short: '故障',
    tone: 'danger',
    color: 'var(--danger)',
    hint: '已经在影响线上，用户能感知',
  },
  high: {
    label: '拖不得',
    short: '紧迫',
    tone: 'warn',
    color: 'var(--warn)',
    hint: '需要人动手，自动流程救不回来',
  },
  medium: {
    label: '一个月内',
    short: '本月',
    tone: 'info',
    color: 'var(--info)',
    hint: '有余量，但要排进计划',
  },
  low: {
    label: '可以顺手做',
    short: '建议',
    tone: 'neutral',
    color: 'var(--text-3)',
    hint: '不影响可用性，属于长期健康度',
  },
};

export const SOURCE_META: Record<SignalSource, { label: string; icon: string }> = {
  cert: { label: '证书', icon: 'shield' },
  domain: { label: '域名', icon: 'globe' },
  deploy: { label: '部署', icon: 'cloud' },
  credential: { label: '凭据', icon: 'key' },
};

export const ORDER: Severity[] = ['critical', 'high', 'medium', 'low'];

/** 从今天到某天还有几天；负数表示已经过了 */
export function daysTil(date?: string): number | null {
  if (!date) return null;
  const t = new Date(`${String(date).slice(0, 10).replace(/-/g, '/')} 00:00:00`).getTime();
  if (Number.isNaN(t)) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((t - today) / 86400000);
}

/** 「已过期 6 天」「今天」「3 天后」「26 天后」 */
export function deadlineText(date?: string): string {
  const d = daysTil(date);
  if (d === null) return '';
  if (d < 0) return `已过期 ${-d} 天`;
  if (d === 0) return '今天';
  if (d === 1) return '明天';
  return `${d} 天后`;
}

/** 时间紧迫度：越接近 0（或已过）越红 */
export function urgencyTone(date?: string): string {
  const d = daysTil(date);
  if (d === null) return 'neutral';
  if (d < 0) return 'danger';
  if (d <= 3) return 'danger';
  if (d <= 14) return 'warn';
  if (d <= 30) return 'info';
  return 'neutral';
}

export interface Bucket {
  severity: Severity;
  meta: typeof SEVERITY_META[Severity];
  list: Signal[];
}

/** 按档分组，档内按「离截止还有几天」排——已经过期最久的排最前 */
export function bucketize(signals: Signal[]): Bucket[] {
  return ORDER.map((sev) => ({
    severity: sev,
    meta: SEVERITY_META[sev],
    list: signals
      .filter((s) => s.severity === sev && s.state === 'open')
      .slice()
      .sort((a, b) => {
        const da = daysTil(a.deadline);
        const db = daysTil(b.deadline);
        if (da === null && db === null) return b.impact - a.impact;
        if (da === null) return 1;
        if (db === null) return -1;
        return da - db;
      }),
  })).filter((b) => b.list.length);
}

export function counts(signals: Signal[]) {
  const open = signals.filter((s) => s.state === 'open');
  return {
    critical: open.filter((s) => s.severity === 'critical').length,
    high: open.filter((s) => s.severity === 'high').length,
    medium: open.filter((s) => s.severity === 'medium').length,
    low: open.filter((s) => s.severity === 'low').length,
    total: open.length,
    snoozed: signals.filter((s) => s.state === 'snoozed').length,
    ignored: signals.filter((s) => s.state === 'ignored').length,
    /** 正在出问题 + 72 小时内 = 今天必须动 */
    today: open.filter((s) => s.severity === 'critical' || s.severity === 'high').length,
    impact: open.reduce((n, s) => n + s.impact, 0),
  };
}

/** 顶部那一句话 */
export function headline(signals: Signal[]): { main: string; sub: string; tone: string } {
  const c = counts(signals);
  if (!c.total) {
    return { main: '今天没有需要处理的事。', sub: '所有证书、域名、部署与凭据都在正常范围内。', tone: 'ok' };
  }
  if (c.critical) {
    return {
      main: `${c.critical} 件正在出问题，${c.high} 件拖不得。`,
      sub: `一共 ${c.total} 条待办，影响 ${c.impact} 个对象。先从最上面那条开始。`,
      tone: 'danger',
    };
  }
  if (c.high) {
    return {
      main: `${c.high} 件拖不得。`,
      sub: `一共 ${c.total} 条待办，其余 ${c.medium + c.low} 条可以排进计划。`,
      tone: 'warn',
    };
  }
  return {
    main: '没有紧急的事。',
    sub: `${c.total} 条待办都在这个月内，可以按计划推进。`,
    tone: 'ok',
  };
}

/** 按来源分布，画右栏的小条形 */
export function bySource(signals: Signal[]) {
  const open = signals.filter((s) => s.state === 'open');
  const total = open.length || 1;
  return (Object.keys(SOURCE_META) as SignalSource[])
    .map((k) => {
      const list = open.filter((s) => s.source === k);
      return {
        key: k,
        label: SOURCE_META[k].label,
        count: list.length,
        pct: Math.round((list.length / total) * 100),
        critical: list.filter((s) => s.severity === 'critical').length,
      };
    })
    .filter((x) => x.count);
}

/** 稍后提醒的预设 */
export const SNOOZE = [
  { key: '1d', label: '明天再说', days: 1 },
  { key: '3d', label: '三天后', days: 3 },
  { key: '7d', label: '下周', days: 7 },
];
