// 恢复码自检：生成的那 10 个码是不是真能用、用过的还能不能用第二次。
//
// 这块最容易出的错不是「生成失败」，而是：
//   · 库里存了明文（等于把凭据和密码库放在一起）
//   · 用过的码还能再用（一次性只写在文案里）
//   · 重新生成之后旧码还活着（用户以为换了新的，其实旧的也能进）
//   · 6 位动态码被误判成恢复码，或者反过来
// 所以断言围绕这四条，不测页面长相。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-recovery-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const R = await import('../src/lib/auth/recovery.js');
const { buildAccountSecurity } = await import('../src/lib/account/security.js');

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

const admin = await db.queryOne<any>(`SELECT id, username, level, is_super FROM ${T('user')} LIMIT 1`);
assert(admin && Number(admin.id) > 0, '安装后存在管理员账号');
const uid = Number(admin.id);
const otherUid = uid + 7000;

// ================= 1. 表结构 =================

const cols = await db.query<any>(`PRAGMA table_info(${T('recovery_code')})`);
const names = cols.map((c) => String(c.name));
assert(names.includes('code_hash'), '库里存的是 code_hash');
assert(!names.includes('code'), '没有明文列：这 10 行是登录凭据，不该能直接抄走');

// ================= 2. 形状与归一化 =================

assert(R.CODE_COUNT === 10, '一批 10 个');
assert(R.isRecoveryCode('ABCDE-FGHJK'), '10 位 Base32 认作恢复码');
assert(!R.isRecoveryCode('123456'), '6 位动态码不会被误判成恢复码');
assert(!R.isRecoveryCode('ABCDE'), '长度不对的不认');
assert(!R.isRecoveryCode('ABCDE-FGHJKL'), '11 位不认（多打一位要被挡在格式这一层）');

assert(R.normalizeRecoveryCode('abcde-fghjk') === 'ABCDEFGHJK', '小写与横线被吃掉');
assert(R.normalizeRecoveryCode('ABCDE FGHJK') === 'ABCDEFGHJK', '空格被吃掉');
assert(R.normalizeRecoveryCode('O1IL-23456') === '011123456', 'O→0、I/L→1：手抄时最容易混的三个字符');

// ================= 3. 生成 =================

const first = await R.regenerate(uid);
assert(first.length === 10, '生成了 10 个码');
assert(new Set(first.map((c) => c.toUpperCase())).size === 10, '10 个码互不相同');
assert(
  first.every((c) => /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/.test(c)),
  '格式统一为 XXXXX-XXXXX，且不含 I / L / O / U',
);

const rows = await db.query<any>(`SELECT code_hash, used_at, created_at FROM ${T('recovery_code')} WHERE uid = ?`, [uid]);
assert(rows.length === 10, '库里落 10 行');
assert(rows.every((r) => String(r.code_hash).length === 64), '每行是 64 位 sha256');
assert(
  rows.every((r) => !first.some((c) => String(r.code_hash).includes(c.replace('-', '')))),
  '库里任何一行都不含明文（不是「存了明文再哈希」）',
);
assert(rows.every((r) => !r.used_at), '新生成的一批都是未使用');

let st = await R.readStatus(uid);
assert(st.status.total === 10 && st.status.remaining === 10, '状态：10 条全可用');
assert(st.status.used === 0, '已用 0');
assert(st.status.warn === false, '剩 10 条时不提醒');
assert(st.items.length === 10 && st.items.every((i) => !i.used), '列表是状态而不是码本身');
assert(!!st.status.generatedAt, '带生成时间（用来回答「这批是什么时候的」）');

// ================= 4. 核销 =================

const code1 = first[0];
const c1 = await R.consume(uid, code1);
assert(c1.ok, '正确的恢复码可以用');
assert(c1.remaining === 9, `用掉一条后剩 9（实际 ${c1.remaining}）`);

const c1again = await R.consume(uid, code1);
assert(!c1again.ok && c1again.reason === 'code_used', '同一个码不能用第二次（一次性不能只写在文案里）');

const c2 = await R.consume(uid, first[1].toLowerCase());
assert(c2.ok, '小写输入也能用：手抄不会严格照着大写');
assert(c2.remaining === 8, '剩 8');

const bad = await R.consume(uid, 'ZZZZZ-ZZZZZ');
assert(!bad.ok && bad.reason === 'bad_code', '错码被拒，且理由是可区分的 bad_code');
const badFmt = await R.consume(uid, '123');
assert(!badFmt.ok && badFmt.reason === 'bad_format', '格式不对单独一个理由（不消耗失败次数也要能说清）');

st = await R.readStatus(uid);
assert(st.status.remaining === 8 && st.status.used === 2, '状态跟着走：用 2 剩 8');
assert(st.items.filter((i) => i.used).length === 2, '列表里能看出哪一条被用过');
assert(!!st.status.lastUsedAt, '带最近使用时间');

// 跨用户：别人的码在本账号名下无效
const code3 = first[2];
const cross = await R.consume(otherUid, code3);
assert(!cross.ok && cross.reason === 'no_codes', '另一个账号没有码时明确说 no_codes，不是「码错了」');

// ================= 5. 重新生成 =================

const second = await R.regenerate(uid);
assert(second.length === 10, '重新生成也是 10 个');
assert(!second.some((c) => first.includes(c)), '新一批与旧一批没有交集');
const oldGone = await R.consume(uid, first[3]);
assert(!oldGone.ok, '旧批次的码立刻失效（先删后插，不存在「旧码还能用」的窗口）');
const newOk = await R.consume(uid, second[0]);
assert(newOk.ok && newOk.remaining === 9, '新批次的码可以用');

// ================= 6. 全部作废 =================

const removed = await R.revokeAll(uid);
assert(removed === 9, `作废时报出未使用的条数（实际 ${removed}）`);
st = await R.readStatus(uid);
assert(st.status.total === 0 && st.status.remaining === 0, '作废后一条不剩');
const afterRevoke = await R.consume(uid, second[1]);
assert(!afterRevoke.ok && afterRevoke.reason === 'no_codes', '作废后旧码进不来');

// ================= 7. 只剩 2 条时提醒 =================

const third = await R.regenerate(uid);
for (const c of third.slice(0, 8)) await R.consume(uid, c);
st = await R.readStatus(uid);
assert(st.status.remaining === 2 && st.status.warn === true, '剩 2 条时进入提醒状态');
await R.consume(uid, third[8]);
st = await R.readStatus(uid);
assert(st.status.remaining === 1 && st.status.warn === true, '剩 1 条仍然提醒');
await R.consume(uid, third[9]);
st = await R.readStatus(uid);
assert(st.status.remaining === 0 && st.status.warn === false, '用完不再显示「剩 2 条」式提醒，改为明确用完');
assert(st.status.used === 10, '已用 10 条，状态自洽');

// ================= 8. 安全页 =================

const fourth = await R.regenerate(uid);
assert(fourth.length === 10, '为安全页再生成一批');
// 安全页只在「开过二次验证」时才回恢复码状态，这里先把开关置上
await db.query(`UPDATE ${T('user')} SET totp_open = 1 WHERE id = ?`, [uid]);
const page = await buildAccountSecurity({ uid, jti: 'sid-test', username: admin.username, level: 2 });
assert(!!page, '安全页数据能取到');
assert(page.codes.length === 10, '安全页拿到 10 条状态');
assert((page.codes as any[]).every((c) => !('code' in c)), '安全页不下发码本身');
assert(page.recovery?.remaining === 10, '安全页带回剩余条数');
assert(
  !String(page.unavailable.codes || '').includes('还没有表'),
  '不可用说明里不再说「没有这张表」——它已经有了',
);

// 没开 TOTP 时不给恢复码状态：登录流程根本不会问第二个问题
await db.query(`UPDATE ${T('user')} SET totp_open = 0 WHERE id = ?`, [uid]);
const pageOff = await buildAccountSecurity({ uid, jti: 'sid-test', username: admin.username, level: 2 });
assert(pageOff?.recovery === null, '没开二次验证时不给恢复码状态（生成了也没地方用）');
await db.query(`UPDATE ${T('user')} SET totp_open = 1 WHERE id = ?`, [uid]);

// ================= 9. 路由层 =================

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const personalRoutes = (await import('../src/routes/personal.js')).default;

const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x'), sign: { expiresIn: '1h' } });
let currentUser: any = { uid, username: 'admin', level: 2, jti: 'sid-recovery', auth_type: 'session' };
app.decorate('authenticate', async (req: any) => {
  req.user = currentUser;
});
await app.register(personalRoutes);

const g1 = await app.inject({ method: 'GET', url: '/api/account/recovery-codes' });
assert(g1.statusCode === 200 && g1.json().code === 0, 'GET /api/account/recovery-codes 返回 200');
assert(g1.json().data.remaining === 10, '接口返回剩余条数');
assert(!('codes' in g1.json().data) || !Array.isArray(g1.json().data.codes), '读接口不返回码本身');

const p1 = await app.inject({ method: 'POST', url: '/api/account/recovery-codes' });
const issued: string[] = p1.json().data?.codes || [];
assert(p1.json().code === 0 && issued.length === 10, '生成接口一次性返回 10 个明文码');
assert(issued.every((c) => R.isRecoveryCode(c)), '返回的码都能通过格式校验');

const p2 = await app.inject({ method: 'POST', url: '/api/account/recovery-codes' });
assert(p2.json().code === 0, '再生成一批也正常');
assert(!(p2.json().data.codes as string[]).some((c) => issued.includes(c)), '旧码被替换，不是叠加成 20 个');
const usedOld = await R.consume(uid, issued[0]);
assert(!usedOld.ok, '接口层的「重新生成」同样让旧码立刻失效');

// API Key 不能生成：恢复码是绕过动态码的长期凭据
currentUser = { uid, username: 'admin', level: 2, jti: `api:${uid}:1`, auth_type: 'api_key' };
const k1 = await app.inject({ method: 'POST', url: '/api/account/recovery-codes' });
assert(k1.json().code === -1 && String(k1.json().msg).includes('登录会话'), 'API Key 不能生成恢复码：那等于给自己装一道永久后门');
const k2 = await app.inject({ method: 'DELETE', url: '/api/account/recovery-codes' });
assert(k2.json().code === -1, 'API Key 也不能作废：不给它破坏备用入口的能力');
const k3 = await app.inject({ method: 'GET', url: '/api/account/recovery-codes' });
assert(k3.json().code === 0, 'API Key 仍可读状态：看得到才有意义');
currentUser = { uid, username: 'admin', level: 2, jti: 'sid-recovery', auth_type: 'session' };

// 没开二次验证时拒绝生成
await db.query(`UPDATE ${T('user')} SET totp_open = 0 WHERE id = ?`, [uid]);
const p3 = await app.inject({ method: 'POST', url: '/api/account/recovery-codes' });
assert(p3.json().code === -1 && String(p3.json().msg).includes('二次验证'), '没开二次验证时拒绝生成，并说清先做什么');
await db.query(`UPDATE ${T('user')} SET totp_open = 1 WHERE id = ?`, [uid]);

const d1 = await app.inject({ method: 'DELETE', url: '/api/account/recovery-codes' });
assert(d1.json().code === 0, '作废接口可用');
const afterDel = await app.inject({ method: 'GET', url: '/api/account/recovery-codes' });
assert(afterDel.json().data.total === 0, '作废后状态归零');

await app.close();
console.log('\n恢复码自检全部通过。');
process.exit(0);
