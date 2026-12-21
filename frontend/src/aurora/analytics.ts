/* 观测 · 流量分析：类型定义与格式化
   —— 数据来自后端 /api/cdn/statistics/overview 与 /detail（目录见 lib/cdn/statistics/catalog） */

export type RangeKey = '24h' | '7d' | '30d';

export interface RangeMeta {
  key: RangeKey;
  label: string;
  short: string;
  hint: string;
}

export const RANGES: RangeMeta[] = [
  { key: '24h', label: '近 24 小时', short: '24 小时', hint: '按小时统计' },
  { key: '7d', label: '近 7 天', short: '7 天', hint: '按天统计' },
  { key: '30d', label: '近 30 天', short: '30 天', hint: '按天统计' },
];

export type MetricKey = 'flux' | 'bw' | 'req' | 'hitRate';

/** 趋势图序列定义（TrendChart 用） */
export interface ChartSeries {
  name: string;
  values: number[];
  color: string;
  type?: 'area' | 'line' | 'bar';
  stack?: string;
  dashed?: boolean;
  unit?: 'bytes' | 'bps' | 'count' | 'percent';
}

export const METRICS: { key: MetricKey; label: string; unit: 'bytes' | 'bps' | 'count' | 'percent' }[] = [
  { key: 'flux', label: '流量', unit: 'bytes' },
  { key: 'bw', label: '带宽', unit: 'bps' },
  { key: 'req', label: '请求数', unit: 'count' },
  { key: 'hitRate', label: '命中率', unit: 'percent' },
];

/** 1024 进制；小数值保留一位，整数不带小数点 */
export function fmtBytes(n: number | null | undefined, digits = 1): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
  let i = 0;
  let x = Math.abs(v);
  while (x >= 1024 && i < units.length - 1) {
    x /= 1024;
    i++;
  }
  const s = x >= 100 || i === 0 ? x.toFixed(0) : x.toFixed(digits);
  return `${v < 0 ? '-' : ''}${s} ${units[i]}`;
}

/** 比特每秒，按十进制换算（网络设备口径） */
export function fmtBps(n: number | null | undefined, digits = 1): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v === 0) return '0 bps';
  const units = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'];
  let i = 0;
  let x = Math.abs(v);
  while (x >= 1000 && i < units.length - 1) {
    x /= 1000;
    i++;
  }
  const s = x >= 100 || i === 0 ? x.toFixed(0) : x.toFixed(digits);
  return `${v < 0 ? '-' : ''}${s} ${units[i]}`;
}

export function fmtCount(n: number | null | undefined, digits = 2): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(digits)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(digits)}M`;
  if (abs >= 1e4) return `${(v / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}K`;
  return Math.round(v).toLocaleString('en-US');
}

export function fmtPct(n: number | null | undefined, digits = 1): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}%`;
}

export function fmtByUnit(n: number, unit: 'bytes' | 'bps' | 'count' | 'percent'): string {
  if (unit === 'bytes') return fmtBytes(n);
  if (unit === 'bps') return fmtBps(n);
  if (unit === 'percent') return fmtPct(n);
  return fmtCount(n);
}

/** 环比：返回带符号的百分比，0 显示持平 */
export function fmtDelta(n: number, digits = 1): string {
  if (!Number.isFinite(n) || Math.abs(n) < 0.05) return '与上一周期持平';
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

export function deltaTone(n: number): 'up' | 'down' | 'flat' {
  if (!Number.isFinite(n) || Math.abs(n) < 0.05) return 'flat';
  return n > 0 ? 'up' : 'down';
}

/* ---------------- 后端返回结构（lib/cdn/statistics/catalog/result.ts） ---------------- */

export type StatUnit = 'byte' | 'bps' | 'count' | 'percent' | 'ms' | 'qps';

export interface StatBasic {
  key: string;
  unit: StatUnit;
  value: number | null;
}

export interface StatProviderCard {
  route: string;
  name: string;
  tone: string;
  status: 'ok' | 'partial' | 'empty' | 'error' | 'timeout';
  accountCount: number;
  domainCount: number;
  basics: StatBasic[];
  error?: string;
  dataUntil: string;
  cached: boolean;
  tookMs: number;
}

export interface StatSeries {
  key: string;
  group: string;
  unit: StatUnit;
  agg: 'sum' | 'max' | 'avg' | 'last' | 'rate';
  chart: 'line' | 'area' | 'bar';
  values: (number | null)[];
  summary: number | null;
  stack?: string;
}

export interface StatBreakdown {
  key: string;
  titleKey: string;
  unit: StatUnit;
  rows: { label: string; value: number; percent: number }[];
}

export interface StatDetail {
  route: string;
  labels: string[];
  interval: 'min' | '5min' | 'hour' | 'day';
  series: StatSeries[];
  breakdowns: StatBreakdown[];
  meta: {
    status: 'ok' | 'partial' | 'empty' | 'error';
    dataUntil: string;
    delayMinutes: number;
    cached: boolean;
    tookMs: number;
  };
  _errors?: string[];
}

export interface StatOverview {
  dataUntil: string;
  providers: StatProviderCard[];
}

/** 趋势图 / 榜单只认这四种单位；ms、qps 归到 count 轴 */
export function chartUnit(unit: string | undefined): 'bytes' | 'bps' | 'count' | 'percent' {
  if (unit === 'byte' || unit === 'bytes') return 'bytes';
  if (unit === 'bps') return 'bps';
  if (unit === 'percent') return 'percent';
  return 'count';
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

/** 把本地时间写成后端 parseStatTime 认的 'YYYY-MM-DD HH:mm:ss' */
export function statTime(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 时间范围 → 后端 startTime / endTime（结束取当前时刻，后端会按服务商延迟回退） */
export function statWindow(range: RangeKey, now = new Date()): { startTime: string; endTime: string } {
  const days = range === '24h' ? 1 : range === '7d' ? 7 : 30;
  const start = new Date(now.getTime() - days * 86400000);
  return { startTime: statTime(start), endTime: statTime(now) };
}

/** 后端统计区间最长 31 天，这里给出切换后要看的粒度说明 */
export function intervalLabel(interval: string | undefined): string {
  return (
    { min: '每分钟', '5min': '每 5 分钟', hour: '按小时', day: '按天' }[String(interval || '')] || '—'
  );
}

export function seriesOf(detail: StatDetail | null | undefined, ...keys: string[]): StatSeries | undefined {
  if (!detail) return undefined;
  for (const k of keys) {
    const s = detail.series.find((x) => x.key === k);
    if (s) return s;
  }
  return undefined;
}

/** 序列里全部缺失时视为「该服务商/该数据源无此指标」，不拿 0 顶替 */
export function hasValue(s: StatSeries | undefined): s is StatSeries {
  if (!s) return false;
  return s.values.some((v) => v !== null && Number.isFinite(Number(v)));
}

/** 汇总值：优先后端 summary；没有就按 agg 从序列里算（与后端 aggregate 同口径） */
export function seriesSummary(s: StatSeries | undefined): number | null {
  if (!s) return null;
  if (s.summary !== null && s.summary !== undefined && Number.isFinite(Number(s.summary))) return Number(s.summary);
  const nums = s.values.filter((v): v is number => v !== null && Number.isFinite(Number(v))).map(Number);
  if (!nums.length) return null;
  if (s.agg === 'max') return Math.max(...nums);
  if (s.agg === 'avg' || s.agg === 'rate') return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (s.agg === 'last') return nums[nums.length - 1];
  return nums.reduce((a, b) => a + b, 0);
}

/** 迷你曲线：缺失点按 0 画，不改变长度 */
export function sparkOf(s: StatSeries | undefined): number[] {
  if (!s) return [];
  return s.values.map((v) => (v === null || !Number.isFinite(Number(v)) ? 0 : Number(v)));
}

/** 榜单数据：后端 breakdowns 按 key 取，没有就返回 null（页面要如实写「不提供」） */
export function breakdownOf(detail: StatDetail | null | undefined, key: string): StatBreakdown | null {
  if (!detail) return null;
  return detail.breakdowns.find((b) => b.key === key) || null;
}

export interface StatusSlice {
  key: string;
  label: string;
  value: number;
  percent: number;
}

/** 响应码分布：来自 status 组 sc_2xx…sc_5xx，没有就是当前数据源不提供 */
export function statusSlices(detail: StatDetail | null | undefined): StatusSlice[] {
  if (!detail) return [];
  const defs = [
    ['sc_2xx', '2xx'],
    ['sc_3xx', '3xx'],
    ['sc_4xx', '4xx'],
    ['sc_5xx', '5xx'],
  ] as const;
  const rows = defs
    .map(([key, label]) => ({ label, s: detail.series.find((x) => x.key === key) }))
    .filter((x) => x.s && hasValue(x.s))
    .map((x) => ({ key: x.label, label: x.label, value: Number(seriesSummary(x.s)) || 0 }));
  if (!rows.length) return [];
  const total = rows.reduce((a, b) => a + b.value, 0);
  return rows.map((r) => ({ ...r, percent: total > 0 ? (r.value / total) * 100 : 0 }));
}

/** 5xx 峰值出现的位置（下标），没有服务端错误返回 -1 */
export function fivePeakIndex(detail: StatDetail | null | undefined): number {
  const s = seriesOf(detail, 'sc_5xx');
  if (!s) return -1;
  let idx = -1;
  let max = 0;
  s.values.forEach((v, i) => {
    const n = Number(v) || 0;
    if (n > max) {
      max = n;
      idx = i;
    }
  });
  return max > 0 ? idx : -1;
}

/** 服务商卡片上的基础值（flux / bw / bs_flux / req / hit_rate …） */
export function basicOf(card: StatProviderCard | null | undefined, key: string): number | null {
  const b = card?.basics?.find((x) => x.key === key);
  if (!b || b.value === null || b.value === undefined || !Number.isFinite(Number(b.value))) return null;
  return Number(b.value);
}

/** 顶部服务商切换条：只显示真实取到的流量的占比；取不到就不显示百分比 */
export function providerShares(providers: StatProviderCard[]): Record<string, number | null> {
  const vals = providers.map((p) => ({ route: p.route, flux: basicOf(p, 'flux') }));
  const total = vals.reduce((a, b) => a + (b.flux || 0), 0);
  const out: Record<string, number | null> = {};
  for (const v of vals) {
    out[v.route] = total > 0 && v.flux !== null ? (v.flux / total) * 100 : null;
  }
  return out;
}
