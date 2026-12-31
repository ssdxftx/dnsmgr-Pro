// 事故复盘接口：事故主表 + 改进项 + 人工事件；时间线只拼接真实发生的事（关联告警认领/关闭、任务失败、部署失败、人工动作）。
// 目前没有用户影响数、失败率曲线与 5 Why 的数据源——这些字段不编，前端按空值隐藏。

import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { fmtDateTime } from '../lib/util.js';
import { dateStr, minAgo, parseJson, parseSqlTime, sqlTime } from '../lib/sqlTime.js';
import { findAlert } from '../lib/alerts/derive.js';
import { listVisibleAccounts } from '../lib/accounts/visibility.js';

const SEVS = ['sev1', 'sev2', 'sev3'];
const STATES = ['ongoing', 'mitigated', 'reviewing', 'closed'];
const NEXT_STATE: Record<string, string> = { ongoing: 'mitigated', mitigated: 'reviewing', reviewing: 'closed' };
const ACTION_STATES = ['todo', 'doing', 'done', 'dropped'];
const EVENT_KINDS = ['detect', 'alert', 'change', 'manual', 'mitigate', 'recover', 'note'];

function dueDayOf(dueDate: string, today: string): number {
  if (!dueDate) return 0;
  const a = new Date(`${dueDate}T12:00:00`).getTime();
  const b = new Date(`${today}T12:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((a - b) / 86400_000);
}

async function addEvent(incidentId: number, kind: string, text: string, actor: string, at: string, ref?: { label: string; to: string }) {
  await query(
    `INSERT INTO ${table('incident_event')} (incident_id, kind, text, actor, ref_label, ref_to, at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [incidentId, kind, String(text).slice(0, 500), actor, ref?.label || '', ref?.to || '', at],
  );
}

export default async function incidentRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const isAdmin = (user: any) => checkLevel(user, 2);

  app.get('/api/incidents/overview', auth, async (req: any) => {
    const now = Date.now();
    const today = dateStr();
    const admin = isAdmin(req.user);
    const uid = Number(req.user?.uid || 0);
    // 事故复盘是全员可读的值班资料；写操作才按管理员/事故负责人限制。
    const rows: any[] = await query(`SELECT * FROM ${table('incident')} ORDER BY id DESC LIMIT 100`);
    // 只取这 100 条事故相关的子表行与告警状态，避免明细表和历史状态整表进入内存
    const incIds = rows.map((r) => Number(r.id)).filter((n) => n > 0);
    const alertIdSet = new Set<number>();
    for (const r of rows) {
      for (const a of parseJson<number[]>(r.alert_ids_json, [])) {
        const n = Number(a);
        if (n > 0) alertIdSet.add(n);
      }
    }
    const incActions: any[] = [];
    const incEvents: any[] = [];
    const states: any[] = [];
    for (let i = 0; i < incIds.length; i += 400) {
      const part = incIds.slice(i, i + 400);
      const ph = part.map(() => '?').join(',');
      incActions.push(...(await query<any>(`SELECT * FROM ${table('incident_action')} WHERE incident_id IN (${ph}) ORDER BY id ASC`, part).catch(() => [])));
      incEvents.push(...(await query<any>(`SELECT * FROM ${table('incident_event')} WHERE incident_id IN (${ph}) ORDER BY at ASC, id ASC`, part).catch(() => [])));
    }
    const alertIdsAll = [...alertIdSet];
    for (let i = 0; i < alertIdsAll.length; i += 400) {
      const part = alertIdsAll.slice(i, i + 400);
      states.push(...(await query<any>(`SELECT * FROM ${table('alert_state')} WHERE alert_id IN (${part.map(() => '?').join(',')})`, part).catch(() => [])));
    }
    const actions = incActions;
    const events = incEvents;
    const stateByAlert = new Map(states.map((s) => [Number(s.alert_id), s]));
    const byIncActions = new Map<number, any[]>();
    for (const a of actions) {
      const k = Number(a.incident_id);
      if (!byIncActions.has(k)) byIncActions.set(k, []);
      byIncActions.get(k)!.push(a);
    }
    const byIncEvents = new Map<number, any[]>();
    for (const e of events) {
      const k = Number(e.incident_id);
      if (!byIncEvents.has(k)) byIncEvents.set(k, []);
      byIncEvents.get(k)!.push(e);
    }

    const incidents: any[] = [];
    // 先把所有事故窗口需要的时间线数据批量取出来，避免每个事故再查一次（N+1）。
    const windows = rows
      .map((row) => {
        const id = Number(row.id);
        const startAt = row.start_at || row.created_at;
        if (!startAt) return null;
        return { id, startAt: String(startAt), endSql: String(row.end_at || sqlTime(new Date(now))) };
      })
      .filter(Boolean) as { id: number; startAt: string; endSql: string }[];
    const jobsByIncident = new Map<number, any[]>();
    const deploysByIncident = new Map<number, any[]>();
    if (windows.length) {
      const minStart = windows.reduce((m, w) => (w.startAt < m ? w.startAt : m), windows[0].startAt);
      const maxEnd = windows.reduce((m, w) => (w.endSql > m ? w.endSql : m), windows[0].endSql);
      const jobRows: any[] = admin
        ? await query(
            `SELECT id, type, error, finished_at FROM ${table('async_job')}
              WHERE status IN ('failed', 'partial') AND finished_at >= ? AND finished_at <= ?
              ORDER BY finished_at DESC`,
            [minStart, maxEnd],
          ).catch(() => [])
        : await query(
            `SELECT id, type, error, finished_at FROM ${table('async_job')}
              WHERE uid = ? AND status IN ('failed', 'partial') AND finished_at >= ? AND finished_at <= ?
              ORDER BY finished_at DESC`,
            [uid, minStart, maxEnd],
          ).catch(() => []);
      let depRows: any[] = [];
      if (admin) {
        depRows = await query(
          `SELECT id, error, lasttime FROM ${table('cert_deploy')}
            WHERE error IS NOT NULL AND error <> '' AND lasttime >= ? AND lasttime <= ?
            ORDER BY lasttime DESC`,
          [minStart, maxEnd],
        ).catch(() => []);
      } else {
        const certAccounts = await listVisibleAccounts('cert_account', req.user, ['id']).catch(() => []);
        const aids = certAccounts.map((a: any) => Number(a.id)).filter((n: number) => n > 0);
        for (let i = 0; i < aids.length; i += 400) {
          const part = aids.slice(i, i + 400);
          const chunk = await query<any>(
            `SELECT id, error, lasttime FROM ${table('cert_deploy')}
              WHERE aid IN (${part.map(() => '?').join(',')})
                AND error IS NOT NULL AND error <> '' AND lasttime >= ? AND lasttime <= ?
              ORDER BY lasttime DESC`,
            [...part, minStart, maxEnd],
          ).catch(() => []);
          depRows.push(...chunk);
        }
        depRows.sort((a: any, b: any) => String(b.lasttime || '').localeCompare(String(a.lasttime || '')));
      }
      for (const w of windows) {
        jobsByIncident.set(
          w.id,
          jobRows.filter((j) => String(j.finished_at || '') >= w.startAt && String(j.finished_at || '') <= w.endSql).slice(0, 3),
        );
        deploysByIncident.set(
          w.id,
          depRows.filter((d) => String(d.lasttime || '') >= w.startAt && String(d.lasttime || '') <= w.endSql).slice(0, 3),
        );
      }
    }

    for (const row of rows) {
      const id = Number(row.id);
      const startAt = row.start_at || row.created_at;
      const startMs = parseSqlTime(startAt);
      const endMs = row.end_at ? parseSqlTime(row.end_at) : 0;
      const endSql = row.end_at || sqlTime(new Date(now));
      const alertIds: number[] = parseJson<number[]>(row.alert_ids_json, []).map(Number).filter(Boolean);
      const timeline: any[] = [];

      for (const e of byIncEvents.get(id) || []) {
        timeline.push({
          atMinAgo: minAgo(e.at, now),
          kind: EVENT_KINDS.includes(e.kind) ? e.kind : 'manual',
          text: String(e.text || ''),
          by: e.actor || undefined,
          ref: e.ref_to ? { label: e.ref_label || '查看', to: e.ref_to } : undefined,
        });
      }
      // 关联告警的认领/关闭记录（alert_state 是人对告警做过什么）
      for (const aid of alertIds) {
        const st = stateByAlert.get(aid);
        if (!st) continue;
        if (st.ack_at) {
          timeline.push({
            atMinAgo: minAgo(st.ack_at, now),
            kind: 'manual',
            text: `认领告警：${st.title || `#${aid}`}`,
            by: st.ack_by || undefined,
            ref: { label: '告警中心', to: '/v2/alerts' },
          });
        }
        if (st.state === 'resolved' || st.state === 'false') {
          timeline.push({
            atMinAgo: minAgo(st.updatetime, now),
            kind: st.state === 'resolved' ? 'recover' : 'note',
            text: `${st.state === 'resolved' ? '关闭告警' : '标记误报'}：${st.title || `#${aid}`}${st.note ? `（${st.note}）` : ''}`,
            by: st.ack_by || undefined,
            ref: { label: '告警中心', to: '/v2/alerts' },
          });
        }
      }
      // 事故窗口内失败的后台作业与部署任务（最多各取 3 条，避免把无关任务全灌进时间线）
      if (startAt) {
        const failedJobs: any[] = jobsByIncident.get(id) || [];
        for (const j of failedJobs) {
          timeline.push({
            atMinAgo: minAgo(j.finished_at, now),
            kind: 'change',
            text: `作业 #${j.id}（${j.type}）失败${j.error ? `：${String(j.error).slice(0, 100)}` : ''}`,
            ref: { label: '运行记录', to: '/v2/runs' },
          });
        }
        const failedDeploys: any[] = deploysByIncident.get(id) || [];
        for (const d of failedDeploys) {
          timeline.push({
            atMinAgo: minAgo(d.lasttime, now),
            kind: 'change',
            text: `部署任务 #${d.id} 失败：${String(d.error).slice(0, 100)}`,
            ref: { label: '部署任务', to: '/v2/deploy' },
          });
        }
      }
      timeline.sort((a, b) => b.atMinAgo - a.atMinAgo);

      const sites = alertIds.map((aid) => stateByAlert.get(aid)?.target_name).filter(Boolean) as string[];
      const ownerUid = Number(row.owner_uid || 0);
      const canManage = isAdmin(req.user) || (!!req.user?.uid && Number(req.user.uid) === ownerUid);
      incidents.push({
        id,
        code: row.code,
        title: row.title,
        sev: SEVS.includes(row.sev) ? row.sev : 'sev2',
        state: STATES.includes(row.state) ? row.state : 'ongoing',
        startMinAgo: startMs ? Math.max(0, Math.round((now - startMs) / 60000)) : 0,
        endMinAgo: endMs ? Math.max(0, Math.round((now - endMs) / 60000)) : null,
        summary: String(row.summary || ''),
        rootCause: String(row.root_cause || ''),
        impact: { users: 0, failRate: 0, requests: 0, sites: [...new Set(sites)], external: false },
        curve: [],
        timeline,
        whys: [],
        good: parseJson<string[]>(row.good_json, []),
        bad: parseJson<string[]>(row.bad_json, []),
        actions: (byIncActions.get(id) || []).map((a) => ({
          id: Number(a.id),
          text: a.text,
          owner: a.owner,
          dueDay: dueDayOf(String(a.due_date || ''), today),
          state: ACTION_STATES.includes(a.state) ? a.state : 'todo',
          note: a.note || '',
        })),
        related: parseJson<string[]>(row.related_json, []),
        owner: row.owner_name || '',
        announced: Number(row.announced) === 1,
        canManage,
      });
    }

    return {
      code: 0,
      data: {
        incidents,
        me: { name: String(req.user?.username || ''), role: isAdmin(req.user) ? '管理员' : '运维' },
        canManage: isAdmin(req.user),
        scannedAt: fmtDateTime(),
      },
    };
  });

  // 记录一起事故：管理员发起；可关联当前真实存在的告警（告警本身仍是派生结果，不存副本）
  app.post('/api/incidents/create', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以记录事故' };
    const title = String(req.body?.title || '').trim();
    if (title.length < 4) return { code: -1, msg: '标题至少写 4 个字' };
    if (title.length > 120) return { code: -1, msg: '标题不能超过 120 个字' };
    const sev = SEVS.includes(String(req.body?.sev)) ? String(req.body.sev) : 'sev2';
    const summary = String(req.body?.summary || '').trim().slice(0, 2000);
    const rawIds: any[] = Array.isArray(req.body?.alertIds) ? req.body.alertIds : [];
    const alertIds: number[] = [];
    for (const v of rawIds) {
      const id = Number(v);
      if (!Number.isInteger(id) || id <= 0 || alertIds.includes(id)) continue;
      const a = await findAlert(req.user, id);
      if (!a) return { code: -1, msg: `告警 #${id} 不存在或已恢复，刷新告警中心再试` };
      alertIds.push(id);
    }
    const year = new Date().getFullYear();
    const nowStr = sqlTime();
    const res: any = await query(
      `INSERT INTO ${table('incident')}
        (code, title, sev, state, summary, root_cause, good_json, bad_json, owner_uid, owner_name, alert_ids_json, related_json,
         announced, start_at, end_at, created_by, created_at, updated_at)
       VALUES ('', ?, ?, 'ongoing', ?, '', '[]', '[]', ?, ?, ?, '[]', 0, ?, NULL, ?, ?, ?)`,
      [title, sev, summary, Number(req.user.uid), String(req.user.username || ''), JSON.stringify(alertIds), nowStr, Number(req.user.uid), nowStr, nowStr],
    );
    const id = Number(res?.insertId || 0);
    // 用自增 id 生成编号，避免并发下 COUNT(*)+1 撞号；编号在插入后补写。
    const code = `INC-${year}-${String(id).padStart(3, '0')}`;
    await query(`UPDATE ${table('incident')} SET code = ? WHERE id = ?`, [code, id]);
    await addEvent(id, 'detect', `记录事故：${title}${alertIds.length ? `（关联告警 ${alertIds.map((x) => `#${x}`).join(' ')}）` : ''}`, String(req.user.username || ''), nowStr);
    audit(req, { summary: `记录事故 ${code}：${title}`, targetType: 'incident', targetId: id, targetName: code, detail: { sev, alertIds } });
    return { code: 0, msg: '已记录事故', data: { id, code } };
  });

  app.post('/api/incidents/state', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const next = String(req.body?.state || '');
    if (!id) return { code: -1, msg: '缺少事故编号' };
    if (!STATES.includes(next)) return { code: -1, msg: '状态不合法' };
    const row: any = await queryOne(`SELECT * FROM ${table('incident')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '事故不存在' };
    const ownerOk = isAdmin(req.user) || (Number(req.user?.uid || 0) === Number(row.owner_uid || 0));
    if (!ownerOk) return { code: -1, msg: '只有管理员或事故负责人可以推进状态' };
    if (NEXT_STATE[row.state] !== next) return { code: -1, msg: `当前状态是「${row.state}」，只能按进行中 → 已缓解 → 复盘中 → 已关闭 推进` };
    const nowStr = sqlTime();
    const endAt = next === 'closed' ? nowStr : row.end_at;
    await query(`UPDATE ${table('incident')} SET state = ?, end_at = ?, updated_at = ? WHERE id = ?`, [next, endAt, nowStr, id]);
    const actor = String(req.user.username || '');
    if (next === 'mitigated') await addEvent(id, 'mitigate', '标记为已缓解：影响已停止，根因待查', actor, nowStr);
    else if (next === 'reviewing') await addEvent(id, 'note', '开始复盘', actor, nowStr);
    else if (next === 'closed') await addEvent(id, 'recover', '关闭事故：影响已恢复', actor, nowStr);
    audit(req, { summary: `事故 ${row.code} 状态：${row.state} → ${next}`, targetType: 'incident', targetId: id, targetName: row.code });
    return { code: 0, msg: '已更新', data: { id, state: next } };
  });

  app.post('/api/incidents/review', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    if (!id) return { code: -1, msg: '缺少事故编号' };
    const row: any = await queryOne(`SELECT * FROM ${table('incident')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '事故不存在' };
    const ownerOk = isAdmin(req.user) || (Number(req.user?.uid || 0) === Number(row.owner_uid || 0));
    if (!ownerOk) return { code: -1, msg: '只有管理员或事故负责人可以编辑复盘' };
    const rootCause = String(req.body?.rootCause || '').trim();
    if (rootCause.length < 8) return { code: -1, msg: '根因至少写 8 个字，别写「操作失误」' };
    const lines = (v: any) => (Array.isArray(v) ? v.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 20) : []);
    const good = lines(req.body?.good);
    const bad = lines(req.body?.bad);
    const nowStr = sqlTime();
    await query(`UPDATE ${table('incident')} SET root_cause = ?, good_json = ?, bad_json = ?, updated_at = ? WHERE id = ?`, [
      rootCause.slice(0, 4000),
      JSON.stringify(good),
      JSON.stringify(bad),
      nowStr,
      id,
    ]);
    await addEvent(id, 'note', '更新复盘：根因与做对做错已保存', String(req.user.username || ''), nowStr);
    audit(req, { summary: `更新事故复盘 ${row.code}`, targetType: 'incident', targetId: id, targetName: row.code });
    return { code: 0, msg: '复盘已保存' };
  });

  // 改进项：{actionId, state} 推进状态 / {actionId, dueDay} 改截止日 / 不带 actionId 带 text 新建一条
  app.post('/api/incidents/action', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    if (!id) return { code: -1, msg: '缺少事故编号' };
    const row: any = await queryOne(`SELECT * FROM ${table('incident')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '事故不存在' };
    const ownerOk = isAdmin(req.user) || (Number(req.user?.uid || 0) === Number(row.owner_uid || 0));
    if (!ownerOk) return { code: -1, msg: '只有管理员或事故负责人可以维护改进项' };
    const actionId = Number(req.body?.actionId || 0);
    const nowStr = sqlTime();
    const actor = String(req.user.username || '');

    if (!actionId) {
      const text = String(req.body?.text || '').trim();
      if (text.length < 4) return { code: -1, msg: '改进项至少写 4 个字' };
      const owner = String(req.body?.owner || req.user.username || '').trim().slice(0, 64);
      const dueDay = Number.isFinite(Number(req.body?.dueDay)) ? Math.max(-365, Math.min(365, Math.round(Number(req.body.dueDay)))) : 7;
      const dueDate = dateStr(new Date(Date.now() + dueDay * 86400_000));
      const res: any = await query(
        `INSERT INTO ${table('incident_action')} (incident_id, text, owner, due_date, state, note, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'todo', '', ?, ?, ?)`,
        [id, text.slice(0, 255), owner, dueDate, Number(req.user.uid || 0), nowStr, nowStr],
      );
      await addEvent(id, 'note', `新增改进项：${text.slice(0, 80)}`, actor, nowStr);
      audit(req, { summary: `新增事故改进项 ${row.code}`, targetType: 'incident', targetId: id, targetName: row.code, detail: { text } });
      return { code: 0, msg: '已添加', data: { id: Number(res?.insertId || 0) } };
    }

    const act: any = await queryOne(`SELECT * FROM ${table('incident_action')} WHERE id = ? AND incident_id = ?`, [actionId, id]);
    if (!act) return { code: -1, msg: '改进项不存在' };
    if (req.body?.state !== undefined) {
      const state = String(req.body.state);
      if (!ACTION_STATES.includes(state)) return { code: -1, msg: '改进项状态不合法' };
      await query(`UPDATE ${table('incident_action')} SET state = ?, updated_at = ? WHERE id = ?`, [state, nowStr, actionId]);
      if (state === 'done' && act.state !== 'done') await addEvent(id, 'note', `完成改进项：${act.text}`, actor, nowStr);
      audit(req, { summary: `改进项状态：${act.text} → ${state}`, targetType: 'incident', targetId: id, targetName: row.code });
      return { code: 0, msg: '已更新' };
    }
    if (req.body?.dueDay !== undefined) {
      const dueDay = Number(req.body.dueDay);
      if (!Number.isFinite(dueDay) || Math.abs(dueDay) > 365) return { code: -1, msg: '截止日超出范围' };
      const dueDate = dateStr(new Date(Date.now() + Math.round(dueDay) * 86400_000));
      await query(`UPDATE ${table('incident_action')} SET due_date = ?, updated_at = ? WHERE id = ?`, [dueDate, nowStr, actionId]);
      audit(req, { summary: `改进项改期：${act.text} → ${dueDate}`, targetType: 'incident', targetId: id, targetName: row.code });
      return { code: 0, msg: '已改期', data: { dueDay: Math.round(dueDay) } };
    }
    return { code: -1, msg: '缺少 state 或 dueDay' };
  });
}
