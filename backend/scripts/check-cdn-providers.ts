// CDN 服务商能力补齐自检：不连真实云端，用注入的假客户端验证参数拼装与能力探测。
function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    console.error('失败：' + message);
    process.exit(1);
  }
  console.log('通过：' + message);
}

const { TencentCDN } = await import('../src/lib/cdn/providers/TencentCDN.js');
const { AliyunCDN } = await import('../src/lib/cdn/providers/AliyunCDN.js');
const { WangsuCDN } = await import('../src/lib/cdn/providers/WangsuCDN.js');
const { CdnetworksCDN } = await import('../src/lib/cdn/providers/CdnetworksCDN.js');
const { VolcengineCDN } = await import('../src/lib/cdn/providers/VolcengineCDN.js');
const { HuaweiCDN } = await import('../src/lib/cdn/providers/HuaweiCDN.js');
const { BaiduCDN } = await import('../src/lib/cdn/providers/BaiduCDN.js');
const { KingsoftCDN } = await import('../src/lib/cdn/providers/KingsoftCDN.js');
const { providerCapabilities, getCdnConfigList } = await import('../src/lib/cdn/factory.js');
const { getCatalog, listCatalogs } = await import('../src/lib/cdn/statistics/catalog/index.js');
const { hasCdnStatistics } = await import('../src/lib/cdn/statistics/index.js');

// 1) 能力探测：基础能力 + 高级能力统一来源
const tc = providerCapabilities('tencent_cdn');
assert(tc.access === true && tc.accessRead === true && tc.accessWrite === true, '腾讯云 CDN 声明可读写访问控制');
const ac = providerCapabilities('aliyun_cdn');
assert(ac.accessRead === true, '阿里云 CDN 声明可读取访问控制');
const ws = providerCapabilities('wangsu_cdn');
assert(ws.list === true && ws.origin === true && ws.https === true, '网宿 CDN 声明域名列表 / 回源 / HTTPS');
const volcCaps = providerCapabilities('volcengine_cdn');
assert(volcCaps.stats === true, '火山引擎 CDN 声明已接入统计');
const hwCaps = providerCapabilities('huawei_cdn');
assert(hwCaps.stats === true, '华为云 CDN 声明已接入统计');
const eoCaps = providerCapabilities('tencent_edgeone');
assert(eoCaps.functions === true && eoCaps.rules === true && eoCaps.zoneManage === true, 'EdgeOne 站点级能力仍完整');
const configList = getCdnConfigList();
assert(Object.values(configList).every((x: any) => x.capabilities && typeof x.capabilities.create === 'boolean'), '能力清单为每个服务商返回基础能力布尔值');

// 2) 腾讯云 CDN 访问控制读取：解析 Referer / IP / UA 三组配置
{
  const p: any = new TencentCDN({ SecretId: 'id', SecretKey: 'key' });
  p.client = {
    request: async (action: string) => {
      if (action !== 'DescribeDomainsConfig') throw new Error('unexpected ' + action);
      return {
        Domains: [
          {
            Domain: 'a.example.com',
            Referer: { Switch: 'on', RefererRules: [{ RefererType: 'whitelist', Rules: ['a.com', 'b.com'] }] },
            IpFilter: { Switch: 'on', FilterType: 'blacklist', Filters: ['1.1.1.1'] },
            UserAgentFilter: { Switch: 'on', FilterRules: [{ Value: ['curl', 'bot'] }] },
          },
        ],
      };
    },
  };
  const cfg = await p.getAccess('a.example.com');
  assert(!!cfg && cfg.referer_mode === 'whitelist' && cfg.referer_list.join(',') === 'a.com,b.com', '腾讯云 CDN 正确读出 Referer 白名单');
  assert(cfg.ip_mode === 'blacklist' && cfg.ip_list.join(',') === '1.1.1.1', '腾讯云 CDN 正确读出 IP 黑名单');
  assert(cfg.ua_list.join(',') === 'curl,bot', '腾讯云 CDN 正确读出 User-Agent 黑名单');
}

// 3) 阿里云 CDN 访问控制读取：解析 FunctionName + FunctionArgs
{
  const p: any = new AliyunCDN({ AccessKeyId: 'id', AccessKeySecret: 'key' });
  p.client = {
    request: async (param: any) => {
      if (param.Action !== 'DescribeCdnDomainConfigs') throw new Error('unexpected ' + param.Action);
      return {
        DomainConfigs: {
          DomainConfig: [
            { FunctionName: 'referer_white_list_set', FunctionArgs: { FunctionArg: [{ argName: 'refer_domain_allow_list', argValue: 'a.com,b.com' }] } },
            { FunctionName: 'ip_allow_list_set', FunctionArgs: { FunctionArg: [{ argName: 'ip_list', argValue: '2.2.2.2,3.3.3.3' }] } },
            { FunctionName: 'ua_black_list_set', FunctionArgs: { FunctionArg: [{ argName: 'ua_list', argValue: 'spider;bot' }] } },
          ],
        },
      };
    },
  };
  const cfg = await p.getAccess('a.example.com');
  assert(!!cfg && cfg.referer_mode === 'whitelist' && cfg.referer_list.join(',') === 'a.com,b.com', '阿里云 CDN 正确读出 Referer 白名单');
  assert(cfg.ip_mode === 'whitelist' && cfg.ip_list.length === 2, '阿里云 CDN 正确读出 IP 白名单');
  assert(cfg.ua_list.join(',') === 'spider,bot', '阿里云 CDN 正确读出 User-Agent 黑名单');
}

// 4) 网宿域名列表：优先 /api/domainlist 并解析 domain-summaryList
{
  const p: any = new WangsuCDN({ AccessKey: 'ak', SecretKey: 'sk' });
  const paths: string[] = [];
  p.client = {
    request: async (_method: string, path: string) => {
      paths.push(path);
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          'domain-summaryList': [
            { 'domain-name': 'ws.example.com', cname: 'ws.cdn.net', 'origin-ips': '1.2.3.4', status: 'online', enabled: 'true' },
            { 'domain-name': 'off.example.com', cname: 'off.cdn.net', enabled: 'false' },
          ],
        }),
      };
    },
  };
  const list = await p.listDomains();
  assert(Array.isArray(list) && list.length === 2, '网宿 CDN 返回解析后的域名列表');
  assert(paths[0] === '/api/domainlist', '网宿 CDN 优先调用 /api/domainlist');
  assert(list[0].domain === 'ws.example.com' && list[0].origin === '1.2.3.4' && list[0].status === 'online', '网宿 CDN 映射域名 / 源站 / 状态');
  assert(list[1].status === 'offline', '网宿 CDN 识别 enabled=false 为已停用');
}

// 5) CDNetworks 域名列表：兼容 domain-list 结构
{
  const p: any = new CdnetworksCDN({ AccessKey: 'ak', SecretKey: 'sk', ContractId: 'c1' });
  p.client = {
    request: async (_method: string, path: string) => ({
      status: 200,
      headers: {},
      body: JSON.stringify({ 'domain-list': [{ 'domain-name': 'cdn.example.com', cname: 'cdn.cdnetworks.com', 'origin-ips': '5.6.7.8', enabled: 'true' }] }),
    }),
  };
  const list = await p.listDomains();
  assert(Array.isArray(list) && list.length === 1 && list[0].domain === 'cdn.example.com', 'CDNetworks 解析 domain-list 域名列表');
}

// 6) 统计目录：新接入的火山 / 华为已注册且可查询
const routes = listCatalogs().map((c) => c.route);
assert(routes.includes('volcengine_cdn') && routes.includes('huawei_cdn'), '统计目录包含火山引擎与华为云 CDN');
assert(!!getCatalog('volcengine_cdn')?.metrics.length && !!getCatalog('huawei_cdn')?.metrics.length, '两家统计目录均有指标定义');
assert(hasCdnStatistics('volcengine_cdn') && hasCdnStatistics('huawei_cdn'), '两家统计已注册在线查询处理器');

// 7) 新增 5 家统计接入：检查目录指标定义与详情取数（注入假客户端，不访问网络）
const newStatsRoutes = ['baidu_cdn', 'qiniu_cdn', 'baishan_cdn', 'kingsoft_cdn', 'wangsu_cdn'];
for (const route of newStatsRoutes) {
  assert(!!getCatalog(route)?.metrics.length, `${route} 已定义统计目录指标`);
  assert(hasCdnStatistics(route), `${route} 已注册在线统计处理器`);
}

const { buildTimeline } = await import('../src/lib/cdn/statistics/detail/shared.js');
const { fetchBaiduCdnDetail } = await import('../src/lib/cdn/statistics/detail/baiduCdn.js');
const { fetchQiniuCdnDetail } = await import('../src/lib/cdn/statistics/detail/qiniuCdn.js');
const { fetchBaishanCdnDetail } = await import('../src/lib/cdn/statistics/detail/baishanCdn.js');
const { fetchKingsoftCdnDetail } = await import('../src/lib/cdn/statistics/detail/kingsoftCdn.js');
const { fetchWangsuCdnDetail } = await import('../src/lib/cdn/statistics/detail/wangsuCdn.js');

function statCtx(route: string, catalog: any, config: Record<string, any>) {
  const end = new Date(Math.floor(Date.now() / 300_000) * 300_000);
  const start = new Date(end.getTime() - 3_600_000);
  const timeline = buildTimeline(start, end);
  return {
    catalog,
    ctx: {
      config,
      domains: [{ name: 'a.example.com', route }],
      timeline,
      groups: new Set<string>(catalog.groups),
      filters: {},
      top: [],
    },
    timeline,
  };
}

function pad2(n: number) {
  return n < 10 ? '0' + n : String(n);
}
function bjParts(ts: number) {
  const d = new Date(ts + 8 * 3600_000);
  return {
    date: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    hm: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`,
    hms: `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:00`,
    h: pad2(d.getUTCHours()),
    m: pad2(d.getUTCMinutes()),
  };
}
function statSeries(part: any, key: string): (number | null)[] | undefined {
  return part.series.find((s: any) => s.key === key)?.values;
}

// 7.1 百度智能云
{
  const { BaiduCloud } = await import('../src/lib/clients/BaiduCloud.js');
  const orig = BaiduCloud.prototype.request;
  const { catalog, ctx } = statCtx('baidu_cdn', getCatalog('baidu_cdn')!, { AccessKeyId: 'ak', SecretAccessKey: 'sk' });
  BaiduCloud.prototype.request = async function (_m: string, _p: string, _q: any, body: any) {
    const iso = ctx.timeline.start.toISOString();
    if (body.metric === 'flow') {
      return {
        details: [
          { timestamp: iso, key: 'a.example.com', flow: '1000', bps: '8000' },
          { timestamp: iso, key: 'b.example.com', flow: '500', bps: '4000' },
        ],
      };
    }
    if (body.metric === 'real_hit') return { details: [{ timestamp: iso, key: 'a.example.com', hitrate: 0.9 }] };
    if (body.metric === 'httpcode') return { details: [{ timestamp: iso, counters: [{ name: 200, count: 3 }, { name: 503, count: 1 }] }] };
    if (body.metric === 'pv') return { details: [{ timestamp: iso, key: 'a.example.com', pv: 42 }] };
    return { details: [] };
  };
  try {
    const part = await fetchBaiduCdnDetail(catalog, ctx as any);
    assert(statSeries(part, 'flux')?.[0] === 1500, '百度统计合并多域名流量');
    assert(statSeries(part, 'bw')?.[0] === 12000, '百度统计合并多域名带宽');
    assert(statSeries(part, 'hit_rate')?.[0] === 90, '百度字节命中率 0~1 换算为百分比');
    assert(statSeries(part, 'sc_2xx')?.[0] === 3 && statSeries(part, 'sc_5xx')?.[0] === 1, '百度状态码按 2xx/5xx 归类');
    assert(part.breakdowns[0]?.rows.length === 2, '百度返回域名流量排行');
  } finally {
    BaiduCloud.prototype.request = orig;
  }
}

// 7.2 七牛云
{
  const { Qiniu } = await import('../src/lib/clients/Qiniu.js');
  const orig = Qiniu.prototype.request;
  const catalog = getCatalog('qiniu_cdn')!;
  const { ctx } = statCtx('qiniu_cdn', catalog, { AccessKey: 'ak', SecretKey: 'sk' });
  const p = bjParts(ctx.timeline.start.getTime());
  const point = `${p.date}-${p.h}-${p.m}`;
  let statusIsp = '';
  Qiniu.prototype.request = async function (_m: string, path: string, _q: any, body: any) {
    if (path.endsWith('/monitoring/flow')) return { time: [`${p.date} ${p.hms}`], data: { 'a.example.com': { china: [100], oversea: [50] } } };
    if (path.endsWith('/monitoring/bandwidth')) return { time: [`${p.date} ${p.hms}`], data: { 'a.example.com': { china: [8000], oversea: [1000] } } };
    if (path.endsWith('/loganalyze/reqcount')) return { points: [point], reqCount: [10] };
    if (path.endsWith('/loganalyze/hitmiss')) return { points: [point], trafficHit: [90], trafficMiss: [10] };
    if (path.endsWith('/loganalyze/statuscode')) { statusIsp = String(body?.isp || ''); return { points: [point], codes: { '200': [7], '404': [2] } }; }
    return {};
  };
  try {
    const part = await fetchQiniuCdnDetail(catalog, ctx as any);
    assert(statSeries(part, 'flux')?.[0] === 150, '七牛统计国内+海外流量求和');
    assert(statSeries(part, 'bw')?.[0] === 9000, '七牛统计带宽求和');
    assert(statSeries(part, 'req')?.[0] === 10, '七牛请求数取 reqCount');
    assert(statSeries(part, 'hit_rate')?.[0] === 90, '七牛命中率由命中/未命中流量派生');
    assert(statSeries(part, 'sc_2xx')?.[0] === 7 && statSeries(part, 'sc_4xx')?.[0] === 2, '七牛状态码按类聚合');
    assert(statusIsp === 'all', '七牛状态码统计携带 isp 参数');
  } finally {
    Qiniu.prototype.request = orig;
  }
}

// 7.3 白山云
{
  const { BaiShan } = await import('../src/lib/clients/BaiShan.js');
  const orig = BaiShan.prototype.request;
  const catalog = getCatalog('baishan_cdn')!;
  const { ctx } = statCtx('baishan_cdn', catalog, { Token: 'tk' });
  const tsSec = Math.floor(ctx.timeline.start.getTime() / 1000);
  let badTimeParam = '';
  BaiShan.prototype.request = async function (_m: string, path: string, query: any) {
    if (query && ('start_timestamp' in query || 'end_timestamp' in query)) badTimeParam = 'legacy';
    if (query && !(query.start_time && query.end_time)) badTimeParam = 'missing';
    if (path === '/v2/stat/bandwidth') {
      const v = query.data_type === 'traffic' ? 200 : 3000;
      return [[tsSec, v]];
    }
    if (path === '/v2/stat/request') return [[tsSec, 12]];
    if (path === '/v2/stat/httpcode') return [[tsSec, { '200': 5, '503': 1 }]];
    if (path === '/v2/stat/bandwidth/eachDomain') return { 'a.example.com': { domain: 'a.example.com', data: [[tsSec, 200]] } };
    return [];
  };
  try {
    const part = await fetchBaishanCdnDetail(catalog, ctx as any);
    assert(statSeries(part, 'flux')?.[0] === 200, '白山统计流量');
    assert(statSeries(part, 'bw')?.[0] === 3000, '白山统计带宽');
    assert(statSeries(part, 'req')?.[0] === 12, '白山统计请求数');
    assert(statSeries(part, 'sc_2xx')?.[0] === 5 && statSeries(part, 'sc_5xx')?.[0] === 1, '白山状态码按类聚合');
    assert(part.breakdowns[0]?.rows.length === 1, '白山返回分域名流量排行');
    assert(badTimeParam === '', '白山统计使用 start_time / end_time 时间参数');
  } finally {
    BaiShan.prototype.request = orig;
  }
}

// 7.4 金山云
{
  const { Kingsoft } = await import('../src/lib/clients/Kingsoft.js');
  const orig = Kingsoft.prototype.get;
  const catalog = getCatalog('kingsoft_cdn')!;
  const { ctx } = statCtx('kingsoft_cdn', catalog, { AccessKey: 'ak', SecretKey: 'sk' });
  const p = bjParts(ctx.timeline.start.getTime());
  const timeStr = `${p.date}T${p.hm}+0800`;
  const ksCalls: Array<{ action: string; version: string; path: string; params: any }> = [];
  Kingsoft.prototype.get = async function (_action: string, _v: string, _p: string, params: any) {
    ksCalls.push({ action: _action, version: _v, path: _p, params });
    switch (_action) {
      case 'GetCdnDomains':
        return { Domains: [{ DomainName: 'a.example.com', DomainId: 'd1', CdnType: 'page' }], TotalCount: 1 };
      case 'GetFlowData':
        return { Datas: [{ Time: timeStr, Flow: params.DataType === 'origin' ? 100 : 400 }] };
      case 'GetBandwidthData':
        return { Datas: [{ Time: timeStr, Bw: params.DataType === 'origin' ? 500 : 2000 }] };
      case 'GetPvData':
        return { Datas: [{ Time: timeStr, Pv: 20, SrcPv: 4 }] };
      case 'GetTopUrlData':
        return { Datas: [{ Url: 'http://a.example.com/x', Pv: 5, Flow: 300 }] };
      default:
        return {};
    }
  };
  try {
    const part = await fetchKingsoftCdnDetail(catalog, ctx as any);
    assert(statSeries(part, 'flux')?.[0] === 400 && statSeries(part, 'bs_flux')?.[0] === 100, '金山统计边缘 / 回源流量');
    assert(statSeries(part, 'req')?.[0] === 20 && statSeries(part, 'origin_req')?.[0] === 4, '金山请求数取 Pv / SrcPv');
    assert(statSeries(part, 'hit_rate')?.[0] === 75, '金山命中率由流量派生');
    assert(part.breakdowns[0]?.rows[0]?.label === 'http://a.example.com/x', '金山返回 TOP URL 排行');
    const statCalls = ksCalls.filter((c) => ['GetFlowData', 'GetBandwidthData', 'GetPvData'].includes(c.action));
    assert(statCalls.length > 0 && statCalls.every((c) => c.params.ResultType === '0'), '金山统计请求携带必填 ResultType');
    const topCall = ksCalls.find((c) => c.action === 'GetTopUrlData');
    assert(!!topCall && topCall.version === '2020-06-30' && topCall.params.Domains === 'a.example.com' && topCall.params.SortBy === 'flow', '金山 TOP URL 使用 2020-06-30 版本与 Domains/SortBy');
  } finally {
    Kingsoft.prototype.get = orig;
  }
}

// 7.5 网宿
{
  const { Cdnetworks } = await import('../src/lib/clients/Cdnetworks.js');
  const orig = Cdnetworks.prototype.request;
  const catalog = getCatalog('wangsu_cdn')!;
  const { ctx } = statCtx('wangsu_cdn', catalog, { AccessKey: 'ak', SecretKey: 'sk' });
  const p = bjParts(ctx.timeline.start.getTime());
  const stamp = `${p.date} ${p.hm}`;
  Cdnetworks.prototype.request = async function (_m: string, path: string) {
    if (path.startsWith('/api/report/domaintraffic')) {
      return { status: 200, headers: {}, body: JSON.stringify({ dataSeries: [{ timestamp: stamp, traffic: 1 }] }) };
    }
    if (path.startsWith('/api/report/domainbandwidth')) {
      return { status: 200, headers: {}, body: JSON.stringify({ bandwidthReportList: [{ timestamp: stamp, bandwidth: 2 }] }) };
    }
    if (path.startsWith('/api/report/traffic-request/multi-ip-version')) {
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          code: '0',
          data: [{ domain: 'a.example.com', dataSeries: [{ timestamp: stamp, v4Value: '3', v6Value: '4' }] }],
        }),
      };
    }
    return { status: 404, headers: {}, body: JSON.stringify({ message: 'not found' }) };
  };
  try {
    const part = await fetchWangsuCdnDetail(catalog, ctx as any);
    assert(statSeries(part, 'flux')?.[0] === 1048576, '网宿流量按 MB 换算为字节');
    assert(statSeries(part, 'bw')?.[0] === 2_000_000, '网宿带宽按 Mbps 换算为 bps');
    assert(statSeries(part, 'req')?.[0] === 7, '网宿请求数合并 IPv4 / IPv6');
  } finally {
    Cdnetworks.prototype.request = orig;
  }
}


// 7.6 华为云统计：service_area 与状态码归并
{
  const { HuaweiCloud } = await import('../src/lib/clients/HuaweiCloud.js');
  const orig = HuaweiCloud.prototype.request;
  const { catalog, ctx } = statCtx('huawei_cdn', getCatalog('huawei_cdn')!, { AccessKeyId: 'ak', SecretAccessKey: 'sk' });
  const tsMs = ctx.timeline.start.getTime();
  let sawServiceArea = '';
  HuaweiCloud.prototype.request = async function (_m: string, _path: string, query: any) {
    if (query.stat_type === 'flux') { sawServiceArea = String(query.service_area || ''); return { result: { flux: [100] } }; }
    if (query.stat_type === 'http_code_2xx') return { result: { '200': [5], '204': [1] } };
    if (query.stat_type === 'http_code_5xx') return { result: { '503': [2] } };
    return { result: {} };
  };
  try {
    const { fetchHuaweiCdnDetail } = await import('../src/lib/cdn/statistics/detail/huaweiCdn.js');
    const part = await fetchHuaweiCdnDetail(catalog, ctx as any);
    assert(sawServiceArea === 'mainland_china', '华为云统计传递必填 service_area');
    assert(statSeries(part, 'flux')?.[0] === 100, '华为云统计流量取值');
    assert(statSeries(part, 'sc_2xx')?.[0] === 6 && statSeries(part, 'sc_5xx')?.[0] === 2, '华为云状态码按状态码键归并到 2xx/5xx');
  } finally {
    HuaweiCloud.prototype.request = orig;
  }
}

// 8) 统一高级域名配置：6 家主流服务商读写映射
{
  const advRoutes = ['tencent_cdn', 'aliyun_cdn', 'volcengine_cdn', 'huawei_cdn', 'baidu_cdn', 'kingsoft_cdn'];
  for (const r of advRoutes) {
    assert(providerCapabilities(r).advancedConfig === true, `${r} 声明支持统一高级配置`);
  }
  assert(getCdnConfigList().tencent_cdn.advancedFields.includes('http2'), '能力清单返回高级配置字段列表');
}

// 8.1 腾讯云 CDN
{
  const p: any = new TencentCDN({ SecretId: 'id', SecretKey: 'key' });
  let sent: any = null;
  p.client = {
    request: async (action: string, param: any) => {
      if (action === 'DescribeDomainsConfig') {
        return {
          Domains: [
            {
              Domain: 'a.example.com',
              Https: { Switch: 'on', Http2: 'on', Hsts: { Switch: 'on', MaxAge: 86400 }, TlsVersion: ['TLSv1.2', 'TLSv1.3'] },
              ForceRedirect: { Switch: 'on', RedirectType: 'https' },
              Quic: { Switch: 'on' },
              FollowRedirect: { Switch: 'on' },
              Compression: { Switch: 'on' },
              CacheKey: { FullUrlCache: 'off' },
              OriginPullTimeout: { ConnectTimeout: 5, ReceiveTimeout: 30 },
              IpFreqLimit: { Switch: 'on', Qps: 100 },
            },
          ],
        };
      }
      if (action === 'UpdateDomainConfig') { sent = param; return {}; }
      throw new Error('unexpected ' + action);
    },
  };
  const cfg = await p.getAdvancedConfig('a.example.com');
  assert(cfg.https === true && cfg.http2 === true && cfg.forceHttps === true && cfg.hsts === true && cfg.hstsMaxAge === 86400, '腾讯云 CDN 读取 HTTPS/HTTP2/HSTS');
  assert(cfg.http3 === true && cfg.compression === true && cfg.ignoreQuery === true && cfg.followRedirect === true && cfg.ipRateLimit === 100 && cfg.originTimeout === 30, '腾讯云 CDN 读取 HTTP3/压缩/缓存键/回源/限频');
  assert(cfg.tlsMinVersion === 'TLSv1.2', '腾讯云 CDN TLS 最低版本取已启用列表最低项');
  const ok = await p.setAdvancedConfig('a.example.com', { compression: false, hstsMaxAge: 3600, forceHttps: true, http3: true, ignoreQuery: false, followRedirect: false, originTimeout: 45, tlsMinVersion: 'TLSv1.3' });
  assert(ok === true && sent.Compression.Switch === 'off' && sent.Https.Hsts.MaxAge === 3600 && sent.Https.Switch === 'on', '腾讯云 CDN 写入时合并现有 HTTPS 配置');
  assert(sent.ForceRedirect.Switch === 'on' && sent.Quic.Switch === 'on' && sent.FollowRedirect.Switch === 'off', '腾讯云 CDN 强制跳转/QUIC/回源跟随写在顶层字段');
  assert(sent.CacheKey.FullUrlCache === 'on' && sent.OriginPullTimeout.ReceiveTimeout === 45 && Array.isArray(sent.Https.TlsVersion) && sent.Https.TlsVersion.join(',') === 'TLSv1.3', '腾讯云 CDN CacheKey/OriginPullTimeout/TlsVersion 符合官方结构');
  assert(sent.ForceRedirect && !('ForceRedirect' in sent.Https) && !('OriginPullOptimization' in sent), '腾讯云 CDN 不再写入已下线字段');
}

// 8.2 阿里云 CDN
{
  const p: any = new AliyunCDN({ AccessKeyId: 'id', AccessKeySecret: 'key' });
  let funcs: any[] = [];
  p.client = {
    request: async (param: any) => {
      if (param.Action === 'DescribeCdnDomainConfigs') {
        return {
          DomainConfigs: {
            DomainConfig: [
              { FunctionName: 'https_force', FunctionArgs: { FunctionArg: [{ argName: 'enable', argValue: 'on' }] } },
              { FunctionName: 'HSTS', FunctionArgs: { FunctionArg: [{ argName: 'enabled', argValue: 'on' }, { argName: 'https_hsts_max_age', argValue: '86400000' }, { argName: 'https_hsts_include_subdomains', argValue: 'on' }] } },
              { FunctionName: 'https_option', FunctionArgs: { FunctionArg: [{ argName: 'http2', argValue: 'on' }, { argName: 'ocsp_stapling', argValue: 'off' }] } },
              { FunctionName: 'gzip', FunctionArgs: { FunctionArg: [{ argName: 'enable', argValue: 'on' }] } },
              { FunctionName: 'set_hashkey_args', FunctionArgs: { FunctionArg: [{ argName: 'hashkey_args', argValue: '' }, { argName: 'disable', argValue: 'on' }] } },
              { FunctionName: 'follow_302', FunctionArgs: { FunctionArg: [{ argName: 'enable', argValue: 'on' }] } },
              { FunctionName: 'forward_timeout', FunctionArgs: { FunctionArg: [{ argName: 'forward_timeout', argValue: '45' }] } },
              { FunctionName: 'aliauth', FunctionArgs: { FunctionArg: [{ argName: 'auth_type', argValue: 'type_a' }, { argName: 'auth_key1', argValue: 'k1' }, { argName: 'ali_auth_delta', argValue: '600' }] } },
            ],
          },
        };
      }
      if (param.Action === 'BatchSetCdnDomainConfig') { funcs = JSON.parse(param.Functions); return {}; }
      throw new Error('unexpected ' + param.Action);
    },
  };
  const cfg = await p.getAdvancedConfig('a.example.com');
  assert(cfg.forceHttps === true && cfg.hsts === true && cfg.hstsMaxAge === 86400 && cfg.http2 === true && cfg.compression === true && cfg.ignoreQuery === true, '阿里云 CDN 读取高级配置');
  assert(cfg.followRedirect === true && cfg.originTimeout === 45 && cfg.urlAuth?.key === 'k1' && cfg.urlAuth?.ttl === 600 && cfg.urlAuth?.type === 'A', '阿里云 CDN 读取回源/鉴权配置');
  const ok = await p.setAdvancedConfig('a.example.com', { http2: false, compression: true, originTimeout: 60, ignoreQuery: false, urlAuth: { type: 'B', key: 'new', ttl: 300 } });
  assert(ok === true && funcs.some((f) => f.functionName === 'https_option' && f.functionArgs.some((a: any) => a.argName === 'http2' && a.argValue === 'off')), '阿里云 CDN 通过 https_option 下发 HTTP2');
  assert(funcs.some((f) => f.functionName === 'forward_timeout' && f.functionArgs[0].argValue === '60'), '阿里云 CDN 下发回源超时');
  assert(funcs.some((f) => f.functionName === 'aliauth' && f.functionArgs.some((a: any) => a.argName === 'auth_type' && a.argValue === 'type_b')), '阿里云 CDN 通过 aliauth 下发 URL 鉴权');
  assert(funcs.some((f) => f.functionName === 'set_hashkey_args' && f.functionArgs.some((a: any) => a.argName === 'disable' && a.argValue === 'off')), '阿里云 CDN 通过 set_hashkey_args 下发忽略参数');
  assert(!funcs.some((f) => ['http2', 'hsts', 'param_filter', 'type_a', 'https_rewrite'].includes(f.functionName) || f.functionArgs.some((a: any) => a.argName === 'https_rewrite')), '阿里云 CDN 不再下发未定义函数/参数');
}

// 8.3 火山引擎 CDN
{
  const p: any = new VolcengineCDN({ AccessKeyId: 'id', SecretAccessKey: 'key' });
  let sent: any = null;
  p.client = {
    request: async (_m: string, action: string, param: any) => {
      if (action === 'DescribeCdnConfig') {
        return {
          DomainConfig: {
            HTTPS: { Switch: true, HTTP2: true, ForcedRedirect: { EnableForcedRedirect: true }, Hsts: { Switch: true, Ttl: 3600, Subdomain: 'include' } },
            Quic: { Switch: true },
            Compression: { Switch: true },
            FollowRedirect: true,
            Timeout: { Switch: true, TimeoutRules: [{ TimeoutAction: { TcpTimeout: 5, HttpTimeout: 40, HttpFirstByteTimeout: 40 } }] },
            AreaAccessRule: { Switch: true, RuleType: 'deny', Area: ['CN'] },
          },
        };
      }
      if (action === 'UpdateCdnConfig') { sent = param; return {}; }
      throw new Error('unexpected ' + action);
    },
  };
  const cfg = await p.getAdvancedConfig('a.example.com');
  assert(cfg.https === true && cfg.forceHttps === true && cfg.http2 === true && cfg.hsts === true && cfg.hstsMaxAge === 3600 && cfg.http3 === true, '火山引擎 CDN 读取协议/QUIC 与 HSTS');
  assert(cfg.compression === true && cfg.followRedirect === true && cfg.originTimeout === 40 && cfg.areaBan?.[0] === 'CN', '火山引擎 CDN 读取优化/回源/区域封禁');
  const ok = await p.setAdvancedConfig('a.example.com', { http2: false, compression: false, areaBan: ['CN', 'US'], http3: false, hstsMaxAge: 7200, originTimeout: 50 });
  assert(ok === true && sent.HTTPS.HTTP2 === false && sent.Compression.Switch === false && sent.Quic.Switch === false, '火山引擎 CDN 写入协议/QUIC 与压缩');
  assert(sent.AreaAccessRule.Area.join(',') === 'CN,US' && sent.HTTPS.Hsts.Ttl === 7200 && sent.Timeout.TimeoutRules[0].TimeoutAction.HttpTimeout === 50, '火山引擎 CDN 写入区域/ HSTS Ttl / 回源超时 Timeout 对象');
  assert(!('MaxAge' in sent.HTTPS.Hsts) && !('OriginReceiveTimeout' in sent) && !('UrlAuth' in sent) && !('IpFreqLimit' in sent), '火山引擎 CDN 不再写入未确认/不存在的字段');
}

// 8.4 华为云 CDN
{
  const p: any = new HuaweiCDN({ AccessKeyId: 'id', SecretAccessKey: 'key' });
  let sent: any = null;
  const current = {
    https: { https_status: 'on', http2: 1, tls_version: 'TLSv1.2' },
    force_redirect: { status: 'on', type: 'https' },
    hsts: { status: 'on', max_age: 7200 },
    compress: { status: 'on' },
    cache_url_parameter_filter: { type: 'ignore_url_params' },
    origin_follow302_status: 'on',
    origin_receive_timeout: 35,
    sni: { status: 'on', server_name: 'origin.example.com' },
    ip_frequency_limit: { status: 'on', qps: 50 },
  };
  p.client = {
    request: async (method: string, path: string, _q: any, params: any) => {
      if (method === 'GET' && path.endsWith('/configs')) return { configs: current };
      if (method === 'PUT' && path.endsWith('/configs')) { sent = params.configs; return {}; }
      throw new Error('unexpected ' + method + ' ' + path);
    },
  };
  const cfg = await p.getAdvancedConfig('a.example.com');
  assert(cfg.https === true && cfg.forceHttps === true && cfg.http2 === true && cfg.hsts === true && cfg.hstsMaxAge === 7200, '华为云 CDN 读取协议与 HSTS');
  assert(cfg.compression === true && cfg.ignoreQuery === true && cfg.followRedirect === true && cfg.originTimeout === 35 && cfg.originSni === 'origin.example.com' && cfg.ipRateLimit === 50, '华为云 CDN 读取优化/回源/限频');
  const ok = await p.setAdvancedConfig('a.example.com', { http2: false, compression: false, originTimeout: 25, originSni: 'sni.example.com', areaBan: ['CN', 'US'] });
  assert(ok === true && sent.https.http2 === 0 && sent.compress.status === 'off' && sent.origin_receive_timeout === 25, '华为云 CDN 合并写入 HTTP2/压缩/超时');
  assert(sent.sni.status === 'on' && sent.sni.server_name === 'sni.example.com', '华为云 CDN 写入回源 SNI');
  assert(sent.access_area_filter.every((x: any) => x.type === 'black') && sent.access_area_filter.map((x: any) => x.area).join(',') === 'CN,US', '华为云 CDN 区域封禁写入 type=black');
}

// 8.5 百度智能云 CDN
{
  const p: any = new BaiduCDN({ AccessKeyId: 'id', SecretAccessKey: 'key' });
  const sent: Record<string, any> = {};
  p.client = {
    request: async (method: string, path: string, query: any, body: any) => {
      if (path !== '/v2/domain/a.example.com/config') throw new Error('unexpected ' + path);
      if (method === 'GET' && query?.https !== undefined) return { https: { enabled: true, httpRedirect: true, http2Enabled: true, sslProtocols: ['TLSv1.2', 'TLSv1.3'] } };
      if (method === 'GET' && query?.hsts !== undefined) return { hsts: { maxAge: 10, includeSubDomains: false } };
      if (method === 'GET' && query?.follow302 !== undefined) return { follow302: true };
      if (method === 'PUT') { sent[Object.keys(query || {})[0]] = body; return {}; }
      throw new Error('unexpected request');
    },
  };
  const cfg = await p.getAdvancedConfig('a.example.com');
  assert(cfg.https === true && cfg.forceHttps === true && cfg.http2 === true && cfg.tlsMinVersion === 'TLSv1.2', '百度 CDN 读取 HTTPS/HTTP2/TLS');
  assert(cfg.hsts === true && cfg.hstsMaxAge === 10 * 86400 && cfg.followRedirect === true, '百度 CDN 读取 HSTS 天数换算与回源跟随');
  const ok = await p.setAdvancedConfig('a.example.com', { http2: false, hstsMaxAge: 86400 * 30, followRedirect: false });
  assert(ok === true && sent.https.https.http2Enabled === false && sent.hsts.hsts.maxAge === 30, '百度 CDN 写入 HTTP2 与 HSTS 天数');
  assert(sent.follow302.follow302 === false, '百度 CDN 通过 ?follow302 分组写入回源跟随');
}

// 8.6 金山云 CDN
{
  const p: any = new KingsoftCDN({ AccessKey: 'ak', SecretKey: 'sk' });
  const opened: any[] = [];
  p.client = {
    get: async (action: string) => {
      if (action === 'GetCdnDomains') return { Domains: [{ DomainName: 'a.example.com', DomainId: 'd1' }], TotalCount: 1 };
      if (action === 'GetDomainConfigs') {
        return {
          Http2OptionConfig: { Enable: 'on' },
          PageCompressConfig: { Enable: 'on' },
          IgnoreQueryStringConfig: { Enable: 'on' },
          ForceRedirectConfig: { RedirectType: 'https' },
          Follow302Config: { Enable: 'on' },
          OriginTimeoutConfig: { Timeout: 60 },
          RequestAuthConfig: { Enable: 'on', AuthType: 'TypeA', Key1: 'kk', ExpirationTime: '900' },
        };
      }
      return {};
    },
    post: async (action: string, _v: string, _p: string, body: any) => { opened.push({ action, body }); return {}; },
  };
  const cfg = await p.getAdvancedConfig('a.example.com');
  assert(cfg.http2 === true && cfg.compression === true && cfg.ignoreQuery === true && cfg.forceHttps === true, '金山云 CDN 读取 HTTP2/压缩/过滤参数/强制跳转');
  assert(cfg.followRedirect === true && cfg.originTimeout === 60 && cfg.urlAuth?.key === 'kk' && cfg.urlAuth?.ttl === 900, '金山云 CDN 读取回源跟随/超时/鉴权');
  const ok = await p.setAdvancedConfig('a.example.com', { http2: true, compression: false, ignoreQuery: true, urlAuth: { type: 'TypeA', key: 'n', ttl: 1200 } });
  assert(ok === true, '金山云 CDN 写入高级配置成功');
  assert(opened.some((x) => x.action === 'SetHttp2OptionConfig' && x.body.Enable === 'on'), '金山云 CDN 调用 SetHttp2OptionConfig');
  assert(opened.some((x) => x.action === 'SetPageCompressConfig' && x.body.Enable === 'off'), '金山云 CDN 调用 SetPageCompressConfig');
  assert(opened.some((x) => x.action === 'SetRequestAuthConfig' && x.body.Key1 === 'n'), '金山云 CDN 调用 SetRequestAuthConfig');
}

// 9) 刷新/预热任务、配额与离线日志下载
{
  const p: any = new TencentCDN({ SecretId: 'id', SecretKey: 'key' });
  p.client = {
    request: async (action: string, param: any) => {
      if (action === 'DescribePurgeTasks') { assert(!!param?.StartTime && !!param?.EndTime, '腾讯云刷新任务携带时间窗口'); return { TotalCount: 2, PurgeLogs: [{ TaskId: '1' }, { TaskId: '2' }] }; }
      if (action === 'DescribePushTasks') return { TotalCount: 1, PushLogs: [{ TaskId: '3' }] };
      if (action === 'DescribePurgeQuota') return { PurgeQuota: 1000, PurgeUsed: 2 };
      if (action === 'DescribePushQuota') return { PushQuota: 500, PushUsed: 1 };
      if (action === 'DescribeCdnDomainLogs') return { TotalCount: 1, DomainLogs: [{ LogPath: 'https://log/a.gz' }] };
      throw new Error('unexpected ' + action);
    },
  };
  const pt = await p.listPurgeTasks(null, 1, 20);
  const pf = await p.listPrefetchTasks(null, 1, 20);
  const pq = await p.getPurgeQuota('', 'file');
  const cq = await p.getContentQuota('');
  const lg = await p.listDomainLogs('a.example.com', '2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z');
  assert(pt.total === 2 && pf.total === 1 && pf.list[0].TaskId === '3', '腾讯云 CDN 查询刷新/预热任务');
  assert(pq.PurgeQuota === 1000 && cq.PushQuota === 500, '腾讯云 CDN 查询刷新/预热配额');
  assert(lg.total === 1 && lg.list[0].LogPath === 'https://log/a.gz', '腾讯云 CDN 查询离线日志下载链接');
}

{
  const p: any = new AliyunCDN({ AccessKeyId: 'id', AccessKeySecret: 'key' });
  let lastAction = '';
  p.client = {
    request: async (param: any) => {
      lastAction = param.Action;
      if (param.Action === 'DescribeRefreshTasks') {
        return {
          TotalCount: 2,
          Tasks: { CDNTask: [{ ObjectType: 'file' }, { ObjectType: 'preload' }] },
        };
      }
      if (param.Action === 'DescribeRefreshQuota') return { UrlQuota: 100, UrlRemain: 98, PreloadQuota: 50, PreloadRemain: 50 };
      if (param.Action === 'DescribeCdnDomainLogs') return { TotalCount: 1, Logs: { LogDetail: [{ LogName: 'a.log' }] } };
      throw new Error('unexpected ' + param.Action);
    },
  };
  const pt = await p.listPurgeTasks(null, 1, 20);
  const pf = await p.listPrefetchTasks(null, 1, 20);
  const q = await p.getPurgeQuota('', 'file');
  const lg = await p.listDomainLogs('a.example.com', '2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z');
  assert(pt.total === 2 && pt.list.length === 2, '阿里云 CDN 查询刷新任务');
  assert(pf.list.length === 1 && pf.list[0].ObjectType === 'preload', '阿里云 CDN 过滤预热任务');
  assert(q.UrlQuota === 100 && q.PreloadQuota === 50, '阿里云 CDN 查询刷新配额');
  assert(lg.list[0].LogName === 'a.log', '阿里云 CDN 查询离线日志');
}

{
  const p: any = new HuaweiCDN({ AccessKeyId: 'id', SecretAccessKey: 'key' });
  let hwTaskType = '';
  p.client = {
    request: async (method: string, path: string, query: any) => {
      if (method === 'GET' && path === '/v1.0/cdn/historytasks') {
        hwTaskType = String(query?.task_type || '');
        const tasks = query?.task_type === 'preheating' ? [{ id: 't2', task_type: 'preheating' }] : [{ id: 't1', task_type: 'refresh' }, { id: 't3', task_type: 'refresh' }];
        return { total: tasks.length, tasks };
      }
      throw new Error('unexpected ' + method + ' ' + path);
    },
  };
  const pt = await p.listPurgeTasks(null, 1, 20);
  const pr = hwTaskType;
  const pf = await p.listPrefetchTasks(null, 1, 20);
  assert(pr === 'refresh' && hwTaskType === 'preheating', '华为云 CDN 由服务端 task_type 过滤任务类型');
  assert(pt.total === 2 && pt.list.length === 2 && pf.list.length === 1 && pf.list[0].id === 't2', '华为云 CDN 查询刷新/预热任务总数准确');
}

{
  const p: any = new BaiduCDN({ AccessKeyId: 'id', SecretAccessKey: 'key' });
  let baiduPages = 0;
  p.client = {
    request: async (method: string, path: string, query: any, body: any) => {
      if (method === 'GET' && path === '/v2/cache/purge') {
        baiduPages++;
        if (!query.marker) return { isTruncated: true, nextMarker: 'm2', details: [{ id: 'p0' }, { id: 'p1' }] };
        return { isTruncated: false, details: [{ id: 'p2' }] };
      }
      if (method === 'GET' && path === '/v2/cache/prefetch') return { details: [{ id: 'f1' }] };
      if (method === 'POST' && path === '/v2/log/list') return { totalCount: 1, urls: [{ name: 'a.log.gz', url: 'https://log/a.gz' }] };
      throw new Error('unexpected ' + method + ' ' + path);
    },
  };
  const pt = await p.listPurgeTasks(null, 2, 1);
  const pf = await p.listPrefetchTasks(null, 1, 20);
  const lg = await p.listDomainLogs('a.example.com', '2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z');
  assert(pt.total === 3 && pt.list.length === 1 && pt.list[0].id === 'p1' && pf.list.length === 1 && baiduPages === 2, '百度 CDN 按 nextMarker 翻页后分页');
  assert(lg.total === 1 && lg.list[0].url === 'https://log/a.gz', '百度 CDN 查询离线日志');
}

{
  const p: any = new VolcengineCDN({ AccessKeyId: 'id', SecretAccessKey: 'key' });
  let volcTaskOk = true;
  p.client = {
    request: async (_m: string, action: string, param: any) => {
      if (action === 'DescribeContentTasks') {
        if (!param?.PageNum || !param?.StartTime || !param?.EndTime) volcTaskOk = false;
        if (param?.TaskType === 'refresh_file') return { Total: 1, Data: [{ TaskID: 't1' }] };
        if (param?.TaskType === 'refresh_dir') return { Total: 0, Data: [] };
        return { Total: 1, Data: [{ TaskID: 't2' }] };
      }
      if (action === 'DescribeContentQuota') return { RefreshQuota: 10000, PreloadQuota: 1000 };
      if (action === 'DescribeCdnAccessLog') return { TotalCount: 1, DomainLogDetails: [{ LogPath: 'https://log/a.gz', LogName: 'a.log.gz' }] };
      throw new Error('unexpected ' + action);
    },
  };
  const pt = await p.listPurgeTasks(null, 1, 20);
  const pf = await p.listPrefetchTasks(null, 1, 20);
  const q = await p.getContentQuota('');
  const lg = await p.listDomainLogs('a.example.com', '2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z');
  assert(volcTaskOk && pt.total === 1 && pf.total === 1 && q.RefreshQuota === 10000 && lg.total === 1 && lg.list[0].LogPath === 'https://log/a.gz', '火山引擎 CDN 查询任务/配额/日志');
}

{
  const p: any = new KingsoftCDN({ AccessKey: 'ak', SecretKey: 'sk' });
  const seen: string[] = [];
  p.client = {
    post: async (action: string, _v: string, _p: string, body: any) => {
      seen.push(`${action}:${body.Type}`);
      return { TotalCount: 2, Datas: [{ Url: `https://a.example.com/${body.Type}`, Type: body.Type }] };
    },
  };
  const pt = await p.listPurgeTasks(null, 1, 20);
  const pf = await p.listPrefetchTasks(null, 1, 20);
  assert(pt.list[0].Type === 'refresh' && pf.list[0].Type === 'preload', '金山云 CDN 查询刷新/预热任务');
  assert(seen.includes('GetRefreshOrPreloadTask:refresh') && seen.includes('GetRefreshOrPreloadTask:preload'), '金山云 CDN 调用进度查询接口');
}

// 10) EdgeOne 统一签名缺口已补齐
{
  const eoMethods = [
    'getSiteNs', 'updateSiteVanityNS', 'runEsaApi', 'checkSiteName', 'updateSiteAccessType', 'updateSiteCoverage',
    'updateSiteNameExclusive', 'getSiteNameExclusive', 'listRuleConfigs', 'upsertRuleConfig', 'deleteRuleConfig',
    'getPurgeQuota', 'uploadFile', 'listUploadTasks', 'listPreloadTasks', 'updateDevelopmentMode', 'updateCacheTag',
    'blockObject', 'updateTieredCache',
  ];
  const proto = (await import('../src/lib/cdn/providers/TencentEdgeOne.js') as any).TencentEdgeOne.prototype;
  for (const m of eoMethods) assert(typeof proto[m] === 'function', `EdgeOne 已实现 ${m}`);
  const p: any = new (await import('../src/lib/cdn/providers/TencentEdgeOne.js') as any).TencentEdgeOne({ SecretId: 'id', SecretKey: 'key' });
  const calls: Array<{ action: string; param: any }> = [];
  p.client = {
    request: async (action: string, param: any) => {
      calls.push({ action, param });
      if (action === 'DescribeContentQuota') return { PurgeQuota: [{ Quota: 100 }], PrefetchQuota: [{ Quota: 50 }] };
      if (action === 'CreatePrefetchTask') return { TaskId: 'task-1' };
      if (action === 'DescribeL7AccRules') return { TotalCount: 0, Rules: [] };
      if (action === 'DescribeZones') return { Zones: [] };
      return {};
    },
  };
  const quota = await p.getPurgeQuota('zone-1', 'file');
  const up = await p.uploadFile('zone-1', 'https://a.example.com/x', 'preload', 't');
  const dm = await p.updateDevelopmentMode('zone-1', true);
  const rc = await p.listRuleConfigs('zone-1', 'CacheRule', 1, 20);
  const cs = await p.checkSiteName('new.example.com');
  const tier = await p.updateTieredCache('zone-1', 'smart');
  const tag = await p.updateCacheTag('zone-1', { enable: true });
  assert(Array.isArray(quota.PurgeQuota) && quota.PurgeQuota[0]?.Quota === 100 && up === 'task-1' && dm === true && rc.total === 0 && cs.passed === true, 'EdgeOne 统一签名方法返回正确结果');
  assert(tier === false && tag === false && !!p.getError(), 'EdgeOne 不支持的层级缓存/缓存标签返回明确错误');
  assert(calls.some((c) => c.action === 'ModifyZoneSetting' && c.param.StandardDebug?.Switch === 'on'), 'EdgeOne 开发模式映射到 StandardDebug');
  assert(calls.some((c) => c.action === 'CreatePrefetchTask' && c.param.Targets?.[0] === 'https://a.example.com/x'), 'EdgeOne 上传/预热映射到预取任务');
}

// 11) CDNetworks 证书部署实现
{
  const { isDeployImplemented, getDeployProvider } = await import('../src/lib/deploy/factory.js');
  const { deployConfig } = await import('../src/lib/deploy/meta.js');
  assert(isDeployImplemented('cdnetworks'), '部署模块支持 CDNetworks');
  assert(!!deployConfig.cdnetworks && !!deployConfig.cdnetworks.inputs?.apiKey, '部署元数据包含 CDNetworks 凭据项');
  const inst = await getDeployProvider('cdnetworks', { username: 'u', apiKey: 'k' });
  assert(!!inst && (inst as any).baseUrl === 'https://api.cdnetworks.com', 'CDNetworks 部署提供方使用 api.cdnetworks.com');
}


console.log('CDN 服务商补齐自检全部通过');
