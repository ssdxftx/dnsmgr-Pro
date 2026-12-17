/**
 * 主题模式：全站只有这一个来源。
 *
 * 第 77 阶段之前有三处各自存了一份：
 *   · composables/useThemeMode.ts  → key `dnsmgr_theme`，写 <html data-theme>
 *   · aurora/AuroraShell.vue       → key `dnsmgr_aurora_theme`，写 .aurora-root[data-theme]
 *   · aurora/views/Preferences.vue → key `dnsmgr_theme_pref`，派发 aurora:theme 事件
 *
 * 结果是：在偏好页切到浅色，壳层里的内容变浅了（读的是 .aurora-root），
 * 但 <body> 仍是深色（base.css 读的是 html[data-theme]）——平时被壳层盖住看不见，
 * 页面回弹、打印、认证页这几处就会露馅。
 *
 * 现在统一为：唯一 key + 唯一写入口，属性只写在 <html> 上。
 * aurora.css 与 base.css 的属性选择器都是全局的 `[data-theme='light']`，两边都吃得到。
 */

export type ThemeMode = 'light' | 'dark';

const KEY = 'dnsmgr_aurora_theme';
/* 旧 key 只读一次，读到就迁到新 key 上再删掉，避免升级后主题被重置 */
const LEGACY_KEY = 'dnsmgr_theme';

function stored(key: string): ThemeMode | null {
  try {
    const v = localStorage.getItem(key);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function readMode(): ThemeMode {
  const current = stored(KEY);
  if (current) return current;
  const legacy = stored(LEGACY_KEY);
  if (legacy) {
    try {
      localStorage.setItem(KEY, legacy);
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      /* ignore */
    }
    return legacy;
  }
  /* 默认深色：这是「玻璃控制塔」的底色，浅色留给主动切换的人 */
  return 'dark';
}

export function applyMode(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* ignore */
  }
}
