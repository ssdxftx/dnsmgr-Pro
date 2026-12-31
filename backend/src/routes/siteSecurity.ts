import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { getVisibleAccount } from '../lib/accounts/visibility.js';
import { parseSiteKey } from '../lib/cdn/sites.js';
import { siteSecurityCapability } from '../lib/cdn/siteSecurity.js';
import { cdnConfig } from '../lib/cdn/factory.js';
import { fmtDateTime } from '../lib/util.js';
import { audit } from '../lib/audit/context.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });

async function resolveSite(req: any, idRaw: any) {
  let id = String(idRaw || '');
  try {
    id = decodeURIComponent(id);
  } catch {
    /* 保留原值 */
  }
  const parsed = parseSiteKey(id);
  if (!parsed) return { error: '站点 ID 格式应为 账户ID:zoneID', status: 400 };
  const acct: any = await getVisibleAccount('cdn_account', parsed.aid, req.user);
  if (!acct) return { error: '站点不存在或无权访问', status: 404 };
  const dom: any = await queryOne(
    `SELECT id, route FROM ${table('cdn_domain')} WHERE aid = ? AND zone_id = ? LIMIT 1`,
    [parsed.aid, parsed.zoneId],
  );
  if (!dom) return { error: '站点不存在或无权访问', status: 404 };
  const route = String(dom.route || acct.type || '');
  return { parsed, acct, route, providerName: cdnConfig[route]?.name || route };
}

export default async function siteSecurityRoutes(app: FastifyInstance) {
  const auth = authenticate(app);

  // 站点级安全模式：能力表里没有任何厂商支持三态开关 → 统一 400 说明原因，不落无效状态
  app.post('/api/cdn/sites/security/mode', auth, async (req: any, reply: any) => {
    if (!checkLevel(req.user, 2)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const b = req.body || {};
    const mode = String(b.mode || '');
    if (!['block', 'monitor', 'off'].includes(mode)) {
      return reply.code(400).send({ code: -1, msg: 'mode 只能是 block / monitor / off' });
    }
    const site = await resolveSite(req, b.id);
    if ('error' in site) return reply.code(site.status!).send({ code: -1, msg: site.error });
    const cap = siteSecurityCapability(site.route!);
    if (!cap.supported) {
      return reply.code(400).send({
        code: -1,
        msg: `${site.providerName} 仅支持账号级安全配置：${cap.reason}`,
      });
    }
    const key = `${site.parsed!.aid}:${site.parsed!.zoneId}`;
    await query(
      `INSERT INTO ${table('site_security')} (site_key, waf_mode, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE waf_mode = VALUES(waf_mode), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
      [key, mode, Number(req.user.uid), fmtDateTime(new Date())],
    );
    audit(req, {
      targetType: 'site',
      targetId: key,
      summary: `切换站点安全模式 ${key} → ${mode}`,
    });
    return { code: 0, msg: '已保存', data: { mode } };
  });

  // 站点级规则开关：只有能力表支持且规则存在时才允许；当前全部厂商不支持
  app.post('/api/cdn/sites/security/rule', auth, async (req: any, reply: any) => {
    if (!checkLevel(req.user, 2)) return reply.code(403).send({ code: -1, msg: '无权限' });
    const b = req.body || {};
    const ruleId = String(b.ruleId || '').trim();
    if (!ruleId) return reply.code(400).send({ code: -1, msg: '缺少规则 ID' });
    if (typeof b.enabled !== 'boolean') return reply.code(400).send({ code: -1, msg: 'enabled 必须是布尔值' });
    const site = await resolveSite(req, b.id);
    if ('error' in site) return reply.code(site.status!).send({ code: -1, msg: site.error });
    const cap = siteSecurityCapability(site.route!);
    if (!cap.supported) {
      return reply.code(400).send({
        code: -1,
        msg: `${site.providerName} 仅支持账号级安全配置：${cap.reason}`,
      });
    }
    const key = `${site.parsed!.aid}:${site.parsed!.zoneId}`;
    const row: any = await queryOne(`SELECT rules_json FROM ${table('site_security')} WHERE site_key = ?`, [key]);
    let rules: Record<string, boolean> = {};
    try {
      const parsed = row?.rules_json ? JSON.parse(String(row.rules_json)) : {};
      if (parsed && typeof parsed === 'object') rules = parsed;
    } catch {
      rules = {};
    }
    rules[ruleId] = b.enabled;
    await query(
      `INSERT INTO ${table('site_security')} (site_key, waf_mode, rules_json, updated_by, updated_at)
       VALUES (?, 'off', ?, ?, ?)
       ON DUPLICATE KEY UPDATE rules_json = VALUES(rules_json), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
      [key, JSON.stringify(rules), Number(req.user.uid), fmtDateTime(new Date())],
    );
    audit(req, {
      targetType: 'site',
      targetId: key,
      summary: `${b.enabled ? '启用' : '停用'}站点安全规则 ${ruleId}（${key}）`,
      detail: { ruleId, enabled: b.enabled },
    });
    return { code: 0, msg: b.enabled ? '规则已启用' : '规则已停用', data: { ruleId, enabled: b.enabled } };
  });
}
