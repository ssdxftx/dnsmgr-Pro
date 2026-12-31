import { Volcengine } from '../../clients/Volcengine.js';
import type { CdnProvider, CdnDomainItem, AdvancedDomainConfig } from '../types.js';
import { catalogPath, fileExtensions, normalizeValue, parsePathRule } from '../pathRule.js';

const regionMap: Record<string, string> = {
  chinese_mainland: 'mainland_china',
  mainland: 'mainland_china',
  global: 'global',
  outside_chinese_mainland: 'overseas',
  overseas: 'overseas',
};
const instanceTypeMap: Record<string, string> = { ip: 'ipaddr', domain: 'domain' };
const serviceRegionMap: Record<string, string> = {
  mainland_china: 'chinese_mainland',
  mainland: 'chinese_mainland',
  overseas: 'outside_chinese_mainland',
  outside_chinese_mainland: 'outside_chinese_mainland',
  global: 'global',
};

// 换行分隔的 URL 列表：剔除元素内的换行符，避免注入额外刷新/预热目标
function sanitizeUrlList(urls: string[]): string {
  return (urls || []).map((u) => String(u).replace(/[\r\n]+/g, '').trim()).filter(Boolean).join('\n');
}

export class VolcengineCDN implements CdnProvider {
  private client: Volcengine;
  private error = '';

  constructor(config: Record<string, any>) {
    this.client = new Volcengine(config.AccessKeyId, config.SecretAccessKey, 'cdn.volcengineapi.com', 'cdn', '2021-03-01', 'cn-north-1');
  }

  getError() {
    return this.error;
  }

  private async send(action: string, param: Record<string, any>): Promise<any> {
    try {
      return await this.client.request('POST', action, param);
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    return (await this.send('ListCdnDomains', { PageNum: 1, PageSize: 1 })) !== false;
  }

  private buildOriginLines(origin: string, originType: string, originHost: string, httpPort: number, httpsPort: number, project?: string): any[] {
    const instanceType = originType === 'domain' ? 'domain' : 'ip';
    return origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => ({
        OriginType: 'primary',
        InstanceType: instanceType,
        Address: v,
        HttpPort: String(httpPort || 80),
        HttpsPort: String(httpsPort || 443),
        OriginHost: originHost || '',
        Weight: '100',
      }));
  }

  async createDomain(domain: string, origin: string, originType: string, serviceArea: string): Promise<string | false> {
    const param = {
      Domain: domain,
      ServiceType: 'web',
      Project: 'default',
      // 官方枚举为小写：http / https / followclient
      OriginProtocol: 'http',
      ServiceRegion: serviceRegionMap[serviceArea] || 'chinese_mainland',
      Origin: [
        {
          OriginAction: {
            OriginLines: this.buildOriginLines(origin, originType, domain, 80, 443),
          },
        },
      ],
    };
    if (!(await this.send('AddCdnDomain', param))) return false;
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
    const data = await this.send('DescribeCdnConfig', { Domain: domain });
    if (!data) return false;
    const cfg = data.DomainConfig || data;
    return cfg && cfg.Cname ? String(cfg.Cname) : false;
  }

  async listDomains(): Promise<CdnDomainItem[] | false> {
    const list: CdnDomainItem[] = [];
    let pageNum = 1;
    const pageSize = 100;
    while (pageNum < 50) {
      const data = await this.send('ListCdnDomains', { PageNum: pageNum, PageSize: pageSize });
      if (!data) return false;
      const items = data.Item || data.Domains || [];
      for (const d of items) {
        const cfg = d.DomainConfig || d;
        list.push(this.mapDomain(cfg));
      }
      const total = Number(data.Total || 0);
      if (items.length < pageSize || list.length >= total) break;
      pageNum++;
    }
    return list;
  }

  private mapDomain(cfg: any): CdnDomainItem {
    const origins: string[] = [];
    let port = 0;
    let originType = '';
    let originHost = '';
    const originRule = Array.isArray(cfg.Origin) ? cfg.Origin[0] : null;
    const originLines = originRule?.OriginAction?.OriginLines || [];
    for (const line of originLines) {
      if (line.OriginType === 'backup') continue;
      if (line.Address) origins.push(String(line.Address));
      if (!port && line.HttpPort) port = Number(line.HttpPort);
      originType = instanceTypeMap[String(line.InstanceType || '')] || originType;
      if (line.OriginHost) originHost = String(line.OriginHost);
    }
    const https = cfg.HTTPS || {};
    const fr = https.ForcedRedirect || {};
    return {
      domain: cfg.Domain || '',
      cname: cfg.Cname || '',
      status: String(cfg.Status || '').toLowerCase() === 'offline' ? 'offline' : 'online',
      area: regionMap[String(cfg.ServiceRegion || cfg.ServiceArea || '')] || '',
      origin: origins.join(';'),
      origin_type: originType,
      origin_host: originHost || cfg.OriginHost || '',
      origin_protocol: 'follow',
      http_port: port || 80,
      https_port: 443,
      https_enabled: https.Switch === true || https.Switch === 'true',
      force_redirect: fr.EnableForcedRedirect === true || fr.EnableForcedRedirect === 'true',
    };
  }

  async deleteDomain(domain: string) {
    return (await this.send('DeleteCdnDomain', { Domain: domain })) !== false;
  }

  async setDomainStatus(domain: string, status: string) {
    const action = status === 'offline' ? 'StopCdnDomain' : 'StartCdnDomain';
    return (await this.send(action, { Domain: domain })) !== false;
  }

  async getOriginLines(domain: string): Promise<any[] | null> {
    const data = await this.send('DescribeCdnConfig', { Domain: domain });
    if (!data) return null;
    const cfg = data.DomainConfig || data;
    return cfg.Origin?.[0]?.OriginAction?.OriginLines || [];
  }

  async updateOrigin(domain: string, origin: string, originType: string, originHost: string, originProtocol: string, httpPort: number, httpsPort: number) {
    const param: Record<string, any> = {
      Domain: domain,
      Origin: [
        {
          OriginAction: {
            OriginLines: this.buildOriginLines(origin, originType, originHost, httpPort, httpsPort),
          },
        },
      ],
    };
    const protoMap: Record<string, string> = { http: 'http', https: 'https', follow: 'followclient' };
    param.OriginProtocol = protoMap[originProtocol] ?? 'http';
    return (await this.send('UpdateCdnConfig', param)) !== false;
  }

  async setCacheRules(domain: string, rules: any[]) {
    const caches = rules
      .map((r) => {
        const parsed = parsePathRule(r?.path);
        const ttl = Math.max(0, Number(r?.ttl) || 0);
        let object = 'directory';
        let value = '/';
        if (parsed.type === 'file_extension') {
          object = 'filetype';
          value = fileExtensions(parsed.value).join(',');
          if (!value) return null;
        } else if (parsed.type === 'catalog') {
          object = 'directory';
          value = catalogPath(parsed.value) + '/';
        } else if (parsed.type === 'full_path') {
          object = 'path';
          value = normalizeValue(parsed.value);
        }
        return {
          Condition: { ConditionRule: [{ Object: object, Type: 'url', Operator: 'match', Value: value }] },
          CacheAction: { Action: ttl ? 'cache' : 'no-cache', Ttl: ttl },
        };
      })
      .filter(Boolean)
      .reverse();
    return (await this.send('UpdateCdnConfig', { Domain: domain, Cache: caches })) !== false;
  }

  async setHttps(domain: string, enabled: boolean, forceRedirect: boolean) {
    const https: Record<string, any> = { Switch: enabled, ForcedRedirect: { EnableForcedRedirect: forceRedirect, StatusCode: '301' } };
    return (await this.send('UpdateCdnConfig', { Domain: domain, HTTPS: https })) !== false;
  }

  async purge(urls: string[], type: 'url' | 'dir'): Promise<string | false> {
    const data = await this.send('SubmitRefreshTask', { Type: type === 'dir' ? 'dir' : 'file', Urls: sanitizeUrlList(urls) });
    if (!data) return false;
    return data.TaskID ? String(data.TaskID) : 'ok';
  }

  async preheat(urls: string[]): Promise<string | false> {
    const data = await this.send('SubmitPreloadTask', { Urls: sanitizeUrlList(urls) });
    if (!data) return false;
    return data.TaskID ? String(data.TaskID) : 'ok';
  }


  // ===== 统一高级域名配置 =====
  async getAdvancedConfig(domain: string): Promise<Partial<AdvancedDomainConfig> | false> {
    const data = await this.send('DescribeCdnConfig', { Domain: domain });
    if (!data) return false;
    const cfg = data.DomainConfig || data;
    const https = cfg.HTTPS || cfg.Https || {};
    const fr = https.ForcedRedirect || https.ForceRedirect || {};
    const hsts = https.Hsts || cfg.Hsts;
    const out: Partial<AdvancedDomainConfig> = {
      https: https.Switch === true || https.Switch === 'true' || https.Switch === 'on',
      forceHttps: fr.EnableForcedRedirect === true || fr.EnableForcedRedirect === 'true' || fr.Switch === 'on',
      http2: https.HTTP2 === true || https.HTTP2 === 'on' || cfg.HTTP2 === true,
      // HTTP/3 对应顶层 Quic 配置
      http3: cfg.Quic?.Switch === true || cfg.Quic?.Switch === 'on',
      compression: cfg.Compression?.Switch === true || cfg.Compression?.Switch === 'on',
      followRedirect: cfg.FollowRedirect === true || cfg.FollowRedirect === 'on',
    };
    if (hsts) {
      out.hsts = hsts.Switch === true || hsts.Switch === 'on' || hsts.Status === 'on';
      // HSTS 字段为 Ttl（秒）/ Subdomain（include|exclude）
      const ttl = Number(hsts.Ttl ?? hsts.MaxAge);
      if (Number.isFinite(ttl) && ttl > 0) out.hstsMaxAge = ttl;
    }
    // 回源超时：Timeout { Switch, TimeoutRules: [{ TimeoutAction: { TcpTimeout, HttpTimeout, HttpFirstByteTimeout } }] }
    const timeoutAction = cfg.Timeout?.TimeoutRules?.[0]?.TimeoutAction;
    if (timeoutAction) {
      const t = Number(timeoutAction.HttpTimeout ?? timeoutAction.HttpFirstByteTimeout);
      if (Number.isFinite(t) && t > 0) out.originTimeout = t;
    }
    const area = cfg.AreaAccessRule;
    if (area && area.Switch !== false) {
      const list = area.Area || area.Areas || area.AreaList || [];
      if (Array.isArray(list) && list.length) out.areaBan = list.map((x: any) => String(x));
    }
    return out;
  }

  async setAdvancedConfig(domain: string, patch: Partial<AdvancedDomainConfig>): Promise<boolean> {
    if (!patch || typeof patch !== 'object') return false;
    const data = await this.send('DescribeCdnConfig', { Domain: domain });
    if (!data) return false;
    const cfg = data.DomainConfig || data;
    const updates: Record<string, any> = { Domain: domain };
    const https: Record<string, any> = { ...(cfg.HTTPS || cfg.Https || {}) };
    let httpsTouched = false;
    if (patch.https !== undefined) { https.Switch = !!patch.https; httpsTouched = true; }
    if (patch.forceHttps !== undefined) {
      https.ForcedRedirect = { ...(https.ForcedRedirect || https.ForceRedirect || {}), EnableForcedRedirect: !!patch.forceHttps, StatusCode: '301' };
      httpsTouched = true;
    }
    if (patch.http2 !== undefined) { https.HTTP2 = !!patch.http2; httpsTouched = true; }
    if (patch.hsts !== undefined || patch.hstsMaxAge !== undefined) {
      const prev = https.Hsts || cfg.Hsts || {};
      const sec = Math.max(0, Math.floor(Number(patch.hstsMaxAge ?? prev.Ttl ?? prev.MaxAge ?? 31536000) || 0));
      https.Hsts = {
        ...prev,
        Switch: patch.hsts === undefined ? true : !!patch.hsts,
        Ttl: sec,
        Subdomain: prev.Subdomain || 'exclude',
      };
      delete https.Hsts.MaxAge;
      httpsTouched = true;
    }
    if (httpsTouched) updates.HTTPS = https;
    if (patch.http3 !== undefined) {
      const cur = cfg.Quic && typeof cfg.Quic === 'object' ? cfg.Quic : {};
      updates.Quic = { ...cur, Switch: !!patch.http3 };
    }
    if (patch.compression !== undefined) {
      updates.Compression = { ...(cfg.Compression || {}), Switch: !!patch.compression };
    }
    if (patch.followRedirect !== undefined) updates.FollowRedirect = !!patch.followRedirect;
    if (patch.originTimeout !== undefined) {
      const sec = Math.max(5, Math.min(300, Math.floor(Number(patch.originTimeout) || 30)));
      const cur = cfg.Timeout && typeof cfg.Timeout === 'object' ? cfg.Timeout : {};
      const rules = Array.isArray(cur.TimeoutRules) && cur.TimeoutRules.length ? cur.TimeoutRules : [{}];
      const nextRules = rules.map((r: any, i: number) => {
        if (i > 0) return r;
        const action = { ...(r?.TimeoutAction || {}) };
        if (action.TcpTimeout === undefined) action.TcpTimeout = 5;
        if (action.HttpFirstByteTimeout === undefined) action.HttpFirstByteTimeout = sec;
        action.HttpTimeout = sec;
        return { ...r, TimeoutAction: action };
      });
      updates.Timeout = { ...cur, Switch: true, TimeoutRules: nextRules };
    }
    if (patch.areaBan !== undefined) {
      const list = Array.isArray(patch.areaBan) ? patch.areaBan.map((x) => String(x).trim()).filter(Boolean) : [];
      updates.AreaAccessRule = { Switch: list.length > 0, RuleType: 'deny', Area: list };
    }
    if (Object.keys(updates).length === 1) {
      this.error = '没有可下发的火山引擎 CDN 高级配置字段';
      return false;
    }
    return (await this.send('UpdateCdnConfig', updates)) !== false;
  }

  // ===== 刷新 / 预热任务、配额与日志下载 =====
  private unixSec(input: string | number | undefined, fallbackMs: number): number {
    if (typeof input === 'number' && Number.isFinite(input)) return Math.floor(input > 1e12 ? input / 1000 : input);
    if (input) {
      const t = Date.parse(String(input));
      if (Number.isFinite(t)) return Math.floor(t / 1000);
    }
    return Math.floor(fallbackMs / 1000);
  }

  async listPurgeTasks(_zoneId: string | null, page = 1, size = 20) {
    const now = Date.now();
    const base = {
      StartTime: this.unixSec(undefined, now - 7 * 86400_000),
      EndTime: this.unixSec(undefined, now),
      PageNum: page,
      PageSize: size,
    };
    // DescribeContentTasks 的 TaskType 只接受 refresh_file / refresh_dir / preload / refresh_regex
    const [fileRes, dirRes] = await Promise.all([
      this.send('DescribeContentTasks', { ...base, TaskType: 'refresh_file' }),
      this.send('DescribeContentTasks', { ...base, TaskType: 'refresh_dir' }),
    ]);
    if (!fileRes && !dirRes) return false;
    const list = [...(fileRes?.Data || fileRes?.Tasks || []), ...(dirRes?.Data || dirRes?.Tasks || [])];
    const total = Number(fileRes?.Total || 0) + Number(dirRes?.Total || 0);
    return { total: total || list.length, list };
  }

  async listPrefetchTasks(_zoneId: string | null, page = 1, size = 20) {
    const now = Date.now();
    const data = await this.send('DescribeContentTasks', {
      TaskType: 'preload',
      StartTime: this.unixSec(undefined, now - 7 * 86400_000),
      EndTime: this.unixSec(undefined, now),
      PageNum: page,
      PageSize: size,
    });
    if (!data) return false;
    const list = data.Data || data.Tasks || [];
    return { total: Number(data.Total || data.TotalCount || list.length), list };
  }

  async getPurgeQuota(_zoneId: string, _type = 'file') {
    const data = await this.send('DescribeContentQuota', {});
    return data || false;
  }

  async getContentQuota(_zoneId: string) {
    const data = await this.send('DescribeContentQuota', {});
    return data || false;
  }

  async listDomainLogs(domain: string, startTime: string, endTime: string, page = 1, size = 20) {
    const now = Date.now();
    const data = await this.send('DescribeCdnAccessLog', {
      Domain: domain,
      StartTime: this.unixSec(startTime, now - 86400_000),
      EndTime: this.unixSec(endTime, now),
      PageNum: page,
      PageSize: Math.min(100, size),
    });
    if (!data) return false;
    // 官方返回字段名为 DomainLogDetails
    const list = data.DomainLogDetails || data.Logs || data.DomainLogs || data.List || [];
    return { total: Number(data.TotalCount || data.Total || list.length), list };
  }

  async getAccess(domain: string): Promise<Record<string, any> | false> {
    const data = await this.send('DescribeCdnConfig', { Domain: domain });
    if (!data) return false;
    const cfg = data.DomainConfig || data;
    const out: Record<string, any> = { referer_mode: 'off', referer_list: [], ip_mode: 'off', ip_list: [], ua_list: [] };
    const referer = cfg.RefererAccessRule;
    if (referer) {
      if (referer.Switch) out.referer_mode = referer.RuleType === 'allow' ? 'whitelist' : 'blacklist';
      out.referer_list = referer.Referers || [];
    }
    const ip = cfg.IpAccessRule;
    if (ip) {
      if (ip.Switch) out.ip_mode = ip.RuleType === 'allow' ? 'whitelist' : 'blacklist';
      out.ip_list = ip.Ip || [];
    }
    const ua = cfg.UaAccessRule;
    if (ua) out.ua_list = ua.UserAgent || [];
    return out;
  }

  async setAccess(domain: string, config: Record<string, any>): Promise<boolean> {
    const updates: Record<string, any> = {};
    const refererMode = config.referer_mode || 'off';
    updates.RefererAccessRule =
      refererMode === 'off'
        ? { Switch: false, RuleType: 'deny', Referers: [], AllowEmpty: true }
        : {
            Switch: true,
            RuleType: refererMode === 'whitelist' ? 'allow' : 'deny',
            Referers: config.referer_list || [],
            AllowEmpty: false,
          };
    const ipMode = config.ip_mode || 'off';
    updates.IpAccessRule =
      ipMode === 'off'
        ? { Switch: false, RuleType: 'deny', Ip: [] }
        : { Switch: true, RuleType: ipMode === 'whitelist' ? 'allow' : 'deny', Ip: config.ip_list || [] };
    const uaList = config.ua_list || [];
    updates.UaAccessRule = uaList.length ? { Switch: true, RuleType: 'deny', UserAgent: uaList, AllowEmpty: false } : { Switch: false, RuleType: 'deny', UserAgent: [], AllowEmpty: false };
    return (await this.send('UpdateCdnConfig', { Domain: domain, ...updates })) !== false;
  }
}