import { BaiduCloud } from '../../clients/BaiduCloud.js';
import type { DnsProvider, DomainListResult, RecordListResult, RecordInfo } from '../types.js';
import { isSafeRecordId } from '../recordId.js';

export class BaiduDns implements DnsProvider {
  /** 厂商接口无分页参数：列表由本地切片，按 ID 查找时一次取全量即可，避免逐页重复请求 */
  readonly clientPaged = true;
  private client: BaiduCloud;
  private error = '';
  private domain: string;

  constructor(config: Record<string, any>) {
    this.client = new BaiduCloud(config.AccessKeyId ?? config.accessKeyId, config.SecretAccessKey ?? config.secretAccessKey, 'dns.baidubce.com');
    this.domain = config.domain || '';
  }

  getError() {
    return this.error;
  }

  private clientToken(): string {
    return Math.random().toString(16).slice(2) + Date.now().toString(16);
  }

  private relativeName(row: any): string {
    const rr = row.rr;
    if (rr !== undefined && rr !== null && rr !== '') return String(rr);
    const full = String(row.name || '').replace(/\.$/, '');
    const zone = String(row.zone_name || this.domain || '').replace(/\.$/, '');
    if (!zone) return full;
    const lowerFull = full.toLowerCase();
    const lowerZone = zone.toLowerCase();
    if (lowerFull === lowerZone) return '@';
    if (lowerFull.endsWith('.' + lowerZone)) return full.slice(0, full.length - zone.length - 1);
    return full;
  }

  private async send(method: string, path: string, query?: Record<string, any> | null, params?: Record<string, any> | null): Promise<any> {
    try {
      return await this.client.request(method, path, query, params);
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    return (await this.getDomainList(null, 1, 20)) !== false;
  }

  async getDomainList(KeyWord: string | null = null, _PageNumber = 1, _PageSize = 20): Promise<DomainListResult | false> {
    const data = await this.send('GET', '/v1/dns/zone', { name: KeyWord ?? undefined });
    if (!data) return false;
    const list = (data.zones || []).map((row: any) => ({
      DomainId: row.id,
      Domain: (row.name || '').replace(/\.$/, ''),
      RecordCount: 0,
    }));
    return { total: list.length, list };
  }

  async getDomainRecords(
    _PageNumber = 1,
    _PageSize = 20,
    KeyWord: string | null = null,
    SubDomain: string | null = null,
    Value: string | null = null,
    Type: string | null = null,
    _Line: string | null = null,
    Status: string | null = null,
  ): Promise<RecordListResult | false> {
    const query: Record<string, any> = {};
    if (SubDomain) query.rr = SubDomain.toLowerCase();
    const data = await this.send('GET', '/v1/dns/zone/' + this.domain + '/record', query);
    if (!data) return false;
    let list = (data.records || []).map((row: any) => ({
      RecordId: row.id,
      Domain: this.domain,
      Name: this.relativeName(row),
      Type: row.type,
      Value: row.value,
      Line: row.line,
      TTL: row.ttl,
      MX: row.priority ?? null,
      Status: row.status === 'running' ? '1' : '0',
      Weight: null,
      Remark: row.description ?? null,
      UpdateTime: null,
    }));
    if (SubDomain) list = list.filter((v: any) => String(v.Name).toLowerCase() === SubDomain.toLowerCase());
    else {
      if (KeyWord) list = list.filter((v: any) => (v.Name || '').includes(KeyWord) || (v.Value || '').includes(KeyWord));
      if (Value) list = list.filter((v: any) => v.Value === Value);
      if (Type) list = list.filter((v: any) => v.Type === Type);
      if (Status) list = list.filter((v: any) => v.Status === Status);
    }
    const total = list.length;
    const page = Math.max(1, Number(_PageNumber) || 1);
    const size = Math.max(1, Number(_PageSize) || 20);
    return { total, list: list.slice((page - 1) * size, page * size) };
  }

  async getDomainRecordInfo(RecordId: string): Promise<RecordInfo | false> {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const data = await this.send('GET', '/v1/dns/zone/' + this.domain + '/record', { id: RecordId });
    if (!data || !data.records?.length) return false;
    const r = data.records[0];
    return {
      RecordId: r.id,
      Domain: this.domain,
      Name: this.relativeName(r),
      Type: r.type,
      Value: r.value,
      Line: r.line,
      TTL: r.ttl,
      MX: r.priority ?? null,
      Status: r.status === 'running' ? '1' : '0',
      Weight: null,
      Remark: r.description ?? null,
      UpdateTime: null,
    };
  }

  async addDomainRecord(Name: string, Type: string, Value: string, Line = 'default', TTL = 600, MX = 1, _Weight: number | null = null, Remark: string | null = null): Promise<string | false> {
    const params: Record<string, any> = { rr: Name, type: Type, value: Value, line: Line, ttl: Number(TTL), description: Remark ?? undefined };
    if (Type === 'MX') params.priority = Number(MX);
    const data = await this.send('POST', '/v1/dns/zone/' + this.domain + '/record', { clientToken: this.clientToken() }, params);
    if (data === false) return false;
    // 百度 BCE DNS 创建记录接口不返回记录 ID，成功时返回占位标识
    return data && data.id ? String(data.id) : 'ok';
  }

  async updateDomainRecord(RecordId: string, Name: string, Type: string, Value: string, Line = 'default', TTL = 600, MX = 1, _Weight: number | null = null, Remark: string | null = null) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const params: Record<string, any> = { rr: Name, type: Type, value: Value, line: Line, ttl: Number(TTL), description: Remark ?? undefined };
    if (Type === 'MX') params.priority = Number(MX);
    return (await this.send('PUT', '/v1/dns/zone/' + this.domain + '/record/' + RecordId, { clientToken: this.clientToken() }, params)) !== false;
  }

  async deleteDomainRecord(RecordId: string) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    return (await this.send('DELETE', '/v1/dns/zone/' + this.domain + '/record/' + RecordId, { clientToken: this.clientToken() })) !== false;
  }

  async setDomainRecordStatus(RecordId: string, Status: string) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const q: Record<string, any> = { clientToken: this.clientToken() };
    q[Status === '1' ? 'enable' : 'disable'] = '';
    return (await this.send('PUT', '/v1/dns/zone/' + this.domain + '/record/' + RecordId, q)) !== false;
  }

  async getRecordLine() {
    return {
      默认: 'default',
      电信: 'ct',
      联通: 'cnc',
      移动: 'cmnet',
      教育网: 'edu',
      '搜索引擎(百度)': 'search',
    };
  }

  async addDomain(Domain: string) {
    return (await this.send('POST', '/v1/dns/zone', { clientToken: this.clientToken(), name: Domain })) !== false;
  }
}