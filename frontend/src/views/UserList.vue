<template>
  <div class="app-stack">
    <PageHeader :title="t('userList.title')" :subtitle="t('userList.subtitle')">
      <template #actions>
        <n-button type="primary" @click="openAdd">
          <template #icon><n-icon :component="AddOutline" /></template>
          {{ t('userList.addUser') }}
        </n-button>
      </template>
    </PageHeader>
    <n-grid class="telemetry-row" :cols="isMobile ? 2 : 3" :x-gap="14" :y-gap="14" responsive="screen" item-responsive>
      <n-grid-item v-reveal class="d1"><TelemetryCard :label="t('common.total')" :value="pagination.itemCount" tone="primary" :icon="PeopleOutline" :caption="t('common.cumulative')" /></n-grid-item>
      <n-grid-item v-reveal class="d2"><TelemetryCard :label="t('common.admins')" :value="adminCount" tone="warning" :icon="ShieldCheckmarkOutline" :caption="t('common.cumulative')" /></n-grid-item>
      <n-grid-item v-reveal class="d3"><TelemetryCard :label="t('common.apiEnabled')" :value="apiCount" tone="success" :icon="KeyOutline" :caption="t('common.cumulative')" /></n-grid-item>
    </n-grid>
    <div class="app-toolbar">
      <n-input v-model:value="kw" :placeholder="t('userList.searchPlaceholder')" size="small" style="width: 220px" @keyup.enter="search" />
      <n-button type="primary" size="small" @click="search"><template #icon><n-icon :component="SearchOutline" /></template>{{ t('common.search') }}</n-button>
      <n-button size="small" @click="clearSearch"><template #icon><n-icon :component="RefreshOutline" /></template>{{ t('common.refresh') }}</n-button>
    </div>

    <n-card :bordered="false">
      <div class="app-panel">
        <div class="app-panel__head">
          <h3 class="app-panel__title">{{ t('userList.overview') }}</h3>
        </div>
        <OverviewStats
          :items="[
            { label: t('userList.normal'), value: normalCount, tone: 'success' },
            { label: t('userList.banned'), value: users.length - normalCount, tone: users.length - normalCount ? 'error' : 'default' },
            { label: t('userList.neverLogin'), value: neverLoginCount },
          ]"
        />
      </div>
      <div class="app-panel">
        <div class="app-panel__head">
          <h3 class="app-panel__title">{{ t('userList.listTitle') }}</h3>
        </div>
        <ResponsiveDataTable
          :columns="columns"
          :data="users"
          :loading="loadBusy"
          :pagination="pagination"
          :row-key="(row: any) => row.id"
          :empty-text="t('userList.empty')"
          :empty-description="t('userList.emptyHint')"
        />
      </div>
    </n-card>

    <n-modal v-model:show="showEdit" preset="card" :title="editingId ? t('userList.editTitle') : t('userList.addTitle')" :style="modalStyle" :mask-closable="false">
      <n-spin :show="editBusy">
      <n-form :label-placement="labelPlacement" :label-width="isMobile ? 'auto' : 110">
        <n-form-item :label="t('userList.username')" required>
          <n-input v-model:value="form.username" />
        </n-form-item>
        <n-form-item v-if="!editingId" :label="t('userList.password')" required>
          <n-input-group>
            <n-input v-model:value="form.password" type="password" show-password-on="click" />
            <n-button @click="genPassword">{{ t('userList.randomGenerate') }}</n-button>
          </n-input-group>
        </n-form-item>
        <n-form-item v-if="editingId" :label="t('userList.resetPassword')">
          <n-input v-model:value="form.repwd" type="password" show-password-on="click" :placeholder="t('userList.resetPasswordPlaceholder')" />
        </n-form-item>
        <n-form-item :label="t('userList.apiAccess')">
          <n-select v-model:value="form.is_api" :options="apiOptions" style="width: 160px" />
        </n-form-item>
        <n-form-item v-if="form.is_api === 1" :label="t('userList.apiKey')" required>
          <n-input-group>
            <n-input v-model:value="form.apikey" readonly />
            <n-button @click="genApikey">{{ t('userList.genApiKey') }}</n-button>
          </n-input-group>
        </n-form-item>
        <n-form-item v-if="reauthNeeded" :label="t('userList.loginPasswordConfirm')" required>
          <n-input v-model:value="form.confirmPassword" type="password" show-password-on="click" :placeholder="t('userList.loginPasswordConfirmHint')" />
        </n-form-item>
        <n-form-item :label="t('userList.level')">
          <n-select v-model:value="form.level" :options="levelOptions" style="width: 160px" />
        </n-form-item>
        <n-form-item v-if="form.level === 1" :label="t('userList.checkWholeDomain')">
          <n-switch v-model:value="form.check_whole" />
          <n-text depth="3" style="font-size: 12px; margin-left: 8px">{{ t('userList.checkWholeHint') }}</n-text>
        </n-form-item>
        <n-form-item v-if="form.level !== 2" :label="t('userList.statCache')">
          <n-switch v-model:value="form.stat_cache" />
          <n-text depth="3" style="font-size: 12px; margin-left: 8px">{{ t('userList.statCacheHint') }}</n-text>
        </n-form-item>
        <n-form-item v-if="form.level === 1" :label="t('userList.subPermission')">
          <div class="perm-list">
            <div v-for="(p, idx) in form.permission" :key="stableKey(p, idx)" class="perm-item">
              <div class="perm-row">
                <n-select v-model:value="p.domain" :options="domainOptions" :placeholder="t('userList.selectDomain')" filterable remote :loading="domainLoadBusy" @search="onDomainSearch" class="perm-domain" />
                <div class="perm-actions">
                  <n-select v-model:value="p.readonly" :options="modeOptions" class="perm-mode" />
                  <n-button size="small" type="error" quaternary @click="removePerm(idx)">{{ t('common.delete') }}</n-button>
                </div>
              </div>
              <n-input v-model:value="p.sub" :placeholder="t('userList.subPrefixPlaceholder')" />
              <n-date-picker v-model:value="p.expiretime" type="datetime" value-format="yyyy-MM-dd HH:mm:ss" clearable :placeholder="t('userList.expirePlaceholder')" style="width: 100%" />
            </div>
            <n-button class="perm-add" size="small" dashed @click="addPerm">{{ t('userList.addSubPermission') }}</n-button>
          </div>
        </n-form-item>
        <n-form-item v-if="form.level === 1" :label="t('userList.cdnPermission')">
          <div class="perm-list">
            <n-text depth="3" style="font-size: 12px; display: block; margin-bottom: 8px">{{ t('userList.cdnPermissionHint') }}</n-text>
            <div v-for="(p, idx) in form.cdn_permission" :key="stableKey(p, idx)" class="perm-item">
              <div class="perm-row">
                <n-select
                  v-model:value="p.domain"
                  :options="cdnDomainOptions"
                  :placeholder="t('userList.cdnDomainPlaceholder')"
                  filterable
                  tag
                  :loading="cdnOptionBusy"
                  class="perm-domain"
                />
                <div class="perm-actions">
                  <n-select v-model:value="p.aid" :options="cdnAidOptions" class="perm-mode" />
                  <n-button size="small" type="error" quaternary @click="removeCdnPerm(idx)">{{ t('common.delete') }}</n-button>
                </div>
              </div>
              <div class="perm-row">
                <n-checkbox v-model:checked="p.include_sub">{{ t('userList.cdnIncludeSub') }}</n-checkbox>
                <n-select v-model:value="p.readonly" :options="cdnModeOptions" class="perm-mode" />
              </div>
              <n-date-picker v-model:value="p.expiretime" type="datetime" value-format="yyyy-MM-dd HH:mm:ss" clearable :placeholder="t('userList.expirePlaceholder')" style="width: 100%" />
            </div>
            <n-button class="perm-add" size="small" dashed @click="addCdnPerm">{{ t('userList.addCdnPermission') }}</n-button>
          </div>
        </n-form-item>
      </n-form>
      </n-spin>
      <template #footer>
        <n-space justify="end">
          <n-button @click="showEdit = false">{{ t('common.close') }}</n-button>
          <n-button type="primary" :loading="saveBusy" :disabled="editBusy" @click="save">{{ t('common.save') }}</n-button>
        </n-space>
      </template>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useResponsive } from '../composables/useResponsive';
import { useI18n } from 'vue-i18n';
import { NButton, NCheckbox, NDatePicker, NInput, NTag, useMessage, useDialog } from 'naive-ui';
import { AddOutline, SearchOutline, RefreshOutline, PeopleOutline, ShieldCheckmarkOutline, KeyOutline } from '@vicons/ionicons5';
import { api, getUser } from '../api';
import PageHeader from '../components/PageHeader.vue';
import ResponsiveDataTable from '../components/ResponsiveDataTable.vue';
import TelemetryCard from '../components/TelemetryCard.vue';
import OverviewStats from '../components/OverviewStats.vue';
import { useAction } from '../composables/useAction';
import { stableKey } from '../lib/stableKey';

const message = useMessage();
const dialog = useDialog();
const { busy, run: guard } = useAction();
const { t } = useI18n();
const loadBusy = ref(false);
const users = ref<any[]>([]);
// 遥测统计（基于已加载列表计算）
const adminCount = computed(() => users.value.filter((u) => Number(u.level) === 2 || Number(u.is_super) === 1).length);
const apiCount = computed(() => users.value.filter((u) => Number(u.is_api) === 1).length);
const neverLoginCount = computed(() => users.value.filter((u) => !u.lasttime || String(u.lasttime).startsWith('0000')).length);
const normalCount = computed(() => users.value.filter((u) => u.status).length);
const currentUid = computed(() => Number(getUser()?.id || 0));
const page = ref(1);
const pageSize = ref(10);
const kw = ref('');

const showEdit = ref(false);
const editBusy = ref(false);
const editingId = ref<number | null>(null);
// 请求序号：慢网下先后打开两个用户时，旧响应不得覆盖新弹窗表单
let editSeq = 0;
const saveBusy = ref(false);
const form = reactive<any>({ username: '', password: '', repwd: '', is_api: 0, apikey: '', level: 1, check_whole: false, stat_cache: false, permission: [], cdn_permission: [], confirmPassword: '' });
watch(showEdit, (v) => {
  if (!v) {
    form.password = '';
    form.repwd = '';
    form.apikey = '';
    form.confirmPassword = '';
  }
});
const origApi = reactive({ is_api: 0, apikey: '' });
// 编辑前的等级：等级变更需要重输当前管理员密码（服务端会强制校验）
const origLevel = ref(1);
const legacyKeyChanged = computed(
  () =>
    !!editingId.value &&
    editingId.value === currentUid.value &&
    (Number(form.is_api) !== Number(origApi.is_api) || String(form.apikey) !== String(origApi.apikey)),
);
// 改密与旧版 API Key 变更都属于账号接管级操作，编辑时必须重输当前管理员密码。
const levelChanged = computed(() => !!editingId.value && Number(form.level) !== Number(origLevel.value));
// 创建账号会直接产生可登录凭据，统一要求管理员重新确认登录密码。
const sensitiveCreate = computed(() => !editingId.value);
const reauthNeeded = computed(
  () => sensitiveCreate.value || (!!editingId.value && (legacyKeyChanged.value || !!form.repwd || levelChanged.value)),
);
const domainOptions = ref<any[]>([]);
const domainLoadBusy = ref(false);

// 统一走 useResponsive（内部已用 passive 监听），避免重复注册 resize 监听
const { isMobile } = useResponsive();

// 手机端标签置顶并把弹窗限制在视口内，避免子域名分配的域名选择框被挤压
const labelPlacement = computed(() => (isMobile.value ? 'top' : 'left'));
const modalStyle = computed(() => (isMobile.value ? { width: 'calc(100vw - 24px)', maxWidth: '520px' } : { maxWidth: '520px' }));

const apiOptions = computed(() => [
  { label: t('userList.apiOff'), value: 0 },
  { label: t('userList.apiOn'), value: 1 },
]);
const levelOptions = computed(() => [
  { label: t('userList.normalUser'), value: 1 },
  { label: t('common.admin'), value: 2 },
]);
const modeOptions = computed(() => [
  { label: t('userList.freeResolve'), value: 0 },
  { label: t('userList.readOnlyView'), value: 1 },
]);
const cdnModeOptions = computed(() => [
  { label: t('userList.cdnWritable'), value: 0 },
  { label: t('userList.readOnlyView'), value: 1 },
]);
const cdnDomainOptions = ref<any[]>([]);
const cdnAccountOptions = ref<any[]>([]);
const cdnOptionBusy = ref(false);
const cdnAidOptions = computed(() => [
  { label: t('userList.cdnScopeAll'), value: 0 },
  ...cdnAccountOptions.value.map((a: any) => ({ label: `${a.name}（${a.typename || a.type}）`, value: Number(a.id) })),
]);

const pagination = reactive({
  page: 1,
  pageSize: 10,
  itemCount: 0,
  showSizePicker: true,
  pageSizes: [10, 20, 50, 100],
  onChange: (p: number) => {
    page.value = p;
    loadUsers();
  },
  onUpdatePageSize: (s: number) => {
    pageSize.value = s;
    page.value = 1;
    loadUsers();
  },
});

const columns = computed<any[]>(() => [
  { title: 'UID', key: 'id', width: 70, mobile: 'hide' },
  { title: t('userList.username'), key: 'username', minWidth: 140 },
  {
    title: t('userList.level'),
    key: 'level',
    width: 100,
    render(row: any) {
      if (Number(row.is_super) === 1) return h(NTag, { size: 'small', type: 'error', bordered: false }, { default: () => t('userList.superAdmin') });
      if (row.level === 2) return h(NTag, { size: 'small', type: 'warning', bordered: false }, { default: () => t('common.admin') });
      if (row.level === 1) return h(NTag, { size: 'small', type: 'info', bordered: false }, { default: () => t('userList.normalUser') });
      return row.level;
    },
  },
  {
    title: t('userList.apiAccess'),
    key: 'is_api',
    width: 90,
    render(row: any) {
      return h(NTag, { size: 'small', type: row.is_api ? 'success' : 'default', bordered: false }, { default: () => (row.is_api ? t('userList.apiOn') : t('userList.apiOff')) });
    },
  },
  {
    title: t('userList.statCache'),
    key: 'stat_cache',
    width: 100,
    render(row: any) {
      if (row.level === 2 || Number(row.is_super) === 1) return h('span', { class: 'app-muted' }, '—');
      return h(
        NButton,
        {
          size: 'tiny',
          quaternary: true,
          type: row.stat_cache ? 'success' : 'default',
          loading: !!busy[`stat:${row.id}`],
          disabled: !!busy[`stat:${row.id}`],
          onClick: () => guard(`stat:${row.id}`, () => toggleStatCache(row)),
        },
        { default: () => (row.stat_cache ? t('userList.statCacheOn') : t('userList.statCacheOff')) }
      );
    },
  },
  { title: t('userList.addTime'), key: 'regtime', width: 170, mobile: 'hide' },
  { title: t('userList.lastLogin'), key: 'lasttime', width: 170, mobile: 'hide' },
  {
    title: t('common.status'),
    key: 'status',
    width: 90,
    render(row: any) {
      if (Number(row.is_super) === 1) return h(NTag, { size: 'small', type: 'success', bordered: false }, { default: () => t('userList.normal') });
      return h(
        NButton,
        {
          size: 'tiny',
          quaternary: true,
          type: row.status ? 'success' : 'error',
          loading: !!busy[`status:${row.id}`],
          disabled: !!busy[`status:${row.id}`],
          onClick: () => guard(`status:${row.id}`, () => toggleStatus(row)),
        },
        { default: () => (row.status ? t('userList.normal') : t('userList.banned')) }
      );
    },
  },
  {
    title: t('common.actions'),
    key: 'actions',
    width: 144,
    render(row: any) {
      // 超级管理员不可被其他管理员修改，仅其本人可编辑自身资料
      if (Number(row.is_super) === 1 && Number(row.id) !== currentUid.value) {
        return h('span', { class: 'app-muted' }, '—');
      }
      const btns: any[] = [];
      btns.push(h(NButton, { size: 'tiny', quaternary: true, type: 'primary', onClick: () => openEdit(row) }, { default: () => t('common.edit') }));
      if (Number(row.id) !== currentUid.value) {
        btns.push(h(NButton, { size: 'tiny', quaternary: true, type: 'error', onClick: () => del(row) }, { default: () => t('common.delete') }));
      }
      return h('div', { class: 'row-actions' }, btns);
    },
  },
]);

let loadAbort: AbortController | null = null;
async function loadUsers() {
  loadAbort?.abort();
  const ac = new AbortController();
  loadAbort = ac;
  loadBusy.value = true;
  try {
    const res = await api<any>('GET', '/users', { offset: (page.value - 1) * pageSize.value, limit: pageSize.value, kw: kw.value || undefined }, { signal: ac.signal });
    if (loadAbort !== ac) return;
    if (res.code === 0) {
      users.value = res.data.list;
      pagination.itemCount = res.data.total;
      pagination.page = page.value;
      pagination.pageSize = pageSize.value;
    } else message.error(res.msg);
  } catch (e: any) {
    if (e?.name === 'AbortError') return;
  } finally {
    if (loadAbort === ac) loadBusy.value = false;
  }
}

let domainSearchTimer: number | undefined;
let domainSearchSeq = 0;
function onDomainSearch(kw: string) {
  if (domainSearchTimer) window.clearTimeout(domainSearchTimer);
  // 250ms 防抖：避免每输入一个字符就发一次远程搜索
  domainSearchTimer = window.setTimeout(() => void loadDomains(kw), 250);
}

async function loadDomains(kw = '') {
  const seq = ++domainSearchSeq;
  domainLoadBusy.value = true;
  try {
    const res = await api<any>('GET', '/user/domains', kw ? { kw } : undefined);
    if (seq !== domainSearchSeq) return;
    if (res.code === 0) domainOptions.value = res.data.map((d: string) => ({ label: d, value: d }));
  } finally {
    if (seq === domainSearchSeq) domainLoadBusy.value = false;
  }
}

function search() {
  page.value = 1;
  loadUsers();
}
function clearSearch() {
  kw.value = '';
  page.value = 1;
  loadUsers();
}

function genPassword() {
  form.password = randomStr(12);
}
function addPerm() {
  form.permission.push({ domain: '', sub: '', readonly: 0, expiretime: null });
}
function removePerm(idx: number) {
  form.permission.splice(idx, 1);
}
function addCdnPerm() {
  form.cdn_permission.push({ domain: '', aid: 0, include_sub: 1, readonly: 0, expiretime: null });
}
function removeCdnPerm(idx: number) {
  form.cdn_permission.splice(idx, 1);
}
async function loadCdnGrantOptions() {
  if (cdnOptionBusy.value) return;
  cdnOptionBusy.value = true;
  try {
    const [domains, accounts] = await Promise.all([
      api<any>('GET', '/cdn/domains/options', { limit: 5000 }).catch(() => ({ code: -1, data: [] } as any)),
      api<any>('GET', '/cdn/accounts').catch(() => ({ code: -1, data: [] } as any)),
    ]);
    if (domains.code === 0) {
      const names = [...new Set<string>((domains.data || []).map((d: any) => String(d.name || '').trim()).filter(Boolean))];
      cdnDomainOptions.value = names.map((name: string) => ({ label: name, value: name }));
    }
    if (accounts.code === 0) {
      cdnAccountOptions.value = (accounts.data || []).filter((a: any) => a.visibility === 'shared');
    }
  } finally {
    cdnOptionBusy.value = false;
  }
}
function genApikey() {
  form.apikey = randomStr(16);
}
function randomStr(len: number): string {
  const str = 'abcdefhjmnpqrstuvwxyz23456789ABCDEFGHJKLMNPQRSTUVWYXZ';
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  let s = '';
  for (let i = 0; i < len; i++) s += str.charAt(buf[i] % str.length);
  return s;
}

function openAdd() {
  editingId.value = null;
  form.username = '';
  form.password = '';
  form.repwd = '';
  form.is_api = 0;
  form.apikey = genApikey();
  form.level = 1;
  form.check_whole = false;
  form.stat_cache = false;
  form.permission = [];
  form.cdn_permission = [];
  form.confirmPassword = '';
  void loadCdnGrantOptions();
  origApi.is_api = 0;
  origApi.apikey = '';
  origLevel.value = 1;
  showEdit.value = true;
}

async function openEdit(row: any) {
  editingId.value = row.id;
  const seq = ++editSeq;
  showEdit.value = true; // 先开弹窗，立即给出视觉响应
  editBusy.value = true;
  try {
    const res = await api<any>('GET', `/users/${row.id}`);
    // 用户已切换到另一个编辑对象，丢弃本次响应，避免把 A 的资料写到 B
    if (seq !== editSeq) return;
    if (res.code === 0) {
      form.username = res.data.username;
      form.repwd = '';
      form.is_api = res.data.is_api;
      form.apikey = res.data.apikey || '';
      origApi.is_api = Number(res.data.is_api || 0);
      origApi.apikey = String(res.data.apikey || '');
      form.confirmPassword = '';
      form.level = res.data.level;
      origLevel.value = Number(res.data.level || 1);
      form.check_whole = res.data.check_whole == 1;
      form.stat_cache = res.data.stat_cache == 1;
      form.permission = (res.data.permission || []).map((p: any) =>
        typeof p === 'string' ? { domain: p, sub: '', readonly: 0, expiretime: null } : { domain: p.domain, sub: p.sub || '', readonly: Number(p.readonly || 0), expiretime: p.expiretime || null },
      );
      form.cdn_permission = (res.data.cdn_permission || []).map((p: any) => ({
        domain: String(p.domain || ''),
        aid: Number(p.aid || 0),
        include_sub: Number(p.include_sub) === 1 ? 1 : 0,
        readonly: Number(p.readonly || 0),
        expiretime: p.expiretime || null,
      }));
      void loadCdnGrantOptions();
    } else {
      showEdit.value = false;
      message.error(res.msg);
    }
  } catch (e: any) {
    // 请求失败时关闭弹窗，避免保留上一个用户的表单被误保存到当前 editingId。
    showEdit.value = false;
    message.error(e?.message || t('common.loadFailed'));
  } finally {
    editBusy.value = false;
  }
}

async function save() {
  if (!form.username) return message.warning(t('userList.usernameRequired'));
  if (form.is_api === 1 && !form.apikey) return message.warning(t('userList.apiKeyRequired'));
  if (reauthNeeded.value && !form.confirmPassword) return message.warning(t('userList.loginPasswordConfirmHint'));
  saveBusy.value = true;
  const body: any = { username: form.username, is_api: form.is_api, apikey: form.apikey, level: form.level };
  // 编辑时的确认密码沿用 password；新建时 password 是新用户密码，确认密码必须用独立字段
  if (reauthNeeded.value) {
    if (editingId.value) body.password = form.confirmPassword;
    else body.confirm_password = form.confirmPassword;
  }
  if (form.level !== 2) body.stat_cache = form.stat_cache ? 1 : 0;
  if (form.level === 1) {
    body.permission = form.permission;
    body.cdn_permission = form.cdn_permission;
    body.check_whole = form.check_whole ? 1 : 0;
  }
  if (editingId.value) {
    body.repwd = form.repwd;
    // 重置他人密码必须显式确认目标用户，交由后端校验超级管理员权限
    if (form.repwd && editingId.value !== currentUid.value) body.confirm_reset_password = true;
  } else {
    body.password = form.password;
  }
  try {
    const id = editingId.value;
    const res = id ? await api('PUT', `/users/${id}`, body) : await api('POST', '/users', body);
    if (res.code === 0) {
      message.success(res.msg);
      showEdit.value = false;
      loadUsers();
    } else message.error(res.msg);
  } catch (e: any) {
    // 网络异常时必须复位按钮，否则弹窗保存键永久 loading
    message.error(e?.message || t('common.networkError'));
  } finally {
    saveBusy.value = false;
  }
}

// 状态与统计缓存开关：互斥由 useAction 的 busy 键保证，按钮同时展示转圈与禁用
function askPassword(title: string, placeholder: string): Promise<string | null> {
  return new Promise((resolve) => {
    let value = '';
    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    dialog.warning({
      title,
      content: () =>
        h(NInput, {
          type: 'password',
          showPasswordOn: 'click',
          placeholder,
          onUpdateValue: (v: string) => {
            value = v;
          },
        }),
      positiveText: t('common.confirm'),
      negativeText: t('common.cancel'),
      onPositiveClick: () => finish(value),
      onNegativeClick: () => finish(null),
      onClose: () => finish(null),
    });
  });
}

async function toggleStatus(row: any) {
  const prev = row.status ? 1 : 0;
  const target = prev ? 0 : 1;
  const password = await askPassword(t('userList.loginPasswordConfirm'), t('userList.loginPasswordConfirmHint'));
  if (password === null) return;
  if (!password) return message.warning(t('userList.loginPasswordConfirmHint'));
  row.status = target; // 乐观更新：立即反馈，避免整表重拉
  try {
    const res = await api('POST', `/users/${row.id}/status`, { status: target, password });
    if (res.code !== 0) {
      row.status = prev; // 失败回滚
      message.error(res.msg);
    }
  } catch (e: any) {
    row.status = prev;
    message.error(e?.message || t('common.networkError'));
  }
}

async function toggleStatCache(row: any) {
  const prev = row.stat_cache ? 1 : 0;
  const target = prev ? 0 : 1;
  row.stat_cache = target; // 乐观更新
  try {
    const res = await api('POST', `/users/${row.id}/stat-cache`, { stat_cache: target });
    if (res.code === 0) message.success(res.msg);
    else {
      row.stat_cache = prev; // 失败回滚
      message.error(res.msg);
    }
  } catch (e: any) {
    row.stat_cache = prev;
    message.error(e?.message || t('common.networkError'));
  }
}

function rollbackUserRow(row: any, index: number) {
  if (!row) return;
  // 请求期间列表可能已刷新并重新包含该行，先按 id 判断，避免回滚出重复行
  if (users.value.some((u: any) => Number(u.id) === Number(row.id))) return;
  users.value.splice(Math.min(Math.max(index, 0), users.value.length), 0, row);
}

function del(row: any) {
  dialog.warning({
    title: t('userList.deleteTitle'),
    content: t('userList.deleteConfirm'),
    positiveText: t('common.delete'),
    negativeText: t('common.cancel'),
    onPositiveClick: async () => {
      const password = await askPassword(t('userList.deleteTitle'), t('userList.loginPasswordConfirmHint'));
      if (password === null) return false;
      if (!password) return message.warning(t('userList.loginPasswordConfirmHint'));
      const idx = users.value.findIndex((u: any) => Number(u.id) === Number(row.id));
      const removed = idx >= 0 ? users.value[idx] : null;
      if (idx >= 0) users.value.splice(idx, 1);
      try {
        const res = await api('DELETE', `/users/${row.id}`, { password });
        if (res.code === 0) {
          message.success(t('userList.deleteSuccess'));
          if (pagination.itemCount > 0) pagination.itemCount--;
        } else {
          rollbackUserRow(removed, idx); // 失败回滚
          message.error(res.msg);
        }
      } catch (e: any) {
        rollbackUserRow(removed, idx);
        message.error(e?.message || t('common.networkError'));
      }
    },
  });
}

onBeforeUnmount(() => {
  if (domainSearchTimer) window.clearTimeout(domainSearchTimer);
});

onMounted(() => {
  loadUsers();
  loadDomains();
});
</script>

<style scoped>
.perm-list {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.perm-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
}
.perm-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.perm-domain {
  flex: 1;
  min-width: 0;
}
.perm-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.perm-mode {
  width: 110px;
}

@media (max-width: 767.98px) {
  .perm-row {
    flex-direction: column;
    align-items: stretch;
  }
  .perm-actions {
    justify-content: space-between;
  }
  .perm-mode {
    flex: 1;
    width: auto;
  }
  .perm-actions :deep(.n-button) {
    flex: none;
  }
}
</style>