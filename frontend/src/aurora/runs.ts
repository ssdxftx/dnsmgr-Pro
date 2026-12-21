/**
 * 运行记录（异步作业）的统一模型。
 *
 * 后端的作业只知道自己是什么类型，不知道「谁触发的、对应哪个任务」；
 * 这里把 type 里的 :id 解析出来，再和任务表对齐，让记录能回跳到具体任务。
 */
import { api } from '../api';
import { JOB_STATUS, KIND_META, jobTypeLabel, rowsOf, type TaskKind, type TaskVM } from './tasks';

export type RunGroup = 'cert' | 'cdn' | 'dns' | 'monitor' | 'task' | 'other';

export interface RunFailure {
  target: string;
  reason: string;
}

export interface RunVM {
  id: number;
  type: string;
  typeLabel: string;
  group: RunGroup;
  status: string;
  total: number;
  done: number;
  failed: number;
  createdAt: string;
  startedAt: string;
  finishedAt: string;
  /** 已格式化的耗时，进行中显示「进行中」 */
  duration: string;
  error: string;
  trigger: 'schedule' | 'manual' | 'event';
  taskKind: TaskKind | null;
  taskId: number | null;
  taskTitle: string;
  failures: RunFailure[];
}

export const RUN_GROUP: Record<RunGroup, { label: string; tone: string; short: string }> = {
  task: { label: '调度任务', tone: '#2be8b0', short: '任务' },
  cert: { label: '证书', tone: '#7cc0ff', short: '证书' },
  cdn: { label: 'CDN', tone: '#f472b6', short: 'CDN' },
  dns: { label: '解析记录', tone: '#a78bfa', short: '解析记录' },
  monitor: { label: '监测', tone: '#ffc46b', short: '监测' },
  other: { label: '其它', tone: '#8b94a7', short: '其它' },
};

export const TRIGGER_LABEL: Record<string, string> = {
  schedule: '按调度触发',
  manual: '手动执行',
  event: '事件触发',
};

const KIND_ALIAS: Record<string, TaskKind> = {
  switch: 'switch',
  schedule: 'switch',
  optimize: 'optimize',
  check: 'check',
  'dns-check': 'check',
  deploy: 'deploy',
  preheat: 'preheat',
  cdn: 'preheat',
};

/** 从作业类型里解析出任务种类与 id；解析不到就是纯后台作业 */
function parseTask(type: string): { kind: TaskKind | null; id: number | null } {
  const m = /^task\.([a-z-]+):(\d+)$/.exec(type) || /^([a-z-]+)\.run:(\d+)$/.exec(type);
  if (!m) return { kind: null, id: null };
  return { kind: KIND_ALIAS[m[1]] || null, id: Number(m[2]) || null };
}

function groupOf(type: string, kind: TaskKind | null): RunGroup {
  if (kind) return 'task';
  if (type.startsWith('cert.')) return 'cert';
  if (type.startsWith('cdn.')) return 'cdn';
  if (type.startsWith('dmonitor.')) return 'monitor';
  if (type.startsWith('expire.')) return 'dns';
  return 'other';
}

function fmt(v: any): string {
  const s = String(v ?? '').replace('T', ' ');
  return s.slice(0, 19);
}

function durationOf(row: any): string {
  const start = row.started_at || row.created_at;
  const end = row.finished_at;
  if (row.status === 'running') return '进行中';
  if (!start || !end) return '—';
  const a = new Date(String(start).replace(' ', 'T')).getTime();
  const b = new Date(String(end).replace(' ', 'T')).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '—';
  const s = Math.round((b - a) / 1000);
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
  return `${Math.floor(s / 3600)} 时 ${Math.floor((s % 3600) / 60)} 分`;
}

export function adaptRun(row: any, tasks?: Map<string, TaskVM>): RunVM {
  const { kind, id } = parseTask(String(row.type || ''));
  const taskTitle = kind && id ? tasks?.get(`${kind}-${id}`)?.title || '' : '';
  const rawType = String(row.type || '');
  return {
    id: Number(row.id),
    type: rawType,
    typeLabel: kind ? KIND_META[kind].label : jobTypeLabel(rawType),
    group: groupOf(rawType, kind),
    status: String(row.status || 'pending'),
    total: Number(row.total) || 0,
    done: Number(row.done) || 0,
    failed: Number(row.failed) || 0,
    createdAt: fmt(row.created_at),
    startedAt: fmt(row.started_at),
    finishedAt: fmt(row.finished_at),
    duration: durationOf(row),
    error: String(row.error || ''),
    trigger: (String(row.trigger || '') || (String(row.type || '').startsWith('cert.') ? 'event' : 'schedule')) as RunVM['trigger'],
    taskKind: kind,
    taskId: id,
    taskTitle,
    failures: Array.isArray(row.failures) ? row.failures : [],
  };
}

export function statusMeta(s: string) {
  return JOB_STATUS[s] || { label: s || '未知', cls: 'neutral' };
}

export async function fetchRuns(tasks?: TaskVM[]): Promise<RunVM[]> {
  const res = await api<any>('GET', '/jobs', { limit: 200 });
  if (res && typeof res === 'object' && 'code' in res && Number(res.code) !== 0) {
    throw new Error(res.msg || '运行记录加载失败');
  }
  const map = new Map<string, TaskVM>();
  for (const t of tasks || []) map.set(`${t.kind}-${t.id}`, t);
  return rowsOf(res).map((r: any) => adaptRun(r, map));
}

/** 单个作业详情：列表接口不返回 failures，抽屉打开时再补 */
export async function fetchRun(id: number, tasks?: TaskVM[]): Promise<RunVM | null> {
  const res = await api<any>('GET', `/jobs/${id}`);
  if (res?.code !== 0 || !res.data) return null;
  const map = new Map<string, TaskVM>();
  for (const t of tasks || []) map.set(`${t.kind}-${t.id}`, t);
  return adaptRun(res.data, map);
}

export async function retryRun(id: number): Promise<number> {
  const res = await api<any>('POST', `/jobs/${id}/retry`, {});
  if (res?.code !== 0) throw new Error(res?.msg || '重新提交失败');
  return Number(res.data?.id) || 0;
}

/* ---------------- 统计与分组 ---------------- */

export function isToday(v: string) {
  if (!v) return false;
  const d = new Date(v.replace(' ', 'T'));
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

export function successRate(runs: RunVM[]): number {
  const done = runs.filter((r) => r.status === 'success' || r.status === 'partial' || r.status === 'failed');
  if (!done.length) return 0;
  const ok = done.filter((r) => r.status === 'success').length;
  return Math.round((ok / done.length) * 100);
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export interface RunDay {
  date: string;
  label: string;
  sub: string;
  items: RunVM[];
}

export function groupByDay(runs: RunVM[]): RunDay[] {
  const now = new Date();
  const yKey = new Date(now.getTime() - 86400000);
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayKey = key(now);
  const yKeyStr = key(yKey);
  const map = new Map<string, RunVM[]>();
  for (const r of runs) {
    const d = (r.createdAt || '').slice(0, 10) || todayKey;
    if (!map.has(d)) map.set(d, []);
    map.get(d)!.push(r);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, items]) => {
      const d = new Date(`${date}T00:00:00`);
      const md = `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
      const label = date === todayKey ? '今天' : date === yKeyStr ? '昨天' : md;
      return {
        date,
        label,
        sub: date === todayKey || date === yKeyStr ? md : WEEK[d.getDay()],
        items: items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
      };
    });
}
