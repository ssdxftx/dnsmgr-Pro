import { TencentCloud } from '../../clients/TencentCloud.js';
import type { DnsProvider, DomainListResult, RecordListResult, RecordInfo } from '../types.js';

const lineCode: Record<string, string> = {
  default: '0',
  unicom: '10=1',
  telecom: '10=0',
  mobile: '10=3',
  edu: '10=2',
  oversea: '3=0',
  btvn: '10=22',
  search: '80=0',
  internal: '7=0',
};

export class Dnspod implements DnsProvider {
  private client: TencentCloud;
  private error = '';
  private domain: string;

  constructor(config: Record<string, any>) {
    this.client = new TencentCloud(
      config.SecretId,
      config.SecretKey,
      'dnspod.tencentcloudapi.com',
      'dnspod',
      '2021-03-23',
    );
    this.domain = config.domain || '';
  }

  getError() {
    return this.error;
  }

  private async send(action: string, param: Record<string, any>): Promise<any> {
    try {
      return await this.client.request(action, param);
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
    const data = await this.send('DescribeDomainList', { Offset: offset, Limit: PageSize, Keyword: KeyWord ?? undefined });
    if (!data) return false;
    const list = (data.DomainList || []).map((row: any) => ({
      DomainId: row.DomainId,
      Domain: row.Name,
      RecordCount: row.RecordCount,
    }));
    return { total: data.DomainCountInfo?.DomainTotal || 0, list };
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
    _SortField: string | null = null,
    _SortOrder: string | null = null,
    GroupId: string | null = null,
  ): Promise<RecordListResult | false> {
    const offset = (PageNumber - 1) * PageSize;
    let action: string;
    const param: Record<string, any> = {};
    if (Status || Value || GroupId) {
      action = 'DescribeRecordFilterList';
      param.Domain = this.domain;
      param.Offset = offset;
      param.Limit = PageSize;
      if (SubDomain) param.SubDomain = SubDomain;
      if (KeyWord) param.Keyword = KeyWord;
      if (Value) param.RecordValue = Value;
      if (Status) param.RecordStatus = [Status === '1' ? 'ENABLE' : 'DISABLE'];
      if (Type) param.RecordType = [this.convertType(Type)];
      if (Line) param.RecordLine = [Line];
      if (GroupId) param.GroupId = [Number(GroupId)];
    } else {
      action = 'DescribeRecordList';
      param.Domain = this.domain;
      param.Offset = offset;
      param.Limit = PageSize;
      param.Keyword = KeyWord ?? undefined;
      param.Subdomain = SubDomain ?? undefined;
      param.RecordType = Type ? this.convertType(Type) : undefined;
      param.RecordLineId = Line ?? undefined;
    }
    const allowedSort: Record<string, string> = { Name: 'name', Type: 'type', LineName: 'line', Value: 'value', UpdateTime: 'updated_on' };
    if (_SortField && allowedSort[_SortField]) {
      param.SortField = allowedSort[_SortField];
      param.SortType = String(_SortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    }
    const data = await this.send(action, param);
    if (!data) {
      if (this.error === '记录列表为空。' || this.error === 'No records on the list.') return { total: 0, list: [] };
      return false;
    }
    const list = (data.RecordList || []).map((row: any) => ({
      RecordId: String(row.RecordId),
      Domain: this.domain,
      Name: row.Name,
      Type: this.convertTypeId(row.Type),
      Value: row.Value,
      Line: row.LineId,
      TTL: row.TTL,
      MX: row.MX ?? null,
      Status: row.Status === 'ENABLE' ? '1' : '0',
      Weight: row.Weight ?? null,
      Remark: row.Remark ?? null,
      UpdateTime: row.UpdatedOn ?? null,
    }));
    return { total: data.RecordCountInfo?.TotalCount || 0, list };
  }

  async getDomainRecordInfo(RecordId: string): Promise<RecordInfo | false> {
    const data = await this.send('DescribeRecord', { Domain: this.domain, RecordId: Number(RecordId) });
    if (!data) return false;
    const r = data.RecordInfo || {};
    return {
      RecordId: String(r.Id),
      Domain: this.domain,
      Name: r.SubDomain,
      Type: this.convertTypeId(r.RecordType),
      Value: r.Value,
      Line: r.RecordLineId,
      TTL: r.TTL,
      MX: r.MX ?? null,
      Status: r.Enabled == 1 ? '1' : '0',
      Weight: r.Weight ?? null,
      Remark: r.Remark ?? null,
      UpdateTime: r.UpdatedOn ?? null,
    };
  }

  async addDomainRecord(Name: string, Type: string, Value: string, Line = '0', TTL = 600, MX = 1, Weight: number | null = null, Remark: string | null = null) {
    const param: Record<string, any> = {
      Domain: this.domain,
      SubDomain: Name,
      RecordType: this.convertType(Type),
      Value,
      RecordLine: Line,
      RecordLineId: lineCode[Line] ?? Line,
      TTL: Number(TTL),
      Weight: Weight ?? undefined,
    };
    if (Type === 'MX') param.MX = Number(MX);
    if (Remark != null) param.Remark = Remark;
    const data = await this.send('CreateRecord', param);
    return data && data.RecordId ? String(data.RecordId) : false;
  }

  async updateDomainRecord(RecordId: string, Name: string, Type: string, Value: string, Line = '0', TTL = 600, MX = 1, Weight: number | null = null, Remark: string | null = null) {
    const param: Record<string, any> = {
      Domain: this.domain,
      RecordId: Number(RecordId),
      SubDomain: Name,
      RecordType: this.convertType(Type),
      Value,
      RecordLine: Line,
      RecordLineId: lineCode[Line] ?? Line,
      TTL: Number(TTL),
      Weight: Weight ?? undefined,
    };
    if (Type === 'MX') param.MX = Number(MX);
    if (Remark != null) param.Remark = Remark;
    return (await this.send('ModifyRecord', param)) !== false;
  }

  async updateDomainRecordRemark(RecordId: string, Remark: string | null): Promise<boolean> {
    return (await this.send('ModifyRecordRemark', { Domain: this.domain, RecordId: Number(RecordId), Remark: Remark ?? '' })) !== false;
  }

  async deleteDomainRecord(RecordId: string) {
    return (await this.send('DeleteRecord', { Domain: this.domain, RecordId: Number(RecordId) })) !== false;
  }

  async setDomainRecordStatus(RecordId: string, Status: string) {
    const s = Status === '1' ? 'ENABLE' : 'DISABLE';
    return (await this.send('ModifyRecordStatus', { Domain: this.domain, RecordId: Number(RecordId), Status: s })) !== false;
  }

  async getDomainRecordLog(PageNumber = 1, PageSize = 20, _KeyWord: string | null = null, _StartDate: string | null = null, _EndDate: string | null = null): Promise<RecordListResult | false> {
    const offset = (Number(PageNumber) - 1) * Number(PageSize);
    const data = await this.send('DescribeDomainLogList', { Domain: this.domain, Offset: offset, Limit: Number(PageSize) });
    if (!data) return false;
    const list = (data.LogList || []).map((row: any) => {
      const text = String(row ?? '');
      // 腾讯云日志格式：时间(IP) 操作内容 Uin:xxx
      const m = /^([^(]+)\(([^)]*)\)\s*(.*?)(?:\s+Uin:.*)?$/.exec(text);
      return {
        RecordId: '',
        Domain: this.domain,
        Name: '',
        Type: '',
        Value: '',
        Line: '',
        TTL: 0,
        MX: null,
        Status: '',
        Weight: null,
        Remark: m ? m[3] : text,
        UpdateTime: m ? m[1].trim() : null,
      };
    });
    return { total: Number(data.TotalCount) || 0, list };
  }

  async getMinTTL(): Promise<number | false> {
    const info = await this.send('DescribeDomain', { Domain: this.domain });
    const ttl = Number(info?.DomainInfo?.TTL);
    if (info && ttl > 0) return ttl;
    const purview = await this.send('DescribeDomainPurview', { Domain: this.domain });
    if (purview) {
      for (const row of purview.PurviewList || []) {
        if (row.Name === '记录 TTL 最低' || row.Name === 'Min TTL value') {
          const n = Number(row.Value);
          if (n > 0) return n;
        }
      }
    }
    return false;
  }

  async getRecordLine() {
    const data = await this.send('DescribeRecordLineCategoryList', { Domain: this.domain });
    if (data) {
      const lines: Record<string, string> = {};
      this.processLineList(lines, data.LineList || []);
      return lines;
    }
    const grade = await this.getRecordLineByGrade();
    if (grade) {
      const lines: Record<string, string> = {};
      for (const row of grade) lines[row.Name] = row.LineId;
      return lines;
    }
    return false;
  }

  private processLineList(list: Record<string, string>, lineList: any[]): void {
    for (const row of lineList || []) {
      let lineId = row.LineId;
      if (lineId === undefined || lineId === null || lineId === '') lineId = 'N.' + row.LineName;
      if (row.Useful && !(lineId in list)) {
        list[row.LineName] = lineId;
        if (row.SubGroup) this.processLineList(list, row.SubGroup);
      }
    }
  }

  private async getRecordLineByGrade(): Promise<any[] | false> {
    const data = await this.send('DescribeRecordLineList', { Domain: this.domain, DomainGrade: '' });
    if (data) {
      const lineList = [...(data.LineList || [])];
      for (const row of data.LineGroupList || []) lineList.push({ Name: row.Name, LineId: row.LineId });
      return lineList;
    }
    return false;
  }

  async addDomain(Domain: string) {
    return (await this.send('CreateDomain', { Domain })) !== false;
  }

  // 域名别名（DNSPod）
  async domainAliasList(): Promise<any[] | false> {
    const data = await this.send('DescribeDomainAliasList', { Domain: this.domain });
    if (data) return data.DomainAliasList || [];
    return false;
  }

  async addDomainAlias(Alias: string): Promise<boolean> {
    return (await this.send('CreateDomainAlias', { Domain: this.domain, DomainAlias: Alias })) !== false;
  }

  async deleteDomainAlias(Id: string): Promise<boolean> {
    return (await this.send('DeleteDomainAlias', { Domain: this.domain, DomainAliasId: Id })) !== false;
  }

  // 解析记录分组（DNSPod）
  async getRecordGroups(): Promise<any[] | false> {
    const data = await this.send('DescribeRecordGroupList', { Domain: this.domain });
    if (data) return data.GroupList || [];
    return false;
  }

  async changeRecordGroup(RecordIdList: string[], GroupId: string): Promise<boolean> {
    return (await this.send('ModifyRecordToGroup', { Domain: this.domain, GroupId: Number(GroupId), RecordId: RecordIdList.join('|') })) !== false;
  }

  private convertType(type: string): string {
    return type === 'REDIRECT_URL' ? '显性URL' : type === 'FORWARD_URL' ? '隐性URL' : type;
  }
  private convertTypeId(type: string): string {
    return type === '显性URL' ? 'REDIRECT_URL' : type === '隐性URL' ? 'FORWARD_URL' : type;
  }
}