import { query, queryOne, table } from '../../db.js';
import { checkLevel, getUserPermissions, matchPermission, onPermissionInvalidated, type SubPermission } from '../../auth.js';
import { domainNameNorm } from '../domainNorm.js';

const OWNED_DOMAINS_TTL_MS = 5000;
const OWNED_DOMAINS_MAX = 2000;
const ownedDomainsCache = new Map<number, { at: number; rows: any[] }>();

function pruneOwnedDomainsCache(): void {
  if (ownedDomainsCache.size <= OWNED_DOMAINS_MAX) return;
  const now = Date.now();
  for (const [uid, item] of ownedDomainsCache) {
    if (now - item.at > OWNED_DOMAINS_TTL_MS) ownedDomainsCache.delete(uid);
  }
  while (ownedDomainsCache.size > OWNED_DOMAINS_MAX) {
    const oldest = ownedDomainsCache.keys().next().value;
    if (oldest === undefined) break;
    ownedDomainsCache.delete(oldest);
  }
}

onPermissionInvalidated((uid) => {
  if (uid === undefined) ownedDomainsCache.clear();
  else ownedDomainsCache.delete(uid);
});

async function getOwnedPrivateDomains(uid: number): Promise<any[]> {
  const hit = ownedDomainsCache.get(uid);
  if (hit && Date.now() - hit.at < OWNED_DOMAINS_TTL_MS) return hit.rows;
  const rows = await query(
    `SELECT D.id, D.aid, D.name FROM ${table('domain')} D
       JOIN ${table('account')} A ON D.aid = A.id
      WHERE A.visibility = 'private' AND A.owner_uid = ?`,
    [uid],
  );
  ownedDomainsCache.set(uid, { at: Date.now(), rows });
  pruneOwnedDomainsCache();
  return rows;
}

export type AccountTable = 'account' | 'cdn_account' | 'cert_account';

/** 旧版域名快捷登录只允许访问签名指定的那一个域名，即使该域名属于他人的私有账户 */
export function isLegacyDomainSessionFor(user: any, domainId: any): boolean {
  const did = Number(domainId);
  if (!Number.isInteger(did) || did <= 0) return false;
  if (!user?.legacy_domain) return false;
  return Number(user?.legacy_domain_id || 0) === did;
}

/**
 * 用户直传 aid 的入口必须走可见性校验：
 * - private：仅所有者可见
 * - shared：仅管理员可见
 * 越权一律返回 null（路由层统一 404，避免泄露存在性）
 */
export async function getVisibleAccount(t: AccountTable, aid: number, user: any): Promise<any | null> {
  if (!Number.isFinite(aid) || aid <= 0) return null;
  const row: any = await queryOne(`SELECT * FROM ${table(t)} WHERE id = ?`, [aid]);
  if (!row) return null;
  if (row.visibility === 'private') {
    return Number(row.owner_uid) === Number(user?.uid) ? row : null;
  }
  return checkLevel(user, 2) ? row : null;
}

/**
 * 普通用户的有效权限 = 显式子域名授权 + 自己私有 DNS 账户下的域名（隐式整域名可写）。
 * 私有账户既然允许普通用户创建，所有者就应能完成域名接入、记录写入、到期更新和检测任务。
 */
export async function getEffectivePermissions(user: any): Promise<SubPermission[]> {
  // 旧版域名快捷登录：只授予该域名整域名权限，绝不回落到用户级授权。
  // 只读标记来自签发时写入令牌的授权快照（lro），不能由客户端或会话内容改写。
  if (user?.legacy_domain) {
    const legacyId = Number(user.legacy_domain_id || 0);
    return [
      {
        domain: String(user.legacy_domain),
        sub: null,
        readonly: Number(user.legacy_domain_readonly || 0) === 1 ? 1 : 0,
        expiretime: null,
        ...(Number.isInteger(legacyId) && legacyId > 0 ? { domainId: legacyId } : {}),
      },
    ];
  }
  if (!user?.uid) return [];
  const perms = await getUserPermissions(Number(user.uid));
  if (checkLevel(user, 2)) return perms;
  const owned = await getOwnedPrivateDomains(Number(user.uid));
  const seen = new Set<string>();
  for (const r of owned) {
    const name = String(r.name || '').trim().toLowerCase().replace(/\.$/, '');
    const aid = Number(r.aid);
    const domainId = Number(r.id);
    if (!name) continue;
    const key = `${aid}:${domainId}:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    perms.push({ domain: name, sub: null, readonly: 0, expiretime: null, aid, domainId });
  }
  return perms;
}

/**
 * 把「当前用户可见的域名」翻译成 SQL 条件，供仪表盘、图谱、风险待办等聚合查询复用。
 * 与 getEffectivePermissions 保持同一口径：
 *   - 管理员：共享账户 + 自己名下的私有账户
 *   - 普通用户：自己的私有账户 + 显式授权域名；显式授权按 aid/domainId 收紧，
 *     不能因为同名就把其他账户的域名带出来
 *   - 旧版域名快捷登录：仅该 domainId
 */
export async function visibleDomainCondition(
  user: any,
  domainAlias = 'D',
  accountAlias = 'A',
  perms?: SubPermission[],
): Promise<{ sql: string; params: any[] }> {
  const uid = Number(user?.uid || 0);
  const admin = checkLevel(user, 2);
  const clauses: string[] = [];
  const params: any[] = [];
  const accountGuard = `(${accountAlias}.visibility IS NULL OR ${accountAlias}.visibility <> 'private' OR ${accountAlias}.owner_uid = ?)`;

  if (admin) {
    clauses.push(accountGuard);
    params.push(uid);
  } else {
    clauses.push(`${domainAlias}.aid IN (SELECT id FROM ${table('account')} WHERE visibility = 'private' AND owner_uid = ?)`);
    params.push(uid);
    const effectivePerms = perms ?? await getEffectivePermissions(user);
    const seen = new Set<string>();
    for (const p of effectivePerms) {
      const name = String(p?.domain || '').trim().toLowerCase().replace(/\.$/, '');
      if (!name) continue;
      const parts: string[] = [`${domainNameNorm(domainAlias)} = ?`];
      const vals: any[] = [name];
      const aid = Number((p as any).aid || 0);
      const domainId = Number((p as any).domainId || 0);
      if (aid > 0) {
        parts.push(`${domainAlias}.aid = ?`);
        vals.push(aid);
      }
      if (domainId > 0) {
        parts.push(`${domainAlias}.id = ?`);
        vals.push(domainId);
      }
      if (!isLegacyDomainSessionFor(user, domainId)) {
        parts.push(accountGuard);
        vals.push(uid);
      }
      const key = parts.join(' AND ') + JSON.stringify(vals);
      if (seen.has(key)) continue;
      seen.add(key);
      clauses.push(`(${parts.join(' AND ')})`);
      params.push(...vals);
    }
  }

  return { sql: clauses.length ? `(${clauses.join(' OR ')})` : '(1 = 0)', params };
}

/** 证书订单越权守卫：订单归属账户对当前用户不可见时按不存在处理 */
export async function canAccessCertOrder(orderId: number, user: any): Promise<boolean> {
  const row: any = await queryOne(`SELECT aid FROM ${table('cert_order')} WHERE id = ?`, [Number(orderId)]);
  if (!row) return false;
  // aid=0 为手工上传证书，缺少上传者字段，按站点资产仅管理员可读
  if (!Number(row.aid)) return checkLevel(user, 2);
  return !!(await getVisibleAccount('cert_account', Number(row.aid), user));
}

/**
 * 返回用户对域名的有效访问级别：0=可写、1=只读、-1=无权限。
 * 私有账户仅所有者可写；共享账户必须按域名授权判断，不能因为账户是共享的就直接放行。
 */
export async function getDomainAccessLevel(domainId: number, user: any): Promise<number> {
  const did = Number(domainId);
  if (!Number.isInteger(did) || did <= 0) return -1;
  if (isLegacyDomainSessionFor(user, did)) return Number(user?.legacy_domain_readonly || 0) === 1 ? 1 : 0;
  const row: any = await queryOne(
    `SELECT D.id, D.aid, D.name, A.visibility, A.owner_uid
       FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id
      WHERE D.id = ?`,
    [did],
  );
  if (!row) return -1;
  if (row.visibility === 'private') return Number(row.owner_uid) === Number(user?.uid) ? 0 : -1;
  if (checkLevel(user, 2)) return 0;
  const perms = await getEffectivePermissions(user);
  return matchPermission(perms, String(row.name || ''), '@', { id: Number(row.id), aid: Number(row.aid), domainId: Number(row.id) });
}

/** 域名是否可以由该用户读取/操作；共享账户沿用域名授权（只读授权也返回 true）。 */
export async function canAccessDomainAccount(domainId: number, user: any): Promise<boolean> {
  return (await getDomainAccessLevel(domainId, user)) >= 0;
}

/** 域名是否可以由该用户写入（新增/修改/删除解析、执行任务等）。 */
export async function canWriteDomainAccount(domainId: number, user: any): Promise<boolean> {
  return (await getDomainAccessLevel(domainId, user)) === 0;
}

/**
 * 列表：管理员看共享 + 自己的私有；普通用户只看自己的私有。
 * columns 用于只要 ID/名称的调用方，避免把 config 密文等宽列读进内存。
 */
export async function listVisibleAccounts(
  t: AccountTable,
  user: any,
  columns: string[] = ['*'],
): Promise<any[]> {
  const cols = columns.includes('*') ? '*' : columns.map((c) => String(c)).filter((c) => /^[A-Za-z0-9_]+$/.test(c)).join(', ');
  if (!cols) throw new Error('账户查询列不能为空');
  if (checkLevel(user, 2)) {
    return query(
      `SELECT ${cols} FROM ${table(t)}
       WHERE visibility = 'shared' OR (visibility = 'private' AND owner_uid = ?)
       ORDER BY id DESC`,
      [user.uid],
    );
  }
  return query(`SELECT ${cols} FROM ${table(t)} WHERE visibility = 'private' AND owner_uid = ? ORDER BY id DESC`, [user.uid]);
}

/** 他人私有账户在列表里只显示占位名，绝不回显用户起的名称 */
export function maskAccountLabel(row: any, viewer: any): string {
  if (!row) return '—';
  if (row.visibility === 'private' && Number(row.owner_uid) !== Number(viewer?.uid)) return '个人账户';
  return String(row.name || '—');
}
