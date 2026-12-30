/**
 * 总览首屏（`/dashboard/pulse`）。
 *
 * 这一屏要回答的是「今天该先看什么」，不是把九个模块的数字摆在一起。
 * 所以它不建表、不落副本，全部现算：
 *
 *   告警  ← deriveAlerts（第 63 阶段那套派生，源头是任务/解析/证书/凭据）
 *   任务  ← buildTaskHealth（第 64 阶段的心跳，7 天 × 5 类压成字符）
 *   证书  ← cert_order.expiretime 现算
 *   凭据  ← cred_probe 的失败数
 *   时间线← audit_log + 告警，两条时间轴合成一条
 *
 * 五个模块（事故 / 审批 / 值班 / 行动项 / 变更）目前**没有表**。
 * 这里不编数字：各自返回 `available: false`，前端显示「未接入」而不是 0。
 * 把「没有数据」显示成 0，比显示不出来更糟——运维会以为「今天没有待审批」。
 *
 * 健康分同理：只按真实可算的四项扣分，响应里带 `dims` 和 `basis`，
 * 前端据此说明「基于 4 项」。缺失的维度不参与打分，也不假装满分。
 */

import { query, queryOne, table } from '../../db.js';
import { checkLevel } from '../../auth.js';
import { listVisibleAccounts, visibleDomainCondition } from '../accounts/visibility.js';
import { queryOneDomainNorm } from '../domainNorm.js';
import { buildAlertOverview } from '../alerts/overview.js';
import { buildTaskHealth } from '../tasks/health.js';
import { cdnDomainFilter, listCdnAccountsForUser } from '../cdn/access.js';

function chunkList<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export interface PulseTodo {
  tone: string;
  kind: string;
  title: string;
  meta: string;
  cta: string;
  to: string;
}

export interface PulseEvent {
  atMinAgo: number;
  kind: 'alert' | 'incident' | 'change' | 'task';
  tone: 'danger' | 'warn' | 'info';
  title: string;
  ref: string;
}

export interface PulsePayload {
  generatedAt: string;
  me: { name: string; role: string };
  health: { score: number; level: 'ok' | 'warn' | 'danger'; dims: number; basis: string };
  counts: { domains: number; sites: number; certs: number; accounts: number; tasks: number };
  now: {
    alerts: {
      available: true;
      open: number;
      unacked: number;
      overdue: number;
      /** 最久的一条还在响的告警（可能是状态型，比如证书到期） */
      top: any | null;
      /** 超时列表里最久的那条，只含事件型——结论文案要用它，否则会张冠李戴 */
      overdueTop: any | null;
    };
    tasks: { available: true; total: number; overdue: number; failed: number };
    certs: { available: true; total: number; expiring: number; expired: number };
    credentials: { available: true; total: number; failing: number };
    incidents: { available: false; live: number; top: null };
    approvals: { available: false; pending: number; soonest: null };
    oncall: { available: false; name: string; role: string; endsInMin: number };
    actions: { available: false; overdue: number; open: number };
  };
  timeline: PulseEvent[];
  todos: PulseTodo[];
  activity: { id: number; who: string; what: string; module: string; atMinAgo: number }[];
  /** 还没有数据源的维度，前端据此说明「未接入」 */
  missing: string[];
}

/** 认领时限（分钟）：与告警中心页头那句一致 */
const SLA: Record<string, number> = { critical: 5, major: 15, minor: 60, info: 240 };

function minAgoFromDate(v: any): number | null {
  if (!v) return null;
  const t = new Date(String(v).replace(' ', 'T')).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((Date.now() - t) / 60000));
}

const pad2 = (n: number) => String(n).padStart(2, '0');
function dayStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 角色名：权限等级 → 中文，避免页头出现 "level 2" */
/** checkLevel 的第二个参数是「至少几级」，从高到低判，别写反 */
function roleOf(user: any): string {
  if (checkLevel(user, 2)) return '管理员';
  if (checkLevel(user, 1)) return '运维';
  return '只读';
}

export async function buildPulse(user: any): Promise<PulsePayload> {
  const uid = Number(user?.uid || 0);
  const isAdmin = checkLevel(user, 2);
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

  /* 告警：open = 还站着的（含已认领、静默），unacked = 只算 firing */
  const [overview, health] = await Promise.all([buildAlertOverview(user), buildTaskHealth(user)]);
  const alerts = Array.isArray(overview?.alerts) ? overview.alerts : [];
  const standing = alerts.filter((a: any) => a.state !== 'resolved' && a.state !== 'false');
  const firing = standing.filter((a: any) => a.state === 'firing');
  /*
   * 告警分两类，SLA 只对第一类有意义：
   *   事件型（解析探测失败、凭据被厂商拒绝）——「多久没人认领」是实打实的指标；
   *   状态型（证书到期、域名到期）——源头是「还剩几天」，startMinAgo 是从进入 30 天
   *     提醒窗口算起的，拿 5 分钟认领时限去卡它，等于把「证书还有 28 天到期」
   *     报成「超时 32 天没人管」。
   * 状态型照样进队列、照样能认领，只是不参与 overdue 与扣分。
   * 注意 src 的口径：'task' 是解析探测，'domain' 是**域名到期**（不是解析失败）——这两个容易混。
   */
  const EVENT_SRC = new Set(['task', 'cred']);
  const overdueAlerts = firing.filter(
    (a: any) => EVENT_SRC.has(String(a.src || '')) && Number(a.startMinAgo || 0) > (SLA[a.sev] || 60),
  );
  const byAgoDesc = (a: any, b: any) => Number(b.startMinAgo || 0) - Number(a.startMinAgo || 0);
  const topAlert = firing.slice().sort(byAgoDesc)[0] || null;

  /* 任务：心跳最后一格是今天。m = 该跑没跑，f = 失败 */
  const today = (health?.days?.length || 0) - 1;
  const taskCodes = Object.keys(health?.beats || {});
  let taskOverdue = 0;
  let taskFailed = 0;
  for (const code of taskCodes) {
    /* 状态串在 code 字段里（7 个字符，一个字符一天）；times 是给人看的标签数组，别拿错 */
    const beat = String(health.beats[code]?.code || '');
    if (!beat) continue;
    const last = beat[Math.max(0, today)] || beat.slice(-1);
    if (last === 'm') taskOverdue++;
    else if (last === 'f') taskFailed++;
  }

  /* 计数：与壳层 /dashboard/summary 口径一致。共享账户可见，别人的私有账户不可见；
     普通用户还要按显式授权域名范围过滤，不能因为同名域名跨账户串数据。 */
  const domainScope = await visibleDomainCondition(user, 'D', 'A');
  const cdnFilter = await cdnDomainFilter(user);
  const visibleCertAccounts = isAdmin ? [] : await listVisibleAccounts('cert_account', user, ['id']);
  const certIds = visibleCertAccounts.map((a: any) => Number(a.id)).filter((n: number) => n > 0);
  const credKeys: string[] = [];
  if (!isAdmin) {
    const dnsRows = await listVisibleAccounts('account', user, ['id']);
    const cdnRows = await listCdnAccountsForUser(user, ['id']);
    const certRows = await listVisibleAccounts('cert_account', user, ['id']);
    for (const r of dnsRows) credKeys.push(`dns:${Number(r.id)}`);
    for (const r of cdnRows) credKeys.push(`cdn:${Number(r.id)}`);
    for (const r of certRows) credKeys.push(`cert:${Number(r.id)}`);
  }
  /* 到期判断不用 datetime('now')——那是 SQLite 方言，MySQL 上会直接语法错。
     datetime 字段按 'YYYY-MM-DD HH:mm:ss' 存，字符串比较在两套引擎上都成立。 */
  const nowSql = nowStr;
  const in30d = new Date(Date.now() + 30 * 86400_000).toISOString().replace('T', ' ').slice(0, 19);

  const certParts: number[][] = isAdmin ? [[]] : chunkList(certIds, 400);
  const probeParts: string[][] = isAdmin ? [[]] : chunkList(credKeys, 400);
  const [domains, sites, accounts] = await Promise.all([
    queryOneDomainNorm<{ c: number }>(
      `SELECT COUNT(*) AS c FROM ${table('domain')} D
        LEFT JOIN ${table('account')} A ON D.aid = A.id
        WHERE ${domainScope.sql}`,
      domainScope.params,
    ),
    queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table('cdn_domain')} WHERE ${cdnFilter.sql}`, cdnFilter.params),
    queryOne<{ c: number }>(
      isAdmin
        ? `SELECT COUNT(*) AS c FROM ${table('account')} WHERE visibility = 'shared' OR (visibility = 'private' AND owner_uid = ?)`
        : `SELECT COUNT(*) AS c FROM ${table('account')} WHERE visibility = 'private' AND owner_uid = ?`,
      [uid],
    ),
  ]);
  /* 证书：status=3 是已签发。到期用 expiretime 现算，不另存状态 */
  const certResults = await Promise.all(
    certParts.map((part) => {
      const where = part.length ? `WHERE aid IN (${part.map(() => '?').join(',')})` : isAdmin ? '' : 'WHERE 0 = 1';
      return queryOne<{ total: number; expiring: number; expired: number }>(
        `SELECT
           SUM(CASE WHEN status = 3 THEN 1 ELSE 0 END) AS total,
           SUM(CASE WHEN status = 3 AND expiretime IS NOT NULL AND expiretime > ?
                     AND expiretime <= ? THEN 1 ELSE 0 END) AS expiring,
         SUM(CASE WHEN status = 3 AND expiretime IS NOT NULL AND expiretime <= ? THEN 1 ELSE 0 END) AS expired
         FROM ${table('cert_order')} ${where}`,
        [nowSql, in30d, nowSql, ...part],
      ).catch(() => undefined);
    }),
  );
  /* 凭据：探活失败数。表可能是空的（还没跑过一轮探测），这时 total=0，不是「全都好」 */
  const probeResults = await Promise.all(
    probeParts.map((part) => {
      const where = part.length ? `WHERE cred_key IN (${part.map(() => '?').join(',')})` : isAdmin ? '' : 'WHERE 0 = 1';
      return queryOne<{ total: number; bad: number }>(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS bad FROM ${table('cred_probe')} ${where}`,
        part,
      ).catch(() => undefined);
    }),
  );
  const certs = certResults.reduce<{ total: number; expiring: number; expired: number }>(
    (acc, row) => ({
      total: acc.total + Number(row?.total || 0),
      expiring: acc.expiring + Number(row?.expiring || 0),
      expired: acc.expired + Number(row?.expired || 0),
    }),
    { total: 0, expiring: 0, expired: 0 },
  );
  const probe = probeResults.reduce<{ total: number; bad: number }>(
    (acc, row) => ({
      total: acc.total + Number(row?.total || 0),
      bad: acc.bad + Number(row?.bad || 0),
    }),
    { total: 0, bad: 0 },
  );

  const certTotal = Number(certs?.total || 0);
  const certExpiring = Number(certs?.expiring || 0);
  const certExpired = Number(certs?.expired || 0);
  const probeTotal = Number(probe?.total || 0);
  const probeBad = Number(probe?.bad || 0);
  /* 任务总数以心跳覆盖的任务为准：五类来源里 sctask 只是其一，单查一张表会少算 */
  const taskTotal = taskCodes.length;

  /* 时间线：告警 + 审计，两条时间轴合成一条 24 小时的 */
  const timeline: PulseEvent[] = [];
  for (const a of standing) {
    const ago = Number(a.startMinAgo || 0);
    if (ago > 1440) continue;
    timeline.push({
      atMinAgo: ago,
      kind: 'alert',
      tone: a.sev === 'critical' ? 'danger' : a.sev === 'major' ? 'warn' : 'info',
      title: String(a.title || ''),
      ref: '/v2/alerts',
    });
  }

  const since = new Date(Date.now() - 86400_000);
  const logs = await query<any>(
    `SELECT id, username, summary, module, addtime FROM ${table('audit_log')}
      WHERE addtime >= ? ${isAdmin ? '' : 'AND uid = ?'}
      ORDER BY id DESC LIMIT 40`,
    isAdmin ? [dayStr(since) + ' 00:00:00'] : [dayStr(since) + ' 00:00:00', uid],
  ).catch(() => []);

  const activity = logs.slice(0, 6).map((l: any) => ({
    id: Number(l.id || 0),
    who: String(l.username || ''),
    what: String(l.summary || ''),
    module: String(l.module || ''),
    atMinAgo: minAgoFromDate(l.addtime) ?? 0,
  }));

  for (const l of logs) {
    const ago = minAgoFromDate(l.addtime);
    if (ago === null || ago > 1440) continue;
    timeline.push({
      atMinAgo: ago,
      kind: 'change',
      tone: 'info',
      title: String(l.summary || l.module || ''),
      ref: '/v2/audit',
    });
  }
  timeline.sort((a, b) => a.atMinAgo - b.atMinAgo);

  /* 待办：只从「点进去真能处理」的地方派生。
     mock 里那条「去批准」指向审批页——那页还没有真实数据，点进去是空的，所以不做。 */
  const todos: PulseTodo[] = [];
  if (overdueAlerts.length) {
    const a: any = overdueAlerts[0];
    todos.push({
      tone: 'danger',
      kind: '告警',
      title: String(a.title || ''),
      meta: `已响 ${a.startMinAgo} 分钟，超过 ${SLA[a.sev] || 60} 分钟认领时限`,
      cta: '现在认领',
      to: '/v2/alerts',
    });
  }
  if (certExpired > 0) {
    todos.push({
      tone: 'danger',
      kind: '证书',
      title: `${certExpired} 张证书已经过期`,
      meta: '过期后 https 直接不可用，续期入口在证书页',
      cta: '去续期',
      to: '/v2/certificates',
    });
  } else if (certExpiring > 0) {
    todos.push({
      tone: 'warn',
      kind: '证书',
      title: `${certExpiring} 张证书 30 天内到期`,
      meta: '自动续期失败时不会自己好，先看一眼是谁没续上',
      cta: '去看证书',
      to: '/v2/certificates',
    });
  }
  if (probeBad > 0) {
    todos.push({
      tone: 'warn',
      kind: '凭据',
      title: `${probeBad} 把凭据探测不通过`,
      meta: '厂商那边认不认这把钥匙，和「本地能解密」是两件事',
      cta: '去看凭据',
      to: '/v2/providers',
    });
  }
  if (taskOverdue > 0 || taskFailed > 0) {
    todos.push({
      tone: taskFailed > 0 ? 'warn' : 'info',
      kind: '任务',
      title: taskFailed > 0 ? `${taskFailed} 个任务今天执行失败` : `${taskOverdue} 个任务今天该跑没跑`,
      meta: `共 ${taskTotal} 个任务，心跳最后一格就是今天`,
      cta: '看任务',
      to: '/v2/tasks',
    });
  }

  /* 健康分：只按能算的四项扣。缺的维度不参与，也不假装满分 */
  let score =
    100 -
    overdueAlerts.length * 6 -
    Math.max(0, firing.length - overdueAlerts.length) * 3 -
    taskOverdue * 4 -
    taskFailed * 5 -
    certExpired * 8 -
    certExpiring * 2 -
    probeBad * 5;
  score = Math.max(40, Math.min(100, Math.round(score)));

  return {
    generatedAt: nowStr,
    me: { name: String(user?.username || '未知'), role: roleOf(user) },
    health: {
      score,
      level: score >= 90 ? 'ok' : score >= 75 ? 'warn' : 'danger',
      dims: 4,
      basis: '告警、任务、证书、凭据四项实算；事故与审批还没有表，不参与打分',
    },
    counts: {
      domains: Number(domains?.c || 0),
      sites: Number(sites?.c || 0),
      certs: certTotal,
      accounts: Number(accounts?.c || 0),
      tasks: taskTotal,
    },
    now: {
      alerts: {
        available: true,
        open: standing.length,
        unacked: firing.length,
        overdue: overdueAlerts.length,
        top: topAlert
          ? {
              title: String(topAlert.title || ''),
              sev: String(topAlert.sev || ''),
              startMinAgo: Number(topAlert.startMinAgo || 0),
            }
          : null,
        overdueTop: overdueAlerts.length
          ? {
              title: String(overdueAlerts.slice().sort(byAgoDesc)[0].title || ''),
              sev: String(overdueAlerts.slice().sort(byAgoDesc)[0].sev || ''),
              startMinAgo: Number(overdueAlerts.slice().sort(byAgoDesc)[0].startMinAgo || 0),
            }
          : null,
      },
      tasks: { available: true, total: taskTotal, overdue: taskOverdue, failed: taskFailed },
      certs: { available: true, total: certTotal, expiring: certExpiring, expired: certExpired },
      credentials: { available: true, total: probeTotal, failing: probeBad },
      incidents: { available: false, live: 0, top: null },
      approvals: { available: false, pending: 0, soonest: null },
      oncall: { available: false, name: '', role: '', endsInMin: 0 },
      actions: { available: false, overdue: 0, open: 0 },
    },
    timeline: timeline.slice(0, 14),
    todos: todos.slice(0, 4),
    activity,
    missing: ['incidents', 'approvals', 'oncall', 'actions', 'changes'],
  };
}
