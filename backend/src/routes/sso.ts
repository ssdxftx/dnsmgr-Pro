// 单点登录接口：首期只做 OIDC 授权码 + PKCE（SAML / LDAP 二期）。
// 配置页（overview / save / test）仅管理员；登录入口 /api/auth/sso/* 公开，
// 回调校验 state/nonce/PKCE 与 id_token 签名，换一次性 ticket 由前端交换机令牌。

import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { encryptText, decryptText } from '../lib/secret.js';
import { fmtDateTime } from '../lib/util.js';
import { parseJson, parseSqlTime, sqlTime } from '../lib/sqlTime.js';
import { openSession } from '../lib/auth/sessions.js';
import {
  callbackUrlOf,
  defaultMapping,
  defaultPolicy,
  discoverOidc,
  ensureProviderRow,
  exchangeCode,
  frontendBase,
  makePkce,
  normalizeIssuer,
  providerConfigView,
  readProviderRow,
  verifyIdToken,
} from '../lib/sso/oidc.js';

const ROLES = ['owner', 'ops', 'viewer'];
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

function roleLevel(role: string): number {
  return role === 'viewer' ? 1 : 2;
}

function publicUser(user: any) {
  return {
    id: user.id,
    username: user.username,
    level: user.level,
    totp_open: user.totp_open,
    stat_cache: Number(user.stat_cache || 0),
    is_super: Number(user.is_super || 0),
    lang: user.lang || '',
  };
}

function failRedirect(reply: any, msg: string) {
  const fe = frontendBase();
  const loc = `${fe}/login?sso_error=${encodeURIComponent(msg)}`;
  return reply.code(302).header('Location', loc).send('');
}

async function logSsoFailure(message: string): Promise<void> {
  const row: any = await queryOne(`SELECT id FROM ${table('sso_provider')} ORDER BY id ASC LIMIT 1`).catch(() => null);
  if (!row) return;
  await query(`UPDATE ${table('sso_provider')} SET last_error = ? WHERE id = ?`, [String(message).slice(0, 500), Number(row.id)]).catch(() => undefined);
}

/** 发一个正式会话令牌（与密码登录同构：jti + token_version + openSession） */
async function issueSession(app: FastifyInstance, req: any, user: any): Promise<{ token: string; user: any }> {
  const jti = randomUUID();
  const payload = {
    uid: user.id,
    username: user.username,
    level: user.level,
    totp_open: user.totp_open,
    token_version: Number(user.token_version || 0),
    type: 'session',
    jti,
  };
  const token = (app as any).jwt.sign(payload);
  let exp: Date | undefined;
  try {
    const dec: any = (app as any).jwt.decode(token);
    if (dec?.exp) exp = new Date(Number(dec.exp) * 1000);
  } catch {
    exp = undefined;
  }
  await openSession({ sid: jti, uid: Number(user.id), ip: String(req.ip || ''), ua: String(req.headers?.['user-agent'] || ''), expireAt: exp });
  await query(`UPDATE ${table('user')} SET lasttime = ? WHERE id = ?`, [fmtDateTime(), user.id]);
  await query(`INSERT INTO ${table('log')} (uid, action, data, addtime) VALUES (?, ?, ?, ?)`, [user.id, 'SSO 登录', 'IP:' + (req.ip || ''), fmtDateTime()]);
  return { token, user: publicUser(user) };
}

export default async function ssoRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const isAdmin = (user: any) => checkLevel(user, 2);

  app.get('/api/sso/overview', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以查看单点登录配置' };
    const row = await ensureProviderRow();
    const callbackUrl = callbackUrlOf(req);
    const config = providerConfigView(row, callbackUrl);
    const idCount = await queryOne<any>(`SELECT COUNT(*) AS c FROM ${table('user_identity')} WHERE provider_id = ?`, [Number(row.id || 0)]);
    const logCount = await queryOne<any>(
      `SELECT COUNT(*) AS c FROM ${table('audit_log')} WHERE action = 'auth.sso.login' AND addtime >= ?`,
      [sqlTime(new Date(Date.now() - 24 * 3600_000))],
    );
    let providerLabel = '';
    try {
      if (row.issuer) providerLabel = new URL(String(row.issuer)).host;
    } catch {
      providerLabel = String(row.issuer || '');
    }
    return {
      code: 0,
      data: {
        config,
        status: {
          connected: Number(row.enabled || 0) === 1,
          enabledAt: row.enabled_at ? String(row.enabled_at) : '',
          lastTestAt: row.last_test_at ? String(row.last_test_at) : '',
          lastSyncAt: '',
          logins24h: Number(logCount?.c || 0),
          failed24h: 0,
          lastError: String(row.last_error || ''),
          members: Number(idCount?.c || 0),
          provider: providerLabel || '未配置',
        },
        callbackUrl,
        canManage: true,
      },
    };
  });

  app.post('/api/sso/save', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以修改单点登录配置' };
    const cfg = req.body?.config;
    if (!cfg || typeof cfg !== 'object') return { code: -1, msg: '缺少配置内容' };
    const row = await ensureProviderRow();
    const protocol = String(cfg.protocol || 'oidc');
    if (protocol !== 'oidc') return { code: -1, msg: '首期只支持 OIDC 授权码 + PKCE，SAML / LDAP 二期支持' };
    const enabled = !!cfg.enabled;
    const values = cfg.values || {};
    const issuer = normalizeIssuer(String(values.issuer || ''));
    const clientId = String(values.clientId || '').trim();
    const scopes = String(values.scopes || 'openid profile email').trim();
    const inputSecret = String(values.clientSecret || '').trim();
    const hadSecret = !!String(row.client_secret_enc || '').trim();
    if (enabled) {
      if (!/^https?:\/\//i.test(issuer)) return { code: -1, msg: 'Issuer 必须以 http(s):// 开头' };
      if (!clientId) return { code: -1, msg: 'Client ID 不能为空' };
      if (!inputSecret && !hadSecret) return { code: -1, msg: '启用前需要填写 Client Secret' };
    } else if (issuer && !/^https?:\/\//i.test(issuer)) {
      return { code: -1, msg: 'Issuer 必须以 http(s):// 开头' };
    }
    const mappingIn = cfg.mapping || {};
    const mapping: Record<string, string> = {};
    for (const k of ['account', 'name', 'email', 'dept']) {
      mapping[k] = String(mappingIn[k] ?? defaultMapping()[k as keyof ReturnType<typeof defaultMapping>] ?? '').trim();
    }
    if (!mapping.account) return { code: -1, msg: '属性映射里的「账号」不能为空' };
    const rulesIn = Array.isArray(cfg.rules) ? cfg.rules : [];
    const rules: Array<{ group: string; role: string }> = [];
    for (const r of rulesIn) {
      const group = String(r?.group || '').trim();
      const role = String(r?.role || 'viewer');
      if (!group) continue;
      if (!ROLES.includes(role)) return { code: -1, msg: `角色规则里的角色不合法：${role}` };
      if (rules.some((x) => x.group === group)) return { code: -1, msg: `组「${group}」重复配置了规则` };
      rules.push({ group, role });
    }
    const policyIn = cfg.policy || {};
    const forceSso = !!policyIn.forceSso;
    if (forceSso && !enabled) return { code: -1, msg: '启用「强制 SSO」前必须先启用单点登录' };
    const policy = {
      passwordFallback: policyIn.passwordFallback !== false,
      autoCreate: policyIn.autoCreate !== false,
      defaultRole: ROLES.includes(String(policyIn.defaultRole)) ? String(policyIn.defaultRole) : 'viewer',
      syncInterval: 'manual',
      forceSso,
    };
    const secretEnc = inputSecret && !/^\*+$/.test(inputSecret) ? encryptText(inputSecret) : row.client_secret_enc || null;
    const now = fmtDateTime();
    const enabledAt = enabled ? (Number(row.enabled) === 1 && row.enabled_at ? row.enabled_at : now) : null;
    await query(
      `UPDATE ${table('sso_provider')} SET protocol = 'oidc', enabled = ?, issuer = ?, client_id = ?, client_secret_enc = ?, scopes = ?, mapping_json = ?, rules_json = ?, policy_json = ?, enabled_at = ?, updated_at = ? WHERE id = ?`,
      [
        enabled ? 1 : 0,
        issuer,
        clientId.slice(0, 160),
        secretEnc,
        scopes.slice(0, 255),
        JSON.stringify(mapping),
        JSON.stringify(rules),
        JSON.stringify(policy),
        enabledAt,
        now,
        Number(row.id),
      ],
    );
    audit(req, {
      module: 'sso',
      action: 'sso.save',
      targetType: 'sso_provider',
      targetId: Number(row.id),
      targetName: issuer || 'oidc',
      summary: `${enabled ? '启用' : '保存'}单点登录（OIDC，${issuer || '未配置 Issuer'}，强制 SSO ${forceSso ? '开' : '关'}）`,
      detail: { enabled, issuer, clientId, forceSso, rules: rules.length },
    });
    return { code: 0, msg: enabled ? 'SSO 配置已保存并启用' : 'SSO 配置已保存', data: { enabledAt: enabledAt || '', updatedAt: now } };
  });

  app.post('/api/sso/test', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以测试单点登录' };
    const b = req.body || {};
    const protocol = String(b.protocol || 'oidc');
    if (protocol !== 'oidc') return { code: -1, msg: '首期只支持 OIDC，SAML / LDAP 暂不支持测试' };
    const issuer = normalizeIssuer(String(b.issuer || ''));
    const clientId = String(b.clientId || '').trim();
    if (!/^https?:\/\//i.test(issuer)) return { code: -1, msg: '发现地址必须以 http(s):// 开头' };
    const started = Date.now();
    try {
      const doc = await discoverOidc(issuer);
      const ms = Date.now() - started;
      const row = await readProviderRow();
      if (row) {
        await query(`UPDATE ${table('sso_provider')} SET last_test_at = ?, last_test_ok = 1, last_error = '' WHERE id = ?`, [fmtDateTime(), Number(row.id)]);
      }
      return {
        code: 0,
        msg: `发现文档可用，耗时 ${ms} ms`,
        data: {
          ms,
          issuer: doc.issuer,
          authorize: doc.authorization_endpoint,
          token: doc.token_endpoint,
          jwks: doc.jwks_uri,
          alg: doc.id_token_signing_alg_values_supported?.[0] || 'RS256',
        },
      };
    } catch (e: any) {
      const msg = e?.name === 'TimeoutError' || /aborted|timeout/i.test(String(e?.message || '')) ? '连接超时（8 秒内没有响应）' : e?.message || '无法访问发现地址';
      const row = await readProviderRow();
      if (row) {
        await query(`UPDATE ${table('sso_provider')} SET last_test_at = ?, last_test_ok = 0, last_error = ? WHERE id = ?`, [fmtDateTime(), String(msg).slice(0, 500), Number(row.id)]);
      }
      return { code: -1, msg };
    }
  });

  // 登录页判断是否展示 SSO 入口（公开）
  app.get('/api/auth/sso/status', async () => {
    const row = await readProviderRow();
    const enabled = !!row && Number(row.enabled) === 1 && row.protocol === 'oidc';
    const policy = parseJson<any>(row?.policy_json, defaultPolicy());
    let provider = '';
    try {
      if (row?.issuer) provider = new URL(String(row.issuer)).host;
    } catch {
      provider = '';
    }
    return {
      code: 0,
      data: {
        enabled,
        forceSso: enabled && !!policy.forceSso,
        passwordFallback: enabled ? policy.passwordFallback !== false : true,
        provider,
        localSuperFallback: true,
      },
    };
  });

  app.get('/api/auth/sso/start', async (req: any, reply: any) => {
    const row = await readProviderRow();
    if (!row || Number(row.enabled) !== 1) return reply.code(400).send({ code: -1, msg: '单点登录未启用' });
    if (row.protocol !== 'oidc') return reply.code(400).send({ code: -1, msg: '当前仅支持 OIDC' });
    let secret = '';
    try {
      secret = decryptText(row.client_secret_enc) || '';
    } catch {
      return reply.code(400).send({ code: -1, msg: 'Client Secret 无法解密，请重新保存配置' });
    }
    if (!secret) return reply.code(400).send({ code: -1, msg: '尚未配置 Client Secret' });
    try {
      const doc = await discoverOidc(String(row.issuer || ''));
      const state = randomBytes(32).toString('base64url');
      const nonce = randomBytes(24).toString('base64url');
      const { verifier, challenge } = makePkce();
      const redirectUri = callbackUrlOf(req);
      const now = Date.now();
      await query(
        `INSERT INTO ${table('sso_auth_state')} (state_hash, nonce, verifier_enc, redirect_uri, created_at, expires_at, used) VALUES (?, ?, ?, ?, ?, ?, 0)`,
        [sha256(state), nonce, encryptText(verifier), redirectUri, sqlTime(new Date(now)), sqlTime(new Date(now + 10 * 60_000))],
      );
      const url = new URL(doc.authorization_endpoint);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', String(row.client_id || ''));
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('scope', String(row.scopes || 'openid profile email'));
      url.searchParams.set('state', state);
      url.searchParams.set('nonce', nonce);
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      return reply.code(302).header('Location', url.toString()).send('');
    } catch (e: any) {
      const msg = `发起 SSO 登录失败：${e?.message || e}`;
      await logSsoFailure(msg);
      return reply.code(400).send({ code: -1, msg });
    }
  });

  app.get('/api/auth/sso/callback', async (req: any, reply: any) => {
    const q = req.query || {};
    if (q.error) return failRedirect(reply, `IdP 返回错误：${String(q.error_description || q.error)}`);
    const code = String(q.code || '');
    const state = String(q.state || '');
    if (!code || !state) return failRedirect(reply, '回调缺少 code 或 state');
    const stRow: any = await queryOne(`SELECT * FROM ${table('sso_auth_state')} WHERE state_hash = ?`, [sha256(state)]);
    if (!stRow) return failRedirect(reply, '登录状态不存在或已使用，请重新发起');
    if (Number(stRow.used) === 1) return failRedirect(reply, '登录状态已使用，请重新发起');
    if (parseSqlTime(String(stRow.expires_at || '')) <= Date.now()) return failRedirect(reply, '登录状态已过期，请重新发起');
    const claim: any = await query(`UPDATE ${table('sso_auth_state')} SET used = 1 WHERE id = ? AND used = 0`, [Number(stRow.id)]);
    if (Number(claim?.affectedRows || claim?.changes || 0) === 0) return failRedirect(reply, '登录状态已使用，请重新发起');

    const row = await readProviderRow();
    if (!row || Number(row.enabled) !== 1) return failRedirect(reply, '单点登录已关闭');
    try {
      const doc = await discoverOidc(String(row.issuer || ''));
      const secret = decryptText(row.client_secret_enc) || '';
      const tokenRes = await exchangeCode({
        tokenEndpoint: doc.token_endpoint,
        code,
        redirectUri: String(stRow.redirect_uri || callbackUrlOf(req)),
        clientId: String(row.client_id || ''),
        clientSecret: secret,
        verifier: decryptText(stRow.verifier_enc) || '',
      });
      const claims = await verifyIdToken(String(tokenRes.id_token), {
        issuer: doc.issuer,
        clientId: String(row.client_id || ''),
        nonce: String(stRow.nonce || ''),
        jwksUri: doc.jwks_uri,
      });
      const mapping = { ...defaultMapping(), ...parseJson<any>(row.mapping_json, {}) };
      const policy = { ...defaultPolicy(), ...parseJson<any>(row.policy_json, {}) };
      const rules: any[] = parseJson<any[]>(row.rules_json, []);
      const rawAccount = claims[mapping.account] ?? claims.preferred_username ?? claims.email ?? claims.sub;
      const account = String(rawAccount ?? '').trim().slice(0, 64);
      if (!account) throw new Error('属性映射得到的账号为空');
      const email = String(claims[mapping.email] ?? '').trim().slice(0, 128);
      const groupsRaw = claims.groups;
      const groups: string[] = Array.isArray(groupsRaw)
        ? groupsRaw.map(String)
        : typeof groupsRaw === 'string'
          ? groupsRaw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)
          : [];
      const matched = rules.find((r) => groups.includes(String(r.group || '')));
      const role = matched && ROLES.includes(String(matched.role)) ? String(matched.role) : String(policy.defaultRole || 'viewer');
      const providerId = Number(row.id);
      const subject = String(claims.sub);

      let identity: any = await queryOne(`SELECT * FROM ${table('user_identity')} WHERE provider_id = ? AND subject = ?`, [providerId, subject]);
      let user: any = null;
      if (identity) {
        user = await queryOne(`SELECT * FROM ${table('user')} WHERE id = ?`, [Number(identity.uid)]);
        if (!user) throw new Error('身份绑定的本地账号已不存在，请联系管理员');
        if (Number(user.status) === 0) throw new Error('账号已被停用，请联系管理员');
        // 组规则是 SSO 账号权限的来源；已有身份再次登录时也要同步角色，不能只在首次创建时生效。
        const nextLevel = roleLevel(role);
        if (Number(user.is_super || 0) !== 1 && Number(user.level || 0) !== nextLevel) {
          await query(`UPDATE ${table('user')} SET level = ? WHERE id = ? AND is_super = 0`, [nextLevel, Number(user.id)]);
          user.level = nextLevel;
        }
        await query(`UPDATE ${table('user_identity')} SET last_login_at = ?, username = ?, email = ? WHERE id = ?`, [fmtDateTime(), account, email, Number(identity.id)]);
      } else {
        const localSame = await queryOne(`SELECT id FROM ${table('user')} WHERE username = ? LIMIT 1`, [account]);
        if (localSame) throw new Error(`本地已存在同名账号 ${account}，需管理员在成员页确认绑定后再使用 SSO 登录`);
        if (!policy.autoCreate) throw new Error('账号尚未开通自动创建，请联系管理员');
        if (email) {
          const dupEmail = await queryOne(`SELECT id FROM ${table('user')} WHERE email = ? LIMIT 1`, [email]);
          if (dupEmail) throw new Error(`邮箱 ${email} 已被其他本地账号使用，请联系管理员处理`);
        }
        const randomPwd = randomBytes(24).toString('hex');
        const hash = bcrypt.hashSync(randomPwd, 10);
        const ins: any = await query(
          `INSERT INTO ${table('user')} (username, password, is_api, apikey, level, regtime, status, is_super, token_version, email, remark)
           VALUES (?, ?, 0, '', ?, ?, 1, 0, 0, ?, ?)`,
          [account, hash, roleLevel(role), fmtDateTime(), email || null, `SSO 首次登录创建（${role}）`],
        );
        const uid = Number(ins?.insertId || 0);
        if (!uid) throw new Error('创建本地账号失败');
        user = await queryOne(`SELECT * FROM ${table('user')} WHERE id = ?`, [uid]);
        await query(
          `INSERT INTO ${table('user_identity')} (uid, provider_id, subject, username, email, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [uid, providerId, subject, account, email, fmtDateTime(), fmtDateTime()],
        );
        identity = { uid };
      }
      const ticket = randomBytes(24).toString('base64url');
      const now = Date.now();
      await query(
        `INSERT INTO ${table('sso_ticket')} (ticket_hash, uid, created_at, expires_at, used) VALUES (?, ?, ?, ?, 0)`,
        [sha256(ticket), Number(user.id), sqlTime(new Date(now)), sqlTime(new Date(now + 120_000))],
      );
      await query(`UPDATE ${table('sso_provider')} SET last_error = '' WHERE id = ?`, [providerId]).catch(() => undefined);
      const fe = frontendBase();
      return reply.code(302).header('Location', `${fe}/login?sso_ticket=${ticket}`).send('');
    } catch (e: any) {
      const msg = String(e?.message || '单点登录失败');
      await logSsoFailure(msg);
      return failRedirect(reply, msg);
    }
  });

  app.post('/api/auth/sso/exchange', async (req: any) => {
    const ticket = String(req.body?.ticket || '').trim();
    if (!ticket) return { code: -1, msg: '缺少登录凭据' };
    const row: any = await queryOne(`SELECT * FROM ${table('sso_ticket')} WHERE ticket_hash = ?`, [sha256(ticket)]);
    if (!row) return { code: -1, msg: '登录凭据无效，请重新发起 SSO 登录' };
    if (Number(row.used) === 1) return { code: -1, msg: '登录凭据已使用，请重新发起' };
    if (parseSqlTime(String(row.expires_at || '')) <= Date.now()) return { code: -1, msg: '登录凭据已过期，请重新发起' };
    const claim: any = await query(`UPDATE ${table('sso_ticket')} SET used = 1 WHERE id = ? AND used = 0`, [Number(row.id)]);
    if (Number(claim?.affectedRows || claim?.changes || 0) === 0) return { code: -1, msg: '登录凭据已使用，请重新发起' };
    const user: any = await queryOne(`SELECT * FROM ${table('user')} WHERE id = ?`, [Number(row.uid)]);
    if (!user || Number(user.status) === 0) return { code: -1, msg: '账号不存在或已停用' };
    const session = await issueSession(app, req, user);
    audit(req, {
      uid: Number(user.id),
      username: user.username,
      module: 'auth',
      action: 'auth.sso.login',
      targetType: 'user',
      targetId: Number(user.id),
      targetName: String(user.username),
      summary: `SSO 登录成功：${user.username}（IP ${req.ip || '-'}）`,
      detail: { provider_id: Number((await queryOne(`SELECT provider_id FROM ${table('user_identity')} WHERE uid = ? LIMIT 1`, [Number(user.id)]))?.provider_id || 0) },
    });
    return { code: 0, msg: '登录成功', data: session };
  });
}
