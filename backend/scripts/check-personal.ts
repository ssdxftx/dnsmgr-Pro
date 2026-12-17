// 个人设置自检：偏好存得对不对，安全页给的数有没有编。
//
// 这一块最容易出的错有两类：
//   · 偏好：非法值被存进去，下次读出来是坏的（theme='hacker' 会让整页白掉）
//   · 安全：把「不知道」写成「正常」。密码强度、恢复码、受信设备这三项
//     库里根本没有依据，一旦按满分算，用户会看到一个假的 88 分
// 所以断言针对这两条，不测页面长相。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-personal-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const prefs = await import('../src/lib/prefs/store.js');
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

const admin = { uid: 1000, username: 'admin', level: 2, is_super: 1 };
const dt = (offsetDays: number) => {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

// ================= 偏好 =================

// ---------------- 1. 空库：给默认值，不写库 ----------------
{
  const r = await prefs.readPrefs(1000);
  assert(r.stored === false, '没存过时 stored = false');
  assert(r.prefs.theme === 'dark', '没存过时 theme 落到默认 dark');
  assert(r.prefs.pageSize === 25, '没存过时 pageSize 落到默认 25');
  const rows = await db.query<any>(`SELECT * FROM ${T('user_pref')}`);
  assert(rows.length === 0, '读接口不产生写：表里仍然 0 行');
}

// ---------------- 2. 保存后能读回 ----------------
{
  const out = await prefs.savePrefs(1000, { theme: 'light', density: 'compact', motion: false });
  assert(out.changed.length === 3, `三个字段都算「变了」（实际 ${out.changed.join(',')}）`);
  const r = await prefs.readPrefs(1000);
  assert(r.stored === true, '存过之后 stored = true');
  assert(r.prefs.theme === 'light', 'theme 读回 light');
  assert(r.prefs.density === 'compact', 'density 读回 compact');
  assert(r.prefs.motion === false, 'motion 读回 false');
  assert(r.savedAt.length >= 16, `带上了保存时间（${r.savedAt}）`);
}

// ---------------- 3. 部分保存是合并，不是覆盖 ----------------
{
  const out = await prefs.savePrefs(1000, { quietFrom: '22:30' });
  assert(out.changed.join(',') === 'quietFrom', '只报真正变的那个字段');
  const r = await prefs.readPrefs(1000);
  assert(r.prefs.quietFrom === '22:30', '新字段生效');
  assert(r.prefs.theme === 'light', '上次设的 theme 没被这次覆盖掉');
  assert(r.prefs.density === 'compact', '上次设的 density 也还在');
}

// ---------------- 4. 非法值被裁掉，不写进库 ----------------
{
  const out = await prefs.savePrefs(1000, {
    theme: 'neon',
    density: 'ultra',
    pageSize: 999,
    quietFrom: '25:00',
    quietTo: '8:00',
    landing: 'javascript:alert(1)',
    motion: 'yes',
  });
  assert(out.changed.length === 0, '七个非法值一个都没落库');
  const r = await prefs.readPrefs(1000);
  assert(r.prefs.theme === 'light', 'theme 仍是上次的 light，没被 neon 污染');
  assert(r.prefs.pageSize === 25, 'pageSize 仍是 25');
  assert(r.prefs.quietFrom === '22:30', 'quietFrom 仍是 22:30，25:00 被丢');
  assert(r.prefs.landing === '/v2/overview', 'landing 只接受四个站内入口');
  assert(r.prefs.motion === false, 'motion 仍是 false，字符串 "yes" 不算 true');
}

// ---------------- 5. 合法的边界值要放过 ----------------
{
  const out = await prefs.savePrefs(1000, { quietFrom: '00:00', quietTo: '23:59', pageSize: 100, landing: '/v2/tasks' });
  assert(out.changed.length === 4, `四个边界值都合法（实际 ${out.changed.join(',')}）`);
  const r = await prefs.readPrefs(1000);
  assert(r.prefs.quietFrom === '00:00' && r.prefs.quietTo === '23:59', '00:00 / 23:59 是合法时间');
  assert(r.prefs.pageSize === 100, 'pageSize 100 合法');
}

// ---------------- 6. 未知字段丢弃，不报错 ----------------
{
  const out = await prefs.savePrefs(1000, { theme: 'dark', brandNewThing: 123 });
  assert(out.changed.join(',') === 'theme', '未知字段被丢弃，只处理认识的');
  const r = await prefs.readPrefs(1000);
  assert(!('brandNewThing' in (r.prefs as any)), '未知字段没进库');
}

// ---------------- 7. 存坏的 JSON 回退默认，不抛 ----------------
{
  await db.query(`UPDATE ${T('user_pref')} SET prefs = ? WHERE uid = 1000`, ['{broken json']);
  const r = await prefs.readPrefs(1000);
  assert(r.prefs.theme === 'dark', 'JSON 坏了回退到默认值，不让整页打不开');
  assert(r.stored === true, '但仍然承认「存过」——只是内容作废，重存一次就好');
}

// ---------------- 8. 不同用户互不影响 ----------------
{
  await prefs.savePrefs(1000, { theme: 'light' });
  await prefs.savePrefs(2001, { theme: 'system' });
  const a = await prefs.readPrefs(1000);
  const b = await prefs.readPrefs(2001);
  assert(a.prefs.theme === 'light' && b.prefs.theme === 'system', '两个用户的偏好各存各的');
  const c = await prefs.readPrefs(9999);
  assert(c.stored === false && c.prefs.theme === 'dark', '没存过的第三个用户拿默认值');
}

// ================= 账户安全 =================

// ---------------- 9. 资料：真实的才给 ----------------
{
  const d = await buildAccountSecurity(admin);
  assert(d.profile.username === 'admin', '用户名来自 user 表');
  assert(d.profile.role === '管理员', 'level 2 → 管理员');
  assert(d.profile.dept === '', '没有部门这一栏就给空字符串，不编一个「基础架构组」');
  assert(d.profile.hue >= 0 && d.profile.hue < 360, '头像色由用户名算，同一个人恒定');
  const again = await buildAccountSecurity(admin);
  assert(again.profile.hue === d.profile.hue, '两次调用色相相同');
}

// ---------------- 10. 二次验证状态来自真实字段 ----------------
{
  const d = await buildAccountSecurity(admin);
  assert(d.totp.enabled === false, '库里 totp_open=0 → 未开启');
  assert(d.totp.boundAt === '', '绑定时间没有存，就留空——不拿注册时间冒充');

  await db.query(`UPDATE ${T('user')} SET totp_open = 1, totp_secret = 'SECRET123' WHERE id = 1000`);
  const on = await buildAccountSecurity(admin);
  assert(on.totp.enabled === true, 'totp_open=1 且有密钥 → 已开启');

  // 开了开关但密钥是空的：这是坏状态，不能算「已开启」，否则登录会卡死
  await db.query(`UPDATE ${T('user')} SET totp_secret = '' WHERE id = 1000`);
  const broken = await buildAccountSecurity(admin);
  assert(broken.totp.enabled === false, '开关开着但没密钥 → 不算已开启（这种账号根本登不进去）');
  await db.query(`UPDATE ${T('user')} SET totp_open = 0 WHERE id = 1000`);
}

// ---------------- 11. 登录历史来自审计，成功的失败的都在 ----------------
{
  await db.query(
    `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, target_name, summary, result, ip, ua, addtime)
     VALUES (1000, 'admin', 'auth', 'auth.login', 'POST', '/api/auth/login', 'admin', '登录成功（IP 203.0.113.10）', 1, '203.0.113.10', ?, ?)`,
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36', dt(-1)],
  );
  await db.query(
    `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, target_name, summary, result, ip, ua, addtime)
     VALUES (0, '', 'auth', 'auth.login', 'POST', '/api/auth/login', 'admin', '登录失败：admin（密码错误）', 0, '198.51.100.9', ?, ?)`,
    ['curl/8.4.0', dt(-0.5)],
  );

  const d = await buildAccountSecurity(admin);
  assert(d.history.length === 2, `两条登录记录都在（实际 ${d.history.length}）`);
  assert(d.history[0].ok === false, '最新的那条是失败：按时间倒序');
  assert(d.history[0].ip === '198.51.100.9', '失败那条的 IP 记下来了');
  assert(d.history[0].note.includes('密码错误'), '失败原因带出来');
  assert(d.history[1].ok === true, '成功那条也在');
  assert(d.history[1].browser === 'Chrome 120', 'UA 能认出 Chrome 与主版本号');
  assert(d.profile.lastLoginAt === d.history[1].at, '最近成功登录时间取自历史，不是 user.lasttime');
  assert(d.profile.lastLoginIp === '203.0.113.10', '最近成功登录 IP 一致');
  assert(d.history[0].city === '', '没有 GeoIP 就不填城市——空着比编一个「北京」诚实');
}

// ---------------- 12. 别人拿我的用户名试密码，也要出现在我的历史里 ----------------
{
  await db.query(
    `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, target_name, summary, result, ip, ua, addtime)
     VALUES (0, '', 'auth', 'auth.login', 'POST', '/api/auth/login', 'admin', '登录失败：admin（用户名或密码错误）', 0, '192.0.2.77', ?, ?)`,
    ['python-requests/2.31', dt(-0.1)],
  );
  const d = await buildAccountSecurity(admin);
  assert(d.history.length === 3, '别人的尝试记在了我的历史里——那正是要看的东西');
  assert(d.history[0].browser === '脚本', 'python-requests 认成「脚本」，不假装是浏览器');
}

// ---------------- 13. 算不出来的：空数组 + 明确说明 ----------------
{
  const d = await buildAccountSecurity(admin);
  assert(Array.isArray(d.codes) && d.codes.length === 0, '恢复码返回空数组（没有表）');
  assert(Array.isArray(d.devices) && d.devices.length === 0, '受信设备返回空数组（没有表）');
  assert(Array.isArray(d.sessions) && d.sessions.length === 0, '活跃会话返回空数组（没有表）');
  assert(d.sso.enabled === false, 'SSO 未启用');
  assert(d.sso.note.includes('没有数据来源'), 'SSO 说清是「没接入」而不是「用户没开」');
  assert(Object.keys(d.unavailable).length >= 5, '每一项空的原因都列出来了');
  assert(d.unavailable.password.includes('哈希'), '密码强度：说明服务端看不到，因为存的是哈希');
  assert(!('checks' in d), '不在后端算安全评分——分数要基于页面能展示的依据');
}

// ---------------- 14. 用户不存在时不返回一个空壳 ----------------
{
  const gone = await buildAccountSecurity({ uid: 424242, username: 'ghost', level: 0 });
  assert(gone === null, '查不到用户返回 null，而不是 profile 全空的对象');
}

// ---------------- 15. 偏好表缺失时降级 ----------------
{
  await db.query(`DROP TABLE ${T('user_pref')}`);
  const r = await prefs.readPrefs(1000);
  assert(r.stored === false && r.prefs.theme === 'dark', '表不在时读偏好回退默认，不抛错');
  let threw = false;
  try {
    await prefs.savePrefs(1000, { theme: 'light' });
  } catch {
    threw = true;
  }
  assert(threw, '表不在时保存会报错——这个要抛，静默失败会让人以为设置生效了');
}

console.log('\n个人设置自检全部通过。');
if (process.env.PERSONAL_KEEP) console.log('数据目录：' + dir);
