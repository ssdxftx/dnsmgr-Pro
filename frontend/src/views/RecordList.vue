<template>
  <div class="app-stack">
    <PageHeader :title="t('record.title', { title: displayTitle })" :subtitle="t('record.subtitle')" back="/domains">
      <template #actions>
        <n-space>
          <n-button v-if="access.writable" type="primary" @click="recordTable?.openAdd()">
            <template #icon><n-icon :component="AddOutline" /></template>
            {{ t('record.addRecord') }}
          </n-button>
          <n-button v-if="accountType === 'aliyun'" @click="router.push(`/domains/${domainId}/weight`)">{{ t('route.recordWeight') }}</n-button>
          <n-button v-if="accountType === 'dnspod'" @click="router.push(`/domains/${domainId}/alias`)">{{ t('route.recordAlias') }}</n-button>
          <n-button v-if="logSupported" @click="router.push(`/domains/${domainId}/recordlog`)">{{ t('route.recordLog') }}</n-button>
          <n-button v-if="access.writable" @click="router.push(`/domains/${domainId}/records/import`)">{{ t('route.recordImport') }}</n-button>
        </n-space>
      </template>
    </PageHeader>
    <n-card :bordered="false" size="small">
      <n-descriptions :column="3" size="small" label-placement="left">
        <n-descriptions-item :label="t('common.name')">{{ displayTitle }}</n-descriptions-item>
        <n-descriptions-item :label="t('common.type')">{{ accountType || '-' }}</n-descriptions-item>
        <n-descriptions-item :label="t('common.total')">{{ total }}</n-descriptions-item>
      </n-descriptions>
    </n-card>
    <n-card :bordered="false">
      <RecordTable
        ref="recordTable"
        :records="records"
        :loading="loadBusy"
        :pagination="pagination"
        :domain-id="domainId"
        :domain-name="domainName"
        :access="access"
        :domain-index="domainIndex"
        :sub-filter="subFilter"
        @refresh="loadRecords"
      />
    </n-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { NButton, NSpace, useMessage } from 'naive-ui';
import { AddOutline } from '@vicons/ionicons5';
import { api } from '../api';
import PageHeader from '../components/PageHeader.vue';
import RecordTable from '../components/RecordTable.vue';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const message = useMessage();
const domainId = computed(() => Number(route.params.id));
const domainName = ref('');
const accountType = ref('');
const providerMeta = ref<Record<string, any>>({});
const subFilter = computed(() => (route.query.sub as string) || '');
const displayTitle = computed(() => {
  if (!domainName.value) return t('record.domainFallback', { id: domainId.value });
  return subFilter.value ? `${subFilter.value}.${domainName.value}` : domainName.value;
});
const logSupported = computed(() => !!providerMeta.value[accountType.value]?.log);
const access = ref<{ admin: boolean; readonly: boolean; writable: boolean }>({ admin: false, readonly: true, writable: false });
const domainIndex = ref<Record<string, { id: number; sub: string }>>({});
const recordTable = ref<InstanceType<typeof RecordTable> | null>(null);

const loadBusy = ref(false);
const records = ref<any[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(20);

const pagination = computed(() => ({
  page: page.value,
  pageSize: pageSize.value,
  itemCount: total.value,
  onChange: (p: number) => {
    page.value = p;
    loadRecords();
  },
}));

let loadAbort: AbortController | null = null;
async function loadRecords() {
  loadAbort?.abort();
  const ac = new AbortController();
  loadAbort = ac;
  loadBusy.value = true;
  try {
    const res = await api<any>('GET', `/domains/${domainId.value}/records`, { page: page.value, pagesize: pageSize.value, subdomain: subFilter.value || undefined }, { signal: ac.signal });
    if (loadAbort !== ac) return;
    if (res.code === 0) {
      records.value = res.data.list;
      total.value = res.data.total;
      domainName.value = res.data.list?.[0]?.Domain || domainName.value;
      access.value = res.data._access || { admin: true, readonly: false, writable: true };
    } else {
      message.error(res.msg);
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') return;
  } finally {
    if (loadAbort === ac) loadBusy.value = false;
  }
}

async function loadProviders() {
  const res = await api<any>('GET', '/dns/providers', undefined, { cache: true });
  if (res.code === 0) providerMeta.value = res.data || {};
}

async function loadDomainInfo() {
  const res = await api<any>('GET', '/domains', { limit: 0 }, { cache: true });
  if (res.code === 0) {
    const list: any[] = res.data || [];
    // 管理员可跳转到独立纳管的子域名；普通用户可跳转到被授权的子域名范围（name 形如 user1.example.com）
    const index: Record<string, { id: number; sub: string }> = {};
    for (const d of list) {
      const key = String(d.name || '').toLowerCase();
      if (key && !index[key]) index[key] = { id: d.id, sub: d._sub || '' };
    }
    domainIndex.value = index;
    const d = list.find((x: any) => x.id === domainId.value);
    if (d) {
      domainName.value = d._base_name || d.name;
      accountType.value = d.account_type || '';
    }
  }
}

watch(
  () => [route.params.id, route.query.sub],
  () => {
    page.value = 1;
    loadRecords();
    loadDomainInfo();
  },
);

onMounted(() => {
  loadRecords();
  loadDomainInfo();
  loadProviders();
});
</script>