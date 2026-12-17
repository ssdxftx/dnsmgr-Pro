// 任务逐日执行记录：一张轻表，回答「上周三那格到底是什么」。
//
// 为什么需要它：五类任务在各自的主表里都只保留「最后一次执行时间」。
// 心跳（health.ts）把一周压成 7 个字符，今天那一格能判，前面 6 格只能记「无记录」——
// 不是没跑，是没留痕。于是任务页的「近 7 天」永远只有最后一格是真的，
// 看着像在展示历史，实际只有今天。
//
// 这张表只做一件事：某天的一次执行落一行，按 (kind, task_id, day) 累计，
// 状态取当天最严重的那一次（失败 > 部分成功 > 成功）。
//
// 不做回填。历史跑过什么，系统里没有依据——把「最后一次执行时间」摊到过去几天，
// 就是编数据。上线第一天只有今天这一格，一周后才满。

import { query, table } from '../../db.js';

export type RunKind = 'switch' | 'optimize' | 'check' | 'deploy' | 'preheat';
export type RunState = 's' | 'p' | 'f';

export const RUN_KIND_LABEL: Record<RunKind, string> = {
  switch: '容灾切换',
  optimize: '优选 IP',
  check: '解析检测',
  deploy: '证书部署',
  preheat: 'CDN 预热',
};

const pad2 = (n: number) => String(n).padStart(2, '0');

export function dayKeyOf(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 'YYYY-MM-DD HH:mm:ss'。两套引擎都按这个格式存 datetime，字符串比较成立 */
export function nowStamp(d: Date = new Date()): string {
  return `${dayKeyOf(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

const SEVERITY: Record<string, number> = { s: 0, p: 1, f: 2 };

/** 取更严重的一个。当天先成功后失败，记失败——那天确实有东西没做对 */
export function worseOf(a: string, b: string): RunState {
  return (SEVERITY[b] ?? 0) > (SEVERITY[a] ?? 0) ? (b as RunState) : ((a as RunState) || 's');
}

/**
 * 记一次执行。
 *
 * 打点失败绝不能影响任务本身——这是全站唯一一处「写库失败也照常往下走」的地方，
 * 因为它的价值是给运维看历史，不是任务能不能跑成。
 */
export async function recordRun(kind: RunKind, taskId: number, state: RunState, note = ''): Promise<void> {
  const id = Number(taskId);
  if (!Number.isFinite(id) || id <= 0) return;
  const day = dayKeyOf();
  const at = nowStamp();
  try {
    await query(
      `INSERT INTO ${table('task_day')} (kind, task_id, day, state, runs, last_at, note, updatetime)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         runs = runs + 1,
         last_at = VALUES(last_at),
         note = VALUES(note),
         state = CASE
           WHEN state = 'f' OR VALUES(state) = 'f' THEN 'f'
           WHEN state = 'p' OR VALUES(state) = 'p' THEN 'p'
           ELSE 's'
         END,
         updatetime = VALUES(updatetime)`,
      [kind, id, day, state, at, String(note || '').slice(0, 240), at],
    );
  } catch {
    /* 表还没建好、库只读、字段超长——都不该让任务失败 */
  }
}

export interface DayCell {
  state: RunState;
  runs: number;
  lastAt: string;
  note: string;
}

/**
 * 读窗口内的逐日记录，key 是 `${kind}-${taskId}`。
 *
 * 表不存在时返回空 Map，心跳会自动退回「只有今天」的老口径，
 * 而不是整页报错——升级过程中先起服务再跑迁移也会碰到这种情况。
 */
export async function readDays(keys: string[]): Promise<Map<string, Map<string, DayCell>>> {
  const out = new Map<string, Map<string, DayCell>>();
  if (!keys.length) return out;
  const from = keys[0];
  let rows: any[] = [];
  try {
    rows = await query<any>(
      `SELECT kind, task_id, day, state, runs, last_at, note
         FROM ${table('task_day')}
        WHERE day >= ? AND day <= ?`,
      [from, keys[keys.length - 1]],
    );
  } catch {
    return out;
  }
  for (const r of rows) {
    const k = `${r.kind}-${r.task_id}`;
    if (!out.has(k)) out.set(k, new Map());
    out.get(k)!.set(String(r.day).slice(0, 10), {
      state: (String(r.state || 's') as RunState) || 's',
      runs: Number(r.runs || 1),
      lastAt: String(r.last_at || ''),
      note: String(r.note || ''),
    });
  }
  return out;
}

/**
 * 兜底补齐：把主表里「今天已经执行过」但日表没记上的补一条。
 *
 * 为什么需要：打点是散布在五个执行器里的，总有些路径绕过它——
 * 部署任务在子进程里跑（进程重启就丢）、预热任务先 claim 再执行、
 * 手工在列表里点「立即执行」走的是另一条分支。
 * 这些执行在任务主表里留下了 updatetime，补记的时候以它为准。
 */
export async function archiveToday(): Promise<number> {
  const today = dayKeyOf();
  const stamp = nowStamp();
  let added = 0;
  const rows = await Promise.all([
    query<any>(`SELECT id, updatetime, type, active FROM ${table('sctask')}`).catch(() => []),
    query<any>(`SELECT id, updatetime, status, errmsg, active FROM ${table('optimizeip')}`).catch(() => []),
    query<any>(`SELECT id, last_run, last_status, issue_count, active FROM ${table('dns_check_task')}`).catch(() => []),
    query<any>(`SELECT id, lasttime, status, error, active FROM ${table('cert_deploy')}`).catch(() => []),
    query<any>(`SELECT id, last_run, active FROM ${table('cdn_preheat_task')}`).catch(() => []),
  ]);

  const plan: { kind: RunKind; rows: any[]; field: string; state: (r: any) => RunState }[] = [
    { kind: 'switch', rows: rows[0], field: 'updatetime', state: () => 's' },
    {
      kind: 'optimize',
      rows: rows[1],
      field: 'updatetime',
      state: (r) => (Number(r.status) === 2 || String(r.errmsg || '').trim() ? 'f' : 's'),
    },
    {
      kind: 'check',
      rows: rows[2],
      field: 'last_run',
      state: (r) => (Number(r.last_status) === -1 ? 'f' : Number(r.issue_count || 0) > 0 ? 'p' : 's'),
    },
    {
      kind: 'deploy',
      rows: rows[3],
      field: 'lasttime',
      state: (r) => (Number(r.status) < 0 || String(r.error || '').trim() ? 'f' : 's'),
    },
    { kind: 'preheat', rows: rows[4], field: 'last_run', state: () => 's' },
  ];

  const existing = await readDays([today]);
  for (const p of plan) {
    for (const r of p.rows) {
      if (Number(r.active) !== 1) continue;
      if (String(r[p.field] || '').slice(0, 10) !== today) continue;
      if (existing.get(`${p.kind}-${r.id}`)?.has(today)) continue;
      try {
        await query(
          `INSERT INTO ${table('task_day')} (kind, task_id, day, state, runs, last_at, note, updatetime)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?)
           ON DUPLICATE KEY UPDATE runs = runs + 1, last_at = VALUES(last_at), updatetime = VALUES(updatetime)`,
          [p.kind, r.id, today, p.state(r), stamp, '由主表执行时间补齐', stamp],
        );
        added++;
      } catch {
        /* 同上：补记失败不影响任何业务流程 */
      }
    }
  }
  return added;
}

/**
 * 清理：日表只在「近 7 天 + 当月」有意义，超过 120 天的行删掉。
 * 不设保留期的话，一天五类任务各 N 个，一年下来会攒成一张没人看的表——
 * 这张表的用途只有心跳那一栏，历史价值随天数迅速衰减。
 */
export async function pruneOld(days = 120): Promise<number> {
  const cutoff = dayKeyOf(new Date(Date.now() - days * 86400_000));
  try {
    const r: any = await query(`DELETE FROM ${table('task_day')} WHERE day < ?`, [cutoff]);
    return Number(r?.affectedRows || 0);
  } catch {
    return 0;
  }
}
