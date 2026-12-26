<template>
  <div class="rp-esa-act">
    <article
      v-for="a in actions"
      :key="a.key"
      class="rp-esa-act__card"
      :class="{ on: isOn(a) }"
    >
      <header class="rp-esa-act__head">
        <div style="min-width: 0">
          <div class="rp-esa-act__title">{{ a.label.zh }}</div>
          <div class="rp-esa-act__desc">{{ a.desc.zh }}</div>
        </div>
        <button
          v-if="a.toggleField"
          type="button"
          class="rp-switch"
          :class="{ on: isOn(a) }"
          role="switch"
          :aria-checked="isOn(a)"
          :aria-label="a.label.zh"
          @click="setOn(a, !isOn(a))"
        >
          <i />
        </button>
        <span v-else class="rp-chip">始终生效</span>
      </header>
      <div v-if="isOn(a)" class="rp-esa-act__body">
        <div v-for="f in fieldsOf(a)" :key="f.name" class="rp-field">
          <label class="rp-field__label">
            <span>{{ fieldLabel(a, f) }}</span>
            <span v-if="f.required" class="rp-field__req">*</span>
            <i v-if="f.desc" class="rp-field__desc" :title="f.desc">?</i>
          </label>
          <div class="rp-field__body">
            <RuleFieldControl :field="f" :model-value="model[f.name]" @update:model-value="(v) => setField(f.name, v)" />
          </div>
        </div>
        <div v-if="!fieldsOf(a).length" class="rp-editor__hint">该动作没有可配置字段。</div>
      </div>
    </article>
    <div v-if="!actions.length" class="rp-array-empty">该规则类型暂无可配置动作。</div>
  </div>
</template>

<script setup lang="ts">
/** ESA 执行动作配置：按官方控制台分组展示动作卡片，开启后填写该动作对应的官方字段。 */
import { computed } from 'vue';
import RuleFieldControl from './RuleFieldControl.vue';
import { ESA_RULE_KIND_META, type EsaActionMeta } from './esaRuleMeta';

const props = defineProps<{
  kind: string;
  schema: any[];
  modelValue: Record<string, any>;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: Record<string, any>): void }>();

const model = computed(() => props.modelValue || {});
const meta = computed(() => ESA_RULE_KIND_META.find((k) => k.kind === props.kind));
const actions = computed<EsaActionMeta[]>(() => meta.value?.actions || []);
const fieldMap = computed<Record<string, any>>(() => {
  const map: Record<string, any> = {};
  for (const f of props.schema || []) map[f.name] = f;
  return map;
});

function fieldsOf(a: EsaActionMeta) {
  // toggleField 已由卡片头部开关承载，字段区不再重复渲染同一个开关
  return a.fields
    .filter((n) => n !== a.toggleField)
    .map((n) => fieldMap.value[n])
    .filter(Boolean);
}
/** 字段名与动作标题重复时给开关加「开启」前缀，保留语义又不与卡片标题原样重复。 */
function fieldLabel(a: EsaActionMeta, f: any): string {
  const label = String(f.label || f.name).trim();
  if (f.type === 'switch' && label === a.label.zh.trim()) return `开启 ${label}`;
  return label;
}
function isOn(a: EsaActionMeta) {
  if (!a.toggleField) return true;
  return model.value[a.toggleField] === 'on';
}
function setOn(a: EsaActionMeta, v: boolean) {
  if (!a.toggleField) return;
  const next = { ...model.value, [a.toggleField]: v ? 'on' : 'off' };
  if (v) {
    for (const f of fieldsOf(a)) {
      if (next[f.name] === undefined || next[f.name] === null || next[f.name] === '') {
        if (f.type === 'switch') next[f.name] = 'off';
        else if (f.type === 'enum' && Array.isArray(f.choices) && f.choices.length) next[f.name] = f.choices[0];
        else if (f.type === 'array') next[f.name] = [];
      }
    }
  }
  emit('update:modelValue', next);
}
function setField(name: string, v: any) {
  emit('update:modelValue', { ...model.value, [name]: v });
}
</script>
