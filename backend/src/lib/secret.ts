import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { decryptWithDek, encryptWithDek, isUserEncrypted, U1_PREFIX } from './vault/keys.js';

// 账号凭据（AK/SK、密码、Token 等）加密存储：AES-256-GCM。
// 密钥由 sys_key 派生；v1 为历史格式（单次 SHA-256），v2 使用 HKDF 做域分离，
// 并支持通过 DNSMGR_CONFIG_KEY 指定与 sys_key 完全独立的根密钥（数据库被拖库时无法解密）。
// 历史明文数据仍可直接解析，读取后下次保存即自动加密，无需迁移脚本。
const ENC_PREFIX = 'enc:v1:';
const ENC_PREFIX_V2 = 'enc:v2:';
export const SECRET_MASK = '**********';

/** 账户配置存在且为密文，但无法解密（系统密钥变更或密文损坏） */
export class ConfigDecryptError extends Error {}

let secretKey = '';
let derivedKeyV1: Buffer | null = null;
let derivedKeyV2: Buffer | null = null;
let derivedRoot = '';
const DECRYPT_CACHE_MAX = 2000;
const decryptCache = new Map<string, string | null>();
let decryptCacheRoot = '';

function clearDecryptCache(): void {
  decryptCache.clear();
  decryptCacheRoot = '';
}

/** 配置加密根密钥：优先使用环境变量托管的独立密钥，避免 sys_key 同时承担 JWT 与密文职责 */
function configRoot(): string {
  return String(process.env.DNSMGR_CONFIG_KEY || '').trim() || secretKey;
}

export function setSecretKey(key: string): void {
  secretKey = key || '';
  // 预计算派生密钥，避免每次加解密重复做 SHA-256
  derivedKeyV1 = secretKey ? createHash('sha256').update('dnsmgr-config:' + secretKey).digest() : null;
  derivedKeyV2 = null;
  derivedRoot = '';
  clearDecryptCache();
}

function deriveKeyV1(): Buffer | null {
  if (!derivedKeyV1 && secretKey) derivedKeyV1 = createHash('sha256').update('dnsmgr-config:' + secretKey).digest();
  return derivedKeyV1;
}

/** v2 派生：HKDF-SHA256(root, salt='dnsmgr-key-separation', info='config-enc-v2') */
function deriveKeyV2(): Buffer | null {
  const root = configRoot();
  if (!root) return null;
  if (!derivedKeyV2 || derivedRoot !== root) {
    derivedKeyV2 = Buffer.from(
      hkdfSync('sha256', Buffer.from(root, 'utf8'), Buffer.from('dnsmgr-key-separation'), Buffer.from('config-enc-v2'), 32),
    );
    derivedRoot = root;
  }
  return derivedKeyV2;
}

/** 配置加密密钥是否已就绪（sys_key 或 DNSMGR_CONFIG_KEY 已加载） */
export function hasSecretKey(): boolean {
  return !!configRoot();
}

export function encryptText(plain: string): string {
  // 密钥未初始化时拒绝保存，避免敏感配置被静默以明文写入数据库
  if (!configRoot()) {
    throw new Error('系统密钥未初始化，出于安全考虑拒绝保存敏感配置，请重启服务后重试');
  }
  const key = deriveKeyV2();
  if (!key) throw new Error('系统密钥未初始化，出于安全考虑拒绝保存敏感配置，请重启服务后重试');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(Buffer.from(plain, 'utf8')), cipher.final()]);
  return ENC_PREFIX_V2 + [iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function decryptText(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return null;
  // 个人凭证保险库密文：绝不能拿 sys_key 去试，否则会被误判为「配置损坏」
  if (raw.startsWith(U1_PREFIX)) return null;
  const isV2 = raw.startsWith(ENC_PREFIX_V2);
  if (!isV2 && !raw.startsWith(ENC_PREFIX)) {
    // 任何 enc: 前缀都必须按密文处理：未知版本（密钥轮换事故、版本回滚、伪造数据）
    // 一律返回 null 表示「解密失败」。旧实现把 'enc:v3:...' 当明文原样返回，
    // 结果是被当成一份「看起来正常但内容诡异」的配置，事故现场被掩盖成配置为空。
    if (raw.toLowerCase().startsWith('enc:')) return null;
    return raw;
  }
  const key = isV2 ? deriveKeyV2() : deriveKeyV1();
  if (!key) return null;
  // 同一份密文会被配置读取、账户校验、列表/任务等多个路径反复解密。
  // 只缓存密文对应的明文，密钥轮换或根密钥变化时整体清空，避免命中旧密钥结果。
  const root = configRoot();
  if (root !== decryptCacheRoot) {
    decryptCache.clear();
    decryptCacheRoot = root;
  }
  if (decryptCache.has(raw)) return decryptCache.get(raw) ?? null;
  try {
    const body = raw.slice(isV2 ? ENC_PREFIX_V2.length : ENC_PREFIX.length);
    const [ivB64, tagB64, dataB64] = body.split(':');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
    if (decryptCache.size >= DECRYPT_CACHE_MAX) {
      const oldest = decryptCache.keys().next().value;
      if (oldest !== undefined) decryptCache.delete(oldest);
    }
    decryptCache.set(raw, plain);
    return plain;
  } catch {
    if (decryptCache.size >= DECRYPT_CACHE_MAX) {
      const oldest = decryptCache.keys().next().value;
      if (oldest !== undefined) decryptCache.delete(oldest);
    }
    decryptCache.set(raw, null);
    return null;
  }
}

export function encryptConfig(config: any): string {
  if (typeof config === 'string' && (config.startsWith(ENC_PREFIX) || config.startsWith(ENC_PREFIX_V2))) {
    throw new Error('检测到重复加密：请检查调用方是否传入了已加密的配置');
  }
  return encryptText(JSON.stringify(config ?? {}));
}

/** 是否为加密存储的配置串（用于区分「空配置」与「解密失败」） */
export function isEncryptedConfig(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  // 个人保险库密文（enc:u1:）由 DEK 路径处理，不参与 sys_key 解密，避免被误判为损坏
  if (raw.startsWith(U1_PREFIX)) return false;
  // 与 decryptText 保持一致：未知的 enc: 版本也算「密文且无法解密」，供上层展示 config_error
  return raw.toLowerCase().startsWith('enc:');
}

// 聚合场景读取配置：不抛错，用 configError 标记「密文无法解密」，便于单账户隔离
export function readConfigSafe(raw: any): { config: Record<string, any>; configError: boolean } {
  if (raw && typeof raw === 'object') return { config: raw as Record<string, any>, configError: false };
  const cfg = decryptConfig(raw);
  if (cfg) return { config: cfg, configError: false };
  return { config: {}, configError: isEncryptedConfig(raw) };
}

// 解析存储的配置：兼容历史明文与新版密文
export function decryptConfig(raw: string | null | undefined): Record<string, any> | null {
  const text = decryptText(raw);
  if (text === null) return null;
  try {
    const v = JSON.parse(text);
    return typeof v === 'object' && v ? v : null;
  } catch {
    return null;
  }
}

const SECRET_KEY_RE = /(secret|password|passwd|pwd|token|apikey|api_key|private_?key|accesskey|credential|passphrase|hmac|skey|spkey|kubeconfig|kube_config)/i;

export function isSecretKey(key: string): boolean {
  const k = String(key || '');
  if (SECRET_KEY_RE.test(k)) return true;
  // 收尾为 key / pass 的字段名（如 access_key、pfx_pass）同样是敏感字段
  if (/(^|_)(key|pass)$/i.test(k)) return true;
  // backup_key_prev 是历史备份密钥数组：必须与 backup_key 一样按凭据处理，
  // 否则它会明文入库并随整站归档外泄，轮换备份密钥的安全目标随之失效
  if (k === 'backup_key_prev') return true;
  // 优选 IP 代理地址可能包含 http://user:pass@host，按凭据加密并在回显时掩码
  if (k === 'optimize_ip_proxy') return true;
  return ['SecretId', 'AccessKeyId', 'access_key_id', 'api_password', 'skey', 'passphrase', 'kubeconfig', 'kube_config', 'pfx_pass', 'qqbot_bind_code', 'custom_webhook_headers'].includes(k);
}

// 返回给前端的配置：敏感字段以掩码替换，避免明文回显（递归处理嵌套对象/数组）
// 限制递归深度，避免恶意/损坏配置造成栈溢出。
const MAX_CONFIG_DEPTH = 12;
export function maskConfig(config: any, depth = 0): any {
  if (config === null || config === undefined) return config;
  if (depth > MAX_CONFIG_DEPTH) return '[深层对象已省略]';
  if (Array.isArray(config)) return config.map((v) => maskConfig(v, depth + 1));
  if (typeof config === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(config)) {
      if (isSecretKey(k) && v) out[k] = SECRET_MASK;
      else if (v && typeof v === 'object') out[k] = maskConfig(v, depth + 1);
      else out[k] = v;
    }
    return out;
  }
  return config;
}

// 更新配置时，以原配置为底：敏感字段缺失/掩码/空值一律沿用原值，避免前端未改密钥却把它覆盖为空
export function mergeMaskedConfig(input: any, existing: any, depth = 0): any {
  if (input === null || input === undefined) return input;
  if (depth > MAX_CONFIG_DEPTH) throw new Error('配置嵌套层级过深');
  if (Array.isArray(input)) {
    const ex = Array.isArray(existing) ? existing : [];
    return input.map((v, i) => {
      if (!v || typeof v !== 'object') return mergeMaskedConfig(v, ex[i], depth + 1);
      const key = (v as any).id ?? (v as any).name ?? (v as any).key;
      const match =
        key === undefined
          ? ex[i]
          : ex.find((e: any) => e && typeof e === 'object' && ((e.id ?? e.name ?? e.key) === key));
      return mergeMaskedConfig(v, match ?? {}, depth + 1);
    });
  }
  if (typeof input !== 'object') return input;

  const ex = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  const next: Record<string, any> = { ...input };

  // 未传入的字段沿用原值（编辑账号时只提交变更字段），显式传 null/空串仍可清空
  for (const k of Object.keys(ex)) {
    if (!(k in next)) next[k] = ex[k];
  }

  // 敏感字段：请求里缺失、掩码或空值时一律沿用原值（遍历原配置，避免缺键即丢值）
  for (const k of Object.keys(ex)) {
    if (!isSecretKey(k)) continue;
    const v = next[k];
    if (v === undefined || v === SECRET_MASK || v === '' || v === null) {
      next[k] = ex[k];
    }
  }
  // 非敏感字段递归合并
  for (const k of Object.keys(next)) {
    const v = next[k];
    if (v && typeof v === 'object' && !isSecretKey(k)) {
      next[k] = mergeMaskedConfig(v, ex[k], depth + 1);
    }
  }
  // 新条目（无匹配原值）里的掩码占位符不能落库，要求用户重新填写
  for (const k of Object.keys(next)) {
    if (next[k] === SECRET_MASK) next[k] = '';
  }
  return next;
}


/** 保险库已锁定：需要先输入口令解锁才能读写私有凭证 */
export class VaultLockedError extends Error {
  code = 423;
  constructor() {
    super('保险库已锁定，请先解锁');
  }
}

export type ConfigState = 'ok' | 'locked' | 'error';

/** 读取账户配置并区分「可解密 / 保险库锁定 / 密文损坏」三种状态 */
export function readConfigState(raw: any): { config: Record<string, any>; state: ConfigState } {
  if (raw && typeof raw === 'object') return { config: raw, state: 'ok' };
  if (isUserEncrypted(raw)) return { config: {}, state: 'locked' };
  const cfg = decryptConfig(raw);
  if (cfg) return { config: cfg, state: 'ok' };
  return { config: {}, state: isEncryptedConfig(raw) ? 'error' : 'ok' };
}

/** 读取账户配置：私有密文用会话 DEK 解，未解锁时返回 locked */
export function readAccountConfig(raw: any, dek: Buffer | null): { config: Record<string, any>; state: ConfigState } {
  if (!isUserEncrypted(raw)) return readConfigState(raw);
  if (!dek) return { config: {}, state: 'locked' };
  const text = decryptWithDek(dek, String(raw));
  if (text === null) return { config: {}, state: 'error' };
  try {
    const v = JSON.parse(text);
    return { config: v && typeof v === 'object' ? v : {}, state: 'ok' };
  } catch {
    return { config: {}, state: 'error' };
  }
}

/** 私有账户写入保险库密文；共享账户继续用 sys_key 加密 */
export function encryptAccountConfig(rawConfig: any, isPrivate: boolean, dek: Buffer | null): string {
  if (isPrivate) {
    if (!dek) throw new VaultLockedError();
    return encryptWithDek(dek, JSON.stringify(rawConfig ?? {}));
  }
  return encryptConfig(rawConfig);
}
