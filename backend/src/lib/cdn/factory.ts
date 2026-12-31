import { TencentCDN } from './providers/TencentCDN.js';
import { TencentEdgeOne } from './providers/TencentEdgeOne.js';
import { AliyunCDN } from './providers/AliyunCDN.js';
import { AliyunESA } from './providers/AliyunESA.js';
import { VolcengineCDN } from './providers/VolcengineCDN.js';
import { HuaweiCDN } from './providers/HuaweiCDN.js';
import { BaiduCDN } from './providers/BaiduCDN.js';
import { QiniuCDN } from './providers/QiniuCDN.js';
import { BaiShanCDN } from './providers/BaiShanCDN.js';
import { CdnetworksCDN } from './providers/CdnetworksCDN.js';
import { KingsoftCDN } from './providers/KingsoftCDN.js';
import { WangsuCDN } from './providers/WangsuCDN.js';
import type { CdnProvider } from './types.js';
import { hasCdnStatistics } from './statistics/index.js';

export interface CdnFieldConfig {
  name: string;
  type: 'input' | 'select';
  placeholder?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
}

// 接入向导能力：驱动前端分步弹窗的步骤与字段显隐
export interface CdnAddFlow {
  zone: { needed: boolean; label: string };
  serviceArea: { needed: boolean };
  origin: { protocol: boolean; ports: boolean; host: boolean; hostModes: string[] };
  cert: string[];
  /** 是否需要「选择加速场景」步骤（仅 EO 规则引擎支持） */
  scene?: { needed: boolean };
}

export interface CdnProviderMeta {
  name: string;
  note?: string;
  config: Record<string, CdnFieldConfig>;
  // 支持为加速域名一键配置厂商免费证书
  freecert?: boolean;
  // 支持联动证书申请：把本系统签发的证书直传到站点并启用 HTTPS
  certapply?: boolean;
  // 支持「与项目联动」：按精确子域名选择/签发证书，确认后自动部署
  certlink?: boolean;
  // 支持一键切换到的目标线路（同一加速域名在两条线路间迁移）
  switchPartner?: string;
  // 接入向导能力（在下方按厂商合并生成）
  addFlow?: CdnAddFlow;
}

export const cdnConfig: Record<string, CdnProviderMeta> = {
  tencent_cdn: {
    name: '腾讯云 CDN',
    note: '加速域名接入腾讯云 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      SecretId: { name: 'SecretId', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
    },
  },
  tencent_edgeone: {
    name: '腾讯云 EdgeOne',
    note: '接入前请先在腾讯云 EdgeOne 控制台创建站点（Zone）',
    freecert: true,
    certlink: true,
    // 一键切换：EdgeOne 与阿里云 ESA 的加速域名均按站点管理，可互相同名迁移
    switchPartner: 'aliyun_esa',
    config: {
      SecretId: { name: 'SecretId', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
    },
  },
  aliyun_cdn: {
    name: '阿里云 CDN',
    note: '加速域名接入阿里云 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      AccessKeySecret: { name: 'AccessKeySecret', type: 'input', required: true },
    },
  },
  aliyun_esa: {
    name: '阿里云 ESA',
    note: '边缘安全加速，接入前请先在阿里云 ESA 控制台创建站点',
    certapply: true,
    // 一键切换：与腾讯云 EdgeOne 双向迁移
    switchPartner: 'tencent_edgeone',
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      AccessKeySecret: { name: 'AccessKeySecret', type: 'input', required: true },
      region: {
        name: 'Region',
        type: 'select',
        placeholder: '默认 cn-hangzhou',
        options: [
          { value: 'cn-hangzhou', label: '中国内地 (cn-hangzhou)' },
          { value: 'ap-southeast-1', label: '非中国内地 (ap-southeast-1)' },
        ],
      },
    },
  },
  volcengine_cdn: {
    name: '火山引擎 CDN',
    note: '加速域名接入火山引擎 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      SecretAccessKey: { name: 'SecretAccessKey', type: 'input', required: true },
    },
  },
  huawei_cdn: {
    name: '华为云 CDN',
    note: '加速域名接入华为云 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      SecretAccessKey: { name: 'SecretAccessKey', type: 'input', required: true },
    },
  },
  baidu_cdn: {
    name: '百度云 CDN',
    note: '加速域名接入百度智能云 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      AccessKeyId: { name: 'AccessKeyId', type: 'input', required: true },
      SecretAccessKey: { name: 'SecretAccessKey', type: 'input', required: true },
    },
  },
  qiniu_cdn: {
    name: '七牛云 CDN',
    note: '加速域名接入七牛云 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      AccessKey: { name: 'AccessKey', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
      RegisterNo: { name: '备案号', type: 'input', placeholder: '可选，国内/全球加速域名需填写' },
    },
  },
  baishan_cdn: {
    name: '白山云 CDN',
    note: '加速域名接入白山云 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      Token: { name: 'Token', type: 'input', required: true },
    },
  },
  cdnetworks_cdn: {
    name: 'CDNetworks',
    note: '加速域名接入 CDNetworks，拿到 CNAME 后可联动添加解析记录',
    config: {
      AccessKey: { name: 'AccessKey', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
      ContractId: { name: 'ContractId', type: 'input' },
      ItemId: { name: 'ItemId', type: 'input' },
    },
  },
  kingsoft_cdn: {
    name: '金山云 CDN',
    note: '加速域名接入金山云 CDN，拿到 CNAME 后可联动添加解析记录',
    config: {
      AccessKey: { name: 'AccessKey', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
      Region: { name: 'Region', type: 'input', placeholder: '默认 cn-beijing-6' },
    },
  },
  wangsu_cdn: {
    name: '网宿 CDN',
    note: '加速域名接入网宿（ChinaNetCenter），域名接口为 /api/domain',
    config: {
      AccessKey: { name: 'AccessKey', type: 'input', required: true },
      SecretKey: { name: 'SecretKey', type: 'input', required: true },
      ContractId: { name: 'ContractId', type: 'input', placeholder: '可选，合同号' },
      ItemId: { name: 'ItemId', type: 'input', placeholder: '可选，产品号，如 10' },
    },
  },
};

// 接入向导默认能力：多数非站点型厂商需要服务区域，回源三项均支持
const ADD_FLOW_DEFAULT: CdnAddFlow = {
  zone: { needed: false, label: '站点' },
  serviceArea: { needed: true },
  origin: { protocol: true, ports: true, host: true, hostModes: ['accelerate', 'origin', 'custom'] },
  cert: [],
  scene: { needed: false },
};

// 按厂商覆盖接入向导能力（以各 provider 的 updateOrigin / createDomain 实现为准）
const ADD_FLOW_OVERRIDES: Record<string, Partial<CdnAddFlow>> = {
  tencent_edgeone: {
    zone: { needed: true, label: '站点' },
    serviceArea: { needed: false },
    cert: ['freecert', 'certlink'],
    scene: { needed: true },
  },
  aliyun_esa: {
    zone: { needed: true, label: '站点' },
    serviceArea: { needed: false },
    origin: { protocol: false, ports: true, host: true, hostModes: ['accelerate', 'origin', 'custom'] },
    cert: ['certapply'],
  },
  qiniu_cdn: {
    origin: { protocol: false, ports: false, host: true, hostModes: ['accelerate', 'origin', 'custom'] },
  },
};

for (const [type, meta] of Object.entries(cdnConfig)) {
  const o = ADD_FLOW_OVERRIDES[type] || {};
  meta.addFlow = {
    zone: { ...ADD_FLOW_DEFAULT.zone, ...(o.zone || {}) },
    serviceArea: { ...ADD_FLOW_DEFAULT.serviceArea, ...(o.serviceArea || {}) },
    origin: { ...ADD_FLOW_DEFAULT.origin, ...(o.origin || {}) },
    cert: o.cert ?? ADD_FLOW_DEFAULT.cert,
    scene: { ...ADD_FLOW_DEFAULT.scene!, ...(o.scene || {}) },
  };
}

const providerMap: Record<string, new (config: Record<string, any>) => CdnProvider> = {
  tencent_cdn: TencentCDN,
  tencent_edgeone: TencentEdgeOne,
  aliyun_cdn: AliyunCDN,
  aliyun_esa: AliyunESA,
  volcengine_cdn: VolcengineCDN,
  huawei_cdn: HuaweiCDN,
  baidu_cdn: BaiduCDN,
  qiniu_cdn: QiniuCDN,
  baishan_cdn: BaiShanCDN,
  cdnetworks_cdn: CdnetworksCDN,
  kingsoft_cdn: KingsoftCDN,
  wangsu_cdn: WangsuCDN,
};

// 只保留 provider 元数据声明的配置字段，避免客户端注入 Endpoint/base_url 等隐藏字段
export function pickCdnConfig(type: string, config: any): Record<string, any> {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return (config || {}) as Record<string, any>;
  const meta = cdnConfig[type];
  if (!meta) return {};
  const allowed = new Set(Object.keys(meta.config || {}));
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(config)) if (allowed.has(k)) out[k] = v;
  return out;
}

export function getCdnProvider(type: string, config: Record<string, any>): CdnProvider | false {
  const Ctor = providerMap[type];
  if (!Ctor) return false;
  return new Ctor(config);
}

// 按 provider 原型方法探测能力（单一事实来源，避免与静态标记漂移），供前端按能力渲染
export function providerCapabilities(type: string): Record<string, boolean> {
  const Ctor = providerMap[type] as any;
  if (!Ctor) return {};
  const p = Ctor.prototype || {};
  const has = (m: string) => typeof p[m] === 'function';
  const meta = cdnConfig[type];
  return {
    // 基础能力：前端据此决定是否展示入口 / 是否提示「该厂商暂不支持」，而不是点进去才报错
    create: has('createDomain'),
    list: has('listDomains'),
    origin: has('updateOrigin'),
    cacheRules: has('setCacheRules'),
    https: has('setHttps'),
    access: has('getAccess') || has('setAccess'),
    accessRead: has('getAccess'),
    accessWrite: has('setAccess'),
    advancedConfig: has('getAdvancedConfig') && has('setAdvancedConfig'),
    purge: has('purge'),
    preheat: has('preheat'),
    stats: hasCdnStatistics(type),
    cert: !!(meta?.freecert || meta?.certapply || meta?.certlink),
    taskQuery: has('listPurgeTasks') || has('listPrefetchTasks') || has('getPurgeQuota') || has('getContentQuota'),
    quota: has('getPurgeQuota') || has('getContentQuota'),
    logs: has('downloadL7Logs') || has('downloadL4Logs') || has('createRealtimeLogTask'),
    domainLogs: has('listDomainLogs'),
    zoneManage: has('createZone') || has('deleteZone') || has('createSite') || has('deleteSite'),
    createZone: has('createZone'),
    originGroup: has('createOriginGroup') || has('createOriginPool'),
    loadBalancer: has('createLoadBalancer'),
    loadBalancerHealth: has('getLoadBalancerHealth'),
    sharedCname: has('createSharedCname'),
    aliasDomain: has('createAliasDomain'),
    customErrorPage: has('createCustomErrorPage'),
    realtimeLogs: has('createRealtimeLogTask'),
    offlineLogs: has('downloadL7Logs'),
    jsInjection: has('createJsInjectionRule'),
    clientAttester: has('createClientAttester'),
    contentIdentifier: has('createContentIdentifier'),
    versionManagement: has('createConfigGroupVersion'),
    apiSecurity: has('createApiService') || has('createApiResource'),
    functions: has('createFunction'),
    kv: has('createKvNamespace'),
    multiPath: has('createMultiPathGateway'),
    inference: has('createInferenceService'),
    mediaTranscode: has('createJitTranscodeTemplate'),
    billing: has('getBillingData') || has('createPlan'),
    rules: has('listRules') || has('listRuleConfigs'),
    security: has('createSecurityIpGroup') || has('getWafInfo'),
    securityIpGroup: has('createSecurityIpGroup'),
    waf: has('getWafInfo'),
    originProtection: has('getOriginProtection'),
    ddos: has('getDdosProtection'),
    l4: has('createL4Proxy') || has('createTransportLayerApplication'),
    tasks: has('listPurgeTasks') || has('getPurgeQuota'),
    analysis: has('topAnalysis') || has('timingCacheData'),
  };
}

// 各服务商已映射的统一高级配置字段（供前端按厂商隐藏未支持项）
const ADVANCED_FIELD_MAP: Record<string, string[]> = {
  tencent_cdn: ['https', 'forceHttps', 'http2', 'http3', 'hsts', 'hstsMaxAge', 'tlsMinVersion', 'compression', 'ignoreQuery', 'followRedirect', 'originTimeout', 'ipRateLimit'],
  aliyun_cdn: ['forceHttps', 'http2', 'hsts', 'hstsMaxAge', 'compression', 'ignoreQuery', 'followRedirect', 'originTimeout', 'originSni', 'ipRateLimit', 'areaBan', 'urlAuth'],
  volcengine_cdn: ['https', 'forceHttps', 'http2', 'http3', 'hsts', 'hstsMaxAge', 'compression', 'followRedirect', 'originTimeout', 'areaBan'],
  huawei_cdn: ['https', 'forceHttps', 'http2', 'hsts', 'hstsMaxAge', 'tlsMinVersion', 'compression', 'ignoreQuery', 'followRedirect', 'originTimeout', 'originSni', 'ipRateLimit', 'areaBan', 'urlAuth'],
  baidu_cdn: ['https', 'forceHttps', 'http2', 'hsts', 'hstsMaxAge', 'tlsMinVersion', 'followRedirect'],
  kingsoft_cdn: ['https', 'forceHttps', 'http2', 'compression', 'ignoreQuery', 'followRedirect', 'originTimeout', 'tlsMinVersion', 'urlAuth'],
};

export function providerAdvancedFields(type: string): string[] {
  return ADVANCED_FIELD_MAP[type] || [];
}

export function getCdnConfigList() {
  const out: Record<string, CdnProviderMeta & { capabilities: Record<string, boolean>; advancedFields: string[] }> = {};
  for (const [type, meta] of Object.entries(cdnConfig)) {
    out[type] = { ...meta, capabilities: providerCapabilities(type), advancedFields: providerAdvancedFields(type) };
  }
  return out;
}
