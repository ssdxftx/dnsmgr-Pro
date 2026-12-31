import { fetchWithProxy } from '../http.js';
export class BaiShanError extends Error {}

function filterNull(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}

export class BaiShan {
  constructor(
    private token: string,
    private endpoint = 'cdn.api.baishan.com',
  ) {}

  async request(method: string, path: string, query?: Record<string, any> | null, body?: Record<string, any> | null): Promise<any> {
    const params: Record<string, any> = { token: this.token, ...(query || {}) };
    let url = 'https://' + this.endpoint + path + '?' + new URLSearchParams(filterNull(params) as any).toString();
    let payload: string | undefined;
    const headers: Record<string, string> = {};
    if (body && method !== 'GET') {
      payload = JSON.stringify({ ...filterNull(body), token: this.token });
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetchWithProxy(url, { method, headers, body: payload, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    // 白山所有接口统一返回 { code, data } 信封：code=0 时取 data，否则视为业务错误
    if (res.status >= 200 && res.status < 300) {
      if (json && typeof json === 'object' && !Array.isArray(json) && 'code' in json) {
        if (Number(json.code) !== 0) {
          throw new BaiShanError(String(json.message || json.msg || json.error || 'code=' + json.code));
        }
        return json.data === undefined ? null : json.data;
      }
      return json ?? true;
    }
    if (json && (json.message || json.msg || json.error)) throw new BaiShanError(json.message || json.msg || json.error);
    throw new BaiShanError('返回数据解析失败(http_code=' + res.status + ')');
  }
}