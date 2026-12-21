/* 观测 · 审计日志：事件模型、动作字典与分组 */

export interface AuditChange {
  field: string;
  from?: string;
  to?: string;
}

export interface AuditEvent {
  id: number;
  uid: number;
  username: string;
  user_role?: string;
  module: string;
  action: string;
  method: string;
  path: string;
  target_type: string;
  target_id: string;
  target_name: string;
  summary: string;
  detail?: any;
  changes: AuditChange[];
  result: number;
  errmsg: string;
  status: number;
  ip: string;
  ua: string;
  cost_ms: number;
  addtime: string;
  /** 后端未提供时由前端补：客户端类型 */
  client?: string;
}

export type Tone = 'ok' | 'info' | 'warn' | 'danger' | 'neutral' | 'violet';

export const MODULES: Record<string, { label: string; tone: Tone }> = {
  record: { label: '解析记录', tone: 'info' },
  dns: { label: '解析记录', tone: 'info' },
  domain: { label: '域名', tone: 'info' },
  cdn: { label: '加速与站点', tone: 'violet' },
  cert: { label: '证书', tone: 'ok' },
  task: { label: '自动化', tone: 'warn' },
  dmtask: { label: '监控任务', tone: 'warn' },
  provider: { label: '服务商', tone: 'violet' },
  account: { label: '服务商', tone: 'violet' },
  system: { label: '系统', tone: 'neutral' },
  auth: { label: '登录', tone: 'neutral' },
  user: { label: '用户', tone: 'violet' },
  apikey: { label: 'API 令牌', tone: 'warn' },
  backup: { label: '备份', tone: 'info' },
  vault: { label: '保险库', tone: 'danger' },
  deploy: { label: '部署', tone: 'ok' },
  optimize: { label: '优选 IP', tone: 'info' },
  schedule: { label: '调度', tone: 'warn' },
};

interface ActionMeta {
  label: string;
  tone: Tone;
  /** 敏感操作：私钥、凭据、吊销、权限 */
  sensitive?: boolean;
}

const ACTIONS: Record<string, ActionMeta> = {
  'record.create': { label: '新增解析记录', tone: 'ok' },
  'record.update': { label: '修改解析记录', tone: 'info' },
  'record.delete': { label: '删除解析记录', tone: 'danger' },
  'record.batch': { label: '批量操作', tone: 'warn' },
  'record.import': { label: '导入解析记录', tone: 'info' },
  'domain.update': { label: '修改域名', tone: 'info' },
  'domain.notice': { label: '修改提醒', tone: 'neutral' },
  'cdn.domain.create': { label: '添加加速域名', tone: 'ok' },
  'cdn.domain.delete': { label: '移除加速域名', tone: 'danger' },
  'cdn.cache.purge': { label: '刷新缓存', tone: 'warn' },
  'cdn.site.update': { label: '修改站点', tone: 'info' },
  'cert.order.create': { label: '申请证书', tone: 'ok' },
  'cert.order.renew': { label: '续签证书', tone: 'ok' },
  'cert.order.revoke': { label: '吊销证书', tone: 'danger', sensitive: true },
  'cert.files.download': { label: '下载证书私钥', tone: 'warn', sensitive: true },
  'task.create': { label: '新建任务', tone: 'ok' },
  'task.update': { label: '修改任务', tone: 'info' },
  'task.toggle': { label: '启停任务', tone: 'neutral' },
  'task.run': { label: '立即运行', tone: 'info' },
  'task.delete': { label: '删除任务', tone: 'danger' },
  'provider.create': { label: '接入服务商', tone: 'ok' },
  'provider.update': { label: '修改凭据', tone: 'warn', sensitive: true },
  'provider.delete': { label: '移除服务商', tone: 'danger' },
  'system.settings.update': { label: '修改系统参数', tone: 'warn', sensitive: true },
  'user.create': { label: '新增用户', tone: 'ok' },
  'user.role': { label: '修改角色', tone: 'warn', sensitive: true },
  'user.disable': { label: '停用用户', tone: 'danger' },
  'auth.login': { label: '登录', tone: 'neutral' },
  'auth.login.fail': { label: '登录失败', tone: 'danger' },
  'auth.logout': { label: '退出登录', tone: 'neutral' },
  'data.export': { label: '导出数据', tone: 'warn' },
};

/**
 * 后端写进审计表的 action 有 300 多种（见 lib/audit/catalog.ts），
 * 前端这张精确表只覆盖了最常见的。剩下的靠「区域 + 动词」拼：
 * dns.record.update → 解析 · 修改。宁可粗一点，也不能把一列 "update" 摆给用户。
 */
const AREA: Record<string, string> = {
  dns: '解析记录', cert: '证书', cdn: 'CDN', account: '服务商', auth: '登录',
  backup: '备份', apikey: 'API 令牌', dmtask: '监控', domain: '域名',
  user: '用户', system: '系统', vault: '保险库', schedule: '调度', deploy: '部署',
  optimize: '优选', cred: '凭据', alert: '告警', job: '作业', setup: '安装',
};

const VERB: Record<string, { label: string; tone: Tone }> = {
  create: { label: '新增', tone: 'ok' },
  update: { label: '修改', tone: 'info' },
  delete: { label: '删除', tone: 'danger' },
  revoke: { label: '吊销', tone: 'danger' },
  revokeAll: { label: '全部吊销', tone: 'danger' },
  rotate: { label: '轮换', tone: 'warn' },
  toggle: { label: '启停', tone: 'warn' },
  status: { label: '启停', tone: 'warn' },
  run: { label: '运行', tone: 'info' },
  retry: { label: '重试', tone: 'warn' },
  test: { label: '测试', tone: 'neutral' },
  login: { label: '登录', tone: 'neutral' },
  logout: { label: '退出', tone: 'neutral' },
  logoutAll: { label: '全部退出', tone: 'warn' },
  register: { label: '注册', tone: 'ok' },
  export: { label: '导出', tone: 'warn' },
  import: { label: '导入', tone: 'warn' },
  restore: { label: '恢复', tone: 'danger' },
  pull: { label: '拉取', tone: 'info' },
  download: { label: '下载', tone: 'warn' },
  scan: { label: '扫描', tone: 'info' },
  purge: { label: '刷新', tone: 'warn' },
  issue: { label: '签发', tone: 'ok' },
  renew: { label: '续签', tone: 'ok' },
  access: { label: '访问', tone: 'info' },
  enable: { label: '启用', tone: 'warn' },
  disable: { label: '停用', tone: 'warn' },
};

const SENSITIVE_VERBS = new Set(['revoke', 'revokeAll', 'rotate', 'import', 'restore', 'download']);

export function actionMeta(action: string): ActionMeta {
  if (ACTIONS[action]) return ACTIONS[action];
  const parts = String(action || '').split('.').filter(Boolean);
  if (!parts.length) return { label: '其他', tone: 'neutral' };
  const verb = parts[parts.length - 1];
  const area = AREA[parts[0]];
  const v = VERB[verb];
  // 认不出动词就退回最后一段，至少比整串英文短
  const label = area && v ? `${area} · ${v.label}` : v ? v.label : verb;
  const sensitive = SENSITIVE_VERBS.has(verb) || parts[0] === 'vault' || (parts[0] === 'account' && verb === 'update');
  return { label, tone: v?.tone || 'neutral', sensitive };
}

export function moduleMeta(m: string) {
  return MODULES[m] || { label: m || '其他', tone: 'neutral' as Tone };
}

export function isSensitive(e: AuditEvent) {
  return !!actionMeta(e.action).sensitive;
}

export function parseAt(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(String(v).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 09:41:22 */
export function timeOf(v: string) {
  const d = parseAt(v);
  if (!d) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function dayKey(v: string) {
  return String(v).slice(0, 10);
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function dayLabel(key: string) {
  const d = parseAt(key + ' 00:00:00');
  if (!d) return key;
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const diff = Math.round((t0 - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === 2) return '前天';
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${WEEK[d.getDay()]}`;
}

export function fullTime(v: string) {
  const d = parseAt(v);
  if (!d) return v || '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 从 UA 里读一个能看的客户端名，读不出就截断 */
export function clientOf(e: AuditEvent) {
  if (e.client) return e.client;
  const ua = e.ua || '';
  if (/curl|python-requests|go-http|okhttp|axios/i.test(ua)) {
    if (/curl/i.test(ua)) return 'curl';
    if (/python/i.test(ua)) return 'Python 脚本';
    if (/go-http/i.test(ua)) return 'Go 客户端';
    if (/okhttp/i.test(ua)) return 'Android App';
    return 'HTTP 客户端';
  }
  if (/MicroMessenger/i.test(ua)) return '微信内置浏览器';
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua)) return 'Safari';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (!ua) return '未知客户端';
  return ua.length > 28 ? ua.slice(0, 28) + '…' : ua;
}

export function isMobileUA(ua: string) {
  return /Mobile|Android|iPhone|iPad/i.test(ua || '');
}

export function groupByDay(list: AuditEvent[]) {
  const map = new Map<string, AuditEvent[]>();
  for (const e of list) {
    const k = dayKey(e.addtime);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(e);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, items]) => ({
      key,
      label: dayLabel(key),
      items,
      failures: items.filter((i) => i.result !== 1).length,
      sensitive: items.filter(isSensitive).length,
    }));
}

/** 事件可跳转的对象 */
export function targetRoute(e: AuditEvent): string | null {
  if (e.target_type === 'domain') return `/v2/domains/${e.target_id}`;
  if (e.target_type === 'record') {
    const did = e.detail?.domainId ?? e.detail?.domain_id;
    return did ? `/v2/domains/${did}` : null;
  }
  if (e.target_type === 'site') return `/v2/sites/${e.target_id}`;
  if (e.target_type === 'task') return '/v2/tasks';
  if (e.target_type === 'cert') return '/v2/certificates';
  if (e.target_type === 'provider') return '/v2/providers';
  return null;
}

export function targetLabel(e: AuditEvent) {
  if (e.target_type === 'record') return '打开所属域名';
  if (e.target_type === 'task') return '打开任务中心';
  if (e.target_type === 'cert') return '打开证书中心';
  if (e.target_type === 'provider') return '打开服务商';
  return '查看关联资源';
}

export function payloadPreview(detail: any) {
  if (!detail) return '';
  try {
    const body = detail.body ?? detail.params ?? detail;
    return JSON.stringify(body, null, 2);
  } catch {
    return '';
  }
}
