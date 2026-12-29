// 低优先级/优化项回归：域名列表普通用户分页、CDN 站点级授权回退、通知日志批量写入。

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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-lowpriority-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'test-lowpriority-key-'.padEnd(40, 'k');

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { resolveCdnZoneAccess, invalidateAllCdnPermissions } = await import('../src/lib/cdn/access.js');
const { logNotifyChannels } = await import('../src/lib/notifyLog.js');
const { moduleForPath } = await import('../src/lib/apiKeys.js');
const Fastify = (await import('fastify')).default;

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

// ---------------- 普通用户域名列表：SQL 收口 + 分页 + 关键词过滤 ----------------
const guest = { uid: 2000, username: 'guest', level: 1, is_super: 0 };
await db.query(
  `INSERT INTO ${T('account')} (id, type, name, config, visibility, owner_uid)
   VALUES (1, 'aliyun', 'shared', '', 'shared', 1000)`,
);
for (const name of ['example.com', 'example.net', 'example.org']) {
  await db.query(
    `INSERT INTO ${T('domain')} (id, aid, name, recordcount, checkstatus) VALUES (?, ?, ?, ?, 1)`,
    [name === 'example.com' ? 1 : name === 'example.net' ? 2 : 3, 1, name, 2],
  );
  await db.query(`INSERT INTO ${T('permission')} (uid, domain, sub, readonly) VALUES (?, ?, NULL, 0)`, [guest.uid, name]);
}

const app = Fastify({ logger: false });
app.decorate('authenticate', async (req: any) => {
  req.user = { ...guest };
});
await app.register((await import('../src/routes/domain.js')).default);

const page = await app.inject({ method: 'GET', url: '/api/domains?limit=1&offset=0' });
const pageBody: any = JSON.parse(page.body);
assert(page.statusCode === 200 && pageBody.code === 0, '普通用户域名列表可分页');
assert(pageBody.data.length === 1 && pageBody.total === 3 && pageBody.size === 1 && pageBody.offset === 0, '普通用户分页返回正确的 total/size/offset');
assert(pageBody.data[0].name === 'example.org', '普通用户分页按 id 倒序');

const page2 = await app.inject({ method: 'GET', url: '/api/domains?limit=1&offset=1' });
const page2Body: any = JSON.parse(page2.body);
assert(page2Body.data.length === 1 && page2Body.data[0].name === 'example.net' && page2Body.total === 3, '普通用户 offset 分页正确');

const keyword = await app.inject({ method: 'GET', url: '/api/domains?limit=1&offset=0&kw=example.net' });
const keywordBody: any = JSON.parse(keyword.body);
assert(keywordBody.code === 0 && keywordBody.data.length === 1 && keywordBody.data[0].name === 'example.net' && keywordBody.total === 1, '普通用户关键词过滤后分页正确');

const basic = await app.inject({ method: 'GET', url: '/api/domains?basic=1' });
const basicBody: any = JSON.parse(basic.body);
assert(basicBody.code === 0 && basicBody.data.length === 3 && basicBody.data.every((d: any) => !('recordcount' in d)), 'basic 清单保持全量轻量语义');
await app.close();

// ---------------- CDN 站点级授权：必须覆盖 zone 下全部域名 ----------------
await db.query(
  `INSERT INTO ${T('cdn_account')} (id, type, name, config, visibility, owner_uid)
   VALUES (10, 'cloudflare', 'shared-cdn', '', 'shared', 1000)`,
);
await db.query(
  `INSERT INTO ${T('cdn_domain')} (aid, name, route, zone_id, origin) VALUES
   (10, 'a.example.com', 'cloudflare', 'zone-1', 'origin.example.com'),
   (10, 'b.example.com', 'cloudflare', 'zone-1', 'origin.example.com')`,
);
await db.query(
  `INSERT INTO ${T('cdn_permission')} (uid, aid, domain, include_sub, readonly) VALUES (2000, 10, 'a.example.com', 1, 0)`,
);
invalidateAllCdnPermissions();
const account = await db.queryOne<any>(`SELECT * FROM ${T('cdn_account')} WHERE id = 10`);
assert((await resolveCdnZoneAccess(guest, account, 'zone-1')) === null, '只授权 zone 内一个域名时，站点级接口拒绝');

await db.query(`INSERT INTO ${T('cdn_permission')} (uid, aid, domain, include_sub, readonly) VALUES (2000, 10, 'b.example.com', 1, 0)`);
invalidateAllCdnPermissions();
assert((await resolveCdnZoneAccess(guest, account, 'zone-1')) === 'write', '覆盖 zone 内全部域名时可写');

await db.query(`UPDATE ${T('cdn_permission')} SET readonly = 1 WHERE uid = 2000 AND aid = 10 AND domain = 'b.example.com'`);
invalidateAllCdnPermissions();
assert((await resolveCdnZoneAccess(guest, account, 'zone-1')) === 'readonly', '任一域名只读时站点级降级为只读');

// 账户级接口不能因为请求里顺手带了 zoneId 就回退到站点级授权。
const cdnApp = Fastify({ logger: false });
cdnApp.decorate('authenticate', async (req: any) => {
  req.user = { ...guest };
});
await cdnApp.register((await import('../src/routes/cdn.js')).default);
const bypass = await cdnApp.inject({
  method: 'POST',
  url: '/api/cdn/accounts/10/sites',
  payload: { zoneId: 'zone-1', name: 'bypass.example.com' },
});
assert(bypass.statusCode === 404, '账户级创建站点不能借额外 zoneId 回退');
await cdnApp.close();

// ---------------- 通知日志批量写入 / API Key 模块映射 ----------------
logNotifyChannels('monitor', 'batch.test', [
  { channel: 'email', ok: true, message: 'batch', detail: { a: 1 } },
  { channel: 'webhook', ok: false, message: 'batch', detail: { a: 2 } },
]);
await new Promise((resolve) => setTimeout(resolve, 80));
const logCount = Number((await db.queryOne<any>(`SELECT COUNT(*) AS c FROM ${T('notification_log')} WHERE event = 'batch.test'`))?.c || 0);
assert(logCount === 2, '多渠道路由的通知日志一次写入两条');

assert(moduleForPath('GET', '/api/sso/overview') === 'users', 'SSO 路由归入 users 模块');
assert(moduleForPath('GET', '/api/mcp/tools') === 'mcp', 'MCP 路由归入 mcp 模块');
assert(moduleForPath('GET', '/api/not-registered/x') === 'unknown', '未登记路由保持 fail-closed');

console.log('全部低优先级/优化项自检通过');
