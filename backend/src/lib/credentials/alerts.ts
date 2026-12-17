// 凭据类告警：由凭据数据派生，不落库。
// 三种来源、四类口径，共同点是「不会自己好」——所以它们不走认领时限，也不该被静默。

import { dayDiff, dueDayOf, stateOf, type CredKeyInput } from './state.js';

export type CredAlertKind = 'failed' | 'perm' | 'leaked' | 'overdue';

export const OVERDUE_ALERT_DAYS = 30;

export interface CredPolicy {
  label: string;
  sev: 'critical' | 'major' | 'minor';
  /** 最长可静默分钟；0 表示不允许静默 */
  maxSilence: number;
  action: string;
  hint: string;
}

export const CRED_POLICY: Record<CredAlertKind, CredPolicy> = {
  failed: {
    label: '凭据已失效',
    sev: 'critical',
    maxSilence: 240,
    action: '去轮换这把钥匙',
    hint: '解析、回源、续签都在等这把钥匙。自动复核只会一直返回失败——它等的是「下游恢复」，而这里要换的是钥匙本身。',
  },
  perm: {
    label: '权限不足',
    sev: 'major',
    maxSilence: 1440,
    action: '去补权限',
    hint: '能连上服务商，说明钥匙本身没问题。403 换一把钥匙也一样——要补的是这个子账号的授权策略。',
  },
  leaked: {
    label: '泄露处置中',
    sev: 'critical',
    maxSilence: 0,
    action: '继续应急吊销',
    hint: '泄露处置中不允许静默。静默是给噪声用的，而这恰恰是唯一一件不该被静音的事。',
  },
  overdue: {
    label: '超期未换',
    sev: 'minor',
    maxSilence: 1440,
    action: '排进轮换日程',
    hint: '它现在还能用，所以没有报错；报出来是因为它不该再用了。',
  },
};

/** 稳定编号：同一把钥匙每次生成的编号一致，刷新不会变成另一条告警 */
export function alertIdOf(key: string): number {
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 900;
  return 8100 + h;
}

export function partsOf(k: CredKeyInput): string {
  const seg: string[] = [];
  if (k.impact.domains) seg.push(`${k.impact.domains} 个域名`);
  if (k.impact.sites) seg.push(`${k.impact.sites} 个站点`);
  if (k.impact.certs) seg.push(`${k.impact.certs} 张证书`);
  return seg.length ? seg.join(' / ') : '没有资源在用';
}

export interface CredLeak {
  startMinAgo: number;
  step?: string;
}

export function buildCredAlerts(keys: CredKeyInput[], today: string, leaks: Record<string, CredLeak> = {}): any[] {
  const out: any[] = [];
  const push = (k: CredKeyInput, o: any) =>
    out.push({
      id: alertIdOf(k.key),
      fp: `${o.credKind}:${k.key}`,
      target: { kind: 'account', id: k.key, name: k.name },
      ackMinAgo: null,
      resolvedMinAgo: null,
      ackBy: null,
      state: 'firing',
      repeat7d: 1,
      ...o,
    });

  for (const k of keys) {
    if (k.disabled) continue;
    const leak = leaks[k.key];
    if (leak) {
      push(k, {
        credKind: 'leaked',
        sev: 'critical',
        title: `${k.name} 的密钥被判定泄露`,
        summary: `处置中：旧钥已禁用，新钥待验证。${partsOf(k)} 会在这段时间内短暂中断——断开多久取决于签发与广播，不取决于操作速度。`,
        runbook: 'cred-leak-response',
        startMinAgo: leak.startMinAgo,
        auto: ['旧凭据已调厂商接口禁用', leak.step ? `当前步骤：${leak.step}` : '已进入五步流程，等人工推进'],
        events: [{ atMinAgo: leak.startMinAgo, kind: 'trigger', text: '检测到异常调用，进入应急吊销' }],
      });
      continue;
    }

    if (k.failing) {
      const perm = k.errorType === 'perm';
      push(k, {
        credKind: perm ? 'perm' : 'failed',
        sev: perm ? 'major' : 'critical',
        title: perm ? `${k.name} 缺少必要权限` : `${k.name} 的凭据已失效`,
        summary: perm
          ? `能连上服务商，但 ${partsOf(k)} 用到的只读接口被拒（403）。换钥匙没用，要补的是子账号的授权策略。`
          : `${partsOf(k)} 正在用这把钥匙，下一次同步就会失败。`,
        runbook: perm ? 'cred-perm-grant' : 'cred-failed-rotate',
        startMinAgo: 12,
        auto: ['最近一次探测失败', perm ? '已列出被拒的具体接口' : '已按账户负责人路由通知'],
        events: [
          { atMinAgo: 12, kind: 'trigger', text: perm ? '探测失败：403 Forbidden' : '探测失败：密钥不存在或签名不通过' },
        ],
      });
      continue;
    }

    if (stateOf(k, today) !== 'overdue') continue;
    const due = dueDayOf(k);
    const over = due ? -dayDiff(today, due) : 0;
    if (over < OVERDUE_ALERT_DAYS) continue;
    push(k, {
      credKind: 'overdue',
      sev: 'minor',
      title: `${k.name} 的凭据超期 ${over} 天未换`,
      summary: `承诺 ${k.cycleDays} 天换一次，上次轮换是 ${k.rotatedAt || '从未'}。它现在还能用——所以没人发现，也不会自己失效。`,
      runbook: 'cred-rotate-plan',
      startMinAgo: 60 * 26,
      auto: [`超期超过 ${OVERDUE_ALERT_DAYS} 天，按运营债处理，不进值班升级链`],
      events: [{ atMinAgo: 60 * 26, kind: 'trigger', text: '超期达到 30 天阈值' }],
    });
  }

  const rank: Record<string, number> = { leaked: 4, failed: 3, perm: 2, overdue: 1 };
  return out.sort((a, b) => rank[b.credKind] - rank[a.credKind] || b.startMinAgo - a.startMinAgo);
}
