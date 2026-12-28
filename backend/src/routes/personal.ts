// 个人设置：偏好、安全页、我的会话、改密码。
//
// 这些接口服务同一件事——「我自己的账号」，不涉及别人，也不需要管理员权限。
// 放在 account.ts 里会混进「账户管理」那个按管理员视角查别人资产的路由里，
// 读代码时容易误判权限：这里每个接口的 uid 都只能来自 req.user。

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { query, table } from '../db.js';
import { findUserById, verifyPassword } from '../auth.js';
import { nowStr } from '../lib/audit/store.js';
import { audit } from '../lib/audit/context.js';
import { readPrefs, savePrefs, DEFAULTS } from '../lib/prefs/store.js';
import { buildAccountSecurity } from '../lib/account/security.js';
import { invalidateAuthUser } from '../lib/auth/userCache.js';
import { hitRateLimitDistributed } from '../lib/rateLimit.js';
import { readStatus, regenerate, revokeAll, CODE_COUNT } from '../lib/auth/recovery.js';
import {
  list as listDevices,
  revoke as revokeDevice,
  revokeAll as revokeAllDevices,
  readDeviceCookie,
  clearDeviceCookie,
} from '../lib/auth/devices.js';
import { clearVaultSession } from '../lib/vault/session.js';
import {
  openSession,
  closeSessionById,
  closeUserSessions,
  listSessions,
  pruneSessions,
} from '../lib/auth/sessions.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });

/**
 * 账号接管级动作（改密、踢会话）不接受 API Key。
 *
 * 一把泄露的 Key 如果既能改密又能踢掉所有会话，那把 Key 就等于永久账号所有权：
 * 攻击者先用它锁住真主人，再慢慢读数据。用户管理里对「重置他人密码」已有同样的限制，
 * 这里只是把同一条原则放到「我自己的账号」上。
 * 读接口（会话列表）不挡：能看到才有意义。
 */
function apiKeyBlocked(req: any): string {
  if (String(req.user?.auth_type || '') === 'api_key') {
    return '该操作只支持登录会话，请用账号密码登录后再试';
  }
  return '';
}

const MIN_PWD = 10;
const MAX_PWD = 128;

/** 从刚签出的令牌里取 exp，别在这里再按 TTL 推一遍 */
function expOfToken(app: any, token: string): Date | undefined {
  try {
    const exp = Number(app?.jwt?.decode?.(token)?.exp || 0);
    return exp > 0 ? new Date(exp * 1000) : undefined;
  } catch {
    return undefined;
  }
}

export default async function personalRoutes(app: FastifyInstance) {
  const auth = authenticate(app);

  /**
   * 读偏好。没存过就返回默认值，不写库——读接口产生写，是后面排查
   * 「谁改了我的设置」时最麻烦的一类噪音。
   */
  app.get('/api/preferences', auth, async (req: any) => {
    const r = await readPrefs(Number(req.user?.uid || 0));
    return { code: 0, data: { prefs: r.prefs, savedAt: r.savedAt, stored: r.stored, defaults: DEFAULTS } };
  });

  app.post('/api/preferences/save', auth, async (req: any, reply: any) => {
    const uid = Number(req.user?.uid || 0);
    if (!uid) return reply.code(401).send({ code: -1, msg: '未登录' });

    let out: { prefs: any; changed: string[] };
    try {
      out = await savePrefs(uid, req.body?.prefs);
    } catch (e: any) {
      return { code: -1, msg: e?.message || '保存失败' };
    }

    /* 只记真正变了的字段。审计里写「偏好已保存」等于没写——
       半年后有人问「谁把默认落地页改成任务页的」，那行记录要能答上来。

       这里不走 audit() + hook 的异步队列，而是自己同步插一条：
       前端要把审计编号显示在「已保存」的提示里，队列拿不到 insertId。
       插完把 hook 关掉，避免写第二遍。 */
    let auditId = 0;
    if (out.changed.length) {
      (req as any).audit = { skip: true };
      try {
        const r: any = await query(
          `INSERT INTO ${table('audit_log')}
             (uid, username, auth_type, module, action, method, path, route, target_type, target_id, target_name,
              summary, detail, changes, result, status, ip, ua, cost_ms, addtime)
           VALUES (?, ?, ?, 'account', 'account.preferences.save', ?, '/api/preferences/save', '/api/preferences/save',
                   'user', ?, ?, ?, NULL, ?, 1, 200, ?, ?, 0, ?)`,
          [
            uid,
            String(req.user?.username || ''),
            String(req.user?.auth_type || 'session'),
            String(req.method || 'POST'),
            String(uid),
            String(req.user?.username || ''),
            `修改个人偏好：${out.changed.join('、')}`,
            JSON.stringify(out.changed.map((k) => ({ field: k, to: String((out.prefs as any)[k]) }))),
            String(req.ip || '').slice(0, 64),
            String(req.headers?.['user-agent'] || '').slice(0, 255),
            nowStr(),
          ],
        );
        auditId = Number(r?.insertId || 0);
      } catch {
        /* 审计写不进去不该让保存失败：偏好已经落库了，这一条只是记录 */
      }
    }
    return { code: 0, data: { prefs: out.prefs, changed: out.changed, auditId } };
  });

  app.get('/api/account/security', auth, async (req: any, reply: any) => {
    // 带上 cookie 里的设备令牌：安全页要据此标出「手上这台」，否则用户不知道撤哪台
    const data = await buildAccountSecurity({ ...req.user, device_token: readDeviceCookie(req) });
    if (!data) return reply.code(404).send({ code: -1, msg: '账号不存在' });
    return { code: 0, data };
  });

  /** 活跃会话。安全页从 /account/security 一起拿到，这个接口给后续独立页面用 */
  app.get('/api/account/sessions', auth, async (req: any) => {
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const sessions = await listSessions(uid, String(req.user?.jti || ''));
    return { code: 0, data: { sessions, current: String(req.user?.jti || '') } };
  });

  /**
   * 退出一个会话。
   *
   * 只认 uid + 自增 id：别人的会话 id 即使猜到也撤不掉。
   * 当前会话挡在这里——它等于「退出登录」，走 /auth/logout 才能同时清保险库钥匙。
   */
  app.post('/api/account/sessions/:id/revoke', auth, async (req: any) => {
    const blocked = apiKeyBlocked(req);
    if (blocked) return { code: -1, msg: blocked };
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const r = await closeSessionById(
      Number(req.params?.id),
      uid,
      String(req.user?.jti || ''),
      'self',
    );
    if (!r.ok) return { code: -1, msg: r.msg };
    audit(req, {
      module: 'account',
      action: 'account.session.revoke',
      targetType: 'session',
      targetId: Number(req.params?.id),
      summary: '退出一个登录会话',
    });
    return { code: 0, msg: r.msg, data: { sid: r.sid || '' } };
  });

  /**
   * 退出其他所有会话。
   *
   * 返回真正撤掉的条数：表里没有的旧令牌撤不掉（本版之前签发的都不在表里），
   * 这种时候不能报「全部退出成功」。前端按 removed 说话。
   */
  app.post('/api/account/sessions/revoke-others', auth, async (req: any) => {
    const blocked = apiKeyBlocked(req);
    if (blocked) return { code: -1, msg: blocked };
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const jti = String(req.user?.jti || '');
    const removed = await closeUserSessions(uid, 'others', jti);
    await pruneSessions();
    if (removed > 0) {
      audit(req, {
        module: 'account',
        action: 'account.session.revoke-others',
        targetType: 'user',
        targetId: uid,
        summary: `退出其他 ${removed} 个会话`,
        detail: { removed },
      });
    }
    return { code: 0, msg: removed ? `已退出 ${removed} 个会话` : '没有其他会话', data: { removed } };
  });

  /**
   * 可信设备列表。
   *
   * 「当前」这一台靠 cookie 认：列表里标出来，用户才知道撤哪一台不会把自己踢掉。
   * 撤销自己那台是允许的——代价只是下次登录要输动态码，不是掉线。
   */
  app.get('/api/account/devices', auth, async (req: any) => {
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const devices = await listDevices(uid, readDeviceCookie(req));
    return { code: 0, data: { devices } };
  });

  app.delete('/api/account/devices/:id', auth, async (req: any, reply: any) => {
    const blocked = apiKeyBlocked(req);
    if (blocked) return { code: -1, msg: blocked };
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const r = await revokeDevice(uid, Number(req.params?.id), readDeviceCookie(req));
    if (!r.ok) return { code: -1, msg: r.msg };
    // 撤的是手上这台，就把 cookie 一起清掉，否则它还会被继续带着发上来
    if (r.isCurrent) clearDeviceCookie(reply);
    audit(req, {
      module: 'account',
      action: 'account.device.revoke',
      targetType: 'device',
      targetId: Number(req.params?.id),
      summary: r.isCurrent ? '撤销当前设备的信任（下次登录要输动态码）' : '撤销一台可信设备',
    });
    return { code: 0, msg: r.msg, data: { current: r.isCurrent } };
  });

  app.delete('/api/account/devices', auth, async (req: any, reply: any) => {
    const blocked = apiKeyBlocked(req);
    if (blocked) return { code: -1, msg: blocked };
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const n = await revokeAllDevices(uid);
    clearDeviceCookie(reply);
    if (n > 0) {
      audit(req, {
        module: 'account',
        action: 'account.device.revoke-all',
        targetType: 'user',
        targetId: uid,
        summary: `撤销全部可信设备（${n} 台）`,
      });
    }
    return { code: 0, msg: n ? `已撤销 ${n} 台设备的信任` : '没有可撤销的设备', data: { removed: n } };
  });

  /** 恢复码状态：只看得到「有几条、用了几条」，看不到码本身——库里只有哈希 */
  app.get('/api/account/recovery-codes', auth, async (req: any) => {
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const { status, items } = await readStatus(uid);
    return { code: 0, data: { ...status, items } };
  });

  /**
   * 生成一批新的恢复码。明文只在这一刻返回一次，库里存的是 sha256。
   *
   * API Key 不能做：恢复码是「绕过动态码登录」的长期凭据，
   * 一把泄露的 Key 若能生成它，就等于给自己装了一道永久后门。
   */
  app.post('/api/account/recovery-codes', auth, async (req: any) => {
    const blocked = apiKeyBlocked(req);
    if (blocked) return { code: -1, msg: blocked };
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const user = await findUserById(uid);
    if (!user) return { code: -1, msg: '账号不存在' };
    // 没开二次验证时，登录流程根本不会走到「输入恢复码」这一步，生成了也是废纸
    if (Number(user.totp_open) !== 1) return { code: -1, msg: '请先开启二次验证，再生成恢复码' };

    const codes = await regenerate(uid);
    audit(req, {
      module: 'account',
      action: 'account.recovery.regenerate',
      targetType: 'user',
      targetId: uid,
      targetName: String(user.username || ''),
      summary: `重新生成 ${CODE_COUNT} 个恢复码，旧码全部作废`,
    });
    return { code: 0, msg: '已生成新的恢复码', data: { codes, count: codes.length } };
  });

  /** 全部作废：设备丢了、码截图外泄时用。与「重新生成」的区别是不产生新码 */
  app.delete('/api/account/recovery-codes', auth, async (req: any) => {
    const blocked = apiKeyBlocked(req);
    if (blocked) return { code: -1, msg: blocked };
    const uid = Number(req.user?.uid || 0);
    if (!uid) return { code: -1, msg: '未登录' };
    const removed = await revokeAll(uid);
    audit(req, {
      module: 'account',
      action: 'account.recovery.revoke',
      targetType: 'user',
      targetId: uid,
      summary: `作废全部恢复码（${removed} 条未使用）`,
    });
    return { code: 0, msg: removed ? `已作废 ${removed} 条` : '没有可作废的恢复码', data: { removed } };
  });

  /**
   * 改密码。
   *
   * 顺序很重要：先验旧密码，再改库，最后换令牌。
   * 改完必须给当前请求补发令牌——token_version 自增会让手里这张立刻失效，
   * 不补发的话用户点完「保存」下一次翻页就被踢回登录页，看起来像改失败了。
   *
   * 其他会话不保留：改密的常见起因就是「密码可能泄露了」，
   * 留着旧会话等于没改。所以这里全撤（含当前），再单独为当前签一张新的。
   */
  app.post('/api/account/password', auth, async (req: any, reply: any) => {
    const blocked = apiKeyBlocked(req);
    if (blocked) return { code: -1, msg: blocked };
    const uid = Number(req.user?.uid || 0);
    if (!uid) return reply.code(401).send({ code: -1, msg: '未登录' });
    const cur = String(req.body?.cur ?? '');
    const next = String(req.body?.next ?? '');

    if (next.length < MIN_PWD) return { code: -1, msg: `新密码至少 ${MIN_PWD} 位` };
    if (next.length > MAX_PWD) return { code: -1, msg: `新密码不能超过 ${MAX_PWD} 位` };
    if (next === cur) return { code: -1, msg: '新密码不能与当前密码相同' };
    if (!cur) return { code: -1, msg: '请输入当前密码' };
    if (!(await hitRateLimitDistributed(`account:password:${uid}`, 10, 15 * 60_000))) {
      return reply.code(429).send({ code: -1, msg: '密码校验过于频繁，请稍后再试' });
    }

    const user = await findUserById(uid);
    if (!user) return reply.code(404).send({ code: -1, msg: '账号不存在' });
    if (!(await verifyPassword(String(user.password || ''), cur))) {
      audit(req, {
        module: 'account',
        action: 'account.password.change',
        targetType: 'user',
        targetId: uid,
        targetName: String(user.username || ''),
        summary: '修改密码失败：当前密码不正确',
        detail: { reason: 'bad_current_password' },
      });
      return { code: -1, msg: '当前密码不正确' };
    }

    const hash = await bcrypt.hash(next, 10);
    await query(
      `UPDATE ${table('user')} SET password = ?, token_version = token_version + 1 WHERE id = ?`,
      [hash, uid],
    );
    invalidateAuthUser(uid);

    // 所有旧会话下线（含当前这张），原因记 'password'，安全页能看出「是被改密踢掉的」
    await closeUserSessions(uid, 'password');
    // 可信设备一并作废：改密的常见起因是「密码泄露」，而信任票能让持有者跳过动态码——
    // 留着一张，等于把改密的效果削掉一半
    await revokeAllDevices(uid);
    clearDeviceCookie(reply);
    clearVaultSession(uid);

    const jti = randomUUID();
    const token = (app as any).jwt.sign({
      uid,
      username: user.username,
      level: Number(user.level),
      totp_open: Number(user.totp_open),
      token_version: Number(user.token_version || 0) + 1,
      type: 'session',
      jti,
    });
    await openSession({
      sid: jti,
      uid,
      ip: String(req.ip || ''),
      ua: String(req.headers?.['user-agent'] || ''),
      expireAt: expOfToken(app, token),
    });
    // 改密会一次撤掉这个账号的全部旧会话，正好是清理过期行的时候（内部每小时一次）
    await pruneSessions();

    audit(req, {
      module: 'account',
      action: 'account.password.change',
      targetType: 'user',
      targetId: uid,
      targetName: String(user.username || ''),
      summary: '修改登录密码，其他会话已全部下线',
    });
    return { code: 0, msg: '密码已修改', data: { token } };
  });
}
