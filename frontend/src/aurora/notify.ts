/* 系统 · 通知渠道：渠道是管道，事件是扳机 */

export type ChannelKey = 'email' | 'wechat' | 'telegram' | 'qqbot' | 'webhook' | 'custom';
export type ChannelStatus = 'ok' | 'warn' | 'error' | 'off';
export type EventLevel = 'error' | 'warn' | 'info';

export interface ChannelVM {
  key: ChannelKey;
  label: string;
  /** 管道形态：邮件走 SMTP，IM 走群机器人，自定义走 HTTP */
  kind: 'email' | 'im' | 'webhook';
  vendor: string;
  /** 脱敏后的投递目标 */
  target: string;
  detail: string;
  enabled: boolean;
  status: ChannelStatus;
  sent24h: number;
  failed24h: number;
  lastAt: string;
  lastOk: boolean;
  lastError: string;
  /** 每分钟上限 */
  limit: number;
  /** 24 小时逐时发送量 */
  hours: number[];
  /** 出现失败的小时下标 */
  failHours: number[];
  /** 连续失败后自动暂停投递 */
  tripped: boolean;
  config: Record<string, string>;
}

export interface NotifyEvent {
  key: string;
  label: string;
  level: EventLevel;
  hint: string;
}

export interface RouteCell {
  event: string;
  channel: ChannelKey;
  on: boolean;
}

export interface DeliveryVM {
  id: number;
  at: string;
  event: string;
  channel: ChannelKey;
  target: string;
  title: string;
  ok: boolean;
  ms: number;
  error: string;
  /** 已尝试次数（含首发） */
  tries: number;
  /** 这条消息合并了几条同类事件 */
  merged: number;
}

export interface SilenceVM {
  enabled: boolean;
  from: string;
  to: string;
  /** 静默期内只放 error 级穿透 */
  onlyError: boolean;
}

export interface PolicyVM {
  /** 同一渠道失败最多尝试次数（告警队列重放上限） */
  retryAttempts: number;
  timeoutMs: number;
  concurrency: number;
  queueMax: number;
}

export interface NotifyOverview {
  channels: ChannelVM[];
  events: NotifyEvent[];
  routes: RouteCell[];
  deliveries: DeliveryVM[];
  silence: SilenceVM;
  policy: PolicyVM;
  kpi: {
    channels: number;
    enabled: number;
    tripped: number;
    sent24h: number;
    failed24h: number;
    successRate: number;
    pendingRetry: number;
    deadEvents: number;
  };
  meta: { tookMs: number };
}

export const CHANNEL_META: Record<
  ChannelKey,
  { label: string; short: string; vendor: string; color: string; kind: 'email' | 'im' | 'webhook' }
> = {
  email: { label: '邮件', short: '邮件', vendor: 'SMTP', color: '#8ba4ff', kind: 'email' },
  wechat: { label: '微信推送', short: '微信', vendor: 'WxPusher', color: '#2be8b0', kind: 'im' },
  telegram: { label: 'Telegram', short: 'TG', vendor: 'Bot API', color: '#2f8dff', kind: 'im' },
  qqbot: { label: 'QQ 机器人', short: 'QQ', vendor: '官方 Bot', color: '#6fe3ff', kind: 'im' },
  webhook: { label: '群机器人', short: '群机器人', vendor: '钉钉 / 企微 / 飞书', color: '#b79bff', kind: 'webhook' },
  custom: { label: '自定义 Webhook', short: 'Webhook', vendor: 'HTTP', color: '#ffc46b', kind: 'webhook' },
};

export function channelMeta(k: string) {
  return CHANNEL_META[(k as ChannelKey) || 'email'] || CHANNEL_META.email;
}

export const CH_STATUS: Record<ChannelStatus, { label: string; tone: string }> = {
  ok: { label: '正常', tone: 'ok' },
  warn: { label: '部分发送失败', tone: 'warn' },
  error: { label: '近期发送失败', tone: 'danger' },
  off: { label: '未启用', tone: 'neutral' },
};

export const EVENT_LEVEL: Record<EventLevel, { label: string; tone: string; color: string }> = {
  error: { label: '严重', tone: 'danger', color: 'var(--danger)' },
  warn: { label: '警告', tone: 'warn', color: 'var(--warn)' },
  info: { label: '提示', tone: 'info', color: 'var(--info)' },
};

export function levelMeta(l: string) {
  return EVENT_LEVEL[(l as EventLevel) || 'warn'] || EVENT_LEVEL.warn;
}

/** 事件的进度条色，和级别色一致 */
export function levelColor(l: string) {
  return levelMeta(l).color;
}

export function hhmm(at: string) {
  return (at || '').slice(11, 16);
}

/** 相对时间：通知页看到的时间基本都是「刚刚 / 6 分钟前」 */
export function ago(at: string, now = Date.now()) {
  if (!at) return '—';
  const t = new Date(String(at).replace(' ', 'T')).getTime();
  if (!t) return '—';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

/** 事件覆盖：一行有几个通路 */
export function coverage(routes: RouteCell[], event: string) {
  return routes.filter((r) => r.event === event && r.on).length;
}

/** 24 小时柱高：按最大值归一化，最小 2px 保证「有但很少」也看得见 */
export function barHeight(v: number, max: number) {
  if (!v) return 2;
  return Math.max(3, Math.round((v / (max || 1)) * 22));
}
