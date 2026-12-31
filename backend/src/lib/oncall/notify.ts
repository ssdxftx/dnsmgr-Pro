// 新告警按值班表通知一线，并写入 notification_log：
//   · 已通知过的告警（oncall_alert_notify 有行）不重复发；
//   · 当前没有一线排班时不写记录，等排班后下一轮再通知；
//   · 值班台静默（oncall_silence 未到期、范围匹配或「全部告警」）期间不通知也不记已通知，静默到期后下一轮会补上。

import { query, queryOne, table } from '../../db.js';
import { deriveAlerts } from '../alerts/derive.js';
import { logNotifyChannel } from '../notifyLog.js';
import { dateStr, parseSqlTime, shiftDateOf, sqlTime } from '../sqlTime.js';

const SYSTEM_USER = { uid: 0, username: '__system__', level: 2, is_super: 1 };

const KIND_LABEL: Record<string, string> = { cert: '证书', domain: '解析', site: '站点', task: '任务', account: '账户' };

function silenceMatches(target: string, alert: any): boolean {
  const t = String(target || '').trim();
  if (!t || t === '全部告警' || t === '*') return true;
  const name = String(alert?.target?.name || '');
  const title = String(alert?.title || '');
  const kind = String(alert?.target?.kind || '');
  // 「解析记录」是「解析」的别称（后端静默白名单与前端下拉都接受），统一按同一类别匹配。
  const alias = t === '解析记录' ? '解析' : t;
  // 只允许按类别标签或完整对象名/标题匹配；子串匹配会让一个很短的静默目标吞掉大量无关告警。
  if (kind && (t === kind || t === KIND_LABEL[kind] || alias === kind || alias === KIND_LABEL[kind])) return true;
  return (!!name && t === name) || (!!title && t === title);
}

export async function scanOncallAlerts(now = new Date()): Promise<{ fresh: number; notified: number; silenced: number }> {
  const alerts = await deriveAlerts(SYSTEM_USER as any);
  if (!alerts.length) return { fresh: 0, notified: 0, silenced: 0 };
  const states: any[] = await query(`SELECT alert_id, state FROM ${table('alert_state')}`);
  const closed = new Set(states.filter((s) => s.state === 'resolved' || s.state === 'false').map((s) => Number(s.alert_id)));
  const sentRows: any[] = await query(`SELECT alert_id FROM ${table('oncall_alert_notify')}`);
  const sent = new Set(sentRows.map((r) => Number(r.alert_id)));
  // 一次把当前所有新告警都通知到：漏在后面等下一轮，故障就晚 30 秒才有人知道
  const fresh = alerts.filter((a) => !closed.has(Number(a.id)) && !sent.has(Number(a.id)));
  if (!fresh.length) return { fresh: 0, notified: 0, silenced: 0 };

  const shiftDate = dateStr(shiftDateOf(now, 9));
  const primary: any = await queryOne(
    `SELECT uid, username FROM ${table('oncall_shift')} WHERE shift_date = ? AND role = 'primary'`,
    [shiftDate],
  );
  if (!primary || !Number(primary.uid)) return { fresh: fresh.length, notified: 0, silenced: 0 };

  const silences: any[] = await query(`SELECT target, until_at FROM ${table('oncall_silence')}`);
  const active = silences.filter((s) => parseSqlTime(s.until_at) > now.getTime());

  let notified = 0;
  let silenced = 0;
  const nowStr = sqlTime(now);
  for (const a of fresh) {
    if (active.some((s) => silenceMatches(String(s.target || ''), a))) {
      silenced += 1;
      continue;
    }
    const msg = `已通知一线值班人 ${primary.username}：${a.title}`;
    await query(
      `INSERT INTO ${table('oncall_alert_notify')} (alert_id, fp, title, uid, username, status, message, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      [Number(a.id), String(a.fp || ''), String(a.title || '').slice(0, 255), Number(primary.uid), String(primary.username), msg.slice(0, 500), nowStr],
    ).catch(() => undefined);
    logNotifyChannel('oncall', 'oncall.alert', 'inapp', true, msg, {
      alert_id: Number(a.id),
      sev: a.sev,
      kind: KIND_LABEL[a.target?.kind || ''] || a.target?.kind || '',
      uid: Number(primary.uid),
      username: String(primary.username),
    });
    notified += 1;
  }
  return { fresh: fresh.length, notified, silenced };
}

let timer: NodeJS.Timeout | null = null;

export function startOncallScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    scanOncallAlerts().catch(() => undefined);
  }, 30_000);
  timer.unref?.();
}
