// 凭据接进告警中心：三类事共用一条硬事实——它们不会自己好。
// 告警中心的常规假设是「下游恢复后自动关单」，对凭据不成立：
// 只能有人去换钥匙，等多久都不会变绿。所以这里单独定义一套处置口径。

import type { CredKey } from './credentials';
import { dayDiff, dueDayOf, impactTotal, stateOf } from './credentials';

export type CredAlertKind = 'failed' | 'perm' | 'leaked' | 'overdue';

/** 正在应急处置的钥匙：key → 开始多少分钟前、处置到哪一步 */
export type CredLeaks = Record<string, { startMinAgo: number; step?: string }>;

/**
 * 只报超期 30 天以上的。
 * 18 把钥匙里 5 把超期，全部报出来就变成「运营债清单」——它会稳定地躺在列表里，
 * 然后所有人学会无视它。30 天是「这个季度必须换掉」的界线。
 */
export const OVERDUE_ALERT_DAYS = 30;

export interface CredPolicy {
  label: string;
  sev: 'critical' | 'major' | 'minor';
  /** 最长可静默分钟；0 表示不允许静默 */
  maxSilence: number;
  /** 靠「等」能不能恢复 */
  selfHeal: boolean;
  action: string;
  hint: string;
}

export const CRED_POLICY: Record<CredAlertKind, CredPolicy> = {
  failed: {
    label: '凭据已失效',
    sev: 'critical',
    maxSilence: 240,
    selfHeal: false,
    action: '去轮换这把钥匙',
    hint: '解析、回源、续签都在等这把钥匙。自动复核只会一直返回失败——它等的是「下游恢复」，而这里要换的是钥匙本身。',
  },
  perm: {
    label: '权限不足',
    sev: 'major',
    maxSilence: 1440,
    selfHeal: false,
    action: '去补权限',
    hint: '能连上服务商，说明钥匙本身没问题。403 换一把钥匙也一样——要补的是这个子账号的授权策略。',
  },
  leaked: {
    label: '泄露处置中',
    sev: 'critical',
    maxSilence: 0,
    selfHeal: false,
    action: '继续应急吊销',
    hint: '泄露处置中不允许静默。静默是给噪声用的，而这恰恰是唯一一件不该被静音的事。',
  },
  overdue: {
    label: '超期未换',
    sev: 'minor',
    maxSilence: 1440,
    selfHeal: false,
    action: '排进轮换日程',
    hint: '它现在还能用，所以没有报错；报出来是因为它不该再用了。',
  },
};

/** 底栏按钮用短版：手机上一行放不下「去轮换这把钥匙」 */
export function shortActionOf(kind: CredAlertKind): string {
  return { failed: '去轮换', perm: '去补权限', leaked: '去处置', overdue: '去排期' }[kind];
}

export function canSilenceCred(kind: CredAlertKind, minutes: number): boolean {
  const p = CRED_POLICY[kind];
  return p.maxSilence > 0 && minutes <= p.maxSilence;
}

export function silenceCapText(kind: CredAlertKind): string {
  const p = CRED_POLICY[kind];
  if (!p.maxSilence) return '这类告警不允许静默';
  if (p.maxSilence >= 1440) return '最长静默到今天结束';
  return `最长静默 ${Math.round(p.maxSilence / 60)} 小时（一个班次）`;
}

/** 稳定 id：同一把钥匙每次生成的编号一致，刷新不会变成另一条告警 */
export function alertIdOf(key: string): number {
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 900;
  return 8100 + h;
}

const PART_LABEL: [keyof CredKey['impact'], string][] = [
  ['domains', '个域名'],
  ['sites', '个站点'],
  ['certs', '张证书'],
];

/** 「2 个域名 / 1 个站点」——只写非零项，全零时说清「没有资源在用」 */
export function partsOf(k: CredKey): string {
  const seg = PART_LABEL.filter(([f]) => k.impact[f] > 0).map(([f, unit]) => `${k.impact[f]} ${unit}`);
  return seg.length ? seg.join(' / ') : '没有资源在用';
}

export interface CredDraft {
  key: string;
  kind: CredAlertKind;
  sev: 'critical' | 'major' | 'minor';
  title: string;
  summary: string;
  runbook: string;
  startMinAgo: number;
  auto: string[];
  events: { atMinAgo: number; kind: string; text: string }[];
  repeat7d: number;
}

/** 一把钥匙 → 一条告警（或没有）。判定顺序：处置中 > 已失效 > 超期过久 */
export function draftOf(k: CredKey, today: string, leaks: CredLeaks): CredDraft | null {
  if (k.disabled) return null;

  const leak = leaks[k.key];
  if (leak) {
    return {
      key: k.key,
      kind: 'leaked',
      sev: 'critical',
      title: `${k.name} 的密钥被判定泄露`,
      summary: `处置中：旧钥已禁用，新钥待验证。${partsOf(k)} 会在这段时间内短暂中断——断开多久取决于签发与广播，不取决于操作速度。`,
      runbook: 'cred-leak-response',
      startMinAgo: leak.startMinAgo,
      auto: [
        '旧凭据已调厂商接口禁用，旧钥的调用会立刻 401',
        leak.step ? `当前步骤：${leak.step}` : '已进入五步流程，等人工推进',
        '执行期间不允许静默，也不允许关单',
      ],
      events: [
        { atMinAgo: leak.startMinAgo, kind: 'trigger', text: '检测到异常调用 / 泄露信号，进入应急吊销' },
        { atMinAgo: Math.max(1, leak.startMinAgo - 6), kind: 'action', text: '旧凭据已禁用，开始签发新钥' },
        { atMinAgo: Math.max(1, leak.startMinAgo - 5), kind: 'notify', text: '已通知负责人与值班群，抄送依赖方' },
      ],
      repeat7d: 1,
    };
  }

  if (k.failing) {
    // 403 和 401 是两件事：前者是权限被收回，后者才是钥匙失效。
    // 告警如果都叫「凭据异常」，运维会去换钥匙，而换钥匙解决不了 403。
    const perm = k.errorType === 'perm';
    return {
      key: k.key,
      kind: perm ? 'perm' : 'failed',
      sev: perm ? 'major' : 'critical',
      title: perm ? `${k.name} 缺少必要权限` : `${k.name} 的凭据已失效`,
      summary: perm
        ? `能连上服务商，但 ${partsOf(k)} 用到的只读接口被拒（403）。换钥匙没用，要补的是子账号的授权策略。`
        : `${partsOf(k)} 正在用这把钥匙，下一次同步就会失败。签名不匹配通常是控制台轮换过密钥，或者权限被收回。`,
      runbook: perm ? 'cred-perm-grant' : 'cred-failed-rotate',
      startMinAgo: 12,
      auto: [
        '连续 4 次探测失败，最近一次在 12 分钟前',
        '已确认不是网络问题：同厂商的其它账户探测正常',
        perm ? '已列出被拒的具体接口，可直接贴给管理员' : '已按账户负责人路由通知，未升级到值班',
      ],
      events: [
        {
          atMinAgo: 12,
          kind: 'trigger',
          text: perm ? '探测失败：403 Forbidden（缺少只读权限）' : '探测失败：SignatureDoesNotMatch',
        },
        { atMinAgo: 11, kind: 'check', text: '排除网络：同厂商账户 3/3 探测正常' },
        { atMinAgo: 10, kind: 'notify', text: '已通知账户负责人（陈默）' },
      ],
      repeat7d: 1,
    };
  }

  const s = stateOf(k, today);
  if (s === 'overdue') {
    const due = dueDayOf(k);
    const over = due ? -dayDiff(today, due) : 0;
    if (over < OVERDUE_ALERT_DAYS) return null;
    return {
      key: k.key,
      kind: 'overdue',
      sev: 'minor',
      title: `${k.name} 的凭据超期 ${over} 天未换`,
      summary: `承诺 ${k.cycleDays} 天换一次，上次轮换是 ${k.rotatedAt || '从未'}。它现在还能用——所以没人发现，也不会自己失效。`,
      runbook: 'cred-rotate-plan',
      startMinAgo: 60 * 26,
      auto: [
        `超期超过 ${OVERDUE_ALERT_DAYS} 天，按运营债处理，不进值班升级链`,
        '已生成轮换建议日期，避开冻结窗口',
      ],
      events: [
        { atMinAgo: 60 * 26, kind: 'trigger', text: `超期达到 ${OVERDUE_ALERT_DAYS} 天阈值` },
        { atMinAgo: 60 * 25, kind: 'check', text: '确认凭据仍可用（这恰恰是它危险的地方）' },
      ],
      repeat7d: 1,
    };
  }

  return null;
}

/** 全部告警草案，按严重度与影响面排序 */
export function buildCredAlerts(keys: CredKey[], today: string, leaks: CredLeaks): CredDraft[] {
  const rank: Record<string, number> = { leaked: 4, failed: 3, perm: 2, overdue: 1 };
  return keys
    .map((k) => draftOf(k, today, leaks))
    .filter((x): x is CredDraft => Boolean(x))
    .sort((a, b) => rank[b.kind] - rank[a.kind] || b.startMinAgo - a.startMinAgo);
}

/** 凭据页问：「这把钥匙在告警中心有跟踪吗」 */
export function alertsOfKey<T extends { target: { kind: string; id: number | string }; state: string }>(
  list: T[],
  key: string,
): T[] {
  return list.filter((a) => a.target.kind === 'account' && a.target.id === key && a.state !== 'resolved');
}
