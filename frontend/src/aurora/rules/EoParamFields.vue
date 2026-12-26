<template>
  <div class="rp-fields" :class="{ 'rp-fields--stack': stacked }">
    <div
      v-for="f in visibleFields"
      :key="f.name"
      class="rp-field"
      :class="{ 'rp-field--wide': f.type === 'group' || f.type === 'list' || f.type === 'oneof' }"
    >
      <label class="rp-field__label">
        <span>{{ f.label.zh }}</span>
        <i v-if="f.desc" class="rp-field__desc" :title="f.desc.zh">?</i>
      </label>
      <div class="rp-field__body">
        <!-- 互斥分支（如缓存行为：遵循源站 / 自定义时间 / 不缓存） -->
        <template v-if="f.type === 'oneof'">
          <select class="rp-select" :value="activeKey(f)" @change="setVariant(f, ($event.target as HTMLSelectElement).value)">
            <option v-for="v in f.variants || []" :key="v.key" :value="v.key">{{ v.label.zh }}</option>
          </select>
          <div v-if="activeVariant(f)" class="rp-group">
            <EoParamFields
              :fields="activeVariant(f)?.fields || []"
              :model="ensureObj(activeKey(f))"
              :stacked="stacked"
            />
          </div>
        </template>

        <!-- 分组：嵌套对象 -->
        <div v-else-if="f.type === 'group'" class="rp-group">
          <EoParamFields :fields="f.fields || []" :model="ensureGroup(f.name)" :stacked="stacked" />
        </div>

        <!-- 列表：对象数组 -->
        <template v-else-if="f.type === 'list'">
          <div v-for="(item, i) in listOf(f.name)" :key="i" class="rp-list-item">
            <div class="rp-list-item__head">
              <span class="rp-num">{{ i + 1 }}</span>
              <span style="flex: 1 1 auto" />
              <button type="button" class="rp-linkbtn danger" @click="removeItem(f.name, i)">移除</button>
            </div>
            <EoParamFields :fields="f.itemFields || []" :model="item" :stacked="stacked" />
          </div>
          <button type="button" class="rp-addbtn" @click="addItem(f)">+ 添加项</button>
        </template>

        <!-- 开关 -->
        <button
          v-else-if="f.type === 'switch'"
          type="button"
          class="rp-switch"
          :class="{ on: model[f.name] === onValue(f) }"
          role="switch"
          :aria-checked="model[f.name] === onValue(f)"
          @click="model[f.name] = model[f.name] === onValue(f) ? offValue(f) : onValue(f)"
        >
          <i />
        </button>

        <!-- 下拉选择 -->
        <select
          v-else-if="f.type === 'select'"
          class="rp-select"
          :value="model[f.name] === undefined || model[f.name] === null ? '' : String(model[f.name])"
          @change="setVal(f.name, ($event.target as HTMLSelectElement).value || null)"
        >
          <option value="">请选择</option>
          <option v-for="o in f.options || []" :key="o.value" :value="o.value">{{ o.label.zh }}</option>
        </select>

        <!-- 时间（自动换算秒） -->
        <EoTimeField
          v-else-if="f.type === 'number' && f.time"
          :value="numOrNull(model[f.name])"
          :unit="unitOf(f)"
          :min="f.min"
          :max="f.max"
          @update:value="(v) => setVal(f.name, v)"
          @update:unit="(u) => setUnit(f.name, u)"
        />

        <!-- 数字 -->
        <input
          v-else-if="f.type === 'number'"
          class="rp-input"
          type="number"
          :min="f.min"
          :max="f.max"
          :value="model[f.name] === undefined || model[f.name] === null ? '' : model[f.name]"
          @input="onNum(f.name, ($event.target as HTMLInputElement).value)"
        />

        <!-- 多值标签 -->
        <TagInput
          v-else-if="f.type === 'tags'"
          :model-value="arrOf(f.name)"
          @update:model-value="(v) => setVal(f.name, v)"
        />

        <!-- 普通文本 -->
        <input
          v-else
          class="rp-input"
          :value="strOf(f.name)"
          :placeholder="f.placeholder?.zh || ''"
          @input="setVal(f.name, ($event.target as HTMLInputElement).value)"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/** EO 动作参数表单：字段与官方 SDK 的 RuleEngineAction.<Name>Parameters 一一对应。 */
import { computed } from 'vue';
import type { EoField } from './eoRuleSchema';
import { pickTimeUnit, type TimeUnit } from './eoTime';
import EoTimeField from './EoTimeField.vue';
import TagInput from './TagInput.vue';

const props = withDefaults(
  defineProps<{
    fields: EoField[];
    model: Record<string, any>;
    stacked?: boolean;
  }>(),
  { stacked: false },
);

const visibleFields = computed(() => props.fields.filter((f) => !f.showIf || f.showIf(props.model)));

function onValue(f: EoField): string {
  return f.options?.find((o) => o.value === 'on')?.value || 'on';
}
function offValue(f: EoField): string {
  return f.options?.find((o) => o.value === 'off')?.value || 'off';
}
function setVal(name: string, v: any) {
  if (v === undefined || v === null || v === '') delete props.model[name];
  else props.model[name] = v;
}
function onNum(name: string, raw: string) {
  if (raw === '') {
    delete props.model[name];
    return;
  }
  const n = Number(raw);
  if (Number.isFinite(n)) props.model[name] = n;
}
function strOf(name: string): string {
  const v = props.model[name];
  return v === undefined || v === null ? '' : String(v);
}
function arrOf(name: string): string[] {
  const v = props.model[name];
  return Array.isArray(v) ? v : [];
}
function numOrNull(v: any): number | null {
  const n = Number(v);
  return Number.isFinite(n) && v !== '' && v !== null && v !== undefined ? n : null;
}
function unitOf(f: EoField): TimeUnit {
  return props.model.__units?.[f.name] || pickTimeUnit(numOrNull(props.model[f.name]));
}
function setUnit(name: string, u: TimeUnit) {
  if (!props.model.__units || typeof props.model.__units !== 'object') props.model.__units = {};
  props.model.__units[name] = u;
}
function ensureGroup(name: string): Record<string, any> {
  if (!props.model[name] || typeof props.model[name] !== 'object' || Array.isArray(props.model[name])) props.model[name] = {};
  return props.model[name];
}
function ensureObj(name: string): Record<string, any> {
  return ensureGroup(name);
}
function activeKey(f: EoField): string {
  const variants = f.variants || [];
  const on = variants.find((v) => props.model[v.key] && props.model[v.key].Switch === 'on');
  if (on) return on.key;
  const present = variants.find((v) => props.model[v.key] && typeof props.model[v.key] === 'object');
  if (present) return present.key;
  return variants[0]?.key || '';
}
function activeVariant(f: EoField) {
  const key = activeKey(f);
  return (f.variants || []).find((v) => v.key === key);
}
function setVariant(f: EoField, key: string) {
  for (const v of f.variants || []) {
    if (v.key === key) ensureObj(v.key).Switch = 'on';
    else if (props.model[v.key] && typeof props.model[v.key] === 'object') props.model[v.key].Switch = 'off';
  }
}
function listOf(name: string): Record<string, any>[] {
  if (!Array.isArray(props.model[name])) props.model[name] = [];
  return props.model[name];
}
function addItem(f: EoField) {
  const arr = listOf(f.name);
  arr.push(f.newItem ? f.newItem() : {});
}
function removeItem(name: string, index: number) {
  const arr = listOf(name);
  arr.splice(index, 1);
}
</script>
