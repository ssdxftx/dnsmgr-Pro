import type { ProviderCatalog } from './types.js';

export const qiniuCdnCatalog: ProviderCatalog = {
  route: 'qiniu_cdn',
  name: '七牛云 CDN',
  icon: 'qiniu',
  tone: 'primary',
  delayMinutes: 5,
  siteScoped: false,
  groups: ['overview', 'traffic', 'bandwidth', 'request', 'cache', 'status'],
  filters: ['domain'],
  basicKeys: ['flux', 'bw', 'req', 'hit_rate'],
  metrics: [
    { key: 'flux', group: 'traffic', unit: 'byte', agg: 'sum', chart: 'area', basic: true, api: { action: '/v2/tune/monitoring/flow', metric: 'flow' } },
    { key: 'bw', group: 'bandwidth', unit: 'bps', agg: 'max', chart: 'line', basic: true, api: { action: '/v2/tune/monitoring/bandwidth', metric: 'bandwidth' } },
    { key: 'req', group: 'request', unit: 'count', agg: 'sum', chart: 'line', basic: true, api: { action: '/v2/tune/loganalyze/reqcount', metric: 'reqCount' } },
    { key: 'hit_rate', group: 'cache', unit: 'percent', agg: 'rate', chart: 'line', basic: true, api: { action: '/v2/tune/loganalyze/hitmiss', metric: 'trafficHit' } },
    { key: 'hit_flux', group: 'cache', unit: 'byte', agg: 'sum', chart: 'bar', stack: 'cache', api: { action: '/v2/tune/loganalyze/hitmiss', metric: 'trafficHit' } },
    { key: 'sc_2xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/tune/loganalyze/statuscode', metric: '2xx' } },
    { key: 'sc_3xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/tune/loganalyze/statuscode', metric: '3xx' } },
    { key: 'sc_4xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/tune/loganalyze/statuscode', metric: '4xx' } },
    { key: 'sc_5xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/tune/loganalyze/statuscode', metric: '5xx' } },
  ],
  breakdowns: [],
};
