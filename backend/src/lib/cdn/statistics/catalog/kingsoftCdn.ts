import type { ProviderCatalog } from './types.js';

export const kingsoftCdnCatalog: ProviderCatalog = {
  route: 'kingsoft_cdn',
  name: '金山云 CDN',
  icon: 'kingsoft',
  tone: 'primary',
  delayMinutes: 5,
  siteScoped: false,
  groups: ['overview', 'traffic', 'bandwidth', 'request', 'cache', 'origin', 'top'],
  filters: ['domain'],
  basicKeys: ['flux', 'bw', 'bs_flux', 'req', 'hit_rate'],
  metrics: [
    { key: 'flux', group: 'traffic', unit: 'byte', agg: 'sum', chart: 'area', basic: true, api: { action: 'GetFlowData', metric: 'Flow' } },
    { key: 'bw', group: 'bandwidth', unit: 'bps', agg: 'max', chart: 'line', basic: true, api: { action: 'GetBandwidthData', metric: 'Bw' } },
    { key: 'bs_flux', group: 'origin', unit: 'byte', agg: 'sum', chart: 'area', basic: true, api: { action: 'GetFlowData', metric: 'Flow' } },
    { key: 'origin_bw', group: 'origin', unit: 'bps', agg: 'max', chart: 'line', api: { action: 'GetBandwidthData', metric: 'Bw' } },
    { key: 'req', group: 'request', unit: 'count', agg: 'sum', chart: 'line', basic: true, api: { action: 'GetPvData', metric: 'Pv' } },
    { key: 'origin_req', group: 'request', unit: 'count', agg: 'sum', chart: 'line', api: { action: 'GetPvData', metric: 'SrcPv' } },
    { key: 'hit_rate', group: 'cache', unit: 'percent', agg: 'rate', chart: 'line', basic: true },
  ],
  breakdowns: [{ key: 'url', titleKey: 'statistics.top.url', metricName: 'GetTopUrlData', unit: 'byte', limit: 10 }],
};
