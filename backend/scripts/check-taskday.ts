// 任务逐日记录自检：验「历史那几格到底是真记录还是空白」，以及三件最容易做错的事。
//
//   · 无记录被当成失败——任务页会满屏红色，运维开始忽略红色
//   · 无记录被当成成功——比红色更糟，绿格子是假的
//   · 当天先成功后失败，却记成成功——那天确实有东西没做对
//
// 另外验降级：日表不存在时（升级过程中先起服务再迁移）心跳不能整页崩。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-taskday-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { recordRun, readDays, archiveToday, pruneOld, dayKeyOf } = await import('../src/lib/tasks/dayLog.js');
const { buildTaskHealth } = await import('../src/lib/tasks/health.js');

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

const dayKey = (offset = 0) => dayKeyOf(new Date(Date.now() + offset * 86400_000));
const dt = (d: string) => `${d} 00:00:00`;
const nowSec = Math.floor(Date.now() / 1000);

// ---------------- 1. 空库：日表是空的，心跳不能崩 ----------------
{
  const h = await buildTaskHealth();
  assert(h.days.length === 7, '心跳仍然返回 7 天');
  assert(h.recordedDays === 0, '空库 recordedDays = 0，不是 7');
  assert(h.sinceDay === '', '空库 sinceDay 为空——没有记录就不能说「从哪天开始」');
}

// ---------------- 2. 打点：一行一次，累加次数 ----------------
await recordRun('switch', 1, 's');
{
  const rows = await readDays([dayKey()]);
  const cell = rows.get('switch-1')?.get(dayKey());
  assert(!!cell, '打点后日表有当天的行');
  assert(cell!.runs === 1, '第一次执行 runs = 1');
  assert(cell!.state === 's', '成功记 s');
}

await recordRun('switch', 1, 's');
{
  const cell = (await readDays([dayKey()])).get('switch-1')?.get(dayKey());
  assert(cell!.runs === 2, '同一天再跑一次 runs = 2（不是插两行）');
}

// ---------------- 3. 当天先成功后失败：记失败 ----------------
await recordRun('switch', 1, 'f', '切换后校验不通过');
{
  const cell = (await readDays([dayKey()])).get('switch-1')?.get(dayKey());
  assert(cell!.state === 'f', '当天先成功后失败 → 记 f：那天确实有东西没做对');
  assert(cell!.note.includes('校验'), '失败原因落库，抽屉里能看见');
}

// 反过来：先失败后成功，仍然记失败——不能因为后来又跑通就把那天的红抹掉
await recordRun('switch', 1, 's');
{
  const cell = (await readDays([dayKey()])).get('switch-1')?.get(dayKey());
  assert(cell!.state === 'f', '先失败后成功仍记 f，不抹掉当天的问题');
  assert(cell!.runs === 4, 'runs 继续累加（4 次）');
}

// ---------------- 4. 部分成功低于失败、高于成功 ----------------
await recordRun('check', 7, 'p', '2 条异常');
await recordRun('check', 7, 's');
{
  const cell = (await readDays([dayKey()])).get('check-7')?.get(dayKey());
  assert(cell!.state === 'p', '部分成功不会被后来的成功覆盖');
}

// ---------------- 5. 非法 task_id 不写 ----------------
await recordRun('switch', 0, 's');
await recordRun('switch', Number.NaN, 's');
{
  const rows = await db.query<any>(`SELECT * FROM ${T('task_day')} WHERE task_id = 0 OR task_id IS NULL`);
  assert(rows.length === 0, 'task_id 为 0 / NaN 时不落行');
}

// ---------------- 6. 心跳读日表：3 天前的失败要出现在第 4 格 ----------------
const THREE_AGO = dayKey(-3);
await db.query(
  `INSERT INTO ${T('task_day')} (kind, task_id, day, state, runs, last_at, note, updatetime)
   VALUES ('switch', 9, ?, 'f', 3, ?, '厂商接口 502', ?)`,
  [THREE_AGO, `${THREE_AGO} 08:12:00`, `${THREE_AGO} 08:12:00`],
);
// 主表里这条任务是启用中的周期任务，但最后一次执行是今天——历史那几格只能靠日表
await db.query(
  `INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, addtime, updatetime, active)
   VALUES (9, 1, 'w9', 'r9', 1, 1, ?, ?, 1)`,
  [nowSec - 86400 * 400, nowSec - 3600],
);
await db.query(
  `INSERT INTO ${T('domain')} (id, aid, cid, name, addtime, expiretime) VALUES (1, 1, 0, 'a.com', ?, ?)`,
  [dt(dayKey(-400)), dt(dayKey(200))],
);
await db.query(
  `INSERT INTO ${T('account')} (id, type, name, config, remark, addtime, owner_uid, visibility)
   VALUES (1, 'dnspod', '主账户', '', '', ?, 1, 'shared')`,
  [dt(dayKey(-400))],
);

{
  const h = await buildTaskHealth();
  const code = h.beats['switch-9'].code;
  assert(code.length === 7, '7 个字符');
  const idx = h.days.findIndex((d) => d === THREE_AGO.slice(5));
  // days 里是 MM-DD，用下标定位
  assert(idx >= 0, `3 天前在窗口内（${THREE_AGO.slice(5)}）`);
  assert(code[idx] === 'f', `3 天前那一格是 f（实际 ${code[idx]}）`);
  assert(code[6] === 's', '今天这一格走主表：1 小时前执行过，记 s');
  assert(h.beats['switch-9'].times[idx].includes('厂商接口 502'), '那一格带上当天失败原因');
}

// ---------------- 7. 无记录的历史格：启用中记 ?，停用记 - ----------------
{
  const h = await buildTaskHealth();
  const code = h.beats['switch-9'].code;
  // 除 3 天前和今天，其余 5 格都应该在「?'（无记录，因为任务启用中）
  const others = [...code].filter((c, i) => i !== 3 && i !== 6);
  assert(others.every((c) => c === '?'), `其余 5 格是 ?（无记录），实际 ${others.join('')}`);
}
await db.query(`INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, addtime, updatetime, active)
   VALUES (10, 1, 'w10', 'r10', 1, 1, ?, ?, 0)`, [nowSec - 86400 * 400, nowSec - 86400 * 3]);
{
  const h = await buildTaskHealth();
  const code = h.beats['switch-10'].code;
  assert(code === '-------', `停用任务整条都是 -（当时没在运行），实际 ${code}`);
}

// ---------------- 8. 覆盖率：recordedDays 与 sinceDay ----------------
{
  const h = await buildTaskHealth();
  // 有记录的两天：3 天前（手工造的 switch-9）和今天（switch-1 / check-7）
  assert(h.recordedDays === 2, `7 天里有 2 天存在记录（实际 ${h.recordedDays}）`);
  assert(h.sinceDay === THREE_AGO, `sinceDay 是最早那条记录的日期（实际 ${h.sinceDay}）`);
}

// ---------------- 9. 兜底补齐：主表执行过但没打点的补上 ----------------
await db.query(
  `INSERT INTO ${T('optimizeip')} (id, did, rr, type, ip_type, remark, addtime, updatetime, status, active, errmsg)
   VALUES (11, 1, '@', 1, 'IPV4', '优选', ?, ?, 2, 1, '拉取 IP 列表超时')`,
  [dt(dayKey(-50)), dt(dayKey())],
);
{
  const added = await archiveToday();
  assert(added >= 1, `从主表补齐了 ${added} 条当日记录`);
  const cell = (await readDays([dayKey()])).get('optimize-11')?.get(dayKey());
  assert(!!cell, '补齐后日表有这条任务今天的行');
  assert(cell!.state === 'f', '主表 status=2 且带 errmsg → 补成失败');
  assert(cell!.note.includes('补齐'), '补齐的行标注来源，与执行器打点的区分开');
}

// 再跑一次不该重复补（否则每 10 分钟补一条，runs 会虚涨）
{
  const before = (await readDays([dayKey()])).get('optimize-11')?.get(dayKey())!.runs;
  await archiveToday();
  const after = (await readDays([dayKey()])).get('optimize-11')?.get(dayKey())!.runs;
  assert(before === after, `重复归档不增加 runs（${before} → ${after}）`);
}

// 停用的任务不补：它今天的时间戳可能只是被停用时改的
await db.query(
  `INSERT INTO ${T('optimizeip')} (id, did, rr, type, ip_type, remark, addtime, updatetime, status, active, errmsg)
   VALUES (12, 1, '@', 1, 'IPV4', '停用的', ?, ?, 1, 0, NULL)`,
  [dt(dayKey(-50)), dt(dayKey())],
);
{
  await archiveToday();
  const cell = (await readDays([dayKey()])).get('optimize-12')?.get(dayKey());
  assert(!cell, '停用任务不参与补齐');
}

// ---------------- 10. 清理：120 天前的行删掉，近的留着 ----------------
await db.query(
  `INSERT INTO ${T('task_day')} (kind, task_id, day, state, runs, last_at, note, updatetime)
   VALUES ('switch', 99, ?, 's', 1, ?, '', ?)`,
  [dayKey(-200), `${dayKey(-200)} 00:00:00`, `${dayKey(-200)} 00:00:00`],
);
{
  const removed = await pruneOld(120);
  assert(removed >= 1, `清理掉 ${removed} 条超期记录`);
  const left = await db.query<any>(`SELECT * FROM ${T('task_day')} WHERE task_id = 99`);
  assert(left.length === 0, '200 天前的行已删除');
  const keep = await db.query<any>(`SELECT * FROM ${T('task_day')} WHERE task_id = 1`);
  assert(keep.length > 0, '当天的行不受清理影响');
}

// ---------------- 11. 降级：日表不在时心跳照常返回 ----------------
await db.query(`DROP TABLE ${T('task_day')}`);
{
  const h = await buildTaskHealth();
  assert(h.beats['switch-9'].code.endsWith('s'), '日表缺失时心跳仍返回（今天那格走主表）');
  assert(h.recordedDays === 0, '日表缺失时 recordedDays = 0');
  const rows = await readDays([dayKey()]);
  assert(rows.size === 0, 'readDays 在表缺失时返回空 Map，不抛错');
  // 打点也不该抛
  await recordRun('switch', 1, 's');
  assert(true, '日表缺失时打点静默跳过，不影响任务执行');
}

console.log('\n任务逐日记录自检全部通过。');
if (process.env.TASKDAY_KEEP) console.log('数据目录：' + dir);
