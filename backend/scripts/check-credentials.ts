// 凭据中心自检：在真实 SQLite 实例上把「建表 → 聚合 → 判定 → 告警 → 排期」跑一遍。
// 不用浏览器、不连厂商，验证的是最容易悄悄错的部分：字段名、日期边界、双引擎语法。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-cred-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { buildCredOverview } = await import('../src/lib/credentials/overview.js');
const { buildCredAlerts, alertIdOf, CRED_POLICY } = await import('../src/lib/credentials/alerts.js');
const { stateOf, urgencyOf, dueDayOf, addDays, dayDiff, todayStr, frozenOf, planOf } = await import(
  '../src/lib/credentials/state.js'
);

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

// ---------------- 1. 建表 ----------------
const tables = await db.query<any>(`SELECT name FROM sqlite_master WHERE type = 'table'`);
const names = new Set(tables.map((r) => String(r.name)));
for (const t of ['cred_meta', 'cred_probe', 'cred_rotation', 'cred_plan']) {
  assert(names.has(db.table(t)), `迁移后存在 ${db.table(t)} 表`);
}

// ---------------- 2. 造数据 ----------------
const admin = await db.queryOne<any>('SELECT id, username, level, is_super FROM dnsmgr_user LIMIT 1');
assert(admin && Number(admin.is_super) === 1, '安装后存在超级管理员');

await db.query(
  `INSERT INTO ${db.table('account')} (id, type, name, config, remark, addtime, owner_uid, visibility)
   VALUES (1, 'aliyun', '阿里云主账号', '', '生产', ?, 0, 'shared')`,
  [`${addDays(todayStr(), -400)} 10:00:00`],
);
await db.query(
  `INSERT INTO ${db.table('domain')} (id, aid, cid, name, addtime) VALUES (1, 1, 0, 'a.com', ?)`,
  [`${addDays(todayStr(), -300)} 10:00:00`],
);
await db.query(
  `INSERT INTO ${db.table('domain')} (id, aid, cid, name, addtime) VALUES (2, 1, 0, 'b.com', ?)`,
  [`${addDays(todayStr(), -300)} 10:00:00`],
);

// ---------------- 3. 聚合 ----------------
const user = { uid: admin.id, level: 2, is_super: 1, jti: '' };
let ov = await buildCredOverview(user);
assert(ov.keys.length === 1, `三张账户表拉平成一把钥匙（实际 ${ov.keys.length}）`);
assert(ov.keys[0].key === 'dns:1', 'key 形如 dns:1');
assert(ov.keys[0].impact.domains === 2, '按 domain.aid 数出 2 个域名');
assert(ov.keys[0].cycleDays === 0 && ov.keys[0].rotatedAt === null, '没有元数据时周期为 0、从未轮换');

// ---------------- 4. 元数据 + 日期判定 ----------------
const today = todayStr();
// 周期 30 天、上次轮换 100 天前 → 超期 70 天
await db.query(
  `INSERT INTO ${db.table('cred_meta')} (cred_key, cycle_days, owner, scope, rotated_at, disabled, exempt, note, updatetime)
   VALUES ('dns:1', 30, '陈默', 'full', ?, 0, '', '', NOW())
   ON DUPLICATE KEY UPDATE cycle_days = VALUES(cycle_days), owner = VALUES(owner), scope = VALUES(scope),
     rotated_at = VALUES(rotated_at), disabled = VALUES(disabled), exempt = VALUES(exempt), note = VALUES(note), updatetime = NOW()`,
  [addDays(today, -100)],
);
// 同一句再执行一次：SQLite 侧必须能走 ON CONFLICT 分支而不报错
await db.query(
  `INSERT INTO ${db.table('cred_meta')} (cred_key, cycle_days, owner, scope, rotated_at, disabled, exempt, note, updatetime)
   VALUES ('dns:1', 30, '陈默', 'full', ?, 0, '', '', NOW())
   ON DUPLICATE KEY UPDATE cycle_days = VALUES(cycle_days), owner = VALUES(owner), scope = VALUES(scope),
     rotated_at = VALUES(rotated_at), disabled = VALUES(disabled), exempt = VALUES(exempt), note = VALUES(note), updatetime = NOW()`,
  [addDays(today, -100)],
);

ov = await buildCredOverview(user);
const k = ov.keys[0];
assert(k.cycleDays === 30 && k.owner === '陈默', '元数据合并进钥匙视图');
assert(dueDayOf(k) === addDays(addDays(today, -100), 30), '计划日 = 上次轮换 + 周期');
assert(stateOf(k, today) === 'overdue', '超期 70 天判定为 overdue');

// 边界：刚好 30 天前轮换 → 今天到期（soon，不是 overdue）
const edge = { ...k, rotatedAt: addDays(addDays(today, -30), 0) };
assert(stateOf({ ...edge, rotatedAt: addDays(today, -30) }, today) === 'soon', '今天到期算 soon');

// ---------------- 5. 告警口径 ----------------
let alerts = buildCredAlerts([k], today);
assert(alerts.length === 1 && alerts[0].credKind === 'overdue', '超期 70 天产出 1 条 overdue 告警');
assert(alerts[0].target.kind === 'account' && alerts[0].target.id === 'dns:1', '告警对象用字符串 key');
assert(alerts[0].id === alertIdOf('dns:1'), '编号稳定可复算');
assert(CRED_POLICY.overdue.sev === 'minor', '超期只是 P3');
assert(CRED_POLICY.leaked.maxSilence === 0, '泄露处置中不允许静默');

// 超期 29 天：不该报
const nearly = { ...k, rotatedAt: addDays(addDays(today, -29), 0) };
assert(buildCredAlerts([nearly], today).length === 0, '超期 29 天不占位');

// 探测失败落库 → 变成 P1 凭据失效
await db.query(
  `INSERT INTO ${db.table('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
   VALUES ('dns:1', 0, 'auth', 'SignatureDoesNotMatch', '签名不匹配', 0, 4, NOW())
   ON DUPLICATE KEY UPDATE ok = VALUES(ok), error_type = VALUES(error_type), error_code = VALUES(error_code),
     error_text = VALUES(error_text), cost_ms = VALUES(cost_ms), fails = VALUES(fails), checked_at = NOW()`,
);
ov = await buildCredOverview(user);
assert(ov.keys[0].failing === true && ov.keys[0].errorType === 'auth', '探测结果合进钥匙视图');
alerts = buildCredAlerts(ov.keys, today);
assert(alerts[0].credKind === 'failed' && alerts[0].sev === 'critical', '401 变成 P1 凭据失效');

// 403 不能也叫「凭据失效」：前者换钥匙没用
await db.query(`UPDATE ${db.table('cred_probe')} SET error_type = 'perm' WHERE cred_key = 'dns:1'`);
ov = await buildCredOverview(user);
const permAlert = buildCredAlerts(ov.keys, today)[0];
assert(permAlert.credKind === 'perm' && permAlert.sev === 'major', '403 归为「权限不足」且只定 P2');
assert(permAlert.summary.includes('换钥匙没用'), '403 的摘要写清换钥匙没用');

// ---------------- 6. 停用与豁免 ----------------
await db.query(`UPDATE ${db.table('cred_meta')} SET disabled = 1 WHERE cred_key = 'dns:1'`);
ov = await buildCredOverview(user);
assert(stateOf(ov.keys[0], today) === 'off', '停用优先于失效');
assert(buildCredAlerts(ov.keys, today).length === 0, '停用的账户不出告警');
await db.query(`UPDATE ${db.table('cred_meta')} SET disabled = 0, exempt = '内网自建' WHERE cred_key = 'dns:1'`);
ov = await buildCredOverview(user);
assert(stateOf(ov.keys[0], today) === 'exempt', '豁免优先于失效');
await db.query(`UPDATE ${db.table('cred_meta')} SET exempt = '' WHERE cred_key = 'dns:1'`);

// ---------------- 7. 排期 ----------------
const planKeys = [
  { ...k, key: 'dns:1', impact: { domains: 2, sites: 0, certs: 0 } },
  { ...k, key: 'dns:2', failing: true, errorType: 'auth' },
  { ...k, key: 'dns:3', impact: { domains: 0, sites: 0, certs: 0 } },
];
// 窗口放宽到 40 天：若今天落在跨年冻结期内，20 天内可能一个可排期日都没有
const plan = planOf(planKeys, today, 40, 2);
assert(plan[0].keys[0] === 'dns:2', '失效的排在最前');
assert(plan.every((d) => !frozenOf(d.date)), '排期不落在冻结日');
assert(plan.flatMap((d) => d.keys).includes('dns:3') === false, '没有资源的钥匙不进自动排期');
assert(dayDiff(today, plan[0].date) >= 1, '排期从明天开始');

// 计划表 upsert 走一遍（真实前端就是对这句发请求）
await db.query(
  `INSERT INTO ${db.table('cred_plan')} (cred_key, plan_date, run_window, switch_mode, review, by_uid, updatetime)
   VALUES ('dns:1', ?, 'low', 'pair', 1, 1000, NOW())
   ON DUPLICATE KEY UPDATE plan_date = VALUES(plan_date), run_window = VALUES(run_window),
     switch_mode = VALUES(switch_mode), review = VALUES(review), by_uid = VALUES(by_uid), updatetime = NOW()`,
  [addDays(today, 3)],
);
ov = await buildCredOverview(user);
assert(ov.plans['dns:1']?.date === addDays(today, 3), '排期落库并能读回');
assert(ov.plans['dns:1']?.window === 'low' && ov.plans['dns:1']?.review === true, '窗口与复核标记一并保存');

// ---------------- 8. 轮换历史 ----------------
await db.query(
  `INSERT INTO ${db.table('cred_rotation')} (cred_key, old_tail, new_tail, ok, note, by_uid, by_name, addtime)
   VALUES ('dns:1', '9f2a', '31c4', 1, '三步验证通过', 1000, '陈默', ?)`,
  [`${addDays(today, -3)} 02:10:00`],
);
ov = await buildCredOverview(user);
assert(ov.history['dns:1']?.length === 1, '轮换历史按 key 归组');
assert(ov.history['dns:1'][0].ok === true && ov.history['dns:1'][0].newTail === '31c4', '历史字段完整');

// ---------------- 9. 影响面排序 ----------------
const noRes = { ...k, key: 'x:9', impact: { domains: 0, sites: 0, certs: 0 } };
assert(urgencyOf(noRes, today) <= 290, '没有资源的钥匙压到 290 以下');
assert(urgencyOf(k, today) > urgencyOf(noRes, today) || stateOf(k, today) === 'fail', '有资源的异常更急');

// ---------------- 10. 路由层：真的发一次请求 ----------------
const Fastify = (await import('fastify')).default;
const credentialRoutes = (await import('../src/routes/credentials.js')).default;
const app = Fastify();
app.decorate('authenticate', async (req: any) => {
  req.user = user;
});
await app.register(credentialRoutes);

const r1 = await app.inject({ method: 'GET', url: '/api/credentials/overview' });
assert(r1.statusCode === 200, `GET /credentials/overview 返回 200（实际 ${r1.statusCode}）`);
assert(r1.json().data.keys.length === 1, '概览接口返回一把钥匙');

const r2 = await app.inject({ method: 'GET', url: '/api/credentials/alerts?key=dns:1' });
assert(r2.statusCode === 200 && Array.isArray(r2.json().data), '告警接口按 key 过滤');

const r3 = await app.inject({ method: 'GET', url: '/api/providers/account?kind=dns&id=999' });
assert(r3.statusCode === 404, '不存在的账户返回 404，不泄露存在性');

const r4 = await app.inject({ method: 'GET', url: '/api/providers/account?kind=dns&id=1' });
assert(r4.statusCode === 200, '账户详情返回 200');
const d4 = r4.json().data;
assert(d4.vault === 'shared', '共享账户的 vault 是 shared');
assert(d4.health && d4.health.ok === false && d4.health.error.type === 'perm', '详情带出最近一次探测的失败归因');
assert(d4.rotation && d4.rotation.newTail === '31c4', '详情带出最近一次轮换');

const r5 = await app.inject({
  method: 'POST',
  url: '/api/credentials/plan',
  payload: { key: 'dns:1', date: today, win: 'low', mode: 'pair' },
});
assert(r5.statusCode === 400 && r5.json().msg.includes('不排今天'), '后端拦住「排到今天」');

// 必须挑一个「只被周末挡住」的日子：年末（12-24～01-02）与月末月初另有更高优先级冻结规则，
// 落在这些窗口里的周末会被后端以冻结原因拒绝，断言就拿不到「周末」这条提示。
const nextWeekend = (() => {
  let d = addDays(today, 1);
  for (let i = 0; i < 60; i++) {
    const w = new Date(`${d}T00:00:00`).getDay();
    if ((w === 0 || w === 6) && frozenOf(d)?.includes('周末')) return d;
    d = addDays(d, 1);
  }
  return d;
})();

// 合法排期要避开所有冻结日（跨年冻结 / 月末结算 / 周末）
const nextWorkday = (() => {
  let d = addDays(today, 1);
  for (let i = 0; i < 60; i++) {
    if (!frozenOf(d)) return d;
    d = addDays(d, 1);
  }
  return d;
})();
const r6 = await app.inject({
  method: 'POST',
  url: '/api/credentials/plan',
  payload: { key: 'dns:1', date: nextWeekend, win: 'low', mode: 'pair' },
});
assert(r6.statusCode === 400 && r6.json().msg.includes('周末'), `后端拦住周末排期（${nextWeekend}：${r6.json().msg}）`);

const r7 = await app.inject({
  method: 'POST',
  url: '/api/credentials/plan',
  payload: { key: 'dns:1', date: nextWorkday, win: 'low', mode: 'pair', review: true },
});
assert(r7.statusCode === 200, `合法排期返回 200（实际 ${r7.statusCode} ${r7.body}）`);

const r8 = await app.inject({ method: 'POST', url: '/api/providers/account/disable', payload: { kind: 'dns', id: 1 } });
assert(r8.statusCode === 200 && r8.json().code === 0, '停用接口可用');
const r9 = await app.inject({ method: 'GET', url: '/api/credentials/overview' });
assert(r9.json().data.keys[0].disabled === true, '停用后概览立即反映');
await app.inject({ method: 'POST', url: '/api/providers/account/enable', payload: { kind: 'dns', id: 1 } });

// ---------------- 11. 探测归因 ----------------
const { classifyProbeError, extractCode, setProbeRunnerForTest } = await import('../src/lib/credentials/probe.js');
const { tailOf, missingFieldsOf, buildSteps, verdictOf } = await import('../src/lib/credentials/rotate.js');
const secret = await import('../src/lib/secret.js');
// 自检不经过 index.ts 的启动流程，这里的根密钥只用于本进程内的加解密往返
secret.setSecretKey('cred-check-test-key-0123456789');

assert(
  classifyProbeError('SignatureDoesNotMatch: Specified signature is not matched').type === 'auth',
  '签名错误归 auth',
);
assert(
  classifyProbeError('Throttling.User: Request was denied due to user flow control').type === 'quota',
  '限流归 quota，不能报成凭据失效',
);
assert(classifyProbeError('403 Forbidden: no permission to list domains').type === 'perm', '403 归 perm');
// 真实探测抓到的原文：阿里云 SDK 只抛 Message，没有 Code，靠词句也得认出来
assert(classifyProbeError('Specified access key is not found.').type === 'auth', '阿里云英文原文归 auth');
assert(classifyProbeError('Invalid request headers').type === 'auth', 'Cloudflare 的 Invalid request headers 归 auth，不进 unknown');
assert(classifyProbeError('The SecretId is not found').type === 'auth', '腾讯云 SecretId 不存在归 auth');
assert(classifyProbeError('The specified secret key is disabled').type === 'auth', '密钥被禁用归 auth');
assert(classifyProbeError('connect ETIMEDOUT 47.88.1.1:443').type === 'net', '连不上归 net');
assert(classifyProbeError('something weird happened').type === 'unknown', '认不出的不硬猜，归 unknown');
assert(
  extractCode('{"Code":"InvalidAccessKeyId.NotFound"}') === 'InvalidAccessKeyId.NotFound',
  'JSON 里的错误码也取得到',
);
assert(verdictOf({ ok: false, ms: 0, resources: 0, error: classifyProbeError('SignatureDoesNotMatch') }).includes('不会变好'), 'auth 的结论是「重试没用」');
assert(verdictOf({ ok: false, ms: 0, resources: 0, error: classifyProbeError('Throttling') }).includes('限流'), '限流的结论是「过几分钟」');

// ---------------- 12. 轮换的纯规则 ----------------
assert(missingFieldsOf('dns', 'aliyun', { AccessKeyId: 'a', AccessKeySecret: '' }).length === 1, '缺 SecretKey 时拦住');
assert(missingFieldsOf('dns', 'aliyun', { AccessKeyId: 'a', AccessKeySecret: 'b' }).length === 0, '填齐后放行');
assert(tailOf({ AccessKeyId: 'LTAI5tOld', AccessKeySecret: 'oldsecret9999' }) === '9999', '尾号取最后一个敏感字段');
const stepsOf = buildSteps({ ok: false, ms: 40, resources: 0, error: { type: 'perm', code: 'Forbidden', text: '403' } }, 'dns');
assert(stepsOf[0].ok === true && stepsOf[1].ok === false && stepsOf[2].ok === false, '权限不足时第二步就红了');

// ---------------- 13. 探测接口 ----------------
await db.query(`UPDATE ${db.table('account')} SET config = ? WHERE id = 1`, [
  secret.encryptConfig({ AccessKeyId: 'LTAI-old-key', AccessKeySecret: 'oldsecret9999' }),
]);

setProbeRunnerForTest(async () => ({ ok: true, ms: 128, resources: 12, error: null }));
const p1 = await app.inject({ method: 'POST', url: '/api/providers/account/probe', payload: { kind: 'dns', id: 1 } });
assert(p1.json().code === 0 && /通了/.test(p1.json().msg), '手动探测通过，文案说读到多少资源');
const p1d = p1.json().data;
assert(p1d.health.ok === true && p1d.health.fails === 0, '探测结果落库并即时反映');
assert(p1d.probes.length === 1 && p1d.probes[0].ok === true, '探测历史写进 cred_probe_log');

setProbeRunnerForTest(async () => ({
  ok: false,
  ms: 90,
  resources: 0,
  error: { type: 'quota', code: 'Throttling', text: 'Throttling.User' },
}));
const p2 = await app.inject({ method: 'POST', url: '/api/providers/account/probe', payload: { kind: 'dns', id: 1 } });
assert(p2.json().code === -1 && p2.json().msg.includes('限流'), '限流时明确说「这不是凭据失效」');
const p2d = p2.json().data;
assert(p2d.health.fails === 1 && p2d.health.error.type === 'quota', '失败次数累加，归因保留');

// ---------------- 14. 轮换全链路：验证 → 备份 → 写回 → 回滚 ----------------
setProbeRunnerForTest(async () => ({ ok: true, ms: 132, resources: 12, error: null }));
const newCred = { AccessKeyId: 'LTAI-new-key', AccessKeySecret: 'newsecret8888' };

const same = await app.inject({
  method: 'POST',
  url: '/api/providers/account/rotate',
  payload: { kind: 'dns', id: 1, mode: 'test', config: { AccessKeyId: 'LTAI-old-key', AccessKeySecret: 'oldsecret9999' } },
});
assert(same.json().code === -1 && same.json().msg.includes('一样'), '没换的凭据拒绝「轮换」，别把 rotated_at 推到今天');

const miss = await (async () => {
  // 空配置的账户才会真的缺字段：mergeMaskedConfig 会用旧值补齐未提交的字段
  await db.query(
    `INSERT INTO ${db.table('account')} (id, type, name, config, remark, addtime, owner_uid, visibility)
     VALUES (3, 'aliyun', '空配置账户', ?, '', NOW(), 0, 'shared')`,
    [secret.encryptConfig({})],
  );
  return app.inject({
    method: 'POST',
    url: '/api/providers/account/rotate',
    payload: { kind: 'dns', id: 3, mode: 'test', config: { AccessKeySecret: 'newsecret8888' } },
  });
})();
assert(miss.json().code === -1 && miss.json().msg.includes('AccessKeyId'), '缺必填字段时指出缺哪个');

const t1 = await app.inject({
  method: 'POST',
  url: '/api/providers/account/rotate',
  payload: { kind: 'dns', id: 1, mode: 'test', config: newCred },
});
assert(t1.json().code === 0 && t1.json().data.applied === false && t1.json().data.steps.length === 3, 'test 只验证三步、不落库');

const beforeCfg = secret.readAccountConfig(
  (await db.queryOne<any>(`SELECT config FROM ${db.table('account')} WHERE id = 1`)).config,
  null,
);
assert(beforeCfg.config.AccessKeySecret === 'oldsecret9999', 'test 之后账户配置没有被改写');

const a1 = await app.inject({
  method: 'POST',
  url: '/api/providers/account/rotate',
  payload: { kind: 'dns', id: 1, mode: 'apply', config: newCred },
});
assert(a1.json().code === 0 && a1.json().data.applied === true, 'apply 完成切换');
assert(a1.json().data.rotation.oldTail === '9999' && a1.json().data.rotation.newTail === '8888', '切换结果带出前后尾号');

const afterCfg = secret.readAccountConfig(
  (await db.queryOne<any>(`SELECT config FROM ${db.table('account')} WHERE id = 1`)).config,
  null,
);
assert(afterCfg.config.AccessKeySecret === 'newsecret8888', '账户配置已换成新钥（密文写回、可解回明文）');

const rbRow: any = await db.queryOne(`SELECT * FROM ${db.table('cred_rollback')} WHERE cred_key = 'dns:1'`);
assert(!!rbRow && rbRow.old_tail === '9999', '旧钥副本已备份');
const rbCfg = secret.readAccountConfig(rbRow.config_enc, null);
assert(rbCfg.state === 'ok' && rbCfg.config.AccessKeySecret === 'oldsecret9999', '备份是可解密的完整旧配置');

const rotRows: any[] = await db.query(`SELECT * FROM ${db.table('cred_rotation')} WHERE cred_key = 'dns:1' ORDER BY id DESC`);
assert(rotRows.length === 2 && rotRows[0].old_tail === '9999', '轮换历史新增一条，记的是旧钥尾号');
const pr: any = await db.queryOne(`SELECT ok, fails FROM ${db.table('cred_probe')} WHERE cred_key = 'dns:1'`);
assert(Number(pr.ok) === 1 && Number(pr.fails) === 0, '切换后探测状态立即转好，不再拿旧失败报警');

const rb1 = await app.inject({ method: 'POST', url: '/api/providers/account/rollback', payload: { kind: 'dns', id: 1 } });
assert(rb1.json().code === 0, `回滚成功（${rb1.json().msg}）`);
const backCfg = secret.readAccountConfig(
  (await db.queryOne<any>(`SELECT config FROM ${db.table('account')} WHERE id = 1`)).config,
  null,
);
assert(backCfg.config.AccessKeySecret === 'oldsecret9999', '回滚后账户配置回到旧钥');
assert(!(await db.queryOne(`SELECT 1 AS x FROM ${db.table('cred_rollback')} WHERE cred_key = 'dns:1'`)), '回滚后副本删除');
const rb2 = await app.inject({ method: 'POST', url: '/api/providers/account/rollback', payload: { kind: 'dns', id: 1 } });
assert(rb2.statusCode === 404, '没有副本时回滚返回 404');

// ---------------- 15. 验证不了的类型不许换 ----------------
await db.query(
  `INSERT INTO ${db.table('account')} (id, type, name, config, remark, addtime, owner_uid, visibility)
   VALUES (2, 'nosuchtype', '未知厂商', ?, '', NOW(), 0, 'shared')`,
  [secret.encryptConfig({ AccessKeyId: 'x', AccessKeySecret: 'y' })],
);
setProbeRunnerForTest(null);
const u1 = await app.inject({
  method: 'POST',
  url: '/api/providers/account/rotate',
  payload: { kind: 'dns', id: 2, mode: 'apply', config: { AccessKeyId: 'x2', AccessKeySecret: 'y2' } },
});
assert(u1.json().code === -1 && u1.json().msg.includes('没法验证'), '不支持探测的类型拒绝轮换，不把盲切包装成验证通过');

// ---------------- 16. 定时探测与回滚清理 ----------------
const { probeDueCredentials, cleanExpiredRollbacks } = await import('../src/lib/credentials/probeTask.js');
// 桩要按类型分流：默认全绿会把「不支持探测的厂商」也说成探通了，正好掩盖要验的分支
setProbeRunnerForTest(async (_source, type) =>
  type === 'nosuchtype'
    ? { ok: true, ms: 0, resources: 0, error: { type: 'unsupported' as const, code: 'UNSUPPORTED', text: '不支持' } }
    : { ok: true, ms: 61, resources: 3, error: null },
);
const sweep = await probeDueCredentials(10);
// dns:1 刚探过（6 小时窗口内）不重复；dns:3 从未探测过、dns:2 不支持探测
assert(sweep.checked === 1, `只探到期的那几把（实际 ${sweep.checked}）`);
assert(sweep.skipped === 1, `不支持的厂商跳过（实际 ${sweep.skipped}）`);
const p3: any = await db.queryOne(`SELECT ok FROM ${db.table('cred_probe')} WHERE cred_key = 'dns:3'`);
assert(Number(p3?.ok) === 1, '定时探测结果落表');
assert(
  !(await db.queryOne(`SELECT 1 AS x FROM ${db.table('cred_probe')} WHERE cred_key = 'dns:2'`)),
  '不支持的厂商不写探测记录，避免盖假合格章',
);
assert(
  !(await db.queryOne(`SELECT 1 AS x FROM ${db.table('cred_probe_log')} WHERE cred_key = 'dns:2'`)),
  '不支持的类型也不写历史',
);

await db.query(
  `INSERT INTO ${db.table('cred_rollback')} (cred_key, config_enc, old_tail, new_tail, expire_at, by_uid, addtime)
   VALUES ('dns:9', '', '0000', '1111', ?, 0, NOW())`,
  [`${addDays(today, -1)} 00:00:00`],
);
await cleanExpiredRollbacks();
assert(
  !(await db.queryOne(`SELECT 1 AS x FROM ${db.table('cred_rollback')} WHERE cred_key = 'dns:9'`)),
  '过期的回滚副本被清掉：不长期留一把已经不该用的旧钥匙',
);
setProbeRunnerForTest(null);

await app.close();

console.log('\n凭据中心自检全部通过');
