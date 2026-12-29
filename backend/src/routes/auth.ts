import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { findUserByUsername, verifyPassword, findUserById, DUMMY_PASSWORD_HASH, md5 } from '../auth.js';
import { query, queryOne, table, withTransaction, isDuplicateError } from '../db.js';
import { fmtDateTime } from '../lib/util.js';
import { generateSecret, provisioningUri, verifyTOTP } from '../lib/totp.js';
import { decryptText, encryptText } from '../lib/secret.js';
import { audit } from '../lib/audit/context.js';
import { autoUnlockConvenient } from '../lib/vault/service.js';
import { hitRateLimitDistributed } from '../lib/rateLimit.js';
import { revokeToken } from '../lib/auth/revocation.js';
import {
  openSession,
  closeSession,
  closeUserSessions,
  pruneSessions,
  touchSession,
} from '../lib/auth/sessions.js';
import { clearVaultSession } from '../lib/vault/session.js';
import { consume as consumeRecovery, isRecoveryCode } from '../lib/auth/recovery.js';
import {
  issue as issueDevice,
  verify as verifyDevice,
  touch as touchDevice,
  readDeviceCookie,
  setDeviceCookie,
  clearDeviceCookie,
  revokeAll as revokeAllDevices,
} from '../lib/auth/devices.js';
import { revokeAll as revokeAllRecoveryCodes } from '../lib/auth/recovery.js';
import { requireLoginPassword } from '../lib/reauth.js';
import { invalidateAuthUser } from '../lib/auth/userCache.js';
import { getSysKey } from '../config.js';
import { legacyApiEnabled, consumeOneTimeTicket } from '../lib/legacyApi.js';

/**
 * 令牌的实际过期时间从签出来的令牌里读，不在别处再算一遍 TTL。
 * 会话表要存 expire_at，用来判断「这条还算不算活跃」以及过期清理；
 * 自己按 jwtTtl 推一遍，环境变量一改就会与令牌真实 exp 分叉。
 */
function expOfToken(app: any, token: string): Date | undefined {
  try {
    const exp = Number(app?.jwt?.decode?.(token)?.exp || 0);
    return exp > 0 ? new Date(exp * 1000) : undefined;
  } catch {
    return undefined;
  }
}

const SUPPORTED_LANGS = new Set(['zh-CN', 'en-US']);
const MAX_AUTH_FAILURES = 5;
const AUTH_LOCK_MS = 15 * 60_000;
const GENERIC_LOGIN_FAILED = '用户名或密码错误';

// 失败计数必须由数据库原子累加：先在应用层「读旧值 +1 再写绝对值」会让并发请求
// 都读到同一个旧值并写回同一数字，5 次锁定永远无法触发。
// 同时把「占用一次尝试」提前到 bcrypt 校验之前：否则并发请求都能通过 locked 检查，
// 在锁定生效前完成任意多次口令校验。只有成功占用名额的请求才能继续验证。
// 这里在达到阈值时立即置锁，但本次 UPDATE 仍成功返回：第 5 次尝试可以继续校验，
// 成功会在下方清零解锁，失败则锁定保留。这样既不会误拒第 5 次正确口令，
// 也不会因进程在第 5 次校验前崩溃而留下“计数已满但未锁定”的永久拒绝状态。
async function reserveLoginAttempt(uid: number): Promise<boolean> {
  const res: any = await query(
    `UPDATE ${table('user')}
        SET login_locked_until = CASE WHEN login_fail + 1 >= ? THEN ? ELSE login_locked_until END,
            login_fail = CASE WHEN login_fail + 1 >= ? THEN 0 ELSE login_fail + 1 END
      WHERE id = ?
        AND (login_locked_until IS NULL OR login_locked_until <= ?)
        AND login_fail < ?`,
    [MAX_AUTH_FAILURES, new Date(Date.now() + AUTH_LOCK_MS), MAX_AUTH_FAILURES, uid, new Date(), MAX_AUTH_FAILURES],
  );
  return Number(res?.affectedRows || 0) > 0;
}

/** 口令校验失败后置锁；失败次数已在 reserveLoginAttempt 中累加 */
async function markLoginFailureLock(uid: number): Promise<void> {
  await query(
    `UPDATE ${table('user')}
        SET login_locked_until = CASE WHEN login_fail >= ? THEN ? ELSE login_locked_until END,
            login_fail = CASE WHEN login_fail >= ? THEN 0 ELSE login_fail END
      WHERE id = ?`,
    [MAX_AUTH_FAILURES, new Date(Date.now() + AUTH_LOCK_MS), MAX_AUTH_FAILURES, uid],
  );
}

async function clearLoginFailure(uid: number): Promise<void> {
  await query(`UPDATE ${table('user')} SET login_fail = 0, login_locked_until = NULL WHERE id = ?`, [uid]);
}

async function reserveTotpAttempt(uid: number): Promise<boolean> {
  const res: any = await query(
    `UPDATE ${table('user')}
        SET totp_locked_until = CASE WHEN totp_fail + 1 >= ? THEN ? ELSE totp_locked_until END,
            totp_fail = CASE WHEN totp_fail + 1 >= ? THEN 0 ELSE totp_fail + 1 END
      WHERE id = ?
        AND (totp_locked_until IS NULL OR totp_locked_until <= ?)
        AND totp_fail < ?`,
    [MAX_AUTH_FAILURES, new Date(Date.now() + AUTH_LOCK_MS), MAX_AUTH_FAILURES, uid, new Date(), MAX_AUTH_FAILURES],
  );
  return Number(res?.affectedRows || 0) > 0;
}

/** 动态口令校验失败后置锁；失败次数已由 reserveTotpAttempt 原子累加 */
async function markTotpFailureLock(uid: number): Promise<void> {
  await query(
    `UPDATE ${table('user')}
        SET totp_locked_until = CASE WHEN totp_fail >= ? THEN ? ELSE totp_locked_until END,
            totp_fail = CASE WHEN totp_fail >= ? THEN 0 ELSE totp_fail END
      WHERE id = ?`,
    [MAX_AUTH_FAILURES, new Date(Date.now() + AUTH_LOCK_MS), MAX_AUTH_FAILURES, uid],
  );
}

async function clearTotpFailure(uid: number): Promise<void> {
  await query(`UPDATE ${table('user')} SET totp_fail = 0, totp_locked_until = NULL WHERE id = ?`, [uid]);
}

// TOTP 防重放：记录每个用户在有效窗口内已使用过的动态口令，拒绝重复提交。
// 使用数据库唯一键而不是进程内 Map，保证多副本部署时同一口令也只能成功一次。
const TOTP_REPLAY_WINDOW_MS = 90_000;

async function markTotpUsed(uid: number, code: string): Promise<boolean> {
  const now = Date.now();
  // 每次校验前清理过期记录；表上建有 expire_at 索引，成本很低
  await query(`DELETE FROM ${table('totp_replay')} WHERE expire_at < ?`, [now]).catch(() => undefined);
  const res: any = await query(
    `INSERT IGNORE INTO ${table('totp_replay')} (uid, code, expire_at) VALUES (?, ?, ?)`,
    [uid, code, now + TOTP_REPLAY_WINDOW_MS],
  );
  return Number(res?.affectedRows || 0) === 1;
}

function publicUser(user: any) {
  return { id: user.id, username: user.username, level: user.level, totp_open: user.totp_open, stat_cache: Number(user.stat_cache || 0), is_super: Number(user.is_super || 0), lang: user.lang || '' };
}

export default async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req: any, reply: any) => {
    // 强制字符串化：mysql2 会把对象参数展开成 key = value 表达式，
    // 直接透传 req.body 里的对象会改变查询语义并产生 500。
    const b = req.body || {};
    const username = String(b.username ?? '').trim().slice(0, 128);
    const password = String(b.password ?? '');
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    if (!(await hitRateLimitDistributed(`auth:login:ip:${ip}`, 30, 60_000))) {
      return { code: -1, msg: '请求过于频繁，请稍后再试' };
    }
    if (!username || !password) {
      audit(req, {
        module: 'auth',
        action: 'auth.login',
        targetType: 'user',
        targetName: String(username || ''),
        summary: `登录失败：${username || '-'}（用户名或密码为空）`,
        detail: { reason: 'empty' },
      });
      return { code: -1, msg: '用户名或密码不能为空' };
    }
    const user = await findUserByUsername(username);
    if (!user) {
      await verifyPassword(DUMMY_PASSWORD_HASH, password);
      audit(req, {
        module: 'auth',
        action: 'auth.login',
        targetType: 'user',
        targetName: String(username),
        summary: `登录失败：${username}（用户名或密码错误）`,
        detail: { reason: 'bad_credentials' },
      });
      return { code: -1, msg: '用户名或密码错误' };
    }
    // 锁定检查与名额占用合并为一条原子 UPDATE：
    // 并发请求只有前 MAX_AUTH_FAILURES 个能继续校验口令，其余直接拒绝。
    if (!(await reserveLoginAttempt(Number(user.id)))) {
      // 锁定分支也要执行一次等代价的 bcrypt，避免「锁定/不存在用户」响应时间差成为用户名枚举侧信道。
      await verifyPassword(DUMMY_PASSWORD_HASH, password);
      audit(req, {
        module: 'auth',
        action: 'auth.login',
        targetType: 'user',
        targetId: user.id,
        targetName: String(user.username),
        summary: `登录失败：${username}（账号处于临时锁定期）`,
        detail: { reason: 'login_locked' },
      });
      // 锁定分支必须与“用户名不存在/密码错误”返回完全一致，否则连发 6 次错误口令
      // 就能判断账号是否存在。锁定状态只写入审计日志。
      return { code: -1, msg: GENERIC_LOGIN_FAILED };
    }
    const ok = await verifyPassword(user.password, password);
    if (!ok) {
      // 失败次数已在 reserveLoginAttempt 中原子累加；达到阈值时在这里置锁。
      await markLoginFailureLock(Number(user.id));
      audit(req, {
        module: 'auth',
        action: 'auth.login',
        targetType: 'user',
        targetId: user.id,
        targetName: String(user.username),
        summary: `登录失败：${username}（密码错误）`,
        detail: { reason: 'bad_password' },
      });
      return { code: -1, msg: GENERIC_LOGIN_FAILED };
    }
    // 密码正确后再提示封禁，避免未认证的用户名枚举
    if (user.status == 0) {
      audit(req, {
        module: 'auth',
        action: 'auth.login',
        targetType: 'user',
        targetId: user.id,
        targetName: String(user.username),
        summary: `登录失败：${username}（账号已封禁）`,
        detail: { reason: 'banned' },
      });
      return { code: -1, msg: '此用户已被封禁' };
    }
    await clearLoginFailure(user.id);
    // 强制单点登录：普通账号不能再走本地密码入口；本地超级管理员保留应急通道。
    {
      const ssoRow: any = await queryOne(`SELECT enabled, policy_json FROM ${table('sso_provider')} ORDER BY id ASC LIMIT 1`);
      if (ssoRow && Number(ssoRow.enabled) === 1) {
        let pol: any = {};
        try {
          pol = JSON.parse(String(ssoRow.policy_json || '{}'));
        } catch {
          pol = {};
        }
        if ((pol.forceSso && Number(user.is_super || 0) !== 1) || (pol.passwordFallback === false && Number(user.is_super || 0) !== 1)) {
          audit(req, {
            module: 'auth',
            action: 'auth.login',
            targetType: 'user',
            targetId: user.id,
            targetName: String(user.username),
            summary: `登录失败：${username}（已启用强制单点登录）`,
            detail: { reason: 'force_sso' },
          });
          return { code: -1, msg: '已启用强制单点登录，请使用企业账号登录（本地超级管理员可应急登录）' };
        }
      }
    }
    // 可信设备跳过动态码时置位；下面签发处的审计要据此区分「怎么进来的」
    let trustedSkip = false;
    let trustedLeft = 0;
    if (Number(user.totp_open) !== 0) {
      // 已开启二次验证但密钥缺失/损坏时必须 fail-closed，绝不能降级为仅密码登录
      if (!user.totp_secret) {
        audit(req, {
          module: 'auth',
          action: 'auth.login',
          targetType: 'user',
          targetId: user.id,
          targetName: String(user.username),
          summary: `登录失败：${username}（二次验证配置异常）`,
          detail: { reason: 'totp_secret_missing' },
        });
        return { code: -1, msg: '二次验证配置异常，请联系管理员重置' };
      }
      /* 这台设备 30 天内已经被信任过：跳过动态码。
         注意它排在「密钥缺失」之后——密钥损坏是配置异常，那种情况下
         不该因为一张 cookie 就放行，恢复码才是那时的正路。 */
      const cookieToken = readDeviceCookie(req);
      if (cookieToken) {
        const tv = await verifyDevice(Number(user.id), cookieToken, String(req.headers?.['user-agent'] || ''));
        if (tv.ok) {
          trustedSkip = true;
          trustedLeft = tv.leftDays;
          void touchDevice(tv.id);
        } else {
          // 票已经没用了（过期/撤销/换了机器）就顺手清掉，免得每次登录都白查一趟
          clearDeviceCookie(reply);
          if (tv.reason === 'ua_changed') {
            audit(req, {
              module: 'auth',
              action: 'auth.login',
              targetType: 'user',
              targetId: user.id,
              targetName: String(user.username),
              summary: `可信设备失效：${username}（浏览器或系统变了）`,
              detail: { reason: 'trusted_ua_changed' },
            });
          }
        }
      }
      if (!trustedSkip) {
        const preToken = (app as any).jwt.sign({ uid: user.id, type: 'totp_pre', token_version: Number(user.token_version || 0) }, { expiresIn: '5m' });
        audit(req, {
          module: 'auth',
          action: 'auth.login',
          targetType: 'user',
          targetId: user.id,
          targetName: String(user.username),
          summary: `登录待二次验证：${username}`,
          detail: { reason: 'totp_required' },
        });
        return { code: -1, msg: '需要验证动态口令', vcode: 2, data: { pre_token: preToken } };
      }
    }
    if (user.totp_open != 1) await clearTotpFailure(user.id);
    const jti = randomUUID();
    const payload = { uid: user.id, username: user.username, level: user.level, totp_open: user.totp_open, token_version: Number(user.token_version || 0), type: 'session', jti };
    const token = (app as any).jwt.sign(payload);
    await autoUnlockConvenient(user.id, jti);
    await openSession({
      sid: jti,
      uid: Number(user.id),
      ip: String(req.ip || ''),
      ua: String(req.headers?.['user-agent'] || ''),
      expireAt: expOfToken(app, token),
    });
    await pruneSessions();
    await query(`UPDATE ${table('user')} SET lasttime = NOW() WHERE id = ?`, [user.id]);
    await query(`INSERT INTO ${table('log')} (uid, action, data, addtime) VALUES (?, ?, ?, NOW())`, [
      user.id,
      '登录后台',
      'IP:' + (req.ip || ''),
    ]);
    audit(req, {
      uid: user.id,
      username: user.username,
      module: 'auth',
      action: 'auth.login',
      targetType: 'user',
      targetId: user.id,
      targetName: String(user.username),
      summary: trustedSkip
        ? `登录成功（可信设备免动态码，还剩 ${trustedLeft} 天，IP ${req.ip || '-'}）`
        : `登录成功（IP ${req.ip || '-'}）`,
      detail: trustedSkip ? { trusted_device: true, days_left: trustedLeft } : undefined,
    });
    return {
      code: 0,
      msg: '登录成功',
      data: { token, user: publicUser(user), ...(trustedSkip ? { trusted_skip: true, trusted_days_left: trustedLeft } : {}) },
    };
  });

  app.post('/api/auth/totp', async (req: any, reply: any) => {
    const { pre_token, code, remember } = req.body || {};
    const totpFail = (reason: string, msg: string, user?: any) => {
      audit(req, {
        module: 'auth',
        action: 'auth.login',
        targetType: 'user',
        targetId: user?.id,
        targetName: String(user?.username || ''),
        summary: `登录失败：${user?.username || 'TOTP'}（${reason}）`,
        detail: { reason },
      });
      return { code: -1, msg };
    };
    if (!pre_token) return totpFail('pre_token_missing', '请重新登录');
    if (!code) return totpFail('code_missing', '请输入动态口令');
    let decoded: any;
    try {
      decoded = (app as any).jwt.verify(pre_token);
    } catch {
      return totpFail('pre_token_expired', '验证已过期，请重新登录');
    }
    if (decoded.type !== 'totp_pre') return totpFail('bad_pre_token', '请重新登录');
    const user = await findUserById(decoded.uid);
    if (!user) return totpFail('user_missing', '用户不存在');
    // 按账号做分布式限流：仅靠 IP 桶时，攻击者可用大量伪造来源分摊请求，
    // 对同一账号的 6 位口令形成有效爆破速率。
    if (!(await hitRateLimitDistributed(`totp:${decoded.uid}`, 10, 60_000))) {
      return totpFail('totp_rate_limited', '验证尝试过于频繁，请稍后再试', user);
    }
    if (Number(user.status) === 0) return totpFail('user_disabled', '账号已被禁用', user);
    // 密码/2FA 变更会自增 token_version，旧的预令牌不得继续完成登录
    if (Number(decoded.token_version || 0) !== Number(user.token_version || 0)) {
      return totpFail('token_version_changed', '登录状态已失效，请重新登录', user);
    }
    // 2FA 失败锁定必须真正拒绝：动态口令只有 6 位，若锁定期内继续比对，
    // 分布式限流之外的窗口仍可被慢慢试出。锁定 15 分钟且不随失败续期。
    // 与登录一致，先原子占用尝试名额，再解密/比对，避免并发绕过锁定。
    // 只要求「开过 2FA」，不要求密钥还在：密钥损坏时恢复码是唯一的门，
    // 把它一起挡掉等于让这个账号永久锁死。
    if (user.totp_open != 1) return totpFail('totp_not_enabled', '未开启TOTP二次验证', user);
    if (!(await reserveTotpAttempt(Number(user.id)))) {
      return totpFail('totp_locked', '验证失败次数过多，请稍后再试', user);
    }
    // 恢复码与 6 位动态码共用一个输入框，按形状分流：10 位 Base32 是恢复码
    const viaRecovery = isRecoveryCode(code);
    let recoveryLeft = -1;
    if (viaRecovery) {
      const r = await consumeRecovery(Number(user.id), code);
      if (!r.ok) {
        // 失败同样计入 2FA 失败锁定：形状不对也算一次尝试，否则可以拿它探格式
        await markTotpFailureLock(Number(user.id));
        return totpFail(r.reason, r.msg, user);
      }
      recoveryLeft = r.remaining;
    } else {
      // 解密失败必须 fail-closed：旧实现 decryptText(user.totp_secret) || '' 会退化为空 HMAC 密钥，
      // 攻击者只需密码即可离线算出确定性的 6 位码完成登录。
      let totpSecret = '';
      try {
        totpSecret = String(decryptText(user.totp_secret) || '');
      } catch {
        totpSecret = '';
      }
      if (!totpSecret) {
        return totpFail('totp_secret_corrupt', '二次验证配置异常，请联系管理员重置，或使用恢复码登录', user);
      }
      if (!verifyTOTP(totpSecret, code)) {
        await markTotpFailureLock(Number(user.id));
        return totpFail('bad_code', '动态口令错误', user);
      }
      if (!(await markTotpUsed(user.id, String(code).trim()))) return totpFail('code_reused', '动态口令已被使用，请稍后再试', user);
    }
    await clearLoginFailure(user.id);
    await clearTotpFailure(user.id);

    /* 勾了「记住这台设备」就发一张信任票。
       用恢复码进来的那一次不发：那种场景通常是「我在别人的机器上救急」，
       把别人的电脑记住 30 天，正是这个功能最不该做的事。 */
    let trustedUntil = '';
    if (remember === true && !viaRecovery) {
      try {
        const d = await issueDevice(Number(user.id), String(req.headers?.['user-agent'] || ''), String(req.ip || ''));
        // 令牌只走 httpOnly cookie，响应体里不出现——前端读不到，XSS 也偷不走
        setDeviceCookie(req, reply, d.token);
        trustedUntil = d.expiresAt;
      } catch (e: any) {
        console.error('[auth] 可信设备签发失败:', e?.message || e);
      }
    }

    const jti = randomUUID();
    const payload = { uid: user.id, username: user.username, level: user.level, totp_open: user.totp_open, token_version: Number(user.token_version || 0), type: 'session', jti };
    const token = (app as any).jwt.sign(payload);
    await autoUnlockConvenient(user.id, jti);
    await openSession({
      sid: jti,
      uid: Number(user.id),
      ip: String(req.ip || ''),
      ua: String(req.headers?.['user-agent'] || ''),
      expireAt: expOfToken(app, token),
    });
    await pruneSessions();
    await query(`UPDATE ${table('user')} SET lasttime = NOW() WHERE id = ?`, [user.id]);
    await query(`INSERT INTO ${table('log')} (uid, action, data, addtime) VALUES (?, ?, ?, NOW())`, [
      user.id,
      '登录后台',
      'IP:' + (req.ip || ''),
    ]);
    audit(req, {
      uid: user.id,
      username: user.username,
      module: 'auth',
      action: 'auth.login',
      targetType: 'user',
      targetId: user.id,
      targetName: String(user.username),
      // 审计里必须能分清「用验证器进的」和「用恢复码进的」：
      // 后者意味着有一台设备丢了，需要有人去问一句。
      summary: viaRecovery
        ? `登录成功（恢复码，剩余 ${recoveryLeft} 条，IP ${req.ip || '-'}）`
        : `登录成功（TOTP，IP ${req.ip || '-'}）`,
      detail: viaRecovery ? { via: 'recovery_code', remaining: recoveryLeft } : undefined,
    });
    return {
      code: 0,
      msg: '登录成功',
      // 剩余条数带回前端：用完最后一条就再也没有备用入口了，必须当场提醒
      data: {
        token,
        user: publicUser(user),
        ...(viaRecovery ? { recovery_remaining: recoveryLeft } : {}),
        // 只回「记住到哪天」给页面显示，不回令牌本身
        ...(trustedUntil ? { trusted_until: trustedUntil } : {}),
      },
    };
  });

  // 保存当前登录用户的语言偏好
  app.post('/api/auth/lang', { preHandler: (app as any).authenticate }, async (req: any) => {
    const lang = String((req.body || {}).lang || '');
    if (!SUPPORTED_LANGS.has(lang)) return { code: -1, msg: '不支持的语言' };
    await query(`UPDATE ${table('user')} SET lang = ? WHERE id = ?`, [lang, req.user.uid]);
    return { code: 0, msg: '语言偏好已更新' };
  });

  app.post('/api/auth/totp-config', { preHandler: (app as any).authenticate }, async (req: any) => {
    const { action, secret, code, password, bind_token, current_code } = req.body || {};
    // API Key 是长期自动化凭据，不应能变更第二因素；否则一把带 auth 作用域的
    // 泄露 Key 配合已泄露密码即可关闭 TOTP。
    if (String(req.user.auth_type || '') === 'api_key') {
      return { code: -1, msg: '该操作仅支持登录会话，请使用账号密码登录后再试' };
    }
    if (action === 'generate') {
      const s = generateSecret();
      // 密钥由服务端生成并签名进一次性令牌：绑定只能使用服务端下发的密钥，
      // 客户端自选 secret（例如 AAAAAAAA…）会让 2FA 变成可预测的固定码。
      const token = (app as any).jwt.sign(
        { uid: Number(req.user.uid), type: 'totp_pending', secret: s },
        { expiresIn: '10m', jti: randomUUID() },
      );
      return { code: 0, data: { secret: s, bind_token: token, qrcode: provisioningUri(s, req.user.username, 'DNS Manager') } };
    }
    if (action !== 'bind' && action !== 'close') return { code: -1, msg: '未知操作' };
    // 变更二次验证状态属于敏感操作，必须重新校验登录密码，防止会话被盗后关闭/重绑 2FA
    const user = await findUserById(req.user.uid);
    if (!user) return { code: -1, msg: '用户不存在' };
    if (!password) return { code: -1, msg: '请输入登录密码以确认操作' };
    // 二次验证状态变更同样允许重输密码，与其他敏感操作共用跨实例尝试限制，避免会话被盗后爆破密码
    if (!(await hitRateLimitDistributed(`reauth:${req.user.uid}`, 10, 15 * 60_000))) {
      return { code: -1, msg: '密码确认过于频繁，请稍后再试' };
    }
    if (!(await verifyPassword(user.password, String(password)))) return { code: -1, msg: '登录密码错误' };
    // 已开启 2FA 时，重绑/关闭必须再验证一次当前动态口令：
    // 仅凭“会话 + 登录密码”不足以移除第二因素。
    const requireCurrentTotp = async (): Promise<string | null> => {
      if (Number(user.totp_open) !== 1) return null;
      if (!current_code) return '请输入当前动态口令';
      const curSecret = decryptText(user.totp_secret);
      if (!curSecret) return '二次验证配置异常，请联系管理员重置';
      if (!verifyTOTP(curSecret, String(current_code))) return '当前动态口令错误';
      if (!(await markTotpUsed(Number(req.user.uid), String(current_code).trim()))) {
        return '当前动态口令已被使用，请稍后再试';
      }
      return null;
    };
    if (action === 'bind') {
      const curErr = await requireCurrentTotp();
      if (curErr) return { code: -1, msg: curErr };
      if (!code) return { code: -1, msg: '请输入动态口令' };
      let pending: any = null;
      if (bind_token) {
        try {
          pending = (app as any).jwt.verify(String(bind_token));
        } catch {
          return { code: -1, msg: '密钥已过期，请重新生成' };
        }
      }
      if (!pending || pending.type !== 'totp_pending' || Number(pending.uid) !== Number(req.user.uid)) {
        return { code: -1, msg: '请先点击启用获取服务端下发的密钥' };
      }
      // 客户端传回的 secret 只用于校验一致性，真正绑定的是令牌里的服务端密钥
      if (secret && String(secret) !== String(pending.secret)) {
        return { code: -1, msg: '密钥与服务端下发的不一致，请重新生成' };
      }
      const bindSecret = String(pending.secret || '');
      if (!bindSecret) return { code: -1, msg: '密钥已过期，请重新生成' };
      if (!verifyTOTP(bindSecret, code)) return { code: -1, msg: '动态口令错误' };
      // 绑定环节同样登记防重放，避免同一个口令在登录流程中被再次使用
      if (!(await markTotpUsed(Number(req.user.uid), String(code).trim()))) {
        return { code: -1, msg: '动态口令已被使用，请稍后再试' };
      }
      await query(`UPDATE ${table('user')} SET totp_open = 1, totp_secret = ?, token_version = token_version + 1 WHERE id = ?`, [encryptText(bindSecret), req.user.uid]);
      invalidateAuthUser(Number(req.user.uid));
      // 自增 token_version 会让其他设备上的令牌全部失效，会话表也要跟着标：
      // 不标的话，安全页会显示「还有 3 个会话」，但那 3 个其实已经用不了了。
      await closeUserSessions(Number(req.user.uid), 'version', String(req.user.jti || ''));
      // token_version 已自增：为当前会话补发新令牌，避免用户刚启用 2FA 就被下一次请求踢下线。
      const nextVersion = Number(user.token_version || 0) + 1;
      const sessionToken = (app as any).jwt.sign({
        uid: user.id,
        username: user.username,
        level: user.level,
        totp_open: 1,
        token_version: nextVersion,
        type: 'session',
        jti: String(req.user.jti || '') || randomUUID(),
      });
      return { code: 0, msg: 'TOTP 二次验证绑定成功', data: { token: sessionToken } };
    }
    const closeErr = await requireCurrentTotp();
    if (closeErr) return { code: -1, msg: closeErr };
    await query(`UPDATE ${table('user')} SET totp_open = 0, totp_secret = NULL, token_version = token_version + 1 WHERE id = ?`, [req.user.uid]);
    invalidateAuthUser(Number(req.user.uid));
    await closeUserSessions(Number(req.user.uid), 'version', String(req.user.jti || ''));
    // 关掉二次验证后，「免动态码」这件事就没有意义了：信任票全部作废，
    // 否则重新开启时这些旧票会立刻生效，跳过的是新绑定的验证器
    await revokeAllDevices(Number(req.user.uid));
    // 恢复码同理。前端写着「恢复码一并失效」，但库里原来一直没删：
    // 关闭再重新开启后，当初打印出来的那 10 个码照样能绕过新验证器登录。
    await revokeAllRecoveryCodes(Number(req.user.uid));
    const nextVersion = Number(user.token_version || 0) + 1;
    const sessionToken = (app as any).jwt.sign({
      uid: user.id,
      username: user.username,
      level: user.level,
      totp_open: 0,
      token_version: nextVersion,
      type: 'session',
      jti: String(req.user.jti || '') || randomUUID(),
    });
    return { code: 0, msg: '已关闭 TOTP 二次验证', data: { token: sessionToken } };
  });

  app.post('/api/auth/reauth', { preHandler: (app as any).authenticate }, async (req: any) => {
    const uid = Number(req.user.uid);
    // 二次确认令牌必须绑定到具体登录会话；API Key 的合成 jti 不能用来换取令牌。
    if (!String(req.user.jti || '') || String(req.user.auth_type || '') === 'api_key') {
      return { code: -1, msg: '二次确认仅支持登录会话，请使用账号密码登录后再试' };
    }
    // 该接口只接受登录密码，绝不接受 X-Reauth-Token：否则一张低权限的二次确认令牌
    // 可以被兑换成任意 op 的新令牌，操作绑定形同虚设。
    const password = String(req.body?.password || '');
    if (!password) return { code: -1, msg: '请输入登录密码' };
    const user: any = await findUserById(uid);
    if (!user || Number(user.status) === 0) return { code: -1, msg: '用户不存在或已禁用' };
    if (!(await hitRateLimitDistributed(`reauth:${uid}`, 10, 15 * 60_000))) {
      return { code: -1, msg: '密码确认过于频繁，请稍后再试' };
    }
    if (!(await verifyPassword(user.password, password))) return { code: -1, msg: '登录密码错误' };
    // 已开启 TOTP 时，二次确认令牌必须同时证明当前动态口令，否则被盗会话 + 密码
    // 仍可兑换出可执行敏感操作的令牌，第二因素形同虚设。
    if (Number(user.totp_open) === 1) {
      const code = String(req.body?.current_code ?? req.body?.totp_code ?? '').trim();
      if (!code) return { code: -1, msg: '请输入当前动态口令' };
      const secret = String(decryptText(user.totp_secret) || '');
      if (!secret) return { code: -1, msg: '二次验证配置异常，请联系管理员重置' };
      if (!verifyTOTP(secret, code)) return { code: -1, msg: '当前动态口令错误' };
      if (!(await markTotpUsed(uid, code))) return { code: -1, msg: '当前动态口令已被使用，请稍后再试' };
    }
    // sid 绑定签发会话、op 绑定具体操作：令牌不能再被拿去执行别的敏感操作，
    // 也不会在登出/换设备后继续有效（校验时比对当前请求的 jti）。
    const reauthOp = String(req.body?.op || '').trim().slice(0, 64);
    if (!reauthOp || reauthOp === '*') {
      return { code: -1, msg: '请指定本次二次确认的操作类型' };
    }
    const token = (app as any).jwt.sign(
      { uid, type: 'reauth', token_version: Number(user.token_version || 0), sid: String(req.user.jti || ''), op: reauthOp },
      { expiresIn: '5m', jti: randomUUID() },
    );
    audit(req, { module: 'auth', action: 'auth.reauth', summary: '获取敏感操作二次确认令牌', detail: { op: reauthOp }, scrubBody: true });
    return { code: 0, data: { token, expires_in: 300, op: reauthOp } };
  });

  // 服务端登出：把当前 jti 写入吊销表，令牌在过期前立即失效，而不只是清 localStorage
  app.post('/api/auth/logout', { preHandler: (app as any).authenticate }, async (req: any) => {
    const uid = Number(req.user.uid);
    const jti = String(req.user.jti || '');
    const exp = Number(req.user.exp || 0);
    // 会话表同步标记：吊销表答「这个令牌还能不能用」，会话表答「这台还在不在登录」。
    // 只写吊销表的话，安全页会一直显示一台已经退出的设备。
    if (jti) await closeSession(jti, uid, 'logout');
    if (jti) await revokeToken(jti, uid, exp ? new Date(exp * 1000) : undefined);
    clearVaultSession(uid, jti || undefined);
    return { code: 0, msg: '已退出登录' };
  });

  // 退出全部设备：自增 token_version 使所有已签发令牌失效；需重输密码确认
  app.post('/api/auth/logout-all', { preHandler: (app as any).authenticate }, async (req: any) => {
    const uid = Number(req.user.uid);
    const passwordErr = await requireLoginPassword(uid, req.body?.password, req, 'auth.logout-all');
    if (passwordErr) return { code: -1, msg: passwordErr };
    await query(`UPDATE ${table('user')} SET token_version = token_version + 1 WHERE id = ?`, [uid]);
    invalidateAuthUser(uid);
    // 当前会话立即失效（其他会话最迟在鉴权缓存 TTL 内失效）
    const jti = String(req.user.jti || '');
    const exp = Number(req.user.exp || 0);
    // token_version 已经让所有令牌失效，会话表也要跟着清：否则安全页会列着
    // 一堆「活跃」的会话，而实际一个都用不了。
    await closeUserSessions(uid, 'version', jti);
    if (jti) await closeSession(jti, uid, 'version');
    if (jti) await revokeToken(jti, uid, exp ? new Date(exp * 1000) : undefined);
    clearVaultSession(uid);
    return { code: 0, msg: '已退出全部设备，请重新登录' };
  });

  app.get('/quicklogin', async (req: any, reply: any) => {
    if (!(await legacyApiEnabled())) return reply.code(404).type('text/plain').send('404 Not Found');
    const domain = String(req.query?.domain || '').trim();
    const timestamp = String(req.query?.timestamp || '').trim();
    const token = String(req.query?.token || '').trim();
    const sign = String(req.query?.sign || '').trim();
    // 只读标记由签发方（旧版 API）按调用者真实授权计算并参与签名，快捷登录不能自行放大
    const readonly = String(req.query?.ro ?? '0').trim() === '1' ? 1 : 0;
    if (!domain || !timestamp || !token || !sign) return reply.code(400).type('text/plain').send('参数错误');
    const ts = Number(timestamp);
    const now = Math.floor(Date.now() / 1000);
    // 与原项目保持 5 分钟窗口；链接只能消费一次，重放由下面的一次性票据拦截。
    if (!Number.isFinite(ts) || ts < now - 300 || ts > now + 300) return reply.code(400).type('text/plain').send('时间戳无效');
    const sysKey = await getSysKey();
    // 可写会话与原项目签名完全一致（不带 ro）；只读标记参与签名，禁止追加 ro=1 提权
    const expected = md5(sysKey + domain + timestamp + token + (readonly ? '1' : '') + sysKey);
    const signHash = createHash('sha256').update(sign).digest();
    const expectedHash = createHash('sha256').update(expected).digest();
    if (!timingSafeEqual(expectedHash, signHash)) return reply.code(400).type('text/plain').send('签名错误');
    // 签名只覆盖域名名称，没有 domain id。若库中存在同名行（历史/导入数据只保证 aid+name 唯一），
    // LIMIT 1 会把会话绑定到任意账户（含他人私有账户）；这里要求名称全局唯一，否则 fail-closed。
    const rows: any[] = await query(
      `SELECT id, name, is_sso FROM ${table('domain')} WHERE name = ? LIMIT 2`,
      [domain],
    );
    if (!rows.length) return reply.code(404).type('text/plain').send('该域名不存在');
    if (rows.length > 1) {
      return reply.code(409).type('text/plain').send('该域名存在多条同名记录，无法安全快捷登录，请联系管理员处理');
    }
    const row: any = rows[0];
    if (Number(row.is_sso) !== 1) return reply.code(403).type('text/plain').send('该域名不支持快捷登录');
    // 一次性消费：sign 唯一对应一组 (domain, timestamp, token, ro)，重放同一链接直接拒绝
    if (!(await consumeOneTimeTicket(`ql:${sign}`, Number(row.id)))) {
      return reply.code(403).type('text/plain').send('该快捷登录链接已被使用，请重新获取');
    }
    const jti = randomUUID();
    const nonce = randomUUID();
    const session = (app as any).jwt.sign(
      { uid: -Number(row.id), did: Number(row.id), domain: row.name, type: 'legacy_domain', lro: readonly, jti },
      { expiresIn: '2h' },
    );
    const user = { id: 0, username: `domain:${row.name}`, level: 1, totp_open: 0, stat_cache: 0, is_super: 0, lang: '', legacy_domain: row.name, legacy_domain_readonly: readonly };
    const js = (value: any) => JSON.stringify(value).replace(/</g, '\\u003c');
    const target = `/domains/${Number(row.id)}/records`;
    audit(req, { uid: 0, username: `domain:${row.name}`, targetType: 'domain', targetId: Number(row.id), targetName: row.name, summary: `旧版域名快捷登录 ${row.name}${readonly ? '（只读）' : ''}` });
    reply.header('Cache-Control', 'no-store');
    reply.header(
      'Content-Security-Policy',
      `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'nonce-${nonce}'; connect-src 'self'; worker-src 'self' blob:`,
    );
    return reply.type('text/html; charset=utf-8').send(`<!doctype html><html><head><meta charset="utf-8"><title>正在登录</title></head><body><script nonce="${nonce}">localStorage.setItem('dnsmgr_token', ${js(session)});localStorage.setItem('dnsmgr_user', ${js(user)});history.replaceState(null,'',${js(target)});location.replace(${js(target)});</script>正在登录…</body></html>`);
  });

  // 接受邀请：凭一次性链接设置用户名与密码，建号后立即可登录。
  // 公开接口，不要求登录；但按 IP 限流，token 只存哈希、单次使用、72 小时过期。
  app.post('/api/auth/accept-invite', async (req: any) => {
    const b = req.body || {};
    const token = String(b.token ?? '').trim();
    const username = String(b.username ?? '').trim();
    const password = String(b.password ?? '');
    if (!token) return { code: -1, msg: '邀请链接无效或已使用' };
    if (!(await hitRateLimitDistributed(`invite:accept:${req.ip || 'unknown'}`, 10, 10 * 60_000))) {
      return { code: -1, msg: '尝试过于频繁，请稍后再试' };
    }
    const hash = createHash('sha256').update(token).digest('hex');
    const inv: any = await queryOne(`SELECT * FROM ${table('user_invite')} WHERE token_hash = ? LIMIT 1`, [hash]);
    if (!inv || Number(inv.status) !== 0) return { code: -1, msg: '邀请链接无效或已使用' };
    if (!inv.expires_at || String(inv.expires_at) <= fmtDateTime(new Date())) {
      return { code: -1, msg: '邀请链接已过期，请联系管理员重新邀请' };
    }
    if (!username || username.length > 64) return { code: -1, msg: '用户名不能为空且不超过 64 位' };
    if (password.length < 8) return { code: -1, msg: '密码长度至少为 8 位' };
    const role = ['owner', 'ops', 'viewer'].includes(String(inv.role)) ? String(inv.role) : 'viewer';
    if (role === 'owner') {
      // 邀请超级管理员时再核一次邀请人仍然有效：避免被降级/停用的管理员留下提权邀请
      const inviter: any = await queryOne(`SELECT is_super, level, status FROM ${table('user')} WHERE id = ?`, [Number(inv.invited_by || 0)]);
      if (!inviter || Number(inviter.is_super) !== 1 || Number(inviter.status) !== 1) {
        return { code: -1, msg: '邀请已失效：邀请人已无权限' };
      }
    }
    const dupName = await queryOne(`SELECT id FROM ${table('user')} WHERE username = ? LIMIT 1`, [username]);
    if (dupName) return { code: -1, msg: '用户名已存在' };
    const dupEmail = await queryOne(`SELECT id FROM ${table('user')} WHERE LOWER(email) = ? LIMIT 1`, [String(inv.email || '').toLowerCase()]);
    if (dupEmail) return { code: -1, msg: '该邮箱已存在账号，请直接登录' };
    const hashPwd = await bcrypt.hash(password, 10);
    const level = role === 'viewer' ? 1 : 2;
    const superFlag = role === 'owner' ? 1 : 0;
    let uid = 0;
    try {
      uid = await withTransaction(async (q) => {
        const ins: any = await q(
          `INSERT INTO ${table('user')} (username, password, is_api, apikey, level, regtime, status, email, is_super)
           VALUES (?, ?, 0, '', ?, NOW(), 1, ?, ?)`,
          [username, hashPwd, level, String(inv.email || ''), superFlag],
        );
        const newId = Number(ins?.insertId || 0);
        const upd: any = await q(
          `UPDATE ${table('user_invite')} SET status = 1, accepted_uid = ?, accepted_at = ? WHERE id = ? AND status = 0`,
          [newId, fmtDateTime(new Date()), Number(inv.id)],
        );
        if (!Number(upd?.affectedRows)) throw new Error('INVITE_USED');
        return newId;
      });
    } catch (e: any) {
      if (isDuplicateError(e)) return { code: -1, msg: '用户名或邮箱已被使用' };
      if (e?.message === 'INVITE_USED') return { code: -1, msg: '邀请链接已被使用' };
      throw e;
    }
    audit(req, {
      uid,
      username,
      module: 'auth',
      action: 'auth.invite.accept',
      targetType: 'user',
      targetId: uid,
      targetName: username,
      summary: `接受邀请并创建账号：${username}（${role}）`,
      detail: { invite_id: Number(inv.id), email: String(inv.email || ''), role },
    });
    return { code: 0, msg: '账号已创建，请登录' };
  });

  app.get('/api/auth/me', { preHandler: (app as any).authenticate }, async (req: any) => {
    if (req.user?.auth_type === 'legacy_domain') {
      return {
        code: 0,
        data: {
          id: 0,
          username: String(req.user.username || ''),
          level: 1,
          totp_open: 0,
          stat_cache: 0,
          is_super: 0,
          lang: '',
          legacy_domain: String(req.user.legacy_domain || ''),
        },
      };
    }
    const user = await findUserById(req.user.uid);
    if (!user) return { code: -1, msg: '用户不存在' };
    return { code: 0, data: publicUser(user) };
  });
}
