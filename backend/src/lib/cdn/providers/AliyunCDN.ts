import { Aliyun } from '../../clients/Aliyun.js';
import type { CdnProvider, CdnDomainItem, AdvancedDomainConfig } from '../types.js';
import { catalogPath, fileExtensions, normalizeValue, parsePathRule } from '../pathRule.js';
import { mapPool } from '../../util.js';
import { cachedDetail, credentialCacheId } from '../detailCache.js';

const scopeMap: Record<string, string> = { mainland_china: 'domestic', overseas: 'overseas', global: 'global' };

// 换行分隔的 URL 列表：剔除元素内的换行符，避免注入额外刷新/预热目标
function sanitizeUrlList(urls: string[]): string {
  return (urls || []).map((u) => String(u).replace(/[\r\n]+/g, '').trim()).filter(Boolean).join('\n');
}

export class AliyunCDN implements CdnProvider {
  private client: Aliyun;
  private error = '';
  private cacheId: string;

  constructor(config: Record<string, any>) {
    this.client = new Aliyun(config.AccessKeyId, config.AccessKeySecret, 'cdn.aliyuncs.com', '2018-05-10');
    this.cacheId = credentialCacheId(config.AccessKeyId, config.AccessKeySecret);
  }

  getError() {
    return this.error;
  }

  private async call(param: Record<string, any>): Promise<any> {
    try {
      const resp = await this.client.request(param);
      if (resp.Code) throw new Error(resp.Message || resp.Code);
      return resp;
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    return (await this.call({ Action: 'DescribeUserDomains', PageSize: 1 })) !== false;
  }

  async createDomain(domain: string, origin: string, originType: string, serviceArea: string): Promise<string | false> {
    const sources = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => ({ type: originType === 'domain' ? 'domain' : 'ipaddr', content: v, priority: '20', weight: '10', port: 80 }));
    const param = {
      Action: 'AddCdnDomain',
      DomainName: domain,
      CdnType: 'web',
      Scope: scopeMap[serviceArea] ?? 'domestic',
      Sources: JSON.stringify(sources),
    };
    if (!(await this.call(param))) return false;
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
    const data = await this.call({ Action: 'DescribeCdnDomainDetail', DomainName: domain });
    if (!data) return false;
    return data.GetDomainDetailModel?.Cname || false;
  }

  async listDomains(): Promise<CdnDomainItem[] | false> {
    const list: CdnDomainItem[] = [];
    let page = 1;
    const size = 50;
    while (page < 50) {
      const data = await this.call({ Action: 'DescribeUserDomains', PageSize: size, CurrentPage: page });
      if (!data) return false;
      const pageData = data.Domains?.PageData || [];
      // 单个域名的详情/配置查询彼此独立，用 4 并发替代逐域名串行 2N 次请求
      const pageItems = await mapPool(pageData, 8, async (d: any) => {
        const detailKey = this.cacheId ? `aliyun:${this.cacheId}:detail:${d.DomainName}` : '';
        const detailRaw = await cachedDetail(detailKey, 30_000, async () => {
          const dr = await this.call({ Action: 'DescribeCdnDomainDetail', DomainName: d.DomainName });
          return dr ? dr.GetDomainDetailModel || {} : null;
        });
        const detail: any = detailRaw || {};
        const origins: string[] = [];
        let port = 0;
        let srcs: any[] = [];
        try {
          srcs = JSON.parse(detail.Sources || '[]') || [];
        } catch {
          srcs = [];
        }
        for (const s of srcs) {
          if (s.content) origins.push(s.content);
          if (!port && s.port) port = Number(s.port);
        }
        let forceRedirect = false;
        const httpsEnabled = String(detail.ServerCertificateStatus || '').toLowerCase() === 'on';
        const cfgKey = this.cacheId ? `aliyun:${this.cacheId}:https-force:${d.DomainName}` : '';
        const cfg = await cachedDetail(cfgKey, 30_000, () =>
          this.call({ Action: 'DescribeCdnDomainConfigs', DomainName: d.DomainName, FunctionNames: 'https_force' }),
        );
        if (cfg) {
          for (const c of cfg.DomainConfigs?.DomainConfig || []) {
            if (c.FunctionName !== 'https_force') continue;
            for (const arg of c.FunctionArgs?.FunctionArg || []) {
              if (arg.argName === 'enable') forceRedirect = arg.argValue === 'on';
            }
          }
        }
        return {
          domain: d.DomainName,
          cname: d.Cname || detail.Cname || '',
          status: d.DomainStatus === 'offline' ? 'offline' : 'online',
          area: d.Area || '',
          origin: origins.join(';'),
          origin_type: ['ipaddr', 'domain'].includes(detail.SourceType) ? detail.SourceType : '',
          origin_host: detail.ServerName || '',
          origin_protocol: 'follow',
          http_port: port || Number(detail.SourcePort || 80),
          https_port: 443,
          https_enabled: httpsEnabled || forceRedirect,
          force_redirect: forceRedirect,
        };
      });
      list.push(...pageItems);
      const total = Number(data.TotalCount || 0);
      if (pageData.length < size || list.length >= total) break;
      page++;
    }
    return list;
  }

  async deleteDomain(domain: string) {
    // 阿里云 CDN 要求域名处于停用状态才能删除：先尝试停用（已停用时报错可忽略）
    await this.call({ Action: 'StopCdnDomain', DomainName: domain });
    return (await this.call({ Action: 'DeleteCdnDomain', DomainName: domain })) !== false;
  }

  async setDomainStatus(domain: string, status: string) {
    const action = status === 'offline' ? 'StopCdnDomain' : 'StartCdnDomain';
    return (await this.call({ Action: action, DomainName: domain })) !== false;
  }

  async updateOrigin(domain: string, origin: string, originType: string, originHost: string, originProtocol: string, httpPort: number, httpsPort: number) {
    const port = originProtocol === 'https' ? httpsPort : httpPort;
    const sources = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => ({ type: originType === 'domain' ? 'domain' : 'ipaddr', content: v, priority: '20', weight: '10', port }));
    if (!(await this.call({ Action: 'ModifyCdnDomain', DomainName: domain, Sources: JSON.stringify(sources) }))) return false;

    const functions: any[] = [];
    if (originHost) {
      functions.push({ functionName: 'set_req_host_header', functionArgs: [{ argName: 'domain', argValue: originHost }] });
    }
    const schemeOn = originProtocol === 'follow' ? 'off' : 'on';
    functions.push({
      functionName: 'forward_scheme',
      functionArgs: [
        { argName: 'scheme_origin', argValue: schemeOn },
        { argName: 'scheme_origin_port', argValue: 'on' },
      ],
    });
    return (
      (await this.call({ Action: 'BatchSetCdnDomainConfig', DomainNames: domain, Functions: JSON.stringify(functions) })) !== false
    );
  }

  // 删除旧的同名 function 配置（移植自 AliyunDomainServiceImpl.deleteBatchCdnDomainConfig，删除失败仅忽略）
  private async deleteDomainConfig(domain: string, functionNames: string) {
    await this.call({ Action: 'BatchDeleteCdnDomainConfig', DomainNames: domain, FunctionNames: functionNames });
  }

  // 先下发新规则，成功后再删除未被新规则覆盖的旧 function：避免删除成功但设置失败时配置被清空。
  async setCacheRules(domain: string, rules: any[]) {
    const managedNames = ['filetype_based_ttl_set', 'path_based_ttl_set'];
    const list = rules.filter((r) => {
      const p = normalizeValue(r?.path);
      return p !== '' && p !== '*';
    });
    const globalRule = rules.find((r) => {
      const p = normalizeValue(r?.path);
      return p === '*' || p === '';
    });
    const functions: any[] = [];
    let weight = 1;
    const buildTtlFunction = (functionName: string, argName: string, argValue: string, ttl: number, w: number) => ({
      functionName,
      functionArgs: [
        { argName, argValue },
        { argName: 'ttl', argValue: String(ttl) },
        { argName: 'weight', argValue: String(w) },
        { argName: 'swift_origin_cache_high', argValue: 'off' },
      ],
    });
    if (globalRule) {
      const ttl = Math.max(0, Number(globalRule.ttl) || 0);
      // 全部文件规则等价于全站路径 '/'
      functions.push(buildTtlFunction('path_based_ttl_set', 'path', '/', ttl, 1));
    }
    for (const r of list) {
      const parsed = parsePathRule(r?.path);
      const ttl = Math.max(0, Number(r?.ttl) || 0);
      let functionName: string;
      let argName: string;
      let argValue: string;
      if (parsed.type === 'file_extension') {
        const exts = fileExtensions(parsed.value);
        if (!exts.length) continue;
        functionName = 'filetype_based_ttl_set';
        argName = 'file_type';
        argValue = exts.join(',');
      } else if (parsed.type === 'catalog') {
        const dir = catalogPath(parsed.value);
        functionName = 'path_based_ttl_set';
        argName = 'path';
        argValue = dir === '/' ? '/' : dir + '/';
      } else {
        functionName = 'path_based_ttl_set';
        argName = 'path';
        argValue = normalizeValue(parsed.value);
      }
      weight += 1;
      if (weight > 99) {
        this.error = '阿里云 CDN 缓存规则数量超出权重范围（1-99），最多支持 98 条具体规则';
        return false;
      }
      functions.push(buildTtlFunction(functionName, argName, argValue, ttl, weight));
    }
    if (!functions.length) {
      await this.deleteDomainConfig(domain, managedNames.join(','));
      return true;
    }
    const ok =
      (await this.call({ Action: 'BatchSetCdnDomainConfig', DomainNames: domain, Functions: JSON.stringify(functions) })) !== false;
    if (!ok) return false;
    const used = new Set(functions.map((f) => f.functionName));
    const stale = managedNames.filter((name) => !used.has(name));
    if (stale.length) await this.deleteDomainConfig(domain, stale.join(','));
    return true;
  }

  // 移植自 multi-cloud-cdn AliyunDomainServiceImpl.httpsConfiguration / forcedToJump：
  // 关闭 HTTPS 走 SetCdnDomainSSLCertificate SSLProtocol=off（开启需要证书内容，请在控制台或证书接口配置）；
  // 强制跳转先删除旧的 http_force/https_force 再下发 https_force
  async setHttps(domain: string, enabled: boolean, forceRedirect: boolean) {
    if (!enabled) {
      if (!(await this.call({ Action: 'SetCdnDomainSSLCertificate', DomainName: domain, SSLProtocol: 'off' }))) return false;
    }
    await this.deleteDomainConfig(domain, 'http_force,https_force');
    if (forceRedirect) {
      const functions = [
        {
          functionName: 'https_force',
          functionArgs: [{ argName: 'enable', argValue: 'on' }],
        },
      ];
      if (!(await this.call({ Action: 'BatchSetCdnDomainConfig', DomainNames: domain, Functions: JSON.stringify(functions) }))) return false;
    }
    return true;
  }

  async purge(urls: string[], type: 'url' | 'dir'): Promise<string | false> {
    const data = await this.call({
      Action: 'RefreshObjectCaches',
      ObjectPath: sanitizeUrlList(urls),
      ObjectType: type === 'dir' ? 'Directory' : 'File',
    });
    if (!data) return false;
    return data.RefreshTaskId || 'ok';
  }

  async preheat(urls: string[]): Promise<string | false> {
    const data = await this.call({ Action: 'PushObjectCache', ObjectPath: sanitizeUrlList(urls) });
    if (!data) return false;
    return data.PushTaskId || 'ok';
  }

  async setAccess(domain: string, config: Record<string, any>): Promise<boolean> {
    const functions = this.buildAccessFunctions(config);
    const managed = [
      'referer_white_list_set',
      'referer_black_list_set',
      'ip_allow_list_set',
      'ip_black_list_set',
      'ali_ua',
      'ua_black_list_set',
      'ua_white_list_set',
    ];
    if (!functions.length) {
      await this.deleteDomainConfig(domain, managed.join(','));
      return true;
    }
    // 先设新配置，成功后再删除未使用的旧 function，失败时保留原防盗链配置。
    if ((await this.call({ Action: 'BatchSetCdnDomainConfig', DomainNames: domain, Functions: JSON.stringify(functions) })) === false) {
      return false;
    }
    const used = new Set(functions.map((f: any) => String(f.functionName)));
    const stale = managed.filter((name) => !used.has(name));
    if (stale.length) await this.deleteDomainConfig(domain, stale.join(','));
    return true;
  }

  async getAccess(domain: string): Promise<Record<string, any> | false> {
    const managed = [
      'referer_white_list_set',
      'referer_black_list_set',
      'ip_allow_list_set',
      'ip_black_list_set',
      'ali_ua',
      'ua_black_list_set',
      'ua_white_list_set',
    ];
    const data = await this.call({ Action: 'DescribeCdnDomainConfigs', DomainName: domain, FunctionNames: managed.join(',') });
    if (!data) return false;
    const out: Record<string, any> = { referer_mode: 'off', referer_list: [], ip_mode: 'off', ip_list: [], ua_list: [] };
    for (const c of data.DomainConfigs?.DomainConfig || []) {
      const name = String(c.FunctionName || '');
      const arg = (n: string) => String((c.FunctionArgs?.FunctionArg || []).find((a: any) => a.argName === n)?.argValue ?? '');
      if (name === 'referer_white_list_set' || name === 'referer_black_list_set') {
        const raw =
          name === 'referer_white_list_set'
            ? arg('refer_domain_allow_list')
            : arg('refer_domain_deny_list') || arg('refer_domain_black_list');
        if (raw) {
          out.referer_mode = name === 'referer_white_list_set' ? 'whitelist' : 'blacklist';
          out.referer_list = raw.split(',').map((x) => x.trim()).filter(Boolean);
        }
      } else if (name === 'ip_allow_list_set' || name === 'ip_black_list_set') {
        const raw = arg('ip_list');
        if (raw) {
          out.ip_mode = name === 'ip_allow_list_set' ? 'whitelist' : 'blacklist';
          out.ip_list = raw.split(',').map((x) => x.trim()).filter(Boolean);
        }
      } else if (name === 'ali_ua') {
        const raw = arg('ua');
        if (raw) {
          const type = String(arg('type') || 'black').toLowerCase();
          out.ua_mode = type === 'white' ? 'whitelist' : 'blacklist';
          out.ua_list = raw.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
        }
      } else if (name === 'ua_black_list_set' || name === 'ua_white_list_set') {
        const raw = arg('ua_list');
        if (raw) {
          out.ua_mode = name === 'ua_white_list_set' ? 'whitelist' : 'blacklist';
          out.ua_list = raw.split(/[;,]/).map((x) => x.trim()).filter(Boolean);
        }
      }
    }
    return out;
  }


  // ===== 统一高级域名配置（通过 DescribeCdnDomainConfigs 读、BatchSetCdnDomainConfig 写）=====
  // 函数名与参数名严格按阿里云《域名配置功能函数》附录：
  // https_force(enable) / HSTS(enabled, https_hsts_max_age[毫秒], https_hsts_include_subdomains) /
  // https_option(http2, ocsp_stapling) / gzip(enable) / set_hashkey_args(hashkey_args, disable) /
  // follow_302(enable) / forward_timeout(forward_timeout) / https_origin_sni(enabled, https_origin_sni) /
  // ip_freq_control(enable, qps) / ip_region_filter(enable, region) /
  // aliauth(auth_type, auth_key1, ali_auth_delta)
  private static readonly ADV_FUNCS = [
    'https_force', 'HSTS', 'https_option', 'gzip', 'set_hashkey_args', 'follow_302', 'forward_timeout',
    'https_origin_sni', 'ip_freq_control', 'ip_region_filter', 'aliauth',
  ];

  private async getFunctionMap(domain: string, names: string[] = AliyunCDN.ADV_FUNCS): Promise<Record<string, Record<string, string>> | null> {
    const data = await this.call({ Action: 'DescribeCdnDomainConfigs', DomainName: domain, FunctionNames: names.join(',') });
    if (!data) return null;
    const map: Record<string, Record<string, string>> = {};
    for (const c of data.DomainConfigs?.DomainConfig || []) {
      const args: Record<string, string> = {};
      for (const a of c.FunctionArgs?.FunctionArg || []) args[String(a.argName)] = String(a.argValue ?? '');
      map[String(c.FunctionName)] = args;
    }
    return map;
  }

  async getAdvancedConfig(domain: string): Promise<Partial<AdvancedDomainConfig> | false> {
    const map = await this.getFunctionMap(domain);
    if (!map) return false;
    const out: Partial<AdvancedDomainConfig> = {};
    const on = (v?: string) => String(v || '').toLowerCase() === 'on';
    if (map.https_force) out.forceHttps = on(map.https_force.enable);
    if (map.HSTS || map.hsts) {
      const h = map.HSTS || map.hsts;
      out.hsts = on(h.enabled ?? h.enable);
      const ms = Number(h.https_hsts_max_age ?? h.max_age);
      if (Number.isFinite(ms) && ms > 0) out.hstsMaxAge = Math.round(ms / 1000);
    }
    if (map.https_option) {
      if (map.https_option.http2 !== undefined) out.http2 = on(map.https_option.http2);
    } else if (map.http2) {
      out.http2 = on(map.http2.enable ?? map.http2.enabled);
    }
    if (map.gzip) out.compression = on(map.gzip.enable ?? map.gzip.enabled);
    if (map.set_hashkey_args) {
      out.ignoreQuery = on(map.set_hashkey_args.disable);
    } else if (map.param_filter) {
      out.ignoreQuery = on(map.param_filter.enable ?? map.param_filter.enabled);
    }
    if (map.follow_302) out.followRedirect = on(map.follow_302.enable);
    if (map.forward_timeout?.forward_timeout) out.originTimeout = Number(map.forward_timeout.forward_timeout) || undefined;
    if (map.https_origin_sni && on(map.https_origin_sni.enabled)) out.originSni = map.https_origin_sni.https_origin_sni || undefined;
    if (map.ip_freq_control) {
      out.ipRateLimit = on(map.ip_freq_control.enable) ? Number(map.ip_freq_control.qps) || 0 : 0;
    }
    if (map.ip_region_filter && on(map.ip_region_filter.enable)) {
      const raw = map.ip_region_filter.region || map.ip_region_filter.regions || '';
      if (raw) out.areaBan = raw.split(',').map((x) => x.trim()).filter(Boolean);
    }
    if (map.aliauth) {
      const type = String(map.aliauth.auth_type || '').toLowerCase();
      if (type && type !== 'no_auth') {
        const letter = type.replace(/^type_/, '').toUpperCase() || 'A';
        out.urlAuth = {
          type: letter,
          key: map.aliauth.auth_key1 || '',
          ttl: Number(map.aliauth.ali_auth_delta) || undefined,
        };
      } else {
        out.urlAuth = null;
      }
    } else if (map.type_a && on(map.type_a.enable)) {
      out.urlAuth = { type: 'A', key: map.type_a.key1 || '', ttl: Number(map.type_a.ali_auth_delta) || undefined };
    }
    return out;
  }

  async setAdvancedConfig(domain: string, patch: Partial<AdvancedDomainConfig>): Promise<boolean> {
    if (!patch || typeof patch !== 'object') return false;
    const existing = await this.getFunctionMap(domain);
    const f: any[] = [];
    const offOrOn = (v: any) => (v === true || v === 'on' || v === 'true' ? 'on' : 'off');
    if (patch.forceHttps !== undefined) {
      f.push({ functionName: 'https_force', functionArgs: [{ argName: 'enable', argValue: offOrOn(patch.forceHttps) }] });
    }
    if (patch.hsts !== undefined || patch.hstsMaxAge !== undefined) {
      // 只提交 hstsMaxAge 时保留云端现有的开关状态，避免「改时长」把原本关闭的 HSTS 打开
      const prev = existing?.HSTS || existing?.hsts || {};
      const prevOn = String(prev.enabled ?? prev.enable ?? '').toLowerCase() === 'on';
      const prevMs = Number(prev.https_hsts_max_age ?? prev.max_age);
      const prevSub = prev.https_hsts_include_subdomains ?? prev.include_subdomains;
      const enabled = patch.hsts === undefined ? prevOn : patch.hsts;
      const subOn = prevSub === undefined || prevSub === null
        ? true
        : ['on', 'true', '1'].includes(String(prevSub).toLowerCase());
      const maxAgeSec =
        patch.hstsMaxAge !== undefined
          ? Math.max(0, Math.floor(Number(patch.hstsMaxAge) || 0))
          : Number.isFinite(prevMs) && prevMs > 0
            ? Math.round(prevMs / 1000)
            : 31536000;
      f.push({
        functionName: 'HSTS',
        functionArgs: [
          { argName: 'enabled', argValue: offOrOn(enabled) },
          { argName: 'https_hsts_max_age', argValue: String(maxAgeSec * 1000) },
          { argName: 'https_hsts_include_subdomains', argValue: subOn ? 'on' : 'off' },
        ],
      });
    }
    if (patch.http2 !== undefined) {
      const prev = existing?.https_option || {};
      f.push({
        functionName: 'https_option',
        functionArgs: [
          { argName: 'http2', argValue: offOrOn(patch.http2) },
          { argName: 'ocsp_stapling', argValue: prev.ocsp_stapling || 'off' },
        ],
      });
    }
    if (patch.compression !== undefined) {
      f.push({ functionName: 'gzip', functionArgs: [{ argName: 'enable', argValue: offOrOn(patch.compression) }] });
    }
    if (patch.ignoreQuery !== undefined) {
      f.push({
        functionName: 'set_hashkey_args',
        functionArgs: [
          { argName: 'hashkey_args', argValue: '' },
          { argName: 'disable', argValue: offOrOn(patch.ignoreQuery) },
        ],
      });
    }
    if (patch.followRedirect !== undefined) {
      f.push({ functionName: 'follow_302', functionArgs: [{ argName: 'enable', argValue: offOrOn(patch.followRedirect) }] });
    }
    if (patch.originTimeout !== undefined) {
      const sec = Math.max(1, Math.min(100, Math.floor(Number(patch.originTimeout) || 30)));
      f.push({ functionName: 'forward_timeout', functionArgs: [{ argName: 'forward_timeout', argValue: String(sec) }] });
    }
    if (patch.originSni !== undefined) {
      const v = String(patch.originSni || '').trim();
      f.push({
        functionName: 'https_origin_sni',
        functionArgs: [
          { argName: 'enabled', argValue: v ? 'on' : 'off' },
          { argName: 'https_origin_sni', argValue: v },
        ],
      });
    }
    if (patch.ipRateLimit !== undefined) {
      const qps = Math.max(0, Math.floor(Number(patch.ipRateLimit) || 0));
      f.push({
        functionName: 'ip_freq_control',
        functionArgs: [
          { argName: 'enable', argValue: qps > 0 ? 'on' : 'off' },
          { argName: 'qps', argValue: String(qps) },
        ],
      });
    }
    if (patch.areaBan !== undefined) {
      const list = Array.isArray(patch.areaBan) ? patch.areaBan.map((x) => String(x).trim()).filter(Boolean) : [];
      f.push({
        functionName: 'ip_region_filter',
        functionArgs: [
          { argName: 'enable', argValue: list.length ? 'on' : 'off' },
          { argName: 'region', argValue: list.join(',') },
        ],
      });
    }
    if (patch.urlAuth !== undefined) {
      const auth = patch.urlAuth;
      const key = auth?.key || '';
      if (auth && key) {
        const t = String(auth.type || 'A').toUpperCase();
        f.push({
          functionName: 'aliauth',
          functionArgs: [
            { argName: 'auth_type', argValue: `type_${t.toLowerCase()}` },
            { argName: 'auth_key1', argValue: key },
            { argName: 'ali_auth_delta', argValue: String(Math.max(0, Math.floor(Number(auth.ttl) || 1800))) },
          ],
        });
      } else {
        f.push({ functionName: 'aliauth', functionArgs: [{ argName: 'auth_type', argValue: 'no_auth' }] });
      }
    }
    if (!f.length) {
      this.error = '没有可下发的阿里云 CDN 高级配置字段';
      return false;
    }
    return (await this.call({ Action: 'BatchSetCdnDomainConfig', DomainNames: domain, Functions: JSON.stringify(f) })) !== false;
  }

  // ===== 刷新 / 预热任务、配额与日志下载 =====
  async listPurgeTasks(_zoneId: string | null, page = 1, size = 20) {
    const data = await this.call({ Action: 'DescribeRefreshTasks', PageNumber: page, PageSize: size });
    if (!data) return false;
    const list = data.Tasks?.CDNTask || data.Tasks?.Task || data.Tasks || [];
    return { total: Number(data.TotalCount || list.length), list };
  }

  async listPrefetchTasks(_zoneId: string | null, page = 1, size = 20) {
    const data = await this.call({ Action: 'DescribeRefreshTasks', PageNumber: page, PageSize: size, ObjectType: 'preload' });
    if (!data) return false;
    const raw = data.Tasks?.CDNTask || data.Tasks?.Task || data.Tasks || [];
    const list = raw.filter((t: any) => !t.ObjectType || String(t.ObjectType).toLowerCase() === 'preload');
    return { total: Number(data.TotalCount || list.length), list };
  }

  async getPurgeQuota(_zoneId: string, _type = 'file') {
    const data = await this.call({ Action: 'DescribeRefreshQuota' });
    return data || false;
  }

  async getContentQuota(_zoneId: string) {
    const data = await this.call({ Action: 'DescribeRefreshQuota' });
    return data || false;
  }

  async listDomainLogs(domain: string, startTime: string, endTime: string, page = 1, size = 20) {
    const data = await this.call({
      Action: 'DescribeCdnDomainLogs',
      DomainName: domain,
      StartTime: startTime,
      EndTime: endTime,
      PageNumber: page,
      PageSize: size,
    });
    if (!data) return false;
    const list = data.Logs?.LogDetail || data.Logs?.LogInfo || data.Logs || [];
    return { total: Number(data.TotalCount || list.length), list };
  }

  private buildAccessFunctions(config: Record<string, any>): any[] {
    const functions: any[] = [];
    const refererMode = config.referer_mode || 'off';
    if (refererMode === 'whitelist' || refererMode === 'blacklist') {
      const allowEmpty = config.referer_list?.length ? 'off' : 'on';
      const value = (config.referer_list || []).map((d: string) => d.replace(/^\*\./, '.').replace(/^\./, '')).join(',');
      functions.push({
        functionName: refererMode === 'whitelist' ? 'referer_white_list_set' : 'referer_black_list_set',
        functionArgs: [
          { argName: refererMode === 'whitelist' ? 'refer_domain_allow_list' : 'refer_domain_deny_list', argValue: value },
          { argName: 'allow_empty', argValue: allowEmpty },
        ],
      });
    }
    const ipMode = config.ip_mode || 'off';
    if (ipMode === 'whitelist' || ipMode === 'blacklist') {
      functions.push({
        functionName: ipMode === 'whitelist' ? 'ip_allow_list_set' : 'ip_black_list_set',
        functionArgs: [{ argName: 'ip_list', argValue: (config.ip_list || []).join(',') }],
      });
    }
    if (config.ua_list?.length) {
      // 官方函数名为 ali_ua：ua 为 User-Agent 列表，type 为 black / white
      functions.push({
        functionName: 'ali_ua',
        functionArgs: [
          { argName: 'ua', argValue: (config.ua_list || []).join(',') },
          { argName: 'type', argValue: config.ua_mode === 'whitelist' ? 'white' : 'black' },
        ],
      });
    }
    return functions;
  }
}
