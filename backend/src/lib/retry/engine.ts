// 失败重试引擎：重试策略 + 重试上下文（retry_task）+ 复用 async_job 作为执行队列。
//
// 为什么不直接改 jobs.ts 的失败出口：
//   1. 运行记录可能由多个副本写入，扫描 async_job 终态比在进程内挂钩更可靠，重启后也不会漏；
//   2. 重试任务本身也是 async_job 行，用 retry_task.job_id 把它们排除掉，避免「重试失败又触发重试」的套娃。
// 每次 tick 做三件事：登记新的失败作业 → 派发到期的重试 → 对账失联的 running 记录。

import { query, queryOne, table } from '../../db.js';
import { classifyRetry, FAIL_CLASSES, type FailClass } from './classify.js';
import { buildRetryWorker } from '../jobRetry.js';
import { createJob, runJobInBackground } from '../jobs.js';
import { logNotify } from '../notifyLog.js';
import { parseJson, parseSqlTime, sqlTime } from '../sqlTime.js';

export type BackoffMode = 'fixed' | 'exp' | 'linear';
export type ExhaustAction = 'notify' | 'pause' | 'fallback';

export interface RetryPolicy {
  id: number;
  name: string;
  note: string;
  enabled: boolean;
  classes: FailClass[];
  kinds: string[];
  maxAttempts: number;
  mode: BackoffMode;
  baseSec: number;
  factor: number;
  capSec: number;
  jitter: number;
  onExhaust: ExhaustAction;
  fallback: string;
  windowMin: number;
  hit7d?: number;
  saved7d?: number;
}

export interface RetryTaskRow {
  id: number;
  uid: number;
  source_job_id: number;
  job_id: number;
  task_type: string;
  job_detail: string | null;
  title: string;
  target: string;
  cls: string;
  error: string;
  policy_id: number;
  attempt: number;
  max_attempts: number;
  next_at: string | null;
  status: string;
  first_failed_at: string | null;
  finished_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export const FAIL_KINDS = ['switch', 'optimize', 'check', 'deploy', 'preheat'];
const MODES: BackoffMode[] = ['fixed', 'exp', 'linear'];
const EXHAUST: ExhaustAction[] = ['notify', 'pause', 'fallback'];

export function policyFromRow(row: any): RetryPolicy {
  const classes = parseJson<any[]>(row.classes_json, []).filter((c) => FAIL_CLASSES.includes(c));
  const kinds = parseJson<any[]>(row.kinds_json, []).filter((k) => typeof k === 'string');
  const mode = MODES.includes(row.mode) ? (row.mode as BackoffMode) : 'fixed';
  const onExhaust = EXHAUST.includes(row.on_exhaust) ? (row.on_exhaust as ExhaustAction) : 'notify';
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    note: String(row.note || ''),
    enabled: Number(row.enabled) === 1,
    classes,
    kinds,
    maxAttempts: Math.max(0, Number(row.max_attempts) || 0),
    mode,
    baseSec: Math.max(0, Number(row.base_sec) || 0),
    factor: Math.max(1, Number(row.factor) || 1),
    capSec: Math.max(0, Number(row.cap_sec) || 0),
    jitter: Math.max(0, Math.min(50, Number(row.jitter) || 0)),
    onExhaust,
    fallback: String(row.fallback || ''),
    windowMin: Math.max(0, Number(row.window_min) || 0),
  };
}

export async function readPolicies(): Promise<RetryPolicy[]> {
  const rows: any[] = await query(`SELECT * FROM ${table('retry_policy')} ORDER BY id ASC`);
  return rows.map(policyFromRow);
}

/** 第 n 次重试之前等多少秒（n 从 1 开始），与前端 backoffSec 同一公式 */
export function backoffSec(p: RetryPolicy, n: number): number {
  const base = Math.max(1, p.baseSec);
  let sec = base;
  if (p.mode === 'exp') sec = base * Math.pow(Math.max(1, p.factor), n - 1);
  else if (p.mode === 'linear') sec = base * n;
  return Math.min(Math.round(sec), Math.max(base, p.capSec || 3600));
}

/** 作业类型 → 前端策略范围（与 tasks.ts 的 TaskKind 对齐；不在列表里的任务只命中「全部任务」策略） */
export function kindOfJobType(type: string): string | null {
  if (type === 'cert.deploy.process') return 'deploy';
  if (type.startsWith('dmonitor.run:')) return 'check';
  return null;
}

export function matchPolicy(policies: RetryPolicy[], cls: FailClass, kind?: string | null): RetryPolicy | null {
  const hit = policies
    .filter((p) => p.enabled && p.classes.includes(cls))
    .filter((p) => !p.kinds.length || (kind && p.kinds.includes(kind)))
    .sort((a, b) => (a.kinds.length ? -1 : 0) - (b.kinds.length ? -1 : 0) || a.id - b.id);
  return hit[0] || null;
}

function jobTitle(type: string, detail: any): { title: string; target: string } {
  if (type === 'cert.orders.process' || type === 'cert.orders.renew') {
    const ids = Array.isArray(detail?.ids) ? detail.ids : [];
    return { title: '证书订单处理', target: ids.length ? `订单 ${ids.map((x: any) => `#${x}`).join(' ')}` : '证书订单' };
  }
  if (type === 'cert.deploy.process') {
    const ids = Array.isArray(detail?.ids) ? detail.ids : [];
    return { title: '证书部署', target: ids.length ? `部署任务 ${ids.map((x: any) => `#${x}`).join(' ')}` : '部署任务' };
  }
  if (type === 'expire.scan') return { title: '到期扫描', target: '全部域名' };
  if (type.startsWith('dmonitor.run:')) return { title: '域名拨测', target: `拨测任务 #${type.split(':')[1] || detail?.task_id || ''}` };
  return { title: type, target: '' };
}

/** 只有登记了执行器的作业类型才值得入队——否则重试只会插一条永远跑不起来的任务 */
export function supportedJobType(type: string): boolean {
  return (
    type === 'cert.orders.process' ||
    type === 'cert.orders.renew' ||
    type === 'cert.deploy.process' ||
    type === 'expire.scan' ||
    type.startsWith('dmonitor.run:')
  );
}

function windowExceeded(task: RetryTaskRow, p: RetryPolicy, now: number): boolean {
  if (!p.windowMin) return false;
  const first = parseSqlTime(task.first_failed_at);
  if (!first) return false;
  return now - first > p.windowMin * 60_000;
}

function addSec(base: Date, sec: number): string {
  return sqlTime(new Date(base.getTime() + Math.max(0, sec) * 1000));
}

/** 登记一条新失败的作业；未命中策略也记一行（unmatched），统计里如实计入失败总数 */
async function enqueueFailure(job: any, policies: RetryPolicy[], now: Date): Promise<'waiting' | 'no_retry' | 'unmatched' | 'skip'> {
  const type = String(job.type || '');
  if (!supportedJobType(type)) return 'skip';
  const detail = parseJson<any>(job.detail, {});
  const error = String(job.error || (job.status === 'partial' ? `部分失败（${Number(job.failed || 0)} 项）` : '任务失败')).slice(0, 500);
  const cls = classifyRetry(error).cls;
  const kind = kindOfJobType(type);
  const policy = matchPolicy(policies, cls, kind);
  const nowStr = sqlTime(now);
  const { title, target } = jobTitle(type, detail);
  let status = 'unmatched';
  let nextAt: string | null = null;
  if (policy) {
    if (policy.maxAttempts <= 0) status = 'no_retry';
    else {
      status = 'waiting';
      nextAt = addSec(now, backoffSec(policy, 1));
    }
  }
  try {
    await query(
      `INSERT INTO ${table('retry_task')}
      (uid, source_job_id, job_id, task_type, job_detail, title, target, cls, error, policy_id, attempt, max_attempts,
       next_at, status, first_failed_at, created_at, updated_at)
     VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      [
        Number(job.uid || 0),
        Number(job.id),
        type,
        job.detail ? String(job.detail) : null,
        title,
        target,
        cls,
        error,
        policy ? policy.id : 0,
        policy ? policy.maxAttempts : 0,
        nextAt,
        status,
        job.finished_at || nowStr,
        nowStr,
        nowStr,
      ],
    );
  } catch (e: any) {
    // 多副本同时扫描同一个失败作业时会撞唯一键；另一个副本已经登记，直接跳过即可。
    if (/unique|duplicate|dup_entry|constraint/i.test(String(e?.message || e?.code || ''))) return 'skip';
    throw e;
  }
  return status as 'waiting' | 'no_retry' | 'unmatched';
}

async function finalizeTask(taskId: number, ok: boolean, errorMsg: string, now = new Date()): Promise<void> {
  const task: any = await queryOne(`SELECT * FROM ${table('retry_task')} WHERE id = ?`, [taskId]);
  if (!task || String(task.status) !== 'running') return;
  const nowStr = sqlTime(now);
  if (ok) {
    await query(
      `UPDATE ${table('retry_task')} SET status = 'saved', finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`,
      [nowStr, nowStr, taskId],
    );
    return;
  }
  const policies = await readPolicies();
  const policy = policies.find((p) => p.id === Number(task.policy_id)) || null;
  const attempt = Number(task.attempt || 0);
  const maxAttempts = Number(task.max_attempts || 0);
  const exhausted = !policy || !policy.enabled || attempt >= maxAttempts || windowExceeded(task as RetryTaskRow, policy, now.getTime());
  if (exhausted) {
    await query(
      `UPDATE ${table('retry_task')} SET status = 'exhausted', error = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`,
      [String(errorMsg || task.error || '重试失败').slice(0, 500), nowStr, nowStr, taskId],
    );
    if (policy?.onExhaust === 'notify') {
      logNotify('retry', 'retry.exhausted', false, `「${task.title}」重试 ${attempt} 次仍失败，已交回人工：${String(errorMsg || task.error || '').slice(0, 120)}`, {
        task_id: taskId,
        job_id: Number(task.job_id || 0),
        policy: policy.name,
      });
    }
    return;
  }
  const nextAt = addSec(now, backoffSec(policy, attempt + 1));
  await query(
    `UPDATE ${table('retry_task')} SET status = 'waiting', error = ?, next_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`,
    [String(errorMsg || task.error || '重试失败').slice(0, 500), nextAt, nowStr, taskId],
  );
}

async function dispatchTask(task: any, policy: RetryPolicy, now: Date): Promise<boolean> {
  const taskId = Number(task.id);
  const uid = Number(task.uid || 0);
  const oldAttempt = Number(task.attempt || 0);
  // 原子占位：多个副本同时扫到期队列时，只有一个能把 waiting 改成 running
  const claim: any = await query(
    `UPDATE ${table('retry_task')} SET status = 'running', job_id = 0, attempt = ?, updated_at = ? WHERE id = ? AND status = 'waiting'`,
    [oldAttempt + 1, sqlTime(now), taskId],
  );
  if (Number(claim?.affectedRows || claim?.changes || 0) === 0) return false;
  const user: any = await queryOne(`SELECT id, username, level, is_super, status FROM ${table('user')} WHERE id = ?`, [uid]);
  if (!user || Number(user.status) === 0) {
    await query(
      `UPDATE ${table('retry_task')} SET status = 'exhausted', error = ?, finished_at = ?, updated_at = ? WHERE id = ?`,
      ['原发起人已不存在或已被禁用，无法以其身份重试', sqlTime(now), sqlTime(now), taskId],
    );
    return false;
  }
  const detail = parseJson<any>(task.job_detail, {});
  let built: any;
  try {
    built = await buildRetryWorker(String(task.task_type || ''), detail, {
      uid: Number(user.id),
      username: String(user.username || ''),
      level: Number(user.level || 0),
      is_super: Number(user.is_super || 0),
    });
  } catch (e: any) {
    built = { error: String(e?.message || '构建重试任务失败') };
  }
  if (built.error || !built.run) {
    await query(
      `UPDATE ${table('retry_task')} SET status = 'exhausted', error = ?, finished_at = ?, updated_at = ? WHERE id = ?`,
      [String(built.error || '该类型不支持重试').slice(0, 500), sqlTime(now), sqlTime(now), taskId],
    );
    return false;
  }
  const run = built.run;
  let jobId = 0;
  try {
    jobId = await createJob(uid, String(task.task_type), built.total || 1, detail, { dedupeGlobal: !!built.dedupeGlobal });
  } catch {
    jobId = 0;
  }
  if (!jobId) {
    // 并发已满或同类任务在跑：不消耗重试次数，稍后再看
    await query(`UPDATE ${table('retry_task')} SET attempt = ?, status = 'waiting', next_at = ?, updated_at = ? WHERE id = ?`, [
      oldAttempt,
      addSec(now, 30),
      sqlTime(now),
      taskId,
    ]);
    return false;
  }
  await query(`UPDATE ${table('retry_task')} SET job_id = ?, updated_at = ? WHERE id = ?`, [jobId, sqlTime(now), taskId]);
  let lastFailed = 0;
  const wrapped = async (
    progress: (done: number, failed: number, result?: any) => Promise<void>,
    signal: AbortSignal,
  ) => {
    try {
      const res = await run(
        async (done: number, failed: number, result?: any) => {
          lastFailed = Math.max(0, Number(failed) || 0);
          await progress(done, failed, result);
        },
        signal,
      );
      await finalizeTask(taskId, lastFailed === 0, lastFailed ? `重试后仍有 ${lastFailed} 项失败` : '');
      return res;
    } catch (e: any) {
      const msg = e?.message || '重试执行失败';
      await finalizeTask(taskId, false, msg);
      throw e;
    }
  };
  runJobInBackground(jobId, wrapped);
  return true;
}

/** 对账：wrapper 因进程重启丢失时，按 async_job 的终态补记结果 */
async function reconcileRunning(now: Date): Promise<void> {
  const rows: any[] = await query(
    `SELECT t.*, j.status AS job_status, j.error AS job_error, j.failed AS job_failed
       FROM ${table('retry_task')} t
       LEFT JOIN ${table('async_job')} j ON j.id = t.job_id
      WHERE t.status = 'running'`,
  );
  const nowStr = sqlTime(now);
  for (const t of rows) {
    // 派发中崩溃：已置 running 但尚未登记 job_id（dispatchTask 占位后先建 job 再回写 job_id），
    // 超过 10 分钟仍未回写则视为中断，终止以免永久占用（原逻辑只处理 job_id>0，会被永久卡住）。
    if (Number(t.job_id || 0) <= 0) {
      if (String(t.updated_at || '') <= sqlTime(new Date(now.getTime() - 600_000))) {
        await query(
          `UPDATE ${table('retry_task')} SET status = 'exhausted', error = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`,
          ['派发中断（未生成作业），已终止', nowStr, nowStr, Number(t.id)],
        );
      }
      continue;
    }
    const st = String(t.job_status || '');
    if (st === 'success') {
      await finalizeTask(Number(t.id), true, '', now);
    } else if (st === 'failed' || st === 'partial') {
      await finalizeTask(Number(t.id), false, String(t.job_error || '重试失败'), now);
    } else if (!t.job_status) {
      // 作业记录已被清理/删除：无法再对账，终止以免永久停留 running。
      await query(
        `UPDATE ${table('retry_task')} SET status = 'exhausted', error = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`,
        ['作业记录已丢失，重试终止', nowStr, nowStr, Number(t.id)],
      );
    }
  }
}

let ticking = false;

/** 调度一次（供定时器与自检调用）。串行执行，避免两次 tick 同时派发同一条任务 */
export async function runRetryTick(now = new Date()): Promise<{ scanned: number; enqueued: number; dispatched: number }> {
  if (ticking) return { scanned: 0, enqueued: 0, dispatched: 0 };
  ticking = true;
  try {
    await reconcileRunning(now);
    const policies = await readPolicies();
    const nowStr = sqlTime(now);

    // 1) 登记近 24 小时内失败、尚未登记过的作业；重试产生的作业在 job_id 集合里，不再重复入队
    const cutoff = sqlTime(new Date(now.getTime() - 86400_000));
    const failedJobs: any[] = await query(
      `SELECT * FROM ${table('async_job')} j
        WHERE j.status IN ('failed', 'partial')
          AND j.finished_at IS NOT NULL AND j.finished_at >= ?
          AND NOT EXISTS (SELECT 1 FROM ${table('retry_task')} t WHERE t.source_job_id = j.id OR t.job_id = j.id)
        ORDER BY j.id ASC LIMIT 40`,
      [cutoff],
    );
    let enqueued = 0;
    for (const job of failedJobs) {
      const r = await enqueueFailure(job, policies, now);
      if (r !== 'skip') enqueued += 1;
    }

    // 2) 派发到期的 waiting 任务；每轮最多 2 条，且策略必须处于启用状态
    const due: any[] = await query(
      `SELECT * FROM ${table('retry_task')} WHERE status = 'waiting' AND next_at IS NOT NULL AND next_at <= ? ORDER BY next_at ASC LIMIT 8`,
      [nowStr],
    );
    let dispatched = 0;
    for (const task of due) {
      if (dispatched >= 2) break;
      const policy = policies.find((p) => p.id === Number(task.policy_id));
      if (!policy || !policy.enabled) continue;
      if (windowExceeded(task as RetryTaskRow, policy, now.getTime())) {
        const patch = await query(
          `UPDATE ${table('retry_task')} SET status = 'exhausted', finished_at = ?, updated_at = ? WHERE id = ? AND status = 'waiting'`,
          [nowStr, nowStr, Number(task.id)],
        );
        void patch;
        continue;
      }
      if (await dispatchTask(task, policy, now)) dispatched += 1;
      // 每派发一条都重读，避免同一 tick 把同一条任务派发两次（状态已变 running）
    }
    return { scanned: failedJobs.length, enqueued, dispatched };
  } finally {
    ticking = false;
  }
}

let timer: NodeJS.Timeout | null = null;

export function startRetryScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    runRetryTick().catch(() => undefined);
  }, 15_000);
  timer.unref?.();
}

const CLASS_ORDER = FAIL_CLASSES.filter((c) => c !== 'unknown');

export function buildQueueView(tasks: RetryTaskRow[], policies: RetryPolicy[], now = Date.now()) {
  const byId = new Map(policies.map((p) => [p.id, p]));
  return tasks
    .filter((t) => t.status === 'waiting' || t.status === 'running')
    .map((t) => {
      const p = byId.get(Number(t.policy_id));
      const cls = (FAIL_CLASSES.includes(t.cls as FailClass) ? t.cls : 'unknown') as FailClass;
      const nextAt = parseSqlTime(t.next_at);
      const attempt = String(t.status) === 'waiting' ? Math.min(Number(t.max_attempts || 0) || 1, Number(t.attempt || 0) + 1) : Math.max(1, Number(t.attempt || 0));
      const misrouted = !p || !p.enabled || !p.classes.includes(cls);
      return {
        id: Number(t.id),
        jobId: Number(t.job_id || t.source_job_id),
        taskKey: `${t.task_type}-${t.id}`,
        taskTitle: t.title,
        target: t.target,
        attempt,
        maxAttempts: Number(t.max_attempts || 0),
        nextInSec: String(t.status) === 'running' ? 0 : Math.max(0, Math.round((nextAt - now) / 1000)),
        cls,
        error: t.error,
        policyId: Number(t.policy_id),
        policyName: p ? p.name : '策略已删除',
        misrouted,
        firstFailedAt: String(t.first_failed_at || ''),
      };
    })
    .sort((a, b) => a.nextInSec - b.nextInSec || a.id - b.id);
}

export function buildStats(tasks: RetryTaskRow[]) {
  const base: FailClass[] = [...CLASS_ORDER, 'unknown'];
  return base.map((cls) => {
    const list = tasks.filter((t) => t.cls === cls);
    const retried = list.filter((t) => Number(t.attempt || 0) > 0);
    const saved = list.filter((t) => t.status === 'saved');
    const avg = saved.length ? saved.reduce((n, t) => n + Number(t.attempt || 0), 0) / saved.length : 0;
    return {
      cls,
      failed: list.length,
      retried: retried.length,
      saved: saved.length,
      worse: 0,
      avgAttempt: Math.round(avg * 10) / 10,
    };
  });
}

export function buildCases(tasks: RetryTaskRow[], policies: RetryPolicy[]) {
  const byId = new Map(policies.map((p) => [p.id, p]));
  return tasks
    .filter((t) => Number(t.attempt || 0) > 0 && (t.status === 'saved' || t.status === 'exhausted'))
    .sort((a, b) => parseSqlTime(b.finished_at) - parseSqlTime(a.finished_at))
    .slice(0, 4)
    .map((t) => {
      const p = byId.get(Number(t.policy_id));
      const saved = t.status === 'saved';
      const note = saved
        ? `按策略「${p?.name || '未知策略'}」第 ${t.attempt} 次重试成功，任务已恢复正常。`
        : `用完 ${t.attempt} 次重试仍失败：${String(t.error || '任务失败').slice(0, 120)}`;
      return {
        at: String(t.first_failed_at || '').slice(0, 16),
        task: t.title,
        cls: FAIL_CLASSES.includes(t.cls as FailClass) ? t.cls : 'unknown',
        result: saved ? 'saved' : 'failed',
        note,
      };
    });
}

export function tasksInDays(rows: any[], days = 7, now = Date.now()): RetryTaskRow[] {
  const cut = now - days * 86400_000;
  return rows.filter((r) => {
    const t = parseSqlTime(r.first_failed_at || r.created_at);
    return !t || t >= cut;
  }) as RetryTaskRow[];
}
