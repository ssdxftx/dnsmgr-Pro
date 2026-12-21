<template>
  <AppModal
    :title="title"
    :subtitle="subtitle"
    :icon="danger ? WarningOutline : HelpCircleOutline"
    :tone="danger ? 'danger' : 'accent'"
    size="sm"
    :busy="pending"
    @close="onCancel"
  >
    <p class="cd-text" :class="{ danger }">{{ message }}</p>
    <slot />
    <template #foot>
      <span class="left">{{ hint }}</span>
      <AButton :disabled="pending" @click="onCancel">取消</AButton>
      <AButton :variant="danger ? 'danger' : 'primary'" :loading="pending" :disabled="pending" @click="onConfirm">
        {{ confirmText }}
      </AButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { HelpCircleOutline, WarningOutline } from '@vicons/ionicons5';
import AppModal from './AppModal.vue';
import AButton from './AButton.vue';

const props = withDefaults(
  defineProps<{
    title: string;
    message: string;
    subtitle?: string;
    confirmText?: string;
    hint?: string;
    danger?: boolean;
    busy?: boolean;
  }>(),
  { confirmText: '确认', danger: false, busy: false, hint: '' },
);

const emit = defineEmits<{ (e: 'close'): void; (e: 'confirm'): void }>();

/**
 * 点击确认后立刻进入「提交中」：按钮禁用 + 中心转圈（由 AButton 的 loading 与
 * AppModal 的 submitting 样式共同保证），并保留至少 420ms 的可视反馈。
 * 外部仍在请求中时可继续用 `:busy` 保持转圈；请求失败把 busy 置回 false、
 * 弹窗保持打开即可重试——组件自身不会关闭弹窗（关闭由调用方控制）。
 */
const flashBusy = ref(false);
let flashTimer: ReturnType<typeof setTimeout> | null = null;
const pending = computed(() => props.busy || flashBusy.value);

watch(
  () => props.busy,
  (v) => {
    if (v && flashTimer) {
      clearTimeout(flashTimer);
      flashTimer = null;
      flashBusy.value = false;
    }
  },
);

function waitFlash() {
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    flashBusy.value = false;
    flashTimer = null;
  }, 420);
}

function onConfirm() {
  if (pending.value) return;
  flashBusy.value = true;
  emit('confirm');
  waitFlash();
}

function onCancel() {
  if (pending.value) return;
  emit('close');
}

onBeforeUnmount(() => {
  if (flashTimer) clearTimeout(flashTimer);
});
</script>

<style scoped>
.cd-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.75;
  color: var(--text-2);
}
.cd-text.danger {
  color: var(--text);
}
</style>
