import type { ProviderCatalog } from './types.js';

export const huaweiCdnCatalog: ProviderCatalog = {
  route: 'huawei_cdn',
  name: '华为云 CDN',
  icon: 'huawei',
  tone: 'warning',
  delayMinutes: 5,
  siteScoped: false,
  groups: ['overview', 'traffic', 'bandwidth', 'request', 'cache', 'origin', 'status'],
  filters: ['domain'],
  metrics: [
    { key: 'flux', group: 'traffic', unit: 'byte', agg: 'sum', chart: 'area', basic: true },
    { key: 'bw', group: 'bandwidth', unit: 'bps', agg: 'max', chart: 'line', basic: true },
    { key: 'bs_flux', group: 'origin', unit: 'byte', agg: 'sum', chart: 'area', basic: true },
    { key: 'origin_bw', group: 'origin', unit: 'bps', agg: 'max', chart: 'line' },
    { key: 'req', group: 'request', unit: 'count', agg: 'sum', chart: 'line', basic: true },
    { key: 'hit_rate', group: 'cache', unit: 'percent', agg: 'rate', chart: 'line', basic: true },
    { key: 'hit_flux', group: 'cache', unit: 'byte', agg: 'sum', chart: 'bar', stack: 'cache' },
    { key: 'hit_num', group: 'cache', unit: 'count', agg: 'sum', chart: 'line' },
    { key: 'bs_num', group: 'origin', unit: 'count', agg: 'sum', chart: 'line' },
    { key: 'sc_2xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge' },
    { key: 'sc_3xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge' },
    { key: 'sc_4xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge' },
    { key: 'sc_5xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge' },
  ],
  breakdowns: [{ key: 'domain', titleKey: 'statistics.top.domain', metricName: 'flux', unit: 'byte', limit: 10 }],
};
