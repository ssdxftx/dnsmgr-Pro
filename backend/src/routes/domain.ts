import type { FastifyInstance } from 'fastify';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { domainNameNorm, queryDomainNorm, queryOneDomainNorm, runDomainNorm } from '../lib/domainNorm.js';
import { query, queryOne, table, withTransaction } from '../db.js';
import { getDnsProvider, dnsProviders } from '../lib/dns/factory.js';
import { matchPermission, isRecordInScope, checkLevel, md5, permissionMatchesDomain, invalidateAllUserPermissions, type SubPermission } from '../auth.js';
import { localResolve, recordValueMatches } from '../lib/dns/localResolve.js';
import { detectCloudflareProxy } from '../lib/dns/cloudflare.js';
import { defaultRecordLine } from '../lib/dns/defaultLine.js';
import { ConfigDecryptError, decryptConfig, isEncryptedConfig, readAccountConfig } from '../lib/secret.js';
import { findVaultDekForRequest } from '../lib/vault/service.js';
import { audit } from '../lib/audit/context.js';
import { diffFields } from '../lib/audit/mask.js';
import { getEffectivePermissions, getVisibleAccount, isLegacyDomainSessionFor, visibleDomainCondition } from '../lib/accounts/visibility.js';
import { asText, clampLimit, clampOffset, escapeLike, fmtDateTime, hasOwn } from '../lib/util.js';
import { hitRateLimitDistributed } from '../lib/rateLimit.js';
import { getSysKey } from '../config.js';
import { legacyApiAuth } from '../lib/legacyApi.js';
import { invalidateDomainNamesCache } from '../lib/certService.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });
const LEGACY_ALIAS_TYPES = new Set(['aliyun', 'henet', 'powerdns', 'spaceship']);

/** 旧版 /d 参数：缺省用默认值，非法值按 0 处理；保留 MX 优先级 0 的合法语义 */
function legacyNumber(value: any, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** 与旧版 recordTypeSupported 一致：仅 ALIAS 需要额外校验服务商支持 */
function legacyTypeError(accountType: string, type: string): string | null {
  if (String(type || '').trim().toUpperCase() !== 'ALIAS') return null;
  return LEGACY_ALIAS_TYPES.has(String(accountType)) ? null : '当前DNS提供商不支持ALIAS记录';
}

/** 旧版筛选使用 PHP empty() 语义：字符串 "0" 与空值一样视为未填写 */
function legacyEmpty(value: any): boolean {
  return value === undefined || value === null || value === '' || value === '0' || value === 0;
}

function domainKey(v: any): string {
  return String(v ?? '').trim().toLowerCase().replace(/\.$/, '');
}

/** 拼接完整记录名：主机记录为 @ 或空时指向根域名，避免出现 @.example.com */
function recFull(name: string | undefined | null, domain: string): string {
  return !name || name === '@' ? domain : `${name}.${domain}`;
}

const sharedAccountConfigCache = new Map<string, { at: number; config: Record<string, any> }>();
const domainSummaryCache = new Map<string, { at: number; agg: any }>();
const DOMAIN_SUMMARY_TTL_MS = 30_000;
const SHARED_ACCOUNT_CONFIG_TTL = 5 * 60_000;
const SHARED_ACCOUNT_CONFIG_MAX = 100;

function sharedAccountConfigKey(acct: any): string {
  const raw = typeof acct?.config === 'string' ? acct.config : JSON.stringify(acct?.config ?? null);
  return `${acct?.id ?? ''}|${raw}`;
}

async function accountConfigOf(acct: any): Promise<Record<string, any>> {
  if (acct?.visibility === 'private') {
    // 必须绑定当前会话：没有本会话解锁记录时按「已锁定」处理
    const dek = await findVaultDekForRequest(Number(acct.owner_uid));
    const { config, state } = readAccountConfig(acct.config, dek);
    if (state === 'locked') throw new ConfigDecryptError('保险库已锁定，请先解锁');
    if (state === 'error') throw new ConfigDecryptError('私有账户凭证无法解密，请重新填写');
    return config;
  }
  // 共享账户配置只依赖系统密钥，可按“账户 id + 密文”做短缓存；
  // 私有账户配置绑定会话 DEK，绝不能跨请求缓存。
  const key = sharedAccountConfigKey(acct);
  const hit = sharedAccountConfigCache.get(key);
  if (hit && Date.now() - hit.at < SHARED_ACCOUNT_CONFIG_TTL) return hit.config;
  const cfg = decryptConfig(acct?.config);
  if (cfg) {
    if (sharedAccountConfigCache.size >= SHARED_ACCOUNT_CONFIG_MAX) {
      const oldest = sharedAccountConfigCache.keys().next().value;
      if (oldest !== undefined) sharedAccountConfigCache.delete(oldest);
    }
    sharedAccountConfigCache.set(key, { at: Date.now(), config: cfg });
    return cfg;
  }
  if (isEncryptedConfig(acct?.config)) {
    throw new ConfigDecryptError('账户配置无法解密（系统密钥可能已变更），请重新填写账户凭证');
  }
  return {};
}

/** 并发工作池：按 limit 并发执行，保持结果与输入同序，避免批量操作串行 await 拉长请求时长 */
async function runPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  let aborted = false;
  const worker = async () => {
    while (cursor < items.length) {
      // 首个任务出错后不再领取新任务（批量写操作 fail-fast），
      // 避免接口已返回错误、其余 worker 仍在后台继续写云端数据
      if (aborted) return;
      const i = cursor++;
      try {
        results[i] = await fn(items[i], i);
      } catch (e) {
        aborted = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * rrset 型厂商（PowerDNS/AWS 等）的写操作是「读取整个 rrset -> 修改 -> 整体替换」。
 * 同一 name+type 的多条记录并发执行会互相覆盖，必须按 rrset 分组、组内串行。
 */
async function runRecordGroups<T, R>(records: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const groups = new Map<string, Array<{ item: T; index: number }>>();
  for (let i = 0; i < records.length; i++) {
    const row: any = records[i];
    const name = String(row?.Name ?? '').trim().toLowerCase();
    const type = String(row?.Type ?? '').trim().toUpperCase();
    const key = name ? `${name}|${type}` : `record:${String(row?.RecordId ?? i)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push({ item: records[i], index: i });
  }
  const results = new Array<R>(records.length);
  await runPool([...groups.values()], limit, async (group) => {
    for (const { item, index } of group) results[index] = await fn(item, index);
  });
  return results;
}

/** 缓存超限时淘汰最旧的一批（约 10%），避免整表 clear 造成命中率归零 */
function evictOldest<K, V extends { at: number }>(map: Map<K, V>, max: number): void {
  if (map.size < max) return;
  const drop = Math.max(1, Math.floor(max * 0.1));
  const entries = [...map.entries()].sort((a, b) => a[1].at - b[1].at);
  for (let i = 0; i < drop && i < entries.length; i++) map.delete(entries[i][0]);
}

const recordPageCache = new Map<string, { at: number; data: any; bytes: number }>();
const RECORD_PAGE_TTL = 15_000;
const RECORD_PAGE_MAX = 300;
const RECORD_PAGE_MAX_BYTES = 8 * 1024 * 1024;
const RECORD_PAGE_SINGLE_MAX_BYTES = 512 * 1024;
let recordPageCacheBytes = 0;

function evictRecordPageCache(incomingBytes: number): void {
  while (
    recordPageCache.size &&
    (recordPageCache.size >= RECORD_PAGE_MAX || recordPageCacheBytes + incomingBytes > RECORD_PAGE_MAX_BYTES)
  ) {
    let oldestKey: string | undefined;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [k, v] of recordPageCache) {
      if (v.at < oldestAt) {
        oldestAt = v.at;
        oldestKey = k;
      }
    }
    if (oldestKey === undefined) break;
    const old = recordPageCache.get(oldestKey);
    recordPageCacheBytes -= Number(old?.bytes || 0);
    recordPageCache.delete(oldestKey);
  }
}

/** 写操作后立即失效该域名的记录集合/总数缓存，避免普通用户新建后马上修改被判无权限 */
function invalidateDomainRecordCaches(domainId: number): void {
  const key = 'id:' + Number(domainId || 0);
  // 子域名计数缓存只在列表展示中使用，记录变更后异步删除，下一次列表重新拉取云端记录。
  void query(`DELETE FROM ${table('domain_subcount')} WHERE did = ?`, [Number(domainId || 0)]).catch(() => undefined);
  const old = allRecordsCache.get(key);
  if (old) {
    allRecordsCacheBytes -= Number(old.bytes || 0);
    allRecordsCache.delete(key);
  }
  zoneRecordIdCache.delete(key);
  for (const cacheKey of [...recordPageCache.keys()]) {
    if (!cacheKey.startsWith(key + '|')) continue;
    const page = recordPageCache.get(cacheKey);
    recordPageCacheBytes -= Number(page?.bytes || 0);
    recordPageCache.delete(cacheKey);
  }
}

const allRecordsCache = new Map<string, { at: number; list: any[]; bytes: number }>();
const RECORDS_TTL = 60_000;
const RECORDS_CACHE_MAX = 300;
// 缓存同时限制条目数与总字节数，避免大量域名/大记录集把进程内存顶满
const RECORDS_CACHE_MAX_BYTES = 8 * 1024 * 1024;
const RECORDS_SINGLE_MAX_BYTES = 2 * 1024 * 1024;
// 普通用户列表只需要子域名记录数。单域名最多保留这么多条，避免授权域名多时
// 所有域名的完整记录同时驻留内存；超出后标记记录数不可信，由前端提示刷新重试。
const RECORDS_PER_DOMAIN_MAX = 5_000;
let allRecordsCacheBytes = 0;

function evictRecordsCache(incomingBytes: number): void {
  while (allRecordsCache.size && (allRecordsCache.size >= RECORDS_CACHE_MAX || allRecordsCacheBytes + incomingBytes > RECORDS_CACHE_MAX_BYTES)) {
    let oldestKey: string | undefined;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [k, v] of allRecordsCache) {
      if (v.at < oldestAt) {
        oldestAt = v.at;
        oldestKey = k;
      }
    }
    if (oldestKey === undefined) break;
    const old = allRecordsCache.get(oldestKey);
    allRecordsCacheBytes -= Number(old?.bytes || 0);
    allRecordsCache.delete(oldestKey);
  }
}

/** 域名名称不是唯一键（不同账户可接入同名域名），缓存必须按域名 ID 隔离，避免跨租户命中他人记录。 */
function domainCacheKey(d: any): string {
  const id = Number(d?.id || 0);
  if (Number.isFinite(id) && id > 0) return 'id:' + id;
  return 'name:' + Number(d?.aid || 0) + ':' + String(d?.thirdid || '') + ':' + String(d?.name || '');
}

const SUBCOUNT_TTL = 10 * 60_000;
const SUBCOUNT_CHUNK = 500;

function subCountKey(did: any, sub: any): string {
  return Number(did || 0) + ':' + String(sub || '').trim().toLowerCase().replace(/\.+$/, '');
}

async function loadSubCounts(dids: number[]): Promise<Map<string, { count: number; at: number }>> {
  const out = new Map<string, { count: number; at: number }>();
  const uniq = [...new Set(dids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))];
  for (let i = 0; i < uniq.length; i += SUBCOUNT_CHUNK) {
    const chunk = uniq.slice(i, i + SUBCOUNT_CHUNK);
    let rows: any[] = [];
    try {
      rows = await query(
        `SELECT did, sub, record_count, updated_at FROM ${table('domain_subcount')} WHERE did IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
    } catch (e: any) {
      // 缓存表缺失/损坏时按无缓存处理，列表仍可回源云端计算，不能因此整体失败。
      console.warn(`[domains] 读取子域名计数缓存失败：${e?.message || e}`);
      return out;
    }
    for (const row of rows) {
      const at = new Date(row.updated_at).getTime();
      if (!Number.isFinite(at)) continue;
      out.set(subCountKey(row.did, row.sub), { count: Math.max(0, Number(row.record_count) || 0), at });
    }
  }
  return out;
}

async function saveSubCounts(did: number, counts: Map<string, number>): Promise<void> {
  const rows = [...counts.entries()];
  if (!rows.length) return;
  const placeholders = rows.map(() => '(?, ?, ?, NOW())').join(',');
  await query(
    `INSERT INTO ${table('domain_subcount')} (did, sub, record_count, updated_at)
     VALUES ${placeholders}
     ON DUPLICATE KEY UPDATE record_count = VALUES(record_count), updated_at = NOW()`,
    rows.flatMap(([sub, count]) => [did, sub, count]),
  );
}

/** 批量取账户（含 AES 解密配置），避免每条授权各查一次 account */
async function fetchAccountMap(aids: number[]): Promise<Map<number, any>> {
  const map = new Map<number, any>();
  const uniq = [...new Set(aids.map((a) => Number(a)).filter((a) => Number.isFinite(a) && a > 0))];
  if (!uniq.length) return map;
  for (let i = 0; i < uniq.length; i += 400) {
    const part = uniq.slice(i, i + 400);
    const rows = await query(`SELECT * FROM ${table('account')} WHERE id IN (${part.map(() => '?').join(',')})`, part);
    for (const r of rows as any[]) map.set(Number(r.id), r);
  }
  return map;
}

/** 拉取某域名全部解析记录（带 60s 内存缓存），用于统计子域名记录数；acct 可由调用方批量预取后传入。
 *  返回 ok 以区分「记录为空」与「云端拉取失败」：失败时不写缓存，由调用方在行上标记，避免把失败伪装成 0 条。 */
async function fetchAllRecords(d: any, acct?: any): Promise<{ list: any[]; ok: boolean; truncated: boolean }> {
  const cacheKey = domainCacheKey(d);
  const acctRow = acct !== undefined ? acct : await queryOne(`SELECT * FROM ${table('account')} WHERE id = ?`, [d.aid]);
  // 私有账户记录依赖当前会话解锁，不能进入跨会话进程缓存，否则锁定后仍可能读到记录内容
  const cacheable = !!acctRow && acctRow.visibility !== 'private';
  if (cacheable) {
    const cached = allRecordsCache.get(cacheKey);
    if (cached && Date.now() - cached.at < RECORDS_TTL) return { list: cached.list, ok: true, truncated: false };
  }
  let list: any[] = [];
  let ok = false;
  let truncated = false;
  if (acctRow) {
    const provider = getDnsProvider(acctRow.type, await accountConfigOf(acctRow), d.name, d.thirdid);
    if (provider) {
      ok = true;
      let pageSize = 500;
      let prevPageSig = '';
      // 小页厂商会把 500 钳制成 99；10 页会漏掉后续记录，放宽并优先用 total 终止。
      for (let page = 1; page <= 200; page++) {
        const r = await provider.getDomainRecords(page, 500, null, null, null, null, null, null);
        if (r === false) {
          // 云端返回失败：标记失败且不写缓存
          ok = false;
          break;
        }
        if (!r.list || !r.list.length) break;
        // 部分厂商不支持分页参数，每次都会返回同一份全量列表。
        // 以前会把它重复拼接 10 次，导致记录数×10、重复告警和上游调用放大；
        // 页签名一致即视为「没有下一页」，直接结束。
        const sigOf = (x: any) => [x?.RecordId ?? '', x?.Name ?? '', x?.Type ?? '', Array.isArray(x?.Value) ? x.Value.join(',') : x?.Value ?? ''].join('|');
        const pageSig = JSON.stringify([r.list.length, sigOf(r.list[0]), sigOf(r.list[r.list.length - 1])]);
        if (page > 1 && pageSig === prevPageSig) break;
        prevPageSig = pageSig;
        for (const row of r.list) list.push(row);
        const total = Number((r as any).total);
        if (Number.isFinite(total) && total > 0 && list.length >= total) break;
        if (page === 1) pageSize = r.list.length;
        // 返回条数不足一页即结束，不依赖厂商 total（部分厂商 total 只代表本页条数）
        if (r.list.length < pageSize) break;
        if (list.length >= RECORDS_PER_DOMAIN_MAX) {
          truncated = true;
          break;
        }
      }
    }
  }
  if (ok && cacheable && !truncated) {
    const bytes = Buffer.byteLength(JSON.stringify(list));
    if (bytes <= RECORDS_SINGLE_MAX_BYTES) {
      evictRecordsCache(bytes);
      const prev = allRecordsCache.get(cacheKey);
      if (prev) {
        allRecordsCacheBytes -= Number(prev.bytes || 0);
        allRecordsCache.delete(cacheKey);
      }
      allRecordsCache.set(cacheKey, { at: Date.now(), list, bytes });
      allRecordsCacheBytes += bytes;
    }
  }
  return { list, ok, truncated };
}

/** 一次拉取域名下的全部解析记录并建立 RecordId 索引，供批量判权复用，避免逐条全量翻页 */
async function fetchProviderRecordMap(provider: any): Promise<Map<string, any> | null> {
  const map = new Map<string, any>();
  let pageSize = 500;
  for (let page = 1; page <= 200; page++) {
    const r = await provider.getDomainRecords(page, 500, null, null, null, null, null, null).catch(() => false);
    if (r === false) return null;
    if (!r.list || !r.list.length) return map;
    const before = map.size;
    for (const item of r.list) map.set(String(item.RecordId), item);
    const total = Number((r as any).total);
    if (Number.isFinite(total) && total > 0 && map.size >= total) break;
    if (page === 1) pageSize = r.list.length;
    if (r.list.length < pageSize) break;
    // 厂商忽略分页参数时会反复返回同一页；没有新记录就停，避免按页数重复拉全量。
    if (map.size === before) break;
  }
  return map;
}

async function getUserPerms(req: any): Promise<{ admin: boolean; perms: SubPermission[] }> {
  if (Number(req.user?.level ?? 0) >= 2) return { admin: true, perms: [] };
  return { admin: false, perms: await getEffectivePermissions(req.user) };
}

type PermDomain = { id?: number; aid?: number; name: string };

function domainPerms(perms: SubPermission[], domain: PermDomain): SubPermission[] {
  return perms.filter((p) => permissionMatchesDomain(p, domain.name, domain));
}

/** 写操作权限校验，返回错误信息；为空表示允许 */
function writeErr(acc: { admin: boolean; perms: SubPermission[] }, domain: PermDomain, recordName: string): string | null {
  if (acc.admin) return null;
  const m = matchPermission(acc.perms, domain.name, String(recordName ?? ''), domain);
  if (m < 0) return '无权限操作该子域名';
  if (m === 1) return '该子域名仅查看，禁止修改';
  return null;
}

/** 校验记录实际归属：provider 仅凭 RecordId 定位记录，需确认其属于当前域名，避免跨域名越权改/删 */
function recordOwnedByDomain(cur: any, domainName: string): boolean {
  const d = cur && cur.Domain;
  if (!d) return true; // 部分厂商不返回 Domain，交由子域名权限校验兜底
  const norm = (s: any) => String(s ?? '').trim().toLowerCase().replace(/\.$/, '');
  return norm(d) === norm(domainName);
}

// 多个厂商适配层把 getDomainRecordInfo 返回的 Domain 直接写成"当前域名"，
// 单看该字段无法证明记录归属。权威判定是「该 RecordId 是否出现在本域名的记录列表中」，
// 因此这里按域名缓存一份 RecordId 集合（60s），避免每次写操作都全量翻页。
const zoneRecordIdCache = new Map<string, { at: number; ids: Set<string>; complete: boolean }>();
const ZONE_RECORD_ID_TTL = 60_000;
const ZONE_RECORD_ID_MAX = 500;

async function zoneRecordIdSet(provider: any, d: any, acct: any): Promise<{ ids: Set<string>; complete: boolean } | null> {
  const cacheKey = domainCacheKey(d);
  const cacheable = !!acct && acct.visibility !== 'private';
  if (cacheable) {
    const hit = zoneRecordIdCache.get(cacheKey);
    if (hit && Date.now() - hit.at < ZONE_RECORD_ID_TTL) return { ids: hit.ids, complete: hit.complete };
  }
  const ids = new Set<string>();
  let complete = true;
  let pageSize = 500;
  for (let page = 1; page <= 10; page++) {
    const r: any = await Promise.resolve()
      .then(() => provider.getDomainRecords(page, 500, null, null, null, null, null, null))
      .catch(() => false);
    if (r === false) return null;
    const list: any[] = Array.isArray(r?.list) ? r.list : [];
    if (!list.length) break;
    const before = ids.size;
    for (const item of list) if (item && item.RecordId !== undefined) ids.add(String(item.RecordId));
    if (page === 1) pageSize = list.length;
    if (list.length < pageSize) break;
    if (ids.size === before) {
      // 分页没有前进，无法证明已经取全，交给定向查询兜底。
      complete = false;
      break;
    }
    if (page === 10) complete = false;
  }
  if (cacheable) {
    if (zoneRecordIdCache.size > ZONE_RECORD_ID_MAX) zoneRecordIdCache.clear();
    zoneRecordIdCache.set(cacheKey, { at: Date.now(), ids, complete });
  }
  return { ids, complete };
}

/**
 * 大 Zone 的定向归属校验：按「记录名 + 类型」查询当前 Zone，命中 RecordId 才算本域名记录。
 * 全量列表翻页不完整时用它兜底，避免 zone 记录数超过翻页上限（如按 100/页分页的厂商
 * 在千条级就会 complete=false）导致所有普通用户都无法改记录。
 */
async function recordIdInFilteredList(
  provider: any,
  name: any,
  type: any,
  recordId: any,
): Promise<boolean> {
  const rn = String(name ?? '').trim();
  if (!rn) return false;
  let pageSize = 100;
  for (let page = 1; page <= 10; page++) {
    const r: any = await Promise.resolve()
      .then(() => provider.getDomainRecords(page, 100, null, rn, null, type || null, null, null))
      .catch(() => false);
    if (r === false) return false;
    const list: any[] = Array.isArray(r?.list) ? r.list : [];
    for (const item of list) if (item && String(item.RecordId) === String(recordId)) return true;
    if (!list.length) break;
    if (page === 1) pageSize = list.length;
    if (list.length < pageSize) break;
    if (typeof r?.total === 'number' && page * pageSize >= Number(r.total)) break;
  }
  return false;
}

/** 记录归属守卫：必须能证明该 RecordId 属于本域名（fail-closed） */
async function recordBelongsToDomain(
  provider: any,
  info: { domain: any; account: any },
  recordId: any,
  cur: any,
): Promise<boolean> {
  if (cur && cur.Domain && !recordOwnedByDomain(cur, info.domain.name)) return false;
  const set = await zoneRecordIdSet(provider, info.domain, info.account);
  // 列表拉取失败：不放行。多个适配层会把 Domain 直接写成当前域名，
  // 单看该字段无法证明记录归属；误判的代价是跨域名改/删他人记录。
  if (!set) return false;
  if (set.ids.has(String(recordId))) return true;
  if (set.complete) return false;
  // 超大 Zone 只取了前 N 条：用记录名+类型定向确认，而不是退回可伪造的 Domain 字段
  return recordIdInFilteredList(provider, cur?.Name, cur?.Type, recordId);
}

/** 校验域名是否存在于该云账户的 Zone 列表中，并返回云端 Zone ID（客户端传入的 thirdid 不可信） */
async function resolveCloudZone(acct: any, domainName: string): Promise<{ ok: boolean; thirdid?: string }> {
  let provider: any;
  try {
    provider = getDnsProvider(acct.type, await accountConfigOf(acct), domainName, null);
  } catch {
    return { ok: false };
  }
  if (!provider) return { ok: false };
  const key = (v: any) => String(v || '').trim().toLowerCase().replace(/\.$/, '');
  const want = key(domainName);
  let fetched = 0;
  let prevSignature = '';
  for (let page = 1; page <= 20; page++) {
    const res: any = await Promise.resolve()
      .then(() => provider.getDomainList(null, page, 100))
      .catch(() => false);
    if (res === false) return { ok: false };
    const list: any[] = Array.isArray(res?.list) ? res.list : [];
    const signature = list
      .map((row: any) => String(row?.DomainId ?? row?.domainId ?? row?.ZoneId ?? row?.zone_id ?? row?.id ?? row?.thirdid ?? row?.name ?? ''))
      .join('|');
    if (signature && signature === prevSignature) break;
    prevSignature = signature;
    fetched += list.length;
    for (const row of list) {
      if (key(row?.name || row?.Domain || row?.domain) !== want) continue;
      const id = row.DomainId ?? row.domainId ?? row.ZoneId ?? row.zone_id ?? row.id ?? row.thirdid;
      return { ok: true, thirdid: id === undefined || id === null ? undefined : String(id) };
    }
    // 厂商可能把每页条数压到 100 以下（Cloudflare per_page 上限为 50），
    // 必须优先用 total 判断是否还有下一页，否则第 51 个之后的 Zone 永远搜不到。
    const total = Number(res?.total || 0);
    if (!list.length) break;
    if (total > 0 ? fetched >= total : list.length < 100) break;
  }
  return { ok: false };
}

/** 普通用户记录列表过滤：只保留授权子域名树内的记录 */
function filterRecords(acc: { admin: boolean; perms: SubPermission[] }, domain: PermDomain, list: any[]): any[] {
  if (acc.admin) return list;
  const subs = new Set<string>();
  let full = false;
  for (const p of domainPerms(acc.perms, domain)) {
    if (!p.sub) {
      full = true;
      break;
    }
    subs.add(p.sub);
  }
  if (full) return list;
  return list.filter((r: any) => {
    for (const s of subs) if (isRecordInScope(r.Name, s)) return true;
    return false;
  });
}

/** 返回当前用户对某域名的访问信息，供前端控制写操作按钮 */
function buildAccess(acc: { admin: boolean; perms: SubPermission[] }, domain: PermDomain) {
  if (acc.admin) return { admin: true, readonly: false, writable: true, subs: [] };
  const mine = domainPerms(acc.perms, domain);
  const writable = mine.some((p) => Number(p.readonly) !== 1);
  return { admin: false, readonly: !writable, writable, subs: mine.map((p) => p.sub).filter(Boolean) };
}

/**
 * 旧版 API 的子域名视角：仅单一子域名授权的用户，把该子域名当作独立域名对外呈现，
 * 避免返回主域名名称与整域名解析数。多子域名授权存在命名歧义，仍按原整域名行为。
 */
function legacySingleSub(acc: { admin: boolean; perms: SubPermission[] }, domain: PermDomain): string | null {
  if (acc.admin) return null;
  const mine = domainPerms(acc.perms, domain);
  if (!mine.length || mine.some((p) => !p.sub)) return null;
  const subs = [
    ...new Set(
      mine
        .map((p) => String(p.sub || '').trim().toLowerCase().replace(/\.+$/, ''))
        .filter(Boolean),
    ),
  ];
  return subs.length === 1 ? subs[0] : null;
}

/** 子域名视角下，把上游记录名（相对主域名）转为相对授权子域名的名称 */
function legacyRecordNameOut(name: any, sub: string): string {
  const n = String(name ?? '').trim().toLowerCase().replace(/\.+$/, '');
  if (n === sub) return '@';
  if (n.endsWith('.' + sub)) return String(name).slice(0, -(sub.length + 1));
  return String(name ?? '');
}

/** 子域名视角下，把客户端提交的相对名称还原为上游记录名 */
function legacyRecordNameIn(name: any, sub: string): string {
  const raw = String(name ?? '').trim();
  const n = raw.toLowerCase().replace(/\.+$/, '');
  if (!n || n === '@') return sub;
  if (n === sub || n.endsWith('.' + sub)) return raw;
  return `${raw}.${sub}`;
}

/** 旧版 API 的单子域名解析数量；优先读缓存，必要时回源云端统计并落库 */
async function legacySubCount(info: { domain: any; account: any }, sub: string): Promise<number | null> {
  const did = Number(info.domain?.id);
  const cached = await loadSubCounts([did]);
  const hit = cached.get(subCountKey(did, sub));
  if (hit && Date.now() - hit.at < SUBCOUNT_TTL) return hit.count;
  try {
    const res = await fetchAllRecords(info.domain, info.account);
    if (!res.ok || res.truncated) return null;
    const count = (res.list || []).filter((r: any) => isRecordInScope(r.Name, sub)).length;
    await saveSubCounts(did, new Map([[sub, count]])).catch(() => undefined);
    return count;
  } catch {
    return null;
  }
}

async function getDomainWithAccount(domainId: number, user?: any) {
  const d = await queryOne(`SELECT * FROM ${table('domain')} WHERE id = ?`, [domainId]);
  if (!d) return null;
  const acct = await queryOne(`SELECT * FROM ${table('account')} WHERE id = ?`, [d.aid]);
  if (!acct) return null;
  // 私有账户仅所有者可见；管理员和获得子域名授权的用户都不能借域名 ID 使用他人云凭据。
  // 旧版快捷登录是一次性域名授权，可直接访问签名指定的域名（含其私有账户）。
  if (
    user &&
    acct.visibility === 'private' &&
    Number(acct.owner_uid) !== Number(user.uid) &&
    !isLegacyDomainSessionFor(user, d.id)
  ) {
    return null;
  }
  return { domain: d, account: acct };
}

/** 域名被删除/重新接入时清理同名权限，避免旧授权在新域名上继续生效 */
async function clearDomainPermissions(
  names: string[],
  run: (sql: string, params?: any[]) => Promise<any> = query,
  excludeDomainIds: number[] = [],
): Promise<void> {
  const list = [...new Set(names.map((n) => String(n || '').trim().toLowerCase().replace(/\.$/, '')).filter(Boolean))];
  if (!list.length) return;
  // 不同账户允许接入同名域名：只有当前名称已无其他域名行时才清理权限，
  // 否则删除 A 账户的 example.com 会误删 B 账户同名域名的所有授权。
  const ex = excludeDomainIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const exSql = ex.length ? ` AND id NOT IN (${ex.map(() => '?').join(',')})` : '';
  const remain: any = await runDomainNorm(
    (sql, params) => run(sql, params),
    `SELECT COUNT(*) AS c FROM ${table('domain')} WHERE ${domainNameNorm()} IN (${list.map(() => '?').join(',')})${exSql}`,
    [...list, ...ex],
  );
  if (Number(remain?.[0]?.c || 0) > 0) return;
  await run(`DELETE FROM ${table('permission')} WHERE LOWER(domain) IN (${list.map(() => '?').join(',')})`, list);
}

/** 该 DNS 域名是否仍被证书订单引用（含通配符/子域名订单） */
async function certOrdersUsingDomain(name: string): Promise<number[]> {
  const key = String(name || '').trim().toLowerCase().replace(/\.$/, '');
  if (!key) return [];
  const rows: any[] = await query(
    `SELECT DISTINCT O.id FROM ${table('cert_domain')} CD JOIN ${table('cert_order')} O ON O.id = CD.oid
      WHERE LOWER(CD.domain) = ? OR LOWER(CD.domain) LIKE ?`,
    [key, '%.' + key],
  );
  return rows.map((r) => Number(r.id)).filter((n) => n > 0);
}

export default async function domainRoutes(app: FastifyInstance) {
  const auth = authenticate(app);

  // ============ 域名管理 ============
  app.get('/api/domains', auth, async (req: any) => {
    if (!(await hitRateLimitDistributed(`cloud:domains:${req.user.uid}`, 60, 60_000))) return { code: -1, msg: '请求过于频繁，请稍后再试' };
    const acc = await getUserPerms(req);
    const kw = String(req.query?.kw || '').trim();
    const fromSql = `FROM ${table('domain')} A LEFT JOIN ${table('account')} B ON A.aid = B.id`;
    const select = `SELECT A.*, B.type AS account_type, B.name AS account_name,
              B.visibility AS account_visibility, B.owner_uid AS account_owner
       ${fromSql}`;
    // 普通用户先在 SQL 层按授权域名收口，避免把全站域名读入内存后再过滤
    const permNames = acc.admin
      ? []
      : [...new Set(acc.perms.map((p) => domainKey(p.domain)).filter(Boolean))];
    const basic = String(req.query?.basic || '') === '1';
    // 管理员默认分页；普通用户同样分页，显式 limit=0 才全量。
    // basic=1 是记录复制页的轻量选择器，未显式传 limit 时保留全量语义。
    const hasLimit = req.query?.limit !== undefined;
    const wantFull = hasLimit && Number(req.query.limit) === 0;
    const pageSize = acc.admin && !basic
      ? wantFull
        ? 0
        : hasLimit
          ? clampLimit(req.query.limit, 200, 1000)
          : 500
      : acc.admin
        ? 0
        : wantFull
          ? 0
          : hasLimit
            ? clampLimit(req.query.limit, 200, 1000)
            : basic
              ? 0
              : 500;
    const pageOffset = clampOffset(req.query?.offset);
    // 关键词搜索需要保留子域名授权的匹配语义，普通用户先取授权域名再在内存中过滤。
    const queryPageSize = !acc.admin && kw ? 0 : pageSize;
    const pageSql = queryPageSize ? ' LIMIT ? OFFSET ?' : '';
    const pageParams = queryPageSize ? [queryPageSize, pageOffset] : [];
    // 管理员关键词检索与私有账户过滤下推到 SQL：避免为了一个关键词把全站域名读入内存再过滤。
    const adminWhereParts: string[] = [];
    const adminWhereParams: any[] = [];
    if (acc.admin) {
      adminWhereParts.push(`(B.visibility IS NULL OR B.visibility <> 'private' OR B.owner_uid = ?)`);
      adminWhereParams.push(req.user.uid);
    }
    if (acc.admin && kw) {
      // 用户输入的 % 和 _ 按字面量匹配，避免一个通配符把全站域名算进搜索结果。
      const like = `%${escapeLike(kw)}%`;
      adminWhereParts.push(
        `(A.name LIKE ? ESCAPE '!' OR A.remark LIKE ? ESCAPE '!' OR EXISTS (SELECT 1 FROM ${table('domain_alias')} DA WHERE DA.did = A.id AND DA.name LIKE ? ESCAPE '!'))`,
      );
      adminWhereParams.push(like, like, like);
    }
    const adminWhere = adminWhereParts.length ? ` WHERE ${adminWhereParts.join(' AND ')}` : '';
    let rows: any[] = [];
    let pageTotal = 0;
    if (acc.admin) {
      rows = await query(`${select}${adminWhere} ORDER BY A.id DESC${pageSql}`, [...adminWhereParams, ...pageParams]);
      pageTotal = rows.length;
    } else {
      // 普通用户按有效权限精确下推：aid/domainId 必须参与，不能只按域名名称预过滤，
      // 否则同名域名会把其他账户的行带进来，也让 pageTotal 算错。
      const scope = await visibleDomainCondition(req.user, 'A', 'B', acc.perms);
      rows = await queryDomainNorm(
        `${select} WHERE ${scope.sql} ORDER BY A.id DESC${queryPageSize ? ' LIMIT ? OFFSET ?' : ''}`,
        [...scope.params, ...(queryPageSize ? [queryPageSize, pageOffset] : [])],
      );
      if (queryPageSize) {
        const countRow = await queryOneDomainNorm(
          `SELECT COUNT(*) AS total ${fromSql} WHERE ${scope.sql}`,
          scope.params,
        );
        pageTotal = Number(countRow?.total || 0);
      } else {
        pageTotal = rows.length;
      }
    }
    let pageSummary: Record<string, number> | null = null;
    if (acc.admin && pageSize) {
      try {
        // 全表 GROUP BY 汇总按筛选条件缓存 30 秒：翻页/刷新不重复扫全表
        const sumKey = `${adminWhere}|${JSON.stringify(adminWhereParams)}`;
        const sumHit = domainSummaryCache.get(sumKey);
        let agg: any = null;
        if (sumHit && Date.now() - sumHit.at < DOMAIN_SUMMARY_TTL_MS) {
          agg = sumHit.agg;
        } else {
          agg = await queryOne(
            `SELECT COUNT(*) AS total,
                    SUM(CASE WHEN A.checkstatus = 2 THEN 1 ELSE 0 END) AS queryFailed,
                    SUM(CASE WHEN A.is_notice = 1 THEN 1 ELSE 0 END) AS noticeOn,
                    SUM(CASE WHEN A.checkstatus <> 2 THEN COALESCE(A.recordcount, 0) ELSE 0 END) AS recordTotal,
                    COUNT(DISTINCT CASE WHEN A.cid IS NOT NULL AND A.cid <> 0 THEN A.cid END) AS categoryCount,
                    SUM(CASE WHEN A.expiretime IS NOT NULL AND A.expiretime <> '' AND A.expiretime < NOW() THEN 1 ELSE 0 END) AS expired
             FROM ${table('domain')} A LEFT JOIN ${table('account')} B ON A.aid = B.id${adminWhere}`,
            adminWhereParams,
          );
          if (domainSummaryCache.size >= 50) domainSummaryCache.clear();
          domainSummaryCache.set(sumKey, { at: Date.now(), agg });
        }
        pageTotal = Number(agg?.total || 0);
        pageSummary = {
          total: pageTotal,
          queryFailed: Number(agg?.queryFailed || 0),
          noticeOn: Number(agg?.noticeOn || 0),
          recordTotal: Number(agg?.recordTotal || 0),
          categoryCount: Number(agg?.categoryCount || 0),
          expired: Number(agg?.expired || 0),
        };
      } catch (e: any) {
        // 汇总统计失败不能连累列表：例如旧库缺少某列或日期格式脏数据。
        // 至少用 COUNT(*) 保住分页总数，其余指标交给前端按当前页降级计算。
        console.warn(`[domains] 汇总统计失败，列表继续返回：${e?.message || e}`);
        try {
          const countRow: any = await queryOne(
            `SELECT COUNT(*) AS total FROM ${table('domain')} A LEFT JOIN ${table('account')} B ON A.aid = B.id${adminWhere}`,
            adminWhereParams,
          );
          pageTotal = Number(countRow?.total || 0);
        } catch {
          pageTotal = rows.length;
        }
      }
    }
    let categories: any[] = [];
    try {
      categories = await query(`SELECT id, name FROM ${table('domain_category')} ORDER BY sort ASC`);
    } catch (e: any) {
      console.warn(`[domains] 读取域名分类失败，列表继续返回：${e?.message || e}`);
    }
    const catMap = Object.fromEntries(categories.map((c: any) => [c.id, c.name]));
    const visibleRows = (rows as any[]).filter(
      (r) =>
        r.account_visibility !== 'private' ||
        Number(r.account_owner) === Number(req.user.uid) ||
        isLegacyDomainSessionFor(req.user, r.id),
    );
    const allowedRows = acc.admin ? visibleRows : visibleRows.filter((r: any) => domainPerms(acc.perms, r).length > 0);
    if (!acc.admin && !queryPageSize) pageTotal = allowedRows.length;
    let data = allowedRows.map((r: any) => ({ ...r, category_name: catMap[r.cid] || '' }));
    // 轻量清单：记录页只需要域名名称，避免为了一个名称下载完整域名对象与云端统计
    if (basic) {
      return { code: 0, data: allowedRows.map((r: any) => ({ id: r.id, name: r.name })) };
    }
    if (acc.admin) {
      data = data.map((r: any) => {
        delete r.account_visibility;
        delete r.account_owner;
        delete r.name_norm;
        return r;
      });
    } else {
      const pairs: { p: SubPermission; d: any }[] = [];
      for (const p of acc.perms) {
        for (const r of data) {
          if (permissionMatchesDomain(p, r.name, r)) pairs.push({ p, d: r });
        }
      }
      // 按域名聚合授权：同一域名只拉取一次云端记录，避免多子域名授权重复请求
      const rowPerms = new Map<number, { d: any; perms: SubPermission[] }>();
      for (const { p, d } of pairs) {
        const key = Number(d.id);
        const row = rowPerms.get(key);
        if (row) row.perms.push(p);
        else rowPerms.set(key, { d, perms: [p] });
      }
      // 只有子域名授权需要云端记录；整域名授权直接读本地记录数，无需取账户配置。
      const needAccounts = [...rowPerms.values()].some(({ perms }) => perms.some((p) => !!p.sub));
      const acctMap = needAccounts
        ? await fetchAccountMap([...rowPerms.values()].map(({ d }) => Number(d.aid)))
        : new Map<number, any>();
      const subCountCache = needAccounts ? await loadSubCounts([...rowPerms.keys()]) : new Map<string, { count: number; at: number }>();
      const domainResult = new Map<number, { total: number; counts: Map<string, number>; countOk: boolean }>();
      const entries = [...rowPerms.entries()];
      let cursor = 0;
      // 并发工作池：最多 8 个域名同时拉取云端记录（原实现为串行，M 条授权 ≈ M 次 DB + 最多 10M 次 HTTP）
      const worker = async () => {
        while (cursor < entries.length) {
          const [rowId, { d, perms }] = entries[cursor++];
          const acctRow = acctMap.get(Number(d.aid));
          // 整域名授权直接使用本地记录数：列表页不再为每条授权发起一次云端计数。
          const localTotal = Number(d.recordcount || 0);
          const subPerms = perms.filter((p) => !!p.sub);
          const hasSub = subPerms.length > 0;
          // 私有账户的聚合计数同样不进入持久缓存，避免锁屏/换会话后仍能看到上次的记录规模。
          const subCountCacheable = !!acctRow && acctRow.visibility !== 'private';
          if (
            hasSub &&
            subCountCacheable &&
            subPerms.every((p) => {
              const hit = subCountCache.get(subCountKey(rowId, p.sub));
              return !!hit && Date.now() - hit.at < SUBCOUNT_TTL;
            })
          ) {
            const counts = new Map<string, number>();
            for (const p of subPerms) counts.set(String(p.sub), subCountCache.get(subCountKey(rowId, p.sub))?.count || 0);
            domainResult.set(rowId, { total: localTotal, counts, countOk: true });
            continue;
          }
          try {
            const recordsRes = hasSub
              ? await fetchAllRecords(d, acctRow)
              : { list: [] as any[], ok: true, truncated: false };
            // 只保留每个子域名的计数，不把完整记录数组挂在 domainResult 上跨域名累积。
            const counts = new Map<string, number>();
            const updates = new Map<string, number>();
            if (hasSub) {
              for (const p of subPerms) {
                const count = (recordsRes.list || []).filter((r: any) => isRecordInScope(r.Name, p.sub)).length;
                counts.set(String(p.sub), count);
                updates.set(String(p.sub), count);
              }
              // 只在完整拉取成功后落库；失败/截断时保留旧缓存并标记不可信。
              if (subCountCacheable && recordsRes.ok && !recordsRes.truncated) {
                await saveSubCounts(rowId, updates).catch(() => undefined);
              }
            }
            domainResult.set(rowId, { total: localTotal, counts, countOk: recordsRes.ok && !recordsRes.truncated });
          } catch {
            // 单个域名云端拉取失败时降级为库内记录数，并标记「记录数不可信」，避免把失败伪装成 0 条
            domainResult.set(rowId, { total: Number(d.recordcount || 0), counts: new Map(), countOk: false });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(8, entries.length) }, worker));

      // 按原授权顺序输出，保持与既有行为一致
      const out: any[] = [];
      for (const { p, d } of pairs) {
        const res = domainResult.get(Number(d.id));
        const cnt = p.sub
          ? res?.counts.get(String(p.sub)) ?? 0
          : res?.total ?? Number(d.recordcount || 0);
        // 普通用户不需要知道底层云账号别名，剔除避免信息泄露
        const dSafe = { ...d };
        delete dSafe.name_norm;
        delete dSafe.account_type;
        delete dSafe.account_name;
        delete dSafe.account_visibility;
        delete dSafe.account_owner;
        // 普通用户不需要云端账户/Zone 标识，避免用于定向探测
        delete dSafe.aid;
        delete dSafe.thirdid;
        out.push({
          ...dSafe,
          recordcount: cnt,
          _count_error: p.sub ? !(res && res.countOk) : false,
          expiretime: p.expiretime || d.expiretime || null,
          checkstatus: p.expiretime ? 1 : d.checkstatus,
          _key: `${d.id}:${p.sub || ''}`,
          _sub: p.sub || '',
          _readonly: Number(p.readonly || 0),
          _owner: d.account_visibility === 'private' && Number(d.account_owner) === Number(req.user.uid),
          _base_name: d.name,
          name: p.sub ? `${p.sub}.${d.name}` : d.name,
        });
      }
      data = out;
    }

    // 关键词搜索：仅匹配本地数据（主域名 / 备注 / 别名子域名）；
    // 子域名（解析记录）匹配由 /api/records/search 负责，避免在此重复拉取云端记录
    if (kw) {
      const k = kw.toLowerCase();
      const aliasRows: any[] = await query(`SELECT did, name FROM ${table('domain_alias')}`);
      const aliasMap = new Map<number, string[]>();
      for (const a of aliasRows) {
        const arr = aliasMap.get(Number(a.did)) || [];
        arr.push(String(a.name || '').toLowerCase());
        aliasMap.set(Number(a.did), arr);
      }
      const baseNameOf = (d: any) => String(d._base_name || d.name || '').toLowerCase();

      const localHits: any[] = [];
      for (const d of data) {
        const base = baseNameOf(d);
        const hit =
          base.includes(k) ||
          String(d.name || '').toLowerCase().includes(k) ||
          String(d.remark || '').toLowerCase().includes(k) ||
          (aliasMap.get(Number(d.id)) || []).some((name) => name.includes(k));
        if (hit) localHits.push(d);
      }
      data = localHits.sort((a: any, b: any) => Number(b.id) - Number(a.id));
    }
    if (!acc.admin && kw) {
      pageTotal = data.length;
      // 子域名授权可能在展开后才命中关键词，因此这一分支在内存过滤后再按页切分。
      if (pageSize) data = data.slice(pageOffset, pageOffset + pageSize);
    }
    return pageSize && acc.admin
      ? { code: 0, data, total: pageTotal, size: pageSize, offset: pageOffset, summary: pageSummary }
      : !acc.admin
        ? { code: 0, data, total: pageTotal, ...(pageSize ? { size: pageSize, offset: pageOffset } : {}) }
        : { code: 0, data };
  });

  // 解析记录搜索：按主机记录（子域名）或备注跨域模糊检索，返回可编辑的解析记录条目
  // 供「域名列表」搜索在本地无命中时原地展示记录卡片
  app.get('/api/records/search', auth, async (req: any) => {
    if (!(await hitRateLimitDistributed(`cloud:records-search:${req.user.uid}`, 30, 60_000))) return { code: -1, msg: '请求过于频繁，请稍后再试' };
    const acc = await getUserPerms(req);
    const kw = String(req.query?.kw || '').trim().toLowerCase();
    if (!kw) return { code: 0, data: [] };
    const permNames = acc.admin
      ? []
      : [...new Set(acc.perms.map((p) => domainKey(p.domain)).filter(Boolean))];
    // 只取搜索实际需要的列，并在 SQL 层按授权域名收口
    const select = `SELECT A.id, A.name, A.aid, A.thirdid FROM ${table('domain')} A`;
    const targets = acc.admin
      ? ((await query(`${select} ORDER BY A.id DESC`)) as any[])
      : permNames.length
        ? ((await queryDomainNorm(
            `${select} WHERE ${domainNameNorm('A')} IN (${permNames.map(() => '?').join(',')}) ORDER BY A.id DESC`,
            permNames,
          )) as any[])
        : [];
    // 批量取账户，避免逐个域名查 account
    const acctMap = await fetchAccountMap(targets.map((t: any) => Number(t.aid)));
    const visibleTargets = targets.filter((t: any) => {
      const a = acctMap.get(Number(t.aid));
      if (a && a.visibility === 'private' && Number(a.owner_uid) !== Number(req.user.uid)) return false;
      return acc.admin || acc.perms.some((p) => permissionMatchesDomain(p, t.name, t));
    });
    const LIMIT = 200;
    // 单次搜索最多扫描的域名数：避免一个不匹配关键词把全部域名的记录全量拉一遍
    const MAX_SCAN_DOMAINS = 30;
    const scanTargets = visibleTargets.slice(0, MAX_SCAN_DOMAINS);
    const out: any[] = [];
    let providerTruncated = false;
    let cursor = 0;
    const worker = async () => {
      while (cursor < scanTargets.length && out.length < LIMIT) {
        const d = scanTargets[cursor++];
        if (out.length >= LIMIT) return;
        try {
          const res = await fetchAllRecords(d, acctMap.get(Number(d.aid)));
          if (res.truncated) providerTruncated = true;
          const list = res.list;
          for (const r of list || []) {
            // 命中上限即早停，避免为返回 200 条而全量拉取所有域名
            if (out.length >= LIMIT) return;
            const n = String(r?.Name ?? '').toLowerCase();
            const full = n === '@' ? String(d.name).toLowerCase() : `${n}.${String(d.name).toLowerCase()}`;
            const remark = String(r?.Remark ?? '').toLowerCase();
            // 模糊匹配：主机记录 / 完整子域名 / 解析记录备注
            if (!n.includes(kw) && !full.includes(kw) && !remark.includes(kw)) continue;
            if (acc.admin) {
              out.push({ ...r, did: d.id, Domain: d.name, _writable: true });
            } else {
              const m = matchPermission(acc.perms, d.name, r.Name, d);
              if (m < 0) continue;
              out.push({ ...r, did: d.id, Domain: d.name, _writable: m === 0 });
            }
          }
        } catch {
          // 单个域名记录拉取失败忽略
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, scanTargets.length) }, worker));
    // 并发早停会让「先跑到上限」的 worker 决定结果集，且可能丢弃后续匹配；
    // 明确返回 truncated 让前端提示「结果过多，请细化关键词」，避免用户误以为结果完整
    const truncated = out.length >= LIMIT || visibleTargets.length > scanTargets.length || providerTruncated;
    return { code: 0, data: out.slice(0, LIMIT), truncated };
  });

  app.get('/api/domains/categories', auth, async () => {
    const rows = await query(`SELECT * FROM ${table('domain_category')} ORDER BY sort ASC, id ASC`);
    return { code: 0, data: rows };
  });

  app.post('/api/domains/categories', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const b = req.body || {};
    const name = asText(b.name, 64);
    const remark = asText(b.remark, 255);
    const sort = Math.trunc(Number(b.sort) || 0);
    if (!name) return { code: -1, msg: '分类名不能为空' };
    if (await queryOne(`SELECT id FROM ${table('domain_category')} WHERE name = ?`, [name])) {
      return { code: -1, msg: '分类名称已存在' };
    }
    await query(`INSERT INTO ${table('domain_category')} (name, remark, sort, addtime) VALUES (?, ?, ?, NOW())`, [name, remark, sort]);
    audit(req, { targetType: 'domain', targetName: name, summary: `新建域名分组 ${name}` });
    return { code: 0, msg: '添加分类成功' };
  });

  app.put('/api/domains/categories/:id', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT * FROM ${table('domain_category')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '分类不存在' };
    const b = req.body || {};
    const sets: string[] = [];
    const params: any[] = [];
    if (b.name !== undefined) {
      const name = asText(b.name, 64);
      if (!name) return { code: -1, msg: '分类名不能为空' };
      if (await queryOne(`SELECT id FROM ${table('domain_category')} WHERE name = ? AND id <> ?`, [name, id])) {
        return { code: -1, msg: '分类名称已存在' };
      }
      sets.push('name = ?');
      params.push(name);
    }
    if (b.remark !== undefined) {
      sets.push('remark = ?');
      params.push(asText(b.remark, 255));
    }
    if (b.sort !== undefined) {
      sets.push('sort = ?');
      params.push(Math.trunc(Number(b.sort) || 0));
    }
    if (!sets.length) return { code: -1, msg: '没有可更新的字段' };
    params.push(id);
    await query(`UPDATE ${table('domain_category')} SET ${sets.join(', ')} WHERE id = ?`, params);
    audit(req, { targetType: 'domain', targetName: String(b.name || row.name || ''), summary: `更新域名分类 #${id}` });
    return { code: 0, msg: '修改分类成功' };
  });

  app.delete('/api/domains/categories/:id', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT * FROM ${table('domain_category')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '分类不存在' };
    await query(`UPDATE ${table('domain')} SET cid = 0 WHERE cid = ?`, [id]);
    await query(`DELETE FROM ${table('domain_category')} WHERE id = ?`, [id]);
    audit(req, { targetType: 'domain', targetName: String(row.name || ''), summary: `删除域名分类 #${id}` });
    return { code: 0, msg: '删除分类成功' };
  });

  // 从 DNS 账户拉取云端域名列表（用于添加）
  app.get('/api/dns/accounts/:aid/pull', auth, async (req: any) => {
    const { aid } = req.params as any;
    const acct = await getVisibleAccount('account', Number(aid), req.user);
    if (!acct) return { code: -1, msg: '账户不存在' };
    const provider = getDnsProvider(acct.type, await accountConfigOf(acct), '', null);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    // 按 total 翻页拉全量；最多 200 页作为安全上限，避免厂商忽略分页参数时无限循环。
    const cloud: any[] = [];
    let total = 0;
    let prevSignature = '';
    for (let page = 1; page <= 200; page++) {
      const res = await provider.getDomainList(null, page, 100);
      if (res === false) return { code: -1, msg: provider.getError() };
      const list = Array.isArray(res.list) ? res.list : [];
      total = Math.max(total, Number(res.total || 0));
      const signature = `${list.length}:${String((list[0] as any)?.name || (list[0] as any)?.Domain || '')}:${String((list[list.length - 1] as any)?.name || (list[list.length - 1] as any)?.Domain || '')}`;
      if (page > 1 && signature === prevSignature) break;
      cloud.push(...list);
      prevSignature = signature;
      if (!list.length) break;
      // 先看 total，再看本页条数：Cloudflare 会把 per_page 压到 50，
      // 按 <100 提前结束会漏掉第 51 个之后的 Zone。
      if (total > 0 ? cloud.length >= total : list.length < 100) break;
    }
    const res = { total: total || cloud.length, list: cloud };
    // 以上游名称为准修正本地同账户、同 Zone 的域名：上游改名后（或子域名授权账户
    // 被误存成父域名）本地名称会与记录实际归属不一致，导致记录列表被权限过滤为空。
    // 这是全局数据修正，只允许管理员触发；普通用户拉取保持只读。
    const synced: { id: number; from: string; to: string }[] = [];
    const syncErrors: { id: number; name: string; error: string }[] = [];
    if (checkLevel(req.user, 2)) {
      const localRows: any[] = await query(
        `SELECT id, name, thirdid, recordcount FROM ${table('domain')} WHERE aid = ?`,
        [Number(aid)],
      );
      const byThird = new Map<string, any>();
      for (const row of localRows) {
        const key = String(row.thirdid ?? '').trim();
        if (key) byThird.set(key, row);
      }
      for (const row of cloud) {
        const upstreamId = String(
          (row as any).DomainId ?? (row as any).domainId ?? (row as any).ZoneId ?? (row as any).zone_id ?? (row as any).id ?? (row as any).thirdid ?? '',
        ).trim();
        const upstreamName = String((row as any).Domain ?? (row as any).name ?? (row as any).Name ?? (row as any).domain ?? '')
          .trim()
          .toLowerCase()
          .replace(/\.$/, '');
        if (!upstreamId || !upstreamName) continue;
        const local = byThird.get(upstreamId);
        if (!local) continue;
        const oldName = String(local.name || '');
        const rc = Number((row as any).RecordCount ?? (row as any).recordcount ?? NaN);
        const sameName = oldName.trim().toLowerCase().replace(/\.$/, '') === upstreamName;
        if (sameName) {
          // 部分厂商（Cloudflare 等）的 getDomainList 用 RecordCount:0 作占位，无法区分“空 Zone”
          // 与“未提供记录数”，故仅在 rc>0 时才把上游记录数视为权威，避免把本地 recordcount 清 0。
          if (Number.isFinite(rc) && rc > 0 && Number(local.recordcount || 0) !== rc) {
            await query(`UPDATE ${table('domain')} SET recordcount = ? WHERE id = ?`, [rc, local.id]);
            local.recordcount = rc;
          }
          continue;
        }
        const conflict = await queryOneDomainNorm(
          `SELECT id FROM ${table('domain')} WHERE aid = ? AND ${domainNameNorm()} = ? AND id <> ? LIMIT 1`,
          [Number(aid), upstreamName, Number(local.id)],
        );
        if (conflict) {
          syncErrors.push({ id: Number(local.id), name: upstreamName, error: '本地已存在同名域名' });
          continue;
        }
        try {
          await withTransaction(async (q) => {
            if (Number.isFinite(rc) && rc > 0) {
              await q(`UPDATE ${table('domain')} SET name = ?, recordcount = ? WHERE id = ?`, [upstreamName, rc, local.id]);
            } else {
              await q(`UPDATE ${table('domain')} SET name = ? WHERE id = ?`, [upstreamName, local.id]);
            }
            // 授权的 domain 字段按名称存储，改名后必须同步，否则用户会丢失该域名权限。
            // 若上游名称正是本地域名加上原有子域名（常见的“父域名误存为子域名授权账户”），
            // 同步后子域名限定已包含在域名里，必须把 sub 清空，避免过滤条件变成 cs.cs.xxx。
            const permRows: any[] = await q(`SELECT id, sub FROM ${table('permission')} WHERE domain = ?`, [oldName]);
            const oldNorm = oldName.trim().toLowerCase().replace(/\.$/, '');
            for (const perm of permRows) {
              const sub = perm.sub ? String(perm.sub).trim().toLowerCase().replace(/\.$/, '') : '';
              const nextSub = sub && upstreamName === `${sub}.${oldNorm}` ? null : perm.sub;
              await q(`UPDATE ${table('permission')} SET domain = ?, sub = ? WHERE id = ?`, [upstreamName, nextSub, perm.id]);
            }
          });
          invalidateDomainRecordCaches(Number(local.id));
          synced.push({ id: Number(local.id), from: oldName, to: upstreamName });
          byThird.set(upstreamId, { ...local, name: upstreamName, recordcount: Number.isFinite(rc) && rc > 0 ? rc : local.recordcount });
        } catch (e: any) {
          syncErrors.push({ id: Number(local.id), name: upstreamName, error: e?.message || String(e) });
        }
      }
      if (synced.length) {
        invalidateAllUserPermissions();
        invalidateDomainNamesCache();
        audit(req, {
          force: true,
          module: 'domain',
          action: 'domain.sync_name',
          targetType: 'domain',
          summary: `拉取域名时同步上游名称：${synced.length} 个`,
          changes: synced.slice(0, 20).map((x) => ({ field: '域名', from: x.from, to: x.to })),
          detail: { aid: Number(aid), synced: synced.slice(0, 50) },
        });
      }
    }
    if (String(req.query?.diff || '') === '1') {
      const cloud = Array.isArray(res.list) ? res.list : [];
      const local: any[] = await query(`SELECT name FROM ${table('domain')} WHERE aid = ?`, [Number(aid)]);
      const key = (v: any) => String(v || '').trim().toLowerCase().replace(/\.$/, '');
      const cloudMap = new Map(cloud.map((row: any) => [key(row.name || row.Domain || row.Name || row.domain), row]));
      const localSet = new Set(local.map((row: any) => key(row.name)));
      return {
        code: 0,
        data: {
          cloud,
          existing: [...cloudMap.keys()].filter((name) => localSet.has(name)),
          missing: [...cloudMap.keys()].filter((name) => !localSet.has(name)),
          localOnly: [...localSet].filter((name) => !cloudMap.has(name)),
          synced,
          sync_errors: syncErrors,
        },
      };
    }
    return { code: 0, data: res.list, synced, sync_errors: syncErrors };
  });

  // 导入域名
  app.post('/api/domains', auth, async (req: any) => {
    const b = req.body || {};
    const aid = Number(b.aid);
    const domainName = asText(b.domain, 253).toLowerCase().replace(/\.$/, '');
    const thirdid = asText(b.thirdid, 255);
    const recordcount = Math.max(0, Math.min(Number(b.recordcount) || 0, 1_000_000));
    if (!Number.isInteger(aid) || aid <= 0 || !domainName) return { code: -1, msg: '参数不完整' };
    const exists = await queryOne(`SELECT id FROM ${table('domain')} WHERE aid = ? AND name = ?`, [aid, domainName]);
    if (exists) return { code: -1, msg: '该账户下域名已存在' };
    const acct = await getVisibleAccount('account', aid, req.user);
    if (!acct) return { code: -1, msg: '账户不存在' };
    // 域名接入必须确认该域名确实在所选云账户下：否则普通用户可以把任意未接入的域名
    // 登记进自己账户占位（管理员随后只会看到「域名已存在」），thirdid 也不能由客户端指定。
    const zone = await resolveCloudZone(acct, domainName);
    if (!zone.ok && !checkLevel(req.user, 2)) {
      return { code: -1, msg: '该域名不在所选云账户的域名列表中，无法接入' };
    }
    // 云端返回的 Zone ID 优先于客户端传值，避免用错误 thirdid 操作到别人的 Zone
    const finalThirdid = zone.ok && zone.thirdid ? zone.thirdid : thirdid;
    // 清理历史权限与接入域名必须原子完成：否则 INSERT 失败（唯一键冲突/数据库异常）
    // 会留下「旧授权已删、域名没接入」的半更新状态。
    const id = await withTransaction(async (q) => {
      await clearDomainPermissions([domainName], q);
      const ins: any = await q(`INSERT INTO ${table('domain')} (aid, name, thirdid, recordcount, addtime) VALUES (?, ?, ?, ?, NOW())`, [
        aid, domainName, finalThirdid, recordcount,
      ]);
      return Number(ins?.insertId || 0);
    });
    invalidateAllUserPermissions();
    invalidateDomainNamesCache();
    audit(req, {
      targetType: 'domain',
      targetId: id,
      targetName: domainName,
      summary: `接入域名 ${domainName}`,
      changes: [{ field: '域名', to: domainName }],
      detail: { aid, domain: domainName, thirdid: finalThirdid, recordcount, verified: zone.ok },
    });
    return { code: 0, msg: '添加域名成功', data: id };
  });

  app.delete('/api/domains/:id', auth, async (req: any) => {
    const { id } = req.params as any;
    const info = await getDomainWithAccount(Number(id), req.user);
    if (!info) return { code: -1, msg: '域名不存在' };
    const privateOwner = info.account.visibility === 'private' && Number(info.account.owner_uid) === Number(req.user.uid);
    if (!checkLevel(req.user, 2) && !privateOwner) return { code: -1, msg: '无权限' };
    const row = info.domain;
    const certRefs = await certOrdersUsingDomain(String(row?.name || ''));
    if (certRefs.length) {
      return { code: -1, msg: `该域名仍被证书订单 #${certRefs.slice(0, 5).join('、#')} 引用，请先删除相关证书订单` };
    }
    // 与源项目一致：删除域名时级联清理别名与关联任务，避免残留任务引用已删除域名。
    // 权限清理与多表删除必须在同一事务内，否则中途失败会丢失权限或留下孤儿数据。
    await withTransaction(async (q) => {
      await clearDomainPermissions([row?.name || ''], q, [Number(id)]);
      await q(`DELETE FROM ${table('domain')} WHERE id = ?`, [id]);
      await q(`DELETE FROM ${table('domain_alias')} WHERE did = ?`, [id]);
      await q(`DELETE FROM ${table('domain_subcount')} WHERE did = ?`, [id]);
      await q(`DELETE FROM ${table('cert_cname')} WHERE did = ?`, [id]);
      await q(`DELETE FROM ${table('dmtask')} WHERE did = ?`, [id]);
      await q(`DELETE FROM ${table('optimizeip')} WHERE did = ?`, [id]);
      await q(`DELETE FROM ${table('sctask')} WHERE did = ?`, [id]);
      await q(`DELETE FROM ${table('dns_check_task')} WHERE did = ?`, [id]);
      await q(`UPDATE ${table('cdn_domain')} SET did = 0 WHERE did = ?`, [id]);
    });
    invalidateAllUserPermissions();
    invalidateDomainNamesCache();
    audit(req, {
      targetType: 'domain',
      targetId: id,
      targetName: String(row?.name || ''),
      summary: `删除域名 ${row?.name || '#' + id}`,
    });
    return { code: 0, msg: '删除成功' };
  });

  // 编辑域名属性（备注/分类/隐藏/单点登录/到期提醒/到期时间）
  app.put('/api/domains/:id', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名不存在' };
    const privateOwner = info.account.visibility === 'private' && Number(info.account.owner_uid) === Number(req.user.uid);
    if (!checkLevel(req.user, 2) && !privateOwner) return { code: -1, msg: '无权限' };
    const row: any = info.domain;
    const b = req.body || {};
    const upd: Record<string, any> = {};
    const boolField = (k: string) => (Number(b[k]) ? 1 : 0);
    if ('remark' in b) upd.remark = asText(b.remark, 255);
    if ('cid' in b) upd.cid = Number(b.cid || 0);
    if ('is_hide' in b) upd.is_hide = boolField('is_hide');
    if ('is_sso' in b) upd.is_sso = boolField('is_sso');
    if ('is_notice' in b) upd.is_notice = boolField('is_notice');
    if ('expiretime' in b) upd.expiretime = b.expiretime ? asText(b.expiretime, 32) : null;
    const cols = Object.keys(upd);
    if (!cols.length) return { code: 0, msg: '无改动' };
    const fields = cols.map((k) => `${k} = ?`).join(', ');
    await query(`UPDATE ${table('domain')} SET ${fields} WHERE id = ?`, [...cols.map((k) => upd[k]), id]);
    audit(req, {
      targetType: 'domain',
      targetId: id,
      targetName: String(row.name || ''),
      summary: `修改域名 ${row.name || '#' + id}`,
      changes: diffFields(row, { ...row, ...upd }, {
        remark: '备注',
        cid: '分组',
        is_hide: '隐藏',
        is_sso: '单点登录',
        is_notice: '到期提醒',
        expiretime: '到期时间',
      }),
      detail: { fields: cols },
    });
    return { code: 0, msg: '修改成功' };
  });

  // 批量删除域名（级联清理别名与关联任务）
  app.post('/api/domains/batch-del', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const ids: number[] = Array.isArray((req.body || {}).ids)
      ? (req.body.ids as any[]).map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    if (!ids.length) return { code: -1, msg: '请选择域名' };
    if (ids.length > 500) return { code: -1, msg: '单次最多删除 500 个域名' };
    const allowed = await query(
      `SELECT D.id FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id
        WHERE D.id IN (${ids.map(() => '?').join(',')}) AND (A.visibility <> 'private' OR A.owner_uid = ?)`,
      [...ids, Number(req.user.uid)],
    );
    const allowedIds = new Set((allowed as any[]).map((r) => Number(r.id)));
    if (ids.some((id) => !allowedIds.has(id))) return { code: -1, msg: '无权操作部分私有账户域名' };
    const names = await query(`SELECT name FROM ${table('domain')} WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    const certRefs: number[] = [];
    for (const r of names as any[]) certRefs.push(...(await certOrdersUsingDomain(String(r.name || ''))));
    if (certRefs.length) {
      return { code: -1, msg: `部分域名仍被证书订单 #${[...new Set(certRefs)].slice(0, 5).join('、#')} 引用，请先删除相关证书订单` };
    }
    const ph = ids.map(() => '?').join(',');
    // 多表级联删除必须原子执行：中途失败会留下「域名已删但任务/别名残留」的孤儿数据
    await withTransaction(async (q) => {
      await clearDomainPermissions((names as any[]).map((r) => r.name), q, ids);
      await q(`DELETE FROM ${table('domain')} WHERE id IN (${ph})`, ids);
      await q(`DELETE FROM ${table('cert_cname')} WHERE did IN (${ph})`, ids);
      await q(`DELETE FROM ${table('domain_alias')} WHERE did IN (${ph})`, ids);
      await q(`DELETE FROM ${table('domain_subcount')} WHERE did IN (${ph})`, ids);
      await q(`DELETE FROM ${table('dmtask')} WHERE did IN (${ph})`, ids);
      await q(`DELETE FROM ${table('optimizeip')} WHERE did IN (${ph})`, ids);
      await q(`DELETE FROM ${table('sctask')} WHERE did IN (${ph})`, ids);
      await q(`DELETE FROM ${table('dns_check_task')} WHERE did IN (${ph})`, ids);
      await q(`UPDATE ${table('cdn_domain')} SET did = 0 WHERE did IN (${ph})`, ids);
    });
    invalidateAllUserPermissions();
    invalidateDomainNamesCache();
    audit(req, {
      targetType: 'domain',
      summary: `批量删除 ${ids.length} 个域名`,
      detail: { ids: ids.slice(0, 50) },
    });
    return { code: 0, msg: '已删除 ' + ids.length + ' 个域名' };
  });

  // ============ 解析记录 ============
  app.get('/api/domains/:id/records', auth, async (req: any) => {
    if (!(await hitRateLimitDistributed(`cloud:records:${req.user.uid}`, 120, 60_000))) return { code: -1, msg: '请求过于频繁，请稍后再试' };
    const { id } = req.params as any;
    const q = req.query || {};
    const acc = await getUserPerms(req);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    // 普通用户必须先拥有该域名的任意子域名授权，避免用任意域名 ID 触发云端拉取/解密
    if (!acc.admin && !domainPerms(acc.perms, info.domain).length) {
      return { code: -1, msg: '域名或账户不存在' };
    }
    const page = Math.min(10000, Math.max(1, Math.floor(Number(q.page || 1)) || 1));
    const pageSize = clampLimit(q.pagesize, 20, 500);
    const provider = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    const sortFields = new Set(['Name', 'Type', 'LineName', 'Value', 'UpdateTime']);
    const sortName = String(q.sortName || '').trim();
    const sortField = sortFields.has(sortName) && dnsProviders[info.account.type]?.sort ? sortName : null;
    const sortOrder = String(q.sortOrder || '').toLowerCase() === 'desc' ? 'desc' : 'asc';
    const cacheable = info.account.visibility !== 'private';
    const pageCacheKey = cacheable
      ? [
          domainCacheKey(info.domain),
          page,
          pageSize,
          q.keyword || '',
          q.subdomain || '',
          q.value || '',
          q.type || '',
          q.line || '',
          q.status || '',
          sortField || '',
          sortField ? sortOrder : '',
          q.groupid || '',
        ].join('|')
      : '';
    let raw: any = null;
    if (cacheable) {
      const hit = recordPageCache.get(pageCacheKey);
      if (hit && Date.now() - hit.at < RECORD_PAGE_TTL) raw = hit.data;
    }
    if (!raw) {
      raw = await provider.getDomainRecords(
        page,
        pageSize,
        q.keyword || null,
        q.subdomain || null,
        q.value || null,
        q.type || null,
        q.line || null,
        q.status || null,
        sortField,
        sortField ? sortOrder : null,
        q.groupid || null,
      );
      if (raw === false) return { code: -1, msg: provider.getError() };
      if (cacheable) {
        const bytes = Buffer.byteLength(JSON.stringify(raw));
        if (bytes <= RECORD_PAGE_SINGLE_MAX_BYTES) {
          evictRecordPageCache(bytes);
          const prev = recordPageCache.get(pageCacheKey);
          if (prev) {
            recordPageCacheBytes -= Number(prev.bytes || 0);
            recordPageCache.delete(pageCacheKey);
          }
          recordPageCache.set(pageCacheKey, { at: Date.now(), data: raw, bytes });
          recordPageCacheBytes += bytes;
        }
      }
    }
    const res: any = { ...raw, list: Array.isArray(raw.list) ? [...raw.list] : [] };
    const rawPageCount = Array.isArray(res.list) ? res.list.length : 0;
    if (!acc.admin) {
      res.list = filterRecords(acc, info.domain, res.list);
      // 有整域名授权时可见全部记录，provider 的 total 准确且不构成信息泄露，直接沿用；
      // 仅子域名授权时不得用 provider 全量 total（会泄露域名记录总数），也不能用本页可见数
      // 冒充总数（会导致分页恒为 1 页、授权记录不在首页时完全看不到，见审计 B-04）。
      // 这里按「页边界」推断占位总数：满页时给出足以启用下一页的值，未满页时按已见数累加。
      const fullAccess = domainPerms(acc.perms, info.domain).some((p) => !p.sub);
      if (!fullAccess) {
        // 不能用过滤后的可见条数推断总数：只要当页有一条不可见记录，total 就会被算小，
        // 后续页永远翻不到。按厂商返回的原始页条数判断是否还有下一页。
        res.total = rawPageCount >= pageSize ? page * pageSize + 1 : (page - 1) * pageSize + rawPageCount;
      }
    }
    (res as any)._access = buildAccess(acc, info.domain);
    return { code: 0, data: res };
  });

  // 本地解析检测（单条记录），返回 active/cloudflare/not_found/mismatch
  app.post('/api/domains/:id/records/check', auth, async (req: any) => {
    const { id } = req.params as any;
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    const b = req.body || {};
    const name = String(b.name ?? '').trim();
    const type = String(b.type ?? '').trim();
    const rawValue = Array.isArray(b.value) ? b.value[0] : b.value;
    if (!name || !type || rawValue === undefined || rawValue === null || rawValue === '') {
      return { code: -1, msg: '参数不能为空' };
    }
    const supported = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'SRV', 'CAA', 'PTR', 'LOC', 'LUA'];
    if (!supported.includes(type)) return { code: -1, msg: '该记录类型暂不支持检测' };
    if (!acc.admin) {
      const m = matchPermission(acc.perms, info.domain.name, name, info.domain);
      if (m < 0) return { code: -1, msg: '无权限操作该子域名' };
    }
    const fullDomain = (name === '@' ? info.domain.name : `${name}.${info.domain.name}`).toLowerCase();
    audit(req, {
      targetType: 'record',
      targetName: fullDomain,
      summary: `检测解析 ${fullDomain}（${type}）`,
      detail: { name, type, value: rawValue },
    });
    const actual = await localResolve(fullDomain, type);
    const expected = String(rawValue);
    if (actual.length && recordValueMatches(expected, actual)) {
      return { code: 0, data: { status: 'active', actual } };
    }
    const cf = await detectCloudflareProxy(fullDomain, type, actual);
    if (cf.proxied) {
      return { code: 0, data: { status: 'cloudflare', actual: cf.actual } };
    }
    if (!actual.length) {
      return { code: 0, data: { status: 'not_found', message: '未查询到该解析记录', actual: [] } };
    }
    return { code: 0, data: { status: 'mismatch', expected: String(rawValue).trim().toLowerCase().replace(/\.+$/, ''), actual } };
  });

  app.get('/api/domains/:id/lines', auth, async (req: any) => {
    const { id } = req.params as any;
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    if (!acc.admin && !domainPerms(acc.perms, info.domain).length) {
      return { code: -1, msg: '无权限查看该域名' };
    }
    const provider = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    const lines = await provider.getRecordLine();
    if (lines === false) return { code: -1, msg: provider.getError() };
    return { code: 0, data: lines };
  });

  app.post('/api/domains/:id/records', auth, async (req: any) => {
    const { id } = req.params as any;
    const { name, type, value, line, ttl, mx, weight, remark } = req.body || {};
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    const err = writeErr(acc, info.domain, name);
    if (err) return { code: -1, msg: err };
    const provider = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    const invalid = validateRecordInput(type, name, value);
    if (invalid) return { code: -1, msg: invalid };
    const remarkText = remark === undefined || remark === null || remark === '' ? null : asText(remark, 255);
    const recordLine = line === undefined || line === null || line === '' ? defaultRecordLine(info.account.type) : String(line);
    const recordId = await provider.addDomainRecord(name, type, value, recordLine, Number(ttl || 600), mxOrDefault(mx), weight ?? null, remarkText);
    if (!recordId) return { code: -1, msg: provider.getError() };
    // 部分厂商新增接口只返回 'ok'，不是真实 RecordId，不能继续拿它查/改备注。
    if (recordId !== 'ok' && remarkText && typeof (provider as any).updateDomainRecordRemark === 'function') {
      await (provider as any).updateDomainRecordRemark(recordId, remarkText);
    }
    await bumpRecordCount(id, 1);
    audit(req, {
      targetType: 'record',
      targetId: recordId,
      targetName: recFull(name, info.domain.name),
      summary: `新增 ${type} 记录 ${name || '@'} → ${value}`,
      changes: [{ field: '记录', to: `${type} ${name || '@'} ${value}` }],
      detail: { name, type, value, line, ttl, mx, weight, remark },
    });
    return { code: 0, msg: '添加记录成功', data: recordId };
  });

  app.post('/api/domains/:id/records/:recordId/remark', auth, async (req: any) => {
    const { id, recordId } = req.params as any;
    const rawRemark = (req.body || {}).remark;
    const remark = rawRemark === undefined || rawRemark === null ? null : asText(rawRemark, 255);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    let cur: any = null;
    {
      const acc = await getUserPerms(req);
      if (!acc.admin) {
        cur = await provider.getDomainRecordInfo(recordId);
        if (!cur) return { code: -1, msg: '无权限操作该记录' };
        if (!(await recordBelongsToDomain(provider, info, recordId, cur))) return { code: -1, msg: '无权限操作该记录' };
        const err = writeErr(acc, info.domain, cur.Name);
        if (err) return { code: -1, msg: err };
      }
    }
    if (typeof provider.updateDomainRecordRemark === 'function') {
      const ok = await provider.updateDomainRecordRemark(recordId, remark);
      if (!ok) return { code: -1, msg: provider.getError() };
      invalidateDomainRecordCaches(Number(id));
      audit(req, {
        targetType: 'record',
        targetId: recordId,
        targetName: info.domain.name,
        summary: `修改解析备注 ${recordId}`,
        changes: [{ field: '备注', to: String(remark ?? '') }],
      });
      return { code: 0, msg: '备注修改成功' };
    }
    cur = cur || (await provider.getDomainRecordInfo(recordId));
    if (!cur) return { code: -1, msg: provider.getError?.() || '获取记录信息失败' };
    const ok = await provider.updateDomainRecord(recordId, cur.Name, cur.Type, cur.Value, cur.Line, cur.TTL, cur.MX, cur.Weight, remark);
    if (!ok) return { code: -1, msg: provider.getError?.() || '备注修改失败' };
    invalidateDomainRecordCaches(Number(id));
    audit(req, {
      targetType: 'record',
      targetId: recordId,
      targetName: recFull(cur.Name, info.domain.name),
      summary: `修改解析备注 ${cur.Name || recordId}`,
      changes: [{ field: '备注', from: String(cur.Remark ?? ''), to: String(remark ?? '') }],
    });
    return { code: 0, msg: '备注修改成功' };
  });

  app.put('/api/domains/:id/records/:recordId', auth, async (req: any) => {
    const { id, recordId } = req.params as any;
    const { name, type, value, line, ttl, mx, weight, remark } = req.body || {};
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    let cur: any = null;
    {
      const acc = await getUserPerms(req);
      if (!acc.admin) {
        cur = await (provider as any).getDomainRecordInfo(recordId);
        if (!cur) return { code: -1, msg: '无权限操作该记录' };
        if (!(await recordBelongsToDomain(provider, info, recordId, cur))) return { code: -1, msg: '无权限操作该记录' };
        let e = writeErr(acc, info.domain, cur.Name);
        if (e) return { code: -1, msg: e };
        e = writeErr(acc, info.domain, name);
        if (e) return { code: -1, msg: '新记录超出授权子域名范围' };
      }
    }
    if (!cur && typeof (provider as any).getDomainRecordInfo === 'function') {
      cur = await (provider as any).getDomainRecordInfo(recordId).catch(() => null);
    }
    const invalid = validateRecordInput(type, name, value);
    if (invalid) return { code: -1, msg: invalid };
    const remarkText = remark === undefined || remark === null || remark === '' ? null : asText(remark, 255);
    const recordLine = line === undefined || line === null || line === '' ? defaultRecordLine(info.account.type) : String(line);
    const ok = await provider.updateDomainRecord(recordId, name, type, value, recordLine, Number(ttl || 600), mxOrDefault(mx), weight ?? null, remarkText);
    if (!ok) return { code: -1, msg: provider.getError() };
    // 阿里云等厂商的 updateDomainRecord 不写 Remark，需要单独补调备注接口。
    // 已自行处理 Remark 的厂商重复调用同值也无副作用，故这里不因失败回滚已完成的记录修改。
    if (remark !== undefined && typeof (provider as any).updateDomainRecordRemark === 'function') {
      const changed = !cur || String(cur.Remark ?? '') !== String(remarkText ?? '');
      if (changed) await (provider as any).updateDomainRecordRemark(recordId, remarkText).catch(() => false);
    }
    audit(req, {
      targetType: 'record',
      targetId: recordId,
      targetName: recFull(name || cur?.Name, info.domain.name),
      summary: `修改解析记录 ${cur?.Name || name || recordId}：${cur?.Value ?? '-'} → ${value}`,
      changes: diffFields(
        cur && { Name: cur.Name, Type: cur.Type, Value: cur.Value, Line: cur.Line, TTL: cur.TTL, MX: cur.MX, Remark: cur.Remark },
        { Name: name, Type: type, Value: value, Line: line, TTL: ttl, MX: mx, Remark: remarkText },
        { Name: '主机记录', Type: '类型', Value: '记录值', Line: '线路', TTL: 'TTL', MX: 'MX', Remark: '备注' },
      ),
      detail: { recordId, name, type, value, line, ttl, mx, weight, remark: remarkText },
    });
    invalidateDomainRecordCaches(Number(id));
    return { code: 0, msg: '修改记录成功' };
  });

  app.delete('/api/domains/:id/records/:recordId', auth, async (req: any) => {
    const { id, recordId } = req.params as any;
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    let cur: any = null;
    {
      const acc = await getUserPerms(req);
      if (!acc.admin) {
        cur = await (provider as any).getDomainRecordInfo(recordId);
        if (!cur) return { code: -1, msg: '无权限操作该记录' };
        if (!(await recordBelongsToDomain(provider, info, recordId, cur))) return { code: -1, msg: '无权限操作该记录' };
        const e = writeErr(acc, info.domain, cur.Name);
        if (e) return { code: -1, msg: e };
      }
    }
    if (!cur && typeof (provider as any).getDomainRecordInfo === 'function') {
      cur = await (provider as any).getDomainRecordInfo(recordId).catch(() => null);
    }
    const ok = await provider.deleteDomainRecord(recordId);
    if (!ok) return { code: -1, msg: provider.getError() };
    await bumpRecordCount(id, -1);
    audit(req, {
      targetType: 'record',
      targetId: recordId,
      targetName: recFull(cur?.Name, info.domain.name),
      summary: `删除 ${cur?.Type || '解析'} 记录 ${cur?.Name || recordId} → ${cur?.Value ?? '-'}`,
      changes: [{ field: '记录', from: cur ? `${cur.Type} ${cur.Name} ${cur.Value}` : String(recordId), to: '' }],
    });
    return { code: 0, msg: '删除成功' };
  });

  app.post('/api/domains/:id/records/:recordId/status', auth, async (req: any) => {
    const { id, recordId } = req.params as any;
    const { status } = req.body || {};
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    let cur: any = null;
    {
      const acc = await getUserPerms(req);
      if (!acc.admin) {
        cur = await (provider as any).getDomainRecordInfo(recordId);
        if (!cur) return { code: -1, msg: '无权限操作该记录' };
        if (!(await recordBelongsToDomain(provider, info, recordId, cur))) return { code: -1, msg: '无权限操作该记录' };
        const e = writeErr(acc, info.domain, cur.Name);
        if (e) return { code: -1, msg: e };
      }
    }
    if (!cur && typeof (provider as any).getDomainRecordInfo === 'function') {
      cur = await (provider as any).getDomainRecordInfo(recordId).catch(() => null);
    }
    const ok = await provider.setDomainRecordStatus(recordId, status);
    if (!ok) return { code: -1, msg: provider.getError() };
    invalidateDomainRecordCaches(Number(id));
    audit(req, {
      targetType: 'record',
      targetId: recordId,
      targetName: recFull(cur?.Name, info.domain.name),
      summary: `${Number(status) ? '启用' : '暂停'}解析记录 ${cur?.Name || recordId}`,
      changes: [{ field: '状态', to: Number(status) ? '启用' : '暂停' }],
    });
    return { code: 0, msg: '状态更新成功' };
  });

  // 批量操作解析记录：open/pause/delete/remark/value/line/group
  app.post('/api/domains/:id/records/batch', auth, async (req: any) => {
    if (!(await hitRateLimitDistributed(`cloud:records-batch:${req.user.uid}`, 20, 60_000))) return { code: -1, msg: '请求过于频繁，请稍后再试' };
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const accountConfig = await accountConfigOf(info.account);
    const provider: any = getDnsProvider(info.account.type, accountConfig, info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    // 批量任务并发放大，provider 实例字段（this.error、记录缓存等）会被并发读写串台，
    // 故为每个任务创建独立实例
    const makeProvider = (): any => getDnsProvider(info.account.type, accountConfig, info.domain.name, info.domain.thirdid);
    const acc = await getUserPerms(req);
    const b = req.body || {};
    const action = String(b.action || '');
    const records: any[] = Array.isArray(b.records) ? b.records : [];
    if (!action || !records.length) return { code: -1, msg: '参数不能为空' };
    if (records.length > 500) return { code: -1, msg: '单次最多操作 500 条解析记录' };
    // 改记录值/线路时不能使用空记录名：部分厂商把空名当作根记录（@），
    // 会用客户端传来的 r.Name 覆盖成授权范围外的记录名。必须在任何写操作前拒绝。
    if (action === 'value' || action === 'line') {
      for (const r of records) {
        if (!r || !String(r.Name ?? '').trim()) return { code: -1, msg: '批量修改记录值/线路时必须提供记录名' };
      }
      if (!acc.admin) {
        for (const r of records) {
          const le = writeErr(acc, info.domain, String(r.Name).trim());
          if (le) return { code: -1, msg: '新记录超出授权子域名范围' };
        }
      }
    }
    const actionText: Record<string, string> = {
      open: '启用', pause: '暂停', delete: '删除', remark: '修改备注', value: '修改记录值', line: '修改线路', group: '修改分组',
    };
    audit(req, {
      targetType: 'record',
      targetName: info.domain.name,
      summary: `批量${actionText[action] || action} ${records.length} 条解析记录`,
      detail: { action, count: records.length, ids: records.slice(0, 20).map((r: any) => r.RecordId) },
    });
    if (!acc.admin) {
      // 以云端真实记录名判权，避免客户端用 r.Name 通过校验、却用 r.RecordId 越权操作
      const fn = provider.getDomainRecordInfo;
      if (typeof fn !== 'function') return { code: -1, msg: '该DNS类型不支持批量操作' };
      // 批量记录数较多时先拉一次全量列表建立索引，避免每条记录都从第 1 页翻到目标记录
      const recordMap = records.length >= 10 ? await fetchProviderRecordMap(makeProvider()) : null;
      try {
        await runPool(records, recordMap ? records.length : 8, async (r: any) => {
          // 本地范围预筛：目标名明显越权时直接拒绝，无需打云端
          if ((action === 'value' || action === 'line') && r.Name) {
            const le = writeErr(acc, info.domain, r.Name);
            if (le) throw new Error('新记录超出授权子域名范围');
          }
          const p: any = makeProvider();
          const cur = recordMap ? recordMap.get(String(r.RecordId)) : await p.getDomainRecordInfo(r.RecordId);
          if (!cur) throw new Error('无权限操作该记录');
          // recordMap 来自本域名记录列表，命中即已证明归属；否则按 RecordId 成员校验
          if (!recordMap && !(await recordBelongsToDomain(p, info, r.RecordId, cur))) throw new Error('无权限操作该记录');
          const e = writeErr(acc, info.domain, cur.Name);
          if (e) throw new Error(e);
        });
      } catch (e: any) {
        // runPool 首个错误即中止其余 worker，避免首个越权后仍对全部 recordId 打云端
        return { code: -1, msg: e?.message || '无权限操作该记录' };
      }
    }
    let success = 0;
    let fail = 0;
    if (action === 'open' || action === 'pause') {
      const st = action === 'open' ? '1' : '0';
      const results = await runRecordGroups(records, 8, async (r: any) => !!(await makeProvider().setDomainRecordStatus(r.RecordId, st)));
      success = results.filter(Boolean).length;
      fail = results.length - success;
      if (success) invalidateDomainRecordCaches(Number(id));
      return {
        code: success > 0 ? 0 : -1,
        msg: `成功${action === 'open' ? '启用' : '暂停'}${success}条解析记录${fail ? `，失败${fail}条` : ''}`,
      };
    }
    if (action === 'delete') {
      const results = await runRecordGroups(records, 8, async (r: any) => !!(await makeProvider().deleteDomainRecord(r.RecordId)));
      success = results.filter(Boolean).length;
      fail = results.length - success;
      if (success) await bumpRecordCount(id, -success);
      return { code: success > 0 ? 0 : -1, msg: `成功删除${success}条解析记录${fail ? `，失败${fail}条` : ''}` };
    }
    if (action === 'remark') {
      const remark = b.remark ? asText(b.remark, 255) : null;
      const fn = provider.updateDomainRecordRemark;
      if (typeof fn !== 'function') return { code: -1, msg: '该DNS类型不支持备注' };
      const results = await runRecordGroups(records, 8, async (r: any) => !!(await makeProvider().updateDomainRecordRemark(r.RecordId, remark)));
      success = results.filter(Boolean).length;
      fail = results.length - success;
      if (success) invalidateDomainRecordCaches(Number(id));
      return { code: 0, msg: `批量修改备注，成功${success}条，失败${fail}条` };
    }
    if (action === 'value' || action === 'line') {
      if (action === 'value' && b.type) {
        // 批量改值不能把第一行的类型套到所有记录：混合类型选择必须显式拒绝，
        // 否则会把 A 记录的值按 AAAA/CNAME 写入，造成静默改型。
        const wanted = String(b.type).trim().toUpperCase();
        if (records.some((r: any) => String(r.Type || '').trim().toUpperCase() !== wanted)) {
          return { code: -1, msg: '批量修改记录值要求所选记录类型一致' };
        }
      }
      const results = await runRecordGroups(records, 8, async (r: any) => {
        const type = action === 'value' ? String(r.Type || b.type) : r.Type;
        const value = action === 'value' ? String(b.value ?? '') : (Array.isArray(r.Value) ? r.Value.join(',') : r.Value);
        const line = action === 'line' ? String(b.line ?? '') : r.Line;
        const name = String(r.Name ?? '').trim();
        const bad = validateRecordInput(type, name, value);
        if (bad) return false;
        return !!(await makeProvider().updateDomainRecord(r.RecordId, name, type, value, line || 'default', Number(r.TTL || 600), mxOrDefault(r.MX), r.Weight ?? null, r.Remark ?? null));
      });
      success = results.filter(Boolean).length;
      fail = results.length - success;
      if (success) invalidateDomainRecordCaches(Number(id));
      return { code: 0, msg: `批量修改${action === 'value' ? '记录值' : '线路'}，成功${success}条，失败${fail}条` };
    }
    if (action === 'group') {
      if (typeof provider.changeRecordGroup !== 'function') return { code: -1, msg: '该DNS类型不支持分组' };
      const ids = records.map((r) => String(r.RecordId));
      const ok = await provider.changeRecordGroup(ids, String(b.groupid ?? ''));
      if (ok) invalidateDomainRecordCaches(Number(id));
      return ok ? { code: 0, msg: `成功修改${ids.length}条记录的分组` } : { code: -1, msg: '修改分组失败，' + provider.getError() };
    }
    return { code: -1, msg: '不支持的操作' };
  });

  // 批量添加解析记录（每行「主机记录 记录值」，其余属性统一）
  app.post('/api/domains/:id/records/batch-add', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    if (!acc.admin && !domainPerms(acc.perms, info.domain).length) {
      return { code: -1, msg: '域名或账户不存在' };
    }
    const providerConfig = await accountConfigOf(info.account);
    const provider: any = getDnsProvider(info.account.type, providerConfig, info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    const b = req.body || {};
    const raw = String(b.record ?? '');
    const type = String(b.type ?? '').trim();
    const rawLine = b.line;
    const lineProvided = rawLine !== undefined && rawLine !== null && rawLine !== '';
    const line = lineProvided
      ? String(rawLine)
      : info.account.type === 'cloudflare' && Number(b.proxy) === 1
        ? '1'
        : defaultRecordLine(info.account.type);
    const ttl = Number(b.ttl || 600);
    const mx = mxOrDefault(b.mx);
    const remark = b.remark ? String(b.remark) : null;
    const lines = raw.split('\n').map((s: string) => s.trim()).filter(Boolean);
    if (!lines.length) return { code: -1, msg: '参数不能为空' };
    if (lines.length > 500) return { code: -1, msg: '单次最多添加 500 条解析记录' };
    // 只按第一个空白切分：TXT/MX/SRV 的记录值本身可能含空格，不能把剩余部分截断
    const parsed = lines.map((ln: string) => {
      const m = /^(\S+)\s+(.+)$/.exec(ln);
      return { ln, name: m?.[1], value: m?.[2]?.trim() };
    });
    const valid = parsed.filter((p): p is { ln: string; name: string; value: string } => !!(p.name && p.value));
    const invalid = parsed.length - valid.length;
    const makeProvider = (): any => getDnsProvider(info.account.type, providerConfig, info.domain.name, info.domain.thirdid);
    const results = await runPool(valid, 8, async (p: { ln: string; name: string; value: string }) => {
      const rType = type || detectType(p.value);
      const e = writeErr(acc, info.domain, p.name);
      if (e) return false;
      if (validateRecordInput(rType, p.name, p.value)) return false;
      const rid = await makeProvider()?.addDomainRecord(p.name, rType, p.value, line, ttl, mx, null, remark);
      return !!rid;
    });
    const success = results.filter(Boolean).length;
    const fail = results.length - success;
    const invalidNote = invalid ? `，忽略${invalid}条格式错误的行` : '';
    if (success) await bumpRecordCount(id, success);
    audit(req, {
      targetType: 'record',
      targetName: info.domain.name,
      summary: `批量添加解析 ${success} 条（失败 ${fail}）`,
      detail: { type, count: valid.length, invalid },
    });
    if (success > 0) return { code: 0, msg: `批量添加解析，成功${success}条，失败${fail}条${invalidNote}` };
    return { code: -1, msg: '批量添加失败，' + (provider.getError?.() || '没有可添加的记录') };
  });

  // 域名快捷信息：线路列表 + 最小 TTL + 是否支持权重/备注
  app.get('/api/domains/:id/quickinfo', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    if (!acc.admin && !domainPerms(acc.perms, info.domain).length) {
      return { code: -1, msg: '无权限' };
    }
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider) return { code: -1, msg: '该厂商暂未支持' };
    const light = String((req.query as any)?.light || '') === '1';
    let minTTL = 1;
    if (!light && typeof provider.getMinTTL === 'function') {
      const t = await provider.getMinTTL();
      if (t !== false && t) minTTL = t;
    }
    return { code: 0, data: { minTTL, defaultLine: defaultRecordLine(info.account.type) } };
  });

  // 解析记录分组列表（阿里云 / DNSPod）
  app.get('/api/domains/:id/groups', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    const mine = acc.admin ? [] : domainPerms(acc.perms, info.domain);
    if (!acc.admin && !mine.length) return { code: -1, msg: '无权限' };
    // 分组统计覆盖整 Zone，仅整域名授权可查看；子域名授权没有可安全裁定的分组范围。
    if (!acc.admin && !mine.some((p) => !p.sub)) return { code: 0, data: [] };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.getRecordGroups !== 'function') return { code: -1, msg: '该DNS类型不支持分组' };
    const groups = await provider.getRecordGroups();
    if (groups === false) return { code: -1, msg: '获取分组列表失败，' + provider.getError() };
    const list = (groups as any[]).map((g) => ({
      id: g.GroupId,
      name: g.GroupName + (g.RecordCount !== undefined ? '(' + g.RecordCount + ')' : ''),
    }));
    return { code: 0, data: list };
  });

  // ============ 权重解析（阿里云）============
  app.get('/api/domains/:id/weight', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    const mine = acc.admin ? [] : domainPerms(acc.perms, info.domain);
    if (!acc.admin && !mine.length) return { code: -1, msg: '无权限' };
    const fullAccess = acc.admin || mine.some((p) => !p.sub);
    const requested = req.query?.subdomain ? String(req.query.subdomain).trim() : null;
    if (!fullAccess && requested && !mine.some((p) => isRecordInScope(requested, p.sub))) {
      return { code: 0, data: { total: 0, list: [] } };
    }
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.getWeightSubDomains !== 'function') return { code: -1, msg: '该DNS类型不支持权重解析（仅阿里云）' };
    const pageSize = clampLimit(req.query?.pagesize, 20, 500);
    const offset = clampOffset(req.query?.offset);
    const page = Math.floor(offset / pageSize) + 1;
    const res = await provider.getWeightSubDomains(page, pageSize, requested);
    if (res === false) return { code: -1, msg: '获取权重列表失败，' + provider.getError() };
    if (!fullAccess) {
      const list = (res.list || []).filter((r: any) => {
        const rr = String(r.rr ?? r.SubDomain ?? '');
        return mine.some((p) => isRecordInScope(rr, p.sub));
      });
      return { code: 0, data: { total: list.length, list } };
    }
    return { code: 0, data: res };
  });

  app.post('/api/domains/:id/weight', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.setWeightStatus !== 'function') return { code: -1, msg: '该DNS类型不支持权重解析（仅阿里云）' };
    const acc = await getUserPerms(req);
    const b = req.body || {};
    const act = String(b.act || '');
    const subdomain = String(b.subdomain || '').trim();
    if (!subdomain) return { code: -1, msg: '参数不能为空' };
    const perr = writeErr(acc, info.domain, subdomain);
    if (perr) return { code: -1, msg: perr };
    if (act === 'status') {
      const status = String(b.status ?? '0');
      const ok = await provider.setWeightStatus(subdomain, status, b.type ?? null, b.line ?? null);
      if (ok) {
        audit(req, {
          targetType: 'domain',
          targetId: id,
          targetName: `${subdomain}.${info.domain.name}`,
          summary: `${Number(status) ? '启用' : '停用'}权重解析 ${subdomain}`,
        });
        return { code: 0, msg: '操作成功' };
      }
      return { code: -1, msg: '操作失败，' + provider.getError() };
    }
    if (act === 'update') {
      const status = String(b.status ?? '0');
      const type = b.type ?? null;
      const line = b.line ?? null;
      const weight = b.weight && typeof b.weight === 'object' ? b.weight : {};
      if (Object.keys(weight).length > 500) return { code: -1, msg: '单次最多修改 500 条记录权重' };
      if (type !== 'CNAME') {
        const okStatus = await provider.setWeightStatus(subdomain, status, type, line);
        if (!okStatus) return { code: -1, msg: '修改失败，' + provider.getError() };
      }
      audit(req, {
        targetType: 'domain',
        targetId: id,
        targetName: `${subdomain}.${info.domain.name}`,
        summary: `修改权重解析 ${subdomain}`,
        detail: { act, subdomain, type, line },
      });
      if (status === '1') {
        let success = 0;
        for (const [recordId, w] of Object.entries(weight)) {
          // 逐条判权：避免以任意 recordId 修改授权子域名之外的记录权重
          if (!acc.admin) {
            const cur = await (provider as any).getDomainRecordInfo(recordId);
            if (!cur) continue;
            if (!(await recordBelongsToDomain(provider, info, recordId, cur))) continue;
            if (writeErr(acc, info.domain, cur.Name)) continue;
          }
          if (await provider.updateRecordWeight(recordId, Number(w))) success++;
        }
        if (success > 0) return { code: 0, msg: '成功修改' + success + '条解析记录权重' };
        return { code: -1, msg: '修改权重失败，' + provider.getError() };
      }
      return { code: 0, msg: '修改成功' };
    }
    return { code: -1, msg: '参数错误' };
  });

  // ============ 域名别名（DNSPod）============
  app.get('/api/domains/:id/aliases', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    // 别名是域名级对象，子域名授权的用户不应看到整个域名的别名配置
    if (!acc.admin && matchPermission(acc.perms, info.domain.name, '@', info.domain) < 0) return { code: -1, msg: '无权限' };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.domainAliasList !== 'function') return { code: -1, msg: '该DNS类型不支持域名别名（仅DNSPod）' };
    const list = await provider.domainAliasList();
    if (list === false) return { code: -1, msg: '获取别名失败，' + provider.getError() };
    return { code: 0, data: list };
  });

  app.post('/api/domains/:id/aliases', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const id = Number((req.params as any).id);
    const alias = String((req.body || {}).alias || '').trim();
    if (!alias) return { code: -1, msg: '参数不能为空' };
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.addDomainAlias !== 'function') return { code: -1, msg: '该DNS类型不支持域名别名（仅DNSPod）' };
    const ok = await provider.addDomainAlias(alias);
    if (ok) {
      invalidateDomainNamesCache();
      audit(req, { targetType: 'domain', targetId: id, targetName: alias, summary: `添加域名别名 ${alias}` });
      return { code: 0, msg: '添加域名别名成功' };
    }
    return { code: -1, msg: '添加域名别名失败，' + provider.getError() };
  });

  app.put('/api/domains/:id/aliases/:aliasId', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const { id, aliasId } = req.params as any;
    const alias = String((req.body || {}).alias || '').trim();
    if (!alias) return { code: -1, msg: '参数不能为空' };
    const info = await getDomainWithAccount(Number(id), req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.addDomainAlias !== 'function' || typeof provider.deleteDomainAlias !== 'function') {
      return { code: -1, msg: '该DNS类型不支持域名别名更新（仅DNSPod）' };
    }
    const added = await provider.addDomainAlias(alias);
    if (!added) return { code: -1, msg: '修改域名别名失败，' + provider.getError() };
    const removed = await provider.deleteDomainAlias(String(aliasId));
    if (!removed) {
      const list = await provider.domainAliasList().catch?.(() => false);
      const created = Array.isArray(list)
        ? list.find((row: any) => String(row.DomainAlias || row.Alias || row.alias || '') === alias)
        : null;
      if (created && typeof provider.deleteDomainAlias === 'function') {
        await provider.deleteDomainAlias(String(created.DomainAliasId || created.AliasId || created.id || '')).catch?.(() => undefined);
      }
      return { code: -1, msg: '修改域名别名失败：旧别名删除失败，' + provider.getError() };
    }
    invalidateDomainNamesCache();
    audit(req, { targetType: 'domain', targetId: id, targetName: alias, summary: `修改域名别名 ${aliasId} -> ${alias}` });
    return { code: 0, msg: '修改域名别名成功' };
  });

  app.delete('/api/domains/:id/aliases/:aliasId', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const { id, aliasId } = req.params as any;
    const info = await getDomainWithAccount(Number(id), req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.deleteDomainAlias !== 'function') return { code: -1, msg: '该DNS类型不支持域名别名（仅DNSPod）' };
    const ok = await provider.deleteDomainAlias(String(aliasId));
    if (ok) {
      invalidateDomainNamesCache();
      audit(req, { targetType: 'domain', targetId: id, summary: `删除域名别名 ${aliasId}` });
      return { code: 0, msg: '删除域名别名成功' };
    }
    return { code: -1, msg: '删除域名别名失败，' + provider.getError() };
  });

  // ============ 解析操作日志（阿里云）============

  // ============ 旧版彩虹 DNS API（默认关闭，兼容 application/x-www-form-urlencoded 签名调用） ============
  function legacyReject(reply: any, result: { status: number; msg: string }) {
    if (result.status === 404) return reply.code(404).send(result.msg);
    return reply.code(result.status).send({ code: -1, msg: result.msg });
  }

  async function legacyReadable(req: any, domain: PermDomain): Promise<string | null> {
    const acc = await getUserPerms(req);
    if (acc.admin) return null;
    return domainPerms(acc.perms, domain).length ? null : '无权限';
  }

  async function legacyProvider(id: number, req: any) {
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { error: '域名不存在' } as const;
    const ee = await legacyReadable(req, info.domain);
    if (ee) return { error: ee } as const;
    let provider: any;
    try {
      provider = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    } catch (e: any) {
      return { error: e?.message || '账户配置无法解密' } as const;
    }
    if (!provider) return { error: 'DNS账户类型不存在或已失效' } as const;
    return { info, provider, acc: await getUserPerms(req) };
  }

  app.post('/api/domain', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const b = auth.body;
    const acc = await getUserPerms(req);
    const where: string[] = ['1=1'];
    const params: any[] = [];
    const kw = asText(b.kw);
    const aid = asText(b.aid);
    const type = asText(b.type);
    const cid = asText(b.cid);
    const status = asText(b.status);
    const id = asText(b.id);
    if (!legacyEmpty(id)) {
      where.push('A.id = ?');
      params.push(Number(id));
    } else if (!legacyEmpty(kw)) {
      where.push('(A.name LIKE ? OR A.remark LIKE ?)');
      params.push('%' + kw + '%', '%' + kw + '%');
    }
    if (!legacyEmpty(aid)) {
      where.push('A.aid = ?');
      params.push(Number(aid));
    }
    if (!legacyEmpty(type)) {
      where.push('B.type LIKE ?');
      params.push('%' + type + '%');
    }
    if (!legacyEmpty(cid)) {
      where.push('A.cid = ?');
      params.push(Number(cid));
    }
    if (status === '2') {
      where.push('A.expiretime <= ?');
      params.push(fmtDateTime(new Date()));
    } else if (status === '1') {
      where.push('A.expiretime <= ?');
      where.push('A.expiretime > ?');
      params.push(fmtDateTime(new Date(Date.now() + 30 * 86400000)), fmtDateTime(new Date()));
    }
    where.push("(B.visibility IS NULL OR B.visibility <> 'private' OR B.owner_uid = ?)");
    params.push(Number(req.user.uid));
    if (!acc.admin) {
      const explicitNames = new Set<string>();
      const scopedIds = new Set<number>();
      const aidNames: { aid: number; name: string }[] = [];
      for (const p of acc.perms) {
        const name = domainKey(p.domain);
        if (!name) continue;
        const hasAid = p.aid !== undefined && p.aid !== null;
        const hasDomainId = p.domainId !== undefined && p.domainId !== null;
        if (!hasAid && !hasDomainId) {
          explicitNames.add(name);
          continue;
        }
        const did = Number(p.domainId);
        if (hasDomainId && Number.isInteger(did) && did > 0) scopedIds.add(did);
        else if (hasAid) aidNames.push({ aid: Number(p.aid), name });
      }
      const conds: string[] = [];
      const args: any[] = [];
      if (explicitNames.size) {
        conds.push(`${domainNameNorm('A')} IN (${[...explicitNames].map(() => '?').join(',')})`);
        args.push(...explicitNames);
      }
      if (scopedIds.size) {
        conds.push(`A.id IN (${[...scopedIds].map(() => '?').join(',')})`);
        args.push(...scopedIds);
      }
      for (const x of aidNames) {
        conds.push(`(A.aid = ? AND ${domainNameNorm('A')} = ?)`);
        args.push(x.aid, x.name);
      }
      if (!conds.length) return { total: 0, rows: [] };
      where.push('A.is_hide = 0');
      where.push(`(${conds.join(' OR ')})`);
      params.push(...args);
    }
    const sorts: Record<string, string> = {
      id: 'A.id', name: 'A.name', recordcount: 'A.recordcount', addtime: 'A.addtime', regtime: 'A.regtime',
      expiretime: 'A.expiretime', is_notice: 'A.is_notice', is_hide: 'A.is_hide', is_sso: 'A.is_sso',
      typename: 'B.type', category_name: 'A.cid', remark: 'A.remark',
    };
    const sort = hasOwn(sorts, asText(b.sortName)) ? sorts[asText(b.sortName)] : '';
    const dir = asText(b.sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const order = sort ? `ORDER BY ${sort} ${dir}` : 'ORDER BY A.id DESC';
    const offset = Math.max(0, Math.floor(Number(b.offset) || 0));
    const limit = Math.max(0, Math.min(10000, Math.floor(Number(b.limit) || 10)));
    // 非管理员需要展开授权子域名后再分页，先取全部授权域名；管理员仍走 SQL 分页。
    const sqlLimit = acc.admin ? limit : 10000;
    const sqlOffset = acc.admin ? offset : 0;
    const from = `FROM ${table('domain')} A JOIN ${table('account')} B ON A.aid = B.id`;
    const countRow: any = acc.admin
      ? await queryOneDomainNorm(`SELECT COUNT(*) AS c ${from} WHERE ${where.join(' AND ')}`, params)
      : null;
    const rows: any[] = await queryDomainNorm(
      `SELECT A.*, B.type AS account_type, B.remark AS aremark, B.visibility AS account_visibility, B.owner_uid AS account_owner
       ${from} WHERE ${where.join(' AND ')} ${order} LIMIT ? OFFSET ?`,
      [...params, sqlLimit, sqlOffset],
    );
    const categories = await query(`SELECT id, name FROM ${table('domain_category')}`);
    const catMap = Object.fromEntries(categories.map((c: any) => [Number(c.id), String(c.name || '')]));
    const list = rows.map((r: any) => {
      const meta = dnsProviders[String(r.account_type || '')];
      const row: any = {
        ...r,
        type: r.account_type,
        typename: meta?.name || r.account_type || '未知',
        icon: meta?.icon || '',
        category_name: catMap[Number(r.cid)] || '',
      };
      delete row.account_type;
      delete row.account_visibility;
      delete row.account_owner;
      if (!acc.admin) {
        delete row.aid;
        delete row.thirdid;
        delete row.aremark;
        delete row.name_norm;
      }
      return row;
    });
    if (acc.admin) return { total: Number(countRow?.c || 0), rows: list };

    // 仅单一子域名授权的账户：把子域名本身作为域名返回，并给出该子域名的解析数。
    const acctMap = await fetchAccountMap(rows.map((r: any) => Number(r.aid)));
    const subRows = rows
      .map((raw: any, index: number) => ({ raw, index, sub: legacySingleSub(acc, raw) }))
      .filter((x) => !!x.sub);
    const countMap = new Map<number, number | null>();
    let cursor = 0;
    const worker = async () => {
      while (cursor < subRows.length) {
        const item = subRows[cursor++];
        const account = acctMap.get(Number(item.raw.aid));
        countMap.set(item.index, await legacySubCount({ domain: item.raw, account }, String(item.sub)));
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, subRows.length) }, worker));
    const expanded = list.map((row: any, index: number) => {
      const sub = legacySingleSub(acc, rows[index]);
      if (!sub) return row;
      const perm = domainPerms(acc.perms, rows[index]).find(
        (p) => String(p.sub || '').trim().toLowerCase().replace(/\.+$/, '') === sub,
      );
      const count = countMap.get(index);
      return {
        ...row,
        name: `${sub}.${rows[index].name}`,
        recordcount: count === null || count === undefined ? Number(rows[index].recordcount || 0) : count,
        _count_error: count === null || count === undefined,
        _base_name: rows[index].name,
        _sub: sub,
        _key: `${rows[index].id}:${sub}`,
        _readonly: Number(perm?.readonly || 0),
        _owner: rows[index].account_visibility === 'private' && Number(rows[index].account_owner) === Number(req.user.uid),
        expiretime: perm?.expiretime || rows[index].expiretime || null,
        checkstatus: perm?.expiretime ? 1 : rows[index].checkstatus,
      };
    });
    return { total: expanded.length, rows: expanded.slice(offset, offset + limit) };
  });

  app.post('/api/domain/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { code: -1, msg: ctx.error };
    const meta: any = dnsProviders[String(ctx.info.account.type)] || {};
    let recordLine: any[] = [];
    let minTTL = 1;
    try {
      const lines = await ctx.provider.getRecordLine();
      if (lines) recordLine = Object.entries(lines).map(([name, lineId]) => ({ id: String(lineId), name, parent: null }));
    } catch {
      recordLine = [];
    }
    if (typeof ctx.provider.getMinTTL === 'function') {
      const t = await ctx.provider.getMinTTL().catch?.(() => false);
      if (t && Number(t) > 0) minTTL = Number(t);
    }
    const config = { ...meta, type: ctx.info.account.type, alias: LEGACY_ALIAS_TYPES.has(String(ctx.info.account.type)) };
    const data: any = { ...ctx.info.domain, config, recordLine, minTTL };
    const viewSub = legacySingleSub(ctx.acc, ctx.info.domain);
    if (viewSub) {
      const count = await legacySubCount(ctx.info, viewSub);
      data._base_name = ctx.info.domain.name;
      data._sub = viewSub;
      data.name = `${viewSub}.${ctx.info.domain.name}`;
      if (count !== null) data.recordcount = count;
    }
    if (!ctx.acc.admin) delete data.name_norm;
    if (asText(auth.body.loginurl) === '1') {
      // 快捷登录签发的是"整域名"会话，必须先把调用者的细粒度授权收口：
      // 只有整域名（sub 为空）授权才能换取该会话，只读授权签发只读会话，
      // 仅子域名授权直接拒绝——否则 2 小时会话会把 sub/readonly 放大成整域名可写。
      let readonly = 0;
      if (!ctx.acc.admin) {
        const m = matchPermission(ctx.acc.perms, ctx.info.domain.name, '@', ctx.info.domain);
        if (m < 0) return { code: -1, msg: '无权限：仅整域名授权可使用快捷登录' };
        readonly = m === 1 ? 1 : 0;
      }
      const sysKey = await getSysKey();
      const token = randomUUID();
      const timestamp = Math.floor(Date.now() / 1000);
      // 可写会话沿用原项目签名格式；只读标记参与签名，避免被篡改为可写
      const readonlyParam = readonly ? '&ro=1' : '';
      const sign = md5(sysKey + ctx.info.domain.name + timestamp + token + (readonly ? '1' : '') + sysKey);
      const proto = String(req.headers?.['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim() || 'http';
      const host = String(req.headers?.host || '');
      const base = host ? `${proto}://${host}` : '';
      data.loginurl = `${base}/quicklogin?domain=${encodeURIComponent(ctx.info.domain.name)}&timestamp=${timestamp}&token=${encodeURIComponent(token)}${readonlyParam}&sign=${sign}`;
    }
    return { code: 0, data };
  });

  app.post('/api/record/data/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { total: 0, rows: [] };
    const b = auth.body;
    const limit = Math.max(0, Math.min(10000, Math.floor(Number(b.limit) || 10)));
    const offset = Math.max(0, Math.floor(Number(b.offset) || 0));
    const page = limit > 0 ? Math.floor(offset / limit) + 1 : 1;
    const viewSub = legacySingleSub(ctx.acc, ctx.info.domain);
    if (viewSub) {
      // 子域名视角：厂商通常按整 Zone 分页且不支持子树过滤，先取全量记录再按授权范围筛选，
      // 否则子域名记录不在首页时会被误判为空，且 subdomain=cs 只匹配名为 cs 的记录。
      const all = await fetchAllRecords(ctx.info.domain, ctx.info.account);
      if (all.ok && !all.truncated) {
        const reqSub = asText(b.subdomain);
        const kw = asText(b.keyword).toLowerCase();
        const wantedValue = asText(b.value).toLowerCase();
        const wantedType = asText(b.type).toUpperCase();
        const wantedLine = asText(b.line);
        const wantedStatus = asText(b.status);
        let scoped = (all.list || []).filter((r: any) => isRecordInScope(r.Name, viewSub));
        if (reqSub) scoped = scoped.filter((r: any) => isRecordInScope(r.Name, reqSub));
        if (kw) {
          scoped = scoped.filter((r: any) => {
            const value = (Array.isArray(r.Value) ? r.Value.join(',') : String(r.Value ?? '')).toLowerCase();
            return (
              String(r.Name ?? '').toLowerCase().includes(kw) ||
              value.includes(kw) ||
              String(r.Remark ?? '').toLowerCase().includes(kw)
            );
          });
        }
        if (wantedValue) {
          scoped = scoped.filter((r: any) =>
            (Array.isArray(r.Value) ? r.Value.join(',') : String(r.Value ?? '')).toLowerCase().includes(wantedValue),
          );
        }
        if (wantedType) scoped = scoped.filter((r: any) => String(r.Type ?? '').toUpperCase() === wantedType);
        if (wantedLine) scoped = scoped.filter((r: any) => String(r.Line ?? '') === wantedLine);
        if (wantedStatus) scoped = scoped.filter((r: any) => String(r.Status ?? '') === wantedStatus);
        const pageLimit = limit > 0 ? limit : 10;
        const pageRows = scoped.slice(offset, offset + pageLimit);
        let lineMap: Record<string, string> = {};
        if (pageRows.length && typeof ctx.provider.getRecordLine === 'function') {
          const lines = await ctx.provider.getRecordLine().catch(() => false as const);
          if (lines) for (const [name, lineId] of Object.entries(lines)) lineMap[String(lineId)] = name;
        }
        return {
          total: scoped.length,
          rows: pageRows.map((r: any) => ({
            ...r,
            Domain: `${viewSub}.${ctx.info.domain.name}`,
            Name: legacyRecordNameOut(r.Name, viewSub),
            LineName: lineMap[String(r.Line)] || r.Line,
          })),
        };
      }
    }
    // 单一子域名授权时，必须把该子域名下推给厂商过滤；否则厂商按整 Zone 分页，
    // 子域名记录不在当前页时会被误判为空列表。
    const providerSub = viewSub || asText(b.subdomain) || null;
    const res = await ctx.provider.getDomainRecords(
      page,
      limit > 0 ? limit : 10,
      asText(b.keyword) || null,
      providerSub,
      asText(b.value) || null,
      asText(b.type) || null,
      asText(b.line) || null,
      asText(b.status) || null,
      asText(b.sortName) || null,
      asText(b.sortOrder) || null,
      asText(b.groupid) || null,
    );
    if (res === false) return { total: 0, rows: [] };
    const rawList = res.list || [];
    let list = rawList;
    const hasFilter = !!(
      asText(b.keyword) || asText(b.subdomain) || asText(b.value) ||
      asText(b.type) || asText(b.line) || asText(b.status)
    );
    if (!ctx.acc.admin) {
      list = filterRecords(ctx.acc, ctx.info.domain, list);
      const fullAccess = domainPerms(ctx.acc.perms, ctx.info.domain).some((p) => !p.sub);
      // 仅子域名授权时不得沿用厂商的整 Zone total（会泄露域名记录总数）；
      // 用原始页条数按页边界估算，满页时给出足以启用下一页的值。
      if (!fullAccess) {
        const rawCount = rawList.length;
        res.total = (page - 1) * limit + rawCount + (rawCount >= limit ? 1 : 0);
      }
    }
    if (viewSub) {
      // 子域名视角：记录名相对授权子域名返回（@ 表示子域名本身）。
      list = list.map((r: any) => ({ ...r, Name: legacyRecordNameOut(r.Name, viewSub) }));
      if (!hasFilter) {
        const count = await legacySubCount(ctx.info, viewSub);
        if (count !== null) res.total = count;
      }
    }
    let lineMap: Record<string, string> = {};
    if (list.length && typeof ctx.provider.getRecordLine === 'function') {
      const lines = await ctx.provider.getRecordLine().catch(() => false as const);
      if (lines) {
        for (const [name, lineId] of Object.entries(lines)) lineMap[String(lineId)] = name;
      }
    }
    const rows = list.map((r: any) => ({ ...r, LineName: lineMap[String(r.Line)] || r.Line }));
    const noFilter = !hasFilter;
    if (ctx.acc.admin && noFilter && typeof res.total === 'number' && Number(ctx.info.domain.recordcount) !== Number(res.total)) {
      await query(`UPDATE ${table('domain')} SET recordcount = ? WHERE id = ?`, [Number(res.total), id]);
    }
    const meta = dnsProviders[String(ctx.info.account.type)];
    if (meta?.page) return rows;
    return { total: res.total || 0, rows };
  });

  app.post('/api/record/add/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { code: -1, msg: ctx.error };
    const b = auth.body;
    const name = asText(b.name);
    const type = asText(b.type);
    const value = asText(b.value, 4096);
    if (!name || !type || !value) return { code: -1, msg: '参数不能为空' };
    const sub = legacySingleSub(ctx.acc, ctx.info.domain);
    const upstreamName = sub ? legacyRecordNameIn(name, sub) : name;
    const typeErr = legacyTypeError(ctx.info.account.type, type);
    if (typeErr) return { code: -1, msg: typeErr };
    const invalid = validateRecordInput(type, upstreamName, value);
    if (invalid) return { code: -1, msg: invalid };
    const err = writeErr(ctx.acc, ctx.info.domain, upstreamName);
    if (err) return { code: -1, msg: err };
    // 未传 line 时保持各厂商默认线路，不能统一塞成 "default"（DNSPod/华为云默认值不同）
    const line = asText(b.line);
    const rid = await ctx.provider.addDomainRecord(
      upstreamName, type, value, line || undefined, legacyNumber(b.ttl, 600), legacyNumber(b.mx, 1),
      b.weight !== undefined && b.weight !== '' ? legacyNumber(b.weight, 0) : null, asText(b.remark) || null,
    );
    if (!rid) return { code: -1, msg: '添加解析记录失败，' + ctx.provider.getError() };
    await bumpRecordCount(id, 1);
    audit(req, { targetType: 'record', targetId: String(rid), targetName: recFull(upstreamName, ctx.info.domain.name), summary: `旧版API添加解析 ${upstreamName} ${type} ${value}` });
    return { code: 0, msg: '添加解析记录成功！' };
  });

  app.post('/api/record/update/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { code: -1, msg: ctx.error };
    const b = auth.body;
    const recordid = asText(b.recordid);
    const name = asText(b.name);
    const type = asText(b.type);
    const value = asText(b.value, 4096);
    if (!recordid || !name || !type || !value) return { code: -1, msg: '参数不能为空' };
    const sub = legacySingleSub(ctx.acc, ctx.info.domain);
    const upstreamName = sub ? legacyRecordNameIn(name, sub) : name;
    const typeErr = legacyTypeError(ctx.info.account.type, type);
    if (typeErr) return { code: -1, msg: typeErr };
    let cur: any = null;
    if (!ctx.acc.admin) {
      cur = await ctx.provider.getDomainRecordInfo(recordid);
      if (!cur || !(await recordBelongsToDomain(ctx.provider, ctx.info, recordid, cur))) return { code: -1, msg: '无权限操作该记录' };
      let e = writeErr(ctx.acc, ctx.info.domain, cur.Name);
      if (e) return { code: -1, msg: e };
      e = writeErr(ctx.acc, ctx.info.domain, upstreamName);
      if (e) return { code: -1, msg: '新记录超出授权子域名范围' };
    }
    const invalid = validateRecordInput(type, upstreamName, value);
    if (invalid) return { code: -1, msg: invalid };
    const line = asText(b.line);
    const remarkText = asText(b.remark) || null;
    const ok = await ctx.provider.updateDomainRecord(
      recordid, upstreamName, type, value, line || undefined, legacyNumber(b.ttl, 600), legacyNumber(b.mx, 1),
      b.weight !== undefined && b.weight !== '' ? legacyNumber(b.weight, 0) : null, remarkText,
    );
    if (!ok) return { code: -1, msg: '修改解析记录失败，' + ctx.provider.getError() };
    if (b.remark !== undefined && typeof ctx.provider.updateDomainRecordRemark === 'function') {
      const changed = !cur || String(cur.Remark ?? '') !== String(remarkText ?? '');
      if (changed) await ctx.provider.updateDomainRecordRemark(recordid, remarkText).catch(() => false);
    }
    invalidateDomainRecordCaches(id);
    audit(req, { targetType: 'record', targetId: recordid, targetName: recFull(upstreamName, ctx.info.domain.name), summary: `旧版API修改解析 ${upstreamName} ${type} ${value}` });
    return { code: 0, msg: '修改解析记录成功！' };
  });

  app.post('/api/record/delete/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { code: -1, msg: ctx.error };
    const recordid = asText(auth.body.recordid);
    if (!recordid) return { code: -1, msg: '参数不能为空' };
    let cur: any = null;
    if (!ctx.acc.admin) {
      cur = await ctx.provider.getDomainRecordInfo(recordid);
      if (!cur || !(await recordBelongsToDomain(ctx.provider, ctx.info, recordid, cur))) return { code: -1, msg: '无权限操作该记录' };
      const e = writeErr(ctx.acc, ctx.info.domain, cur.Name);
      if (e) return { code: -1, msg: e };
    }
    const ok = await ctx.provider.deleteDomainRecord(recordid);
    if (!ok) return { code: -1, msg: '删除解析记录失败，' + ctx.provider.getError() };
    await bumpRecordCount(id, -1);
    audit(req, { targetType: 'record', targetId: recordid, targetName: ctx.info.domain.name, summary: `旧版API删除解析 ${cur?.Name || recordid}` });
    return { code: 0, msg: '删除解析记录成功！' };
  });

  app.post('/api/record/status/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { code: -1, msg: ctx.error };
    const b = auth.body;
    const recordid = asText(b.recordid);
    const status = asText(b.status);
    if (!recordid) return { code: -1, msg: '参数不能为空' };
    let cur: any = null;
    if (!ctx.acc.admin) {
      cur = await ctx.provider.getDomainRecordInfo(recordid);
      if (!cur || !(await recordBelongsToDomain(ctx.provider, ctx.info, recordid, cur))) return { code: -1, msg: '无权限操作该记录' };
      const e = writeErr(ctx.acc, ctx.info.domain, cur.Name);
      if (e) return { code: -1, msg: e };
    }
    const ok = await ctx.provider.setDomainRecordStatus(recordid, status);
    if (!ok) return { code: -1, msg: '操作失败，' + ctx.provider.getError() };
    invalidateDomainRecordCaches(id);
    audit(req, { targetType: 'record', targetId: recordid, targetName: ctx.info.domain.name, summary: `旧版API${Number(status) ? '启用' : '暂停'}解析 ${cur?.Name || recordid}` });
    return { code: 0, msg: '操作成功！' };
  });

  app.post('/api/record/remark/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { code: -1, msg: ctx.error };
    const b = auth.body;
    const recordid = asText(b.recordid);
    if (!recordid) return { code: -1, msg: '参数不能为空' };
    const remark = asText(b.remark) || null;
    let cur: any = null;
    if (!ctx.acc.admin) {
      cur = await ctx.provider.getDomainRecordInfo(recordid);
      if (!cur || !(await recordBelongsToDomain(ctx.provider, ctx.info, recordid, cur))) return { code: -1, msg: '无权限操作该记录' };
      const e = writeErr(ctx.acc, ctx.info.domain, cur.Name);
      if (e) return { code: -1, msg: e };
    }
    if (typeof ctx.provider.updateDomainRecordRemark !== 'function') return { code: -1, msg: '操作失败，该DNS类型不支持备注' };
    const ok = await ctx.provider.updateDomainRecordRemark(recordid, remark);
    if (!ok) return { code: -1, msg: '操作失败，' + ctx.provider.getError() };
    invalidateDomainRecordCaches(id);
    audit(req, { targetType: 'record', targetId: recordid, targetName: ctx.info.domain.name, summary: `旧版API修改备注 ${recordid}` });
    return { code: 0, msg: '操作成功！' };
  });

  app.post('/api/record/batch/:id', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) return legacyReject(reply, auth);
    const id = Number((req.params as any).id);
    const ctx = await legacyProvider(id, req);
    if ('error' in ctx) return { code: -1, msg: ctx.error };
    const b = auth.body;
    const action = asText(b.action);
    let records: any[] = [];
    try {
      const raw = b.recordinfo;
      records = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      records = [];
    }
    if (!action || !Array.isArray(records) || !records.length) return { code: -1, msg: '参数不能为空' };
    if (records.length > 500) return { code: -1, msg: '单次最多操作 500 条解析记录' };
    if (!ctx.acc.admin) {
      const map = await fetchProviderRecordMap(ctx.provider);
      for (const r of records) {
        const cur = map ? map.get(String(r.RecordId)) : await ctx.provider.getDomainRecordInfo(String(r.RecordId));
        if (!cur) return { code: -1, msg: '无权限操作该记录' };
        if (!map && !(await recordBelongsToDomain(ctx.provider, ctx.info, String(r.RecordId), cur))) {
          return { code: -1, msg: '无权限操作该记录' };
        }
        const e = writeErr(ctx.acc, ctx.info.domain, cur.Name);
        if (e) return { code: -1, msg: e };
      }
    }
    const provider = ctx.provider;
    const providerConfig = await accountConfigOf(ctx.info.account);
    const makeLegacyProvider = (): any =>
      getDnsProvider(ctx.info.account.type, providerConfig, ctx.info.domain.name, ctx.info.domain.thirdid);
    audit(req, { targetType: 'record', targetName: ctx.info.domain.name, summary: `旧版API批量${action} ${records.length} 条记录`, detail: { action, count: records.length } });
    if (action === 'open' || action === 'pause') {
      const st = action === 'open' ? '1' : '0';
      const results = await runRecordGroups(records, 8, async (r: any) => !!(await makeLegacyProvider().setDomainRecordStatus(String(r.RecordId), st)));
      const success = results.filter(Boolean).length;
      if (success) invalidateDomainRecordCaches(id);
      return { code: 0, msg: `成功${action === 'open' ? '启用' : '暂停'}${success}条解析记录` };
    }
    if (action === 'delete') {
      const results = await runRecordGroups(records, 8, async (r: any) => !!(await makeLegacyProvider().deleteDomainRecord(String(r.RecordId))));
      const success = results.filter(Boolean).length;
      if (success) await bumpRecordCount(id, -success);
      return { code: 0, msg: `成功删除${success}条解析记录` };
    }
    if (action === 'remark') {
      if (typeof provider.updateDomainRecordRemark !== 'function') return { code: -1, msg: '该DNS类型不支持备注' };
      const remark = asText(b.remark) || null;
      const results = await runRecordGroups(records, 8, async (r: any) => !!(await makeLegacyProvider().updateDomainRecordRemark(String(r.RecordId), remark)));
      const success = results.filter(Boolean).length;
      if (success) invalidateDomainRecordCaches(id);
      return { code: 0, msg: `批量修改备注，成功${success}条，失败${results.length - success}条` };
    }
    if (action === 'group') {
      if (typeof provider.changeRecordGroup !== 'function') return { code: -1, msg: '该DNS类型不支持分组' };
      const ids = records.map((r: any) => String(r.RecordId));
      const ok = await makeLegacyProvider().changeRecordGroup(ids, asText(b.groupid));
      if (ok) invalidateDomainRecordCaches(id);
      return ok ? { code: 0, msg: `成功修改${ids.length}条记录的分组` } : { code: -1, msg: '修改分组失败，' + provider.getError() };
    }
    return { code: -1, msg: '不支持的操作' };
  });

  app.get('/api/domains/:id/recordlog', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const info = await getDomainWithAccount(id, req.user);
    if (!info) return { code: -1, msg: '域名或账户不存在' };
    const acc = await getUserPerms(req);
    // 解析日志含整个域名的记录名，保持整域名授权，避免子域名用户看到其他子域名
    if (!acc.admin && matchPermission(acc.perms, info.domain.name, '@', info.domain) < 0) return { code: -1, msg: '无权限' };
    const provider: any = getDnsProvider(info.account.type, await accountConfigOf(info.account), info.domain.name, info.domain.thirdid);
    if (!provider || typeof provider.getDomainRecordLog !== 'function') return { code: -1, msg: '该DNS类型不支持解析日志' };
    const q = req.query || {};
    const res = await provider.getDomainRecordLog(Math.min(10000, Math.max(1, Number(q.page || 1) || 1)), clampLimit(q.pagesize, 20, 500), q.keyword || null, q.startdate || null, q.enddate || null);
    if (res === false) return { code: -1, msg: '获取解析日志失败，' + provider.getError() };
    return { code: 0, data: res };
  });
}

async function bumpRecordCount(domainId: number, delta: number) {
  await query(`UPDATE ${table('domain')} SET recordcount = GREATEST(recordcount + ?, 0) WHERE id = ?`, [delta, domainId]);
  invalidateDomainRecordCaches(domainId);
}

// MX 优先级 0 是合法值：旧写法 Number(mx || 1) 会把 0 静默改成 1
function mxOrDefault(value: any): number {
  if (value === undefined || value === null || value === '') return 1;
  const n = Number(value);
  return Number.isFinite(n) ? n : 1;
}

// 依据记录值推断记录类型（与原项目 getDnsType 一致）
function detectType(value: string): string {
  const v = String(value).trim();
  if (net.isIPv4(v)) return 'A';
  if (net.isIPv6(v)) return 'AAAA';
  return 'CNAME';
}

// 服务端记录写入校验：类型白名单 + 名称/值长度与控制字符。
// 不能把「前端下拉框」当作唯一约束——直连 API 可以写任意类型/超长值。
// 覆盖各厂商常见记录类型；PTR/HTTPS/SVCB 等也要允许编辑既有记录，
// 否则前端原样提交 row.Type 时会被白名单拒绝。
const RECORD_TYPE_RE =
  /^(A|AAAA|CNAME|TXT|MX|NS|SRV|CAA|ALIAS|ANAME|DNAME|PTR|HTTPS|SVCB|NAPTR|TLSA|DS|DNSKEY|SSHFP|URI|SPF|APP|REDIRECT_URL|FORWARD_URL)$/;
function validateRecordInput(type: any, name: any, value: any): string | null {
  const t = String(type ?? '').trim().toUpperCase();
  if (!RECORD_TYPE_RE.test(t)) return '不支持的记录类型';
  const n = String(name ?? '').trim();
  // 空名表示根记录（部分调用方用 '' / '@'），仅拒绝空白与控制字符
  if (n.length > 255 || /[\s\x00-\x1f]/.test(n)) return '记录名不合法';
  const v = String(value ?? '');
  if (!v.length) return '记录值不能为空';
  if (v.length > 8192 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)) return '记录值不合法';
  return null;
}
