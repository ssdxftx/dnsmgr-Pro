import { Kingsoft } from '../../../clients/Kingsoft.js';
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

const GRAN: Record<string, string> = { '5min': '5', hour: '60', day: '1440' };

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 金山云统计时间格式：北京时间 YYYY-MM-DDThh:mm+0800 */
function ksTime(ms: number): string {
  const d = new Date(ms + 8 * 3600_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}+0800`;
}

function parseKsTime(raw: string): number {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?([+-]\d{2}):?(\d{2})?/);
  if (m) {
    return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}${m[7]}:${m[8] || '00'}`);
  }
  return Date.parse(s);
}

function pick(obj: any, ...keys: string[]): any {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return undefined;
}

interface KsDomainInfo {
  id: string;
  cdnType: string;
}

async function resolveDomains(client: Kingsoft, names: string[]): Promise<Map<string, KsDomainInfo>> {
  const wanted = new Set(names);
  const out = new Map<string, KsDomainInfo>();
  for (let page = 1; page <= 20; page++) {
    const data = await client.get('GetCdnDomains', '2019-06-01', '/2019-06-01/domain/GetCdnDomains', {
      PageSize: '100',
      PageNumber: String(page),
    });
    const list = pick(data, 'Domains', 'domains', 'DomainList', 'domainList') || [];
    if (!Array.isArray(list) || !list.length) break;
    for (const item of list) {
      const name = String(pick(item, 'DomainName', 'domainName') || '');
      const id = String(pick(item, 'DomainId', 'domainId') || '');
      if (!name || !id || !wanted.has(name)) continue;
      const cdnType = String(pick(item, 'CdnType', 'cdnType') || 'page').toLowerCase();
      out.set(name, { id, cdnType });
    }
    if (out.size >= wanted.size) break;
    const total = Number(pick(data, 'TotalCount', 'totalCount') || 0);
    if (list.length < 100 || (total > 0 && page * 100 >= total)) break;
  }
  return out;
}

export async function fetchKingsoftCdnDetail(catalog: ProviderCatalog, ctx: DetailContext): Promise<DetailPart> {
  const client = new Kingsoft(
    ctx.config.AccessKey,
    ctx.config.SecretKey,
    ctx.config.Region || 'cn-beijing-6',
    'cdn.api.ksyun.com',
  );
  const { timeline } = ctx;
  const domains = ctx.domains.map((d) => d.name).filter(Boolean);
  const errors: string[] = [];
  let requests = 0;

  const defs = catalog.metrics.filter((m) => isBasicWanted(ctx.groups, m));
  const want = (key: string) => defs.some((m) => m.key === key);
  const seriesMap = new Map<string, (number | null)[]>();
  const urlTotals = new Map<string, number>();

  if (!domains.length) return { series: [], breakdowns: [], errors, requests };

  let infos: Map<string, KsDomainInfo>;
  try {
    infos = await resolveDomains(client, domains);
  } catch (e: any) {
    errors.push(`GetCdnDomains: ${e?.message || e}`);
    return { series: [], breakdowns: [], errors, requests };
  }
  if (!infos.size) {
    errors.push('未查询到域名 ID，无法获取统计');
    return { series: [], breakdowns: [], errors, requests };
  }

  // 统计接口按产品类型（CdnType）查询：按 CdnType 分组，每组内 DomainIds 逗号拼接
  const groups = new Map<string, string[]>();
  const groupNames = new Map<string, string[]>();
  for (const [name, info] of infos) {
    const list = groups.get(info.cdnType) || [];
    list.push(info.id);
    groups.set(info.cdnType, list);
    const names = groupNames.get(info.cdnType) || [];
    names.push(name);
    groupNames.set(info.cdnType, names);
  }

  const startTime = ksTime(timeline.start.getTime());
  const endTime = ksTime(timeline.end.getTime());
  const granularity = GRAN[timeline.interval] || '5';

  const fluxMap = new Map<number, number>();
  const bwMap = new Map<number, number>();
  const bsFluxMap = new Map<number, number>();
  const originBwMap = new Map<number, number>();
  const reqMap = new Map<number, number>();
  const originReqMap = new Map<number, number>();

  function accumulate(map: Map<number, number>, datas: any[], field: string): void {
    for (const row of datas || []) {
      const ts = parseKsTime(pick(row, 'Time', 'time'));
      const value = Number(pick(row, field, field.toLowerCase()));
      if (!Number.isFinite(ts) || !Number.isFinite(value)) continue;
      map.set(ts, (map.get(ts) || 0) + value);
    }
  }

  async function callDatas(action: string, path: string, params: Record<string, any>): Promise<any[]> {
    requests++;
    const resp = await client.get(action, '2016-09-01', path, params);
    const datas = pick(resp, 'Datas', 'datas');
    return Array.isArray(datas) ? datas : [];
  }

  for (const [cdnType, ids] of groups) {
    const base = {
      StartTime: startTime,
      EndTime: endTime,
      CdnType: cdnType,
      DomainIds: ids.join(','),
      Granularity: granularity,
      // GetFlowData / GetBandwidthData / GetPvData 的必填参数：0=合并多域名多区域
      ResultType: '0',
    };
    const jobs: Array<() => Promise<void>> = [];
    if (want('flux')) {
      jobs.push(async () => {
        try {
          accumulate(fluxMap, await callDatas('GetFlowData', '/2016-09-01/statistics/GetFlowData', { ...base, DataType: 'edge' }), 'Flow');
        } catch (e: any) {
          errors.push(`GetFlowData: ${e?.message || e}`);
        }
      });
    }
    if (want('bs_flux') || want('hit_rate') || want('flux')) {
      jobs.push(async () => {
        try {
          accumulate(bsFluxMap, await callDatas('GetFlowData', '/2016-09-01/statistics/GetFlowData', { ...base, DataType: 'origin' }), 'Flow');
        } catch (e: any) {
          errors.push(`GetFlowData(origin): ${e?.message || e}`);
        }
      });
    }
    if (want('bw')) {
      jobs.push(async () => {
        try {
          accumulate(bwMap, await callDatas('GetBandwidthData', '/2016-09-01/statistics/GetBandwidthData', { ...base, DataType: 'edge' }), 'Bw');
        } catch (e: any) {
          errors.push(`GetBandwidthData: ${e?.message || e}`);
        }
      });
    }
    if (want('origin_bw')) {
      jobs.push(async () => {
        try {
          accumulate(originBwMap, await callDatas('GetBandwidthData', '/2016-09-01/statistics/GetBandwidthData', { ...base, DataType: 'origin' }), 'Bw');
        } catch (e: any) {
          errors.push(`GetBandwidthData(origin): ${e?.message || e}`);
        }
      });
    }
    if (want('req') || want('origin_req')) {
      jobs.push(async () => {
        try {
          let datas: any[];
          try {
            datas = await callDatas('GetPvData', '/2016-09-01/statistics/GetPvData', { ...base, DataType: 'edge,origin' });
          } catch {
            // 部分账号/版本不接受多 DataType，回退只查边缘（响应里仍带 SrcPv）
            datas = await callDatas('GetPvData', '/2016-09-01/statistics/GetPvData', { ...base, DataType: 'edge' });
          }
          accumulate(reqMap, datas, 'Pv');
          accumulate(originReqMap, datas, 'SrcPv');
        } catch (e: any) {
          errors.push(`GetPvData: ${e?.message || e}`);
        }
      });
    }
    if (catalog.breakdowns.some((b) => b.key === 'url')) {
      jobs.push(async () => {
        try {
          requests++;
          // GetTopUrlData 新版为 2020-06-30，参数为 Domains（域名列表）+ SortBy（按流量排序）
          const resp = await client.get('GetTopUrlData', '2020-06-30', '/2020-06-30/statistics/GetTopUrlData', {
            StartTime: startTime,
            EndTime: endTime,
            CdnType: cdnType,
            Domains: (groupNames.get(cdnType) || []).join(','),
            SortBy: 'flow',
            LimitN: '20',
          });
          const datas = pick(resp, 'Datas', 'datas');
          for (const row of Array.isArray(datas) ? datas : []) {
            const url = String(pick(row, 'Url', 'url') || '');
            const flow = Number(pick(row, 'Flow', 'flow'));
            if (!url || !Number.isFinite(flow)) continue;
            urlTotals.set(url, (urlTotals.get(url) || 0) + flow);
          }
        } catch {
          /* 排行失败不影响主图 */
        }
      });
    }
    await Promise.all(jobs.map((job) => job()));
  }

  const toPoints = (map: Map<number, number>): TimePoint[] => [...map.entries()].map(([ts, value]) => ({ ts, value }));
  if (want('flux') && fluxMap.size) seriesMap.set('flux', alignByTimestamp(toPoints(fluxMap), timeline, 'sum'));
  if (want('bs_flux') && bsFluxMap.size) seriesMap.set('bs_flux', alignByTimestamp(toPoints(bsFluxMap), timeline, 'sum'));
  if (want('bw') && bwMap.size) seriesMap.set('bw', alignByTimestamp(toPoints(bwMap), timeline, 'sum'));
  if (want('origin_bw') && originBwMap.size) seriesMap.set('origin_bw', alignByTimestamp(toPoints(originBwMap), timeline, 'sum'));
  if (want('req') && reqMap.size) seriesMap.set('req', alignByTimestamp(toPoints(reqMap), timeline, 'sum'));
  if (want('origin_req') && originReqMap.size) seriesMap.set('origin_req', alignByTimestamp(toPoints(originReqMap), timeline, 'sum'));

  // 命中率没有时间序列接口：由边缘流量与回源流量逐点派生 (flux - bs_flux) / flux
  if (want('hit_rate') && fluxMap.size && bsFluxMap.size) {
    const rate: TimePoint[] = [];
    for (const [ts, total] of fluxMap) {
      if (total <= 0) continue;
      const origin = bsFluxMap.get(ts) || 0;
      const pct = ((total - origin) / total) * 100;
      rate.push({ ts, value: Math.max(0, Math.min(100, pct)) });
    }
    if (rate.length) seriesMap.set('hit_rate', alignByTimestamp(rate, timeline, 'avg'));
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
  if (urlTotals.size) {
    const def = catalog.breakdowns.find((b) => b.key === 'url');
    if (def) breakdowns.push(toBreakdown(def, urlTotals, def.limit || 10));
  }
  return { series, breakdowns, errors, requests };
}
