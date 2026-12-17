import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { fmtDateTime, parseRunTime } from '../lib/util.js';
import { calcNextRun } from '../lib/cdn/preheatService.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });

function domainFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    const m = String(url).match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/]+)/);
    return m ? m[1].split(':')[0] : '';
  }
}

function parseSqlTime(v: any): number {
  if (!v) return 0;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return 0;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime();
}

function minutesAgo(now: number, at: any): number {
  const t = parseSqlTime(at);
  return t ? Math.max(0, (now - t) / 60000) : 0;
}

function minutesUntil(now: number, at: any): number | null {
  const t = parseSqlTime(at);
  if (!t) return null;
  return (t - now) / 60000;
}

const FAIL_HINT: Array<{ match: RegExp; hint: string }> = [
  { match: /未找到加速域名/, hint: 'URL 的域名没有接入 CDN，或当前账号看不到对应账户' },
  { match: /多个账户/, hint: '同名加速域名在多个账户下，需要到账户内按域名操作' },
  { match: /不支持/, hint: '该厂商没有实现这个操作，换支持的厂商或在厂商控制台手工处理' },
  { match: /URL 格式错误/, hint: '检查地址是否带 http(s):// 前缀且域名拼写正确' },
];

export default async function edgeRoutes(app: FastifyInstance) {
  const auth = authenticate(app);
  const isSuper = (req: any) => Number(req.user?.is_super || 0) === 1;

  /** 以当前会话身份内部调用既有 CDN 接口：刷新/预热/重试的权限、可见性、厂商检查都复用同一套代码 */
  async function internalCall(req: any, method: 'GET' | 'POST', url: string, payload?: any) {
    const token = (app as any).jwt.sign({
      uid: Number(req.user.uid),
      type: 'session',
      jti: `edge:${randomUUID()}`,
      token_version: Number(req.user.token_version || 0),
    });
    const res = await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      payload: method === 'GET' ? undefined : payload,
    });
    let body: any = {};
    try {
      body = JSON.parse(res.body || '{}');
    } catch {
      body = { code: -1, msg: `内部请求失败（HTTP ${res.statusCode}）` };
    }
    return body;
  }

  // 概览：任务历史来自 cdn_cache_task（按提交批次聚合），计划任务来自 cdn_preheat_task
  app.get('/api/edge/overview', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const now = Date.now();
    const rows: any[] = await query(
      `SELECT id, url, type, provider, task_id, status, msg, addtime, owner_uid, duration_ms
         FROM ${table('cdn_cache_task')} ORDER BY id DESC LIMIT 400`,
    );

    const users: any[] = await query(`SELECT id, username FROM ${table('user')}`);
    const nameByUid = new Map<number, string>(users.map((u: any) => [Number(u.id), String(u.username || '')]));

    // 按「同一批次里的同厂商任务」聚合：同一次提交、同一 type/provider/task_id 视为一个任务
    const groups = new Map<string, any[]>();
    for (const r of rows) {
      const key = `${r.type}|${r.provider || ''}|${r.task_id || ''}|${String(r.addtime || '')}`;
      const list = groups.get(key) || [];
      list.push(r);
      groups.set(key, list);
    }
    const grouped = [...groups.values()].map((list) => {
      const first = list[0];
      const ok = list.filter((r) => Number(r.status) === 0).length;
      const failedRows = list.filter((r) => Number(r.status) !== 0);
      const failed = failedRows.length;
      const total = list.length;
      const status = failed === 0 ? 'done' : ok === 0 ? 'failed' : 'partial';
      const kind = first.type === 'preheat' ? 'preheat' : first.type === 'dir' ? 'purge-dir' : 'purge-url';
      const maxDur = Math.max(0, ...list.map((r) => Number(r.duration_ms || 0)));
      const firstUrl = String(first.url || '');
      return {
        maxId: Math.max(...list.map((r) => Number(r.id))),
        task: {
          id: Number(first.id),
          kind,
          target: total > 1 ? `${firstUrl} 等 ${total} 条` : firstUrl,
          site: domainFromUrl(firstUrl) || '—',
          provider: String(first.provider || '—'),
          status,
          total,
          ok,
          failed,
          startMinAgo: minutesAgo(now, first.addtime),
          durSec: Math.round(maxDur / 1000),
          by: nameByUid.get(Number(first.owner_uid || 0)) || '系统',
          trigger: 'manual',
          source: '',
          nodes: 1,
          nodesDone: ok > 0 ? 1 : 0,
          hitBefore: null,
          hitAfter: null,
          originMs: undefined,
          queueAhead: 0,
          retryOf: null,
          note: '',
          failures: failedRows.map((r) => ({
            url: String(r.url || ''),
            code: 0,
            reason: String(r.msg || '提交失败'),
            hint: FAIL_HINT.find((x) => x.match.test(String(r.msg || '')))?.hint || '',
          })),
        },
        raw: list,
      };
    });
    grouped.sort((a, b) => b.maxId - a.maxId);
    const tasks = grouped.slice(0, 50).map((g) => g.task);

    // 计划任务：超级管理员看全部，其他管理员只看自己的（与 /api/cdn/preheat-tasks 一致）
    const jobRows: any[] = isSuper(req)
      ? await query(`SELECT * FROM ${table('cdn_preheat_task')} ORDER BY id DESC LIMIT 100`)
      : await query(`SELECT * FROM ${table('cdn_preheat_task')} WHERE owner_uid = ? ORDER BY id DESC LIMIT 100`, [
          Number(req.user.uid),
        ]);
    const jobs = jobRows.map((t: any) => {
      const lines = String(t.urls || '')
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      const first = lines[0] || '';
      const kind = t.op === 'purge' ? (lines.length && lines.every((l) => l.endsWith('/')) ? 'purge-dir' : 'purge-url') : 'preheat';
      const enabled = Number(t.active) === 1;
      return {
        id: Number(t.id),
        name: String(t.name || '未命名'),
        kind,
        site: domainFromUrl(first) || '—',
        cycleType: t.cycle === 'interval' ? 'interval' : 'daily',
        runTime: String(t.run_time || '00:00'),
        intervalMin: Number(t.interval_min || 0),
        nextMin: enabled ? minutesUntil(now, t.next_run) : null,
        lastStatus: t.last_status || null,
        lastMin: t.last_run ? minutesAgo(now, t.last_run) : null,
        urls: lines.length,
        sample: lines.slice(0, 3),
        enabled,
        note: '',
      };
    });

    const todayStart = `${fmtDateTime(new Date(now)).slice(0, 10)} 00:00:00`;
    const dayAgo = now - 24 * 3600_000;
    const rowsToday = rows.filter((r) => String(r.addtime || '') >= todayStart);
    const rows24 = rows.filter((r) => parseSqlTime(r.addtime) >= dayAgo);
    const failed24 = rows24.filter((r) => Number(r.status) !== 0);
    const preheat24 = rows24.filter((r) => r.type === 'preheat');
    const preheatOk = preheat24.filter((r) => Number(r.status) === 0).length;
    const durations = rows24.map((r) => Number(r.duration_ms || 0)).filter((n) => n > 0).sort((a, b) => a - b);
    const avgMs = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
    const p95Ms = durations.length ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] : 0;
    const preheatDurations = preheat24.map((r) => Number(r.duration_ms || 0)).filter((n) => n > 0);
    const originMs = preheatDurations.length
      ? Math.round(preheatDurations.reduce((a, b) => a + b, 0) / preheatDurations.length)
      : 0;

    const failedTaskGroups = new Set(
      failed24.map((r) => `${r.type}|${r.provider || ''}|${r.task_id || ''}|${String(r.addtime || '')}`),
    );

    const hourly = Array.from({ length: 24 }, (_, h) => ({ h, purge: 0, preheat: 0 }));
    for (const r of rowsToday) {
      const t = parseSqlTime(r.addtime);
      if (!t) continue;
      const h = new Date(t).getHours();
      if (r.type === 'preheat') hourly[h].preheat += 1;
      else hourly[h].purge += 1;
    }

    const reasonMap = new Map<string, number>();
    for (const r of failed24) {
      const msg = String(r.msg || '提交失败').slice(0, 60);
      reasonMap.set(msg, (reasonMap.get(msg) || 0) + 1);
    }
    const reasons = [...reasonMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, count]) => ({
        label,
        count,
        hint: FAIL_HINT.find((x) => x.match.test(label))?.hint || '查看任务详情里的失败地址与厂商返回',
        tone: count >= 3 ? 'danger' : 'warn',
      }));

    return {
      code: 0,
      data: {
        tasks,
        jobs,
        kpi: {
          refreshToday: rowsToday.filter((r) => r.type !== 'preheat').length,
          quotaTotal: 0,
          quotaResetMin: 0,
          failedPending: failed24.length,
          failedTasks: failedTaskGroups.size,
          preheatRate: preheat24.length ? Math.round((preheatOk / preheat24.length) * 100) : 0,
          originMs,
          avgSec: avgMs ? Math.round((avgMs / 1000) * 10) / 10 : 0,
          p95Sec: p95Ms ? Math.round((p95Ms / 1000) * 10) / 10 : 0,
        },
        hourly,
        reasons,
        engine: { running: 0, queued: 0, concurrency: 0, nodes: 0, tickSec: 0 },
      },
    };
  });

  // 提交刷新/预热：映射到既有的 /api/cdn/purge 与 /api/cdn/preheat
  app.post('/api/edge/submit', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const b = req.body || {};
    const kind = String(b.kind || '');
    const targets = Array.isArray(b.targets) ? b.targets.map((x: any) => String(x || '').trim()).filter(Boolean) : [];
    if (kind === 'purge-site') {
      return { code: -1, msg: '后端不支持全站刷新：请按目录或 URL 提交（厂商只提供 URL / 目录级刷新接口）' };
    }
    if (!['purge-url', 'purge-dir', 'preheat'].includes(kind)) return { code: -1, msg: '不支持的任务类型' };
    if (!targets.length) return { code: -1, msg: '请填写要提交的地址' };
    const url = kind === 'preheat' ? '/api/cdn/preheat' : '/api/cdn/purge';
    const payload = kind === 'purge-dir' ? { type: 'dir', urls: targets } : { urls: targets };
    const res = await internalCall(req, 'POST', url, payload);
    if (res?.code !== 0) return { code: -1, msg: String(res?.msg || '提交失败') };
    const success = Array.isArray(res.success) ? res.success.length : 0;
    const failed = Array.isArray(res.failed) ? res.failed.length : 0;
    audit(req, {
      targetType: 'cdn_cache_task',
      summary: `边缘任务提交（${kind}）${targets.length} 条：成功 ${success}，失败 ${failed}`,
      detail: { kind, targets: targets.slice(0, 30), note: String(b.note || '').slice(0, 200) },
    });
    return {
      code: 0,
      msg: failed
        ? `已提交 ${targets.length} 条：${success} 条已受理，${failed} 条失败（见列表）`
        : `已提交 ${success} 条，已写入任务记录`,
      data: { success, failed },
    };
  });

  // 重试：只重跑同批次里失败的条目，走既有的 /api/cdn/cache-tasks/:id/retry
  app.post('/api/edge/retry', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const id = Number((req.body || {}).id || 0);
    if (!id) return { code: -1, msg: '缺少任务 id' };
    const row: any = await queryOne(`SELECT * FROM ${table('cdn_cache_task')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    const failedRows: any[] = await query(
      `SELECT id FROM ${table('cdn_cache_task')}
        WHERE addtime = ? AND type = ? AND COALESCE(provider, '') = ? AND status <> 0
        ORDER BY id ASC LIMIT 100`,
      [row.addtime, row.type, String(row.provider || '')],
    );
    if (!failedRows.length) return { code: -1, msg: '这个任务没有失败的条目可以重试' };
    let ok = 0;
    let failed = 0;
    for (const r of failedRows) {
      const res = await internalCall(req, 'POST', `/api/cdn/cache-tasks/${Number(r.id)}/retry`, {});
      if (res?.code !== 0) {
        failed += 1;
        continue;
      }
      ok += Array.isArray(res.success) ? res.success.length : 0;
      failed += Array.isArray(res.failed) ? res.failed.length : 0;
    }
    return {
      code: 0,
      msg: ok > 0 ? `已重新提交 ${failedRows.length} 条：${ok} 条已受理${failed ? `，${failed} 条仍失败` : ''}` : '重试已提交，但厂商仍未受理，请看新的失败原因',
      data: { ok, failed },
    };
  });

  app.post('/api/edge/job/toggle', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const b = req.body || {};
    const id = Number(b.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('cdn_preheat_task')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!isSuper(req) && Number(row.owner_uid) !== Number(req.user.uid)) return { code: -1, msg: '任务不存在' };
    const active = b.enabled === false || b.enabled === 0 || b.enabled === '0' ? 0 : 1;
    await query(`UPDATE ${table('cdn_preheat_task')} SET active = ? WHERE id = ?`, [active, id]);
    return { code: 0, msg: active ? '已启用' : '已暂停', data: { active } };
  });

  app.post('/api/edge/job/save', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const b = req.body || {};
    const id = Number(b.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('cdn_preheat_task')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    if (!isSuper(req) && Number(row.owner_uid) !== Number(req.user.uid)) return { code: -1, msg: '任务不存在' };
    const name = String(b.name ?? row.name ?? '').trim();
    if (!name) return { code: -1, msg: '请填写任务名称' };
    const cycle = b.cycleType === 'interval' ? 'interval' : b.cycleType === 'daily' ? 'daily' : String(row.cycle || 'daily');
    const intervalMin = cycle === 'interval' ? Number(b.intervalMin ?? row.interval_min) || 0 : 0;
    const runTime = cycle === 'daily' ? String(b.runTime ?? row.run_time ?? '00:00') : null;
    if (cycle === 'interval' && intervalMin < 5) return { code: -1, msg: '执行间隔不能少于 5 分钟' };
    if (cycle === 'daily' && !parseRunTime(String(runTime)).valid) return { code: -1, msg: '执行时间格式不正确，应为 HH:mm' };
    const active = b.enabled === undefined ? Number(row.active || 0) : b.enabled === false || b.enabled === 0 ? 0 : 1;
    const nextRun = fmtDateTime(calcNextRun(cycle, intervalMin, runTime));
    await query(
      `UPDATE ${table('cdn_preheat_task')} SET name = ?, cycle = ?, interval_min = ?, run_time = ?, active = ?, next_run = ? WHERE id = ?`,
      [name.slice(0, 100), cycle, intervalMin, runTime, active, nextRun, id],
    );
    return { code: 0, msg: '已保存' };
  });
}
