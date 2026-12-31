<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" label="正在刷新域名列表" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />资产 / 域名</div>
        <h1>域名</h1>
        <p v-if="loadedOnce">{{ total }} 个域名。解析账户、解析记录数、到期时间与到期提醒状态在这里一次看完。</p>
        <p v-else-if="loadError">暂时读不到域名列表，可在下方重新加载。</p>
        <p v-else>正在汇总域名、解析记录与到期时间…</p>
      </div>
      <div class="page-actions">
        <AButton @click="openConnect('bulk')"><CloudUploadOutline />批量接入</AButton>
        <AButton variant="primary" @click="openConnect('single')"><AddOutline />接入域名</AButton>
      </div>
    </div>

    <!-- 统计卡：首屏只占位数字与说明，标签保留，与加载完成结构一致 -->
    <div class="kpi-row" :aria-busy="firstLoad ? 'true' : undefined">
      <div class="kpi accent">
        <div class="l"><GlobeOutline />域名总数</div>
        <template v-if="firstLoad">
          <div class="v"><span class="sk-b dm-m-num" /></div>
          <div class="d"><span class="sk-b dm-m-line" style="width: 58%" /></div>
        </template>
        <template v-else>
          <div class="v tnum">{{ total }}</div>
          <div class="d">{{ providerCount }} 个解析账户</div>
        </template>
      </div>
      <div class="kpi">
        <div class="l"><DocumentTextOutline />解析记录</div>
        <template v-if="firstLoad">
          <div class="v"><span class="sk-b dm-m-num" /></div>
          <div class="d"><span class="sk-b dm-m-line" style="width: 46%" /></div>
        </template>
        <template v-else>
          <div class="v tnum">{{ recordTotal }}</div>
          <div class="d">{{ total }} 个域名合计</div>
        </template>
      </div>
      <div class="kpi">
        <div class="l"><AlarmOutline />到期风险</div>
        <template v-if="firstLoad">
          <div class="v"><span class="sk-b dm-m-num" /></div>
          <div class="d"><span class="sk-b dm-m-line" style="width: 68%" /></div>
        </template>
        <template v-else>
          <div class="v tnum" :style="{ color: expiredCount ? 'var(--danger)' : expiringCount ? 'var(--warn)' : undefined }">{{ expiringCount + expiredCount }}</div>
          <div class="d">{{ expiredCount }} 个已过期 · {{ expiringCount }} 个 30 天内</div>
        </template>
      </div>
      <div class="kpi">
        <div class="l"><NotificationsOutline />到期提醒</div>
        <template v-if="firstLoad">
          <div class="v"><span class="sk-b dm-m-num" /></div>
          <div class="d"><span class="sk-b dm-m-line" style="width: 62%" /></div>
        </template>
        <template v-else>
          <div class="v tnum">{{ noticeOn }}</div>
          <div class="d">已开启到期提醒的域名</div>
        </template>
      </div>
    </div>

    <div class="split">
      <!-- 筛选栏：优先渲染分组骨架，加载完成后原地替换为真实筛选项 -->
      <div v-if="firstLoad" class="facets" aria-hidden="true">
        <div class="facet">
          <h4>解析账户</h4>
          <div v-for="n in 3" :key="n" class="facet-i dm-m-facet">
            <i class="dot sk-b" /><span class="sk-b dm-m-line" :style="{ width: n === 1 ? '38%' : n === 2 ? '52%' : '46%' }" />
            <span class="sk-b dm-m-count" />
          </div>
        </div>
        <div class="facet">
          <h4>到期状态</h4>
          <div v-for="n in 4" :key="n" class="facet-i dm-m-facet">
            <span class="sk-b dm-m-line" :style="{ width: n === 4 ? '58%' : n === 1 ? '30%' : '42%' }" />
            <span v-if="n > 1" class="sk-b dm-m-count" />
          </div>
        </div>
      </div>
      <div v-else class="facets">
        <div class="facet">
          <h4>解析账户</h4>
          <button type="button" class="facet-i" :class="{ on: !providerFilter }" @click="providerFilter = ''">
            <i class="dot" style="background: var(--accent)" />全部<span class="c">{{ total }}</span>
          </button>
          <button
            v-for="p in providerFacets"
            :key="p.type"
            type="button"
            class="facet-i"
            :class="{ on: providerFilter === p.type }"
            @click="providerFilter = p.type"
          >
            <i class="dot" :style="{ background: providerMeta(p.type).color }" />{{ providerMeta(p.type).name }}
            <span class="c">{{ p.count }}</span>
          </button>
        </div>
        <div class="facet">
          <h4>到期状态</h4>
          <button type="button" class="facet-i" :class="{ on: expiryFilter === '' }" @click="expiryFilter = ''">全部</button>
          <button type="button" class="facet-i" :class="{ on: expiryFilter === 'soon' }" @click="expiryFilter = 'soon'">30 天内 <span class="c">{{ expiringCount }}</span></button>
          <button type="button" class="facet-i" :class="{ on: expiryFilter === 'expired' }" @click="expiryFilter = 'expired'">已过期 <span class="c">{{ expiredCount }}</span></button>
          <button type="button" class="facet-i" :class="{ on: expiryFilter === 'notice' }" @click="expiryFilter = 'notice'">到期提醒开启 <span class="c">{{ noticeOn }}</span></button>
        </div>
      </div>

      <div>
        <div class="toolbar">
          <div class="input grow">
            <SearchOutline />
            <input v-model="kw" placeholder="搜索域名、备注或解析账户…" />
          </div>
          <AButton size="sm" :disabled="!hasFilter" @click="resetFilters">重置筛选</AButton>
          <AButton size="sm" :loading="loading" @click="load"><RefreshOutline />刷新列表</AButton>
          <span v-if="loadedOnce" class="dim" style="font-size: 11.5px; margin-left: auto">显示 {{ paged.length }} / {{ filtered.length }}</span>
          <span v-else class="sk-b dm-m-count-text" />
        </div>

        <div class="card tablecard">
          <table class="dtable">
            <colgroup>
              <col />
              <col style="width: 132px" />
              <col class="hide-m" style="width: 66px" />
              <col class="hide-m hide-s" style="width: 80px" />
              <col style="width: 144px" />
              <col style="width: 66px" />
              <col style="width: 130px" />
            </colgroup>
            <thead>
              <tr>
                <th>域名</th>
                <th>解析账户</th>
                <th class="hide-m">解析记录</th>
                <th class="hide-m hide-s">分类</th>
                <th>到期时间</th>
                <th>到期提醒</th>
                <th></th>
              </tr>
            </thead>
            <!-- 首屏镜像骨架：与真实行同列、同列宽、同高度 -->
            <tbody v-if="firstLoad">
              <tr v-for="n in 8" :key="n" class="dm-m-row" aria-hidden="true">
                <td class="c-main">
                  <div class="main-cell">
                    <span class="sk-b dm-m-ava" />
                    <div class="cell-name">
                      <span class="sk-b dm-m-line" :style="{ width: n % 2 ? '64%' : '48%' }" />
                      <span class="sk-b dm-m-line dm-m-sub" :style="{ width: n % 3 ? '36%' : '54%' }" />
                    </div>
                  </div>
                </td>
                <td><span class="sk-b dm-m-chip" /></td>
                <td class="mono"><span class="sk-b dm-m-num-sm" /></td>
                <td class="hide-m hide-s"><span class="sk-b dm-m-chip" /></td>
                <td>
                  <div class="dm-m-expiry">
                    <span class="sk-b dm-m-bar" />
                    <span class="sk-b dm-m-line" style="width: 44%" />
                  </div>
                </td>
                <td><span class="sk-b dm-m-chip dm-m-chip-sm" /></td>
                <td class="c-actions"><span class="sk-b dm-m-line dm-m-act" /></td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr v-for="d in paged" :key="d.id" v-row.plain @click="openRecords(d)">
                <td class="c-main">
                  <div class="main-cell">
                    <div class="ava" :style="{ background: providerMeta(d.account_type).color }">{{ providerMeta(d.account_type).initial }}</div>
                    <div class="cell-name">
                      <div class="n" :title="d.name">{{ d.name }}</div>
                      <div class="s">{{ d.remark || (d.is_sso ? 'SSO 托管' : '普通域名') }}</div>
                    </div>
                  </div>
                </td>
                <td data-l="解析账户"><span class="chip dns" :title="d.account_name || providerMeta(d.account_type).name">{{ d.account_name || providerMeta(d.account_type).name }}</span></td>
                <td class="mono" data-l="解析记录">{{ d._count_error ? '—' : d.recordcount || 0 }}</td>
                <td class="hide-m hide-s" data-l="分类"><span class="chip neutral">{{ d.category_name || '未分类' }}</span></td>
                <td data-l="到期时间">
                  <div v-if="d.expiretime" class="expiry" :class="expiryClass(d)">
                    <div class="bar"><i :style="{ width: expiryWidth(d) }" /></div>
                    <span class="d">{{ daysLabel(d) }}</span>
                  </div>
                  <span v-else class="dim" style="font-size: 11px">{{ d.checkstatus === 2 ? '查询失败' : '未查询' }}</span>
                </td>
                <td data-l="到期提醒">
                  <span class="chip" :class="Number(d.is_notice) === 1 ? 'ok' : 'neutral'">
                    <i class="g" />{{ Number(d.is_notice) === 1 ? '开启' : '关闭' }}
                  </span>
                </td>
                <td class="c-actions">
                  <div class="row-actions">
                    <button class="linkbtn" @click.stop="openRecords(d)">查看解析</button>
                    <button v-if="canEdit(d)" class="linkbtn" @click.stop="openEdit(d)">管理域名</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <!-- 首次加载失败：给出原因与重试，不再误显示成「还没有接入域名」 -->
          <div v-if="!firstLoad && loadError && !domains.length" class="dm-empty dm-error">
            <WarningOutline />
            <div>域名列表加载失败</div>
            <span>{{ loadError }}</span>
            <AButton size="sm" :loading="loading" @click="load"><RefreshOutline />重新加载</AButton>
          </div>
          <div v-else-if="loadedOnce && !filtered.length" class="dm-empty">
            <GlobeOutline />
            <div>{{ domains.length ? '没有匹配的域名' : '还没有接入域名' }}</div>
            <span>{{ domains.length ? '调整筛选条件或清空搜索' : '接入解析账户后，可在这里导入云端域名' }}</span>
            <AButton v-if="domains.length" size="sm" @click="resetFilters">清空筛选条件</AButton>
            <AButton v-else size="sm" variant="primary" @click="openConnect('single')"><AddOutline />接入域名</AButton>
          </div>
        </div>

        <div v-if="loadedOnce" class="dm-foot">
          <span>
            第 {{ page }} / {{ pageCount || 1 }} 页 · 共 {{ filtered.length }} 个域名
            <template v-if="truncated">（库中共 {{ total }} 个，当前只加载了前 {{ domains.length }} 个，搜索与筛选仅作用于已加载的数据）</template>
          </span>
          <div style="display: flex; gap: 6px">
            <AButton size="sm" :disabled="page <= 1" @click="page--">上一页</AButton>
            <AButton size="sm" :disabled="page >= pageCount" @click="page++">下一页</AButton>
          </div>
        </div>
      </div>
    </div>

    <AppModal
      v-if="connectOpen"
      :title="connectMode === 'bulk' ? '批量接入域名' : '接入域名'"
      :subtitle="connectMode === 'bulk' ? '从解析账户拉取云端域名，勾选后批量接入；已存在的域名会自动跳过。' : '选择解析账户并填写域名；域名会先在云端校验归属。'"
      :icon="GlobeOutline"
      :busy="connectBusy"
      @close="connectOpen = false"
    >
      <div class="field">
        <label>解析账户</label>
        <div class="control">
          <select v-model="connectAid" style="width: 100%" @change="cloudDomains = []; selectedCloud = []">
            <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.name }}（{{ providerMeta(a.type).name }}）</option>
          </select>
        </div>
        <div class="hint">只显示当前账号有权限的解析账户。</div>
      </div>
      <div v-if="connectMode === 'single'" class="field">
        <label>域名</label>
        <div class="control">
          <input v-model="connectDomain" placeholder="例如 example.com" @keyup.enter="connectSubmit" />
        </div>
        <div class="hint">也可以先从云端拉取，再在下方点选域名。</div>
      </div>
      <div class="field">
        <label>云端域名</label>
        <div class="connect-actions">
          <AButton size="sm" :loading="pulling" :disabled="pulling || !connectAid" @click="pullCloud"><CloudUploadOutline />拉取云端域名</AButton>
          <span v-if="cloudDomains.length" class="dim">已拉取 {{ cloudDomains.length }} 个</span>
        </div>
        <div v-if="cloudDomains.length" class="cloud-list">
          <template v-if="connectMode === 'bulk'">
            <label v-for="item in cloudDomains" :key="cloudName(item)" class="cloud-item">
              <input v-model="selectedCloud" type="checkbox" :value="cloudName(item)" />
              <span>{{ cloudName(item) }}</span>
            </label>
          </template>
          <template v-else>
            <button
              v-for="item in cloudDomains"
              :key="cloudName(item)"
              type="button"
              class="cloud-item cloud-pick"
              :class="{ on: connectDomain.trim().toLowerCase() === cloudName(item).toLowerCase() }"
              @click="connectDomain = cloudName(item)"
            >
              {{ cloudName(item) }}
            </button>
          </template>
        </div>
        <div v-else class="hint">点击“拉取云端域名”从所选解析账户获取列表；也可以直接手动填写域名。</div>
      </div>
      <template #foot>
        <span class="left">{{ connectMode === 'bulk' ? `已选择 ${selectedCloud.length} 个` : '接入后会重新同步列表' }}</span>
        <AButton :disabled="connectBusy" @click="connectOpen = false">取消</AButton>
        <AButton variant="primary" :loading="connectBusy" :disabled="connectBusy" @click="connectSubmit">确认接入</AButton>
      </template>
    </AppModal>

    <AppModal
      v-if="editOpen && editRow"
      title="域名设置"
      :subtitle="editRow.name"
      :icon="GlobeOutline"
      :busy="editBusy"
      @close="editOpen = false"
    >
      <div class="field">
        <label>备注</label>
        <div class="control"><input v-model="editForm.remark" placeholder="给这个域名加个备注" /></div>
      </div>
      <div class="field">
        <label>分类</label>
        <div class="control">
          <select v-model="editForm.cid" style="width: 100%">
            <option :value="0">未分类</option>
            <option v-for="c in categories" :key="c.id" :value="Number(c.id)">{{ c.name }}</option>
          </select>
        </div>
        <div v-if="isAdmin" class="connect-actions" style="margin-top: 8px">
          <input v-model="newCategory" placeholder="新建分类名称" @keyup.enter="createCategory" />
          <AButton size="sm" :loading="categoryBusy" :disabled="categoryBusy" @click="createCategory">新建分类</AButton>
        </div>
      </div>
      <div class="field">
        <label>到期时间</label>
        <div class="control"><input v-model="editForm.expiretime" type="date" /></div>
        <div class="hint">留空表示不设置到期时间。</div>
      </div>
      <div class="field">
        <label>到期提醒</label>
        <div class="toggle-row">
          <button type="button" class="switch" :class="{ on: editForm.is_notice }" :aria-pressed="editForm.is_notice" @click="editForm.is_notice = !editForm.is_notice" />
          <span>{{ editForm.is_notice ? '已开启' : '已关闭' }}</span>
        </div>
      </div>
      <template #foot>
        <span class="left">保存后只更新本系统配置，不修改云端解析</span>
        <AButton :disabled="editBusy" @click="editOpen = false">取消</AButton>
        <AButton variant="primary" :loading="editBusy" :disabled="editBusy" @click="saveEdit">保存</AButton>
      </template>
    </AppModal>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  GlobeOutline,
  SearchOutline,
  AddOutline,
  CloudUploadOutline,
  DocumentTextOutline,
  AlarmOutline,
  NotificationsOutline,
  RefreshOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { useAuthStore } from '../../stores/auth';
import { daysUntil, fmtDate, providerMeta } from '../lib';
import { toast } from '../toast';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';

import { vRow } from '../a11y';
const router = useRouter();
const auth = useAuthStore();
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref('');
const domains = ref<any[]>([]);
const total = ref(0);
const truncated = computed(() => total.value > domains.value.length);
const kw = ref('');
const accounts = ref<any[]>([]);
const connectOpen = ref(false);
const connectMode = ref<'single' | 'bulk'>('single');
const connectAid = ref<number | ''>('');
const connectDomain = ref('');
const cloudDomains = ref<any[]>([]);
const selectedCloud = ref<string[]>([]);
const pulling = ref(false);
const connectBusy = ref(false);
const editOpen = ref(false);
const editBusy = ref(false);
const editRow = ref<any>(null);
const categories = ref<any[]>([]);
const newCategory = ref('');
const categoryBusy = ref(false);
const editForm = ref({ remark: '', cid: 0, is_notice: false, is_sso: false, expiretime: '' });
const providerFilter = ref('');
const expiryFilter = ref('');
const page = ref(1);
const PAGE_SIZE = 20;
let inflight = false;
const firstLoad = computed(() => loading.value && !loadedOnce.value);
const isAdmin = computed(() => Number(auth.user?.level || 0) >= 2);
const hasFilter = computed(() => !!(kw.value.trim() || providerFilter.value || expiryFilter.value));

const recordTotal = computed(() => domains.value.reduce((n, d) => n + (Number(d.recordcount) || 0), 0));
const noticeOn = computed(() => domains.value.filter((d) => Number(d.is_notice) === 1).length);
const expiringCount = computed(
  () => domains.value.filter((d) => {
    const n = daysUntil(d.expiretime);
    return n !== null && n >= 0 && n <= 30;
  }).length,
);
const expiredCount = computed(() => domains.value.filter((d) => (daysUntil(d.expiretime) ?? 1) < 0).length);
const providerCount = computed(() => new Set(domains.value.map((d) => d.account_type || d.account_name).filter(Boolean)).size);

const providerFacets = computed(() => {
  const map = new Map<string, number>();
  domains.value.forEach((d) => {
    const t = String(d.account_type || 'other');
    map.set(t, (map.get(t) || 0) + 1);
  });
  return [...map.entries()]
    .filter(([type]) => type && type !== 'other')
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count);
});

const filtered = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return domains.value.filter((d) => {
    if (providerFilter.value && String(d.account_type) !== providerFilter.value) return false;
    if (expiryFilter.value === 'soon') {
      const n = daysUntil(d.expiretime);
      if (n === null || n < 0 || n > 30) return false;
    }
    if (expiryFilter.value === 'expired' && (daysUntil(d.expiretime) ?? 1) >= 0) return false;
    if (expiryFilter.value === 'notice' && Number(d.is_notice) !== 1) return false;
    if (!q) return true;
    return (
      String(d.name || '').toLowerCase().includes(q) ||
      String(d.remark || '').toLowerCase().includes(q) ||
      String(d.account_name || '').toLowerCase().includes(q)
    );
  });
});

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)));
const paged = computed(() => filtered.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE));

watch([kw, providerFilter, expiryFilter], () => {
  page.value = 1;
});
watch(pageCount, (n) => {
  if (page.value > n) page.value = n;
});

function resetFilters() {
  kw.value = '';
  providerFilter.value = '';
  expiryFilter.value = '';
  page.value = 1;
}

function daysLabel(d: any) {
  const n = daysUntil(d.expiretime);
  if (n === null) return fmtDate(d.expiretime);
  if (n < 0) return `已过期 ${Math.abs(n)} 天`;
  return `${n} 天`;
}

function expiryClass(d: any) {
  const n = daysUntil(d.expiretime);
  if (n === null) return '';
  if (n <= 7) return 'danger';
  if (n <= 30) return 'warn';
  return '';
}

function expiryWidth(d: any) {
  const n = daysUntil(d.expiretime);
  if (n === null) return '0%';
  return `${Math.max(4, Math.min(100, Math.round((n / 365) * 100)))}%`;
}

function openRecords(d: any) {
  router.push(`/v2/domains/${d.id}`);
}

function cloudName(item: any) {
  return String(item?.name || item?.Name || item?.Domain || item?.domain || '').trim().replace(/\.$/, '');
}

function cloudThirdId(item: any) {
  return String(item?.thirdid || item?.DomainId || item?.domainId || item?.ZoneId || item?.zone_id || item?.id || '').trim();
}

function cloudRecordCount(item: any) {
  return Number(item?.RecordCount ?? item?.recordcount ?? 0) || 0;
}

async function openConnect(mode: 'single' | 'bulk') {
  connectMode.value = mode;
  connectDomain.value = '';
  cloudDomains.value = [];
  selectedCloud.value = [];
  connectOpen.value = true;
  connectBusy.value = true;
  try {
    const res = await api<any>('GET', '/dns/accounts');
    if (res?.code !== 0) throw new Error(res?.msg || '读取解析账户失败');
    accounts.value = Array.isArray(res.data) ? res.data : [];
    if (!accounts.value.length) {
      connectOpen.value = false;
      toast.warn('还没有可用的解析账户，请先到「解析账户」添加');
      return;
    }
    connectAid.value = Number(accounts.value[0].id);
  } catch (e: any) {
    connectOpen.value = false;
    toast.error(e?.message || '读取解析账户失败');
  } finally {
    connectBusy.value = false;
  }
}

async function pullCloud() {
  if (pulling.value || !connectAid.value) return;
  pulling.value = true;
  try {
    const res = await api<any>('GET', `/dns/accounts/${connectAid.value}/pull`, { diff: 1 });
    if (res?.code !== 0) throw new Error(res?.msg || '拉取云端域名失败');
    const cloud = Array.isArray(res.data?.cloud) ? res.data.cloud : [];
    const hasDiff = Array.isArray(res.data?.missing);
    const missing = new Set(hasDiff ? res.data.missing.map((n: any) => String(n).toLowerCase()) : []);
    cloudDomains.value = cloud.filter((item: any) => {
      const name = cloudName(item).toLowerCase();
      return name && (!hasDiff || missing.has(name));
    });
    selectedCloud.value = [];
    if (!cloudDomains.value.length) toast.info('云端没有发现未接入的域名');
  } catch (e: any) {
    toast.error(e?.message || '拉取云端域名失败');
  } finally {
    pulling.value = false;
  }
}

async function connectSubmit() {
  if (connectBusy.value || !connectAid.value) return;
  const names = connectMode.value === 'bulk'
    ? [...selectedCloud.value]
    : [connectDomain.value.trim().replace(/\.$/, '')];
  if (!names.length || names.some((n) => !n)) {
    toast.warn(connectMode.value === 'bulk' ? '请勾选要接入的域名' : '请填写域名');
    return;
  }
  connectBusy.value = true;
  let ok = 0;
  const errors: string[] = [];
  for (const name of names) {
    const item = cloudDomains.value.find((x) => cloudName(x).toLowerCase() === name.toLowerCase());
    try {
      const res = await api<any>('POST', '/domains', {
        aid: Number(connectAid.value),
        domain: name,
        thirdid: item ? cloudThirdId(item) : '',
        recordcount: item ? cloudRecordCount(item) : 0,
      });
      if (res?.code !== 0) throw new Error(res?.msg || '接入失败');
      ok += 1;
    } catch (e: any) {
      errors.push(`${name}：${e?.message || '接入失败'}`);
    }
  }
  connectBusy.value = false;
  if (ok) {
    toast.ok(ok === 1 ? '域名已接入' : `已接入 ${ok} 个域名`);
    connectOpen.value = false;
    await load();
  }
  if (errors.length) {
    toast.error(errors.length === 1 ? errors[0] : `${errors.length} 个域名接入失败：${errors[0]}`);
  }
}

function canEdit(d: any) {
  return isAdmin.value || (d.account_visibility === 'private' && Number(d.account_owner) === Number(auth.user?.uid));
}

async function loadCategories(force = false) {
  if (!force && categories.value.length) return;
  try {
    const res = await api<any>('GET', '/domains/categories');
    if (res?.code === 0) categories.value = Array.isArray(res.data) ? res.data : [];
  } catch {
    // 分类读取失败不影响域名设置的其他字段
  }
}

async function createCategory() {
  if (categoryBusy.value) return;
  const name = newCategory.value.trim();
  if (!name) {
    toast.warn('请输入分类名称');
    return;
  }
  categoryBusy.value = true;
  try {
    const res = await api<any>('POST', '/domains/categories', { name });
    if (res?.code !== 0) throw new Error(res?.msg || '新建分类失败');
    await loadCategories(true);
    const added = categories.value.find((c) => String(c.name) === name);
    if (added) editForm.value.cid = Number(added.id);
    newCategory.value = '';
    toast.ok('分类已创建');
  } catch (e: any) {
    toast.error(e?.message || '新建分类失败');
  } finally {
    categoryBusy.value = false;
  }
}

async function openEdit(d: any) {
  editRow.value = d;
  newCategory.value = '';
  editForm.value = {
    remark: String(d.remark || ''),
    cid: Number(d.cid || 0),
    is_notice: Number(d.is_notice) === 1,
    is_sso: Number(d.is_sso) === 1,
    expiretime: String(d.expiretime || '').slice(0, 10),
  };
  editOpen.value = true;
  await loadCategories();
}

async function saveEdit() {
  if (editBusy.value || !editRow.value) return;
  editBusy.value = true;
  try {
    const res = await api<any>('PUT', `/domains/${editRow.value.id}`, {
      remark: editForm.value.remark,
      cid: Number(editForm.value.cid) || 0,
      is_notice: editForm.value.is_notice ? 1 : 0,
      is_sso: editForm.value.is_sso ? 1 : 0,
      expiretime: editForm.value.expiretime || null,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    editOpen.value = false;
    toast.ok('域名设置已保存');
    await load();
  } catch (e: any) {
    toast.error(e?.message || '保存失败');
  } finally {
    editBusy.value = false;
  }
}

/** 刷新时保留旧列表，仅顶部进度条 + 刷新按钮转圈；失败保留旧数据并提示。 */
async function load() {
  if (inflight) return;
  inflight = true;
  loading.value = true;
  try {
    const res = await api<any>('GET', '/domains', { limit: 1000 }, { cache: false });
    if (res?.code !== 0) throw new Error(res?.msg || '请检查服务状态是否正常');
    domains.value = Array.isArray(res.data) ? res.data : res.data?.list || [];
    total.value = Number(res.total || domains.value.length);
    loadError.value = '';
    loadedOnce.value = true;
  } catch (e: any) {
    if (loadedOnce.value) {
      toast.error('刷新失败，当前显示的是上一次的域名列表');
    } else {
      loadError.value = e?.message || '请检查服务状态是否正常';
    }
  } finally {
    inflight = false;
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.dm-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  font-size: 11.5px;
  color: var(--text-3);
}
.dm-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 46px 20px;
  color: var(--text-2);
  font-size: 13px;
  text-align: center;
}
.dm-empty svg {
  width: 28px;
  height: 28px;
  stroke: var(--text-3);
  fill: none;
  stroke-width: 1.6;
}
.dm-empty span {
  font-size: 11.5px;
  color: var(--text-4);
}
.dm-empty .btn {
  margin-top: 6px;
}
.dm-error svg {
  stroke: var(--warn);
}
.dtable tbody tr {
  cursor: pointer;
}
.dtable tbody tr.dm-m-row {
  cursor: default;
}
.dtable {
  table-layout: fixed;
}
.dtable th,
.dtable td {
  padding-left: 10px;
  padding-right: 10px;
}
.dtable th:first-child,
.dtable td:first-child {
  padding-left: 16px;
}
.dtable td.c-main {
  overflow: hidden;
}
.dtable td.c-main .cell-name {
  overflow: hidden;
}
.dtable td.c-main .cell-name .n {
  max-width: 100%;
}
.dtable td.c-actions {
  padding-left: 0;
  padding-right: 12px;
}
.dtable td.c-actions .row-actions {
  gap: 2px;
}
.dtable td.c-actions .linkbtn {
  padding: 4px;
  font-size: 11px;
}
.dtable td .chip.dns {
  white-space: nowrap;
  max-width: 104px;
  overflow: hidden;
  text-overflow: ellipsis;
  display: inline-block;
  line-height: 21px;
  vertical-align: middle;
}
.toolbar {
  flex-wrap: wrap;
}
.toolbar .btn-sm {
  flex: 0 0 auto;
  width: auto;
}

.connect-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.cloud-list {
  max-height: 220px;
  overflow: auto;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  padding: 6px;
  background: var(--surface-2);
}

.cloud-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.cloud-item:hover,
.cloud-item.on {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--text);
}

.cloud-item input {
  accent-color: var(--accent);
}

.toggle-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-2);
}

/* ============ 首屏镜像骨架 ============ */
.dm-m-num {
  display: block;
  width: 56px;
  height: 24px;
  border-radius: 7px;
  margin-top: 2px;
}
.dm-m-line {
  display: inline-block;
  height: 10px;
  border-radius: 5px;
  vertical-align: middle;
}
.kpi .d .dm-m-line {
  display: block;
  margin: 3px 0;
}
.dm-m-count-text {
  margin-left: auto;
  width: 96px;
  height: 10px;
  border-radius: 5px;
  flex: 0 0 auto;
}
.facets .dm-m-facet {
  cursor: default;
}
.facets .dm-m-facet .dot.sk-b {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.dm-m-count {
  margin-left: auto;
  width: 20px;
  height: 9px;
  border-radius: 4px;
  flex: 0 0 auto;
}
.dm-m-ava {
  display: inline-block;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex: 0 0 auto;
}
.dm-m-row .main-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.dm-m-row .cell-name {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dm-m-row .dm-m-sub {
  height: 8px;
  opacity: 0.75;
}
.dm-m-chip {
  display: inline-block;
  width: 64px;
  height: 18px;
  border-radius: 99px;
  vertical-align: middle;
}
.dm-m-chip-sm {
  width: 40px;
  height: 16px;
}
.dm-m-num-sm {
  display: inline-block;
  width: 24px;
  height: 10px;
  border-radius: 5px;
  vertical-align: middle;
}
.dm-m-expiry {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dm-m-bar {
  display: block;
  width: 100%;
  max-width: 88px;
  height: 4px;
  border-radius: 2px;
}
.dm-m-act {
  display: inline-block;
  width: 78px;
  height: 10px;
  border-radius: 5px;
}

/* 窄屏下真实表格为卡片布局，骨架行同步按卡片排布 */
@container (max-width: 760px) {
  .dtable tbody tr.dm-m-row {
    pointer-events: none;
  }
  .dtable tbody tr.dm-m-row td {
    justify-content: flex-start;
  }
  .dtable tbody tr.dm-m-row td.c-main {
    display: block;
  }
  .dtable tbody tr.dm-m-row td.c-actions {
    display: none;
  }
  .toolbar .dm-m-count-text {
    display: none;
  }
}
</style>
