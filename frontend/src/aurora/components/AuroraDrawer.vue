<template>
  <div class="overlay" :class="{ show }" data-esc="self" @click.self="requestClose">
    <aside
      ref="rootEl"
      class="drawer"
      :class="[{ show }, `dw-${size}`]"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      tabindex="-1"
      @keydown.esc.stop="requestClose"
    >
      <header class="drawer-head" :class="tone ? `t-${tone}` : ''" :style="accent ? { '--sc': accent } : undefined">
        <div v-if="$slots.icon" class="drawer-ico"><slot name="icon" /></div>
        <div class="drawer-title">
          <div v-if="meta" class="drawer-meta">{{ meta }}</div>
          <!-- 状态胶囊/标签行：各页原来写在标题上面，这里统一放到标题上方一行 -->
          <div v-if="$slots.tags" class="drawer-tags"><slot name="tags" /></div>
          <h3>{{ title }}</h3>
          <p v-if="subtitle || $slots.subtitle">
            <slot name="subtitle">{{ subtitle }}</slot>
          </p>
        </div>
        <button type="button" class="drawer-x" title="关闭" aria-label="关闭" :disabled="busy" @click="requestClose">
          <CloseOutline />
        </button>
      </header>

      <div class="drawer-body">
        <AsyncBlock :loading="!!loading" :has-data="hasData" :label="loadingLabel || '加载中…'">
          <template #skeleton>
            <slot name="skeleton">
              <div class="drawer-loading-state">
                <AppSpinner size="md" label="加载中…" />
              </div>
            </slot>
          </template>
          <slot />
        </AsyncBlock>
      </div>

      <footer v-if="$slots.foot" class="drawer-foot" :class="{ 'is-submitting': busy }" :aria-busy="busy ? 'true' : undefined">
        <slot name="foot" />
      </footer>
    </aside>
  </div>
</template>

<script setup lang="ts">
/**
 * 抽屉。第 65 阶段之前，全站 21 处抽屉是复制粘贴出来的：16 处叫 `drawer-head`，
 * 另外 5 处各自叫 `ch-dhead` / `rt-dhead` / `ap-dhead` / `sr-dhead` / `tk-dhead`，
 * 关闭按钮尺寸靠 aurora.css 里一条 `.drawer-head .icon-btn,.ch-dhead .icon-btn,…` 的
 * 罗列式补丁勉强对齐。加一个页面就得再去那条选择器后面追一个类名。
 *
 * 这个组件把「图标 + 标题 + 副标题 + 关闭」定成一套，页面只填内容。
 * 不 Teleport：遮罩按现有约定用 `position:absolute` 盖在页面容器内，
 * 保住了「抽屉盖住页面但不盖住侧栏」的层级关系。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { CloseOutline } from '@vicons/ionicons5';
import AsyncBlock from './AsyncBlock.vue';
import AppSpinner from './AppSpinner.vue';

const props = withDefaults(
  defineProps<{
    show: boolean;
    title: string;
    subtitle?: string;
    /** 标题上方那行小字，例如「重试策略 · #12」 */
    meta?: string;
    size?: 'sm' | 'md' | 'lg' | 'xl';
    /** 头部图标块的语义色。只认 ok / warn / danger / info / accent / neutral 六种——
     *  这几个值来自各模块的 META 表，表里声明的是宽 string（同一个表还要给列表页的
     *  chip 用），写成联合类型会对不上一堆调用点。传别的值不会报错，但也不会有颜色。 */
    tone?: string;
    /** 任意 CSS 颜色，压过 tone——任务类型、规则分组这类颜色不在这五种语义色里 */
    accent?: string;
    /** 提交中：锁定遮罩 / Esc / 关闭按钮，底栏主按钮自动转圈 */
    busy?: boolean;
    /** 内容首次加载中（配合 #skeleton 镜像占位使用） */
    loading?: boolean;
    /** 内容是否已就绪（false + loading 显示 #skeleton；true + loading 保留旧内容并显示右上角「刷新中」） */
    hasData?: boolean;
    loadingLabel?: string;
  }>(),
  { size: 'md', subtitle: '', meta: '', tone: undefined, accent: '', busy: false, loading: false, hasData: true, loadingLabel: '加载中…' },
);

const emit = defineEmits<{ 'update:show': [v: boolean]; close: [] }>();

function requestClose() {
  if (props.busy) return;
  emit('update:show', false);
  emit('close');
}

/* 打开时锁页面滚动：抽屉自己滚，底下的列表不该跟着动 */
let prevOverflow = '';
/* 焦点：aria-modal="true" 是一句承诺——「后面那层现在不可交互」。
   只写属性不做事，读屏会照着念，Tab 却照样能跳到背后的按钮上。
   所以打开时把焦点搬进来，关闭时还回触发它的那个按钮。 */
const rootEl = ref<HTMLElement | null>(null);
let lastFocus: HTMLElement | null = null;

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/* 焦点还回去。
   调用点有两个，缺一不可：全站抽屉都是 v-if="xxx" 控制，父组件把数据置空时
   组件是被**卸载**的，props.show 根本不会从 true 变成 false，watch 的 else 分支
   一次都跑不到——第 76 阶段只写了 watch 那一条，实际一次都没生效。 */
function restoreFocus() {
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  lastFocus = null;
}

watch(
  () => props.show,
  (open) => {
    if (open) {
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      lastFocus = document.activeElement as HTMLElement | null;
      nextTick(() => rootEl.value?.focus());
    } else if (prevOverflow !== undefined) {
      document.body.style.overflow = prevOverflow;
      restoreFocus();
    }
  },
  { immediate: true },
);

function onKey(e: KeyboardEvent) {
  if (!props.show) return;
  if (e.key === 'Escape') {
    requestClose();
    return;
  }
  if (e.key !== 'Tab') return;
  // 焦点陷阱：Tab 走到最后一个再按，回到第一个；Shift+Tab 反之
  const root = rootEl.value;
  if (!root) return;
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!root.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  if (props.show) {
    document.body.style.overflow = prevOverflow;
    restoreFocus();
  }
});
</script>

<style scoped>
/* 底栏按钮在手机上会挤：允许换行，别把「保存」挤出屏幕 */
.drawer-foot {
  flex-wrap: wrap;
}
.drawer-x:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.drawer-loading-state {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 140px;
  padding: 24px;
}

/* 四档，按「内容形态」分，不按「写的时候觉得多宽好看」分：
   sm 400 单一信息块（许可证、确认类）
   md 500 单列表单、键值详情——绝大多数抽屉
   lg 560 带明细列表、日志、时间线
   xl 620 带表格、代码块、双列并排
   第 76 阶段之前这里有 13 处手写抽屉 + 7 处传 width 字符串，
   实际用过 440/470/480/500/520/540/548/560/600 九个值，差 10px 的两个抽屉
   谁也说不出为什么不一样。现在对号入座，多出来的值一律归档。 */
.drawer.dw-sm {
  width: min(400px, 100%);
}
.drawer.dw-md {
  width: min(500px, 100%);
}
.drawer.dw-lg {
  width: min(560px, 100%);
}
.drawer.dw-xl {
  width: min(620px, 100%);
}

/* 头部：图标块 + 标题 + 关闭。尺寸与全站其它抽屉保持同一套 */
.drawer-head {
  --sc: var(--accent, #3ddc97);
  position: relative;
  align-items: flex-start;
}
/* 头部一层语义色微光：原来只有审批抽屉有，现在每个抽屉都有，靠 tone 决定颜色 */
.drawer-head::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(
    135% 130% at 0 0,
    color-mix(in srgb, var(--sc) 11%, transparent),
    transparent 66%
  );
}
.drawer-ico {
  position: relative;
  flex: 0 0 auto;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 11px;
  color: var(--sc);
  background: color-mix(in srgb, var(--sc) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--sc) 24%, transparent);
}
.drawer-ico :deep(svg) {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.drawer-head.t-ok {
  --sc: var(--ok, #3ddc97);
}
.drawer-head.t-warn {
  --sc: var(--warn, #f5b544);
}
.drawer-head.t-danger {
  --sc: var(--danger, #ff5d5d);
}
.drawer-head.t-info {
  --sc: var(--info, #58a6ff);
}
.drawer-head.t-accent {
  --sc: var(--accent, #3ddc97);
}
/* 中性态（未开始、已跳过、未执行）：不给她任何语义色，灰着就行 */
.drawer-head.t-neutral {
  --sc: var(--text-3, #8b949e);
}

.drawer-tags {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 7px;
}

.drawer-title {
  position: relative;
  min-width: 0;
  flex: 1;
}
.drawer-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  letter-spacing: 0.06em;
  color: var(--text-4);
  margin-bottom: 4px;
}
.drawer-title h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--text);
  line-height: 1.35;
}
.drawer-title p {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-3);
}

@media (max-width: 560px) {
  .drawer-head {
    padding: 16px 16px 10px;
  }
  /* 手机上底栏按钮平分一行，别让「保存」被挤到屏幕外 */
  .drawer-foot :deep(.btn) {
    flex: 1 1 auto;
    justify-content: center;
  }
  .drawer-title h3 {
    font-size: 15px;
  }
}
</style>
