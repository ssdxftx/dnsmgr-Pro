import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rmdir, unlink } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { query, table, listColumns } from '../../db.js';
import { isGeneratedColumn } from '../../db/types.js';
import { getSysKey } from '../../config.js';
import { APP_VERSION } from '../version.js';
import { fmtDateTime, yieldToEventLoop } from '../util.js';
import { deriveKek, deriveSysKek, KDF_PARAMS, kdfParamsFromStored, unwrapDek, wrapDek } from '../vault/keys.js';
import { archiveFileName, backupsDir, ensureDataDirs, resolveArchivePath, tmpDir, writeArchive, type ArchiveStats, type ArchiveTableChunk } from './archive.js';
import { ensureBackupKey, getBackupKey } from './key.js';
import { encodeRow, EXCLUDE_COLUMNS, TABLES, type BackupTable } from './manifest.js';
import { readSnapshot, type SnapshotRead } from './snapshot.js';
import { withDistributedLockResult } from '../scheduler/distLock.js';
import { isTempActive, markTempActive, markTempDone } from './tmpRegistry.js';

export interface ExportOptions {
  scope: 'site' | 'user';
  ownerUid?: number;
  includeLogs?: boolean;
  kind?: 'manual' | 'schedule' | 'pre_restore';
  passphrase?: string;
  forceFull?: boolean;
  /** 计划备份所属的 backup_schedule.id，用于按计划执行保留策略 */
  scheduleId?: number;
}

export interface ExportResult {
  jobId: number;
  file: string;
  size: number;
  checksum: string;
  stats: ArchiveStats;
}

interface UserContext {
  uid: number;
  accountIds: Set<number>;
  cdnAccountIds: Set<number>;
  certAccountIds: Set<number>;
  domainIds: Set<number>;
  cdnDomainIds: Set<number>;
  certOrderIds: Set<number>;
  taskIds: Set<number>;
}

// 个人备份只导出个人导入流程能够恢复的表。导出侧与导入侧必须使用同一份范围，
// 否则归档里会包含域名/解析/任务/证书等数据，恢复时被静默跳过，用户却看到“导入成功”。
const USER_EXPORT_TABLES = new Set<string>([
  'user',
  'user_vault',
  'api_key',
  'account',
  'cdn_account',
  'cert_account',
]);

async function buildUserContext(read: SnapshotRead, uid: number): Promise<UserContext> {
  const accounts = await read(`SELECT id FROM ${table('account')} WHERE owner_uid = ?`, [uid]);
  const cdnAccounts = await read(`SELECT id FROM ${table('cdn_account')} WHERE owner_uid = ?`, [uid]);
  const certAccounts = await read(`SELECT id FROM ${table('cert_account')} WHERE owner_uid = ?`, [uid]);
  const accountIds = new Set<number>(accounts.map((r: any) => Number(r.id)));
  const cdnAccountIds = new Set<number>(cdnAccounts.map((r: any) => Number(r.id)));
  const certAccountIds = new Set<number>(certAccounts.map((r: any) => Number(r.id)));

  // 个人备份只导出本人私有账户名下的资产。不能把「有子域名授权的共享域名」
  // 纳入范围，否则会把其他用户的检测任务、告警邮箱、CDN 元数据一起导走。
  // 查询按本人账户 ID 下推，避免为了筛选而把全站域名/CDN/证书/任务读入内存。
  const ids = (set: Set<number>) => [...set];
  const inClause = (list: number[]) => list.map(() => '?').join(',');
  const domainIds = new Set<number>();
  if (accountIds.size) {
    const rows = await read(
      `SELECT id, aid FROM ${table('domain')} WHERE aid IN (${inClause(ids(accountIds))})`,
      ids(accountIds),
    );
    for (const d of rows as any[]) domainIds.add(Number(d.id));
  }

  const cdnDomainIds = new Set<number>();
  if (cdnAccountIds.size) {
    const rows = await read(
      `SELECT id, aid FROM ${table('cdn_domain')} WHERE aid IN (${inClause(ids(cdnAccountIds))})`,
      ids(cdnAccountIds),
    );
    for (const d of rows as any[]) cdnDomainIds.add(Number(d.id));
  }

  const certOrderIds = new Set<number>();
  if (certAccountIds.size) {
    const rows = await read(
      `SELECT id, aid FROM ${table('cert_order')} WHERE aid IN (${inClause(ids(certAccountIds))})`,
      ids(certAccountIds),
    );
    for (const o of rows as any[]) certOrderIds.add(Number(o.id));
  }

  const taskIds = new Set<number>();
  if (domainIds.size) {
    const rows = await read(
      `SELECT id, did FROM ${table('dmtask')} WHERE did IN (${inClause(ids(domainIds))})`,
      ids(domainIds),
    );
    for (const t of rows as any[]) taskIds.add(Number(t.id));
  }

  return { uid, accountIds, cdnAccountIds, certAccountIds, domainIds, cdnDomainIds, certOrderIds, taskIds };
}

/** 整站归档中按用户归属过滤的表清单：check:backup-full 据此校验新表没有漏登记排除规则 */
export const SITE_USER_SCOPED_TABLES: string[] = [
  'user', 'user_vault', 'api_key', 'permission', 'cdn_permission', 'user_pref', 'recovery_code',
  'user_identity', 'user_invite', 'log', 'audit_log',
  'account', 'cdn_account', 'cert_account', 'cf_rule_credential',
  'dmtask', 'dmlog', 'dns_check_task', 'sctask', 'optimizeip', 'cdn_preheat_task', 'cdn_cache_task',
  'site_security', 'site_rule', 'site_rule_apply',
  'approval_request', 'approval_decision', 'oncall_shift', 'oncall_escalation',
  'cred_meta', 'cred_plan', 'cred_rollback', 'cred_rotation', 'cred_revoke', 'cred_probe', 'cred_probe_log',
  'deploy_account_meta', 'deploy_account_history', 'deploy_account_log',
  'incident', 'incident_action', 'incident_event', 'retry_policy',
];

interface SiteExclusions {
  users: Set<number>;
  /** 被排除用户的用户名：who / by_name / owner / actor 等按用户名记录归属的列用 */
  names: Set<string>;
  accounts: Set<number>;
  cdnAccounts: Set<number>;
  certAccounts: Set<number>;
  domains: Set<number>;
  cdnDomains: Set<number>;
  certOrders: Set<number>;
  tasks: Set<number>;
}

const marks = (ids: number[]) => ids.map(() => '?').join(',');

async function buildSiteExclusions(read: SnapshotRead, users: Set<number>): Promise<SiteExclusions> {
  const ex: SiteExclusions = {
    users,
    names: new Set(),
    accounts: new Set(),
    cdnAccounts: new Set(),
    certAccounts: new Set(),
    domains: new Set(),
    cdnDomains: new Set(),
    certOrders: new Set(),
    tasks: new Set(),
  };
  if (!users.size) return ex;
  const uidList = [...users];
  const nameRows = (await read(
    `SELECT username FROM ${table('user')} WHERE id IN (${marks(uidList)})`,
    uidList,
  )) as any[];
  for (const r of nameRows) ex.names.add(String(r.username || ''));
  const collect = (rows: any[], target: Set<number>) => {
    for (const r of rows) target.add(Number(r.id));
  };
  collect(
    (await read(`SELECT id FROM ${table('account')} WHERE visibility = 'private' AND owner_uid IN (${marks(uidList)})`, uidList)) as any[],
    ex.accounts,
  );
  collect(
    (await read(`SELECT id FROM ${table('cdn_account')} WHERE visibility = 'private' AND owner_uid IN (${marks(uidList)})`, uidList)) as any[],
    ex.cdnAccounts,
  );
  collect(
    (await read(`SELECT id FROM ${table('cert_account')} WHERE visibility = 'private' AND owner_uid IN (${marks(uidList)})`, uidList)) as any[],
    ex.certAccounts,
  );
  if (ex.accounts.size) {
    const accountList = [...ex.accounts];
    collect(
      (await read(`SELECT id FROM ${table('domain')} WHERE aid IN (${marks(accountList)})`, accountList)) as any[],
      ex.domains,
    );
  }
  if (ex.cdnAccounts.size) {
    const accountList = [...ex.cdnAccounts];
    collect(
      (await read(`SELECT id FROM ${table('cdn_domain')} WHERE aid IN (${marks(accountList)})`, accountList)) as any[],
      ex.cdnDomains,
    );
  }
  if (ex.certAccounts.size) {
    const accountList = [...ex.certAccounts];
    collect(
      (await read(`SELECT id FROM ${table('cert_order')} WHERE aid IN (${marks(accountList)})`, accountList)) as any[],
      ex.certOrders,
    );
  }
  if (ex.domains.size) {
    const domainList = [...ex.domains];
    collect(
      (await read(`SELECT id FROM ${table('dmtask')} WHERE did IN (${marks(domainList)})`, domainList)) as any[],
      ex.tasks,
    );
  }
  collect(
    (await read(`SELECT id FROM ${table('dmtask')} WHERE owner_uid IN (${marks(uidList)})`, uidList)) as any[],
    ex.tasks,
  );
  return ex;
}

function siteFilter(name: string, ex: SiteExclusions) {
  return (row: any): boolean => {
    // 运行态标志不进归档：否则恢复中的快照被带到别的站点会永久卡在维护模式
    if (name === 'config') {
      // backup_key_prev 是历史备份密钥数组：带进归档等于把轮换前的密钥一起泄露
      return !['maintenance', 'sys_key', 'backup_key', 'backup_key_prev'].includes(String(row.key));
    }
    if (!ex.users.size) return true;
    if (name === 'user') return !ex.users.has(Number(row.id));
    if (name === 'user_vault') return !ex.users.has(Number(row.uid));
    if (name === 'api_key') return !ex.users.has(Number(row.uid));
    if (name === 'user_pref' || name === 'recovery_code' || name === 'user_identity') {
      return !ex.users.has(Number(row.uid));
    }
    if (name === 'user_invite') {
      return !ex.users.has(Number(row.invited_by)) && !ex.users.has(Number(row.accepted_uid));
    }
    if (name === 'log') return !ex.users.has(Number(row.uid));
    if (name === 'account') return !ex.accounts.has(Number(row.id));
    if (name === 'cdn_account') return !ex.cdnAccounts.has(Number(row.id));
    if (name === 'cert_account') return !ex.certAccounts.has(Number(row.id));
    if (name === 'permission' || name === 'cdn_permission' || name === 'audit_log') return !ex.users.has(Number(row.uid));
    if (name === 'dns_check_task') return !ex.users.has(Number(row.uid)) && !ex.domains.has(Number(row.did));
    if (name === 'domain') return !ex.domains.has(Number(row.id));
    if (name === 'dmtask') return !ex.users.has(Number(row.owner_uid)) && !ex.domains.has(Number(row.did));
    if (name === 'sctask') return !ex.users.has(Number(row.owner_uid)) && !ex.domains.has(Number(row.did));
    if (name === 'optimizeip') return !ex.users.has(Number(row.owner_uid)) && !ex.domains.has(Number(row.did));
    if (name === 'cdn_preheat_task' || name === 'cdn_cache_task') return !ex.users.has(Number(row.owner_uid));
    if (name === 'domain_alias' || name === 'cert_cname') {
      return !ex.domains.has(Number(row.did));
    }
    if (name === 'cert_link_log') return !ex.cdnDomains.has(Number(row.did));
    if (name === 'dmlog') return !ex.tasks.has(Number(row.taskid));
    if (name === 'cdn_domain') return !ex.cdnDomains.has(Number(row.id));
    if (name === 'cdn_cache_rule') return !ex.cdnDomains.has(Number(row.did));
    if (name === 'cf_rule_credential') return !ex.accounts.has(Number(row.aid));
    if (name === 'cert_order') return !ex.certOrders.has(Number(row.id));
    if (name === 'cert_domain' || name === 'cert_deploy') return !ex.certOrders.has(Number(row.oid));
    // 以下为 1.39.5 补入整站清单的新表：多数带用户归属列，不排除会让「排除用户」形同虚设
    if (name === 'approval_request') return !ex.users.has(Number(row.requester_uid));
    if (name === 'approval_decision') return !ex.names.has(String(row.who || ''));
    if (name === 'oncall_shift') return !ex.users.has(Number(row.uid));
    if (name === 'oncall_escalation') return !ex.names.has(String(row.who || ''));
    if (name === 'cred_meta') return !ex.names.has(String(row.owner || ''));
    if (name === 'cred_plan' || name === 'cred_rollback') return !ex.users.has(Number(row.by_uid));
    if (name === 'cred_rotation' || name === 'cred_revoke') return !ex.users.has(Number(row.by_uid));
    if (name === 'deploy_account_meta') return !ex.names.has(String(row.owner || ''));
    if (name === 'deploy_account_history' || name === 'deploy_account_log') return !ex.names.has(String(row.by_name || ''));
    if (name === 'incident') return !ex.users.has(Number(row.owner_uid)) && !ex.users.has(Number(row.created_by));
    if (name === 'incident_action') return !ex.users.has(Number(row.created_by)) && !ex.names.has(String(row.owner || ''));
    if (name === 'incident_event') return !ex.names.has(String(row.actor || ''));
    if (name === 'site_rule' || name === 'site_security' || name === 'retry_policy') return !ex.users.has(Number(row.updated_by));
    if (name === 'site_rule_apply') return !ex.users.has(Number(row.applied_by));
    if (name === 'cred_probe' || name === 'cred_probe_log') {
      // 凭据键形如 dns|cdn|cert:<账户ID>：只保留未排除账户的探测记录
      const m = /^(dns|cdn|cert):(\d+)$/.exec(String(row.cred_key || ''));
      if (!m) return true;
      const idNum = Number(m[2]);
      if (m[1] === 'dns') return !ex.accounts.has(idNum);
      if (m[1] === 'cdn') return !ex.cdnAccounts.has(idNum);
      return !ex.certAccounts.has(idNum);
    }
    return true;
  };
}

function userFilter(name: string, ctx: UserContext, includeLogs: boolean) {
  return (row: any): boolean => {
    switch (name) {
      case 'user':
        return Number(row.id) === ctx.uid;
      case 'user_vault':
        return Number(row.uid) === ctx.uid;
      case 'api_key':
        return Number(row.uid) === ctx.uid;
      case 'permission':
        return Number(row.uid) === ctx.uid;
      case 'account':
      case 'cdn_account':
      case 'cert_account':
        return Number(row.owner_uid) === ctx.uid;
      case 'domain':
        return ctx.domainIds.has(Number(row.id));
      case 'domain_alias':
        return ctx.domainIds.has(Number(row.did));
      case 'cdn_domain':
        return ctx.cdnDomainIds.has(Number(row.id));
      case 'cdn_cache_rule':
        return ctx.cdnDomainIds.has(Number(row.did));
      case 'cert_order':
        return ctx.certOrderIds.has(Number(row.id));
      case 'cert_domain':
        return ctx.certOrderIds.has(Number(row.oid));
      case 'cert_deploy':
        return ctx.certOrderIds.has(Number(row.oid));
      case 'cert_cname':
        return ctx.domainIds.has(Number(row.did));
      case 'cert_link_log':
        return ctx.cdnDomainIds.has(Number(row.did));
      case 'cf_rule_credential':
        return ctx.accountIds.has(Number(row.aid));
      case 'dmtask':
        return ctx.domainIds.has(Number(row.did));
      case 'dmlog':
        return ctx.taskIds.has(Number(row.taskid));
      case 'dns_check_task':
        return ctx.domainIds.has(Number(row.did)) && Number(row.uid) === ctx.uid;
      case 'audit_log':
        return includeLogs && Number(row.uid) === ctx.uid;
      default:
        return false;
    }
  };
}

async function tableChunk(
  read: SnapshotRead,
  name: string,
  keep: (row: any) => boolean,
  transform?: (row: any) => void,
  extraColumns: string[] = [],
): Promise<ArchiveTableChunk> {
  const cols = await listColumns(table(name), read);
  const excluded = EXCLUDE_COLUMNS[name] || [];
  const columns = cols
    .filter((c) => !isGeneratedColumn(c.Extra))
    .map((c) => String(c.Field))
    .filter((c) => !excluded.includes(c));
  for (const col of extraColumns) if (!columns.includes(col)) columns.push(col);
  const pk = cols.find((c) => String(c.Key || '').toUpperCase() === 'PRI')?.Field as string | undefined;
  const pageSize = 500;

  // 按主键 keyset 分页读取：每页只保留 500 行，避免整表 SELECT * 进入内存。
  // 无主键的历史表退回 LIMIT/OFFSET，仍然保持内存有界。
  async function* rows(): AsyncGenerator<Record<string, any>> {
    let last: any = null;
    let offset = 0;
    for (;;) {
      let page: any[];
      if (pk) {
        page = last === null
          ? await read(`SELECT * FROM ${table(name)} ORDER BY \`${pk}\` ASC LIMIT ?`, [pageSize])
          : await read(`SELECT * FROM ${table(name)} WHERE \`${pk}\` > ? ORDER BY \`${pk}\` ASC LIMIT ?`, [last, pageSize]);
      } else {
        page = await read(`SELECT * FROM ${table(name)} ORDER BY 1 ASC LIMIT ? OFFSET ?`, [pageSize, offset]);
      }
      for (const r of page) {
        if (!keep(r)) continue;
        transform?.(r);
        yield encodeRow(r, columns);
      }
      if (page.length < pageSize) return;
      // SQLite 是同步驱动：分页之间让出事件循环，避免整表导出期间 HTTP 请求持续停顿
      await yieldToEventLoop();
      if (pk) last = page[page.length - 1][pk];
      else offset += pageSize;
    }
  }

  return { name, columns, rows: rows() };
}

// 导出是内存/CPU 密集型任务：同一进程内串行执行，避免手动备份、计划备份与恢复前快照
// 同时读取大表导致峰值内存叠加。后到的任务排队等待，不改变其最终执行结果。
let exportChain: Promise<unknown> = Promise.resolve();


interface SpoolTable {
  name: string;
  columns: string[];
  file: string;
}

interface SpooledExport {
  header: Record<string, any>;
  dir: string;
  tables: SpoolTable[];
}

/**
 * 在一致性快照内把表数据落到临时文件，压缩/加密留到快照结束后执行。
 * 这样 MySQL 的 REPEATABLE READ 事务与 SQLite 读事务只覆盖「读+顺序写盘」，
 * 不会因为 gzip/AES 计算而持续数分钟，避免阻塞 WAL checkpoint 或长期占用连接。
 */
async function spoolTables(tables: () => AsyncGenerator<ArchiveTableChunk>, dir: string): Promise<SpoolTable[]> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  markTempActive(dir);
  const out: SpoolTable[] = [];
  try {
    let index = 0;
    for await (const chunk of tables()) {
      if (!chunk.columns.length) continue;
      const file = path.join(dir, `${String(index++).padStart(4, '0')}.ndjson`);
      markTempActive(file);
      out.push({ name: chunk.name, columns: chunk.columns, file });
      const source = Readable.from(
        (async function* () {
          for await (const row of chunk.rows) yield JSON.stringify(row) + '\n';
        })(),
      );
      await pipeline(source, createWriteStream(file, { mode: 0o600 }));
    }
    return out;
  } catch (e) {
    await cleanupSpool({ header: {}, dir, tables: out });
    throw e;
  }
}

async function* readSpoolRows(file: string): AsyncGenerator<Record<string, any>> {
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  try {
    let skipped = 0;
    for await (const line of rl) {
      if (!line) continue;
      try {
        yield JSON.parse(line);
      } catch {
        skipped++;
      }
    }
    if (skipped) console.warn(`[backup] spool 中有 ${skipped} 行解析失败，已跳过`);
  } finally {
    rl.close();
  }
}

function spooledDraft(spool: SpooledExport): { header: Record<string, any>; tables: () => AsyncGenerator<ArchiveTableChunk> } {
  return {
    header: spool.header,
    tables: async function* () {
      for (const t of spool.tables) {
        yield { name: t.name, columns: t.columns, rows: readSpoolRows(t.file) };
      }
    },
  };
}

async function cleanupSpool(spool: SpooledExport): Promise<void> {
  await Promise.all(
    spool.tables.map(async (t) => {
      await unlink(t.file).catch(() => undefined);
      markTempDone(t.file);
    }),
  );
  await rmdir(spool.dir).catch(() => undefined);
  markTempDone(spool.dir);
}

/**
 * 导出备份。
 * - site：整站全量，跳过用户显式排除的保险库与其私有账户
 * - user：仅本人账户 / 授权域名 / 任务 / 审计
 * 归档强制加密：整站与便捷模式用 bk_，口令模式用保险库口令派生（不落库）。
 */
export function exportBackup(opts: ExportOptions): Promise<ExportResult> {
  const run = async (): Promise<ExportResult> => {
    // 跨实例串行：手动备份、计划备份、恢复前快照共用同一把命名锁
    const { locked, result } = await withDistributedLockResult('dnsmgr:backup:export', () => exportBackupInner(opts));
    if (!locked) throw new Error('已有备份任务正在执行，请稍后再试');
    return result as ExportResult;
  };
  const task = exportChain.then(run, run);
  exportChain = task.catch(() => undefined);
  return task;
}

async function exportBackupInner(opts: ExportOptions): Promise<ExportResult> {
  const scope = opts.scope;
  const ownerUid = Number(opts.ownerUid || 0);
  const includeLogs = opts.includeLogs !== false;
  const forceFull = opts.forceFull === true || opts.kind === 'pre_restore';
  if (scope === 'user' && !ownerUid) throw new Error('个人备份缺少用户标识');

  const jobRows: any = await query(
    `INSERT INTO ${table('backup_job')} (kind, scope, owner_uid, status, include_logs, dest, schedule_id, created_at)
     VALUES (?, ?, ?, 'running', ?, 'local', ?, NOW())`,
    [opts.kind || 'manual', scope, ownerUid, includeLogs ? 1 : 0, Number(opts.scheduleId || 0)],
  );
  const jobId = Number(jobRows?.insertId || 0);
  let spool: SpooledExport | null = null;

  try {
    let key: Buffer;
    let kdf: { algo: string; salt: string | null };
    let vaultStats: Record<string, any> | undefined;
    let userDek: Buffer | null = null;

    if (scope === 'user') {
      const vault = await query<any>(
        `SELECT mode, exclude_from_site_backup, salt, wrapped_dek, kdf_params FROM ${table('user_vault')} WHERE uid = ?`,
        [ownerUid],
      );
      const mode = String(vault[0]?.mode || 'none');
      if (mode === 'passphrase') {
        if (!opts.passphrase) throw new Error('该账户使用口令模式，导出需要输入保险库口令');
        const v = vault[0] || {};
        const params = kdfParamsFromStored(v.kdf_params);
        if (!params) throw new Error('保险库 KDF 参数不受支持，无法导出；请联系管理员检查 kdf_params');
        if (!v.salt || !v.wrapped_dek) throw new Error('保险库密钥缺失，无法导出私有凭证');
        userDek = unwrapDek(
          await deriveKek(String(opts.passphrase), Buffer.from(v.salt), params),
          Buffer.from(v.wrapped_dek),
          ownerUid,
        );
        if (!userDek) throw new Error('保险库口令错误，无法导出私有凭证');
        const salt = randomBytes(16);
        key = await deriveKek(opts.passphrase, salt, KDF_PARAMS);
        kdf = { algo: 'scrypt', salt: salt.toString('base64') };
      } else {
        key = await ensureBackupKey();
        kdf = { algo: 'raw', salt: null };
      }
      const privateCount = await query<any>(
        `SELECT
           (SELECT COUNT(*) FROM ${table('account')} WHERE owner_uid = ? AND visibility = 'private') +
           (SELECT COUNT(*) FROM ${table('cdn_account')} WHERE owner_uid = ? AND visibility = 'private') +
           (SELECT COUNT(*) FROM ${table('cert_account')} WHERE owner_uid = ? AND visibility = 'private') AS c`,
        [ownerUid, ownerUid, ownerUid],
      );
      vaultStats = { privateAccounts: Number(privateCount[0]?.c || 0), mode };
    } else {
      key = (await getBackupKey()) || (await ensureBackupKey());
      kdf = { algo: 'raw', salt: null };
    }

    await ensureDataDirs();
    const fileName = archiveFileName(scope);
    const outPath = path.join(backupsDir(), fileName);

    spool = await readSnapshot(async (read) => {
      const excludedUsers = new Set<number>();
      if (scope === 'site' && !forceFull) {
        const rows = await read(`SELECT uid FROM ${table('user_vault')} WHERE exclude_from_site_backup = 1`);
        for (const r of rows as any[]) excludedUsers.add(Number(r.uid));
      }
      const ctx = scope === 'user' ? await buildUserContext(read, ownerUid) : null;
      const siteExclusions = scope === 'site' ? await buildSiteExclusions(read, excludedUsers) : null;
      if (scope === 'site') {
        const vaultRows = await read(`SELECT mode FROM ${table('user_vault')}`);
        const convenient = (vaultRows as any[]).filter((r) => String(r.mode) === 'none').length;
        const excludeList = [...excludedUsers];
        const notExcluded = excludeList.length ? ` AND owner_uid NOT IN (${excludeList.map(() => '?').join(',')})` : '';
        const privateCount = await read(
          `SELECT
             (SELECT COUNT(*) FROM ${table('account')} WHERE visibility = 'private'${notExcluded}) +
             (SELECT COUNT(*) FROM ${table('cdn_account')} WHERE visibility = 'private'${notExcluded}) +
             (SELECT COUNT(*) FROM ${table('cert_account')} WHERE visibility = 'private'${notExcluded}) AS c`,
          [...excludeList, ...excludeList, ...excludeList],
        );
        vaultStats = {
          privateAccounts: Number((privateCount as any[])[0]?.c || 0),
          convenient,
          excludedUsers: excludedUsers.size,
        };
      }

      const header = {
        formatVersion: 1,
        appVersion: APP_VERSION,
        createdAt: fmtDateTime(),
        scope,
        ownerUid: scope === 'user' ? ownerUid : 0,
        kdf,
        vault: vaultStats,
      };
      const draftTables = async function* () {
          const sysKey = await getSysKey();
          for (const name of TABLES) {
            if (scope === 'user' && !USER_EXPORT_TABLES.has(name)) continue;
            if ((name === 'audit_log' || name === 'log') && !includeLogs) continue;
            const keep =
              scope === 'site'
                ? siteFilter(name, siteExclusions as SiteExclusions)
                : userFilter(name, ctx as UserContext, includeLogs);
            const chunk = await tableChunk(
              read,
              name,
              keep,
              name === 'user_vault'
                ? (row: any) => {
                    const uid = Number(row.uid);
                    // 便捷模式的 DEK 由源站 sys_key 包裹，换站后需要重包，故用归档密钥再包一层
                    if (String(row.mode) === 'none' && row.wrapped_dek_sys) {
                      const dek = unwrapDek(deriveSysKek(sysKey), Buffer.from(row.wrapped_dek_sys), uid);
                      if (dek) row.__dek_bk = wrapDek(key, dek, uid).toString('base64');
                    }
                    // 口令模式个人归档：导出前已用保险库 salt 解出 DEK，换 uid 后重包
                    if (scope === 'user' && String(row.mode) === 'passphrase' && userDek) {
                      row.__dek_bk = wrapDek(key, userDek, uid).toString('base64');
                    }
                  }
                : undefined,
              name === 'user_vault' ? ['__dek_bk'] : [],
            );
            if (!chunk.columns.length) continue;
            yield chunk;
          }
        };
      const dir = path.join(tmpDir(), 'export-' + randomBytes(8).toString('hex'));
      const tables = await spoolTables(draftTables, dir);
      return { header, dir, tables };
    });

    const written = await writeArchive(spooledDraft(spool), key, outPath);
    const result = { ...written, fileName };

    await query(
      `UPDATE ${table('backup_job')}
       SET status = 'success', file_name = ?, file_size = ?, checksum = ?, meta = ?, finished_at = NOW()
       WHERE id = ?`,
      [
        result.fileName,
        result.size,
        result.checksum,
        JSON.stringify({ tables: result.stats.tables, vault: vaultStats || null }),
        jobId,
      ],
    );

    return {
      jobId,
      file: result.fileName,
      size: result.size,
      checksum: result.checksum,
      stats: result.stats,
    };
  } catch (e: any) {
    const msg = String(e?.message || e).slice(0, 500);
    await query(`UPDATE ${table('backup_job')} SET status = 'failed', error = ?, finished_at = NOW() WHERE id = ?`, [
      msg,
      jobId,
    ]).catch(() => undefined);
    throw e;
  } finally {
    if (spool) await cleanupSpool(spool);
  }
}

/** 启动时清理 1 小时前的上传/导出中间文件 */
export async function cleanTmpFiles(): Promise<void> {
  const { readdir, stat, unlink, rm } = await import('node:fs/promises');
  const dir = tmpDir();
  const dirs: Array<{ dir: string; onlyTmp: boolean }> = [
    { dir, onlyTmp: false },
    { dir: backupsDir(), onlyTmp: true },
  ];
  const now = Date.now();
  for (const item of dirs) {
    const files = await readdir(item.dir).catch(() => [] as string[]);
    for (const f of files) {
      if (item.onlyTmp && !f.endsWith('.tmp')) continue;
      const p = path.join(item.dir, f);
      // 跳过正在进行中的导入/导出/恢复写入的临时文件
      if (isTempActive(p)) continue;
      const st = await stat(p).catch(() => null);
      // 6 小时兜底：大库备份可能持续很久，1 小时窗口容易误删仍在使用的文件
      if (!st || now - st.mtimeMs <= 6 * 3600_000) continue;
      if (st.isDirectory()) await rm(p, { recursive: true, force: true }).catch(() => undefined);
      else await unlink(p).catch(() => undefined);
    }
  }
  // 失败/进程崩溃遗留的 backup_job 不会进入 success 保留策略，定期清理记录与残留归档。
  const staleJobs = await query<any>(
    `SELECT id, file_name FROM ${table('backup_job')}
      WHERE status IN ('failed', 'running') AND created_at < DATE_SUB(NOW(), INTERVAL 7 DAY)
      LIMIT 500`,
  );
  for (const job of staleJobs) {
    const name = String(job.file_name || '');
    if (name) {
      try {
        await unlink(resolveArchivePath(name));
      } catch {
        // 文件不存在或文件名非法时忽略
      }
    }
    await query(`DELETE FROM ${table('backup_job')} WHERE id = ? AND status IN ('failed', 'running')`, [job.id]);
  }
}

export type { BackupTable };
