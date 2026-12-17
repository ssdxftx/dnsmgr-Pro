// 多出口解析探测。
//
// 这一页要回答的问题是：「同一个记录，从不同递归解析器问，答案是同一个吗」。
// 它不回答「不同地区的用户看到什么」——那需要各地探针，这里没有。
// 所以三个出口是三个递归解析器，不是三个地理位置；文案照这个写，不编城市名。
//
// 三个出口：
//   system  本机 /etc/resolv.conf 指向的解析器（通常是机房或容器内的 systemd-resolved）
//   alidns  阿里公共 DNS（DoH，223.5.5.5 的 DoH 端点）
//   dnspod  腾讯公共 DNS（DoH，119.29.29.29 的 DoH 端点）
//
// 为什么不复用 localResolve()：它是「依次尝试，失败就换下一个」，
// 三个出口会被同一个成功的 DoH 掩盖，测出来永远一致。这里每条线路独立失败。

import { promises as dns } from 'node:dns';

import { query, queryOne, table } from '../../db.js';
import { fetchWithProxy } from '../http.js';
import { getDnsProvider } from './factory.js';
import { recordValueMatches } from './localResolve.js';
import { loadAccountConfig } from '../accounts/taskConfig.js';
import { withAccountLimit } from '../hostLimit.js';
import { fmtDateTime } from '../util.js';

export type ProbeState = 'ok' | 'mismatch' | 'timeout' | 'paused' | 'unknown';

export interface ProbeLineDef {
  key: string;
  label: string;
  /** 第二行小字：写「它到底是什么」，不写城市名 */
  region: string;
}

export const PROBE_LINES: ProbeLineDef[] = [
  { key: 'system', label: '本机', region: '系统递归' },
  { key: 'alidns', label: '阿里 DNS', region: '223.5.5.5' },
  { key: 'dnspod', label: '腾讯 DNS', region: '119.29.29.29' },
];

const DOH: Record<string, string> = {
  alidns: 'https://dns.alidns.com/resolve',
  dnspod: 'https://doh.pub/resolve',
};

const TYPE_ID: Record<string, number> = { A: 1, AAAA: 28, CNAME: 5, MX: 15, TXT: 16, NS: 2, SOA: 6, PTR: 12, SRV: 33, CAA: 257 };

/** 保留 7 天：可用性页只看 24h，留一周足够回答「昨天那会儿是好的吗」 */
const KEEP_DAYS = 7;
/** 每任务最多保留 400 行（约 133 轮），防止 5 分钟周期的任务把表撑大 */
const KEEP_ROWS_PER_TASK = 400;

function dedupe(list: string[]): string[] {
  return [...new Set(list.map((s) => String(s).trim()).filter(Boolean))];
}

function norm(v: string): string {
  return String(v).trim().toLowerCase().replace(/\.+$/, '');
}

interface AskResult {
  values: string[];
  ms: number;
  /** 这次查询本身失败了（超时 / NXDOMAIN / 网络错误），与「查到了但值为空」不同 */
  failed: boolean;
}

/** 本机解析器。不走 DoH 兜底：兜底会让「本机」这条线永远显示成功。 */
async function askSystem(fqdn: string, type: string): Promise<AskResult> {
  const started = Date.now();
  const t = String(type || '').toUpperCase();
  try {
    let values: string[] = [];
    if (t === 'A') values = await dns.resolve4(fqdn);
    else if (t === 'AAAA') values = await dns.resolve6(fqdn);
    else if (t === 'CNAME') values = (await dns.resolveCname(fqdn)).map(norm);
    else if (t === 'MX') values = (await dns.resolveMx(fqdn)).map((r: any) => norm(r.exchange));
    else if (t === 'TXT') values = (await dns.resolveTxt(fqdn)).flat().map(String);
    else if (t === 'NS') values = (await dns.resolveNs(fqdn)).map(norm);
    else if (t === 'SRV') values = (await dns.resolveSrv(fqdn)).map((r: any) => `${r.priority} ${r.weight} ${r.port} ${norm(r.name)}`);
    else return { values: [], ms: Date.now() - started, failed: true };
    return { values: dedupe(values), ms: Date.now() - started, failed: false };
  } catch {
    return { values: [], ms: Date.now() - started, failed: true };
  }
}

/** 公共 DoH 解析器。失败就是失败，不换备用端点——换端点等于换出口。 */
async function askDoh(line: string, fqdn: string, type: string): Promise<AskResult> {
  const started = Date.now();
  const tid = TYPE_ID[String(type || '').toUpperCase()];
  const base = DOH[line];
  if (!tid || !base) return { values: [], ms: 0, failed: true };
  try {
    const res = await fetchWithProxy(`${base}?name=${encodeURIComponent(fqdn)}&type=${tid}`, {
      headers: { Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { values: [], ms: Date.now() - started, failed: true };
    const data: any = await res.json();
    const out: string[] = [];
    for (const row of data.Answer || []) {
      /* 只收与查询类型相同的答案。
         查 A 时 Answer 里通常是「CNAME 别名 → 若干 A」，把别名当成 A 的结果，
         会让每条走 CDN 的记录都显示「不一致」——那不是解析出了问题，是我们在看错行。 */
      if (Number(row.type) !== tid) continue;
      let value = String(row.data ?? '');
      if (row.type === 5 || row.type === 2 || row.type === 12) value = norm(value);
      else if (row.type === 16) value = value.replace(/^"|"$/g, '');
      if (value) out.push(value);
    }
    // Status 3 = NXDOMAIN：查到了「不存在」，这算线路答上来了，但期望值没出现 → mismatch
    return { values: dedupe(out), ms: Date.now() - started, failed: Number(data.Status) !== 0 && Number(data.Status) !== 3 };
  } catch {
    return { values: [], ms: Date.now() - started, failed: true };
  }
}

/**
 * 判定一条线路的状态。
 *
 * 分开「没答上来」与「答错了」是这一页的全部意义：
 * 超时说明这条线路有问题；不一致说明解析结果被改过或没生效。
 * 把两者合成「异常」，用户就分不清该查网络还是查记录。
 */
export function classify(expect: string, r: AskResult): 'ok' | 'mismatch' | 'timeout' {
  if (r.failed) return 'timeout';
  if (!r.values.length) return 'timeout';
  return recordValueMatches(expect, r.values) ? 'ok' : 'mismatch';
}

export interface ProbeRun {
  fqdn: string;
  type: string;
  expect: string;
  rows: { line: string; state: 'ok' | 'mismatch' | 'timeout'; value: string; ms: number }[];
}

/** 三个出口各问一遍（不写库，便于单测与调用方决定是否落库） */
export async function runProbe(fqdn: string, type: string, expect: string): Promise<ProbeRun['rows']> {
  const results = await Promise.all(
    PROBE_LINES.map(async (l) => {
      const r = l.key === 'system' ? await askSystem(fqdn, type) : await askDoh(l.key, fqdn, type);
      return { line: l.key, state: classify(expect, r), value: r.values[0] || '', ms: r.ms };
    }),
  );
  return results;
}

/**
 * 从云端记录里挑一条「代表记录」。
 *
 * 页面一行只能显示一个期望值，所以必须挑。挑法是：按任务限定的子域名与类型，
 * 取第一条有效记录。挑不到就返回 null——这条任务没有可拨的目标，
 * 这时候三条线路都写「未拨测」，而不是写三个「超时」（那等于冤枉三条线路）。
 */
export async function pickTarget(task: any): Promise<{ fqdn: string; type: string; expect: string } | null> {
  const d: any = await queryOne(`SELECT * FROM ${table('domain')} WHERE id = ?`, [Number(task.did)]);
  if (!d) return null;
  const acct: any = await queryOne(`SELECT * FROM ${table('account')} WHERE id = ?`, [Number(d.aid)]);
  if (!acct) return null;
  const provider: any = getDnsProvider(acct.type, await loadAccountConfig(acct), d.name, d.thirdid);
  if (!provider) return null;

  // 与定时检测共用同一账户的并发额度：拨测不该在云端 API 上再开一条独立通道。
  // 最多翻 3 页（通常一页 500 条足够），找不到就放弃——目标记录在很后面的任务，
  // 说明这条任务的子域名本身很偏，拨不到比乱拨一条更诚实。
  const rows: any[] = [];
  for (let page = 1; page <= 3; page++) {
    const res: any = await withAccountLimit('dns:' + acct.id, () =>
      provider.getDomainRecords(page, 500, null, null, null, null, null, null),
    );
    if (res === false || !Array.isArray(res?.list) || !res.list.length) break;
    rows.push(...res.list);
    if (res.list.length < 500) break;
  }
  if (!rows.length) return null;

  const sub = String(task.sub || '').trim().toLowerCase().replace(/\.+$/, '');
  const want = `${sub ? sub + '.' : ''}${String(d.name).toLowerCase()}`;
  const types = String(task.types || '')
    .split(/[,;，；]/)
    .map((x: string) => x.trim().toUpperCase())
    .filter(Boolean);
  const typeSet = types.length ? new Set(types) : null;

  for (const r of rows) {
    if (!r?.Type || String(r.Status) === '0') continue;
    const name = String(r.Name ?? '').trim();
    const full = (name === '@' || name === '' ? String(d.name) : `${name}.${d.name}`).toLowerCase();
    if (full !== want) continue;
    const t = String(r.Type).toUpperCase();
    if (typeSet && !typeSet.has(t)) continue;
    const value = Array.isArray(r.Value) ? r.Value[0] : r.Value;
    if (value === undefined || value === null || String(value) === '') continue;
    return { fqdn: full, type: t, expect: String(value) };
  }
  return null;
}

/**
 * 一次拨测写三行，同一轮共用一个时间戳（历史按它分组）。
 *
 * at 可显式传入，只为自检能造出「三轮不同时间」——线上永远取当前时间。
 */
export async function recordProbe(taskId: number, run: ProbeRun, at?: string): Promise<string> {
  const stamp = at || fmtDateTime(new Date());
  for (const r of run.rows) {
    await query(
      `INSERT INTO ${table('dns_probe_result')} (task_id, line, rtype, expect, status, value, ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [taskId, r.line, run.type, run.expect, r.state, r.value, r.ms, stamp],
    );
  }
  return stamp;
}

/**
 * 执行一个任务的拨测并落库。
 *
 * 返回原因而不是抛异常：调用方（定时任务）里有别的逻辑要继续跑，
 * 一次拨测失败不该中断整轮检测。
 */
export async function probeTask(task: any): Promise<{ ok: boolean; reason?: string; at?: string }> {
  const target = await pickTarget(task);
  if (!target) return { ok: false, reason: '没有可拨测的记录' };
  const rows = await runProbe(target.fqdn, target.type, target.expect);
  const at = await recordProbe(Number(task.id), { ...target, rows });
  return { ok: true, at };
}

export async function pruneProbeResults(): Promise<void> {
  const before = fmtDateTime(new Date(Date.now() - KEEP_DAYS * 86400_000));
  await query(`DELETE FROM ${table('dns_probe_result')} WHERE created_at < ?`, [before]).catch(() => undefined);
  // 每任务限量：按 task_id 分组删掉超出的最旧行。SQLite 与 MySQL 都不支持
  // 「DELETE ... LIMIT 带子查询同表」的通用写法，所以逐任务取边界 id。
  const heavy: any[] = await query(
    `SELECT task_id, COUNT(*) AS c FROM ${table('dns_probe_result')} GROUP BY task_id HAVING COUNT(*) > ?`,
    [KEEP_ROWS_PER_TASK],
  ).catch(() => []);
  for (const h of heavy) {
    const cut: any = await queryOne(
      `SELECT id FROM ${table('dns_probe_result')} WHERE task_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?`,
      [h.task_id, KEEP_ROWS_PER_TASK],
    ).catch(() => null);
    if (cut?.id) {
      await query(`DELETE FROM ${table('dns_probe_result')} WHERE task_id = ? AND id <= ?`, [h.task_id, cut.id]).catch(() => undefined);
    }
  }
}

/* ---------------------------------- 视图 ---------------------------------- */

export interface ProbeOverviewOut {
  tasks: any[];
  kpi: {
    uptime: number | null;
    agreeRate: number | null;
    abnormalLines: number;
    abnormalTasks: number;
    avgMs: number | null;
    probes24h: number;
    tasks: number;
    activeTasks: number;
    lastRun: string;
    /** 没有任何拨测结果时为 false：前端据此显示「—」而不是 0 */
    hasData: boolean;
  };
  lines: ProbeLineDef[];
  meta: { tookMs: number; cached: boolean };
}

const WORST: Record<string, number> = { timeout: 0, mismatch: 1, unknown: 2, ok: 3, paused: 4 };

function worstState(list: string[]): ProbeState {
  if (!list.length) return 'unknown';
  return (list.slice().sort((a, b) => (WORST[a] ?? 9) - (WORST[b] ?? 9))[0] as ProbeState) || 'unknown';
}

function intervalText(t: any): string {
  if (t.cycle === 'interval') {
    const m = Number(t.interval_min) || 0;
    return m >= 60 ? `每 ${Math.round(m / 60)} 小时` : `每 ${m} 分钟`;
  }
  return `每天 ${String(t.run_time || '00:00').slice(0, 5)}`;
}

/**
 * 把结果行折叠成页面要的形状。
 *
 * 一轮 = 同一时间戳的三行。历史按「轮」画格子，不按「行」：
 * 按行画的话，一格里会出现三条线路混在一起的颜色，看不出这一轮到底好不好。
 */
export async function buildOverview(tasks: any[]): Promise<ProbeOverviewOut> {
  const started = Date.now();
  const ids = tasks.map((t) => Number(t.id)).filter((x) => x > 0).slice(0, 500);
  const since = fmtDateTime(new Date(Date.now() - 24 * 3600_000));
  let rows: any[] = [];
  if (ids.length) {
    rows = await query(
      `SELECT id, task_id, line, rtype, expect, status, value, ms, created_at
         FROM ${table('dns_probe_result')}
        WHERE task_id IN (${ids.map(() => '?').join(',')}) AND created_at >= ?
        ORDER BY id DESC LIMIT 6000`,
      [...ids, since],
    ).catch(() => []);
  }

  // 按 任务 + 时间戳 分组，最新在前
  const byTask = new Map<number, Map<string, any[]>>();
  for (const r of rows) {
    const tid = Number(r.task_id);
    let m = byTask.get(tid);
    if (!m) {
      m = new Map();
      byTask.set(tid, m);
    }
    const at = String(r.created_at);
    const arr = m.get(at);
    if (arr) arr.push(r);
    else m.set(at, [r]);
  }

  const out: any[] = [];
  let allRows = 0;
  let okRows = 0;
  let answered = 0;
  let msSum = 0;
  let msCount = 0;
  let abnormalLines = 0;
  let abnormalTasks = 0;
  let activeTasks = 0;
  let lastRun = '';

  for (const t of tasks) {
    const grouped = byTask.get(Number(t.id)) || new Map<string, any[]>();
    const rounds: { at: string; list: any[] }[] = [...grouped.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([at, list]) => ({ at: String(at), list }));
    const latest = rounds[0];

    const lines = PROBE_LINES.map((def) => {
      const hit = latest?.list.find((r) => r.line === def.key);
      return {
        key: def.key,
        label: def.label,
        region: def.region,
        status: (hit?.status as ProbeState) || ('unknown' as ProbeState),
        value: hit?.value ? String(hit.value) : '',
        ms: Number(hit?.ms || 0),
        ttl: 0,
      };
    });

    const active = Number(t.active) === 1;
    const lineStates = lines.map((l) => l.status);
    let status: ProbeState;
    if (!active) status = 'paused';
    else if (!latest) status = 'unknown';
    else status = worstState(lineStates);

    const mine = rounds.flatMap((r) => r.list);
    const okN = mine.filter((r) => r.status === 'ok').length;
    const uptime = mine.length ? Number(((okN / mine.length) * 100).toFixed(1)) : null;

    if (active) {
      activeTasks++;
      abnormalLines += lines.filter((l) => l.status === 'mismatch' || l.status === 'timeout').length;
      // 未拨测不算「受影响」：它没有结论，既不是好也不是坏。
      // 把它算进来会让「异常线路 0/3 · 1 个任务受影响」这种自相矛盾的组合出现。
      if (status === 'mismatch' || status === 'timeout') abnormalTasks++;
    }
    allRows += mine.length;
    okRows += okN;
    answered += mine.filter((r) => r.status !== 'timeout').length;
    for (const r of latest?.list || []) {
      if (Number(r.ms) > 0 && r.status !== 'timeout') {
        msSum += Number(r.ms);
        msCount++;
      }
    }
    if (latest && latest.at > lastRun) lastRun = latest.at;

    out.push({
      id: Number(t.id),
      name: String(t.name || ''),
      fqdn: `${t.sub ? String(t.sub) + '.' : ''}${String(t.domain_name || '')}`,
      type: String(latest?.list[0]?.rtype || ''),
      expect: String(latest?.list[0]?.expect || ''),
      interval: intervalText(t),
      active: active ? 1 : 0,
      status,
      lines,
      // 最近 24 轮：每轮取最差，倒退着画（左旧右新）
      history: rounds.slice(0, 24).reverse().map((r) => ({
        t: String(r.at).slice(11, 16),
        status: worstState(r.list.map((x) => String(x.status))),
      })),
      uptime: uptime ?? 0,
      lastRun: latest ? String(latest.at) : '',
      nextRun: String(t.next_run || ''),
      domainId: Number(t.did),
    });
  }

  return {
    tasks: out,
    kpi: {
      uptime: allRows ? Number(((okRows / allRows) * 100).toFixed(1)) : null,
      // 一致率只在「答上来的线路」里算：拿超时当分母会把两个不同的问题混成一个数
      agreeRate: answered ? Number(((okRows / answered) * 100).toFixed(1)) : null,
      abnormalLines,
      abnormalTasks,
      avgMs: msCount ? Math.round(msSum / msCount) : null,
      probes24h: Math.round(allRows / PROBE_LINES.length),
      tasks: tasks.length,
      activeTasks,
      lastRun,
      hasData: allRows > 0,
    },
    lines: PROBE_LINES,
    meta: { tookMs: Date.now() - started, cached: false },
  };
}
