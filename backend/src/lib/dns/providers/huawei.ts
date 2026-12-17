import { HuaweiCloud } from '../../clients/HuaweiCloud.js';
import { HUAWEI_LINES } from './huaweiLines.js';
import { isSafeRecordId } from '../recordId.js';
import type { DnsProvider, DomainListResult, RecordListResult, RecordInfo } from '../types.js';

export class HuaweiDns implements DnsProvider {
  private client: HuaweiCloud;
  private error = '';
  private domain: string;
  private domainid: string;

  constructor(config: Record<string, any>) {
    this.client = new HuaweiCloud(config.AccessKeyId, config.SecretAccessKey, 'dns.myhuaweicloud.com');
    this.domain = config.domain || '';
    this.domainid = config.domainid || '';
  }

  getError() {
    return this.error;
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

  async getDomainList(KeyWord: string | null = null, PageNumber = 1, PageSize = 20): Promise<DomainListResult | false> {
    const offset = (PageNumber - 1) * PageSize;
    const data = await this.send('GET', '/v2/zones', { offset, limit: PageSize, name: KeyWord ?? undefined });
    if (!data) return false;
    const list = (data.zones || []).map((row: any) => ({
      DomainId: row.id,
      Domain: (row.name || '').replace(/\.$/, ''),
      RecordCount: row.record_num,
    }));
    return { total: data.metadata?.total_count || 0, list };
  }

  async getDomainRecords(
    PageNumber = 1,
    PageSize = 20,
    KeyWord: string | null = null,
    SubDomain: string | null = null,
    Value: string | null = null,
    Type: string | null = null,
    Line: string | null = null,
    Status: string | null = null,
    SortField: string | null = null,
    SortOrder: string | null = null,
  ): Promise<RecordListResult | false> {
    const offset = (PageNumber - 1) * PageSize;
    const query: Record<string, any> = {
      type: Type ?? undefined,
      line_id: Line ?? undefined,
      name: KeyWord ?? undefined,
      offset,
      limit: PageSize,
    };
    if (Status) query.status = Status === '1' ? 'ACTIVE' : 'DISABLE';
    if (SubDomain) {
      query.name = this.getHost(SubDomain);
      query.search_mode = 'equal';
    }
    const allowedSort: Record<string, string> = { Name: 'name', Type: 'type', UpdateTime: 'updated_at' };
    if (SortField && allowedSort[SortField]) {
      query.sort_key = allowedSort[SortField];
      query.sort_dir = String(SortOrder).toLowerCase() === 'desc' ? 'desc' : 'asc';
    }
    if (Value) {
      // ShowRecordSetByZone 不支持 records 查询参数，改为拉取全部页后本地过滤，保证分页总数准确。
      const matched: RecordInfo[] = [];
      const fetchSize = 500;
      const keyword = Value.toLowerCase();
      for (let page = 0; page < 200; page++) {
        const pageOffset = page * fetchSize;
        const data = await this.send('GET', '/v2.1/zones/' + this.domainid + '/recordsets', { ...query, offset: pageOffset, limit: fetchSize });
        if (!data) return false;
        const batch: any[] = Array.isArray(data.recordsets) ? data.recordsets : [];
        for (const row of batch) {
          const item = this.mapRecordset(row);
          if (String(item.Value ?? '').toLowerCase().includes(keyword)) matched.push(item);
        }
        const total = Number(data.metadata?.total_count || 0);
        if (!batch.length) break;
        if (total > 0 ? pageOffset + batch.length >= total : batch.length < fetchSize) break;
      }
      const pageSize = Math.max(1, Number(PageSize) || 20);
      const pageOffset = Math.max(0, (PageNumber - 1) * pageSize);
      return { total: matched.length, list: matched.slice(pageOffset, pageOffset + pageSize) };
    }
    const data = await this.send('GET', '/v2.1/zones/' + this.domainid + '/recordsets', query);
    if (!data) return false;
    const list = (data.recordsets || []).map((row: any) => this.mapRecordset(row));
    return { total: data.metadata?.total_count || 0, list };
  }

  private mapRecordset(row: any): RecordInfo {
    let name = String(row.name || '').slice(0, -(String(row.zone_name || '').length + 1));
    if (name === '') name = '@';
    return {
      RecordId: row.id,
      Domain: (row.zone_name || '').replace(/\.$/, ''),
      Name: name,
      Type: row.type,
      Value: Array.isArray(row.records) ? row.records.join(',') : row.records,
      Line: row.line,
      TTL: row.ttl,
      MX: row.mx ?? null,
      Status: row.status === 'ACTIVE' ? '1' : '0',
      Weight: row.weight ?? null,
      Remark: row.description ?? null,
      UpdateTime: row.updated_at ?? null,
    };
  }

  async getDomainRecordInfo(RecordId: string): Promise<RecordInfo | false> {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const data = await this.send('GET', '/v2.1/zones/' + this.domainid + '/recordsets/' + RecordId);
    if (!data) return false;
    return this.mapRecordset(data);
  }

  async addDomainRecord(Name: string, Type: string, Value: string, Line = 'default_view', TTL = 600, MX = 1, Weight: number | null = null, Remark: string | null = null) {
    const name = this.getHost(Name);
    let value = Value;
    if (Type === 'TXT' && !value.startsWith('"')) value = '"' + value + '"';
    // TXT 值可能自带逗号（如 DKIM/SPF），不可按逗号拆分；仅多值类型按逗号拆分为多条记录
    const records = Type === 'TXT' ? [value] : value.split(',').reverse();
    const params: Record<string, any> = { name, type: Type, records, line: Line, ttl: Number(TTL), description: Remark ?? undefined };
    if (Type === 'MX' && MX !== null && MX !== undefined) params.mx = Number(MX);
    if (Weight && Weight > 0) params.weight = Number(Weight);
    const data = await this.send('POST', '/v2.1/zones/' + this.domainid + '/recordsets', null, params);
    return data && data.id ? String(data.id) : false;
  }

  async updateDomainRecord(RecordId: string, Name: string, Type: string, Value: string, Line = 'default_view', TTL = 600, MX = 1, Weight: number | null = null, Remark: string | null = null) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const name = this.getHost(Name);
    let value = Value;
    if (Type === 'TXT' && !value.startsWith('"')) value = '"' + value + '"';
    // TXT 值可能自带逗号（如 DKIM/SPF），不可按逗号拆分；仅多值类型按逗号拆分为多条记录
    const records = Type === 'TXT' ? [value] : value.split(',').reverse();
    const params: Record<string, any> = { name, type: Type, records, line: Line, ttl: Number(TTL), description: Remark ?? undefined };
    if (Type === 'MX' && MX !== null && MX !== undefined) params.mx = Number(MX);
    if (Weight && Weight > 0) params.weight = Number(Weight);
    return (await this.send('PUT', '/v2.1/zones/' + this.domainid + '/recordsets/' + RecordId, null, params)) !== false;
  }

  async deleteDomainRecord(RecordId: string) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    return (await this.send('DELETE', '/v2.1/zones/' + this.domainid + '/recordsets/' + RecordId)) !== false;
  }

  async setDomainRecordStatus(RecordId: string, Status: string) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    // 状态接口不限定 zone，先确认记录属于当前域名
    if (!(await this.getDomainRecordInfo(RecordId))) return false;
    const params = { status: Status === '1' ? 'ENABLE' : 'DISABLE' };
    return (await this.send('PUT', '/v2.1/recordsets/' + RecordId + '/statuses/set', null, params)) !== false;
  }

  async getRecordLine() {
    // 全量线路（含运营商与地域省市），展示名 => line 标识
    return { ...HUAWEI_LINES };
  }

  async addDomain(Domain: string) {
    const data = await this.send('POST', '/v2/zones', null, { name: Domain });
    return data !== false;
  }

  private getHost(name: string): string {
    let host = name === '@' ? '' : name + '.';
    host += this.domain + '.';
    return host;
  }
}