// 总览首屏（/dashboard/pulse）自检：在真实 SQLite 上验「合成得对不对」和「没数据的维度有没有装成 0」。
//
// 这一屏最容易出的错不是崩，是「看起来正常」：
//   · 没有审批表却显示「0 待审批」——运维会以为今天没人找他
//   · 证书过期被算进「30 天内到期」——两种严重程度混成一个数字
//   · 健康分把没数据的维度按满分算——四项缺两还显示 100
//   · 待办里给一个「去批准」的入口，点进去是空页面
// 所以断言全部针对这几条。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-pulse-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { buildPulse } = await import('../src/lib/dashboard/pulse.js');
const { addDays } = await import('../src/lib/credentials/state.js');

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

const dayKey = (offset = 0) => {
  const d = new Date(Date.now() + offset * 86400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const today = dayKey(0);
const dt = (d: string) => `${d} 00:00:00`;
const nowSec = Math.floor(Date.now() / 1000);

// ---------------- 1. 空库：不该崩，也不该显示成一堆 0 分 ----------------
const empty = await buildPulse({ uid: 1, username: 'admin', level: 9, is_super: 1 });
assert(empty.health.score === 100, '空库健康分 100：没有任何扣分项，不凭空扣');
assert(empty.todos.length === 0, '空库没有待办——没数据就不该催人');
assert(empty.counts.domains === 0 && empty.counts.certs === 0, '空库计数全 0');
assert(empty.now.alerts.available === true, '告警维度可用（表是空的，但管道是通的）');
assert(empty.now.incidents.available === false, '事故维度标记为不可用，而不是 0');
assert(empty.missing.includes('incidents') && empty.missing.includes('approvals'), 'missing 列出五个没数据源的维度');
assert(empty.health.dims === 4, '健康分口径写明只算 4 项');

// ---------------- 2. 造数据 ----------------
const admin = await db.queryOne<any>('SELECT id, username, level, is_super FROM dnsmgr_user LIMIT 1');
assert(admin && Number(admin.is_super) === 1, '安装后存在超级管理员');

await db.query(
  `INSERT INTO ${T('account')} (id, type, name, config, remark, addtime, owner_uid, visibility)
   VALUES (1, 'aliyun', '阿里云主账号', '', '生产', ?, 0, 'shared')`,
  [dt(addDays(today, -400))],
);
await db.query(
  `INSERT INTO ${T('domain')} (id, aid, cid, name, addtime, expiretime) VALUES (1, 1, 0, 'a.com', ?, ?)`,
  [dt(addDays(today, -300)), dt(addDays(today, 5))],
);
await db.query(
  `INSERT INTO ${T('cdn_account')} (id, type, name, config, remark, addtime, visibility, owner_uid)
   VALUES (1, 'cloudflare', 'pulse-check', '', '', ?, 'shared', 0)`,
  [dt(addDays(today, -100))],
);
await db.query(
  `INSERT INTO ${T('cdn_domain')} (id, aid, name, route, origin, addtime)
   VALUES (1, 1, 'shop.a.com', 'cf', 'origin.a.com', ?)`,
  [dt(addDays(today, -100))],
);

// 证书三张：一张已过期、一张 10 天后到期、一张还早
await db.query(
  `INSERT INTO ${T('cert_account')} (id, type, name, config, remark, addtime, visibility, owner_uid)
   VALUES (1, 'letsencrypt', 'pulse-check', '', '', ?, 'shared', 0)`,
  [dt(addDays(today, -400))],
);
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, keytype, keysize, addtime, issuetime, expiretime, issuer, status)
   VALUES (1, 1, 'RSA', '2048', ?, ?, ?, 'letsencrypt', 3)`,
  [dt(addDays(today, -400)), dt(addDays(today, -400)), dt(addDays(today, -2))],
);
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, keytype, keysize, addtime, issuetime, expiretime, issuer, status)
   VALUES (2, 1, 'RSA', '2048', ?, ?, ?, 'letsencrypt', 3)`,
  [dt(addDays(today, -300)), dt(addDays(today, -300)), dt(addDays(today, 10))],
);
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, keytype, keysize, addtime, issuetime, expiretime, issuer, status)
   VALUES (3, 1, 'RSA', '2048', ?, ?, ?, 'letsencrypt', 3)`,
  [dt(addDays(today, -30)), dt(addDays(today, -30)), dt(addDays(today, 200))],
);
// 第四张没签发完，不该算进「已签发总数」
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, keytype, keysize, addtime, status)
   VALUES (4, 1, 'RSA', '2048', ?, 0)`,
  [dt(addDays(today, -1))],
);

// 凭据探活：两把坏、一把好
await db.query(
  `INSERT INTO ${T('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
   VALUES ('aliyun:1', 0, 'auth', 'InvalidAccessKeyId', 'Specified access key is not found.', 320, 4, ?)`,
  [dt(today)],
);
await db.query(
  `INSERT INTO ${T('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
   VALUES ('cloudflare:2', 0, 'perm', '9109', 'Unauthorized to access requested resource', 210, 2, ?)`,
  [dt(today)],
);
await db.query(
  `INSERT INTO ${T('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
   VALUES ('dnspod:3', 1, '', '', '', 180, 0, ?)`,
  [dt(today)],
);

// 任务心跳：周期任务昨天跑过、今天没跑 → 漏跑；另一条今天失败
await db.query(
  `INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, addtime, updatetime, active)
   VALUES (1, 1, 'www', 'r1', 1, 1, ?, ?, 1)`,
  [nowSec - 86400 * 400, nowSec - 86400],
);
await db.query(
  `INSERT INTO ${T('optimizeip')} (id, did, rr, type, ip_type, remark, addtime, updatetime, status, active, errmsg)
   VALUES (1, 1, '@', 1, 'IPV4', '优选 IP', ?, ?, 2, 1, '拉取 IP 列表超时')`,
  [dt(addDays(today, -50)), dt(today)],
);
// 停用任务：不该被算成漏跑
await db.query(
  `INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, addtime, updatetime, active)
   VALUES (2, 1, 'api', 'r2', 1, 1, ?, ?, 0)`,
  [nowSec - 86400 * 400, nowSec - 86400 * 3],
);

// 别人的私有账户：共享账户大家都能看，私有账户只有 owner 能看
await db.query(
  `INSERT INTO ${T('account')} (id, type, name, config, remark, addtime, owner_uid, visibility)
   VALUES (2, 'dnspod', '别人的私有账户', '', '', ?, 999, 'private')`,
  [dt(addDays(today, -100))],
);
await db.query(
  `INSERT INTO ${T('domain')} (id, aid, cid, name, addtime, expiretime) VALUES (2, 2, 0, 'secret.com', ?, ?)`,
  [dt(addDays(today, -100)), dt(addDays(today, 200))],
);

// 解析探测失败：事件型告警，1 小时前累积 3 次，超过「重要」级 15 分钟认领时限
await db.query(
  `INSERT INTO ${T('dmtask')} (id, did, rr, recordid, type, main_value, backup_value, checktype, checkurl, tcpport,
     frequency, cycle, timeout, remark, proxy, cdn, addtime, checktime, checknexttime, switchtime, errcount, status, active, recordinfo, owner_uid)
   VALUES (1, 1, 'www', 'r1', 1, '1.1.1.1', '2.2.2.2', 0, 'https://a.com', 443,
     5, 3, 10, '主站', 0, 0, ?, ?, ?, 0, 3, 0, 1, '', 0)`,
  [nowSec - 86400, nowSec - 3600, nowSec + 300],
);

// 审计日志：管理员两条、普通用户一条
await db.query(
  `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, summary, result, addtime)
   VALUES (?, 'admin', 'dns', 'record.update', 'PUT', '/api/domain/record', '修改了 a.com 的 A 记录', 1, ?)`,
  [Number(admin.id), `${today} 09:10:00`],
);
await db.query(
  `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, summary, result, addtime)
   VALUES (?, 'admin', 'cert', 'cert.issue', 'POST', '/api/cert/apply', '为 a.com 申请证书', 1, ?)`,
  [Number(admin.id), `${today} 10:20:00`],
);
await db.query(
  `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, summary, result, addtime)
   VALUES (900, 'ops1', 'dns', 'record.add', 'POST', '/api/domain/record', '给 b.com 加了一条记录', 1, ?)`,
  [`${today} 11:30:00`],
);

// ---------------- 3. 计数与维度 ----------------
const adminUser = { uid: Number(admin.id), username: 'admin', level: Number(admin.level), is_super: 1 };
const p = await buildPulse(adminUser);

assert(p.counts.domains === 1, `管理员看不到别人私有账户，只看到共享的 1 个域名（实际 ${p.counts.domains}）`);
assert(p.counts.sites === 1, `站点计数 1（实际 ${p.counts.sites}）`);
assert(p.counts.certs === 3, `已签发证书 3 张，没签发完的那张不算（实际 ${p.counts.certs}）`);
assert(p.counts.tasks >= 3, `任务总数来自心跳覆盖的五类来源（实际 ${p.counts.tasks}）`);

assert(p.now.certs.expired === 1, `过期证书 1 张（实际 ${p.now.certs.expired}）`);
assert(p.now.certs.expiring === 1, `30 天内到期 1 张（实际 ${p.now.certs.expiring}）`);
assert(p.now.credentials.failing === 2, `探测失败的凭据 2 把（实际 ${p.now.credentials.failing}）`);
assert(p.now.credentials.total === 3, `探测过的凭据 3 把（实际 ${p.now.credentials.total}）`);

assert(p.now.tasks.failed >= 1, `今天有失败任务（实际 ${p.now.tasks.failed}）`);
assert(p.now.tasks.overdue === 1, `漏跑任务 1 个：周期任务今天没跑（实际 ${p.now.tasks.overdue}）`);
assert(p.now.tasks.total >= 3, `停用任务也在总数里，但不算漏跑（实际 ${p.now.tasks.total}）`);

// 告警：凭据探测失败会派生出告警
assert(p.now.alerts.open >= 2, `凭据失败派生出告警（实际 ${p.now.alerts.open} 条）`);
assert(p.now.alerts.overdue >= 1, `解析探测失败 1 小时没人认领，算超时（实际 ${p.now.alerts.overdue}）`);
assert(p.now.alerts.overdue <= p.now.alerts.unacked, '超时数不该超过未认领数');
assert(
  p.now.alerts.overdue < p.now.alerts.unacked,
  '证书到期这类状态型告警不进「超时」——它从 30 天前就开始算，用 5 分钟 SLA 卡它没有意义',
);

// ---------------- 4. 没数据源的维度 ----------------
for (const key of ['incidents', 'approvals', 'oncall', 'actions'] as const) {
  assert(p.now[key].available === false, `${key} 标记为不可用，不装成 0`);
}
assert(p.missing.length === 5, `missing 列出 5 个维度（实际 ${p.missing.length}）`);
assert(p.health.basis.includes('不参与打分'), '健康分口径里写明缺失维度不参与打分');
assert(p.health.score < 100, `有扣分项时不再显示 100（实际 ${p.health.score}）`);
assert(p.health.score >= 40, '健康分不低于 40：分数只用来排序，不用来吓人');

// ---------------- 5. 待办：只给真能处理的入口 ----------------
const tos = p.todos.map((t) => t.to);
assert(p.todos.length > 0, `有具体问题时给出待办（${p.todos.length} 条）`);
assert(p.todos.length <= 4, '待办最多 4 条，多了等于没重点');
assert(!tos.includes('/v2/approvals'), '待办里不给「去批准」——审批页还没有真实数据');
assert(tos.includes('/v2/certificates'), '有证书过期时给出证书入口');
assert(tos.includes('/v2/providers'), '有凭据探测失败时给出凭据入口');
const expiredTodo = p.todos.find((t) => t.to === '/v2/certificates');
assert(
  expiredTodo && expiredTodo.tone === 'danger' && /过期/.test(expiredTodo.title),
  '过期优先于「30 天内到期」，两者不混成一个数字',
);

// ---------------- 6. 时间线 ----------------
assert(p.timeline.length > 0, `时间线不为空（${p.timeline.length} 条）`);
assert(p.timeline.length <= 14, '时间线最多 14 条');
const sorted = p.timeline.every((e, i) => i === 0 || p.timeline[i - 1].atMinAgo <= e.atMinAgo);
assert(sorted, '时间线按「多少分钟前」正序排，最近的在上');
assert(
  p.timeline.every((e) => e.atMinAgo >= 0 && e.atMinAgo <= 1440),
  '只保留 24 小时内的，更早的不进这一屏',
);
assert(
  p.timeline.some((e) => e.kind === 'alert') && p.timeline.some((e) => e.kind === 'change'),
  '告警与审计两条时间轴合成了一条',
);

// ---------------- 7. 活动与权限 ----------------
assert(p.activity.length === 3, `管理员看到全部 3 条审计（实际 ${p.activity.length}）`);
assert(p.activity[0].who === 'ops1', '最新的在最上面');

const opsUser = { uid: 900, username: 'ops1', level: 1, is_super: 0 };
const po = await buildPulse(opsUser);
assert(po.activity.length === 1, `普通用户只看到自己的 1 条审计（实际 ${po.activity.length}）`);
assert(po.me.role !== '管理员', `普通用户的角色不是管理员（实际 ${po.me.role}）`);
assert(
  po.counts.domains === 0,
  `普通用户没有显式授权时看不到共享域名，也看不到别人私有账户（实际 ${po.counts.domains}）`,
);
assert(po.counts.domains < p.counts.domains, '看得比管理员少，不会更多');
assert(
  po.timeline.every((e) => e.kind !== 'change' || !/a\.com/.test(e.title)),
  '普通用户的时间线里没有别人的操作',
);

console.log('\n总览首屏自检全部通过。');
if (process.env.PULSE_KEEP) console.log('数据目录：' + dir);
