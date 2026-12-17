/**
 * 依赖编排：让「先做什么、再做什么」变成系统知道的事。
 *
 * 任务中心能回答「谁在跑、跑没跑」，但回答不了「该不该现在跑」。
 * 证书还没签下来就部署，部署的是旧证书；DNS 还没生效就刷缓存，
 * 刷的是旧回源；备份没校验就上传，坏了也不知道。这些顺序以前靠人记，
 * 记漏一次的表现是「配置改了但没生效」——最难查的那一类。
 *
 * 所以这里把顺序写成链：每一步等什么、等到什么、等多久算超时。
 * 上游失败时，下游不是「失败」，是「没跑」——这个区别是这一页的全部意义。
 */
import type { TaskKind } from './tasks';

export type ChainTrigger = 'cron' | 'event' | 'manual';
/** 上游什么结果才继续 */
export type StepGate = 'success' | 'partial' | 'always';
export type StepState = 'done' | 'running' | 'waiting' | 'blocked' | 'skipped' | 'failed' | 'idle';
export type ChainState = 'ok' | 'partial' | 'running' | 'waiting' | 'stuck' | 'blocked' | 'idle' | 'off';

/** 链上的步骤有两种：调用任务中心的任务，或者链自己做的事（签发、等待、探活） */
export type StepAction =
  | 'issue'
  | 'dns-wait'
  | 'probe'
  | 'export'
  | 'verify'
  | 'upload'
  | 'purge'
  | 'rules'
  | 'notify';

export interface ChainStep {
  key: string;
  /** task：引用任务中心的 key；action：链自身的动作 */
  mode: 'task' | 'action';
  taskKey?: string;
  act?: StepAction;
  label: string;
  target: string;
  gate: StepGate;
  /** 这一步最多等上游多久；超过就标超时并通知 */
  timeoutMin: number;
  state: StepState;
  startedAt?: string;
  endedAt?: string;
  ms?: number;
  /** 结果一句话 */
  note?: string;
  /** 正在等待时：已经等了多久 */
  waitedMin?: number;
  /** 上游给下来的产物：证书 ID、记录值、节点数 */
  artifact?: { label: string; value: string };
  /** 失败或阻塞的原因 */
  why?: string;
}

export interface ChainCycle {
  id: string;
  startedAt: string;
  trigger: string;
  /** 本轮走到第几步（0 基） */
  at: number;
  totalMs?: number;
}

export interface ChainHistoryRow {
  at: string;
  result: 'ok' | 'partial' | 'fail';
  ms: number;
  /** 死在第几步（0 基），-1 表示没死 */
  diedAt: number;
  note?: string;
}

export interface Chain {
  id: number;
  name: string;
  note: string;
  enabled: boolean;
  trigger: ChainTrigger;
  /** 「每天 03:00」「证书到期前 30 天」 */
  triggerText: string;
  triggerDetail: string;
  owner: string;
  steps: ChainStep[];
  /** 从未跑过的链没有本轮 */
  cycle?: ChainCycle;
  history: ChainHistoryRow[];
  /** 由哪条链完成后触发（链间串联）；没有则为 null */
  after?: number | null;
}

export const STEP_STATE: Record<StepState, { label: string; tone: string; icon: string }> = {
  done: { label: '完成', tone: 'ok', icon: 'check' },
  running: { label: '执行中', tone: 'info', icon: 'play' },
  waiting: { label: '等上游', tone: 'warn', icon: 'clock' },
  blocked: { label: '未执行', tone: 'neutral', icon: 'lock' },
  skipped: { label: '已跳过', tone: 'neutral', icon: 'skip' },
  failed: { label: '失败', tone: 'danger', icon: 'x' },
  idle: { label: '未开始', tone: 'neutral', icon: 'dot' },
};

export const CHAIN_STATE: Record<ChainState, { label: string; tone: string; color: string }> = {
  ok: { label: '已跑完', tone: 'ok', color: 'var(--ok)' },
  partial: { label: '带告警完成', tone: 'warn', color: 'var(--warn)' },
  running: { label: '执行中', tone: 'info', color: 'var(--info)' },
  waiting: { label: '等待中', tone: 'warn', color: 'var(--accent-3)' },
  stuck: { label: '卡住了', tone: 'danger', color: 'var(--danger)' },
  blocked: { label: '未执行', tone: 'danger', color: 'var(--danger)' },
  idle: { label: '待首轮', tone: 'info', color: 'var(--info)' },
  off: { label: '未启用', tone: 'neutral', color: 'var(--text-4)' },
};

export const TRIGGER_META: Record<ChainTrigger, { label: string; note: string }> = {
  cron: { label: '定时', note: '按周期自己开始' },
  event: { label: '事件', note: '由外部事件触发' },
  manual: { label: '手动', note: '点一下才开始' },
};

export const ACTION_META: Record<StepAction, { label: string; verb: string }> = {
  issue: { label: '签发证书', verb: '签发' },
  'dns-wait': { label: '等待解析生效', verb: '等待' },
  probe: { label: '探活校验', verb: '探活' },
  export: { label: '导出记录', verb: '导出' },
  verify: { label: '校验结果', verb: '校验' },
  upload: { label: '上传归档', verb: '上传' },
  purge: { label: '刷新缓存', verb: '刷新' },
  rules: { label: '下发策略', verb: '下发' },
  notify: { label: '发通知', verb: '通知' },
};

/* ---------------- 链的状态 ---------------- */

export function chainStateOf(c: Chain): ChainState {
  if (!c.enabled) return 'off';
  const states = c.steps.map((s) => s.state);
  const failAt = states.indexOf('failed');
  if (failAt >= 0) {
    // 失败之后还继续跑的步骤，说明这一步条件是「不论结果」——那是告警，不是卡住
    const continued = states
      .slice(failAt + 1)
      .some((s) => s === 'done' || s === 'running' || s === 'waiting');
    return continued ? 'partial' : 'stuck';
  }
  if (states.includes('blocked')) return 'blocked';
  if (states.includes('running')) return 'running';
  if (states.includes('waiting')) return 'waiting';
  if (states.every((s) => s === 'idle')) return c.cycle ? 'running' : 'idle';
  if (states.includes('skipped')) {
    // 跳过本身不是问题：通知被跳过是设计如此。但整轮只有跳过就说明什么也没做
    return states.some((s) => s === 'done') ? 'ok' : 'partial';
  }
  return 'ok';
}

/** 死在第几步；没有失败也没有阻塞时返回 null */
export function stuckOf(c: Chain): { index: number; step: ChainStep; rest: number } | null {
  const failAt = c.steps.findIndex((s) => s.state === 'failed');
  if (failAt >= 0) {
    const after = c.steps.slice(failAt + 1);
    const continued = after.some((s) => s.state === 'done' || s.state === 'running' || s.state === 'waiting');
    if (!continued) return { index: failAt, step: c.steps[failAt], rest: after.length };
  }
  const blockAt = c.steps.findIndex((s) => s.state === 'blocked');
  if (blockAt >= 0) {
    return { index: blockAt, step: c.steps[blockAt], rest: c.steps.length - blockAt - 1 };
  }
  return null;
}

export function waitingOf(c: Chain): ChainStep[] {
  return c.steps.filter((s) => s.state === 'waiting' || s.state === 'running');
}

/** 上游是谁：等待/阻塞/失败的步骤都想知道 */
export function upstreamOf(c: Chain, index: number): ChainStep | null {
  return index > 0 ? c.steps[index - 1] : null;
}

export function downstreamOf(c: Chain, index: number): ChainStep[] {
  return c.steps.slice(index + 1);
}

export function gateText(g: StepGate): string {
  if (g === 'success') return '成功后';
  if (g === 'partial') return '成功或部分成功后';
  return '不论结果';
}

export function gateShort(g: StepGate): string {
  if (g === 'success') return '成功后';
  if (g === 'partial') return '成功/部分';
  return '总是';
}

/** 「1 分 12 秒」；超过一小时就别用秒了 */
export function durationText(ms: number | undefined | null): string {
  if (!ms || ms < 0) return '—';
  if (ms < 1000) return `${ms} 毫秒`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m} 分 ${rest} 秒` : `${m} 分钟`;
  const h = Math.floor(m / 60);
  return `${h} 小时 ${m % 60} 分`;
}

export function sinceText(min: number | undefined): string {
  if (min === undefined || min === null) return '—';
  const m = Math.max(0, Math.round(min));
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时 ${m % 60} 分`;
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`;
}

/* ---------------- 结论文案 ---------------- */

/** 一张链卡片顶部的两行：说人话，不写状态码 */
export function chainHeadline(c: Chain): { title: string; sub: string; tone: string } {
  const st = chainStateOf(c);
  const stuck = stuckOf(c);
  const wait = waitingOf(c);

  if (st === 'off') {
    return {
      title: '未启用',
      sub: c.steps.length ? `已配好 ${c.steps.length} 步，启用后才会开始跑` : '还没有步骤',
      tone: 'neutral',
    };
  }
  if (stuck) {
    const s = stuck.step;
    if (s.state === 'failed') {
      return {
        title: `卡在第 ${stuck.index + 1} 步：${s.label}`,
        sub: `${stuck.rest ? `后面 ${stuck.rest} 步还没跑` : '这是最后一步'} · ${s.why || s.note || '没有给出原因'}`,
        tone: 'danger',
      };
    }
    return {
      title: `第 ${stuck.index + 1} 步没有执行`,
      sub: `${s.why || '上游没有给出可继续的结果'}`,
      tone: 'danger',
    };
  }
  if (st === 'running' || st === 'waiting') {
    const cur = wait.find((s) => s.state === 'running') || wait[0];
    if (!cur) return { title: '执行中', sub: '正在推进', tone: 'info' };
    const idx = c.steps.indexOf(cur);
    const up = upstreamOf(c, idx);
    if (cur.state === 'running') {
      return {
        title: `第 ${idx + 1} 步正在跑：${cur.label}`,
        sub: cur.waitedMin !== undefined ? `已经开始 ${sinceText(cur.waitedMin)}${cur.note ? ` · ${cur.note}` : ''}` : cur.note || '正在执行',
        tone: 'info',
      };
    }
    return {
      title: `第 ${idx + 1} 步在等${up ? `「${up.label}」` : '上游'}`,
      sub: cur.waitedMin !== undefined ? `已等 ${sinceText(cur.waitedMin)} · 上限 ${cur.timeoutMin} 分钟` : `上限 ${cur.timeoutMin} 分钟`,
      tone: 'warn',
    };
  }
  if (st === 'idle') {
    return { title: '等待首轮', sub: c.triggerText, tone: 'info' };
  }
  if (st === 'partial') {
    const bad = c.steps.find((s) => s.state === 'failed');
    if (bad) {
      return {
        title: `「${bad.label}」失败了，链仍然往下走`,
        sub: `${bad.why || bad.note || '没有给出原因'} · 这一步设的是「不论结果都继续」`,
        tone: 'warn',
      };
    }
    const skip = c.steps.find((s) => s.state === 'skipped');
    return {
      title: '跑完了，但有一处需要看',
      sub: skip ? `「${skip.label}」被跳过：${skip.note || '条件不满足'}` : '有步骤返回了告警',
      tone: 'warn',
    };
  }
  return {
    title: '本轮已跑完',
    sub: c.cycle?.totalMs ? `用时 ${durationText(c.cycle.totalMs)} · ${c.steps.length} 步全部完成` : `${c.steps.length} 步全部完成`,
    tone: 'ok',
  };
}

/** 人工放行会打断「上游成功才继续」，所以要留痕；这里给出放行后谁会跟着跑 */
export function releaseImpact(c: Chain, index: number): { steps: ChainStep[]; text: string } {
  const steps = downstreamOf(c, index).filter((s) => s.state === 'blocked' || s.state === 'waiting' || s.state === 'idle');
  if (!steps.length) return { steps, text: '这是最后一步，放行后不会连带触发别的步骤。' };
  return {
    steps,
    text: `放行后，后面的 ${steps.map((s) => `「${s.label}」`).join('、')} 会按各自条件继续。它们拿到的上游结果仍然是失败的那一次。`,
  };
}

/* ---------------- 编辑校验 ---------------- */

export interface ChainIssue {
  level: 'error' | 'warn';
  text: string;
}

/** 链间串联的环检测：after 指针只可能形成单链，顺着走一遍即可 */
export function findCycle(chains: Chain[], startId: number, afterMap?: Record<number, number | null>): number[] | null {
  const next = (id: number) => {
    if (afterMap) return afterMap[id] ?? null;
    const c = chains.find((x) => x.id === id);
    return c?.after ?? null;
  };
  const seen: number[] = [];
  let cur: number | null = startId;
  while (cur !== null && cur !== undefined) {
    if (seen.includes(cur)) return [...seen, cur];
    seen.push(cur);
    cur = next(cur);
  }
  return null;
}

export function validateChain(
  draft: { name: string; steps: { label: string; taskKey?: string; mode: 'task' | 'action' }[]; after?: number | null },
  chains: Chain[],
): ChainIssue[] {
  const out: ChainIssue[] = [];
  if (!draft.name.trim()) out.push({ level: 'error', text: '链要有名字——出问题时通知里会带上它。' });
  if (!draft.steps.length) out.push({ level: 'error', text: '至少要有一步，否则这条链没有意义。' });
  const keys = draft.steps.map((s) => s.taskKey || s.label);
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) {
    const s = draft.steps.find((x) => (x.taskKey || x.label) === dup);
    out.push({ level: 'error', text: `「${s?.label || dup}」出现了两次。同一步骤跑两遍会拿同一份结果，多半是配错了。` });
  }
  if (draft.steps.length === 1) out.push({ level: 'warn', text: '只有一个步骤，没有依赖关系——直接放任务中心跑就行。' });
  if (draft.after) {
    const ring = findCycle(chains, draft.after, {
      ...Object.fromEntries(chains.map((c) => [c.id, c.after ?? null])),
    });
    if (ring) {
      out.push({
        level: 'error',
        text: `这条链会和 ${ring.map((id) => `#${id}`).join(' → ')} 首尾相接成环，永远不会开始。`,
      });
    }
  }
  return out;
}

/** 停用一条链会影响什么：本身不跑，下游链也没有触发源 */
export function impactOf(c: Chain, all: Chain[]): { chains: Chain[]; tasks: number } {
  const chains: Chain[] = [];
  let cur: Chain | undefined = c;
  const seen = new Set<number>([c.id]);
  // 顺着 after 往下找
  for (let i = 0; i < 6; i += 1) {
    const next = all.find((x) => x.after === cur?.id);
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    chains.push(next);
    cur = next;
  }
  const tasks = c.steps.filter((s) => s.mode === 'task').length;
  return { chains, tasks };
}
