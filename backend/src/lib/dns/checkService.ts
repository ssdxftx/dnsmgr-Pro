import { query, queryOne, table } from '../../db.js';
import { getDnsProvider } from './factory.js';
import { localResolve, recordValueMatches } from './localResolve.js';
import { detectCloudflareProxy } from './cloudflare.js';
import { matchPermission, permissionMatchesDomain } from '../../auth.js';
import { getEffectivePermissions } from '../accounts/visibility.js';
import { configGet } from '../../config.js';
import { sendMail } from '../monitor/msgNotice.js';
import { calcDailyNextRun, fmtDateTime, mapPool } from '../util.js';
import { withAccountLimit } from '../hostLimit.js';
import { recordRun } from '../tasks/dayLog.js';
import { probeTask } from './probe.js';

import { loadAccountConfig } from '../accounts/taskConfig.js';

// 告警邮件 HTML 转义，避免记录名/值注入标记
function esc(v: any): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface CheckIssue {
  name: string;
  type: string;
  value: string;
  status: 'not_found' | 'mismatch';
  actual: string[];
}

export interface CheckProxied {
  name: string;
  type: string;
  value: string;
  actual: string[];
}

/** 拉取某域名全部记录（分页）；返回 error 时不得把空列表当成“检测通过” */
async function fetchAllRecords(provider: any): Promise<{ list: any[]; error?: string }> {
  let list: any[] = [];
  let pageSize = 500;
  let prevPageSig = '';
  const sigOf = (x: any) => [x?.RecordId ?? '', x?.Name ?? '', x?.Type ?? '', Array.isArray(x?.Value) ? x.Value.join(',') : x?.Value ?? ''].join('|');
  // 10 页会在小页厂商（如京东云 99 条/页）下截断到 990 条；放宽到 200 页并优先用 total 终止。
  for (let page = 1; page <= 200; page++) {
    const res = await provider.getDomainRecords(page, 500, null, null, null, null, null, null);
    if (res === false) return { list, error: provider.getError?.() || '云端解析记录获取失败' };
    if (!res.list || !res.list.length) break;
    // 部分厂商忽略分页参数，每次都返回同一份全量列表；页签名一致即视为没有下一页，
    // 否则会把记录重复拼接 10 次，导致告警数量与外部 DNS 调用被放大。
    const pageSig = JSON.stringify([res.list.length, sigOf(res.list[0]), sigOf(res.list[res.list.length - 1])]);
    if (page > 1 && pageSig === prevPageSig) break;
    prevPageSig = pageSig;
    for (const row of res.list) list.push(row);
    const total = Number((res as any).total);
    if (Number.isFinite(total) && total > 0 && list.length >= total) break;
    if (page === 1) pageSize = res.list.length;
    if (res.list.length < pageSize) break;
  }
  return { list };
}

// 同一域名在多个检测任务/子域名列表之间共享 45 秒记录快照，避免每轮重复拉整个 Zone。
const RECORDS_TTL_MS = 45_000;
const recordsCache = new Map<number, { at: number; list: any[] }>();

async function fetchDomainRecords(did: number, provider: any): Promise<{ list: any[]; error?: string }> {
  const hit = recordsCache.get(did);
  if (hit && Date.now() - hit.at < RECORDS_TTL_MS) return { list: hit.list };
  const res = await fetchAllRecords(provider);
  if (!res.error) {
    recordsCache.set(did, { at: Date.now(), list: res.list });
    if (recordsCache.size > 500) {
      const stale = Date.now() - RECORDS_TTL_MS;
      for (const [key, value] of recordsCache) {
        if (value.at < stale) recordsCache.delete(key);
      }
    }
  }
  return res;
}

/** 某域名的可选检测子域名（记录中的非 @ 子域名前缀） */
export async function listSubDomains(did: number): Promise<string[]> {
  const d: any = await queryOne(`SELECT * FROM ${table('domain')} WHERE id = ?`, [did]);
  if (!d) return [];
  const acct: any = await queryOne(`SELECT * FROM ${table('account')} WHERE id = ?`, [d.aid]);
  if (!acct) return [];
  const provider: any = getDnsProvider(acct.type, await loadAccountConfig(acct), d.name, d.thirdid);
  if (!provider) return [];
  const { list } = await withAccountLimit('dns:' + acct.id, () => fetchDomainRecords(did, provider));
  const subs = new Set<string>();
  for (const r of list) {
    const name = String(r.Name ?? '').trim();
    if (!name || name === '@' || name.startsWith('*')) continue;
    subs.add(name.toLowerCase().replace(/\.+$/, ''));
  }
  return [...subs].sort();
}

/** 本地检测某域名记录，返回异常项 */
export async function checkDomainRecords(
  did: number,
  types?: string[],
  uid?: number,
  sub?: string | null,
): Promise<{ total: number; issues: CheckIssue[]; proxied: CheckProxied[]; error?: string }> {
  const d: any = await queryOne(`SELECT * FROM ${table('domain')} WHERE id = ?`, [did]);
  if (!d) return { total: 0, issues: [], proxied: [], error: '域名不存在' };
  const acct: any = await queryOne(`SELECT * FROM ${table('account')} WHERE id = ?`, [d.aid]);
  if (!acct) return { total: 0, issues: [], proxied: [], error: '账户不存在' };
  const provider: any = getDnsProvider(acct.type, await loadAccountConfig(acct), d.name, d.thirdid);
  if (!provider) return { total: 0, issues: [], proxied: [], error: '该厂商暂未支持' };

  // 权限范围：未传 uid / uid=0（旧库历史任务）视为管理员，否则按用户是否为管理员/是否开启检测整个域名决定
  let scopeAdmin = true;
  let userRow: any = null;
  let perms: any[] = [];
  if (uid != null) {
    userRow = await queryOne(`SELECT id, level, check_whole FROM ${table('user')} WHERE id = ?`, [uid]);
    // uid=0 或用户已被删除时没有可用的权限主体；这类历史任务按站点级处理，
    // 否则会得到空权限集合并静默跳过所有记录。
    const isAdmin = !userRow || Number(uid) === 0 || Number(userRow.level ?? 0) >= 2;
    if (isAdmin) {
      scopeAdmin = true;
    } else {
      perms = await getEffectivePermissions({ uid: Number(uid), level: Number(userRow?.level || 0) });
      // check_whole 只是开关，不能替代授权：只有该用户确实被授予了整域名（sub 为空）时
      // 才允许检测整个 Zone，否则仅有 www 授权的用户会读到其他子域名的记录。
      const wholeGrant = perms.some((p: any) => permissionMatchesDomain(p, d.name, d) && !p.sub);
      scopeAdmin = Number(userRow?.check_whole ?? 0) === 1 && wholeGrant;
    }
  }

  const fetched = await withAccountLimit('dns:' + acct.id, () => fetchDomainRecords(did, provider));
  if (fetched.error) return { total: 0, issues: [], proxied: [], error: fetched.error };
  const list = fetched.list;

  const subNorm = sub ? String(sub).trim().toLowerCase().replace(/\.+$/, '') : '';
  // 检测目标域名集合：普通用户未选子域名时为其所有接入域名，否则为指定子域名
  let targets: string[] = [];
  if (scopeAdmin) {
    if (subNorm) targets = [`${subNorm}.${d.name}`.toLowerCase()];
    else targets = [];
  } else {
    const access = perms
      .filter((p) => permissionMatchesDomain(p, d.name, d))
      .map((p) => (p.sub ? `${p.sub}.${d.name}` : d.name).toLowerCase());
    if (subNorm) {
      // 不能只信任任务里保存的 sub：导入/历史任务可能带着越权子域名。
      // 只读权限允许检测，但必须落在当前用户的授权范围内。
      const m = matchPermission(perms, d.name, subNorm, d);
      targets = m >= 0 ? [`${subNorm}.${d.name}`.toLowerCase()] : [];
    } else {
      targets = access;
    }
  }
  const wholeDomain = scopeAdmin && !subNorm;

  const typeSet = types && types.length ? new Set(types) : null;
  const issues: CheckIssue[] = [];
  const proxied: CheckProxied[] = [];
  const targetsToCheck: { name: any; type: any; value: any; fullDomain: string }[] = [];
  for (const r of list) {
    if (typeSet && !typeSet.has(r.Type)) continue;
    if (String(r.Status) === '0') continue;
    const value = Array.isArray(r.Value) ? r.Value[0] : r.Value;
    if (value === undefined || value === null || value === '') continue;
    const fullDomain = (r.Name === '@' ? d.name : `${r.Name}.${d.name}`).toLowerCase();
    // 校验层级：管理员未选子域名→整个域名；否则目标域名的严格子域名（比目标多至少一层）
    if (!wholeDomain && !targets.some((t) => fullDomain === t || fullDomain.endsWith('.' + t))) continue;
    targetsToCheck.push({ name: r.Name, type: r.Type, value, fullDomain });
  }

  // 同一任务内同名同类型记录只解析一次：通配符、根域和同名多值记录此前会重复解析。
  const resolveCache = new Map<string, Promise<string[]>>();
  const resolveOnce = (domain: string, type: string): Promise<string[]> => {
    const key = `${domain}|${String(type || '').toUpperCase()}`;
    let task = resolveCache.get(key);
    if (!task) {
      task = localResolve(domain, type);
      resolveCache.set(key, task);
    }
    return task;
  };

  // 受限并发解析：每条记录解析失败会退化到 DoH（最长 6s），串行在 N 大时可达数秒
  const CONCURRENCY = 10;
  let cursor = 0;
  const worker = async () => {
    while (cursor < targetsToCheck.length) {
      const c = targetsToCheck[cursor++];
      const actual = await resolveOnce(c.fullDomain, c.type);
      if (actual.length && recordValueMatches(String(c.value), actual)) continue;
      const cf = await detectCloudflareProxy(c.fullDomain, c.type, actual, resolveOnce);
      if (cf.proxied) {
        proxied.push({ name: c.name, type: c.type, value: String(c.value), actual: cf.actual });
        continue;
      }
      if (!actual.length) {
        issues.push({ name: c.name, type: c.type, value: String(c.value), status: 'not_found', actual: [] });
      } else {
        issues.push({ name: c.name, type: c.type, value: String(c.value), status: 'mismatch', actual });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targetsToCheck.length) }, () => worker()));
  return { total: targetsToCheck.length, issues, proxied };
}

/** 根据任务配置计算下一次执行时间 */
export function calcNextRun(cycle: string, intervalMin: number, runTime: string | null): Date {
  const now = new Date();
  if (cycle === 'interval' && intervalMin > 0) {
    return new Date(now.getTime() + intervalMin * 60000);
  }
  return calcDailyNextRun(runTime, now);
}

function splitTypes(s: string | null): string[] | undefined {
  const arr = String(s || '').split(/[,;，；]/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  return arr.length ? arr : undefined;
}

const DNSCHECK_BATCH = Math.max(1, Math.min(500, Number(process.env.DNSMGR_DNSCHECK_BATCH || 50) || 50));
const DNSCHECK_CONCURRENCY = Math.max(1, Math.min(20, Number(process.env.DNSMGR_DNSCHECK_CONCURRENCY || 4) || 4));

/** 调度器入口：执行到期检测任务，发现劫持发邮件提醒 */
export async function executeCheckTasks(): Promise<number> {
  const rows: any[] = await query(
    `SELECT * FROM ${table('dns_check_task')} WHERE active = 1 AND (next_run IS NULL OR next_run <= NOW()) ORDER BY next_run ASC, id ASC LIMIT ${DNSCHECK_BATCH}`,
  );
  let run = 0;
  // 到期任务有界并发：单个任务内部已经限制了本地解析并发，任务之间再串行会让整轮周期很长。
  await mapPool(rows, DNSCHECK_CONCURRENCY, async (t) => {
    const next = calcNextRun(t.cycle, t.interval_min, t.run_time);
    // 原子领取：仅当任务仍处于到期状态时才更新成功，避免并发调度重复执行
    const claim: any = await query(
      `UPDATE ${table('dns_check_task')} SET last_run = NOW(), next_run = ? WHERE id = ? AND active = 1 AND (next_run IS NULL OR next_run <= NOW())`,
      [fmtDateTime(next), t.id],
    );
    if (!claim || !claim.affectedRows) return;
    // 逐条隔离：单个域名检测/通知异常不应中断其余任务（next_run 已推进，异常不隔离会静默漏掉整轮）
    try {
      const { issues, error } = await checkDomainRecords(t.did, splitTypes(t.types), t.uid, t.sub);
      if (error) {
        // 云端记录拉取失败（401/403/429/超时等）必须显式落库失败状态，
        // 不能把空列表当成“检测通过”。
        await query(
          `UPDATE ${table('dns_check_task')} SET last_status = ?, issue_count = 0 WHERE id = ?`,
          [-1, t.id],
        );
        console.error('[dnscheck] 任务 ' + t.id + ' 云端解析获取失败:', error);
        await recordRun('check', Number(t.id), 'f', String(error));
        run++;
        return;
      }
      // 结果落库，供前端展示真实异常数（此前只发邮件，页面无从得知）
      const issueCount = issues ? issues.length : 0;
      await query(
        `UPDATE ${table('dns_check_task')} SET last_status = ?, issue_count = ? WHERE id = ?`,
        [issueCount ? 1 : 0, issueCount, t.id],
      );
      if (issues && issues.length) {
        await notifyHijack(t, issues);
      }
      /* 有异常但检测本身跑完了：记「部分成功」。它不是失败——检测是好的，
         是解析结果不对，把两者混成 'f' 会让「今天有几次没跑起来」这个数虚高。 */
      await recordRun('check', Number(t.id), issueCount ? 'p' : 's', issueCount ? `${issueCount} 条异常` : '');
      /* 顺带记一轮多出口拨测：可用性页的 24 小时历史靠这里自然累积。
         不 await 到抛错——拨测只是「多看一眼」，它失败不该把这一轮检测标成失败。 */
      await probeTask(t).catch((e: any) => console.error('[dnscheck] 任务 ' + t.id + ' 拨测失败:', e?.message || e));
      run++;
    } catch (e: any) {
      console.error('[dnscheck] 任务 ' + t.id + ' 执行失败:', e?.message || e);
      await recordRun('check', Number(t.id), 'f', e?.message || String(e));
    }
  });
  return run;
}

async function notifyHijack(task: any, issues: CheckIssue[]): Promise<void> {
  const d: any = await queryOne(`SELECT name FROM ${table('domain')} WHERE id = ?`, [task.did]);
  const domain = d?.name || '';
  let to = String(task.notice_email || '').trim() || (await configGet('mail_recv')) || (await configGet('mail_name')) || '';
  // 普通用户的任务只允许发到其账号邮箱，防止历史任务保留任意收件地址
  const owner: any = await queryOne(`SELECT email, level FROM ${table('user')} WHERE id = ?`, [task.uid]);
  if (Number(owner?.level || 0) < 2) {
    to = String(owner?.email || '').trim();
  }
  if (!to) return;
  const title = `【DNS劫持告警】域名 ${domain} 部分解析记录异常`;
  let content = `尊敬的用户，您好：<br/>检测到域名 <b>${esc(domain)}</b> 的以下解析记录与本地解析结果不一致，可能存在 DNS 劫持：<br/><br/>`;
  content += `<table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse"><tr><th>主机记录</th><th>类型</th><th>期望值</th><th>本地解析值</th><th>状态</th></tr>`;
  for (const it of issues) {
    const status = it.status === 'not_found' ? '未查询到' : '不匹配';
    const actual = (it.actual || []).map(esc).join('<br/>') || '-';
    content += `<tr><td>${esc(it.name)}</td><td>${esc(it.type)}</td><td>${esc(it.value)}</td><td>${actual}</td><td><font color="red">${status}</font></td></tr>`;
  }
  content += `</table><br/><font color="grey">聚合DNS管理系统</font><br/><font color="grey">${fmtDateTime()}</font>`;
  await sendMail(to, title, content);
}