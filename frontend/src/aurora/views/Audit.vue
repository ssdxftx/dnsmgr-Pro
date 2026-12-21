<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Observability / Audit</div>
        <h1>审计日志</h1>
        <p>
          每一次改动都留痕：<b style="color: var(--text)">谁、从哪个 IP、改了什么字段</b>。
          私钥下载、凭据修改、证书吊销单独标出，不用翻请求体才知道出过什么事。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" :disabled="loading" @click="refresh">
          <RefreshOutline />{{ loading && loadedOnce ? '刷新中…' : '刷新' }}
        </AButton>
        <AButton :disabled="!events.length || firstLoading || loadFailed" @click="exportCsv">
          <DownloadOutline />导出 CSV
        </AButton>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载审计日志统计">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b au-m-kl" /></div>
        <div class="v tnum"><span class="sk-b au-m-kv" /></div>
        <div class="d"><span class="sk-b au-m-kd" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi accent">
        <div class="l"><DocumentTextOutline />{{ hasFilter ? '命中事件' : rangeMeta.label + '操作' }}</div>
        <div class="v tnum">{{ filtered.length }}</div>
        <div class="d">覆盖 {{ days.length }} 天 · {{ moduleLabel || '全部模块' }}</div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': failCount > 0 }">
        <div class="l"><AlertCircleOutline />失败 / 被拒</div>
        <div class="v tnum">{{ failCount }}</div>
        <div class="d">{{ failCount ? '展开行内看原因' : '当前范围内没有失败' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><ShieldCheckmarkOutline />敏感操作</div>
        <div class="v tnum">{{ sensitiveCount }}</div>
        <div class="d">私钥 / 凭据 / 吊销 / 权限</div>
      </div>
      <div class="kpi">
        <div class="l"><PeopleOutline />活跃操作者</div>
        <div class="v tnum">{{ actorCount }}</div>
        <div class="d">不含系统任务</div>
      </div>
    </div>

    <div class="au-toolbar">
      <div class="seg">
        <button v-for="r in RANGES" :key="r.key" :class="{ on: range === r.key }" @click="setRange(r.key)">
          {{ r.label }}
        </button>
      </div>

      <label class="au-select">
        <select v-model="module" @change="load()">
          <option value="">全部模块</option>
          <option v-for="m in moduleOptions" :key="m.key" :value="m.key">{{ m.label }}</option>
        </select>
        <ChevronDownOutline />
      </label>

      <div class="seg seg-sm">
        <button v-for="r in RESULTS" :key="r.value" :class="{ on: result === r.value }" @click="setResult(r.value)">
          {{ r.label }}
        </button>
      </div>

      <button class="au-toggle" :class="{ on: onlySensitive }" @click="onlySensitive = !onlySensitive">
        <ShieldCheckmarkOutline />只看敏感
      </button>

      <div class="input grow au-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜对象、用户、IP 或失败原因" @input="onKw" />
      </div>
    </div>

    <div class="au-grid">
      <div class="au-list">
        <div v-if="firstLoading" class="au-day au-day--mirror" aria-busy="true" aria-label="正在加载审计日志">
          <div class="au-sep">
            <span class="sk-b au-m-dayl" /><span class="sk-b au-m-dayk" /><span class="sk-b au-m-dayn" />
          </div>
          <div class="card au-card">
            <div v-for="n in 8" :key="n" class="au-row au-row--mirror">
              <span class="au-time"><span class="sk-b au-m-time" /></span>
              <span class="au-rail"><i class="au-dot" /></span>
              <span class="au-main">
                <span class="sk-b au-m-sum" :class="{ short: n % 3 === 0 }" />
                <span class="au-meta">
                  <span class="sk-b au-m-ava" />
                  <span class="sk-b au-m-who" />
                  <span class="sk-b au-m-chip" />
                  <span class="sk-b au-m-ip" />
                </span>
              </span>
              <span class="au-side"><span class="sk-b au-m-res" /><span class="sk-b au-m-ms" /></span>
            </div>
          </div>
        </div>

        <div v-else-if="loadFailed" class="card empty-state au-loaderr">
          <AlertCircleOutline />
          <b>审计日志加载失败</b>
          <span>没有取到当前筛选范围内的审计事件；列表未展示假数据，请检查服务后重试。</span>
          <AButton variant="primary" size="sm" style="margin-top: 10px" :loading="loading" :disabled="loading" @click="load()">
            <RefreshOutline />重新加载
          </AButton>
        </div>

        <div v-else-if="!days.length" class="empty-state">
          <DocumentTextOutline />
          <div>{{ events.length ? '没有符合条件的事件' : '还没有审计事件' }}</div>
          <span>{{ events.length ? '换个模块、结果或时间范围试试' : '改一条记录、签发一张证书，这里就会出现' }}</span>
          <button v-if="hasFilter" class="btn btn-sm" style="margin-top: 12px" @click="resetFilter">清除筛选</button>
        </div>

        <template v-else>
          <div v-for="day in days" :key="day.key" class="au-day">
            <div class="au-sep">
              <b>{{ day.label }}</b>
              <span>{{ day.key }}</span>
              <em>{{ day.items.length }} 条</em>
              <span v-if="day.failures" class="chip danger"><i class="g" />{{ day.failures }} 失败</span>
              <span v-if="day.sensitive" class="chip warn"><i class="g" />{{ day.sensitive }} 敏感</span>
            </div>

            <div class="card au-card">
              <button v-for="e in day.items" :key="e.id" class="au-row" :class="{ bad: e.result !== 1 }" @click="sel = e">
                <span class="au-time" :title="fullTime(e.addtime)">
                  <b>{{ timeOf(e.addtime).slice(0, 5) }}</b>
                </span>
                <span class="au-rail"><i class="au-dot" :class="e.result === 1 ? 'ok' : 'bad'" /></span>

                <span class="au-main">
                  <span class="au-sum">{{ e.summary }}</span>
                  <span class="au-meta">
                    <span class="au-ava" :class="{ sys: !e.uid }">{{ initial(e) }}</span>
                    <span class="who">{{ e.username || '系统' }}</span>
                    <span class="role">{{ e.user_role || (e.uid ? '' : '自动任务') }}</span>
                    <span class="sep">·</span>
                    <span class="chip mod" :class="moduleMeta(e.module).tone">{{ moduleMeta(e.module).label }}</span>
                    <code v-if="e.target_name" class="target">{{ e.target_name }}</code>
                    <span class="ip">{{ e.ip }}</span>
                  </span>
                  <span v-if="e.result !== 1 && e.errmsg" class="au-err">{{ e.errmsg }}</span>
                </span>

                <span class="au-side">
                  <span v-if="isSensitive(e)" class="sens" title="敏感操作"><ShieldCheckmarkOutline /></span>
                  <span class="res" :class="e.result === 1 ? 'ok' : 'bad'">{{ e.result === 1 ? '成功' : '失败' }}</span>
                  <span class="ms">{{ e.cost_ms }}ms</span>
                  <ChevronForwardOutline class="chev" />
                </span>
              </button>
            </div>
          </div>

          <div class="au-more">
            <span>已显示 {{ events.length }} 条<template v-if="total > events.length">，共 {{ total }} 条</template></span>
            <AButton v-if="total > events.length" size="sm" :loading="loadingMore" :disabled="loadingMore" @click="load(true)">
              {{ loadingMore ? '加载中…' : `加载更多 ${Math.min(PAGE_SIZE, total - events.length)} 条` }}
            </AButton>
            <span class="hint">按时间倒序 · 点击任意一行查看字段级变更</span>
          </div>
        </template>
      </div>

      <!-- 右栏 -->
      <aside class="au-side-col">
        <div class="card">
          <div class="card-head">
            <h3>近 7 天活跃度</h3>
            <div class="right"><span class="chip neutral">按小时</span></div>
          </div>
          <div class="card-body heat-body">
            <div v-if="!activity && activityError" class="au-side-err">
              <span>活跃度数据读取失败</span>
              <AButton size="sm" :loading="activityLoading" :disabled="activityLoading" @click="loadActivity()">
                <RefreshOutline />重试
              </AButton>
            </div>
            <div v-else-if="!activity" class="heat--mirror" aria-busy="true" aria-label="正在加载近 7 天活跃度">
              <div class="heat-hours">
                <span v-for="n in 4" :key="n" class="sk-b au-m-hh" />
              </div>
              <div class="heat">
                <div v-for="d in 7" :key="d" class="heat-row">
                  <span class="sk-b au-m-hl" />
                  <i v-for="h in 24" :key="h" class="cell sk-b au-m-cell" />
                </div>
              </div>
            </div>
            <template v-else>
              <div class="heat-hours">
                <span v-for="h in HOUR_TICKS" :key="h">{{ String(h).padStart(2, '0') }}</span>
              </div>
              <div class="heat">
                <div v-for="d in activity.days" :key="d.key" class="heat-row">
                  <span class="hl">{{ d.label === '今天' ? '今天' : d.short }}</span>
                  <i
                    v-for="(n, h) in d.hours"
                    :key="h"
                    class="cell"
                    :style="{ background: heatColor(n), opacity: n ? 1 : 0.5 }"
                    :title="`${d.short} ${String(h).padStart(2, '0')}:00 · ${n} 次`"
                  />
                </div>
              </div>
              <div class="heat-foot">
                <span>少</span>
                <i v-for="n in 4" :key="n" :style="{ background: heatColor(n * 2) }" />
                <span>多</span>
                <em>峰值 {{ heatPeak }} 次 / 小时</em>
              </div>
            </template>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>操作者</h3><span class="sub">近 30 天 · 按事件数</span></div>
          <div class="card-body actor-body">
            <div v-if="!activity && activityError" class="au-side-err">
              <span>操作者数据读取失败</span>
              <AButton size="sm" :loading="activityLoading" :disabled="activityLoading" @click="loadActivity()">
                <RefreshOutline />重试
              </AButton>
            </div>
            <div v-else-if="!activity" aria-busy="true" aria-label="正在加载操作者">
              <div v-for="n in 4" :key="n" class="actor-row actor-row--mirror">
                <span class="sk-b au-m-avabig" />
                <span class="am"><span class="sk-b au-m-actn" /><span class="sk-b au-m-actt" /></span>
                <span class="sk-b au-m-actc" />
              </div>
            </div>
            <template v-else>
              <div v-for="u in activity.users" :key="u.uid" class="actor-row">
                <span class="au-ava">{{ (u.name || '系')[0].toUpperCase() }}</span>
                <span class="am">
                  <span class="n">{{ u.name }}<em v-if="u.role">{{ u.role }}</em></span>
                  <span class="t">{{ timeOf(u.last) }} · {{ dayLabel(dayKey(u.last)) }}</span>
                </span>
                <span class="c tnum">{{ u.count }}</span>
              </div>
            </template>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>高频动作</h3><span class="sub">近 30 天</span></div>
          <div class="card-body act-body">
            <div v-if="!activity && activityError" class="au-side-err">
              <span>高频动作数据读取失败</span>
              <AButton size="sm" :loading="activityLoading" :disabled="activityLoading" @click="loadActivity()">
                <RefreshOutline />重试
              </AButton>
            </div>
            <div v-else-if="!activity" aria-busy="true" aria-label="正在加载高频动作">
              <div v-for="n in 6" :key="n" class="act-row act-row--mirror">
                <span class="sk-b au-m-acl" />
                <span class="sk-b au-m-acb" :class="{ short: n > 2 }" />
                <span class="sk-b au-m-acc" />
              </div>
            </div>
            <template v-else>
              <div v-for="a in actionRows" :key="a.action" class="act-row">
                <span class="al">
                  <i :class="actionMeta(a.action).tone" />
                  {{ actionMeta(a.action).label }}
                </span>
                <span class="ab"><i :style="{ width: barW(a.count) }" /></span>
                <span class="ac tnum">{{ a.count }}</span>
              </div>
            </template>
          </div>
        </div>
      </aside>
    </div>

    <!-- 详情 -->
    <AppModal
      v-if="sel"
      :title="sel.summary"
      :subtitle="`${sel.username || '系统'} · ${fullTime(sel.addtime).slice(5)} · ${sel.ip}`"
      :icon="sel.result === 1 ? DocumentTextOutline : AlertCircleOutline"
      :tone="sel.result === 1 ? (isSensitive(sel) ? 'warn' : 'accent') : 'danger'"
      size="lg"

      @close="sel = null"
    >
      <div class="ad-top">
        <span class="chip neutral">{{ moduleMeta(sel.module).label }}</span>
        <span class="chip" :class="actionMeta(sel.action).tone">{{ actionMeta(sel.action).label }}</span>
        <span class="res big" :class="sel.result === 1 ? 'ok' : 'bad'">{{ sel.result === 1 ? '执行成功' : '执行失败' }}</span>
        <span v-if="isSensitive(sel)" class="sens big"><ShieldCheckmarkOutline />敏感操作</span>
      </div>

      <div v-if="sel.result !== 1 && sel.errmsg" class="ad-err">
        <AlertCircleOutline />
        <div>
          <b>失败原因</b>
          <span>{{ sel.errmsg }}</span>
        </div>
      </div>

      <div v-if="isSensitive(sel) && sel.result === 1" class="ad-warn">
        <ShieldCheckmarkOutline />
        <span>这是一次敏感操作，操作者、来源 IP 与客户端已一并记录。</span>
      </div>

      <div class="ad-grid">
        <div class="ad-cell">
          <div class="k">操作者</div>
          <div class="v">{{ sel.username || '系统' }}<em v-if="sel.user_role">{{ sel.user_role }}</em></div>
        </div>
        <div class="ad-cell">
          <div class="k">来源 IP</div>
          <div class="v mono">{{ sel.ip }}</div>
        </div>
        <div class="ad-cell">
          <div class="k">客户端</div>
          <div class="v">{{ clientOf(sel) }}</div>
        </div>
        <div class="ad-cell">
          <div class="k">耗时</div>
          <div class="v mono">{{ sel.cost_ms }} ms</div>
        </div>
      </div>

      <h4 class="ad-h">字段变更</h4>
      <div v-if="sel.changes && sel.changes.length" class="diff">
        <div class="df-head">
          <span>字段</span><span>变更前</span><span /><span>变更后</span>
        </div>
        <div v-for="(c, i) in sel.changes" :key="i" class="df-row">
          <span class="df-f">{{ c.field }}</span>
          <span class="df-v old">{{ c.from || '—' }}</span>
          <span class="df-a">→</span>
          <span class="df-v new">{{ c.to || '（已清空）' }}</span>
        </div>
      </div>
      <div v-else class="ad-empty">
        <span>本次操作没有字段级变更</span>
        <em>下载、批量、导入这类动作只记录结果，不产生字段差异</em>
      </div>

      <h4 class="ad-h">请求</h4>
      <div class="ad-req">
        <span class="method" :class="sel.method">{{ sel.method }}</span>
        <code>{{ sel.path }}</code>
      </div>
      <details v-if="payload" class="ad-json">
        <summary>查看请求体</summary>
        <pre>{{ payload }}</pre>
      </details>

      <div class="ad-trace">
        <span>事件 #{{ sel.id }}</span>
        <span v-if="sel.target_name">对象 <code>{{ sel.target_name }}</code></span>
        <span class="grow" />
        <span>UTC+8</span>
      </div>

      <template #foot>
        <AButton @click="sel = null">关闭</AButton>
        <AButton v-if="routeOf(sel)" variant="primary" @click="goTarget(sel)">
          {{ targetLabel(sel) }}<ArrowForwardOutline />
        </AButton>
      </template>
    </AppModal>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  RefreshOutline,
  DownloadOutline,
  DocumentTextOutline,
  AlertCircleOutline,
  ShieldCheckmarkOutline,
  PeopleOutline,
  ChevronDownOutline,
  ChevronForwardOutline,
  SearchOutline,
  ArrowForwardOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  MODULES,
  actionMeta,
  moduleMeta,
  isSensitive,
  timeOf,
  dayKey,
  dayLabel,
  fullTime,
  clientOf,
  groupByDay,
  targetRoute,
  targetLabel,
  payloadPreview,
  type AuditEvent,
} from '../audit';

const router = useRouter();
const route = useRoute();

type RangeKey = 'today' | '7d' | '30d' | 'all';
const RANGES: { key: RangeKey; label: string; days: number }[] = [
  { key: 'today', label: '今日', days: 1 },
  { key: '7d', label: '7 天', days: 7 },
  { key: '30d', label: '30 天', days: 30 },
  { key: 'all', label: '全部', days: 0 },
];
const RESULTS: { value: '' | '1' | '0'; label: string }[] = [
  { value: '', label: '全部' },
  { value: '1', label: '成功' },
  { value: '0', label: '失败' },
];
const HOUR_TICKS = [0, 6, 12, 18];

const range = ref<RangeKey>('7d');
const module = ref('');
const result = ref<'' | '1' | '0'>('');
const kw = ref('');
const onlySensitive = ref(false);

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const events = ref<AuditEvent[]>([]);
const total = ref(0);
const PAGE_SIZE = 300;
const page = ref(1);
const loadingMore = ref(false);
const activity = ref<any>(null);
const activityError = ref(false);
const activityLoading = ref(false);
const sel = ref<AuditEvent | null>(null);
let pendingReload = false;

const rangeMeta = computed(() => RANGES.find((r) => r.key === range.value) || RANGES[1]);
const moduleLabel = computed(() => (module.value ? moduleMeta(module.value).label : ''));

const moduleOptions = Object.entries(MODULES).map(([key, m]) => ({ key, label: m.label }));

const filtered = computed(() => (onlySensitive.value ? events.value.filter(isSensitive) : events.value));
const days = computed(() => groupByDay(filtered.value));
const failCount = computed(() => filtered.value.filter((e) => e.result !== 1).length);
const sensitiveCount = computed(() => filtered.value.filter(isSensitive).length);
const actorCount = computed(() => new Set(filtered.value.filter((e) => e.uid > 0).map((e) => e.uid)).size);
const hasFilter = computed(() => !!module.value || result.value !== '' || !!kw.value || onlySensitive.value || range.value !== '7d');

const payload = computed(() => (sel.value ? payloadPreview(sel.value.detail) : ''));

const heatPeak = computed(() => {
  const d = activity.value?.days || [];
  return Math.max(1, ...d.flatMap((x: any) => x.hours));
});
const actionRows = computed(() => (activity.value?.actions || []).slice(0, 6));
const actMax = computed(() => Math.max(1, ...actionRows.value.map((a: any) => a.count)));

function barW(n: number) {
  return `${Math.max(8, (n / actMax.value) * 100)}%`;
}
function heatColor(n: number) {
  if (!n) return 'color-mix(in srgb, var(--text) 7%, transparent)';
  const level = Math.min(1, n / heatPeak.value);
  const pct = 18 + Math.round(level * 62);
  return `color-mix(in srgb, var(--accent) ${pct}%, transparent)`;
}
function initial(e: AuditEvent) {
  return (e.username || '系')[0].toUpperCase();
}
function routeOf(e: AuditEvent) {
  return targetRoute(e);
}
function goTarget(e: AuditEvent) {
  const r = routeOf(e);
  if (r) {
    sel.value = null;
    router.push(r);
  }
}

function setRange(k: RangeKey) {
  if (range.value === k) return;
  range.value = k;
  load();
}
function setResult(v: '' | '1' | '0') {
  if (result.value === v) return;
  result.value = v;
  load();
}
let kwTimer: any = null;
function onKw() {
  clearTimeout(kwTimer);
  kwTimer = setTimeout(() => load(), 260);
}

function startTime() {
  const d = new Date();
  if (range.value === 'today') d.setHours(0, 0, 0, 0);
  else if (range.value === '7d') d.setDate(d.getDate() - 7);
  else if (range.value === '30d') d.setDate(d.getDate() - 30);
  else return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * more = true 时往后翻一页并追加。
 * 审计日志一周有一千多条，一次拉 300 条是合理的；但只拉 300 条不给「看更多」，
 * 等于把剩下 1500 条藏起来——这比慢更糟。
 */
async function load(more = false) {
  if (inflight.value) {
    // 加载中又切了筛选：记下来，本轮结束立刻按最新条件再拉一次
    if (!more) pendingReload = true;
    return;
  }
  inflight.value = true;
  if (more) {
    loadingMore.value = true;
  } else {
    loading.value = true;
    if (!loadedOnce.value) loadError.value = false;
  }
  try {
    const res = await api<any>(
      'GET',
      '/audit/logs',
      {
        startTime: startTime(),
        module: module.value,
        result: result.value,
        kw: kw.value.trim(),
        pagesize: PAGE_SIZE,
        page: more ? page.value + 1 : 1,
      },
      { cache: false },
    );
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const data = res?.data ?? res;
    const list: AuditEvent[] = Array.isArray(data?.list) ? data.list : [];
    const mapped = list.map((e) => ({ ...e, changes: Array.isArray(e.changes) ? e.changes : [] }));
    if (more) {
      page.value += 1;
      events.value = events.value.concat(mapped);
    } else {
      page.value = 1;
      events.value = mapped;
    }
    total.value = Number(data?.total ?? events.value.length);
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (more) {
      appToast.error(`加载更多审计日志失败：${e?.message || '请稍后重试'}`);
    } else if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新审计日志失败：${e?.message || '当前显示的是上一次的结果'}`);
    }
  } finally {
    loading.value = false;
    loadingMore.value = false;
    inflight.value = false;
    if (pendingReload) {
      pendingReload = false;
      load();
    }
  }
}

function refresh() {
  load();
  loadActivity();
}

async function loadActivity() {
  if (activityLoading.value) return;
  activityLoading.value = true;
  try {
    const res = await api<any>('GET', '/audit/activity', undefined, { cache: 30_000 });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    activity.value = res?.data ?? res;
    activityError.value = false;
  } catch {
    if (activity.value) appToast.error('刷新审计活跃度失败，继续显示上一次的结果');
    else activityError.value = true;
  } finally {
    activityLoading.value = false;
  }
}

function resetFilter() {
  module.value = '';
  result.value = '';
  kw.value = '';
  onlySensitive.value = false;
  range.value = '7d';
  load();
}

function exportCsv() {
  const head = ['时间', '用户', '角色', '模块', '动作', '对象', '结果', 'IP', '耗时(ms)', '摘要', '失败原因'];
  const rows = filtered.value.map((e) =>
    [
      e.addtime,
      e.username || '系统',
      e.user_role || '',
      moduleMeta(e.module).label,
      actionMeta(e.action).label,
      e.target_name || '',
      e.result === 1 ? '成功' : '失败',
      e.ip,
      e.cost_ms,
      e.summary,
      e.errmsg || '',
    ]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(','),
  );
  const csv = '\ufeff' + [head.join(','), ...rows].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `audit-${range.value}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

onMounted(() => {
  // 从「用户与权限」点进来时带 ?kw=用户名，直接看这个人的操作
  const q = route.query.kw;
  if (typeof q === 'string' && q.trim()) {
    kw.value = q.trim();
    range.value = 'all';
  }
  load();
  loadActivity();
});
onBeforeUnmount(() => clearTimeout(kwTimer));
</script>

<style scoped>
/* 工具栏 */
.au-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.au-select {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.au-select select {
  appearance: none;
  height: 34px;
  padding: 0 30px 0 11px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-2);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
}
.au-select svg {
  position: absolute;
  right: 9px;
  width: 13px;
  height: 13px;
  stroke: var(--text-3);
  fill: none;
  pointer-events: none;
}
.au-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-3);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.au-toggle svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.au-toggle:hover {
  border-color: var(--line-2);
  color: var(--text-2);
}
.au-toggle.on {
  border-color: color-mix(in srgb, var(--warn) 40%, transparent);
  background: color-mix(in srgb, var(--warn) 10%, transparent);
  color: var(--warn);
}
.au-search {
  flex: 1 1 220px;
  min-width: 180px;
}

/* 两栏 */
.au-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 322px;
  gap: 16px;
  align-items: start;
}
.au-side-col {
  display: flex;
  flex-direction: column;
  gap: 14px;
  position: sticky;
  top: 4px;
}

/* 日期分隔 */
/* 一天一块，屏外的不渲染：一周一千多条时，滚动才不会一卡一卡 */
.au-day {
  content-visibility: auto;
  contain-intrinsic-size: auto 640px;
}
.au-day + .au-day {
  margin-top: 18px;
}
.au-sep {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 4px 8px;
}
.au-sep b {
  font-size: 12.5px;
  font-weight: 600;
}
.au-sep span {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
}
.au-sep em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
  margin-left: 2px;
}
.au-sep .chip {
  margin-left: 2px;
}

/* 时间轴行 */
.au-card {
  padding: 6px 0;
  overflow: hidden;
}
.au-row {
  display: grid;
  grid-template-columns: 56px 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 16px 10px 10px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  position: relative;
  transition: background 0.14s var(--ease);
}
.au-row:hover {
  background: color-mix(in srgb, var(--text) 3.5%, transparent);
}
.au-row.bad {
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 6%, transparent), transparent 42%);
}
.au-row.bad:hover {
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 9%, transparent), transparent 48%);
}
.au-time {
  text-align: right;
  line-height: 1.15;
}
.au-time b {
  display: block;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.au-time em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}
.au-rail {
  align-self: stretch;
  position: relative;
  display: flex;
  justify-content: center;
}
.au-rail::before {
  content: '';
  position: absolute;
  top: -10px;
  bottom: -10px;
  width: 1px;
  background: var(--line);
}
.au-row:first-child .au-rail::before {
  top: 50%;
}
.au-row:last-child .au-rail::before {
  bottom: 50%;
}
.au-dot {
  position: relative;
  z-index: 1;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  align-self: center;
  background: var(--ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 12%, transparent);
}
.au-dot.bad {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 14%, transparent);
}
.au-main {
  min-width: 0;
}
.au-sum {
  display: block;
  font-size: 13px;
  color: var(--text);
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.au-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
  min-width: 0;
  font-size: 10.5px;
  color: var(--text-3);
}
.au-ava {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-size: 8.5px;
  font-weight: 600;
  color: var(--accent-ink);
  background: linear-gradient(135deg, var(--accent), #8ba4ff);
  flex: 0 0 auto;
}
.au-ava.sys {
  background: color-mix(in srgb, var(--text) 14%, transparent);
  color: var(--text-3);
}
.au-meta .who {
  color: var(--text-2);
  font-size: 11px;
  white-space: nowrap;
}
.au-meta .role {
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.au-meta .role:empty {
  display: none;
}
.au-meta .sep {
  color: var(--text-4);
}
.au-meta .chip.mod {
  height: 18px;
  font-size: 9.5px;
  padding: 0 5px;
}
.au-meta .target {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.au-meta .ip {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  margin-left: auto;
  white-space: nowrap;
}
.au-err {
  display: block;
  margin-top: 4px;
  font-size: 10.5px;
  color: var(--danger);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.au-side {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.au-side .sens {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
}
.au-side .sens svg {
  width: 12px;
  height: 12px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.9;
}
.au-side .res {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 5px;
  white-space: nowrap;
}
.au-side .res.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 10%, transparent);
}
.au-side .res.bad {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}
.au-side .ms {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  width: 44px;
  text-align: right;
}
.au-side .chev {
  width: 13px;
  height: 13px;
  stroke: var(--text-4);
  fill: none;
  opacity: 0.5;
}
.au-row:hover .chev {
  opacity: 1;
  stroke: var(--accent);
}
.au-more {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 6px 4px;
  font-size: 10.5px;
  color: var(--text-4);
}
.au-more .hint {
  margin-left: auto;
  font-family: var(--font-mono);
}
.au-more .btn {
  height: 26px;
  padding: 0 10px;
  font-size: 11px;
}

/* 空状态 */



/* 骨架：首次加载镜像真实结构（KPI / 时间轴行 / 热力图 7×24 / 操作者 / 动作条） */
.au-m-kl, .au-m-kv, .au-m-kd, .au-m-dayl, .au-m-dayk, .au-m-dayn, .au-m-time,
.au-m-sum, .au-m-ava, .au-m-who, .au-m-chip, .au-m-ip, .au-m-res, .au-m-ms,
.au-m-hh, .au-m-hl, .au-m-cell, .au-m-avabig, .au-m-actn, .au-m-actt, .au-m-actc,
.au-m-acl, .au-m-acb, .au-m-acc {
  display: block;
}
.au-m-kl { width: 62px; height: 9px; }
.au-m-kv { width: 92px; height: 24px; margin-top: 4px; }
.au-m-kd { width: 74%; height: 9px; margin-top: 6px; }
.au-day--mirror { content-visibility: visible; }
.au-m-dayl { width: 62px; height: 12px; }
.au-m-dayk { width: 76px; height: 9px; }
.au-m-dayn { width: 30px; height: 9px; }
.au-row--mirror { pointer-events: none; }
.au-row--mirror:hover { background: transparent; }
.au-m-time { width: 36px; height: 11px; margin-left: auto; }
.au-m-sum { width: 78%; height: 12px; }
.au-m-sum.short { width: 56%; }
.au-meta { min-height: 16px; }
.au-m-ava { width: 16px; height: 16px; border-radius: 5px; flex: 0 0 auto; }
.au-m-who { width: 54px; height: 9px; }
.au-m-chip { width: 40px; height: 16px; border-radius: 5px; }
.au-m-ip { width: 72px; height: 9px; margin-left: auto; }
.au-m-res { width: 34px; height: 16px; border-radius: 5px; }
.au-m-ms { width: 34px; height: 9px; }
.au-loaderr { padding: 44px 20px; }
.au-loaderr > svg { width: 26px; height: 26px; stroke: var(--text-3); fill: none; stroke-width: 1.6; }
.au-side-err {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 26px 8px;
  font-size: 11px;
  color: var(--text-3);
}
.heat-hours .au-m-hh { height: 8px; border-radius: 4px; }
.heat--mirror .heat-row { min-height: 12px; }
.au-m-hl { width: 26px; height: 8px; align-self: center; }
.au-m-cell { height: 12px; border-radius: 2.5px; }
.actor-row--mirror { pointer-events: none; }
.au-m-avabig { width: 22px; height: 22px; border-radius: 7px; flex: 0 0 auto; }
.au-m-actn { width: 62px; height: 10px; }
.au-m-actt { width: 84px; height: 8px; margin-top: 5px; }
.au-m-actc { width: 22px; height: 14px; }
.act-row--mirror { pointer-events: none; }
.au-m-acl { width: 72px; height: 10px; }
.au-m-acb { width: 100%; height: 4px; border-radius: 3px; }
.au-m-acb.short { width: 58%; }
.au-m-acc { width: 20px; height: 10px; }

/* 热力图 */
.heat-body {
  padding-top: 14px;
}
.heat-hours {
  display: grid;
  grid-template-columns: 34px repeat(24, 1fr);
  gap: 2px;
  margin-bottom: 4px;
}
.heat-hours span {
  font-family: var(--font-mono);
  font-size: 8px;
  color: var(--text-4);
  grid-column: span 6;
}
.heat {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.heat-row {
  display: grid;
  grid-template-columns: 34px repeat(24, 1fr);
  gap: 2px;
  align-items: center;
}
.heat-row .hl {
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.cell {
  height: 12px;
  border-radius: 2.5px;
  display: block;
  transition: transform 0.12s var(--ease);
}
.cell:hover {
  transform: scale(1.25);
  outline: 1px solid var(--accent);
}
.heat-foot {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  font-size: 9.5px;
  color: var(--text-4);
}
.heat-foot i {
  width: 9px;
  height: 9px;
  border-radius: 2px;
}
.heat-foot em {
  margin-left: auto;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
}

/* 操作者 / 动作 */
.actor-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 12px;
}
.actor-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 4px;
  border-radius: 8px;
}
.actor-row:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.actor-row .am {
  min-width: 0;
  flex: 1;
}
.actor-row .n {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11.5px;
  color: var(--text);
}
.actor-row .n em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}
.actor-row .t {
  display: block;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  margin-top: 1px;
}
.actor-row .c {
  font-family: var(--font-display);
  font-size: 14px;
  color: var(--text-2);
}
.act-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 14px;
}
.act-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 28px;
  align-items: center;
  gap: 8px;
}
.act-row .al {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.act-row .al i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--text-4);
  flex: 0 0 auto;
}
.act-row .al i.ok {
  background: var(--ok);
}
.act-row .al i.info {
  background: var(--info);
}
.act-row .al i.warn {
  background: var(--warn);
}
.act-row .al i.danger {
  background: var(--danger);
}
.act-row .al i.violet {
  background: var(--violet);
}
.act-row .ab {
  height: 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  overflow: hidden;
}
.act-row .ab i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: color-mix(in srgb, var(--accent) 55%, transparent);
}
.act-row .ac {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
  text-align: right;
}

/* 详情 */
.ad-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ad-top .res.big {
  font-size: 10.5px;
  padding: 2px 8px;
  border-radius: 6px;
}
.ad-top .res.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 12%, transparent);
}
.ad-top .res.bad {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}
.ad-top .sens.big {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
  border-radius: 6px;
  padding: 2px 7px;
}
.ad-top .sens svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.ad-err,
.ad-warn {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin-top: 12px;
  padding: 11px 12px;
  border-radius: 10px;
  font-size: 12px;
  line-height: 1.6;
}
.ad-err {
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 20%, transparent);
  color: var(--text-2);
}
.ad-warn {
  background: color-mix(in srgb, var(--warn) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 18%, transparent);
  color: var(--text-2);
}
.ad-err svg,
.ad-warn svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  margin-top: 1px;
  fill: none;
  stroke-width: 1.8;
}
.ad-err svg {
  stroke: var(--danger);
}
.ad-warn svg {
  stroke: var(--warn);
}
.ad-err b {
  display: block;
  font-size: 11px;
  color: var(--danger);
  margin-bottom: 2px;
}
.ad-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  margin-top: 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
  background: var(--line);
}
.ad-cell {
  background: var(--surface);
  padding: 10px 12px;
}
.ad-cell .k {
  font-size: 10px;
  color: var(--text-4);
}
.ad-cell .v {
  font-size: 12.5px;
  color: var(--text);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ad-cell .v em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  margin-left: 6px;
}
.ad-cell .v.mono {
  font-family: var(--font-mono);
  font-size: 11.5px;
}
.ad-h {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-3);
  letter-spacing: 0.04em;
  margin: 18px 0 8px;
  text-transform: uppercase;
  font-family: var(--font-mono);
}
.diff {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}
.df-head,
.df-row {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr) 18px minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
}
.df-head {
  background: var(--surface-2);
  font-size: 9.5px;
  font-family: var(--font-mono);
  color: var(--text-4);
  letter-spacing: 0.05em;
}
.df-row + .df-row {
  border-top: 1px solid var(--line);
}
.df-f {
  font-size: 11.5px;
  color: var(--text-2);
}
.df-a {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  text-align: center;
}
.df-v {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 4px 8px;
  border-radius: 6px;
  white-space: pre-wrap;
  word-break: break-all;
}
.df-v.old {
  color: color-mix(in srgb, var(--danger) 82%, var(--text));
  background: color-mix(in srgb, var(--danger) 7%, transparent);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--danger) 45%, transparent);
}
.df-v.new {
  color: color-mix(in srgb, var(--ok) 82%, var(--text));
  background: color-mix(in srgb, var(--ok) 8%, transparent);
}
.ad-empty {
  padding: 14px;
  border: 1px dashed var(--line-2);
  border-radius: 10px;
  text-align: center;
}
.ad-empty span {
  display: block;
  font-size: 12px;
  color: var(--text-3);
}
.ad-empty em {
  display: block;
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 2px;
}
.ad-req {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--line);
}
.ad-req .method {
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--info) 12%, transparent);
  color: var(--info);
}
.ad-req .method.PUT {
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
}
.ad-req .method.DELETE {
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
}
.ad-req code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ad-json {
  margin-top: 8px;
}
.ad-json summary {
  cursor: pointer;
  font-size: 10.5px;
  color: var(--text-3);
  padding: 4px 0;
}
.ad-json pre {
  margin: 6px 0 0;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-3);
  max-height: 200px;
  overflow: auto;
}
.ad-trace {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.ad-trace code {
  font-size: 9.5px;
  color: var(--text-3);
}
.ad-trace .grow {
  flex: 1;
}

@media (max-width: 1180px) {
  .au-grid {
    grid-template-columns: 1fr;
  }
  .au-side-col {
    position: static;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
}
@media (max-width: 900px) {
  .au-side-col {
    grid-template-columns: 1fr 1fr;
  }
  .au-side-col > .card:first-child {
    grid-column: 1 / -1;
  }
}
@media (max-width: 760px) {
  .au-toolbar {
    gap: 8px;
  }
  .au-toolbar .seg {
    flex: 1 1 auto;
  }
  .au-toolbar .seg button {
    flex: 1;
  }
  .au-search {
    order: 9;
    flex: 1 1 100%;
  }
  .au-toggle {
    flex: 0 0 auto;
  }
  .au-row {
    grid-template-columns: 22px minmax(0, 1fr) auto;
    padding: 11px 12px;
    gap: 8px;
  }
  .au-time {
    display: none;
  }
  .au-meta .ip {
    display: none;
  }
  .au-side .ms {
    display: none;
  }
  .au-side .res {
    font-size: 9.5px;
  }
  .au-meta .target {
    max-width: 40vw;
  }
  .au-side-col {
    grid-template-columns: 1fr;
  }
  .au-side-col > .card:first-child {
    grid-column: auto;
  }
  .df-head {
    display: none;
  }
  .df-row {
    grid-template-columns: 1fr;
    gap: 4px;
    padding: 10px 12px;
  }
  .df-a {
    display: none;
  }
  .df-v.old {
    text-decoration: none;
  }
  .df-v.old::before {
    content: '原值 · ';
    color: var(--text-4);
    text-decoration: none;
  }
  .df-v.new::before {
    content: '新值 · ';
    color: var(--text-4);
  }
  .ad-grid {
    grid-template-columns: 1fr;
  }
  .au-more .hint {
    display: none;
  }
}
@media (max-width: 420px) {
  .au-meta .role,
  .au-meta .sep {
    display: none;
  }
  .au-sum {
    font-size: 12.5px;
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
}
</style>
