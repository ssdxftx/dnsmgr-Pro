// 任务心跳与审计活跃度自检：两个只读接口，验证的是「聚合口径」而不是「能不能返回」。
// 重点：
//   · 无日志 ≠ 没执行（成功探测大多不写日志），过去的天只能是「无记录」
//   · 切换动作是「部分成功」：主 IP 坏了，但服务已经切到备用
//   · 小时桶不能错位（字符串切片 vs 时区）
//   · 普通用户的活跃度只能统计自己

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-ops-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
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

const admin = await db.queryOne<any>('SELECT id, username, level, is_super FROM dnsmgr_user LIMIT 1');
const pad = (n: number) => String(n).padStart(2, '0');
const dstr = (offset: number, h = 10, m = 0) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(h)}:${pad(m)}:00`;
};
const dayOf = (offset: number) => dstr(offset).slice(0, 10);
const nowSec = Math.floor(Date.now() / 1000);

// ---------------- 1. 任务心跳 ----------------
// 切换任务在 sctask 表，执行时间存的是 int 时间戳——这是最容易读错的一列：
// 同一套「取日期」的代码，遇到 int 会得到 "1765..." 这种字符串，整条心跳因此全灰。
await db.query(
  `INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, switchtype, switchdate, switchtime, value, line, addtime, updatetime, nexttime, retry, active, recordinfo, remark, owner_uid)
   VALUES (1,1,'www','r1',1,0,0,NULL,'02:00','1.1.1.1','',?,?,?,0,1,'','',0)`,
  [nowSec - 86400 * 30, nowSec, nowSec + 3600],
);
// 昨天跑过、今天还没到时间：今天是「还没执行」，不是正常
await db.query(
  `INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, switchtype, switchdate, switchtime, value, line, addtime, updatetime, nexttime, retry, active, recordinfo, remark, owner_uid)
   VALUES (2,1,'@','r2',1,0,0,NULL,'02:00','3.3.3.3','',?,?,?,0,1,'','',0)`,
  [nowSec - 86400 * 30, nowSec - 86400, nowSec + 600],
);
await db.query(
  `INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, switchtype, switchdate, switchtime, value, line, addtime, updatetime, nexttime, retry, active, recordinfo, remark, owner_uid)
   VALUES (3,1,'img','r3',1,0,0,NULL,'02:00','5.5.5.5','',?,?,0,0,0,'','',0)`,
  [nowSec - 86400 * 30, nowSec - 86400 * 3],
);

// 单次执行（type=0）：今天没跑不是漏跑
await db.query(
  `INSERT INTO ${T('sctask')} (id, did, rr, recordid, type, cycle, switchtype, switchdate, switchtime, value, line, addtime, updatetime, nexttime, retry, active, recordinfo, remark, owner_uid)
   VALUES (4,1,'once','r4',0,0,0,NULL,'02:00','9.9.9.9','',?,?,0,0,1,'','',0)`,
  [nowSec - 86400 * 30, nowSec - 86400 * 2],
);

await db.query(
  `INSERT INTO ${T('optimizeip')} (id,did,rr,type,ip_type,cdn_type,recordnum,ttl,remark,addtime,updatetime,status,active,errmsg)
   VALUES (1,1,'@',0,'ipv4',1,2,600,'',?,?,0,1,'')`,
  [dstr(-10), dstr(0, 7)],
);
await db.query(
  `INSERT INTO ${T('optimizeip')} (id,did,rr,type,ip_type,cdn_type,recordnum,ttl,remark,addtime,updatetime,status,active,errmsg)
   VALUES (2,1,'@',0,'ipv4',1,2,600,'',?,?,2,1,'采集失败')`,
  [dstr(-10), dstr(0, 7)],
);
await db.query(
  `INSERT INTO ${T('dns_check_task')} (id,name,did,uid,sub,types,cycle,interval_min,run_time,notice_email,active,last_run,last_status,issue_count,next_run,addtime)
   VALUES (1,'主域解析',1,0,'@','A','daily',0,'04:00','',1,?,0,2,?,?)`,
  [dstr(0, 4), dstr(1, 4), dstr(-30)],
);
await db.query(
  `INSERT INTO ${T('cert_deploy')} (id,aid,oid,issuetime,config,remark,addtime,lasttime,processid,status,error,active,retry,retrytime,islock,locktime,issend,info)
   VALUES (1,1,1,NULL,'','',?,?,'',1,'',1,0,NULL,0,NULL,1,'')`,
  [dstr(-5), dstr(0, 6)],
);
await db.query(
  `INSERT INTO ${T('cdn_preheat_task')} (id,name,urls,op,cycle,interval_min,run_time,active,last_run,next_run,addtime)
   VALUES (1,'首页预热','https://a.test/','preheat','daily',0,'03:00',1,?,?,?)`,
  [dstr(0, 3), dstr(1, 3), dstr(-9)],
);

const h = await buildTaskHealth({ uid: admin.id, level: 2 });
assert(h.days.length === 7, '心跳返回 7 天');
assert(h.days[6] === dayOf(0).slice(5), `最后一格是今天（${h.days[6]}）`);

const sw1 = h.beats['switch-1'];
assert(Boolean(sw1) && sw1.code.length === 7, 'switch-1 有 7 位编码');
assert(sw1.code[6] === 's', '切换任务今天执行过 → 正常');
assert(sw1.times[6].includes(':'), `今天那格带具体时刻（${sw1.times[6]}）`);
/*
 * 历史那 6 格：任务启用中、日表里没有那几天的记录 → 记 '?'（没有记录）。
 * 第 68 阶段之前这里断言的是 '-'，但 '-' 现在专指「当时没在运行」——
 * 一个启用中的任务说它「当时没在运行」是错的，说「没有记录」才对。
 */
assert(sw1.code.slice(0, 6) === '??????', `启用中但无逐日记录的历史格记 ?（实际 ${sw1.code.slice(0, 6)}）`);
assert(!sw1.code.includes('-'), '启用中的任务不该出现「当时没在运行」');

assert(h.beats['switch-2'].code[6] === 'm', '昨天跑过、今天还没执行 → 记未执行，不当成正常');
assert(h.beats['switch-3'].code[6] === '-', '停用任务记「无记录」，不当成漏跑');
assert(h.beats['switch-4'].code[6] === '-', '单次执行的任务今天没跑也是「无记录」：它没有计划，谈不上漏');

assert(h.beats['optimize-1'].code[6] === 's', '优选任务今天执行且无错误 → 正常');
assert(h.beats['optimize-2'].code[6] === 'f', '优选任务采集失败 → 失败');
// 检测跑完了、只是发现 3 条解析不对：这是部分成功，不是失败。
// 记成 f 会让「今天有几个任务没跑起来」虚高——那个数是要用来判断要不要半夜起床的。
assert(h.beats['check-1'].code[6] === 'p', '解析检测有异常条目 → 部分成功，不是失败');
assert(h.beats['deploy-1'].code[6] === 's', '部署任务今天成功');
assert(h.beats['preheat-1'].code[6] === 's', '预热任务今天执行');

// ---------------- 2. 审计活跃度 ----------------
const adminId = Number(admin.id);
const guestId = 2000;
await db.query(
  `INSERT INTO ${T('user')} (id, username, password, level, is_super, regtime) VALUES (?, 'guest', 'x', 1, 0, ?)`,
  [guestId, dstr(-30)],
);

const log = async (uid: number, name: string, action: string, at: string) => {
  await db.query(
    `INSERT INTO ${T('audit_log')} (uid, username, module, action, method, path, result, addtime)
     VALUES (?,?,?,?,'POST','/api/x',1,?)`,
    [uid, name, action.split('.')[0], action, at],
  );
};
await log(adminId, 'admin', 'dns.record.update', dstr(0, 10, 5));
await log(adminId, 'admin', 'dns.record.update', dstr(0, 10, 20));
await log(adminId, 'admin', 'dns.record.update', dstr(0, 10, 40));
await log(adminId, 'admin', 'cert.issue', dstr(0, 14, 10));
await log(adminId, 'admin', 'auth.login', dstr(-1, 9, 0));
await log(guestId, 'guest', 'auth.login', dstr(-2, 11, 0));

const Fastify = (await import('fastify')).default;
const auditRoutes = (await import('../src/routes/audit.js')).default;
const taskHealthRoutes = (await import('../src/routes/taskHealth.js')).default;
const app = Fastify();
let current: any = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
app.decorate('authenticate', async (req: any) => {
  req.user = current;
});
await app.register(auditRoutes);
await app.register(taskHealthRoutes);

const a1 = await app.inject({ method: 'GET', url: '/api/audit/activity' });
assert(a1.statusCode === 200 && a1.json().code === 0, 'GET /audit/activity 返回 200');
const act = a1.json().data;
assert(act.days.length === 7, '活动热力 7 天');
assert(act.days[6].hours[10] === 3, `今天 10 点 3 条（实际 ${act.days[6].hours[10]}）`);
assert(act.days[6].hours[14] === 1 && act.days[5].hours[9] === 1, '其它小时与昨天各归各位');
assert(act.days[6].label === '今天' && act.days[5].label === '昨天', '最近两天用「今天 / 昨天」，其余用星期');
assert(act.users[0].count === 5 && act.users[0].name === 'admin', '操作者按事件数排序');
assert(act.users[0].role === '管理员', '角色由 user.level 补齐');
assert(act.actions[0].action === 'dns.record.update' && act.actions[0].count === 3, '高频动作按次数排序');
assert(act.actions.length <= 6, '高频动作最多 6 条');

current = { uid: guestId, username: 'guest', level: 1, is_super: 0 };
const a2 = await app.inject({ method: 'GET', url: '/api/audit/activity' });
const mine = a2.json().data;
const total = mine.days.reduce((n: number, d: any) => n + d.hours.reduce((x: number, y: number) => x + y, 0), 0);
assert(total === 1, `普通用户只统计自己的 1 条（实际 ${total}）`);
assert(mine.users.length === 1 && mine.users[0].name === 'guest', '操作者列表也只含自己');

// 任务心跳按可见资产过滤：五类都齐只有管理员能看到，普通用户没有预热门户和共享任务
current = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const t1 = await app.inject({ method: 'GET', url: '/api/tasks/health' });
assert(t1.statusCode === 200 && t1.json().code === 0, 'GET /tasks/health 通过路由返回 200');
assert(Object.keys(t1.json().data.beats).length >= 7, '五类任务都在心跳里');

await app.close();
console.log('\n任务心跳与审计活跃度自检全部通过。');
