// 告警中心自检：在真实 SQLite 上把「派生 → 合成 → 认领 / 静默 / 关闭 / 误报」跑一遍。
// 重点验的不是「接口返回 200」，而是几处最容易静默错掉的判断：
//   · status=1 是「已切到备用」而不是「站点挂了」
//   · 同一对象的告警编号必须稳定，否则认领会认到另一条上
//   · 凭据类静默上限由后端说了算（泄露处置根本不允许静默）
//   · 普通用户看不到别人域名上的告警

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-alert-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { deriveAlerts } = await import('../src/lib/alerts/derive.js');
const { buildAlertOverview, silenceCapOf } = await import('../src/lib/alerts/overview.js');
const { todayStr, addDays } = await import('../src/lib/credentials/state.js');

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

// ---------------- 1. 建表 ----------------
const tables = await db.query<any>(`SELECT name FROM sqlite_master WHERE type = 'table'`);
const names = new Set(tables.map((r) => String(r.name)));
assert(names.has(T('alert_state')), '迁移后存在 alert_state 表');
assert(!names.has(T('alert')), '没有落一份告警副本——告警是派生的，副本只会与源头走偏');

// ---------------- 2. 造数据 ----------------
const admin = await db.queryOne<any>('SELECT id, username, level, is_super FROM dnsmgr_user LIMIT 1');
assert(admin && Number(admin.is_super) === 1, '安装后存在超级管理员');
const today = todayStr();
const nowSec = Math.floor(Date.now() / 1000);
const dt = (d: string) => `${d} 00:00:00`;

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
  `INSERT INTO ${T('domain')} (id, aid, cid, name, addtime, expiretime) VALUES (2, 1, 0, 'b.com', ?, ?)`,
  [dt(addDays(today, -300)), dt(addDays(today, 120))],
);

// 任务 1：已切备用（status=1），服务没断
await db.query(
  `INSERT INTO ${T('dmtask')} (id, did, rr, recordid, type, main_value, backup_value, checktype, checkurl, tcpport,
     frequency, cycle, timeout, remark, proxy, cdn, addtime, checktime, checknexttime, switchtime, errcount, status, active, recordinfo, owner_uid)
   VALUES (1, 1, 'www', 'r1', 1, '1.1.1.1', '2.2.2.2', 0, 'https://www.a.com', 443,
     5, 3, 10, '主站', 0, 0, ?, ?, ?, ?, 3, 1, 1, '', 0)`,
  [nowSec - 86400, nowSec - 600, nowSec + 300, nowSec - 900],
);
// 任务 2：在失败累积，还没到切换阈值
await db.query(
  `INSERT INTO ${T('dmtask')} (id, did, rr, recordid, type, main_value, backup_value, checktype, checkurl, tcpport,
     frequency, cycle, timeout, remark, proxy, cdn, addtime, checktime, checknexttime, switchtime, errcount, status, active, recordinfo, owner_uid)
   VALUES (2, 2, '@', 'r2', 1, '3.3.3.3', '4.4.4.4', 0, 'https://b.com', 80,
     5, 3, 10, '副站', 0, 0, ?, ?, ?, 0, 2, 0, 1, '', 0)`,
  [nowSec - 86400, nowSec - 120, nowSec + 180],
);
// 任务 3：一切正常，不该出现在告警里
await db.query(
  `INSERT INTO ${T('dmtask')} (id, did, rr, recordid, type, main_value, backup_value, checktype, checkurl, tcpport,
     frequency, cycle, timeout, remark, proxy, cdn, addtime, checktime, checknexttime, switchtime, errcount, status, active, recordinfo, owner_uid)
   VALUES (3, 2, 'ok', 'r3', 1, '5.5.5.5', '', 0, 'https://ok.b.com', 80,
     5, 3, 10, '', 0, 0, ?, ?, ?, 0, 0, 0, 1, '', 0)`,
  [nowSec - 86400, nowSec - 60, nowSec + 240],
);

// 证书：一张自动续签但只剩 5 天（续签链路有问题）、一张签发失败、一张健康
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, keytype, keysize, addtime, updatetime, processid, issuetime, expiretime,
     issuer, status, error, isauto, retry, retry2, islock, issend, info, dns)
   VALUES (1, 1, 'RSA', '2048', ?, ?, '', ?, ?, 'ZeroSSL', 3, '', 1, 0, 0, 0, 1, '', '{}')`,
  [dt(addDays(today, -85)), dt(addDays(today, -84)), dt(addDays(today, -85)), dt(addDays(today, 5))],
);
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, keytype, keysize, addtime, updatetime, processid, issuetime, expiretime,
     issuer, status, error, isauto, retry, retry2, islock, issend, info, dns)
   VALUES (2, 1, 'RSA', '2048', ?, ?, '', NULL, NULL, '', -1, 'DNS-01 校验失败：TXT 记录未生效', 1, 2, 0, 0, 1, '', '{}')`,
  [dt(addDays(today, -2)), dt(addDays(today, -1))],
);
await db.query(
  `INSERT INTO ${T('cert_order')} (id, aid, keytype, keysize, addtime, updatetime, processid, issuetime, expiretime,
     issuer, status, error, isauto, retry, retry2, islock, issend, info, dns)
   VALUES (3, 1, 'RSA', '2048', ?, ?, '', ?, ?, 'DigiCert', 3, '', 1, 0, 0, 0, 1, '', '{}')`,
  [dt(addDays(today, -10)), dt(addDays(today, -9)), dt(addDays(today, -10)), dt(addDays(today, 80))],
);
await db.query(
  `INSERT INTO ${T('cert_domain')} (oid, domain, sort) VALUES (1,'a.com',0),(1,'www.a.com',1),(2,'b.com',0),(3,'b.com',0)`,
);

// 凭据：一把探测失败（auth）
await db.query(
  `INSERT INTO ${T('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
   VALUES ('dns:1', 0, 'auth', 'InvalidAccessKeyId.NotFound', 'Specified access key is not found.', 189, 2, ?)`,
  [`${today} 00:30:00`],
);

const user = { uid: admin.id, username: 'admin', level: 2, is_super: 1, jti: '' };

// ---------------- 3. 派生 ----------------
const all = await deriveAlerts(user);
const bySrc = (s: string) => all.filter((a) => a.src === s);
assert(all.length >= 5, `派生出的告警数量合理（实际 ${all.length}）`);
assert(bySrc('cred').length === 1, '凭据失效派生 1 条');
assert(bySrc('task').length === 2, '两个异常任务各派生 1 条（正常任务不派生）');
assert(bySrc('domain').length === 1, '只有 5 天后到期的那条域名进告警，120 天的不进');
assert(bySrc('cert').length === 2, '签发失败与即将到期各 1 条（80 天那张不进）');

const switched = bySrc('task').find((a) => a.target.name.startsWith('www.'))!;
assert(switched.sev === 'major', '已切备用的任务不是 P1：服务还在，坏的是主 IP');
assert(switched.title.includes('已切到备用'), 'status=1 读作「已切到备用」，不读作「站点挂了」');
assert(switched.summary.includes('2.2.2.2'), '摘要里写清备用 IP 是哪个');

const pending = bySrc('task').find((a) => a.target.name === 'b.com')!;
assert(pending.sev === 'minor', '还在失败累积、未切换的任务是 minor');

const dom = bySrc('domain')[0];
assert(dom.sev === 'major', '域名剩 5 天是 major');
assert(dom.title.includes('还有 5 天到期'), `到期文案带具体天数（实际「${dom.title}」）`);

const certExp = bySrc('cert').find((a) => a.fp.startsWith('cert-expire'))!;
assert(certExp.sev === 'critical', '证书剩 5 天是 critical：到点浏览器直接拦');
assert(certExp.summary.includes('自动续签开着'), '自动续签开着却没续上，摘要要说清这是链路问题');

const certFail = bySrc('cert').find((a) => a.fp.startsWith('cert-fail'))!;
assert(certFail.sev === 'major' && certFail.summary.includes('DNS-01'), '签发失败带厂商原文');

assert(new Set(all.map((a) => a.id)).size === all.length, '所有告警编号互不重复');

// 编号稳定：刷新两次拿到的是同一个 id，否则认领会认到另一条上
const again = await deriveAlerts(user);
assert(JSON.stringify(again.map((a) => a.id)) === JSON.stringify(all.map((a) => a.id)), '两次派生的编号顺序完全一致');

// ---------------- 4. 合成 ----------------
const ov = await buildAlertOverview(user);
assert(ov.alerts.length >= 5 && ov.rules.length === 4, 'overview 带告警与规则');
assert(ov.me.role === '管理员', 'me 按 level 给角色名');
assert(ov.caps.failed === 240 && ov.caps.leaked === 0, '口径表随接口下发，前端不写死');

// ---------------- 5. 路由层 ----------------
const Fastify = (await import('fastify')).default;
const alertRoutes = (await import('../src/routes/alerts.js')).default;
const app = Fastify();
let current: any = user;
app.decorate('authenticate', async (req: any) => {
  req.user = current;
});
await app.register(alertRoutes);

const g1 = await app.inject({ method: 'GET', url: '/api/alerts/overview' });
assert(g1.statusCode === 200 && g1.json().code === 0, 'GET /alerts/overview 返回 200');
const body = g1.json().data;
assert(body.alerts.some((a: any) => a.credKind === 'failed'), '凭据失效出现在告警列表里');

// 认领
const target = body.alerts.find((a: any) => a.sev === 'major' && a.src === 'task');
const a1 = await app.inject({ method: 'POST', url: '/api/alerts/ack', payload: { id: target.id } });
assert(a1.json().code === 0, '认领成功');
const g2 = await app.inject({ method: 'GET', url: '/api/alerts/overview' });
const afterAck = g2.json().data.alerts.find((a: any) => a.id === target.id);
assert(afterAck.state === 'acked' && afterAck.ackBy === 'admin', '认领后状态与认领人都落库');
assert(typeof afterAck.ackMinAgo === 'number' && afterAck.ackMinAgo <= 1, '认领时间按分钟回传');

const a2 = await app.inject({ method: 'POST', url: '/api/alerts/ack', payload: { id: target.id } });
assert(a2.json().code === 0 && String(a2.json().msg).includes('已经认领'), '重复认领是幂等的，不报错');

// 静默：普通告警 60 分钟
const s1 = await app.inject({ method: 'POST', url: '/api/alerts/silence', payload: { id: target.id, minutes: 60, reason: '正在处理主 IP' } });
assert(s1.json().code === 0, '静默 60 分钟成功');
const g3 = await app.inject({ method: 'GET', url: '/api/alerts/overview' });
assert(g3.json().data.alerts.find((a: any) => a.id === target.id).state === 'silenced', '静默后状态是 silenced');
assert(g3.json().data.silences.some((s: any) => s.id === target.id && s.remainMin > 50), '静默出现在静默列表里');

// 静默上限：凭据 failed 最多 240 分钟
const cred = body.alerts.find((a: any) => a.credKind === 'failed');
assert(silenceCapOf(cred) === 240, '凭据失效的静默上限是 240 分钟');
const s2 = await app.inject({ method: 'POST', url: '/api/alerts/silence', payload: { id: cred.id, minutes: 300, reason: '想静一天' } });
assert(s2.json().code === -1 && s2.json().msg.includes('4 小时'), `超过上限被拒并说明上限（实际「${s2.json().msg}」）`);
const s3 = await app.inject({ method: 'POST', url: '/api/alerts/silence', payload: { id: cred.id, minutes: 30, reason: '' } });
assert(s3.json().code === -1 && s3.json().msg.includes('为什么'), '静默必须写理由');

// 关闭：必须写说明
const r1 = await app.inject({ method: 'POST', url: '/api/alerts/resolve', payload: { id: target.id, note: '' } });
assert(r1.json().code === -1, '关闭时必须写一句处理说明');
const r2 = await app.inject({ method: 'POST', url: '/api/alerts/resolve', payload: { id: target.id, note: '已把主 IP 修好，切回来了' } });
assert(r2.json().code === 0, '写清说明后可以关闭');
const g4 = await app.inject({ method: 'GET', url: '/api/alerts/overview' });
const closed = g4.json().data.alerts.find((a: any) => a.id === target.id);
assert(closed.state === 'resolved' && closed.closeNote.includes('修好'), '关闭后带恢复说明');
assert(g4.json().data.rules[3].hits24h >= 1, '自动关闭规则里的 24 小时命中数来自真实动作');

// 误报
const other = body.alerts.find((a: any) => a.src === 'domain');
const f1 = await app.inject({ method: 'POST', url: '/api/alerts/false', payload: { id: other.id, reason: '域名已经续费，缓存没刷新' } });
assert(f1.json().code === 0, '可以标记误报');
const g5 = await app.inject({ method: 'GET', url: '/api/alerts/overview' });
assert(g5.json().data.alerts.find((a: any) => a.id === other.id).state === 'false', '误报状态落库');

// 不存在的 id
const nf = await app.inject({ method: 'POST', url: '/api/alerts/ack', payload: { id: 999999 } });
assert(nf.json().code === -1 && nf.json().msg.includes('不在了'), '不存在的告警不会写出幽灵状态');

// ---------------- 6. 权限 ----------------
current = { uid: 2000, username: 'guest', level: 1, is_super: 0, jti: '' };
const g6 = await app.inject({ method: 'GET', url: '/api/alerts/overview' });
const guestAlerts = g6.json().data.alerts || [];
assert(guestAlerts.filter((a: any) => a.src === 'domain' || a.src === 'task' || a.src === 'cert').length === 0, '普通用户在没有任何授权时看不到别人的域名告警');
const a3 = await app.inject({ method: 'POST', url: '/api/alerts/ack', payload: { id: target.id } });
assert(a3.json().code === -1, '看不到的告警也不能认领');

// ---------------- 7. 源头恢复 ----------------
// 先把那条域名告警正常关掉，再把域名续到两年后：派生里它消失了，
// 但「已恢复」里必须还留着——否则「我刚关掉的那条去哪了」会成为每天都被问的问题。
current = user;
const domAlert = (await deriveAlerts(user)).find((a) => a.fp === 'domain-expire:1')!;
assert(Boolean(domAlert), '域名告警在派生里存在');
const rd = await app.inject({ method: 'POST', url: '/api/alerts/resolve', payload: { id: domAlert.id, note: '已续费两年' } });
assert(rd.json().code === 0, '域名告警被正常关闭');

await db.query(`UPDATE ${T('domain')} SET expiretime = ? WHERE id = 1`, [dt(addDays(today, 730))]);
const g7 = await buildAlertOverview(user);
assert(!g7.alerts.some((a: any) => a.src === 'domain'), '续费两年后域名告警不再派生');
const kept = g7.alerts.find((a: any) => a.id === domAlert.id);
assert(kept && kept.state === 'resolved' && kept.closeNote.includes('续费'), '关闭记录留在「已恢复」里，不会凭空消失');

await app.close();
console.log('\n告警中心自检全部通过。');
