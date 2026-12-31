import { BaiShan } from '../../../clients/BaiShan.js';
import type { ProviderCatalog } from '../catalog/types.js';
import type { BreakdownItem, MetricSeries } from '../catalog/result.js';
import {
  aggregate,
  alignByTimestamp,
  isBasicWanted,
  makeSeries,
  toBreakdown,
  type TimePoint,
} from './shared.js';
import type { DetailContext, DetailPart } from './tencentEdgeOne.js';

const GRAD: Record<string, string> = { '5min': 'minute5', hour: 'hour', day: 'day' };
const STATUS_CLASSES = ['2xx', '3xx', '4xx', '5xx'] as const;

/** 白山时间参数格式：北京时间 YYYY-MM-DD HH:mm */
function bsTime(ms: number): string {
  const d = new Date(ms + 8 * 3600_000);
  const p = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

function timeChunks(startMs: number, endMs: number, maxDays = 30): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const step = maxDays * 86_400_000;
  let cur = startMs;
  while (cur <= endMs) {
    const next = Math.min(endMs, cur + step);
    out.push([bsTime(cur), bsTime(next)]);
    cur = next + 60_000;
  }
  return out;
}

function domainChunks(domains: string[], size = 10): string[] {
  const out: string[] = [];
  for (let i = 0; i < domains.length; i += size) out.push(domains.slice(i, i + size).join(','));
  return out;
}

/** 白山统计返回 [[unix秒, 数值], ...] */
function parsePairs(data: any): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (!Array.isArray(data)) return out;
  for (const row of data) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const ts = Number(row[0]);
    const value = Number(row[1]);
    if (!Number.isFinite(ts) || !Number.isFinite(value)) continue;
    out.push([ts * 1000, value]);
  }
  return out;
}

export async function fetchBaishanCdnDetail(catalog: ProviderCatalog, ctx: DetailContext): Promise<DetailPart> {
  const client = new BaiShan(ctx.config.Token, 'cdn.api.baishan.com');
  const { timeline } = ctx;
  const domains = ctx.domains.map((d) => d.name).filter(Boolean);
  const errors: string[] = [];
  let requests = 0;

  const defs = catalog.metrics.filter((m) => isBasicWanted(ctx.groups, m));
  const want = (key: string) => defs.some((m) => m.key === key);
  const seriesMap = new Map<string, (number | null)[]>();
  const grad = GRAD[timeline.interval] || 'minute5';
  const ranges = timeChunks(timeline.start.getTime(), timeline.end.getTime(), 30);
  const chunks = domainChunks(domains, 10);

  async function fetchPairs(path: string, extra: Record<string, any>): Promise<Map<number, number>> {
    const out = new Map<number, number>();
    for (const chunk of chunks) {
      for (const [start, end] of ranges) {
        requests++;
        const data = await client.request('GET', path, {
          domains: chunk,
          start_time: start,
          end_time: end,
          grad,
          ...extra,
        });
        for (const [ts, value] of parsePairs(data)) {
          out.set(ts, (out.get(ts) || 0) + value);
        }
      }
    }
    return out;
  }

  if (!domains.length) return { series: [], breakdowns: [], errors, requests };

  const toPoints = (map: Map<number, number>): TimePoint[] => [...map.entries()].map(([ts, value]) => ({ ts, value }));

  if (want('flux')) {
    try {
      seriesMap.set('flux', alignByTimestamp(toPoints(await fetchPairs('/v2/stat/bandwidth', { data_type: 'traffic' })), timeline, 'sum'));
    } catch (e: any) {
      errors.push(`flux: ${e?.message || e}`);
    }
  }
  if (want('bw')) {
    try {
      seriesMap.set('bw', alignByTimestamp(toPoints(await fetchPairs('/v2/stat/bandwidth', { data_type: 'bandwidth' })), timeline, 'sum'));
    } catch (e: any) {
      errors.push(`bw: ${e?.message || e}`);
    }
  }
  if (want('req')) {
    try {
      seriesMap.set('req', alignByTimestamp(toPoints(await fetchPairs('/v2/stat/request', {})), timeline, 'sum'));
    } catch (e: any) {
      errors.push(`req: ${e?.message || e}`);
    }
  }
  if (STATUS_CLASSES.some((c) => want(`sc_${c}`))) {
    try {
      const sums: Record<string, Map<number, number>> = {
        '2xx': new Map(),
        '3xx': new Map(),
        '4xx': new Map(),
        '5xx': new Map(),
      };
      for (const chunk of chunks) {
        for (const [start, end] of ranges) {
          requests++;
          const data = await client.request('GET', '/v2/stat/httpcode', {
            domains: chunk,
            start_time: start,
            end_time: end,
            grad,
          });
          if (!Array.isArray(data)) continue;
          for (const row of data) {
            if (!Array.isArray(row) || row.length < 2) continue;
            const ts = Number(row[0]) * 1000;
            const counts = row[1];
            if (!Number.isFinite(ts) || !counts || typeof counts !== 'object') continue;
            for (const [code, count] of Object.entries(counts)) {
              const cls = `${String(code).charAt(0)}xx`;
              const bucket = sums[cls];
              const value = Number(count);
              if (!bucket || !Number.isFinite(value)) continue;
              bucket.set(ts, (bucket.get(ts) || 0) + value);
            }
          }
        }
      }
      for (const cls of STATUS_CLASSES) {
        if (want(`sc_${cls}`)) seriesMap.set(`sc_${cls}`, alignByTimestamp(toPoints(sums[cls]), timeline, 'sum'));
      }
    } catch (e: any) {
      errors.push(`status: ${e?.message || e}`);
    }
  }

  // 分域名流量排行
  const domainTotals = new Map<string, number>();
  if (catalog.breakdowns.some((b) => b.key === 'domain') && chunks.length) {
    for (const chunk of chunks) {
      for (const [start, end] of ranges) {
        requests++;
        try {
          const data = await client.request('GET', '/v2/stat/bandwidth/eachDomain', {
            domains: chunk,
            start_time: start,
            end_time: end,
            grad,
            data_type: 'traffic',
          });
          if (!data || typeof data !== 'object') continue;
          for (const item of Object.values(data) as any[]) {
            const name = String(item?.domain || '');
            if (!name) continue;
            let total = 0;
            for (const [, value] of parsePairs(item?.data)) total += value;
            if (total > 0) domainTotals.set(name, (domainTotals.get(name) || 0) + total);
          }
        } catch {
          /* 排行失败不影响主图 */
        }
      }
    }
  }

  const series: MetricSeries[] = [];
  for (const def of defs) {
    const values = seriesMap.get(def.key);
    if (!values) continue;
    series.push(makeSeries(def, values, aggregate(values, def.agg)));
  }
  const breakdowns: BreakdownItem[] = [];
  if (domainTotals.size) {
    const def = catalog.breakdowns.find((b) => b.key === 'domain');
    if (def) breakdowns.push(toBreakdown(def, domainTotals, def.limit || 10));
  }
  return { series, breakdowns, errors, requests };
}
