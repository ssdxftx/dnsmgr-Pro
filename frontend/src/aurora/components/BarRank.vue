<template>
  <div class="br">
    <div
      v-for="(it, i) in items"
      :key="it.label"
      v-row="clickable"
      class="br-row"
      :class="{ clickable }"
      :title="it.label"
      @click="clickable && emit('pick', it.label)"
    >
      <span class="br-rank">{{ String(i + 1).padStart(2, '0') }}</span>
      <span class="br-main">
        <span class="br-fill" :style="{ width: barW(it) }" />
        <span class="br-label" :class="{ mono }">{{ it.label }}</span>
      </span>
      <span class="br-val tnum">{{ fmtByUnit(it.value, unit) }}</span>
      <span class="br-pct tnum">{{ it.percent.toFixed(1) }}%</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { fmtByUnit } from '../analytics';

const props = withDefaults(
  defineProps<{
    items: { label: string; value: number; percent: number }[];
    unit?: 'bytes' | 'bps' | 'count' | 'percent';
    mono?: boolean;
    clickable?: boolean;
  }>(),
  { unit: 'bytes', mono: false, clickable: false },
);

const emit = defineEmits<{ pick: [label: string] }>();

const max = computed(() => Math.max(...props.items.map((i) => i.percent), 1));
function barW(it: { percent: number }) {
  return `${Math.max(6, (it.percent / max.value) * 100)}%`;
}
</script>

<style scoped>
.br {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.br-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 8px 0 6px;
  border-radius: 9px;
  position: relative;
  transition: background 0.15s var(--ease);
}
.br-row:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.br-row.clickable {
  cursor: pointer;
}
.br-row.clickable:hover .br-label {
  color: var(--text);
}
.br-row.clickable:hover .br-rank {
  color: var(--accent);
}
.br-rank {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 16px;
}
.br-main {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 26px;
  display: flex;
  align-items: center;
  border-radius: 6px;
}
.br-fill {
  position: absolute;
  left: -6px;
  top: 2px;
  bottom: 2px;
  border-radius: 5px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 16%, transparent), color-mix(in srgb, var(--accent) 4%, transparent));
  border-left: 1.5px solid color-mix(in srgb, var(--accent) 45%, transparent);
  transition: width 0.55s var(--ease);
  pointer-events: none;
}
.br-label {
  position: relative;
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding-left: 4px;
}
.br-label.mono {
  font-family: var(--font-mono);
  font-size: 10.5px;
}
.br-val {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text);
  flex: 0 0 auto;
}
.br-pct {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 42px;
  text-align: right;
}
</style>
