import { configGet } from '../../config.js';
import { logNotifyChannel, logNotifyChannels } from '../notifyLog.js';
import { allowedNotifyChannels } from '../notifyPrefs.js';
import { query, table } from '../../db.js';
import { Aliyun } from '../clients/Aliyun.js';
import { fmtDateTime } from '../util.js';
import { certConfig } from '../cert/factory.js';
import { deployConfig } from '../deploy/meta.js';
import { STATUS_LABEL } from '../certService.js';
import { QqBot } from './qqbot.js';
import { safeFetch } from '../netGuard.js';

import { fetchWithProxy } from '../http.js';
const SITENAME = '聚合DNS管理系统';

// 通知邮件 HTML 转义，避免域名/记录值/错误信息/备注注入标记
function esc(v: any): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

function convertSecond(s: number): string {
  const total = Math.floor(s);
  const m = Math.floor(total / 60);
  if (m === 0) return total + '秒';
  const sec = total % 60;
  const h = Math.floor(m / 60);
  if (h === 0) return m + '分钟' + sec + '秒';
  const mm = m % 60;
  return h + '小时' + mm + '分钟' + sec + '秒';
}

export async function sendMail(to: string, sub: string, msg: string): Promise<boolean | string> {
  const mailType = (await configGet('mail_type')) || '0';
  if (mailType === '1') {
    // Sendcloud
    const apiUser = await configGet('mail_apiuser');
    const apiKey = await configGet('mail_apikey');
    const from = await configGet('mail_name');
    if (!apiUser || !apiKey) return false;
    const res = await fetchWithProxy('https://api.sendcloud.net/apiv2/mail/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ apiUser, apiKey, from: from || '', fromName: SITENAME, to, subject: sub, html: msg }),
      signal: AbortSignal.timeout(15000),
    });
    const arr: any = await res.json().catch(() => null);
    if (arr && arr.statusCode === 200) return true;
    return arr && Array.isArray(arr.message) ? arr.message.join('\n') : '请求失败';
  } else if (mailType === '2') {
    // Aliyun DM
    const accessKeyId = await configGet('mail_apiuser');
    const accessKeySecret = await configGet('mail_apikey');
    const from = await configGet('mail_name');
    if (!accessKeyId || !accessKeySecret) return false;
    const client = new Aliyun(accessKeyId, accessKeySecret, 'dm.aliyuncs.com', '2015-11-23');
    try {
      await client.request({
        Action: 'SingleSendMail',
        AccountName: from || '',
        ReplyToAddress: 'false',
        AddressType: 1,
        ToAddress: to,
        FromAlias: SITENAME,
        Subject: sub,
        HtmlBody: msg,
      });
      return true;
    } catch (e: any) {
      return e.message;
    }
  } else {
    const mailName = await configGet('mail_name');
    const mailPort = parseInt((await configGet('mail_port')) || '0');
    const mailSmtp = await configGet('mail_smtp');
    const mailPwd = await configGet('mail_pwd');
    if (!mailName || !mailPort || !mailSmtp || !mailPwd) return false;
    // nodemailer 仅在 SMTP 发信时加载，避免未启用邮件时占用常驻内存
    const { default: nodemailer } = await import('nodemailer');
    const transporter = nodemailer.createTransport({
      host: mailSmtp,
      port: mailPort,
      secure: mailPort >= 465,
      auth: { user: mailName, pass: mailPwd },
      connectionTimeout: 5000,
      tls: mailPort === 587 ? {} : undefined,
    });
    try {
      await transporter.sendMail({
        from: `"${SITENAME}" <${mailName}>`,
        to,
        subject: sub,
        html: msg,
      });
      return true;
    } catch (e: any) {
      return e.message;
    }
  }
}

export async function sendWechat(sub: string, content: string): Promise<boolean | string> {
  const apptoken = await configGet('wechat_apptoken');
  const appuid = await configGet('wechat_appuid');
  if (!apptoken || !appuid) return false;
  const res = await fetchWithProxy('https://wxpusher.zjiecode.com/api/send/message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ appToken: apptoken, content, summary: sub, contentType: 3, uids: [appuid] }),
    signal: AbortSignal.timeout(15000),
  });
  const arr: any = await res.json().catch(() => null);
  if (arr && arr.success === true) return true;
  return (arr && arr.msg) || '请求失败';
}

export async function sendTelegram(content: string): Promise<boolean | string> {
  const token = await configGet('tgbot_token');
  const chatid = await configGet('tgbot_chatid');
  if (!token || !chatid) return false;
  let base = 'https://api.telegram.org';
  if ((await configGet('tgbot_proxy')) === '2') {
    const u = await configGet('tgbot_url');
    if (u) base = u.replace(/\/+$/, '');
  }
  const post: Record<string, any> = { chat_id: chatid, text: content, parse_mode: 'HTML' };
  const topicid = parseInt((await configGet('tgbot_topicid')) || '0');
  if (topicid > 0) post.message_thread_id = topicid;
  let res: Response;
  try {
    res = await safeFetch(
      `${base}/bot${token}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(Object.fromEntries(Object.entries(post).map(([k, v]) => [k, String(v)]))),
        signal: AbortSignal.timeout(15000),
      },
      5,
      { requirePinnedDns: true },
    );
  } catch (e: any) {
    return e?.message || 'Telegram 代理地址不合法';
  }
  const arr: any = await res.json().catch(() => null);
  if (arr && arr.ok === true) return true;
  return (arr && arr.description) || '请求失败';
}

export async function sendQqbot(title: string, content: string): Promise<boolean | string> {
  const appId = await configGet('qqbot_appid');
  const appSecret = await configGet('qqbot_appsecret');
  const openid = await configGet('qqbot_openid');
  if (!appId || !appSecret || !openid) return false;
  try {
    const bot = new QqBot(appId, appSecret);
    return await bot.sendMarkdown(openid, QqBot.toMarkdown(title, content));
  } catch (e: any) {
    return e?.message || String(e);
  }
}

export async function sendWebhook(sub: string, content: string): Promise<boolean | string> {
  const url = await configGet('webhook_url');
  const atuser = await configGet('webhook_user');
  if (!url) return false;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'Webhook地址不合法';
  }
  let post: Record<string, any>;
  if (host === 'oapi.dingtalk.com') {
    const text = '### ' + sub + "  \n " + content.replace(/\n/g, "  \n ");
    post = { msgtype: 'markdown', markdown: { title: sub, text } };
    if (atuser) {
      if (atuser === 'all') post.at = { isAtAll: true };
      else post.at = { atMobiles: atuser.split(','), isAtAll: false };
    }
  } else if (host === 'qyapi.weixin.qq.com') {
    const text = '## ' + sub + '\n' + content;
    post = { msgtype: 'markdown', markdown: { content: text } };
  } else if (host === 'open.feishu.cn' || host === 'open.larksuite.com') {
    let text = content.replace('<font color="warning">', '<font color="red">');
    if (atuser) {
      if (atuser === 'all') {
        text += '\n<at id=all></at> ';
      } else {
        text += '\n';
        for (const u of atuser.split(',')) text += `<at user_id="${u}"></at> `;
      }
    }
    let template = 'blue';
    if (sub.includes('发生告警') || sub.includes('失败')) template = 'red';
    else if (sub.includes('恢复正常')) template = 'green';
    else if (sub.includes('到期提醒')) template = 'yellow';
    post = {
      msg_type: 'interactive',
      card: {
        schema: '2.0',
        config: { update_multi: true, style: { text_size: { normal_v2: { default: 'normal', pc: 'normal', mobile: 'heading' } } } },
        header: { title: { tag: 'plain_text', content: sub }, subtitle: { tag: 'plain_text', content: '' }, template, padding: '12px 12px 12px 12px' },
        body: { direction: 'vertical', padding: '12px 12px 12px 12px', elements: [{ tag: 'markdown', content: text, text_align: 'left', text_size: 'normal_v2', margin: '0px 0px 0px 0px' }] },
      },
    };
  } else {
    return '不支持的Webhook地址';
  }
  let res: Response;
  try {
    res = await safeFetch(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(post),
        signal: AbortSignal.timeout(15000),
      },
      5,
      { requirePinnedDns: true },
    );
  } catch (e: any) {
    return e?.message || 'Webhook地址不合法';
  }
  const arr: any = await res.json().catch(() => null);
  if ((arr && arr.errcode === 0) || (arr && arr.code === 0)) return true;
  return (arr && (arr.errmsg || arr.msg)) || '请求失败';
}

export async function sendCustomWebhook(sub: string, content: string): Promise<boolean | string> {
  const url = await configGet('custom_webhook_url');
  if (!url) return false;
  const method = ((await configGet('custom_webhook_method')) || 'POST').toUpperCase();
  const contentType = (await configGet('custom_webhook_content_type')) || 'application/json';
  const headersRaw = await configGet('custom_webhook_headers');
  const bodyTemplate = (await configGet('custom_webhook_body')) || '{"title":"{title}","content":"{content}"}';
  const contentFormat = (await configGet('custom_webhook_content_format')) || 'text';

  let c = content;
  if (contentFormat === 'markdown') {
    c = stripTags(content.replace(/<br\/>/g, '\n').replace(/<b>/g, '**').replace(/<\/b>/g, '**'));
  } else {
    c = stripTags(content.replace(/<br\/>/g, '\n'));
  }

  // 使用函数式替换，避免正文中的 $& / $' 等被当作替换模式解释
  const body = bodyTemplate.replace(/\{title\}/g, () => sub).replace(/\{content\}/g, () => c);

  const headers: Record<string, string> = {};
  if (headersRaw) {
    for (const line of headersRaw.split('\n')) {
      const l = line.trim();
      if (!l) continue;
      const pos = l.indexOf(':');
      if (pos >= 0) {
        const key = l.slice(0, pos).trim();
        const val = l.slice(pos + 1).trim();
        if (key) headers[key] = val;
      }
    }
  }

  let fetchUrl = url;
  let bodyToSend: string | undefined;
  let methodToUse = method === 'GET' ? 'GET' : method;

  if (method === 'GET') {
    let params: Record<string, string> = {};
    if (contentType === 'application/json') {
      try {
        params = JSON.parse(body);
      } catch {
        params = {};
      }
    } else {
      params = Object.fromEntries(new URLSearchParams(body));
    }
    const qs = new URLSearchParams(params).toString();
    fetchUrl = url + (url.includes('?') ? '&' : '?') + qs;
  } else {
    headers['Content-Type'] = contentType;
    bodyToSend = body;
  }

  try {
    const res = await safeFetch(fetchUrl, { method: methodToUse, headers, body: bodyToSend, signal: AbortSignal.timeout(15000) }, 5, { requirePinnedDns: true });
    if (res.status >= 200 && res.status < 300) return true;
    return '请求失败，HTTP状态码：' + res.status;
  } catch (e: any) {
    return '请求失败：' + e.message;
  }
}

export interface NoticeTask {
  domain: string;
  type: number;
  main_value: string;
  backup_value?: string;
  remark?: string;
  switchtime?: number;
}

export async function sendNotice(action: number, task: NoticeTask, result: CheckResultLike): Promise<void> {
  let mailTitle: string;
  let mailContent: string;
  if (action === 1) {
    mailTitle = 'DNS容灾切换-发生告警通知';
    mailContent = `尊敬的用户，您好：<br/>您的域名 <b>${esc(task.domain)}</b> 的 <b>${esc(task.main_value)}</b> 记录发生了异常`;
    if (task.type === 2) {
      mailContent += `，已自动切换为备用解析记录 ${esc(task.backup_value)} `;
    } else if (task.type === 1) {
      mailContent += '，已自动暂停解析';
    } else {
      mailContent += '，请及时处理';
    }
    if (result.errmsg) {
      mailContent += `。<br/>异常信息：<font color="warning">${esc(result.errmsg)}</font>`;
    }
  } else {
    mailTitle = 'DNS容灾切换-恢复正常通知';
    mailContent = `尊敬的用户，您好：<br/>您的域名 <b>${esc(task.domain)}</b> 的 <b>${esc(task.main_value)}</b> 记录已恢复正常`;
    if (task.type === 2) {
      mailContent += '，已自动切换回当前解析记录';
    } else if (task.type === 1) {
      mailContent += '，已自动开启解析';
    }
    const lasttime = convertSecond(Date.now() / 1000 - (task.switchtime || 0));
    mailContent += '。<br/>异常持续时间：' + lasttime;
  }
  if (task.remark) {
    // 标题会进入邮件 Subject、Telegram HTML 和 Webhook 标题；去掉换行和 HTML 元字符，避免注入/解析失败。
    const remarkTitle = String(task.remark).replace(/[<>&\r\n]+/g, ' ').slice(0, 120);
    mailTitle += '(' + remarkTitle + ')';
    mailContent += '<br/>备注：' + esc(task.remark);
  }
  mailContent += `<br/><font color="grey">${SITENAME}</font><br/><font color="grey">${fmtDateTime()}</font>`;

  const eventKey = action === 1 ? 'monitor.alert' : 'monitor.recover';
  const allowed = await allowedNotifyChannels(eventKey);
  let attempted = 0;
  let delivered = 0;
  const [mailOn, wxOn, tgOn, qqOn, webOn, customOn] = await Promise.all([
    configGet('notice_mail'),
    configGet('notice_wxtpl'),
    configGet('notice_tgbot'),
    configGet('notice_qqbot'),
    configGet('notice_webhook'),
    configGet('notice_custom_webhook'),
  ]);
  const results: { channel: string; ok: boolean; ms: number; error: string }[] = [];
  const run = async (channel: string, fn: () => Promise<any>) => {
    const t0 = Date.now();
    let ok = false;
    let error = '';
    try {
      const r = await fn();
      ok = r === true;
      if (!ok) error = String(r || '发送失败');
    } catch (e: any) {
      ok = false;
      error = String(e?.message || e);
    }
    results.push({ channel, ok, ms: Date.now() - t0, error });
    if (ok) delivered += 1;
    return ok;
  };
  const jobs: Promise<any>[] = [];
  const plain = () => stripTags(mailContent.replace(/<br\/>/g, '\n'));
  if (mailOn === '1' && allowed.has('email')) {
    const to = (await configGet('mail_recv')) || (await configGet('mail_name')) || '';
    if (to) {
      attempted += 1;
      jobs.push(run('email', () => sendMail(to, mailTitle, mailContent)));
    }
  }
  if (wxOn === '1' && allowed.has('wechat')) {
    attempted += 1;
    const content = stripTags(mailContent.replace(/<br\/>/g, '\n\n').replace(/<b>/g, '**').replace(/<\/b>/g, '**'));
    jobs.push(run('wechat', () => sendWechat(mailTitle, content)));
  }
  if (tgOn === '1' && allowed.has('telegram')) {
    attempted += 1;
    jobs.push(run('telegram', () => sendTelegram(`<strong>${mailTitle}</strong>\n${plain()}`)));
  }
  if (qqOn === '1' && allowed.has('qqbot')) {
    attempted += 1;
    jobs.push(run('qqbot', () => sendQqbot(mailTitle, mailContent)));
  }
  if (webOn === '1' && allowed.has('webhook')) {
    attempted += 1;
    const content = mailContent.replace(/<br\/>/g, '\n').replace(/<b>/g, '**').replace(/<\/b>/g, '**');
    jobs.push(run('webhook', () => sendWebhook(mailTitle, content)));
  }
  if (customOn === '1' && allowed.has('custom')) {
    attempted += 1;
    jobs.push(run('custom', () => sendCustomWebhook(mailTitle, mailContent)));
  }
  // 渠道并行发送：单渠道超时不再串行叠加，最坏耗时从 6×15 秒降到单渠道量级。
  await Promise.all(jobs);
  // 没有任何渠道实际尝试时不写通知日志，避免每次探测都插入一条假的“已发送”。
  logNotifyChannels('monitor', eventKey, results.map((r) => ({
    channel: r.channel,
    ok: r.ok,
    message: mailTitle,
    detail: {
      domain: task.domain,
      action,
      attempted,
      ms: r.ms,
      error: r.error || undefined,
      // 重发时复用原正文；旧记录没有 body 时重发接口会退回 message。
      body: plain(),
    },
  })));
}


const NOTICE_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.DNSMGR_NOTICE_CONCURRENCY || 2) || 2));
const NOTICE_QUEUE_MAX = Math.max(10, Math.min(5000, Number(process.env.DNSMGR_NOTICE_QUEUE_MAX || 500) || 500));
const NOTICE_MAX_ATTEMPTS = 3;
const NOTICE_RETENTION_DAYS = 7;

interface QueuedNotice {
  action: number;
  task: NoticeTask;
  result: CheckResultLike;
  dbId: number;
  persisted: Promise<number>;
}

const noticeQueue: QueuedNotice[] = [];
let noticeActive = 0;

async function persistNotice(action: number, task: NoticeTask, result: CheckResultLike): Promise<number> {
  try {
    const res: any = await query(
      `INSERT INTO ${table('notice_queue')} (action, task_json, result_json, attempts, created_at)
       VALUES (?, ?, ?, 0, NOW())`,
      [action, JSON.stringify(task), JSON.stringify(result)],
    );
    return Number(res?.insertId || 0);
  } catch (e: any) {
    console.error('[notice] 通知队列持久化失败:', e?.message || e);
    return 0;
  }
}

async function removePersistedNotice(id: number): Promise<void> {
  if (!id) return;
  await query(`DELETE FROM ${table('notice_queue')} WHERE id = ?`, [id]).catch(() => undefined);
}

function pumpNotices(): void {
  while (noticeActive < NOTICE_CONCURRENCY && noticeQueue.length) {
    const job = noticeQueue.shift()!;
    noticeActive++;
    void (async () => {
      const dbId = job.dbId || (await job.persisted.catch(() => 0));
      // 发送成功或所有渠道都已完成尝试后删除；进程中途崩溃时保留记录，下次启动重放。
      await sendNotice(job.action, job.task, job.result);
      await removePersistedNotice(dbId);
    })()
      .catch((e: any) => console.error('[notice] 告警通知发送失败:', e?.message || e))
      .finally(() => {
        noticeActive--;
        pumpNotices();
      });
  }
}

/**
 * 进程重启后重放未完成的告警通知。最多重试 3 次，避免某条坏数据在每次重启时反复发送；
 * 正常发送完成会立即删除记录，因此稳态下该表只保留崩溃窗口内的少量行。
 */
export async function replayNoticeQueue(): Promise<void> {
  try {
    await query(
      `DELETE FROM ${table('notice_queue')} WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)`,
      [NOTICE_RETENTION_DAYS],
    );
    const rows: any[] = await query(
      `SELECT id, action, task_json, result_json, attempts FROM ${table('notice_queue')} ORDER BY id ASC LIMIT 200`,
    );
    for (const row of rows) {
      const id = Number(row.id || 0);
      if (!id) continue;
      if (Number(row.attempts || 0) >= NOTICE_MAX_ATTEMPTS) {
        await removePersistedNotice(id);
        continue;
      }
      try {
        const task = JSON.parse(String(row.task_json || '{}'));
        const result = JSON.parse(String(row.result_json || '{}'));
        if (!task || typeof task !== 'object') throw new Error('任务数据不完整');
        await query(`UPDATE ${table('notice_queue')} SET attempts = attempts + 1 WHERE id = ?`, [id]);
        noticeQueue.push({ action: Number(row.action) || 0, task, result, dbId: id, persisted: Promise.resolve(id) });
      } catch {
        await removePersistedNotice(id);
      }
    }
    if (noticeQueue.length) pumpNotices();
  } catch (e: any) {
    console.error('[notice] 通知队列重放失败:', e?.message || e);
  }
}

/** 探测流程只入队，邮件/Webhook 的 15 秒级超时不再拖住容灾任务执行。 */
export function enqueueNotice(action: number, task: NoticeTask, result: CheckResultLike): void {
  if (noticeQueue.length >= NOTICE_QUEUE_MAX) {
    console.error('[notice] 告警通知队列已满，丢弃本次通知');
    return;
  }
  const persisted = persistNotice(action, task, result);
  noticeQueue.push({ action, task, result, dbId: 0, persisted });
  pumpNotices();
}

export async function sendExpireNotice(day: number, list: { name: string; expiretime: string }[]): Promise<number> {
  const title = `您有${list.length}个域名即将在${day}天后到期`;
  let content = `尊敬的用户，您好：您有${list.length}个域名即将在${day}天后到期！<br/><b>域名&到期时间：</b><br/>`;
  for (const d of list) content += `<b>${esc(d.name)}</b> - ${esc(d.expiretime)}<br/>`;
  content += `<br/><font color="grey">${SITENAME}</font><br/><font color="grey">${fmtDateTime()}</font>`;

  // 与原项目一致：值 1 与 2 均视为开启（2 表示「始终发送」）
  const on = async (key: string) => {
    const v = await configGet(key, '0');
    return v === '1' || v === '2';
  };
  const allowed = await allowedNotifyChannels('domain.expiring');

  // 每个渠道独立 try/catch：某一个渠道抛错不能阻断后续渠道，
  // 也不能让已成功的渠道在下一轮被重复投递。
  let ok = 0;
  const failed: string[] = [];
  const results: { channel: string; ok: boolean; ms: number; error: string }[] = [];
  const attempt = async (channel: string, p: Promise<boolean | string>) => {
    const t0 = Date.now();
    let good = false;
    let error = '';
    try {
      const r = await p;
      good = r === true;
      if (!good) error = String(r || '发送失败');
    } catch (e: any) {
      error = String(e?.message || e);
    }
    results.push({ channel, ok: good, ms: Date.now() - t0, error });
    if (good) ok++;
    else failed.push(`${channel}:${error}`);
  };

  if ((await on('expire_notice_mail')) && allowed.has('email')) {
    const to = (await configGet('mail_recv')) || (await configGet('mail_name')) || '';
    if (to) await attempt('email', sendMail(to, title, content));
    else failed.push('email:未配置收件人');
  }
  if ((await on('expire_notice_wxtpl')) && allowed.has('wechat')) {
    const c = stripTags(content.replace(/<br\/>/g, '\n\n').replace(/<b>/g, '**').replace(/<\/b>/g, '**'));
    await attempt('wechat', sendWechat(title, c));
  }
  if ((await on('expire_notice_tgbot')) && allowed.has('telegram')) {
    const c = stripTags(content.replace(/<br\/>/g, '\n'));
    await attempt('telegram', sendTelegram(`<strong>${title}</strong>\n${c}`));
  }
  if ((await on('expire_notice_qqbot')) && allowed.has('qqbot')) {
    await attempt('qqbot', sendQqbot(title, content));
  }
  if ((await on('expire_notice_webhook')) && allowed.has('webhook')) {
    const c = content.replace(/<br\/>/g, '\n').replace(/<b>/g, '**').replace(/<\/b>/g, '**');
    await attempt('webhook', sendWebhook(title, c));
  }
  if ((await on('expire_notice_custom_webhook')) && allowed.has('custom')) {
    await attempt('custom', sendCustomWebhook(title, content));
  }
  if (failed.length) console.warn('[notice] 到期提醒部分渠道发送失败：' + failed.join('；'));
  logNotifyChannels('expire', 'domain.expiring', results.map((r) => ({
    channel: r.channel,
    ok: r.ok,
    message: title,
    detail: {
      day,
      count: list.length,
      ms: r.ms,
      error: r.error || undefined,
    },
  })));
  return ok;
}

async function certSend(
  title: string,
  content: string,
  result: boolean,
  eventKey: 'cert.order.issued' | 'cert.order.failed' | 'cert.deploy.success' | 'cert.deploy.failed',
  extra: Record<string, any>,
): Promise<{ allOk: boolean; sent: boolean }> {
  const on = async (key: string) => {
    const v = await configGet(key, '0');
    return v === '1' || (v === '2' && !result);
  };
  const allowed = await allowedNotifyChannels(eventKey);
  // 逐渠道记录结果：任一渠道抛错/返回错误不能让「已发送」被无条件置位，
  // 否则证书签发/部署告警会永久丢失。
  const failed: string[] = [];
  const results: { channel: string; ok: boolean; ms: number; error: string }[] = [];
  let attempted = 0;
  const attempt = async (channel: string, p: Promise<boolean | string>) => {
    attempted += 1;
    const t0 = Date.now();
    let good = false;
    let error = '';
    try {
      const r = await p;
      good = r === true;
      if (!good) error = String(r || '未配置或发送失败');
    } catch (e: any) {
      error = String(e?.message || e);
    }
    results.push({ channel, ok: good, ms: Date.now() - t0, error });
    if (!good) failed.push(`${channel}:${error}`);
  };
  if ((await on('cert_notice_mail')) && allowed.has('email')) {
    const to = (await configGet('mail_recv')) || (await configGet('mail_name')) || '';
    if (to) await attempt('email', sendMail(to, title, content));
    else failed.push('email:未配置收件人');
  }
  if ((await on('cert_notice_wxtpl')) && allowed.has('wechat')) {
    const c = stripTags(content.replace(/<br\/>/g, '\n\n').replace(/<b>/g, '**').replace(/<\/b>/g, '**'));
    await attempt('wechat', sendWechat(title, c));
  }
  if ((await on('cert_notice_tgbot')) && allowed.has('telegram')) {
    const c = stripTags(content.replace(/<br\/>/g, '\n'));
    await attempt('telegram', sendTelegram(`<strong>${title}</strong>\n${c}`));
  }
  if ((await on('cert_notice_qqbot')) && allowed.has('qqbot')) {
    await attempt('qqbot', sendQqbot(title, content));
  }
  if ((await on('cert_notice_webhook')) && allowed.has('webhook')) {
    const c = content.replace(/<br\/>/g, '\n').replace(/<b>/g, '**').replace(/<\/b>/g, '**');
    await attempt('webhook', sendWebhook(title, c));
  }
  if ((await on('cert_notice_custom_webhook')) && allowed.has('custom')) {
    await attempt('custom', sendCustomWebhook(title, content));
  }
  logNotifyChannels('cert', eventKey, results.map((r) => ({
    channel: r.channel,
    ok: r.ok,
    message: title,
    detail: { ...extra, ms: r.ms, error: r.error || undefined },
  })));
  if (failed.length) console.warn('[notice] 证书通知部分渠道发送失败：' + failed.join('；'));
  return { allOk: failed.length === 0, sent: attempted > 0 && failed.length === 0 };
}

export async function certOrderSend(orderId: number, result: boolean): Promise<boolean> {
  const row: any = (await query(`SELECT * FROM ${table('cert_order')} WHERE id = ?`, [orderId]))?.[0];
  if (!row) return true;
  const domainList: any[] = await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ? ORDER BY sort ASC`, [orderId]);
  const domains = domainList.map((d: any) => d.domain);
  if (!domains.length) return true;

  let title = '';
  let content = '';
  if (row.aid == 0) {
    title = domains.length > 1 ? `${domains[0]}等${domains.length}个域名SSL证书即将到期提醒` : `${domains[0]}域名SSL证书即将到期提醒`;
    content = `尊敬的用户，您好：您有一张SSL证书将在${(await configGet('cert_renewdays', '7')) || '7'}天后到期，该证书为手动续期证书，请及时续期！<br/><b>证书域名：</b> ${domains.map(esc).join('、')}<br/><b>签发时间：</b> ${esc(row.issuetime || '')}<br/><b>到期时间：</b> ${esc(row.expiretime || '')}<br/><b>颁发机构：</b> ${esc(row.issuer || '')}`;
  } else {
    const acct: any = (await query(`SELECT type FROM ${table('cert_account')} WHERE id = ?`, [row.aid]))?.[0];
    const typename = certConfig[acct?.type]?.name || acct?.type || '未知';
    if (result) {
      title = domains.length > 1 ? `${domains[0]}等${domains.length}个域名SSL证书签发成功通知` : `${domains[0]}域名SSL证书签发成功通知`;
      content = `尊敬的用户，您好：您的SSL证书已签发成功！<br/><b>证书账户：</b> ${esc(typename)}(${row.aid})<br/><b>证书域名：</b> ${domains.map(esc).join('、')}<br/><b>签发时间：</b> ${esc(row.issuetime || '')}<br/><b>到期时间：</b> ${esc(row.expiretime || '')}<br/><b>颁发机构：</b> ${esc(row.issuer || '')}`;
    } else {
      const statusName = STATUS_LABEL[row.status] || '处理失败';
      title = domains.length > 1 ? `${domains[0]}等${domains.length}个域名SSL证书${statusName}通知` : `${domains[0]}域名SSL证书${statusName}通知`;
      content = `尊敬的用户，您好：您的SSL证书${statusName}！<br/><b>证书账户：</b> ${esc(typename)}(${row.aid})<br/><b>证书域名：</b> ${domains.map(esc).join('、')}<br/><b>失败时间：</b> ${fmtDateTime()}<br/><b>失败原因：</b> <font color="warning">${esc(row.error || '')}</font>`;
    }
  }
  content += `<br/><font color="grey">${SITENAME}</font><br/><font color="grey">${fmtDateTime()}</font>`;

  const r = await certSend(
    title,
    content,
    result,
    result ? 'cert.order.issued' : 'cert.order.failed',
    { order_id: orderId, domains },
  );
  // 全部渠道成功才标记已发送，否则保留 issend=0 供下一轮重试；没有渠道尝试也不算成功（避免空跑标已发）
  if (r.allOk && r.sent) await query(`UPDATE ${table('cert_order')} SET issend = 1 WHERE id = ?`, [orderId]);
  else if (!r.allOk) console.warn(`[notice] 证书订单 ${orderId} 通知未全部发送成功，保留待重试`);
  return r.allOk;
}

export async function certDeploySend(deployId: number, result: boolean): Promise<boolean> {
  const row: any = (await query(`SELECT * FROM ${table('cert_deploy')} WHERE id = ?`, [deployId]))?.[0];
  if (!row) return true;
  const account: any = (await query(`SELECT id, type, name, remark FROM ${table('cert_account')} WHERE id = ?`, [row.aid]))?.[0];
  if (!account) return true;
  const domainList: any[] = await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ?`, [row.oid]);
  const domains = domainList.map((d: any) => d.domain);
  const typename = deployConfig[account.type]?.name || account.type || '未知';

  let title = typename;
  if (row.remark) title += `(${row.remark})`;
  title += `SSL证书部署${result ? '成功' : '失败'}通知`;
  let content: string;
  if (result) {
    content = `尊敬的用户，您好：您的SSL证书已成功部署到${esc(typename)}！<br/><b>自动部署账户：</b> [${account.id}]${esc(typename)}(${esc(account.remark ? account.remark : account.name)})<br/><b>关联SSL证书：</b> [${row.oid}]${domains.map(esc).join('、')}<br/><b>任务备注：</b> ${esc(row.remark ? row.remark : '无')}`;
  } else {
    content = `尊敬的用户，您好：您的SSL证书部署失败！<br/><b>失败原因：</b> <font color="warning">${esc(row.error || '')}</font><br/><b>自动部署账户：</b> [${account.id}]${esc(typename)}(${esc(account.remark ? account.remark : account.name)})<br/><b>关联SSL证书：</b> [${row.oid}]${domains.map(esc).join('、')}<br/><b>任务备注：</b> ${esc(row.remark ? row.remark : '无')}`;
  }
  content += `<br/><font color="grey">${SITENAME}</font><br/><font color="grey">${fmtDateTime()}</font>`;

  const r = await certSend(
    title,
    content,
    result,
    result ? 'cert.deploy.success' : 'cert.deploy.failed',
    { task_id: deployId, domains },
  );
  if (r.allOk && r.sent) await query(`UPDATE ${table('cert_deploy')} SET issend = 1 WHERE id = ?`, [deployId]);
  else if (!r.allOk) console.warn(`[notice] 证书部署 ${deployId} 通知未全部发送成功，保留待重试`);
  return r.allOk;
}

type CheckResultLike = { status: boolean; errmsg: string | null };
