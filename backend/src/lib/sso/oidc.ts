// OIDC 授权码 + PKCE 的最小实现：发现文档、令牌交换、id_token 验签（RS256/384/512）。
// 网络请求统一先过 SSRF 校验，再走系统代理 fetch；任何失败都返回真实原因而不是笼统的「连接失败」。

import { createHash, createPublicKey, randomBytes, verify as cryptoVerify } from 'node:crypto';
import { assertUrlAllowed, safeFetch } from '../netGuard.js';
import { decryptConfig } from '../secret.js';
import { query, queryOne, table } from '../../db.js';
import { parseJson, sqlTime } from '../sqlTime.js';

export interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
  id_token_signing_alg_values_supported?: string[];
}

export function normalizeIssuer(raw: string): string {
  return String(raw || '').trim().replace(/\/+$/, '');
}

export function discoveryUrl(issuer: string): string {
  const iss = normalizeIssuer(issuer);
  if (!iss) throw new Error('Issuer 不能为空');
  if (iss.endsWith('/.well-known/openid-configuration')) return iss;
  return `${iss}/.well-known/openid-configuration`;
}

async function fetchJson(url: string, init: any = {}): Promise<{ status: number; json: any }> {
  await assertUrlAllowed(url);
  const res = await safeFetch(url, { ...init, signal: AbortSignal.timeout(8000) }, 5, { requirePinnedDns: true });
  let json: any = null;
  const text = await res.text();
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

export async function discoverOidc(issuer: string): Promise<OidcDiscovery> {
  const url = discoveryUrl(issuer);
  const { status, json } = await fetchJson(url, { headers: { Accept: 'application/json' } });
  if (status !== 200 || !json || typeof json !== 'object') {
    throw new Error(`发现地址返回 HTTP ${status}${json?.error ? `：${json.error}` : ''}`);
  }
  for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
    if (!String(json[k] || '').trim()) throw new Error(`发现文档缺少 ${k}`);
  }
  return {
    issuer: normalizeIssuer(String(json.issuer || issuer)),
    authorization_endpoint: String(json.authorization_endpoint),
    token_endpoint: String(json.token_endpoint),
    jwks_uri: String(json.jwks_uri),
    userinfo_endpoint: json.userinfo_endpoint ? String(json.userinfo_endpoint) : undefined,
    id_token_signing_alg_values_supported: Array.isArray(json.id_token_signing_alg_values_supported)
      ? json.id_token_signing_alg_values_supported.map(String)
      : undefined,
  };
}

export function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export async function exchangeCode(input: {
  tokenEndpoint: string;
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  verifier: string;
}): Promise<any> {
  try {
    await assertUrlAllowed(input.tokenEndpoint);
  } catch (e: any) {
    throw new Error(`令牌端点地址不合法：${e?.message || e}`);
  }
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    code_verifier: input.verifier,
  });
  const res = await safeFetch(input.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    signal: AbortSignal.timeout(8000),
  }, 5, { requirePinnedDns: true });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (res.status !== 200 || !json?.id_token) {
    const reason = json?.error_description || json?.error || `HTTP ${res.status}`;
    throw new Error(`令牌交换失败：${reason}`);
  }
  return json;
}

function b64urlJson(part: string): any {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

const ALG_MAP: Record<string, string> = { RS256: 'sha256', RS384: 'sha384', RS512: 'sha512' };

export async function verifyIdToken(
  idToken: string,
  expected: { issuer: string; clientId: string; nonce: string; jwksUri: string },
): Promise<any> {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('id_token 格式不合法');
  let header: any;
  let payload: any;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    throw new Error('id_token 无法解析');
  }
  const alg = String(header?.alg || '');
  const hashAlg = ALG_MAP[alg];
  if (!hashAlg) throw new Error(`不支持的 id_token 签名算法：${alg || '空'}（首期仅支持 RS256/RS384/RS512）`);
  const { status, json } = await fetchJson(expected.jwksUri, { headers: { Accept: 'application/json' } });
  if (status !== 200 || !Array.isArray(json?.keys)) throw new Error(`获取 JWKS 失败：HTTP ${status}`);
  const keys: any[] = json.keys;
  const jwk = (header.kid && keys.find((k) => String(k.kid || '') === String(header.kid))) || keys.find((k) => k.kty === 'RSA') || keys[0];
  if (!jwk) throw new Error('JWKS 中没有可用的公钥');
  let ok = false;
  try {
    const pub = createPublicKey({ key: jwk, format: 'jwk' } as any);
    ok = cryptoVerify(hashAlg, Buffer.from(`${parts[0]}.${parts[1]}`), pub, Buffer.from(parts[2], 'base64url'));
  } catch (e: any) {
    throw new Error(`id_token 验签失败：${e?.message || '公钥不可用'}`);
  }
  if (!ok) throw new Error('id_token 签名校验未通过');
  if (normalizeIssuer(String(payload?.iss || '')) !== normalizeIssuer(expected.issuer)) throw new Error('id_token 的 iss 与配置不一致');
  const aud = Array.isArray(payload?.aud) ? payload.aud.map(String) : [String(payload?.aud || '')];
  if (!aud.includes(expected.clientId)) throw new Error('id_token 的 aud 不包含当前 Client ID');
  if (!payload?.exp || Number(payload.exp) * 1000 <= Date.now() - 30_000) throw new Error('id_token 已过期');
  if (expected.nonce && String(payload?.nonce || '') !== expected.nonce) throw new Error('id_token 的 nonce 不匹配');
  if (!payload?.sub) throw new Error('id_token 缺少 sub');
  return payload;
}

export function defaultMapping() {
  return { account: 'preferred_username', name: 'name', email: 'email', dept: 'department' };
}

export function defaultPolicy() {
  return { passwordFallback: true, autoCreate: true, defaultRole: 'viewer', syncInterval: 'manual', forceSso: false };
}

export async function readProviderRow(): Promise<any | null> {
  const rows: any[] = await query(`SELECT * FROM ${table('sso_provider')} ORDER BY id ASC LIMIT 1`);
  return rows[0] || null;
}

export function providerConfigView(row: any, callbackUrl: string) {
  const mapping = parseJson<any>(row?.mapping_json, defaultMapping());
  const policy = parseJson<any>(row?.policy_json, defaultPolicy());
  const rules = parseJson<any[]>(row?.rules_json, []);
  return {
    enabled: Number(row?.enabled || 0) === 1,
    protocol: 'oidc' as const,
    values: {
      issuer: String(row?.issuer || ''),
      clientId: String(row?.client_id || ''),
      clientSecret: '',
      scopes: String(row?.scopes || 'openid profile email'),
      redirectUri: callbackUrl,
      acsUrl: '',
    },
    mapping: { ...defaultMapping(), ...mapping },
    rules: rules.map((r, i) => ({ id: i + 1, group: String(r.group || ''), role: r.role === 'owner' || r.role === 'ops' ? r.role : 'viewer' })),
    policy: {
      passwordFallback: policy.passwordFallback !== false,
      autoCreate: policy.autoCreate !== false,
      defaultRole: ['owner', 'ops', 'viewer'].includes(policy.defaultRole) ? policy.defaultRole : 'viewer',
      syncInterval: 'manual' as const,
      forceSso: !!policy.forceSso,
    },
  };
}

export async function ensureProviderRow(): Promise<any> {
  let row = await readProviderRow();
  if (row) return row;
  const now = sqlTime(new Date());
  await query(
    `INSERT INTO ${table('sso_provider')} (protocol, enabled, issuer, client_id, client_secret_enc, scopes, mapping_json, rules_json, policy_json, created_at, updated_at)
     VALUES ('oidc', 0, '', '', NULL, 'openid profile email', ?, '[]', ?, ?, ?)`,
    [JSON.stringify(defaultMapping()), JSON.stringify(defaultPolicy()), now, now],
  );
  row = await readProviderRow();
  return row;
}

export function callbackUrlOf(req: any): string {
  const base = String(process.env.DNSMGR_PUBLIC_URL || '').trim().replace(/\/+$/, '') || `${req.protocol || 'http'}://${req.headers?.host || '127.0.0.1'}`;
  return `${base}/api/auth/sso/callback`;
}

export function frontendBase(): string {
  return String(process.env.DNSMGR_FRONTEND_URL || '').trim().replace(/\/+$/, '');
}

export { decryptConfig };
