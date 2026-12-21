<template>
  <section class="view is-active" data-view="record-copy">
    <button type="button" class="backlink" @click="goBack">
      <ArrowBackOutline />{{ domainName || '解析记录' }}
    </button>

    <div class="page-head" style="margin-bottom: 14px">
      <div>
        <div class="eyebrow"><i />域名解析 / 记录复制</div>
        <h1>复制解析记录</h1>
        <p>把记录搬到另一个域名。目标域名已有的同名记录会先标出来，跳过还是替换由你决定，提交前能看到会写进去几条。</p>
      </div>
      <div class="page-actions">
        <span v-if="domainName" class="chip dns">{{ domainName }}</span>
        <AButton @click="goBack"><ListOutline />返回工作台</AButton>
      </div>
    </div>

    <!-- 源 → 目标 -->
    <div class="card cp-flow">
      <div class="cp-node">
        <div v-if="domain" class="cp-ava" :style="{ background: provider.color }">{{ provider.initial }}</div>
        <div v-else class="cp-ava sk-b cp-m-ava" />
        <div class="cp-meta">
          <span class="l">源域名</span>
          <template v-if="sourceLoading && !sourceLoaded">
            <span class="sk-b cp-m-line cp-m-name" />
            <span class="sk-b cp-m-line cp-m-sub cp-m-desc" />
          </template>
          <template v-else>
            <b>{{ domainName || '—' }}</b>
            <span class="d">{{ sourceDesc }}</span>
          </template>
        </div>
      </div>

      <div class="cp-arrow" :class="{ live: !!targetId }">
        <span class="ln" />
        <ArrowForwardOutline />
        <span class="ln" />
        <em>{{ targetId ? (sameAccount ? '同账户' : '跨账户') : '待选择' }}</em>
      </div>

      <div class="cp-node" :class="{ empty: !targetId }">
        <div class="cp-ava tgt"><FlagOutline /></div>
        <div class="cp-meta">
          <span class="l">目标域名</span>
          <div class="cp-select">
            <select :value="targetId ?? ''" :disabled="targetLoading || sourceLoading && !sourceLoaded" @change="onTargetChange">
              <option value="">选择目标域名…</option>
              <option v-for="d in targetOptions" :key="d.id" :value="d.id">
                {{ d.name }} · {{ providerName(d.account_type) }}
              </option>
            </select>
            <ChevronDownOutline />
          </div>
          <span class="d">{{ targetDesc }}</span>
        </div>
      </div>
    </div>

    <div class="cp-grid">
      <!-- 记录列表 -->
      <div class="card cp-list">
        <div class="cp-toolbar">
          <label class="cp-check">
            <input
              type="checkbox"
              :checked="allPicked"
              :indeterminate.prop="somePicked"
              :disabled="!targetId || !viewSelectable.length"
              @change="toggleAll"
            />
            <span>全选</span>
          </label>
          <span class="dim cp-count">{{ picked.size }} / {{ rows.length }}</span>
          <div class="cp-search">
            <SearchOutline />
            <input v-model="keyword" placeholder="搜索主机记录或记录值" spellcheck="false" />
          </div>
          <select v-model="typeFilter" class="cp-type">
            <option value="">全部类型</option>
            <option v-for="t in typeOptions" :key="t" :value="t">{{ t }}</option>
          </select>
        </div>

        <div class="cp-table">
          <div class="cp-thead">
            <span />
            <span>主机记录 / 解析记录值</span>
            <span>目标状态</span>
          </div>

          <!-- 首屏镜像骨架：与真实记录行同结构（勾选 / 主机与记录值两行 / 状态） -->
          <template v-if="sourceLoading && !sourceLoaded">
            <div v-for="n in 8" :key="n" class="cp-row cp-m-row" aria-hidden="true">
              <span class="sk-b cp-m-ck" />
              <div class="body">
                <div class="l1">
                  <span class="sk-b cp-m-line" :style="{ width: n % 2 ? '34%' : '26%' }" />
                  <span class="sk-b cp-m-tag" />
                </div>
                <div class="l2">
                  <span class="sk-b cp-m-line cp-m-sub" :style="{ width: n % 3 ? '56%' : '40%' }" />
                </div>
              </div>
              <span class="sk-b cp-m-st" />
            </div>
          </template>

          <div v-else-if="sourceError && !sourceLoaded" class="cp-empty cp-error">
            <WarningOutline />
            <div>解析记录加载失败</div>
            <span>{{ sourceError }}</span>
            <AButton size="sm" :loading="sourceLoading" @click="loadSource">重新加载</AButton>
          </div>

          <template v-else>
            <div
              v-for="v in view"
              :key="rid(v.rec)"
              v-row
              class="cp-row"
              :class="[targetLoading ? 'loading' : targetId ? v.row.state : 'idle', { picked: isPicked(v) }]"
              :title="rowTitle(v)"
              @click="toggle(v)"
            >
              <input
                type="checkbox"
                :checked="isPicked(v)"
                :disabled="!selectable(v)"
                @click.stop
                @change="toggle(v)"
              />
              <div class="body">
                <div class="l1">
                  <span class="host">{{ v.rec.Name || '—' }}</span>
                  <em class="type">{{ v.row.type }}</em>
                  <em v-if="String(v.rec.Status) === '0'" class="paused">已暂停</em>
                  <em v-if="v.rec.Weight" class="weight">解析权重 {{ v.rec.Weight }}</em>
                </div>
                <div class="l2">
                  <span class="val mono">{{ v.rec.Value }}</span>
                  <span class="tags mono">
                    <template v-if="v.row.ttl">{{ v.row.ttl }}s</template>
                    <template v-if="v.row.ttl && v.rec.Line"> · </template>
                    <template v-if="v.rec.Line">{{ v.rec.Line }}</template>
                  </span>
                </div>
              </div>
              <span class="st" :class="targetLoading ? 'loading' : targetId ? v.row.state : 'idle'">
                <i />
                {{ stateLabel(v) }}
              </span>
            </div>

            <div v-if="!view.length" class="cp-empty">
              <LayersOutline />
              <div>{{ rows.length ? '没有匹配的解析记录' : '这个域名下还没有解析记录' }}</div>
              <span>{{ rows.length ? '换个关键词或类型试试' : '先回工作台添加几条，再来复制' }}</span>
            </div>
          </template>
        </div>
      </div>

      <!-- 选项与提交 -->
      <div class="card cp-side">
        <div class="section-title">复制选项</div>
        <SchemaForm :schema="sideSchema" :model="opt" />

        <div class="cp-stats" :aria-busy="sideLoading ? 'true' : undefined">
          <div class="s ok">
            <b v-if="sideLoading" class="sk-b cp-m-num" /><b v-else>{{ stats.ok }}</b>
            <span>新增</span>
          </div>
          <div class="s dup">
            <b v-if="sideLoading" class="sk-b cp-m-num" /><b v-else>{{ stats.dup }}</b>
            <span>已存在</span>
          </div>
          <div class="s conflict">
            <b v-if="sideLoading" class="sk-b cp-m-num" /><b v-else>{{ stats.conflict }}</b>
            <span>将替换</span>
          </div>
          <div class="s total">
            <b v-if="sideLoading" class="sk-b cp-m-num" /><b v-else>{{ picked.size }}</b>
            <span>已选记录</span>
          </div>
        </div>

        <div v-if="targetError" class="cp-invalid" role="status">
          <WarningOutline />
          <span>{{ targetError }}</span>
          <AButton size="sm" :loading="targetLoading" @click="retryTarget">重试</AButton>
        </div>

        <p class="hint cp-note">
          <template v-if="result?.ok">
            这批解析记录已经写进 {{ target?.name }}，左侧状态已刷新为「已存在」。要再搬一批，换个目标域名即可。
          </template>
          <template v-else-if="!targetId">选好目标域名后，这里会给出每条解析记录在目标域名的状态。</template>
          <template v-else-if="targetLoading">正在读取目标域名的解析记录并逐条比对，请稍候…</template>
          <template v-else-if="!picked.size">勾选左侧解析记录后即可复制；已存在的解析记录默认不选。</template>
          <template v-else>
            目标已有 {{ targetRecords.length }} 条解析记录，本次写入 {{ plan.add }} 条<template v-if="plan.deletes.length">，并替换 {{ plan.deletes.length }} 条旧记录</template>。
          </template>
        </p>

        <div v-if="result" class="cp-result" :class="result.ok ? 'ok' : 'bad'">
          <CheckmarkCircleOutline v-if="result.ok" />
          <WarningOutline v-else />
          <div>
            <b>{{ result.title }}</b>
            <span>{{ result.detail }}</span>
          </div>
        </div>

        <div class="cp-actions">
          <template v-if="result?.ok">
            <AButton @click="goBack">返回源域名</AButton>
            <AButton variant="primary" @click="openTarget">
              <OpenOutline />打开目标域名
            </AButton>
          </template>
          <template v-else>
            <AButton :disabled="busy" @click="goBack">取消</AButton>
            <AButton variant="primary" :loading="busy" :disabled="busy || !canSubmit" @click="submit">
              {{ canSubmit ? `复制 ${plan.add} 条解析记录` : !targetId ? '先选目标域名' : targetLoading ? '正在比对目标解析记录…' : '没有可复制的解析记录' }}
            </AButton>
          </template>
        </div>
      </div>
    </div>

    <ConfirmDialog
      v-if="confirmOpen"
      danger
      title="替换目标域名的同名解析记录？"
      :subtitle="`${plan.deletes.length} 条旧记录将被删除`"
      :message="confirmText"
      :confirm-text="`删除并复制 ${plan.add} 条解析记录`"
      :busy="busy"
      hint="删除后无法撤销"
      @close="confirmOpen = false"
      @confirm="run"
    />
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowBackOutline,
  ArrowForwardOutline,
  CheckmarkCircleOutline,
  ChevronDownOutline,
  FlagOutline,
  LayersOutline,
  ListOutline,
  OpenOutline,
  SearchOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { providerMeta, providerName } from '../lib';
import SchemaForm from '../components/SchemaForm.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import AButton from '../components/AButton.vue';
import type { SchemaField } from '../form';
import {
  buildImportPlan,
  classifyRecords,
  executeImportPlan,
  importStats,
  ImportPlanError,
  normalizeLines,
  type ConflictMode,
  type ImportRow,
  type TransferItem,
} from '../recordImport';

const route = useRoute();
const router = useRouter();

const sourceId = Number(route.params.id);
const domain = ref<any>(null);
const sourceRecords = ref<any[]>([]);
const sourceTotal = ref(0);
const domains = ref<any[]>([]);
const sourceLoading = ref(true);
const sourceLoaded = ref(false);
const sourceError = ref('');
const sideLoading = computed(() => sourceLoading.value && !sourceLoaded.value);
let sourceInflight = false;

const targetId = ref<number | null>(null);
const targetRecords = ref<any[]>([]);
const targetLines = ref<{ label: string; value: string }[]>([]);
const targetLoading = ref(false);
const targetError = ref('');
const targetCache = new Map<number, any[]>();

const picked = ref<Set<string>>(new Set());
const keyword = ref('');
const typeFilter = ref('');
const busy = ref(false);
const confirmOpen = ref(false);
const result = ref<{ ok: boolean; title: string; detail: string } | null>(null);

const opt = reactive({
  line: '',
  mode: 'skip' as ConflictMode,
  remark: '',
});

const domainName = computed(() => domain.value?._base_name || domain.value?.name || '');
const provider = computed(() => providerMeta(domain.value?.account_type || ''));
const target = computed(() => domains.value.find((d) => Number(d.id) === targetId.value) || null);
const sameAccount = computed(() => {
  if (!target.value) return false;
  const a = domain.value?.aid ?? domain.value?.account_id;
  const b = target.value?.aid ?? target.value?.account_id;
  if (a !== undefined && a !== null && b !== undefined && b !== null) return String(a) === String(b);
  // 拿不到账户 ID 时退化为服务商比较：至少能区分「同一家」和「换了一家」
  return String(target.value.account_type || '') === String(domain.value?.account_type || '');
});

const targetOptions = computed(() =>
  domains.value
    .filter((d) => Number(d.id) !== sourceId)
    .slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name))),
);

const sourceDesc = computed(() => {
  if (sourceLoading.value && !sourceLoaded.value) return '正在读取解析记录…';
  const n = sourceRecords.value.length;
  const more = sourceTotal.value > n ? `（仅载入前 ${n} 条）` : '';
  return `${provider.value.name} · ${n} 条解析记录${more}`;
});

const targetDesc = computed(() => {
  if (!target.value) return '复制会写入这个域名，不会影响源域名';
  if (targetLoading.value) return '正在读取目标解析记录…';
  if (targetError.value) return '目标解析记录读取失败，可在右侧重试';
  const n = targetRecords.value.length;
  return `${providerName(target.value.account_type)} · 目标已有 ${n} 条解析记录`;
});

function rid(r: any) {
  return String(r?.RecordId ?? r?.id ?? '');
}

const sourceItems = computed<TransferItem[]>(() =>
  sourceRecords.value.map((r, i) => ({
    src: i + 1,
    raw: `${r.Name} ${r.Type} ${r.Value}`,
    name: String(r.Name ?? ''),
    // 线路不能跨域名沿用，统一落到目标线路；这里只留空，显示时读源记录的 Line
    line: '',
    type: String(r.Type ?? ''),
    value: String(r.Value ?? ''),
    ttl: Number(r.TTL) || null,
    mx: Number(r.MX) || null,
  })),
);

const rows = computed<ImportRow[]>(() =>
  classifyRecords(sourceItems.value, {
    existing: targetId.value ? targetRecords.value : [],
    mode: opt.mode,
    domain: target.value?.name || '',
  }),
);

interface RowView {
  row: ImportRow;
  rec: any;
}

const rowViews = computed<RowView[]>(() =>
  rows.value.map((row, i) => ({ row, rec: sourceRecords.value[i] })),
);

const view = computed(() =>
  rowViews.value.filter(({ row, rec }) => {
    if (typeFilter.value && row.type !== typeFilter.value) return false;
    const kw = keyword.value.trim().toLowerCase();
    if (!kw) return true;
    return (
      String(rec.Name || '').toLowerCase().includes(kw) ||
      String(rec.Value || '').toLowerCase().includes(kw) ||
      String(rec.Remark || '').toLowerCase().includes(kw)
    );
  }),
);

const typeOptions = computed(() => [...new Set(sourceRecords.value.map((r) => String(r.Type || '')))].filter(Boolean).sort());

function selectable(v: RowView) {
  return !!targetId.value && !targetLoading.value && (v.row.state === 'ok' || v.row.state === 'conflict');
}
function isPicked(v: RowView) {
  return picked.value.has(rid(v.rec));
}

const viewSelectable = computed(() => view.value.filter(selectable));
const allPicked = computed(() => viewSelectable.value.length > 0 && viewSelectable.value.every(isPicked));
const somePicked = computed(() => viewSelectable.value.some(isPicked) && !allPicked.value);

const selectedRows = computed(() => rowViews.value.filter((v) => picked.value.has(rid(v.rec))).map((v) => v.row));
const stats = computed(() => importStats(selectedRows.value));

const plan = computed(() =>
  buildImportPlan(selectedRows.value, {
    ttl: 600,
    line: opt.line || '',
    mx: 0,
  }),
);
const canSubmit = computed(() => !!targetId.value && plan.value.add > 0 && !targetLoading.value);
const confirmText = computed(
  () =>
    `本次会在 ${target.value?.name || '目标域名'} 先删除 ${plan.value.deletes.length} 条同名同类型的旧解析记录，再写入 ${plan.value.add} 条解析记录。删除的旧记录无法恢复，确认继续？`,
);

const sideSchema = computed<SchemaField[]>(() => [
  {
    key: 'line',
    label: '目标线路',
    type: 'select',
    options: targetLines.value,
    placeholder: targetLines.value.length ? '默认线路' : '目标仅支持默认线路',
    hint: '源域名的线路不会沿用，统一写到目标域名的这条线路上',
    span: 2,
  },
  {
    key: 'mode',
    label: '同名记录',
    type: 'seg',
    span: 2,
    options: [
      { label: '跳过已存在', value: 'skip' },
      { label: '替换旧记录', value: 'replace' },
    ],
    hint: '替换会先删除目标域名里同名同类型的旧记录，预览会标出「将替换」',
  },
  { key: 'remark', label: '备注', type: 'text', span: 2, placeholder: '可选，写到每条新记录上' },
]);

function stateLabel(v: RowView) {
  if (targetLoading.value) return '正在比对…';
  if (!targetId.value) return '待选择';
  if (v.row.state === 'ok') return '可复制';
  if (v.row.state === 'conflict') return '将替换';
  if (v.row.state === 'dup') return '已存在';
  return '格式错误';
}

function rowTitle(v: RowView) {
  const head = `${v.rec.Name} ${v.rec.Type} ${v.rec.Value}`;
  return v.row.note ? `${head}\n${v.row.note}` : head;
}

function goBack() {
  router.push(`/v2/domains/${sourceId}`);
}

function openTarget() {
  if (targetId.value) router.push(`/v2/domains/${targetId.value}`);
}

function toggle(v: RowView) {
  if (!selectable(v)) return;
  const next = new Set(picked.value);
  const id = rid(v.rec);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  picked.value = next;
}

function toggleAll() {
  const next = new Set(picked.value);
  if (allPicked.value) {
    for (const v of viewSelectable.value) next.delete(rid(v.rec));
  } else {
    for (const v of viewSelectable.value) next.add(rid(v.rec));
  }
  picked.value = next;
}

/** 默认勾选「已启用 + 可写入」的记录：暂停的、已存在的、格式错误的都不动 */
function autoPick() {
  const next = new Set<string>();
  rowViews.value.forEach(({ row, rec }) => {
    if (String(rec?.Status) === '0') return;
    if (row.state === 'ok' || row.state === 'conflict') next.add(rid(rec));
  });
  picked.value = next;
}

async function loadTarget(id: number, keepPick = false) {
  targetLoading.value = true;
  targetError.value = '';
  try {
    const cached = targetCache.get(id);
    let list: any[] = cached || [];
    if (!cached) {
      const res = await api<any>('GET', `/domains/${id}/records`, { pagesize: 500 });
      if (res?.code !== 0) throw new Error(res?.msg || '目标域名的解析记录读取失败');
      list = res.data?.list || res.data || [];
      targetCache.set(id, list);
    }
    targetRecords.value = list;
    try {
      const l = await api<any>('GET', `/domains/${id}/lines`);
      targetLines.value = l?.code === 0 ? normalizeLines(l.data) : [];
    } catch {
      targetLines.value = [];
    }
    if (keepPick) {
      const alive = new Set(sourceRecords.value.map((r) => rid(r)));
      picked.value = new Set([...picked.value].filter((x) => alive.has(x)));
    } else {
      autoPick();
    }
  } catch (e: any) {
    targetRecords.value = [];
    targetError.value = e?.message || '目标域名的解析记录读取失败';
    toast.error(targetError.value);
  } finally {
    targetLoading.value = false;
  }
}

function retryTarget() {
  if (targetId.value) loadTarget(targetId.value);
}

async function onTargetChange(e: Event) {
  const raw = (e.target as HTMLSelectElement).value;
  const id = raw ? Number(raw) : null;
  targetId.value = id;
  targetRecords.value = [];
  targetLines.value = [];
  targetError.value = '';
  picked.value = new Set();
  result.value = null;
  await (id ? loadTarget(id) : Promise.resolve());
}

async function loadSource() {
  if (sourceInflight) return;
  sourceInflight = true;
  sourceLoading.value = true;
  sourceError.value = '';
  const get = async (url: string, params?: any) => {
    try {
      return await api<any>('GET', url, params);
    } catch {
      return null;
    }
  };
  try {
    const [d, r, ds] = await Promise.all([
      get(`/domains/${sourceId}`),
      get(`/domains/${sourceId}/records`, { pagesize: 500 }),
      get('/domains?basic=1'),
    ]);
    if (r?.code === 0) {
      sourceRecords.value = r.data?.list || r.data || [];
      sourceTotal.value = Number(r.data?.total ?? sourceRecords.value.length);
    } else if (!sourceLoaded.value) {
      throw new Error(r?.msg || '请检查网络或服务状态后重试');
    }
    if (d?.code === 0) domain.value = d.data;
    if (ds?.code === 0) domains.value = Array.isArray(ds.data) ? ds.data : ds.data?.list || [];
    sourceLoaded.value = true;
    if (r?.code !== 0) toast.error('刷新失败，当前显示的是上一次的解析记录');
  } catch (e: any) {
    if (sourceLoaded.value) toast.error('刷新失败，当前显示的是上一次的解析记录');
    else sourceError.value = e?.message || '请检查网络或服务状态后重试';
  } finally {
    sourceInflight = false;
    sourceLoading.value = false;
  }
}

function submit() {
  if (busy.value || !canSubmit.value) return;
  if (plan.value.deletes.length) {
    confirmOpen.value = true;
    return;
  }
  run();
}

async function run() {
  if (busy.value || !targetId.value) return;
  confirmOpen.value = false;
  busy.value = true;
  result.value = null;
  const tid = targetId.value;
  try {
    const res = await executeImportPlan(tid, plan.value, { remark: opt.remark || '' });
    result.value = {
      ok: true,
      title: '复制完成',
      detail: [`新增 ${res.added} 条解析记录`, res.removed ? `替换 ${res.removed} 条旧记录` : '', res.failed ? `失败 ${res.failed} 条` : '']
        .filter(Boolean)
        .join(' · '),
    };
    toast.ok(`已复制 ${res.added} 条解析记录`);
    targetCache.delete(tid);
    await loadTarget(tid);
  } catch (e: any) {
    const p = e instanceof ImportPlanError ? e.partial : null;
    const done = p && (p.added || p.removed) ? `已写入 ${p.added} 条${p.removed ? `、替换 ${p.removed} 条` : ''}，其余未执行。` : '';
    result.value = { ok: false, title: '复制中断', detail: `${done}${e?.message || '请稍后重试'}` };
    toast.error(e?.message || '复制解析记录失败');
    targetCache.delete(tid);
    if (p && (p.added || p.removed)) loadTarget(tid, true);
  } finally {
    busy.value = false;
  }
}

onMounted(loadSource);
</script>

<style scoped>
.cp-flow {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 108px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  margin-bottom: 14px;
}
.cp-node {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.cp-node.empty .cp-ava.tgt {
  color: var(--text-4);
  background: var(--surface-2);
  border: 1px dashed var(--line-2);
}
.cp-ava {
  width: 38px;
  height: 38px;
  flex: 0 0 auto;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-display);
  font-size: 14px;
  font-weight: 600;
  color: #06100c;
}
.cp-ava.tgt {
  background: color-mix(in srgb, var(--violet) 14%, var(--surface-2));
  color: var(--violet);
}
.cp-ava.tgt svg {
  width: 17px;
  height: 17px;
}
.cp-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cp-meta .l {
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--text-4);
}
.cp-meta b {
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cp-meta .d {
  font-size: 10px;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cp-arrow {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  color: var(--text-4);
  min-width: 0;
}
.cp-arrow .ln {
  width: 100%;
  height: 1px;
  max-width: 30px;
  background: linear-gradient(90deg, transparent, var(--line-2));
}
.cp-arrow .ln:last-of-type {
  background: linear-gradient(90deg, var(--line-2), transparent);
}
.cp-arrow svg {
  width: 15px;
  height: 15px;
}
.cp-arrow em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.06em;
  color: var(--text-4);
}
.cp-arrow.live {
  color: var(--accent);
}
.cp-arrow.live .ln {
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent) 45%, transparent));
}
.cp-arrow.live .ln:last-of-type {
  background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 45%, transparent), transparent);
}
.cp-arrow.live em {
  color: color-mix(in srgb, var(--accent) 75%, var(--text-3));
}

.cp-select {
  position: relative;
  display: flex;
  align-items: center;
}
.cp-select select {
  width: 100%;
  height: 32px;
  padding: 0 26px 0 9px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
  appearance: none;
  outline: none;
  cursor: pointer;
}
.cp-select select:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
.cp-select select:disabled {
  opacity: 0.6;
  cursor: progress;
}
.cp-select select option {
  background: var(--surface);
  color: var(--text);
}
.cp-select svg {
  position: absolute;
  right: 8px;
  width: 13px;
  height: 13px;
  color: var(--text-4);
  pointer-events: none;
}

.cp-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 14px;
  align-items: start;
}

.cp-list {
  min-width: 0;
  padding: 0;
  overflow: hidden;
}
.cp-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--line);
}
.cp-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
  flex: 0 0 auto;
}
.cp-count {
  font-family: var(--font-mono);
  font-size: 10px;
  flex: 0 0 auto;
}
.cp-search {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  max-width: 280px;
  margin-left: auto;
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface-2);
}
.cp-search svg {
  width: 13px;
  height: 13px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.cp-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 11.5px;
  padding-left: 6px;
}
.cp-search input::placeholder {
  color: var(--text-4);
}
.cp-type {
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text-2);
  font-family: inherit;
  font-size: 11.5px;
  outline: none;
  flex: 0 0 auto;
}

.cp-thead {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) 96px;
  gap: 10px;
  padding: 7px 14px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
}
.cp-thead span:last-child {
  text-align: left;
}

.cp-table {
  max-height: calc(100vh - 380px);
  min-height: 220px;
  overflow-y: auto;
}
.cp-row {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) 96px;
  gap: 10px;
  align-items: center;
  padding: 9px 14px;
  border-bottom: 1px solid var(--line);
  cursor: pointer;
  transition: background 0.12s;
}
.cp-row:last-child {
  border-bottom: 0;
}
.cp-row:hover {
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
}
.cp-row.picked {
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}
.cp-row.picked:hover {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.cp-row.dup {
  opacity: 0.72;
}
.cp-row.conflict {
  background: color-mix(in srgb, var(--warn) 5%, transparent);
}
.cp-row.invalid {
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.cp-row input[type='checkbox'] {
  width: 14px;
  height: 14px;
  accent-color: var(--accent);
  cursor: pointer;
}
.cp-row input[type='checkbox']:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.cp-row .body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cp-row .l1 {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.cp-row .host {
  font-size: 12px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cp-row em {
  flex: 0 0 auto;
  font-style: normal;
  font-size: 9px;
  line-height: 14px;
  padding: 0 4px;
  border-radius: 4px;
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.cp-row em.weight {
  color: var(--violet);
  background: color-mix(in srgb, var(--violet) 11%, transparent);
}
.cp-row em.type {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 8%, transparent);
}
.cp-row .l2 {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cp-row .val {
  font-size: 10.5px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.cp-row .tags {
  flex: 0 0 auto;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}

.cp-row .st {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--text-4);
}
.cp-row .st i {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  background: var(--text-4);
  flex: 0 0 auto;
}
.cp-row.ok .st {
  color: var(--accent);
}
.cp-row.ok .st i {
  background: var(--accent);
}
.cp-row.dup .st {
  color: var(--info);
}
.cp-row.dup .st i {
  background: var(--info);
}
.cp-row.conflict .st {
  color: var(--warn);
}
.cp-row.conflict .st i {
  background: var(--warn);
}
.cp-row.invalid .st {
  color: var(--danger);
}
.cp-row.invalid .st i {
  background: var(--danger);
}

.cp-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 64px 20px;
  color: var(--text-3);
  text-align: center;
}
.cp-empty svg {
  width: 24px;
  height: 24px;
  color: var(--text-4);
  margin-bottom: 4px;
}
.cp-empty div {
  font-size: 12.5px;
  color: var(--text-2);
}
.cp-empty span {
  font-size: 11px;
  color: var(--text-4);
}

.cp-side {
  padding: 16px 16px 14px;
  container-type: inline-size;
}
.cp-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  margin: 14px 0 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  background: var(--line);
}
.cp-stats .s {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 9px 11px;
  background: var(--surface);
  min-width: 0;
}
.cp-stats b {
  font-family: var(--font-mono);
  font-size: 16px;
  font-weight: 600;
  color: var(--text);
  letter-spacing: -0.02em;
}
.cp-stats span {
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
}
.cp-stats .ok b {
  color: var(--accent);
}
.cp-stats .conflict b {
  color: var(--warn);
}
.cp-stats .dup b {
  color: var(--info);
}

.cp-note {
  margin: 0 0 12px;
  line-height: 1.65;
}

.cp-result {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 10px;
  padding: 9px 11px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-2);
}
.cp-result svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
}
.cp-result.ok svg {
  color: var(--accent);
}
.cp-result.bad svg {
  color: var(--danger);
}
.cp-result > div {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.cp-result b {
  font-size: 11.5px;
  color: var(--text);
}
.cp-result span {
  font-size: 10.5px;
  color: var(--text-3);
}

.cp-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cp-actions .btn {
  width: 100%;
}

/* ============ 首屏镜像 / 目标比对 / 错误态 ============ */
.cp-m-line {
  display: block;
  height: 10px;
  border-radius: 5px;
}
.cp-m-name {
  width: 150px;
  height: 16px;
  border-radius: 6px;
  margin: 1px 0 2px;
}
.cp-m-desc {
  width: 210px;
  max-width: 100%;
  height: 8px;
  margin-top: 4px;
  opacity: 0.72;
}
.cp-m-ck {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 4px;
}
.cp-m-tag {
  display: inline-block;
  width: 30px;
  height: 12px;
  border-radius: 4px;
  flex: 0 0 auto;
}
.cp-m-st {
  display: inline-block;
  width: 48px;
  height: 10px;
  border-radius: 5px;
  justify-self: start;
}
.cp-m-num {
  display: inline-block;
  width: 22px;
  height: 16px;
  border-radius: 4px;
  vertical-align: middle;
}
.cp-m-row {
  cursor: default;
  pointer-events: none;
}
.cp-row.loading {
  background: color-mix(in srgb, var(--text) 2%, transparent);
}
.cp-row .st.loading {
  color: var(--text-3);
}
.cp-row .st.loading i {
  animation: shimmer 1.2s linear infinite;
  background: var(--text-3);
}
.cp-invalid {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  padding: 8px 11px;
  border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent);
  border-radius: 9px;
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
  font-size: 10.5px;
  color: var(--text-2);
}
.cp-invalid svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  color: var(--danger);
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.cp-invalid .btn {
  margin-left: auto;
  flex: 0 0 auto;
}
.cp-error svg {
  color: var(--warn);
}
.cp-empty .btn {
  margin-top: 8px;
}
.cp-empty span {
  max-width: 300px;
  line-height: 1.6;
}

@container (max-width: 1180px) {
  .cp-grid {
    grid-template-columns: 1fr;
  }
  .cp-table {
    max-height: 420px;
  }
}

@container (max-width: 420px) {
  /* 320 下把 TTL / 线路让给记录值，类型已经在主机名后面 */
  .cp-row .tags {
    display: none;
  }
}

@container (max-width: 760px) {
  .cp-flow {
    grid-template-columns: 1fr;
    gap: 10px;
    padding: 13px 14px;
  }
  .cp-arrow {
    flex-direction: row;
    gap: 8px;
  }
  .cp-arrow .ln {
    max-width: none;
    width: 28px;
    flex: 0 0 auto;
  }
  .cp-arrow svg {
    transform: rotate(90deg);
  }
  .cp-arrow em {
    margin-left: 2px;
  }
  .cp-toolbar {
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 12px;
  }
  .cp-search {
    order: 3;
    flex: 1 1 100%;
    max-width: none;
    margin-left: 0;
  }
  .cp-type {
    margin-left: auto;
  }
  .cp-thead {
    display: none;
  }
  .cp-row {
    grid-template-columns: 22px minmax(0, 1fr) 76px;
    gap: 8px;
    padding: 10px 12px;
  }
  .cp-table {
    max-height: none;
    min-height: 0;
  }
  .cp-side {
    padding: 14px;
  }
  .page-actions {
    width: auto;
    margin-left: 0;
  }
  .page-actions .btn {
    flex: 0 0 auto;
  }
}
</style>
