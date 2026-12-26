<template>
  <span ref="wrapRef" class="am-wrap">
    <span
      class="am-trigger"
      :class="{ off: disabled }"
      role="button"
      tabindex="0"
      :aria-label="label || undefined"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="toggle"
      @keydown.enter.prevent="toggle"
      @keydown.space.prevent="toggle"
      @keydown.esc="open = false"
    >
      <slot />
    </span>

    <Teleport :to="teleportTo">
      <Transition name="am-pop">
        <div
          v-if="open"
          ref="menuRef"
          class="am-menu"
          :class="align"
          role="menu"
          :style="menuStyle"
        >
        <template v-for="opt in options" :key="String(opt.key)">
          <!-- 分隔线：原来 naive 的 { type: 'divider' } 不能丢，菜单里靠它分组 -->
          <div v-if="opt.type === 'divider'" class="am-sep" role="separator"></div>
          <button
            v-else
            type="button"
            class="am-item"
            :class="{ 'is-danger': opt.danger }"
            role="menuitem"
            :disabled="opt.disabled"
            @click="pick(opt)"
          >
            {{ opt.label }}
          </button>
        </template>
          <div v-if="!options.length" class="am-empty">没有可用项</div>
        </div>
      </Transition>
    </Teleport>
  </span>
</template>

<script setup lang="ts">
/**
 * 下拉菜单。此前 5 个页面用 naive 的 `<n-dropdown>`，菜单面板是 naive 渲染的——
 * 阴影、圆角、字号、hover 底色都和 Aurora 不一样，深色主题下一眼能看出来是外挂组件。
 * 这里按同一套 token 重画，接口保持 `:options` + `@select(key)`，替换只改标签名。
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

export interface MenuOption {
  label?: string;
  key: string | number;
  disabled?: boolean;
  /** 危险动作（如退出登录 / 删除）：用警示色标出，避免和管理项混在一起 */
  danger?: boolean;
  /** 'divider' 渲染成分隔线，用来把「编辑」和「删除」分开 */
  type?: string;
}

const props = withDefaults(
  defineProps<{ options: MenuOption[]; align?: 'left' | 'right'; disabled?: boolean; label?: string }>(),
  {
    align: 'right',
    disabled: false,
    label: '',
  },
);

/* key 的域由 options 决定（有的是字符串枚举、有的是数字），调用方自己知道 */
const emit = defineEmits<{ select: [key: any] }>();

const open = ref(false);
const wrapRef = ref<HTMLElement | null>(null);
const menuRef = ref<HTMLElement | null>(null);
const menuStyle = ref<Record<string, string>>({});
// 挂到 .aurora-root 下才能继承主题变量（挂 body 会落到浅色/深色兜底）；挂载后目标才一定存在
const teleportTo = ref<string | HTMLElement>('body');

/**
 * 菜单挂到 body 上用 fixed 定位：
 * 弹窗的 .modal-body 是 overflow:auto，菜单留在原位置会被裁掉（手机上解析线路菜单
 * 直接伸出弹窗左侧）；fixed + 视口夹取后，无论触发器在屏幕哪一侧都不会超出屏幕。
 */
function updatePos() {
  const wrap = wrapRef.value;
  if (!wrap) return;
  const r = wrap.getBoundingClientRect();
  const menu = menuRef.value;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 6;
  const margin = 8;
  const mw = Math.max(menu?.offsetWidth || 0, 176);
  let left = props.align === 'right' ? r.right - mw : r.left;
  left = Math.min(Math.max(left, margin), Math.max(margin, vw - mw - margin));
  const above = r.top - gap - margin;
  const below = vh - r.bottom - gap - margin;
  // 下方空间不够且上方更宽裕时向上展开；两边都不足时选空间较大的一侧并内部滚动
  const wantBelow = below >= 160 || below >= above;
  if (wantBelow) {
    const top = Math.round(r.bottom + gap);
    menuStyle.value = {
      top: `${top}px`,
      left: `${Math.round(left)}px`,
      maxHeight: `${Math.max(120, Math.floor(vh - top - margin))}px`,
    };
  } else {
    const maxHeight = Math.max(120, Math.floor(above));
    const top = Math.max(margin, Math.round(r.top - gap - Math.min(menu?.scrollHeight || maxHeight, maxHeight)));
    menuStyle.value = {
      top: `${top}px`,
      left: `${Math.round(left)}px`,
      maxHeight: `${maxHeight}px`,
    };
  }
}

function onViewportChange() {
  if (open.value) updatePos();
}

function toggle() {
  open.value = !open.value;
}

watch(open, (v) => {
  if (!v) return;
  nextTick(() => {
    updatePos();
    // 菜单内容渲染后高度才确定，再校正一次展开方向
    nextTick(updatePos);
  });
});

function pick(opt: MenuOption) {
  if (opt.disabled) return;
  open.value = false;
  emit('select', opt.key);
}

function onDocDown(e: MouseEvent) {
  if (!open.value) return;
  const target = e.target as Node;
  const el = wrapRef.value;
  // 菜单已 Teleport 到 body，不在触发器 wrapper 内，外部点击判断要同时看菜单本身
  if (el?.contains(target) || menuRef.value?.contains(target)) return;
  open.value = false;
}

function onDocKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false;
}

onMounted(() => {
  const root = document.querySelector<HTMLElement>('.aurora-root');
  if (root) teleportTo.value = root;
  document.addEventListener('mousedown', onDocDown);
  document.addEventListener('keydown', onDocKey);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocDown);
  document.removeEventListener('keydown', onDocKey);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});
</script>

<style scoped>
.am-wrap {
  position: relative;
  display: inline-flex;
}
.am-trigger {
  display: inline-flex;
  outline: none;
}
.am-trigger:focus-visible {
  border-radius: 10px;
  outline: var(--focus-ring, 2px solid var(--accent, #3ddc97));
  outline-offset: 2px;
}
.am-trigger.off {
  opacity: 0.5;
  pointer-events: none;
}

.am-menu {
  position: fixed;
  z-index: 90;
  min-width: 176px;
  max-width: min(86vw, 320px);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 5px;
  border: 1px solid var(--line-2, rgba(255, 255, 255, 0.1));
  border-radius: var(--r-md, 12px);
  /* 不能用 --popover：浅色主题没定义它，会落到深色兜底，变成深底深字 */
  background: var(--surface, #161a1f);
  box-shadow: 0 18px 44px -18px rgba(0, 0, 0, 0.72);
}

.am-item {
  display: block;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-2, #b6bdc7);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
  transition:
    transform var(--press-dur, 110ms) var(--press-ease, cubic-bezier(0.2, 0.7, 0.3, 1)),
    color var(--dur-1, 140ms) var(--ease, ease),
    background-color var(--dur-1, 140ms) var(--ease, ease);
}
.am-item:hover,
.am-item:focus-visible {
  background: color-mix(in srgb, var(--text, #fff) 7%, transparent);
  color: var(--text, #fff);
  outline: none;
}
.am-item:disabled {
  color: var(--text-4, #6b7280);
  cursor: not-allowed;
  background: transparent;
}
.am-item.is-danger {
  color: var(--danger, #ff5d5d);
}
.am-item.is-danger:hover,
.am-item.is-danger:focus-visible {
  background: color-mix(in srgb, var(--danger, #ff5d5d) 11%, transparent);
  color: var(--danger, #ff5d5d);
}

.am-sep {
  height: 1px;
  margin: 5px 8px;
  background: var(--line, rgba(255, 255, 255, 0.08));
}

.am-empty {
  padding: 10px;
  color: var(--text-4, #6b7280);
  font-size: 12px;
}

.am-pop-enter-active,
.am-pop-leave-active {
  transition:
    opacity var(--dur-1, 140ms) var(--ease, ease),
    transform var(--press-dur, 110ms) var(--press-ease, cubic-bezier(0.2, 0.7, 0.3, 1));
  transform-origin: top right;
}
.am-pop-enter-from,
.am-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
