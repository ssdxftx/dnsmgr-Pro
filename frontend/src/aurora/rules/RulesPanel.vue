<template>
  <div class="rp-wrap">
    <!-- 顶部说明与操作 -->
    <div class="rp-top">
      <div class="rp-top__main">
        <h3 class="rp-top__title">
          <ExtensionPuzzleOutline />
          规则引擎
          <span class="rp-chip">{{ vendorLabel }}</span>
        </h3>
        <p class="rp-top__desc">{{ topDesc }}</p>
      </div>
      <div class="rp-top__acts">
        <AButton size="sm" :loading="loading" @click="load({ manual: true })"><RefreshOutline />刷新规则</AButton>
        <AButton size="sm" variant="primary" :disabled="loading || !schemaReady" @click="openCreate"><AddOutline />新建规则</AButton>
      </div>
    </div>

    <!-- 不支持的服务商 -->
    <div v-if="!vendor" class="rp-note rp-note--warn">
      <WarningOutline />
      <span>当前站点所属服务商暂不支持在控制台内配置规则引擎，请前往服务商控制台操作。</span>
    </div>

    <template v-else>
      <!-- ESA：官方分类与规则类型 -->
      <template v-if="vendor === 'esa'">
        <div class="rp-editor__card">
          <div class="rp-editor__head">
            <h4>规则类型</h4>
            <span class="rp-editor__hint">按阿里云 ESA 官方规则分类组织，选择类型后查看并编辑对应规则。</span>
          </div>
          <div class="rp-cats" role="tablist" aria-label="规则分类">
            <button
              v-for="c in ESA_RULE_CATEGORIES"
              :key="c.key"
              type="button"
              class="rp-cat"
              :class="{ on: esaCategory === c.key }"
              role="tab"
              :aria-selected="esaCategory === c.key"
              :disabled="loading"
              @click="onCategory(c.key)"
            >
              {{ c.label.zh }}
            </button>
          </div>
          <div class="rp-kind-grid" :class="kindGridClass(kindsOfCategory.length)">
            <button
              v-for="k in kindsOfCategory"
              :key="k.kind"
              type="button"
              class="rp-kind"
              :class="{ on: ruleKind === k.kind }"
              :disabled="loading"
              @click="selectKind(k.kind)"
            >
              <span class="rp-kind__title">{{ k.label.zh }}</span>
              <span class="rp-kind__desc">{{ k.desc.zh }}</span>
              <code class="rp-kind__code">{{ k.kind }}</code>
            </button>
          </div>
        </div>
      </template>

      <!-- 列表 -->
      <div class="rp-editor__card">
        <div class="rp-editor__head">
          <h4 v-if="vendor === 'esa'">{{ currentKindLabel }}</h4>
          <h4 v-else>规则列表</h4>
          <span v-if="!firstLoading" class="rp-chip">{{ total }} 条</span>
          <span style="flex: 1 1 auto" />
          <span v-if="vendor === 'eo'" class="rp-editor__hint">与腾讯云 EdgeOne 控制台规则引擎保持同一套 L7 规则结构。</span>
        </div>

        <!-- 首次加载镜像骨架 -->
        <div v-if="firstLoading" class="rp-mirror" aria-busy="true" aria-label="正在加载规则">
          <div v-for="n in 4" :key="n" class="rp-mirror__row">
            <div class="rp-field__row">
              <span class="sk-b rp-m-name" />
              <span class="sk-b rp-m-chip" />
            </div>
            <span class="sk-b rp-m-line" />
            <div class="rp-field__row">
              <span class="sk-b rp-m-btn" />
              <span class="sk-b rp-m-btn" />
            </div>
          </div>
        </div>

        <!-- 首次失败 -->
        <div v-else-if="loadError && !hasLoaded" class="rp-note rp-note--warn">
          <WarningOutline />
          <div style="min-width: 0; display: flex; flex-direction: column; gap: 8px">
            <span>规则加载失败：{{ loadError }}</span>
            <div>
              <AButton size="sm" :loading="loading" @click="load({ manual: true })">重新加载</AButton>
            </div>
          </div>
        </div>

        <!-- 空态 -->
        <div v-else-if="!rows.length" class="rp-note">
          <LayersOutline />
          <span>{{ emptyText }}</span>
        </div>

        <template v-else>
          <div class="rp-list">
            <article v-for="row in rows" :key="rowKey(row)" class="rp-item">
              <div class="rp-item__head">
                <span class="rp-item__name" :title="rowName(row)">{{ rowName(row) }}</span>
                <span class="rp-chip" :class="ruleEnabled(row) ? 'ok' : 'off'">{{ ruleEnabled(row) ? '已启用' : '已停用' }}</span>
                <span v-if="vendor === 'esa'" class="rp-chip">{{ currentKindLabel }}</span>
                <span v-else class="rp-chip">分支 {{ eoBranchCount(row) }}</span>
                <span v-if="rowPriority(row) !== null" class="rp-chip">优先级 {{ rowPriority(row) }}</span>
              </div>
              <div v-if="vendor === 'esa'" class="rp-item__line">
                <b>匹配条件：</b><code>{{ rowExpr(row) }}</code>
              </div>
              <div v-else class="rp-item__line">
                <b>匹配条件：</b>{{ eoCondSummary(row) }}
              </div>
              <div class="rp-item__meta">
                <span v-if="vendor === 'esa'">动作字段：{{ esaActionSummary(row) }}</span>
                <span v-else>执行操作：{{ eoActionSummary(row) }}</span>
              </div>
              <div v-if="rowComment(row)" class="rp-item__line">{{ rowComment(row) }}</div>
              <div class="rp-item__acts">
                <AButton size="sm" @click="openEdit(row)">编辑</AButton>
                <AButton
                  size="sm"
                  :loading="toggleBusy === rowKey(row)"
                  :disabled="!!toggleBusy"
                  @click="toggleRule(row)"
                >
                  {{ ruleEnabled(row) ? '停用' : '启用' }}
                </AButton>
                <AButton size="sm" variant="danger" :disabled="!!toggleBusy" @click="askDelete(row)">删除</AButton>
              </div>
            </article>
          </div>

          <div v-if="total > pageSize" class="rp-pager">
            <span>第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 条</span>
            <AButton size="sm" :disabled="loading || page <= 1" @click="goPage(page - 1)">上一页</AButton>
            <AButton size="sm" :disabled="loading || page >= totalPages" @click="goPage(page + 1)">下一页</AButton>
          </div>
        </template>
      </div>
    </template>

    <!-- EO 新建方式选择 -->
    <AppModal
      v-if="createOpen"
      title="新建规则"
      subtitle="选择从官方预制规则、常用场景模板开始，或从空白规则开始配置。"
      :icon="AddOutline"
      size="lg"
      @close="createOpen = false"
    >
      <div class="rp-create-grid">
        <button type="button" class="rp-create-card" @click="chooseSource('official')">
          <span class="rp-create-card__ico"><SparklesOutline /></span>
          <span class="rp-create-card__title">官方预制规则</span>
          <span class="rp-create-card__desc">EdgeOne 控制台预设模板，包含常用站点加速、音视频点播与 WordPress 等整套配置。</span>
          <span class="rp-create-card__meta">{{ EO_PRESET_RULES.length }} 套模板</span>
        </button>
        <button type="button" class="rp-create-card" @click="chooseSource('project')">
          <span class="rp-create-card__ico"><LayersOutline /></span>
          <span class="rp-create-card__title">常用场景模板</span>
          <span class="rp-create-card__desc">按常见业务场景整理的规则模板，选中后仍可在编辑器中继续调整。</span>
          <span class="rp-create-card__meta">{{ EO_RULE_TEMPLATES.length }} 套模板</span>
        </button>
        <button type="button" class="rp-create-card" @click="chooseSource('blank')">
          <span class="rp-create-card__ico"><AddCircleOutline /></span>
          <span class="rp-create-card__title">空白规则</span>
          <span class="rp-create-card__desc">从 IF 分支开始，自行配置匹配条件、执行操作与分支顺序。</span>
          <span class="rp-create-card__meta">从零配置</span>
        </button>
      </div>
    </AppModal>

    <!-- EO 模板选择 -->
    <AppModal
      v-if="templateOpen"
      :title="pickerSource === 'official' ? '官方预制规则' : '常用场景模板'"
      :subtitle="pickerSource === 'official' ? '预制规则已清空站点域名匹配值，选中后请填写你自己的加速域名。' : '模板只提供常用配置骨架，具体条件与参数可在编辑器中修改。'"
      :icon="pickerSource === 'official' ? SparklesOutline : LayersOutline"
      size="xl"
      @close="templateOpen = false"
    >
      <div class="rp-tpl-grid">
        <button v-for="tpl in templateItems" :key="tpl.id" type="button" class="rp-tpl-card" @click="pickTemplate(tpl.id)">
          <code class="rp-tpl-tag">{{ tpl.id }}</code>
          <span class="rp-tpl-title">{{ tpl.label.zh }}</span>
          <span class="rp-tpl-desc">{{ tpl.desc.zh }}</span>
        </button>
      </div>
    </AppModal>

    <!-- ESA 新建规则：选择规则类型 -->
    <AppModal
      v-if="kindOpen"
      title="新建规则 · 选择规则类型"
      subtitle="规则类型按阿里云 ESA 官方分类组织，每张卡片写明该类型的作用。"
      :icon="AddOutline"
      size="xl"
      :busy="!!pickingKind"
      @close="kindOpen = false"
    >
      <div class="rp-field">
        <div class="rp-field__body">
          <input v-model="kindKw" class="rp-input" placeholder="搜索规则类型（名称或代码）" />
        </div>
      </div>
      <div v-for="cat in kindSections" :key="cat.key" class="rp-kind-sec">
        <div class="rp-kind-sec__head">
          <b>{{ cat.label.zh }}</b>
          <span>{{ cat.desc.zh }}</span>
        </div>
        <div class="rp-kind-grid" :class="kindGridClass(cat.kinds.length)">
          <button
            v-for="k in cat.kinds"
            :key="k.kind"
            type="button"
            class="rp-kind"
            :disabled="!!pickingKind"
            @click="pickEsaKind(k.kind)"
          >
            <span class="rp-kind__title">{{ k.label.zh }}</span>
            <span class="rp-kind__desc">{{ k.desc.zh }}</span>
            <code class="rp-kind__code">{{ k.kind }}</code>
          </button>
        </div>
      </div>
      <div v-if="!kindSections.length" class="rp-array-empty">没有匹配的规则类型</div>
    </AppModal>

    <!-- 规则编辑 -->
    <AppModal
      v-if="editorOpen"
      :title="editorEditingId ? '编辑规则' : '新建规则'"
      :subtitle="editorSubtitle"
      :icon="ExtensionPuzzleOutline"
      size="xl"
      :busy="saving"
      :mask-closable="false"
      @close="closeEditor"
    >
      <RuleEditor
        v-if="editorOpen"
        ref="editorRef"
        :vendor="editorVendor"
        :kind="editorKind"
        :schema="editorSchema"
        :initial="editorInitial"
        :domains="domains"
      />
      <template #foot>
        <span class="left">{{ editorHint }}</span>
        <AButton :disabled="saving" @click="closeEditor">取消</AButton>
        <AButton variant="primary" :loading="saving" :disabled="saving" @click="submitRule">保存规则</AButton>
      </template>
    </AppModal>

    <ConfirmDialog
      v-if="pendingDelete"
      danger
      title="删除规则"
      :message="`确认删除规则「${rowName(pendingDelete)}」？删除后该规则将立即在云端失效，且无法恢复。`"
      confirm-text="删除规则"
      hint="云端规则会同步移除"
      :busy="deleting"
      @close="pendingDelete = null"
      @confirm="deleteRule"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * 站点工作台「规则引擎」页签（Aurora v2 全新迭代）。
 * 逻辑与升级前的规则引擎保持一致：
 *   · 腾讯云 EdgeOne：L7 规则（IF / ELSE IF / ELSE 分支、官方匹配类型与操作参数表单）
 *   · 阿里云 ESA：官方分类 + 规则类型 + 条件表达式 + 动作卡片
 * 底层沿用原有后端接口 /api/cdn/accounts/:aid/rules 与 /rule-configs。
 */
import { computed, onMounted, ref, watch } from 'vue';
import {
  AddCircleOutline,
  AddOutline,
  ExtensionPuzzleOutline,
  LayersOutline,
  RefreshOutline,
  SparklesOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import AppModal from '../components/AppModal.vue';
import AButton from '../components/AButton.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import RuleEditor from './RuleEditor.vue';
import { api } from '../../api';
import { toast } from '../toast';
import { ruleEnabled } from './cdnSwitch';
import { EO_PRESET_RULES } from './eoPresetRules';
import { EO_RULE_TEMPLATES } from './eoRuleTemplates';
import { eoActionInfo } from './eoRuleMeta';
import {
  ESA_RULE_CATEGORIES,
  ESA_RULE_KIND_META,
  esaKindsOfCategory,
  esaKindMeta,
} from './esaRuleMeta';
import './rules.css';

const props = defineProps<{
  aid: number;
  zoneId: string;
  route: string;
  domains: string[];
}>();

const vendor = computed<'esa' | 'eo' | ''>(() => {
  if (props.route === 'aliyun_esa') return 'esa';
  if (props.route === 'tencent_edgeone') return 'eo';
  return '';
});
const vendorLabel = computed(() => (vendor.value === 'esa' ? '阿里云 ESA' : vendor.value === 'eo' ? '腾讯云 EdgeOne' : '暂不支持'));
const topDesc = computed(() =>
  vendor.value === 'esa'
    ? '按阿里云 ESA 官方规则类型配置 HTTPS、重定向、缓存、回源、压缩与网络优化等规则，保存后直接下发到当前站点。'
    : vendor.value === 'eo'
      ? '按腾讯云 EdgeOne 官方 L7 规则结构配置站点规则，支持 IF / ELSE IF / ELSE 分支与官方操作参数。'
      : '当前服务商没有可用的规则引擎接口。',
);

/* ---------------- 列表状态 ---------------- */
const rules = ref<any[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 20;
const loading = ref(false);
const hasLoaded = ref(false);
const loadError = ref('');
let loadSeq = 0;

const rows = computed(() => rules.value);
const firstLoading = computed(() => loading.value && !hasLoaded.value);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));
const emptyText = computed(() =>
  vendor.value === 'esa'
    ? `当前类型（${currentKindLabel.value}）下还没有规则，点击右上角「新建规则」添加第一条。`
    : '当前站点还没有规则，点击右上角「新建规则」从官方预制规则或空白规则开始。',
);

/* ---------------- ESA 规则类型与字段 schema ---------------- */
const ESA_KINDS = ESA_RULE_KIND_META.map((k) => k.kind);
const esaCategory = ref('https');
const ruleKind = ref(ESA_KINDS[0] || 'RedirectRule');
const ruleSchema = ref<any>(null);
const schemaReady = ref(false);
const schemaCache = new Map<string, any>();

const currentKindLabel = computed(() => esaKindMeta(ruleKind.value)?.label.zh || ruleKind.value);
/** 类型网格只有 1–2 张卡时收缩列数，避免右侧空出一整列像缺卡。 */
function kindGridClass(n: number): string {
  if (n === 1) return 'rp-kind-grid--one';
  if (n === 2) return 'rp-kind-grid--two';
  return '';
}
const kindsOfCategory = computed(() => esaKindsOfCategory(esaCategory.value));

async function fetchSchema(kind: string): Promise<any> {
  if (schemaCache.has(kind)) {
    if (kind === ruleKind.value) ruleSchema.value = schemaCache.get(kind);
    return schemaCache.get(kind);
  }
  const res = await api<any>('GET', `/cdn/accounts/${props.aid}/rule-schema`, { kind, zoneId: props.zoneId });
  if (res?.code !== 0) throw new Error(res?.msg || '规则字段加载失败');
  schemaCache.set(kind, res.data);
  if (kind === ruleKind.value) ruleSchema.value = res.data;
  return res.data;
}

async function load(opts: { manual?: boolean } = {}): Promise<void> {
  if (!vendor.value) return;
  const seq = ++loadSeq;
  loading.value = true;
  try {
    if (vendor.value === 'esa') {
      await fetchSchema(ruleKind.value);
      if (seq !== loadSeq) return;
      const res = await api<any>('GET', `/cdn/accounts/${props.aid}/rule-configs`, {
        zoneId: props.zoneId,
        kind: ruleKind.value,
        page: page.value,
        size: pageSize,
      });
      if (seq !== loadSeq) return;
      if (res?.code !== 0) throw new Error(res?.msg || '规则加载失败');
      rules.value = Array.isArray(res.data?.list) ? res.data.list : [];
      total.value = Number(res.data?.total ?? rules.value.length);
      schemaReady.value = true;
    } else {
      const res = await api<any>('GET', `/cdn/accounts/${props.aid}/rules`, {
        zoneId: props.zoneId,
        page: page.value,
        size: pageSize,
      });
      if (seq !== loadSeq) return;
      if (res?.code !== 0) throw new Error(res?.msg || '规则加载失败');
      if (Array.isArray(res.data)) {
        rules.value = res.data;
        total.value = res.data.length;
      } else {
        rules.value = Array.isArray(res.data?.list) ? res.data.list : [];
        total.value = Number(res.data?.total ?? rules.value.length);
      }
      schemaReady.value = true;
    }
    loadError.value = '';
    hasLoaded.value = true;
  } catch (e: any) {
    if (seq !== loadSeq) return;
    const msg = e?.message || '规则加载失败';
    loadError.value = msg;
    if (hasLoaded.value) toast.error(opts.manual ? '刷新失败，当前显示的是上一次的规则' : msg);
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

async function selectKind(kind: string): Promise<void> {
  if (loading.value) return;
  ruleKind.value = kind;
  page.value = 1;
  rules.value = [];
  total.value = 0;
  schemaReady.value = false;
  await load();
}

function onCategory(key: string): void {
  if (loading.value || esaCategory.value === key) return;
  esaCategory.value = key;
  const first = esaKindsOfCategory(key)[0];
  if (first) void selectKind(first.kind);
}

async function goPage(p: number): Promise<void> {
  if (loading.value) return;
  const target = Math.min(Math.max(1, p), totalPages.value);
  if (target === page.value) return;
  page.value = target;
  await load();
}

/* ---------------- 行工具 ---------------- */
function rowKey(row: any): string {
  return String(row?.ruleId || row?.configId || row?.ruleName || '');
}
function rowName(row: any): string {
  return String(row?.ruleName || row?.RuleName || '未命名规则');
}
function rowPriority(row: any): number | null {
  const p = row?.priority ?? row?.RulePriority;
  return p === undefined || p === null ? null : Number(p);
}
function rowExpr(row: any): string {
  const raw = Array.isArray(row?.rules) && row.rules.length ? row.rules[0] : row;
  const expr = raw?.Rule;
  return expr ? String(expr) : 'true';
}
function rowComment(row: any): string {
  if (vendor.value === 'esa') return '';
  const d = row?.description;
  return Array.isArray(d) && d.length ? String(d[0] || '') : '';
}
function eoBranches(row: any): any[] {
  const branches = Array.isArray(row?.branches) ? row.branches : [];
  const root = branches[0] || {};
  const list: any[] = [];
  if (root && (root.Condition || (root.Actions && root.Actions.length))) list.push(root);
  for (const sub of root.SubRules || []) {
    for (const b of sub?.Branches || []) list.push({ ...b, __comment: Array.isArray(sub.Description) ? sub.Description[0] : '' });
  }
  return list;
}
function eoBranchCount(row: any): number {
  return Math.max(1, eoBranches(row).length);
}
function eoCondSummary(row: any): string {
  const conds = eoBranches(row)
    .map((b) => String(b.Condition || '').trim())
    .filter(Boolean);
  return conds.length ? conds.join('；') : '匹配站点内全部请求';
}
function eoActionSummary(row: any): string {
  const names: string[] = [];
  for (const b of eoBranches(row)) {
    for (const a of b.Actions || []) {
      const name = String(a?.Name || '');
      if (name) names.push(eoActionInfo(name, 'zh').label);
    }
  }
  return names.length ? [...new Set(names)].join('、') : '未配置操作';
}
function esaActionSummary(row: any): string {
  const raw = Array.isArray(row?.rules) && row.rules.length ? row.rules[0] : row;
  const meta = esaKindMeta(ruleKind.value);
  if (!meta) return '—';
  const used = meta.actions
    .filter((a) => a.fields.some((f) => raw?.[f] !== undefined && raw?.[f] !== null && raw?.[f] !== ''))
    .map((a) => a.label.zh);
  return used.length ? used.join('、') : '未配置动作';
}

/* ---------------- 新建 / 编辑 ---------------- */
const createOpen = ref(false);
const templateOpen = ref(false);
const pickerSource = ref<'official' | 'project'>('official');
const kindOpen = ref(false);
const kindKw = ref('');
const pickingKind = ref('');

const templateItems = computed(() => (pickerSource.value === 'official' ? EO_PRESET_RULES : EO_RULE_TEMPLATES));
const kindSections = computed(() => {
  const kw = kindKw.value.trim().toLowerCase();
  return ESA_RULE_CATEGORIES.map((c) => {
    const list = esaKindsOfCategory(c.key).filter((k) => {
      if (!kw) return true;
      return [k.kind, k.label.zh, k.label.en, k.desc.zh, k.desc.en].join(' ').toLowerCase().includes(kw);
    });
    return { key: c.key, label: c.label, desc: c.desc, kinds: list };
  }).filter((c) => c.kinds.length);
});

const editorOpen = ref(false);
const editorKind = ref('');
const editorInitial = ref<any>(null);
const editorSchema = ref<any>(null);
const editorEditingId = ref('');
const saving = ref(false);
const editorRef = ref<any>(null);
const editorVendor = computed<'esa' | 'eo'>(() => (vendor.value === 'esa' ? 'esa' : 'eo'));
const editorSubtitle = computed(() => {
  if (vendor.value === 'esa') return `${currentKindLabel.value} · ${editorEditingId.value ? '修改后立即生效' : '保存后立即生效'}`;
  return editorEditingId.value ? '修改后保存，云端规则立即更新。' : '配置完成后保存，云端规则立即生效。';
});
const editorHint = computed(() =>
  vendor.value === 'esa' ? '同名规则会被覆盖更新' : '保存后会记录到审计日志',
);

function openCreate(): void {
  if (vendor.value === 'esa') {
    kindKw.value = '';
    kindOpen.value = true;
  } else if (vendor.value === 'eo') {
    createOpen.value = true;
  }
}
function chooseSource(source: 'official' | 'project' | 'blank'): void {
  createOpen.value = false;
  if (source === 'blank') {
    openEditor(null);
    return;
  }
  pickerSource.value = source;
  templateOpen.value = true;
}
function pickTemplate(id: string): void {
  templateOpen.value = false;
  const preset = templateItems.value.find((x) => x.id === id);
  if (!preset) return;
  editorKind.value = '';
  editorEditingId.value = '';
  editorSchema.value = null;
  editorInitial.value = preset.build('zh');
  editorOpen.value = true;
}
async function pickEsaKind(kind: string): Promise<void> {
  if (pickingKind.value) return;
  pickingKind.value = kind;
  try {
    await fetchSchema(kind);
    const meta = esaKindMeta(kind);
    if (meta) esaCategory.value = meta.category;
    ruleKind.value = kind;
    page.value = 1;
    kindOpen.value = false;
    openEditor(null, kind);
    void load();
  } catch (e: any) {
    toast.error(e?.message || '规则字段加载失败');
  } finally {
    pickingKind.value = '';
  }
}

function openEditor(row: any | null, kind = ruleKind.value): void {
  editorKind.value = kind;
  editorEditingId.value = row ? String(row.ruleId || row.configId || '') : '';
  editorSchema.value = vendor.value === 'esa' ? schemaCache.get(kind) || ruleSchema.value : null;
  if (row) {
    if (vendor.value === 'esa') {
      editorInitial.value = Array.isArray(row.rules) && row.rules.length ? row.rules[0] : row;
    } else {
      editorInitial.value = {
        RuleName: row.ruleName,
        Status: row.status || (ruleEnabled(row) ? 'enable' : 'disable'),
        Branches: row.branches || [],
        Description: row.description || [],
      };
    }
  } else {
    editorInitial.value = vendor.value === 'esa' ? { RuleEnable: 'on' } : { Status: 'enable', Branches: [] };
  }
  editorOpen.value = true;
}
function openEdit(row: any): void {
  if (vendor.value === 'esa' && !schemaCache.has(ruleKind.value)) {
    toast.error('规则字段尚未加载，请刷新后重试');
    return;
  }
  openEditor(row, ruleKind.value);
}
function closeEditor(): void {
  if (saving.value) return;
  editorOpen.value = false;
}

async function submitRule(): Promise<void> {
  if (saving.value) return;
  const payload = editorRef.value?.getPayload?.() || {};
  const name = String(payload.RuleName || '').trim();
  if (!name) {
    toast.warn('请填写规则名称');
    return;
  }
  if (vendor.value === 'esa' && Array.isArray(editorSchema.value?.fields)) {
    const missing = editorSchema.value.fields
      .filter((f: any) => f.required && f.group !== 'common')
      .filter((f: any) => payload[f.name] === undefined || payload[f.name] === null || payload[f.name] === '')
      .map((f: any) => f.label || f.name);
    if (missing.length) {
      toast.warn(`请填写必填项：${missing.join('、')}`);
      return;
    }
  }
  saving.value = true;
  try {
    let res: any;
    if (vendor.value === 'esa') {
      res = await api('POST', `/cdn/accounts/${props.aid}/rule-configs`, {
        zoneId: props.zoneId,
        kind: editorKind.value,
        params: payload,
      });
    } else if (editorEditingId.value) {
      res = await api('PUT', `/cdn/accounts/${props.aid}/rules/${encodeURIComponent(editorEditingId.value)}`, {
        zoneId: props.zoneId,
        ruleName: name,
        status: payload.Status,
        enabled: payload.Status === 'enable',
        branches: payload.Branches,
        description: payload.Description,
      });
    } else {
      res = await api('POST', `/cdn/accounts/${props.aid}/rules`, {
        zoneId: props.zoneId,
        ruleName: name,
        status: payload.Status,
        enabled: payload.Status === 'enable',
        branches: payload.Branches,
        description: payload.Description,
      });
    }
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    toast.ok(res.msg || '规则已保存');
    editorOpen.value = false;
    await load();
  } catch (e: any) {
    toast.error(e?.message || '保存失败');
  } finally {
    saving.value = false;
  }
}

/* ---------------- 启停 / 删除 ---------------- */
const toggleBusy = ref('');
async function toggleRule(row: any): Promise<void> {
  const key = rowKey(row);
  if (toggleBusy.value) return;
  toggleBusy.value = key;
  const next = !ruleEnabled(row);
  try {
    let res: any;
    if (vendor.value === 'esa') {
      const base = Array.isArray(row.rules) && row.rules.length ? { ...row.rules[0] } : {};
      res = await api('POST', `/cdn/accounts/${props.aid}/rule-configs`, {
        zoneId: props.zoneId,
        kind: ruleKind.value,
        params: { ...base, RuleName: rowName(row), RuleEnable: next ? 'on' : 'off' },
      });
    } else {
      res = await api('PUT', `/cdn/accounts/${props.aid}/rules/${encodeURIComponent(String(row.ruleId))}`, {
        zoneId: props.zoneId,
        ruleName: row.ruleName,
        status: next ? 'enable' : 'disable',
        enabled: next,
        branches: row.branches || [],
        description: row.description || [],
      });
    }
    if (res?.code !== 0) throw new Error(res?.msg || '切换状态失败');
    toast.ok(next ? '规则已启用' : '规则已停用');
    await load();
  } catch (e: any) {
    toast.error(e?.message || '切换状态失败');
  } finally {
    toggleBusy.value = '';
  }
}

const pendingDelete = ref<any>(null);
const deleting = ref(false);
function askDelete(row: any): void {
  pendingDelete.value = row;
}
async function deleteRule(): Promise<void> {
  if (!pendingDelete.value || deleting.value) return;
  const row = pendingDelete.value;
  deleting.value = true;
  try {
    const res: any =
      vendor.value === 'esa'
        ? await api('DELETE', `/cdn/accounts/${props.aid}/rule-configs/${encodeURIComponent(String(row.configId))}`, {
            zoneId: props.zoneId,
            kind: ruleKind.value,
          })
        : await api('DELETE', `/cdn/accounts/${props.aid}/rules`, {
            zoneId: props.zoneId,
            ruleIds: [String(row.ruleId)],
          });
    if (res?.code !== 0) throw new Error(res?.msg || '删除失败');
    toast.ok(res.msg || '规则已删除');
    pendingDelete.value = null;
    if (rows.value.length === 1 && page.value > 1) page.value--;
    await load();
  } catch (e: any) {
    toast.error(e?.message || '删除失败');
  } finally {
    deleting.value = false;
  }
}

onMounted(() => {
  if (vendor.value === 'esa') {
    const meta = esaKindMeta(ruleKind.value);
    if (meta) esaCategory.value = meta.category;
  }
  void load();
});

watch(
  () => [props.aid, props.zoneId],
  () => {
    schemaCache.clear();
    ruleSchema.value = null;
    schemaReady.value = false;
    hasLoaded.value = false;
    rules.value = [];
    total.value = 0;
    page.value = 1;
    void load();
  },
);
</script>
