import { query, table } from '../../db.js';
import { checkLevel, matchPermission } from '../../auth.js';
import { getEffectivePermissions } from '../accounts/visibility.js';
import { normalizeHost } from './switchRoute.js';

export type CdnDnsLinkReason = 'ready' | 'no_matching_domain' | 'no_dns_permission' | 'invalid_did';

export interface CdnDnsLinkResult {
  dnsDomain: any | null;
  recordName: string;
  canWrite: boolean;
  reason: CdnDnsLinkReason;
}

function calcRecordName(accelDomain: string, dnsDomain: string): string {
  const accel = normalizeHost(accelDomain);
  const base = normalizeHost(dnsDomain);
  if (!accel || !base) return '';
  if (accel === base) return '@';
  if (!accel.endsWith('.' + base)) return '';
  return accel.slice(0, -(base.length + 1));
}

async function loadDnsDomain(id: number): Promise<any | null> {
  if (!Number.isFinite(id) || id <= 0) return null;
  const rows: any[] = await query(
    `SELECT D.*, A.visibility AS account_visibility, A.owner_uid AS account_owner
       FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id
      WHERE D.id = ? LIMIT 1`,
    [id],
  );
  return rows[0] || null;
}

async function findBestDnsDomain(user: any, host: string): Promise<any | null> {
  if (!host) return null;
  const rows: any[] = await query(
    `SELECT D.*, A.visibility AS account_visibility, A.owner_uid AS account_owner
       FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id`,
  );
  let best: any = null;
  let bestLen = -1;
  for (const row of rows) {
    // 他人私有 DNS 账户的名称不在 CDN 授权范围内暴露
    if (row.account_visibility === 'private' && Number(row.account_owner) !== Number(user?.uid)) continue;
    const base = normalizeHost(row.name);
    if (!base) continue;
    if (host !== base && !host.endsWith('.' + base)) continue;
    if (base.length > bestLen) {
      best = row;
      bestLen = base.length;
    }
  }
  return best;
}

async function canWriteDns(user: any, dnsDomain: any, recordName: string): Promise<boolean> {
  if (!dnsDomain) return false;
  // 私有 DNS 账户只允许所有者写入，管理员也不能借域名 ID 使用他人云凭据
  if (dnsDomain.account_visibility === 'private' && Number(dnsDomain.account_owner) !== Number(user?.uid)) return false;
  if (checkLevel(user, 2)) return true;
  const perms = await getEffectivePermissions(user);
  return matchPermission(perms, dnsDomain.name, recordName, dnsDomain) === 0;
}

export async function resolveCdnDnsLink(
  user: any,
  cdnName: string,
  preferredDid?: number,
): Promise<CdnDnsLinkResult> {
  const host = normalizeHost(cdnName);
  if (!host) return { dnsDomain: null, recordName: '', canWrite: false, reason: 'no_matching_domain' };

  const did = Number(preferredDid || 0);
  if (did > 0) {
    const explicit = await loadDnsDomain(did);
    if (!explicit) return { dnsDomain: null, recordName: '', canWrite: false, reason: 'invalid_did' };
    if (explicit.account_visibility === 'private' && Number(explicit.account_owner) !== Number(user?.uid)) {
      return { dnsDomain: null, recordName: '', canWrite: false, reason: 'invalid_did' };
    }
    const recordName = calcRecordName(host, explicit.name);
    if (!recordName) return { dnsDomain: null, recordName: '', canWrite: false, reason: 'invalid_did' };
    const canWrite = await canWriteDns(user, explicit, recordName);
    return { dnsDomain: explicit, recordName, canWrite, reason: canWrite ? 'ready' : 'no_dns_permission' };
  }

  const best = await findBestDnsDomain(user, host);
  if (!best) return { dnsDomain: null, recordName: '', canWrite: false, reason: 'no_matching_domain' };
  const recordName = calcRecordName(host, best.name);
  if (!recordName) return { dnsDomain: null, recordName: '', canWrite: false, reason: 'no_matching_domain' };
  const canWrite = await canWriteDns(user, best, recordName);
  return { dnsDomain: best, recordName, canWrite, reason: canWrite ? 'ready' : 'no_dns_permission' };
}

export function cdnDnsHint(result: CdnDnsLinkResult, cname: string, cdnName = ''): string {
  const target = cname || 'CDN CNAME';
  const host = cdnName || result.recordName || '@';
  if (result.reason === 'no_dns_permission') {
    return `未获授权自动修改 DNS 解析，请为 ${host} 手动添加 CNAME 解析指向 ${target}，或联系管理员授权 DNS 解析`;
  }
  if (result.reason === 'invalid_did') {
    return `所选 DNS 域名与加速域名不匹配或无权访问，请为 ${host} 手动添加 CNAME 解析指向 ${target}`;
  }
  return `未找到匹配的本地 DNS 域名，请为 ${host} 手动添加 CNAME 解析指向 ${target}，或先在「域名管理」中添加对应域名`;
}
