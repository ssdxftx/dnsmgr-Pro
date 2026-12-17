/**
 * 全站统一提示（toast）。
 *
 * 为什么要有这个文件：
 * 第 65 阶段之前，提示有两套——`AuroraShell` 里一个单例黑药丸，另有 17 个页面
 * 各自拿 naive-ui 的 `useMessage()`。颜色靠 theme token 对齐了，但位置与动效没对齐：
 * naive 从顶部居中弹出、圆角卡片带图标，Aurora 从底部升起来一条药丸。
 * 同一个操作在两页里给出两种反馈，用户会以为不是一个系统。
 *
 * 现在只有这一套：`toast('已保存', 'ok')`。状态是模块级单例，
 * 所以不需要 inject、不需要在 setup 里取实例，任何地方（含 store、工具函数）都能调。
 * 渲染挂两处：`AuroraShell`（控制台内）与 `AuthLayout`（登录/注册/安装）。
 */

import { reactive } from 'vue';

export type ToastKind = 'info' | 'ok' | 'warn' | 'danger';

export interface ToastItem {
  id: number;
  text: string;
  kind: ToastKind;
  /** 出现时刻，供去重使用 */
  at: number;
}

/** 屏幕上最多同时挂几条，超出则挤掉最早的一条 */
const MAX_VISIBLE = 3;
/** 默认存活时长（毫秒）。危险类多留一会儿，给人看清的机会 */
const DEFAULT_MS: Record<ToastKind, number> = {
  info: 2400,
  ok: 2400,
  warn: 3200,
  danger: 4000,
};

export const toastState = reactive<{ items: ToastItem[] }>({ items: [] });

let seq = 0;
const timers = new Map<number, number>();

export function dismissToast(id: number): void {
  const at = toastState.items.findIndex((t) => t.id === id);
  if (at >= 0) toastState.items.splice(at, 1);
  const timer = timers.get(id);
  if (timer) {
    window.clearTimeout(timer);
    timers.delete(id);
  }
}

/**
 * 弹一条提示。返回 id，需要提前收起时传给 `dismissToast`。
 *
 * 同一句话在 1.2 秒内重复触发时不再叠加——批量操作里连着点两下
 * 不该出现两条一模一样的「已复制」。
 */
function show(text: string, kind: ToastKind = 'info', ms?: number): number {
  const msg = String(text ?? '').trim();
  if (!msg) return 0;

  const now = Date.now();
  const dup = toastState.items.find((t) => t.text === msg && now - t.at < 1200);
  if (dup) {
    dup.at = now;
    const old = timers.get(dup.id);
    if (old) window.clearTimeout(old);
    timers.set(
      dup.id,
      window.setTimeout(() => dismissToast(dup.id), ms ?? DEFAULT_MS[kind]),
    );
    return dup.id;
  }

  const id = ++seq;
  toastState.items.push({ id, text: msg, kind, at: now });
  while (toastState.items.length > MAX_VISIBLE) {
    const first = toastState.items[0];
    if (!first) break;
    dismissToast(first.id);
  }
  timers.set(
    id,
    window.setTimeout(() => dismissToast(id), ms ?? DEFAULT_MS[kind]),
  );
  return id;
}

/** 语义化快捷方式，写起来比记类型名省事 */
export const toast = Object.assign(show, {
  info: (text: string, ms?: number) => show(text, 'info', ms),
  ok: (text: string, ms?: number) => show(text, 'ok', ms),
  warn: (text: string, ms?: number) => show(text, 'warn', ms),
  error: (text: string, ms?: number) => show(text, 'danger', ms),
});

/** 清空（登出、整体切换时用） */
export function clearToasts(): void {
  [...toastState.items].forEach((t) => dismissToast(t.id));
}
