/* 系统 · 集成与 API：令牌、作用域、审计留痕
 *
 * 页面原先调 /api/integrations/overview：一次给令牌、24 小时逐时调用量、
 * 成功率、限流拦截与逐条调用记录。后端只有 /api/api-keys：令牌列表带
 * 前缀、作用域、IP 白名单、最近使用时间与 IP；没有调用量统计，也没有逐条请求日志
 * （审计只记写操作）。所以这里只保留后端真的有的东西：
 * 令牌、作用域、有效期、IP 白名单、最近一次使用、以及令牌变更的审计记录。
 */

export type KeyState = 'active' | 'expiring' | 'expired' | 'disabled';

/** 后端 GET /api/api-keys 的 list 行（scopes 已解析成数组） */
export interface ApiKeyRow {
  id: number;
  uid: number;
  name: string;
  key_prefix: string;
  scopes: string[];
  ip_allowlist: string[];
  active: number;
  expires_at: string | null;
  last_used_at: string | null;
  last_used_ip: string | null;
  created_at: string;
  revoked_at: string | null;
  expired?: boolean;
}

export interface LegacyKey {
  enabled: boolean;
  prefix: string;
}

export interface ScopeModule {
  key: string;
  label: string;
  desc: string;
}

/** 与后端 API_KEY_MODULES 同序同集合（check-shell 第 13 节双向比对） */
export const MODULES: ScopeModule[] = [
  { key: 'auth', label: '认证与会话', desc: '登录、退出、两步验证与可信设备' },
  { key: 'apikeys', label: 'API 令牌', desc: '查看、创建、轮换与停用令牌' },
  { key: 'dns', label: '域名解析', desc: '域名、解析记录、分类与批量导入' },
  { key: 'cdn', label: 'CDN 与站点', desc: '站点、缓存刷新预热、证书绑定与统计' },
  { key: 'cert', label: '证书', desc: '申请、续签、吊销、部署与 DNS 校验' },
  { key: 'deploy', label: '部署任务', desc: '把证书推送到宝塔、CDN、OSS 等' },
  { key: 'cloudflare', label: 'Cloudflare', desc: 'Hostname 与 Tunnel' },
  { key: 'monitor', label: '监控拨测', desc: '解析容灾策略、检测与切换' },
  { key: 'schedule', label: '定时任务', desc: '定时改解析、启停与单次执行' },
  { key: 'optimize', label: '优选 IP', desc: 'IP 优选任务与数据源设置' },
  { key: 'dnscheck', label: 'DNS 检测', desc: '多地解析检测' },
  { key: 'expire', label: '到期提醒', desc: '域名到期监控与通知' },
  { key: 'backup', label: '备份与恢复', desc: '导出、恢复与密钥轮换' },
  { key: 'vault', label: '凭据库', desc: 'DNS / CDN 账户凭据与轮换' },
  { key: 'users', label: '用户与日志', desc: '用户管理与登录日志' },
  { key: 'system', label: '系统设置', desc: '系统参数、公告、通知与指标' },
  { key: 'audit', label: '审计日志', desc: '查询与导出操作留痕' },
  { key: 'jobs', label: '任务队列', desc: '运行记录与重试' },
  { key: 'events', label: '事件', desc: '事件流' },
  { key: 'general', label: '总览', desc: '总览与关于等只读信息' },
  { key: 'mcp', label: 'MCP 接入', desc: '标记 MCP 客户端令牌（工具权限仍由对应业务模块决定）' },
];

/** 后端创建令牌的频控：每账号每小时 20 次（routes/apiKeys.ts） */
export const CREATE_LIMIT_PER_HOUR = 20;

/** 即将过期阈值（天） */
export const EXPIRING_DAYS = 30;

export function moduleOf(key: string): ScopeModule | undefined {
  return MODULES.find((m) => m.key === key);
}

export interface ScopeInfo {
  raw: string;
  module: string | null;
  action: 'read' | 'write' | '*' | null;
}

/** `*` / `read` / `write` 是全局作用域；`mod` `mod:*` `mod:read` `mod:write` 是模块作用域 */
export function parseScope(raw: string): ScopeInfo {
  const s = String(raw || '').trim().toLowerCase();
  if (s === '*' || s === 'read' || s === 'write') {
    return { raw: s, module: null, action: s === '*' ? '*' : (s as 'read' | 'write') };
  }
  const [mod, act] = s.split(':');
  let action: ScopeInfo['action'] = null;
  if (act === undefined || act === '' || act === '*') action = '*';
  else if (act === 'read') action = 'read';
  else if (act === 'write') action = 'write';
  return { raw: s, module: mod || null, action };
}

export function scopeLabel(raw: string): string {
  const s = parseScope(raw);
  if (!s.module) {
    if (s.raw === '*') return '全部权限';
    if (s.raw === 'read') return '全部只读';
    if (s.raw === 'write') return '全部读写';
    return String(raw || '—');
  }
  const m = moduleOf(s.module);
  const name = m ? m.label : s.module;
  if (s.action === '*') return `${name} · 全部`;
  if (s.action === 'read') return `${name} · 只读`;
  if (s.action === 'write') return `${name} · 读写`;
  return String(raw || '—');
}

export function scopeTone(raw: string): 'danger' | 'warn' | 'info' | 'violet' {
  const s = parseScope(raw);
  if (s.raw === '*') return 'danger';
  if (s.raw === 'write' || s.action === 'write') return 'warn';
  if (s.raw === 'read' || s.action === 'read') return 'info';
  return 'violet';
}

/** 令牌级风险提示：只在真正拿到过大范围权限时出现 */
export function scopeHint(scopes: string[]): string {
  const list = (scopes || []).map((s) => String(s).toLowerCase());
  if (list.includes('*')) return '全权限：等同于账号本身，只在确有需要时使用';
  if (list.includes('write')) return '全部读写：可修改任意模块';
  if (list.includes('read')) return '全部只读：可查看所有模块';
  return '';
}

export const STATE_META: Record<KeyState, { label: string; tone: string }> = {
  active: { label: '启用中', tone: 'ok' },
  expiring: { label: `${EXPIRING_DAYS} 天内到期`, tone: 'warn' },
  expired: { label: '已过期', tone: 'danger' },
  disabled: { label: '已停用', tone: 'neutral' },
};

export function stateMeta(s: KeyState) {
  return STATE_META[s] || STATE_META.active;
}

export function parseTime(v?: string | null): number {
  if (!v) return 0;
  const t = new Date(String(v).replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

export function daysLeft(row: Pick<ApiKeyRow, 'expires_at'>, now = Date.now()): number | null {
  const ts = parseTime(row.expires_at);
  if (!ts) return null;
  return Math.floor((ts - now) / 86400000);
}

/** 状态由后端字段推导：active=0 → 已停用；过了 expires_at → 已过期；30 天内 → 即将过期 */
export function keyState(row: ApiKeyRow, now = Date.now()): KeyState {
  if (Number(row.active) !== 1) return 'disabled';
  const ts = parseTime(row.expires_at);
  if (!ts) return 'active';
  if (ts <= now) return 'expired';
  if (ts - now <= EXPIRING_DAYS * 86400000) return 'expiring';
  return 'active';
}

export function expiryText(row: ApiKeyRow, now = Date.now()): string {
  const st = keyState(row, now);
  if (st === 'disabled') return row.revoked_at ? `停用于 ${String(row.revoked_at).slice(0, 10)}` : '已停用';
  if (!row.expires_at) return '永不过期';
  const left = daysLeft(row, now) ?? 0;
  if (st === 'expired') return `已过期 ${Math.max(1, Math.abs(left))} 天`;
  if (left <= 0) return '今天到期';
  return `${left} 天后到期`;
}

export function maskPrefix(prefix: string): string {
  const p = String(prefix || '').trim();
  return p ? `${p}${'•'.repeat(10)}` : '—';
}

export function ago(at?: string | null, now = Date.now()): string {
  const ts = parseTime(at);
  if (!ts) return '从未使用';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

export function shortTime(at?: string | null): string {
  if (!at) return '—';
  return String(at).slice(5, 16);
}

export function shortDate(at?: string | null): string {
  if (!at) return '—';
  return String(at).slice(0, 10);
}

export interface KeyKpi {
  total: number;
  active: number;
  expiring: number;
  expired: number;
  disabled: number;
  neverUsed: number;
  lastUsedAt: string;
  lastUsedName: string;
  lastUsedIp: string;
}

export function kpiOf(rows: ApiKeyRow[], now = Date.now()): KeyKpi {
  const out: KeyKpi = {
    total: rows.length,
    active: 0,
    expiring: 0,
    expired: 0,
    disabled: 0,
    neverUsed: 0,
    lastUsedAt: '',
    lastUsedName: '',
    lastUsedIp: '',
  };
  for (const row of rows) {
    const st = keyState(row, now);
    if (st === 'active') out.active++;
    else if (st === 'expiring') {
      out.active++;
      out.expiring++;
    } else if (st === 'expired') out.expired++;
    else out.disabled++;
    if (st !== 'disabled' && !parseTime(row.last_used_at)) out.neverUsed++;
    if (row.last_used_at && parseTime(row.last_used_at) > parseTime(out.lastUsedAt)) {
      out.lastUsedAt = row.last_used_at;
      out.lastUsedName = row.name;
      out.lastUsedIp = row.last_used_ip || '';
    }
  }
  return out;
}

/** IP 白名单：按换行 / 逗号 / 空白拆分并去重 */
export function splitIps(raw: string): string[] {
  const out: string[] = [];
  for (const part of String(raw || '').split(/[\s,，;；]+/)) {
    const v = part.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

export function joinIps(list?: string[] | null): string {
  return (list || []).join('\n');
}

export function dateInput(v?: string | null): string {
  return v ? String(v).slice(0, 10) : '';
}

export function datePlusDays(days: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface ScopeDraft {
  mode: 'all' | 'readAll' | 'writeAll' | 'custom';
  picks: Record<string, { read: boolean; write: boolean }>;
}

export function emptyDraft(): ScopeDraft {
  const picks: Record<string, { read: boolean; write: boolean }> = {};
  for (const m of MODULES) picks[m.key] = { read: false, write: false };
  return { mode: 'custom', picks };
}

/** 把后端返回的 scopes 还原成编辑表单（全局预设 / 按模块勾选） */
export function draftFromScopes(scopes: string[]): ScopeDraft {
  const list = (scopes || []).map((s) => String(s || '').toLowerCase());
  const base = emptyDraft();
  if (list.includes('*')) return { mode: 'all', picks: base.picks };
  if (list.length === 1 && list[0] === 'read') return { mode: 'readAll', picks: base.picks };
  if (list.length === 1 && list[0] === 'write') return { mode: 'writeAll', picks: base.picks };
  for (const raw of list) {
    const s = parseScope(raw);
    if (s.raw === 'read') {
      for (const m of MODULES) base.picks[m.key].read = true;
      continue;
    }
    if (s.raw === 'write') {
      for (const m of MODULES) base.picks[m.key].write = true;
      continue;
    }
    if (!s.module || !base.picks[s.module]) continue;
    if (s.action === 'read') base.picks[s.module].read = true;
    else if (s.action === 'write') base.picks[s.module].write = true;
    else {
      base.picks[s.module].read = true;
      base.picks[s.module].write = true;
    }
  }
  return base;
}

/** 表单 → 提交给后端的 scopes：全局模式只提交一个值；模块模式按 read/write 展开 */
export function scopesFromDraft(d: ScopeDraft): string[] {
  if (d.mode === 'all') return ['*'];
  if (d.mode === 'readAll') return ['read'];
  if (d.mode === 'writeAll') return ['write'];
  const out: string[] = [];
  for (const m of MODULES) {
    const p = d.picks[m.key];
    if (!p) continue;
    if (p.read && p.write) out.push(`${m.key}:*`);
    else if (p.read) out.push(`${m.key}:read`);
    else if (p.write) out.push(`${m.key}:write`);
  }
  return out;
}

export function draftSummary(d: ScopeDraft): string {
  if (d.mode === 'all') return '全权限（*）';
  if (d.mode === 'readAll') return '全部模块只读（read）';
  if (d.mode === 'writeAll') return '全部模块读写（write）';
  let reads = 0;
  let writes = 0;
  let mods = 0;
  for (const m of MODULES) {
    const p = d.picks[m.key];
    if (!p || (!p.read && !p.write)) continue;
    mods++;
    if (p.read) reads++;
    if (p.write) writes++;
  }
  if (!mods) return '还没有选择权限范围';
  return `${mods} 个模块 · 读 ${reads} · 写 ${writes}`;
}

const AUDIT_LABEL: Record<string, string> = {
  'apikey.create': '创建令牌',
  'apikey.update': '修改令牌',
  'apikey.rotate': '轮换令牌',
  'apikey.revoke': '停用令牌',
  'apikey.revokeAll': '停用全部令牌',
};

export function auditActionLabel(action: string): string {
  return AUDIT_LABEL[action] || action || '操作';
}

export function auditActionTone(action: string): 'ok' | 'info' | 'warn' | 'danger' {
  if (action === 'apikey.revoke' || action === 'apikey.revokeAll') return 'danger';
  if (action === 'apikey.rotate') return 'warn';
  if (action === 'apikey.create') return 'ok';
  return 'info';
}
