<template>
  <div class="overlay show" @click.self="onMask">
    <div v-sheet="tryClose" class="modal" :class="[size, `tone-${tone}`]" role="dialog" aria-modal="true" :aria-busy="busy ? 'true' : undefined">
      <div class="modal-head">
        <div v-if="icon" class="mi"><component :is="icon" /></div>
        <div style="min-width: 0">
          <h3>{{ title }}</h3>
          <p v-if="subtitle">{{ subtitle }}</p>
        </div>
        <button class="icon-btn" :disabled="busy" @click="tryClose"><CloseOutline /></button>
      </div>
      <div class="modal-body">
        <slot />
      </div>
      <div v-if="$slots.foot" class="modal-foot" :class="{ 'is-submitting': busy }">
        <slot name="foot" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import { CloseOutline } from '@vicons/ionicons5';
import { vSheet } from '../sheet';

const props = withDefaults(
  defineProps<{
    title: string;
    subtitle?: string;
    icon?: Component;
    /** 图标底色：危险操作用 danger，避免整块红色按钮配一个绿色警告图标 */
    tone?: 'accent' | 'danger' | 'warn';
    size?: 'sm' | 'md' | 'lg' | 'xl';
    busy?: boolean;
    maskClosable?: boolean;
  }>(),
  { size: 'md', tone: 'accent', maskClosable: true, busy: false },
);

const emit = defineEmits<{ (e: 'close'): void }>();

function tryClose() {
  if (!props.busy) emit('close');
}

function onMask() {
  if (props.maskClosable) tryClose();
}
</script>

<style scoped>
.confirm-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-2);
}
</style>
