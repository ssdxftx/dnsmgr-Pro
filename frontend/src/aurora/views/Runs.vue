<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Automation / Runs</div>
        <h1>运行记录</h1>
        <p>每次调度、每次点「立即运行」，都会在这里留下一条。<b style="color: var(--text)">失败的写清哪一条、为什么</b>，不用再去翻任务详情。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load(false, true)"><RefreshOutline />刷新</AButton>
        <AButton @click="router.push('/v2/tasks')"><FlashOutline />任务中心</AButton>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><TimeOutline />今日运行</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b run-m-kpi" /><template v-else>{{ todayCount }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b run-m-kpi-d" /><template v-else>{{ todayFinished }} 条已结束 · {{ runningCount }} 条在进行</template>
        </div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': !firstLoading && todayFailed > 0 }">
        <div class="l"><AlertCircleOutline />今日失败</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b run-m-kpi" /><template v-else>{{ todayFailed }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b run-m-kpi-d" /><template v-else>{{ todayFailed ? '含部分成功，点开看明细' : '今天没有失败' }}</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><SyncOutline />进行中</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b run-m-kpi" /><template v-else>{{ runningCount }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b run-m-kpi-d" /><template v-else>{{ runningCount ? '进度每 10 秒自动刷新' : '当前没有排队或运行的作业' }}</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><TrendingUpOutline />近 7 天成功率</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b run-m-kpi" /><template v-else>{{ rate }}<small>%</small></template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b run-m-kpi-d" /><template v-else>按已结束的 {{ doneCount }} 条计算</template>
        </div>
      </div>
    </div>

    <div class="runs-toolbar">
      <div class="seg">
        <button v-for="s in STATUS_FILTERS" :key="s.value" :class="{ on: status === s.value }" @click="status = s.value">
          {{ s.label }}<template v-if="s.value === 'fail' && failCount"> · {{ failCount }}</template>
        </button>
      </div>

      <label class="runs-select">
        <select v-model="group">
          <option value="">全部类型</option>
          <option v-for="g in groupOptions" :key="g.key" :value="g.key">{{ g.label }}（{{ g.count }}）</option>
        </select>
        <ChevronDownOutline />
      </label>

      <div class="seg seg-sm">
        <button v-for="r in RANGE_FILTERS" :key="r.value" :class="{ on: range === r.value }" @click="range = r.value">
          {{ r.label }}
        </button>
      </div>

      <div class="input grow runs-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜任务、类型或失败原因" />
      </div>
    </div>

    <div v-if="freshJob" class="runs-fresh" role="status">
      <SyncOutline />
      <span>新作业 <b class="mono">#{{ freshJob }}</b> 已提交{{ freshSeen ? '，已出现在列表顶部' : '，正在自动刷新列表' }}</span>
      <AButton size="sm" :loading="freshLoading" @click="refreshFresh"><RefreshOutline />刷新列表</AButton>
      <button class="btn btn-sm btn-ghost" @click="dismissFresh">知道了</button>
    </div>

    <!-- 首屏镜像骨架：与真实运行行同列（时间 / 状态点 / 主信息两行 / 进度条 / 耗时 / 状态胶囊） -->
    <div v-if="firstLoading" class="runs-loading" aria-busy="true" aria-label="正在加载运行记录">
      <div v-for="n in 5" :key="n" class="card runs-card runs-card--mirror">
        <div class="run-row run-row--mirror">
          <span class="sk-b run-m-time" />
          <span class="sk-b run-m-mark" />
          <div class="run-main">
            <span class="sk-b run-m-title" />
            <span class="sk-b run-m-sub" />
          </div>
          <span class="sk-b run-m-bar" />
          <span class="sk-b run-m-dur" />
          <span class="sk-b run-m-status" />
        </div>
      </div>
    </div>

    <div v-else-if="loadFailed" class="empty-state runs-loaderr">
      <WarningOutline />
      <div>运行记录加载失败</div>
      <span>没有取到作业列表；历史记录不受影响，请检查网络或服务后重试。</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="load(false, true)"><RefreshOutline />重新加载</AButton>
    </div>

    <div v-else-if="!days.length" class="empty-state">
      <TimeOutline />
      <div>{{ runs.length ? '没有符合条件的记录' : '还没有运行记录' }}</div>
      <span>{{ runs.length ? '换个状态或时间范围试试' : '任务执行后会在这里留下作业与耗时' }}</span>
      <button v-if="runs.length" class="btn btn-sm" style="margin-top: 12px" @click="resetFilter">清除筛选</button>
    </div>

    <template v-else>
      <div v-for="day in days" :key="day.date" class="runs-day">
        <div class="runs-sep">
          <b>{{ day.label }}</b>
          <span>{{ day.sub }}</span>
          <em>{{ day.items.length }} 条</em>
        </div>

        <div class="card runs-card">
          <button v-for="r in day.items" :key="r.id" class="run-row" :class="{ 'run-fresh': freshJob === r.id }" @click="open(r)">
            <span class="run-time mono">{{ hhmm(r.createdAt) }}</span>

            <span class="run-mark" :class="r.status">
              <i />
            </span>

            <div class="run-main">
              <div class="l1">
                <b>{{ r.taskTitle || r.typeLabel }}</b>
                <em v-if="r.taskTitle">{{ r.typeLabel }}</em>
                <span v-if="r.trigger !== 'schedule'" class="run-trigger">{{ TRIGGER_LABEL[r.trigger] || r.trigger }}</span>
              </div>
              <div class="l2">
                <template v-if="r.status === 'running'">
                  <span class="mono">已处理 {{ r.done }}/{{ r.total }}</span>
                </template>
                <template v-else-if="r.error">
                  <span class="run-err">{{ r.error }}</span>
                </template>
                <template v-else-if="r.failed">
                  <span class="mono">{{ r.done }}/{{ r.total }} 项 · {{ r.failed }} 项失败</span>
                </template>
                <template v-else>
                  <span class="mono">{{ r.done }}/{{ r.total }} 项</span>
                </template>
              </div>
            </div>

            <div
              class="run-bar"
              :class="{ failed: r.status === 'failed', part: r.status === 'partial', running: r.status === 'running', calm: r.status === 'success' }"
            >
              <i :style="{ width: percent(r) + '%' }" />
            </div>

            <span class="run-dur mono">{{ r.duration }}</span>
            <span class="chip" :class="statusMeta(r.status).cls">{{ statusMeta(r.status).label }}</span>
            <ChevronForwardOutline class="run-arw" />
          </button>
        </div>
      </div>

      <div v-if="more > 0" class="runs-more">
        <AButton @click="visible += 60">显示更早的 {{ Math.min(more, 60) }} 条</AButton>
        <span>已显示 {{ shownCount }} / {{ filtered.length }} 条</span>
      </div>
    </template>

    <!-- 作业详情 -->
    <AuroraDrawer
      v-if="cur"
      :show="true"
      size="lg"
      :meta="`作业 #${cur.id} · ${statusMeta(cur.status).label} · ${TRIGGER_LABEL[cur.trigger] || cur.trigger}`"
      :title="cur.taskTitle || cur.typeLabel"
      :tone="statusMeta(cur.status).cls"
      @update:show="(v: boolean) => !v && closeDrawer()"
    >
      <template #icon><component :is="statusIcon(cur.status)" /></template>

          <div class="run-facts">
            <div><span>处理项</span><b class="tnum">{{ cur.done }} / {{ cur.total }}</b></div>
            <div><span>失败项</span><b class="tnum" :class="{ bad: cur.failed }">{{ cur.failed }}</b></div>
            <div><span>耗时</span><b>{{ cur.duration }}</b></div>
            <div><span>类型</span><b style="font-size: 12px">{{ cur.typeLabel }}</b></div>
          </div>

          <div v-if="cur.total > 1" class="run-progress" :class="cur.status">
            <div class="rp-bar"><i :style="{ width: percent(cur) + '%' }" /></div>
            <span class="mono">{{ cur.done }}/{{ cur.total }} · {{ percent(cur) }}%</span>
          </div>

          <div class="run-steps">
            <div class="rs"><i /><span>创建</span><b class="mono">{{ cur.createdAt || '—' }}</b></div>
            <div class="rs"><i /><span>开始</span><b class="mono">{{ cur.startedAt || '—' }}</b></div>
            <div class="rs" :class="[cur.status]"><i /><span>结束</span><b class="mono">{{ cur.finishedAt || (cur.status === 'running' ? '进行中' : '—') }}</b></div>
          </div>

          <div v-if="cur.error" class="run-error">
            <AlertCircleOutline />
            <div>
              <b>{{ cur.status === 'partial' ? '部分成功' : '失败原因' }}</b>
              <p>{{ cur.error }}</p>
            </div>
          </div>

          <template v-if="cur.failures.length">
            <div class="run-block-title">失败明细 <span>{{ cur.failures.length }}</span></div>
            <div class="run-fails">
              <div v-for="(f, i) in cur.failures" :key="i" class="run-fail">
                <b class="mono">{{ f.target }}</b>
                <span>{{ f.reason }}</span>
              </div>
            </div>
          </template>

          <div v-if="cur.taskKind && cur.taskId" class="run-task">
            <div>
              <span>来源任务</span>
              <b>{{ cur.taskTitle || `${KIND_META[cur.taskKind].label} #${cur.taskId}` }}</b>
            </div>
            <AButton size="sm" :disabled="retrying" @click="openTask">
              <OpenOutline />打开任务
            </AButton>
          </div>

          <p class="hint run-tail" style="margin-top: 14px">
            重跑会按原参数新建一条作业，原记录保留；任务本身的调度不受影响。
          </p>
      <template #foot>
        <AButton size="sm" class="retry-btn" :loading="retrying" :disabled="retrying || cur.status === 'running'" @click="retry">
          <RefreshOutline />重跑这个作业
        </AButton>
        <AButton :disabled="retrying" @click="closeDrawer">关闭</AButton>
        <AButton v-if="cur.taskKind" variant="primary" :disabled="retrying" @click="openTask">
          <OpenOutline />查看任务
        </AButton>
      </template>
    </AuroraDrawer>
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertCircleOutline,
  CheckmarkCircleOutline,
  ChevronDownOutline,
  ChevronForwardOutline,
  FlashOutline,
  OpenOutline,
  RefreshOutline,
  SearchOutline,
  SyncOutline,
  TimeOutline,
  TrendingUpOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { KIND_META, fetchTasks, type TaskVM } from '../tasks';
import AButton from '../components/AButton.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import {
  fetchRun,
  fetchRuns,
  groupByDay,
  isToday,
  retryRun,
  RUN_GROUP,
  statusMeta,
  successRate,
  TRIGGER_LABEL,
  type RunGroup,
  type RunVM,
} from '../runs';

const router = useRouter();

const runs = ref<RunVM[]>([]);
const tasks = ref<TaskVM[]>([]);
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !runs.value.length && !firstLoading.value);
const freshJob = ref<number | null>(null);
const freshSeen = ref(false);
const freshLoading = ref(false);
let freshTimer: number | undefined;
const status = ref<'all' | 'fail' | 'running' | 'success'>('all');
const group = ref<RunGroup | ''>('');
const range = ref<'today' | '7d' | 'all'>('7d');
const kw = ref('');
const cur = ref<RunVM | null>(null);
const retrying = ref(false);
let timer: number | undefined;

const STATUS_FILTERS = [
  { label: '全部', value: 'all' as const },
  { label: '失败', value: 'fail' as const },
  { label: '进行中', value: 'running' as const },
  { label: '完成', value: 'success' as const },
];
const RANGE_FILTERS = [
  { label: '今天', value: 'today' as const },
  { label: '近 7 天', value: '7d' as const },
  { label: '全部', value: 'all' as const },
];

const todayCount = computed(() => runs.value.filter((r) => isToday(r.createdAt)).length);
const todayFinished = computed(() => runs.value.filter((r) => isToday(r.createdAt) && r.status !== 'running' && r.status !== 'pending').length);
const todayFailed = computed(() => runs.value.filter((r) => isToday(r.createdAt) && (r.status === 'failed' || r.status === 'partial')).length);
const runningCount = computed(() => runs.value.filter((r) => r.status === 'running' || r.status === 'pending').length);
const failCount = computed(() => runs.value.filter((r) => r.status === 'failed' || r.status === 'partial').length);
const doneCount = computed(() => runs.value.filter((r) => r.status === 'success' || r.status === 'partial' || r.status === 'failed').length);
const rate = computed(() => successRate(runs.value));

const groupOptions = computed(() => {
  const map = new Map<RunGroup, number>();
  for (const r of runs.value) map.set(r.group, (map.get(r.group) || 0) + 1);
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, count]) => ({ key: k, label: RUN_GROUP[k].label, count }));
});

const filtered = computed(() => {
  const now = Date.now();
  const k = kw.value.trim().toLowerCase();
  return runs.value.filter((r) => {
    if (status.value === 'fail' && !(r.status === 'failed' || r.status === 'partial')) return false;
    if (status.value === 'running' && !(r.status === 'running' || r.status === 'pending')) return false;
    if (status.value === 'success' && r.status !== 'success') return false;
    if (group.value && r.group !== group.value) return false;
    if (range.value === 'today' && !isToday(r.createdAt)) return false;
    if (range.value === '7d') {
      const t = new Date((r.createdAt || '').replace(' ', 'T')).getTime();
      if (!Number.isFinite(t) || now - t > 7 * 86400000) return false;
    }
    if (k) {
      const hay = `${r.taskTitle} ${r.typeLabel} ${r.error} ${r.type}`.toLowerCase();
      if (!hay.includes(k)) return false;
    }
    return true;
  });
});

const visible = ref(60);
const shown = computed(() => filtered.value.slice(0, visible.value));
const shownCount = computed(() => shown.value.length);
const more = computed(() => Math.max(0, filtered.value.length - shown.value.length));
const days = computed(() => groupByDay(shown.value));

function percent(r: RunVM) {
  if (!r.total) return r.status === 'success' ? 100 : 0;
  return Math.min(100, Math.round(((r.done || 0) / r.total) * 100));
}

function hhmm(v: string) {
  return (v || '').slice(11, 16) || '—';
}

function statusIcon(s: string) {
  if (s === 'failed') return AlertCircleOutline;
  if (s === 'partial' || s === 'pending') return WarningOutline;
  if (s === 'running') return SyncOutline;
  return CheckmarkCircleOutline;
}

function resetFilter() {
  status.value = 'all';
  group.value = '';
  range.value = 'all';
  kw.value = '';
}

async function load(silent = false, force = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    if (!tasks.value.length) tasks.value = await fetchTasks();
    runs.value = await fetchRuns(tasks.value);
    loadedOnce.value = true;
    loadError.value = false;
    if (freshJob.value && runs.value.some((r) => r.id === freshJob.value)) freshSeen.value = true;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
      runs.value = [];
    } else if (!silent) {
      toast.error('刷新失败，当前显示的是上一次的运行记录');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

async function open(r: RunVM) {
  cur.value = r;
  // 列表接口未必带失败明细，打开时补一次详情
  try {
    const full = await fetchRun(r.id, tasks.value);
    if (full && cur.value?.id === r.id) cur.value = full;
  } catch {
    /* 详情失败就先用列表数据 */
  }
}

function closeDrawer() {
  if (!retrying.value) cur.value = null;
}

async function retry() {
  const r = cur.value;
  if (!r || retrying.value) return;
  retrying.value = true;
  try {
    const newId = await retryRun(r.id);
    const label = newId ? ` #${newId}` : '';
    toast.ok(`已重新提交为作业${label}，稍后会自动出现在列表顶部`);
    cur.value = null;
    // 当前可能停在「失败」筛选里，切回全部才能看到刚提交的作业
    status.value = 'all';
    freshJob.value = newId || -1;
    freshSeen.value = false;
    await load(true, true);
    if (freshJob.value && !freshSeen.value) {
      if (freshTimer) window.clearTimeout(freshTimer);
      freshTimer = window.setTimeout(async () => {
        freshTimer = undefined;
        await load(true, true);
      }, 3000);
    }
  } catch (e: any) {
    toast.error(e?.message || '重跑失败');
  } finally {
    retrying.value = false;
  }
}

async function refreshFresh() {
  if (freshLoading.value) return;
  freshLoading.value = true;
  try {
    await load(true, true);
  } finally {
    freshLoading.value = false;
  }
}

function dismissFresh() {
  freshJob.value = null;
  freshSeen.value = false;
  if (freshTimer) {
    window.clearTimeout(freshTimer);
    freshTimer = undefined;
  }
}

function openTask() {
  const r = cur.value;
  if (!r?.taskKind || !r.taskId) return;
  cur.value = null;
  router.push(`/v2/tasks?focus=${r.taskKind}-${r.taskId}`);
}

onMounted(async () => {
  await load();
  // 有进行中的作业时轻量轮询，进度条会动
  timer = window.setInterval(() => {
    if (runningCount.value && cur.value === null) load(true);
  }, 10000);
});

onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
  if (freshTimer) window.clearTimeout(freshTimer);
});

watch([status, group, range, kw], () => {
  visible.value = 60;
});
</script>

<style scoped>
.runs-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin: 4px 0 16px;
}

.runs-select {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.runs-select select {
  appearance: none;
  height: 32px;
  padding: 0 28px 0 11px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text-2);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}

.runs-select select:focus {
  outline: none;
  border-color: var(--accent);
}

.runs-select svg {
  position: absolute;
  right: 9px;
  width: 12px;
  height: 12px;
  color: var(--text-4);
  pointer-events: none;
}

.runs-search {
  max-width: 280px;
}

.runs-loading {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
}

.runs-day + .runs-day {
  margin-top: 18px;
}

.runs-sep {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 0 2px 8px;
}

.runs-sep b {
  font-family: var(--font-display);
  font-size: 13px;
  color: var(--text);
}

.runs-sep span {
  font-size: 10.5px;
  color: var(--text-4);
}

.runs-sep em {
  margin-left: auto;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
}

.runs-card {
  padding: 4px;
  overflow: hidden;
}

.run-row {
  display: grid;
  grid-template-columns: 46px 14px minmax(0, 1fr) 108px 72px 74px 14px;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background 0.14s;
}

.run-row + .run-row {
  border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}

.run-row:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}

.run-time {
  font-size: 11px;
  color: var(--text-3);
}

.run-mark {
  display: flex;
  align-items: center;
  justify-content: center;
}

.run-mark i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-4);
}

.run-mark.success i {
  background: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent);
}

.run-mark.failed i {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 14%, transparent);
}

.run-mark.partial i {
  background: var(--warn);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 14%, transparent);
}

.run-mark.running i {
  background: #7cc0ff;
  box-shadow: 0 0 0 3px color-mix(in srgb, #7cc0ff 16%, transparent);
  animation: runpulse 1.6s ease-in-out infinite;
}

@keyframes runpulse {
  50% {
    opacity: 0.35;
  }
}

.run-main {
  min-width: 0;
}

.run-main .l1 {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.run-main .l1 b {
  font-size: 12.5px;
  font-weight: 550;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.run-main .l1 em {
  flex: 0 0 auto;
  font-style: normal;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 5px;
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}

.run-trigger {
  flex: 0 0 auto;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}

.run-main .l2 {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.run-err {
  color: color-mix(in srgb, var(--danger) 82%, var(--text-2));
}

.run-bar {
  height: 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
  overflow: hidden;
}

.run-bar i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--accent);
  transition: width 0.4s var(--ease);
}

.run-bar.failed i {
  background: var(--danger);
}

.run-bar.part i {
  background: var(--warn);
}

/* 成功的行不需要抢注意力，淡一档 */
.run-bar.calm i {
  opacity: 0.5;
}

.run-bar.running i {
  background: #7cc0ff;
}

.run-dur {
  font-size: 10.5px;
  color: var(--text-3);
  text-align: right;
}

.run-arw {
  width: 13px;
  height: 13px;
  color: var(--text-4);
}

/* ---------- 抽屉 ---------- */

.run-facts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.run-facts > div {
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
  min-width: 0;
}

.run-facts span {
  display: block;
  font-size: 10px;
  color: var(--text-4);
}

.run-facts b {
  display: block;
  margin-top: 3px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.run-facts b.bad {
  color: var(--danger);
}

.run-progress {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}

.run-progress .rp-bar {
  flex: 1;
  height: 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
  overflow: hidden;
}

.run-progress .rp-bar i {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--accent);
  transition: width 0.4s var(--ease);
}

.run-progress.failed .rp-bar i {
  background: var(--danger);
}

.run-progress.partial .rp-bar i {
  background: var(--warn);
}

.run-progress.running .rp-bar i {
  background: #7cc0ff;
}

.run-progress span {
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
}

.runs-more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 16px 0 4px;
}

.runs-more span {
  font-size: 10.5px;
  color: var(--text-4);
}

.run-steps {
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
}

.run-steps .rs {
  display: grid;
  grid-template-columns: 8px 40px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 4px 0;
}

.run-steps .rs i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-4);
}

.run-steps .rs.running i {
  background: #7cc0ff;
  box-shadow: 0 0 0 3px color-mix(in srgb, #7cc0ff 16%, transparent);
}

.run-steps .rs.success i {
  background: var(--accent);
}

.run-steps .rs.failed i {
  background: var(--danger);
}

.run-steps .rs.partial i {
  background: var(--warn);
}

.run-steps .rs span {
  font-size: 10.5px;
  color: var(--text-4);
}

.run-steps .rs b {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-2);
}

.run-error {
  display: flex;
  gap: 9px;
  margin-top: 12px;
  padding: 11px 12px;
  border: 1px solid color-mix(in srgb, var(--danger) 28%, var(--line));
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger) 6%, var(--surface-2));
}

.run-error svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--danger);
}

.run-error b {
  font-size: 11.5px;
  color: var(--danger);
}

.run-error p {
  margin: 3px 0 0;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-2);
}

.run-block-title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 16px 0 6px;
  font-size: 11.5px;
  color: var(--text-2);
}

.run-block-title span {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 5px;
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

.run-fails {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}

.run-fail {
  padding: 8px 11px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.run-fail + .run-fail {
  border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}

.run-fail b {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-2);
  word-break: break-all;
}

.run-fail span {
  font-size: 10.5px;
  color: var(--text-4);
}

.run-tail {
  margin-top: 18px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-4);
}

.retry-btn {
  margin-right: auto;
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 30%, var(--line-2));
}

.retry-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}

.run-task {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
}

.run-task > div {
  min-width: 0;
  flex: 1;
}

.run-task span {
  display: block;
  font-size: 10px;
  color: var(--text-4);
}

.run-task b {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@container (max-width: 860px) {
  .run-row {
    grid-template-columns: 42px 12px minmax(0, 1fr) 74px 68px 12px;
  }
  .run-bar {
    display: none;
  }
}

@container (max-width: 640px) {
  .run-row {
    grid-template-columns: 40px 12px minmax(0, 1fr) auto;
    gap: 8px;
    padding: 11px 10px;
  }
  .run-dur,
  .run-arw {
    display: none;
  }
  .run-row .chip {
    grid-column: 4;
    justify-self: end;
  }
  .run-trigger {
    display: none;
  }
  .run-main .l1 em {
    display: none;
  }
  .run-facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .runs-search {
    max-width: none;
    flex: 1 1 100%;
  }
}

/* ---------------- 阶段 9：运行记录镜像骨架与刷新提示 ---------------- */
.run-m-kpi {
  display: inline-block;
  width: 44px;
  height: 24px;
  vertical-align: middle;
}
.run-m-kpi-d {
  display: inline-block;
  width: 132px;
  height: 10px;
  vertical-align: middle;
}
.runs-card--mirror {
  pointer-events: none;
}
.run-row--mirror {
  cursor: default;
}
.run-m-time {
  width: 38px;
  height: 11px;
  flex: 0 0 auto;
}
.run-m-mark {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.run-row--mirror .run-main {
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex: 1;
  min-width: 0;
}
.run-m-title {
  width: 140px;
  max-width: 55%;
  height: 12px;
}
.run-m-sub {
  width: 92px;
  height: 9px;
}
.run-m-bar {
  width: 88px;
  height: 5px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.run-m-dur {
  width: 34px;
  height: 10px;
  flex: 0 0 auto;
}
.run-m-status {
  width: 46px;
  height: 18px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.runs-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}
.runs-fresh {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 0 0 12px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  font-size: 11.5px;
  color: var(--text-2);
}
.runs-fresh > svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--accent);
  fill: none;
  stroke-width: 1.8;
}
.runs-fresh > span {
  flex: 1;
  min-width: 180px;
}
.runs-fresh b {
  font-weight: 550;
  color: var(--text);
}
.run-row.run-fresh {
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  box-shadow: inset 2px 0 0 var(--accent);
}
</style>
