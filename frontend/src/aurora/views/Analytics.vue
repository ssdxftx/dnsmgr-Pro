<template>
  <section class="view is-active">
    <TopProgress :active="(loading || detailLoading) && !!overview" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Observability / Traffic</div>
        <h1>流量分析</h1>
        <p>
          数据来自各服务商的统计接口：<b style="color: var(--text)">流量、带宽、请求数、命中率与响应码</b>。
          切换服务商即切换口径；该服务商不提供的指标会直接写明，不用别的来源顶替。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading || detailLoading" :disabled="detailLoading" @click="load(true)"><RefreshOutline />刷新</AButton>
        <AButton :disabled="!detail || detailLoading" @click="exportCsv"><DownloadOutline />导出 CSV</AButton>
      </div>
    </div>

    <!-- 数据源 + 时间范围 -->
    <div class="src-bar">
      <div v-if="firstLoading" class="src-scroll" aria-busy="true" aria-label="正在加载服务商统计">
        <div v-for="n in 3" :key="n" class="src src--mirror">
          <span class="sk-b tr-m-sdot" />
          <span class="sk-b tr-m-sname" />
          <span class="sk-b tr-m-sval" />
        </div>
      </div>
      <div v-else-if="providers.length" class="src-scroll">
        <button
          v-for="p in providers"
          :key="p.route"
          class="src"
          :class="{ on: provider === p.route }"
          @click="pickProvider(p.route)"
        >
          <i class="dot" :class="p.status" />
          <span class="nm">{{ p.name }}</span>
          <span class="mt tnum">{{ basicOf(p, 'flux') !== null ? fmtBytes(basicOf(p, 'flux'), 0) : '—' }}</span>
          <span v-if="shares[p.route] !== null" class="sh tnum">{{ (shares[p.route] ?? 0).toFixed(1) }}%</span>
        </button>
      </div>
      <div v-else class="src-scroll src-none">暂无可切换的服务商</div>
      <div class="seg src-seg">
        <button v-for="r in RANGES" :key="r.key" :class="{ on: range === r.key }" @click="pickRange(r.key)">
          {{ r.short }}
        </button>
      </div>
    </div>

    <div v-if="banner" class="tr-banner">
      <AlertCircleOutline />
      <span>{{ banner }}</span>
    </div>

    <!-- 首次加载失败：错误态 + 重新加载 -->
    <div v-if="loadFailed" class="card empty-state tr-loaderr">
      <WarningOutline />
      <div>统计数据加载失败</div>
      <span>{{ loadError || '没有取到统计概览，请检查网络或服务后重试。' }}</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="load(true)"><RefreshOutline />重新加载</AButton>
    </div>

    <!-- 空态：没有服务商可看 -->
    <div v-else-if="!loading && !providers.length" class="card tr-empty">
      <h3>暂无可展示的统计数据</h3>
      <p>{{ emptyText }}</p>
    </div>

    <template v-else>
      <!-- KPI -->
      <div class="kpi-row tr-kpis">
        <div class="kpi accent tr-kpi">
          <div class="l"><CloudDownloadOutline />总流量<span class="tag">{{ rangeMeta.short }}</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b tr-m-kpi" /><template v-else>{{ kpiText('flux') }}</template>
          </div>
          <div class="d"><span class="dw">
            <span v-if="firstLoading" class="sk-b tr-m-kpid" /><template v-else>{{ kpiSub('flux') }}</template>
          </span></div>
          <div class="tr-spark">
            <span v-if="firstLoading" class="sk-b tr-m-spark" />
            <SparkChart v-else-if="kpiSpark('flux').length > 1" :points="kpiSpark('flux')" :height="44" stroke="var(--accent)" />
          </div>
        </div>

        <div class="kpi tr-kpi">
          <div class="l"><SpeedometerOutline />峰值带宽</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b tr-m-kpi" /><template v-else>{{ kpiText('bw') }}</template>
          </div>
          <div class="d"><span class="dw">
            <span v-if="firstLoading" class="sk-b tr-m-kpid" /><template v-else>{{ kpiSub('bw') }}</template>
          </span></div>
          <div class="tr-spark">
            <span v-if="firstLoading" class="sk-b tr-m-spark" />
            <SparkChart v-else-if="kpiSpark('bw').length > 1" :points="kpiSpark('bw')" :height="44" stroke="var(--info)" />
          </div>
        </div>

        <div class="kpi tr-kpi">
          <div class="l"><GitNetworkOutline />请求数</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b tr-m-kpi" /><template v-else>{{ kpiText('req') }}</template>
          </div>
          <div class="d"><span class="dw">
            <span v-if="firstLoading" class="sk-b tr-m-kpid" /><template v-else>{{ kpiSub('req') }}</template>
          </span></div>
          <div class="tr-spark">
            <span v-if="firstLoading" class="sk-b tr-m-spark" />
            <SparkChart v-else-if="kpiSpark('req').length > 1" :points="kpiSpark('req')" :height="44" stroke="var(--violet)" />
          </div>
        </div>

        <div class="kpi tr-kpi">
          <div class="l"><FlashOutline />缓存命中率</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b tr-m-kpi" />
            <template v-else>
              {{ kpiText('hitRate') }}
              <i v-if="kpiValue('hitRate') !== null" class="hr-bar" :style="{ '--p': kpiValue('hitRate') + '%' }" />
            </template>
          </div>
          <div class="d"><span class="dw">
            <span v-if="firstLoading" class="sk-b tr-m-kpid" /><template v-else>{{ kpiSub('hitRate') }}</template>
          </span></div>
          <div class="tr-spark">
            <span v-if="firstLoading" class="sk-b tr-m-spark" />
            <SparkChart v-else-if="kpiSpark('hitRate').length > 1" :points="kpiSpark('hitRate')" :height="44" stroke="var(--warn)" />
          </div>
        </div>
      </div>

      <!-- 主图 + 响应码 -->
      <div class="tr-main">
        <div class="card tr-chart">
          <div class="card-head">
            <h3>{{ metricTitle }}</h3>
            <span class="sub">{{ chartSub }}</span>
            <div class="right">
              <div class="seg seg-sm">
                <button v-for="m in METRICS" :key="m.key" :class="{ on: metric === m.key }" @click="metric = m.key">
                  {{ m.label }}
                </button>
              </div>
            </div>
          </div>

          <div class="ch-legend">
            <span v-for="s in chartSeries" :key="s.name" class="lg">
              <i :style="{ background: s.color, opacity: s.dashed ? 0.6 : 1 }" />{{ s.name }}
              <em v-if="s.dashed">参考</em>
            </span>
            <span v-if="metric === 'hitRate' && metricAvailable" class="lg"><i class="target" />目标 90%</span>
            <span class="lg-hint">悬停查看该时刻明细</span>
          </div>

          <div class="ch-wrap">
            <!-- 首屏/切换：占位块与真实图表同高（chartH），不塌缩 -->
            <div v-if="detailFirst" class="ch-mirror" :style="{ height: chartH + 'px' }" aria-busy="true" aria-label="正在加载流量图表">
              <span class="sk-b ch-m-plot" />
              <div class="ch-m-axis"><span v-for="n in 6" :key="n" class="sk-b ch-m-tick" /></div>
            </div>
            <div v-else-if="!detail" class="ch-empty">暂无可展示的统计数据</div>
            <div v-else-if="!metricAvailable" class="ch-empty">
              {{ providerName }} 当前数据源不提供「{{ currentMetricLabel }}」指标
            </div>
            <TrendChart
              v-else
              :series="chartSeries"
              :labels="detail.labels"
              :tips="detail.labels.map((l) => l.slice(5, 16))"
              :height="chartH"
              :unit="metricUnit"
              :target-line="metric === 'hitRate' ? { value: 90, label: '目标 90%' } : null"
            />
          </div>

          <div class="ch-foot">
            <span v-if="detail">数据截止 <b>{{ detail.meta.dataUntil.slice(5, 16) }}</b> · 延迟约 {{ detail.meta.delayMinutes }} 分钟</span>
            <span v-else>—</span>
            <span class="right-note">{{ rangeMeta.hint }} · {{ intervalLabel(detail?.interval) }} · 共 {{ detail?.labels.length || 0 }} 个点</span>
          </div>
        </div>

        <div class="card tr-codes">
          <div class="card-head">
            <h3>响应码分布</h3>
            <div v-if="slices.length" class="right">
              <span class="chip" :class="errRate > 2 ? 'warn' : 'ok'">
                <i class="g" />错误率 {{ errRate.toFixed(2) }}%
              </span>
            </div>
          </div>
          <div class="card-body codes-body">
            <div v-if="detailFirst" class="codes-mirror" aria-busy="true" aria-label="正在加载响应码分布">
              <span class="sk-b codes-m-donut" :style="{ width: donutSize + 'px', height: donutSize + 'px' }" />
              <div class="codes-m-rows">
                <span v-for="n in 4" :key="n" class="sk-b codes-m-row" />
              </div>
            </div>
            <template v-else-if="detail && slices.length">
              <DonutChart
                :items="codeItems"
                :size="donutSize"
                :ring="15"
                center-label="总请求"
                :center-value="fmtCount(totalRequests, 1)"
              />
              <div class="codes-list">
                <div v-for="c in slices" :key="c.key" class="code-row">
                  <i :style="{ background: codeColor(c.key) }" />
                  <span class="cl">{{ c.label }}</span>
                  <span class="cv tnum">{{ fmtCount(c.value) }}</span>
                  <span class="cp tnum">{{ c.percent.toFixed(2) }}%</span>
                </div>
                <div class="code-note">
                  <AlertCircleOutline />
                  <span v-if="fivePeakIdx >= 0">5xx 峰值在 <b>{{ detail.labels[fivePeakIdx] }}</b>，共 {{ fmtCount(fivePeakValue) }} 次</span>
                  <span v-else>区间内没有服务端错误</span>
                </div>
              </div>
            </template>
            <div v-else class="codes-empty">
              <AlertCircleOutline />
              <span>{{ detail ? codesEmptyText : '—' }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Top 榜 -->
      <div class="tr-bottoms">
        <div class="card">
          <div class="card-head"><h3>Top 域名</h3><span class="sub">按流量</span></div>
          <div class="card-body pad-sm">
            <div v-if="detailFirst" class="list-mirror" aria-busy="true" aria-label="正在加载 Top 数据">
              <span v-for="n in 5" :key="n" class="sk-b list-m-row" />
            </div>
            <BarRank
              v-else-if="tops.domain"
              :items="tops.domain.rows"
              :unit="chartUnit(tops.domain.unit)"
              clickable
              @pick="openDomain"
            />
            <div v-else class="top-empty">{{ topEmptyText }}</div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>Top URL</h3><span class="sub">按流量</span></div>
          <div class="card-body pad-sm">
            <div v-if="detailFirst" class="list-mirror" aria-busy="true" aria-label="正在加载 Top 数据">
              <span v-for="n in 5" :key="n" class="sk-b list-m-row" />
            </div>
            <BarRank v-else-if="tops.url" :items="tops.url.rows" :unit="chartUnit(tops.url.unit)" mono />
            <div v-else class="top-empty">{{ topEmptyText }}</div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>来源站点</h3><span class="sub">按流量</span></div>
          <div class="card-body pad-sm">
            <div v-if="detailFirst" class="list-mirror" aria-busy="true" aria-label="正在加载 Top 数据">
              <span v-for="n in 5" :key="n" class="sk-b list-m-row" />
            </div>
            <BarRank v-else-if="tops.referer" :items="tops.referer.rows" :unit="chartUnit(tops.referer.unit)" />
            <div v-else class="top-empty">{{ topEmptyText }}</div>
          </div>
        </div>
      </div>

      <div class="tr-meta">
        <span>查询耗时 {{ detail?.meta.tookMs || 0 }} ms</span>
        <span>{{ detail?.meta.cached ? '命中服务端统计缓存' : '实时查询服务商接口' }}</span>
        <span>粒度 {{ intervalLabel(detail?.interval) }}</span>
        <span class="mono">{{ providerName }} · {{ rangeMeta.label }}</span>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertCircleOutline,
  CloudDownloadOutline,
  DownloadOutline,
  FlashOutline,
  GitNetworkOutline,
  RefreshOutline,
  SpeedometerOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import SparkChart from '../components/SparkChart.vue';
import TrendChart from '../components/TrendChart.vue';
import DonutChart from '../components/DonutChart.vue';
import BarRank from '../components/BarRank.vue';
import {
  RANGES,
  METRICS,
  basicOf,
  breakdownOf,
  chartUnit,
  fivePeakIndex,
  fmtBytes,
  fmtBps,
  fmtCount,
  fmtPct,
  hasValue,
  intervalLabel,
  providerShares,
  seriesOf,
  seriesSummary,
  sparkOf,
  statWindow,
  statusSlices,
  type ChartSeries,
  type MetricKey,
  type RangeKey,
  type StatDetail,
  type StatOverview,
  type StatProviderCard,
} from '../analytics';

const router = useRouter();
const range = ref<RangeKey>('24h');
const provider = ref('');
const metric = ref<MetricKey>('flux');
const loading = ref(true);
const inflight = ref(false);
const detailLoading = ref(false);
const loadError = ref('');
const detailError = ref('');
const overview = ref<StatOverview | null>(null);
const detail = ref<StatDetail | null>(null);

const firstLoading = computed(() => loading.value && !overview.value && !loadError.value);
const loadFailed = computed(() => !!loadError.value && !overview.value && !loading.value);
const detailFirst = computed(() => (detailLoading.value || loading.value) && !detail.value && !detailError.value);
const providers = computed<StatProviderCard[]>(() => overview.value?.providers || []);
const shares = computed(() => providerShares(providers.value));
const currentCard = computed(() => providers.value.find((p) => p.route === provider.value) || null);
const rangeMeta = computed(() => RANGES.find((r) => r.key === range.value) || RANGES[0]);
const providerName = computed(() => currentCard.value?.name || '当前服务商');
const metricMeta = computed(() => METRICS.find((m) => m.key === metric.value) || METRICS[0]);
const metricUnit = computed(() => metricMeta.value.unit);
const currentMetricLabel = computed(() => metricMeta.value.label);

const metricTitle = computed(
  () => ({ flux: '流量与回源', bw: '带宽曲线', req: '请求量', hitRate: '缓存命中率' })[metric.value],
);

/** 四项 KPI 对应的后端指标 key（命中率两套别名都认） */
const kpiSeries = computed(() => {
  const d = detail.value;
  return {
    flux: seriesOf(d, 'flux'),
    bw: seriesOf(d, 'bw'),
    req: seriesOf(d, 'req'),
    hitRate: seriesOf(d, 'hit_rate', 'hit_rate_flux'),
  };
});

function basicKeyOf(key: MetricKey) {
  return key === 'hitRate' ? 'hit_rate' : key;
}

function kpiValue(key: MetricKey): number | null {
  const s = kpiSeries.value[key];
  if (hasValue(s)) return seriesSummary(s);
  // detail 缺该指标时退回 overview 卡片上的同区间基础值（例如部分缓存数据只有汇总）
  return basicOf(currentCard.value, basicKeyOf(key));
}

function kpiText(key: MetricKey): string {
  const v = kpiValue(key);
  if (v === null || !Number.isFinite(v)) return '—';
  if (key === 'flux') return fmtBytes(v);
  if (key === 'bw') return fmtBps(v);
  if (key === 'req') return fmtCount(v);
  return fmtPct(v);
}

function kpiSub(key: MetricKey): string {
  if (kpiValue(key) === null) return '当前数据源不提供该项';
  return { flux: '区间合计', bw: '区间峰值', req: '区间合计', hitRate: '区间均值' }[key];
}

function kpiSpark(key: MetricKey): number[] {
  return sparkOf(kpiSeries.value[key]);
}

const metricAvailable = computed(() => hasValue(kpiSeries.value[metric.value]));

const chartSeries = computed<ChartSeries[]>(() => {
  const d = detail.value;
  const s = kpiSeries.value[metric.value];
  if (!d || !hasValue(s)) return [];
  const unit = metricUnit.value;
  const values = s.values.map((v) => (v === null || !Number.isFinite(Number(v)) ? 0 : Number(v)));
  if (metric.value === 'flux') {
    const out: ChartSeries[] = [{ name: '流量', values, color: 'var(--accent)', type: 'area', unit }];
    const origin = seriesOf(d, 'bs_flux');
    if (hasValue(origin)) {
      out.push({
        name: '回源流量',
        values: origin!.values.map((v) => (v === null || !Number.isFinite(Number(v)) ? 0 : Number(v))),
        color: 'var(--info)',
        type: 'line',
        dashed: true,
        unit,
      });
    }
    return out;
  }
  if (metric.value === 'bw') return [{ name: '带宽', values, color: 'var(--accent)', type: 'area', unit }];
  if (metric.value === 'req') return [{ name: '请求数', values, color: 'var(--accent)', type: 'bar', unit }];
  return [{ name: '缓存命中率', values, color: 'var(--accent)', type: 'line', unit }];
});

const peakLabel = computed(() => {
  const s = kpiSeries.value.bw;
  if (!hasValue(s)) return '—';
  let idx = 0;
  let max = -Infinity;
  s!.values.forEach((v, i) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > max) {
      max = n;
      idx = i;
    }
  });
  return detail.value?.labels[idx] || '—';
});

const chartSub = computed(() => {
  if (!detail.value) return '';
  const s = kpiSeries.value[metric.value];
  if (!hasValue(s)) return '当前数据源不提供';
  const sum = seriesSummary(s);
  if (metric.value === 'flux') {
    const origin = seriesOf(detail.value, 'bs_flux');
    if (hasValue(origin)) return `区间合计 ${fmtBytes(sum)} · 回源 ${fmtBytes(seriesSummary(origin))}`;
    return `区间合计 ${fmtBytes(sum)}`;
  }
  if (metric.value === 'bw') return `区间峰值 ${fmtBps(sum)} · 出现在 ${peakLabel.value}`;
  if (metric.value === 'req') return `区间合计 ${fmtCount(sum)}`;
  return `区间均值 ${fmtPct(sum)} · 虚线为目标 90%`;
});

/* ---------------- 响应码分布 ---------------- */

const slices = computed(() => statusSlices(detail.value));
const totalRequests = computed(() => slices.value.reduce((a, b) => a + b.value, 0));
const errRate = computed(() => {
  const err = slices.value.filter((c) => c.key === '4xx' || c.key === '5xx').reduce((a, b) => a + b.value, 0);
  return totalRequests.value > 0 ? (err / totalRequests.value) * 100 : 0;
});
const codeColor = (k: string) =>
  ({ '2xx': 'var(--accent)', '3xx': 'var(--info)', '4xx': 'var(--warn)', '5xx': 'var(--danger)' })[k] || 'var(--text-4)';
const codeItems = computed(() =>
  slices.value.map((c) => ({ label: c.label, short: c.key, value: c.value, color: codeColor(c.key) })),
);
const fivePeakIdx = computed(() => fivePeakIndex(detail.value));
const fivePeakValue = computed(() => {
  const s = seriesOf(detail.value, 'sc_5xx');
  const idx = fivePeakIdx.value;
  return idx >= 0 && s ? Number(s.values[idx] || 0) : 0;
});

const codesEmptyText = computed(() => {
  if (!detail.value) return '暂无可展示的响应码数据';
  return detail.value.meta.cached
    ? '当前数据源没有响应码分布（统计缓存未包含，或该服务商不提供）'
    : `${providerName.value} 不提供响应码分布`;
});

/* ---------------- Top 榜 ---------------- */

const tops = computed(() => ({
  domain: breakdownOf(detail.value, 'domain'),
  url: breakdownOf(detail.value, 'url'),
  referer: breakdownOf(detail.value, 'referer'),
}));

const topEmptyText = computed(() => {
  if (!detail.value) return '暂无可展示的 Top 数据';
  return detail.value.meta.cached
    ? '统计缓存只含汇总指标，Top 榜需管理员实时查询'
    : `${providerName.value} 不提供该维度`;
});

/* ---------------- 提示条 ---------------- */

const banner = computed(() => {
  if (loadError.value) return loadError.value;
  if (detailError.value) return detailError.value;
  if (currentCard.value?.error) return `${currentCard.value.name}：${currentCard.value.error}`;
  const errs = detail.value?._errors;
  if (errs?.length) return errs.slice(0, 2).join('；');
  if (detail.value?.meta.status === 'empty' && !detailLoading.value) {
    return detail.value.meta.cached ? '该时间范围暂未缓存，请稍后再试' : '该时间范围暂无可展示的统计数据';
  }
  return '';
});

const emptyText = computed(() => {
  if (loadError.value) return loadError.value;
  return '当前账号还没有接入可统计的 CDN 域名，或没有统计权限（普通用户需要管理员开启统计缓存并授权）。';
});

// —— 响应式尺寸 ——
const vw = ref(typeof window !== 'undefined' ? window.innerWidth : 1200);
const onResize = () => (vw.value = window.innerWidth);
const chartH = computed(() => (vw.value < 520 ? 210 : vw.value < 900 ? 240 : 296));
const donutSize = computed(() => (vw.value < 520 ? 132 : 152));

/** 域名名 → id，Top 域名点一下直达解析工作台 */
const domainMap = ref<Record<string, number>>({});

function openDomain(name: string) {
  const id = domainMap.value[name.replace(/\.$/, '')];
  if (id) router.push(`/v2/domains/${id}`);
}

async function loadDomains() {
  if (Object.keys(domainMap.value).length) return;
  try {
    const res = await api<any>('GET', '/domains', { limit: 1000 }, { cache: 60_000 });
    const list = Array.isArray(res?.data) ? res.data : res?.data?.list || [];
    const map: Record<string, number> = {};
    for (const d of list) if (d?.name && d?.id) map[String(d.name)] = Number(d.id);
    domainMap.value = map;
  } catch {
    /* 订阅不到就退化成纯展示 */
  }
}

async function loadDetail(force = false) {
  const route = provider.value;
  if (!route) {
    detail.value = null;
    detailError.value = '';
    detailLoading.value = false;
    return;
  }
  detailLoading.value = true;
  detailError.value = '';
  const win = statWindow(range.value);
  try {
    const res = await api<any>(
      'GET',
      '/cdn/statistics/detail',
      { route, ...win, groups: 'traffic,bandwidth,request,cache,origin,status,top', top: 'domain,url,referer' },
      { cache: false, force },
    );
    if (route !== provider.value) return;
    if (res?.code !== 0) {
      detailError.value = res?.msg || '统计详情加载失败';
      return;
    }
    detail.value = res?.data || null;
  } catch (e: any) {
    if (route !== provider.value) return;
    detailError.value = e?.message || '统计详情加载失败';
  } finally {
    if (route === provider.value) detailLoading.value = false;
  }
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  loadError.value = '';
  const win = statWindow(range.value);
  const hadData = !!(overview.value && overview.value.providers.length);
  try {
    const res = await api<any>('GET', '/cdn/statistics/overview', win, { cache: false, force });
    if (res?.code !== 0) throw new Error(res?.msg || '统计概览加载失败');
    const data = res?.data || {};
    overview.value = { dataUntil: data.dataUntil || '', providers: Array.isArray(data.providers) ? data.providers : [] };
    if (!overview.value.providers.length) {
      provider.value = '';
      detail.value = null;
      return;
    }
    if (!overview.value.providers.some((p) => p.route === provider.value)) {
      provider.value = overview.value.providers[0].route;
      detail.value = null;
    }
    await loadDetail(force);
  } catch (e: any) {
    const msg = e?.message || '统计数据加载失败';
    if (hadData) {
      // 已有旧数据：保留图表与 KPI，只在顶部横幅提示刷新失败
      loadError.value = msg;
    } else {
      loadError.value = msg;
      overview.value = null;
      detail.value = null;
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

function pickProvider(route: string) {
  if (route === provider.value || detailLoading.value) return;
  provider.value = route;
  detail.value = null;
  detailError.value = '';
  loadDetail();
}

function pickRange(k: RangeKey) {
  if (k === range.value || loading.value) return;
  range.value = k;
  load();
}

function exportCsv() {
  const d = detail.value;
  if (!d) return;
  const keys = d.series.map((s) => s.key);
  const head = ['时间', ...keys];
  const lines = d.labels.map((t, i) => [t, ...d.series.map((s) => s.values[i] ?? '')].join(','));
  const csv = '\ufeff' + [head.join(','), ...lines].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `traffic-${providerName.value}-${range.value}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

onMounted(() => {
  window.addEventListener('resize', onResize, { passive: true });
  load();
  loadDomains();
});
onBeforeUnmount(() => window.removeEventListener('resize', onResize));
</script>

<style scoped>
/* —— 数据源 —— */
.src-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}
.src-scroll {
  display: flex;
  gap: 6px;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 1px;
}
.src-scroll::-webkit-scrollbar {
  display: none;
}
.src {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 11px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  white-space: nowrap;
  flex: 0 0 auto;
  transition: border-color 0.16s var(--ease), background 0.16s var(--ease);
}
.src:hover {
  border-color: var(--line-2);
}
.src.on {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: linear-gradient(160deg, color-mix(in srgb, var(--accent) 10%, var(--surface)), var(--surface) 70%);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 18%, transparent);
}
.src .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 14%, transparent);
}
.src .dot.partial {
  background: var(--warn);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 16%, transparent);
}
.src .nm {
  font-size: 12px;
  color: var(--text-2);
}
.src.on .nm {
  color: var(--text);
}
.src .mt {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
}
.src .sh {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
.src.on .sh {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.src-seg {
  flex: 0 0 auto;
}

/* —— KPI —— */
.tr-kpi {
  overflow: hidden;
}
.tr-kpi .v {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tr-kpi .tag {
  margin-left: 6px;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.04em;
  color: var(--text-4);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 0 4px;
  line-height: 14px;
}
.tr-spark {
  position: absolute;
  right: -8px;
  bottom: -2px;
  width: 48%;
  height: 44px;
  opacity: 0.55;
  pointer-events: none;
}
.delta {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  margin-right: 4px;
}
.delta svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.delta.up {
  color: var(--ok);
}
.delta.down {
  color: var(--danger);
}
.delta.flat {
  color: var(--text-4);
}
.hr-bar {
  width: 54px;
  height: 4px;
  border-radius: 3px;
  background: linear-gradient(90deg, var(--accent) var(--p), color-mix(in srgb, var(--text) 10%, transparent) var(--p));
  display: inline-block;
}

/* —— 主图 —— */
.tr-main {
  display: grid;
  grid-template-columns: minmax(0, 1.95fr) minmax(0, 1fr);
  gap: 16px;
  margin-bottom: 16px;
}
.tr-chart {
  min-width: 0;
}
.ch-legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  padding: 12px 20px 0;
}
.ch-legend .lg {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-3);
}
.ch-legend .lg i {
  width: 8px;
  height: 8px;
  border-radius: 2px;
}
.ch-legend .lg i.target {
  width: 12px;
  height: 0;
  border-radius: 0;
  border-top: 1px dashed var(--warn);
}
.ch-legend .lg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  border: 1px solid var(--line);
  border-radius: 3px;
  padding: 0 3px;
}
.ch-legend .lg-hint {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-4);
}
.ch-wrap {
  padding: 4px 10px 0 2px;
  min-height: 220px;
}
.ch-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 20px 16px;
  font-size: 10.5px;
  color: var(--text-4);
}
.ch-foot b {
  color: var(--text-3);
  font-weight: 500;
  font-family: var(--font-mono);
}
.ch-foot .right-note {
  margin-left: auto;
  font-family: var(--font-mono);
}

/* —— 响应码 —— */
.tr-codes .card-body {
  padding-top: 14px;
}
.codes-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.codes-body > :deep(.dc) {
  margin-top: 2px;
}
.codes-list {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.code-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  padding: 0 4px;
  border-radius: 7px;
  font-size: 11.5px;
}
.code-row:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.code-row i {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  flex: 0 0 auto;
}
.code-row .cl {
  color: var(--text-2);
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.code-row .cv {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
}
.code-row .cp {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  width: 44px;
  text-align: right;
}
.code-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 10px;
  padding: 9px 10px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 16%, transparent);
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-3);
}
.code-note svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.code-note b {
  color: var(--text-2);
  font-weight: 500;
}

/* —— 榜单 —— */
.tr-bottoms {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}
.tr-bottoms .pad-sm {
  padding: 12px 12px 14px;
}
.tr-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-top: 18px;
  font-size: 10.5px;
  color: var(--text-4);
}
.tr-meta .mono {
  margin-left: auto;
  font-family: var(--font-mono);
}

@media (max-width: 1180px) {
  .tr-main {
    grid-template-columns: 1fr;
  }
  .codes-body {
    flex-direction: row;
    align-items: center;
    gap: 22px;
  }
  .codes-list {
    flex: 1;
  }
}
@media (max-width: 900px) {
  .tr-bottoms {
    grid-template-columns: 1fr 1fr;
  }
  .tr-bottoms > .card:last-child {
    grid-column: 1 / -1;
  }
}
@media (max-width: 760px) {
  .src-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .src-seg {
    align-self: flex-start;
  }
  /* 标题与指标切换各占一行，避免四段小按钮被挤成竖排 */
  .tr-chart .card-head {
    flex-wrap: wrap;
    row-gap: 10px;
    align-items: center;
  }
  .tr-chart .card-head h3 {
    white-space: nowrap;
  }
  .tr-chart .card-head .sub {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tr-chart .card-head .right {
    margin-left: 0;
    width: 100%;
  }
  .tr-chart .seg {
    display: flex;
    width: 100%;
  }
  .tr-chart .seg button {
    flex: 1;
    padding: 0 4px;
    white-space: nowrap;
  }
  .ch-legend {
    padding-top: 8px;
    gap: 10px;
  }
  .tr-kpis {
    grid-template-columns: 1fr 1fr;
  }
  .tr-kpi .v {
    font-size: 21px;
  }
  .tr-kpi .d {
    font-size: 10.5px;
  }
  .tr-spark {
    opacity: 0.4;
    width: 56%;
  }
  .ch-legend .lg-hint {
    display: none;
  }
  .tr-bottoms {
    grid-template-columns: 1fr;
  }
  .tr-bottoms > .card:last-child {
    grid-column: auto;
  }
  .codes-body {
    flex-direction: column;
    gap: 10px;
  }
  .ch-foot {
    flex-wrap: wrap;
    row-gap: 2px;
  }
  .ch-foot .right-note {
    margin-left: 0;
  }
  .tr-meta .mono {
    margin-left: 0;
    width: 100%;
  }
}
@media (max-width: 420px) {
  .src .mt {
    display: none;
  }
  .tr-kpi .v {
    font-size: 19px;
  }
  .tr-kpi .tag {
    display: none;
  }
}
@media (max-width: 360px) {
  .tr-kpi .dw {
    display: none;
  }
}


/* ---------- 第 86 阶段：按后端统计目录重建后新增 ---------- */
.src .dot.partial,
.src .dot.timeout {
  background: var(--warn);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 16%, transparent);
}
.src .dot.empty,
.src .dot.error {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 16%, transparent);
}
.src-none {
  align-items: center;
  font-size: 11.5px;
  color: var(--text-4);
  padding-left: 2px;
}
.tr-banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 14px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 1px solid color-mix(in srgb, var(--warn) 22%, transparent);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-2);
}
.tr-banner svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.tr-empty {
  padding: 44px 24px;
  text-align: center;
}
.tr-empty h3 {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 550;
  color: var(--text);
}
.tr-empty p {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-3);
}
.ch-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 220px;
  padding: 0 20px;
  text-align: center;
  font-size: 12px;
  color: var(--text-4);
}
.codes-empty {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  width: 100%;
  padding: 14px 12px;
  border-radius: 9px;
  border: 1px dashed var(--line-2);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.codes-empty svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.8;
}
.top-empty {
  padding: 18px 4px;
  text-align: center;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-4);
}


/* ---------------- 阶段 9：流量分析镜像骨架与错误态 ---------------- */
.src--mirror {
  pointer-events: none;
  cursor: default;
}
.tr-m-sdot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.tr-m-sname {
  width: 64px;
  height: 10px;
}
.tr-m-sval {
  width: 38px;
  height: 9px;
  margin-left: auto;
}
.tr-m-kpi {
  display: inline-block;
  width: 62px;
  height: 24px;
  vertical-align: middle;
}
.tr-m-kpid {
  display: inline-block;
  width: 96px;
  height: 9px;
  vertical-align: middle;
}
.tr-m-spark {
  display: block;
  width: 100%;
  height: 44px;
  border-radius: 8px;
}
.ch-mirror {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 8px 4px 2px;
  box-sizing: border-box;
}
.ch-m-plot {
  display: block;
  flex: 1;
  min-height: 0;
  width: 100%;
  border-radius: 10px;
}
.ch-m-axis {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  flex: 0 0 auto;
}
.ch-m-tick {
  width: 34px;
  height: 8px;
}
.codes-mirror {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 6px 0;
}
.codes-m-donut {
  display: block;
  border-radius: 50%;
  flex: 0 0 auto;
}
.codes-m-rows {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.codes-m-row {
  display: block;
  width: 100%;
  height: 12px;
  border-radius: 5px;
}
.list-mirror {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 4px 2px;
}
.list-m-row {
  display: block;
  width: 100%;
  height: 26px;
  border-radius: 6px;
}
.tr-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}
</style>
