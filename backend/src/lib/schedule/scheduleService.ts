import { query, queryOne, table } from '../../db.js';
import { configSet } from '../../config.js';
import { getDnsProvider } from '../dns/factory.js';
import { fmtDateTime, mapPool } from '../util.js';
import { enqueueAudit, nowStr } from '../audit/store.js';
import { recordRun } from '../tasks/dayLog.js';

function getDnsType(value: string): string {
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return 'A';
  if (value.includes(':')) return 'AAAA';
  return 'CNAME';
}

/** 配置类错误：重试多少次都不会成功，必须停用任务而不是每分钟打上游接口 */
class PermanentTaskError extends Error {}

/** 连续失败达到该次数后自动停用，避免普通错误每分钟无限重试 */
const MAX_TRANSIENT_RETRIES = 5;
/** 单轮最多处理的任务数：到期任务再多也不能让一次调度长时间占用主线程 */
const SCHEDULE_BATCH = Math.max(1, Math.min(500, Number(process.env.DNSMGR_SCHEDULE_BATCH || 50) || 50));
/** 任务间有界并发：原子领取保证同一任务不会被重复执行 */
const SCHEDULE_CONCURRENCY = Math.max(1, Math.min(20, Number(process.env.DNSMGR_SCHEDULE_CONCURRENCY || 4) || 4));

// 同一域名的多个切换任务仍按顺序执行，避免并发改同一条解析记录互相覆盖。
const domainChains = new Map<number, Promise<unknown>>();
async function runForDomain(did: number, fn: () => Promise<void>): Promise<void> {
  const key = Number(did);
  const prev = domainChains.get(key) || Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  domainChains.set(key, next);
  try {
    await next;
  } finally {
    if (domainChains.get(key) === next) domainChains.delete(key);
  }
}

import { decryptConfig } from '../secret.js';
import { loadAccountConfig } from '../accounts/taskConfig.js';

function safeJson(s: string): Record<string, any> {
  return decryptConfig(s) || {};
}

function isNullOrEmpty(v: any): boolean {
  return v === null || v === undefined || v === '';
}

async function addLog(domain: string, action: string, data: string) {
  if (data.length > 500) data = data.substring(0, 500);
  await query(`INSERT INTO ${table('log')} (uid, domain, action, data, addtime) VALUES (0, ?, ?, ?, ?)`, [
    domain, action, data, fmtDateTime(),
  ]);
}

export async function executeAll(): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  // 启动补偿：认领时会把 nexttime 置 0，若进程在 updateNexttime 前退出，任务会永久不再被选中。
  // 周期任务重新排期；单次任务无法安全重算时间，直接停用并保留记录，避免 UI 永久显示“启用中”。
  const stale: any[] = await query(
    `SELECT * FROM ${table('sctask')} WHERE nexttime = 0 AND active = 1
       AND (updatetime IS NULL OR updatetime < ?)`,
    [now - 600]
  );
  for (const row of stale) {
    if (Number(row.type) !== 1) {
      await query(`UPDATE ${table('sctask')} SET active = 0, nexttime = 0, retry = 0 WHERE id = ?`, [row.id]).catch(() => undefined);
    } else {
      await updateNexttime(row).catch(() => undefined);
    }
  }
  const list = await query(
    `SELECT * FROM ${table('sctask')} WHERE nexttime > 0 AND nexttime <= ? AND active = 1 ORDER BY nexttime ASC, id ASC LIMIT ${SCHEDULE_BATCH}`,
    [now]
  );
  if (list.length === 0) return false;
  console.log('开始执行定时切换解析任务，共获取到' + list.length + '个待执行任务');
  await mapPool(list, SCHEDULE_CONCURRENCY, async (row) => {
    // 原子认领：仅当任务仍到期时才置 nexttime=0，避免并发/多实例重复执行同一任务
    const claim: any = await query(
      `UPDATE ${table('sctask')} SET nexttime = 0 WHERE id = ? AND nexttime > 0 AND nexttime <= ? AND active = 1`,
      [row.id, now]
    );
    if (!claim || !claim.affectedRows) return;
    try {
      await runForDomain(Number(row.did), () => executeOne(row));
      // 单次任务执行完即停用，避免 UI 长期显示“启用中”且不可再次调度
      if (Number(row.type) !== 1) {
        await query(`UPDATE ${table('sctask')} SET active = 0, nexttime = 0, retry = 0 WHERE id = ?`, [row.id]).catch(() => undefined);
      } else {
        await query(`UPDATE ${table('sctask')} SET retry = 0 WHERE id = ?`, [row.id]).catch(() => undefined);
      }
      console.log('定时切换任务' + row.id + '执行成功');
      /* 逐日记录：主表只留最后一次执行时间，心跳的历史要靠这一行 */
      await recordRun('switch', Number(row.id), 's');
    } catch (e: any) {
      console.log('定时切换任务' + row.id + '执行失败,' + e.message);
      /* 失败也记：只记成功的日表，看起来会比实际健康 */
      await recordRun('switch', Number(row.id), 'f', e.message);
      if (e instanceof PermanentTaskError) {
        // 配置错误重试无意义：停用任务，避免每分钟重试形成日志与上游接口风暴
        await query(`UPDATE ${table('sctask')} SET active = 0, nexttime = 0 WHERE id = ?`, [row.id]).catch(() => undefined);
        console.log('定时切换任务' + row.id + ' 因配置错误已自动停用：' + e.message);
      } else {
        const retry = Number(row.retry || 0) + 1;
        if (retry >= MAX_TRANSIENT_RETRIES) {
          // 瞬时错误连续出现同样可能是配置/权限已失效，达到上限后停用并保留原因，
          // 由用户重新启用；否则单次任务会永远每分钟打一次上游接口。
          await query(`UPDATE ${table('sctask')} SET active = 0, nexttime = 0, retry = ? WHERE id = ?`, [retry, row.id]).catch(() => undefined);
          console.log(`定时切换任务${row.id} 连续失败 ${retry} 次，已自动停用`);
        } else {
          // 瞬时失败：延后 60 秒重试，避免失败任务在一分钟内反复冲击上游
          await query(`UPDATE ${table('sctask')} SET nexttime = ?, retry = ? WHERE id = ?`, [now + 60, retry, row.id]).catch(() => undefined);
        }
      }
    }
  });
  await configSet('schedule_time', fmtDateTime());
  return true;
}

export async function executeOne(row: any): Promise<void> {
  const drow = await queryOne(
    `SELECT A.*, B.type AS account_type, B.config AS account_config, B.owner_uid AS account_owner FROM ${table('domain')} A JOIN ${table('account')} B ON A.aid = B.id WHERE A.id = ?`,
    [row.did]
  );
  if (!drow) throw new PermanentTaskError('域名不存在');

  await query(`UPDATE ${table('sctask')} SET updatetime = ? WHERE id = ?`, [Math.floor(Date.now() / 1000), row.id]);

  const domain = row.rr + '.' + drow.name;
  const accountConfig = await loadAccountConfig({ config: drow.account_config, owner_uid: drow.account_owner });
  const dns = getDnsProvider(drow.account_type, accountConfig, drow.name, drow.thirdid);
  if (!dns) throw new Error('DNS模块不存在');

  const switchtype = Number(row.switchtype);
  // 0 是历史/前端使用的「修改解析」，4 保留给显式修改解析的任务
  if (![0, 1, 2, 3, 4].includes(switchtype)) throw new PermanentTaskError('切换类型不合法');
  if ((switchtype === 0 || switchtype === 4) && isNullOrEmpty(row.value)) throw new PermanentTaskError('修改解析时必须填写记录值');

  let opOk = true;
  let opErr = '';
  if (switchtype === 1) {
    const res = await dns.setDomainRecordStatus(row.recordid, '1');
    if (res) await addLog(domain, '启用解析', '定时启用解析成功');
    else {
      opOk = false;
      opErr = dns.getError();
      await addLog(domain, '启用解析失败', opErr);
    }
  } else if (switchtype === 2) {
    const res = await dns.setDomainRecordStatus(row.recordid, '0');
    if (res) await addLog(domain, '暂停解析', '定时暂停解析成功');
    else {
      opOk = false;
      opErr = dns.getError();
      await addLog(domain, '暂停解析失败', opErr);
    }
  } else if (switchtype === 3) {
    const res = await dns.deleteDomainRecord(row.recordid);
    if (res) await addLog(domain, '删除解析', '定时删除解析成功');
    else {
      opOk = false;
      opErr = dns.getError();
      await addLog(domain, '删除解析失败', opErr);
    }
  } else {
    const recordinfo = safeJson(row.recordinfo);
    if (!recordinfo.Line || !recordinfo.TTL) {
      throw new PermanentTaskError('解析记录信息不完整，无法执行切换');
    }
    if (drow.account_type === 'cloudflare' && !isNullOrEmpty(row.line)) {
      recordinfo.Line = row.line;
    }
    const res = await dns.updateDomainRecord(row.recordid, row.rr, getDnsType(row.value), row.value, recordinfo.Line, recordinfo.TTL);
    if (res) {
      await addLog(domain, '修改解析', row.rr + ' [' + getDnsType(row.value) + '] ' + row.value + ' (线路:' + recordinfo.Line + ' TTL:' + recordinfo.TTL + ')');
    } else {
      opOk = false;
      opErr = dns.getError();
      await addLog(domain, '修改解析失败', opErr);
    }
  }

  const opText: Record<number, string> = { 0: '修改解析', 4: '修改解析', 1: '启用解析', 2: '暂停解析', 3: '删除解析' };
  enqueueAudit({
    uid: 0,
    username: 'system',
    auth_type: 'system',
    api_key_id: 0,
    api_key_name: '',
    module: 'schedule',
    action: 'schedule.record.switch',
    method: 'SYSTEM',
    path: '',
    route: '',
    target_type: 'record',
    target_id: String(row.recordid || ''),
    target_name: domain,
    summary: `定时任务${opText[Number(row.switchtype)] || '切换解析'} ${domain}`,
    detail: null,
    changes: JSON.stringify([
      { field: '操作', to: opText[Number(row.switchtype)] || '修改解析' },
      ...((Number(row.switchtype) === 0 || Number(row.switchtype) === 4) && row.value ? [{ field: '记录值', to: String(row.value) }] : []),
    ]),
    result: opOk ? 1 : 0,
    errmsg: opOk ? '' : String(opErr || '').slice(0, 500),
    status: 0,
    ip: '',
    ua: '',
    cost_ms: 0,
    addtime: nowStr(),
  });

  // DNS 操作返回失败时不能静默推进到下一次：单次任务会被直接标记完成而实际未执行。
  // 抛出普通错误让调度器延后重试，并在日志中保留失败原因。
  if (!opOk) throw new Error(opErr || 'DNS 操作失败');

  await updateNexttime(row);
}

export async function updateNexttime(row: any): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  let nexttime = 0;

  if (row.type === 1) {
    const switchtime = String(row.switchtime || '').trim();
    const today = new Date();
    if (row.cycle === 2) {
      const date = parseInt(row.switchdate);
      // 必须校验范围：switchdate=0 时 new Date(y, m, 0) 会落到「上月最后一天」，
      // 重算分支同样落在过去，nexttime 恒为「已到期」，任务会被每 60s 反复执行（永久泄漏）。
      if (isNaN(date) || date < 1 || date > 31) throw new PermanentTaskError('每月日期必须在 1-31 之间');
      const daysIn = (y: number, mIdx: number) => new Date(y, mIdx + 1, 0).getDate();
      const y = today.getFullYear();
      let d = new Date(y, today.getMonth(), Math.min(date, daysIn(y, today.getMonth())), 0, 0, 0);
      applyHms(d, switchtime);
      if (d.getTime() / 1000 <= now) {
        const ny = d.getFullYear();
        const nm = d.getMonth() + 1;
        d = new Date(ny, nm, Math.min(date, daysIn(ny, nm)), 0, 0, 0);
        applyHms(d, switchtime);
      }
      nexttime = Math.floor(d.getTime() / 1000);
    } else if (row.cycle === 1) {
      const weekday = parseInt(row.switchdate);
      if (isNaN(weekday) || weekday < 0 || weekday > 6) throw new PermanentTaskError('每周星期必须在 0-6 之间');
      const todayDow = today.getDay();
      const daysAhead = ((weekday - todayDow + 7) % 7);
      let d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
      applyHms(d, switchtime);
      if (daysAhead > 0) {
        d = new Date(d.getTime() + daysAhead * 86400 * 1000);
      } else if (d.getTime() / 1000 <= now) {
        d = new Date(d.getTime() + 7 * 86400 * 1000);
      }
      nexttime = Math.floor(d.getTime() / 1000);
    } else {
      let d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
      applyHms(d, switchtime);
      if (d.getTime() / 1000 <= now) {
        d = new Date(d.getTime() + 86400 * 1000);
      }
      nexttime = Math.floor(d.getTime() / 1000);
    }
    // 兜底：周期任务的 nexttime 必须落在未来，否则会被每分钟的扫描反复命中
    if (!nexttime || nexttime <= now) nexttime = now + 60;
  } else {
    // 单次执行，switchtime 为 datetime-local 值（YYYY-MM-DDTHH:mm）
    const t = new Date(String(row.switchtime).replace(' ', 'T'));
    if (isNaN(t.getTime())) {
      nexttime = 0;
    } else {
      nexttime = Math.floor(t.getTime() / 1000);
      if (nexttime <= now) nexttime = 0;
    }
  }

  await query(`UPDATE ${table('sctask')} SET nexttime = ? WHERE id = ?`, [nexttime, row.id]);
}

function applyHms(d: Date, switchtime: string): void {
  const m = String(switchtime).match(/^(\d{1,2}):(\d{1,2})/);
  if (m) {
    d.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
  }
}
