<template>
  <span class="a-spinner" :class="[`is-${size}`, { 'is-inline': inline }]" role="status" :aria-label="ariaLabel">
    <i class="a-spinner-ring" aria-hidden="true"></i>
    <span v-if="label" class="a-spinner-text">{{ label }}</span>
  </span>
</template>

<script setup lang="ts">
/**
 * 行内转圈（阶段 2）。统一取阶段 1 的 `a-spin` 动画与 `--spin-dur`。
 * 不传 label 时只显示环，读屏文字用「加载中」；
 * 传 label 时环 + 文字一起显示（用于区块内加载、按钮外的进度提示）。
 */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    size?: 'sm' | 'md' | 'lg';
    /** 同时作为可见文案与 aria-label；为空则只显示环 */
    label?: string;
    inline?: boolean;
  }>(),
  { size: 'md', label: '', inline: false },
);

const ariaLabel = computed(() => props.label || '加载中');
</script>

<style scoped>
.a-spinner {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: var(--text-2, currentColor);
  vertical-align: middle;
}
.a-spinner.is-inline {
  display: inline-flex;
}
.a-spinner-ring {
  flex: 0 0 auto;
  display: block;
  width: 16px;
  height: 16px;
  border: var(--spin-width, 2px) solid color-mix(in srgb, currentColor 24%, transparent);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: a-spin var(--spin-dur, 0.72s) linear infinite;
}
.a-spinner.is-sm .a-spinner-ring {
  width: 12px;
  height: 12px;
}
.a-spinner.is-lg .a-spinner-ring {
  width: 22px;
  height: 22px;
  border-width: 2.5px;
}
.a-spinner-text {
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--text-2, currentColor);
}
.a-spinner.is-sm .a-spinner-text {
  font-size: 11.5px;
}
@media (prefers-reduced-motion: reduce) {
  .a-spinner-ring {
    animation: none;
  }
}
</style>
