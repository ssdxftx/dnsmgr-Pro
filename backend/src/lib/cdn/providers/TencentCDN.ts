import { TencentCloud } from '../../clients/TencentCloud.js';
import type { CdnProvider, CdnDomainItem, AdvancedDomainConfig } from '../types.js';
import { catalogPath, fileExtensions, normalizeValue, parsePathRule } from '../pathRule.js';
import { fmtBj } from '../statistics/time.js';

const areaMap: Record<string, string> = { mainland_china: 'mainland', overseas: 'overseas', global: 'global' };
const protoMap: Record<string, string> = { http: 'http', https: 'https', follow: 'follow' };

export class TencentCDN implements CdnProvider {
  private client: TencentCloud;
  private error = '';

  constructor(config: Record<string, any>) {
    this.client = new TencentCloud(config.SecretId, config.SecretKey, 'cdn.tencentcloudapi.com', 'cdn', '2018-06-06');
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
    return (await this.send('DescribeDomains', { Limit: 1 })) !== false;
  }

  async createDomain(domain: string, origin: string, originType: string, serviceArea: string): Promise<string | false> {
    const origins = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => (v.includes(':') ? v : v + ':80'));
    const param = {
      Domain: domain,
      ServiceType: 'web',
      Area: areaMap[serviceArea] ?? 'mainland',
      Origin: { Origins: origins, OriginType: originType === 'domain' ? 'domain' : 'ipaddr', OriginPullProtocol: 'follow' },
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
    const data = await this.send('DescribeDomains', { Filters: [{ Name: 'domain', Value: [domain] }] });
    if (!data) return false;
    for (const d of data.Domains || []) {
      if (d.Domain === domain && d.Cname) return d.Cname;
    }
    return false;
  }

  // 读取完整域名配置。UpdateDomainConfig 对复杂对象采用「全量」语义，
  // 直接提交局部对象会把未传入的 HSTS/TLS/缓存等配置重置为默认值，
  // 因此更新前先取回当前配置，在完整对象上合并本次修改。
  private async getDomainConfig(domain: string): Promise<Record<string, any> | null> {
    let data = await this.send('DescribeDomainsConfig', { Domain: domain });
    if (!data) {
      data = await this.send('DescribeDomainsConfig', { Filters: [{ Name: 'domain', Value: [domain] }] });
    }
    if (!data) return null;
    const rows = data.Domains || (data.DomainConfig ? [data.DomainConfig] : []);
    const row = rows.find((d: any) => !d.Domain || d.Domain === domain);
    return row || null;
  }

  async listDomains(): Promise<CdnDomainItem[] | false> {
    const list: CdnDomainItem[] = [];
    let offset = 0;
    const limit = 100;
    while (offset < 2000) {
      const data = await this.send('DescribeDomains', { Offset: offset, Limit: limit });
      if (!data) return false;
      const domains = data.Domains || [];
      for (const d of domains) {
        const Origin = d.Origin || {};
        const origins: string[] = [];
        let port = 0;
        for (const o of Origin.Origins || []) {
          const parts = String(o).split(':');
          origins.push(parts[0] + (parts[1] ? ':' + parts[1] : ''));
          if (!port && parts[1]) port = Number(parts[1]);
        }
        const Https = d.Https || {};
        const fr = d.ForceRedirect || Https.ForceRedirect || {};
        list.push({
          domain: d.Domain,
          cname: d.Cname || '',
          status: d.Status === 'offline' ? 'offline' : 'online',
          area: d.Area || '',
          origin: origins.join(';'),
          origin_type: ['ipaddr', 'domain'].includes(Origin.OriginType) ? Origin.OriginType : '',
          origin_host: Origin.ServerName || '',
          origin_protocol: protoMap[Origin.OriginPullProtocol] ?? 'follow',
          http_port: port || 80,
          https_port: 443,
          https_enabled: Https.Switch === 'on',
          force_redirect: fr.Switch === 'on' && fr.RedirectType === 'https',
        });
      }
      if (domains.length < limit) break;
      offset += limit;
    }
    return list;
  }

  async deleteDomain(domain: string) {
    // 腾讯云 CDN 要求域名处于停用状态才能删除：先尝试停用（已停用时报错可忽略）
    await this.send('StopCdnDomain', { Domain: domain });
    return (await this.send('DeleteCdnDomain', { Domain: domain })) !== false;
  }

  async setDomainStatus(domain: string, status: string) {
    const action = status === 'offline' ? 'StopCdnDomain' : 'StartCdnDomain';
    return (await this.send(action, { Domain: domain })) !== false;
  }

  async updateOrigin(domain: string, origin: string, originType: string, originHost: string, originProtocol: string, httpPort: number, httpsPort: number) {
    const port = originProtocol === 'https' ? httpsPort : httpPort;
    const origins = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => (v.includes(':') ? v : v + ':' + port));
    const current = await this.getDomainConfig(domain);
    if (!current) return false;
    const Origin: Record<string, any> = { ...(current.Origin || {}), Origins: origins, OriginType: originType === 'domain' ? 'domain' : 'ipaddr', OriginPullProtocol: originProtocol || 'follow' };
    if (originHost) Origin.ServerName = originHost;
    return (await this.send('UpdateDomainConfig', { Domain: domain, Origin })) !== false;
  }

  // 移植自 multi-cloud-cdn TencentDomainServiceImpl.saveCacheRules：
  // 规则类型 all/file/directory/path + NoCache 支持，且腾讯 CDN 规则优先级从下到上，需要反转
  async setCacheRules(domain: string, rules: any[]) {
    const ruleCache = rules
      .map((r) => {
        const parsed = parsePathRule(r?.path);
        const ttl = Math.max(0, Number(r?.ttl) || 0);
        let ruleType = 'all';
        let rulePaths = ['*'];
        if (parsed.type === 'file_extension') {
          ruleType = 'file';
          rulePaths = fileExtensions(parsed.value);
          if (!rulePaths.length) return null;
        } else if (parsed.type === 'catalog') {
          ruleType = 'directory';
          const dir = catalogPath(parsed.value);
          rulePaths = [dir === '/' ? '/' : dir + '/'];
        } else if (parsed.type === 'full_path') {
          ruleType = 'path';
          rulePaths = [normalizeValue(parsed.value)];
        }
        const CacheConfig = ttl
          ? { Cache: { CacheConfigSwitch: 'on', CacheTime: ttl, CompareMaxAge: 'off', IgnoreCacheControl: 'off' }, NoCache: { Switch: 'off' } }
          : { NoCache: { Switch: 'on', Revalidate: 'off' } };
        return { RuleType: ruleType, RulePaths: rulePaths, CacheConfig };
      })
      .filter(Boolean)
      .reverse();
    const current = await this.getDomainConfig(domain);
    if (!current) return false;
    return (await this.send('UpdateDomainConfig', { Domain: domain, Cache: { ...(current.Cache || {}), RuleCache: ruleCache } })) !== false;
  }

  async setHttps(domain: string, enabled: boolean, forceRedirect: boolean) {
    const current = await this.getDomainConfig(domain);
    if (!current) return false;
    const https: Record<string, any> = { ...(current.Https || {}), Switch: enabled ? 'on' : 'off' };
    const payload: Record<string, any> = { Domain: domain, Https: https };
    // ForceRedirect 是 UpdateDomainConfig 的顶层对象（不在 Https 内）
    const curFr: Record<string, any> = current.ForceRedirect
      ? { ...current.ForceRedirect }
      : (current.Https?.ForceRedirect ? { ...current.Https.ForceRedirect } : {});
    if (forceRedirect) {
      payload.ForceRedirect = { ...curFr, Switch: 'on', RedirectType: 'https', RedirectStatusCode: curFr.RedirectStatusCode || 301 };
    } else if (Object.keys(curFr).length) {
      payload.ForceRedirect = { ...curFr, Switch: 'off' };
    }
    return (await this.send('UpdateDomainConfig', payload)) !== false;
  }

  async purge(urls: string[], type: 'url' | 'dir'): Promise<string | false> {
    const data =
      type === 'dir'
        ? await this.send('PurgePathCache', { Paths: urls, FlushType: 'flush' })
        : await this.send('PurgeUrlsCache', { Urls: urls });
    if (!data) return false;
    return data.TaskId || 'ok';
  }

  async preheat(urls: string[]): Promise<string | false> {
    const data = await this.send('PushUrlsCache', { Urls: urls });
    if (!data) return false;
    return data.TaskId || 'ok';
  }


  // ===== 统一高级域名配置 =====
  private static readonly ADV_FIELDS = [
    'https', 'forceHttps', 'http2', 'http3', 'hsts', 'hstsMaxAge', 'tlsMinVersion',
    'compression', 'ignoreQuery', 'followRedirect', 'originTimeout', 'ipRateLimit',
  ];
  private static readonly TLS_VERSIONS = ['TLSv1', 'TLSv1.1', 'TLSv1.2', 'TLSv1.3'];

  private static tlsMinOf(raw: any): string | undefined {
    const list = Array.isArray(raw) ? raw.map((x) => String(x)) : typeof raw === 'string' && raw ? [raw] : [];
    if (!list.length) return undefined;
    const ordered = TencentCDN.TLS_VERSIONS.filter((v) => list.includes(v));
    return ordered.length ? ordered[0] : String(list[0]);
  }

  async getAdvancedConfig(domain: string): Promise<Partial<AdvancedDomainConfig> | false> {
    const cfg = await this.getDomainConfig(domain);
    if (!cfg) return false;
    const https = cfg.Https || {};
    // ForceRedirect / Quic / FollowRedirect 均为顶层对象（Https.ForceRedirect 仅兼容旧数据）
    const fr = cfg.ForceRedirect || https.ForceRedirect || {};
    const quic = cfg.Quic || https.Quic || {};
    const follow = cfg.FollowRedirect;
    const hsts = https.Hsts || {};
    const out: Partial<AdvancedDomainConfig> = {
      https: https.Switch === 'on',
      forceHttps: fr.Switch === 'on' && String(fr.RedirectType || '').toLowerCase() === 'https',
      http2: https.Http2 === 'on',
      http3: quic.Switch === 'on' || quic === 'on',
      hsts: hsts.Switch === 'on',
      compression: cfg.Compression?.Switch === 'on',
      // CacheKey.FullUrlCache: on=全路径缓存（保留参数），off=忽略参数
      ignoreQuery: cfg.CacheKey?.FullUrlCache === 'off',
      followRedirect: follow?.Switch === 'on' || follow === 'on',
    };
    if (hsts.MaxAge !== undefined) out.hstsMaxAge = Number(hsts.MaxAge);
    const tlsMin = TencentCDN.tlsMinOf(https.TlsVersion);
    if (tlsMin) out.tlsMinVersion = tlsMin;
    const ot = cfg.OriginPullTimeout;
    if (ot && typeof ot === 'object') {
      const recv = Number(ot.ReceiveTimeout);
      const conn = Number(ot.ConnectTimeout);
      if (Number.isFinite(recv) && recv > 0) out.originTimeout = recv;
      else if (Number.isFinite(conn) && conn > 0) out.originTimeout = conn;
    } else if (typeof ot === 'number' && Number.isFinite(ot) && ot > 0) {
      out.originTimeout = ot;
    }
    if (cfg.IpFreqLimit) out.ipRateLimit = cfg.IpFreqLimit.Switch === 'on' ? Number(cfg.IpFreqLimit.Qps) || 0 : 0;
    return out;
  }

  async setAdvancedConfig(domain: string, patch: Partial<AdvancedDomainConfig>): Promise<boolean> {
    if (!patch || typeof patch !== 'object') return false;
    const key = TencentCDN.ADV_FIELDS.find((k) => (patch as any)[k] !== undefined);
    if (!key) {
      this.error = '腾讯云 CDN 不支持所提交的高级配置字段';
      return false;
    }
    const current = await this.getDomainConfig(domain);
    if (!current) return false;
    const payload: Record<string, any> = { Domain: domain };
    const onOff = (v: any) => (v === true || v === 'on' || v === 'true' ? 'on' : 'off');

    if (
      patch.https !== undefined || patch.http2 !== undefined || patch.hsts !== undefined ||
      patch.hstsMaxAge !== undefined || patch.tlsMinVersion !== undefined
    ) {
      const https: Record<string, any> = { ...(current.Https || {}) };
      if (patch.https !== undefined) https.Switch = onOff(patch.https);
      if (patch.http2 !== undefined) https.Http2 = onOff(patch.http2);
      if (patch.hsts !== undefined || patch.hstsMaxAge !== undefined) {
        const hsts: Record<string, any> = { ...(https.Hsts || {}) };
        if (patch.hsts !== undefined) hsts.Switch = onOff(patch.hsts);
        if (patch.hstsMaxAge !== undefined) hsts.MaxAge = Math.max(0, Math.floor(Number(patch.hstsMaxAge) || 0));
        // 只在启用时补默认时长；关闭时保留云端原有的 MaxAge / IncludeSubDomains，
        // 避免「关掉 HSTS」顺手把用户的子域设置改成 on
        if (hsts.Switch !== 'off' && !hsts.MaxAge) hsts.MaxAge = 31536000;
        https.Hsts = hsts;
      }
      if (patch.tlsMinVersion !== undefined) {
        const v = String(patch.tlsMinVersion || '').trim();
        if (v) {
          const idx = TencentCDN.TLS_VERSIONS.findIndex((x) => x.toLowerCase() === v.toLowerCase());
          if (idx < 0) {
            this.error = `不支持的 TLS 版本：${v}（可选 ${TencentCDN.TLS_VERSIONS.join(' / ')}）`;
            return false;
          }
          // TlsVersion 是「已启用版本列表」：从最低版本起启用更高的全部版本，避免把已启用版本收窄成单个
          https.TlsVersion = TencentCDN.TLS_VERSIONS.slice(idx);
        } else {
          https.TlsVersion = [...TencentCDN.TLS_VERSIONS];
        }
      }
      payload.Https = https;
    }
    if (patch.forceHttps !== undefined) {
      const cur: Record<string, any> = current.ForceRedirect
        ? { ...current.ForceRedirect }
        : (current.Https?.ForceRedirect ? { ...current.Https.ForceRedirect } : {});
      payload.ForceRedirect = {
        ...cur,
        Switch: onOff(patch.forceHttps),
        RedirectType: 'https',
        RedirectStatusCode: cur.RedirectStatusCode || 301,
      };
    }
    if (patch.http3 !== undefined) {
      const cur: Record<string, any> = current.Quic && typeof current.Quic === 'object' ? { ...current.Quic } : {};
      payload.Quic = { ...cur, Switch: onOff(patch.http3) };
    }
    if (patch.compression !== undefined) {
      payload.Compression = { ...(current.Compression || {}), Switch: onOff(patch.compression) };
    }
    if (patch.ignoreQuery !== undefined) {
      // CacheKey.FullUrlCache: off 表示缓存键忽略查询参数
      payload.CacheKey = { ...(current.CacheKey || {}), FullUrlCache: patch.ignoreQuery ? 'off' : 'on' };
    }
    if (patch.followRedirect !== undefined) {
      const cur: Record<string, any> =
        current.FollowRedirect && typeof current.FollowRedirect === 'object' ? { ...current.FollowRedirect } : {};
      payload.FollowRedirect = { ...cur, Switch: onOff(patch.followRedirect) };
    }
    if (patch.originTimeout !== undefined) {
      const sec = Math.max(1, Math.min(300, Math.floor(Number(patch.originTimeout) || 30)));
      const cur: Record<string, any> =
        current.OriginPullTimeout && typeof current.OriginPullTimeout === 'object' ? { ...current.OriginPullTimeout } : {};
      const curConn = Number(cur.ConnectTimeout);
      const curRecv = Number(cur.ReceiveTimeout);
      // getAdvancedConfig 只暴露一个「回源超时」（取 ReceiveTimeout），
      // 因此只覆盖接收超时；连接超时仅在云端两者原本一致（或未设置）时才一起更新，
      // 避免把用户单独配置过的 ConnectTimeout 抹平
      const next: Record<string, any> = { ...cur, ReceiveTimeout: sec };
      if (!(curConn > 0) || !(curRecv > 0) || curConn === curRecv) next.ConnectTimeout = sec;
      payload.OriginPullTimeout = next;
    }
    if (patch.ipRateLimit !== undefined) {
      const qps = Math.max(0, Math.floor(Number(patch.ipRateLimit) || 0));
      payload.IpFreqLimit = { ...(current.IpFreqLimit || {}), Switch: qps > 0 ? 'on' : 'off', Qps: qps };
    }
    return (await this.send('UpdateDomainConfig', payload)) !== false;
  }

  // ===== 刷新 / 预热任务、配额与日志下载 =====
  // DescribePurgeTasks / DescribePushTasks 要求「TaskId 或 StartTime 至少传一项」，这里按最近 7 天查询
  private taskWindow() {
    const end = new Date();
    const start = new Date(end.getTime() - 7 * 24 * 3600_000);
    // 腾讯云文档格式为北京时间 "2018-08-08 00:00:00"（不带时区后缀）。
    // 之前用 toISOString() 输出的是 UTC 墙钟却拼 +08:00，整个窗口提前 8 小时（最近 8 小时的任务查不到）
    const fmt = (d: Date) => fmtBj(d);
    return { StartTime: fmt(start), EndTime: fmt(end) };
  }

  async listPurgeTasks(_zoneId: string | null, page = 1, size = 20) {
    const data = await this.send('DescribePurgeTasks', { ...this.taskWindow(), Offset: (page - 1) * size, Limit: size });
    if (!data) return false;
    const list = data.PurgeLogs || data.Tasks || [];
    return { total: Number(data.TotalCount || list.length), list };
  }

  async listPrefetchTasks(_zoneId: string | null, page = 1, size = 20) {
    const data = await this.send('DescribePushTasks', { ...this.taskWindow(), Offset: (page - 1) * size, Limit: size });
    if (!data) return false;
    const list = data.PushLogs || data.Tasks || [];
    return { total: Number(data.TotalCount || list.length), list };
  }

  async getPurgeQuota(_zoneId: string, type = 'file') {
    const action = type === 'prefetch' || type === 'preload' ? 'DescribePushQuota' : 'DescribePurgeQuota';
    const data = await this.send(action, {});
    return data || false;
  }

  async getContentQuota(_zoneId: string) {
    const [purge, push] = await Promise.all([this.send('DescribePurgeQuota', {}), this.send('DescribePushQuota', {})]);
    if (!purge && !push) return false;
    return { ...(purge || {}), ...(push || {}) };
  }

  async listDomainLogs(domain: string, startTime: string, endTime: string, page = 1, size = 20) {
    const data = await this.send('DescribeCdnDomainLogs', {
      Domain: domain,
      StartTime: startTime,
      EndTime: endTime,
      Offset: (page - 1) * size,
      Limit: size,
    });
    if (!data) return false;
    const list = data.DomainLogs || [];
    return { total: Number(data.TotalCount || list.length), list };
  }

  async setAccess(domain: string, config: Record<string, any>): Promise<boolean> {
    const current = await this.getDomainConfig(domain);
    if (!current) return false;
    const updates: Record<string, any> = this.buildAccessConfig(config);
    for (const key of Object.keys(updates)) updates[key] = { ...(current[key] || {}), ...updates[key] };
    return (await this.send('UpdateDomainConfig', { Domain: domain, ...updates })) !== false;
  }

  async getAccess(domain: string): Promise<Record<string, any> | false> {
    const current = await this.getDomainConfig(domain);
    if (!current) return false;
    const out: Record<string, any> = { referer_mode: 'off', referer_list: [], ip_mode: 'off', ip_list: [], ua_list: [] };
    const referer = current.Referer;
    if (referer && referer.Switch === 'on') {
      const rule = Array.isArray(referer.RefererRules) ? referer.RefererRules[0] : null;
      const type = String(rule?.RefererType || '').toLowerCase();
      out.referer_mode = type === 'whitelist' ? 'whitelist' : type === 'blacklist' ? 'blacklist' : 'off';
      out.referer_list = Array.isArray(rule?.Rules) ? rule.Rules.map((x: any) => String(x)) : [];
    }
    const ip = current.IpFilter;
    if (ip && ip.Switch === 'on') {
      const type = String(ip.FilterType || '').toLowerCase();
      out.ip_mode = type === 'whitelist' ? 'whitelist' : type === 'blacklist' ? 'blacklist' : 'off';
      out.ip_list = Array.isArray(ip.Filters) ? ip.Filters.map((x: any) => String(x)) : [];
    }
    const ua = current.UserAgentFilter;
    if (ua && ua.Switch === 'on') {
      const rule = Array.isArray(ua.FilterRules) ? ua.FilterRules[0] : null;
      out.ua_list = Array.isArray(rule?.Value) ? rule.Value.map((x: any) => String(x)) : [];
    }
    return out;
  }

  private buildAccessConfig(config: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    const refererMode = config.referer_mode || 'off';
    if (refererMode === 'off') {
      out.Referer = { Switch: 'off' };
    } else {
      out.Referer = {
        Switch: 'on',
        RefererRules: [{ RuleType: 'all', RulePaths: ['*'], RefererType: refererMode, AllowEmpty: true, Rules: config.referer_list || [] }],
      };
    }
    const ipMode = config.ip_mode || 'off';
    if (ipMode === 'off') {
      out.IpFilter = { Switch: 'off' };
    } else {
      out.IpFilter = { Switch: 'on', FilterType: ipMode, Filters: config.ip_list || [] };
    }
    const uaList = config.ua_list || [];
    out.UserAgentFilter = uaList.length
      ? { Switch: 'on', FilterRules: [{ RuleType: 'all', RulePaths: ['*'], Value: uaList }] }
      : { Switch: 'off' };
    return out;
  }
}
