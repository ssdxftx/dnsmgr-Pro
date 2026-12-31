import { Qiniu } from '../../../clients/Qiniu.js';
import type { ProviderCatalog } from '../catalog/types.js';
import type { BreakdownItem, MetricSeries } from '../catalog/result.js';
import {
  aggregate,
  alignByTimestamp,
  isBasicWanted,
  makeSeries,
  type TimePoint,
} from './shared.js';
import type { DetailContext, DetailPart } from './tencentEdgeOne.js';

const BJ = 8 * 3600_000;
const STATUS_CLASSES = ['2xx', '3xx', '4xx', '5xx'] as const;

function bjDate(ms: number): string {
  return new Date(ms + BJ).toISOString().slice(0, 10);
}

/** 把查询区间按北京日期切成不超过 maxDays 天的若干段（上游限制 30/31 天） */
function timeSlices(start: Date, end: Date, maxDays: number): Array<[string, string]> {
  const dayStart = Math.floor((start.getTime() + BJ) / 86_400_000) * 86_400_000 - BJ;
  const dayEnd = Math.floor((end.getTime() + BJ) / 86_400_000) * 86_400_000 - BJ;
  const dates: string[] = [];
  for (let t = dayStart; t <= dayEnd; t += 86_400_000) dates.push(bjDate(t));
  if (!dates.length) dates.push(bjDate(end.getTime()));
  const out: Array<[string, string]> = [];
  for (let i = 0; i < dates.length; i += maxDays) {
    out.push([dates[i], dates[Math.min(i + maxDays - 1, dates.length - 1)]]);
  }
  return out;
}

/** 解析七牛时间点：yyyy-MM-dd HH:mm:ss / yyyy-MM-dd-HH-mm / yyyy-MM-dd-HH / yyyy-MM-dd（均按北京时间） */
function parsePoint(raw: string): number {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[- ](\d{2})(?:[-:](\d{2}))?)?/);
  if (!m) return NaN;
  const hh = m[4] || '00';
  const mm = m[5] || '00';
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${hh}:${mm}:00+08:00`);
}

async function usageSeries(
  client: Qiniu,
  path: string,
  domains: string[],
  slices: Array<[string, string]>,
  granularity: string,
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  for (let i = 0; i < domains.length; i += 50) {
    const chunk = domains.slice(i, i + 50).join(';');
    for (const [startDate, endDate] of slices) {
      const resp = await client.request('POST', path, null, { domains: chunk, startDate, endDate, granularity });
      const times: string[] = Array.isArray(resp?.time) ? resp.time : [];
      const ts = times.map(parsePoint);
      const data = resp?.data && typeof resp.data === 'object' ? resp.data : {};
      for (const item of Object.values(data) as any[]) {
        const cn = Array.isArray(item?.china) ? item.china : [];
        const os = Array.isArray(item?.oversea) ? item.oversea : [];
        for (let j = 0; j < ts.length; j++) {
          if (!Number.isFinite(ts[j])) continue;
          const value = (Number(cn[j]) || 0) + (Number(os[j]) || 0);
          out.set(ts[j], (out.get(ts[j]) || 0) + value);
        }
      }
    }
  }
  return out;
}

async function analyticsCalls(
  client: Qiniu,
  path: string,
  domains: string[],
  slices: Array<[string, string]>,
  freq: string,
  extra: Record<string, any> = {},
): Promise<any[]> {
  const list: any[] = [];
  for (let i = 0; i < domains.length; i += 100) {
    const chunk = domains.slice(i, i + 100);
    for (const [startDate, endDate] of slices) {
      const resp = await client.request('POST', path, null, {
        domains: chunk,
        startDate,
        endDate,
        freq,
        region: 'global',
        ...extra,
      });
      list.push(resp?.data ?? resp ?? {});
    }
  }
  return list;
}

const toPoints = (map: Map<number, number>): TimePoint[] => [...map.entries()].map(([ts, value]) => ({ ts, value }));

export async function fetchQiniuCdnDetail(catalog: ProviderCatalog, ctx: DetailContext): Promise<DetailPart> {
  const client = new Qiniu(ctx.config.AccessKey, ctx.config.SecretKey, 'fusion.qiniuapi.com', 'qbox');
  const { timeline } = ctx;
  const domains = ctx.domains.map((d) => d.name).filter(Boolean);
  const errors: string[] = [];
  let requests = 0;

  const defs = catalog.metrics.filter((m) => isBasicWanted(ctx.groups, m));
  const want = (key: string) => defs.some((m) => m.key === key);
  const seriesMap = new Map<string, (number | null)[]>();

  // 用量统计（监控带宽 / 流量）：粒度 5min/hour/day，日期跨度 ≤31 天
  const usageGran = timeline.interval === '5min' ? '5min' : timeline.interval === 'hour' ? 'hour' : 'day';
  const usageSlices = timeSlices(timeline.start, timeline.end, 30);
  // 运营统计：freq 必须带数字前缀（5min / 1hour / 1day），跨度 ≤30 天
  const freq = timeline.interval === '5min' ? '5min' : timeline.interval === 'hour' ? '1hour' : '1day';
  const analyticsSlices = timeSlices(timeline.start, timeline.end, 30);

  if (domains.length) {
    if (want('flux')) {
      requests++;
      try {
        const map = await usageSeries(client, '/v2/tune/monitoring/flow', domains, usageSlices, usageGran);
        seriesMap.set('flux', alignByTimestamp(toPoints(map), timeline, 'sum'));
      } catch (e: any) {
        errors.push(`flux: ${e?.message || e}`);
      }
    }
    if (want('bw')) {
      requests++;
      try {
        const map = await usageSeries(client, '/v2/tune/monitoring/bandwidth', domains, usageSlices, usageGran);
        seriesMap.set('bw', alignByTimestamp(toPoints(map), timeline, 'sum'));
      } catch (e: any) {
        errors.push(`bw: ${e?.message || e}`);
      }
    }
    if (want('req')) {
      requests++;
      try {
        const calls = await analyticsCalls(client, '/v2/tune/loganalyze/reqcount', domains, analyticsSlices, freq);
        const map = new Map<number, number>();
        for (const data of calls) {
          const pts: number[] = Array.isArray(data?.points) ? data.points.map(parsePoint) : [];
          const values: any[] = Array.isArray(data?.reqCount) ? data.reqCount : [];
          for (let i = 0; i < pts.length; i++) {
            if (!Number.isFinite(pts[i])) continue;
            map.set(pts[i], (map.get(pts[i]) || 0) + (Number(values[i]) || 0));
          }
        }
        seriesMap.set('req', alignByTimestamp(toPoints(map), timeline, 'sum'));
      } catch (e: any) {
        errors.push(`req: ${e?.message || e}`);
      }
    }
    if (want('hit_rate') || want('hit_flux')) {
      requests++;
      try {
        const calls = await analyticsCalls(client, '/v2/tune/loganalyze/hitmiss', domains, analyticsSlices, freq);
        const hit = new Map<number, number>();
        const miss = new Map<number, number>();
        for (const data of calls) {
          const pts: number[] = Array.isArray(data?.points) ? data.points.map(parsePoint) : [];
          const h: any[] = Array.isArray(data?.trafficHit) ? data.trafficHit : [];
          const m: any[] = Array.isArray(data?.trafficMiss) ? data.trafficMiss : [];
          for (let i = 0; i < pts.length; i++) {
            if (!Number.isFinite(pts[i])) continue;
            hit.set(pts[i], (hit.get(pts[i]) || 0) + (Number(h[i]) || 0));
            miss.set(pts[i], (miss.get(pts[i]) || 0) + (Number(m[i]) || 0));
          }
        }
        if (want('hit_flux')) {
          seriesMap.set('hit_flux', alignByTimestamp(toPoints(hit), timeline, 'sum'));
        }
        if (want('hit_rate')) {
          const rate: TimePoint[] = [];
          for (const [ts, h] of hit) {
            const total = h + (miss.get(ts) || 0);
            if (total > 0) rate.push({ ts, value: (h / total) * 100 });
          }
          seriesMap.set('hit_rate', alignByTimestamp(rate, timeline, 'avg'));
        }
      } catch (e: any) {
        errors.push(`hit_rate: ${e?.message || e}`);
      }
    }
    if (STATUS_CLASSES.some((c) => want(`sc_${c}`))) {
      requests++;
      try {
        // 七牛运营统计要求 traffic/bandwidth/statuscode 额外传 region + isp
        const calls = await analyticsCalls(client, '/v2/tune/loganalyze/statuscode', domains, analyticsSlices, freq, { isp: 'all' });
        const sums: Record<string, Map<number, number>> = {
          '2xx': new Map(),
          '3xx': new Map(),
          '4xx': new Map(),
          '5xx': new Map(),
        };
        for (const data of calls) {
          const pts: number[] = Array.isArray(data?.points) ? data.points.map(parsePoint) : [];
          const codes = data?.codes && typeof data.codes === 'object' ? data.codes : {};
          for (const [code, values] of Object.entries(codes)) {
            const cls = `${String(code).charAt(0)}xx`;
            const bucket = sums[cls];
            if (!bucket || !Array.isArray(values)) continue;
            for (let i = 0; i < pts.length; i++) {
              if (!Number.isFinite(pts[i])) continue;
              bucket.set(pts[i], (bucket.get(pts[i]) || 0) + (Number((values as any[])[i]) || 0));
            }
          }
        }
        for (const cls of STATUS_CLASSES) {
          if (!want(`sc_${cls}`)) continue;
          seriesMap.set(`sc_${cls}`, alignByTimestamp(toPoints(sums[cls]), timeline, 'sum'));
        }
      } catch (e: any) {
        errors.push(`statuscode: ${e?.message || e}`);
      }
    }
  }

  const flux = seriesMap.get('flux');
  const series: MetricSeries[] = [];
  for (const def of defs) {
    const values = seriesMap.get(def.key);
    if (!values) continue;
    const summary = aggregate(values, def.agg === 'rate' ? 'avg' : def.agg);
    const weight = def.agg === 'rate' ? aggregate(flux || [], 'sum') ?? 0 : undefined;
    series.push({
      ...makeSeries(def, values, summary),
      ...(weight === undefined ? {} : { weight }),
    });
  }
  const breakdowns: BreakdownItem[] = [];
  return { series, breakdowns, errors, requests };
}
