<template>
  <div class="adv-page">
    <div class="card adv-intro">
      <div>
        <h3>高级能力</h3>
        <p>源站组、负载均衡、四层代理等站点级能力直接读取云端实时配置；删除类操作会立即影响线上流量，请确认后再执行。</p>
      </div>
    </div>

    <div v-if="!panels.length" class="card">
      <div class="adv-empty">当前服务商暂无可在此管理的高级能力，请前往服务商控制台操作。</div>
    </div>

    <template v-else>
      <div class="adv-chips" role="tablist" aria-label="高级能力分类">
        <button
          v-for="(p, idx) in panels"
          :id="`adv-tab-${p.key}`"
          :key="p.key"
          type="button"
          role="tab"
          class="adv-chip"
          :aria-selected="activeKey === p.key"
          aria-controls="adv-panel"
          :tabindex="activeKey === p.key ? 0 : -1"
          :class="{ on: activeKey === p.key }"
          @click="selectPanel(p.key)"
          @keydown="onChipKey($event, idx)"
        >
          {{ p.label }}
        </button>
      </div>

      <div id="adv-panel" class="card tablecard" role="tabpanel" :aria-labelledby="activeKey ? `adv-tab-${activeKey}` : undefined">
        <div class="adv-head">
          <div class="adv-head-l">
            <h3>{{ activeDef?.label }}</h3>
            <span class="adv-sub">{{ totalText }}</span>
          </div>
          <div class="adv-actions">
            <AButton size="sm" :loading="loading" :disabled="loading" @click="load()"><RefreshOutline />刷新</AButton>
            <AButton
              v-if="activeDef?.create && canWrite"
              size="sm"
              variant="primary"
              :disabled="loading || saving"
              @click="openCreate"
            >
              <AddOutline />新建
            </AButton>
          </div>
        </div>

        <div v-if="loading && !rows.length" class="adv-loading">正在读取云端{{ activeDef?.label }}…</div>
        <div v-else-if="error" class="adv-error">
          <span>{{ error }}</span>
          <AButton size="sm" :loading="loading" @click="load()">重试</AButton>
        </div>
        <div v-else-if="!rows.length" class="adv-empty">云端暂无{{ activeDef?.label }}</div>
        <table v-else class="dtable">
          <thead>
            <tr>
              <th v-for="c in activeDef?.columns" :key="c.label">{{ c.label }}</th>
              <th v-if="canWrite" class="adv-col-op">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in rows" :key="activeDef!.idOf(r) || 'row-' + i">
              <td v-for="c in activeDef!.columns" :key="c.label" v-bind="cellAttrs(c)" :title="c.value(r)">{{ c.value(r) }}</td>
              <td v-if="canWrite" class="adv-col-op" data-l="操作">
                <button
                  type="button"
                  class="adv-del"
                  :disabled="removing"
                  :aria-label="`删除 ${activeDef?.columns[0]?.value(r) || activeDef?.idOf(r) || ''}`"
                  @click="askRemove(r)"
                >
                  删除
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <div v-if="total > size" class="adv-pager">
          <span>共 {{ total }} 条 · 第 {{ page }} / {{ pages }} 页</span>
          <div class="adv-pager-btns">
            <AButton size="sm" :disabled="page <= 1 || loading" @click="go(page - 1)">上一页</AButton>
            <AButton size="sm" :disabled="page >= pages || loading" @click="go(page + 1)">下一页</AButton>
          </div>
        </div>
      </div>
    </template>

    <AppModal
      v-if="createOpen && activeDef?.create"
      :title="`新建${activeDef.label}`"
      :subtitle="`在 ${siteName || '当前站点'} 下创建${activeDef.label}，保存后立即下发到云端。`"
      :icon="AddOutline"
      :busy="saving"
      @close="createOpen = false"
    >
      <div v-for="f in activeDef.create.fields" :key="f.key" class="field">
        <label>{{ f.label }}<span v-if="f.required" class="req">*</span></label>
        <div class="control">
          <select v-if="f.type === 'select'" v-model="form[f.key]">
            <option v-for="o in f.options || []" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
          <textarea v-else-if="f.type === 'textarea'" v-model="form[f.key]" :placeholder="f.placeholder" rows="5" />
          <input v-else v-model="form[f.key]" :placeholder="f.placeholder" />
        </div>
      </div>
      <template #foot>
        <span class="left">保存后会同步到云端并写入审计日志</span>
        <AButton :disabled="saving" @click="createOpen = false">取消</AButton>
        <AButton variant="primary" :loading="saving" :disabled="saving" @click="submitCreate">创建</AButton>
      </template>
    </AppModal>

    <ConfirmDialog
      v-if="removeTarget"
      danger
      :title="`删除${activeDef?.label || ''}`"
      :message="`确认删除 ${removeName}？该操作会直接删除云端配置，且无法撤销。`"
      :confirm-text="'删除'"
      :busy="removing"
      @close="removeTarget = null"
      @confirm="doRemove"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { AddOutline, RefreshOutline } from '@vicons/ionicons5';
import AButton from './AButton.vue';
import AppModal from './AppModal.vue';
import ConfirmDialog from './ConfirmDialog.vue';
import { api } from '../../api';
import { toast } from '../toast';

const props = defineProps<{
  aid: number | string;
  zoneId: string;
  routeName: string;
  siteName?: string;
  canWrite: boolean;
}>();

interface PanelField {
  key: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  type?: 'text' | 'textarea' | 'select';
  options?: Array<{ label: string; value: string }>;
  defaultValue?: string;
}

interface PanelDef {
  key: string;
  label: string;
  cap: string;
  path: string;
  paged?: boolean;
  idOf: (r: any) => string;
  columns: Array<{ label: string; value: (r: any) => string }>;
  create?: {
    fields: PanelField[];
    build: (form: Record<string, string>) => Record<string, any>;
  };
}

const pick = (r: any, ...keys: string[]): any => {
  for (const k of keys) {
    const v = r?.[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return '';
};
const show = (v: any, fallback = '—'): string => {
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (Array.isArray(v)) return String(v.length);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
const countOf = (v: any): string => (Array.isArray(v) ? `${v.length} 条` : '—');
// 移动端卡片化时用 data-l 显示列名；列定义是动态的，单独由函数绑定，
// 保证与桌面表头（同为 c.label）一致。
const cellAttrs = (c: { label: string }) => ({ 'data-l': c.label });

const DEFS: PanelDef[] = [
  {
    key: 'originGroups',
    label: '源站组',
    cap: 'originGroup',
    path: 'origin-groups',
    idOf: (r) => String(pick(r, 'groupId', 'GroupId', 'Id', 'PoolId')),
    columns: [
      { label: '名称', value: (r) => show(pick(r, 'name', 'Name')) },
      { label: '类型', value: (r) => show(pick(r, 'type', 'Type')) },
      { label: '源站记录', value: (r) => countOf(pick(r, 'records', 'Records', 'Origins', 'OriginList')) },
      { label: '回源 Host', value: (r) => show(pick(r, 'hostHeader', 'HostHeader')) },
    ],
  },
  {
    key: 'loadBalancers',
    label: '负载均衡',
    cap: 'loadBalancer',
    path: 'load-balancers',
    idOf: (r) => String(pick(r, 'instanceId', 'InstanceId', 'Id')),
    columns: [
      { label: '名称', value: (r) => show(pick(r, 'name', 'Name')) },
      { label: '类型', value: (r) => show(pick(r, 'type', 'Type')) },
      { label: '源站组', value: (r) => countOf(pick(r, 'originGroups', 'DefaultPools', 'OriginGroupHealthStatus')) },
      { label: '实例 ID', value: (r) => show(pick(r, 'instanceId', 'InstanceId', 'Id')) },
    ],
  },
  {
    key: 'l4',
    label: '四层代理',
    cap: 'l4',
    path: 'l4-proxies',
    idOf: (r) => String(pick(r, 'proxyId', 'ProxyId', 'ApplicationId', 'Id')),
    columns: [
      { label: '名称', value: (r) => show(pick(r, 'name', 'Name', 'ProxyName', 'RecordName')) },
      { label: '区域', value: (r) => show(pick(r, 'area', 'Area')) },
      { label: '状态', value: (r) => show(pick(r, 'status', 'Status')) },
      { label: '代理 ID', value: (r) => show(pick(r, 'proxyId', 'ProxyId', 'ApplicationId', 'Id')) },
    ],
    create: {
      fields: [{ key: 'name', label: '代理名称', required: true, placeholder: '例如 game-udp' }],
      build: (f) => ({ name: String(f.name || '').trim() }),
    },
  },
  {
    key: 'alias',
    label: '别称域名',
    cap: 'aliasDomain',
    path: 'alias-domains',
    idOf: (r) => String(pick(r, 'aliasName', 'AliasName')),
    columns: [
      { label: '别称域名', value: (r) => show(pick(r, 'aliasName', 'AliasName')) },
      { label: '目标域名', value: (r) => show(pick(r, 'targetName', 'TargetName')) },
      { label: '证书', value: (r) => show(pick(r, 'certType', 'CertType')) },
      { label: '状态', value: (r) => show(pick(r, 'status', 'Status')) },
    ],
    create: {
      fields: [
        { key: 'aliasName', label: '别称域名', required: true, placeholder: 'cdn.example.com' },
        { key: 'targetName', label: '目标域名', required: true, placeholder: 'target.example.com' },
        {
          key: 'certType',
          label: '证书类型',
          type: 'select',
          defaultValue: 'none',
          options: [
            { label: '不绑定证书（none）', value: 'none' },
            { label: '托管证书（hosting）', value: 'hosting' },
          ],
        },
      ],
      build: (f) => ({
        aliasName: String(f.aliasName || '').trim(),
        targetName: String(f.targetName || '').trim(),
        certType: String(f.certType || 'none'),
      }),
    },
  },
  {
    key: 'errorPages',
    label: '自定义错误页',
    cap: 'customErrorPage',
    path: 'error-pages',
    idOf: (r) => String(pick(r, 'PageId', 'pageId', 'Id')),
    columns: [
      { label: '名称', value: (r) => show(pick(r, 'Name', 'name')) },
      { label: '内容类型', value: (r) => show(pick(r, 'ContentType', 'contentType')) },
      { label: '说明', value: (r) => show(pick(r, 'Description', 'description')) },
      { label: '页面 ID', value: (r) => show(pick(r, 'PageId', 'pageId', 'Id')) },
    ],
    create: {
      fields: [
        { key: 'name', label: '页面名称', required: true, placeholder: '例如 503 维护页' },
        {
          key: 'contentType',
          label: '内容类型',
          type: 'select',
          defaultValue: 'text/html',
          options: [
            { label: 'text/html', value: 'text/html' },
            { label: 'application/json', value: 'application/json' },
            { label: 'text/plain', value: 'text/plain' },
          ],
        },
        { key: 'content', label: '页面内容', type: 'textarea', placeholder: '<h1>服务维护中</h1>' },
      ],
      build: (f) => ({
        name: String(f.name || '').trim(),
        contentType: String(f.contentType || 'text/html'),
        content: String(f.content || ''),
      }),
    },
  },
  {
    key: 'realtimeLogs',
    label: '实时日志任务',
    cap: 'realtimeLogs',
    path: 'logs/realtime',
    idOf: (r) => String(pick(r, 'TaskId', 'taskId')),
    columns: [
      { label: '任务名称', value: (r) => show(pick(r, 'TaskName', 'taskName')) },
      { label: '日志类型', value: (r) => show(pick(r, 'LogType', 'logType')) },
      { label: '投递类型', value: (r) => show(pick(r, 'TaskType', 'taskType')) },
      { label: '状态', value: (r) => show(pick(r, 'Status', 'status')) },
    ],
  },
  {
    key: 'functions',
    label: '边缘函数',
    cap: 'functions',
    path: 'functions',
    paged: false,
    idOf: (r) => String(pick(r, 'FunctionId', 'functionId', 'Id')),
    columns: [
      { label: '名称', value: (r) => show(pick(r, 'Name', 'name', 'Description', 'description')) },
      { label: '状态', value: (r) => show(pick(r, 'Status', 'status')) },
      { label: '函数 ID', value: (r) => show(pick(r, 'FunctionId', 'functionId', 'Id')) },
      { label: '更新时间', value: (r) => show(pick(r, 'UpdateTime', 'updateTime')) },
    ],
  },
  {
    key: 'kv',
    label: 'KV 命名空间',
    cap: 'kv',
    path: 'kv/namespaces',
    idOf: (r) => String(pick(r, 'Namespace', 'namespace')),
    columns: [
      { label: '命名空间', value: (r) => show(pick(r, 'Namespace', 'namespace')) },
      { label: '备注', value: (r) => show(pick(r, 'Remark', 'remark')) },
    ],
    create: {
      fields: [
        { key: 'namespace', label: '命名空间', required: true, placeholder: '例如 prod-config' },
        { key: 'remark', label: '备注', placeholder: '可选，便于识别用途' },
      ],
      build: (f) => ({ namespace: String(f.namespace || '').trim(), remark: String(f.remark || '').trim() }),
    },
  },
];

const fallbackCaps: Record<string, Record<string, boolean>> = {
  tencent_edgeone: {
    originGroup: true,
    loadBalancer: true,
    l4: true,
    aliasDomain: true,
    customErrorPage: true,
    realtimeLogs: true,
    functions: true,
    kv: true,
  },
  aliyun_esa: { originGroup: true, loadBalancer: true, l4: true },
};

const caps = ref<Record<string, boolean>>({});
const activeKey = ref('');
const rows = ref<any[]>([]);
const total = ref(0);
const page = ref(1);
const size = 20;
const loading = ref(false);
const error = ref('');

const createOpen = ref(false);
const saving = ref(false);
const form = reactive<Record<string, string>>({});
const removeTarget = ref<any>(null);
const removing = ref(false);

const base = computed(() => `/cdn/accounts/${props.aid}`);
const panels = computed(() => DEFS.filter((d) => !!caps.value[d.cap]));
const activeDef = computed(() => panels.value.find((d) => d.key === activeKey.value) || null);
const pages = computed(() => Math.max(1, Math.ceil(total.value / size)));
const totalText = computed(() => (loading.value && !rows.value.length ? '读取中…' : `共 ${total.value} 条`));
const removeName = computed(() => {
  const r = removeTarget.value;
  if (!r || !activeDef.value) return '';
  return activeDef.value.idOf(r) || '该配置';
});

function applyFallback() {
  caps.value = { ...(fallbackCaps[props.routeName] || {}) };
}

let capsSeq = 0;
async function loadCaps() {
  const my = ++capsSeq;
  try {
    const res: any = await api('GET', '/cdn/providers');
    if (my !== capsSeq) return;
    const row = res?.code === 0 ? res.data?.[props.routeName] : null;
    const got = row?.capabilities;
    if (got && Object.values(got).some((v) => v === true)) caps.value = { ...(got as Record<string, boolean>) };
    else applyFallback();
  } catch {
    if (my === capsSeq) applyFallback();
  }
}

let loadSeq = 0;
async function load() {
  const def = activeDef.value;
  if (!def || !props.zoneId) return;
  const my = ++loadSeq;
  loading.value = true;
  error.value = '';
  try {
    const res: any =
      def.paged === false
        ? await api('GET', `${base.value}/${def.path}`, { zoneId: props.zoneId }, { force: true })
        : await api('GET', `${base.value}/${def.path}`, { zoneId: props.zoneId, page: page.value, size }, { force: true });
    if (my !== loadSeq) return;
    if (Number(res?.code) !== 0) throw new Error(String(res?.msg || '读取失败'));
    const data = res.data;
    let list: any[];
    let nextTotal: number;
    if (def.paged === false) {
      list = Array.isArray(data) ? data : Array.isArray(data?.list) ? data.list : [];
      nextTotal = list.length;
    } else {
      list = Array.isArray(data?.list) ? data.list : Array.isArray(data) ? data : [];
      nextTotal = Number(data?.total ?? list.length);
    }
    const maxPage = Math.max(1, Math.ceil(nextTotal / size));
    // 末页删空后自动回退到最后一页，避免停在空页看起来像「云端暂无数据」
    if (def.paged !== false && page.value > maxPage) {
      page.value = maxPage;
      loading.value = false;
      return load();
    }
    rows.value = list;
    total.value = nextTotal;
  } catch (e: any) {
    if (my !== loadSeq) return;
    error.value = e?.message || '读取失败，请稍后重试';
    rows.value = [];
    total.value = 0;
  } finally {
    if (my === loadSeq) loading.value = false;
  }
}

function selectPanel(key: string) {
  if (activeKey.value === key) return;
  activeKey.value = key;
  page.value = 1;
  rows.value = [];
  total.value = 0;
  error.value = '';
  void load();
}

function onChipKey(e: KeyboardEvent, idx: number) {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(e.key)) return;
  const len = panels.value.length;
  if (!len) return;
  e.preventDefault();
  let next = idx;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % len;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + len) % len;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = len - 1;
  const key = panels.value[next].key;
  selectPanel(key);
  nextTick(() => {
    const el = document.getElementById(`adv-tab-${key}`);
    if (el) el.focus();
  });
}

function go(next: number) {
  if (next < 1 || next > pages.value) return;
  page.value = next;
  void load();
}

function openCreate() {
  const def = activeDef.value;
  if (!def?.create) return;
  for (const k of Object.keys(form)) delete form[k];
  for (const f of def.create.fields) form[f.key] = f.defaultValue || '';
  createOpen.value = true;
}

async function submitCreate() {
  const def = activeDef.value;
  if (!def?.create || saving.value) return;
  for (const f of def.create.fields) {
    if (f.required && !String(form[f.key] || '').trim()) {
      toast.warn(`请填写${f.label}`);
      return;
    }
  }
  saving.value = true;
  try {
    const body = { zoneId: props.zoneId, ...def.create.build({ ...form }) };
    const res: any = await api('POST', `${base.value}/${def.path}`, body);
    if (Number(res?.code) !== 0) throw new Error(String(res?.msg || '创建失败'));
    toast.ok(`${def.label}已创建`);
    createOpen.value = false;
    page.value = 1;
    await load();
  } catch (e: any) {
    toast.error(e?.message || '创建失败');
  } finally {
    saving.value = false;
  }
}

function askRemove(row: any) {
  removeTarget.value = row;
}

async function doRemove() {
  const def = activeDef.value;
  const target = removeTarget.value;
  if (!def || !target || removing.value) return;
  const id = def.idOf(target);
  if (!id) {
    toast.warn('该条目缺少唯一标识，无法删除');
    removeTarget.value = null;
    return;
  }
  removing.value = true;
  try {
    const res: any = await api('DELETE', `${base.value}/${def.path}/${encodeURIComponent(id)}`, { zoneId: props.zoneId });
    if (Number(res?.code) !== 0) throw new Error(String(res?.msg || '删除失败'));
    toast.ok('已删除');
    removeTarget.value = null;
    await load();
  } catch (e: any) {
    toast.error(e?.message || '删除失败');
  } finally {
    removing.value = false;
  }
}

onMounted(async () => {
  await loadCaps();
  if (panels.value.length) {
    activeKey.value = panels.value[0].key;
    await load();
  }
});

watch(
  () => [props.zoneId, props.routeName, props.aid] as const,
  async ([zone, route, aid], [oldZone, oldRoute, oldAid]) => {
    if (zone === oldZone && route === oldRoute && aid === oldAid) {
      return;
    }
    // 切换站点 / 路由时关闭残留弹窗并清空未提交表单，避免把旧表单提交到新站点
    createOpen.value = false;
    removeTarget.value = null;
    for (const k of Object.keys(form)) delete form[k];
    page.value = 1;
    await loadCaps();
    if (panels.value.length) {
      if (!panels.value.some((p) => p.key === activeKey.value)) activeKey.value = panels.value[0].key;
      rows.value = [];
      total.value = 0;
      await load();
    } else {
      activeKey.value = '';
      rows.value = [];
      total.value = 0;
    }
  },
);
</script>

<style scoped>
.adv-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.adv-intro {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 18px;
}
.adv-intro > div {
  min-width: 0;
}
.adv-intro h3 {
  margin: 0 0 4px;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text);
}
.adv-intro p {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-3);
}
.adv-scope {
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
}
.adv-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.adv-chip {
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}
.adv-chip:hover {
  color: var(--text);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}
.adv-chip.on {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  font-weight: 600;
}
.adv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 18px;
  border-bottom: 1px solid var(--line);
}
.adv-head-l {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.adv-head-l h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text);
}
.adv-sub {
  font-size: 11.5px;
  color: var(--text-3);
}
.adv-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.adv-col-op {
  width: 92px;
  text-align: right;
}
.adv-del {
  border: 0;
  background: transparent;
  color: var(--danger);
  font-size: 12px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
}
.adv-del:hover:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 10%, transparent);
}
.adv-del:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.adv-loading,
.adv-empty,
.adv-error {
  padding: 26px 18px;
  font-size: 12.5px;
  color: var(--text-3);
  text-align: center;
}
.adv-error {
  color: var(--danger);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
}
.adv-pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 18px;
  border-top: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--text-3);
}
.adv-pager-btns {
  display: flex;
  gap: 6px;
}
.adv-page :deep(.dtable td) {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.adv-page :deep(.field) {
  margin-bottom: 12px;
}

@media (max-width: 760px) {
  .adv-page :deep(.dtable td) {
    white-space: normal;
    max-width: 100%;
  }
  .adv-page :deep(.dtable td.adv-col-op) {
    justify-content: flex-end;
    width: auto;
  }
  .adv-page :deep(.dtable td.adv-col-op::before) {
    display: none;
  }
}
</style>
