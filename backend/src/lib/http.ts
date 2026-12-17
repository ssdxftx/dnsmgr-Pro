import { fetch as undiciFetch } from 'undici';
import { getConfiguredProxyAgent, getDirectAgent } from './proxy.js';
import { currentProxyMode } from './proxyScope.js';
import { withHostLimit } from './hostLimit.js';

/**
 * 带系统代理的 fetch 封装。
 * 账户级代理开关优先：false 强制直连，true 强制走系统代理；未设置时沿用全局行为。
 * 调用方自带 dispatcher 时保持调用方选择（例如监控强制直连/IP 绑定）。
 */
export async function fetchWithProxy(input: any, init: any = {}): Promise<Response> {
  let dispatcher = init?.dispatcher;
  if (!dispatcher) {
    const mode = currentProxyMode();
    if (mode === false) {
      dispatcher = getDirectAgent();
    } else {
      dispatcher = await getConfiguredProxyAgent();
      if (mode === true && !dispatcher) throw new Error('代理服务器或端口未配置');
    }
  }
  const opts: any = { ...(init || {}) };
  if (dispatcher) opts.dispatcher = dispatcher;
  // 调用方未显式设置超时时给 60s 兜底，避免上游无响应导致连接和请求上下文长期悬挂。
  // 需要更长时限的调用方仍可自行传入 signal 覆盖。
  if (!opts.signal) opts.signal = AbortSignal.timeout(60_000);
  return (await withHostLimit(input, () => undiciFetch(input, opts))) as unknown as Response;
}
