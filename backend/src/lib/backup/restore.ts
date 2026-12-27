import { unlink } from 'node:fs/promises';
import { query, table } from '../../db.js';
import { loadConfig } from '../../config.js';
import { exportBackup } from './export.js';
import { importArchive } from './import.js';
import { keyForArchive } from './key.js';
import { applyBackupRetention } from './retention.js';
import { getRestoreStatus, setMaintenance, setRestoreStatus } from './maintenance.js';
import { readArchiveHeader, resolveArchivePath } from './archive.js';
import { withDistributedLock } from '../scheduler/distLock.js';
import { deleteRemote } from './destinations.js';
import { invalidateAllAuthUsers } from '../auth/userCache.js';

export interface RestoreOptions {
  fileName: string;
  mode: 'replace' | 'merge';
  actor: { uid: number; username: string };
  /** 跨站点恢复时由调用方提供的归档密钥；不传则按当前/历史备份密钥匹配 */
  key?: Buffer;
}

interface RunOptions {
  archivePath: string;
  /** 上传归档由调用方按口令/密钥解析后传入；备份目录内的归档不传，使用整站备份密钥 */
  key?: Buffer;
  fileName: string;
  mode: 'replace' | 'merge';
  actor: { uid: number; username: string };
}

/** 在线恢复：先自动快照，再进入维护模式执行导入；失败保留维护模式以便重试或回滚 */
export async function restoreBackup(opts: RestoreOptions): Promise<any> {
  return runLocked({
    archivePath: resolveArchivePath(opts.fileName),
    fileName: opts.fileName,
    mode: opts.mode,
    actor: opts.actor,
    key: opts.key,
  });
}

/**
 * 上传的归档（临时文件，未进入备份目录）走同一条恢复流水线。
 * 这是 replace 导入的唯一入口：维护模式、pre_restore 快照、token_version 自增、
 * 旧 backup_job 清理都必须与在线恢复保持一致，否则普通管理员可绕过全部恢复保护。
 */
export async function restoreFromArchive(opts: {
  archivePath: string;
  key: Buffer;
  fileName: string;
  mode: 'replace' | 'merge';
  actor: { uid: number; username: string };
}): Promise<any> {
  return runLocked(opts);
}

async function runLocked(opts: RunOptions): Promise<any> {
  let result: any;
  // 分布式锁：与 /api/backup/import 共用同一把锁，避免恢复期间并发导入写同一批表
  const locked = await withDistributedLock('dnsmgr:backup:mutate', async () => {
    result = await runRestore(opts);
  });
  if (!locked) throw new Error('未获取到恢复锁（可能已有任务执行，或数据库不可用）');
  return result;
}

async function removeLocalArchive(fileName: string, label: string): Promise<void> {
  const name = String(fileName || '');
  if (!name) return;
  let archivePath: string;
  try {
    archivePath = resolveArchivePath(name);
  } catch (e: any) {
    console.warn(`[backup] ${label}文件名「${name}」不合法，已跳过清理：${e?.message || e}`);
    return;
  }
  await unlink(archivePath).catch((e: any) => {
    console.warn(`[backup] ${label}本地文件清理失败（${name}）：${e?.message || e}`);
  });
}

async function runRestore(opts: RunOptions): Promise<any> {
  if (getRestoreStatus().running) throw new Error('已有恢复任务正在执行');
  const archivePath = opts.archivePath;
  const header = (await readArchiveHeader(archivePath)).header;
  if (String(header.scope || '') !== 'site') {
    throw new Error('仅支持恢复整站备份');
  }
  setRestoreStatus({ running: true, stage: 'snapshot', message: '正在创建恢复前快照', startedAt: Date.now(), finishedAt: 0, ok: false });

  // 只有真正开始导入后才保留维护模式。快照/密钥校验等前置阶段失败时尚未改动任何数据，
  // 必须解除维护模式，否则一次失败的恢复尝试会让全站写请求一直 503。
  let importStarted = false;
  try {
    // 维护标志必须持久化成功后才继续：失败时其他副本仍可写库，恢复将产生混合数据
    await setMaintenance(true);
    const snapshot = await exportBackup({ scope: 'site', kind: 'pre_restore', includeLogs: true, forceFull: true });
    setRestoreStatus({ stage: 'import', message: `快照 ${snapshot.file} 已生成，正在导入` });

    // 使用归档头匹配当前/历史密钥，避免轮换后旧备份无法在线恢复并卡在维护模式；
    // 跨站点恢复时用调用方提供的密钥，并同样先校验归档头 check
    const key = await keyForArchive(archivePath, undefined, opts.key ? { explicitKeys: [opts.key] } : {});
    if (!key) throw new Error('未设置备份密钥，无法恢复');
    const report = await importArchive(archivePath, {
      key,
      mode: opts.mode,
      actor: opts.actor,
      actorIsAdmin: true,
      trusted: true,
      invalidateSessions: opts.mode === 'replace',
      // importArchive 会先完成解密、解压与 checksum 校验；只有事务真正开始写库时才保留维护模式。
      // 这样密钥错误/归档损坏不会在未改动任何数据的情况下把全站写入锁死。
      onWriteStart: () => {
        importStarted = true;
      },
    });
    if (opts.mode === 'replace') {
      // 整站替换后，旧站点的所有备份都属于上一套数据；仅保留本次恢复前的快照，避免旧数据继续可下载。
      try {
        const keepJobId = Number(snapshot.jobId || 0);
        if (keepJobId > 0) {
          const staleJobs = await query<any>(
            `SELECT id, file_name, dest_id FROM ${table('backup_job')} WHERE id <> ?`,
            [keepJobId],
          );
          await query(`DELETE FROM ${table('backup_job')} WHERE id <> ?`, [keepJobId]);
          for (const job of staleJobs as any[]) {
            if (job.dest_id) await deleteRemote(Number(job.dest_id), String(job.file_name || '')).catch(() => undefined);
            await removeLocalArchive(String(job.file_name || ''), '旧备份');
          }
        } else {
          const oldUserJobs = await query<any>(`SELECT file_name FROM ${table('backup_job')} WHERE scope = 'user'`);
          await query(`DELETE FROM ${table('backup_job')} WHERE scope = 'user'`);
          for (const job of oldUserJobs as any[]) {
            await removeLocalArchive(String(job.file_name || ''), '旧个人备份');
          }
        }
      } catch (e: any) {
        console.warn(`[backup] 恢复后清理旧备份失败，已忽略：${e?.message || e}`);
      }
    }
    // 导入完成后再清理旧快照：本次恢复可能正在读取其中一个旧 pre_restore 文件
    await applyBackupRetention({
      kind: 'pre_restore',
      scope: 'site',
      keepCount: Number(process.env.DNSMGR_PRE_RESTORE_KEEP_COUNT || 5),
      keepDays: Number(process.env.DNSMGR_PRE_RESTORE_KEEP_DAYS || 14),
    }).catch(() => undefined);

    setRestoreStatus({ stage: 'cleanup', message: '正在刷新缓存' });
    // 整站替换在同一事务里自增了所有用户的 token_version；进程内登录态缓存必须同步清空，
    // 否则恢复完成后的短暂窗口里，旧令牌仍会被缓存判定为有效。
    invalidateAllAuthUsers();
    await loadConfig(true);
    setRestoreStatus({
      running: false,
      stage: 'done',
      message: '恢复完成',
      finishedAt: Date.now(),
      ok: true,
      report: { snapshot: snapshot.file, import: report },
    });
    // 数据已恢复，关闭维护标志失败不应把成功结果改判为失败；宁可重启后仍停留在维护模式
    await setMaintenance(false).catch((e: any) => {
      console.warn('[backup] 恢复完成但维护标志持久化关闭失败，请手动检查：' + (e?.message || e));
    });
    return { snapshot: snapshot.file, report };
  } catch (e: any) {
    setRestoreStatus({
      running: false,
      stage: 'failed',
      message: String(e?.message || e),
      finishedAt: Date.now(),
      ok: false,
    });
    // 导入开始后失败仍停留在维护模式：数据可能只写入一部分，需管理员重试或从快照还原。
    if (!importStarted) await setMaintenance(false).catch(() => undefined);
    throw e;
  }
}
