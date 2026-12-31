// 告警中心的只读合成：派生结果 + 人对它做过的动作。
//
// 这里有一个容易忽略的问题：告警是现算的，人关掉它之后源头可能还在（比如证书还没续），
// 所以「已恢复」列表必须能同时容纳两种：源头已消失的（派生里没有），和源头还在但人判定不必管的
// （派生里有、状态是 resolved）。只做前者会让「我刚关掉的那条去哪了」变成常见疑问。

import { deriveAlerts, type DerivedAlert } from './derive.js';
import { loadStates, cleanOldStates, type AlertStateRow } from './store.js';
import { CRED_POLICY } from '../credentials/alerts.js';

function ts(v: any): number {
  if (!v) return 0;
  const t = new Date(String(v).replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

function minAgo(v: any): number {
  const t = ts(v);
  return t ? Math.max(0, Math.round((Date.now() - t) / 60000)) : 0;
}

/** 静默上限：凭据类按口径（泄露处置不允许静默），其余一天 */
export function silenceCapOf(a: { credKind?: string } | null): number {
  if (!a?.credKind) return 1440;
  const p = (CRED_POLICY as any)[a.credKind];
  return p ? Number(p.maxSilence || 0) : 1440;
}

export interface AlertOverview {
  alerts: any[];
  rules: any[];
  silences: any[];
  me: { name: string; role: string };
  /** 口径表：前端不该自己写死静默上限 */
  caps: Record<string, number>;
}

// 清理 7 天前已关闭的告警状态：属于维护动作，不该每个读取请求都做一次写操作
let lastCleanAt = 0;
const CLEAN_INTERVAL_MS = 5 * 60_000;

export async function buildAlertOverview(user: any): Promise<AlertOverview> {
  const [fresh, allStates] = await Promise.all([deriveAlerts(user), loadStates()]);
  if (Date.now() - lastCleanAt > CLEAN_INTERVAL_MS) {
    lastCleanAt = Date.now();
    await cleanOldStates().catch(() => 0);
  }
  const admin = Number(user?.level || 0) >= 2;
  const visibleIds = new Set(fresh.map((a) => Number(a.id)));
  // 状态行是全局表：非管理员只保留自己能派生的告警，避免通过历史状态/静默
  // 看到别人的目标名、处理人和备注。
  const states = admin ? allStates : allStates.filter((s) => visibleIds.has(Number(s.alert_id)));

  const byId = new Map<number, AlertStateRow>();
  for (const s of states) byId.set(Number(s.alert_id), s);

  const now = Date.now();
  const alerts: any[] = [];

  for (const a of fresh) {
    const st = byId.get(Number(a.id));
    const row: any = { ...a };
    if (st) {
      const ackAt = ts(st.ack_at);
      const until = ts(st.silence_until);
      if (st.state === 'resolved' || st.state === 'false') {
        // 源头还在，但人已经判定结束：如实显示为已关闭，不进「正在响」队列
        row.state = st.state;
        row.resolvedMinAgo = minAgo(st.updatetime);
        row.ackBy = st.ack_by || null;
        row.closeNote = st.state === 'resolved' ? String(st.note || '') : undefined;
        row.falseReason = st.state === 'false' ? String(st.reason || st.note || '') : undefined;
      } else if (until > now) {
        row.state = 'silenced';
        row.silenceMin = Number(st.silence_min || 0);
        row.silencedAt = until - Number(st.silence_min || 0) * 60_000;
        row.ackBy = st.ack_by || null;
        row.ackMinAgo = ackAt ? minAgo(st.ack_at) : null;
      } else if (ackAt) {
        row.state = 'acked';
        row.ackBy = st.ack_by || null;
        row.ackMinAgo = minAgo(st.ack_at);
      }
    }
    alerts.push(row);
  }

  // 源头已经消失、但人关过/误报过的：补进列表，否则「已恢复」永远是空的
  const alive = new Set(fresh.map((a) => Number(a.id)));
  for (const st of states) {
    if (alive.has(Number(st.alert_id))) continue;
    if (st.state !== 'resolved' && st.state !== 'false') continue;
    const closedAgo = minAgo(st.updatetime);
    if (closedAgo > 7 * 1440) continue;
    alerts.push({
      id: Number(st.alert_id),
      fp: String(st.fp || ''),
      sev: String(st.sev || 'minor'),
      title: String(st.title || '（来源已恢复）'),
      summary: '源头已经恢复正常，这条告警不再出现在「正在响」里。',
      target: { kind: String(st.target_kind || 'task'), id: st.target_name, name: String(st.target_name || '') },
      startMinAgo: closedAgo + 30,
      ackMinAgo: st.ack_at ? minAgo(st.ack_at) : null,
      resolvedMinAgo: closedAgo,
      ackBy: st.ack_by || null,
      state: st.state,
      runbook: '',
      auto: ['源头已恢复正常'],
      events: [{ atMinAgo: closedAgo, kind: 'resolve', text: '源头恢复，告警自动结束' }],
      repeat7d: 1,
      closeNote: st.state === 'resolved' ? String(st.note || '') : undefined,
      falseReason: st.state === 'false' ? String(st.reason || st.note || '') : undefined,
      src: 'closed',
    });
  }

  alerts.sort((x, y) => {
    const rank: Record<string, number> = { critical: 4, major: 3, minor: 2, info: 1 };
    const openX = x.state === 'resolved' || x.state === 'false' ? 0 : 1;
    const openY = y.state === 'resolved' || y.state === 'false' ? 0 : 1;
    if (openX !== openY) return openY - openX;
    return (rank[y.sev] || 0) - (rank[x.sev] || 0) || y.startMinAgo - x.startMinAgo;
  });

  const dayAgo = Date.now() - 86400_000;
  const hits = (pred: (s: AlertStateRow) => boolean) => states.filter((s) => ts(s.updatetime) > dayAgo && pred(s)).length;

  const rules = [
    {
      id: 1,
      name: '同因合并',
      when: '同一对象、同一根因 10 分钟内重复触发',
      action: 'merge' as const,
      minutes: 10,
      hits24h: hits((s) => Boolean(s.fp)),
      enabled: true,
      note: '合并的是「同一条原因」，不是「同一个对象」——同一台机器上的两种故障不该被压成一条',
    },
    {
      id: 2,
      name: '计划内变更抑制',
      when: '目标在变更窗口内，且告警来自探测',
      action: 'silence' as const,
      minutes: 30,
      hits24h: hits((s) => Number(s.silence_min || 0) > 0),
      enabled: true,
      note: '静默只挡通知，不挡记录；静默期内仍然可以在列表里看到它',
    },
    {
      id: 3,
      name: '凭据类不进值班升级',
      when: '告警对象是账户凭据',
      action: 'log' as const,
      hits24h: 0,
      enabled: true,
      note: '凭据失效没有「几分钟内要有人接」这回事，它等的是排期，所以不参与认领超时统计',
    },
    {
      id: 4,
      name: '自愈自动关闭',
      when: '源头恢复正常且已持续 5 分钟',
      action: 'close' as const,
      minutes: 5,
      hits24h: hits((s) => s.state === 'resolved'),
      enabled: true,
      note: '自动关闭会留下恢复记录，谁在什么时候看到的都查得到',
    },
  ];

  const silences = states
    .filter((s) => ts(s.silence_until) > now)
    .map((s) => ({
      id: Number(s.alert_id),
      target: String(s.target_name || s.title || ''),
      by: String(s.ack_by || '系统'),
      reason: String(s.reason || ''),
      remainMin: Math.max(0, Math.round((ts(s.silence_until) - now) / 60000)),
      scope: '单条',
      startedAt: ts(s.silence_until) - Number(s.silence_min || 0) * 60_000,
    }))
    .sort((a, b) => a.remainMin - b.remainMin);

  const level = Number(user?.level || 0);
  const caps: Record<string, number> = { default: 1440 };
  for (const [k, v] of Object.entries(CRED_POLICY)) caps[k] = Number((v as any).maxSilence || 0);

  return {
    alerts,
    rules,
    silences,
    me: { name: String(user?.username || ''), role: level >= 2 ? '管理员' : '运维' },
    caps,
  };
}

export type { DerivedAlert };
