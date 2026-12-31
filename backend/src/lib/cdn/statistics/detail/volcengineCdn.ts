import { Volcengine } from '../../../clients/Volcengine.js';
import type { ProviderCatalog } from '../catalog/types.js';
import type { BreakdownItem, MetricSeries } from '../catalog/result.js';
import {
  aggregate,
  alignByTimestamp,
  combineSeries,
  isBasicWanted,
  makeSeries,
  runPool,
  toBreakdown,
  type TimePoint,
} from './shared.js';
import type { DetailContext, DetailPart } from './tencentEdgeOne.js';

const intervalMap: Record<string, string> = { '5min': '5min', hour: 'hour', day: 'day' };

function pointsOf(resp: any, metric: string): TimePoint[] {
  const resources: any[] = Array.isArray(resp?.Resources) ? resp.Resources : [];
  const target = resources.find((r) => r?.Name === 'total') || resources[0];
  const metrics: any[] = Array.isArray(target?.Metrics) ? target.Metrics : [];
  const m = metrics.find((x) => x?.Metric === metric) || metrics[0];
  const values: any[] = Array.isArray(m?.Values) ? m.Values : [];
  return values.map((v: any) => ({ ts: Number(v?.Timestamp) * 1000, value: Number(v?.Value) }));
}

export async function fetchVolcengineCdnDetail(catalog: ProviderCatalog, ctx: DetailContext): Promise<DetailPart> {
  const client = new Volcengine(
    ctx.config.AccessKeyId,
    ctx.config.SecretAccessKey,
    'cdn.volcengineapi.com',
    'cdn',
    '2021-03-01',
    'cn-north-1',
  );
  const { timeline } = ctx;
  const len = timeline.labels.length;
  const interval = intervalMap[timeline.interval] || 'hour';
  const domains = ctx.domains.map((d) => d.name).filter(Boolean);
  const errors: string[] = [];
  let requests = 0;

  const defs = catalog.metrics.filter((m) => isBasicWanted(ctx.groups, m));
  const want = (key: string) => defs.some((m) => m.key === key);

  const seriesMap = new Map<string, (number | null)[]>();
  const domainTotals = new Map<string, number>();

  async function fetchMetric(edge: boolean, metric: string, agg: 'sum' | 'max' = 'sum'): Promise<(number | null)[] | null> {
    const out = new Array<number | null>(len).fill(null);
    let got = false;
    for (let i = 0; i < domains.length; i += 50) {
      const chunk = domains.slice(i, i + 50).join(',');
      requests++;
      try {
        const resp = await client.request('POST', edge ? 'DescribeCdnData' : 'DescribeCdnOriginData', {
          Domain: chunk,
          StartTime: Math.floor(timeline.start.getTime() / 1000),
          EndTime: Math.floor(timeline.end.getTime() / 1000),
          Metric: metric,
          Interval: interval,
        });
        const pts = pointsOf(resp, metric);
        if (!pts.length) continue;
        const values = alignByTimestamp(pts, timeline, agg);
        for (let j = 0; j < len; j++) {
          const v = values[j];
          if (v == null) continue;
          out[j] = agg === 'max' ? Math.max(out[j] ?? 0, v) : (out[j] ?? 0) + v;
        }
        got = true;
      } catch (e: any) {
        errors.push(`${metric}: ${e?.message || e}`);
      }
    }
    return got ? out : null;
  }

  const jobs: Array<{ key: string; edge: boolean; metric: string; agg: 'sum' | 'max' }> = [];
  if (want('flux')) jobs.push({ key: 'flux', edge: true, metric: 'flux', agg: 'sum' });
  if (want('bw')) jobs.push({ key: 'bw', edge: true, metric: 'bandwidth', agg: 'max' });
  if (want('bs_flux')) jobs.push({ key: 'bs_flux', edge: false, metric: 'flux', agg: 'sum' });
  if (want('origin_bw')) jobs.push({ key: 'origin_bw', edge: false, metric: 'bandwidth', agg: 'max' });
  if (want('req')) jobs.push({ key: 'req', edge: true, metric: 'pv', agg: 'sum' });
  if (want('origin_req')) jobs.push({ key: 'origin_req', edge: false, metric: 'pv', agg: 'sum' });
  for (const code of ['2xx', '3xx', '4xx', '5xx']) {
    if (want(`sc_${code}`)) jobs.push({ key: `sc_${code}`, edge: true, metric: `status_${code}`, agg: 'sum' });
    if (want(`origin_sc_${code}`)) jobs.push({ key: `origin_sc_${code}`, edge: false, metric: `status_${code}`, agg: 'sum' });
  }

  await runPool(
    jobs.map((job) => async () => {
      const vals = await fetchMetric(job.edge, job.metric, job.agg);
      if (vals) seriesMap.set(job.key, vals);
    }),
    4,
  );

  // 单域名流量排行：按域名再取一次 flux（仅当有 breakdown 需求时）
  if (catalog.breakdowns.some((b) => b.key === 'domain') && domains.length > 1) {
    await runPool(
      domains.slice(0, 50).map((d) => async () => {
        requests++;
        try {
          const resp = await client.request('POST', 'DescribeCdnData', {
            Domain: d,
            StartTime: Math.floor(timeline.start.getTime() / 1000),
            EndTime: Math.floor(timeline.end.getTime() / 1000),
            Metric: 'flux',
            Interval: interval,
          });
          const pts = pointsOf(resp, 'flux');
          const total = pts.reduce((a, p) => a + (Number.isFinite(p.value) ? p.value : 0), 0);
          if (total > 0) domainTotals.set(d, total);
        } catch {
          /* 排行失败不影响主图 */
        }
      }),
      4,
    );
  }

  const series: MetricSeries[] = [];
  for (const def of defs) {
    const values = seriesMap.get(def.key);
    if (!values) continue;
    series.push(makeSeries(def, values, def.agg === 'max' ? aggregate(values, 'max') : aggregate(values, def.agg)));
  }
  const breakdowns: BreakdownItem[] = [];
  if (domainTotals.size) {
    const def = catalog.breakdowns.find((b) => b.key === 'domain');
    if (def) breakdowns.push(toBreakdown(def, domainTotals, def.limit || 10));
  }
  return { series, breakdowns, errors, requests };
}
