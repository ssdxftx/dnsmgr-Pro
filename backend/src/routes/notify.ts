import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { configGet, configSet } from '../config.js';
import { audit } from '../lib/audit/context.js';
import { logNotifyChannel } from '../lib/notifyLog.js';
import {
  NOTIFY_CHANNELS,
  NOTIFY_CHANNEL_KEYS,
  NOTIFY_EVENTS,
  NOTIFY_EVENT_KEYS,
  readNotifySilence,
  writeNotifySilence,
} from '../lib/notifyPrefs.js';
import { sendMail, sendWechat, sendTelegram, sendQqbot, sendWebhook, sendCustomWebhook } from '../lib/monitor/msgNotice.js';
import { fmtDateTime } from '../lib/util.js';
import { parseSqlTime } from '../lib/sqlTime.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });
const MASK = '**********';

function parseDetail(v: any): Record<string, any> {
  if (!v) return {};
  if (typeof v === 'object') return v as Record<string, any>;
  try {
    const o = JSON.parse(String(v));
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

function maskTail(v: string): string {
  const s = String(v || '').trim();
  if (!s) return '';
  if (s.length <= 4) return s[0] + '***';
  return `${s.slice(0, 2)}***${s.slice(-2)}`;
}

function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return String(url || '');
  }
}

function esc(v: any): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function readChannelConfig(key: string): Promise<{ raw: Record<string, string>; masked: Record<string, string> }> {
  const def = NOTIFY_CHANNELS.find((c) => c.key === key);
  const raw: Record<string, string> = {};
  const masked: Record<string, string> = {};
  if (!def) return { raw, masked };
  for (const [alias, realKey] of Object.entries(def.fields)) {
    const value = String((await configGet(realKey, '')) || '');
    raw[alias] = value;
    masked[alias] = def.secrets.includes(alias) && value ? MASK : value;
  }
  return { raw, masked };
}

function targetText(key: string, raw: Record<string, string>): { target: string; detail: string } {
  if (key === 'email') {
    const to = raw.to || raw.user || '';
    return {
      target: to ? to.split(',').map((x) => x.trim()).filter(Boolean).map(maskTail).join(' · ') : '未配置收件人',
      detail: raw.host ? `${raw.host}:${raw.port || '25'}` : '未配置 SMTP',
    };
  }
  if (key === 'wechat') return { target: raw.appUid ? maskTail(raw.appUid) : '未配置 appUid', detail: 'WxPusher 推送' };
  if (key === 'telegram') return { target: raw.chat ? maskTail(raw.chat) : '未配置 Chat ID', detail: raw.proxy === '2' && raw.proxyUrl ? hostOf(raw.proxyUrl) : 'Telegram Bot API' };
  if (key === 'qqbot') return { target: raw.openId ? maskTail(raw.openId) : '未配置 OpenID', detail: 'QQ 官方机器人' };
  if (key === 'webhook') return { target: raw.url ? hostOf(raw.url) : '未配置 Webhook', detail: '按域名自动适配钉钉 / 企微 / 飞书' };
  return {
    target: raw.url ? hostOf(raw.url) : '未配置地址',
    detail: `${(raw.method || 'POST').toUpperCase()} · ${raw.contentType || 'application/json'}`,
  };
}

async function sendTest(key: string, title: string, content: string): Promise<{ ok: boolean; error?: string; ms: number }> {
  const started = Date.now();
  let result: boolean | string = false;
  try {
    if (key === 'email') {
      const to = (await configGet('mail_recv', '')) || (await configGet('mail_name', '')) || '';
      if (!to) return { ok: false, error: '未配置收件人', ms: Date.now() - started };
      result = await sendMail(to, title, content);
    } else if (key === 'wechat') {
      result = await sendWechat(title, content);
    } else if (key === 'telegram') {
      result = await sendTelegram(`<strong>${esc(title)}</strong>\n${esc(content)}`);
    } else if (key === 'qqbot') {
      result = await sendQqbot(title, content);
    } else if (key === 'webhook') {
      result = await sendWebhook(title, content);
    } else if (key === 'custom') {
      result = await sendCustomWebhook(title, content);
    } else {
      return { ok: false, error: '不支持的渠道', ms: 0 };
    }
  } catch (e: any) {
    result = e?.message || String(e);
  }
  const ms = Date.now() - started;
  return result === true ? { ok: true, ms } : { ok: false, error: String(result || '未配置或发送失败'), ms };
}

export default async function notifyRoutes(app: FastifyInstance): Promise<void> {
  const auth = authenticate(app);

  app.get('/api/notify/overview', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    // created_at 由数据库 NOW() 写入：24h 窗口按数据库时钟换算，避免应用与数据库时区不一致时统计偏移。
    // parseSqlTime/fmtDateTime 同为本机口径，二者相互抵消，得到的是数据库时钟下 24 小时前的字符串。
    const dbNowRow: any = await queryOne('SELECT NOW() AS now');
    const dbNow = parseSqlTime(dbNowRow?.now) || Date.now();
    const since = fmtDateTime(new Date(dbNow - 24 * 3600_000));
    const logRows: any[] = await query(
      `SELECT id, module, event, status, message, detail, created_at
         FROM ${table('notification_log')} ORDER BY id DESC LIMIT 600`,
    );
    const parsed = logRows
      .map((r) => ({ ...r, _detail: parseDetail(r.detail) }))
      .filter((r) => NOTIFY_CHANNEL_KEYS.has(String(r._detail.channel || '')));

    const channels: any[] = [];
    for (const def of NOTIFY_CHANNELS) {
      const { raw, masked } = await readChannelConfig(def.key);
      const switchVals = await Promise.all(def.switches.map((k) => configGet(k, '0')));
      const enabled = switchVals.some((v) => v === '1' || v === '2');
      const rows = parsed.filter((r) => String(r._detail.channel) === def.key);
      const recent = rows.filter((r) => String(r.created_at || '') >= since);
      const sent24h = recent.filter((r) => Number(r.status) === 1).length;
      const failed24h = recent.filter((r) => Number(r.status) !== 1).length;
      const hours = Array.from({ length: 24 }, () => 0);
      const failSet = new Set<number>();
      for (const r of recent) {
        const m = String(r.created_at || '').match(/^\d{4}-\d{2}-\d{2}[ T](\d{2})/);
        const h = m ? Number(m[1]) : 0;
        if (Number(r.status) === 1) hours[h] += 1;
        else failSet.add(h);
      }
      const latest = rows[0];
      const { target, detail } = targetText(def.key, raw);
      let status: 'ok' | 'warn' | 'error' | 'off' = 'off';
      if (enabled) {
        if (latest && Number(latest.status) !== 1) status = 'error';
        else if (failed24h > 0) status = 'warn';
        else status = 'ok';
      }
      channels.push({
        key: def.key,
        label: def.label,
        kind: def.kind,
        vendor: def.vendor,
        target,
        detail,
        enabled,
        status,
        sent24h,
        failed24h,
        lastAt: latest ? String(latest.created_at || '').slice(0, 19) : '',
        lastOk: latest ? Number(latest.status) === 1 : true,
        lastError: latest && Number(latest.status) !== 1 ? String(latest._detail.error || latest.message || '') : '',
        limit: 0,
        hours,
        failHours: [...failSet],
        tripped: false,
        config: masked,
      });
    }

    const routeRows: any[] = await query(`SELECT event, channel, enabled FROM ${table('notify_route')}`);
    const routeMap = new Map<string, boolean>();
    for (const r of routeRows) routeMap.set(`${r.event}|${r.channel}`, Number(r.enabled) === 1);
    const routes: any[] = [];
    for (const ev of NOTIFY_EVENTS) {
      for (const ch of NOTIFY_CHANNELS) {
        const k = `${ev.key}|${ch.key}`;
        routes.push({ event: ev.key, channel: ch.key, on: routeMap.has(k) ? routeMap.get(k) : true });
      }
    }

    const deliveries = parsed.slice(0, 60).map((r) => {
      const chDef = NOTIFY_CHANNELS.find((c) => c.key === String(r._detail.channel));
      return {
        id: Number(r.id),
        at: String(r.created_at || '').slice(0, 19),
        event: String(r.event || ''),
        channel: String(r._detail.channel),
        target: chDef?.label || String(r._detail.channel),
        title: String(r.message || ''),
        ok: Number(r.status) === 1,
        ms: Number(r._detail.ms || 0),
        error: String(r._detail.error || ''),
        tries: 1,
        merged: 1,
      };
    });

    const silence = await readNotifySilence();
    const concurrency = Math.max(1, Math.min(8, Number(process.env.DNSMGR_NOTICE_CONCURRENCY || 2) || 2));
    const queueMax = Math.max(10, Math.min(5000, Number(process.env.DNSMGR_NOTICE_QUEUE_MAX || 500) || 500));
    const sent24h = channels.reduce((a, c) => a + c.sent24h, 0);
    const failed24h = channels.reduce((a, c) => a + c.failed24h, 0);
    const enabledChannels = channels.filter((c) => c.enabled);
    const deadEvents = NOTIFY_EVENTS.filter(
      (ev) => !enabledChannels.some((c) => {
        const v = routeMap.get(`${ev.key}|${c.key}`);
        return v === undefined ? true : v;
      }),
    ).length;

    return {
      code: 0,
      data: {
        channels,
        events: NOTIFY_EVENTS.map((e) => ({ key: e.key, label: e.label, level: e.level, hint: e.hint })),
        routes,
        deliveries,
        silence,
        policy: { retryAttempts: 3, timeoutMs: 15000, concurrency, queueMax },
        kpi: {
          channels: channels.length,
          enabled: enabledChannels.length,
          tripped: 0,
          sent24h,
          failed24h,
          successRate: sent24h + failed24h ? Math.round((sent24h / (sent24h + failed24h)) * 1000) / 10 : 0,
          pendingRetry: 0,
          deadEvents,
        },
        meta: { tookMs: 0 },
      },
    };
  });

  app.put('/api/notify/channels/:key', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const key = String(req.params.key || '');
    const def = NOTIFY_CHANNELS.find((c) => c.key === key);
    if (!def) return { code: -1, msg: '不支持的渠道' };
    const b = req.body || {};
    const cfg = b.config && typeof b.config === 'object' ? b.config : {};
    for (const [alias, realKey] of Object.entries(def.fields)) {
      if (cfg[alias] === undefined) continue;
      const val = String(cfg[alias] ?? '');
      // 掩码回传不覆盖已保存的密钥
      if (def.secrets.includes(alias) && val === MASK) continue;
      await configSet(realKey, val.slice(0, 2000));
    }
    if (b.enabled !== undefined) {
      const on = b.enabled ? '1' : '0';
      // 告警 / 到期 / 证书三类开关同步写：页面只有一个「启用渠道」，避免三处开关漂移
      for (const sw of def.switches) await configSet(sw, on);
    }
    audit(req, {
      targetType: 'notify',
      targetName: key,
      summary: `保存通知渠道「${def.label}」${b.enabled !== undefined ? (b.enabled ? '（启用）' : '（停用）') : ''}`,
      detail: { key, enabled: b.enabled },
      scrubBody: true,
    });
    return { code: 0, msg: '已保存', data: { key } };
  });

  app.post('/api/notify/channels/:key/test', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const key = String(req.params.key || '');
    if (!NOTIFY_CHANNEL_KEYS.has(key)) return { code: -1, msg: '不支持的渠道' };
    const r = await sendTest(key, '通知渠道测试', '这是一条测试消息，来自聚合 DNS 管理系统。');
    if (!r.ok) return { code: -1, msg: r.error || '发送失败', data: { ms: r.ms } };
    return { code: 0, msg: '测试消息已送达', data: { ms: r.ms } };
  });

  app.post('/api/notify/routes', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const b = req.body || {};
    const event = String(b.event || '');
    const channel = String(b.channel || '');
    const on = b.on === true || b.on === 1;
    if (!NOTIFY_EVENT_KEYS.has(event)) return { code: -1, msg: '未知事件' };
    if (!NOTIFY_CHANNEL_KEYS.has(channel)) return { code: -1, msg: '未知渠道' };
    await query(
      `INSERT INTO ${table('notify_route')} (event, channel, enabled, updated_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), updated_at = VALUES(updated_at)`,
      [event, channel, on ? 1 : 0, fmtDateTime(new Date())],
    );
    return { code: 0, msg: on ? '已接入' : '已断开', data: { event, channel, on } };
  });

  app.put('/api/notify/silence', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const b = req.body || {};
    try {
      const next = await writeNotifySilence({
        enabled: b.enabled,
        from: b.from,
        to: b.to,
        onlyError: b.onlyError,
      });
      audit(req, {
        targetType: 'notify_silence',
        targetName: '1',
        summary: `保存夜间静默：${next.enabled ? `${next.from}–${next.to}` : '已关闭'}`,
      });
      return { code: 0, msg: '已保存', data: next };
    } catch (e: any) {
      return { code: -1, msg: e?.message || '保存失败' };
    }
  });

  app.post('/api/notify/deliveries/:id/resend', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const id = Number(req.params.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('notification_log')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '投递记录不存在' };
    const detail = parseDetail(row.detail);
    const channel = String(detail.channel || '');
    if (!NOTIFY_CHANNEL_KEYS.has(channel)) return { code: -1, msg: '这条记录没有可重发的渠道信息' };
    const title = String(row.message || '通知重发');
    // 尽量复用原通知正文；旧日志没有存正文时退回原标题，而不是发送一条无关的测试消息。
    const content = String(detail.body || row.message || '通知重发');
    const r = await sendTest(channel, title, content);
    logNotifyChannel(String(row.module || 'notify'), String(row.event || ''), channel, r.ok, title, {
      resend_of: id,
      ms: r.ms,
      error: r.ok ? undefined : r.error,
    });
    if (!r.ok) return { code: -1, msg: r.error || '仍不可达', data: { ms: r.ms } };
    audit(req, {
      targetType: 'notification_log',
      targetId: id,
      targetName: channel,
      summary: `重发通知 #${id}（${String(row.event || '')} → ${channel}）`,
    });
    return { code: 0, msg: '已重新送达', data: { ms: r.ms } };
  });
}
