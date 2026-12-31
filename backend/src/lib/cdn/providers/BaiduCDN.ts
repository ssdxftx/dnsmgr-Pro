import { BaiduCloud } from '../../clients/BaiduCloud.js';
import type { CdnProvider, CdnDomainItem, AdvancedDomainConfig } from '../types.js';
import { catalogPath, fileExtensions, normalizeValue, parsePathRule } from '../pathRule.js';
import { mapPool } from '../../util.js';
import { cachedDetail, credentialCacheId } from '../detailCache.js';

function parsePeer(peer: string): { host: string; port: number } | null {
  const m = String(peer).match(/^https?:\/\/(\[[^\]]+\]|[^/:]+)(?::(\d+))?/);
  if (!m) return null;
  return { host: m[1], port: m[2] ? Number(m[2]) : 80 };
}

function isIp(host: string): boolean {
  return /^[\d.]+$/.test(host) || host.includes(':');
}

export class BaiduCDN implements CdnProvider {
  private client: BaiduCloud;
  private error = '';
  private cacheId: string;

  constructor(config: Record<string, any>) {
    this.client = new BaiduCloud(config.AccessKeyId, config.SecretAccessKey, 'cdn.baidubce.com');
    this.cacheId = credentialCacheId(config.AccessKeyId, config.SecretAccessKey);
  }

  getError() {
    return this.error;
  }

  private async call(method: string, path: string, query?: Record<string, any> | null, params?: Record<string, any> | null): Promise<any> {
    try {
      return await this.client.request(method, path, query, params);
    } catch (e: any) {
      this.error = e.message || String(e);
      return false;
    }
  }

  async check() {
    return (await this.call('GET', '/v2/domain')) !== false;
  }

  async createDomain(domain: string, origin: string, originType: string, serviceArea: string): Promise<string | false> {
    const origins = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .flatMap((v) => {
        const host = v.replace(/^https?:\/\//, '').split(':')[0];
        return [
          { peer: `http://${host}:80`, backup: false, weight: 1 },
          { peer: `https://${host}:443`, backup: false, weight: 1 },
        ];
      });
    const body = { form: 'default', origin: origins, defaultHost: domain, follow302: false };
    if (!(await this.call('PUT', `/v2/domain/${domain}`, null, body))) return false;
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
    const data = await this.call('GET', `/v2/domain/${domain}`);
    if (!data) return false;
    return data && data.cname ? String(data.cname) : false;
  }

  private async getDomainDetail(domain: string): Promise<any | false> {
    return this.call('GET', `/v2/domain/${domain}`);
  }

  async listDomains(): Promise<CdnDomainItem[] | false> {
    const data = await this.call('GET', '/v2/domain');
    if (!data) return false;
    const domains = data.domains || [];
    // 域名详情彼此独立，4 并发拉取，避免逐域名串行 N 次请求
    const items = await mapPool(domains, 8, async (d: any) => {
      const name = d.domain || d.Domain || '';
      if (!name) return null;
      const detailKey = this.cacheId ? `baidu:${this.cacheId}:detail:${name}` : '';
      const detail = await cachedDetail(detailKey, 30_000, () => this.getDomainDetail(name));
      if (!detail) return null;
      const origins: string[] = [];
      let httpPort = 80;
      let httpsPort = 443;
      let originType = '';
      for (const o of detail.origin || []) {
        const p = parsePeer(o.peer || '');
        if (!p) continue;
        if ((o.peer || '').startsWith('https:')) httpsPort = p.port;
        else httpPort = p.port;
        if (!origins.includes(p.host)) origins.push(p.host);
        originType = isIp(p.host) ? 'ipaddr' : 'domain';
      }
      const https = detail.https || {};
      return {
        domain: name,
        cname: detail.cname || '',
        status: String(detail.status || '').toUpperCase() === 'STOPPED' ? 'offline' : 'online',
        area: 'mainland_china',
        origin: origins.join(';'),
        origin_type: originType,
        origin_host: detail.defaultHost || detail.domain || '',
        origin_protocol: 'follow',
        http_port: httpPort,
        https_port: httpsPort,
        https_enabled: https.enabled === true,
        force_redirect: https.httpRedirect === true,
      } as CdnDomainItem;
    });
    return items.filter((x): x is CdnDomainItem => !!x);
  }

  async deleteDomain(domain: string) {
    return (await this.call('DELETE', `/v2/domain/${domain}`)) !== false;
  }

  async setDomainStatus(domain: string, status: string) {
    const action = status === 'offline' ? 'disable' : 'enable';
    // BCE 签名需把查询参数与 path 分开，否则 '?' 会被编码进 canonicalUri 导致签名不匹配
    return (await this.call('POST', `/v2/domain/${domain}`, { [action]: '' })) !== false;
  }

  async updateOrigin(domain: string, origin: string, originType: string, originHost: string, originProtocol: string, httpPort: number, httpsPort: number) {
    const hp = Number(httpPort) || 80;
    const hsp = Number(httpsPort) || 443;
    const proto = originProtocol === 'https' ? 'https' : originProtocol === 'follow' ? '*' : 'http';
    const hosts = origin
      .split(';')
      .map((v) => v.trim())
      .filter((v) => v !== '')
      .map((v) => v.replace(/^https?:\/\//, '').split(':')[0]);

    // 新版 originConfig 接口：逐源站指定类型、协议与端口
    const originConfig = hosts.map((host) => {
      const item: Record<string, any> = {
        addr: host,
        type: isIp(host) ? 'IP' : 'DOMAIN',
        weight: 100,
        upstreamProtocol: proto,
        backup: false,
        httpPort: hp,
        httpsPort: hsp,
      };
      if (originHost) item.host = originHost;
      return item;
    });
    let ok = await this.call('PUT', `/v2/domain/${domain}/config`, { originConfig: '' }, { originConfig });
    if (ok === false) {
      // 新版校验不通过时回退旧版 ?origin，避免多域名源站等场景回归失败
      const originList = hosts.flatMap((host) => [
        { peer: `http://${host}:${hp}`, backup: false, weight: 100 },
        { peer: `https://${host}:${hsp}`, backup: false, weight: 100 },
      ]);
      const legacy: Record<string, any> = { origin: originList };
      if (originHost) legacy.defaultHost = originHost;
      ok = await this.call('PUT', `/v2/domain/${domain}/config`, { origin: '' }, legacy);
      if (ok === false) return false;
    }

    return (await this.call('PUT', `/v2/domain/${domain}/config`, { originProtocol: '' }, { originProtocol: { value: proto } })) !== false;
  }

  async setCacheRules(domain: string, rules: any[]) {
    const cacheTtl = rules
      .map((r, idx) => {
        const parsed = parsePathRule(r?.path);
        const ttl = Math.max(0, Number(r?.ttl) || 0);
        let type = 'exactPath';
        let value = normalizeValue(parsed.value);
        if (parsed.type === 'global') {
          type = 'path';
          value = '/';
        } else if (parsed.type === 'file_extension') {
          type = 'suffix';
          const exts = fileExtensions(parsed.value).map((e) => '.' + e);
          if (!exts.length) return null;
          value = exts.join(',');
        } else if (parsed.type === 'catalog') {
          type = 'path';
          value = catalogPath(parsed.value) + '/';
        }
        return { type, value, ttl, weight: rules.length - idx, overrideOrigin: true };
      })
      .filter(Boolean);
    return (await this.call('PUT', `/v2/domain/${domain}/config`, { cacheTtl: '' }, { cacheTtl })) !== false;
  }

  async setHttps(domain: string, enabled: boolean, forceRedirect: boolean) {
    if (!enabled) {
      await this.call('DELETE', `/v2/domain/${domain}/certificates`);
      return true;
    }
    let certId = '';
    try {
      const cert = await this.call('GET', `/v2/domain/${domain}/certificates`);
      if (cert && cert !== false) certId = cert.certId || '';
    } catch {
      certId = '';
    }
    const https = { enabled: true, certId, httpRedirect: !!forceRedirect, httpRedirectCode: forceRedirect ? 301 : 0, httpsRedirect: false };
    return (await this.call('PUT', `/v2/domain/${domain}/config`, { https: '' }, { https })) !== false;
  }

  async purge(urls: string[], type: 'url' | 'dir'): Promise<string | false> {
    // 目录刷新任务项为 { url, type: 'directory' }，且目录 URL 必须以 / 结尾
    const tasks =
      type === 'dir'
        ? urls.map((u) => ({ url: /\/$/.test(u) ? u : u + '/', type: 'directory' }))
        : urls.map((u) => ({ url: u }));
    const data = await this.call('POST', '/v2/cache/purge', null, { tasks });
    if (data === false) return false;
    return (data && data.id) ? String(data.id) : 'ok';
  }

  async preheat(urls: string[]): Promise<string | false> {
    const data = await this.call('POST', '/v2/cache/prefetch', null, { tasks: urls.map((u) => ({ url: u })) });
    if (data === false) return false;
    return (data && data.id) ? String(data.id) : 'ok';
  }


  // ===== 统一高级域名配置（百度云按 ?https / ?hsts / ?follow302 分组读写）=====
  async getAdvancedConfig(domain: string): Promise<Partial<AdvancedDomainConfig> | false> {
    const httpsRes = await this.call('GET', `/v2/domain/${domain}/config`, { https: '' });
    if (!httpsRes) return false;
    const h = (httpsRes as any).https || {};
    const out: Partial<AdvancedDomainConfig> = {
      https: h.enabled === true,
      forceHttps: h.httpRedirect === true,
      http2: h.http2Enabled === true,
    };
    if (Array.isArray(h.sslProtocols) && h.sslProtocols.length) out.tlsMinVersion = String(h.sslProtocols[0]);
    const hstsRes: any = await this.call('GET', `/v2/domain/${domain}/config`, { hsts: '' });
    if (hstsRes && hstsRes !== false) {
      const hs = hstsRes.hsts || {};
      const days = Number(hs.maxAge ?? -1);
      out.hsts = days >= 0;
      if (days >= 0) out.hstsMaxAge = days * 86400;
    }
    // 回源跟随 302 有独立配置分组：GET /v2/domain/{domain}/config?follow302
    const followRes: any = await this.call('GET', `/v2/domain/${domain}/config`, { follow302: '' });
    if (followRes && followRes !== false && followRes.follow302 !== undefined) {
      out.followRedirect = followRes.follow302 === true;
    }
    return out;
  }

  async setAdvancedConfig(domain: string, patch: Partial<AdvancedDomainConfig>): Promise<boolean> {
    if (!patch || typeof patch !== 'object') return false;
    let touched = 0;
    if (
      patch.https !== undefined || patch.forceHttps !== undefined || patch.http2 !== undefined ||
      patch.tlsMinVersion !== undefined
    ) {
      const cur: any = await this.call('GET', `/v2/domain/${domain}/config`, { https: '' });
      if (cur === false) return false;
      const https: Record<string, any> = { ...((cur as any).https || {}) };
      if (patch.https !== undefined) https.enabled = !!patch.https;
      if (patch.forceHttps !== undefined) {
        https.httpRedirect = !!patch.forceHttps;
        if (patch.forceHttps) https.httpRedirectCode = 301;
      }
      if (patch.http2 !== undefined) https.http2Enabled = !!patch.http2;
      if (patch.tlsMinVersion !== undefined) {
        const v = String(patch.tlsMinVersion || '').trim();
        https.sslProtocols = v ? [v] : [];
      }
      if ((await this.call('PUT', `/v2/domain/${domain}/config`, { https: '' }, { https })) === false) return false;
      touched++;
    }
    if (patch.hsts !== undefined || patch.hstsMaxAge !== undefined) {
      const sec = Math.max(0, Math.floor(Number(patch.hstsMaxAge ?? 31536000) || 0));
      const days = sec > 0 ? Math.max(1, Math.round(sec / 86400)) : 0;
      const on = patch.hsts === undefined ? true : !!patch.hsts;
      const hsts = { maxAge: on ? days : -1, includeSubDomains: false, preload: false };
      if ((await this.call('PUT', `/v2/domain/${domain}/config`, { hsts: '' }, { hsts })) === false) return false;
      touched++;
    }
    if (patch.followRedirect !== undefined) {
      if ((await this.call('PUT', `/v2/domain/${domain}/config`, { follow302: '' }, { follow302: !!patch.followRedirect })) === false) return false;
      touched++;
    }
    if (!touched) {
      this.error = '没有可下发的百度智能云 CDN 高级配置字段';
      return false;
    }
    return true;
  }

  // ===== 刷新 / 预热任务与日志下载 =====
  private taskRange() {
    const end = new Date();
    const start = new Date(end.getTime() - 24 * 3600_000);
    return { startTime: start.toISOString(), endTime: end.toISOString() };
  }

  // 百度按时间范围查询单次最多返回 100 条，需按 nextMarker 翻页拉取后再本地分页
  private async fetchAllTasks(path: string, cap = 1000): Promise<any[] | false> {
    const out: any[] = [];
    let marker = '';
    for (let i = 0; i < 20 && out.length < cap; i++) {
      const query: Record<string, any> = { ...this.taskRange() };
      if (marker) query.marker = marker;
      const data: any = await this.call('GET', path, query);
      if (!data) return out.length ? out : false;
      const detail = Array.isArray(data.details) ? data.details : [];
      out.push(...detail);
      if (!data.isTruncated || !data.nextMarker || !detail.length) break;
      marker = String(data.nextMarker);
    }
    return out.slice(0, cap);
  }

  async listPurgeTasks(_zoneId: string | null, page = 1, size = 20) {
    const all = await this.fetchAllTasks('/v2/cache/purge');
    if (all === false) return false;
    const list = all.slice((page - 1) * size, page * size);
    return { total: all.length, list };
  }

  async listPrefetchTasks(_zoneId: string | null, page = 1, size = 20) {
    const all = await this.fetchAllTasks('/v2/cache/prefetch');
    if (all === false) return false;
    const list = all.slice((page - 1) * size, page * size);
    return { total: all.length, list };
  }

  async listDomainLogs(domain: string, startTime: string, endTime: string, page = 1, size = 20) {
    const data: any = await this.call('POST', '/v2/log/list', null, {
      startTime,
      endTime,
      domains: [domain],
      pageNo: page,
      pageSize: size,
    });
    if (!data) return false;
    const list = data.urls || [];
    return { total: Number(data.totalCount || list.length), list };
  }

  async getAccess(domain: string): Promise<Record<string, any> | false> {
    const out: Record<string, any> = { referer_mode: 'off', referer_list: [], ip_mode: 'off', ip_list: [], ua_list: [] };
    const referer = await this.call('GET', `/v2/domain/${domain}/config`, { refererACL: '' });
    if (referer && referer !== false) {
      const acl = referer.refererACL || {};
      if (acl.blackList?.length) {
        out.referer_mode = 'blacklist';
        out.referer_list = acl.blackList;
      } else if (acl.whiteList?.length) {
        out.referer_mode = 'whitelist';
        out.referer_list = acl.whiteList;
      }
    }
    const ipacl = await this.call('GET', `/v2/domain/${domain}/config`, { ipACL: '' });
    if (ipacl && ipacl !== false) {
      const acl = ipacl.ipACL || {};
      if (acl.blackList?.length) {
        out.ip_mode = 'blacklist';
        out.ip_list = acl.blackList;
      } else if (acl.whiteList?.length) {
        out.ip_mode = 'whitelist';
        out.ip_list = acl.whiteList;
      }
    }
    const uaacl = await this.call('GET', `/v2/domain/${domain}/config`, { uaAcl: '' });
    if (uaacl && uaacl !== false) {
      const acl = uaacl.uaAcl || {};
      out.ua_list = acl.blackList || [];
    }
    return out;
  }

  async setAccess(domain: string, config: Record<string, any>): Promise<boolean> {
    const refererMode = config.referer_mode || 'off';
    const refererACL: Record<string, any> = { allowEmpty: (config.referer_list || []).length === 0 };
    if (refererMode === 'blacklist') refererACL.blackList = config.referer_list || [];
    else if (refererMode === 'whitelist') refererACL.whiteList = config.referer_list || [];
    if ((await this.call('PUT', `/v2/domain/${domain}/config`, { refererACL: '' }, { refererACL })) === false) return false;

    const ipMode = config.ip_mode || 'off';
    const ipACL: Record<string, any> = {};
    if (ipMode === 'blacklist') ipACL.blackList = config.ip_list || [];
    else if (ipMode === 'whitelist') ipACL.whiteList = config.ip_list || [];
    if ((await this.call('PUT', `/v2/domain/${domain}/config`, { ipACL: '' }, { ipACL })) === false) return false;

    const uaList = config.ua_list || [];
    const uaAcl: Record<string, any> = { blackList: uaList };
    return (await this.call('PUT', `/v2/domain/${domain}/config`, { uaAcl: '' }, { uaAcl })) !== false;
  }
}