// 探测：把「这把钥匙现在还能不能用」变成一次真实调用。
//
// 关键判断不是「成功还是失败」，而是失败到底属于哪一类：
// - auth   签名/密钥错 → 换钥匙有意义
// - perm   权限不足     → 换钥匙没用，要改授权
// - quota  被限流       → 过一会儿再试，别动钥匙
// - net    网络问题     → 重试一次，别动钥匙
// 把限流当凭据失效，是最容易发生也最伤人的误判：会让人在半夜白换一次钥匙。

import { getDnsProvider } from '../dns/factory.js';
import { getCdnProvider } from '../cdn/factory.js';
import { safeFetch } from '../netGuard.js';

export type ProbeErrorType = 'auth' | 'perm' | 'quota' | 'net' | 'unknown' | 'unsupported';

export interface ProbeErrorInfo {
  type: ProbeErrorType;
  code: string;
  text: string;
}

export interface ProbeResult {
  /** 是否可用。unsupported 视为「不产生告警」，由调用方决定是否落表 */
  ok: boolean;
  ms: number;
  /** 一次探测顺带读到的资源数（DNS 域名数），用于轮换三步验证的第三步 */
  resources: number;
  error: ProbeErrorInfo | null;
}

const PROBE_TIMEOUT_MS = 12_000;

// 顺序即优先级：先认 auth，再认 perm，最后才看限流与网络。
// 原因是厂商的报错文本经常叠着写（"Unauthorized: AccessDenied"），签名错必须优先命中。
const RULES: Array<[ProbeErrorType, RegExp]> = [
  [
    'auth',
    /SignatureDoesNotMatch|InvalidAccessKeyId|InvalidAccessKey|InvalidSecretId|InvalidSecretKey|AuthFailure|InvalidCredential|Unauthorized|invalid[_\s-]?token|invalid\s+request\s+headers?|invalid\s+(api\s+)?(key|token)|access\s*key[^.]{0,48}(not\s*found|invalid|disabled|does\s*not\s*exist|expired|not\s*exist)|secret[\s_-]?(id|key)[^.]{0,48}(not\s*found|invalid|disabled|expired)|签名(不匹配|错误|失败|校验失败)|AccessKey\s*(不存在|无效|已禁用)|密钥(无效|不正确|不存在)|认证失败|无法认证|SecretId\s*(不存在|无效)/i,
  ],
  [
    'perm',
    /AccessDenied|Forbidden|NoPermission|UnauthorizedOperation|NotAuthorized|not\s+authorized|权限不足|没有(该)?权限|无权(访问|操作)|未授权|\b403\b/i,
  ],
  [
    'quota',
    /Throttling|RequestLimitExceeded|TooManyRequests|RateLimit|LimitExceeded|QuotaExceeded|超过(配额|限制|频率)|请求(过于)?频繁|触发限流|限流|\b429\b/i,
  ],
  [
    'net',
    /ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EPIPE|socket hang up|getaddrinfo|fetch failed|network|timeout|timed out|超时|网络(错误|不可达|不通)|连接(失败|被拒|重置)|证书(过期|无效)/i,
  ],
];

/** 从报错文本猜错误码：厂商有的给 Code=xxx，有的塞在 JSON 里，有的只给一句话 */
export function extractCode(text: string): string {
  const s = String(text || '');
  const explicit =
    /(?:Code|code|错误码)["'\s:=]{1,4}([A-Za-z][A-Za-z0-9._-]{2,63})/.exec(s) ||
    /\b([A-Z][A-Za-z]+(?:\.[A-Za-z][A-Za-z0-9]+)+)\b/.exec(s);
  return explicit ? explicit[1] : '';
}

export function classifyProbeError(text: string): ProbeErrorInfo {
  const s = String(text || '').trim();
  const code = extractCode(s);
  for (const [type, re] of RULES) {
    if (re.test(s) || (code && re.test(code))) {
      return { type, code: code || shortCodeOf(type, s), text: s.slice(0, 300) || LOCAL_TEXT[type] };
    }
  }
  return { type: 'unknown', code, text: s.slice(0, 300) || '厂商没有返回可读的错误信息' };
}

const LOCAL_TEXT: Record<ProbeErrorType, string> = {
  auth: '厂商拒绝了这组密钥',
  perm: '密钥有效，但权限不足',
  quota: '被厂商限流',
  net: '没能连上厂商接口',
  unknown: '未知错误',
  unsupported: '这类账户不提供在线探测',
};

function shortCodeOf(type: ProbeErrorType, text: string): string {
  if (type === 'auth') return 'AUTH_FAILED';
  if (type === 'perm') return 'PERM_DENIED';
  if (type === 'quota') return 'RATE_LIMITED';
  if (type === 'net') return /ETIMEDOUT|timeout|timed out|超时/i.test(text) ? 'NET_TIMEOUT' : 'NET_UNREACHABLE';
  return '';
}

function unsupported(text: string): ProbeResult {
  return { ok: true, ms: 0, resources: 0, error: { type: 'unsupported', code: 'UNSUPPORTED', text } };
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`TIMEOUT: ${label} ${ms}ms 无响应`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

// 证书类：只有 ACME 系能「不产生副作用地探一下」——读一次 directory。
// 商业 CA（腾讯云/阿里云/UCloud）没有免下单的只读接口，如实标 unsupported，不假装正常。
const ACME_DIRECTORY: Record<string, string> = {
  zerossl: 'https://acme.zerossl.com/v2/DV90/directory',
  google: 'https://dv.acme-v02.api.pki.goog/directory',
  litessl: 'https://acme.litessl.com/directory',
  letsencrypt: 'https://acme-v02.api.letsencrypt.org/directory',
};

function acmeDirectoryOf(type: string, config: Record<string, any>): string {
  if (type === 'letsencrypt') {
    return config.mode === 'staging'
      ? 'https://acme-staging-v02.api.letsencrypt.org/directory'
      : 'https://acme-v02.api.letsencrypt.org/directory';
  }
  if (type === 'customacme') return String(config.directory || '').trim();
  return ACME_DIRECTORY[type] || '';
}

async function probeCert(type: string, config: Record<string, any>): Promise<ProbeResult> {
  const dir = acmeDirectoryOf(type, config);
  if (!dir) return unsupported('这类证书账户没有只读接口，只能在下单时发现凭据问题');
  if (!/^https?:\/\//i.test(dir)) return { ok: false, ms: 0, resources: 0, error: { type: 'unknown', code: 'BAD_DIRECTORY', text: 'ACME 地址不合法' } };

  const res = await withTimeout(
    safeFetch(dir, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }, 5, { requirePinnedDns: true }),
    PROBE_TIMEOUT_MS,
    'ACME directory',
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${dir}`);
  }
  const body: any = await res.json().catch(() => null);
  if (!body || !body.newOrder) {
    throw new Error(`返回内容不是 ACME directory（缺少 newOrder）：${dir}`);
  }
  return { ok: true, ms: 0, resources: 0, error: null };
}

/**
 * 真正发一次请求。
 * source 决定用什么客户端：dns 走解析 SDK，cdn 走加速 SDK，cert 走 ACME directory。
 */
export async function runProbe(source: string, type: string, config: Record<string, any>): Promise<ProbeResult> {
  const started = Date.now();
  try {
    if (source === 'dns') {
      const provider = getDnsProvider(type, config, '', null);
      if (!provider) return unsupported(`「${type}」暂不支持探测`);
      const r = await withTimeout(provider.getDomainList(null, 1, 1), PROBE_TIMEOUT_MS, 'DNS 域名列表');
      if (r === false) throw new Error(provider.getError() || '厂商返回失败');
      const resources = Number(r.total || r.list?.length || 0);
      return { ok: true, ms: Date.now() - started, resources, error: null };
    }

    if (source === 'cdn') {
      const provider = getCdnProvider(type, config);
      if (!provider) return unsupported(`「${type}」暂不支持探测`);
      const ok = await withTimeout(provider.check(), PROBE_TIMEOUT_MS, 'CDN 站点列表');
      if (!ok) {
        // CDN provider 没有统一的 getError()，能力探测一下再由调用方读 message
        const err = typeof (provider as any).getError === 'function' ? (provider as any).getError() : '';
        throw new Error(String(err || '厂商返回失败'));
      }
      return { ok: true, ms: Date.now() - started, resources: 0, error: null };
    }

    if (source === 'cert') {
      const r = await probeCert(type, config);
      return { ...r, ms: Date.now() - started };
    }

    return unsupported('未知账户类型');
  } catch (e: any) {
    const text = String(e?.message || e || '');
    // 超时是我们自己抛的，归网络类；文案要说清「是我们没等到」，而不是「厂商拒绝」
    const info = classifyProbeError(text);
    return { ok: false, ms: Date.now() - started, resources: 0, error: info };
  }
}

type ProbeRunner = (source: string, type: string, config: Record<string, any>) => Promise<ProbeResult>;

let override: ProbeRunner | null = null;

/**
 * 仅供自检脚本替换探测实现。
 * 真实探测要连厂商、要外网、会被限流，不能进 CI；但「验证 → 备份 → 写回 → 回滚」
 * 这段编排必须能被完整跑一遍，否则只能靠手点。
 */
export function setProbeRunnerForTest(fn: ProbeRunner | null): void {
  override = fn;
}

/** 唯一入口：路由只调它，测试才能替换中间那一枪 */
export async function probeCredential(
  source: string,
  type: string,
  config: Record<string, any>,
): Promise<ProbeResult> {
  return override ? override(source, type, config) : runProbe(source, type, config);
}

/**
 * 只对网络类失败重试一次。
 * 凭据错、权限不足、被限流，重试都不会变好——多打一次只是多一次失败记录，
 * 还会把「连续失败 2 次」这种信号放大成假的。
 */
export async function probeWithRetry(source: string, type: string, config: Record<string, any>): Promise<ProbeResult> {
  let r = await probeCredential(source, type, config);
  if (!r.ok && r.error?.type === 'net') {
    r = await probeCredential(source, type, config);
  }
  return r;
}
