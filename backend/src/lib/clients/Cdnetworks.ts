import { createHash, createHmac } from 'node:crypto';
import { fetch as undiciFetch } from 'undici';
import { pinnedDispatcherFor, isMetadataIp } from '../netGuard.js';

function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function rfc3986Encode(v: string): string {
  return encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** 规范化查询串：按参数名（同名再按值）排序，并对名称与值做 RFC3986 统一编码 */
function canonicalQuery(query: string): string {
  if (!query) return '';
  const pairs: Array<[string, string]> = [];
  for (const part of query.split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    const rawKey = i === -1 ? part : part.slice(0, i);
    const rawVal = i === -1 ? '' : part.slice(i + 1);
    pairs.push([rfc3986Encode(safeDecode(rawKey)), rfc3986Encode(safeDecode(rawVal))]);
  }
  pairs.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

export interface CdnResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export class Cdnetworks {
  constructor(
    private accessKey: string,
    private secretKey: string,
    private endpoint = 'api.cdnetworks.com',
  ) {}

  private sign(method: string, uri: string, body: string, host: string, timestamp: string): string {
    const signedHeaders = 'content-type;host';
    const canonicalHeaders = 'content-type:application/json\nhost:' + host.toLowerCase() + '\n';
    const idx = uri.indexOf('?');
    const query = idx !== -1 ? uri.slice(idx + 1) : '';
    const canonicalQueryString = canonicalQuery(query);
    const payloadHash = sha256Hex(body || '');
    const canonicalRequest = [method, uri.split('?')[0], canonicalQueryString, canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const stringToSign = 'CNC-HMAC-SHA256\n' + timestamp + '\n' + sha256Hex(canonicalRequest);
    const signature = createHmac('sha256', this.secretKey).update(stringToSign).digest('hex').toLowerCase();
    return 'CNC-HMAC-SHA256 Credential=' + this.accessKey + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;
  }

  async request(method: string, path: string, body?: Record<string, any> | null): Promise<CdnResponse> {
    const hasBody = body && method !== 'GET';
    const payload = hasBody ? JSON.stringify(body) : '';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-cnc-auth-method': 'AKSK',
      Host: this.endpoint,
      'x-cnc-accessKey': this.accessKey,
      'x-cnc-timestamp': timestamp,
    };
    headers.Authorization = this.sign(method, path, payload, this.endpoint, timestamp);

    const requestUrl = 'https://' + this.endpoint + path;
    // Endpoint 来自账户配置：校验目标并 pin 解析 IP，避免链路本地/云元数据与 DNS 重绑定
    const dispatcher = await pinnedDispatcherFor(new URL(requestUrl).hostname, isMetadataIp, '禁止访问链路本地/云元数据地址');
    const res = await undiciFetch(requestUrl, {
      method,
      headers,
      body: payload || undefined,
      signal: AbortSignal.timeout(15000),
      ...(dispatcher ? { dispatcher } : {}),
    } as any);
    const text = await res.text();
    const respHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      respHeaders[k.toLowerCase()] = v;
    });
    return { status: res.status, headers: respHeaders, body: text };
  }
}