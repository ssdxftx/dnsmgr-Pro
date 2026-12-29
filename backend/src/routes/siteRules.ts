// 站点策略接口：跨站点统一定义「强制 HTTPS / 缓存时长」两类规则，并逐站点下发到 CDN 厂商。
// 规则只做首期两类；不支持的站点/条件在保存时明确拒绝，下发失败保留厂商报错写入 site_rule_apply。

import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { buildSites, parseSiteKey } from '../lib/cdn/sites.js';
import { parseJson, sqlTime } from '../lib/sqlTime.js';
import {
  runRuleDispatch,
  siteSupportsRules,
  type SiteRulePolicy,
  type SiteRuleSite,
} from '../lib/siteRules/apply.js';

const GROUPS = ['security', 'cache', 'origin', 'access'];
const ACTION_TYPES = ['forceHttps', 'cacheTTL'];

function rowToPolicy(row: any): SiteRulePolicy {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    group: String(row.group_name || 'security'),
    priority: Number(row.priority || 50),
    enabled: Number(row.enabled) === 1,
    conditions: parseJson<any[]>(row.conditions_json, []),
    action: { type: String(row.action_type || ''), value: String(row.action_value || '') },
    scope: row.scope === 'sites' ? 'sites' : 'all',
    siteIds: parseJson<string[]>(row.site_ids_json, []),
    note: String(row.note || ''),
    updatedAt: String(row.updated_at || ''),
    updatedBy: String(row.updated_by_name || ''),
  };
}

async function loadRuleSites(user: any): Promise<SiteRuleSite[]> {
  const { sites } = await buildSites(user);
  const parsedSites = sites
    .map((s) => ({ site: s, parsed: parseSiteKey(String(s.id)) }))
    .filter((x): x is { site: any; parsed: NonNullable<ReturnType<typeof parseSiteKey>> } => !!x.parsed);
  const aids = [...new Set(parsedSites.map((x) => x.parsed.aid))];
  const domainsByKey = new Map<string, Array<{ id: number; name: string }>>();
  if (aids.length) {
    // 一次取回当前可见账户的域名，再按 aid+zone 分组；避免每个站点单独查询。
    const rows: any[] = await query(
      `SELECT id, aid, zone_id, name FROM ${table('cdn_domain')} WHERE aid IN (${aids.map(() => '?').join(',')}) ORDER BY id ASC`,
      aids,
    );
    for (const r of rows) {
      const key = `${Number(r.aid)}:${String(r.zone_id || '')}`;
      if (!domainsByKey.has(key)) domainsByKey.set(key, []);
      domainsByKey.get(key)!.push({ id: Number(r.id), name: String(r.name || '') });
    }
  }
  const out: SiteRuleSite[] = [];
  for (const s of sites) {
    const parsed = parseSiteKey(String(s.id));
    const domains = parsed ? domainsByKey.get(`${parsed.aid}:${parsed.zoneId}`) || [] : [];
    out.push({
      id: String(s.id),
      name: String(s.name || ''),
      provider: String(s.providerName || ''),
      route: String(s.route || ''),
      status: String(s.status || ''),
      domains,
    });
  }
  return out;
}

export default async function siteRuleRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const isAdmin = (user: any) => checkLevel(user, 2);

  app.get('/api/site-rules/overview', auth, async (req: any) => {
    const sites = await loadRuleSites(req.user);
    const admin = isAdmin(req.user);
    const visibleSiteIds = new Set(sites.map((s) => s.id));
    const rows: any[] = await query(`SELECT * FROM ${table('site_rule')} ORDER BY priority ASC, id ASC`);
    const applies: any[] = await query(`SELECT * FROM ${table('site_rule_apply')} ORDER BY id DESC LIMIT 2000`);
    const latest = new Map<string, any>();
    for (const a of applies) {
      const key = `${Number(a.rule_id)}:${String(a.site_id)}`;
      if (!latest.has(key)) latest.set(key, a);
    }
    const failures: Record<string, string> = {};
    const policies = rows
      .map((row) => rowToPolicy(row))
      .filter((p) => admin || p.scope === 'all' || p.siteIds.some((id) => visibleSiteIds.has(id)))
      .map((rawPolicy) => {
      // 非管理员只能看到当前可见站点相关的策略与站点 ID，避免泄露其他账户的站点标识。
      const p = admin ? rawPolicy : { ...rawPolicy, siteIds: rawPolicy.siteIds.filter((id) => visibleSiteIds.has(id)) };
      const dispatch: Record<string, string> = {};
      const targets = p.scope === 'all' ? sites : sites.filter((s) => p.siteIds.includes(s.id));
      for (const s of targets) {
        const rec = latest.get(`${p.id}:${s.id}`);
        if (!siteSupportsRules(s)) {
          dispatch[s.id] = 'na';
          continue;
        }
        if (!rec) {
          dispatch[s.id] = p.enabled ? 'missing' : 'synced';
          if (p.enabled) failures[`${p.id}:${s.id}`] = '还没有下发过，点「重新下发」或保存策略';
          continue;
        }
        dispatch[s.id] = String(rec.status || 'failed');
        if (rec.status === 'failed') failures[`${p.id}:${s.id}`] = String(rec.error || '厂商返回失败');
      }
      return { ...p, hits7d: 0, dispatch };
    });
    return {
      code: 0,
      data: {
        policies,
        sites: sites.map((s) => ({ id: s.id, name: s.name, provider: s.provider, status: s.status, route: s.route })),
        failures,
        canManage: isAdmin(req.user),
      },
    };
  });

  app.post('/api/site-rules/save', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以修改站点策略' };
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return { code: -1, msg: '给策略起个名字' };
    if (name.length > 80) return { code: -1, msg: '策略名不能超过 80 个字' };
    const group = GROUPS.includes(String(b.group)) ? String(b.group) : 'security';
    const actionType = String(b.action?.type || '');
    if (!ACTION_TYPES.includes(actionType)) {
      return { code: -1, msg: '首期只支持「强制 HTTPS」与「缓存时长」两类策略，其余动作暂不下发' };
    }
    const rawConds = Array.isArray(b.conditions) ? b.conditions : [];
    const conditions: Array<{ field: string; op: string; value: string }> = [];
    for (const c of rawConds) {
      const field = String(c?.field || '');
      const op = String(c?.op || '');
      const value = String(c?.value || '').trim();
      if (!['host', 'path', 'method', 'ua', 'geo', 'ext'].includes(field) || !['eq', 'prefix', 'suffix', 'contains', 'regex'].includes(op)) {
        return { code: -1, msg: '条件字段或操作符不合法' };
      }
      if (!value) return { code: -1, msg: '有条件没填值' };
      conditions.push({ field, op, value });
    }
    let actionValue = String(b.action?.value ?? '').trim();
    if (actionType === 'forceHttps') {
      if (conditions.length) return { code: -1, msg: '强制 HTTPS 是站点级开关，首期不支持按条件下发；需要按路径生效请改用其他产品能力' };
      actionValue = '';
    } else {
      if (conditions.length > 1 || (conditions.length === 1 && (conditions[0].field !== 'path' || !['eq', 'prefix'].includes(conditions[0].op)))) {
        return { code: -1, msg: '缓存策略首期只支持一条路径条件（等于 / 开头是），留空表示整站' };
      }
      const ttl = Number(actionValue);
      if (!Number.isInteger(ttl) || ttl < 1 || ttl > 31536000) return { code: -1, msg: '缓存时长需要是 1–31536000 秒的整数' };
      actionValue = String(ttl);
    }
    const priority = Number(b.priority ?? 50);
    if (!Number.isInteger(priority) || priority < 1 || priority > 999) return { code: -1, msg: '优先级需要是 1–999 的整数' };
    const scope = b.scope === 'sites' ? 'sites' : 'all';
    const sites = await loadRuleSites(req.user);
    const siteIds: string[] = Array.isArray(b.siteIds) ? [...new Set((b.siteIds as any[]).map(String))] : [];
    if (scope === 'sites') {
      if (!siteIds.length) return { code: -1, msg: '选「指定站点」时至少勾一个站点' };
      const known = new Set(sites.map((s) => s.id));
      if (siteIds.some((id) => !known.has(id))) return { code: -1, msg: '所选站点不存在或当前账号无权访问' };
    }
    const note = String(b.note || '').trim().slice(0, 255);
    const enabled = b.enabled === undefined ? true : !!b.enabled;
    const now = sqlTime(new Date());
    const id = Number(b.id || 0);
    let ruleId = id;
    let oldPolicy: SiteRulePolicy | null = null;
    let res = { synced: 0, failed: 0, na: 0, failures: [] as Array<{ siteId: string; error: string }> };
    if (id > 0) {
      const exists: any = await queryOne(`SELECT * FROM ${table('site_rule')} WHERE id = ?`, [id]);
      if (!exists) return { code: -1, msg: '策略不存在' };
      oldPolicy = rowToPolicy(exists);
      // 编辑策略可能换动作/换目标/停用：先撤销旧动作，失败则不改库，保留重试依据。
      if (oldPolicy.enabled) {
        const oldTargets = oldPolicy.scope === 'all' ? sites : sites.filter((s) => oldPolicy!.siteIds.includes(s.id));
        const newTargets = enabled ? (scope === 'all' ? sites : sites.filter((s) => siteIds.includes(s.id))) : [];
        const newIds = new Set(newTargets.map((s) => s.id));
        const removeIds =
          oldPolicy.action.type !== actionType || !enabled
            ? oldTargets.map((s) => s.id)
            : oldTargets.filter((s) => !newIds.has(s.id)).map((s) => s.id);
        if (removeIds.length) {
          const oldOnly: SiteRulePolicy = { ...oldPolicy, scope: 'sites', siteIds: removeIds };
          const removed = await runRuleDispatch(oldOnly, sites, req.user, 'remove');
          res.synced += removed.synced;
          res.failed += removed.failed;
          res.na += removed.na;
          res.failures.push(...removed.failures);
          if (removed.failed) {
            return { code: -1, msg: `旧策略有 ${removed.failed} 个站点撤销失败，策略未修改，请重试`, data: res };
          }
        }
      }
      await query(
        `UPDATE ${table('site_rule')} SET name = ?, group_name = ?, priority = ?, enabled = ?, conditions_json = ?, action_type = ?, action_value = ?, scope = ?, site_ids_json = ?, note = ?, updated_by = ?, updated_by_name = ?, updated_at = ? WHERE id = ?`,
        [name, group, priority, enabled ? 1 : 0, JSON.stringify(conditions), actionType, actionValue, scope, JSON.stringify(scope === 'sites' ? siteIds : []), note, Number(req.user.uid || 0), String(req.user.username || ''), now, id],
      );
    } else {
      const res: any = await query(
        `INSERT INTO ${table('site_rule')} (name, group_name, priority, enabled, conditions_json, action_type, action_value, scope, site_ids_json, note, updated_by, updated_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [name, group, priority, enabled ? 1 : 0, JSON.stringify(conditions), actionType, actionValue, scope, JSON.stringify(scope === 'sites' ? siteIds : []), note, Number(req.user.uid || 0), String(req.user.username || ''), now, now],
      );
      ruleId = Number(res?.insertId || 0);
    }
    const row: any = await queryOne(`SELECT * FROM ${table('site_rule')} WHERE id = ?`, [ruleId]);
    const policy = rowToPolicy(row);
    if (policy.enabled) {
      const applied = await runRuleDispatch(policy, sites, req.user, 'apply');
      res.synced += applied.synced;
      res.failed += applied.failed;
      res.na += applied.na;
      res.failures.push(...applied.failures);
    }
    audit(req, {
      module: 'site-rules',
      action: id > 0 ? 'siteRule.update' : 'siteRule.create',
      targetType: 'site_rule',
      targetId: ruleId,
      targetName: name,
      summary: `${id > 0 ? '修改' : '新建'}站点策略「${name}」并下发（成功 ${res.synced}，失败 ${res.failed}，不适用 ${res.na}）`,
      detail: { actionType, actionValue, scope, siteIds: scope === 'sites' ? siteIds : [], synced: res.synced, failed: res.failed, na: res.na },
    });
    return {
      code: 0,
      msg: policy.enabled
        ? res.failed
          ? `策略已保存，${res.failed} 个站点下发失败`
          : res.synced
            ? `策略已保存并下发到 ${res.synced} 个站点${res.na ? `（${res.na} 个站点不适用）` : ''}`
            : `策略已保存，${res.na} 个站点暂不支持下发`
        : '策略已保存（停用状态，未下发）',
      data: { id: ruleId, synced: res.synced, failed: res.failed, na: res.na, failures: res.failures },
    };
  });

  app.post('/api/site-rules/toggle', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以启停站点策略' };
    const id = Number(req.body?.id || 0);
    const enabled = !!req.body?.enabled;
    const row: any = await queryOne(`SELECT * FROM ${table('site_rule')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '策略不存在' };
    await query(`UPDATE ${table('site_rule')} SET enabled = ?, updated_by = ?, updated_by_name = ?, updated_at = ? WHERE id = ?`, [
      enabled ? 1 : 0,
      Number(req.user.uid || 0),
      String(req.user.username || ''),
      sqlTime(new Date()),
      id,
    ]);
    const policy = rowToPolicy({ ...row, enabled: enabled ? 1 : 0 });
    const sites = await loadRuleSites(req.user);
    let res = { synced: 0, failed: 0, na: 0, failures: [] as Array<{ siteId: string; error: string }> };
    if (enabled) res = await runRuleDispatch(policy, sites, req.user, 'apply');
    else res = await runRuleDispatch(policy, sites, req.user, 'remove');
    audit(req, {
      module: 'site-rules',
      action: 'siteRule.toggle',
      targetType: 'site_rule',
      targetId: id,
      targetName: policy.name,
      summary: `${enabled ? '启用' : '停用'}站点策略「${policy.name}」`,
      detail: { enabled },
    });
    return {
      code: 0,
      msg: enabled
        ? res.failed
          ? `已启用，${res.failed} 个站点下发失败`
          : '已启用并下发'
        : res.failed
          ? `已停用，${res.failed} 个站点撤销失败，请重试`
          : '已停用并撤销下发',
      data: res,
    };
  });

  app.post('/api/site-rules/delete', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以删除站点策略' };
    const id = Number(req.body?.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('site_rule')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '策略不存在' };
    const policy = rowToPolicy(row);
    const sites = await loadRuleSites(req.user);
    let failed = 0;
    if (policy.enabled) {
      try {
        const res = await runRuleDispatch(policy, sites, req.user, 'remove');
        failed = res.failed;
      } catch {
        failed = 1;
      }
    }
    if (failed) {
      return { code: -1, msg: `有 ${failed} 个站点远端撤销失败，策略未删除，请重试`, data: { failed } };
    }
    await query(`DELETE FROM ${table('site_rule_apply')} WHERE rule_id = ?`, [id]);
    await query(`DELETE FROM ${table('site_rule')} WHERE id = ?`, [id]);
    audit(req, {
      module: 'site-rules',
      action: 'siteRule.delete',
      targetType: 'site_rule',
      targetId: id,
      targetName: policy.name,
      summary: `删除站点策略「${policy.name}」${failed ? `（${failed} 个站点撤销失败）` : ''}`,
    });
    return { code: 0, msg: failed ? `已删除，但有 ${failed} 个站点远端撤销失败，请到厂商控制台确认` : '已删除并撤销下发', data: { failed } };
  });

  app.post('/api/site-rules/apply', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以下发站点策略' };
    const rows: any[] = await query(`SELECT * FROM ${table('site_rule')} WHERE enabled = 1 ORDER BY priority ASC, id ASC`);
    const sites = await loadRuleSites(req.user);
    let synced = 0;
    let failed = 0;
    let na = 0;
    const failures: Array<{ ruleId: number; ruleName: string; siteId: string; error: string }> = [];
    for (const r of rows) {
      const p = rowToPolicy(r);
      const res = await runRuleDispatch(p, sites, req.user, 'apply');
      synced += res.synced;
      failed += res.failed;
      na += res.na;
      for (const f of res.failures) failures.push({ ruleId: p.id, ruleName: p.name, siteId: f.siteId, error: f.error });
    }
    audit(req, {
      module: 'site-rules',
      action: 'siteRule.apply',
      targetType: 'site_rule',
      summary: `重新下发站点策略：${rows.length} 条规则，成功 ${synced}，失败 ${failed}，不适用 ${na}`,
      detail: { synced, failed, na },
    });
    return { code: 0, msg: `下发完成：成功 ${synced}，失败 ${failed}，不适用 ${na}`, data: { rules: rows.length, synced, failed, na, fixed: synced, failures } };
  });
}
