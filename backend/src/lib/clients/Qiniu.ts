import { createHmac } from 'node:crypto';

import { fetchWithProxy } from '../http.js';
export class QiniuError extends Error {}

function base64UrlSafe(data: Buffer): string {
  return data.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

function filterNull(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}

function utcDate(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export class Qiniu {
  constructor(
    private accessKey: string,
    private secretKey: string,
    private endpoint = 'api.qiniu.com',
    // api.qiniu.com 使用 Qiniu 请求内容签名，fusion.qiniuapi.com 使用 QBox 路径签名
    private authStyle: 'qiniu' | 'qbox' = 'qiniu',
  ) {}

  private signQBox(path: string, queryStr: string | null): string {
    const signStr = path + (queryStr ? '?' + queryStr : '') + '\n';
    const hmac = createHmac('sha1', this.secretKey).update(signStr).digest();
    return this.accessKey + ':' + base64UrlSafe(hmac);
  }

  // Qiniu 鉴权：对完整请求内容签名（与官方 nodejs-sdk generateAccessTokenV2 保持一致）
  // Method PathWithQuery\nHost: xxx\nContent-Type: xxx\nX-Qiniu-Date: xxx\n\nBody
  // 官方实现里 Content-Type 行始终存在，未显式指定时按 application/x-www-form-urlencoded 参与签名
  private signQiniu(method: string, pathWithQuery: string, host: string, contentType: string | null, date: string, body: string | null): string {
    const ct = contentType || 'application/x-www-form-urlencoded';
    let data = `${method} ${pathWithQuery}\nHost: ${host}\nContent-Type: ${ct}\nX-Qiniu-Date: ${date}\n\n`;
    if (body) data += body;
    const hmac = createHmac('sha1', this.secretKey).update(data).digest();
    return this.accessKey + ':' + base64UrlSafe(hmac);
  }

  async request(method: string, path: string, query?: Record<string, any> | null, params?: Record<string, any> | null): Promise<any> {
    let url = 'https://' + this.endpoint + path;
    let queryStr: string | null = null;
    let body: string | null = null;

    if (query && Object.keys(query).length) {
      const q = filterNull(query);
      queryStr = new URLSearchParams(q as any).toString();
      url += '?' + queryStr;
    }
    if (params && Object.keys(params).length) {
      body = JSON.stringify(filterNull(params));
    }

    const headers: Record<string, string> = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (this.authStyle === 'qbox') {
      headers.Authorization = 'QBox ' + this.signQBox(path, queryStr);
    } else {
      const date = utcDate();
      const pathWithQuery = path + (queryStr ? '?' + queryStr : '');
      headers['X-Qiniu-Date'] = date;
      headers.Authorization = 'Qiniu ' + this.signQiniu(method, pathWithQuery, this.endpoint, headers['Content-Type'] || null, date, body);
    }

    const res = await fetchWithProxy(url, { method, headers, body: body || undefined, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.status >= 200 && res.status < 300) {
      // fusion 域名部分错误也以 HTTP 200 + 非 200 code 返回
      if (json && typeof json === 'object' && 'code' in json) {
        const code = Number(json.code);
        if (code !== 200 && code !== 0) throw new QiniuError(String(json.error || json.message || json.code));
      }
      return json ?? true;
    }
    if (json && json.error) throw new QiniuError(String(json.error));
    throw new QiniuError('返回数据解析失败');
  }
}
