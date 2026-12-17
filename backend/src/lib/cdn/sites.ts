// 站点工作台的数据聚合：把 cdn_domain 按 (账户, zone_id) 收成「站点」。
//
// 站点不是一张表——它是「一个 zone 下的若干加速域名」。所以这一层只做聚合，
// 不新建任何表：域名从 cdn_domain 来，缓存规则从 cdn_cache_rule 来，
// 证书从 cert_order + cert_domain 来，操作从 audit_log 来。
//
// 三件事如实标空，不编：
//   · 流量指标：cdn_stat_data 是按「账户 + 服务商」采集的，没有 zone 维度。
//     按域名数或权重摊到站点上看着更像样，但那是算出来的假数——运维拿它判断
//     「哪个站点最费流量」会直接走错方向。所以 metrics 一律 null，页面显示「—」。
//   · 套餐与配额：只有云端 getZones 才带 planName，本地库没有。
//   · 回源探测与 WAF：没有数据源，详情里连字段都不给。

import { query, table } from '../../db.js';
import { cdnConfig } from './factory.js';
import { cdnDomainFilter, listCdnAccountsForUser } from './access.js';
import { siteSecurityCapability } from './siteSecurity.js';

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
async function certIndex(): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  let rows: any[] = [];
  try {
    rows = await query<any>(
      `SELECT O.id AS oid, O.issuer, O.expiretime, D.domain
         FROM ${table('cert_order')} O JOIN ${table('cert_domain')} D ON D.oid = O.id
        WHERE O.status = 3`,
    );
  } catch {
    return map;
  }
  for (const r of rows) {
    const host = String(r.domain || '').toLowerCase();
    if (!host) continue;
    const cur = map.get(host);
    // 同一域名有多张证书时取最快到期的：那是先要处理的
    if (!cur || String(r.expiretime) < String(cur.expiretime)) map.set(host, r);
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

async function visibleDomains(user: any): Promise<any[]> {
  const accounts = await listCdnAccountsForUser(user, ['id', 'name', 'type']);
  const ids = accounts.map((a: any) => Number(a.id)).filter((n: number) => n > 0);
  if (!ids.length) return [];
  const filter = await cdnDomainFilter(user);
  const rows = await query<any>(
    `SELECT id, aid, did, name, route, zone_id, origin, origin_type, origin_protocol,
            http_port, https_port, service_area, cname, dns_record, status, https_enabled, addtime
       FROM ${table('cdn_domain')}
      WHERE aid IN (${ids.map(() => '?').join(',')})${filter.sql ? ` AND ${filter.sql}` : ''}
      ORDER BY aid ASC, zone_id ASC, id ASC`,
    [...ids, ...filter.params],
  );
  return rows;
}

export async function buildSites(user: any): Promise<{ sites: any[]; stats: SitesStats }> {
  const accounts = await listCdnAccountsForUser(user, ['id', 'name', 'type']);
  const acctById = new Map<number, any>();
  for (const a of accounts as any[]) acctById.set(Number(a.id), a);

  const rows = await visibleDomains(user);
  const certs = await certIndex();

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
  const sites = [...zones.entries()].map(([key, domains]) => {
    const first = domains[0];
    const aid = Number(first.aid);
    const acct = acctById.get(aid);
    const route = String(first.route || acct?.type || '');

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
    return {
      id: key,
      name: String(first.dns_record || first.name || ''),
      error,
      route,
      providerName: cdnConfig[route]?.name || route || '—',
      accountId: aid,
      accountName: String(acct?.name || '—'),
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
    };
  });

  return {
    sites,
    stats: {
      zones: sites.length,
      domains: rows.length,
      unanchored,
      withCert,
      expiring,
      metricsAvailable: false,
    },
  };
}

/** 详情：单站点下的域名、缓存规则、证书、最近操作 */
export async function buildSiteDetail(user: any, key: string): Promise<any | null> {
  const parsed = parseSiteKey(key);
  if (!parsed) return null;
  const accounts = await listCdnAccountsForUser(user, ['id', 'name', 'type']);
  const acct = (accounts as any[]).find((a) => Number(a.id) === parsed.aid);
  if (!acct) return null;

  const rows = await visibleDomains(user);
  const domains = rows.filter((r) => Number(r.aid) === parsed.aid && String(r.zone_id || '') === parsed.zoneId);
  if (!domains.length) return null;

  const certs = await certIndex();
  const dids = domains.map((d) => Number(d.id)).filter((n) => n > 0);
  let cacheRows: any[] = [];
  try {
    cacheRows = await query<any>(
      `SELECT id, did, path, ttl FROM ${table('cdn_cache_rule')}
        WHERE did IN (${dids.map(() => '?').join(',')}) ORDER BY ttl ASC, id ASC`,
      dids,
    );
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

  const { status, paused } = zoneStatus(domains);
  const names = domains.map((d) => String(d.name));

  // 最近操作：只按 target_name 精确匹配本 zone 的域名，不做模糊搜索——
  // 模糊匹配会把「a.com」和「cdn.a.com」的历史混在一起
  let events: any[] = [];
  try {
    const logs = await query<any>(
      `SELECT addtime, action, summary, result, target_name
         FROM ${table('audit_log')}
        WHERE target_name IN (${names.map(() => '?').join(',')})
        ORDER BY addtime DESC, id DESC LIMIT 20`,
      names,
    );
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
  return {
    id: key,
    name: String(first.dns_record || first.name || ''),
    route,
    providerName: cdnConfig[first.route]?.name || String(first.route || ''),
    accountId: parsed.aid,
    accountName: String(acct.name || '—'),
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

    domains: domains.map((d) => {
      const c = certs.get(String(d.name).toLowerCase());
      return {
        id: String(d.id),
        name: String(d.name || ''),
        origin: String(d.origin || ''),
        originType: String(d.origin_type || ''),
        /* 每个域名的证书状态单独给：站点级只显示最快到期那张，
           但「哪个域名还没配证书」必须能看到。
           这里给的是枚举不是中文——前端要按状态上色，给中文它只能全部落到「待配置」。 */
        cert: c ? certFrom(c).status : 'none',
        https: Number(d.https_enabled) === 1,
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
}
