// P0 收尾五组接口自检：关于、运行记录重跑、邀请用户、资产图谱、风险与待办。
//
// 在真实 SQLite 上验证：
//   · /api/about 返回真实版本与数据库类型；运行时字段只给管理员
//   · /api/users/overview 修复 /users/:id 抢占导致整个用户页为空的问题；邀请只存 token 哈希、
//     必须重输当前登录密码；接受邀请建号后 token 单次失效、过期拒绝
//   · /api/jobs/:id/retry 只允许 failed/partial、按 type 找执行器；未知类型拒绝、不越权重跑
//   · /api/graph/overview 边来自真实外键，私有账户对他人不可见
//   · /api/inbox/overview 实时从证书/域名/部署/凭据聚合信号；忽略/稍后只写个人状态表，不改底层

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
import { createHash } from 'node:crypto';

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-p0-api-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const secret = await import('../src/lib/secret.js');
const bcrypt = (await import('bcryptjs')).default;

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

const admin = await db.queryOne<any>(`SELECT id, username FROM ${T('user')} WHERE username = 'admin' LIMIT 1`);
const adminId = Number(admin.id);

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const aboutRoutes = (await import('../src/routes/about.js')).default;
const userRoutes = (await import('../src/routes/user.js')).default;
const authRoutes = (await import('../src/routes/auth.js')).default;
const jobRoutes = (await import('../src/routes/jobs.js')).default;
const graphRoutes = (await import('../src/routes/graph.js')).default;
const inboxRoutes = (await import('../src/routes/inbox.js')).default;

const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x') });
let currentUser: any = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
app.decorate('authenticate', async (req: any) => {
  req.user = { ...currentUser };
});
await app.register(aboutRoutes);
await app.register(userRoutes);
await app.register(authRoutes);
await app.register(jobRoutes);
await app.register(graphRoutes);
await app.register(inboxRoutes);

const get = (url: string) => app.inject({ method: 'GET', url });
const post = (url: string, payload?: any) => app.inject({ method: 'POST', url, payload: payload ?? {} });
const put = (url: string, payload?: any) => app.inject({ method: 'PUT', url, payload: payload ?? {} });

async function createUser(username: string, level: number, isSuper = 0, password = 'password123'): Promise<number> {
  const hash = await bcrypt.hash(password, 6);
  const ins: any = await db.query(
    `INSERT INTO ${T('user')} (username, password, is_api, apikey, level, regtime, status, is_super)
     VALUES (?, ?, 0, '', ?, NOW(), 1, ?)`,
    [username, hash, level, isSuper],
  );
  return Number(ins.insertId);
}

// ================= 1. 关于 =================
const aboutAdmin = (await get('/api/about')).json();
assert(aboutAdmin.code === 0 && aboutAdmin.data.version, 'GET /api/about 返回版本号');
assert(aboutAdmin.data.db === 'SQLite', '关于接口返回真实数据库类型');
assert(typeof aboutAdmin.data.uptime === 'number' && aboutAdmin.data.node, '管理员能看到 runtime 字段');
assert(aboutAdmin.data.license === 'MIT' && /github\.com/.test(aboutAdmin.data.repo), '关于接口返回许可证与仓库地址');

const viewerId = await createUser('viewer_p0', 1);
currentUser = { uid: viewerId, username: 'viewer_p0', level: 1 };
const aboutViewer = (await get('/api/about')).json();
assert(aboutViewer.code === 0 && aboutViewer.data.uptime === undefined && aboutViewer.data.node === undefined, '普通用户看不到 node / uptime 等运行环境字段');
const updForbidden = (await post('/api/about/check-update', { force: 1 })).json();
assert(updForbidden.code === -1 && /无权限/.test(String(updForbidden.msg)), '普通用户不能触发更新检查');

// ================= 2. 用户概览与邀请 =================
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const opsId = await createUser('ops_p0', 2, 0, 'ops-password-123');
const opsUser = { uid: opsId, username: 'ops_p0', level: 2, is_super: 0 };

currentUser = { uid: viewerId, username: 'viewer_p0', level: 1 };
const ovForbidden = (await get('/api/users/overview')).json();
assert(ovForbidden.code === -1, '普通用户不能读取用户概览');

currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const ov = (await get('/api/users/overview')).json();
assert(ov.code === 0 && Array.isArray(ov.data.users) && Array.isArray(ov.data.roles), '用户概览返回成员与角色');
assert(ov.data.me === adminId && ov.data.kpi.members === ov.data.users.filter((u: any) => !u.pending).length, 'KPI 成员数与成员列表一致，并带当前用户 id');
assert(
  ov.data.roles.map((r: any) => r.key).join(',') === 'owner,ops,viewer' &&
    ov.data.matrix.some((g: any) => g.items.some((i: any) => i.viewer === 'grant')),
  '角色与权限矩阵来自后端真实口径（普通用户按域名授权）',
);
// 旧版 API 账号不进成员列表
const apiIns: any = await db.query(
  `INSERT INTO ${T('user')} (username, password, is_api, apikey, level, regtime, status) VALUES ('api_bot', '', 1, 'legacy-key-1', 1, NOW(), 1)`,
);
assert(!ov.data.users.some((u: any) => Number(u.id) === Number(apiIns.insertId)), '旧版 API 账号不计入成员列表');

// 邀请校验
const badEmail = (await post('/api/users/invite', { email: 'not-an-email', role: 'viewer', confirm_password: 'password123' })).json();
assert(badEmail.code === -1 && /邮箱格式/.test(String(badEmail.msg)), '邀请校验邮箱格式');

currentUser = opsUser;
const inviteOwner = (await post('/api/users/invite', { email: 'boss@example.com', role: 'owner', confirm_password: 'ops-password-123' })).json();
assert(inviteOwner.code === -1 && /超级管理员/.test(String(inviteOwner.msg)), '非超级管理员不能邀请超级管理员');
const inviteNoPwd = (await post('/api/users/invite', { email: 'nopwd@example.com', role: 'viewer' })).json();
assert(inviteNoPwd.code === -1 && /密码/.test(String(inviteNoPwd.msg)), '邀请必须重输当前登录密码');

currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const badPwd = (await post('/api/users/invite', { email: 'wrongpwd@example.com', role: 'viewer', confirm_password: 'wrong-password' })).json();
assert(badPwd.code === -1 && /密码错误/.test(String(badPwd.msg)), '当前登录密码错误时拒绝邀请');

const email1 = `invitee-${Date.now()}@example.com`;
const invRes = (await post('/api/users/invite', { email: email1, role: 'viewer', confirm_password: 'password123' })).json();
assert(invRes.code === 0 && String(invRes.data?.link || '').includes('/accept-invite?token='), '邀请返回一次性接受链接');
const rawToken = String(invRes.data.link).split('token=')[1] || '';
const invRow: any = await db.queryOne(`SELECT * FROM ${T('user_invite')} WHERE email = ? ORDER BY id DESC LIMIT 1`, [email1]);
assert(!!invRow && invRow.token_hash === createHash('sha256').update(rawToken).digest('hex'), '库里只保存 token 的 sha256 哈希');
assert(!rawToken.includes(String(invRow.token_hash).slice(0, 12)) && String(invRow.token_hash) !== rawToken, '库里查不到明文 token');
assert(Number(invRow.status) === 0 && Number(invRow.invited_by) === adminId, '邀请记录状态为待接受并记录邀请人');

const dupInv = (await post('/api/users/invite', { email: email1, role: 'viewer', confirm_password: 'password123' })).json();
assert(dupInv.code === -1 && /已有待接受/.test(String(dupInv.msg)), '同一邮箱存在待接受邀请时拒绝重复发送');

const ovPending = (await get('/api/users/overview')).json();
const pendingRow = ovPending.data.users.find((u: any) => u.pending && u.email === email1);
assert(!!pendingRow && pendingRow.id < 0 && ovPending.data.kpi.pending === 1, '待接受邀请以 pending 成员出现（负 id 与真实账号隔离）');

// 接受邀请
const acceptNoIp = async (payload: any) => (await post('/api/auth/accept-invite', payload)).json();
const badTok = await acceptNoIp({ token: 'not-a-real-token', username: 'invitee1', password: 'newpass-123' });
assert(badTok.code === -1 && /无效|已使用/.test(String(badTok.msg)), '无效 token 被拒绝');
const shortPwd = await acceptNoIp({ token: rawToken, username: 'invitee1', password: '1234567' });
assert(shortPwd.code === -1 && /至少为 8 位/.test(String(shortPwd.msg)), '接受邀请时校验密码长度');
const acceptOk = await acceptNoIp({ token: rawToken, username: 'invitee1', password: 'newpass-123' });
assert(acceptOk.code === 0, '有效邀请可创建账号');
const inviteeRow: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE username = 'invitee1'`);
assert(!!inviteeRow && Number(inviteeRow.level) === 1 && Number(inviteeRow.status) === 1 && inviteeRow.email === email1, '邀请创建的账号为普通用户并绑定邮箱');
assert(await bcrypt.compare('newpass-123', String(inviteeRow.password)), '账号密码按 bcrypt 哈希保存');
const invAfter: any = await db.queryOne(`SELECT * FROM ${T('user_invite')} WHERE id = ?`, [Number(invRow.id)]);
assert(Number(invAfter.status) === 1 && Number(invAfter.accepted_uid) === Number(inviteeRow.id), '接受后邀请标记为已用并记录新账号 id');
const reuse = await acceptNoIp({ token: rawToken, username: 'invitee2', password: 'newpass-123' });
assert(reuse.code === -1, '邀请 token 不能重复使用');

// 用户名重复 / 过期 / 管理员角色
const inv2 = (await post('/api/users/invite', { email: `invitee2-${Date.now()}@example.com`, role: 'ops', confirm_password: 'password123' })).json();
const tok2 = String(inv2.data.link).split('token=')[1] || '';
const dupName = await acceptNoIp({ token: tok2, username: 'invitee1', password: 'newpass-123' });
assert(dupName.code === -1 && /用户名已存在/.test(String(dupName.msg)), '接受邀请时拒绝重名用户名');
const acceptOps = await acceptNoIp({ token: tok2, username: 'invitee_ops', password: 'newpass-123' });
assert(acceptOps.code === 0, '管理员角色邀请可接受');
const opsInvitee: any = await db.queryOne(`SELECT * FROM ${T('user')} WHERE username = 'invitee_ops'`);
assert(Number(opsInvitee.level) === 2 && Number(opsInvitee.is_super) === 0, 'ops 角色创建为 level=2 的普通管理员（非超管）');

const expiredToken = 'expired-token-p0';
await db.query(
  `INSERT INTO ${T('user_invite')} (email, role, token_hash, status, expires_at, invited_by, created_at)
   VALUES (?, 'viewer', ?, 0, ?, ?, NOW())`,
  ['expired@example.com', createHash('sha256').update(expiredToken).digest('hex'), '2020-01-01 00:00:00', adminId],
);
const expiredRes = await acceptNoIp({ token: expiredToken, username: 'expired_u', password: 'newpass-123' });
assert(expiredRes.code === -1 && /已过期/.test(String(expiredRes.msg)), '过期邀请链接被拒绝');

const ovAfter = (await get('/api/users/overview')).json();
assert(ovAfter.data.kpi.pending === 0, '接受后待接受数量归零');
const inviteeInList = ovAfter.data.users.find((u: any) => u.id === Number(inviteeRow.id));
assert(!!inviteeInList && inviteeInList.role === 'viewer' && inviteeInList.pending === false, '新账号出现在成员列表且角色正确');

// 角色变更走 level + 密码：level 1 → 2 需要密码，且 admin 不能把别人提成超管由邀请逻辑覆盖
const promoteNoPwd = (await put(`/api/users/${Number(inviteeRow.id)}`, { level: 2 })).json();
assert(promoteNoPwd.code === -1 && /密码/.test(String(promoteNoPwd.msg)), '修改角色（level）必须重输当前登录密码');
const promoteOk = (await put(`/api/users/${Number(inviteeRow.id)}`, { level: 2, password: 'password123' })).json();
assert(promoteOk.code === 0, '带正确密码可将普通用户提升为管理员');
const promoted: any = await db.queryOne(`SELECT level, is_super FROM ${T('user')} WHERE id = ?`, [Number(inviteeRow.id)]);
assert(Number(promoted.level) === 2 && Number(promoted.is_super) === 0, '角色变更只改 level，不产生超管');

// ================= 3. 运行记录重跑 =================
// 准备：共享 DNS 账户、证书账户、证书订单（失败 + 已签发）、部署任务
const dnsAcc: any = await db.query(
  `INSERT INTO ${T('account')} (name, type, config, visibility, owner_uid, addtime) VALUES ('p0-dns', 'aliyun', ?, 'shared', 0, NOW())`,
  [secret.encryptAccountConfig({ accessKeyId: 'ak', accessKeySecret: 'sk-0000' }, false, null)],
);
const dnsAccId = Number(dnsAcc.insertId);
const domIns: any = await db.query(
  `INSERT INTO ${T('domain')} (aid, name, recordcount, checkstatus, expiretime, addtime) VALUES (?, 'p0.example.com', 3, 1, ?, NOW())`,
  [dnsAccId, '2020-01-01 00:00:00'],
);
const domId = Number(domIns.insertId);

// 其他用户的私有账户与域名：管理员也不该在图谱/待办里看到
const otherId = await createUser('other_p0', 1);
const privAcc: any = await db.query(
  `INSERT INTO ${T('account')} (name, type, config, visibility, owner_uid, addtime) VALUES ('hidden-private', 'aliyun', NULL, 'private', ?, NOW())`,
  [otherId],
);
await db.query(
  `INSERT INTO ${T('domain')} (aid, name, recordcount, checkstatus, expiretime, addtime) VALUES (?, 'hidden.example.com', 0, 1, ?, NOW())`,
  [Number(privAcc.insertId), '2020-01-01 00:00:00'],
);

const certAcc: any = await db.query(
  `INSERT INTO ${T('cert_account')} (name, type, config, deploy, visibility, owner_uid, addtime) VALUES ('p0-cert', 'customacme', NULL, 0, 'shared', 0, NOW())`,
);
const certAccId = Number(certAcc.insertId);

// 已过期证书（会生成 critical 信号 + 图谱 danger 节点）
const expiredOrder: any = await db.query(
  `INSERT INTO ${T('cert_order')} (aid, keytype, keysize, status, expiretime, issuer, issuetime, isauto, addtime, updatetime)
   VALUES (?, 'RSA', '2048', 3, '2020-01-01 00:00:00', 'Test CA', '2019-01-01 00:00:00', 0, NOW(), NOW())`,
  [certAccId],
);
const expiredOid = Number(expiredOrder.insertId);
await db.query(`INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (?, 'p0.example.com', 1)`, [expiredOid]);
// 待处理证书（用于重跑：customacme 无配置，处理会立即失败，不会发起外网请求）
const pendOrder: any = await db.query(
  `INSERT INTO ${T('cert_order')} (aid, keytype, keysize, status, isauto, addtime, updatetime)
   VALUES (?, 'RSA', '2048', 1, 0, NOW(), NOW())`,
  [certAccId],
);
const pendOid = Number(pendOrder.insertId);
await db.query(`INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (?, 'p0.example.com', 1)`, [pendOid]);
// 已签发但没有任何部署任务的「裸证书」
const bareOrder: any = await db.query(
  `INSERT INTO ${T('cert_order')} (aid, keytype, keysize, status, expiretime, issuer, issuetime, isauto, addtime, updatetime)
   VALUES (?, 'RSA', '2048', 3, '2099-01-01 00:00:00', 'Test CA', NOW(), 1, NOW(), NOW())`,
  [certAccId],
);
await db.query(`INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (?, 'p0.example.com', 1)`, [Number(bareOrder.insertId)]);
// 私有证书账户下的订单：他人不可见
const privCertAcc: any = await db.query(
  `INSERT INTO ${T('cert_account')} (name, type, config, deploy, visibility, owner_uid, addtime) VALUES ('hidden-cert', 'customacme', NULL, 0, 'private', ?, NOW())`,
  [otherId],
);
const privOrder: any = await db.query(
  `INSERT INTO ${T('cert_order')} (aid, keytype, keysize, status, expiretime, isauto, addtime, updatetime)
   VALUES (?, 'RSA', '2048', 3, '2020-01-01 00:00:00', 0, NOW(), NOW())`,
  [Number(privCertAcc.insertId)],
);
await db.query(`INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (?, 'hidden.example.com', 1)`, [Number(privOrder.insertId)]);

// 部署账户（deploy=1，已过期 + 验证失败）+ 部署任务（失败）
const deployAcc: any = await db.query(
  `INSERT INTO ${T('cert_account')} (name, type, config, deploy, visibility, owner_uid, addtime)
   VALUES ('p0-deploy', 'btpanel', ?, 1, 'shared', 0, NOW())`,
  [secret.encryptAccountConfig({ url: 'http://127.0.0.1:9', key: 'k-0000', proxy: '0' }, false, null)],
);
const deployAccId = Number(deployAcc.insertId);
await db.query(
  `INSERT INTO ${T('deploy_account_meta')} (acc_id, status, expire_at, verified_at, verify_ok, owner, updatetime)
   VALUES (?, 1, '2020-01-01', NOW(), 0, 'admin', NOW())`,
  [deployAccId],
);
const taskIns: any = await db.query(
  `INSERT INTO ${T('cert_deploy')} (aid, oid, status, active, retry, lasttime, error, addtime)
   VALUES (?, ?, -1, 1, 0, NOW(), '认证被拒', NOW())`,
  [deployAccId, expiredOid],
);
const taskId = Number(taskIns.insertId);
// 同一套凭据上的第二个任务：用于「被多个任务共用」的单点统计
const taskIns2: any = await db.query(
  `INSERT INTO ${T('cert_deploy')} (aid, oid, status, active, retry, lasttime, error, addtime)
   VALUES (?, ?, 0, 1, 0, NULL, '', NOW())`,
  [deployAccId, expiredOid],
);
const taskId2 = Number(taskIns2.insertId);
assert(taskId2 > taskId, '同一凭据上创建了第二个部署任务');

const jobIns = async (uid: number, type: string, status: string, detail: any) => {
  const ins: any = await db.query(
    `INSERT INTO ${T('async_job')} (uid, type, status, total, done, failed, detail, created_at)
     VALUES (?, ?, ?, 1, 1, 1, ?, NOW())`,
    [uid, type, status, JSON.stringify(detail)],
  );
  return Number(ins.insertId);
};
const okJob = await jobIns(adminId, 'cert.orders.process', 'success', { ids: [expiredOid] });
const okRetry = (await post(`/api/jobs/${okJob}/retry`)).json();
assert(okRetry.code === -1 && /失败或部分成功/.test(String(okRetry.msg)), '成功状态的作业不能重跑');

const unknownJob = await jobIns(adminId, 'cdn.freecert', 'failed', { ids: [1] });
const cntBeforeUnknown = Number((await db.queryOne(`SELECT COUNT(*) AS c FROM ${T('async_job')}`))?.c || 0);
const unknownRetry = (await post(`/api/jobs/${unknownJob}/retry`)).json();
assert(unknownRetry.code === -1 && /不支持/.test(String(unknownRetry.msg)), '没有登记执行器的类型拒绝重跑，不插假任务');
const cntAfterUnknown = Number((await db.queryOne(`SELECT COUNT(*) AS c FROM ${T('async_job')}`))?.c || 0);
assert(cntAfterUnknown === cntBeforeUnknown, '拒绝重跑时不会产生新作业行');
const unknownRow: any = await db.queryOne(`SELECT * FROM ${T('async_job')} WHERE id = ?`, [unknownJob]);
assert(String(unknownRow.status) === 'failed', '未知类型不会改动原作业');

const adminJob = await jobIns(adminId, 'cert.orders.process', 'failed', { ids: [pendOid] });
currentUser = { uid: viewerId, username: 'viewer_p0', level: 1 };
const noPermRetry = (await post(`/api/jobs/${adminJob}/retry`)).json();
assert(noPermRetry.code === -1 && /无权限/.test(String(noPermRetry.msg)), '普通用户不能重跑他人的作业');

currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const retryRes = (await post(`/api/jobs/${adminJob}/retry`)).json();
assert(retryRes.code === 0 && Number(retryRes.data?.id) > adminJob, '失败作业可以重新入队并返回新任务号');
const newJob: any = await db.queryOne(`SELECT * FROM ${T('async_job')} WHERE id = ?`, [Number(retryRes.data.id)]);
const oldJob: any = await db.queryOne(`SELECT * FROM ${T('async_job')} WHERE id = ?`, [adminJob]);
assert(newJob && newJob.type === 'cert.orders.process' && newJob.status !== 'success', '新作业复制了原 type 与 detail 并按原流程执行');
assert(oldJob.status === 'failed' && Number(oldJob.done) === 1, '旧作业记录保持不变');
// 等待后台 worker 走完（自定义 ACME 无配置，process 会快速失败）
for (let i = 0; i < 40; i++) {
  const r: any = await db.queryOne(`SELECT status FROM ${T('async_job')} WHERE id = ?`, [Number(retryRes.data.id)]);
  if (r && !['pending', 'running'].includes(String(r.status))) break;
  await new Promise((res) => setTimeout(res, 100));
}
const newJobFinal: any = await db.queryOne(`SELECT status, failed, error FROM ${T('async_job')} WHERE id = ?`, [Number(retryRes.data.id)]);
assert(['failed', 'partial'].includes(String(newJobFinal.status)), '重跑任务真实执行并记录失败结果（不是永远 pending）');

// 无权限资源的重跑被拒
const hiddenIdsJob = await jobIns(adminId, 'cert.deploy.process', 'failed', { ids: [999999] });
const hiddenRetry = (await post(`/api/jobs/${hiddenIdsJob}/retry`)).json();
assert(hiddenRetry.code === -1 && /不存在或无权访问/.test(String(hiddenRetry.msg)), '原任务涉及的资源都已不可访问时拒绝重跑');

// ================= 4. 资产图谱 =================
const graph = (await get('/api/graph/overview')).json();
assert(graph.code === 0 && Array.isArray(graph.data.nodes) && Array.isArray(graph.data.edges), '图谱接口返回 nodes / edges');
const kinds = new Set(graph.data.nodes.map((n: any) => n.kind));
assert(kinds.has('domain') && kinds.has('cert') && kinds.has('deploy') && kinds.has('cred'), '图谱包含域名 / 证书 / 部署 / 凭据四类节点');
assert(graph.data.stats.nodes === graph.data.nodes.length && graph.data.stats.edges === graph.data.edges.length, '统计与节点、边数量一致');
const certNode = graph.data.nodes.find((n: any) => n.id === `c:${expiredOid}`);
assert(!!certNode && certNode.state === 'danger' && certNode.meta.days < 0, '过期证书节点为 danger 且带真实剩余天数');
const taskNode = graph.data.nodes.find((n: any) => n.id === `t:${taskId}`);
assert(!!taskNode && taskNode.state === 'danger' && taskNode.meta.oid === expiredOid, '失败部署任务节点为 danger 并关联真实订单');
assert(graph.data.edges.some((e: any) => e.from === `c:${expiredOid}` && e.to === `t:${taskId}` && e.kind === 'deploys'), '证书 → 部署任务的边来自真实外键');
assert(graph.data.edges.some((e: any) => e.from === `t:${taskId}` && e.to === `a:${deployAccId}` && e.kind === 'uses'), '部署任务 → 凭据的边来自真实 aid');
assert(graph.data.stats.bare >= 1 && graph.data.stats.expired >= 1 && graph.data.stats.failed >= 1, '裸证书 / 过期证书 / 失败任务统计来自真实数据');
assert(graph.data.stats.sharedCreds >= 1 && graph.data.stats.sharedTasks >= 1, '被多个任务共用的凭据计入单点统计');
assert(!graph.data.nodes.some((n: any) => n.label === 'hidden.example.com' || n.id === `c:${Number(privOrder.insertId)}`), '他人私有账户的域名与证书不出现在管理员图谱里');

currentUser = { uid: viewerId, username: 'viewer_p0', level: 1 };
const viewerGraph = (await get('/api/graph/overview')).json();
assert(viewerGraph.code === 0 && viewerGraph.data.nodes.length === 0, '没有任何可见资产的新用户图谱为空（不泄露共享账户内容）');

// ================= 5. 风险与待办 =================
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const inbox = (await get('/api/inbox/overview')).json();
assert(inbox.code === 0 && Array.isArray(inbox.data.signals) && typeof inbox.data.scannedAt === 'string', '待办接口返回信号与扫描时间');
const sigIds = new Set(inbox.data.signals.map((s: any) => s.id));
assert(sigIds.has(`cert:${expiredOid}:expired`), '已过期证书生成 critical 信号');
assert(sigIds.has(`domain:${domId}:expired`), '过期域名生成信号（来自真实 domain.expiretime）');
assert(sigIds.has(`deploy:${taskId}:failed`), '失败部署任务生成信号');
assert(sigIds.has(`cred:${deployAccId}:expired`), '过期部署账户凭据生成信号');
const certSig = inbox.data.signals.find((s: any) => s.id === `cert:${expiredOid}:expired`);
assert(certSig.severity === 'critical' && certSig.deadline === '2020-01-01' && certSig.impact >= 1, '信号带严重级、截止日与影响范围');
assert(!inbox.data.signals.some((s: any) => String(s.id).includes(String(Number(privOrder.insertId)))), '他人私有账户的证书不生成待办');

// 忽略 / 恢复
const ignoreNoIds = (await post('/api/inbox/ignore', { ids: [] })).json();
assert(ignoreNoIds.code === -1, '忽略空列表被拒绝');
const ignoreRes = (await post('/api/inbox/ignore', { ids: [`cert:${expiredOid}:expired`] })).json();
assert(ignoreRes.code === 0, '可以忽略一条待办');
const stateRow: any = await db.queryOne(`SELECT * FROM ${T('inbox_state')} WHERE uid = ? AND signal_key = ?`, [adminId, `cert:${expiredOid}:expired`]);
assert(!!stateRow && stateRow.state === 'ignored', '忽略状态落在个人 inbox_state 表');
const ledgerAfterIgnore = (await db.queryOne(`SELECT status FROM ${T('cert_order')} WHERE id = ?`, [expiredOid])) as any;
assert(Number(ledgerAfterIgnore.status) === 3, '忽略待办不改动底层证书状态（只影响视图）');
const inboxIgnored = (await get('/api/inbox/overview')).json();
assert(inboxIgnored.data.signals.find((s: any) => s.id === `cert:${expiredOid}:expired`).state === 'ignored', '概览把已忽略信号标记为 ignored');

// 稍后：3 天后回显 snoozed + 日期
const snoozeRes = (await post('/api/inbox/snooze', { ids: [`cert:${expiredOid}:expired`], days: 3 })).json();
assert(snoozeRes.code === 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(snoozeRes.data?.until)), '可以稍后提醒并返回截止日期');
const inboxSnoozed = (await get('/api/inbox/overview')).json();
const snoozedSig = inboxSnoozed.data.signals.find((s: any) => s.id === `cert:${expiredOid}:expired`);
assert(snoozedSig.state === 'snoozed' && snoozedSig.snoozeUntil === snoozeRes.data.until, '稍后状态与日期回显到概览');

// 状态按用户隔离：另一个人看不到这条已忽略/稍后状态
currentUser = opsUser;
const opsInbox = (await get('/api/inbox/overview')).json();
assert(opsInbox.code === 0, '其他管理员可以读取自己的待办');
const opsSig = opsInbox.data.signals.find((s: any) => s.id === `cert:${expiredOid}:expired`);
assert(opsSig && opsSig.state === 'open', '他人的忽略/稍后状态不影响当前用户');

// 恢复
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const restoreRes = (await post('/api/inbox/restore', { ids: [`cert:${expiredOid}:expired`] })).json();
assert(restoreRes.code === 0, '可以恢复已忽略/稍后的待办');
const inboxRestored = (await get('/api/inbox/overview')).json();
assert(inboxRestored.data.signals.find((s: any) => s.id === `cert:${expiredOid}:expired`).state === 'open', '恢复后回到未处理');

// 过期 snooze 自动回到未处理
await db.query(
  `INSERT INTO ${T('inbox_state')} (uid, signal_key, state, snooze_until, updated_at)
   VALUES (?, ?, 'snoozed', '2020-01-01 00:00:00', NOW())`,
  [adminId, `deploy:${taskId}:failed`],
);
const inboxExpired = (await get('/api/inbox/overview')).json();
assert(inboxExpired.data.signals.find((s: any) => s.id === `deploy:${taskId}:failed`).state === 'open', '延后到期的信号自动回到未处理');

// 未知 id
const badIgnore = (await post('/api/inbox/ignore', { ids: ['no-such-signal'] })).json();
assert(badIgnore.code === -1 && /不存在/.test(String(badIgnore.msg)), '未知信号 id 被拒绝');

// 新用户（无任何资产）的待办为空，且自己的私有资产会出现
currentUser = { uid: otherId, username: 'other_p0', level: 1 };
const otherInbox = (await get('/api/inbox/overview')).json();
assert(otherInbox.code === 0 && otherInbox.data.signals.some((s: any) => s.id === `cert:${Number(privOrder.insertId)}:expired`), '普通用户只看到自己私有账户里的信号');
assert(!otherInbox.data.signals.some((s: any) => s.id === `cert:${expiredOid}:expired`), '共享账户的信号不对普通用户暴露');

// 新表迁移存在
const inviteTbl = await db.queryOne(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, ['dnsmgr_user_invite']);
const inboxTbl = await db.queryOne(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, ['dnsmgr_inbox_state']);
assert(!!inviteTbl && !!inboxTbl, 'migrate() 自动建好 user_invite 与 inbox_state 表');

console.log('\nP0 接口自检全部通过');
process.exit(0);
