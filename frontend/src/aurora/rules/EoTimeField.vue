<template>
  <div class="rp-time">
    <input
      class="rp-input"
      type="number"
      :min="displayMin"
      :max="displayMax"
      :placeholder="placeholder"
      :value="displayValue"
      @input="onInput(($event.target as HTMLInputElement).value)"
    />
    <select class="rp-select" :value="unit" aria-label="时间单位" @change="onUnit(($event.target as HTMLSelectElement).value as TimeUnit)">
      <option v-for="u in TIME_UNITS" :key="u.value" :value="u.value">{{ u.label.zh }}</option>
    </select>
  </div>
</template>

<script setup lang="ts">
/** 时间字段：数据始终按秒存储，界面按所选单位（秒/分钟/小时/天/月）展示。 */
import { computed } from 'vue';
import { TIME_UNITS, timeFactor, toDisplayValue, type TimeUnit } from './eoTime';

const props = defineProps<{
  value?: number | null;
  unit: TimeUnit;
  min?: number;
  max?: number;
  placeholder?: string;
}>();
const emit = defineEmits<{
  (e: 'update:value', v: number | null): void;
  (e: 'update:unit', u: TimeUnit): void;
}>();

const factor = computed(() => timeFactor(props.unit));
const displayValue = computed(() => {
  const v = props.value;
  if (v === null || v === undefined) return '';
  return toDisplayValue(v, props.unit);
});
const displayMin = computed(() => (props.min === undefined ? undefined : props.min / factor.value));
const displayMax = computed(() => (props.max === undefined ? undefined : props.max / factor.value));

function onInput(raw: string) {
  if (raw === '') {
    emit('update:value', null);
    return;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return;
  emit('update:value', Math.round(n * factor.value));
}
function onUnit(u: TimeUnit) {
  emit('update:unit', u);
}
</script>
