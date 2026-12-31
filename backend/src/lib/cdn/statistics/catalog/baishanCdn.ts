import type { ProviderCatalog } from './types.js';

export const baishanCdnCatalog: ProviderCatalog = {
  route: 'baishan_cdn',
  name: '白山云 CDN',
  icon: 'baishan',
  tone: 'primary',
  delayMinutes: 5,
  siteScoped: false,
  groups: ['overview', 'traffic', 'bandwidth', 'request', 'status'],
  filters: ['domain'],
  basicKeys: ['flux', 'bw', 'req'],
  metrics: [
    { key: 'flux', group: 'traffic', unit: 'byte', agg: 'sum', chart: 'area', basic: true, api: { action: '/v2/stat/bandwidth', metric: 'traffic' } },
    { key: 'bw', group: 'bandwidth', unit: 'bps', agg: 'max', chart: 'line', basic: true, api: { action: '/v2/stat/bandwidth', metric: 'bandwidth' } },
    { key: 'req', group: 'request', unit: 'count', agg: 'sum', chart: 'line', basic: true, api: { action: '/v2/stat/request', metric: 'request' } },
    { key: 'sc_2xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/stat/httpcode', metric: '2xx' } },
    { key: 'sc_3xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/stat/httpcode', metric: '3xx' } },
    { key: 'sc_4xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/stat/httpcode', metric: '4xx' } },
    { key: 'sc_5xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', stack: 'edge', api: { action: '/v2/stat/httpcode', metric: '5xx' } },
  ],
  breakdowns: [{ key: 'domain', titleKey: 'statistics.top.domain', metricName: 'traffic', unit: 'byte', limit: 10 }],
};
