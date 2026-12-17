import { query, queryOne, table } from '../db.js';
import { fmtDateTime } from './util.js';

export type NotifyLevel = 'error' | 'warn' | 'info';

export interface NotifyEventDef {
  key: string;
  module: 'monitor' | 'expire' | 'cert';
  label: string;
  level: NotifyLevel;
  hint: string;
}

/** 事件清单与真实发送点一一对应：没有发送点的「站点 5xx / 备份失败」不列，避免列表里出现永远不响的扳机 */
export const NOTIFY_EVENTS: NotifyEventDef[] = [
  { key: 'monitor.alert', module: 'monitor', level: 'error', label: '解析容灾告警', hint: '拨测失败并触发切换、暂停或仅通知' },
  { key: 'monitor.recover', module: 'monitor', level: 'info', label: '解析恢复正常', hint: '异常域名探测恢复' },
  { key: 'domain.expiring', module: 'expire', level: 'warn', label: '域名即将到期', hint: '按「到期提醒天数」扫描出的域名' },
  { key: 'cert.order.issued', module: 'cert', level: 'info', label: '证书签发成功', hint: 'ACME 签发完成并保存' },
  { key: 'cert.order.failed', module: 'cert', level: 'error', label: '证书签发失败', hint: '校验失败或签发接口报错' },
  { key: 'cert.deploy.success', module: 'cert', level: 'info', label: '证书部署成功', hint: '证书已写入目标面板/云产品' },
  { key: 'cert.deploy.failed', module: 'cert', level: 'error', label: '证书部署失败', hint: '连接、权限或写入失败' },
];

export const NOTIFY_EVENT_KEYS = new Set(NOTIFY_EVENTS.map((e) => e.key));

export interface NotifyChannelDef {
  key: string;
  label: string;
  kind: 'email' | 'im' | 'webhook';
  vendor: string;
  /** 三类通知（告警 / 到期 / 证书）各有一套开关，页面「启用渠道」同时写这三项 */
  switches: [string, string, string];
  /** 逻辑字段 → 系统参数 key */
  fields: Record<string, string>;
  secrets: string[];
}

export const NOTIFY_CHANNELS: NotifyChannelDef[] = [
  {
    key: 'email',
    label: '邮件',
    kind: 'email',
    vendor: 'SMTP / Sendcloud / 阿里云邮',
    switches: ['notice_mail', 'expire_notice_mail', 'cert_notice_mail'],
    fields: { host: 'mail_smtp', port: 'mail_port', user: 'mail_name', pass: 'mail_pwd', to: 'mail_recv', type: 'mail_type' },
    secrets: ['pass'],
  },
  {
    key: 'wechat',
    label: '微信推送',
    kind: 'im',
    vendor: 'WxPusher',
    switches: ['notice_wxtpl', 'expire_notice_wxtpl', 'cert_notice_wxtpl'],
    fields: { appToken: 'wechat_apptoken', appUid: 'wechat_appuid' },
    secrets: ['appToken'],
  },
  {
    key: 'telegram',
    label: 'Telegram',
    kind: 'im',
    vendor: 'Bot API',
    switches: ['notice_tgbot', 'expire_notice_tgbot', 'cert_notice_tgbot'],
    fields: { token: 'tgbot_token', chat: 'tgbot_chatid', proxy: 'tgbot_proxy', proxyUrl: 'tgbot_url' },
    secrets: ['token'],
  },
  {
    key: 'qqbot',
    label: 'QQ 机器人',
    kind: 'im',
    vendor: '官方 Bot',
    switches: ['notice_qqbot', 'expire_notice_qqbot', 'cert_notice_qqbot'],
    fields: { appId: 'qqbot_appid', appSecret: 'qqbot_appsecret', openId: 'qqbot_openid' },
    secrets: ['appSecret'],
  },
  {
    key: 'webhook',
    label: '群机器人 Webhook',
    kind: 'webhook',
    vendor: '钉钉 / 企业微信 / 飞书',
    switches: ['notice_webhook', 'expire_notice_webhook', 'cert_notice_webhook'],
    fields: { url: 'webhook_url', user: 'webhook_user' },
    secrets: [],
  },
  {
    key: 'custom',
    label: '自定义 Webhook',
    kind: 'webhook',
    vendor: 'HTTP',
    switches: ['notice_custom_webhook', 'expire_notice_custom_webhook', 'cert_notice_custom_webhook'],
    fields: {
      url: 'custom_webhook_url',
      method: 'custom_webhook_method',
      contentType: 'custom_webhook_content_type',
      headers: 'custom_webhook_headers',
      body: 'custom_webhook_body',
      format: 'custom_webhook_content_format',
    },
    secrets: [],
  },
];

export const NOTIFY_CHANNEL_KEYS = new Set(NOTIFY_CHANNELS.map((c) => c.key));

export interface NotifySilence {
  enabled: boolean;
  from: string;
  to: string;
  onlyError: boolean;
}

export async function readNotifySilence(): Promise<NotifySilence> {
  try {
    const row: any = await queryOne(`SELECT * FROM ${table('notify_silence')} WHERE id = 1`);
    if (!row) return { enabled: false, from: '23:00', to: '08:00', onlyError: true };
    return {
      enabled: Number(row.enabled) === 1,
      from: String(row.from_time || '23:00'),
      to: String(row.to_time || '08:00'),
      onlyError: Number(row.only_error) === 1,
    };
  } catch {
    return { enabled: false, from: '23:00', to: '08:00', onlyError: true };
  }
}

export async function writeNotifySilence(patch: Partial<NotifySilence>): Promise<NotifySilence> {
  const cur = await readNotifySilence();
  const next: NotifySilence = {
    enabled: patch.enabled === undefined ? cur.enabled : !!patch.enabled,
    from: patch.from === undefined ? cur.from : String(patch.from),
    to: patch.to === undefined ? cur.to : String(patch.to),
    onlyError: patch.onlyError === undefined ? cur.onlyError : !!patch.onlyError,
  };
  const okTime = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!okTime.test(next.from) || !okTime.test(next.to)) throw new Error('静默时间格式应为 HH:mm');
  await query(
    `INSERT INTO ${table('notify_silence')} (id, enabled, from_time, to_time, only_error, updated_at)
     VALUES (1, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), from_time = VALUES(from_time), to_time = VALUES(to_time),
       only_error = VALUES(only_error), updated_at = VALUES(updated_at)`,
    [next.enabled ? 1 : 0, next.from, next.to, next.onlyError ? 1 : 0, fmtDateTime(new Date())],
  );
  return next;
}

export function inQuietWindow(from: string, to: string, now = new Date()): boolean {
  const cur = now.getHours() * 60 + now.getMinutes();
  const [fh, fm] = from.split(':').map(Number);
  const [th, tm] = to.split(':').map(Number);
  const start = fh * 60 + fm;
  const end = th * 60 + tm;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  if (start === end) return false;
  if (start < end) return cur >= start && cur < end;
  // 跨天：23:00 → 08:00
  return cur >= start || cur < end;
}

/**
 * 某个事件此刻允许发往哪些渠道：
 *  1. 静默窗口内：只放 error 级穿透（onlyError=true），否则全部静默；
 *  2. 路由表显式关闭的事件-渠道组合跳过；没有记录默认允许（保持升级前行为）。
 */
export async function allowedNotifyChannels(eventKey: string, now = new Date()): Promise<Set<string>> {
  const def = NOTIFY_EVENTS.find((e) => e.key === eventKey);
  const all = new Set(NOTIFY_CHANNELS.map((c) => c.key));
  if (!def) return all;
  const silence = await readNotifySilence();
  if (silence.enabled && inQuietWindow(silence.from, silence.to, now)) {
    if (!(silence.onlyError && def.level === 'error')) return new Set();
  }
  let rows: any[] = [];
  try {
    rows = await query(`SELECT channel, enabled FROM ${table('notify_route')} WHERE event = ?`, [eventKey]);
  } catch {
    rows = [];
  }
  const blocked = new Set(rows.filter((r) => Number(r.enabled) === 0).map((r) => String(r.channel)));
  for (const c of blocked) all.delete(c);
  return all;
}
