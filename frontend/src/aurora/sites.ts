import { api } from '../api';
import { providerMeta } from './lib';

export type SiteStatus = 'active' | 'paused' | 'pending' | 'error';

export interface SiteDomain {
  id: string;
  name: string;
  origin: string;
  originType: string;
  cert: string;
  https: boolean;
  forceRedirect?: boolean;
  status: string;
  cname: string;
  updatedAt: string;
}

export interface SiteCert {
  status: 'valid' | 'expiring' | 'pending' | 'none';
  label: string;
  days: number | null;
  issuer: string;
}

export interface SitePoint {
  t: string;
  req: number;
}

export interface SiteMetrics {
  requests: number;
  fluxGB: number;
  bandwidthMbps: number;
  /** 部分服务商（如 ESA）不提供回源流量/命中率，此时为 null，界面显示「—」 */
  originMbps: number | null;
  hitRate: number | null;
  errorRate: number | null;
  trend: number;
  spark: number[];
  series: SitePoint[];
}

export interface SiteQuota {
  flux: number;
  used: number;
  purge: number;
  purgeUsed: number;
  rules: number;
  rulesUsed: number;
}

export interface SiteSummary {
  id: string;
  name: string;
  route: string;
  providerName: string;
  accountId?: number;
  accountName: string;
  plan: string;
  area: string;
  accessType: string;
  status: SiteStatus;
  paused: boolean;
  domainCount: number;
  cert: SiteCert | null;
  metrics: SiteMetrics | null;
  quota: SiteQuota | null;
  error?: string;
  updatedAt?: string;
  /** 仅回退数据使用：没有指标时不再渲染趋势 */
  fallback?: boolean;
}

/** 一个源站：健康状态是「探测出来的」，不是「配置里写了」 */
export interface OriginNode {
  addr: string;
  role: 'primary' | 'backup';
  health: 'ok' | 'slow' | 'down' | 'untested';
  ms: number | null;
  probeMinAgo: number | null;
  note?: string;
}

export interface OriginError {
  code: string;
  count: number;
  reason: string;
}

export interface OriginInfo {
  host: string;
  protocol: string;
  port: number;
  timeoutSec: number;
  retries: number;
  keepAlive: boolean;
  primary: OriginNode;
  backups: OriginNode[];
  /** 真的切过流才会填：切流是事实，不是开关 */
  switched: { atMinAgo: number; from: string; to: string; reason: string } | null;
  originMbps: number;
  originPeakMbps: number;
  errors: OriginError[];
  trend: number[];
}

export type WafMode = 'block' | 'monitor' | 'off';

export interface SecurityRule {
  id: string;
  name: string;
  kind: 'waf' | 'ratelimit' | 'hotlink' | 'ip' | 'bot';
  action: string;
  hits24h: number;
  enabled: boolean;
  note?: string;
}

export interface SecurityInfo {
  /** 后端能力表：当前所有厂商都不支持站点级 WAF 三态开关，只支持账号级 */
  supported: boolean;
  accountOnly?: boolean;
  reason?: string;
  wafMode: WafMode;
  blocked24h: number;
  challenged24h: number;
  allowed24h: number;
  rules: SecurityRule[];
  allow: { ip: string; note: string; lastSeenMinAgo: number | null }[];
  deny: { ip: string; note: string; lastSeenMinAgo: number | null }[];
  /** 误伤信号：某条规则把正常流量当成了攻击 */
  falsePositive: { ruleId: string; hits24h: number; sample: string; advice: string } | null;
}

export interface SiteDetail extends SiteSummary {
  /** 当前用户对该站点的实际访问级别：admin/owner/write/readonly */
  access?: string;
  domains: SiteDomain[];
  cacheRules: any[];
  events: { time: string; type: string; text: string }[];
  origin: string;
  protocol: string;
  port: number;
  nameServers: string[];
  cname: string;
  verifyCode?: string;
  createdAt?: string;
  originInfo?: OriginInfo;
  security?: SecurityInfo;
}

const STATUS_META: Record<SiteStatus, { label: string; cls: string; tone: string }> = {
  active: { label: '运行中', cls: 'ok', tone: 'ok' },
  paused: { label: '已暂停', cls: 'neutral', tone: 'muted' },
  pending: { label: '待验证', cls: 'warn', tone: 'warn' },
  error: { label: '配置异常', cls: 'danger', tone: 'danger' },
};

export function siteStatus(s: { status?: string; paused?: boolean }): SiteStatus {
  if (s.paused) return 'paused';
  const v = String(s.status || '').toLowerCase();
  if (v === 'active' || v === 'online' || v === 'enabled') return 'active';
  if (v === 'pending' || v === 'configuring') return 'pending';
  // offline 是「已停用」，不是「配置异常」。原来把它归到 error，
  // 页面上一个正常关掉的站点会顶着红色的「配置异常」——这会让人去查一个不存在的故障。
  if (v === 'offline' || v === 'paused') return 'paused';
  if (v === 'error' || v === 'failed') return 'error';
  return 'paused';
}

export function statusMeta(s: { status?: string; paused?: boolean }) {
  return STATUS_META[siteStatus(s)];
}

export function areaLabel(v?: string) {
  if (v === 'domestic' || v === 'cn' || v === 'mainland') return '中国内地';
  if (v === 'overseas' || v === 'global') return '全球加速';
  return v || '—';
}

export function fmtNum(n?: number | null) {
  const v = Number(n || 0);
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)} 亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(v >= 1e6 ? 0 : 1)} 万`;
  return String(Math.round(v));
}

export function fmtGB(n?: number | null) {
  const v = Number(n || 0);
  if (v >= 1024) return `${(v / 1024).toFixed(2)} TB`;
  if (v >= 1) return `${v.toFixed(v >= 100 ? 0 : 1)} GB`;
  return `${Math.round(v * 1024)} MB`;
}

export function fmtBw(n?: number | null) {
  const v = Number(n || 0);
  if (v >= 1000) return `${(v / 1000).toFixed(2)} Gbps`;
  if (v >= 10) return `${Math.round(v)} Mbps`;
  if (v >= 1) return `${v.toFixed(1)} Mbps`;
  if (v > 0) return `${Math.round(v * 1000)} Kbps`;
  return '0 Mbps';
}

export function trendText(n?: number | null) {
  const v = Number(n || 0);
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
}

/** 相对时间：null 表示「从来没有过」，不要写成「0 分钟前」 */
export function fmtAgo(min?: number | null): string {
  if (min == null) return '从未';
  if (min < 1) return '刚刚';
  if (min < 60) return `${Math.round(min)} 分钟前`;
  if (min < 1440) {
    const h = Math.floor(min / 60);
    return min % 60 >= 5 ? `${h} 小时 ${Math.round(min % 60)} 分前` : `${h} 小时前`;
  }
  const d = Math.floor(min / 1440);
  return d === 1 ? '昨天' : `${d} 天前`;
}

/** 聚合接口附带的整体统计。用于在页面上说明「哪些数字是空的、为什么空」 */
export interface SitesStats {
  zones: number;
  domains: number;
  /** 没挂到任何 zone 的加速域名：列表里看不到，但确实存在 */
  unanchored: number;
  withCert: number;
  expiring: number;
  /** 流量指标是否可用。false 时页面要写清楚为什么这一列全是「—」 */
  metricsAvailable: boolean;
}

export interface SitesResult {
  sites: SiteSummary[];
  /** 回退到 /cdn/zones 时为 null：那是降级路径，不清楚统计口径 */
  stats: SitesStats | null;
  fallback: boolean;
}

/** 站点列表：优先使用聚合接口，失败时回退到旧版 /cdn/zones。 */
export async function fetchSitesWithStats(force = false): Promise<SitesResult> {
  try {
    const res = await api<any>('GET', '/cdn/sites', undefined, { cache: false, force, timeout: 12000 });
    if (res?.code === 0 && Array.isArray(res.data)) {
      return { sites: res.data as SiteSummary[], stats: (res.stats as SitesStats) || null, fallback: false };
    }
  } catch {
    /* 回退到 zones */
  }
  return { sites: await fetchSitesFromZones(), stats: null, fallback: true };
}

export async function fetchSites(force = false): Promise<SiteSummary[]> {
  return (await fetchSitesWithStats(force)).sites;
}

async function fetchSitesFromZones(): Promise<SiteSummary[]> {
  const res = await api<any>('GET', '/cdn/zones', undefined, { cache: false, force: true, timeout: 12000 });
  // 回退接口也拿不到数据时必须抛错：返回空数组会被当成「一个站点都没有」，把已有列表清空。
  if (res?.code !== 0) throw new Error(res?.msg || '站点列表加载失败');
  const zones: any[] = Array.isArray(res.data) ? res.data : [];
  return zones.map((z) => {
    const route = String(z.route || z.type || z.vendor || '');
    const status = siteStatus(z);
    return {
      id: String(z.zone_id || z.zoneId || z.id || z.name || z.zone_name),
      name: String(z.zone_name || z.zoneName || z.name || '未命名站点'),
      route,
      providerName: z.typename || z.providerName || providerMeta(route).name,
      accountId: Number(z.aid || 0) || undefined,
      accountName: z.accountName || z.account_name || '—',
      plan: z.planName || z.plan || '—',
      area: z.area || z.coverage || '',
      accessType: z.accessType || z.type || '—',
      status,
      paused: !!z.paused || status === 'paused',
      domainCount: Number(z.domain_count ?? z.domainCount ?? 0),
      cert: null,
      metrics: null,
      quota: null,
      fallback: true,
      updatedAt: z.updateTime || z.update_time || '',
    } as SiteSummary;
  });
}

export async function fetchSite(id: string, force = false): Promise<SiteDetail | null> {
  let directErr: any = null;
  try {
    const res = await api<any>('GET', `/cdn/sites/${encodeURIComponent(id)}`, undefined, { cache: false, force, timeout: 12000 });
    if (res?.code === 0 && res.data?.id) return res.data as SiteDetail;
    if (res && res.code !== 0 && res.code !== -2) directErr = new Error(res.msg || '站点加载失败');
  } catch (e) {
    directErr = e;
  }
  // 回退：站点信息从 zones 列表中找，域名与缓存无法聚合时留空。
  // 只有 zones 也拿不到列表时才当作「加载失败」；zones 正常返回且没有这个 id 才是「确实不存在」。
  let list: SiteSummary[];
  try {
    list = await fetchSitesFromZones();
  } catch (e) {
    throw directErr || e;
  }
  const found = list.find((s) => s.id === id);
  if (!found) return null;
  return {
    ...found,
    domains: [],
    cacheRules: [],
    events: [],
    origin: '—',
    protocol: 'HTTPS',
    port: 443,
    nameServers: [],
    cname: '—',
  } as SiteDetail;
}

export function providerOf(site: SiteSummary) {
  return providerMeta(site.route || '');
}
