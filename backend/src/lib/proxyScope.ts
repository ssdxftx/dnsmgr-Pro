import { AsyncLocalStorage } from 'node:async_hooks';

// 账户级代理开关。undefined 表示沿用系统全局代理行为；
// true 强制走系统代理（未配置则报错）；false 强制直连。
const proxyModeStorage = new AsyncLocalStorage<boolean | undefined>();

export function runWithProxyMode<T>(mode: boolean | undefined, fn: () => T): T {
  return proxyModeStorage.run(mode, fn);
}

export function currentProxyMode(): boolean | undefined {
  return proxyModeStorage.getStore();
}
