<template>
  <section class="view is-active" data-view="esa-console">
    <TopProgress :active="loading || bootLoading" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />服务商 / 阿里云 ESA 接口控制台</div>
        <h1>ESA 接口控制台</h1>
        <p>阿里云 ESA 官方 2024-09-10 版 OpenAPI 的通用入口：{{ catalog ? `目录里的 ${actionTotal} 个接口` : '目录里的接口' }}都能在这里按参数调用，用于补充页面尚未封装的能力。</p>
      </div>
      <div class="page-actions">
        <label class="esa-select">
          <select v-model.number="aid" @change="loadCatalog" :disabled="loading || bootLoading || !accounts.length">
            <option :value="0">{{ accounts.length ? '请选择 ESA 账户' : '暂无阿里云 ESA 账户' }}</option>
            <option v-for="a in accounts" :key="a.id" :value="Number(a.id)">{{ a.name }}</option>
          </select>
          <ChevronDownOutline />
        </label>
      </div>
    </div>

    <div v-if="bootLoading" class="card esa-loading" aria-busy="true">
      <span class="sk-b esa-m-line" /><span class="sk-b esa-m-line" /><span class="sk-b esa-m-line" />
    </div>

    <div v-else-if="accountsError" class="card empty-state">
      <WarningOutline />
      <div>读取 ESA 账户失败</div>
      <span>{{ accountsError }}</span>
      <AButton size="sm" variant="primary" :loading="bootLoading" @click="loadAccounts">重新加载</AButton>
    </div>

    <div v-else-if="!accounts.length" class="card empty-state">
      <ServerOutline />
      <div>还没有阿里云 ESA 账户</div>
      <span>请先到「服务商」添加一个阿里云 ESA 账户，再回来调用 OpenAPI。</span>
      <AButton size="sm" variant="primary" @click="goProviders">去添加服务商</AButton>
    </div>

    <div v-else-if="!aid" class="card empty-state">
      <CloudOutline />
      <div>先选择一个 ESA 账户</div>
      <span>选定后即可加载该账户可用的接口目录；请求会使用账户凭据发出。</span>
    </div>

    <div v-else-if="catalogError" class="card empty-state">
      <WarningOutline />
      <div>加载接口目录失败</div>
      <span>{{ catalogError }}</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="loadCatalog">重新加载</AButton>
    </div>

    <div v-else-if="loading" class="card esa-loading">
      <span class="sk-b esa-m-line" /><span class="sk-b esa-m-line" /><span class="sk-b esa-m-line" />
    </div>

    <div v-else class="esa-grid">
      <aside class="card esa-side">
        <div class="esa-search">
          <SearchOutline />
          <input v-model="search" placeholder="搜索接口名、标题或说明…" />
        </div>
        <div class="esa-side-meta">
          共 {{ actionTotal }} 个接口<template v-if="search.trim()"> · 匹配 {{ matched.length }} 个</template>
          <template v-if="matched.length > shown.length">，当前显示前 {{ shown.length }} 个</template>
        </div>
        <div v-if="!matched.length" class="esa-empty">没有匹配的接口</div>
        <div v-else class="esa-list">
          <button
            v-for="a in shown"
            :key="a.name"
            type="button"
            class="esa-item"
            :class="{ on: selected === a.name }"
            @click="pick(a.name)"
          >
            <span class="esa-item-top">
              <b>{{ a.title }}</b>
              <span class="chip" :class="a.op === 'read' ? 'info' : 'warn'">{{ a.op === 'read' ? '只读' : '写入' }}</span>
            </span>
            <span class="esa-item-name mono">{{ a.name }}</span>
            <span class="esa-item-path">{{ a.path.join(' / ') }}</span>
          </button>
          <button v-if="matched.length > shown.length" type="button" class="linkbtn esa-more" @click="loadMore">
            再显示 {{ Math.min(120, matched.length - shown.length) }} 个（共匹配 {{ matched.length }} 个）
          </button>
        </div>
      </aside>

      <main ref="mainRef" class="card esa-main">
        <div v-if="!meta" class="esa-empty esa-main-empty">
          <CloudOutline />
          <div>从左侧选择一个接口</div>
          <span>也可以直接搜索接口名称，例如 ListSites、DescribePurgeTasks。</span>
        </div>
        <template v-else>
          <div class="esa-head">
            <div>
              <h2>{{ meta.title }}</h2>
              <div class="esa-sub">
                <code>{{ selected }}</code>
                <span>·</span>
                <span>{{ meta.method }}</span>
                <span>·</span>
                <span>{{ meta.path.join(' / ') }}</span>
              </div>
            </div>
            <div class="esa-tags">
              <span class="chip" :class="meta.op === 'read' ? 'info' : 'warn'">{{ meta.op === 'read' ? '只读' : '写入' }}</span>
              <span v-if="meta.deprecated" class="chip danger">已弃用</span>
            </div>
          </div>
          <p v-if="meta.summary" class="esa-summary">{{ cleanMd(meta.summary) }}</p>
          <div v-if="meta.op !== 'read' || meta.deprecated" class="esa-warn">
            {{ meta.op !== 'read' ? '写入类接口会真实修改阿里云 ESA 配置，执行前会再次确认。' : '该接口已标记为弃用，仍可执行但后续可能下线。' }}
            <template v-if="meta.deprecated && meta.op !== 'read'">请在确认框中核对参数后再执行。</template>
          </div>
          <div v-if="!isAdmin" class="esa-warn">当前账号不是管理员，只能浏览接口目录；执行接口需要管理员权限。</div>

          <div class="esa-section">
            <h3>请求参数（{{ meta.params.length }}）</h3>
            <div v-if="!meta.params.length" class="esa-hint">该接口没有请求参数，直接执行即可。</div>
            <div v-else class="esa-params">
              <div v-for="p in shownParams" :key="p.name" class="esa-param">
                <div class="esa-param-head">
                  <code>{{ p.name }}</code>
                  <span class="chip neutral">{{ p.type }}</span>
                  <span v-if="p.required" class="esa-req">必填</span>
                  <span class="esa-param-desc">{{ cleanMd(p.desc) }}</span>
                </div>
              </div>
            </div>
            <button v-if="meta.params.length > 4" type="button" class="linkbtn esa-more" @click="paramsAll = !paramsAll">
              {{ paramsAll ? '收起参数' : `展开全部 ${meta.params.length} 个参数` }}
            </button>
          </div>

          <div class="esa-section">
            <div class="esa-form-head">
              <h3>参数 JSON</h3>
              <button class="linkbtn" @click="fillExample">填入示例值</button>
            </div>
            <textarea v-model="paramsText" class="esa-json" rows="10" spellcheck="false" placeholder='{ "SiteId": "1234567890" }' />
            <div class="esa-hint">键名必须与接口参数一致；空字符串会被忽略；{{ aid ? '请求会使用所选账户的凭据。' : '' }}</div>
          </div>

          <div class="esa-actions">
            <AButton
              variant="primary"
              :loading="running"
              :disabled="running || !selected || !isAdmin"
              @click="requestRun"
            >
              执行接口
            </AButton>
            <button type="button" class="linkbtn" @click="resetParams">重置为示例</button>
            <span v-if="err" class="esa-err">{{ err }}</span>
          </div>

          <div v-if="result !== null" class="esa-section">
            <div class="esa-form-head">
              <h3>返回结果</h3>
              <button class="linkbtn" @click="copyResult">复制 JSON</button>
            </div>
            <pre class="esa-result">{{ resultText }}</pre>
          </div>
        </template>
      </main>
    </div>

    <ConfirmDialog
      v-if="confirmRun && meta"
      danger
      :title="`执行${meta.op === 'read' ? '' : '写入'}接口 ${selected}`"
      :message="confirmMessage"
      confirm-text="确认执行"
      :busy="running"
      @close="confirmRun = false"
      @confirm="confirmExecute"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ChevronDownOutline, CloudOutline, SearchOutline, ServerOutline, WarningOutline } from '@vicons/ionicons5';
import AButton from '../components/AButton.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import TopProgress from '../components/TopProgress.vue';
import { api, getUser } from '../../api';
import { toast } from '../toast';

interface EsaParam {
  name: string;
  type: string;
  required: boolean;
  desc?: string;
  example?: string;
}
interface EsaAction {
  title: string;
  summary: string;
  method: string;
  op: string;
  deprecated: boolean;
  path: string[];
  params: EsaParam[];
}
interface EsaCatalog {
  version: string;
  actions: Record<string, EsaAction>;
}

const router = useRouter();
const accounts = ref<any[]>([]);
const aid = ref(0);
const bootLoading = ref(true);
const accountsError = ref('');
const loading = ref(false);
const catalogError = ref('');
const catalog = ref<EsaCatalog | null>(null);
const search = ref('');
const selected = ref('');
const paramsText = ref('{}');
const paramsAll = ref(false);
const running = ref(false);
const err = ref('');
const result = ref<any>(null);
const confirmRun = ref(false);
const pendingParams = ref<Record<string, any>>({});
const mainRef = ref<HTMLElement | null>(null);
const isAdmin = computed(() => Number(getUser()?.level || 0) >= 2);

const actionTotal = computed(() => Object.keys(catalog.value?.actions || {}).length);
const meta = computed<EsaAction | null>(() => catalog.value?.actions[selected.value] || null);
const shownParams = computed(() => {
  const all = meta.value?.params || [];
  return paramsAll.value ? all : all.slice(0, 4);
});
const confirmMessage = computed(() => {
  const m = meta.value;
  if (!m) return '';
  let summary = '';
  try {
    summary = JSON.stringify(pendingParams.value);
  } catch {
    summary = '';
  }
  if (summary.length > 180) summary = `${summary.slice(0, 180)}…`;
  if (m.op === 'read') return `该接口为只读查询，不会修改阿里云 ESA 配置。请求参数：${summary || '{}'}`;
  return `该接口会真实修改阿里云 ESA 配置，且无法自动回滚。请求参数：${summary || '{}'}`;
});

const matched = computed(() => {
  const q = search.value.trim().toLowerCase();
  const entries = Object.entries(catalog.value?.actions || {});
  const out: Array<{ name: string } & EsaAction> = [];
  for (const [name, a] of entries) {
    if (q) {
      const hay = `${name} ${a.title} ${a.summary || ''} ${(a.path || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push({ name, ...a });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
});
const visibleCount = ref(120);
const shown = computed(() => matched.value.slice(0, visibleCount.value));
watch(search, () => {
  visibleCount.value = 120;
});
function loadMore() {
  visibleCount.value += 120;
}

/** 目录抓取自官方文档，保留了不少 Markdown / 站内链接语法，展示前做轻量清洗 */
function cleanMd(v: string | undefined): string {
  return String(v || '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/~~[^~\s]*~~/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '· ')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const resultText = computed(() => {
  if (result.value === null) return '';
  try {
    return JSON.stringify(result.value, null, 2);
  } catch {
    return String(result.value);
  }
});

function goProviders() {
  router.push('/v2/providers?cap=cdn');
}

async function loadAccounts() {
  bootLoading.value = true;
  accountsError.value = '';
  try {
    const res = await api<any>('GET', '/cdn/accounts', undefined, { force: true });
    if (res?.code !== 0) throw new Error(res?.msg || '读取账户失败');
    accounts.value = (Array.isArray(res.data) ? res.data : []).filter((a: any) => a.type === 'aliyun_esa');
    aid.value = Number(accounts.value[0]?.id || 0);
    if (aid.value) await loadCatalog();
  } catch (e: any) {
    accounts.value = [];
    aid.value = 0;
    accountsError.value = e?.message || '读取账户失败，请检查网络或服务状态后重试';
  } finally {
    bootLoading.value = false;
  }
}

let catalogSeq = 0;
async function loadCatalog() {
  const my = ++catalogSeq;
  catalog.value = null;
  selected.value = '';
  paramsText.value = '{}';
  paramsAll.value = false;
  result.value = null;
  err.value = '';
  catalogError.value = '';
  confirmRun.value = false;
  if (!aid.value) return;
  loading.value = true;
  try {
    // 接口目录随后端版本固定，前端缓存 1 小时，避免每次进入页面都重新下载 300KB+ 的目录
    const res = await api<any>('GET', `/cdn/accounts/${aid.value}/esa/catalog`, undefined, { cache: 60 * 60 * 1000 });
    if (my !== catalogSeq) return;
    if (res?.code !== 0) throw new Error(res?.msg || '加载接口目录失败');
    catalog.value = res.data;
  } catch (e: any) {
    if (my !== catalogSeq) return;
    catalogError.value = e?.message || '加载接口目录失败';
    toast.error(catalogError.value);
  } finally {
    if (my === catalogSeq) loading.value = false;
  }
}

function pick(name: string) {
  selected.value = name;
  result.value = null;
  err.value = '';
  paramsAll.value = false;
  fillExample();
  // 窄屏下详情在主面板（列表下方），选完自动滚到主面板，避免用户看不到结果
  if (typeof window !== 'undefined' && window.innerWidth <= 900) {
    nextTick(() => mainRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
}

function exampleObject(): Record<string, any> {
  const out: Record<string, any> = {};
  for (const p of meta.value?.params || []) {
    if (!p.required) continue;
    if (p.example !== undefined && p.example !== '') {
      const num = p.example !== '' && /^-?\d+(\.\d+)?$/.test(String(p.example).trim()) && /integer|long|number/i.test(p.type);
      out[p.name] = num ? Number(p.example) : p.example;
    } else if (/integer|long|number/i.test(p.type)) out[p.name] = 0;
    else out[p.name] = '';
  }
  return out;
}

function fillExample() {
  paramsText.value = JSON.stringify(exampleObject(), null, 2);
}

function resetParams() {
  fillExample();
  err.value = '';
  result.value = null;
}

function parseParams(): Record<string, any> | null {
  const raw = paramsText.value.trim();
  if (!raw) return {};
  try {
    const params = JSON.parse(raw);
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('参数必须是 JSON 对象');
    return params;
  } catch (e: any) {
    err.value = `参数 JSON 格式错误：${e?.message || e}`;
    return null;
  }
}

function requestRun() {
  if (!selected.value || !aid.value || running.value) return;
  if (!isAdmin.value) {
    toast.warn('当前账号不是管理员，无法执行接口');
    return;
  }
  const params = parseParams();
  if (!params) return;
  err.value = '';
  const m = meta.value;
  if (m && (m.op !== 'read' || m.deprecated)) {
    pendingParams.value = params;
    confirmRun.value = true;
    return;
  }
  void execute(params);
}

async function confirmExecute() {
  if (running.value) return;
  const params = pendingParams.value;
  await execute(params);
  confirmRun.value = false;
}

async function execute(params: Record<string, any>) {
  if (!selected.value || !aid.value || running.value) return;
  running.value = true;
  result.value = null;
  err.value = '';
  try {
    const res = await api<any>('POST', `/cdn/accounts/${aid.value}/esa/actions`, { action: selected.value, params });
    if (res?.code !== 0) throw new Error(res?.msg || '执行失败');
    result.value = res.data ?? null;
    toast.ok('接口调用成功');
  } catch (e: any) {
    err.value = e?.message || '执行失败';
    toast.error(err.value);
  } finally {
    running.value = false;
  }
}

async function copyResult() {
  const text = resultText.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast.ok('已复制返回结果');
  } catch {
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(el);
      if (ok) toast.ok('已复制返回结果');
      else toast.warn('浏览器未授权剪贴板，请手动复制');
    } catch {
      toast.warn('浏览器未授权剪贴板，请手动复制');
    }
  }
}

onMounted(() => {
  void loadAccounts();
});
</script>

<style scoped>
.esa-select {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 36px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface-2);
  padding: 0 30px 0 12px;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}
.esa-select:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}
.esa-select select {
  appearance: none;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
  padding: 0 6px 0 0;
  min-width: 180px;
  cursor: pointer;
}
.esa-select svg {
  position: absolute;
  right: 10px;
  width: 12px;
  height: 12px;
  stroke: var(--text-4);
  fill: none;
  pointer-events: none;
}
.esa-grid {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.esa-side {
  padding: 12px;
  position: sticky;
  top: 12px;
  max-height: calc(100vh - 140px);
  display: flex;
  flex-direction: column;
  min-height: 240px;
}
.esa-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface-2);
}
.esa-search svg {
  width: 14px;
  height: 14px;
  stroke: var(--text-4);
  fill: none;
  flex: 0 0 auto;
}
.esa-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
}
.esa-side-meta {
  margin: 8px 2px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-3);
}
.esa-list {
  overflow: auto;
  flex: 1;
  margin: 0 -4px;
  padding: 0 4px;
}
.esa-item {
  width: 100%;
  text-align: left;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  padding: 8px 9px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.esa-item:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.esa-item.on {
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  border-color: color-mix(in srgb, var(--accent) 30%, transparent);
}
.esa-item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.esa-item-top b {
  font-size: 12px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.esa-item-top .chip {
  flex: 0 0 auto;
  font-size: 10px;
  padding: 1px 6px;
}
.esa-item-name {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: var(--text-2);
}
.esa-item-path {
  display: block;
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.esa-more {
  display: block;
  margin: 8px auto 2px;
  color: var(--accent);
}
.esa-main {
  padding: 18px;
  min-height: 320px;
}
.esa-empty {
  padding: 16px 8px;
  text-align: center;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.7;
}
.esa-main-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 60px 16px;
}
.esa-main-empty svg {
  width: 28px;
  height: 28px;
  stroke: var(--text-4);
  fill: none;
}
.esa-main-empty div {
  font-size: 13px;
  color: var(--text-2);
}
.esa-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.esa-head h2 {
  margin: 0;
  font-size: 16px;
}
.esa-sub {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 5px;
  font-size: 11px;
  color: var(--text-3);
  align-items: center;
}
.esa-sub code {
  color: var(--text-2);
  font-size: 11px;
}
.esa-tags {
  display: flex;
  gap: 6px;
}
.esa-summary {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-2);
}
.esa-warn {
  margin-top: 10px;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--warn) 28%, transparent);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  font-size: 11.5px;
  color: var(--text-2);
}
.esa-section {
  margin-top: 16px;
}
.esa-section h3 {
  margin: 0 0 8px;
  font-size: 12.5px;
}
.esa-form-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.esa-form-head h3 {
  margin: 0;
}
.esa-params {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}
.esa-param {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
}
.esa-param:last-child {
  border-bottom: 0;
}
.esa-param-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  font-size: 11.5px;
}
.esa-param-head code {
  color: var(--text);
  font-weight: 600;
}
.esa-req {
  color: var(--danger);
  font-size: 10.5px;
}
.esa-param-desc {
  color: var(--text-3);
  flex: 1 1 100%;
  line-height: 1.55;
  font-size: 11px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.esa-json,
.esa-result {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  padding: 10px 12px;
}
.esa-json {
  resize: vertical;
  outline: none;
}
.esa-json:focus {
  border-color: var(--accent);
}
.esa-result {
  margin: 0;
  max-height: 360px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
.esa-hint {
  margin-top: 6px;
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.55;
}
.esa-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 14px;
}
.esa-err {
  font-size: 11.5px;
  color: var(--danger);
  line-height: 1.5;
}
.esa-loading {
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.esa-m-line {
  display: block;
  height: 36px;
  border-radius: 10px;
}

@media (max-width: 900px) {
  .esa-grid {
    grid-template-columns: 1fr;
  }
  .esa-side {
    position: static;
    max-height: 320px;
  }
}
</style>
