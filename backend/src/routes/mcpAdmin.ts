import type { FastifyInstance } from 'fastify';
import { findUserById } from '../auth.js';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { configGet, configSet } from '../config.js';
import { audit } from '../lib/audit/context.js';
import { requireLoginPassword } from '../lib/reauth.js';
import { hitRateLimitDistributed } from '../lib/rateLimit.js';
import { McpServer } from '../mcp/server.js';
import { normalizeScopes, parseScopes, generateApiKey, apiKeyPrefix, hashApiKey } from '../lib/apiKeys.js';
import { fmtDateTime } from '../lib/util.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });

const KIND_LABEL: Record<string, string> = {
  claude: 'Claude Desktop',
  cursor: 'Cursor',
  cline: 'Cline',
  custom: '自定义客户端',
};

const DEFAULT_READ_SCOPES = [
  'dns:read',
  'cdn:read',
  'cert:read',
  'deploy:read',
  'monitor:read',
  'schedule:read',
  'jobs:read',
  'audit:read',
];

function groupOf(modules: string[]): 'dns' | 'cert' | 'edge' | 'ops' {
  const set = new Set(modules);
  if (set.has('cert')) return 'cert';
  if (set.has('cdn') || set.has('deploy') || set.has('cloudflare')) return 'edge';
  if (set.has('dns') && set.size === 1) return 'dns';
  if (set.has('dns')) return 'dns';
  return 'ops';
}

function kindOfClient(name: string): 'claude' | 'cursor' | 'cline' | 'custom' {
  const n = name.toLowerCase();
  if (n.includes('claude')) return 'claude';
  if (n.includes('cursor')) return 'cursor';
  if (n.includes('cline')) return 'cline';
  return 'custom';
}

function hasMcpScope(scopes: string[]): boolean {
  return scopes.some((s) => s === '*' || s === 'mcp' || s.startsWith('mcp:'));
}

export default async function mcpAdminRoutes(app: FastifyInstance): Promise<void> {
  const auth = authenticate(app);
  const server = new McpServer();

  app.get('/api/mcp/overview', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const uid = Number(req.user.uid);
    const readonly = (await configGet('mcp_readonly', '0')) === '1';
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8082').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
    const origin = String(req.headers.origin || '').replace(/\/+$/, '') || `${proto}://${host}`;

    const since = fmtDateTime(new Date(Date.now() - 24 * 3600_000));
    const audits: any[] = await query(
      `SELECT id, action, target_name, result, addtime, api_key_id, api_key_name, ua, cost_ms
         FROM ${table('audit_log')}
        WHERE module = 'mcp' AND addtime >= ? ORDER BY id DESC LIMIT 2000`,
      [since],
    );

    const toolStats = new Map<string, { calls: number; lastAt: string }>();
    for (const a of audits) {
      const action = String(a.action || '');
      const tool = action.includes('.') ? action.slice(0, action.indexOf('.')) : action;
      const cur = toolStats.get(tool) || { calls: 0, lastAt: '' };
      cur.calls += 1;
      if (!cur.lastAt || String(a.addtime) > cur.lastAt) cur.lastAt = String(a.addtime);
      toolStats.set(tool, cur);
    }

    const tools = server.describeTools().map((t) => {
      const actions = t.actions as Array<{ name: string; desc: string; write: boolean; module: string; level: number }>;
      const modules = [...new Set(actions.map((a) => a.module))];
      const primaryModule = actions.find((a) => a.write)?.module || actions[0]?.module || 'general';
      const hasDestructiveAction = actions.some((a) => /^(del|delete|remove|revoke|purge|clear|reset)$/i.test(a.name));
      const kind = t.readOnly ? 'read' : hasDestructiveAction ? 'danger' : 'write';
      const required = new Set<string>(t.required || []);
      const params: any[] = [];
      if (actions.length > 1) {
        params.push({
          name: 'action',
          type: 'string',
          required: true,
          desc: `操作：${actions.map((a) => `${a.name}（${a.desc}）`).join('；')}`,
        });
      }
      for (const [key, schema] of Object.entries(t.properties || {})) {
        const s: any = schema || {};
        params.push({
          name: key,
          type: String(s.type || 'any'),
          required: required.has(key),
          desc: String(s.description || ''),
        });
      }
      const st = toolStats.get(t.name) || { calls: 0, lastAt: '' };
      const lastT = st.lastAt ? new Date(String(st.lastAt).replace(' ', 'T')).getTime() : 0;
      return {
        name: t.name,
        label: t.title,
        group: groupOf(modules),
        kind,
        desc: t.description,
        params,
        returns: 'JSON：{ code, msg, data }（与对应 HTTP 接口一致）',
        example: '',
        scope: `${primaryModule}:${t.readOnly ? 'read' : 'write'}`,
        calls24h: st.calls,
        lastMinAgo: lastT ? Math.max(0, (Date.now() - lastT) / 60000) : null,
      };
    });

    const keyRows: any[] = await query(
      `SELECT id, uid, name, key_prefix, scopes, active, expires_at, last_used_at, last_used_ip, created_at, revoked_at
         FROM ${table('api_key')} WHERE uid = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 100`,
      [uid],
    );
    const clientRows = keyRows
      .map((r) => ({ ...r, scopeList: parseScopes(r.scopes) }))
      .filter((r) => hasMcpScope(r.scopeList));

    const clients = clientRows.map((r) => {
      const keyAudits = audits.filter((a) => Number(a.api_key_id) === Number(r.id));
      const fails = keyAudits.filter((a) => Number(a.result) === 0);
      const okAudits = keyAudits.filter((a) => Number(a.result) === 1);
      const lastAt = keyAudits[0]?.addtime ? String(keyAudits[0].addtime) : '';
      const lastFailAt = fails[0]?.addtime ? String(fails[0].addtime) : '';
      const lastOkAt = okAudits[0]?.addtime ? String(okAudits[0].addtime) : '';
      const calls24h = keyAudits.length;
      const fails24h = fails.length;
      let status: 'online' | 'idle' | 'error' | 'never' = 'never';
      if (calls24h > 0) status = fails24h > 0 && lastFailAt > lastOkAt ? 'error' : 'online';
      else if (r.last_used_at) status = 'idle';
      const deniedTool = status === 'error' ? String(fails[0]?.target_name || '') : '';
      const lastModified = r.last_used_at
        ? new Date(String(r.last_used_at).replace(' ', 'T')).getTime()
        : lastAt
          ? new Date(lastAt.replace(' ', 'T')).getTime()
          : 0;
      const scopes = r.scopeList.filter((s: string) => s !== '*' && !s.startsWith('mcp'));
      return {
        id: Number(r.id),
        name: String(r.name || ''),
        kind: kindOfClient(String(r.name || '')),
        tokenPrefix: String(r.key_prefix || ''),
        tokenName: String(r.name || ''),
        scopes,
        status,
        lastMinAgo: lastModified ? Math.max(0, (Date.now() - lastModified) / 60000) : null,
        calls24h,
        fails24h,
        ua: String(keyAudits[0]?.ua || ''),
        deniedTool: deniedTool || undefined,
      };
    });

    const calls24h = audits.length;
    const fails24h = audits.filter((a) => Number(a.result) === 0).length;
    const costs = audits.map((a) => Number(a.cost_ms || 0)).filter((n) => n > 0);
    const avgMs = costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) / costs.length) : null;
    return {
      code: 0,
      data: {
        endpoint: `${origin}/mcp`,
        readonly,
        tools,
        clients,
        kpi: { calls24h, fails24h, avgMs },
      },
    };
  });

  app.post('/api/mcp/readonly', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const readonly = (req.body || {}).readonly === true;
    await configSet('mcp_readonly', readonly ? '1' : '0');
    audit(req, {
      module: 'mcp',
      action: readonly ? 'mcp.readonly.on' : 'mcp.readonly.off',
      targetType: 'mcp',
      targetName: 'mcp_readonly',
      summary: readonly ? '开启 MCP 只读模式' : '关闭 MCP 只读模式',
    });
    return { code: 0, msg: readonly ? '已开启只读模式：写工具不再暴露' : '已关闭只读模式', data: { readonly } };
  });

  app.post('/api/mcp/client/add', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const uid = Number(req.user.uid);
    if (!(await hitRateLimitDistributed(`mcp-client-add:${uid}`, 20, 60 * 60_000))) {
      return { code: -1, msg: '创建过于频繁，请稍后再试' };
    }
    const b = req.body || {};
    const pwErr = await requireLoginPassword(uid, b.password ?? b.confirm_password, req, 'mcp.client.add');
    if (pwErr) return { code: -1, msg: pwErr };
    const kind = ['claude', 'cursor', 'cline', 'custom'].includes(String(b.kind)) ? String(b.kind) : 'custom';
    let scopes: string[] = [];
    try {
      const input = Array.isArray(b.scopes) && b.scopes.length ? b.scopes : DEFAULT_READ_SCOPES;
      scopes = normalizeScopes(input);
    } catch (e: any) {
      return { code: -1, msg: e?.message || '作用域参数错误' };
    }
    if (!scopes.length) return { code: -1, msg: '至少选择一个权限范围' };
    // 标记为 MCP 客户端令牌：overview 按 mcp 作用域识别，不发 mcp 标记则页面看不到它
    if (!scopes.includes('*') && !scopes.includes('mcp:*')) scopes.push('mcp:*');
    const key = generateApiKey();
    const name = `MCP · ${KIND_LABEL[kind]}`;
    const res: any = await query(
      `INSERT INTO ${table('api_key')}
        (uid, name, key_prefix, key_hash, scopes, ip_allowlist, active, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, '[]', 1, NULL, NOW())`,
      [uid, name, apiKeyPrefix(key), hashApiKey(key), JSON.stringify(scopes)],
    );
    const id = Number(res?.insertId || 0);
    audit(req, {
      module: 'mcp',
      action: 'mcp.client.add',
      targetType: 'api_key',
      targetId: id,
      targetName: name,
      summary: `接入 MCP 客户端「${name}」`,
      detail: { kind, scopes },
      scrubBody: true,
    });
    // 创建后立刻用新令牌的身份做一次 tools/list 自检（不经过 HTTP，直接校验作用域与可见工具）
    const user = await findUserById(uid);
    const server2 = new McpServer();
    const listed: any = await server2.handleBody(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      {
        app,
        req,
        user,
        uid,
        level: Number(user?.level || 0),
        mode: 'api_key',
        scopes,
        apiKeyId: id,
        apiKeyName: name,
        ip: String(req.ip || ''),
        jsonrpcId: null,
        requestHeaders: req.headers || {},
        readonly: (await configGet('mcp_readonly', '0')) === '1',
      },
    );
    const visibleTools = Array.isArray(listed?.result?.tools) ? listed.result.tools.length : 0;
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8082').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
    const origin = String(req.headers.origin || '').replace(/\/+$/, '') || `${proto}://${host}`;
    return {
      code: 0,
      msg: `已创建令牌，当前可见 ${visibleTools} 个工具`,
      data: {
        id,
        name,
        token: key,
        prefix: apiKeyPrefix(key),
        endpoint: `${origin}/mcp`,
        scopes,
        tools: visibleTools,
      },
    };
  });

  app.post('/api/mcp/test', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const uid = Number(req.user.uid);
    const id = Number((req.body || {}).id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('api_key')} WHERE id = ?`, [id]);
    if (!row || Number(row.uid) !== uid || row.revoked_at) return { code: -1, msg: '令牌不存在或已吊销' };
    if (Number(row.active) !== 1) return { code: -1, msg: '令牌已停用' };
    if (row.expires_at && new Date(String(row.expires_at).replace(' ', 'T')).getTime() <= Date.now()) {
      return { code: -1, msg: '令牌已过期' };
    }
    const scopes = parseScopes(row.scopes);
    if (!hasMcpScope(scopes)) return { code: -1, msg: '这把令牌没有 MCP 作用域，不能用它连接 /mcp' };
    const user = await findUserById(uid);
    if (!user || Number(user.status) === 0) return { code: -1, msg: '账号已停用' };
    const readonly = (await configGet('mcp_readonly', '0')) === '1';
    const ctx = {
      app,
      req,
      user,
      uid,
      level: Number(user.level || 0),
      mode: 'api_key' as const,
      scopes,
      apiKeyId: id,
      apiKeyName: String(row.name || ''),
      ip: String(req.ip || ''),
      jsonrpcId: null,
      requestHeaders: req.headers || {},
      readonly,
    };
    const s = new McpServer();
    const init: any = await s.handleBody({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, ctx);
    const list: any = await s.handleBody({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx);
    if (!init?.result || !list?.result) return { code: -1, msg: list?.error?.message || '握手失败' };
    const count = Array.isArray(list.result.tools) ? list.result.tools.length : 0;
    return {
      code: 0,
      msg: `连接正常：握手成功，当前可见 ${count} 个工具${readonly ? '（只读模式）' : ''}`,
      data: { tools: count, readonly },
    };
  });

  app.post('/api/mcp/revoke', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const uid = Number(req.user.uid);
    const b = req.body || {};
    const id = Number(b.id || 0);
    const row: any = await queryOne(`SELECT * FROM ${table('api_key')} WHERE id = ?`, [id]);
    if (!row || Number(row.uid) !== uid) return { code: -1, msg: '令牌不存在' };
    const pwErr = await requireLoginPassword(uid, b.password ?? b.confirm_password, req, 'mcp.client.revoke');
    if (pwErr) return { code: -1, msg: pwErr };
    if (row.revoked_at) return { code: 0, msg: '令牌已经吊销', data: { id } };
    await query(`UPDATE ${table('api_key')} SET active = 0, revoked_at = NOW() WHERE id = ? AND uid = ?`, [id, uid]);
    audit(req, {
      module: 'mcp',
      action: 'mcp.client.revoke',
      targetType: 'api_key',
      targetId: id,
      targetName: String(row.name || ''),
      summary: `吊销 MCP 客户端令牌「${String(row.name || '')}」`,
    });
    return { code: 0, msg: '已吊销，旧令牌立即失效（/mcp 返回 401）', data: { id } };
  });
}
