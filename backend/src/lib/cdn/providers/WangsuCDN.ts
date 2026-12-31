import { CdnetworksCDN } from './CdnetworksCDN.js';
import type { CdnDomainItem } from '../types.js';

// 网宿（ChinaNetCenter）与 CDNetworks 共用 CNC-HMAC-SHA256 鉴权，
// 但网宿 OpenAPI 的域名接口为 /api/domain（没有 /cdnw 前缀），
// 创建域名需传 service-type，且合同号/产品号均为可选。
export class WangsuCDN extends CdnetworksCDN {
  constructor(config: Record<string, any>) {
    super(
      {
        ...config,
        // 仅在账户显式填写时透传，不沿用 CDNetworks 的默认合同号/产品号
        ContractId: config.ContractId || '',
        ItemId: config.ItemId || '',
      },
      'open.chinanetcenter.com',
    );
    if (!config.ItemId) this.itemId = '';
  }

  async check() {
    try {
      const res = await this.client.request('GET', '/api/domain/example.com');
      // 2xx/3xx 表示凭据与接口正常；404 表示凭据有效但测试域名不存在
      return (res.status >= 200 && res.status < 400) || res.status === 404;
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async createDomain(domain: string, origin: string, originType: string, serviceArea: string): Promise<string | false> {
    const body: Record<string, any> = {
      version: '1.0.0',
      'domain-name': domain,
      // 网宿必填加速类型；本系统按网页加速接入
      'service-type': 'web',
      'origin-config': { 'origin-ips': origin, 'default-origin-host-header': domain, 'origin-port': '80' },
      'header-of-clientip': 'X-Forwarded-For',
      comment: domain,
      'accelerate-no-china': serviceArea === 'overseas' || serviceArea === 'outside_chinese_mainland' ? 'true' : 'false',
    };
    if (this.contractId) body['contract-id'] = this.contractId;
    if (this.itemId) body['item-id'] = this.itemId;
    try {
      const res = await this.client.request('POST', '/api/domain', body);
      if (res.status !== 202 && !(res.status >= 200 && res.status < 300)) {
        const json = this.parse(res.body);
        this.error = String(json?.message || json?.errorMessages || 'http_code=' + res.status);
        return false;
      }
      const cname = res.headers['cname'];
      if (cname) return cname;
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
    // 创建后 CNAME 由上游异步分配：立即查一次，短暂等待后再查一次即可。
    for (let i = 0; i < 2; i++) {
      const cname = await this.getDomainCname(domain);
      if (cname) return cname;
      await new Promise((r) => setTimeout(r, 700));
    }
    this.error = '未获取到 CNAME，请稍后在列表刷新重试';
    return false;
  }

  async getDomainCname(domain: string): Promise<string | false> {
    const data = await this.call('GET', `/api/domain/${encodeURIComponent(domain)}`);
    if (!data || data === true) return false;
    return data.cname ? String(data.cname) : false;
  }

  // 网宿域名列表：/api/domainlist 带属性（cname / origin-ips / enabled），
  // 旧版 /api/domain 只有 domain-list（domain-name / domain-id），作为回退。
  async listDomains(): Promise<CdnDomainItem[] | false> {
    for (const path of ['/api/domainlist', '/api/domain']) {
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
    return false;
  }
}
