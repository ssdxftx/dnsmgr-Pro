import type { ProviderCatalog } from './types.js';
import { tencentEdgeOneCatalog } from './tencentEdgeOne.js';
import { tencentCdnCatalog } from './tencentCdn.js';
import { aliyunCdnCatalog } from './aliyunCdn.js';
import { aliyunEsaCatalog } from './aliyunEsa.js';
import { volcengineCdnCatalog } from './volcengineCdn.js';
import { huaweiCdnCatalog } from './huaweiCdn.js';
import { baiduCdnCatalog } from './baiduCdn.js';
import { qiniuCdnCatalog } from './qiniuCdn.js';
import { baishanCdnCatalog } from './baishanCdn.js';
import { kingsoftCdnCatalog } from './kingsoftCdn.js';
import { wangsuCdnCatalog } from './wangsuCdn.js';

export const CATALOGS: ProviderCatalog[] = [
  tencentEdgeOneCatalog,
  tencentCdnCatalog,
  aliyunCdnCatalog,
  aliyunEsaCatalog,
  volcengineCdnCatalog,
  huaweiCdnCatalog,
  baiduCdnCatalog,
  qiniuCdnCatalog,
  baishanCdnCatalog,
  kingsoftCdnCatalog,
  wangsuCdnCatalog,
];

const byRoute = new Map(CATALOGS.map((c) => [c.route, c]));

export function getCatalog(route: string): ProviderCatalog | undefined {
  return byRoute.get(route);
}

export function listCatalogs(): ProviderCatalog[] {
  return CATALOGS;
}
