import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { query, queryOne, table, withTransaction, isDuplicateError } from '../db.js';
import { checkLevel, invalidateUserPermissions } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { diffFields } from '../lib/audit/mask.js';
import { hasOwn, clampLimit, clampOffset, escapeLike, fmtDateTime } from '../lib/util.js';
import { SECRET_MASK } from '../lib/secret.js';
import { purgeUserData } from '../lib/users/purge.js';
import { requireLoginPassword } from '../lib/reauth.js';
import { closeUserSessions } from '../lib/auth/sessions.js';
import { revokeAll as revokeAllDevices } from '../lib/auth/devices.js';
import { clearVaultSession } from '../lib/vault/session.js';
import { invalidateAuthUser } from '../lib/auth/userCache.js';
import { invalidateCdnPermissions } from '../lib/cdn/access.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });

function isNullOrEmpty(v: any): boolean {
  return v === null || v === undefined || v === '';
}

interface PermItem {
  domain: string;
  sub: string | null;
  readonly: number;
  expiretime: string | null;
  aid?: number;
  domainId?: number;
}

interface CdnPermItem {
  aid: number;
  domain: string;
  include_sub: number;
  readonly: number;
  expiretime: string | null;
}

function normalizePermission(input: any[]): PermItem[] {
  const out: PermItem[] = [];
  for (const item of input || []) {
    // 单用户最多 500 条授权：防止超大数组拼出超长多值 INSERT 或触发 SQL 参数上限
    if (out.length >= 500) break;
    if (typeof item === 'string') {
      const domain = String(item).trim().toLowerCase().replace(/\.$/, '').slice(0, 253);
      if (!domain) continue;
      out.push({ domain, sub: null, readonly: 0, expiretime: null, aid: 0, domainId: 0 });
    } else if (item && typeof item === 'object' && item.domain) {
      const domain = String(item.domain).trim().toLowerCase().replace(/\.$/, '').slice(0, 253);
      if (!domain) continue;
      out.push({
        domain,
        sub: item.sub ? String(item.sub).trim().toLowerCase().replace(/\.+$/, '').slice(0, 253) : null,
        readonly: Number(item.readonly || 0),
        expiretime: item.expiretime ? String(item.expiretime).slice(0, 32) : null,
        aid: Math.max(0, Math.trunc(Number(item.aid || 0)) || 0),
        domainId: Math.max(0, Math.trunc(Number(item.domain_id ?? item.domainId ?? 0)) || 0),
      });
    }
  }
  return out;
}

function normalizeCdnPermission(input: any[]): CdnPermItem[] {
  const out: CdnPermItem[] = [];
  const seen = new Set<string>();
  for (const item of input || []) {
    if (out.length >= 500) break;
    if (!item) continue;
    const rawDomain = typeof item === 'string' ? item : item.domain;
    let domain = String(rawDomain ?? '').trim().toLowerCase().replace(/^\.+/, '').replace(/\.+$/, '');
    let includeSub = typeof item === 'string' ? 1 : Number(item.include_sub ?? 1) === 1 ? 1 : 0;
    if (domain.startsWith('*.')) {
      domain = domain.slice(2);
      includeSub = 1;
    }
    if (!domain) throw new Error('CDN 授权域名不能为空');
    if (domain.length > 253) throw new Error('CDN 授权域名长度不能超过 253 个字符');
    if (!/^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/.test(domain)) throw new Error(`CDN 授权域名格式不正确：${domain}`);
    const aid = Math.max(0, Math.trunc(Number(typeof item === 'string' ? 0 : item.aid || 0)) || 0);
    const key = `${aid}|${domain}|${includeSub}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      aid,
      domain,
      include_sub: includeSub,
      readonly: typeof item === 'string' ? 0 : Number(item.readonly) === 1 ? 1 : 0,
      expiretime:
        typeof item === 'string' || !item.expiretime ? null : String(item.expiretime).slice(0, 32),
    });
  }
  return out;
}

async function applyPermissions(q: any, uid: number, input: any[]) {
  await q(`DELETE FROM ${table('permission')} WHERE uid = ?`, [uid]);
  const list = normalizePermission(input);
  // 权限按域名名保存；若该域名在库中只属于一个账户，自动绑定 aid/domain_id，
  // 避免同名域名跨账户互相授权。存在多个同名域名时保留 0（通配）以兼容旧行为。
  for (const p of list) {
    if (Number(p.aid) > 0 || Number(p.domainId) > 0) continue;
    const rows: any[] = await q(
      `SELECT id, aid FROM ${table('domain')} WHERE LOWER(name) = LOWER(?) LIMIT 2`,
      [p.domain],
    );
    if (rows.length === 1) {
      p.domainId = Number(rows[0].id || 0);
      p.aid = Number(rows[0].aid || 0);
    }
  }
  if (list.length) {
    // 多值 INSERT 替代逐条插入
    const values = list.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
    const params = list.flatMap((p: any) => [uid, p.domain, p.sub, p.readonly, p.expiretime, p.aid || 0, p.domainId || 0]);
    await q(`INSERT INTO ${table('permission')} (uid, domain, sub, readonly, expiretime, aid, domain_id) VALUES ${values}`, params);
  }
}

async function applyCdnPermissions(q: any, uid: number, input: any[]) {
  await q(`DELETE FROM ${table('cdn_permission')} WHERE uid = ?`, [uid]);
  const list = normalizeCdnPermission(input);
  if (list.length) {
    const values = list.map(() => '(?, ?, ?, ?, ?, ?, NOW())').join(', ');
    const params = list.flatMap((p) => [uid, p.aid, p.domain, p.include_sub, p.readonly, p.expiretime]);
    await q(
      `INSERT INTO ${table('cdn_permission')} (uid, aid, domain, include_sub, readonly, expiretime, addtime) VALUES ${values}`,
      params,
    );
  }
}

async function savePermissions(uid: number, input: any[]) {
  await withTransaction(async (q) => {
    await applyPermissions(q, uid, input);
  });
  invalidateUserPermissions(uid);
}

async function saveUserPermissions(uid: number, dnsInput: any[] | null, cdnInput: any[] | null) {
  await withTransaction(async (q) => {
    if (dnsInput !== null) await applyPermissions(q, uid, dnsInput);
    if (cdnInput !== null) await applyCdnPermissions(q, uid, cdnInput);
  });
  if (dnsInput !== null) invalidateUserPermissions(uid);
  if (cdnInput !== null) invalidateCdnPermissions(uid);
}

// 超级管理员（安装服务时创建）受保护：任何其他管理员都不得修改其任何资料；
// 仅超级管理员本人可编辑自身（但仍受「不可自我降级/禁用」约束）。
function superBlocked(req: any, target: { id: number; is_super?: any }): string | null {
  if (Number(target.is_super) === 1 && Number(req.user.uid) !== Number(target.id)) {
    return '超级管理员不可被其他管理员修改';
  }
  return null;
}

function isSuper(req: any): boolean {
  return Number(req.user.is_super) === 1;
}

/** level>=2 为管理员；其中 is_super=1 是超级管理员。页面沿用 owner/ops/viewer 三个角色键。 */
function roleKeyOf(level: number, isSuperFlag: number): 'owner' | 'ops' | 'viewer' {
  if (Number(level) <= 1) return 'viewer';
  return Number(isSuperFlag) === 1 ? 'owner' : 'ops';
}

function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const USER_ROLE_META = [
  { key: 'owner', name: '超级管理员', desc: '全部权限，含成员、系统参数与超级管理员账号管理', tone: 'violet' },
  { key: 'ops', name: '管理员', desc: '可管理域名、证书、部署、凭据与普通成员，不能管理超级管理员', tone: 'ok' },
  { key: 'viewer', name: '普通用户', desc: '按域名授权范围访问；授权内可读写，只读授权只能查看', tone: 'neutral' },
];

// 权限矩阵描述的是后端真实判权口径：grant 表示按域名授权决定，而不是固定只读
const USER_MATRIX = [
  {
    group: '域名与解析',
    items: [
      { label: '查看域名与记录', owner: 'yes', ops: 'yes', viewer: 'grant' },
      { label: '新增 / 修改 / 删除记录', owner: 'yes', ops: 'yes', viewer: 'grant' },
      { label: '批量导入 / 导出', owner: 'yes', ops: 'yes', viewer: 'grant' },
    ],
  },
  {
    group: '证书与部署',
    items: [
      { label: '查看证书与部署任务', owner: 'yes', ops: 'yes', viewer: 'grant' },
      { label: '申请 / 续签 / 吊销证书', owner: 'yes', ops: 'yes', viewer: 'grant' },
      { label: '执行部署与轮换凭据', owner: 'yes', ops: 'yes', viewer: 'grant' },
    ],
  },
  {
    group: '系统',
    items: [
      { label: '管理普通成员', owner: 'yes', ops: 'yes', viewer: 'no' },
      { label: '管理管理员与超级管理员', owner: 'yes', ops: 'no', viewer: 'no' },
      { label: '查看审计日志', owner: 'yes', ops: 'yes', viewer: 'read' },
    ],
  },
];

async function revokeTargetCredentials(uid: number): Promise<void> {
  clearVaultSession(uid);
  await query(`UPDATE ${table('api_key')} SET active = 0, revoked_at = NOW() WHERE uid = ? AND active = 1`, [uid]);
  await query(`UPDATE ${table('user')} SET apikey = '', is_api = 0 WHERE id = ?`, [uid]);
}

// 用户管理写操作是账号接管级能力：API Key 是长期自动化凭据，不能用于创建/提升/封禁/删除账号。
// 否则一把带 users:write 的 Key 可在不知道登录密码、不经过 TOTP 的情况下铸造持久化管理员。
function apiKeyWriteBlocked(req: any): string | null {
  return String(req.user?.auth_type || '') === 'api_key'
    ? '该操作仅支持登录会话，请使用账号密码登录后再试'
    : null;
}

// 普通管理员不得管理其他管理员、也不得创建/提升管理员，避免管理员间互相降级或提权
function adminManageBlocked(req: any, target: { id: number; level?: any }, nextLevel?: number): string | null {
  if (isSuper(req)) return null;
  const targetLevel = Number(target.level || 0);
  if (Number(target.id) !== Number(req.user.uid) && targetLevel >= 2) {
    return '仅超级管理员可管理其他管理员';
  }
  if (nextLevel !== undefined && nextLevel >= 2 && Number(target.id) !== Number(req.user.uid)) {
    return '仅超级管理员可授予管理员权限';
  }
  return null;
}

export default async function userRoutes(app: FastifyInstance) {
  const auth = authenticate(app);

  // 域名列表（供权限选择，仅管理员）
  app.get('/api/user/domains', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const kw = String(req.query?.kw ?? '').trim();
    const where = kw ? " WHERE name LIKE ? ESCAPE '!'" : '';
    const params = kw ? ['%' + escapeLike(kw) + '%'] : [];
    const rows = await query(`SELECT name FROM ${table('domain')}${where} ORDER BY id DESC LIMIT 2000`, params);
    return { code: 0, data: rows.map((r: any) => r.name) };
  });

  // 用户列表
  app.get('/api/users', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const q = req.query || {};
    const kw = String(q.kw ?? '').trim();
    const offset = clampOffset(q.offset);
    const limit = clampLimit(q.limit);
    const sort = q.sortName || '';
    const orderDir = String(q.sortOrder || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    let where = '';
    const params: any[] = [];
    if (kw) {
      where = " WHERE (username LIKE ? ESCAPE '!' OR id LIKE ? ESCAPE '!')";
      params.push('%' + escapeLike(kw) + '%', '%' + escapeLike(kw) + '%');
    }

    const totalRow = await queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table('user')}${where}`, params);
    const total = totalRow?.c ?? 0;

    const allowedSort: Record<string, string> = { id: 'id', username: 'username', level: 'level', is_api: 'is_api', regtime: 'regtime', lasttime: 'lasttime', status: 'status' };
    const orderBy = hasOwn(allowedSort, sort) ? `${allowedSort[sort]} ${orderDir}` : 'id DESC';

    const list = await query(
      `SELECT id, username, is_api, level, regtime, lasttime, status, totp_open, stat_cache, is_super FROM ${table('user')}${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    return { code: 0, data: { total, list } };
  });

  // 用户与权限概览：页面要的成员、角色人数、权限矩阵与 KPI 一次给全。
  // 路径必须放在 /api/users/:id 之前（同前缀），否则 overview 会被当成 uid。
  app.get('/api/users/overview', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const t0 = Date.now();
    const rows: any[] = await query(
      `SELECT id, username, email, level, is_super, status, totp_open, lasttime, regtime, is_api
         FROM ${table('user')} ORDER BY id ASC LIMIT 2000`,
    );
    const now = new Date();
    const nowStr = fmtDateTime(now);
    const users = rows
      .filter((u) => Number(u.is_api || 0) !== 1)
      .map((u) => ({
        id: Number(u.id),
        username: String(u.username || ''),
        name: String(u.username || ''),
        email: String(u.email || ''),
        role: roleKeyOf(Number(u.level || 0), Number(u.is_super || 0)),
        status: Number(u.status || 0) ? 1 : 0,
        pending: false,
        twofa: Number(u.totp_open || 0) === 1,
        lastIp: '',
        client: '',
        regtime: String(u.regtime || ''),
        lasttime: String(u.lasttime || ''),
      }));
    const invites: any[] = await query(
      `SELECT id, email, role, created_at, expires_at FROM ${table('user_invite')}
        WHERE status = 0 AND expires_at > ? ORDER BY id DESC LIMIT 200`,
      [nowStr],
    );
    const pendingUsers = invites.map((inv) => {
      const email = String(inv.email || '');
      const local = email.split('@')[0] || email;
      return {
        id: -Number(inv.id),
        username: local,
        name: local,
        email,
        role: ['owner', 'ops', 'viewer'].includes(String(inv.role)) ? String(inv.role) : 'viewer',
        status: 0,
        pending: true,
        twofa: false,
        lastIp: '',
        client: '',
        regtime: String(inv.created_at || ''),
        lasttime: '',
      };
    });
    const members = users;
    const roles = USER_ROLE_META.map((r) => {
      const list = members.filter((u) => u.role === r.key);
      return { ...r, members: list.length, avatars: list.map((u) => u.name) };
    });
    const weekAgo = fmtDateTime(new Date(now.getTime() - 7 * 86400000));
    return {
      code: 0,
      data: {
        users: [...users, ...pendingUsers],
        roles,
        matrix: USER_MATRIX,
        me: Number(req.user.uid),
        kpi: {
          members: members.length,
          admins: members.filter((u) => u.role === 'owner' || u.role === 'ops').length,
          twofa: members.filter((u) => u.twofa).length,
          active7d: members.filter((u) => u.lasttime && String(u.lasttime) >= weekAgo).length,
          pending: pendingUsers.length,
          disabled: members.filter((u) => !u.status).length,
        },
        meta: { tookMs: Date.now() - t0 },
      },
    };
  });

  // 邀请用户：只发一次性链接，库里存 token 哈希；对方在 /accept-invite 设密码后才建号
  app.post('/api/users/invite', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const apiBlocked = apiKeyWriteBlocked(req);
    if (apiBlocked) return { code: -1, msg: apiBlocked };
    const b = req.body || {};
    const email = String(b.email ?? '').trim().toLowerCase();
    const role = ['owner', 'ops', 'viewer'].includes(String(b.role)) ? String(b.role) : 'viewer';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 128) {
      return { code: -1, msg: '邮箱格式不正确' };
    }
    if (role === 'owner' && !isSuper(req)) return { code: -1, msg: '仅超级管理员可邀请超级管理员' };
    // 邀请链接能创建可登录账号，与「新建用户」同级：必须重输当前登录密码
    const pwErr = await requireLoginPassword(
      Number(req.user.uid),
      b.confirm_password ?? b.login_password,
      req,
      'user.invite',
    );
    if (pwErr) return { code: -1, msg: pwErr };
    const used = await queryOne(`SELECT id FROM ${table('user')} WHERE LOWER(email) = ? LIMIT 1`, [email]);
    if (used) return { code: -1, msg: '该邮箱已在成员列表里' };
    const now = new Date();
    const pending: any = await queryOne(
      `SELECT id FROM ${table('user_invite')} WHERE LOWER(email) = ? AND status = 0 AND expires_at > ? LIMIT 1`,
      [email, fmtDateTime(now)],
    );
    if (pending) return { code: -1, msg: '该邮箱已有待接受的邀请' };
    const token = randomBytes(24).toString('base64url');
    const expires = new Date(now.getTime() + 72 * 3600 * 1000);
    await query(
      `INSERT INTO ${table('user_invite')} (email, role, token_hash, status, expires_at, invited_by, created_at)
       VALUES (?, ?, ?, 0, ?, ?, ?)`,
      [email, role, hashInviteToken(token), fmtDateTime(expires), Number(req.user.uid), fmtDateTime(now)],
    );
    const origin = String(req.headers.origin || '').replace(/\/+$/, '');
    const base = origin || `http://${req.headers.host || 'localhost:8082'}`;
    const link = `${base}/accept-invite?token=${token}`;
    audit(req, {
      targetType: 'user',
      targetName: email,
      summary: `邀请用户 ${email}（角色 ${role}）`,
      detail: { email, role, expires_at: fmtDateTime(expires) },
    });
    return { code: 0, msg: '邀请已发出', data: { email, role, link, expires: '72 小时' } };
  });

  // 获取单个用户 + 权限
  app.get('/api/users/:id', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const id = Number(req.params.id);
    const row = await queryOne(`SELECT id, username, is_api, apikey, level, status, totp_open, check_whole, stat_cache, is_super, email, remark FROM ${table('user')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '用户不存在' };
    const blocked = superBlocked(req, row as any);
    if (blocked) return { code: -1, msg: blocked };
    const perms = await query(`SELECT domain, sub, readonly, expiretime, aid, domain_id FROM ${table('permission')} WHERE uid = ?`, [id]);
    row.permission = perms.map((p: any) => ({
      domain: p.domain,
      sub: p.sub || null,
      readonly: Number(p.readonly || 0),
      expiretime: p.expiretime || null,
      aid: Number(p.aid || 0),
      domain_id: Number(p.domain_id || 0),
    }));
    const cdnPerms = await query(
      `SELECT aid, domain, include_sub, readonly, expiretime FROM ${table('cdn_permission')} WHERE uid = ? ORDER BY id ASC`,
      [id],
    );
    row.cdn_permission = cdnPerms.map((p: any) => ({
      aid: Number(p.aid || 0),
      domain: p.domain,
      include_sub: Number(p.include_sub) === 1 ? 1 : 0,
      readonly: Number(p.readonly || 0),
      expiretime: p.expiretime || null,
    }));
    // API 密钥不回发明文，以掩码返回；编辑保存时掩码值会被识别为「未修改」
    if (row.apikey) row.apikey = SECRET_MASK;
    return { code: 0, data: row };
  });

  // 添加用户
  app.post('/api/users', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const apiBlocked = apiKeyWriteBlocked(req);
    if (apiBlocked) return { code: -1, msg: apiBlocked };
    const b = req.body || {};
    const username = String(b.username ?? '').trim();
    const password = String(b.password ?? '');
    const isApi = Number(b.is_api) === 1 ? 1 : 0;
    const apikey = String(b.apikey ?? '').trim();
    const level = Number(b.level || 1);
    const checkWhole = Number(b.check_whole || 0);
    const permission = Array.isArray(b.permission) ? b.permission : [];
    const cdnPermissionInput = Array.isArray(b.cdn_permission) ? b.cdn_permission : [];

    if (!username || !password) return { code: -1, msg: '用户名或密码不能为空' };
    if (username.length > 64) return { code: -1, msg: '用户名长度不能超过 64 位' };
    if (password.length < 8) return { code: -1, msg: '密码长度至少为 8 位' };
    if (!Number.isFinite(level) || level < 1) return { code: -1, msg: '用户等级不合法' };
    if (level >= 2 && !isSuper(req)) return { code: -1, msg: '仅超级管理员可创建管理员账号' };
    if (isApi === 1 && !apikey) return { code: -1, msg: 'API密钥不能为空' };
    if (apikey.length > 256) return { code: -1, msg: 'API密钥长度不能超过 256 位' };
    if (isApi === 1 && await queryOne(`SELECT id FROM ${table('user')} WHERE apikey = ? LIMIT 1`, [apikey])) return { code: -1, msg: 'API密钥已被使用' };
    let cdnPermission: CdnPermItem[] = [];
    if (level === 1) {
      try {
        cdnPermission = normalizeCdnPermission(cdnPermissionInput);
      } catch (e: any) {
        return { code: -1, msg: e?.message || 'CDN 授权格式不正确' };
      }
    }
    // 创建账号会直接生成可登录凭据；即使只是带子域名权限的普通用户，也可能被用于
    // 在管理员改密/吊销会话后继续访问 DNS。所有创建请求都必须重输当前登录密码。
    // 新用户密码字段是 password，管理员自己的确认密码用 confirm_password，避免两者冲突。
    {
      const pwErr = await requireLoginPassword(
        Number(req.user.uid),
        b.confirm_password ?? b.login_password,
        req,
        'user.create',
      );
      if (pwErr) return { code: -1, msg: pwErr };
    }
    const exists = await queryOne(`SELECT id FROM ${table('user')} WHERE username = ?`, [username]);
    if (exists) return { code: -1, msg: '用户名已存在' };

    let uid: number;
    try {
      // 建号与授权必须同一事务：否则中途失败会留下「用户已建但没有任何权限」的半更新数据
      uid = await withTransaction(async (q) => {
        const ins: any = await q(
          `INSERT INTO ${table('user')} (username, password, is_api, apikey, level, check_whole, regtime, status) VALUES (?, ?, ?, ?, ?, ?, NOW(), 1)`,
          [username, await bcrypt.hash(password, 10), isApi, apikey, level, checkWhole]
        );
        const id = Number(ins?.insertId || 0);
        if (level === 1) {
          await applyPermissions(q, id, permission);
          await applyCdnPermissions(q, id, cdnPermission);
        }
        return id;
      });
    } catch (e: any) {
      if (isDuplicateError(e)) return { code: -1, msg: '用户名已存在' };
      throw e;
    }
    audit(req, {
      targetType: 'user',
      targetId: uid,
      targetName: username,
      summary: `新建用户 ${username}（等级 ${level}）`,
      detail: { username, level, isApi, checkWhole, dns_permissions: permission.length, cdn_permissions: cdnPermission.length },
    });
    return { code: 0, msg: '添加用户成功！' };
  });

  // 编辑用户
  app.put('/api/users/:id', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const apiBlocked = apiKeyWriteBlocked(req);
    if (apiBlocked) return { code: -1, msg: apiBlocked };
    const id = Number(req.params.id);
    const row: any = await queryOne(
      `SELECT id, is_super, level, username, status, email, remark, apikey, is_api, check_whole, stat_cache FROM ${table('user')} WHERE id = ?`,
      [id],
    );
    if (!row) return { code: -1, msg: '用户不存在' };
    const blocked = superBlocked(req, row as any);
    if (blocked) return { code: -1, msg: blocked };

    const b = req.body || {};
    // PUT 采用“显式字段才更新”的语义：未提交的字段沿用数据库原值，
    // 避免前端局部更新时把 is_api / apikey / level / 子域名授权静默清空。
    const username = b.username !== undefined && b.username !== null ? String(b.username).trim() : String(row.username || '');
    const isApi = b.is_api !== undefined ? (Number(b.is_api) === 1 ? 1 : 0) : (Number(row.is_api) === 1 ? 1 : 0);
    const apikeyProvided = b.apikey !== undefined && b.apikey !== null;
    const apikeyRaw = apikeyProvided ? String(b.apikey).trim() : '';
    let level = b.level !== undefined ? Number(b.level) : Number(row.level || 1);
    const repwd = b.repwd !== undefined && b.repwd !== null ? String(b.repwd) : '';
    const permissionProvided = Array.isArray(b.permission);
    const permission = permissionProvided ? b.permission : [];
    const cdnPermissionProvided = Array.isArray(b.cdn_permission);
    const cdnPermissionInput = cdnPermissionProvided ? b.cdn_permission : [];

    if (!username) return { code: -1, msg: '用户名不能为空' };
    if (username.length > 64) return { code: -1, msg: '用户名长度不能超过 64 位' };
    if (!Number.isFinite(level) || level < 1) return { code: -1, msg: '用户等级不合法' };
    const exists = await queryOne(`SELECT id FROM ${table('user')} WHERE username = ? AND id <> ?`, [username, id]);
    if (exists) return { code: -1, msg: '用户名已存在' };
    // 密码校验前置，避免主 UPDATE 已落库后才因密码不合规而报错，产生部分更新
    if (repwd && repwd.length < 8) return { code: -1, msg: '密码长度至少为 8 位' };
    // 当前登录账号不得被降级（含超级管理员本人），避免自锁
    if (id === req.user.uid && level < 2) level = 2;
    const levelBlocked = adminManageBlocked(req, row as any, level);
    if (levelBlocked) return { code: -1, msg: levelBlocked };
    // 等级变更等同于授予/收回管理员权限，必须重输当前登录密码。
    if (Number(level) !== Number(row.level)) {
      const pwErr = await requireLoginPassword(Number(req.user.uid), b.password, req, 'user.level');
      if (pwErr) return { code: -1, msg: pwErr };
    }

    let cdnPermission: CdnPermItem[] = [];
    if (level === 1 && cdnPermissionProvided) {
      try {
        cdnPermission = normalizeCdnPermission(cdnPermissionInput);
      } catch (e: any) {
        return { code: -1, msg: e?.message || 'CDN 授权格式不正确' };
      }
    }

    // check_whole / stat_cache 仅在请求体显式携带时才更新，避免「编辑用户」这一独立接口
    // 因前端未提交该字段而把授权静默重置为 0（与 /users/:id/stat-cache 互相覆盖）
    // apikey 为掩码时表示前端未修改，沿用库中原值，避免把「**********」写回
    let apikey = apikeyProvided ? apikeyRaw : String(row.apikey ?? '');
    if (apikeyProvided && apikeyRaw === SECRET_MASK) {
      const curKey = await queryOne(`SELECT apikey FROM ${table('user')} WHERE id = ?`, [id]);
      apikey = String(curKey?.apikey ?? '');
    }
    if (isApi === 1 && !apikey) return { code: -1, msg: 'API密钥不能为空' };
    if (apikey.length > 256) return { code: -1, msg: 'API密钥长度不能超过 256 位' };
    // 旧版 apikey 等价于该用户的永久全权凭据（每次请求都以对方身份执行）。
    // 管理员若能替他人写入一个自己知道的 apikey，就能在不改密码、不产生任何用户可见变化的情况下
    // 完全冒充对方，读到对方保险库里的私有账户——这与「私有账户仅所有者可见」直接冲突。
    // 因此只允许本人设置；管理员修改他人时该字段必须保持不变。
    const apikeyChanging = apikeyProvided && apikeyRaw !== SECRET_MASK && apikey !== String(row.apikey ?? '');
    const isApiChanging = Number(isApi) !== Number(row.is_api ?? 0);
    if (Number(id) !== Number(req.user.uid) && (apikeyChanging || isApiChanging)) {
      return {
        code: -1,
        msg: '不能为其他账号设置或启用旧版 API 密钥，请让该用户自行在「偏好设置 → API 密钥」中创建',
      };
    }
    // 旧版 apikey 是永久全权凭据，且不随改密/token_version 失效；
    // 本人设置/启用时也必须二次确认，避免失陷会话静默植入持久化后门。
    // 密码重置同样是账号接管级操作：API Key 会话必须先证明持有登录密码，
    // 否则一把泄露的 users:write Key 可以直接改密并持久化控制账号。
    const passwordReset = !!repwd;
    const resetOther = passwordReset && Number(id) !== Number(req.user.uid);
    if (resetOther) {
      if (!isSuper(req)) return { code: -1, msg: '仅超级管理员可重置其他用户密码' };
      const confirmed =
        b.confirm_reset_password === true ||
        Number(b.confirm_reset_password) === 1 ||
        (b.confirm_username !== undefined && String(b.confirm_username).trim() === String(row.username));
      if (!confirmed) return { code: -1, msg: '重置其他用户密码需要明确确认目标用户' };
    }
    if ((apikeyChanging || isApiChanging || passwordReset) && String(req.user.auth_type || '') === 'api_key') {
      return { code: -1, msg: '该操作仅支持登录会话，请使用账号密码登录后再试' };
    }
    if (apikeyChanging || isApiChanging || passwordReset) {
      const pwErr = await requireLoginPassword(Number(req.user.uid), b.password, req, passwordReset ? 'user.password' : 'user.apikey');
      if (pwErr) return { code: -1, msg: pwErr };
    }
    if (isApi === 1 && await queryOne(`SELECT id FROM ${table('user')} WHERE apikey = ? AND id <> ? LIMIT 1`, [apikey, id])) return { code: -1, msg: 'API密钥已被使用' };
    const sets: string[] = ['username = ?', 'is_api = ?', 'apikey = ?', 'level = ?'];
    const params: any[] = [username, isApi, apikey, level];
    if (b.check_whole !== undefined) {
      sets.push('check_whole = ?');
      params.push(Number(b.check_whole) === 1 ? 1 : 0);
    }
    if (b.stat_cache !== undefined) {
      sets.push('stat_cache = ?');
      params.push(Number(b.stat_cache) === 1 ? 1 : 0);
    }
    if (b.email !== undefined) {
      sets.push('email = ?');
      params.push(String(b.email ?? '').trim().slice(0, 128) || null);
    }
    if (b.remark !== undefined) {
      sets.push('remark = ?');
      params.push(String(b.remark ?? '').slice(0, 255));
    }
    params.push(id);
    try {
      await query(`UPDATE ${table('user')} SET ${sets.join(', ')} WHERE id = ?`, params);
      invalidateAuthUser(id);
    } catch (e: any) {
      if (isDuplicateError(e)) return { code: -1, msg: '邮箱已被其他账号使用' };
      throw e;
    }
    const prevPerm = await queryOne<any>(`SELECT COUNT(*) AS c FROM ${table('permission')} WHERE uid = ?`, [id]);
    const prevCdnPerm = await queryOne<any>(`SELECT COUNT(*) AS c FROM ${table('cdn_permission')} WHERE uid = ?`, [id]);
    if (level === 1) {
      // 只有显式提交对应字段时才替换，避免局部更新清空已有授权
      if (permissionProvided || cdnPermissionProvided) {
        await saveUserPermissions(
          id,
          permissionProvided ? permission : null,
          cdnPermissionProvided ? cdnPermission : null,
        );
      }
    } else if (Number(row.level) === 1 || permissionProvided || cdnPermissionProvided) {
      // 从普通用户提升为管理员，或显式提交了空权限时才清空
      await query(`DELETE FROM ${table('permission')} WHERE uid = ?`, [id]);
      await query(`DELETE FROM ${table('cdn_permission')} WHERE uid = ?`, [id]);
      invalidateUserPermissions(id);
      invalidateCdnPermissions(id);
    }
    if (repwd) {
      // 改密同时自增 token_version，使该用户已签发的旧 JWT 立即失效
      await query(`UPDATE ${table('user')} SET password = ?, token_version = token_version + 1 WHERE id = ?`, [await bcrypt.hash(repwd, 10), id]);
      // 会话表同步标掉：否则那个用户的安全页会列着几台「活跃」设备，实际早就用不了了
      await closeUserSessions(id, 'admin');
      // 可信设备也要撤：管理员重置密码后，旧设备上那张「免动态码」的票不该继续有效
      await revokeAllDevices(id);
      if (resetOther) await revokeTargetCredentials(id);
    }
    const after: Record<string, any> = {
      username,
      level,
      is_api: isApi,
      status: row.status,
      email: b.email !== undefined ? String(b.email ?? '') : row.email,
      remark: b.remark !== undefined ? String(b.remark ?? '') : row.remark,
    };
    if (b.check_whole !== undefined) after.check_whole = Number(b.check_whole) === 1 ? 1 : 0;
    if (b.stat_cache !== undefined) after.stat_cache = Number(b.stat_cache) === 1 ? 1 : 0;
    // 以 after 的键为准取旧值，避免 id / is_super 这类只存在于 before 的字段被判成「被清空」
    const before: Record<string, any> = Object.fromEntries(Object.keys(after).map((k) => [k, row[k]]));
    const changes = diffFields(before, after, {
      username: '用户名',
      level: '等级',
      is_api: 'API 访问',
      status: '状态',
      email: '邮箱',
      remark: '备注',
      check_whole: '整域名检测',
      stat_cache: '统计缓存',
    });
    if (repwd) changes.push({ field: '密码', to: '已重置' });
    if (apikeyRaw && apikeyRaw !== SECRET_MASK && apikey !== String(row.apikey ?? '')) {
      changes.push({ field: 'API 密钥', to: '已更新' });
    }
    const prevCount = Number(prevPerm?.c || 0);
    if (level === 1 && permissionProvided && prevCount !== permission.length) {
      changes.push({ field: '子域名授权', to: `${permission.length} 条` });
    } else if (level !== 1 && prevCount > 0 && (Number(row.level) === 1 || permissionProvided)) {
      changes.push({ field: '子域名授权', to: '已清空' });
    }
    const prevCdnCount = Number(prevCdnPerm?.c || 0);
    if (level === 1 && cdnPermissionProvided && prevCdnCount !== cdnPermission.length) {
      changes.push({ field: 'CDN 授权', to: `${cdnPermission.length} 条` });
    } else if (level !== 1 && prevCdnCount > 0 && (Number(row.level) === 1 || cdnPermissionProvided)) {
      changes.push({ field: 'CDN 授权', to: '已清空' });
    }
    audit(req, {
      targetType: 'user',
      targetId: id,
      targetName: username,
      summary: `修改用户 ${username}`,
      changes,
      detail: {
        username,
        level,
        dns_permissions: level === 1 && permissionProvided ? permission.length : undefined,
        cdn_permissions: level === 1 && cdnPermissionProvided ? cdnPermission.length : undefined,
      },
    });
    return { code: 0, msg: '修改用户成功！' };
  });

  // 状态切换
  app.post('/api/users/:id/status', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const apiBlocked = apiKeyWriteBlocked(req);
    if (apiBlocked) return { code: -1, msg: apiBlocked };
    const id = Number(req.params.id);
    // 仅允许 1=正常、0=封禁，避免 -1/2 等值绕过 authenticate 的封禁判断
    const status = Number((req.body || {}).status) === 1 ? 1 : 0;
    const row: any = await queryOne(`SELECT is_super, level, username, status FROM ${table('user')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '用户不存在' };
    if (Number((row as any).is_super) === 1) return { code: -1, msg: '超级管理员不可被修改状态' };
    if (id === req.user.uid) return { code: -1, msg: '当前登录用户无法修改状态' };
    const statusBlocked = adminManageBlocked(req, { id, level: (row as any).level });
    if (statusBlocked) return { code: -1, msg: statusBlocked };
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'user.status');
    if (pwErr) return { code: -1, msg: pwErr };
    // 封禁必须同时让已签发令牌失效并清掉保险库解锁状态：否则解封后封禁前的旧令牌
    // 重新生效，攻击者还能继续读取该会话已解锁的私有凭据。
    if (status === 0) {
      await query(`UPDATE ${table('user')} SET status = 0, token_version = token_version + 1 WHERE id = ?`, [id]);
      clearVaultSession(id);
      // 封禁后所有会话都该消失：留着这几行，安全页会显示「还有 2 台在登录」，
      // 而实际上每个请求都在鉴权第一步被 status=0 挡掉。
      await closeUserSessions(id, 'admin');
      await revokeAllDevices(id);
    } else {
      await query(`UPDATE ${table('user')} SET status = 1 WHERE id = ?`, [id]);
    }
    invalidateAuthUser(id);
    audit(req, {
      targetType: 'user',
      targetId: id,
      targetName: String(row.username || ''),
      summary: `${status ? '解封' : '封禁'}用户 ${row.username || '#' + id}`,
      changes: [{ field: '状态', from: row.status ? '正常' : '封禁', to: status ? '正常' : '封禁' }],
    });
    return { code: 0, msg: '设置成功' };
  });

  // 开关用户的 CDN 统计缓存查看权限（仅管理员）
  app.post('/api/users/:id/stat-cache', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const apiBlocked = apiKeyWriteBlocked(req);
    if (apiBlocked) return { code: -1, msg: apiBlocked };
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT id, is_super, username FROM ${table('user')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '用户不存在' };
    const blocked = superBlocked(req, row as any);
    if (blocked) return { code: -1, msg: blocked };
    const value = Number((req.body || {}).stat_cache) === 1 ? 1 : 0;
    await query(`UPDATE ${table('user')} SET stat_cache = ? WHERE id = ?`, [value, id]);
    invalidateAuthUser(id);
    audit(req, {
      targetType: 'user',
      targetId: id,
      targetName: String(row.username || ''),
      summary: `${value ? '开启' : '关闭'}用户 ${row.username || '#' + id} 的统计缓存查看`,
    });
    return { code: 0, msg: value ? '已开启统计缓存查看' : '已关闭统计缓存查看' };
  });

  // 删除用户
  app.delete('/api/users/:id', auth, async (req: any) => {
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    const apiBlocked = apiKeyWriteBlocked(req);
    if (apiBlocked) return { code: -1, msg: apiBlocked };
    const id = Number(req.params.id);
    const row: any = await queryOne(`SELECT is_super, level, username FROM ${table('user')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '用户不存在' };
    if (Number((row as any).is_super) === 1) return { code: -1, msg: '超级管理员不可被删除' };
    if (id === req.user.uid) return { code: -1, msg: '当前登录用户无法删除' };
    const deleteBlocked = adminManageBlocked(req, { id, level: (row as any).level });
    if (deleteBlocked) return { code: -1, msg: deleteBlocked };
    const pwErr = await requireLoginPassword(Number(req.user.uid), (req.body || {}).password, req, 'user.delete');
    if (pwErr) return { code: -1, msg: pwErr };
    await purgeUserData(id);
    invalidateAuthUser(id);
    audit(req, {
      targetType: 'user',
      targetId: id,
      targetName: String(row.username || ''),
      summary: `删除用户 ${row.username || '#' + id}`,
    });
    return { code: 0, msg: '删除成功' };
  });

  // 操作日志列表
  app.get('/api/logs', auth, async (req: any) => {
    const q = req.query || {};
    const uid = String(q.uid ?? '').trim();
    const domain = String(q.domain ?? '').trim();
    const kw = String(q.kw ?? '').trim();
    const offset = clampOffset(q.offset);
    const limit = clampLimit(q.limit);

    let where = ' WHERE 1=1';
    const params: any[] = [];
    if (Number(req.user.level) >= 2) {
      if (!isNullOrEmpty(uid)) {
        where += ' AND uid = ?';
        params.push(Number(uid));
      }
    } else {
      // level 0/1（含非法值）一律只能查看自己的日志
      where += ' AND uid = ?';
      params.push(req.user.uid);
    }
    if (kw) {
      where += " AND (action LIKE ? ESCAPE '!' OR data LIKE ? ESCAPE '!')";
      params.push('%' + escapeLike(kw) + '%', '%' + escapeLike(kw) + '%');
    }
    if (domain) {
      where += ' AND domain = ?';
      params.push(domain);
    }

    const totalRow = await queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table('log')}${where}`, params);
    const total = totalRow?.c ?? 0;
    // 显式列替代 SELECT *，减少无用 IO
    const rows = await query(`SELECT id, uid, action, domain, data, addtime FROM ${table('log')}${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
    return { code: 0, data: { total, list: rows } };
  });
}
