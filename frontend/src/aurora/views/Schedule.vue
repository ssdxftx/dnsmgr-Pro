<template>
  <section class="view is-active" data-view="schedule">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Automation / Schedule</div>
        <h1>调度日历</h1>
        <p>把 20 个任务的执行时刻摊在时间上。哪天忙、哪个时段撞车、哪些被暂停，不用逐条读 cron。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新</AButton>
        <AButton variant="primary" :loading="loading" @click="goToday"><CalendarOutline />回到今天</AButton>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><TimeOutline />本月执行</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cal-m-kpi" /><template v-else>{{ monthRuns }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cal-m-kpid" /><template v-else>{{ inMonth.length }} 个时段 · {{ monthTasks }} 个任务</template></div>
      </div>
      <div class="kpi">
        <div class="l"><CalendarOutline />今天</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cal-m-kpi" /><template v-else>{{ todayRuns }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cal-m-kpid" /><template v-else>{{ todaySlots.length }} 个时段</template></div>
      </div>
      <div class="kpi">
        <div class="l"><AlertCircleOutline />同时段</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cal-m-kpi" /><template v-else>{{ monthConflicts }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cal-m-kpid" /><template v-else>{{ monthConflicts ? '这些时刻每天有多个任务' : '本月没有撞车' }}</template></div>
      </div>
      <div class="kpi">
        <div class="l"><PauseCircleOutline />已暂停</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cal-m-kpi" /><template v-else>{{ pausedCount }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cal-m-kpid" /><template v-else>仍占着日历，但不执行</template></div>
      </div>
    </div>

    <div class="cal-grid" :class="{ 'is-week': view === 'week' }">
      <div class="card cal-card">
        <div class="cal-head">
          <div class="cal-titlebox">
            <div class="cal-title">{{ headTitle }}</div>
            <div v-if="firstLoading" class="cal-sub cal-m-headsub">正在加载调度数据…</div>
            <div v-else class="cal-sub">{{ headSub }}</div>
          </div>
          <div class="cal-nav">
            <button class="icon-btn" title="上一个" @click="shift(-1)"><ChevronBackOutline /></button>
            <button class="btn btn-sm btn-ghost" @click="goToday">今天</button>
            <button class="icon-btn" title="下一个" @click="shift(1)"><ChevronForwardOutline /></button>
          </div>
          <div class="seg cal-seg">
            <button :class="{ on: view === 'month' }" @click="view = 'month'">月</button>
            <button :class="{ on: view === 'week' }" @click="view = 'week'">周</button>
          </div>
        </div>

        <!-- 首屏镜像骨架：月视图 42 格 / 周视图 5 行 × 7 列，与真实格子同结构 -->
        <template v-if="firstLoading">
          <template v-if="view === 'month'">
            <div class="cal-dow">
              <span v-for="i in 7" :key="i">周{{ WEEK_LABEL[i % 7] }}</span>
            </div>
            <div class="cal-body cal-mgrid" aria-busy="true" aria-label="正在加载调度日历">
              <div v-for="i in 42" :key="i" class="cal-cell cal-cell--mirror">
                <div class="cal-top">
                  <span class="sk-b cal-m-daynum" />
                  <span v-if="i === 4" class="sk-b cal-m-today" />
                </div>
                <div class="cal-evs">
                  <span v-if="i % 3 === 1" class="sk-b cal-m-ev" />
                  <span v-if="i % 5 === 2" class="sk-b cal-m-ev" />
                </div>
                <div class="cal-sum"><span class="sk-b cal-m-sum" /></div>
              </div>
            </div>
          </template>
          <div v-else class="week-matrix week-matrix--mirror" aria-busy="true" aria-label="正在加载调度周视图">
            <div class="wm-head">
              <div class="wm-taskcol"><span class="sk-b cal-m-daynum" /></div>
              <div v-for="d in 7" :key="d" class="wm-day">
                <span class="sk-b cal-m-wd" />
                <span class="sk-b cal-m-daynum" />
              </div>
            </div>
            <div v-for="r in 5" :key="r" class="wm-row">
              <div class="wm-task">
                <span class="sk-b cal-m-rdot" />
                <span class="sk-b cal-m-task" />
              </div>
              <div v-for="c in 7" :key="c" class="wm-cell">
                <span v-if="(r + c) % 3 === 0" class="sk-b cal-m-slot" />
              </div>
            </div>
          </div>
        </template>

        <div v-else-if="loadFailed" class="empty-state cal-loaderr">
          <WarningOutline />
          <b>调度日历加载失败</b>
          <span>没有取到任务的调度规则；已有任务不受影响，请检查网络或服务后重试。</span>
          <AButton size="sm" variant="primary" style="margin-top: 10px" :loading="loading" @click="load(true)"><RefreshOutline />重新加载</AButton>
        </div>

        <!-- 月视图 -->
        <template v-else-if="view === 'month'">
          <div class="cal-dow">
            <span v-for="i in 7" :key="i">周{{ WEEK_LABEL[i % 7] }}</span>
          </div>
          <div class="cal-body" @keydown="onCalKey">
            <div
              v-for="c in cells"
              :key="c.date"
              v-row
              :tabindex="c.date === selected ? 0 : -1"
              :data-date="c.date"
              class="cal-cell"
              :class="{ out: !c.inMonth, sel: c.date === selected, today: c.date === today }"
              @click="selected = c.date"
            >
              <div class="cal-top">
                <span class="dnum">{{ c.day }}</span>
                <span v-if="c.date === today" class="cal-flag">今天</span>
              </div>
              <div class="cal-evs">
                <div
                  v-for="s in (exceptions[c.date] || []).slice(0, 2)"
                  :key="s.id"
                  class="ev"
                  :class="{ paused: !s.active }"
                  :title="`${s.first} · ${s.title}`"
                  @click.stop="focus = s"
                >
                  <i :style="{ background: KIND_META[s.kind].tone }" />
                  <span>{{ s.title }}</span>
                </div>
              </div>
              <div class="cal-sum">
                <span class="sum-full">{{ taskCount(c.date) }} 个任务 · {{ runCount(c.date) }} 次</span>
                <span class="sum-mini">{{ runCount(c.date) }} 次</span>
              </div>
            </div>
          </div>
        </template>

        <!-- 周视图：任务 × 天 的调度矩阵 -->
        <div v-else class="week-matrix" :class="{ 'has-bulk': picked.size }">
          <div class="wm-head">
            <div class="wm-taskcol">任务</div>
            <div
              v-for="d in weekDays"
              :key="d.date"
              v-row
              class="wm-day"
              :class="{ today: d.date === today, sel: d.date === selected }"
              @click="selected = d.date"
            >
              <span>周{{ WEEK_LABEL[d.wd] }}</span>
              <b>{{ d.day }}</b>
            </div>
          </div>

          <div v-for="row in weekRows" :key="row.key" class="wm-row" :class="{ picked: picked.has(row.key) }">
            <div v-row class="wm-task" @click="togglePick(row.key)">
              <label class="wm-check" @click.stop>
                <input type="checkbox" :checked="picked.has(row.key)" @change="togglePick(row.key)" />
              </label>
              <i :style="{ background: KIND_META[row.kind].tone }" />
              <div class="wm-tt">
                <span class="n" :title="row.title">{{ row.title }}</span>
                <span class="k">{{ KIND_META[row.kind].label }}</span>
              </div>
              <span v-if="!row.active" class="chip neutral wm-off-chip">已暂停</span>
            </div>
            <div
              v-for="d in weekDays"
              :key="d.date"
              class="wm-cell"
              :class="{ today: d.date === today, on: !!row.days[d.date], paused: row.days[d.date] && !row.active }"
            >
              <button
                v-if="row.days[d.date]"
                class="wm-slot"
                :title="row.days[d.date].times.join(' / ')"
                @click="focus = row.days[d.date]"
              >
                <b>{{ row.days[d.date].first }}</b>
                <em v-if="row.days[d.date].count > 1">×{{ row.days[d.date].count }}</em>
              </button>
              <span v-else class="wm-none">—</span>
            </div>
          </div>

          <div v-if="!weekRows.length" class="wm-empty">本周没有可推演的固定调度</div>
        </div>

        <div v-if="view === 'week' && picked.size" class="cal-bulk-wrap">
          <div class="cal-bulk">
            <span class="n">已选 <b>{{ picked.size }}</b> 个任务</span>
            <AButton
              size="sm"
              :disabled="bulkBusy || !adjustableCount"
              :title="adjustableCount ? '统一调整这些任务的执行时间' : '选中的任务没有可调整的时刻'"
              @click="timeOpen = true"
            >
              <TimeOutline />改时间
            </AButton>
            <AButton size="sm" :loading="bulkTarget === true" :disabled="bulkBusy" @click="bulkSet(true)">启用</AButton>
            <AButton size="sm" :loading="bulkTarget === false" :disabled="bulkBusy" @click="bulkSet(false)">暂停</AButton>
            <button class="linkbtn bulk-x" title="取消选择" @click="picked = new Set()">
              <CloseOutline /><span>取消选择</span>
            </button>
          </div>
        </div>

        <div class="cal-legend">
          <span v-for="k in KIND_ORDER" :key="k"><i :style="{ background: KIND_META[k].tone }" />{{ KIND_META[k].label }}</span>
          <span class="lg-note">点选日期查看当日时刻</span>
        </div>

        <div class="cal-foot">
          <span v-if="firstLoading">正在加载调度数据…</span>
          <span v-else>{{ deployCount }} 个证书部署任务由签发事件触发，不在固定时刻表内；周期任务以最近一次运行时刻为相位推演。</span>
          <button class="linkbtn" @click="router.push('/v2/tasks')">任务中心 →</button>
        </div>
      </div>

      <aside v-if="view === 'month' && !firstLoading && !loadFailed" class="card day-card">
        <div class="day-head">
          <div class="day-num">
            <b>{{ selectedDay }}</b>
            <span>{{ selectedMonthLabel }}</span>
          </div>
          <div class="day-meta">
            <b>{{ selectedWeekday }}</b>
            <span>{{ dayRuns }} 次执行 · {{ daySlots.length }} 个任务</span>
          </div>
          <span v-if="selected === today" class="chip ok day-today"><i class="g" />今天</span>
        </div>

        <div v-if="!daySlots.length" class="day-empty">
          <CalendarOutline />
          <b>这一天没有调度</b>
          <span>换个日期，或在任务中心新建一个周期任务</span>
        </div>

        <div v-else class="day-list">
          <div v-for="g in dayGroups" :key="g.time" class="day-group" :class="{ conflict: g.conflict }">
            <div class="dg-time">
              <b>{{ g.time }}</b>
              <em v-if="g.slots.length > 1">×{{ g.slots.length }}</em>
            </div>
            <div class="dg-items">
              <div
                v-for="s in g.slots"
                :key="s.id"
                v-row
                class="day-item"
                :class="{ paused: !s.active, conflict: s.conflict }"
                @click="focus = s"
              >
                <div class="di-line">
                  <i :style="{ background: KIND_META[s.kind].tone }" />
                </div>
                <div class="di-body">
                  <div class="di-title">
                    <span class="n">{{ s.title }}</span>
                    <span v-if="s === g.slots[0] && g.slots.length > 1" class="chip warn">同时段 ×{{ g.slots.length }}</span>
                    <span v-else-if="!s.active" class="chip neutral">已暂停</span>
                  </div>
                  <div class="di-sub">
                    <span>{{ KIND_META[s.kind].label }}</span>
                    <span class="mono">{{ s.target }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="day-foot">
          <span class="mono">{{ selected }}</span>
          <button class="linkbtn" @click="router.push('/v2/tasks')">查看全部任务</button>
        </div>
      </aside>
    </div>

    <AppModal
      v-if="focus"
      :title="focus.title"
      :subtitle="`${KIND_META[focus.kind].label} · #${focus.task.id}`"
      :icon="kindIcon(focus.kind)"
      @close="focus = null"
      :busy="!!running">
      <div class="sc-chips">
        <span class="chip" :class="chipOf(focus)"><i class="g" />{{ focus.statusText }}</span>
        <span class="chip" :class="focus.active ? 'ok' : 'neutral'">{{ focus.active ? '调度中' : '已暂停' }}</span>
        <span v-if="focus.conflict" class="chip warn">与其它任务同时段</span>
      </div>

      <div class="sc-block">
        <div class="info-row"><span class="k">日期</span><span class="v mono">{{ focus.date }} · {{ weekdayOf(focus.date) }}</span></div>
        <div class="info-row"><span class="k">时刻</span><span class="v mono">{{ focus.times.join(' / ') }}</span></div>
        <div class="info-row"><span class="k">周期</span><span class="v">{{ focus.task.schedule }}</span></div>
        <div class="info-row"><span class="k">目标</span><span class="v">{{ focus.target }}</span></div>
        <div class="info-row"><span class="k">上次运行</span><span class="v mono">{{ focus.task.lastRun || '—' }}</span></div>
      </div>

      <p class="hint" style="margin-top: 12px">
        日历只是对调度规则的推演，改周期仍需在对应任务里操作。
      </p>

      <template #foot>
        <AButton variant="ghost" :disabled="running || toggling" @click="goTasks(focus)">在任务中心打开</AButton>
        <AButton :loading="toggling" :disabled="running || toggling" @click="toggle(focus)">{{ focus.active ? '暂停调度' : '恢复调度' }}</AButton>
        <AButton variant="primary" :loading="running" :disabled="running || toggling" @click="run(focus)">
          <PlayCircleOutline />立即运行
        </AButton>
      </template>
    </AppModal>

    <BulkScheduleModal
      v-if="timeOpen"
      :tasks="pickedTasks"
      @close="timeOpen = false"
      @saved="onTimesSaved"
    />
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertCircleOutline,
  CalendarOutline,
  ChevronBackOutline,
  ChevronForwardOutline,
  CloseOutline,
  PauseCircleOutline,
  PlayCircleOutline,
  RefreshOutline,
  TimeOutline,
  ShieldCheckmarkOutline,
  FlashOutline,
  PulseOutline,
  CloudUploadOutline,
  LayersOutline,
} from '@vicons/ionicons5';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import BulkScheduleModal from '../components/BulkScheduleModal.vue';
import {
  fetchTasks,
  KIND_META,
  KIND_ORDER,
  kindOfKey,
  runTaskNow,
  setTaskActive,
  scheduleFormOf,
  setTaskActiveById,
  taskIdOfKey,
  type TaskKind,
  type TaskVM,
} from '../tasks';
import {
  addDays,
  dateKey,
  expandSlots,
  monthCells,
  monthLabel,
  parseDateKey,
  weekCells,
  WEEK_LABEL,
  type Slot,
} from '../schedule';

const router = useRouter();

const tasks = ref<TaskVM[]>([]);
const slots = ref<Slot[]>([]);
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !tasks.value.length && !firstLoading.value);
const running = ref(false);
const toggling = ref(false);
const focus = ref<Slot | null>(null);
/** 周矩阵里勾选的任务 key，用于批量启停 */
const picked = ref<Set<string>>(new Set());
const bulkBusy = ref(false);
const bulkTarget = ref<boolean | null>(null);
const timeOpen = ref(false);

const pickedTasks = computed(() => tasks.value.filter((t) => picked.value.has(t.key)));
/** 有固定时刻、且表单能改的任务才计入「改时间」 */
const adjustableCount = computed(() => pickedTasks.value.filter((t) => scheduleFormOf(t)).length);

async function onTimesSaved(r: { ok: number; failed: number; fails: string[] }) {
  timeOpen.value = false;
  picked.value = new Set();
  await load();
  if (r.failed) {
    toast.error(`${r.ok} 个已调整，${r.failed} 个失败：${r.fails.slice(0, 2).join('、')}`);
  } else {
    toast.ok(`已调整 ${r.ok} 个任务的执行时间`);
  }
}

const today = dateKey(new Date());
const cursor = ref(new Date());
const selected = ref(today);
const view = ref<'month' | 'week'>('month');

const year = computed(() => cursor.value.getFullYear());
const month = computed(() => cursor.value.getMonth());

/**
 * 日历网格的方向键。
 *
 * 42 个格子如果每个都 tabindex=0，想过一遍日历要按 42 次 Tab——这不是「可访问」，
 * 这是把键盘用户挡在门外。整组只留一个 tab stop（选中的那天），进来之后用方向键走。
 * Home / End 跳到本周首尾，和表格里按行的习惯一致。
 */
function onCalKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement;
  if (!el.classList.contains('cal-cell')) return;
  const cur = el.dataset.date;
  if (!cur) return;
  const d = parseDateKey(cur);
  const wd = (d.getDay() + 6) % 7;
  let delta: number | null = null;
  if (e.key === 'ArrowLeft') delta = -1;
  else if (e.key === 'ArrowRight') delta = 1;
  else if (e.key === 'ArrowUp') delta = -7;
  else if (e.key === 'ArrowDown') delta = 7;
  else if (e.key === 'Home') delta = -wd;
  else if (e.key === 'End') delta = 6 - wd;
  if (delta === null) return;
  e.preventDefault();
  d.setDate(d.getDate() + delta);
  const next = dateKey(d);
  // 跨月时目标格可能不在当前 42 格内——那就只移动选中日，不搬焦点
  const target = document.querySelector<HTMLElement>(`.cal-cell[data-date="${next}"]`);
  selected.value = next;
  if (target) nextTick(() => target.focus());
}

const cells = computed(() => monthCells(year.value, month.value));
const weekDays = computed(() => weekCells(selected.value));

const viewRange = computed(() => {
  const c = cells.value;
  let from = c[0].date;
  let to = c[c.length - 1].date;
  const w = weekCells(selected.value);
  if (w[0].date < from) from = w[0].date;
  if (w[6].date > to) to = w[6].date;
  return { from, to };
});

const byDate = computed(() => {
  const map: Record<string, Slot[]> = {};
  for (const s of slots.value) (map[s.date] ||= []).push(s);
  for (const k of Object.keys(map)) map[k].sort((a, b) => a.first.localeCompare(b.first));
  return map;
});

const inMonth = computed(() => {
  const prefix = `${year.value}-${String(month.value + 1).padStart(2, '0')}`;
  return slots.value.filter((s) => s.date.startsWith(prefix));
});

const monthRuns = computed(() => inMonth.value.reduce((n, s) => n + s.count, 0));
const monthTasks = computed(() => new Set(inMonth.value.map((s) => s.key)).size);
const monthConflicts = computed(() => new Set(inMonth.value.filter((s) => s.conflict).map((s) => s.first)).size);
const pausedCount = computed(() => tasks.value.filter((t) => !t.active && t.kind !== 'deploy').length);
const deployCount = computed(() => tasks.value.filter((t) => t.kind === 'deploy').length);

/** 一天内按时刻聚合：同一分钟的任务合成一组，冲突一目了然 */
interface TimeGroup {
  time: string;
  slots: Slot[];
  conflict: boolean;
  paused: boolean;
  tone: string;
}

function groupOf(list: Slot[]): TimeGroup[] {
  const map = new Map<string, Slot[]>();
  for (const s of list) {
    if (!map.has(s.first)) map.set(s.first, []);
    map.get(s.first)!.push(s);
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([time, group]) => ({
      time,
      slots: group,
      conflict: group.length > 1,
      paused: group.every((x) => !x.active),
      tone: group.length > 1 ? 'var(--warn)' : KIND_META[group[0].kind].tone,
    }));
}

const groupsByDate = computed(() => {
  const out: Record<string, TimeGroup[]> = {};
  for (const date of Object.keys(byDate.value)) out[date] = groupOf(byDate.value[date]);
  return out;
});

const dayGroups = computed(() => groupOf(daySlots.value));

/** 月视图只突出「例外」：每周固定的、单次的。日常周期任务收进当天摘要 */
const exceptions = computed(() => {
  const out: Record<string, Slot[]> = {};
  for (const date of Object.keys(byDate.value)) {
    const seen = new Set<string>();
    const list = byDate.value[date].filter((s) => {
      if (s.rhythm !== 'weekly' && s.rhythm !== 'once') return false;
      if (seen.has(s.key)) return false;
      seen.add(s.key);
      return true;
    });
    if (list.length) out[date] = list;
  }
  return out;
});

/** 周矩阵：一行一个任务，一格代表一天 */
const weekRows = computed(() => {
  const map = new Map<string, { key: string; title: string; kind: TaskKind; active: boolean; days: Record<string, Slot> }>();
  for (const d of weekDays.value) {
    for (const s of byDate.value[d.date] || []) {
      if (!map.has(s.key)) map.set(s.key, { key: s.key, title: s.title, kind: s.kind, active: s.active, days: {} });
      map.get(s.key)!.days[d.date] = s;
    }
  }
  return [...map.values()].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.title.localeCompare(b.title),
  );
});

function taskCount(date: string) {
  return new Set((byDate.value[date] || []).map((s) => s.key)).size;
}

const todaySlots = computed(() => byDate.value[today] || []);
const todayRuns = computed(() => todaySlots.value.reduce((n, s) => n + s.count, 0));

const daySlots = computed(() => byDate.value[selected.value] || []);
const dayRuns = computed(() => daySlots.value.reduce((n, s) => n + s.count, 0));

const headTitle = computed(() =>
  view.value === 'month'
    ? monthLabel(year.value, month.value)
    : `${weekDays.value[0].date.slice(5)} — ${weekDays.value[6].date.slice(5)}`,
);

const headSub = computed(() => {
  if (view.value === 'month') {
    return `${monthTasks.value} 个任务 · ${monthRuns.value} 次执行 · ${monthConflicts.value} 处同时段`;
  }
  const n = weekDays.value.reduce((sum, d) => sum + runCount(d.date), 0);
  return `本周 ${n} 次执行 · 按天查看节奏`;
});

const selectedDay = computed(() => String(parseDateKey(selected.value).getDate()).padStart(2, '0'));
const selectedMonthLabel = computed(() => {
  const d = parseDateKey(selected.value);
  return `${d.getMonth() + 1} 月`;
});

function weekdayOf(date: string) {
  return `周${WEEK_LABEL[parseDateKey(date).getDay()]}`;
}
const selectedWeekday = computed(() => weekdayOf(selected.value));

function runCount(date: string) {
  return (byDate.value[date] || []).reduce((n, s) => n + s.count, 0);
}

function togglePick(key: string) {
  const next = new Set(picked.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  picked.value = next;
}

async function bulkSet(active: boolean) {
  if (bulkBusy.value || !picked.value.size) return;
  bulkBusy.value = true;
  bulkTarget.value = active;
  const keys = [...picked.value];
  try {
    const results = await Promise.allSettled(keys.map((k) => setTaskActiveById(kindOfKey(k), taskIdOfKey(k), active)));
    const failed = results.filter((r) => r.status === 'rejected').length;
    await load(true);
    picked.value = new Set();
    if (failed) toast.error(`${failed} 个任务未能${active ? '启用' : '暂停'}`);
    else toast.ok(`已${active ? '启用' : '暂停'} ${keys.length} 个任务`);
  } finally {
    bulkBusy.value = false;
    bulkTarget.value = null;
  }
}


async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    tasks.value = await fetchTasks();
    slots.value = expandSlots(tasks.value, viewRange.value.from, viewRange.value.to);
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
      tasks.value = [];
      slots.value = [];
    } else {
      toast.error('刷新失败，当前显示的是上一次的调度日历');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
    void force;
  }
}
watch(viewRange, (r) => {
  if (tasks.value.length) slots.value = expandSlots(tasks.value, r.from, r.to);
});

function shift(step: number) {
  if (view.value === 'month') {
    cursor.value = new Date(year.value, month.value + step, 1);
    selected.value = dateKey(new Date(year.value, month.value + step, 1));
  } else {
    selected.value = addDays(selected.value, step * 7);
    const d = parseDateKey(selected.value);
    cursor.value = new Date(d.getFullYear(), d.getMonth(), 1);
  }
}

function goToday() {
  cursor.value = new Date();
  selected.value = today;
}

function chipOf(s: Slot) {
  if (s.status === 'fail') return 'danger';
  if (s.status === 'warn') return 'warn';
  if (s.status === 'idle') return 'neutral';
  return 'ok';
}

function kindIcon(k: TaskKind) {
  return (
    {
      switch: ShieldCheckmarkOutline,
      optimize: FlashOutline,
      check: PulseOutline,
      deploy: CloudUploadOutline,
      preheat: LayersOutline,
    } as Record<TaskKind, any>
  )[k];
}

async function run(s: Slot) {
  if (running.value || toggling.value) return;
  running.value = true;
  try {
    const at = await runTaskNow(s.task);
    s.task.lastRun = at;
    if (s.task.active) s.task.status = 'ok';
    s.status = s.task.status;
    s.statusText = s.task.statusText;
    toast.ok(`已触发「${s.title}」`);
  } catch (e: any) {
    toast.error(e?.message || '触发失败');
  } finally {
    running.value = false;
  }
}

async function toggle(s: Slot) {
  if (toggling.value || running.value) return;
  const next = !s.task.active;
  toggling.value = true;
  try {
    await setTaskActive(s.task, next);
    s.task.active = next;
    s.active = next;
    s.statusText = next ? '待执行' : '已暂停';
    toast.ok(next ? '已恢复调度' : '已暂停调度');
  } catch (e: any) {
    toast.error(e?.message || '操作失败');
  } finally {
    toggling.value = false;
  }
}

function goTasks(s: Slot) {
  focus.value = null;
  router.push(`/v2/tasks?focus=${encodeURIComponent(s.key)}`);
}

watch([view, selected], () => {
  if (picked.value.size) picked.value = new Set();
});

onMounted(load);
</script>

<style scoped>
.cal-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 312px;
  gap: 16px;
  align-items: start;
}
.cal-grid.is-week {
  grid-template-columns: minmax(0, 1fr);
}

.cal-card {
  padding: 0;
  overflow: hidden;
}
.cal-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 16px;
  border-bottom: 1px solid var(--line);
}
.cal-titlebox {
  min-width: 0;
}
.cal-title {
  font-family: var(--font-display);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.cal-sub {
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 2px;
}
.cal-nav {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 5px;
}
.cal-seg button {
  min-width: 38px;
}

.cal-dow {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border-bottom: 1px solid var(--line);
  background: var(--surface-2);
}
.cal-dow span {
  padding: 7px 0;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: var(--text-3);
}

.cal-body {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
}
.cal-cell {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 86px;
  padding: 6px 7px 7px;
  border: 0;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--accent) calc(var(--heat, 0) * 1%), transparent);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: background 0.15s;
}
.cal-cell:nth-child(7n) {
  border-right: 0;
}
.cal-cell:nth-last-child(-n + 7) {
  border-bottom: 0;
}
.cal-cell:nth-child(7n-1),
.cal-cell:nth-child(7n) {
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
}
.cal-cell:hover {
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.cal-cell.out {
  opacity: 0.32;
}
.cal-cell.sel {
  background: color-mix(in srgb, var(--accent) 11%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 42%, transparent);
}
.cal-top {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 1px;
}
.dnum {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1;
}
.cal-cell.today .dnum {
  display: grid;
  place-items: center;
  width: 19px;
  height: 19px;
  margin: -2px 0 -2px -3px;
  border-radius: 99px;
  background: var(--accent);
  color: #04130f;
  font-weight: 600;
}
.cal-flag {
  font-size: 9.5px;
  color: var(--accent);
  letter-spacing: 0.04em;
}

.cal-evs {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ev {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px;
  border-radius: 5px;
  cursor: pointer;
  background: color-mix(in srgb, var(--surface) 55%, transparent);
  font-size: 10px;
  color: var(--text-2);
  min-width: 0;
}
.ev:hover {
  background: color-mix(in srgb, var(--text) 10%, transparent);
}
.ev i {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.ev span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 9.5px;
  color: var(--text-2);
}
.ev em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  margin-left: auto;
  flex: 0 0 auto;
}
.ev.paused {
  opacity: 0.45;
}
.ev.conflict {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warn) 30%, transparent);
}
.ev.conflict em {
  color: var(--warn);
}
.sum-mini {
  display: none;
}
.cal-sum {
  margin-top: auto;
  padding-left: 4px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-3);
  letter-spacing: -0.01em;
}
.cal-more {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  padding-left: 4px;
}

.cal-skeleton {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}
.sk-cell {
  height: 102px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--text) 3%, transparent), transparent);
  background-size: 200% 100%;
  animation: shimmer 1.6s linear infinite;
}
@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}

.cal-legend {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 14px;
  border-top: 1px solid var(--line);
}
.cal-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 9.5px;
  color: var(--text-3);
}
.cal-legend i {
  width: 5px;
  height: 5px;
  border-radius: 99px;
}
.cal-legend .lg-note {
  margin-left: auto;
  color: var(--text-4);
}
.cal-legend .lg-note em {
  font-style: normal;
  font-family: var(--font-mono);
  color: var(--warn);
}

.cal-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-top: 1px solid var(--line);
  background: var(--surface-2);
  font-size: 10px;
  color: var(--text-4);
}
.cal-foot span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cal-foot .linkbtn {
  margin-left: auto;
}

/* ---------- 周视图：调度矩阵 ---------- */
.cal-bulk-wrap {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 20px;
  z-index: 40;
  display: flex;
  justify-content: center;
  pointer-events: none;
  animation: bulkin 0.18s var(--ease);
}
@keyframes bulkin {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
.cal-bulk {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px 7px 14px;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow);
  flex-wrap: wrap;
  justify-content: center;
}
.cal-bulk .bulk-x {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.cal-bulk .bulk-x svg {
  width: 13px;
  height: 13px;
}

.cal-bulk .n {
  font-size: 12px;
  color: var(--text-2);
  padding-right: 8px;
  border-right: 1px solid var(--line);
}
.cal-bulk .n b {
  color: var(--text);
  font-family: var(--font-display);
  font-size: 13px;
}

.week-matrix {
  overflow-x: auto;
}
/* 批量条浮在底部，给矩阵留出空间，滚到底时最后一行不会被盖住 */
.week-matrix.has-bulk {
  padding-bottom: 64px;
}
.wm-head,
.wm-row {
  display: grid;
  grid-template-columns: minmax(150px, 1.35fr) repeat(7, minmax(56px, 1fr));
  min-width: 620px;
}
.wm-head {
  border-bottom: 1px solid var(--line);
  background: var(--surface-2);
}
.wm-taskcol {
  padding: 8px 14px;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: var(--text-4);
  text-transform: uppercase;
}
.wm-day {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 6px 0;
  border-left: 1px solid var(--line);
  cursor: pointer;
}
.wm-day span {
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  color: var(--text-4);
}
.wm-day b {
  font-family: var(--font-display);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
}
.wm-day.today b {
  color: var(--accent);
}
.wm-day.sel {
  background: color-mix(in srgb, var(--accent) 7%, transparent);
}
.wm-row {
  border-bottom: 1px solid var(--line);
}
.wm-row:last-child {
  border-bottom: 0;
}
.wm-row:hover {
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
}
.wm-task {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  min-width: 0;
  cursor: pointer;
}
.wm-check {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
}
.wm-check input {
  width: 13px;
  height: 13px;
  accent-color: var(--accent);
  cursor: pointer;
}
.wm-row.picked {
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}
.wm-row.picked .wm-task .n {
  color: var(--text);
}
.wm-task > i {
  width: 5px;
  height: 24px;
  border-radius: 3px;
  flex: 0 0 auto;
  opacity: 0.85;
}
.wm-tt {
  min-width: 0;
}
.wm-tt .n {
  display: block;
  font-size: 11.5px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wm-tt .k {
  display: block;
  font-size: 9px;
  color: var(--text-4);
  margin-top: 1px;
}
.wm-off-chip {
  margin-left: auto;
  flex: 0 0 auto;
  height: 16px;
  font-size: 8.5px;
}
.wm-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  border-left: 1px solid var(--line);
  min-height: 40px;
  padding: 3px 2px;
}
.wm-cell.today {
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}
.wm-cell.on {
  background: color-mix(in srgb, var(--accent) 3%, transparent);
}
.wm-slot {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  border: 0;
  padding: 3px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-2);
  cursor: pointer;
  white-space: nowrap;
  max-width: 100%;
}
.wm-slot:hover {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  color: var(--text);
}
.wm-slot em {
  font-style: normal;
  font-size: 8.5px;
  color: var(--text-4);
}
.wm-cell.paused .wm-slot {
  opacity: 0.45;
}
.wm-none {
  font-size: 9px;
  color: var(--text-4);
  opacity: 0.35;
}
.wm-empty {
  padding: 40px 16px;
  text-align: center;
  font-size: 11.5px;
  color: var(--text-4);
}

/* ---------- 当日议程 ---------- */
.day-card {
  padding: 0;
  overflow: hidden;
  position: sticky;
  top: 4px;
}
.day-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 15px;
  border-bottom: 1px solid var(--line);
}
.day-num {
  display: flex;
  align-items: baseline;
  gap: 4px;
}
.day-num b {
  font-family: var(--font-display);
  font-size: 26px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
}
.day-num span {
  font-size: 10px;
  color: var(--text-4);
}
.day-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.day-meta b {
  font-size: 11.5px;
  color: var(--text-2);
}
.day-meta span {
  font-size: 10px;
  color: var(--text-4);
}
.day-today {
  margin-left: auto;
}

.day-list {
  padding: 10px 0 6px;
  max-height: 520px;
  overflow: auto;
}
.day-group {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  gap: 9px;
  padding: 0 15px 11px;
}
.dg-time {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 2px;
  padding-top: 1px;
}
.dg-time b {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--text-2);
}
.dg-time em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-4);
}
.day-group.conflict .dg-time b,
.day-group.conflict .dg-time em {
  color: var(--warn);
}
.dg-items {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding-left: 12px;
  border-left: 1px solid var(--line);
}
.dg-items::before {
  content: '';
  position: absolute;
  left: -3.5px;
  top: 4px;
  width: 6px;
  height: 6px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 30%, transparent);
}
.day-group.conflict .dg-items::before {
  background: var(--warn);
}
.day-item {
  display: grid;
  grid-template-columns: 7px minmax(0, 1fr);
  gap: 7px;
  margin: 0 -5px;
  padding: 3px 5px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.12s;
}
.day-item:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.day-item.paused {
  opacity: 0.5;
}
.di-line {
  display: flex;
  justify-content: center;
  padding-top: 5px;
}
.di-line i {
  width: 5px;
  height: 5px;
  border-radius: 99px;
}
.di-body {
  min-width: 0;
}
.di-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.di-title .n {
  font-size: 11.5px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.di-title .chip {
  flex: 0 0 auto;
  height: 17px;
  font-size: 9px;
}
.di-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--text-4);
  min-width: 0;
}
.di-sub span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.di-sub span:first-child {
  flex: 0 0 auto;
}

.day-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 44px 20px;
  color: var(--text-3);
  font-size: 12px;
  text-align: center;
}
.day-empty svg {
  width: 24px;
  height: 24px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.4;
  opacity: 0.5;
  margin-bottom: 2px;
}
.day-empty b {
  font-weight: 500;
  color: var(--text-2);
}
.day-empty span {
  font-size: 10.5px;
  color: var(--text-4);
}
.day-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-top: 1px solid var(--line);
  background: var(--surface-2);
  font-size: 10px;
  color: var(--text-4);
}
.day-foot .linkbtn {
  margin-left: auto;
}

.sc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}
.sc-block {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 2px 12px;
  background: var(--surface-2);
}

@container (max-width: 1180px) {
  .cal-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .day-card {
    position: static;
  }
  .day-list {
    max-height: none;
  }
}

@container (max-width: 1180px) {
  .sum-full {
    display: none;
  }
  .sum-mini {
    display: block;
    font-family: var(--font-mono);
  }
}

@container (max-width: 860px) {
  .week-board {
    grid-template-columns: 1fr;
  }
  .wk-col {
    border-right: 0;
    border-bottom: 1px solid var(--line);
    padding: 0 10px 10px;
  }
  .wk-head {
    flex-direction: row;
    align-items: baseline;
    justify-content: flex-start;
    gap: 7px;
    padding: 9px 0 7px;
  }
  .wk-cnt {
    margin-left: auto;
  }
}

@container (max-width: 760px) {
  .cal-head {
    flex-wrap: wrap;
    gap: 8px;
    padding: 11px 12px;
  }
  .cal-title {
    font-size: 15px;
  }
  .cal-sub {
    display: none;
  }
  .cal-nav {
    margin-left: auto;
    order: 2;
  }
  .cal-seg {
    order: 3;
    width: 100%;
  }
  .cal-seg button {
    flex: 1;
  }

  .cal-cell {
    min-height: 62px;
    padding: 4px 3px 5px;
  }
  .cal-top {
    justify-content: center;
  }
  .cal-flag {
    display: none;
  }
  .cal-evs {
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: center;
    gap: 3px;
  }
  .ev {
    padding: 0;
    background: transparent;
    box-shadow: none;
  }
  .ev span {
    display: none;
  }
  .ev i {
    width: 5px;
    height: 5px;
  }
  .cal-sum {
    padding: 0;
    text-align: center;
    font-size: 8px;
    letter-spacing: 0;
    color: var(--text-4);
  }
  .sum-full {
    display: none;
  }
  .sum-mini {
    display: block;
    font-family: var(--font-mono);
  }

  .cal-foot {
    flex-wrap: wrap;
  }
  .cal-foot span {
    white-space: normal;
    line-height: 1.5;
  }
  .cal-legend {
    padding: 7px 12px;
    gap: 8px;
  }
  .cal-legend .lg-note {
    margin-left: 0;
  }

  .day-card {
    position: static;
  }
  .day-list {
    max-height: none;
  }

  /* 悬浮批量条避开底部导航 */
  .cal-bulk-wrap {
    bottom: calc(72px + env(safe-area-inset-bottom));
  }
  .cal-bulk {
    position: relative;
    padding-right: 34px;
  }
  .cal-bulk .bulk-x {
    position: absolute;
    top: 8px;
    right: 10px;
  }
  .cal-bulk .bulk-x span {
    display: none;
  }

.week-matrix {
    margin: 0 -12px;
    padding: 0 12px;
  }
  .wm-head,
  .wm-row {
    grid-template-columns: 118px repeat(7, 54px);
    min-width: 496px;
  }
  .wm-taskcol {
    padding: 8px;
  }
  .wm-task {
    padding: 7px 8px;
    gap: 6px;
  }
  .wm-tt .k {
    display: none;
  }
  .wm-off-chip {
    display: none;
  }
  .wm-slot {
    padding: 2px 3px;
    font-size: 9px;
  }
}

@container (max-width: 360px) {
  .cal-bulk-wrap {
    padding: 0 12px;
  }
  /* 320 级别放不下一行：计数独占一行，三个操作等分第二行 */
  .cal-bulk {
    width: 100%;
    padding: 8px 34px 8px 12px;
    row-gap: 8px;
  }
  .cal-bulk .n {
    flex: 1 1 100%;
    padding-right: 0;
    border-right: 0;
  }
  .cal-bulk .btn {
    flex: 1 1 0;
    justify-content: center;
    min-width: 0;
  }
}

/* ---------------- 阶段 9：调度日历镜像骨架与错误态 ---------------- */
.cal-m-headsub {
  color: var(--text-4);
}
.cal-m-kpi {
  display: inline-block;
  width: 48px;
  height: 24px;
  vertical-align: middle;
}
.cal-m-kpid {
  display: inline-block;
  width: 138px;
  height: 10px;
  vertical-align: middle;
}
.cal-cell--mirror {
  cursor: default;
  pointer-events: none;
}
.cal-mgrid {
  min-height: 520px;
}
.cal-m-daynum {
  display: inline-block;
  width: 22px;
  height: 11px;
  vertical-align: middle;
}
.cal-m-today {
  display: inline-block;
  width: 28px;
  height: 14px;
  border-radius: 99px;
  margin-left: auto;
  vertical-align: middle;
}
.cal-m-ev {
  display: block;
  width: 100%;
  height: 17px;
  border-radius: 5px;
}
.cal-m-sum {
  display: inline-block;
  width: 96px;
  height: 9px;
  vertical-align: middle;
}
.week-matrix--mirror {
  pointer-events: none;
}
.cal-m-wd {
  display: block;
  width: 28px;
  height: 8px;
  margin: 0 auto 6px;
}
.wm-day .cal-m-daynum {
  display: block;
  width: 18px;
  height: 13px;
  margin: 0 auto;
}
.wm-taskcol .cal-m-daynum {
  width: 72px;
  height: 10px;
}
.week-matrix--mirror .wm-task {
  gap: 8px;
}
.cal-m-rdot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.cal-m-task {
  width: 108px;
  max-width: 62%;
  height: 11px;
}
.cal-m-slot {
  display: block;
  width: 62%;
  height: 26px;
  border-radius: 7px;
}
.cal-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}
</style>
