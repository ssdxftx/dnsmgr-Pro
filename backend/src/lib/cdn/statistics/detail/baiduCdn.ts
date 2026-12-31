import { BaiduCloud } from '../../../clients/BaiduCloud.js';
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

const PERIOD: Record<string, number> = { '5min': 300, hour: 3600, day: 86400 };
const STATUS_CLASSES = ['2xx', '3xx', '4xx', '5xx'] as const;

async function fetchDetails(
  client: BaiduCloud,
  domains: string[],
  ctx: DetailContext,
  metric: string,
): Promise<any[]> {
  const out: any[] = [];
  const bodyBase = {
    metric,
    startTime: ctx.timeline.start.toISOString(),
    endTime: ctx.timeline.end.toISOString(),
    period: PERIOD[ctx.timeline.interval] || 300,
    key_type: 0,
    groupBy: 'key',
  };
  for (let i = 0; i < domains.length; i += 50) {
    const resp = await client.request('POST', '/v2/stat/query', null, {
      ...bodyBase,
      key: domains.slice(i, i + 50),
    });
    const details = Array.isArray(resp?.details) ? resp.details : [];
    out.push(...details);
  }
  return out;
}

/** 按时间戳汇总（跨域名求和 / 求均值） */
function aggregateByTs(details: any[], field: string, mode: 'sum' | 'avg'): TimePoint[] {
  const sums = new Map<number, number>();
  const counts = new Map<number, number>();
  for (const d of details || []) {
    const ts = Date.parse(String(d?.timestamp || ''));
    const raw = Number(d?.[field]);
    if (!Number.isFinite(ts) || !Number.isFinite(raw)) continue;
    sums.set(ts, (sums.get(ts) || 0) + raw);
    counts.set(ts, (counts.get(ts) || 0) + 1);
  }
  const points: TimePoint[] = [];
  for (const [ts, sum] of sums) {
    points.push({ ts, value: mode === 'avg' ? sum / (counts.get(ts) || 1) : sum });
  }
  return points;
}

function statusPoints(details: any[]): Record<string, TimePoint[]> {
  const buckets = new Map<number, number[]>();
  for (const d of details || []) {
    const ts = Date.parse(String(d?.timestamp || ''));
    if (!Number.isFinite(ts)) continue;
    let row = buckets.get(ts);
    if (!row) {
      row = [0, 0, 0, 0];
      buckets.set(ts, row);
    }
    for (const c of Array.isArray(d?.counters) ? d.counters : []) {
      const code = Number(c?.name);
      const count = Number(c?.count);
      if (!Number.isFinite(code) || !Number.isFinite(count)) continue;
      const idx = Math.floor(code / 100) - 2;
      if (idx >= 0 && idx < 4) row[idx] += count;
    }
  }
  const out: Record<string, TimePoint[]> = {};
  STATUS_CLASSES.forEach((cls, i) => {
    out[cls] = [...buckets.entries()].map(([ts, row]) => ({ ts, value: row[i] }));
  });
  return out;
}

export async function fetchBaiduCdnDetail(catalog: ProviderCatalog, ctx: DetailContext): Promise<DetailPart> {
  const client = new BaiduCloud(ctx.config.AccessKeyId, ctx.config.SecretAccessKey, 'cdn.baidubce.com');
  const { timeline } = ctx;
  const len = timeline.labels.length;
  const domains = ctx.domains.map((d) => d.name).filter(Boolean);
  const errors: string[] = [];
  let requests = 0;

  const defs = catalog.metrics.filter((m) => isBasicWanted(ctx.groups, m));
  const want = (key: string) => defs.some((m) => m.key === key);

  const seriesMap = new Map<string, (number | null)[]>();
  const domainTotals = new Map<string, number>();

  async function runMetric(metric: string, apply: (details: any[]) => void): Promise<void> {
    if (!domains.length) return;
    requests++;
    try {
      const details = await fetchDetails(client, domains, ctx, metric);
      apply(details);
    } catch (e: any) {
      errors.push(`${metric}: ${e?.message || e}`);
    }
  }

  // 流量 / 带宽
  if (want('flux') || want('bw') || catalog.breakdowns.some((b) => b.key === 'domain')) {
    await runMetric('flow', (details) => {
      if (want('flux')) {
        seriesMap.set('flux', alignByTimestamp(aggregateByTs(details, 'flow', 'sum'), timeline, 'sum'));
      }
      if (want('bw')) {
        seriesMap.set('bw', alignByTimestamp(aggregateByTs(details, 'bps', 'sum'), timeline, 'sum'));
      }
      for (const d of details) {
        const key = String(d?.key || '');
        const value = Number(d?.flow);
        if (!key || !Number.isFinite(value)) continue;
        domainTotals.set(key, (domainTotals.get(key) || 0) + value);
      }
    });
  }

  // 回源流量 / 回源带宽
  if (want('bs_flux') || want('origin_bw')) {
    await runMetric('src_flow', (details) => {
      if (want('bs_flux')) {
        seriesMap.set('bs_flux', alignByTimestamp(aggregateByTs(details, 'flow', 'sum'), timeline, 'sum'));
      }
      if (want('origin_bw')) {
        seriesMap.set('origin_bw', alignByTimestamp(aggregateByTs(details, 'bps', 'sum'), timeline, 'sum'));
      }
    });
  }

  // 请求数
  if (want('req')) {
    await runMetric('pv', (details) => {
      seriesMap.set('req', alignByTimestamp(aggregateByTs(details, 'pv', 'sum'), timeline, 'sum'));
    });
  }

  // 回源请求数
  if (want('origin_req')) {
    await runMetric('pv_src', (details) => {
      seriesMap.set('origin_req', alignByTimestamp(aggregateByTs(details, 'pv', 'sum'), timeline, 'sum'));
    });
  }

  // 字节命中率（百度返回 0~1 的比例，统一换算为百分比）
  if (want('hit_rate')) {
    await runMetric('real_hit', (details) => {
      const pts = aggregateByTs(details, 'hitrate', 'avg').map((p) => ({
        ts: p.ts,
        value: p.value <= 1 ? p.value * 100 : p.value,
      }));
      seriesMap.set('hit_rate', alignByTimestamp(pts, timeline, 'avg'));
    });
  }

  // 边缘状态码
  if (STATUS_CLASSES.some((c) => want(`sc_${c}`))) {
    await runMetric('httpcode', (details) => {
      const grouped = statusPoints(details);
      for (const cls of STATUS_CLASSES) {
        if (want(`sc_${cls}`)) seriesMap.set(`sc_${cls}`, alignByTimestamp(grouped[cls], timeline, 'sum'));
      }
    });
  }

  // 回源状态码
  if (STATUS_CLASSES.some((c) => want(`origin_sc_${c}`))) {
    await runMetric('src_httpcode', (details) => {
      const grouped = statusPoints(details);
      for (const cls of STATUS_CLASSES) {
        if (want(`origin_sc_${cls}`)) seriesMap.set(`origin_sc_${cls}`, alignByTimestamp(grouped[cls], timeline, 'sum'));
      }
    });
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
  if (domainTotals.size) {
    const def = catalog.breakdowns.find((b) => b.key === 'domain');
    if (def) breakdowns.push(toBreakdown(def, domainTotals, def.limit || 10));
  }
  return { series, breakdowns, errors, requests };
}
