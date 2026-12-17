// 可信设备：记 30 天，这段时间里输完密码就不再问动态码。
//
// 它降低安全性、提高便利性——这两件事必须一起说，所以安全页把它列出来、
// 允许逐台撤销，并且**不给它算分**（评分是暴露面，不是配置齐全度）。
//
// 三条实现约束：
//   1. 令牌放 httpOnly cookie，不放 localStorage。XSS 能偷走 localStorage 里的
//      任何东西，而「绕过二次验证 30 天」正是最值得偷的那种。前端读不到它，
//      也就没有一行代码需要小心。
//   2. 库里只存 sha256，和恢复码同理——这行记录本身就是一张长期门票。
//   3. 与 UA 的「族」弱绑定（系统 + 浏览器名，不含主版本）。强绑 IP 会误伤
//      手机换基站，强绑完整 UA 会在浏览器小版本升级时把人踢掉；
//      只认族，换机器一定会失效，升级不会。

import { createHash, randomBytes } from 'node:crypto';
import { query, table } from '../../db.js';
import { fmtDateTime } from '../util.js';
import { uaInfo } from './ua.js';

export const TRUST_DAYS = 30;
const COOKIE_NAME = 'dnsmgr_device';
const TOKEN_BYTES = 32;

export interface TrustedDeviceView {
  id: number;
  name: string;
  os: string;
  browser: string;
  city: string;
  ip: string;
  lastAt: string;
  current: boolean;
  /** 还有几天到期 */
  idleDays: number;
  expiresAt: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update('device:' + String(token || '')).digest('hex');
}

/** UA 的「族」：系统 + 浏览器名，去掉主版本。换机器会变，升级不会 */
export function uaFamily(ua: string): string {
  const info = uaInfo(ua);
  const os = info.os === '未知' ? '' : info.os;
  const br = info.browser.replace(/\s\d+$/, '');
  return `${os}|${br === '未知' ? '' : br}`;
}

export function readDeviceCookie(req: any): string {
  const raw = String(req?.headers?.cookie || '');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    if (part.slice(0, at).trim() !== COOKIE_NAME) continue;
    return decodeURIComponent(part.slice(at + 1).trim());
  }
  return '';
}

/**
 * 写 cookie。`Secure` 只在 https 下加：本地 http 调试也要能记住设备，
 * 否则这个功能在开发环境永远验不了。
 */
export function setDeviceCookie(req: any, reply: any, token: string, days = TRUST_DAYS): void {
  const secure = String(req?.protocol || '').toLowerCase() === 'https' ? '; Secure' : '';
  const maxAge = Math.max(0, Math.round(days * 86400));
  reply.header(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`,
  );
}

export function clearDeviceCookie(reply: any): void {
  reply.header('Set-Cookie', `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
}

export interface IssueResult {
  token: string;
  id: number;
  expiresAt: string;
  uaFamily: string;
}

/**
 * 签发一张设备信任票。
 *
 * 同一台设备重复勾选「记住我」时会新增一行，而不是复用旧的——
 * 旧的到期时间更早，复用等于把它的剩余寿命赠给新的一次登录。
 */
export async function issue(uid: number, ua: string, ip: string, days = TRUST_DAYS): Promise<IssueResult> {
  const id = Number(uid);
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  const now = new Date();
  const exp = new Date(now.getTime() + Math.max(1, days) * 86400_000);
  await query(
    `INSERT INTO ${table('trusted_device')} (uid, token_hash, ua, ip, created_at, last_used_at, expires_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    [id, hashToken(token), String(ua || '').slice(0, 255), String(ip || '').slice(0, 64), fmtDateTime(now), fmtDateTime(now), fmtDateTime(exp)],
  );
  const row = await query<any>(`SELECT id FROM ${table('trusted_device')} WHERE token_hash = ? LIMIT 1`, [hashToken(token)]);
  return { token, id: Number(row[0]?.id || 0), expiresAt: fmtDateTime(exp), uaFamily: uaFamily(ua) };
}

export interface VerifyResult {
  ok: boolean;
  reason: string;
  id: number;
  /** 剩余天数，用于页面上「还剩 N 天」 */
  leftDays: number;
}

function parseTime(v: any): number {
  if (!v) return 0;
  if (v instanceof Date) return v.getTime();
  const t = new Date(String(v).replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * 校验一张信任票。
 *
 * 失败原因要分得开：cookie 过期、被撤销、换了浏览器、账号被动过手（改密会清空），
 * 这四种在页面上是不同的话，混成一句「验证失败」等于什么都没说。
 */
export async function verify(uid: number, token: string, ua: string): Promise<VerifyResult> {
  const id = Number(uid);
  const raw = String(token || '').trim();
  if (!raw) return { ok: false, reason: 'no_token', id: 0, leftDays: 0 };
  const hash = hashToken(raw);
  const rows = await query<any>(
    `SELECT id, ua, expires_at, revoked_at FROM ${table('trusted_device')} WHERE uid = ? AND token_hash = ? LIMIT 1`,
    [id, hash],
  ).catch(() => [] as any[]);
  const row = rows[0];
  if (!row) return { ok: false, reason: 'not_found', id: 0, leftDays: 0 };
  if (row.revoked_at) return { ok: false, reason: 'revoked', id: Number(row.id), leftDays: 0 };
  const exp = parseTime(row.expires_at);
  if (!exp || exp <= Date.now()) return { ok: false, reason: 'expired', id: Number(row.id), leftDays: 0 };
  if (uaFamily(String(row.ua || '')) !== uaFamily(ua)) {
    // 换了系统或浏览器：这张票不该继续管用，否则一台机器上的信任票能被复制到另一台
    return { ok: false, reason: 'ua_changed', id: Number(row.id), leftDays: 0 };
  }
  const leftDays = Math.max(1, Math.round((exp - Date.now()) / 86400_000));
  return { ok: true, reason: '', id: Number(row.id), leftDays };
}

/** 记一次使用。按天粒度就够：页面显示的是「N 天前」，精确到秒没有意义 */
export async function touch(id: number): Promise<void> {
  const now = fmtDateTime();
  await query(
    `UPDATE ${table('trusted_device')} SET last_used_at = ?
      WHERE id = ? AND (last_used_at IS NULL OR last_used_at < ?)`,
    [now, Number(id), fmtDateTime(new Date(Date.now() - 3600_000))],
  ).catch(() => undefined);
}

function dayAgoText(v: any): string {
  const t = parseTime(v);
  if (!t) return '';
  const min = Math.round((Date.now() - t) / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  return `${Math.round(hour / 24)} 天前`;
}

export async function list(uid: number, currentToken: string): Promise<TrustedDeviceView[]> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) return [];
  const now = fmtDateTime();
  const rows = await query<any>(
    `SELECT id, token_hash, ua, ip, created_at, last_used_at, expires_at
       FROM ${table('trusted_device')}
      WHERE uid = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY last_used_at DESC, id DESC
      LIMIT 50`,
    [id, now],
  ).catch(() => [] as any[]);
  const cur = currentToken ? hashToken(currentToken) : '';
  return rows.map((r) => {
    const info = uaInfo(String(r.ua || ''));
    const exp = parseTime(r.expires_at);
    const left = exp ? Math.max(0, Math.round((exp - Date.now()) / 86400_000)) : 0;
    return {
      id: Number(r.id),
      // 设备名不编型号：UA 里没有「MacBook Pro」这种信息，只有系统
      name: info.os === '未知' ? '未识别设备' : info.os,
      os: info.os,
      browser: info.browser,
      // 没有 GeoIP，城市一律留空
      city: '',
      ip: String(r.ip || ''),
      lastAt: dayAgoText(r.last_used_at || r.created_at),
      current: !!cur && String(r.token_hash) === cur,
      idleDays: left,
      expiresAt: String(r.expires_at || '').slice(0, 10),
    };
  });
}

/** 撤销一台。传 currentToken 时同时告诉调用方「撤的是不是自己这台」 */
export async function revoke(uid: number, id: number, currentToken = ''): Promise<{ ok: boolean; msg: string; isCurrent: boolean }> {
  const uidN = Number(uid);
  const idN = Number(id);
  if (!Number.isInteger(idN) || idN <= 0) return { ok: false, msg: '设备不存在', isCurrent: false };
  const rows = await query<any>(
    `SELECT id, token_hash, revoked_at FROM ${table('trusted_device')} WHERE id = ? AND uid = ? LIMIT 1`,
    [idN, uidN],
  ).catch(() => [] as any[]);
  const row = rows[0];
  if (!row) return { ok: false, msg: '设备不存在，可能已经撤销', isCurrent: false };
  const isCurrent = !!currentToken && String(row.token_hash) === hashToken(currentToken);
  if (row.revoked_at) return { ok: true, msg: '这台设备已经撤销了', isCurrent };
  await query(`UPDATE ${table('trusted_device')} SET revoked_at = ? WHERE id = ?`, [fmtDateTime(), idN]);
  return { ok: true, msg: '已撤销这台设备的信任', isCurrent };
}

/** 全部撤销。改密、关闭 2FA、重置他人密码时调用——那几种情况下旧信任票都不该活着 */
export async function revokeAll(uid: number): Promise<number> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) return 0;
  const r: any = await query(
    `UPDATE ${table('trusted_device')} SET revoked_at = ?
      WHERE uid = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`,
    [fmtDateTime(), id, fmtDateTime()],
  ).catch(() => null);
  return Number(r?.affectedRows ?? r?.changes ?? 0);
}

let lastPrune = 0;

/** 清理 90 天前就失效的记录；每小时最多一次 */
export async function prune(): Promise<void> {
  if (Date.now() - lastPrune < 3600_000) return;
  lastPrune = Date.now();
  const old = fmtDateTime(new Date(Date.now() - 90 * 86400_000));
  await query(
    `DELETE FROM ${table('trusted_device')} WHERE (expires_at IS NOT NULL AND expires_at < ?) OR (revoked_at IS NOT NULL AND revoked_at < ?)`,
    [old, old],
  ).catch(() => undefined);
}

export { COOKIE_NAME };
