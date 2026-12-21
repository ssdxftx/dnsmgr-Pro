/**
 * MCP 接入 · 数据模型
 *
 * MCP 让 AI 客户端用自然语言操作这套系统。它真正的风险不是「连不上」，
 * 是「连上了、权限给大了、模型照着人的一句话就把记录删了」。
 *
 * 所以这一页的顺序是：先看它能做什么（工具清单），再看谁在用（客户端），
 * 最后才是怎么接（配置片段）。旧版反过来，只有一段 JSON。
 */

export type ToolGroup = 'dns' | 'cert' | 'edge' | 'ops';
/** read 只查；write 会改；danger 会删 */
export type ToolKind = 'read' | 'write' | 'danger';
export type ClientKind = 'claude' | 'cursor' | 'cline' | 'custom';
export type ClientStatus = 'online' | 'idle' | 'error' | 'never';

export interface ToolParam {
  name: string;
  type: string;
  required: boolean;
  desc: string;
}

export interface McpTool {
  name: string;
  label: string;
  group: ToolGroup;
  kind: ToolKind;
  desc: string;
  params: ToolParam[];
  returns: string;
  /** 用户会怎么跟模型说 */
  example: string;
  scope: string;
  calls24h: number;
  lastMinAgo: number | null;
}

export interface McpClient {
  id: number;
  name: string;
  kind: ClientKind;
  tokenPrefix: string;
  tokenName: string;
  scopes: string[];
  status: ClientStatus;
  lastMinAgo: number | null;
  calls24h: number;
  fails24h: number;
  ua: string;
  /** 只出现在 mock 里：这个客户端调过但没权限的工具 */
  deniedTool?: string;
}

export interface McpOverview {
  endpoint: string;
  readonly: boolean;
  tools: McpTool[];
  clients: McpClient[];
  kpi: { calls24h: number; fails24h: number; avgMs: number | null };
}

export const GROUPS: Record<ToolGroup, { label: string; kicker: string; desc: string }> = {
  dns: { label: '域名与解析', kicker: 'DNS', desc: '查域名、读写解析记录、看生效情况' },
  cert: { label: '证书', kicker: 'CERT', desc: '查证书、申请、部署到 CDN' },
  edge: { label: 'CDN 与边缘', kicker: 'EDGE', desc: '站点信息与缓存刷新' },
  ops: { label: '运维', kicker: 'OPS', desc: '任务、告警、整体健康' },
};

export const KIND_META: Record<ToolKind, { label: string; short: string; tone: string }> = {
  read: { label: '只读', short: '读', tone: 'muted' },
  write: { label: '会修改', short: '写', tone: 'warn' },
  danger: { label: '会删除', short: '删', tone: 'danger' },
};

export const STATUS_META: Record<ClientStatus, { label: string; tone: string }> = {
  online: { label: '已连接', tone: 'ok' },
  idle: { label: '空闲', tone: 'muted' },
  error: { label: '调用失败', tone: 'danger' },
  never: { label: '还没连过', tone: 'muted' },
};

export const CLIENT_META: Record<ClientKind, { label: string; where: string; path: string }> = {
  claude: {
    label: 'Claude Desktop',
    where: 'macOS 在 ~/Library/Application Support/Claude/，Windows 在 %APPDATA%\\Claude\\',
    path: 'claude_desktop_config.json',
  },
  cursor: {
    label: 'Cursor',
    where: '用户目录下的 .cursor 文件夹',
    path: '~/.cursor/mcp.json',
  },
  cline: {
    label: 'Cline（VS Code）',
    where: 'VS Code → Cline → MCP Servers → 编辑配置',
    path: 'cline_mcp_settings.json',
  },
  custom: {
    label: '自建脚本 / 其他',
    where: '任何支持 HTTP 传输的 MCP 客户端',
    path: 'HTTP + X-API-Key',
  },
};

export const SCOPE_LABEL: Record<string, string> = {
  'dns:read': '查询域名与解析记录',
  'dns:write': '修改域名与解析记录',
  'cdn:read': '查询 CDN 与站点',
  'cdn:write': '修改 CDN 与刷新缓存',
  'cert:read': '查询证书',
  'cert:write': '申请与部署证书',
  'deploy:read': '查询部署任务',
  'deploy:write': '执行部署',
  'monitor:read': '查询监控拨测',
  'monitor:write': '修改监控策略',
  'schedule:read': '查询定时任务',
  'schedule:write': '修改定时任务',
  'users:read': '查询操作日志',
  'jobs:read': '查询任务队列',
  'audit:read': '查询审计日志',
  'general:read': '查询总览',
  '*': '全部权限',
  write: '全部写权限',
  read: '全部只读',
};

/** 作用域匹配与后端 scopeAllows 同口径：`*` 全放行，`read/write` 是全局动作 */
export function scopeAllows(scopes: string[], needed: string): boolean {
  const list = scopes.map((x) => String(x || '').trim().toLowerCase());
  if (!needed) return true;
  if (list.includes('*')) return true;
  const [mod, action = '*'] = needed.toLowerCase().split(':');
  if (action === 'write' && (list.includes('write') || list.includes(`${mod}:write`) || list.includes(`${mod}:*`) || list.includes(mod))) {
    return true;
  }
  if (action === 'read' && (list.includes('read') || list.includes(`${mod}:read`) || list.includes(`${mod}:*`) || list.includes(mod))) {
    return true;
  }
  return list.includes(needed.toLowerCase());
}

export function toolCount(tools: McpTool[], kind: ToolKind): number {
  return tools.filter((t) => t.kind === kind).length;
}

/** 只读模式下，写和删的工具不会暴露给客户端 */
export function isExposed(t: McpTool, readonly: boolean): boolean {
  return !readonly || t.kind === 'read';
}

export function toolsOf(tools: McpTool[], group: ToolGroup): McpTool[] {
  return tools.filter((t) => t.group === group);
}

/** 客户端有没有某个 scope；写工具靠它判断会不会 403 */
export function hasScope(c: McpClient, scope: string): boolean {
  return scopeAllows(c.scopes, scope);
}

/** 客户端是否带任何写权限（含全局 * / write） */
export function hasWriteScope(c: McpClient): boolean {
  return c.scopes.some((s) => s === '*' || s === 'write' || s.endsWith(':write'));
}

export interface ClientRisk {
  key: string;
  tone: 'danger' | 'warn' | 'muted';
  label: string;
  detail: string;
}

/** 这个客户端该被提醒的地方 */
export function riskOf(c: McpClient, tools: McpTool[]): ClientRisk[] {
  const out: ClientRisk[] = [];
  if (c.status === 'error' && c.deniedTool) {
    const tool = tools.find((t) => t.name === c.deniedTool);
    out.push({
      key: 'denied',
      tone: 'danger',
      label: `调 ${c.deniedTool} 被拒`,
      detail: `该令牌仅具备 ${c.scopes.map((s) => SCOPE_LABEL[s] || s).join('、')}，而 ${tool?.name || c.deniedTool} 需要 ${tool?.scope || '更高权限'}。请更换令牌，或禁止客户端调用该工具。`,
    });
  }
  const writes = c.scopes.filter((s) => s === '*' || s === 'write' || s.endsWith(':write'));
  if (writes.length) {
    out.push({
      key: 'write',
      tone: 'warn',
      label: `带 ${writes.length} 项写权限`,
      detail: `当前令牌允许模型执行：${writes.map((s) => SCOPE_LABEL[s] || s).join('、')}。如仅需查询，请改用只读令牌，并在需要变更时临时开启写入权限。`,
    });
  }
  if (c.status === 'never') {
    out.push({
      key: 'never',
      tone: 'muted',
      label: '尚未连接',
      detail: '配置已复制但客户端尚未连接。请检查配置中的地址能否从当前设备访问，以及令牌是否已被吊销。',
    });
  }
  return out;
}

export interface Brief {
  tone: 'calm' | 'warn' | 'danger';
  title: string;
  sub: string;
  cta: string;
  focus: number | null;
}

/** 一句话结论：先说权限，再说连通 */
export function briefOf(clients: McpClient[], tools: McpTool[], readonly: boolean): Brief {
  const denied = clients.find((c) => c.status === 'error' && c.deniedTool);
  if (denied) {
    const tool = tools.find((t) => t.name === denied.deniedTool);
    return {
      tone: 'warn',
      title: `${denied.name} 连续 ${denied.fails24h} 次调用被拒`,
      sub: `客户端正在调用 ${tool?.name || denied.deniedTool}，但令牌缺少 ${tool?.scope || '对应权限'}。请补充权限，或禁止客户端调用该工具。`,
      cta: '查看该客户端',
      focus: denied.id,
    };
  }

  const writers = clients.filter((c) => hasWriteScope(c) && c.status !== 'never');
  if (writers.length) {
    const c = writers[0];
    return {
      tone: 'warn',
      title: `${c.name} 的令牌可直接修改解析记录`,
      sub: `已开启权限：${c.scopes.map((s) => SCOPE_LABEL[s] || s).join('、')}。模型可在无二次确认的情况下删除解析记录。`,
      cta: '查看权限',
      focus: c.id,
    };
  }

  if (!clients.length) {
    return {
      tone: 'calm',
      title: '尚未接入客户端',
      sub: '选一个客户端、复制配置、粘进去重启，三步就能让模型读域名。写权限建议单独开。',
      cta: '接入客户端',
      focus: null,
    };
  }

  const total = clients.reduce((n, c) => n + c.calls24h, 0);
  return {
    tone: 'calm',
    title: readonly ? `只读模式，${toolCount(tools, 'read')} 个查询工具` : `全部正常，24 小时 ${total} 次调用`,
    sub: readonly
      ? `${toolCount(tools, 'write') + toolCount(tools, 'danger')} 个写入与删除工具不会暴露给客户端，需要变更时请关闭只读模式。`
      : '没有权限被拒的调用。写操作会记入审计日志，可按令牌追溯。',
    cta: '查看工具清单',
    focus: null,
  };
}

/**
 * 配置片段里的令牌。
 * 真实令牌在「集成与 API」里复制；这里给一个结构完整的值，
 * 免得用户把掩码符号也一起粘进去。
 */
export function tokenInSnippet(prefix: string): string {
  return `${prefix}_a8f2c1e9`;
}

/** 生成某个客户端的配置；不同客户端只是文件位置不同 */
export function configOf(kind: ClientKind, endpoint: string, token: string): string {
  if (kind === 'custom') {
    return `curl -X POST ${endpoint} \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${token}" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;
  }
  return JSON.stringify(
    {
      mcpServers: {
        dnsmgr: {
          url: endpoint,
          headers: { 'X-API-Key': token },
        },
      },
    },
    null,
    2,
  );
}

export function fmtAgo(min: number | null): string {
  if (min == null) return '从未';
  const m = Math.round(min);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

export function fmtNum(n: number): string {
  return n.toLocaleString('en-US');
}
