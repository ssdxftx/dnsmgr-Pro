import { Cdnetworks } from '../../../clients/Cdnetworks.js';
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
const GRAN: Record<string, string> = { '5min': 'fiveminutes', hour: 'hourly', day: 'daily' };
const REQ_GRAN: Record<string, string> = { '5min': '5m', hour: '1h', day: '1h' };

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 网宿报表时间：yyyy-MM-ddTHH:mm:ss+08:00 */
function wsTime(ms: number): string {
  const d = new Date(ms + BJ);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+08:00`;
}

/** 网宿报表时间点：yyyy-MM-dd HH:mm / yyyy-MM-dd HH / yyyy-MM-dd（北京时间） */
function parseWsPoint(raw: string): number {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2})(?::(\d{2}))?)?/);
  if (!m) return NaN;
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:00+08:00`);
}

function chunksBy(startMs: number, endMs: number, spanMs: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let cur = startMs;
  while (cur <= endMs) {
    const next = Math.min(endMs, cur + spanMs);
    out.push([cur, next]);
    if (next >= endMs) break;
    cur = next + 1000;
  }
  return out;
}

/** 在返回对象里找到时间序列数组（不同报表接口的字段名略有差异） */
function findSeries(resp: any): any[] {
  if (!resp) return [];
  if (Array.isArray(resp)) return resp;
  for (const key of ['bandwidthReportList', 'dataSeries', 'bandwidthReport', 'dataSeriesList', 'hit-dataList']) {
    if (Array.isArray(resp[key])) return resp[key];
  }
  for (const value of Object.values(resp)) {
    if (Array.isArray(value) && value.length && typeof value[0] === 'object' && value[0] && 'timestamp' in (value[0] as any)) {
      return value as any[];
    }
  }
  return [];
}

function seriesValue(item: any): number {
  const raw = item?.bandwidth ?? item?.traffic ?? item?.value ?? item?.data;
  return Number(raw);
}

async function wsCall(client: Cdnetworks, method: string, path: string, body?: Record<string, any> | null): Promise<any> {
  const res = await client.request(method, path, body ?? null);
  let json: any = null;
  try {
    json = res.body ? JSON.parse(res.body) : null;
  } catch {
    json = null;
  }
  if (res.status < 200 || res.status >= 300) {
    const msg = json?.message || json?.errorMessages || json?.error || `http_code=${res.status}`;
    throw new Error(String(msg));
  }
  if (json && json.code !== undefined && Number(json.code) !== 0 && Number(json.code) !== 200) {
    throw new Error(String(json.message || json.error || 'code=' + json.code));
  }
  return json ?? {};
}

export async function fetchWangsuCdnDetail(catalog: ProviderCatalog, ctx: DetailContext): Promise<DetailPart> {
  const client = new Cdnetworks(ctx.config.AccessKey, ctx.config.SecretKey, 'open.chinanetcenter.com');
  const { timeline } = ctx;
  const domains = ctx.domains.map((d) => d.name).filter(Boolean);
  const errors: string[] = [];
  let requests = 0;

  const defs = catalog.metrics.filter((m) => isBasicWanted(ctx.groups, m));
  const want = (key: string) => defs.some((m) => m.key === key);
  const seriesMap = new Map<string, (number | null)[]>();

  if (!domains.length) return { series: [], breakdowns: [], errors, requests };

  const startMs = timeline.start.getTime();
  const endMs = timeline.end.getTime();
  const gran = GRAN[timeline.interval] || 'hourly';
  const slices = chunksBy(startMs, endMs, 31 * 86_400_000 - 1000);
  const body = { 'domain-list': { 'domain-name': domains } };

  async function trafficOrBandwidth(kind: 'traffic' | 'bandwidth'): Promise<TimePoint[]> {
    const out = new Map<number, number>();
    for (const [from, to] of slices) {
      requests++;
      const query =
        kind === 'traffic'
          ? `dateFrom=${encodeURIComponent(wsTime(from))}&dateTo=${encodeURIComponent(wsTime(to))}&granularity=${gran}`
          : `dateFrom=${encodeURIComponent(wsTime(from))}&dateTo=${encodeURIComponent(wsTime(to))}&type=${gran}`;
      const path = kind === 'traffic' ? `/api/report/domaintraffic?${query}` : `/api/report/domainbandwidth?${query}`;
      const resp = await wsCall(client, 'POST', path, body);
      for (const item of findSeries(resp)) {
        const ts = parseWsPoint(item?.timestamp);
        const value = seriesValue(item);
        if (!Number.isFinite(ts) || !Number.isFinite(value)) continue;
        // 网宿报表单位：带宽 Mbps，流量 MB
        const scaled = kind === 'traffic' ? value * 1024 * 1024 : value * 1_000_000;
        out.set(ts, (out.get(ts) || 0) + scaled);
      }
    }
    return [...out.entries()].map(([ts, value]) => ({ ts, value }));
  }

  async function requestSeries(): Promise<TimePoint[]> {
    const out = new Map<number, number>();
    const reqGran = REQ_GRAN[timeline.interval] || '1h';
    const windows = chunksBy(startMs, endMs, 23 * 3600_000);
    for (const [from, to] of windows) {
      for (let i = 0; i < domains.length; i += 20) {
        requests++;
        const resp = await wsCall(client, 'POST', '/api/report/traffic-request/multi-ip-version', {
          dateFrom: wsTime(from),
          dateTo: wsTime(to),
          domain: domains.slice(i, i + 20),
          granularity: reqGran,
          queryBy: 'request',
          groupBy: ['domain'],
        });
        const list = Array.isArray(resp?.data) ? resp.data : Array.isArray(resp?.dataList) ? resp.dataList : [];
        for (const group of list) {
          for (const item of Array.isArray(group?.dataSeries) ? group.dataSeries : []) {
            const ts = parseWsPoint(item?.timestamp);
            const value = (Number(item?.v4Value) || 0) + (Number(item?.v6Value) || 0);
            if (!Number.isFinite(ts)) continue;
            out.set(ts, (out.get(ts) || 0) + value);
          }
        }
      }
    }
    return [...out.entries()].map(([ts, value]) => ({ ts, value }));
  }

  if (want('flux')) {
    try {
      const pts = await trafficOrBandwidth('traffic');
      seriesMap.set('flux', alignByTimestamp(pts, timeline, 'sum'));
    } catch (e: any) {
      errors.push(`flux: ${e?.message || e}`);
    }
  }
  if (want('bw')) {
    try {
      const pts = await trafficOrBandwidth('bandwidth');
      seriesMap.set('bw', alignByTimestamp(pts, timeline, 'sum'));
    } catch (e: any) {
      errors.push(`bw: ${e?.message || e}`);
    }
  }
  if (want('req')) {
    try {
      const pts = await requestSeries();
      seriesMap.set('req', alignByTimestamp(pts, timeline, 'sum'));
    } catch (e: any) {
      errors.push(`req: ${e?.message || e}`);
    }
  }

  const series: MetricSeries[] = [];
  for (const def of defs) {
    const values = seriesMap.get(def.key);
    if (!values) continue;
    series.push(makeSeries(def, values, aggregate(values, def.agg)));
  }
  const breakdowns: BreakdownItem[] = [];
  return { series, breakdowns, errors, requests };
}
