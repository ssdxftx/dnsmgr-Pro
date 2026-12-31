import { Cdnetworks } from '../../clients/Cdnetworks.js';
import type { CdnProvider, CdnDomainItem } from '../types.js';
import { catalogPath, fileExtensions, normalizeValue, parsePathRule } from '../pathRule.js';

function ttlString(seconds: number): string {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s <= 0) return '0s';
  if (s % 86400 === 0) return s / 86400 + 'd';
  if (s % 3600 === 0) return s / 3600 + 'h';
  if (s % 60 === 0) return s / 60 + 'm';
  return s + 's';
}

export class CdnetworksCDN implements CdnProvider {
  protected client: Cdnetworks;
  protected contractId: string;
  protected itemId: string;
  protected error = '';

  constructor(config: Record<string, any>, providerEndpoint = 'api.cdnetworks.com') {
    // 固定官方 API 主机。Endpoint 不得由账户配置覆盖，否则普通用户可借助
    // 自定义 CDN 账户把服务端变成内网 HTTPS 探测/请求代理。
    const endpoint = String(process.env.DNSMGR_CDNETWORKS_ENDPOINT || providerEndpoint).trim() || providerEndpoint;
    this.client = new Cdnetworks(config.AccessKey, config.SecretKey, endpoint);
    this.contractId = config.ContractId || '';
    this.itemId = config.ItemId || '10';
  }

  getError() {
    return this.error;
  }

  protected parse(text: string): any {
    try {
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  }

  protected async call(method: string, path: string, body?: Record<string, any> | null): Promise<any> {
    try {
      const res = await this.client.request(method, path, body);
      const json = this.parse(res.body);
      if (res.status >= 200 && res.status < 300) return json ?? true;
      const msg = json?.errorMessages || json?.message || json?.Message || 'http_code=' + res.status;
      this.error = String(msg);
      return false;
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    try {
      const res = await this.client.request('GET', '/cdnw/api/domain/example.com');
      // 2xx/3xx 表示凭据与接口正常；404 表示凭据有效但测试域名不存在
      return (res.status >= 200 && res.status < 400) || res.status === 404;
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async createDomain(domain: string, origin: string, originType: string, serviceArea: string): Promise<string | false> {
    const body = {
      version: '1.0.0',
      'contract-id': this.contractId,
      'item-id': this.itemId,
      'domain-name': domain,
      'origin-config': { 'origin-ips': origin, 'default-origin-host-header': domain, 'origin-port': '80' },
      'header-of-clientip': 'X-Forwarded-For',
      comment: domain,
      'accelerate-no-china': false,
    };
    try {
      const res = await this.client.request('POST', '/cdnw/api/domain', body);
      if (res.status !== 202 && !(res.status >= 200 && res.status < 300)) {
        const json = this.parse(res.body);
        this.error = String(json?.errorMessages || json?.message || 'http_code=' + res.status);
        return false;
      }
      const cname = res.headers['cname'];
      if (cname) return cname;
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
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
    const data = await this.call('GET', `/cdnw/api/domain/${encodeURIComponent(domain)}`);
    if (!data || data === true) return false;
    return data.cname ? String(data.cname) : false;
  }

  protected pick(item: any, ...keys: string[]): any {
    for (const k of keys) {
      if (item && item[k] !== undefined && item[k] !== null) return item[k];
    }
    return undefined;
  }

  // 解析各家可能返回的列表外壳：数组、domain-summaryList、domain-list、domains、list
  protected extractList(data: any): any[] | null {
    if (!data || data === true) return null;
    if (Array.isArray(data)) return data;
    for (const key of ['domain-summaryList', 'domain-summary-list', 'domainList', 'domain-list', 'domains', 'list', 'items']) {
      const v = (data as any)[key];
      if (Array.isArray(v)) return v;
      if (v && Array.isArray(v.list)) return v.list;
    }
    return null;
  }

  protected mapItem(d: any): CdnDomainItem | null {
    const name = String(this.pick(d, 'domain-name', 'domainName', 'name', 'domain') || '').trim();
    if (!name) return null;
    const enabled = this.pick(d, 'enabled', 'Enabled');
    const statusRaw = String(this.pick(d, 'status', 'Status', 'domain-status') || '').toLowerCase();
    const offline =
      enabled === false || enabled === 'false' || statusRaw.includes('disable') || statusRaw.includes('off') || statusRaw.includes('stop');
    const originRaw = this.pick(d, 'origin-ips', 'originIps', 'origin', 'src-ip', 'origins');
    const origin = Array.isArray(originRaw) ? originRaw.join(';') : String(originRaw || '').replace(/,/g, ';');
    return {
      domain: name,
      cname: String(this.pick(d, 'cname', 'Cname', 'cname-domain') || ''),
      status: offline ? 'offline' : 'online',
      origin,
      origin_type: '',
      origin_host: String(this.pick(d, 'origin-host', 'originHost', 'default-origin-host-header') || ''),
      origin_protocol: 'follow',
      http_port: 80,
      https_port: 443,
      https_enabled: false,
      force_redirect: false,
    };
  }

  async listDomains(): Promise<CdnDomainItem[] | false> {
    // CDNetworks / 网宿同源，但域名列表路径在公开文档里存在多个版本：逐个尝试，
    // 命中任一返回结构即视为成功，全部失败时给出明确错误。
    for (const path of ['/cdnw/api/domainlist', '/cdnw/api/domain']) {
      const data = await this.call('GET', path);
      if (data === false) continue;
      const list = this.extractList(data);
      if (!list) continue;
      const out: CdnDomainItem[] = [];
      for (const d of list) {
        const item = this.mapItem(d);
        if (item) out.push(item);
      }
      return out;
    }
    this.error = 'CDNetworks 暂不支持域名列表同步，请在接入时手动填写';
    return false;
  }

  async deleteDomain(domain: string) {
    return (await this.call('DELETE', `/api/domain/${encodeURIComponent(domain)}`)) !== false;
  }

  async setDomainStatus(domain: string, status: string) {
    const action = status === 'offline' ? 'disable' : 'enable';
    return (await this.call('PUT', `/api/domain/${encodeURIComponent(domain)}/${action}`, {})) !== false;
  }

  async updateOrigin(domain: string, origin: string, originType: string, originHost: string, originProtocol: string, httpPort: number, httpsPort: number) {
    const ok = await this.call('PUT', `/api/domain/property/${encodeURIComponent(domain)}`, {
      'origin-config': { 'origin-ips': origin, 'origin-host': originHost || '', 'origin-port': String(httpPort || 80) },
    });
    if (ok === false) return false;
    const proto = originProtocol === 'https' ? 'https' : originProtocol === 'follow' ? 'follow' : 'http';
    return (await this.call('PUT', `/api/config/back2originrewrite/${encodeURIComponent(domain)}`, { backToOriginRewriteRule: { protocol: proto, port: String(httpPort || 80) } })) !== false;
  }

  async setCacheRules(domain: string, rules: any[]) {
    const behaviors = rules
      .map((r) => {
        const parsed = parsePathRule(r?.path);
        const behavior: Record<string, any> = {
          'cache-ttl': ttlString(r?.ttl),
          'ignore-cache-control': 'false',
          'is-respect-server': 'false',
          'ignore-letter-case': 'false',
          'reload-manage': 'if-modified-since',
          priority: '10',
          'ignore-authentication-header': 'false',
        };
        if (parsed.type === 'file_extension') {
          const exts = fileExtensions(parsed.value);
          if (!exts.length) return null;
          behavior['file-type'] = exts.join(';');
        } else if (parsed.type === 'catalog') {
          behavior.directory = catalogPath(parsed.value) + '/';
        } else if (parsed.type === 'full_path') {
          behavior['specify-url-pattern'] = normalizeValue(parsed.value);
        } else {
          behavior['custom-pattern'] = 'all';
        }
        return behavior;
      })
      .filter(Boolean)
      .reverse();
    return (await this.call('PUT', `/api/config/cachetime/${encodeURIComponent(domain)}`, { 'cache-time-behaviors': behaviors })) !== false;
  }

  async setHttps(domain: string, enabled: boolean, forceRedirect: boolean) {
    const rules: any[] = [];
    if (enabled && forceRedirect) {
      rules.push({
        'path-pattern': '.*',
        'ignore-letter-case': 'true',
        'publish-type': 'Cache',
        'before-value': '^http://([^/]+/.*)',
        'after-value': '301:https://$1',
        'rewrite-type': 'before',
        priority: '10',
      });
    }
    return (await this.call('PUT', `/api/config/InnerRedirect/${encodeURIComponent(domain)}`, { 'rewrite-rule-settings': rules })) !== false;
  }

  async purge(urls: string[], type: 'url' | 'dir'): Promise<string | false> {
    const body = type === 'dir' ? { dirs: urls, 'dir-action': 'delete' } : { urls, 'url-action': 'delete' };
    const data = await this.call('POST', '/ccm/purge/ItemIdReceiver', body);
    if (data === false) return false;
    return data && data.itemId ? String(data.itemId) : 'ok';
  }

  async preheat(urls: string[]): Promise<string | false> {
    const data = await this.call('POST', '/cdn/prefetches', { name: 'preheat_' + Date.now(), fileList: urls.map((url) => ({ url })) });
    if (data === false) return false;
    return data && data.itemId ? String(data.itemId) : 'ok';
  }

  async getAccess(domain: string): Promise<Record<string, any> | false> {
    const data = await this.call('GET', `/api/config/visitcontrol/${encodeURIComponent(domain)}`);
    if (!data || data === true) return false;
    const rules = data.visitControlRules || [];
    const out: Record<string, any> = { referer_mode: 'off', referer_list: [], ip_mode: 'off', ip_list: [], ua_list: [] };
    for (const r of rules) {
      if (r.refererControlRule) {
        const rc = r.refererControlRule;
        if (rc.validDomain) {
          out.referer_mode = 'whitelist';
          out.referer_list = String(rc.validDomain).split(';').filter(Boolean);
        } else if (rc.invalidDomain) {
          out.referer_mode = 'blacklist';
          out.referer_list = String(rc.invalidDomain).split(';').filter(Boolean);
        }
      }
      if (r.ipControlRule) {
        const ic = r.ipControlRule;
        if (ic.allowedIps) {
          out.ip_mode = 'whitelist';
          out.ip_list = String(ic.allowedIps).split(';').filter(Boolean);
        } else if (ic.forbiddenIps) {
          out.ip_mode = 'blacklist';
          out.ip_list = String(ic.forbiddenIps).split(';').filter(Boolean);
        }
      }
      if (r.uaControlRule) {
        const uc = r.uaControlRule;
        out.ua_list = String(uc.invalidUserAgents || uc.validUserAgents || '')
          .split(';')
          .filter(Boolean);
      }
    }
    return out;
  }

  async setAccess(domain: string, config: Record<string, any>): Promise<boolean> {
    const current = await this.call('GET', `/api/config/visitcontrol/${encodeURIComponent(domain)}`);
    const existing = current && current !== true ? current.visitControlRules || [] : [];
    const rules: any[] = existing
      .filter((r: any) => !r.ipControlRule && !r.uaControlRule && !r.refererControlRule)
      .map((r: any) => ({ ...r }));

    const refererMode = config.referer_mode || 'off';
    if (refererMode !== 'off') {
      const rc: Record<string, any> = { allowNullReferer: (config.referer_list || []).length === 0 ? 'true' : 'false' };
      if (refererMode === 'whitelist') rc.validDomain = (config.referer_list || []).join(';');
      else rc.invalidDomain = (config.referer_list || []).join(';');
      rules.push({ 'custom-pattern': 'all', 'control-action': '403', priority: '10', 'referer-control-rule': rc });
    }
    const ipMode = config.ip_mode || 'off';
    if (ipMode !== 'off') {
      const ic: Record<string, any> = {};
      if (ipMode === 'whitelist') ic.allowedIps = (config.ip_list || []).join(';');
      else ic.forbiddenIps = (config.ip_list || []).join(';');
      rules.push({ 'custom-pattern': 'all', 'control-action': '403', priority: '10', 'ip-control-rule': ic });
    }
    const uaList = config.ua_list || [];
    if (uaList.length) {
      rules.push({ 'custom-pattern': 'all', 'control-action': '403', priority: '10', 'ua-control-rule': { invalidUserAgents: uaList.join(';') } });
    }
    return (await this.call('PUT', `/api/config/visitcontrol/${encodeURIComponent(domain)}`, { 'visit-control-rules': rules })) !== false;
  }
}