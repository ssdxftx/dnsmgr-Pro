import type { CdnStatisticsResult, StatisticsDomain } from './types.js';
import { getCatalog } from './catalog/index.js';
import { fetchDetail } from './detail/index.js';
import { buildTimeline } from './detail/shared.js';
import type { MetricGroup } from './catalog/types.js';

function sumOf(arr: number[]): number {
  let total = 0;
  for (const v of arr) total += v || 0;
  return total;
}
function maxOf(arr: number[]): number {
  let peak = 0;
  for (const v of arr) peak = Math.max(peak, v || 0);
  return peak;
}

/**
 * 新统计体系（catalog + detail fetcher）到旧在线统计结构（CdnStatisticsResult）的适配层。
 * 新接入服务商只需要实现 detail fetcher 与 catalog，统计缓存与旧版统计接口即可复用同一份取数逻辑。
 */
export async function statisticsFromDetail(
  route: string,
  config: Record<string, any>,
  domains: StatisticsDomain[],
  start: Date,
  end: Date,
  type: string,
): Promise<CdnStatisticsResult> {
  const catalog = getCatalog(route);
  if (!catalog) return { labels: [] };
  const timeline = buildTimeline(start, end);
  const len = timeline.labels.length;

  let groups: MetricGroup[];
  if (type === 'Resource') groups = ['traffic', 'bandwidth', 'origin'];
  // Visits 需同时取 traffic（仅给命中率时还原命中流量）与 origin（回源请求 bs_num）
  else if (type === 'Visits') groups = ['request', 'cache', 'traffic', 'origin'];
  else if (type === 'HttpCodeStatus') groups = ['status'];
  else groups = catalog.groups.filter((g) => g !== 'overview');

  const part = await fetchDetail(catalog, {
    config,
    domains,
    timeline,
    groups: new Set<MetricGroup>(groups),
    filters: {},
    top: [],
  });
  if (part.errors.length && !part.series.length) {
    throw new Error(part.errors[0]);
  }
  const map = new Map(part.series.map((s) => [s.key, s.values]));
  const pick = (key: string, fill = 0): number[] => {
    const v = map.get(key);
    return v ? v.map((x) => (x == null ? fill : x)) : new Array<number>(len).fill(fill);
  };
  const hasKey = (key: string): boolean => map.has(key);
  const pickFirst = (...keys: string[]): number[] | null => {
    for (const key of keys) if (hasKey(key)) return pick(key);
    return null;
  };
  const result: CdnStatisticsResult = { labels: timeline.labels };

  if (type === 'Resource' || type === 'All') {
    const bw = pick('bw');
    const bsBw = pick('origin_bw');
    const flux = pick('flux');
    const bsFlux = pickFirst('bs_flux', 'origin_flux') ?? new Array<number>(len).fill(0);
    result.resource = {
      resource_detail: { bw, bs_bw: bsBw, flux, bs_flux: bsFlux },
      resource_summary: { bw: maxOf(bw), bs_bw: maxOf(bsBw), flux: sumOf(flux), bs_flux: sumOf(bsFlux) },
    };
  }
  if (type === 'Visits' || type === 'All') {
    const req = pickFirst('req', 'pv', 'request') ?? new Array<number>(len).fill(0);
    const hitRateArr = hasKey('hit_rate') ? pick('hit_rate') : null;
    let hitFluxArr = pickFirst('hit_flux');
    if (!hitFluxArr && hitRateArr) {
      // 服务商只直接给命中率时，用 流量 × 命中率 还原命中流量，供旧统计链路计算命中率
      const fluxArr = pick('flux');
      hitFluxArr = hitRateArr.map((r, i) => ((r == null ? 0 : r) * (fluxArr[i] || 0)) / 100);
    }
    const hitFlux = hitFluxArr ?? new Array<number>(len).fill(0);
    const hitNum = pickFirst('hit_num', 'hit_req') ?? new Array<number>(len).fill(0);
    const bsNum = pickFirst('bs_num', 'origin_req') ?? new Array<number>(len).fill(0);
    result.visits = {
      visits_detail: { req_num: req, hit_flux: hitFlux, hit_num: hitNum, bs_num: bsNum },
      visits_summary: { req_num: sumOf(req), hit_flux: sumOf(hitFlux), hit_num: sumOf(hitNum), bs_num: sumOf(bsNum) },
    };
  }
  if (type === 'HttpCodeStatus' || type === 'All') {
    const statusDetail = ['2xx', '3xx', '4xx', '5xx'].map((c) => pick(`sc_${c}`));
    const bsDetail = ['2xx', '3xx', '4xx', '5xx'].map((c) => pick(`origin_sc_${c}`));
    result.status = {
      status_detail: statusDetail,
      status_summary: statusDetail.map((arr) => sumOf(arr)),
      bs_status_detail: bsDetail,
      bs_status_summary: bsDetail.map((arr) => sumOf(arr)),
    };
  }
  return result;
}
