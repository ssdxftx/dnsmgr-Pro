<template>
  <div class="rp-conds">
    <div class="rp-editor__bar">
      <div class="seg">
        <button type="button" :class="{ on: mode === 'visual' }" @click="mode = 'visual'">可视化编辑</button>
        <button type="button" :class="{ on: mode === 'expr' }" @click="mode = 'expr'">表达式编辑</button>
      </div>
      <span class="rp-editor__hint">组内条件为「且」，组与组之间为「或」。</span>
    </div>

    <template v-if="mode === 'visual'">
      <div v-for="(grp, gi) in groups" :key="stableKey(grp, gi)" class="rp-cond-group">
        <div v-if="gi > 0" class="rp-or">或（OR）</div>
        <div class="rp-cond-group__head">
          <span>条件组 {{ gi + 1 }}</span>
          <span class="rp-spacer" />
          <button v-if="groups.length > 1" type="button" class="rp-linkbtn danger" @click="removeGroup(gi)">删除该组</button>
        </div>
        <div
          v-for="(it, ii) in grp.items"
          :key="stableKey(it, ii)"
          class="rp-cond"
          :class="{ 'rp-cond--with-name': needName(it.field) }"
        >
          <div class="rp-cond__cell">
            <PickCards
              :model-value="it.field"
              :options="fieldOptions"
              searchable
              show-code
              placeholder="匹配字段"
              @update:model-value="(v) => applyField(it, v)"
            />
          </div>
          <div class="rp-cond__cell">
            <PickCards
              :model-value="it.operator"
              :options="operatorOptionsOf(it.field)"
              searchable
              placeholder="运算符"
              @update:model-value="(v) => (it.operator = v)"
            />
          </div>
          <div v-if="needName(it.field)" class="rp-cond__cell">
            <input
              v-model="it.name"
              class="rp-input"
              :placeholder="namePlaceholder(it.field)"
            />
          </div>
          <div class="rp-cond__cell">
            <select
              v-if="isBoolField(it.field) && !isListOp(it.operator)"
              class="rp-select"
              :value="it.values[0] || ''"
              @change="it.values = [($event.target as HTMLSelectElement).value]"
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
            <TagInput
              v-else-if="!isSingle(it.operator)"
              :model-value="it.values"
              :suggestions="it.field === 'http.host' ? domains : []"
              placeholder="回车添加多个值"
              @update:model-value="(v) => (it.values = v)"
            />
            <input
              v-else
              class="rp-input"
              :value="it.values[0] || ''"
              :placeholder="valuePlaceholder(it.field)"
              @input="it.values = [($event.target as HTMLInputElement).value]"
            />
          </div>
          <div class="rp-cond__side">
            <button type="button" class="rp-xbtn" aria-label="删除该条件" @click="removeItem(gi, ii)">
              <CloseOutline />
            </button>
          </div>
        </div>
        <div class="rp-branch-add">
          <button type="button" class="rp-addbtn" style="flex: 1 1 auto" @click="addItem(gi)">+ 添加条件</button>
          <button type="button" class="rp-addbtn" style="flex: 1 1 auto" @click="addGroup">+ 添加「或」组</button>
        </div>
      </div>
      <div v-if="!groups.length" class="rp-array-empty">未添加条件，将匹配全部请求。</div>
    </template>

    <template v-else>
      <textarea
        v-model="exprText"
        class="rp-textarea rp-json"
        style="min-height: 110px"
        spellcheck="false"
        placeholder='例如：(http.host eq "www.example.com")'
        @input="onExprInput(($event.target as HTMLTextAreaElement).value)"
      />
      <div class="rp-editor__bar">
        <button type="button" class="rp-linkbtn" @click="toVisual">使用可视化编辑</button>
        <span v-if="parseFailed" class="rp-warn">当前表达式无法完全还原为可视化条件，已保留原始表达式。</span>
      </div>
    </template>

    <div class="rp-preview">
      <span class="rp-preview__l">表达式预览</span>
      <code>{{ built }}</code>
    </div>
  </div>
</template>

<script setup lang="ts">
/** ESA 可视化条件：字段 / 运算符 / 参数名 / 取值 → 官方表达式，双向转换，无法解析时保留原文。 */
import { computed, ref, watch } from 'vue';
import { CloseOutline } from '@vicons/ionicons5';
import {
  ESA_MATCH_FIELDS,
  ESA_OPERATORS,
  esaGateLabel,
  type EsaMatchField,
} from './esaRuleMeta';
import {
  buildEsaExpression,
  esaNeedName,
  esaSingleValue,
  newEsaCondItem,
  newEsaOrGroup,
  parseEsaExpression,
  type EsaCondItem,
  type EsaOrGroup,
} from './esaRuleExpr';
import { stableKey } from './stableKey';
import PickCards, { type PickCardOption } from './PickCards.vue';
import TagInput from './TagInput.vue';

const props = withDefaults(
  defineProps<{ modelValue?: string; domains?: string[] }>(),
  { modelValue: '', domains: () => [] },
);
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();

const mode = ref<'visual' | 'expr'>('visual');
const exprText = ref('');
const parseFailed = ref(false);
const groups = ref<EsaOrGroup[]>([]);

function initFrom(value: string) {
  exprText.value = value || '';
  if (!value || value === 'true') {
    groups.value = [newEsaOrGroup()];
    parseFailed.value = false;
    return;
  }
  const parsed = parseEsaExpression(value);
  if (parsed) {
    groups.value = parsed.length ? parsed : [];
    parseFailed.value = false;
  } else {
    groups.value = [];
    parseFailed.value = true;
    mode.value = 'expr';
  }
}
initFrom(props.modelValue || '');

watch(
  () => props.modelValue,
  (v) => {
    if ((v || '') !== built.value && (v || '') !== exprText.value) initFrom(v || '');
  },
);

const built = computed(() => (mode.value === 'expr' ? exprText.value : buildEsaExpression(groups.value)));
watch(built, (v) => emit('update:modelValue', v));

watch(mode, (m) => {
  if (m === 'expr') {
    exprText.value = buildEsaExpression(groups.value);
    return;
  }
  const parsed = parseEsaExpression(exprText.value);
  if (parsed) {
    groups.value = parsed.length ? parsed : [newEsaOrGroup()];
    parseFailed.value = false;
  } else {
    parseFailed.value = true;
    mode.value = 'expr';
  }
});

const fieldOptions = computed<PickCardOption[]>(() =>
  ESA_MATCH_FIELDS.map((f) => {
    const gate = esaGateLabel(f.gate, 'zh');
    return {
      value: f.value,
      label: f.label.zh,
      desc: (gate ? `【${gate}】` : '') + f.desc.zh,
    };
  }),
);

function operatorOptionsOf(fieldValue: string): PickCardOption[] {
  const field = ESA_MATCH_FIELDS.find((f) => f.value === fieldValue);
  const bool = field?.valueKind === 'bool';
  return ESA_OPERATORS.filter((o) => (bool ? ['eq', 'ne'].includes(o.value) : true)).map((o) => {
    const gate = esaGateLabel(o.gate, 'zh');
    return {
      value: o.value,
      label: o.label.zh,
      desc: (gate ? `【${gate}】` : '') + o.desc.zh,
    };
  });
}

function isListOp(op: string) {
  return ['in', 'not_in', 'in_list', 'not_in_list'].includes(op);
}
function isSingle(op: string) {
  return esaSingleValue(op);
}
function needName(field: string) {
  return esaNeedName(ESA_MATCH_FIELDS.find((f) => f.value === field));
}
function isBoolField(field: string) {
  return ESA_MATCH_FIELDS.find((f) => f.value === field)?.valueKind === 'bool';
}
function namePlaceholder(field: string) {
  if (field === 'http.cookie') return 'Cookie 名称';
  if (field === 'http.request.uri.args') return '查询参数名';
  return '请求头名称';
}
function valuePlaceholder(field: string) {
  const meta: EsaMatchField | undefined = ESA_MATCH_FIELDS.find((f) => f.value === field);
  switch (meta?.valueKind) {
    case 'ip':
      return '1.2.3.4 或 2001:db8::1';
    case 'country':
      return 'CN 或 US';
    case 'number':
      return '123';
    case 'regex':
      return '^/api/.*';
    default:
      return '输入取值';
  }
}

function applyField(it: EsaCondItem, field: string) {
  it.field = field;
  if (isBoolField(field) && !isListOp(it.operator)) {
    it.operator = 'eq';
    it.values = ['true'];
  }
  if (!needName(field)) it.name = '';
}
function addItem(gi: number) {
  groups.value[gi].items.push(newEsaCondItem());
}
function removeItem(gi: number, ii: number) {
  groups.value[gi].items.splice(ii, 1);
  if (!groups.value[gi].items.length) groups.value.splice(gi, 1);
}
function addGroup() {
  groups.value.push(newEsaOrGroup());
}
function removeGroup(gi: number) {
  groups.value.splice(gi, 1);
}
function onExprInput(v: string) {
  exprText.value = v;
}
function toVisual() {
  const parsed = parseEsaExpression(exprText.value);
  if (parsed) {
    groups.value = parsed;
    parseFailed.value = false;
    mode.value = 'visual';
  } else {
    parseFailed.value = true;
  }
}
</script>
