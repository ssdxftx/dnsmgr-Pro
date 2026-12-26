<template>
  <input
    v-if="field.type === 'string'"
    class="rp-input"
    :value="textValue"
    :placeholder="field.label || field.name"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
  />
  <input
    v-else-if="field.type === 'number'"
    class="rp-input"
    type="number"
    :min="field.min"
    :max="field.max"
    :value="textValue"
    @input="onNumber(($event.target as HTMLInputElement).value)"
  />
  <button
    v-else-if="field.type === 'switch'"
    type="button"
    class="rp-switch"
    :class="{ on: onValue }"
    role="switch"
    :aria-checked="onValue"
    @click="toggle"
  >
    <i />
  </button>
  <select
    v-else-if="field.type === 'enum'"
    class="rp-select"
    :value="textValue"
    @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
  >
    <option value="">请选择</option>
    <option v-for="c in field.choices || []" :key="c" :value="c">{{ c }}</option>
  </select>
  <textarea
    v-else-if="field.type === 'expression'"
    class="rp-textarea"
    rows="2"
    :placeholder="field.desc || field.label || field.name"
    :value="textValue"
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
  />
  <RuleArrayEditor
    v-else-if="field.type === 'array'"
    :fields="field.elementFields || []"
    :value="arrValue"
    @update:value="(v) => emit('update:modelValue', v)"
  />
  <input
    v-else
    class="rp-input"
    :value="textValue"
    :placeholder="field.label || field.name"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
  />
</template>

<script setup lang="ts">
/** ESA 字段控件：按后端官方 schema 的字段类型渲染，不硬编码业务字段。 */
import { computed } from 'vue';
import RuleArrayEditor from './RuleArrayEditor.vue';
import { toEnabled } from './cdnSwitch';

const props = defineProps<{ field: any; modelValue?: any }>();
const emit = defineEmits<{ (e: 'update:modelValue', v: any): void }>();

const textValue = computed(() => (props.modelValue === undefined || props.modelValue === null ? '' : String(props.modelValue)));
const arrValue = computed(() => (Array.isArray(props.modelValue) ? props.modelValue : []));
const onValue = computed(() => toEnabled(props.modelValue));

function onNumber(raw: string) {
  if (raw === '') {
    emit('update:modelValue', null);
    return;
  }
  const n = Number(raw);
  if (Number.isFinite(n)) emit('update:modelValue', n);
}
function toggle() {
  const choices: string[] = Array.isArray(props.field.choices) && props.field.choices.length >= 2 ? props.field.choices : ['on', 'off'];
  emit('update:modelValue', toEnabled(props.modelValue) ? choices[1] : choices[0]);
}
</script>
