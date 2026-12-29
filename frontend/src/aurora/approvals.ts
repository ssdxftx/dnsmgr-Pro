/**
 * 变更审批的判定模型。
 *
 * 这一层要做的事只有三件：
 * 1. 给一次变更打分，并说出分数是怎么来的（不只是给个「高风险」的结论）
 * 2. 算出这次变更需要几个人批、谁能批
 * 3. 说清「还能等到什么时候」——申请单会过期，批准后也有执行窗口
 */

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type ApprovalState =
  | 'pending'
  | 'approved'
  | 'executing'
  | 'done'
  | 'rejected'
  | 'expired'
  | 'withdrawn'
  | 'invalidated';
export type ChangeKind = 'domain' | 'dns' | 'cert' | 'backup' | 'task' | 'site' | 'directory';
export type ChangeAction = 'delete' | 'update' | 'create' | 'disable' | 'switch';

export interface DiffRow {
  key: string;
  label: string;
  before: string;
  after: string;
  tone: 'add' | 'del' | 'mod' | 'same';
}

export interface ChangeScope {
  /** 受影响的解析记录数 */
  records?: number;
  domains?: number;
  sites?: number;
  nodes?: number;
  /** 是否作用于生产环境（有真实流量） */
  production: boolean;
  /** 是否影响付费客户 / 对外服务 */
  paid?: boolean;
}

export interface ApprovalChange {
  kind: ChangeKind;
  action: ChangeAction;
  label: string;
  target: string;
  diff: DiffRow[];
  scope: ChangeScope;
  /** 真正交给执行器的参数（如 payload.ids），审批人必须能核对 */
  payload?: Record<string, any>;
}

export interface RiskFactor {
  label: string;
  points: number;
  note: string;
}

export interface Risk {
  level: RiskLevel;
  score: number;
  factors: RiskFactor[];
}

export interface Approver {
  name: string;
  role: string;
  state: 'wait' | 'ok' | 'no';
  at?: string;
  note?: string;
}

export interface Approval {
  id: number;
  no: string;
  title: string;
  reason: string;
  requester: { name: string; role: string; dept: string };
  createdAt: string;
  /** 申请单剩余有效期（秒）；0 表示已过期 */
  expireInSec: number;
  ttlHours: number;
  change: ApprovalChange;
  risk: Risk;
  need: { count: number; roles: string[]; excludeRequester: boolean };
  approvers: Approver[];
  state: ApprovalState;
  /** 批准后的执行窗口剩余秒数 */
  windowLeftSec?: number;
  windowMin?: number;
  /** 执行前重新校验的结果：目标在批准后有没有被改过 */
  snapshot?: { label: string; ok: boolean };
  execution?: { at: string; result: 'ok' | 'failed'; note: string };
  /** 紧急通道：自己执行了，但要事后复核 */
  urgent?: boolean;
  review?: { dueInSec: number; done: boolean };
  stateNote?: string;
  related?: { kind: string; label: string; path: string }[];
  source?: string;
}

export interface ApprovalRule {
  id: number;
  name: string;
  note: string;
  kinds: ChangeKind[];
  /** 只对达到这个分数以上的变更生效 */
  minScore: number;
  /** 越具体的规则优先级越高，先被匹配 */
  priority: number;
  need: number;
  roles: string[];
  excludeRequester: boolean;
  windowMin: number;
  ttlHours: number;
  enabled: boolean;
  hits30d: number;
}

/* ------------------------------------------------------------------ */
/* 元数据                                                              */
/* ------------------------------------------------------------------ */

export const KIND_META: Record<ChangeKind, { label: string; short: string }> = {
  domain: { label: '域名', short: '域名' },
  dns: { label: '解析记录', short: '解析记录' },
  cert: { label: '证书', short: '证书' },
  backup: { label: '备份任务', short: '备份' },
  task: { label: '自动化任务', short: '任务' },
  site: { label: '站点配置', short: '站点' },
  directory: { label: '目录同步', short: '同步' },
};

export const ACTION_META: Record<ChangeAction, { label: string }> = {
  delete: { label: '删除' },
  update: { label: '修改' },
  create: { label: '新增' },
  disable: { label: '停用' },
  switch: { label: '切换' },
};

export const RISK_META: Record<RiskLevel, { label: string; tone: string; say: string }> = {
  low: { label: '低', tone: 'low', say: '单人可执行，仅需记录操作留痕' },
  medium: { label: '中', tone: 'medium', say: '需另一名审批人确认' },
  high: { label: '高', tone: 'high', say: '需两名审批人，且不能为申请人本人' },
  critical: { label: '极高', tone: 'critical', say: '需两名审批人，并指定变更窗口与事后复盘' },
};

export const STATE_META: Record<ApprovalState, { label: string; tone: string }> = {
  pending: { label: '待批', tone: 'wait' },
  approved: { label: '已批待执行', tone: 'ok' },
  executing: { label: '执行中', tone: 'live' },
  done: { label: '已执行', tone: 'ok' },
  rejected: { label: '已驳回', tone: 'no' },
  expired: { label: '已过期', tone: 'dead' },
  withdrawn: { label: '已撤回', tone: 'dead' },
  invalidated: { label: '已作废', tone: 'warn' },
};

/* ------------------------------------------------------------------ */
/* 打分                                                                */
/* ------------------------------------------------------------------ */

/** 操作本身的危险程度。删除 > 停用 > 切换 > 修改 > 新增 */
const BASE: Record<string, number> = {
  'domain.delete': 45,
  'domain.update': 26,
  'domain.create': 16,
  'dns.delete': 38,
  'dns.update': 20,
  'dns.create': 14,
  'cert.switch': 30,
  'cert.delete': 28,
  'cert.create': 12,
  'backup.disable': 28,
  'backup.update': 16,
  'task.disable': 18,
  'task.update': 13,
  'site.update': 22,
  'directory.update': 30,
};

export function baseScore(kind: ChangeKind, action: ChangeAction): number {
  return BASE[`${kind}.${action}`] ?? 16;
}

/** 规模分：按影响条数取对数——10 条和 100 条不是十倍差距，但确实更危险 */
export function scaleOf(scope: ChangeScope): { n: number; points: number } {
  const n = Math.max(scope.records || 0, scope.domains || 0, scope.nodes || 0, scope.sites || 0);
  if (n <= 1) return { n, points: 0 };
  return { n, points: Math.min(24, Math.round(Math.log2(n + 1) * 6)) };
}

export function scoreOf(change: ApprovalChange): Risk {
  const factors: RiskFactor[] = [];
  const base = baseScore(change.kind, change.action);
  factors.push({
    label: `${ACTION_META[change.action].label}${KIND_META[change.kind].label}`,
    points: base,
    note: change.action === 'delete' ? '删除后仅能通过备份恢复' : '操作本身可控，但会影响正在运行的流量',
  });

  const scale = scaleOf(change.scope);
  if (scale.points > 0) {
    factors.push({
      label: `影响 ${scale.n} 项资源`,
      points: scale.points,
      note: scale.n >= 10 ? '涉及资源越多，逐项回滚难度越高' : '范围有限，可逐项核对',
    });
  }

  if (change.scope.production) {
    factors.push({ label: '作用于生产', points: 18, note: '生产环境有真实流量，变更错误会立即影响用户' });
  }
  if ((change.scope.sites || 0) > 0) {
    factors.push({ label: `${change.scope.sites} 个站点依赖`, points: 10, note: '变更将连带影响相关站点，不仅限于解析记录' });
  }
  if (change.scope.paid) {
    factors.push({ label: '影响对外服务', points: 6, note: '有付费客户使用，故障需对外说明' });
  }

  const score = factors.reduce((s, f) => s + f.points, 0);
  return { level: levelOf(score), score, factors };
}

export function levelOf(score: number): RiskLevel {
  if (score >= 78) return 'critical';
  if (score >= 62) return 'high';
  if (score >= 46) return 'medium';
  return 'low';
}

/** 需要几个人、什么角色。低风险不设门槛，但依然写审计。 */
export function needOf(level: RiskLevel): { count: number; roles: string[]; excludeRequester: boolean } {
  if (level === 'critical') return { count: 2, roles: ['运维'], excludeRequester: true };
  if (level === 'high') return { count: 2, roles: ['运维'], excludeRequester: true };
  if (level === 'medium') return { count: 1, roles: ['运维'], excludeRequester: true };
  return { count: 0, roles: [], excludeRequester: false };
}

/**
 * 命中的审批规则。按 minScore 从高到低匹配，第一条说了算——
 * 顺序就是优先级：越具体的规则分越高，先被看到。
 */
export function matchRule(change: ApprovalChange, score: number, rules: ApprovalRule[]): ApprovalRule | null {
  return (
    [...rules]
      .filter((r) => r.enabled && r.kinds.includes(change.kind) && score >= r.minScore)
      .sort((a, b) => b.priority - a.priority || b.minScore - a.minScore)[0] || null
  );
}

/* ------------------------------------------------------------------ */
/* 进度与时间                                                          */
/* ------------------------------------------------------------------ */

export function okCount(a: Approval): number {
  return a.approvers.filter((x) => x.state === 'ok').length;
}

/** 还差几个人；低风险返回 0 */
export function shortOf(a: Approval): number {
  return Math.max(0, a.need.count - okCount(a));
}

export function progressText(a: Approval): string {
  if (a.need.count === 0) return '无需审批';
  const short = shortOf(a);
  return short === 0 ? '人数已够，等执行' : `已批 ${okCount(a)} / ${a.need.count}`;
}

/** 倒计时文案。不写「0 天」，写「已过期」。 */
export function countdown(sec?: number): string {
  if (sec === undefined) return '';
  if (sec <= 0) return '已过期';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d} 天 ${h % 24} 小时`;
  }
  if (h > 0) return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
  if (m > 0) return `${m} 分`;
  return `${Math.max(1, Math.floor(sec))} 秒`;
}

export type Urgency = 'now' | 'soon' | 'calm' | 'dead';

export function urgencyOf(a: Approval): Urgency {
  if (a.expireInSec <= 0) return 'dead';
  if (a.expireInSec <= 2 * 3600) return 'now';
  if (a.expireInSec <= 12 * 3600) return 'soon';
  return 'calm';
}

export function urgencySay(u: Urgency): string {
  if (u === 'now') return '两小时内失效';
  if (u === 'soon') return '今天之内要处理';
  if (u === 'dead') return '已经失效';
  return '';
}

/** 待批列表按「还剩多久失效」排，不按提交时间——先提交的未必先失效 */
export function sortPending(list: Approval[]): Approval[] {
  return [...list].sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    return a.expireInSec - b.expireInSec;
  });
}

/* ------------------------------------------------------------------ */
/* diff                                                                */
/* ------------------------------------------------------------------ */

export function diffStats(diff: DiffRow[]): { add: number; del: number; mod: number } {
  return {
    add: diff.filter((d) => d.tone === 'add').length,
    del: diff.filter((d) => d.tone === 'del').length,
    mod: diff.filter((d) => d.tone === 'mod').length,
  };
}

export function diffLine(d: DiffRow): string {
  if (d.tone === 'add') return `+ ${d.after}`;
  if (d.tone === 'del') return `- ${d.before}`;
  if (d.tone === 'mod') return `${d.before} → ${d.after}`;
  return d.before;
}

/* ------------------------------------------------------------------ */
/* 判定：我能不能批                                                    */
/* ------------------------------------------------------------------ */

export interface Me {
  name: string;
  role: string;
}

export type BlockReason = 'self' | 'already' | 'done' | 'dead' | 'no-right' | 'urgent-review' | '';

export function blockOf(a: Approval, me: Me): BlockReason {
  if (a.state === 'done' || a.state === 'rejected' || a.state === 'expired' || a.state === 'withdrawn') return 'done';
  if (a.state === 'invalidated') return 'dead';
  if (a.expireInSec <= 0) return 'dead';
  if (a.urgent && a.review && !a.review.done) return 'urgent-review';
  if (a.need.excludeRequester && a.requester.name === me.name) return 'self';
  if (a.approvers.some((x) => x.name === me.name && x.state === 'ok')) return 'already';
  if (a.need.roles.length && !a.need.roles.includes(me.role) && me.role !== '管理员') return 'no-right';
  return '';
}

export function blockSay(r: BlockReason): string {
  if (r === 'self') return '不能批自己发起的变更';
  if (r === 'already') return '你已经批过了';
  if (r === 'done') return '这张单已经结束';
  if (r === 'dead') return '已失效，需要重新申请';
  if (r === 'no-right') return '你的角色不在审批人范围内';
  if (r === 'urgent-review') return '紧急执行还没复盘，先完成复核';
  return '';
}

export function canAct(a: Approval, me: Me): boolean {
  return a.state === 'pending' && blockOf(a, me) === '';
}

/* ------------------------------------------------------------------ */
/* 校验                                                                */
/* ------------------------------------------------------------------ */

export interface ApprovalIssue {
  field: string;
  level: 'error' | 'warn';
  text: string;
}

export interface DraftApproval {
  title: string;
  reason: string;
  kind: ChangeKind;
  action: ChangeAction;
  target: string;
  records: number;
  domains: number;
  nodes: number;
  production: boolean;
  paid: boolean;
}

export function validateDraft(d: DraftApproval): ApprovalIssue[] {
  const out: ApprovalIssue[] = [];
  if (!d.title.trim()) out.push({ field: 'title', level: 'error', text: '请简要说明本次变更内容，审批人将优先查看此项' });
  if (d.reason.trim().length < 8) {
    out.push({ field: 'reason', level: 'error', text: '请说明变更原因（至少 8 个字），供事后追溯' });
  }
  if (!d.target.trim()) out.push({ field: 'target', level: 'error', text: '请填写具体资源，例如 api.example.com 的 12 条 A 记录' });
  if (d.action === 'delete' && d.reason.trim().length < 16) {
    out.push({ field: 'reason', level: 'warn', text: '删除类变更请写明恢复方案，包括备份来源与预计恢复时间' });
  }
  if (d.kind === 'dns' && d.records <= 0) {
    out.push({ field: 'records', level: 'warn', text: '未填写影响条数时，风险将按 1 项资源估算，可能低于实际情况' });
  }
  return out;
}
