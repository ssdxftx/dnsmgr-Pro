import { query, queryOne, table } from '../../db.js';

/**
 * 单会话令牌吊销表。
 * - 登出时写入当前 jti，未过期的令牌立即失效；
 * - 未吊销结果短缓存 1 秒，已吊销结果缓存 60 秒；登出后跨实例最迟 1 秒生效；
 * - 过期记录在写入新吊销项时顺带清理。
 */
const NEGATIVE_TTL_MS = 1000;
const POSITIVE_TTL_MS = 60_000;
const cache = new Map<string, { revoked: boolean; at: number }>();

function ttlFor(revoked: boolean): number {
  return revoked ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS;
}

function prune(): void {
  if (cache.size <= 5000) return;
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > ttlFor(v.revoked)) cache.delete(k);
  while (cache.size > 5000) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export interface RevokeItem {
  jti: string;
  uid: number;
  expireAt?: Date;
}

/**
 * 批量吊销：退出全部设备、改密后清场都是「一次掐掉一串」。
 * 逐条转调 revokeToken 会对同一张表做 N 次清理 DELETE，这里合成一次。
 * 内存缓存照样逐条置位——否则 1 秒的负缓存会让刚撤掉的令牌再活一小会儿。
 */
export async function revokeTokens(items: RevokeItem[]): Promise<void> {
  const rows = (items || [])
    .map((it) => ({ id: String(it.jti || '').trim(), uid: Number(it.uid), expireAt: it.expireAt }))
    .filter((it) => !!it.id);
  if (!rows.length) return;
  const now = Date.now();
  const params: any[] = [];
  const values = rows
    .map((r) => {
      // uid 为负是旧版域名快捷登录（-did），unsigned 列拒收，只作附加信息故归零
      const owner = r.uid > 0 ? r.uid : 0;
      const exp = r.expireAt && r.expireAt.getTime() > now ? r.expireAt : new Date(now + 30 * 86400_000);
      params.push(r.id, owner, exp);
      return '(?, ?, ?, NOW())';
    })
    .join(', ');
  await query(
    `INSERT INTO ${table('token_revocation')} (jti, uid, expire_at, addtime) VALUES ${values}
     ON DUPLICATE KEY UPDATE expire_at = VALUES(expire_at)`,
    params,
  );
  for (const r of rows) cache.set(r.id, { revoked: true, at: now });
  prune();
  await query(`DELETE FROM ${table('token_revocation')} WHERE expire_at < NOW()`).catch(() => undefined);
}

export async function revokeToken(jti: string, uid: number, expireAt?: Date): Promise<void> {
  await revokeTokens([{ jti, uid, expireAt }]);
}

export async function isTokenRevoked(jti: string): Promise<boolean> {
  const id = String(jti || '').trim();
  // 缺少 jti 的旧令牌无法被精确吊销，按已吊销处理（fail-closed）。
  if (!id) return true;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < ttlFor(hit.revoked)) return hit.revoked;
  let row: any;
  try {
    row = await queryOne(`SELECT jti FROM ${table('token_revocation')} WHERE jti = ? LIMIT 1`, [id]);
  } catch (e: any) {
    // 吊销表不可用时不能放行：否则已登出令牌在数据库抖动期间可继续使用。
    console.error('[auth] 吊销状态查询失败，按已吊销处理:', e?.message || e);
    return true;
  }
  const revoked = !!row;
  cache.set(id, { revoked, at: Date.now() });
  prune();
  return revoked;
}
