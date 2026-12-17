// 登录态用户短缓存：鉴权钩子每个请求都要校验 token_version/status，短缓存用于合并同一瞬间的并发请求。
// 任何会改变 token_version 或 status 的写操作都必须显式失效，否则新令牌在缓存过期前会被误判为失效。
export const AUTH_USER_CACHE_MS = 2000;

const cache = new Map<number, { user: any; at: number }>();

export function getAuthUserCache(uid: number): { user: any; at: number } | undefined {
  return cache.get(Number(uid));
}

export function setAuthUserCache(uid: number, user: any): void {
  const id = Number(uid);
  cache.set(id, { user, at: Date.now() });
  if (cache.size > 5000) {
    const now = Date.now();
    for (const [k, v] of cache) if (now - v.at > AUTH_USER_CACHE_MS) cache.delete(k);
    while (cache.size > 5000) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
}

export function invalidateAuthUser(uid: number): void {
  cache.delete(Number(uid));
}

/** 整站恢复会自增所有用户的 token_version：必须一次清空缓存，避免旧令牌在缓存窗口内继续可用 */
export function invalidateAllAuthUsers(): void {
  cache.clear();
}
