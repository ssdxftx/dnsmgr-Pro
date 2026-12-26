<template>
  <div class="rp-editor">
    <div class="rp-editor__bar">
      <div class="seg">
        <button type="button" :class="{ on: mode === 'visual' }" @click="mode = 'visual'">可视化编辑</button>
        <button type="button" :class="{ on: mode === 'json' }" @click="mode = 'json'">JSON 模式</button>
      </div>
      <span class="rp-editor__hint">
        {{ isEsa ? '条件与动作按阿里云 ESA 官方规则字段组织。' : '分支自上而下依次判定，命中第一个分支后不再继续匹配。' }}
      </span>
    </div>

    <template v-if="mode === 'visual'">
      <!-- 基本信息 -->
      <div class="rp-editor__card">
        <div class="rp-editor__head">
          <h4>规则基本信息</h4>
          <span v-if="isEsa && kindLabel" class="rp-chip">{{ kindLabel }}</span>
        </div>
        <div class="rp-editor__row">
          <div class="rp-field">
            <label class="rp-field__label"><span>规则名称</span><span class="rp-field__req">*</span></label>
            <div class="rp-field__body">
              <input v-model="form.ruleName" class="rp-input" placeholder="为这条规则起一个便于识别的名称" />
            </div>
          </div>
          <div class="rp-field">
            <label class="rp-field__label"><span>启用状态</span></label>
            <div class="rp-field__body">
              <div class="rp-field__row">
                <button
                  type="button"
                  class="rp-switch"
                  :class="{ on: form.enabled }"
                  role="switch"
                  :aria-checked="form.enabled"
                  aria-label="启用规则"
                  @click="form.enabled = !form.enabled"
                >
                  <i />
                </button>
                <span style="font-size: 12px">{{ form.enabled ? '启用' : '停用' }}</span>
              </div>
            </div>
          </div>

          <template v-if="isEsa">
            <div class="rp-field rp-field--wide">
              <label class="rp-field__label"><span>匹配条件</span></label>
              <div class="rp-field__body">
                <div class="seg">
                  <button type="button" :class="{ on: esaCondMode === 'all' }" @click="esaCondMode = 'all'">匹配全部请求</button>
                  <button type="button" :class="{ on: esaCondMode === 'custom' }" @click="esaCondMode = 'custom'">自定义条件</button>
                </div>
                <span v-if="esaCondMode === 'all'" class="rp-editor__hint">对站点内所有请求生效，写入表达式 true。</span>
                <EsaConditionBuilder
                  v-else
                  v-model="form.ruleExpr"
                  :domains="domains"
                />
              </div>
            </div>
            <div class="rp-field rp-field--wide">
              <label class="rp-field__label"><span>执行顺序</span></label>
              <div class="rp-field__body">
                <input
                  class="rp-input rp-seq"
                  type="number"
                  min="0"
                  placeholder="数值越小越优先执行"
                  :value="form.sequence ?? ''"
                  @input="form.sequence = ($event.target as HTMLInputElement).value === '' ? null : Number(($event.target as HTMLInputElement).value)"
                />
              </div>
            </div>
          </template>
        </div>
      </div>

      <!-- ESA：执行动作 -->
      <div v-if="isEsa" class="rp-editor__card">
        <div class="rp-editor__head">
          <h4>执行动作</h4>
          <span class="rp-editor__hint">开启需要的动作并填写配置；未开启的动作不会写入。</span>
        </div>
        <EsaActionConfig :kind="kind || ''" :schema="esaFields" v-model="form.data" />
      </div>

      <!-- EO：分支结构 -->
      <div v-else class="rp-editor__card">
        <div class="rp-editor__head">
          <h4>匹配条件与执行操作</h4>
          <span class="rp-editor__hint">IF / ELSE IF / ELSE 自上而下判定，组内条件为「且」，组间为「或」。</span>
        </div>
        <div class="rp-ladder">
          <section
            v-for="(br, bi) in form.eoBranches"
            :key="stableKey(br, bi)"
            class="rp-branch"
            :class="{ 'rp-branch--else': br.type === 'else' }"
          >
            <header class="rp-branch__head">
              <span class="rp-badge">{{ branchLabel(br, bi) }}</span>
              <div v-if="br.type !== 'else'" class="seg">
                <button type="button" :class="{ on: br.condMode === 'visual' }" @click="br.condMode = 'visual'">条件</button>
                <button type="button" :class="{ on: br.condMode === 'expr' }" @click="br.condMode = 'expr'">表达式</button>
              </div>
              <span v-if="br.type === 'else'" class="rp-editor__hint">以上条件都不命中时执行</span>
              <span class="rp-spacer" />
              <button v-if="bi > 0" type="button" class="rp-linkbtn danger" @click="form.eoBranches.splice(bi, 1)">删除分支</button>
            </header>

            <div class="rp-field">
              <label class="rp-field__label"><span>注释</span></label>
              <div class="rp-field__body">
                <input v-model="br.comment" class="rp-input" placeholder="说明这个分支要做什么（会随规则保存）" />
              </div>
            </div>

            <template v-if="br.type !== 'else'">
              <textarea
                v-if="br.condMode === 'expr'"
                v-model="br.condExpr"
                class="rp-textarea"
                rows="2"
                spellcheck="false"
                :placeholder="condExprHint"
              />
              <div v-else class="rp-conds">
                <template v-for="(grp, gi) in br.orGroups" :key="stableKey(grp, gi)">
                  <div v-if="gi > 0" class="rp-or">或（OR）</div>
                  <div class="rp-cond-group">
                    <div class="rp-cond-group__head">
                      <span v-if="br.orGroups.length > 1">条件组 {{ gi + 1 }} · 组内条件同时满足</span>
                      <span v-else>匹配条件 · 组内条件同时满足</span>
                      <span class="rp-spacer" />
                      <button type="button" class="rp-linkbtn" @click="addEoCondition(bi, gi)">+ 添加条件</button>
                      <button v-if="br.orGroups.length > 1" type="button" class="rp-linkbtn danger" @click="br.orGroups.splice(gi, 1)">删除组</button>
                    </div>
                    <div
                      v-for="(it, ii) in grp.items"
                      :key="stableKey(it, ii)"
                      class="rp-cond"
                      :class="{ 'rp-cond--with-name': needName(it.target) }"
                    >
                      <div class="rp-cond__cell">
                        <PickCards
                          :model-value="it.target"
                          :options="targetCardOptions"
                          searchable
                          placeholder="匹配类型"
                          @update:model-value="(v) => applyTarget(it, v)"
                        />
                      </div>
                      <div class="rp-cond__cell">
                        <PickCards
                          :model-value="it.operator"
                          :options="operatorOptionsOf(it.target)"
                          placeholder="运算符"
                          @update:model-value="(v) => (it.operator = v)"
                        />
                      </div>
                      <div v-if="needName(it.target)" class="rp-cond__cell">
                        <input v-model="it.name" class="rp-input" placeholder="参数名" />
                      </div>
                      <div class="rp-cond__cell">
                        <TagInput
                          v-if="needValues(it)"
                          v-model="it.values"
                          :suggestions="isHostChoice(it) ? domains : []"
                          placeholder="回车添加"
                        />
                        <span v-else class="rp-chip">无需取值</span>
                      </div>
                      <div class="rp-cond__side">
                        <button
                          v-if="ignoreCaseAble(it.target)"
                          type="button"
                          class="rp-aatoggle"
                          :class="{ on: it.ignoreCase }"
                          :title="`忽略大小写：${it.ignoreCase ? '已开启' : '未开启'}`"
                          :aria-pressed="!!it.ignoreCase"
                          @click="it.ignoreCase = !it.ignoreCase"
                        >
                          Aa
                        </button>
                        <button type="button" class="rp-xbtn" aria-label="删除该条件" @click="removeEoCondition(bi, gi, ii)">
                          <CloseOutline />
                        </button>
                      </div>
                    </div>
                  </div>
                </template>
                <button type="button" class="rp-addbtn" @click="addEoOrGroup(bi)">+ 添加「或」条件组</button>
              </div>
            </template>

            <div class="rp-conds">
              <div class="rp-cond-group__head"><span>执行操作</span></div>
              <div v-for="(a, ai) in br.actions" :key="stableKey(a, ai)" class="rp-action">
                <div class="rp-action__head">
                  <PickCards
                    :model-value="a.name"
                    :options="actionOptions"
                    searchable
                    show-code
                    placeholder="选择操作"
                    @update:model-value="(v) => applyActionName(a, v)"
                  />
                  <button type="button" class="rp-xbtn" aria-label="移除该操作" @click="br.actions.splice(ai, 1)">
                    <CloseOutline />
                  </button>
                </div>
                <div v-if="eoActionFields(a.name).length" class="rp-group">
                  <EoParamFields :fields="eoActionFields(a.name)" :model="a.params" />
                </div>
                <div v-else-if="a.name" class="rp-action__unlisted">
                  该操作未收录可视化表单（可能是云端新增或控制台创建的操作），参数会原样保留。
                </div>
              </div>
              <button type="button" class="rp-addbtn" @click="addEoAction(bi)">+ 添加操作</button>
            </div>
          </section>
        </div>
        <div class="rp-branch-add">
          <button type="button" class="rp-addbtn" :disabled="hasElse" @click="addEoBranch('elseif')">+ 添加 ELSE IF</button>
          <button type="button" class="rp-addbtn" :disabled="hasElse" @click="addEoBranch('else')">+ 添加 ELSE</button>
        </div>
        <div class="rp-editor__hint">ELSE 只允许存在一个且位于最后；它对应官方「全部请求」的兜底分支。</div>
      </div>
    </template>

    <!-- JSON 源码模式 -->
    <template v-else>
      <div class="rp-editor__card">
        <div class="rp-note">
          {{ isEsa
            ? 'JSON 模式直接编辑该规则类型的官方请求字段（不含 SiteId 与 Action，由系统自动补齐）。应用后会回填可视化表单。'
            : 'JSON 模式采用 EdgeOne 控制台规则导出格式（FormatVersion + Rules）；时间字段按当前单位展示，保存时仍按秒写入。' }}
        </div>
        <textarea v-model="jsonText" class="rp-textarea rp-json" rows="18" spellcheck="false" />
        <div class="rp-editor__bar">
          <span class="rp-spacer" />
          <button type="button" class="btn btn-sm" @click="syncFromJson">应用到可视化</button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/** 规则编辑器（Aurora v2 全新迭代）：逻辑与旧版完全一致，界面按官方控制台形态重新实现。 */
import { computed, reactive, ref, watch } from 'vue';
import { CloseOutline } from '@vicons/ionicons5';
import { toast } from '../toast';
import PickCards, { type PickCardOption } from './PickCards.vue';
import TagInput from './TagInput.vue';
import EoParamFields from './EoParamFields.vue';
import EsaConditionBuilder from './EsaConditionBuilder.vue';
import EsaActionConfig from './EsaActionConfig.vue';
import { stableKey } from './stableKey';
import { toEnabled } from './cdnSwitch';
import { EO_ACTION_GROUPS, EO_OPERATORS, EO_TARGETS, eoActionInfo } from './eoRuleMeta';
import { EO_ACTION_SCHEMAS, eoActionFields, eoParamKey, type EoField } from './eoRuleSchema';
import { pickTimeUnit, restoreSeconds, timeTransform } from './eoTime';
import { buildCondition, parseCondition, type EoCondItem, type EoOrGroup } from './eoRuleExpr';
import { esaKindMeta } from './esaRuleMeta';

const props = defineProps<{
  vendor: 'esa' | 'eo';
  kind?: string;
  schema?: any;
  initial?: any;
  domains?: string[];
}>();
const emit = defineEmits<{ (e: 'save', payload: Record<string, any>): void; (e: 'cancel'): void }>();

const isEsa = computed(() => props.vendor === 'esa');
const kindLabel = computed(() => {
  if (!isEsa.value) return '';
  return esaKindMeta(props.kind || '')?.label.zh || props.kind || '';
});
const domains = computed(() => props.domains || []);

const mode = ref<'visual' | 'json'>('visual');
const jsonText = ref('');

interface EoActionItem {
  name: string;
  params: Record<string, any>;
}
interface EoBranch {
  type: 'if' | 'elseif' | 'else';
  comment: string;
  condMode: 'visual' | 'expr';
  condExpr: string;
  orGroups: EoOrGroup[];
  actions: EoActionItem[];
}

function newCondItem(): EoCondItem {
  return { target: 'host', operator: 'equal', values: [], ignoreCase: false };
}
function newAction(): EoActionItem {
  return { name: '', params: {} };
}
function newBranch(type: EoBranch['type']): EoBranch {
  return {
    type,
    comment: '',
    condMode: 'visual',
    condExpr: '',
    orGroups: type === 'else' ? [] : [{ items: [newCondItem()] }],
    actions: [newAction()],
  };
}

const form = reactive<any>({
  ruleName: '',
  enabled: true,
  ruleExpr: '',
  sequence: null,
  data: {} as Record<string, any>,
  eoBranches: [newBranch('if')] as EoBranch[],
});
const esaCondMode = ref<'all' | 'custom'>('custom');

// ---------- ESA ----------
const esaFields = computed<any[]>(() => {
  if (!isEsa.value) return [];
  const s: any = props.schema;
  if (Array.isArray(s)) return s;
  if (Array.isArray(s?.fields)) return s.fields;
  return [];
});
const esaActionFields = computed(() => esaFields.value.filter((f) => f.group !== 'common'));

// ---------- EO 官方元数据 ----------
const targetCardOptions = computed<PickCardOption[]>(() =>
  EO_TARGETS.filter((x) => x.value !== 'all').map((x) => ({
    value: x.value,
    label: x.label.zh,
    desc: x.desc.zh,
  })),
);

const actionOptions = computed<PickCardOption[]>(() => {
  const groupLabel = new Map(EO_ACTION_GROUPS.map((g) => [g.key, g.label.zh]));
  return EO_ACTION_SCHEMAS.map((s) => {
    const info = eoActionInfo(s.name, 'zh');
    return {
      value: s.name,
      label: info.label,
      desc: s.desc.zh,
      group: groupLabel.get(s.group) || info.groupLabel,
    };
  });
});

function operatorOptionsOf(target: string): PickCardOption[] {
  const meta = EO_TARGETS.find((x) => x.value === target);
  const ops = meta?.existable ? EO_OPERATORS : EO_OPERATORS.filter((o) => o.value === 'equal' || o.value === 'notEquals' || o.value === 'matches');
  return ops.map((o) => ({ value: o.value, label: o.label.zh, desc: o.desc.zh }));
}
function needName(target: string) {
  return !!EO_TARGETS.find((x) => x.value === target)?.needName;
}
function ignoreCaseAble(target: string) {
  return !!EO_TARGETS.find((x) => x.value === target)?.ignoreCase;
}
function needValues(it: EoCondItem) {
  return it.operator !== 'exist' && it.operator !== 'notexist';
}
function isHostChoice(it: EoCondItem) {
  return it.target === 'host' && (it.operator === 'equal' || it.operator === 'notEquals');
}
function onTargetChange(it: EoCondItem) {
  const meta = EO_TARGETS.find((x) => x.value === it.target);
  if (!meta?.existable && (it.operator === 'exist' || it.operator === 'notexist')) it.operator = 'equal';
  if (!meta?.needName) it.name = undefined;
}
function applyTarget(it: EoCondItem, target: string) {
  it.target = target;
  onTargetChange(it);
}

// ---------- EO 分支 / 条件 / 操作 ----------
function branchLabel(br: EoBranch, idx: number): string {
  if (br.type === 'if') return `IF ${idx + 1}`;
  if (br.type === 'elseif') return `ELSE IF ${idx}`;
  return 'ELSE';
}
const hasElse = computed(() => (form.eoBranches as EoBranch[]).some((b) => b.type === 'else'));
function addEoBranch(type: 'elseif' | 'else') {
  const branches = form.eoBranches as EoBranch[];
  const last = branches[branches.length - 1];
  if (last?.type === 'else') return;
  branches.push(newBranch(type));
}
function addEoOrGroup(bi: number) {
  (form.eoBranches as EoBranch[])[bi].orGroups.push({ items: [newCondItem()] });
}
function addEoCondition(bi: number, gi: number) {
  (form.eoBranches as EoBranch[])[bi].orGroups[gi].items.push(newCondItem());
}
function removeEoCondition(bi: number, gi: number, ii: number) {
  const br = (form.eoBranches as EoBranch[])[bi];
  br.orGroups[gi].items.splice(ii, 1);
  if (!br.orGroups[gi].items.length) br.orGroups.splice(gi, 1);
}
function addEoAction(bi: number) {
  (form.eoBranches as EoBranch[])[bi].actions.push(newAction());
}
function ensureStructure(fields: EoField[], params: Record<string, any>) {
  for (const f of fields) {
    if (f.type === 'group') {
      if (!params[f.name] || typeof params[f.name] !== 'object' || Array.isArray(params[f.name])) params[f.name] = {};
      ensureStructure(f.fields || [], params[f.name]);
    } else if (f.type === 'list') {
      if (!Array.isArray(params[f.name])) params[f.name] = [];
      for (const item of params[f.name]) ensureStructure(f.itemFields || [], item);
    } else if (f.type === 'oneof') {
      const variants = f.variants || [];
      const key =
        variants.find((v) => params[v.key] && params[v.key].Switch === 'on')?.key ||
        variants.find((v) => params[v.key] && typeof params[v.key] === 'object')?.key ||
        variants[0]?.key;
      if (key) {
        if (!params[key] || typeof params[key] !== 'object') params[key] = {};
        if (params[key].Switch === undefined) params[key].Switch = 'on';
        ensureStructure(variants.find((v) => v.key === key)?.fields || [], params[key]);
      }
    } else if (f.type === 'number' && f.time) {
      if (!params.__units || typeof params.__units !== 'object') params.__units = {};
      if (!params.__units[f.name]) params.__units[f.name] = pickTimeUnit(params[f.name]);
    }
  }
}
function onActionChange(a: EoActionItem) {
  a.params = {};
  const fields = eoActionFields(a.name);
  for (const f of fields) if (f.type === 'switch' && a.params[f.name] === undefined) a.params[f.name] = 'on';
  ensureStructure(fields, a.params);
}
function applyActionName(a: EoActionItem, name: string) {
  a.name = name;
  onActionChange(a);
}

const EO_EXPR_SAMPLE = "${http.request.host} in ['example.com']";
const condExprHint = `官方规则语言表达式，例如：${EO_EXPR_SAMPLE}`;

// ---------- payload 组装 ----------
function buildEsaPayload(): Record<string, any> {
  const out: Record<string, any> = {};
  if (form.ruleName) out.RuleName = form.ruleName;
  out.RuleEnable = form.enabled ? 'on' : 'off';
  if (esaCondMode.value === 'all') out.Rule = 'true';
  else if (String(form.ruleExpr || '').trim()) out.Rule = String(form.ruleExpr).trim();
  if (form.sequence !== null && form.sequence !== undefined && form.sequence !== '') out.Sequence = Number(form.sequence);
  for (const f of esaActionFields.value) {
    const v = form.data[f.name];
    if (v === undefined || v === null || v === '') continue;
    out[f.name] = f.type === 'number' ? Number(v) : v;
  }
  return out;
}

function pruneParams(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (k.startsWith('__')) continue;
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      out[k] = v;
      continue;
    }
    if (typeof v === 'object') {
      const c = pruneParams(v);
      if (Object.keys(c).length) out[k] = c;
      continue;
    }
    out[k] = v;
  }
  return out;
}

function toEoAction(a: EoActionItem, display = false): Record<string, any> {
  const fields = eoActionFields(a.name);
  const params = display ? timeTransform(fields, a.params, 'toDisplay') : a.params;
  return { Name: a.name, [eoParamKey(a.name)]: pruneParams(params) };
}
function branchCondition(br: EoBranch): string {
  if (br.type === 'else') return '';
  if (br.condMode === 'expr') return String(br.condExpr || '').trim();
  return buildCondition(br.orGroups);
}
function branchActions(br: EoBranch, display = false): Record<string, any>[] {
  return br.actions.filter((a) => a.name).map((a) => toEoAction(a, display));
}
function buildEoRuleItem(display = false): Record<string, any> {
  const branches = form.eoBranches as EoBranch[];
  const first = branches[0] || newBranch('if');
  const root: Record<string, any> = {};
  const c0 = branchCondition(first);
  if (c0) root.Condition = c0;
  const a0 = branchActions(first, display);
  if (a0.length) root.Actions = a0;
  const subs = branches.slice(1).map((b) => {
    const br: Record<string, any> = {};
    const c = branchCondition(b);
    if (c) br.Condition = c;
    const acts = branchActions(b, display);
    if (acts.length) br.Actions = acts;
    return { Branches: [br], Description: b.comment ? [b.comment] : [] };
  });
  if (subs.length) root.SubRules = subs;
  return {
    RuleName: form.ruleName,
    Status: form.enabled ? 'enable' : 'disable',
    Branches: [root],
    Description: first.comment ? [first.comment] : [],
  };
}

function payload(): Record<string, any> {
  return isEsa.value ? buildEsaPayload() : buildEoRuleItem();
}

function syncFromJson() {
  try {
    const obj = JSON.parse(jsonText.value || '{}');
    loadFrom(obj, { fromJson: true });
  } catch {
    toast.error('JSON 解析失败，请检查格式后再应用');
  }
}

function parseEoActions(actions: any[]): EoActionItem[] {
  const list = Array.isArray(actions) ? actions : [];
  const parsed = list
    .map((a: any) => {
      const name = String(a?.Name || '');
      if (!name) return null;
      const key = eoParamKey(name);
      const params = a?.[key] && typeof a[key] === 'object' ? JSON.parse(JSON.stringify(a[key])) : {};
      ensureStructure(eoActionFields(name), params);
      return { name, params };
    })
    .filter(Boolean) as EoActionItem[];
  return parsed.length ? parsed : [newAction()];
}
function parseEoBranch(b: any, type: EoBranch['type'], comment = ''): EoBranch {
  const cond = b?.Condition ? String(b.Condition) : '';
  const parsed = cond ? parseCondition(cond) : [];
  const condMode: EoBranch['condMode'] = cond && parsed === null ? 'expr' : 'visual';
  return {
    type: cond ? type : 'else',
    comment,
    condMode,
    condExpr: cond,
    orGroups: condMode === 'visual' ? parsed || [] : [],
    actions: parseEoActions(b?.Actions),
  };
}
function descriptionText(desc: any): string {
  return Array.isArray(desc) && desc.length ? String(desc[0] ?? '') : '';
}

function loadFrom(raw: any, opts: { fromJson?: boolean } = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const item = Array.isArray(src.Rules) && src.Rules.length ? src.Rules[0] : src;
  form.ruleName = item.RuleName || src.RuleName || src.ruleName || '';
  const hasStatus = item.Status !== undefined || src.Status !== undefined || src.enabled !== undefined;
  if (hasStatus) form.enabled = toEnabled(item.Status ?? src.Status ?? src.enabled);
  else if (raw && raw.RuleEnable !== undefined) form.enabled = toEnabled(raw.RuleEnable);

  if (isEsa.value) {
    const expr = src.Rule ?? '';
    if (String(expr).trim() === '' || String(expr).trim() === 'true') {
      esaCondMode.value = 'all';
      form.ruleExpr = '';
    } else {
      esaCondMode.value = 'custom';
      form.ruleExpr = String(expr);
    }
    form.sequence = src.Sequence ?? null;
    const data: Record<string, any> = {};
    for (const f of esaActionFields.value) if (src[f.name] !== undefined) data[f.name] = src[f.name];
    form.data = data;
  } else {
    const prev = opts.fromJson ? (JSON.parse(JSON.stringify(form.eoBranches)) as EoBranch[]) : [];
    const list: EoBranch[] = [];
    const top = Array.isArray(item.Branches) ? item.Branches : [];
    top.forEach((b: any, i: number) => {
      list.push(parseEoBranch(b, i === 0 ? 'if' : 'elseif', i === 0 ? descriptionText(item.Description) : ''));
      for (const sub of b?.SubRules || []) {
        for (const sb of sub?.Branches || []) list.push(parseEoBranch(sb, 'elseif', descriptionText(sub?.Description)));
      }
    });
    form.eoBranches = list.length ? list : [newBranch('if')];
    if (opts.fromJson) {
      list.forEach((br, bi) => {
        const pb = prev[bi];
        br.actions.forEach((a, ai) => restoreSeconds(eoActionFields(a.name), a.params, pb?.actions?.[ai]?.params));
      });
    }
  }
  jsonText.value = JSON.stringify(jsonDocument(), null, 2);
}

function jsonDocument(): any {
  if (isEsa.value) return buildEsaPayload();
  const rule = buildEoRuleItem(true);
  delete rule.Status;
  return { FormatVersion: '1.0', Rules: [rule] };
}
function refreshJson() {
  jsonText.value = JSON.stringify(jsonDocument(), null, 2);
}

watch(mode, (m) => {
  if (m === 'json') refreshJson();
  else syncFromJson();
});
watch(
  () => props.initial,
  (v) => loadFrom(v || {}),
  { immediate: true, deep: false },
);
watch(
  () => esaActionFields.value.length,
  () => {
    if (props.initial) loadFrom(props.initial);
  },
);

/** 保存入口：JSON 模式下先把当前文本解析回模型，避免改了 JSON 却保存旧的可视化状态 */
function getPayload(): Record<string, any> {
  if (mode.value === 'json') {
    let obj: any;
    try {
      obj = JSON.parse(jsonText.value || '{}');
    } catch {
      throw new Error('JSON 解析失败，请检查格式后再保存');
    }
    loadFrom(obj, { fromJson: true });
  }
  return payload();
}

defineExpose({ getPayload });
</script>
