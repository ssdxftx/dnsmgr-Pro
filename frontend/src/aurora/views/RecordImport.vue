<template>
  <section class="view is-active" data-view="record-import">
    <button type="button" class="backlink" @click="goBack">
      <ArrowBackOutline />解析记录
    </button>

    <div class="page-head" style="margin-bottom: 14px">
      <div>
        <div class="eyebrow"><i />域名解析 / 导入记录</div>
        <h1>导入解析记录</h1>
        <p>粘贴文本、拖入 CSV 或 BIND 区域文件，先在这里逐行核对。格式错误、重复记录不会提交，同名冲突由你决定跳过还是替换。</p>
      </div>
      <div class="page-actions">
        <template v-if="bootLoading">
          <span class="sk-b imp-m-chip" aria-hidden="true" />
          <span class="sk-b imp-m-chip imp-m-chip-sm" aria-hidden="true" />
        </template>
        <template v-else>
          <span v-if="domainName" class="chip dns">{{ domainName }}</span>
          <span v-if="provider" class="chip neutral">{{ provider.name }}</span>
        </template>
        <AButton @click="goBack"><ListOutline />查看现有解析记录</AButton>
      </div>
    </div>

    <div class="imp-grid">
      <!-- 左：参数 + 来源 -->
      <div class="card imp-params">
        <button class="imp-params-toggle" :aria-expanded="paramsOpen" @click="paramsOpen = !paramsOpen">
          <span class="section-title" style="margin: 0">导入参数</span>
          <span class="imp-params-sum">{{ paramsSummary }}</span>
          <ChevronDownOutline class="imp-params-caret" :class="{ up: paramsOpen }" />
        </button>
        <div v-show="paramsOpen" class="imp-params-body">
          <SchemaForm :schema="paramSchema" :model="form" />
        </div>

        <div class="imp-input-head">
          <span class="section-title" style="margin: 0">记录来源</span>
          <div class="seg imp-fmt">
            <button v-for="f in FORMATS" :key="f.value" :class="{ on: format === f.value }" @click="pickFormat(f.value)">
              {{ f.label }}
            </button>
          </div>
        </div>

        <div class="imp-tools">
          <button class="linkbtn" :disabled="reading" @click="fileEl?.click()"><FolderOpenOutline />选择文件</button>
          <button class="linkbtn" :disabled="reading" @click="fillSample">填充示例</button>
          <button v-if="text && !reading" class="linkbtn" @click="clearAll">清空</button>
          <span v-if="reading" class="imp-reading" role="status">
            <AppSpinner size="sm" /><span>正在读取文件…</span>
          </span>
          <span v-else-if="fileName" class="imp-file" :title="fileName">
            <DocumentTextOutline />
            {{ fileName }}
            <button type="button" class="imp-file-x" aria-label="清除已选文件名" title="清除已选文件名" @click="fileName = ''"><CloseOutline /></button>
          </span>
          <span v-else-if="skipped" class="imp-skip">已忽略 {{ skipped }} 条指令 / SOA</span>
        </div>

        <div
          class="imp-drop"
          :class="{ 'is-drag': dragging }"
          @dragenter.prevent="dragging = true"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          <textarea
            v-model="text"
            class="imp-textarea"
            rows="6"
            spellcheck="false"
            :placeholder="placeholder"
          />
          <div class="imp-drop-hint">
            <CloudUploadOutline />
            松开鼠标读取文件 · .txt / .csv / .zone
          </div>
        </div>
        <input ref="fileEl" type="file" accept=".txt,.csv,.tsv,.zone,.db,.conf,text/plain,text/csv" hidden @change="onFile" />

        <p class="hint imp-note">
          <template v-if="format === 'text'">
            每行「主机记录 记录值」，按值识别 <code>A</code> / <code>AAAA</code>，其余按 <code>CNAME</code>；<code>#</code> 开头的行忽略。
          </template>
          <template v-else-if="format === 'csv'">
            识别表头 <code>name / type / value / ttl / line</code>（也认中文名）；无表头按「主机记录, 类型, 记录值」读取。
          </template>
          <template v-else>
            读取 <code>$ORIGIN</code> / <code>$TTL</code>，支持 <code>@</code>、相对名、省略所有者与括号续行；SOA 自动忽略。
          </template>
        </p>
      </div>

      <!-- 右：预览 -->
      <div ref="previewEl" class="card imp-preview">
        <!-- 首屏在读取域名信息与已有记录：统计位与预览区用同结构占位，避免先闪 0 与空态 -->
        <div v-if="bootLoading" class="imp-sum imp-m-sum" :aria-busy="true" aria-label="正在加载导入环境">
          <div class="s ok"><b class="sk-b imp-m-num" /><span>可导入</span></div>
          <div class="s conflict"><b class="sk-b imp-m-num" /><span>将替换</span></div>
          <div class="s dup"><b class="sk-b imp-m-num" /><span>已存在</span></div>
          <div class="s bad"><b class="sk-b imp-m-num" /><span>格式错误</span></div>
          <div class="s total"><b class="sk-b imp-m-num" /><span>共解析行数</span></div>
        </div>
        <div v-else class="imp-sum">
          <div class="s ok">
            <b>{{ stats.ok }}</b>
            <span>可导入</span>
          </div>
          <div class="s conflict">
            <b>{{ stats.conflict }}</b>
            <span>将替换</span>
          </div>
          <div class="s dup">
            <b>{{ stats.dup }}</b>
            <span>已存在</span>
          </div>
          <div class="s bad">
            <b>{{ stats.invalid }}</b>
            <span>格式错误</span>
          </div>
          <div class="s total">
            <b>{{ stats.total }}</b>
            <span>共解析行数</span>
          </div>
        </div>

        <div v-if="format === 'zone' && origin && !bootLoading" class="imp-origin">
          <span class="mono">$ORIGIN</span>
          <b class="mono">{{ origin }}</b>
          <span class="dim">已还原为相对主机记录</span>
        </div>

        <div v-if="bootLoading" class="imp-empty imp-m-empty" aria-busy="true" aria-label="正在准备解析记录预览">
          <span class="sk-b imp-m-ico" />
          <span class="sk-b imp-m-line" style="width: 168px" />
          <span class="sk-b imp-m-line" style="width: 268px" />
          <div class="imp-m-hints">
            <span v-for="n in 3" :key="n" class="sk-b imp-m-hint" />
          </div>
        </div>

        <div v-else-if="!rows.length" class="imp-empty">
          <CloudUploadOutline />
          <div>暂无可预览内容</div>
          <span>把记录粘贴到左侧，或直接把 CSV / 区域文件拖进来，这里会实时显示主机记录、类型、TTL 与冲突</span>
          <div class="imp-hints">
            <button v-for="h in HINTS" :key="h.value" type="button" @click="useHint(h.value)">
              <span class="k">{{ h.label }}</span>
              <code>{{ h.sample }}</code>
            </button>
          </div>
        </div>

        <div v-else class="imp-list">
          <div class="imp-list-head">
            <span>#</span>
            <span>主机记录 / 记录值</span>
            <span>类型</span>
            <span class="ttl-col">TTL</span>
            <span>状态</span>
          </div>
          <div
            v-for="r in rows"
            :key="r.index + r.src + r.raw"
            class="imp-row"
            :class="[r.state, { 'is-focus': focusSrc === r.src }]"
            :data-src="r.src"
            :title="rowTitle(r)"
          >
            <span class="n mono">{{ r.index }}</span>
            <div class="body">
              <span class="host">
                {{ r.name || '—' }}
                <em v-if="r.line" class="line-tag">{{ r.line }}</em>
              </span>
              <span class="val mono">{{ r.value || r.note }}</span>
            </div>
            <span class="t mono">{{ r.type }}</span>
            <span class="ttl-col mono dim">{{ r.ttl ? `${r.ttl}s` : '默认' }}</span>
            <span class="st" :class="r.state">
              <i />
              {{ stateLabel(r) }}
            </span>
          </div>
        </div>

        <div v-if="result" class="imp-result" :class="result.ok ? 'ok' : 'bad'">
          <CheckmarkCircleOutline v-if="result.ok" />
          <WarningOutline v-else />
          <div>
            <b>{{ result.title }}</b>
            <span>{{ result.detail }}</span>
          </div>
          <AButton size="sm" @click="goBack">查看解析记录</AButton>
        </div>

        <div v-if="stats.invalid" class="imp-invalid" role="status">
          <WarningOutline />
          <span>{{ stats.invalid }} 行格式错误，提交时会跳过</span>
          <AButton size="sm" @click="jumpError">定位错误行</AButton>
        </div>

        <div class="imp-actions">
          <span v-if="bootLoading" class="dim imp-tally"><span class="sk-b imp-m-tally" /></span>
          <span v-else class="dim imp-tally">
            <template v-if="!plan.add">没有可导入的行</template>
            <template v-else>
              新增 {{ stats.ok }} 条解析记录<template v-if="plan.deletes.length"> · 替换 {{ plan.deletes.length }} 条旧记录</template>
            </template>
          </span>
          <AButton :disabled="busy || bootLoading" @click="goBack">取消</AButton>
          <AButton variant="primary" :loading="busy" :disabled="busy || bootLoading || !plan.add" @click="submit">
            {{ bootLoading ? '正在准备导入环境…' : plan.add ? `导入 ${plan.add} 条解析记录` : '没有可导入的解析记录' }}
          </AButton>
        </div>
      </div>
    </div>

    <ConfirmDialog
      v-if="confirmOpen"
      danger
      title="替换同名解析记录？"
      :subtitle="`${plan.deletes.length} 条旧记录将被删除`"
      :message="confirmText"
      :confirm-text="`删除并导入 ${plan.add} 条解析记录`"
      :busy="busy"
      hint="删除后无法撤销"
      @close="confirmOpen = false"
      @confirm="run"
    />
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowBackOutline,
  CheckmarkCircleOutline,
  ChevronDownOutline,
  CloseOutline,
  CloudUploadOutline,
  DocumentTextOutline,
  FolderOpenOutline,
  ListOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { providerMeta } from '../lib';
import SchemaForm from '../components/SchemaForm.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import AButton from '../components/AButton.vue';
import AppSpinner from '../components/AppSpinner.vue';
import type { SchemaField } from '../form';
import {
  buildImportPlan,
  detectFormat,
  executeImportPlan,
  ImportPlanError,
  importStats,
  normalizeLines,
  parseRecords,
  RECORD_TYPES,
  type ConflictMode,
  type ImportFormat,
  type ImportRow,
} from '../recordImport';

const route = useRoute();
const router = useRouter();

const domainId = Number(route.params.id);
const domain = ref<any>(null);
const domainName = computed(() => domain.value?._base_name || domain.value?.name || '');
const provider = computed(() => providerMeta(domain.value?.account_type || ''));
const bootLoading = ref(true);
const reading = ref(false);
const focusSrc = ref<number | null>(null);
let focusTimer: ReturnType<typeof setTimeout> | null = null;
let errCursor = 0;

const HINTS: { label: string; value: ImportFormat; sample: string }[] = [
  { label: '纯文本', value: 'text', sample: 'www 203.0.113.10' },
  { label: 'CSV', value: 'csv', sample: 'www,A,203.0.113.10,600' },
  { label: 'BIND', value: 'zone', sample: 'www 600 IN A 203.0.113.10' },
];

const FORMATS: { label: string; value: ImportFormat }[] = [
  { label: '纯文本', value: 'text' },
  { label: 'CSV', value: 'csv' },
  { label: 'BIND', value: 'zone' },
];

const text = ref('');
const format = ref<ImportFormat>('text');
/** 用户手动切过格式后，不再被自动识别覆盖 */
const manual = ref(false);
const fileName = ref('');
const dragging = ref(false);
const busy = ref(false);
const confirmOpen = ref(false);
const fileEl = ref<HTMLInputElement | null>(null);
// 堆叠布局下参数会占掉整屏，先折叠成一行摘要
const paramsOpen = ref(!window.matchMedia('(max-width: 1180px)').matches);
const result = ref<{ ok: boolean; title: string; detail: string } | null>(null);
const previewEl = ref<HTMLElement | null>(null);

const form = reactive({
  type: '',
  line: '',
  ttl: 600,
  mx: 10,
  remark: '',
  mode: 'skip' as ConflictMode,
});

const lines = ref<{ label: string; value: string }[]>([]);
const existing = ref<any[]>([]);

const paramSchema = computed<SchemaField[]>(() => [
  {
    key: 'type',
    label: '记录类型',
    type: 'select',
    options: [{ label: '按值自动识别', value: '' }, ...RECORD_TYPES.map((t) => ({ label: t, value: t }))],
    hint: '自动识别只区分 A / AAAA，其余按 CNAME 写入；TXT 请手动指定',
    span: 2,
  },
  {
    key: 'mode',
    label: '同名冲突',
    type: 'seg',
    span: 2,
    options: [
      { label: '跳过', value: 'skip' },
      { label: '替换旧记录', value: 'replace' },
    ],
    hint: existing.value.length
      ? '替换会先删除同名同类型的旧记录，再写入新值'
      : '当前域名还没有记录，暂时用不到替换',
  },
  {
    key: 'line',
    label: '解析线路',
    type: 'select',
    options: lines.value,
    placeholder: lines.value.length ? '选择解析线路' : '该解析账户仅支持默认解析线路',
  },
  { key: 'ttl', label: 'TTL', type: 'number', min: 1, max: 604800, suffix: '秒' },
  { key: 'mx', label: 'MX 优先级', type: 'number', min: 0, max: 65535, hint: '仅 MX 记录生效' },
  { key: 'remark', label: '备注', type: 'text', span: 2, placeholder: '可选，会写到每一条记录上' },
]);

const paramsSummary = computed(() => {
  const type = form.type || '自动识别';
  const line = form.line || (lines.value.length ? '默认线路' : '单线路');
  const mode = form.mode === 'replace' ? ' · 替换同名' : '';
  return `${type} · ${line} · TTL ${Number(form.ttl) || 600}s${mode}`;
});

const placeholder = computed(() => {
  if (format.value === 'csv') return 'name,type,value,ttl\nwww,A,203.0.113.10,600\napi,CNAME,api.example.com.,300';
  if (format.value === 'zone') return '$ORIGIN example.com.\n$TTL 600\n@   IN A     203.0.113.10\nwww IN CNAME example.com.';
  return 'www 203.0.113.10\napi 203.0.113.21\ncdn cdn.example.com.';
});

/** 自动识别：粘贴 CSV / 区域文件时不用再手动选格式 */
const autoFormat = computed(() => detectFormat(text.value));
watch(autoFormat, (f) => {
  if (!manual.value && text.value.trim()) format.value = f;
});

const parsed = computed(() =>
  parseRecords(text.value, {
    format: format.value,
    type: form.type,
    existing: existing.value,
    mode: form.mode,
    domain: domainName.value,
  }),
);
const rows = computed(() => parsed.value.rows);
const skipped = computed(() => parsed.value.skipped);
const origin = computed(() => parsed.value.origin);
const stats = computed(() => importStats(rows.value));
const plan = computed(() =>
  buildImportPlan(rows.value, {
    ttl: Number(form.ttl) || 600,
    line: form.line || '',
    mx: Number(form.mx) || 0,
  }),
);

const confirmText = computed(
  () =>
    `本次会先删除 ${plan.value.deletes.length} 条同名同类型的旧解析记录，再写入 ${plan.value.add} 条解析记录。删除的旧记录无法恢复，确认继续？`,
);

function stateLabel(r: ImportRow) {
  if (r.state === 'ok') return '可导入';
  if (r.state === 'conflict') return '将替换';
  if (r.state === 'dup') return '已存在';
  return '格式错误';
}

function rowTitle(r: ImportRow) {
  const head = `第 ${r.src} 行 · ${r.name} ${r.type} ${r.value}`;
  return r.note ? `${head}\n${r.note}` : head;
}

function goBack() {
  router.push(`/v2/domains/${domainId}`);
}

function useHint(f: ImportFormat) {
  format.value = f;
  manual.value = true;
  fillSample();
}

function pickFormat(f: ImportFormat) {
  format.value = f;
  manual.value = true;
  result.value = null;
}

function clearAll() {
  text.value = '';
  fileName.value = '';
  result.value = null;
  manual.value = false;
  focusSrc.value = null;
}

/** 在预览列表里循环定位到下一条格式错误的行，并短暂高亮 */
function jumpError() {
  const bad = rows.value.filter((r) => r.state === 'invalid');
  if (!bad.length) return;
  const target = bad[errCursor % bad.length];
  errCursor += 1;
  focusSrc.value = target.src;
  nextTick(() => {
    const el = previewEl.value?.querySelector(`[data-src="${target.src}"]`) as HTMLElement | null;
    if (!el) return;
    const scroller = el.closest('.imp-list') as HTMLElement | null;
    if (scroller) {
      const er = el.getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      const top = scroller.scrollTop + (er.top - sr.top) - scroller.clientHeight / 2 + er.height / 2;
      scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = setTimeout(() => (focusSrc.value = null), 2400);
}
onBeforeUnmount(() => {
  if (focusTimer) clearTimeout(focusTimer);
});

function fillSample() {
  const name = domainName.value || 'example.com';
  if (format.value === 'csv') {
    text.value = [
      'name,type,value,ttl',
      `www,A,203.0.113.10,600`,
      `api,A,203.0.113.21,300`,
      `img,CNAME,img.${name}.,600`,
      `mail,MX,mail.${name}.,3600`,
    ].join('\n');
  } else if (format.value === 'zone') {
    text.value = [
      `$ORIGIN ${name}.`,
      '$TTL 600',
      '@        IN  A      203.0.113.10',
      'www      IN  A      203.0.113.11',
      'api 300  IN  A      203.0.113.21',
      'img      IN  CNAME  img.example-cdn.com.',
      'mail     IN  MX 10  mail.example.com.',
      'v6       IN  AAAA   2001:db8::10',
    ].join('\n');
  } else {
    text.value = [
      'www 203.0.113.10',
      'api 203.0.113.21',
      'img 203.0.113.31',
      'v6 2001:db8::10',
      `cdn cdn.${name}.`,
    ].join('\n');
  }
  fileName.value = '';
  result.value = null;
}

function onFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  if (f) readFile(f);
  input.value = '';
}

function onDrop(e: DragEvent) {
  dragging.value = false;
  const f = e.dataTransfer?.files?.[0];
  if (f) readFile(f);
}

function readFile(f: File) {
  if (reading.value) return;
  if (f.size > 2 * 1024 * 1024) {
    toast.error('文件超过 2 MB，请拆分后再导入');
    return;
  }
  reading.value = true;
  const reader = new FileReader();
  reader.onload = () => {
    text.value = String(reader.result || '').replace(/\r\n/g, '\n');
    fileName.value = f.name;
    manual.value = false;
    result.value = null;
    focusSrc.value = null;
    reading.value = false;
  };
  reader.onerror = () => {
    reading.value = false;
    toast.error('读取文件失败');
  };
  try {
    reader.readAsText(f);
  } catch {
    reading.value = false;
    toast.error('读取文件失败');
  }
}

async function loadRecords() {
  try {
    const res = await api<any>('GET', `/domains/${domainId}/records`, { pagesize: 500 });
    if (res.code === 0) existing.value = res.data?.list || res.data || [];
  } catch {
    existing.value = [];
  }
}

async function loadDomain() {
  const get = async (url: string) => {
    try {
      return await api<any>('GET', url);
    } catch {
      return null;
    }
  };
  const [d, l] = await Promise.all([get(`/domains/${domainId}`), get(`/domains/${domainId}/lines`)]);
  if (d?.code === 0) domain.value = d.data;
  if (l?.code === 0) lines.value = normalizeLines(l.data);
}

function submit() {
  if (busy.value || !plan.value.add) return;
  if (plan.value.deletes.length) {
    confirmOpen.value = true;
    return;
  }
  run();
}

async function run() {
  if (busy.value) return;
  confirmOpen.value = false;
  busy.value = true;
  result.value = null;
  try {
    const res = await executeImportPlan(domainId, plan.value, { remark: form.remark || '' });
    result.value = {
      ok: true,
      title: '导入完成',
      detail: [`新增 ${res.added} 条解析记录`, res.removed ? `替换 ${res.removed} 条旧记录` : '', res.failed ? `失败 ${res.failed} 条` : '']
        .filter(Boolean)
        .join(' · '),
    };
    toast.ok(`已导入 ${res.added} 条解析记录`);
    // 结果条在列表下方，导入后把视线带过去，而不是让用户自己找
    nextTick(() => previewEl.value?.scrollIntoView({ behavior: 'smooth', block: 'end' }));
    // 重新拉记录：导入过的行会变成「已存在」，剩下的就是还没处理的
    await loadRecords();
  } catch (e: any) {
    const p = e instanceof ImportPlanError ? e.partial : null;
    const done = p && (p.added || p.removed) ? `已写入 ${p.added} 条${p.removed ? `、替换 ${p.removed} 条` : ''}，其余未执行。` : '';
    result.value = { ok: false, title: '导入中断', detail: `${done}${e?.message || '请稍后重试'}` };
    toast.error(e?.message || '导入失败');
    await loadRecords();
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  try {
    await Promise.all([loadDomain(), loadRecords()]);
  } finally {
    bootLoading.value = false;
  }
});
</script>

<style scoped>
.imp-grid {
  display: grid;
  grid-template-columns: minmax(0, 396px) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.imp-params {
  padding: 16px 18px 18px;
  /* 让 SchemaForm 的容器查询按这一栏的宽度判断列数，而不是整个视口 */
  container-type: inline-size;
}

.imp-params-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin-bottom: 12px;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
  cursor: pointer;
}
.imp-params-sum {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.imp-params-caret {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  color: var(--text-4);
  transition: transform 0.18s;
  transform: rotate(-90deg);
}
.imp-params-caret.up {
  transform: rotate(0);
}
.imp-params-toggle:hover .imp-params-caret,
.imp-params-toggle:hover .imp-params-sum {
  color: var(--text-2);
}

.imp-params :deep(.sf) {
  gap: 12px 14px;
}

.imp-input-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 16px 0 8px;
  flex-wrap: wrap;
}
.imp-fmt {
  margin-left: auto;
}

.imp-tools {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
  margin-bottom: 7px;
}
.imp-file {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 190px;
  height: 22px;
  padding: 0 6px;
  margin-left: auto;
  border-radius: 6px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 10px;
  color: var(--text-3);
  overflow: hidden;
}
.imp-file svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
}
.imp-file .imp-file-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
  color: var(--text-4);
  flex: 0 0 auto;
}
.imp-file .imp-file-x:hover {
  color: var(--danger);
}
.imp-file .imp-file-x svg {
  width: 11px;
  height: 11px;
}
.imp-skip {
  margin-left: auto;
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
}

.imp-drop {
  position: relative;
  border-radius: 11px;
}
.imp-drop-hint {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px dashed color-mix(in srgb, var(--accent) 60%, transparent);
  border-radius: 11px;
  background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  color: var(--accent);
  font-size: 11.5px;
  pointer-events: none;
  z-index: 2;
}
.imp-drop-hint svg {
  width: 22px;
  height: 22px;
}
.imp-drop.is-drag .imp-drop-hint {
  display: flex;
}

.imp-textarea {
  display: block;
  width: 100%;
  min-height: 150px;
  padding: 11px 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.85;
  outline: none;
  resize: vertical;
}
.imp-textarea:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
.imp-textarea::placeholder {
  color: var(--text-4);
}

.imp-note {
  margin: 8px 0 0;
  line-height: 1.65;
}

.imp-preview {
  padding: 14px 16px 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.imp-sum {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 1px;
  border: 1px solid var(--line);
  border-radius: 11px;
  overflow: hidden;
  background: var(--line);
  margin-bottom: 12px;
}
.imp-sum .s {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 10px 12px;
  background: var(--surface);
  min-width: 0;
}
.imp-sum b {
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 600;
  color: var(--text);
  letter-spacing: -0.02em;
}
.imp-sum span {
  font-size: 10.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.imp-sum .ok b {
  color: var(--accent);
}
.imp-sum .conflict b {
  color: var(--warn);
}
.imp-sum .dup b {
  color: var(--info);
}
.imp-sum .bad b {
  color: var(--danger);
}

.imp-origin {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: -4px 0 10px;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px dashed var(--line-2);
  background: var(--surface-2);
  font-size: 10.5px;
  color: var(--text-3);
  min-width: 0;
}
.imp-origin b {
  color: var(--text);
  font-size: 10.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.imp-origin .dim {
  margin-left: auto;
  flex: 0 0 auto;
}

.imp-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 56px 20px;
  text-align: center;
  color: var(--text-3);
}
.imp-empty svg {
  width: 26px;
  height: 26px;
  color: var(--text-4);
  margin-bottom: 4px;
}
.imp-empty div {
  font-size: 12.5px;
  color: var(--text-2);
}
.imp-empty span {
  font-size: 11px;
  color: var(--text-4);
  max-width: 320px;
  line-height: 1.6;
}

.imp-hints {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  max-width: 380px;
  margin-top: 14px;
}
.imp-hints button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.imp-hints button:hover {
  border-color: color-mix(in srgb, var(--accent) 32%, var(--line));
  background: color-mix(in srgb, var(--accent) 7%, var(--surface-2));
}
.imp-hints .k {
  flex: 0 0 46px;
  font-size: 10px;
  color: var(--text-4);
}
.imp-hints code {
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.imp-list {
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  overflow: hidden;
  overflow-y: auto;
  flex: 1;
  min-height: 180px;
  max-height: calc(100vh - 380px);
}
.imp-list-head {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) 66px 54px 80px;
  gap: 10px;
  padding: 7px 12px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  color: var(--text-4);
  text-transform: uppercase;
  position: sticky;
  top: 0;
  z-index: 1;
}

.imp-row {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) 66px 54px 80px;
  gap: 10px;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  transition: background 0.12s;
}
.imp-row:last-child {
  border-bottom: 0;
}
.imp-row:hover {
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
}
.imp-row .n {
  font-size: 9.5px;
  color: var(--text-4);
}
.imp-row .body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.imp-row .host {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11.5px;
  color: var(--text);
  overflow: hidden;
  white-space: nowrap;
}
.imp-row .host .line-tag {
  flex: 0 0 auto;
  max-width: 80px;
  padding: 0 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
  font-size: 9px;
  font-style: normal;
  line-height: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.imp-row .val {
  font-size: 10.5px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.imp-row .t {
  font-size: 10px;
  color: var(--text-2);
}
.imp-row .ttl-col {
  font-size: 9.5px;
  color: var(--text-4);
}
.imp-row .st {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--text-4);
}
.imp-row .st i {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  background: var(--text-4);
  flex: 0 0 auto;
}
.imp-row.ok .st {
  color: var(--accent);
}
.imp-row.ok .st i {
  background: var(--accent);
}
.imp-row.dup .st {
  color: var(--info);
}
.imp-row.dup .st i {
  background: var(--info);
}
.imp-row.conflict {
  background: color-mix(in srgb, var(--warn) 5%, transparent);
}
.imp-row.conflict .st {
  color: var(--warn);
}
.imp-row.conflict .st i {
  background: var(--warn);
}
.imp-row.invalid {
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.imp-row.invalid .st {
  color: var(--danger);
}
.imp-row.invalid .st i {
  background: var(--danger);
}
.imp-row.invalid .val {
  color: var(--danger);
}

.imp-result {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.imp-result svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
}
.imp-result.ok svg {
  color: var(--accent);
}
.imp-result.bad svg {
  color: var(--danger);
}
.imp-result > div {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.imp-result b {
  font-size: 11.5px;
  color: var(--text);
}
.imp-result span {
  font-size: 10.5px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.imp-result .btn {
  margin-left: auto;
  flex: 0 0 auto;
}

.imp-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  padding: 12px 0 14px;
  border-top: 1px solid var(--line);
}
.imp-actions .dim {
  margin-right: auto;
  font-size: 10.5px;
  padding-top: 12px;
}
.imp-actions .btn {
  margin-top: 12px;
}
.imp-tally {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ============ 首屏镜像 / 读取中 / 错误定位 ============ */
.imp-m-chip {
  display: inline-block;
  width: 96px;
  height: 22px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.imp-m-chip-sm {
  width: 64px;
  height: 20px;
}
.imp-m-num {
  display: inline-block;
  width: 28px;
  height: 18px;
  border-radius: 5px;
  vertical-align: middle;
}
.imp-m-tally {
  display: inline-block;
  width: 120px;
  height: 10px;
  border-radius: 5px;
  vertical-align: middle;
}
.imp-m-empty .imp-m-ico {
  display: block;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  margin-bottom: 6px;
}
.imp-m-empty .imp-m-line {
  display: block;
  height: 10px;
  border-radius: 5px;
  margin-top: 6px;
}
.imp-m-empty .imp-m-line + .imp-m-line {
  opacity: 0.72;
}
.imp-m-hints {
  display: flex;
  flex-direction: column;
  gap: 5px;
  width: 100%;
  max-width: 380px;
  margin-top: 16px;
}
.imp-m-hint {
  display: block;
  width: 100%;
  height: 32px;
  border-radius: 8px;
}
.imp-reading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-3);
}
.imp-invalid {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding: 8px 11px;
  border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent);
  border-radius: 9px;
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
  font-size: 10.5px;
  color: var(--text-2);
}
.imp-invalid svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  color: var(--danger);
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.imp-invalid .btn {
  margin-left: auto;
  flex: 0 0 auto;
}
.imp-row.is-focus {
  background: color-mix(in srgb, var(--accent) 12%, var(--surface)) !important;
  box-shadow: inset 2px 0 0 var(--accent);
  animation: a-fade-up var(--dur-2, 220ms) ease-out;
}

@container (max-width: 1180px) {
  .imp-grid {
    grid-template-columns: 1fr;
  }
  .imp-list {
    max-height: 360px;
    min-height: 140px;
  }
  .imp-textarea {
    min-height: 150px;
  }
}

@container (max-width: 760px) {
  .page-actions {
    width: auto;
    margin-left: 0;
  }
  .page-actions .btn {
    flex: 0 0 auto;
  }
  .imp-params {
    padding: 13px 14px;
  }
  .imp-textarea {
    min-height: 132px;
    font-size: 11px;
  }
  /* 手机上别再套一层内部滚动：让整页自然滚，行多也不会卡住 */
  .imp-list {
    max-height: none;
  }
  .imp-preview {
    padding: 12px 12px 0;
  }
  .imp-sum {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .imp-sum .total {
    grid-column: 1 / -1;
  }
  .imp-list-head,
  .imp-row {
    grid-template-columns: 24px minmax(0, 1fr) 52px 68px;
    gap: 7px;
    padding: 8px 10px;
  }
  .imp-list-head .ttl-col,
  .imp-row .ttl-col {
    display: none;
  }
  .imp-actions {
    flex-wrap: wrap;
  }
  .imp-actions .dim {
    width: 100%;
    margin-bottom: 2px;
  }
  .imp-actions .btn {
    flex: 1;
  }
  .imp-result .btn {
    margin-left: 0;
  }
  .imp-file {
    max-width: 140px;
  }
}
@container (max-width: 420px) {
  .imp-list-head,
  .imp-row {
    grid-template-columns: minmax(0, 1fr) 46px 62px;
    gap: 6px;
  }
  .imp-list-head > span:first-child,
  .imp-row .n {
    display: none;
  }
  .imp-list-head span:nth-child(2) {
    white-space: nowrap;
  }
  .imp-row .host {
    font-size: 11px;
  }
}

</style>
