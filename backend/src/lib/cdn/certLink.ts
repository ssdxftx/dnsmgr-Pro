import { domainToASCII } from 'node:url';
import { createHash } from 'node:crypto';
import { query, queryOne, table } from '../../db.js';
import { certConfig } from '../cert/factory.js';
import { getCdnProvider } from './factory.js';
import type { CertDeployPlan } from './types.js';

// 允许注入连接，便于测试
type QueryFn = (sql: string, params?: any[]) => Promise<any>;

import { decryptConfig, encryptConfig, encryptAccountConfig } from '../secret.js';
import { findAnyVaultDekForUser } from '../vault/service.js';
import { CertOrderService } from '../certService.js';
import { canAccessCertOrder } from '../accounts/visibility.js';
import { loadAccountConfig } from '../accounts/taskConfig.js';
import { withDistributedLockResult } from '../scheduler/distLock.js';

// 加密配置每次重新 AES 解密 + JSON.stringify 的成本会随账户/任务数量线性增长。
// 密文本身带随机 IV，只要配置未更新，密文文本就保持不变；按密文哈希缓存解密结果，
// 重复联动时只做一次廉价哈希即可复用，避免 O(账户数)/O(任务数) 次重复解密。
const configDecodeCache = new Map<string, { at: number; value: any; json: string }>();
const CONFIG_DECODE_CACHE_MAX = 2000;
const CONFIG_DECODE_CACHE_TTL_MS = 5 * 60_000;

function decodeConfigCached(raw: any): { value: any; json: string } {
  const key = createHash('sha256').update(String(raw ?? '')).digest('hex');
  const hit = configDecodeCache.get(key);
  if (hit && Date.now() - hit.at < CONFIG_DECODE_CACHE_TTL_MS) return hit;
  const value = decryptConfig(raw);
  const entry = { at: Date.now(), value, json: JSON.stringify(value || {}) };
  if (configDecodeCache.size >= CONFIG_DECODE_CACHE_MAX) {
    const oldest = configDecodeCache.keys().next().value;
    if (oldest) configDecodeCache.delete(oldest);
  }
  configDecodeCache.set(key, entry);
  return entry;
}

// 证书联动阶段：order=证书订单、issue=签发、account=部署账户、task=部署任务、deploy=部署到 CDN
export type LinkNode = 'order' | 'issue' | 'account' | 'task' | 'deploy';
export type LinkStatus = 'doing' | 'ok' | 'fail';

// 记录联动执行阶段，供前端实时查看；日志写入失败不影响主流程
export async function linkLog(
  did: number,
  oid: number,
  node: LinkNode,
  status: LinkStatus,
  message: string,
  q: QueryFn = query,
): Promise<void> {
  try {
    await q(`INSERT INTO ${table('cert_link_log')} (did, oid, node, status, message, addtime) VALUES (?, ?, ?, ?, ?, NOW())`, [
      Number(did || 0),
      Number(oid || 0),
      node,
      status,
      String(message || '').slice(0, 500),
    ]);
  } catch {
    // 忽略日志写入错误
  }
}


// 解析证书字段的 show 条件（仅支持 key=='value' 形式，其余视为显示）
export function showOk(show: string, config: Record<string, any>): boolean {
  const m = String(show).match(/^\s*(\w+)\s*==\s*'([^']*)'\s*$/);
  if (m) return String(config[m[1]] ?? '') === m[2];
  return true;
}

// 证书提供商是否可用：类型存在且必填密钥已配置
export function providerReady(type: string, config: Record<string, any>): boolean {
  const meta = certConfig[type];
  if (!meta) return false;
  for (const [key, f] of Object.entries<any>(meta.inputs || {})) {
    if (!f?.required) continue;
    if (f.show && !showOk(f.show, config)) continue;
    if (!config[key]) return false;
  }
  return true;
}

export const DEFAULT_LE_EMAIL = (process.env.DNSMGR_LE_EMAIL || 'admin@example.com').trim();

// 查找或创建默认 Let's Encrypt 账户（固定邮箱）
export async function ensureDefaultLetsEncrypt(q: QueryFn = query): Promise<number> {
  const rows: any = await q(`SELECT id, config FROM ${table('cert_account')} WHERE type = 'letsencrypt' AND deploy = 0`);
  for (const r of rows as any[]) {
    try {
      if ((await loadAccountConfig(r)).email === DEFAULT_LE_EMAIL) return Number(r.id);
    } catch {
      // 私有证书账户在后台无会话时跳过，继续查找或创建默认账户
    }
  }
  const res: any = await q(
    `INSERT INTO ${table('cert_account')} (type, name, config, remark, deploy, addtime) VALUES ('letsencrypt', ?, ?, ?, 0, NOW())`,
    ["默认Let's Encrypt", JSON.stringify({ email: DEFAULT_LE_EMAIL, mode: 'live', proxy: '0' }), '由 CDN 证书联动自动创建'],
  );
  return Number(res?.insertId || 0);
}

// 解析可用的证书账户：指定账户不可用（不存在/密钥不全/不支持泛域名）时回退默认 Let's Encrypt
export async function resolveCertAccount(
  configuredAid: number,
  opts: { requireWildcard?: boolean } = {},
  q: QueryFn = query,
): Promise<{ aid: number; account: any; usingDefault: boolean }> {
  const pick = async (id: number): Promise<any> => {
    if (!id) return null;
    const rows: any = await q(`SELECT * FROM ${table('cert_account')} WHERE id = ? AND deploy = 0 LIMIT 1`, [id]);
    return rows[0] || null;
  };
  const usable = async (a: any): Promise<boolean> => {
    if (!a) return false;
    try {
      return providerReady(a.type, await loadAccountConfig(a)) && (!opts.requireWildcard || !!certConfig[a.type]?.wildcard);
    } catch {
      return false;
    }
  };
  const configured = await pick(configuredAid);
  if (await usable(configured)) return { aid: Number(configured.id), account: configured, usingDefault: false };
  const aid = await ensureDefaultLetsEncrypt(q);
  return { aid, account: await pick(aid), usingDefault: true };
}

// 精确匹配的已签发证书：绑定域名恰好包含目标子域名（通配符不参与精确匹配）
export async function findExactCertOrders(name: string, q: QueryFn = query): Promise<any[]> {
  const need = domainToASCII(name.toLowerCase());
  const rows = await q(
    `SELECT O.id AS oid, O.aid, O.issuer, O.expiretime, GROUP_CONCAT(D.domain ORDER BY D.sort SEPARATOR ',') AS doms
       FROM ${table('cert_order')} O JOIN ${table('cert_domain')} D ON D.oid = O.id
      WHERE O.status = 3 AND O.expiretime IS NOT NULL AND O.expiretime > NOW()
      GROUP BY O.id
     HAVING SUM(CASE WHEN LOWER(D.domain) = ? THEN 1 ELSE 0 END) > 0
      ORDER BY O.expiretime ASC`,
    [need],
  );
  return (rows as any[]).map((r) => {
    const domains = String(r.doms || '').split(',').filter(Boolean);
    return { oid: Number(r.oid), aid: Number(r.aid), name: domains[0] || name, issuer: r.issuer || '', expiretime: r.expiretime, domains };
  });
}

// 在指定证书账户下查找绑定域名集合完全一致的订单（避免重复下单）
export async function findOrderByDomains(aid: number, domains: string[], q: QueryFn = query): Promise<any | null> {
  const want = [...domains].sort();
  const rows = await q(
    `SELECT O.id, O.aid, O.status, O.error, O.link,
            GROUP_CONCAT(D.domain ORDER BY D.domain SEPARATOR ',') AS doms
       FROM ${table('cert_order')} O JOIN ${table('cert_domain')} D ON D.oid = O.id
      WHERE O.aid = ? AND (O.status IN (0, 1, 2) OR (O.status = 3 AND O.expiretime IS NOT NULL AND O.expiretime > NOW()))
      GROUP BY O.id`,
    [aid],
  );
  for (const r of rows as any[]) {
    const list = String(r.doms || '').split(',').filter(Boolean).sort();
    if (list.length === want.length && JSON.stringify(list) === JSON.stringify(want)) return r;
  }
  return null;
}

/** 解析 link：兼容旧的单值 cdnDomainId 与新的 cdnDomainIds 数组。 */
export function cdnLinkIds(link: any): number[] {
  let value: any = link;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!value || typeof value !== 'object') return [];
  const out: number[] = [];
  const push = (v: any) => {
    const n = Number(v);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  };
  if (Array.isArray(value.cdnDomainIds)) for (const v of value.cdnDomainIds) push(v);
  push(value.cdnDomainId);
  return out;
}

/**
 * 把订单与一个或多个 CDN 域名关联。
 * link 字段保留 cdnDomainId 作为主关联（兼容生成列/旧数据），同时用 cdnDomainIds 保存全部关联，
 * 避免同一张证书被第二个域名复用时覆盖第一个域名的续签联动。
 */
export async function addOrderCdnLinks(orderId: number, cdnDomainIds: number[], q: QueryFn = query): Promise<number[]> {
  const oid = Number(orderId);
  const dids = [...new Set((cdnDomainIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!oid || !dids.length) return [];
  // 先查后写必须使用 CAS：两个域名并发选择同一张证书时，
  // 直接覆盖会把先写入的域名从联动列表中挤掉，导致该域名不再参与续签部署。
  for (let attempt = 0; attempt < 8; attempt++) {
    const rows: any = await q(`SELECT link FROM ${table('cert_order')} WHERE id = ?`, [oid]);
    if (!rows[0]) return [];
    const previous = rows[0].link;
    const ids = cdnLinkIds(previous);
    let changed = false;
    for (const did of dids) {
      if (!ids.includes(did)) {
        ids.push(did);
        changed = true;
      }
    }
    if (!changed) return ids;
    const link = JSON.stringify({ cdnDomainId: ids[0], cdnDomainIds: ids });
    const res: any = await q(
      `UPDATE ${table('cert_order')} SET link = ? WHERE id = ? AND (link = ? OR (link IS NULL AND ? IS NULL))`,
      [link, oid, previous ?? null, previous ?? null],
    );
    if (Number(res?.affectedRows ?? res?.changes ?? 0) > 0) return ids;
  }
  throw new Error('证书联动关系更新冲突，请稍后重试');
}

/** 兼容旧调用：把订单关联到单个 CDN 域名 */
export async function linkOrderToCdnDomain(orderId: number, cdnDomainId: number, q: QueryFn = query): Promise<void> {
  await addOrderCdnLinks(orderId, [cdnDomainId], q);
}

// 跨实例互斥：进程内 Map 只能约束单副本，多副本会各自先查后建。
function lockKey(prefix: string, value: string): string {
  return prefix + createHash('sha256').update(value).digest('hex').slice(0, 32);
}

async function withNamedLock<T>(prefix: string, value: string, fn: () => Promise<T>): Promise<T> {
  const outcome = await withDistributedLockResult(lockKey(prefix, value), fn, 10);
  if (!outcome.locked) throw new Error('该证书联动操作正在处理中，请稍后再试');
  return outcome.result as T;
}

// 按「账户 + 域名集合」串行化订单创建：避免并发（CDN 联动/连点）下 findOrderByDomains
// 先查后建竞态生成同域名多张订单，导致重复消耗 CA 配额与 TXT 记录互相删除
const orderLocks = new Map<string, Promise<unknown>>();
function withOrderLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = orderLocks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.then(() => undefined, () => undefined);
  orderLocks.set(key, tail);
  tail.then(() => {
    if (orderLocks.get(key) === tail) orderLocks.delete(key);
  });
  return run;
}

// 新建证书订单并绑定域名（可指定 link 联动信息）
export async function createOrder(aid: number, domains: string[], link: string | null = null, q: QueryFn = query): Promise<any> {
  const linkIds = cdnLinkIds(link);
  const normalizedLink = linkIds.length ? JSON.stringify({ cdnDomainId: linkIds[0], cdnDomainIds: linkIds }) : link;
  const res: any = await q(`INSERT INTO ${table('cert_order')} SET ?`, [
    { aid, keytype: 'RSA', keysize: 2048, addtime: new Date(), updatetime: new Date(), issuer: '', status: 0, isauto: 1, retrytime: new Date(), link: normalizedLink },
  ]);
  const id = Number(res?.insertId || 0);
  if (domains.length) {
    // 多值 INSERT 替代逐条插入
    const values = domains.map(() => '(?, ?, ?)').join(', ');
    const params = domains.flatMap((d, idx) => [id, domainToASCII(d), idx + 1]);
    await q(`INSERT INTO ${table('cert_domain')} (oid, domain, sort) VALUES ${values}`, params);
  }
  const rows: any = await q(`SELECT * FROM ${table('cert_order')} WHERE id = ?`, [id]);
  return rows[0];
}

// 站点级通配符订单：存在即复用，不存在则创建，交由证书调度器完成签发
export async function ensureWildcardOrder(aid: number, domains: string[], q: QueryFn = query): Promise<any> {
  const key = aid + '|' + [...domains].sort().join(',');
  return withNamedLock('dnsmgr:cert-wildcard:', key, () =>
    withOrderLock(key, async () => {
      const existing = await findOrderByDomains(aid, domains, q);
      if (existing) return existing;
      return await createOrder(aid, domains, null, q);
    }),
  );
}

// 精确子域名订单：只绑定目标子域名，不含根域/通配符/额外 SAN
export async function ensureExactOrder(aid: number, domain: string, link: string | null = null, q: QueryFn = query): Promise<any> {
  const key = aid + '|' + domain;
  return withNamedLock('dnsmgr:cert-exact:', key, () => withOrderLock(key, async () => {
    const existing = await findOrderByDomains(aid, [domain], q);
    if (existing) {
      // 复用已有订单时合并联动信息：不能覆盖此前域名，否则前一个域名的续签部署被静默切断。
      const ids = cdnLinkIds(link);
      if (ids.length) {
        const merged = await addOrderCdnLinks(Number(existing.id), ids, q);
        existing.link = JSON.stringify({ cdnDomainId: merged[0], cdnDomainIds: merged });
      }
      return existing;
    }
    return await createOrder(aid, [domain], link, q);
  }));
}

// 复用 CDN 账户密钥：按（类型 + 配置）查找或创建自动部署账户
export async function ensureDeployAccount(plan: CertDeployPlan, q: QueryFn = query): Promise<number> {
  const cfg = JSON.stringify(plan.accountConfig || {});
  const ownerUid = Math.max(0, Number(plan.ownerUid || 0));
  const visibility = plan.visibility === 'private' ? 'private' : 'shared';
  return withNamedLock('dnsmgr:cert-deploy-account:', plan.accountType + '|' + ownerUid + '|' + visibility + '|' + cfg, async () => {
  // 加密存储使用随机 IV，无法按密文比较，改为按类型取出后解密比对。
  // 私有 CDN 账户的云密钥必须继续保持私有，不能因配置相同就复用共享部署账户。
  const rows: any = await q(
    `SELECT id, config, owner_uid, visibility FROM ${table('cert_account')} WHERE type = ? AND deploy = 1`,
    [plan.accountType],
  );
  const hit = (rows as any[]).find(
    (r: any) =>
      decodeConfigCached(r.config).json === cfg &&
      Number(r.owner_uid || 0) === ownerUid &&
      String(r.visibility || 'shared') === visibility,
  );
  if (hit?.id) return Number(hit.id);
  // 私有自动部署账户必须与普通私有账户一样使用用户保险库 DEK；后台任务只允许便捷模式。
  const dek = visibility === 'private' ? await findAnyVaultDekForUser(ownerUid) : null;
  const res: any = await q(
    `INSERT INTO ${table('cert_account')} (type, name, config, remark, deploy, owner_uid, visibility, addtime) VALUES (?, ?, ?, ?, 1, ?, ?, NOW())`,
    [
      plan.accountType,
      plan.accountName || 'CDN 证书联动（' + plan.accountType + '）',
      encryptAccountConfig(plan.accountConfig || {}, visibility === 'private', dek),
      '由 CDN 证书联动自动创建',
      ownerUid,
      visibility,
    ],
  );
  return Number(res?.insertId || 0);
  });
}

// 按（部署账户 + 证书订单 + 配置）去重创建自动部署任务，保证续签后自动更新
export async function ensureDeployTask(
  aid: number,
  oid: number,
  config: Record<string, any>,
  q: QueryFn = query,
): Promise<{ taskId: number; created: boolean }> {
  const cfg = JSON.stringify(config);
  return withNamedLock('dnsmgr:cert-deploy-task:', aid + '|' + oid + '|' + cfg, async () => {
  const rows: any = await q(`SELECT id, active, config FROM ${table('cert_deploy')} WHERE aid = ? AND oid = ?`, [aid, oid]);
  // 加密存储使用随机 IV，需解密后比较配置
  const hit = (rows as any[]).find((r: any) => decodeConfigCached(r.config).json === cfg);
  if (hit?.id) {
    if (!hit.active) await q(`UPDATE ${table('cert_deploy')} SET active = 1 WHERE id = ?`, [hit.id]);
    return { taskId: Number(hit.id), created: false };
  }
  const res: any = await q(
    `INSERT INTO ${table('cert_deploy')} (aid, oid, config, remark, addtime, status, active) VALUES (?, ?, ?, ?, NOW(), 0, 1)`,
    [aid, oid, encryptConfig(config), 'CDN 证书联动自动部署'],
  );
  return { taskId: Number(res?.insertId || 0), created: true };
  });
}

// 由已构造的 provider + 加速域名行，生成部署计划并创建自动部署任务
export async function ensureCertDeploy(
  provider: any,
  row: any,
  scope: any,
  orderId: number,
  q: QueryFn = query,
): Promise<{ taskId: number; created: boolean } | false> {
  const did = Number(row?.id || 0);
  if (!provider || typeof provider.getCertDeployPlan !== 'function' || !scope) {
    await linkLog(did, orderId, 'account', 'fail', '该厂商或站点不支持自动部署', q);
    return false;
  }
  let plan: any = false;
  let planErr = '';
  try {
    plan = await provider.getCertDeployPlan(row.name, scope);
  } catch (e: any) {
    plan = false;
    planErr = e?.message || String(e);
  }
  if (!plan?.accountType || !plan?.config) {
    await linkLog(did, orderId, 'account', 'fail', '无法生成部署计划' + (planErr ? '：' + planErr : ''), q);
    return false;
  }
  // 关键：产品类型必须写入任务配置，否则部署时无法识别要上传/绑定到哪个云产品
  const taskConfig = { ...plan.config, product: plan.product };
  const cdnAcct: any = Number(row?.aid) > 0
    ? await queryOne(`SELECT owner_uid, visibility FROM ${table('cdn_account')} WHERE id = ?`, [Number(row.aid)])
    : null;
  const deployAid = await ensureDeployAccount(
    {
      ...plan,
      ownerUid: Number(cdnAcct?.owner_uid || 0),
      visibility: cdnAcct?.visibility === 'private' ? 'private' : 'shared',
    },
    q,
  );
  if (!deployAid) {
    await linkLog(did, orderId, 'account', 'fail', '创建自动部署账户失败（密钥或配置不完整）', q);
    return false;
  }
  await linkLog(did, orderId, 'account', 'ok', `已准备自动部署账户 #${deployAid}（${plan.accountName || plan.accountType}）`, q);
  const task = await ensureDeployTask(deployAid, orderId, taskConfig, q);
  await linkLog(did, orderId, 'task', 'ok', `${task.created ? '已创建' : '已复用'}自动部署任务 #${task.taskId}，等待部署`, q);
  return task;
}

// 按加速域名 ID 解析厂商与站点作用域，创建自动部署任务（供订单签发成功后回调）
export async function ensureCertDeployForDomain(cdnDomainId: number, orderId: number): Promise<{ taskId: number; created: boolean } | false> {
  const did = Number(cdnDomainId || 0);
  const row = await queryOne(`SELECT * FROM ${table('cdn_domain')} WHERE id = ?`, [cdnDomainId]);
  if (!row) {
    await linkLog(did, orderId, 'account', 'fail', '加速域名不存在，无法创建部署任务');
    return false;
  }
  const acct = await queryOne(`SELECT * FROM ${table('cdn_account')} WHERE id = ?`, [row.aid]);
  if (!acct) {
    await linkLog(did, orderId, 'account', 'fail', 'CDN 账户不存在，无法创建部署任务');
    return false;
  }
  let config: Record<string, any>;
  try {
    config = await loadAccountConfig(acct);
  } catch (e: any) {
    const msg = String(e?.message || '');
    await linkLog(did, orderId, 'account', 'fail', /锁定/.test(msg) ? '保险库已锁定，请先解锁后重试' : msg || '账户配置无法解密');
    return false;
  }
  const provider: any = getCdnProvider(acct.type, config);
  if (!provider || typeof provider.getCertScope !== 'function') {
    await linkLog(did, orderId, 'account', 'fail', '该 CDN 类型不支持证书联动部署');
    return false;
  }
  if (row.zone_id) {
    if (typeof provider.setZoneId === 'function') provider.setZoneId(row.zone_id);
    if (typeof provider.setSiteId === 'function') provider.setSiteId(row.zone_id);
  }
  const scope = await provider.getCertScope(row.name);
  if (!scope) {
    await linkLog(did, orderId, 'account', 'fail', '未找到该域名的加速站点（Zone/Site），请先在控制台创建');
    return false;
  }
  await linkLog(did, orderId, 'account', 'ok', `已定位加速站点 ${scope.siteName || scope.siteId}`);
  const task = await ensureCertDeploy(provider, row, scope, orderId);
  // https_enabled 仅在实际部署成功后置位（见 logDeployResult），避免创建任务即标记为已启用
  return task;
}

// 订单签发成功后：若订单带 CDN 部署联动标记，自动创建部署任务（失败不创建）
export async function processOrderLink(orderId: number): Promise<void> {
  const order = await queryOne(`SELECT link FROM ${table('cert_order')} WHERE id = ?`, [orderId]);
  if (!order?.link) return;
  for (const did of cdnLinkIds(order.link)) {
    await linkLog(did, orderId, 'issue', 'ok', '证书已签发，开始创建 CDN 自动部署任务');
    await ensureCertDeployForDomain(did, orderId);
  }
}

// 证书订单处理失败时写入联动阶段日志（仅针对带 CDN 联动的订单，成功由 processOrderLink 记录）
export async function logOrderFailure(orderId: number, error?: string): Promise<void> {
  const order = await queryOne(`SELECT link FROM ${table('cert_order')} WHERE id = ?`, [orderId]);
  if (!order?.link) return;
  for (const did of cdnLinkIds(order.link)) {
    await linkLog(did, orderId, 'issue', 'fail', '证书签发失败：' + (error || '未知错误'));
  }
}

// 部署任务执行完成后，把结果写入联动阶段日志（仅针对带 CDN 联动的订单）
export async function logDeployResult(taskId: number, status: number, error?: string): Promise<void> {
  const task = await queryOne(`SELECT oid, config FROM ${table('cert_deploy')} WHERE id = ?`, [taskId]);
  const oid = Number(task?.oid || 0);
  if (!oid) return;
  const order = await queryOne(`SELECT link FROM ${table('cert_order')} WHERE id = ?`, [oid]);
  if (!order?.link) return;
  const linked = cdnLinkIds(order.link);
  // 一个证书订单可联动多个 CDN 域名；部署任务只针对其中一个域名。
  // 不能因为订单成功就把所有联动域名都标成已启用 HTTPS。
  let taskDomain = '';
  try {
    taskDomain = String(decodeConfigCached(task.config).value?.domain || '').trim().toLowerCase();
  } catch {
    taskDomain = '';
  }
  let targets: number[] = [];
  if (taskDomain && linked.length > 1) {
    const rows: any[] = await query(
      `SELECT id, name FROM ${table('cdn_domain')} WHERE id IN (${linked.map(() => '?').join(',')})`,
      linked,
    );
    const hit = rows.find((r) => String(r.name || '').toLowerCase() === taskDomain);
    targets = hit ? [Number(hit.id)] : [];
  } else if (taskDomain && linked.length === 1) {
    const row = await queryOne(`SELECT name FROM ${table('cdn_domain')} WHERE id = ?`, [linked[0]]);
    if (String(row?.name || '').toLowerCase() === taskDomain) targets = [linked[0]];
  }
  for (const did of targets) {
    if (status === 1) {
      await linkLog(did, oid, 'deploy', 'ok', '证书已上传并绑定到 CDN 加速域名，部署完成');
      await query(`UPDATE ${table('cdn_domain')} SET https_enabled = 1 WHERE id = ?`, [did]);
    } else if (status < 0) {
      await linkLog(did, oid, 'deploy', 'fail', '部署失败：' + (error || '未知错误，可在自动部署任务中重试'));
    }
  }
}

/** 删除云端加速域名前的预检：存在无权处理的联动证书时提前失败，避免云端删完本地卡住。 */
export async function assertCertOrdersRemovable(cdnDomainId: number, user?: any): Promise<void> {
  const did = Number(cdnDomainId || 0);
  if (!did || !user) return;
  const candidates: any[] = await query(
    `SELECT id, status, link FROM ${table('cert_order')} WHERE link IS NOT NULL AND link LIKE ?`,
    ['%"cdnDomainId"%'],
  );
  const denied: number[] = [];
  for (const o of candidates.filter((r) => cdnLinkIds(r.link).includes(did))) {
    if (!(await canAccessCertOrder(Number(o.id), user))) denied.push(Number(o.id));
  }
  if (denied.length) {
    throw new Error(`存在无权处理的联动证书 #${denied.slice(0, 5).join('、#')}${denied.length > 5 ? ' 等' : ''}，请先由证书所有者解除联动`);
  }
}

// 删除与指定 CDN 加速域名联动的证书订单：先吊销全部已签发证书，全部成功后才删除
// （部署任务、订单、域名、联动日志）。任一吊销失败则抛出异常，不删除任何记录。
export async function removeCertOrdersLinkedToCdnDomain(
  cdnDomainId: number,
  user?: any,
): Promise<{ orders: number; deployTasks: number; unlinked: number }> {
  const did = Number(cdnDomainId || 0);
  if (!did) return { orders: 0, deployTasks: 0, unlinked: 0 };
  // link 现在可能保存多个 cdnDomainIds；生成列只覆盖主关联，不能只按 cdn_domain_id 查，
  // 否则第二域名解除联动时会漏掉订单。证书订单表规模有限，这里统一按 link 粗筛 + 解析。
  const candidates: any[] = await query(
    `SELECT id, status, link FROM ${table('cert_order')} WHERE link IS NOT NULL AND link LIKE ?`,
    ['%"cdnDomainId"%'],
  );
  const targets = candidates.filter((r) => cdnLinkIds(r.link).includes(did));

  // 不能静默跳过无权访问的订单：否则管理员删除共享 CDN 域名后，私有账户下的证书/部署任务
  // 会永久悬挂且没有任何提示。这里明确中止并给出订单号，要求先移交/清理。
  if (user) {
    const denied: number[] = [];
    for (const o of targets) {
      if (!(await canAccessCertOrder(Number(o.id), user))) denied.push(Number(o.id));
    }
    if (denied.length) {
      throw new Error(`存在无权处理的联动证书 #${denied.slice(0, 5).join('、#')}${denied.length > 5 ? ' 等' : ''}，请先由证书所有者解除联动`);
    }
  }

  // 阶段一：先吊销已签发（status=3）且不再被其他加速域名复用的证书，任一失败则整体中止。
  // 仍被其他域名复用的证书只解除本域名的联动，不能吊销，否则会打断其他域名的 HTTPS。
  for (const o of targets) {
    if (Number(o.status) !== 3) continue;
    if (cdnLinkIds(o.link).some((id) => id !== did)) continue;
    try {
      const svc = new CertOrderService(Number(o.id));
      await svc.withMutationLock(async () => {
        // 锁内复检：加锁前可能有其他域名刚复用这张证书，此时不能吊销
        const rows: any[] = await query(`SELECT link FROM ${table('cert_order')} WHERE id = ?`, [o.id]);
        if (!rows[0] || cdnLinkIds(rows[0].link).some((id) => id !== did)) return;
        // 已在外层 withMutationLock 持有本订单租约，改用 revokeLocked 避免嵌套 takeLock 失败
        await svc.revokeLocked();
      });
    } catch (e: any) {
      throw new Error(`联动证书 #${o.id} 吊销失败：${e?.message || e}，已中止删除`);
    }
  }

  // 阶段二：吊销全部成功后，取消处理中的订单并删除部署任务与订单记录。
  // 共享订单只解绑当前域名，保留证书、部署任务与其他域名的联动。
  let deployTasks = 0;
  let unlinked = 0;
  for (const o of targets) {
    const oid = Number(o.id);
    const service = new CertOrderService(oid);
    // 共享订单只做「解除本域名联动」，不走 withMutationLock：后者会先清理订单的挑战
    // 解析记录，可能打断其他域名正在进行的签发。这里用 link 原值做 CAS，避免覆盖并发合并。
    let unlinkHandled = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const rows: any[] = await query(`SELECT link FROM ${table('cert_order')} WHERE id = ?`, [oid]);
      if (!rows[0]) {
        unlinkHandled = true;
        break;
      }
      const oldLink = rows[0].link;
      const remaining = cdnLinkIds(oldLink).filter((id) => id !== did);
      if (!remaining.length) break;
      const nextLink = JSON.stringify({ cdnDomainId: remaining[0], cdnDomainIds: remaining });
      const res: any = await query(`UPDATE ${table('cert_order')} SET link = ? WHERE id = ? AND link = ?`, [nextLink, oid, oldLink]);
      if (Number(res?.affectedRows || 0) > 0) {
        unlinked++;
        unlinkHandled = true;
        break;
      }
    }
    if (unlinkHandled) continue;
    const latest: any = await queryOne(`SELECT link FROM ${table('cert_order')} WHERE id = ?`, [oid]);
    if (!latest) continue;
    if (cdnLinkIds(latest.link).some((id) => id !== did)) {
      throw new Error(`联动证书 #${oid} 仍在被其他加速域名使用，解绑冲突，请稍后重试`);
    }
    await service.withMutationLock(async () => {
      if (Number(o.status) !== 3) {
        try {
          await service.cancel();
        } catch {
          // ignore
        }
      }
      const taskRows: any[] = await query(`SELECT id FROM ${table('cert_deploy')} WHERE oid = ?`, [oid]);
      deployTasks += taskRows.length;
      await query(`DELETE FROM ${table('cert_deploy')} WHERE oid = ?`, [oid]);
      await query(`DELETE FROM ${table('cert_order')} WHERE id = ?`, [oid]);
      await query(`DELETE FROM ${table('cert_domain')} WHERE oid = ?`, [oid]);
      await query(`DELETE FROM ${table('cert_link_log')} WHERE oid = ?`, [oid]);
    });
  }
  return { orders: targets.length - unlinked, deployTasks, unlinked };
}
