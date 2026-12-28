import { query, table } from '../db.js';

function notifyRow(module: string, event: string, ok: boolean, message: string, detail: any): any[] {
  return [
    String(module || '').slice(0, 32),
    String(event || '').slice(0, 64),
    ok ? 1 : 0,
    String(message || '').slice(0, 500),
    detail == null ? null : JSON.stringify(detail).slice(0, 8000),
  ];
}

export function logNotify(
  module: string,
  event: string,
  ok: boolean,
  message: string,
  detail?: any,
): void {
  query(
    `INSERT INTO ${table('notification_log')} (module, event, status, message, detail, created_at)
     VALUES (?, ?, ?, ?, ?, NOW())`,
    notifyRow(module, event, ok, message, detail),
  ).catch(() => undefined);
}

/** 多渠道路由的投递结果合并成一条 INSERT，避免一次通知每个渠道各写一次库 */
export function logNotifyChannels(
  module: string,
  event: string,
  entries: Array<{ channel: string; ok: boolean; message: string; detail?: any }>,
): void {
  if (!entries.length) return;
  const placeholders = entries.map(() => '(?, ?, ?, ?, ?, NOW())').join(', ');
  const params = entries.flatMap((entry) => {
    const payload = { channel: entry.channel, ok: entry.ok ? 1 : 0, ...(entry.detail && typeof entry.detail === 'object' ? entry.detail : {}) };
    return notifyRow(module, event, entry.ok, entry.message, payload);
  });
  query(
    `INSERT INTO ${table('notification_log')} (module, event, status, message, detail, created_at)
     VALUES ${placeholders}`,
    params,
  ).catch(() => undefined);
}

/** 按渠道记录投递结果：通知页的渠道统计、发送记录与重发都基于这一条一条的结果行 */
export function logNotifyChannel(
  module: string,
  event: string,
  channel: string,
  ok: boolean,
  message: string,
  detail?: any,
): void {
  logNotifyChannels(module, event, [{ channel, ok, message, detail }]);
}
