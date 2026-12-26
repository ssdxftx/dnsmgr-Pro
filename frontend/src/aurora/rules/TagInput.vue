<template>
  <div class="rp-tagbox">
    <label class="rp-tags">
      <span v-for="(v, i) in list" :key="`${v}-${i}`" class="rp-tag">
        <span>{{ v }}</span>
        <button type="button" class="rp-tag-x" :aria-label="`移除 ${v}`" @click.stop="remove(i)">
          <CloseOutline />
        </button>
      </span>
      <input
        v-model="text"
        :placeholder="placeholder || '回车添加'"
        :aria-label="placeholder || '输入值后按回车或逗号添加'"
        :disabled="disabled"
        @keydown.enter.prevent="commit"
        @keydown.delete="onBackspace"
        @blur="commit"
      />
    </label>
    <div v-if="suggestions?.length" class="rp-tags-sug">
      <button
        v-for="s in suggestions.filter((x) => !list.includes(x))"
        :key="s"
        type="button"
        class="rp-sug"
        @mousedown.prevent
        @click="add(s)"
      >
        + {{ s }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
/** 多值输入：按回车或逗号添加，退格删除末尾项，支持点击推荐值追加。 */
import { computed, ref } from 'vue';
import { CloseOutline } from '@vicons/ionicons5';

const props = withDefaults(
  defineProps<{
    modelValue: string[];
    placeholder?: string;
    disabled?: boolean;
    suggestions?: string[];
  }>(),
  { placeholder: '', disabled: false, suggestions: () => [] },
);
const emit = defineEmits<{ (e: 'update:modelValue', v: string[]): void }>();

const text = ref('');
const list = computed(() => (Array.isArray(props.modelValue) ? props.modelValue : []));

function add(v: string) {
  const value = String(v || '').trim();
  if (!value) return;
  if (!list.value.includes(value)) emit('update:modelValue', [...list.value, value]);
}
function commit() {
  const raw = text.value.trim();
  if (!raw) return;
  // 支持一次粘贴多个值，逗号或换行分隔
  for (const part of raw.split(/[,\n，]/)) add(part);
  text.value = '';
}
function remove(i: number) {
  const next = list.value.slice();
  next.splice(i, 1);
  emit('update:modelValue', next);
}
function onBackspace() {
  if (text.value) return;
  if (!list.value.length) return;
  emit('update:modelValue', list.value.slice(0, -1));
}
</script>

<style scoped>
.rp-tags:active {
  border-color: var(--line-2);
}
</style>
