// 多出口拨测自检：三个解析器问同一记录，结果怎么折叠成页面上的三条线。
//
// 这一块最容易出的错不是崩，而是「看起来正常」：
//   · 从没拨过的任务显示成「一致」——运维以为一切正常，其实没人看过
//   · 超时和不一致合成一个「异常」——用户分不清该查网络还是查记录
//   · 一轮三行被画成三格——历史条上颜色对不上「这一轮到底好不好」
//   · 「仅异常」漏掉未拨测的任务——那一行永远不会出现在需要它的地方
//   · 普通用户看到别人的任务——这一页有域名与解析值，泄漏比列表页更严重
// 所以断言围绕「未知 ≠ 正常」「超时 ≠ 不一致」「可见性」，不测页面长相。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-probe-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const P = await import('../src/lib/dns/probe.js');
const { fmtDateTime } = await import('../src/lib/util.js');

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
const uid = Number(admin.id);

// ================= 1. 表结构 =================

const cols = (await db.query<any>(`PRAGMA table_info(${T('dns_probe_result')})`)).map((c: any) => String(c.name));
assert(cols.includes('line'), '结果表按 line 存每一条出口的状态');
assert(cols.includes('expect'), '期望值随行落库：记录后来改了，历史行的判断依据仍然在');
assert(cols.includes('created_at'), '同一轮的三行共用 created_at，历史按它分组');

// ================= 2. 分类：三种状态不能混 =================

assert(
  P.classify('203.0.113.10', { values: ['203.0.113.10'], ms: 8, failed: false }) === 'ok',
  '值相同 → 一致',
);
assert(
  P.classify('203.0.113.10', { values: ['203.0.113.10.'], ms: 8, failed: false }) === 'ok',
  '尾部点不算不一致（不同解析器的写法差异）',
);
assert(
  P.classify('2001:db8::1', { values: ['2001:0db8:0000:0000:0000:0000:0000:0001'], ms: 8, failed: false }) === 'ok',
  'IPv6 压缩写法不同但地址相同 → 一致',
);
assert(
  P.classify('203.0.113.10', { values: ['198.51.100.24'], ms: 12, failed: false }) === 'mismatch',
  '有答案但不对 → 不一致（不是超时）',
);
assert(
  P.classify('203.0.113.10', { values: [], ms: 0, failed: true }) === 'timeout',
  '查询失败 → 超时',
);
assert(
  P.classify('203.0.113.10', { values: [], ms: 40, failed: false }) === 'timeout',
  '查到了但没有值 → 超时（没有答案就是没有答案，不能说「不一致」）',
);
assert(
  P.classify('', { values: ['203.0.113.10'], ms: 5, failed: false }) === 'mismatch',
  '期望值为空时不能判为一致：没有期望就没有「一致」这回事',
);

// ================= 3. 造数据 =================

const acctId: number = await db
  .query(
    `INSERT INTO ${T('account')} (type, name, config, addtime, owner_uid, visibility) VALUES ('aliyun', '测试账户', '{}', ?, ?, 'shared')`,
    [fmtDateTime(new Date()), uid],
  )
  .then((r: any) => r.insertId || 0);
const did: number = await db
  .query(`INSERT INTO ${T('domain')} (aid, name, addtime) VALUES (?, 'example.com', ?)`, [acctId, fmtDateTime(new Date())])
  .then((r: any) => r.insertId || 0);

const mkTask = async (name: string, sub: string | null, active: number, cycle = 'daily', runTime = '03:00', interval = 0) =>
  db
    .query(
      `INSERT INTO ${T('dns_check_task')} (name, did, uid, sub, types, cycle, interval_min, run_time, active, addtime)
       VALUES (?, ?, ?, ?, 'A', ?, ?, ?, ?, ?)`,
      [name, did, uid, sub, cycle, interval, runTime, active, fmtDateTime(new Date())],
    )
    .then((r: any) => Number(r.insertId || 0));

const taskA = await mkTask('根域 A', null, 1);
const taskB = await mkTask('www A', 'www', 1, 'interval', null, 5);
const taskC = await mkTask('停用的', null, 0);
const taskD = await mkTask('从没拨过的', null, 1);

const okRun = (value = '203.0.113.10'): any => ({
  fqdn: 'example.com',
  type: 'A',
  expect: value,
  rows: [
    { line: 'system', state: 'ok', value, ms: 6 },
    { line: 'alidns', state: 'ok', value, ms: 9 },
    { line: 'dnspod', state: 'ok', value, ms: 11 },
  ],
});

const at = (minAgo: number) => fmtDateTime(new Date(Date.now() - minAgo * 60_000));

// ================= 4. 第一轮：三条全通 =================

await P.recordProbe(taskA, okRun(), at(30));
await P.recordProbe(taskB, okRun(), at(30));
await P.recordProbe(taskC, okRun(), at(30));

let ov = await P.buildOverview([
  { id: taskA, name: '根域 A', did, sub: null, types: 'A', cycle: 'daily', run_time: '03:00', active: 1, domain_name: 'example.com', next_run: '' },
]);
assert(ov.tasks.length === 1, '任务列表按传入的任务组装');
const a1 = ov.tasks[0];
assert(a1.status === 'ok', '三条线路都一致 → 任务状态一致');
assert(a1.lines.length === 3, '三条线路，不是四条：页面不再编第四个出口');
assert(a1.lines.map((l: any) => l.key).join(',') === 'system,alidns,dnspod', '线路顺序固定，靠它对齐表格列');
assert(a1.expect === '203.0.113.10' && a1.type === 'A', '期望值与类型来自最新一轮的落库行');
assert(a1.history.length === 1, '一轮只画一格：三行不是三格');
assert(a1.uptime === 100, '24h 内三条全通 → 100%');
assert(ov.kpi.hasData === true, '有结果时 hasData 为真');
assert(ov.kpi.uptime === 100 && ov.kpi.agreeRate === 100, '全局可用率与一致率都是 100');
assert(ov.kpi.probes24h === 1, '24h 拨测轮数按轮算，不按行算');

// ================= 5. 第二轮：一条不一致 =================

const bad = okRun();
bad.rows[1] = { line: 'alidns', state: 'mismatch', value: '198.51.100.24', ms: 14 };
await P.recordProbe(taskA, bad, at(20));

ov = await P.buildOverview([
  { id: taskA, name: '根域 A', did, sub: null, types: 'A', cycle: 'daily', run_time: '03:00', active: 1, domain_name: 'example.com', next_run: '' },
]);
const a2 = ov.tasks[0];
assert(a2.status === 'mismatch', '一条不一致 → 任务状态不一致（不是「超时」）');
assert(a2.lines[1].status === 'mismatch' && a2.lines[1].value === '198.51.100.24', '那条线路显示它自己拿到的值');
assert(a2.history.length === 2, '两轮两格');
assert(a2.history[1].status === 'mismatch', '最后一格是这一轮（历史从左到右变新）');
assert(a2.uptime === 83.3, '6 行里 5 行 ok → 83.3%');
assert(ov.kpi.abnormalLines === 1 && ov.kpi.abnormalTasks === 1, '异常线路 1 条、受影响任务 1 个');
assert(ov.kpi.agreeRate === 83.3, '一致率按「答上来的线路」算，超时不进分母');

// ================= 6. 第三轮：一条超时 =================

const timeout = okRun();
timeout.rows[2] = { line: 'dnspod', state: 'timeout', value: '', ms: 6000 };
await P.recordProbe(taskA, timeout, at(10));

ov = await P.buildOverview([
  { id: taskA, name: '根域 A', did, sub: null, types: 'A', cycle: 'daily', run_time: '03:00', active: 1, domain_name: 'example.com', next_run: '' },
]);
const a3 = ov.tasks[0];
assert(a3.status === 'timeout', '超时比不一致更严重：任务状态取最差');
assert(a3.lines[2].ms === 6000 && a3.lines[2].value === '', '超时线路没有值，但有耗时（用户能看出等过）');
assert(a3.history[2].status === 'timeout', '这一轮取最差状态画格');
assert(ov.kpi.probes24h === 3, '三轮：9 行 / 3');

// ================= 7. 从没拨过 ≠ 正常 =================

ov = await P.buildOverview([
  { id: taskD, name: '从没拨过的', did, sub: null, types: 'A', cycle: 'daily', run_time: '03:00', active: 1, domain_name: 'example.com', next_run: '' },
]);
const d1 = ov.tasks[0];
assert(d1.status === 'unknown', '从没拨过的任务是「未拨测」，不是「一致」');
assert(d1.lines.every((l: any) => l.status === 'unknown'), '三条线路都是未拨测，不能把其中一条当成 ok');
assert(d1.uptime === 0 && d1.history.length === 0, '没有结果时可用率 0 且没有历史格');
assert(ov.kpi.uptime === null, '没有任何结果时全局可用率是 null，不是 0%——「没看过」不等于「全挂」');
assert(ov.kpi.hasData === false, 'hasData 为假，前端据此显示「—」');
assert(ov.kpi.abnormalTasks === 0, '未拨测不算「受影响的任务」：它没有结论');

// ================= 8. 停用任务 =================

ov = await P.buildOverview([
  { id: taskC, name: '停用的', did, sub: null, types: 'A', cycle: 'daily', run_time: '03:00', active: 0, domain_name: 'example.com', next_run: '' },
]);
const c1 = ov.tasks[0];
assert(c1.status === 'paused', '停用任务显示「已暂停」，与「未拨测」分开');
assert(c1.history.length === 1, '停用任务仍展示停用前的历史');
assert(ov.kpi.activeTasks === 0 && ov.kpi.abnormalLines === 0, '停用任务不进异常分母');

// ================= 9. 空列表 =================

const empty = await P.buildOverview([]);
assert(empty.tasks.length === 0 && empty.kpi.tasks === 0, '没有任务时不崩');
assert(empty.kpi.uptime === null && empty.kpi.avgMs === null, '空列表的比率是 null，不是 NaN');
assert(empty.kpi.hasData === false, '空列表 hasData 为假');

// ================= 10. 文案同源 =================

ov = await P.buildOverview([
  { id: taskB, name: 'www A', did, sub: 'www', types: 'A', cycle: 'interval', interval_min: 5, run_time: null, active: 1, domain_name: 'example.com', next_run: '' },
  { id: taskA, name: '根域 A', did, sub: null, types: 'A', cycle: 'daily', run_time: '03:00', active: 1, domain_name: 'example.com', next_run: '' },
]);
const b1 = ov.tasks.find((t: any) => t.id === taskB);
const ra = ov.tasks.find((t: any) => t.id === taskA);
assert(b1.fqdn === 'www.example.com', '子域名任务拼出完整 FQDN');
assert(b1.interval === '每 5 分钟', '间隔型任务的周期说法');
assert(ra.fqdn === 'example.com' && ra.interval === '每天 03:00', '根域任务与每日时间');

// ================= 11. 清理 =================

await db.query(
  `INSERT INTO ${T('dns_probe_result')} (task_id, line, rtype, expect, status, value, ms, created_at)
   VALUES (?, 'system', 'A', '203.0.113.10', 'ok', '203.0.113.10', 5, ?)`,
  [taskD, fmtDateTime(new Date(Date.now() - 8 * 86400_000))],
);
const before = Number((await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('dns_probe_result')} WHERE task_id = ?`, [taskD]))?.c || 0);
assert(before === 1, '造了一条 8 天前的记录');
await P.pruneProbeResults();
const after = Number((await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('dns_probe_result')} WHERE task_id = ?`, [taskD]))?.c || 0);
assert(after === 0, '7 天前的记录被清掉：这张表只服务 24h 视图，留一周够回看昨天');

// 单任务上限：写成 410 行，清理后应剩 400
const bulk: string[] = [];
const vals: any[] = [];
for (let i = 0; i < 410; i++) {
  bulk.push(`(?, 'system', 'A', '203.0.113.10', 'ok', '203.0.113.10', 3, ?)`);
  vals.push(taskD, at(5 + i));
}
await db.query(`INSERT INTO ${T('dns_probe_result')} (task_id, line, rtype, expect, status, value, ms, created_at) VALUES ${bulk.join(',')}`, vals);
await P.pruneProbeResults();
const capped = Number((await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('dns_probe_result')} WHERE task_id = ?`, [taskD]))?.c || 0);
assert(capped === 400, '每任务最多留 400 行，5 分钟周期的任务不会把表撑爆');
const newest = await db.queryOne<any>(`SELECT created_at FROM ${T('dns_probe_result')} WHERE task_id = ? ORDER BY id DESC LIMIT 1`, [taskD]);
assert(!!newest, '清理保留最新的行，最新一轮不被删');

// ================= 12. 路由：可见性与失败路径 =================

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const dnsCheckRoutes = (await import('../src/routes/dnscheck.js')).default;

const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x'), sign: { expiresIn: '1h' } });
let currentUser: any = { uid, username: 'admin', level: 2 };
app.decorate('authenticate', async (req: any) => {
  req.user = currentUser;
});
await app.register(dnsCheckRoutes);

const g1 = await app.inject({ method: 'GET', url: '/api/dns-check/probe' });
assert(g1.statusCode === 200 && g1.json().code === 0, 'GET /api/dns-check/probe 返回 200');
assert(Array.isArray(g1.json().data.tasks) && g1.json().data.lines.length === 3, '响应里有任务数组与三条线路定义');
assert(g1.json().data.tasks.some((t: any) => t.id === taskA), '管理员能看到自己的任务');

// 陌生人：既不应看到任务，也不应能触发拨测
const stranger = uid + 7000;
await db.query(`INSERT INTO ${T('user')} (username, password, level, status, regtime) VALUES ('probe-stranger', 'x', 1, 1, ?)`, [fmtDateTime(new Date())]);
currentUser = { uid: stranger, username: 'probe-stranger', level: 1 };
const g2 = await app.inject({ method: 'GET', url: '/api/dns-check/probe' });
assert(g2.json().code === 0 && g2.json().data.tasks.length === 0, '普通用户看不到别人的检测任务（这一页有域名与解析值）');
const p1 = await app.inject({ method: 'POST', url: `/api/dns-check/tasks/${taskA}/probe` });
assert(p1.json().code === -1, '普通用户不能拨测别人的任务');

// 私有账户：管理员也不能通过这一页读到
await db.query(`UPDATE ${T('account')} SET visibility = 'private', owner_uid = ? WHERE id = ?`, [stranger, acctId]);
currentUser = { uid, username: 'admin', level: 2 };
const g3 = await app.inject({ method: 'GET', url: '/api/dns-check/probe' });
assert(g3.json().data.tasks.length === 0, '他人私有账户下的任务对管理员也不可见');
await db.query(`UPDATE ${T('account')} SET visibility = 'shared', owner_uid = 0 WHERE id = ?`, [acctId]);

// 没有可拨记录的域名：业务错误，不是 500
// 用一个「厂商不认识」的账户造出来：记录拉不到 → 没有代表记录 → 拨测该拒绝，而不是编一条期望值
const ghostAcct: number = await db
  .query(
    `INSERT INTO ${T('account')} (type, name, config, addtime, owner_uid, visibility) VALUES ('nope', '未知厂商', '{}', ?, ?, 'shared')`,
    [fmtDateTime(new Date()), uid],
  )
  .then((r: any) => r.insertId || 0);
const ghostDid: number = await db
  .query(`INSERT INTO ${T('domain')} (aid, name, addtime) VALUES (?, 'ghost.test', ?)`, [ghostAcct, fmtDateTime(new Date())])
  .then((r: any) => r.insertId || 0);
const ghost: number = await db
  .query(
    `INSERT INTO ${T('dns_check_task')} (name, did, uid, sub, types, cycle, run_time, active, addtime) VALUES ('幽灵', ?, ?, null, 'A', 'daily', '03:00', 1, ?)`,
    [ghostDid, uid, fmtDateTime(new Date())],
  )
  .then((r: any) => Number(r.insertId || 0));
const p2 = await app.inject({ method: 'POST', url: `/api/dns-check/tasks/${ghost}/probe` });
assert(p2.statusCode === 200 && p2.json().code === -1, '拨不到记录返回业务错误，不抛 500');
assert(String(p2.json().msg).includes('记录'), '失败原因说清是「没有可拨测的记录」，不是「未知错误」');

const p3 = await app.inject({ method: 'POST', url: '/api/dns-check/tasks/999999/probe' });
assert(p3.json().code === -1 && String(p3.json().msg).includes('不存在'), '不存在的任务给出明确提示');

console.log('\n拨测自检全部通过');
process.exit(0);
