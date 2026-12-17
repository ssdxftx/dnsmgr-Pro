/**
 * 目录同步 · 数据模型
 *
 * 同步的核心不是「拉一遍」，而是「拉完之后给人看 diff」。
 * 停用一个人等于拿走他的全部权限，这种事不能由定时任务静默决定。
 */

export type ChangeKind = 'add' | 'disable' | 'group' | 'conflict';

export interface DirChange {
  id: string;
  kind: ChangeKind;
  username: string;
  name: string;
  email: string;
  dept: string;
  groups: string[];
  from: string;
  to: string;
  reason: string;
  lastLogin: string;
  /** 名下资源数，停用前要让人知道会影响到什么 */
  owned: number;
  /** 默认是否勾选：冲突与风险项默认不勾 */
  defaultOn: boolean;
  /** 展开后的补充说明 */
  detail?: string;
}

export interface DirSource {
  key: string;
  name: string;
  kind: 'oidc' | 'saml' | 'ldap' | 'csv' | 'scim';
  status: 'ok' | 'warn' | 'error';
  users: number;
  groups: number;
  tookMs: number | null;
  lastAt: string;
  note: string;
  primary: boolean;
}

export interface SyncRun {
  id: number;
  at: string;
  trigger: 'schedule' | 'manual';
  result: 'ok' | 'partial' | 'fail';
  added: number;
  disabled: number;
  skipped: number;
  ms: number;
  note: string;
}

export interface DirOverview {
  changes: DirChange[];
  sources: DirSource[];
  runs: SyncRun[];
  plan: {
    enabled: boolean;
    interval: 'hour' | 'day' | 'manual';
    nextAt: string;
    lastAt: string;
    /** 只预览不写库 */
    dryRun: boolean;
    /** 停用前需要人工确认 */
    confirmDisable: boolean;
  };
  kpi: {
    synced: number;
    total: number;
    pending: number;
    lastResult: 'ok' | 'partial' | 'fail';
    lastAt: string;
  };
  rules: { group: string; role: string; tone: string; members: number }[];
  source?: {
    name: string;
    baseUrl: string;
    enabled: boolean;
    hasToken: boolean;
    defaultRole: string;
    groupMap: { group: string; role: string }[];
  };
}

export const KIND_META: Record<ChangeKind, { label: string; tone: string; hint: string }> = {
  add: { label: '新增', tone: 'ok', hint: 'IdP 里有、本地没有，应用后按组规则建号' },
  disable: { label: '停用', tone: 'danger', hint: 'IdP 里已离职或停用，本地保留账号与审计，只禁止登录' },
  group: { label: '组变更', tone: 'warn', hint: '组被改名或拆分，规则未命中时保持现有角色' },
  conflict: { label: '冲突', tone: 'violet', hint: '本地改过、IdP 也变了，默认保留本地' },
};

export const CHANGES: DirChange[] = [
  {
    id: 'c1',
    kind: 'add',
    username: 'chenyr',
    name: '陈亦然',
    email: 'chenyr@corp.example.com',
    dept: '研发 · 平台组',
    groups: ['dns-ops'],
    from: '—',
    to: '运维',
    reason: '组 dns-ops 命中规则「运维」',
    lastLogin: '从未登录',
    owned: 0,
    defaultOn: true,
  },
  {
    id: 'c2',
    kind: 'add',
    username: 'licz',
    name: '李承泽',
    email: 'licz@corp.example.com',
    dept: 'SRE',
    groups: ['dns-ops'],
    from: '—',
    to: '运维',
    reason: '组 dns-ops 命中规则「运维」',
    lastLogin: '从未登录',
    owned: 0,
    defaultOn: true,
  },
  {
    id: 'c3',
    kind: 'add',
    username: 'huangsn',
    name: '黄书宁',
    email: 'huangsn@corp.example.com',
    dept: '运维 · 网络',
    groups: ['dns-ops'],
    from: '—',
    to: '运维',
    reason: '组 dns-ops 命中规则「运维」',
    lastLogin: '从未登录',
    owned: 0,
    defaultOn: true,
  },
  {
    id: 'c4',
    kind: 'add',
    username: 'zhouhan',
    name: '周涵',
    email: 'zhouhan@corp.example.com',
    dept: '研发 · 网关组',
    groups: ['dns-readonly'],
    from: '—',
    to: '只读',
    reason: '组 dns-readonly 命中规则「只读」',
    lastLogin: '从未登录',
    owned: 0,
    defaultOn: true,
  },
  {
    id: 'c5',
    kind: 'add',
    username: 'sunjh',
    name: '孙嘉禾',
    email: 'sunjh@corp.example.com',
    dept: '财务部',
    groups: [],
    from: '—',
    to: '只读',
    reason: '未命中任何组规则，走默认角色「只读」',
    lastLogin: '从未登录',
    owned: 0,
    defaultOn: false,
    detail: '财务部通常不需要管理解析记录。如果确实要给访问权限，建议先在 IdP 里把人加进 dns-readonly 组，再同步。',
  },
  {
    id: 'c6',
    kind: 'disable',
    username: 'linzy',
    name: '林知远',
    email: 'linzy@corp.example.com',
    dept: '研发 · 平台组',
    groups: ['dns-ops'],
    from: '运维 · 启用',
    to: '停用',
    reason: 'IdP 标记为已离职（12 天前）',
    lastLogin: '11-23 18:04',
    owned: 3,
    defaultOn: true,
    detail: '名下 3 个域名的管理权限会一并收回，但域名本身、解析记录和历史操作记录都保留。重新启用后权限恢复。',
  },
  {
    id: 'c7',
    kind: 'disable',
    username: 'wumin',
    name: '吴敏',
    email: 'wumin@corp.example.com',
    dept: '市场部',
    groups: ['dns-readonly'],
    from: '只读 · 启用',
    to: '停用',
    reason: 'IdP 账号状态为 disabled',
    lastLogin: '09-12 10:31',
    owned: 0,
    defaultOn: true,
  },
  {
    id: 'c8',
    kind: 'disable',
    username: 'zhaoqf',
    name: '赵启帆',
    email: 'zhaoqf@ext.example.com',
    dept: '外包 · 已退场',
    groups: [],
    from: '只读 · 启用',
    to: '停用',
    reason: '主目录中已不存在，仅出现在上次同步快照里',
    lastLogin: '10-30 16:47',
    owned: 1,
    defaultOn: true,
    detail: '外包人员退场后账号不该留到下一个合同周期。停用不会删除账号，需要时可从「已停用」列表恢复。',
  },
  {
    id: 'c9',
    kind: 'group',
    username: '—',
    name: 'dns-ops 组改名',
    email: '',
    dept: '影响 6 名运维成员',
    groups: ['dns-operations'],
    from: 'dns-ops',
    to: 'dns-operations',
    reason: 'IdP 中组已改名，本地规则仍指向旧名',
    lastLogin: '—',
    owned: 6,
    defaultOn: false,
    detail: '直接同步会让 6 个人一起失去运维权限，因为旧规则匹配不到。建议先去单点登录页把规则里的组名改掉，再回来同步——这一步刻意不自动做。',
  },
  {
    id: 'c10',
    kind: 'conflict',
    username: 'zhengym',
    name: '郑一鸣',
    email: 'zhengym@corp.example.com',
    dept: '研发 · 平台组',
    groups: ['dns-readonly'],
    from: '超管（本地手改）',
    to: '只读',
    reason: 'IdP 组规则要求「只读」，本地在 11-30 手动提为超管',
    lastLogin: '今天 09:12',
    owned: 12,
    defaultOn: false,
    detail: '11-30 排障时临时提权，之后没有降回。如果这次排障已经结束，勾选这一项让同步把它收回；否则请先在 IdP 里把人加进管理员组，让权限有据可依。',
  },
  {
    id: 'c11',
    kind: 'conflict',
    username: 'xiaoma',
    name: '马晓',
    email: 'xiaoma@corp.example.com',
    dept: '运维 · 网络',
    groups: ['dns-ops'],
    from: '停用（本地手改）',
    to: '启用 · 运维',
    reason: '本地 11-28 因长期休假手动停用，IdP 仍是启用状态',
    lastLogin: '11-27 17:22',
    owned: 2,
    defaultOn: false,
    detail: '人已休假，但 IdP 那边没停。要么在 IdP 停用（推荐，一处生效），要么继续保留本地的停用状态。',
  },
];

export const SOURCES: DirSource[] = [
  {
    key: 'keycloak',
    name: 'Keycloak · main',
    kind: 'oidc',
    status: 'ok',
    users: 47,
    groups: 6,
    tookMs: 812,
    lastAt: '20:26',
    note: '主目录，成员与组都从这里来',
    primary: true,
  },
  {
    key: 'ad',
    name: 'AD · corp.example.com',
    kind: 'ldap',
    status: 'warn',
    users: 52,
    groups: 11,
    tookMs: 1240,
    lastAt: '20:26',
    note: '仅用于补充部门与组名，18:26 有一次连接超时',
    primary: false,
  },
  {
    key: 'csv',
    name: 'CSV 手动导入',
    kind: 'csv',
    status: 'ok',
    users: 12,
    groups: 0,
    tookMs: null,
    lastAt: '11-28',
    note: '临时名单，未纳入定时同步',
    primary: false,
  },
];

export const RUNS: SyncRun[] = [
  { id: 412, at: '12-05 20:26', trigger: 'schedule', result: 'ok', added: 0, disabled: 0, skipped: 0, ms: 2052, note: '无变更' },
  { id: 411, at: '12-05 19:26', trigger: 'schedule', result: 'ok', added: 2, disabled: 0, skipped: 0, ms: 1980, note: '新增 2 人' },
  { id: 410, at: '12-05 18:26', trigger: 'schedule', result: 'partial', added: 0, disabled: 0, skipped: 1, ms: 3010, note: 'AD 连接超时，组名解析跳过 1 组' },
  { id: 409, at: '12-05 15:04', trigger: 'manual', result: 'ok', added: 3, disabled: 1, skipped: 0, ms: 2210, note: '手动同步，ops 触发' },
  { id: 408, at: '12-05 12:26', trigger: 'schedule', result: 'fail', added: 0, disabled: 0, skipped: 0, ms: 6012, note: 'IdP 返回 503，未做任何变更' },
];

export const RULES = [
  { group: 'dns-admins', role: '超管', tone: 'violet', members: 2 },
  { group: 'dns-ops', role: '运维', tone: 'ok', members: 6 },
  { group: 'dns-readonly', role: '只读', tone: 'neutral', members: 9 },
  { group: '（未命中）', role: '只读', tone: 'neutral', members: 3 },
];

export const PLAN = {
  enabled: true,
  interval: 'hour' as const,
  nextAt: '21:26',
  lastAt: '20:26',
  dryRun: false,
  confirmDisable: true,
};

export function buildOverview(): DirOverview {
  return {
    changes: JSON.parse(JSON.stringify(CHANGES)),
    sources: JSON.parse(JSON.stringify(SOURCES)),
    runs: JSON.parse(JSON.stringify(RUNS)),
    plan: { ...PLAN },
    kpi: {
      synced: 47,
      total: 52,
      pending: CHANGES.length,
      lastResult: 'ok',
      lastAt: '20:26',
    },
    rules: JSON.parse(JSON.stringify(RULES)),
  };
}

export const SOURCE_META: Record<DirSource['kind'], { label: string; tone: string }> = {
  oidc: { label: 'OIDC', tone: 'ok' },
  saml: { label: 'SAML', tone: 'violet' },
  ldap: { label: 'LDAP', tone: 'info' },
  csv: { label: 'CSV', tone: 'neutral' },
  scim: { label: 'SCIM', tone: 'ok' },
};

export const RUN_META: Record<SyncRun['result'], { label: string; tone: string }> = {
  ok: { label: '成功', tone: 'ok' },
  partial: { label: '部分成功', tone: 'warn' },
  fail: { label: '失败', tone: 'danger' },
};

/** 头像底色：按用户名散列，保证同一个人在不同页面颜色一致 */
const GRADS = [
  'linear-gradient(135deg,#2be8b0,#8ba4ff)',
  'linear-gradient(135deg,#8ba4ff,#b79bff)',
  'linear-gradient(135deg,#ffc46b,#ff8fc7)',
  'linear-gradient(135deg,#7dffd4,#2be8b0)',
  'linear-gradient(135deg,#ff8f8f,#ffc46b)',
];

export function avatarGrad(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return GRADS[h % GRADS.length];
}
