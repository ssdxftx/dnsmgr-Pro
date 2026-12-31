// 任务心跳：把「一台机器过去 7 天有没有按计划跑」压成 7 个字符。
//
// 为什么不在首屏返回 7 天 × 每 5 分钟一条的原始日志：一类任务一天 288 次，
// 五类任务一周就是上万行，而这一屏只要回答「哪一格是红的」。
//
// 编码：s=成功 p=部分成功 f=失败 m=今天该跑没跑 -=当时没在跑 ?=没有记录。
// 字母顺序就是严重度顺序，前端只做映射，不再判断。
//
// 最容易错的一步是「无记录」不等于「没执行」：成功探测大多不写日志（见 taskRunner），
// 所以过去的天空着只能记「无记录」，不能记成「漏跑」——否则任务页会满屏红色误报。
//
// 第 68 阶段起，历史那几格不再只能靠猜：五类任务的执行器都会往 task_day 表落一行
// （见 dayLog.ts），心跳优先读它。日表没有的那天，仍然记「无记录」——不拿主表的
// 「最后一次执行时间」往过去摊，那是编造。

import { query, table } from '../../db.js';
import { checkLevel, permissionMatchesDomain } from '../../auth.js';
import { getEffectivePermissions, listVisibleAccounts } from '../accounts/visibility.js';
import { readDays, dayKeyOf, type DayCell, type RunState } from './dayLog.js';

export interface TaskBeat {
  code: string;
  times: string[];
}

export interface TaskHealthPayload {
  days: string[];
  beats: Record<string, TaskBeat>;
  /** 日表里最早的一条记录。没有它时前端不该说「近 7 天」——那是只有最后一格是真的 */
  sinceDay: string;
  /** 7 格里真正有记录的天数（0–7）。用来在页面上说明覆盖率，而不是假装全有 */
  recordedDays: number;
  scannedAt: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const mmdd = (d: Date) => `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const STATE_LABEL: Record<string, string> = {
  s: '正常',
  p: '部分成功',
  f: '失败',
  m: '今天还没执行',
  '-': '当时没在运行',
  '?': '没有记录',
};

/** 7 个日期的 key（YYYY-MM-DD），从左到右：6 天前 → 今天 */
function recentDays(): { keys: string[]; labels: string[] } {
  const keys: string[] = [];
  const labels: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    keys.push(dayKey(d));
    labels.push(mmdd(d));
  }
  return { keys, labels };
}

function pack(states: string[], labels: string[]): TaskBeat {
  return {
    code: states.join(''),
    times: states.map((s, i) => `${labels[i]} · ${STATE_LABEL[s] || STATE_LABEL['-']}`),
  };
}

/**
 * 五类任务都只有「最后一次执行时间」，没有逐日执行日志。
 * 所以今天这一格能判，历史只能记「无记录」——不编造。
 *
 * 唯一的逐日记录来自 dmtask 的 dmlog，但 dmtask 是另一页（解析监控）的数据源，
 * 与任务页的五类任务不是同一批记录。用 id 去对，迟早会把两条不相干的任务对上。
 */
function lastDayOf(v: any): string {
  if (v === null || v === undefined || v === '') return '';
  const s = String(v);
  // int 时间戳（秒或毫秒）：sctask 用的是这一种
  if (/^\d{9,13}$/.test(s)) {
    const n = Number(s);
    return dayKey(new Date(n > 1e12 ? n : n * 1000));
  }
  return s.slice(0, 10);
}

function lastClockOf(v: any): string {
  if (v === null || v === undefined || v === '') return '';
  const s = String(v);
  if (/^\d{9,13}$/.test(s)) {
    const n = Number(s);
    const d = new Date(n > 1e12 ? n : n * 1000);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  return s.length >= 16 ? s.slice(11, 16) : '';
}

function beatsFromRows(
  rows: any[],
  kind: string,
  lastField: string,
  stateOf: (r: any) => RunState,
  keys: string[],
  labels: string[],
  today: string,
  logged: Map<string, Map<string, DayCell>>,
  /** 没有计划的任务（单次执行 / 只能手动触发）不参与「漏跑」判定 */
  scheduled: (r: any) => boolean = () => true,
): Record<string, TaskBeat> {
  const out: Record<string, TaskBeat> = {};
  for (const r of rows) {
    const key = `${kind}-${r.id}`;
    const days = logged.get(key);
    const active = Number(r.active) === 1;
    const lastDay = lastDayOf(r[lastField]);
    const clock = lastClockOf(r[lastField]);

    const states = keys.map((d) => {
      // 有逐日记录就是事实：那一天跑成什么样，与任务现在启不起用无关
      const rec = days?.get(d);
      if (rec) return rec.state;
      // 历史格没记录：任务当前就不在跑时，说「当时没在运行」是有依据的；
      // 任务在跑却查不到记录，只能记「没有记录」——这两种在页面上长得不一样
      if (d !== today) return active && scheduled(r) ? '?' : '-';
      if (!active) return '-';
      if (lastDay === today) return stateOf(r);
      return scheduled(r) ? 'm' : '-';
    });

    const beat = pack(states, labels);
    /* 逐格补细节。来自日表的格子带上「跑了几次、为什么失败」——
       抽屉里点开某一格看到的就是这一句，只写「失败」等于没说。
       今天没有日表记录时退回主表的执行时间，历史格没有就算了（本来也只有一个日期）。 */
    keys.forEach((d, i) => {
      const rec = days?.get(d);
      if (rec) {
        const at = rec.lastAt ? ` ${rec.lastAt.slice(11, 16)}` : '';
        const runs = rec.runs > 1 ? `（${rec.runs} 次）` : '';
        const note = rec.note ? ` · ${rec.note}` : '';
        beat.times[i] = `${labels[i]}${at} · ${STATE_LABEL[states[i]]}${runs}${note}`;
      } else if (d === today && lastDay === today && clock && states[i] !== '-') {
        beat.times[i] = `${labels[i]} ${clock} · ${STATE_LABEL[states[i]]}`;
      }
    });
    out[key] = beat;
  }
  return out;
}

// SQLite 的绑定参数上限是 999：按 400 分块查询再合并，避免域名/证书订单一多就报参数过多
async function queryInChunks<T = any>(sqlPrefix: string, column: string, ids: number[], suffix = '', extraParams: any[] = []): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400);
    const rows = await query<any>(
      `${sqlPrefix} ${column} IN (${part.map(() => '?').join(',')})${suffix}`,
      [...part, ...extraParams],
    );
    out.push(...(rows as T[]));
  }
  return out;
}

export async function buildTaskHealth(user?: any): Promise<TaskHealthPayload> {
  const { keys, labels } = recentDays();
  const today = keys[keys.length - 1];

  const isAdmin = !user || checkLevel(user, 2);
  let allowedDids: number[] = [];
  let orderIds: number[] = [];
  let certAids: number[] = [];
  if (!isAdmin) {
    const perms = await getEffectivePermissions(user).catch(() => []);
    const domains: any[] = await query(`SELECT id, name, aid FROM ${table('domain')}`).catch(() => []);
    allowedDids = domains
      .filter((d) =>
        perms.some((p: any) =>
          permissionMatchesDomain(p, String(d.name || ''), {
            id: Number(d.id),
            aid: Number(d.aid),
            domainId: Number(d.id),
          }),
        ),
      )
      .map((d) => Number(d.id));
    const certAccounts = await listVisibleAccounts('cert_account', user, ['id']).catch(() => []);
    certAids = certAccounts.map((a: any) => Number(a.id)).filter((n) => n > 0);
    if (certAids.length) {
      const orders = await queryInChunks<any>(`SELECT id FROM ${table('cert_order')} WHERE`, 'aid', certAids);
      orderIds = orders.map((o: any) => Number(o.id)).filter((n: number) => n > 0);
    }
  }

  const safe = async <T>(p: Promise<T[]>, fallback: T[] = []): Promise<T[]> => p.catch(() => fallback);
  const chkQuery = !isAdmin
    ? allowedDids.length
      ? (async () => {
          const byDid = await safe(queryInChunks<any>(`SELECT id, active, last_run, last_status, issue_count FROM ${table('dns_check_task')} WHERE`, 'did', allowedDids));
          const byUid = await safe(query<any>(
            `SELECT id, active, last_run, last_status, issue_count FROM ${table('dns_check_task')} WHERE uid = ?`,
            [Number(user?.uid || 0)],
          ));
          const seen = new Set(byDid.map((r) => Number(r.id)));
          return [...byDid, ...byUid.filter((r) => !seen.has(Number(r.id)))];
        })()
      : safe(query<any>(
          `SELECT id, active, last_run, last_status, issue_count FROM ${table('dns_check_task')} WHERE uid = ?`,
          [Number(user?.uid || 0)],
        ))
    : safe(query<any>(`SELECT id, active, last_run, last_status, issue_count FROM ${table('dns_check_task')}`));

  const [swRows, optRows, chkRows, depRows, preRows, logged] = await Promise.all([
    isAdmin
      ? safe(query<any>(`SELECT id, active, updatetime, type FROM ${table('sctask')}`))
      : allowedDids.length
        ? safe(queryInChunks<any>(`SELECT id, active, updatetime, type FROM ${table('sctask')} WHERE`, 'did', allowedDids))
        : Promise.resolve([]),
    isAdmin
      ? safe(query<any>(`SELECT id, active, updatetime, status, errmsg FROM ${table('optimizeip')}`))
      : allowedDids.length
        ? safe(queryInChunks<any>(`SELECT id, active, updatetime, status, errmsg FROM ${table('optimizeip')} WHERE`, 'did', allowedDids))
        : Promise.resolve([]),
    chkQuery,
    isAdmin
      ? safe(query<any>(`SELECT id, active, lasttime, status, error FROM ${table('cert_deploy')}`))
      : orderIds.length
        ? safe(queryInChunks<any>(`SELECT id, active, lasttime, status, error FROM ${table('cert_deploy')} WHERE`, 'oid', orderIds))
        : Promise.resolve([]),
    // 预热任务没有账户/所有者字段，只有管理员能看到。
    isAdmin ? safe(query<any>(`SELECT id, active, last_run FROM ${table('cdn_preheat_task')}`)) : Promise.resolve([]),
    readDays(keys),
  ]);
  const sw = swRows as any[];
  const opt = optRows as any[];
  const chk = chkRows as any[];
  const dep = depRows as any[];
  const pre = preRows as any[];

  const beats: Record<string, TaskBeat> = {
    // sctask.type=1 才是周期任务；单次 / 手动任务今天没跑是正常的，不该记成漏跑
    ...beatsFromRows(sw, 'switch', 'updatetime', () => 's', keys, labels, today, logged, (r) => Number(r.type) === 1),
    ...beatsFromRows(
      opt,
      'optimize',
      'updatetime',
      (r) => (Number(r.status) === 2 || !!String(r.errmsg || '').trim() ? 'f' : 's'),
      keys, labels, today, logged,
    ),
    /* 解析检测要分三档：云端拉不到记录是失败，检测跑完但解析有异常是部分成功。
       两者混成 'f'，「今天有几个任务没跑起来」这个数就虚高了。 */
    ...beatsFromRows(
      chk,
      'check',
      'last_run',
      (r) => (Number(r.last_status) === -1 ? 'f' : Number(r.issue_count || 0) > 0 ? 'p' : 's'),
      keys, labels, today, logged,
    ),
    ...beatsFromRows(
      dep,
      'deploy',
      'lasttime',
      (r) => (Number(r.status) < 0 || !!String(r.error || '').trim() ? 'f' : 's'),
      keys, labels, today, logged,
    ),
    ...beatsFromRows(pre, 'preheat', 'last_run', () => 's', keys, labels, today, logged),
  };

  // 覆盖率：7 格里真正有记录的天数。全空时页面要说「还没开始记录」，而不是画一条灰色历史
  let recordedDays = 0;
  let sinceDay = '';
  for (const d of keys) {
    let hit = false;
    for (const m of logged.values()) {
      if (m.has(d)) { hit = true; break; }
    }
    if (hit) {
      recordedDays++;
      if (!sinceDay) sinceDay = d;
    }
  }

  const now = new Date();
  return {
    days: labels,
    beats,
    sinceDay,
    recordedDays,
    scannedAt: `${dayKeyOf(now)} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
  };
}
