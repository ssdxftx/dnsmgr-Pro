/**
 * 让列表行能用键盘打开
 *
 * 卡片式列表（告警、任务、域名…）都是 <article @click>，鼠标能点，键盘进不去。
 * 这个指令补三件事：行可 Tab 聚焦、Enter / 空格触发同一个 click、焦点描边画在内侧
 * （卡片的 outline-offset 是 -2px，否则描边会被外层 overflow 裁掉）。
 *
 * 行内还有按钮时不会误触：只有焦点在行本身（e.target === el）才响应。
 *
 * v-row="false" 表示「现在这行不可点」——不加 tabindex / role，也不响应键盘。
 * 例：BarRank 的排行条只有在点得动时才该被 Tab 到。
 */
import type { Directive } from 'vue';

interface RowEl extends HTMLElement {
  __onKey?: (e: KeyboardEvent) => void;
  __rowState?: { tabindex: string | null; role: string | null; row: boolean };
}

function on(el: RowEl, plain: boolean) {
  if (!el.__rowState) {
    el.__rowState = {
      tabindex: el.getAttribute('tabindex'),
      role: el.getAttribute('role'),
      row: el.classList.contains('kbd-row'),
    };
  }
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
  // 表格行不能加 role="button"，那会把 row / cell 的语义拆掉；用 .plain 跳过
  if (!plain && !el.hasAttribute('role')) el.setAttribute('role', 'button');
  el.classList.add('kbd-row');
}

function off(el: RowEl) {
  const s = el.__rowState;
  if (!s) return;
  const set = (k: string, v: string | null) => (v === null ? el.removeAttribute(k) : el.setAttribute(k, v));
  set('tabindex', s.tabindex);
  set('role', s.role);
  if (!s.row) el.classList.remove('kbd-row');
}

export const vRow: Directive<RowEl> = {
  mounted(el, binding) {
    const plain = !!binding.modifiers.plain;
    // 不写值（v-row）也要生效——只有显式 false / null 才表示「这行现在不可点」
    const enabled = binding.value !== false && binding.value !== null;
    if (enabled) on(el, plain);
    el.__onKey = (e: KeyboardEvent) => {
      if (el.getAttribute('tabindex') === null) return;
      if (e.target !== el) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        el.click();
      }
    };
    el.addEventListener('keydown', el.__onKey);
  },
  updated(el, binding) {
    const plain = !!binding.modifiers.plain;
    // 不写值（v-row）也要生效——只有显式 false / null 才表示「这行现在不可点」
    const enabled = binding.value !== false && binding.value !== null;
    if (enabled) on(el, plain);
    else off(el);
  },
  unmounted(el) {
    if (el.__onKey) el.removeEventListener('keydown', el.__onKey);
  },
};
