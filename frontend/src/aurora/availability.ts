/* 观测 · 可用性：多线路拨测模型与展示字典 */

/**
 * unknown 是「还没有任何拨测结果」。
 *
 * 它不能并进 ok：一个从没拨过的任务，和三条线路都通的记录，是两件事；
 * 也不能并进 paused：paused 是「人主动停了」，unknown 是「我们还没看」。
 */
export type ProbeStatus = 'ok' | 'mismatch' | 'timeout' | 'paused' | 'unknown';

export interface ProbeLine {
  key: string;
  label: string;
  region: string;
  status: ProbeStatus;
  value: string;
  ms: number;
  ttl: number;
}

export interface ProbeHistoryItem {
  t: string;
  status: ProbeStatus;
}

export interface ProbeTask {
  id: number;
  name: string;
  fqdn: string;
  type: string;
  expect: string;
  interval: string;
  active: number;
  status: ProbeStatus;
  lines: ProbeLine[];
  history: ProbeHistoryItem[];
  uptime: number;
  lastRun: string;
  nextRun: string;
  domainId: number;
}

export interface ProbeOverview {
  tasks: ProbeTask[];
  kpi: {
    /** null = 24 小时内没有任何拨测结果。不能给 0——0% 可用率和「没看过」是两件事 */
    uptime: number | null;
    agreeRate: number | null;
    abnormalLines: number;
    abnormalTasks: number;
    avgMs: number | null;
    probes24h: number;
    tasks: number;
    activeTasks: number;
    lastRun: string;
    hasData: boolean;
  };
  lines: { key: string; label: string; region: string }[];
  meta: { tookMs: number; cached: boolean };
}

export const STATUS_META: Record<ProbeStatus, { label: string; short: string; tone: string }> = {
  ok: { label: '解析一致', short: '一致', tone: 'ok' },
  mismatch: { label: '解析不一致', short: '不一致', tone: 'warn' },
  timeout: { label: '查询超时', short: '超时', tone: 'danger' },
  paused: { label: '已暂停', short: '暂停', tone: 'neutral' },
  unknown: { label: '未拨测', short: '未拨测', tone: 'neutral' },
};

export function statusMeta(s: string) {
  return STATUS_META[(s as ProbeStatus) || 'ok'] || STATUS_META.ok;
}

export function fmtMs(ms: number) {
  if (!ms) return '—';
  return ms < 10 ? `${ms} ms` : `${ms} ms`;
}

export function fmtUptime(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
  return `${Number(n).toFixed(1)}%`;
}

/** 24 次拨测里成功的比例 */
export function okRate(history: ProbeHistoryItem[]) {
  const valid = history.filter((h) => h.status !== 'paused');
  if (!valid.length) return 100;
  return (valid.filter((h) => h.status === 'ok').length / valid.length) * 100;
}

export function relativeTime(v: string) {
  const d = new Date(String(v).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '—';
  const diff = Math.round((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return `${Math.floor(diff / 86400)} 天前`;
}

export function clock(v: string) {
  return String(v).slice(11, 16) || '—';
}

/** 两个值是否只差大小写 / 结尾的点 */
export function sameValue(a?: string, b?: string) {
  const n = (x?: string) => String(x || '').trim().replace(/\.$/, '').toLowerCase();
  return n(a) === n(b);
}
