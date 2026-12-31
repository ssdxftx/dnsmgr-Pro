import { query, queryOne, table } from '../../db.js';
import { checkLevel } from '../../auth.js';
import { normalizeHost } from './switchRoute.js';

export type CdnAccess = 'admin' | 'owner' | 'write' | 'readonly';

export interface CdnPermission {
  id: number;
  uid: number;
  aid: number;
  domain: string;
  include_sub: number;
  readonly: number;
  expiretime?: string | null;
}

const CACHE_TTL_MS = 5000;
const permsCache = new Map<number, { at: number; rows: CdnPermission[] }>();

export function normalizeCdnHost(value: unknown): string {
  return normalizeHost(value);
}

export function invalidateCdnPermissions(uid: number): void {
  permsCache.delete(Number(uid));
}

export function invalidateAllCdnPermissions(): void {
  permsCache.clear();
}

export async function getCdnPermissions(uid: number): Promise<CdnPermission[]> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) return [];
  const hit = permsCache.get(id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rows.slice();
  const rows = await query<CdnPermission>(
    `SELECT id, uid, aid, domain, include_sub, readonly, expiretime
       FROM ${table('cdn_permission')}
      WHERE uid = ? AND (expiretime IS NULL OR expiretime > NOW())`,
    [id],
  );
  permsCache.set(id, { at: Date.now(), rows });
  if (permsCache.size > 5000) {
    const now = Date.now();
    for (const [key, item] of permsCache) if (now - item.at > CACHE_TTL_MS) permsCache.delete(key);
  }
  return rows.slice();
}

export function cdnHostMatches(grant: Pick<CdnPermission, 'domain' | 'include_sub'>, host: unknown): boolean {
  const h = normalizeCdnHost(host);
  const d = normalizeCdnHost(grant.domain);
  if (!h || !d) return false;
  if (h === d) return true;
  return Number(grant.include_sub) === 1 && h.endsWith('.' + d);
}

function pickGrant(
  perms: CdnPermission[],
  host: unknown,
  aid: number,
): { grant: CdnPermission; access: 'write' | 'readonly' } | null {
  let write: CdnPermission | null = null;
  let read: CdnPermission | null = null;
  for (const p of perms) {
    const scope = Number(p.aid || 0);
    if (scope > 0 && scope !== Number(aid)) continue;
    if (!cdnHostMatches(p, host)) continue;
    if (Number(p.readonly) === 1) {
      if (!read || String(p.domain).length > String(read.domain).length) read = p;
    } else if (!write || String(p.domain).length > String(write.domain).length) {
      write = p;
    }
  }
  const grant = write || read;
  if (!grant) return null;
  return { grant, access: write ? 'write' : 'readonly' };
}

export function isCdnWriteAccess(access: CdnAccess | null | undefined): boolean {
  return access === 'admin' || access === 'owner' || access === 'write';
}

export function cdnAccessForName(
  user: any,
  account: any,
  name: unknown,
  perms: CdnPermission[],
): CdnAccess | null {
  if (!account) return null;
  // 私有账户始终只对所有者开放，管理员也不能借账户 ID 使用他人保险库凭据。
  if (account.visibility === 'private') {
    return Number(account.owner_uid) === Number(user?.uid) ? 'owner' : null;
  }
  if (checkLevel(user, 2)) return 'admin';
  return pickGrant(perms, name, Number(account.id))?.access || null;
}

export async function resolveCdnDomainAccess(
  user: any,
  row: { id?: number; aid: number; name: string },
  account?: any,
): Promise<CdnAccess | null> {
  const acct = account || (await queryOne(`SELECT * FROM ${table('cdn_account')} WHERE id = ?`, [Number(row.aid)]));
  if (!acct) return null;
  if (acct.visibility === 'private') {
    return Number(acct.owner_uid) === Number(user?.uid) ? 'owner' : null;
  }
  if (checkLevel(user, 2)) return 'admin';
  const perms = await getCdnPermissions(Number(user?.uid || 0));
  return cdnAccessForName(user, acct, row.name, perms);
}

export async function resolveCdnCreationAccess(user: any, aid: number, name: string): Promise<CdnAccess | null> {
  const acct = await queryOne(`SELECT * FROM ${table('cdn_account')} WHERE id = ?`, [Number(aid)]);
  if (!acct) return null;
  if (acct.visibility === 'private') {
    return Number(acct.owner_uid) === Number(user?.uid) ? 'owner' : null;
  }
  if (checkLevel(user, 2)) return 'admin';
  const perms = await getCdnPermissions(Number(user?.uid || 0));
  return cdnAccessForName(user, acct, name, perms);
}

/**
 * 站点级接口的账户访问级别。
 * 账户级接口仍只对管理员/私有账户所有者开放；站点级接口允许共享账户的域名授权，
 * 但必须覆盖该 zone 下的全部加速域名，避免借站点接口越过域名级最小权限。
 */
export async function resolveCdnZoneAccess(
  user: any,
  account: any,
  zoneId: string,
  /** 调用方手里已有该 zone 的域名列表时直接传入，避免每个 zone 再查一次库（N+1） */
  presetDomains?: Array<{ id?: number; aid?: number; name: string }>,
): Promise<CdnAccess | null> {
  if (!account || !zoneId) return null;
  if (account.visibility === 'private') {
    return Number(account.owner_uid) === Number(user?.uid) ? 'owner' : null;
  }
  if (checkLevel(user, 2)) return 'admin';
  const rows: any[] = presetDomains?.length
    ? presetDomains
    : await query(
        `SELECT id, aid, name FROM ${table('cdn_domain')} WHERE aid = ? AND zone_id = ?`,
        [Number(account.id), zoneId],
      );
  if (!rows.length) return null;
  const accesses = await Promise.all(rows.map((row) => resolveCdnDomainAccess(user, row, account)));
  if (accesses.some((access) => !access)) return null;
  // 站点级写操作会作用于 zone 下全部域名，只要有一个域名只读就整体降级为只读。
  return accesses.every((access) => isCdnWriteAccess(access)) ? 'write' : 'readonly';
}

export async function canReadCdnAccount(user: any, account: any): Promise<boolean> {
  if (!account) return false;
  if (account.visibility === 'private') return Number(account.owner_uid) === Number(user?.uid);
  if (checkLevel(user, 2)) return true;
  const perms = await getCdnPermissions(Number(user?.uid || 0));
  return perms.some((p) => Number(p.aid || 0) === 0 || Number(p.aid) === Number(account.id));
}

export async function listCdnAccountsForUser(
  user: any,
  columns: string[] = ['*'],
): Promise<any[]> {
  const cols = columns.includes('*')
    ? '*'
    : columns.map((c) => String(c)).filter((c) => /^[A-Za-z0-9_]+$/.test(c)).join(', ');
  if (!cols) throw new Error('CDN 账户查询列不能为空');
  if (checkLevel(user, 2)) {
    return query(
      `SELECT ${cols} FROM ${table('cdn_account')}
        WHERE visibility = 'shared' OR (visibility = 'private' AND owner_uid = ?)
        ORDER BY id DESC`,
      [user.uid],
    );
  }
  const perms = await getCdnPermissions(Number(user?.uid || 0));
  const allShared = perms.some((p) => Number(p.aid || 0) === 0);
  const aids = [...new Set(perms.map((p) => Number(p.aid || 0)).filter((n) => n > 0))];
  const conds: string[] = [`(visibility = 'private' AND owner_uid = ?)`];
  const params: any[] = [Number(user?.uid || 0)];
  if (allShared) conds.push(`visibility = 'shared'`);
  if (aids.length) {
    conds.push(`(visibility = 'shared' AND id IN (${aids.map(() => '?').join(',')}))`);
    params.push(...aids);
  }
  return query(`SELECT ${cols} FROM ${table('cdn_account')} WHERE ${conds.join(' OR ')} ORDER BY id DESC`, params);
}

function escapeLikeTerm(value: string): string {
  return value.replace(/[!%_]/g, '!$&');
}

/**
 * 返回可直接拼进 cdn_domain 单表查询的 WHERE 片段。
 * 管理员看全部共享账户和自己的私有账户；普通用户只包含自己的私有账户和授权覆盖的共享账户。
 * 私有账户始终只对所有者可见，管理员也不能通过列表读到他人私有账户下的域名。
 */
export async function cdnDomainFilter(user: any): Promise<{ sql: string; params: any[] }> {
  if (checkLevel(user, 2)) {
    return {
      sql: `aid IN (SELECT id FROM ${table('cdn_account')} WHERE visibility = 'shared' OR (visibility = 'private' AND owner_uid = ?))`,
      params: [Number(user?.uid || 0)],
    };
  }
  const uid = Number(user?.uid || 0);
  const perms = await getCdnPermissions(uid);
  const shared = `aid IN (SELECT id FROM ${table('cdn_account')} WHERE visibility = 'shared')`;
  const parts: string[] = [`aid IN (SELECT id FROM ${table('cdn_account')} WHERE visibility = 'private' AND owner_uid = ?)`];
  const params: any[] = [uid];
  for (const p of perms) {
    const domain = normalizeCdnHost(p.domain);
    if (!domain) continue;
    const nameConds = ['LOWER(name) = ?'];
    const nameParams: any[] = [domain];
    if (Number(p.include_sub) === 1) {
      nameConds.push(`LOWER(name) LIKE ? ESCAPE '!'`);
      nameParams.push('%.' + escapeLikeTerm(domain));
    }
    const scope = Number(p.aid || 0);
    if (scope > 0) {
      parts.push(`(${shared} AND aid = ? AND (${nameConds.join(' OR ')}))`);
      params.push(scope, ...nameParams);
    } else {
      parts.push(`(${shared} AND (${nameConds.join(' OR ')}))`);
      params.push(...nameParams);
    }
  }
  return { sql: `(${parts.join(' OR ')})`, params };
}
