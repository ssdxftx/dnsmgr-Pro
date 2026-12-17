/**
 * 站点级安全能力表。
 *
 * 后端目前只有「账号级」安全接口（/api/cdn/accounts/:aid/security/*）。
 * EdgeOne / 阿里云 ESA 的 WAF 是模板与规则模型，不是「拦截 / 观察 / 关闭」三态开关，
 * 不能把三态硬套到模板接口上伪造一个站点级开关；其余厂商没有站点级 WAF 接口。
 * 页面据此把开关置灰并说明原因，接口侧也返回明确 400，而不是记一条不会生效的本地状态。
 */
export interface SiteSecurityCapability {
  supported: boolean;
  /** 一律是账号级能力：页面需要明确指向账号级安全配置 */
  scope: 'account';
  reason: string;
}

const CAPABILITIES: Record<string, string> = {
  tencent_edgeone:
    'EdgeOne 的 WAF 由安全策略模板与规则下发（DescribeWebSecurityTemplates / ModifyWebSecurityTemplate），没有站点级拦截/观察/关闭三态开关；请使用账号级安全配置管理模板。',
  aliyun_esa:
    '阿里云 ESA 的 WAF 由阶段与规则组成（ListWafPhases / CreateWafRule），没有站点级拦截/观察/关闭三态开关；请使用账号级安全配置管理规则。',
};

export function siteSecurityCapability(route: string): SiteSecurityCapability {
  const key = String(route || '').toLowerCase();
  const reason =
    CAPABILITIES[key] ||
    '该厂商未提供站点级 WAF 模式与规则开关接口，仅支持账号级安全配置（请在 CDN 账户的安全配置中操作）。';
  return { supported: false, scope: 'account', reason };
}
