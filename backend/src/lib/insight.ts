import { query, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { listVisibleAccounts, getEffectivePermissions } from './accounts/visibility.js';

/**
 * 资产图谱与风险待办共用的可见范围数据加载。
 *
 * 两张页都是「只看当前用户能看到的链」：
 *   - 管理员：共享账户 + 自己名下的私有账户
 *   - 普通用户：自己的私有账户 + 显式授权的域名
 * 任何一张表都不能绕过这层过滤，否则图谱会把他人私有账户的名字画出来。
 */

const MAX_ROWS = 500;

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function placeholders(list: any[]): string {
  return list.map(() => '?').join(',');
}

export interface InsightCert {
  id: number;
  aid: number;
  status: number;
  expiretime: string;
  issuer: string;
  keytype: string;
  keysize: string;
  isauto: number;
  error: string;
  addtime: string;
  updatetime: string;
  domains: string[];
}

export interface InsightDeploy {
  id: number;
  aid: number;
  oid: number;
  status: number;
  active: number;
  lasttime: string;
  error: string;
}

export interface InsightCred {
  id: number;
  name: string;
  type: string;
  typename: string;
  owner: string;
  status: number;
  expireAt: string;
  verifyOk: boolean;
  verifiedAt: string;
}

export interface InsightScope {
  admin: boolean;
  domains: any[];
  certs: InsightCert[];
  tasks: InsightDeploy[];
  creds: InsightCred[];
  truncated: boolean;
}

export async function loadInsightScope(user: any): Promise<InsightScope> {
  const admin = checkLevel(user, 2);

  // ---- 域名：可见 DNS 账户下的域名 + 普通用户显式授权的域名 ----
  const dnsAccounts = await listVisibleAccounts('account', user, ['id']);
  const dnsIds = dnsAccounts.map((r: any) => Number(r.id)).filter((n: number) => n > 0);
  const clauses: string[] = [];
  const params: any[] = [];
  if (dnsIds.length) {
    clauses.push(`aid IN (${placeholders(dnsIds)})`);
    params.push(...dnsIds);
  }
  if (!admin) {
    const perms = await getEffectivePermissions(user);
    const names = [...new Set(
      perms
        .map((p) => String(p?.domain || '').trim().toLowerCase().replace(/\.$/, ''))
        .filter(Boolean),
    )];
    if (names.length) {
      clauses.push(`LOWER(name) IN (${placeholders(names)})`);
      params.push(...names);
    }
  }
  let domains: any[] = [];
  if (clauses.length) {
    domains = await query(
      `SELECT id, aid, cid, name, recordcount, checkstatus, expiretime, remark
         FROM ${table('domain')} WHERE ${clauses.join(' OR ')} ORDER BY id DESC LIMIT ?`,
      [...params, MAX_ROWS + 1],
    );
  }
  let truncated = domains.length > MAX_ROWS;
  if (truncated) domains = domains.slice(0, MAX_ROWS);

  const categories = await query(`SELECT id, name FROM ${table('domain_category')}`).catch(() => []);
  const catMap = new Map<number, string>();
  for (const c of categories as any[]) catMap.set(Number(c.id), String(c.name || ''));

  // ---- 证书账户（含部署账户）：与凭据中心同一套可见性 ----
  const certAccounts = await listVisibleAccounts('cert_account', user, [
    'id',
    'type',
    'name',
    'deploy',
    'visibility',
    'owner_uid',
    'addtime',
  ]);
  const certAcctIds = certAccounts.map((a: any) => Number(a.id)).filter((n: number) => n > 0);

  // ---- 证书订单：aid 指向可见证书账户；aid=0 的手工证书仅管理员可见 ----
  let certs: any[] = [];
  const certClauses: string[] = [];
  const certParams: any[] = [];
  if (certAcctIds.length) {
    certClauses.push(`aid IN (${placeholders(certAcctIds)})`);
    certParams.push(...certAcctIds);
  }
  if (admin) certClauses.push('aid = 0');
  if (certClauses.length) {
    certs = await query(
      `SELECT id, aid, status, expiretime, issuer, keytype, keysize, isauto, error, addtime, updatetime
         FROM ${table('cert_order')} WHERE ${certClauses.join(' OR ')} ORDER BY id DESC LIMIT ?`,
      [...certParams, MAX_ROWS + 1],
    );
  }
  if (certs.length > MAX_ROWS) {
    certs = certs.slice(0, MAX_ROWS);
    truncated = true;
  }
  const certIds = certs.map((c: any) => Number(c.id));
  const domainMap = new Map<number, string[]>();
  for (const part of chunk(certIds, 200)) {
    if (!part.length) continue;
    const rows = await query(
      `SELECT oid, domain FROM ${table('cert_domain')} WHERE oid IN (${placeholders(part)}) ORDER BY sort ASC, id ASC`,
      part,
    );
    for (const r of rows as any[]) {
      const oid = Number(r.oid);
      if (!domainMap.has(oid)) domainMap.set(oid, []);
      domainMap.get(oid)!.push(String(r.domain || ''));
    }
  }
  const certList: InsightCert[] = (certs as any[]).map((c) => ({
    id: Number(c.id),
    aid: Number(c.aid || 0),
    status: Number(c.status || 0),
    expiretime: String(c.expiretime || ''),
    issuer: String(c.issuer || ''),
    keytype: String(c.keytype || ''),
    keysize: String(c.keysize || ''),
    isauto: Number(c.isauto || 0),
    error: String(c.error || ''),
    addtime: String(c.addtime || ''),
    updatetime: String(c.updatetime || ''),
    domains: domainMap.get(Number(c.id)) || [],
  }));

  // ---- 部署任务：只保留证书订单同样可见的任务 ----
  const visibleOrderIds = new Set(certList.map((c) => c.id));
  const deployAcctIds = certAccounts.filter((a: any) => Number(a.deploy) === 1).map((a: any) => Number(a.id));
  let tasks: InsightDeploy[] = [];
  if (deployAcctIds.length) {
    const rows = await query(
      `SELECT id, aid, oid, status, active, lasttime, error
         FROM ${table('cert_deploy')} WHERE aid IN (${placeholders(deployAcctIds)}) ORDER BY id DESC LIMIT ?`,
      [...deployAcctIds, MAX_ROWS + 1],
    );
    if (rows.length > MAX_ROWS) truncated = true;
    tasks = (rows as any[])
      .filter((t) => visibleOrderIds.has(Number(t.oid)))
      .slice(0, MAX_ROWS)
      .map((t) => ({
        id: Number(t.id),
        aid: Number(t.aid || 0),
        oid: Number(t.oid || 0),
        status: Number(t.status || 0),
        active: Number(t.active || 0),
        lasttime: String(t.lasttime || ''),
        error: String(t.error || ''),
      }));
  }

  // ---- 部署账户：只放 deploy=1 的凭据，状态取 deploy_account_meta ----
  const deployAccounts = certAccounts.filter((a: any) => Number(a.deploy) === 1);
  const credIds = deployAccounts.map((a: any) => Number(a.id));
  const metaMap = new Map<number, any>();
  for (const part of chunk(credIds, 200)) {
    if (!part.length) continue;
    const rows = await query(
      `SELECT acc_id, status, expire_at, verified_at, verify_ok FROM ${table('deploy_account_meta')} WHERE acc_id IN (${placeholders(part)})`,
      part,
    );
    for (const r of rows as any[]) metaMap.set(Number(r.acc_id), r);
  }
  const { deployConfig } = await import('./deploy/meta.js');
  const creds: InsightCred[] = deployAccounts.map((a: any) => {
    const m = metaMap.get(Number(a.id));
    return {
      id: Number(a.id),
      name: String(a.name || ''),
      type: String(a.type || ''),
      typename: String(deployConfig[String(a.type || '')]?.name || a.type || ''),
      owner: String(a.owner_uid ? `#${a.owner_uid}` : '共享'),
      // 没有 meta 行的老账户按默认启用、未验证处理
      status: m ? Number(m.status || 0) : 1,
      expireAt: String(m?.expire_at || ''),
      verifyOk: m ? Number(m.verify_ok || 0) === 1 : false,
      verifiedAt: String(m?.verified_at || ''),
    };
  });

  return {
    admin,
    domains: (domains as any[]).map((d) => ({ ...d, category: catMap.get(Number(d.cid)) || '' })),
    certs: certList,
    tasks,
    creds,
    truncated,
  };
}

/** 今天零点（本地时区）到今天相差的天数；负数表示已过期 */
export function daysUntil(dateLike: string, now = new Date()): number | null {
  const raw = String(dateLike || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split('-').map(Number);
  const target = new Date(y, m - 1, d).getTime();
  if (Number.isNaN(target)) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / 86400000);
}
