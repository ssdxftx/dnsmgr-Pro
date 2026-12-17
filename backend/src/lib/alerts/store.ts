// 人对告警做过什么：认领、静默、关闭、误报。
// 只写这张表，不写告警本身——告警是现算的，写副本只会与源头走偏。

import { query, table } from '../../db.js';

export type ActionState = 'acked' | 'resolved' | 'false';

export interface AlertStateRow {
  alert_id: number;
  fp: string;
  state: string;
  ack_by: string | null;
  ack_at: any;
  silence_until: any;
  silence_min: number;
  reason: string | null;
  note: string | null;
  title: string;
  sev: string;
  target_kind: string;
  target_name: string;
  by_uid: number;
  updatetime: any;
}

export async function loadStates(): Promise<AlertStateRow[]> {
  return (await query<AlertStateRow>(`SELECT * FROM ${table('alert_state')}`)) as AlertStateRow[];
}

export async function getState(id: number): Promise<AlertStateRow | null> {
  const rows = await query<AlertStateRow>(`SELECT * FROM ${table('alert_state')} WHERE alert_id = ?`, [id]);
  return rows[0] || null;
}

/**
 * 写一条状态。用「先查再写」而不是 ON DUPLICATE KEY：SQLite 与 MySQL 的
 * upsert 写法不同，而这里每次只写一行，两次查询的代价可以忽略。
 */
export async function saveState(row: {
  id: number;
  fp: string;
  state: string;
  title: string;
  sev: string;
  targetKind: string;
  targetName: string;
  byUid: number;
  ackBy?: string | null;
  ackAt?: string | null;
  silenceUntil?: string | null;
  silenceMin?: number;
  reason?: string | null;
  note?: string | null;
}): Promise<void> {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const exist = await getState(row.id);
  if (!exist) {
    await query(
      `INSERT INTO ${table('alert_state')}
        (alert_id, fp, state, ack_by, ack_at, silence_until, silence_min, reason, note, title, sev, target_kind, target_name, by_uid, updatetime)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id,
        row.fp,
        row.state,
        row.ackBy ?? null,
        row.ackAt ?? null,
        row.silenceUntil ?? null,
        Number(row.silenceMin || 0),
        row.reason ?? null,
        row.note ?? null,
        row.title,
        row.sev,
        row.targetKind,
        row.targetName,
        row.byUid,
        now,
      ],
    );
    return;
  }
  await query(
    `UPDATE ${table('alert_state')}
        SET state = ?, ack_by = ?, ack_at = ?, silence_until = ?, silence_min = ?,
            reason = ?, note = ?, title = ?, sev = ?, target_kind = ?, target_name = ?,
            by_uid = ?, updatetime = ?
      WHERE alert_id = ?`,
    [
      row.state,
      row.ackBy ?? exist.ack_by ?? null,
      row.ackAt ?? exist.ack_at ?? null,
      row.silenceUntil ?? exist.silence_until ?? null,
      row.silenceMin ?? exist.silence_min ?? 0,
      row.reason ?? null,
      row.note ?? exist.note ?? null,
      row.title,
      row.sev,
      row.targetKind,
      row.targetName,
      row.byUid,
      now,
      row.id,
    ],
  );
}

/** 静默时间：min 分钟后。给的是本地时间字符串，与库里其它 datetime 一致 */
export function silenceUntil(minutes: number): string {
  const d = new Date(Date.now() + Math.max(1, minutes) * 60_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function nowStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 「已恢复」只留 7 天：留着三个月前的关闭记录，等于把恢复列表变成垃圾场 */
export async function cleanOldStates(): Promise<number> {
  const cut = new Date(Date.now() - 7 * 86400_000);
  const p = (n: number) => String(n).padStart(2, '0');
  const s = `${cut.getFullYear()}-${p(cut.getMonth() + 1)}-${p(cut.getDate())} ${p(cut.getHours())}:${p(cut.getMinutes())}:${p(cut.getSeconds())}`;
  const r: any = await query(
    `DELETE FROM ${table('alert_state')} WHERE state IN ('resolved','false') AND updatetime < ?`,
    [s],
  );
  return Number(r?.affectedRows || r?.changes || 0);
}
