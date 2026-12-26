/**
 * 侧弹层（抽屉）与弹窗共用的键盘行为
 *
 * 三件事，缺一件用键盘的人就会卡住：
 * 1. Esc 关掉「最上面那一层」——抽屉里再开弹窗，不能两个一起关；
 * 2. 焦点锁在层内，Tab 不会跑到后面被遮住的列表上；
 * 3. 关掉之后焦点回到打开它的那个按钮，否则焦点掉回 body，用户得从头 Tab。
 *
 * 用法：绑在层根元素上（.drawer / .modal），值可选，是关闭函数。
 * 不给值时点层内右上角的关闭按钮（.drawer-x，或 *-dhead 里最后一个 button）。
 */
import type { Directive } from 'vue';

interface SheetEl extends HTMLElement {
  __prev?: HTMLElement | null;
  __onKey?: (e: KeyboardEvent) => void;
  __close?: () => void;
}

/** 同时只让栈顶那层响应，避免 Esc 一次关两层 */
const stack: SheetEl[] = [];

function focusables(el: HTMLElement): HTMLElement[] {
  const list = el.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  return Array.from(list).filter((x) => x.offsetParent !== null || x === document.activeElement);
}

function closeBtnOf(el: HTMLElement): HTMLElement | null {
  const direct = el.querySelector<HTMLElement>('.drawer-x');
  if (direct) return direct;
  const head = el.querySelector<HTMLElement>('.drawer-head, [class*="-dhead"]');
  const btns = head?.querySelectorAll<HTMLElement>('button');
  return btns && btns.length ? btns[btns.length - 1] : null;
}

function closeOf(el: SheetEl) {
  if (el.__close) el.__close();
  else closeBtnOf(el)?.click();
}

export const vSheet: Directive<SheetEl> = {
  mounted(el, binding) {
    el.__prev = (document.activeElement as HTMLElement) || null;
    el.__close = typeof binding.value === 'function' ? binding.value : undefined;
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    stack.push(el);

    el.__onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== el) return;
      if (e.key === 'Escape') {
        // 层内展开的卡片选择器等浮层自己处理 Esc：不要顺带关掉整个弹窗
        const target = e.target as HTMLElement | null;
        if (target && typeof target.closest === 'function' && target.closest('[data-floating-menu]')) return;
        e.preventDefault();
        e.stopPropagation();
        closeOf(el);
        return;
      }
      if (e.key !== 'Tab') return;
      const f = focusables(el);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      const active = document.activeElement as HTMLElement;
      if (!el.contains(active)) {
        e.preventDefault();
        first.focus();
        return;
      }
      if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      }
    };
    window.addEventListener('keydown', el.__onKey, true);

    // 焦点送进层内：优先第一个输入框（表单类抽屉直接可以打字）
    requestAnimationFrame(() => {
      if (!el.isConnected || stack[stack.length - 1] !== el) return;
      const f = focusables(el);
      const input = f.find((x) => /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName));
      // 没有输入框时不抢第一个按钮：容器自己接焦点（tabindex=-1 不显示焦点环），
      // 否则一打开抽屉，右上角关闭键就被画上一个大圆圈
      (input || el).focus?.();
    });
  },

  updated(el, binding) {
    el.__close = typeof binding.value === 'function' ? binding.value : undefined;
  },

  unmounted(el) {
    if (el.__onKey) window.removeEventListener('keydown', el.__onKey, true);
    const i = stack.indexOf(el);
    if (i >= 0) stack.splice(i, 1);
    // 回到打开它的位置；元素已被移除时 focus() 是空操作，不会报错
    el.__prev?.focus?.();
  },
};
