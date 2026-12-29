/* 备份与恢复：整站归档、目的地、计划、密钥与校验
 *
 * 页面原先是设计稿模型：/api/backup/overview 一次给「还原点、影响清单、逐条冲突、
 * 密钥指纹与轮换天数、存储用量、恢复演练」。后端实际是：
 *   · backup_job（整站 / 个人；状态 success/failed/running；kind manual/schedule/pre_restore）
 *   · backup_destination（webdav / s3，config 掩码回显）
 *   · backup_schedule（daily / weekly，hour / minute / weekday 1-7）
 *   · 密钥只有「是否已配置」「是否由环境变量托管」——没有指纹、算法与轮换时间
 *   · 恢复校验只能给出「归档里每张表有多少行」，没有逐条冲突比对
 * 这里只保留后端真的有的字段与函数。
 */

export interface BackupJob {
  id: number;
  kind: string;
  scope: string;
  status: string;
  file_name: string;
  file_size: number;
  dest: string;
  dest_id: number;
  include_logs: number;
  schedule_id: number;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

export type DestType = 'webdav' | 's3';

export interface BackupDest {
  id: number;
  name: string;
  type: DestType | string;
  config: Record<string, any>;
  enabled: number;
  last_test_at: string | null;
  last_test_ok: number | null;
  last_test_msg: string | null;
  addtime?: string;
}

export interface BackupSchedule {
  id: number;
  name: string;
  freq: string;
  hour: number;
  minute: number;
  weekday: number;
  include_logs: number;
  dest_id: number;
  keep_count: number;
  keep_days: number;
  enabled: number;
  next_run: string;
  last_run?: string | null;
  last_result?: string | null;
  addtime?: string;
}

export interface RestoreStatus {
  running: boolean;
  stage: string;
  message: string;
  startedAt: number;
  finishedAt: number;
  ok: boolean;
  maintenance: boolean;
}

export interface BackupOverview {
  jobs: BackupJob[];
  total: number;
  summary: Record<string, number>;
  last_success_at: string;
  last_success: null | { id: number; file_name: string; file_size: number; created_at: string; finished_at: string | null };
  earliest_success_at: string;
  dests: BackupDest[];
  schedules: BackupSchedule[];
  key: { configured: boolean; managedByEnv: boolean };
  restore: RestoreStatus;
}

export interface VerifyTable {
  inserted: number;
  reused: number;
  skipped: number;
  dropped: number;
}

export interface VerifyResult {
  jobId: number;
  fileName: string;
  size: number;
  createdAt: string;
  archiveCreatedAt: string;
  appVersion: string;
  scope: string;
  tables: Record<string, VerifyTable>;
  warnings: string[];
  totalRows: number;
  tableCount: number;
  /** 从本地上传的文件预检时没有 jobId */
  fromFile?: boolean;
}

export type RestoreMode = 'replace' | 'merge';

export const JOB_META: Record<string, { label: string; tone: string }> = {
  success: { label: '成功', tone: 'ok' },
  failed: { label: '失败', tone: 'danger' },
  running: { label: '进行中', tone: 'info' },
};

export const KIND_META: Record<string, { label: string; tone: string }> = {
  manual: { label: '手动', tone: 'info' },
  schedule: { label: '计划', tone: 'ok' },
  pre_restore: { label: '恢复前快照', tone: 'violet' },
};

export const DEST_META: Record<string, { label: string; tone: string }> = {
  webdav: { label: 'WebDAV', tone: 'info' },
  s3: { label: 'S3 对象存储', tone: 'violet' },
};

export const DEST_STATE: Record<string, { label: string; tone: string }> = {
  ok: { label: '测试通过', tone: 'ok' },
  fail: { label: '测试失败', tone: 'danger' },
  untested: { label: '还没测试', tone: 'neutral' },
  off: { label: '已停用', tone: 'neutral' },
};

export const MODE_META: Record<RestoreMode, { label: string; desc: string }> = {
  replace: {
    label: '整站替换',
    desc: '先自动生成一份恢复前快照，再用备份替换全部业务数据；完成后所有登录会话立即失效，需要重新登录。',
  },
  merge: {
    label: '合并导入',
    desc: '不删除备份里没有的数据，按表逐条写入或复用已有记录；整站合并同样只允许超级管理员执行。',
  },
};

function jobMeta(status: string) {
  return JOB_META[status] || { label: status || '未知', tone: 'neutral' };
}

export function jobStatusMeta(status: string) {
  return jobMeta(status);
}

export function kindMeta(kind: string) {
  return KIND_META[kind] || { label: kind || '备份', tone: 'neutral' };
}

export function destMeta(type: string) {
  return DEST_META[type] || { label: String(type || '未知'), tone: 'neutral' };
}

export function destState(d: BackupDest): string {
  if (Number(d.enabled ?? 1) !== 1) return 'off';
  if (!d.last_test_at) return 'untested';
  return Number(d.last_test_ok) === 1 ? 'ok' : 'fail';
}

export function destStateMeta(state: string) {
  return DEST_STATE[state] || DEST_STATE.untested;
}

/** 目标地址只展示非敏感部分（凭据已被后端掩码） */
export function destEndpoint(d: BackupDest): string {
  const cfg = d.config || {};
  if (d.type === 'webdav') return String(cfg.url || '');
  const endpoint = cfg.endpoint ? String(cfg.endpoint) : 'AWS S3';
  const bucket = cfg.bucket ? `/${cfg.bucket}` : '';
  const prefix = cfg.prefix ? `/${String(cfg.prefix).replace(/^\/+|\/+$/g, '')}` : '';
  return `${endpoint}${bucket}${prefix}`;
}

export function fmtSize(bytes: number): string {
  if (!bytes) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(v < 10 ? 1 : 0)} ${u[i]}`;
}

export function shortSize(n: number): string {
  return fmtSize(n).replace(' MB', 'MB').replace(' GB', 'GB');
}

export function fmtCost(sec: number): string {
  if (!sec && sec !== 0) return '—';
  if (sec <= 0) return '< 1 秒';
  if (sec <= 90) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} 分 ${s} 秒` : `${m} 分`;
}

export function parseTime(at?: string | null): number {
  if (!at) return 0;
  const t = new Date(String(at).replace(' ', 'T')).getTime();
  return Number.isFinite(t) ? t : 0;
}

export function splitAt(at: string): { day: string; time: string } {
  const s = String(at || '');
  return { day: s.slice(5, 10), time: s.slice(11, 16) };
}

export function dayWord(at: string): string {
  const t = parseTime(at);
  if (!t) return '—';
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diff = Math.round((base - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === 2) return '前天';
  if (diff < 0) return `${-diff} 天后`;
  return `${diff} 天前`;
}

export function relTime(at?: string | null): string {
  const t = parseTime(at);
  if (!t) return '从未';
  const diff = Date.now() - t;
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  return `${Math.floor(diff / 86400_000)} 天前`;
}

/** 耗时 = finished_at - created_at；还没结束返回 null */
export function elapsedOf(job: BackupJob): number | null {
  const a = parseTime(job.created_at);
  const b = parseTime(job.finished_at);
  if (!a || !b) return null;
  return Math.max(0, Math.round((b - a) / 1000));
}

export function elapsedText(job: BackupJob): string {
  const s = elapsedOf(job);
  return s === null ? '—' : fmtCost(s);
}

export function jobSizePct(job: BackupJob, maxSize: number): number {
  if (!job.file_size || !maxSize) return 0;
  return Math.max(4, Math.min(100, Math.round((job.file_size / maxSize) * 100)));
}

export function jobTargetName(job: BackupJob, dests: BackupDest[]): string {
  const id = Number(job.dest_id || 0);
  if (id > 0) {
    const d = dests.find((x) => x.id === id);
    if (d) return d.name;
  }
  if (job.dest === 'webdav') return 'WebDAV';
  if (job.dest === 's3') return 'S3 对象存储';
  return '本地目录';
}

export function jobTargetType(job: BackupJob): string {
  const t = String(job.dest || 'local');
  return t === 'webdav' || t === 's3' ? t : 'local';
}

/** 可恢复点：成功且归档文件名存在的整站备份 */
export function recoverableJobs(jobs: BackupJob[]): BackupJob[] {
  return jobs.filter((j) => j.status === 'success' && j.scope === 'site' && !!j.file_name);
}

export function weekdayText(n: number): string {
  const names = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const v = Math.trunc(Number(n) || 0);
  return names[v] || `周${v}`;
}

export function schedAt(s: BackupSchedule): string {
  const p = (n: number) => String(Math.trunc(Number(n) || 0)).padStart(2, '0');
  return `${p(s.hour)}:${p(s.minute)}`;
}

export function schedFreq(s: BackupSchedule): string {
  return s.freq === 'weekly' ? `每${weekdayText(s.weekday)}` : '每天';
}

export function schedRetention(s: BackupSchedule): string {
  return `保留 ${s.keep_count} 份 / ${s.keep_days} 天`;
}

/** 启用中的计划里最早的下一次执行时间 */
export function nextRunOf(schedules: BackupSchedule[]): string {
  let best = '';
  for (const s of schedules) {
    if (Number(s.enabled) !== 1 || !s.next_run) continue;
    if (!best || s.next_run < best) best = s.next_run;
  }
  return best;
}

export function nextRunIn(nextRun: string, now = Date.now()): string {
  const t = parseTime(nextRun);
  if (!t) return '未排期';
  const diff = t - now;
  if (diff <= 0) return '即将开始';
  const h = Math.floor(diff / 3600_000);
  const m = Math.floor((diff % 3600_000) / 60_000);
  return h ? `${h} 小时 ${m} 分后` : `${m} 分钟后`;
}

/** 与后端 manifest.TABLES 同序（check-shell 第 14 节比对） */
export const TABLE_ORDER = [
  'config', 'announcement', 'event_subscription',
  'user', 'user_vault', 'api_key', 'permission', 'domain_category',
  'user_pref', 'user_invite', 'recovery_code',
  'account', 'domain', 'domain_alias',
  'cdn_account', 'cdn_permission', 'cdn_domain', 'cdn_cache_rule',
  'cert_account', 'cert_order', 'cert_domain', 'cert_cname', 'cert_deploy', 'cert_link_log',
  'cf_rule_credential',
  'dmtask', 'dmlog', 'optimizeip', 'sctask', 'dns_check_task',
  'cdn_preheat_task', 'cdn_cache_task',
  'site_security', 'site_rule', 'site_rule_apply',
  'sso_provider', 'user_identity',
  'directory_source', 'directory_run',
  'approval_rule', 'approval_request', 'approval_decision',
  'retry_policy',
  'notify_route', 'notify_silence',
  'oncall_shift', 'oncall_escalation',
  'cred_meta', 'cred_plan', 'cred_rollback', 'cred_rotation', 'cred_probe', 'cred_probe_log', 'cred_revoke',
  'deploy_account_meta', 'deploy_account_history', 'deploy_account_log',
  'incident', 'incident_action', 'incident_event',
  'reg_code', 'log', 'audit_log',
  'backup_destination', 'backup_schedule',
];

export const TABLE_LABEL: Record<string, string> = {
  config: '系统配置',
  announcement: '公告',
  event_subscription: '事件订阅',
  user: '用户',
  user_vault: '用户保险库',
  api_key: 'API 令牌',
  permission: '域名权限',
  cdn_permission: 'CDN 权限',
  domain_category: '域名分类',
  user_pref: '用户偏好',
  user_invite: '用户邀请',
  recovery_code: '恢复码',
  account: '解析账户',
  domain: '域名',
  domain_alias: '域名别名',
  cdn_account: 'CDN 账户',
  cdn_domain: '加速域名',
  cdn_cache_rule: '缓存规则',
  cert_account: '证书账户',
  cert_order: '证书订单',
  cert_domain: '证书域名',
  cert_cname: 'CNAME 验证',
  cert_deploy: '部署任务',
  cert_link_log: '证书关联日志',
  cf_rule_credential: 'CF 规则凭据',
  dmtask: '容灾策略',
  dmlog: '容灾日志',
  optimizeip: '优选 IP 任务',
  sctask: '定时任务',
  dns_check_task: 'DNS 检测',
  cdn_preheat_task: '预热任务',
  cdn_cache_task: '刷新任务',
  site_security: '站点安全设置',
  site_rule: '站点策略',
  site_rule_apply: '策略下发记录',
  sso_provider: '单点登录配置',
  user_identity: '单点登录绑定',
  directory_source: '目录同步源',
  directory_run: '目录同步记录',
  approval_rule: '审批规则',
  approval_request: '审批单',
  approval_decision: '审批记录',
  retry_policy: '重试策略',
  notify_route: '通知路由',
  notify_silence: '静默时段',
  oncall_shift: '值班表',
  oncall_escalation: '升级链',
  cred_meta: '凭据治理设置',
  cred_plan: '凭据轮换计划',
  cred_rollback: '凭据回滚副本',
  cred_rotation: '凭据轮换记录',
  cred_probe: '凭据探测状态',
  cred_probe_log: '凭据探测记录',
  cred_revoke: '凭据吊销记录',
  deploy_account_meta: '部署账户设置',
  deploy_account_history: '部署账户变更',
  deploy_account_log: '部署账户日志',
  incident: '事故记录',
  incident_action: '事故待办',
  incident_event: '事故时间线',
  reg_code: '注册码',
  log: '操作日志',
  audit_log: '审计日志',
  backup_destination: '备份目标',
  backup_schedule: '备份计划',
};

export function tableLabel(name: string): string {
  return TABLE_LABEL[name] || name;
}

export interface VerifyTableRow {
  name: string;
  label: string;
  rows: number;
}

/** 归档里非空表按后端导出顺序排列 */
export function verifyTables(tables: Record<string, VerifyTable>): VerifyTableRow[] {
  const names = Object.keys(tables || {});
  const order = (n: string) => {
    const i = TABLE_ORDER.indexOf(n);
    return i < 0 ? TABLE_ORDER.length : i;
  };
  return names
    .map((name) => ({ name, label: tableLabel(name), rows: Number(tables[name]?.inserted || 0) }))
    .filter((t) => t.rows > 0)
    .sort((a, b) => order(a.name) - order(b.name) || a.name.localeCompare(b.name));
}

export function verifySummary(tables: Record<string, VerifyTable>): { tables: number; nonEmpty: number; rows: number } {
  const list = Object.values(tables || {});
  let rows = 0;
  let nonEmpty = 0;
  for (const t of list) {
    const n = Number(t?.inserted || 0);
    rows += n;
    if (n > 0) nonEmpty++;
  }
  return { tables: list.length, nonEmpty, rows };
}

/** 把本地文件 dry_run 的 ImportReport 归一成与 /restore/verify 相同的形状 */
export function verifyFromImport(report: any, fileName: string, size: number): VerifyResult {
  const tables = (report?.tables || {}) as Record<string, VerifyTable>;
  const sum = verifySummary(tables);
  return {
    jobId: 0,
    fileName,
    size,
    createdAt: '',
    archiveCreatedAt: '',
    appVersion: '',
    scope: String(report?.scope || ''),
    tables,
    warnings: Array.isArray(report?.warnings) ? report.warnings.map(String) : [],
    totalRows: sum.rows,
    tableCount: sum.tables,
    fromFile: true,
  };
}

/** 确认文本：整站在线恢复固定 RESTORE；文件导入只在替换时要求 REPLACE */
export function requiredConfirm(mode: RestoreMode, fromFile: boolean): string {
  if (!fromFile) return 'RESTORE';
  return mode === 'replace' ? 'REPLACE' : '';
}

export function stageLabel(stage: string): string {
  switch (stage) {
    case 'snapshot':
      return '生成恢复前快照';
    case 'import':
      return '写入数据';
    case 'cleanup':
      return '刷新缓存';
    case 'done':
      return '完成';
    case 'failed':
      return '失败';
    default:
      return '准备中';
  }
}

export function stagePct(stage: string): number {
  switch (stage) {
    case 'snapshot':
      return 18;
    case 'import':
      return 62;
    case 'cleanup':
      return 90;
    case 'done':
      return 100;
    default:
      return 6;
  }
}
