import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel, matchPermission, permissionMatchesDomain } from '../auth.js';
import { checkDomainRecords, calcNextRun, listSubDomains } from '../lib/dns/checkService.js';
import { fmtDateTime, escapeLike, parseRunTime } from '../lib/util.js';
import { hitRateLimit } from '../lib/rateLimit.js';
import { withDistributedLock } from '../lib/scheduler/distLock.js';
import { getEffectivePermissions } from '../lib/accounts/visibility.js';
import { buildOverview, probeTask, pruneProbeResults } from '../lib/dns/probe.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const MIN_INTERVAL_MIN = 5;
const MAX_TASKS_PER_USER = 50;

/** 校验告警邮箱：普通用户只能填写自己的邮箱，避免借系统邮件服务向任意地址发信 */
function noticeEmailErr(user: any, raw: any): string | null {
  const email = String(raw ?? '').trim();
  if (email === '') return null;
  if (email.length > 254 || !EMAIL_RE.test(email)) return '告警邮箱格式不正确';
  if (checkLevel(user, 2)) return null;
  const own = String(user.email || '').trim().toLowerCase();
  if (!own) return '请先在个人资料中设置邮箱，或留空使用系统通知邮箱';
  if (email.toLowerCase() !== own) return '普通用户只能将告警发送到自己的邮箱';
  return null;
}

export default async function dnsCheckRoutes(app: FastifyInstance) {
  const auth = authenticate(app);

  // 任务列表：管理员看全部，普通用户只看自己的
  app.get('/api/dns-check/tasks', auth, async (req: any) => {
    const data = await loadVisibleTasks(req.user);
    return { code: 0, data };
  });

  /**
   * 可用性页的数据：每个任务最近一轮的三条线路 + 24 小时历史 + 汇总。
   *
   * 只有任务本身没有结果时，页面显示「未拨测」而不是「正常」：
   * 一个从没拨过的任务，和一条三条线路都通的记录，是两件事。
   */
  app.get('/api/dns-check/probe', auth, async (req: any) => {
    const tasks = await loadVisibleTasks(req.user);
    const data = await buildOverview(tasks);
    return { code: 0, data };
  });

  /**
   * 立即拨测：三个递归解析器各问一遍，写历史，返回这一个任务的最新视图。
   *
   * 与 /run 的分工：/run 跑的是「整域全量记录比对」（决定告警，可能几十次解析），
   * 这里是「一条代表记录 × 三条线路」（决定可用性趋势，固定三次解析）。
   * 前者慢、按周期跑；后者快、可以随手点。
   */
  app.post('/api/dns-check/tasks/:id/probe', auth, async (req: any) => {
    const id = Number(req.params.id);
    const row: any = await queryOne(
      `SELECT T.*, D.name AS domain_name
         FROM ${table('dns_check_task')} T
         LEFT JOIN ${table('domain')} D ON T.did = D.id
        WHERE T.id = ?`,
      [id],
    );
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!checkLevel(req.user, 2) && Number(row.uid) !== req.user.uid) return { code: -1, msg: '无权限' };
    if (!(await canAccessDomain(req.user, Number(row.did)))) return { code: -1, msg: '无权限拨测该域名' };
    // 比 /run 宽松：这里是三条 DNS 查询，不是全量比对；「全部拨测」会逐个调这条，
    // 限太死会让按钮在第二个任务上就失败。
    if (!hitRateLimit(`dnsprobe:${req.user.uid}`, 60, 10 * 60_000)) {
      return { code: -1, msg: '拨测过于频繁，请稍后再试' };
    }
    const r = await probeTask(row);
    if (!r.ok) return { code: -1, msg: r.reason || '拨测失败：没有可拨测的记录' };
    await pruneProbeResults();
    const overview = await buildOverview([row]);
    return { code: 0, msg: '拨测完成', data: overview.tasks[0] };
  });

  // 普通用户可选的域名（其授权范围内的域名）
  app.get('/api/dns-check/domains', auth, async (req: any) => {
    const kw = String(req.query?.kw ?? '').trim();
    if (checkLevel(req.user, 2)) {
      const where = kw ? " AND D.name LIKE ? ESCAPE '!'" : '';
      const params = kw ? ['%' + escapeLike(kw) + '%'] : [];
      const rows = await query(
        `SELECT D.id, D.name FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id
          WHERE (A.visibility IS NULL OR A.visibility <> 'private' OR A.owner_uid = ?)${where} ORDER BY D.id DESC LIMIT 2000`,
        [Number(req.user.uid), ...params],
      );
      return { code: 0, data: rows };
    }
    const perms = await getEffectivePermissions(req.user);
    const names = new Set<string>();
    const ids = new Set<number>();
    const aidNames: { aid: number; name: string }[] = [];
    for (const p of perms) {
      const name = String(p.domain || '');
      if (!name) continue;
      const hasAid = p.aid !== undefined && p.aid !== null;
      const hasDomainId = p.domainId !== undefined && p.domainId !== null;
      if (!hasAid && !hasDomainId) {
        names.add(name);
        continue;
      }
      const did = Number(p.domainId);
      if (hasDomainId && Number.isInteger(did) && did > 0) ids.add(did);
      else if (hasAid) aidNames.push({ aid: Number(p.aid), name });
    }
    const conds: string[] = [];
    const args: any[] = [];
    if (names.size) {
      conds.push(`D.name IN (${[...names].map(() => '?').join(',')})`);
      args.push(...names);
    }
    if (ids.size) {
      conds.push(`D.id IN (${[...ids].map(() => '?').join(',')})`);
      args.push(...ids);
    }
    for (const x of aidNames) {
      conds.push('(D.aid = ? AND D.name = ?)');
      args.push(x.aid, x.name);
    }
    if (!conds.length) return { code: 0, data: [] };
    const rows: any[] = await query(
      `SELECT D.id, D.name FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id
        WHERE (${conds.join(' OR ')}) AND (A.visibility IS NULL OR A.visibility <> 'private' OR A.owner_uid = ?) ORDER BY D.id DESC`,
      [...args, Number(req.user.uid)],
    );
    return { code: 0, data: rows };
  });

  // 某域名的可选检测子域名：管理员返回记录中的子域名前缀，普通用户返回其接入子域名
  app.get('/api/dns-check/domains/:id/subs', auth, async (req: any) => {
    const did = Number(req.params.id);
    if (!did) return { code: -1, msg: '参数错误' };
    const d: any = await queryOne(
      `SELECT D.id, D.aid, D.name, A.visibility, A.owner_uid FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id WHERE D.id = ?`,
      [did],
    );
    if (!d || (d.visibility === 'private' && Number(d.owner_uid) !== Number(req.user.uid))) return { code: 0, data: [] };
    if (checkLevel(req.user, 2)) {
      const subs = await listSubDomains(did);
      return { code: 0, data: subs };
    }
    const perms = await getEffectivePermissions(req.user);
    const subs = perms
      .filter((p) => permissionMatchesDomain(p, d.name, d) && p.sub)
      .map((p) => String(p.sub).toLowerCase().replace(/\.+$/, ''));
    return { code: 0, data: [...new Set(subs)] };
  });

  app.post('/api/dns-check/tasks', auth, async (req: any) => {
    const b = req.body || {};
    const did = Number(b.did) || 0;
    if (!did) return { code: -1, msg: '请选择域名' };
    if (!(await canAccessDomain(req.user, did))) return { code: -1, msg: '无权限检测该域名' };
    const sub = String(b.sub || '').trim() || null;
    if (sub && !(await canAccessSub(req.user, did, sub))) return { code: -1, msg: '无权限检测该子域名' };
    const noticeErr = noticeEmailErr(req.user, b.notice_email);
    if (noticeErr) return { code: -1, msg: noticeErr };
    const cycle = b.cycle === 'interval' ? 'interval' : 'daily';
    const intervalMin = b.cycle === 'interval' ? Math.max(MIN_INTERVAL_MIN, Number(b.interval_min) || 0) : 0;
    const runTime = cycle === 'daily' ? String(b.run_time || '00:00') : null;
    if (!checkLevel(req.user, 2)) {
      const count = Number((await queryOne(`SELECT COUNT(*) AS c FROM ${table('dns_check_task')} WHERE uid = ?`, [req.user.uid]))?.c || 0);
      if (count >= MAX_TASKS_PER_USER) return { code: -1, msg: `最多创建 ${MAX_TASKS_PER_USER} 个检测任务` };
    }
    const nextRun = fmtDateTime(calcNextRun(cycle, intervalMin, runTime));
    const id: number = await query(
      `INSERT INTO ${table('dns_check_task')} (name, did, uid, sub, types, cycle, interval_min, run_time, notice_email, active, next_run, addtime) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [String(b.name || ''), did, req.user.uid, sub, String(b.types || ''), cycle, intervalMin, runTime, String(b.notice_email || ''), b.active == 0 ? 0 : 1, nextRun],
    ).then((r: any) => r.insertId || 0);
    return { code: 0, msg: '创建成功', data: id };
  });

  app.put('/api/dns-check/tasks/:id', auth, async (req: any) => {
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT * FROM ${table('dns_check_task')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!checkLevel(req.user, 2) && Number(row.uid) !== req.user.uid) return { code: -1, msg: '无权限' };
    // 管理员也必须校验任务原域名的可见性，避免改写他人私有账户下的检测任务
    if (!(await canAccessDomain(req.user, Number(row.did)))) return { code: -1, msg: '无权限检测该域名' };
    const b = req.body || {};
    const did = Number(b.did) || 0;
    if (!did) return { code: -1, msg: '请选择域名' };
    if (!(await canAccessDomain(req.user, did))) return { code: -1, msg: '无权限检测该域名' };
    const sub = String(b.sub || '').trim() || null;
    if (sub && !(await canAccessSub(req.user, did, sub))) return { code: -1, msg: '无权限检测该子域名' };
    const noticeErr = noticeEmailErr(req.user, b.notice_email);
    if (noticeErr) return { code: -1, msg: noticeErr };
    const cycle = b.cycle === 'interval' ? 'interval' : 'daily';
    const intervalMin = b.cycle === 'interval' ? Math.max(MIN_INTERVAL_MIN, Number(b.interval_min) || 0) : 0;
    const runTime = cycle === 'daily' ? String(b.run_time || '00:00') : null;
    const active = b.active == 0 ? 0 : 1;
    if (cycle === 'daily' && !parseRunTime(runTime).valid) return { code: -1, msg: '执行时间格式不正确，应为 HH:mm' };
    // 修改周期/时间或重新启用后必须重算 next_run，否则会沿用旧时间点（甚至立即触发一次）
    const nextRun = active ? fmtDateTime(calcNextRun(cycle, intervalMin, runTime)) : row.next_run;
    await query(
      `UPDATE ${table('dns_check_task')} SET name = ?, did = ?, sub = ?, types = ?, cycle = ?, interval_min = ?, run_time = ?, notice_email = ?, active = ?, next_run = ? WHERE id = ?`,
      [String(b.name || ''), did, sub, String(b.types || ''), cycle, intervalMin, runTime, String(b.notice_email || ''), active, nextRun, id],
    );
    return { code: 0, msg: '保存成功' };
  });

  app.post('/api/dns-check/tasks/:id/toggle', auth, async (req: any) => {
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT uid, did, cycle, interval_min, run_time FROM ${table('dns_check_task')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!checkLevel(req.user, 2) && Number(row.uid) !== req.user.uid) return { code: -1, msg: '无权限' };
    if (!(await canAccessDomain(req.user, Number(row.did)))) return { code: -1, msg: '无权限操作该域名的私有账户任务' };
    const active = (req.body || {}).active == 1 ? 1 : 0;
    // 重新启用时重算 next_run：停用超过一个周期的任务不应在启用瞬间立即执行
    if (active) {
      const nextRun = fmtDateTime(calcNextRun(row.cycle, row.interval_min, row.run_time));
      await query(`UPDATE ${table('dns_check_task')} SET active = 1, next_run = ? WHERE id = ?`, [nextRun, id]);
    } else {
      await query(`UPDATE ${table('dns_check_task')} SET active = 0 WHERE id = ?`, [id]);
    }
    return { code: 0, msg: active ? '已启用' : '已停用' };
  });

  app.post('/api/dns-check/tasks/:id/run', auth, async (req: any) => {
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT * FROM ${table('dns_check_task')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!checkLevel(req.user, 2) && Number(row.uid) !== req.user.uid) return { code: -1, msg: '无权限' };
    if (!(await canAccessDomain(req.user, Number(row.did)))) return { code: -1, msg: '无权限检测该域名' };
    if (!hitRateLimit(`dnscheck:${req.user.uid}`, 6, 10 * 60_000)) {
      return { code: -1, msg: '检测执行过于频繁，请稍后再试' };
    }
    let result: any = null;
    const locked = await withDistributedLock('dnsmgr:dnscheck', async () => {
      const types = String(row.types || '').split(/[,;，；]/).map((x: string) => x.trim().toUpperCase()).filter(Boolean);
      result = await checkDomainRecords(row.did, types.length ? types : undefined, row.uid, row.sub);
      const next = fmtDateTime(calcNextRun(row.cycle, row.interval_min, row.run_time));
      const issueCount = result.issues ? result.issues.length : 0;
      const status = result.error ? -1 : issueCount ? 1 : 0;
      await query(
        `UPDATE ${table('dns_check_task')} SET last_run = NOW(), next_run = ?, last_status = ?, issue_count = ? WHERE id = ?`,
        [next, status, issueCount, id],
      );
    });
    if (!locked) return { code: -1, msg: '自动检测任务正在执行，请稍后再试' };
    return { code: 0, ...result };
  });

  app.delete('/api/dns-check/tasks/:id', auth, async (req: any) => {
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT uid, did FROM ${table('dns_check_task')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!checkLevel(req.user, 2) && Number(row.uid) !== req.user.uid) return { code: -1, msg: '无权限' };
    if (!(await canAccessDomain(req.user, Number(row.did)))) return { code: -1, msg: '无权限操作该域名的私有账户任务' };
    await query(`DELETE FROM ${table('dns_check_task')} WHERE id = ?`, [id]);
    return { code: 0, msg: '删除成功' };
  });
}

/** 当前用户能看到的检测任务（管理员看全部，但他人私有账户下的任务仍然排除） */
async function loadVisibleTasks(user: any): Promise<any[]> {
  const isAdmin = checkLevel(user, 2);
  // JOIN 域名表取名称，替代「另查前 2000 条域名做映射」（后者在域名超 2000 时任务行 domain_name 为空）。
  // 私有 DNS 账户的任务只对所有者可见，管理员也不能通过任务列表读取他人私有域名信息。
  const scope = isAdmin
    ? `(A.visibility IS NULL OR A.visibility <> 'private' OR A.owner_uid = ?)`
    : `T.uid = ? AND (A.visibility IS NULL OR A.visibility <> 'private' OR A.owner_uid = ?)`;
  const params = isAdmin ? [Number(user.uid)] : [Number(user.uid), Number(user.uid)];
  return query(
    `SELECT T.*, D.name AS domain_name
       FROM ${table('dns_check_task')} T
       LEFT JOIN ${table('domain')} D ON T.did = D.id
       LEFT JOIN ${table('account')} A ON D.aid = A.id
      WHERE ${scope}
      ORDER BY T.id DESC`,
    params,
  );
}

async function canAccessDomain(user: any, did: number): Promise<boolean> {
  const d: any = await queryOne(
    `SELECT D.id, D.aid, D.name, A.visibility, A.owner_uid FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id WHERE D.id = ?`,
    [did],
  );
  if (!d) return false;
  if (d.visibility === 'private' && Number(d.owner_uid) !== Number(user.uid)) return false;
  if (checkLevel(user, 2)) return true;
  const perms = await getEffectivePermissions(user);
  // 只读授权不能创建/修改检测任务（会周期发起外部解析并发送邮件）
  return perms.some((p) => permissionMatchesDomain(p, d.name, d) && Number(p.readonly) !== 1);
}

/** 校验普通用户选择的子域名是否落在其接入域名范围内 */
async function canAccessSub(user: any, did: number, sub: string): Promise<boolean> {
  const d: any = await queryOne(
    `SELECT D.id, D.aid, D.name, A.visibility, A.owner_uid FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id WHERE D.id = ?`,
    [did],
  );
  if (!d) return false;
  if (d.visibility === 'private' && Number(d.owner_uid) !== Number(user.uid)) return false;
  if (checkLevel(user, 2)) return true;
  const perms = await getEffectivePermissions(user);
  return matchPermission(perms, d.name, sub.trim().replace(/\.+$/, ''), d) === 0;
}