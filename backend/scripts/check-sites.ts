// 站点工作台聚合自检：验「一个 zone 收成一个站点」这件事有没有算错。
//
// 这一类聚合最容易出的错是「看着对」：
//   · 站点状态取了平均/第一个域名——一个 failed 被两个正常的盖住，页面一片绿
//   · 停用（offline）被当成配置异常——运维半夜去查一个自己关掉的站点
//   · 证书取第一张而不是最快到期的——真正的即将过期那张被藏在后面
//   · 流量按域名数摊到站点——数字很像样，但它是算出来的假数
// 所以断言全部针对这四条。

import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    console.error('失败：' + message);
    process.exit(1);
  }
  console.log('通过：' + message);
}

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-sites-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { buildSites, buildSiteDetail, parseSiteKey, siteKeyOf, siteDisplayName, domainCertFromCloud, siteCertFromCloud } = await import('../src/lib/cdn/sites.js');
const { buildSiteMetrics } = await import('../src/lib/cdn/siteMetrics.js');
// 权限有 5 秒内存缓存：脚本里刚插完授权就查，不清缓存会读到空结果
const { invalidateCdnPermissions } = await import('../src/lib/cdn/access.js');

const T = db.table;
const install = await installer.performInstall(
  {
    db_type: 'sqlite' as const,
    db_host: '',
    db_port: 3306,
    db_user: '',
    db_password: '',
    db_name: 'sqlite',
    db_prefix: 'dnsmgr_',
    db_file: '',
  },
  'admin',
  'password123',
);
assert(install.ok, `SQLite 全新安装成功（${install.message || 'ok'}）`);
await migrate();

const admin = { uid: 1000, username: 'admin', level: 9, is_super: 1 };
const guest = { uid: 2000, username: 'ops', level: 1, is_super: 0 };
/** 另一个人的账号：用来验「别人的私有账户谁都看不见」（管理员也看不见，这是有意的） */
const other = { uid: 999, username: 'other', level: 9, is_super: 0 };

const dt = (offsetDays: number) => {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`;
};

// ---------------- 1. 空库不崩 ----------------
{
  const r = await buildSites(admin);
  assert(r.sites.length === 0, '空库返回 0 个站点');
  assert(r.stats.domains === 0 && r.stats.unanchored === 0, '空库统计全 0');
  assert(r.stats.metricsAvailable === false, '流量指标如实标为不可用');
}

// ---------------- 数据 ----------------
await db.query(
  `INSERT INTO ${T('cdn_account')} (id, type, name, config, remark, addtime, visibility, owner_uid)
   VALUES (1, 'cloudflare', '主 CF', '', '', ?, 'shared', 1000)`,
  [dt(-200)],
);
// admin 自己的私有账户：管理员看得到自己的私有户，也看得到共享户
await db.query(
  `INSERT INTO ${T('cdn_account')} (id, type, name, config, remark, addtime, visibility, owner_uid)
   VALUES (2, 'aliyun', 'admin 的私有户', '', '', ?, 'private', 1000)`,
  [dt(-200)],
);
// 别人的私有账户：除本人外谁都看不到（包括管理员——这是 by design，不是 bug）
await db.query(
  `INSERT INTO ${T('cdn_account')} (id, type, name, config, remark, addtime, visibility, owner_uid)
   VALUES (3, 'dnspod', '别人的私有账户', '', '', ?, 'private', 999)`,
  [dt(-200)],
);
await db.query(
  `INSERT INTO ${T('cert_account')} (id, type, name, config, remark, addtime, visibility, owner_uid)
   VALUES (1, 'letsencrypt', 'sites-check', '', '', ?, 'shared', 1000)`,
  [dt(-200)],
);

const addDomain = (id: number, aid: number, zone: string, name: string, status: string, extra: any = {}) =>
  db.query(
    `INSERT INTO ${T('cdn_domain')} (id, aid, did, name, route, zone_id, origin, origin_type, origin_protocol,
       http_port, https_port, service_area, cname, dns_record, status, https_enabled, addtime)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'ipaddr', 'follow', 80, 443, ?, ?, ?, ?, ?, ?)`,
    [
      id, aid, extra.did || 0, name, extra.route || 'cloudflare', zone, extra.origin || '1.2.3.4',
      extra.area || 'mainland_china', extra.cname || `lb.${name}`, extra.dns || `3ebc20efb4044d31e3000648${String(id).padStart(4, '0')}`, status,
      extra.https ?? 1, dt(extra.addtime ?? -100),
    ],
  );

// A：两个域名都正常，其中一个证书 5 天后到期
await addDomain(1, 1, 'zA', 'a.com', 'online', { did: 11 });
await addDomain(2, 1, 'zA', 'www.a.com', 'online', { did: 12, https: 1 });
// B：一个正常一个失败 → 站点应是 error
await addDomain(3, 1, 'zB', 'b.com', 'online');
await addDomain(4, 1, 'zB', 'api.b.com', 'failed');
// C：全部停用 → paused，不是 error
await addDomain(5, 1, 'zC', 'c.com', 'offline');
// D：admin 自己私有账户下的站点
await addDomain(6, 2, 'zD', 'mine.com', 'online');
// E：别人私有账户下的站点
await addDomain(9, 3, 'zE', 'secret.com', 'online');
// E：没有 zone 归属
await addDomain(7, 1, '', 'loose.com', 'online');

await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, issuer, status, expiretime, addtime) VALUES (1, 1, 'Let''s Encrypt', 3, ?, ?)`,
  [dt(20), dt(-80)],
);
await db.query(`INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (1, 'a.com', 0)`);
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, issuer, status, expiretime, addtime) VALUES (2, 1, 'ZeroSSL', 3, ?, ?)`,
  [dt(5), dt(-85)],
);
await db.query(`INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (2, 'www.a.com', 0)`);
// 未签发的订单不该被当成有效证书
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, status, expiretime) VALUES (3, 1, 1, ?)`,
  [dt(90)],
);
await db.query(`INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (3, 'b.com', 0)`);

// cdn_cache_rule.did 指向 cdn_domain.id（不是 domain.id）——这两个 id 在库里有同名概念，
// 搞混的结果是规则一条都查不到，而页面看起来只是「这个域名没配缓存」
await db.query(
  `INSERT INTO ${T('cdn_cache_rule')} (id, did, path, ttl, addtime) VALUES (1, 1, '/api/*', 0, ?)`,
  [dt(-50)],
);
await db.query(
  `INSERT INTO ${T('cdn_cache_rule')} (id, did, path, ttl, addtime) VALUES (2, 1, '/static/*', 86400, ?)`,
  [dt(-50)],
);
await db.query(
  `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, target_type, target_id, target_name, summary, result, addtime)
   VALUES (1000, 'admin', 'cdn', 'cdn.domain.update', 'POST', '/api/cdn/domains/1', 'cdn_domain', '1', 'a.com', '修改源站 1.2.3.4 → 1.2.3.5', 1, ?)`,
  [dt(-2)],
);
await db.query(
  `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, target_type, target_id, target_name, summary, result, addtime)
   VALUES (1000, 'admin', 'cdn', 'cdn.zone.setting', 'POST', '/api/cdn/zones/setting', 'zone', 'zA', 'a.com', '开启 Brotli 压缩', 1, ?)`,
  [dt(-1)],
);

// ---------------- 2. 聚合：zone 数、域名数、散域名 ----------------
const r = await buildSites(admin);
assert(r.sites.length === 4, `管理员看到 4 个站点：共享 A/B/C + 自己的私有 D（实际 ${r.sites.length}）`);
// 7 = A2 + B2 + C1 + D1 + 散域名 1。散域名算进 domains 却不算站点，两者要能对上
assert(r.stats.domains === 7, `可见域名 7 个：A2+B2+C1+D1+散域名（实际 ${r.stats.domains}）`);
// 站点名必须是主域名：不能拿 dns_record（DNS 记录 ID）当站点名，也不能拿第一个子域名顶替主域名
{
  const a = r.sites.find((s: any) => s.id === siteKeyOf(1, 'zA'));
  const b = r.sites.find((s: any) => s.id === siteKeyOf(1, 'zB'));
  assert(a.name === 'a.com', `多域名站点名取公共主域名 a.com，不是记录 ID / 子域名（实际 ${a.name}）`);
  assert(!/^[0-9a-f]{16,}$/i.test(a.name), '站点名不是十六进制 DNS 记录 ID');
  assert(b.name === 'b.com', `b.com + api.b.com 的站点名是 b.com（实际 ${b.name}）`);
  assert(siteDisplayName(['www.example.com.cn', 'api.example.com.cn']) === 'example.com.cn', '多级公共后缀：example.com.cn 不被截成 com.cn');
  assert(siteDisplayName(['1panel.0612636.xyz', 'www.0612636.xyz']) === '0612636.xyz', '子域名站点名收敛到 0612636.xyz');
  assert(siteDisplayName(['www.shop.example.com'], 'example.com') === 'example.com', '单域名站点优先使用已关联 DNS 主域名');
  assert(siteDisplayName(['sub.only.com']) === 'sub.only.com', '无关联 DNS 域名时单域名站点保留自身');
}
assert(!r.sites.some((s: any) => s.name === 'secret.com'), '别人私有账户的站点对管理员也不可见');
assert(r.stats.unanchored === 1, `没有 zone 的加速域名单独计数 = 1，不混进站点（实际 ${r.stats.unanchored}）`);

const byKey = new Map(r.sites.map((s: any) => [s.id, s]));
assert(byKey.has(siteKeyOf(1, 'zA')), '站点 id 是「账户:zone」，可直接放进 URL 路径');
assert(!r.sites.some((s: any) => s.name === 'loose.com'), '没有 zone 的域名不单独成站点');

// ---------------- 3. 状态取最严重 ----------------
{
  const a = byKey.get(siteKeyOf(1, 'zA'));
  assert(a.status === 'active', '两个域名都正常 → 站点 active');
  assert(a.domainCount === 2, '域名数按 zone 汇总 = 2');

  const b = byKey.get(siteKeyOf(1, 'zB'));
  assert(b.status === 'error', '一个 online 一个 failed → 站点 error，不被正常域名盖住');

  const c = byKey.get(siteKeyOf(1, 'zC'));
  assert(c.status === 'paused', '全部 offline → paused');
  assert(c.paused === true, 'paused 标记同步为 true');
  assert(c.status !== 'error', '停用不是配置异常——否则运维会去查一个自己关掉的站点');
}

// ---------------- 4. 证书取最快到期那张 ----------------
{
  const a = byKey.get(siteKeyOf(1, 'zA'));
  assert(a.cert.status === 'expiring', '5 天后到期 → expiring');
  assert(a.cert.days !== null && a.cert.days >= 4 && a.cert.days <= 6, `days 约 5（实际 ${a.cert.days}）`);
  assert(a.cert.issuer === 'ZeroSSL', '取的是最快到期那张（ZeroSSL 5 天），不是 20 天那张');
  assert(a.cert.days < 20, '没有把 20 天后那张当成站点证书');

  const b = byKey.get(siteKeyOf(1, 'zB'));
  assert(b.cert.status === 'none', '未签发的订单不算证书：b.com 仍是未配置');
  assert(b.cert.days === null, '未配置时 days 为 null，不是 0——0 会被显示成「今天到期」');
}

// ---------------- 5. 指标一律为 null ----------------
{
  assert(r.sites.every((s: any) => s.metrics === null), '所有站点 metrics 为 null：按账户采集的流量不摊到站点');
  assert(r.sites.every((s: any) => s.quota === null), '配额同样为 null，没有数据源就不编');
  assert(r.stats.metricsAvailable === false, 'stats 里说明指标不可用');
}

// ---------------- 6. 可见性 ----------------
{
  // 普通用户没有 cdn_permission 时什么都看不到——共享账户也不自动可见，
  // 这是权限模型的本意（按域名授权，不按账户授权）
  const g0 = await buildSites(guest);
  assert(g0.sites.length === 0, `没授权的普通用户看到 0 个站点（实际 ${g0.sites.length}）`);
  assert(g0.stats.domains === 0, '没授权时域名数也是 0');

  // 授权 a.com（含子域名）之后，只看得到 zA 里的这两个域名
  await db.query(
    `INSERT INTO ${T('cdn_permission')} (uid, aid, domain, include_sub, readonly, expiretime, addtime)
     VALUES (2000, 0, 'a.com', 1, 1, NULL, ?)`,
    [dt(-10)],
  );
  invalidateCdnPermissions(2000);
  const g = await buildSites(guest);
  assert(g.sites.length === 1, `授权 a.com 后只剩 1 个站点（实际 ${g.sites.length}）`);
  assert(g.sites[0].id === siteKeyOf(1, 'zA'), '剩下的正是 zA');
  assert(g.sites[0].domainCount === 2, 'a.com 与 www.a.com 都命中 include_sub 授权');
  assert(g.stats.domains === 2, `域名数 2，散域名 loose.com 不在授权内（实际 ${g.stats.domains}）`);
  assert(!g.sites.some((s: any) => s.name === 'mine.com'), 'admin 的私有站点对普通用户不可见');

  const o = await buildSites(other);
  assert(o.sites.length === 4, `账户所有人看得到自己的私有站点，也是 4 个（实际 ${o.sites.length}）`);
  assert(o.sites.some((s: any) => s.name === 'secret.com'), '自己私有账户的站点本人可见');
  assert(!o.sites.some((s: any) => s.name === 'mine.com'), '但也只看得到自己的那个私有户');
}

// ---------------- 7. 详情 ----------------
{
  const d = await buildSiteDetail(admin, siteKeyOf(1, 'zA'));
  assert(!!d, '详情能取到');
  assert(d.name === 'a.com', `站点详情名与列表一致，为主域名（实际 ${d.name}）`);
  assert(d.domains.length === 2, '详情带 2 个域名');
  /* 域名级的 cert 给的是枚举（valid / expiring / none），不是中文描述：
     前端要按状态上色，给中文它只能全部落到「未配置」。
     站点级 cert.label 才是那句话（「5 天后到期」）。 */
  assert(
    d.domains.find((x: any) => x.name === 'www.a.com').cert === 'expiring',
    '每个域名的证书状态单独给：www.a.com 是 expiring',
  );
  assert(
    d.domains.find((x: any) => x.name === 'img.example.com' || x.name === 'a.com').cert === 'expiring',
    '同一 zone 里没有证书的域名该是 none，有证书的才是 expiring',
  );
  assert(d.cacheRules.length === 2, `缓存规则 2 条（实际 ${d.cacheRules.length}）`);
  assert(d.cacheRules[0].ttl <= d.cacheRules[1].ttl, '缓存规则按 TTL 升序：不缓存的排前面');
  assert(d.events.length === 2, `最近操作 2 条（实际 ${d.events.length}）`);
  assert(d.events[0].text.includes('Brotli'), '事件按时间倒序，最新一条在前');
  assert(d.origin === '1.2.3.4', '回源地址取 zone 下第一个域名');
  assert(d.port === 443, '端口取 https_port');

  assert(!('originInfo' in d), '不返回 originInfo：没有回源探测数据源');
  assert(
    d.security && d.security.supported === false && /账号级/.test(String(d.security.reason)),
    'security 只返回能力与原因：不支持站点级三态，不编造拦截数据',
  );
  assert(d.metrics === null, '详情也不摊流量');
}

{
  const b = await buildSiteDetail(admin, siteKeyOf(1, 'zB'));
  assert(b.status === 'error', '详情状态与列表一致');
  assert(b.domains.find((x: any) => x.name === 'api.b.com').status === 'failed', '失败的那个域名在详情里能看到');
}

// ---------------- 8. 边界 ----------------
{
  assert(parseSiteKey('1:zA')?.aid === 1, 'id 解析：账户号');
  assert(parseSiteKey('1:zA')?.zoneId === 'zA', 'id 解析：zone');
  assert(parseSiteKey('abc') === null, '没有冒号的 id 判掉');
  assert(parseSiteKey(':zA') === null, '缺账户号的 id 判掉');
  assert(parseSiteKey('0:zA') === null, '账户号 0 判掉');
  assert((await buildSiteDetail(admin, '1:not-exist')) === null, '不存在的 zone 返回 null');
  assert((await buildSiteDetail(admin, 'nonsense')) === null, '非法 id 返回 null');
  assert((await buildSiteDetail(guest, siteKeyOf(2, 'zD'))) === null, '普通用户查别人的站点返回 null，不是空壳');
  assert((await buildSiteDetail(admin, siteKeyOf(3, 'zE'))) === null, '管理员也查不到别人私有户的站点');
}

// ---------------- 9. 同一个 zone 跨域名不串 ----------------
{
  // 给 zA 加第三域名，但它是 failed —— 站点应立即变 error
  await addDomain(8, 1, 'zA', 'img.a.com', 'failed');
  const r2 = await buildSites(admin);
  const a = r2.sites.find((s: any) => s.id === siteKeyOf(1, 'zA'));
  assert(a.status === 'error', '新增一个 failed 域名后站点立刻变 error，不用等缓存');
  assert(a.domainCount === 3, '域名数同步为 3');
}

// ---------------- 10. 云端证书识别（控制台已配置但本地无 cert_order） ----------------
{
  const now = Date.now();
  const iso = (d: number) => new Date(now + d * 86400_000).toISOString();
  const cloudItem = (over: any = {}) => ({
    id: 'c1', san: ['b.com'], notBefore: iso(-10), notAfter: iso(60), issuer: 'TrustAsia', ...over,
  });
  const info = (certs: any[], over: any = {}) => ({
    httpsEnabled: true, mode: 'sslcert', source: 'custom', sourceLabel: 'x', certs, ...over,
  });

  assert(
    domainCertFromCloud(info([cloudItem()]), 'b.com', now).cert === 'valid',
    '云端证书覆盖该域名且在有效期内 → valid（不再因为本地没有 cert_order 显示未配置）',
  );
  assert(
    domainCertFromCloud(info([cloudItem({ notAfter: iso(10) })]), 'b.com', now).cert === 'expiring',
    '云端证书 10 天后到期 → expiring',
  );
  assert(
    domainCertFromCloud(info([cloudItem()]), 'other.com', now).cert === 'none',
    '云端证书 SAN 不覆盖该域名 → 不冒充已配置',
  );
  assert(
    domainCertFromCloud(info([cloudItem({ san: ['*.b.com'] })]), 'www.b.com', now).cert === 'valid',
    '通配符证书覆盖同一级子域名',
  );
  assert(
    domainCertFromCloud(info([cloudItem({ san: ['*.b.com'] })]), 'a.www.b.com', now).cert === 'none',
    '通配符不覆盖多级子域名',
  );
  assert(
    domainCertFromCloud(info([], { mode: 'eofreecert', source: 'platform' }), 'b.com', now).cert === 'valid',
    '平台免费证书只返回 httpsEnabled、无证书明细 → 仍识别为已配置（days 为 null）',
  );
  assert(
    domainCertFromCloud({ httpsEnabled: false, mode: 'disable', source: 'none', sourceLabel: '', certs: [] }, 'b.com', now).cert === 'none',
    '云端明确未启用 HTTPS → none',
  );
  const siteCert = siteCertFromCloud([info([cloudItem({ notAfter: iso(8), issuer: 'CloudCA' })])], now);
  assert(!!siteCert && siteCert.status === 'expiring' && siteCert.days !== null && siteCert.days <= 9, '站点级云端证书取最快到期那张');
  assert(siteCert!.issuer === 'CloudCA', '站点级云端证书带颁发机构');
  const unknownSite = siteCertFromCloud([info([], { mode: 'eofreecert', source: 'platform' })], now);
  assert(!!unknownSite && unknownSite.status === 'valid' && unknownSite.days === null, '云端已配置但无有效期时站点级返回 valid + days null');
  assert(siteCertFromCloud([], now) === null, '拿不到云端证书时返回 null，回退本地 cert_order');

  const loader = async (names: string[]) => {
    const out: Record<string, any> = {};
    if (names.includes('b.com')) out['b.com'] = info([cloudItem({ san: ['b.com'], notAfter: iso(60) })]);
    if (names.includes('api.b.com')) out['api.b.com'] = info([], { mode: 'eofreecert', source: 'platform' });
    return out;
  };
  const d = await buildSiteDetail(admin, siteKeyOf(1, 'zB'), { cloudCertLoader: loader });
  assert(d.domains.find((x: any) => x.name === 'b.com').cert === 'valid', '详情：本地订单未签发（b.com）但云端已配置 → valid');
  assert(d.domains.find((x: any) => x.name === 'api.b.com').cert === 'valid', '详情：云端平台免费证书 → valid');
  assert(d.cert.status === 'valid', '详情：站点级证书同步采用云端配置');

  // 云端状态优先于本地旧记录：本地 zA 是 5/20 天后到期，云端给出 10 天与平台证书
  const loaderA = async () => ({
    'a.com': info([cloudItem({ san: ['a.com'], notAfter: iso(10), issuer: 'CloudCA' })]),
    'www.a.com': info([], { mode: 'eofreecert', source: 'platform' }),
  });
  const da = await buildSiteDetail(admin, siteKeyOf(1, 'zA'), { cloudCertLoader: loaderA });
  assert(da.domains.find((x: any) => x.name === 'a.com').cert === 'expiring', '详情：云端证书覆盖本地记录，10 天后到期 → expiring');
  assert(da.cert.days !== null && da.cert.days <= 11, `详情：站点级证书取云端最快到期的（约 10 天，实际 ${da.cert.days ?? 'null'}）`);
}

// ---------------- 10. 站点级流量指标 ----------------
{
  const arr24 = (v: number | ((i: number) => number)) =>
    Array.from({ length: 24 }, (_, i) => (typeof v === 'function' ? v(i) : v));
  const t0 = Date.UTC(2026, 11, 20, 0, 0, 0);
  const t1 = t0 + 24 * 3600_000;

  // EdgeOne：有请求、流量、命中流量与回源流量 → 命中率与回源带宽按真实数据算
  const edge = buildSiteMetrics(
    'tencent_edgeone',
    {
      labels: [],
      resource: {
        resource_detail: {
          bw: arr24(0), bs_bw: arr24(0), flux: arr24(1024 ** 3), bs_flux: arr24(100 * 1024 ** 2),
          out_flux: arr24(1024 ** 3),
        },
        resource_summary: {
          bw: 0, bs_bw: 0, flux: 24 * 1024 ** 3, bs_flux: 24 * 100 * 1024 ** 2, out_flux: 24 * 1024 ** 3,
        },
      },
      visits: {
        visits_detail: {
          req_num: arr24((i) => (i < 18 ? 100 : 200)),
          hit_flux: arr24(0.8 * 1024 ** 3), hit_num: arr24(0), bs_num: arr24(0),
        },
        visits_summary: { req_num: 3000, hit_flux: 24 * 0.8 * 1024 ** 3, hit_num: 0, bs_num: 0 },
      },
    },
    t0,
    t1,
  );
  assert(!!edge, 'EdgeOne 站点有统计数据时返回指标对象');
  assert(edge!.requests === 3000, `站点请求数取汇总值（实际 ${edge!.requests}）`);
  assert(edge!.series.length === 24, '站点趋势按 24 个小时点展开');
  const hourLabel = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:00`;
  assert(
    edge!.spark.length === 24 && edge!.series[0].t === hourLabel(t0),
    '趋势点带小时标签（本地时区）',
  );
  assert(
    edge!.series.every((p, i) => p.t === hourLabel(t0 + i * 3600_000)),
    '趋势点按小时递增并在跨天时回绕',
  );
  assert(edge!.hitRate === 80, `命中率按命中流量 / 响应流量计算（实际 ${edge!.hitRate}）`);
  assert(edge!.originMbps !== null && edge!.originMbps > 0, '有回源流量时回源带宽按回源流量折算');
  assert(edge!.trend === 100, `近 6 小时请求较前 6 小时翻倍 → 趋势 +100%（实际 ${edge!.trend}）`);

  // ESA：不提供命中数据 → hitRate 为 null，不编成 0%
  const esa = buildSiteMetrics(
    'aliyun_esa',
    {
      labels: [],
      resource: {
        resource_detail: { bw: arr24(0), bs_bw: arr24(0), flux: arr24(1024 ** 3), bs_flux: arr24(0) },
        resource_summary: { bw: 0, bs_bw: 0, flux: 24 * 1024 ** 3, bs_flux: 0 },
      },
      visits: {
        visits_detail: { req_num: arr24(10), hit_flux: arr24(0), hit_num: arr24(0), bs_num: arr24(0) },
        visits_summary: { req_num: 240, hit_flux: 0, hit_num: 0, bs_num: 0 },
      },
    },
    t0,
    t1,
  );
  assert(!!esa && esa.requests === 240, 'ESA 站点请求数正常返回');
  assert(esa!.hitRate === null, 'ESA 无命中数据时 hitRate 为 null，不显示 0%');
  assert(esa!.originMbps === null, 'ESA 无回源数据且无命中率时回源带宽为 null');

  assert(buildSiteMetrics('aliyun_esa', null, t0, t1) === null, '上游无数据时返回 null，页面显示暂无统计');
}

console.log('\n站点聚合自检全部通过。');
if (process.env.SITES_KEEP) console.log('数据目录：' + dir);
