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

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-performance-check-'));
process.env.DNSMGR_DATA_DIR = dir;
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const config = await import('../src/config.js');
const auth = await import('../src/auth.js');
const visibility = await import('../src/lib/accounts/visibility.js');
const secret = await import('../src/lib/secret.js');
const { getSqliteCacheStats } = await import('../src/db/sqlite.js');
const { deriveSysKek } = await import('../src/lib/vault/keys.js');

const cfg = {
  db_type: 'sqlite' as const,
  db_host: '',
  db_port: 3306,
  db_user: '',
  db_password: '',
  db_name: 'sqlite',
  db_prefix: 'dnsmgr_',
  db_file: '',
};
const install = await installer.performInstall(cfg, 'admin', 'password123');
assert(install.ok, 'SQLite 安装成功，准备性能回归环境');

// 1. 同一 SQL 应只翻译/编译一次，后续命中 SQLite 计划缓存和预编译语句缓存。
const before = getSqliteCacheStats();
for (let i = 0; i < 5; i++) {
  const rows = await db.query<any>('SELECT 987654321 AS n');
  assert(Number(rows[0]?.n) === 987654321, `重复查询结果正确（第 ${i + 1} 次）`);
}
const after = getSqliteCacheStats();
assert(after.planMisses - before.planMisses === 1, '同一 SQL 只进入一次计划缓存');
assert(after.planHits - before.planHits === 4, '后续查询命中 SQLite 计划缓存');
assert(after.stmtMisses - before.stmtMisses === 1, '同一 SQL 只预编译一次');
assert(after.stmtHits - before.stmtHits === 4, '后续查询命中 SQLite 预编译语句缓存');

// 2. 事务连接复用后，回滚不能污染下一次事务。
let rolledBack = false;
try {
  await db.withTransaction(async (q) => {
    await q('INSERT INTO dnsmgr_config (`key`, value) VALUES (?, ?)', ['perf_tx_rollback', '1']);
    throw new Error('perf-rollback');
  });
} catch {
  rolledBack = true;
}
assert(rolledBack, '事务异常按预期回滚');
assert(!(await db.queryOne('SELECT value FROM dnsmgr_config WHERE `key` = ?', ['perf_tx_rollback'])), '回滚后没有残留数据');
await db.withTransaction(async (q) => {
  await q('INSERT INTO dnsmgr_config (`key`, value) VALUES (?, ?)', ['perf_tx_commit', '1']);
});
assert((await db.queryOne<any>('SELECT value FROM dnsmgr_config WHERE `key` = ?', ['perf_tx_commit']))?.value === '1', '复用连接的下一次事务正常提交');

// 3. 私有域名权限展开缓存：命中期间保持旧结果，权限失效后立即刷新。
await db.query(
  `INSERT INTO dnsmgr_user (username, password, is_api, apikey, level, regtime, lasttime, status, is_super)
   VALUES (?, 'x', 0, '', 1, NOW(), NOW(), 1, 0)`,
  ['perf_user'],
);
const user = await db.queryOne<any>('SELECT id FROM dnsmgr_user WHERE username = ?', ['perf_user']);
assert(!!user?.id, '创建普通用户');
await db.query(
  `INSERT INTO dnsmgr_account (type, name, config, visibility, owner_uid, addtime)
   VALUES ('cloudflare', 'perf-private', '{}', 'private', ?, NOW())`,
  [user.id],
);
const account = await db.queryOne<any>('SELECT id FROM dnsmgr_account WHERE name = ?', ['perf-private']);
assert(!!account?.id, '创建私有账户');
await db.query(
  `INSERT INTO dnsmgr_domain (aid, cid, name, addtime) VALUES (?, 0, ?, NOW())`,
  [account.id, 'perf-private.example.com'],
);
const actor = { uid: Number(user.id), level: 1 };
let perms = await visibility.getEffectivePermissions(actor);
assert(perms.some((p) => p.domain === 'perf-private.example.com'), '私有账户域名隐式进入有效权限');

await db.query(
  `INSERT INTO dnsmgr_permission (uid, domain, sub, readonly, expiretime) VALUES (?, ?, NULL, 0, NULL)`,
  [user.id, 'perf-explicit.example.com'],
);
perms = await visibility.getEffectivePermissions(actor);
assert(!perms.some((p) => p.domain === 'perf-explicit.example.com'), '权限展开结果在 TTL 内命中缓存');
auth.invalidateUserPermissions(Number(user.id));
perms = await visibility.getEffectivePermissions(actor);
assert(perms.some((p) => p.domain === 'perf-explicit.example.com'), '权限失效后缓存立即刷新');

await db.query(
  `INSERT INTO dnsmgr_domain (aid, cid, name, addtime) VALUES (?, 0, ?, NOW())`,
  [account.id, 'perf-private-2.example.com'],
);
perms = await visibility.getEffectivePermissions(actor);
assert(!perms.some((p) => p.domain === 'perf-private-2.example.com'), '私有域名列表在 TTL 内命中缓存');
auth.invalidateAllUserPermissions();
perms = await visibility.getEffectivePermissions(actor);
assert(perms.some((p) => p.domain === 'perf-private-2.example.com'), '全局权限失效后私有域名缓存刷新');

// 4. 系统密钥变化后，密文解密缓存必须失效，不能返回旧密钥结果。
const originalKey = await config.getSysKey();
secret.setSecretKey('perf-secret-key-a');
const encrypted = secret.encryptText('perf-secret-payload');
assert(secret.decryptText(encrypted) === 'perf-secret-payload', '首次解密成功');
secret.setSecretKey('perf-secret-key-b');
assert(secret.decryptText(encrypted) === null, '密钥切换后旧密文不能命中缓存');
secret.setSecretKey('perf-secret-key-a');
assert(secret.decryptText(encrypted) === 'perf-secret-payload', '密钥切回后仍可正确解密');
secret.setSecretKey(originalKey);

// 5. 便捷模式系统 KEK 缓存：同 key 复用同一结果，key 变化重新派生。
const kekA1 = deriveSysKek('perf-kek-a');
const kekA2 = deriveSysKek('perf-kek-a');
const kekB = deriveSysKek('perf-kek-b');
assert(kekA1 === kekA2, '系统 KEK 同 key 命中缓存');
assert(!kekA1.equals(kekB), '系统 KEK 不同 key 重新派生');

console.log('性能回归自检全部通过');
