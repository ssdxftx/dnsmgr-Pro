// 失败重试接口：策略 CRUD + 重试队列操作 + 概览。
// 排队与执行在 lib/retry/engine.ts：复用 async_job 作为执行队列，retry_task 只记重试上下文。

import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { fmtDateTime } from '../lib/util.js';
import { sqlTime } from '../lib/sqlTime.js';
import {
  buildCases,
  buildQueueView,
  buildStats,
  policyFromRow,
  readPolicies,
  runRetryTick,
  tasksInDays,
  FAIL_KINDS,
} from '../lib/retry/engine.js';
import { FAIL_CLASSES } from '../lib/retry/classify.js';

const MODES = ['fixed', 'exp', 'linear'];
const EXHAUST = ['notify', 'pause', 'fallback'];

function num(v: any, min: number, max: number): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n);
}

export default async function retryRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const isAdmin = (user: any) => checkLevel(user, 2);

  app.get('/api/retries/overview', auth, async (req: any) => {
    const admin = isAdmin(req.user);
    const allPolicies = await readPolicies();
    const rows: any[] = admin
      ? await query(`SELECT * FROM ${table('retry_task')} ORDER BY id DESC LIMIT 1000`)
      : await query(`SELECT * FROM ${table('retry_task')} WHERE uid = ? ORDER BY id DESC LIMIT 1000`, [Number(req.user.uid)]);
    const tasks = tasksInDays(rows, 7);
    // 7 天命中/救回按策略聚合；策略列表本身全员可见（只读）
    const policies = allPolicies.map((p) => ({
      ...p,
      hit7d: tasks.filter((t) => Number(t.policy_id) === p.id).length,
      saved7d: tasks.filter((t) => Number(t.policy_id) === p.id && t.status === 'saved').length,
    }));
    const queue = buildQueueView(tasks, allPolicies);
    return {
      code: 0,
      data: {
        policies,
        queue,
        stats: buildStats(tasks),
        cases: buildCases(tasks, allPolicies),
        days: 7,
        scannedAt: fmtDateTime(),
        canManage: admin,
      },
    };
  });

  app.post('/api/retries/save', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以修改重试策略' };
    const p = req.body?.policy || {};
    const id = Number(p.id || 0);
    const name = String(p.name || '').trim();
    if (!name) return { code: -1, msg: '策略要有名字' };
    if (name.length > 80) return { code: -1, msg: '策略名称不能超过 80 个字' };
    const rawClasses: string[] = Array.isArray(p.classes) ? p.classes.map((x: any) => String(x)) : [];
    const classes = [...new Set(rawClasses)].filter((c) => (FAIL_CLASSES as string[]).includes(c));
    if (!classes.length) return { code: -1, msg: '至少选一类失败，否则这条策略永远不会命中' };
    const rawKinds: string[] = Array.isArray(p.kinds) ? p.kinds.map((x: any) => String(x)) : [];
    const kinds = [...new Set(rawKinds)].filter((k) => FAIL_KINDS.includes(k));
    const maxAttempts = num(p.maxAttempts, 0, 10);
    if (maxAttempts === null) return { code: -1, msg: '重试次数应为 0–10 的整数' };
    const mode = MODES.includes(String(p.mode)) ? String(p.mode) : null;
    if (!mode) return { code: -1, msg: '间隔模式只能是 fixed / exp / linear' };
    const onExhaust = EXHAUST.includes(String(p.onExhaust)) ? String(p.onExhaust) : null;
    if (!onExhaust) return { code: -1, msg: '用完后的动作不合法' };
    const baseSec = num(p.baseSec, 0, 86400);
    const factor = Number(p.factor);
    const capSec = num(p.capSec, 0, 86400);
    const jitter = num(p.jitter, 0, 50);
    const windowMin = num(p.windowMin, 0, 1440);
    if (baseSec === null || capSec === null || jitter === null || windowMin === null || !Number.isFinite(factor) || factor < 1 || factor > 20) {
      return { code: -1, msg: '退避参数超出允许范围' };
    }
    const fallback = String(p.fallback || '').trim().slice(0, 120);
    if (onExhaust === 'fallback' && !fallback) return { code: -1, msg: '选择切备用通道时要写明备用通道' };
    const note = String(p.note || '').trim().slice(0, 255);
    const enabled = p.enabled === false || p.enabled === 0 || p.enabled === '0' ? 0 : 1;
    const now = sqlTime();
    if (id) {
      const exist: any = await queryOne(`SELECT id FROM ${table('retry_policy')} WHERE id = ?`, [id]);
      if (!exist) return { code: -1, msg: '策略不存在' };
      await query(
        `UPDATE ${table('retry_policy')}
            SET name = ?, note = ?, enabled = ?, classes_json = ?, kinds_json = ?, max_attempts = ?, mode = ?, base_sec = ?,
                factor = ?, cap_sec = ?, jitter = ?, on_exhaust = ?, fallback = ?, window_min = ?, updated_by = ?, updated_at = ?
          WHERE id = ?`,
        [name, note, enabled, JSON.stringify(classes), JSON.stringify(kinds), maxAttempts, mode, baseSec, factor, capSec, jitter, onExhaust, fallback, windowMin, Number(req.user.uid), now, id],
      );
      audit(req, { summary: `更新重试策略：${name}`, targetType: 'retry_policy', targetId: id, targetName: name, detail: { classes, maxAttempts, onExhaust } });
      return { code: 0, msg: '已保存', data: { id } };
    }
    const res: any = await query(
      `INSERT INTO ${table('retry_policy')}
        (name, note, enabled, classes_json, kinds_json, max_attempts, mode, base_sec, factor, cap_sec, jitter, on_exhaust, fallback, window_min, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, note, enabled, JSON.stringify(classes), JSON.stringify(kinds), maxAttempts, mode, baseSec, factor, capSec, jitter, onExhaust, fallback, windowMin, Number(req.user.uid), now],
    );
    const newId = Number(res?.insertId || 0);
    audit(req, { summary: `新建重试策略：${name}`, targetType: 'retry_policy', targetId: newId, targetName: name, detail: { classes, maxAttempts } });
    return { code: 0, msg: '已创建', data: { id: newId } };
  });

  app.post('/api/retries/toggle', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以启停重试策略' };
    const id = Number(req.body?.id || 0);
    if (!id) return { code: -1, msg: '缺少策略编号' };
    const row: any = await queryOne(`SELECT * FROM ${table('retry_policy')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '策略不存在' };
    const next = req.body?.enabled === undefined ? (Number(row.enabled) === 1 ? 0 : 1) : req.body.enabled ? 1 : 0;
    await query(`UPDATE ${table('retry_policy')} SET enabled = ?, updated_by = ?, updated_at = ? WHERE id = ?`, [
      next,
      Number(req.user.uid),
      sqlTime(),
      id,
    ]);
    audit(req, {
      summary: `${next ? '启用' : '停用'}重试策略：${row.name}`,
      targetType: 'retry_policy',
      targetId: id,
      targetName: row.name,
    });
    return { code: 0, msg: next ? '已启用' : '已停用', data: { id, enabled: next === 1 } };
  });

  app.post('/api/retries/delete', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以删除重试策略' };
    const id = Number(req.body?.id || 0);
    if (!id) return { code: -1, msg: '缺少策略编号' };
    const row: any = await queryOne(`SELECT * FROM ${table('retry_policy')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '策略不存在' };
    await query(`DELETE FROM ${table('retry_policy')} WHERE id = ?`, [id]);
    audit(req, { summary: `删除重试策略：${row.name}`, targetType: 'retry_policy', targetId: id, targetName: row.name });
    return { code: 0, msg: '已删除' };
  });

  // 队列操作：now 立即重排，drop 放弃这次重试。管理员可操作全部，普通用户只能操作自己的失败。
  app.post('/api/retries/queue', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const action = String(req.body?.action || '');
    if (!id) return { code: -1, msg: '缺少队列条目编号' };
    if (action !== 'now' && action !== 'drop') return { code: -1, msg: 'action 只能是 now 或 drop' };
    const task: any = await queryOne(`SELECT * FROM ${table('retry_task')} WHERE id = ?`, [id]);
    if (!task) return { code: -1, msg: '这条重试记录已经不存在' };
    if (!isAdmin(req.user) && Number(task.uid) !== Number(req.user.uid)) return { code: -1, msg: '无权操作他人的重试任务' };
    if (task.status !== 'waiting' && task.status !== 'running') return { code: -1, msg: '这条记录已经结束，不需要再操作' };
    if (action === 'drop') {
      await query(`UPDATE ${table('retry_task')} SET status = 'dropped', finished_at = ?, updated_at = ? WHERE id = ?`, [
        sqlTime(),
        sqlTime(),
        id,
      ]);
      audit(req, { summary: `放弃重试：${task.title}`, targetType: 'retry_task', targetId: id, targetName: task.title });
      return { code: 0, msg: '已放弃这次重试' };
    }
    // 立即重排：策略停用或已删除时明确拒绝，不把任务空转到后台
    const policy = (await readPolicies()).find((p) => p.id === Number(task.policy_id));
    if (!policy) return { code: -1, msg: '对应的重试策略已删除，请先新建策略' };
    if (!policy.enabled) return { code: -1, msg: '对应策略已停用，启用后才能重试' };
    if (task.status === 'running') return { code: 0, msg: '这条任务正在重试中' };
    await query(`UPDATE ${table('retry_task')} SET next_at = ?, status = 'waiting', updated_at = ? WHERE id = ?`, [
      sqlTime(),
      sqlTime(),
      id,
    ]);
    audit(req, { summary: `立即重试：${task.title}`, targetType: 'retry_task', targetId: id, targetName: task.title });
    void runRetryTick().catch(() => undefined);
    return { code: 0, msg: '已排入立即重试', data: { id } };
  });

  // 供前端/自检确认后端与前端使用的是同一套分类（只读）
  app.get('/api/retries/policies', auth, async () => ({ code: 0, data: { policies: (await readPolicies()).map(policyFromRow) } }));
}
