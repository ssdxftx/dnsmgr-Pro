// 值班与交接接口：排班 / 换班 / 催办 / 升级 / 静默 / 概览。
// 告警本身仍然是派生结果，这里只存排班、静默、催办升级记录与「已通知过谁」（oncall_alert_notify）。

import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { fmtDateTime } from '../lib/util.js';
import { addDays, dateStr, minAgo, parseSqlTime, shiftDateOf, sqlTime } from '../lib/sqlTime.js';
import { buildAlertOverview } from '../lib/alerts/overview.js';
import { findAlert } from '../lib/alerts/derive.js';
import { logNotifyChannel } from '../lib/notifyLog.js';

const SHIFT_START = 9;
const ROLES = ['primary', 'secondary', 'lead'];
const ROLE_LABEL: Record<string, string> = { primary: '一线', secondary: '二线', lead: '负责人' };
const KIND_LABEL: Record<string, string> = { cert: '证书', domain: '解析', site: '站点', task: '任务', account: '账户' };

const ROUTES = [
  { kind: '证书与部署', to: 'primary', note: '一线先判断是不是证书本身的问题' },
  { kind: '解析与站点', to: 'primary', note: '先看解析，再看回源' },
  { kind: '凭据与账户', to: 'secondary', note: '涉及账户权限，交给二线确认' },
  { kind: '任务与拨测', to: 'primary', note: '先确认任务状态，再看上游' },
];

function personOf(u: any) {
  const uid = Number(u?.id || u?.uid || 0);
  const level = Number(u?.level || 0);
  return {
    id: `u-${uid}`,
    name: String(u?.username || ''),
    role: level >= 2 ? '管理员' : '运维',
    dept: '',
    hue: (uid * 47 + 120) % 360,
  };
}

function shiftDateOfOffset(offset: number, now = new Date()): string {
  const base = shiftDateOf(now, SHIFT_START);
  return dateStr(addDays(base, offset));
}

async function onDutyPrimary(now = new Date()): Promise<any | null> {
  const date = dateStr(shiftDateOf(now, SHIFT_START));
  const row: any = await queryOne(`SELECT * FROM ${table('oncall_shift')} WHERE shift_date = ? AND role = 'primary'`, [date]);
  if (!row || !Number(row.uid)) return null;
  return row;
}

async function upsertNag(alertId: number, patch: { nags?: number; escalatedTo?: string }): Promise<any> {
  const cur: any = await queryOne(`SELECT * FROM ${table('oncall_nag')} WHERE alert_id = ?`, [alertId]);
  const nowStr = sqlTime();
  if (!cur) {
    await query(
      `INSERT INTO ${table('oncall_nag')} (alert_id, nags, escalated_to, escalated_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      [alertId, Number(patch.nags || 0), patch.escalatedTo || '', patch.escalatedTo ? nowStr : null, nowStr],
    );
  } else {
    await query(
      `UPDATE ${table('oncall_nag')} SET nags = ?, escalated_to = ?, escalated_at = ?, updated_at = ? WHERE alert_id = ?`,
      [
        patch.nags !== undefined ? patch.nags : Number(cur.nags || 0),
        patch.escalatedTo !== undefined ? patch.escalatedTo : cur.escalated_to || '',
        patch.escalatedTo ? nowStr : cur.escalated_at,
        nowStr,
        alertId,
      ],
    );
  }
  return (await queryOne(`SELECT * FROM ${table('oncall_nag')} WHERE alert_id = ?`, [alertId])) || { nags: 0 };
}

export default async function oncallRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const isAdmin = (user: any) => checkLevel(user, 2);

  app.get('/api/oncall/overview', auth, async (req: any) => {
    const now = new Date();
    const nowMs = now.getTime();
    const admin = isAdmin(req.user);
    const curOffset = now.getHours() < SHIFT_START ? -1 : 0;
    const offsets = Array.from({ length: 7 }, (_, i) => curOffset + i);
    const dates = offsets.map((o) => shiftDateOfOffset(o, now));
    const rows: any[] = dates.length
      ? await query(`SELECT * FROM ${table('oncall_shift')} WHERE shift_date >= ? AND shift_date <= ?`, [dates[0], dates[dates.length - 1]])
      : [];

    const users: any[] = admin ? await query(`SELECT id, username, level, status FROM ${table('user')} WHERE status = 1 ORDER BY id ASC LIMIT 200`) : [];
    const userMap = new Map(users.map((u) => [Number(u.id), u]));
    const byDate = new Map<string, any[]>();
    for (const r of rows) {
      if (!byDate.has(r.shift_date)) byDate.set(r.shift_date, []);
      byDate.get(r.shift_date)!.push(r);
    }
    const days = offsets.map((offset, i) => {
      const list = byDate.get(dates[i]) || [];
      const slots: any[] = [];
      for (const role of ROLES) {
        const r = list.find((x) => x.role === role);
        if (!r) continue;
        if (!admin && Number(r.uid) !== Number(req.user.uid)) continue;
        const u = userMap.get(Number(r.uid)) || { id: Number(r.uid), username: r.username, level: 0 };
        slots.push({
          role,
          person: personOf(u),
          swapped: Number(r.swapped) === 1 || undefined,
          note: r.note || undefined,
          coverFor: r.cover_for || undefined,
        });
      }
      return { offset, slots };
    });

    const overview = await buildAlertOverview(req.user);
    const visibleAlertIds = (overview.alerts || []).map((a: any) => Number(a.id)).filter((n: number) => n > 0);
    const nagRows: any[] = admin
      ? await query(`SELECT * FROM ${table('oncall_nag')}`)
      : visibleAlertIds.length
        ? await query(
            `SELECT * FROM ${table('oncall_nag')} WHERE alert_id IN (${visibleAlertIds.map(() => '?').join(',')})`,
            visibleAlertIds,
          )
        : [];
    const nagMap = new Map(nagRows.map((r) => [Number(r.alert_id), r]));
    const escRows: any[] = admin ? await query(`SELECT * FROM ${table('oncall_escalation')} ORDER BY level ASC`) : [];
    const escalations = escRows.map((e) => ({
      level: Number(e.level),
      afterMin: Number(e.after_min),
      who: e.who,
      how: e.how,
      note: e.note,
    }));
    const firstAfter = escalations[0]?.afterMin || 5;
    const primary = days.flatMap((d) => (d.offset === curOffset ? d.slots : [])).find((s) => s.role === 'primary');
    const toName = primary?.person?.name || '未排班';

    const openAlerts = (overview.alerts || []).filter((a: any) => a.state !== 'resolved' && a.state !== 'false');
    const recentAlerts = openAlerts.filter((a: any) => Number(a.startMinAgo || 0) <= 1440);
    const kindOfTarget = (a: any) => {
      const k = String(a?.target?.kind || '');
      if (k === 'cert') return 'watch';
      if (k === 'account') return 'change';
      if (k === 'task') return 'todo';
      return 'watch';
    };
    const handoff = recentAlerts.map((a: any) => {
      const nag = nagMap.get(Number(a.id));
      const acked = !!a.ackMinAgo || a.state === 'acked';
      return {
        id: Number(a.id),
        kind: kindOfTarget(a),
        title: a.title,
        why: a.summary || '',
        risk: '',
        from: '系统',
        to: toName,
        atMinAgo: Number(a.startMinAgo || 0),
        ack: acked,
        ackAtMinAgo: typeof a.ackMinAgo === 'number' ? a.ackMinAgo : undefined,
        escalateAfterMin: firstAfter,
        escalatedTo: nag?.escalated_to || undefined,
        nags: Number(nag?.nags || 0),
        ref: { label: '告警中心', path: '/v2/alerts' },
      };
    });
    const alarms = recentAlerts.map((a: any) => ({
      id: Number(a.id),
      atMinAgo: Number(a.startMinAgo || 0),
      kind: KIND_LABEL[a?.target?.kind || ''] || '告警',
      title: a.title,
      detail: a.summary || '',
      ackMin: typeof a.ackMinAgo === 'number' ? a.ackMinAgo : undefined,
      by: a.ackBy || undefined,
    }));

    const sharedRows: any[] = admin
      ? await query(`SELECT * FROM ${table('oncall_silence')} WHERE until_at > ? ORDER BY until_at ASC`, [sqlTime(now)])
      : await query(
          `SELECT * FROM ${table('oncall_silence')} WHERE until_at > ? AND by_uid = ? ORDER BY until_at ASC`,
          [sqlTime(now), Number(req.user.uid || 0)],
        );
    const silences = sharedRows.map((s) => ({
      id: Number(s.id),
      target: s.target,
      inMin: Math.max(0, Math.round((parseSqlTime(s.until_at) - nowMs) / 60000)),
      durationMin: Number(s.duration_min || 0),
      reason: s.reason,
      by: s.by_name || '',
      extended: Number(s.extended || 0),
    }));

    const logRows: any[] = admin
      ? await query(
          `SELECT username, summary, addtime FROM ${table('audit_log')} WHERE module = 'oncall' ORDER BY id DESC LIMIT 8`,
        ).catch(() => [])
      : await query(
          `SELECT username, summary, addtime FROM ${table('audit_log')}
            WHERE module = 'oncall' AND uid = ? ORDER BY id DESC LIMIT 8`,
          [Number(req.user.uid || 0)],
        ).catch(() => []);
    const history = logRows.map((l) => ({
      atMinAgo: minAgo(l.addtime, nowMs),
      summary: String(l.summary || ''),
      by: String(l.username || ''),
    }));

    const members = users.map((u) => personOf(u));

    return {
      code: 0,
      data: {
        days,
        handoff,
        escalations,
        routes: ROUTES,
        leaves: [],
        silences,
        alarms,
        history,
        me: { name: String(req.user?.username || ''), role: isAdmin(req.user) ? '管理员' : '运维', uid: Number(req.user?.uid || 0) },
        members,
        canManage: isAdmin(req.user),
        shiftStartHour: SHIFT_START,
        scannedAt: fmtDateTime(),
      },
    };
  });

  // 排班：管理员给某天某个角色指定值班人（offset 相对当前值班日）
  app.post('/api/oncall/shift', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以调整排班' };
    const offset = Number(req.body?.offset);
    const role = String(req.body?.role || '');
    const username = String(req.body?.username || '').trim();
    if (!Number.isFinite(offset) || offset < -7 || offset > 30) return { code: -1, msg: '日期超出可排班范围' };
    if (!ROLES.includes(role)) return { code: -1, msg: '角色只能是 primary / secondary / lead' };
    if (!username) return { code: -1, msg: '选择值班人' };
    const u: any = await queryOne(`SELECT id, username, level FROM ${table('user')} WHERE username = ? AND status = 1`, [username]);
    if (!u) return { code: -1, msg: `用户 ${username} 不存在或已停用` };
    const date = shiftDateOfOffset(offset, new Date());
    const nowStr = sqlTime();
    const exist: any = await queryOne(`SELECT id FROM ${table('oncall_shift')} WHERE shift_date = ? AND role = ?`, [date, role]);
    if (exist) {
      await query(
        `UPDATE ${table('oncall_shift')} SET uid = ?, username = ?, swapped = 0, cover_for = '', note = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
        [Number(u.id), u.username, String(req.body?.note || '').slice(0, 255), Number(req.user.uid), nowStr, Number(exist.id)],
      );
    } else {
      await query(
        `INSERT INTO ${table('oncall_shift')} (shift_date, role, uid, username, swapped, cover_for, note, updated_by, updated_at)
         VALUES (?, ?, ?, ?, 0, '', ?, ?, ?)`,
        [date, role, Number(u.id), u.username, String(req.body?.note || '').slice(0, 255), Number(req.user.uid), nowStr],
      );
    }
    audit(req, {
      summary: `排班：${date} ${ROLE_LABEL[role]} → ${u.username}`,
      targetType: 'oncall_shift',
      targetId: `${date}:${role}`,
      targetName: u.username,
    });
    return { code: 0, msg: `已安排 ${u.username} 值 ${date} 的${ROLE_LABEL[role]}班`, data: { date, role, username: u.username } };
  });

  // 换班：把自己当天的一个班换给另一个人（管理员可代办：改自己名下或指定 from? 这里按当前用户自己的班）
  app.post('/api/oncall/swap', auth, async (req: any) => {
    const offset = Number(req.body?.offset);
    const withWho = String(req.body?.withWho || '').trim();
    const reason = String(req.body?.reason || '').trim();
    if (!Number.isFinite(offset)) return { code: -1, msg: '选择要换的班次日期' };
    if (!withWho) return { code: -1, msg: '选一个换班的人' };
    if (withWho === String(req.user.username || '')) return { code: -1, msg: '不能和自己换班' };
    if (reason.length < 6) return { code: -1, msg: '写一句原因，对方才好判断要不要接' };
    const target: any = await queryOne(`SELECT id, username FROM ${table('user')} WHERE username = ? AND status = 1`, [withWho]);
    if (!target) return { code: -1, msg: `用户 ${withWho} 不存在或已停用` };
    const date = shiftDateOfOffset(offset, new Date());
    const mine: any = await queryOne(
      `SELECT * FROM ${table('oncall_shift')} WHERE shift_date = ? AND uid = ? ORDER BY role ASC LIMIT 1`,
      [date, Number(req.user.uid)],
    );
    if (!mine) {
      if (!isAdmin(req.user)) return { code: -1, msg: '这一天没有你的班次' };
      return { code: -1, msg: '这一天没有登记在你名下的班次；管理员调整排班请直接改班表' };
    }
    const nowStr = sqlTime();
    await query(
      `UPDATE ${table('oncall_shift')} SET uid = ?, username = ?, swapped = 1, cover_for = ?, note = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
      [Number(target.id), target.username, mine.username, reason.slice(0, 255), Number(req.user.uid), nowStr, Number(mine.id)],
    );
    logNotifyChannel('oncall', 'oncall.swap', 'inapp', true, `${mine.username} 把 ${date} 的${ROLE_LABEL[mine.role]}班换给 ${target.username}：${reason.slice(0, 80)}`, {
      date,
      role: mine.role,
      from: mine.username,
      to: target.username,
    });
    audit(req, {
      summary: `换班：${date} ${ROLE_LABEL[mine.role]} ${mine.username} → ${target.username}（${reason.slice(0, 60)}）`,
      targetType: 'oncall_shift',
      targetId: `${date}:${mine.role}`,
      targetName: target.username,
      detail: { reason },
    });
    return { code: 0, msg: `已换班：${date} 的${ROLE_LABEL[mine.role]}班由 ${target.username} 接替`, data: { date, role: mine.role, to: target.username } };
  });

  // 催办：给当前一线值班人发一条系统内提醒并计数（同一告警可多次催）
  app.post('/api/oncall/nag', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    if (!id) return { code: -1, msg: '缺少告警编号' };
    const alert = await findAlert(req.user, id);
    if (!alert) return { code: -1, msg: '这条告警已经不存在或已恢复' };
    const primary: any = await onDutyPrimary(new Date());
    if (!primary) return { code: -1, msg: '当前没有一线值班人，先在排班表里安排' };
    const cur: any = await queryOne(`SELECT * FROM ${table('oncall_nag')} WHERE alert_id = ?`, [id]);
    const nags = Number(cur?.nags || 0) + 1;
    await upsertNag(id, { nags });
    logNotifyChannel('oncall', 'oncall.nag', 'inapp', true, `催办第 ${nags} 次：${primary.username} 尚未确认「${alert.title}」`, {
      alert_id: id,
      to: primary.username,
      nags,
    });
    audit(req, { summary: `催办告警：${alert.title}（第 ${nags} 次，${primary.username}）`, targetType: 'alert', targetId: id, targetName: alert.title });
    return { code: 0, msg: `已提醒 ${primary.username}，第 ${nags} 次`, data: { id, nags, to: primary.username } };
  });

  // 升级：把告警升级给指定的人（通常是二线或负责人），记录升级对象与时间
  app.post('/api/oncall/escalate', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const to = String(req.body?.to || '').trim();
    if (!id) return { code: -1, msg: '缺少告警编号' };
    if (!to) return { code: -1, msg: '选择升级给谁' };
    const alert = await findAlert(req.user, id);
    if (!alert) return { code: -1, msg: '这条告警已经不存在或已恢复' };
    const target: any = await queryOne(`SELECT id, username FROM ${table('user')} WHERE username = ? AND status = 1`, [to]);
    if (!target) return { code: -1, msg: `用户 ${to} 不存在或已停用` };
    await upsertNag(id, { escalatedTo: to });
    logNotifyChannel('oncall', 'oncall.escalate', 'inapp', true, `告警升级给 ${to}：${alert.title}`, { alert_id: id, to });
    audit(req, { summary: `升级告警：${alert.title} → ${to}`, targetType: 'alert', targetId: id, targetName: alert.title, detail: { to } });
    return { code: 0, msg: `已升级给 ${to}`, data: { id, to } };
  });

  // 值班台静默：到期自动失效（overview 只返回未到期的）；静默期间新告警不推送也不记已通知
  app.post('/api/oncall/silence', auth, async (req: any) => {
    const target = String(req.body?.target || '全部告警').trim().slice(0, 160) || '全部告警';
    // 只有管理员能设置「全部告警」的全局静默：该静默在 scanOncallAlerts 里对所有告警全局生效，
    // 若放开给普通用户，任何一个登录用户都能让全站一线告警静默最长 24 小时。
    if (!isAdmin(req.user) && (target === '全部告警' || target === '*')) {
      return { code: -1, msg: '仅管理员可设置「全部告警」的全局静默，请选择具体范围（证书/解析记录/站点/账户）' };
    }
    if (!isAdmin(req.user) && !['证书', '解析', '解析记录', '站点', '任务', '账户'].includes(target)) {
      return { code: -1, msg: '普通用户只能按类别静默，不能指定任意对象名' };
    }
    const minutes = Number(req.body?.minutes || 0);
    const reason = String(req.body?.reason || '').trim();
    if (!Number.isFinite(minutes) || minutes < 1) return { code: -1, msg: '静默时长要大于 0' };
    if (minutes > 1440) return { code: -1, msg: '静默最长 24 小时' };
    if (!reason) return { code: -1, msg: '写清为什么静默，事后要能对上' };
    const now = new Date();
    const until = sqlTime(new Date(now.getTime() + minutes * 60_000));
    const res: any = await query(
      `INSERT INTO ${table('oncall_silence')} (target, until_at, duration_min, reason, by_name, by_uid, extended, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [target, until, Math.round(minutes), reason.slice(0, 255), String(req.user.username || ''), Number(req.user.uid || 0), sqlTime(now)],
    );
    const id = Number(res?.insertId || 0);
    audit(req, { summary: `值班静默 ${Math.round(minutes)} 分钟：${target}`, targetType: 'oncall_silence', targetId: id, targetName: target, detail: { reason } });
    return { code: 0, msg: `已静默 ${Math.round(minutes)} 分钟，期间告警仍会记录`, data: { id, until } };
  });

  app.post('/api/oncall/silence/extend', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    if (!id) return { code: -1, msg: '缺少静默编号' };
    const row: any = await queryOne(`SELECT * FROM ${table('oncall_silence')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '这条静默记录不存在' };
    // 非管理员只能延长自己发起、且非全局的静默，避免越权延长他人的全局静默。
    if (
      !isAdmin(req.user) &&
      (Number(row.by_uid || 0) !== Number(req.user.uid || 0) || String(row.target || '') === '全部告警' || String(row.target || '') === '*')
    ) {
      return { code: -1, msg: '只能延长自己发起的具体范围静默' };
    }
    const untilMs = parseSqlTime(row.until_at);
    if (!untilMs || untilMs <= Date.now()) return { code: -1, msg: '这条静默已经到期，重新设置一条即可' };
    const add = Math.max(1, Math.min(240, Number(req.body?.minutes || 30)));
    const nextUntil = sqlTime(new Date(untilMs + add * 60_000));
    const total = Number(row.duration_min || 0) + add;
    if (total > 1440) return { code: -1, msg: '静默总时长不能超过 24 小时' };
    await query(`UPDATE ${table('oncall_silence')} SET until_at = ?, duration_min = ?, extended = extended + 1 WHERE id = ?`, [
      nextUntil,
      total,
      id,
    ]);
    audit(req, { summary: `延长值班静默 ${add} 分钟：${row.target}`, targetType: 'oncall_silence', targetId: id, targetName: row.target });
    return { code: 0, msg: `已延长 ${add} 分钟`, data: { id, durationMin: total, extended: Number(row.extended || 0) + 1 } };
  });
}
