import { lookup } from 'node:dns/promises';
import dns from 'node:dns';
import net from 'node:net';
import { Agent, ProxyAgent, fetch as undiciFetch } from 'undici';
import { withHostLimit } from './hostLimit.js';
import { getConfiguredProxyAgent } from './proxy.js';
import { currentProxyMode } from './proxyScope.js';

// SSRF 防护：默认禁止请求内网/回环/链路本地/云元数据地址。
// 如需访问内网目标（自建服务等），显式设置 DNSMGR_ALLOW_PRIVATE_FETCH=1。
export function privateFetchAllowed(): boolean {
  return process.env.DNSMGR_ALLOW_PRIVATE_FETCH === '1';
}

export function isPrivateIp(ip: string): boolean {
  const raw = String(ip || '').replace(/^\[|\]$/g, '');
  const mapped = mappedV4(raw);
  if (mapped && mapped !== raw) return isPrivateIp(mapped);
  // NAT64 / 6to4 / IPv4-compatible 地址可把内网 IPv4 嵌入 IPv6，必须还原后再判断
  const embedded = embeddedV4(raw);
  if (embedded && embedded !== raw && isPrivateIp(embedded)) return true;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // 链路本地/云元数据 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // 组播/保留
    return false;
  }
  if (net.isIPv6(ip)) {
    const g = expandV6(ip);
    if (!g) return true;
    if (g.every((n) => n === 0)) return true; // ::
    if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return true; // ::1
    if ((g[0] & 0xfe00) === 0xfc00) return true; // 唯一本地地址 fc00::/7
    if ((g[0] & 0xffc0) === 0xfe80) return true; // 链路本地 fe80::/10
    if ((g[0] & 0xff00) === 0xff00) return true; // 组播
    return false;
  }
  return true;
}

// 校验主机名（IP 或域名）解析后的地址不能是内网地址
export async function assertHostAllowed(host: string): Promise<void> {
  if (privateFetchAllowed()) return;
  // 复用 pinnedDispatcherFor 的 30 秒解析缓存，避免同一次 ACME 请求连续解析两次
  await resolveForPin(String(host || ''), isPrivateIp, '禁止访问内网地址');
}

// 校验待请求的 URL：仅允许 http/https，且解析后的地址不能是内网地址
export async function assertUrlAllowed(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('仅支持 http/https 地址');
  if (privateFetchAllowed()) return u;
  await assertHostAllowed(u.hostname);
  return u;
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

// 云元数据服务地址：部署商/外部请求指向这些地址可用于窃取云主机临时凭据
const METADATA_HOSTS = new Set(['169.254.169.254', '100.100.100.200', '169.254.0.23', 'fd00:ec2::254']);

function expandV6(ip: string): number[] | null {
  const v = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!net.isIPv6(v)) return null;
  const [head, tail] = v.split('::');
  const h = head ? head.split(':').filter(Boolean) : [];
  const t = tail ? tail.split(':').filter(Boolean) : [];
  const fill = 8 - h.length - t.length;
  if (fill < 0) return null;
  const groups = [...h, ...Array(fill).fill('0'), ...t].map((g) => parseInt(g || '0', 16));
  return groups.length === 8 && groups.every((n) => !Number.isNaN(n)) ? groups : null;
}

/** 将 IPv4-mapped IPv6（含完整展开形式）还原为点分 IPv4 */
function mappedV4(ip: string): string | null {
  const v = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(v)) return v;
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(v);
  if (dotted) return dotted[1];
  const g = expandV6(v);
  if (g && g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) {
    return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.');
  }
  return null;
}

function embeddedV4(ip: string): string | null {
  const g = expandV6(ip);
  if (!g) return null;
  const v4 = (a: number, b: number) => [a >> 8, a & 255, b >> 8, b & 255].join('.');
  // IPv4-compatible / IPv4-mapped：::a.b.c.d、::ffff:a.b.c.d
  if (g.slice(0, 5).every((n) => n === 0) && (g[5] === 0 || g[5] === 0xffff)) return v4(g[6], g[7]);
  // NAT64：64:ff9b::/96 与 64:ff9b:1::/48
  if (g[0] === 0x64 && g[1] === 0xff9b) return v4(g[6], g[7]);
  // 6to4：2002:V4ADDR::/48，IPv4 位于第 2、3 组
  if (g[0] === 0x2002) return v4(g[1], g[2]);
  return null;
}

function normalizeIp(ip: string): string {
  return mappedV4(ip) || String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
}

export function isMetadataIp(ip: string): boolean {
  const v = normalizeIp(ip);
  if (METADATA_HOSTS.has(v)) return true;
  const embedded = embeddedV4(v);
  if (embedded && embedded !== v && isMetadataIp(embedded)) return true;
  if (net.isIPv4(v)) return v.startsWith('169.254.') || v === '100.100.100.200';
  if (net.isIPv6(v)) {
    // 先转成 8 组十六进制再比较，避免 fd00:ec2:0:0:0:0:0:254 之类非压缩写法绕过
    const g = expandV6(v);
    const meta = expandV6('fd00:ec2::254');
    return !!g && !!meta && g.every((n, i) => n === meta[i]);
  }
  return false;
}

// 校验将拼入主机名的字段（如云厂商 region）：仅允许字母/数字/连字符/点。
// 防止经 '@' '/' ':' 等字符把请求重定向到任意主机（云元数据 SSRF / 凭据外泄）。
export function assertSafeHostname(host: string, label = '主机名'): string {
  const h = String(host || '').trim();
  if (!/^[a-z0-9.-]+$/i.test(h)) throw new Error(label + '不合法：' + h);
  return h;
}

// 非 HTTP 协议（SSH/FTP/面板）无法走 safeFetch：至少阻断云元数据地址，
// 避免部署凭据被诱导去探测/读取云主机临时凭据。内网面板仍按设计允许。
export async function assertNotMetadataHost(host: string): Promise<void> {
  const h = String(host || '').replace(/^\[|\]$/g, '').trim();
  if (!h) return;
  if (net.isIP(h)) {
    if (isMetadataIp(h)) throw new Error('禁止连接云元数据地址：' + host);
    return;
  }
  const addrs = await lookup(h, { all: true }).catch(() => []);
  for (const a of addrs) {
    if (isMetadataIp(a.address)) throw new Error('禁止连接云元数据地址：' + host);
  }
}

// 部署商目标地址防护：允许内网/局域网面板（自建与内网部署是核心功能），
// 但禁止指向链路本地/云元数据地址，避免凭据被诱导窃取。
export async function assertDeployTargetAllowed(raw: string): Promise<void> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isMetadataIp(host)) throw new Error('禁止访问链路本地/云元数据地址：' + raw);
    return;
  }
  const addrs = await lookup(host, { all: true }).catch(() => []);
  for (const a of addrs) {
    if (isMetadataIp(a.address)) throw new Error('禁止访问链路本地/云元数据地址：' + raw);
  }
}

// 扫描部署商配置中的所有字符串，对疑似 URL 的目标逐一做部署防护校验
export async function assertDeployConfigAllowed(config: any): Promise<void> {
  const seen = new Set<string>();
  const walk = async (v: any): Promise<void> => {
    if (typeof v === 'string') {
      if (/^https?:\/\//i.test(v) && !seen.has(v)) {
        seen.add(v);
        await assertDeployTargetAllowed(v);
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) await walk(item);
      return;
    }
    if (v && typeof v === 'object') {
      for (const item of Object.values(v)) await walk(item);
    }
  };
  await walk(config);
}

// 将「校验通过的 IP」固定（pin）到 undici Agent，避免校验后再解析导致的 DNS 重绑定（TOCTOU）
// 注意：undici / node 在连接时可能以 { all: true } 调用 lookup，此时必须回传地址数组，
// 否则会以 ERR_INVALID_IP_ADDRESS 失败（标量返回仅适用于 all:false）。
function makePinnedLookup(host: string, address: string, family: number) {
  return (hostname: string, options: any, callback: any) => {
    if (hostname !== host) return dns.lookup(hostname, options, callback);
    if (options && options.all) return callback(null, [{ address, family }]);
    return callback(null, address, family);
  };
}

const pinnedAgents = new Map<string, Agent>();
function getPinnedAgent(host: string, address: string, family: number): Agent {
  const key = host + '|' + address;
  const cached = pinnedAgents.get(key);
  if (cached) return cached;
  const agent = new Agent({ connect: { lookup: makePinnedLookup(host, address, family) } });
  if (pinnedAgents.size >= 200) {
    const oldest = pinnedAgents.keys().next().value;
    if (oldest !== undefined) {
      pinnedAgents.get(oldest)?.close().catch(() => undefined);
      pinnedAgents.delete(oldest);
    }
  }
  pinnedAgents.set(key, agent);
  return agent;
}

type PinResolver = (u: URL) => Promise<{ address: string; family: number } | null>;

// 已校验地址的短时缓存：避免同一主机在短时间内被反复 DNS 解析。
// 缓存键包含校验策略（blockMsg + 谓词名），避免用弱策略的结果跳过强策略校验。
const dnsPinCache = new Map<string, { at: number; value: { address: string; family: number } | null }>();
const DNS_PIN_TTL = 30_000;

// 解析域名并校验其全部地址；优先选 IPv4 用于 pin。IP 字面量直接校验后返回 null（无需 pin）。
// 很多主机的 AAAA 可解析但本机没有 IPv6 路由，按解析顺序固定到 IPv6 会让请求直接 ENETUNREACH，
// 因此只要存在 IPv4 就选 IPv4，仅在纯 IPv6 环境下才使用 IPv6。
async function resolveForPin(host: string, blocked: (ip: string) => boolean, blockMsg: string): Promise<{ address: string; family: number } | null> {
  const h = String(host || '').replace(/^\[|\]$/g, '');
  if (!h) throw new Error('地址不能为空');
  if (net.isIP(h)) {
    if (blocked(h)) throw new Error(blockMsg);
    return null;
  }
  const cacheKey = `${h}|${blockMsg}|${blocked.name || ''}`;
  const cached = dnsPinCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DNS_PIN_TTL) return cached.value;
  const addrs = await lookup(h, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('域名解析失败');
  for (const a of addrs) {
    if (blocked(a.address)) throw new Error(blockMsg);
  }
  const first = addrs.find((a) => a.family === 4) || addrs[0];
  const value = { address: first.address, family: first.family === 6 ? 6 : 4 };
  if (dnsPinCache.size > 500) dnsPinCache.clear();
  dnsPinCache.set(cacheKey, { at: Date.now(), value });
  return value;
}

// 供非 safeFetch 路径复用：优先使用系统代理；未配置代理时 pin 到已解析 IP。
// 代理模式下仍尽量校验目标解析结果，防止通过可控域名访问内网/云元数据地址；
// 若本地无法解析（代理端可解析），默认拒绝，除非显式设置 DNSMGR_PROXY_ALLOW_UNRESOLVED=1。
export async function pinnedDispatcherFor(host: string, blocked: (ip: string) => boolean = isPrivateIp, blockMsg = '禁止访问内网地址'): Promise<Agent | ProxyAgent | undefined> {
  const proxy = await getConfiguredProxyAgent();
  if (privateFetchAllowed()) return proxy;
  if (proxy) {
    const h = String(host || '').replace(/^\[|\]$/g, '');
    if (!h) throw new Error('地址不能为空');
    if (net.isIP(h)) {
      if (blocked(h)) throw new Error(blockMsg);
      return proxy;
    }
    try {
      await resolveForPin(h, blocked, blockMsg);
    } catch (e: any) {
      if (!String(e?.message || '').includes('域名解析失败')) throw e;
      // 本地无法解析时，代理侧仍可能解析到内网地址；默认拒绝，避免把 DNS 校验交给不可信出口。
      // 仅在使用可信代理且明确接受该风险时设置 DNSMGR_PROXY_ALLOW_UNRESOLVED=1。
      if (process.env.DNSMGR_PROXY_ALLOW_UNRESOLVED !== '1') {
        throw new Error('域名在本地无法解析，已拒绝经代理访问；如代理可信可设置 DNSMGR_PROXY_ALLOW_UNRESOLVED=1');
      }
    }
    return proxy;
  }
  const pin = await resolveForPin(host, blocked, blockMsg);
  return pin ? getPinnedAgent(host.replace(/^\[|\]$/g, ''), pin.address, pin.family) : undefined;
}

// 供 node 原生 https/http 使用：校验并返回 pin 到已解析 IP 的自定义 lookup（无需 pin 时返回 undefined）
export async function pinnedLookupFor(
  host: string,
  blocked: (ip: string) => boolean = isMetadataIp,
  blockMsg = '禁止访问链路本地/云元数据地址',
): Promise<((hostname: string, options: any, cb: any) => void) | undefined> {
  const pin = await resolveForPin(host, blocked, blockMsg);
  if (!pin) return undefined;
  const target = host.replace(/^\[|\]$/g, '');
  return makePinnedLookup(target, pin.address, pin.family);
}

let directDispatcher: Agent | undefined;
function getDirectDispatcher(): Agent {
  if (!directDispatcher) directDispatcher = new Agent();
  return directDispatcher;
}

export interface SafeFetchOptions {
  /**
   * 目标地址可由用户/管理员配置时必须开启。
   *
   * 配置了出站代理时，请求会交给代理端发起，域名由**代理端**重新解析，
   * 本地校验通过的 IP 根本不会被使用（本地查公网 IP → 代理端解析到 127.0.0.1/169.254.169.254）。
   * 开启后，代理场景下只允许 IP 字面量目标，除非运维显式设置 DNSMGR_PROXY_ALLOW_REMOTE_DNS=1。
   */
  requirePinnedDns?: boolean;
  /**
   * 是否允许使用全局出站代理。调用方已显式选择直连 dispatcher 时必须关闭，
   * 否则代理配置会让直连请求在 safeFetch 内再次被代理检查拒绝。
   */
  useProxy?: boolean;
}

// 统一的逐跳跳转处理：仅 http/https、逐跳复校目标、跨主机剥离敏感头、跨域 307/308 丢弃请求体、IP pin 防重绑定
async function followFetch(
  raw: string,
  init: RequestInit,
  maxRedirects: number,
  resolve: PinResolver,
  useProxy = true,
  opts: SafeFetchOptions = {},
): Promise<Response> {
  const proxy = useProxy ? await getConfiguredProxyAgent() : undefined;
  let current = raw;
  let method = String(init.method || 'GET').toUpperCase();
  let body = init.body;
  const baseHeaders = toHeaderPairs(init);
  const origin = new URL(raw).origin;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('仅支持 http/https 地址');
    const crossOrigin = u.origin !== origin;
    const reqInit: any = {
      ...init,
      method,
      body,
      headers: buildFetchHeaders(baseHeaders, crossOrigin),
      redirect: 'manual',
      signal: init.signal ?? AbortSignal.timeout(30000),
    };
    // 始终校验目标地址（协议在上方已校验）；仅当调用方未自带 dispatcher 时注入 pinned dispatcher
    const pin = await resolve(u);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (proxy) {
      // 代理端会重新解析域名，本地 pin 的 IP 不会被使用：域名目标在「目标可由用户配置」的场景下必须拒绝
      if (opts.requirePinnedDns && !net.isIP(host) && process.env.DNSMGR_PROXY_ALLOW_REMOTE_DNS !== '1') {
        throw new Error(
          '已配置出站代理：该地址不允许经代理访问域名目标（代理端会重新解析，SSRF 校验无法保证）。' +
            '如代理可信，可设置 DNSMGR_PROXY_ALLOW_REMOTE_DNS=1 放行',
        );
      }
      if (!reqInit.dispatcher) reqInit.dispatcher = proxy;
    } else if (!reqInit.dispatcher) {
      if (pin) reqInit.dispatcher = getPinnedAgent(host, pin.address, pin.family);
      else if (!useProxy) reqInit.dispatcher = getDirectDispatcher();
    }
    const res = (await undiciFetch(current, reqInit as any)) as unknown as Response;
    // 调用方显式要求 manual 时必须原样返回 3xx：部署商登录/证书导入依赖
    // Location、中间响应的 Set-Cookie 以及 302/303 状态码，不能被包装层吞掉。
    // 初始目标已完成地址校验；若调用方自行跟随 Location，仍需自行做目标校验。
    if (init.redirect === 'manual') return res;
    if (!REDIRECT_STATUS.has(res.status)) return res;
    const location = res.headers.get('location');
    if (!location) return res;
    await res.body?.cancel().catch(() => undefined);
    const next = new URL(location, u).toString();
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
      // 303，以及 301/302 下的 POST，按规范降级为 GET 且丢弃请求体
      method = 'GET';
      body = undefined;
    } else if ((res.status === 307 || res.status === 308) && crossOrigin) {
      // 跨域 307/308 不再转发请求体，避免私钥等敏感内容经跳转外泄
      method = 'GET';
      body = undefined;
    }
    current = next;
  }
  throw new Error('重定向次数过多');
}

// SSRF 安全的 fetch：默认不自动跟随跳转，改为手动逐跳校验 Location 的目标地址，
// 避免经 302/307 跳转到内网/云元数据地址绕过 assertUrlAllowed；并 pin 校验通过的 IP。
export async function safeFetch(
  raw: string,
  init: RequestInit = {},
  maxRedirects = 5,
  opts: SafeFetchOptions = {},
): Promise<Response> {
  const resolve: PinResolver = privateFetchAllowed()
    ? async () => null
    : (u) => resolveForPin(u.hostname, isPrivateIp, '禁止访问内网地址');
  const mode = currentProxyMode();
  const useProxy = opts.useProxy !== false && mode !== false;
  if (mode === true && opts.useProxy !== false) {
    const proxy = await getConfiguredProxyAgent();
    if (!proxy) throw new Error('代理服务器或端口未配置');
  }
  return withHostLimit(raw, () => followFetch(raw, init, maxRedirects, resolve, useProxy, opts));
}

// 跳转时会随请求转发的敏感凭据头，跨主机跳转时必须剥离，避免被 302 带到攻击者/元数据地址
const SENSITIVE_FETCH_HEADERS = new Set([
  'authorization',
  'cookie',
  'x-api-key',
  'api-key',
  'api-secret',
  'x-auth-token',
  'x-access-token',
  'x-token',
  'x-cloud-access-token',
  'x-edge-access-token',
  'x-panel-token',
  '1panel-token',
  'x-bt-key',
  'access-token',
  'eop-authorization',
  'x-cf-authorization',
  'x-slce-api-token',
  'x-client-token',
  'waf_request_token',
  'app-id',
  'app-secret',
  'token',
  'opentoken',
]);

function toHeaderPairs(init: RequestInit): [string, string][] {
  const h = init.headers;
  if (!h) return [];
  if (h instanceof Headers) return [...h.entries()];
  if (Array.isArray(h)) return h as [string, string][];
  return Object.entries(h as Record<string, string>);
}

function buildFetchHeaders(pairs: [string, string][], stripSensitive: boolean): Headers {
  const out = new Headers();
  for (const [k, v] of pairs) {
    if (stripSensitive && SENSITIVE_FETCH_HEADERS.has(String(k).toLowerCase())) continue;
    out.set(k, v);
  }
  return out;
}

// 部署商出站请求：允许内网/局域网面板（自建与内网部署是核心功能），
// 但手动逐跳跟随跳转并复校目标，拒绝链路本地/云元数据地址；
// 跨主机跳转时剥离 Authorization / Cookie / 面板 Token 等敏感头，跨域 307/308 丢弃请求体，
// 防止凭据/私钥经跳转外泄；并 pin 校验通过的 IP 防 DNS 重绑定。
export async function safeFetchDeploy(raw: string, init: RequestInit = {}, maxRedirects = 5): Promise<Response> {
  const resolve: PinResolver = (u) => resolveForPin(u.hostname, isMetadataIp, '禁止访问链路本地/云元数据地址');
  return followFetch(raw, init, maxRedirects, resolve, false);
}
