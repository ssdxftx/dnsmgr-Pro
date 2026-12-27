import { createReadStream } from 'node:fs';
import { stat, unlink, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { decryptConfig, encryptConfig, maskConfig, mergeMaskedConfig, SECRET_MASK } from '../lib/secret.js';
import {
  backupsDir,
  ensureDataDirs,
  readArchiveHeader,
  resolveArchivePath,
} from '../lib/backup/archive.js';
import { exportBackup } from '../lib/backup/export.js';
import { importArchive } from '../lib/backup/import.js';
import { applyBackupRetention, applyScheduleRetention } from '../lib/backup/retention.js';
import {
  backupKeyManagedByEnv,
  getBackupKey,
  getBackupKeyHistory,
  hasBackupKey,
  keyForArchive,
  parseBackupKeys,
  rotateBackupKey,
} from '../lib/backup/key.js';
import { getRestoreStatus, isMaintenance, setMaintenance } from '../lib/backup/maintenance.js';
import { restoreBackup, restoreFromArchive } from '../lib/backup/restore.js';
import { withDistributedLockResult } from '../lib/scheduler/distLock.js';
import {
  deleteRemote,
  deleteRemoteStrict,
  downloadRemote,
  getDestination,
  listRemote,
  testDestination,
  uploadToDestination,
} from '../lib/backup/destinations.js';
import { saveUpload, releaseTemp } from '../lib/backup/upload.js';
import { contentDisposition, clampLimit, intInRange } from '../lib/util.js';
import { hitRateLimitDistributed } from '../lib/rateLimit.js';
import { requireLoginPassword } from '../lib/reauth.js';
import { publicError } from '../lib/util.js';
import { emitEvent } from '../lib/events.js';

function isAdmin(user: any): boolean {
  return checkLevel(user, 2);
}

/** 旧库缺少后加列时，显式列查询会报未知列；此时回退 SELECT *，避免整个备份页不可用。 */
function isUnknownColumn(e: any): boolean {
  return /unknown column|ER_BAD_FIELD_ERROR|no such column|has no column named/i.test(String(e?.message || e));
}

/** 显式提交的凭据：掩码/空值代表“沿用旧值”，不能用于新主机认证。 */
function explicitSecret(config: any, key: string): string {
  const value = config && typeof config === 'object' ? config[key] : undefined;
  if (value === undefined || value === null) return '';
  const text = String(value);
  return text && text !== SECRET_MASK ? text : '';
}

/** 目的地身份：WebDAV 按协议+主机+端口，S3 按 endpoint。主机变化时禁止复用旧凭据。 */
function destinationEndpoint(type: string, config: any): string {
  if (!config || typeof config !== 'object') return '';
  if (type === 'webdav') {
    try {
      const u = new URL(String(config.url || ''));
      return `${u.protocol}//${u.host}`.toLowerCase();
    } catch {
      return String(config.url || '').trim().toLowerCase();
    }
  }
  return String(config.endpoint || '').trim().replace(/\/+$/, '').toLowerCase();
}

function hasCredentialChange(before: any, after: any, type: string): boolean {
  if (type === 'webdav') return destinationEndpoint(type, before) !== destinationEndpoint(type, after);
  return destinationEndpoint(type, before) !== destinationEndpoint(type, after);
}

function archiveMeta(name: string) {
  const scope = name.startsWith('user-') ? 'user' : 'site';
  const m = /^(?:site|user)-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/.exec(name);
  return {
    scope,
    createdAt: m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : '',
    restorable: scope === 'site',
  };
}

function scheduleTime(row: any) {
  return {
    hour: intInRange(row?.hour, 0, 23, 3),
    minute: intInRange(row?.minute, 0, 59, 0),
    weekday: intInRange(row?.weekday, 1, 7, 1),
  };
}

function computeNextRun(row: any, from = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  const { hour, minute, weekday } = scheduleTime(row);
  const next = new Date(from);
  next.setSeconds(0, 0);
  next.setHours(hour, minute);
  if (String(row.freq) === 'weekly') {
    const target = weekday;
    const cur = next.getDay() === 0 ? 7 : next.getDay();
    let delta = target - cur;
    if (delta < 0 || (delta === 0 && next <= from)) delta += 7;
    next.setDate(next.getDate() + delta);
    return fmt(next);
  }
  if (next <= from) next.setDate(next.getDate() + 1);
  return fmt(next);
}

export default async function backupRoutes(app: FastifyInstance) {
  const auth = { preHandler: (app as any).authenticate };
  app.addHook('onSend', async (_req: any, reply: any, payload: any) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // ===== 页面聚合：概览 + 归档校验（只读，不改任何数据） =====
  app.get('/api/backup/overview', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    let jobs: any[];
    try {
      jobs = await query<any>(
        `SELECT id, kind, scope, status, file_name, file_size, dest, dest_id, include_logs, schedule_id, error, created_at, finished_at
           FROM ${table('backup_job')} WHERE scope = 'site' ORDER BY created_at DESC, id DESC LIMIT 50`,
      );
    } catch (e: any) {
      // 旧库缺后加列时退回 SELECT *，避免整页不可用
      if (!isUnknownColumn(e)) throw e;
      jobs = await query<any>(`SELECT * FROM ${table('backup_job')} WHERE scope = 'site' ORDER BY created_at DESC, id DESC LIMIT 50`);
    }
    const statusRows = await query<any>(
      `SELECT status, COUNT(*) AS c FROM ${table('backup_job')} WHERE scope = 'site' GROUP BY status`,
    );
    const summary: Record<string, number> = {};
    let total = 0;
    for (const r of statusRows) {
      const count = Number(r.c || 0);
      total += count;
      summary[String(r.status || '')] = count;
    }
    // 最近一次成功跨分页取：列表只有 50 条，不能拿当前页第一条成功当「最近成功」
    const lastSuccess: any = await queryOne(
      `SELECT id, file_name, file_size, created_at, finished_at FROM ${table('backup_job')}
        WHERE scope = 'site' AND status = 'success' ORDER BY created_at DESC, id DESC LIMIT 1`,
    );
    const earliest: any = await queryOne(
      `SELECT MIN(created_at) AS at FROM ${table('backup_job')} WHERE scope = 'site' AND status = 'success'`,
    );
    let destRows: any[];
    try {
      destRows = await query<any>(
        `SELECT id, name, type, config, enabled, last_test_at, last_test_ok, last_test_msg, addtime
           FROM ${table('backup_destination')} ORDER BY id DESC`,
      );
    } catch (e: any) {
      if (!isUnknownColumn(e)) throw e;
      destRows = await query<any>(`SELECT * FROM ${table('backup_destination')} ORDER BY id DESC`);
    }
    const dests = destRows.map((r) => ({ ...r, config: maskConfig(decryptConfig(r.config) || {}) }));
    const schedules = await query<any>(`SELECT * FROM ${table('backup_schedule')} ORDER BY id DESC`);
    return {
      code: 0,
      data: {
        jobs,
        total,
        summary,
        last_success_at: lastSuccess?.created_at || '',
        last_success: lastSuccess || null,
        earliest_success_at: earliest?.at || '',
        dests,
        schedules,
        // 只返回后端真有的信息：是否配置、是否由环境变量托管；不编指纹与轮换时间
        key: {
          configured: await hasBackupKey(),
          managedByEnv: !!String(process.env.DNSMGR_BACKUP_KEY || '').trim(),
        },
        restore: { ...getRestoreStatus(), maintenance: isMaintenance() },
      },
    };
  });

  // 恢复前校验：解密钥 → 读归档 → 逐表 dryRun，只返回清单与警告，不写库
  app.post('/api/backup/restore/verify', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const b = req.body || {};
    const jobId = Number(b.jobId || 0);
    let job: any = null;
    if (jobId > 0) {
      job = await queryOne(`SELECT * FROM ${table('backup_job')} WHERE id = ?`, [jobId]);
    } else if (b.fileName) {
      job = await queryOne(`SELECT * FROM ${table('backup_job')} WHERE file_name = ? LIMIT 1`, [String(b.fileName)]);
    }
    if (!job?.file_name) return { code: -1, msg: '请选择要校验的备份' };
    if (String(job.scope) !== 'site') return { code: -1, msg: '仅支持校验整站备份' };
    let file: string;
    try {
      file = resolveArchivePath(String(job.file_name));
      await stat(file);
    } catch {
      return { code: -1, msg: '备份文件不存在或已被清理' };
    }
    try {
      const { header, fileSize } = await readArchiveHeader(file);
      if (String(header.scope || '') !== 'site') return { code: -1, msg: '仅支持校验整站备份' };
      const rawKey = String(b.backup_key || '').trim();
      const explicitKeys = rawKey ? parseBackupKeys(rawKey) : [];
      if (rawKey && !explicitKeys.length) {
        return { code: -1, msg: '备份密钥格式不正确（需为 32 字节 Base64URL）' };
      }
      const key = await keyForArchive(file, undefined, explicitKeys.length ? { explicitKeys } : {});
      const report = await importArchive(file, {
        key,
        mode: 'merge',
        dryRun: true,
        actor: { uid: Number(req.user.uid), username: String(req.user.username || '') },
        actorIsAdmin: true,
        trusted: true,
      });
      let totalRows = 0;
      for (const t of Object.values(report.tables)) totalRows += Number(t.inserted || 0);
      return {
        code: 0,
        data: {
          jobId: Number(job.id || 0),
          fileName: String(job.file_name),
          size: Number(job.file_size || fileSize || 0),
          createdAt: String(job.created_at || ''),
          archiveCreatedAt: String(header.createdAt || ''),
          appVersion: String(header.appVersion || ''),
          scope: report.scope,
          tables: report.tables,
          warnings: report.warnings,
          totalRows,
          tableCount: Object.keys(report.tables).length,
        },
      };
    } catch (e: any) {
      return { code: -1, msg: publicError(e, '校验失败') };
    }
  });

  // ===== 导出 / 历史 =====
  app.post('/api/backup/export', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const scope = b.scope === 'user' ? 'user' : 'site';
    if (scope === 'site' && !isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    // 个人备份包含全部私有凭据，整站备份可被上传到攻击者目的地；
    // 两者都必须二次确认，避免仅凭被盗会话导出或外传备份。
    {
      const pwErr = await requireLoginPassword(Number(req.user.uid), b.password, req, 'backup.export');
      if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    }
    // 恢复/维护期间表数据正在被替换，此时导出会得到不一致快照
    if (isMaintenance()) return reply.code(409).send({ code: -1, msg: '系统维护中，暂不能导出备份' });
    // 跨实例限流：否则 N 个副本会把 5 次/10 分钟放大成 5N 次，
// 导出口令校验也会被用来低成本试探保险库口令。
    if (!(await hitRateLimitDistributed(`backup:export:${req.user.uid}`, 5, 10 * 60_000))) {
      return reply.code(429).send({ code: -1, msg: '备份导出过于频繁，请稍后再试' });
    }
    try {
      const r = await exportBackup({
        scope,
        ownerUid: scope === 'user' ? Number(req.user.uid) : 0,
        includeLogs: b.include_logs !== false,
        passphrase: b.passphrase ? String(b.passphrase) : undefined,
        kind: 'manual',
      });
      // 普通用户只能落本地，避免把个人备份写入管理员配置的远端存储
      const destId = isAdmin(req.user) ? Number(b.dest_id || 0) : 0;
      if (destId > 0) {
        await uploadToDestination(destId, resolveArchivePath(r.file), r.file);
        const dest = await getDestination(destId);
        await query(`UPDATE ${table('backup_job')} SET dest = ?, dest_id = ? WHERE id = ?`, [
          dest?.type || 'local',
          destId,
          r.jobId,
        ]);
      }
      await applyBackupRetention({
        kind: 'manual',
        scope,
        ownerUid: scope === 'user' ? Number(req.user.uid) : 0,
        keepCount: Number(process.env.DNSMGR_BACKUP_KEEP_COUNT || 10),
        keepDays: Number(process.env.DNSMGR_BACKUP_KEEP_DAYS || 30),
      }).catch(() => undefined);
      audit(req, { module: 'backup', action: 'backup.export', targetType: 'backup', targetId: r.jobId, summary: `导出${scope === 'site' ? '整站' : '个人'}备份` });
      void emitEvent('backup.completed', { job_id: r.jobId, scope, file: r.file });
      return { code: 0, msg: '备份完成', data: r };
    } catch (e: any) {
      console.error('[backup] 导出失败:', e?.message || e);
      return reply.send({ code: -1, msg: publicError(e) });
    }
  });

  app.get('/api/backup/jobs', auth, async (req: any) => {
    const admin = isAdmin(req.user);
    // 管理员默认看到整站任务；个人页传 mine=1，只返回自己的备份，
    // 避免「我的备份」列出并可删除其他用户的个人备份。
    const mine = String(req.query?.mine || '') === '1';
    const size = clampLimit(req.query?.size, 200, 200);
    const offset = (clampLimit(req.query?.page, 1, 10000) - 1) * size;
    const pageOffset = Math.min(offset, 1_000_000);
    const mineOnly = !(admin && !mine);
    const whereSql = mineOnly ? ' WHERE owner_uid = ?' : '';
    const whereParams = mineOnly ? [req.user.uid] : [];
    // 列表不返回 checksum 与 meta（表统计 JSON）：详情/下载接口才需要。
    let rows: any[];
    try {
      rows = await query(
        `SELECT id, kind, scope, owner_uid, status, file_name, file_size, dest, dest_id,
                include_logs, schedule_id, error, created_at, finished_at
         FROM ${table('backup_job')}${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
        [...whereParams, size, pageOffset],
      );
    } catch (e: any) {
      if (!isUnknownColumn(e)) throw e;
      console.warn(`[backup] 备份任务列表列不兼容，回退 SELECT *：${e?.message || e}`);
      rows = await query(
        `SELECT * FROM ${table('backup_job')}${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
        [...whereParams, size, pageOffset],
      );
    }
    const statusRows: any[] = await query(
      `SELECT status, COUNT(*) AS c FROM ${table('backup_job')}${whereSql} GROUP BY status`,
      whereParams,
    );
    const summary: Record<string, number> = {};
    let total = 0;
    for (const r of statusRows) {
      const count = Number(r.c || 0);
      total += count;
      summary[String(r.status || '')] = count;
    }
    // 最近一次成功备份跨分页查询，避免前端只在当前 20 条里找状态导致显示「从未备份」。
    const lastSuccess: any = await queryOne(
      `SELECT created_at FROM ${table('backup_job')}${mineOnly ? ' WHERE owner_uid = ? AND status = ?' : ' WHERE status = ?'} ORDER BY id DESC LIMIT 1`,
      mineOnly ? [req.user.uid, 'success'] : ['success'],
    );
    return { code: 0, data: rows, total, size, summary, last_success_at: lastSuccess?.created_at || '' };
  });

  app.get('/api/backup/jobs/:id/download', auth, async (req: any, reply: any) => {
    const job: any = await queryOne(`SELECT * FROM ${table('backup_job')} WHERE id = ?`, [Number(req.params.id)]);
    if (!job || (!isAdmin(req.user) && Number(job.owner_uid) !== Number(req.user.uid))) {
      return reply.code(404).send({ code: -1, msg: '备份不存在' });
    }
    // 个人归档的口令就是保险库口令，归档头校验值可用于离线验证。
    // 下载接口必须与导出口径一致做二次确认，否则被盗会话可绕过保险库失败锁定。
    if (String(job.scope) === 'user') {
      if (!(await hitRateLimitDistributed(`backup:download:${req.user.uid}`, 10, 10 * 60_000))) {
        return reply.code(429).send({ code: -1, msg: '备份下载过于频繁，请稍后再试' });
      }
      const pwErr = await requireLoginPassword(Number(req.user.uid), undefined, req, 'backup.download');
      if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    }
    let file: string;
    try {
      file = resolveArchivePath(String(job.file_name || ''));
      await stat(file);
    } catch {
      return reply.code(404).send({ code: -1, msg: '备份文件不存在' });
    }
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Content-Disposition', contentDisposition(path.basename(file)));
    return reply.send(createReadStream(file));
  });

  app.delete('/api/backup/jobs/:id', auth, async (req: any, reply: any) => {
    const job: any = await queryOne(`SELECT * FROM ${table('backup_job')} WHERE id = ?`, [Number(req.params.id)]);
    if (!job || (!isAdmin(req.user) && Number(job.owner_uid) !== Number(req.user.uid))) {
      return reply.code(404).send({ code: -1, msg: '备份不存在' });
    }
    // 删除备份会同时移除本地与远端恢复介质，属于敏感操作：必须重输登录密码。
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.delete');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    if (job.file_name) {
      if (job.dest_id) await deleteRemote(Number(job.dest_id), String(job.file_name));
      await unlink(resolveArchivePath(String(job.file_name))).catch(() => undefined);
    }
    await query(`DELETE FROM ${table('backup_job')} WHERE id = ?`, [job.id]);
    return { code: 0, msg: '已删除' };
  });

  // ===== 导入 =====
  // 导入会把解压后的 JSON 读入内存；全局串行，避免多个用户同时导入造成内存峰值叠加
  let importRunning = false;
  app.post('/api/backup/import', auth, async (req: any, reply: any) => {
    if (importRunning) return reply.code(409).send({ code: -1, msg: '已有导入任务正在执行，请稍后再试' });
    // /api/backup 整体绕过维护模式 503，但导入会写业务表，恢复期间必须拒绝
    if (isMaintenance()) return reply.code(503).send({ code: -1, msg: '系统维护中，暂不可导入备份' });
    // 限流必须在落盘前执行，否则攻击者可反复上传 200MB 文件占满数据卷
    if (!(await hitRateLimitDistributed(`backup:import:${req.user.uid}`, 3, 10 * 60_000))) {
      return reply.code(429).send({ code: -1, msg: '备份导入过于频繁，请稍后再试' });
    }
    importRunning = true;
    let tmp = '';
    try {
      const up = await saveUpload(req);
      tmp = up.file;
      const fields: any = {};
      for (const [k, v] of Object.entries(up.fields)) fields[k] = (v as any)?.value;
      const admin = isAdmin(req.user);
      const superAdmin = Number(req.user.is_super || 0) === 1;
      const mode = fields.mode === 'replace' ? 'replace' : 'merge';
      if (mode === 'replace' && !admin) return reply.code(403).send({ code: -1, msg: '无权限' });
      // 整站替换会删除除 config 外的全部业务表，并可能写入归档中的 is_super 账号。
      // 必须同时满足：超级管理员 + 二次确认 + 重输登录密码，且走与在线恢复相同的
      // 维护模式/快照/会话失效/旧备份清理流程，否则 level 2 管理员可借此完成站点接管。
      if (mode === 'replace') {
        if (!superAdmin) {
          return reply.code(403).send({ code: -1, msg: '整站替换仅允许超级管理员执行' });
        }
        if (String(fields.confirm || '') !== 'REPLACE') {
          return reply.code(400).send({ code: -1, msg: '请输入 REPLACE 确认整站替换' });
        }
      }
      const header = (await readArchiveHeader(tmp)).header;
      const archiveScope = String(header.scope || '').trim();
      // scope 必须显式且只允许 site/user；缺失或任意字符串都不能退化成整站导入。
      if (archiveScope !== 'site' && archiveScope !== 'user') {
        return reply.code(400).send({ code: -1, msg: '备份归档范围不合法' });
      }
      // 口令派生密钥只能用于个人备份：整站归档必须用站点 backup_key，
      // 否则任何管理员都能自造整站归档写入 api_key/user 表完成提权。
      if (archiveScope === 'site' && header.kdf?.algo === 'scrypt') {
        return reply.code(400).send({ code: -1, msg: '整站归档不支持口令加密，请使用站点备份密钥导出的归档' });
      }
      const rawArchiveKey = String(fields.backup_key || '').trim();
      const explicitKeys = rawArchiveKey ? parseBackupKeys(rawArchiveKey) : [];
      if (rawArchiveKey && !explicitKeys.length) {
        return reply.code(400).send({ code: -1, msg: '备份密钥格式不正确（需为 32 字节 Base64URL）' });
      }
      const key = await keyForArchive(
        tmp,
        fields.passphrase ? String(fields.passphrase) : undefined,
        explicitKeys.length ? { explicitKeys } : {},
      );
      if (mode === 'replace' && archiveScope !== 'site') {
        return reply.code(400).send({ code: -1, msg: 'replace 模式仅支持整站备份' });
      }
      if (archiveScope === 'site' && !admin) {
        return reply.code(403).send({ code: -1, msg: '无权限导入整站备份' });
      }
      // 整站 merge 会复用既有用户并写入其 api_key/user_vault，等价于站点接管。
      // level 2 管理员即使持有备份密钥也不能执行，避免通过归档注入超管 Key。
      if (archiveScope === 'site' && mode === 'merge' && !superAdmin) {
        return reply.code(403).send({ code: -1, msg: '整站合并导入仅允许超级管理员执行' });
      }
      if (
        archiveScope === 'user' &&
        Number(header.ownerUid || 0) !== Number(req.user.uid)
      ) {
        // 个人归档必须由所有者本人导入。管理员也不例外：允许按归档里自声明的
        // ownerUid 映射到任意既有账号（含超管）会让 merge 导入变成提权通道。
        return reply.code(403).send({ code: -1, msg: '个人备份只能由账号本人导入' });
      }
      if (getRestoreStatus().running) {
        return reply.code(409).send({ code: -1, msg: '恢复任务正在执行，请稍后再试' });
      }
      const dryRun = fields.dry_run === true || fields.dry_run === 'true';
      // 任何会真正写库的导入都必须二次确认（会话被盗时，攻击者不知道登录密码）：
      // merge 会写 user_vault/api_key，replace 会重建整站数据。预检不写库，无需确认。
      if (!dryRun) {
        const pwErr = await requireLoginPassword(Number(req.user.uid), fields.password, req, 'backup.import');
        if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
      }
      const importOpts = {
        key,
        mode,
        dryRun,
        actor: { uid: Number(req.user.uid), username: String(req.user.username || '') },
        actorIsAdmin: admin,
        trusted: admin,
        passphrase: fields.passphrase ? String(fields.passphrase) : undefined,
        // overwrite_config 只对管理员开放；multipart 字段是字符串，必须显式兼容 'true'
        overwriteConfig:
          admin && (fields.overwrite_config === true || fields.overwrite_config === 'true'),
      };
      let report: any;
      if (mode === 'replace' && !dryRun) {
        // 与 /api/backup/restore 完全一致的恢复级保护：分布式锁 + 维护模式 + pre_restore 快照 +
        // token_version 自增 + 清理旧 backup_job，杜绝「导入即接管」与误清库。
        const restored = await restoreFromArchive({
          archivePath: tmp,
          key,
          fileName: path.basename(tmp),
          mode: 'replace',
          actor: importOpts.actor,
        });
        report = restored.report;
      } else {
        // 合并导入同样需要跨副本互斥，避免两个实例同时写同一批表
        const outcome = await withDistributedLockResult('dnsmgr:backup:mutate', () =>
          importArchive(tmp, importOpts as any),
        );
        if (!outcome.locked) return reply.code(409).send({ code: -1, msg: '其他实例正在执行导入，请稍后再试' });
        report = outcome.result;
      }
      const autoExit = !report.dryRun && admin && mode !== 'replace';
      if (autoExit) await setMaintenance(false);
      audit(req, {
        module: 'backup',
        action: 'backup.import',
        summary: `导入备份（${mode}）${autoExit ? '，并退出维护模式' : ''}`,
        detail: { mode, scope: header.scope, maintenanceExit: autoExit },
      });
      return { code: 0, msg: report.dryRun ? '预检完成' : '导入完成', data: report };
    } catch (e: any) {
      return reply.send({ code: -1, msg: publicError(e) });
    } finally {
      importRunning = false;
      if (tmp) {
        releaseTemp(tmp);
        await unlink(tmp).catch(() => undefined);
      }
    }
  });

  // ===== 在线恢复 =====
  app.post('/api/backup/restore', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const b = req.body || {};
    if (String(b.confirm || '') !== 'RESTORE') return { code: -1, msg: '请输入 RESTORE 确认恢复' };
    const restoreMode = b.mode === 'merge' ? 'merge' : 'replace';
    // 整站替换/合并都会覆盖用户、API Key 与保险库，必须超级管理员执行：
    // 否则 level 2 管理员可借 merge 给超管注入已知 API Key 或预置保险库完成接管。
    if (Number(req.user.is_super || 0) !== 1) {
      return reply.code(403).send({ code: -1, msg: '整站恢复仅允许超级管理员执行' });
    }
    // merge 同样会覆盖用户/API Key/保险库，必须二次确认（会话被盗时攻击者没有密码）
    const pwErr = await requireLoginPassword(Number(req.user.uid), b.password, req, 'backup.restore');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    if (!(await hitRateLimitDistributed(`backup:restore:${req.user.uid}`, 3, 5 * 60_000))) {
      return reply.code(429).send({ code: -1, msg: '恢复操作过于频繁，请稍后再试' });
    }

    const destId = Number(b.destId || 0);
    const remoteName = path.basename(String(b.fileName || ''));
    let job: any;
    let localFromRemote = '';
    if (!b.jobId && destId > 0) {
      // 云端在线恢复：先拉取到本地，再走统一的恢复流程
      if (!remoteName || remoteName !== String(b.fileName) || !remoteName.endsWith('.dnsmgrbk')) {
        return { code: -1, msg: '文件名不合法' };
      }
      if (remoteName.startsWith('user-')) return { code: -1, msg: '仅支持恢复整站备份' };
      const dest = await getDestination(destId);
      if (!dest) return { code: -1, msg: '备份目的地不存在' };
      await ensureDataDirs();
      localFromRemote = resolveArchivePath(remoteName);
      // 先下载到同目录临时文件并校验，确认是合法整站归档后再原子替换本地同名文件；
      // 远端文件损坏/被替换时不能破坏本地原本可用的备份。
      const tmpRemote = path.join(backupsDir(), `.pull-${randomUUID()}.dnsmgrbk.tmp`);
      try {
        await downloadRemote(destId, remoteName, tmpRemote);
      } catch (e: any) {
        await unlink(tmpRemote).catch(() => undefined);
        return { code: -1, msg: `云端备份下载失败：${publicError(e, '下载失败')}` };
      }
      let header: any;
      try {
        header = (await readArchiveHeader(tmpRemote)).header;
      } catch (e: any) {
        await unlink(tmpRemote).catch(() => undefined);
        return { code: -1, msg: `备份文件无法识别：${publicError(e, '文件无法识别')}` };
      }
      if (String(header.scope) !== 'site') {
        await unlink(tmpRemote).catch(() => undefined);
        return { code: -1, msg: '仅支持恢复整站备份' };
      }
      try {
        await rename(tmpRemote, localFromRemote);
      } catch (e: any) {
        await unlink(tmpRemote).catch(() => undefined);
        return { code: -1, msg: `备份文件落盘失败：${publicError(e, '落盘失败')}` };
      }
      const st = await stat(localFromRemote);
      const existed: any = await queryOne(`SELECT * FROM ${table('backup_job')} WHERE file_name = ? LIMIT 1`, [remoteName]);
      if (existed) {
        await query(
          `UPDATE ${table('backup_job')} SET scope = 'site', status = 'success', file_size = ?, dest = ?, dest_id = ?, error = NULL, finished_at = NOW() WHERE id = ?`,
          [st.size, dest.type, destId, existed.id],
        );
        job = { ...existed, scope: 'site' };
      } else {
        const r: any = await query(
          `INSERT INTO ${table('backup_job')} (kind, scope, status, file_name, file_size, dest, dest_id, include_logs, created_at, finished_at)
           VALUES ('manual', 'site', 'success', ?, ?, ?, ?, 1, NOW(), NOW())`,
          [remoteName, st.size, dest.type, destId],
        );
        job = { id: r.insertId, file_name: remoteName, scope: 'site' };
      }
    } else {
      job = b.jobId
        ? await queryOne(`SELECT * FROM ${table('backup_job')} WHERE id = ?`, [Number(b.jobId)])
        : await queryOne(`SELECT * FROM ${table('backup_job')} WHERE file_name = ? LIMIT 1`, [String(b.fileName || '')]);
    }
    if (!job?.file_name) return { code: -1, msg: '请选择要恢复的备份' };
    if (String(job.scope) !== 'site') return { code: -1, msg: '仅支持恢复整站备份' };

    const rawRtKey = String(b.backup_key || '').trim();
    const rtKeys = rawRtKey ? parseBackupKeys(rawRtKey) : [];
    if (rawRtKey && !rtKeys.length) return { code: -1, msg: '备份密钥格式不正确（需为 32 字节 Base64URL）' };
    try {
      const r = await restoreBackup({
        fileName: String(job.file_name),
        mode: restoreMode,
        actor: { uid: Number(req.user.uid), username: String(req.user.username || '') },
        key: rtKeys[0],
      });
      audit(req, { module: 'backup', action: 'backup.restore', summary: `在线恢复：${job.file_name}` });
      return { code: 0, msg: '恢复完成', data: r };
    } catch (e: any) {
      return reply.send({ code: -1, msg: publicError(e) });
    }
  });

  app.get('/api/backup/restore/status', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    return { code: 0, data: { ...getRestoreStatus(), maintenance: isMaintenance() } };
  });

  // 恢复失败后的逃生口：维护标志已持久化，重启不再自动解除
  app.post('/api/backup/maintenance/exit', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    if (String(req.body?.confirm || '') !== 'EXIT') {
      return reply.code(400).send({ code: -1, msg: '请输入 EXIT 确认' });
    }
    if (getRestoreStatus().running) {
      return reply.code(409).send({ code: -1, msg: '恢复任务正在执行，无法退出维护模式' });
    }
    // 恢复运行态是进程内变量；多副本下必须用与恢复相同的数据库锁判断是否真的没有恢复在跑。
    const outcome = await withDistributedLockResult('dnsmgr:backup:mutate', async () => {
      if (getRestoreStatus().running) return false;
      await setMaintenance(false);
      return true;
    });
    if (!outcome.locked || outcome.result === false) {
      return reply.code(409).send({ code: -1, msg: '恢复任务正在执行，无法退出维护模式' });
    }
    audit(req, { module: 'backup', action: 'backup.maintenance.exit', summary: '管理员手动退出维护模式' });
    return { code: 0, msg: '已退出维护模式' };
  });

  // ===== 备份密钥 =====
  app.get('/api/backup/key/status', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    return { code: 0, data: { configured: await hasBackupKey() } };
  });

  // 查看当前 / 历史备份密钥：跨站点恢复时需要在目标站点填写导出站点的密钥。
  // 密钥等同于整站数据的解密口令，仅超级管理员并再次输入登录密码后可读，且写审计。
  app.post('/api/backup/key/reveal', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    if (Number(req.user.is_super || 0) !== 1) {
      return reply.code(403).send({ code: -1, msg: '查看备份密钥仅允许超级管理员执行' });
    }
    const uid = Number(req.user.uid);
    const pwErr = await requireLoginPassword(uid, req.body?.password, req, 'backup.key.reveal');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    if (!(await hitRateLimitDistributed(`backup:key-reveal:${uid}`, 5, 10 * 60_000))) {
      return reply.code(429).send({ code: -1, msg: '查看密钥过于频繁，请稍后再试' });
    }
    if (backupKeyManagedByEnv()) {
      return { code: -1, msg: '备份密钥由环境变量 DNSMGR_BACKUP_KEY 托管，请从部署配置中获取' };
    }
    const cur = await getBackupKey();
    if (!cur) return { code: -1, msg: '还没有备份密钥，请先生成备份密钥或导出一次备份' };
    const all = await getBackupKeyHistory();
    const history = all.filter((k) => !k.equals(cur)).map((k) => k.toString('base64url'));
    audit(req, { module: 'backup', action: 'backup.key.reveal', summary: '查看备份密钥' });
    return { code: 0, msg: '已读取', data: { key: cur.toString('base64url'), history } };
  });

  app.post('/api/backup/key', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const passwordErr = await requireLoginPassword(Number(req.user.uid), req.body?.password, req, 'backup.key.rotate');
    if (passwordErr) return reply.code(400).send({ code: -1, msg: passwordErr });
    const existed = await hasBackupKey();
    // 轮换影响整站所有历史备份的可恢复性，仅超级管理员可执行；首次生成仍允许任意管理员
    if (existed && Number(req.user.is_super || 0) !== 1) {
      return reply.code(403).send({ code: -1, msg: '轮换备份密钥仅允许超级管理员执行' });
    }
    await rotateBackupKey();
    audit(req, { module: 'backup', action: 'backup.key.rotate', summary: existed ? '轮换备份密钥' : '生成备份密钥' });
    return { code: 0, msg: existed ? '备份密钥已轮换，旧密钥保留用于解密历史备份' : '备份密钥已生成' };
  });

  // ===== 目的地 =====
  app.get('/api/backup/destinations', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    let rows: any[];
    try {
      rows = await query<any>(
        `SELECT id, name, type, config, enabled, last_test_at, last_test_ok, last_test_msg, addtime
         FROM ${table('backup_destination')} ORDER BY id DESC`,
      );
    } catch (e: any) {
      if (!isUnknownColumn(e)) throw e;
      console.warn(`[backup] 备份目的地列表列不兼容，回退 SELECT *：${e?.message || e}`);
      rows = await query<any>(`SELECT * FROM ${table('backup_destination')} ORDER BY id DESC`);
    }
    return {
      code: 0,
      data: rows.map((r) => ({ ...r, config: maskConfig(decryptConfig(r.config) || {}) })),
    };
  });

  app.post('/api/backup/destinations', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const b = req.body || {};
    if (!b.name || (b.type !== 'webdav' && b.type !== 's3')) return { code: -1, msg: '请填写名称并选择类型' };
    const pwErr = await requireLoginPassword(Number(req.user.uid), b.password, req, 'backup.destination.create');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    const r: any = await query(
      `INSERT INTO ${table('backup_destination')} (name, type, config, enabled, addtime) VALUES (?, ?, ?, ?, NOW())`,
      [String(b.name), b.type, encryptConfig(b.config || {}), b.enabled === false ? 0 : 1],
    );
    return { code: 0, msg: '已保存', data: { id: r.insertId } };
  });

  app.put('/api/backup/destinations/:id', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const row: any = await queryOne(`SELECT * FROM ${table('backup_destination')} WHERE id = ?`, [Number(req.params.id)]);
    if (!row) return { code: -1, msg: '目的地不存在' };
    const b = req.body || {};
    const pwErr = await requireLoginPassword(Number(req.user.uid), b.password, req, 'backup.destination.update');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    const old = decryptConfig(row.config) || {};
    const incoming = b.config || {};
    // 前端回显的是掩码，敏感字段沿用原值
    const merged = mergeMaskedConfig(incoming, old);
    const type = b.type === 'webdav' || b.type === 's3' ? b.type : String(row.type);
    if (hasCredentialChange(old, merged, type)) {
      const keys = type === 'webdav' ? ['username', 'password'] : ['accessKeyId', 'secretAccessKey'];
      const missing = keys.filter((key) => !explicitSecret(incoming, key));
      if (missing.length) {
        return reply.code(400).send({ code: -1, msg: `更改备份服务器地址时必须重新填写凭据：${missing.join('、')}` });
      }
      for (const key of keys) merged[key] = explicitSecret(incoming, key);
    }
    // 编辑时未显式传入 enabled 必须保持原状态：否则因凭据泄露而禁用的目的地
    // 会在「编辑名称」后被静默重新启用，继续把备份写到不可信端点。
    const enabled =
      b.enabled === undefined
        ? Number(row.enabled ?? 1)
        : b.enabled === false || b.enabled === 0 || b.enabled === '0'
          ? 0
          : 1;
    await query(`UPDATE ${table('backup_destination')} SET name = ?, config = ?, enabled = ? WHERE id = ?`, [
      String(b.name ?? row.name),
      encryptConfig(merged),
      enabled,
      row.id,
    ]);
    return { code: 0, msg: '已保存' };
  });

  app.delete('/api/backup/destinations/:id', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.destination.delete');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    await query(`DELETE FROM ${table('backup_destination')} WHERE id = ?`, [Number(req.params.id)]);
    return { code: 0, msg: '已删除' };
  });

  app.post('/api/backup/destinations/:id/test', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.destination.test');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    const row = await getDestination(Number(req.params.id));
    if (!row) return { code: -1, msg: '目的地不存在' };
    const r = await testDestination(row);
    await query(`UPDATE ${table('backup_destination')} SET last_test_at = NOW(), last_test_ok = ?, last_test_msg = ? WHERE id = ?`, [
      r.ok ? 1 : 0,
      r.message.slice(0, 300),
      row.id,
    ]);
    return { code: r.ok ? 0 : -1, msg: r.message };
  });

  // ===== 计划任务 =====
  app.get('/api/backup/schedules', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    return { code: 0, data: await query(`SELECT * FROM ${table('backup_schedule')} ORDER BY id DESC`) };
  });

  app.post('/api/backup/schedules', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const b = req.body || {};
    const pwErr = await requireLoginPassword(Number(req.user.uid), b.password, req, 'backup.schedule.create');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    const time = scheduleTime(b);
    const next = computeNextRun(b);
    const r: any = await query(
      `INSERT INTO ${table('backup_schedule')}
        (name, scope, freq, hour, minute, weekday, include_logs, dest_id, keep_count, keep_days, enabled, next_run, addtime)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        String(b.name || '自动备份'),
        'site',
        b.freq === 'weekly' ? 'weekly' : 'daily',
        time.hour,
        time.minute,
        time.weekday,
        b.include_logs ? 1 : 0,
        Number(b.dest_id || 0),
        Math.max(1, Number(b.keep_count || 7)),
        Math.max(1, Number(b.keep_days || 30)),
        b.enabled === false || Number(b.enabled) === 0 ? 0 : 1,
        next,
      ],
    );
    return { code: 0, msg: '已保存', data: { id: r.insertId, next_run: next } };
  });

  app.put('/api/backup/schedules/:id', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.schedule.update');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT * FROM ${table('backup_schedule')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '计划不存在' };
    const b = { ...row, ...(req.body || {}) };
    const time = scheduleTime(b);
    await query(
      `UPDATE ${table('backup_schedule')}
       SET name = ?, freq = ?, hour = ?, minute = ?, weekday = ?, include_logs = ?, dest_id = ?,
           keep_count = ?, keep_days = ?, enabled = ?, next_run = ?
       WHERE id = ?`,
      [
        String(b.name),
        b.freq === 'weekly' ? 'weekly' : 'daily',
        time.hour,
        time.minute,
        time.weekday,
        b.include_logs ? 1 : 0,
        Number(b.dest_id || 0),
        Math.max(1, Number(b.keep_count || 7)),
        Math.max(1, Number(b.keep_days || 30)),
        b.enabled === false || Number(b.enabled) === 0 ? 0 : 1,
        computeNextRun(b),
        id,
      ],
    );
    return { code: 0, msg: '已保存' };
  });

  app.delete('/api/backup/schedules/:id', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.schedule.delete');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    await query(`DELETE FROM ${table('backup_schedule')} WHERE id = ?`, [Number(req.params.id)]);
    return { code: 0, msg: '已删除' };
  });

  app.post('/api/backup/schedules/:id/run', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.schedule.run');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    if (isMaintenance()) return reply.code(409).send({ code: -1, msg: '系统维护中，暂不能执行备份' });
    const row: any = await queryOne(`SELECT * FROM ${table('backup_schedule')} WHERE id = ?`, [Number(req.params.id)]);
    if (!row) return { code: -1, msg: '计划不存在' };
    // 与定时备份调度器使用同一把锁，避免手动与定时（或两名管理员）同时生成多份整站备份
    const outcome = await withDistributedLockResult('dnsmgr:backup', async () => {
      try {
        const r = await exportBackup({
          scope: 'site',
          kind: 'schedule',
          includeLogs: Number(row.include_logs) === 1,
          scheduleId: Number(row.id),
        });
        if (Number(row.dest_id) > 0) {
          await uploadToDestination(Number(row.dest_id), resolveArchivePath(r.file), r.file);
          await query(`UPDATE ${table('backup_job')} SET dest_id = ? WHERE id = ?`, [Number(row.dest_id), r.jobId]);
        }
        await query(`UPDATE ${table('backup_schedule')} SET last_run = NOW(), last_result = ?, next_run = ? WHERE id = ?`, [
          '成功',
          computeNextRun(row),
          row.id,
        ]);
        await applyScheduleRetention(row);
        void emitEvent('backup.completed', { job_id: r.jobId, scope: 'site', file: r.file, schedule_id: Number(row.id) });
        return { code: 0, msg: '备份完成', data: r };
      } catch (e: any) {
        await query(`UPDATE ${table('backup_schedule')} SET last_run = NOW(), last_result = ? WHERE id = ?`, [
          String(e?.message || e).slice(0, 300),
          row.id,
        ]);
        return { code: -1, msg: publicError(e) };
      }
    });
    if (!outcome.locked) return reply.code(409).send({ code: -1, msg: '已有备份任务正在执行，请稍后再试' });
    return outcome.result;
  });

  // ===== 远端浏览 / 拉回 =====
  app.get('/api/backup/remote/:destId', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), undefined, req, 'backup.remote.list');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    try {
      const items = await listRemote(Number(req.params.destId));
      return { code: 0, data: items.map((it) => ({ ...it, ...archiveMeta(it.name) })) };
    } catch (e: any) {
      return { code: -1, msg: publicError(e) };
    }
  });

  app.delete('/api/backup/remote/:destId', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.remote.delete');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    const rawName = String(req.query?.name || req.body?.name || '');
    const name = path.basename(rawName);
    if (name !== rawName || !name.endsWith('.dnsmgrbk')) return { code: -1, msg: '文件名不合法' };
    try {
      await deleteRemoteStrict(Number(req.params.destId), name);
      audit(req, {
        module: 'backup',
        action: 'backup.remote.delete',
        targetType: 'backup',
        targetName: name,
        summary: `删除远端备份 ${name}`,
      });
      return { code: 0, msg: '远端备份已删除' };
    } catch (e: any) {
      return { code: -1, msg: publicError(e, '远端删除失败') };
    }
  });

  app.post('/api/backup/remote/:destId/pull', auth, async (req: any, reply: any) => {
    if (!isAdmin(req.user)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'backup.remote.pull');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    const rawName = String(req.body?.name || '');
    const name = path.basename(rawName);
    // 远端对象只允许纯文件名，避免把 ../ 等路径片段传给 WebDAV/S3 客户端
    if (name !== rawName || !name.endsWith('.dnsmgrbk')) return { code: -1, msg: '文件名不合法' };
    await ensureDataDirs();
    const local = path.join(backupsDir(), path.basename(name));
    const tmpLocal = path.join(backupsDir(), `.pull-${randomUUID()}.dnsmgrbk.tmp`);
    try {
      await downloadRemote(Number(req.params.destId), name, tmpLocal);
      const st = await stat(tmpLocal);
      const header = (await readArchiveHeader(tmpLocal)).header;
      // 校验通过后再替换本地同名文件，损坏的远端文件不会删除本地可用备份。
      await rename(tmpLocal, local);
      const scope = String(header.scope || '') === 'user' ? 'user' : 'site';
      const r: any = await query(
        `INSERT INTO ${table('backup_job')} (kind, scope, status, file_name, file_size, dest, dest_id, include_logs, created_at, finished_at)
         VALUES ('manual', ?, 'success', ?, ?, 'local', 0, 1, NOW(), NOW())`,
        [scope, path.basename(name), st.size],
      );
      return { code: 0, msg: '已拉回本地', data: { id: r.insertId, file: path.basename(name), size: st.size } };
    } catch (e: any) {
      await unlink(tmpLocal).catch(() => undefined);
      return { code: -1, msg: publicError(e) };
    }
  });
}

/** 每分钟检查计划任务（由 index.ts 调度） */
export async function runDueBackupSchedules(): Promise<void> {
  // 在线恢复期间不要创建新的整站备份，避免与恢复事务/维护模式互相干扰
  if (isMaintenance()) return;
  const rows = await query<any>(
    `SELECT * FROM ${table('backup_schedule')} WHERE enabled = 1 AND next_run IS NOT NULL AND next_run <= NOW()`,
  );
  for (const row of rows) {
    await query(`UPDATE ${table('backup_schedule')} SET next_run = ? WHERE id = ?`, [computeNextRun(row), row.id]);
    try {
      const r = await exportBackup({
        scope: 'site',
        kind: 'schedule',
        includeLogs: Number(row.include_logs) === 1,
        scheduleId: Number(row.id),
      });
      if (Number(row.dest_id) > 0) {
        await uploadToDestination(Number(row.dest_id), resolveArchivePath(r.file), r.file);
        await query(`UPDATE ${table('backup_job')} SET dest_id = ? WHERE id = ?`, [Number(row.dest_id), r.jobId]);
      }
      await query(`UPDATE ${table('backup_schedule')} SET last_run = NOW(), last_result = ? WHERE id = ?`, ['成功', row.id]);
      await applyScheduleRetention(row);
    } catch (e: any) {
      await query(`UPDATE ${table('backup_schedule')} SET last_run = NOW(), last_result = ? WHERE id = ?`, [
        String(e?.message || e).slice(0, 300),
        row.id,
      ]);
    }
  }
}
