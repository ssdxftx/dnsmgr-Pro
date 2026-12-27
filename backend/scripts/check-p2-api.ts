// P2 新表新流程三组接口自检：失败重试 / 事故复盘 / 值班交接。
//
// 在真实 SQLite 上验证：
//   · /api/retries/* 默认策略、策略校验与权限、失败作业分类入队、未命中/不重试不排错、到期派发与失败对账、队列立即重试/放弃
//   · /api/incidents/* 记录事故（关联真实告警校验）、状态机只能顺序推进、复盘与改进项落库、时间线拼真实事件、普通用户只读
//   · /api/oncall/* 排班落库、换班后跟到新值班人、升级链种子、静默到期自动消失、催办/升级要求真实告警、权限校验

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-p2-api-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');
process.env.DNSMGR_ALLOW_PRIVATE_FETCH = '1';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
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
const viewerHash = bcrypt.hashSync('password123', 6);
const viewerRes: any = await db.query(
  `INSERT INTO ${T('user')} (username, password, is_api, apikey, level, regtime, status, is_super)
   VALUES ('viewer_p2', ?, 0, '', 1, NOW(), 1, 0)`,
  [viewerHash],
);
const viewerId = Number(viewerRes?.insertId || 0);
assert(viewerId > 0, '普通用户夹具创建成功');

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const retryRoutes = (await import('../src/routes/retries.js')).default;
const incidentRoutes = (await import('../src/routes/incidents.js')).default;
const oncallRoutes = (await import('../src/routes/oncall.js')).default;
const { classifyRetry } = await import('../src/lib/retry/classify.js');
const { runRetryTick, backoffSec, readPolicies, policyFromRow, matchPolicy } = await import('../src/lib/retry/engine.js');
const { registerAuditHooks } = await import('../src/lib/audit/hooks.js');
const { scanOncallAlerts } = await import('../src/lib/oncall/notify.js');

const app = Fastify();
registerAuditHooks(app);
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x') });
let currentUser: any = { uid: adminId, username: 'admin', level: 2, is_super: 1, token_version: 0 };
app.decorate('authenticate', async (req: any) => {
  req.user = { ...currentUser };
});
await app.register(retryRoutes);
await app.register(incidentRoutes);
await app.register(oncallRoutes);
await app.ready();

const get = (url: string) => app.inject({ method: 'GET', url });
const post = (url: string, body: any = {}) => app.inject({ method: 'POST', url, payload: body });
const setUser = (u: any) => {
  currentUser = u;
};
const asAdmin = () => setUser({ uid: adminId, username: 'admin', level: 2, is_super: 1, token_version: 0 });
const asViewer = () => setUser({ uid: viewerId, username: 'viewer_p2', level: 1, is_super: 0, token_version: 0 });

const fmt = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

// 新表与默认策略
for (const name of [
  'retry_policy',
  'retry_task',
  'incident',
  'incident_action',
  'incident_event',
  'oncall_shift',
  'oncall_escalation',
  'oncall_silence',
  'oncall_alert_notify',
  'oncall_nag',
]) {
  const tbl = await db.queryOne(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [`dnsmgr_${name}`]);
  assert(!!tbl, `migrate() 自动建好 ${name} 表`);
}
const policies = await readPolicies();
assert(policies.length === 4, '策略表为空时自动写入 4 条默认策略');
assert(policies.some((p) => p.classes.includes('transient') && p.maxAttempts === 3 && p.mode === 'exp'), '默认瞬时故障策略：指数退避 3 次');
assert(policies.some((p) => p.classes.includes('auth') && p.maxAttempts === 0), '默认认证与配置策略：不重试');
const transPolicy = policies.find((p) => p.classes.includes('transient'))!;
assert(backoffSec(transPolicy, 1) === 5 && backoffSec(transPolicy, 2) === 30 && backoffSec(transPolicy, 3) === 180, '退避公式：5 → 30 → 180 秒');
assert(
  matchPolicy(policies, 'transient', null)?.id === transPolicy.id &&
    matchPolicy(policies, 'transient', 'deploy')?.id === transPolicy.id,
  '不限任务类型的策略对任意任务生效',
);

// 分类器与前端同一套规则
assert(classifyRetry('请求超时 (ETIMEDOUT)').cls === 'transient', '分类：超时 → 瞬时故障');
assert(classifyRetry('CDN 返回 429 Too Many Requests').cls === 'rate-limit', '分类：429 → 限流');
assert(classifyRetry('返回 403 AccessDenied，密钥已过期').cls === 'auth', '分类：403 → 认证');
assert(classifyRetry('TXT 记录未生效 NXDOMAIN').cls === 'not-ready', '分类：NXDOMAIN → 未就绪');
assert(classifyRetry('完全看不懂的东西 zzz').cls === 'unknown', '分类：匹配不到 → 未识别');

// ================= 1. 失败重试 =================
asAdmin();
let ov = (await get('/api/retries/overview')).json();
assert(ov.code === 0 && ov.data.policies.length === 4 && ov.data.canManage === true, '管理员概览：4 条策略且可管理');
assert(ov.data.stats.length === 7 && ov.data.stats.every((s: any) => s.failed === 0), '统计返回 7 类失败且零值行真实为 0');
assert(Array.isArray(ov.data.queue) && ov.data.queue.length === 0, '初始队列为空');

asViewer();
ov = (await get('/api/retries/overview')).json();
assert(ov.code === 0 && ov.data.canManage === false, '普通用户只读概览');
const viewerSave = (await post('/api/retries/save', { policy: { name: '越权', classes: ['transient'], mode: 'fixed', onExhaust: 'notify' } })).json();
assert(viewerSave.code === -1 && /管理员/.test(viewerSave.msg), '普通用户不能新建策略');
const viewerToggle = (await post('/api/retries/toggle', { id: transPolicy.id, enabled: false })).json();
assert(viewerToggle.code === -1, '普通用户不能启停策略');

asAdmin();
const badSave1 = (await post('/api/retries/save', { policy: { name: '无分类', classes: [], mode: 'fixed', onExhaust: 'notify', maxAttempts: 1, baseSec: 5, capSec: 60, jitter: 0, windowMin: 10, factor: 1 } })).json();
assert(badSave1.code === -1 && /至少选一类/.test(badSave1.msg), '保存策略校验：至少选一类失败');
const badSave2 = (await post('/api/retries/save', { policy: { name: '坏模式', classes: ['transient'], mode: 'weird', onExhaust: 'notify', maxAttempts: 1, baseSec: 5, capSec: 60, jitter: 0, windowMin: 10, factor: 1 } })).json();
assert(badSave2.code === -1 && /间隔模式/.test(badSave2.msg), '保存策略校验：拒绝非法退避模式');
const badSave3 = (await post('/api/retries/save', { policy: { name: '切备用', classes: ['unknown'], mode: 'fixed', onExhaust: 'fallback', fallback: '', maxAttempts: 1, baseSec: 5, capSec: 60, jitter: 0, windowMin: 10, factor: 1 } })).json();
assert(badSave3.code === -1 && /备用/.test(badSave3.msg), '保存策略校验：切备用必须写通道');
const goodSave = (await post('/api/retries/save', {
  policy: { name: 'P2 测试策略', note: '自检用', enabled: true, classes: ['unknown'], kinds: ['check'], maxAttempts: 1, mode: 'fixed', baseSec: 10, factor: 1, capSec: 30, jitter: 0, onExhaust: 'pause', windowMin: 5, fallback: '' },
})).json();
assert(goodSave.code === 0 && Number(goodSave.data?.id) > 0, '新增策略成功并返回 id');
const newPolicyId = Number(goodSave.data.id);
const savedRow = policyFromRow(await db.queryOne<any>(`SELECT * FROM ${T('retry_policy')} WHERE id = ?`, [newPolicyId]));
assert(savedRow.kinds[0] === 'check' && savedRow.classes[0] === 'unknown' && savedRow.maxAttempts === 1, '策略字段落库完整');
const toggled = (await post('/api/retries/toggle', { id: newPolicyId, enabled: false })).json();
assert(toggled.code === 0 && toggled.data.enabled === false, '停用策略成功');
const delRes = (await post('/api/retries/delete', { id: newPolicyId })).json();
assert(delRes.code === 0, '删除策略成功');

// 失败作业入队：临时作业（可重试类型）失败后扫描登记
const now = new Date();
const failedJobRes: any = await db.query(
  `INSERT INTO ${T('async_job')} (uid, type, status, total, done, failed, detail, result, error, worker_id, created_at, started_at, finished_at)
   VALUES (?, 'cert.orders.process', 'failed', 1, 1, 1, ?, NULL, '请求超时 ETIMEDOUT', 'test', ?, ?, ?)`,
  [adminId, JSON.stringify({ ids: [1] }), fmt(now), fmt(now), fmt(now)],
);
const failedJobId = Number(failedJobRes?.insertId || 0);
const noRetryJobRes: any = await db.query(
  `INSERT INTO ${T('async_job')} (uid, type, status, total, done, failed, detail, result, error, worker_id, created_at, started_at, finished_at)
   VALUES (?, 'cert.orders.process', 'failed', 1, 1, 1, ?, NULL, '400 参数不合法', 'test', ?, ?, ?)`,
  [adminId, JSON.stringify({ ids: [2] }), fmt(now), fmt(now), fmt(now)],
);
const unsupportedJobRes: any = await db.query(
  `INSERT INTO ${T('async_job')} (uid, type, status, total, done, failed, detail, result, error, worker_id, created_at, started_at, finished_at)
   VALUES (?, 'legacy.unknown', 'failed', 1, 1, 1, NULL, NULL, '超时', 'test', ?, ?, ?)`,
  [adminId, fmt(now), fmt(now), fmt(now)],
);
const tick = await runRetryTick(now);
assert(tick.enqueued === 2, `扫描登记 2 条失败作业（可重试 1 条 + 不重试 1 条），跳过无执行器类型（实际 ${tick.enqueued}）`);
const taskRow: any = await db.queryOne(`SELECT * FROM ${T('retry_task')} WHERE source_job_id = ?`, [failedJobId]);
assert(!!taskRow && taskRow.status === 'waiting' && taskRow.cls === 'transient' && taskRow.max_attempts === 3, '瞬时失败入队：waiting / transient / 上限 3');
assert(Number(taskRow.policy_id) === transPolicy.id && taskRow.next_at, '命中瞬时故障策略并计算下次时间');
const noRetryRow: any = await db.queryOne(`SELECT * FROM ${T('retry_task')} WHERE source_job_id = ?`, [Number(noRetryJobRes?.insertId || 0)]);
assert(!!noRetryRow && noRetryRow.status === 'no_retry' && noRetryRow.cls === 'config', '参数错误命中「不重试」策略，不进入队列');
const skipRow = await db.queryOne(`SELECT * FROM ${T('retry_task')} WHERE source_job_id = ?`, [Number(unsupportedJobRes?.insertId || 0)]);
assert(!skipRow, '没有执行器的类型不登记，不伪造重试');
// 重复扫描不重复登记
const tick2 = await runRetryTick(now);
assert(tick2.enqueued === 0, '同一失败作业不会重复入队');

ov = (await get('/api/retries/overview')).json();
assert(ov.data.queue.length === 1 && ov.data.queue[0].id === Number(taskRow.id), '概览队列出现该失败');
assert(ov.data.queue[0].attempt === 1 && ov.data.queue[0].maxAttempts === 3 && ov.data.queue[0].policyName === transPolicy.name, '队列展示下一次重试序号与策略名');
assert(ov.data.queue[0].cls === 'transient' && ov.data.queue[0].misrouted === false, '队列条目分类正确且未被判为排错');
assert(ov.data.policies.find((p: any) => p.id === transPolicy.id).hit7d === 1, '策略 7 天命中次数按真实记录统计');

asViewer();
ov = (await get('/api/retries/overview')).json();
assert(ov.data.queue.length === 0, '普通用户看不到他人的重试队列');
const viewerDrop = (await post('/api/retries/queue', { id: Number(taskRow.id), action: 'drop' })).json();
assert(viewerDrop.code === -1, '普通用户不能操作他人的重试任务');

asAdmin();
// 策略停用后不再入队
await post('/api/retries/toggle', { id: transPolicy.id, enabled: false });
const failedJob2Res: any = await db.query(
  `INSERT INTO ${T('async_job')} (uid, type, status, total, done, failed, detail, result, error, worker_id, created_at, started_at, finished_at)
   VALUES (?, 'cert.orders.process', 'failed', 1, 1, 1, ?, NULL, '请求超时 ETIMEDOUT', 'test', ?, ?, ?)`,
  [adminId, JSON.stringify({ ids: [3] }), fmt(now), fmt(now), fmt(now)],
);
await runRetryTick(now);
const disabledRow: any = await db.queryOne(`SELECT * FROM ${T('retry_task')} WHERE source_job_id = ?`, [Number(failedJob2Res?.insertId || 0)]);
assert(!!disabledRow && disabledRow.status === 'unmatched', '策略停用后同类失败不再入队（记为未命中）');
await post('/api/retries/toggle', { id: transPolicy.id, enabled: true });

// 立即重排：策略停用时拒绝；启用后派发失败（不存在的拨测任务）应被明确标记 exhausted，不空转
const manualRes: any = await db.query(
  `INSERT INTO ${T('retry_task')} (uid, source_job_id, job_id, task_type, job_detail, title, target, cls, error, policy_id, attempt, max_attempts, next_at, status, first_failed_at, created_at, updated_at)
   VALUES (?, 999999, 0, 'dmonitor.run:999999', '{}', '域名拨测', '拨测任务 #999999', 'transient', '超时', ?, 0, 3, ?, 'waiting', ?, ?, ?)`,
  [adminId, transPolicy.id, fmt(new Date(Date.now() - 1000)), fmt(now), fmt(now), fmt(now)],
);
const manualId = Number(manualRes?.insertId || 0);
await post('/api/retries/toggle', { id: transPolicy.id, enabled: false });
const nowDisabled = (await post('/api/retries/queue', { id: manualId, action: 'now' })).json();
assert(nowDisabled.code === -1 && /停用/.test(nowDisabled.msg), '策略停用时「立即重试」被拒绝');
await post('/api/retries/toggle', { id: transPolicy.id, enabled: true });
const nowOk = (await post('/api/retries/queue', { id: manualId, action: 'now' })).json();
assert(nowOk.code === 0, '策略启用后「立即重试」成功受理');
const tick3 = await runRetryTick(new Date());
assert(tick3.dispatched === 0, '派发时发现原任务已不存在，不创建新作业');
const manualRow: any = await db.queryOne(`SELECT * FROM ${T('retry_task')} WHERE id = ?`, [manualId]);
assert(manualRow.status === 'exhausted' && manualRow.attempt === 1 && /不存在/.test(manualRow.error), '无法构建执行器时明确失败（attempt+1、exhausted），不假装在跑');

// 放弃队列条目
const dropRes = (await post('/api/retries/queue', { id: Number(taskRow.id), action: 'drop' })).json();
assert(dropRes.code === 0, '放弃队列中的重试成功');
const droppedRow: any = await db.queryOne(`SELECT * FROM ${T('retry_task')} WHERE id = ?`, [Number(taskRow.id)]);
assert(droppedRow.status === 'dropped', '放弃后状态为 dropped');
ov = (await get('/api/retries/overview')).json();
assert(ov.data.queue.length === 0, '放弃后队列清空');
const dropAgain = (await post('/api/retries/queue', { id: Number(taskRow.id), action: 'drop' })).json();
assert(dropAgain.code === -1, '已结束的队列条目不能再操作');

// ================= 2. 事故复盘 =================
asViewer();
const viewerCreate = (await post('/api/incidents/create', { title: '普通用户不能建事故', sev: 'sev2' })).json();
assert(viewerCreate.code === -1 && /管理员/.test(viewerCreate.msg), '普通用户不能记录事故');
asAdmin();
const badInc = (await post('/api/incidents/create', { title: 'abc', sev: 'sev2' })).json();
assert(badInc.code === -1, '事故标题过短被拒绝');
const badAlert = (await post('/api/incidents/create', { title: '关联不存在的告警测试', sev: 'sev2', alertIds: [123456] })).json();
assert(badAlert.code === -1 && /告警 #123456/.test(badAlert.msg), '关联不存在的告警被拒绝，不存幽灵关联');
const incCreate = (await post('/api/incidents/create', { title: '自检事故：证书签发连续失败', sev: 'sev1', summary: '测试摘要', alertIds: [] })).json();
assert(incCreate.code === 0 && /^INC-\d{4}-\d{3}$/.test(String(incCreate.data?.code)), '记录事故成功并生成编号');
const incId = Number(incCreate.data.id);
let iov = (await get('/api/incidents/overview')).json();
assert(iov.code === 0 && iov.data.incidents.length === 1, '事故列表返回 1 条');
let inc = iov.data.incidents[0];
assert(inc.state === 'ongoing' && inc.sev === 'sev1' && inc.curve.length === 0 && inc.whys.length === 0, '事故字段真实：无失败率曲线、无 5 Why 数据不编造');
assert(inc.timeline.some((e: any) => e.kind === 'detect' && /记录事故/.test(e.text)), '时间线包含记录事故节点');
assert(inc.impact.users === 0 && inc.impact.external === false, '影响人数等无数据源字段为 0');
assert(inc.canManage === true, '管理员可管理事故');
asViewer();
iov = (await get('/api/incidents/overview')).json();
assert(iov.data.incidents.length === 1 && iov.data.incidents[0].canManage === false, '普通用户只读看到事故');
const viewerAdvance = (await post('/api/incidents/state', { id: incId, state: 'mitigated' })).json();
assert(viewerAdvance.code === -1, '普通用户不能推进事故状态');
asAdmin();
const skipAdvance = (await post('/api/incidents/state', { id: incId, state: 'closed' })).json();
assert(skipAdvance.code === -1 && /只能按/.test(skipAdvance.msg), '状态机拒绝跳级（进行中 → 已关闭）');
const adv1 = (await post('/api/incidents/state', { id: incId, state: 'mitigated' })).json();
assert(adv1.code === 0, '进行中 → 已缓解');
const reviewBad = (await post('/api/incidents/review', { id: incId, rootCause: '短', good: [], bad: [] })).json();
assert(reviewBad.code === -1, '复盘根因过短被拒绝');
const reviewOk = (await post('/api/incidents/review', { id: incId, rootCause: 'DNS 写入延迟超过等待时间，证书校验失败', good: ['监控先发现'], bad: ['没有升级到人'] })).json();
assert(reviewOk.code === 0, '保存复盘成功');
const actCreate = (await post('/api/incidents/action', { id: incId, text: '延长 ACME 校验等待时间', owner: 'admin', dueDay: 2 })).json();
assert(actCreate.code === 0 && Number(actCreate.data?.id) > 0, '新增改进项成功');
const actId = Number(actCreate.data.id);
const actState = (await post('/api/incidents/action', { id: incId, actionId: actId, state: 'doing' })).json();
assert(actState.code === 0, '改进项状态推进到进行中');
const actDue = (await post('/api/incidents/action', { id: incId, actionId: actId, dueDay: 5 })).json();
assert(actDue.code === 0 && actDue.data.dueDay === 5, '改进项改期成功');
await post('/api/incidents/state', { id: incId, state: 'reviewing' });
const advClose = (await post('/api/incidents/state', { id: incId, state: 'closed' })).json();
assert(advClose.code === 0, '复盘中 → 已关闭');
iov = (await get('/api/incidents/overview')).json();
inc = iov.data.incidents[0];
assert(inc.state === 'closed' && inc.endMinAgo !== null, '关闭后记录恢复时间');
assert(inc.rootCause.includes('DNS 写入延迟') && inc.good[0] === '监控先发现' && inc.bad[0] === '没有升级到人', '复盘正文、做对做错落库');
assert(inc.actions.length === 1 && inc.actions[0].state === 'doing' && inc.actions[0].dueDay === 5, '改进项状态与截止日落库');
assert(inc.timeline.some((e: any) => e.kind === 'mitigate') && inc.timeline.some((e: any) => e.kind === 'recover'), '时间线记录缓解与恢复节点');
await new Promise((r) => setTimeout(r, 1400));
const incAudit = await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('audit_log')} WHERE target_type = 'incident' AND target_id = ?`, [String(incId)]);
assert(Number(incAudit?.c || 0) >= 4, '事故写操作都写审计');

// ================= 3. 值班交接 =================
asAdmin();
let ocov = (await get('/api/oncall/overview')).json();
assert(ocov.code === 0 && ocov.data.days.length === 7, '值班概览返回 7 天班表');
assert(ocov.data.escalations.length === 3 && ocov.data.escalations[0].afterMin === 5, '默认升级链 3 级已写入');
assert(ocov.data.members.length >= 2 && ocov.data.leaves.length === 0, '成员列表来自真实用户；无休假数据源返回空');
assert(ocov.data.routes.length >= 3, '告警路由说明返回真实告警来源分类');
const shiftBadRole = (await post('/api/oncall/shift', { offset: 0, role: 'boss', username: 'admin' })).json();
assert(shiftBadRole.code === -1, '排班校验角色');
const shiftBadUser = (await post('/api/oncall/shift', { offset: 0, role: 'primary', username: 'no-such-user' })).json();
assert(shiftBadUser.code === -1, '排班校验用户存在');
const shiftOk = (await post('/api/oncall/shift', { offset: 0, role: 'primary', username: 'admin' })).json();
assert(shiftOk.code === 0, '排班落库成功');
ocov = (await get('/api/oncall/overview')).json();
// 排班日以本地 09:00 为界：09:00 前概览会多返回 offset=-1 的上一班次，当前值班日始终是 offset=0，
// 不能固定取 days[0]（UTC 等时区的 CI 在早上运行时会取到上一班次）
const curDayOf = (ov: any) => ov.data.days.find((d: any) => d.offset === 0) || ov.data.days[0];
const todaySlots = curDayOf(ocov).slots;
assert(todaySlots.some((s: any) => s.role === 'primary' && s.person.name === 'admin'), '概览今日一线为 admin');
const viewerShift = await (async () => {
  asViewer();
  return (await post('/api/oncall/shift', { offset: 0, role: 'primary', username: 'viewer_p2' })).json();
})();
assert(viewerShift.code === -1, '普通用户不能改排班');
asAdmin();
// 给 viewer 排一个二线，再由 admin 把一线换给 viewer：换班后跟到新值班人
await post('/api/oncall/shift', { offset: 0, role: 'secondary', username: 'viewer_p2' });
const swapShort = (await post('/api/oncall/swap', { offset: 0, withWho: 'viewer_p2', reason: '短' })).json();
assert(swapShort.code === -1, '换班原因过短被拒绝');
const swapSelf = (await post('/api/oncall/swap', { offset: 0, withWho: 'admin', reason: '写一个足够长的原因' })).json();
assert(swapSelf.code === -1 && /自己/.test(swapSelf.msg), '不能和自己换班');
const swapNone = (await post('/api/oncall/swap', { offset: 3, withWho: 'viewer_p2', reason: '写一个足够长的原因' })).json();
assert(swapNone.code === -1 && /班次/.test(swapNone.msg) && /没有/.test(swapNone.msg), '没排班的日期不能换班');
const swapOk = (await post('/api/oncall/swap', { offset: 0, withWho: 'viewer_p2', reason: '临时有事，麻烦顶一下' })).json();
assert(swapOk.code === 0 && swapOk.data.to === 'viewer_p2', '换班成功');
ocov = (await get('/api/oncall/overview')).json();
const newPrimary = curDayOf(ocov).slots.find((s: any) => s.role === 'primary');
assert(newPrimary.person.name === 'viewer_p2' && newPrimary.swapped === true && newPrimary.coverFor === 'admin', '换班后值班人跟到接手人并保留替班记录');
const swapRow: any = await db.queryOne(`SELECT * FROM ${T('oncall_shift')} WHERE shift_date = ? AND role = 'primary'`, [ocov.data.days[0] ? (() => { const d = new Date(); if (d.getHours() < 9) d.setDate(d.getDate() - 1); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })() : '']);
assert(!!swapRow && Number(swapRow.uid) === viewerId && swapRow.swapped === 1, '班表数据库记录新值班人');

// 催办与升级：没有对应告警时明确拒绝
const nagNoAlert = (await post('/api/oncall/nag', { id: 987654 })).json();
assert(nagNoAlert.code === -1 && /告警/.test(nagNoAlert.msg), '催办不存在的告警被拒绝');
const escNoAlert = (await post('/api/oncall/escalate', { id: 987654, to: 'admin' })).json();
assert(escNoAlert.code === -1, '升级不存在的告警被拒绝');

// 静默：创建、延长、到期自动消失
const silBadMin = (await post('/api/oncall/silence', { target: '全部告警', minutes: 0, reason: '测' })).json();
assert(silBadMin.code === -1, '静默时长校验');
const silBadReason = (await post('/api/oncall/silence', { target: '全部告警', minutes: 60, reason: '' })).json();
assert(silBadReason.code === -1, '静默必须写原因');
const silOk = (await post('/api/oncall/silence', { target: '全部告警', minutes: 60, reason: '计划内维护窗口' })).json();
assert(silOk.code === 0 && Number(silOk.data?.id) > 0, '创建值班静默成功');
ocov = (await get('/api/oncall/overview')).json();
assert(ocov.data.silences.length === 1 && ocov.data.silences[0].durationMin === 60, '概览返回生效中的静默');
const silId = Number(silOk.data.id);
const extRes = (await post('/api/oncall/silence/extend', { id: silId })).json();
assert(extRes.code === 0 && extRes.data.durationMin === 90 && extRes.data.extended === 1, '静默延长 30 分钟');
await db.query(`UPDATE ${T('oncall_silence')} SET until_at = ? WHERE id = ?`, [fmt(new Date(Date.now() - 60_000)), silId]);
ocov = (await get('/api/oncall/overview')).json();
assert(ocov.data.silences.length === 0, '静默到期后自动从概览消失');
const extExpired = (await post('/api/oncall/silence/extend', { id: silId })).json();
assert(extExpired.code === -1 && /到期/.test(extExpired.msg), '已到期的静默不能延长');

await new Promise((r) => setTimeout(r, 1400));
const ocAudit = await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('audit_log')} WHERE module = 'oncall'`);
assert(Number(ocAudit?.c || 0) >= 4, '值班写操作都写审计');
const ocHistory = (await get('/api/oncall/overview')).json().data.history;
assert(Array.isArray(ocHistory) && ocHistory.length > 0 && ocHistory[0].summary, '值班动作历史来自真实审计日志');

// 新告警按值班表通知：造一条真实派生告警（域名 5 天后到期），扫描后应写通知日志与已通知记录
const due = new Date(Date.now() + 5 * 86400_000);
const dueStr = fmt(due).slice(0, 10);
await db.query(`INSERT INTO ${T('domain')} (aid, cid, name, addtime, expiretime) VALUES (0, 0, 'p2-alert.example.com', NOW(), ?)`, [dueStr]);
const scan1 = await scanOncallAlerts();
assert(scan1.fresh >= 1 && scan1.notified >= 1, `新告警按值班表通知一线（fresh=${scan1.fresh}, notified=${scan1.notified}）`);
const notifyRow: any = await db.queryOne(`SELECT * FROM ${T('oncall_alert_notify')} ORDER BY id DESC LIMIT 1`);
assert(!!notifyRow && notifyRow.username === 'viewer_p2' && Number(notifyRow.uid) === viewerId, '换班后新告警跟到新值班人 viewer_p2');
const notifyLog: any = await db.queryOne(`SELECT * FROM ${T('notification_log')} WHERE module = 'oncall' AND event = 'oncall.alert' ORDER BY id DESC LIMIT 1`);
assert(!!notifyLog && Number(notifyLog.status) === 1 && /viewer_p2/.test(String(notifyLog.message)), '通知日志记录值班人与告警标题');
const scan2 = await scanOncallAlerts();
assert(scan2.notified === 0, '同一告警不重复通知');
// 静默期内不通知也不记已通知；静默到期后下一轮补上
const sil2 = (await post('/api/oncall/silence', { target: '全部告警', minutes: 30, reason: '测试静默到期恢复' })).json();
assert(sil2.code === 0, '为通知测试创建静默');
await db.query(`DELETE FROM ${T('oncall_alert_notify')}`);
const scanSilenced = await scanOncallAlerts();
assert(scanSilenced.notified === 0 && scanSilenced.silenced >= 1, '静默期内新告警不通知也不记已通知');
assert(!(await db.queryOne(`SELECT id FROM ${T('oncall_alert_notify')} LIMIT 1`)), '静默期内未写入已通知记录');
await db.query(`UPDATE ${T('oncall_silence')} SET until_at = ?`, [fmt(new Date(Date.now() - 60_000))]);
const scanAfter = await scanOncallAlerts();
assert(scanAfter.notified >= 1, '静默到期后下一轮扫描补发通知');

await app.close();
console.log('\nP2 接口自检全部通过');
process.exit(0);
