import { HuaweiCloud } from '../../clients/HuaweiCloud.js';
import type { CdnProvider, CdnDomainItem, AdvancedDomainConfig } from '../types.js';
import { catalogPath, fileExtensions, normalizeValue, parsePathRule } from '../pathRule.js';
import { mapPool } from '../../util.js';
import { cachedDetail, credentialCacheId } from '../detailCache.js';

const serviceAreaMap: Record<string, string> = {
  mainland_china: 'mainland_china',
  overseas: 'outside_mainland_china',
  global: 'global',
};

function isPlainObject(value: any): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mergeConfig(base: any, patch: any): any {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch;
  const out: Record<string, any> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = isPlainObject(base[key]) && isPlainObject(value) ? mergeConfig(base[key], value) : value;
  }
  return out;
}

function ttlToUnit(seconds: number): { ttl: number; ttl_unit: string } {
  const s = Math.max(0, Math.floor(seconds) || 0);
  if (s <= 0) return { ttl: 0, ttl_unit: 's' };
  if (s % 86400 === 0) return { ttl: s / 86400, ttl_unit: 'd' };
  if (s % 3600 === 0) return { ttl: s / 3600, ttl_unit: 'h' };
  if (s % 60 === 0) return { ttl: s / 60, ttl_unit: 'm' };
  return { ttl: s, ttl_unit: 's' };
}

export class HuaweiCDN implements CdnProvider {
  private client: HuaweiCloud;
  private error = '';
  private cacheId: string;

  constructor(config: Record<string, any>) {
    this.client = new HuaweiCloud(config.AccessKeyId, config.SecretAccessKey, 'cdn.myhuaweicloud.com');
    this.cacheId = credentialCacheId(config.AccessKeyId, config.SecretAccessKey);
  }

  getError() {
    return this.error;
  }

  private async call(method: string, path: string, query?: Record<string, any> | null, params?: Record<string, any> | null): Promise<any> {
    try {
      return await this.client.request(method, path, query, params);
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    return (await this.call('GET', '/v1.0/cdn/domains', { page_size: 1, page_number: 1 })) !== false;
  }

  private async getDomainId(domain: string): Promise<string | null> {
    const data = await this.call('GET', '/v1.0/cdn/domains', { domain_name: domain, page_size: 10, page_number: 1 });
    if (!data) return null;
    for (const d of data.domains || []) {
      if ((d.domain_name || d.DomainName) === domain && d.id) {
        return String(d.id);
      }
    }
    const detail = await this.getDomainDetail(domain);
    return detail?.domain?.id ? String(detail.domain.id) : null;
  }

  private async getDomainDetail(domain: string): Promise<any> {
    return this.call('GET', `/v1.0/cdn/configuration/domains/${domain}`);
  }

  // UpdateDomainFullConfig 是全量更新接口；只提交局部 configs 会把未传入的
  // HSTS/TLS/缓存/防盗链等配置重置。先读取完整配置，再合并本次修改。
  private async getFullConfig(domain: string): Promise<Record<string, any> | null> {
    const data = await this.call('GET', `/v1.1/cdn/configuration/domains/${domain}/configs`);
    if (!data) return null;
    const configs = data.configs || data.Configs;
    return isPlainObject(configs) ? configs : null;
  }

  private async updateDomainConfigs(domain: string, configs: Record<string, any>): Promise<boolean> {
    const current = await this.getFullConfig(domain);
    if (!current) return false;
    return (await this.call('PUT', `/v1.1/cdn/configuration/domains/${domain}/configs`, null, { configs: mergeConfig(current, configs) })) !== false;
  }

  async createDomain(domain: string, origin: string, originType: string, serviceArea: string): Promise<string | false> {
    const sources = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => ({ ip_or_domain: v, origin_type: originType === 'domain' ? 'domain' : 'ipaddr', active_standby: 1 }));
    const body = {
      domain: { domain_name: domain, business_type: 'web', service_area: serviceAreaMap[serviceArea] ?? 'mainland_china', sources },
    };
    if (!(await this.call('POST', '/v1.0/cdn/domains', null, body))) return false;
    // 华为创建后返回域名信息，含 cname；否则轮询详情
    // 创建后 CNAME 由上游异步分配：立即查一次，短暂等待后再查一次即可。
    // 原来 10 次 × 1 秒的同步轮询会让批量接入 50 个域名阻塞约 500 秒。
    for (let i = 0; i < 2; i++) {
      const cname = await this.getDomainCname(domain);
      if (cname) return cname;
      await new Promise((r) => setTimeout(r, 700));
    }
    this.error = '未获取到 CNAME，请稍后在列表刷新重试';
    return false;
  }

  async getDomainCname(domain: string): Promise<string | false> {
    const data = await this.getDomainDetail(domain);
    if (!data) return false;
    const info = data.domain || data;
    return info && info.cname ? String(info.cname) : false;
  }

  async listDomains(): Promise<CdnDomainItem[] | false> {
    const list: CdnDomainItem[] = [];
    let page = 1;
    while (page < 100) {
      const data = await this.call('GET', '/v1.0/cdn/domains', { page_size: 100, page_number: page });
      if (!data) return false;
      const domains = data.domains || [];
      // 域名详情彼此独立，4 并发拉取，避免逐域名串行 N 次请求
      const pageItems = await mapPool(domains, 8, async (d: any) => {
        const name = d.domain_name || d.DomainName || '';
        if (!name) return null;
        const detailKey = this.cacheId ? `huawei:${this.cacheId}:detail:${name}` : '';
        const detail = await cachedDetail(detailKey, 30_000, () => this.getDomainDetail(name));
        const info = detail?.domain || {};
        const sources = info.sources || [];
        const origins: string[] = [];
        let originType = '';
        let originHost = '';
        let httpPort = 80;
        let httpsPort = 443;
        for (const s of sources) {
          if (String(s.priority) === '30') continue; // 备源
          if (s.origin_addr) origins.push(String(s.origin_addr));
          originType = ['ipaddr', 'domain'].includes(s.origin_type) ? s.origin_type : originType;
          if (s.host_name) originHost = String(s.host_name);
          if (s.http_port != null) httpPort = Number(s.http_port);
          if (s.https_port != null) httpsPort = Number(s.https_port);
        }
        return {
          domain: name,
          cname: info.cname || d.cname || '',
          status: String(info.domain_status || d.domain_status || '').toLowerCase() === 'offline' ? 'offline' : 'online',
          area: serviceAreaMap[String(info.service_area || d.service_area || '')] || '',
          origin: origins.join(';'),
          origin_type: originType,
          origin_host: originHost,
          origin_protocol: 'follow',
          http_port: httpPort,
          https_port: httpsPort,
          https_enabled: String(info.https_status || '').toLowerCase() === 'on',
        } as CdnDomainItem;
      });
      list.push(...pageItems.filter((x): x is CdnDomainItem => !!x));
      const total = Number(data.total || 0);
      if (domains.length < 100 || list.length >= total) break;
      page++;
    }
    return list;
  }

  async deleteDomain(domain: string) {
    const id = await this.getDomainId(domain);
    if (!id) {
      this.error = '未找到域名 ID';
      return false;
    }
    return (await this.call('DELETE', `/v1.0/cdn/domains/${id}`)) !== false;
  }

  async setDomainStatus(domain: string, status: string) {
    const id = await this.getDomainId(domain);
    if (!id) {
      this.error = '未找到域名 ID';
      return false;
    }
    const path = status === 'offline' ? `/v1.0/cdn/domains/${id}/disable` : `/v1.0/cdn/domains/${id}/enable`;
    return (await this.call('PUT', path)) !== false;
  }

  async updateOrigin(domain: string, origin: string, originType: string, originHost: string, originProtocol: string, httpPort: number, httpsPort: number) {
    const sources = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => ({
        origin_addr: v,
        origin_type: originType === 'domain' ? 'domain' : 'ipaddr',
        priority: 70,
        http_port: httpPort || 80,
        https_port: httpsPort || 443,
        host_name: originHost || '',
      }));
    const configs: Record<string, any> = { sources };
    if (originProtocol && ['http', 'https', 'follow'].includes(originProtocol)) configs.origin_protocol = originProtocol;
    return this.updateDomainConfigs(domain, configs);
  }

  async setCacheRules(domain: string, rules: any[]) {
    const cacheRules = rules
      .map((r, idx) => {
        const parsed = parsePathRule(r?.path);
        const ttl = Math.max(0, Number(r?.ttl) || 0);
        const { ttl: t, ttl_unit } = ttlToUnit(ttl);
        let match_type = 'all';
        let match_value = '';
        if (parsed.type === 'file_extension') {
          match_type = 'file_extension';
          const exts = fileExtensions(parsed.value);
          if (!exts.length) return null;
          match_value = exts.map((e) => '.' + e).join(',');
        } else if (parsed.type === 'catalog') {
          match_type = 'file_path';
          match_value = catalogPath(parsed.value) + '/';
        } else if (parsed.type === 'full_path') {
          match_type = 'file_path';
          match_value = normalizeValue(parsed.value);
        }
        return { match_type, match_value, ttl: t, ttl_unit, priority: rules.length - idx };
      })
      .filter(Boolean);
    return this.updateDomainConfigs(domain, { cache_rules: cacheRules });
  }

  async setHttps(domain: string, enabled: boolean, forceRedirect: boolean) {
    const configs: Record<string, any> = { https: { https_status: enabled ? 'on' : 'off' } };
    configs.force_redirect = forceRedirect ? { status: 'on', type: 'https', redirect_code: 301 } : { status: 'off', type: 'https', redirect_code: 301 };
    return this.updateDomainConfigs(domain, configs);
  }

  async purge(urls: string[], type: 'url' | 'dir'): Promise<string | false> {
    const data = await this.call('POST', '/v1.0/cdn/content/refresh-tasks', null, {
      refresh_task: { type: type === 'dir' ? 'directory' : 'file', urls },
    });
    if (data === false) return false;
    return 'ok';
  }

  async preheat(urls: string[]): Promise<string | false> {
    const data = await this.call('POST', '/v1.0/cdn/content/preheating-tasks', null, {
      preheating_task: { urls },
    });
    if (data === false) return false;
    return 'ok';
  }


  // ===== 统一高级域名配置 =====
  async getAdvancedConfig(domain: string): Promise<Partial<AdvancedDomainConfig> | false> {
    const cfg = await this.getFullConfig(domain);
    if (!cfg) return false;
    const truthy = (v: any) => v === true || v === 'on' || v === 1 || v === '1' || v === 'true';
    const https = cfg.https || {};
    const fr = cfg.force_redirect || {};
    const hsts = cfg.hsts || {};
    const out: Partial<AdvancedDomainConfig> = {
      https: truthy(https.https_status ?? https.status),
      forceHttps: truthy(fr.status) && String(fr.type || 'https').toLowerCase() === 'https',
      http2: truthy(https.http2 ?? https.http2_enabled),
      compression: truthy(cfg.compress?.status),
      ignoreQuery: truthy(cfg.cache_url_parameter_filter?.status) || String(cfg.cache_url_parameter_filter?.type || '').startsWith('ignore'),
      followRedirect: truthy(cfg.origin_follow302_status),
      originTimeout: cfg.origin_receive_timeout ? Number(cfg.origin_receive_timeout) : undefined,
      originSni: truthy(cfg.sni?.status) ? String(cfg.sni?.server_name || '') : '',
      hsts: truthy(hsts.status),
      ipRateLimit: truthy(cfg.ip_frequency_limit?.status) ? Number(cfg.ip_frequency_limit?.qps) || 0 : 0,
    };
    if (https.tls_version) out.tlsMinVersion = String(Array.isArray(https.tls_version) ? https.tls_version[0] : https.tls_version);
    if (hsts.max_age !== undefined) out.hstsMaxAge = Number(hsts.max_age) || undefined;
    const area = cfg.access_area_filter;
    if (Array.isArray(area) && area.length) {
      out.areaBan = area
        .flatMap((x: any) => String(typeof x === 'string' ? x : x?.area || x?.value || '').split(','))
        .map((x) => x.trim())
        .filter(Boolean);
    }
    if (truthy(cfg.url_auth?.status)) {
      out.urlAuth = { type: String(cfg.url_auth.type || 'A'), key: String(cfg.url_auth.key || ''), ttl: Number(cfg.url_auth.expire_time || cfg.url_auth.ttl) || undefined };
    }
    return out;
  }

  async setAdvancedConfig(domain: string, patch: Partial<AdvancedDomainConfig>): Promise<boolean> {
    if (!patch || typeof patch !== 'object') return false;
    const updates: Record<string, any> = {};
    const onOff = (v: any) => (v === true || v === 'on' || v === 'true' ? 'on' : 'off');
    if (patch.https !== undefined || patch.http2 !== undefined || patch.tlsMinVersion !== undefined) {
      const cur = (await this.getFullConfig(domain))?.https || {};
      const next: Record<string, any> = { ...cur };
      if (patch.https !== undefined) next.https_status = onOff(patch.https);
      if (patch.http2 !== undefined) next.http2 = patch.http2 ? 1 : 0;
      if (patch.tlsMinVersion !== undefined) next.tls_version = String(patch.tlsMinVersion || '');
      updates.https = next;
    }
    if (patch.forceHttps !== undefined) {
      updates.force_redirect = { status: onOff(patch.forceHttps), type: 'https', redirect_code: 301 };
    }
    if (patch.hsts !== undefined || patch.hstsMaxAge !== undefined) {
      updates.hsts = {
        status: onOff(patch.hsts === undefined ? true : patch.hsts),
        max_age: Math.max(0, Math.floor(Number(patch.hstsMaxAge ?? 31536000) || 0)),
        include_subdomains: 'on',
      };
    }
    if (patch.compression !== undefined) updates.compress = { status: onOff(patch.compression) };
    if (patch.ignoreQuery !== undefined) {
      updates.cache_url_parameter_filter = { type: patch.ignoreQuery ? 'ignore_url_params' : 'del_params', value: '' };
    }
    if (patch.followRedirect !== undefined) updates.origin_follow302_status = onOff(patch.followRedirect);
    if (patch.originTimeout !== undefined) {
      updates.origin_receive_timeout = Math.max(5, Math.min(300, Math.floor(Number(patch.originTimeout) || 30)));
    }
    if (patch.originSni !== undefined) {
      const sni = String(patch.originSni || '').trim();
      updates.sni = { status: sni ? 'on' : 'off', server_name: sni };
    }
    if (patch.ipRateLimit !== undefined) {
      const qps = Math.max(0, Math.floor(Number(patch.ipRateLimit) || 0));
      updates.ip_frequency_limit = { status: qps > 0 ? 'on' : 'off', qps };
    }
    if (patch.areaBan !== undefined) {
      const list = Array.isArray(patch.areaBan) ? patch.areaBan.map((x) => String(x).trim()).filter(Boolean) : [];
      updates.access_area_filter = list.map((area) => ({ area, type: 'black' }));
    }
    if (patch.urlAuth !== undefined) {
      const a = patch.urlAuth;
      updates.url_auth = a && a.key
        ? { status: 'on', type: String(a.type || 'A'), key: a.key, expire_time: Math.max(0, Math.floor(Number(a.ttl) || 1800)) }
        : { status: 'off' };
    }
    if (!Object.keys(updates).length) {
      this.error = '没有可下发的华为云 CDN 高级配置字段';
      return false;
    }
    return this.updateDomainConfigs(domain, updates);
  }

  // ===== 刷新 / 预热任务查询（按 task_type 由服务端过滤，保证 total 与分页一致）=====
  async listPurgeTasks(_zoneId: string | null, page = 1, size = 20) {
    const data = await this.call('GET', '/v1.0/cdn/historytasks', {
      task_type: 'refresh',
      page_size: Math.min(10000, size),
      page_number: page,
    });
    if (!data) return false;
    const list = data.tasks || [];
    return { total: Number(data.total ?? list.length), list };
  }

  async listPrefetchTasks(_zoneId: string | null, page = 1, size = 20) {
    const data = await this.call('GET', '/v1.0/cdn/historytasks', {
      task_type: 'preheating',
      page_size: Math.min(10000, size),
      page_number: page,
    });
    if (!data) return false;
    const list = data.tasks || [];
    return { total: Number(data.total ?? list.length), list };
  }

  async getAccess(domain: string): Promise<Record<string, any> | false> {
    const id = await this.getDomainId(domain);
    const out: Record<string, any> = { referer_mode: 'off', referer_list: [], ip_mode: 'off', ip_list: [], ua_list: [] };
    if (id) {
      const referer = await this.call('GET', `/v1.0/cdn/domains/${id}/referer`);
      if (referer && referer !== false) {
        const r = referer.referer || referer;
        const t = Number(r.referer_type || 0);
        out.referer_mode = t === 1 ? 'blacklist' : t === 2 ? 'whitelist' : 'off';
        out.referer_list = String(r.referer_list || '').split(';').filter(Boolean);
      }
      const ipacl = await this.call('GET', `/v1.0/cdn/domains/${id}/ip-acl`);
      if (ipacl && ipacl !== false) {
        const t = Number(ipacl.type || 0);
        out.ip_mode = t === 1 ? 'blacklist' : t === 2 ? 'whitelist' : 'off';
        out.ip_list = Array.isArray(ipacl.ip_list) ? ipacl.ip_list : [];
      }
    }
    const configs = await this.call('GET', `/v1.1/cdn/configuration/domains/${domain}/configs`);
    if (configs && configs !== false) {
      const ua = configs.configs?.user_agent_black_and_white_list;
      if (ua) out.ua_list = Array.isArray(ua.ua_list) ? ua.ua_list : [];
    }
    return out;
  }

  async setAccess(domain: string, config: Record<string, any>): Promise<boolean> {
    const id = await this.getDomainId(domain);
    const refererMode = config.referer_mode || 'off';
    const refererType = refererMode === 'blacklist' ? 1 : refererMode === 'whitelist' ? 2 : 0;
    const refererList = config.referer_list || [];
    if (!id) {
      this.error = '未找到域名 ID';
      return false;
    }
    if ((await this.call('PUT', `/v1.0/cdn/domains/${id}/referer`, null, { referer: { referer_type: refererType, referer_list: refererList.join(';'), include_empty: refererList.length === 0 } })) === false)
      return false;

    const ipMode = config.ip_mode || 'off';
    const ipType = ipMode === 'blacklist' ? 1 : ipMode === 'whitelist' ? 2 : 0;
    if ((await this.call('PUT', `/v1.0/cdn/domains/${id}/ip-acl`, null, { type: ipType, ip_list: config.ip_list || [] })) === false) return false;

    const uaList = config.ua_list || [];
    const uaType = uaList.length ? 1 : 0;
    return this.updateDomainConfigs(domain, { user_agent_black_and_white_list: { type: uaType, ua_list: uaList } });
  }
}