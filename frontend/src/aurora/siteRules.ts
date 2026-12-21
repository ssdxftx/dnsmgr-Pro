/**
 * 站点策略：把「强制 HTTPS / 缓存多久 / 谁不能访问」从各厂商控制台的配置项，
 * 变成一处定义、多处下发的东西。
 *
 * 这一层的职责只有三件事：
 *   1. 把条件与动作翻译成人能读的一句话（condText / actionText）
 *   2. 判断一条策略在某个请求上会不会命中（matchPolicy）
 *   3. 找出互斥的规则（findConflicts）
 */

export type PolicyGroup = 'security' | 'cache' | 'origin' | 'access';

export type CondField = 'host' | 'path' | 'method' | 'ua' | 'geo' | 'ext';
export type CondOp = 'eq' | 'prefix' | 'suffix' | 'contains' | 'regex';

export type ActionType =
  | 'forceHttps'
  | 'hsts'
  | 'redirect'
  | 'cacheTTL'
  | 'bypass'
  | 'addHeader'
  | 'setOrigin'
  | 'block'
  | 'rateLimit';

export interface RuleCondition {
  field: CondField;
  op: CondOp;
  value: string;
}

export interface RuleAction {
  type: ActionType;
  value?: string;
}

/** 一条策略在某个站点上的下发状态 */
export type DispatchState = 'synced' | 'syncing' | 'missing' | 'conflict' | 'failed' | 'na';

export interface Policy {
  id: number;
  name: string;
  group: PolicyGroup;
  /** 数字小的先匹配 */
  priority: number;
  enabled: boolean;
  conditions: RuleCondition[];
  action: RuleAction;
  /** all = 全部站点（含以后新接入的） */
  scope: 'all' | 'sites';
  siteIds: string[];
  /** 近 7 天命中次数 */
  hits7d: number;
  updatedAt: string;
  updatedBy: string;
  note?: string;
  /** 后端标记的下发异常，键为站点 id */
  dispatch?: Record<string, DispatchState>;
}

export interface PolicySite {
  id: string;
  name: string;
  provider: string;
  status: string;
}

export interface PolicyOverview {
  policies: Policy[];
  sites: PolicySite[];
  /** 策略下发失败的原因，键为 `策略id:站点id` */
  failures?: Record<string, string>;
}

export const GROUP_META: Record<PolicyGroup, { label: string; short: string; color: string; icon: string }> = {
  security: { label: '安全与加密', short: '安全', color: 'var(--accent)', icon: 'shield' },
  cache: { label: '缓存与刷新', short: '缓存', color: 'var(--info)', icon: 'flash' },
  origin: { label: '回源与请求头', short: '回源', color: 'var(--warn)', icon: 'server' },
  access: { label: '访问控制', short: '访问', color: 'var(--violet, #9b8cff)', icon: 'lock' },
};

export const FIELD_META: Record<CondField, { label: string; hint: string; sample: string }> = {
  host: { label: '域名', hint: '请求的 Host，不含协议', sample: 'www.example.com' },
  path: { label: '路径', hint: '不含域名的部分，以 / 开头', sample: '/api/' },
  method: { label: '方法', hint: 'GET / POST / PUT 等', sample: 'POST' },
  ua: { label: 'User-Agent', hint: '客户端 User-Agent，支持包含匹配', sample: 'bot' },
  geo: { label: '地区', hint: 'ISO 国家/地区代码，多个用英文逗号分隔', sample: 'CN,HK' },
  ext: { label: '扩展名', hint: '文件扩展名，不含点号，多个用英文逗号分隔', sample: 'jpg,png,webp' },
};

export const OP_META: Record<CondOp, { label: string; sym: string }> = {
  eq: { label: '等于', sym: '=' },
  prefix: { label: '开头是', sym: '^' },
  suffix: { label: '结尾是', sym: '$' },
  contains: { label: '包含', sym: '~' },
  regex: { label: '匹配正则', sym: '.*' },
};

export const ACTION_META: Record<ActionType, { label: string; unit?: string; hint: string }> = {
  forceHttps: { label: '强制 HTTPS', hint: 'HTTP 请求以 301 跳转至 HTTPS，保持域名与路径不变' },
  hsts: { label: '下发 HSTS', unit: '天', hint: '告知浏览器仅通过 HTTPS 访问' },
  redirect: { label: '重定向', hint: '跳转至指定地址，默认状态码 301' },
  cacheTTL: { label: '缓存', unit: '秒', hint: '缓存命中时由边缘节点直接响应' },
  bypass: { label: '不缓存', hint: '不缓存，每次请求均回源，适用于接口与管理后台' },
  addHeader: { label: '加响应头', hint: '格式：名称: 值' },
  setOrigin: { label: '改回源', hint: '指定新的源站地址或端口' },
  block: { label: '拦截', hint: '直接返回 403，不回源' },
  rateLimit: { label: '限速', unit: '次/分', hint: '按客户端 IP 计数，超过阈值返回 429' },
};

const ACTION_ICON: Record<ActionType, string> = {
  forceHttps: 'lock',
  hsts: 'shield',
  redirect: 'arrow',
  cacheTTL: 'flash',
  bypass: 'ban',
  addHeader: 'code',
  setOrigin: 'server',
  block: 'ban',
  rateLimit: 'speed',
};

export function actionIcon(a: RuleAction) {
  return ACTION_ICON[a.type] || 'code';
}

/** 「路径 开头是 /api/」 */
export function condText(c: RuleCondition): string {
  const f = FIELD_META[c.field];
  const o = OP_META[c.op];
  const v = c.op === 'regex' ? `/${c.value}/` : c.value;
  return `${f ? f.label : c.field} ${o ? o.label : c.op} ${v}`;
}

/** 「缓存 300 秒」——秒数超过一天就换单位，2592000 秒没人能一眼看出是 30 天 */
export function actionText(a: RuleAction): string {
  const m = ACTION_META[a.type];
  if (!m) return a.type;
  const v = String(a.value ?? '').trim();
  // 这三个动作不带参数，值里残留了什么都别显示
  if (!v || a.type === 'forceHttps' || a.type === 'bypass' || a.type === 'block') return m.label;
  if (a.type === 'cacheTTL') {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 86400) return `${m.label} ${Math.round(n / 86400)} 天`;
    if (Number.isFinite(n) && n >= 3600) return `${m.label} ${Math.round(n / 3600)} 小时`;
    return `${m.label} ${v} 秒`;
  }
  return m.unit ? `${m.label} ${v} ${m.unit}` : `${m.label} ${v}`;
}

/** 一条策略的完整一句话：条件用「且」连接 */
export function policyLine(p: Policy): string {
  if (!p.conditions.length) return '所有请求';
  return p.conditions.map(condText).join(' 且 ');
}

export function scopeText(p: Policy, sites: PolicySite[]): string {
  if (p.scope === 'all') return `全部 ${sites.length} 个站点`;
  if (p.siteIds.length === 1) {
    const s = sites.find((x) => x.id === p.siteIds[0]);
    return s ? s.name : '1 个站点';
  }
  return `${p.siteIds.length} 个站点`;
}

/** 单条件匹配 */
export function matchCond(c: RuleCondition, req: SimRequest): boolean {
  const raw = String((req as any)[c.field] ?? '');
  const v = String(c.value ?? '');
  if (!v) return true;
  switch (c.op) {
    case 'eq':
      return raw === v;
    case 'prefix':
      return raw.startsWith(v);
    case 'suffix':
      return raw.endsWith(v);
    case 'contains':
      return raw.includes(v);
    case 'regex':
      try {
        return new RegExp(v).test(raw);
      } catch {
        return false;
      }
    default:
      return false;
  }
}

export interface SimRequest {
  scheme: 'http' | 'https';
  host: string;
  path: string;
  method: string;
  ua: string;
  geo: string;
  ext: string;
}

/** 策略是否作用在这个站点上 */
export function appliesTo(p: Policy, siteId: string): boolean {
  if (!p.enabled) return false;
  return p.scope === 'all' || p.siteIds.includes(siteId);
}

export interface SimHit {
  policy: Policy;
  step: number;
}

/**
 * 模拟一次请求：按优先级从小到大逐条试，
 * 命中就记录，遇到终止型动作（拦截 / 重定向 / 强制 HTTPS）就停。
 */
export function simulate(policies: Policy[], siteId: string, req: SimRequest): SimHit[] {
  const list = policies
    .filter((p) => appliesTo(p, siteId))
    .slice()
    .sort((a, b) => a.priority - b.priority);
  const hits: SimHit[] = [];
  for (const p of list) {
    // 已经走 HTTPS 了，「强制 HTTPS」就不该命中——否则每次模拟都停在这一条
    if (p.action.type === 'forceHttps' && req.scheme !== 'http') continue;
    if (!p.conditions.every((c) => matchCond(c, req))) continue;
    hits.push({ policy: p, step: hits.length + 1 });
    if (p.action.type === 'block' || p.action.type === 'redirect' || p.action.type === 'forceHttps') break;
  }
  return hits;
}

/** 最终生效的动作：最后一个命中的非「加头」类动作 */
export function finalAction(hits: SimHit[]): RuleAction | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const t = hits[i].policy.action.type;
    if (t !== 'addHeader' && t !== 'hsts') return hits[i].policy.action;
  }
  return hits.length ? hits[hits.length - 1].policy.action : null;
}

export interface Conflict {
  /** 冲突的两条策略 id */
  pair: [number, number];
  siteId: string;
  siteName: string;
  reason: string;
}

/**
 * 冲突判定只看两件事：同站点、条件可能同时成立、动作互相抵消。
 * 不做完整的可满足性求解——那是编译器的事，运维只需要知道「这两条在打架」。
 */
export function findConflicts(policies: Policy[], sites: PolicySite[]): Conflict[] {
  const out: Conflict[] = [];
  const active = policies.filter((p) => p.enabled);
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      const shared = sites.filter((s) => appliesTo(a, s.id) && appliesTo(b, s.id));
      if (!shared.length) continue;
      const reason = contradict(a, b);
      if (!reason) continue;
      out.push({
        pair: [a.id, b.id],
        siteId: shared[0].id,
        siteName: shared[0].name,
        reason,
      });
    }
  }
  return out;
}

function condKey(c: RuleCondition) {
  return `${c.field}:${c.op}:${c.value}`;
}

function sameConditions(a: Policy, b: Policy): boolean {
  const ka = a.conditions.map(condKey).sort().join('|');
  const kb = b.conditions.map(condKey).sort().join('|');
  return ka === kb;
}

/**
 * 有优先级的规则引擎里，「两条同时命中」不等于冲突——更具体的那条本来就该赢。
 * 真正需要人处理的只有两种：
 *   1. 动作互相抵消，谁先谁后都会出事（HTTPS ↔ HTTP 往返）
 *   2. 条件和优先级都一样，却给出不同答案（改哪条都像是对的）
 */
function contradict(a: Policy, b: Policy): string | null {
  const ta = a.action.type;
  const tb = b.action.type;
  const va = String(a.action.value ?? '');
  const vb = String(b.action.value ?? '');

  if (ta === 'forceHttps' && tb === 'redirect' && /^http:\/\//i.test(vb)) {
    return '同时存在强制跳转 HTTPS 与跳转 HTTP 的规则，会形成重定向循环';
  }
  if (tb === 'forceHttps' && ta === 'redirect' && /^http:\/\//i.test(va)) {
    return '同时存在强制跳转 HTTPS 与跳转 HTTP 的规则，会形成重定向循环';
  }

  if (!sameConditions(a, b)) return null;

  // 缓存 TTL 不一致：最典型的「同一张图在两个控制台缓存时长不同」
  if (ta === 'cacheTTL' && tb === 'cacheTTL' && va !== vb) {
    return `同一请求匹配到两条缓存规则（${va} 秒与 ${vb} 秒），后下发的规则会覆盖先前的规则`;
  }
  if ((ta === 'cacheTTL' && tb === 'bypass') || (ta === 'bypass' && tb === 'cacheTTL')) {
    return '同时存在缓存与不缓存规则，实际结果取决于厂商的执行顺序';
  }
  // 拦截与放行：同一路径既拦又缓存
  if ((ta === 'block' && tb === 'cacheTTL') || (tb === 'block' && ta === 'cacheTTL')) {
    return '同时存在拦截与缓存规则时，请求可能先命中缓存，导致拦截规则未生效';
  }
  return null;
}

export interface CoverageRow {
  policyId: number;
  cells: { siteId: string; state: DispatchState }[];
  synced: number;
  total: number;
}

/** 覆盖率矩阵：策略 × 站点 */
export function coverage(policies: Policy[], sites: PolicySite[]): CoverageRow[] {
  return policies.map((p) => {
    const cells = sites.map((s) => {
      if (p.scope === 'sites' && !p.siteIds.includes(s.id)) {
        return { siteId: s.id, state: 'na' as DispatchState };
      }
      return { siteId: s.id, state: (p.dispatch?.[s.id] || 'synced') as DispatchState };
    });
    const targeted = cells.filter((c) => c.state !== 'na');
    return {
      policyId: p.id,
      cells,
      synced: targeted.filter((c) => c.state === 'synced').length,
      total: targeted.length,
    };
  });
}

export const DISPATCH_META: Record<string, { label: string; tone: string }> = {
  synced: { label: '已生效', tone: 'ok' },
  syncing: { label: '下发中', tone: 'info' },
  missing: { label: '尚未下发', tone: 'neutral' },
  conflict: { label: '冲突', tone: 'danger' },
  failed: { label: '失败', tone: 'danger' },
  na: { label: '不适用', tone: 'muted' },
};

/** 覆盖度：多少个「策略 × 站点」组合真正生效了 */
export function coverageStats(policies: Policy[], sites: PolicySite[]) {
  let ok = 0;
  let total = 0;
  let bad = 0;
  policies.forEach((p) => {
    if (!p.enabled) return;
    const ids = p.scope === 'all' ? sites.map((s) => s.id) : p.siteIds;
    ids.forEach((id) => {
      const st = p.dispatch?.[id] || 'synced';
      // 不适用（站点没开这项能力）既不算生效也不算缺失
      if (st === 'na') return;
      total += 1;
      if (st === 'synced') ok += 1;
      if (st === 'failed' || st === 'conflict') bad += 1;
    });
  });
  // 没有任何可下发组合（全是「不适用」）时不能说 100% 生效——那会把「没落地」显示成「全覆盖」
  return { ok, total, bad, pct: total ? Math.round((ok / total) * 100) : 0 };
}
