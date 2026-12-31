/**
 * Mock 数据层 —— 仅用于「静态预览构建」。
 *
 * 通过环境变量 VITE_MOCK=true 开启（见 .env.mock）。
 * 正式构建不设置该变量，installMock() 直接返回，不拦截任何请求、不写入任何数据，
 * 因此绝不会污染生产环境。
 */

import esaCatalogJson from '../../../backend/src/lib/cdn/esaApiCatalog.json';
import { ACCOUNT as ACC_SEED } from '../aurora/account';
import { SSO_CONFIG as SSO_SEED, SSO_STATUS as SSO_STATUS_SEED } from '../aurora/sso';
import { buildOverview as buildDirOverview } from '../aurora/directory';
import { DEFAULTS as PREF_DEFAULTS } from '../aurora/preferences';

const MOCK_ABOUT = {
  name: '彩虹 DNS Pro',
  description: '聚合 DNS 解析、CDN、证书与部署的多用户管理面板',
  version: __APP_VERSION__,
  repo: 'https://github.com/ssdxftx/dnsmgr-Pro',
  license: 'MIT',
  updateRepo: 'ssdxftx/dnsmgr-Pro',
  mcpLegacy: false,
  db: 'SQLite',
  node: 'v22.22.3',
  platform: 'linux x64',
  uptime: 18340,
  startedAt: new Date(Date.now() - 18340 * 1000).toISOString(),
};
const MOCK_UPDATE = {
  current: __APP_VERSION__,
  latest: __APP_VERSION__,
  latestTag: `v${__APP_VERSION__}`,
  hasUpdate: false,
  ahead: false,
  repo: 'ssdxftx/dnsmgr-Pro',
  releaseUrl: 'https://github.com/ssdxftx/dnsmgr-Pro/releases',
  compareUrl: null,
  publishedAt: null,
  notes: '',
  checkedAt: '刚刚',
  cached: false,
  error: null,
};
const INVITE_TOKENS: Record<string, number> = {};

const MOCK_USER = {
  id: 1,
  username: 'admin',
  level: 2, // >=2 视为管理员，展示全部菜单
  stat_cache: 1,
  lang: 'zh-CN',
};

const CATEGORIES = [
  { id: 1, name: '生产环境' },
  { id: 2, name: 'CDN 加速' },
  { id: 3, name: '测试' },
];

// 解析服务商元数据（/dns/providers）：字段描述与后端 dnsProviders[type].config 同构，
// 新建账户抽屉据此生成凭据表单，不再为每个厂商写死一份界面
const DNS_PROVIDERS: Record<string, any> = {
  aliyun: {
    name: '阿里云',
    implemented: true,
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      AccessKeySecret: { name: 'AccessKeySecret', type: 'input', required: true },
    },
  },
  dnspod: {
    name: '腾讯云 DNSPod',
    implemented: true,
    config: {
      SecretId: { name: 'SecretId', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
    },
  },
  cloudflare: {
    name: 'Cloudflare',
    implemented: true,
    config: {
      email: { name: '邮箱地址', type: 'input', required: true, placeholder: '登录 Cloudflare 的邮箱' },
      apikey: { name: 'API 密钥 / 令牌', type: 'input', required: true },
      auth: { name: '认证方式', type: 'radio', options: { '0': 'API 密钥', '1': 'API 令牌' }, value: '0' },
    },
  },
  huawei: {
    name: '华为云',
    implemented: true,
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      SecretAccessKey: { name: 'SecretAccessKey', type: 'input', required: true },
    },
  },
  baidu: {
    name: '百度云',
    implemented: true,
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      SecretAccessKey: { name: 'SecretAccessKey', type: 'input', required: true },
    },
  },
  huoshan: {
    name: '火山引擎',
    implemented: true,
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      SecretAccessKey: { name: 'SecretAccessKey', type: 'input', required: true },
    },
  },
  jdcloud: {
    name: '京东云',
    implemented: true,
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      AccessKeySecret: { name: 'AccessKeySecret', type: 'input', required: true },
    },
  },
  qingcloud: {
    name: '青云',
    implemented: true,
    config: {
      access_key_id: { name: 'access_key_id', type: 'input', required: true },
      secret_access_key: { name: 'secret_access_key', type: 'input', required: true },
    },
  },
  aws: {
    name: 'AWS Route 53',
    implemented: true,
    config: {
      AccessKeyId: { name: 'Access Key ID', type: 'input', required: true },
      SecretAccessKey: { name: 'Secret Access Key', type: 'input', required: true },
      region: { name: '默认区域', type: 'input', placeholder: 'us-east-1', value: 'us-east-1' },
    },
  },
  namesilo: {
    name: 'NameSilo',
    implemented: true,
    config: { apikey: { name: 'API Key', type: 'input', required: true } },
  },
  spaceship: {
    name: 'Spaceship',
    implemented: true,
    config: {
      apikey: { name: 'API Key', type: 'input', required: true },
      apisecret: { name: 'API Secret', type: 'input', required: true },
    },
  },
  goedge: {
    name: 'GoEdge',
    implemented: true,
    config: {
      host: { name: 'API 地址', type: 'input', required: true, placeholder: 'https://goedge.example.com' },
      accessKey: { name: 'AccessKey', type: 'input', required: true },
    },
  },
};

// 保险库状态（/vault/status、/vault/unlock）：私有账户在锁定时读不出凭据，
// 前端据此把「编辑 / 轮换」挡在解锁之后，而不是让接口返回一句看不懂的 423
const VAULT_STATE = { enabled: true, locked: true, method: 'passphrase' };

// 账户探测结果（/providers/account）。按「最后结果 + 连续失败次数」生成历史，
// 不写死 6 条时间，避免列表里出现过期的「3 天前」。
const ACCOUNT_PROBES: Record<string, any> = {
  'dns:5': {
    ok: false,
    lastProbeMinAgo: 12,
    fails: 4,
    ms: 0,
    error: { type: 'auth', code: 'SignatureDoesNotMatch', text: '签名不匹配：SecretAccessKey 可能已在控制台轮换过' },
  },
  'cdn:4': {
    ok: false,
    lastProbeMinAgo: 41,
    fails: 2,
    ms: 0,
    error: { type: 'perm', code: '403 Forbidden', text: '账号缺少 CDN 只读权限（DescribeCdnDomain）' },
  },
  'dns:9': {
    ok: false,
    lastProbeMinAgo: 180,
    fails: 3,
    ms: 0,
    error: { type: 'net', code: 'ETIMEDOUT', text: '连接 api.baiduyun.com 超时（出口代理 10.0.0.8:3128）' },
  },
  'dns:3': { ok: true, lastProbeMinAgo: 4, fails: 0, ms: 210, error: null },
};

// 已完成的轮换：旧凭据还在 7 天窗口里，页面要给「回滚」入口
const ACCOUNT_ROTATIONS: Record<string, any> = {
  'dns:3': { atMinAgo: 1080, rollbackRemainMin: 9000, oldTail: '9f2a', newTail: '31c4' },
};

/* ---------------- 凭据轮换（/credentials/overview） ---------------- */

// 云厂商的 AccessKey 大多没有到期日。这里的 cycle 不是厂商给的有效期，
// 是人答应自己的轮换节奏——所以界面写「超期 400 天未换」，而不是「已过期」。
const _padDay = (n: number) => String(n).padStart(2, '0');
function dayAgo(n: number) {
  const d = new Date(Date.now() - n * 86400000);
  return `${d.getFullYear()}-${_padDay(d.getMonth() + 1)}-${_padDay(d.getDate())}`;
}

const CRED_META: Record<string, any> = {
  'dns:1': { tail: 'Q7mK', createdAgo: 940, rotatedAgo: 400, cycle: 365, owner: '陈默', scope: 'full' },
  'dns:2': { tail: 'Kx93', createdAgo: 940, rotatedAgo: 170, cycle: 180, owner: '林可', scope: 'project' },
  'dns:3': { tail: '31c4', createdAgo: 555, rotatedAgo: 1, cycle: 90, owner: '陈默', scope: 'readonly' },
  'dns:4': { tail: 'Hw28', createdAgo: 518, rotatedAgo: 200, cycle: 180, owner: '周奕', scope: 'project' },
  'dns:5': { tail: 'Vc55', createdAgo: 476, rotatedAgo: 470, cycle: 90, owner: '林可', scope: 'full' },
  'dns:6': { tail: 'Aw17', createdAgo: 462, rotatedAgo: 300, cycle: 0, owner: '周奕', scope: 'full' },
  'dns:7': { tail: 'Ns02', createdAgo: 423, rotatedAgo: null, cycle: 0, owner: '陈默', scope: 'readonly' },
  'dns:8': { tail: 'Ge09', createdAgo: 383, rotatedAgo: null, cycle: 0, owner: '周奕', scope: 'project', exempt: '内网自建，凭据随主机走' },
  'dns:9': { tail: 'Bd77', createdAgo: 1103, rotatedAgo: 700, cycle: 180, owner: '—', scope: 'readonly', disabled: true, note: '已弃用，等迁移完成后删除' },
  'cdn:1': { tail: 'Tx41', createdAgo: 940, rotatedAgo: 120, cycle: 180, owner: '林可', scope: 'project' },
  'cdn:2': { tail: 'Qc81', createdAgo: 900, rotatedAgo: 240, cycle: 365, owner: '陈默', scope: 'readonly' },
  'cdn:3': { tail: 'Cf30', createdAgo: 555, rotatedAgo: 210, cycle: 180, owner: '陈默', scope: 'project' },
  'cdn:4': { tail: 'Bc18', createdAgo: 423, rotatedAgo: 500, cycle: 365, owner: '陈默', scope: 'full' },
  'cdn:5': { tail: 'Ea05', createdAgo: 90, rotatedAgo: null, cycle: 180, owner: '林可', scope: 'readonly' },
  'cdn:6': { tail: 'Eo06', createdAgo: 88, rotatedAgo: null, cycle: 180, owner: '林可', scope: 'project' },
  'cert:1': { tail: 'acme', createdAgo: 940, rotatedAgo: 300, cycle: 365, owner: '林可', scope: 'project' },
  'cert:2': { tail: 'Zs22', createdAgo: 700, rotatedAgo: 380, cycle: 365, owner: '林可', scope: 'project' },
  'cert:3': { tail: '—', createdAgo: 800, rotatedAgo: null, cycle: 0, owner: '—', scope: 'readonly', exempt: '手动导入，没有可轮换的密钥' },
  'cert:5': { tail: 'Gs55', createdAgo: 500, rotatedAgo: 100, cycle: 365, owner: '周奕', scope: 'project' },
  'cert:6': { tail: 'Tc62', createdAgo: 900, rotatedAgo: 400, cycle: 365, owner: '周奕', scope: 'full' },
  'cert:7': { tail: 'Al07', createdAgo: 600, rotatedAgo: 500, cycle: 365, owner: '周奕', scope: 'full' },
};

// 排期只存在内存里：刷新一次就回到初始日程，和 mock 里其它写操作一样
const CRED_PLANS: Record<string, any> = {};
// 应急吊销：是否已确认在厂商控制台禁用旧钥（每条吊销重置）
const REVOKE_CONFIRM: Record<string, boolean> = {};

// 应急吊销的处置记录。「发现 → 吊销」这一列才是真正的指标
const REVOKE_HISTORY: any[] = [
  {
    at: '2026-09-14 03:12',
    keyName: '阿里云主账号',
    method: 'repo',
    latencySec: 720,
    impact: 4,
    ok: true,
    note: '密钥被提交到公开 fork，两小时后被扫描到',
  },
  {
    at: '2026-04-02 21:40',
    keyName: '腾讯云 CDN',
    method: 'thirdparty',
    latencySec: 4440,
    impact: 2,
    ok: true,
    note: '厂商邮件通知，当天值班没看到',
  },
];

// 轮换历史：ago 是「多少天前」，组装时换算成日期，保证和 rotatedAt 对得上
const CRED_HISTORY: Record<string, any[]> = {
  'dns:1': [
    { ago: 400, by: '陈默', oldTail: 'pR2x', newTail: 'Q7mK', ok: true, note: '三步验证全通过，切换后 24 小时无报错' },
    { ago: 765, by: '陈默', oldTail: 'Lm81', newTail: 'pR2x', ok: true, note: '' },
  ],
  'dns:2': [{ ago: 170, by: '林可', oldTail: 'By70', newTail: 'Kx93', ok: true, note: '限定在 shanghai 资源组，影响面 3 个域名' }],
  'dns:3': [{ ago: 1, by: '陈默', oldTail: '9f2a', newTail: '31c4', ok: true, note: '旧凭据仍在 7 天回滚窗口内' }],
  'dns:4': [{ ago: 200, by: '周奕', oldTail: 'Hw11', newTail: 'Hw28', ok: true, note: '政务云项目单独申请的子账号' }],
  'dns:5': [
    { ago: 470, by: '林可', oldTail: 'Vc31', newTail: 'Vc55', ok: true, note: '' },
    { ago: 12, by: '系统', oldTail: 'Vc55', newTail: '', ok: false, note: '探测失败：签名不匹配，疑似在控制台手工改过' },
  ],
  'dns:6': [{ ago: 300, by: '周奕', oldTail: 'Aw03', newTail: 'Aw17', ok: true, note: '第一次轮换，此前用的是根账号密钥' }],
  'cdn:1': [{ ago: 120, by: '林可', oldTail: 'Tx09', newTail: 'Tx41', ok: true, note: '' }],
  'cdn:4': [{ ago: 500, by: '陈默', oldTail: 'Bc02', newTail: 'Bc18', ok: true, note: '' }],
  'cert:1': [{ ago: 300, by: '林可', oldTail: 'acme-old', newTail: 'acme', ok: true, note: 'ACME 账号换邮箱，历史证书不受影响' }],
  'cert:6': [{ ago: 400, by: '周奕', oldTail: 'Tc11', newTail: 'Tc62', ok: true, note: '' }],
};

function accountDetail(kind: string, id: number) {
  const key = `${kind}:${id}`;
  const store: any[] = kind === 'dns' ? DNS_ACCOUNTS : kind === 'cdn' ? CDN_ACCOUNTS : CERT_ACCOUNTS;
  const row: any = store.find((a) => Number(a.id) === id);
  const h: any =
    ACCOUNT_PROBES[key] || { ok: true, lastProbeMinAgo: ((id * 7) % 42) + 2, fails: 0, ms: 80 + (id % 5) * 24, error: null };
  const vault = row?.visibility === 'private' ? (VAULT_STATE.locked ? 'locked' : 'unlocked') : 'shared';
  // 刚接入的账户只有一条「刚刚探测」的记录，不能凭空补出 6 条历史
  if (row?.fresh) {
    return {
      health: { ...h, lastProbeMinAgo: 0 },
      probes: [{ atMinAgo: 0, ok: true, ms: Number(h.ms || 160) }],
      rotation: null,
      vault,
    };
  }
  const probes = Array.from({ length: 6 }, (_, i) => {
    const failed = i < Number(h.fails || 0);
    return {
      atMinAgo: Number(h.lastProbeMinAgo ?? 0) + i * 15,
      ok: !failed,
      ms: failed ? undefined : Number(h.ms || 120) + i * 3,
      error: failed ? h.error?.text : undefined,
    };
  });
  // 锁着的时候连凭据都解不出来，自然也探测不了：不能拿旧结果冒充「刚刚还好好的」
  if (vault === 'locked') {
    return {
      health: { lastProbeMinAgo: null, ok: false, fails: 0, error: null },
      probes: [],
      rotation: null,
      vault,
    };
  }
  return {
    health: { ...h },
    probes,
    rotation: ACCOUNT_ROTATIONS[key] || null,
    vault,
  };
}

/**
 * 凭据轮换总览：把三类账户拉平成「一把钥匙一行」，影响面按 id 现算，
 * 保证和域名 / 站点 / 证书三个页面上的数字对得上。
 */
function credOverview() {
  const make = (source: 'dns' | 'cdn' | 'cert', row: any) => {
    const key = `${source}:${row.id}`;
    const m = CRED_META[key] || {};
    const probe = ACCOUNT_PROBES[key];
    const id = Number(row.id);
    return {
      key,
      source,
      id,
      name: row.name,
      type: row.type,
      tail: m.tail || '····',
      createdAt: dayAgo(Number(m.createdAgo ?? 400)),
      rotatedAt: m.rotatedAgo == null ? null : dayAgo(Number(m.rotatedAgo)),
      cycleDays: Number(m.cycle || 0),
      owner: m.owner || '—',
      scope: m.scope || 'full',
      impact: {
        domains: source === 'dns' ? DOMAINS.filter((d: any) => Number(d.aid) === id).length : 0,
        sites: source === 'cdn' ? SITES.filter((s: any) => Number(s.accountId) === id).length : 0,
        certs: source === 'cert' ? CERT_ORDERS.filter((c: any) => Number(c.aid) === id).length : 0,
      },
      disabled: Boolean(m.disabled) || Number(row.disabled) === 1,
      failing: Boolean(probe) && probe.ok === false,
      errorType: probe?.error?.type,
      exempt: m.exempt,
      note: m.note,
    };
  };

  return {
    today: dayAgo(0),
    keys: [
      ...DNS_ACCOUNTS.map((r: any) => make('dns', r)),
      ...CDN_ACCOUNTS.map((r: any) => make('cdn', r)),
      ...CERT_ACCOUNTS.map((r: any) => make('cert', r)),
    ],
    plans: CRED_PLANS,
    history: Object.fromEntries(
      Object.entries(CRED_HISTORY).map(([k, rows]) => [k, rows.map((r: any) => ({ ...r, at: dayAgo(r.ago) }))]),
    ),
  };
}

const DNS_ACCOUNTS = [
  { id: 1, type: 'aliyun', name: '阿里云主账号', remark: '生产环境主账号', config_error: 0, addtime: '2024-05-12 09:20:00' },
  { id: 2, type: 'tencent', name: '腾讯云 DNSPod', remark: '主站解析', config_error: 0, addtime: '2024-05-12 09:24:00' },
  { id: 3, type: 'cloudflare', name: 'Cloudflare Global', remark: '海外站点 / 代理开启', config_error: 0, addtime: '2024-06-01 14:10:00' },
  { id: 4, type: 'huawei', name: '华为云 DNS（华东-上海一）', remark: '政务云项目专用', config_error: 0, addtime: '2024-07-08 10:02:00' },
  { id: 5, type: 'volcengine', name: '火山引擎 ByteDance DNS', remark: '', config_error: 1, addtime: '2024-08-19 16:45:00' },
  { id: 6, type: 'aws', name: 'AWS Route 53 · us-east-1', remark: 'Global Accelerator 配套解析', config_error: 0, addtime: '2024-09-02 11:30:00' },
  { id: 7, type: 'namesilo', name: 'NameSilo', remark: '域名注册商默认 DNS', config_error: 0, addtime: '2024-10-11 08:15:00' },
  { id: 8, type: 'goedge', name: 'GoEdge 自建集群', remark: '内部 CDN 节点解析，主备双机 + Anycast 出口，仅内网可达', config_error: 0, addtime: '2024-11-20 19:40:00', visibility: 'private' },
  { id: 9, type: 'baidu', name: '百度云智能 DNS（已弃用）', remark: '历史账户，仅保留只读，等待迁移完成后删除', config_error: 1, addtime: '2023-12-01 10:00:00' },
];

// 字段对齐 DomainList.vue 所需：id/name/category_name/remark/recordcount/expiretime/checkstatus/is_notice/addtime/cid/is_hide/is_sso
const DOMAINS = [
  { id: 101, name: 'example.com', category_name: '生产环境', remark: '主站', recordcount: 16, expiretime: '2027-03-18 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2024-06-01 10:24:00', cid: 1, is_hide: 0, is_sso: 0 },
  { id: 102, name: 'api.example.com', category_name: '生产环境', remark: 'API 网关', recordcount: 6, expiretime: '2027-03-18 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2024-06-01 10:25:00', cid: 1, is_hide: 0, is_sso: 0 },
  { id: 103, name: 'cdn-static.com', category_name: 'CDN 加速', remark: '静态资源', recordcount: 4, expiretime: '2026-11-02 00:00:00', checkstatus: 1, is_notice: 0, addtime: '2024-07-12 09:10:00', cid: 2, is_hide: 0, is_sso: 0 },
  { id: 104, name: 'img-cdn.com', category_name: 'CDN 加速', remark: '图片加速', recordcount: 3, expiretime: '2026-08-21 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2024-07-15 14:02:00', cid: 2, is_hide: 0, is_sso: 0 },
  { id: 105, name: 'shop-example.cn', category_name: '生产环境', remark: '电商主站（含权重解析）', recordcount: 8, expiretime: '2024-01-01 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2024-05-20 08:00:00', cid: 1, is_hide: 0, is_sso: 0 },
  { id: 106, name: 'blog.example.net', category_name: '测试', remark: '', recordcount: 2, expiretime: '', checkstatus: 2, is_notice: 0, addtime: '2024-09-03 16:40:00', cid: 3, is_hide: 0, is_sso: 0 },
  { id: 107, name: 'mail-gateway.com', category_name: '生产环境', remark: '邮件', recordcount: 9, expiretime: '2028-01-15 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2024-04-11 11:11:00', cid: 1, is_hide: 0, is_sso: 0 },
  { id: 108, name: 'dev-internal.local', category_name: '测试', remark: '内网', recordcount: 3, expiretime: '2030-12-31 00:00:00', checkstatus: 0, is_notice: 0, addtime: '2024-10-01 09:00:00', cid: 3, is_hide: 1, is_sso: 0 },
  { id: 109, name: 'promo-2026-autumn-shopping-festival.example.com', category_name: 'CDN 加速', remark: '大促活动页，峰值 QPS 30 万，源站为多活架构', recordcount: 37, expiretime: '2026-11-15 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2025-08-01 09:00:00', cid: 2, is_hide: 0, is_sso: 0 },
  { id: 110, name: 'gov-service.example.gov.cn', category_name: '生产环境', remark: '政务门户（SSO 托管）', recordcount: 12, expiretime: '2029-06-30 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2023-11-11 10:00:00', cid: 1, is_hide: 0, is_sso: 1 },
  { id: 111, name: 'legacy-oa.example.cn', category_name: '测试', remark: '旧 OA，待下线', recordcount: 5, expiretime: '2025-12-31 00:00:00', checkstatus: 2, is_notice: 0, addtime: '2022-03-08 15:20:00', cid: 3, is_hide: 0, is_sso: 0 },
  { id: 112, name: 'edge-assets.example.com', category_name: 'CDN 加速', remark: 'EdgeOne 回源', recordcount: 6, expiretime: '2027-09-09 00:00:00', checkstatus: 1, is_notice: 1, addtime: '2025-01-20 11:00:00', cid: 2, is_hide: 0, is_sso: 0 },
  { id: 113, name: 'staging.example.com', category_name: '测试', remark: '预发环境，禁止外网直接访问', recordcount: 4, expiretime: '2026-10-30 00:00:00', checkstatus: 0, is_notice: 1, addtime: '2025-02-14 09:30:00', cid: 3, is_hide: 1, is_sso: 0 },
  { id: 114, name: 'xn--fiqs8s-example.cn', category_name: '生产环境', remark: '中文域名（Punycode）', recordcount: 3, expiretime: '2027-05-05 00:00:00', checkstatus: 1, is_notice: 0, addtime: '2024-12-12 12:12:00', cid: 1, is_hide: 0, is_sso: 0 },
  { id: 115, name: 'very-long-subdomain-for-cdn-origin-testing.example.com', category_name: 'CDN 加速', remark: '', recordcount: 1, expiretime: '2026-11-08 00:00:00', checkstatus: 1, is_notice: 0, addtime: '2025-03-03 03:03:00', cid: 2, is_hide: 0, is_sso: 0 },
];

// 预览数据补齐账户关联，模拟后端 /domains 的 JOIN 字段
DOMAINS.forEach((d: any, i: number) => {
  const a = DNS_ACCOUNTS[i % DNS_ACCOUNTS.length];
  d.aid = a.id;
  d.account_type = a.type;
  d.account_name = a.name;
});

// 仅用于 Dashboard 计数（取 length）
// cert_mode：none=从未配置；''=用户主动关闭证书管理（不算待配置）；其余为已托管
const CDN_CERT_MODES = ['none', 'none', 'none', 'none', 'certlink', 'certlink', 'certlink', 'freecert', 'freecert', '', ''];
const CDN_ROUTE_NAMES: Record<string, string> = {
  tencent_cdn: '腾讯云 CDN',
  aliyun_cdn: '阿里云 CDN',
  volcengine_cdn: '火山引擎 CDN',
  huawei_cdn: '华为云 CDN',
  baidu_cdn: '百度智能云 CDN',
  qiniu_cdn: '七牛云 CDN',
  baishan_cdn: '白山云 CDN',
  kingsoft_cdn: '金山云 CDN',
  cdnetworks_cdn: 'CDNetworks',
  wangsu_cdn: '网宿 CDN',
};
const CDN_DOMAIN_ROUTES = ['tencent_cdn', 'aliyun_cdn', 'volcengine_cdn', 'huawei_cdn', 'baidu_cdn', 'qiniu_cdn', 'baishan_cdn', 'kingsoft_cdn', 'cdnetworks_cdn', 'wangsu_cdn', 'tencent_cdn'];
const CDN_DOMAIN_AIDS = [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 1];
const CDN_DOMAINS = CDN_CERT_MODES.map((mode, i) => {
  const route = CDN_DOMAIN_ROUTES[i] || 'tencent_cdn';
  return {
    id: 200 + i,
    name: `cdn-${i + 1}.example.com`,
    aid: CDN_DOMAIN_AIDS[i] || 1,
    route,
    routename: CDN_ROUTE_NAMES[route] || route,
    cname: `cdn-${i + 1}.example.com.w.cdngslb.com`,
    origin: i % 2 ? `origin${i + 1}.example.com` : `203.0.113.${10 + i}`,
    origin_type: i % 2 ? 'domain' : 'ipaddr',
    origin_host: '',
    origin_protocol: ['follow', 'http', 'https'][i % 3],
    http_port: 80,
    https_port: 443,
    status: i === 3 ? 'offline' : 'online',
    https_enabled: mode === 'none' ? 0 : 1,
    force_redirect: i % 4 === 0 && mode !== 'none' ? 1 : 0,
    cert_mode: mode,
    access: 'admin',
    access_source: 'admin',
    addtime: `2026-11-${String(10 + i).padStart(2, '0')} 10:00:00`,
    zone_id: null,
  };
});

// 解析记录（RecordTable 展示：类型徽章 / 状态 / 等宽值）
const RECORDS = [
  { RecordId: 'r1', Name: '@', Type: 'A', Value: '203.0.113.10', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '主站', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r2', Name: 'www', Type: 'CNAME', Value: 'example.com.', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r3', Name: 'api', Type: 'A', Value: '203.0.113.21', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: 'API 网关', did: 101, Domain: 'example.com', Weight: 60 },
  { RecordId: 'r4', Name: 'v6', Type: 'AAAA', Value: '2001:db8::a1', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r5', Name: '@', Type: 'MX', Value: 'mail.example.com.', Line: '默认', TTL: 3600, MX: 10, Status: '1', Remark: '邮件', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r6', Name: '@', Type: 'TXT', Value: 'v=spf1 include:spf.example.com ~all', Line: '默认', TTL: 3600, MX: 0, Status: '1', Remark: 'SPF', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r7', Name: 'cdn', Type: 'CNAME', Value: 'edge.tencent.com.', Line: '境外', TTL: 300, MX: 0, Status: '0', Remark: 'CDN 回源', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r8', Name: 'ns1', Type: 'A', Value: '198.51.100.7', Line: '境内', TTL: 600, MX: 0, Status: '1', Remark: '', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r9', Name: '_dmarc', Type: 'TXT', Value: 'v=DMARC1; p=quarantine; rua=mailto:dmarc-reports@example.com; ruf=mailto:forensic@example.com; fo=1; adkim=s; aspf=s; pct=100', Line: '默认', TTL: 3600, MX: 0, Status: '1', Remark: 'DMARC 策略（长文本测试）', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r10', Name: '_sip._tcp', Type: 'SRV', Value: '10 60 5060 sipserver.example.com.', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: 'SIP 服务', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r11', Name: '@', Type: 'CAA', Value: '0 issue "letsencrypt.org"', Line: '默认', TTL: 3600, MX: 0, Status: '1', Remark: '证书颁发限制', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r12', Name: 'go', Type: 'REDIRECT_URL', Value: 'https://www.example.com/promo?utm_source=dns&utm_medium=redirect', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: '短链跳转', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r13', Name: 'legacy', Type: 'FORWARD_URL', Value: 'https://legacy.example.org/', Line: '默认', TTL: 300, MX: 0, Status: '0', Remark: '旧站转发（已停用）', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r14', Name: 'ns2', Type: 'NS', Value: 'ns2.example.com.', Line: '默认', TTL: 86400, MX: 0, Status: '1', Remark: '', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r15', Name: 'test-long-remark', Type: 'A', Value: '203.0.113.99', Line: '电信', TTL: 60, MX: 0, Status: '1', Remark: '这条备注特别长，用于验证表格与移动端卡片在超长中文备注下的换行与省略表现，不应撑破容器', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r16', Name: 'www', Type: 'A', Value: '203.0.113.11', Line: '联通', TTL: 600, MX: 0, Status: '1', Remark: '', did: 101, Domain: 'example.com', Weight: 0 },
  { RecordId: 'r17', Name: 'cdn', Type: 'A', Value: '203.0.113.31', Line: '默认', TTL: 60, MX: 0, Status: '1', Remark: '华东节点', did: 101, Domain: 'example.com', Weight: 50 },
  { RecordId: 'r18', Name: 'cdn', Type: 'A', Value: '203.0.113.32', Line: '默认', TTL: 60, MX: 0, Status: '1', Remark: '华北节点', did: 101, Domain: 'example.com', Weight: 30 },
  { RecordId: 'r19', Name: 'cdn', Type: 'A', Value: '203.0.113.33', Line: '默认', TTL: 60, MX: 0, Status: '1', Remark: '华南节点', did: 101, Domain: 'example.com', Weight: 20 },
  { RecordId: 'r20', Name: 'api', Type: 'A', Value: '203.0.113.22', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: 'API 备节点', did: 101, Domain: 'example.com', Weight: 40 },
  { RecordId: 'r21', Name: 'img', Type: 'A', Value: '203.0.113.41', Line: '境外', TTL: 600, MX: 0, Status: '1', Remark: '', did: 101, Domain: 'example.com', Weight: 70 },
  { RecordId: 'r22', Name: 'img', Type: 'A', Value: '203.0.113.42', Line: '境外', TTL: 600, MX: 0, Status: '1', Remark: '', did: 101, Domain: 'example.com', Weight: 30 },
  { RecordId: 'r101', Name: 'api', Type: 'A', Value: '203.0.113.31', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: 'API 主节点', did: 102, Domain: 'api.example.com', Weight: 0 },
  { RecordId: 'r102', Name: 'api', Type: 'A', Value: '203.0.113.32', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: 'API 备节点', did: 102, Domain: 'api.example.com', Weight: 0 },
  { RecordId: 'r103', Name: 'gw', Type: 'CNAME', Value: 'api.example.com.', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '', did: 102, Domain: 'api.example.com', Weight: 0 },
  { RecordId: 'r104', Name: 'v2', Type: 'A', Value: '203.0.113.33', Line: '境内', TTL: 300, MX: 0, Status: '1', Remark: 'v2 接口', did: 102, Domain: 'api.example.com', Weight: 0 },
  { RecordId: 'r105', Name: 'v2', Type: 'A', Value: '203.0.113.34', Line: '境外', TTL: 300, MX: 0, Status: '1', Remark: 'v2 接口（海外）', did: 102, Domain: 'api.example.com', Weight: 0 },
  { RecordId: 'r106', Name: '_acme-challenge', Type: 'TXT', Value: 'bXlzdXBlcmxvbmdhY21lY2hhbGxlbmdldG9rZW52YWx1ZWZvcnRlc3Rpbmc=', Line: '默认', TTL: 60, MX: 0, Status: '1', Remark: '', did: 102, Domain: 'api.example.com', Weight: 0 },
  { RecordId: 'r201', Name: '@', Type: 'CNAME', Value: 'cdn-static.com.w.cdngslb.com.', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: 'CDN 接入', did: 103, Domain: 'cdn-static.com', Weight: 0 },
  { RecordId: 'r202', Name: 'www', Type: 'CNAME', Value: 'cdn-static.com.w.cdngslb.com.', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '', did: 103, Domain: 'cdn-static.com', Weight: 0 },
  { RecordId: 'r203', Name: '_acme-challenge', Type: 'TXT', Value: 'certificate-validation-token-placeholder-0001', Line: '默认', TTL: 60, MX: 0, Status: '1', Remark: '证书验证', did: 103, Domain: 'cdn-static.com', Weight: 0 },
  { RecordId: 'r204', Name: 'status', Type: 'CNAME', Value: 'statuspage.example.com.', Line: '默认', TTL: 600, MX: 0, Status: '0', Remark: '状态页（暂停）', did: 103, Domain: 'cdn-static.com', Weight: 0 },
  { RecordId: 'r301', Name: 'img', Type: 'CNAME', Value: 'img-cdn.com.edgekey.net.', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: '', did: 104, Domain: 'img-cdn.com', Weight: 0 },
  { RecordId: 'r302', Name: 'static', Type: 'CNAME', Value: 'img-cdn.com.edgekey.net.', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: '', did: 104, Domain: 'img-cdn.com', Weight: 0 },
  { RecordId: 'r303', Name: '@', Type: 'A', Value: '198.51.100.88', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '', did: 104, Domain: 'img-cdn.com', Weight: 0 },
  { RecordId: 'r401', Name: 'shop', Type: 'A', Value: '203.0.113.40', Line: '默认', TTL: 120, MX: 0, Status: '1', Remark: '权重 30', did: 105, Domain: 'shop-example.cn', Weight: 30 },
  { RecordId: 'r402', Name: 'shop', Type: 'A', Value: '203.0.113.41', Line: '默认', TTL: 120, MX: 0, Status: '1', Remark: '权重 50', did: 105, Domain: 'shop-example.cn', Weight: 50 },
  { RecordId: 'r403', Name: 'shop', Type: 'A', Value: '203.0.113.42', Line: '默认', TTL: 120, MX: 0, Status: '1', Remark: '权重 20', did: 105, Domain: 'shop-example.cn', Weight: 20 },
  { RecordId: 'r404', Name: 'pay', Type: 'A', Value: '203.0.113.50', Line: '默认', TTL: 60, MX: 0, Status: '1', Remark: '支付网关', did: 105, Domain: 'shop-example.cn', Weight: 0 },
  { RecordId: 'r405', Name: 'pay', Type: 'A', Value: '203.0.113.51', Line: '默认', TTL: 60, MX: 0, Status: '1', Remark: '支付网关备', did: 105, Domain: 'shop-example.cn', Weight: 0 },
  { RecordId: 'r406', Name: 'm', Type: 'CNAME', Value: 'shop-example.cn.', Line: '默认', TTL: 300, MX: 0, Status: '1', Remark: '移动端', did: 105, Domain: 'shop-example.cn', Weight: 0 },
  { RecordId: 'r407', Name: '@', Type: 'MX', Value: 'mx1.qiye.aliyun.com.', Line: '默认', TTL: 3600, MX: 5, Status: '1', Remark: '', did: 105, Domain: 'shop-example.cn', Weight: 0 },
  { RecordId: 'r408', Name: '@', Type: 'TXT', Value: 'google-site-verification=abcdefghijklmnopqrstuvwxyz0123456789', Line: '默认', TTL: 3600, MX: 0, Status: '1', Remark: '', did: 105, Domain: 'shop-example.cn', Weight: 0 },
  { RecordId: 'r501', Name: '@', Type: 'A', Value: '198.51.100.120', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '', did: 106, Domain: 'blog.example.net', Weight: 0 },
  { RecordId: 'r502', Name: 'www', Type: 'CNAME', Value: 'blog.example.net.', Line: '默认', TTL: 600, MX: 0, Status: '1', Remark: '', did: 106, Domain: 'blog.example.net', Weight: 0 },
];


const ESA_RULE_CONFIGS = {
  RedirectRule: [
    { ruleId: 'rr-001', ruleName: '全站 HTTP → HTTPS 强制跳转', kind: 'RedirectRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'rr-002', ruleName: '旧域名 legacy.example.com 永久重定向到主站', kind: 'RedirectRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'rr-003', ruleName: '移动端 UA 跳转 m.example.com', kind: 'RedirectRule', enabled: false, rules: [{ RuleEnable: 'off' }] },
    { ruleId: 'rr-004', ruleName: '大促期间临时跳转（2026-11-01 至 2026-11-15）', kind: 'RedirectRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
  ],
  HttpsRule: [
    { ruleId: 'ht-001', ruleName: '强制 HTTPS 并启用 HSTS（max-age=31536000）', kind: 'HttpsRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'ht-002', ruleName: 'TLS 最低版本 1.2', kind: 'HttpsRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'ht-003', ruleName: '仅允许 TLS 1.3 的严格模式', kind: 'HttpsRule', enabled: false, rules: [{ RuleEnable: 'off' }] },
  ],
  CacheRule: [
    { ruleId: 'ca-001', ruleName: '静态资源（js/css/图片）缓存 30 天', kind: 'CacheRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'ca-002', ruleName: 'HTML 不缓存，回源校验', kind: 'CacheRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'ca-003', ruleName: 'API 接口绕过缓存', kind: 'CacheRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'ca-004', ruleName: '边缘缓存 1 小时（大促页面临时策略）', kind: 'CacheRule', enabled: false, rules: [{ RuleEnable: 'off' }] },
    { ruleId: 'ca-005', ruleName: '忽略源站 no-cache 头', kind: 'CacheRule', enabled: false, rules: [{ RuleEnable: 'off' }] },
  ],
  TransformRule: [
    { ruleId: 'tr-001', ruleName: '移除响应头 X-Powered-By', kind: 'TransformRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'tr-002', ruleName: '追加 CORS 响应头', kind: 'TransformRule', enabled: true, rules: [{ RuleEnable: 'on' }] },
  ],
  HttpsApplicationConfiguration: [
    {
      ruleId: 'ha-001',
      ruleName: '全站强制 HTTPS 跳转',
      kind: 'HttpsApplicationConfiguration',
      enabled: true,
      rules: [{ RuleName: '全站强制 HTTPS 跳转', RuleEnable: 'on', Rule: 'true', Sequence: 1, HttpsForce: 'on', HttpsForceCode: '308' }],
    },
    {
      ruleId: 'ha-002',
      ruleName: '开启 HSTS（一年）',
      kind: 'HttpsApplicationConfiguration',
      enabled: false,
      rules: [{ RuleName: '开启 HSTS（一年）', RuleEnable: 'off', Rule: '(http.host eq "www.demo-esa.com")', Hsts: 'on', HstsMaxAge: '31536000' }],
    },
  ],
  NetworkOptimization: [
    { ruleId: 'no-001', ruleName: '开启 Brotli 压缩', kind: 'NetworkOptimization', enabled: true, rules: [{ RuleEnable: 'on' }] },
    { ruleId: 'no-002', ruleName: 'HTTP/3 与 0-RTT', kind: 'NetworkOptimization', enabled: true, rules: [{ RuleEnable: 'on' }] },
  ],
};

// EdgeOne 演示规则（与官方 RuleEngineItem 结构一致，用于预览规则引擎）
const EO_RULE_LIST = [
  {
    ruleId: 'eo-rule-001',
    ruleName: '静态资源长缓存，接口不缓存',
    enabled: true,
    status: 'enable',
    priority: 1,
    description: ['静态资源缓存 30 天，动态接口保持回源'],
    branches: [
      {
        Condition: "${http.request.host} in ['www.demo-eo.com', 'api.demo-eo.com']",
        SubRules: [
          {
            Branches: [
              {
                Condition: "${http.request.uri.path} starts_with '/static/'",
                Actions: [{ Name: 'Cache', CacheParameters: { CustomTime: { Switch: 'on', IgnoreCacheControl: 'on', CacheTime: 2592000 } } }],
              },
            ],
            Description: ['静态资源缓存 30 天'],
          },
          {
            Branches: [
              {
                Condition: "${http.request.uri.path} starts_with '/api/'",
                Actions: [{ Name: 'Cache', CacheParameters: { NoCache: { Switch: 'on' } } }],
              },
            ],
            Description: ['接口不缓存，直接回源'],
          },
        ],
      },
    ],
  },
  {
    ruleId: 'eo-rule-002',
    ruleName: '开启 HTTP/2 与智能压缩',
    enabled: false,
    status: 'disable',
    priority: 2,
    description: ['全站启用 HTTP/2 与 Brotli/Gzip 压缩'],
    branches: [
      {
        Condition: '',
        Actions: [
          { Name: 'HTTP2', HTTP2Parameters: { Switch: 'on' } },
          { Name: 'Compression', CompressionParameters: { Switch: 'on', Algorithms: ['gzip', 'brotli'] } },
        ],
      },
    ],
  },
];

const WEIGHT_ROWS = [
  { rr: 'shop', SubDomain: 'shop.shop-example.cn', Open: true, Type: 'A', Line: '默认' },
  { rr: 'pay', SubDomain: 'pay.shop-example.cn', Open: false, Type: 'A', Line: '默认' },
  { rr: 'api', SubDomain: 'api.shop-example.cn', Open: true, Type: 'A', Line: '境内' },
];

// 阿里云主账号下的权重分组（example.com）
const WEIGHT_ROWS_101 = [
  { rr: 'cdn', SubDomain: 'cdn.example.com', Open: true, Type: 'A', Line: '默认' },
  { rr: 'api', SubDomain: 'api.example.com', Open: true, Type: 'A', Line: '默认' },
  { rr: 'img', SubDomain: 'img.example.com', Open: false, Type: 'A', Line: '境外' },
];

// 域名别名（DNSPod）
const DOMAIN_ALIASES: any[] = [
  { DomainAliasId: 1, DomainAlias: 'example.net' },
  { DomainAliasId: 2, DomainAlias: 'shop-example.cn' },
];

// 解析变更日志（按域名生成，倒序）
const LOG_TEMPLATES = [
  '新增 A 记录 cdn → 203.0.113.31（权重 50）',
  '调整权重 cdn：50 / 30 / 20',
  '修改 A 记录 api：203.0.113.21 → 203.0.113.23',
  '暂停 CNAME 记录 www',
  '新增 TXT 记录 _acme-challenge → 证书验证',
  '删除 TXT 记录 _acme-challenge（验证完成）',
  '修改 MX 记录 @：10 → 20',
  '启用 A 记录 img（境外线路）',
  '修改 TTL www：600 → 300',
  '新增 CNAME 记录 shop → shop.cdn.example.com',
  '停用 A 记录 test-long-remark',
  '修改 A 记录 cdn → 203.0.113.33（华南节点上线）',
];
const RECORD_LOGS = Array.from({ length: 46 }, (_, i) => {
  const d = new Date(2026, 11, 3, 20, 40);
  d.setMinutes(d.getMinutes() - i * 197);
  const p = (n: number) => String(n).padStart(2, '0');
  return {
    UpdateTime: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`,
    Remark: LOG_TEMPLATES[i % LOG_TEMPLATES.length],
  };
});

// 用户列表（UserList：{ list, total }）
const USERS = [
  { id: 1, username: 'admin', level: 2, is_super: 1, is_api: 1, stat_cache: 0, regtime: '2024-01-01 10:00:00', lasttime: '2026-10-10 09:12:00', status: 1 },
  { id: 2, username: 'ops', level: 2, is_super: 0, is_api: 1, stat_cache: 0, regtime: '2024-03-15 11:00:00', lasttime: '2026-10-09 18:40:00', status: 1 },
  { id: 3, username: 'viewer', level: 1, is_super: 0, is_api: 0, stat_cache: 1, regtime: '2024-06-20 14:00:00', lasttime: '2026-10-08 08:20:00', status: 1 },
  { id: 4, username: 'test', level: 1, is_super: 0, is_api: 0, stat_cache: 0, regtime: '2024-09-02 16:00:00', lasttime: '2026-09-30 12:00:00', status: 0 },
];

// 通知渠道（/api/notify/overview）：形状与后端一致——六个真实渠道、七个真实事件
const notifyPad = (n: number) => String(n).padStart(2, '0');
const notifyAt = (d: Date) =>
  `${d.getFullYear()}-${notifyPad(d.getMonth() + 1)}-${notifyPad(d.getDate())} ${notifyPad(d.getHours())}:${notifyPad(d.getMinutes())}:${notifyPad(d.getSeconds())}`;

const NOTIFY_EVENTS: any[] = [
  { key: 'monitor.alert', label: '解析容灾告警', level: 'error', hint: '拨测失败并触发切换、暂停或仅通知' },
  { key: 'monitor.recover', label: '解析恢复正常', level: 'info', hint: '异常域名探测恢复' },
  { key: 'domain.expiring', label: '域名即将到期', level: 'warn', hint: '按「到期提醒天数」扫描出的域名' },
  { key: 'cert.order.issued', label: '证书签发成功', level: 'info', hint: 'ACME 签发完成并保存' },
  { key: 'cert.order.failed', label: '证书签发失败', level: 'error', hint: '校验失败或签发接口报错' },
  { key: 'cert.deploy.success', label: '证书部署成功', level: 'info', hint: '证书已写入目标面板/云产品' },
  { key: 'cert.deploy.failed', label: '证书部署失败', level: 'error', hint: '连接、权限或写入失败' },
];

const NOTIFY_CHANNEL_RAW: any[] = [
  {
    key: 'email', label: '邮件', kind: 'email', vendor: 'SMTP / Sendcloud / 阿里云邮',
    target: 'op***om', detail: 'smtp.example.com:465', enabled: true, status: 'ok', sent24h: 18, failed24h: 0,
    lastAgo: 26, lastOk: true, lastError: '', limit: 0,
    shape: [0, 0, 0, 0, 0, 1, 1, 2, 3, 3, 2, 1, 2, 2, 1, 1, 2, 1, 1, 1, 0, 0, 0, 0], failHours: [], tripped: false,
    config: { host: 'smtp.example.com', port: '465', user: 'alert@example.com', pass: '**********', to: 'ops@example.com' },
  },
  {
    key: 'wechat', label: '微信推送', kind: 'im', vendor: 'WxPusher',
    target: 'AT***9K', detail: 'WxPusher 推送', enabled: true, status: 'ok', sent24h: 9, failed24h: 0,
    lastAgo: 42, lastOk: true, lastError: '', limit: 0,
    shape: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0], failHours: [], tripped: false,
    config: { appToken: '**********', appUid: 'AT_xxx' },
  },
  {
    key: 'telegram', label: 'Telegram', kind: 'im', vendor: 'Bot API',
    target: '28***41', detail: 'Telegram Bot API', enabled: true, status: 'ok', sent24h: 7, failed24h: 0,
    lastAgo: 55, lastOk: true, lastError: '', limit: 0,
    shape: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0], failHours: [], tripped: false,
    config: { token: '**********', chat: '-1002****41', proxy: '0', proxyUrl: '' },
  },
  {
    key: 'qqbot', label: 'QQ 机器人', kind: 'im', vendor: '官方 Bot',
    target: '未配置 OpenID', detail: 'QQ 官方机器人', enabled: false, status: 'off', sent24h: 0, failed24h: 0,
    lastAgo: 0, lastOk: true, lastError: '', limit: 0,
    shape: Array.from({ length: 24 }, () => 0), failHours: [], tripped: false,
    config: { appId: '', appSecret: '', openId: '' },
  },
  {
    key: 'webhook', label: '群机器人', kind: 'webhook', vendor: '钉钉 / 企微 / 飞书',
    target: 'oapi.dingtalk.com/robot/send', detail: '按域名自动适配钉钉 / 企微 / 飞书', enabled: true, status: 'warn', sent24h: 12, failed24h: 1,
    lastAgo: 17, lastOk: true, lastError: '请求过于频繁（errcode 130101）', limit: 0,
    shape: [0, 0, 0, 0, 0, 0, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], failHours: [13], tripped: false,
    config: { url: 'https://oapi.dingtalk.com/robot/send?access_token=8f2c', user: '' },
  },
  {
    key: 'custom', label: '自定义 Webhook', kind: 'webhook', vendor: 'HTTP',
    target: 'hooks.internal.example.com/dns', detail: 'POST · application/json', enabled: true, status: 'error', sent24h: 4, failed24h: 2,
    lastAgo: 34, lastOk: false, lastError: '请求失败，HTTP状态码：502', limit: 0,
    shape: [0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], failHours: [8, 13], tripped: false,
    config: {
      url: 'https://hooks.internal.example.com/dns', method: 'POST', contentType: 'application/json',
      headers: '', body: '{"title":"{title}","content":"{content}"}', format: 'text',
    },
  },
];

let NOTIFY_ROUTES: any[] = [];
for (const ev of NOTIFY_EVENTS) {
  for (const ch of NOTIFY_CHANNEL_RAW) {
    NOTIFY_ROUTES.push({ event: ev.key, channel: ch.key, on: !(ev.key === 'cert.deploy.success' && ch.key === 'webhook') });
  }
}

let NOTIFY_SILENCE = { enabled: true, from: '23:00', to: '08:00', onlyError: true };
const NOTIFY_POLICY = { retryAttempts: 3, timeoutMs: 15000, concurrency: 2, queueMax: 500 };

const NOTIFY_DELIVERIES: any[] = [
  { id: 7012, channel: 'email', event: 'cert.order.issued', ok: true, ms: 812, title: 'shop-example.cn域名SSL证书签发成功通知' },
  { id: 7011, channel: 'webhook', event: 'monitor.alert', ok: true, ms: 214, title: 'DNS容灾切换-发生告警通知' },
  { id: 7010, channel: 'wechat', event: 'domain.expiring', ok: true, ms: 188, title: '您有2个域名即将在7天后到期' },
  { id: 7009, channel: 'custom', event: 'monitor.alert', ok: false, ms: 15003, title: 'DNS容灾切换-发生告警通知', error: '请求失败，HTTP状态码：502' },
  { id: 7008, channel: 'telegram', event: 'cert.deploy.failed', ok: true, ms: 391, title: '宝塔面板SSL证书部署失败通知' },
  { id: 7007, channel: 'webhook', event: 'monitor.recover', ok: true, ms: 203, title: 'DNS容灾切换-恢复正常通知' },
].map((d, i) => ({
  ...d,
  at: notifyAt(new Date(Date.now() - [6, 17, 34, 49, 72, 96][i] * 60000)),
  target: NOTIFY_CHANNEL_RAW.find((c: any) => c.key === d.channel)?.label || d.channel,
  tries: 1,
  merged: 1,
  error: d.error || '',
}));

function notifyChannels() {
  return NOTIFY_CHANNEL_RAW.map((c: any) => ({
    ...c,
    hours: c.shape.slice(),
    failHours: c.failHours.slice(),
    lastAt: c.lastAgo ? notifyAt(new Date(Date.now() - c.lastAgo * 60000)) : '',
  }));
}

function notifyOverview() {
  const channels = notifyChannels();
  const sent24h = channels.reduce((a: any, c: any) => a + c.sent24h, 0);
  const failed24h = channels.reduce((a: any, c: any) => a + c.failed24h, 0);
  const enabledChannels = channels.filter((c: any) => c.enabled);
  const deadEvents = NOTIFY_EVENTS.filter(
    (e: any) => !enabledChannels.some((c: any) => NOTIFY_ROUTES.some((r: any) => r.event === e.key && r.channel === c.key && r.on)),
  ).length;
  return {
    channels,
    events: NOTIFY_EVENTS,
    routes: NOTIFY_ROUTES,
    deliveries: NOTIFY_DELIVERIES,
    silence: NOTIFY_SILENCE,
    policy: NOTIFY_POLICY,
    kpi: {
      channels: channels.length,
      enabled: enabledChannels.length,
      tripped: 0,
      sent24h,
      failed24h,
      successRate: sent24h + failed24h ? Math.round((sent24h / (sent24h + failed24h)) * 1000) / 10 : 0,
      pendingRetry: 0,
      deadEvents,
    },
    meta: { tookMs: 12 },
  };
}

// 集成与 API（/api/api-keys）：与后端 api_key 表同形（key_prefix / scopes / ip_allowlist / active / expires_at）
const itDaysAgo = (n: number) => notifyAt(new Date(Date.now() - n * 86400000));
const itMinsAgo = (n: number) => notifyAt(new Date(Date.now() - n * 60000));
const API_KEY_MODULES = [
  'auth', 'apikeys', 'dns', 'cdn', 'cert', 'deploy', 'cloudflare', 'monitor',
  'schedule', 'optimize', 'dnscheck', 'expire', 'backup', 'vault', 'users',
  'system', 'audit', 'jobs', 'events', 'general', 'mcp',
];

const MOCK_API_KEYS: any[] = [
  {
    id: 4, uid: 1, name: '监控拨测', key_prefix: 'dnsmgr_9Kx2aQ', scopes: ['dns:read'],
    ip_allowlist: ['10.0.4.0/24'], active: 1, expires_at: null,
    last_used_at: itMinsAgo(0.5), last_used_ip: '10.0.4.11',
    created_at: itDaysAgo(210), revoked_at: null,
  },
  {
    id: 3, uid: 1, name: 'CI 部署流水线', key_prefix: 'dnsmgr_T4m8Zp', scopes: ['dns:*', 'cert:read', 'cdn:write'],
    ip_allowlist: ['203.0.113.0/24', '198.51.100.7'], active: 1, expires_at: itDaysAgo(-12),
    last_used_at: itMinsAgo(4), last_used_ip: '203.0.113.88',
    created_at: itDaysAgo(96), revoked_at: null,
  },
  {
    id: 2, uid: 1, name: 'MCP · Claude Desktop', key_prefix: 'dnsmgr_7Bq1Wn', scopes: ['dns:read', 'dns:write'],
    ip_allowlist: [], active: 1, expires_at: itDaysAgo(-90),
    last_used_at: itMinsAgo(12), last_used_ip: '198.51.100.24',
    created_at: itDaysAgo(38), revoked_at: null,
  },
  {
    id: 1, uid: 1, name: '旧版同步脚本', key_prefix: 'dnsmgr_2Cv9Rr', scopes: ['*'],
    ip_allowlist: [], active: 0, expires_at: null,
    last_used_at: itDaysAgo(41), last_used_ip: '198.51.100.91',
    created_at: itDaysAgo(420), revoked_at: itDaysAgo(21),
  },
];

const MOCK_API_LEGACY = { enabled: true, prefix: 'a1b2c3…' };

function mockApiKeyExpired(row: any): boolean {
  if (!row.expires_at) return false;
  const ts = new Date(String(row.expires_at).replace(' ', 'T')).getTime();
  return Number.isFinite(ts) && ts < Date.now();
}

function mockApiKeyPrefix(): string {
  const pool = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'dnsmgr_';
  for (let i = 0; i < 7; i++) out += pool[Math.floor(Math.random() * pool.length)];
  return out;
}

function mockApiKeySecret(): string {
  const pool = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
  let out = 'dnsmgr_';
  for (let i = 0; i < 32; i++) out += pool[Math.floor(Math.random() * pool.length)];
  return out;
}

function mockApiKeyExpireValue(v: any): string | null {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  return s.length <= 10 ? `${s} 23:59:59` : s;
}

// 备份与恢复（/api/backup/overview）：与后端 backup_job / backup_destination / backup_schedule 同形
const bpPad = (n: number) => String(n).padStart(2, '0');
const bpAt = (d: Date) =>
  `${d.getFullYear()}-${bpPad(d.getMonth() + 1)}-${bpPad(d.getDate())} ${bpPad(d.getHours())}:${bpPad(d.getMinutes())}:${bpPad(d.getSeconds())}`;
const bpAgo = (min: number) => bpAt(new Date(Date.now() - min * 60000));
const bpNext = (h: number, m: number, weekday = 0) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  if (weekday) {
    const cur = d.getDay() === 0 ? 7 : d.getDay();
    let delta = weekday - cur;
    if (delta <= 0) delta += 7;
    d.setDate(d.getDate() + delta);
  } else if (d.getTime() <= Date.now()) {
    d.setDate(d.getDate() + 1);
  }
  return bpAt(d);
};

const BACKUP_JOBS: any[] = [
  {
    id: 305, kind: 'schedule', scope: 'site', status: 'success', file_name: 'site-20261215-030002-9f3a1c.dnsmgrbk',
    file_size: 214 * 1024 ** 2, dest: 'local', dest_id: 0, include_logs: 1, schedule_id: 1, error: null,
    created_at: bpAgo(1140), finished_at: bpAgo(1139.3),
  },
  {
    id: 304, kind: 'schedule', scope: 'site', status: 'success', file_name: 'site-20261214-030004-4b71de.dnsmgrbk',
    file_size: 212 * 1024 ** 2, dest: 's3', dest_id: 2, include_logs: 1, schedule_id: 1, error: null,
    created_at: bpAgo(2580), finished_at: bpAgo(2579.2),
  },
  {
    id: 303, kind: 'manual', scope: 'site', status: 'success', file_name: 'site-20261213-102210-7c02aa.dnsmgrbk',
    file_size: 210 * 1024 ** 2, dest: 'local', dest_id: 0, include_logs: 1, schedule_id: 0, error: null,
    created_at: bpAgo(4024), finished_at: bpAgo(4023.3),
  },
  {
    id: 302, kind: 'schedule', scope: 'site', status: 'failed', file_name: '', file_size: 0,
    dest: 'webdav', dest_id: 1, include_logs: 1, schedule_id: 1,
    error: 'WebDAV 上传超时（60 秒），本地副本已保留，可直接用于恢复',
    created_at: bpAgo(5460), finished_at: bpAgo(5459.9),
  },
  {
    id: 301, kind: 'pre_restore', scope: 'site', status: 'success', file_name: 'site-20261211-221003-pre.dnsmgrbk',
    file_size: 205 * 1024 ** 2, dest: 'local', dest_id: 0, include_logs: 1, schedule_id: 0, error: null,
    created_at: bpAgo(7000), finished_at: bpAgo(6999.4),
  },
  {
    id: 300, kind: 'manual', scope: 'site', status: 'success', file_name: 'site-20261210-090118-0d5c77.dnsmgrbk',
    file_size: 203 * 1024 ** 2, dest: 'local', dest_id: 0, include_logs: 1, schedule_id: 0, error: null,
    created_at: bpAgo(8500), finished_at: bpAgo(8499.4),
  },
];

const BACKUP_DESTS: any[] = [
  {
    id: 2, name: '阿里云 OSS · 北京', type: 's3',
    config: { endpoint: 'https://oss-cn-beijing.aliyuncs.com', region: 'oss-cn-beijing', bucket: 'dnsmgr-backup', prefix: 'site', accessKeyId: 'LTAI5tE2Ck9x', secretAccessKey: '**********' },
    enabled: 1, last_test_at: bpAgo(1132), last_test_ok: 1, last_test_msg: '连接成功', addtime: bpAgo(1440 * 30),
  },
  {
    id: 1, name: '坚果云 WebDAV', type: 'webdav',
    config: { url: 'https://dav.example.com/dnsmgr/', username: 'ops@example.com', password: '**********' },
    enabled: 1, last_test_at: bpAgo(1440), last_test_ok: 0, last_test_msg: '连接失败（HTTP 404）：目录不存在或无权访问',
    addtime: bpAgo(1440 * 20),
  },
];

const BACKUP_SCHEDULES: any[] = [
  {
    id: 1, name: '每日全站备份', freq: 'daily', hour: 3, minute: 0, weekday: 1, include_logs: 1,
    dest_id: 0, keep_count: 7, keep_days: 30, enabled: 1, next_run: bpNext(3, 0),
    last_run: bpAgo(1140), last_result: '成功', addtime: bpAgo(1440 * 30),
  },
  {
    id: 2, name: '每周异地归档', freq: 'weekly', hour: 4, minute: 30, weekday: 7, include_logs: 1,
    dest_id: 2, keep_count: 4, keep_days: 60, enabled: 0, next_run: bpNext(4, 30, 7),
    last_run: bpAgo(1440 * 5), last_result: '成功', addtime: bpAgo(1440 * 12),
  },
];

const BACKUP_KEY = { configured: true, managedByEnv: false };
const BACKUP_RESTORE: any = { running: false, stage: '', message: '', startedAt: 0, finishedAt: 0, ok: false, maintenance: false };
let backupSeq = 306;

function backupVerifyTables(): Record<string, any> {
  const t = (n: number) => ({ inserted: n, reused: 0, skipped: 0, dropped: 0 });
  return {
    config: t(38), announcement: t(2), user: t(3), user_vault: t(2), api_key: t(2), domain: t(12),
    account: t(4), cdn_account: t(2), cdn_domain: t(6), cert_account: t(2), cert_order: t(5),
    cert_deploy: t(3), sctask: t(3), dmtask: t(2), optimizeip: t(1), audit_log: t(1860),
    backup_destination: t(2), backup_schedule: t(2),
  };
}

function backupVerify(jobId: number) {
  const job = BACKUP_JOBS.find((j) => j.id === Number(jobId));
  if (!job) return null;
  const tables = backupVerifyTables();
  let totalRows = 0;
  for (const x of Object.values(tables)) totalRows += Number(x.inserted || 0);
  return {
    jobId: job.id,
    fileName: job.file_name,
    size: job.file_size,
    createdAt: job.created_at,
    archiveCreatedAt: job.created_at,
    appVersion: '1.37.8',
    scope: job.scope || 'site',
    tables,
    warnings: [],
    totalRows,
    tableCount: Object.keys(tables).length,
  };
}

function backupOverview() {
  const jobs = BACKUP_JOBS.map((j) => ({ ...j }));
  const summary: Record<string, number> = {};
  for (const j of jobs) summary[j.status] = (summary[j.status] || 0) + 1;
  const successJobs = jobs.filter((j) => j.status === 'success');
  const lastSuccess = successJobs.find((j) => j.file_name) || null;
  const earliest = successJobs.length ? successJobs[successJobs.length - 1].created_at : '';
  return {
    jobs,
    total: jobs.length,
    summary,
    last_success_at: lastSuccess?.created_at || '',
    last_success: lastSuccess
      ? { id: lastSuccess.id, file_name: lastSuccess.file_name, file_size: lastSuccess.file_size, created_at: lastSuccess.created_at, finished_at: lastSuccess.finished_at }
      : null,
    earliest_success_at: earliest,
    dests: BACKUP_DESTS.map((d) => ({ ...d, config: { ...d.config } })),
    schedules: BACKUP_SCHEDULES.map((s) => ({ ...s })),
    key: { ...BACKUP_KEY },
    restore: { ...BACKUP_RESTORE },
  };
}

// 用户与权限（/users/overview）：角色、双重验证、权限矩阵
const USER_ROLES = [
  { key: 'owner', name: '超级管理员', desc: '全部权限，含成员、系统参数与超级管理员账号管理', tone: 'violet' },
  { key: 'ops', name: '管理员', desc: '可管理域名、证书、部署、凭据与普通成员，不能管理超级管理员', tone: 'ok' },
  { key: 'viewer', name: '普通用户', desc: '按域名授权范围访问；授权内可读写，只读授权只能查看', tone: 'neutral' },
];

const USER_MATRIX = [
  {
    group: '域名与解析',
    items: [
      { label: '查看域名与记录', owner: 'yes', ops: 'yes', viewer: 'yes' },
      { label: '新增 / 修改记录', owner: 'yes', ops: 'yes', viewer: 'no' },
      { label: '删除记录', owner: 'yes', ops: 'yes', viewer: 'no' },
      { label: '批量导入 / 跨域名复制', owner: 'yes', ops: 'yes', viewer: 'no' },
    ],
  },
  {
    group: '证书',
    items: [
      { label: '查看证书与到期', owner: 'yes', ops: 'yes', viewer: 'yes' },
      { label: '申请 / 续签', owner: 'yes', ops: 'yes', viewer: 'no' },
      { label: '下载私钥', owner: 'yes', ops: 'yes', viewer: 'no' },
      { label: '吊销证书', owner: 'yes', ops: 'yes', viewer: 'no' },
    ],
  },
  {
    group: '自动化',
    items: [
      { label: '查看任务与运行记录', owner: 'yes', ops: 'yes', viewer: 'yes' },
      { label: '启停 / 立即运行', owner: 'yes', ops: 'yes', viewer: 'no' },
      { label: '新建 / 修改参数', owner: 'yes', ops: 'yes', viewer: 'no' },
    ],
  },
  {
    group: '站点',
    items: [
      { label: '查看站点与流量', owner: 'yes', ops: 'yes', viewer: 'yes' },
      { label: '刷新缓存 / 修改配置', owner: 'yes', ops: 'yes', viewer: 'no' },
    ],
  },
  {
    group: '系统',
    items: [
      { label: '成员与角色', owner: 'yes', ops: 'no', viewer: 'no' },
      { label: '服务商凭据', owner: 'yes', ops: 'read', viewer: 'no' },
      { label: '系统参数', owner: 'yes', ops: 'no', viewer: 'no' },
      { label: '审计日志', owner: 'yes', ops: 'yes', viewer: 'read' },
      { label: '导出数据', owner: 'yes', ops: 'yes', viewer: 'yes' },
    ],
  },
];

const USER_DIR: any[] = [
  { id: 1, username: 'admin', name: 'Admin', email: 'admin@example.com', role: 'owner', status: 1, pending: false, twofa: true, lastIp: '203.0.113.10', client: 'Chrome · macOS', regtime: '2024-01-01 10:00:00', lasttime: '2026-12-04 22:12:00' },
  { id: 2, username: 'ops', name: 'ops', email: 'ops@example.com', role: 'ops', status: 1, pending: false, twofa: true, lastIp: '203.0.113.42', client: 'Chrome · Windows', regtime: '2024-03-15 11:00:00', lasttime: '2026-12-04 21:12:00' },
  { id: 3, username: 'dev', name: 'dev', email: 'dev@example.com', role: 'ops', status: 1, pending: false, twofa: true, lastIp: '198.51.100.24', client: 'Edge · Windows', regtime: '2024-06-20 14:00:00', lasttime: '2026-12-04 19:28:00' },
  { id: 4, username: 'auditor', name: 'auditor', email: 'audit@example.com', role: 'viewer', status: 1, pending: false, twofa: true, lastIp: '198.51.100.77', client: 'Firefox · Linux', regtime: '2025-02-11 09:30:00', lasttime: '2026-12-04 20:41:00' },
  { id: 5, username: 'viewer', name: 'viewer', email: 'view@example.com', role: 'viewer', status: 1, pending: false, twofa: false, lastIp: '198.51.100.91', client: 'Chrome · Android', regtime: '2025-08-02 16:00:00', lasttime: '2026-11-12 10:02:00' },
  { id: 6, username: 'test', name: 'test', email: 'test@example.com', role: 'viewer', status: 0, pending: false, twofa: false, lastIp: '203.0.113.66', client: 'Safari · iOS', regtime: '2026-09-02 16:00:00', lasttime: '2026-09-30 12:00:00' },
  { id: 7, username: 'newops', name: 'newops', email: 'newops@example.com', role: 'ops', status: 1, pending: true, twofa: false, lastIp: '', client: '', regtime: '2026-12-04 21:40:00', lasttime: '' },
];

function userOverview() {
  const now = Date.now();
  const ts = (v: string) => (v ? new Date(String(v).replace(' ', 'T')).getTime() : 0);
  const members = USER_DIR.filter((u) => !u.pending);
  const roles = USER_ROLES.map((r) => ({
    ...r,
    members: members.filter((u) => u.role === r.key).length,
    avatars: members.filter((u) => u.role === r.key).map((u) => u.name),
  }));
  return {
    users: USER_DIR,
    roles,
    matrix: USER_MATRIX,
    kpi: {
      members: members.length,
      admins: members.filter((u) => u.role === 'owner' || u.role === 'ops').length,
      twofa: members.filter((u) => u.twofa).length,
      active7d: members.filter((u) => ts(u.lasttime) >= now - 7 * 86400000).length,
      pending: USER_DIR.filter((u) => u.pending).length,
      disabled: members.filter((u) => !u.status).length,
    },
    me: 1,
    meta: { tookMs: 86 },
  };
}

// 证书订单（CertOrder：status 3=已签发, 1/2=进行中, end_day=剩余天数）
// 演示用自签证书与私钥（仅 mock 预览，用于验证在线预览、复制与浏览器本地 PFX 兜底）
const CERT_DEMO_CRT = `-----BEGIN CERTIFICATE-----
MIIDOTCCAiGgAwIBAgIUV8P7z27f1HARt5+PEzxm383uNy4wDQYJKoZIhvcNAQEL
BQAwLDEUMBIGA1UEAwwLZXhhbXBsZS5jb20xFDASBgNVBAoMC0F1cm9yYSBEZW1v
MB4XDTI2MTIyNjEwNDAyNFoXDTI3MDMyNjEwNDAyNFowLDEUMBIGA1UEAwwLZXhh
bXBsZS5jb20xFDASBgNVBAoMC0F1cm9yYSBEZW1vMIIBIjANBgkqhkiG9w0BAQEF
AAOCAQ8AMIIBCgKCAQEAykcOkktGrYoignUD9JU0CYIPZIW/sBTgum1Y0WZ3CE/5
uWOkEkw6Lr+q8jGA5Ors35YSklxUsriyBaeCcxa9vi/nGuj/U71QX1y1c3BUm1cc
0E1p8z18Wn1fFm5Aa7/yt6WK5+FGSFOaYcqssg4qrATSwtfoW9KLnWAuEPk5loyg
ZKAKywhOM+4kBIRH/Qo40WJza6x3E2ZZuvyG6B1NpqDLbuqY1DRMLYO3Gv99qhBl
lP1bOFh15KiDX2qRfm9QvrH//mp0GmsZNoL89w10fr1g7ceFiLHDccskdZfTeP20
f3MrU9QdxJ1kob0EaTBud6o76hN8H4yJWly3yepmiQIDAQABo1MwUTAdBgNVHQ4E
FgQUrH0kmPGSz92FKycV16vhs9hRFBwwHwYDVR0jBBgwFoAUrH0kmPGSz92FKycV
16vhs9hRFBwwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEASVRk
MgkJwHaq816PCQYVwW0XGQef/rnSUXsBqDp1bOPvgHfAc7sdeQ2fP0wSXFEtIPNl
At17MEKhkyes/VdAuSV1XSVX0CHAOL99/B8M8G379HOmOMV429J5WHDcNhNmzqdY
d0TeoBZT3usdOeSmetaSMsy0ZOllgtK3obhXD/mosWLxBKklDcDKx3LDtsvfqiWr
RYiKtprUW8pcf74q2yUJ5DDBTiavFM+fCeaVktOUbivSte0lHrzOKnrVM0zVjn1z
t+OuihiHbX9567QR40EbjP2/rkVYtUNej1ww5prRT72JJ2psH97ZZ7g6C0mqxelG
9wrXwl7GVMbKKexByw==
-----END CERTIFICATE-----`;
const CERT_DEMO_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDKRw6SS0atiiKC
dQP0lTQJgg9khb+wFOC6bVjRZncIT/m5Y6QSTDouv6ryMYDk6uzflhKSXFSyuLIF
p4JzFr2+L+ca6P9TvVBfXLVzcFSbVxzQTWnzPXxafV8WbkBrv/K3pYrn4UZIU5ph
yqyyDiqsBNLC1+hb0oudYC4Q+TmWjKBkoArLCE4z7iQEhEf9CjjRYnNrrHcTZlm6
/IboHU2moMtu6pjUNEwtg7ca/32qEGWU/Vs4WHXkqINfapF+b1C+sf/+anQaaxk2
gvz3DXR+vWDtx4WIscNxyyR1l9N4/bR/cytT1B3EnWShvQRpMG53qjvqE3wfjIla
XLfJ6maJAgMBAAECggEAU55UM73SleLIqU1eOTmErXmKi2+O8mdvDyIs2UOWaWVG
QpEiPj4svy6UqFI2imtjSHptavuoN8mKLjQ1BQadoYWD7+fpxOA53XIhwHrrPtwg
GSwnZFpCkdXJ/SfOkbxjxe81IO5Lc5K7+zkhcunQUhQcXFeMwoijFoewA2xDliwG
1xdtvEXk0OqKxGGS4uXm06+yKKLeHse2fYPYfyDnKIaxZ8nQVEtpYY8lIcozS4xj
tgPqkX8fmectew/aOdKxqU798GPn713EuTkhKFIGhb0OG4Al7DZ+XjKFk/y23G2+
QTyGspgShSTgEm8XH0cjsCpJCz5zwpnkyuBnUt30UQKBgQD9ZFXJ2lI0G+GeU6il
K3E5WuOry9bUeN8O22mcd6IThwXRr+E1xyVIYgrfFZ9v9LYPXH/ieNTsqQqgry9B
77AkRmVIphCZZ+G1g/lWDqEOlMoXoswYbpupprEk3Lo5lRO2ZQesSlwdWgN1/pCF
u9D195HxlfaPRYLAcA8gGDdY+wKBgQDMXApBW96l4QW4w9QyZ9V0/zivu8HEAC96
TBFAqhIqzVdgRDQPC7z6rTEKqQsJnBt8tpW7XwBx+lpFshvjoYX0JvQ9fjTPXXoe
WWUBClXObNiHAqenfrx1mJie9sUU6L8RRqdxcDaGxhN57SaVck/70G7VmLg0iv0g
5lK2URPvSwKBgQD7eGfrO0/5hvISPtRPlx123ky0YkeB9bLo+7eEIPYoiwerYfEP
fePyQdqoKr1gTmugMxx3lZM6i0iQz0sHFOiqF3LM9oHivMWzbpY0YbBU2DT34AjM
9nhllZiYDLaEDv7RNNK4mdNxDbQBlfG3xv1KHbgpGbrn1QQ+Fvfr0hyboQKBgGlv
Awt9bn1+fwk4X34x+/sEwiZIZEvPHK+oFy6ZkA3tKytLhOBOWg2q1SZ+2Gb412Wc
fdvRw9UKKRDUN3dVmlrAzjn7pxtlSt/llyrWPjbmCUB+qijMRkcVl4hMIJoNCqbL
IRBxqHAYOWwqYkGwXHu6qbQhusfA/Z+/tOTDJ9nJAoGBAI7Qn/ZUTen/YatuvbEV
U3K7mHSYxsjxMpXLsHF/ANF3SXzKiF7R3cv1VKWiP9YNBDi3T0A5mQiFLE+FGcCA
JvZILzepM6kin1E5Q2MnjEX79ptKglBS+WSw1Nk0aL427FI18M18lKIgUwWlw0at
WvK09uqIjN7TinmdQVTELe6z
-----END PRIVATE KEY-----`;

const CERT_ORDERS = [
  { id: 1, aid: 1, type: 'letsencrypt', typename: "Let's Encrypt", keytype: 'RSA', keysize: '2048', domains: ['example.com', 'www.example.com'], status: 3, expiretime: '2027-01-12', end_day: 41, isauto: 1, issuer: "Let's Encrypt R3", issuetime: '2026-10-14', addtime: '2026-10-14 03:20:00', error: '' },
  { id: 2, aid: 1, type: 'letsencrypt', typename: "Let's Encrypt", keytype: 'ECDSA', keysize: '256', domains: ['api.example.com'], status: 3, expiretime: '2026-12-20', end_day: 18, isauto: 1, issuer: "Let's Encrypt E1", issuetime: '2026-09-21', addtime: '2026-09-21 11:02:00', error: '' },
  { id: 3, aid: 3, type: 'zerossl', typename: 'ZeroSSL', keytype: 'RSA', keysize: '2048', domains: ['cdn-static.com', 'static.cdn-static.com'], status: 1, expiretime: '', end_day: null, isauto: 0, issuer: '', issuetime: '', addtime: '2026-12-02 19:40:00', error: '' },
  { id: 4, aid: 2, type: 'google', typename: 'Google Trust', keytype: 'RSA', keysize: '2048', domains: ['shop-example.cn', 'www.shop-example.cn', 'm.shop-example.cn'], status: 3, expiretime: '2027-02-27', end_day: 87, isauto: 1, issuer: 'Google Trust Services WR1', issuetime: '2026-11-29', addtime: '2026-11-29 09:15:00', error: '' },
  { id: 5, aid: 0, type: 'manual', typename: '手动导入', keytype: 'RSA', keysize: '4096', domains: ['img-cdn.com'], status: 3, expiretime: '2026-12-17', end_day: 15, isauto: 0, issuer: 'DigiCert Global G2', issuetime: '2025-12-17', addtime: '2025-12-17 16:30:00', error: '' },
  { id: 6, aid: 1, type: 'letsencrypt', typename: "Let's Encrypt", keytype: 'RSA', keysize: '2048', domains: ['blog.example.net'], status: 2, expiretime: '', end_day: null, isauto: 0, issuer: '', issuetime: '', addtime: '2026-12-02 20:12:00', error: '' },
  { id: 7, aid: 1, type: 'letsencrypt', typename: "Let's Encrypt", keytype: 'RSA', keysize: '2048', domains: ['mail-gateway.com', 'smtp.mail-gateway.com'], status: 3, expiretime: '2026-11-08', end_day: -24, isauto: 0, issuer: "Let's Encrypt R3", issuetime: '2026-08-10', addtime: '2026-08-10 07:12:00', error: '' },
  { id: 8, aid: 0, type: 'manual', typename: '手动导入', keytype: 'ECDSA', keysize: '384', domains: ['dev-internal.local'], status: 3, expiretime: '2027-07-10', end_day: 220, isauto: 0, issuer: 'Internal CA', issuetime: '2026-07-10', addtime: '2026-07-10 10:00:00', error: '' },
  { id: 9, aid: 1, type: 'letsencrypt', typename: "Let's Encrypt", keytype: 'RSA', keysize: '2048', domains: ['promo-2026-autumn-shopping-festival.example.com'], status: -1, expiretime: '', end_day: null, isauto: 0, issuer: '', issuetime: '', addtime: '2026-12-01 22:05:00', error: 'DNS 验证失败：_acme-challenge 记录未在 300 秒内生效' },
  { id: 10, aid: 2, type: 'google', typename: 'Google Trust', keytype: 'RSA', keysize: '2048', domains: ['gov-service.example.gov.cn'], status: 3, expiretime: '2026-12-28', end_day: 26, isauto: 1, issuer: 'Google Trust Services WE1', issuetime: '2026-09-29', addtime: '2026-09-29 14:10:00', error: '' },
  { id: 11, aid: 1, type: 'letsencrypt', typename: "Let's Encrypt", keytype: 'RSA', keysize: '2048', domains: ['promo.example.com'], status: 1, expiretime: '', end_day: null, isauto: 0, issuer: '', issuetime: '', addtime: '2026-12-14 09:12:00', error: '', retry: 2 },
  { id: 12, aid: 2, type: 'google', typename: 'Google Trust', keytype: 'RSA', keysize: '2048', domains: ['revoked.example.com'], status: 4, expiretime: '2027-02-01', end_day: 48, isauto: 0, issuer: 'Google Trust Services WR1', issuetime: '2026-11-01', addtime: '2026-11-01 08:00:00', error: '' },
];

// DNS 验证 mock：订单 3 第一次查不到、第二次生效；订单 11 查到旧值
const CERT_DNS_MOCK: Record<number, any> = {
  3: {
    calls: 0,
    records: [{ host: '_acme-challenge.cdn-static.com', type: 'TXT', value: 'zerossl-token-3a9f', zone: 'cdn-static.com', name: '_acme-challenge', actual: [], matched: false }],
    state: 'missing',
  },
  11: {
    calls: 0,
    records: [{ host: '_acme-challenge.promo.example.com', type: 'TXT', value: 'le-token-11c7', zone: 'promo.example.com', name: '_acme-challenge', actual: ['promo-2025-old-token'], matched: false }],
    state: 'stale',
  },
};

// 容灾概览（DmOverview）与策略（dmtask 同形）
const DM_OVERVIEW = { run_count: 1286, run_time: '2026-10-10 12:00:00', run_state: 1, run_error: null, switch_count: 6, fail_count: 1 };
const DM_NOW = Math.floor(Date.now() / 1000);
const dmFmt = (unix: number) => {
  if (!unix) return '未运行';
  const d = new Date(unix * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const DM_TASKS: any[] = [
  {
    id: 101, did: 101, domain: 'example.com', rr: 'www', recordid: '9001', type: 2, checktype: 0, checkurl: '', tcpport: null,
    main_value: '1.1.1.1', backup_value: '2.2.2.2', frequency: 60, cycle: 3, timeout: 2, proxy: 0, cdn: 0, remark: '主站 A 记录',
    active: 1, status: 0, errcount: 0, checktime: DM_NOW - 45, checknexttime: DM_NOW + 15, switchtime: DM_NOW - 86400 * 3,
    addtime: DM_NOW - 86400 * 30, addtimestr: dmFmt(DM_NOW - 86400 * 30), checktimestr: dmFmt(DM_NOW - 45), switch_count: 2, fail_count: 0,
  },
  {
    id: 102, did: 101, domain: 'example.com', rr: 'api', recordid: '9002', type: 1, checktype: 2, checkurl: 'https://api.example.com/health',
    tcpport: null, main_value: '1.3.3.3', backup_value: '', frequency: 120, cycle: 2, timeout: 5, proxy: 0, cdn: 0, remark: '',
    active: 1, status: 1, errcount: 0, checktime: DM_NOW - 20, checknexttime: DM_NOW + 100, switchtime: DM_NOW - 3600,
    addtime: DM_NOW - 86400 * 12, addtimestr: dmFmt(DM_NOW - 86400 * 12), checktimestr: dmFmt(DM_NOW - 20), switch_count: 1, fail_count: 1,
  },
  {
    id: 103, did: 102, domain: 'demo.org', rr: 'img', recordid: '9101', type: 0, checktype: 0, checkurl: '', tcpport: null,
    main_value: '5.5.5.5', backup_value: '', frequency: 300, cycle: 3, timeout: 2, proxy: 0, cdn: 0, remark: '仅观察',
    active: 1, status: 0, errcount: 2, checktime: DM_NOW - 120, checknexttime: DM_NOW + 180, switchtime: 0,
    addtime: DM_NOW - 86400 * 5, addtimestr: dmFmt(DM_NOW - 86400 * 5), checktimestr: dmFmt(DM_NOW - 120), switch_count: 0, fail_count: 2,
  },
  {
    id: 104, did: 102, domain: 'demo.org', rr: 'mail', recordid: '9102', type: 2, checktype: 1, checkurl: '', tcpport: 25,
    main_value: '8.8.8.8', backup_value: '9.9.9.9', frequency: 600, cycle: 3, timeout: 5, proxy: 0, cdn: 0, remark: '',
    active: 0, status: 0, errcount: 0, checktime: DM_NOW - 7200, checknexttime: 0, switchtime: 0,
    addtime: DM_NOW - 86400 * 2, addtimestr: dmFmt(DM_NOW - 86400 * 2), checktimestr: dmFmt(DM_NOW - 7200), switch_count: 0, fail_count: 0,
  },
];

const DM_LOGS: Record<number, any[]> = {
  101: [
    { id: 3, taskid: 101, action: 2, errmsg: '', date: dmFmt(DM_NOW - 86400 * 3) },
    { id: 2, taskid: 101, action: 1, errmsg: 'connect timeout (2s)', date: dmFmt(DM_NOW - 86400 * 3 - 180) },
    { id: 1, taskid: 101, action: 2, errmsg: null, date: dmFmt(DM_NOW - 86400 * 9) },
  ],
  102: [
    { id: 5, taskid: 102, action: 1, errmsg: 'HTTP 502', date: dmFmt(DM_NOW - 3600) },
    { id: 4, taskid: 102, action: 0, errmsg: 'HTTP 502', date: dmFmt(DM_NOW - 3720) },
  ],
  103: [
    { id: 7, taskid: 103, action: 0, errmsg: '100% packet loss', date: dmFmt(DM_NOW - 120) },
    { id: 6, taskid: 103, action: 0, errmsg: '100% packet loss', date: dmFmt(DM_NOW - 420) },
  ],
  104: [],
};

const DM_DOMAINS = [
  { id: 101, name: 'example.com', type: 'aliyun' },
  { id: 102, name: 'demo.org', type: 'dnspod' },
];

const DM_RECORDS: Record<string, any[]> = {
  '101': [
    { RecordId: '9001', Name: 'www', Type: 'A', Value: '1.1.1.1', Line: '默认', TTL: 600 },
    { RecordId: '9002', Name: 'api', Type: 'A', Value: '1.3.3.3', Line: '默认', TTL: 600 },
    { RecordId: '9004', Name: 'cdn', Type: 'CNAME', Value: 'cdn.example.com', Line: '默认', TTL: 600 },
  ],
  '102': [
    { RecordId: '9101', Name: 'img', Type: 'A', Value: '5.5.5.5', Line: '默认', TTL: 300 },
    { RecordId: '9102', Name: 'mail', Type: 'A', Value: '8.8.8.8', Line: '默认', TTL: 300 },
  ],
};

// CDN 账户（CdnAccount）
const CDN_ACCOUNTS = [
  { id: 1, type: 'tencent_cdn', typename: '腾讯云 CDN', name: '腾讯云 CDN', visibility: 'shared', can_edit: true, can_create: true },
  { id: 2, type: 'aliyun_cdn', typename: '阿里云 CDN', name: '阿里云 CDN', remark: '与解析账户同源', visibility: 'shared', can_edit: true, can_create: true },
  { id: 3, type: 'volcengine_cdn', typename: '火山引擎 CDN', name: '火山引擎 CDN', visibility: 'shared', can_edit: true, can_create: true },
  { id: 4, type: 'huawei_cdn', typename: '华为云 CDN', name: '华为云 CDN', visibility: 'shared', can_edit: true, can_create: true },
  { id: 5, type: 'aliyun_esa', typename: '阿里云 ESA', name: '阿里云 ESA 演示账户', remark: '静态预览用假数据', visibility: 'shared', can_edit: true, can_create: true },
  { id: 6, type: 'tencent_edgeone', typename: '腾讯云 EdgeOne', name: '腾讯云 EdgeOne 演示账户', remark: '静态预览用假数据', visibility: 'shared', can_edit: true, can_create: true },
  { id: 7, type: 'baidu_cdn', typename: '百度智能云 CDN', name: '百度智能云 CDN', visibility: 'shared', can_edit: true, can_create: true },
  { id: 8, type: 'qiniu_cdn', typename: '七牛云 CDN', name: '七牛云 CDN', visibility: 'shared', can_edit: true, can_create: true },
  { id: 9, type: 'baishan_cdn', typename: '白山云 CDN', name: '白山云 CDN', visibility: 'shared', can_edit: true, can_create: true },
  { id: 10, type: 'kingsoft_cdn', typename: '金山云 CDN', name: '金山云 CDN', visibility: 'shared', can_edit: true, can_create: true },
  { id: 11, type: 'cdnetworks_cdn', typename: 'CDNetworks', name: 'CDNetworks', visibility: 'shared', can_edit: true, can_create: true },
  { id: 12, type: 'wangsu_cdn', typename: '网宿 CDN', name: '网宿 CDN', visibility: 'shared', can_edit: true, can_create: true },
];

const CDN_PROVIDERS = {
  tencent_edgeone: {
    name: '腾讯云 EdgeOne',
    note: '静态预览演示账户，数据均为假数据',
    vendor: 'eo',
    config: {
      SecretId: { name: 'SecretId', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
    },
    capabilities: {
      zoneManage: true,
      originGroup: true,
      loadBalancer: true,
      rules: true,
      security: true,
      securityIpGroup: true,
      l4: true,
      aliasDomain: true,
      customErrorPage: true,
      realtimeLogs: true,
      functions: true,
      kv: true,
      tasks: true,
      analysis: true,
    },
    addFlow: {
      zone: { needed: true, label: '站点' },
      serviceArea: { needed: false },
      origin: { protocol: true, ports: true, host: true, hostModes: ['accelerate', 'origin', 'custom'] },
      cert: ['freecert', 'certlink'],
      scene: { needed: true },
    },
  },
  aliyun_esa: {
    name: '阿里云 ESA',
    note: '静态预览演示账户，数据均为假数据',
    vendor: 'esa',
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      AccessKeySecret: { name: 'AccessKeySecret', type: 'input', required: true },
      region: { name: 'Region', type: 'select', options: [{ value: 'cn-hangzhou', label: '中国内地 (cn-hangzhou)' }, { value: 'ap-southeast-1', label: '非中国内地 (ap-southeast-1)' }] },
    },
    capabilities: {
      zoneManage: true,
      originGroup: true,
      loadBalancer: true,
      rules: true,
      security: true,
      securityIpGroup: true,
      waf: true,
      originProtection: true,
      ddos: true,
      l4: true,
      tasks: true,
      analysis: true,
    },
    addFlow: {
      zone: { needed: true, label: '站点' },
      serviceArea: { needed: false },
      origin: { protocol: false, ports: true, host: true, hostModes: ['accelerate', 'origin', 'custom'] },
      cert: ['certapply'],
      scene: { needed: false },
    },
  },
};

const ESA_SITE = {
  zone_id: '1000000001',
  zone_name: 'demo-esa.com',
  status: 'active',
  area: 'domestic',
  accessType: 'NS',
  paused: false,
  domain_count: 2,
  route: 'aliyun_esa',
  cloud: true,
  nameServers: ['ns1.demo-esa.com', 'ns2.demo-esa.com'],
  verifyCode: 'verify_demo_123456',
  versionManagement: true,
  planName: 'ESA 专业版',
  instanceId: 'esa-demo-001',
  createTime: '2026-10-01T10:00:00Z',
  updateTime: '2026-10-22T08:00:00Z',
};

const EO_SITE = {
  zone_id: 'zone-eo-demo',
  zone_name: 'demo-eo.com',
  name: 'demo-eo.com',
  status: 'active',
  type: 'partial',
  area: 'global',
  accessType: 'CNAME',
  paused: false,
  domain_count: 2,
  route: 'tencent_edgeone',
  cloud: true,
  nameServers: ['ns1.demo-eo.com', 'ns2.demo-eo.com'],
  createTime: '2026-09-12T10:00:00Z',
  updateTime: '2026-10-20T08:00:00Z',
};

const EO_DOMAINS = [
  { id: 9101, name: 'www.demo-eo.com', origin: '203.0.113.20', origin_type: 'ipaddr', zone_id: EO_SITE.zone_id, status: 'online', cname: 'www.demo-eo.com.eo.dnsv1.com' },
  { id: 9102, name: 'api.demo-eo.com', origin: 'origin.demo-eo.com', origin_type: 'domain', zone_id: EO_SITE.zone_id, status: 'online', cname: 'api.demo-eo.com.eo.dnsv1.com' },
];

const EO_ORIGIN_GROUPS = {
  total: 2,
  list: [
    { groupId: 'og-primary', name: '主源站', type: 'HTTP', records: ['203.0.113.20'] },
    { groupId: 'og-backup', name: '备用源站', type: 'HTTP', records: ['203.0.113.21'] },
  ],
};

const EO_LOAD_BALANCERS = {
  total: 1,
  list: [{ instanceId: 'lb-demo', name: '默认负载均衡', type: 'HTTP', originGroups: ['og-primary', 'og-backup'], status: 'online' }],
};

const EO_L4_PROXIES = {
  total: 1,
  list: [{ ProxyId: 'l4-demo-udp', Name: 'game-udp', Area: 'overseas', Status: 'online' }],
};

const EO_ALIAS_DOMAINS = {
  total: 2,
  list: [
    { AliasName: 'cdn.demo-eo.com', TargetName: 'www.demo-eo.com', CertType: 'hosting', Status: 'active' },
    { AliasName: 'img.demo-eo.com', TargetName: 'www.demo-eo.com', CertType: 'none', Status: 'active' },
  ],
};

const EO_ERROR_PAGES = {
  total: 1,
  list: [{ PageId: 'ep-503', Name: '503 维护页', ContentType: 'text/html', Description: '源站维护时展示' }],
};

const EO_REALTIME_LOGS = {
  total: 1,
  list: [{ TaskId: 'rt-log-1', TaskName: '访问日志投递', LogType: 'access', TaskType: 'cls', Status: 'running' }],
};

const EO_FUNCTIONS = [
  { FunctionId: 'fn-demo-1', Name: 'edge-redirect', Status: 'deployed', UpdateTime: '2026-12-20T08:00:00Z' },
  { FunctionId: 'fn-demo-2', Name: 'header-rewrite', Status: 'draft', UpdateTime: '2026-12-18T10:30:00Z' },
];

const EO_KV_NAMESPACES = {
  total: 2,
  list: [
    { Namespace: 'prod-config', Remark: '生产环境配置' },
    { Namespace: 'gray-config', Remark: '灰度环境配置' },
  ],
};

const EO_ZONE_SETTING = {
  zoneSetting: {
    ForceRedirectHTTPS: { Switch: 'on', RedirectStatusCode: 301 },
    HTTP2: { Switch: 'on' },
    OCSPStapling: { Switch: 'off' },
    HSTS: { Switch: 'on', IncludeSubDomains: 'on', Preload: 'off', Timeout: 31536000 },
    TLSConfig: { Version: ['TLSv1.2', 'TLSv1.3'], CipherSuite: 'general-v2023' },
    QUIC: { Switch: 'on' },
    UpstreamHTTP2: { Switch: 'off' },
    Grpc: { Switch: 'off' },
    WebSocket: { Switch: 'on', Timeout: 30 },
    Cache: { FollowOrigin: { Switch: 'on' }, CustomTime: { Switch: 'off', CacheTime: 0 }, NoCache: { Switch: 'off' } },
    CachePrefresh: { Switch: 'off', CacheTimePercent: 90 },
    SmartRouting: { Switch: 'on' },
    Compression: { Switch: 'on', Algorithms: ['gzip', 'brotli'] },
    OfflineCache: { Switch: 'off' },
    ClientIPHeader: { Switch: 'off', HeaderName: '' },
    ClientIPCountry: { Switch: 'off' },
    PostMaxSize: { Switch: 'on', MaxSize: 838860800 },
    IPv6: { Switch: 'on' },
    AccelerateMainland: { Switch: 'off' },
  },
};

const ESA_DOMAINS = [
  { id: 9001, name: 'www.demo-esa.com', origin: '203.0.113.10', origin_type: 'ipaddr', zone_id: ESA_SITE.zone_id, status: 'online', cname: 'www.demo-esa.com.demo-esa.com.cname.com' },
  { id: 9002, name: 'api.demo-esa.com', origin: 'origin.demo-esa.com', origin_type: 'domain', zone_id: ESA_SITE.zone_id, status: 'online', cname: 'api.demo-esa.com.demo-esa.com.cname.com' },
];

const ESA_SITE_PROPS = {
  ...ESA_SITE,
  SiteId: ESA_SITE.zone_id,
  SiteName: ESA_SITE.zone_name,
  Coverage: ESA_SITE.area,
  AccessType: ESA_SITE.accessType,
  NameServerList: ESA_SITE.nameServers.join(','),
  nsList: ESA_SITE.nameServers,
  vanityNs: ['ns1.custom-demo.com'],
  nameExclusive: true,
  VersionManagement: true,
  versionManagement: true,
  PlanName: ESA_SITE.planName,
  InstanceId: ESA_SITE.instanceId,
  CnameZone: 'demo-esa.com.cname.com',
  VerifyCode: ESA_SITE.verifyCode,
  CreateTime: ESA_SITE.createTime,
  UpdateTime: ESA_SITE.updateTime,
};

const ESA_PLAN_INSTANCES = [
  { InstanceId: 'esa-demo-001', PlanName: 'ESA 专业版', ExpireTime: '2027-10-01T00:00:00Z', SiteQuota: '10', Status: 'online', Coverages: 'domestic,overseas,global' },
];

// ---------------- 站点（Sites）演示数据 ----------------
// 后端目前只提供 /cdn/zones（按账户查询）。这里给出聚合后的站点视图，
// 前端在 /cdn/sites 不可用时会自动回退到 /cdn/zones。
function siteRnd(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function siteMeter(seed: number, base: number, avgKB: number, hitRate: number, errRate: number) {
  const rnd = siteRnd(seed);
  const series = Array.from({ length: 24 }, (_, h) => {
    const shape = 0.52 + 0.48 * Math.max(0.12, Math.sin(((h - 6) / 24) * Math.PI * 2 + 0.55));
    return { t: `${String(h).padStart(2, '0')}:00`, req: Math.round(base * shape * (0.84 + rnd() * 0.32)) };
  });
  const requests = series.reduce((n, p) => n + p.req, 0);
  const fluxGB = (requests * avgKB) / 1024 / 1024;
  const bandwidthMbps = (fluxGB * 8 * 1024) / 86400;
  const first = series.slice(0, 6).reduce((n, p) => n + p.req, 0);
  const last = series.slice(-6).reduce((n, p) => n + p.req, 0);
  return {
    requests,
    fluxGB: +fluxGB.toFixed(1),
    bandwidthMbps: Math.round(bandwidthMbps),
    originMbps: Math.round(bandwidthMbps * (1 - hitRate / 100)),
    hitRate,
    errorRate: errRate,
    trend: +(((last - first) / Math.max(first, 1)) * 100).toFixed(1),
    spark: series.map((p) => p.req),
    series,
  };
}

function siteDomains(siteName: string, rows: [string, string, string, string?][]) {
  return rows.map(([prefix, origin, cert, state], i) => ({
    id: `${siteName}-${i}`,
    name: prefix === '@' ? siteName : `${prefix}.${siteName}`,
    origin,
    originType: /^\d/.test(origin) ? 'ipaddr' : 'domain',
    cert,
    https: cert !== 'none',
    status: state || 'online',
    cname: `${prefix === '@' ? siteName : `${prefix}.${siteName}`}.w.cdngslb.com`,
    updatedAt: '2026-12-02 18:20',
  }));
}

function siteCert(domains: any[], days: number | null) {
  if (!domains.some((d) => d.https)) return { status: 'none', label: '未启用 HTTPS', days: null, issuer: '—' };
  if (domains.some((d) => d.cert === 'pending')) return { status: 'pending', label: '证书签发中', days: null, issuer: 'Let’s Encrypt' };
  if (days === null) return { status: 'none', label: '未配置证书', days: null, issuer: '—' };
  if (days <= 30) return { status: 'expiring', label: '即将到期', days, issuer: 'DigiCert Global G2' };
  return { status: 'valid', label: '证书有效', days, issuer: 'DigiCert Global G2' };
}

const SITE_CACHE_RULES = [
  { id: 'cr1', path: '/static/*', type: '静态资源', ttl: '30 天', priority: 1, enabled: true, hits: '1.24M', size: '62%' },
  { id: 'cr2', path: '/img/*', type: '图片', ttl: '7 天', priority: 2, enabled: true, hits: '684K', size: '21%' },
  { id: 'cr3', path: '/api/*', type: '动态接口', ttl: '不缓存', priority: 3, enabled: true, hits: '132K', size: '0%' },
  { id: 'cr4', path: '/*', type: '默认', ttl: '遵循源站', priority: 9, enabled: true, hits: '45K', size: '17%' },
];

/* ---------------- 站点详情：回源与安全 ---------------- */

// 回源带宽的 24 点走势：围绕 base 波动，drift 表示最后一小时比第一小时高多少
function originTrend(seed: number, base: number, drift = 0): number[] {
  return Array.from({ length: 24 }, (_, i) => {
    const w = Math.sin((i + seed) * 1.3) * 0.16 + Math.cos((i + seed * 0.6) * 0.9) * 0.1;
    return Math.max(1, Math.round(base * (1 + w) + drift * (i / 23)));
  });
}

/**
 * 回源配置。
 * 关键不是「配了几个源站」，是「备用源真的被探测过吗」和「切没切过流」——
 * 这两件事在厂商控制台里都是隐藏的，只有出事了才会暴露。
 */
function buildOrigin(d: any, metrics: any) {
  const mbps = metrics?.originMbps || 0;
  const info: any = {
    host: d.name,
    protocol: d.protocol,
    port: d.port,
    timeoutSec: 10,
    retries: 2,
    keepAlive: true,
    primary: { addr: d.origin, role: 'primary', health: 'ok', ms: 38, probeMinAgo: 1 },
    backups: [],
    switched: null,
    originMbps: mbps,
    originPeakMbps: Math.round(mbps * 2.4),
    errors: [],
    trend: originTrend(d.seed, Math.max(1, Math.round(mbps)), 0),
  };

  switch (d.id) {
    case 'zone-cf-shop':
      info.host = 'shop-origin.example.cn';
      info.primary = { addr: 'shop-origin.example.cn', role: 'primary', health: 'slow', ms: 240, probeMinAgo: 1, note: '源站响应 2.1s，已超过 1s 告警线' };
      info.backups = [{ addr: '203.0.113.51', role: 'backup', health: 'ok', ms: 62, probeMinAgo: 1 }];
      info.switched = {
        atMinAgo: 186,
        from: 'shop-origin.example.cn',
        to: '203.0.113.51',
        reason: '主源连续 3 次探测超过 5 秒，自动切到备用',
      };
      info.timeoutSec = 5;
      info.errors = [
        { code: '504', count: 412, reason: '主源响应超时（切换前的那 12 分钟）' },
        { code: '502', count: 86, reason: '主源返回网关错误' },
      ];
      info.trend = originTrend(d.seed, Math.max(1, Math.round(mbps)), -6);
      break;

    case 'zone-baidu-legacy':
      info.primary = { addr: '203.0.113.99', role: 'primary', health: 'down', ms: null, probeMinAgo: 2, note: '连续 5 次连接超时' };
      info.timeoutSec = 10;
      info.retries = 1;
      info.errors = [
        { code: '504', count: 1284, reason: '连接源站 203.0.113.99:80 超时' },
        { code: '502', count: 316, reason: '边缘节点放弃重试' },
      ];
      info.trend = originTrend(d.seed, Math.max(1, Math.round(mbps)), 0);
      break;

    case 'zone-tcdn-static':
      info.primary = { addr: 'cdn-origin.example.com', role: 'primary', health: 'ok', ms: 62, probeMinAgo: 1 };
      // 配了备用，但从来没探测过——控制台里看起来「有两条」，真出事切过去才知道
      info.backups = [{ addr: '203.0.113.31', role: 'backup', health: 'untested', ms: null, probeMinAgo: null }];
      info.errors = [{ code: '404', count: 42, reason: '源站文件已删除，缓存里还在' }];
      break;

    case 'zone-acdn-img':
      info.host = 'img-cdn.com';
      info.primary = { addr: 'oss-cn-hangzhou.aliyuncs.com', role: 'primary', health: 'ok', ms: 88, probeMinAgo: 1 };
      info.errors = [{ code: '403', count: 18, reason: 'OSS 签名过期，回源被拒' }];
      break;

    case 'zone-cf-api':
      info.primary = { addr: '203.0.113.21', role: 'primary', health: 'untested', ms: null, probeMinAgo: null };
      info.originMbps = 0;
      info.originPeakMbps = 0;
      info.trend = [];
      break;

    case 'zone-baidu-static':
      info.primary = { addr: '203.0.113.60', role: 'primary', health: 'ok', ms: 71, probeMinAgo: 1440, note: '站点暂停后不再探测' };
      break;

    case 'zone-eo-video':
      info.primary = { addr: 'vod-origin.example.io', role: 'primary', health: 'ok', ms: 44, probeMinAgo: 1 };
      info.backups = [{ addr: 'vod-backup.example.io', role: 'backup', health: 'ok', ms: 51, probeMinAgo: 1 }];
      info.errors = [{ code: '404', count: 128, reason: '点播文件不存在（客户端请求了已下架的片子）' }];
      break;

    default:
      break;
  }
  return info;
}

/** WAF 与访问控制。判断依据是「挡了多少、挡错没有、名单还准不准」 */
function buildSecurity(d: any): any {
  const requests = d.base || 0;
  const base: any = {
    wafMode: 'block',
    blocked24h: Math.round(requests * 0.004),
    challenged24h: Math.round(requests * 0.002),
    allowed24h: requests,
    rules: [
      { id: 'waf-sqli', name: 'SQL 注入特征', kind: 'waf', action: '拦截', hits24h: Math.round(requests * 0.0012), enabled: true },
      { id: 'waf-scanner', name: '常见扫描器 UA', kind: 'waf', action: '拦截', hits24h: Math.round(requests * 0.0018), enabled: true },
      { id: 'rl-login', name: '登录接口限速 20 次/分', kind: 'ratelimit', action: '429', hits24h: Math.round(requests * 0.0009), enabled: true },
      { id: 'bot-challenge', name: '可疑客户端 JS 挑战', kind: 'bot', action: '挑战', hits24h: Math.round(requests * 0.002), enabled: true },
    ],
    allow: [],
    deny: [],
    falsePositive: null,
  };

  switch (d.id) {
    case 'zone-cf-shop':
      base.blocked24h = 18240;
      base.challenged24h = 6420;
      base.rules = [
        { id: 'waf-sqli', name: 'SQL 注入特征', kind: 'waf', action: '拦截', hits24h: 9640, enabled: true },
        { id: 'waf-xss', name: 'XSS 脚本注入', kind: 'waf', action: '拦截', hits24h: 5180, enabled: true },
        { id: 'waf-scanner', name: '常见扫描器 UA', kind: 'waf', action: '拦截', hits24h: 3420, enabled: true },
        { id: 'rl-login', name: '登录接口限速 20 次/分', kind: 'ratelimit', action: '429', hits24h: 2180, enabled: true },
        { id: 'hotlink-img', name: '图片热链保护', kind: 'hotlink', action: '空图', hits24h: 860, enabled: false, note: '大促前临时关掉，忘了打开' },
      ];
      base.deny = [
        { ip: '198.51.100.23', note: '暴力破解登录', lastSeenMinAgo: 42 },
        { ip: '198.51.100.77', note: '批量抓取商品页', lastSeenMinAgo: 118 },
      ];
      base.allow = [{ ip: '203.0.113.88', note: '压测机', lastSeenMinAgo: 3 }];
      base.falsePositive = {
        ruleId: 'waf-sqli',
        hits24h: 640,
        sample: 'GET /search?q=select 尺寸 —— 正常用户在搜「select 尺寸」这款沙发',
        advice: '这条规则在查询参数里匹配到 select 就拦。建议排除 /search 的 q 参数，或改成只匹配 UNION SELECT 这类组合特征。',
      };
      break;

    case 'zone-acdn-img':
      base.wafMode = 'monitor';
      base.blocked24h = 420;
      base.challenged24h = 0;
      base.rules = [
        { id: 'waf-scanner', name: '常见扫描器 UA', kind: 'waf', action: '仅记录', hits24h: 420, enabled: true, note: '观察模式：只记日志不拦' },
        { id: 'hotlink-img', name: '图片热链保护', kind: 'hotlink', action: '空图', hits24h: 18600, enabled: true, note: '只允许 4 个白名单域引用' },
      ];
      base.deny = [
        { ip: '198.51.100.31', note: '盗链', lastSeenMinAgo: null },
        { ip: '198.51.100.44', note: '盗链', lastSeenMinAgo: null },
        { ip: '203.0.113.19', note: '高频抓取', lastSeenMinAgo: 26 },
      ];
      base.allow = [{ ip: '203.0.113.5', note: '合作方 CDN 回源', lastSeenMinAgo: 1 }];
      break;

    case 'zone-eo-video':
      base.blocked24h = 38400;
      base.challenged24h = 12400;
      base.rules = [
        { id: 'waf-scanner', name: '常见扫描器 UA', kind: 'waf', action: '拦截', hits24h: 21600, enabled: true },
        { id: 'hotlink-video', name: '视频热链保护', kind: 'hotlink', action: '403', hits24h: 16800, enabled: true, note: '签名 URL，有效期 2 小时' },
        { id: 'rl-play', name: '播放接口限速 60 次/分', kind: 'ratelimit', action: '429', hits24h: 840, enabled: true },
      ];
      base.deny = [{ ip: '198.51.100.61', note: '批量下载', lastSeenMinAgo: 8 }];
      break;

    case 'zone-baidu-legacy':
      base.wafMode = 'off';
      base.blocked24h = 0;
      base.challenged24h = 0;
      base.rules = [
        { id: 'waf-sqli', name: 'SQL 注入特征', kind: 'waf', action: '拦截', hits24h: 0, enabled: false, note: '基础版不含 WAF' },
        { id: 'rl-login', name: '登录接口限速', kind: 'ratelimit', action: '429', hits24h: 0, enabled: false, note: '基础版不含限速' },
      ];
      base.allow = [];
      base.deny = [];
      break;

    case 'zone-cf-api':
      base.wafMode = 'monitor';
      base.blocked24h = 0;
      base.challenged24h = 0;
      base.allowed24h = 0;
      base.rules = [];
      break;

    case 'zone-baidu-static':
      base.wafMode = 'off';
      base.blocked24h = 0;
      base.challenged24h = 0;
      break;

    default:
      break;
  }
  return base;
}

const SITE_DEFS: any[] = [
  {
    id: '1000000001', name: 'demo-esa.com', route: 'aliyun_esa', providerName: '阿里云 ESA', aid: 5, accountName: '阿里云 ESA 演示账户',
    plan: 'ESA 专业版', area: 'domestic', access: 'NS', status: 'active', paused: false, origin: '203.0.113.10', protocol: 'HTTPS', port: 443,
    seed: 11, base: 720000, avgKB: 320, hit: 96.2, err: 0.12, certDays: 78, created: '2026-10-01 10:00', updated: '2026-12-02 21:40',
    domains: [['www', '203.0.113.10', 'valid'], ['api', 'origin.demo-esa.com', 'valid'], ['img', '203.0.113.12', 'expiring']],
    nameservers: ['ns1.demo-esa.com', 'ns2.demo-esa.com'], cname: 'demo-esa.com.cname.com',
    quota: { flux: 500, used: 312, purge: 1000, purgeUsed: 128, rules: 50, rulesUsed: 18 },
  },
  {
    id: 'zone-eo-demo', name: 'demo-eo.com', route: 'tencent_edgeone', providerName: '腾讯云 EdgeOne', aid: 6, accountName: '腾讯云 EdgeOne 演示账户',
    plan: '企业版', area: 'global', access: 'CNAME', status: 'active', paused: false, origin: '203.0.113.20', protocol: 'HTTPS', port: 443,
    seed: 23, base: 1050000, avgKB: 480, hit: 93.8, err: 0.32, certDays: 156, created: '2026-09-12 10:00', updated: '2026-12-02 20:15',
    domains: [['www', '203.0.113.20', 'valid'], ['api', 'origin.demo-eo.com', 'valid'], ['img', '203.0.113.22', 'valid']],
    nameservers: ['ns1.demo-eo.com', 'ns2.demo-eo.com'], cname: 'demo-eo.com.eo.dnsv1.com',
    quota: { flux: 2000, used: 1180, purge: 5000, purgeUsed: 412, rules: 100, rulesUsed: 34 },
  },
  {
    id: 'zone-tcdn-static', name: 'cdn-static.com', route: 'tencent', providerName: '腾讯云 CDN', aid: 1, accountName: '腾讯云 CDN',
    plan: '标准版', area: 'domestic', access: 'CNAME', status: 'active', paused: false, origin: 'cdn-origin.example.com', protocol: 'HTTPS', port: 443,
    seed: 37, base: 410000, avgKB: 620, hit: 97.4, err: 0.08, certDays: 24, created: '2024-07-12 09:10', updated: '2026-12-02 19:05',
    domains: [['@', 'cdn-origin.example.com', 'expiring'], ['www', 'cdn-origin.example.com', 'valid'], ['static', '203.0.113.31', 'valid'], ['status', '203.0.113.32', 'valid', 'offline']],
    nameservers: [], cname: 'cdn-static.com.w.cdngslb.com',
    quota: { flux: 800, used: 486, purge: 2000, purgeUsed: 64, rules: 40, rulesUsed: 12 },
  },
  {
    id: 'zone-acdn-img', name: 'img-cdn.com', route: 'aliyun', providerName: '阿里云 CDN', aid: 2, accountName: '阿里云主账号',
    plan: '按量计费', area: 'domestic', access: 'CNAME', status: 'active', paused: false, origin: 'oss-cn-hangzhou.aliyuncs.com', protocol: 'HTTPS', port: 443,
    seed: 41, base: 260000, avgKB: 880, hit: 98.1, err: 0.05, certDays: 8, created: '2024-07-15 14:02', updated: '2026-12-02 21:02',
    domains: [['img', 'oss-cn-hangzhou.aliyuncs.com', 'expiring'], ['static', 'oss-cn-hangzhou.aliyuncs.com', 'valid'], ['@', '203.0.113.88', 'valid']],
    nameservers: [], cname: 'img-cdn.com.edgekey.net',
    quota: { flux: 600, used: 522, purge: 1000, purgeUsed: 902, rules: 30, rulesUsed: 8 },
  },
  {
    id: 'zone-cf-shop', name: 'shop-example.cn', route: 'cloudflare', providerName: 'Cloudflare', aid: 3, accountName: 'Cloudflare',
    plan: 'Pro', area: 'global', access: 'NS', status: 'active', paused: false, origin: 'shop-origin.example.cn', protocol: 'HTTPS', port: 443,
    seed: 53, base: 155000, avgKB: 210, hit: 89.6, err: 0.42, certDays: 64, created: '2025-03-21 11:30', updated: '2026-12-02 17:48',
    domains: [['@', 'shop-origin.example.cn', 'valid'], ['shop', 'shop-origin.example.cn', 'valid'], ['pay', '203.0.113.50', 'valid'], ['m', 'shop-example.cn', 'pending']],
    nameservers: ['ada.ns.cloudflare.com', 'rob.ns.cloudflare.com'], cname: '—',
    quota: { flux: 300, used: 96, purge: 500, purgeUsed: 37, rules: 20, rulesUsed: 9 },
  },
  {
    id: 'zone-baidu-static', name: 'static.example.org', route: 'baidu', providerName: '百度云加速', aid: 4, accountName: '百度云加速',
    plan: '基础版', area: 'domestic', access: 'CNAME', status: 'paused', paused: true, origin: '203.0.113.60', protocol: 'HTTP', port: 80,
    seed: 67, base: 24000, avgKB: 150, hit: 91.2, err: 0.18, certDays: null, created: '2025-06-08 08:15', updated: '2026-11-29 10:00',
    domains: [['static', '203.0.113.60', 'none']],
    nameservers: [], cname: 'static.example.org.a.bdydns.com',
    quota: { flux: 100, used: 12, purge: 300, purgeUsed: 4, rules: 10, rulesUsed: 3 },
  },
  {
    id: 'zone-tcdn-blog', name: 'blog.example.net', route: 'tencent', providerName: '腾讯云 CDN', aid: 1, accountName: '腾讯云 CDN',
    plan: '标准版', area: 'domestic', access: 'CNAME', status: 'active', paused: false, origin: '203.0.113.70', protocol: 'HTTPS', port: 443,
    seed: 71, base: 68000, avgKB: 180, hit: 94.3, err: 0.21, certDays: 112, created: '2025-09-02 13:26', updated: '2026-12-02 12:10',
    domains: [['@', '203.0.113.70', 'valid'], ['www', 'blog.example.net', 'valid']],
    nameservers: [], cname: 'blog.example.net.w.cdngslb.com',
    quota: { flux: 200, used: 41, purge: 500, purgeUsed: 11, rules: 20, rulesUsed: 6 },
  },
  {
    id: 'zone-cf-api', name: 'api.example.com', route: 'cloudflare', providerName: 'Cloudflare', aid: 3, accountName: 'Cloudflare',
    plan: 'Pro', area: 'global', access: 'NS', status: 'pending', paused: false, origin: '203.0.113.21', protocol: 'HTTPS', port: 443,
    seed: 83, base: 0, avgKB: 40, hit: 0, err: 0, certDays: null, created: '2026-12-02 16:20', updated: '2026-12-02 16:20',
    domains: [], nameservers: ['dana.ns.cloudflare.com', 'kirk.ns.cloudflare.com'], cname: '—', verify: 'verify_9f2c41ba',
    quota: { flux: 300, used: 0, purge: 500, purgeUsed: 0, rules: 20, rulesUsed: 0 },
  },
  {
    id: 'zone-esa-assets', name: 'assets.example.dev', route: 'aliyun_esa', providerName: '阿里云 ESA', aid: 5, accountName: '阿里云 ESA 演示账户',
    plan: 'ESA 基础版', area: 'overseas', access: 'CNAME', status: 'active', paused: false, origin: 'assets-origin.example.dev', protocol: 'HTTPS', port: 443,
    seed: 97, base: 118000, avgKB: 740, hit: 95.7, err: 0.14, certDays: 203, created: '2026-08-14 09:00', updated: '2026-12-02 18:32',
    domains: [['assets', 'assets-origin.example.dev', 'valid'], ['img', 'assets-origin.example.dev', 'valid'], ['fonts', 'assets-origin.example.dev', 'valid']],
    nameservers: [], cname: 'assets.example.dev.cname.com',
    quota: { flux: 400, used: 208, purge: 800, purgeUsed: 71, rules: 30, rulesUsed: 14 },
  },
  {
    id: 'zone-eo-video', name: 'video.example.io', route: 'tencent_edgeone', providerName: '腾讯云 EdgeOne', aid: 6, accountName: '腾讯云 EdgeOne 演示账户',
    plan: '企业版', area: 'global', access: 'CNAME', status: 'active', paused: false, origin: 'vod-origin.example.io', protocol: 'HTTPS', port: 443,
    seed: 101, base: 1480000, avgKB: 2200, hit: 99.1, err: 0.06, certDays: 41, created: '2026-05-06 15:45', updated: '2026-12-02 21:35',
    domains: [['vod', 'vod-origin.example.io', 'valid'], ['live', 'live-origin.example.io', 'valid'], ['@', 'vod-origin.example.io', 'valid']],
    nameservers: [], cname: 'video.example.io.eo.dnsv1.com',
    quota: { flux: 5000, used: 3120, purge: 10000, purgeUsed: 1280, rules: 100, rulesUsed: 46 },
  },
  {
    id: 'zone-baidu-legacy', name: 'legacy.example.com', route: 'baidu', providerName: '百度云加速', aid: 4, accountName: '百度云加速',
    plan: '基础版', area: 'domestic', access: 'CNAME', status: 'error', paused: false, origin: '203.0.113.99', protocol: 'HTTP', port: 80,
    seed: 113, base: 1800, avgKB: 120, hit: 62.4, err: 8.6, certDays: 3, created: '2023-11-19 10:40', updated: '2026-12-02 06:12',
    domains: [['@', '203.0.113.99', 'expiring', 'offline']],
    nameservers: [], cname: 'legacy.example.com.a.bdydns.com',
    quota: { flux: 50, used: 49, purge: 200, purgeUsed: 196, rules: 10, rulesUsed: 10 },
    error: '回源不可达：连接源站 203.0.113.99:80 超时（最近 3 次探测均失败）',
  },
];

const SITES = SITE_DEFS.map((d) => {
  const metrics = siteMeter(d.seed, d.base, d.avgKB, d.hit, d.err);
  const domains = siteDomains(d.name, d.domains);
  const cert = siteCert(domains, d.certDays);
  const active = d.status === 'active';
  return {
    id: d.id,
    name: d.name,
    route: d.route,
    providerName: d.providerName,
    accountId: d.aid,
    accountName: d.accountName,
    plan: d.plan,
    area: d.area,
    accessType: d.access,
    status: d.status,
    paused: d.paused,
    origin: d.origin,
    protocol: d.protocol,
    port: d.port,
    domainCount: domains.length,
    domains,
    cert,
    metrics,
    nameServers: d.nameservers,
    cname: d.cname,
    verifyCode: d.verify || '',
    quota: d.quota,
    originInfo: buildOrigin(d, metrics),
    security: { supported: false, accountOnly: true, reason: '该厂商未提供站点级 WAF 模式与规则开关接口，仅支持账号级安全配置（请在 CDN 账户的安全配置中操作）。', wafMode: 'off', blocked24h: 0, challenged24h: 0, allowed24h: 0, rules: [], allow: [], deny: [], falsePositive: null },
    error: d.error || '',
    cacheRules: active || d.status === 'error' ? SITE_CACHE_RULES.map((r) => ({ ...r })) : [],
    events:
      d.status === 'pending'
        ? [{ time: d.created, type: 'site', text: `站点已创建，等待 ${d.access} 归属验证` }]
        : d.status === 'paused'
          ? [
              { time: d.updated, type: 'site', text: '站点已暂停，边缘节点停止调度' },
              { time: '2026-11-20 16:40', type: 'rule', text: '更新缓存规则 /static/*' },
            ]
          : d.status === 'error'
            ? [
                { time: d.updated, type: 'error', text: '回源探测失败，已触发告警' },
                { time: '2026-11-28 09:12', type: 'cert', text: '证书即将到期，自动续签待处理' },
                { time: '2026-11-20 16:40', type: 'rule', text: '更新缓存规则 /static/*' },
              ]
            : [
                { time: d.updated, type: 'purge', text: '刷新缓存 128 个 URL' },
                { time: '2026-11-28 09:12', type: 'cert', text: '证书自动续签成功，覆盖 3 个域名' },
                { time: '2026-11-20 16:40', type: 'rule', text: '更新缓存规则 /static/*' },
                { time: d.created, type: 'site', text: `站点接入完成（${d.access} 方式）` },
              ],
    createdAt: d.created,
    updatedAt: d.updated,
  };
});

/* ---------------------------------------------------------------- 站点策略 */

const SITE_POLICIES: any[] = [
  {
    id: 1, name: '全站强制 HTTPS', group: 'security', priority: 10, enabled: true,
    conditions: [],
    action: { type: 'forceHttps' },
    scope: 'all', siteIds: [],
    hits7d: 184206,
    updatedAt: '2026-09-18 13:20', updatedBy: 'ops',
    note: '新接入的站点默认继承这条，不用逐个配',
    dispatch: { 'zone-cf-api': 'missing' },
  },
  {
    id: 2, name: 'HSTS 180 天', group: 'security', priority: 20, enabled: true,
    conditions: [],
    action: { type: 'hsts', value: '180' },
    scope: 'sites', siteIds: ['1000000001', 'zone-eo-demo', 'zone-cf-shop', 'zone-tcdn-blog'],
    hits7d: 96240,
    updatedAt: '2026-11-02 09:44', updatedBy: 'ops',
    note: '先只给验证过全站 HTTPS 的四个站点开，回滚成本高',
    dispatch: { 'zone-tcdn-static': 'missing', 'zone-cf-api': 'missing', 'zone-baidu-static': 'na' },
  },
  {
    id: 3, name: '拦截常见扫描器', group: 'security', priority: 5, enabled: true,
    conditions: [{ field: 'ua', op: 'contains', value: 'sqlmap' }],
    action: { type: 'block' },
    scope: 'all', siteIds: [],
    hits7d: 3128,
    updatedAt: '2026-08-07 17:02', updatedBy: 'ops',
    dispatch: {},
  },
  {
    id: 4, name: '登录接口限速', group: 'security', priority: 15, enabled: true,
    conditions: [
      { field: 'path', op: 'eq', value: '/api/login' },
      { field: 'method', op: 'eq', value: 'POST' },
    ],
    action: { type: 'rateLimit', value: '20' },
    scope: 'all', siteIds: [],
    hits7d: 48120,
    updatedAt: '2026-10-21 11:30', updatedBy: 'lin',
    note: '按源 IP 计数，超出返回 429。压测期间临时提到过 200',
    dispatch: { 'zone-cf-api': 'missing' },
  },
  {
    id: 5, name: '静态资源长缓存', group: 'cache', priority: 40, enabled: true,
    conditions: [{ field: 'path', op: 'prefix', value: '/assets/' }],
    action: { type: 'cacheTTL', value: '2592000' },
    scope: 'all', siteIds: [],
    hits7d: 2864120,
    updatedAt: '2026-11-19 15:12', updatedBy: 'ops',
    note: '文件名带 hash，30 天不用改',
    dispatch: { 'zone-eo-demo': 'syncing' },
  },
  {
    id: 6, name: 'HTML 不缓存', group: 'cache', priority: 30, enabled: true,
    conditions: [{ field: 'path', op: 'suffix', value: '.html' }],
    action: { type: 'bypass' },
    scope: 'all', siteIds: [],
    hits7d: 402880,
    updatedAt: '2026-07-30 10:06', updatedBy: 'ops',
    dispatch: {},
  },
  {
    id: 7, name: '接口不缓存', group: 'cache', priority: 35, enabled: true,
    conditions: [{ field: 'path', op: 'prefix', value: '/api/' }],
    action: { type: 'bypass' },
    scope: 'all', siteIds: [],
    hits7d: 1174300,
    updatedAt: '2026-07-30 10:06', updatedBy: 'ops',
    dispatch: { 'zone-baidu-static': 'failed' },
  },
  {
    id: 8, name: '图片缓存 7 天', group: 'cache', priority: 45, enabled: true,
    conditions: [{ field: 'path', op: 'prefix', value: '/images/' }],
    action: { type: 'cacheTTL', value: '604800' },
    scope: 'sites', siteIds: ['zone-acdn-img', 'zone-tcdn-static', '1000000001'],
    hits7d: 1642090,
    updatedAt: '2026-11-27 16:48', updatedBy: 'lin',
    dispatch: {},
  },
  {
    id: 9, name: 'cdn-static 全站缓存 1 小时', group: 'cache', priority: 50, enabled: true,
    conditions: [{ field: 'path', op: 'prefix', value: '/' }],
    action: { type: 'cacheTTL', value: '3600' },
    scope: 'sites', siteIds: ['zone-tcdn-static'],
    hits7d: 218400,
    updatedAt: '2026-11-30 09:05', updatedBy: 'lin',
    note: '老规则，当初为了压回源临时加的，一直没删',
    dispatch: {},
  },
  {
    id: 10, name: '回源补 X-Forwarded-Host', group: 'origin', priority: 60, enabled: true,
    conditions: [],
    action: { type: 'addHeader', value: 'X-Forwarded-Host: $host' },
    scope: 'all', siteIds: [],
    hits7d: 0,
    updatedAt: '2026-06-13 08:40', updatedBy: 'ops',
    note: '源站按这个头做多站点分流，缺了会全部落到默认站点',
    dispatch: {},
  },
  {
    id: 11, name: '图片回源到 OSS', group: 'origin', priority: 55, enabled: true,
    conditions: [{ field: 'path', op: 'prefix', value: '/images/' }],
    action: { type: 'setOrigin', value: 'oss-cn-hangzhou.aliyuncs.com:443' },
    scope: 'sites', siteIds: ['zone-acdn-img'],
    hits7d: 486100,
    updatedAt: '2026-11-08 14:22', updatedBy: 'ops',
    dispatch: {},
  },
  {
    id: 12, name: '旧域名 301 到主站', group: 'access', priority: 8, enabled: true,
    conditions: [{ field: 'host', op: 'eq', value: 'old.example.com' }],
    action: { type: 'redirect', value: 'https://www.example.com$request_uri' },
    scope: 'all', siteIds: [],
    hits7d: 12480,
    updatedAt: '2026-05-02 20:11', updatedBy: 'ops',
    note: '迁移过去两年了，还能收到流量，先留着',
    dispatch: { 'zone-cf-api': 'failed' },
  },
  {
    id: 14, name: '接口缓存 5 分钟', group: 'cache', priority: 34, enabled: true,
    conditions: [{ field: 'path', op: 'prefix', value: '/api/' }],
    action: { type: 'cacheTTL', value: '300' },
    scope: 'sites', siteIds: ['zone-eo-demo'],
    hits7d: 268400,
    updatedAt: '2026-11-25 10:18', updatedBy: 'lin',
    note: 'demo-eo 的接口压不住，先加 5 分钟缓存顶一下',
    dispatch: {},
  },
  {
    id: 15, name: '图片缓存 30 天', group: 'cache', priority: 44, enabled: true,
    conditions: [{ field: 'path', op: 'prefix', value: '/images/' }],
    action: { type: 'cacheTTL', value: '2592000' },
    scope: 'sites', siteIds: ['zone-tcdn-static'],
    hits7d: 512800,
    updatedAt: '2026-11-29 14:36', updatedBy: 'lin',
    note: 'cdn-static 的图片更新频次很低，可以压更久',
    dispatch: {},
  },
  {
    id: 13, name: 'img-cdn 回退 HTTP', group: 'access', priority: 9, enabled: false,
    conditions: [{ field: 'host', op: 'eq', value: 'img-cdn.com' }],
    action: { type: 'redirect', value: 'http://img-cdn.com$request_uri' },
    scope: 'sites', siteIds: ['zone-acdn-img'],
    hits7d: 0,
    updatedAt: '2026-11-26 18:03', updatedBy: 'lin',
    note: '排查证书问题时临时建的，已停用，别忘了删',
    dispatch: {},
  },
];

const SITE_POLICY_FAILURES: Record<string, string> = {
  '1:zone-cf-api': '站点仍在验证中（CNAME 未生效），下发被拒绝',
  '7:zone-baidu-static': '站点已暂停，边缘节点不接受配置变更',
  '12:zone-cf-api': '站点仍在验证中（CNAME 未生效），下发被拒绝',
};

/* ---------------------------------------------------------------- 风险与待办 */

const INBOX_SIGNALS: any[] = [
  {
    id: 'sig-7', source: 'cert', severity: 'critical',
    title: 'mail-gateway.com 的证书已过期 28 天',
    why: '邮件客户端会直接拒绝 TLS 握手，SMTP 投递静默失败——发件人只看到延迟退信，看不出是证书的问题。',
    evidence: '到期 2026-11-08 · 手动导入 · 没有自动续签',
    action: '重新签发', to: '/v2/certificates',
    deadline: '2026-11-08', impact: 2, impactUnit: '个域名',
    since: '2026-11-09', state: 'open',
  },
  {
    id: 'sig-22', source: 'credential', severity: 'critical',
    title: '全栈云主账号的 AccessKey 已过期 6 天',
    why: '两个部署任务认证被拒，其中对象存储那个已经连续失败 3 次；不换 Key，重试多少次都没用。',
    evidence: '到期 2026-11-30 · scope=all · 由 ops 维护',
    action: '立即轮换', to: '/v2/deploy-accounts',
    deadline: '2026-11-30', impact: 3, impactUnit: '个任务',
    since: '2026-12-01', state: 'open',
  },
  {
    id: 'sig-deploy-4', source: 'deploy', severity: 'critical',
    title: '「对象存储证书」2/3 节点部署失败',
    why: '新证书只上了 1 个节点，另外两个还在用旧证书；客户端命中旧节点就会报证书错误。',
    evidence: '上次执行 2026-12-05 21:12 · 失败原因：认证被拒（凭据过期）',
    action: '查看节点', to: '/v2/deploy',
    impact: 2, impactUnit: '个节点',
    since: '2026-12-05', state: 'open',
  },
  {
    id: 'sig-9', source: 'cert', severity: 'critical',
    title: '促销页证书签发失败，已重试 3 次',
    why: 'DNS 验证记录 300 秒内没生效；活动 12-08 上线，现在这张证书还没有着落。',
    evidence: '2026-12-01 22:05 起 · _acme-challenge 未生效 · 手动触发',
    action: '查看日志', to: '/v2/certificates',
    deadline: '2026-12-08', impact: 1, impactUnit: '个域名',
    since: '2026-12-01', state: 'open',
  },
  {
    id: 'sig-5', source: 'cert', severity: 'high',
    title: 'img-cdn.com 的证书 11 天后到期，它是手动导入的',
    why: '不会自动续签。到期那一刻所有图片都会 404，而这套证书没有备份。',
    evidence: '到期 2026-12-17 · DigiCert · 自动续签关闭',
    action: '换成自动签发', to: '/v2/certificates',
    deadline: '2026-12-17', impact: 3, impactUnit: '个域名',
    since: '2026-11-17', state: 'open',
  },
  {
    id: 'sig-policy-conflict', source: 'policy', severity: 'high',
    title: 'demo-eo.com 上「接口缓存 5 分钟」与「接口不缓存」同时生效',
    why: '同一个 /api/ 请求，一条要缓存一条不缓存；实际结果取决于厂商执行顺序，下单接口可能返回 5 分钟前的库存。',
    evidence: 'P34 与 P35 · 同一站点 · 条件完全相同',
    action: '处理冲突', to: '/v2/site-rules',
    impact: 1, impactUnit: '个站点',
    since: '2026-11-25', state: 'open',
  },
  {
    id: 'sig-site-api', source: 'site', severity: 'high',
    title: 'api.example.com 接入 4 天，CNAME 仍未生效',
    why: '站点处于待验证，边缘节点不接受配置——3 条策略和 1 张证书都没法下发。',
    evidence: '2026-12-02 16:20 创建 · 当前 NS：dana / kirk.ns.cloudflare.com',
    action: '检查解析', to: '/v2/sites',
    impact: 3, impactUnit: '条策略',
    since: '2026-12-02', state: 'open',
  },
  {
    id: 'sig-2', source: 'cert', severity: 'high',
    title: 'api.example.com 的证书 14 天后到期，上次续签失败了 3 次',
    why: '自动续签会在到期前 30 天开始尝试，它已经错过了第一轮；再失败就只能手动签。',
    evidence: "到期 2026-12-20 · Let\'s Encrypt · 最近一次失败：DNS 超时",
    action: '立即续签', to: '/v2/certificates',
    deadline: '2026-12-20', impact: 1, impactUnit: '个域名',
    since: '2026-12-03', state: 'open',
  },
  {
    id: 'sig-domain', source: 'domain', severity: 'medium',
    title: '2 个域名在 30 天内到期，其中 1 个没开自动续费',
    why: '域名过期比证书更致命——证书能重签，域名被释放就要走赎回流程，还不一定赎得回来。',
    evidence: 'demo.org 2027-01-08 · example.com 2027-01-12',
    action: '检查续费', to: '/v2/domains',
    deadline: '2026-12-31', impact: 2, impactUnit: '个域名',
    since: '2026-12-04', state: 'open',
  },
  {
    id: 'sig-cred-24', source: 'credential', severity: 'medium',
    title: '测试面板的凭据 12 天后到期',
    why: '预发环境用它部署，到期后预发会停更；虽然不影响生产，但会让联调卡住。',
    evidence: '到期 2026-12-18 · 宝塔面板 · 1 个任务',
    action: '续期', to: '/v2/deploy-accounts',
    deadline: '2026-12-18', impact: 1, impactUnit: '个任务',
    since: '2026-12-04', state: 'open',
  },
  {
    id: 'sig-10', source: 'cert', severity: 'medium',
    title: 'gov-service.example.gov.cn 的证书 22 天后到期',
    why: '政务站点的证书变更要走备案流程，实际留给你操作的时间不到两周。',
    evidence: '到期 2026-12-28 · Google Trust · 自动续签已开',
    action: '提前续签', to: '/v2/certificates',
    deadline: '2026-12-28', impact: 1, impactUnit: '个域名',
    since: '2026-12-05', state: 'open',
  },
  {
    id: 'sig-scope', source: 'credential', severity: 'low',
    title: '全栈云主账号的 AK 权限是 scope=all',
    why: '一把 Key 能改整个账号下的所有资源；部署其实只需要证书写入权限。',
    evidence: '当前用于 2 个部署任务 · 建议收敛到 cert:write',
    action: '收敛权限', to: '/v2/deploy-accounts',
    impact: 1, impactUnit: '个凭据',
    since: '2026-11-20', state: 'open',
  },
  {
    id: 'sig-policy-miss', source: 'policy', severity: 'low',
    title: '「HTML 不缓存」在 static.example.org 上没有生效',
    why: '站点已暂停，配置变更被拒；如果打算重新启用，这条会跟着恢复。',
    evidence: '下发失败 2026-11-29 · 站点状态：已暂停',
    action: '查看', to: '/v2/site-rules',
    impact: 1, impactUnit: '个站点',
    since: '2026-11-29', state: 'open',
  },
];

const INBOX_FLOW = {
  added: 10,
  resolved: 11,
  byDay: [
    { day: '11-30', added: 1, resolved: 2 },
    { day: '12-01', added: 2, resolved: 1 },
    { day: '12-02', added: 3, resolved: 1 },
    { day: '12-03', added: 1, resolved: 3 },
    { day: '12-04', added: 2, resolved: 1 },
    { day: '12-05', added: 1, resolved: 2 },
    { day: '12-06', added: 0, resolved: 1 },
  ],
};

/* ---------------------------------------------------------------- 任务调度心跳 */

/**
 * 每个任务近 7 天（11-30 → 12-06）的节奏编码：
 * s 成功 / p 部分成功 / f 失败 / m 该跑没跑 / - 没安排
 * 真实系统里这串由运行记录聚合出来，这里手写是为了让每种「病」都各有一个样本。
 */
const TASK_BEATS: Record<string, string> = {
  'switch-1': 'sssssss',
  'switch-2': '-------',
  'switch-3': '-------',
  'switch-4': 'ssmmmmm',
  'switch-5': 's------',
  'optimize-1': 'sssssss',
  'optimize-2': 'sssssss',
  'optimize-3': '-------',
  'optimize-4': 'ssspfff',
  'check-1': 'sssssss',
  'check-2': 'sssssff',
  'check-3': '-------',
  'check-4': 'ssssssm',
  'check-5': 'sssssss',
  'preheat-1': 'sssssss',
  'preheat-2': 'ssssspm',
  'preheat-3': '-------',
  'preheat-4': '-------',
  'preheat-5': 'sssssss',
  'deploy-1': 'ss--s-f',
  'deploy-2': 's--ss--',
  'deploy-3': '--ss--s',
  'deploy-4': 's-s--f-',
  'deploy-5': '-------',
};

/** 每条任务每天大概几点跑；只用来生成「03:00 · 41 秒」这种细节文案 */
const TASK_CLOCK: Record<string, string> = {
  'switch-1': '00:00',
  'switch-4': '02:00',
  'switch-5': '09:00',
  'optimize-1': '00:00',
  'optimize-2': '04:30',
  'optimize-4': '12:00',
  'check-1': '04:00',
  'check-2': '21:30',
  'check-4': '18:00',
  'check-5': '06:30',
  'preheat-1': '03:00',
  'preheat-2': '12:00',
  'preheat-5': '07:30',
  'deploy-1': '11:20',
  'deploy-2': '11:20',
  'deploy-3': '19:05',
  'deploy-4': '21:12',
};

const FAIL_NOTE: Record<string, string> = {
  'optimize-4': 'CloudFront 403',
  'check-2': '2 条记录不一致',
  'deploy-4': '认证被拒（凭据过期）',
};

const BEAT_DAYS = ['11-30', '12-01', '12-02', '12-03', '12-04', '12-05', '12-06'];

function buildTaskBeats() {
  const out: Record<string, { code: string; times: string[] }> = {};
  Object.entries(TASK_BEATS).forEach(([key, code]) => {
    const clock = TASK_CLOCK[key] || '—';
    const times = code.split('').map((c) => {
      if (c === 's') return `${clock} · 正常完成`;
      if (c === 'p') return `${clock} · 部分成功`;
      if (c === 'f') return `${clock} · ${FAIL_NOTE[key] || '执行失败'}`;
      if (c === 'm') return `应 ${clock} 执行，未发生`;
      return '没有运行';
    });
    out[key] = { code, times };
  });
  return out;
}

/* ---------------- 依赖编排：一条链就是一件有先后的事 ----------------
 * 步骤只有两种：引用任务中心的任务，或者链自己做的事（签发 / 等待 / 探活 / 归档）。
 * 「上游失败 → 下游未执行」不是失败，是没跑；这个区别必须留在数据里。
 */
const CHAINS: any[] = [
  {
    id: 1,
    name: '证书续期全流程',
    note: '到期前 30 天自动续签，签下来立刻部署，最后探活确认线上用的就是新证书。',
    enabled: true,
    trigger: 'event',
    triggerText: '到期前 30 天 · 每天 03:00 检查',
    triggerDetail: '证书进入续期窗口后由签发事件触发；今天这一轮是人工提前补跑的。',
    owner: 'ops',
    after: null,
    cycle: { id: 'CR-1206-01', startedAt: '2026-12-06 22:30:04', trigger: '手动补跑（证书 22:28 签发完成）', at: 1 },
    steps: [
      {
        key: 's1',
        mode: 'action',
        act: 'issue',
        label: '续签 *.shop-example.cn',
        target: "Let's Encrypt · DNS-01",
        gate: 'success',
        timeoutMin: 10,
        state: 'done',
        startedAt: '2026-12-06 22:30:04',
        endedAt: '2026-12-06 22:30:52',
        ms: 48000,
        note: 'DNS 验证一次通过',
        artifact: { label: '证书', value: '#9142 · 有效期至 2027-03-06' },
      },
      {
        key: 's2',
        mode: 'task',
        taskKey: 'deploy-1',
        label: 'Nginx 证书部署',
        target: 'shop-example.cn · 3 个节点',
        gate: 'success',
        timeoutMin: 15,
        state: 'failed',
        startedAt: '2026-12-06 22:31:00',
        endedAt: '2026-12-06 22:34:12',
        ms: 192000,
        note: '2/3 节点成功',
        why: 'web-prod-03（10.0.3.13:22）连接超时，另外 2 个节点已更新——集群里现在有两个版本的证书',
        artifact: { label: '部署结果', value: '2 成功 / 1 失败' },
      },
      {
        key: 's3',
        mode: 'task',
        taskKey: 'preheat-1',
        label: '预热首页与商品页',
        target: 'shop-example.cn · 6 个 URL',
        gate: 'success',
        timeoutMin: 30,
        state: 'blocked',
        why: '上一步没有成功，预热会在旧证书上建立缓存',
      },
      {
        key: 's4',
        mode: 'action',
        act: 'probe',
        label: '探活校验证书链',
        target: '4 条线路 · HTTPS',
        gate: 'success',
        timeoutMin: 10,
        state: 'blocked',
        why: '部署没完成，探活只会测到旧证书',
      },
    ],
    history: [
      { at: '2026-12-06 22:30', result: 'fail', ms: 252000, diedAt: 1, note: 'web-prod-03 连接超时' },
      { at: '2026-11-26 03:00', result: 'ok', ms: 214000, diedAt: -1 },
      { at: '2026-11-19 03:00', result: 'ok', ms: 198000, diedAt: -1 },
      { at: '2026-11-12 03:00', result: 'ok', ms: 226000, diedAt: -1 },
      { at: '2026-11-05 03:00', result: 'ok', ms: 205000, diedAt: -1 },
    ],
  },
  {
    id: 2,
    name: '切换后刷新',
    note: '容灾切换成功不代表用户已经访问到新集群：解析没生效就刷缓存，刷掉的是旧回源。',
    enabled: true,
    trigger: 'event',
    triggerText: '由「切换记录」完成后触发',
    triggerDetail: '任何一个指向 shop-example.cn 的容灾切换任务成功后立即开始。',
    owner: 'ops',
    after: null,
    cycle: { id: 'CR-1206-02', startedAt: '2026-12-06 23:04:09', trigger: 'switch-1 切换成功', at: 1 },
    steps: [
      {
        key: 's1',
        mode: 'task',
        taskKey: 'switch-1',
        label: '切换 shop 记录',
        target: 'shop.shop-example.cn → 203.0.113.40',
        gate: 'success',
        timeoutMin: 5,
        state: 'done',
        startedAt: '2026-12-06 23:04:09',
        endedAt: '2026-12-06 23:04:17',
        ms: 8000,
        note: 'TTL 120 秒',
        artifact: { label: '记录值', value: '203.0.113.40（备用集群）' },
      },
      {
        key: 's2',
        mode: 'action',
        act: 'dns-wait',
        label: '等待解析生效',
        target: '电信 / 联通 / 移动 / 境外',
        gate: 'success',
        timeoutMin: 15,
        state: 'running',
        startedAt: '2026-12-06 23:04:18',
        waitedMin: 8,
        note: '4 条线路已生效 3 条，联通上海仍是旧值',
      },
      {
        key: 's3',
        mode: 'action',
        act: 'purge',
        label: '刷新全站缓存',
        target: 'shop-example.cn · 全量',
        gate: 'success',
        timeoutMin: 10,
        state: 'waiting',
        waitedMin: 8,
      },
      {
        key: 's4',
        mode: 'action',
        act: 'probe',
        label: '首页探活',
        target: '20 个抽样 URL',
        gate: 'success',
        timeoutMin: 10,
        state: 'waiting',
        waitedMin: 8,
      },
    ],
    history: [
      { at: '2026-12-06 23:04', result: 'partial', ms: 0, diedAt: 1, note: '联通上海这一轮等了 6 分钟才生效' },
      { at: '2026-12-03 00:00', result: 'ok', ms: 340000, diedAt: -1 },
      { at: '2026-12-02 00:00', result: 'ok', ms: 298000, diedAt: -1 },
      { at: '2026-12-01 00:00', result: 'ok', ms: 312000, diedAt: -1 },
    ],
  },
  {
    id: 3,
    name: '发版后刷新与校验',
    note: '发布流水线打完包调这里：先刷缓存、再预热、最后抽样探活，确认用户拿到的是新版本。',
    enabled: true,
    trigger: 'manual',
    triggerText: '由发布流水线调用',
    triggerDetail: 'Webhook 触发，带上本次发布的版本号与 URL 清单。',
    owner: 'devops',
    after: null,
    cycle: { id: 'CR-1206-03', startedAt: '2026-12-06 20:12:00', trigger: 'Webhook（release v2.8.3）', at: 3, totalMs: 72000 },
    steps: [
      {
        key: 's1',
        mode: 'action',
        act: 'purge',
        label: '刷新图片缓存',
        target: 'img-cdn.com · 1,842 个对象',
        gate: 'success',
        timeoutMin: 3,
        state: 'done',
        startedAt: '2026-12-06 20:12:00',
        endedAt: '2026-12-06 20:12:00',
        ms: 420,
        note: '目录级刷新，秒级生效',
        artifact: { label: '刷新增量', value: '1,842 个对象' },
      },
      {
        key: 's2',
        mode: 'task',
        taskKey: 'preheat-2',
        label: '静态资源预热',
        target: 'img-cdn.com · 4 个 URL',
        gate: 'success',
        timeoutMin: 5,
        state: 'done',
        startedAt: '2026-12-06 20:12:01',
        endedAt: '2026-12-06 20:12:39',
        ms: 38000,
        note: '4/4 命中边缘节点',
        artifact: { label: '命中率', value: '100%' },
      },
      {
        key: 's3',
        mode: 'task',
        taskKey: 'check-4',
        label: '图片域名解析检测',
        target: 'img-cdn.com · CNAME',
        gate: 'always',
        timeoutMin: 5,
        state: 'done',
        startedAt: '2026-12-06 20:12:40',
        endedAt: '2026-12-06 20:12:45',
        ms: 5000,
        note: '1 条 CNAME 指向异常，已生成待办',
        artifact: { label: '检测结果', value: '1 条异常' },
      },
      {
        key: 's4',
        mode: 'action',
        act: 'probe',
        label: '抽样探活',
        target: '20 个 URL · 4 条线路',
        gate: 'success',
        timeoutMin: 5,
        state: 'done',
        startedAt: '2026-12-06 20:12:45',
        endedAt: '2026-12-06 20:13:12',
        ms: 27000,
        note: '全部 200，首字节中位数 86 ms',
      },
    ],
    history: [
      { at: '2026-12-06 20:12', result: 'ok', ms: 72000, diedAt: -1, note: '有 1 条 CNAME 告警' },
      { at: '2026-12-05 19:40', result: 'ok', ms: 68000, diedAt: -1 },
      { at: '2026-12-04 16:22', result: 'fail', ms: 41000, diedAt: 1, note: '预热 2/4 失败：源站 502' },
      { at: '2026-12-03 11:08', result: 'ok', ms: 91000, diedAt: -1 },
    ],
  },
  {
    id: 4,
    name: '每周 DNS 备份',
    note: '导出 → 与上周比对 → 归档。比对发现少记录不停链，但会附在归档里告诉人少了什么。',
    enabled: true,
    trigger: 'cron',
    triggerText: '每周一 02:00',
    triggerDetail: '下一轮 2026-12-07 02:00。归档保留 12 周。',
    owner: 'ops',
    after: null,
    cycle: { id: 'CR-1130-01', startedAt: '2026-11-30 02:00:00', trigger: '定时', at: 2, totalMs: 63000 },
    steps: [
      {
        key: 's1',
        mode: 'action',
        act: 'export',
        label: '导出全部解析记录',
        target: '6 个域名 · 4 个服务商',
        gate: 'success',
        timeoutMin: 5,
        state: 'done',
        startedAt: '2026-11-30 02:00:00',
        endedAt: '2026-11-30 02:00:41',
        ms: 41000,
        note: '4 个账号逐一拉取',
        artifact: { label: '记录数', value: '1,284 条' },
      },
      {
        key: 's2',
        mode: 'action',
        act: 'verify',
        label: '与上周快照比对',
        target: 'dns-backup/2026-11-23.json',
        gate: 'always',
        timeoutMin: 2,
        state: 'failed',
        startedAt: '2026-11-30 02:00:42',
        endedAt: '2026-11-30 02:00:44',
        ms: 2000,
        note: '比上周少 3 条',
        why: '少了 3 条记录（2 条测试记录已删、1 条待确认）。设的是「不论结果都继续」，所以归档照常进行。',
        artifact: { label: '差异', value: '-3 条' },
      },
      {
        key: 's3',
        mode: 'action',
        act: 'upload',
        label: '压缩并归档',
        target: '对象存储 · oss-bucket-a',
        gate: 'always',
        timeoutMin: 5,
        state: 'done',
        startedAt: '2026-11-30 02:00:45',
        endedAt: '2026-11-30 02:01:03',
        ms: 18000,
        note: '差异清单已附在同一份归档里',
        artifact: { label: '归档', value: 'dns-backup/2026-11-30.json.gz · 412 KB' },
      },
    ],
    history: [
      { at: '2026-11-30 02:00', result: 'partial', ms: 63000, diedAt: 1, note: '少 3 条，已归档' },
      { at: '2026-11-23 02:00', result: 'ok', ms: 58000, diedAt: -1 },
      { at: '2026-11-16 02:00', result: 'ok', ms: 61000, diedAt: -1 },
    ],
  },
  {
    id: 5,
    name: '新站上线',
    note: '新域名从签证书到能访问的全过程。配好了但还没启用，等 new-brand.cn 的备案下来。',
    enabled: false,
    trigger: 'manual',
    triggerText: '手动 · 上线前跑一次',
    triggerDetail: '上线窗口内手动触发，跑完再看是否接到定时里。',
    owner: 'ops',
    after: null,
    steps: [
      {
        key: 's1',
        mode: 'action',
        act: 'issue',
        label: '申请 new-brand.cn 证书',
        target: 'Let\'s Encrypt · DNS-01',
        gate: 'success',
        timeoutMin: 15,
        state: 'idle',
      },
      {
        key: 's2',
        mode: 'task',
        taskKey: 'deploy-3',
        label: 'CDN 证书上传',
        target: 'img-cdn.com',
        gate: 'success',
        timeoutMin: 10,
        state: 'idle',
      },
      {
        key: 's3',
        mode: 'action',
        act: 'rules',
        label: '下发站点策略',
        target: '强制 HTTPS · 静态长缓存',
        gate: 'success',
        timeoutMin: 5,
        state: 'idle',
      },
      {
        key: 's4',
        mode: 'task',
        taskKey: 'preheat-4',
        label: '预热上线素材',
        target: 'new-brand.cn · 2 个 URL',
        gate: 'always',
        timeoutMin: 10,
        state: 'idle',
      },
    ],
    history: [],
  },
];
let chainSeq = 5;

/** 人工放行记录：跳过依赖是允许的，但不能是无痕的 */
const CHAIN_RELEASES: any[] = [
  {
    id: 3,
    chainId: 1,
    chainName: '证书续期全流程',
    stepKey: 's2',
    stepLabel: 'Nginx 证书部署',
    by: 'ops',
    at: '2026-11-26 03:12',
    reason: 'web-prod-03 在维护窗口内，先让另外两台更新',
    after: '第 3、4 步照常执行',
  },
  {
    id: 2,
    chainId: 2,
    chainName: '切换后刷新',
    stepKey: 's2',
    stepLabel: '等待解析生效',
    by: 'ops',
    at: '2026-12-03 00:06',
    reason: '联通线路探测一直超时，人工确认已生效',
    after: '第 3、4 步照常执行',
  },
  {
    id: 1,
    chainId: 3,
    chainName: '发版后刷新与校验',
    stepKey: 's2',
    stepLabel: '静态资源预热',
    by: 'devops',
    at: '2026-12-04 16:30',
    reason: '源站 502 已修复，单独重跑预热',
    after: '第 3、4 步照常执行',
  },
];
let chainReleaseSeq = 3;

/* ---------------- 失败重试：先分类，再决定试不试 ----------------
 * 重点不是「重试几次」，而是「哪一类失败根本不值得重试」。
 * 认证失败重试 = 连续失败登录；限流重试 = 继续打人家。
 */
const RETRY_POLICIES: any[] = [
  {
    id: 1,
    name: '瞬时故障自动重试',
    note: '连接超时、5xx、连接被重置——和参数无关，重来一次往往就好。',
    enabled: true,
    classes: ['transient', 'unreachable'],
    kinds: [],
    maxAttempts: 3,
    mode: 'exp',
    baseSec: 5,
    factor: 6,
    capSec: 300,
    jitter: 20,
    onExhaust: 'notify',
    fallback: '',
    windowMin: 10,
    hit7d: 18,
    saved7d: 11,
  },
  {
    id: 2,
    name: '限流退避',
    note: '对方说「慢一点」的时候要照做。有 Retry-After 就按它，没有就固定 60 秒。',
    enabled: true,
    classes: ['rate-limit'],
    kinds: [],
    maxAttempts: 2,
    mode: 'fixed',
    baseSec: 60,
    factor: 1,
    capSec: 120,
    jitter: 10,
    onExhaust: 'pause',
    fallback: '',
    windowMin: 10,
    hit7d: 6,
    saved7d: 3,
  },
  {
    id: 3,
    name: '等上游就绪',
    note: 'DNS 生效、证书签发都要几分钟。秒级重试没有意义，改成 5 / 10 / 15 分钟。',
    enabled: true,
    classes: ['not-ready'],
    kinds: [],
    maxAttempts: 3,
    mode: 'linear',
    baseSec: 300,
    factor: 1,
    capSec: 1800,
    jitter: 0,
    onExhaust: 'notify',
    fallback: '',
    windowMin: 60,
    hit7d: 7,
    saved7d: 5,
  },
  {
    id: 4,
    name: '认证与配置：不重试',
    note: '同样的密钥、同样的参数，跑一百次也是同一个结果，只会把失败时间拉长。',
    enabled: true,
    classes: ['auth', 'config'],
    kinds: [],
    maxAttempts: 0,
    mode: 'fixed',
    baseSec: 0,
    factor: 1,
    capSec: 0,
    jitter: 0,
    onExhaust: 'notify',
    fallback: '',
    windowMin: 0,
    hit7d: 7,
    saved7d: 0,
  },
];
let retryPolicySeq = 4;

/** 正在队列里等下一次重试的作业；nextInSec 由前端每秒递减 */
const RETRY_QUEUE: any[] = [
  {
    id: 301,
    jobId: 9031,
    taskKey: 'preheat-4',
    taskTitle: '年末活动素材预热',
    target: 'new-brand.cn · 2 个 URL',
    attempt: 1,
    maxAttempts: 3,
    nextInSec: 18,
    cls: 'transient',
    error: '源站返回 502（upstream connect error）',
    policyId: 1,
    policyName: '瞬时故障自动重试',
    firstFailedAt: '2026-12-07 00:11:03',
  },
  {
    id: 302,
    jobId: 9029,
    taskKey: 'check-2',
    taskTitle: 'API 网关',
    target: 'api.example.com · A',
    attempt: 3,
    maxAttempts: 3,
    nextInSec: 128,
    cls: 'transient',
    error: '探测超时（30s），4 条线路全部未返回',
    policyId: 1,
    policyName: '瞬时故障自动重试',
    firstFailedAt: '2026-12-07 00:02:40',
  },
  {
    id: 303,
    jobId: 9026,
    taskKey: 'deploy-4',
    taskTitle: '对象存储证书',
    target: 'static.example.org · 3 个 bucket',
    attempt: 2,
    maxAttempts: 3,
    nextInSec: 42,
    cls: 'auth',
    error: '403 AccessDenied：AccessKey 已过期（2026-11-30）',
    policyId: 1,
    policyName: '瞬时故障自动重试',
    firstFailedAt: '2026-12-06 18:20:11',
    misrouted: true,
  },
];

const RETRY_STATS: any[] = [
  { cls: 'transient', failed: 15, retried: 13, saved: 11, worse: 0, avgAttempt: 1.6 },
  { cls: 'rate-limit', failed: 6, retried: 4, saved: 3, worse: 1, avgAttempt: 2.0 },
  { cls: 'not-ready', failed: 7, retried: 6, saved: 5, worse: 0, avgAttempt: 2.2 },
  { cls: 'unreachable', failed: 3, retried: 2, saved: 1, worse: 0, avgAttempt: 1.5 },
  { cls: 'auth', failed: 5, retried: 2, saved: 0, worse: 1, avgAttempt: 2.0 },
  { cls: 'config', failed: 2, retried: 0, saved: 0, worse: 0, avgAttempt: 0 },
];

const RETRY_CASES: any[] = [
  {
    at: '2026-12-05 03:12',
    task: '首页与商品页预热',
    cls: 'rate-limit',
    result: 'worse',
    note: 'CDN 刷新接口限流，按固定 60 秒重试两次，第二次仍 429，封禁从 60 秒延长到 15 分钟。三次请求换来一个更长的等待。',
  },
  {
    at: '2026-12-04 11:20',
    task: '对象存储证书',
    cls: 'auth',
    result: 'worse',
    note: 'AccessKey 过期后仍按旧规则重试 2 次，第三次触发厂商风控，账号被临时锁定 30 分钟——本该是一条通知就能解决的事。',
  },
  {
    at: '2026-12-03 21:30',
    task: '证书签发（DNS-01）',
    cls: 'not-ready',
    result: 'saved',
    note: 'TXT 记录刚写入就发起验证，第 1 次 NXDOMAIN；按 5 分钟间隔重试，第 2 次通过。这是「等上游」策略最典型的收益。',
  },
  {
    at: '2026-12-02 04:30',
    task: 'cdn-static.com 优选',
    cls: 'transient',
    result: 'saved',
    note: '采集节点 TLS 握手失败，第 1 次重试（5 秒后）就恢复。没有这次重试，当天会少一轮 12 条记录的优选。',
  },
];

/* ---------------- 变更审批 ---------------- */
const AP_ME = { name: 'ops', role: '运维' };

const APPROVAL_RULES: any[] = [
  {
    id: 1,
    name: '删除类一律双人',
    note: '删除没有撤销键。域名、解析、证书的删除，都要另一个角色确认。',
    kinds: ['domain', 'dns', 'cert'],
    minScore: 0,
    priority: 40,
    need: 2,
    roles: ['运维'],
    excludeRequester: true,
    windowMin: 30,
    ttlHours: 48,
    enabled: true,
    hits30d: 6,
  },
  {
    id: 2,
    name: '高风险变更',
    note: '评分 62 以上：影响面大、生产环境、或多个站点依赖。',
    kinds: ['domain', 'dns', 'cert', 'backup', 'task', 'site', 'directory'],
    minScore: 62,
    priority: 30,
    need: 2,
    roles: ['运维'],
    excludeRequester: true,
    windowMin: 30,
    ttlHours: 48,
    enabled: true,
    hits30d: 11,
  },
  {
    id: 3,
    name: '生产解析批量修改',
    note: '一次改 5 条以上的生产解析，需要一个人确认范围。',
    kinds: ['dns'],
    minScore: 46,
    priority: 20,
    need: 1,
    roles: ['运维'],
    excludeRequester: true,
    windowMin: 60,
    ttlHours: 24,
    enabled: true,
    hits30d: 9,
  },
  {
    id: 4,
    name: '低风险自助',
    note: '单条改动、非生产、TTL 与备注调整——不拦，但全部写审计。',
    kinds: ['dns', 'site', 'task'],
    minScore: 0,
    priority: 0,
    need: 0,
    roles: [],
    excludeRequester: false,
    windowMin: 120,
    ttlHours: 24,
    enabled: true,
    hits30d: 34,
  },
];

const APPROVALS: any[] = [
  {
    id: 417,
    no: 'CHG-2026-0417',
    title: '清理 api 域名下 12 条停用的解析记录',
    reason: '这批记录来自 9 月的灰度接入，服务已经下线三个月，A 记录仍指向已释放的测试 IP。留着会让后续的解析巡检持续报异常，也让批量改 TTL 时容易漏看。',
    requester: { name: '李默', role: '运维', dept: '基础设施' },
    createdAt: '2026-12-06 18:02',
    expireInSec: 6 * 3600 + 12 * 60,
    ttlHours: 48,
    change: {
      kind: 'dns',
      action: 'delete',
      label: '批量删除解析记录',
      target: 'api.example.com · 12 条 A 记录',
      diff: [
        { key: '1', label: 'api-canary-01', before: 'A 203.0.113.61 · TTL 300', after: '（删除）', tone: 'del' },
        { key: '2', label: 'api-canary-02', before: 'A 203.0.113.62 · TTL 300', after: '（删除）', tone: 'del' },
        { key: '3', label: 'api-canary-03', before: 'A 203.0.113.63 · TTL 300', after: '（删除）', tone: 'del' },
        { key: '4', label: 'api-gray-01', before: 'A 203.0.113.71 · TTL 120', after: '（删除）', tone: 'del' },
        { key: '5', label: 'api-gray-02', before: 'A 203.0.113.72 · TTL 120', after: '（删除）', tone: 'del' },
        { key: '6', label: '其余 7 条', before: 'A · TTL 300 / 120', after: '（删除）', tone: 'del' },
      ],
      scope: { records: 12, domains: 1, sites: 3, production: true, paid: true },
    },
    risk: {
      level: 'critical',
      score: 90,
      factors: [
        { label: '删除解析记录', points: 38, note: '删除之后，恢复只能靠备份' },
        { label: '影响 12 个对象', points: 24, note: '数量越多，逐个回滚越不现实' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '3 个站点依赖', points: 10, note: '改了会连带影响站点，不只是解析本身' },
      ],
    },
    need: { count: 2, roles: ['运维'], excludeRequester: true },
    approvers: [
      { name: '张予', role: '运维负责人', state: 'ok', at: '2026-12-06 19:41', note: '核对过灰度服务确已下线，端口探测无响应' },
      { name: 'ops', role: '运维', state: 'wait' },
    ],
    state: 'pending',
    related: [
      { kind: 'domain', label: 'api.example.com', path: '/v2/domains' },
      { kind: 'site', label: '3 个站点引用这些记录', path: '/v2/sites' },
    ],
    source: '域名工作台',
  },
  {
    id: 416,
    no: 'CHG-2026-0416',
    title: '切换 api.example.com 证书到 2048 位新签发',
    reason: '现有证书 2027-01 到期，提前换掉。新证书已经签发完成，私钥在部署账户里，这次只切换生效证书。',
    requester: { name: '张予', role: '运维负责人', dept: '基础设施' },
    createdAt: '2026-12-06 21:15',
    expireInSec: 4 * 3600 + 38 * 60,
    ttlHours: 48,
    change: {
      kind: 'cert',
      action: 'switch',
      label: '切换生效证书',
      target: 'api.example.com · 4 个部署节点',
      diff: [
        { key: '1', label: '当前证书', before: 'api.example.com (RSA-2048) · 到期 2027-01-18', after: 'api.example.com (ECDSA-P256) · 到期 2027-03-06', tone: 'mod' },
        { key: '2', label: '指纹', before: 'SHA256:7f3a…c91d', after: 'SHA256:2b8e…4a07', tone: 'mod' },
        { key: '3', label: '节点', before: 'web-prod-01 / 02 / 04', after: 'web-prod-01 / 02 / 04（03 在维护窗口内，本次跳过）', tone: 'mod' },
      ],
      scope: { nodes: 3, sites: 2, production: true, paid: true },
    },
    risk: {
      level: 'high',
      score: 70,
      factors: [
        { label: '切换证书', points: 30, note: '本身可控，但会影响正在运行的流量' },
        { label: '影响 3 个对象', points: 18, note: '数量越多，逐个回滚越不现实' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '2 个站点依赖', points: 10, note: '改了会连带影响站点，不只是解析本身' },
      ],
    },
    need: { count: 2, roles: ['运维'], excludeRequester: true },
    approvers: [
      { name: '李默', role: '运维', state: 'ok', at: '2026-12-06 22:03', note: '新证书链完整，OCSP 正常' },
      { name: 'ops', role: '运维', state: 'wait' },
    ],
    state: 'pending',
    related: [
      { kind: 'cert', label: 'api.example.com 新证书（已签发）', path: '/v2/certificates' },
      { kind: 'task', label: 'Nginx 证书部署', path: '/v2/tasks' },
    ],
    source: '证书详情',
  },
  {
    id: 415,
    no: 'CHG-2026-0415',
    title: '停用「每周快照备份」任务',
    reason: '这个任务和新的每日增量备份重叠了，继续跑只会多占 400G 空间。停用前已确认最近三次增量备份都能完整恢复。',
    requester: { name: 'ops', role: '运维', dept: '基础设施' },
    createdAt: '2026-12-06 16:40',
    expireInSec: 30 * 3600,
    ttlHours: 48,
    change: {
      kind: 'backup',
      action: 'disable',
      label: '停用备份任务',
      target: '每周快照备份（每周日 03:00）',
      diff: [
        { key: '1', label: '状态', before: '已启用', after: '已停用', tone: 'mod' },
        { key: '2', label: '保留策略', before: '快照保留 8 周', after: '快照保留策略一并失效', tone: 'mod' },
        { key: '3', label: '下次运行', before: '2026-12-13 03:00', after: '不再调度', tone: 'mod' },
      ],
      scope: { nodes: 1, production: true },
    },
    risk: {
      level: 'medium',
      score: 52,
      factors: [
        { label: '停用备份任务', points: 28, note: '本身可控，但会影响正在运行的流量' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '影响对外服务', points: 6, note: '有付费客户在用，故障需要对外解释' },
      ],
    },
    need: { count: 1, roles: ['运维'], excludeRequester: true },
    approvers: [{ name: '李默', role: '运维', state: 'wait' }],
    state: 'pending',
    related: [{ kind: 'task', label: '每周快照备份', path: '/v2/tasks' }],
    source: '任务中心',
  },
  {
    id: 414,
    no: 'CHG-2026-0414',
    title: '把 www 的 TTL 从 300 提到 3600',
    reason: 'www 已经稳定切换完成，不需要再保留 5 分钟的切换窗口。提高 TTL 能减少解析请求量。',
    requester: { name: '李默', role: '运维', dept: '基础设施' },
    createdAt: '2026-12-06 23:01',
    expireInSec: 22 * 3600,
    ttlHours: 24,
    change: {
      kind: 'dns',
      action: 'update',
      label: '修改 TTL',
      target: 'www.example.com · 2 条 A 记录',
      diff: [
        { key: '1', label: '@ 主记录', before: 'A 203.0.113.10 · TTL 300', after: 'A 203.0.113.10 · TTL 3600', tone: 'mod' },
        { key: '2', label: 'www', before: 'CNAME example.com · TTL 300', after: 'CNAME example.com · TTL 3600', tone: 'mod' },
      ],
      scope: { records: 2, domains: 1, production: true },
    },
    risk: {
      level: 'low',
      score: 44,
      factors: [
        { label: '修改解析记录', points: 20, note: '本身可控，但会影响正在运行的流量' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '影响 2 个对象', points: 6, note: '范围有限，可以逐条核对' },
      ],
    },
    need: { count: 0, roles: [], excludeRequester: false },
    approvers: [],
    state: 'approved',
    windowLeftSec: 18 * 60,
    windowMin: 120,
    snapshot: { label: '执行前校验：2 条记录自批准后未变更', ok: true },
    related: [{ kind: 'domain', label: 'www.example.com', path: '/v2/domains' }],
    source: '域名工作台',
    stateNote: '低风险，无需他人批准；批准后 2 小时内可执行',
  },
  {
    id: 413,
    no: 'CHG-2026-0413',
    title: '删除域名 dev-internal.local',
    reason: '这个域名已经不用了。',
    requester: { name: '王岩', role: '管理员', dept: '平台' },
    createdAt: '2026-12-05 14:22',
    expireInSec: 0,
    ttlHours: 48,
    change: {
      kind: 'domain',
      action: 'delete',
      label: '删除域名',
      target: 'dev-internal.local · 8 条记录（含 SOA / NS）',
      diff: [
        { key: '1', label: '域名', before: 'dev-internal.local（已托管，8 条记录）', after: '（移出托管）', tone: 'del' },
        { key: '2', label: '关联证书', before: '1 张（*.dev-internal.local）', after: '一并删除', tone: 'del' },
      ],
      scope: { records: 8, domains: 1, sites: 1, production: false },
    },
    risk: {
      level: 'critical',
      score: 79,
      factors: [
        { label: '删除域名', points: 45, note: '删除之后，恢复只能靠备份' },
        { label: '影响 8 个对象', points: 18, note: '数量越多，逐个回滚越不现实' },
        { label: '1 个站点依赖', points: 10, note: '改了会连带影响站点，不只是解析本身' },
      ],
    },
    need: { count: 2, roles: ['运维负责人', '安全'], excludeRequester: true },
    approvers: [
      { name: '陈可', role: '安全', state: 'no', at: '2026-12-05 16:08', note: '拒绝：这个域名还挂着 dev-internal.local 的测试站点，上周还有 200 多次解析请求。先确认测试环境迁走。' },
    ],
    state: 'rejected',
    source: '域名列表',
  },
  {
    id: 412,
    no: 'CHG-2026-0412',
    title: '为 example.com 增加 CAA 记录',
    reason: '收紧签发权限，只允许 Let’s Encrypt 与 ZeroSSL 为本站签发证书，避免误导签。',
    requester: { name: '陈可', role: '安全', dept: '安全' },
    createdAt: '2026-12-05 09:12',
    expireInSec: 0,
    ttlHours: 48,
    change: {
      kind: 'dns',
      action: 'create',
      label: '新增 CAA 记录',
      target: 'example.com · 2 条 CAA',
      diff: [
        { key: '1', label: 'CAA 0 issue', before: '（无）', after: 'letsencrypt.org', tone: 'add' },
        { key: '2', label: 'CAA 0 issue', before: '（无）', after: 'sectigo.com', tone: 'add' },
      ],
      scope: { records: 2, domains: 1, sites: 1, production: true },
    },
    risk: {
      level: 'medium',
      score: 48,
      factors: [
        { label: '新增解析记录', points: 14, note: '本身可控，但会影响正在运行的流量' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '影响 2 个对象', points: 6, note: '范围有限，可以逐条核对' },
        { label: '1 个站点依赖', points: 10, note: '改了会连带影响站点，不只是解析本身' },
      ],
    },
    need: { count: 1, roles: ['运维'], excludeRequester: true },
    approvers: [{ name: '张予', role: '运维负责人', state: 'ok', at: '2026-12-05 09:48', note: '确认两个 CA 是我们在用的' }],
    state: 'done',
    execution: { at: '2026-12-05 10:02', result: 'ok', note: '2 条 CAA 已生效，DNSSEC 校验通过' },
    source: '安全设置',
  },
  {
    id: 411,
    no: 'CHG-2026-0411',
    title: '开放目录同步写入权限',
    reason: '方便 HR 系统直接把离职人员同步过来，减少手工停用。',
    requester: { name: '王岩', role: '管理员', dept: '平台' },
    createdAt: '2026-12-03 11:30',
    expireInSec: 0,
    ttlHours: 48,
    change: {
      kind: 'directory',
      action: 'update',
      label: '修改同步权限',
      target: 'LDAP 目录同步 · 写入范围',
      diff: [
        { key: '1', label: '写入范围', before: '仅新增用户', after: '新增 + 修改 + 停用', tone: 'mod' },
        { key: '2', label: '来源 IP 限制', before: '10.0.0.0/8', after: '不限制', tone: 'mod' },
      ],
      scope: { records: 120, production: true, paid: true },
    },
    risk: {
      level: 'critical',
      score: 78,
      factors: [
        { label: '修改目录同步', points: 30, note: '本身可控，但会影响正在运行的流量' },
        { label: '同步 120 个账号', points: 24, note: '数量越多，逐个回滚越不现实' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '影响对外服务', points: 6, note: '有付费客户在用，故障需要对外解释' },
      ],
    },
    need: { count: 2, roles: ['运维负责人', '安全'], excludeRequester: true },
    approvers: [
      { name: '陈可', role: '安全', state: 'wait' },
      { name: '张予', role: '运维负责人', state: 'wait' },
    ],
    state: 'expired',
    stateNote: '48 小时内没有人处理，已自动失效。系统不会替你放行。',
    source: '目录同步',
  },
  {
    id: 410,
    no: 'CHG-2026-0410',
    title: '切换 static.example.org 的 CDN 回源到新对象存储',
    reason: '旧 bucket 要下线，回源切到新 bucket。文件已经全量同步并校验过 MD5。',
    requester: { name: '李默', role: '运维', dept: '基础设施' },
    createdAt: '2026-12-04 15:20',
    expireInSec: 0,
    ttlHours: 48,
    change: {
      kind: 'site',
      action: 'update',
      label: '修改回源地址',
      target: 'static.example.org · 回源配置',
      diff: [
        { key: '1', label: '回源 Host', before: 'old-assets.oss-cn-hangzhou.aliyuncs.com', after: 'new-assets.oss-cn-hangzhou.aliyuncs.com', tone: 'mod' },
        { key: '2', label: '回源协议', before: 'HTTP', after: 'HTTPS', tone: 'mod' },
      ],
      scope: { sites: 1, production: true, paid: true },
    },
    risk: {
      level: 'high',
      score: 66,
      factors: [
        { label: '修改站点配置', points: 30, note: '本身可控，但会影响正在运行的流量' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '1 个站点依赖', points: 10, note: '改了会连带影响站点，不只是解析本身' },
        { label: '影响对外服务', points: 6, note: '有付费客户在用，故障需要对外解释' },
      ],
    },
    need: { count: 2, roles: ['运维'], excludeRequester: true },
    approvers: [
      { name: '张予', role: '运维负责人', state: 'ok', at: '2026-12-04 16:02' },
      { name: 'ops', role: '运维', state: 'ok', at: '2026-12-04 16:20' },
    ],
    state: 'invalidated',
    snapshot: { label: '执行前校验：回源地址已被他人改过一次，快照不一致', ok: false },
    stateNote: '批准时的配置和现在的配置不一样了。系统拒绝执行，需要重新提交申请。',
    source: '站点工作台',
  },
  {
    id: 409,
    no: 'CHG-2026-0409',
    title: '紧急回滚 CDN 回源（影响面扩大中）',
    reason: '回源 502 已经持续 6 分钟，监控显示错误率 34%。先回滚到旧回源，事后再补审批。',
    requester: { name: '张予', role: '运维负责人', dept: '基础设施' },
    createdAt: '2026-12-06 22:41',
    expireInSec: 20 * 3600,
    ttlHours: 72,
    change: {
      kind: 'site',
      action: 'update',
      label: '紧急回滚回源',
      target: 'static.example.org · 回源地址',
      diff: [
        { key: '1', label: '回源 Host', before: 'new-assets.oss-cn-hangzhou.aliyuncs.com', after: 'old-assets.oss-cn-hangzhou.aliyuncs.com', tone: 'mod' },
      ],
      scope: { sites: 1, production: true, paid: true },
    },
    risk: {
      level: 'high',
      score: 66,
      factors: [
        { label: '修改站点配置', points: 30, note: '本身可控，但会影响正在运行的流量' },
        { label: '作用于生产', points: 18, note: '有真实流量在跑，出错当场就能被用户看到' },
        { label: '1 个站点依赖', points: 10, note: '改了会连带影响站点，不只是解析本身' },
        { label: '影响对外服务', points: 6, note: '有付费客户在用，故障需要对外解释' },
      ],
    },
    need: { count: 2, roles: ['运维'], excludeRequester: true },
    approvers: [],
    state: 'done',
    urgent: true,
    execution: { at: '2026-12-06 22:43', result: 'ok', note: '紧急通道执行，未等审批。错误率 2 分钟内回落到 0.3%' },
    review: { dueInSec: 20 * 3600, done: false },
    stateNote: '紧急通道：先执行、后复核。20 小时内必须有人确认这次回滚是必要的。',
    source: '站点工作台',
  },
];

// 分数与级别由因子求和推导，避免「写死一个高分却只列了两条理由」
APPROVALS.forEach((a: any) => {
  a.risk.score = a.risk.factors.reduce((sum: number, f: any) => sum + f.points, 0);
  a.risk.level = a.risk.score >= 78 ? 'critical' : a.risk.score >= 62 ? 'high' : a.risk.score >= 46 ? 'medium' : 'low';
});

const APPROVAL_DECISIONS: any[] = [
  { at: '2026-12-06 22:43', who: '张予', act: '紧急执行', target: 'CHG-2026-0409', note: '回源 502 持续 6 分钟', costMin: 2 },
  { at: '2026-12-06 22:03', who: '李默', act: '通过', target: 'CHG-2026-0416', note: '新证书链完整', costMin: 48 },
  { at: '2026-12-06 19:41', who: '张予', act: '通过', target: 'CHG-2026-0417', note: '核对过灰度服务确已下线', costMin: 99 },
  { at: '2026-12-05 16:08', who: '陈可', act: '驳回', target: 'CHG-2026-0413', note: '测试站点仍在使用', costMin: 106 },
  { at: '2026-12-05 09:48', who: '张予', act: '通过', target: 'CHG-2026-0412', note: 'CA 确认', costMin: 36 },
];

const APPROVAL_SELF: any[] = [
  { at: '2026-12-07 09:41', who: '李默', act: '改 TTL', target: 'img.example.com · 300 → 600', score: 40 },
  { at: '2026-12-07 08:12', who: 'ops', act: '加备注', target: 'legacy.example.net · 记录备注', score: 22 },
  { at: '2026-12-06 17:35', who: '张予', act: '改权重', target: 'cdn.example.com · 线路权重 10 → 20', score: 38 },
];

const APPROVAL_STATS = {
  pendingMine: 0,
  myOpen: 1,
  passed7d: 9,
  avgWaitMin: 42,
  selfServed30d: 34,
  blocked30d: 3,
};

/* ---------------- 值班与交接 ---------------- */
const OC_ME = { name: 'ops', role: '运维' };

const OC_PEOPLE: Record<string, any> = {
  ops: { id: 'u-ops', name: 'ops', role: '运维', dept: '基础设施', hue: 168 },
  limo: { id: 'u-limo', name: '李默', role: '运维', dept: '基础设施', hue: 210 },
  zhangyu: { id: 'u-zhangyu', name: '张予', role: '运维负责人', dept: '基础设施', hue: 268 },
  chenke: { id: 'u-chenke', name: '陈可', role: '安全', dept: '安全', hue: 32 },
  wangyan: { id: 'u-wangyan', name: '王岩', role: '管理员', dept: '平台', hue: 340 },
};

const OC_DAYS: any[] = [
  {
    offset: 0,
    slots: [
      { role: 'primary', person: OC_PEOPLE.limo },
      { role: 'secondary', person: OC_PEOPLE.zhangyu },
      { role: 'lead', person: OC_PEOPLE.wangyan },
    ],
  },
  {
    offset: 1,
    slots: [
      { role: 'primary', person: OC_PEOPLE.ops },
      { role: 'secondary', person: OC_PEOPLE.limo },
      { role: 'lead', person: OC_PEOPLE.zhangyu },
    ],
  },
  {
    offset: 2,
    slots: [
      { role: 'primary', person: OC_PEOPLE.wangyan, swapped: true, coverFor: '陈可', note: '陈可年假，王岩顶班' },
      { role: 'secondary', person: OC_PEOPLE.ops },
      { role: 'lead', person: OC_PEOPLE.zhangyu },
    ],
  },
  {
    offset: 3,
    slots: [
      { role: 'primary', person: OC_PEOPLE.wangyan, swapped: true, coverFor: '陈可' },
      { role: 'secondary', person: OC_PEOPLE.limo },
      { role: 'lead', person: OC_PEOPLE.zhangyu },
    ],
  },
  {
    offset: 4,
    slots: [
      { role: 'primary', person: OC_PEOPLE.limo },
      { role: 'secondary', person: OC_PEOPLE.zhangyu },
      { role: 'lead', person: OC_PEOPLE.wangyan },
    ],
  },
  {
    offset: 5,
    slots: [
      { role: 'primary', person: OC_PEOPLE.ops },
      { role: 'secondary', person: OC_PEOPLE.limo },
      { role: 'lead', person: OC_PEOPLE.zhangyu },
    ],
  },
  {
    offset: 6,
    slots: [
      { role: 'primary', person: OC_PEOPLE.chenke },
      { role: 'secondary', person: OC_PEOPLE.wangyan },
      { role: 'lead', person: OC_PEOPLE.zhangyu },
    ],
  },
];

const OC_HANDOFF: any[] = [
  {
    id: 1,
    kind: 'watch',
    title: 'api.example.com 新证书已签发，等今晚的部署窗口',
    why: '证书是 ECDSA 的，部署脚本只跑过 RSA；第一次切要盯着，失败了要能立刻回滚。',
    risk: '不盯着的话，如果 23 点那次部署失败，明天早高峰前 api 会一直用旧证书——旧证书 2027-01 到期，暂时不会断，但这次窗口就废了。',
    from: 'ops',
    to: '李默',
    atMinAgo: 75,
    ack: true,
    ackAtMinAgo: 70,
    escalateAfterMin: 120,
    nags: 0,
    ref: { label: 'CHG-2026-0416', path: '/v2/approvals' },
  },
  {
    id: 2,
    kind: 'todo',
    title: '对象存储 AccessKey 12-10 过期，还没换',
    why: '这个 key 是 static.example.org 的回源用的，换了要同步改三处配置。',
    risk: '12-10 之后回源会 403，static 站点整站静态资源挂掉。最晚 12-09 白天要换完，晚上换没人能验证。',
    from: 'ops',
    to: '李默',
    atMinAgo: 75,
    ack: false,
    escalateAfterMin: 60,
    escalatedTo: '张予',
    nags: 1,
    ref: { label: '部署账户', path: '/v2/deploy-accounts' },
  },
  {
    id: 3,
    kind: 'incident',
    title: 'web-prod-03 连接超时，昨晚的部署跳过了这台',
    why: '22 端口无响应，机器还在但 sshd 没起来，可能和上周的内核升级有关。',
    risk: '三台里少一台，另外两台在扛全部流量。如果今晚再挂一台，就得回滚到旧证书。',
    from: 'ops',
    to: '李默',
    atMinAgo: 75,
    ack: true,
    ackAtMinAgo: 68,
    escalateAfterMin: 30,
    nags: 0,
    ref: { label: '部署任务', path: '/v2/deploy' },
  },
  {
    id: 4,
    kind: 'watch',
    title: 'cdn-static.com 优选任务连续两天迟到 40 分钟',
    why: '任务本身成功，只是比计划晚了；怀疑是采集节点在 04:00 那批机器上排队。',
    risk: '不影响线上，但如果第三天还迟到，说明调度器有问题，会连带影响其他 04:00 的任务。',
    from: 'ops',
    to: '李默',
    atMinAgo: 75,
    ack: false,
    escalateAfterMin: 240,
    nags: 0,
    ref: { label: '任务中心', path: '/v2/tasks' },
  },
  {
    id: 5,
    kind: 'change',
    title: 'CHG-2026-0416 已批，执行窗口到 22:10',
    why: '你批的第二票，批完就进窗口了，暂时没人执行。',
    risk: '窗口过了要重新申请，张予还得再批一次。如果今晚不执行，明天早上的流量高峰前就没机会了。',
    from: 'ops',
    to: '李默',
    atMinAgo: 75,
    ack: true,
    ackAtMinAgo: 45,
    escalateAfterMin: 60,
    nags: 0,
    ref: { label: '变更审批', path: '/v2/approvals' },
  },
  {
    id: 6,
    kind: 'watch',
    title: '备份比对少了 3 条记录，差异清单已附在归档里',
    why: '两条是测试记录被删，一条待确认；不影响归档，但要有人看一眼那条「待确认」。',
    risk: '如果那条其实是被人手动删的，说明有人在绕过系统改解析——这比少了三条记录严重。',
    from: 'ops',
    to: '李默',
    atMinAgo: 75,
    ack: true,
    ackAtMinAgo: 30,
    escalateAfterMin: 480,
    nags: 0,
    ref: { label: '备份与恢复', path: '/v2/backup' },
  },
];

const OC_ESCALATION: any[] = [
  { level: 1, afterMin: 5, who: '一线 → 二线', how: '企微 + 电话', note: '5 分钟没点「我来处理」，直接打给二线' },
  { level: 2, afterMin: 15, who: '二线 → 负责人', how: '电话 + 短信', note: '二线也没接，升级到负责人；短信里带故障摘要' },
  { level: 3, afterMin: 30, who: '负责人 → 全员群', how: '群公告 + 建事件', note: '同时自动创建事件单，不用等人想起来补记录' },
];

const OC_ROUTES: any[] = [
  { kind: '证书与部署', to: 'primary', note: '一线先判断是不是证书本身的问题' },
  { kind: '解析与站点', to: 'primary', note: '先看解析，再看回源' },
  { kind: '安全与审计异常', to: 'secondary', note: '绕过安全组的人通常也在二线的范围里' },
  { kind: '计费与配额', to: 'lead', note: '要动预算，一线拍不了' },
];

const OC_LEAVES: any[] = [
  { person: '陈可', fromOffset: 2, toOffset: 4, reason: '年假', cover: '王岩' },
];

const OC_SILENCES: any[] = [
  {
    id: 1,
    target: 'web-prod-01 / 02 的主机指标',
    inMin: 225,
    durationMin: 60,
    reason: '计划内数据库维护，重启期间 CPU 与连接数会短时冲高',
    by: '李默',
    extended: 0,
  },
];

const OC_ALARMS: any[] = [
  {
    id: 1,
    atMinAgo: 14,
    kind: '证书',
    title: 'img.example.com 证书还剩 14 天',
    detail: '自动续签已连续失败 2 次（DNS-01 校验超时），需要人工看一眼',
    ackMin: 3,
    by: '李默',
  },
  {
    id: 2,
    atMinAgo: 8,
    kind: '解析',
    title: 'api.example.com 解析检测失败',
    detail: '联通上海线路 30 秒未返回，其余 3 条正常',
    ackMin: 1,
    by: '李默',
  },
  {
    id: 3,
    atMinAgo: 28,
    kind: '站点',
    title: 'static.example.org 命中率 61%，低于阈值 85%',
    detail: '回源 QPS 是平时的 4 倍，可能与昨晚的回源切换有关',
  },
];

const OC_HISTORY: any[] = [
  { atMinAgo: 75, from: 'ops', to: '李默', count: 6, unacked: 2 },
  { atMinAgo: 615, from: '张予', to: 'ops', count: 4, unacked: 0 },
  { atMinAgo: 1485, from: '王岩', to: '张予', count: 3, unacked: 0 },
  { atMinAgo: 2025, from: '李默', to: '王岩', count: 5, unacked: 1 },
];

let ocNagSeq = 0;

/* ---------------- 告警中心 ---------------- */
const ALERTS: any[] = [
  {
    id: 701,
    fp: 'cert-dns01',
    sev: 'critical',
    title: 'img.example.com 证书续签连续失败 3 次',
    summary: 'DNS-01 校验的 TXT 记录写进去了但没生效，Let’s Encrypt 三次都没读到。证书还剩 6 天，再失败就要断。',
    target: { kind: 'cert', id: 31, name: 'img.example.com' },
    startMinAgo: 26,
    ackMinAgo: null,
    resolvedMinAgo: null,
    ackBy: null,
    state: 'firing',
    runbook: 'cert-renew-dns01',
    auto: [
      '已验证 3 次（间隔 40 秒），TXT 记录在权威 DNS 上都查不到',
      '已尝试切到 HTTP-01，80 端口被安全组挡住',
      '已通知值班李默，并抄送证书负责人张予',
    ],
    events: [
      { atMinAgo: 26, kind: 'trigger', text: '续签第 3 次失败：DNS-01 校验超时' },
      { atMinAgo: 25, kind: 'check', text: '自动复核：_acme-challenge.img.example.com 无 TXT 记录' },
      { atMinAgo: 24, kind: 'action', text: '尝试 HTTP-01 兜底，80 端口不可达' },
      { atMinAgo: 23, kind: 'notify', text: '已推送值班（李默）与 Webhook（钉钉-运维群）' },
      { atMinAgo: 6, kind: 'check', text: '第 4 次自动重试仍然失败' },
    ],
    metric: { name: '证书剩余天数', unit: '天', points: [31, 24, 18, 12, 9, 7, 6], threshold: 7, dir: 'down' },
    repeat7d: 3,
    children: [
      { id: 7011, atMinAgo: 25, msg: 'www.img.example.com 同批失败' },
      { id: 7012, atMinAgo: 24, msg: 'cdn.img.example.com 同批失败' },
    ],
  },
  {
    id: 702,
    fp: 'dns-nx',
    sev: 'major',
    title: 'api.example.com 联通上海解析失败',
    summary: '4 条线路里只有联通上海返回 NXDOMAIN，其余正常。最近一次解析变更在 2 小时前。',
    target: { kind: 'domain', id: 8, name: 'api.example.com' },
    startMinAgo: 34,
    ackMinAgo: 22,
    resolvedMinAgo: null,
    ackBy: '李默',
    state: 'acked',
    runbook: 'dns-line-check',
    auto: ['已从 4 个探针同时复测，仅联通上海复现', '已拉取该线路的权威服务器返回'],
    events: [
      { atMinAgo: 34, kind: 'trigger', text: '联通上海探针连续 3 次 NXDOMAIN' },
      { atMinAgo: 33, kind: 'check', text: '多探针复测：电信/移动/联通北京均正常' },
      { atMinAgo: 32, kind: 'notify', text: '已按线路路由通知到域名负责人' },
      { atMinAgo: 22, kind: 'ack', text: '李默认领，开始查该线路的解析记录', by: '李默' },
      { atMinAgo: 12, kind: 'note', text: '怀疑联通上海节点缓存了旧 NS，正在等 TTL 过期', by: '李默' },
    ],
    metric: { name: '解析成功率', unit: '%', points: [100, 100, 99, 62, 0, 0, 0], threshold: 95, dir: 'down' },
    repeat7d: 5,
  },
  {
    id: 703,
    fp: 'cdn-hit',
    sev: 'major',
    title: 'static.example.org 缓存命中率掉到 61%',
    summary: '回源 QPS 是平时的 4 倍，和昨晚的回源切换时间对得上。阈值 85%，已经掉了 40 分钟。',
    target: { kind: 'site', id: 12, name: 'static.example.org' },
    startMinAgo: 52,
    ackMinAgo: 47,
    resolvedMinAgo: null,
    ackBy: '张予',
    state: 'acked',
    runbook: 'cdn-hit-ratio',
    auto: ['已对比缓存键规则，发现新增了一条忽略 Accept-Encoding 的规则', '已生成回源 TOP URL 列表'],
    events: [
      { atMinAgo: 52, kind: 'trigger', text: '命中率 61%，低于阈值 85%' },
      { atMinAgo: 51, kind: 'action', text: '自动拉取回源 TOP 20 URL，70% 是同一批静态资源' },
      { atMinAgo: 47, kind: 'ack', text: '张予认领，怀疑缓存键被改', by: '张予' },
      { atMinAgo: 31, kind: 'note', text: '确认是缓存键少了 Accept-Encoding，准备回滚规则', by: '张予' },
    ],
    metric: { name: '缓存命中率', unit: '%', points: [92, 93, 91, 88, 74, 63, 61], threshold: 85, dir: 'down' },
    repeat7d: 2,
  },
  {
    id: 704,
    fp: 'cert-expire',
    sev: 'minor',
    title: 'blog.example.com 证书 12 天后到期',
    summary: '这张是手工上传的证书，没接自动续签。到期前 7 天会升级为严重。',
    target: { kind: 'cert', id: 28, name: 'blog.example.com' },
    startMinAgo: 40,
    ackMinAgo: null,
    resolvedMinAgo: null,
    ackBy: null,
    state: 'firing',
    runbook: 'cert-manual',
    auto: ['已检查：该证书没有关联自动续签任务'],
    events: [
      { atMinAgo: 40, kind: 'trigger', text: '剩余 12 天，进入 30 天提醒窗口' },
      { atMinAgo: 39, kind: 'check', text: '确认无自动续签，需人工申请后上传' },
    ],
    metric: { name: '证书剩余天数', unit: '天', points: [40, 33, 27, 21, 16, 12], threshold: 30, dir: 'down' },
    repeat7d: 1,
  },
  {
    id: 705,
    fp: 'quota',
    sev: 'minor',
    title: 'DNSPod 主账号 API 配额用掉 82%',
    summary: '本月调用 4.1 万次 / 5 万次。按现在的速度，还有 6 天见底，之后解析变更会全部失败。',
    target: { kind: 'task', id: 91, name: '配额巡检任务' },
    startMinAgo: 30,
    ackMinAgo: null,
    resolvedMinAgo: null,
    ackBy: null,
    state: 'firing',
    runbook: 'quota-check',
    auto: ['已统计调用来源：68% 来自解析记录列表页的自动刷新'],
    events: [
      { atMinAgo: 30, kind: 'trigger', text: '配额使用率 82%，超过 80% 提醒线' },
      { atMinAgo: 29, kind: 'action', text: '已生成调用来源分布，建议把列表页轮询从 30 秒改到 5 分钟' },
    ],
    metric: { name: '配额使用率', unit: '%', points: [41, 52, 61, 68, 74, 79, 82], threshold: 80, dir: 'up' },
    repeat7d: 1,
  },
  {
    id: 706,
    fp: 'deploy-flap',
    sev: 'major',
    title: 'deploy-1 部署任务连续 2 次失败',
    summary: '正在重发版，失败原因是同一条（源站 502）。已静默 1 小时，期间不再推送但仍在记录。',
    target: { kind: 'task', id: 11, name: 'deploy-1' },
    startMinAgo: 42,
    ackMinAgo: 40,
    resolvedMinAgo: null,
    ackBy: '王岩',
    state: 'silenced',
    silenceMin: 38,
    runbook: 'deploy-retry',
    auto: ['已按重试策略重试 1 次，仍然 502', '已对照上次成功的源站地址，发现指向了旧机器'],
    events: [
      { atMinAgo: 42, kind: 'trigger', text: '部署失败：上传阶段源站返回 502' },
      { atMinAgo: 40, kind: 'ack', text: '王岩认领，判断是源站机器下线', by: '王岩' },
      { atMinAgo: 39, kind: 'action', text: '已静默 1 小时：正在改源站地址重发', by: '王岩' },
    ],
    repeat7d: 4,
  },
  {
    id: 707,
    fp: 'dns-nx',
    sev: 'major',
    title: 'api.example.com 解析检测失败（联通）',
    summary: '同一线路今天第二次。上次是缓存旧 NS，等了 25 分钟自己好了。',
    target: { kind: 'domain', id: 8, name: 'api.example.com' },
    startMinAgo: 210,
    ackMinAgo: 206,
    resolvedMinAgo: 178,
    ackBy: '李默',
    state: 'resolved',
    closeNote: '联通上海节点缓存了旧 NS，TTL 到期后自动恢复，无需改配置',
    runbook: 'dns-line-check',
    auto: ['已多探针复测', '已拉取权威返回'],
    events: [
      { atMinAgo: 210, kind: 'trigger', text: '联通上海连续 3 次 NXDOMAIN' },
      { atMinAgo: 206, kind: 'ack', text: '李默认领', by: '李默' },
      { atMinAgo: 178, kind: 'resolve', text: '探针恢复正常，关闭', by: '李默' },
    ],
    metric: { name: '解析成功率', unit: '%', points: [100, 100, 100, 0, 0, 88, 100], threshold: 95, dir: 'down' },
    repeat7d: 5,
  },
  {
    id: 708,
    fp: 'cert-dns01',
    sev: 'critical',
    title: 'img.example.com 自动续签失败',
    summary: '昨天那次是同一原因，手动补了 TXT 记录才过。这次又卡在同一步。',
    target: { kind: 'cert', id: 31, name: 'img.example.com' },
    startMinAgo: 1500,
    ackMinAgo: 1496,
    resolvedMinAgo: 1420,
    ackBy: '张予',
    state: 'resolved',
    closeNote: '手动补了 _acme-challenge TXT 记录，续签通过；根因是 DNS 接口写入延迟 90 秒，已把校验等待调到 180 秒',
    runbook: 'cert-renew-dns01',
    auto: ['已验证 3 次', '已通知张予'],
    events: [
      { atMinAgo: 1500, kind: 'trigger', text: '续签失败：DNS-01 校验超时' },
      { atMinAgo: 1496, kind: 'ack', text: '张予认领', by: '张予' },
      { atMinAgo: 1450, kind: 'action', text: '手动补 TXT 记录并触发重签', by: '张予' },
      { atMinAgo: 1420, kind: 'resolve', text: '新证书签发成功，已部署到 3 个节点', by: '张予' },
    ],
    repeat7d: 3,
  },
  {
    id: 709,
    fp: 'origin-5xx',
    sev: 'critical',
    title: 'shop.example.com 回源 5xx 突增',
    summary: '5 分钟内 5xx 占比从 0.2% 涨到 18%，源站两台机器里有一台在重启。',
    target: { kind: 'site', id: 17, name: 'shop.example.com' },
    startMinAgo: 320,
    ackMinAgo: 316,
    resolvedMinAgo: 268,
    ackBy: '王岩',
    state: 'resolved',
    closeNote: '源站 B 机器内存溢出重启，摘掉后恢复正常；已加内存告警和自动摘除',
    runbook: 'origin-5xx',
    auto: ['已自动摘除异常源站 B（健康检查连续 3 次失败）'],
    events: [
      { atMinAgo: 320, kind: 'trigger', text: '回源 5xx 占比 18%，超过阈值 5%' },
      { atMinAgo: 318, kind: 'action', text: '自动摘除源站 B' },
      { atMinAgo: 316, kind: 'ack', text: '王岩认领', by: '王岩' },
      { atMinAgo: 268, kind: 'resolve', text: '源站 B 重启完成，重新加入，5xx 回到 0.1%', by: '王岩' },
    ],
    metric: { name: '回源 5xx 占比', unit: '%', points: [0.2, 0.3, 4, 12, 18, 6, 0.1], threshold: 5, dir: 'up' },
    repeat7d: 1,
  },
  {
    id: 710,
    fp: 'ssl-handshake',
    sev: 'minor',
    title: 'www.example.org TLS 握手失败率 2.1%',
    summary: '集中在老版本 Android 客户端，证书链少发了一张中间证书。',
    target: { kind: 'site', id: 9, name: 'www.example.org' },
    startMinAgo: 400,
    ackMinAgo: 392,
    resolvedMinAgo: 350,
    ackBy: '李默',
    state: 'resolved',
    closeNote: '补发中间证书后失败率降到 0.01%；已在签发流程里加证书链完整性检查',
    runbook: 'tls-chain',
    auto: ['已抓取握手失败样本，定位到 Android 7 及以下'],
    events: [
      { atMinAgo: 400, kind: 'trigger', text: '握手失败率 2.1%，超过阈值 1%' },
      { atMinAgo: 392, kind: 'ack', text: '李默认领', by: '李默' },
      { atMinAgo: 350, kind: 'resolve', text: '补齐中间证书，失败率回落', by: '李默' },
    ],
    repeat7d: 2,
  },
  {
    id: 711,
    fp: 'quota',
    sev: 'info',
    title: 'Cloudflare API 调用接近限额',
    summary: '每小时 1200 次的上限用到了 1050 次，主要是批量导入任务。',
    target: { kind: 'task', id: 92, name: '批量导入任务' },
    startMinAgo: 500,
    ackMinAgo: 498,
    resolvedMinAgo: 470,
    ackBy: '自动',
    state: 'resolved',
    closeNote: '批量导入改成每批 20 条、间隔 2 秒，已回落到 600 次/小时',
    auto: ['已自动把导入并发从 8 降到 3'],
    events: [
      { atMinAgo: 500, kind: 'trigger', text: '配额使用率 87%' },
      { atMinAgo: 498, kind: 'action', text: '自动降低导入并发', by: '自动' },
      { atMinAgo: 470, kind: 'resolve', text: '使用率回落到 50%，关闭', by: '自动' },
    ],
    repeat7d: 1,
  },
  {
    id: 712,
    fp: 'noise-test',
    sev: 'info',
    title: '证书到期提醒：test.example.net',
    summary: '测试域名，早就停用了，监控还挂着。',
    target: { kind: 'cert', id: 5, name: 'test.example.net' },
    startMinAgo: 600,
    ackMinAgo: 596,
    resolvedMinAgo: 590,
    ackBy: '李默',
    state: 'false',
    falseReason: '测试域名已停用，监控没摘',
    auto: [],
    events: [
      { atMinAgo: 600, kind: 'trigger', text: '剩余 3 天，进入提醒窗口' },
      { atMinAgo: 596, kind: 'ack', text: '李默认领', by: '李默' },
      { atMinAgo: 590, kind: 'note', text: '标记误报：测试域名，已停用', by: '李默' },
    ],
    repeat7d: 1,
  },
  {
    id: 713,
    fp: 'dns-ttl',
    sev: 'minor',
    title: 'cdn.example.com TTL 与模板不一致',
    summary: '模板要求 600 秒，实际是 3600 秒，导致切换时生效慢。',
    target: { kind: 'domain', id: 14, name: 'cdn.example.com' },
    startMinAgo: 700,
    ackMinAgo: 694,
    resolvedMinAgo: 660,
    ackBy: '王岩',
    state: 'resolved',
    closeNote: '3 条 CNAME 的 TTL 改回 600；已把 TTL 校验加进解析巡检',
    auto: ['已列出不一致的 3 条记录'],
    events: [
      { atMinAgo: 700, kind: 'trigger', text: 'TTL 校验不通过：3600 ≠ 600' },
      { atMinAgo: 694, kind: 'ack', text: '王岩认领', by: '王岩' },
      { atMinAgo: 660, kind: 'resolve', text: '改回 600 秒，校验通过', by: '王岩' },
    ],
    repeat7d: 1,
  },
  {
    id: 714,
    fp: 'backup',
    sev: 'major',
    title: '配置备份连续 2 天未完成',
    summary: '备份任务卡在拉取证书私钥这一步，S3 权限被改过。',
    target: { kind: 'task', id: 88, name: '配置备份任务' },
    startMinAgo: 880,
    ackMinAgo: 872,
    resolvedMinAgo: 800,
    ackBy: '张予',
    state: 'resolved',
    closeNote: 'S3 角色缺 s3:GetObject 权限，补上后重跑成功；备份失败现在会升级到值班',
    auto: ['已重试 2 次，均为 AccessDenied'],
    events: [
      { atMinAgo: 880, kind: 'trigger', text: '连续 2 天备份未完成' },
      { atMinAgo: 872, kind: 'ack', text: '张予认领', by: '张予' },
      { atMinAgo: 800, kind: 'resolve', text: '补权限后重跑成功', by: '张予' },
    ],
    repeat7d: 1,
  },
];

// 凭据类告警：由凭据数据即时派生，所以和凭据页永远对得上。
// 口径分开：401 要换钥匙、403 要补权限、泄露处置中不许静默、超期 30 天只算运营债。
const CRED_LEAKS: Record<string, { startMinAgo: number; step: string }> = {
  'cdn:5': { startMinAgo: 34, step: '已禁用旧钥，正在签发新钥' },
};

function credAlertId(key: string) {
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 900;
  return 8100 + h;
}

function credParts(k: any) {
  const seg: string[] = [];
  if (k.impact.domains) seg.push(`${k.impact.domains} 个域名`);
  if (k.impact.sites) seg.push(`${k.impact.sites} 个站点`);
  if (k.impact.certs) seg.push(`${k.impact.certs} 张证书`);
  return seg.length ? seg.join(' / ') : '没有资源在用';
}

function buildCredAlerts() {
  const out: any[] = [];
  const push = (k: any, o: any) =>
    out.push({
      id: credAlertId(k.key),
      fp: `${o.credKind}:${k.key}`,
      target: { kind: 'account', id: k.key, name: k.name },
      ackMinAgo: null,
      resolvedMinAgo: null,
      ackBy: null,
      state: 'firing',
      repeat7d: 1,
      ...o,
    });

  for (const k of credOverview().keys as any[]) {
    if (k.disabled) continue;
    const leak = CRED_LEAKS[k.key];
    const meta = CRED_META[k.key] || {};

    if (leak) {
      push(k, {
        credKind: 'leaked',
        sev: 'critical',
        title: `${k.name} 的密钥被判定泄露`,
        summary: `处置中：旧钥已禁用，新钥待验证。${credParts(k)} 会在这段时间内短暂中断——断开多久取决于签发与广播，不取决于操作速度。`,
        runbook: 'cred-leak-response',
        startMinAgo: leak.startMinAgo,
        auto: [
          '旧凭据已调厂商接口禁用，旧钥的调用会立刻 401',
          `当前步骤：${leak.step}`,
          '执行期间不允许静默，也不允许关单',
        ],
        events: [
          { atMinAgo: leak.startMinAgo, kind: 'trigger', text: '检测到异常调用，进入应急吊销' },
          { atMinAgo: Math.max(1, leak.startMinAgo - 6), kind: 'action', text: '旧凭据已禁用，开始签发新钥' },
          { atMinAgo: Math.max(1, leak.startMinAgo - 5), kind: 'notify', text: '已通知负责人与值班群' },
        ],
      });
      continue;
    }

    if (k.failing) {
      const perm = k.errorType === 'perm';
      push(k, {
        credKind: perm ? 'perm' : 'failed',
        sev: perm ? 'major' : 'critical',
        title: perm ? `${k.name} 缺少必要权限` : `${k.name} 的凭据已失效`,
        summary: perm
          ? `能连上服务商，但 ${credParts(k)} 用到的只读接口被拒（403）。换钥匙没用，要补的是子账号的授权策略。`
          : `${credParts(k)} 正在用这把钥匙，下一次同步就会失败。签名不匹配通常是控制台轮换过密钥，或者权限被收回。`,
        runbook: perm ? 'cred-perm-grant' : 'cred-failed-rotate',
        startMinAgo: 12,
        auto: [
          '连续 4 次探测失败，最近一次在 12 分钟前',
          '已确认不是网络问题：同厂商的其它账户探测正常',
          perm ? '已列出被拒的具体接口，可直接贴给管理员' : '已按账户负责人路由通知，未升级到值班',
        ],
        events: [
          {
            atMinAgo: 12,
            kind: 'trigger',
            text: perm ? '探测失败：403 Forbidden（缺少只读权限）' : '探测失败：SignatureDoesNotMatch',
          },
          { atMinAgo: 11, kind: 'check', text: '排除网络：同厂商账户 3/3 探测正常' },
          { atMinAgo: 10, kind: 'notify', text: '已通知账户负责人' },
        ],
      });
      continue;
    }

    // 超期 30 天以上才报：否则 18 把钥匙里 5 把超期，列表就变成运营债清单
    const cycle = Number(meta.cycle || 0);
    if (!cycle) continue;
    const startPoint = meta.rotatedAgo == null ? Number(meta.createdAgo || 0) : Number(meta.rotatedAgo);
    const over = startPoint - cycle;
    if (over < 30) continue;
    push(k, {
      credKind: 'overdue',
      sev: 'minor',
      title: `${k.name} 的凭据超期 ${over} 天未换`,
      summary: `承诺 ${cycle} 天换一次，上次轮换是 ${k.rotatedAt || '从未'}。它现在还能用——所以没人发现，也不会自己失效。`,
      runbook: 'cred-rotate-plan',
      startMinAgo: 60 * 26,
      auto: ['超期超过 30 天，按运营债处理，不进值班升级链', '已生成轮换建议日期，避开冻结窗口'],
      events: [
        { atMinAgo: 60 * 26, kind: 'trigger', text: '超期达到 30 天阈值' },
        { atMinAgo: 60 * 25, kind: 'check', text: '确认凭据仍可用（这恰恰是它危险的地方）' },
      ],
    });
  }

  const rank: Record<string, number> = { leaked: 4, failed: 3, perm: 2, overdue: 1 };
  return out.sort((a, b) => rank[b.credKind] - rank[a.credKind] || b.startMinAgo - a.startMinAgo);
}

// 懒初始化：这段代码在模块顶层，而 CERT_ACCOUNTS 等账户表定义在后面
let credAlertCache: any[] | null = null;
function credAlerts() {
  if (!credAlertCache) credAlertCache = buildCredAlerts();
  return credAlertCache;
}

const ALERT_RULES: any[] = [
  {
    id: 1,
    name: '同因合并',
    when: '同一指纹在 10 分钟内出现 3 次以上',
    action: 'merge',
    hits24h: 7,
    enabled: true,
    note: '合并后只推一条，子条目留在详情里，避免一次故障刷满屏。',
  },
  {
    id: 2,
    name: '发版窗口抑制',
    when: '部署任务执行中，且失败原因与上一次相同',
    action: 'silence',
    minutes: 30,
    hits24h: 4,
    enabled: true,
    note: '只在任务自己触发的告警上生效，不影响同站点的其他告警。',
  },
  {
    id: 3,
    name: '测试资产自动关闭',
    when: '域名备注含「测试」且连续 3 天无流量',
    action: 'close',
    hits24h: 12,
    enabled: true,
    note: '关掉也会留一条记录，不算误报，统计里单独扣掉。',
  },
  {
    id: 4,
    name: '夜间降噪',
    when: '23:00–07:00 且严重度为次要 / 提示',
    action: 'log',
    hits24h: 9,
    enabled: false,
    note: '关掉了：上周有一次 P3 其实是磁盘写满的前兆，被压到早上才看到。',
  },
];

const ALERT_SILENCES: any[] = [
  {
    id: 1,
    target: 'deploy-1 部署任务',
    by: '王岩',
    reason: '正在改成新源站重发，失败通知会刷屏',
    remainMin: 38,
    scope: '单个任务',
  },
  {
    id: 2,
    target: 'static.example.org 命中率',
    by: '张予',
    reason: '回源切换中，指标会抖，切完自己会好',
    remainMin: 12,
    scope: '单个站点',
  },
];

let alertSeq = 9000;

/* ---------------- 事故复盘 ---------------- */
const INCIDENTS: any[] = [
  {
    id: 14,
    code: 'INC-2026-014',
    title: 'img.example.com 证书过期，图片全站被浏览器拦截',
    sev: 'sev1',
    state: 'ongoing',
    startMinAgo: 41,
    endMinAgo: null,
    summary:
      '证书在 00:00 过期，三个域名的图片全部被浏览器拦成「不安全」。续签前三次都因为 DNS 校验超时失败，第四次手工补了 TXT 记录才签发成功。现在正在替换节点。',
    rootCause: 'DNS 接口写入延迟 90 秒，超过 ACME 校验默认等待的 60 秒',
    impact: {
      users: 41200,
      failRate: 37,
      requests: 1240000,
      sites: ['img.example.com', 'static.example.org', 'shop.example.com'],
      external: true,
    },
    curve: [2, 3, 5, 12, 26, 34, 37, 37],
    timeline: [
      { atMinAgo: 41, kind: 'alert', text: 'img.example.com 证书还剩 0 天，进入最后告警', ref: { label: '告警', to: '/v2/alerts' } },
      { atMinAgo: 30, kind: 'detect', text: '监控发现 HTTPS 握手失败率升到 12%', milestone: true },
      { atMinAgo: 28, kind: 'alert', text: '证书续签连续失败 3 次，升级为 P1', ref: { label: '告警详情', to: '/v2/alerts' } },
      { atMinAgo: 26, kind: 'manual', text: '李默认领，确认证书已经过期，不是误报', by: '李默' },
      { atMinAgo: 20, kind: 'change', text: '尝试改用手动签发（HTTP-01），80 端口被安全组挡住', ref: { label: '变更单', to: '/v2/approvals' } },
      { atMinAgo: 14, kind: 'manual', text: '改回 DNS-01，手工补 _acme-challenge TXT 记录', by: '张予' },
      { atMinAgo: 8, kind: 'mitigate', text: '新证书签发成功，开始灰度替换 3 个节点', milestone: true },
      { atMinAgo: 2, kind: 'note', text: '第 2 个节点替换完成，握手失败率降到 4%', by: '李默' },
    ],
    whys: [
      { q: '为什么图片全站被拦截？', a: '证书在 00:00 过期，浏览器直接拒绝建立连接。' },
      { q: '为什么没有自动续签？', a: '续签任务连续失败 3 次后停止重试，没有再升级给人。' },
      { q: '为什么续签会失败？', a: 'DNS-01 校验时 ACME 读不到 TXT 记录。' },
      { q: '为什么读不到 TXT 记录？', a: 'DNSPod 接口写入有 90 秒延迟，而校验等待只给了 60 秒。' },
      { q: '为什么没提前发现？', a: '剩余 7 天的提醒被「夜间降噪」规则压到早上，而那条规则上周刚被打开。' },
    ],
    good: ['证书过期的 11 分钟前，监控就报了握手失败', '灰度替换只影响 1/3 节点，没有一次性全切'],
    bad: ['续签失败只重试 3 次，没有升级成人', '到期提醒被夜间规则压住，等于没有提醒', 'HTTP-01 兜底方案从没验证过 80 端口'],
    actions: [
      { id: 1401, text: '把 ACME 校验等待从 60 秒调到 180 秒', owner: '张予', dueDay: 2, state: 'doing' },
      { id: 1402, text: '续签失败 2 次后直接通知值班，不再只重试', owner: '李默', dueDay: 0, state: 'todo' },
      { id: 1403, text: '给证书类告警加一条「绕过夜间降噪」的白名单', owner: '王岩', dueDay: -3, state: 'todo' },
      { id: 1404, text: '补一页手动签发 runbook，含 80 端口开通步骤', owner: '张予', dueDay: 7, state: 'todo' },
    ],
    related: ['INC-2026-009'],
    owner: '李默',
    announced: true,
  },
  {
    id: 13,
    code: 'INC-2026-013',
    title: 'DNSPod 接口超时，批量解析变更全部失败',
    sev: 'sev2',
    state: 'mitigated',
    startMinAgo: 2912,
    endMinAgo: 2846,
    summary:
      '服务商接口网关故障 54 分钟，12 条批量变更全部超时。真正让事情变糟的是我们的重试策略：12 条变更被放大成 96 次请求，恢复后第一批重试又被限流挡了回来。',
    rootCause: '服务商侧网关故障；同时缺少「按目标的重试预算」，重试放大了故障',
    impact: {
      users: 0,
      failRate: 0,
      requests: 0,
      sites: ['api.example.com', 'cdn.example.com'],
      external: false,
    },
    curve: [0, 4, 38, 72, 91, 88, 60, 12],
    timeline: [
      { atMinAgo: 2900, kind: 'detect', text: '批量导入任务 12 条全部超时，用时从 8 秒涨到 90 秒', milestone: true },
      { atMinAgo: 2898, kind: 'alert', text: 'DNSPod 接口连续 5 次 504，触发限流保护', ref: { label: '重试队列', to: '/v2/retries' } },
      { atMinAgo: 2890, kind: 'manual', text: '王岩确认是服务商侧故障，我们的出口网络正常', by: '王岩' },
      { atMinAgo: 2870, kind: 'mitigate', text: '暂停全部写操作任务，避免重试继续放大', milestone: true },
      { atMinAgo: 2846, kind: 'recover', text: '接口恢复，分批重跑积压的 12 条变更，全部成功', milestone: true },
    ],
    whys: [
      { q: '为什么 12 条变更全部失败？', a: '服务商接口网关故障，所有写请求 504。' },
      { q: '为什么恢复后还在失败？', a: '重试策略把 12 条变更放大成 96 次请求，恢复瞬间撞上限流。' },
      { q: '为什么没有提前停手？', a: '没有「按目标的重试预算」，每条变更都在独立重试。' },
      { q: '为什么没有感知是服务商问题？', a: '告警只写「接口 504」，没区分是本地网络还是对方网关。' },
    ],
    good: ['确认是服务商问题后立刻停手，没有继续重试', '恢复后分批重跑，没有再触发限流'],
    bad: ['重试放大 8 倍，把一次 54 分钟的故障拖成 2 小时', '告警文案没有区分故障归属，浪费了 8 分钟排查本地网络'],
    actions: [
      { id: 1301, text: '按目标加重试预算：同一域名 10 分钟最多 5 次', owner: '李默', dueDay: 5, state: 'doing' },
      { id: 1302, text: '接口告警区分「本地出口异常」与「对方网关异常」', owner: '王岩', dueDay: -1, state: 'todo' },
      { id: 1303, text: '服务商故障时自动暂停所有写操作任务', owner: '李默', dueDay: 12, state: 'todo' },
    ],
    related: [],
    owner: '王岩',
    announced: false,
  },
  {
    id: 12,
    code: 'INC-2026-012',
    title: 'shop.example.com 源站内存溢出，5xx 冲到 18%',
    sev: 'sev2',
    state: 'closed',
    startMinAgo: 7308,
    endMinAgo: 7248,
    summary:
      '源站 B 机器内存溢出重启，回源 5xx 在 5 分钟内从 0.2% 涨到 18%。健康检查自动摘掉了它，业务只抖了 52 分钟。',
    rootCause: '源站 B 的 PHP-FPM 进程数没有上限，大促流量下把内存吃满',
    impact: {
      users: 18600,
      failRate: 18,
      requests: 420000,
      sites: ['shop.example.com'],
      external: true,
    },
    curve: [0.2, 0.3, 4, 12, 18, 11, 2, 0.1],
    timeline: [
      { atMinAgo: 7300, kind: 'detect', text: '回源 5xx 占比 18%，超过阈值 5%', milestone: true },
      { atMinAgo: 7298, kind: 'alert', text: 'shop.example.com 回源 5xx 突增，P1', ref: { label: '告警', to: '/v2/alerts' } },
      { atMinAgo: 7296, kind: 'manual', text: '健康检查自动摘除源站 B，5xx 回落到 6%' },
      { atMinAgo: 7280, kind: 'manual', text: '王岩登录源站 B，确认 PHP-FPM 进程被打满', by: '王岩' },
      { atMinAgo: 7260, kind: 'mitigate', text: '给 PHP-FPM 加进程上限并重启，重新加入源站池', milestone: true },
      { atMinAgo: 7248, kind: 'recover', text: '5xx 回到 0.1%，关闭事故', milestone: true },
    ],
    whys: [
      { q: '为什么用户看到 5xx？', a: '源站 B 内存溢出重启，回源请求有一半打到了它。' },
      { q: '为什么内存会溢出？', a: 'PHP-FPM 没有进程上限，大促流量下每个请求都起一个新进程。' },
      { q: '为什么没有提前发现内存上涨？', a: '只监控了可用性，没有监控单机内存水位。' },
      { q: '为什么大促前没有压测？', a: '压测只测了 CDN 层，没测源站单机。' },
    ],
    good: ['健康检查自动摘除故障节点，没有等人工介入', '恢复后回滚了进程上限，没有留下隐患'],
    bad: ['只监控可用性，不监控资源水位', '压测范围漏掉了源站'],
    actions: [
      { id: 1201, text: '给两台源站加内存水位告警（85% 预警、95% 摘除）', owner: '王岩', dueDay: 3, state: 'done' },
      { id: 1202, text: 'PHP-FPM 进程上限写进部署模板', owner: '王岩', dueDay: 1, state: 'done' },
      { id: 1203, text: '大促压测范围加上源站单机', owner: '陈迟', dueDay: 20, state: 'doing' },
    ],
    related: ['INC-2026-008'],
    owner: '王岩',
    announced: true,
  },
  {
    id: 11,
    code: 'INC-2026-011',
    title: '缓存键规则误改，静态资源命中率跌到 61%',
    sev: 'sev3',
    state: 'closed',
    startMinAgo: 12966,
    endMinAgo: 12808,
    summary:
      '一条「忽略 Accept-Encoding」的缓存键规则被误加，静态资源全部回源。命中率从 92% 掉到 61%，回源 QPS 涨了 4 倍。',
    rootCause: '缓存键规则改动没有走审批，也没在灰度站点验证',
    impact: {
      users: 7300,
      failRate: 0,
      requests: 260000,
      sites: ['static.example.org'],
      external: false,
    },
    curve: [92, 93, 91, 88, 74, 63, 61, 88],
    timeline: [
      { atMinAgo: 12960, kind: 'detect', text: '命中率 61%，低于阈值 85%', milestone: true },
      { atMinAgo: 12958, kind: 'alert', text: 'static.example.org 缓存命中率告警', ref: { label: '告警', to: '/v2/alerts' } },
      { atMinAgo: 12940, kind: 'manual', text: '张予对比缓存键，发现新增了一条忽略 Accept-Encoding 的规则', by: '张予' },
      { atMinAgo: 12900, kind: 'change', text: '回滚该规则，命中率开始回升', ref: { label: '站点策略', to: '/v2/site-rules' } },
      { atMinAgo: 12808, kind: 'recover', text: '命中率回到 88%，关闭', milestone: true },
    ],
    whys: [
      { q: '为什么命中率掉了？', a: '缓存键多了 Accept-Encoding，同一资源被当成多份缓存。' },
      { q: '为什么规则会被误加？', a: '有人在控制台直接改，没有走变更审批。' },
      { q: '为什么没拦住？', a: '站点策略的改动没有审批门槛，也没有灰度校验。' },
    ],
    good: ['命中率告警在 2 分钟内触发', '回滚只用了 40 分钟'],
    bad: ['策略改动绕过了审批', '没有在灰度站点先验证'],
    actions: [
      { id: 1101, text: '站点策略改动接入变更审批（命中率相关强制双人）', owner: '张予', dueDay: -12, state: 'done' },
      { id: 1102, text: '策略保存前跑一次「影响多少请求」预估', owner: '李默', dueDay: -6, state: 'done' },
    ],
    related: [],
    owner: '张予',
    announced: false,
  },
  {
    id: 10,
    code: 'INC-2026-010',
    title: '对象存储 AccessKey 轮换遗漏，回源 403',
    sev: 'sev2',
    state: 'closed',
    startMinAgo: 23048,
    endMinAgo: 22890,
    summary:
      '旧 AccessKey 到期后没有轮换，static.example.org 的回源全部 403。备用 key 在文档里，但没人知道它在哪。',
    rootCause: '凭据轮换没有负责人，到期只发一次邮件',
    impact: {
      users: 9400,
      failRate: 22,
      requests: 180000,
      sites: ['static.example.org'],
      external: false,
    },
    curve: [0, 0, 8, 22, 22, 14, 1, 0],
    timeline: [
      { atMinAgo: 23040, kind: 'detect', text: '回源 403 占比 22%，静态资源大面积失败', milestone: true },
      { atMinAgo: 23020, kind: 'manual', text: '张予定位到对象存储返回 AccessDenied', by: '张予' },
      { atMinAgo: 22960, kind: 'change', text: '启用备用 AccessKey，改三处配置', ref: { label: '部署账户', to: '/v2/deploy-accounts' } },
      { atMinAgo: 22890, kind: 'recover', text: '回源恢复，403 归零', milestone: true },
    ],
    whys: [
      { q: '为什么回源 403？', a: '对象存储的 AccessKey 到期被禁用。' },
      { q: '为什么没有轮换？', a: '凭据没有指定负责人，到期提醒只发了一封邮件。' },
      { q: '为什么备用 key 没用上？', a: '备用 key 存在文档里，没有写进部署账户页。' },
    ],
    good: ['定位只用了 20 分钟', '备用 key 可用，没有重新申请'],
    bad: ['凭据到期只发一次邮件，没有升级', '备用凭据没有登记在系统里'],
    actions: [
      { id: 1001, text: '每套凭据指定 owner，到期前 30/7/1 天各提醒一次', owner: '李默', dueDay: -18, state: 'done' },
      { id: 1002, text: '部署账户页支持登记备用凭据', owner: '王岩', dueDay: -14, state: 'done' },
      { id: 1003, text: '凭据过期自动降级到备用并告警', owner: '李默', dueDay: -2, state: 'done' },
    ],
    related: [],
    owner: '张予',
    announced: false,
  },
];

let incSeq = 1400;



const siteSummary = (s: any) => ({
  // 真实后端站点 id 为「账户号:zoneId」，预览保持一致，站点工作台才能拆出 zoneId
  id: `${s.accountId}:${s.id}`,
  name: s.name,
  route: s.route,
  providerName: s.providerName,
  accountId: s.accountId,
  accountName: s.accountName,
  plan: s.plan,
  area: s.area,
  accessType: s.accessType,
  status: s.status,
  paused: s.paused,
  domainCount: s.domainCount,
  cert: s.cert,
  metrics: s.metrics,
  quota: s.quota,
  error: s.error,
  updatedAt: s.updatedAt,
});

const ESA_RULE_COMMON_FIELDS = [
  { name: 'RuleName', type: 'string', label: '规则名称', group: 'common' },
  { name: 'RuleEnable', type: 'switch', label: '规则开关', group: 'common', choices: ['on', 'off'] },
  { name: 'Rule', type: 'expression', label: '规则内容', group: 'common' },
  { name: 'Sequence', type: 'number', label: '规则执行顺序', group: 'common' },
];
const ESA_RULE_SCHEMA = [
  {
    kind: 'RedirectRule',
    fields: [
      ...ESA_RULE_COMMON_FIELDS,
      { name: 'Type', type: 'enum', label: '重定向类型', choices: ['static', 'dynamic'] },
      { name: 'TargetUrl', type: 'string', label: '目标 URL', required: true },
      { name: 'StatusCode', type: 'enum', label: '状态码', choices: ['301', '302', '303', '307', '308'], required: true },
      { name: 'ReserveQueryString', type: 'switch', label: '保留查询字符串', choices: ['on', 'off'], required: true },
    ],
  },
  {
    kind: 'CacheRule',
    fields: [
      ...ESA_RULE_COMMON_FIELDS,
      { name: 'BypassCache', type: 'enum', label: '缓存资格', choices: ['cache_all', 'bypass_all'] },
      { name: 'BrowserCacheMode', type: 'enum', label: '浏览器缓存模式', choices: ['no_cache', 'follow_origin', 'override_origin'] },
      { name: 'BrowserCacheTtl', type: 'string', label: '浏览器缓存过期时间' },
      { name: 'EdgeCacheMode', type: 'enum', label: '节点缓存模式', choices: ['follow_origin', 'no_cache', 'override_origin', 'follow_origin_bypass', 'follow_origin_override'] },
      { name: 'EdgeCacheTtl', type: 'string', label: '节点缓存过期时间' },
      { name: 'EdgeStatusCodeCacheTtl', type: 'string', label: '状态码缓存过期时间' },
      { name: 'SortQueryStringForCache', type: 'switch', label: '查询字符串排序', choices: ['on', 'off'] },
      { name: 'QueryStringMode', type: 'enum', label: '查询字符串处理', choices: ['ignore_all', 'exclude_query_string', 'reserve_all', 'include_query_string'] },
      { name: 'QueryString', type: 'string', label: '查询字符串' },
      { name: 'IncludeHeader', type: 'string', label: '包含请求头' },
      { name: 'IncludeCookie', type: 'string', label: '包含 Cookie' },
      { name: 'CheckPresenceHeader', type: 'string', label: '检查请求头存在' },
      { name: 'CheckPresenceCookie', type: 'string', label: '检查 Cookie 存在' },
      { name: 'UserDeviceType', type: 'switch', label: '用户设备类型', choices: ['on', 'off'] },
      { name: 'UserGeo', type: 'switch', label: '用户地理位置', choices: ['on', 'off'] },
      { name: 'UserLanguage', type: 'switch', label: '用户语言', choices: ['on', 'off'] },
      { name: 'ServeStale', type: 'switch', label: '响应过期缓存', choices: ['on', 'off'] },
      { name: 'CacheReserveEligibility', type: 'enum', label: 'Cache Reserve 资格', choices: ['bypass_cache_reserve', 'eligible_for_cache_reserve'] },
      { name: 'PostCache', type: 'switch', label: 'Post 缓存', choices: ['on', 'off'] },
      { name: 'PostBodySizeLimit', type: 'string', label: 'Post Body 大小限制' },
      { name: 'PostBodyCacheKey', type: 'enum', label: 'Post CacheKey 处理', choices: ['md5', 'ignore'] },
      { name: 'AdditionalCacheablePorts', type: 'string', label: '额外缓存端口' },
      { name: 'CacheDeceptionArmor', type: 'switch', label: '缓存欺骗防御', choices: ['on', 'off'] },
    ],
  },
  {
    kind: 'HttpsBasicConfiguration',
    fields: [
      ...ESA_RULE_COMMON_FIELDS,
      { name: 'Https', type: 'enum', label: 'SSL/TLS 加密', choices: ['on', 'off'] },
      { name: 'CiphersuiteGroup', type: 'enum', label: '密码套件组', choices: ['all', 'strict'] },
      { name: 'Ciphersuite', type: 'string', label: '密码套件' },
      { name: 'OcspStapling', type: 'switch', label: 'OCSP Stapling', choices: ['on', 'off'] },
    ],
  },
  {
    kind: 'HttpsApplicationConfiguration',
    fields: [
      ...ESA_RULE_COMMON_FIELDS,
      { name: 'HttpsForce', type: 'switch', label: '强制 HTTPS', choices: ['on', 'off'] },
      { name: 'HttpsForceCode', type: 'enum', label: '强制 HTTPS 状态码', choices: ['301', '302', '307', '308'] },
      { name: 'AltSvc', type: 'switch', label: '机会性加密', choices: ['on', 'off'] },
      { name: 'AltSvcClear', type: 'switch', label: 'Alt-Svc Clear', choices: ['on', 'off'] },
      { name: 'AltSvcPersist', type: 'switch', label: 'Alt-Svc Persist', choices: ['on', 'off'] },
      { name: 'AltSvcMa', type: 'string', label: 'Alt-Svc 有效时间' },
      { name: 'Hsts', type: 'switch', label: 'HSTS', choices: ['on', 'off'] },
      { name: 'HstsMaxAge', type: 'string', label: 'HSTS 过期时间' },
      { name: 'HstsIncludeSubdomains', type: 'switch', label: '包含子域名', choices: ['on', 'off'] },
      { name: 'HstsPreload', type: 'switch', label: 'Preload', choices: ['on', 'off'] },
      { name: 'HttpsSniVerify', type: 'switch', label: 'SNI 校验', choices: ['on', 'off'] },
      { name: 'HttpsNoSniDeny', type: 'switch', label: '无 SNI 拒绝', choices: ['on', 'off'] },
      { name: 'HttpsSniWhitelist', type: 'string', label: 'SNI 白名单' },
    ],
  },
  {
    kind: 'OriginRule',
    fields: [
      ...ESA_RULE_COMMON_FIELDS,
      { name: 'OriginHost', type: 'string', label: '回源 Host' },
      { name: 'OriginScheme', type: 'enum', label: '回源协议', choices: ['follow_client', 'http', 'https'] },
      { name: 'OriginHttpPort', type: 'string', label: 'HTTP 端口' },
      { name: 'OriginHttpsPort', type: 'string', label: 'HTTPS 端口' },
      { name: 'OriginSni', type: 'string', label: '回源 SNI' },
      { name: 'DnsRecord', type: 'string', label: 'DNS 记录覆盖' },
      { name: 'Range', type: 'enum', label: 'Range 模式', choices: ['on', 'off'] },
      { name: 'RangeChunkSize', type: 'string', label: '分片大小' },
      { name: 'OriginMtls', type: 'switch', label: '回源 mTLS', choices: ['on', 'off'] },
      { name: 'OriginVerify', type: 'switch', label: '校验源站证书', choices: ['on', 'off'] },
      { name: 'OriginReadTimeout', type: 'string', label: '回源读超时' },
    ],
  },
];

const ESA_CATALOG = esaCatalogJson;

// 部署任务（DeployTask）：status 1=已完成，其余=待处理；active=是否启用
const DEPLOY_TASKS: any[] = [
  {
    id: 1, oid: 4, aid: 21, type: 'btpanel', typename: '宝塔面板', aname: '宝塔面板 · 生产',
    aremark: '生产集群 3 台机器共用这一个面板入口', remark: '生产集群',
    config: { type: '0', sites: 'shop-example.cn\nwww.shop-example.cn' },
    status: -1, active: 1, error: 'https://panel.shop-example.cn:8888 连接超时（10.0.3.13:22）',
    lasttime: '2026-12-06 22:34:12', addtime: '2026-11-18 10:20:00',
    domains: ['shop-example.cn', 'www.shop-example.cn'],
  },
  {
    id: 2, oid: 2, aid: 21, type: 'btpanel', typename: '宝塔面板', aname: '宝塔面板 · 生产',
    aremark: '生产集群 3 台机器共用这一个面板入口', remark: '',
    config: { type: '0', sites: 'api.example.com' },
    status: 1, active: 1, error: null,
    lasttime: '2026-12-05 20:12:00', addtime: '2026-10-02 09:12:00',
    domains: ['api.example.com'],
  },
  {
    id: 3, oid: 5, aid: 22, type: 'qzyun', typename: '全栈云', aname: '全栈云 · 主账号',
    aremark: '建站初期留下的主账号 AK，权限过大，计划迁到子账号', remark: '等待首次部署',
    config: { certificate: 'img-cdn.com', domain: 'img-cdn.com' },
    status: 0, active: 1, error: null,
    lasttime: null, addtime: '2026-12-04 16:40:00',
    domains: ['img-cdn.com'],
  },
  {
    id: 4, oid: 9, aid: 22, type: 'qzyun', typename: '全栈云', aname: '全栈云 · 主账号',
    aremark: '建站初期留下的主账号 AK，权限过大，计划迁到子账号', remark: '',
    config: { certificate: 'static.example.org', domain: '' },
    status: -1, active: 1, error: 'AccessKey 已过期（2026-11-30），请更新部署账户后重试',
    lasttime: '2026-12-05 21:40:00', addtime: '2026-11-09 11:05:00',
    domains: ['static.example.org'],
  },
  {
    id: 5, oid: 6, aid: 21, type: 'btpanel', typename: '宝塔面板', aname: '宝塔面板 · 生产',
    aremark: '生产集群 3 台机器共用这一个面板入口', remark: '测试环境部署',
    config: { type: '1', sites: '' },
    status: 0, active: 0, error: null,
    lasttime: null, addtime: '2026-12-01 08:30:00',
    domains: ['blog.example.net'],
  },
];

/* 部署运行记录：24 小时内 6 次，5 成 1 败——成功率不是 100%，这才真实 */
const DEPLOY_RUNS = [
  { id: 309, taskId: 1, taskName: 'Nginx 证书部署', at: '2026-12-06 22:31', result: 'partial', ms: 192000, message: '2/3 节点成功，web-prod-03 连接超时；已停止后续预热', trigger: 'follow' },
  { id: 308, taskId: 1, taskName: 'Nginx 证书部署', at: '2026-12-05 22:04', result: 'ok', ms: 12400, message: '3 个节点全部更新完成', trigger: 'follow' },
  { id: 307, taskId: 4, taskName: '对象存储证书', at: '2026-12-05 21:40', result: 'partial', ms: 8100, message: '2/3 节点成功，oss-bucket-c 认证失败', trigger: 'manual' },
  { id: 306, taskId: 2, taskName: '宝塔面板部署', at: '2026-12-05 20:12', result: 'ok', ms: 6200, message: '证书已更新，Nginx 重载成功', trigger: 'auto' },
  { id: 305, taskId: 4, taskName: '对象存储证书', at: '2026-12-05 18:03', result: 'fail', ms: 3400, message: '全部节点失败：AccessKey 已过期', trigger: 'auto' },
  { id: 304, taskId: 1, taskName: 'Nginx 证书部署', at: '2026-12-05 12:30', result: 'ok', ms: 11800, message: '证书续签后自动重新部署', trigger: 'follow' },
  { id: 303, taskId: 2, taskName: '宝塔面板部署', at: '2026-12-05 09:15', result: 'ok', ms: 6000, message: '证书未变化，跳过重载', trigger: 'auto' },
];
let deploySeq = 309;

/* ---------------- 部署账户：一套凭据，不是一个云账号 ----------------
 * 同一个云账号可以挂多套凭据（主账号 / 只读 / 项目级），各自独立到期、独立轮换。
 * 部署任务通过 aid 指向其中一套。
 */
const DA_SECRET_KEY: Record<string, string> = {
  btpanel: 'key',
  qzyun: 'password',
  s3storage: 'SecretAccessKey',
  ssh: 'privatekey',
};

const DEPLOY_ACCOUNTS: any[] = [
  {
    id: 21,
    type: 'btpanel',
    name: '宝塔面板 · 生产',
    deploy: 1,
    remark: '生产集群 3 台机器共用这一个面板入口',
    owner: 'ops',
    createdAt: '2025-03-12',
    status: 1,
    config: { url: 'https://panel.shop-example.cn:8888', key: '**********', proxy: '0' },
    tail: '3f9c',
    expireAt: '2027-06-30',
    verifiedAt: '2026-12-05 22:04:00',
    verifyOk: true,
    rotateAt: '2026-06-18 10:22:00',
    tasks: [
      { id: 1, name: 'Nginx 证书部署', state: '已部署', nodes: 1 },
      { id: 2, name: '宝塔面板部署', state: '已部署', nodes: 1 },
    ],
    history: [
      { at: '2026-06-18 10:22', by: 'ops', note: '轮换凭据（旧凭据不保留）', tail: '3f9c' },
      { at: '2025-03-12 14:05', by: 'ops', note: '创建账户', tail: 'c4e0' },
    ],
    steps: daSteps({}, false),
  },
  {
    id: 22,
    type: 'qzyun',
    name: '全栈云 · 主账号',
    deploy: 1,
    remark: '登录密码已过期，部署任务正在失败',
    owner: 'ops',
    createdAt: '2025-06-02',
    status: 1,
    config: { email: 'ops@example.cn', password: '**********', proxy: '0' },
    tail: 'k1m4',
    expireAt: '2026-11-30',
    verifiedAt: '2026-12-05 21:40:00',
    verifyOk: false,
    rotateAt: '2026-06-02 11:08:00',
    tasks: [{ id: 4, name: '全栈云证书更新', state: '部署失败', nodes: 1 }],
    history: [
      { at: '2026-06-02 11:08', by: 'ops', note: '修改基本信息', tail: 'k1m4' },
      { at: '2025-06-02 09:30', by: 'ops', note: '创建账户', tail: 'k1m4' },
    ],
    steps: daSteps({}, true),
  },
  {
    id: 23,
    type: 's3storage',
    name: 'S3 存储 · 静态资源',
    deploy: 1,
    remark: 'static-example-org 桶备用通道',
    owner: 'lin',
    createdAt: '2025-11-04',
    status: 1,
    config: { AccessKeyId: 'AKIAEXAMPLE0001', SecretAccessKey: '**********', endpoint: 's3.example.com', region: 'us-east-1', proxy: '0' },
    tail: '6yH0',
    expireAt: '2026-12-28',
    verifiedAt: '2026-11-28 14:20:00',
    verifyOk: true,
    rotateAt: '2026-10-08 16:40:00',
    tasks: [],
    history: [
      { at: '2026-10-08 16:40', by: 'ops', note: '轮换凭据（旧凭据不保留）', tail: '6yH0' },
      { at: '2025-11-04 09:12', by: 'ops', note: '创建账户', tail: '2k9d' },
    ],
    steps: daSteps({}, false),
  },
  {
    id: 24,
    type: 'ssh',
    name: 'SSH · web-prod',
    deploy: 1,
    remark: '宝塔不可用时的直连通道，平时只用于排障',
    owner: 'ops',
    createdAt: '2025-04-07',
    status: 1,
    config: { host: '10.0.3.11', port: '22', username: 'deploy', auth: '1', privatekey: '**********', passphrase: '', host_fingerprint: '' },
    tail: 'XwAA',
    expireAt: '',
    verifiedAt: '2026-12-05 18:22:00',
    verifyOk: true,
    rotateAt: null,
    tasks: [],
    history: [{ at: '2025-04-07 17:50', by: 'ops', note: '创建账户', tail: 'XwAA' }],
    steps: daSteps({}, false),
  },
];

/* 凭据动态：验证、轮换、到期都记一条，详情页和右栏共用 */
const DA_LOGS: any[] = [
  { at: '2026-12-05 22:04', accId: 21, title: '宝塔面板 · 生产', detail: '验证通过 · 2 步全部通过', tone: 'ok' },
  { at: '2026-12-05 21:40', accId: 22, title: '全栈云 · 主账号', detail: '验证失败 · 登录密码已过期', tone: 'danger' },
  { at: '2026-11-28 14:20', accId: 23, title: 'S3 存储 · 静态资源', detail: '验证通过 · 2 步全部通过', tone: 'ok' },
  { at: '2026-10-08 16:40', accId: 23, title: 'S3 存储 · 静态资源', detail: '轮换完成 · 尾号 2k9d → 6yH0', tone: 'info' },
];
let daAuditSeq = 8700;

/** 部署账户的写操作统一记审计：轮换和删除都要能追到人 */
function daAudit(action: string, acc: any, summary: string, detail: any = {}) {
  const at = settingsAt(new Date());
  USER_LOGS.unshift({
    id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
    uid: 2,
    username: 'ops',
    user_role: '运维',
    module: 'assets',
    action,
    method: 'POST',
    path: `/api/deploy-accounts/${acc.id}`,
    route: `/api/deploy-accounts/${acc.id}`,
    target_type: 'deploy_account',
    target_id: String(acc.id),
    target_name: acc.name,
    summary,
    detail,
    changes: [],
    result: 1,
    errmsg: '',
    status: 200,
    ip: '203.0.113.42',
    ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
    cost_ms: 120,
    addtime: `${at}:00`,
  });
  return ++daAuditSeq;
}

/** 连接测试的四步：和详情里展示的是同一套 */
function daSteps(_a: any, failed: boolean) {
  return [
    { name: '配置检查', ok: true, ms: 0, note: '必填字段齐全，目标地址不是云元数据地址' },
    {
      name: '连接验证',
      ok: !failed,
      ms: failed ? 320 : 280,
      note: failed ? '连接被拒绝或凭据无效' : '通过部署商接口验证连接与凭据',
    },
  ];
}

// 部署商元数据（/deploy/providers），taskinputs 结构与后端 deployConfig 保持一致
const DEPLOY_PROVIDERS: Record<string, any> = {
  btpanel: {
    name: '宝塔面板',
    class: 1,
    taskinputs: {
      type: {
        name: '部署类型',
        type: 'radio',
        options: { '0': '网站的证书', '1': '面板本身的证书', '4': '反向代理的证书' },
        value: '0',
        required: true,
      },
      site: {
        name: '站点名称',
        type: 'input',
        placeholder: '例如 example.com',
        required: true,
        show: 'type==0||type==4',
      },
      force: {
        name: '强制覆盖',
        type: 'radio',
        options: { '0': '否', '1': '是' },
        value: '0',
        note: '站点已有同名证书时是否覆盖',
      },
    },
  },
  qzyun: {
    name: '全栈云',
    class: 2,
    taskinputs: {
      certificate: {
        name: '证书名称或文档 ID',
        type: 'input',
        placeholder: '例如 qzyun.cn',
        required: true,
      },
      domain: { name: '绑定域名', type: 'input', placeholder: '可留空' },
    },
  },
  oss: {
    name: '对象存储',
    class: 3,
    taskinputs: {
      certificate: {
        name: '证书目录或前缀',
        type: 'input',
        placeholder: 'certs/shop-example.cn',
        required: true,
        note: '只在这个前缀下写入，不碰桶里其他文件',
      },
      domain: { name: '绑定域名', type: 'input', placeholder: '可留空' },
    },
  },
  ssh: {
    name: 'SSH 主机',
    class: 4,
    taskinputs: {
      certPath: {
        name: '证书写入路径',
        type: 'input',
        placeholder: '/etc/nginx/ssl',
        required: true,
      },
      reload: {
        name: '重载命令',
        type: 'input',
        placeholder: 'nginx -s reload',
        note: '留空则只替换文件，不重载服务',
      },
    },
  },
};

// CDN 预热任务
/* 手动运行之后要重算下一次时间：否则任务中心会一直显示「该跑没跑」 */
function nextRunAfter(kindKey: string, row: any, now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  if (kindKey === 'optimize') {
    return stamp(new Date(now.getTime() + (Number(row.cycle) || 360) * 60000));
  }
  if (kindKey === 'dns-check' || kindKey === 'preheat') {
    if (String(row.cycle) === 'interval') {
      return stamp(new Date(now.getTime() + (Number(row.interval_min) || 30) * 60000));
    }
    const hm = String(row.run_time || '04:00').split(':').map(Number);
    const d = new Date(now);
    d.setHours(hm[0] || 0, hm[1] || 0, 0, 0);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    return stamp(d);
  }
  if (kindKey === 'schedule') {
    if (Number(row.type) === 0) return '';
    const hm = String(row.switchtime || '00:00').split(':').map(Number);
    const d = new Date(now);
    d.setHours(hm[0] || 0, hm[1] || 0, 0, 0);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + (Number(row.cycle) === 1 ? 7 : 1));
    return stamp(d);
  }
  return '';
}

const PREHEAT_URLS = (list: string[]) => list.join('\n');
const PREHEAT_TASKS = [
  {
    id: 1,
    name: '首页与商品页预热',
    op: 'preheat',
    cycle: 'daily',
    interval_min: 0,
    run_time: '03:00',
    urls: PREHEAT_URLS([
      'https://shop-example.cn/',
      'https://shop-example.cn/products',
      'https://shop-example.cn/products/1001',
      'https://shop-example.cn/products/1002',
      'https://shop-example.cn/products/1003',
      'https://shop-example.cn/category/sale',
    ]),
    url_count: 6,
    active: 1,
    last_run: '2026-12-06 03:00:12',
    next_run: '2026-12-07 03:00:00',
  },
  {
    id: 2,
    name: '静态资源预热',
    op: 'preheat',
    cycle: 'interval',
    interval_min: 360,
    run_time: null,
    urls: PREHEAT_URLS([
      'https://cdn-static.com/assets/app.js',
      'https://cdn-static.com/assets/app.css',
      'https://cdn-static.com/assets/vendor.js',
      'https://cdn-static.com/assets/font.woff2',
    ]),
    url_count: 4,
    active: 1,
    last_run: '2026-12-06 12:00:05',
    next_run: '2026-12-06 18:00:00',
  },
  {
    id: 3,
    name: '大促素材预热',
    op: 'preheat',
    cycle: 'daily',
    interval_min: 0,
    run_time: '10:00',
    urls: PREHEAT_URLS(['https://shop-example.cn/sale', 'https://shop-example.cn/sale/1111', 'https://shop-example.cn/sale/1212']),
    url_count: 3,
    active: 0,
    last_run: '2026-11-19 10:00:00',
    next_run: null,
  },
  {
    id: 4,
    name: '年末活动素材预热',
    op: 'preheat',
    cycle: 'daily',
    interval_min: 0,
    run_time: '20:00',
    urls: PREHEAT_URLS(['https://shop-example.cn/year-end', 'https://shop-example.cn/year-end/coupon']),
    url_count: 2,
    active: 1,
    last_run: null,
    next_run: '2026-12-15 20:00:00',
  },
  {
    id: 5,
    name: '旧版页面刷新',
    op: 'purge',
    cycle: 'daily',
    interval_min: 0,
    run_time: '07:30',
    urls: PREHEAT_URLS(['https://legacy-oa.example.cn/index.html', 'https://legacy-oa.example.cn/login']),
    url_count: 2,
    active: 1,
    last_run: '2026-12-06 07:30:04',
    next_run: '2026-12-07 07:30:00',
  },
];

/* 边缘任务：刷新与预热共用一张任务表。
   旧版把「缓存刷新」和「预热」做成两个页面，一边是提交表单、一边是计划任务列表，
   结果「我刚提交的那次到底生效没有」两边都答不上来。 */
const EDGE_TASKS: any[] = [
  {
    id: 4822, kind: 'purge-url', target: 'example.com/api/*（18 条）', site: 'example.com', provider: '阿里云 DNS',
    status: 'queued', total: 18, ok: 0, failed: 0, startMinAgo: 0, durSec: 0,
    by: 'ops', trigger: 'manual', nodes: 32, nodesDone: 0, hitBefore: 91.2, hitAfter: null, queueAhead: 2, failures: [],
  },
  {
    id: 4821, kind: 'purge-url', target: 'shop-example.cn/sale/1212', site: 'shop-example.cn', provider: '腾讯云 EdgeOne',
    status: 'running', total: 6, ok: 4, failed: 0, startMinAgo: 2, durSec: 74,
    by: 'ops', trigger: 'manual', nodes: 32, nodesDone: 21, hitBefore: 96.4, hitAfter: null, failures: [],
  },
  {
    id: 4820, kind: 'preheat', target: 'cdn-static.com/assets/*（24 条）', site: 'cdn-static.com', provider: '腾讯云 EdgeOne',
    status: 'running', total: 24, ok: 17, failed: 1, startMinAgo: 7, durSec: 412,
    by: '系统', trigger: 'schedule', source: '静态资源预热', nodes: 32, nodesDone: 32, originMs: 186,
    failures: [
      { url: 'https://cdn-static.com/assets/vendor.7f3c.js', code: 404, reason: '源站返回 404', hint: '构建产物名带了 hash，确认发布是否成功' },
    ],
  },
  {
    id: 4819, kind: 'purge-dir', target: '/assets/v2/', site: 'cdn-static.com', provider: '腾讯云 EdgeOne',
    status: 'done', total: 1, ok: 1, failed: 0, startMinAgo: 6, durSec: 22,
    by: 'dev', trigger: 'manual', nodes: 32, nodesDone: 32, hitBefore: 97.8, hitAfter: 91.4, failures: [],
  },
  {
    id: 4818, kind: 'purge-url', target: 'img-cdn.com/2026/12/*（40 条）', site: 'img-cdn.com', provider: '腾讯云 EdgeOne',
    status: 'partial', total: 40, ok: 37, failed: 3, startMinAgo: 31, durSec: 48,
    by: 'ops', trigger: 'manual', nodes: 32, nodesDone: 32, hitBefore: 95.1, hitAfter: 88.6,
    failures: [
      { url: 'https://img-cdn.com/2026/12/banner-1220.webp', code: 404, reason: '源站返回 404', hint: '图片还没上传到源站，先发布再重试' },
      { url: 'https://img-cdn.com/2026/12/banner-1221.webp', code: 404, reason: '源站返回 404', hint: '同上，属于同一批未发布的素材' },
      { url: 'https://img-cdn.com/2026/12/promo-cover.png', code: 403, reason: '源站返回 403', hint: '源站开了 Referer 白名单，CDN 回源不带 Referer' },
    ],
  },
  {
    id: 4817, kind: 'purge-site', target: 'shop-example.cn（全站）', site: 'shop-example.cn', provider: '腾讯云 EdgeOne',
    status: 'done', total: 32, ok: 32, failed: 0, startMinAgo: 74, durSec: 191,
    by: 'admin', trigger: 'manual', nodes: 32, nodesDone: 32, hitBefore: 94.2, hitAfter: 87.9,
    note: '大促结束后清掉活动价缓存，命中率半小时内已回升到 93%。', failures: [],
  },
  {
    id: 4816, kind: 'preheat', target: 'shop-example.cn/year-end/*（120 条）', site: 'shop-example.cn', provider: '腾讯云 EdgeOne',
    status: 'partial', total: 120, ok: 116, failed: 4, startMinAgo: 183, durSec: 262,
    by: 'ops', trigger: 'manual', nodes: 32, nodesDone: 32, originMs: 214,
    failures: [
      { url: 'https://shop-example.cn/year-end/coupon', code: 504, reason: '源站返回 504', hint: '源站这个页面本身超时，先查应用日志' },
      { url: 'https://shop-example.cn/year-end/coupon/rule', code: 504, reason: '源站返回 504', hint: '同上' },
      { url: 'https://shop-example.cn/year-end/gift', code: 522, reason: '连接源站超时', hint: '源站防火墙可能没放行边缘节点回源段' },
      { url: 'https://shop-example.cn/year-end/gift/list', code: 522, reason: '连接源站超时', hint: '同上' },
    ],
  },
  {
    id: 4815, kind: 'purge-url', target: 'example.com（2 条）', site: 'example.com', provider: '阿里云 DNS',
    status: 'done', total: 2, ok: 2, failed: 0, startMinAgo: 226, durSec: 11,
    by: 'ci-bot', trigger: 'api', source: 'token: deploy-prod', nodes: 32, nodesDone: 32, hitBefore: 92.6, hitAfter: 90.1, failures: [],
  },
  {
    id: 4814, kind: 'purge-url', target: 'legacy-oa.example.cn（12 条）', site: 'legacy-oa.example.cn', provider: '—',
    status: 'failed', total: 12, ok: 0, failed: 12, startMinAgo: 240, durSec: 8,
    by: 'dev', trigger: 'api', source: 'token: legacy-ci', nodes: 0, nodesDone: 0, hitBefore: null, hitAfter: null,
    note: '这个域名没有接入边缘加速，API 提交时不会做站点归属校验。',
    failures: [
      { url: 'https://legacy-oa.example.cn/index.html', code: 404, reason: '站点未接入边缘加速', hint: '在「站点」里接入后再刷新，或者到源站直接清理' },
      { url: 'https://legacy-oa.example.cn/login', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/dashboard', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/mail', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/docs', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/hr', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/finance', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/assets/app.js', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/assets/app.css', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/api/user', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/report', code: 404, reason: '站点未接入边缘加速' },
      { url: 'https://legacy-oa.example.cn/notice', code: 404, reason: '站点未接入边缘加速' },
    ],
  },
  {
    id: 4813, kind: 'preheat', target: 'img-cdn.com/gallery/*（8 条）', site: 'img-cdn.com', provider: '腾讯云 EdgeOne',
    status: 'done', total: 8, ok: 8, failed: 0, startMinAgo: 302, durSec: 64,
    by: 'ops', trigger: 'manual', nodes: 32, nodesDone: 32, originMs: 168, failures: [],
  },
  {
    id: 4812, kind: 'purge-dir', target: '/legacy/', site: 'legacy-oa.example.cn', provider: '阿里云 DNS',
    status: 'done', total: 1, ok: 1, failed: 0, startMinAgo: 480, durSec: 9,
    by: 'dev', trigger: 'manual', nodes: 32, nodesDone: 32, hitBefore: 88.4, hitAfter: 86.2, failures: [],
  },
  {
    id: 4811, kind: 'preheat', target: 'shop-example.cn/products/*（300 条）', site: 'shop-example.cn', provider: '腾讯云 EdgeOne',
    status: 'done', total: 300, ok: 300, failed: 0, startMinAgo: 1440, durSec: 402,
    by: '系统', trigger: 'schedule', source: '首页与商品页预热', nodes: 32, nodesDone: 32, originMs: 231, failures: [],
  },
  {
    id: 4810, kind: 'purge-url', target: 'example.com（3 条）', site: 'example.com', provider: '阿里云 DNS',
    status: 'done', total: 3, ok: 3, failed: 0, startMinAgo: 1560, durSec: 9,
    by: 'ops', trigger: 'manual', nodes: 32, nodesDone: 32, hitBefore: 93.1, hitAfter: 91.8, failures: [],
  },
  {
    id: 4809, kind: 'purge-site', target: 'img-cdn.com（全站）', site: 'img-cdn.com', provider: '腾讯云 EdgeOne',
    status: 'partial', total: 32, ok: 30, failed: 2, startMinAgo: 2200, durSec: 240,
    by: 'admin', trigger: 'manual', nodes: 32, nodesDone: 32, hitBefore: 96.7, hitAfter: 84.3,
    failures: [
      { url: '华南-广州 B 节点', code: 504, reason: '节点回源连接超时', hint: '单个节点异常，重试一次即可；连续失败请联系服务商' },
      { url: '华东-杭州 C 节点', code: 504, reason: '节点回源连接超时', hint: '同上' },
    ],
  },
  {
    id: 4808, kind: 'preheat', target: 'img-cdn.com/banner/*（6 条）', site: 'img-cdn.com', provider: '腾讯云 EdgeOne',
    status: 'done', total: 6, ok: 6, failed: 0, startMinAgo: 2900, durSec: 55,
    by: 'ops', trigger: 'manual', nodes: 32, nodesDone: 32, originMs: 174, failures: [],
  },
];

const EDGE_JOBS: any[] = [
  {
    id: 1, name: '静态资源预热', kind: 'preheat', site: 'cdn-static.com', cycleType: 'interval', runTime: '03:00', intervalMin: 360,
    nextMin: 118, lastStatus: 'partial', lastMin: 242, urls: 24, enabled: true,
    sample: ['https://cdn-static.com/assets/app.js', 'https://cdn-static.com/assets/app.css', 'https://cdn-static.com/assets/vendor.7f3c.js'],
    note: '构建产物名带 hash，每次发布后由 CI 触发一次，这里是兜底',
  },
  {
    id: 2, name: '首页与商品页预热', kind: 'preheat', site: 'shop-example.cn', cycleType: 'daily', runTime: '03:00', intervalMin: 0,
    nextMin: 425, lastStatus: 'done', lastMin: 1005, urls: 300, enabled: true,
    sample: ['https://shop-example.cn/', 'https://shop-example.cn/products', 'https://shop-example.cn/category/sale'],
  },
  {
    id: 3, name: '大促素材预热', kind: 'preheat', site: 'shop-example.cn', cycleType: 'daily', runTime: '10:00', intervalMin: 0,
    nextMin: null, lastStatus: 'done', lastMin: 12380, urls: 3, enabled: false,
    sample: ['https://shop-example.cn/sale', 'https://shop-example.cn/sale/1111', 'https://shop-example.cn/sale/1212'],
    note: '大促已结束，暂停；明年 618 前再开',
  },
  {
    id: 4, name: '旧版页面刷新', kind: 'purge-url', site: 'legacy-oa.example.cn', cycleType: 'daily', runTime: '07:30', intervalMin: 0,
    nextMin: 635, lastStatus: 'done', lastMin: 745, urls: 2, enabled: true,
    sample: ['https://legacy-oa.example.cn/index.html', 'https://legacy-oa.example.cn/login'],
  },
  {
    id: 5, name: '证书验证路径刷新', kind: 'purge-url', site: 'example.com', cycleType: 'daily', runTime: '06:00', intervalMin: 0,
    nextMin: 545, lastStatus: 'done', lastMin: 840, urls: 3, enabled: true,
    sample: ['https://example.com/.well-known/acme-challenge/', 'https://example.com/.well-known/pki-validation/'],
    note: '换证书当天会提前手动跑一次，避免验证文件被缓存',
  },
];

// 异步作业（运行记录）：type 里的 :id 指向产生它的任务，便于回跳
const RUNS: any[] = [
  { id: 9024, type: 'task.optimize:1', status: 'running', total: 20, done: 12, failed: 0, created_at: '2026-12-04 19:48:00', started_at: '2026-12-04 19:48:02', finished_at: null, error: '', trigger: 'manual' },
  { id: 9023, type: 'task.preheat:1', status: 'success', total: 6, done: 6, failed: 0, created_at: '2026-12-04 19:30:00', started_at: '2026-12-04 19:30:02', finished_at: '2026-12-04 19:30:41', error: '', trigger: 'manual' },
  { id: 9022, type: 'cdn.purge', status: 'success', total: 12, done: 12, failed: 0, created_at: '2026-12-04 18:05:00', started_at: '2026-12-04 18:05:03', finished_at: '2026-12-04 18:05:19', error: '', trigger: 'manual' },
  { id: 9021, type: 'task.check:2', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-04 18:00:00', started_at: '2026-12-04 18:00:01', finished_at: '2026-12-04 18:00:05', error: '', trigger: 'schedule' },
  { id: 9020, type: 'cert.deploy.process', status: 'failed', total: 3, done: 1, failed: 2, created_at: '2026-12-04 11:20:00', started_at: '2026-12-04 11:20:02', finished_at: '2026-12-04 11:21:30', error: 'CloudFront API 返回 403，请检查 AccessKey 权限', trigger: 'event',
    failures: [
      { target: 'static.example.com', reason: 'CloudFront API 返回 403（AccessDenied）' },
      { target: 'img-cdn.com', reason: '证书链校验失败：缺少中间证书' },
    ] },
  { id: 9019, type: 'task.switch:5', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-04 09:00:00', started_at: '2026-12-04 09:00:01', finished_at: '2026-12-04 09:00:04', error: '', trigger: 'schedule' },
  { id: 9018, type: 'expire.scan', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-04 06:00:00', started_at: '2026-12-04 06:00:01', finished_at: '2026-12-04 06:00:52', error: '', trigger: 'schedule' },
  { id: 9017, type: 'task.check:1', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-04 04:00:00', started_at: '2026-12-04 04:00:01', finished_at: '2026-12-04 04:00:06', error: '', trigger: 'schedule' },
  { id: 9016, type: 'cdn.preheat', status: 'partial', total: 120, done: 120, failed: 4, created_at: '2026-12-04 03:00:00', started_at: '2026-12-04 03:00:03', finished_at: '2026-12-04 03:04:20', error: '', trigger: 'schedule',
    failures: [
      { target: 'https://shop-example.cn/products/1003', reason: '源站返回 502' },
      { target: 'https://shop-example.cn/category/sale', reason: '回源超时（10s）' },
      { target: 'https://shop-example.cn/products/1001', reason: '源站返回 502' },
      { target: 'https://shop-example.cn/products/1002', reason: '回源超时（10s）' },
    ] },
  { id: 9015, type: 'cert.orders.process', status: 'failed', total: 2, done: 0, failed: 2, created_at: '2026-12-03 21:30:00', started_at: '2026-12-03 21:30:02', finished_at: '2026-12-03 21:45:10', error: 'DNS 验证超时', trigger: 'event',
    failures: [
      { target: 'api.example.com', reason: 'DNS 验证记录未生效（等待 900s 超时）' },
      { target: 'pay.example.com', reason: 'DNS 验证记录未生效（等待 900s 超时）' },
    ] },
  { id: 9014, type: 'task.deploy:1', status: 'success', total: 2, done: 2, failed: 0, created_at: '2026-12-03 20:10:00', started_at: '2026-12-03 20:10:02', finished_at: '2026-12-03 20:10:56', error: '', trigger: 'manual' },
  { id: 9013, type: 'dmonitor.run:12', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-03 18:00:00', started_at: '2026-12-03 18:00:01', finished_at: '2026-12-03 18:00:06', error: '', trigger: 'schedule' },
  { id: 9012, type: 'task.switch:1', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-03 00:00:00', started_at: '2026-12-03 00:00:01', finished_at: '2026-12-03 00:00:08', error: '', trigger: 'schedule' },
  { id: 9011, type: 'task.check:4', status: 'partial', total: 1, done: 1, failed: 0, created_at: '2026-12-02 21:00:00', started_at: '2026-12-02 21:00:01', finished_at: '2026-12-02 21:00:07', error: '检测到 1 条 CNAME 指向异常', trigger: 'schedule' },
  { id: 9010, type: 'cdn.purge', status: 'success', total: 8, done: 8, failed: 0, created_at: '2026-12-02 18:40:00', started_at: '2026-12-02 18:40:02', finished_at: '2026-12-02 18:40:11', error: '', trigger: 'manual' },
  { id: 9009, type: 'expire.scan', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-02 06:00:00', started_at: '2026-12-02 06:00:02', finished_at: '2026-12-02 06:00:49', error: '', trigger: 'schedule' },
  { id: 9008, type: 'task.preheat:4', status: 'failed', total: 3, done: 1, failed: 2, created_at: '2026-12-02 10:00:00', started_at: '2026-12-02 10:00:02', finished_at: '2026-12-02 10:01:12', error: '源站返回 502', trigger: 'schedule',
    failures: [
      { target: 'https://static.example.com/app.js', reason: '源站返回 502' },
      { target: 'https://static.example.com/vendor.js', reason: '源站返回 502' },
    ] },
  { id: 9007, type: 'cert.orders.process', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-02 09:00:00', started_at: '2026-12-02 09:00:03', finished_at: '2026-12-02 09:04:12', error: '', trigger: 'event' },
  { id: 9006, type: 'task.optimize:3', status: 'success', total: 12, done: 12, failed: 0, created_at: '2026-12-02 04:30:00', started_at: '2026-12-02 04:30:02', finished_at: '2026-12-02 04:32:40', error: '', trigger: 'schedule' },
  { id: 9005, type: 'cdn.preheat', status: 'success', total: 48, done: 48, failed: 0, created_at: '2026-12-01 22:00:00', started_at: '2026-12-01 22:00:01', finished_at: '2026-12-01 22:01:36', error: '', trigger: 'manual' },
  { id: 9004, type: 'task.check:5', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-12-01 06:30:00', started_at: '2026-12-01 06:30:01', finished_at: '2026-12-01 06:30:05', error: '', trigger: 'schedule' },
  { id: 9003, type: 'cert.deploy.process', status: 'success', total: 3, done: 3, failed: 0, created_at: '2026-12-01 09:12:00', started_at: '2026-12-01 09:12:02', finished_at: '2026-12-01 09:12:41', error: '', trigger: 'event' },
  { id: 9002, type: 'dmonitor.run:12', status: 'failed', total: 1, done: 0, failed: 1, created_at: '2026-11-30 18:00:00', started_at: '2026-11-30 18:00:01', finished_at: '2026-11-30 18:00:31', error: '请求超时（30s）', trigger: 'schedule',
    failures: [{ target: 'https://api.example.com/health', reason: '请求超时（30s）' }] },
  { id: 9001, type: 'task.switch:3', status: 'success', total: 1, done: 1, failed: 0, created_at: '2026-11-30 09:00:00', started_at: '2026-11-30 09:00:01', finished_at: '2026-11-30 09:00:05', error: '', trigger: 'schedule' },
];

// 调度策略（ScheduleList）
const SCHEDULE_TASKS = [
  { id: 1, did: 105, domain: 'shop-example.cn', rr: 'shop', recordid: 'r401', type: 1, cycle: 0, switchdate: '', switchtime: '00:00', switchtype: 1, value: '', line: '', recordinfo: '{"Value":"203.0.113.40","Line":"默认","TTL":120}', active: 1, updatetimestr: '2026-12-06 23:04:17', nexttimestr: '2026-12-07 00:00:00', remark: '大促前切到备用集群', cycletxt: '每天 00:00' },
  { id: 2, did: 102, domain: 'api.example.com', rr: 'api', recordid: 'r101', type: 0, cycle: 0, switchdate: '', switchtime: '2026-12-20 02:00', switchtype: 0, value: '203.0.113.35', line: '', recordinfo: '{"Value":"203.0.113.31","Line":"默认","TTL":300}', active: 1, updatetimestr: '2026-12-05 14:20:11', nexttimestr: '2026-12-20 02:00:00', remark: '灰度切换到新网关', cycletxt: '单次执行' },
  { id: 3, did: 106, domain: 'blog.example.net', rr: '@', recordid: 'r501', type: 1, cycle: 1, switchdate: '6', switchtime: '09:00', switchtype: 1, value: '', line: '', recordinfo: '{"Value":"198.51.100.120","Line":"默认","TTL":600}', active: 0, updatetimestr: '2026-11-26 09:00:03', nexttimestr: '', remark: '机房迁移（已暂停）', cycletxt: '每周六 09:00' },
  { id: 4, did: 103, domain: 'cdn-static.com', rr: '@', recordid: 'r201', type: 1, cycle: 0, switchdate: '', switchtime: '02:00', switchtype: 2, value: '', line: '', recordinfo: '{"Value":"cdn-static.com.w.cdngslb.com.","Line":"默认","TTL":600}', active: 1, updatetimestr: '2026-12-01 02:00:07', nexttimestr: '2026-12-03 02:00:00', remark: '', cycletxt: '每天 02:00' },
  { id: 5, did: 101, domain: 'example.com', rr: 'www', recordid: 'r2', type: 1, cycle: 1, switchdate: '1', switchtime: '09:00', switchtype: 1, value: '', line: '', recordinfo: '{"Value":"example.com.","Line":"默认","TTL":600}', active: 1, updatetimestr: '2026-11-30 09:00:04', nexttimestr: '2026-12-07 09:00:00', remark: '每周一早高峰前切回主集群', cycletxt: '每周一 09:00' },
];

// 定时变更（SchedulePlan）：旧版 /schedule-tasks 的列表只告诉你「修改」，不告诉你「改成什么」。
// 这里保留当前值 previous，并在前端算出未来 5 次执行与同记录冲突。
const SCHEDULE_PLANS: any[] = [
  {
    id: 1, rr: 'shop', domain: 'shop-example.cn', fqdn: 'shop.shop-example.cn', recordId: 'r401', recordType: 'A', line: '默认', ttl: 120,
    before: '203.0.113.40', action: 'modify', after: '203.0.113.55', pattern: 'daily', time: '00:00',
    active: true, by: 'ops', lastMinAgo: 1440, lastResult: 'ok', lastNote: '已从 :40 切到 :55', remark: '大促前切到备用集群',
  },
  {
    id: 2, rr: 'api', domain: 'api.example.com', fqdn: 'api.example.com', recordId: 'r101', recordType: 'A', line: '默认', ttl: 300,
    before: '203.0.113.31', action: 'modify', after: '203.0.113.35', pattern: 'once', time: '02:00', atMin: 16200,
    active: true, by: 'dev', lastMinAgo: null, lastResult: null, remark: '灰度切换到新网关',
  },
  {
    id: 3, rr: '@', domain: 'blog.example.net', fqdn: 'blog.example.net', recordId: 'r501', recordType: 'A', line: '默认', ttl: 600,
    before: '198.51.100.120', action: 'modify', after: '198.51.100.140', pattern: 'weekly', weekday: 6, time: '09:00',
    active: false, by: 'ops', lastMinAgo: 12380, lastResult: 'ok', lastNote: '周六例行切换', remark: '机房迁移，等业务确认后再开',
  },
  {
    id: 4, rr: '@', domain: 'cdn-static.com', fqdn: 'cdn-static.com', recordId: 'r201', recordType: 'CNAME', line: '默认', ttl: 600,
    before: 'cdn-static.com.w.cdngslb.com.', action: 'modify', after: 'cdn-static.com.w.kunlunsl.com.', pattern: 'daily', time: '02:00',
    active: true, by: 'ops', lastMinAgo: 1005, lastResult: 'failed', lastNote: '服务商接口返回 403，已重试 2 次', remark: '切换 CDN 厂商',
  },
  {
    id: 5, rr: 'www', domain: 'example.com', fqdn: 'www.example.com', recordId: 'r2', recordType: 'CNAME', line: '默认', ttl: 600,
    before: 'example.com.', action: 'modify', after: 'example.com.', pattern: 'weekly', weekday: 1, time: '09:00',
    active: true, by: 'admin', lastMinAgo: 2900, lastResult: 'ok', lastNote: '值没有变化，实际是空跑', remark: '每周一早高峰前切回主集群',
  },
  {
    id: 6, rr: '@', domain: 'img-cdn.com', fqdn: 'img-cdn.com', recordId: 'r301', recordType: 'CNAME', line: '默认', ttl: 600,
    before: 'img-cdn.com.w.cdngslb.com.', action: 'enable', after: null, pattern: 'daily', time: '06:00',
    active: true, by: 'ops', lastMinAgo: 720, lastResult: 'skipped', lastNote: '记录本来就是启用状态', remark: '维护窗口结束后恢复解析',
  },
  {
    id: 7, rr: 'pay', domain: 'pay.example.com', fqdn: 'pay.example.com', recordId: 'r102', recordType: 'A', line: '默认', ttl: 60,
    before: '203.0.113.51', action: 'modify', after: '203.0.113.60', pattern: 'once', time: '01:00', atMin: 4800,
    active: true, by: 'admin', lastMinAgo: null, lastResult: null, remark: '支付网关迁移',
  },
  {
    id: 8, rr: '@', domain: 'legacy-oa.example.cn', fqdn: 'legacy-oa.example.cn', recordId: 'r601', recordType: 'A', line: '默认', ttl: 300,
    before: '198.51.100.77', action: 'delete', after: null, pattern: 'once', time: '23:00', atMin: 33000,
    active: false, by: 'admin', lastMinAgo: null, lastResult: null, recordMissing: true, remark: '旧系统下线，等业务确认',
  },
  {
    id: 9, rr: 'shop', domain: 'shop-example.cn', fqdn: 'shop.shop-example.cn', recordId: 'r401', recordType: 'A', line: '默认', ttl: 120,
    before: '203.0.113.40', action: 'modify', after: '203.0.113.56', pattern: 'daily', time: '00:00',
    active: true, by: 'dev', lastMinAgo: 1440, lastResult: 'failed', lastNote: '执行时记录已被人工修改，本次跳过', remark: 'B 方案，忘记关了',
  },
];

const SCHEDULE_RUNS: any[] = [
  { id: 701, planId: 1, fqdn: 'shop.shop-example.cn', action: 'modify', atMinAgo: 326, result: 'ok', note: '203.0.113.40 → 203.0.113.55' },
  { id: 700, planId: 9, fqdn: 'shop.shop-example.cn', action: 'modify', atMinAgo: 340, result: 'failed', note: '记录值已被人工修改，跳过本次执行' },
  { id: 699, planId: 4, fqdn: 'cdn-static.com', action: 'modify', atMinAgo: 1005, result: 'failed', note: '服务商接口返回 403（AccessDenied）' },
  { id: 698, planId: 6, fqdn: 'img-cdn.com', action: 'enable', atMinAgo: 1462, result: 'skipped', note: '记录本来就是启用状态' },
  { id: 697, planId: 1, fqdn: 'shop.shop-example.cn', action: 'modify', atMinAgo: 1770, result: 'ok', note: '203.0.113.40 → 203.0.113.55' },
  { id: 696, planId: 5, fqdn: 'www.example.com', action: 'modify', atMinAgo: 2900, result: 'ok', note: 'example.com. → example.com.（无变化）' },
  { id: 695, planId: 1, fqdn: 'shop.shop-example.cn', action: 'modify', atMinAgo: 4650, result: 'ok', note: '203.0.113.40 → 203.0.113.55' },
  { id: 694, planId: 3, fqdn: 'blog.example.net', action: 'modify', atMinAgo: 8180, result: 'ok', note: '198.51.100.120 → 198.51.100.140' },
];

const SCHEDULE_RECORDS = [
  { fqdn: 'shop.shop-example.cn', rr: 'shop', domain: 'shop-example.cn', type: 'A', value: '203.0.113.40', line: '默认', ttl: 120 },
  { fqdn: 'api.example.com', rr: 'api', domain: 'api.example.com', type: 'A', value: '203.0.113.31', line: '默认', ttl: 300 },
  { fqdn: 'www.example.com', rr: 'www', domain: 'example.com', type: 'CNAME', value: 'example.com.', line: '默认', ttl: 600 },
  { fqdn: 'img-cdn.com', rr: '@', domain: 'img-cdn.com', type: 'CNAME', value: 'img-cdn.com.w.cdngslb.com.', line: '默认', ttl: 600 },
  { fqdn: 'pay.example.com', rr: 'pay', domain: 'pay.example.com', type: 'A', value: '203.0.113.51', line: '默认', ttl: 60 },
  { fqdn: 'cdn-static.com', rr: '@', domain: 'cdn-static.com', type: 'CNAME', value: 'cdn-static.com.w.cdngslb.com.', line: '默认', ttl: 600 },
  { fqdn: 'blog.example.net', rr: '@', domain: 'blog.example.net', type: 'A', value: '198.51.100.120', line: '默认', ttl: 600 },
];

function buildScheduleOverview() {
  return {
    plans: SCHEDULE_PLANS.slice(),
    runs: SCHEDULE_RUNS.slice().sort((a, b) => a.atMinAgo - b.atMinAgo),
    records: SCHEDULE_RECORDS.slice(),
    kpi: { runs7d: 14, failed7d: 2 },
  };
}

/* ---------------- 优选 IP（Prefer IP）：任务 / 数据源 / 候选记录 ---------------- */

// 24 个小时点，围绕 base 抖动；drift 是「最后一小时比第一小时高多少」
function preferTrend(seed: number, base: number, drift = 0): number[] {
  return Array.from({ length: 24 }, (_, i) => {
    const w = Math.sin((i + seed) * 1.7) * 0.06 + Math.cos((i + seed * 0.7) * 1.1) * 0.04;
    return Math.round(base * (1 + w) + drift * (i / 23));
  });
}

const ip = (v: string, ms: number, loss = 0) => ({ ip: v, ms, loss });

const PREFER_TASKS: any[] = [
  {
    id: 1,
    rr: '@',
    domain: 'cdn-static.com',
    provider: 'cloudflare',
    mode: 'tri',
    iptype: 'v4',
    perLine: 2,
    ttl: 60,
    cycleMin: 360,
    active: true,
    lastMinAgo: 42,
    failCount: 0,
    recordState: 'ok',
    source: 'wetest',
    remark: '静态资源主线路',
    lines: [
      { key: 'telecom', ips: [ip('104.16.132.229', 28), ip('104.16.133.229', 31)], prev: ['172.64.147.1', '104.16.133.229'], changedMinAgo: 42 },
      { key: 'unicom', ips: [ip('104.16.132.229', 30), ip('104.16.134.229', 33)], prev: ['104.16.132.229', '104.16.134.229'], changedMinAgo: 402 },
      { key: 'mobile', ips: [ip('104.16.133.229', 35), ip('104.16.135.229', 38)], prev: ['104.16.133.229', '172.64.149.1'], changedMinAgo: 42 },
    ],
    history: [
      { atMinAgo: 42, result: 'ok', changed: 2, note: '电信换掉 1 个（172.64.147.1 从 26ms 掉到 142ms）' },
      { atMinAgo: 402, result: 'ok', changed: 1 },
      { atMinAgo: 762, result: 'ok', changed: 0 },
      { atMinAgo: 1122, result: 'ok', changed: 2 },
      { atMinAgo: 1482, result: 'failed', changed: 0, note: '接口超时，保留上一轮 IP' },
      { atMinAgo: 1842, result: 'ok', changed: 1 },
    ],
    trend: preferTrend(1, 32, 2),
  },
  {
    id: 2,
    rr: '@',
    domain: 'img-cdn.com',
    provider: 'cloudflare',
    mode: 'tri',
    iptype: 'both',
    perLine: 2,
    ttl: 60,
    cycleMin: 720,
    active: true,
    lastMinAgo: 186,
    failCount: 0,
    recordState: 'ok',
    source: 'wetest',
    remark: '图片加速（含 IPv6）',
    lines: [
      { key: 'telecom', ips: [ip('104.16.132.229', 29), ip('104.16.136.229', 32)], prev: ['104.16.132.229', '104.16.136.229'], changedMinAgo: 186 },
      { key: 'unicom', ips: [ip('104.16.132.229', 31), ip('104.16.134.229', 34)], prev: ['104.16.132.229', '104.16.134.229'], changedMinAgo: 906 },
      { key: 'mobile', ips: [ip('104.16.142.1', 178), ip('104.16.143.1', 181)], prev: ['104.16.140.1', '104.16.141.1'], changedMinAgo: 186 },
    ],
    history: [
      { atMinAgo: 186, result: 'ok', changed: 2, note: '移动换掉 2 个，但新 IP 延迟更高（42ms → 178ms）' },
      { atMinAgo: 906, result: 'ok', changed: 2 },
      { atMinAgo: 1626, result: 'ok', changed: 0 },
      { atMinAgo: 2346, result: 'ok', changed: 1 },
      { atMinAgo: 3066, result: 'ok', changed: 2 },
    ],
    trend: preferTrend(2, 34, 22),
  },
  {
    id: 3,
    rr: 'shop',
    domain: 'shop-example.cn',
    provider: 'edgeone',
    mode: 'default',
    iptype: 'v4',
    perLine: 2,
    ttl: 30,
    cycleMin: 360,
    active: false,
    lastMinAgo: 17280,
    failCount: 0,
    recordState: 'stale',
    source: 'wetest',
    remark: '大促前暂停',
    lines: [
      { key: 'default', ips: [ip('43.175.12.88', 44), ip('43.175.12.91', 47)], prev: ['43.175.12.88', '43.175.12.91'], changedMinAgo: 18720 },
      { key: 'unicom', ips: [ip('43.175.12.88', 49), ip('43.175.12.93', 53)], prev: ['43.175.12.88', '43.175.12.93'], changedMinAgo: 18720 },
      { key: 'mobile', ips: [ip('43.175.12.91', 52), ip('43.175.12.95', 58)], prev: ['43.175.12.91', '43.175.12.95'], changedMinAgo: 18720 },
    ],
    history: [
      { atMinAgo: 17280, result: 'ok', changed: 0, note: '任务被暂停' },
      { atMinAgo: 17640, result: 'ok', changed: 1 },
      { atMinAgo: 18000, result: 'ok', changed: 0 },
    ],
    trend: preferTrend(3, 50, -4),
  },
  {
    id: 4,
    rr: '@',
    domain: 'edge-assets.example.com',
    provider: 'cloudfront',
    mode: 'tri',
    iptype: 'v4',
    perLine: 2,
    ttl: 60,
    cycleMin: 360,
    active: true,
    lastMinAgo: 372,
    failCount: 3,
    recordState: 'stale',
    source: 'wetest',
    remark: '',
    errmsg: 'CloudFront API 返回 403：AccessKey 无权调用 ListDistributions',
    errHint: '到「部署账户」重新授权，或确认这个 AccessKey 是否已被轮换',
    lines: [
      { key: 'telecom', ips: [ip('13.35.88.12', 62), ip('13.35.88.19', 68)], prev: ['13.35.88.12', '13.35.88.19'], changedMinAgo: 372 },
      { key: 'unicom', ips: [ip('13.35.88.12', 66), ip('13.35.88.24', 71)], prev: ['13.35.88.12', '13.35.88.24'], changedMinAgo: 372 },
      { key: 'mobile', ips: [ip('13.35.88.19', 69), ip('13.35.88.31', 74)], prev: ['13.35.88.19', '13.35.88.31'], changedMinAgo: 372 },
    ],
    history: [
      { atMinAgo: 12, result: 'failed', changed: 0, note: '403 AccessKey 无权调用 ListDistributions' },
      { atMinAgo: 372, result: 'failed', changed: 0, note: '403 AccessKey 无权调用 ListDistributions' },
      { atMinAgo: 732, result: 'failed', changed: 0, note: '403 AccessKey 无权调用 ListDistributions' },
      { atMinAgo: 1092, result: 'ok', changed: 1 },
      { atMinAgo: 1452, result: 'ok', changed: 0 },
    ],
    trend: preferTrend(4, 64, 8),
  },
  {
    id: 5,
    rr: 'api',
    domain: 'example.com',
    provider: 'cloudflare',
    mode: 'tri',
    iptype: 'v4',
    perLine: 1,
    ttl: 30,
    cycleMin: 60,
    active: true,
    lastMinAgo: 18,
    failCount: 0,
    recordState: 'ok',
    source: 'wetest',
    remark: '接口域名，延迟敏感',
    lines: [
      { key: 'telecom', ips: [ip('104.16.132.229', 26)], prev: ['104.16.136.229'], changedMinAgo: 18 },
      { key: 'unicom', ips: [ip('104.16.132.229', 29)], prev: ['104.16.132.229'], changedMinAgo: 78 },
      { key: 'mobile', ips: [ip('104.16.133.229', 33)], prev: ['104.16.137.229'], changedMinAgo: 18 },
    ],
    history: [
      { atMinAgo: 18, result: 'ok', changed: 2 },
      { atMinAgo: 78, result: 'ok', changed: 1 },
      { atMinAgo: 138, result: 'ok', changed: 0 },
      { atMinAgo: 198, result: 'ok', changed: 2 },
    ],
    trend: preferTrend(5, 30, 1),
  },
  {
    id: 6,
    rr: 'promo-2026',
    domain: 'example.com',
    provider: 'cloudflare',
    mode: 'default',
    iptype: 'v4',
    perLine: 2,
    ttl: 60,
    cycleMin: 240,
    active: true,
    lastMinAgo: 96,
    failCount: 0,
    recordState: 'ok',
    source: 'hostmonit',
    remark: '大促活动页',
    lines: [
      { key: 'default', ips: [ip('104.16.132.229', 27), ip('104.16.133.229', 29)], prev: ['104.16.132.229', '172.64.150.1'], changedMinAgo: 96 },
      { key: 'unicom', ips: [ip('104.16.132.229', 33), ip('104.16.134.229', 36)], prev: ['104.16.132.229', '104.16.134.229'], changedMinAgo: 576 },
      { key: 'mobile', ips: [ip('104.16.133.229', 41), ip('104.16.135.229', 44)], prev: ['104.16.133.229', '104.16.135.229'], changedMinAgo: 336 },
    ],
    history: [
      { atMinAgo: 96, result: 'ok', changed: 1 },
      { atMinAgo: 336, result: 'ok', changed: 0 },
      { atMinAgo: 576, result: 'ok', changed: 2 },
      { atMinAgo: 816, result: 'ok', changed: 0 },
    ],
    trend: preferTrend(6, 36, 3),
  },
  {
    id: 7,
    rr: '@',
    domain: 'legacy-oa.example.cn',
    provider: 'cloudflare',
    mode: 'tri',
    iptype: 'v4',
    perLine: 2,
    ttl: 60,
    cycleMin: 360,
    active: true,
    lastMinAgo: 2880,
    failCount: 5,
    recordState: 'empty',
    source: 'wetest',
    remark: '',
    errmsg: '写入失败：记录 legacy-oa.example.cn 不存在（可能被手动删除）',
    errHint: '到「域名」里重建这条 A 记录，再点「立即执行」；任务会在下一轮自动写入',
    lines: [
      { key: 'telecom', ips: [], prev: ['104.16.138.1', '104.16.139.1'], changedMinAgo: null },
      { key: 'unicom', ips: [], prev: ['104.16.138.1', '104.16.140.1'], changedMinAgo: null },
      { key: 'mobile', ips: [], prev: ['104.16.139.1', '104.16.141.1'], changedMinAgo: null },
    ],
    history: [
      { atMinAgo: 12, result: 'failed', changed: 0, note: '记录不存在' },
      { atMinAgo: 372, result: 'failed', changed: 0, note: '记录不存在' },
      { atMinAgo: 732, result: 'failed', changed: 0, note: '记录不存在' },
      { atMinAgo: 1092, result: 'failed', changed: 0, note: '记录不存在' },
      { atMinAgo: 1452, result: 'failed', changed: 0, note: '记录不存在' },
      { atMinAgo: 1812, result: 'ok', changed: 1 },
    ],
    trend: [],
  },
];

const PREFER_SOURCES: any[] = [
  {
    key: 'wetest',
    name: 'wetest.vip',
    quotaLabel: '按积分计费',
    left: 1240,
    unit: '积分',
    costPerRun: 8,
    note: '一次调用 8 分；失败不扣分',
  },
  {
    key: 'hostmonit',
    name: 'HostMonit',
    quotaLabel: '60 次/小时',
    left: null,
    unit: '次',
    costPerRun: 1,
    note: '免费但限频，超了会返回 429',
  },
  {
    key: 'xingpingcn',
    name: 'xingpingcn.top',
    quotaLabel: '免费不限量',
    left: null,
    unit: '次',
    costPerRun: 0,
    note: '只支持 CloudFlare，且不支持 IPv6',
  },
];

/* ---------------- MCP 接入：工具清单 / 客户端 / 只读模式 ---------------- */

// 工具的参数与返回都写「真实会传什么」，而不是一句「见文档」
const MCP_TOOLS: any[] = [
  {
    name: 'list_domains',
    label: '列出域名',
    group: 'dns',
    kind: 'read',
    desc: '按关键词翻页列出账号下的域名，带解析服务商与记录数。',
    scope: 'domains:read',
    params: [
      { name: 'kw', type: 'string', required: false, desc: '按域名或备注模糊匹配' },
      { name: 'page', type: 'number', required: false, desc: '页码，默认 1' },
    ],
    returns: '{ list: [{ id, name, provider, records, status }], total }',
    example: '帮我看看账号里有哪些域名，最近没改过的排前面',
    calls24h: 12,
    lastMinAgo: 9,
  },
  {
    name: 'list_records',
    label: '列出解析记录',
    group: 'dns',
    kind: 'read',
    desc: '列出一个域名下的全部记录，可以按类型和线路过滤。',
    scope: 'domains:read',
    params: [
      { name: 'domain', type: 'string', required: true, desc: '主域名，例如 example.com' },
      { name: 'type', type: 'string', required: false, desc: 'A / AAAA / CNAME / TXT …' },
    ],
    returns: '{ list: [{ id, name, type, value, line, ttl, status }] }',
    example: '把 example.com 的 A 记录都列出来，标一下哪些是灰云',
    calls24h: 28,
    lastMinAgo: 2,
  },
  {
    name: 'get_record',
    label: '查单条记录',
    group: 'dns',
    kind: 'read',
    desc: '按记录 ID 取一条记录的全部字段，含最近修改人与时间。',
    scope: 'domains:read',
    params: [{ name: 'record_id', type: 'string', required: true, desc: '记录 ID' }],
    returns: '{ id, name, type, value, line, ttl, updatedBy, updatedAt }',
    example: '这条记录的 TTL 是多少，上次是谁改的',
    calls24h: 6,
    lastMinAgo: 26,
  },
  {
    name: 'create_record',
    label: '新建解析记录',
    group: 'dns',
    kind: 'write',
    desc: '在指定域名下新增一条记录。同名同类型同线路已存在时会失败，不会覆盖。',
    scope: 'records:write',
    params: [
      { name: 'domain', type: 'string', required: true, desc: '主域名' },
      { name: 'name', type: 'string', required: true, desc: '主机记录，@ 表示根' },
      { name: 'type', type: 'string', required: true, desc: '记录类型' },
      { name: 'value', type: 'string', required: true, desc: '记录值' },
      { name: 'ttl', type: 'number', required: false, desc: '默认 600 秒' },
      { name: 'line', type: 'string', required: false, desc: '线路，默认走默认线路' },
    ],
    returns: '{ id, name, type, value }',
    example: '给 test.example.com 加一条 A 记录指向 203.0.113.9',
    calls24h: 2,
    lastMinAgo: 41,
  },
  {
    name: 'update_record',
    label: '修改记录值',
    group: 'dns',
    kind: 'write',
    desc: '改一条记录的值或 TTL。改之前会比对当前值，值已被别人改过会拒绝。',
    scope: 'records:write',
    params: [
      { name: 'record_id', type: 'string', required: true, desc: '记录 ID' },
      { name: 'value', type: 'string', required: true, desc: '新的记录值' },
      { name: 'ttl', type: 'number', required: false, desc: '不传则保持原值' },
    ],
    returns: '{ id, before, after }',
    example: '把 cdn-static.com 的 A 记录换成 104.16.132.230',
    calls24h: 3,
    lastMinAgo: 15,
  },
  {
    name: 'delete_record',
    label: '删除记录',
    group: 'dns',
    kind: 'danger',
    desc: '删除一条记录。不可恢复，但会写进审计并保留删除前的值。',
    scope: 'records:write',
    params: [{ name: 'record_id', type: 'string', required: true, desc: '记录 ID' }],
    returns: '{ id, deleted: true }',
    example: '把刚才那条测试记录删掉',
    calls24h: 0,
    lastMinAgo: null,
  },
  {
    name: 'check_propagation',
    label: '查解析生效',
    group: 'dns',
    kind: 'read',
    desc: '从四条线路各问一次，返回解析到的值、耗时和是否一致。',
    scope: 'domains:read',
    params: [
      { name: 'fqdn', type: 'string', required: true, desc: '完整域名' },
      { name: 'type', type: 'string', required: false, desc: '默认 A' },
    ],
    returns: '{ lines: [{ line, value, ms, match }], consistent }',
    example: 'www.example.com 现在各地解析一致吗',
    calls24h: 4,
    lastMinAgo: 58,
  },
  {
    name: 'list_certificates',
    label: '列出证书',
    group: 'cert',
    kind: 'read',
    desc: '列出证书及到期天数，可按状态过滤出快过期的。',
    scope: 'certs:read',
    params: [{ name: 'expiringIn', type: 'number', required: false, desc: '只看 N 天内到期的' }],
    returns: '{ list: [{ id, domain, issuer, expireAt, daysLeft, status }] }',
    example: '哪些证书一个月内到期',
    calls24h: 5,
    lastMinAgo: 34,
  },
  {
    name: 'issue_certificate',
    label: '申请证书',
    group: 'cert',
    kind: 'write',
    desc: '为域名申请一张 DV 证书，走 DNS 验证，失败会返回需要补的 TXT 记录。',
    scope: 'certs:write',
    params: [
      { name: 'domain', type: 'string', required: true, desc: '要签发的域名' },
      { name: 'type', type: 'string', required: false, desc: '默认 DV，可选 OV' },
    ],
    returns: '{ orderId, status, challenge }',
    example: '给 shop-example.cn 申请一张证书',
    calls24h: 0,
    lastMinAgo: null,
  },
  {
    name: 'deploy_certificate',
    label: '部署证书',
    group: 'cert',
    kind: 'write',
    desc: '把已签发的证书推到 CDN 或指定服务器。目标必须已在部署账户里配好。',
    scope: 'certs:write',
    params: [
      { name: 'cert_id', type: 'string', required: true, desc: '证书 ID' },
      { name: 'target', type: 'string', required: true, desc: '部署目标，例如 cloudflare' },
    ],
    returns: '{ certId, target, status, deployedAt }',
    example: '把刚签好的证书推到 CloudFlare',
    calls24h: 0,
    lastMinAgo: null,
  },
  {
    name: 'list_sites',
    label: '列出站点',
    group: 'edge',
    kind: 'read',
    desc: '列出已接入边缘加速的站点，带服务商、回源地址和缓存命中率。',
    scope: 'domains:read',
    params: [{ name: 'provider', type: 'string', required: false, desc: '按服务商过滤' }],
    returns: '{ list: [{ id, domain, provider, origin, hitRate }] }',
    example: '现在有哪几个站点接在 CloudFlare 上',
    calls24h: 3,
    lastMinAgo: 51,
  },
  {
    name: 'purge_cache',
    label: '刷新缓存',
    group: 'edge',
    kind: 'write',
    desc: '按 URL、目录或整站刷新。整站刷新必须传 reason，会写进审计。',
    scope: 'edge:write',
    params: [
      { name: 'site', type: 'string', required: true, desc: '站点域名' },
      { name: 'targets', type: 'string[]', required: true, desc: 'URL 列表；整站传 ["*"]' },
      { name: 'reason', type: 'string', required: false, desc: '整站刷新时必填，至少 6 个字' },
    ],
    returns: '{ taskId, count, status }',
    example: '把 shop-example.cn 的 /sale 目录刷一下',
    calls24h: 0,
    lastMinAgo: null,
  },
  {
    name: 'list_alerts',
    label: '列出告警',
    group: 'ops',
    kind: 'read',
    desc: '列出当前未恢复的告警，按严重度和持续时长排序。',
    scope: 'ops:read',
    params: [{ name: 'severity', type: 'string', required: false, desc: 'P1 / P2 / P3' }],
    returns: '{ list: [{ id, title, severity, since, acked }] }',
    example: '现在有哪些 P1 告警还没人认领',
    calls24h: 8,
    lastMinAgo: 6,
  },
  {
    name: 'get_health',
    label: '查整体健康',
    group: 'ops',
    kind: 'read',
    desc: '返回健康分、各分项扣分原因和当前最该处理的一件事。',
    scope: 'ops:read',
    params: [],
    returns: '{ score, deductions: [{ reason, points }], topAction }',
    example: '系统现在健康吗，有没有要处理的',
    calls24h: 11,
    lastMinAgo: 3,
  },
  {
    name: 'list_tasks',
    label: '列出定时任务',
    group: 'ops',
    kind: 'read',
    desc: '列出定时变更与解析检测任务，带下次执行时间和上次结果。',
    scope: 'ops:read',
    params: [{ name: 'active', type: 'boolean', required: false, desc: '只看启用中的' }],
    returns: '{ list: [{ id, name, nextRunAt, lastResult }] }',
    example: '今晚会跑哪些定时任务',
    calls24h: 4,
    lastMinAgo: 22,
  },
];

const MCP_CLIENTS: any[] = [
  {
    id: 1,
    name: 'Claude Desktop',
    kind: 'claude',
    tokenPrefix: 'dk_live_5d03',
    tokenName: 'MCP · Claude Desktop',
    scopes: ['domains:read', 'records:write'],
    status: 'online',
    lastMinAgo: 5,
    calls24h: 62,
    fails24h: 0,
    ua: 'mcp/0.9 (claude-desktop; macOS 14.6)',
  },
  {
    id: 2,
    name: 'Cursor',
    kind: 'cursor',
    tokenPrefix: 'dk_live_a17c',
    tokenName: 'MCP · Cursor',
    scopes: ['domains:read'],
    status: 'idle',
    lastMinAgo: 128,
    calls24h: 18,
    fails24h: 0,
    ua: 'mcp/0.9 (cursor; darwin arm64)',
  },
  {
    id: 3,
    name: '自建脚本',
    kind: 'custom',
    tokenPrefix: 'dk_live_9f2e',
    tokenName: 'MCP · 巡检脚本',
    scopes: ['certs:read'],
    status: 'error',
    lastMinAgo: 186,
    calls24h: 6,
    fails24h: 6,
    ua: 'python-requests/2.31.0',
    deniedTool: 'deploy_certificate',
  },
];

let MCP_READONLY = false;

const MCP_SCOPE_MAP: Record<string, string> = {
  'domains:read': 'dns:read',
  'records:write': 'dns:write',
  'certs:read': 'cert:read',
  'certs:write': 'cert:write',
  'edge:write': 'cdn:write',
  'ops:read': 'monitor:read',
};

function mapMcpScopes(list: string[]): string[] {
  return list.map((x) => MCP_SCOPE_MAP[x] || x);
}

function buildMcpOverview() {
  const tools = MCP_TOOLS.map((t: any) => ({
    ...t,
    scope: MCP_SCOPE_MAP[t.scope] || t.scope,
    example: '',
    params: t.params.map((p: any) => ({ ...p })),
  }));
  const clients = MCP_CLIENTS.map((c: any) => ({
    ...c,
    scopes: mapMcpScopes(c.scopes).filter((x) => !x.startsWith('mcp')),
  }));
  const calls24h = clients.reduce((n: number, c: any) => n + c.calls24h, 0);
  const fails24h = clients.reduce((n: number, c: any) => n + c.fails24h, 0);
  return {
    endpoint: 'https://dns.example.com/mcp',
    readonly: MCP_READONLY,
    tools,
    clients,
    kpi: { calls24h, fails24h, avgMs: 142 },
  };
}

const PREFER_CANDIDATES: any[] = [
  {
    fqdn: 'static.example.com',
    rr: 'static',
    domain: 'example.com',
    provider: 'cloudflare',
    note: '已经 CNAME 到 CF for SaaS，但记录里还是固定的旧 IP',
  },
  {
    fqdn: 'pay.example.com',
    rr: 'pay',
    domain: 'example.com',
    provider: 'cloudflare',
    note: '支付域名，延迟敏感；当前是单 IP，没有冗余',
  },
  {
    fqdn: 'h5.example.com',
    rr: 'h5',
    domain: 'example.com',
    provider: 'cloudflare',
    note: '访问量在涨，但一直在用默认线路，没有分运营商',
  },
];

function buildPreferOverview() {
  const tasks = PREFER_TASKS.map((t: any) => ({
    ...t,
    lines: t.lines.map((l: any) => ({ ...l, ips: l.ips.map((x: any) => ({ ...x })), prev: l.prev.slice() })),
    history: t.history.map((h: any) => ({ ...h })),
    trend: t.trend.slice(),
  }));
  const active = tasks.filter((t: any) => t.active);
  const all = active.flatMap((t: any) => t.lines.flatMap((l: any) => l.ips));
  const avgMs = all.length ? Math.round(all.reduce((s: number, x: any) => s + x.ms, 0) / all.length) : 0;
  // 按节奏算：周期 6 小时的就是 4 次，不依赖 mock 里只留了几条历史
  const updates24h = tasks.filter((t: any) => t.active).reduce((n: number, t: any) => n + Math.round(1440 / t.cycleMin), 0);
  const fails24h = tasks.reduce((n: number, t: any) => n + t.history.filter((h: any) => h.result === 'failed' && h.atMinAgo <= 1440).length, 0);
  return {
    tasks,
    sources: PREFER_SOURCES.map((s: any) => ({ ...s })),
    candidates: PREFER_CANDIDATES.slice(),
    kpi: { updates24h, fails24h, avgMs, avgMsPrev: 36 },
  };
}

// 优选 IP 任务（OptimizeList）
const OPTIMIZE_TASKS = [
  { id: 1, did: 103, rr: '@', domain: 'cdn-static.com', domain_name: 'cdn-static.com', cdn_type: 1, type: 0, ip_type: 'v4', recordnum: 12, ttl: 60, status: 1, active: 1, addtime: '2026-11-20 10:00:00', updatetime: '2026-12-06 18:00:12', cycle: 360, errmsg: '', nexttime: '2026-12-07 00:00:00', remark: '静态资源主线路' },
  { id: 2, did: 104, rr: '@', domain: 'img-cdn.com', domain_name: 'img-cdn.com', cdn_type: 1, type: 0, ip_type: 'v4,v6', recordnum: 8, ttl: 60, status: 1, active: 1, addtime: '2026-11-22 11:20:00', updatetime: '2026-12-06 16:30:40', cycle: 720, errmsg: '', nexttime: '2026-12-07 04:30:00', remark: '图片加速（含 IPv6）' },
  { id: 3, did: 105, rr: 'shop', domain: 'shop-example.cn', domain_name: 'shop-example.cn', cdn_type: 4, type: 1, ip_type: 'v4', recordnum: 20, ttl: 30, status: 1, active: 0, addtime: '2026-11-10 09:00:00', updatetime: '2026-11-24 10:00:00', cycle: 360, errmsg: '', nexttime: '', remark: '大促前暂停' },
  { id: 4, did: 112, rr: '@', domain: 'edge-assets.example.com', domain_name: 'edge-assets.example.com', cdn_type: 2, type: 0, ip_type: 'v4', recordnum: 6, ttl: 60, status: 2, active: 1, addtime: '2026-11-28 15:10:00', updatetime: '2026-12-06 12:00:00', cycle: 360, errmsg: 'CloudFront API 返回 403，请检查 AccessKey 权限', nexttime: '2026-12-06 18:00:00', remark: '' },
];

const OPT_SETTINGS = {
  optimize_ip_api: '0',
  optimize_ip_key: '**********',
  optimize_ip_proxy: '',
  optimize_ip_min: '30',
};

// DNS 检测任务（DnsCheckTask）：status 'ok' / 'not_found' / 'mismatch'
const DNS_CHECK_TASKS = [
  { id: 1, name: '主站解析', did: 101, domain_name: 'example.com', sub: null, types: 'A,CNAME', cycle: 'daily', interval_min: 0, run_time: '04:00', notice_email: 'ops@example.com', active: 1, last_run: '2026-12-06 04:00:12', next_run: '2026-12-07 04:00:00', last_status: 0, issue_count: 0 },
  { id: 2, name: 'API 网关', did: 101, domain_name: 'example.com', sub: 'api', types: 'A', cycle: 'interval', interval_min: 30, run_time: null, notice_email: '', active: 1, last_run: '2026-12-06 21:30:05', next_run: '2026-12-06 22:00:00', last_status: 1, issue_count: 2 },
  { id: 3, name: '静态资源', did: 103, domain_name: 'cdn-static.com', sub: null, types: '', cycle: 'daily', interval_min: 0, run_time: '02:00', notice_email: '', active: 0, last_run: null, next_run: null, last_status: 0, issue_count: 0 },
  { id: 4, name: '图片域名', did: 104, domain_name: 'img-cdn.com', sub: null, types: 'CNAME', cycle: 'interval', interval_min: 60, run_time: null, notice_email: 'ops@example.com', active: 1, last_run: '2026-12-06 18:00:03', next_run: '2026-12-06 19:00:00', last_status: 1, issue_count: 1 },
  { id: 5, name: '支付域名', did: 101, domain_name: 'example.com', sub: 'pay', types: 'A', cycle: 'daily', interval_min: 0, run_time: '06:30', notice_email: 'ops@example.com', active: 1, last_run: '2026-12-06 06:30:02', next_run: '2026-12-07 06:30:00', last_status: 0, issue_count: 0 },
];

// 观测 · 可用性（多线路拨测）：把同一条记录从四个出口各问一遍
const PROBE_LINES = [
  { key: 'telecom', label: '电信', region: '上海' },
  { key: 'unicom', label: '联通', region: '北京' },
  { key: 'mobile', label: '移动', region: '广州' },
  { key: 'oversea', label: '境外', region: '新加坡' },
];

// pattern: 四条线路的初始状态；alt: 不一致时解析到的值
const PROBE_DEFS = [
  { id: 1, name: '主站解析', fqdn: 'example.com', type: 'A', expect: '203.0.113.10', interval: '每天 04:00', active: 1, pattern: ['ok', 'ok', 'ok', 'ok'], base: 99.9, speed: 14 },
  { id: 2, name: 'API 网关', fqdn: 'api.example.com', type: 'A', expect: '203.0.113.24', interval: '每 30 分钟', active: 1, pattern: ['ok', 'ok', 'mismatch', 'ok'], alt: '203.0.113.99', base: 98.2, speed: 22 },
  { id: 3, name: '静态资源', fqdn: 'cdn-static.com', type: 'CNAME', expect: 'cdn-static.com.w.cdngslb.com', interval: '每天 02:00', active: 0, pattern: ['paused', 'paused', 'paused', 'paused'], base: 100, speed: 0 },
  { id: 4, name: '图片域名', fqdn: 'img-cdn.com', type: 'CNAME', expect: 'img-cdn.com.w.cdngslb.com', interval: '每小时', active: 1, pattern: ['ok', 'ok', 'ok', 'timeout'], base: 97.4, speed: 31 },
  { id: 5, name: '支付域名', fqdn: 'pay.example.com', type: 'A', expect: '203.0.113.51', interval: '每天 06:30', active: 1, pattern: ['ok', 'ok', 'ok', 'ok'], base: 99.6, speed: 18 },
  { id: 6, name: '大促活动页', fqdn: 'promo-2026.example.com', type: 'CNAME', expect: 'promo.w.kunlunsl.com', interval: '每 10 分钟', active: 1, pattern: ['ok', 'ok', 'mismatch', 'ok'], alt: 'promo.w.kunlunsl.cn', base: 96.8, speed: 26 },
  { id: 7, name: '政务门户', fqdn: 'gov-service.example.gov.cn', type: 'A', expect: '198.51.100.8', interval: '每 15 分钟', active: 1, pattern: ['timeout', 'ok', 'ok', 'ok'], base: 95.2, speed: 44 },
];

function probeHash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

let probeRev = 0;

const PROBE_SWITCHES: Record<number, any[]> = {
  2: [
    {
      atMinAgo: 1290,
      from: '203.0.113.24',
      to: '203.0.113.99',
      why: '主值被手工改成 :99，四条线路全部不一致',
      by: 'ops',
      backMinAgo: 1238,
      note: '确认是误改，已改回 :24',
    },
  ],
  4: [
    {
      atMinAgo: 196,
      from: 'img-cdn.com.w.cdngslb.com',
      to: 'img-cdn.com.w.cdngslb.cn',
      why: '境外线路 CNAME 超时 12 分钟，按策略切到备用',
      by: 'auto',
      backMinAgo: null,
      note: '备用线路正常，等厂商修复后切回',
    },
  ],
  7: [
    {
      atMinAgo: 2870,
      from: '198.51.100.8',
      to: '',
      why: '境外线路超时，但主值本身可达，未触发切换',
      by: 'auto',
      backMinAgo: null,
      note: '策略：只有主值不可达才切，单线路超时不切',
      noSwitch: true,
    },
  ],
};

function buildProbeTask(def: any) {
  const seed = probeHash(`${def.id}:${probeRev}`);
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pad = (n: number) => String(n).padStart(2, '0');
  const now = new Date();

  // 切到备用后，四条线路应该返回备用值而不是主值——否则页面上会出现
  // 「已切到备用」但线路仍显示主值的自相矛盾
  const openSwitch = (PROBE_SWITCHES[def.id] || [])
    .filter((x: any) => !x.noSwitch && x.backMinAgo == null)
    .slice(-1)[0];
  const effective = openSwitch && openSwitch.to ? openSwitch.to : def.expect;

  const lines = PROBE_LINES.map((ln, i) => {
    let st = def.pattern[i];
    // 拨测结果有轻微抖动：健康线路偶尔超时一次，异常线路偶尔恢复
    if (def.active && st === 'ok' && rnd() < 0.035) st = 'timeout';
    if (def.active && st === 'timeout' && rnd() < 0.12) st = 'ok';
    if (def.active && st === 'mismatch' && rnd() < 0.08) st = 'ok';
    const ms = st === 'ok' ? Math.round(def.speed * (0.7 + rnd() * 0.7)) : st === 'mismatch' ? Math.round(def.speed * (1.4 + rnd() * 1.1)) : st === 'timeout' ? 0 : 0;
    // 不一致时得给一个「确实不等于生效值」的值，否则切换后会显示成「拿到 X，期望 X」
    const altValue = def.alt && def.alt !== effective ? def.alt : '198.51.100.7';
    const value = st === 'ok' ? effective : st === 'mismatch' ? altValue : '';
    return {
      key: ln.key,
      label: ln.label,
      region: ln.region,
      status: st,
      value,
      ms,
      ttl: st === 'ok' || st === 'mismatch' ? (def.type === 'CNAME' ? 60 : 600) : 0,
    };
  });

  const active = def.active === 1;
  const bad = lines.filter((l: any) => l.status === 'mismatch' || l.status === 'timeout').length;
  const status = !active ? 'paused' : bad === 0 ? 'ok' : lines.some((l: any) => l.status === 'timeout') ? 'timeout' : 'mismatch';

  // 最近 24 次整体结果，末位与当前状态一致
  const history = Array.from({ length: 24 }, (_, i) => {
    const d = new Date(now.getTime() - (23 - i) * 3600_000);
    let st: string = 'ok';
    if (!active) st = 'paused';
    else if (i === 23) st = status;
    else if (rnd() < 0.055) st = rnd() < 0.35 ? 'timeout' : 'mismatch';
    return { t: `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`, status: st };
  });

  const lastRun = new Date(now.getTime() - Math.round(rnd() * 9) * 60_000);
  const nextRun = new Date(lastRun.getTime() + (def.interval.includes('30') ? 30 : def.interval.includes('10') ? 10 : def.interval.includes('15') ? 15 : 60) * 60_000);
  const ts = `${lastRun.getFullYear()}-${pad(lastRun.getMonth() + 1)}-${pad(lastRun.getDate())} ${pad(lastRun.getHours())}:${pad(lastRun.getMinutes())}:${pad(lastRun.getSeconds())}`;

  const uptime = active
    ? Number((def.base + (rnd() - 0.5) * 0.8).toFixed(1))
    : 100;

  // 备用值 + 切换记录：旧版只有「主值 / 备值」两个字段，看不出到底切过没有、
  // 什么时候切的、切回来没有。这三次是三种典型：改错值、真故障、策略没触发。
  const switchSeeds: Record<number, any[]> = PROBE_SWITCHES;

  return {
    id: def.id,
    name: def.name,
    fqdn: def.fqdn,
    type: def.type,
    expect: effective,
    // 切到备用后，主值就成了「切回去要去的地方」
    primary: def.expect,
    switched: !!openSwitch,
    backup: openSwitch
      ? def.expect
      : def.type === 'CNAME'
        ? `${String(def.expect).replace(/\.cn$/, '')}.cn`
        : '203.0.113.99',
    switches: switchSeeds[def.id] || [],
    interval: def.interval,
    active: def.active,
    status,
    lines,
    history,
    uptime,
    lastRun: ts,
    nextRun: `${nextRun.getFullYear()}-${pad(nextRun.getMonth() + 1)}-${pad(nextRun.getDate())} ${pad(nextRun.getHours())}:${pad(nextRun.getMinutes())}:00`,
    domainId: def.id <= 5 ? (def.id === 3 ? 103 : def.id === 4 ? 104 : 101) : def.id === 6 ? 109 : 110,
  };
}

function buildProbeOverview() {
  const tasks = PROBE_DEFS.map(buildProbeTask);
  const active = tasks.filter((t) => t.active);
  const allLines = active.flatMap((t) => t.lines);
  const okLines = allLines.filter((l: any) => l.status === 'ok').length;
  const badLines = allLines.length - okLines;
  const msList = active.flatMap((t) => t.lines.filter((l: any) => l.ms > 0).map((l: any) => l.ms));
  return {
    tasks,
    kpi: {
      // 可用率用时间维度（各任务近 24h 成功率）平均，瞬时一致率单独给
      uptime: Number((active.reduce((x, t) => x + t.uptime, 0) / (active.length || 1)).toFixed(1)),
      agreeRate: Number(((okLines / (allLines.length || 1)) * 100).toFixed(1)),
      abnormalLines: badLines,
      abnormalTasks: active.filter((t) => t.status !== 'ok').length,
      avgMs: Math.round(msList.reduce((x, y) => x + y, 0) / (msList.length || 1)),
      probes24h: active.length * 24,
      tasks: tasks.length,
      activeTasks: active.length,
      lastRun: tasks.filter((t) => t.active).map((t) => t.lastRun).sort().slice(-1)[0] || '',
    },
    lines: PROBE_LINES,
    // 切换记录拍平：一次「谁把解析改了」的排查，是从这张表开始的
    switches: tasks
      .flatMap((t) => t.switches.map((x: any) => ({ ...x, taskId: t.id, taskName: t.name, fqdn: t.fqdn })))
      .sort((a: any, b: any) => a.atMinAgo - b.atMinAgo),
    engine: {
      running: true,
      lastTickSecAgo: 12,
      tickSec: 30,
      queued: 3,
      p95Ms: 412,
      lines: 4,
      nodes: ['上海', '北京', '广州', '新加坡'],
    },
    meta: { tookMs: 412, cached: false },
  };
}

/* ---------------- 边缘任务（刷新 / 预热） ---------------- */
const EDGE_HOURLY_PURGE = [180, 140, 120, 110, 160, 240, 380, 520, 610, 540, 480, 430, 460, 520, 560, 510, 470, 430, 390, 340, 300, 280, 260, 240];
const EDGE_HOURLY_PREHEAT = [0, 0, 0, 0, 0, 180, 240, 0, 0, 120, 0, 0, 0, 240, 0, 0, 0, 0, 120, 0, 0, 0, 360, 0];

const EDGE_REASON_HINT: Record<string, { hint: string; tone: string }> = {
  '源站返回 404': { hint: '内容还没发布到源站。先在源站直接访问这条 URL，能打开再重试。', tone: 'warn' },
  '源站返回 403': { hint: '源站有访问控制（Referer / IP 白名单），CDN 回源被拒。', tone: 'warn' },
  '源站返回 504': { hint: '源站自己超时，不是边缘节点的问题。先查应用和数据库。', tone: 'warn' },
  '连接源站超时': { hint: '源站防火墙可能没放行边缘回源段，或源站带宽打满。', tone: 'danger' },
  '节点回源连接超时': { hint: '个别节点异常，重试一次通常就好；同一节点连续失败要找服务商。', tone: 'danger' },
  '站点未接入边缘加速': { hint: '这个域名没有走 CDN，刷新没有意义。API 提交不会拦，表单会。', tone: 'danger' },
};

function buildEdgeOverview() {
  const tasks = EDGE_TASKS.slice().sort((a, b) => b.id - a.id);
  const todayPurge = EDGE_HOURLY_PURGE.reduce((x, y) => x + y, 0);
  const done = tasks.filter((t: any) => t.status === 'done' || t.status === 'partial' || t.status === 'failed');
  const avgSec = Math.round(done.reduce((n: number, t: any) => n + t.durSec, 0) / (done.length || 1));
  const p95Sec = done.length ? done.map((t: any) => t.durSec).sort((a: number, b: number) => a - b)[Math.floor(done.length * 0.95)] : 0;
  const preheat = tasks.filter((t: any) => t.kind === 'preheat' && t.status !== 'running');
  const preheatOk = preheat.reduce((n: number, t: any) => n + t.ok, 0);
  const preheatTotal = preheat.reduce((n: number, t: any) => n + t.total, 0);
  const originList = tasks.filter((t: any) => t.originMs).map((t: any) => t.originMs);

  const bucket = new Map<string, number>();
  // 进行中的失败还在重试，不计入「近 24 小时」的归因，否则和 KPI 的待重试数量对不上
  for (const t of tasks.filter((x: any) => x.status !== 'running' && x.status !== 'queued')) {
    for (const f of t.failures || []) bucket.set(f.reason, (bucket.get(f.reason) || 0) + 1);
  }
  const reasons = [...bucket.entries()]
    .map(([label, count]) => ({
      label,
      count,
      hint: EDGE_REASON_HINT[label]?.hint || '看具体 URL 的返回码再决定',
      tone: EDGE_REASON_HINT[label]?.tone || 'warn',
    }))
    .sort((a, b) => b.count - a.count);

  const badTasks = tasks.filter((t: any) => t.status === 'partial' || t.status === 'failed');

  return {
    tasks,
    jobs: EDGE_JOBS.slice(),
    kpi: {
      refreshToday: todayPurge,
      quotaTotal: 20000,
      quotaResetMin: 302,
      failedPending: badTasks.reduce((n: number, t: any) => n + t.failed, 0),
      failedTasks: badTasks.length,
      preheatRate: preheatTotal ? Number(((preheatOk / preheatTotal) * 100).toFixed(1)) : 100,
      originMs: Math.round(originList.reduce((x, y) => x + y, 0) / (originList.length || 1)),
      avgSec,
      p95Sec,
    },
    hourly: EDGE_HOURLY_PURGE.map((purge, h) => ({ h, purge, preheat: EDGE_HOURLY_PREHEAT[h] })),
    reasons,
    engine: {
      running: tasks.filter((t: any) => t.status === 'running').length,
      queued: tasks.filter((t: any) => t.status === 'queued').length,
      concurrency: 3,
      nodes: 32,
      tickSec: 5,
    },
  };
}

// 操作日志（UserLog / 审计）：uid<=0 视为系统事件
const AUDIT_USERS = [
  { uid: 1, name: 'Admin', role: '超级管理员', ip: '203.0.113.10', ua: 'Mozilla/5.0 (Macintosh) Chrome/131.0 Safari/537.36' },
  { uid: 2, name: 'ops', role: '运维', ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36' },
  { uid: 3, name: 'dev', role: '开发', ip: '198.51.100.24', ua: 'Mozilla/5.0 (Windows NT 10.0) Edg/130.0 Safari/537.36' },
  { uid: 0, name: '', role: '系统', ip: '10.0.4.11', ua: 'dnsmgr-cron/1.37.8' },
  { uid: 4, name: 'auditor', role: '只读', ip: '198.51.100.77', ua: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0' },
];

const AUDIT_POOL: any[] = [
  {
    module: 'record', action: 'record.update', noSys: true, method: 'PUT', path: '/api/domains/101/records/3001',
    target_type: 'record', target_id: '3001', target_name: 'www.example.com',
    summary: '修改 A 记录 www → 203.0.113.51',
    changes: [{ field: '记录值', from: '203.0.113.10', to: '203.0.113.51' }, { field: 'TTL', from: '600', to: '300' }],
    detail: { domainId: 101, body: { name: 'www', type: 'A', value: '203.0.113.51', ttl: 300, line: '默认' } },
  },
  {
    module: 'record', action: 'record.create', noSys: true, method: 'POST', path: '/api/domains/102/records',
    target_type: 'record', target_id: '3020', target_name: 'api.example.com',
    summary: '新增 A 记录 api → 203.0.113.24',
    changes: [{ field: '记录值', from: '', to: '203.0.113.24' }],
    detail: { domainId: 102, body: { name: 'api', type: 'A', value: '203.0.113.24', ttl: 600 } },
    mutate: (i: number) => {
      const n = ['api', 'gw', 'open', 'pay'][i % 4];
      return {
        target_name: `${n}.example.com`,
        summary: `新增 A 记录 ${n} → 203.0.113.${20 + (i % 60)}`,
        changes: [{ field: '记录值', from: '', to: `203.0.113.${20 + (i % 60)}` }],
        detail: { domainId: 102, body: { name: n, type: 'A', value: `203.0.113.${20 + (i % 60)}`, ttl: 600 } },
      };
    },
  },
  {
    module: 'record', action: 'record.import', noSys: true, method: 'POST', path: '/api/domains/101/records/batch-add',
    target_type: 'record', target_id: '101', target_name: 'example.com',
    summary: '从 BIND 文件导入 22 条记录，替换 2 条',
    changes: [{ field: '记录数', from: '14', to: '34' }],
    detail: { domainId: 101, body: { format: 'bind', added: 22, replaced: 2 } },
    cost: 380,
  },
  {
    module: 'record', action: 'record.batch', noSys: true, method: 'POST', path: '/api/domains/101/records/batch',
    target_type: 'record', target_id: '101', target_name: 'example.com',
    summary: '批量暂停 6 条解析记录',
    changes: [{ field: '启用记录', from: '20', to: '14' }],
    detail: { domainId: 101, body: { action: 'disable', ids: [3001, 3002, 3003, 3004, 3005, 3006] } },
  },
  {
    module: 'record', action: 'record.delete', noSys: true, method: 'DELETE', path: '/api/domains/101/records/3009',
    target_type: 'record', target_id: '3009', target_name: '_acme-challenge.example.com',
    summary: '删除 TXT 记录 _acme-challenge',
    changes: [{ field: '记录值', from: '"9f2c…a71b"', to: '' }],
    detail: { domainId: 101, body: { type: 'TXT' } },
  },
  {
    module: 'domain', action: 'domain.update', noSys: true, method: 'PUT', path: '/api/domains/101',
    target_type: 'domain', target_id: '101', target_name: 'example.com',
    summary: '修改域名备注「主站」→「主站 · 生产」',
    changes: [{ field: '备注', from: '主站', to: '主站 · 生产' }],
    detail: { body: { remark: '主站 · 生产', category_id: 1 } },
  },
  {
    module: 'domain', action: 'domain.notice', method: 'PUT', path: '/api/domains/105',
    target_type: 'domain', target_id: '105', target_name: 'shop-example.cn',
    summary: '开启到期提醒，提前 30 天',
    changes: [{ field: '到期提醒', from: '关闭', to: '开启（提前 30 天）' }],
    detail: { body: { is_notice: 1 } },
  },
  {
    module: 'cdn', action: 'cdn.cache.purge', method: 'POST', path: '/api/cdn/accounts/5/sites/1000000001/tasks/purge',
    target_type: 'site', target_id: '1000000001', target_name: 'demo-esa.com',
    summary: '刷新 12 个 URL 的缓存',
    changes: [],
    detail: { body: { type: 'url', targets: ['https://demo-esa.com/', 'https://demo-esa.com/h5/promo/index.html'] } },
    cost: 620,
  },
  {
    module: 'cdn', action: 'cdn.domain.create', noSys: true, method: 'POST', path: '/api/cdn/accounts/5/sites',
    target_type: 'site', target_id: '1000000001', target_name: 'static-shop.example.com',
    summary: '添加加速域名 static-shop.example.com',
    changes: [{ field: '加速域名', from: '', to: 'static-shop.example.com' }],
    detail: { body: { zoneName: 'static-shop.example.com', plan: 'basic' } },
    cost: 1840,
  },
  {
    module: 'cert', action: 'cert.order.create', noSys: true, method: 'POST', path: '/api/cert/orders',
    target_type: 'cert', target_id: '201', target_name: '*.example.com',
    summary: '申请泛域名证书 *.example.com（Let\u2019s Encrypt）',
    changes: [{ field: '证书状态', from: '', to: '签发中' }],
    detail: { body: { domains: ['*.example.com'], provider: 'letsencrypt', keyType: 'ECDSA' } },
    cost: 2640,
  },
  {
    module: 'cert', action: 'cert.order.renew', method: 'POST', path: '/api/cert/orders/198/renew',
    target_type: 'cert', target_id: '198', target_name: 'img-cdn.com',
    summary: '续签证书 img-cdn.com，剩余 12 天',
    changes: [{ field: '到期时间', from: '2026-12-16', to: '2027-03-16' }],
    detail: { body: { auto: true } },
    cost: 3120,
  },
  {
    module: 'cert', action: 'cert.files.download', sens: true, noSys: true, method: 'POST', path: '/api/cert/orders/198/files',
    target_type: 'cert', target_id: '198', target_name: 'img-cdn.com',
    summary: '下载证书文件（fullchain.crt / private.key / cert.pfx）',
    changes: [],
    detail: { body: { files: ['fullchain.crt', 'private.key', 'cert.pfx'] } },
    cost: 96,
  },
  {
    module: 'cert', action: 'cert.order.revoke', sens: true, noSys: true, method: 'POST', path: '/api/cert/orders/176/revoke',
    target_type: 'cert', target_id: '176', target_name: 'old.example.com',
    summary: '吊销证书 old.example.com（域名已下线）',
    changes: [{ field: '证书状态', from: '有效', to: '已吊销' }],
    detail: { body: { reason: 'superseded' } },
  },
  {
    module: 'task', action: 'task.update', noSys: true, method: 'PUT', path: '/api/schedule/tasks/12',
    target_type: 'task', target_id: '12', target_name: '容灾切换',
    summary: '修改执行间隔 60 分钟 → 30 分钟',
    changes: [{ field: '执行间隔', from: '60 分钟', to: '30 分钟' }],
    detail: { body: { interval_min: 30, active: 1 } },
  },
  {
    module: 'task', action: 'task.toggle', noSys: true, method: 'POST', path: '/api/dns-check/tasks/4/active',
    target_type: 'task', target_id: '4', target_name: '图片域名检测',
    summary: '暂停任务「图片域名检测」',
    changes: [{ field: '状态', from: '运行中', to: '已暂停' }],
    detail: { body: { active: 0 } },
  },
  {
    module: 'task', action: 'task.run', method: 'POST', path: '/api/schedule/tasks/1/run',
    target_type: 'task', target_id: '1', target_name: '主站解析',
    summary: '手动运行任务「主站解析」',
    changes: [],
    detail: { body: { trigger: 'manual' } },
    cost: 48,
  },
  {
    module: 'provider', action: 'provider.create', noSys: true, method: 'POST', path: '/api/cdn/accounts',
    target_type: 'provider', target_id: '5', target_name: '腾讯云 EdgeOne · edge-main',
    summary: '接入服务商账户 edge-main（腾讯云 EdgeOne）',
    changes: [{ field: '账户', from: '', to: 'edge-main' }],
    detail: { body: { type: 'tencent_edgeone', name: 'edge-main' } },
    cost: 1420,
  },
  {
    module: 'provider', action: 'provider.update', sens: true, noSys: true, method: 'PUT', path: '/api/dns/accounts/1',
    target_type: 'provider', target_id: '1', target_name: '阿里云 · 主账号',
    summary: '更新 AccessKey 凭据',
    changes: [{ field: 'AccessKey', from: 'LTAI****9f2c', to: 'LTAI****4d81' }],
    detail: { body: { access_key_id: 'LTAI****4d81' } },
  },
  {
    module: 'system', action: 'system.settings.update', sens: true, noSys: true, method: 'PUT', path: '/api/system/settings',
    target_type: 'system', target_id: '', target_name: '通知渠道',
    summary: '通知渠道：仅邮件 → 邮件 + Webhook',
    changes: [
      { field: '通知渠道', from: '邮件', to: '邮件 + Webhook' },
      { field: '失败重试', from: '1 次', to: '3 次' },
    ],
    detail: { body: { channels: ['email', 'webhook'], retry: 3 } },
  },
  {
    module: 'user', action: 'user.role', sens: true, noSys: true, method: 'PUT', path: '/api/users/2',
    target_type: 'user', target_id: '2', target_name: 'ops',
    summary: '将 ops 的角色从「运维」改为「只读」',
    changes: [{ field: '角色', from: '运维', to: '只读' }],
    detail: { body: { role: 'viewer' } },
  },
  {
    module: 'auth', action: 'auth.login', noSys: true, method: 'POST', path: '/api/user/login',
    target_type: 'auth', target_id: '', target_name: '控制台',
    summary: '登录成功',
    changes: [],
    detail: { body: { method: 'password' } },
  },
  {
    module: 'auth', action: 'auth.login.fail', noSys: true, method: 'POST', path: '/api/user/login',
    target_type: 'auth', target_id: '', target_name: '控制台',
    summary: '登录失败：密码错误',
    changes: [],
    detail: { body: { username: 'root' } },
    fail: true,
  },
  {
    module: 'domain', action: 'data.export', method: 'GET', path: '/api/domains/export',
    target_type: 'domain', target_id: '', target_name: '域名清单',
    summary: '导出域名清单（1,024 行）',
    changes: [],
    detail: { params: { format: 'csv' } },
    cost: 780,
  },
];

const AUDIT_POOL_FAILMSG: Record<string, string> = {
  'record.update': '上游接口超时（TencentCloud API 504），本次修改未生效',
  'record.create': '记录值格式不合法：A 记录必须是 IPv4 地址',
  'record.delete': '记录仍被证书 DNS 验证引用，拒绝删除',
  'record.batch': '2 条记录已被其他会话修改，批量操作已回滚',
  'record.import': '第 12 行解析失败：TTL 超出 60–86400 范围',
  'domain.update': '域名备注超过 60 个字符',
  'domain.notice': '通知邮箱未配置，无法开启到期提醒',
  'cdn.cache.purge': '2 个 URL 不属于该站点，已跳过',
  'cdn.domain.create': 'CNAME 未解析到站点分配的边缘节点',
  'cert.order.create': 'ACME 校验失败：_acme-challenge 未解析到预期值',
  'cert.order.renew': '距到期仍大于 30 天，无需续签',
  'cert.order.revoke': '证书已过期，无法吊销',
  'cert.files.download': '二次密码校验失败',
  'task.update': '执行间隔不能小于 5 分钟',
  'task.toggle': '任务正在运行，无法暂停',
  'task.run': '任务已在队列中，本次触发被忽略',
  'provider.create': '账户凭据校验失败：签名不匹配',
  'provider.update': 'AccessKey 缺少 DescribeDomain 权限',
  'system.settings.update': 'Webhook 地址校验失败：返回 404',
  'user.role': '不能修改最后一个超级管理员的角色',
  'auth.login': '密码错误，连续失败 2 次',
  'auth.login.fail': '密码错误，连续失败 2 次',
  'data.export': '导出超过 50,000 行上限，已中断',
};

function buildUserLogs() {
  const now = new Date();
  // 每天条数：今天最多，往前递减；整体跨度 8 天
  // 真实环境的审计日志是几万条，不是几十条；这里按「一周 1800 条」造，
  // 否则列表性能问题和「按天分组好不好用」都测不出来
  const dayPlan: Array<[number, number]> = [
    [0, 320], [1, 285], [2, 260], [3, 240], [4, 210], [5, 190], [6, 170], [7, 150],
  ];
  const out: any[] = [];
  let seq = 0;
  for (const [dayOff, count] of dayPlan) {
    for (let k = 0; k < count; k++) {
      const tpl = AUDIT_POOL[seq % AUDIT_POOL.length];
      // 真实日志里总是一两个人干大部分活，按权重取样而不是平均轮转
      const WEIGHT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4];
      let user = AUDIT_USERS[WEIGHT[(seq * 7 + dayOff * 3) % WEIGHT.length]];
      // 下载私钥、改权限这类动作不可能由定时任务发起，落到系统账号上会误导排查
      if (tpl.noSys && !user.uid) user = AUDIT_USERS[[0, 1, 2, 4][seq % 4]];
      // 敏感动作只由管理员或运维发起，只读账号碰私钥在真实环境里本身就是异常
      if (tpl.sens && (user.uid === 0 || user.uid === 4)) user = AUDIT_USERS[seq % 2];
      const base: any = { ...tpl };
      delete base.mutate;
      delete base.fail;
      if (tpl.mutate) Object.assign(base, tpl.mutate(seq));
      const ts = now.getTime() - dayOff * 86400000 - Math.round((k * 660) / count) * 60000 - (seq % 6) * 41_000;
      const d = new Date(ts);
      const p = (n: number) => String(n).padStart(2, '0');
      const addtime = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
      // 约每 9 条失败 1 条，登录与凭据类更容易失败
      const fail = tpl.fail || (!!AUDIT_POOL_FAILMSG[tpl.action] && seq % 9 === 4);
      const msg = AUDIT_POOL_FAILMSG[tpl.action] || '上游接口返回 500，操作未生效';
      out.push({
        id: 9000 - seq,
        uid: user.uid,
        username: user.name,
        user_role: user.role,
        module: base.module,
        action: base.action,
        method: base.method,
        path: base.path,
        route: String(base.path || '').split('?')[0],
        target_type: base.target_type,
        target_id: String(base.target_id ?? ''),
        target_name: base.target_name,
        summary: base.summary,
        detail: base.detail || {},
        changes: base.changes || [],
        result: fail ? 0 : 1,
        errmsg: fail ? msg : '',
        status: fail ? (tpl.action === 'auth.login.fail' ? 401 : 500) : 200,
        ip: user.ip,
        ua: user.ua,
        cost_ms: Math.round((base.cost || 40 + (seq % 13) * 37) * (fail ? 1.6 : 1)),
        addtime,
      });
      seq++;
    }
  }
  return out.sort((a, b) => (a.addtime < b.addtime ? 1 : -1));
}

const USER_LOGS = buildUserLogs();

// 集成与 API：令牌变更的审计留痕（mock 写操作也会写入）
function mockApiAudit(action: string, targetName: string, summary: string, result = 1, agoMin = 0, errmsg = '') {
  const at = notifyAt(new Date(Date.now() - agoMin * 60000));
  USER_LOGS.push({
    id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
    uid: 1,
    username: 'admin',
    user_role: '超级管理员',
    module: 'apikeys',
    action,
    method: action === 'apikey.update' ? 'PATCH' : action === 'apikey.revoke' ? 'DELETE' : 'POST',
    path: '/api/api-keys',
    route: '/api/api-keys',
    target_type: 'api_key',
    target_id: '',
    target_name: targetName,
    summary,
    detail: {},
    changes: [],
    result,
    errmsg,
    status: result === 1 ? 200 : 400,
    ip: '203.0.113.42',
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36',
    cost_ms: 42,
    addtime: at,
  });
  USER_LOGS.sort((a: any, b: any) => (a.addtime < b.addtime ? 1 : -1));
}

mockApiAudit('apikey.update', 'CI 部署流水线', '更新 API Key「CI 部署流水线」', 1, 186);
mockApiAudit('apikey.create', 'MCP · Claude Desktop', '创建 API Key「MCP · Claude Desktop」', 1, 1440 * 38);
mockApiAudit('apikey.rotate', '监控拨测', '轮换 API Key「监控拨测」', 1, 1440 * 62);
mockApiAudit('apikey.revoke', '旧版同步脚本', '吊销 API Key「旧版同步脚本」', 1, 1440 * 21);
mockApiAudit('apikey.create', '旧版同步脚本', '创建 API Key「旧版同步脚本」', 1, 1440 * 420);

/* ---------------- 系统参数 ---------------- */
const settingsPad = (n: number) => String(n).padStart(2, '0');
function settingsAt(d: Date) {
  return `${d.getFullYear()}-${settingsPad(d.getMonth() + 1)}-${settingsPad(d.getDate())} ${settingsPad(d.getHours())}:${settingsPad(d.getMinutes())}`;
}

// 与后端 config 表同形状：扁平 key → 字符串值。密钥给掩码，模拟 GET 的脱敏行为
const SETTINGS_CFG: Record<string, string> = {
  mail_type: '0', mail_smtp: 'smtp.exmail.qq.com', mail_port: '465', mail_name: 'alerts@example.com',
  mail_pwd: '**********', mail_apiuser: '', mail_apikey: '', mail_recv: 'ops@example.com',
  tgbot_token: '**********', tgbot_chatid: '-1001234567890', tgbot_topicid: '0', tgbot_proxy: '0', tgbot_url: '',
  wechat_apptoken: '**********', wechat_appuid: 'UID_7f3d2a1c',
  qqbot_appid: '', qqbot_appsecret: '', qqbot_openid: '', qqbot_bind_code: '',
  webhook_url: 'https://oapi.dingtalk.com/robot/send?access_token=demo', webhook_user: '',
  custom_webhook_url: '', custom_webhook_method: 'POST', custom_webhook_content_type: 'application/json',
  custom_webhook_headers: '', custom_webhook_body: '', custom_webhook_content_format: 'text',
  register_enable: '0', register_mode: 'email',
  proxy_type: 'http', proxy_server: '10.8.0.12', proxy_port: '3128', proxy_user: '', proxy_pwd: '',
  cron_type: '0', cron_key: '', legacy_api_enable: '0', legacy_api_v1_enable: '0', mcp_legacy_enable: '0',
  cdn_stats_cache: '1', cdn_stats_cache_interval: '30', audit_retain_days: '180',
};
let settingsAuditSeq = 8470;

/* ---------------- 单点登录 ---------------- */
const SSO_STATE: any = {
  config: JSON.parse(JSON.stringify(SSO_SEED)),
  status: JSON.parse(JSON.stringify(SSO_STATUS_SEED)),
};
let ssoAuditSeq = 8480;

/* ---------------- 目录同步 ---------------- */
const DIR_STATE = buildDirOverview();
const DIR_APPLIED = new Set<string>();
const DIR_SOURCE: any = {
  name: '企业目录（SCIM 2.0）',
  baseUrl: 'https://directory.example.com/scim/v2',
  enabled: true,
  hasToken: true,
  defaultRole: 'viewer',
  groupMap: [
    { group: 'dnsmgr-admins', role: 'owner' },
    { group: 'dnsmgr-ops', role: 'ops' },
    { group: 'dnsmgr-viewers', role: 'viewer' },
  ],
};
function dirView() {
  const d = JSON.parse(JSON.stringify(DIR_STATE));
  d.changes = d.changes.filter((c: any) => !DIR_APPLIED.has(c.id));
  d.sources = (d.sources || []).map((src: any, i: number) => (i === 0 ? { ...src, kind: 'scim', note: '已拉取可用成员 / 组，等待确认' } : src));
  d.source = DIR_SOURCE;
  d.plan = { ...d.plan, enabled: DIR_SOURCE.enabled, interval: 'manual' };
  d.kpi.pending = d.changes.length;
  return d;
}
let dirAuditSeq = 8490;

/* ---------------- 个人偏好 ---------------- */
const PREF_STATE: any = { prefs: { ...PREF_DEFAULTS }, savedAt: '2026-12-05 18:22', synced: true };
let prefAuditSeq = 8520;
let srAuditSeq = 8800;
let inboxAuditSeq = 8900;
let certAuditSeq = 8600;

/* ---------------- 我的安全设置 ---------------- */
const ACC_STATE: any = JSON.parse(JSON.stringify(ACC_SEED));
const ACC_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function accCode() {
  const g = () => Array.from({ length: 4 }, () => ACC_CHARS[Math.floor(Math.random() * ACC_CHARS.length)]).join('');
  return `${g()}-${g()}`;
}
function accNewCodes(n = 10): string[] {
  return Array.from({ length: n }, accCode);
}


// 证书账户（CertAccount / DeployAccount 共用 /cert/accounts）
const CERT_ACCOUNTS = [
  { id: 1, type: 'letsencrypt', name: "Let's Encrypt", deploy: 1 },
  { id: 2, type: 'zerossl', name: 'ZeroSSL' },
  { id: 3, type: 'manual', name: '手动导入' },
  { id: 5, type: 'google', name: 'Google SSL' },
  { id: 6, type: 'tencent', name: '腾讯云免费SSL' },
  { id: 7, type: 'aliyun', name: '阿里云免费SSL' },
];

// 证书厂商能力（/cert/providers），与后端 certConfig 字段保持一致
const CERT_PROVIDERS: Record<string, any> = {
  letsencrypt: {
    name: "Let's Encrypt",
    class: 1,
    wildcard: true,
    max_domains: 100,
    cname: true,
    note: 'ACME 协议，DNS 验证自动写入，支持泛域名',
    inputs: {
      email: { name: '邮箱地址', type: 'input', required: true, placeholder: "用于注册 Let's Encrypt 账号" },
      mode: { name: '环境选择', type: 'radio', options: { live: '正式环境', staging: '测试环境' }, value: 'live' },
    },
  },
  zerossl: {
    name: 'ZeroSSL',
    class: 1,
    wildcard: true,
    max_domains: 100,
    cname: true,
    note: 'ACME 协议，泛域名与多域名，需要 EAB 凭据',
    inputs: {
      email: { name: '邮箱地址', type: 'input', required: true, placeholder: 'EAB 申请邮箱' },
      eabMode: { name: 'EAB 获取方式', type: 'radio', options: { auto: '自动获取', manual: '手动输入' }, value: 'manual' },
      kid: { name: 'EAB KID', type: 'input', required: true, show: "eabMode=='manual'" },
      key: { name: 'EAB HMAC Key', type: 'input', required: true, show: "eabMode=='manual'" },
    },
  },
  google: {
    name: 'Google SSL',
    class: 1,
    wildcard: true,
    max_domains: 100,
    cname: true,
    note: 'Google Trust Services，ACME 签发',
    inputs: { email: { name: '邮箱地址', type: 'input', required: true } },
  },
  litessl: {
    name: 'LiteSSL',
    class: 1,
    wildcard: true,
    max_domains: 100,
    cname: true,
    note: 'LiteSSL ACME 签发',
    inputs: { email: { name: '邮箱地址', type: 'input', required: true } },
  },
  tencent: {
    name: '腾讯云免费SSL',
    class: 2,
    wildcard: false,
    max_domains: 1,
    cname: false,
    note: '一个账号 50 张免费额度，单张仅 1 个域名',
    inputs: {
      SecretId: { name: 'SecretId', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
    },
  },
  aliyun: {
    name: '阿里云免费SSL',
    class: 2,
    wildcard: false,
    max_domains: 1,
    cname: false,
    note: '每个自然年 20 张免费额度，单张仅 1 个域名',
    inputs: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      AccessKeySecret: { name: 'AccessKeySecret', type: 'input', required: true },
    },
  },
  manual: {
    name: '手动导入',
    class: 0,
    wildcard: false,
    max_domains: 1,
    cname: false,
    note: '已签发的证书请通过导入流程添加',
    inputs: {},
  },
};


// ---- CDN 统计（/cdn/statistics/overview & /detail）----
const STAT_LABELS = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`);

function statValues(base: number, amp: number, len = 24): number[] {
  return Array.from({ length: len }, (_, i) => Math.max(0, Math.round(base + Math.sin(i / 3) * amp + (i % 5) * amp * 0.12)));
}

const STAT_METRIC_UNITS: Record<string, string> = {
  flux: 'byte', flux_out: 'byte', flux_in: 'byte', bs_flux: 'byte', origin_flux: 'byte', origin_flux_out: 'byte',
  hit_flux: 'byte', cache_flux_hit: 'byte', cache_flux_miss: 'byte', cache_flux_dynamic: 'byte',
  bw: 'bps', bw_out: 'bps', bw_in: 'bps', origin_bw: 'bps', origin_bw_in: 'bps', origin_bw_out: 'bps',
  req: 'count', req_rate: 'qps', qps: 'qps', hit_req: 'count', cache_req_hit: 'count', cache_req_miss: 'count', origin_req: 'count',
  req_flux: 'byte', pv: 'count',
  hit_rate: 'percent', hit_rate_flux: 'percent', hit_rate_req: 'percent',
  resp_time: 'ms', ttfb: 'ms',
  sc_2xx: 'count', sc_3xx: 'count', sc_4xx: 'count', sc_5xx: 'count',
  origin_sc_2xx: 'count', origin_sc_3xx: 'count', origin_sc_4xx: 'count', origin_sc_5xx: 'count',
};

const STAT_KEYS: Record<string, string[]> = {
  tencent_edgeone: ['flux', 'flux_out', 'flux_in', 'bw', 'bw_out', 'bw_in', 'req', 'req_rate', 'hit_rate', 'hit_rate_flux', 'hit_rate_req', 'cache_flux_hit', 'cache_flux_miss', 'cache_flux_dynamic', 'cache_req_hit', 'cache_req_miss', 'bs_flux', 'origin_flux_out', 'origin_bw_in', 'origin_bw_out', 'origin_req', 'sc_2xx', 'sc_3xx', 'sc_4xx', 'sc_5xx', 'origin_sc_2xx', 'origin_sc_3xx', 'origin_sc_4xx', 'origin_sc_5xx', 'resp_time', 'ttfb'],
  tencent_cdn: ['flux', 'bw', 'bs_flux', 'req', 'hit_rate', 'hit_rate_req', 'hit_flux', 'hit_req', 'origin_bw', 'origin_req', 'sc_2xx', 'sc_3xx', 'sc_4xx', 'sc_5xx', 'origin_sc_2xx', 'origin_sc_3xx', 'origin_sc_4xx', 'origin_sc_5xx'],
  aliyun_cdn: ['flux', 'bw', 'req', 'qps', 'hit_rate', 'hit_flux', 'origin_flux', 'origin_bw', 'sc_2xx', 'sc_3xx', 'sc_4xx', 'sc_5xx'],
  aliyun_esa: ['flux', 'req_flux', 'req', 'pv'],
};

const STAT_GROUP_OF: Record<string, string> = {
  flux: 'traffic', flux_out: 'traffic', flux_in: 'traffic',
  bw: 'bandwidth', bw_out: 'bandwidth', bw_in: 'bandwidth',
  req: 'request', req_rate: 'request', qps: 'request', req_flux: 'traffic', pv: 'request',
  hit_rate: 'cache', hit_rate_flux: 'cache', hit_rate_req: 'cache', hit_flux: 'cache', hit_req: 'cache',
  cache_flux_hit: 'cache', cache_flux_miss: 'cache', cache_flux_dynamic: 'cache', cache_req_hit: 'cache', cache_req_miss: 'cache',
  bs_flux: 'origin', origin_flux: 'origin', origin_flux_out: 'origin', origin_bw: 'origin', origin_bw_in: 'origin', origin_bw_out: 'origin', origin_req: 'origin',
  resp_time: 'performance', ttfb: 'performance',
};

function statSeries(key: string): { key: string; group: string; unit: string; agg: string; chart: string; values: (number | null)[]; summary: number; stack?: string } {
  const unit = STAT_METRIC_UNITS[key] || 'count';
  const group = STAT_GROUP_OF[key] || 'status';
  const rate = unit === 'percent';
  // 派生的请求流量 / 浏览量按比例缩放，避免与流量、请求数完全同形
  const scale = key === 'req_flux' ? 0.28 : key === 'pv' ? 0.32 : 1;
  const base = (rate ? 88 : unit === 'byte' ? 3.2e9 : unit === 'bps' ? 5.2e7 : unit === 'ms' ? 120 : 120000) * scale;
  const values = statValues(base, rate ? 4 : base * 0.18).map((v) => (key === 'cache_flux_dynamic' ? Math.round(v * 0.2) : v));
  const summary = rate ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)) : values.reduce((a, b) => a + b, 0);
  return {
    key,
    group,
    unit,
    agg: unit === 'bps' ? 'max' : rate ? 'rate' : unit === 'ms' ? 'avg' : 'sum',
    chart: key.startsWith('sc_') || key.startsWith('cache_flux') || key === 'hit_flux' ? 'bar' : key === 'flux' || key === 'bs_flux' || key === 'origin_flux' ? 'area' : 'line',
    values,
    summary,
    ...(key.startsWith('sc_') ? { stack: key.startsWith('origin_') ? 'origin' : 'edge' } : key.startsWith('cache_flux') ? { stack: 'cache' } : {}),
  };
}

function buildStatOverview() {
  const values: Record<string, Array<[string, string, number | null]>> = {
    tencent_edgeone: [['flux', 'byte', 2.6e12], ['bw', 'bps', 8.4e7], ['bs_flux', 'byte', 2.1e11], ['req', 'count', 2841937], ['hit_rate', 'percent', 92.4]],
    tencent_cdn: [['flux', 'byte', 1.2e12], ['bw', 'bps', 4.1e7], ['bs_flux', 'byte', 9.8e10], ['req', 'count', 1284930], ['hit_rate', 'percent', 88.1]],
    aliyun_cdn: [['flux', 'byte', 6.4e11], ['bw', 'bps', 2.2e7], ['bs_flux', 'byte', 5.2e10], ['req', 'count', null], ['hit_rate', 'percent', 90.7]],
    // ESA 时序接口只提供这四项，卡片按真实能力展示
    aliyun_esa: [['flux', 'byte', 3.1e11], ['req', 'count', 642318], ['req_flux', 'byte', 8.7e10], ['pv', 'count', 198420]],
  };
  const names: Record<string, string> = { tencent_edgeone: '腾讯云 EdgeOne', tencent_cdn: '腾讯云 CDN', aliyun_cdn: '阿里云 CDN', aliyun_esa: '阿里云 ESA' };
  const tones: Record<string, string> = { tencent_edgeone: 'primary', tencent_cdn: 'info', aliyun_cdn: 'success', aliyun_esa: 'warning' };
  return {
    dataUntil: '2026-10-18 17:50:00',
    providers: Object.keys(names).map((route) => {
      const basics = values[route];
      return {
        route,
        name: names[route],
        tone: tones[route],
        status: route === 'tencent_cdn' ? 'partial' : 'ok',
        accountCount: route === 'tencent_edgeone' || route === 'aliyun_esa' ? 1 : 2,
        domainCount: route === 'tencent_edgeone' ? 3 : route === 'aliyun_esa' ? 2 : 5,
        basics: basics.map(([key, unit, value]) => ({ key, unit, value })),
        ...(route === 'tencent_cdn' ? { error: '部分站点查询超时' } : {}),
        dataUntil: '2026-10-18 17:50:00',
        cached: false,
        tookMs: 412,
      };
    }),
  };
}

function buildStatDetail(route: string, groups: string, top: string) {
  const keys = STAT_KEYS[route] || STAT_KEYS.tencent_edgeone;
  const wanted = groups ? groups.split(',') : [];
  const series = keys
    .filter((key) => !wanted.length || wanted.includes('overview') && ['flux', 'bw', 'bs_flux', 'req', 'hit_rate', 'req_flux', 'pv'].includes(key) || wanted.includes(STAT_GROUP_OF[key] || 'status'))
    .map(statSeries);
  const breakdowns: any[] = [];
  // 与后端 catalog 的真实能力对齐：各服务商支持的 Top 维度不同
  const allowedDims: Record<string, string[]> = {
    tencent_edgeone: ['domain', 'url', 'referer', 'country', 'province', 'statusCode', 'resourceType', 'clientIp', 'device', 'browser', 'os'],
    tencent_cdn: ['domain'],
    aliyun_cdn: ['url', 'referer'],
    aliyun_esa: [],
  };
  const dims = (top ? top.split(',') : []).filter((d) => (allowedDims[route] || []).includes(d));
  const titles: Record<string, string> = { domain: 'statistics.top.domain', url: 'statistics.top.url', referer: 'statistics.top.referer', statusCode: 'statistics.top.statusCode' };
  for (const dim of dims) {
    const rows = dim === 'statusCode'
      ? ['2xx', '3xx', '4xx', '5xx'].map((label, i) => ({ label, value: 1000000 / (i + 1), percent: 0 }))
      : ['cdn-1.example.com', 'cdn-2.example.com', 'img.example.com'].map((label, i) => ({ label, value: 2.6e11 / (i + 1), percent: 0 }));
    const total = rows.reduce((a, b) => a + b.value, 0);
    for (const row of rows) row.percent = (row.value / total) * 100;
    breakdowns.push({ key: dim, titleKey: titles[dim] || 'statistics.top.domain', unit: dim === 'statusCode' ? 'count' : 'byte', rows });
  }
  return {
    route,
    labels: STAT_LABELS,
    interval: 'hour',
    series,
    breakdowns,
    meta: { status: 'ok', dataUntil: '2026-10-18 17:50:00', delayMinutes: route === 'tencent_edgeone' ? 10 : 5, cached: false, tookMs: 838 },
  };
}

// ---- 观测 · 流量分析（/cdn/statistics/traffic）----
// 一次返回区间内的时序、KPI 环比、状态码与 Top 榜，避免首屏打五个接口。
const TRAFFIC_PROVIDERS = [
  { route: 'tencent_edgeone', name: '腾讯云 EdgeOne', status: 'ok', flux: 2.6e12, req: 2.84e6, hit: 92.4, domains: 3 },
  { route: 'tencent_cdn', name: '腾讯云 CDN', status: 'partial', flux: 1.2e12, req: 1.28e6, hit: 88.1, domains: 5 },
  { route: 'aliyun_cdn', name: '阿里云 CDN', status: 'ok', flux: 6.4e11, req: 8.6e5, hit: 90.7, domains: 4 },
  { route: 'aliyun_esa', name: '阿里云 ESA', status: 'ok', flux: 3.1e11, req: 6.4e5, hit: 86.2, domains: 2 },
];

const TRAFFIC_TOPS = {
  domain: [
    ['img-cdn.com', 33.8],
    ['cdn-static.com', 22.4],
    ['edge-assets.example.com', 16.9],
    ['shop-example.cn', 11.6],
    ['promo-2026-autumn-shopping-festival.example.com', 8.7],
    ['example.com', 6.6],
  ],
  url: [
    ['/assets/img/hero-2400.webp', 18.2],
    ['/static/js/app.4f2c1a.js', 14.7],
    ['/api/v2/products?page=1', 12.1],
    ['/h5/promo/index.html', 9.4],
    ['/assets/font/inter-600.woff2', 7.8],
    ['/media/cover/2026-11.jpg', 6.3],
  ],
  referer: [
    ['直接访问', 41.2],
    ['https://www.baidu.com/', 18.6],
    ['https://mp.weixin.qq.com/', 14.3],
    ['https://weibo.com/', 9.8],
    ['https://www.google.com/', 6.1],
    ['https://github.com/', 4.4],
  ],
} as const;

function trafficRnd(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function trafficSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

let trafficRev = 0;

const DIURNAL = [0.52, 0.46, 0.41, 0.39, 0.42, 0.5, 0.63, 0.76, 0.88, 0.96, 1.0, 1.04, 1.02, 0.99, 1.01, 1.06, 1.09, 1.13, 1.19, 1.24, 1.19, 1.04, 0.85, 0.67];
const SIX_H = [0.76, 1.02, 1.16, 0.87];
const WEEKDAY = [0.86, 0.94, 1.05, 1.07, 1.06, 1.0, 0.82]; // 周日 … 周六

function trafficWindow(range: string) {
  if (range === '7d') return { points: 28, step: 21600 };
  if (range === '30d') return { points: 30, step: 86400 };
  return { points: 24, step: 3600 };
}

function buildTraffic(rangeKey: string, provider: string) {
  const range = rangeKey === '7d' || rangeKey === '30d' ? rangeKey : '24h';
  const p = TRAFFIC_PROVIDERS.find((x) => x.route === provider) || TRAFFIC_PROVIDERS[0];
  const { points, step } = trafficWindow(range);
  const rnd = trafficRnd(trafficSeed(`${range}:${p.route}:${trafficRev++}`));

  const now = new Date();
  // 让区间对齐到聚合粒度，末尾就是最近一个完整时间片
  const end = Math.floor(now.getTime() / 1000 / step) * step;
  const fmt = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  };
  const md = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const labels: string[] = [];
  const series: any[] = [];
  // p.flux / p.req 是「一天的量」；7 天、30 天要按天数放大，否则切换区间总量不变
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 1;
  const perFlux = (p.flux * days) / points;
  const perReq = (p.req * days) / points;
  // 带宽按「日均 × 峰值系数」建模，不随聚合粒度变化：6 小时均值不该等于小时峰值
  const dailyAvgBps = (p.flux / 86400) * 8;

  for (let i = 0; i < points; i++) {
    const ts = end - (points - 1 - i) * step;
    const d = new Date(ts * 1000);
    if (range === '24h') labels.push(`${String(d.getHours()).padStart(2, '0')}:00`);
    else labels.push(md(d));

    const factor =
      range === '24h'
        ? DIURNAL[d.getHours()]
        : range === '7d'
          ? SIX_H[Math.floor(d.getHours() / 6)] * WEEKDAY[d.getDay()]
          : WEEKDAY[d.getDay()] * (0.96 + (i / points) * 0.09);

    const noise = 0.93 + rnd() * 0.14;
    const flux = Math.round(perFlux * factor * noise);
    const req = Math.round(perReq * factor * (0.94 + rnd() * 0.12));
    const hitRate = Math.min(97.4, Math.max(79, p.hit + Math.sin(i / 2.6) * 1.6 + (rnd() - 0.5) * 1.4));
    const hitFlux = Math.round(flux * (hitRate / 100));
    const hitReq = Math.round(req * (hitRate / 100));
    // 峰值带宽 ≈ 区间均值 × 1.35，再叠加一点抖动
    const shape = 0.86 + factor * 0.22;
    // 每天的带宽形状跟着日活曲线走，但峰值系数固定，保证 24h / 7d 的峰值可比
    const bw = Math.round(dailyAvgBps * (2.4 + rnd() * 0.5) * shape);
    const bwAvg = Math.round(dailyAvgBps * shape);
    const err = 0.0075 + rnd() * 0.004;
    const s5 = Math.round(req * err * 0.32);
    const s4 = Math.round(req * err * 1.55);
    const s3 = Math.round(req * (0.018 + rnd() * 0.006));
    const s2 = Math.max(0, req - s3 - s4 - s5);

    series.push({
      t: fmt(d),
      label: labels[i],
      flux,
      bw,
      bwAvg,
      req,
      hitRate: Number(hitRate.toFixed(1)),
      hitFlux,
      missFlux: flux - hitFlux,
      hitReq,
      missReq: req - hitReq,
      sc2: s2,
      sc3: s3,
      sc4: s4,
      sc5: s5,
    });
  }

  const sum = (k: string) => series.reduce((a, b) => a + Number(b[k] || 0), 0);
  const totalFlux = sum('flux');
  const totalReq = sum('req');
  const peakBw = Math.max(...series.map((s) => s.bw));
  const avgHit = series.reduce((a, b) => a + b.hitRate * b.req, 0) / (totalReq || 1);
  // 环比：上一周期用同量级、不同区间模拟，避免四条曲线完全同向
  const drift = (lo: number, hi: number) => Number(((lo + rnd() * (hi - lo)) * 100).toFixed(1));
  const dFlux = drift(-0.12, 0.18);
  const dBw = drift(-0.09, 0.21);
  const dReq = drift(0.02, 0.24);
  const dHit = Number((avgHit - (p.hit - 0.9 + rnd() * 1.4)).toFixed(1));

  const spark = (k: string) => series.slice(-14).map((s) => Number(s[k]));

  const scSum = sum('sc2') + sum('sc3') + sum('sc4') + sum('sc5');
  const sc = [
    { key: '2xx', label: '2xx 成功', value: sum('sc2') },
    { key: '3xx', label: '3xx 跳转', value: sum('sc3') },
    { key: '4xx', label: '4xx 客户端', value: sum('sc4') },
    { key: '5xx', label: '5xx 服务端', value: sum('sc5') },
  ].map((x) => ({ ...x, percent: Number(((x.value / (scSum || 1)) * 100).toFixed(2)) }));

  const buildTops = (rows: readonly (readonly [string, number])[], base: number, unit: 'flux' | 'req') =>
    rows.map(([label, pct], i) => {
      const trend = Array.from({ length: 14 }, (_, j) => {
        const wave = 0.82 + Math.sin((j + i * 2) / 2.2) * 0.12 + rnd() * 0.06;
        return Math.round((base * (pct / 100)) / 14 * wave);
      });
      return {
        label,
        value: unit === 'flux' ? Math.round((totalFlux * pct) / 100) : Math.round((totalReq * pct) / 100),
        percent: pct,
        trend,
      };
    });

  const providers = TRAFFIC_PROVIDERS.map((x) => ({
    route: x.route,
    name: x.name,
    status: x.status,
    flux: Math.round(x.flux),
    share: 0,
    hitRate: x.hit,
    domains: x.domains,
  }));
  const allFlux = providers.reduce((a, b) => a + b.flux, 0);
  providers.forEach((x) => (x.share = Number(((x.flux / allFlux) * 100).toFixed(1))));

  return {
    range,
    provider: p.route,
    labels,
    series,
    kpis: {
      flux: { value: totalFlux, delta: dFlux, spark: spark('flux') },
      bw: { value: peakBw, delta: dBw, spark: spark('bw') },
      req: { value: totalReq, delta: dReq, spark: spark('req') },
      hitRate: { value: Number(avgHit.toFixed(1)), delta: dHit, spark: spark('hitRate') },
    },
    sc,
    tops: {
      domain: buildTops(TRAFFIC_TOPS.domain, totalFlux, 'flux'),
      url: buildTops(TRAFFIC_TOPS.url, totalFlux, 'flux'),
      referer: buildTops(TRAFFIC_TOPS.referer, totalReq, 'req'),
    },
    providers,
    meta: {
      dataUntil: fmt(new Date(end * 1000)),
      delayMinutes: p.route === 'tencent_edgeone' ? 10 : 5,
      cached: false,
      tookMs: Math.round(320 + rnd() * 420),
    },
  };
}

let mockWafSeq = 300;
let mockRulesetSeq = 9000;
const mockWafRulesets = new Map<string, number>();
const mockManagedCounts: Record<number, number> = {
  11: 24, 12: 18, 13: 9, 14: 6, 15: 8, 16: 7, 17: 5, 18: 4, 22: 6, 26: 4, 27: 10, 28: 5, 31: 12, 99: 3,
};
const mockWafStore: any[] = [];

function ensureMockRuleset(phase: string): number {
  if (!mockWafRulesets.has(phase)) mockWafRulesets.set(phase, ++mockRulesetSeq);
  return mockWafRulesets.get(phase)!;
}

function mockWafAdd(phase: string, config: any, rulesetId?: number) {
  const row = {
    Id: ++mockWafSeq,
    Name: config?.Name || `${phase}-${mockWafSeq}`,
    Status: config?.Status || 'on',
    Phase: phase,
    RulesetId: rulesetId || ensureMockRuleset(phase),
    Config: config || {},
  };
  mockWafStore.push(row);
  return row;
}

function seedMockWaf() {
  if (mockWafStore.length) return;
  ensureMockRuleset('http_custom');
  ensureMockRuleset('http_ratelimit');
  ensureMockRuleset('http_whitelist');
  ensureMockRuleset('ip_access_rule');
  ensureMockRuleset('http_managed');
  ensureMockRuleset('http_anti_scan');
  ensureMockRuleset('http_security_level_rule');

  mockWafAdd('http_custom', {
    Name: 'block-curl-scanner',
    Status: 'on',
    Type: 'http_custom',
    Expression: '(http.user_agent contains "curl")',
    Action: 'deny',
    Notes: '拦截脚本扫描器',
  });
  mockWafAdd('http_custom', {
    Name: 'protect-admin-path',
    Status: 'on',
    Type: 'http_custom',
    Expression: '(http.request.uri.path starts_with "/admin")',
    Action: 'js',
  });
  mockWafAdd('http_ratelimit', {
    Name: 'api-rate-limit',
    Status: 'on',
    Type: 'http_ratelimit',
    Expression: '(http.request.uri.path starts_with "/api")',
    Action: 'deny',
    RateLimit: {
      Characteristics: { Logic: 'or', Criteria: [{ MatchType: 'ip.src' }] },
      Interval: 60,
      TTL: 60,
      Threshold: { Request: 120 },
      OnHit: false,
    },
  });
  mockWafAdd('http_whitelist', {
    Name: 'office-allowlist',
    Status: 'on',
    Type: 'http_whitelist',
    Expression: '(ip.src in {"203.0.113.0/24"})',
    Actions: { Bypass: { Skip: 'all' } },
  });
  mockWafAdd('ip_access_rule', {
    Name: 'block-datacenter',
    Status: 'on',
    Type: 'ip',
    Value: '198.51.100.0/24',
    Action: 'deny',
    Notes: '机房 IP 段',
  });
  mockWafAdd('ip_access_rule', {
    Name: 'monitor-partner',
    Status: 'on',
    Type: 'ip',
    Value: '192.0.2.10',
    Action: 'monitor',
  });
  for (const [type, level, action] of [
    [11, 2, 'deny'],
    [12, 2, 'deny'],
    [27, 1, 'monitor'],
  ] as Array<[number, number, string]>) {
    mockWafAdd('http_managed', {
      Name: `managed-${type}`,
      Status: 'on',
      Type: 'http_managed',
      Expression: 'true',
      ManagedRulesets: [{ AttackType: type, ProtectionLevel: level, Action: action }],
    });
  }
  mockWafAdd('http_security_level_rule', {
    Name: 'security-level',
    Status: 'on',
    Type: 'http_security_level_rule',
    SecurityLevel: { Value: 'medium' },
  });
  mockWafAdd('http_anti_scan', {
    Name: 'scan-tools',
    Status: 'on',
    Type: 'http_scan_tools',
    ManagedList: 'intelligence_scan_tools',
    Expression: 'true',
    Action: 'deny',
  });
}
seedMockWaf();

let mockPoolSeq = 500;
let mockLbSeq = 600;
let mockWaitingSeq = 700;
let mockWaitingEventSeq = 7100;
let mockWaitingRuleSeq = 7200;
let mockL4Seq = 800;

const mockOriginPools: any[] = [
  {
    Id: 101,
    Name: 'primary',
    Enabled: true,
    Origins: [
      { Name: 'origin-a', Address: '1.2.3.4', Weight: 100, Enabled: true, Type: 'ip_domain', IpVersionPolicy: 'round_robin' },
      { Name: 'origin-b', Address: 'origin.example.com', Weight: 50, Enabled: true, Type: 'ip_domain', IpVersionPolicy: 'round_robin' },
    ],
  },
  {
    Id: 102,
    Name: 'backup',
    Enabled: true,
    Origins: [{ Name: 'origin-c', Address: '5.6.7.8', Weight: 100, Enabled: true, Type: 'ip_domain', IpVersionPolicy: 'ipv4_first' }],
  },
];

const mockLoadBalancers: any[] = [
  {
    Id: 601,
    Name: 'lb.example.com',
    Enabled: true,
    Description: '主站负载均衡',
    DefaultPools: [101],
    FallbackPool: 102,
    SteeringPolicy: 'order',
    SessionAffinity: 'ip',
    Ttl: 30,
    AdaptiveRouting: { FailoverAcrossPools: true, OriginLevelRetry: false },
    Monitor: {
      Type: 'HTTP',
      Method: 'GET',
      Path: '/',
      Port: 80,
      Interval: 60,
      Timeout: 5,
      ExpectedCodes: '200',
      FollowRedirects: false,
      ConsecutiveUp: 3,
      ConsecutiveDown: 5,
      MonitoringRegion: 'Global',
    },
  },
];

const mockWaitingRooms: any[] = [
  {
    WaitingRoomId: 701,
    Name: 'checkout-queue',
    Enable: 'on',
    QueueAllEnable: 'off',
    HostNameAndPath: [{ Subdomain: '', Domain: 'shop.example.com', Path: '/checkout' }],
    CookieName: '__esa_waiting_room',
    TotalActiveUsers: '200',
    NewUsersPerMinute: '20',
    SessionDuration: '10',
    DisableSessionRenewalEnable: 'off',
    QueuingMethod: 'fifo',
    QueuingStatusCode: '429',
    JsonResponseEnable: 'on',
    WaitingRoomType: 'default',
    Language: 'zhcn',
    Description: '大促结算排队',
  },
];

const mockWaitingEvents: any[] = [
  {
    WaitingRoomEventId: 7101,
    WaitingRoomId: 701,
    Name: 'double-11',
    Enable: 'on',
    TotalActiveUsers: '500',
    NewUsersPerMinute: '50',
    SessionDuration: '15',
    StartTime: '2026-11-10T20:00:00Z',
    EndTime: '2026-11-11T02:00:00Z',
    QueuingMethod: 'fifo',
    QueuingStatusCode: '429',
    WaitingRoomType: 'default',
  },
];

const mockWaitingRules: any[] = [
  {
    WaitingRoomRuleId: 7201,
    WaitingRoomId: 701,
    RuleName: 'checkout-path',
    RuleEnable: 'on',
    Rule: '(http.request.uri.path starts_with "/checkout")',
  },
];

const mockL4Apps: any[] = [
  {
    ApplicationId: 801,
    RecordName: 'l4.example.com',
    RulesCount: 2,
    Status: 'online',
    Cname: 'l4.example.com.esa-cn.com',
    Rules: [
      { Protocol: 'TCP', EdgePort: '3306', SourceType: 'ip', Source: '10.0.0.8', SourcePort: '3306', ClientIPPassThroughMode: 'PPv2', Comment: 'MySQL' },
      { Protocol: 'UDP', EdgePort: '53', SourceType: 'domain', Source: 'dns.example.com', SourcePort: '53', ClientIPPassThroughMode: 'SPP', Comment: 'DNS' },
    ],
    IpAccessRule: 'on',
    Ipv6: 'off',
    CrossBorderOptimization: 'on',
    StaticIp: 'off',
    KeepAliveProtection: 'on',
  },
];

let mockRoutineRouteSeq = 100;
const mockRoutineRoutes: any[] = [
  {
    ConfigId: 1,
    RoutineName: 'demo-fn',
    RouteName: 'demo-route',
    RouteEnable: 'on',
    Rule: '(http.host eq "example.com")',
    Bypass: 'off',
    Sequence: 0,
    Fallback: 'on',
    Timeout: '30',
  },
];

const mockUserRoutines: any[] = [
  { Name: 'demo-fn', Description: '演示边缘函数', HasAssets: false, ModifiedTime: '2026-10-20T08:00:00Z' },
];

const mockKvNamespaces: any[] = [
  { Namespace: 'demo-kv', Description: '演示命名空间', CreatedTime: '2026-10-01T10:00:00Z' },
];
const mockKvStore: Record<string, any[]> = {
  'demo-kv': [
    { Key: 'greeting', Value: 'hello esa', Expiration: '', ExpirationTtl: 3600 },
    { Key: 'feature-flag', Value: 'on', Expiration: '', ExpirationTtl: 0 },
  ],
};

let mockSliderSeq = 1;
const mockSliderPages: any[] = [
  { Id: 1, Name: 'default-slider', ForceLanguage: 'auto', SiteIds: ['1000000001'], Configs: {}, CustomContent: '' },
];

let mockListSeq = 1;
const mockGlobalLists: any[] = [
  {
    Id: 1,
    Name: 'trusted-ips',
    Kind: 'ip',
    Description: '可信来源 IP',
    Items: [
      { Value: '203.0.113.10', Description: '办公出口' },
      { Value: '198.51.100.20', Description: '监控节点' },
    ],
  },
];

let mockSceneSeq = 1;
const mockScenePolicies: any[] = [
  {
    PolicyId: 1,
    Name: 'double-11',
    Template: 'major_event',
    StartTime: '2026-11-10T20:00:00Z',
    EndTime: '2026-11-11T02:00:00Z',
    SiteIds: '1000000001',
    Status: 'enabled',
  },
];

let mockPageSeq = 1;
const mockCustomPages: any[] = [
  { Id: 1, Name: 'block-page', Description: '默认拦截页', ContentType: 'text/html', Content: '<html><body>Blocked</body></html>', SiteIds: ['1000000001'] },
];

let mockGlobalWafSeq = 1;
const mockGlobalWafRulesets: any[] = [
  {
    Id: 1,
    Name: 'global-baseline',
    Phase: 'http_custom',
    Status: 'on',
    Expression: '(http.host eq "demo-esa.com")',
    Description: '账户级基础防护',
    Shared: 'on',
    Rules: [{ Name: 'block-bad-bot', Action: 'deny', Expression: '(http.user_agent contains "badbot")' }],
  },
];

const mockUserDeliveryTasks: any[] = [
  { TaskName: 'access-to-sls', BusinessType: 'dcdn_log_access_l1', DeliveryType: 'sls', FieldName: 'requests,bytes', Status: 'online', DiscardRate: 0, Details: {} },
];

const mockResourcePackages: any[] = [
  { PackageId: 'pkg-demo-1', PackageName: 'ESA 流量包', Total: '1000', Used: '120', Unit: 'GB', ExpireTime: '2027-10-01T00:00:00Z' },
];

let mockCacheTag = { TagName: 'edge-tag', CaseInsensitive: 'off' };
let mockDevMode = 'off';
let mockPerfCollection = 'off';

function mockEsaAction(action: string, params: Record<string, any>): any {
  const now = '2026-10-22 10:00:00';
  const records = [
    { RecordId: 1, RecordName: 'www', Type: 'CNAME', Data: { Value: 'origin.example.com' }, Ttl: 1, Proxied: true, Comment: '主站' },
    { RecordId: 2, RecordName: '@', Type: 'A', Data: { Value: '1.2.3.4' }, Ttl: 600, Proxied: true, Comment: '' },
  ];
  const wafRows = (phase: string) => mockWafStore.filter((r) => r.Phase === phase);
  switch (action) {
    case 'GetSite':
      return { SiteModel: { SiteName: '06162636.xyz', PlanName: 'Entrance', Status: 'active' } };
    case 'ListRecords':
      return { Records: records, TotalCount: records.length, PageNumber: 1, PageSize: 100 };
    case 'ListCertificates':
      return {
        Result: [{ Id: 'cert-1', Name: '06162636.xyz', Type: 'free', Status: 'active', NotAfter: '2027-01-01' }],
        TotalCount: 1,
      };
    case 'ListClientCertificates':
    case 'ListSiteOriginClientCertificates':
      return { Result: [], TotalCount: 0 };
    case 'GetCertificateQuota':
      return { Quota: 10, QuotaUsage: 1, Type: params.Type || 'free' };
    case 'ApplyCertificate':
      return { Result: [{ Domain: String(params.Domains || '').split(',')[0], Status: 'pending' }], TotalCount: 1 };
    case 'GetCnameFlattening':
      return { FlattenMode: 'flatten_at_root' };
    case 'GetTieredCache':
      return { CacheArchitectureMode: 'edge' };
    case 'GetCacheReserve':
      return { Enable: 'off', CacheReserveInstanceId: '' };
    case 'GetPurgeQuota':
      return { Quota: '1000', Usage: '12', Quota30Day: '30000', Usage30Day: '120' };
    case 'DescribePurgeTasks':
    case 'DescribePreloadTasks':
      return {
        Tasks: [{ TaskId: 'task-demo', Type: 'file', Status: 'Complete', Progress: 100, CreateTime: now }],
        TotalCount: 1,
      };
    case 'ListOriginPools':
      return { OriginPools: mockOriginPools, TotalCount: mockOriginPools.length, PageNumber: 1, PageSize: 100 };
    case 'GetOriginPool': {
      const row = mockOriginPools.find((p) => Number(p.Id) === Number(params.Id));
      return row ? { ...row, RequestId: 'mock-get-origin-pool' } : { RequestId: 'mock-get-origin-pool' };
    }
    case 'CreateOriginPool': {
      const row = {
        Id: ++mockPoolSeq,
        Name: params.Name,
        Enabled: params.Enabled !== false,
        Origins: Array.isArray(params.Origins) ? params.Origins : [],
      };
      mockOriginPools.push(row);
      return { Id: row.Id, RequestId: 'mock-create-origin-pool' };
    }
    case 'UpdateOriginPool': {
      const row = mockOriginPools.find((p) => Number(p.Id) === Number(params.Id));
      if (row) {
        if (params.Enabled !== undefined) row.Enabled = params.Enabled;
        if (Array.isArray(params.Origins)) row.Origins = params.Origins;
      }
      return { RequestId: 'mock-update-origin-pool' };
    }
    case 'DeleteOriginPool': {
      const i = mockOriginPools.findIndex((p) => Number(p.Id) === Number(params.Id));
      if (i >= 0) mockOriginPools.splice(i, 1);
      return { RequestId: 'mock-delete-origin-pool' };
    }
    case 'ListLoadBalancers':
      return { LoadBalancers: mockLoadBalancers, TotalCount: mockLoadBalancers.length, PageNumber: 1, PageSize: 100 };
    case 'GetLoadBalancer': {
      const row = mockLoadBalancers.find((l) => Number(l.Id) === Number(params.Id));
      return row ? { ...row, RequestId: 'mock-get-load-balancer' } : { RequestId: 'mock-get-load-balancer' };
    }
    case 'CreateLoadBalancer': {
      const row = { ...params, Id: ++mockLbSeq };
      mockLoadBalancers.push(row);
      return { Id: row.Id, RequestId: 'mock-create-load-balancer' };
    }
    case 'UpdateLoadBalancer': {
      const row = mockLoadBalancers.find((l) => Number(l.Id) === Number(params.Id));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-load-balancer' };
    }
    case 'DeleteLoadBalancer': {
      const i = mockLoadBalancers.findIndex((l) => Number(l.Id) === Number(params.Id));
      if (i >= 0) mockLoadBalancers.splice(i, 1);
      return { RequestId: 'mock-delete-load-balancer' };
    }
    case 'ListWafRules': {
      const phase = String(params.Phase || '');
      let rows = wafRows(phase);
      const like = params.QueryArgs?.NameLike || params.QueryArgs?.IdNameLike;
      if (like) rows = rows.filter((r) => String(r.Name || '').toLowerCase().includes(String(like).toLowerCase()));
      return {
        Rules: rows,
        TotalCount: rows.length,
        SiteUsage: rows.length,
        InstanceUsage: rows.length,
        PageNumber: Number(params.PageNumber || 1),
        PageSize: Number(params.PageSize || 20),
      };
    }
    case 'GetWafRule': {
      const row = mockWafStore.find((r) => Number(r.Id) === Number(params.Id));
      return row ? { ...row, RequestId: 'mock-get-waf-rule' } : { RequestId: 'mock-get-waf-rule' };
    }
    case 'CreateWafRule': {
      const phase = String(params.Phase || '');
      const row = mockWafAdd(phase, params.Config || {}, params.RulesetId);
      return { RequestId: 'mock-create-waf-rule', Id: row.Id, RulesetId: row.RulesetId };
    }
    case 'UpdateWafRule': {
      const row = mockWafStore.find((r) => Number(r.Id) === Number(params.Id));
      if (row) {
        if (params.Config && typeof params.Config === 'object') {
          row.Config = { ...(row.Config || {}), ...params.Config };
          if (params.Config.Name) row.Name = params.Config.Name;
        }
        if (params.Status) {
          row.Status = params.Status;
          row.Config = { ...(row.Config || {}), Status: params.Status };
        }
      }
      return { RequestId: 'mock-update-waf-rule' };
    }
    case 'DeleteWafRule': {
      const i = mockWafStore.findIndex((r) => Number(r.Id) === Number(params.Id));
      if (i >= 0) mockWafStore.splice(i, 1);
      return { RequestId: 'mock-delete-waf-rule' };
    }
    case 'ListWafRulesets': {
      const phase = String(params.Phase || 'http_custom');
      const id = ensureMockRuleset(phase);
      return { Rulesets: [{ Id: id, Name: `${phase}-ruleset`, Phase: phase }], TotalCount: 1, RequestId: 'mock-list-waf-rulesets' };
    }
    case 'CreateWafRuleset': {
      const phase = String(params.Phase || 'http_custom');
      const id = ensureMockRuleset(phase);
      return { Id: id, RulesetId: id, RequestId: 'mock-create-waf-ruleset' };
    }
    case 'ListWafManagedRules': {
      const type = Number(params.AttackType || 0);
      const total = mockManagedCounts[type] ?? 0;
      const rows = Array.from({ length: total }).map((_, i) => ({
        Id: 20000000 + type * 100 + i,
        Name: `managed-${type}-${i + 1}`,
        AttackType: type,
        Status: 'on',
        Action: 'deny',
      }));
      return { Rules: rows, TotalCount: total, PageNumber: 1, PageSize: Number(params.PageSize || 20) };
    }
    case 'BatchCreateWafRules': {
      const phase = String(params.Phase || 'http_anti_scan');
      const shared = params.Shared && typeof params.Shared === 'object' ? params.Shared : {};
      const configs = Array.isArray(params.Configs) ? params.Configs : [];
      const ids = configs.map((c: any) => mockWafAdd(phase, { ...shared, ...c }, params.RulesetId).Id);
      return { RequestId: 'mock-batch-create-waf-rules', Ids: ids };
    }
    case 'BatchUpdateWafRules': {
      return { RequestId: 'mock-batch-update-waf-rules' };
    }
    case 'ListWafTemplateRules':
      return {
        Rules: [
          { Id: 1, Name: '目录遍历扫描防护', Type: 'http_directory_traversal', Phase: 'http_anti_scan' },
          { Id: 2, Name: '常见扫描工具防护', Type: 'http_scan_tools', Phase: 'http_anti_scan' },
        ],
        RequestId: 'mock-list-waf-template-rules',
      };
    case 'ListWafPhases':
      return {
        Phases: ['http_custom', 'http_ratelimit', 'http_managed', 'http_anti_scan', 'http_whitelist', 'ip_access_rule', 'http_security_level_rule'].map(
          (p) => ({ Phase: p, RulesetId: ensureMockRuleset(p) }),
        ),
        RequestId: 'mock-list-waf-phases',
      };
    case 'GetWafQuota':
      return { Quota: { CustomRules: 50, RateLimitRules: 3, WhitelistRules: 3, IpAccessRules: 300, ManagedRules: 100 }, RequestId: 'mock-waf-quota' };
    case 'GetSiteWafSettings':
      return { Settings: { SecurityLevel: 'medium', BotProtection: true, ClientIpHeader: '' } };
    case 'GetWafBotAppKey':
      return { AppKey: 'demo-bot-appkey' };
    case 'ListBotInstances':
      return { Instances: [], TotalCount: 0 };
    case 'ListDDoSInstances':
      return { Instances: [], TotalCount: 0 };
    case 'DescribeHttpDDoSAttackProtection':
      return { Mode: 'normal', Level: 'default' };
    case 'ListCustomHostnames':
      return {
        Hostnames: [{ Id: 1, Hostname: 'saas.example.com', Status: 'active', RecordId: 1, SslFlag: 'on', CertType: 'free' }],
        TotalCount: 1,
      };
    case 'ListSiteDeliveryTasks':
      return { Tasks: [], TotalCount: 0 };
    case 'ListVersions':
      return { SiteVersionList: [{ Version: 0, Description: '生产版本', CreateTime: now }] };
    case 'ListUserRatePlanInstances':
      return { Instances: ESA_PLAN_INSTANCES, TotalCount: ESA_PLAN_INSTANCES.length, RequestId: 'mock-rate-plans' };
    case 'ListUserRoutines':
      return { Routines: mockUserRoutines, TotalCount: mockUserRoutines.length, RequestId: 'mock-list-routines' };
    case 'CreateRoutine': {
      const row = { Name: params.Name, Description: params.Description || '', HasAssets: params.HasAssets === true, ModifiedTime: now };
      mockUserRoutines.push(row);
      return { RequestId: 'mock-create-routine' };
    }
    case 'UpdateRoutineConfigDescription': {
      const row = mockUserRoutines.find((r) => r.Name === params.Name);
      if (row) row.Description = params.Description || '';
      return { RequestId: 'mock-update-routine' };
    }
    case 'DeleteRoutine': {
      const i = mockUserRoutines.findIndex((r) => r.Name === params.Name);
      if (i >= 0) mockUserRoutines.splice(i, 1);
      return { RequestId: 'mock-delete-routine' };
    }
    case 'GetKvAccount':
    case 'DescribeKvAccountStatus':
      return { Namespaces: mockKvNamespaces, Enabled: true, RequestId: 'mock-kv-account' };
    case 'CreateKvNamespace': {
      mockKvNamespaces.push({ Namespace: params.Namespace, Description: params.Description || '', CreatedTime: now });
      mockKvStore[params.Namespace] = mockKvStore[params.Namespace] || [];
      return { RequestId: 'mock-create-kv-namespace' };
    }
    case 'DeleteKvNamespace': {
      const i = mockKvNamespaces.findIndex((n) => n.Namespace === params.Namespace);
      if (i >= 0) mockKvNamespaces.splice(i, 1);
      delete mockKvStore[params.Namespace];
      return { RequestId: 'mock-delete-kv-namespace' };
    }
    case 'ListKvs':
      return { Kvs: mockKvStore[params.Namespace] || [], TotalCount: (mockKvStore[params.Namespace] || []).length, RequestId: 'mock-list-kvs' };
    case 'PutKv': {
      const list = (mockKvStore[params.Namespace] = mockKvStore[params.Namespace] || []);
      const row = list.find((k) => k.Key === params.Key);
      const value = { Key: params.Key, Value: params.Value, ExpirationTtl: params.ExpirationTtl || 0 };
      if (row) Object.assign(row, value);
      else list.push(value);
      return { RequestId: 'mock-put-kv' };
    }
    case 'DeleteKv': {
      const list = mockKvStore[params.Namespace] || [];
      const i = list.findIndex((k) => k.Key === params.Key);
      if (i >= 0) list.splice(i, 1);
      return { RequestId: 'mock-delete-kv' };
    }
    case 'ListSliderCaptchaPages':
      return { Pages: mockSliderPages, TotalCount: mockSliderPages.length, RequestId: 'mock-list-slider-pages' };
    case 'CreateSliderCaptchaPage': {
      const row = { ...params, Id: ++mockSliderSeq };
      mockSliderPages.push(row);
      return { Id: row.Id, RequestId: 'mock-create-slider-page' };
    }
    case 'UpdateSliderCaptchaPage': {
      const row = mockSliderPages.find((p) => Number(p.Id) === Number(params.Id));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-slider-page' };
    }
    case 'DeleteSliderCaptchaPage': {
      const i = mockSliderPages.findIndex((p) => Number(p.Id) === Number(params.Id));
      if (i >= 0) mockSliderPages.splice(i, 1);
      return { RequestId: 'mock-delete-slider-page' };
    }
    case 'ListLists':
      return { Lists: mockGlobalLists, TotalCount: mockGlobalLists.length, RequestId: 'mock-list-lists' };
    case 'CreateList': {
      const row = { ...params, Id: ++mockListSeq };
      mockGlobalLists.push(row);
      return { Id: row.Id, RequestId: 'mock-create-list' };
    }
    case 'UpdateList': {
      const row = mockGlobalLists.find((l) => Number(l.Id) === Number(params.Id));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-list' };
    }
    case 'DeleteList': {
      const i = mockGlobalLists.findIndex((l) => Number(l.Id) === Number(params.Id));
      if (i >= 0) mockGlobalLists.splice(i, 1);
      return { RequestId: 'mock-delete-list' };
    }
    case 'ListUserWafRulesets':
      return { Rulesets: mockGlobalWafRulesets, TotalCount: mockGlobalWafRulesets.length, RequestId: 'mock-list-global-waf' };
    case 'CreateUserWafRuleset': {
      const row = { ...params, Id: ++mockGlobalWafSeq };
      mockGlobalWafRulesets.push(row);
      return { Id: row.Id, RequestId: 'mock-create-global-waf' };
    }
    case 'UpdateUserWafRuleset': {
      const row = mockGlobalWafRulesets.find((r) => Number(r.Id) === Number(params.Id));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-global-waf' };
    }
    case 'DeleteUserWafRuleset': {
      const i = mockGlobalWafRulesets.findIndex((r) => Number(r.Id) === Number(params.Id));
      if (i >= 0) mockGlobalWafRulesets.splice(i, 1);
      return { RequestId: 'mock-delete-global-waf' };
    }
    case 'DescribeCustomScenePolicies':
      return { Policies: mockScenePolicies, TotalCount: mockScenePolicies.length, RequestId: 'mock-list-scene-policies' };
    case 'CreateCustomScenePolicy': {
      const row = { ...params, PolicyId: ++mockSceneSeq, Status: 'enabled' };
      mockScenePolicies.push(row);
      return { PolicyId: row.PolicyId, RequestId: 'mock-create-scene-policy' };
    }
    case 'UpdateCustomScenePolicy': {
      const row = mockScenePolicies.find((p) => Number(p.PolicyId) === Number(params.PolicyId));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-scene-policy' };
    }
    case 'DeleteCustomScenePolicy': {
      const i = mockScenePolicies.findIndex((p) => Number(p.PolicyId) === Number(params.PolicyId));
      if (i >= 0) mockScenePolicies.splice(i, 1);
      return { RequestId: 'mock-delete-scene-policy' };
    }
    case 'EnableCustomScenePolicy':
    case 'DisableCustomScenePolicy': {
      const row = mockScenePolicies.find((p) => Number(p.PolicyId) === Number(params.PolicyId));
      if (row) row.Status = action === 'EnableCustomScenePolicy' ? 'enabled' : 'disabled';
      return { RequestId: 'mock-toggle-scene-policy' };
    }
    case 'ListPages':
      return { Pages: mockCustomPages, TotalCount: mockCustomPages.length, RequestId: 'mock-list-pages' };
    case 'CreatePage': {
      const row = { ...params, Id: ++mockPageSeq };
      mockCustomPages.push(row);
      return { Id: row.Id, RequestId: 'mock-create-page' };
    }
    case 'UpdatePage': {
      const row = mockCustomPages.find((p) => Number(p.Id) === Number(params.Id));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-page' };
    }
    case 'DeletePage': {
      const i = mockCustomPages.findIndex((p) => Number(p.Id) === Number(params.Id));
      if (i >= 0) mockCustomPages.splice(i, 1);
      return { RequestId: 'mock-delete-page' };
    }
    case 'ListUserDeliveryTasks':
      return { Tasks: mockUserDeliveryTasks, TotalCount: mockUserDeliveryTasks.length, RequestId: 'mock-list-user-delivery' };
    case 'CreateUserDeliveryTask': {
      const row = { ...params, Status: 'online' };
      mockUserDeliveryTasks.push(row);
      return { RequestId: 'mock-create-user-delivery' };
    }
    case 'UpdateUserDeliveryTask': {
      const row = mockUserDeliveryTasks.find((t) => t.TaskName === params.TaskName);
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-user-delivery' };
    }
    case 'DeleteUserDeliveryTask': {
      const i = mockUserDeliveryTasks.findIndex((t) => t.TaskName === params.TaskName);
      if (i >= 0) mockUserDeliveryTasks.splice(i, 1);
      return { RequestId: 'mock-delete-user-delivery' };
    }
    case 'UpdateUserDeliveryTaskStatus': {
      const row = mockUserDeliveryTasks.find((t) => t.TaskName === params.TaskName);
      if (row) row.Status = params.Method === 'off' ? 'offline' : 'online';
      return { RequestId: 'mock-update-user-delivery-status' };
    }
    case 'DescribeUserResourcePackage':
      return { Packages: mockResourcePackages, TotalCount: mockResourcePackages.length, RequestId: 'mock-resource-packages' };
    case 'ListESAIPInfo':
      return { IPInfo: [{ IP: String(params.VipInfo || '').split(',')[0], IsEsa: true }], RequestId: 'mock-esa-ip-info' };
    case 'ListRoutineRoutes':
      return {
        Configs: mockRoutineRoutes.filter((r) => !params.RoutineName || r.RoutineName === params.RoutineName),
        TotalCount: mockRoutineRoutes.length,
      };
    case 'CreateRoutineRoute': {
      const row = { ...params, ConfigId: ++mockRoutineRouteSeq };
      mockRoutineRoutes.push(row);
      return { ConfigId: row.ConfigId, RequestId: 'mock-create-routine-route' };
    }
    case 'UpdateRoutineRoute': {
      const row = mockRoutineRoutes.find((r) => Number(r.ConfigId) === Number(params.ConfigId));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-routine-route' };
    }
    case 'DeleteRoutineRoute': {
      const i = mockRoutineRoutes.findIndex((r) => Number(r.ConfigId) === Number(params.ConfigId));
      if (i >= 0) mockRoutineRoutes.splice(i, 1);
      return { RequestId: 'mock-delete-routine-route' };
    }
    case 'ListCompressionRules':
      return {
        Configs: [{ ConfigId: 1, RuleName: 'default-compress', Gzip: 'on', Brotli: 'on', Zstd: 'off', RuleEnable: 'on', Sequence: 0 }],
        TotalCount: 1,
      };
    case 'ListNetworkOptimizations':
      return {
        Configs: [
          {
            ConfigId: 1,
            RuleName: 'default-network',
            SmartRouting: 'off',
            Http2Origin: 'on',
            Websocket: 'on',
            Grpc: 'off',
            UploadMaxFilesize: '100',
            RuleEnable: 'on',
          },
        ],
        TotalCount: 1,
      };
    case 'ListWaitingRooms':
      return { WaitingRooms: mockWaitingRooms, TotalCount: mockWaitingRooms.length };
    case 'CreateWaitingRoom': {
      const row = { ...params, WaitingRoomId: ++mockWaitingSeq };
      mockWaitingRooms.push(row);
      return { WaitingRoomId: row.WaitingRoomId, RequestId: 'mock-create-waiting-room' };
    }
    case 'UpdateWaitingRoom': {
      const row = mockWaitingRooms.find((r) => Number(r.WaitingRoomId) === Number(params.WaitingRoomId));
      if (row) Object.assign(row, params);
      return { RequestId: 'mock-update-waiting-room' };
    }
    case 'DeleteWaitingRoom': {
      const i = mockWaitingRooms.findIndex((r) => Number(r.WaitingRoomId) === Number(params.WaitingRoomId));
      if (i >= 0) mockWaitingRooms.splice(i, 1);
      return { RequestId: 'mock-delete-waiting-room' };
    }
    case 'ListWaitingRoomEvents':
      return {
        WaitingRoomEvents: mockWaitingEvents.filter((r) => Number(r.WaitingRoomId) === Number(params.WaitingRoomId)),
        TotalCount: mockWaitingEvents.length,
      };
    case 'CreateWaitingRoomEvent': {
      const row = { ...params, WaitingRoomEventId: ++mockWaitingEventSeq };
      mockWaitingEvents.push(row);
      return { WaitingRoomEventId: row.WaitingRoomEventId, RequestId: 'mock-create-waiting-room-event' };
    }
    case 'DeleteWaitingRoomEvent': {
      const i = mockWaitingEvents.findIndex((r) => Number(r.WaitingRoomEventId) === Number(params.WaitingRoomEventId));
      if (i >= 0) mockWaitingEvents.splice(i, 1);
      return { RequestId: 'mock-delete-waiting-room-event' };
    }
    case 'ListWaitingRoomRules':
      return {
        WaitingRoomRules: mockWaitingRules.filter((r) => Number(r.WaitingRoomId) === Number(params.WaitingRoomId)),
        TotalCount: mockWaitingRules.length,
      };
    case 'CreateWaitingRoomRule': {
      const row = { ...params, WaitingRoomRuleId: ++mockWaitingRuleSeq };
      mockWaitingRules.push(row);
      return { WaitingRoomRuleId: row.WaitingRoomRuleId, RequestId: 'mock-create-waiting-room-rule' };
    }
    case 'DeleteWaitingRoomRule': {
      const i = mockWaitingRules.findIndex((r) => Number(r.WaitingRoomRuleId) === Number(params.WaitingRoomRuleId));
      if (i >= 0) mockWaitingRules.splice(i, 1);
      return { RequestId: 'mock-delete-waiting-room-rule' };
    }
    case 'ListTransportLayerApplications':
      return { Applications: mockL4Apps, TotalCount: mockL4Apps.length, PageNumber: 1, PageSize: 100 };
    case 'GetTransportLayerApplication': {
      const row = mockL4Apps.find((a) => Number(a.ApplicationId) === Number(params.ApplicationId));
      return row ? { ...row, Rules: (row.Rules || []).map((r: any) => ({ ...r })), RequestId: 'mock-get-l4-app' } : { RequestId: 'mock-get-l4-app' };
    }
    case 'CreateTransportLayerApplication': {
      const row = {
        ...params,
        ApplicationId: ++mockL4Seq,
        RulesCount: Array.isArray(params.Rules) ? params.Rules.length : 0,
        Status: 'online',
        Cname: `${params.RecordName || 'l4'}.esa-cn.com`,
      };
      mockL4Apps.push(row);
      return { ApplicationId: row.ApplicationId, RequestId: 'mock-create-l4-app' };
    }
    case 'UpdateTransportLayerApplication': {
      const row = mockL4Apps.find((a) => Number(a.ApplicationId) === Number(params.ApplicationId));
      if (row) {
        Object.assign(row, params);
        row.RulesCount = Array.isArray(row.Rules) ? row.Rules.length : 0;
      }
      return { RequestId: 'mock-update-l4-app' };
    }
    case 'DeleteTransportLayerApplication': {
      const i = mockL4Apps.findIndex((a) => Number(a.ApplicationId) === Number(params.ApplicationId));
      if (i >= 0) mockL4Apps.splice(i, 1);
      return { RequestId: 'mock-delete-l4-app' };
    }
    case 'GetCacheTag':
      return { ...mockCacheTag, SiteVersion: 0, RequestId: 'mock-get-cache-tag' };
    case 'UpdateCacheTag':
      mockCacheTag = { TagName: params.TagName || '', CaseInsensitive: params.CaseInsensitive || 'off' };
      return { RequestId: 'mock-update-cache-tag' };
    case 'GetDevelopmentMode':
      return { Enable: mockDevMode, RequestId: 'mock-get-dev-mode' };
    case 'UpdateDevelopmentMode':
      mockDevMode = params.Enable || 'off';
      return { RequestId: 'mock-update-dev-mode' };
    case 'GetPerformanceDataCollection':
      return { Enable: mockPerfCollection, RequestId: 'mock-get-perf' };
    case 'UpdatePerformanceDataCollection':
      mockPerfCollection = params.Enable || 'off';
      return { RequestId: 'mock-update-perf' };
    case 'ListInstanceQuotasWithUsage': {
      const quotas = [
        { QuotaName: 'customHttpCert', QuotaValue: '10', Usage: '2' },
        { QuotaName: 'waiting_room', QuotaValue: '2', Usage: '1' },
        { QuotaName: 'https|rule_quota', QuotaValue: '50', Usage: '8' },
        { QuotaName: 'cache_rules|rule_quota', QuotaValue: '100', Usage: '24' },
        { QuotaName: 'configuration_rules|rule_quota', QuotaValue: '200', Usage: '36' },
        { QuotaName: 'redirect_rules|rule_quota', QuotaValue: '50', Usage: '4' },
        { QuotaName: 'compression_rules|rule_quota', QuotaValue: '20', Usage: '2' },
        { QuotaName: 'origin_rules|rule_quota', QuotaValue: '50', Usage: '6' },
        { QuotaName: 'transition_rule', QuotaValue: '20', Usage: '0' },
      ];
      return { Quotas: quotas, Status: 'online', RequestId: 'mock-quota-usage' };
    }
    case 'DescribeSiteTimeSeriesData':
    case 'DescribeSiteWafTimeSeriesData':
      return {
        Data: [],
        SummarizedData: [{ Field: 'requests', Value: 12345 }],
        StartTime: params.StartTime,
        EndTime: params.EndTime,
        Interval: Number(params.Interval || 3600),
      };
    case 'DescribeSiteTopData':
    case 'DescribeSiteWafTopData':
      return { Data: [{ Name: 'example.com', Value: 1000 }], StartTime: params.StartTime, EndTime: params.EndTime };
    case 'TraceSite':
      return { RequestId: 'trace-demo', Url: params.Url, MatchedRules: [{ RuleName: 'demo-route' }], CacheStatus: 'HIT' };
    case 'PurgeCaches':
    case 'PreloadCaches':
      return { TaskId: 'task-demo' };
    default:
      return { RequestId: 'demo-request', Result: 'ok' };
  }
}

export function installMock() {
  if (import.meta.env.VITE_MOCK !== 'true') return;

  const orig = window.fetch.bind(window);
  window.fetch = async (input: any, init?: any): Promise<Response> => {
    const url: string = typeof input === 'string' ? input : input?.url;
    if (typeof url !== 'string' || !url.includes('/api/')) return orig(input, init);

    const method = String(init?.method || (typeof input !== 'string' ? input?.method : 'GET') || 'GET').toUpperCase();
    const path = url.slice(url.indexOf('/api')).split('?')[0];
    const q = new URLSearchParams(url.split('?')[1] || '');
    const aid = Number(q.get('aid') || 0);
    const json = (data: any, code = 0, msg = 'ok') =>
      new Response(JSON.stringify({ code, data, msg }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    if (path === '/api/setup/status') return json({ installed: true });

    // 预览用登录：任意账号密码即可进入（展示全新登录页 → 登录 → 控制塔）
    if (method === 'POST' && (path === '/api/auth/login' || path === '/api/auth/totp')) {
      return json({ token: 'mock-token', user: MOCK_USER }, 0, 'ok');
    }

    if (method === 'GET') {
      // 域名下的解析记录
      const recMatch = path.match(/^\/api\/domains\/(\d+)\/records$/);
      if (recMatch) {
        const did = Number(recMatch[1]);
        let list = RECORDS.filter((r) => r.did === did);
        const kw = String(q.get('keyword') || '').trim().toLowerCase();
        if (kw) list = list.filter((r) => `${r.Name} ${r.Value} ${r.Remark || ''}`.toLowerCase().includes(kw));
        const ty = String(q.get('type') || '');
        if (ty) list = list.filter((r) => String(r.Type).toUpperCase() === ty.toUpperCase());
        const ln = String(q.get('line') || '');
        if (ln) list = list.filter((r) => r.Line === ln);
        const st = String(q.get('status') || '');
        if (st) list = list.filter((r) => String(r.Status) === st);
        const pg = Math.max(1, Number(q.get('page') || 1));
        const ps = Math.max(1, Number(q.get('pagesize') || 50));
        const total = list.length;
        return json({
          list: list.slice((pg - 1) * ps, pg * ps),
          total,
          _access: { admin: true, readonly: false, writable: true },
        });
      }
      const linesMatch = path.match(/^\/api\/domains\/(\d+)\/lines$/);
      if (linesMatch) return json({ 默认: '默认', 电信: '电信', 联通: '联通', 移动: '移动', 境内: '境内', 境外: '境外' });
      const quickMatch = path.match(/^\/api\/domains\/(\d+)\/quickinfo$/);
      if (quickMatch) return json({ minTTL: 600, defaultLine: '默认' });
      const weightMatch = path.match(/^\/api\/domains\/(\d+)\/weight$/);
      if (weightMatch) {
        const did = Number(weightMatch[1]);
        const pool = did === 105 ? WEIGHT_ROWS : did === 101 ? WEIGHT_ROWS_101 : [];
        return json({ list: pool, total: pool.length });
      }
      // 单个域名信息
      const domMatch = path.match(/^\/api\/domains\/(\d+)$/);
      if (domMatch) return json(DOMAINS.find((d) => d.id === Number(domMatch[1])) || DOMAINS[0]);

      if (path === '/api/cdn/statistics/overview') return json(buildStatOverview());
      if (path === '/api/cdn/statistics/traffic') {
        const q = new URLSearchParams(url.split('?')[1] || '');
        return json(buildTraffic(String(q.get('range') || '24h'), String(q.get('provider') || 'tencent_edgeone')));
      }
      if (path === '/api/cdn/statistics/detail') {
        const q = new URLSearchParams(url.split('?')[1] || '');
        return json(buildStatDetail(String(q.get('route') || 'tencent_edgeone'), String(q.get('groups') || ''), String(q.get('top') || '')));
      }
      if (path === '/api/domains') return json(DOMAINS);
      if (path === '/api/dns/providers') return json(DNS_PROVIDERS);
      if (path === '/api/dns/accounts') return json(DNS_ACCOUNTS);
      // 仪表盘计数跟随注入的数据规模，避免首页显示 0 而列表里有 15 条
      if (path === '/api/dashboard/summary') {
        return json({
          domains: DOMAINS.length,
          accounts: DNS_ACCOUNTS.length,
          cdnDomains: CDN_DOMAINS.length,
        });
      }

      // ---- 阿里云 ESA 演示站点（静态预览专用假数据）----
      if (path === '/api/cdn/providers') return json(CDN_PROVIDERS);
      if (path === '/api/cdn/sites') return json(SITES.map(siteSummary));
      {
        const siteMatch = path.match(/^\/api\/cdn\/sites\/([^/]+)$/);
        if (siteMatch) {
          const raw = decodeURIComponent(siteMatch[1]);
          const site = SITES.find((s: any) => `${s.accountId}:${s.id}` === raw || s.id === raw);
          if (site) return json({ ...site, id: `${site.accountId}:${site.id}` });
        }
      }
      if (path === '/api/cdn/zones') {
        if (!aid || aid === 5) {
          return json([
            { ...ESA_SITE, aid: 5, typename: '阿里云 ESA', accountName: '阿里云 ESA 演示账户' },
            {
              ...ESA_SITE,
              zone_id: '1000000009',
              zone_name: 'backup-esa.com',
              status: 'pending',
              paused: true,
              domain_count: 1,
              planName: 'ESA 基础版',
              ownershipVerified: false,
              nameServers: [],
              aid: 5,
              typename: '阿里云 ESA',
              accountName: '阿里云 ESA 演示账户',
            },
          ]);
        }
        if (aid === 6) {
          return json([{ ...EO_SITE, aid: 6, typename: '腾讯云 EdgeOne', accountName: '腾讯云 EdgeOne 演示账户' }]);
        }
        return json([]);
      }
      if (path === '/api/cdn/zones/setting') {
        if (aid === 6) return json(EO_ZONE_SETTING);
        return new Response(JSON.stringify({ code: -1, msg: 'ESA 全局配置请使用规则引擎' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (path === '/api/cdn/accounts/6/zones') {
        return json([{ zoneId: EO_SITE.zone_id, zoneName: EO_SITE.zone_name, status: EO_SITE.status, type: EO_SITE.type }]);
      }
      if (path === '/api/cdn/accounts/6/rule-schema') return json({ vendor: 'eo' });
      if (path === '/api/cdn/accounts/6/rules') return json({ total: EO_RULE_LIST.length, list: EO_RULE_LIST });
      if (path === '/api/cdn/accounts/6/origin-groups') return json(EO_ORIGIN_GROUPS);
      if (path === '/api/cdn/accounts/6/load-balancers') return json(EO_LOAD_BALANCERS);
      if (path === '/api/cdn/accounts/6/l4-proxies') return json(EO_L4_PROXIES);
      if (path === '/api/cdn/accounts/6/alias-domains') return json(EO_ALIAS_DOMAINS);
      if (path === '/api/cdn/accounts/6/error-pages') return json(EO_ERROR_PAGES);
      if (path === '/api/cdn/accounts/6/logs/realtime') return json(EO_REALTIME_LOGS);
      if (path === '/api/cdn/accounts/6/functions') return json(EO_FUNCTIONS);
      if (path === '/api/cdn/accounts/6/kv/namespaces') return json(EO_KV_NAMESPACES);
      if (path === '/api/cdn/accounts/5/plan-instances') return json(ESA_PLAN_INSTANCES);
      {
        const propsMatch = path.match(/^\/api\/cdn\/accounts\/5\/sites\/([^/]+)\/properties$/);
        if (propsMatch) return json({ ...ESA_SITE_PROPS, zoneId: propsMatch[1], SiteId: propsMatch[1] });
        const nsMatch = path.match(/^\/api\/cdn\/accounts\/5\/sites\/([^/]+)\/ns$/);
        if (nsMatch) return json(ESA_SITE.nameServers);
      }
      if (path === '/api/cdn/accounts/5/esa/catalog') return json(ESA_CATALOG);
      if (path === '/api/cdn/accounts/5/rule-schema') {
        const kind = String(q.get('kind') || '');
        if (!kind) return json({ vendor: 'esa', kinds: ESA_RULE_SCHEMA });
        return json({ vendor: 'esa', kind, fields: ESA_RULE_SCHEMA.find((k) => k.kind === kind)?.fields || [] });
      }
      if (path === '/api/cdn/accounts/5/rule-configs') {
        const kind = String(q.get('kind') || 'RedirectRule');
        const list = (ESA_RULE_CONFIGS as any)[kind] || [];
        return json({ total: list.length, list });
      }
      if (path === '/api/cdn/accounts/5/origin-groups') return json({ total: 0, list: [] });
      if (path === '/api/cdn/accounts/5/load-balancers') return json({ total: 0, list: [] });
      if (path === '/api/cdn/accounts/5/security/ip-groups') return json([]);
      if (path === '/api/cdn/accounts/5/security/ddos') return json({ Protection: true, Level: 'normal' });
      if (path === '/api/cdn/accounts/5/security/waf') return json({ phases: [] });
      if (path === '/api/cdn/accounts/5/security/origin-protection') return json({ Enabled: true });
      if (path === '/api/cdn/accounts/5/l4-proxies') return json({ total: 0, list: [] });
      if (path === '/api/cdn/accounts/5/tasks/purge') return json({ total: 0, list: [] });
      if (path === '/api/cdn/accounts/5/tasks/prefetch') return json({ total: 0, list: [] });
      if (path === '/api/cdn/accounts/5/quota/purge') return json({ Quota: 1000, Used: 12 });
      if (path === '/api/cdn/accounts/5/analysis/top') return json([]);
      const cdnDomMatch = path.match(/^\/api\/cdn\/domains\/(\d+)$/);
      if (cdnDomMatch) {
        const d = CDN_DOMAINS.find((x) => x.id === Number(cdnDomMatch[1])) || CDN_DOMAINS[0];
        return json({
          info: {
            ...d,
            origin: '1.1.1.1',
            origin_type: 'ipaddr',
            origin_host: '',
            origin_protocol: 'follow',
            http_port: 80,
            https_port: 443,
            https_enabled: true,
            force_redirect: false,
          },
          cacheRules: [{ path: '/static', ttl: 86400 }],
        });
      }
      const accessMat = path.match(/^\/api\/cdn\/domains\/(\d+)\/access$/);
      if (accessMat) {
        const dom = CDN_DOMAINS.find((x: any) => Number(x.id) === Number(accessMat[1]));
        const aliyun = dom?.route === 'aliyun_cdn';
        return json({
          referer_mode: 'blacklist',
          referer_list: ['evil.example.com', 'spoiler.example.net'],
          ip_mode: 'off',
          ip_list: [],
          ua_mode: aliyun ? 'whitelist' : 'blacklist',
          ua_list: aliyun ? ['WeChat', 'Alipay'] : ['BadBot'],
        });
      }
      if (path.match(/^\/api\/cdn\/domains\/(\d+)\/advanced$/)) {
        return json({
          https: false,
          forceHttps: false,
          http2: true,
          http3: false,
          hsts: false,
          hstsMaxAge: 31536000,
          tlsMinVersion: 'TLSv1.2',
          compression: true,
          ignoreQuery: false,
          followRedirect: false,
          originTimeout: 30,
          originSni: '',
          ipRateLimit: 0,
          areaBan: [],
          urlAuth: null,
        });
      }
      if (path.match(/^\/api\/cdn\/domains\/(\d+)\/logs$/)) {
        return json({ total: 0, list: [] });
      }
      if (path === '/api/cdn/domains') {
        if (aid === 5) return json(ESA_DOMAINS);
        if (aid === 6) return json(EO_DOMAINS);
        const kw = String(q.get('kw') || '').trim().toLowerCase();
        const routeF = String(q.get('route') || '');
        const statusF = String(q.get('status') || '');
        let list = CDN_DOMAINS.filter((d: any) => {
          if (kw && !`${d.name} ${d.cname}`.toLowerCase().includes(kw)) return false;
          if (routeF && d.route !== routeF) return false;
          if (statusF === 'offline' && d.status !== 'offline') return false;
          if (statusF === 'online' && d.status === 'offline') return false;
          return true;
        });
        const pg = Math.max(1, Number(q.get('page') || 1));
        const ps = Math.max(1, Number(q.get('size') || 20));
        const total = list.length;
        const data = list.slice((pg - 1) * ps, pg * ps);
        const stopped = CDN_DOMAINS.filter((d: any) => d.status === 'offline').length;
        const certPending = CDN_DOMAINS.filter((d: any) => d.cert_mode === 'none' && !d.https_enabled).length;
        return new Response(
          JSON.stringify({
            code: 0,
            data,
            total,
            size: ps,
            summary: { enabled: CDN_DOMAINS.length - stopped, stopped, certPending, accounts: new Set(CDN_DOMAINS.map((d: any) => d.aid)).size },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (path === '/api/domains/categories') return json(CATEGORIES);
      if (path === '/api/records/search') return json(RECORDS);
      if (path === '/api/users') return json({ list: USERS, total: USERS.length });
      if (path === '/api/users/overview') return json(userOverview());
      if (path === '/api/notify/overview') return json(notifyOverview());
      if (path === '/api/api-keys/scopes') {
        return json({
          modules: API_KEY_MODULES,
          actions: ['read', 'write', '*'],
          examples: ['*', 'dns:read', 'dns:write', 'cdn:*', 'cert:read', 'backup:write'],
        });
      }
      if (path === '/api/api-keys') {
        return json({
          list: MOCK_API_KEYS.map((r: any) => ({ ...r, expired: mockApiKeyExpired(r) })),
          legacy: { ...MOCK_API_LEGACY },
        });
      }
      if (path === '/api/backup/overview') return json(backupOverview());
      const bJobDl = path.match(/^\/api\/backup\/jobs\/(\d+)\/download$/);
      if (bJobDl) {
        const job = BACKUP_JOBS.find((j) => j.id === Number(bJobDl[1]));
        if (!job || !job.file_name) return json({}, -1, '备份文件不存在');
        return new Response(new Blob(['mock backup archive']), {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream' },
        });
      }
      if (path === '/api/system/settings') return json(SETTINGS_CFG);
      if (path === '/api/about') return json(MOCK_ABOUT);
      if (path === '/api/account/security') return json(ACC_STATE);
      if (path === '/api/sso/overview') return json(SSO_STATE);
      if (path === '/api/auth/sso/status') return json({ enabled: false, forceSso: false, provider: '', localSuperFallback: true });
      if (path === '/api/auth/sso/exchange') return json({}, -1, 'mock 环境不发起真实 SSO 登录');
      if (path === '/api/directory/overview') return json(dirView());
      if (path === '/api/preferences') return json(PREF_STATE);
      if (path === '/api/dmonitor/overview') return json(DM_OVERVIEW);
      if (path === '/api/dmonitor/domains') return json(DM_DOMAINS);
      if (path === '/api/dmonitor/tasks') return json({ list: DM_TASKS, total: DM_TASKS.length });
      {
        const dmDomRecs = path.match(/^\/api\/domains\/(\d+)\/records$/);
        if (dmDomRecs) {
          const list = DM_RECORDS[dmDomRecs[1]] || [];
          return json({ list, total: list.length });
        }
        const dmMatch = path.match(/^\/api\/dmonitor\/tasks\/(\d+)$/);
        if (dmMatch) return json(DM_TASKS.find((x) => x.id === Number(dmMatch[1])) || DM_TASKS[0]);
        const dmLogs = path.match(/^\/api\/dmonitor\/tasks\/(\d+)\/logs$/);
        if (dmLogs) {
          const list = DM_LOGS[Number(dmLogs[1])] || [];
          return json({ list, total: list.length });
        }
        const recLog = path.match(/^\/api\/domains\/(\d+)\/recordlog$/);
        if (recLog) {
          const q = new URLSearchParams(url.split('?')[1] || '');
          const kw = String(q.get('keyword') || '').trim();
          const pg = Math.max(1, Number(q.get('page') || 1));
          const ps = Math.max(1, Number(q.get('pagesize') || 20));
          const all = kw ? RECORD_LOGS.filter((x) => x.Remark.includes(kw)) : RECORD_LOGS;
          return json({ list: all.slice((pg - 1) * ps, pg * ps), total: all.length });
        }
      }
      {
        const aliasMatch = path.match(/^\/api\/domains\/(\d+)\/aliases$/);
        if (aliasMatch) return json(DOMAIN_ALIASES);
      }
      if (path === '/api/cdn/accounts') return json(CDN_ACCOUNTS);
      if (path === '/api/deploy/tasks') {
        const stats = {
          active: DEPLOY_TASKS.filter((t: any) => Number(t.active)).length,
          pending: DEPLOY_TASKS.filter((t: any) => Number(t.status) === 0).length,
          deployed: DEPLOY_TASKS.filter((t: any) => Number(t.status) === 1).length,
          failed: DEPLOY_TASKS.filter((t: any) => Number(t.status) < 0).length,
          last_time: DEPLOY_TASKS.map((t: any) => t.lasttime).filter(Boolean).sort().pop() || null,
        };
        return new Response(
          JSON.stringify({ code: 0, msg: 'ok', total: DEPLOY_TASKS.length, data: DEPLOY_TASKS, stats }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (path === '/api/deploy/overview') {
        return json({
          tasks: DEPLOY_TASKS,
          runs: DEPLOY_RUNS,
          providers: DEPLOY_PROVIDERS,
          accounts: DEPLOY_ACCOUNTS,
          orders: CERT_ORDERS.map((o: any) => ({
            id: o.id,
            domains: o.domains,
            status: o.status,
            expiretime: o.expiretime,
            end_day: o.end_day,
          })),
        });
      }
      if (path === '/api/deploy/providers') return json(DEPLOY_PROVIDERS);
      {
        const dlog = path.match(/^\/api\/deploy\/tasks\/(\d+)\/logs$/);
        if (dlog) {
          const t: any = DEPLOY_TASKS.find((x: any) => Number(x.id) === Number(dlog[1]));
          if (!t) return json({}, -1, '任务不存在');
          const text = t.lasttime
            ? `[${t.lasttime}] 开始部署任务 #${t.id}（${t.typename}）\n[${t.lasttime}] 读取证书订单 #${t.oid} 的证书链\n[${t.lasttime}] ${
                Number(t.status) === 1
                  ? '推送成功，目标已重载配置'
                  : Number(t.status) < 0
                    ? `失败：${t.error || '未知错误'}`
                    : '等待执行'
              }\n`
            : '';
          return json(text);
        }
      }

      /* 部署账户：凭据库总览，前端用它算健康分与覆盖范围 */
      if (path === '/api/deploy-accounts/overview') {
        const taskIds = new Set<number>();
        DEPLOY_ACCOUNTS.forEach((a: any) => (a.tasks || []).forEach((t: any) => taskIds.add(t.id)));
        return json({
          accounts: DEPLOY_ACCOUNTS,
          logs: DA_LOGS,
          certsCovered: 9,
          coverage: { tasks: taskIds.size },
        });
      }
      /* 资产图谱：域名 → 证书 → 部署任务 → 目标凭据，一条链一件资产 */
      if (path === '/api/graph/overview') {
        const graphDays = (s: string) => {
          if (!s) return null;
          const t = new Date(`${String(s).slice(0, 10).replace(/-/g, '/')} 00:00:00`).getTime();
          if (Number.isNaN(t)) return null;
          return Math.round((t - Date.now()) / 86400000);
        };
        const certState = (c: any) => {
          if (Number(c.status) === -1) return 'danger';
          if (Number(c.status) !== 3) return 'idle';
          const d = graphDays(c.expiretime);
          if (d !== null && d < 0) return 'danger';
          if (d !== null && d <= 30) return 'warn';
          // 签了但没推到任何地方：证书本身没问题，链路上是断的
          if (!DEPLOY_TASKS.some((t: any) => Number(t.oid) === Number(c.id))) return 'warn';
          return 'ok';
        };
        const taskState = (t: any) => {
          if (!Number(t.active)) return 'idle';
          if (Number(t.status) === 1) return 'ok';
          if (Number(t.status) === -1) return 'danger';
          return 'warn';
        };
        const credState = (a: any) => {
          if (!Number(a.status)) return 'idle';
          const d = graphDays(a.expireAt);
          if (d !== null && d < 0) return 'danger';
          if (!a.verifyOk) return 'danger';
          if (d !== null && d <= 30) return 'warn';
          return 'ok';
        };

        const nodes: any[] = [];
        const edges: any[] = [];
        const domSeen = new Set<string>();

        CERT_ORDERS.forEach((c: any) => {
          (c.domains || []).forEach((name: string) => {
            if (domSeen.has(name)) return;
            domSeen.add(name);
            const row: any = DOMAINS.find((d: any) => d.name === name);
            nodes.push({
              id: `d:${name}`,
              kind: 'domain',
              label: name,
              sub: row ? `${row.recordcount} 条解析` : '证书子域名',
              state: !row ? 'ok' : Number(row.checkstatus) === 1 ? 'ok' : Number(row.checkstatus) === 2 ? 'warn' : 'idle',
              meta: {
                recordcount: row?.recordcount ?? 0,
                expiretime: row?.expiretime || '',
                category: row?.category_name || '未纳管',
                remark: row?.remark || '',
                managed: !!row,
                domainId: row?.id ?? null,
              },
            });
          });
        });

        CERT_ORDERS.forEach((c: any) => {
          const d = graphDays(c.expiretime);
          nodes.push({
            id: `c:${c.id}`,
            kind: 'cert',
            // 加 #id 前缀：证书列和域名列会出现同一个名字，不加前缀会被当成重复渲染
            label: `#${c.id} ${c.domains?.[0] || '未绑定域名'}`,
            // 图上只需要「几个域名、还能用多久」；颁发机构留在详情里
            sub: `${c.domains?.length || 0} 域名 · ${
              d === null ? '未签发' : d < 0 ? `过期 ${-d} 天` : `${d} 天`
            }`,
            state: certState(c),
            meta: {
              oid: c.id,
              issuer: c.issuer || '',
              keytype: `${c.keytype} ${c.keysize}`,
              expiretime: c.expiretime || '',
              days: d,
              status: c.status,
              isauto: c.isauto,
              domains: c.domains || [],
              error: c.error || '',
            },
          });
          (c.domains || []).forEach((name: string) => {
            edges.push({
              from: `d:${name}`,
              to: `c:${c.id}`,
              kind: 'covers',
              state: certState(c) === 'danger' ? 'danger' : 'ok',
            });
          });
          const task: any = DEPLOY_TASKS.find((t: any) => Number(t.oid) === Number(c.id));
          if (task) {
            edges.push({ from: `c:${c.id}`, to: `t:${task.id}`, kind: 'deploys', state: taskState(task) });
          }
        });

        DEPLOY_TASKS.forEach((t: any) => {
          const cred: any = DEPLOY_ACCOUNTS.find((a: any) => a.id === Number(t.aid));
          nodes.push({
            id: `t:${t.id}`,
            kind: 'deploy',
            label: t.typename,
            sub: `订单 #${t.oid}${t.lasttime ? '' : ' · 没推过'}`,
            state: taskState(t),
            meta: {
              taskId: t.id,
              oid: t.oid,
              provider: t.typename,
              nodes: [],
              lasttime: t.lasttime,
              followRenew: false,
              error: t.error || '',
            },
          });
          if (cred) {
            edges.push({ from: `t:${t.id}`, to: `a:${cred.id}`, kind: 'uses', state: credState(cred) });
          }
        });

        DEPLOY_ACCOUNTS.forEach((a: any) => {
          const used = DEPLOY_TASKS.filter((t: any) => Number(t.aid) === a.id).length;
          nodes.push({
            id: `a:${a.id}`,
            kind: 'cred',
            label: a.name,
            sub: `${used ? `${used} 个任务` : '没有任务'} · ${({ btpanel: '宝塔', qzyun: '云 API', oss: '对象存储', ssh: 'SSH' } as any)[a.type] || a.type}`,
            state: credState(a),
            meta: {
              accId: a.id,
              type: a.type,
              used,
              expireAt: a.expireAt,
              verifyOk: a.verifyOk,
              owner: a.owner,
            },
          });
        });

        const bare = CERT_ORDERS.filter(
          (c: any) => Number(c.status) === 3 && !DEPLOY_TASKS.some((t: any) => Number(t.oid) === Number(c.id)),
        ).length;
        const expired = CERT_ORDERS.filter(
          (c: any) => Number(c.status) === 3 && (graphDays(c.expiretime) ?? 0) < 0,
        ).length;
        const useCount = new Map<number, number>();
        DEPLOY_TASKS.forEach((t: any) => useCount.set(Number(t.aid), (useCount.get(Number(t.aid)) || 0) + 1));
        const sharedCreds = [...useCount.values()].filter((n) => n >= 2).length;

        return json({
          nodes,
          edges,
          stats: {
            nodes: nodes.length,
            edges: edges.length,
            domains: nodes.filter((n) => n.kind === 'domain').length,
            certs: nodes.filter((n) => n.kind === 'cert').length,
            tasks: nodes.filter((n) => n.kind === 'deploy').length,
            creds: nodes.filter((n) => n.kind === 'cred').length,
            bare,
            expired,
            sharedCreds,
            sharedTasks: Math.max(0, ...useCount.values()),
            failed: DEPLOY_TASKS.filter((t: any) => Number(t.status) === -1).length,
          },
        });
      }

      if (path === '/api/tasks/health') {
        return json({ days: BEAT_DAYS, beats: buildTaskBeats(), scannedAt: '2026-12-06 21:55' });
      }

      if (path === '/api/chains/overview') {
        return json({ chains: CHAINS, releases: CHAIN_RELEASES, scannedAt: '2026-12-06 23:12' });
      }

      if (path === '/api/oncall/overview') {
        return json({
          days: OC_DAYS,
          handoff: OC_HANDOFF,
          escalations: OC_ESCALATION,
          routes: OC_ROUTES,
          leaves: OC_LEAVES,
          silences: OC_SILENCES,
          alarms: OC_ALARMS,
          history: OC_HISTORY.map((h: any) => ({
            atMinAgo: h.atMinAgo,
            summary: `交班 ${h.from} → ${h.to}：${h.count} 件，${h.unacked} 件未确认`,
            by: h.from,
          })),
          members: Object.values(OC_PEOPLE),
          me: OC_ME,
          canManage: true,
          shiftStartHour: 9,
          scannedAt: '2026-12-07 19:15',
        });
      }

      if (path === '/api/dashboard/pulse') {
        const SLA: any = { critical: 5, major: 15, minor: 60, info: 240 };
        const openA = ALERTS.filter((a: any) => a.state !== 'resolved' && a.state !== 'false');
        const unacked = openA.filter((a: any) => a.state === 'firing');
        const late = unacked.filter((a: any) => a.startMinAgo > (SLA[a.sev] || 60));
        const liveInc = INCIDENTS.filter((i: any) => i.state === 'ongoing');
        const acts = INCIDENTS.flatMap((i: any) =>
          i.actions.map((a: any) => ({ ...a, inc: i.code, incTitle: i.title })),
        );
        const lateActs = acts.filter((a: any) => a.state !== 'done' && a.state !== 'dropped' && a.dueDay < 0);
        const pendingAppr = APPROVALS.filter((a: any) => a.state === 'pending');
        const soon = pendingAppr.slice().sort((a: any, b: any) => a.expireInSec - b.expireInSec)[0];

        let score =
          100 -
          late.length * 6 -
          (unacked.length - late.length) * 3 -
          liveInc.length * 10 -
          lateActs.length * 2;
        score = Math.max(40, Math.min(100, score));

        const nextShift = new Date();
        nextShift.setHours(9, 0, 0, 0);
        if (nextShift.getTime() <= Date.now()) nextShift.setDate(nextShift.getDate() + 1);
        const endsInMin = Math.round((nextShift.getTime() - Date.now()) / 60000);

        const tl: any[] = [];
        ALERTS.forEach((a: any) => {
          if (a.startMinAgo <= 1440)
            tl.push({
              atMinAgo: a.startMinAgo,
              kind: 'alert',
              tone: a.sev === 'critical' ? 'danger' : a.sev === 'major' ? 'warn' : 'info',
              title: a.title,
              ref: '/v2/alerts',
            });
        });
        INCIDENTS.forEach((i: any) => {
          if (i.startMinAgo <= 1440)
            tl.push({ atMinAgo: i.startMinAgo, kind: 'incident', tone: 'danger', title: i.title, ref: '/v2/incidents' });
        });
        tl.sort((a, b) => a.atMinAgo - b.atMinAgo);

        const topAlert = unacked.slice().sort((a: any, b: any) => b.startMinAgo - a.startMinAgo)[0];
        const todos: any[] = [];
        if (liveInc.length) {
          const i = liveInc[0];
          todos.push({
            tone: 'danger',
            kind: '事故',
            title: i.title,
            meta: `已持续 ${i.startMinAgo} 分钟 · ${i.impact.users ? (i.impact.users / 10000).toFixed(1) + ' 万' : '—'}用户受影响`,
            cta: '去看进展',
            to: '/v2/incidents',
          });
        }
        if (late.length) {
          const a = late[0];
          todos.push({
            tone: 'warn',
            kind: '告警',
            title: a.title,
            meta: `已响 ${a.startMinAgo} 分钟，超过 ${SLA[a.sev]} 分钟认领时限`,
            cta: '现在认领',
            to: '/v2/alerts',
          });
        }
        if (soon) {
          todos.push({
            tone: 'warn',
            kind: '审批',
            title: soon.title,
            meta: `${soon.no} · ${Math.floor(soon.expireInSec / 3600)} 小时后失效`,
            cta: '去批准',
            to: '/v2/approvals',
          });
        }
        if (lateActs.length) {
          todos.push({
            tone: 'info',
            kind: '行动项',
            title: lateActs[0].text,
            meta: `${lateActs[0].inc} · 逾期 ${-lateActs[0].dueDay} 天，负责人 ${lateActs[0].owner}`,
            cta: '去排期',
            to: '/v2/incidents',
          });
        }

        return json({
          me: { name: '李默', role: '运维值班' },
          health: { score, level: score >= 90 ? 'ok' : score >= 75 ? 'warn' : 'danger' },
          counts: {
            domains: DOMAINS.length,
            sites: SITES.length,
            certs: CERT_ORDERS.filter((c: any) => Number(c.status) === 3).length,
            accounts: 18,
            tasks: 20,
          },
          now: {
            alerts: {
              open: openA.length,
              unacked: unacked.length,
              overdue: late.length,
              top: topAlert ? { title: topAlert.title, sev: topAlert.sev, startMinAgo: topAlert.startMinAgo } : null,
            },
            incidents: {
              live: liveInc.length,
              top: liveInc[0]
                ? {
                    title: liveInc[0].title,
                    code: liveInc[0].code,
                    minutes: liveInc[0].startMinAgo,
                    users: liveInc[0].impact.users,
                  }
                : null,
            },
            approvals: {
              pending: pendingAppr.length,
              soonest: soon ? { title: soon.title, no: soon.no, expireInSec: soon.expireInSec } : null,
            },
            oncall: { name: '李默', role: '一线', endsInMin },
            actions: { overdue: lateActs.length, open: acts.filter((a: any) => a.state !== 'done' && a.state !== 'dropped').length },
          },
          timeline: tl.slice(0, 14),
          todos: todos.slice(0, 4),
          activity: USER_LOGS.slice(0, 6).map((l: any, i: number) => ({
            id: l.id,
            who: l.username,
            what: l.summary,
            module: l.module,
            atMinAgo: 6 + i * 17,
          })),
        });
      }

      if (path === '/api/incidents/overview') {
        return json({
          incidents: INCIDENTS.map((i: any) => ({ ...i, canManage: true })),
          me: { name: '李默', role: '运维值班' },
          canManage: true,
        });
      }

      if (path === '/api/alerts/overview') {
        return json({
          alerts: [...ALERTS, ...credAlerts()],
          rules: ALERT_RULES,
          silences: ALERT_SILENCES,
          me: { name: '李默', role: '运维值班' },
        });
      }

      if (path === '/api/approvals/overview') {
        return json({
          approvals: APPROVALS,
          rules: APPROVAL_RULES,
          decisions: APPROVAL_DECISIONS,
          selfList: APPROVAL_SELF,
          stats: {
            ...APPROVAL_STATS,
            pendingMine: APPROVALS.filter(
              (a: any) => a.state === 'pending' && a.need.roles.includes(AP_ME.role) && a.requester.name !== AP_ME.name,
            ).length,
            myOpen: APPROVALS.filter((a: any) => a.requester.name === AP_ME.name && a.state === 'pending').length,
          },
          me: AP_ME,
          scannedAt: '2026-12-07 00:12',
        });
      }

      if (path === '/api/retries/overview') {
        return json({
          policies: RETRY_POLICIES,
          queue: RETRY_QUEUE,
          stats: RETRY_STATS,
          cases: RETRY_CASES,
          days: 7,
          canManage: true,
          scannedAt: '2026-12-07 00:12',
        });
      }

      if (path === '/api/inbox/overview') {
        // 与后端一致：只有证书/域名/部署/凭据四类真实来源，策略/站点没有数据源不展示
        return json({
          signals: INBOX_SIGNALS.filter((s: any) => ['cert', 'domain', 'deploy', 'credential'].includes(s.source)),
          scannedAt: '2026-12-06 21:20',
        });
      }

      if (path === '/api/site-rules/overview') {
        return json({
          policies: SITE_POLICIES,
          sites: SITES.map((s: any) => ({
            id: s.id,
            name: s.name,
            provider: s.providerName,
            status: s.status,
          })),
          failures: SITE_POLICY_FAILURES,
        });
      }

      if (path === '/api/schedule/domains') {
        return json(
          DOMAINS.map((d) => ({
            id: d.id,
            name: d.name,
            type: DNS_ACCOUNTS.find((a) => a.id === d.cid)?.type || '',
          })),
        );
      }
      {
        const phOne = path.match(/^\/api\/cdn\/preheat-tasks\/(\d+)$/);
        if (phOne) {
          const hit = PREHEAT_TASKS.find((t) => t.id === Number(phOne[1]));
          if (hit) return json(hit);
          return json({}, -1, '任务不存在');
        }
      }
      if (path === '/api/cdn/preheat-tasks') return json({ list: PREHEAT_TASKS, total: PREHEAT_TASKS.length });
      if (path === '/api/jobs') return json({ list: RUNS, total: RUNS.length });
      {
        const jm = path.match(/^\/api\/jobs\/(\d+)$/);
        if (jm) {
          const hit = RUNS.find((r) => Number(r.id) === Number(jm[1]));
          if (hit) return json(hit);
          return json({}, -1, '作业不存在');
        }
      }
      if (path === '/api/schedule/tasks') return json({ list: SCHEDULE_TASKS, total: SCHEDULE_TASKS.length });
      if (path === '/api/optimize/tasks') return json({ list: OPTIMIZE_TASKS, total: OPTIMIZE_TASKS.length });
      if (path === '/api/dns-check/tasks') return json(DNS_CHECK_TASKS);
      if (path === '/api/dns-check/probe' || path === '/api/probes/overview') return json(buildProbeOverview());
      if (path === '/api/edge/overview') return json(buildEdgeOverview());
      if (path === '/api/schedules/overview') return json(buildScheduleOverview());
      if (path === '/api/optimize/prefer' || path === '/api/optimize/overview') return json(buildPreferOverview());
      if (path === '/api/optimize/settings') return json(OPT_SETTINGS);
      if (path === '/api/optimize/domains') {
        return json(
          DOMAINS.filter((d) => (DNS_ACCOUNTS.find((a) => a.id === d.cid)?.type || '') !== 'cloudflare').map((d) => ({
            id: d.id,
            name: d.name,
          })),
        );
      }
      if (path === '/api/optimize/status') return json('ok');
      if (path === '/api/mcp/overview') return json(buildMcpOverview());
      if (path === '/api/logs') return json({ list: USER_LOGS, total: USER_LOGS.length });
      if (path === '/api/audit/logs') {
        const q = new URLSearchParams(url.split('?')[1] || '');
        let list = USER_LOGS;
        const st = q.get('startTime');
        const et = q.get('endTime');
        if (st) list = list.filter((e: any) => e.addtime >= st);
        if (et) list = list.filter((e: any) => e.addtime <= et);
        const mod = q.get('module');
        if (mod) list = list.filter((e: any) => e.module === mod);
        const rs = q.get('result');
        if (rs !== null && rs !== '') list = list.filter((e: any) => String(e.result) === rs);
        const uid = q.get('uid');
        if (uid) list = list.filter((e: any) => String(e.uid) === uid);
        const kw = (q.get('kw') || '').trim().toLowerCase();
        if (kw) {
          list = list.filter((e: any) =>
            [e.summary, e.target_name, e.username, e.ip, e.action, e.errmsg].join(' ').toLowerCase().includes(kw),
          );
        }
        const page = Math.max(1, Number(q.get('page') || 1));
        const size = Math.max(1, Number(q.get('pagesize') || 200));
        return json({ list: list.slice((page - 1) * size, page * size), total: list.length, truncated: false });
      }
      if (path === '/api/audit/stats') {
        const now = Date.now();
        const pad = (n: number) => String(n).padStart(2, '0');
        const nd = new Date();
        const todayKey = `${nd.getFullYear()}-${pad(nd.getMonth() + 1)}-${pad(nd.getDate())}`;
        const d7 = now - 7 * 86400000;
        const d30 = now - 30 * 86400000;
        const ts = (v: string) => new Date(String(v).replace(' ', 'T')).getTime();
        return json({
          total: USER_LOGS.length,
          today: USER_LOGS.filter((e: any) => e.addtime.slice(0, 10) === todayKey).length,
          failed7d: USER_LOGS.filter((e: any) => e.result !== 1 && ts(e.addtime) >= d7).length,
          users30d: new Set(USER_LOGS.filter((e: any) => e.uid > 0 && ts(e.addtime) >= d30).map((e: any) => e.uid)).size,
        });
      }
      if (path === '/api/audit/activity') {
        const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        const pad = (n: number) => String(n).padStart(2, '0');
        const days: any[] = [];
        for (let d = 6; d >= 0; d--) {
          const base = new Date();
          base.setHours(0, 0, 0, 0);
          base.setDate(base.getDate() - d);
          const key = `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}`;
          const hours = Array.from({ length: 24 }, () => 0);
          USER_LOGS.forEach((e: any) => {
            if (e.addtime.slice(0, 10) !== key) return;
            hours[Number(e.addtime.slice(11, 13))]++;
          });
          days.push({
            key,
            label: d === 0 ? '今天' : d === 1 ? '昨天' : WEEK[base.getDay()],
            short: `${pad(base.getMonth() + 1)}-${pad(base.getDate())}`,
            hours,
          });
        }
        const byUser = new Map<number, any>();
        USER_LOGS.forEach((e: any) => {
          if (!e.uid) return;
          const cur = byUser.get(e.uid) || { uid: e.uid, name: e.username, role: e.user_role || '', count: 0, last: '' };
          cur.count++;
          if (e.addtime > cur.last) cur.last = e.addtime;
          byUser.set(e.uid, cur);
        });
        const byAction = new Map<string, number>();
        USER_LOGS.forEach((e: any) => byAction.set(e.action, (byAction.get(e.action) || 0) + 1));
        return json({
          days,
          users: [...byUser.values()].sort((a, b) => b.count - a.count).slice(0, 5),
          actions: [...byAction.entries()]
            .map(([action, count]) => ({ action, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 6),
        });
      }
      if (path === '/api/cert/accounts') {
        // deploy=1 是「服务商页要展示的证书部署账户」，只回云厂商/对象存储；
        // 宝塔与 SSH 属于部署通道凭据，归 /deploy-accounts 管，不该混进服务商列表
        return json(
          String(q.get('deploy') || '') === '1'
            ? DEPLOY_ACCOUNTS.map((a: any) => ({
                ...a,
                typename: DEPLOY_PROVIDERS[a.type]?.name || a.type,
              }))
            : CERT_ACCOUNTS,
        );
      }
      if (path === '/api/cert/providers') return json(CERT_PROVIDERS, 0, 'ok');
      {
        const certInfoMatch = path.match(/^\/api\/cert\/orders\/(\d+)\/info$/);
        if (certInfoMatch) {
          const oid = Number(certInfoMatch[1]);
          const order: any = CERT_ORDERS.find((o) => o.id === oid) || CERT_ORDERS[0];
          const crt = CERT_DEMO_CRT;
          const key = CERT_DEMO_KEY;
          return json({
            id: order.id,
            crt,
            key,
            pfx: null,
            pfx_pass: null,
            issuetime: order.issuetime,
            expiretime: order.expiretime,
            domains: order.domains,
          });
        }
      }
      const certLogMatch = path.match(/^\/api\/cert\/orders\/(\d+)\/log$/);
      if (certLogMatch) {
        const oid = Number(certLogMatch[1]);
        const order: any = CERT_ORDERS.find((o) => o.id === oid) || CERT_ORDERS[0];
        const base = order.addtime || '2026-10-14 03:20:00';
        const rows: any[] = [{ time: base, message: '创建证书订单' }];
        if (order.error) {
          rows.push({ time: base, message: '提交签发请求' });
          rows.push({ time: base, message: order.error });
        } else if (Number(order.status) === 1 || Number(order.status) === 2) {
          rows.push({ time: base, message: '提交签发请求，等待 DNS 验证' });
        } else {
          rows.push({ time: base, message: '提交签发请求' });
          rows.push({ time: base, message: 'DNS 验证通过' });
          rows.push({ time: order.issuetime || base, message: `证书签发成功，有效期至 ${order.expiretime}` });
        }
        return json({ list: rows.reverse() });
      }
      if (path === '/api/cert/orders') {
        const kw = String(q.get('domain') || '').trim().toLowerCase();
        const st = String(q.get('status') || '');
        let list = CERT_ORDERS;
        if (kw) list = list.filter((o) => o.domains.some((d) => d.toLowerCase().includes(kw)));
        if (st === '5') list = list.filter((o) => Number(o.status) < 0);
        else if (st === '7') list = list.filter((o) => o.end_day !== null && o.end_day < 0);
        else if (st === '6') list = list.filter((o) => o.end_day !== null && o.end_day >= 0 && o.end_day <= 30 && Number(o.status) === 3);
        else if (st) list = list.filter((o) => String(o.status) === st);
        return new Response(
          JSON.stringify({
            code: 0,
            total: list.length,
            data: list,
            status_label: { '0': '待提交', '1': '待验证', '2': '正在验证', '3': '已签发', '4': '已吊销' },
            stats: {
              issued: list.filter((o) => Number(o.status) === 3 && (o.end_day === null || o.end_day >= 0)).length,
              in_progress: list.filter((o) => [1, 2].includes(Number(o.status))).length,
              expiring: list.filter((o) => o.end_day !== null && o.end_day >= 0 && o.end_day <= 30 && Number(o.status) === 3).length,
            },
            msg: 'ok',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (path === '/api/providers/account') {
        return json(accountDetail(String(q.get('kind') || 'dns'), Number(q.get('id') || 0)));
      }
      if (path === '/api/vault/status') return json(VAULT_STATE);
      if (path === '/api/credentials/overview') return json(credOverview());
      if (path === '/api/credentials/alerts') {
        const key = String(q.get('key') || '');
        const rows = credAlerts();
        return json(key ? rows.filter((a) => a.target.id === key) : rows);
      }
      if (path === '/api/credentials/revoke') return json({ history: REVOKE_HISTORY });
      // 其余 GET 统一返回空集合，保证未做专项 Mock 的页面不报错
      return json([]);
    }
    if (path === '/api/cdn/accounts/5/sites/check') return json({ passed: true });
    if (path === '/api/cdn/accounts/5/sites') return json({ zoneId: '1000000002', zoneName: 'new-demo-esa.com' });
    if (path === '/api/cdn/accounts/5/esa/actions') {
      let body: any = {};
      try {
        body = init?.body ? JSON.parse(String(init.body)) : {};
      } catch {
        body = {};
      }
      return json(mockEsaAction(String(body.action || ''), body.params || {}));
    }

    // 解析记录写操作：在预览里真正修改内存数据，便于验证交互
    const body = (() => {
      try {
        return init?.body ? JSON.parse(String(init.body)) : {};
      } catch {
        return {};
      }
    })();
    /* ---------------- 任务参数保存（新建 / 编辑走同一套逻辑） ---------------- */
    const taskKindOf = (p: string): string => {
      if (/^\/api\/schedule\/tasks(\/\d+)?$/.test(p)) return 'switch';
      if (/^\/api\/optimize\/tasks(\/\d+)?$/.test(p)) return 'optimize';
      if (/^\/api\/dns-check\/tasks(\/\d+)?$/.test(p)) return 'check';
      if (/^\/api\/deploy\/tasks(\/\d+)?$/.test(p)) return 'deploy';
      if (/^\/api\/cdn\/preheat-tasks(\/\d+)?$/.test(p)) return 'preheat';
      return '';
    };
    const taskIdOf = (p: string): number => {
      const m = p.match(/\/(\d+)$/);
      return m ? Number(m[1]) : 0;
    };
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const fmtAt = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:00`;
    // 作业耗时按秒算，不能像调度时间那样把秒抹成 00
    const fmtSec = (d: Date) => `${fmtAt(d).slice(0, 17)}${pad2(d.getSeconds())}`;

    /* ---------------- 服务商账户：新建 / 编辑 / 删除（三张表同一套字段） ---------------- */
    {
      const accMatch = path.match(/^\/api\/(dns|cdn|cert)\/accounts(?:\/(\d+))?$/);
      if (accMatch && method !== 'GET') {
        const kind = accMatch[1];
        const id = Number(accMatch[2] || 0);
        const store: any[] =
          kind === 'dns' ? DNS_ACCOUNTS : kind === 'cdn' ? CDN_ACCOUNTS : CERT_ACCOUNTS;
        if (method === 'POST' || method === 'PUT') {
          const type = String(body.type || '').trim();
          const name = String(body.name || '').trim();
          if (!type) return json({}, -1, '先选一个服务商');
          if (!name) return json({}, -1, '账户名称不能为空');
          if (id) {
            const row = store.find((a) => Number(a.id) === id);
            if (!row) return json({}, -1, '账户不存在');
            if (store.some((a) => a.name === name && Number(a.id) !== id)) return json({}, -1, '同名账户已存在');
            row.type = type;
            row.name = name;
            row.remark = String(body.remark || '');
            row.config_error = 0;
            return json({ id }, 0, '账户已更新');
          }
          if (store.some((a) => a.name === name)) return json({}, -1, '同名账户已存在');
          const row: any = {
            id: Math.max(0, ...store.map((a) => Number(a.id) || 0)) + 1,
            type,
            name,
            remark: String(body.remark || ''),
            addtime: fmtAt(new Date()),
          };
          if (kind === 'cert') {
            row.deploy = 0;
          } else {
            row.config_error = 0;
          }
          row.fresh = 1;
          store.unshift(row);
          return json({ id: row.id }, 0, '添加账户成功');
        }
        if (method === 'DELETE') {
      {
        const dmDel = path.match(/^\/api\/dmonitor\/tasks\/(\d+)$/);
        if (dmDel) {
          const idx = DM_TASKS.findIndex((x) => x.id === Number(dmDel[1]));
          if (idx < 0) return json({}, -1, '任务不存在');
          DM_TASKS.splice(idx, 1);
          delete DM_LOGS[Number(dmDel[1])];
          return json({}, 0, '删除成功');
        }
      }
          const i = store.findIndex((a) => Number(a.id) === id);
          if (i < 0) return json({}, -1, '账户不存在');
          store.splice(i, 1);
          return json({}, 0, '删除成功');
        }
      }
    }

    /* ---------------- 凭据轮换：应急吊销 ---------------- */
    if (path === '/api/credentials/revoke/run') {
      const key = String(body.key || '');
      const row: any = (credOverview().keys as any[]).find((k) => k.key === key);
      if (!row) return json({}, -1, '账户不存在');
      if (['letsencrypt', 'zerossl', 'google', 'litessec', 'manual', 'customacme'].includes(String(row.type))) {
        return json({}, -1, '这把钥匙没有保存在本机的密钥，无法在本机吊销；请到厂商控制台处理');
      }
      const meta = CRED_META[key] || (CRED_META[key] = { tail: '····' } as any);
      meta.disabled = true;
      REVOKE_CONFIRM[key] = false;
      return json(
        {
          verify: [
            { label: '本机凭据已清除', ok: true, detail: '配置里的密钥字段已清空并重新加密写回，系统内不再持有旧钥' },
            { label: '账户已停用', ok: true, detail: '状态为停用：同步、调度与部署都不会再引用它' },
            { label: '厂商侧密钥已禁用', ok: false, detail: '系统不会替你调用厂商控制台：请到控制台禁用旧钥后确认' },
          ],
          confirmed: false,
        },
        0,
        '旧凭据已从本机清除并停用账户；请到厂商控制台禁用旧钥',
      );
    }

    if (path === '/api/credentials/revoke/check') {
      const key = String(body.key || '');
      const row: any = (credOverview().keys as any[]).find((k) => k.key === key);
      if (!row) return json({}, -1, '账户不存在');
      if (body.confirm === true) REVOKE_CONFIRM[key] = true;
      const confirmed = !!REVOKE_CONFIRM[key];
      const verify = [
        { label: '本机凭据已清除', ok: true, detail: '配置里的密钥字段已清空并重新加密写回，系统内不再持有旧钥' },
        { label: '账户已停用', ok: true, detail: '状态为停用：同步、调度与部署都不会再引用它' },
        {
          label: '厂商侧密钥已禁用',
          ok: confirmed,
          detail: confirmed ? '已确认在厂商控制台禁用旧钥' : '系统不会替你调用厂商控制台：请到控制台禁用旧钥后确认',
        },
      ];
      return json({ verify, confirmed }, 0, confirmed ? '核实通过，可以归档' : '还有未确认的项');
    }

    if (path === '/api/credentials/revoke/close') {
      const key = String(body.key || '');
      const row: any = (credOverview().keys as any[]).find((k) => k.key === key);
      if (!row) return json({}, -1, '账户不存在');
      const now = new Date();
      const p2 = (n: number) => String(n).padStart(2, '0');
      const i = row.impact || { domains: 0, sites: 0, certs: 0 };
      const confirmed = !!REVOKE_CONFIRM[key];
      REVOKE_HISTORY.unshift({
        at: `${dayAgo(0)} ${p2(now.getHours())}:${p2(now.getMinutes())}`,
        keyName: row.name,
        method: String(body.method || 'audit'),
        latencySec: Math.max(3, Number(body.seconds || 0) || 45),
        impact: Number(i.domains || 0) + Number(i.sites || 0) + Number(i.certs || 0),
        ok: confirmed,
        note: confirmed ? '本机凭据已清除，厂商侧已确认禁用' : '本机凭据已清除，厂商侧吊销未确认',
      });
      return json({ ok: confirmed }, 0, confirmed ? '已归档，观察窗口 24 小时' : '已归档，但厂商侧吊销尚未确认');
    }

    /* ---------------- 凭据轮换：排期 ---------------- */
    if (path === '/api/credentials/plan') {
      const key = String(body.key || '');
      if (!key) return json({}, -1, '缺少账户');
      if (!body.date) return json({}, -1, '选一个日期');
      CRED_PLANS[key] = {
        date: String(body.date),
        window: String(body.window || 'low'),
        mode: String(body.mode || 'pair'),
        review: Boolean(body.review),
      };
      return json({ plan: CRED_PLANS[key] }, 0, `已排入 ${String(body.date).slice(5)} 的轮换日程`);
    }

    /* ---------------- 账户详情：探测历史 / 轮换 / 保险库 ---------------- */
    if (path === '/api/providers/account/probe') {
      const kind = String(body.kind || 'dns');
      const id = Number(body.id || 0);
      const key = `${kind}:${id}`;
      const cur: any = ACCOUNT_PROBES[key] || accountDetail(kind, id).health;
      // 网络类失败重试一次就好了；凭据与权限类重试没有意义，这正是要分开的原因
      if (cur.error?.type === 'net') {
        ACCOUNT_PROBES[key] = { ok: true, lastProbeMinAgo: 0, fails: 0, ms: 264, error: null };
        return json(accountDetail(kind, id), 0, '通了：刚才是出口网络的问题，不用换凭据');
      }
      ACCOUNT_PROBES[key] = { ...cur, lastProbeMinAgo: 0 };
      return json(
        accountDetail(kind, id),
        -1,
        cur.error?.type === 'auth' ? '还是同一个签名错误：按现在的凭据重试不会变好' : '重试没有改变结果，先看错误原文',
      );
    }
    if (path === '/api/providers/account/rotate') {
      const kind = String(body.kind || 'dns');
      const id = Number(body.id || 0);
      const key = `${kind}:${id}`;
      const config = body.config && typeof body.config === 'object' ? body.config : {};
      const filled = Object.values(config).filter((v) => typeof v === 'string' && String(v).trim());
      if (!filled.length) return json({}, -1, '新凭据不能为空');
      const tail = String(filled[filled.length - 1]).slice(-4).padStart(4, '0');
      const store: any[] = kind === 'dns' ? DNS_ACCOUNTS : kind === 'cdn' ? CDN_ACCOUNTS : CERT_ACCOUNTS;
      const row: any = store.find((a) => Number(a.id) === id);
      const name = row?.name || '账户';
      const steps = [
        { label: '接口可达', ok: true, note: kind === 'dns' ? 'api.aliyun.com · 142ms' : kind === 'cdn' ? 'api.tencentcloudapi.com · 168ms' : 'acme-v02.api.letsencrypt.org · 210ms' },
        { label: '凭据有效', ok: true, note: '签名通过，未触发风控' },
        { label: '能读到资源', ok: true, note: kind === 'dns' ? '读到 12 个域名' : kind === 'cdn' ? '读到 3 个站点' : 'ACME 账户可签发' },
      ];
      if (body.mode !== 'apply') return json({ steps, applied: false }, 0, '验证通过，尚未切换');
      ACCOUNT_ROTATIONS[key] = {
        atMinAgo: 0,
        rollbackRemainMin: 7 * 1440,
        oldTail: ACCOUNT_ROTATIONS[key]?.newTail || '9f2a',
        newTail: tail,
      };
      ACCOUNT_PROBES[key] = { ok: true, lastProbeMinAgo: 0, fails: 0, ms: 138, error: null };
      if (row) row.config_error = 0;
      return json({ steps, applied: true, rotation: ACCOUNT_ROTATIONS[key] }, 0, `「${name}」已换用新凭据，旧凭据保留 7 天`);
    }
    if (path === '/api/providers/account/rollback') {
      const kind = String(body.kind || 'dns');
      const id = Number(body.id || 0);
      const key = `${kind}:${id}`;
      if (!ACCOUNT_ROTATIONS[key]) return json({}, -1, '没有可回滚的轮换记录');
      delete ACCOUNT_ROTATIONS[key];
      ACCOUNT_PROBES[key] = { ok: true, lastProbeMinAgo: 0, fails: 0, ms: 152, error: null };
      return json({}, 0, '已回滚到旧凭据，下一轮同步会重新使用旧钥匙');
    }
    if (path === '/api/providers/account/disable') {
      const kind = String(body.kind || 'dns');
      const id = Number(body.id || 0);
      const store: any[] = kind === 'dns' ? DNS_ACCOUNTS : kind === 'cdn' ? CDN_ACCOUNTS : CERT_ACCOUNTS;
      const row: any = store.find((a) => Number(a.id) === id);
      if (!row) return json({}, -1, '账户不存在');
      row.disabled = 1;
      return json({}, 0, `「${row.name}」已停用：不再参与同步，凭据仍可恢复`);
    }
    if (path === '/api/providers/account/enable') {
      const kind = String(body.kind || 'dns');
      const id = Number(body.id || 0);
      const store: any[] = kind === 'dns' ? DNS_ACCOUNTS : kind === 'cdn' ? CDN_ACCOUNTS : CERT_ACCOUNTS;
      const row: any = store.find((a) => Number(a.id) === id);
      if (!row) return json({}, -1, '账户不存在');
      row.disabled = 0;
      return json({}, 0, `「${row.name}」已恢复启用，下一轮同步会重新使用它`);
    }
    if (path === '/api/vault/unlock') {
      if (String(body.passphrase || '').trim().length < 4) return json({}, -1, '主密码至少 4 位（演示环境）');
      VAULT_STATE.locked = false;
      return json({ unlocked: true }, 0, '保险库已解锁，本次会话内有效');
    }

    /* ---------------- 站点：安全规则启停 / WAF 模式（能力表不支持，明确拒绝） ---------------- */
    if (path === '/api/cdn/sites/security/rule') {
      return json({}, -1, '该厂商仅支持账号级安全配置：没有站点级规则开关接口');
    }

    if (path === '/api/cdn/sites/security/mode') {
      return json({}, -1, '该厂商仅支持账号级安全配置：没有站点级拦截/观察/关闭三态开关接口');
    }

    /* ---------------- 定时变更：启停 / 执行 / 保存 / 删除 ---------------- */
    if (path === '/api/schedules/toggle') {
      const p = SCHEDULE_PLANS.find((x: any) => x.id === Number(body.id));
      if (!p) return json({}, -1, '计划不存在');
      p.active = body.active !== undefined ? !!body.active : !p.active;
      if (p.active && p.pattern === 'once' && p.atMin == null) p.atMin = 1440;
      if (!p.active) return json({ id: p.id, active: false }, 0, '已暂停，到点不会再执行');
      return json({ id: p.id, active: true }, 0, p.pattern === 'once' ? '已启用，明天这个时间执行一次' : '已启用，按周期继续执行');
    }

    if (path === '/api/schedules/run') {
      const p = SCHEDULE_PLANS.find((x: any) => x.id === Number(body.id));
      if (!p) return json({}, -1, '计划不存在');
      if (p.recordMissing) return json({}, -1, '记录已经不存在，先修好计划再执行');
      p.lastMinAgo = 0;
      p.lastResult = 'ok';
      p.lastNote = '手动执行';
      if (p.pattern === 'once') {
        p.active = false;
        p.atMin = null;
      }
      SCHEDULE_RUNS.unshift({
        id: Math.max(0, ...SCHEDULE_RUNS.map((r: any) => r.id)) + 1,
        planId: p.id,
        fqdn: p.fqdn,
        action: p.action,
        atMinAgo: 0,
        result: 'ok',
        note: '手动执行',
      });
      return json({ id: p.id }, 0, '已执行，TTL 到期后全网生效');
    }

    if (path === '/api/schedules/save') {
      const rec = SCHEDULE_RECORDS.find((r: any) => r.fqdn === String(body.fqdn)) || SCHEDULE_RECORDS[0];
      const action = ['modify', 'enable', 'pause', 'delete'].includes(body.action) ? body.action : 'modify';
      const pattern = ['once', 'daily', 'weekly'].includes(body.pattern) ? body.pattern : 'once';
      if (action === 'modify' && !String(body.after || '').trim()) return json({}, -1, '修改记录值必须填目标值');
      const base: any = {
        rr: rec.rr,
        domain: rec.domain,
        fqdn: rec.fqdn,
        recordId: rec.fqdn,
        recordType: rec.type,
        line: rec.line,
        ttl: rec.ttl,
        before: rec.value,
        action,
        after: action === 'modify' ? String(body.after).trim() : null,
        pattern,
        time: String(body.time || '02:00'),
        weekday: pattern === 'weekly' ? Number(body.weekday) || 1 : undefined,
        atMin: pattern === 'once' ? Math.max(1, Number(body.atMin) || 120) : null,
      };
      if (body.id) {
        const p = SCHEDULE_PLANS.find((x: any) => x.id === Number(body.id));
        if (!p) return json({}, -1, '计划不存在');
        Object.assign(p, base, {
          active: body.active !== false,
          remark: body.remark !== undefined ? String(body.remark) : p.remark,
          recordMissing: false,
        });
        return json({ id: p.id }, 0, '已保存');
      }
      const id = Math.max(0, ...SCHEDULE_PLANS.map((x: any) => x.id)) + 1;
      SCHEDULE_PLANS.unshift({
        ...base,
        id,
        active: body.active !== false,
        by: 'ops',
        lastMinAgo: null,
        lastResult: null,
        remark: body.remark !== undefined ? String(body.remark) : '',
      });
      return json({ id }, 0, '已创建');
    }

    if (path === '/api/schedules/delete') {
      const i = SCHEDULE_PLANS.findIndex((x: any) => x.id === Number(body.id));
      if (i < 0) return json({}, -1, '计划不存在');
      SCHEDULE_PLANS.splice(i, 1);
      return json({}, 0, '已删除，历史执行记录保留');
    }

    /* ---------------- MCP：只读开关 / 测试连接 / 吊销 / 新增客户端 ---------------- */
    if (path === '/api/mcp/readonly') {
      MCP_READONLY = !!body.readonly;
      const writes = MCP_TOOLS.filter((t: any) => t.kind !== 'read').length;
      return json(
        { readonly: MCP_READONLY },
        0,
        MCP_READONLY ? `已开启只读模式：${writes} 个写工具不再暴露` : '已关闭只读模式',
      );
    }

    if (path === '/api/mcp/test') {
      const c = MCP_CLIENTS.find((x: any) => x.id === Number(body.id));
      if (!c) return json({}, -1, '令牌不存在或已吊销');
      if (c.deniedTool) {
        return json({}, -1, `连接失败：${c.deniedTool} 缺少 ${MCP_TOOLS.find((t: any) => t.name === c.deniedTool)?.scope}`);
      }
      return json({ tools: MCP_TOOLS.length }, 0, `连接正常：握手成功，当前可见 ${MCP_TOOLS.length} 个工具${MCP_READONLY ? '（只读模式）' : ''}`);
    }

    if (path === '/api/mcp/revoke') {
      if (!body.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
      const i = MCP_CLIENTS.findIndex((x: any) => x.id === Number(body.id));
      if (i < 0) return json({}, -1, '令牌不存在');
      const name = MCP_CLIENTS[i].name;
      MCP_CLIENTS.splice(i, 1);
      return json({ id: Number(body.id) }, 0, '已吊销，旧令牌立即失效（/mcp 返回 401）');
    }

    if (path === '/api/mcp/client/add') {
      if (!body.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
      const kind = ['claude', 'cursor', 'cline', 'custom'].includes(body.kind) ? body.kind : 'custom';
      const label: any = { claude: 'Claude Desktop', cursor: 'Cursor', cline: 'Cline', custom: '自定义客户端' };
      const id = Math.max(0, ...MCP_CLIENTS.map((x: any) => x.id)) + 1;
      const prefix = `dnsmgr_${Math.random().toString(36).slice(2, 8)}`;
      const token = `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
      MCP_CLIENTS.push({
        id,
        name: `MCP · ${label[kind]}`,
        kind,
        tokenPrefix: prefix,
        tokenName: `MCP · ${label[kind]}`,
        scopes: ['dns:read', 'cdn:read', 'cert:read'],
        status: 'never',
        lastMinAgo: null,
        calls24h: 0,
        fails24h: 0,
        ua: '等待第一次握手',
      });
      return json({ id, name: `MCP · ${label[kind]}`, token, prefix, endpoint: 'https://dns.example.com/mcp', scopes: ['dns:read', 'cdn:read', 'cert:read'], tools: MCP_READONLY ? MCP_TOOLS.filter((t: any) => t.kind === 'read').length : MCP_TOOLS.length }, 0, `已创建令牌，当前可见 ${MCP_READONLY ? MCP_TOOLS.filter((t: any) => t.kind === 'read').length : MCP_TOOLS.length} 个工具`);
    }

    /* ---------------- 优选 IP：数据源设置（新接口） ---------------- */
    if (path === '/api/optimize/settings') {
      const min = Number(body.optimize_ip_min);
      if (!Number.isInteger(min) || min < 10 || min > 10080) {
        return json({}, -1, '自动更新时间间隔需为 10-10080 分钟之间的整数');
      }
      if (typeof body.optimize_ip_api === 'string' || typeof body.optimize_ip_api === 'number') {
        OPT_SETTINGS.optimize_ip_api = String(body.optimize_ip_api);
      }
      if (body.optimize_ip_key !== undefined && String(body.optimize_ip_key) !== '**********') {
        OPT_SETTINGS.optimize_ip_key = String(body.optimize_ip_key ?? '') ? '**********' : '';
      }
      if (body.optimize_ip_proxy !== undefined && String(body.optimize_ip_proxy) !== '**********') {
        OPT_SETTINGS.optimize_ip_proxy = String(body.optimize_ip_proxy ?? '');
      }
      OPT_SETTINGS.optimize_ip_min = String(min);
      return json({}, 0, 'succ');
    }
    if (path === '/api/optimize/queryapi') {
      if (Number(body.optimize_ip_api) === 2) {
        return json({}, -1, 'xingpingcn.top 接口免费使用，无需密钥，无积分限制');
      }
      const k = String(body.optimize_ip_key ?? '');
      if (!k) return json({}, -1, '参数不能为空');
      return json({}, 0, '当前积分余额：4820');
    }

    /* ---------------- 优选 IP：执行 / 启停 / 保存 / 删除 ---------------- */
    if (path === '/api/optimize/run') {
      const t = PREFER_TASKS.find((x: any) => x.id === Number(body.id));
      if (!t) return json({}, -1, '任务不存在');
      if (t.recordState === 'empty') {
        t.failCount += 1;
        t.lastMinAgo = 0;
        t.history.unshift({ atMinAgo: 0, result: 'failed', changed: 0, note: '记录不存在' });
        return json({}, -1, '记录不存在，拉到了 IP 也写不进去。先恢复记录');
      }
      // 模拟：每轮换掉一部分 IP，延迟小幅波动
      let changed = 0;
      for (const l of t.lines) {
        const fresh = l.ips.map((x: any) => ({ ...x }));
        if (fresh.length && Math.random() < 0.6) {
          const i = Math.floor(Math.random() * fresh.length);
          const old = fresh[i].ip;
          const next = `104.16.${140 + Math.floor(Math.random() * 12)}.${1 + Math.floor(Math.random() * 60)}`;
          fresh[i] = { ip: next, ms: Math.max(18, Math.round(fresh[i].ms * (0.85 + Math.random() * 0.4))), loss: 0 };
          l.prev = [old, ...l.prev.filter((x: string) => x !== old)].slice(0, 4);
          changed += 1;
        }
        l.ips = fresh;
        l.changedMinAgo = changed ? 0 : l.changedMinAgo;
      }
      t.lastMinAgo = 0;
      t.failCount = 0;
      t.recordState = 'ok';
      if (t.trend.length) t.trend = [...t.trend.slice(1), t.trend[t.trend.length - 1]];
      t.history.unshift({ atMinAgo: 0, result: 'ok', changed, note: changed ? `换掉 ${changed} 个 IP` : '这一批和上一轮一样，不用改' });
      return json({ id: t.id, changed }, 0, changed ? `已更新，换掉 ${changed} 个 IP` : '已是最新，这一批没有变化');
    }

    if (path === '/api/optimize/toggle') {
      const t = PREFER_TASKS.find((x: any) => x.id === Number(body.id));
      if (!t) return json({}, -1, '任务不存在');
      t.active = body.active !== undefined ? !!body.active : !t.active;
      return json({ id: t.id, active: t.active }, 0, t.active ? '已启用，到点会重新拉取 IP' : '已暂停，记录里保留当前的 IP');
    }

    if (path === '/api/optimize/save') {
      const cycleMin = Math.max(10, Number(body.cycleMin) || 360);
      const perLine = Math.max(1, Math.min(50, Number(body.perLine) || 2));
      const ttl = Math.max(1, Math.min(3600, Number(body.ttl) || 60));
      if (body.id) {
        const t = PREFER_TASKS.find((x: any) => x.id === Number(body.id));
        if (!t) return json({}, -1, '任务不存在');
        t.cycleMin = cycleMin;
        t.perLine = perLine;
        t.ttl = ttl;
        t.provider = body.provider || t.provider;
        t.mode = body.mode || t.mode;
        t.iptype = body.iptype || t.iptype;
        t.remark = body.remark !== undefined ? String(body.remark) : t.remark;
        if (body.active !== undefined) t.active = !!body.active;
        return json({ id: t.id }, 0, '已保存，下一轮按新配置执行');
      }
      const id = Math.max(0, ...PREFER_TASKS.map((x: any) => x.id)) + 1;
      const fqdn = String(body.fqdn || '');
      const rr = fqdn.includes('.') ? fqdn.split('.')[0] : '@';
      const domain = fqdn.includes('.') ? fqdn.split('.').slice(1).join('.') : fqdn;
      PREFER_TASKS.unshift({
        id,
        rr: rr === domain ? '@' : rr,
        domain,
        provider: body.provider || 'cloudflare',
        mode: body.mode || 'tri',
        iptype: body.iptype || 'v4',
        perLine,
        ttl,
        cycleMin,
        active: true,
        lastMinAgo: null,
        failCount: 0,
        recordState: 'stale',
        source: 'wetest',
        remark: body.remark ? String(body.remark) : '',
        lines: [
          { key: 'telecom', ips: [], prev: [], changedMinAgo: null },
          { key: 'unicom', ips: [], prev: [], changedMinAgo: null },
          { key: 'mobile', ips: [], prev: [], changedMinAgo: null },
        ],
        history: [],
        trend: [],
      });
      return json({ id }, 0, '已创建，下一轮开始写入（也可以先点「立即执行」）');
    }

    if (path === '/api/optimize/delete') {
      const i = PREFER_TASKS.findIndex((x: any) => x.id === Number(body.id));
      if (i < 0) return json({}, -1, '任务不存在');
      PREFER_TASKS.splice(i, 1);
      return json({}, 0, '已删除任务；记录里现有的 IP 保留不动');
    }

    /* ---------------- 边缘任务：提交 / 重试 / 计划任务 ---------------- */
    if (path === '/api/edge/submit') {
      const kind = String(body.kind || 'purge-url');
      const scope = String(body.scope || 'url');
      const site = String(body.site || '');
      const targets: string[] = Array.isArray(body.targets) ? body.targets.filter(Boolean) : [];
      const count = scope === 'site' ? 32 : targets.length;
      if (!count) return json({}, -1, '没有可提交的内容');
      const id = Math.max(0, ...EDGE_TASKS.map((t: any) => t.id)) + 1;
      const running = EDGE_TASKS.filter((t: any) => t.status === 'running').length;
      const queued = EDGE_TASKS.filter((t: any) => t.status === 'queued').length;
      const task: any = {
        id,
        kind,
        target:
          scope === 'site'
            ? `${site}（全站）`
            : targets.length === 1
              ? targets[0]
              : `${site}${scope === 'dir' ? ' 目录' : ''}（${count} 条）`,
        site,
        provider: site === 'cdn-static.com' || site === 'img-cdn.com' || site === 'shop-example.cn' ? '腾讯云 EdgeOne' : '阿里云 DNS',
        status: running < 3 && !queued ? 'running' : 'queued',
        total: count,
        ok: 0,
        failed: 0,
        startMinAgo: 0,
        durSec: 0,
        by: 'ops',
        trigger: 'manual',
        nodes: 32,
        nodesDone: 0,
        hitBefore: site === 'shop-example.cn' ? 94.8 : site === 'img-cdn.com' ? 95.3 : 92.6,
        hitAfter: null,
        queueAhead: running < 3 && !queued ? 0 : running + queued,
        note: String(body.note || ''),
        failures: [],
      };
      EDGE_TASKS.unshift(task);
      if (kind !== 'preheat') EDGE_HOURLY_PURGE[23] += count;
      // 让「提交后马上看到变成生效中」这件事在预览里成立
      setTimeout(() => {
        task.status = 'running';
        task.durSec = 30;
        task.nodesDone = 8;
      }, 2500);
      return json({ id, total: count, queued: task.status === 'queued' }, 0, task.status === 'queued' ? '已进入队列' : '已开始下发');
    }

    if (path === '/api/edge/retry') {
      const src = EDGE_TASKS.find((t: any) => t.id === Number(body.id));
      if (!src) return json({}, -1, '任务不存在');
      const targets = (src.failures || []).map((f: any) => f.url);
      if (!targets.length) return json({}, -1, '这个任务没有失败项');
      const id = Math.max(0, ...EDGE_TASKS.map((t: any) => t.id)) + 1;
      EDGE_TASKS.unshift({
        id,
        kind: src.kind,
        target: `#${src.id} 的失败项（${targets.length} 条）`,
        site: src.site,
        provider: src.provider,
        status: 'running',
        total: targets.length,
        ok: 0,
        failed: 0,
        startMinAgo: 0,
        durSec: 0,
        by: 'ops',
        trigger: 'manual',
        nodes: 32,
        nodesDone: 0,
        hitBefore: src.hitAfter ?? src.hitBefore ?? null,
        hitAfter: null,
        queueAhead: 0,
        retryOf: src.id,
        failures: [],
      });
      return json({ id }, 0, `已只重试 ${targets.length} 条失败项`);
    }

    if (path === '/api/edge/job/toggle') {
      const job = EDGE_JOBS.find((j: any) => j.id === Number(body.id));
      if (!job) return json({}, -1, '计划任务不存在');
      job.enabled = body.enabled !== undefined ? !!body.enabled : !job.enabled;
      job.nextMin = job.enabled ? (job.cycleType === 'interval' ? job.intervalMin : 120) : null;
      return json({ id: job.id, enabled: job.enabled }, 0, job.enabled ? '已启用，按周期继续跑' : '已暂停，不会再自动提交');
    }

    if (path === '/api/edge/job/save') {
      const job = EDGE_JOBS.find((j: any) => j.id === Number(body.id));
      if (!job) return json({}, -1, '计划任务不存在');
      if (body.name !== undefined) job.name = String(body.name).trim() || job.name;
      if (body.cycleType !== undefined) job.cycleType = body.cycleType === 'interval' ? 'interval' : 'daily';
      if (body.runTime !== undefined) job.runTime = String(body.runTime || '03:00');
      if (body.intervalMin !== undefined) job.intervalMin = Math.min(10080, Math.max(5, Number(body.intervalMin) || 60));
      if (Array.isArray(body.urls)) {
        job.sample = body.urls.slice(0, 4);
        job.urls = body.urls.length;
      }
      if (body.enabled !== undefined) job.enabled = !!body.enabled;
      job.nextMin = job.enabled ? (job.cycleType === 'interval' ? job.intervalMin : 120) : null;
      return json({ id: job.id }, 0, '已保存');
    }

    /* ---------------- 值班与交接 ---------------- */
    if (/^\/api\/oncall\//.test(path)) {
      const audit = (action: string, target: string, summary: string, detail: any) => {
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2, username: 'ops', user_role: '运维', module: 'oncall',
          action, method: 'POST', path, route: path,
          target_type: 'oncall', target_id: target, target_name: target,
          summary, detail: detail || {}, changes: [],
          result: 1, errmsg: '', status: 200,
          ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 21, addtime: `${settingsAt(new Date())}:00`,
        });
      };

      const byName = (n: string) => Object.values(OC_PEOPLE).find((p: any) => p.name === n) as any;

      if (path === '/api/oncall/nag') {
        const item = OC_HANDOFF.find((x: any) => Number(x.id) === Number(body.id));
        if (!item) return json({}, -1, '这条交接不存在');
        if (item.ack) return json({}, -1, '对方已经接手了');
        item.nags = (item.nags || 0) + 1;
        audit('oncall.nag', item.title, `催确认：${item.title}（第 ${item.nags} 次）`, { id: item.id, to: item.to });
        return json({ nags: item.nags }, 0, `已提醒 ${item.to}，第 ${item.nags} 次`);
      }

      if (path === '/api/oncall/escalate') {
        const item = OC_HANDOFF.find((x: any) => Number(x.id) === Number(body.id));
        if (!item) return json({}, -1, '这条交接不存在');
        item.escalatedTo = String(body.to || '张予');
        item.ack = false;
        audit('oncall.escalate', item.title, `升级交接：${item.title} → ${item.escalatedTo}`, { id: item.id, to: item.escalatedTo });
        return json({ escalatedTo: item.escalatedTo }, 0, `已升级给 ${item.escalatedTo}`);
      }

      if (path === '/api/oncall/shift') {
        const day = OC_DAYS.find((d: any) => d.offset === Number(body.offset));
        if (!day) return json({}, -1, '找不到这一天');
        if (!['primary', 'secondary', 'lead'].includes(String(body.role))) return json({}, -1, '角色不合法');
        const who = byName(String(body.username || ''));
        if (!who) return json({}, -1, '找不到这个人');
        const slot = day.slots.find((s: any) => s.role === body.role);
        if (slot) {
          slot.person = who;
          slot.swapped = undefined;
          slot.coverFor = undefined;
        } else {
          day.slots.push({ role: body.role, person: who });
        }
        audit('oncall.shift', `${body.offset}:${body.role}`, `排班：第 ${body.offset} 天 ${body.role} → ${who.name}`, { offset: body.offset, role: body.role, username: who.name });
        return json({ offset: body.offset, role: body.role, username: who.name }, 0, `已安排 ${who.name} 值班`);
      }

      if (path === '/api/oncall/swap') {
        const day = OC_DAYS.find((d: any) => d.offset === Number(body.offset));
        if (!day) return json({}, -1, '找不到这一天');
        const mine = day.slots.find((s: any) => s.person.name === OC_ME.name);
        if (!mine) return json({}, -1, '这一天不是你值班');
        const who = byName(String(body.withWho || ''));
        if (!who) return json({}, -1, '找不到这个人');
        const target = day.slots.find((s: any) => s.person.name === who.name);
        if (target) {
          target.person = mine.person;
          target.swapped = true;
          target.coverFor = OC_ME.name;
          mine.person = who;
        } else {
          mine.person = who;
        }
        mine.swapped = true;
        mine.coverFor = mine.coverFor || who.name;
        audit('oncall.swap', `${body.offset}`, `换班：${OC_ME.name} ↔ ${who.name}（第 ${body.offset} 天）`, { offset: body.offset, with: who.name, reason: body.reason });
        return json({}, 0, '换班已完成');
      }

      if (path === '/api/oncall/silence') {
        const minutes = Math.max(1, Number(body.minutes) || 0);
        if (!String(body.reason || '').trim()) return json({}, -1, '写清为什么静默');
        const item = {
          id: Math.max(0, ...OC_SILENCES.map((x: any) => Number(x.id))) + 1,
          target: String(body.target || '全部告警'),
          inMin: 0,
          durationMin: minutes,
          reason: String(body.reason).trim(),
          by: OC_ME.name,
          extended: 0,
        };
        OC_SILENCES.unshift(item);
        audit('oncall.silence', item.target, `静默 ${minutes} 分钟：${item.target}`, { id: item.id, reason: item.reason });
        return json({ id: item.id }, 0, `已静默 ${minutes} 分钟，期间告警仍会记录`);
      }

      if (path === '/api/oncall/silence/extend') {
        const item = OC_SILENCES.find((x: any) => Number(x.id) === Number(body.id));
        if (!item) return json({}, -1, '这段静默已经结束了');
        item.durationMin += 30;
        item.extended += 1;
        audit('oncall.silence', item.target, `延长静默 ${item.target} 30 分钟（第 ${item.extended} 次）`, { id: item.id });
        return json({ extended: item.extended }, 0, '已延长 30 分钟');
      }

      return json({}, -1, '未知的值班操作');
    }

    /* ---------------- 告警中心 ---------------- */
    if (/^\/api\/alerts\//.test(path)) {
      const audit = (action: string, target: string, summary: string, detail: any) => {
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2, username: 'ops', user_role: '运维', module: 'alerts',
          action, method: 'POST', path, route: path,
          target_type: 'alert', target_id: target, target_name: target,
          summary, detail: detail || {}, changes: [],
          result: 1, errmsg: '', status: 200,
          ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 18, addtime: `${settingsAt(new Date())}:00`,
        });
      };
      // 凭据类告警是派生的，但状态要能改：和静态告警放在同一张查找表里
      const find = () => [...ALERTS, ...credAlerts()].find((a: any) => Number(a.id) === Number(body.id));

      if (path === '/api/alerts/ack') {
        const a = find();
        if (!a) return json({}, -1, '找不到这条告警');
        if (a.state !== 'firing') return json({}, -1, '这条已经有人接了');
        a.state = 'acked';
        a.ackBy = '李默';
        a.ackMinAgo = 0;
        a.events.push({ atMinAgo: 0, kind: 'ack', text: '李默认领', by: '李默' });
        audit('alert.ack', a.title, `认领告警：${a.title}`, { id: a.id });
        return json({ ackBy: '李默' }, 0, '已认领，接下来就看你的了');
      }

      if (path === '/api/alerts/silence') {
        const a = find();
        if (!a) return json({}, -1, '找不到这条告警');
        const minutes = Math.max(1, Number(body.minutes) || 0);
        const reason = String(body.reason || '').trim();
        if (!minutes) return json({}, -1, '选一个静默时长');
        if (reason.length < 6) return json({}, -1, '写清为什么静默，至少 6 个字');
        if (a.state === 'resolved' || a.state === 'false') return json({}, -1, '这条已经关了，不用静默');
        a.state = 'silenced';
        a.silenceMin = minutes;
        a.silencedAt = Date.now();
        // 静默不等于认领：不计入平均认领时长，也仍在「没人接」之外单独统计
        a.events.push({ atMinAgo: 0, kind: 'action', text: `静默 ${minutes} 分钟：${reason}`, by: '李默' });
        ALERT_SILENCES.unshift({
          id: ++alertSeq,
          target: a.target.name,
          by: '李默',
          reason,
          remainMin: minutes,
          scope: `单条告警 · ${a.title.slice(0, 16)}`,
          startedAt: Date.now(),
        });
        audit('alert.silence', a.title, `静默 ${minutes} 分钟：${a.title}`, { id: a.id, reason, minutes });
        return json({ silenceMin: minutes }, 0, `已静默 ${minutes} 分钟，期间仍会记录`);
      }

      if (path === '/api/alerts/escalate') {
        const a = find();
        if (!a) return json({}, -1, '找不到这条告警');
        const to = String(body.to || '').trim();
        if (!to) return json({}, -1, '选一个升级对象');
        a.escalatedTo = to;
        a.events.push({ atMinAgo: 0, kind: 'notify', text: `升级给 ${to}`, by: '李默' });
        audit('alert.escalate', a.title, `升级告警：${a.title} → ${to}`, { id: a.id, to });
        return json({ escalatedTo: to }, 0, `已升级给 ${to}`);
      }

      if (path === '/api/alerts/resolve') {
        const a = find();
        if (!a) return json({}, -1, '找不到这条告警');
        const note = String(body.note || '').trim();
        if (note.length < 6) return json({}, -1, '写一句怎么处理的，至少 6 个字');
        a.state = 'resolved';
        a.resolvedMinAgo = 0;
        a.closeNote = note;
        a.events.push({ atMinAgo: 0, kind: 'resolve', text: `关闭：${note}`, by: '李默' });
        audit('alert.resolve', a.title, `关闭告警：${a.title}`, { id: a.id, note });
        return json({}, 0, '已关闭，恢复记录里能查到');
      }

      if (path === '/api/alerts/false') {
        const a = find();
        if (!a) return json({}, -1, '找不到这条告警');
        const reason = String(body.reason || '').trim();
        if (reason.length < 6) return json({}, -1, '写清为什么是误报，至少 6 个字');
        a.state = 'false';
        a.falseReason = reason;
        a.resolvedMinAgo = 0;
        a.events.push({ atMinAgo: 0, kind: 'note', text: `标记误报：${reason}`, by: '李默' });
        audit('alert.false', a.title, `标记误报：${a.title}`, { id: a.id, reason });
        return json({}, 0, '已记下，别让同一条再响第三次');
      }

      if (path === '/api/alerts/rule') {
        const r = ALERT_RULES.find((x: any) => Number(x.id) === Number(body.id));
        if (!r) return json({}, -1, '找不到这条规则');
        r.enabled = !r.enabled;
        audit('alert.rule', r.name, `${r.enabled ? '启用' : '停用'}规则：${r.name}`, { id: r.id, enabled: r.enabled });
        return json({ enabled: r.enabled }, 0, r.enabled ? '规则已启用' : '规则已停用，告警会重新按原样推送');
      }

      return json({}, -1, '未知的告警操作');
    }

    /* ---------------- 事故复盘 ---------------- */
    if (/^\/api\/incidents\//.test(path)) {
      const audit = (action: string, target: string, summary: string, detail: any) => {
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2, username: 'ops', user_role: '运维', module: 'incident',
          action, method: 'POST', path, route: path,
          target_type: 'incident', target_id: target, target_name: target,
          summary, detail: detail || {}, changes: [],
          result: 1, errmsg: '', status: 200,
          ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 26, addtime: `${settingsAt(new Date())}:00`,
        });
      };
      const findInc = () => INCIDENTS.find((i: any) => Number(i.id) === Number(body.id));

      if (path === '/api/incidents/create') {
        const title = String(body.title || '').trim();
        if (title.length < 4) return json({}, -1, '标题至少写 4 个字');
        const nextId = Math.max(0, ...INCIDENTS.map((i: any) => Number(i.id) || 0)) + 1;
        const code = `INC-2026-${String(nextId).padStart(3, '0')}`;
        INCIDENTS.unshift({
          id: nextId,
          code,
          title,
          sev: ['sev1', 'sev2', 'sev3'].includes(String(body.sev)) ? String(body.sev) : 'sev2',
          state: 'ongoing',
          startMinAgo: 0,
          endMinAgo: null,
          summary: String(body.summary || ''),
          rootCause: '',
          impact: { users: 0, failRate: 0, requests: 0, sites: [], external: false },
          curve: [],
          timeline: [{ atMinAgo: 0, kind: 'detect', text: `记录事故：${title}` }],
          whys: [],
          good: [],
          bad: [],
          actions: [],
          related: [],
          owner: 'ops',
          announced: false,
          canManage: true,
        });
        audit('incident.create', code, `记录事故 ${code}：${title}`, { id: nextId, sev: body.sev });
        return json({ id: nextId, code }, 0, '已记录事故');
      }

      if (path === '/api/incidents/action') {
        const inc = findInc();
        if (!inc) return json({}, -1, '找不到这起事故');
        if (!body.actionId && body.text) {
          const text = String(body.text).trim();
          if (text.length < 4) return json({}, -1, '改进项至少写 4 个字');
          const aid = Math.max(0, ...inc.actions.map((a: any) => Number(a.id) || 0)) + 1;
          inc.actions.push({ id: aid, text, owner: String(body.owner || 'ops'), dueDay: Number(body.dueDay ?? 7), state: 'todo' });
          audit('incident.action', inc.code, `${inc.code} 新增行动项「${text}」`, { id: inc.id, actionId: aid });
          return json({ id: aid }, 0, '已添加');
        }
        const act = inc.actions.find((a: any) => Number(a.id) === Number(body.actionId));
        if (!act) return json({}, -1, '找不到这条行动项');
        if (body.state) {
          const next = String(body.state);
          if (!['todo', 'doing', 'done', 'dropped'].includes(next)) return json({}, -1, '状态不合法');
          act.state = next;
          audit('incident.action', inc.code, `${inc.code} 行动项「${act.text}」→ ${next}`, {
            id: inc.id,
            actionId: act.id,
            state: next,
          });
          return json({ state: next }, 0, next === 'done' ? '已完成，记得在复盘里写结果' : '已更新');
        }
        if (body.dueDay != null) {
          act.dueDay = Number(body.dueDay);
          audit('incident.due', inc.code, `${inc.code} 行动项「${act.text}」改期到 ${act.dueDay} 天后`, {
            id: inc.id,
            actionId: act.id,
            dueDay: act.dueDay,
          });
          return json({ dueDay: act.dueDay }, 0, '已改期，负责人会收到通知');
        }
        return json({}, -1, '没说要改什么');
      }

      if (path === '/api/incidents/review') {
        const inc = findInc();
        if (!inc) return json({}, -1, '找不到这起事故');
        const root = String(body.rootCause || '').trim();
        if (root.length < 8) return json({}, -1, '根因至少写 8 个字，别写「操作失误」');
        inc.rootCause = root;
        if (Array.isArray(body.whys)) inc.whys = body.whys;
        if (Array.isArray(body.good)) inc.good = body.good;
        if (Array.isArray(body.bad)) inc.bad = body.bad;
        if (inc.state === 'mitigated') inc.state = 'reviewing';
        audit('incident.review', inc.code, `更新复盘：${inc.code}`, { id: inc.id, root });
        return json({ state: inc.state }, 0, '复盘已保存');
      }

      if (path === '/api/incidents/state') {
        const inc = findInc();
        if (!inc) return json({}, -1, '找不到这起事故');
        const next = String(body.state || '');
        if (!['ongoing', 'mitigated', 'reviewing', 'closed'].includes(next)) return json({}, -1, '状态不合法');
        if (next === 'closed') {
          const open = inc.actions.filter((a: any) => a.state !== 'done' && a.state !== 'dropped');
          if (open.length) return json({}, -1, `还有 ${open.length} 条行动项没完成，先把人排上再关`);
        }
        inc.state = next;
        if (next === 'closed') inc.endMinAgo = inc.endMinAgo ?? 0;
        audit('incident.state', inc.code, `事故状态：${inc.code} → ${next}`, { id: inc.id, state: next });
        const msg =
          next === 'mitigated'
            ? '已标记缓解，接下来把复盘写完'
            : next === 'reviewing'
              ? '已进入复盘，根因写清楚后再关闭'
              : '事故已关闭，行动项仍会继续跟进';
        return json({ state: next }, 0, msg);
      }

      return json({}, -1, '未知的事故操作');
    }

    /* ---------------- 变更审批 ---------------- */
    if (/^\/api\/approvals\//.test(path)) {
      const audit = (action: string, target: string, summary: string, detail: any) => {
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2, username: 'ops', user_role: '运维', module: 'change',
          action, method: 'POST', path, route: path,
          target_type: 'approval', target_id: target, target_name: target,
          summary, detail: { ...detail, note: detail?.note || '' }, changes: [],
          result: 1, errmsg: '', status: 200,
          ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 24, addtime: `${settingsAt(new Date())}:00`,
        });
      };

      const findOne = (id: any) => APPROVALS.find((a: any) => Number(a.id) === Number(id));

      if (path === '/api/approvals/decision') {
        const a = findOne(body.id);
        if (!a) return json({}, -1, '审批单不存在');
        if (a.state !== 'pending') return json({}, -1, '这张单已经不在待批状态');
        if (a.expireInSec <= 0) return json({}, -1, '已经过期，需要重新申请');
        if (a.requester.name === AP_ME.name && a.need.excludeRequester) return json({}, -1, '不能批自己发起的变更');

        const at = fmtAt(new Date()).slice(0, 16);
        const mine = a.approvers.find((x: any) => x.name === AP_ME.name);
        if (body.decision === 'reject') {
          if (!String(body.note || '').trim()) return json({}, -1, '驳回要写理由');
          if (mine) {
            mine.state = 'no';
            mine.at = at;
            mine.note = String(body.note).trim();
          } else {
            a.approvers.push({ name: AP_ME.name, role: AP_ME.role, state: 'no', at, note: String(body.note).trim() });
          }
          a.state = 'rejected';
          audit('approval.reject', a.no, `驳回 ${a.no}：${a.title}`, { id: a.id, note: body.note });
          return json({ state: a.state }, 0, '已驳回');
        }

        if (mine) {
          mine.state = 'ok';
          mine.at = at;
          mine.note = String(body.note || '').trim() || mine.note;
        } else {
          a.approvers.push({ name: AP_ME.name, role: AP_ME.role, state: 'ok', at, note: String(body.note || '').trim() });
        }
        const ok = a.approvers.filter((x: any) => x.state === 'ok').length;
        if (ok >= a.need.count) {
          a.state = 'approved';
          a.windowMin = a.windowMin || 30;
          a.windowLeftSec = a.windowMin * 60;
          a.snapshot = a.snapshot || { label: `执行前校验：${a.change.scope.records || a.change.scope.nodes || 1} 个对象自批准后未变更`, ok: true };
        }
        audit('approval.approve', a.no, `通过 ${a.no}：${a.title}`, { id: a.id, ok, need: a.need.count });
        return json({ state: a.state, ok, need: a.need.count }, 0, a.state === 'approved' ? '已通过，进入执行窗口' : '已记录你的批准');
      }

      if (path === '/api/approvals/execute') {
        const a = findOne(body.id);
        if (!a) return json({}, -1, '审批单不存在');
        if (!body.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        if (a.state !== 'approved') return json({}, -1, '还没批准完，不能执行');
        if (a.windowLeftSec !== undefined && a.windowLeftSec <= 0) return json({}, -1, '执行窗口已过期，需要重新申请');
        if (a.snapshot && !a.snapshot.ok) return json({}, -1, '目标在批准后被改动过，请重新提交');
        a.state = 'done';
        a.execution = { at: fmtAt(new Date()).slice(0, 16), result: 'ok', note: `${a.change.target} 已按申请内容执行` };
        audit('approval.execute', a.no, `执行 ${a.no}：${a.title}`, { id: a.id });
        return json({ state: 'done' }, 0, '已执行');
      }

      if (path === '/api/approvals/withdraw') {
        const a = findOne(body.id);
        if (!a) return json({}, -1, '审批单不存在');
        if (a.state !== 'pending' && a.state !== 'approved') return json({}, -1, '这张单已经结束');
        a.state = 'withdrawn';
        audit('approval.withdraw', a.no, `撤回 ${a.no}：${a.title}`, { id: a.id });
        return json({ state: 'withdrawn' }, 0, '已撤回');
      }

      if (path === '/api/approvals/review') {
        const a = findOne(body.id);
        if (!a || !a.review) return json({}, -1, '没有待复核的紧急变更');
        a.review.done = true;
        a.stateNote = '紧急执行已复核，记录归档';
        audit('approval.review', a.no, `复核紧急执行 ${a.no}`, { id: a.id, note: body.note });
        return json({ done: true }, 0, '已标记复核完成');
      }

      if (path === '/api/approvals/submit') {
        const d = body.draft || {};
        if (!String(d.title || '').trim()) return json({}, -1, '先写一句这次改什么');
        if (String(d.reason || '').trim().length < 8) return json({}, -1, '为什么改，至少写 8 个字');

        const seq = Math.max(...APPROVALS.map((a: any) => Number(a.id))) + 1;
        const score = Math.max(
          0,
          (d.baseScore || 20) +
            Math.min(24, d.records > 1 ? Math.round(Math.log2(d.records + 1) * 6) : 0) +
            (d.production ? 18 : 0) +
            ((d.sites || 0) > 0 ? 10 : 0) +
            (d.paid ? 6 : 0),
        );
        const level = score >= 78 ? 'critical' : score >= 62 ? 'high' : score >= 46 ? 'medium' : 'low';
        const need = level === 'critical'
          ? { count: 2, roles: ['运维负责人', '安全'], excludeRequester: true }
          : level === 'high'
            ? { count: 2, roles: ['运维'], excludeRequester: true }
            : level === 'medium'
              ? { count: 1, roles: ['运维'], excludeRequester: true }
              : { count: 0, roles: [], excludeRequester: false };

        const fresh = {
          id: seq,
          no: `CHG-2026-0${seq}`,
          title: String(d.title).trim(),
          reason: String(d.reason).trim(),
          requester: { name: AP_ME.name, role: AP_ME.role, dept: '基础设施' },
          createdAt: fmtAt(new Date()).slice(0, 16),
          expireInSec: 48 * 3600,
          ttlHours: 48,
          change: {
            kind: d.kind || 'dns',
            action: d.action || 'update',
            label: d.label || '变更',
            target: String(d.target || '').trim(),
            diff: Array.isArray(d.diff) && d.diff.length
              ? d.diff
              : [{ key: '1', label: '变更内容', before: '（见申请说明）', after: String(d.title).trim(), tone: 'mod' }],
            scope: {
              records: Number(d.records) || 0,
              domains: Number(d.domains) || 0,
              nodes: Number(d.nodes) || 0,
              sites: Number(d.sites) || 0,
              production: !!d.production,
              paid: !!d.paid,
            },
          },
          risk: {
            level,
            score,
            factors: [{ label: '按申请内容估算', points: score, note: '分数由操作类型、影响数量与环境共同决定' }],
          },
          need,
          approvers: !need.count
            ? []
            : need.count >= 2
              ? [
                  { name: '张予', role: '运维', state: 'wait' },
                  { name: '李默', role: '运维', state: 'wait' },
                ]
              : [{ name: '张予', role: '运维', state: 'wait' }],
          state: need.count ? 'pending' : 'approved',
          windowMin: 60,
          windowLeftSec: need.count ? undefined : 3600,
          snapshot: need.count ? undefined : { label: '执行前校验：尚未执行', ok: true },
          source: '审批中心',
          stateNote: need.count ? '' : '低风险，无需他人批准；一小时内可执行',
        };
        APPROVALS.unshift(fresh);
        audit('approval.submit', fresh.no, `提交变更申请 ${fresh.no}：${fresh.title}`, { id: fresh.id, score, level });
        return json({ id: fresh.id, no: fresh.no, state: fresh.state, score, level }, 0, need.count ? '已提交，等待审批' : '低风险，可直接执行');
      }

      if (path === '/api/approvals/rule') {
        const r = APPROVAL_RULES.find((x: any) => Number(x.id) === Number(body.id));
        if (!r) return json({}, -1, '规则不存在');
        if (body.enabled !== undefined) r.enabled = !!body.enabled;
        audit('approval.rule', r.name, `${r.enabled ? '启用' : '停用'}审批规则「${r.name}」`, { id: r.id, enabled: r.enabled });
        return json({ enabled: r.enabled }, 0, r.enabled ? '已启用' : '已停用');
      }

      return json({}, -1, '未知的审批操作');
    }

    /* ---------------- 失败重试策略 ---------------- */
    if (/^\/api\/retries\//.test(path)) {
      const audit = (action: string, target: string, summary: string, detail: any) => {
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2, username: 'ops', user_role: '运维', module: 'automation',
          action, method: 'POST', path, route: path,
          target_type: 'retry', target_id: target, target_name: target,
          summary, detail, changes: [],
          result: 1, errmsg: '', status: 200,
          ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 28, addtime: `${settingsAt(new Date())}:00`,
        });
      };

      if (path === '/api/retries/toggle') {
        const p = RETRY_POLICIES.find((x: any) => Number(x.id) === Number(body.id));
        if (!p) return json({}, -1, '策略不存在');
        p.enabled = body.enabled === undefined ? !p.enabled : !!body.enabled;
        audit('retry.toggle', p.name, `${p.enabled ? '启用' : '停用'}重试策略「${p.name}」`, { id: p.id, enabled: p.enabled });
        return json({ enabled: p.enabled }, 0, p.enabled ? '已启用' : '已停用');
      }

      if (path === '/api/retries/save') {
        const src = body.policy || body;
        const name = String(src.name || '').trim();
        if (!name) return json({}, -1, '给策略起个名字');
        if (!Array.isArray(src.classes) || !src.classes.length) return json({}, -1, '至少选一类失败');
        const payload = {
          name,
          note: String(src.note || ''),
          enabled: src.enabled !== false,
          classes: src.classes,
          kinds: Array.isArray(src.kinds) ? src.kinds : [],
          maxAttempts: Math.max(0, Math.min(8, Number(src.maxAttempts) || 0)),
          mode: src.mode || 'fixed',
          baseSec: Math.max(0, Number(src.baseSec) || 0),
          factor: Math.max(1, Number(src.factor) || 1),
          capSec: Math.max(0, Number(src.capSec) || 0),
          jitter: Math.max(0, Math.min(50, Number(src.jitter) || 0)),
          onExhaust: src.onExhaust || 'notify',
          fallback: String(src.fallback || ''),
          windowMin: Math.max(0, Number(src.windowMin) || 0),
        };
        if (src.id) {
          const p = RETRY_POLICIES.find((x: any) => Number(x.id) === Number(src.id));
          if (!p) return json({}, -1, '策略不存在');
          Object.assign(p, payload);
          audit('retry.save', p.name, `修改重试策略「${p.name}」`, { id: p.id, classes: payload.classes, max: payload.maxAttempts });
          return json({ id: p.id }, 0, '已保存');
        }
        retryPolicySeq += 1;
        RETRY_POLICIES.push({ id: retryPolicySeq, ...payload, hit7d: 0, saved7d: 0 });
        audit('retry.save', name, `新建重试策略「${name}」`, { id: retryPolicySeq });
        return json({ id: retryPolicySeq }, 0, '已创建');
      }

      if (path === '/api/retries/delete') {
        const i = RETRY_POLICIES.findIndex((x: any) => Number(x.id) === Number(body.id));
        if (i < 0) return json({}, -1, '策略不存在');
        const [p] = RETRY_POLICIES.splice(i, 1);
        audit('retry.delete', p.name, `删除重试策略「${p.name}」`, { id: p.id, classes: p.classes });
        return json({}, 0, '已删除');
      }

      if (path === '/api/retries/queue') {
        const i = RETRY_QUEUE.findIndex((x: any) => Number(x.id) === Number(body.id));
        if (i < 0) return json({}, -1, '这条重试已经不在队列里了');
        const job = RETRY_QUEUE[i];
        const action = body.action === 'drop' ? 'drop' : 'now';
        RETRY_QUEUE.splice(i, 1);
        if (action === 'now') {
          // 立即重试也要进运行记录，否则「重试过」这件事无处可查
          const at = fmtSec(new Date());
          RUNS.unshift({
            id: Math.max(0, ...RUNS.map((r: any) => Number(r.id))) + 1,
            type: `task.${(job.taskKey || '').split('-')[0] === 'check' ? 'check' : (job.taskKey || '').split('-')[0]}:${(job.taskKey || '').split('-')[1] || 0}`,
            status: 'running',
            total: 1,
            done: 0,
            failed: 0,
            created_at: at,
            started_at: at,
            finished_at: null,
            error: '',
            trigger: 'manual',
          });
          audit('retry.now', job.taskTitle, `立即重试「${job.taskTitle}」（第 ${job.attempt} 次）`, { jobId: job.jobId, cls: job.cls });
          return json({}, 0, '已立即重试');
        }
        audit('retry.drop', job.taskTitle, `放弃「${job.taskTitle}」的第 ${job.attempt} 次重试`, { jobId: job.jobId, cls: job.cls });
        return json({}, 0, '已放弃这次重试');
      }

      return json({}, -1, '未知的重试操作');
    }


    /* ---------------- 依赖编排 ---------------- */
    if (/^\/api\/chains\//.test(path)) {
      const findChain = (id: number) => CHAINS.find((c: any) => Number(c.id) === id);
      const audit = (action: string, target: string, summary: string, detail: any) => {
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2, username: 'ops', user_role: '运维', module: 'automation',
          action, method: 'POST', path, route: path,
          target_type: 'chain', target_id: target, target_name: target,
          summary, detail, changes: [],
          result: 1, errmsg: '', status: 200,
          ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 42, addtime: `${settingsAt(new Date())}:00`,
        });
      };
      // 每轮跑完的耗时是逐步累加的，这里给个「还在跑」的占位
      const nowSec = () => fmtSec(new Date());

      if (path === '/api/chains/toggle') {
        const c = findChain(Number(body.id));
        if (!c) return json({}, -1, '链不存在');
        c.enabled = body.enabled === undefined ? !c.enabled : !!body.enabled;
        audit('chain.toggle', c.name, `${c.enabled ? '启用' : '停用'}依赖链「${c.name}」`, { id: c.id, enabled: c.enabled });
        return json({ enabled: c.enabled }, 0, c.enabled ? '已启用' : '已停用');
      }

      if (path === '/api/chains/delete') {
        const i = CHAINS.findIndex((c: any) => Number(c.id) === Number(body.id));
        if (i < 0) return json({}, -1, '链不存在');
        const [c] = CHAINS.splice(i, 1);
        audit('chain.delete', c.name, `删除依赖链「${c.name}」`, { id: c.id, steps: c.steps.length });
        return json({}, 0, '已删除');
      }

      if (path === '/api/chains/save') {
        const src = body.chain || body;
        const steps = Array.isArray(src.steps) ? src.steps : [];
        if (!String(src.name || '').trim()) return json({}, -1, '给这条链起个名字');
        if (!steps.length) return json({}, -1, '至少要有一个步骤');
        // 同一任务被同一条链引用两次，等于用同一份结果跑两遍，直接拒绝
        const seen = new Set<string>();
        for (const s of steps) {
          const k = s.taskKey || s.label;
          if (seen.has(k)) return json({}, -1, `「${s.label}」在这条链里出现了两次`);
          seen.add(k);
        }
        const payload = {
          name: String(src.name).trim(),
          note: String(src.note || ''),
          enabled: src.enabled !== false,
          trigger: src.trigger || 'manual',
          triggerText: String(src.triggerText || '手动触发'),
          triggerDetail: String(src.triggerDetail || ''),
          owner: 'ops',
          after: src.after ?? null,
          steps: steps.map((s: any, i: number) => ({
            key: `s${i + 1}`,
            mode: s.mode === 'task' ? 'task' : 'action',
            taskKey: s.mode === 'task' ? s.taskKey : undefined,
            act: s.mode === 'task' ? undefined : s.act || 'probe',
            label: String(s.label || '未命名步骤'),
            target: String(s.target || ''),
            gate: s.gate || 'success',
            timeoutMin: Number(s.timeoutMin) || 10,
            state: 'idle',
          })),
        };
        if (src.id) {
          const c = findChain(Number(src.id));
          if (!c) return json({}, -1, '链不存在');
          Object.assign(c, payload);
          audit('chain.save', c.name, `修改依赖链「${c.name}」`, { id: c.id, steps: payload.steps.length });
          return json({ id: c.id }, 0, '已保存');
        }
        chainSeq += 1;
        CHAINS.push({ id: chainSeq, ...payload, history: [] });
        audit('chain.save', payload.name, `新建依赖链「${payload.name}」（${payload.steps.length} 步）`, { id: chainSeq });
        return json({ id: chainSeq }, 0, '已创建');
      }

      if (path === '/api/chains/run') {
        const c = findChain(Number(body.id));
        if (!c) return json({}, -1, '链不存在');
        if (!c.steps.length) return json({}, -1, '这条链还没有步骤');
        const at = nowSec();
        c.cycle = { id: `CR-${Date.now().toString().slice(-6)}`, startedAt: at, trigger: '手动重跑', at: 0 };
        c.steps.forEach((s: any, i: number) => {
          s.state = i === 0 ? 'running' : 'waiting';
          s.why = undefined;
          s.note = undefined;
          s.artifact = undefined;
          s.startedAt = i === 0 ? at : undefined;
          s.endedAt = undefined;
          s.ms = undefined;
          s.waitedMin = i === 0 ? 0 : undefined;
        });
        // 预览里让链真的往前走：每 900ms 推进一步，前端会重新拉一次
        c.steps.forEach((s: any, i: number) => {
          setTimeout(() => {
            s.state = 'done';
            s.endedAt = nowSec();
            s.ms = 800 + i * 260;
            s.note = '重跑完成';
            const next = c.steps[i + 1];
            if (next) {
              next.state = 'running';
              next.startedAt = nowSec();
              next.waitedMin = 0;
              c.cycle.at = i + 1;
            } else {
              c.cycle.at = i;
              c.cycle.totalMs = 900 * c.steps.length;
              c.history.unshift({
                at: fmtAt(new Date()).slice(0, 16),
                result: 'ok',
                ms: c.cycle.totalMs,
                diedAt: -1,
                note: '手动重跑',
              });
            }
          }, 900 * (i + 1));
        });
        audit('chain.run', c.name, `手动重跑依赖链「${c.name}」`, { id: c.id });
        return json({ cycle: c.cycle.id }, 0, '已开始，按顺序执行');
      }

      if (path === '/api/chains/step') {
        const c = findChain(Number(body.id));
        if (!c) return json({}, -1, '链不存在');
        const idx = c.steps.findIndex((s: any) => s.key === body.stepKey);
        if (idx < 0) return json({}, -1, '步骤不存在');
        const s = c.steps[idx];
        const mode = body.action === 'skip' ? 'skip' : 'run';
        const at = nowSec();
        if (mode === 'skip') {
          s.state = 'skipped';
          s.note = '人工跳过';
          s.why = undefined;
        } else {
          s.state = 'done';
          s.note = '人工放行，没有等上游结果';
          s.why = undefined;
          s.startedAt = fmtSec(new Date(Date.now() - 1200));
          s.endedAt = at;
          s.ms = 1200;
        }
        // 后面的步骤不再被卡住，交给它们自己的条件决定跑不跑
        c.steps.slice(idx + 1).forEach((x: any) => {
          if (x.state === 'blocked' || x.state === 'idle') x.state = 'waiting';
        });
        const rest = c.steps.slice(idx + 1);
        rest.forEach((x: any, i: number) => {
          setTimeout(() => {
            if (x.state !== 'waiting') return;
            x.state = 'done';
            x.startedAt = nowSec();
            x.endedAt = nowSec();
            x.ms = 700 + i * 200;
            x.note = '顺延执行完成';
            c.cycle = { ...(c.cycle || {}), at: idx + 2 + i };
          }, 1200 * (i + 1) + 600);
        });
        c.cycle = { ...(c.cycle || {}), at: Math.max(c.cycle?.at || 0, idx + 1) };
        if (mode === 'run') {
          chainReleaseSeq += 1;
          CHAIN_RELEASES.unshift({
            id: chainReleaseSeq,
            chainId: c.id,
            chainName: c.name,
            stepKey: s.key,
            stepLabel: s.label,
            by: 'ops',
            at: fmtAt(new Date()).slice(0, 16),
            reason: String(body.reason || '未填写原因'),
            after: rest.length ? `第 ${idx + 2} 步起照常执行` : '这是最后一步',
          });
        }
        audit(
          mode === 'skip' ? 'chain.step.skip' : 'chain.step.release',
          `${c.name} / ${s.label}`,
          `${mode === 'skip' ? '跳过' : '人工放行'}「${c.name}」第 ${idx + 1} 步`,
          { chain: c.id, step: s.key, reason: body.reason },
        );
        return json({}, 0, mode === 'skip' ? '已跳过这一步' : '已放行，后续步骤继续');
      }

      return json({}, -1, '未知的链操作');
    }


    const saveTaskKind = taskKindOf(path);
    if (saveTaskKind && (method === 'POST' || method === 'PUT')) {
      const editing = method === 'PUT';
      const id = editing ? taskIdOf(path) : 0;
      const list: any[] =
        saveTaskKind === 'switch'
          ? SCHEDULE_TASKS
          : saveTaskKind === 'optimize'
            ? OPTIMIZE_TASKS
            : saveTaskKind === 'check'
              ? DNS_CHECK_TASKS
              : saveTaskKind === 'deploy'
                ? DEPLOY_TASKS
                : PREHEAT_TASKS;
      const row: any = editing ? list.find((x) => x.id === id) : null;
      if (editing && !row) return json({}, -1, '任务不存在');

      if (saveTaskKind === 'switch') {
        const did = Number(body.did);
        const dom = DOMAINS.find((d) => d.id === did);
        if (!dom) return json({}, -1, '请选择域名');
        if (!String(body.rr || '').trim()) return json({}, -1, '主机记录不能为空');
        if (!body.recordid) return json({}, -1, '请选择解析记录');
        const cycle = Number(body.cycle) || 0;
        const once = Number(body.type) !== 1;
        const at = String(body.switchtime || '');
        if (!once && !/^([01]?\d|2[0-3]):[0-5]\d/.test(at)) return json({}, -1, '执行时间格式应为 HH:mm');
        if (once && new Date(at.replace(' ', 'T')).getTime() <= Date.now()) {
          return json({}, -1, '执行时间必须晚于当前时间');
        }
        const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        const cycletxt = once
          ? '单次执行'
          : cycle === 1
            ? `每${weekday[Number(body.switchdate) || 0]} ${at}`
            : cycle === 2
              ? `每月 ${Number(body.switchdate) || 1} 日 ${at}`
              : `每天 ${at}`;
        const next = once
          ? at
          : (() => {
              const [h, m] = at.split(':').map(Number);
              const d = new Date();
              d.setHours(h, m, 0, 0);
              if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
              if (cycle === 1) {
                const target = Number(body.switchdate) || 0;
                while (d.getDay() !== target) d.setDate(d.getDate() + 1);
              }
              if (cycle === 2) {
                const target = Math.min(28, Number(body.switchdate) || 1);
                d.setDate(target);
                if (d.getTime() <= Date.now()) d.setMonth(d.getMonth() + 1);
              }
              return fmtAt(d);
            })();
        const payload = {
          did,
          domain: dom.name,
          rr: String(body.rr || '').trim(),
          recordid: String(body.recordid || ''),
          type: once ? 0 : 1,
          cycle,
          switchdate: String(body.switchdate ?? ''),
          switchtime: at,
          switchtype: Number(body.switchtype),
          value: String(body.value || ''),
          line: String(body.line || ''),
          recordinfo: String(body.recordinfo || ''),
          remark: String(body.remark || ''),
          cycletxt,
          nexttimestr: next,
        };
        if (editing) Object.assign(row, payload);
        else list.unshift({ id: Math.max(0, ...list.map((x) => x.id)) + 1, active: 1, updatetimestr: '', ...payload } as any);
        return json({}, 0, editing ? '修改成功' : '添加成功');
      }

      if (saveTaskKind === 'optimize') {
        const did = Number(body.did);
        const dom = DOMAINS.find((d) => d.id === did);
        if (!dom) return json({}, -1, '请选择域名');
        const payload = {
          did,
          rr: String(body.rr || '').trim(),
          domain: dom.name,
          cdn_type: Number(body.cdn_type),
          type: Number(body.type),
          ip_type: String(body.ip_type || ''),
          recordnum: Number(body.recordnum),
          ttl: Number(body.ttl),
          remark: String(body.remark || ''),
        };
        if (editing) Object.assign(row, payload);
        else {
          list.unshift({
            id: Math.max(0, ...list.map((x) => x.id)) + 1,
            status: 1,
            active: 1,
            updatetime: null,
            cycle: 360,
            errmsg: '',
            nexttime: null,
            ...payload,
          } as any);
        }
        return json({}, 0, editing ? '修改成功' : '添加成功');
      }

      if (saveTaskKind === 'check') {
        const did = Number(body.did);
        const dom = DOMAINS.find((d) => d.id === did);
        if (!dom) return json({}, -1, '请选择域名');
        const cycle = body.cycle === 'interval' ? 'interval' : 'daily';
        const payload = {
          name: String(body.name || '').trim() || dom.name,
          did,
          domain_name: dom.name,
          sub: body.sub ? String(body.sub) : null,
          types: String(body.types || ''),
          cycle,
          interval_min: cycle === 'interval' ? Number(body.interval_min) || 60 : 0,
          run_time: cycle === 'daily' ? String(body.run_time || '04:00') : null,
          notice_email: String(body.notice_email || ''),
          active: Number(body.active) === 0 ? 0 : 1,
        };
        const nextRun = (() => {
          if (!payload.active) return null;
          if (cycle === 'interval') {
            const d = new Date(Date.now() + (Number(payload.interval_min) || 60) * 60000);
            return fmtAt(d);
          }
          const [h, m] = String(payload.run_time || '04:00').split(':').map(Number);
          const d = new Date();
          d.setHours(h, m, 0, 0);
          if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
          return fmtAt(d);
        })();
        if (editing) {
          Object.assign(row, payload);
          // 改完时间要立刻反映到日历，否则会以为没生效
          row.next_run = nextRun;
        } else list.unshift({ id: Math.max(0, ...list.map((x) => x.id)) + 1, last_run: null, next_run: nextRun, last_status: 0, issue_count: 0, ...payload } as any);
        return json({}, 0, editing ? '保存成功' : '创建成功');
      }

      if (saveTaskKind === 'preheat') {
        const urls = String(body.urls || '')
          .split(/\r?\n/)
          .map((x) => x.trim())
          .filter(Boolean);
        if (!urls.length) return json({}, -1, '请填写需要预热的链接');
        if (urls.length > 200) return json({}, -1, '单个任务最多 200 个链接');
        const cycle = body.cycle === 'interval' ? 'interval' : 'daily';
        const payload = {
          name: String(body.name || '').trim() || '未命名预热任务',
          urls: urls.join('\n'),
          url_count: urls.length,
          op: body.op === 'purge' ? 'purge' : 'preheat',
          cycle,
          interval_min: cycle === 'interval' ? Number(body.interval_min) || 60 : 0,
          run_time: cycle === 'daily' ? String(body.run_time || '03:00') : null,
          active: Number(body.active) === 0 ? 0 : 1,
        };
        const nextRun = (() => {
          if (!payload.active) return null;
          if (cycle === 'interval') {
            const d = new Date(Date.now() + (Number(payload.interval_min) || 60) * 60000);
            return fmtAt(d);
          }
          const [h, m] = String(payload.run_time || '03:00').split(':').map(Number);
          const d = new Date();
          d.setHours(h, m, 0, 0);
          if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
          return fmtAt(d);
        })();
        if (editing) {
          Object.assign(row, payload);
          row.next_run = nextRun;
        } else list.unshift({ id: Math.max(0, ...list.map((x) => x.id)) + 1, last_run: null, next_run: nextRun, ...payload } as any);
        return json({}, 0, editing ? '保存成功' : '创建成功');
      }

      // deploy
      const acc: any = DEPLOY_ACCOUNTS.find((a) => a.id === Number(body.aid));
      if (!acc) return json({}, -1, '请选择部署账户');
      const order: any = CERT_ORDERS.find((o) => o.id === Number(body.oid));
      if (!order) return json({}, -1, '请选择证书');
      const payload = {
        oid: Number(body.oid),
        aid: Number(body.aid),
        type: acc.type,
        typename: DEPLOY_PROVIDERS[acc.type]?.name || acc.type || '未知类型',
        aname: acc.name,
        aremark: acc.remark || '',
        domains: order.domains || [],
        config: { ...(body.config || {}) },
        remark: String(body.remark || ''),
      };
      if (editing) Object.assign(row, payload);
      else {
        list.unshift({
          id: Math.max(0, ...list.map((x) => x.id)) + 1,
          status: 0,
          active: 1,
          error: null,
          lasttime: null,
          addtime: fmtAt(new Date()),
          ...payload,
        } as any);
      }
      return json({}, 0, editing ? '修改成功' : '添加成功');
    }

    /* ---------------- 任务启停 / 立即运行：预览里真正改内存数据 ---------------- */
    {
      const toggleMap: Record<string, any[]> = {
        schedule: SCHEDULE_TASKS,
        optimize: OPTIMIZE_TASKS,
        'dns-check': DNS_CHECK_TASKS,
        deploy: DEPLOY_TASKS,
      };
      const tMatch = path.match(/^\/api\/(schedule|optimize|dns-check|deploy)\/tasks\/(\d+)\/(active|toggle|setactive|run|process)$/);
      const pMatch = path.match(/^\/api\/cdn\/preheat-tasks\/(\d+)\/(toggle|run)$/);
      const list = tMatch ? toggleMap[tMatch[1]] : pMatch ? PREHEAT_TASKS : null;
      const tid = tMatch ? Number(tMatch[2]) : pMatch ? Number(pMatch[1]) : 0;
      const action = tMatch ? tMatch[3] : pMatch ? pMatch[2] : '';
      if (method === 'POST' && list && tid) {
        const row: any = list.find((x) => Number(x.id) === tid);
        if (!row) return json({}, -1, '任务不存在');
        if (action === 'run' || action === 'process') {
          const now = new Date();
          const at = fmtAt(now);
          row.updatetime = at;
          row.updatetimestr = at;
          if (tMatch && tMatch[1] === 'optimize') {
            row.status = 1;
            row.errmsg = '';
          }
          if (tMatch && tMatch[1] === 'deploy') {
            row.status = 1;
            row.error = null;
          }
          row.last_run = at;
          row.lasttime = at;
          const kindKey = tMatch ? tMatch[1] : 'preheat';
          const nx = nextRunAfter(kindKey, row, now);
          if ('nexttimestr' in row) row.nexttimestr = nx;
          if ('nexttime' in row) row.nexttime = nx;
          if ('next_run' in row) row.next_run = nx;
          // 命中「立即运行」也进运行记录，否则记录页看到的永远是假数据
          const kindOf = (k: string) => (k === 'schedule' ? 'switch' : k === 'dns-check' ? 'check' : k);
          const atSec = fmtSec(now);
          const job: any = {
            id: Math.max(0, ...RUNS.map((r) => Number(r.id))) + 1,
            type: `task.${kindOf(tMatch ? tMatch[1] : 'preheat')}:${tid}`,
            status: 'running',
            total: 1,
            done: 0,
            failed: 0,
            created_at: atSec,
            started_at: atSec,
            finished_at: null,
            error: '',
            trigger: 'manual',
          };
          RUNS.unshift(job);
          setTimeout(() => {
            job.status = 'success';
            job.done = 1;
            job.finished_at = fmtSec(new Date());
          }, 1800);
          return json({ jobid: job.id }, 0, '已开始执行');
        }
        const on = Number(body.active) === 1 || body.active === true;
        row.active = on ? 1 : 0;
        return json({}, 0, on ? '已启用' : '已暂停');
      }
    }

    /* ---------------- 作业重跑：复制一条新作业，跑完自动成功 ---------------- */
    if (method === 'POST') {
      /* ---------------- 加速域名：接入 / 同步 / 配置 ---------------- */
      if (path === '/api/cdn/domains') {
        const name = String(body.name || '').trim();
        if (!body.aid || !name || !body.origin) return json({}, -1, '必填参数不能为空');
        if (CDN_DOMAINS.some((d: any) => d.name === name && Number(d.aid) === Number(body.aid))) return json({}, -1, '该加速域名已接入');
        const acct = CDN_ACCOUNTS.find((a: any) => Number(a.id) === Number(body.aid));
        const id = Math.max(0, ...CDN_DOMAINS.map((d: any) => d.id)) + 1;
        const route = acct?.type || 'tencent_cdn';
        CDN_DOMAINS.unshift({
          id,
          name,
          aid: Number(body.aid),
          route,
          routename: CDN_ROUTE_NAMES[route] || acct?.typename || route,
          cname: `${name}.w.cdngslb.com`,
          origin: String(body.origin),
          origin_type: body.origin_type === 'domain' ? 'domain' : 'ipaddr',
          origin_host: '',
          origin_protocol: 'follow',
          http_port: 80,
          https_port: 443,
          status: 'online',
          https_enabled: 0,
          force_redirect: 0,
          cert_mode: 'none',
          access: 'admin',
          access_source: 'admin',
          addtime: '2026-12-31 12:00:00',
          zone_id: null,
        });
        return json({ id, cname: `${name}.w.cdngslb.com` }, 0, '接入成功');
      }
      if (path === '/api/cdn/sync') {
        if (!body.aid) return json({}, -1, '请选择 CDN 账户');
        return json({ added: 0, updated: 2, skipped: 0 }, 0, '同步完成');
      }
      {
        const dm = path.match(/^\/api\/cdn\/domains\/(\d+)\/(status|origin|cache|https|access|advanced)$/);
        if (dm) {
          const row: any = CDN_DOMAINS.find((d: any) => Number(d.id) === Number(dm[1]));
          if (!row) return json({}, -1, '加速域名不存在');
          const act = dm[2];
          if (act === 'status') {
            row.status = body.status === 'offline' ? 'offline' : 'online';
            return json({}, 0, row.status === 'offline' ? '加速域名已停用' : '加速域名已启用');
          }
          if (act === 'origin') {
            row.origin = String(body.origin || row.origin);
            row.origin_type = body.origin_type === 'domain' ? 'domain' : 'ipaddr';
            row.origin_host = String(body.origin_host || '');
            row.origin_protocol = ['http', 'https', 'follow'].includes(body.origin_protocol) ? body.origin_protocol : 'follow';
            row.http_port = Number(body.http_port) || 80;
            row.https_port = Number(body.https_port) || 443;
            return json({}, 0, '回源配置更新成功');
          }
          if (act === 'cache') return json({}, 0, '缓存规则更新成功');
          if (act === 'https') {
            row.https_enabled = body.https_enabled ? 1 : 0;
            row.force_redirect = body.force_redirect ? 1 : 0;
            return json({}, 0, 'HTTPS 配置更新成功');
          }
          if (act === 'advanced') return json({}, 0, '高级配置保存成功');
          return json({}, 0, '访问控制更新成功');
        }
      }
      /* ---------------- 解析容灾（dmonitor） ---------------- */
      if (path === '/api/dmonitor/tasks') {
        const did = Number(body.did);
        if (!did || !body.rr || !body.recordid || !body.main_value) return json({}, -1, '必填项不能为空');
        if (DM_TASKS.some((t) => t.did === did && String(t.recordid) === String(body.recordid))) {
          return json({}, -1, '当前容灾切换策略已存在');
        }
        const id = Math.max(0, ...DM_TASKS.map((x: any) => x.id)) + 1;
        const dom = DM_DOMAINS.find((d) => d.id === did);
        DM_TASKS.unshift({
          id, did, domain: dom?.name || '', rr: String(body.rr), recordid: String(body.recordid),
          type: Number(body.type), checktype: Number(body.checktype), checkurl: body.checkurl || '',
          tcpport: body.tcpport ?? null, main_value: String(body.main_value), backup_value: body.backup_value || '',
          frequency: Number(body.frequency), cycle: Number(body.cycle), timeout: Number(body.timeout),
          proxy: 0, cdn: 0, remark: body.remark || '', active: 1, status: 0, errcount: 0,
          checktime: 0, checknexttime: DM_NOW, switchtime: 0, addtime: DM_NOW,
          addtimestr: dmFmt(DM_NOW), checktimestr: '未运行', switch_count: 0, fail_count: 0,
        });
        DM_LOGS[id] = [];
        return json({}, 0, '添加成功');
      }
      {
        const dmRun = path.match(/^\/api\/dmonitor\/tasks\/(\d+)\/run$/);
        if (dmRun) {
          const t: any = DM_TASKS.find((x) => x.id === Number(dmRun[1]));
          if (!t) return json({}, -1, '任务不存在');
          // 模拟一次探测失败：连续失败计数 +1，写一条日志
          t.errcount = Math.min(100, Number(t.errcount || 0) + 1);
          t.checktime = Math.floor(Date.now() / 1000);
          t.checktimestr = dmFmt(t.checktime);
          t.checknexttime = t.checktime + t.frequency;
          t.fail_count = Number(t.fail_count || 0) + 1;
          const logs = (DM_LOGS[t.id] = DM_LOGS[t.id] || []);
          logs.unshift({ id: Math.max(0, ...logs.map((l: any) => l.id)) + 1, taskid: t.id, action: 0, errmsg: '探测超时（模拟）', date: dmFmt(t.checktime) });
          return json({ job_id: 1 }, 0, '已提交后台检测');
        }
        const dmAct = path.match(/^\/api\/dmonitor\/tasks\/(\d+)\/active$/);
        if (dmAct) {
          const t: any = DM_TASKS.find((x) => x.id === Number(dmAct[1]));
          if (!t) return json({}, -1, '任务不存在');
          t.active = Number(body.active) === 1 ? 1 : 0;
          return json({}, 0, '设置成功');
        }
      }
      /* ---------------- 风险与待办 ---------------- */
      if (path === '/api/inbox/snooze' || path === '/api/inbox/ignore' || path === '/api/inbox/restore') {
        const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : [];
        if (!ids.length) return json({}, -1, '没有选中任何一条');
        const hit = INBOX_SIGNALS.filter((x) => ids.includes(x.id));
        if (!hit.length) return json({}, -1, '条目已不存在');

        if (path === '/api/inbox/snooze') {
          const days = Math.max(1, Number(body.days) || 1);
          const until = new Date(Date.now() + days * 86400000);
          const pad = (n: number) => String(n).padStart(2, '0');
          const stamp = `${until.getFullYear()}-${pad(until.getMonth() + 1)}-${pad(until.getDate())}`;
          hit.forEach((x) => {
            x.state = 'snoozed';
            x.snoozeUntil = stamp;
          });
          USER_LOGS.unshift({
            id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
            uid: 2, username: 'ops', user_role: '运维', module: 'overview',
            action: 'inbox.snooze', method: 'POST', path, route: path,
            target_type: 'inbox', target_id: ids.join(','), target_name: `${hit.length} 条待办`,
            summary: `稍后提醒 ${hit.length} 条待办到 ${stamp}`,
            detail: { count: hit.length, days }, changes: [],
            result: 1, errmsg: '', status: 200,
            ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
            cost_ms: 36, addtime: `${settingsAt(new Date())}:00`,
          });
          return json({ count: hit.length, until: stamp }, 0, `已延后到 ${stamp}`);
        }

        if (path === '/api/inbox/ignore') {
          hit.forEach((x) => (x.state = 'ignored'));
          USER_LOGS.unshift({
            id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
            uid: 2, username: 'ops', user_role: '运维', module: 'overview',
            action: 'inbox.ignore', method: 'POST', path, route: path,
            target_type: 'inbox', target_id: ids.join(','), target_name: `${hit.length} 条待办`,
            summary: `忽略 ${hit.length} 条待办：${hit.map((x: any) => x.title).slice(0, 2).join('、')}`,
            detail: { count: hit.length }, changes: [],
            result: 1, errmsg: '', status: 200,
            ip: '203.0.113.42', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
            cost_ms: 30, addtime: `${settingsAt(new Date())}:00`,
          });
          return json({ count: hit.length }, 0, `已忽略 ${hit.length} 条`);
        }

        hit.forEach((x) => {
          x.state = 'open';
          delete x.snoozeUntil;
        });
        return json({ count: hit.length }, 0, '已恢复');
      }

      /* ---------------- 站点策略 ---------------- */
      if (path === '/api/site-rules/save') {
        const src = body.policy || body;
        const name = String(src.name || '').trim();
        if (!name) return json({}, -1, '策略名称不能为空');
        const id = Number(src.id || 0);
        const conds = Array.isArray(src.conditions) ? src.conditions : [];
        if (!conds.length && String(src.group) === 'cache') {
          // 缓存策略不带条件 = 全站缓存，容易误伤接口；这里放行但提示
        }
        const scope = src.scope === 'all' ? 'all' : 'sites';
        if (scope === 'sites' && !(src.siteIds || []).length) {
          return json({}, -1, '选择「指定站点」时至少勾一个站点');
        }

        const payload = {
          name,
          group: String(src.group || 'security'),
          priority: Math.max(1, Math.min(99, Number(src.priority) || 50)),
          enabled: src.enabled !== false,
          conditions: conds.map((c: any) => ({
            field: String(c.field || 'path'),
            op: String(c.op || 'prefix'),
            value: String(c.value || ''),
          })),
          action: { type: String(src.action?.type || 'cacheTTL'), value: String(src.action?.value ?? '') },
          scope,
          siteIds: scope === 'sites' ? (src.siteIds || []).map(String) : [],
          note: String(src.note || ''),
        };

        let target: any;
        let changes: any[] = [];
        if (id && SITE_POLICIES.some((p) => p.id === id)) {
          target = SITE_POLICIES.find((p) => p.id === id);
          const label: Record<string, string> = {
            name: '名称',
            group: '分组',
            priority: '优先级',
            enabled: '启用',
            conditions: '匹配条件',
            action: '动作',
            scope: '作用范围',
            note: '备注',
          };
          changes = Object.keys(payload)
            .filter((k) => JSON.stringify((payload as any)[k]) !== JSON.stringify(target[k]))
            .map((k) => ({
              field: label[k] || k,
              from: typeof target[k] === 'object' ? JSON.stringify(target[k]) : String(target[k]),
              to:
                typeof (payload as any)[k] === 'object'
                  ? JSON.stringify((payload as any)[k])
                  : String((payload as any)[k]),
            }));
          Object.assign(target, payload, {
            updatedAt: settingsAt(new Date()),
            updatedBy: 'ops',
            // 改过就要重新下发
            dispatch: Object.fromEntries(
              Object.keys(target.dispatch || {}).map((sid) => [sid, 'syncing']),
            ),
          });
        } else {
          const nid = Math.max(0, ...SITE_POLICIES.map((p) => Number(p.id) || 0)) + 1;
          target = {
            id: nid,
            ...payload,
            hits7d: 0,
            updatedAt: settingsAt(new Date()),
            updatedBy: 'ops',
            dispatch: {},
          };
          SITE_POLICIES.unshift(target);
          changes = [{ field: '新建', from: '', to: target.name }];
        }

        const auditId = ++srAuditSeq;
        if (changes.length) {
          USER_LOGS.unshift({
            id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
            uid: 2,
            username: 'ops',
            user_role: '运维',
            module: 'assets',
            action: id ? 'site.rule.update' : 'site.rule.create',
            method: 'POST',
            path: '/api/site-rules/save',
            route: '/api/site-rules/save',
            target_type: 'site_rule',
            target_id: String(target.id),
            target_name: target.name,
            summary: id
              ? `修改策略「${target.name}」，${changes.length} 项变更，已排入下发队列`
              : `新建策略「${target.name}」（${target.group}）`,
            detail: { count: changes.length, scope: target.scope },
            changes: changes.slice(0, 6),
            result: 1,
            errmsg: '',
            status: 200,
            ip: '203.0.113.42',
            ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
            cost_ms: 96,
            addtime: `${settingsAt(new Date())}:00`,
          });
        }
        return json({ id: target.id, auditId }, 0, id ? '已保存，正在下发' : '已创建，正在下发');
      }

      if (path === '/api/site-rules/toggle') {
        const p = SITE_POLICIES.find((x) => x.id === Number(body.id));
        if (!p) return json({}, -1, '策略不存在');
        p.enabled = !!body.enabled;
        p.updatedAt = settingsAt(new Date());
        p.updatedBy = 'ops';
        if (p.enabled) {
          // 重新启用 = 重新下发一遍，原来失败的站点也跟着重试
          p.dispatch = Object.fromEntries(
            Object.keys(p.dispatch || {}).map((sid) => [sid, p.dispatch[sid] === 'na' ? 'na' : 'syncing']),
          );
        }
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2,
          username: 'ops',
          user_role: '运维',
          module: 'assets',
          action: p.enabled ? 'site.rule.enable' : 'site.rule.disable',
          method: 'POST',
          path: '/api/site-rules/toggle',
          route: '/api/site-rules/toggle',
          target_type: 'site_rule',
          target_id: String(p.id),
          target_name: p.name,
          summary: `${p.enabled ? '启用' : '停用'}策略「${p.name}」`,
          detail: { enabled: p.enabled },
          changes: [{ field: '启用', from: String(!p.enabled), to: String(p.enabled) }],
          result: 1,
          errmsg: '',
          status: 200,
          ip: '203.0.113.42',
          ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 42,
          addtime: `${settingsAt(new Date())}:00`,
        });
        return json({ enabled: p.enabled }, 0, p.enabled ? '已启用' : '已停用');
      }

      if (path === '/api/site-rules/apply') {
        const ids: number[] = Array.isArray(body.ids) && body.ids.length
          ? body.ids.map(Number)
          : SITE_POLICIES.map((p) => p.id);
        let fixed = 0;
        const touched: any[] = [];
        SITE_POLICIES.forEach((p) => {
          if (!ids.includes(p.id) || !p.enabled) return;
          let n = 0;
          Object.keys(p.dispatch || {}).forEach((sid) => {
            const st = p.dispatch[sid];
            if (st === 'missing' || st === 'syncing' || st === 'failed') {
              // 未验证的站点仍然下发不了，这是真实约束
              if (sid === 'zone-cf-api') return;
              p.dispatch[sid] = 'synced';
              n += 1;
            }
          });
          if (n) {
            fixed += n;
            touched.push({ id: p.id, name: p.name, count: n });
          }
        });
        const auditId = ++srAuditSeq;
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2,
          username: 'ops',
          user_role: '运维',
          module: 'assets',
          action: 'site.rule.apply',
          method: 'POST',
          path: '/api/site-rules/apply',
          route: '/api/site-rules/apply',
          target_type: 'site_rule',
          target_id: 'batch',
          target_name: `${touched.length} 条策略`,
          summary: `重新下发 ${touched.length} 条策略，${fixed} 个站点恢复生效`,
          detail: { fixed, policies: touched.length },
          changes: touched.slice(0, 8).map((t) => ({ field: t.name, from: '失败/未覆盖', to: '已生效' })),
          result: 1,
          errmsg: '',
          status: 200,
          ip: '203.0.113.42',
          ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 1280,
          addtime: `${settingsAt(new Date())}:00`,
        });
        return json({ fixed, touched, auditId }, 0, fixed ? `已恢复 ${fixed} 个站点` : '没有需要重试的下发');
      }

      if (path === '/api/site-rules/delete') {
        const idx = SITE_POLICIES.findIndex((x) => x.id === Number(body.id));
        if (idx < 0) return json({}, -1, '策略不存在');
        const p = SITE_POLICIES[idx];
        SITE_POLICIES.splice(idx, 1);
        const auditId = ++srAuditSeq;
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2,
          username: 'ops',
          user_role: '运维',
          module: 'assets',
          action: 'site.rule.delete',
          method: 'POST',
          path: '/api/site-rules/delete',
          route: '/api/site-rules/delete',
          target_type: 'site_rule',
          target_id: String(p.id),
          target_name: p.name,
          summary: `删除策略「${p.name}」，${p.scope === 'all' ? '全部站点' : `${p.siteIds.length} 个站点`}立即失效`,
          detail: { scope: p.scope },
          changes: [{ field: '删除', from: p.name, to: '' }],
          result: 1,
          errmsg: '',
          status: 200,
          ip: '203.0.113.42',
          ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 58,
          addtime: `${settingsAt(new Date())}:00`,
        });
        return json({ auditId }, 0, '已删除');
      }

      if (path === '/api/preferences/save') {
        const next = body.prefs || {};
        const before = PREF_STATE.prefs;
        const label: Record<string, string> = {
          theme: '主题',
          density: '列表密度',
          motion: '动效',
          lang: '界面语言',
          tz: '时区',
          timeFormat: '时间格式',
          dateFormat: '日期格式',
          landing: '登录后打开',
          pageSize: '每页条数',
          rowOpen: '点击行打开',
          browserNotify: '浏览器通知',
          sound: '提示音',
          importantOnly: '只推重要事件',
          quiet: '免打扰',
          quietFrom: '免打扰开始',
          quietTo: '免打扰结束',
        };
        const changes = Object.keys(next)
          .filter((k) => JSON.stringify(next[k]) !== JSON.stringify(before[k]))
          .map((k) => ({ field: label[k] || k, from: String(before[k]), to: String(next[k]) }));

        PREF_STATE.prefs = { ...next };
        PREF_STATE.savedAt = settingsAt(new Date());
        const auditId = ++prefAuditSeq;

        if (changes.length) {
          USER_LOGS.unshift({
            id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
            uid: 2,
            username: 'ops',
            user_role: '运维',
            module: 'system',
            action: 'preferences.save',
            method: 'POST',
            path: '/api/preferences/save',
            route: '/api/preferences/save',
            target_type: 'preferences',
            target_id: 'self',
            target_name: '个人偏好',
            summary: `修改 ${changes.length} 项个人偏好：${changes.map((c: any) => c.field).join('、')}`,
            detail: { count: changes.length },
            changes: changes.slice(0, 8),
            result: 1,
            errmsg: '',
            status: 200,
            ip: '203.0.113.42',
            ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
            cost_ms: 64,
            addtime: `${PREF_STATE.savedAt}:00`,
          });
        }

        return json({ auditId, count: changes.length }, 0, '已保存');
      }

      if (path === '/api/directory/apply') {
        const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
        const picked = DIR_STATE.changes.filter((c: any) => ids.includes(c.id));
        if (!picked.length) return json({}, -1, '没有需要应用的变更');
        picked.forEach((c: any) => DIR_APPLIED.add(c.id));

        const counts = { add: 0, disable: 0, group: 0, conflict: 0 } as Record<string, number>;
        picked.forEach((c: any) => (counts[c.kind] = (counts[c.kind] || 0) + 1));
        const parts: string[] = [];
        if (counts.add) parts.push(`新建 ${counts.add} 个账号`);
        if (counts.disable) parts.push(`停用 ${counts.disable} 人`);
        if (counts.group) parts.push(`记录 ${counts.group} 项组变更`);
        if (counts.conflict) parts.push(`按本地值处理 ${counts.conflict} 处冲突`);

        const skipped = picked.filter((c: any) => c.kind === 'conflict').map((c: any) => ({ id: c.id, reason: c.reason || '冲突项保留本地值' }));
        const auditId = ++dirAuditSeq;
        const names = picked.filter((c: any) => c.kind !== 'group').map((c: any) => c.name);
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2,
          username: 'ops',
          user_role: '运维',
          module: 'system',
          action: 'directory.apply',
          method: 'POST',
          path: '/api/directory/apply',
          route: '/api/directory/apply',
          target_type: 'directory',
          target_id: 'keycloak',
          target_name: '目录同步',
          summary: `应用目录同步 ${picked.length} 项：${parts.join('，')}`,
          detail: { count: picked.length, ...counts, users: names },
          changes: picked.slice(0, 6).map((c: any) => ({ field: c.name, from: c.from, to: c.to })),
          result: 1,
          errmsg: '',
          status: 200,
          ip: '203.0.113.42',
          ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 1140,
          addtime: `${settingsAt(new Date())}:00`,
        });

        return json(
          { applied: picked.length - skipped.length, added: counts.add || 0, disabled: counts.disable || 0, groupsChanged: counts.group || 0, skipped, counts, auditId },
          0,
          `已应用 ${picked.length - skipped.length} 项变更${skipped.length ? `，跳过 ${skipped.length} 项` : ''}`,
        );
      }

      if (path === '/api/directory/source') {
        if (body.name !== undefined) DIR_SOURCE.name = String(body.name || DIR_SOURCE.name).slice(0, 80);
        if (body.baseUrl !== undefined) DIR_SOURCE.baseUrl = String(body.baseUrl || '');
        if (body.enabled !== undefined) DIR_SOURCE.enabled = !!body.enabled;
        if (body.defaultRole !== undefined) DIR_SOURCE.defaultRole = String(body.defaultRole || 'viewer');
        if (body.token) DIR_SOURCE.hasToken = true;
        if (Array.isArray(body.groupMap)) DIR_SOURCE.groupMap = body.groupMap.filter((g: any) => g?.group).map((g: any) => ({ group: String(g.group), role: String(g.role || 'viewer') }));
        return json({ source: DIR_SOURCE }, 0, '同步源配置已保存');
      }

      if (path === '/api/sso/test') {
        const issuer = String(body.issuer || '');
        if (!/^https:\/\//.test(issuer)) {
          return json({}, -1, '发现地址需要是 https，且能被服务器访问');
        }
        if (/invalid|wrong/i.test(issuer)) {
          return json({}, -1, '返回 404：该地址下没有 .well-known/openid-configuration');
        }
        // 真实探测要 300–600ms，太快反而不像真的
        await new Promise((r) => setTimeout(r, 420));
        return json(
          {
            issuer,
            authorize: `${issuer}/protocol/openid-connect/auth`,
            token: `${issuer}/protocol/openid-connect/token`,
            alg: 'RS256 · 2048 位',
            ms: 380 + Math.round(Math.random() * 120),
          },
          0,
          '连接通过',
        );
      }

      if (path === '/api/sso/save') {
        const c = body.config || {};
        if (c.enabled && !String(c.values?.issuer || c.values?.metadataUrl || c.values?.server || '')) {
          return json({}, -1, '启用前需要填写发现地址');
        }
        const prevEnabled = SSO_STATE.status.connected;
        SSO_STATE.config = c;
        SSO_STATE.status.connected = !!c.enabled;
        SSO_STATE.status.provider =
          c.protocol === 'oidc' ? 'Keycloak · main' : c.protocol === 'saml' ? 'ADFS · corp' : 'AD · corp.example.com';
        if (c.enabled) SSO_STATE.status.enabledAt = settingsAt(new Date());
        SSO_STATE.status.lastTestAt = settingsAt(new Date());

        const auditId = ++ssoAuditSeq;
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2,
          username: 'ops',
          user_role: '运维',
          module: 'system',
          action: 'sso.save',
          method: 'POST',
          path: '/api/sso/save',
          route: '/api/sso/save',
          target_type: 'sso',
          target_id: String(c.protocol || ''),
          target_name: '单点登录',
          summary: c.enabled ? `启用单点登录（${String(c.protocol).toUpperCase()}）` : '保存单点登录配置',
          detail: { protocol: c.protocol, enabled: !!c.enabled, forceSso: !!c.policy?.forceSso },
          changes: [
            { field: '状态', from: prevEnabled ? '已启用' : '未启用', to: c.enabled ? '已启用' : '未启用' },
            { field: '协议', from: '', to: String(c.protocol).toUpperCase() },
            { field: '密码兜底', from: '', to: c.policy?.passwordFallback ? '开启' : '关闭' },
          ],
          result: 1,
          errmsg: '',
          status: 200,
          ip: '203.0.113.42',
          ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 96,
          addtime: `${settingsAt(new Date())}:00`,
        });

        return json({ enabledAt: SSO_STATE.status.enabledAt, auditId }, 0, '已保存');
      }

      if (path === '/api/account/totp/bind') {
        const code = String(body.code || '');
        if (!/^\d{6}$/.test(code)) return json({}, -1, '动态码应为 6 位数字');
        if (code === '000000') return json({}, -1, '动态码不正确，请等下一组再试');
        const codes = accNewCodes();
        ACC_STATE.totp = {
          enabled: true,
          boundAt: settingsAt(new Date()),
          app: 'TOTP',
          device: ACC_STATE.totp.device || '新验证器',
          lastUsedAt: '刚刚',
        };
        ACC_STATE.codes = codes.map((c: string) => ({ code: c, used: false }));
        return json({ codes, boundAt: ACC_STATE.totp.boundAt }, 0, '绑定成功');
      }

      if (path === '/api/account/totp/disable') {
        ACC_STATE.totp.enabled = false;
        ACC_STATE.codes = [];
        return json({}, 0, '已关闭');
      }

      if (path === '/api/account/codes/regenerate') {
        const codes = accNewCodes();
        ACC_STATE.codes = codes.map((c: string) => ({ code: c, used: false }));
        return json({ codes }, 0, '已生成');
      }

      if (path === '/api/account/password') {
        if (!String(body.cur || '')) return json({}, -1, '请输入当前密码');
        if (String(body.next || '').length < 10) return json({}, -1, '新密码至少 10 位');
        ACC_STATE.sessions = ACC_STATE.sessions.filter((x: any) => x.current);
        return json({}, 0, '密码已修改');
      }

      if (path === '/api/account/sessions/revoke-others') {
        ACC_STATE.sessions = ACC_STATE.sessions.filter((x: any) => x.current);
        return json({}, 0, '其他会话已退出');
      }

      const accSess = path.match(/^\/api\/account\/sessions\/(\d+)\/revoke$/);
      if (accSess) {
        ACC_STATE.sessions = ACC_STATE.sessions.filter((x: any) => x.id !== Number(accSess[1]));
        return json({}, 0, '会话已退出');
      }

      if (path === '/api/system/settings') {
        const applied: string[] = [];
        for (const [k, v] of Object.entries(body || {})) {
          if (k === 'password') continue;
          if (!(k in SETTINGS_CFG)) continue;
          SETTINGS_CFG[k] = String(v ?? '');
          applied.push(k);
        }
        if (!applied.length) return json({}, -1, '没有需要保存的改动');

        const at = settingsAt(new Date());
        // 改系统参数是典型的高影响动作，必须能在审计里按「系统设置」搜到
        const auditId = ++settingsAuditSeq;
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2,
          username: 'ops',
          user_role: '运维',
          module: 'system',
          action: 'settings.update',
          method: 'POST',
          path: '/api/system/settings',
          route: '/api/system/settings',
          target_type: 'settings',
          target_id: String(auditId),
          target_name: '系统参数',
          summary: `修改 ${applied.length} 项系统参数：${applied.slice(0, 3).join('、')}${applied.length > 3 ? ' 等' : ''}`,
          detail: { keys: applied },
          changes: applied.map((k) => ({ field: k, from: '', to: SETTINGS_CFG[k] })),
          result: 1,
          errmsg: '',
          status: 200,
          ip: '203.0.113.42',
          ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 80 + applied.length * 12,
          addtime: `${at}:00`,
        });
        return json({ saved: applied.length, auditId }, 0, '已保存');
      }

      if (path === '/api/api-keys') {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const name = String(body.name || 'API Key').trim().slice(0, 64) || 'API Key';
        const scopes = Array.isArray(body.scopes)
          ? body.scopes.map((x: any) => String(x || '').trim().toLowerCase()).filter(Boolean)
          : [];
        if (!scopes.length) return json({}, -1, '至少选择一个权限范围；如需全权限请显式选择 *');
        const ipList = Array.isArray(body.ip_allowlist)
          ? body.ip_allowlist.map((x: any) => String(x || '').trim()).filter(Boolean)
          : [];
        const expiresAt = mockApiKeyExpireValue(body.expires_at);
        const id = Math.max(0, ...MOCK_API_KEYS.map((k: any) => Number(k.id) || 0)) + 1;
        const key = mockApiKeySecret();
        const prefix = key.slice(0, 14);
        const row = {
          id, uid: 1, name, key_prefix: prefix, scopes, ip_allowlist: ipList,
          active: 1, expires_at: expiresAt, last_used_at: null, last_used_ip: null,
          created_at: notifyAt(new Date()), revoked_at: null,
        };
        MOCK_API_KEYS.unshift(row);
        mockApiAudit('apikey.create', name, `创建 API Key「${name}」`);
        return json({ id, key, name, prefix, scopes, ip_allowlist: ipList, expires_at: expiresAt }, 0, 'API Key 已创建，请立即保存，明文只显示一次');
      }

      if (path === '/api/api-keys/revoke-all') {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        let count = 0;
        for (const k of MOCK_API_KEYS) {
          if (Number(k.active) === 1) {
            k.active = 0;
            k.revoked_at = notifyAt(new Date());
            count++;
          }
        }
        const hadLegacy = !!MOCK_API_LEGACY.prefix || !!MOCK_API_LEGACY.enabled;
        MOCK_API_LEGACY.enabled = false;
        MOCK_API_LEGACY.prefix = '';
        mockApiAudit('apikey.revokeAll', '', `吊销用户 #1 的全部 API Key${hadLegacy ? '（含旧版）' : ''}`);
        return json({ count }, 0, '已吊销全部 API Key');
      }

      const apiKeyRotate = path.match(/^\/api\/api-keys\/(\d+)\/rotate$/);
      if (apiKeyRotate) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const k: any = MOCK_API_KEYS.find((x: any) => x.id === Number(apiKeyRotate[1]));
        if (!k) return json({}, -1, 'API Key 不存在');
        const key = mockApiKeySecret();
        const prefix = key.slice(0, 14);
        k.key_prefix = prefix;
        k.active = 1;
        k.revoked_at = null;
        k.last_used_at = null;
        k.last_used_ip = null;
        mockApiAudit('apikey.rotate', k.name, `轮换 API Key「${k.name}」`);
        return json({ id: k.id, key, prefix }, 0, '已轮换，请立即保存新 Key');
      }

      const notifyTest = path.match(/^\/api\/notify\/channels\/([a-z]+)\/test$/);
      if (notifyTest) {
        const ch: any = NOTIFY_CHANNEL_RAW.find((c: any) => c.key === notifyTest[1]);
        if (!ch) return json({}, -1, '渠道不存在');
        if (!ch.enabled) return json({}, -1, '渠道未启用，先启用再测试');
        if (ch.status === 'error') return json({ ok: false, error: ch.lastError, ms: 8000 }, -1, ch.lastError);
        ch.lastAgo = 0;
        ch.lastOk = true;
        ch.status = 'ok';
        return json({ ok: true, ms: ch.key === 'email' ? 780 + Math.round(Math.random() * 260) : 150 + Math.round(Math.random() * 260) }, 0, '测试消息已送达');
      }

      const notifyResend = path.match(/^\/api\/notify\/deliveries\/(\d+)\/resend$/);
      if (notifyResend) {
        const d: any = NOTIFY_DELIVERIES.find((x: any) => x.id === Number(notifyResend[1]));
        if (!d) return json({}, -1, '记录不存在');
        const ch: any = NOTIFY_CHANNEL_RAW.find((c: any) => c.key === d.channel);
        if (ch && (ch.status === 'error' || !ch.enabled)) {
          d.tries = Math.min(3, d.tries + 1);
          return json(d, -1, `渠道不可用：${ch.lastError || '未启用'}`);
        }
        d.ok = true;
        d.tries = Math.min(3, d.tries + 1);
        d.ms = 160 + Math.round(Math.random() * 420);
        d.at = notifyAt(new Date());
        d.error = '';
        return json(d, 0, '已重新送达');
      }

      if (path === '/api/notify/routes') {
        const ev = String(body.event || '');
        const chKey = String(body.channel || '');
        const cell: any = NOTIFY_ROUTES.find((r: any) => r.event === ev && r.channel === chKey);
        if (!cell) return json({}, -1, '路由不存在');
        // 全部关掉前必须确认：这是「以后再也不通知」的语义
        cell.on = body.on === undefined ? !cell.on : !!body.on;
        return json(cell, 0, cell.on ? '已接入' : '已断开');
      }

      if (path === '/api/users/invite') {
        const email = String(body.email || '').trim();
        const roleKey = USER_ROLES.some((r) => r.key === body.role) ? body.role : 'viewer';
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({}, -1, '邮箱格式不正确');
        if (USER_DIR.some((u: any) => u.email.toLowerCase() === email.toLowerCase())) return json({}, -1, '该邮箱已在成员列表里');
        const id = Math.max(0, ...USER_DIR.map((u: any) => u.id)) + 1;
        const name = email.split('@')[0];
        const user: any = {
          id,
          username: name,
          name,
          email,
          role: roleKey,
          status: 1,
          pending: true,
          twofa: false,
          lastIp: '',
          client: '',
          regtime: fmtSec(new Date()),
          lasttime: '',
        };
        USER_DIR.push(user);
        const token = Math.random().toString(36).slice(2, 14);
        INVITE_TOKENS[token] = id;
        const origin = typeof location !== 'undefined' ? location.origin : '';
        return json({ user, link: `${origin}/accept-invite?token=${token}`, expires: '72 小时' }, 0, '邀请已发出');
      }

      if (path === '/api/auth/accept-invite') {
        const token = String(body.token || '');
        const uid = INVITE_TOKENS[token];
        if (!uid) return json({}, -1, '邀请链接无效或已使用');
        const u: any = USER_DIR.find((x: any) => x.id === uid && x.pending);
        if (!u) return json({}, -1, '邀请链接无效或已使用');
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        if (!username) return json({}, -1, '用户名不能为空且不超过 64 位');
        if (password.length < 8) return json({}, -1, '密码长度至少为 8 位');
        if (USER_DIR.some((x: any) => x.username === username)) return json({}, -1, '用户名已存在');
        u.username = username;
        u.name = username;
        u.pending = false;
        u.status = 1;
        delete INVITE_TOKENS[token];
        return json({}, 0, '账号已创建，请登录');
      }

      if (path === '/api/about/check-update') {
        return json({ ...MOCK_UPDATE, checkedAt: fmtSec(new Date()) }, 0, '已是最新');
      }

      const userStatus = path.match(/^\/api\/users\/(\d+)\/status$/);
      if (userStatus) {
        const u: any = USER_DIR.find((x: any) => x.id === Number(userStatus[1]));
        if (!u) return json({}, -1, '用户不存在');
        u.status = Number(body.status) ? 1 : 0;
        return json(u, 0, u.status ? '已启用' : '已停用');
      }

      if (path === '/api/backup/export') {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const now = new Date();
        const dest = BACKUP_DESTS.find((d) => d.id === Number(body.dest_id || 0));
        const id = ++backupSeq;
        const stamp = `${now.getFullYear()}${bpPad(now.getMonth() + 1)}${bpPad(now.getDate())}-${bpPad(now.getHours())}${bpPad(now.getMinutes())}${bpPad(now.getSeconds())}`;
        const file = `site-${stamp}-${Math.random().toString(16).slice(2, 8)}.dnsmgrbk`;
        const size = Math.round((214 + (id % 4)) * 1024 ** 2);
        const job: any = {
          id, kind: 'manual', scope: 'site', status: 'success', file_name: file, file_size: size,
          dest: dest?.type || 'local', dest_id: dest?.id || 0, include_logs: body.include_logs === false ? 0 : 1,
          schedule_id: 0, error: null, created_at: bpAt(new Date(now.getTime() - 42000)), finished_at: bpAt(now),
        };
        BACKUP_JOBS.unshift(job);
        return json({ jobId: id, file, size, checksum: 'mock', stats: { tables: {} } }, 0, '备份完成');
      }

      if (path === '/api/backup/restore/verify') {
        if (!body?.jobId) return json({}, -1, '请选择要校验的备份');
        const v = backupVerify(Number(body.jobId));
        if (!v) return json({}, -1, '备份不存在或已被清理');
        return json(v, 0, 'ok');
      }

      if (path === '/api/backup/restore') {
        if (String(body.confirm || '') !== 'RESTORE') return json({}, -1, '请输入 RESTORE 确认恢复');
        if (!body.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const job = BACKUP_JOBS.find((j) => j.id === Number(body.jobId));
        if (!job || job.status !== 'success') return json({}, -1, '请选择要恢复的备份');
        await new Promise((r) => setTimeout(r, 1400));
        const tables = backupVerifyTables();
        return json(
          {
            snapshot: `site-pre-restore-${Math.random().toString(16).slice(2, 8)}.dnsmgrbk`,
            report: { scope: 'site', mode: body.mode === 'merge' ? 'merge' : 'replace', dryRun: false, tables, config: { updated: 0, skipped: 0 }, warnings: [] },
          },
          0,
          '恢复完成',
        );
      }

      if (path === '/api/backup/import') {
        const fd = typeof FormData !== 'undefined' && init?.body instanceof FormData ? init.body : null;
        if (!fd) return json({}, -1, '请选择备份文件');
        const f = fd.get('file');
        const fname = typeof File !== 'undefined' && f instanceof File ? f.name : 'upload.dnsmgrbk';
        const dryRun = String(fd.get('dry_run') || '') === 'true';
        const mode = String(fd.get('mode') || 'merge');
        const password = String(fd.get('password') || '');
        const confirm = String(fd.get('confirm') || '');
        const backupKey = String(fd.get('backup_key') || '').trim();
        const scope = fname.startsWith('user-') ? 'user' : 'site';
        // 模拟跨站点归档：文件名带 remote 且未填写导出站点的备份密钥时无法解密
        if (/remote/i.test(fname) && !backupKey) {
          return json({}, -1, '备份密钥不匹配：该归档由其他站点导出，请在恢复文件时填写导出站点的备份密钥（源站点：「备份与恢复 → 加密密钥 → 查看密钥」）');
        }
        const report = {
          scope, mode, dryRun, tables: backupVerifyTables(), config: { updated: 0, skipped: 0 },
          warnings: scope === 'user' ? ['个人备份中的全局数据已忽略：domain、cert_order'] : [],
        };
        if (dryRun) return json(report, 0, '预检完成');
        if (!password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        if (mode === 'replace' && confirm !== 'REPLACE') return json({}, -1, '请输入 REPLACE 确认整站替换');
        return json(
          mode === 'replace'
            ? { snapshot: `site-pre-restore-${Math.random().toString(16).slice(2, 8)}.dnsmgrbk`, report }
            : report,
          0,
          '导入完成',
        );
      }

      const destTest = path.match(/^\/api\/backup\/destinations\/(\d+)\/test$/);
      if (destTest) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const d = BACKUP_DESTS.find((x) => x.id === Number(destTest[1]));
        if (!d) return json({}, -1, '目的地不存在');
        d.last_test_at = bpAt(new Date());
        d.last_test_ok = 1;
        d.last_test_msg = '连接成功';
        return json({}, 0, d.type === 'webdav' ? '连接成功（可读写）' : '连接成功');
      }

      if (path === '/api/backup/destinations') {
        if (!body?.name || (body?.type !== 'webdav' && body?.type !== 's3')) return json({}, -1, '请填写名称并选择类型');
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const id = Math.max(0, ...BACKUP_DESTS.map((d) => Number(d.id) || 0)) + 1;
        const cfg = { ...(body.config || {}) };
        if (cfg.password) cfg.password = '**********';
        if (cfg.secretAccessKey) cfg.secretAccessKey = '**********';
        BACKUP_DESTS.unshift({
          id, name: String(body.name), type: body.type, config: cfg,
          enabled: body.enabled === false ? 0 : 1, last_test_at: null, last_test_ok: null, last_test_msg: null,
          addtime: bpAt(new Date()),
        });
        return json({ id }, 0, '已保存');
      }

      if (path === '/api/backup/schedules') {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const id = Math.max(0, ...BACKUP_SCHEDULES.map((x) => Number(x.id) || 0)) + 1;
        BACKUP_SCHEDULES.unshift({
          id, name: String(body.name || '自动备份'), freq: body.freq === 'weekly' ? 'weekly' : 'daily',
          hour: Number(body.hour ?? 3), minute: Number(body.minute ?? 0), weekday: Number(body.weekday ?? 1),
          include_logs: body.include_logs ? 1 : 0, dest_id: Number(body.dest_id || 0),
          keep_count: Math.max(1, Number(body.keep_count || 7)), keep_days: Math.max(1, Number(body.keep_days || 30)),
          enabled: body.enabled === false || Number(body.enabled) === 0 ? 0 : 1,
          next_run: bpNext(Number(body.hour ?? 3), Number(body.minute ?? 0)), last_run: null, last_result: '',
          addtime: bpAt(new Date()),
        });
        return json({ id }, 0, '已保存');
      }

      if (path === '/api/backup/key/reveal') {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        if (!BACKUP_KEY.configured) return json({}, -1, '还没有备份密钥，请先生成备份密钥或导出一次备份');
        return json({ key: 'bW9jay1iYWNrdXAta2V5LWRlbW8tMzItYnl0ZXMtMDE', history: ['bW9jay1iYWNrdXAta2V5LW9sZC0zMi1ieXRlcy0wMg'] }, 0, '已读取');
      }

      if (path === '/api/backup/key') {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const existed = BACKUP_KEY.configured;
        BACKUP_KEY.configured = true;
        return json({}, 0, existed ? '备份密钥已轮换，旧密钥保留用于解密历史备份' : '备份密钥已生成');
      }

      if (path === '/api/backup/maintenance/exit') {
        if (String(body?.confirm || '') !== 'EXIT') return json({}, -1, '请输入 EXIT 确认');
        BACKUP_RESTORE.maintenance = false;
        BACKUP_RESTORE.running = false;
        return json({}, 0, '已退出维护模式');
      }

      /* ---------------- 解析监控：拨测 / 启停 / 切换 / 新建 ---------------- */
      const probeOp = path.match(/^\/api\/probes\/(run|toggle|switch|create)$/);
      if (probeOp) {
        const op = probeOp[1];
        const logProbe = (action: string, target: string, summary: string, detail: any) => {
          USER_LOGS.unshift({
            id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
            uid: 2,
            username: 'ops',
            user_role: '运维',
            module: 'probe',
            action,
            method: 'POST',
            path,
            route: path,
            target_type: 'probe',
            target_id: String(body.id ?? ''),
            target_name: target,
            summary,
            detail: detail || {},
            changes: [],
            result: 1,
            errmsg: '',
            status: 200,
            ip: '203.0.113.42',
            ua: 'Mozilla/5.0 (Macintosh) Chrome/130.0',
            cost_ms: 28,
            addtime: fmtSec(new Date()),
          });
        };

        if (op === 'run') {
          const def = PROBE_DEFS.find((d: any) => d.id === Number(body.id));
          if (!def) return json({}, -1, '监控项不存在');
          probeRev++;
          logProbe('probe.run', def.fqdn, `立即拨测：${def.name}`, { id: def.id });
          return json(buildProbeTask(def), 0, '拨测完成');
        }

        if (op === 'toggle') {
          const def = PROBE_DEFS.find((d: any) => d.id === Number(body.id));
          if (!def) return json({}, -1, '监控项不存在');
          const next = Number(body.active) === 1 ? 1 : 0;
          def.active = next;
          logProbe('probe.toggle', def.fqdn, `${def.name}：${next ? '恢复拨测' : '暂停拨测'}`, {
            id: def.id,
            active: next,
          });
          return json({ active: next }, 0, next ? '已恢复监控' : '已暂停，不再拨测');
        }

        if (op === 'switch') {
          const def = PROBE_DEFS.find((d: any) => d.id === Number(body.id));
          if (!def) return json({}, -1, '监控项不存在');
          const why = String(body.why || '').trim();
          if (why.length < 6) return json({}, -1, '原因至少写 6 个字');
          const list = PROBE_SWITCHES[def.id] || (PROBE_SWITCHES[def.id] = []);
          const built = buildProbeTask(def);

          if (body.mode === 'back') {
            const open = list.filter((x: any) => !x.noSwitch && x.backMinAgo == null).slice(-1)[0];
            if (!open) return json({}, -1, '当前不在备用值上');
            open.backMinAgo = 0;
            open.note = why;
            logProbe('probe.switch', def.fqdn, `${def.name}：切回主值 ${built.expect}`, {
              id: def.id,
              mode: 'back',
              why,
            });
            return json({ mode: 'back' }, 0, '已切回主值');
          }

          if (!built.backup) return json({}, -1, '这个监控项没有配置备用值');
          list.push({
            atMinAgo: 0,
            from: built.expect,
            to: built.backup,
            why,
            by: 'ops',
            backMinAgo: null,
            note: '手工切换，记得在故障结束后切回',
          });
          logProbe('probe.switch', def.fqdn, `${def.name}：切到备用值 ${built.backup}`, {
            id: def.id,
            mode: 'out',
            why,
          });
          return json({ mode: 'out' }, 0, '已切到备用值');
        }

        if (op === 'create') {
          const name = String(body.name || '').trim();
          const fqdn = String(body.fqdn || '').trim();
          const expect = String(body.expect || '').trim();
          if (!name || !fqdn || !expect) return json({}, -1, '名称、域名、期望值都要填');
          if (PROBE_DEFS.some((d: any) => d.fqdn === fqdn)) return json({}, -1, '这个域名已经在监控里了');
          const id = Math.max(0, ...PROBE_DEFS.map((d: any) => d.id)) + 1;
          PROBE_DEFS.push({
            id,
            name,
            fqdn,
            type: String(body.type || 'A'),
            expect,
            interval: String(body.interval || '每 15 分钟'),
            active: 1,
            pattern: ['ok', 'ok', 'ok', 'ok'],
            base: 99.5,
            speed: 20,
          });
          if (body.backup) {
            // 新建时就带备用值：留一条「尚未切换」的说明，详情里能看到为什么配了它
            PROBE_SWITCHES[id] = [];
          }
          logProbe('probe.create', fqdn, `新建监控：${name} → ${expect}`, { id, name, fqdn, expect });
          return json({ id }, 0, '已创建，第一次拨测马上开始');
        }

        return json({}, -1, '未知的监控操作');
      }

      const probeRun = path.match(/^\/api\/dns-check\/tasks\/(\d+)\/probe$/);
      if (probeRun) {
        const def = PROBE_DEFS.find((d) => d.id === Number(probeRun[1])) || PROBE_DEFS[0];
        probeRev++;
        return json(buildProbeTask(def), 0, '拨测完成');
      }

      const rm = path.match(/^\/api\/jobs\/(\d+)\/retry$/);
      if (rm) {
        const src: any = RUNS.find((r) => Number(r.id) === Number(rm[1]));
        if (!src) return json({}, -1, '作业不存在');
        const at = fmtSec(new Date());
        const job: any = {
          id: Math.max(0, ...RUNS.map((r) => Number(r.id))) + 1,
          type: src.type,
          status: 'running',
          total: src.total || 1,
          done: 0,
          failed: 0,
          created_at: at,
          started_at: at,
          finished_at: null,
          error: '',
          trigger: 'manual',
        };
        RUNS.unshift(job);
        setTimeout(() => {
          job.status = 'success';
          job.done = job.total;
          job.finished_at = fmtSec(new Date());
        }, 2600);
        return json({ id: job.id }, 0, '已重新提交');
      }
    }

    if (method === 'PATCH') {
      const apiKeyEdit = path.match(/^\/api\/api-keys\/(\d+)$/);
      if (apiKeyEdit) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const k: any = MOCK_API_KEYS.find((x: any) => x.id === Number(apiKeyEdit[1]));
        if (!k) return json({}, -1, 'API Key 不存在');
        if (body.name !== undefined) {
          const name = String(body.name || '').trim().slice(0, 64);
          if (!name) return json({}, -1, '名称不能为空');
          k.name = name;
        }
        if (body.scopes !== undefined) {
          const scopes = Array.isArray(body.scopes)
            ? body.scopes.map((x: any) => String(x || '').trim().toLowerCase()).filter(Boolean)
            : [];
          if (!scopes.length) return json({}, -1, '至少选择一个权限范围；如需全权限请显式选择 *');
          k.scopes = scopes;
        }
        if (body.ip_allowlist !== undefined) {
          k.ip_allowlist = Array.isArray(body.ip_allowlist)
            ? body.ip_allowlist.map((x: any) => String(x || '').trim()).filter(Boolean)
            : [];
        }
        if (body.expires_at !== undefined) k.expires_at = mockApiKeyExpireValue(body.expires_at);
        if (body.active !== undefined) {
          const active = Number(body.active) === 1 ? 1 : 0;
          k.active = active;
          k.revoked_at = active ? null : notifyAt(new Date());
        }
        mockApiAudit('apikey.update', k.name, `更新 API Key「${k.name}」`);
        return json({}, 0, '已更新');
      }
    }

    if (method === 'PUT') {
      const bDest = path.match(/^\/api\/backup\/destinations\/(\d+)$/);
      if (bDest) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const d = BACKUP_DESTS.find((x) => x.id === Number(bDest[1]));
        if (!d) return json({}, -1, '目的地不存在');
        if (body.name !== undefined) d.name = String(body.name);
        if (body.config && typeof body.config === 'object') {
          const next = { ...d.config };
          for (const [k, v] of Object.entries(body.config)) {
            if (v === '**********') continue;
            if (v !== '' && v !== null && v !== undefined) next[k] = v;
          }
          d.config = next;
        }
        if (body.enabled !== undefined) d.enabled = body.enabled === false || Number(body.enabled) === 0 ? 0 : 1;
        return json({}, 0, '已保存');
      }
      const bSched = path.match(/^\/api\/backup\/schedules\/(\d+)$/);
      if (bSched) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const sc = BACKUP_SCHEDULES.find((x) => x.id === Number(bSched[1]));
        if (!sc) return json({}, -1, '计划不存在');
        sc.name = body.name !== undefined ? String(body.name) : sc.name;
        sc.freq = body.freq === 'weekly' ? 'weekly' : body.freq === 'daily' ? 'daily' : sc.freq;
        if (body.hour !== undefined) sc.hour = Number(body.hour);
        if (body.minute !== undefined) sc.minute = Number(body.minute);
        if (body.weekday !== undefined) sc.weekday = Number(body.weekday);
        if (body.include_logs !== undefined) sc.include_logs = body.include_logs ? 1 : 0;
        if (body.dest_id !== undefined) sc.dest_id = Number(body.dest_id) || 0;
        if (body.keep_count !== undefined) sc.keep_count = Math.max(1, Number(body.keep_count) || 1);
        if (body.keep_days !== undefined) sc.keep_days = Math.max(1, Number(body.keep_days) || 1);
        if (body.enabled !== undefined) sc.enabled = body.enabled === false || Number(body.enabled) === 0 ? 0 : 1;
        sc.next_run = bpNext(sc.hour, sc.minute, sc.freq === 'weekly' ? sc.weekday : 0);
        return json({}, 0, '已保存');
      }
      {
        const dmEdit = path.match(/^\/api\/dmonitor\/tasks\/(\d+)$/);
        if (dmEdit) {
          const t: any = DM_TASKS.find((x) => x.id === Number(dmEdit[1]));
          if (!t) return json({}, -1, '任务不存在');
          Object.assign(t, {
            rr: body.rr ?? t.rr, recordid: body.recordid ?? t.recordid, type: Number(body.type ?? t.type),
            main_value: body.main_value ?? t.main_value, backup_value: body.backup_value ?? t.backup_value,
            checktype: Number(body.checktype ?? t.checktype), checkurl: body.checkurl ?? t.checkurl,
            tcpport: body.tcpport ?? t.tcpport, frequency: Number(body.frequency ?? t.frequency),
            cycle: Number(body.cycle ?? t.cycle), timeout: Number(body.timeout ?? t.timeout),
            remark: body.remark ?? t.remark,
          });
          return json({}, 0, '修改成功');
        }
      }
      const notifyCh = path.match(/^\/api\/notify\/channels\/([a-z]+)$/);
      if (notifyCh) {
        const ch: any = NOTIFY_CHANNEL_RAW.find((c: any) => c.key === notifyCh[1]);
        if (!ch) return json({}, -1, '渠道不存在');
        if (body.enabled !== undefined) {
          ch.enabled = !!body.enabled;
          // 重新启用等于解除熔断
          if (ch.enabled && ch.status === 'error') {
            ch.status = 'ok';
            ch.tripped = false;
            ch.failed24h = 0;
          }
          if (!ch.enabled) ch.status = 'off';
        }
        if (body.config && typeof body.config === 'object') {
          ch.config = { ...ch.config, ...body.config };
          if (body.config.url) ch.target = String(body.config.url).replace(/^https?:\/\//, '');
        }
        return json(ch, 0, body.enabled === false ? '已停用' : '已保存');
      }

      if (path === '/api/notify/silence') {
        NOTIFY_SILENCE = {
          enabled: body.enabled === undefined ? NOTIFY_SILENCE.enabled : !!body.enabled,
          from: String(body.from || NOTIFY_SILENCE.from),
          to: String(body.to || NOTIFY_SILENCE.to),
          onlyError: body.onlyError === undefined ? NOTIFY_SILENCE.onlyError : !!body.onlyError,
        };
        return json(NOTIFY_SILENCE, 0, '静默设置已保存');
      }

      const userPut = path.match(/^\/api\/users\/(\d+)$/);
      if (userPut) {
        const u: any = USER_DIR.find((x: any) => x.id === Number(userPut[1]));
        if (!u) return json({}, -1, '用户不存在');
        const next = String(body.role || '');
        if (next && !USER_ROLES.some((r) => r.key === next)) return json({}, -1, '未知角色');
        if (u.role === 'owner' && next && next !== 'owner' && USER_DIR.filter((x: any) => x.role === 'owner').length <= 1) {
          return json({}, -1, '至少要保留一个超级管理员');
        }
        if (next) u.role = next;
        return json(u, 0, '角色已更新');
      }
    }

    /* ---------------- 任务删除：五类任务按同一形状处理 ---------------- */
    if (method === 'DELETE') {
      const cdnDomDel = path.match(/^\/api\/cdn\/domains\/(\d+)$/);
      if (cdnDomDel) {
        const idx = CDN_DOMAINS.findIndex((d: any) => Number(d.id) === Number(cdnDomDel[1]));
        if (idx < 0) return json({}, -1, '加速域名不存在');
        CDN_DOMAINS.splice(idx, 1);
        return json({}, 0, '删除成功');
      }
      const bJob = path.match(/^\/api\/backup\/jobs\/(\d+)$/);
      if (bJob) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const idx = BACKUP_JOBS.findIndex((j) => j.id === Number(bJob[1]));
        if (idx < 0) return json({}, -1, '备份不存在');
        BACKUP_JOBS.splice(idx, 1);
        return json({}, 0, '已删除');
      }
      const bDestDel = path.match(/^\/api\/backup\/destinations\/(\d+)$/);
      if (bDestDel) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const idx = BACKUP_DESTS.findIndex((d) => d.id === Number(bDestDel[1]));
        if (idx < 0) return json({}, -1, '目的地不存在');
        BACKUP_DESTS.splice(idx, 1);
        return json({}, 0, '已删除');
      }
      const bSchedDel = path.match(/^\/api\/backup\/schedules\/(\d+)$/);
      if (bSchedDel) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const idx = BACKUP_SCHEDULES.findIndex((x) => x.id === Number(bSchedDel[1]));
        if (idx < 0) return json({}, -1, '计划不存在');
        BACKUP_SCHEDULES.splice(idx, 1);
        return json({}, 0, '已删除');
      }
      if (path === '/api/api-keys/legacy') {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        MOCK_API_LEGACY.enabled = false;
        MOCK_API_LEGACY.prefix = '';
        mockApiAudit('apikey.revoke', 'legacy', '停用旧版 API Key');
        return json({}, 0, '旧版 API Key 已停用');
      }
      const apiKeyDel = path.match(/^\/api\/api-keys\/(\d+)$/);
      if (apiKeyDel) {
        if (!body?.password) return json({}, -1, '请输入登录密码，或先调用 /api/auth/reauth 获取 X-Reauth-Token');
        const k: any = MOCK_API_KEYS.find((x: any) => x.id === Number(apiKeyDel[1]));
        if (!k) return json({}, -1, 'API Key 不存在');
        k.active = 0;
        k.revoked_at = notifyAt(new Date());
        mockApiAudit('apikey.revoke', k.name, `吊销 API Key「${k.name}」`);
        return json({}, 0, '已吊销');
      }
      const accDev = path.match(/^\/api\/account\/devices\/(\d+)$/);
      if (accDev) {
        ACC_STATE.devices = ACC_STATE.devices.filter((x: any) => x.id !== Number(accDev[1]));
        return json({}, 0, '设备已撤销');
      }
    }

    if (method === 'DELETE' && saveTaskKind) {
      const id = taskIdOf(path);
      const list: any[] =
        saveTaskKind === 'switch'
          ? SCHEDULE_TASKS
          : saveTaskKind === 'optimize'
            ? OPTIMIZE_TASKS
            : saveTaskKind === 'check'
              ? DNS_CHECK_TASKS
              : saveTaskKind === 'deploy'
                ? DEPLOY_TASKS
                : PREHEAT_TASKS;
      const idx = list.findIndex((x) => Number(x.id) === id);
      if (idx < 0) return json({}, -1, '任务不存在');
      list.splice(idx, 1);
      return json({}, 0, '删除成功');
    }

    if (method === 'POST' && path === '/api/cert/orders') {
      const aid = Number(body.aid);
      const acc: any = CERT_ACCOUNTS.find((a: any) => a.id === aid);
      if (!acc) return json({}, -1, '请选择证书账户');
      const meta: any = CERT_PROVIDERS[acc.type] || {};
      const rawDomains: any[] = Array.isArray(body.domains) ? (body.domains as any[]) : [];
      const list: string[] = [...new Set(rawDomains.map((d) => String(d).trim()).filter(Boolean))];
      if (!list.length) return json({}, -1, '绑定域名不能为空');
      const max = Number(meta.max_domains || 100);
      const dual = list.length === 2 && max === 1 && list[0].replace(/^www\./, '') === list[1].replace(/^www\./, '');
      if (list.length > max && !dual) return json({}, -1, `该证书账户最多绑定 ${max} 个域名`);
      if (!meta.wildcard && list.some((d) => d.includes('*'))) return json({}, -1, '该证书账户不支持泛域名');
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      const id = Math.max(0, ...CERT_ORDERS.map((o: any) => Number(o.id) || 0)) + 1;
      CERT_ORDERS.unshift({
        id,
        aid,
        type: acc.type,
        typename: meta.name || acc.name,
        keytype: body.keytype || 'RSA',
        keysize: String(body.keysize || '2048'),
        domains: list,
        status: 1,
        expiretime: '',
        end_day: null,
        isauto: 1,
        issuer: '',
        issuetime: '',
        addtime: time,
        error: '',
      } as any);
      return json(id, 0, '添加证书订单成功！');
    }
    /* ---------------- 部署：日志 / 重置 ---------------- */
    {
      const resetMatch = path.match(/^\/api\/deploy\/tasks\/(\d+)\/reset$/);
      if (method === 'POST' && resetMatch) {
        const t: any = DEPLOY_TASKS.find((x: any) => x.id === Number(resetMatch[1]));
        if (!t) return json({}, -1, '任务不存在');
        t.status = 0;
        t.error = null;
        t.lasttime = null;
        return json({}, 0, '重置成功');
      }
    }

    /* ---------------- 部署账户：保存 / 验证 / 轮换 / 停用 / 删除 ---------------- */
    {
      const DA_SECRET_KEY: Record<string, string> = {
        btpanel: 'key',
        qzyun: 'password',
        s3storage: 'SecretAccessKey',
        ssh: 'privatekey',
      };
      const DA_REQUIRED: Record<string, string[]> = {
        btpanel: ['url', 'key'],
        qzyun: ['email', 'password'],
        s3storage: ['AccessKeyId', 'SecretAccessKey', 'endpoint', 'region'],
        ssh: ['host', 'username'],
      };
      const DA_FIELD_LABEL: Record<string, string> = {
        url: '面板地址', key: '接口密钥', email: '登录邮箱', password: '登录密码',
        AccessKeyId: 'AccessKeyId', SecretAccessKey: 'SecretAccessKey', endpoint: 'S3 Endpoint', region: '区域',
        host: '主机地址', port: '端口', username: '用户名', privatekey: '私钥',
      };
      if (path === '/api/deploy-accounts/save') {
        const type = String(body.type || '');
        const name = String(body.name || '').trim();
        const cfg = body.config || {};
        if (!DA_REQUIRED[type]) return json({}, -1, '不支持的部署账户类型');
        if (!name) return json({}, -1, '请填写账户名称');
        for (const k of DA_REQUIRED[type]) {
          if (!String(cfg[k] ?? '').trim()) return json({}, -1, `还差：${DA_FIELD_LABEL[k] || k}`);
        }
        const id = Number(body.id || 0);
        const at = settingsAt(new Date());
        if (id) {
          const a: any = DEPLOY_ACCOUNTS.find((x: any) => x.id === id);
          if (!a) return json({}, -1, '部署账户不存在');
          if (a.type !== type) return json({}, -1, '不能修改账户类型；换类型请新建一个账户');
          a.name = name;
          a.remark = String(body.remark || '');
          for (const k of Object.keys(cfg)) {
            if (String(cfg[k]) === '**********') continue;
            a.config[k] = String(cfg[k] ?? '');
          }
          a.expireAt = String(body.expireAt || '');
          a.verifiedAt = at;
          a.verifyOk = true;
          a.steps = daSteps(a, false);
          const auditId = daAudit('deploy.account.update', a, `修改部署账户「${name}」`, {});
          return json({ id, ok: true, verified: true, steps: a.steps, auditId }, 0, '已保存');
        }
        const newId = Math.max(0, ...DEPLOY_ACCOUNTS.map((x: any) => x.id)) + 1;
        const secKey = DA_SECRET_KEY[type];
        const acc: any = {
          id: newId,
          type,
          name,
          deploy: 1,
          remark: String(body.remark || ''),
          owner: 'ops',
          createdAt: at.slice(0, 10),
          status: 1,
          config: { ...cfg, [secKey]: '' },
          tail: String(cfg[secKey] || '').slice(-4),
          expireAt: String(body.expireAt || ''),
          verifiedAt: at,
          verifyOk: true,
          rotateAt: null,
          tasks: [],
          history: [{ at, by: 'ops', note: '创建账户', tail: String(cfg[secKey] || '').slice(-4) }],
          steps: daSteps({}, false),
        };
        DEPLOY_ACCOUNTS.push(acc);
        const auditId = daAudit('deploy.account.create', acc, `新建部署账户「${name}」`, { type });
        return json({ id: newId, ok: true, verified: true, steps: acc.steps, auditId }, 0, '已创建并验证通过');
      }

      const daTest = path.match(/^\/api\/deploy-accounts\/(\d+)\/test$/);
      if (method === 'POST' && daTest) {
        const a: any = DEPLOY_ACCOUNTS.find((x: any) => x.id === Number(daTest[1]));
        if (!a) return json({}, -1, '部署账户不存在');
        if (!Number(a.status)) return json({}, -1, '账户已停用，先启用再验证');
        const at = settingsAt(new Date());
        const expired = !!a.expireAt && new Date(`${a.expireAt.replace(/-/g, '/')} 23:59:59`).getTime() < Date.now();
        const steps = daSteps(a, expired);
        a.verifiedAt = at;
        a.verifyOk = !expired;
        a.steps = steps;
        DA_LOGS.unshift({
          at,
          accId: a.id,
          title: a.name,
          detail: expired ? '验证失败 · 凭据已过期' : '验证通过 · 2 步全部通过',
          tone: expired ? 'danger' : 'ok',
        });
        return json({ ok: !expired, steps, verifiedAt: at }, 0, expired ? `验证失败：凭据已于 ${a.expireAt} 过期` : '连接正常，验证通过');
      }

      const daTestNew = path.match(/^\/api\/deploy-accounts\/(\d+)\/test-new$/);
      if (method === 'POST' && daTestNew) {
        const a: any = DEPLOY_ACCOUNTS.find((x: any) => x.id === Number(daTestNew[1]));
        if (!a) return json({}, -1, '部署账户不存在');
        const exp = String(body.expireAt || a.expireAt || '');
        const expired = !!exp && new Date(`${exp.replace(/-/g, '/')} 23:59:59`).getTime() < Date.now();
        const steps = daSteps(a, expired);
        return json({ ok: !expired, steps }, 0, expired ? `新凭据的到期日（${exp}）已经过了` : '新凭据可用');
      }

      const daRotate = path.match(/^\/api\/deploy-accounts\/(\d+)\/rotate$/);
      if (method === 'POST' && daRotate) {
        const a: any = DEPLOY_ACCOUNTS.find((x: any) => x.id === Number(daRotate[1]));
        if (!a) return json({}, -1, '部署账户不存在');
        const key = DA_SECRET_KEY[a.type] || '';
        const val = String(body.config?.[key] ?? '');
        if (!val.trim()) return json({}, -1, '请填写新的凭据');
        if (val === '**********') return json({}, -1, '新凭据和现有的一样，没有可切换的内容');
        const before = String(a.tail || '——');
        const after = val.replace(/\s+/g, '').slice(-4);
        a.config[key] = '';
        a.tail = after;
        if (body.expireAt) a.expireAt = String(body.expireAt);
        const at = settingsAt(new Date());
        a.verifiedAt = at;
        a.verifyOk = true;
        a.rotateAt = at;
        a.history.unshift({ at, by: 'ops', note: '轮换凭据（旧凭据不保留）', tail: after });
        a.steps = daSteps(a, false);
        let retried = 0;
        DEPLOY_TASKS.forEach((t: any) => {
          if (Number(t.aid) === a.id && Number(t.status) === -1) {
            t.status = 0;
            t.error = null;
            const row = (a.tasks || []).find((x: any) => x.id === t.id);
            if (row) row.state = '待部署';
            retried += 1;
          }
        });
        const auditId = daAudit('deploy.account.rotate', a, `轮换部署账户「${a.name}」凭据（尾号 ${before} → ${after}）`, { retried });
        DA_LOGS.unshift({ at, accId: a.id, title: a.name, detail: `轮换完成 · 尾号 ${before} → ${after}`, tone: 'info' });
        return json({ ok: true, retried, auditId }, 0, retried ? `已轮换，${retried} 个失败任务回到待部署` : '已轮换，旧凭据不会保留');
      }

      const daToggle = path.match(/^\/api\/deploy-accounts\/(\d+)\/toggle$/);
      if (method === 'POST' && daToggle) {
        const a: any = DEPLOY_ACCOUNTS.find((x: any) => x.id === Number(daToggle[1]));
        if (!a) return json({}, -1, '部署账户不存在');
        a.status = Number(a.status) ? 0 : 1;
        const used = (a.tasks || []).length;
        DA_LOGS.unshift({
          at: settingsAt(new Date()),
          accId: a.id,
          title: a.name,
          detail: a.status ? '已启用' : `已停用${used ? ` · ${used} 个任务将无法部署` : ''}`,
          tone: a.status ? 'ok' : 'neutral',
        });
        return json({ status: a.status }, 0, a.status ? '已启用' : used ? `已停用，${used} 个任务将无法部署` : '已停用');
      }

      const daDelete = path.match(/^\/api\/deploy-accounts\/(\d+)\/delete$/);
      if (method === 'POST' && daDelete) {
        const idx = DEPLOY_ACCOUNTS.findIndex((x: any) => x.id === Number(daDelete[1]));
        if (idx < 0) return json({}, -1, '部署账户不存在');
        const a: any = DEPLOY_ACCOUNTS[idx];
        const used = (a.tasks || []).length;
        if (used) return json({}, -1, `还有 ${used} 个部署任务在用这套凭据，先把它们改绑到别的账户`);
        DEPLOY_ACCOUNTS.splice(idx, 1);
        const auditId = daAudit('deploy.account.delete', a, `删除部署账户「${a.name}」`, {});
        return json({ ok: true, auditId }, 0, '已删除');
      }
    }

    /* ---------------- 批量续签：一次提交，逐张判定 ---------------- */
    if (method === 'POST' && path === '/api/cert/orders/batch-renew') {
      const ids: number[] = Array.isArray(body.ids) ? body.ids.map(Number) : [];
      if (!ids.length) return json({}, -1, '请选择要续签的证书');
      const skipped: { id: number; reason: string }[] = [];
      const targets: number[] = [];
      ids.forEach((id) => {
        const o: any = CERT_ORDERS.find((x: any) => x.id === id);
        if (!o) {
          skipped.push({ id, reason: '证书订单不存在' });
          return;
        }
        const st = Number(o.status);
        if (st === 4) return skipped.push({ id, reason: '证书已吊销，请重新申请' });
        if (st === 1) return skipped.push({ id, reason: '仍在等待 DNS 验证，先完成验证' });
        if (st === 2) return skipped.push({ id, reason: '上一张申请还在进行中' });
        if (st === 0) return skipped.push({ id, reason: '已在待处理队列中' });
        if (Number(o.aid) === 0 || o.type === 'manual') {
          return skipped.push({ id, reason: '手动导入的证书没有 ACME 通道，需重新上传' });
        }
        o.status = 0;
        o.error = '';
        targets.push(id);
      });
      const jobId = targets.length ? 9000 + targets.length : 0;
      const names = ids
        .map((id) => CERT_ORDERS.find((x: any) => x.id === id))
        .filter(Boolean)
        .map((o: any) => o.domains?.[0])
        .slice(0, 6);
      if (targets.length) {
        USER_LOGS.unshift({
          id: Math.max(0, ...USER_LOGS.map((l: any) => Number(l.id) || 0)) + 1,
          uid: 2,
          username: 'ops',
          user_role: '运维',
          module: 'cert',
          action: 'cert.order.batch-renew',
          method: 'POST',
          path: '/api/cert/orders/batch-renew',
          route: '/api/cert/orders/batch-renew',
          target_type: 'cert_order',
          target_id: targets.length === 1 ? String(targets[0]) : '',
          target_name: `${targets.length} 张证书`,
          summary: `批量续签 ${targets.length} 张证书${skipped.length ? `，跳过 ${skipped.length} 张` : ''}`,
          detail: { ids: targets, skipped, job_id: jobId },
          changes: names.map((n: string) => ({ field: n, from: '已签发', to: '待提交' })),
          result: 1,
          errmsg: '',
          status: 200,
          ip: '203.0.113.42',
          ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
          cost_ms: 120,
          addtime: notifyAt(new Date()),
        });
      }
      return json(
        { applied: targets.length, skipped, ids: targets, job_id: jobId },
        0,
        targets.length ? '批量续签已启动' : '没有可续签的订单',
      );
    }

    /* ---------------- DNS 验证检测 ---------------- */
    {
      const dnsMatch = path.match(/^\/api\/cert\/orders\/(\d+)\/dns-check$/);
      if (method === 'POST' && dnsMatch) {
        const id = Number(dnsMatch[1]);
        const order: any = CERT_ORDERS.find((o: any) => o.id === id);
        if (!order) return json({}, -1, '证书订单不存在');
        await new Promise((r) => setTimeout(r, 320));
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const checkedAt = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
        const mock = CERT_DNS_MOCK[id];
        const checkable = Number(order.status) === 1 || Number(order.status) === -3 || Number(order.status) === -4;
        let state = 'none';
        let records: any[] = [];
        let note = '订单当前不在等待 DNS 验证，或挑战记录尚未生成。';
        if (checkable && mock) {
          mock.calls += 1;
          if (id === 3 && mock.calls >= 2) {
            mock.records[0].actual = [mock.records[0].value];
            mock.records[0].matched = true;
            mock.state = 'ok';
          }
          state = mock.state;
          records = mock.records.map((r: any) => ({ ...r, actual: [...r.actual] }));
          note =
            state === 'ok'
              ? '所有验证记录都已在公网 DNS 查到且值一致。签发由后台调度器继续推进，通常 1–3 分钟完成。'
              : state === 'stale'
                ? '查到了记录，但值与本次申请不一致（可能是上一次申请残留）。改成期望值，TTL 临时调小可加快生效。'
                : '公网 DNS 还查不到这条记录。确认记录加在了正确的域名与主机记录下，稍等 TTL 生效后再查。';
        }
        return json(
          {
            orderId: id,
            status: Number(order.status),
            state,
            records,
            note,
            checkedAt,
            retry: Number(order.retry || 0),
            retrytime: checkable ? checkedAt : '',
            resolver: '本机解析 → 阿里云 DoH → DNSPod DoH',
          },
          0,
          'ok',
        );
      }
    }

    /* ---------------- 证书订单：处理 / 吊销 ---------------- */
    {
      const proc = path.match(/^\/api\/cert\/orders\/(\d+)\/process$/);
      if (method === 'POST' && proc) {
        const o: any = CERT_ORDERS.find((x: any) => x.id === Number(proc[1]));
        if (!o) return json({}, -1, '证书订单不存在');
        if (body?.reset == 1 && Number(o.status) === 3) {
          o.status = 0;
          o.error = '';
        }
        if (Number(o.status) === 0) {
          o.status = 1;
          o.retry = 0;
        } else if (Number(o.status) < 0) {
          o.status = 1;
          o.error = '';
        }
        return json({}, 0, '添加DNS记录成功！请等待DNS生效后点击验证');
      }
      const rev = path.match(/^\/api\/cert\/orders\/(\d+)\/revoke$/);
      if (method === 'POST' && rev) {
        const o: any = CERT_ORDERS.find((x: any) => x.id === Number(rev[1]));
        if (!o) return json({}, -1, '证书订单不存在');
        o.status = 4;
        o.error = '';
        return json({}, 0, '吊销成功');
      }
    }

    {
      const setautoMatch = path.match(/^\/api\/cert\/orders\/(\d+)\/setauto$/);
      if (method === 'POST' && setautoMatch) {
        const order: any = CERT_ORDERS.find((o: any) => o.id === Number(setautoMatch[1]));
        if (order) order.isauto = body.isauto ? 1 : 0;
        return json({}, 0, '设置成功');
      }
    }

    const addRecMatch = path.match(/^\/api\/domains\/(\d+)\/records$/);
    const createSiteMatch = path.match(/^\/api\/cdn\/accounts\/(\d+)\/sites$/);
    if (method === 'POST' && createSiteMatch) {
      const aid = Number(createSiteMatch[1]);
      const acc = CDN_ACCOUNTS.find((a: any) => a.id === aid) || CDN_ACCOUNTS[0];
      const name = String(body.siteName || '').trim().toLowerCase();
      if (!name) return json({}, -1, '请填写站点域名');
      if (SITES.some((s) => s.name === name)) return json({}, -1, '该站点已存在');
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
      SITES.unshift({
        id: `zone-new-${Date.now().toString(36)}`,
        name,
        route: acc.type,
        providerName: acc.typename || acc.name,
        accountId: acc.id,
        accountName: acc.name,
        plan: body.planName || '标准版',
        area: body.coverage || 'domestic',
        accessType: body.accessType || 'NS',
        status: 'pending',
        paused: false,
        origin: '—',
        protocol: 'HTTPS',
        port: 443,
        domainCount: 0,
        domains: [],
        cert: { status: 'none', label: '未启用 HTTPS', days: null, issuer: '—' },
        metrics: null,
        nameServers: body.accessType === 'NS' ? [`ns1.${name}`, `ns2.${name}`] : [],
        cname: body.accessType === 'NS' ? '—' : `${name}.w.cdngslb.com`,
        verifyCode: `verify_${Math.random().toString(36).slice(2, 10)}`,
        quota: { flux: 300, used: 0, purge: 500, purgeUsed: 0, rules: 20, rulesUsed: 0 },
        error: '',
        cacheRules: [],
        events: [{ time, type: 'site', text: `站点已创建，等待 ${body.accessType || 'NS'} 归属验证` }],
        createdAt: time,
        updatedAt: time,
      } as any);
      return json({ zoneId: `zone-new-${Date.now().toString(36)}` }, 0, '接入任务已创建');
    }

    const weightPostMatch = path.match(/^\/api\/domains\/(\d+)\/weight$/);
    if (method === 'POST' && weightPostMatch) {
      const did = Number(weightPostMatch[1]);
      const pool = did === 101 ? WEIGHT_ROWS_101 : did === 105 ? WEIGHT_ROWS : [];
      const g = pool.find((x: any) => x.rr === String(body.subdomain || ''));
      if (body.act === 'status') {
        if (g) g.Open = String(body.status) === '1';
        return json({}, 0, g?.Open ? '已开启权重解析' : '已停止权重解析');
      }
      if (body.act === 'update') {
        const map = body.weight || {};
        for (const [rid, w] of Object.entries(map)) {
          const rec = RECORDS.find((r) => String(r.RecordId) === String(rid));
          if (rec) rec.Weight = Number(w) || 0;
        }
        if (g) g.Open = true;
        return json({}, 0, '权重已更新');
      }
      return json({}, -1, '未知操作');
    }

    const aliasPostMatch = path.match(/^\/api\/domains\/(\d+)\/aliases$/);
    if (method === 'POST' && aliasPostMatch) {
      const name = String(body.alias || '').trim();
      if (!name) return json({}, -1, '请填写别名');
      if (DOMAIN_ALIASES.some((a) => a.DomainAlias === name)) return json({}, -1, '别名已存在');
      DOMAIN_ALIASES.unshift({ DomainAliasId: Date.now(), DomainAlias: name });
      return json({}, 0, '添加域名别名成功');
    }

    const aliasDelMatch = path.match(/^\/api\/domains\/(\d+)\/aliases\/([^/]+)$/);
    if (method === 'DELETE' && aliasDelMatch) {
      const id = Number(decodeURIComponent(String(aliasDelMatch[2])));
      const idx = DOMAIN_ALIASES.findIndex((a) => a.DomainAliasId === id);
      if (idx >= 0) DOMAIN_ALIASES.splice(idx, 1);
      return json({}, 0, '删除域名别名成功');
    }

    const batchAddMatch = path.match(/^\/api\/domains\/(\d+)\/records\/batch-add$/);
    if (method === 'POST' && batchAddMatch) {
      const did = Number(batchAddMatch[1]);
      const dom: any = DOMAINS.find((d) => d.id === did);
      if (!dom) return json({}, -1, '域名不存在');
      const lines = String(body.record || '')
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean);
      if (!lines.length) return json({}, -1, '参数不能为空');
      if (lines.length > 500) return json({}, -1, '单次最多添加 500 条解析记录');
      const fixed = String(body.type || '').trim().toUpperCase();
      // 与后端 detectType / 前端 isIPv6 保持一致，避免预览说 CNAME、写入变 AAAA
      const detect = (v: string) => {
        if (/^(\d{1,3}\.){3}\d{1,3}$/.test(v)) return 'A';
        if (v.includes(':') && /^[0-9a-fA-F:.]+$/.test(v) && v.split('::').length <= 2) {
          const segs = v.split(':').filter(Boolean);
          if (segs.length && segs.length <= 8 && segs.every((p) => p.length <= 4 && /^[0-9a-fA-F]+$/.test(p))) return 'AAAA';
        }
        return 'CNAME';
      };
      let success = 0;
      let fail = 0;
      let invalid = 0;
      for (const ln of lines) {
        const m = /^(\S+)\s+(.+)$/.exec(ln);
        if (!m) {
          invalid += 1;
          continue;
        }
        const name = m[1];
        const value = m[2].trim();
        const type = fixed || detect(value);
        if (RECORDS.some((r) => r.did === did && r.Name === name && r.Type === type && r.Value === value)) {
          fail += 1;
          continue;
        }
        RECORDS.push({
          RecordId: `r${Date.now().toString(36)}${success}`,
          Name: name,
          Type: type,
          Value: value,
          Line: body.line || '默认',
          TTL: Number(body.ttl) || 600,
          MX: Number(body.mx) || 0,
          Status: '1',
          Remark: body.remark || '',
          did,
          Domain: dom.name,
          Weight: 0,
        } as any);
        success += 1;
      }
      if (success) dom.recordcount = Number(dom.recordcount || 0) + success;
      const note = invalid ? `，忽略${invalid}条格式错误的行` : '';
      if (success > 0) return json({}, 0, `批量添加解析，成功${success}条，失败${fail}条${note}`);
      return json({}, -1, `批量添加失败，没有可添加的记录${note}`);
    }

    if (method === 'POST' && addRecMatch) {
      const did = Number(addRecMatch[1]);
      const rid = `r${Date.now().toString(36)}`;
      RECORDS.push({
        RecordId: rid,
        Name: body.name || '@',
        Type: String(body.type || 'A').toUpperCase(),
        Value: String(body.value || ''),
        Line: body.line || '默认',
        TTL: Number(body.ttl || 600),
        MX: Number(body.mx || 0),
        Status: '1',
        Remark: body.remark || '',
        did,
        Domain: DOMAINS.find((d) => d.id === did)?.name || '',
        Weight: Number(body.weight || 0),
      });
      return json(rid, 0, '添加记录成功');
    }
    const upRecMatch = path.match(/^\/api\/domains\/(\d+)\/records\/([^/]+)$/);
    if (method === 'PUT' && upRecMatch) {
      const rec = RECORDS.find((r) => String(r.RecordId) === String(upRecMatch[2]));
      if (rec) {
        rec.Name = body.name || rec.Name;
        rec.Type = String(body.type || rec.Type).toUpperCase();
        rec.Value = String(body.value ?? rec.Value);
        rec.Line = body.line || rec.Line;
        rec.TTL = Number(body.ttl || rec.TTL);
        rec.MX = Number(body.mx || 0);
        rec.Weight = Number(body.weight || 0);
        rec.Remark = body.remark || '';
      }
      return json({}, 0, '修改记录成功');
    }
    if (method === 'DELETE' && upRecMatch) {
      const idx = RECORDS.findIndex((r) => String(r.RecordId) === String(upRecMatch[2]));
      if (idx >= 0) RECORDS.splice(idx, 1);
      return json({}, 0, '删除成功');
    }
    const recStatusMatch = path.match(/^\/api\/domains\/(\d+)\/records\/([^/]+)\/status$/);
    if (method === 'POST' && recStatusMatch) {
      const rec = RECORDS.find((r) => String(r.RecordId) === String(recStatusMatch[2]));
      if (rec) rec.Status = String(body.status ?? '1');
      return json({}, 0, '状态更新成功');
    }
    const batchRecMatch = path.match(/^\/api\/domains\/(\d+)\/records\/batch$/);
    if (method === 'POST' && batchRecMatch) {
      const targets: string[] = (Array.isArray(body.records) ? body.records : []).map((x: any) => String(x.RecordId));
      if (body.action === 'delete') {
        for (const id of targets) {
          const idx = RECORDS.findIndex((r) => String(r.RecordId) === id);
          if (idx >= 0) RECORDS.splice(idx, 1);
        }
        return json({}, 0, `已删除 ${targets.length} 条解析记录`);
      }
      if (body.action === 'open' || body.action === 'pause') {
        const st = body.action === 'open' ? '1' : '0';
        RECORDS.forEach((r) => {
          if (targets.includes(String(r.RecordId))) r.Status = st;
        });
        return json({}, 0, `已${body.action === 'open' ? '启用' : '暂停'} ${targets.length} 条解析记录`);
      }
      if (body.action === 'remark') {
        RECORDS.forEach((r) => {
          if (targets.includes(String(r.RecordId))) r.Remark = body.remark || '';
        });
        return json({}, 0, `已修改 ${targets.length} 条备注`);
      }
      return json({}, 0, '批量操作完成');
    }

    // 写操作统一返回成功空对象（预览不可真正修改）
    return json({});
  };
}
