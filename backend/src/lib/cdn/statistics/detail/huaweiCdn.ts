import { HuaweiCloud } from '../../../clients/HuaweiCloud.js';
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

function intervalSec(interval: string): number {
  if (interval === 'day') return 86400;
  if (interval === 'hour') return 3600;
  return 300;
}

/** 域名 service_area → 华为统计接口的 service_area 取值（境外域名必须查境外区域，否则全为 0） */
function toHuaweiAreas(serviceArea?: string | null): string[] {
  if (serviceArea === 'overseas' || serviceArea === 'outside_mainland_china') return ['outside_mainland_china'];
  if (serviceArea === 'global') return ['mainland_china', 'outside_mainland_china'];
  return ['mainland_china'];
}

export async function fetchHuaweiCdnDetail(catalog: ProviderCatalog, ctx: DetailContext): Promise<DetailPart> {
  const client = new HuaweiCloud(ctx.config.AccessKeyId, ctx.config.SecretAccessKey, 'cdn.myhuaweicloud.com');
  const { timeline } = ctx;
  const len = timeline.labels.length;
  const step = intervalSec(timeline.interval);
  const errors: string[] = [];
  let requests = 0;

  const defs = catalog.metrics.filter((m) => isBasicWanted(ctx.groups, m));
  const want = (key: string) => defs.some((m) => m.key === key);

  // 统一指标：Huawei stat_type → 输出 key
  const jobs: Array<{ key: string; statType: string; agg: 'sum' | 'max' }> = [];
  if (want('flux')) jobs.push({ key: 'flux', statType: 'flux', agg: 'sum' });
  if (want('bw')) jobs.push({ key: 'bw', statType: 'bw', agg: 'max' });
  if (want('bs_flux')) jobs.push({ key: 'bs_flux', statType: 'bs_flux', agg: 'sum' });
  if (want('origin_bw')) jobs.push({ key: 'origin_bw', statType: 'bs_bw', agg: 'max' });
  if (want('req')) jobs.push({ key: 'req', statType: 'req_num', agg: 'sum' });
  if (want('hit_flux')) jobs.push({ key: 'hit_flux', statType: 'hit_flux', agg: 'sum' });
  if (want('hit_num')) jobs.push({ key: 'hit_num', statType: 'hit_num', agg: 'sum' });
  if (want('bs_num')) jobs.push({ key: 'bs_num', statType: 'bs_num', agg: 'sum' });
  for (const code of ['2xx', '3xx', '4xx', '5xx']) {
    if (want(`sc_${code}`)) jobs.push({ key: `sc_${code}`, statType: `http_code_${code}`, agg: 'sum' });
  }

  const collected = new Map<string, (number | null)[]>();
  const domainTotals = new Map<string, number>();

  async function statOf(domain: string, statType: string, serviceArea?: string | null): Promise<TimePoint[]> {
    const areas = toHuaweiAreas(serviceArea);
    const acc = new Map<number, number>();
    let any = false;
    for (const area of areas) {
      requests++;
      const resp = await client.request('GET', '/v1.0/cdn/statistics/domain-stats', {
        action: 'detail',
        service_area: area,
        start_time: timeline.start.getTime(),
        end_time: timeline.end.getTime(),
        domain_name: domain,
        stat_type: statType,
        interval: step,
      });
      const result = resp?.result;
      let list: any = Array.isArray(result) ? result : result?.[statType];
      // 状态码指标：result 下是「具体状态码 → 数组」对象（如 {"503":[...]}），按首位数字归并到 2xx/3xx/4xx/5xx
      if (!Array.isArray(list) && statType.startsWith('http_code_') && result && typeof result === 'object') {
        const digit = statType.match(/http_code_(\d)/)?.[1];
        if (digit) {
          const merged: number[] = [];
          for (const [code, arr] of Object.entries(result)) {
            if (!String(code).startsWith(digit) || !Array.isArray(arr)) continue;
            for (let i = 0; i < arr.length; i++) merged[i] = (merged[i] || 0) + (Number((arr as any[])[i]) || 0);
          }
          list = merged;
        }
      }
      if (!Array.isArray(list)) continue;
      any = true;
      list.forEach((v: any, i: number) => {
        const ts = timeline.start.getTime() + i * step * 1000;
        acc.set(ts, (acc.get(ts) || 0) + (Number(v) || 0));
      });
    }
    if (!any) return [];
    return [...acc.entries()].map(([ts, value]) => ({ ts, value })).sort((a, b) => a.ts - b.ts);
  }

  await runPool(
    ctx.domains.flatMap((d) =>
      jobs.map((job) => async () => {
        try {
          const pts = await statOf(d.name, job.statType, d.serviceArea);
          if (!pts.length) return;
          const values = alignByTimestamp(pts, timeline, job.agg);
          const prev = collected.get(job.key);
          const merged = prev ? combineSeries([prev, values], job.agg, len) : values;
          collected.set(job.key, merged);
          if (job.key === 'flux') {
            const total = values.reduce<number>((a, v) => a + (v || 0), 0);
            domainTotals.set(d.name, (domainTotals.get(d.name) || 0) + total);
          }
        } catch (e: any) {
          errors.push(`${d.name} ${job.statType}: ${e?.message || e}`);
        }
      }),
    ),
    4,
  );

  // 派生命中率：命中流量 / 流量（百分比，按流量加权天然成立）
  const flux = collected.get('flux');
  const hitFlux = collected.get('hit_flux');
  if (want('hit_rate') && flux) {
    const arr = new Array<number | null>(len).fill(null);
    for (let i = 0; i < len; i++) {
      const total = flux[i];
      const hit = hitFlux ? hitFlux[i] : null;
      if (total != null && total > 0) arr[i] = hit != null ? Math.round((hit / total) * 1000) / 10 : 0;
    }
    collected.set('hit_rate', arr);
  }

  const series: MetricSeries[] = [];
  for (const def of defs) {
    const values = collected.get(def.key);
    if (!values) continue;
    const summary = def.agg === 'rate' ? aggregate(values, 'avg') : def.agg === 'max' ? aggregate(values, 'max') : aggregate(values, def.agg);
    const weight = def.agg === 'rate' ? aggregate(flux || [], 'sum') ?? 0 : undefined;
    series.push({ ...makeSeries(def, values, summary), ...(weight === undefined ? {} : { weight }) });
  }
  const breakdowns: BreakdownItem[] = [];
  if (domainTotals.size) {
    const def = catalog.breakdowns.find((b) => b.key === 'domain');
    if (def) breakdowns.push(toBreakdown(def, domainTotals, def.limit || 10));
  }
  return { series, breakdowns, errors, requests };
}
