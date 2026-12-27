import { decryptText, encryptText } from '../secret.js';
import { U1_PREFIX } from '../vault/keys.js';

/**
 * 参与备份的表，顺序即导入顺序（父表先于子表）。
 * 与数据库全部表的差集必须恰好等于 RUNTIME_TABLES，否则 check:backup-api 会失败。
 */
export const TABLES = [
  'config', 'announcement', 'event_subscription',
  'user', 'user_vault', 'api_key', 'permission', 'cdn_permission', 'domain_category',
  'user_pref', 'user_invite', 'recovery_code',
  'account', 'domain', 'domain_alias',
  'cdn_account', 'cdn_domain', 'cdn_cache_rule',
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
] as const;

export type BackupTable = (typeof TABLES)[number];

/**
 * 明确不进整站归档的运行态 / 派生数据表，恢复（replace）时会清空而非从归档写回：
 * - 会话与登录态：user_session、trusted_device、sso_auth_state、sso_ticket、token_revocation、totp_replay、
 *   legacy_nonce、reg_verify、rate_limit、idempotency_key
 * - 队列与计数器：async_job、notice_queue、retry_task、task_day、backup_job
 * - 告警/通知运行态：alert_state、inbox_state、oncall_silence、oncall_alert_notify、oncall_nag、
 *   notification_log、event_delivery
 * - 可重新拉取的统计与探测结果：cdn_stat_data、domain_subcount、dns_probe_result
 * 新增表若既不在 TABLES 也不在本列表，check:backup-full 会直接报错，避免备份静默漏表。
 */
export const RUNTIME_TABLES = [
  'alert_state',
  'async_job',
  'backup_job',
  'cdn_stat_data',
  'dns_probe_result',
  'domain_subcount',
  'event_delivery',
  'idempotency_key',
  'inbox_state',
  'legacy_nonce',
  'notice_queue',
  'notification_log',
  'oncall_alert_notify',
  'oncall_nag',
  'oncall_silence',
  'rate_limit',
  'reg_verify',
  'retry_task',
  'sso_auth_state',
  'sso_ticket',
  'task_day',
  'token_revocation',
  'totp_replay',
  'trusted_device',
  'user_session',
] as const;

/** 永不写入归档的列（config 的 sys_key/maintenance 在 export.ts 中按行过滤） */
export const EXCLUDE_COLUMNS: Record<string, string[]> = {
  user: ['login_fail', 'login_locked_until', 'totp_fail', 'totp_locked_until'],
  // 保险库锁定状态属于运行态：随备份恢复会把锁定带回，构造归档还可设置远期 locked_until
  user_vault: ['fail_count', 'locked_until'],
};

export const ENC_V1_PREFIX = 'enc:v1:';
/** 新版配置密文前缀（HKDF 域分离）；导出/导入必须与 v1 同样处理，否则恢复后无法解密 */
export const ENC_V2_PREFIX = 'enc:v2:';

/** 归档中 Buffer 的传输形态：base64 包装，避免 JSON.stringify 变成 {type:'Buffer'} */
export interface B64Value {
  __b64: string;
}

/** enc:v1: 在归档中改为明文标记（归档本身强制加密），导入时用目标 sys_key 重新加密 */
export interface PlainEncValue {
  __encv1: string;
}

export function isB64Value(v: any): v is B64Value {
  return !!v && typeof v === 'object' && typeof v.__b64 === 'string';
}

export function isPlainEncValue(v: any): v is PlainEncValue {
  return !!v && typeof v === 'object' && typeof v.__encv1 === 'string';
}

/**
 * 导出时序列化单个列值。
 * - Buffer（VARBINARY）转 base64 标记
 * - enc:u1: 原样保留，私有凭证不能落地为明文
 * - enc:v1: 用源 sys_key 解出明文后以标记存放，导入端用目标 sys_key 重新加密
 */
export function encodeStoredValue(v: any): any {
  if (Buffer.isBuffer(v)) return { __b64: v.toString('base64') } as B64Value;
  if (v instanceof Date) return v.toISOString();
  if (typeof v !== 'string') return v;
  if (v.startsWith(U1_PREFIX)) return v;
  if (v.startsWith(ENC_V1_PREFIX) || v.startsWith(ENC_V2_PREFIX)) {
    const plain = decryptText(v);
    if (plain !== null) return { __encv1: plain } as PlainEncValue;
  }
  return v;
}

/** 导入时还原列值；enc:u1: 保持原样（顺序不能反，否则私有凭证会被当成坏密文） */
export function decodeStoredValue(v: any): any {
  if (Buffer.isBuffer(v)) return v;
  if (isB64Value(v)) return Buffer.from(v.__b64, 'base64');
  if (isPlainEncValue(v)) return encryptText(v.__encv1);
  // JSON 列在导出时已被 mysql2 解析为对象/数组，写回前必须还原为 JSON 文本
  if (v && typeof v === 'object') return JSON.stringify(v);
  return v;
}

export function encodeRow(row: Record<string, any>, columns: string[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const col of columns) out[col] = encodeStoredValue(row[col]);
  return out;
}
