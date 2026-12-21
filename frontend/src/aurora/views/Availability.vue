<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Observability / Availability</div>
        <h1>可用性</h1>
        <p>
          同一条记录，从三个递归解析器各问一遍：<b style="color: var(--text)">解析是否一致、多久返回</b>。
          不一致比超时更隐蔽——它照样有答案，只是答错了。
          <br />
          <span style="color: var(--text-3)">
            三个出口都在这台服务器上发起，它说明的是「解析器之间是否一致」，不是「各地用户看到什么」。
          </span>
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新</AButton>
        <span v-if="probingAll" class="av-progress" role="status">拨测中 {{ probeDone }}/{{ activeCount }}</span>
        <AButton variant="primary" :loading="probingAll" :disabled="probingAll || firstLoading || !tasks.length" @click="probeAll">
          <SyncOutline />全部拨测
        </AButton>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><PulseOutline />整体可用率</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b av-m-kpi" />
          <template v-else>{{ data?.kpi.hasData ? fmtUptime(data.kpi.uptime) : '—' }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b av-m-kpid" />
          <template v-else-if="data?.kpi.hasData">近 24h · 有应答时答对 {{ fmtUptime(data.kpi.agreeRate) }}</template>
          <template v-else>{{ data ? '24 小时内没有拨测结果' : '拨测数据加载失败' }}</template>
        </div>
        <div v-if="firstLoading" class="av-upbar"><span class="sk-b av-m-upbar" /></div>
        <div v-else class="av-upbar"><i :style="{ width: (data?.kpi.uptime || 0) + '%' }" /></div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': !firstLoading && (data?.kpi.abnormalLines || 0) > 0 }">
        <div class="l"><AlertCircleOutline />异常线路</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b av-m-kpi" />
          <template v-else>{{ data ? data.kpi.abnormalLines : '—' }}<small>/{{ data ? data.kpi.activeTasks * 3 : 0 }}</small></template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b av-m-kpid" />
          <template v-else>{{ data ? `${data.kpi.abnormalTasks} 个任务当前异常` : '—' }}</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><SpeedometerOutline />平均解析耗时</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b av-m-kpi" />
          <template v-else>{{ data?.kpi.avgMs != null ? data.kpi.avgMs : '—' }}<small v-if="data?.kpi.avgMs != null">ms</small></template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b av-m-kpid" /><template v-else>只统计有响应的线路</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />24h 拨测</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b av-m-kpi" />
          <template v-else>{{ data ? data.kpi.probes24h : '—' }}<small v-if="data">轮</small></template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b av-m-kpid" /><template v-else>最近一次 {{ data ? relativeTime(data.kpi.lastRun) : '—' }}</template>
        </div>
      </div>
    </div>

    <div class="av-toolbar">
      <div class="seg">
        <button v-for="m in MODES" :key="m.key" :class="{ on: mode === m.key }" @click="mode = m.key">
          {{ m.label }}<template v-if="m.key === 'bad' && badCount"> · {{ badCount }}</template>
        </button>
      </div>

      <div class="av-legend">
        <span><i class="ok" />一致</span>
        <span><i class="warn" />不一致</span>
        <span><i class="danger" />超时</span>
        <em>异常优先排序</em>
      </div>

      <div class="input grow av-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜域名或任务名" />
      </div>
    </div>

    <!-- 首屏镜像骨架：与线路矩阵同表头结构（任务 / 期望值 / 3 条线路 / 最近 24 轮 / 可用率）× 5 行 -->
    <div v-if="firstLoading" class="card mx-card av-mxcard" :style="{ '--lines': 3 }" aria-busy="true" aria-label="正在加载可用性拨测矩阵">
      <div class="mx-head">
        <span class="c-task"><span class="sk-b av-m-th" /></span>
        <span class="c-expect"><span class="sk-b av-m-th short" /></span>
        <span v-for="l in 3" :key="l" class="c-line"><span class="sk-b av-m-th short" /></span>
        <span class="c-hist"><span class="sk-b av-m-th short" /></span>
        <span class="c-up"><span class="sk-b av-m-th short" /></span>
      </div>
      <div v-for="i in 5" :key="i" class="mx-row mx-row--mirror">
        <span class="c-task">
          <span class="sk-b av-m-dot" />
          <span class="sk-b av-m-name" />
          <span class="sk-b av-m-fq" />
        </span>
        <span class="c-expect"><span class="sk-b av-m-exval" /></span>
        <span v-for="l in 3" :key="l" class="c-line"><span class="sk-b av-m-lv" /><span class="sk-b av-m-lvsub" /></span>
        <span class="c-hist"><span v-for="h in 24" :key="h" class="sk-b av-m-histdot" /></span>
        <span class="c-up"><span class="sk-b av-m-upv" /></span>
      </div>
    </div>

    <div v-else-if="loadFailed" class="empty-state av-loaderr">
      <WarningOutline />
      <div>可用性拨测数据加载失败</div>
      <span>没有取到拨测矩阵与整体可用率；已有记录不受影响，请检查网络或服务后重试。</span>
      <AButton size="sm" variant="primary" style="margin-top: 10px" :loading="loading" @click="load(true)"><RefreshOutline />重新加载</AButton>
    </div>

    <div v-else-if="!shown.length" class="empty-state">
      <PulseOutline />
      <div>{{ tasks.length ? '当前筛选下没有拨测任务' : '还没有拨测任务' }}</div>
      <span>{{ tasks.length ? '换个筛选条件试试' : '在任务中心新建一个 DNS 检测任务，再回来点「全部拨测」' }}</span>
      <AButton v-if="tasks.length" size="sm" style="margin-top: 12px" @click="resetFilter">查看全部</AButton>
    </div>

    <!-- 桌面：线路矩阵 -->
    <!-- 列数跟着 lines 走：写死 4 列会在只返回三条线路时整体错位，
         历史条与「可用率」列会被挤到上一个表头下面 -->
    <div v-else class="card mx-card" :style="{ '--lines': lines.length || 3 }">
      <div class="mx-head">
        <span class="c-task">任务</span>
        <span class="c-expect">期望值</span>
        <span v-for="l in lines" :key="l.key" class="c-line">{{ l.label }}<em>{{ l.region }}</em></span>
        <span class="c-hist">最近 24 轮</span>
        <span class="c-up">可用率</span>
      </div>

      <button v-for="t in shown" :key="t.id" class="mx-row" :class="{ paused: t.active === 0 }" @click="open(t)">
        <span class="c-task">
          <i class="dot" :class="statusMeta(t.status).tone" />
          <span class="nm">{{ t.name }}</span>
          <span class="fq">{{ t.fqdn }}</span>
          <span class="chip type">{{ t.type }}</span>
        </span>

        <span class="c-expect">
          <code>{{ t.expect }}</code>
          <em>{{ t.interval }}</em>
        </span>

        <span v-for="l in t.lines" :key="l.key" class="c-line">
          <span class="lv" :class="l.status">
            <b>{{ l.status === 'timeout' ? '超时' : l.status === 'paused' || l.status === 'unknown' ? '—' : l.value }}</b>
            <em>{{ lineSub(l) }}</em>
          </span>
        </span>

        <span class="c-hist">
          <i v-for="(h, i) in t.history" :key="i" :class="statusMeta(h.status).tone" :title="`${h.t} · ${statusMeta(h.status).label}`" />
        </span>

        <span class="c-up">
          <!-- 没有结果时显示「—」：0.0% 会被读成「一直挂」，而它只是没拨过 -->
          <template v-if="t.active && t.lastRun">
            <b :class="upTone(t.uptime)">{{ fmtUptime(t.uptime) }}</b>
            <i class="upbar"><em :style="{ width: t.uptime + '%' }" :class="upTone(t.uptime)" /></i>
          </template>
          <b v-else class="muted">—</b>
        </span>
      </button>
    </div>

    <!-- 窄屏：任务卡 -->
    <div v-if="shown.length" class="mx-cards">
      <button v-for="t in shown" :key="t.id" class="mxc" :class="{ paused: t.active === 0 }" @click="open(t)">
        <div class="mxc-head">
          <i class="dot" :class="statusMeta(t.status).tone" />
          <b>{{ t.name }}</b>
          <span class="chip" :class="statusMeta(t.status).tone">{{ statusMeta(t.status).short }}</span>
        </div>
        <div class="mxc-fq">
          <code>{{ t.fqdn }}</code>
          <span class="chip type">{{ t.type }}</span>
          <span class="mxc-int">{{ t.interval }}</span>
        </div>
        <div class="mxc-lines">
          <div v-for="l in t.lines" :key="l.key" class="ml" :class="l.status">
            <span class="ln">{{ l.label }}<em>{{ l.region }}</em></span>
            <b>{{ l.status === 'timeout' ? '超时' : l.status === 'paused' || l.status === 'unknown' ? '—' : l.value }}</b>
            <span class="ms">{{ lineSub(l) }}</span>
          </div>
        </div>
        <div class="mxc-foot">
          <span class="strip"><i v-for="(h, i) in t.history" :key="i" :class="statusMeta(h.status).tone" /></span>
          <b v-if="t.active && t.lastRun" :class="upTone(t.uptime)">{{ fmtUptime(t.uptime) }}</b>
          <b v-else class="muted">—</b>
        </div>
      </button>
    </div>

    <div v-if="shown.length" class="lh-row">
      <div v-for="l in lineHealth" :key="l.key" class="lh">
        <div class="lh-top">
          <span class="lh-name">{{ l.label }}</span>
          <span class="lh-region">{{ l.region }}</span>
          <span class="lh-ratio" :class="l.ok === l.total ? 'ok' : l.ok === 0 ? 'bad' : 'warn'">{{ l.ok }}/{{ l.total }}</span>
        </div>
        <div class="lh-bar">
          <i :style="{ width: (l.total ? (l.ok / l.total) * 100 : 0) + '%' }" :class="l.ok === l.total ? 'ok' : l.ok === 0 ? 'bad' : 'warn'" />
        </div>
        <div class="lh-sub">
          <span>平均 {{ l.ms }} ms</span>
          <span v-if="l.timeout" class="bad">{{ l.timeout }} 次超时</span>
          <span v-if="l.mismatch" class="warn">{{ l.mismatch }} 次不一致</span>
        </div>
      </div>
    </div>

    <div v-if="shown.length" class="av-meta">
      <span>{{ shown.length }} 个任务 · {{ shown.length * 3 }} 条线路</span>
      <span v-if="data">查询耗时 {{ data.meta.tookMs }} ms</span>
      <span class="mono">出口：{{ lines.map((l) => `${l.label}（${l.region}）`).join(' / ') }}</span>
    </div>

    <AppModal
      v-if="sel"
      :title="sel.name"
      :subtitle="`${sel.fqdn} · ${sel.type} · ${sel.interval}`"
      :icon="sel.status === 'ok' ? CheckmarkCircleOutline : AlertCircleOutline"
      :tone="sel.status === 'ok' ? 'accent' : sel.status === 'paused' ? 'accent' : 'warn'"
      size="lg"

      @close="sel = null"
      :busy="probing">
      <div class="pv-top">
        <span class="pv-state" :class="statusMeta(sel.status).tone">
          <i />{{ statusMeta(sel.status).label }}
        </span>
        <span class="pv-up">24h 可用率 <b>{{ sel.lastRun ? fmtUptime(sel.uptime) : '—' }}</b></span>
        <span class="grow" />
        <span class="pv-last">最近 {{ relativeTime(sel.lastRun) }} · {{ clock(sel.lastRun) }}</span>
      </div>

      <div class="pv-grid">
        <div class="pv-cell">
          <span class="k">期望值</span>
          <span class="v mono">{{ sel.expect }}</span>
        </div>
        <div class="pv-cell">
          <span class="k">拨测间隔</span>
          <span class="v">{{ sel.interval }}</span>
        </div>
        <div class="pv-cell">
          <span class="k">下次拨测</span>
          <span class="v mono">{{ clock(sel.nextRun) }}</span>
        </div>
        <div class="pv-cell">
          <span class="k">任务编号</span>
          <span class="v mono">#{{ sel.id }}</span>
        </div>
      </div>

      <h4 class="pv-h">三条线路</h4>
      <div class="pv-lines">
        <div v-for="l in sel.lines" :key="l.key" class="pv-line" :class="l.status">
          <span class="pl-name">{{ l.label }}<em>{{ l.region }}</em></span>
          <span class="pl-val">
            <template v-if="l.status === 'timeout'">无响应</template>
            <template v-else-if="l.status === 'paused' || l.status === 'unknown'">未拨测</template>
            <template v-else>{{ l.value }}</template>
          </span>
          <span class="pl-ms">{{ l.ms ? l.ms + ' ms' : '—' }}</span>
          <span class="pl-ttl">{{ l.ttl ? 'TTL ' + l.ttl : '' }}</span>
          <span class="chip" :class="statusMeta(l.status).tone">{{ statusMeta(l.status).short }}</span>
        </div>
      </div>

      <div v-if="diffLines.length" class="pv-warn">
        <AlertCircleOutline />
        <span>
          {{ diffLines.map((l) => l.label).join('、') }} 返回的地址与期望值不同：
          <code>{{ diffLines[0].value }}</code> ≠ <code>{{ sel.expect }}</code>。可能是分线路解析、CDN 未生效或缓存未过期。
        </span>
      </div>

      <h4 class="pv-h">最近 24 轮</h4>
      <div class="pv-hist">
        <i v-for="(h, i) in sel.history" :key="i" :class="statusMeta(h.status).tone" :title="`${h.t} · ${statusMeta(h.status).label}`" />
      </div>
      <div class="pv-axis"><span>24 小时前</span><span>12 小时前</span><span>现在</span></div>

      <template #foot>
        <AButton :disabled="probing" @click="sel = null">关闭</AButton>
        <AButton :disabled="probing" @click="goDomain(sel)"><ArrowForwardOutline />解析工作台</AButton>
        <AButton variant="primary" :loading="probing" :disabled="probing" @click="probe(sel)">
          <SyncOutline />立即拨测
        </AButton>
      </template>
    </AppModal>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  RefreshOutline,
  SyncOutline,
  PulseOutline,
  AlertCircleOutline,
  CheckmarkCircleOutline,
  SpeedometerOutline,
  TimeOutline,
  SearchOutline,
  ArrowForwardOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { toast } from '../toast';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import {
  statusMeta,
  fmtUptime,
  relativeTime,
  clock,
  type ProbeOverview,
  type ProbeTask,
} from '../availability';

const router = useRouter();

const MODES = [
  { key: 'all', label: '全部' },
  { key: 'bad', label: '仅异常' },
  { key: 'paused', label: '已暂停' },
] as const;

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !tasks.value.length && !firstLoading.value);
const probing = ref(false);
const probingAll = ref(false);
const probeDone = ref(0);
const tasks = ref<ProbeTask[]>([]);
const lines = ref<ProbeOverview['lines']>([]);
const meta = ref<ProbeOverview['meta'] | null>(null);
const kpi = ref<ProbeOverview['kpi'] | null>(null);
const sel = ref<ProbeTask | null>(null);

const mode = ref<'all' | 'bad' | 'paused'>('all');
const kw = ref('');

const data = computed(() => (kpi.value && meta.value ? { kpi: kpi.value, meta: meta.value } : null));
const activeCount = computed(() => tasks.value.filter((t) => t.active).length);
/* 「仅异常」包含未拨测：没数据不是正常，它同样需要一次点击 */
const BAD_STATES = new Set(['timeout', 'mismatch', 'unknown']);
const badCount = computed(() => tasks.value.filter((t) => t.active && BAD_STATES.has(t.status)).length);

/* 未拨测排在「不一致」后面、正常前面：它需要处理，但还不算故障 */
const SEVERITY: Record<string, number> = { timeout: 0, mismatch: 1, unknown: 2, ok: 3, paused: 4 };

const shown = computed(() => {
  let list = tasks.value;
  if (mode.value === 'bad') list = list.filter((t) => t.active && BAD_STATES.has(t.status));
  if (mode.value === 'paused') list = list.filter((t) => !t.active);
  const q = kw.value.trim().toLowerCase();
  if (q) list = list.filter((t) => `${t.name} ${t.fqdn} ${t.expect}`.toLowerCase().includes(q));
  return [...list].sort((a, b) => (SEVERITY[a.status] ?? 9) - (SEVERITY[b.status] ?? 9) || a.id - b.id);
});

const lineHealth = computed(() =>
  lines.value.map((l) => {
    const cells = tasks.value
      .filter((t) => t.active)
      .map((t) => t.lines.find((x) => x.key === l.key))
      .filter(Boolean) as { status: string; ms: number }[];
    const ok = cells.filter((c) => c.status === 'ok').length;
    const msList = cells.filter((c) => c.ms > 0).map((c) => c.ms);
    return {
      ...l,
      ok,
      total: cells.length,
      ms: Math.round(msList.reduce((a, b) => a + b, 0) / (msList.length || 1)),
      timeout: cells.filter((c) => c.status === 'timeout').length,
      mismatch: cells.filter((c) => c.status === 'mismatch').length,
    };
  }),
);

const diffLines = computed(() =>
  sel.value ? sel.value.lines.filter((l) => l.status === 'mismatch') : [],
);

function lineSub(l: { status: string; ms: number }) {
  if (l.status === 'ok') return l.ms ? `${l.ms} ms` : '—';
  if (l.status === 'mismatch') return `${l.ms} ms · ≠ 期望`;
  if (l.status === 'timeout') return '无应答';
  if (l.status === 'unknown') return '还没拨过';
  return '已暂停';
}

function upTone(v: number) {
  if (v >= 99) return 'ok';
  if (v >= 97) return 'warn';
  return 'bad';
}

function open(t: ProbeTask) {
  sel.value = t;
}
function goDomain(t: ProbeTask) {
  sel.value = null;
  router.push(`/v2/domains/${t.domainId}`);
}
function resetFilter() {
  mode.value = 'all';
  kw.value = '';
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<ProbeOverview>('GET', '/dns-check/probe', undefined, { cache: false, force });
    if (res && typeof res === 'object' && 'code' in (res as any) && Number((res as any).code) !== 0) {
      throw new Error((res as any).msg || '可用性拨测数据加载失败');
    }
    const payload = (res as any)?.data ?? res;
    if (!payload || !Array.isArray(payload.tasks)) throw new Error('可用性拨测数据格式异常');
    tasks.value = payload.tasks;
    lines.value = payload.lines || [];
    kpi.value = payload.kpi;
    meta.value = payload.meta || null;
    loadedOnce.value = true;
    loadError.value = false;
    if (sel.value) {
      const fresh = tasks.value.find((t) => t.id === sel.value!.id);
      sel.value = fresh || null;
    }
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
      tasks.value = [];
      lines.value = [];
      kpi.value = null;
      meta.value = null;
    } else {
      toast.error('刷新失败，当前显示的是上一次的可用性数据');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}
async function probe(t: ProbeTask) {
  if (probing.value) return;
  probing.value = true;
  try {
    const res = await api<any>('POST', `/dns-check/tasks/${t.id}/probe`, {}, { cache: false });
    /* 拨不到记录（云端凭据失效、子域名下没有记录）时后端返回 code -1。
       原来这里只看 fresh.id，失败就静默什么都不做——用户以为按钮没点上。 */
    if (res?.code !== 0) {
      toast.error(res?.msg || '拨测失败');
      return;
    }
    const fresh = (res as any)?.data ?? res;
    if (fresh?.id) {
      const i = tasks.value.findIndex((x) => x.id === fresh.id);
      if (i >= 0) tasks.value[i] = fresh;
      sel.value = fresh;
      if (kpi.value) {
        const nextTasks = tasks.value.filter((x) => x.active);
        const okLines = nextTasks.flatMap((x) => x.lines).filter((l) => l.status === 'ok').length;
        const all = nextTasks.flatMap((x) => x.lines).length || 1;
        kpi.value.uptime = Number(((okLines / all) * 100).toFixed(1));
        kpi.value.abnormalLines = all - okLines;
        kpi.value.abnormalTasks = nextTasks.filter((x) => x.status !== 'ok').length;
        kpi.value.lastRun = fresh.lastRun;
      }
      toast.ok(`已拨测「${t.name}」，结果已更新`);
    }
  } catch (e: any) {
    toast.error(e?.message || '拨测失败');
  } finally {
    probing.value = false;
  }
}

async function probeAll() {
  if (probingAll.value) return;
  const list = tasks.value.filter((t) => t.active);
  if (!list.length) return;
  probingAll.value = true;
  probeDone.value = 0;
  let failed = 0;
  let firstMsg = '';
  try {
    for (const t of list) {
      try {
        const res = await api<any>('POST', `/dns-check/tasks/${t.id}/probe`, {}, { cache: false });
        if (res?.code === 0) {
          const fresh = (res as any)?.data ?? res;
          if (fresh?.id) {
            const i = tasks.value.findIndex((x) => x.id === fresh.id);
            if (i >= 0) tasks.value[i] = fresh;
          }
        } else {
          failed++;
          if (!firstMsg) firstMsg = String(res?.msg || '');
        }
      } catch (e: any) {
        failed++;
        if (!firstMsg) firstMsg = String(e?.message || '网络异常');
      }
      probeDone.value++;
    }
    await load(true);
    /* 部分失败必须报：全部成功时说一句，失败时说清几个、为什么。
       混在一起说「完成」会让「拨不到记录」的任务一直看起来没被处理。 */
    if (failed) {
      toast.warn(`${failed} 个任务拨测失败${firstMsg ? '：' + firstMsg : ''}`);
    } else {
      toast.ok(`已拨测 ${list.length} 个任务`);
    }
  } finally {
    probingAll.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.av-upbar {
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 10%, transparent);
  margin-top: 10px;
  overflow: hidden;
  width: 78%;
}
.av-upbar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: linear-gradient(90deg, var(--accent), #7dffd4);
  transition: width 0.5s var(--ease);
}

/* 工具栏 */
.av-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.av-legend {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 10.5px;
  color: var(--text-3);
}
.av-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.av-legend i {
  width: 7px;
  height: 7px;
  border-radius: 2px;
}
.av-legend i.ok {
  background: var(--ok);
}
.av-legend i.warn {
  background: var(--warn);
}
.av-legend i.danger {
  background: var(--danger);
}
.av-legend em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.av-search {
  flex: 1 1 200px;
  max-width: 300px;
  margin-left: auto;
}

/* 矩阵 */
.mx-card {
  padding: 0;
  overflow: hidden;
}
.mx-head,
.mx-row {
  display: grid;
  grid-template-columns: minmax(150px, 1.4fr) minmax(116px, 0.95fr) repeat(var(--lines, 3), minmax(92px, 1fr)) 118px 74px;
  gap: 10px;
  align-items: center;
  padding: 0 18px;
}
.mx-head > span {
  display: block;
  min-width: 0;
}
.mx-head {
  height: 40px;
  border-bottom: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.06em;
  color: var(--text-4);
  text-transform: uppercase;
}
.mx-head .c-line {
  display: flex;
  align-items: baseline;
  gap: 5px;
}
.mx-head .c-line em {
  font-style: normal;
  font-size: 8px;
  color: var(--text-4);
  opacity: 0.7;
}
.mx-row {
  width: 100%;
  border: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
  background: transparent;
  text-align: left;
  cursor: pointer;
  min-height: 62px;
  transition: background 0.14s var(--ease);
}
.mx-row:last-child {
  border-bottom: 0;
}
.mx-row:hover {
  background: color-mix(in srgb, var(--text) 3.5%, transparent);
}
.mx-row.paused {
  opacity: 0.55;
}
.c-task {
  display: grid;
  grid-template-columns: 8px auto auto minmax(0, 1fr);
  grid-template-areas: 'dot name type .' 'dot fq fq fq';
  column-gap: 8px;
  align-items: center;
  min-width: 0;
}
.c-task .dot {
  grid-area: dot;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ok);
}
.c-task .dot.warn {
  background: var(--warn);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 14%, transparent);
}
.c-task .dot.danger {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 14%, transparent);
}
.c-task .dot.neutral {
  background: var(--text-4);
}
.c-task .nm {
  grid-area: name;
  max-width: 100%;
  font-size: 12.5px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.c-task .fq {
  grid-area: fq;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.c-task .chip.type {
  grid-area: type;
  height: 17px;
  font-size: 9px;
  padding: 0 5px;
  font-family: var(--font-mono);
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.c-expect {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.c-expect code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.c-expect em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}
.c-line {
  min-width: 0;
}
.lv {
  display: block;
  padding: 5px 7px;
  border-radius: 7px;
  border: 1px solid transparent;
  min-width: 0;
}
.lv b {
  display: block;
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lv em {
  display: block;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  margin-top: 1px;
}
.lv.ok {
  background: color-mix(in srgb, var(--ok) 6%, transparent);
  border-color: color-mix(in srgb, var(--ok) 14%, transparent);
}
.lv.ok b {
  color: var(--text-2);
}
.lv.warn {
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
}
.lv.warn b {
  color: var(--warn);
}
.lv.danger {
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border-color: color-mix(in srgb, var(--danger) 22%, transparent);
}
.lv.danger b {
  color: var(--danger);
}
.lv.neutral {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.lv.neutral b {
  color: var(--text-4);
}
.c-hist {
  display: flex;
  gap: 2px;
  align-items: center;
}
.c-hist i {
  width: 3px;
  height: 18px;
  border-radius: 1px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  flex: 0 0 auto;
}
.c-hist i.ok {
  background: color-mix(in srgb, var(--ok) 62%, transparent);
}
.c-hist i.warn {
  background: var(--warn);
}
.c-hist i.danger {
  background: var(--danger);
}
.c-hist i.paused {
  background: color-mix(in srgb, var(--text) 10%, transparent);
}
.c-up {
  display: flex;
  flex-direction: column;
  gap: 3px;
  align-items: flex-end;
}
.c-up b {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
}
.c-up b.ok {
  color: var(--ok);
}
.c-up b.warn {
  color: var(--warn);
}
.c-up b.bad {
  color: var(--danger);
}
.c-up b.muted {
  color: var(--text-4);
}
.upbar {
  width: 58px;
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
  overflow: hidden;
}
.upbar em {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--ok);
}
.upbar em.warn {
  background: var(--warn);
}
.upbar em.bad {
  background: var(--danger);
}

/* 线路健康 */
.lh-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-top: 14px;
}
.lh {
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  padding: 11px 13px;
}
.lh-top {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.lh-name {
  font-size: 12px;
  color: var(--text);
}
.lh-region {
  font-size: 9px;
  color: var(--text-4);
}
.lh-ratio {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11px;
}
.lh-ratio.ok {
  color: var(--ok);
}
.lh-ratio.warn {
  color: var(--warn);
}
.lh-ratio.bad {
  color: var(--danger);
}
.lh-bar {
  height: 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  margin-top: 8px;
  overflow: hidden;
}
.lh-bar i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--ok);
  transition: width 0.5s var(--ease);
}
.lh-bar i.warn {
  background: var(--warn);
}
.lh-bar i.bad {
  background: var(--danger);
}
.lh-sub {
  display: flex;
  gap: 10px;
  margin-top: 6px;
  font-size: 9.5px;
  color: var(--text-4);
}
.lh-sub .bad {
  color: var(--danger);
}
.lh-sub .warn {
  color: var(--warn);
}

/* 窄屏卡片 */
.mx-cards {
  display: none;
  grid-template-columns: 1fr;
  gap: 10px;
}
.mxc {
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  padding: 12px 13px;
  text-align: left;
  cursor: pointer;
}
.mxc.paused {
  opacity: 0.6;
}
.mxc-head {
  display: flex;
  align-items: center;
  gap: 7px;
}
.mxc-head .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ok);
}
.mxc-head .dot.warn {
  background: var(--warn);
}
.mxc-head .dot.danger {
  background: var(--danger);
}
.mxc-head .dot.neutral {
  background: var(--text-4);
}
.mxc-head b {
  font-size: 13px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mxc-head .chip {
  height: 19px;
  font-size: 9.5px;
  flex: 0 0 auto;
}
.mxc-fq {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}
.mxc-fq code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mxc-fq .chip.type {
  height: 16px;
  font-size: 8.5px;
  padding: 0 4px;
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.mxc-int {
  margin-left: auto;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.mxc-lines {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-top: 10px;
}
.ml {
  padding: 7px 8px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  min-width: 0;
}
.ml .ln {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-size: 9.5px;
  color: var(--text-4);
}
.ml .ln em {
  font-style: normal;
  font-size: 8.5px;
  opacity: 0.75;
}
.ml b {
  display: block;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-2);
}
.ml .ms {
  display: block;
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-4);
  margin-top: 1px;
}
.ml.ok {
  border-color: color-mix(in srgb, var(--ok) 16%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, var(--surface-2));
}
.ml.warn {
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 8%, var(--surface-2));
}
.ml.warn b {
  color: var(--warn);
}
.ml.danger {
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
  background: color-mix(in srgb, var(--danger) 7%, var(--surface-2));
}
.ml.danger b {
  color: var(--danger);
}
.ml.neutral b {
  color: var(--text-4);
}
.mxc-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}
.mxc-foot .strip {
  display: flex;
  gap: 1px;
  flex: 1;
}
.mxc-foot .strip i {
  height: 14px;
  border-radius: 1px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  flex: 1;
}
.mxc-foot .strip i.ok {
  background: color-mix(in srgb, var(--ok) 62%, transparent);
}
.mxc-foot .strip i.warn {
  background: var(--warn);
}
.mxc-foot .strip i.danger {
  background: var(--danger);
}
.mxc-foot b {
  font-family: var(--font-mono);
  font-size: 10.5px;
}
.mxc-foot b.ok {
  color: var(--ok);
}
.mxc-foot b.warn {
  color: var(--warn);
}
.mxc-foot b.bad {
  color: var(--danger);
}
.mxc-foot b.muted {
  color: var(--text-4);
}

.av-meta {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  margin-top: 14px;
  font-size: 10.5px;
  color: var(--text-4);
}
.av-meta .mono {
  margin-left: auto;
  font-family: var(--font-mono);
}

.av-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.av-skeleton .sk {
  height: 62px;
  border-radius: 12px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--text) 5%, transparent), color-mix(in srgb, var(--text) 9%, transparent), color-mix(in srgb, var(--text) 5%, transparent));
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}
@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}




/* 抽屉 */
.pv-top {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.pv-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 9px;
  border-radius: 7px;
  font-size: 11px;
}
.pv-state i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.pv-state.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, transparent);
}
.pv-state.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 11%, transparent);
}
.pv-state.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 11%, transparent);
}
.pv-state.neutral {
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.pv-up {
  font-size: 11px;
  color: var(--text-3);
}
.pv-up b {
  font-family: var(--font-mono);
  color: var(--text);
  font-weight: 500;
}
.pv-last {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.pv-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
  border-radius: 11px;
  overflow: hidden;
  margin-top: 14px;
}
.pv-cell {
  background: var(--surface);
  padding: 9px 11px;
  min-width: 0;
}
.pv-cell .k {
  display: block;
  font-size: 9.5px;
  color: var(--text-4);
}
.pv-cell .v {
  display: block;
  font-size: 12px;
  color: var(--text);
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pv-cell .v.mono {
  font-family: var(--font-mono);
  font-size: 10.5px;
}
.pv-h {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-4);
  margin: 16px 0 8px;
}
.pv-lines {
  display: flex;
  flex-direction: column;
  gap: 1px;
  border: 1px solid var(--line);
  border-radius: 11px;
  overflow: hidden;
  background: var(--line);
}
.pv-line {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr) 62px 64px 58px;
  gap: 8px;
  align-items: center;
  padding: 9px 11px;
  background: var(--surface);
}
.pv-line.warn {
  background: color-mix(in srgb, var(--warn) 5%, var(--surface));
}
.pv-line.danger {
  background: color-mix(in srgb, var(--danger) 5%, var(--surface));
}
.pl-name {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11.5px;
  color: var(--text-2);
}
.pl-name em {
  font-style: normal;
  font-size: 9px;
  color: var(--text-4);
}
.pl-val {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pv-line.warn .pl-val {
  color: var(--warn);
}
.pv-line.danger .pl-val {
  color: var(--danger);
}
.pv-line.neutral .pl-val {
  color: var(--text-4);
}
.pl-ms,
.pl-ttl {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  text-align: right;
}
.pv-line .chip {
  justify-self: end;
  height: 19px;
  font-size: 9.5px;
}
.pv-warn {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 20%, transparent);
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-2);
}
.pv-warn svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.pv-warn code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--warn);
}
.pv-hist {
  display: flex;
  gap: 2px;
}
.pv-hist i {
  height: 26px;
  border-radius: 2px;
  flex: 1;
  background: color-mix(in srgb, var(--text) 8%, transparent);
}
.pv-hist i.ok {
  background: color-mix(in srgb, var(--ok) 62%, transparent);
}
.pv-hist i.warn {
  background: var(--warn);
}
.pv-hist i.danger {
  background: var(--danger);
}
.pv-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 5px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-4);
}
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1180px) {
  .mx-head,
  .mx-row {
    grid-template-columns: minmax(150px, 1.3fr) minmax(116px, 0.9fr) repeat(var(--lines, 3), minmax(96px, 1fr)) 78px;
  }
  .mx-head .c-hist,
  .mx-row .c-hist {
    display: none;
  }
}
@media (max-width: 1024px) {
  .mx-head,
  .mx-row {
    grid-template-columns: minmax(150px, 1.3fr) repeat(var(--lines, 3), minmax(96px, 1fr)) 76px;
  }
  .c-expect {
    display: none;
  }
  .mx-head .c-expect {
    display: none;
  }
  .lh-row {
    grid-template-columns: 1fr 1fr;
  }
}
@media (max-width: 900px) {
  .mx-card {
    display: none;
  }
  .mx-cards {
    display: grid;
  }
  .av-legend em {
    display: none;
  }
}
@media (max-width: 760px) {
  .av-toolbar {
    gap: 8px;
  }
  .av-toolbar .seg {
    flex: 1 1 auto;
  }
  .av-toolbar .seg button {
    flex: 1 1 0;
  }
  .av-search {
    max-width: none;
    flex: 1 1 100%;
    order: 9;
  }
  .av-legend {
    order: -1;
    width: 100%;
  }
  .av-meta .mono {
    margin-left: 0;
    width: 100%;
  }
  .pv-grid {
    grid-template-columns: 1fr 1fr;
  }
  .pv-line {
    grid-template-columns: 96px minmax(0, 1fr) 52px;
    row-gap: 3px;
  }
  .pl-ttl {
    display: none;
  }
  .pv-line .chip {
    grid-column: 1 / -1;
    justify-self: start;
  }
  .pv-hist i {
    height: 22px;
  }
  .lh-row {
    grid-template-columns: 1fr 1fr;
  }
}

/* ---------------- 阶段 9：可用性矩阵镜像骨架与错误态 ---------------- */
.av-progress {
  font-size: 11px;
  color: var(--text-3);
  font-family: var(--font-mono);
  white-space: nowrap;
}
.av-m-kpi {
  display: inline-block;
  width: 46px;
  height: 26px;
  vertical-align: middle;
}
.av-m-kpid {
  display: inline-block;
  width: 132px;
  height: 10px;
  vertical-align: middle;
}
.av-m-upbar {
  display: block;
  width: 100%;
  height: 3px;
  border-radius: 2px;
}
.mx-head .sk-b,
.mx-row .sk-b {
  display: inline-block;
  vertical-align: middle;
}
.av-m-th {
  width: 64px;
  height: 10px;
}
.av-m-th.short {
  width: 42px;
}
.mx-row--mirror {
  cursor: default;
  pointer-events: none;
}
.av-m-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.av-m-name {
  width: 96px;
  max-width: 44%;
  height: 11px;
}
.av-m-fq {
  width: 120px;
  max-width: 46%;
  height: 9px;
}
.av-m-exval {
  width: 84px;
  height: 11px;
}
.av-m-lv {
  display: block;
  width: 46px;
  height: 12px;
  margin: 0 auto 5px;
}
.av-m-lvsub {
  display: block;
  width: 38px;
  height: 8px;
  margin: 0 auto;
}
.av-m-histdot {
  width: 5px;
  height: 14px;
  border-radius: 2px;
  flex: 0 0 auto;
}
.av-m-upv {
  width: 40px;
  height: 12px;
}
.av-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}
</style>
