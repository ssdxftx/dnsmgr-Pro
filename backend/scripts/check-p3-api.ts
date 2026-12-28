// P3 自检：站点策略 / 变更审批 / 单点登录（OIDC + PKCE）/ 目录同步（SCIM 2.0）。
// 全部走真实 SQLite 与真实路由；SSO 与目录同步在本地起假 IdP / 假 SCIM 服务，
// 站点策略用可替换的假厂商下发器验证请求参数与部分失败。

function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    console.error('失败：' + message);
    process.exit(1);
  }
  console.log('通过：' + message);
}

import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash, generateKeyPairSync, randomUUID, sign as cryptoSign } from 'node:crypto';

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-p3-api-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');
process.env.DNSMGR_ALLOW_PRIVATE_FETCH = '1';
process.env.DNSMGR_PUBLIC_URL = 'http://127.0.0.1:18082';
process.env.DNSMGR_RATE_LIMIT = '0';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const bcrypt = (await import('bcryptjs')).default;
const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const { registerAuditHooks } = await import('../src/lib/audit/hooks.js');
const { encryptConfig, encryptText } = await import('../src/lib/secret.js');
const { setSiteRuleApplier, cachePathOf } = await import('../src/lib/siteRules/apply.js');
const siteRuleRoutes = (await import('../src/routes/siteRules.js')).default;
const approvalRoutes = (await import('../src/routes/approvals.js')).default;
const ssoRoutes = (await import('../src/routes/sso.js')).default;
const directoryRoutes = (await import('../src/routes/directory.js')).default;
const authRoutes = (await import('../src/routes/auth.js')).default;
const domainRoutes = (await import('../src/routes/domain.js')).default;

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

const admin = await db.queryOne<any>(`SELECT * FROM ${T('user')} WHERE username = 'admin' LIMIT 1`);
const adminId = Number(admin.id);
assert(Number(admin.is_super) === 1, '安装创建的超管账号存在');

const pwdHash = bcrypt.hashSync('password123', 6);
async function addUser(username: string, level = 1, isSuper = 0, status = 1): Promise<number> {
  const res: any = await db.query(
    `INSERT INTO ${T('user')} (username, password, is_api, apikey, level, regtime, status, is_super, token_version)
     VALUES (?, ?, 0, '', ?, NOW(), ?, ?, 0)`,
    [username, pwdHash, level, status, isSuper],
  );
  return Number(res?.insertId || 0);
}
const approver1Id = await addUser('approver1', 2, 0);
const approver2Id = await addUser('approver2', 2, 0);
const normalId = await addUser('normaluser', 1, 0);
const daveId = await addUser('dave', 1, 0);
const carolId = await addUser('carol', 1, 0);
const ssoBoundId = await addUser('sso_bound', 1, 0);

const app = Fastify();
registerAuditHooks(app);
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x') });
app.decorate('authenticate', async (req: any, reply: any) => {
  const h = String(req.headers?.authorization || '');
  const raw = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (raw) {
    try {
      req.user = (app as any).jwt.verify(raw);
    } catch {
      req.user = null;
    }
  }
  if (!req.user) {
    return reply.code(401).send({ code: -1, msg: '未登录或登录已过期' });
  }
  const uid = Number(req.user.uid || 0);
  const u: any = uid ? await db.queryOne(`SELECT * FROM ${T('user')} WHERE id = ?`, [uid]) : null;
  if (!u || Number(u.status) === 0) return reply.code(401).send({ code: -1, msg: '未登录或登录已过期' });
  if (Number(req.user.token_version || 0) !== Number(u.token_version || 0)) {
    return reply.code(401).send({ code: -1, msg: '登录状态已失效，请重新登录' });
  }
  req.user.level = Number(u.level);
  req.user.username = u.username;
  req.user.is_super = Number(u.is_super || 0);
});
await app.register(siteRuleRoutes);
await app.register(approvalRoutes);
await app.register(ssoRoutes);
await app.register(directoryRoutes);
await app.register(authRoutes);
await app.register(domainRoutes);
await app.ready();

function signToken(u: { id: number; username: string; level: number; is_super?: number; token_version?: number }) {
  return (app as any).jwt.sign({
    uid: Number(u.id),
    username: u.username,
    level: Number(u.level),
    is_super: Number(u.is_super || 0),
    totp_open: 0,
    token_version: Number(u.token_version || 0),
    type: 'session',
    jti: randomUUID(),
  });
}
const adminToken = signToken({ ...admin, is_super: 1 });
const approver1Token = signToken({ id: approver1Id, username: 'approver1', level: 2 });
const approver2Token = signToken({ id: approver2Id, username: 'approver2', level: 2 });
const normalToken = signToken({ id: normalId, username: 'normaluser', level: 1 });

const inject = async (token: string | null, method: string, url: string, payload?: any) => {
  const res = await app.inject({
    method: method as any,
    url,
    headers: token ? { authorization: `Bearer ${token}`, 'content-type': 'application/json' } : { 'content-type': 'application/json' },
    payload: payload === undefined ? undefined : JSON.stringify(payload),
  });
  let json: any = {};
  try {
    json = res.json();
  } catch {
    json = {};
  }
  return { status: res.statusCode, json, headers: res.headers };
};
const get = (token: string | null, url: string) => inject(token, 'GET', url);
const post = (token: string | null, url: string, body: any = {}) => inject(token, 'POST', url, body);

const fmt = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/* ================= 本地假 SCIM 服务 ================= */
let scimToken = 'scim-token';
let scimUsers: any[] = [
  { id: 'u-bob', userName: 'bob', displayName: 'Bob', emails: [{ value: 'bob@corp.test' }], active: true, groups: [{ display: 'dnsmgr-ops' }] },
  { id: 'u-carol', userName: 'carol', displayName: 'Carol', emails: [{ value: 'carol@corp.test' }], active: true, groups: [{ display: 'dnsmgr-admins' }] },
  { id: 'u-dave', userName: 'dave', displayName: 'Dave', emails: [{ value: 'dave@corp.test' }], active: false, groups: [] },
  { id: 'u-admin', userName: 'admin', displayName: 'Admin', emails: [{ value: 'admin@corp.test' }], active: false, groups: [] },
  { id: 'u-bound', userName: 'sso_bound', displayName: 'Bound', emails: [{ value: 'bound@corp.test' }], active: false, groups: [] },
  { id: 'u-unmapped', userName: 'unmapped_guy', displayName: 'Unmapped', emails: [{ value: 'u@corp.test' }], active: true, groups: [] },
];
const scimGroups = [
  { displayName: 'dnsmgr-admins', members: [{ value: 'u-carol' }] },
  { displayName: 'dnsmgr-ops', members: [{ value: 'u-bob' }] },
];
const scimServer = http.createServer((req, res) => {
  const url = String(req.url || '');
  const auth = String(req.headers.authorization || '');
  const send = (code: number, body: any) => {
    res.writeHead(code, { 'Content-Type': 'application/scim+json' });
    res.end(JSON.stringify(body));
  };
  if (auth !== `Bearer ${scimToken}`) return send(401, { detail: 'invalid token' });
  if (url.startsWith('/scim/v2/Users')) return send(200, { totalResults: scimUsers.length, startIndex: 1, Resources: scimUsers });
  if (url.startsWith('/scim/v2/Groups')) return send(200, { totalResults: scimGroups.length, startIndex: 1, Resources: scimGroups });
  return send(404, { detail: 'not found' });
});
await new Promise<void>((resolve) => scimServer.listen(0, '127.0.0.1', () => resolve()));
const scimPort = (scimServer.address() as any).port;
const scimBase = `http://127.0.0.1:${scimPort}`;

/* ================= 本地假 OIDC IdP ================= */
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pubJwk: any = publicKey.export({ format: 'jwk' });
pubJwk.kid = 'k1';
pubJwk.use = 'sig';
pubJwk.alg = 'RS256';
let idpBase = '';
let idpChallenge = '';
let idpClaims: any = {};
let idpFailNext = false;
const signIdToken = (claims: any) => {
  const header = { alg: 'RS256', kid: 'k1', typ: 'JWT' };
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const input = `${h}.${p}`;
  const sig = cryptoSign('sha256', Buffer.from(input), privateKey).toString('base64url');
  return `${input}.${sig}`;
};
const idpServer = http.createServer((req, res) => {
  const url = String(req.url || '');
  const send = (code: number, body: any) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (url.startsWith('/.well-known/openid-configuration')) {
    return send(200, {
      issuer: idpBase,
      authorization_endpoint: `${idpBase}/authorize`,
      token_endpoint: `${idpBase}/token`,
      jwks_uri: `${idpBase}/jwks`,
      id_token_signing_alg_values_supported: ['RS256'],
    });
  }
  if (url.startsWith('/jwks')) return send(200, { keys: [pubJwk] });
  if (url.startsWith('/token')) {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const params = new URLSearchParams(body);
      if (idpFailNext) {
        idpFailNext = false;
        return send(400, { error: 'invalid_client', error_description: 'client secret 不对' });
      }
      const verifier = String(params.get('code_verifier') || '');
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      if (!idpChallenge || challenge !== idpChallenge) {
        return send(400, { error: 'invalid_grant', error_description: 'PKCE code_verifier 校验失败' });
      }
      if (params.get('grant_type') !== 'authorization_code') return send(400, { error: 'unsupported_grant_type' });
      return send(200, { access_token: 'at-' + randomUUID(), token_type: 'Bearer', id_token: signIdToken(idpClaims) });
    });
    return;
  }
  return send(404, { error: 'not_found' });
});
await new Promise<void>((resolve) => idpServer.listen(0, '127.0.0.1', () => resolve()));
const idpPort = (idpServer.address() as any).port;
idpBase = `http://127.0.0.1:${idpPort}`;

/* ================= 1. 站点策略 ================= */
console.log('\n— 站点策略 —');
const acctRes: any = await db.query(
  `INSERT INTO ${T('cdn_account')} (type, name, config, remark, visibility, owner_uid, addtime) VALUES ('tencent_cdn', 'P3 测试 CDN', ?, '', 'shared', 0, ?)`,
  [encryptConfig({ SecretId: 'sid', SecretKey: 'skey' }), fmt(new Date())],
);
const cdnAid = Number(acctRes?.insertId || 0);
assert(cdnAid > 0, '夹具：CDN 账户创建成功');
for (const [name, zone, route] of [
  ['site93.example.com', 'zone-93', 'tencent_cdn'],
  ['www.site93.example.com', 'zone-93', 'tencent_cdn'],
  ['unknown93.example.com', 'zone-unknown', 'unknown_x'],
]) {
  await db.query(
    `INSERT INTO ${T('cdn_domain')} (aid, did, name, route, zone_id, origin, origin_type, origin_protocol, http_port, https_port, service_area, status, https_enabled, force_redirect, addtime)
     VALUES (?, 0, ?, ?, ?, '1.1.1.1', 'ipaddr', 'follow', 80, 443, 'mainland_china', 'online', 0, 0, ?)`,
    [cdnAid, name, route, zone, fmt(new Date())],
  );
}
const appliedCalls: any[] = [];
let failSiteId = '';
setSiteRuleApplier(async ({ mode, policy, site }) => {
  appliedCalls.push({ mode, policyId: policy.id, action: policy.action.type, siteId: site.id, domains: site.domains.map((d) => d.name) });
  if (failSiteId && site.id === failSiteId) return { ok: false, error: '模拟厂商拒绝：请求参数不合法', request: { op: policy.action.type } };
  return { ok: true, error: '', request: { op: policy.action.type, mode, domains: site.domains.map((d) => d.name) } };
});

let r = await get(adminToken, '/api/site-rules/overview');
let ov = r.json.data;
assert(r.json.code === 0 && ov.policies.length === 0 && ov.sites.length === 2, '站点策略概览：2 个站点、初始无策略');
assert(ov.canManage === true, '管理员可管理站点策略');
const tencentSite = ov.sites.find((s: any) => s.route === 'tencent_cdn')!;
const unknownSite = ov.sites.find((s: any) => s.route === 'unknown_x')!;
assert(!!tencentSite && !!unknownSite && tencentSite.id.endsWith(':zone-93'), '站点来自 cdn_domain 聚合且保留路由');

r = await get(normalToken, '/api/site-rules/overview');
assert(r.json.code === 0 && r.json.data.canManage === false, '普通用户只读概览');
r = await post(normalToken, '/api/site-rules/save', { name: '越权', action: { type: 'forceHttps' } });
assert(r.json.code === -1 && /管理员/.test(r.json.msg), '普通用户不能保存策略');

const saveBad = async (body: any) => (await post(adminToken, '/api/site-rules/save', body)).json;
let bad = await saveBad({ name: '拦截', action: { type: 'block' }, scope: 'all' });
assert(bad.code === -1 && /首期只支持/.test(bad.msg), '首期拒绝强制 HTTPS / 缓存时长之外的动作');
bad = await saveBad({ name: '带条件HTTPS', action: { type: 'forceHttps' }, conditions: [{ field: 'path', op: 'prefix', value: '/a' }], scope: 'all' });
assert(bad.code === -1 && /站点级开关/.test(bad.msg), '强制 HTTPS 带条件被拒绝');
bad = await saveBad({ name: '双条件缓存', action: { type: 'cacheTTL', value: '60' }, conditions: [{ field: 'path', op: 'prefix', value: '/a' }, { field: 'method', op: 'eq', value: 'GET' }], scope: 'all' });
assert(bad.code === -1 && /只支持一条路径条件/.test(bad.msg), '缓存策略超过一条路径条件被拒绝');
bad = await saveBad({ name: '坏 TTL', action: { type: 'cacheTTL', value: '0' }, scope: 'all' });
assert(bad.code === -1 && /缓存时长/.test(bad.msg), '缓存时长非法被拒绝');

let res = await post(adminToken, '/api/site-rules/save', {
  name: '静态资源缓存',
  group: 'cache',
  priority: 40,
  conditions: [{ field: 'path', op: 'prefix', value: '/assets/' }],
  action: { type: 'cacheTTL', value: '2592000' },
  scope: 'all',
  note: '首期策略',
});
assert(res.json.code === 0 && res.json.data.synced === 1 && res.json.data.na === 1 && res.json.data.failed === 0, '保存缓存策略：1 个站点成功、1 个未接入厂商标不适用');
const cacheRuleId = Number(res.json.data.id);
const ruleRow: any = await db.queryOne(`SELECT * FROM ${T('site_rule')} WHERE id = ?`, [cacheRuleId]);
assert(!!ruleRow && ruleRow.action_type === 'cacheTTL' && ruleRow.action_value === '2592000' && JSON.parse(String(ruleRow.site_ids_json)).length === 0, '策略字段落库完整');
assert(appliedCalls.length === 1 && appliedCalls[0].action === 'cacheTTL' && appliedCalls[0].domains.length === 2, '假厂商收到缓存下发且覆盖站点下两个域名');
const applyRows: any[] = await db.query(`SELECT * FROM ${T('site_rule_apply')} WHERE rule_id = ? ORDER BY id ASC`, [cacheRuleId]);
assert(applyRows.length === 2 && applyRows.some((a) => a.status === 'synced') && applyRows.some((a) => a.status === 'na'), 'site_rule_apply 逐站点记录 synced / na');

r = await get(adminToken, '/api/site-rules/overview');
ov = r.json.data;
let pol = ov.policies.find((p: any) => p.id === cacheRuleId);
assert(pol.dispatch[tencentSite.id] === 'synced' && pol.dispatch[unknownSite.id] === 'na', '覆盖矩阵：已接入站点 synced，未接入站点 na');
assert(pol.hits7d === 0, '没有命中数据源时 hits7d 如实为 0');
assert((await post(adminToken, '/api/site-rules/save', { name: '强制 HTTPS', group: 'security', priority: 10, action: { type: 'forceHttps' }, scope: 'all' })).json.code === 0, '保存强制 HTTPS 站点策略成功');

failSiteId = tencentSite.id;
res = await post(adminToken, '/api/site-rules/save', { name: '接口不缓存测试', group: 'cache', priority: 35, conditions: [{ field: 'path', op: 'prefix', value: '/api/' }], action: { type: 'cacheTTL', value: '0' }, scope: 'all' });
assert(res.json.code === -1, '缓存时长 0 被拒（确认失败用例未污染）');
res = await post(adminToken, '/api/site-rules/save', { name: '接口缓存', group: 'cache', priority: 35, conditions: [{ field: 'path', op: 'prefix', value: '/api/' }], action: { type: 'cacheTTL', value: '30' }, scope: 'all' });
assert(res.json.code === 0 && res.json.data.failed === 1 && res.json.data.na === 1, '部分失败如实返回：1 失败 1 不适用');
const failRuleId = Number(res.json.data.id);
r = await get(adminToken, '/api/site-rules/overview');
ov = r.json.data;
pol = ov.policies.find((p: any) => p.id === failRuleId);
assert(pol.dispatch[tencentSite.id] === 'failed' && String(ov.failures[`${failRuleId}:${tencentSite.id}`]).includes('模拟厂商拒绝'), '失败站点保留厂商错误原文');
failSiteId = '';
const appliedBefore = appliedCalls.length;
r = await post(adminToken, '/api/site-rules/apply', {});
assert(r.json.code === 0 && r.json.data.failed === 0 && r.json.data.synced >= 2, '重新下发全部：失败恢复为成功');
assert(appliedCalls.length > appliedBefore, '重新下发真的逐站点调用下发器');

// 停用强制 HTTPS（remove）
r = await get(adminToken, '/api/site-rules/overview');
const httpsPol = r.json.data.policies.find((p: any) => p.action.type === 'forceHttps');
const toggleRes = await post(adminToken, '/api/site-rules/toggle', { id: httpsPol.id, enabled: false });
assert(toggleRes.json.code === 0, '停用策略成功');
assert(appliedCalls.some((c) => c.policyId === httpsPol.id && c.mode === 'remove'), '停用策略触发远端撤销');
const delRes = await post(adminToken, '/api/site-rules/delete', { id: failRuleId });
assert(delRes.json.code === 0, '删除策略成功');
assert(!(await db.queryOne(`SELECT id FROM ${T('site_rule')} WHERE id = ?`, [failRuleId])), '删除后策略从 site_rule 移除');
assert(!(await db.queryOne(`SELECT id FROM ${T('site_rule_apply')} WHERE rule_id = ?`, [failRuleId])), '删除后应用记录一并清理');
assert(cachePathOf({ conditions: [{ field: 'path', op: 'prefix', value: '/assets/' }] } as any) === '/assets/*', '缓存路径：开头是 /assets/ → /assets/*');
assert(cachePathOf({ conditions: [] } as any) === '*', '缓存路径：无条件 → 整站 *');
await new Promise((r) => setTimeout(r, 1500));
const srAudit = await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('audit_log')} WHERE module = 'site-rules'`);
assert(Number(srAudit?.c || 0) >= 4, '站点策略写操作都写审计');

/* ================= 2. 变更审批 ================= */
console.log('\n— 变更审批 —');
r = await get(adminToken, '/api/approvals/overview');
let apov = r.json.data;
assert(r.json.code === 0 && apov.rules.length === 4 && apov.me.role === '管理员', '审批概览：4 条默认规则与当前用户角色');
assert(apov.approvals.length === 0, '初始无审批单');

const dnsAcctIns: any = await db.query(
  `INSERT INTO ${T('account')} (type, name, config, remark, visibility, owner_uid, addtime) VALUES ('cloudflare', 'P3 测试 DNS', NULL, '', 'shared', 0, ?)`,
  [fmt(new Date())],
);
const dnsAid = Number(dnsAcctIns?.insertId || 0);
const domIns: any = await db.query(
  `INSERT INTO ${T('domain')} (aid, cid, name, addtime, expiretime) VALUES (?, 0, 'del93.example.com', NOW(), ?)`,
  [dnsAid, fmt(new Date(Date.now() + 90 * 86400_000)).slice(0, 10)],
);
const domId = Number(domIns?.insertId || 0);
assert(domId > 0, '夹具：待删除域名创建成功');

let sub = await post(adminToken, '/api/approvals/submit', {
  draft: {
    title: '删除已下线测试域名',
    reason: '该域名已下线三个月，解析全部停用，准备删除释放配额',
    kind: 'domain',
    action: 'delete',
    target: 'del93.example.com',
    records: 1,
    sites: 0,
    production: true,
    paid: false,
    payload: { ids: [domId] },
  },
});
assert(sub.json.code === 0 && sub.json.data.state === 'pending' && /^CHG-\d{4}-\d{4}$/.test(sub.json.data.no), '提交高风险删除：进入待批并生成编号');
const reqId = Number(sub.json.data.id);
r = await get(adminToken, '/api/approvals/overview');
let req = r.json.data.approvals.find((a: any) => a.id === reqId);
assert(req.risk.level === 'high' && req.risk.score === 69 && req.need.count === 2 && req.need.excludeRequester === true, '风险评分与规则命中：删除 45 + 生产 18 + 对外服务 6 = 69 高风险，双人且排除申请人');
assert(req.expireInSec > 0 && req.state === 'pending', '有效期与状态字段真实计算');

let d = await post(adminToken, '/api/approvals/decision', { id: reqId, decision: 'approve' });
assert(d.json.code === -1 && /自己/.test(d.json.msg), '四眼原则：不能批自己发起的变更');
d = await post(approver1Token, '/api/approvals/decision', { id: reqId, decision: 'approve', note: '核对过' });
assert(d.json.code === 0 && d.json.data.state === 'pending', '第一票通过后仍待批');
d = await post(approver1Token, '/api/approvals/decision', { id: reqId, decision: 'approve' });
assert(d.json.code === -1 && /批过/.test(d.json.msg), '同一个人不能重复批准');
d = await post(approver2Token, '/api/approvals/decision', { id: reqId, decision: 'reject', note: '' });
assert(d.json.code === -1 && /理由/.test(d.json.msg), '驳回调必须写理由');
d = await post(approver2Token, '/api/approvals/decision', { id: reqId, decision: 'approve', note: '同意' });
assert(d.json.code === 0 && d.json.data.state === 'approved', '第二票通过：进入已批待执行');

let ex = await post(approver2Token, '/api/approvals/execute', { id: reqId });
assert(ex.json.code === -1 && /登录密码/.test(ex.json.msg), '执行要求重输密码');
ex = await post(approver2Token, '/api/approvals/execute', { id: reqId, password: 'wrong-password' });
assert(ex.json.code === -1 && /密码错误/.test(ex.json.msg), '错误密码不能执行');
ex = await post(approver2Token, '/api/approvals/execute', { id: reqId, password: 'password123' });
assert(ex.json.code === 0 && ex.json.data.state === 'done', '正确密码后执行成功：审批单完成');
const gone = await db.queryOne(`SELECT id FROM ${T('domain')} WHERE id = ?`, [domId]);
assert(!gone, '执行真的调用现有删除域名接口：域名已从库中删除');
r = await get(adminToken, '/api/approvals/overview');
req = r.json.data.approvals.find((a: any) => a.id === reqId);
assert(req.state === 'done' && req.execution && req.execution.result === 'ok', '执行结果落库并可在详情展示');
assert(r.json.data.decisions.some((x: any) => x.target === req.no && x.act === '执行'), '审批决定流水记录执行动作');
ex = await post(approver2Token, '/api/approvals/execute', { id: reqId, password: 'password123' });
assert(ex.json.code === -1 && /已经执行/.test(ex.json.msg), '已执行的审批单不能重复执行');

// 撤回与驳回后不可执行
sub = await post(adminToken, '/api/approvals/submit', {
  draft: { title: '清理一条旧解析', reason: '旧解析指向测试 IP，准备删除', kind: 'dns', action: 'delete', target: 'api93.example.com · 1 条 A', records: 1, production: true, payload: { ids: [1] } },
});
assert(sub.json.code === 0 && sub.json.data.state === 'pending', '提交解析删除申请（默认双人）');
const req2 = Number(sub.json.data.id);
let w = await post(adminToken, '/api/approvals/withdraw', { id: req2 });
assert(w.json.code === 0 && w.json.data.state === 'withdrawn', '申请人可撤回待批申请');
d = await post(approver1Token, '/api/approvals/decision', { id: req2, decision: 'approve' });
assert(d.json.code === -1 && /待批/.test(d.json.msg), '已撤回的单不能再审批');
ex = await post(approver1Token, '/api/approvals/execute', { id: req2, password: 'password123' });
assert(ex.json.code === -1, '已撤回的单不能执行');

sub = await post(adminToken, '/api/approvals/submit', {
  draft: { title: '再次清理旧解析', reason: '旧解析指向测试 IP，准备删除', kind: 'dns', action: 'delete', target: 'api93.example.com · 1 条 A', records: 1, production: true },
});
const req3 = Number(sub.json.data.id);
d = await post(approver1Token, '/api/approvals/decision', { id: req3, decision: 'reject', note: '还有调用方在用，先确认迁移' });
assert(d.json.code === 0 && d.json.data.state === 'rejected', '驳回后状态为已驳回');
ex = await post(approver1Token, '/api/approvals/execute', { id: req3, password: 'password123' });
assert(ex.json.code === -1, '被驳回的单不能执行');

// 未命中规则不进入审批；低风险自助直接进入执行窗口
r = await get(adminToken, '/api/approvals/overview');
const rule1 = r.json.data.rules.find((x: any) => x.name === '删除类一律双人');
const rule4 = r.json.data.rules.find((x: any) => x.name === '低风险自助');
for (const x of r.json.data.rules) {
  if (x.id !== rule4.id) await post(adminToken, '/api/approvals/rule', { id: x.id, enabled: false });
}
r = await post(adminToken, '/api/approvals/submit', {
  draft: { title: '非白名单类型申请', reason: '备份任务停用测试申请说明文字', kind: 'backup', action: 'disable', target: 'backup-cron', records: 1, production: false },
});
assert(r.json.code === -1 && /未命中规则/.test(r.json.msg), '未命中规则的变更不进入审批');
r = await post(adminToken, '/api/approvals/submit', {
  draft: { title: '新增一个域名', reason: '业务接入新域名，走低风险自助流程', kind: 'domain', action: 'create', target: 'new93.example.com', records: 1, production: false },
});
assert(r.json.code === 0 && r.json.data.state === 'approved', '低风险自助命中后直接进入执行窗口');
await post(adminToken, '/api/approvals/rule', { id: rule1.id, enabled: true });
await post(adminToken, '/api/approvals/rule', { id: rule4.id, enabled: true });
await new Promise((r) => setTimeout(r, 1500));
const apAudit = await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('audit_log')} WHERE module = 'approvals'`);
assert(Number(apAudit?.c || 0) >= 6, '审批写操作都写审计');

/* ================= 3. 单点登录 ================= */
console.log('\n— 单点登录 —');
r = await get(null, '/api/auth/sso/status');
assert(r.json.code === 0 && r.json.data.enabled === false, '未配置时 SSO 状态为未启用');
r = await get(adminToken, '/api/sso/overview');
assert(r.json.code === 0 && r.json.data.config.protocol === 'oidc' && r.json.data.config.values.clientSecret === '', 'SSO 概览：默认 OIDC 且密钥不回显');
r = await post(normalToken, '/api/sso/save', { config: {} });
assert(r.json.code === -1, '普通用户不能修改 SSO 配置');
r = await post(adminToken, '/api/sso/test', { issuer: 'not-a-url', clientId: 'x', protocol: 'oidc' });
assert(r.json.code === -1 && /http/.test(r.json.msg), '测试：非法发现地址返回明确原因');
r = await post(adminToken, '/api/sso/test', { issuer: `${idpBase}/missing`, clientId: 'dnsmgr', protocol: 'oidc' });
assert(r.json.code === -1 && /HTTP 404/.test(r.json.msg), '测试：发现端点 404 返回真实状态码');
r = await post(adminToken, '/api/sso/test', { issuer: idpBase, clientId: 'dnsmgr', protocol: 'oidc' });
assert(r.json.code === 0 && r.json.data.authorize === `${idpBase}/authorize` && r.json.data.token === `${idpBase}/token` && r.json.data.alg === 'RS256', '测试：真实拉取假 IdP 发现文档并返回端点');
r = await post(adminToken, '/api/sso/test', { issuer: idpBase, clientId: 'dnsmgr', protocol: 'saml' });
assert(r.json.code === -1 && /只支持 OIDC/.test(r.json.msg), '测试：SAML 首期明确不支持');

const ssoConfig = (over: any = {}) => ({
  enabled: true,
  protocol: 'oidc',
  values: { issuer: idpBase, clientId: 'dnsmgr', clientSecret: 'sec-123', scopes: 'openid profile email' },
  mapping: { account: 'preferred_username', name: 'name', email: 'email', dept: 'department' },
  rules: [{ group: 'dnsmgr-ops', role: 'ops' }],
  policy: { passwordFallback: true, autoCreate: true, defaultRole: 'viewer', forceSso: false },
  ...over,
});
r = await post(adminToken, '/api/sso/save', { config: ssoConfig({ protocol: 'saml' }) });
assert(r.json.code === -1 && /只支持 OIDC/.test(r.json.msg), '保存：SAML 协议被拒绝');
r = await post(adminToken, '/api/sso/save', { config: ssoConfig({ values: { issuer: idpBase, clientId: 'dnsmgr', clientSecret: '' } }) });
assert(r.json.code === -1 && /Client Secret/.test(r.json.msg), '保存：首次启用缺少 Client Secret 被拒');
r = await post(adminToken, '/api/sso/save', { config: ssoConfig() });
assert(r.json.code === 0, '保存并启用 OIDC 配置成功');
const spRow: any = await db.queryOne(`SELECT * FROM ${T('sso_provider')} ORDER BY id ASC LIMIT 1`);
assert(String(spRow.client_secret_enc).startsWith('enc:') && !String(spRow.client_secret_enc).includes('sec-123'), 'Client Secret 加密落库，不保存明文');
r = await get(adminToken, '/api/sso/overview');
assert(r.json.code === 0 && r.json.data.config.values.clientSecret === '' && r.json.data.status.connected === true, '概览不回显密钥且状态已连接');
r = await get(null, '/api/auth/sso/status');
assert(r.json.data.enabled === true && r.json.data.forceSso === false, '公开状态显示 SSO 已启用');

r = await get(null, '/api/auth/sso/start');
assert(r.status === 302, '发起 SSO 登录返回 302');
const startLoc = new URL(String(r.headers.location));
assert(startLoc.searchParams.get('response_type') === 'code' && startLoc.searchParams.get('client_id') === 'dnsmgr', '授权地址带 code 流程与 client_id');
assert(startLoc.searchParams.get('code_challenge_method') === 'S256' && (startLoc.searchParams.get('code_challenge') || '').length > 20, '授权地址带 PKCE S256 challenge');
const state = String(startLoc.searchParams.get('state'));
const nonce = String(startLoc.searchParams.get('nonce'));
assert(state.length > 20 && nonce.length > 10, 'state 与 nonce 足够随机');
idpChallenge = String(startLoc.searchParams.get('code_challenge'));
const stRow: any = await db.queryOne(`SELECT * FROM ${T('sso_auth_state')} WHERE nonce = ?`, [nonce]);
assert(!!stRow && String(stRow.state_hash).length === 64, 'state 以哈希形式落库');
idpClaims = {
  iss: idpBase,
  aud: 'dnsmgr',
  sub: 'sub-alice',
  nonce,
  exp: Math.floor(Date.now() / 1000) + 300,
  iat: Math.floor(Date.now() / 1000),
  preferred_username: 'sso_alice',
  name: 'SSO Alice',
  email: 'sso_alice@example.com',
  groups: ['dnsmgr-ops'],
};
r = await get(null, `/api/auth/sso/callback?code=abc&state=${encodeURIComponent(state)}`);
assert(r.status === 302, '回调返回 302');
const cbLoc = String(r.headers.location);
assert(cbLoc.includes('sso_ticket='), `回调携带一次性 ticket（${cbLoc.slice(0, 60)}）`);
const ticket = new URL(cbLoc, 'http://x').searchParams.get('sso_ticket') || '';
const identityRow: any = await db.queryOne(`SELECT * FROM ${T('user_identity')} WHERE subject = 'sub-alice'`);
assert(!!identityRow && identityRow.username === 'sso_alice', '首次 SSO 登录写入 user_identity 身份绑定');
const ssoUser: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE id = ?`, [Number(identityRow.uid)]);
assert(!!ssoUser && Number(ssoUser.level) === 2 && Number(ssoUser.is_super) === 0, '按组规则创建本地账号：ops → 管理员级，不自动给超管');
assert(!(await db.queryOne(`SELECT id FROM ${T('user')} WHERE username = 'sso_alice' AND password = 'password123'`)), '自动建号使用随机密码，不是固定口令');

// 同一个 state 重放被拒
r = await get(null, `/api/auth/sso/callback?code=abc&state=${encodeURIComponent(state)}`);
assert(r.status === 302 && String(r.headers.location).includes('sso_error='), '同一个 state 重放被拒绝');

r = await post(null, '/api/auth/sso/exchange', { ticket });
assert(r.json.code === 0 && r.json.data.token && r.json.data.user.username === 'sso_alice', 'ticket 换到正式会话令牌');
const ssoToken = String(r.json.data.token);
r = await post(null, '/api/auth/sso/exchange', { ticket });
assert(r.json.code === -1 && /已使用/.test(r.json.msg), 'ticket 只能使用一次');
r = await get(ssoToken, '/api/sso/overview');
assert(r.json.code === 0, 'SSO 令牌可正常访问接口（按账号等级判权）');
await db.query(`UPDATE ${T('user')} SET token_version = token_version + 1 WHERE id = ?`, [Number(ssoUser.id)]);
r = await get(ssoToken, '/api/sso/overview');
assert(r.status === 401, '自增 token_version 后 SSO 令牌立即失效');
await new Promise((r) => setTimeout(r, 1500));
const ssoAudit = await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('audit_log')} WHERE action = 'auth.sso.login'`);
assert(Number(ssoAudit?.c || 0) >= 1, 'SSO 登录写审计');

// 本地同名账号不允许静默绑定；autoCreate 关闭时拒绝无账号用户
const start2 = await get(null, '/api/auth/sso/start');
const loc2 = new URL(String(start2.headers.location));
const nonce2 = String(loc2.searchParams.get('nonce'));
idpChallenge = String(loc2.searchParams.get('code_challenge'));
idpClaims = { iss: idpBase, aud: 'dnsmgr', sub: 'sub-dup', nonce: nonce2, exp: Math.floor(Date.now() / 1000) + 300, preferred_username: 'approver1', name: 'Dup', email: 'dup@example.com' };
r = await get(null, `/api/auth/sso/callback?code=abc&state=${encodeURIComponent(String(loc2.searchParams.get('state')))}`);
assert(r.status === 302 && decodeURIComponent(String(r.headers.location)).includes('同名账号'), '本地已存在同名账号时拒绝静默绑定并说明原因');
await post(adminToken, '/api/sso/save', { config: ssoConfig({ policy: { autoCreate: false, defaultRole: 'viewer', forceSso: false, passwordFallback: true } }) });
const start3 = await get(null, '/api/auth/sso/start');
const loc3 = new URL(String(start3.headers.location));
idpChallenge = String(loc3.searchParams.get('code_challenge'));
idpClaims = { iss: idpBase, aud: 'dnsmgr', sub: 'sub-new', nonce: String(loc3.searchParams.get('nonce')), exp: Math.floor(Date.now() / 1000) + 300, preferred_username: 'sso_new', name: 'New', email: 'new@example.com' };
r = await get(null, `/api/auth/sso/callback?code=abc&state=${encodeURIComponent(String(loc3.searchParams.get('state')))}`);
assert(r.status === 302 && decodeURIComponent(String(r.headers.location)).includes('未开通'), '关闭自动建号时未开通账号被拒绝');

// 令牌交换失败时返回 IdP 真实错误
const start4 = await get(null, '/api/auth/sso/start');
const loc4 = new URL(String(start4.headers.location));
idpChallenge = String(loc4.searchParams.get('code_challenge'));
idpFailNext = true;
r = await get(null, `/api/auth/sso/callback?code=abc&state=${encodeURIComponent(String(loc4.searchParams.get('state')))}`);
assert(r.status === 302 && decodeURIComponent(String(r.headers.location)).includes('client secret 不对'), '令牌端点报错时回传真实原因');

// 强制 SSO：普通账号密码登录被拒，本地超管仍可应急登录；留空 secret 沿用旧值
r = await post(adminToken, '/api/sso/save', {
  config: ssoConfig({
    values: { issuer: idpBase, clientId: 'dnsmgr', clientSecret: '', scopes: 'openid profile email' },
    policy: { autoCreate: true, defaultRole: 'viewer', forceSso: true, passwordFallback: false },
  }),
});
assert(r.json.code === 0, '开启强制 SSO（密钥留空沿用已保存值）成功');
r = await post(null, '/api/auth/login', { username: 'normaluser', password: 'password123' });
assert(r.json.code === -1 && /强制单点登录/.test(r.json.msg), '强制 SSO 下普通账号本地密码登录被拒');
r = await post(null, '/api/auth/login', { username: 'admin', password: 'password123' });
assert(r.json.code === 0 && r.json.data?.token, '强制 SSO 下本地超级管理员仍可应急登录');
r = await get(null, '/api/auth/sso/status');
assert(r.json.data.forceSso === true, '公开状态显示强制 SSO');

/* ================= 4. 目录同步 ================= */
console.log('\n— 目录同步 —');
const idIns: any = await db.query(
  `INSERT INTO ${T('user_identity')} (uid, provider_id, subject, username, email, created_at) VALUES (?, 999, 'bound-sub', 'sso_bound', '', NOW())`,
  [ssoBoundId],
);
assert(Number(idIns?.insertId || 0) > 0, '夹具：已绑定 SSO 的账号创建成功（用于停用保护测试）');

r = await get(adminToken, '/api/directory/overview');
assert(r.json.code === 0 && r.json.data.sources[0].status === 'warn' && r.json.data.changes.length === 0, '未配置 SCIM 时状态为告警且无差异');
r = await get(normalToken, '/api/directory/overview');
assert(r.json.code === -1, '普通用户不能查看目录同步');

r = await post(adminToken, '/api/directory/source', { baseUrl: `${scimBase}/scim/v2`, token: 'scim-token', enabled: true, defaultRole: 'viewer', groupMap: [{ group: 'dnsmgr-admins', role: 'owner' }, { group: 'dnsmgr-ops', role: 'ops' }] });
assert(r.json.code === 0, '保存 SCIM 同步源配置成功');
const srcRow: any = await db.queryOne(`SELECT * FROM ${T('directory_source')} ORDER BY id ASC LIMIT 1`);
assert(String(srcRow.token_enc).startsWith('enc:') && !String(srcRow.token_enc).includes('scim-token'), 'SCIM 访问令牌加密落库');

r = await get(adminToken, '/api/directory/overview');
let dov = r.json.data;
assert(dov.sources[0].status === 'ok' && dov.sources[0].kind === 'scim' && dov.sources[0].users === 3, 'overview 真实拉取 SCIM：3 个启用成员');
const changeIds = dov.changes.map((c: any) => c.id).sort();
assert(changeIds.length === 6, `差异数量正确：6 项（实际 ${changeIds.length}）`);
const addBob = dov.changes.find((c: any) => c.id === 'add:bob');
const addUnmapped = dov.changes.find((c: any) => c.id === 'add:unmapped_guy');
const disableDave = dov.changes.find((c: any) => c.id === 'disable:dave');
const groupCarol = dov.changes.find((c: any) => c.id === 'group:carol');
const conflictAdmin = dov.changes.find((c: any) => c.id === 'conflict:admin');
const conflictBound = dov.changes.find((c: any) => c.id === 'conflict:sso_bound');
assert(!!addBob && addBob.to === '运维' && addBob.defaultOn === true, '新增差异：组 dnsmgr-ops 命中运维角色且默认勾选');
assert(!!addUnmapped && addUnmapped.defaultOn === false && /默认角色/.test(addUnmapped.reason), '未命中组规则的账号默认不勾选并说明原因');
assert(!!disableDave && disableDave.kind === 'disable' && disableDave.defaultOn === true, '停用差异：IdP 标记停用的本地账号进入清单');
assert(!!groupCarol && groupCarol.to === '管理员' && groupCarol.kind === 'group', '组变更：carol 从普通用户升到管理员');
assert(!!conflictAdmin && conflictAdmin.defaultOn === false && /超级管理员/.test(conflictAdmin.reason), '本地超管不被停用：标为冲突且默认不勾');
assert(!!conflictBound && conflictBound.defaultOn === false && /单点登录/.test(conflictBound.reason), '已绑定 SSO 的账号不被停用：标为冲突且默认不勾');
assert(dov.rules.length === 2 && dov.rules.find((x: any) => x.group === 'dnsmgr-ops').members === 1, '组→角色规则按真实成员数统计');
assert(dov.plan.interval === 'manual' && dov.plan.dryRun === true, '首期仅手动同步：plan 标明只预览');

const allIds = dov.changes.map((c: any) => c.id);
r = await post(adminToken, '/api/directory/apply', { ids: allIds });
assert(r.json.code === 0 && r.json.data.added === 2 && r.json.data.disabled === 1 && r.json.data.groupsChanged === 1 && r.json.data.skipped.length === 2, '应用差异：建号 2 / 停用 1 / 调角色 1 / 冲突跳过 2');
const bobRow: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE username = 'bob'`);
assert(!!bobRow && Number(bobRow.level) === 2 && Number(bobRow.status) === 1, '新增账号落库：bob 为管理员级且启用');
const unmappedRow: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE username = 'unmapped_guy'`);
assert(!!unmappedRow && Number(unmappedRow.level) === 1, '未命中组规则的账号按默认只读创建');
const daveRow: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE id = ?`, [daveId]);
assert(Number(daveRow.status) === 0 && Number(daveRow.token_version) === 1, '停用账号：status=0 且 token_version 自增让旧会话立即失效');
const carolRow: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE id = ?`, [carolId]);
assert(Number(carolRow.level) === 2, '组变更写回用户等级');
const adminRow2: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE id = ?`, [adminId]);
const boundRow2: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE id = ?`, [ssoBoundId]);
assert(Number(adminRow2.status) === 1 && Number(boundRow2.status) === 1, '本地超管与 SSO 绑定账号未被目录同步停用');
const runRow: any = await db.queryOne(`SELECT * FROM ${T('directory_run')} ORDER BY id DESC LIMIT 1`);
assert(!!runRow && runRow.result === 'partial' && Number(runRow.added) === 2 && Number(runRow.disabled) === 1, '同步运行记录落库：结果 partial 且计数真实');

r = await post(adminToken, '/api/directory/source', { token: 'bad-token' });
assert(r.json.code === 0, '更新为错误令牌（用于验证真实报错）');
r = await get(adminToken, '/api/directory/overview');
assert(r.json.code === 0 && r.json.data.sources[0].status === 'error' && /HTTP 401/.test(r.json.data.sources[0].note), 'SCIM 返回 401 时概览如实展示真实原因');
await post(adminToken, '/api/directory/source', { token: 'scim-token' });
await new Promise((r) => setTimeout(r, 1500));
const dirAudit = await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('audit_log')} WHERE module = 'directory'`);
assert(Number(dirAudit?.c || 0) >= 2, '目录同步写操作都写审计');

// 清理
await app.close();
await new Promise<void>((resolve) => scimServer.close(() => resolve()));
await new Promise<void>((resolve) => idpServer.close(() => resolve()));
console.log('\nP3 接口自检全部通过');
process.exit(0);
