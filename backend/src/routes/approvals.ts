// 变更审批接口：规则种子 + 申请单 + 四眼审批 + 批准后执行窗口内执行。
// 执行只调用现有接口（首期接入 domain.delete -> /api/domains/batch-del），
// 需要执行人重输密码，不绕过原有权限校验；未接入执行器的类型明确拒绝执行。

import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { requireLoginPassword } from '../lib/reauth.js';
import { parseJson, parseSqlTime, sqlTime } from '../lib/sqlTime.js';

const KINDS = ['domain', 'dns', 'cert', 'backup', 'task', 'site', 'directory'];
const ACTIONS = ['delete', 'update', 'create', 'disable', 'switch'];
const BASE: Record<string, number> = {
  'domain.delete': 45,
  'domain.update': 26,
  'domain.create': 16,
  'dns.delete': 38,
  'dns.update': 20,
  'dns.create': 14,
  'cert.switch': 30,
  'cert.delete': 28,
  'cert.create': 12,
  'backup.disable': 28,
  'backup.update': 16,
  'task.disable': 18,
  'task.update': 13,
  'site.update': 22,
  'directory.update': 30,
};
const KIND_LABEL: Record<string, string> = { domain: '域名', dns: '解析记录', cert: '证书', backup: '备份任务', task: '自动化任务', site: '站点配置', directory: '目录同步' };
const ACTION_LABEL: Record<string, string> = { delete: '删除', update: '修改', create: '新增', disable: '停用', switch: '切换' };

const DEFAULT_RULES = [
  {
    name: '删除类一律双人',
    note: '删除没有撤销键。域名、解析、证书的删除，都要另一个管理员确认。',
    kinds: ['domain', 'dns', 'cert'],
    min_score: 0,
    priority: 40,
    need: 2,
    roles: ['运维'],
    exclude_requester: 1,
    window_min: 30,
    ttl_hours: 48,
  },
  {
    name: '高风险变更',
    note: '评分 62 以上：影响面大、生产环境、或多个站点依赖。',
    kinds: ['domain', 'dns', 'cert', 'backup', 'task', 'site', 'directory'],
    min_score: 62,
    priority: 30,
    need: 2,
    roles: ['运维'],
    exclude_requester: 1,
    window_min: 30,
    ttl_hours: 48,
  },
  {
    name: '生产解析批量修改',
    note: '一次改 5 条以上的生产解析，需要一个人确认范围。',
    kinds: ['dns'],
    min_score: 46,
    priority: 20,
    need: 1,
    roles: ['运维'],
    exclude_requester: 1,
    window_min: 60,
    ttl_hours: 24,
  },
  {
    name: '低风险自助',
    note: '单条改动、非生产——不拦，但全部写审计并可留痕。',
    kinds: ['domain', 'dns', 'site', 'task'],
    min_score: 0,
    priority: 0,
    need: 0,
    roles: [],
    exclude_requester: 0,
    window_min: 120,
    ttl_hours: 24,
  },
];

function levelOf(score: number): string {
  if (score >= 78) return 'critical';
  if (score >= 62) return 'high';
  if (score >= 46) return 'medium';
  return 'low';
}

function needOf(level: string): { count: number; roles: string[]; excludeRequester: boolean } {
  if (level === 'critical' || level === 'high') return { count: 2, roles: ['运维'], excludeRequester: true };
  if (level === 'medium') return { count: 1, roles: ['运维'], excludeRequester: true };
  return { count: 0, roles: [], excludeRequester: false };
}

function scoreChange(kind: string, action: string, scope: any) {
  const factors: Array<{ label: string; points: number; note: string }> = [];
  const base = BASE[`${kind}.${action}`] ?? 16;
  factors.push({
    label: `${ACTION_LABEL[action]}${KIND_LABEL[kind]}`,
    points: base,
    note: action === 'delete' ? '删除之后，恢复只能靠备份' : '本身可控，但会影响正在运行的流量',
  });
  const n = Math.max(Number(scope.records || 0), Number(scope.domains || 0), Number(scope.nodes || 0), Number(scope.sites || 0));
  if (n > 1) factors.push({ label: `影响 ${n} 个对象`, points: Math.min(24, Math.round(Math.log2(n + 1) * 6)), note: n >= 10 ? '数量越多，逐个回滚越不现实' : '范围有限，可以逐条核对' });
  if (scope.production) factors.push({ label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' });
  if (Number(scope.sites || 0) > 0) factors.push({ label: `${Number(scope.sites)} 个站点依赖`, points: 10, note: '改了会连带影响站点，不只是解析本身' });
  if (scope.paid) factors.push({ label: '影响对外服务', points: 6, note: '有付费客户在用，故障需要对外解释' });
  const score = factors.reduce((s, f) => s + f.points, 0);
  return { level: levelOf(score), score, factors };
}

function ruleFromRow(r: any) {
  return {
    id: Number(r.id),
    name: String(r.name || ''),
    note: String(r.note || ''),
    kinds: parseJson<string[]>(r.kinds_json, []),
    minScore: Number(r.min_score || 0),
    priority: Number(r.priority || 0),
    need: Number(r.need || 0),
    roles: parseJson<string[]>(r.roles_json, []),
    excludeRequester: Number(r.exclude_requester) === 1,
    windowMin: Number(r.window_min || 30),
    ttlHours: Number(r.ttl_hours || 48),
    enabled: Number(r.enabled) === 1,
    hits30d: 0,
  };
}

function matchRule(rules: any[], kind: string, score: number) {
  return (
    rules
      .filter((r) => r.enabled && r.kinds.includes(kind) && score >= r.minScore)
      .sort((a, b) => b.priority - a.priority || b.minScore - a.minScore)[0] || null
  );
}

let rulesSeeding: Promise<void> | null = null;

async function readRules(): Promise<any[]> {
  let rows: any[] = await query(`SELECT * FROM ${table('approval_rule')} ORDER BY priority DESC, id ASC`);
  if (!rows.length) {
    // 首次启动时多个请求可能同时看到空表；用进程内单飞 Promise 避免重复插入默认规则。
    // 多进程同时初始化仍可能竞争，但默认规则按名称去重后的结果等价，且只发生在空库首启。
    if (!rulesSeeding) {
      rulesSeeding = (async () => {
        const again = await query(`SELECT id FROM ${table('approval_rule')} LIMIT 1`);
        if (again.length) return;
        const now = sqlTime(new Date());
        for (const r of DEFAULT_RULES) {
          await query(
            `INSERT INTO ${table('approval_rule')} (name, note, kinds_json, min_score, priority, need, roles_json, exclude_requester, window_min, ttl_hours, enabled, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
            [r.name, r.note, JSON.stringify(r.kinds), r.min_score, r.priority, r.need, JSON.stringify(r.roles), r.exclude_requester, r.window_min, r.ttl_hours, now],
          );
        }
      })().finally(() => {
        rulesSeeding = null;
      });
    }
    await rulesSeeding;
    rows = await query(`SELECT * FROM ${table('approval_rule')} ORDER BY priority DESC, id ASC`);
  }
  return rows.map(ruleFromRow);
}

function roleOf(user: any): string {
  if (Number(user.is_super || 0) === 1) return '管理员';
  return checkLevel(user, 2) ? '运维' : '普通用户';
}

function requestView(row: any, me: any, now: number) {
  const expireMs = row.expire_at ? parseSqlTime(row.expire_at) : 0;
  const windowUntil = row.window_until ? parseSqlTime(row.window_until) : 0;
  const createdMs = row.created_at ? parseSqlTime(row.created_at) : now;
  let state = String(row.state || 'pending');
  if ((state === 'pending' || state === 'approved') && expireMs && expireMs <= now) state = 'expired';
  const kind = String(row.kind || '');
  const action = String(row.action || '');
  const target = String(row.target || '');
  const scope = parseJson<any>(row.scope_json, {});
  const diff = parseJson<any[]>(row.diff_json, []);
  const payload = parseJson<any>(row.payload_json, {});
  const execution = parseJson<any>(row.execution_json, null);
  return {
    id: Number(row.id),
    no: String(row.no || ''),
    title: String(row.title || ''),
    reason: String(row.reason || ''),
    requester: { name: String(row.requester_name || ''), role: String(row.requester_role || '运维'), dept: '' },
    createdAt: String(row.created_at || ''),
    expireInSec: expireMs ? Math.max(0, Math.floor((expireMs - now) / 1000)) : 0,
    ttlHours: Number(row.ttl_hours || 48),
    change: {
      kind,
      action,
      label: `${ACTION_LABEL[action] || action}${KIND_LABEL[kind] || kind}`,
      target,
      diff,
      // 审批人必须看到真正会交给执行器的参数；只给 target 文本会让“申请 A、执行 B”无法核对。
      payload,
      scope: { records: 0, domains: 0, sites: 0, nodes: 0, production: false, paid: false, ...scope },
    },
    risk: parseJson<any>(row.risk_json, { level: 'low', score: 0, factors: [] }),
    need: {
      count: Number(row.need_count || 0),
      roles: parseJson<string[]>(row.need_roles_json, []),
      excludeRequester: Number(row.exclude_requester) === 1,
    },
    approvers: parseJson<any[]>(row.approvers_json, []),
    state,
    windowLeftSec: state === 'approved' && windowUntil ? Math.max(0, Math.floor((windowUntil - now) / 1000)) : undefined,
    windowMin: Number(row.window_min || 30),
    snapshot: state === 'approved' || state === 'done' ? { label: '执行时会按现有权限与目标存在性重新校验', ok: true } : undefined,
    execution: execution || undefined,
    urgent: Number(row.urgent || 0) === 1,
    review: Number(row.urgent || 0) === 1 ? { dueInSec: Math.max(0, Math.floor(((row.review_due_at ? parseSqlTime(row.review_due_at) : now) - now) / 1000)), done: Number(row.review_done || 0) === 1 } : undefined,
    stateNote: String(row.review_note || '') || undefined,
    related: [],
    source: '变更申请',
    canManage: me._admin,
    _createdMs: createdMs,
  };
}

function stripInternal(a: any) {
  delete a._createdMs;
  return a;
}

async function addDecision(requestId: number, who: string, act: string, note: string, costMin: number) {
  await query(
    `INSERT INTO ${table('approval_decision')} (request_id, at, who, act, note, cost_min) VALUES (?, ?, ?, ?, ?, ?)`,
    [requestId, sqlTime(new Date()), who, act, String(note || '').slice(0, 255), Math.max(0, Math.round(costMin))],
  );
}

/** 已接入的执行器：只调用现有接口，不绕过权限；执行人必须是管理员且重输密码 */
async function runExecutor(app: FastifyInstance, req: any, row: any, payload: any): Promise<{ ok: boolean; note: string }> {
  const key = `${row.kind}.${row.action}`;
  if (key !== 'domain.delete') {
    return { ok: false, note: `「${ACTION_LABEL[row.action] || row.action}${KIND_LABEL[row.kind] || row.kind}」暂未接入自动执行器，请回对应页面执行` };
  }
  const rawIds: any[] = Array.isArray(payload?.ids) ? payload.ids : payload?.id ? [payload.id] : [];
  const ids = rawIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return { ok: false, note: '审批单没有附带可执行的目标 id（payload.ids）' };
  // 用执行人身份签发一次性短令牌调用现有路由：权限、私有账户可见性、证书引用校验都按原接口走
  const token = (app as any).jwt.sign(
    {
      uid: Number(req.user.uid),
      username: req.user.username,
      level: Number(req.user.level),
      totp_open: Number(req.user.totp_open || 0),
      token_version: Number(req.user.token_version || 0),
      type: 'session',
      jti: `approval-exec:${row.id}:${randomUUID()}`,
    },
    { expiresIn: '60s' },
  );
  const res = await app.inject({
    method: 'POST',
    url: '/api/domains/batch-del',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    payload: { ids },
  });
  let body: any = {};
  try {
    body = res.json();
  } catch {
    body = { code: -1, msg: '执行接口返回无法解析' };
  }
  if (Number(body.code) !== 0) return { ok: false, note: String(body.msg || `执行失败（HTTP ${res.statusCode}）`) };
  return { ok: true, note: String(body.msg || `已删除 ${ids.length} 个域名`) };
}

export default async function approvalRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const isAdmin = (user: any) => checkLevel(user, 2);

  app.get('/api/approvals/overview', auth, async (req: any) => {
    const admin = isAdmin(req.user);
    const uid = Number(req.user.uid);
    const now = Date.now();
    const rules = await readRules();
    const rows: any[] = admin
      ? await query(`SELECT * FROM ${table('approval_request')} ORDER BY id DESC LIMIT 200`)
      : await query(`SELECT * FROM ${table('approval_request')} WHERE requester_uid = ? ORDER BY id DESC LIMIT 100`, [uid]);
    const me = { name: String(req.user.username || ''), role: roleOf(req.user), _admin: admin };
    const requesterIds = [...new Set(rows.map((r) => Number(r.requester_uid)).filter((n) => n > 0))];
    const requesterRoles = new Map<number, string>();
    if (requesterIds.length) {
      const users: any[] = await query(
        `SELECT id, level, is_super FROM ${table('user')} WHERE id IN (${requesterIds.map(() => '?').join(',')})`,
        requesterIds,
      );
      for (const u of users) requesterRoles.set(Number(u.id), roleOf(u));
    }
    const approvals: any[] = [];
    const expiredIds: number[] = [];
    const requesterUidOf = new Map<number, number>();
    for (const row of rows) {
      let state = String(row.state || 'pending');
      const expireMs = row.expire_at ? parseSqlTime(row.expire_at) : 0;
      if ((state === 'pending' || state === 'approved') && expireMs && expireMs <= now) {
        state = 'expired';
        expiredIds.push(Number(row.id));
      }
      requesterUidOf.set(Number(row.id), Number(row.requester_uid || 0));
      approvals.push(
        stripInternal(
          requestView(
            {
              ...row,
              state,
              requester_role: requesterRoles.get(Number(row.requester_uid)) || '运维',
            },
            me,
            now,
          ),
        ),
      );
    }
    // 过期的申请合并成一条 UPDATE，避免逐条往返和写放大
    if (expiredIds.length) {
      await query(
        `UPDATE ${table('approval_request')} SET state = 'expired', updated_at = ?
          WHERE id IN (${expiredIds.map(() => '?').join(',')}) AND state IN ('pending', 'approved')`,
        [sqlTime(new Date(now)), ...expiredIds],
      ).catch(() => undefined);
    }
    // 规则命中统计：近 30 天按 rule_id 统计（一次遍历建 Map，避免规则数 × 申请数）
    const since = now - 30 * 86400_000;
    const hitRows: any[] = admin
      ? await query(`SELECT rule_id FROM ${table('approval_request')} WHERE created_at >= ?`, [sqlTime(new Date(since))])
      : await query(`SELECT rule_id FROM ${table('approval_request')} WHERE created_at >= ? AND requester_uid = ?`, [sqlTime(new Date(since)), uid]);
    const hitByRule = new Map<number, number>();
    for (const h of hitRows) {
      const rid = Number(h.rule_id);
      hitByRule.set(rid, (hitByRule.get(rid) || 0) + 1);
    }
    for (const r of rules) r.hits30d = hitByRule.get(r.id) || 0;

    const decRows: any[] = admin
      ? await query(`SELECT * FROM ${table('approval_decision')} ORDER BY id DESC LIMIT 30`)
      : await query(
          `SELECT * FROM ${table('approval_decision')}
            WHERE request_id IN (SELECT id FROM ${table('approval_request')} WHERE requester_uid = ?)
            ORDER BY id DESC LIMIT 30`,
          [uid],
        );
    const reqNo = new Map<number, string>();
    const allRows: any[] = admin
      ? await query(`SELECT id, no, created_at, approved_at FROM ${table('approval_request')} ORDER BY id DESC LIMIT 500`)
      : await query(
          `SELECT id, no, created_at, approved_at FROM ${table('approval_request')}
            WHERE requester_uid = ? ORDER BY id DESC LIMIT 500`,
          [uid],
        );
    const rowById = new Map<number, any>();
    for (const r of allRows) {
      reqNo.set(Number(r.id), String(r.no || ''));
      rowById.set(Number(r.id), r);
    }
    const decisions = decRows.map((d) => ({
      at: String(d.at || ''),
      who: String(d.who || ''),
      act: String(d.act || ''),
      target: reqNo.get(Number(d.request_id)) || `#${d.request_id}`,
      note: String(d.note || ''),
      costMin: Number(d.cost_min || 0),
    }));
    const selfList = approvals
      .filter((a) => a.need.count === 0)
      .slice(0, 10)
      .map((a) => ({ at: a.createdAt, who: a.requester.name, act: a.change.label, target: a.change.target, score: a.risk.score }));
    const myRole = me.role;
    const pendingMine = approvals.filter(
      (a) => a.state === 'pending' && requesterUidOf.get(a.id) !== uid && (a.need.roles.length === 0 || a.need.roles.includes(myRole) || myRole === '管理员'),
    ).length;
    const myOpen = approvals.filter((a) => requesterUidOf.get(a.id) === uid && a.state === 'pending').length;
    const passed7d = approvals.filter((a) => (a.state === 'approved' || a.state === 'done') && parseSqlTime(a.createdAt) >= Date.now() - 7 * 86400_000).length;
    const waited = approvals.filter((a) => a.state === 'approved' || a.state === 'done').map((a) => {
      const row = rowById.get(a.id);
      return row ? Math.max(0, Math.round((parseSqlTime(String(row.approved_at || row.created_at)) - parseSqlTime(String(row.created_at))) / 60000)) : 0;
    });
    const avgWaitMin = waited.length ? Math.round(waited.reduce((s, n) => s + n, 0) / waited.length) : 0;
    return {
      code: 0,
      data: {
        approvals,
        rules,
        decisions,
        selfList,
        stats: {
          pendingMine,
          myOpen,
          passed7d,
          avgWaitMin,
          selfServed30d: approvals.filter((a) => a.need.count === 0 && parseSqlTime(a.createdAt) >= Date.now() - 30 * 86400_000).length,
          blocked30d: approvals.filter((a) => (a.state === 'rejected' || a.state === 'expired') && parseSqlTime(a.createdAt) >= Date.now() - 30 * 86400_000).length,
        },
        me: { name: me.name, role: me.role },
        canManage: admin,
      },
    };
  });

  app.post('/api/approvals/submit', auth, async (req: any) => {
    const d = req.body?.draft || req.body || {};
    const title = String(d.title || '').trim();
    const reason = String(d.reason || '').trim();
    const target = String(d.target || '').trim();
    if (!title) return { code: -1, msg: '写一句这次改什么' };
    if (reason.length < 8) return { code: -1, msg: '为什么改，至少写 8 个字' };
    if (!target) return { code: -1, msg: '填上具体对象' };
    const kind = String(d.kind || '');
    const action = String(d.action || '');
    if (!KINDS.includes(kind) || !ACTIONS.includes(action)) return { code: -1, msg: '变更类型或动作不合法' };
    let payload: any = null;
    if (d.payload && typeof d.payload === 'object') payload = d.payload;
    else if (typeof d.payload === 'string' && d.payload.trim()) {
      try {
        payload = JSON.parse(d.payload);
      } catch {
        return { code: -1, msg: '执行参数不是合法 JSON' };
      }
    }
    const payloadIds = Array.isArray(payload?.ids) ? payload.ids.length : payload?.id ? 1 : 0;
    const affected = Math.max(Number(d.records || 0) || 0, payloadIds);
    const scope = {
      records: affected,
      domains: kind === 'domain' ? affected : 0,
      nodes: kind === 'cert' ? affected : 0,
      sites: Math.max(Number(d.sites || 0) || 0, Array.isArray(payload?.sites) ? payload.sites.length : 0),
      // 生产/付费标记由申请人在浏览器里填写，不能作为风险评分的可信输入；无法核实就按更高风险计。
      production: true,
      paid: true,
    };
    const risk = scoreChange(kind, action, scope);
    const rules = await readRules();
    const rule = matchRule(rules, kind, risk.score);
    if (!rule) {
      return { code: -1, msg: '没有启用的审批规则覆盖这类变更，未命中规则不进入审批，请直接在对应页面操作' };
    }
    const now = new Date();
    const nowMs = now.getTime();
    const expireAt = new Date(nowMs + Math.max(1, Number(rule.ttlHours || 48)) * 3600_000);
    const needCount = Number(rule.need || 0);
    const state = needCount === 0 ? 'approved' : 'pending';
    const diff = [
      {
        key: '1',
        label: target.slice(0, 40),
        before: `${ACTION_LABEL[action]}${KIND_LABEL[kind]}：${target}`,
        after: action === 'delete' ? '（删除）' : '（按申请内容执行）',
        tone: action === 'delete' || action === 'disable' ? 'del' : 'mod',
      },
    ];
    const res: any = await query(
      `INSERT INTO ${table('approval_request')} (no, title, reason, requester_uid, requester_name, kind, action, target, payload_json, diff_json, scope_json, risk_json, state, need_count, need_roles_json, exclude_requester, ttl_hours, window_min, rule_id, approvers_json, created_at, expire_at, approved_at, window_until, updated_at)
       VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`,
      [
        title.slice(0, 160),
        reason,
        Number(req.user.uid),
        String(req.user.username || ''),
        kind,
        action,
        target.slice(0, 255),
        JSON.stringify(payload || {}),
        JSON.stringify(diff),
        JSON.stringify(scope),
        JSON.stringify(risk),
        state,
        needCount,
        JSON.stringify(rule.roles || []),
        rule.excludeRequester ? 1 : 0,
        Number(rule.ttlHours || 48),
        Number(rule.windowMin || 30),
        Number(rule.id),
        sqlTime(now),
        sqlTime(expireAt),
        state === 'approved' ? sqlTime(now) : null,
        state === 'approved' ? sqlTime(new Date(nowMs + Number(rule.windowMin || 30) * 60_000)) : null,
        sqlTime(now),
      ],
    );
    const id = Number(res?.insertId || 0);
    const no = `CHG-${now.getFullYear()}-${String(id).padStart(4, '0')}`;
    await query(`UPDATE ${table('approval_request')} SET no = ? WHERE id = ?`, [no, id]);
    audit(req, {
      module: 'approvals',
      action: 'approval.submit',
      targetType: 'approval_request',
      targetId: id,
      targetName: no,
      summary: `提交变更申请 ${no}：${title}（${risk.level} ${risk.score} 分，命中「${rule.name}」）`,
      detail: { kind, action, target, need: needCount },
    });
    return { code: 0, msg: state === 'approved' ? '命中低风险自助，已进入执行窗口' : '已提交，等待审批', data: { id, no, state } };
  });

  app.post('/api/approvals/decision', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以审批' };
    const id = Number(req.body?.id || 0);
    const decision = String(req.body?.decision || '');
    const note = String(req.body?.note || '').trim();
    const row: any = await queryOne(`SELECT * FROM ${table('approval_request')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '审批单不存在' };
    const now = Date.now();
    if (row.state !== 'pending') return { code: -1, msg: '这张单已经不在待批状态' };
    const expireMs = row.expire_at ? parseSqlTime(row.expire_at) : 0;
    if (expireMs && expireMs <= now) {
      await query(`UPDATE ${table('approval_request')} SET state = 'expired', updated_at = ? WHERE id = ?`, [sqlTime(new Date(now)), id]);
      return { code: -1, msg: '已经过期，需要重新申请' };
    }
    const meName = String(req.user.username || '');
    if (Number(row.exclude_requester) === 1 && Number(row.requester_uid) === Number(req.user.uid)) {
      return { code: -1, msg: '不能批自己发起的变更（四眼原则）' };
    }
    const needRoles = parseJson<string[]>(row.need_roles_json, []);
    const myRole = roleOf(req.user);
    if (needRoles.length && myRole !== '管理员' && !needRoles.includes(myRole)) {
      return { code: -1, msg: `这张单只允许 ${needRoles.join(' / ')} 审批` };
    }
    const approvers: any[] = parseJson<any[]>(row.approvers_json, []);
    if (approvers.some((a) => a.name === meName && a.state === 'ok')) return { code: -1, msg: '你已经批过了' };
    const costMin = Math.max(0, Math.round((now - parseSqlTime(String(row.created_at))) / 60000));
    const at = sqlTime(new Date(now));
    if (decision === 'reject') {
      if (!note) return { code: -1, msg: '驳回要写理由' };
      approvers.push({ name: meName, role: roleOf(req.user), state: 'no', at, note });
      const res: any = await query(`UPDATE ${table('approval_request')} SET state = 'rejected', approvers_json = ?, rejected_at = ?, updated_at = ? WHERE id = ? AND state = 'pending' AND COALESCE(approvers_json, '[]') = ?`, [
        JSON.stringify(approvers),
        at,
        at,
        id,
        String(row.approvers_json || '[]'),
      ]);
      if (!res || !res.affectedRows) return { code: -1, msg: '审批单状态已变化，请刷新后重试' };
      await addDecision(id, meName, '驳回', note, costMin);
      audit(req, { module: 'approvals', action: 'approval.reject', targetType: 'approval_request', targetId: id, targetName: row.no, summary: `驳回 ${row.no}：${row.title}`, detail: { note } });
      return { code: 0, msg: '已驳回', data: { state: 'rejected' } };
    }
    if (decision !== 'approve') return { code: -1, msg: '未知的审批动作' };
    approvers.push({ name: meName, role: roleOf(req.user), state: 'ok', at, note });
    const okCount = approvers.filter((a) => a.state === 'ok').length;
    const needCount = Number(row.need_count || 0);
    let state = 'pending';
    let approvedAt: string | null = null;
    let windowUntil: string | null = null;
    if (okCount >= needCount) {
      state = 'approved';
      approvedAt = at;
      windowUntil = sqlTime(new Date(now + Number(row.window_min || 30) * 60_000));
    }
    const res: any = await query(
      `UPDATE ${table('approval_request')} SET state = ?, approvers_json = ?, approved_at = COALESCE(?, approved_at), window_until = ?, updated_at = ? WHERE id = ? AND state = 'pending' AND COALESCE(approvers_json, '[]') = ?`,
      [state, JSON.stringify(approvers), approvedAt, windowUntil, at, id, String(row.approvers_json || '[]')],
    );
    if (!res || !res.affectedRows) return { code: -1, msg: '审批单状态已变化，请刷新后重试' };
    await addDecision(id, meName, '通过', note, costMin);
    audit(req, { module: 'approvals', action: 'approval.approve', targetType: 'approval_request', targetId: id, targetName: row.no, summary: `通过 ${row.no}：${row.title}（${okCount}/${needCount}）`, detail: { okCount, needCount } });
    return { code: 0, msg: state === 'approved' ? '已通过，进入执行窗口' : '已记录你的批准', data: { state, ok: okCount, need: needCount } };
  });

  app.post('/api/approvals/execute', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('approval_request')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '审批单不存在' };
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以执行变更' };
    const now = Date.now();
    let state = String(row.state || '');
    if (state === 'executing') {
      const started = row.updated_at ? parseSqlTime(row.updated_at) : 0;
      if (started && now - started < 10 * 60_000) return { code: -1, msg: '这张单正在执行，请稍后刷新' };
      const recovered: any = await query(`UPDATE ${table('approval_request')} SET state = 'approved', updated_at = ? WHERE id = ? AND state = 'executing'`, [sqlTime(new Date(now)), id]);
      if (!recovered || !recovered.affectedRows) return { code: -1, msg: '审批单状态已变化，请刷新后重试' };
      state = 'approved';
    }
    if (state !== 'approved') return { code: -1, msg: state === 'done' ? '这张单已经执行过了' : '还没批准完，不能执行' };
    const expireMs = row.expire_at ? parseSqlTime(row.expire_at) : 0;
    if (expireMs && expireMs <= now) {
      await query(`UPDATE ${table('approval_request')} SET state = 'expired', updated_at = ? WHERE id = ?`, [sqlTime(new Date(now)), id]);
      return { code: -1, msg: '审批单已过期，需要重新申请' };
    }
    const windowUntil = row.window_until ? parseSqlTime(row.window_until) : 0;
    if (windowUntil && windowUntil <= now) return { code: -1, msg: '执行窗口已过期，需要重新申请' };
    const pwdErr = await requireLoginPassword(Number(req.user.uid), req.body?.password, req, 'approval.execute');
    if (pwdErr) return { code: -1, msg: pwdErr };
    const claimAt = sqlTime(new Date(now));
    const claim: any = await query(`UPDATE ${table('approval_request')} SET state = 'executing', updated_at = ? WHERE id = ? AND state = 'approved'`, [claimAt, id]);
    if (!claim || !claim.affectedRows) return { code: -1, msg: '审批单状态已变化，请刷新后重试' };
    const payload = parseJson<any>(row.payload_json, {});
    let result: { ok: boolean; note: string };
    try {
      result = await runExecutor(app, req, row, payload);
    } catch (e: any) {
      result = { ok: false, note: String(e?.message || e) };
    }
    const at = sqlTime(new Date());
    const execution = { at, result: result.ok ? 'ok' : 'failed', note: result.note };
    if (result.ok) {
      await query(`UPDATE ${table('approval_request')} SET state = 'done', executed_at = ?, execution_json = ?, updated_at = ? WHERE id = ? AND state = 'executing'`, [at, JSON.stringify(execution), at, id]);
      await addDecision(id, String(req.user.username || ''), '执行', result.note, Math.max(0, Math.round((now - parseSqlTime(String(row.created_at))) / 60000)));
    } else {
      await query(`UPDATE ${table('approval_request')} SET state = 'approved', execution_json = ?, updated_at = ? WHERE id = ? AND state = 'executing'`, [JSON.stringify(execution), at, id]);
    }
    audit(req, {
      module: 'approvals',
      action: 'approval.execute',
      targetType: 'approval_request',
      targetId: id,
      targetName: row.no,
      summary: `${result.ok ? '执行' : '执行失败'} ${row.no}：${row.title}（${result.note}）`,
      detail: { ok: result.ok },
    });
    if (!result.ok) return { code: -1, msg: result.note, data: { state: 'approved', execution } };
    return { code: 0, msg: '已执行', data: { state: 'done', execution } };
  });

  app.post('/api/approvals/withdraw', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('approval_request')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '审批单不存在' };
    if (Number(row.requester_uid) !== Number(req.user.uid)) return { code: -1, msg: '只能撤回自己发起的申请' };
    if (row.state !== 'pending') return { code: -1, msg: '只有待批状态的申请可以撤回' };
    const at = sqlTime(new Date());
    const res: any = await query(`UPDATE ${table('approval_request')} SET state = 'withdrawn', withdrawn_at = ?, updated_at = ? WHERE id = ? AND state = 'pending'`, [at, at, id]);
    if (!res || !res.affectedRows) return { code: -1, msg: '只有待批状态的申请可以撤回' };
    await addDecision(id, String(req.user.username || ''), '撤回', '', Math.max(0, Math.round((Date.now() - parseSqlTime(String(row.created_at))) / 60000)));
    audit(req, { module: 'approvals', action: 'approval.withdraw', targetType: 'approval_request', targetId: id, targetName: row.no, summary: `撤回申请 ${row.no}：${row.title}` });
    return { code: 0, msg: '已撤回', data: { state: 'withdrawn' } };
  });

  app.post('/api/approvals/review', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以复核' };
    const id = Number(req.body?.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('approval_request')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '审批单不存在' };
    if (Number(row.urgent || 0) !== 1) return { code: -1, msg: '这张单不是紧急执行，没有待复核事项' };
    if (Number(row.review_done || 0) === 1) return { code: -1, msg: '已经复核过了' };
    const note = String(req.body?.note || '').trim().slice(0, 255);
    const res: any = await query(`UPDATE ${table('approval_request')} SET review_done = 1, review_note = ?, review_by = ?, updated_at = ? WHERE id = ? AND review_done = 0`, [note, String(req.user.username || ''), sqlTime(new Date()), id]);
    if (!res || !res.affectedRows) return { code: -1, msg: '已经复核过了' };
    await addDecision(id, String(req.user.username || ''), '复核', note, 0);
    audit(req, { module: 'approvals', action: 'approval.review', targetType: 'approval_request', targetId: id, targetName: row.no, summary: `复核紧急执行 ${row.no}`, detail: { note } });
    return { code: 0, msg: '已标记复核完成', data: { reviewDone: true } };
  });

  app.post('/api/approvals/rule', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以修改审批规则' };
    await readRules();
    const id = Number(req.body?.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('approval_rule')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '审批规则不存在' };
    const enabled = req.body?.enabled === undefined ? Number(row.enabled) !== 1 : !!req.body.enabled;
    await query(`UPDATE ${table('approval_rule')} SET enabled = ?, updated_at = ? WHERE id = ?`, [enabled ? 1 : 0, sqlTime(new Date()), id]);
    audit(req, {
      module: 'approvals',
      action: 'approval.rule.toggle',
      targetType: 'approval_rule',
      targetId: id,
      targetName: String(row.name || ''),
      summary: `${enabled ? '启用' : '停用'}审批规则「${row.name}」`,
      detail: { enabled },
    });
    return { code: 0, msg: enabled ? '规则已启用' : '规则已停用', data: { id, enabled } };
  });
}
