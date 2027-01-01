import { query, table } from '../db.js';

const DETAIL_MAX = 8000;

/** detail 列限 8000 字符：超长时保留 channel/ok 等关键字段并截断预览，保证写入的仍是合法 JSON */
function clipDetail(detail: any): string | null {
  if (detail == null) return null;
  let text: string;
  try {
    text = JSON.stringify(detail);
  } catch {
    return null;
  }
  if (text.length <= DETAIL_MAX) return text;
  const src = detail && typeof detail === 'object' && !Array.isArray(detail) ? detail : {};
  const keep: Record<string, any> = {};
  for (const key of ['channel', 'ok']) if (src[key] !== undefined) keep[key] = src[key];
  keep.truncated = true;
  const head = JSON.stringify({ ...keep, preview: '' });
  keep.preview = text.slice(0, Math.max(0, DETAIL_MAX - head.length));
  let out = JSON.stringify(keep);
  // 转义字符会拉长字符串，逐步收缩预览长度直到不超过上限
  while (out.length > DETAIL_MAX && keep.preview.length > 0) {
    keep.preview = keep.preview.slice(0, Math.max(0, keep.preview.length - (out.length - DETAIL_MAX)));
    out = JSON.stringify(keep);
  }
  if (out.length <= DETAIL_MAX) return out;
  return JSON.stringify({ channel: src.channel, ok: src.ok, truncated: true });
}

function notifyRow(module: string, event: string, ok: boolean, message: string, detail: any): any[] {
  return [
    String(module || '').slice(0, 32),
    String(event || '').slice(0, 64),
    ok ? 1 : 0,
    String(message || '').slice(0, 500),
    clipDetail(detail),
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
