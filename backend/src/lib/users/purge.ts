import { unlink } from 'node:fs/promises';
import { table, withTransaction } from '../../db.js';
import { invalidateUserPermissions } from '../../auth.js';
import { invalidateCdnPermissions } from '../cdn/access.js';
import type { TransactionFn } from '../../db/types.js';
import { resolveArchivePath } from '../backup/archive.js';
import { deleteRemote } from '../backup/destinations.js';

type Q = TransactionFn;

function marks(ids: Array<string | number>): string {
  return ids.map(() => '?').join(',');
}

async function delByIds(q: Q, name: string, column: string, ids: number[]): Promise<void> {
  if (!ids.length) return;
  await q(`DELETE FROM ${table(name)} WHERE ${column} IN (${marks(ids)})`, ids);
}

async function selectIds(q: Q, sql: string, params: any[]): Promise<number[]> {
  const rows = await q(sql, params);
  return (rows as any[]).map((r) => Number(r.id)).filter((n) => Number.isFinite(n) && n > 0);
}

async function delTaskDay(q: Q, kind: string, ids: number[]): Promise<void> {
  if (!ids.length) return;
  await q(`DELETE FROM ${table('task_day')} WHERE kind = ? AND task_id IN (${marks(ids)})`, [kind, ...ids]);
}

export async function removeBackupFiles(files: Array<string | { file_name: string; dest_id?: number }>): Promise<void> {
  for (const item of files) {
    const name = typeof item === 'string' ? item : item.file_name;
    const destId = typeof item === 'string' ? 0 : Number(item.dest_id || 0);
    if (destId > 0) {
      // 先尽力删除远端副本；失败时仍清理本地并记录，避免本地文件残留。
      await deleteRemote(destId, name).catch((e: any) => {
        console.error(`[purge] 删除远端备份 ${name} 失败：`, e?.message || e);
      });
    }
    try {
      await unlink(resolveArchivePath(name));
    } catch {
      // 文件名异常或文件已不存在时忽略
    }
  }
}

/**
 * 删除某用户的私有资产（账户、域名、CDN、证书、任务、私有域名授权、个人备份记录）。
 * 共享账户保持不动；不删除 user / log / audit_log，由调用方决定是否继续删除账号。
 * 返回需要清理的个人备份文件名。
 */
export async function purgePrivateAssets(
  q: Q,
  uid: number,
  opts: { deleteUserTasks?: boolean } = {},
): Promise<Array<{ file_name: string; dest_id: number }>> {
  const accountIds = await selectIds(
    q,
    `SELECT id FROM ${table('account')} WHERE owner_uid = ? AND visibility = 'private'`,
    [uid],
  );
  const cdnAccountIds = await selectIds(
    q,
    `SELECT id FROM ${table('cdn_account')} WHERE owner_uid = ? AND visibility = 'private'`,
    [uid],
  );
  const certAccountIds = await selectIds(
    q,
    `SELECT id FROM ${table('cert_account')} WHERE owner_uid = ? AND visibility = 'private'`,
    [uid],
  );

  const domainRows = accountIds.length
    ? await q(`SELECT id, name FROM ${table('domain')} WHERE aid IN (${marks(accountIds)})`, accountIds)
    : [];
  const domainIds = (domainRows as any[]).map((r) => Number(r.id)).filter((n) => n > 0);
  const domainNames = (domainRows as any[]).map((r) => String(r.name || '').toLowerCase()).filter(Boolean);

  // 只删除本人私有 CDN 账户下的站点；其他账户引用本人 DNS 域名的 CDN 记录不能一并删除。
  const cdnDomainIds = cdnAccountIds.length
    ? await selectIds(q, `SELECT id FROM ${table('cdn_domain')} WHERE aid IN (${marks(cdnAccountIds)})`, cdnAccountIds)
    : [];

  const certOrderIds = certAccountIds.length
    ? await selectIds(q, `SELECT id FROM ${table('cert_order')} WHERE aid IN (${marks(certAccountIds)})`, certAccountIds)
    : [];
  const taskIds = domainIds.length
    ? await selectIds(q, `SELECT id FROM ${table('dmtask')} WHERE did IN (${marks(domainIds)})`, domainIds)
    : [];
  // 用户在共享域名上创建的任务不满足 did IN 私有域名，必须再按 owner_uid 收口，
  // 否则删除账号后这些任务仍会被调度器执行。
  const ownedTaskIds = uid ? await selectIds(q, `SELECT id FROM ${table('dmtask')} WHERE owner_uid = ?`, [uid]) : [];
  for (const id of ownedTaskIds) if (!taskIds.includes(id)) taskIds.push(id);
  const optimizeIds = await selectIds(
    q,
    `SELECT id FROM ${table('optimizeip')} WHERE ${domainIds.length ? `did IN (${marks(domainIds)})` : '1 = 0'}${uid ? ' OR owner_uid = ?' : ''}`,
    uid ? [...domainIds, uid] : domainIds,
  );
  const sctaskIds = await selectIds(
    q,
    `SELECT id FROM ${table('sctask')} WHERE ${domainIds.length ? `did IN (${marks(domainIds)})` : '1 = 0'}${uid ? ' OR owner_uid = ?' : ''}`,
    uid ? [...domainIds, uid] : domainIds,
  );
  const dnsCheckIds = await selectIds(
    q,
    `SELECT id FROM ${table('dns_check_task')} WHERE ${domainIds.length ? `did IN (${marks(domainIds)})` : '1 = 0'}${uid && opts.deleteUserTasks ? ' OR uid = ?' : ''}`,
    uid && opts.deleteUserTasks ? [...domainIds, uid] : domainIds,
  );
  const preheatIds = uid ? await selectIds(q, `SELECT id FROM ${table('cdn_preheat_task')} WHERE owner_uid = ?`, [uid]) : [];
  const certDeployIds = certOrderIds.length
    ? await selectIds(q, `SELECT id FROM ${table('cert_deploy')} WHERE oid IN (${marks(certOrderIds)})`, certOrderIds)
    : [];
  const credKeys = [
    ...accountIds.map((id) => `dns:${id}`),
    ...cdnAccountIds.map((id) => `cdn:${id}`),
    ...certAccountIds.map((id) => `cert:${id}`),
  ];
  const backupFiles = await q<any>(`SELECT file_name, dest_id FROM ${table('backup_job')} WHERE owner_uid = ?`, [uid]);

  await delByIds(q, 'dmlog', 'taskid', taskIds);
  await delTaskDay(q, 'switch', taskIds);
  await delTaskDay(q, 'optimize', optimizeIds);
  await delTaskDay(q, 'check', dnsCheckIds);
  await delTaskDay(q, 'preheat', preheatIds);
  await delTaskDay(q, 'deploy', certDeployIds);
  await delByIds(q, 'dmtask', 'did', domainIds);
  await delByIds(q, 'optimizeip', 'did', domainIds);
  await delByIds(q, 'sctask', 'did', domainIds);
  if (uid) {
    await q(`DELETE FROM ${table('dmtask')} WHERE owner_uid = ?`, [uid]);
    await q(`DELETE FROM ${table('optimizeip')} WHERE owner_uid = ?`, [uid]);
    await q(`DELETE FROM ${table('sctask')} WHERE owner_uid = ?`, [uid]);
    await q(`DELETE FROM ${table('cdn_preheat_task')} WHERE owner_uid = ?`, [uid]);
  }
  await delByIds(q, 'domain_alias', 'did', domainIds);
  await delByIds(q, 'cert_cname', 'did', domainIds);
  await delByIds(q, 'cert_link_log', 'oid', certOrderIds);
  await delByIds(q, 'dns_check_task', 'did', domainIds);
  if (uid && opts.deleteUserTasks) await q(`DELETE FROM ${table('dns_check_task')} WHERE uid = ?`, [uid]);
  await delByIds(q, 'cdn_cache_rule', 'did', cdnDomainIds);
  await delByIds(q, 'cdn_stat_data', 'aid', cdnAccountIds);
  await delByIds(q, 'cf_rule_credential', 'aid', accountIds);
  await delByIds(q, 'cdn_domain', 'id', cdnDomainIds);
  if (domainIds.length) {
    // 其他账户可能引用待删除域名，先解除绑定，避免新域名复用 id 后挂上旧 CDN 记录
    await q(`UPDATE ${table('cdn_domain')} SET did = 0 WHERE did IN (${marks(domainIds)})`, domainIds);
  }
  await delByIds(q, 'cert_domain', 'oid', certOrderIds);
  await delByIds(q, 'cert_deploy', 'oid', certOrderIds);
  await delByIds(q, 'cert_order', 'id', certOrderIds);
  await delByIds(q, 'domain', 'id', domainIds);
  await delByIds(q, 'domain_subcount', 'did', domainIds);
  if (domainNames.length) {
    // 必须限定 uid：项目允许不同账户接入同名域名，仅按域名删除会误删其他租户的授权
    await q(`DELETE FROM ${table('permission')} WHERE uid = ? AND LOWER(domain) IN (${marks(domainNames)})`, [uid, ...domainNames]);
  }
  await delByIds(q, 'account', 'id', accountIds);
  await delByIds(q, 'cdn_permission', 'aid', cdnAccountIds);
  await delByIds(q, 'cdn_account', 'id', cdnAccountIds);
  await delByIds(q, 'cert_account', 'id', certAccountIds);
  await q(`DELETE FROM ${table('backup_job')} WHERE owner_uid = ?`, [uid]);
  // 刷新/预热历史不属于业务资产，但保存了用户站点 URL，删除用户时必须一并清理
  await q(`DELETE FROM ${table('cdn_cache_task')} WHERE owner_uid = ?`, [uid]);
  await q(`DELETE FROM ${table('user_vault')} WHERE uid = ?`, [uid]);
  // 凭据中心的数据以 cred_key 关联账户；私有账户删除后必须一并清理，
  // 否则同 id 的新账户会继承旧的排期、探测结果与吊销记录。
  if (credKeys.length) {
    for (const name of ['cred_meta', 'cred_probe', 'cred_probe_log', 'cred_rotation', 'cred_plan', 'cred_rollback', 'cred_revoke']) {
      await q(`DELETE FROM ${table(name)} WHERE cred_key IN (${marks(credKeys)})`, credKeys);
    }
  }
  // 共享账户上的操作历史保留，但去掉已删除用户的可识别信息。
  await q(`UPDATE ${table('cred_rotation')} SET by_uid = 0, by_name = '' WHERE by_uid = ?`, [uid]);
  await q(`UPDATE ${table('cred_plan')} SET by_uid = 0 WHERE by_uid = ?`, [uid]);
  await q(`UPDATE ${table('cred_rollback')} SET by_uid = 0 WHERE by_uid = ?`, [uid]);
  await q(`UPDATE ${table('cred_revoke')} SET by_uid = 0, by_name = '' WHERE by_uid = ?`, [uid]);
  return (backupFiles as any[])
    .map((r) => ({ file_name: String(r.file_name || ''), dest_id: Number(r.dest_id || 0) }))
    .filter((r) => !!r.file_name);
}

/**
 * 删除用户及其私有资产。
 * 共享账户保持不动；只清理 visibility=private 的账户及其名下的域名、CDN、证书和任务。
 * 删除顺序遵循子表 -> 父表，避免留下引用已删除账户的孤儿数据。
 */
export async function purgeUserData(uid: number): Promise<void> {
  const backupFiles = await withTransaction(async (q) => {
    const files = await purgePrivateAssets(q, uid, { deleteUserTasks: true });
    await q(`DELETE FROM ${table('permission')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('cdn_permission')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('log')} WHERE uid = ?`, [uid]);
    // API Key 是「明文即身份」的长期凭据：不清理的话，uid 被新账号复用时
    // 旧 Key 会直接认证成新用户（若新用户是管理员则等于提权）。
    await q(`DELETE FROM ${table('api_key')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('token_revocation')} WHERE uid = ?`, [uid]);
    // 身份绑定、会话、恢复码、信任设备等都会在 uid 复用时直接变成新账号的凭据，必须一并清掉。
    await q(`DELETE FROM ${table('user_identity')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('user_session')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('trusted_device')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('recovery_code')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('user_pref')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('inbox_state')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('sso_ticket')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('idempotency_key')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('retry_task')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('async_job')} WHERE uid = ?`, [uid]);
    await q(`DELETE FROM ${table('oncall_alert_notify')} WHERE uid = ?`, [uid]);
    await q(`UPDATE ${table('oncall_shift')} SET uid = 0, username = '' WHERE uid = ?`, [uid]);
    await q(`UPDATE ${table('oncall_silence')} SET by_uid = 0, by_name = '' WHERE by_uid = ?`, [uid]);
    await q(`UPDATE ${table('alert_state')} SET by_uid = 0, ack_by = NULL WHERE by_uid = ?`, [uid]);
    await q(`DELETE FROM ${table('approval_decision')} WHERE request_id IN (SELECT id FROM ${table('approval_request')} WHERE requester_uid = ?)`, [uid]);
    await q(`DELETE FROM ${table('approval_request')} WHERE requester_uid = ?`, [uid]);
    await q(`UPDATE ${table('incident')} SET owner_uid = 0, owner_name = '' WHERE owner_uid = ?`, [uid]);
    await q(`UPDATE ${table('incident_action')} SET created_by = 0 WHERE created_by = ?`, [uid]);
    await q(`DELETE FROM ${table('user_invite')} WHERE invited_by = ?`, [uid]);
    await q(`UPDATE ${table('user_invite')} SET accepted_uid = 0 WHERE accepted_uid = ?`, [uid]);
    await q(`DELETE FROM ${table('user')} WHERE id = ?`, [uid]);
    return files;
  });
  invalidateUserPermissions(uid);
  invalidateCdnPermissions(uid);
  await removeBackupFiles(backupFiles);
}
