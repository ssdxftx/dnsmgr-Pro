<template>
  <div class="sf" :class="{ 'sf-narrow': narrow }">
    <div
      v-for="f in visible"
      :key="f.key"
      class="sf-field"
      :class="[`sf-span-${f.span || 1}`, `sf-t-${f.type}`, { 'is-error': errors[f.key], 'is-disabled': f.disabled }]"
    >
      <label :for="`sf-${f.key}`">
        <span>{{ f.label }}<i v-if="f.required" class="req">*</i></span>
      </label>

      <!-- 只读 -->
      <div v-if="f.type === 'static'" class="sf-static" :class="{ mono: f.mono }">{{ f.text || '—' }}</div>

      <!-- 多行文本 -->
      <textarea
        v-else-if="f.type === 'textarea'"
        :id="`sf-${f.key}`"
        :value="read(f.key)"
        :rows="f.rows || 4"
        :placeholder="f.placeholder"
        :disabled="f.disabled"
        spellcheck="false"
        @input="set(f.key, ($event.target as HTMLTextAreaElement).value)"
      />

      <!-- 分段选择 -->
      <div v-else-if="f.type === 'seg'" class="sf-seg">
        <button
          v-for="o in f.options || []"
          :key="String(o.value)"
          type="button"
          :class="{ on: same(read(f.key), o.value) }"
          :disabled="f.disabled"
          @click="set(f.key, o.value)"
        >
          {{ o.label }}
        </button>
      </div>

      <!-- 单选 -->
      <div v-else-if="f.type === 'radio'" class="sf-radio">
        <label
          v-for="o in f.options || []"
          :key="String(o.value)"
          :class="{ on: same(read(f.key), o.value), dis: f.disabled }"
        >
          <input
            type="radio"
            :name="`sf-${f.key}`"
            :checked="same(read(f.key), o.value)"
            :disabled="f.disabled"
            @change="set(f.key, o.value)"
          />
          <span>{{ o.label }}</span>
          <em v-if="o.note">{{ o.note }}</em>
        </label>
      </div>

      <!-- 多选 -->
      <div v-else-if="f.type === 'checks'" class="sf-checks">
        <label v-for="o in f.options || []" :key="String(o.value)" :class="{ on: checked(f.key, o.value), dis: f.disabled }">
          <input
            type="checkbox"
            :checked="checked(f.key, o.value)"
            :disabled="f.disabled"
            @change="toggle(f.key, o.value, ($event.target as HTMLInputElement).checked)"
          />
          <span>{{ o.label }}</span>
        </label>
      </div>

      <!-- 开关 -->
      <div v-else-if="f.type === 'switch'" class="sf-switch">
        <button
          type="button"
          class="switch"
          :class="{ on: !!read(f.key) }"
          :disabled="f.disabled"
          @click="set(f.key, !read(f.key))"
        />
        <span>{{ read(f.key) ? '启用' : '暂停' }}</span>
      </div>

      <!-- 下拉 -->
      <div v-else-if="f.type === 'select'" class="sf-control">
        <select
          :id="`sf-${f.key}`"
          :value="read(f.key) ?? ''"
          :disabled="f.disabled"
          @change="set(f.key, castSelect(f, ($event.target as HTMLSelectElement).value))"
        >
          <option v-if="f.placeholder" value="">{{ f.placeholder }}</option>
          <option v-for="o in f.options || []" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
        </select>
        <ChevronDownOutline class="sf-caret" />
      </div>

      <!-- 数字 -->
      <div v-else-if="f.type === 'number'" class="sf-control">
        <input
          :id="`sf-${f.key}`"
          :value="read(f.key)"
          type="number"
          inputmode="numeric"
          :min="f.min"
          :max="f.max"
          :step="f.step || 1"
          :placeholder="f.placeholder"
          :disabled="f.disabled"
          @input="setNumber(f, ($event.target as HTMLInputElement).value)"
        />
        <em v-if="f.suffix" class="sf-unit">{{ f.suffix }}</em>
      </div>

      <!-- 时刻：用文本输入，避免浏览器按系统语言渲染成 12 小时制 -->
      <div v-else-if="f.type === 'time'" class="sf-control">
        <input
          :id="`sf-${f.key}`"
          :value="read(f.key)"
          type="text"
          inputmode="numeric"
          maxlength="5"
          placeholder="HH:mm"
          :disabled="f.disabled"
          @input="set(f.key, normalizeTime(($event.target as HTMLInputElement).value))"
        />
        <TimeOutline class="sf-caret" />
      </div>

      <!-- 日期 / 日期时间 -->
      <div v-else-if="f.type === 'date' || f.type === 'datetime'" class="sf-control">
        <input
          :id="`sf-${f.key}`"
          :value="read(f.key)"
          :type="f.type === 'datetime' ? 'datetime-local' : 'date'"
          :placeholder="f.placeholder"
          :disabled="f.disabled"
          @input="set(f.key, ($event.target as HTMLInputElement).value)"
        />
      </div>

      <!-- 文本 / 密码 -->
      <div v-else class="sf-control" :class="{ 'sf-has-eye': f.type === 'password' }">
        <input
          :id="`sf-${f.key}`"
          :value="read(f.key)"
          :type="f.type === 'password' && !shown[f.key] ? 'password' : 'text'"
          :placeholder="f.placeholder"
          :disabled="f.disabled"
          autocomplete="off"
          @input="set(f.key, ($event.target as HTMLInputElement).value)"
        />
        <button
          v-if="f.type === 'password'"
          type="button"
          class="sf-eye"
          :title="shown[f.key] ? '隐藏' : '显示'"
          :aria-label="shown[f.key] ? '隐藏' : '显示'"
          @click="shown[f.key] = !shown[f.key]"
        >
          <EyeOffOutline v-if="shown[f.key]" />
          <EyeOutline v-else />
        </button>
      </div>

      <p v-if="errors[f.key]" class="sf-err">{{ errors[f.key] }}</p>
      <p v-else-if="f.hint" class="sf-hint">{{ f.hint }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue';
import { ChevronDownOutline, EyeOffOutline, EyeOutline, TimeOutline } from '@vicons/ionicons5';
import { normalizeTime, showField, type SchemaField } from '../form';

/** 密码字段的明文开关：填长密钥时能核对一眼，不至于粘错一位还不知道 */
const shown = reactive<Record<string, boolean>>({});

const props = withDefaults(
  defineProps<{
    schema: SchemaField[];
    model: Record<string, any>;
    errors?: Record<string, string>;
    narrow?: boolean;
  }>(),
  { errors: () => ({}), narrow: false },
);

const visible = computed(() => props.schema.filter((f) => showField(f, props.model)));

/** 支持 cfg.xxx 这类路径，让嵌套结构也能用同一套 schema */
function read(key: string): any {
  if (!key.includes('.')) return props.model[key];
  let cur: any = props.model;
  for (const part of key.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

function set(key: string, v: any) {
  if (!key.includes('.')) {
    props.model[key] = v;
    return;
  }
  const parts = key.split('.');
  const last = parts.pop()!;
  let cur: any = props.model;
  for (const part of parts) {
    if (typeof cur[part] !== 'object' || cur[part] === null) cur[part] = {};
    cur = cur[part];
  }
  cur[last] = v;
}

function same(a: any, b: any) {
  return String(a ?? '') === String(b ?? '');
}

function setNumber(f: SchemaField, raw: string) {
  if (raw === '') {
    set(f.key, '');
    return;
  }
  const n = Number(raw);
  set(f.key, Number.isFinite(n) ? n : '');
}

function castSelect(f: SchemaField, v: string) {
  const hit = (f.options || []).find((o) => String(o.value) === v);
  return hit ? hit.value : v;
}

function checked(key: string, v: any) {
  const cur = read(key);
  return Array.isArray(cur) && cur.map(String).includes(String(v));
}

function toggle(key: string, v: any, on: boolean) {
  const cur: any[] = Array.isArray(read(key)) ? [...read(key)] : [];
  const idx = cur.findIndex((x) => String(x) === String(v));
  if (on && idx < 0) cur.push(v);
  if (!on && idx >= 0) cur.splice(idx, 1);
  set(key, cur);
}
</script>

<style scoped>
.sf {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 13px 14px;
}
.sf-narrow {
  grid-template-columns: 1fr;
}

.sf-field {
  min-width: 0;
}
.sf-span-2 {
  grid-column: 1 / -1;
}

.sf-field > label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 6px;
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.4;
}
.sf-field > label .req {
  color: var(--danger);
  font-style: normal;
  margin-left: 2px;
}
.sf-field > label em {
  margin-left: auto;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
}

.sf-control {
  position: relative;
  display: flex;
  align-items: center;
  height: 36px;
  padding: 0 11px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface-2);
  transition: border-color var(--dur-1, 140ms) var(--ease, ease), box-shadow var(--dur-1, 140ms) var(--ease, ease);
}
.sf-control:focus-within {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
.sf-control input,
.sf-control select {
  flex: 1;
  min-width: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
  appearance: none;
}
.sf-control input::placeholder {
  color: var(--text-4);
}
.sf-control select {
  cursor: pointer;
  padding-right: 18px;
}
.sf-control select option {
  background: var(--surface);
  color: var(--text);
}
.sf-has-eye {
  padding-right: 34px;
}
.sf-eye {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
}
.sf-eye:hover {
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.sf-eye svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.sf-unit {
  flex: 0 0 auto;
  margin-left: 6px;
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
}
.sf-caret {
  position: absolute;
  right: 9px;
  width: 13px;
  height: 13px;
  color: var(--text-4);
  pointer-events: none;
}

.sf-field textarea {
  display: block;
  width: 100%;
  padding: 9px 11px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.7;
  outline: none;
  resize: vertical;
}
.sf-field textarea:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
.sf-field textarea::placeholder {
  color: var(--text-4);
}

.sf-static {
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 0 11px;
  border: 1px dashed var(--line);
  border-radius: 9px;
  font-size: 12px;
  color: var(--text-3);
  word-break: break-all;
}
.sf-static.mono {
  font-family: var(--font-mono);
  font-size: 11.5px;
}

/* 分段 */
.sf-seg {
  display: flex;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface-2);
}
.sf-seg button {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-3);
  font-family: inherit;
  font-size: 11.5px;
  cursor: pointer;
  transition:
    transform var(--press-dur, 110ms) var(--press-ease, cubic-bezier(0.2, 0.7, 0.3, 1)),
    color var(--dur-1, 140ms) var(--ease, ease),
    background-color var(--dur-1, 140ms) var(--ease, ease);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sf-seg button:hover:not(:disabled) {
  color: var(--text);
}
.sf-seg button.on {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent);
}
.sf-seg button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

/* 单选 */
.sf-radio {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.sf-radio label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 11px;
  border: 1px solid var(--line);
  border-radius: 8px;
  font-size: 11.5px;
  color: var(--text-3);
  cursor: pointer;
  transition: all var(--dur-1, 140ms) var(--ease, ease);
}
.sf-radio input {
  display: none;
}
.sf-radio label:hover {
  border-color: color-mix(in srgb, var(--text) 22%, transparent);
  color: var(--text);
}
.sf-radio label.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--text);
}
.sf-radio label.dis {
  opacity: 0.5;
  cursor: not-allowed;
}
.sf-radio em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}

/* 多选 */
.sf-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.sf-checks label {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 7px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
  cursor: pointer;
  transition: all var(--dur-1, 140ms) var(--ease, ease);
  user-select: none;
}
.sf-checks label:hover {
  color: var(--text-2);
  border-color: color-mix(in srgb, var(--text) 20%, transparent);
}
.sf-checks label.on {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
}
.sf-checks input {
  display: none;
}
.sf-checks label.dis {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 开关：标签与控件放在同一行，避免多占一行高度 */
.sf-t-switch {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.sf-t-switch > label {
  margin-bottom: 0;
  flex: 0 0 auto;
}
.sf-t-switch .sf-hint,
.sf-t-switch .sf-err {
  flex: 1 0 100%;
  margin: 0;
}
.sf-switch {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 36px;
}
.sf-switch span {
  font-size: 11.5px;
  color: var(--text-2);
}
.sf-switch em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
}

.sf-hint,
.sf-err {
  margin: 5px 0 0;
  font-size: 10.5px;
  line-height: 1.55;
}
.sf-hint {
  color: var(--text-4);
}
.sf-err {
  color: var(--danger);
  animation: a-fade-up var(--dur-2, 220ms) var(--ease, ease) both;
}
.sf-field.is-error .sf-control,
.sf-field.is-error textarea {
  border-color: color-mix(in srgb, var(--danger) 55%, transparent);
}

@container (max-width: 560px) {
  .sf {
    grid-template-columns: 1fr;
  }
  .sf-span-2 {
    grid-column: auto;
  }
}
</style>
