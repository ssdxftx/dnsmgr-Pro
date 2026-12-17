// 二次验证绑定/关闭自检。
//
// 前端这一块以前是「看起来能用」：二维码是画出来的假码，密钥写死成
// JBSW Y3DP EHPK 3PXP，绑定时只提交一个 6 位码。真实后端要求的是
//   action=generate → {secret, bind_token}
//   action=bind     → {bind_token, password, code[, current_code]}
//   action=close    → {password, current_code}
// 三个环节各自有一处容易漏掉的地方：
//   · 密钥必须由服务端生成并签进 bind_token，客户端自选 secret 等于让 2FA 可预测
//   · 绑定/关闭都会让 token_version 自增，必须给当前会话补发令牌，否则用户被踢下线
//   · 关闭后恢复码必须一并作废，否则重新开启时，当初打印出来的纸还能绕过新验证器
// 断言针对这三条，外加「没密码不能动」「同一个码不能用两次」。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-totp-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
// 绑定会把 totp_secret 加密入库；真实启动流程会加载 sys_key，这里用独立根密钥
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { generateCode } = await import('../src/lib/totp.js');
const R = await import('../src/lib/auth/recovery.js');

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

// ================= 1. 生成密钥 =================

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const authRoutes = (await import('../src/routes/auth.js')).default;

const SECRET_KEY = 'test-secret-'.padEnd(40, 'x');
const app = Fastify();
await app.register(jwt, { secret: SECRET_KEY, sign: { expiresIn: '1h' } });
let currentUser: any = { uid, username: 'admin', level: 2, jti: 'sid-totp', auth_type: 'session' };
app.decorate('authenticate', async (req: any) => {
  req.user = { ...currentUser };
});
await app.register(authRoutes);

const post = (payload: any) =>
  app.inject({ method: 'POST', url: '/api/auth/totp-config', payload });

const gen1 = await post({ action: 'generate' });
const g1 = gen1.json();
assert(g1.code === 0, 'generate 返回成功');
assert(/^[A-Z2-7]{16,}$/.test(String(g1.data?.secret || '')), '密钥是 Base32（可抄进验证器）');
assert(!!g1.data?.bind_token, '同时下发一次性 bind_token');
assert(String(g1.data?.qrcode || '').startsWith('otpauth://totp/'), '二维码内容是标准 otpauth URI，不是图片也不是空串');
assert(String(g1.data?.qrcode).includes(`secret=${g1.data.secret}`), '二维码里的密钥与「手动输入」那一栏是同一把');

const gen2 = await post({ action: 'generate' });
assert(gen2.json().data.secret !== g1.data.secret, '每次「启用」都换一把新密钥');
const secret = String(g1.data.secret);
const bindToken = String(g1.data.bind_token);

// ================= 2. 客户端不能自选密钥 =================

const forged = await post({
  action: 'bind',
  code: generateCode('AAAAAAAAAAAAAAAA'),
  password: 'password123',
  bind_token: bindToken,
  secret: 'AAAAAAAAAAAAAAAA',
});
assert(forged.json().code === -1, '回传的 secret 与服务端下发的不一致时拒绝');

// ================= 3. 绑定必须有密码 =================

const noPwd = await post({ action: 'bind', code: generateCode(secret), bind_token: bindToken });
assert(noPwd.json().code === -1 && String(noPwd.json().msg).includes('密码'), '缺密码时拒绝，并明说要密码');

const badPwd = await post({ action: 'bind', code: generateCode(secret), bind_token: bindToken, password: 'wrong-password' });
assert(badPwd.json().code === -1 && String(badPwd.json().msg).includes('密码错误'), '密码不对时拒绝');

// 没有 bind_token 也不能绑：客户端自选密钥的口子
const noToken = await post({ action: 'bind', code: generateCode(secret), password: 'password123' });
assert(noToken.json().code === -1 && String(noToken.json().msg).includes('密钥'), '没有 bind_token 时拒绝');

// ================= 4. 绑定成功 =================

const code = generateCode(secret);
const bind = await post({ action: 'bind', code, password: 'password123', bind_token: bindToken });
const b = bind.json();
if (b.code !== 0) console.error('bind 返回：', JSON.stringify(b));
assert(b.code === 0, `绑定成功（${b.msg}）`);
assert(!!b.data?.token, '绑定后补发当前会话令牌');
assert(!!(app as any).jwt.verify(b.data.token), '补发的令牌能验签');

const row: any = await db.queryOne(`SELECT totp_open, totp_secret, token_version FROM ${T('user')} WHERE id = ?`, [uid]);
assert(Number(row.totp_open) === 1, '库里 totp_open = 1');
assert(String(row.totp_secret || '') !== secret, '库里存的不是明文密钥');
assert(Number(row.token_version) >= 1, 'token_version 自增（旧令牌全部失效）');
const decoded: any = (app as any).jwt.verify(String(b.data.token));
const oldTokenVersion = Number(decoded.token_version);
assert(oldTokenVersion === Number(row.token_version), `补发的令牌带的是新版本号（token=${oldTokenVersion} db=${row.token_version}）`);

// 同一个动态码不能用第二次
const replay = await post({ action: 'bind', code, password: 'password123', bind_token: bindToken });
assert(replay.json().code === -1, '同一个动态码不能重复用于绑定');

// ================= 5. 关闭必须有当前动态码 =================

const closeNoPwd = await post({ action: 'close' });
assert(closeNoPwd.json().code === -1 && String(closeNoPwd.json().msg).includes('密码'), '关闭时也要求密码');

const closeNoCode = await post({ action: 'close', password: 'password123' });
assert(closeNoCode.json().code === -1 && String(closeNoCode.json().msg).includes('动态口令'), '已有 2FA 时关闭必须再验一次当前动态码');

// ================= 6. 关闭后恢复码一并作废 =================

// 先造一批恢复码：此时 2FA 是开着的
const codesRes = await app.inject({ method: 'POST', url: '/api/account/recovery-codes' });
// personalRoutes 没注册，这里直接调库，等价于用户点「生成 10 个」
const issued = await R.regenerate(uid);
assert(issued.length === 10, '开启状态下生成 10 个恢复码');
let st = await R.readStatus(uid);
assert(st.status.remaining === 10, '库里确实有 10 条可用');

// 绑定刚用掉当前窗口的码，防重放会拒绝同一串；取下一窗口（±1 内合法）
const close = await post({ action: 'close', password: 'password123', current_code: generateCode(secret, Date.now() + 30_000) });
const c = close.json();
assert(c.code === 0, `关闭成功（${c.msg}）`);
assert(!!c.data?.token, '关闭后同样补发令牌');
const afterClose: any = await db.queryOne(`SELECT totp_open FROM ${T('user')} WHERE id = ?`, [uid]);
assert(Number(afterClose.totp_open) === 0, '库里 totp_open = 0');

st = await R.readStatus(uid);
assert(st.status.total === 0, '关闭后恢复码清零——重新开启时，旧纸上那 10 个码不能复活');
const leftover = await R.consume(uid, issued[0]);
assert(!leftover.ok && leftover.reason === 'no_codes', '旧恢复码确实进不来了');

await app.close();
console.log('\n二次验证自检全部通过。');
process.exit(0);
