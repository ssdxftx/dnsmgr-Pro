<template>
  <AppModal
    :title="title"
    :subtitle="subtitle"
    :icon="danger ? WarningOutline : HelpCircleOutline"
    :tone="danger ? 'danger' : 'accent'"
    size="sm"
    :busy="busy"
    @close="$emit('close')"
  >
    <p class="cd-text" :class="{ danger }">{{ message }}</p>
    <slot />
    <template #foot>
      <span class="left">{{ hint }}</span>
      <button class="btn" :disabled="busy" @click="$emit('close')">取消</button>
      <button class="btn" :class="danger ? 'btn-danger' : 'btn-primary'" :disabled="busy" @click="$emit('confirm')">
        {{ busy ? '处理中…' : confirmText }}
      </button>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { HelpCircleOutline, WarningOutline } from '@vicons/ionicons5';
import AppModal from './AppModal.vue';

withDefaults(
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

defineEmits<{ (e: 'close'): void; (e: 'confirm'): void }>();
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
