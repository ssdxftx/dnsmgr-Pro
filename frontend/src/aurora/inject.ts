import auroraCss from './aurora.css?inline';
import authCss from './auth.css?inline';

let refs = 0;
let el: HTMLStyleElement | null = null;

function ensure(): void {
  if (el) return;
  el = document.createElement('style');
  el.id = 'aurora-css';
  el.textContent = auroraCss + '\n' + authCss;
  document.head.appendChild(el);
}

/**
 * Aurora 样式按引用计数注入：壳层与入口页都会用，谁先挂载谁建，最后一个走的人删。
 * token 全部挂在 `.aurora-root` 下，对旧样式没有影响，所以不需要在页面切换时反复增删。
 */
export function mountAuroraCss(): void {
  refs += 1;
  ensure();
}

export function releaseAuroraCss(): void {
  refs = Math.max(0, refs - 1);
  if (refs > 0) return;
  el?.remove();
  el = null;
}
