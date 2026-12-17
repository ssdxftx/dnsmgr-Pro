// 会话表：让「退出其他会话」真的能只退出那一台。
//
// 在这张表之前，登录态只有一个无状态 JWT，服务端不知道签发过哪些令牌。
// 后果很具体：怀疑密码泄露时，用户唯一能做的动作是「退出全部设备」，
// 代价是自己也被踢下线、还得重输密码。有了这张表才能只掐掉不认得的那台。
//
// 表里只存 jti，不存令牌本体——库被拖走也无法据此伪造会话。
//
// 一条已知边界：本版之前签发的令牌不在表里，撤不掉；退出全部设备与改密
// 仍靠自增 user.token_version 兜底（那是全量失效，不依赖这张表）。
// 「退出其他会话」没有兜底手段，所以它只对表里有的会话生效，接口会把
// 实际撤掉的条数返回给前端，不假装撤干净了。

import { query, table } from '../../db.js';
import { fmtDateTime } from '../util.js';
import { revokeTokens } from './revocation.js';
import { uaInfo } from './ua.js';

/** 会话里最近活跃时间的写库节流：每会话每 60 秒最多一次 UPDATE */
const TOUCH_TTL_MS = 60_000;
const touchCache = new Map<string, number>();

/** 撤销原因。落库而不是只写日志：事后要能回答「这台是怎么掉的」 */
export type RevokeBy = 'logout' | 'self' | 'others' | 'password' | 'version' | 'admin';

export interface SessionView {
  id: number;
  device: string;
  browser: string;
  city: string;
  ip: string;
  lastAt: string;
  createdAt: string;
  current: boolean;
  suspect: boolean;
  /** 为什么标可疑。'' 表示没标，前端据此决定要不要显示 chip */
  suspectReason: 'new-ip' | 'new-device' | '';
}

let warned = false;

function warnOnce(e: any): void {
  if (warned) return;
  warned = true;
  // 会话表写不进去不该阻断登录（登录本身已经成功了），但必须留痕迹：
  // 连续失败意味着迁移没跑，安全页会一直空着。
  console.error('[session] 会话表写入失败，安全页将缺少会话记录:', e?.message || e);
}

function toDate(v: any): number {
  if (!v) return 0;
  if (v instanceof Date) return v.getTime();
  const t = new Date(String(v).replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** 相对时间：安全页读的是「多久没动静」，不是精确到秒的时间戳 */
function agoText(v: any): string {
  const t = toDate(v);
  if (!t) return '';
  const min = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.round(hour / 24);
  if (day < 30) return `${day} 天前`;
  return String(v).slice(5, 10);
}

/**
 * 记一个会话。
 *
 * uid <= 0 直接忽略：旧版域名快捷登录的 uid 是 -did，那是按域名签发的临时
 * 链接，不属于「我的账号」，混进来会让安全页出现一条自己认不出的记录。
 */
export async function openSession(input: {
  sid: string;
  uid: number;
  ip?: string;
  ua?: string;
  expireAt?: Date;
}): Promise<void> {
  const sid = String(input.sid || '').trim();
  const uid = Number(input.uid || 0);
  if (!sid || uid <= 0) return;
  const now = fmtDateTime();
  const exp =
    input.expireAt && input.expireAt.getTime() > Date.now() ? fmtDateTime(input.expireAt) : null;
  try {
    await query(
      `INSERT INTO ${table('user_session')} (sid, uid, ip, ua, created_at, last_at, expire_at, revoked_at, revoke_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '')
       ON DUPLICATE KEY UPDATE last_at = VALUES(last_at), expire_at = VALUES(expire_at)`,
      [sid, uid, String(input.ip || '').slice(0, 64), String(input.ua || '').slice(0, 255), now, now, exp],
    );
    touchCache.set(sid, Date.now());
  } catch (e: any) {
    warnOnce(e);
  }
}

/**
 * 更新最近活跃时间。
 *
 * 每个 API 请求都写一次会把这张表变成写热点（一次页面加载就是几十行 UPDATE），
 * 所以按会话节流 60 秒。「最后活跃」差一分钟不影响任何判断——
 * 它不是审计日志，登录历史在 audit_log 里。
 */
export async function touchSession(sid: string, uid: number): Promise<void> {
  const id = String(sid || '').trim();
  const u = Number(uid || 0);
  if (!id || u <= 0) return;
  const last = touchCache.get(id) || 0;
  if (Date.now() - last < TOUCH_TTL_MS) return;
  touchCache.set(id, Date.now());
  if (touchCache.size > 5000) {
    const now = Date.now();
    for (const [k, v] of touchCache) if (now - v > TOUCH_TTL_MS) touchCache.delete(k);
  }
  try {
    await query(
      `UPDATE ${table('user_session')} SET last_at = ? WHERE sid = ? AND uid = ? AND revoked_at IS NULL`,
      [fmtDateTime(), id, u],
    );
  } catch (e: any) {
    warnOnce(e);
  }
}

/**
 * 撤销一个会话。
 *
 * 吊销表照样写：会话行只是「看得见」，真正让令牌失效的是 token_revocation。
 * 两处都写是因为它们回答不同问题——表答「谁还在登录」，吊销表答「这个令牌还能不能用」。
 */
export async function closeSession(sid: string, uid: number, by: RevokeBy): Promise<boolean> {
  const id = String(sid || '').trim();
  const u = Number(uid || 0);
  if (!id) return false;
  const now = fmtDateTime();
  let changed = false;
  try {
    await query(
      `UPDATE ${table('user_session')} SET revoked_at = ?, revoke_by = ?
        WHERE sid = ? AND revoked_at IS NULL`,
      [now, by, id],
    );
    changed = true;
  } catch (e: any) {
    warnOnce(e);
  }
  touchCache.delete(id);
  // 过期时间未知时按 30 天兜底，宁可多留一条吊销记录，也不要让令牌复活
  await revokeTokens([{ jti: id, uid: u }]).catch(() => undefined);
  return changed;
}

/** 按自增 id 撤销，并校验归属：别人的会话 id 不能拿来撤 */
export async function closeSessionById(
  id: number,
  uid: number,
  currentSid: string,
  by: RevokeBy,
): Promise<{ ok: boolean; msg: string; sid?: string }> {
  const sid = Number(id);
  if (!Number.isInteger(sid) || sid <= 0) return { ok: false, msg: '会话不存在' };
  const row = (
    await query<any>(
      `SELECT sid, uid, revoked_at FROM ${table('user_session')} WHERE id = ? LIMIT 1`,
      [sid],
    ).catch(() => [])
  )[0];
  if (!row) return { ok: false, msg: '会话不存在，可能已经退出' };
  if (Number(row.uid) !== Number(uid)) return { ok: false, msg: '会话不存在，可能已经退出' };
  if (String(row.sid) === String(currentSid || '')) {
    return { ok: false, msg: '这是当前会话，请用「退出登录」' };
  }
  if (row.revoked_at) return { ok: true, msg: '这个会话已经退出了' };
  await closeSession(String(row.sid), uid, by);
  return { ok: true, msg: '已退出该会话', sid: String(row.sid) };
}

/**
 * 撤销某个用户的其他会话（保留 exceptSid）。
 *
 * 返回真正撤掉的条数，前端据此说话。表里没有的旧令牌撤不掉，
 * 这种情况不能报「全部退出成功」。
 */
export async function closeUserSessions(
  uid: number,
  by: RevokeBy,
  exceptSid?: string,
): Promise<number> {
  const u = Number(uid || 0);
  if (u <= 0) return 0;
  const keep = String(exceptSid || '');
  let rows: any[] = [];
  try {
    rows = await query<any>(
      `SELECT sid FROM ${table('user_session')}
        WHERE uid = ? AND revoked_at IS NULL AND sid <> ?`,
      [u, keep],
    );
  } catch (e: any) {
    warnOnce(e);
    return 0;
  }
  if (!rows.length) return 0;
  const sids = rows.map((r) => String(r.sid));
  const now = fmtDateTime();
  try {
    await query(
      `UPDATE ${table('user_session')} SET revoked_at = ?, revoke_by = ?
        WHERE uid = ? AND revoked_at IS NULL AND sid <> ?`,
      [now, by, u, keep],
    );
  } catch (e: any) {
    warnOnce(e);
  }
  for (const s of sids) touchCache.delete(s);
  await revokeTokens(sids.map((s) => ({ jti: s, uid: u }))).catch(() => undefined);
  return sids.length;
}

/**
 * 列出还在生效的会话。
 *
 * 「值得看一眼」的判据分两级，都在最近 7 天内才算：
 *   · new-ip：这个 IP 从没在这个账号上出现过，且它是该 IP 的唯一会话
 *   · new-device：IP 见过，但这套 UA（系统 + 浏览器）第一次出现
 * 只按 IP 判会把「同一出口换了个浏览器」也算新 IP，而 NAT 后面的办公室全是同一出口；
 * 只按 UA 判又会漏掉「换了网络换了机器但 UA 一样」。两级分开，页面上说的才准确。
 *
 * 不用登录审计来判：审计是异步队列落库的，刚登录那几秒查不到，
 * 会把自己误判成新 IP。
 */
export async function listSessions(uid: number, currentSid: string): Promise<SessionView[]> {
  const u = Number(uid || 0);
  if (u <= 0) return [];
  const now = fmtDateTime();
  const rows = await query<any>(
    `SELECT id, sid, ip, ua, created_at, last_at
       FROM ${table('user_session')}
      WHERE uid = ? AND revoked_at IS NULL AND (expire_at IS NULL OR expire_at > ?)
      ORDER BY last_at DESC, id DESC
      LIMIT 50`,
    [u, now],
  ).catch(() => [] as any[]);
  if (!rows.length) return [];

  const since = fmtDateTime(new Date(Date.now() - 90 * 86400_000));
  // 连已撤销的行一起看：撤销记录同样证明「这个 IP / 这套浏览器以前来过」
  const seen = await query<any>(
    `SELECT ip, ua, created_at FROM ${table('user_session')} WHERE uid = ? AND created_at > ?`,
    [u, since],
  ).catch(() => [] as any[]);
  const ipFirst = new Map<string, number>();
  const ipCount = new Map<string, number>();
  const uaFirst = new Map<string, number>();
  for (const r of seen) {
    const ip = String(r.ip || '');
    const ua = String(r.ua || '');
    const t = toDate(r.created_at);
    const cur = ipFirst.get(ip);
    if (cur === undefined || t < cur) ipFirst.set(ip, t);
    ipCount.set(ip, (ipCount.get(ip) || 0) + 1);
    const cu = uaFirst.get(ua);
    if (cu === undefined || t < cu) uaFirst.set(ua, t);
  }

  const weekAgo = Date.now() - 7 * 86400_000;
  return rows.map((r) => {
    const ip = String(r.ip || '');
    const rawUa = String(r.ua || '');
    const created = toDate(r.created_at);
    const isCurrent = String(r.sid) === String(currentSid || '');
    const near = (t: number) => !!t && !!created && Math.abs(t - created) < 1000;
    const fresh = created > weekAgo;
    let reason: SessionView['suspectReason'] = '';
    if (!isCurrent && fresh) {
      if (near(ipFirst.get(ip) || 0) && (ipCount.get(ip) || 0) <= 1) reason = 'new-ip';
      else if (near(uaFirst.get(rawUa) || 0)) reason = 'new-device';
    }
    // UA 在读的时候解析，不落库：解析规则以后可能改（新增浏览器），
    // 存下来的旧结论不会跟着变，读时算则整页口径永远一致。
    const ua = uaInfo(String(r.ua || ''));
    return {
      id: Number(r.id),
      device: ua.os,
      browser: ua.browser,
      // 没有 GeoIP 库，城市留空。前端显示「未知」，不编一个「上海」
      city: '',
      ip,
      lastAt: agoText(r.last_at),
      createdAt: String(r.created_at || '').slice(0, 16),
      current: isCurrent,
      suspect: reason !== '',
      suspectReason: reason,
    };
  });
}

let lastPrune = 0;

/** 清理已过期或撤销超过 30 天的记录；每小时最多一次 */
export async function pruneSessions(): Promise<void> {
  if (Date.now() - lastPrune < 3600_000) return;
  lastPrune = Date.now();
  const now = fmtDateTime();
  const old = fmtDateTime(new Date(Date.now() - 30 * 86400_000));
  await query(
    `DELETE FROM ${table('user_session')}
      WHERE (expire_at IS NOT NULL AND expire_at < ?) OR (revoked_at IS NOT NULL AND revoked_at < ?)`,
    [now, old],
  ).catch(() => undefined);
}
