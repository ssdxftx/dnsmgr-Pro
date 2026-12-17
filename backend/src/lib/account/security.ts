// 「我的安全设置」的数据。
//
// 这一页只回答一个问题：我这个账号现在安全吗。
// 所以每一项都要能追溯到一条真实记录，不能有三类东西：
//   · 算不出来的（密码强度——密码是 bcrypt 哈希，服务端连长度都不知道）
//   · 没存过的（受信设备、恢复码——库里没有表）
//   · 没接入的（SSO）
// 后两类返回空数组 / 明确的 unavailable，第三类如实说未接入。
//
// 能现算的只有两项，而且口径不同：
//   · 登录历史——audit_log 里 auth.login 的每条记录，带 IP、UA、结果
//   · 活跃会话——user_session 表，一次登录一行，登出/撤销后不再出现
// 两者别混着用：会话表答「现在有几台还登着」，历史答「过去发生过什么」。
// 「现在有几台」不能从历史推——退出登录不会写一条新的登录审计。

import { query, table } from '../../db.js';
import { checkLevel } from '../../auth.js';
import { uaInfo } from '../auth/ua.js';
import { listSessions } from '../auth/sessions.js';
import { readStatus } from '../auth/recovery.js';
import { list as listDevices } from '../auth/devices.js';

const pad2 = (n: number) => String(n).padStart(2, '0');

function stamp(v: any): string {
  if (!v) return '';
  const s = String(v);
  if (s.length >= 16) return s.slice(0, 16);
  return s;
}

/** 头像底色：同一个用户名永远同一个色，前端不用自己算 */
function hueOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

function roleOf(user: any): string {
  if (checkLevel(user, 2)) return '管理员';
  if (checkLevel(user, 1)) return '运维';
  return '只读';
}

export interface LoginEvent {
  id: number;
  at: string;
  ok: boolean;
  method: 'password' | 'totp' | 'sso';
  city: string;
  ip: string;
  browser: string;
  note?: string;
}

export async function buildAccountSecurity(user: any) {
  const uid = Number(user?.uid || 0);
  const rows = await query<any>(
    `SELECT id, username, email, level, is_super, regtime, lasttime, totp_open, totp_secret
       FROM ${table('user')} WHERE id = ?`,
    [uid],
  ).catch(() => []);
  const me = rows[0];
  if (!me) return null;

  const username = String(me.username || '');

  /* 登录历史：成功的按 uid 找，失败的按用户名找——
     别人拿我的用户名试密码，那条记录的 uid 是 0，但它恰恰是这一页最该看到的东西。 */
  let logs: any[] = [];
  try {
    logs = await query<any>(
      `SELECT id, addtime, result, ip, ua, summary, detail
         FROM ${table('audit_log')}
        WHERE module = 'auth' AND action = 'auth.login' AND (uid = ? OR target_name = ?)
        ORDER BY id DESC LIMIT 30`,
      [uid, username],
    );
  } catch {
    logs = [];
  }

  const history: LoginEvent[] = logs.map((l) => {
    const { browser } = uaInfo(String(l.ua || ''));
    let method: LoginEvent['method'] = 'password';
    const summary = String(l.summary || '');
    if (/TOTP|动态码|二次验证/.test(summary)) method = 'totp';
    return {
      id: Number(l.id),
      at: stamp(l.addtime),
      ok: Number(l.result) === 1,
      method,
      // 城市要么来自 GeoIP 要么来自用户自己标注，两个都没有。写「—」而不是编一个
      city: '',
      ip: String(l.ip || ''),
      browser,
      note: Number(l.result) === 1 ? '' : summary.replace(/^登录失败[:：]?/, '').slice(0, 60),
    };
  });

  const lastOk = logs.find((l) => Number(l.result) === 1);

  const totpEnabled = Number(me.totp_open) === 1 && !!String(me.totp_secret || '').trim();
  /* 恢复码：只有开了二次验证才有意义——没开 TOTP 时登录流程不会问第二个问题，
     发出去的码也没有地方可以用。 */
  const recovery = Number(me.totp_open) === 1 ? await readStatus(uid) : { status: null, items: [] };

  return {
    profile: {
      name: String(me.username || ''),
      username,
      email: String(me.email || ''),
      role: roleOf(me),
      // 库里没有部门这一栏。给空字符串，前端显示「未填写」，不编一个「基础架构组」
      dept: '',
      joinedAt: stamp(me.regtime).slice(0, 10),
      lastLoginAt: lastOk ? stamp(lastOk.addtime) : stamp(me.lasttime),
      lastLoginIp: lastOk ? String(lastOk.ip || '') : '',
      hue: hueOf(username),
    },
    totp: {
      enabled: totpEnabled,
      // 绑定时间没有单独存。总不能用「密钥写入时间」冒充——那列不存在
      boundAt: '',
      app: totpEnabled ? 'TOTP' : '',
      device: '',
      lastUsedAt: '',
    },
    /* 恢复码只回「第几条、用没用过」，不回码本身：库里存的是哈希，前端也没有可显示的东西。
       返回空数组而不是省略字段——前端是浅合并，省略会保留上一版的内置示例。
       这里顺手把上一个版本内置的那 10 个假码彻底挤掉。 */
    codes: recovery.items,
    recovery: recovery.status,
    // 可信设备：一张 cookie 一行的记录。current 靠 cookie 认出「手上这台」，
    // 用户才知道撤哪一台不会把自己踢掉。
    devices: await listDevices(uid, String(user?.device_token || '')),
    // 会话从 user_session 表读：jti 是当前请求的这一个，前端据此标「当前」
    sessions: await listSessions(uid, String(user?.jti || '')),
    history,
    sso: {
      enabled: false,
      provider: '',
      note: '还没有接入单点登录，这一项没有数据来源',
    },
    /** 这一页哪些块是空的、为什么空。前端据此显示说明，而不是画一排「0」 */
    unavailable: {
      // 密码以 bcrypt 哈希存储，服务端无法知道长度、字典命中、是否泄露
      password: '密码以哈希存储，服务端看不到强度；泄露检测需要外部服务',
      // 只在真的没有的时候才说明。已经有码还挂一句「要先生成」，
      // 等于页面上同时出现「剩 8 条」和「还没有生成」两种说法。
      ...(recovery.items.length ? {} : { codes: '恢复码要先生成：生成后只显示一次，库里只留哈希' }),
      ...(Number(me.totp_open) === 1 ? {} : { recovery: '恢复码需要先开启二次验证：没开时登录不会问第二个问题' }),
      ...(Number(me.totp_open) === 1 ? {} : { devices: '可信设备需要先开启二次验证：没开时登录不会问第二个问题' }),
      totpBoundAt: '二次验证的绑定时间没有单独记录',
      city: '没有 GeoIP 库，登录地只能留空',
    },
  };
}
