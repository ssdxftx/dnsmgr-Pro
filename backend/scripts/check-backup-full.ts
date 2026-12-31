// 整站备份完整性自检：
//   1. 数据库全部表必须恰好被 TABLES（进归档）与 RUNTIME_TABLES（运行态，明确排除）覆盖，
//      新增表如果漏登记会在这里直接失败，避免整站备份静默漏表。
//   2. 用真实 SQLite + 归档对「站点安全设置 / 站点策略 / 单点登录 / 目录同步 / 审批 / 重试 /
//      通知路由 / 值班 / 凭据治理 / 部署账户 / 事故 / 操作日志 / 用户偏好」等新增覆盖的数据做
//      导出 → 替换恢复往返，校验行数、密文字段与账户 ID 重映射。

import { mkdtemp } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    console.error('失败：' + message);
    process.exit(1);
  }
  console.log('通过：' + message);
}

process.env.DNSMGR_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), 'dnsmgr-backup-full-'));
process.env.DNSMGR_DATA_PERSISTENT = '1';
process.env.DB_TYPE = 'sqlite';
process.env.DNSMGR_CONFIG_KEY = 'full-check-config-key-'.padEnd(40, 'k');

const installer = await import('../src/installer.js');
const db = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { exportBackup } = await import('../src/lib/backup/export.js');
const { importArchive } = await import('../src/lib/backup/import.js');
const {
  getBackupKey,
  keyForArchive,
  parseBackupKey,
  parseBackupKeys,
} = await import('../src/lib/backup/key.js');
const { backupsDir } = await import('../src/lib/backup/archive.js');
const { encryptText, decryptText } = await import('../src/lib/secret.js');
const { configSet, configGet } = await import('../src/config.js');
const { TABLES, RUNTIME_TABLES } = await import('../src/lib/backup/manifest.js');
const { SITE_USER_SCOPED_TABLES } = await import('../src/lib/backup/export.js');

const install = await installer.performInstall(
  { db_type: 'sqlite', db_host: '', db_port: 3306, db_user: '', db_password: '', db_name: 'sqlite', db_prefix: 'dnsmgr_', db_file: '' },
  'admin',
  'password123',
);
assert(install.ok, 'SQLite 全新安装成功');
await migrate();

const T = db.table;

// ================= 1. 表覆盖完整性 =================
const dbTables: string[] = (
  (await db.query(`SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dnsmgr_%'`)) as any[]
).map((r) => String(r.name).replace(/^dnsmgr_/, ''));
const backed = new Set<string>(TABLES);
const runtime = new Set<string>(RUNTIME_TABLES);
const overlap = [...backed].filter((t) => runtime.has(t));
const uncovered = dbTables.filter((t) => !backed.has(t) && !runtime.has(t));
const unknown = [...backed, ...runtime].filter((t) => !dbTables.includes(t));
assert(overlap.length === 0, `备份表与运行态表无交集（${overlap.join('、') || '无'}）`);
assert(uncovered.length === 0, `数据库全部表都已归类（未覆盖：${uncovered.join('、') || '无'}）`);
assert(unknown.length === 0, `清单中没有不存在的表（${unknown.join('、') || '无'}）`);
assert(dbTables.length === backed.size + runtime.size, `表数量对账：${dbTables.length} = ${backed.size} 备份 + ${runtime.size} 运行态`);

// 表里带用户归属列，就必须在 siteFilter 的排除映射里登记，否则「排除用户」会被新表绕过
const scopedTables = new Set(SITE_USER_SCOPED_TABLES);
const userColRe = /^(uid|owner_uid|requester_uid|by_uid|created_by|applied_by|updated_by|invited_by|accepted_uid|owner|by_name|actor|who)$/;
const unscoped: string[] = [];
for (const t of TABLES) {
  const cols = (await db.query(`PRAGMA table_info(${T(t)})`)) as any[];
  const hit = cols.map((c) => String(c.name)).filter((c) => userColRe.test(c));
  if (hit.length && !scopedTables.has(t)) unscoped.push(`${t}(${hit.join('/')})`);
}
assert(unscoped.length === 0, `带用户归属列的表都已登记整站排除映射（漏登记：${unscoped.join('、') || '无'}）`);

// ================= 2. 写入哨兵数据 =================
const now = '2026-12-27 00:00:00';
async function ins(name: string, row: Record<string, any>): Promise<number> {
  const keys = Object.keys(row);
  const res: any = await db.query(
    `INSERT INTO ${T(name)} (${keys.map((k) => '`' + k + '`').join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((k) => row[k]),
  );
  return Number(res?.insertId || 0);
}
const admin = (await db.query(`SELECT id FROM ${T('user')} LIMIT 1`))[0] as any;
const uid = Number(admin.id);

const dnsId = await ins('account', { type: 'aliyun', name: 'dns-sentinel', config: '{}', remark: '', owner_uid: 0, visibility: 'shared', addtime: now });
const cdnId = await ins('cdn_account', { type: 'aliyun_esa', name: 'cdn-sentinel', config: '{}', owner_uid: 0, visibility: 'shared', addtime: now });
const certId = await ins('cert_account', { type: 'letsencrypt', name: 'cert-sentinel', config: '{}', deploy: 1, owner_uid: 0, visibility: 'shared', addtime: now });
await ins('cdn_domain', { aid: cdnId, did: 0, name: 'site.example.com', route: 'aliyun_esa', zone_id: 'zone-1', origin: '1.2.3.4', addtime: now });
const siteKey = `${cdnId}:zone-1`;
await configSet('site_name', '哨兵站点标题');

await ins('user_pref', { uid, prefs: '{"theme":"light","density":"compact"}', updatetime: now });
await ins('user_invite', { email: 'invite@example.com', role: 'viewer', token_hash: 'invite-hash-1', status: 0, invited_by: uid, accepted_uid: 0, created_at: now });
await ins('recovery_code', { uid, code_hash: 'recovery-hash-1', created_at: now });
const ssoId = await ins('sso_provider', { protocol: 'oidc', enabled: 1, issuer: 'https://idp.example.com', client_id: 'cid-1', client_secret_enc: encryptText('sso-secret-1'), scopes: 'openid email', created_at: now, updated_at: now });
await ins('user_identity', { uid, provider_id: ssoId, subject: 'sub-1', username: 'admin', email: 'admin@example.com', created_at: now });
await ins('directory_source', { name: 'dir-1', kind: 'scim', base_url: 'https://dir.example.com', token_enc: encryptText('dir-token-1'), enabled: 1, default_role: 'viewer', created_at: now, updated_at: now });
await ins('directory_run', { at: now, trigger_type: 'manual', result: 'ok', added: 2, disabled: 0, skipped: 1, ms: 123, note: 'sentinel' });
await ins('site_security', { site_key: siteKey, waf_mode: 'block', updated_by: uid, updated_at: now });
const ruleId = await ins('site_rule', { name: 'rule-1', group_name: 'security', priority: 10, enabled: 1, conditions_json: '[]', action_type: 'forceHttps', action_value: '', scope: 'sites', site_ids_json: JSON.stringify([siteKey]), note: 'sentinel', updated_by: uid, updated_by_name: 'admin', created_at: now, updated_at: now });
await ins('site_rule_apply', { rule_id: ruleId, site_id: siteKey, provider: 'aliyun_esa', status: 'ok', remote_rule_id: 'r-1', applied_by: uid, applied_at: now, duration_ms: 42 });
const apprRuleId = await ins('approval_rule', { name: 'approval-1', note: 'sentinel', kinds_json: '[]', min_score: 1, priority: 1, need: 1, roles_json: '["admin"]', enabled: 1, updated_at: now });
const apprReqId = await ins('approval_request', { no: 'AP-SENTINEL-1', title: '审批单', reason: 'sentinel', requester_uid: uid, requester_name: 'admin', kind: 'dns', action: 'delete', target: 'x', state: 'pending', rule_id: apprRuleId, created_at: now, updated_at: now });
await ins('approval_decision', { request_id: apprReqId, at: now, who: 'admin', act: 'approve', note: 'ok', cost_min: 1 });
await ins('retry_policy', { name: 'retry-1', note: 'sentinel', enabled: 1, classes_json: '[]', kinds_json: '[]', max_attempts: 3, mode: 'fixed', base_sec: 30, factor: 1, cap_sec: 300, jitter: 0, on_exhaust: 'notify', fallback: '', window_min: 0, updated_by: uid, updated_at: now });
await ins('notify_route', { event: 'backup.completed', channel: 'email', enabled: 1, updated_at: now });
await ins('notify_silence', { id: 1, enabled: 1, from_time: '23:00', to_time: '08:00', only_error: 1, updated_at: now });
await ins('oncall_shift', { shift_date: '2026-12-28', role: 'primary', uid, username: 'admin', swapped: 0, cover_for: '', note: 'sentinel', updated_by: uid, updated_at: now });
await ins('oncall_escalation', { level: 9, after_min: 5, who: 'admin', how: 'email', note: 'sentinel', updated_at: now });
const credKey = `dns:${dnsId}`;
await ins('cred_meta', { cred_key: credKey, cycle_days: 90, owner: 'ops', scope: 'full', rotated_at: '2026-11-01', exempt: '', disabled: 0, note: 'sentinel', updatetime: now });
await ins('cred_plan', { cred_key: credKey, plan_date: '2026-12-30', run_window: 'low', switch_mode: 'pair', review: 0, by_uid: uid, updatetime: now });
await ins('cred_rollback', { cred_key: credKey, config_enc: encryptText('{"old":1}'), old_tail: 'aaaa', new_tail: 'bbbb', expire_at: now, by_uid: uid, addtime: now });
await ins('cred_rotation', { cred_key: credKey, old_tail: 'aaaa', new_tail: 'bbbb', ok: 1, note: 'sentinel', by_uid: uid, by_name: 'admin', addtime: now });
await ins('cred_probe', { cred_key: credKey, ok: 1, error_type: '', error_code: '', error_text: '', cost_ms: 12, fails: 0, checked_at: now });
await ins('cred_probe_log', { cred_key: credKey, ok: 1, error_type: '', cost_ms: 12, checked_at: now });
await ins('cred_revoke', { cred_key: credKey, key_name: 'key-1', method: 'audit', state: 'open', latency_sec: 1, impact: 1, ok: 1, confirmed: 0, note: 'sentinel', by_uid: uid, by_name: 'admin', addtime: now });
await ins('deploy_account_meta', { acc_id: certId, status: 1, expire_at: '2027-06-01', verified_at: now, verify_ok: 1, rotate_at: now, steps_json: '[]', owner: 'ops', updatetime: now });
await ins('deploy_account_history', { acc_id: certId, note: 'sentinel', tail: 'cccc', by_name: 'admin', addtime: now });
await ins('deploy_account_log', { acc_id: certId, title: 'sentinel', detail: 'd', tone: 'neutral', by_name: 'admin', addtime: now });
const incId = await ins('incident', { code: 'INC-SENTINEL-1', title: '事故', sev: 'sev2', state: 'ongoing', summary: 's', owner_uid: uid, owner_name: 'admin', created_by: uid, created_at: now, updated_at: now });
await ins('incident_action', { incident_id: incId, text: '待办', owner: 'admin', due_date: '2027-01-01', state: 'todo', created_by: uid, created_at: now, updated_at: now });
await ins('incident_event', { incident_id: incId, kind: 'note', text: '时间线', actor: 'admin', at: now });
await ins('log', { uid, action: '登录', domain: '', data: 'IP:1.1.1.1', addtime: now });
await ins('rate_limit', { bucket: 'sentinel:bucket', window_start: 1, hits: 2 });

// ================= 3. 导出并检查归档 =================
const expected = [
  'user_pref', 'user_invite', 'recovery_code', 'sso_provider', 'user_identity',
  'directory_source', 'directory_run', 'site_security', 'site_rule', 'site_rule_apply',
  'approval_rule', 'approval_request', 'approval_decision', 'retry_policy',
  'notify_route', 'notify_silence', 'oncall_shift', 'oncall_escalation',
  'cred_meta', 'cred_plan', 'cred_rollback', 'cred_rotation', 'cred_probe', 'cred_probe_log', 'cred_revoke',
  'deploy_account_meta', 'deploy_account_history', 'deploy_account_log',
  'incident', 'incident_action', 'incident_event', 'log',
];
const exported = await exportBackup({ scope: 'site', includeLogs: true, kind: 'manual' });
assert(Object.keys(exported.stats.tables).length === TABLES.length, `整站归档覆盖全部备份表（${Object.keys(exported.stats.tables).length}/${TABLES.length}）`);
for (const t of expected) assert(exported.stats.tables[t]?.rows >= 1, `归档包含 ${t}`);
assert(exported.stats.tables.log.rows === 1, '归档包含操作日志');
assert(exported.stats.tables.site_security.rows === 1 && exported.stats.tables.notify_silence.rows === 1, '站点安全设置与静默时段按行写入');

// ================= 4. 跨站点密钥匹配 =================
const sourceKey = await getBackupKey();
assert(!!sourceKey, '源站点备份密钥可用');
const file = path.join(backupsDir(), exported.file);
assert(parseBackupKey(sourceKey!.toString('base64url'))?.equals(sourceKey!) === true, 'parseBackupKey 解析 Base64URL');
assert(parseBackupKey(sourceKey!.toString('base64'))?.equals(sourceKey!) === true, 'parseBackupKey 解析标准 Base64');
assert(parseBackupKey(`  ${sourceKey!.toString('base64url')}  `)?.equals(sourceKey!) === true, 'parseBackupKey 忽略首尾空白');
assert(parseBackupKey(sourceKey!.toString('hex')) === null, 'parseBackupKey 拒绝非 32 字节格式');
const otherKey = randomBytes(32);
assert(
  parseBackupKeys(`${otherKey.toString('base64url')}\n${sourceKey!.toString('base64url')}`).length === 2,
  'parseBackupKeys 支持多行粘贴多把密钥',
);
assert(
  parseBackupKeys(`# DNSMGR 备份密钥\n当前密钥：${sourceKey!.toString('base64url')}\n历史密钥：${otherKey.toString('base64url')}`).length === 2,
  'parseBackupKeys 可直接粘贴密钥文件文本',
);
// 目标站点用自己的备份密钥时，默认无法解密其他站点的归档
await configSet('backup_key', otherKey.toString('base64url'));
let mismatch = '';
try {
  await keyForArchive(file);
} catch (e: any) {
  mismatch = String(e?.message || '');
}
assert(/备份密钥不匹配/.test(mismatch) && /查看密钥/.test(mismatch), `默认匹配失败时提示跨站点填写源密钥（${mismatch}）`);
let wrongExplicit = '';
try {
  await keyForArchive(file, undefined, { explicitKeys: [otherKey] });
} catch (e: any) {
  wrongExplicit = String(e?.message || '');
}
assert(/备份密钥不匹配/.test(wrongExplicit), '显式填写错误密钥时明确报不匹配');
const matched = await keyForArchive(file, undefined, { explicitKeys: [otherKey, sourceKey!] });
assert(matched.equals(sourceKey!), '显式提供源站点密钥后成功匹配归档');

// ================= 5. 替换恢复并校验 =================
const key = sourceKey!;
const report = await importArchive(file, { key, mode: 'replace', trusted: true, actor: { uid, username: 'admin' }, invalidateSessions: true });
assert(report.warnings.length === 0, `恢复无警告（${report.warnings.join('；') || '无'}）`);

async function count(name: string): Promise<number> {
  return Number(((await db.query(`SELECT COUNT(*) AS c FROM ${T(name)}`)) as any[])[0]?.c || 0);
}
for (const t of expected) assert((await count(t)) >= 1, `恢复后 ${t} 有数据`);
assert((await count('log')) === 1, '操作日志恢复');
assert((await count('rate_limit')) === 0, '运行态 rate_limit 被清空');
assert((await configGet('site_name', '', true)) === '哨兵站点标题', '自定义系统配置恢复');
assert((await getBackupKey())?.equals(otherKey) === true, '目标站点自己的备份密钥不被归档覆盖');

const newDns = Number(((await db.query(`SELECT id FROM ${T('account')} WHERE name = 'dns-sentinel'`)) as any[])[0]?.id || 0);
const newCdn = Number(((await db.query(`SELECT id FROM ${T('cdn_account')} WHERE name = 'cdn-sentinel'`)) as any[])[0]?.id || 0);
const newCert = Number(((await db.query(`SELECT id FROM ${T('cert_account')} WHERE name = 'cert-sentinel'`)) as any[])[0]?.id || 0);
assert(newCdn > 0 && newDns > 0 && newCert > 0, '账户恢复后存在');
const newSiteKey = `${newCdn}:zone-1`;

const sec = ((await db.query(`SELECT * FROM ${T('site_security')}`)) as any[])[0];
assert(sec.site_key === newSiteKey, '站点安全设置键按新 CDN 账户 ID 重映射');
const rule = ((await db.query(`SELECT * FROM ${T('site_rule')}`)) as any[])[0];
assert(rule.site_ids_json === JSON.stringify([newSiteKey]), '站点策略 site_ids_json 重映射');
const apply = ((await db.query(`SELECT * FROM ${T('site_rule_apply')}`)) as any[])[0];
assert(apply.site_id === newSiteKey && Number(apply.rule_id) === Number(rule.id), '策略下发记录规则与站点 ID 重映射');

const newApprRule = Number(((await db.query(`SELECT id FROM ${T('approval_rule')} WHERE name = 'approval-1'`)) as any[])[0]?.id || 0);
const apprReq = ((await db.query(`SELECT * FROM ${T('approval_request')} WHERE no = 'AP-SENTINEL-1'`)) as any[])[0];
assert(Number(apprReq.rule_id) === newApprRule, '审批单 rule_id 重映射');
const decision = ((await db.query(`SELECT * FROM ${T('approval_decision')}`)) as any[])[0];
assert(Number(decision.request_id) === Number(apprReq.id), '审批记录 request_id 重映射');

const cm = ((await db.query(`SELECT * FROM ${T('cred_meta')}`)) as any[])[0];
assert(cm.cred_key === `dns:${newDns}`, '凭据治理键重映射到新 DNS 账户 ID');
const cr = ((await db.query(`SELECT * FROM ${T('cred_rollback')}`)) as any[])[0];
assert(cr.cred_key === `dns:${newDns}` && decryptText(cr.config_enc) === '{"old":1}', '凭据回滚副本键重映射且密文可解密');
const dm = ((await db.query(`SELECT * FROM ${T('deploy_account_meta')}`)) as any[])[0];
const dh = ((await db.query(`SELECT * FROM ${T('deploy_account_history')}`)) as any[])[0];
assert(Number(dm.acc_id) === newCert && Number(dh.acc_id) === newCert, '部署账户设置与变更记录 acc_id 重映射');

const sso = ((await db.query(`SELECT * FROM ${T('sso_provider')}`)) as any[])[0];
assert(decryptText(sso.client_secret_enc) === 'sso-secret-1', 'SSO 密钥重新加密后可解密');
const ident = ((await db.query(`SELECT * FROM ${T('user_identity')}`)) as any[])[0];
assert(Number(ident.provider_id) === Number(sso.id), 'SSO 绑定 provider_id 重映射');
const dir = ((await db.query(`SELECT * FROM ${T('directory_source')}`)) as any[])[0];
assert(decryptText(dir.token_enc) === 'dir-token-1', '目录同步令牌重新加密后可解密');

const inc = ((await db.query(`SELECT * FROM ${T('incident')} WHERE code = 'INC-SENTINEL-1'`)) as any[])[0];
const ia = ((await db.query(`SELECT * FROM ${T('incident_action')}`)) as any[])[0];
const ie = ((await db.query(`SELECT * FROM ${T('incident_event')}`)) as any[])[0];
assert(Number(ia.incident_id) === Number(inc.id) && Number(ie.incident_id) === Number(inc.id), '事故待办与时间线 incident_id 重映射');
const pref = ((await db.query(`SELECT * FROM ${T('user_pref')}`)) as any[])[0];
assert(pref.prefs === '{"theme":"light","density":"compact"}', '用户偏好恢复');

console.log('\n整站备份完整性自检全部通过');
