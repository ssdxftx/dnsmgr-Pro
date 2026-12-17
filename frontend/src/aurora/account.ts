/**
 * 我的安全设置 · 数据模型
 *
 * 这一页只回答「我这个账号安全吗」，不碰别人的账号。
 * 评分不是装饰：每一项都能点进去补齐，缺口写清补上之后少什么风险。
 */

export type CheckStatus = 'ok' | 'warn' | 'off';

export interface SecurityCheck {
  key: string;
  label: string;
  status: CheckStatus;
  detail: string;
  points: number;
  max: number;
  /** 补上这项要去哪：页面内的锚点或动作 */
  action?: string;
  /**
   * 这一项有没有依据。
   *
   * false 的不进分母——密码强度、恢复码、受信设备这三项库里根本没有数据，
   * 拿它们的满分去算，用户会看到一个跟自己无关的缺口，甚至看到一个凭空的 88 分。
   * 缺数据就先不评，比给个假分好。
   */
  scored?: boolean;
}

export interface Profile {
  name: string;
  username: string;
  email: string;
  role: string;
  dept: string;
  joinedAt: string;
  lastLoginAt: string;
  lastLoginIp: string;
  hue: number;
}

export interface TotpState {
  enabled: boolean;
  boundAt: string;
  app: string;
  device: string;
  /** 最近一次使用二次验证的时间 */
  lastUsedAt: string;
}

/**
 * 一条恢复码的「状态」。
 *
 * 没有 code 字段，不是漏了：服务端只存 sha256，生成时的那 10 个明文
 * 只显示一次，之后谁也拿不回来——包括管理员和数据库。
 */
export interface RecoveryCode {
  id: number;
  used: boolean;
  usedAt?: string;
}

export interface RecoveryState {
  total: number;
  remaining: number;
  used: number;
  generatedAt: string;
  lastUsedAt: string;
  /** 剩 2 条以内要提醒：用完就只剩验证器这一条路 */
  warn: boolean;
}

export interface TrustedDevice {
  id: number;
  /** 设备名只从 UA 能认出的部分来（macOS / Windows / iOS），不编型号 */
  name: string;
  os: string;
  browser: string;
  /** 没有 GeoIP，一律空串 */
  city: string;
  ip: string;
  /** 最后一次用它免验证登录 */
  lastAt: string;
  current: boolean;
  /** 距离到期还有几天（复用字段名，页面上读作「还剩」） */
  idleDays: number;
  expiresAt: string;
}

export interface Session {
  id: number;
  /** 系统名，从 UA 认；认不出是「未知」，不猜型号 */
  device: string;
  /** 浏览器 + 主版本，能区分升级前后的两个会话 */
  browser: string;
  /** 没有 GeoIP 库，服务端一律给空串 */
  city: string;
  ip: string;
  /** 相对时间（刚刚 / 12 分钟前 / 3 天前），由服务端算，避免两端口径不一 */
  lastAt: string;
  /** 这个会话是什么时候登进来的 */
  createdAt: string;
  current: boolean;
  suspect: boolean;
  /** 为什么标可疑：新 IP / 同出口但新设备。空串表示不提示 */
  suspectReason: 'new-ip' | 'new-device' | '';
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

export interface AccountSecurity {
  profile: Profile;
  totp: TotpState;
  codes: RecoveryCode[];
  recovery: RecoveryState | null;
  devices: TrustedDevice[];
  sessions: Session[];
  history: LoginEvent[];
  sso: { enabled: boolean; provider: string; note: string };
}

export const ACCOUNT: AccountSecurity = {
  profile: {
    name: 'ops',
    username: 'ops',
    email: 'ops@example.com',
    role: '运维',
    dept: '基础架构组',
    joinedAt: '2024-05-12',
    lastLoginAt: '2026-12-05 18:02',
    lastLoginIp: '203.0.113.10',
    hue: 158,
  },
  totp: {
    enabled: true,
    boundAt: '2026-09-12 14:20',
    app: 'TOTP',
    device: 'iPhone 15 · Authy',
    lastUsedAt: '2026-12-05 18:02',
  },
  codes: [
    { id: 1, used: false },
    { id: 2, used: false },
    { id: 3, used: false },
    { id: 4, used: true, usedAt: '2026-10-18 09:12' },
    { id: 5, used: false },
    { id: 6, used: false },
    { id: 7, used: true, usedAt: '2026-11-02 21:40' },
    { id: 8, used: false },
    { id: 9, used: false },
    { id: 10, used: true, usedAt: '2026-11-27 08:31' },
  ],
  recovery: {
    total: 10,
    remaining: 7,
    used: 3,
    generatedAt: '2026-09-12 14:20',
    lastUsedAt: '2026-11-27 08:31',
    warn: false,
  },
  devices: [
    {
      id: 1,
      name: 'macOS',
      os: 'macOS',
      browser: 'Chrome 131',
      city: '',
      ip: '203.0.113.10',
      lastAt: '刚刚',
      current: true,
      idleDays: 27,
      expiresAt: '2027-01-08',
    },
    {
      id: 2,
      name: 'Windows',
      os: 'Windows',
      browser: 'Edge 130',
      city: '',
      ip: '198.51.100.24',
      lastAt: '2 天前',
      current: false,
      idleDays: 12,
      expiresAt: '2026-12-24',
    },
  ],
  sessions: [
    {
      id: 1,
      device: 'macOS',
      browser: 'Chrome 131',
      city: '',
      ip: '203.0.113.10',
      lastAt: '刚刚',
      createdAt: '2026-12-05 18:02',
      current: true,
      suspect: false,
      suspectReason: '',
    },
    {
      id: 2,
      device: 'Windows',
      browser: 'Edge 130',
      city: '',
      ip: '198.51.100.24',
      lastAt: '12 分钟前',
      createdAt: '2026-12-04 09:14',
      current: false,
      suspect: true,
      suspectReason: 'new-ip',
    },
  ],
  history: [
    { id: 1, at: '2026-12-05 18:02', ok: true, method: 'totp', city: '上海', ip: '203.0.113.10', browser: 'Chrome 131 · macOS' },
    { id: 2, at: '2026-12-05 09:14', ok: true, method: 'password', city: '上海', ip: '203.0.113.10', browser: 'Chrome 131 · macOS' },
    { id: 3, at: '2026-12-04 22:31', ok: false, method: 'password', city: '深圳', ip: '198.51.100.9', browser: 'Chrome 129 · Windows', note: '密码错误，已计入失败次数' },
    { id: 4, at: '2026-12-03 10:22', ok: true, method: 'totp', city: '上海', ip: '203.0.113.10', browser: 'Chrome 131 · macOS' },
    { id: 5, at: '2026-12-02 08:05', ok: true, method: 'password', city: '北京', ip: '198.51.100.24', browser: 'Edge 130 · Windows' },
    { id: 6, at: '2026-12-01 19:47', ok: false, method: 'totp', city: '上海', ip: '203.0.113.10', browser: 'Chrome 131 · macOS', note: '动态码错误，30 秒后重试成功' },
  ],
  sso: { enabled: false, provider: '企业微信 / OIDC', note: '管理员在「系统参数 · 登录与安全」启用后，可从这里绑定企业身份' },
};

export const CHECK_META: Record<CheckStatus, { label: string; tone: string }> = {
  ok: { label: '已具备', tone: 'ok' },
  warn: { label: '待补齐', tone: 'warn' },
  off: { label: '未启用', tone: 'neutral' },
};

/**
 * 评分来自清单，不单独维护一个数字——改了清单，分数自动跟着动。
 * 只算 scored !== false 的项：没有依据的项目既不给分，也不占分母。
 */
export function scoreOf(checks: SecurityCheck[]) {
  const counted = checks.filter((c) => c.scored !== false);
  const got = counted.reduce((n, c) => n + c.points, 0);
  const max = counted.reduce((n, c) => n + c.max, 0);
  return {
    got,
    max,
    pct: max > 0 ? Math.round((got / max) * 100) : 0,
    scored: counted.length,
    total: checks.length,
  };
}

export function unusedCodes(codes: RecoveryCode[]) {
  return codes.filter((c) => !c.used).length;
}
