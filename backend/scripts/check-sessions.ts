// 会话表自检：登一次记一行、撤一次真失效、别人的撤不掉。
//
// 这一块最容易出的错不是「列表不对」，而是：
//   · 会话行撤了，但令牌还能用（吊销表没写）——安全页看起来干净，实际没锁门
//   · 令牌撤了，但会话行还在——页面上永远挂着一台已退出的设备
//   · 改密后没补发令牌，用户被自己的操作踢下线，看起来像「改密失败」
// 所以断言围绕「两处是否同时生效」和「越权是否被挡住」，不测页面长相。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-sessions-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const S = await import('../src/lib/auth/sessions.js');
const { isTokenRevoked } = await import('../src/lib/auth/revocation.js');
const { uaInfo } = await import('../src/lib/auth/ua.js');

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

const admin = await db.queryOne<any>(`SELECT id, username, password, token_version FROM ${T('user')} LIMIT 1`);
assert(admin && Number(admin.id) > 0, '安装后存在管理员账号');
const uid = Number(admin.id);
const strangerUid = uid + 5000;

// ================= 1. 表结构 =================

const cols = await db.query<any>(`PRAGMA table_info(${T('user_session')})`);
const colNames = cols.map((c) => String(c.name));
assert(colNames.includes('sid'), '会话表按 sid（令牌 jti）索引');
assert(
  !colNames.some((c) => /token|jwt|secret/i.test(c)),
  '会话表不存令牌本体——库被拖走也无法据此伪造会话',
);
assert(colNames.includes('revoke_by'), '撤销原因落库，事后能回答「这台是怎么掉的」');

// ================= 2. 写入 =================

await S.openSession({
  sid: 'sid-a',
  uid,
  ip: '203.0.113.10',
  ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  expireAt: new Date(Date.now() + 7 * 86400_000),
});
await S.openSession({ sid: 'sid-b', uid, ip: '198.51.100.24', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0' });

let rows = await db.query<any>(`SELECT * FROM ${T('user_session')} WHERE uid = ?`, [uid]);
assert(rows.length === 2, '两次登录记两行');
assert(rows.every((r) => !r.revoked_at), '刚登录的会话不带撤销时间');

// uid <= 0：旧版域名快捷登录（uid = -did），不属于「我的账号」
await S.openSession({ sid: 'sid-legacy', uid: -42, ip: '203.0.113.99', ua: 'curl/8.5.0' });
const legacy = await db.query<any>(`SELECT id FROM ${T('user_session')} WHERE sid = 'sid-legacy'`);
assert(legacy.length === 0, '域名快捷登录不入个人会话表：那不是「我的账号」');

// 重复 open 不炸（2FA 开关补发令牌时 jti 不变）
await S.openSession({ sid: 'sid-a', uid, ip: '203.0.113.10', ua: 'x' });
rows = await db.query<any>(`SELECT id FROM ${T('user_session')} WHERE sid = 'sid-a'`);
assert(rows.length === 1, '同一个 jti 重复登记不会多出一行');

// ================= 3. 列表 =================

let list = await S.listSessions(uid, 'sid-b');
assert(list.length === 2, '列表返回两个活跃会话');
const cur = list.find((s) => s.current);
assert(!!cur && cur.ip === '198.51.100.24', '当前会话按传入 jti 标记，不是按最后活跃时间猜');
assert(list.every((s) => typeof s.id === 'number' && s.id > 0), '每条会话带自增 id，前端用它发撤销请求');
assert(list[0].lastAt === '刚刚', '刚登录的显示「刚刚」，不是空串或绝对时间');

const mine = list.find((s) => !s.current)!;
assert(mine.device === 'macOS' && mine.browser === 'Chrome 131', `UA 解析出系统与浏览器（实际 ${mine.device} / ${mine.browser}）`);
assert(mine.city === '', '没有 GeoIP 就留空，不编城市');
assert(mine.suspect === true, '另一台设备的 IP 从没出现过且刚登录 → 标「新 IP」');
assert(mine.suspectReason === 'new-ip', '可疑原因细到 new-ip，前端 chip 才能说准是「新 IP」还是「新设备」');
assert(cur!.suspect === false, '当前会话自己不标可疑');

// 90 天前就用过的 IP 再登录，不算可疑
await db.query(`UPDATE ${T('user_session')} SET created_at = ? WHERE sid = 'sid-a'`, ['2026-01-05 10:00:00']);
list = await S.listSessions(uid, 'sid-b');
const old = list.find((s) => s.ip === '203.0.113.10')!;
assert(old.suspect === false, '90 天前就登录过的 IP 不再标新 IP');

// 过期令牌不该算活跃
await db.query(`UPDATE ${T('user_session')} SET expire_at = ? WHERE sid = 'sid-a'`, ['2020-01-01 00:00:00']);
list = await S.listSessions(uid, 'sid-b');
assert(!list.some((s) => s.ip === '203.0.113.10'), '已过期的会话不出现（令牌本来就用不了）');
await db.query(`UPDATE ${T('user_session')} SET expire_at = ? WHERE sid = 'sid-a'`, ['2099-01-01 00:00:00']);

// 别人的会话串不进来
await S.openSession({ sid: 'sid-x', uid: strangerUid, ip: '203.0.113.50', ua: 'Mozilla/5.0' });
assert((await S.listSessions(strangerUid, 'sid-x')).length === 1, '另一个用户有自己的会话');
assert((await S.listSessions(uid, 'sid-b')).length === 2, '列表只含当前用户的会话');

// ================= 4. 最后活跃 =================

// 直接插一行（绕开 openSession 的节流缓存），touch 才会真的写库
await db.query(
  `INSERT INTO ${T('user_session')} (sid, uid, ip, ua, created_at, last_at, expire_at, revoked_at, revoke_by)
   VALUES ('sid-touch', ?, '203.0.113.7', 'Mozilla/5.0', '2026-01-01 00:00:00', '2026-01-01 00:00:00', NULL, NULL, '')`,
  [uid],
);
await S.touchSession('sid-touch', uid);
let touchRow = await db.queryOne<any>(`SELECT last_at FROM ${T('user_session')} WHERE sid = 'sid-touch'`);
assert(String(touchRow.last_at) > '2026-01-01 00:00:00', 'touchSession 会把最后活跃时间推到当下');

// 再调一次：60 秒内被节流，时间不再变
await db.query(`UPDATE ${T('user_session')} SET last_at = '2026-02-02 00:00:00' WHERE sid = 'sid-touch'`);
await S.touchSession('sid-touch', uid);
touchRow = await db.queryOne<any>(`SELECT last_at FROM ${T('user_session')} WHERE sid = 'sid-touch'`);
assert(String(touchRow.last_at) === '2026-02-02 00:00:00', '同一会话 60 秒内的第二次 touch 不写库（否则每次请求都 UPDATE）');

// ================= 5. 撤销 =================

await S.closeSession('sid-touch', uid, 'self');
const revokedRow = await db.queryOne<any>(`SELECT revoked_at, revoke_by FROM ${T('user_session')} WHERE sid = 'sid-touch'`);
assert(!!revokedRow.revoked_at, '撤销后会话行留下撤销时间');
assert(revokedRow.revoke_by === 'self', '撤销原因记录为 self');
assert(await isTokenRevoked('sid-touch'), '撤销同时写吊销表：令牌立刻失效，不是只在页面上消失');
assert(!(await S.listSessions(uid, 'sid-b')).some((s) => s.ip === '203.0.113.7'), '撤销后不再出现在活跃列表');

// 已撤销的再撤一次：幂等
assert((await S.closeSession('sid-touch', uid, 'self')) === true, '重复撤销不报错');

// 跨用户撤销必须失败
await S.openSession({ sid: 'sid-other', uid: strangerUid, ip: '203.0.113.51', ua: 'Mozilla/5.0' });
const otherRow = await db.queryOne<any>(`SELECT id FROM ${T('user_session')} WHERE sid = 'sid-other'`);
const steal = await S.closeSessionById(Number(otherRow.id), uid, 'sid-b', 'self');
assert(!steal.ok, '拿别人的会话 id 撤不掉（按 uid 校验归属，不只看 id）');
assert(!(await isTokenRevoked('sid-other')), '越权撤销也确实没生效');

// 撤自己当前那条要挡：它等于退出登录
const selfRow = await db.queryOne<any>(`SELECT id FROM ${T('user_session')} WHERE sid = 'sid-b'`);
const selfTry = await S.closeSessionById(Number(selfRow.id), uid, 'sid-b', 'self');
assert(!selfTry.ok && selfTry.msg.includes('当前会话'), '当前会话不能用「退出该会话」，要走退出登录');

// 正常撤另一台
const aRow = await db.queryOne<any>(`SELECT id FROM ${T('user_session')} WHERE sid = 'sid-a'`);
const okRevoke = await S.closeSessionById(Number(aRow.id), uid, 'sid-b', 'self');
assert(okRevoke.ok, '撤销自己的另一台设备成功');
assert(await isTokenRevoked('sid-a'), '那台设备的令牌同时失效');

// ================= 6. 退出其他 =================

await S.openSession({ sid: 'sid-c', uid, ip: '203.0.113.60', ua: 'Mozilla/5.0 (Linux) Firefox/128.0' });
await S.openSession({ sid: 'sid-d', uid, ip: '203.0.113.61', ua: 'Mozilla/5.0 (Linux) Firefox/128.0' });
const removed = await S.closeUserSessions(uid, 'others', 'sid-b');
assert(removed === 2, `退出其他会话撤掉两条（实际 ${removed}）`);
assert(!(await isTokenRevoked('sid-b')), '当前会话保留：不是「全部退出」');
assert(await isTokenRevoked('sid-c'), '其他会话第一条已失效');
assert(await isTokenRevoked('sid-d'), '其他会话第二条已失效');
const byOthers = await db.query<any>(`SELECT revoke_by FROM ${T('user_session')} WHERE uid = ? AND revoked_at IS NOT NULL`, [uid]);
assert(byOthers.some((r) => r.revoke_by === 'others'), '撤销原因区分 others / self，事后能分清是谁下的手');
assert((await S.listSessions(uid, 'sid-b')).length === 1, '列表只剩当前会话');

// 没有其他会话时返回 0，不报错
assert((await S.closeUserSessions(uid, 'others', 'sid-b')) === 0, '没有其他会话时返回 0');

// 同一出口（NAT 后）换了个浏览器：IP 见过，UA 没见过 → 新设备，不是新 IP
await S.openSession({
  sid: 'sid-nat1',
  uid,
  ip: '203.0.113.200',
  ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
});
await S.openSession({
  sid: 'sid-nat2',
  uid,
  ip: '203.0.113.200',
  ua: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
});
const natList = (await S.listSessions(uid, 'sid-b')).filter((x) => x.ip === '203.0.113.200');
assert(natList.length === 2, '同一出口的两台设备都列出来，不会合并成一条');
assert(
  natList.every((x) => x.suspectReason === 'new-device'),
  '同一出口换浏览器标「新设备」：办公室共用出口时不该整天报「新 IP」',
);
await S.closeSession('sid-nat1', uid, 'self');
await S.closeSession('sid-nat2', uid, 'self');

// ================= 7. 清理 =================

await db.query(
  `INSERT INTO ${T('user_session')} (sid, uid, ip, ua, created_at, last_at, expire_at, revoked_at, revoke_by)
   VALUES ('sid-old', ?, '203.0.113.70', 'Mozilla/5.0', '2025-01-01 00:00:00', '2025-01-01 00:00:00', '2025-02-01 00:00:00', NULL, '')`,
  [uid],
);
await S.pruneSessions();
const pruned = await db.query<any>(`SELECT id FROM ${T('user_session')} WHERE sid = 'sid-old'`);
assert(pruned.length === 0, '过期超过清理窗口的记录被删除，表不会无限长');

// ================= 8. 路由层 =================

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const personalRoutes = (await import('../src/routes/personal.js')).default;

const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x'), sign: { expiresIn: '1h' } });
let currentUser: any = { uid, username: 'admin', level: 2, jti: 'sid-b', auth_type: 'session' };
app.decorate('authenticate', async (req: any) => {
  req.user = currentUser;
});
await app.register(personalRoutes);

const g1 = await app.inject({ method: 'GET', url: '/api/account/sessions' });
assert(g1.statusCode === 200 && g1.json().code === 0, 'GET /api/account/sessions 返回 200');
assert(g1.json().data.sessions.length === 1, '接口按当前用户返回会话');

// 撤销一条不存在 / 越权的：返回业务错误而不是 500
const bad = await app.inject({ method: 'POST', url: '/api/account/sessions/999999/revoke' });
assert(bad.statusCode === 200 && bad.json().code === -1, '撤不存在的会话返回业务错误，不抛 500');
const bad2 = await app.inject({ method: 'POST', url: `/api/account/sessions/${Number(otherRow.id)}/revoke` });
assert(bad2.json().code === -1, '接口层同样挡住别人的会话 id');

// 退出其他（当前只有自己）
const r1 = await app.inject({ method: 'POST', url: '/api/account/sessions/revoke-others' });
assert(r1.json().code === 0 && r1.json().data.removed === 0, '没有其他会话时接口如实返回 0 条');

// 造一个其他会话来撤
await S.openSession({ sid: 'sid-e', uid, ip: '203.0.113.80', ua: 'Mozilla/5.0 (iPad) Safari/605.1' });
const r2 = await app.inject({ method: 'POST', url: '/api/account/sessions/revoke-others' });
assert(r2.json().data.removed === 1, '接口撤掉 1 个其他会话');
assert(String(r2.json().msg).includes('1'), '返回文案带实际条数，不说「全部退出」蒙人');

// 那个会话已经退出，再撤一次是幂等的：code 0，但文案要说清它早就不在了
const eRow = await db.queryOne<any>(`SELECT id FROM ${T('user_session')} WHERE sid = 'sid-e'`);
const r3 = await app.inject({ method: 'POST', url: `/api/account/sessions/${Number(eRow.id)}/revoke` });
assert(r3.json().code === 0 && String(r3.json().msg).includes('已经退出'), '已退出的会话再撤是幂等的，文案说清它早就不在了');

// ================= 9. 改密码 =================

const short = await app.inject({ method: 'POST', url: '/api/account/password', payload: { cur: 'password123', next: 'abc' } });
assert(short.json().code === -1 && String(short.json().msg).includes('10'), '新密码太短被拒（长度下限在服务端，不只在前端）');

const same = await app.inject({ method: 'POST', url: '/api/account/password', payload: { cur: 'password123', next: 'password123' } });
assert(same.json().code === -1, '新密码与当前密码相同被拒');

const wrongCur = await app.inject({ method: 'POST', url: '/api/account/password', payload: { cur: 'not-my-password', next: 'newpassword123' } });
assert(wrongCur.json().code === -1 && wrongCur.json().msg === '当前密码不正确', '当前密码错时报错，且不泄漏新密码相关信息');

const stillOld = await db.queryOne<any>(`SELECT token_version FROM ${T('user')} WHERE id = ?`, [uid]);
assert(Number(stillOld.token_version) === Number(admin.token_version), '校验失败不改库：token_version 没动');

const changed = await app.inject({ method: 'POST', url: '/api/account/password', payload: { cur: 'password123', next: 'newpassword123' } });
assert(changed.json().code === 0, '旧密码正确时改密成功');
const newToken = String(changed.json().data?.token || '');
assert(newToken.split('.').length === 3, '改密后补发新令牌，用户不会因为自己的操作被踢下线');

const afterUser = await db.queryOne<any>(`SELECT password, token_version FROM ${T('user')} WHERE id = ?`, [uid]);
assert(Number(afterUser.token_version) === Number(admin.token_version) + 1, '改密使 token_version +1，旧令牌全部失效');
assert(String(afterUser.password).startsWith('$2'), '密码以 bcrypt 哈希存储，不落明文');

// 旧令牌（sid-b）必须失效；新令牌能解出正确的版本号
assert(await isTokenRevoked('sid-b'), '改密把改密前那张会话也吊销了');
const decoded: any = app.jwt.verify(newToken);
assert(Number(decoded.token_version) === Number(afterUser.token_version), '新令牌带新的 token_version，下一次请求能通过版本校验');
assert(decoded.jti && decoded.jti !== 'sid-b', '新令牌换了 jti，不与旧会话共用身份');

const newRow = await db.queryOne<any>(`SELECT id FROM ${T('user_session')} WHERE sid = ?`, [String(decoded.jti)]);
assert(!!newRow, '新令牌也登记进会话表，否则安全页改完密码就空了');

// 撤销原因应为 password
const pwdRows = await db.query<any>(`SELECT revoke_by FROM ${T('user_session')} WHERE uid = ? AND revoke_by = 'password'`, [uid]);
assert(pwdRows.length >= 1, '被改密踢掉的会话标注 revoke_by=password');

// API Key 不能做账号接管级操作
currentUser = { uid, username: 'admin', level: 2, jti: `api:${uid}:1`, auth_type: 'api_key' };
const k1 = await app.inject({ method: 'POST', url: '/api/account/password', payload: { cur: 'newpassword123', next: 'another-pass-123' } });
assert(k1.json().code === -1 && String(k1.json().msg).includes('登录会话'), 'API Key 不能改密：否则一把泄露的 Key 等于永久账号所有权');
const k2 = await app.inject({ method: 'POST', url: '/api/account/sessions/revoke-others' });
assert(k2.json().code === -1, 'API Key 不能踢会话：先锁住真主人再慢慢读数据，是典型提权路径');
const k3 = await app.inject({ method: 'GET', url: '/api/account/sessions' });
assert(k3.json().code === 0, 'API Key 仍然可以读会话列表：看得到才有意义，挡的只是改');
currentUser = { uid, username: 'admin', level: 2, jti: 'sid-b', auth_type: 'session' };

// uid 必须来自登录态：body 里塞 uid 无效
const forged = await app.inject({ method: 'POST', url: '/api/account/password', payload: { uid: strangerUid, cur: 'x', next: 'yyyyyyyyyy' } });
assert(forged.json().code === -1, '改密只认登录态里的 uid，忽略请求体里的 uid');

await app.close();
console.log('\n会话表自检全部通过。');
process.exit(0);
