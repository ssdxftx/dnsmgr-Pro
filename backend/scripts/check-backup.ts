import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { ensureDataDirs, openArchive, readArchiveHeader, tmpDir, writeArchive } from '../src/lib/backup/archive.js';
import { importArchive } from '../src/lib/backup/import.js';
import { decodeStoredValue, encodeRow } from '../src/lib/backup/manifest.js';
import { decryptWithDek, deriveKek, encryptWithDek, newDek, unwrapDek, wrapDek } from '../src/lib/vault/keys.js';

function assert(cond: any, msg: string): void {
  if (!cond) {
    console.error('失败：' + msg);
    process.exit(1);
  }
  console.log('通过：' + msg);
}

const dir = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-backup-check-'));
process.env.DNSMGR_DATA_DIR = dir;
const key = randomBytes(32);
const out = path.join(dir, 'site-test.dnsmgrbk');

const userCols = ['id', 'username', 'blob', 'cfg'];
const users = [
  { id: 1, username: 'admin', blob: Buffer.from('secret-bytes'), cfg: 'enc:u1:aaa:bbb:ccc' },
  { id: 2, username: 'bob', blob: Buffer.alloc(0), cfg: null },
];
const domainCols = ['id', 'name', 'note'];

const written = await writeArchive(
  {
    header: { scope: 'site', createdAt: '2026-10-20 00:00:00' },
    tables: async function* () {
      yield { name: 'user', columns: userCols, rows: users.map((r) => encodeRow(r, userCols)) };
      yield {
        name: 'domain',
        columns: domainCols,
        rows: [{ id: 1, name: 'a.example.com', note: '包含 } 和 ] 的字符串' }],
      };
    },
  },
  key,
  out,
);

assert(written.size > 0, '归档写入非空');
assert(written.stats.tables.user.rows === 2, 'header 记录 user 行数');

const head = await readArchiveHeader(out);
assert(head.header.tables?.user?.rows === 2, '文件头可读取行数');
assert(head.header.scope === 'site', '文件头保留 scope');

const opened = await openArchive(out, key);
const userRows: any[] = [];
for await (const row of opened.readTable('user')!) userRows.push(row);
assert(userRows.length === 2, '解析 user 表');
assert(Buffer.from(userRows[0].blob.__b64, 'base64').toString() === 'secret-bytes', 'Buffer 以 base64 往返');
assert(userRows[0].cfg === 'enc:u1:aaa:bbb:ccc', 'enc:u1: 密文原样保留');
const domainRows: any[] = [];
for await (const row of opened.readTable('domain')!) domainRows.push(row);
assert(domainRows[0].note === '包含 } 和 ] 的字符串', '字符串中的括号不影响按表解析');
assert(decodeStoredValue(userRows[0].blob).toString() === 'secret-bytes', 'Buffer 还原');
await opened.dispose();

let wrongKeyMsg = '';
try {
  await openArchive(out, randomBytes(32));
} catch (e: any) {
  wrongKeyMsg = String(e?.message || '');
}
assert(wrongKeyMsg === '备份密钥错误', '错误密钥返回「备份密钥错误」');

async function writeMetaArchive(file: string, header: Record<string, any>): Promise<void> {
  await writeArchive(
    {
      header,
      tables: async function* () {
        yield { name: 'user', columns: ['id', 'username'], rows: [] };
      },
    },
    key,
    file,
  );
}

async function expectImportRejected(file: string, opts: any, label: string): Promise<void> {
  let message = '';
  try {
    await importArchive(file, opts);
  } catch (e: any) {
    message = String(e?.message || '');
  }
  assert(!!message, label);
}

const installArchive = path.join(dir, 'install-test.dnsmgrbk');
await writeMetaArchive(installArchive, { scope: 'install' });
await expectImportRejected(
  installArchive,
  { key, mode: 'merge', actor: { uid: 2, username: 'bob' } },
  '非管理员导入 install scope 被拒绝',
);
await expectImportRejected(
  out,
  { key, mode: 'merge', actor: { uid: 2, username: 'bob' } },
  '非管理员导入 site scope 被拒绝',
);
const noScopeArchive = path.join(dir, 'noscope-test.dnsmgrbk');
await writeMetaArchive(noScopeArchive, {});
await expectImportRejected(
  noScopeArchive,
  { key, mode: 'merge', actor: { uid: 2, username: 'bob' } },
  '缺少 scope 的归档被拒绝',
);
const userArchive = path.join(dir, 'user-test.dnsmgrbk');
await writeMetaArchive(userArchive, { scope: 'user', ownerUid: 1 });
await expectImportRejected(
  userArchive,
  { key, mode: 'merge', actor: { uid: 2, username: 'bob' } },
  '非管理员导入他人个人备份被拒绝',
);
// 管理员同样不能把个人归档导到别人账号：否则可按 ownerUid 复用超管并注入 api_key
await expectImportRejected(
  userArchive,
  { key, mode: 'merge', actor: { uid: 2, username: 'bob' }, actorIsAdmin: true },
  '管理员导入他人个人备份被拒绝',
);

const dek = newDek();
const kek = await deriveKek('correct horse battery staple', randomBytes(16));
const wrapped = wrapDek(kek, dek, 7);
assert(unwrapDek(kek, wrapped, 7)?.equals(dek) === true, '保险库 DEK 包裹/解包');
assert(unwrapDek(kek, wrapped, 8) === null, 'uid 不匹配时解包失败');
const cipherText = encryptWithDek(dek, '{"token":"x"}');
assert(decryptWithDek(dek, cipherText) === '{"token":"x"}', 'enc:u1: 往返');
assert(decryptWithDek(newDek(), cipherText) === null, '错误 DEK 无法解密');

// 数据卷 tmp 不可写时（如非 root 运行遇到旧版本 root 属主的 tmp）退回系统临时目录，备份仍应成功
const blocked = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-backup-blocked-'));
await writeFile(path.join(blocked, 'tmp'), 'occupied');
process.env.DNSMGR_DATA_DIR = blocked;
const fallbackTmp = tmpDir();
assert(fallbackTmp !== path.join(blocked, 'tmp') && fallbackTmp.startsWith(os.tmpdir()), `临时区不可写时改用系统临时目录（${fallbackTmp}）`);
const exportDir = path.join(fallbackTmp, `export-check-${randomBytes(4).toString('hex')}`);
await mkdir(exportDir, { recursive: true, mode: 0o700 });
await rm(exportDir, { recursive: true, force: true });
assert(true, '备用临时目录可创建导出工作目录');
const blockedOut = path.join(blocked, 'backups', 'blocked-tmp-test.dnsmgrbk');
await writeArchive(
  {
    header: { scope: 'site', createdAt: '2026-12-27 00:00:00' },
    tables: async function* () {
      yield { name: 'user', columns: ['id', 'username'], rows: [{ id: 1, username: 'admin' }] };
    },
  },
  key,
  blockedOut,
);
assert((await readArchiveHeader(blockedOut)).header.scope === 'site', '数据卷 tmp 不可写时仍可写出归档');
const blockedBackups = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-backup-ro-'));
await writeFile(path.join(blockedBackups, 'backups'), 'occupied');
process.env.DNSMGR_DATA_DIR = blockedBackups;
let backupDirMsg = '';
try {
  await ensureDataDirs();
} catch (e: any) {
  backupDirMsg = String(e?.message || '');
}
assert(backupDirMsg.includes('备份目录不可写'), `备份目录不可写时给出明确提示（${backupDirMsg}）`);
process.env.DNSMGR_DATA_DIR = dir;
await rm(blocked, { recursive: true, force: true });
await rm(blockedBackups, { recursive: true, force: true });

console.log('\n备份与保险库自检全部通过');
