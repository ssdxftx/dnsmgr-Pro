/**
 * 失败之后的第一件事，不是重跑，是判断这次失败值不值得再试。
 *
 * 现在的做法只有两种：一律不重试（等人工发现），或者一律重试三次（
 * 认证失败也重试，限流也重试）。两种都不对，而且第二种更危险：
 * AccessKey 过期重试三次，等于连续三次失败登录；被限流之后硬重试，
 * 封禁窗口会从 60 秒变成 15 分钟。
 *
 * 所以这里先把失败分类，再让每类有自己的退避曲线和上限。
 * 分类靠错误文本里的特征，规则写在 CLASS_RULES 里，可读、可解释。
 */
import type { TaskKind } from './tasks';

export type FailClass = 'transient' | 'rate-limit' | 'auth' | 'not-ready' | 'config' | 'unreachable' | 'unknown';

export type RetryVerdict = 'yes' | 'limit' | 'later' | 'no';

export const FAIL_META: Record<
  FailClass,
  {
    label: string;
    short: string;
    tone: string;
    color: string;
    verdict: RetryVerdict;
    /** 长什么样：运维在日志里看到的原文特征 */
    pattern: string;
    /** 怎么处理 */
    advice: string;
    /** 为什么 */
    why: string;
  }
> = {
  transient: {
    label: '瞬时故障',
    short: '瞬时',
    tone: 'warn',
    color: 'var(--warn)',
    verdict: 'yes',
    pattern: '连接超时、ECONNRESET、502 / 504、TLS 握手失败',
    advice: '指数退避重试 3 次，越往后间隔越长，直到撞上总窗口',
    why: '这类失败和参数无关，重来一次往往就好了。但必须退避：立刻重试多半还会撞上同一个坏节点。',
  },
  'rate-limit': {
    label: '被限流',
    short: '限流',
    tone: 'warn',
    color: 'var(--accent-3)',
    verdict: 'limit',
    pattern: '429、QPS 超限、Too Many Requests、请求频率过高',
    advice: '有 Retry-After 就照它等；没有就固定 60 秒，最多 2 次',
    why: '对方已经明确说「慢一点」。立刻重试等于继续打，封禁窗口通常按次数加长：60 秒 → 15 分钟 → 1 小时。',
  },
  auth: {
    label: '认证或权限',
    short: '认证',
    tone: 'danger',
    color: 'var(--danger)',
    verdict: 'no',
    pattern: '401 / 403、AccessDenied、签名错误、密钥过期',
    advice: '不重试，直接通知人，并在待办里生成一条',
    why: '过期的密钥不会因为再试一次而恢复。连续失败还可能被厂商风控标记，把「密钥过期」升级成「账号锁定」。',
  },
  'not-ready': {
    label: '上游没准备好',
    short: '未就绪',
    tone: 'info',
    color: 'var(--info)',
    verdict: 'later',
    pattern: 'DNS 未生效、NXDOMAIN、证书尚未签发、记录不存在',
    advice: '分钟级延迟重试（从 5 分钟起），重试前先确认上游状态',
    why: '这不是故障，是时序。秒级重试没有意义——解析生效本来就要几分钟，重试十次也只是催了十次。',
  },
  config: {
    label: '参数或配置错',
    short: '配置',
    tone: 'danger',
    color: 'var(--danger)',
    verdict: 'no',
    pattern: '400、格式非法、规则冲突、不支持的类型',
    advice: '不重试，回退到人',
    why: '参数非法是确定性的。重试只会把同一条错误写进日志三遍，让人误以为「试过了，不行」。',
  },
  unreachable: {
    label: '目标不可达',
    short: '不可达',
    tone: 'warn',
    color: 'var(--accent-2)',
    verdict: 'limit',
    pattern: 'ECONNREFUSED、源站 502、节点宕机、端口不通',
    advice: '重试 1–2 次；连续失败切备用通道或标记节点异常',
    why: '可能是节点重启，也可能是真的挂了。两次之内分不清，但超过两次就该换路，而不是继续敲同一扇门。',
  },
  unknown: {
    label: '未识别',
    short: '未知',
    tone: 'neutral',
    color: 'var(--text-4)',
    verdict: 'limit',
    pattern: '没有匹配到任何特征',
    advice: '保守重试 1 次，然后交给人',
    why: '分类器不认识，就不该假装认识。一次试探性重试足够，剩下的人工看。',
  },
};

export const VERDICT_META: Record<RetryVerdict, { label: string; tone: string; text: string }> = {
  yes: { label: '值得重试', tone: 'ok', text: '再试一次有较大概率成功' },
  limit: { label: '有限重试', tone: 'warn', text: '可以试，但必须退避并有上限' },
  later: { label: '稍后再试', tone: 'info', text: '现在试没用，等上游准备好' },
  no: { label: '不要重试', tone: 'danger', text: '同样的输入会得到同样的结果' },
};

/* ---------------- 分类器 ---------------- */

interface Rule {
  cls: FailClass;
  /** 命中任意一条即可 */
  re: RegExp[];
  weight: number;
}

/** 顺序即优先级：认证最确定，其次是限流、未就绪，最后才是宽泛的网络类 */
const CLASS_RULES: Rule[] = [
  {
    cls: 'auth',
    weight: 10,
    re: [/401/, /403/, /unauthor/i, /forbidden/i, /accessdenied/i, /access denied/i, /invalidaccesskey/i, /signature/i, /签名/i, /无权/i, /未授权/i, /密钥.*(过期|失效|错误)/, /token.*(expired|invalid)/i],
  },
  {
    cls: 'rate-limit',
    weight: 9,
    re: [/429/, /too many requests/i, /rate.?limit/i, /throttl/i, /qps/i, /频率|限流|请求过快|请求过多/],
  },
  {
    cls: 'not-ready',
    weight: 8,
    re: [/nxdomain/i, /未生效/, /尚未签发/, /还没签发/, /证书.*(不存在|未就绪)/, /记录.*不存在/, /not\s*found.*dns/i, /dns.*(验证|校验).*(超时|失败|未通过)/],
  },
  {
    cls: 'unreachable',
    weight: 7,
    re: [/econnrefused/i, /connection refused/i, /连接被拒/, /源站.*(502|不可达|无响应)/, /节点.*(宕机|离线|不可达)/, /端口.*(不通|无响应)/],
  },
  {
    cls: 'transient',
    weight: 6,
    re: [/etimedout/i, /timeout/i, /超时/, /econnreset/i, /连接.*重置/, /\b50[234]\b/, /tls/i, /handshake/i, /握手/, /temporarily/i, /try again/i],
  },
  {
    cls: 'config',
    weight: 5,
    re: [/\b400\b/, /invalid[\s_-]*param(eter)?s?/i, /invalid[\s_-]*(argument|format)/i, /参数.*(非法|错误|不合法)/, /格式.*(错误|非法)/, /冲突/, /不支持/, /not supported/i, /validation/i],
  },
];

export interface Classification {
  cls: FailClass;
  label: string;
  verdict: RetryVerdict;
  /** 命中了哪些特征，用来解释「为什么这么判」 */
  hits: string[];
  confidence: 'high' | 'low';
}

/**
 * 把一条错误文本归到六类里。
 * 命中越多、越靠前，置信度越高；一条都没命中就是 unknown，不硬猜。
 */
export function classify(text: string): Classification {
  const s = String(text || '');
  let best: { cls: FailClass; hits: string[]; weight: number } | null = null;
  for (const rule of CLASS_RULES) {
    const hits: string[] = [];
    for (const re of rule.re) {
      const m = re.exec(s);
      if (m) hits.push(m[0]);
    }
    if (hits.length && (!best || rule.weight > best.weight || (rule.weight === best.weight && hits.length > best.hits.length))) {
      best = { cls: rule.cls, hits, weight: rule.weight };
    }
  }
  if (!best) {
    return { cls: 'unknown', label: FAIL_META.unknown.label, verdict: 'limit', hits: [], confidence: 'low' };
  }
  const meta = FAIL_META[best.cls];
  return {
    cls: best.cls,
    label: meta.label,
    verdict: meta.verdict,
    hits: [...new Set(best.hits)].slice(0, 3),
    confidence: best.hits.length >= 2 || best.weight >= 8 ? 'high' : 'low',
  };
}

/* ---------------- 策略与退避 ---------------- */

export type BackoffMode = 'fixed' | 'exp' | 'linear';

export interface RetryPolicy {
  id: number;
  name: string;
  note: string;
  enabled: boolean;
  /** 覆盖哪些失败类型 */
  classes: FailClass[];
  /** 只作用于这些任务类型；空数组表示全部 */
  kinds: TaskKind[];
  maxAttempts: number;
  mode: BackoffMode;
  baseSec: number;
  factor: number;
  capSec: number;
  /** 抖动百分比：0-50，避免同一批任务在同一秒一起重试 */
  jitter: number;
  /** 用完次数之后做什么 */
  onExhaust: 'notify' | 'pause' | 'fallback';
  fallback: string;
  /** 总窗口：超过这个时长就不再重试 */
  windowMin: number;
  /** 7 天命中次数，仅用于展示策略的实际作用 */
  hit7d?: number;
  saved7d?: number;
}

export const BACKOFF_META: Record<BackoffMode, { label: string }> = {
  fixed: { label: '固定间隔' },
  exp: { label: '指数退避' },
  linear: { label: '线性递增' },
};

export const EXHAUST_META: Record<RetryPolicy['onExhaust'], { label: string; note: string }> = {
  notify: { label: '通知人', note: '按通知路由发给值班' },
  pause: { label: '暂停任务', note: '避免继续失败刷屏，等人处理' },
  fallback: { label: '切备用', note: '换通道 / 换节点再试一次' },
};

/** 第 n 次重试之前要等多少秒；n 从 1 开始 */
export function backoffSec(p: RetryPolicy, n: number): number {
  const base = Math.max(1, p.baseSec);
  let sec = base;
  if (p.mode === 'exp') sec = base * Math.pow(Math.max(1, p.factor), n - 1);
  else if (p.mode === 'linear') sec = base * n;
  return Math.min(Math.round(sec), Math.max(base, p.capSec || 3600));
}

export interface AttemptPlan {
  n: number;
  /** 距第一次失败多少秒 */
  atSec: number;
  waitSec: number;
  atText: string;
}

/** 一条策略的完整节奏：第 1 次等多久、第 2 次等多久、累计多久 */
export function planOf(p: RetryPolicy): AttemptPlan[] {
  const out: AttemptPlan[] = [];
  let acc = 0;
  for (let n = 1; n <= Math.max(0, p.maxAttempts); n += 1) {
    const wait = backoffSec(p, n);
    acc += wait;
    if (p.windowMin && acc > p.windowMin * 60) break;
    out.push({ n, atSec: acc, waitSec: wait, atText: shortSpan(acc) });
  }
  return out;
}

/** 「5 秒」「2 分钟」「1 小时 10 分」 */
export function shortSpan(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 1) return '立即';
  if (s < 60) return `${s} 秒`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} 分 ${r} 秒` : `${m} 分钟`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function scheduleText(p: RetryPolicy): string {
  const plan = planOf(p);
  if (!plan.length) return '不重试';
  return plan.map((x) => shortSpan(x.waitSec)).join(' → ');
}

export function windowText(p: RetryPolicy): string {
  const plan = planOf(p);
  if (!plan.length) return '—';
  return shortSpan(plan[plan.length - 1].atSec);
}

/** 策略能不能覆盖这次失败：类型匹配 + 任务类型匹配 */
export function matchPolicy(policies: RetryPolicy[], cls: FailClass, kind?: TaskKind | null): RetryPolicy | null {
  const hit = policies
    .filter((p) => p.enabled && p.classes.includes(cls))
    .filter((p) => !p.kinds.length || (kind && p.kinds.includes(kind)))
    .sort((a, b) => (a.kinds.length ? -1 : 0) - (b.kinds.length ? -1 : 0) || a.id - b.id);
  return hit[0] || null;
}

/** 用一句话解释「这条失败会怎么走」 */
export function explain(cls: FailClass, policy: RetryPolicy | null, kind?: TaskKind | null): string {
  if (!policy) {
    return `没有策略覆盖「${FAIL_META[cls].label}」，这条失败不会自动重试，只能等人看到。`;
  }
  const plan = planOf(policy);
  if (!plan.length) {
    return `「${policy.name}」把它排除在重试之外，会直接${EXHAUST_META[policy.onExhaust].label}。`;
  }
  if (cls === 'auth' || cls === 'config') {
    return `注意：「${policy.name}」会重试 ${plan.length} 次，但这类失败重试不会成功——这是策略配错了。`;
  }
  const last = plan[plan.length - 1];
  return `按「${policy.name}」重试 ${plan.length} 次：${plan
    .map((x) => `第 ${x.n} 次等 ${shortSpan(x.waitSec)}`)
    .join('、')}，最晚 ${last.atText} 后放弃，然后${EXHAUST_META[policy.onExhaust].label}。`;
}

/* ---------------- 校验 ---------------- */

export interface PolicyIssue {
  level: 'error' | 'warn';
  text: string;
}

export function validatePolicy(draft: RetryPolicy, all: RetryPolicy[]): PolicyIssue[] {
  const out: PolicyIssue[] = [];
  if (!draft.name.trim()) out.push({ level: 'error', text: '策略要有名字，通知里会带上它。' });
  if (!draft.classes.length) out.push({ level: 'error', text: '至少选一类失败，否则这条策略永远不会命中。' });
  if (draft.classes.includes('auth') && draft.maxAttempts > 0 && draft.classes.length === 1) {
    out.push({
      level: 'warn',
      text: '只覆盖「认证或权限」却又开了重试——这类失败重试不会成功，建议改成 0 次并直接通知。',
    });
  }
  if (draft.maxAttempts > 0 && backoffSec(draft, 1) < 5 && draft.mode !== 'exp') {
    out.push({ level: 'warn', text: '第一次重试间隔不到 5 秒，多半会在同一个故障点再撞一次。' });
  }
  if (draft.mode === 'exp' && draft.factor < 1.5) {
    out.push({ level: 'warn', text: '指数退避的倍数小于 1.5，实际效果接近固定间隔。' });
  }
  if (draft.jitter > 50) out.push({ level: 'error', text: '抖动最多 50%，再大就变成随机等待了。' });
  if (draft.maxAttempts > 5) out.push({ level: 'warn', text: '超过 5 次的重试，救回率通常不再上升，只是延长了失败时间。' });
  const scope = (k: string[]) => [...k].sort().join();
  const overlap = all.find(
    (p) => p.id !== draft.id && p.enabled && p.classes.some((c) => draft.classes.includes(c)) && scope(p.kinds) === scope(draft.kinds),
  );
  if (overlap) {
    out.push({
      level: 'warn',
      text: `「${overlap.name}」覆盖了同一批失败类型和范围，后保存的会盖掉前一条。`,
    });
  }
  return out;
}

/* ---------------- 数据形状 ---------------- */

export interface RetryJob {
  id: number;
  jobId: number;
  taskKey: string;
  taskTitle: string;
  target: string;
  attempt: number;
  maxAttempts: number;
  /** 距离下一次重试还有多少秒 */
  nextInSec: number;
  cls: FailClass;
  error: string;
  policyId: number;
  policyName: string;
  /** 策略对这次的判定是否成立 */
  misrouted?: boolean;
  firstFailedAt: string;
}

export interface ClassStat {
  cls: FailClass;
  failed: number;
  retried: number;
  saved: number;
  /** 重试之后状态更糟的次数（限流被封、认证被锁） */
  worse: number;
  /** 平均第几次救回 */
  avgAttempt: number;
}

export interface RetryCase {
  at: string;
  task: string;
  cls: FailClass;
  note: string;
}

export interface RetryOverview {
  policies: RetryPolicy[];
  queue: RetryJob[];
  stats: ClassStat[];
  cases: RetryCase[];
  days: number;
  scannedAt: string;
}

export function totalsOf(stats: ClassStat[]) {
  return stats.reduce(
    (a, s) => ({
      failed: a.failed + s.failed,
      retried: a.retried + s.retried,
      saved: a.saved + s.saved,
      worse: a.worse + s.worse,
    }),
    { failed: 0, retried: 0, saved: 0, worse: 0 },
  );
}

/** 只有这三类「重试有意义」；auth / config 不该出现在重试队列里 */
export function retryable(cls: FailClass): boolean {
  return cls === 'transient' || cls === 'rate-limit' || cls === 'not-ready' || cls === 'unreachable' || cls === 'unknown';
}

export function clsOf(name: string): FailClass {
  return (Object.keys(FAIL_META) as FailClass[]).find((k) => k === name) || 'unknown';
}
