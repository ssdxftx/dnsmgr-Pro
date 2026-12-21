<template>
  <div
    class="a-top-progress"
    :class="{ on: shown }"
    role="progressbar"
    :aria-label="label || '正在加载'"
    aria-valuetext="加载中"
  />
</template>

<script setup lang="ts">
/**
 * 顶部加载进度条（阶段 2）。样式在 aurora.css 的 `.a-top-progress`
 *（阶段 1 底座，`fixed` 贴顶 2px，`a-progress` 流光）。
 *
 * 用于「已有旧数据、后台刷新」的场景：默认延迟 160ms 才显现，
 * 200ms 内完成的请求不会闪一下进度条（符合加载分级 L0 / L2）。
 */
import { onBeforeUnmount, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    active: boolean;
    label?: string;
    /** 迟滞毫秒数：active 持续超过该时长才显示，避免瞬时请求闪烁 */
    delay?: number;
  }>(),
  { label: '', delay: 160 },
);

const shown = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;

function clear() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

watch(
  () => props.active,
  (on) => {
    clear();
    if (!on) {
      shown.value = false;
      return;
    }
    if (props.delay <= 0) {
      shown.value = true;
      return;
    }
    timer = setTimeout(() => {
      shown.value = true;
      timer = null;
    }, props.delay);
  },
  { immediate: true },
);

onBeforeUnmount(clear);
</script>
