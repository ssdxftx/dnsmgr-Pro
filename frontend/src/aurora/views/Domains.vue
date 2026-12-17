<template>
  <section class="view is-active">
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Assets / Domains</div>
        <h1>域名</h1>
        <p>{{ total }} 个域名。解析账户、记录数、到期时间与提醒状态在这里一次看完。</p>
      </div>
      <div class="page-actions">
        <button class="btn" @click="router.push('/domains')"><CloudUploadOutline />批量导入</button>
        <button class="btn btn-primary" @click="router.push('/domains')"><AddOutline />接入域名</button>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><GlobeOutline />域名总数</div>
        <div class="v tnum">{{ total }}</div>
        <div class="d">{{ providerCount }} 个解析账户</div>
      </div>
      <div class="kpi">
        <div class="l"><DocumentTextOutline />解析记录</div>
        <div class="v tnum">{{ recordTotal }}</div>
        <div class="d">{{ total }} 个域名合计</div>
      </div>
      <div class="kpi">
        <div class="l"><AlarmOutline />到期风险</div>
        <div class="v tnum" :style="{ color: expiredCount ? 'var(--danger)' : expiringCount ? 'var(--warn)' : undefined }">{{ expiringCount + expiredCount }}</div>
        <div class="d">{{ expiredCount }} 个已过期 · {{ expiringCount }} 个 30 天内</div>
      </div>
      <div class="kpi">
        <div class="l"><NotificationsOutline />到期提醒</div>
        <div class="v tnum">{{ noticeOn }}</div>
        <div class="d">已开启提醒的域名</div>
      </div>
    </div>

    <div class="split">
      <div class="facets">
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
          <button type="button" class="facet-i" :class="{ on: expiryFilter === 'notice' }" @click="expiryFilter = 'notice'">提醒开启 <span class="c">{{ noticeOn }}</span></button>
        </div>
      </div>

      <div>
        <div class="toolbar">
          <div class="input grow">
            <SearchOutline />
            <input v-model="kw" placeholder="搜索域名、备注或解析账户…" />
          </div>
          <button class="btn btn-sm" @click="resetFilters">重置筛选</button>
          <span class="dim" style="font-size: 11.5px; margin-left: auto">显示 {{ paged.length }} / {{ filtered.length }}</span>
        </div>

        <div class="card tablecard">
          <table class="dtable">
            <thead>
              <tr>
                <th>域名</th>
                <th>解析账户</th>
                <th class="hide-m">记录</th>
                <th class="hide-m">分类</th>
                <th>到期</th>
                <th>提醒</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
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
                <td data-l="解析账户"><span class="chip dns">{{ d.account_name || providerMeta(d.account_type).name }}</span></td>
                <td class="mono" data-l="记录">{{ d._count_error ? '—' : d.recordcount || 0 }}</td>
                <td class="hide-m" data-l="分类"><span class="chip neutral">{{ d.category_name || '未分类' }}</span></td>
                <td data-l="到期">
                  <div v-if="d.expiretime" class="expiry" :class="expiryClass(d)">
                    <div class="bar"><i :style="{ width: expiryWidth(d) }" /></div>
                    <span class="d">{{ daysLabel(d) }}</span>
                  </div>
                  <span v-else class="dim" style="font-size: 11px">{{ d.checkstatus === 2 ? '查询失败' : '未查询' }}</span>
                </td>
                <td data-l="提醒">
                  <span class="chip" :class="Number(d.is_notice) === 1 ? 'ok' : 'neutral'">
                    <i class="g" />{{ Number(d.is_notice) === 1 ? '开启' : '关闭' }}
                  </span>
                </td>
                <td class="c-actions">
                  <div class="row-actions">
                    <button class="linkbtn" @click.stop="openRecords(d)">解析</button>
                    <button class="linkbtn" @click.stop="openRecords(d)">管理</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="!loading && !filtered.length" class="dm-empty">
            <GlobeOutline />
            <div>{{ domains.length ? '没有匹配的域名' : '还没有接入域名' }}</div>
            <span>{{ domains.length ? '调整筛选条件或清空搜索' : '接入解析账户后，域名会自动同步到这里' }}</span>
          </div>
        </div>

        <div class="dm-foot">
          <span>第 {{ page }} / {{ pageCount || 1 }} 页 · 共 {{ filtered.length }} 个域名</span>
          <div style="display: flex; gap: 6px">
            <button class="btn btn-sm" :disabled="page <= 1" @click="page--">上一页</button>
            <button class="btn btn-sm" :disabled="page >= pageCount" @click="page++">下一页</button>
          </div>
        </div>
      </div>
    </div>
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
} from '@vicons/ionicons5';
import { api } from '../../api';
import { daysUntil, fmtDate, providerMeta } from '../lib';

import { vRow } from '../a11y';
const router = useRouter();
const loading = ref(true);
const domains = ref<any[]>([]);
const total = ref(0);
const kw = ref('');
const providerFilter = ref('');
const expiryFilter = ref('');
const page = ref(1);
const PAGE_SIZE = 20;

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

async function load() {
  loading.value = true;
  try {
    const res = await api<any>('GET', '/domains', { limit: 1000 });
    if (res.code === 0) {
      domains.value = Array.isArray(res.data) ? res.data : res.data?.list || [];
      total.value = Number(res.total || domains.value.length);
    }
  } finally {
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
.dtable tbody tr {
  cursor: pointer;
}
.dtable td .chip.dns {
  white-space: nowrap;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  display: inline-block;
  line-height: 21px;
}
.toolbar .btn-sm {
  flex: 0 0 auto;
  width: auto;
}
</style>
