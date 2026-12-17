import { Jdcloud } from '../../clients/Jdcloud.js';
import type { DnsProvider, DomainListResult, RecordListResult, RecordInfo } from '../types.js';
import { findRecordById } from '../recordLookup.js';
import { isSafeRecordId } from '../recordId.js';

export class JdcloudDns implements DnsProvider {
  private client: Jdcloud;
  private error = '';
  private domain: string;
  private domainid: string;
  private version = 'v2';
  private region = 'cn-north-1';

  constructor(config: Record<string, any>) {
    this.client = new Jdcloud(config.AccessKeyId, config.AccessKeySecret, 'domainservice.jdcloud-api.com', 'domainservice', this.region);
    this.domain = config.domain || '';
    this.domainid = config.domainid || '';
  }

  getError() {
    return this.error;
  }

  private async send(method: string, action: string, params: Record<string, any> = {}): Promise<any> {
    const path = `/${this.version}/regions/${this.region}${action}`;
    try {
      return await this.client.request(method, path, params);
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    return (await this.getDomainList(null, 1, 20)) !== false;
  }

  async getDomainList(KeyWord: string | null = null, PageNumber = 1, PageSize = 20): Promise<DomainListResult | false> {
    const data = await this.send('GET', '/domain', { pageNumber: PageNumber, pageSize: PageSize, domainName: KeyWord ?? undefined });
    if (!data) return false;
    const list = (data.dataList || []).map((row: any) => ({ DomainId: row.id, Domain: row.domainName, RecordCount: 0 }));
    return { total: data.totalCount || 0, list };
  }

  private mapRow(row: any): RecordInfo {
    let value = row.hostValue;
    if (row.type === 'SRV') value = `${row.mxPriority} ${row.weight} ${row.port} ${row.hostValue}`;
    return {
      RecordId: row.id,
      Domain: this.domain,
      Name: row.hostRecord,
      Type: row.type,
      Value: value,
      Line: Array.isArray(row.viewValue) && row.viewValue.length ? row.viewValue[row.viewValue.length - 1] : row.viewValue,
      TTL: row.ttl,
      MX: row.mxPriority ?? null,
      Status: row.resolvingStatus == '2' ? '1' : '0',
      Weight: row.weight ?? null,
      Remark: null,
      UpdateTime: row.updateTime ? new Date(row.updateTime * 1000).toISOString().slice(0, 19).replace('T', ' ') : null,
    };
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
  ): Promise<RecordListResult | false> {
    const page = Math.max(1, Number(PageNumber) || 1);
    const size = Math.max(1, Math.min(99, Number(PageSize) || 20));
    const search = SubDomain ? SubDomain.toLowerCase() : KeyWord || undefined;
    const advanced = !!(Value || Type || Line || Status);
    let list: RecordInfo[] = [];
    let apiTotal = 0;
    if (advanced) {
      // 高级过滤条件不在厂商接口内，需翻页拉全量后本地筛选，否则只能过滤当前页。
      const all: RecordInfo[] = [];
      for (let p = 1; p <= 200; p++) {
        const query: Record<string, any> = { pageNumber: p, pageSize: 99 };
        if (search) query.search = search;
        const data = await this.send('GET', '/domain/' + this.domainid + '/ResourceRecord', query);
        if (!data) return false;
        const batch = Array.isArray(data.dataList) ? data.dataList : [];
        all.push(...batch.map((row: any) => this.mapRow(row)));
        const total = Number(data.totalCount || 0);
        if (batch.length < 99 || (total > 0 && all.length >= total)) break;
      }
      list = all;
    } else {
      const query: Record<string, any> = { pageNumber: page, pageSize: size };
      if (search) query.search = search;
      const data = await this.send('GET', '/domain/' + this.domainid + '/ResourceRecord', query);
      if (!data) return false;
      apiTotal = Number(data.totalCount || 0);
      list = (data.dataList || []).map((row: any) => this.mapRow(row));
    }
    const rawLength = list.length;
    if (SubDomain) list = list.filter((v) => v.Name.toLowerCase() === SubDomain.toLowerCase());
    if (KeyWord) {
      const kw = KeyWord.toLowerCase();
      list = list.filter((v) => v.Name.toLowerCase().includes(kw) || String(v.Value).toLowerCase().includes(kw));
    }
    if (Value) list = list.filter((v) => v.Value === Value);
    if (Type) list = list.filter((v) => v.Type === Type);
    if (Line) list = list.filter((v) => String(v.Line) === Line);
    if (Status) list = list.filter((v) => v.Status === Status);
    if (advanced) return { total: list.length, list: list.slice((page - 1) * size, page * size) };
    return { total: list.length !== rawLength ? list.length : (apiTotal || list.length), list };
  }

  async getDomainRecordInfo(RecordId: string): Promise<RecordInfo | false> {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    return findRecordById(this, RecordId);
  }

  async addDomainRecord(Name: string, Type: string, Value: string, Line = '-1', TTL = 600, MX = 1, Weight: number | null = null, _Remark: string | null = null) {
    const type = this.convertType(Type);
    const params: Record<string, any> = { hostRecord: Name, type, hostValue: Value, viewValue: Number(Line), ttl: Number(TTL) };
    if (Type === 'MX') params.mxPriority = Number(MX);
    if (Weight !== null && Weight !== undefined) params.weight = Number(Weight);
    if (Type === 'SRV') {
      const values = Value.split(' ');
      params.mxPriority = Number(values[0]);
      params.weight = Number(values[1]);
      params.port = Number(values[2]);
      params.hostValue = values[3];
    }
    const data = await this.send('POST', '/domain/' + this.domainid + '/ResourceRecord', { req: params });
    return data && data.dataList?.id ? String(data.dataList.id) : false;
  }

  async updateDomainRecord(RecordId: string, Name: string, Type: string, Value: string, Line = '-1', TTL = 600, MX = 1, Weight: number | null = null, _Remark: string | null = null) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const type = this.convertType(Type);
    const params: Record<string, any> = { domainName: this.domain, hostRecord: Name, type, hostValue: Value, viewValue: Number(Line), ttl: Number(TTL) };
    if (Type === 'MX') params.mxPriority = Number(MX);
    if (Weight !== null && Weight !== undefined) params.weight = Number(Weight);
    if (Type === 'SRV') {
      const values = Value.split(' ');
      params.mxPriority = Number(values[0]);
      params.weight = Number(values[1]);
      params.port = Number(values[2]);
      params.hostValue = values[3];
    }
    return (await this.send('PUT', '/domain/' + this.domainid + '/ResourceRecord/' + RecordId, { req: params })) !== false;
  }

  async deleteDomainRecord(RecordId: string) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    return (await this.send('DELETE', '/domain/' + this.domainid + '/ResourceRecord/' + RecordId)) !== false;
  }

  async setDomainRecordStatus(RecordId: string, Status: string) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const params = { action: Status === '1' ? 'enable' : 'disable' };
    return (await this.send('PUT', '/domain/' + this.domainid + '/ResourceRecord/' + RecordId + '/status', params)) !== false;
  }

  private async getDomainInfo(): Promise<any | false> {
    const data = await this.send('GET', '/domain', { domainId: Number(this.domainid) });
    if (!data || !Array.isArray(data.dataList) || !data.dataList.length) return false;
    return data.dataList[0];
  }

  private collectLines(list: Record<string, string>, rows: any[]): void {
    for (const row of rows || []) {
      if (!row || row.disabled) continue;
      const value = String(row.value ?? '');
      const label = String(row.label ?? '');
      if (value && label && !(label in list)) list[label] = value;
      if (row.children && Array.isArray(row.children)) this.collectLines(list, row.children);
    }
  }

  async getRecordLine() {
    const info = await this.getDomainInfo();
    if (info) {
      const data = await this.send('GET', '/domain/' + this.domainid + '/viewTree', { packId: info.packId, viewId: '0' });
      if (data && Array.isArray(data.data)) {
        const list: Record<string, string> = {};
        this.collectLines(list, data.data);
        if (Object.keys(list).length) return list;
      }
    }
    return {
      默认: '-1',
      电信: '1',
      联通: '2',
      移动: '3',
      海外: '4',
    };
  }

  async addDomain(Domain: string) {
    return (await this.send('POST', '/domain', { packId: 0, domainName: Domain })) !== false;
  }

  private convertType(type: string): string {
    return type === 'REDIRECT_URL' ? 'EXPLICIT_URL' : type === 'FORWARD_URL' ? 'IMPLICIT_URL' : type;
  }
}