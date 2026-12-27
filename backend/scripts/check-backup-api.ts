// 备份页面新接口自检：GET /api/backup/overview 与 POST /api/backup/restore/verify。
//
// 页面原先调 /api/backup/overview（不存在）并假设后端能给出「逐条冲突」，
// 实际后端只有 backup_job / backup_destination / backup_schedule 三张表与归档本身。
// 这次补的两条只读接口必须做到：
//   · 权限只给管理员，普通用户 403
//   · 概览只返回整站备份（scope=site），最近成功/最早成功要跨分页统计，不能只看前 50 条
//   · 目的地 config 回显必须掩码，不能把 WebDAV 密码 / S3 Secret 原样带回
//   · 校验必须真解归档：列出每张表行数；密钥不匹配、文件缺失、个人归档、损坏文件都要拒绝
// 断言在真实 SQLite + 真实归档文件上跑，全程 app.inject。

import { mkdtemp, writeFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    console.error('失败：' + message);
    process.exit(1);
  }
  console.log('通过：' + message);
}

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-backup-api-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-config-key-'.padEnd(40, 'k');

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const config = await import('../src/config.js');
const { writeArchive, backupsDir, ensureDataDirs } = await import('../src/lib/backup/archive.js');
const { encodeRow } = await import('../src/lib/backup/manifest.js');
const { encryptConfig } = await import('../src/lib/secret.js');
const { APP_VERSION } = await import('../src/lib/version.js');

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
assert(admin && Number(admin.id) > 0, '安装后存在管理员账号');
const adminId = Number(admin.id);

// 造一份真实整站归档：user 2 行 + domain 1 行
const key = randomBytes(32);
await config.configSet('backup_key', key.toString('base64url'));
await ensureDataDirs();
const fname = 'site-20261215-030000-check.dnsmgrbk';
const file = path.join(backupsDir(), fname);
const userCols = ['id', 'username'];
const domCols = ['id', 'name'];
await writeArchive(
  {
    header: { scope: 'site', createdAt: '2026-12-15 03:00:00', appVersion: '1.37.8-check' },
    tables: async function* () {
      yield { name: 'user', columns: userCols, rows: [{ id: 1, username: 'admin' }, { id: 2, username: 'ops' }].map((r) => encodeRow(r, userCols)) };
      yield { name: 'domain', columns: domCols, rows: [{ id: 1, name: 'a.example.com' }].map((r) => encodeRow(r, domCols)) };
    },
  },
  key,
  file,
);
const fsize = (await stat(file)).size;

await db.query(
  `INSERT INTO ${T('backup_job')} (id, kind, scope, owner_uid, status, file_name, file_size, dest, include_logs, created_at, finished_at)
   VALUES (900, 'manual', 'site', 0, 'success', ?, ?, 'local', 1, '2026-12-15 03:00:00', '2026-12-15 03:00:42')`,
  [fname, fsize],
);
await db.query(
  `INSERT INTO ${T('backup_job')} (id, kind, scope, owner_uid, status, file_name, file_size, dest, include_logs, error, created_at, finished_at)
   VALUES (901, 'schedule', 'site', 0, 'failed', NULL, 0, 'local', 1, '磁盘空间不足', '2026-12-14 03:00:00', '2026-12-14 03:00:01')`,
);
await db.query(
  `INSERT INTO ${T('backup_job')} (id, kind, scope, owner_uid, status, file_name, file_size, dest, include_logs, created_at, finished_at)
   VALUES (902, 'manual', 'site', 0, 'success', 'site-20261213-010101-miss.dnsmgrbk', 100, 'local', 1, '2026-12-13 01:01:01', '2026-12-13 01:01:40')`,
);
await db.query(
  `INSERT INTO ${T('backup_job')} (id, kind, scope, owner_uid, status, file_name, file_size, dest, include_logs, created_at, finished_at)
   VALUES (903, 'manual', 'user', ?, 'success', 'user-20261212-010101-personal.dnsmgrbk', 100, 'local', 1, '2026-12-12 01:01:01', '2026-12-12 01:01:20')`,
  [adminId],
);
await writeFile(path.join(backupsDir(), 'site-20261211-010101-bad.dnsmgrbk'), 'not a real archive');
await db.query(
  `INSERT INTO ${T('backup_job')} (id, kind, scope, owner_uid, status, file_name, file_size, dest, include_logs, created_at, finished_at)
   VALUES (904, 'manual', 'site', 0, 'success', 'site-20261211-010101-bad.dnsmgrbk', 20, 'local', 1, '2026-12-11 01:01:01', '2026-12-11 01:01:10')`,
);

await db.query(
  `INSERT INTO ${T('backup_destination')} (id, name, type, config, enabled, last_test_at, last_test_ok, last_test_msg, addtime)
   VALUES (1, 'check webdav', 'webdav', ?, 1, '2026-12-15 02:00:00', 1, '连接成功', '2026-12-01 00:00:00')`,
  [encryptConfig({ url: 'https://dav.example.com/backup/', username: 'ops', password: 'super-secret-password' })],
);
await db.query(
  `INSERT INTO ${T('backup_schedule')} (id, name, scope, freq, hour, minute, weekday, include_logs, dest_id, keep_count, keep_days, enabled, next_run, addtime)
   VALUES (1, '每日全站备份', 'site', 'daily', 3, 0, 1, 1, 1, 7, 30, 1, '2026-12-16 03:00:00', '2026-12-01 00:00:00')`,
);

const Fastify = (await import('fastify')).default;
const jwt = (await import('@fastify/jwt')).default;
const backupRoutes = (await import('../src/routes/backup.js')).default;
const multipart = (await import('@fastify/multipart')).default;
const app = Fastify();
await app.register(jwt, { secret: 'test-secret-'.padEnd(40, 'x') });
await app.register(multipart, { limits: { fileSize: 200 * 1024 * 1024 } });
let currentUser: any = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
app.decorate('authenticate', async (req: any) => {
  req.user = { ...currentUser };
});
await app.register(backupRoutes);

const get = (url: string) => app.inject({ method: 'GET', url });
const post = (url: string, payload: any) => app.inject({ method: 'POST', url, payload });

// ================= 1. 概览 =================
const ov = (await get('/api/backup/overview')).json();
assert(ov.code === 0, '管理员可读取备份概览');
const d = ov.data;
assert(d.jobs.length === 4, `只返回整站作业（4 条，不含个人备份）：${d.jobs.length}`);
assert(d.jobs.every((j: any) => j.scope === 'site'), '列表里每一行 scope 都是 site');
assert(d.summary.success === 3 && d.summary.failed === 1, '按状态汇总：3 成功 / 1 失败');
assert(d.total === 4, `总数按整站作业统计（${d.total}）`);
assert(d.last_success_at === '2026-12-15 03:00:00', '最近成功取创建时间最新的成功作业');
assert(d.earliest_success_at === '2026-12-11 01:01:01', '最早成功时间来自全部成功作业');
assert(d.key.configured === true && d.key.managedByEnv === false, '密钥状态如实返回 configured / managedByEnv');
assert(d.dests.length === 1 && d.dests[0].config.password === '**********', '目的地密码回显已掩码');
assert(d.dests[0].config.url === 'https://dav.example.com/backup/' && d.dests[0].config.username === 'ops', '目的地非敏感字段原样返回');
assert(JSON.stringify(d).indexOf('super-secret-password') < 0, '概览响应里不出现目的地明文密码');
assert(d.schedules.length === 1 && d.schedules[0].freq === 'daily' && d.schedules[0].hour === 3, '计划返回后端真实字段');
assert(d.restore.maintenance === false && d.restore.running === false, '恢复状态来自维护/恢复模块');

currentUser = { uid: 2, username: 'viewer', level: 1, is_super: 0 };
const ovDenied = await get('/api/backup/overview');
assert(ovDenied.statusCode === 403 && ovDenied.json().code === -1, '普通用户读概览被 403 拒绝');
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };

// ================= 2. 校验 =================
const v = (await post('/api/backup/restore/verify', { jobId: 900 })).json();
assert(v.code === 0, '校验合法整站归档成功');
assert(v.data.scope === 'site' && v.data.jobId === 900, '返回 scope 与 jobId');
assert(v.data.tables.user.inserted === 2 && v.data.tables.domain.inserted === 1, '逐表列出归档行数（user 2 / domain 1）');
assert(v.data.totalRows === 3 && v.data.tableCount === 2, `合计行数与表数正确（${v.data.totalRows} 行 / ${v.data.tableCount} 表）`);
assert(v.data.fileName === fname && v.data.size === fsize, '返回归档文件名与大小');
assert(v.data.archiveCreatedAt === '2026-12-15 03:00:00' && v.data.appVersion === APP_VERSION, `返回归档头里的创建时间与应用版本（${v.data.appVersion}）`);
assert(Array.isArray(v.data.warnings) && v.data.warnings.length === 0, '预检无警告');

const noJob = (await post('/api/backup/restore/verify', {})).json();
assert(noJob.code === -1 && noJob.msg.includes('请选择'), '不传 jobId 被拒绝');
const missing = (await post('/api/backup/restore/verify', { jobId: 999 })).json();
assert(missing.code === -1, '不存在的作业被拒绝');
const failed = (await post('/api/backup/restore/verify', { jobId: 901 })).json();
assert(failed.code === -1 && failed.msg.includes('请选择'), '失败作业没有归档文件名，不能校验');
const gone = (await post('/api/backup/restore/verify', { jobId: 902 })).json();
assert(gone.code === -1 && gone.msg.includes('不存在'), `归档文件缺失被拒绝：${gone.msg}`);
const userJob = (await post('/api/backup/restore/verify', { jobId: 903 })).json();
assert(userJob.code === -1 && userJob.msg.includes('整站'), `个人备份被拒绝：${userJob.msg}`);
const corrupt = (await post('/api/backup/restore/verify', { jobId: 904 })).json();
assert(corrupt.code === -1 && !!corrupt.msg, `损坏文件被拒绝：${corrupt.msg}`);

// 密钥不匹配：换掉当前密钥后旧归档不能用（历史密钥里没有保留这把）
const otherKey = randomBytes(32);
await config.configSet('backup_key', otherKey.toString('base64url'));
const wrongKey = (await post('/api/backup/restore/verify', { jobId: 900 })).json();
assert(wrongKey.code === -1 && wrongKey.msg.includes('密钥'), `密钥不匹配被拒绝：${wrongKey.msg}`);
// 跨站点恢复：在目标站点（密钥不同）填入源站点备份密钥即可校验
const crossOk = (await post('/api/backup/restore/verify', { jobId: 900, backup_key: key.toString('base64url') })).json();
assert(crossOk.code === 0 && crossOk.data.totalRows === 3, '填写源站点备份密钥后可跨站点校验归档');
const crossStd = (await post('/api/backup/restore/verify', { jobId: 900, backup_key: key.toString('base64') })).json();
assert(crossStd.code === 0, '标准 Base64 格式的备份密钥同样可用');
const crossBadFormat = (await post('/api/backup/restore/verify', { jobId: 900, backup_key: 'not-a-key' })).json();
assert(crossBadFormat.code === -1 && crossBadFormat.msg.includes('格式'), `非法密钥格式被拒绝：${crossBadFormat.msg}`);
const crossWrong = (await post('/api/backup/restore/verify', { jobId: 900, backup_key: randomBytes(32).toString('base64url') })).json();
assert(crossWrong.code === -1 && crossWrong.msg.includes('不匹配'), `填错密钥被拒绝并提示：${crossWrong.msg}`);

// 上传文件导入：跨站点归档在目标站点密钥不同时，填写源站点备份密钥即可通过预检
function multipartImport(fields: Record<string, string>, fileName: string, body: Buffer): Promise<any> {
  const boundary = '----dnsmgrcheck' + randomBytes(6).toString('hex');
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    ),
  );
  parts.push(body);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return app
    .inject({
      method: 'POST',
      url: '/api/backup/import',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat(parts),
    })
    .then((r) => r.json());
}
const archiveBody = readFileSync(file);
const upNoKey = await multipartImport({ dry_run: 'true', mode: 'merge' }, 'site-cross.dnsmgrbk', archiveBody);
assert(upNoKey.code === -1 && upNoKey.msg.includes('其他站点'), `上传跨站点归档未填密钥被拒绝：${upNoKey.msg}`);
const upPath = upNoKey.msg || '';
assert(upPath.includes('查看密钥'), '上传跨站点归档的报错提示去哪里取密钥');
const upOk = await multipartImport(
  { dry_run: 'true', mode: 'merge', backup_key: key.toString('base64url') },
  'site-cross.dnsmgrbk',
  archiveBody,
);
assert(upOk.code === 0 && upOk.data?.dryRun === true && upOk.data?.tables?.user?.inserted === 2, '上传跨站点归档填写源密钥后通过预检');
assert(upOk.data?.tables?.domain?.inserted === 1, '预检结果包含归档表行数');
await config.configSet('backup_key', key.toString('base64url'));
const restored = (await post('/api/backup/restore/verify', { jobId: 900 })).json();
assert(restored.code === 0, '换回原密钥后校验恢复通过');

currentUser = { uid: 2, username: 'viewer', level: 1, is_super: 0 };
const vDenied = await post('/api/backup/restore/verify', { jobId: 900 });
assert(vDenied.statusCode === 403 && vDenied.json().code === -1, '普通用户校验被 403 拒绝');

// ================= 3. 查看备份密钥（跨站点恢复用） =================
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 0 };
const rvNonSuper = await post('/api/backup/key/reveal', { password: 'password123' });
assert(rvNonSuper.statusCode === 403 && rvNonSuper.json().code === -1, '非超级管理员不能查看备份密钥');
currentUser = { uid: adminId, username: 'admin', level: 2, is_super: 1 };
const rvNoPw = (await post('/api/backup/key/reveal', {})).json();
assert(rvNoPw.code === -1 && /密码|确认/.test(rvNoPw.msg), '查看备份密钥必须再次确认登录密码');
const rvBadPw = (await post('/api/backup/key/reveal', { password: 'wrong-password' })).json();
assert(rvBadPw.code === -1, '登录密码错误不能查看备份密钥');
const rvOk = (await post('/api/backup/key/reveal', { password: 'password123' })).json();
assert(rvOk.code === 0 && rvOk.data.key === key.toString('base64url'), '超级管理员确认密码后可读取当前备份密钥');
assert(Array.isArray(rvOk.data.history) && !rvOk.data.history.includes(rvOk.data.key), '返回历史密钥且不与当前密钥重复');

await app.close();
console.log('\n备份页面接口自检全部通过');
