// 站点工作台的数据聚合：把 cdn_domain 按 (账户, zone_id) 收成「站点」。
//
// 站点不是一张表——它是「一个 zone 下的若干加速域名」。所以这一层只做聚合，
// 不新建任何表：域名从 cdn_domain 来，缓存规则从 cdn_cache_rule 来，
// 证书从 cert_order + cert_domain 来，操作从 audit_log 来。
//
// 三件事如实标空，不编：
//   · 流量指标：默认不计算（metrics 为 null）；站点页会显式传入 opts.metrics，
//     由 siteMetrics.ts 按「站点下的加速域名」实时查询近 24 小时统计并汇总，
//     查不到时仍返回 null，不拿账户总量摊到每个站点上。
//   · 套餐与配额：只有云端 getZones 才带 planName，本地库没有。
//   · 回源探测与 WAF：没有数据源，详情里连字段都不给。

import { query, table } from '../../db.js';
import { checkLevel } from '../../auth.js';
import { cdnConfig } from './factory.js';
import { cdnDomainFilter, listCdnAccountsForUser, resolveCdnZoneAccess } from './access.js';
import { listVisibleAccounts } from '../accounts/visibility.js';
import { siteSecurityCapability } from './siteSecurity.js';
import { getCachedZones } from './zonesCache.js';
import { loadSiteMetrics } from './siteMetrics.js';
import type { DomainCertInfo } from './types.js';

const DAY = 86400_000;

/** 站点 id 用 `账户:zone`，前端要能直接放进 URL 路径，所以只允许这两段 */
export function siteKeyOf(aid: number, zoneId: string): string {
  return `${aid}:${zoneId}`;
}

export function parseSiteKey(key: string): { aid: number; zoneId: string } | null {
  const raw = String(key || '').trim();
  const i = raw.indexOf(':');
  if (i <= 0) return null;
  const aid = Number(raw.slice(0, i));
  const zoneId = raw.slice(i + 1);
  if (!Number.isFinite(aid) || aid <= 0 || !zoneId) return null;
  return { aid, zoneId };
}

/**
 * 站点显示名：不能拿 dns_record（那是 DNS 解析记录的 ID）或随便第一个域名来顶。
 * 站点 = 一个 zone，名字应是该 zone 的主域名：
 *   · 多域名时取所有加速域名的公共后缀（a.com + www.a.com → a.com），
 *     这样 www / api 这类子域名不会盖住主域名，也不会被跨域子域带偏；
 *   · 单域名时若有已关联的 DNS 主域名且它是该域名的后缀，用 DNS 主域名，
 *     否则就用该域名本身（例如单域名站点本身就是主域）。
 */
export function siteDisplayName(names: string[], dnsDomainName?: string): string {
  const list = [...new Set(
    (names || [])
      .map((n) => String(n || '').trim().toLowerCase().replace(/\.$/, ''))
      .filter(Boolean),
  )];
  if (!list.length) return '';
  const labelsOf = (v: string) => v.split('.').filter(Boolean);
  if (list.length === 1) {
    const only = list[0];
    const root = String(dnsDomainName || '').trim().toLowerCase().replace(/\.$/, '');
    if (root && root !== only && only.endsWith('.' + root)) return root;
    return only;
  }
  const parts = list.map(labelsOf);
  const minLen = Math.min(...parts.map((x) => x.length));
  let common = 0;
  while (common < minLen) {
    const label = parts[0][parts[0].length - 1 - common];
    if (!parts.every((x) => x[x.length - 1 - common] === label)) break;
    common++;
  }
  if (common >= 2) return parts[0].slice(parts[0].length - common).join('.');
  // 同 zone 域名却无公共主域（历史脏数据）：退回最短域名，至少可读且不输出 ID
  return [...list].sort((a, b) => labelsOf(a).length - labelsOf(b).length || a.localeCompare(b))[0];
}

/** 最近一次从云端拉到的 zoneName（30 秒缓存，不发新请求）：有精确名字时优先用 */
function cachedZoneNames(accounts: any[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const a of accounts || []) {
    const zones = getCachedZones(Number(a.id));
    if (!zones) continue;
    for (const z of zones || []) {
      if (z?.zoneId && z?.zoneName) map.set(`${Number(a.id)}:${String(z.zoneId)}`, String(z.zoneName));
    }
  }
  return map;
}

/** 批量取已关联 DNS 主域名（did → domain.name），失败不影响站点列表 */
async function dnsDomainNames(dids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  const ids = [...new Set(dids.map(Number).filter((n) => n > 0))];
  if (!ids.length) return map;
  try {
    for (let i = 0; i < ids.length; i += 400) {
      const part = ids.slice(i, i + 400);
      const rows = await query<any>(
        `SELECT id, name FROM ${table('domain')} WHERE id IN (${part.map(() => '?').join(',')})`,
        part,
      );
      for (const r of rows) if (r.id && r.name) map.set(Number(r.id), String(r.name));
    }
  } catch {
    /* 表缺失或历史库结构差异时退回按加速域名推导 */
  }
  return map;
}

/** 'YYYY-MM-DD HH:mm:ss' → 还有几天。负数表示已经过期 */
function daysUntil(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).replace(' ', 'T');
  const t = new Date(s.length === 10 ? `${s}T00:00:00` : s).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.ceil((t - Date.now()) / DAY);
}

export interface SiteCert {
  status: 'valid' | 'expiring' | 'pending' | 'none';
  label: string;
  days: number | null;
  issuer: string;
}

const NO_CERT: SiteCert = { status: 'none', label: '未配置', days: null, issuer: '' };

/** 证书 SAN 是否覆盖主机名（通配符只覆盖同一级：*.a.com 不覆盖 a.com / x.y.a.com） */
function sanCovers(san: string, host: string): boolean {
  const s = String(san || '').trim().toLowerCase();
  const h = String(host || '').trim().toLowerCase();
  if (!s || !h) return false;
  if (s === h) return true;
  if (!s.startsWith('*.')) return false;
  const suffix = s.slice(1); // ".a.com"
  if (!h.endsWith(suffix)) return false;
  const head = h.slice(0, h.length - suffix.length);
  return !!head && !head.includes('.');
}

export interface CloudCertState {
  cert: 'valid' | 'expiring' | 'none';
  days: number | null;
  issuer: string;
}

/**
 * 云端证书 → 域名证书状态。
 * 本地 cert_order 只记录「由本系统签发 / 部署」的证书；用户在服务商控制台直接绑定的证书
 * 不在本地表里，只看本地会一律显示「未配置」。这里以云端真实配置为准：
 *   · httpsEnabled 为 false → none
 *   · 云端已启用 HTTPS 但没返回证书明细（如 EdgeOne 平台免费证书）→ valid、days 为 null
 *   · 有证书明细时按 SAN 覆盖 + 有效期判断，取最快到期的那张
 */
export function domainCertFromCloud(
  info: DomainCertInfo | null | undefined,
  domain: string,
  now = Date.now(),
): CloudCertState {
  if (!info || !info.httpsEnabled) return { cert: 'none', days: null, issuer: '' };
  const list = Array.isArray(info.certs) ? info.certs : [];
  if (!list.length) return { cert: 'valid', days: null, issuer: '' };
  let hasValid = false;
  let soonest: { ms: number; issuer: string } | null = null;
  for (const c of list) {
    const san = Array.isArray(c.san) ? c.san.filter(Boolean) : [];
    // 有 SAN 信息时必须覆盖该域名；只返回了证书 ID、没有 SAN 信息时按站点证书整体信任
    if (san.length && !san.some((s) => sanCovers(s, domain))) continue;
    const nb = c.notBefore ? Date.parse(String(c.notBefore)) : NaN;
    const na = c.notAfter ? Date.parse(String(c.notAfter)) : NaN;
    if (!Number.isNaN(nb) && nb > now) continue;
    if (!Number.isNaN(na) && na <= now) continue;
    hasValid = true;
    if (!Number.isNaN(na) && (!soonest || na < soonest.ms)) soonest = { ms: na, issuer: String(c.issuer || '') };
  }
  if (!hasValid) return { cert: 'none', days: null, issuer: '' };
  if (!soonest) return { cert: 'valid', days: null, issuer: '' };
  const days = Math.ceil((soonest.ms - now) / DAY);
  return { cert: days <= 30 ? 'expiring' : 'valid', days, issuer: soonest.issuer };
}

/** 一批云端证书信息 → 站点级证书（取最快到期的那张；有效期未知时标记为已配置） */
export function siteCertFromCloud(infos: DomainCertInfo[] | undefined, now = Date.now()): SiteCert | null {
  const active = (infos || []).filter((i): i is DomainCertInfo => !!i && !!i.httpsEnabled);
  if (!active.length) return null;
  const certs = active.flatMap((i) => (Array.isArray(i.certs) ? i.certs : []));
  let hasValid = false;
  let soonest: { ms: number; issuer: string } | null = null;
  for (const c of certs) {
    const nb = c.notBefore ? Date.parse(String(c.notBefore)) : NaN;
    const na = c.notAfter ? Date.parse(String(c.notAfter)) : NaN;
    if (!Number.isNaN(nb) && nb > now) continue;
    if (!Number.isNaN(na) && na <= now) continue;
    hasValid = true;
    if (!Number.isNaN(na) && (!soonest || na < soonest.ms)) soonest = { ms: na, issuer: String(c.issuer || '') };
  }
  if (!hasValid || !soonest) {
    // 云端已启用 HTTPS，但证书明细没有有效期（平台免费证书）：能确认已配置，给不出天数
    return hasValid || !certs.some((c) => c.notAfter)
      ? { status: 'valid', label: '云端已配置证书', days: null, issuer: '' }
      : { status: 'none', label: '未配置', days: null, issuer: '' };
  }
  const days = Math.ceil((soonest.ms - now) / DAY);
  return {
    status: days <= 30 ? 'expiring' : 'valid',
    label: days === 0 ? '今天到期' : `${days} 天后到期`,
    days,
    issuer: soonest.issuer,
  };
}

const CLOUD_CERT_TTL = 60_000;
const CLOUD_CERT_TIMEOUT = 8_000;
const cloudCertCache = new Map<string, { at: number; data: Record<string, DomainCertInfo> }>();

async function loadCloudCerts(
  key: string,
  names: string[],
  loader?: (domains: string[]) => Promise<Record<string, DomainCertInfo> | false | null>,
): Promise<Record<string, DomainCertInfo>> {
  if (!loader || !names.length) return {};
  const cacheKey = `${key}|${names.map((n) => String(n).toLowerCase()).sort().join(',')}`;
  const hit = cloudCertCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CLOUD_CERT_TTL) return hit.data;
  let timer: NodeJS.Timeout | undefined;
  try {
    const loaded = await Promise.race([
      loader(names),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), CLOUD_CERT_TIMEOUT);
      }),
    ]);
    if (!loaded) return {};
    const data: Record<string, DomainCertInfo> = {};
    for (const [k, v] of Object.entries(loaded)) data[String(k).toLowerCase()] = v;
    if (cloudCertCache.size >= 300 && !cloudCertCache.has(cacheKey)) {
      const oldest = cloudCertCache.keys().next().value;
      if (oldest !== undefined) cloudCertCache.delete(oldest);
    }
    cloudCertCache.set(cacheKey, { at: Date.now(), data });
    return data;
  } catch {
    return {};
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 站点状态取「最需要人处理的那一个」，不是取平均：
 * 一个 zone 下有 3 个域名，2 个正常 1 个 failed，这个站点就是异常。
 */
function zoneStatus(domains: any[]): { status: string; paused: boolean } {
  const st = domains.map((d) => String(d.status || '').toLowerCase());
  if (st.some((s) => s === 'failed' || s === 'error')) return { status: 'error', paused: false };
  if (st.some((s) => s === 'pending' || s === 'configuring')) return { status: 'pending', paused: false };
  if (st.some((s) => s === 'online' || s === 'active' || s === 'applied')) return { status: 'active', paused: false };
  if (st.length && st.every((s) => s === 'offline' || s === 'paused')) return { status: 'paused', paused: true };
  return { status: 'pending', paused: false };
}

function certFrom(cert: any): SiteCert {
  if (!cert) return NO_CERT;
  const days = daysUntil(cert.expiretime);
  if (days === null) return NO_CERT;
  return {
    status: days <= 30 ? 'expiring' : 'valid',
    label: days < 0 ? `已过期 ${-days} 天` : days === 0 ? '今天到期' : `${days} 天后到期`,
    days,
    issuer: String(cert.issuer || ''),
  };
}

/**
 * 一次把所有已签发证书按域名建索引。
 * 站点通常几十个、证书几百张，全量拉回内存比逐站点查（N+1）快得多，
 * 也不会因为某个域名没有证书而漏掉别的。
 */
async function certIndex(user: any, names: string[] = []): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  const wanted = [...new Set(names.map((n) => String(n || '').toLowerCase()).filter(Boolean))];
  if (!wanted.length) return map;

  // 精确域名之外，还要匹配“一层通配符”证书：www.example.com ← *.example.com。
  // 通配符只覆盖一级，a.b.example.com 应匹配 *.b.example.com，而不是 *.example.com。
  const candidates = new Set(wanted);
  for (const host of wanted) {
    const dot = host.indexOf('.');
    if (dot <= 0) continue;
    const rest = host.slice(dot + 1);
    if (rest.includes('.')) candidates.add(`*.${rest}`);
  }
  const candidateList = [...candidates];

  try {
    const accounts = await listVisibleAccounts('cert_account', user, ['id']);
    const ids = accounts.map((a) => Number(a.id)).filter((n) => n > 0);
    const admin = checkLevel(user, 2);
    const chunk = <T>(list: T[], size: number): T[][] => {
      const out: T[][] = [];
      for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
      return out;
    };
    const accountChunks = ids.length ? chunk(ids, 300) : [[]];
    const rows: any[] = [];
    for (const candidateChunk of chunk(candidateList, 300)) {
      for (const accountChunk of accountChunks) {
        const clauses: string[] = [];
        const params: any[] = [];
        if (accountChunk.length) {
          clauses.push(`O.aid IN (${accountChunk.map(() => '?').join(',')})`);
          params.push(...accountChunk);
        }
        // aid=0 的手工证书只在管理员范围里，且只查一次，避免每个账户分块重复查
        if (admin && accountChunk === accountChunks[0]) clauses.push('O.aid = 0');
        if (!clauses.length) continue;
        const found = await query<any>(
          `SELECT O.id AS oid, O.issuer, O.expiretime, D.domain
             FROM ${table('cert_order')} O JOIN ${table('cert_domain')} D ON D.oid = O.id
            WHERE O.status = 3 AND (${clauses.join(' OR ')})
              AND LOWER(D.domain) IN (${candidateChunk.map(() => '?').join(',')})`,
          [...params, ...candidateChunk],
        );
        rows.push(...found);
      }
    }
    const byDomain = new Map<string, any>();
    for (const r of rows) {
      const host = String(r.domain || '').toLowerCase();
      if (!host) continue;
      const cur = byDomain.get(host);
      // 同一域名有多张证书时取最快到期的：那是先要处理的
      if (!cur || String(r.expiretime) < String(cur.expiretime)) byDomain.set(host, r);
    }
    for (const host of wanted) {
      const matches = [host];
      const dot = host.indexOf('.');
      if (dot > 0) {
        const rest = host.slice(dot + 1);
        if (rest.includes('.')) matches.push(`*.${rest}`);
      }
      let best: any = null;
      for (const key of matches) {
        const r = byDomain.get(key);
        if (r && (!best || String(r.expiretime) < String(best.expiretime))) best = r;
      }
      if (best) map.set(host, best);
    }
  } catch {
    return map;
  }
  return map;
}

export interface SitesStats {
  zones: number;
  domains: number;
  /** 没挂到任何 zone 的加速域名：列表里看不到，但确实存在 */
  unanchored: number;
  withCert: number;
  expiring: number;
  /** 流量指标是否可用。false 时页面要说明为什么全是「—」 */
  metricsAvailable: boolean;
}

async function visibleDomains(user: any, narrow?: { aid?: number; zoneId?: string }): Promise<any[]> {
  const accounts = await listCdnAccountsForUser(user, ['id', 'name', 'type']);
  let ids = accounts.map((a: any) => Number(a.id)).filter((n: number) => n > 0);
  if (narrow?.aid) ids = ids.filter((id) => id === Number(narrow.aid));
  if (!ids.length) return [];
  const filter = await cdnDomainFilter(user);
  const extra: string[] = [];
  const extraParams: any[] = [];
  if (narrow?.zoneId) {
    extra.push('AND zone_id = ?');
    extraParams.push(String(narrow.zoneId));
  }
  // 账户多时一次性 IN 会超过 SQLite 的绑定参数上限（999），分块查询再合并
  const rows: any[] = [];
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400);
    const chunk = await query<any>(
      `SELECT id, aid, did, name, route, zone_id, origin, origin_type, origin_protocol,
              http_port, https_port, service_area, cname, dns_record, status, https_enabled, addtime
         FROM ${table('cdn_domain')}
        WHERE aid IN (${part.map(() => '?').join(',')})${filter.sql ? ` AND ${filter.sql}` : ''}${extra.join(' ')}
        ORDER BY aid ASC, zone_id ASC, id ASC`,
      [...part, ...filter.params, ...extraParams],
    );
    rows.push(...chunk);
  }
  return rows;
}

export async function buildSites(
  user: any,
  opts: { metrics?: boolean } = {},
): Promise<{ sites: any[]; stats: SitesStats }> {
  const accounts = await listCdnAccountsForUser(user, ['id', 'name', 'type']);
  const acctById = new Map<number, any>();
  for (const a of accounts as any[]) acctById.set(Number(a.id), a);

  const rows = await visibleDomains(user);
  const certs = await certIndex(user, rows.map((r: any) => String(r.name || '')));
  const dnsNames = await dnsDomainNames(rows.map((r: any) => Number(r.did || 0)));
  const zoneNames = cachedZoneNames(accounts as any[]);

  const zones = new Map<string, any[]>();
  let unanchored = 0;
  for (const r of rows) {
    const zoneId = String(r.zone_id || '');
    if (!zoneId) {
      unanchored++;
      continue;
    }
    const key = siteKeyOf(Number(r.aid), zoneId);
    if (!zones.has(key)) zones.set(key, []);
    zones.get(key)!.push(r);
  }

  let withCert = 0;
  let expiring = 0;
  let domainCount = 0;
  const sites: any[] = [];
  for (const [key, domains] of zones.entries()) {
    const first = domains[0];
    const aid = Number(first.aid);
    const acct = acctById.get(aid);
    const route = String(first.route || acct?.type || '');
    // 站点级接口要求整个 zone 的域名都可访问；只有部分域名授权时，
    // 列表也不能把它当成一个可进入的站点，否则与 /accounts/:aid/sites 的 404 口径不一致。
    const access = await resolveCdnZoneAccess(user, acct, String(first.zone_id || ''), domains);
    if (!access) continue;
    domainCount += domains.length;

    // 站点证书 = 该 zone 下域名里最快到期的那张
    let cert: SiteCert = NO_CERT;
    let best: any = null;
    for (const d of domains) {
      const c = certs.get(String(d.name).toLowerCase());
      if (!c) continue;
      if (!best || String(c.expiretime) < String(best.expiretime)) best = c;
    }
    if (best) cert = certFrom(best);
    if (cert.status !== 'none') withCert++;
    if (cert.status === 'expiring') expiring++;

    const { status, paused } = zoneStatus(domains);
    /* 站点级异常要说清是哪个域名出的问题。
       只写「配置异常」，人得点进去一层层找——而这个卡片就是给「一眼看哪出问题」用的。 */
    const bad = domains.filter((d) => ['failed', 'error'].includes(String(d.status || '').toLowerCase()));
    const error =
      bad.length === 0
        ? ''
        : bad.length <= 2
          ? `${bad.map((d) => d.name).join('、')} 配置失败`
          : `${bad.slice(0, 2).map((d) => d.name).join('、')} 等 ${bad.length} 个域名配置失败`;
    sites.push({
      id: key,
      name:
        zoneNames.get(key) ||
        siteDisplayName(
          domains.map((d) => String(d.name || '')),
          dnsNames.get(Number(first.did || 0)),
        ),
      error,
      route,
      providerName: cdnConfig[route]?.name || route || '—',
      accountId: aid,
      accountName: String(acct?.name || '—'),
      access,
      plan: '',
      area: String(first.service_area || ''),
      accessType: 'CNAME',
      status,
      paused,
      domainCount: domains.length,
      cert,
      metrics: null,
      quota: null,
      createdAt: String(first.addtime || ''),
      updatedAt: '',
    });
  }

  if (opts.metrics) {
    const metricsMap = await loadSiteMetrics(
      sites.map((site) => ({
        id: String(site.id),
        route: String(site.route),
        accountId: Number(site.accountId),
        domains: (zones.get(site.id) || []).map((d) => ({
          name: String(d.name || ''),
          zoneId: d.zone_id,
          serviceArea: d.service_area,
        })),
      })),
      user,
    );
    for (const site of sites) {
      const m = metricsMap.get(String(site.id));
      if (m) site.metrics = m;
    }
  }

  return {
    sites,
    stats: {
      zones: sites.length,
      domains: domainCount + unanchored,
      unanchored,
      withCert,
      expiring,
      metricsAvailable: sites.some((site) => !!site.metrics),
    },
  };
}

/** 详情：单站点下的域名、缓存规则、证书、最近操作 */
export async function buildSiteDetail(
  user: any,
  key: string,
  opts: {
    metrics?: boolean;
    /** 读取云端证书状态：本地 cert_order 没有、但服务商控制台已配置的证书要靠它识别 */
    cloudCertLoader?: (domains: string[]) => Promise<Record<string, DomainCertInfo> | false | null>;
  } = {},
): Promise<any | null> {
  const parsed = parseSiteKey(key);
  if (!parsed) return null;
  const accounts = await listCdnAccountsForUser(user, ['id', 'name', 'type']);
  const acct = (accounts as any[]).find((a) => Number(a.id) === parsed.aid);
  if (!acct) return null;

  const domains = await visibleDomains(user, { aid: parsed.aid, zoneId: parsed.zoneId });
  if (!domains.length) return null;
  const zoneAccess = await resolveCdnZoneAccess(user, acct, parsed.zoneId, domains);
  if (!zoneAccess) return null;
  const dnsNames = await dnsDomainNames(domains.map((d) => Number(d.did || 0)));
  const cachedName = cachedZoneNames([acct]).get(key) || '';

  const certs = await certIndex(user, domains.map((d) => String(d.name || '')));
  const names = domains.map((d) => String(d.name));
  const cloudCerts = await loadCloudCerts(key, names, opts.cloudCertLoader);
  const dids = domains.map((d) => Number(d.id)).filter((n) => n > 0);
  let cacheRows: any[] = [];
  try {
    for (let i = 0; i < dids.length; i += 400) {
      const part = dids.slice(i, i + 400);
      const chunk = await query<any>(
        `SELECT id, did, path, ttl FROM ${table('cdn_cache_rule')}
          WHERE did IN (${part.map(() => '?').join(',')}) ORDER BY ttl ASC, id ASC`,
        part,
      );
      cacheRows.push(...chunk);
    }
  } catch {
    cacheRows = [];
  }
  const ruleByDid = new Map<number, any[]>();
  for (const r of cacheRows) {
    const k = Number(r.did);
    if (!ruleByDid.has(k)) ruleByDid.set(k, []);
    ruleByDid.get(k)!.push({ id: `r${r.id}`, path: String(r.path || ''), ttl: Number(r.ttl || 0) });
  }

  let cert: SiteCert = NO_CERT;
  let best: any = null;
  for (const d of domains) {
    const c = certs.get(String(d.name).toLowerCase());
    if (!c) continue;
    if (!best || String(c.expiretime) < String(best.expiretime)) best = c;
  }
  if (best) cert = certFrom(best);
  // 云端证书优先：本地只记录本系统签发/部署的证书，控制台手动绑定的证书只能从云端看到
  const cloudSiteCert = siteCertFromCloud(
    domains.map((d) => cloudCerts[String(d.name || '').toLowerCase()]).filter((x): x is DomainCertInfo => !!x),
  );
  if (cloudSiteCert) cert = cloudSiteCert;

  const { status, paused } = zoneStatus(domains);

  // 最近操作：只按 target_name 精确匹配本 zone 的域名，不做模糊搜索——
  // 模糊匹配会把「a.com」和「cdn.a.com」的历史混在一起
  let events: any[] = [];
  try {
    const admin = checkLevel(user, 2);
    let logs: any[] = [];
    for (let i = 0; i < names.length; i += 400) {
      const part = names.slice(i, i + 400);
      const chunk = await query<any>(
        `SELECT addtime, action, summary, result, target_name
           FROM ${table('audit_log')}
          WHERE target_name IN (${part.map(() => '?').join(',')})${admin ? '' : ' AND uid = ?'}
          ORDER BY addtime DESC, id DESC LIMIT 20`,
        admin ? part : [...part, user.uid],
      );
      logs.push(...chunk);
    }
    logs.sort((a, b) => String(b.addtime || '').localeCompare(String(a.addtime || '')));
    logs = logs.slice(0, 20);
    // 按 addtime 倒序，不是按 id：补录/导入的历史数据 id 与时间顺序经常对不上
    events = logs.map((l) => ({
      time: String(l.addtime || ''),
      type: Number(l.result) === 1 ? String(l.action || '') : 'error',
      text: String(l.summary || l.action || ''),
    }));
  } catch {
    events = [];
  }

  const first = domains[0];
  const route = String(first.route || acct.type || '');
  const secCap = siteSecurityCapability(route);
  const detail: any = {
    id: key,
    name:
      cachedName ||
      siteDisplayName(
        domains.map((d) => String(d.name || '')),
        dnsNames.get(Number(first.did || 0)),
      ),
    route,
    providerName: cdnConfig[first.route]?.name || String(first.route || ''),
    accountId: parsed.aid,
    accountName: String(acct.name || '—'),
    plan: '',
    area: String(first.service_area || ''),
    accessType: 'CNAME',
    access: zoneAccess,
    status,
    paused,
    domainCount: domains.length,
    cert,
    metrics: null,
    quota: null,
    createdAt: String(first.addtime || ''),
    updatedAt: '',

    domains: domains.map((d) => {
      const c = certs.get(String(d.name).toLowerCase());
      const cloud = cloudCerts[String(d.name || '').toLowerCase()];
      const cloudState = domainCertFromCloud(cloud, String(d.name || ''));
      return {
        id: String(d.id),
        name: String(d.name || ''),
        origin: String(d.origin || ''),
        originType: String(d.origin_type || ''),
        /* 每个域名的证书状态单独给：站点级只显示最快到期那张，
           但「哪个域名还没配证书」必须能看到。
           这里给的是枚举不是中文——前端要按状态上色，给中文它只能全部落到「待配置」。
           云端查到了该域名就以云端为准：本地 cert_order 不包含控制台手动绑定的证书。 */
        cert: cloud ? cloudState.cert : c ? certFrom(c).status : 'none',
        https: Number(d.https_enabled) === 1,
        forceRedirect: Number(d.force_redirect) === 1,
        status: String(d.status || ''),
        cname: String(d.cname || ''),
        updatedAt: String(d.addtime || ''),
      };
    }),
    cacheRules: domains.flatMap((d) =>
      (ruleByDid.get(Number(d.id)) || []).map((r) => ({ ...r, domain: String(d.name || '') })),
    ),
    events,
    cname: String(first.cname || ''),
    origin: String(first.origin || ''),
    protocol: String(first.origin_protocol || 'follow') === 'follow' ? 'HTTPS' : String(first.origin_protocol),
    port: Number(first.https_port || 443),
    originPort: Number(first.http_port || 80),
    nameServers: [],
    // originInfo 仍然不返回：没有真实回源探测数据源。
    // security 只回能力与原因：不支持的厂商明确告诉页面「仅支持账号级」，不编造拦截数字。
    security: {
      supported: secCap.supported,
      accountOnly: true,
      reason: secCap.reason,
      wafMode: 'off',
      blocked24h: 0,
      challenged24h: 0,
      allowed24h: 0,
      rules: [],
      allow: [],
      deny: [],
      falsePositive: null,
    },
  };

  if (opts.metrics) {
    const metricsMap = await loadSiteMetrics(
      [
        {
          id: key,
          route,
          accountId: parsed.aid,
          domains: domains.map((d) => ({
            name: String(d.name || ''),
            zoneId: d.zone_id,
            serviceArea: d.service_area,
          })),
        },
      ],
      user,
    );
    detail.metrics = metricsMap.get(key) || null;
  }
  return detail;
}
