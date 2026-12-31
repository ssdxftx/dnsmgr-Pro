<template>
  <section class="view is-active" data-view="sites">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />资产 / 站点</div>
        <h1>站点</h1>
        <p>所有 CDN 与边缘加速站点收在一处：证书、接入状态和最近变更，不用再按账户逐个翻。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="reload"><RefreshOutline />同步状态</AButton>
        <AButton v-if="createAccounts.length" variant="primary" @click="openCreate()"><AddOutline />接入站点</AButton>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><CloudOutline />站点总数</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b site-m-kpi-v" /><template v-else>{{ sites.length }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b site-m-kpi-d" /><template v-else>{{ accountCount }} 个加速账户</template></div>
      </div>
      <div class="kpi">
        <div class="l"><PulseOutline />运行中</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b site-m-kpi-v" />
          <template v-else>{{ stat.active }}<small>/ {{ sites.length }}</small></template>
        </div>
        <div class="d"><span v-if="firstLoading" class="sk-b site-m-kpi-d" /><template v-else>{{ stat.activeRate }}% 正常对外服务</template></div>
      </div>
      <!-- 流量按账户采集：一个站点都没采到时，显示 0 会让人以为「今天没人访问」 -->
      <div class="kpi" :class="{ 'kpi-na': !firstLoading && !anyMetrics }">
        <div class="l"><SwapHorizontalOutline />近 24h 请求</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b site-m-kpi-v" /><template v-else>{{ anyMetrics ? fmtNum(stat.requests) : '—' }}</template></div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b site-m-kpi-d" />
          <template v-else>{{ anyMetrics ? `合计 ${fmtGB(stat.flux)} 流量` : '按账户采集，暂无站点维度' }}</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><WarningOutline />待处理</div>
        <div class="v tnum" :style="{ color: !firstLoading && stat.issues ? 'var(--warn)' : undefined }">
          <span v-if="firstLoading" class="sk-b site-m-kpi-v" /><template v-else>{{ stat.issues }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b site-m-kpi-d" />
          <template v-else>
            {{ stat.errors }} 异常 · {{ stat.pending }} 待验证<template v-if="stat.paused"> · {{ stat.paused }} 停用</template>
          </template>
        </div>
      </div>
    </div>

    <!-- 这一屏最容易误会的地方：流量列全是「—」。
         不解释一句，人只会以为采集中或者坏了——而真相是按账户采集、没有站点维度。 -->
    <div v-if="stats && sites.length && (!stats.metricsAvailable || stats.unanchored)" class="site-note">
      <InformationCircleOutline />
      <div>
        <template v-if="!stats.metricsAvailable">
          暂未获取到站点级流量统计（服务商未返回数据或暂不支持），相关指标显示为「—」，不代表没有流量。
        </template>
        <template v-if="stats.unanchored">
          另有 <b>{{ stats.unanchored }}</b> 个加速域名没有 zone 归属，归不到站点，列表里看不到。
          <router-link class="site-note-link" to="/v2/cdn-domains">到加速域名页查看</router-link>
        </template>
      </div>
    </div>

    <!-- 首次加载失败：不能掉进「还没有加速站点」的空态 -->
    <div v-if="loadError && !sites.length" class="card empty-state site-loaderr">
      <WarningOutline />
      <div>站点列表加载失败</div>
      <span>请检查网络或服务状态后重试；已同步过的站点不会在这里丢失。</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="reload">重新加载</AButton>
    </div>

    <div v-else class="split">
      <div class="facets">
        <div class="facet">
          <h4>加速账户</h4>
          <button type="button" class="facet-i" :class="{ on: !providerFilter }" @click="providerFilter = ''">
            <i class="dot" style="background: var(--accent)" />全部
            <span class="c">
              <span v-if="firstLoading" class="sk-b site-m-facet" />
              <template v-else>{{ sites.length }}</template>
            </span>
          </button>
          <template v-if="firstLoading">
            <div v-for="n in 3" :key="n" class="facet-i facet-mirror" aria-hidden="true">
              <i class="dot sk-b site-m-fdot" />
              <span class="sk-b site-m-fname" />
            </div>
          </template>
          <template v-else>
            <button
              v-for="p in providerFacets"
              :key="p.route"
              type="button"
              class="facet-i"
              :class="{ on: providerFilter === p.route }"
              @click="providerFilter = p.route"
            >
              <i class="dot" :style="{ background: providerMeta(p.route).color }" />{{ p.name }}<span class="c">{{ p.count }}</span>
            </button>
          </template>
        </div>
        <div class="facet">
          <h4>运行状态</h4>
          <button type="button" class="facet-i" :class="{ on: !statusFilter }" @click="statusFilter = ''">全部</button>
          <button
            v-for="s in STATUS_FILTERS"
            :key="s.key"
            type="button"
            class="facet-i"
            :class="{ on: statusFilter === s.key }"
            @click="statusFilter = s.key"
          >
            <i class="dot" :style="{ background: s.color }" />{{ s.label }}<span class="c"><span v-if="firstLoading" class="sk-b site-m-facet" /><template v-else>{{ statusCount(s.key) }}</template></span>
          </button>
        </div>
      </div>

      <div>
        <div class="site-mobilebar">
          <button :class="{ on: !statusFilter }" @click="statusFilter = ''">
            全部 <span v-if="!firstLoading">{{ sites.length }}</span><span v-else class="sk-b site-m-mc" />
          </button>
          <button v-for="s in STATUS_FILTERS" :key="s.key" :class="{ on: statusFilter === s.key }" @click="statusFilter = s.key">
            {{ s.label }} <span v-if="!firstLoading">{{ statusCount(s.key) }}</span><span v-else class="sk-b site-m-mc" />
          </button>
        </div>

        <div class="toolbar">
          <div class="input grow">
            <SearchOutline />
            <input v-model="kw" placeholder="搜索站点、账户或套餐…" />
          </div>
          <button v-if="kw || providerFilter || statusFilter" class="btn btn-sm btn-ghost" @click="clearFilter">清除</button>
          <div class="seg" style="margin-left: auto">
            <button :class="{ on: view === 'card' }" @click="view = 'card'">卡片</button>
            <button :class="{ on: view === 'table' }" @click="view = 'table'">列表</button>
          </div>
        </div>

        <!-- 首屏镜像骨架：卡片视图与真实卡片同结构（顶部 / 图表区 / 三列统计 / 页脚），列表视图同表头列宽 -->
        <template v-if="firstLoading">
          <div v-if="view === 'card'" class="site-grid" aria-busy="true" aria-label="正在加载站点列表">
            <div v-for="n in 6" :key="n" class="site-card site-card--mirror">
              <div class="site-card__top">
                <span class="site-m-ava sk-b" />
                <div class="site-card__id">
                  <span class="sk-b site-m-name" />
                  <span class="sk-b site-m-sub" />
                </div>
                <span class="sk-b site-m-chip" />
              </div>
              <span class="sk-b site-m-chart" />
              <div class="site-card__stats">
                <div v-for="k in 3" :key="k">
                  <span class="sk-b site-m-num" />
                  <span class="sk-b site-m-cap" />
                </div>
              </div>
              <div class="site-card__foot">
                <span class="sk-b site-m-foot" />
              </div>
            </div>
          </div>
          <div v-else class="card tablecard">
            <table class="dtable site-mtable" aria-busy="true" aria-label="正在加载站点列表">
              <thead>
                <tr>
                  <th>站点</th>
                  <th class="hide-s">加速账户</th>
                  <th class="hide-m">套餐</th>
                  <th>加速域名</th>
                  <th>近 24h 流量</th>
                  <th class="hide-m">命中率</th>
                  <th>状态</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                <tr v-for="n in 8" :key="n">
                  <td class="c-main">
                    <div class="main-cell">
                      <span class="ava site-m-ava sk-b" />
                      <div class="cell-name">
                        <span class="sk-b site-m-name" />
                        <span class="sk-b site-m-sub" />
                      </div>
                    </div>
                  </td>
                  <td class="hide-s"><span class="sk-b site-m-tag" /></td>
                  <td class="hide-m"><span class="sk-b site-m-sub" /></td>
                  <td><span class="sk-b site-m-num" /></td>
                  <td><span class="sk-b site-m-num" /></td>
                  <td class="hide-m"><span class="sk-b site-m-num" /></td>
                  <td><span class="sk-b site-m-chip" /></td>
                  <td class="c-actions"><span class="sk-b site-m-act" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <template v-else-if="filtered.length">
          <div v-if="view === 'card'" class="site-grid">
            <article
              v-for="s in filtered"
              :key="s.id"
              class="site-card"
              role="button"
              tabindex="0"
              :aria-label="`打开站点 ${s.name}`"
              @click="openSite(s)"
              @keydown.enter="openSite(s)"
              @keydown.space.prevent="openSite(s)"
            >
              <div class="site-card__top">
                <span class="logo" :style="{ background: providerMeta(s.route).color }">{{ providerMeta(s.route).initial }}</span>
                <div class="site-card__id">
                  <b :title="s.name">{{ s.name }}</b>
                  <span>{{ s.providerName }} · {{ s.plan }}</span>
                </div>
                <span class="chip" :class="statusMeta(s).cls"><i class="g" />{{ statusMeta(s).label }}</span>
              </div>

              <div v-if="s.status === 'error'" class="site-card__alert">
                <WarningOutline />
                <span>{{ s.error || '有域名的配置没生效，点进去看是哪个' }}</span>
              </div>
              <div v-else-if="hasMetrics(s)" class="site-card__spark">
                <SparkChart
                  :points="s.metrics?.spark || []"
                  :height="46"
                  :stroke="s.status === 'paused' ? 'var(--text-4)' : (s.metrics?.hitRate ?? 0) >= 95 ? 'var(--accent)' : 'var(--violet)'"
                />
                <div class="site-card__flux">
                  <b>{{ fmtGB(s.metrics?.fluxGB) }}</b>
                  <span>近 24h 流量 <em :class="(s.metrics?.trend ?? 0) >= 0 ? 'up' : 'down'">{{ trendText(s.metrics?.trend) }}</em></span>
                </div>
              </div>
              <div v-else-if="!!s.metrics" class="site-card__nochart">近 24 小时暂无访问流量</div>
              <div v-else class="site-card__nochart">暂未获取到流量统计</div>

              <div class="site-card__stats">
                <div><b>{{ s.domainCount }}</b><span>加速域名</span></div>
                <div><b>{{ hasMetrics(s) ? hitRateText(s) : '—' }}</b><span>缓存命中</span></div>
                <div>
                  <b :style="{ color: certTone(s) }">{{ certDays(s) }}</b>
                  <span>证书剩余</span>
                </div>
              </div>

              <div class="site-card__foot">
                <span>{{ s.accessType }} 接入</span>
                <i />
                <span>{{ areaLabel(s.area) }}</span>
                <span class="arrow"><ArrowForwardOutline /></span>
              </div>
            </article>
          </div>

          <div v-else class="card tablecard">
            <table class="dtable">
              <thead>
                <tr>
                  <th>站点</th>
                  <th class="hide-s">加速账户</th>
                  <th class="hide-m">套餐</th>
                  <th>加速域名</th>
                  <th>近 24h 流量</th>
                  <th class="hide-m">命中率</th>
                  <th>状态</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in filtered" :key="s.id" v-row.plain @click="openSite(s)">
                  <td class="c-main" data-l="站点">
                    <div class="main-cell">
                      <span class="ava" :style="{ background: providerMeta(s.route).color }">{{ providerMeta(s.route).initial }}</span>
                      <div class="cell-name">
                        <div class="n">{{ s.name }}</div>
                        <div class="s">{{ areaLabel(s.area) }} · {{ s.accessType }} 接入</div>
                      </div>
                    </div>
                  </td>
                  <td class="hide-s" data-l="加速账户"><span class="chip neutral">{{ s.providerName }}</span></td>
                  <td class="hide-m" data-l="套餐">{{ s.plan }}</td>
                  <td class="mono" data-l="加速域名">{{ s.domainCount }}</td>
                  <td class="mono" data-l="近 24h 流量">{{ hasMetrics(s) ? fmtGB(s.metrics?.fluxGB) : '—' }}</td>
                  <td class="hide-m" data-l="命中率">{{ hasMetrics(s) ? hitRateText(s) : '—' }}</td>
                  <td data-l="状态"><span class="chip" :class="statusMeta(s).cls"><i class="g" />{{ statusMeta(s).label }}</span></td>
                  <td class="c-actions">
                    <div class="row-actions"><button class="linkbtn" @click.stop="openSite(s)">管理站点</button></div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="site-foot">
            <span>共 {{ filtered.length }} 个站点 · {{ anyMetrics ? '按状态与流量排序' : '按状态排序' }}</span>
            <span class="mono dim">{{ providerFilter ? providerMeta(providerFilter).name : '全部账户' }}</span>
          </div>
        </template>

        <div v-else class="card empty-state">
          <CloudOutline />
          <div>{{ sites.length ? '没有匹配的站点' : '还没有加速站点' }}</div>
          <span>{{ sites.length ? '换个账户或状态筛选试试' : '接入站点后，流量、证书与缓存配置都会汇总到这里' }}</span>
          <AButton v-if="sites.length" size="sm" @click="clearFilter">清空筛选条件</AButton>
          <AButton v-else-if="createAccounts.length" size="sm" variant="primary" @click="openCreate()">接入第一个站点</AButton>
        </div>
      </div>
    </div>

    <!-- 接入站点 -->
    <AppModal
      v-if="createOpen"
      title="接入站点"
      subtitle="站点接入后会出现在资产列表，并自动纳入证书与缓存管理。"
      :icon="CloudOutline"
      size="lg"
      :busy="creating"
      @close="createOpen = false"
    >
      <div class="field">
        <label>加速账户<span class="req">*</span></label>
        <div class="provider-pick">
          <button v-for="a in createAccounts" :key="a.id" class="pick" :class="{ on: form.aid === a.id }" @click="selectAccount(a.id)">
            <span class="lg" :style="{ background: providerMeta(a.type).color }">{{ providerMeta(a.type).initial }}</span>
            {{ a.name }}
          </button>
        </div>
        <div v-if="createAccounts.length" class="hint">没有想要的账户？先到「服务商」里添加，一次授权即可复用。</div>
        <div v-else class="hint" style="color: var(--warn)">还没有可用的加速账户，请先到「服务商」添加。</div>
      </div>
      <div class="field">
        <label>站点域名<span class="req">*</span></label>
        <div class="control" :class="{ focus: focus === 'name' }">
          <input v-model="form.name" placeholder="example.com" @focus="focus = 'name'" @blur="focus = ''" />
        </div>
        <div class="hint">输入主域名，后续可在这里继续添加子域名。</div>
      </div>
      <div class="field-2">
        <div class="field">
          <label>接入方式</label>
          <div class="seg" style="width: 100%">
            <button style="flex: 1" :class="{ on: form.access === 'NS' }" @click="form.access = 'NS'">NS 托管</button>
            <button style="flex: 1" :class="{ on: form.access === 'CNAME' }" @click="form.access = 'CNAME'">CNAME 接入</button>
          </div>
        </div>
        <div class="field">
          <label>加速区域</label>
          <div class="seg" style="width: 100%">
            <button style="flex: 1" :class="{ on: form.area === 'domestic' }" @click="form.area = 'domestic'">中国内地</button>
            <button style="flex: 1" :class="{ on: form.area === 'global' }" @click="form.area = 'global'">全球</button>
          </div>
        </div>
      </div>
      <div class="field">
        <label>套餐</label>
        <div v-if="planLoading" class="hint">正在读取套餐实例…</div>
        <div v-else-if="planOptions.length" class="seg" style="width: 100%">
          <button v-for="p in planOptions" :key="p.id" style="flex: 1" :class="{ on: form.planId === p.id }" @click="form.planId = p.id">{{ p.name }}</button>
        </div>
        <div v-else class="hint">该账户没有可选的套餐实例；ESA / EdgeOne 需要先在服务商侧购买套餐。</div>
      </div>
      <template #foot>
        <span class="left">接入后会自动创建 CNAME 或分配 NS 地址</span>
        <AButton :disabled="creating" @click="createOpen = false">取消</AButton>
        <AButton variant="primary" :loading="creating" :disabled="creating || planLoading || !form.name.trim() || !form.aid || (needsPlan && !form.planId)" @click="submitCreate">
          开始接入
        </AButton>
      </template>
    </AppModal>
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AddOutline,
  ArrowForwardOutline,
  CloudOutline,
  PulseOutline,
  RefreshOutline,
  SearchOutline,
  SwapHorizontalOutline,
  WarningOutline,
  InformationCircleOutline,
} from '@vicons/ionicons5';
import SparkChart from '../components/SparkChart.vue';
import AppModal from '../components/AppModal.vue';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { api } from '../../api';
import { providerMeta } from '../lib';
import {
  areaLabel,
  fetchSitesWithStats,
  fmtGB,
  fmtNum,
  siteStatus,
  statusMeta,
  trendText,
  type SitesStats,
  type SiteSummary,
} from '../sites';

import { vRow } from '../a11y';
const router = useRouter();
const route = useRoute();

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const sites = ref<SiteSummary[]>([]);
/** 聚合接口的整体统计。空值说明这一屏哪些数字是空的、为什么空 */
const stats = ref<SitesStats | null>(null);
const accounts = ref<any[]>([]);
const kw = ref('');
const providerFilter = ref('');
const statusFilter = ref('');
const view = ref<'card' | 'table'>('card');
const firstLoading = computed(() => loading.value && !loadedOnce.value);

const STATUS_FILTERS = [
  { key: 'active', label: '运行中', color: 'var(--ok)' },
  { key: 'paused', label: '已暂停', color: 'var(--text-4)' },
  { key: 'pending', label: '待验证', color: 'var(--warn)' },
  { key: 'error', label: '配置异常', color: 'var(--danger)' },
];

const STATUS_ORDER: Record<string, number> = { active: 0, error: 1, pending: 2, paused: 3 };

const sorted = computed(() =>
  [...sites.value].sort((a, b) => {
    const sa = STATUS_ORDER[siteStatus(a)] ?? 9;
    const sb = STATUS_ORDER[siteStatus(b)] ?? 9;
    if (sa !== sb) return sa - sb;
    return Number(b.metrics?.fluxGB || 0) - Number(a.metrics?.fluxGB || 0);
  }),
);

const filtered = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return sorted.value.filter((s) => {
    if (providerFilter.value && s.route !== providerFilter.value) return false;
    if (statusFilter.value && siteStatus(s) !== statusFilter.value) return false;
    if (!q) return true;
    return `${s.name} ${s.accountName} ${s.plan} ${s.providerName}`.toLowerCase().includes(q);
  });
});

const providerFacets = computed(() => {
  const map = new Map<string, { name: string; count: number }>();
  sites.value.forEach((s) => {
    const cur = map.get(s.route);
    if (cur) cur.count += 1;
    else map.set(s.route, { name: s.providerName || providerMeta(s.route).name, count: 1 });
  });
  return [...map.entries()].map(([route, v]) => ({ route, ...v })).sort((a, b) => b.count - a.count);
});

const accountCount = computed(() => new Set(sites.value.map((s) => s.accountName)).size);
const stat = computed(() => {
  const active = sites.value.filter((s) => siteStatus(s) === 'active').length;
  const errors = sites.value.filter((s) => siteStatus(s) === 'error').length;
  const pending = sites.value.filter((s) => siteStatus(s) === 'pending').length;
  const requests = sites.value.reduce((n, s) => n + Number(s.metrics?.requests || 0), 0);
  const flux = sites.value.reduce((n, s) => n + Number(s.metrics?.fluxGB || 0), 0);
  return {
    active,
    activeRate: sites.value.length ? Math.round((active / sites.value.length) * 100) : 0,
    errors,
    pending,
    paused: sites.value.filter((s) => siteStatus(s) === 'paused').length,
    // 「待处理」的三个组成部分必须都在说明里写出来，否则 2 这个数对不上 1 个异常
    issues: errors + pending + sites.value.filter((s) => siteStatus(s) === 'paused').length,
    requests,
    flux,
  };
});

// 模板里多处调用 statusCount：一次遍历建计数表，避免每个徽标各扫一遍站点列表
const statusCounts = computed(() => {
  const m: Record<string, number> = { active: 0, error: 0, pending: 0, paused: 0 };
  for (const s of sites.value) {
    const k = siteStatus(s);
    m[k] = (m[k] || 0) + 1;
  }
  return m;
});
function statusCount(key: string) {
  return statusCounts.value[key] || 0;
}

function hasMetrics(s: SiteSummary) {
  return !!s.metrics && (Number(s.metrics.requests) > 0 || Number(s.metrics.fluxGB) > 0);
}

function hitRateText(s: SiteSummary) {
  const r = s.metrics?.hitRate;
  return r === null || r === undefined ? '—' : `${r}%`;
}

/** 一个站点都没采到指标时，整块流量口径都不成立——这时不能说 0 */
const anyMetrics = computed(() => sites.value.some((s) => hasMetrics(s)));

function certDays(s: SiteSummary) {
  const d = s.cert?.days;
  if (d === null || d === undefined) return s.cert?.status === 'none' ? '未配置' : '—';
  return `${d} 天`;
}

function certTone(s: SiteSummary) {
  const d = s.cert?.days;
  if (d === null || d === undefined) return undefined;
  if (d <= 7) return 'var(--danger)';
  if (d <= 30) return 'var(--warn)';
  return undefined;
}

function clearFilter() {
  kw.value = '';
  providerFilter.value = '';
  statusFilter.value = '';
}

function openSite(s: SiteSummary) {
  router.push(`/v2/sites/${encodeURIComponent(s.id)}`);
}

// ---- 接入站点 ----
const createOpen = ref(false);
const creating = ref(false);
const focus = ref('');
const planOptions = ref<{ id: string; name: string }[]>([]);
const planLoading = ref(false);
const form = ref({ aid: 0, name: '', access: 'NS', area: 'domestic', planId: '' });
const selectedAccount = computed(() => accounts.value.find((a: any) => Number(a.id) === Number(form.value.aid)));
const createAccounts = computed(() => accounts.value.filter((a: any) => a?.can_create === true));
const needsPlan = computed(() => ['aliyun_esa', 'tencent_edgeone'].includes(String(selectedAccount.value?.type || '')));

async function loadPlans(aid: number) {
  planOptions.value = [];
  form.value.planId = '';
  if (!aid) return;
  planLoading.value = true;
  try {
    const res = await api<any>('GET', `/cdn/accounts/${aid}/plan-instances`);
    if (res?.code !== 0 || !Array.isArray(res.data)) return;
    planOptions.value = res.data
      .map((p: any) => ({
        id: String(p.InstanceId ?? p.PlanId ?? p.instanceId ?? p.planId ?? ''),
        name: String(p.PlanName ?? p.Name ?? p.PlanType ?? p.PlanId ?? '套餐'),
      }))
      .filter((p: { id: string }) => p.id);
    if (planOptions.value.length && !planOptions.value.some((p) => p.id === form.value.planId)) {
      form.value.planId = planOptions.value[0].id;
    }
  } catch {
    planOptions.value = [];
  } finally {
    planLoading.value = false;
  }
}

function selectAccount(aid: number) {
  form.value.aid = aid;
  void loadPlans(aid);
}

function openCreate(domainName = '') {
  const aid = createAccounts.value[0]?.id || 0;
  form.value = { aid, name: String(domainName || ''), access: 'NS', area: 'domestic', planId: '' };
  createOpen.value = true;
  void loadPlans(aid);
}

async function submitCreate() {
  if (creating.value || !form.value.aid || !form.value.name.trim()) return;
  creating.value = true;
  try {
    const providerType = String(selectedAccount.value?.type || '');
    const edgeOne = providerType === 'tencent_edgeone';
    const area = edgeOne && form.value.area === 'domestic' ? 'mainland' : form.value.area;
    const res = await api<any>('POST', `/cdn/accounts/${form.value.aid}/sites`, {
      siteName: form.value.name.trim(),
      accessType: form.value.access,
      coverage: area,
      area,
      type: edgeOne ? (form.value.access === 'NS' ? 'full' : 'partial') : undefined,
      instanceId: form.value.planId || undefined,
      planId: form.value.planId || undefined,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '接入失败');
    toast.ok('已提交接入，等待归属验证');
    createOpen.value = false;
    await reload();
  } catch (e: any) {
    toast.error(e?.message || '接入失败，请稍后重试');
  } finally {
    creating.value = false;
  }
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await fetchSitesWithStats(force);
    stats.value = res.stats;
    sites.value = res.sites.sort((a, b) => Number(b.metrics?.fluxGB || 0) - Number(a.metrics?.fluxGB || 0));
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
      sites.value = [];
      stats.value = null;
    } else {
      toast.error('刷新失败，当前显示的是上一次的站点列表');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

async function reload() {
  await load(true);
}

onMounted(async () => {
  load();
  try {
    const res = await api<any>('GET', '/cdn/accounts');
    if (res?.code === 0) accounts.value = Array.isArray(res.data) ? res.data : res.data?.list || [];
  } catch {
    accounts.value = [];
  }
  if (String(route.query.new || '') === '1') openCreate(String(route.query.domain || ''));
});
</script>

<style scoped>
.site-note-link {
  margin-left: 4px;
  color: var(--accent);
  text-decoration: none;
}
.site-note-link:hover {
  text-decoration: underline;
}

/* 口径不成立的 KPI：灰掉数值，但仍占位——会让四个卡变三个，布局跳动 */
.kpi-na .v {
  color: var(--text-4);
}

/* 事实说明条：不是警告，也不该被当成错误——用中性色，别用黄 */
.site-note {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 0 0 14px;
  padding: 10px 13px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.site-note svg {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  color: var(--text-4);
}
.site-note b {
  color: var(--text-2);
  font-weight: 600;
}

.site-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  font-size: 11.5px;
  color: var(--text-3);
  gap: 10px;
}

/* ---------- 首屏镜像骨架（阶段 7） ---------- */
.site-loaderr {
  margin-top: 8px;
}
.site-card--mirror {
  cursor: default;
  pointer-events: none;
}
.site-card--mirror .site-card__id {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 3px;
}
.site-card--mirror .site-card__stats > div {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.site-m-ava {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  flex: 0 0 auto;
}
.site-m-name {
  display: block;
  width: 66%;
  height: 13px;
  border-radius: 5px;
}
.site-m-sub {
  display: block;
  width: 48%;
  height: 9px;
  border-radius: 4px;
}
.site-m-chip {
  width: 54px;
  height: 20px;
  border-radius: 99px;
  flex: 0 0 auto;
  margin-left: auto;
}
.site-m-chart {
  display: block;
  width: 100%;
  height: 52px;
  border-radius: 10px;
}
.site-m-num {
  display: block;
  width: 42px;
  height: 13px;
  border-radius: 5px;
}
.site-m-cap {
  display: block;
  width: 54px;
  height: 8px;
  border-radius: 4px;
  margin-top: 2px;
}
.site-m-foot {
  display: block;
  width: 62%;
  height: 9px;
  border-radius: 4px;
}
.site-m-kpi-v {
  display: inline-block;
  width: 58px;
  height: 26px;
  border-radius: 7px;
  vertical-align: middle;
}
.site-m-kpi-d {
  display: inline-block;
  width: 72%;
  height: 9px;
  border-radius: 4px;
  vertical-align: middle;
}
.site-m-facet {
  display: inline-block;
  width: 16px;
  height: 8px;
  border-radius: 4px;
  vertical-align: middle;
}
.facet-mirror {
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 30px;
}
.site-m-fdot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.site-m-fname {
  display: inline-block;
  width: 84px;
  height: 10px;
  border-radius: 4px;
}
.site-m-mc {
  display: inline-block;
  width: 14px;
  height: 7px;
  border-radius: 3px;
  vertical-align: middle;
}
.site-mtable .cell-name {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.site-m-tag {
  display: inline-block;
  width: 64px;
  height: 18px;
  border-radius: 99px;
}
.site-m-act {
  display: inline-block;
  width: 62px;
  height: 10px;
  border-radius: 4px;
}

.site-mobilebar {
  display: none;
}
@container (max-width: 760px) {
  .site-mobilebar {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    padding-bottom: 4px;
    margin-bottom: 10px;
    scrollbar-width: none;
  }
  .site-mobilebar::-webkit-scrollbar {
    display: none;
  }
  .site-mobilebar button {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 29px;
    padding: 0 10px;
    border-radius: 99px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text-3);
    font-size: 11.5px;
    cursor: pointer;
  }
  .site-mobilebar button span {
    font-family: var(--font-mono);
    font-size: 9.5px;
    color: var(--text-4);
  }
  .site-mobilebar button.on {
    border-color: color-mix(in srgb, var(--accent) 34%, transparent);
    background: color-mix(in srgb, var(--accent) 10%, var(--surface));
    color: var(--text);
  }
  .site-mobilebar button.on span {
    color: var(--accent);
  }
}
</style>
