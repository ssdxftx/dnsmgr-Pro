import type { CdnStatisticsResult, StatisticsDomain } from './types.js';
import { queryTencentCdnStatistics } from './tencentCdn.js';
import { queryTencentEdgeOneStatistics } from './tencentEdgeOne.js';
import { queryAliyunCdnStatistics } from './aliyunCdn.js';
import { queryAliyunEsaStatistics } from './aliyunEsa.js';
import { statisticsFromDetail } from './fromDetail.js';

export type { CdnStatisticsResult, StatisticsDomain } from './types.js';
export { buildLabels } from './util.js';

type StatisticsHandler = (
  config: Record<string, any>,
  domains: StatisticsDomain[],
  start: Date,
  end: Date,
  type: string,
) => Promise<CdnStatisticsResult>;

const handlers: Record<string, StatisticsHandler> = {
  tencent_cdn: queryTencentCdnStatistics,
  tencent_edgeone: queryTencentEdgeOneStatistics,
  aliyun_cdn: queryAliyunCdnStatistics,
  aliyun_esa: queryAliyunEsaStatistics,
  volcengine_cdn: (config, domains, start, end, type) =>
    statisticsFromDetail('volcengine_cdn', config, domains, start, end, type),
  huawei_cdn: (config, domains, start, end, type) =>
    statisticsFromDetail('huawei_cdn', config, domains, start, end, type),
  baidu_cdn: (config, domains, start, end, type) =>
    statisticsFromDetail('baidu_cdn', config, domains, start, end, type),
  qiniu_cdn: (config, domains, start, end, type) =>
    statisticsFromDetail('qiniu_cdn', config, domains, start, end, type),
  baishan_cdn: (config, domains, start, end, type) =>
    statisticsFromDetail('baishan_cdn', config, domains, start, end, type),
  kingsoft_cdn: (config, domains, start, end, type) =>
    statisticsFromDetail('kingsoft_cdn', config, domains, start, end, type),
  wangsu_cdn: (config, domains, start, end, type) =>
    statisticsFromDetail('wangsu_cdn', config, domains, start, end, type),
};

export function hasCdnStatistics(route: string): boolean {
  return typeof handlers[route] === 'function';
}

export function queryByRoute(
  route: string,
  config: Record<string, any>,
  domains: StatisticsDomain[],
  start: Date,
  end: Date,
  type: string,
): Promise<CdnStatisticsResult> {
  const handler = handlers[route];
  if (!handler) return Promise.resolve({ labels: [] });
  return handler(config, domains, start, end, type);
}
