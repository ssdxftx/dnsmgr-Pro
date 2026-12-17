// 站点策略下发：复用站点工作台同一条厂商通道（provider.setHttps / provider.setCacheRules）。
//
// 首期只做两类规则：
//   · forceHttps：站点下每个加速域名开启 HTTPS 并强制跳转（站点/域名级开关，不支持条件）
//   · cacheTTL：按路径（等于 / 开头是，留空为整站 *）合并写入缓存规则，同一路径覆盖、其余保留
// 不支持的厂商/没有加速域名的站点由调用方标 na；下发失败保留真实厂商报错，不吞掉。

import { query, queryOne, table } from '../../db.js';
import { decryptConfig } from '../secret.js';
import { cdnConfig, getCdnProvider, pickCdnConfig } from '../cdn/factory.js';
import { parseSiteKey, siteKeyOf } from '../cdn/sites.js';
import type { CdnProvider } from '../cdn/types.js';
import { sqlTime } from '../sqlTime.js';

export interface SiteRulePolicy {
  id: number;
  name: string;
  group: string;
  priority: number;
  enabled: boolean;
  conditions: Array<{ field: string; op: string; value: string }>;
  action: { type: string; value?: string };
  scope: 'all' | 'sites';
  siteIds: string[];
  note: string;
  updatedAt: string;
  updatedBy: string;
}

export interface SiteRuleSite {
  id: string;
  name: string;
  provider: string;
  route: string;
  status: string;
  domains: Array<{ id: number; name: string }>;
}

export interface RuleApplyResult {
  ok: boolean;
  error: string;
  request: Record<string, any>;
  detail?: any;
}

export type RuleApplier = (input: {
  mode: 'apply' | 'remove';
  policy: SiteRulePolicy;
  site: SiteRuleSite;
}) => Promise<RuleApplyResult>;

async function providerOf(site: SiteRuleSite): Promise<CdnProvider | null> {
  const parsed = parseSiteKey(site.id);
  if (!parsed) return null;
  const acct: any = await queryOne(`SELECT * FROM ${table('cdn_account')} WHERE id = ?`, [parsed.aid]);
  if (!acct) return null;
  let config: Record<string, any> = {};
  try {
    config = decryptConfig(acct.config) || {};
  } catch {
    config = {};
  }
  const p: any = getCdnProvider(String(acct.type), pickCdnConfig(String(acct.type), config));
  if (!p) return null;
  if (parsed.zoneId && typeof p.setZoneId === 'function') p.setZoneId(parsed.zoneId);
  if (parsed.zoneId && typeof p.setSiteId === 'function') p.setSiteId(parsed.zoneId);
  return p;
}

/** 从条件里取缓存路径：只支持空条件或单条 path 条件（eq / prefix），其余由保存接口拦下 */
export function cachePathOf(policy: SiteRulePolicy): string {
  if (!policy.conditions.length) return '*';
  const c = policy.conditions[0];
  if (c.field !== 'path') return '*';
  if (c.op === 'eq') return c.value;
  if (c.op === 'prefix') return c.value.endsWith('/') ? `${c.value}*` : `${c.value}*`;
  return '*';
}

async function defaultApplier(input: {
  mode: 'apply' | 'remove';
  policy: SiteRulePolicy;
  site: SiteRuleSite;
}): Promise<RuleApplyResult> {
  const { mode, policy, site } = input;
  const provider = await providerOf(site);
  if (!provider) return { ok: false, error: 'CDN 账户不存在或凭证无法解密', request: {} };
  const type = policy.action.type;
  const paths = site.domains.map((d) => d.name).filter(Boolean);
  if (!paths.length) return { ok: false, error: '该站点下没有加速域名', request: {} };

  if (type === 'forceHttps') {
    const request: any = { op: 'setHttps', domains: paths, enabled: true, forceRedirect: mode === 'apply' };
    for (const domain of paths) {
      const row: any = await queryOne(`SELECT https_enabled FROM ${table('cdn_domain')} WHERE aid = ? AND zone_id = ? AND name = ? LIMIT 1`, [
        parseSiteKey(site.id)!.aid,
        parseSiteKey(site.id)!.zoneId,
        domain,
      ]);
      const httpsOn = mode === 'remove' ? !!Number(row?.https_enabled || 0) : true;
      const forceOn = mode === 'apply';
      const ok = await provider.setHttps(domain, httpsOn, forceOn).catch(() => false);
      if (!ok) return { ok: false, error: `域名 ${domain} 下发失败：${provider.getError() || '厂商返回失败'}`, request };
      await query(`UPDATE ${table('cdn_domain')} SET https_enabled = ?, force_redirect = ? WHERE aid = ? AND zone_id = ? AND name = ?`, [
        httpsOn ? 1 : 0,
        forceOn ? 1 : 0,
        parseSiteKey(site.id)!.aid,
        parseSiteKey(site.id)!.zoneId,
        domain,
      ]);
    }
    return { ok: true, error: '', request };
  }

  if (type === 'cacheTTL') {
    const path = cachePathOf(policy);
    const ttl = Math.max(0, Math.round(Number(policy.action.value || 0)));
    const request: any = { op: 'setCacheRules', domains: paths, path, ttl: mode === 'apply' ? ttl : null };
    for (const domain of paths) {
      const row: any = await queryOne(`SELECT id FROM ${table('cdn_domain')} WHERE aid = ? AND zone_id = ? AND name = ? LIMIT 1`, [
        parseSiteKey(site.id)!.aid,
        parseSiteKey(site.id)!.zoneId,
        domain,
      ]);
      if (!row) continue;
      const did = Number(row.id);
      const existing: any[] = await query(`SELECT path, ttl FROM ${table('cdn_cache_rule')} WHERE did = ? ORDER BY id ASC`, [did]);
      const map = new Map<string, number>();
      for (const r of existing) map.set(String(r.path || ''), Number(r.ttl || 0));
      if (mode === 'apply') map.set(path, ttl);
      else map.delete(path);
      const merged = [...map.entries()].map(([p, t]) => ({ path: p, ttl: t }));
      const ok = await provider.setCacheRules(domain, merged).catch(() => false);
      if (!ok) return { ok: false, error: `域名 ${domain} 下发失败：${provider.getError() || '厂商返回失败'}`, request };
      await query(`DELETE FROM ${table('cdn_cache_rule')} WHERE did = ?`, [did]);
      for (const r of merged) {
        await query(`INSERT INTO ${table('cdn_cache_rule')} (did, path, ttl, addtime) VALUES (?, ?, ?, ?)`, [did, r.path, r.ttl, sqlTime(new Date())]);
      }
    }
    return { ok: true, error: '', request };
  }

  return { ok: false, error: `不支持的策略类型：${type}`, request: {} };
}

let applier: RuleApplier = defaultApplier;

/** 自检/联调可替换成假厂商实现，默认走真实 CDN 厂商通道 */
export function setSiteRuleApplier(fn: RuleApplier | null): void {
  applier = fn || defaultApplier;
}

export function siteSupportsRules(site: SiteRuleSite): boolean {
  return !!site.route && !!cdnConfig[site.route] && !!site.domains.length;
}

/** 对一条策略的目标站点逐站点下发/撤销，并逐条写 site_rule_apply */
export async function runRuleDispatch(
  policy: SiteRulePolicy,
  sites: SiteRuleSite[],
  user: any,
  mode: 'apply' | 'remove' = 'apply',
): Promise<{ synced: number; failed: number; na: number; failures: Array<{ siteId: string; error: string }> }> {
  const targets = policy.scope === 'all' ? sites : sites.filter((s) => policy.siteIds.includes(s.id));
  let synced = 0;
  let failed = 0;
  let na = 0;
  const failures: Array<{ siteId: string; error: string }> = [];
  for (const site of targets) {
    const started = Date.now();
    if (!siteSupportsRules(site)) {
      na += 1;
      await query(
        `INSERT INTO ${table('site_rule_apply')} (rule_id, site_id, provider, status, remote_rule_id, request_json, error, applied_by, applied_at, duration_ms)
         VALUES (?, ?, ?, 'na', '', '{}', ?, ?, ?, ?)`,
        [policy.id, site.id, site.route || '', '该站点没有可下发的加速域名', Number(user.uid || 0), sqlTime(new Date()), Date.now() - started],
      );
      continue;
    }
    let res: RuleApplyResult;
    try {
      res = await applier({ mode, policy, site });
    } catch (e: any) {
      res = { ok: false, error: e?.message || '下发失败', request: {} };
    }
    const duration = Date.now() - started;
    const status = res.ok ? 'synced' : 'failed';
    if (res.ok) synced += 1;
    else {
      failed += 1;
      failures.push({ siteId: site.id, error: res.error });
    }
    await query(
      `INSERT INTO ${table('site_rule_apply')} (rule_id, site_id, provider, status, remote_rule_id, request_json, error, applied_by, applied_at, duration_ms)
       VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?)`,
      [policy.id, site.id, site.route || '', status, JSON.stringify(res.request || {}).slice(0, 2000), String(res.error || '').slice(0, 500), Number(user.uid || 0), sqlTime(new Date()), duration],
    );
  }
  return { synced, failed, na, failures };
}

export function siteIdOf(aid: number, zoneId: string): string {
  return siteKeyOf(aid, zoneId);
}
