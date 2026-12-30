import { domainToASCII } from 'node:url';
import { Cloudflare } from '../../clients/Cloudflare.js';
import type { DnsProvider, DomainListResult, RecordListResult, RecordInfo } from '../types.js';
import { isSafeRecordId } from '../recordId.js';

export class CloudflareDns implements DnsProvider {
  private client: Cloudflare;
  private error = '';
  private domain: string;

  constructor(private config: Record<string, any>) {
    const auth = config.auth !== undefined ? Number(config.auth) : /^[0-9a-f]+$/i.test(config.apikey) ? 0 : 1;
    this.client = new Cloudflare(config.email, config.apikey, auth);
    this.domain = config.domain || '';
  }

  getError() {
    return this.error;
  }

  private async send(method: Parameters<Cloudflare['request']>[0], path: string, params?: Record<string, any>, body?: Record<string, any>): Promise<any> {
    try {
      return await this.client.request(method, path, params, body);
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    return (await this.getDomainList(null, 1, 20)) !== false;
  }

  private domainAscii(): string {
    try {
      return domainToASCII(this.domain) || this.domain;
    } catch {
      return this.domain;
    }
  }

  async getDomainList(KeyWord: string | null = null, PageNumber = 1, PageSize = 20): Promise<DomainListResult | false> {
    const params: Record<string, any> = { page: PageNumber, per_page: PageSize };
    if (KeyWord) params.name = KeyWord;
    const data = await this.send('GET', '/zones', params);
    if (!data) return false;
    const list = (data.result || []).map((row: any) => ({ DomainId: row.id, Domain: row.name, RecordCount: 0 }));
    return { total: data.result_info?.total_count || 0, list };
  }

  async getDomainRecords(
    PageNumber = 1,
    PageSize = 20,
    KeyWord: string | null = null,
    SubDomain: string | null = null,
    Value: string | null = null,
    Type: string | null = null,
    Line: string | null = null,
    _Status: string | null = null,
    SortField: string | null = null,
    SortOrder: string | null = null,
  ): Promise<RecordListResult | false> {
    if (Value) KeyWord = Value;
    const params: Record<string, any> = { type: Type ?? undefined, search: KeyWord ?? undefined, page: PageNumber, per_page: PageSize };
    if (SubDomain) {
      const ascii = this.domainAscii();
      params.name = SubDomain === '@' ? ascii : SubDomain + '.' + ascii;
    }
    if (Line) params.proxied = Line === '1' ? 'true' : 'false';
    const allowedSort: Record<string, string> = { Name: 'name', Type: 'type', LineName: 'proxied', Value: 'content' };
    if (SortField && allowedSort[SortField]) {
      params.order = allowedSort[SortField];
      params.direction = String(SortOrder).toLowerCase() === 'desc' ? 'desc' : 'asc';
    }
    const data = await this.send('GET', '/zones/' + this.config.domainid + '/dns_records', params);
    if (!data) return false;
    const list = (data.result || []).map((row: any) => this.extractRow(row));
    return { total: data.result_info?.total_count || 0, list };
  }

  private extractRow(row: any): RecordInfo {
    let name = this.extractName(row.name || '');
    const status = name.endsWith('_pause') ? '0' : '1';
    // 先剥离 _pause 再还原根记录：暂停的根记录存为 __root___pause，剥离后应为 @
    if (status === '0') name = name.slice(0, -6);
    if (name === '__root__') name = '@';
    let value = row.content || '';
    if (row.type === 'SRV') {
      const d = row.data || {};
      if (d.priority !== undefined && d.priority !== null && d.port !== undefined) {
        value = `${d.priority} ${d.weight ?? 0} ${d.port} ${d.target ?? ''}`.trim();
      } else if (row.priority !== undefined && row.priority !== null && !/^\d+\s+\d+\s+\d+\s+\S+/.test(String(value).trim())) {
        value = row.priority + ' ' + value;
      }
    }
    const type = row.type === 'URI' ? 'REDIRECT_URL' : row.type;
    if (row.type === 'URI') value = String(row.data?.target ?? row.content ?? '');
    return {
      RecordId: row.id,
      Domain: this.domain,
      Name: name,
      Type: type,
      Value: value,
      Line: row.proxied ? '1' : '0',
      TTL: row.ttl,
      MX: row.priority ?? null,
      Status: status,
      Weight: null,
      Remark: row.comment ?? null,
      UpdateTime: row.modified_on ?? null,
    };
  }

  async getDomainRecordInfo(RecordId: string): Promise<RecordInfo | false> {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    const data = await this.send('GET', '/zones/' + this.config.domainid + '/dns_records/' + RecordId);
    if (!data || !data.result) return false;
    return this.extractRow(data.result);
  }

  async addDomainRecord(Name: string, Type: string, Value: string, Line = '0', TTL = 600, MX = 1, _Weight: number | null = null, Remark: string | null = null) {
    if (Type === 'SRV' && !this.srvNameParts(Name)) {
      this.error = 'SRV 记录名需形如 _service._proto';
      return false;
    }
    const ascii = this.domainAscii();
    const name = Name === '@' ? ascii : Name + '.' + ascii;
    const body: Record<string, any> = { name, type: this.convertType(Type), content: Value, proxied: Line === '1', ttl: Number(TTL), comment: Remark ?? null };
    if (Type === 'MX') body.priority = Number(MX);
    if (Type === 'CAA' || Type === 'SRV' || this.isUrlType(Type)) {
      delete body.content;
      body.data = this.convertValue(Value, Type, Name);
    }
    const data = await this.send('POST', '/zones/' + this.config.domainid + '/dns_records', undefined, body);
    return data && data.result?.id ? String(data.result.id) : false;
  }

  private wireRecordName(Name: string, paused: boolean): string {
    let base = String(Name || '').trim();
    if (base.endsWith('_pause')) base = base.slice(0, -6);
    if (base === '__root__') base = '@';
    if (paused) base = (base === '@' ? '__root__' : base) + '_pause';
    return base === '@' ? this.domainAscii() : base + '.' + this.domainAscii();
  }

  async updateDomainRecord(RecordId: string, Name: string, Type: string, Value: string, Line = '0', TTL = 600, MX = 1, _Weight: number | null = null, Remark: string | null = null, pausedState?: boolean) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    if (Type === 'SRV' && !this.srvNameParts(Name)) {
      this.error = 'SRV 记录名需形如 _service._proto';
      return false;
    }
    // 暂停状态由名称后缀表达；编辑时沿用当前状态，避免提交剥离后的名称把记录静默启用。
    const current = await this.getDomainRecordInfo(RecordId);
    const paused = pausedState === undefined ? (current ? current.Status === '0' : false) : pausedState;
    // URI 记录的列表/详情只保留 target。若用户没有重新填写「优先级 权重 目标」，
    // 更新前取回原始 data，沿用现有 priority/weight，避免被 convertValue 的默认值 10/1 覆盖。
    if (this.isUrlType(Type) && !this.parseUrlValue(Value)) {
      const raw = await this.send('GET', '/zones/' + this.config.domainid + '/dns_records/' + RecordId);
      const d = raw && raw.result && raw.result.data;
      if (d && d.target !== undefined && d.target !== null) {
        Value = `${d.priority ?? 10} ${d.weight ?? 1} ${String(Value ?? '').trim()}`;
      } else if (current && this.isUrlType(current.Type)) {
        this.error = '无法读取当前 URI 记录，已取消更新以避免丢失优先级/权重';
        return false;
      }
    }
    const name = this.wireRecordName(Name, paused);
    const body: Record<string, any> = { name, type: this.convertType(Type), content: Value, proxied: Line === '1', ttl: Number(TTL), comment: Remark ?? null };
    if (Type === 'MX') body.priority = Number(MX);
    if (Type === 'CAA' || Type === 'SRV' || this.isUrlType(Type)) {
      delete body.content;
      body.data = this.convertValue(Value, Type, Name);
    }
    return (await this.send('PATCH', '/zones/' + this.config.domainid + '/dns_records/' + RecordId, undefined, body)) !== false;
  }

  async deleteDomainRecord(RecordId: string) {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    return (await this.send('DELETE', '/zones/' + this.config.domainid + '/dns_records/' + RecordId)) !== false;
  }

  async updateDomainRecordRemark(RecordId: string, Remark: string | null): Promise<boolean> {
    if (!isSafeRecordId(RecordId)) { this.error = '记录ID格式不正确'; return false; }
    // Cloudflare 支持给记录打 comment，直接 PATCH 只改备注，不动内容/线路/TTL
    return (await this.send('PATCH', '/zones/' + this.config.domainid + '/dns_records/' + RecordId, undefined, { comment: Remark ?? null })) !== false;
  }

  async setDomainRecordStatus(RecordId: string, Status: string) {
    const info = await this.getDomainRecordInfo(RecordId);
    if (!info) return false;
    // URI 记录的 extractRow 只保留了 data.target，启停回写前需取回原始 data 里的优先级/权重，
    // 否则 updateDomainRecord 的 convertValue 会回退成默认 10/1，静默改写用户配置。
    let value = info.Value;
    if (this.isUrlType(info.Type)) {
      const raw = await this.send('GET', '/zones/' + this.config.domainid + '/dns_records/' + RecordId);
      const d = raw && raw.result && raw.result.data;
      if (d && d.target !== undefined && d.target !== null) {
        value = `${d.priority ?? 10} ${d.weight ?? 1} ${d.target}`;
      }
    }
    let name = Status === '1' ? info.Name.replace(/_pause/g, '') : info.Name + '_pause';
    if (name === '__root__') name = '@';
    else if (name === '@_pause') name = '__root___pause';
    return (await this.updateDomainRecord(RecordId, name, info.Type, value, info.Line, info.TTL, info.MX ?? 1, info.Weight, info.Remark, Status !== '1')) !== false;
  }

  async getRecordLine() {
    return { 仅DNS: '0', 已代理: '1' };
  }

  async addDomain(Domain: string) {
    const data = await this.send('POST', '/zones', undefined, { name: Domain });
    return data !== false;
  }

  private convertType(type: string): string {
    const dict: Record<string, string> = { REDIRECT_URL: 'URI', FORWARD_URL: 'URI' };
    return dict[type] || type;
  }

  private isUrlType(type: string): boolean {
    return type === 'REDIRECT_URL' || type === 'FORWARD_URL';
  }

  private srvNameParts(name: string): { service: string; proto: string; name: string } | null {
    const labels = String(name || '').trim().replace(/\.+$/, '').split('.').filter(Boolean);
    if (labels.length < 2 || !labels[0] || !labels[1]) return null;
    const rest = labels.slice(2).join('.');
    return { service: labels[0], proto: labels[1], name: rest || '@' };
  }

  private parseUrlValue(value: string): { priority: number; weight: number; target: string } | null {
    const m = String(value ?? '').trim().match(/^(\d+)\s+(\d+)\s+(.+)$/s);
    return m
      ? { priority: Number(m[1]), weight: Number(m[2]), target: m[3].trim() }
      : null;
  }

  private convertValue(value: string, type: string, name?: string): Record<string, any> {
    if (this.isUrlType(type)) {
      // Cloudflare URI 记录要求 data.target；允许用户填写「优先级 权重 目标」，
      // 仅填写目标时使用 Cloudflare 的默认优先级和权重。
      return this.parseUrlValue(value) ?? { priority: 10, weight: 1, target: String(value ?? '').trim() };
    }
    const arr = value.split(' ');
    if (type === 'SRV') {
      const parts = this.srvNameParts(name || '') || { service: '', proto: '', name: '@' };
      const srv = arr.length > 3
        ? { priority: Number(arr[0]), weight: Number(arr[1]), port: Number(arr[2]), target: arr.slice(3).join(' ') }
        : { weight: Number(arr[0]), port: Number(arr[1]), target: arr.slice(2).join(' ') };
      return { ...srv, service: parts.service, proto: parts.proto, name: parts.name };
    }
    if (type === 'CAA') {
      return { flags: Number(arr[0]), tag: arr[1], value: (arr[2] || '').replace(/^"|"$/g, '') };
    }
    return {};
  }

  private extractName(fullName: string): string {
    const domainAscii = this.domainAscii();
    if (fullName === domainAscii || fullName === this.domain) return '@';
    if (fullName.endsWith('.' + domainAscii)) return fullName.slice(0, -(domainAscii.length + 1));
    if (fullName.endsWith('.' + this.domain)) return fullName.slice(0, -(this.domain.length + 1));
    return fullName;
  }
}
