<template>
  <div class="a-async" :style="minHeightStyle">
    <template v-if="firstLoad">
      <!-- 首屏加载：必须用 #skeleton 传入与真实内容同结构的镜像占位；
           不传时退回统一转圈提示，而不是随便画一个对不上的通用骨架 -->
      <slot name="skeleton">
        <div class="a-async-fallback">
          <AppSpinner size="md" :label="label" />
        </div>
      </slot>
    </template>
    <template v-else>
      <slot />
      <Transition name="a-async-in">
        <div v-if="loading" class="a-async-refreshing" role="status">
          <AppSpinner size="sm" />
          <span>{{ label }}</span>
        </div>
      </Transition>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * 统一异步区块（阶段 2）。
 *
 * 把加载分级 L1 / L2 压成两个分支：
 *   · 首次加载（loading 且 hasData=false）：渲染 #skeleton 镜像占位；
 *   · 已有数据刷新（loading 且 hasData=true）：**保留旧内容**，只在右上角叠一个轻量「刷新中」标记；
 *   · 完成：正常内容。
 *
 * 这样页面不会再出现「刷新时整块清空闪骨架」或「加载中的方块跟加载完的内容对不上」。
 * 用法：
 *   <AsyncBlock :loading="loading" :has-data="items.length > 0">
 *     <template #skeleton> 放与真实表格同列宽、同行高的一段占位结构（统一用全局占位块） </template>
 *     …真实列表…
 *   </AsyncBlock>
 */
import { computed, useSlots, watch } from 'vue';
import AppSpinner from './AppSpinner.vue';

const props = withDefaults(
  defineProps<{
    loading?: boolean;
    /** 是否已有可展示的旧数据（首次加载传 false / 空数组判断） */
    hasData?: boolean;
    label?: string;
    minHeight?: number | string;
  }>(),
  { loading: false, hasData: true, label: '加载中…', minHeight: '' },
);

const slots = useSlots();
const firstLoad = computed(() => props.loading && !props.hasData);
const minHeightStyle = computed(() => {
  if (!props.minHeight) return undefined;
  return { minHeight: typeof props.minHeight === 'number' ? `${props.minHeight}px` : props.minHeight };
});

if (import.meta.env.DEV) {
  watch(
    firstLoad,
    (v) => {
      if (v && !slots.skeleton) {
        console.warn('[AsyncBlock] 首屏加载未提供 #skeleton 镜像占位，已退回统一加载提示；请补上与真实内容同结构的骨架。');
      }
    },
    { immediate: true },
  );
}
</script>

<style scoped>
.a-async {
  position: relative;
  min-width: 0;
}
.a-async-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
  padding: 24px;
}
.a-async-refreshing {
  position: absolute;
  top: 6px;
  right: 8px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px 3px 7px;
  border: 1px solid var(--line);
  border-radius: 99px;
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11px;
  line-height: 1.5;
  box-shadow: var(--shadow-sm);
  pointer-events: none;
}
.a-async-in-enter-active,
.a-async-in-leave-active {
  transition: opacity var(--dur-1, 140ms) var(--ease, ease);
}
.a-async-in-enter-from,
.a-async-in-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .a-async-in-enter-active,
  .a-async-in-leave-active {
    transition-duration: 0.01ms;
  }
}
</style>
