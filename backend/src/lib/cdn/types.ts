export interface CdnDomainItem {
  domain: string;
  cname: string;
  status: string;
  area?: string;
  zoneId?: string;
  origin?: string;
  origin_type?: string;
  origin_host?: string;
  origin_protocol?: string;
  http_port?: number;
  https_port?: number;
  https_enabled?: boolean;
  force_redirect?: boolean;
}

// 平台免费证书：pending 表示还需完成域名验证后才能部署
export interface FreeCertRecord {
  name: string;
  type: string;
  value: string;
}

export interface FreeCertResult {
  status: 'applied' | 'pending' | 'failed';
  message?: string;
  records?: FreeCertRecord[];
}

// 站点级证书作用域：一张证书覆盖站点根域及其一级通配符
export interface CertScope {
  siteId: string;
  siteName: string;
  domains: string[];
}

// 自动部署任务计划：复用 CDN 账户密钥，供证书续签后自动更新
export interface CertDeployPlan {
  accountType: string;
  accountConfig: Record<string, any>;
  accountName?: string;
  product: string;
  config: Record<string, any>;
  ownerUid?: number;
  visibility?: 'shared' | 'private';
}

// 云端加速域名当前证书项（用于证书管理弹窗展示）
export interface CloudCertItem {
  id: string;
  name?: string;
  commonName?: string;
  san?: string[];
  issuer?: string;
  notBefore?: string;
  notAfter?: string;
  createdAt?: string;
  source?: 'platform' | 'custom' | 'unknown';
}

// 云端加速域名当前证书信息
export interface DomainCertInfo {
  httpsEnabled?: boolean;
  mode?: string;
  source: 'platform' | 'custom' | 'none' | 'unknown';
  sourceLabel: string;
  certs: CloudCertItem[];
}

// ===== 站点生命周期 / 源站组 / 负载均衡 / 规则 / 安全 / 四层 通用返回结构 =====
export interface ZoneSummary {
  zoneId: string;
  zoneName: string;
  status?: string;
  area?: string;
  type?: string;
  paused?: boolean;
  nameServers?: string[];
  [k: string]: any;
}

export interface PagedResult<T> {
  total: number;
  list: T[];
}

export interface OriginGroupItem {
  groupId: string;
  name: string;
  type?: string;
  records?: any[];
  hostHeader?: string;
  [k: string]: any;
}

export interface LoadBalancerItem {
  instanceId: string;
  name: string;
  type?: string;
  originGroups?: any[];
  [k: string]: any;
}

export interface RuleItem {
  ruleId?: string;
  configId?: string;
  ruleName: string;
  status?: string;
  enabled?: boolean;
  rules?: any[];
  [k: string]: any;
}

export interface SecurityIpGroupItem {
  groupId: number;
  name: string;
  content?: string[];
  [k: string]: any;
}

export interface L4ProxyItem {
  proxyId: string;
  name: string;
  area?: string;
  [k: string]: any;
}

// 统一高级域名配置：各服务商只回填自身支持的字段，未实现的字段留空
export interface AdvancedDomainConfig {
  https?: boolean;
  forceHttps?: boolean;
  http2?: boolean;
  http3?: boolean;
  hsts?: boolean;
  hstsMaxAge?: number;
  tlsMinVersion?: string;
  compression?: boolean;
  ignoreQuery?: boolean;
  followRedirect?: boolean;
  originTimeout?: number;
  originSni?: string;
  ipRateLimit?: number;
  areaBan?: string[];
  urlAuth?: { type: string; key?: string; ttl?: number } | null;
}

export const ADVANCED_CONFIG_FIELDS = [
  'https', 'forceHttps', 'http2', 'http3', 'hsts', 'hstsMaxAge', 'tlsMinVersion',
  'compression', 'ignoreQuery', 'followRedirect', 'originTimeout', 'originSni',
  'ipRateLimit', 'areaBan', 'urlAuth',
] as const;

export type AdvancedConfigField = (typeof ADVANCED_CONFIG_FIELDS)[number];

// 按能力拆分的组合式接口：厂商按自身能力实现，CdnProvider 保持向后兼容
export interface CdnCoreProvider {
  getError(): string;
  check(): Promise<boolean>;
  createDomain(domain: string, origin: string, originType: string, serviceArea: string, zoneId?: string | null): Promise<string | false>;
  getDomainCname(domain: string): Promise<string | false>;
  listDomains(): Promise<CdnDomainItem[] | false>;
  deleteDomain(domain: string): Promise<boolean>;
  setDomainStatus(domain: string, status: string): Promise<boolean>;
  updateOrigin(domain: string, origin: string, originType: string, originHost: string, originProtocol: string, httpPort: number, httpsPort: number): Promise<boolean>;
  setCacheRules(domain: string, rules: any[]): Promise<boolean>;
  setHttps(domain: string, enabled: boolean, forceRedirect: boolean): Promise<boolean>;
  getZoneSetting?(zoneId: string): Promise<Record<string, any> | false>;
  updateZoneSetting?(zoneId: string, zoneConfig: Record<string, any>): Promise<boolean>;
  getZones?(): Promise<any[]>;
  setZoneId?(zoneId: string): void;
  purge?(urls: string[], type: 'url' | 'dir'): Promise<string | false>;
  preheat?(urls: string[]): Promise<string | false>;
  getAccess?(domain: string): Promise<Record<string, any> | false>;
  setAccess?(domain: string, config: Record<string, any>): Promise<boolean>;
  supportsFreeCert?(): boolean;
  applyFreeCert?(domain: string): Promise<FreeCertResult>;
  checkFreeCert?(domain: string): Promise<FreeCertResult>;
  getCertScope?(domain: string): Promise<CertScope | false>;
  getCertDeployPlan?(domain: string, scope: CertScope): Promise<CertDeployPlan | false>;
  getDomainCertInfo?(domain: string): Promise<DomainCertInfo | false>;
  listDomainCertInfos?(domains: string[]): Promise<Record<string, DomainCertInfo> | false>;
}

// 统一高级域名配置与日志下载（传统 CDN 为主，EO/ESA 可按需实现）
export interface CdnAdvancedConfigProvider {
  getAdvancedConfig?(domain: string): Promise<Partial<AdvancedDomainConfig> | false>;
  setAdvancedConfig?(domain: string, patch: Partial<AdvancedDomainConfig>): Promise<boolean>;
  listDomainLogs?(domain: string, startTime: string, endTime: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
}

export interface CdnSiteLifecycleProvider {
  createZone?(params: Record<string, any>): Promise<ZoneSummary | false>;
  deleteZone?(zoneId: string): Promise<boolean>;
  setZonePaused?(zoneId: string, paused: boolean): Promise<boolean>;
  getZonePaused?(zoneId: string): Promise<boolean | false>;
  identifyZone?(zoneName: string): Promise<Record<string, any> | false>;
  verifyOwnership?(zoneId: string, domain?: string): Promise<Record<string, any> | false>;
  checkCnameStatus?(zoneId: string, recordNames: string[]): Promise<any[] | false>;
  getSiteNs?(zoneId: string): Promise<string[] | false>;
  getSiteProperties?(zoneId: string): Promise<Record<string, any> | false>;
  modifyZone?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  exportZoneConfig?(zoneId: string, types?: string[]): Promise<string | false>;
  importZoneConfig?(zoneId: string, content: string): Promise<string | false>;
  getZoneConfigImportResult?(zoneId: string, taskId: string): Promise<Record<string, any> | false>;
  updateSiteVanityNS?(zoneId: string, nsList: string[] | string): Promise<boolean>;
  runEsaApi?(action: string, params: Record<string, any>): Promise<Record<string, any> | false>;
  checkSiteName?(siteName: string): Promise<{ passed: boolean; reason?: string } | false>;
  updateSiteAccessType?(zoneId: string, accessType: string): Promise<boolean>;
  updateSiteCoverage?(zoneId: string, coverage: string): Promise<boolean>;
  updateSiteNameExclusive?(zoneId: string, enable: boolean): Promise<boolean>;
  getSiteNameExclusive?(zoneId: string): Promise<boolean | false>;
  listPlanInstances?(): Promise<any[] | false>;
  bindZoneToPlan?(zoneId: string, planId: string): Promise<boolean>;
}

export interface CdnOriginGroupProvider {
  listOriginGroups?(zoneId: string, page?: number, size?: number): Promise<PagedResult<OriginGroupItem> | false>;
  createOriginGroup?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateOriginGroup?(zoneId: string, groupId: string, params: Record<string, any>): Promise<boolean>;
  deleteOriginGroup?(zoneId: string, groupId: string): Promise<boolean>;
  listLoadBalancers?(zoneId: string, page?: number, size?: number): Promise<PagedResult<LoadBalancerItem> | false>;
  createLoadBalancer?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateLoadBalancer?(zoneId: string, instanceId: string, params: Record<string, any>): Promise<boolean>;
  deleteLoadBalancer?(zoneId: string, instanceId: string): Promise<boolean>;
  getLoadBalancerHealth?(zoneId: string, instanceId: string): Promise<any[] | false>;
}

export interface CdnRuleEngineProvider {
  getRulesSetting?(): Promise<Record<string, any> | false>;
  listRules?(zoneId: string): Promise<RuleItem[] | false>;
  listRulesPaged?(zoneId: string, page?: number, size?: number): Promise<PagedResult<RuleItem> | false>;
  createRule?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateRule?(zoneId: string, ruleId: string, params: Record<string, any>): Promise<boolean>;
  deleteRules?(zoneId: string, ruleIds: string[]): Promise<boolean>;
  setRulePriority?(zoneId: string, ruleIds: string[]): Promise<boolean>;
  getZoneCustomVariables?(zoneId: string): Promise<Record<string, any> | false>;
  setZoneCustomVariables?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  getAvailableRuleActions?(): Promise<any[] | false>;
}

export interface CdnEdgeFunctionProvider {
  listFunctions?(zoneId: string): Promise<any[] | false>;
  createFunction?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateFunction?(zoneId: string, functionId: string, params: Record<string, any>): Promise<boolean>;
  deleteFunction?(zoneId: string, functionId: string): Promise<boolean>;
  getFunctionRuntime?(zoneId: string, functionId: string): Promise<Record<string, any> | false>;
  handleFunctionRuntime?(zoneId: string, functionId: string, params: Record<string, any>): Promise<boolean>;
  listFunctionReplicas?(zoneId: string, functionId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createFunctionReplica?(zoneId: string, functionId: string, params: Record<string, any>): Promise<boolean>;
  updateFunctionReplica?(zoneId: string, functionId: string, params: Record<string, any>): Promise<boolean>;
  deleteFunctionReplicas?(zoneId: string, functionId: string, replicaNames: string[]): Promise<boolean>;
  listFunctionBindings?(zoneId: string, functionId: string): Promise<any[] | false>;
  modifyFunctionBindings?(zoneId: string, functionId: string, params: Record<string, any>): Promise<boolean>;
  listFunctionRules?(zoneId: string): Promise<any[] | false>;
  createFunctionRule?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateFunctionRule?(zoneId: string, ruleId: string, params: Record<string, any>): Promise<boolean>;
  deleteFunctionRules?(zoneId: string, ruleIds: string[]): Promise<boolean>;
  listKvNamespaces?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createKvNamespace?(zoneId: string, namespace: string, remark?: string): Promise<boolean>;
  updateKvNamespace?(zoneId: string, namespace: string, remark?: string): Promise<boolean>;
  deleteKvNamespace?(zoneId: string, namespace: string): Promise<boolean>;
  kvGet?(zoneId: string, namespace: string, keys: string[]): Promise<any[] | false>;
  kvPut?(zoneId: string, namespace: string, key: string, value: string, expiration?: number, ttl?: number): Promise<boolean>;
  kvDelete?(zoneId: string, namespace: string, keys: string[]): Promise<boolean>;
  kvList?(zoneId: string, namespace: string, prefix?: string, cursor?: string, limit?: number): Promise<Record<string, any> | false>;
}

export interface CdnVersionApiProvider {
  listEnvironments?(zoneId: string): Promise<any[] | false>;
  listConfigGroupVersions?(zoneId: string, groupId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  getConfigGroupVersionDetail?(zoneId: string, versionId: string): Promise<Record<string, any> | false>;
  createConfigGroupVersion?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  deployConfigGroupVersion?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  getDeployHistory?(zoneId: string, envId: string): Promise<PagedResult<any> | false>;
  setZoneWorkMode?(zoneId: string, infos: any[]): Promise<boolean>;
  listApiServices?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createApiService?(zoneId: string, service: Record<string, any>): Promise<string | false>;
  updateApiService?(zoneId: string, service: Record<string, any>): Promise<boolean>;
  deleteApiService?(zoneId: string, id: string): Promise<boolean>;
  listApiResources?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createApiResource?(zoneId: string, resource: Record<string, any>): Promise<string | false>;
  updateApiResource?(zoneId: string, resource: Record<string, any>): Promise<boolean>;
  deleteApiResource?(zoneId: string, id: string): Promise<boolean>;
}

export interface CdnLogsProvider {
  listRealtimeLogTasks?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createRealtimeLogTask?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateRealtimeLogTask?(zoneId: string, taskId: string, params: Record<string, any>): Promise<boolean>;
  deleteRealtimeLogTask?(zoneId: string, taskId: string): Promise<boolean>;
  downloadL7Logs?(zoneIds: string[], startTime: string, endTime: string, limit?: number, offset?: number, domains?: string[]): Promise<PagedResult<any> | false>;
  downloadL4Logs?(zoneIds: string[], startTime: string, endTime: string, limit?: number, offset?: number, proxyIds?: string[]): Promise<PagedResult<any> | false>;
  listJsInjectionRules?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createJsInjectionRule?(zoneId: string, rule: Record<string, any>): Promise<string | false>;
  updateJsInjectionRule?(zoneId: string, rule: Record<string, any>): Promise<boolean>;
  deleteJsInjectionRule?(zoneId: string, ruleId: string): Promise<boolean>;
  listClientAttesters?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createClientAttester?(zoneId: string, attester: Record<string, any>): Promise<string | false>;
  updateClientAttester?(zoneId: string, attester: Record<string, any>): Promise<boolean>;
  deleteClientAttester?(zoneId: string, attesterId: string): Promise<boolean>;
  listContentIdentifiers?(page?: number, size?: number): Promise<PagedResult<any> | false>;
  createContentIdentifier?(params: Record<string, any>): Promise<string | false>;
  updateContentIdentifier?(contentId: string, description: string): Promise<boolean>;
  deleteContentIdentifier?(contentId: string): Promise<boolean>;
  listSharedCnames?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createSharedCname?(zoneId: string, prefix: string, description?: string): Promise<string | false>;
  updateSharedCname?(zoneId: string, sharedCname: string, description?: string): Promise<boolean>;
  bindSharedCname?(zoneId: string, bindType: string, maps: any[]): Promise<boolean>;
  deleteSharedCname?(zoneId: string, sharedCname: string): Promise<boolean>;
  listAliasDomains?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createAliasDomain?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  updateAliasDomain?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  setAliasDomainStatus?(zoneId: string, aliasNames: string[], paused: boolean): Promise<boolean>;
  deleteAliasDomain?(zoneId: string, aliasName: string): Promise<boolean>;
  listCustomErrorPages?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createCustomErrorPage?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateCustomErrorPage?(zoneId: string, pageId: string, params: Record<string, any>): Promise<boolean>;
  deleteCustomErrorPage?(zoneId: string, pageId: string): Promise<boolean>;
  listRuleConfigs?(zoneId: string, kind: string, page?: number, size?: number): Promise<PagedResult<RuleItem> | false>;
  upsertRuleConfig?(zoneId: string, kind: string, params: Record<string, any>): Promise<boolean>;
  deleteRuleConfig?(zoneId: string, kind: string, configId: string): Promise<boolean>;
}

export interface CdnSecurityProvider {
  listSecurityIpGroups?(zoneId: string): Promise<SecurityIpGroupItem[] | false>;
  createSecurityIpGroup?(zoneId: string, name: string, content: string[]): Promise<number | false>;
  updateSecurityIpGroup?(zoneId: string, groupId: number, name: string, content: string[], mode?: string): Promise<boolean>;
  deleteSecurityIpGroup?(zoneId: string, groupId: number): Promise<boolean>;
  getSecurityIpGroupContent?(zoneId: string, groupId: number): Promise<string[] | false>;
  getDdosProtection?(zoneId: string): Promise<Record<string, any> | false>;
  setDdosProtection?(zoneId: string, config: Record<string, any>): Promise<boolean>;
  getWafInfo?(zoneId: string): Promise<Record<string, any> | false>;
  setWafInfo?(zoneId: string, config: Record<string, any>): Promise<boolean>;
  getWafTemplate?(zoneId: string, templateId: string): Promise<Record<string, any> | false>;
  deleteWafTemplate?(zoneId: string, templateId: string): Promise<boolean>;
  getWafTemplateBindings?(zoneId: string, templateIds: string[]): Promise<any[] | false>;
  bindWafTemplate?(zoneId: string, templateId: string, entities: string[], operate: string, overWrite?: boolean): Promise<boolean>;
  getOriginProtection?(zoneId: string): Promise<Record<string, any> | false>;
  setOriginProtection?(zoneId: string, config: Record<string, any>): Promise<boolean>;
  confirmOriginAclUpdate?(zoneId: string): Promise<boolean>;
  getOriginAclFamilies?(zoneId: string): Promise<any[] | false>;
}

export interface CdnL4Provider {
  listL4Proxies?(zoneId: string, page?: number, size?: number): Promise<PagedResult<L4ProxyItem> | false>;
  createL4Proxy?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateL4Proxy?(zoneId: string, proxyId: string, params: Record<string, any>): Promise<boolean>;
  setL4ProxyStatus?(zoneId: string, proxyId: string, status: string): Promise<boolean>;
  deleteL4Proxy?(zoneId: string, proxyId: string): Promise<boolean>;
  listL4ProxyRules?(zoneId: string, proxyId: string, page: number, size: number): Promise<PagedResult<any> | false>;
  createL4ProxyRules?(zoneId: string, proxyId: string, rules: any[]): Promise<boolean>;
  updateL4ProxyRules?(zoneId: string, proxyId: string, rules: any[]): Promise<boolean>;
  setL4ProxyRulesStatus?(zoneId: string, proxyId: string, ruleIds: string[], status: string): Promise<boolean>;
  deleteL4ProxyRules?(zoneId: string, proxyId: string, ruleIds: string[]): Promise<boolean>;
}

export interface CdnTaskProvider {
  listPurgeTasks?(zoneId: string | null, page?: number, size?: number): Promise<PagedResult<any> | false>;
  listPrefetchTasks?(zoneId: string | null, page?: number, size?: number): Promise<PagedResult<any> | false>;
  getContentQuota?(zoneId: string): Promise<Record<string, any> | false>;
  getPrefetchOriginLimit?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  setPrefetchOriginLimit?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  getPurgeQuota?(zoneId: string, type: string): Promise<Record<string, any> | false>;
  uploadFile?(zoneId: string, url: string, type: string, taskName: string): Promise<string | false>;
  listUploadTasks?(zoneId: string | null, type?: string): Promise<any[] | false>;
  listPreloadTasks?(zoneId: string | null, page?: number, size?: number): Promise<PagedResult<any> | false>;
  updateDevelopmentMode?(zoneId: string, enable: boolean): Promise<boolean>;
  updateCacheTag?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  blockObject?(zoneId: string, type: string, content: string[], maxage?: number): Promise<string | false>;
  updateTieredCache?(zoneId: string, mode: string): Promise<boolean>;
  topAnalysis?(zoneIds: string[], startTime: string, endTime: string, metricName: string, limit?: number): Promise<any[] | false>;
  timingCacheData?(zoneIds: string[], startTime: string, endTime: string, metricNames: string[]): Promise<any[] | false>;
  getDdosAttackEvents?(zoneIds: string[], startTime: string, endTime: string, limit?: number): Promise<any[] | false>;
  getDdosAttackTop?(zoneIds: string[], startTime: string, endTime: string, metricName: string, limit?: number): Promise<any[] | false>;
  getL4TimingData?(zoneIds: string[], startTime: string, endTime: string, metricNames: string[], interval?: string): Promise<any[] | false>;
  getIpRegion?(ips: string[]): Promise<any[] | false>;
}

export interface CdnMultiPathProvider {
  listMultiPathGatewayRegions?(zoneId: string): Promise<any[] | false>;
  listMultiPathGateways?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createMultiPathGateway?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  getMultiPathGateway?(zoneId: string, gatewayId: string): Promise<Record<string, any> | false>;
  updateMultiPathGateway?(zoneId: string, gatewayId: string, params: Record<string, any>): Promise<boolean>;
  deleteMultiPathGateway?(zoneId: string, gatewayId: string): Promise<boolean>;
  setMultiPathGatewayStatus?(zoneId: string, gatewayId: string, status: string): Promise<boolean>;
  createMultiPathGatewayLine?(zoneId: string, gatewayId: string, params: Record<string, any>): Promise<string | false>;
  getMultiPathGatewayLine?(zoneId: string, gatewayId: string, lineId: string): Promise<Record<string, any> | false>;
  updateMultiPathGatewayLine?(zoneId: string, gatewayId: string, lineId: string, params: Record<string, any>): Promise<boolean>;
  deleteMultiPathGatewayLine?(zoneId: string, gatewayId: string, lineId: string): Promise<boolean>;
  getMultiPathGatewaySecretKey?(zoneId: string): Promise<string | false>;
  createMultiPathGatewaySecretKey?(zoneId: string, secretKey?: string): Promise<boolean>;
  updateMultiPathGatewaySecretKey?(zoneId: string, secretKey: string): Promise<boolean>;
  refreshMultiPathGatewaySecretKey?(zoneId: string): Promise<boolean>;
  getMultiPathGatewayOriginAcl?(zoneId: string, gatewayId: string): Promise<Record<string, any> | false>;
  confirmMultiPathGatewayOriginAcl?(zoneId: string, gatewayId: string, version: number): Promise<boolean>;
}

export interface CdnInferenceProvider {
  listInferenceServices?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createInferenceService?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  updateInferenceService?(zoneId: string, serviceId: string, params: Record<string, any>): Promise<boolean>;
  operateInferenceService?(zoneId: string, serviceId: string, operation: string): Promise<boolean>;
  listInferenceDeploymentRecords?(zoneId: string, serviceId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  getInferenceDeploymentLogs?(zoneId: string, serviceId: string, recordId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  getInferenceMonitorData?(zoneId: string, params: Record<string, any>): Promise<any[] | false>;
  listInferenceApiTokens?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createInferenceApiToken?(zoneId: string, name: string): Promise<Record<string, any> | false>;
  deleteInferenceApiToken?(zoneId: string, tokenId: string): Promise<boolean>;
  listInferenceDomains?(zoneId: string, serviceId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createInferenceDomain?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  operateInferenceDomain?(zoneId: string, params: Record<string, any>): Promise<boolean>;
  listInferenceHardwareSpecifications?(zoneId: string): Promise<any[] | false>;
}

export interface CdnBillingProvider {
  listJitTranscodeTemplates?(zoneId: string, page?: number, size?: number): Promise<PagedResult<any> | false>;
  createJitTranscodeTemplate?(zoneId: string, params: Record<string, any>): Promise<string | false>;
  deleteJitTranscodeTemplates?(zoneId: string, templateIds: string[]): Promise<boolean>;
  getBillingData?(params: Record<string, any>): Promise<any[] | false>;
  listAvailablePlans?(): Promise<any[] | false>;
  createPlan?(params: Record<string, any>): Promise<Record<string, any> | false>;
  createPlanForZone?(zoneId: string, planType: string): Promise<Record<string, any> | false>;
  updatePlan?(planId: string, renewFlag: Record<string, any>): Promise<boolean>;
  renewPlan?(planId: string, period: number, autoUseVoucher?: string): Promise<boolean>;
  upgradePlan?(planId: string, planType: string, autoUseVoucher?: string): Promise<boolean>;
  destroyPlan?(planId: string): Promise<boolean>;
  increasePlanQuota?(planId: string, quotaType: string, quotaNumber: number): Promise<boolean>;
}

export interface CdnProvider
  extends CdnCoreProvider,
    CdnAdvancedConfigProvider,
    CdnSiteLifecycleProvider,
    CdnOriginGroupProvider,
    CdnRuleEngineProvider,
    CdnEdgeFunctionProvider,
    CdnVersionApiProvider,
    CdnLogsProvider,
    CdnSecurityProvider,
    CdnL4Provider,
    CdnTaskProvider,
    CdnMultiPathProvider,
    CdnInferenceProvider,
    CdnBillingProvider {
}
