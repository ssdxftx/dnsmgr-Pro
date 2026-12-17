// 可信设备自检：这张「30 天免动态码」的票，能不能在该失效的时候真的失效。
//
// 这块最容易出的错不是「签发失败」，而是：
//   · 票被复制到另一台机器还能用（没和 UA 绑定）
//   · 浏览器升级一次就把人踢出去（绑得太死）
//   · 撤销之后还活着（只标了页面不显示）
//   · 改密之后还活着（密码换了，能跳过动态码的票却留着）
// 所以断言围绕这四条。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-devices-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const D = await import('../src/lib/auth/devices.js');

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

const admin = await db.queryOne<any>(`SELECT id, username FROM ${T('user')} LIMIT 1`);
assert(admin && Number(admin.id) > 0, '安装后存在管理员账号');
const uid = Number(admin.id);
const strangerUid = uid + 9000;

const UA_MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_MAC_CHROME_NEXT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';
const UA_WIN_EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0';

// ================= 1. 表结构 =================

const cols = await db.query<any>(`PRAGMA table_info(${T('trusted_device')})`);
const names = cols.map((c) => String(c.name));
assert(names.includes('token_hash'), '库里存 token_hash');
assert(!names.includes('token'), '没有明文令牌列：这行记录就是一张能跳过二次验证的长期门票');

// ================= 2. UA 族 =================

assert(D.uaFamily(UA_MAC_CHROME) === D.uaFamily(UA_MAC_CHROME_NEXT), '浏览器小版本升级不算换设备');
assert(D.uaFamily(UA_MAC_CHROME) !== D.uaFamily(UA_WIN_EDGE), '换系统 / 换浏览器算换设备');
assert(D.uaFamily('') === '|', '空 UA 归到同一个族，不会因为缺头就永远失效');

// ================= 3. cookie 解析 =================

const fakeReq = (cookie: string) => ({ headers: { cookie } });
assert(D.readDeviceCookie(fakeReq('dnsmgr_device=abc123')) === 'abc123', '能从 cookie 头里取出设备令牌');
assert(D.readDeviceCookie(fakeReq('a=1; dnsmgr_device=abc123; b=2')) === 'abc123', '多个 cookie 混排也能取到');
assert(D.readDeviceCookie(fakeReq('other=1')) === '', '没有这张 cookie 时返回空串');
assert(D.readDeviceCookie(fakeReq('')) === '', '没有 cookie 头时不报错');

// ================= 4. 签发 =================

const d1 = await D.issue(uid, UA_MAC_CHROME, '203.0.113.10');
assert(d1.token.length >= 40, '令牌足够长（32 字节随机）');
assert(d1.id > 0, '签发后有行 id');
const rows1 = await db.query<any>(`SELECT token_hash, ua, ip, expires_at, revoked_at FROM ${T('trusted_device')} WHERE id = ?`, [d1.id]);
assert(rows1.length === 1, '库里落一行');
assert(String(rows1[0].token_hash).length === 64, '存的是 64 位 sha256');
assert(!String(rows1[0].token_hash).includes(d1.token), '库里不含明文令牌');
assert(!rows1[0].revoked_at, '新签发的没有撤销时间');

const exp = new Date(String(rows1[0].expires_at).replace(' ', 'T')).getTime();
const days = Math.round((exp - Date.now()) / 86400_000);
assert(days >= 29 && days <= 30, `有效期 30 天（实际 ${days}）`);

// ================= 5. 校验 =================

const v1 = await D.verify(uid, d1.token, UA_MAC_CHROME);
assert(v1.ok, '同一台机器 + 同一个浏览器 → 有效');
assert(v1.leftDays >= 29, '回传剩余天数，页面据此显示「还剩 N 天」');

const v2 = await D.verify(uid, d1.token, UA_MAC_CHROME_NEXT);
assert(v2.ok, '浏览器升级后仍然有效：升级不该被当成换设备');

const v3 = await D.verify(uid, d1.token, UA_WIN_EDGE);
assert(!v3.ok && v3.reason === 'ua_changed', '换到另一台机器 → 失效，票不能跟着复制走');

const v4 = await D.verify(uid, 'not-a-real-token', UA_MAC_CHROME);
assert(!v4.ok && v4.reason === 'not_found', '假令牌被拒');

const v5 = await D.verify(strangerUid, d1.token, UA_MAC_CHROME);
assert(!v5.ok && v5.reason === 'not_found', '别人的令牌在本账号名下无效（按 uid 查）');

const v6 = await D.verify(uid, '', UA_MAC_CHROME);
assert(!v6.ok && v6.reason === 'no_token', '没有令牌时不查库，直接拒绝');

// 过期
await db.query(`UPDATE ${T('trusted_device')} SET expires_at = ? WHERE id = ?`, ['2020-01-01 00:00:00', d1.id]);
const v7 = await D.verify(uid, d1.token, UA_MAC_CHROME);
assert(!v7.ok && v7.reason === 'expired', '过期后失效');
await db.query(`UPDATE ${T('trusted_device')} SET expires_at = ? WHERE id = ?`, ['2099-01-01 00:00:00', d1.id]);

// ================= 6. 列表 =================

const d2 = await D.issue(uid, UA_WIN_EDGE, '198.51.100.24');
let list = await D.list(uid, d2.token);
assert(list.length === 2, '两台设备都列出来');
const cur = list.find((x) => x.current);
assert(!!cur && cur.ip === '198.51.100.24', '当前这台按传入令牌标记，不靠猜');
assert(list.every((x) => !('token' in x) && !('token_hash' in x)), '列表不下发令牌或哈希');
assert(list.every((x) => typeof x.expiresAt === 'string' && x.expiresAt.length === 10), '带到期日（页面显示「到期 12-24」）');
assert(list.find((x) => x.ip === '203.0.113.10')!.name === 'macOS', '设备名只用 UA 能认出的系统，不编型号');
assert(list.every((x) => x.city === ''), '没有 GeoIP 就不填城市');

// 过期的不出现在列表里
await db.query(`UPDATE ${T('trusted_device')} SET expires_at = ? WHERE id = ?`, ['2020-01-01 00:00:00', d1.id]);
assert((await D.list(uid, d2.token)).length === 1, '过期的票不再出现在页面上');
await db.query(`UPDATE ${T('trusted_device')} SET expires_at = ? WHERE id = ?`, ['2099-01-01 00:00:00', d1.id]);

// ================= 7. 撤销 =================

const r1 = await D.revoke(uid, d1.id, d2.token);
assert(r1.ok && !r1.isCurrent, '撤销另一台成功，且不认为是当前这台');
const vAfter = await D.verify(uid, d1.token, UA_MAC_CHROME);
assert(!vAfter.ok && vAfter.reason === 'revoked', '撤销后立刻失效（不只是从列表里消失）');

const r2 = await D.revoke(uid, d1.id, '');
assert(r2.ok, '重复撤销是幂等的');
const r3 = await D.revoke(strangerUid, d2.id, '');
assert(!r3.ok, '撤别人的设备撤不掉（按 uid 校验归属）');

// 撤自己这台：允许，但会告诉调用方「撤的是当前这台」，好顺手清 cookie
const r4 = await D.revoke(uid, d2.id, d2.token);
assert(r4.ok && r4.isCurrent, '允许撤销自己这台，并回报 isCurrent');

// ================= 8. 全部撤销 =================

await D.issue(uid, UA_MAC_CHROME, '203.0.113.10');
await D.issue(uid, UA_WIN_EDGE, '198.51.100.24');
const n = await D.revokeAll(uid);
assert(n === 2, `全部撤销返回实际台数（实际 ${n}）`);
assert((await D.list(uid, '')).length === 0, '撤销后列表为空');
assert((await D.revokeAll(uid)) === 0, '再撤一次返回 0，不报错');

// ================= 9. 路由层 =================

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const personalRoutes = (await import('../src/routes/personal.js')).default;

const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x'), sign: { expiresIn: '1h' } });
let currentUser: any = { uid, username: 'admin', level: 2, jti: 'sid-dev', auth_type: 'session' };
let currentCookie = '';
app.decorate('authenticate', async (req: any) => {
  req.user = currentUser;
  if (currentCookie) req.headers.cookie = `dnsmgr_device=${encodeURIComponent(currentCookie)}`;
});
await app.register(personalRoutes);

const d3 = await D.issue(uid, UA_MAC_CHROME, '203.0.113.10');
currentCookie = d3.token;
const g1 = await app.inject({ method: 'GET', url: '/api/account/devices' });
assert(g1.statusCode === 200 && g1.json().code === 0, 'GET /api/account/devices 返回 200');
assert(g1.json().data.devices.length === 1, '接口返回 1 台');
assert(g1.json().data.devices[0].current === true, 'cookie 里那台被标成「这台」');
assert(!('token' in g1.json().data.devices[0]), '接口不下发令牌');

const del1 = await app.inject({ method: 'DELETE', url: `/api/account/devices/${d3.id}` });
assert(del1.json().code === 0, '撤销接口可用');
assert(del1.headers['set-cookie'] !== undefined, '撤的是当前这台时，响应里带 Set-Cookie 清掉它');
assert(String(del1.headers['set-cookie']).includes('Max-Age=0'), '清 cookie 用 Max-Age=0');

const g2 = await app.inject({ method: 'GET', url: '/api/account/devices' });
assert(g2.json().data.devices.length === 0, '撤销后列表为空');

const bad = await app.inject({ method: 'DELETE', url: '/api/account/devices/999999' });
assert(bad.json().code === -1, '撤不存在的设备返回业务错误，不抛 500');

// API Key 不能管设备
const keep = await D.issue(uid, UA_MAC_CHROME, '203.0.113.10');
currentUser = { uid, username: 'admin', level: 2, jti: `api:${uid}:1`, auth_type: 'api_key' };
const k1 = await app.inject({ method: 'DELETE', url: `/api/account/devices/${keep.id}` });
assert(k1.json().code === -1, 'API Key 不能撤销可信设备');
const k2 = await app.inject({ method: 'DELETE', url: '/api/account/devices' });
assert(k2.json().code === -1, 'API Key 不能一键撤销全部');
currentUser = { uid, username: 'admin', level: 2, jti: 'sid-dev', auth_type: 'session' };

const all = await app.inject({ method: 'DELETE', url: '/api/account/devices' });
assert(all.json().code === 0 && all.json().data.removed >= 1, '全部撤销接口可用并回报台数');

// ================= 10. 改密会清掉全部信任票 =================

const before = await D.issue(uid, UA_MAC_CHROME, '203.0.113.10');
assert((await D.verify(uid, before.token, UA_MAC_CHROME)).ok, '改密前这张票有效');
const pw = await app.inject({ method: 'POST', url: '/api/account/password', payload: { cur: 'password123', next: 'newpassword123' } });
assert(pw.json().code === 0, '改密成功');
const afterPw = await D.verify(uid, before.token, UA_MAC_CHROME);
assert(!afterPw.ok, '改密后信任票失效：密码换了，能跳过动态码的票不该留着');

await app.close();
console.log('\n可信设备自检全部通过。');
process.exit(0);
