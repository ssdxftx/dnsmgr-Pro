// 站点级流量指标：用现成的统计查询按「一个站点（zone）下的域名」取近 24 小时数据，
// 汇成站点卡片与站点详情需要的字段。仅在站点页/详情显式请求时计算，不发新接口。
//
// 口径：
//   · 流量 = 站点下所有加速域名的访问流量（与统计页「访问流量」同源）
//   · 请求数 = 站点下所有加速域名的请求数
//   · 命中率 = 命中流量 / 响应流量；服务商不提供命中数据时为 null，不编 0
//   · 回源带宽优先取回源流量折算，没有回源数据时按「总带宽 × (1 - 命中率)」估算
//   · 错误率只在有状态码明细时计算，没有则为 null

import { query, table } from '../../db.js';
import { readConfigSafe } from '../secret.js';
import { withAccountLimit } from '../hostLimit.js';
import { getCatalog } from './statistics/catalog/index.js';
import { queryByRoute, hasCdnStatistics, type CdnStatisticsResult, type StatisticsDomain } from './statistics/index.js';
import { runPool } from './statistics/detail/shared.js';

export interface SiteMetricsDomain {
  name: string;
  zoneId?: string | null;
  serviceArea?: string | null;
}

export interface SiteMetricsInput {
  id: string;
  route: string;
  accountId: number;
  domains: SiteMetricsDomain[];
}

export interface SiteMetrics {
  requests: number;
  fluxGB: number;
  bandwidthMbps: number;
  originMbps: number | null;
  hitRate: number | null;
  errorRate: number | null;
  trend: number;
  spark: number[];
  series: Array<{ t: string; req: number }>;
}

const HOUR = 3600000;
const TTL_MS = 120_000;
const MAX_ENTRIES = 300;
const cache = new Map<string, { at: number; data: SiteMetrics | null }>();

function round(n: number, digits = 1): number {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

function sum(arr: number[]): number {
  return arr.reduce((a, b) => a + (b || 0), 0);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * 把 `queryByRoute` 的统计结果整理成站点指标。
 * route 用来判断命中率是否有数据来源：ESA 目前只有流量与请求，不提供命中。
 */
export function buildSiteMetrics(
  route: string,
  res: CdnStatisticsResult | null | undefined,
  startMs: number,
  endMs: number,
): SiteMetrics | null {
  if (!res || (!res.resource && !res.visits)) return null;
  const hours = Math.max(1, Math.round((endMs - startMs) / HOUR));
  const numArr = (arr: any[] | undefined): number[] =>
    Array.from({ length: hours }, (_, i) => {
      const n = Number((arr as any)?.[i]);
      return Number.isFinite(n) && n > 0 ? n : 0;
    });

  const rd = res.resource?.resource_detail;
  const rs = res.resource?.resource_summary;
  const vd = res.visits?.visits_detail;
  const vs = res.visits?.visits_summary;

  const reqArr = numArr(vd?.req_num);
  const fluxArr = numArr(rd?.flux);
  const outFluxArr = rd?.out_flux ? numArr(rd.out_flux) : fluxArr;
  const bsFluxArr = numArr(rd?.bs_flux);

  const reqTotal = Math.max(0, Number(vs?.req_num) || 0) || sum(reqArr);
  const fluxBytes = Math.max(0, Number(rs?.flux) || 0) || sum(fluxArr);
  const outFluxBytes = Math.max(0, Number(rs?.out_flux) || 0) || sum(outFluxArr);
  const bsFluxBytes = Math.max(0, Number(rs?.bs_flux) || 0) || sum(bsFluxArr);
  const hitFluxBytes = Math.max(0, Number(vs?.hit_flux) || 0) || sum(numArr(vd?.hit_flux));

  const fluxGB = round(fluxBytes / 1024 ** 3, 2);
  const seconds = hours * 3600;
  const bandwidthMbps = round((fluxBytes * 8) / seconds / 1e6, 2);

  // ESA 的统计接口不返回缓存命中；其余服务商没有命中流量数据时也保持 null，不显示 0%
  const supportsHit = route !== 'aliyun_esa' && !!res.visits;
  const hitRate =
    supportsHit && outFluxBytes > 0 ? round(Math.min(100, (hitFluxBytes / outFluxBytes) * 100), 1) : null;

  let originMbps: number | null = null;
  if (bsFluxBytes > 0) originMbps = round((bsFluxBytes * 8) / seconds / 1e6, 2);
  else if (hitRate !== null) originMbps = round(bandwidthMbps * (1 - hitRate / 100), 2);

  let errorRate: number | null = null;
  const statusSummary = res.status?.status_summary;
  if (Array.isArray(statusSummary) && statusSummary.length >= 4) {
    // 契约见 lib/cdn/statistics/types.ts：status_summary = [2xx, 3xx, 4xx, 5xx]。
    // 错误率按 5xx（服务端错误）口径计算，4xx 为客户端错误不计入。
    const ERR_STATUS_INDEX = 3;
    const total = statusSummary.reduce((a, b) => {
      const n = Number(b);
      return a + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);
    const errors = Number(statusSummary[ERR_STATUS_INDEX]) || 0;
    if (total > 0 && Number.isFinite(errors)) errorRate = round((Math.max(0, errors) / total) * 100, 1);
  }

  const baseSeries = reqTotal > 0 ? reqArr : fluxArr;
  const last6 = sum(baseSeries.slice(-6));
  const prev6 = sum(baseSeries.slice(-12, -6));
  const trend = prev6 > 0 ? round(((last6 - prev6) / prev6) * 100, 1) : last6 > 0 ? 100 : 0;

  const series = Array.from({ length: hours }, (_, i) => {
    const d = new Date(startMs + i * HOUR);
    return { t: `${pad2(d.getHours())}:00`, req: reqArr[i] || 0 };
  });

  return {
    requests: Math.round(reqTotal),
    fluxGB,
    bandwidthMbps,
    originMbps,
    hitRate,
    errorRate,
    trend,
    spark: baseSeries.map((v) => Math.round(v)),
    series,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function fetchOne(input: SiteMetricsInput, config: Record<string, any>): Promise<SiteMetrics | null> {
  const catalog = getCatalog(input.route);
  if (!catalog || !hasCdnStatistics(input.route)) return null;
  const endMs = Math.floor((Date.now() - catalog.delayMinutes * 60_000) / HOUR) * HOUR;
  const startMs = endMs - 24 * HOUR;
  const cacheKey = `${input.id}|${input.domains.map((d) => d.name).sort().join(',')}|${endMs}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;

  const domains: StatisticsDomain[] = input.domains.map((d) => ({
    name: d.name,
    route: input.route,
    zoneId: d.zoneId || null,
    serviceArea: d.serviceArea || null,
  }));
  let data: SiteMetrics | null = null;
  try {
    const res = await withTimeout(
      withAccountLimit('cdn:' + input.accountId, () =>
        queryByRoute(input.route, config, domains, new Date(startMs), new Date(endMs), 'All'),
      ),
      8000,
    );
    data = buildSiteMetrics(input.route, res, startMs, endMs);
  } catch {
    data = null;
  }
  if (cache.size >= MAX_ENTRIES && !cache.has(cacheKey)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(cacheKey, { at: Date.now(), data });
  return data;
}

/**
 * 为站点批量加载近 24 小时指标。
 * 只对管理员、且账户为共享账户时实时查询：普通用户看站点聚合会受域名授权限制，
 * 但站点级云统计是整个 zone 的总量，交给统计页的缓存口径处理，避免越权看到未授权域名流量。
 */
export async function loadSiteMetrics(inputs: SiteMetricsInput[], user: any): Promise<Map<string, SiteMetrics>> {
  const out = new Map<string, SiteMetrics>();
  const isAdmin = Number(user?.level || 0) >= 2 || Number(user?.is_super) === 1;
  if (!isAdmin || !inputs.length) return out;

  const aids = [...new Set(inputs.map((i) => Number(i.accountId)).filter((n) => n > 0))];
  if (!aids.length) return out;
  let accts: any[] = [];
  try {
    accts = await query(
      `SELECT id, visibility, config FROM ${table('cdn_account')} WHERE id IN (${aids.map(() => '?').join(',')})`,
      aids,
    );
  } catch {
    return out;
  }
  const cfgByAid = new Map<number, Record<string, any>>();
  for (const a of accts || []) {
    // 私有账户的统计不在站点维度展开（与统计页口径一致，避免把私有账户数据混进公共视图）
    if (a.visibility === 'private') continue;
    const safe = readConfigSafe(a.config);
    if (safe.configError) continue;
    cfgByAid.set(Number(a.id), safe.config);
  }

  const jobs = inputs.filter((i) => cfgByAid.has(Number(i.accountId)) && i.domains.length);
  const results = await runPool(
    jobs.map((input) => () => fetchOne(input, cfgByAid.get(Number(input.accountId))!).then((data) => ({ id: input.id, data }))),
    4,
  );
  for (const r of results) if (r?.data) out.set(r.id, r.data);
  return out;
}
