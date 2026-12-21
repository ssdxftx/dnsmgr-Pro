<template>
  <button
    :type="type"
    class="a-btn"
    :class="[variantClass, sizeClass, { 'btn-block': block, 'is-busy': loading }]"
    :disabled="disabled || loading"
    :aria-busy="loading ? 'true' : undefined"
    @click="onClick"
  >
    <slot />
  </button>
</template>

<script setup lang="ts">
/**
 * 统一按钮（阶段 2）。
 *
 * 外观沿用 `.btn` 系列（`.btn` / `.btn-primary` / `.btn-ghost` / `.btn-danger`），
 * 交互反馈来自阶段 1 的全局底座：
 *   · 按压：`:active` 缩放（见 aurora.css）
 *   · 请求中：`loading` 时加 `.is-busy` —— 保留原宽度、内容隐身、中心 14px 转圈
 *   · 无障碍：loading 时 `aria-busy="true"` 且禁用，连点不会重复触发
 *
 * 页面里直接写 `<button class="btn btn-primary" :disabled="saving">` 仍然有效；
 * 新代码与逐页打磨时优先迁到这里，靠 `loading` 一个属性拿齐三层反馈。
 */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    variant?: 'default' | 'primary' | 'ghost' | 'danger';
    size?: 'sm' | 'md' | 'lg';
    loading?: boolean;
    disabled?: boolean;
    block?: boolean;
    type?: 'button' | 'submit' | 'reset';
  }>(),
  { variant: 'default', size: 'md', loading: false, disabled: false, block: false, type: 'button' },
);

const emit = defineEmits<{ (e: 'click', event: MouseEvent): void }>();

const variantClass = computed(() => {
  if (props.variant === 'primary') return 'btn btn-primary';
  if (props.variant === 'ghost') return 'btn btn-ghost';
  if (props.variant === 'danger') return 'btn btn-danger';
  return 'btn';
});

const sizeClass = computed(() => (props.size === 'sm' ? 'btn-sm' : props.size === 'lg' ? 'btn-lg' : ''));

function onClick(event: MouseEvent) {
  if (props.loading || props.disabled) return;
  emit('click', event);
}
</script>
