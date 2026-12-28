import type { FastifyInstance } from 'fastify';
import { resolveRoute } from './catalog.js';
import { maskBody } from './mask.js';
import { enqueueAudit, nowStr } from './store.js';
import type { AuditRow } from './types.js';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_PREFIXES = ['/api/setup', '/api/health'];
// QQ 机器人 webhook 是匿名入口，但绑定变更必须留痕（含来源 IP），不能整体跳过审计
const ANON_WRITE_ROUTES = ['/api/auth/login', '/api/auth/totp', '/api/register', '/api/qqbot/webhook', '/api/auth/accept-invite', '/api/auth/sso/exchange'];
// 这些路由的请求体包含可继续用于登录/二次确认的短时令牌，审计只记录字段名。
const SCRUB_BODY_ROUTES = new Set(['/api/auth/totp-config']);

function shouldSkip(req: any, route: string): boolean {
  if (!WRITE_METHODS.has(req.method) && !(req as any).audit?.force) return true;
  if (!route) return true; // 404，无匹配路由
  const path = String(req.raw?.url || '').split('?')[0];
  if (SKIP_PREFIXES.some((p) => path.startsWith(p))) return true;
  if (route.startsWith('/api/setup')) return true;
  if ((req as any).audit?.skip) return true;
  // 匿名且非登录接口：多半是扫描器/过期令牌，不记录
  const uid = Number(req.user?.uid || 0);
  // webhook 每条消息都会打进来，只有处理逻辑显式写了 audit 上下文（如改绑）才落库，
  // 否则会产生大量无意义的匿名记录
  if (route === '/api/qqbot/webhook' && !(req as any).audit) return true;
  if (!uid && !ANON_WRITE_ROUTES.includes(route)) return true;
  return false;
}

export function registerAuditHooks(app: FastifyInstance): void {
  // 先拿业务码（不受压缩/序列化影响）
  app.addHook('preSerialization', async (req: any, reply: any, payload: any) => {
    if (!WRITE_METHODS.has(req.method)) return payload;
    if (payload && typeof payload === 'object' && !Buffer.isBuffer(payload)) {
      if (typeof (payload as any).code === 'number') (reply as any).__auditCode = (payload as any).code;
      if (typeof (payload as any).msg === 'string') (reply as any).__auditMsg = (payload as any).msg;
      else if (typeof (payload as any).message === 'string') (reply as any).__auditMsg = (payload as any).message;
    }
    return payload;
  });

  app.addHook('onError', async (req: any, reply: any, err: any) => {
    if (!WRITE_METHODS.has(req.method)) return;
    if (err && typeof err.message === 'string') (reply as any).__auditMsg = err.message;
  });

  app.addHook('onResponse', (req: any, reply: any, done: any) => {
    try {
      collect(req, reply);
    } catch {
      try {
        const row = fallbackRow(req, reply);
        if (row) enqueueAudit(row);
      } catch {
        /* 审计自身异常绝不外抛 */
      }
    }
    done();
  });
}

/** 审计字段清洗：去掉换行与控制字符，避免未认证输入伪造/拆分审计条目或注入 CSV 公式 */
function clean(v: any, max: number): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

function collect(req: any, reply: any): void {
  const route = String(req.routeOptions?.url || req.routerPath || '');
  if (shouldSkip(req, route)) return;

  const meta = resolveRoute(req.method, route);
  const ctx = req.audit || {};
  const status = Number(reply.raw?.statusCode || reply.statusCode || 200);
  const code = (reply as any).__auditCode;
  const ok = typeof code === 'number' ? code === 0 : status < 400;
  const msg = String((reply as any).__auditMsg || '');

  // audit_log.uid 在 MySQL 中是 unsigned：旧版域名快捷登录用 uid=-did 表示，
// 直接写入会让严格模式下的整批 INSERT 失败。审计统一记 0（用户名仍保留域名标识）。
  let uid = Number(ctx.uid ?? req.user?.uid ?? 0);
  if (!Number.isFinite(uid) || uid < 0) uid = 0;
  const username = clean(ctx.username || req.user?.username || req.body?.username || '', 64);
  const errmsg = ok ? '' : clean(msg, 500);

  const scrubBody = ctx.scrubBody === true || SCRUB_BODY_ROUTES.has(route);
  const row: AuditRow = {
    uid,
    username,
    auth_type: String(req.user?.auth_type || 'session').slice(0, 16),
    api_key_id: Number(req.user?.api_key_id || 0),
    api_key_name: clean(req.user?.api_key_name || '', 64),
    module: clean(ctx.module || meta.module, 32),
    action: clean(ctx.action || meta.action, 48),
    method: req.method,
    path: clean(String(req.raw?.url || '').split('?')[0], 255),
    route: route.slice(0, 255),
    target_type: clean(ctx.targetType || meta.targetType || '', 32),
    target_id: ctx.targetId != null ? clean(ctx.targetId, 64) : '',
    target_name: clean(ctx.targetName || '', 255),
    summary: clean(ctx.summary || defaultSummary(ctx.module || meta.module, ctx.action || meta.action), 500),
    detail: buildDetail(req, ctx.detail, scrubBody),
    changes: ctx.changes?.length ? JSON.stringify(ctx.changes) : null,
    result: ok ? 1 : 0,
    errmsg,
    status,
    ip: String(req.ip || '').slice(0, 64),
    ua: String(req.headers?.['user-agent'] || '').slice(0, 255),
    cost_ms: Math.round(Number(reply.getResponseTime?.() || 0)),
    addtime: nowStr(),
  };
  enqueueAudit(row);
}

function fallbackRow(req: any, reply: any): AuditRow | null {
  const route = String(req.routeOptions?.url || req.routerPath || '');
  if (shouldSkip(req, route)) return null;
  const ctx = req.audit || {};
  const status = Number(reply.raw?.statusCode || reply.statusCode || 200);
  let uid = Number(ctx.uid ?? req.user?.uid ?? 0);
  if (!Number.isFinite(uid) || uid < 0) uid = 0;
  return {
    uid,
    username: clean(ctx.username || req.user?.username || req.body?.username || '', 64),
    auth_type: String(req.user?.auth_type || 'session').slice(0, 16),
    api_key_id: Number(req.user?.api_key_id || 0),
    api_key_name: clean(req.user?.api_key_name || '', 64),
    module: clean(ctx.module || 'audit', 32),
    action: clean(ctx.action || 'fallback', 48),
    method: req.method,
    path: clean(String(req.raw?.url || '').split('?')[0], 255),
    route: route.slice(0, 255),
    target_type: clean(ctx.targetType || '', 32),
    target_id: ctx.targetId != null ? clean(ctx.targetId, 64) : '',
    target_name: clean(ctx.targetName || '', 255),
    summary: clean(ctx.summary || '审计采集降级记录', 500),
    detail: null,
    changes: null,
    result: status < 400 ? 1 : 0,
    errmsg: '',
    status,
    ip: String(req.ip || '').slice(0, 64),
    ua: String(req.headers?.['user-agent'] || '').slice(0, 255),
    cost_ms: Math.round(Number(reply.getResponseTime?.() || 0)),
    addtime: nowStr(),
  };
}

function buildDetail(req: any, extra?: Record<string, any>, scrubBody = false): string | null {
  const detail = {
    params: req.params && Object.keys(req.params).length ? maskBody(req.params) : undefined,
    query: req.query && Object.keys(req.query).length ? maskBody(req.query) : undefined,
    body: scrubBody ? { _scrubbed: 'sensitive' } : maskBody(req.body),
    ...(extra ? { extra: maskBody(extra) } : {}),
  };
  const text = JSON.stringify(detail);
  const size = Buffer.byteLength(text);
  return size > 8000 ? JSON.stringify({ _tooLarge: size }) : text;
}

const MODULE_LABEL: Record<string, string> = {
  auth: '认证',
  domain: '域名',
  record: '解析记录',
  account: '账户',
  cdn: 'CDN',
  cert: '证书',
  user: '用户',
  system: '系统',
  cloudflare: 'Cloudflare',
  schedule: '定时任务',
  monitor: '监控',
  dnscheck: 'DNS 检测',
  optimize: '优选 IP',
  preheat: '预热',
  expire: '到期提醒',
  backup: '备份',
  vault: '凭证保险库',
  apikeys: 'API 密钥',
  jobs: '异步任务',
  events: '事件回调',
};

function defaultSummary(module: string, action: string): string {
  return `${MODULE_LABEL[module] || module}操作（${action}）`;
}
