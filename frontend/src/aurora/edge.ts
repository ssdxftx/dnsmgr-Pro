/**
 * 边缘任务 · 数据模型
 *
 * 刷新（purge）和预热（prefetch）看起来是两件事，其实是同一条流水线的两个方向：
 * 都是「把内容推到边缘节点」，一个赶走旧的，一个提前拉新的。
 * 所以这一页不按功能分成两个页面，而是按「一个任务现在到哪一步、有没有生效、失败的怎么办」来组织。
 *
 * 三个判断贯穿全页：
 *   1. 提交成功 ≠ 已生效——任务要下发到所有节点才算完；
 *   2. 部分失败最常见的原因是源站还没发布，不是 CDN 坏了；
 *   3. 刷新会让命中率短时下降，这是正常现象，不是事故。
 */

export type EdgeKind = 'purge-url' | 'purge-dir' | 'purge-site' | 'preheat';
export type EdgeStatus = 'queued' | 'running' | 'done' | 'partial' | 'failed';
export type EdgeTrigger = 'manual' | 'schedule' | 'api';

export interface EdgeFailure {
  url: string;
  code: number;
  reason: string;
  hint?: string;
}

export interface EdgeTask {
  id: number;
  kind: EdgeKind;
  /** 展示主体：一条 URL、一个目录、一个站点 */
  target: string;
  site: string;
  provider: string;
  status: EdgeStatus;
  total: number;
  ok: number;
  failed: number;
  /** 提交时间（分钟前）。相对时间在前端按加载时刻还原 */
  startMinAgo: number;
  /** 已耗时 / 总耗时（秒） */
  durSec: number;
  by: string;
  trigger: EdgeTrigger;
  /** 触发来源的名字：计划任务名或 API Token */
  source?: string;
  nodes: number;
  nodesDone: number;
  /** 全站刷新会短时拉低命中率，所以刷新类任务都带前后命中率 */
  hitBefore?: number;
  hitAfter?: number | null;
  /** 预热类任务更关心回源耗时 */
  originMs?: number;
  queueAhead?: number;
  retryOf?: number;
  note?: string;
  failures: EdgeFailure[];
}

export interface EdgeJob {
  id: number;
  name: string;
  kind: Extract<EdgeKind, 'purge-url' | 'purge-dir' | 'preheat'>;
  site: string;
  cycleType: 'daily' | 'interval';
  runTime: string;
  intervalMin: number;
  /** 下次运行（分钟前，负数表示还没到）；null 表示已暂停 */
  nextMin: number | null;
  /** 最近一次执行结果；后端没记录过则为 null（显示「未运行」而不是假装成功） */
  lastStatus: 'done' | 'partial' | 'failed' | null;
  lastMin: number | null;
  urls: number;
  sample: string[];
  enabled: boolean;
  note?: string;
}

export interface EdgeOverview {
  tasks: EdgeTask[];
  jobs: EdgeJob[];
  kpi: {
    refreshToday: number;
    quotaTotal: number;
    quotaResetMin: number;
    failedPending: number;
    failedTasks: number;
    preheatRate: number;
    originMs: number;
    avgSec: number;
    p95Sec: number;
  };
  hourly: { h: number; purge: number; preheat: number }[];
  reasons: { label: string; count: number; hint: string; tone: string }[];
  engine: {
    running: number;
    queued: number;
    concurrency: number;
    nodes: number;
    tickSec: number;
  };
}

export const KIND_META: Record<EdgeKind, { label: string; short: string; tone: string; dir: string }> = {
  'purge-url': { label: 'URL 刷新', short: '刷新', tone: 'info', dir: '把旧内容从节点上赶走' },
  'purge-dir': { label: '目录刷新', short: '目录', tone: 'info', dir: '把整个目录从节点上赶走' },
  'purge-site': { label: '全站刷新', short: '全站', tone: 'warn', dir: '把整个站点的缓存清空' },
  preheat: { label: '预热', short: '预热', tone: 'accent', dir: '提前把新内容拉到节点上' },
};

export const STATUS_META: Record<EdgeStatus, { label: string; tone: string; short: string }> = {
  queued: { label: '排队中', tone: 'muted', short: '排队' },
  running: { label: '提交中', tone: 'info', short: '提交中' },
  // 后端拿到的是厂商「任务已受理」的回执，生效状态要回厂商或缓存统计确认，所以不写「已完成」
  done: { label: '已受理', tone: 'ok', short: '已受理' },
  partial: { label: '部分失败', tone: 'warn', short: '部分失败' },
  failed: { label: '失败', tone: 'danger', short: '失败' },
};

export const TRIGGER_LABEL: Record<EdgeTrigger, string> = {
  manual: '手动提交',
  schedule: '计划任务',
  api: 'API 调用',
};

export function fmtAgo(min: number): string {
  const m = Math.round(min);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时${m % 60 ? ` ${m % 60} 分` : ''}前`;
  const d = Math.floor(h / 24);
  return `${d} 天${h % 24 ? ` ${h % 24} 小时` : ''}前`;
}

/** 未来时间：下次运行还有多久 */
export function fmtIn(min: number | null): string {
  if (min == null) return '已暂停';
  if (min <= 0) return '即将运行';
  const m = Math.round(min);
  if (m < 60) return `${m} 分钟后`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时${m % 60 ? ` ${m % 60} 分` : ''}后`;
  return `${Math.floor(h / 24)} 天后`;
}

export function fmtDur(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest ? `${m} 分 ${rest} 秒` : `${m} 分钟`;
}

/** 完成时间 = 提交时间 - 耗时；进行中没有完成时间 */
export function finishedAgo(t: EdgeTask): number | null {
  if (t.status === 'queued' || t.status === 'running') return null;
  return Math.max(0, t.startMinAgo - t.durSec / 60);
}

export function progressOf(t: EdgeTask) {
  const settled = Math.min(t.total, t.ok + t.failed);
  return {
    pct: t.total ? Math.round((settled / t.total) * 100) : 0,
    okPct: t.total ? (t.ok / t.total) * 100 : 0,
    failPct: t.total ? (t.failed / t.total) * 100 : 0,
    settled,
  };
}

/** 一句话说清「这个任务现在到哪了」——抽屉和列表用的是同一句 */
export function verdictOf(t: EdgeTask): string {
  if (t.status === 'queued') {
    return t.queueAhead ? `在队列里，前面还有 ${t.queueAhead} 个任务` : '在队列里，马上开始下发';
  }
  if (t.status === 'running') {
    if (t.kind === 'preheat') return `已回源 ${t.ok} 条，正在往 ${t.nodes} 个节点预热`;
    return `已下发到 ${t.nodesDone}/${t.nodes} 个节点，${t.ok} 条已生效`;
  }
  if (t.status === 'failed') return `${t.total} 条都没提交成功：${t.failures[0]?.reason || '原因见下方明细'}`;
  if (t.status === 'partial') return `${t.ok} 条厂商已受理，${t.failed} 条提交失败；可只重试失败的条目`;
  return `${t.total} 条厂商已受理（提交耗时 ${fmtDur(t.durSec)}）；生效状态需到厂商控制台或缓存统计确认`;
}

/** 阶段轴：提交 → 排队 → 下发 → 生效。四步之外的状态都归到「生效」这一步 */
export function stageOf(t: EdgeTask) {
  const q = t.status === 'queued';
  const run = t.status === 'running';
  const bad = t.status === 'failed';
  const part = t.status === 'partial';
  return [
    { key: 'submit', label: '提交', state: 'done' as const, note: fmtAgo(t.startMinAgo) },
    {
      key: 'queue',
      label: '排队',
      state: q ? ('now' as const) : ('done' as const),
      note: q ? (t.queueAhead ? `前面 ${t.queueAhead} 个` : '下一个就是它') : '未排队',
    },
    {
      key: 'push',
      label: '厂商受理',
      state: q ? ('todo' as const) : t.nodes === 0 ? ('bad' as const) : ('done' as const),
      note: t.nodes ? `${t.nodes} 个厂商任务` : '没有可提交的任务',
    },
    {
      key: 'live',
      label: '回执',
      state: q ? ('todo' as const) : run ? ('now' as const) : bad ? ('bad' as const) : part ? ('part' as const) : ('done' as const),
      note: `${t.ok}/${t.total}`,
    },
  ];
}

/** 节点格子：每个格子代表一个边缘节点，比「32 个节点」这句话更容易看出卡在哪 */
export function nodeCells(t: EdgeTask): ('ok' | 'bad' | 'todo')[] {
  const total = Math.max(1, Math.min(48, t.nodes));
  const okN = Math.max(0, Math.min(total, Math.round((t.nodesDone / t.nodes) * total)));
  const cells: ('ok' | 'bad' | 'todo')[] = [];
  for (let i = 0; i < total; i++) {
    if (i < okN) cells.push('ok');
    else if (t.status === 'failed' || t.status === 'partial') {
      cells.push(i < okN + 3 ? 'bad' : 'todo');
    } else cells.push('todo');
  }
  return cells;
}

export function effectOf(t: EdgeTask): { label: string; value: string; sub: string; tone: string } {
  if (t.kind === 'preheat') {
    return {
      label: '提交耗时',
      value: t.durSec ? `${t.durSec} 秒` : '—',
      sub: '后端只回传厂商任务受理结果，不记录回源耗时与命中率',
      tone: 'ok',
    };
  }
  if (t.hitBefore == null) {
    return {
      label: '命中率',
      value: '—',
      sub: '刷新/预热接口只回传厂商任务号，不回填站点命中率',
      tone: 'muted',
    };
  }
  if (t.status === 'queued') {
    return { label: '命中率', value: `${t.hitBefore}%`, sub: '还没开始下发，生效后回填前后对比', tone: 'muted' };
  }
  const after = t.hitAfter == null ? null : t.hitAfter;
  const dropped = after != null && after < t.hitBefore - 2;
  return {
    label: '命中率变化',
    value: after == null ? `${t.hitBefore}% → 统计中` : `${t.hitBefore}% → ${after}%`,
    sub: dropped ? '刷新后先掉、再自然回升，20 分钟内恢复属正常' : after == null ? '任务完成后回填' : '基本没影响，缓存很快重新建立',
    tone: dropped ? 'warn' : 'ok',
  };
}

export function briefOf(o: EdgeOverview): { tone: string; title: string; sub: string; cta: string } {
  const failed = o.tasks.filter((t) => t.status === 'failed');
  const partial = o.tasks.filter((t) => t.status === 'partial');
  const inflight = o.tasks.filter((t) => t.status === 'running' || t.status === 'queued');
  const badItems = [...failed, ...partial].reduce((n, t) => n + t.failed, 0);
  if (failed.length) {
    return {
      tone: 'danger',
      title: `${failed.length} 个任务完全没生效${partial.length ? `，另有 ${partial.length} 个部分失败` : ''}，共 ${badItems} 条还是旧的`,
      sub: `${failed[0].target}：${failed[0].failures[0]?.reason || '原因不明'}。先看失败明细，再决定是重试还是改配置。`,
      cta: '看失败明细',
    };
  }
  if (partial.length) {
    return {
      tone: 'warn',
      title: `${partial.length} 个任务部分失败，${badItems} 条待重试`,
      sub: '多数是源站还没发布或返回 5xx——先在源站确认内容可访问，再重试这几条，不用整批重来。',
      cta: '处理失败项',
    };
  }
  if (inflight.length) {
    const queued = o.tasks.filter((t) => t.status === 'queued').length;
    return {
      tone: 'calm',
      title: `${inflight.length} 个任务正在下发${queued ? `，${queued} 个在排队` : ''}`,
      sub: `并发 ${o.engine.concurrency} 个，平均 ${fmtDur(o.kpi.avgSec)} 完成；今天的配额还剩 ${(o.kpi.quotaTotal - o.kpi.refreshToday).toLocaleString()} 条。`,
      cta: '看队列',
    };
  }
  return {
    tone: 'calm',
    title: '队列是空的，最近的任务都完成了',
    sub: `今天刷新了 ${o.kpi.refreshToday.toLocaleString()} 条内容，预热成功率 ${o.kpi.preheatRate}%。`,
    cta: '提交新任务',
  };
}

/** 表单校验：把「提交后才发现不属于这个站点」提前到输入时 */
export function parseTargets(scope: 'url' | 'dir' | 'site', site: string, text: string) {
  const raws = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const list: string[] = [];
  const bad: { raw: string; why: string }[] = [];
  for (const raw of raws) {
    if (seen.has(raw)) continue;
    seen.add(raw);
    if (!/^https?:\/\//i.test(raw)) {
      bad.push({ raw, why: '要带 http:// 或 https://' });
      continue;
    }
    let host = '';
    try {
      host = new URL(raw).hostname.toLowerCase();
    } catch {
      bad.push({ raw, why: '不是合法 URL' });
      continue;
    }
    if (site && host !== site && !host.endsWith(`.${site}`)) {
      bad.push({ raw, why: `不属于 ${site}` });
      continue;
    }
    if (scope === 'dir' && !raw.endsWith('/')) {
      bad.push({ raw, why: '目录地址要以 / 结尾' });
      continue;
    }
    list.push(raw);
  }
  return { list, bad, count: scope === 'site' ? 1 : list.length };
}

/** 提交前给一个时间预期：省得盯着进度条怀疑卡住了 */
export function estimateSec(kind: EdgeKind, count: number): number {
  if (kind === 'preheat') return Math.max(6, Math.round(count * 7.5 + 8));
  if (kind === 'purge-site') return 180;
  if (kind === 'purge-dir') return Math.max(8, Math.round(count * 4 + 12));
  return Math.max(5, Math.round(count * 1.4 + 6));
}

export function jobCycleLabel(j: EdgeJob): string {
  if (!j.enabled) return '已暂停';
  return j.cycleType === 'daily' ? `每天 ${j.runTime}` : `每 ${j.intervalMin >= 60 ? `${j.intervalMin / 60} 小时` : `${j.intervalMin} 分钟`}`;
}
