import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { clampLimit, clampOffset } from '../lib/util.js';
import { createJob, runJobInBackground } from '../lib/jobs.js';
import { buildRetryWorker } from '../lib/jobRetry.js';
import { audit } from '../lib/audit/context.js';

function parseJson(v: any): any {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(String(v));
  } catch {
    return null;
  }
}

function shape(row: any): any {
  return {
    ...row,
    detail: parseJson(row.detail),
    result: parseJson(row.result),
  };
}

export default async function jobRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const admin = (user: any) => Number(user?.level || 0) >= 2;

  app.get('/api/jobs', auth, async (req: any) => {
    const limit = clampLimit(req.query?.limit, 20, 100);
    const offset = clampOffset(req.query?.offset);
    const type = String(req.query?.type || '').trim();
    const status = String(req.query?.status || '').trim();
    const where: string[] = [];
    const params: any[] = [];
    if (!admin(req.user)) {
      where.push('uid = ?');
      params.push(Number(req.user.uid));
    } else if (req.query?.uid) {
      where.push('uid = ?');
      params.push(Number(req.query.uid));
    }
    if (type) {
      where.push('type = ?');
      params.push(type);
    }
    if (status) {
      where.push('status = ?');
      params.push(status);
    }
    const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const total = Number((await queryOne(`SELECT COUNT(*) AS c FROM ${table('async_job')}${whereSql}`, params))?.c || 0);
    // 列表不返回 result mediumtext：详情接口才需要完整结果，避免大列撑大分页响应。
    const rows = await query(
      `SELECT id, uid, type, status, total, done, failed, detail, error, worker_id,
              heartbeat_at, created_at, started_at, finished_at
       FROM ${table('async_job')}${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return { code: 0, data: { total, list: rows.map(shape) } };
  });

  app.get('/api/jobs/:id', auth, async (req: any) => {
    const id = Number(req.params.id);
    const row = await queryOne(`SELECT * FROM ${table('async_job')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!admin(req.user) && Number(row.uid) !== Number(req.user.uid)) return { code: -1, msg: '无权限' };
    return { code: 0, data: shape(row) };
  });

  // 重跑失败的作业：只接受终态（failed / partial），按原 type + detail 重新入队。
  // 有执行器的类型由 buildRetryWorker 决定；以发起人身份执行并重新校验资源可见性。
  app.post('/api/jobs/:id/retry', auth, async (req: any) => {
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT * FROM ${table('async_job')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!admin(req.user) && Number(row.uid) !== Number(req.user.uid)) return { code: -1, msg: '无权限' };
    const status = String(row.status || '');
    if (status !== 'failed' && status !== 'partial') {
      return { code: -1, msg: '只有失败或部分成功的任务可以重跑' };
    }
    const detail = parseJson(row.detail) || {};
    const built = await buildRetryWorker(String(row.type || ''), detail, req.user);
    const run = built.run;
    if (built.error || !run) return { code: -1, msg: built.error || '该类型的任务不支持重跑' };
    const jobId = await createJob(Number(req.user.uid), String(row.type), built.total || 1, detail, {
      dedupeGlobal: !!built.dedupeGlobal,
    });
    if (!jobId) return { code: -1, msg: '已有同类任务正在执行，或后台任务已达并发上限，请稍后再试' };
    runJobInBackground(jobId, run);
    audit(req, {
      targetType: 'job',
      targetId: jobId,
      targetName: `#${jobId}`,
      summary: `重跑作业 #${id}（${row.type}）`,
      detail: { from: id, type: row.type, new_id: jobId },
    });
    return { code: 0, msg: '已重新提交', data: { id: jobId } };
  });
}
