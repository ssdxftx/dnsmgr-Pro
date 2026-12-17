// 应急吊销与部署账户接口自检。
//
// 两个页面原先都调不存在的接口：
//   · /api/credentials/revoke*：整套吊销向导每一步都 404，页面靠 mock 把「已恢复」画了出来
//   · /api/deploy-accounts/*：概览/验证/轮换/启停/删除全部没有后端
// 这里在真实 SQLite 上验证：
//   · 吊销只做系统能做的：清空本机密钥 + 停用账户 + 留痕；厂商侧禁用必须人工确认，
//     不确认就归档会记成「有遗留」；清完密钥的账户在凭据中心按停用处理
//   · 部署账户基于 cert_account(deploy=1) 与真实 deployConfig：保存/验证/轮换都真的调用
//     provider.check()（用本地假宝塔面板验证通过与失败两条路径），不落明文密钥；
//     停用后部署任务创建与执行都被拦下；有任务引用时不允许删除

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-deploy-api-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');
process.env.DNSMGR_ALLOW_PRIVATE_FETCH = '1';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const secret = await import('../src/lib/secret.js');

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

// 本地假宝塔面板：/config?action=get_config 返回 status=true
const panel = http.createServer((req, res) => {
  if (req.url && req.url.startsWith('/config?action=get_config')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: true, sites_path: '/www/wwwroot' }));
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: false, msg: 'not found' }));
});
await new Promise<void>((resolve) => panel.listen(0, '127.0.0.1', () => resolve()));
const panelPort = (panel.address() as any).port;

const admin = await db.queryOne<any>(`SELECT id, username FROM ${T('user')} LIMIT 1`);
const adminId = Number(admin.id);

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const credentialRoutes = (await import('../src/routes/credentials.js')).default;
const deployRoutes = (await import('../src/routes/deployAccounts.js')).default;
const certRoutes = (await import('../src/routes/cert.js')).default;
const { CertDeployService } = await import('../src/lib/deployService.js');

const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x') });
let currentUser: any = { uid: adminId, username: admin.username, level: 2, is_super: 1 };
app.decorate('authenticate', async (req: any) => {
  req.user = { ...currentUser };
});
await app.register(credentialRoutes);
await app.register(deployRoutes);
await app.register(certRoutes);

const post = (url: string, payload: any) => app.inject({ method: 'POST', url, payload });
const get = (url: string) => app.inject({ method: 'GET', url });

// ================= 1. 应急吊销 =================
const dnsCfg = { accessKeyId: 'LTAI-test', accessKeySecret: 'old-secret-1234' };
const accIns: any = await db.query(
  `INSERT INTO ${T('account')} (name, type, config, visibility, owner_uid, addtime)
   VALUES ('check-dns', 'aliyun', ?, 'shared', 0, NOW())`,
  [secret.encryptAccountConfig(dnsCfg, false, null)],
);
const dnsId = Number(accIns.insertId);
await db.query(`INSERT INTO ${T('domain')} (aid, name, addtime) VALUES (?, 'example.com', NOW())`, [dnsId]);
const key = `dns:${dnsId}`;

// 部署账户（deploy=1）不应混进凭据中心
const deployIns: any = await db.query(
  `INSERT INTO ${T('cert_account')} (name, type, config, deploy, visibility, owner_uid, addtime)
   VALUES ('check-deploy', 'btpanel', ?, 1, 'shared', 0, NOW())`,
  [secret.encryptAccountConfig({ url: `http://127.0.0.1:${panelPort}`, key: 'bt-key-0000', proxy: '0' }, false, null)],
);
const deployId = Number(deployIns.insertId);

const emptyHist = (await get('/api/credentials/revoke')).json();
assert(emptyHist.code === 0 && Array.isArray(emptyHist.data.history) && emptyHist.data.history.length === 0, '处置记录初始为空');

const ovBefore = (await get('/api/credentials/overview')).json();
assert(ovBefore.code === 0, '凭据总览可读取');
assert(!ovBefore.data.keys.some((k: any) => k.key === `cert:${deployId}`), '部署账户（deploy=1）不再出现在凭据中心的证书账户里');
assert(ovBefore.data.keys.some((k: any) => k.key === key), 'DNS 账户仍在凭据中心');

// 无密钥的 ACME 账户
const acmeIns: any = await db.query(
  `INSERT INTO ${T('cert_account')} (name, type, config, deploy, visibility, owner_uid, addtime)
   VALUES ('acme-check', 'letsencrypt', ?, 0, 'shared', 0, NOW())`,
  [secret.encryptAccountConfig({ email: 'ops@example.com' }, false, null)],
);
const acmeKey = `cert:${Number(acmeIns.insertId)}`;

const run1 = (await post('/api/credentials/revoke/run', { key, method: 'repo' })).json();
assert(run1.code === 0, `吊销执行成功：${run1.msg}`);
assert(Array.isArray(run1.data.verify) && run1.data.verify.length === 3, '返回三项真实核实结果');
assert(run1.data.verify[0].ok === true && run1.data.verify[0].label === '本机凭据已清除', '第一项：本机凭据已清除');
assert(run1.data.verify[1].ok === true && run1.data.verify[1].label === '账户已停用', '第二项：账户已停用');
assert(run1.data.verify[2].ok === false && run1.data.verify[2].label === '厂商侧密钥已禁用', '第三项：厂商侧密钥默认未确认');
assert(run1.data.confirmed === false, 'confirmed 为 false');

const rowAfter = await db.queryOne<any>(`SELECT config FROM ${T('account')} WHERE id = ?`, [dnsId]);
const dec = secret.readAccountConfig(rowAfter.config, null);
assert(dec.state === 'ok' && String(dec.config.accessKeySecret || '') === '', '库中密钥字段已清空（重新加密写回）');
assert(String(rowAfter.config).includes('enc:') && !String(rowAfter.config).includes('old-secret-1234'), '落库仍是密文，不含旧密钥明文');
const metaAfter = await db.queryOne<any>(`SELECT disabled FROM ${T('cred_meta')} WHERE cred_key = ?`, [key]);
assert(Number(metaAfter.disabled) === 1, 'cred_meta 标记为停用');
const openRow = await db.queryOne<any>(`SELECT * FROM ${T('cred_revoke')} WHERE cred_key = ? AND state = 'open'`, [key]);
assert(openRow && Number(openRow.confirmed) === 0 && Number(openRow.impact) === 1, '落了一条 open 记录，影响面 = 1 个域名');

const ovAfter = (await get('/api/credentials/overview')).json();
const ovKey = ovAfter.data.keys.find((k: any) => k.key === key);
assert(ovKey && ovKey.disabled === true, '吊销后凭据中心显示该钥匙已停用');

const runAcme = (await post('/api/credentials/revoke/run', { key: acmeKey, method: 'audit' })).json();
assert(runAcme.code === -1 && runAcme.msg.includes('没有保存在本机的密钥'), '只有邮箱的 ACME 账户不能在本机吊销');

const check1 = (await post('/api/credentials/revoke/check', { key })).json();
assert(check1.code === 0 && check1.data.verify[2].ok === false && check1.data.confirmed === false, '未确认时反复核实仍为未通过');

const check2 = (await post('/api/credentials/revoke/check', { key, confirm: true })).json();
assert(check2.code === 0 && check2.data.verify.every((v: any) => v.ok), '人工确认厂商侧禁用后三项全部通过');
assert(check2.data.confirmed === true, '确认状态写入 open 记录');

const close1 = (await post('/api/credentials/revoke/close', { key, method: 'repo', after: { ticket: true, owner: true }, seconds: 75 })).json();
assert(close1.code === 0 && close1.data.ok === true, `归档成功：${close1.msg}`);

const hist = (await get('/api/credentials/revoke')).json();
assert(hist.data.history.length === 1, '处置记录新增一条');
const rec = hist.data.history[0];
assert(rec.keyName === 'check-dns' && rec.method === 'repo' && rec.latencySec === 75 && rec.impact === 1, '记录字段来自真实入参');
assert(rec.ok === true && rec.note.includes('厂商侧已确认禁用'), '闭环记录标记为已恢复');
const closedRow = await db.queryOne<any>(`SELECT * FROM ${T('cred_revoke')} WHERE id = ?`, [openRow.id]);
assert(closedRow.state === 'closed' && String(closedRow.after_json).includes('ticket'), 'after 清单随记录归档');

const closeAgain = (await post('/api/credentials/revoke/close', { key, method: 'repo' })).json();
assert(closeAgain.code === -1 && closeAgain.msg.includes('没有进行中的吊销记录'), '没有 open 记录时不能再归档');

// 未确认就归档：记录成有遗留
const dns2Ins: any = await db.query(
  `INSERT INTO ${T('account')} (name, type, config, visibility, owner_uid, addtime)
   VALUES ('check-dns-2', 'aliyun', ?, 'shared', 0, NOW())`,
  [secret.encryptAccountConfig({ accessKeyId: 'LTAI-2', accessKeySecret: 'another-secret-5678' }, false, null)],
);
const key2 = `dns:${Number(dns2Ins.insertId)}`;
await post('/api/credentials/revoke/run', { key: key2, method: 'log' });
const close2 = (await post('/api/credentials/revoke/close', { key: key2, method: 'log', seconds: 12 })).json();
assert(close2.code === 0 && close2.data.ok === false && close2.msg.includes('未确认'), '未确认厂商侧吊销就归档 → 记为有遗留');
const hist2 = (await get('/api/credentials/revoke')).json();
assert(hist2.data.history[0].ok === false && hist2.data.history[0].note.includes('未确认'), '历史里如实显示「有遗留」');

const missingKey = await post('/api/credentials/revoke/run', { key: 'dns:999999', method: 'repo' });
assert(missingKey.statusCode === 404, '不存在的账户返回 404');

currentUser = { uid: 99, username: 'viewer', level: 1, is_super: 0 };
const deniedRun = await post('/api/credentials/revoke/run', { key, method: 'repo' });
assert(deniedRun.statusCode === 404, '普通用户不能吊销共享账户');
const deniedHist = (await get('/api/credentials/revoke')).json();
assert(deniedHist.code === 0 && deniedHist.data.history.length === 0, '普通用户看不到共享账户的处置记录');
currentUser = { uid: adminId, username: admin.username, level: 2, is_super: 1 };

// ================= 2. 部署账户 =================
const panelUrl = `http://127.0.0.1:${panelPort}`;
const deadUrl = 'http://127.0.0.1:1';

const badType = (await post('/api/deploy-accounts/save', { type: 'nope', name: 'x', config: {} })).json();
assert(badType.code === -1 && badType.msg.includes('不支持'), '不支持的部署类型被拒绝');

const missing = (await post('/api/deploy-accounts/save', { type: 'btpanel', name: '缺字段', config: { url: panelUrl } })).json();
assert(missing.code === -1 && missing.msg.includes('还差') && missing.msg.includes('接口密钥'), '必填字段缺失按后端口径提示');

const created = (await post('/api/deploy-accounts/save', {
  type: 'btpanel',
  name: '本地宝塔',
  remark: '自检用',
  expireAt: '2099-01-01',
  config: { url: panelUrl, key: 'bt-secret-3456', proxy: '0' },
})).json();
assert(created.code === 0 && created.data.ok === true && created.data.id > 0, `新建部署账户并真实通过 check()：${created.msg}`);
assert(created.data.steps.length === 2 && created.data.steps[1].name === '连接验证', '验证步骤是真实的两步，不再编四步');
const newId = Number(created.data.id);

const rawRow = await db.queryOne<any>(`SELECT config FROM ${T('cert_account')} WHERE id = ?`, [newId]);
assert(String(rawRow.config).includes('enc:') && !String(rawRow.config).includes('bt-secret-3456'), '部署凭据落库为密文，不含明文');

const ov1 = (await get('/api/deploy-accounts/overview')).json();
assert(ov1.code === 0 && ov1.data.accounts.length >= 2, `概览列出部署账户（${ov1.data.accounts.length}）`);
const acc1 = ov1.data.accounts.find((a: any) => Number(a.id) === newId);
assert(acc1 && acc1.status === 1 && acc1.verifyOk === true, '新账户默认启用且验证通过');
assert(acc1.config.key === secret.SECRET_MASK && acc1.tail === '3456', '概览只回显掩码与尾号，不回明文');
assert(acc1.history.length === 1 && acc1.history[0].note === '创建账户', '创建写入历史');
assert(ov1.data.logs.some((l: any) => Number(l.accId) === newId && l.tone === 'ok'), '创建写入凭据动态');
assert(acc1.expireAt === '2099-01-01' && acc1.steps.length === 2, '到期日与最近验证步骤一并返回');

// 编辑：回传掩码时保留原密钥，且不应把掩码写回库里
const edited = (await post('/api/deploy-accounts/save', {
  id: newId,
  type: 'btpanel',
  name: '本地宝塔',
  remark: '改了备注',
  expireAt: '2099-01-01',
  config: { url: panelUrl, key: secret.SECRET_MASK, proxy: '0' },
})).json();
assert(edited.code === 0 && edited.data.ok === true, '编辑账户（掩码回传）成功');
const rawRow2 = await db.queryOne<any>(`SELECT config FROM ${T('cert_account')} WHERE id = ?`, [newId]);
const dec2 = secret.readAccountConfig(rawRow2.config, null);
assert(dec2.config.key === 'bt-secret-3456', '掩码回传不会覆盖已有密钥');

const typeChange = (await post('/api/deploy-accounts/save', {
  id: newId,
  type: 'ssh',
  name: '本地宝塔',
  config: { host: '1.2.3.4', username: 'root', auth: '0', password: 'x' },
})).json();
assert(typeChange.code === -1 && typeChange.msg.includes('不能修改账户类型'), '编辑时不能修改账户类型');

// 改为指向不可达地址 → 保存仍成功但验证失败
const failSave = (await post('/api/deploy-accounts/save', {
  id: newId,
  type: 'btpanel',
  name: '本地宝塔',
  remark: '改为不可达',
  expireAt: '2099-01-01',
  config: { url: deadUrl, key: secret.SECRET_MASK, proxy: '0' },
})).json();
assert(failSave.code === 0 && failSave.data.ok === false && failSave.msg.includes('未通过'), '配置变更后 check 失败：保存成功但如实标记失败');
const ov2 = (await get('/api/deploy-accounts/overview')).json();
const acc2 = ov2.data.accounts.find((a: any) => Number(a.id) === newId);
assert(acc2.verifyOk === false && acc2.steps.some((s: any) => !s.ok), '失败结果与失败步骤落库');

const testFail = (await post(`/api/deploy-accounts/${newId}/test`, {})).json();
assert(testFail.code === 0 && testFail.data.ok === false, '测试连接返回执行结果而非 500');
assert(testFail.msg.includes('验证失败'), '失败原因带在 msg 里');

// 改回可达地址并测试成功
await post('/api/deploy-accounts/save', {
  id: newId,
  type: 'btpanel',
  name: '本地宝塔',
  remark: '恢复可达',
  expireAt: '2099-01-01',
  config: { url: panelUrl, key: secret.SECRET_MASK, proxy: '0' },
});
const testOk = (await post(`/api/deploy-accounts/${newId}/test`, {})).json();
assert(testOk.code === 0 && testOk.data.ok === true && testOk.data.steps.every((s: any) => s.ok), '测试连接成功：两步全通过');

// 轮换前试新凭据：不落库
const tnOk = (await post(`/api/deploy-accounts/${newId}/test-new`, {
  config: { url: panelUrl, key: 'bt-new-9999', proxy: '0' },
  expireAt: '2099-12-31',
})).json();
assert(tnOk.code === 0 && tnOk.data.ok === true, 'test-new 验证新凭据通过');
const rawRow3 = await db.queryOne<any>(`SELECT config FROM ${T('cert_account')} WHERE id = ?`, [newId]);
assert(secret.readAccountConfig(rawRow3.config, null).config.key === 'bt-secret-3456', 'test-new 不落库');
const tnPast = (await post(`/api/deploy-accounts/${newId}/test-new`, {
  config: { url: panelUrl, key: 'bt-new-9999', proxy: '0' },
  expireAt: '2020-01-01',
})).json();
assert(tnPast.code === 0 && tnPast.data.ok === false && tnPast.msg.includes('已经过了'), '到期日已过的新凭据不能通过');

const sameRotate = (await post(`/api/deploy-accounts/${newId}/rotate`, {
  config: { url: panelUrl, key: secret.SECRET_MASK, proxy: '0' },
  expireAt: '2099-12-31',
})).json();
assert(sameRotate.code === -1 && sameRotate.msg.includes('没有可切换'), '新旧凭据相同时拒绝切换');

const rotate = (await post(`/api/deploy-accounts/${newId}/rotate`, {
  config: { url: panelUrl, key: 'bt-new-9999', proxy: '0' },
  expireAt: '2099-12-31',
})).json();
assert(rotate.code === 0 && rotate.data.ok === true, `轮换成功：${rotate.msg}`);
const rawRow4 = await db.queryOne<any>(`SELECT config FROM ${T('cert_account')} WHERE id = ?`, [newId]);
assert(secret.readAccountConfig(rawRow4.config, null).config.key === 'bt-new-9999', '新凭据写入库中');
const meta4 = await db.queryOne<any>(`SELECT expire_at, rotate_at FROM ${T('deploy_account_meta')} WHERE acc_id = ?`, [newId]);
assert(meta4.expire_at === '2099-12-31' && !!meta4.rotate_at, '轮换更新到期日与轮换时间');
const ov4 = (await get('/api/deploy-accounts/overview')).json();
const acc4 = ov4.data.accounts.find((a: any) => Number(a.id) === newId);
assert(acc4.history.length >= 4 && acc4.tail === '9999', '轮换写入历史并更新尾号');

// 被任务引用：停用拦截任务创建与执行，删除被拒
const orderIns: any = await db.query(
  `INSERT INTO ${T('cert_order')} (aid, keytype, keysize, status, addtime) VALUES (?, 'RSA', '2048', 3, NOW())`,
  [newId],
);
const oid = Number(orderIns.insertId);
const taskIns: any = await db.query(
  `INSERT INTO ${T('cert_deploy')} (aid, oid, config, addtime, status, active) VALUES (?, ?, ?, NOW(), 0, 1)`,
  [newId, oid, secret.encryptConfig({ type: '1' })],
);
const tid = Number(taskIns.insertId);

const toggleOff = (await post(`/api/deploy-accounts/${newId}/toggle`, {})).json();
assert(toggleOff.code === 0 && toggleOff.data.status === 0 && toggleOff.msg.includes('停用'), '停用部署账户');
const testDisabled = await post(`/api/deploy-accounts/${newId}/test`, {});
assert(testDisabled.statusCode === 400 && testDisabled.json().msg.includes('已停用'), '停用账户不能测试连接');

const createTask = await post('/api/deploy/tasks', { aid: newId, oid, config: { type: '1' } });
assert(createTask.json().code === -1 && createTask.json().msg.includes('已停用'), '停用账户不能再新建部署任务');
let svcErr = '';
try {
  await new CertDeployService(tid).process(true);
} catch (e: any) {
  svcErr = String(e?.message || e);
}
assert(svcErr.includes('已停用'), `停用账户的部署任务执行被拒：${svcErr}`);

const delBusy = (await post(`/api/deploy-accounts/${newId}/delete`, {})).json();
assert(delBusy.code === -1 && delBusy.msg.includes('部署任务'), '有任务引用时不允许删除');

const toggleOn = (await post(`/api/deploy-accounts/${newId}/toggle`, {})).json();
assert(toggleOn.code === 0 && toggleOn.data.status === 1, '重新启用');
const testOn = (await post(`/api/deploy-accounts/${newId}/test`, {})).json();
assert(testOn.code === 0 && testOn.data.ok === true, '启用后可正常测试');

// 普通用户看不到共享部署账户
currentUser = { uid: 99, username: 'viewer', level: 1, is_super: 0 };
const ovUser = (await get('/api/deploy-accounts/overview')).json();
assert(!ovUser.data.accounts.some((a: any) => Number(a.id) === newId), '普通用户概览看不到共享部署账户');
const userTest = await post(`/api/deploy-accounts/${newId}/test`, {});
assert(userTest.statusCode === 404, '普通用户不能操作共享部署账户');
currentUser = { uid: adminId, username: admin.username, level: 2, is_super: 1 };

// 删掉引用后可删除
await db.query(`DELETE FROM ${T('cert_deploy')} WHERE id = ?`, [tid]);
await db.query(`DELETE FROM ${T('cert_order')} WHERE id = ?`, [oid]);
const del = (await post(`/api/deploy-accounts/${newId}/delete`, {})).json();
assert(del.code === 0, '无引用后删除成功');
const goneRow = await db.queryOne<any>(`SELECT id FROM ${T('cert_account')} WHERE id = ?`, [newId]);
assert(!goneRow, 'cert_account 行已删除');

await app.close();
panel.close();
console.log('\n应急吊销与部署账户接口自检全部通过');
