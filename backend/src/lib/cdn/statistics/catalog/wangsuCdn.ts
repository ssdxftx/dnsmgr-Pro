import type { ProviderCatalog } from './types.js';

export const wangsuCdnCatalog: ProviderCatalog = {
  route: 'wangsu_cdn',
  name: '网宿 CDN',
  icon: 'wangsu',
  tone: 'primary',
  delayMinutes: 15,
  siteScoped: false,
  groups: ['overview', 'traffic', 'bandwidth', 'request'],
  filters: ['domain'],
  basicKeys: ['flux', 'bw', 'req'],
  metrics: [
    { key: 'flux', group: 'traffic', unit: 'byte', agg: 'sum', chart: 'area', basic: true, api: { action: '/api/report/domaintraffic', metric: 'traffic' } },
    { key: 'bw', group: 'bandwidth', unit: 'bps', agg: 'max', chart: 'line', basic: true, api: { action: '/api/report/domainbandwidth', metric: 'bandwidth' } },
    { key: 'req', group: 'request', unit: 'count', agg: 'sum', chart: 'line', basic: true, api: { action: '/api/report/traffic-request/multi-ip-version', metric: 'request' } },
  ],
  breakdowns: [],
};
