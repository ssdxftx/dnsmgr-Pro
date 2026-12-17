// P1 复用型四组接口自检：边缘任务、MCP 接入、通知渠道、站点级安全。
//
// 在真实 SQLite 上验证：
//   · /api/edge/* 映射到既有刷新/预热能力；失败落 cdn_cache_task；计划任务读写真实表
//   · /api/mcp/* 创建真实 api_key；新令牌能真调 /mcp tools/list；只读模式过滤写工具并拒绝写调用；
//     吊销后 /mcp 返回 401；不能操作他人令牌
//   · /api/notify/* 渠道读写系统参数（掩码不回写）；事件路由与夜间静默在发送前生效；
//     投递日志按渠道记录；测试与重发真发到本地假 Webhook
//   · /api/cdn/sites/security/* 能力表明确拒绝，不写无效状态；详情返回真实能力与原因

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
import http from 'node:http';

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-p1-api-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');
process.env.DNSMGR_ALLOW_PRIVATE_FETCH = '1';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { configSet, configGet } = await import('../src/config.js');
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

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const edgeRoutes = (await import('../src/routes/edge.js')).default;
const cdnRoutes = (await import('../src/routes/cdn.js')).default;
const preheatRoutes = (await import('../src/routes/preheat.js')).default;
const mcpRoutes = (await import('../src/routes/mcp.js')).default;
const mcpAdminRoutes = (await import('../src/routes/mcpAdmin.js')).default;
const notifyRoutes = (await import('../src/routes/notify.js')).default;
const siteSecurityRoutes = (await import('../src/routes/siteSecurity.js')).default;
const { allowedNotifyChannels, inQuietWindow, readNotifySilence } = await import('../src/lib/notifyPrefs.js');
const { siteSecurityCapability } = await import('../src/lib/cdn/siteSecurity.js');

const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x') });
let currentUser: any = { uid: adminId, username: 'admin', level: 2, is_super: 1, token_version: 0 };
app.decorate('authenticate', async (req: any) => {
  req.user = { ...currentUser };
});
await app.register(edgeRoutes);
await app.register(preheatRoutes);
await app.register(cdnRoutes);
await app.register(mcpRoutes);
await app.register(mcpAdminRoutes);
await app.register(notifyRoutes);
await app.register(siteSecurityRoutes);
await app.ready();

const get = (url: string) => app.inject({ method: 'GET', url });
const post = (url: string, payload?: any) => app.inject({ method: 'POST', url, payload: payload ?? {} });
const put = (url: string, payload?: any) => app.inject({ method: 'PUT', url, payload: payload ?? {} });

async function createUser(username: string, level: number, isSuper = 0): Promise<number> {
  const hash = await bcrypt.hash('password123', 6);
  const ins: any = await db.query(
    `INSERT INTO ${T('user')} (username, password, is_api, apikey, level, regtime, status, is_super)
     VALUES (?, ?, 0, '', ?, NOW(), 1, ?)`,
    [username, hash, level, isSuper],
  );
  return Number(ins.insertId);
}

// 夹具：一个 CDN 账户 + 一个加速域名（zone-1）
const cdnAcc: any = await db.query(
  `INSERT INTO ${T('cdn_account')} (type, name, config, remark, addtime) VALUES ('tencent_edgeone', 'p1-cdn', '{}', '', NOW())`,
);
const cdnAccId = Number(cdnAcc.insertId);
await db.query(
  `INSERT INTO ${T('cdn_domain')} (aid, did, name, route, zone_id, origin, status, addtime)
   VALUES (?, 0, 'p1.example.com', 'tencent_edgeone', 'zone-1', '203.0.113.10', 'online', NOW())`,
  [cdnAccId],
);

// ================= 1. 边缘任务 =================
const edgeEmpty = (await get('/api/edge/overview')).json();
assert(edgeEmpty.code === 0 && Array.isArray(edgeEmpty.data.tasks) && Array.isArray(edgeEmpty.data.jobs), '边缘概览返回 tasks / jobs');
assert(edgeEmpty.data.kpi.quotaTotal === 0 && edgeEmpty.data.engine.concurrency === 0, '没有的配额与并发数据返回 0，不编造');

const siteReject = (await post('/api/edge/submit', { kind: 'purge-site', targets: [], reason: '全站刷新测试原因' })).json();
assert(siteReject.code === -1 && /不支持全站刷新/.test(String(siteReject.msg)), '全站刷新被明确拒绝');

const unknownDesc = (await post('/api/edge/submit', { kind: 'purge-url', targets: ['https://not-our-cdn.example.org/a'] })).json();
assert(unknownDesc.code === 0 && unknownDesc.data.failed === 1 && unknownDesc.data.success === 0, '未接入域名的刷新如实返回失败条数');
const cacheRow: any = await db.queryOne(`SELECT * FROM ${T('cdn_cache_task')} WHERE url = 'https://not-our-cdn.example.org/a' LIMIT 1`);
assert(!!cacheRow && Number(cacheRow.status) === 1 && /未找到加速域名/.test(String(cacheRow.msg)), '前置校验失败也写入 cdn_cache_task，便于页面看到失败原因');
assert(Number(cacheRow.owner_uid) === adminId, '任务记录写入提交人 uid');

const badPipe = (await post('/api/edge/submit', { kind: 'preheat', targets: [] })).json();
assert(badPipe.code === -1, '空的提交参数被拒绝');

const edgeAfter = (await get('/api/edge/overview')).json();
assert(edgeAfter.data.tasks.length === 1 && edgeAfter.data.tasks[0].status === 'failed', '概览按批次聚合出失败任务');
assert(edgeAfter.data.tasks[0].failures[0].reason.includes('未找到加速域名'), '失败明细带真实原因');
assert(edgeAfter.data.reasons.length >= 1 && edgeAfter.data.kpi.failedPending === 1, '失败原因与失败待重试数来自真实行');

const retryEdge = (await post('/api/edge/retry', { id: edgeAfter.data.tasks[0].id })).json();
assert(retryEdge.code === 0, '失败任务可以重试');
const rowsAfterRetry: any[] = await db.query(`SELECT * FROM ${T('cdn_cache_task')} WHERE url = 'https://not-our-cdn.example.org/a'`);
assert(rowsAfterRetry.length >= 2, '重试会新增任务记录，原记录保留');

// 计划任务：走既有 /api/cdn/preheat-tasks 创建，再由 edge overview 读出
const createdTask = (await post('/api/cdn/preheat-tasks', {
  name: 'P1 预热',
  urls: 'https://p1.example.com/a\nhttps://p1.example.com/b',
  op: 'preheat',
  cycle: 'daily',
  run_time: '03:00',
  active: 1,
})).json();
assert(createdTask.code === 0 && Number(createdTask.data) > 0, '通过既有接口创建预热计划任务');
const jobId = Number(createdTask.data);
const edgeWithJob = (await get('/api/edge/overview')).json();
const job = edgeWithJob.data.jobs.find((j: any) => j.id === jobId);
assert(!!job && job.urls === 2 && job.enabled === true && job.lastStatus === null, 'edge overview 读到真实计划任务，未运行过 lastStatus 为 null');

const toggled = (await post('/api/edge/job/toggle', { id: jobId, enabled: false })).json();
assert(toggled.code === 0 && toggled.data.active === 0, '停用计划任务成功');
const rowOff: any = await db.queryOne(`SELECT active FROM ${T('cdn_preheat_task')} WHERE id = ?`, [jobId]);
assert(Number(rowOff.active) === 0, '停用真正写入 cdn_preheat_task.active=0');

const savedJob = (await post('/api/edge/job/save', {
  id: jobId,
  name: 'P1 预热（改名）',
  cycleType: 'interval',
  intervalMin: 30,
  enabled: true,
})).json();
assert(savedJob.code === 0, '计划任务保存成功');
const rowSaved: any = await db.queryOne(`SELECT * FROM ${T('cdn_preheat_task')} WHERE id = ?`, [jobId]);
assert(String(rowSaved.name) === 'P1 预热（改名）' && String(rowSaved.cycle) === 'interval' && Number(rowSaved.interval_min) === 30 && Number(rowSaved.active) === 1, '名称/周期/间隔/启用状态写入真实表');
assert(String(rowSaved.urls).includes('https://p1.example.com/b'), '保存计划任务不会丢失原有 URL');

// ================= 2. MCP 接入 =================
const mcpNoPwd = (await post('/api/mcp/client/add', { kind: 'claude' })).json();
assert(mcpNoPwd.code === -1 && /登录密码/.test(String(mcpNoPwd.msg)), '创建 MCP 令牌必须重输登录密码');
const mcpWrongPwd = (await post('/api/mcp/client/add', { kind: 'claude', password: 'wrong-password' })).json();
assert(mcpWrongPwd.code === -1 && /密码错误/.test(String(mcpWrongPwd.msg)), '错误密码不能创建 MCP 令牌');
const mcpAdd = (await post('/api/mcp/client/add', { kind: 'claude', password: 'password123' })).json();
assert(mcpAdd.code === 0 && /^dnsmgr_/.test(String(mcpAdd.data.token)), '创建 MCP 令牌返回一次性明文');
const mcpKeyId = Number(mcpAdd.data.id);
const mcpToken = String(mcpAdd.data.token);
const keyRow: any = await db.queryOne(`SELECT * FROM ${T('api_key')} WHERE id = ?`, [mcpKeyId]);
assert(!!keyRow && Number(keyRow.uid) === adminId && JSON.parse(String(keyRow.scopes)).includes('mcp:*'), '令牌落库，带 mcp 作用域标记');
assert(String(keyRow.name).includes('Claude'), '令牌名称带客户端类型');

const mcpCall = (body: any, token = mcpToken) =>
  app.inject({
    method: 'POST',
    url: '/mcp',
    headers: { 'content-type': 'application/json', 'x-api-key': token },
    payload: body,
  });
const toolsList1 = await mcpCall({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
const toolsBody1 = JSON.parse(toolsList1.body);
assert(toolsList1.statusCode === 200 && Array.isArray(toolsBody1.result?.tools) && toolsBody1.result.tools.length > 10, '新建令牌能真调 /mcp tools/list');
const names1: string[] = toolsBody1.result.tools.map((t: any) => t.name);
assert(names1.includes('domain_manage') && names1.includes('domain_query'), '可写模式下 tools/list 同时包含读工具与写工具');

const ov1 = (await get('/api/mcp/overview')).json();
assert(ov1.code === 0 && ov1.data.tools.length === names1.length, 'overview 工具清单与真实注册表一致');
assert(ov1.data.clients.some((c: any) => c.id === mcpKeyId) && ov1.data.clients.find((c: any) => c.id === mcpKeyId).scopes.includes('dns:read'), 'overview 识别出 MCP 客户端，且作用域去掉 mcp 标记');
assert(ov1.data.endpoint.endsWith('/mcp'), 'overview 给出真实接入端点');

const roOn = (await post('/api/mcp/readonly', { readonly: true })).json();
assert(roOn.code === 0 && (await configGet('mcp_readonly')) === '1', '开启只读模式写入系统设置 mcp_readonly=1');
const toolsBody2 = JSON.parse((await mcpCall({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).body);
const names2: string[] = toolsBody2.result.tools.map((t: any) => t.name);
assert(!names2.includes('domain_manage') && names2.includes('domain_query'), '只读模式下写工具不再出现在 tools/list');
assert(names2.length < names1.length, '只读模式暴露的工具更少');

const roDdos = await mcpCall({
  jsonrpc: '2.0',
  id: 3,
  method: 'tools/call',
  params: { name: 'domain_manage', arguments: { action: 'add', name: 'x.example.com' } },
});
const roDdosBody = JSON.parse(roDdos.body);
const roText = JSON.stringify(roDdosBody.result || {});
assert(/只读模式/.test(roText), '只读模式下直接调用写工具被拒绝');

const ovRo = (await get('/api/mcp/overview')).json();
assert(ovRo.data.readonly === true, 'overview 反映只读状态');

const testRes = (await post('/api/mcp/test', { id: mcpKeyId })).json();
assert(testRes.code === 0 && /握手成功/.test(String(testRes.msg)) && /只读模式/.test(String(testRes.msg)), '测试连接用令牌身份真实执行 initialize + tools/list');

// 其他管理员不能测/吊销我的令牌
const opsId = await createUser('ops_p1', 2, 0);
currentUser = { uid: opsId, username: 'ops_p1', level: 2, is_super: 0, token_version: 0 };
const testOther = (await post('/api/mcp/test', { id: mcpKeyId })).json();
assert(testOther.code === -1, '其他管理员不能测试不属于自己的令牌');
const revokeOther = (await post('/api/mcp/revoke', { id: mcpKeyId, password: 'password123' })).json();
assert(revokeOther.code === -1, '其他管理员不能吊销不属于自己的令牌');
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1, token_version: 0 };

const revokeNoPwd = (await post('/api/mcp/revoke', { id: mcpKeyId })).json();
assert(revokeNoPwd.code === -1 && /登录密码/.test(String(revokeNoPwd.msg)), '吊销令牌必须重输登录密码');
const revokeOk = (await post('/api/mcp/revoke', { id: mcpKeyId, password: 'password123' })).json();
assert(revokeOk.code === 0, '吊销令牌成功');
const keyAfter: any = await db.queryOne(`SELECT active, revoked_at FROM ${T('api_key')} WHERE id = ?`, [mcpKeyId]);
assert(Number(keyAfter.active) === 0 && !!keyAfter.revoked_at, '吊销写入 active=0 与 revoked_at');
const toolsAfterRevoke = await mcpCall({ jsonrpc: '2.0', id: 4, method: 'tools/list' });
assert(toolsAfterRevoke.statusCode === 401, '吊销后 /mcp 返回 401');
await post('/api/mcp/readonly', { readonly: false });

const viewerId = await createUser('viewer_p1', 1, 0);
currentUser = { uid: viewerId, username: 'viewer_p1', level: 1, is_super: 0, token_version: 0 };
const ovViewer = (await get('/api/mcp/overview')).json();
assert(ovViewer.code === -1 && /无权限/.test(String(ovViewer.msg)), '普通用户看不到 MCP 管理概览');
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1, token_version: 0 };

// ================= 3. 通知渠道 =================
// 本地假 Webhook：验证测试与重发真的发出 HTTP 请求
let webhookHits = 0;
const hookServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    webhookHits += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ title: 'ok', body }));
  });
});
await new Promise<void>((resolve) => hookServer.listen(0, '127.0.0.1', resolve));
const hookPort = (hookServer.address() as any).port as number;

const putCh = (await put('/api/notify/channels/custom', {
  enabled: true,
  config: {
    url: `http://127.0.0.1:${hookPort}/hook`,
    method: 'POST',
    contentType: 'application/json',
    headers: '',
    body: '{"title":"{title}","content":"{content}"}',
    format: 'text',
  },
})).json();
assert(putCh.code === 0, '保存自定义 Webhook 渠道成功');
assert((await configGet('custom_webhook_url')) === `http://127.0.0.1:${hookPort}/hook`, '渠道配置写入真实系统参数 custom_webhook_url');
assert((await configGet('notice_custom_webhook')) === '1' && (await configGet('cert_notice_custom_webhook')) === '1', '启用渠道同步写入三类通知开关');

const putMail = (await put('/api/notify/channels/email', {
  enabled: true,
  config: { host: 'smtp.p1.test', port: '587', user: 'a@b.test', pass: 'mail-secret-123', to: 'ops@b.test' },
})).json();
assert(putMail.code === 0, '保存邮件渠道成功');
assert((await configGet('mail_smtp')) === 'smtp.p1.test' && (await configGet('mail_pwd')) === 'mail-secret-123', '邮件配置写入真实参数且密钥可解密读回');
await put('/api/notify/channels/email', { config: { pass: '**********', to: 'ops2@b.test' } });
assert((await configGet('mail_pwd')) === 'mail-secret-123' && (await configGet('mail_recv')) === 'ops2@b.test', '掩码回传不会覆盖密钥，其余字段正常更新');

const ovNotify = (await get('/api/notify/overview')).json();
assert(ovNotify.code === 0 && ovNotify.data.channels.length === 6, '通知概览返回六个真实渠道');
const chKeys = ovNotify.data.channels.map((c: any) => c.key).sort().join(',');
assert(chKeys === 'custom,email,qqbot,telegram,webhook,wechat', '渠道 key 与发送器一一对应');
const mailCh = ovNotify.data.channels.find((c: any) => c.key === 'email');
assert(mailCh.config.pass === '**********' && mailCh.config.host === 'smtp.p1.test' && mailCh.enabled, '概览只回掩码与非敏感配置');
assert(ovNotify.data.events.length === 7 && ovNotify.data.routes.length === 7 * 6, '事件路由为 7 个真实事件 × 6 个渠道');
assert(ovNotify.data.policy.retryAttempts === 3 && ovNotify.data.policy.timeoutMs === 15000, '投递参数来自发送器真实常量');

// 测试按钮：真发到本地假 Webhook
const testCh = (await post('/api/notify/channels/custom/test')).json();
assert(testCh.code === 0 && typeof testCh.data.ms === 'number' && webhookHits === 1, '测试渠道真的发出 HTTP 请求到本地假 Webhook');

// 路由开关在发送前生效
const offRoute = (await post('/api/notify/routes', { event: 'monitor.alert', channel: 'custom', on: false })).json();
assert(offRoute.code === 0, '关闭 monitor.alert → custom 路由');
const routeRow: any = await db.queryOne(`SELECT enabled FROM ${T('notify_route')} WHERE event = 'monitor.alert' AND channel = 'custom'`);
assert(Number(routeRow.enabled) === 0, '路由开关写入 notify_route 表');
const allowedNormal = await allowedNotifyChannels('monitor.alert', new Date(2026, 0, 1, 12, 0, 0));
assert(!allowedNormal.has('custom') && allowedNormal.has('email'), 'allowedNotifyChannels 按路由表排除被关闭的渠道');
const badRoute = (await post('/api/notify/routes', { event: 'no.such.event', channel: 'email', on: true })).json();
assert(badRoute.code === -1, '未知事件的路由被拒绝');

// 夜间静默：跨天窗口、只放严重级别
assert(inQuietWindow('23:00', '08:00', new Date(2026, 0, 1, 2, 0, 0)), '跨天静默窗口内（02:00）判定为静默');
assert(!inQuietWindow('23:00', '08:00', new Date(2026, 0, 1, 12, 0, 0)), '静默窗口外（12:00）不静默');
const putSilence = (await put('/api/notify/silence', { enabled: true, from: '23:00', to: '08:00', onlyError: true })).json();
assert(putSilence.code === 0, '保存夜间静默成功');
const night = new Date(2026, 0, 1, 2, 0, 0);
const allowedError = await allowedNotifyChannels('monitor.alert', night);
const allowedInfo = await allowedNotifyChannels('monitor.recover', night);
assert(allowedError.size === 5 && !allowedError.has('custom'), '静默期内 error 级事件仍可穿透（并按路由排除关闭渠道）');
assert(allowedInfo.size === 0, '静默期内 info 级事件全部被拦截');
await put('/api/notify/silence', { enabled: true, onlyError: false });
const allowedAllOff = await allowedNotifyChannels('monitor.alert', night);
assert(allowedAllOff.size === 0, 'onlyError=false 时静默期内严重事件也拦截');
await put('/api/notify/silence', { enabled: false, onlyError: true });
assert((await readNotifySilence()).enabled === false, '静默设置真实落库');
const badSilence = (await put('/api/notify/silence', { from: '25:99' })).json();
assert(badSilence.code === -1, '非法静默时间被拒绝');

// 假 Webhook 也用于重发：先造一条失败投递日志
await db.query(
  `INSERT INTO ${T('notification_log')} (module, event, status, message, detail, created_at)
   VALUES ('monitor', 'monitor.alert', 0, 'P1 重发测试', ?, NOW())`,
  [JSON.stringify({ channel: 'custom', ok: 0, error: '原失败', ms: 10 })],
);
const logRow: any = await db.queryOne(`SELECT id FROM ${T('notification_log')} WHERE message = 'P1 重发测试' ORDER BY id DESC LIMIT 1`);
const beforeResend = Number((await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('notification_log')}`))?.c || 0);
const resend = (await post(`/api/notify/deliveries/${Number(logRow.id)}/resend`, {})).json();
assert(resend.code === 0 && /重新送达/.test(String(resend.msg)), '重发投递记录成功');
assert(webhookHits >= 2, '重发真的再次请求了本地假 Webhook');
const afterResend = Number((await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('notification_log')}`))?.c || 0);
assert(afterResend === beforeResend + 1, '重发新增一条投递日志');
const ovNotify2 = (await get('/api/notify/overview')).json();
assert(ovNotify2.data.deliveries.some((d: any) => d.event === 'monitor.alert' && d.channel === 'custom'), '概览投递记录按渠道列出来自 notification_log 的行');

// 未配置渠道的重发明确失败，不假装成功
await db.query(
  `INSERT INTO ${T('notification_log')} (module, event, status, message, detail, created_at)
   VALUES ('monitor', 'monitor.alert', 0, 'P1 重发失败测试', ?, NOW())`,
  [JSON.stringify({ channel: 'qqbot', ok: 0, error: '原失败', ms: 10 })],
);
const failLog: any = await db.queryOne(`SELECT id FROM ${T('notification_log')} WHERE message = 'P1 重发失败测试' ORDER BY id DESC LIMIT 1`);
const resendFail = (await post(`/api/notify/deliveries/${Number(failLog.id)}/resend`, {})).json();
assert(resendFail.code === -1, '未配置的渠道重发返回失败');

await new Promise<void>((resolve) => hookServer.close(() => resolve()));

// ================= 4. 站点级安全 =================
const detail = (await get(`/api/cdn/sites/${cdnAccId}:zone-1`)).json();
assert(detail.code === 0 && detail.data.security && detail.data.security.supported === false, '站点详情返回安全能力表：当前厂商不支持站点级');
assert(/账号级/.test(String(detail.data.security.reason)), '不支持原因明确写明仅支持账号级');
const modeCap = (await post('/api/cdn/sites/security/mode', { id: `${cdnAccId}:zone-1`, mode: 'block' })).json();
assert(modeCap.code === -1 && /仅支持账号级/.test(String(modeCap.msg)), '站点级安全模式接口返回明确 400 文案');
const modeRes = await post('/api/cdn/sites/security/mode', { id: `${cdnAccId}:zone-1`, mode: 'block' });
assert(modeRes.statusCode === 400, '不支持厂商的站点安全模式返回 HTTP 400');
const badMode = await post('/api/cdn/sites/security/mode', { id: `${cdnAccId}:zone-1`, mode: 'weird' });
assert(badMode.statusCode === 400 && /mode/.test(String(badMode.json().msg)), '非法 mode 参数返回 400');
const ruleRes = await post('/api/cdn/sites/security/rule', { id: `${cdnAccId}:zone-1`, ruleId: 'r1', enabled: true });
assert(ruleRes.statusCode === 400 && /仅支持账号级/.test(String(ruleRes.json().msg)), '站点级规则开关同样明确拒绝');
const noSite = await post('/api/cdn/sites/security/mode', { id: `${cdnAccId}:no-such-zone`, mode: 'block' });
assert(noSite.statusCode === 404, '不存在的站点返回 404');
const secRows = Number((await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('site_security')}`))?.c || 0);
assert(secRows === 0, '不支持的厂商不会写入任何 site_security 无效状态');
assert(siteSecurityCapability('tencent_edgeone').supported === false && /模板/.test(siteSecurityCapability('tencent_edgeone').reason), '能力表对 EdgeOne 说明 WAF 是模板模型而非三态开关');

currentUser = { uid: viewerId, username: 'viewer_p1', level: 1, is_super: 0, token_version: 0 };
const forbidden = await post('/api/cdn/sites/security/mode', { id: `${cdnAccId}:zone-1`, mode: 'block' });
assert(forbidden.statusCode === 403, '普通用户不能改站点安全');
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1, token_version: 0 };

// 新表迁移
for (const name of ['notify_route', 'notify_silence', 'site_security']) {
  const tbl = await db.queryOne(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [`dnsmgr_${name}`]);
  assert(!!tbl, `migrate() 自动建好 ${name} 表`);
}
const durCol: any = await db.queryOne(`PRAGMA table_info(${T('cdn_cache_task')})`);
const cols: any[] = await db.query(`PRAGMA table_info(${T('cdn_cache_task')})`);
assert(cols.some((c: any) => c.name === 'duration_ms'), 'cdn_cache_task 增加 duration_ms 记录真实提交耗时');
const preCols: any[] = await db.query(`PRAGMA table_info(${T('cdn_preheat_task')})`);
assert(preCols.some((c: any) => c.name === 'last_status'), 'cdn_preheat_task 增加 last_status 记录最近执行结果');

await app.close();
console.log('\nP1 接口自检全部通过');
process.exit(0);
