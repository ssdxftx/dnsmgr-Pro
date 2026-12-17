// 证书批量续签与 DNS 校验自检。
//
// 页面原先调两个不存在的接口：POST /api/cert/orders/batch-renew 与
// POST /api/cert/orders/:id/dns-check，并用前端写死的 DNS 种子数据伪装验证结果。
// 这里在真实 SQLite 上验证：
//   · 批量续签只重置可续签的订单（已签发 / 失败重试），跳过手动导入、待验证、进行中、已吊销、已锁定与不存在的订单，
//     跳过原因逐条返回；重置后交给后台任务逐张处理（用不存在的证书类型让处理快速失败，不访问外网）
//   · DNS 校验只读：待验证订单把挑战记录逐条查公网 DNS 并比对；非待验证状态不拿历史残留 dns 误导；
//     匹配/值不对/未查到/无记录四种状态用注入的假解析器覆盖
//   · 调度器对「已开始申请（0/1/2）」的订单不再要求 isauto=1，手动续签后关掉自动续签也能继续到出结果

function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    console.error('失败：' + message);
    process.exit(1);
  }
  console.log('通过：' + message);
}

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-cert-api-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');

import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { flattenDnsList, normalizeDnsValue, checkDnsRecords } = await import('../src/lib/cert/dnsCheck.js');
const { findRunningOrders } = await import('../src/lib/cert/certTaskService.js');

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

// ================= 1. DNS 挑战记录解析与判定（纯函数 + 假解析器） =================
assert(normalizeDnsValue(' "AbC-123." ') === 'abc-123', 'DNS 值归一：去引号、尾点、大小写');
const flat = flattenDnsList({
  'example.com': [
    { name: '_acme-challenge', type: 'TXT', value: 'token-1' },
    { name: '_acme-challenge.www', type: 'txt', value: 'token-2' },
    { name: '_acme-challenge', type: 'CAA', value: '0 issue "ca"' },
  ],
  'demo.org': [{ name: '_acme-challenge', type: 'TXT', value: 'token-3' }],
});
assert(flat.length === 3, `摊平挑战记录：跳过 CAA，保留 3 条（${flat.length}）`);
assert(flat[0].host === '_acme-challenge.example.com' && flat[1].host === '_acme-challenge.www.example.com', '主机名为 记录名.主域名');
assert(flat[1].type === 'TXT', '类型统一大写');
assert(flat[0].zone === 'example.com' && flat[0].name === '_acme-challenge', '保留所属域名与记录名，界面提示加在哪个域名下');

const noneOut = await checkDnsRecords([], async () => []);
assert(noneOut.state === 'none' && noneOut.records.length === 0, '没有记录时状态为 none');

const recs = [
  { host: '_acme-challenge.example.com', type: 'TXT' as const, value: 'Token-ABC' },
  { host: '_acme-challenge.demo.org', type: 'TXT' as const, value: 'token-def' },
];
const okOut = await checkDnsRecords(recs, async (host) => (host.includes('example.com') ? ['token-abc.'] : ['"TOKEN-DEF"']));
assert(okOut.state === 'ok', '全部查到且值一致（大小写/引号/尾点差异）→ ok');
assert(okOut.records.every((r) => r.matched && r.actual.length === 1), '逐条标记 matched 与实际解析值');

const staleOut = await checkDnsRecords([recs[0]], async () => ['token-old']);
assert(staleOut.state === 'stale' && staleOut.records[0].matched === false, '查到值但不一致 → stale');
assert(staleOut.records[0].actual[0] === 'token-old', 'stale 时带回实际解析值，页面能显示「当前解析」');
assert(staleOut.note.includes('不一致'), 'stale 的说明写明值不一致');

const missOut = await checkDnsRecords([recs[0]], async () => []);
assert(missOut.state === 'missing' && missOut.records[0].actual.length === 0, '查不到任何记录 → missing');

const throwOut = await checkDnsRecords([recs[0]], async () => {
  throw new Error('DNS 超时');
});
assert(throwOut.state === 'missing', '解析器抛错按未查到处理，不中断整次检查');

const mixMissing = await checkDnsRecords(recs, async (host) => (host.includes('example.com') ? ['token-abc'] : []));
assert(mixMissing.state === 'missing' && mixMissing.records[0].matched && !mixMissing.records[1].matched, '一条通过一条未查到 → missing，逐条状态保留');

const mixStale = await checkDnsRecords(recs, async (host) => (host.includes('example.com') ? ['old'] : ['token-def']));
assert(mixStale.state === 'stale' && !mixStale.records[0].matched && mixStale.records[1].matched, '一条值不对一条通过 → stale，逐条状态保留');

// ================= 2. 路由级：批量续签与 DNS 校验 =================
const admin = await db.queryOne<any>(`SELECT id, username FROM ${T('user')} LIMIT 1`);
const adminId = Number(admin.id);
const accIns: any = await db.query(
  `INSERT INTO ${T('cert_account')} (name, type, config, owner_uid, visibility, addtime)
   VALUES ('check-bt', 'btpanel', '{}', 0, 'shared', NOW())`,
);
const accId = Number(accIns.insertId);

async function addOrder(id: number, aid: number, status: number, extra: Record<string, any> = {}) {
  const cols: Record<string, any> = {
    id, aid, keytype: 'RSA', keysize: '2048', status, isauto: 0,
    addtime: '2026-01-01 00:00:00',
    ...extra,
  };
  const keys = Object.keys(cols);
  await db.query(
    `INSERT INTO ${T('cert_order')} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    keys.map((k) => cols[k]),
  );
}
await addOrder(9001, accId, 3);
await addOrder(9002, 0, 3);
await addOrder(9003, accId, 1);
await addOrder(9004, accId, 2);
await addOrder(9005, accId, 4);
await addOrder(9006, accId, 0);
await addOrder(9007, accId, 3, { islock: 1 });
await addOrder(9008, accId, -1, { error: '上次失败了' });
await addOrder(9010, accId, 1, { dns: JSON.stringify({ 'example.com': [{ name: '_acme-challenge', type: 'CAA', value: '0 issue "x"' }] }) });
await addOrder(9011, accId, 3, { dns: JSON.stringify({ 'example.com': [{ name: '_acme-challenge', type: 'TXT', value: 'stale-token' }] }) });

// 调度器口径：手工续签后关掉 isauto 的进行中订单也要继续推进；失败重试仍只跟 isauto=1
await addOrder(9020, accId, 1, { isauto: 0 });
await addOrder(9021, accId, -1, { isauto: 0 });
await addOrder(9022, accId, 1, { isauto: 1 });
const running = await findRunningOrders();
const runningIds = running.map((r: any) => Number(r.id));
assert(runningIds.includes(9020), 'findRunningOrders 包含 isauto=0 的待验证订单（手动续签能继续）');
assert(!runningIds.includes(9021), 'findRunningOrders 不自动重试 isauto=0 的失败订单');
assert(runningIds.includes(9022), 'findRunningOrders 仍包含 isauto=1 的进行中订单');

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const certRoutes = (await import('../src/routes/cert.js')).default;
const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x') });
let currentUser: any = { uid: adminId, username: admin.username, level: 2, is_super: 1 };
app.decorate('authenticate', async (req: any) => {
  req.user = { ...currentUser };
});
await app.register(certRoutes);

const post = (url: string, payload: any) => app.inject({ method: 'POST', url, payload });

const empty = (await post('/api/cert/orders/batch-renew', { ids: [] })).json();
assert(empty.code === -1 && empty.msg.includes('请选择'), '未选择证书被拒绝');

const missingOnly = (await post('/api/cert/orders/batch-renew', { ids: [9999] })).json();
assert(missingOnly.code === 0 && missingOnly.data.applied === 0, '只提交不存在的订单时不启动任务');
assert(missingOnly.data.skipped[0].id === 9999 && missingOnly.data.skipped[0].reason.includes('不存在或无权'), '不存在的订单返回跳过原因（与无权访问同一口径）');

const br = (await post('/api/cert/orders/batch-renew', { ids: [9001, 9002, 9003, 9004, 9005, 9006, 9007] })).json();
assert(br.code === 0, `批量续签返回成功：${br.msg}`);
assert(br.data.applied === 1 && br.data.ids.length === 1 && br.data.ids[0] === 9001, `只重置可续签的 9001（applied=${br.data.applied}）`);
const skipMap = new Map(br.data.skipped.map((s: any) => [Number(s.id), String(s.reason)]));
assert(skipMap.get(9002)?.includes('手动导入'), '手动导入（aid=0）说明原因');
assert(skipMap.get(9003)?.includes('DNS 验证'), '待验证订单说明原因');
assert(skipMap.get(9004)?.includes('进行中'), '进行中订单说明原因');
assert(skipMap.get(9005)?.includes('已吊销'), '已吊销订单说明原因');
assert(skipMap.get(9006)?.includes('待处理'), '待提交订单说明原因');
assert(skipMap.get(9007)?.includes('处理中'), '已锁定的订单说明原因');
assert(br.data.job_id > 0, `启动了后台任务 #${br.data.job_id}`);

// 等待后台任务处理完（证书类型 btpanel 不存在 → 快速失败，不访问外网）
let jobRow: any = null;
for (let i = 0; i < 60; i++) {
  jobRow = await db.queryOne<any>(`SELECT * FROM ${T('async_job')} WHERE id = ?`, [br.data.job_id]);
  if (jobRow && ['success', 'partial', 'failed'].includes(String(jobRow.status))) break;
  await new Promise((r) => setTimeout(r, 250));
}
assert(jobRow && jobRow.type === 'cert.orders.renew', '后台任务类型为 cert.orders.renew');
assert(jobRow && Number(jobRow.total) === 1 && Number(jobRow.done) === 1, '后台任务只处理被重置的 1 张');
assert(jobRow && String(jobRow.status) === 'partial' && Number(jobRow.failed) === 1, `处理失败如实记账（status=${jobRow?.status} / failed=${jobRow?.failed}）`);
const after9001 = await db.queryOne<any>(`SELECT status, error FROM ${T('cert_order')} WHERE id = 9001`);
assert(Number(after9001.status) === -1 && String(after9001.error).includes('证书类型不存在'), '9001 被重置后真的走了一遍处理并写回失败原因');
const after9003 = await db.queryOne<any>(`SELECT status FROM ${T('cert_order')} WHERE id = 9003`);
assert(Number(after9003.status) === 1, '被跳过的 9003 状态未被改动');

// 失败的订单允许重新提交
const retry = (await post('/api/cert/orders/batch-renew', { ids: [9008] })).json();
assert(retry.code === 0 && retry.data.applied === 1 && retry.data.job_id > 0, '失败订单（status<0）可重新提交续签，不要求先重置');

// DNS 校验：非待验证状态不拿历史残留 dns 误导
const dnsDone = (await post('/api/cert/orders/9011/dns-check', {})).json();
assert(dnsDone.code === 0 && dnsDone.data.state === 'none' && dnsDone.data.records.length === 0, '已签发订单即使库里有历史 dns 也返回 none，不查旧记录');
assert(dnsDone.data.status === 3 && dnsDone.data.note.includes('不在等待'), 'none 状态带回订单状态与说明');

// 待验证但只有 CAA（不是验证记录）→ 没有可查记录，不触网
const dnsCaa = (await post('/api/cert/orders/9010/dns-check', {})).json();
assert(dnsCaa.code === 0 && dnsCaa.data.state === 'none' && dnsCaa.data.records.length === 0, '只有 CAA 记录时视为没有待验证记录');
assert(dnsCaa.data.orderId === 9010 && typeof dnsCaa.data.checkedAt === 'string' && dnsCaa.data.checkedAt.length === 19, '返回 orderId 与检查时间');
assert(dnsCaa.data.resolver.includes('DoH') && dnsCaa.data.retry === 0, '返回真实查询链与调度器重试次数');

const dnsMissing = (await post('/api/cert/orders/9999/dns-check', {})).json();
assert(dnsMissing.code === -1, '不存在的订单校验返回失败');

currentUser = { uid: 2, username: 'viewer', level: 1, is_super: 0 };
const denyRenew = await post('/api/cert/orders/batch-renew', { ids: [9003] });
assert(denyRenew.statusCode === 403 && denyRenew.json().code === -1, '普通用户批量续签被 403 拒绝');
const denyDns = await post('/api/cert/orders/9010/dns-check', {});
assert(denyDns.statusCode === 403 && denyDns.json().code === -1, '普通用户 DNS 校验被 403 拒绝');

await app.close();
console.log('\n证书页面接口自检全部通过');
