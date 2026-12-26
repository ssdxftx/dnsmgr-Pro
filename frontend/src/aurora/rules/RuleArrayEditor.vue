<template>
  <div class="rp-field__body">
    <div v-if="!rows.length" class="rp-array-empty">暂无条目，点击下方「添加条目」新增</div>
    <div v-for="(row, idx) in rows" :key="stableKey(row, idx)" class="rp-array-row">
      <span class="rp-num">{{ idx + 1 }}</span>
      <template v-for="f in fields" :key="f.name">
        <select
          v-if="f.type === 'enum'"
          class="rp-select"
          :value="row[f.name] ?? ''"
          :aria-label="f.name"
          @change="setCell(idx, f.name, ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="c in f.choices || []" :key="c" :value="c">{{ optLabel(c) }}</option>
        </select>
        <button
          v-else-if="f.type === 'switch'"
          type="button"
          class="rp-switch"
          :class="{ on: toEnabled(row[f.name]) }"
          role="switch"
          :aria-checked="toEnabled(row[f.name])"
          @click="setCell(idx, f.name, toEnabled(row[f.name]) ? (f.choices?.[1] ?? 'off') : (f.choices?.[0] ?? 'on'))"
        >
          <i />
        </button>
        <input
          v-else
          class="rp-input"
          :value="row[f.name] === undefined || row[f.name] === null ? '' : String(row[f.name])"
          :placeholder="f.label || f.name"
          @input="setCell(idx, f.name, ($event.target as HTMLInputElement).value)"
        />
      </template>
      <button type="button" class="rp-xbtn" aria-label="移除该条目" @click="removeRow(idx)">
        <CloseOutline />
      </button>
    </div>
    <button type="button" class="rp-addbtn" @click="addRow">+ 添加条目</button>
  </div>
</template>

<script setup lang="ts">
/** ESA 对象数组编辑（如请求头增删改条目）。 */
import { computed } from 'vue';
import { CloseOutline } from '@vicons/ionicons5';
import { stableKey } from './stableKey';
import { toEnabled } from './cdnSwitch';

const props = defineProps<{ fields: any[]; value?: any[] }>();
const emit = defineEmits<{ (e: 'update:value', v: any[]): void }>();
const rows = computed(() => (Array.isArray(props.value) ? props.value : []));

function optLabel(v: string) {
  if (v === 'add') return '新增';
  if (v === 'modify') return '修改';
  if (v === 'del') return '删除';
  return v;
}
function setCell(idx: number, key: string, v: any) {
  const row = rows.value[idx];
  if (!row) return;
  row[key] = v;
  emit('update:value', [...rows.value]);
}
function addRow() {
  const row: Record<string, any> = {};
  for (const f of props.fields) {
    if (f.type === 'enum' && Array.isArray(f.choices) && f.choices.length) row[f.name] = f.choices[0];
    else if (f.type === 'switch') row[f.name] = f.choices?.[0] ?? 'on';
    else row[f.name] = '';
  }
  emit('update:value', [...rows.value, row]);
}
function removeRow(idx: number) {
  emit('update:value', rows.value.filter((_, i) => i !== idx));
}
</script>
