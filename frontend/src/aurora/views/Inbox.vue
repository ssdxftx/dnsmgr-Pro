<template>
  <section class="view is-active" data-view="inbox">
    <TopProgress :active="loading && loaded" label="正在重新扫描风险与待办" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Overview / Inbox</div>
        <h1>风险与待办</h1>
        <p>证书、域名、部署、凭据各自报问题，但没人回答「今天先做哪一件」。这里按当前账号可见的真实数据实时聚合，按后果排序。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load">
          <RefreshOutline />重新扫描
        </AButton>
      </div>
    </div>

    <!-- 一句话：首屏加载时用同结构占位，避免先闪「今天没有需要处理的事」 -->
    <div v-if="loading && !loaded" class="ib-hero ib-hero-loading" aria-hidden="true">
      <div class="ib-hero-t">
        <div class="sk-b ib-m-title" />
        <div class="sk-b ib-m-sub" />
      </div>
      <div class="ib-hero-n">
        <div v-for="s in ORDER" :key="s" class="ib-n">
          <div class="sk-b ib-m-num" />
          <div class="sk-b ib-m-cap" />
        </div>
      </div>
    </div>
    <div v-else class="ib-hero" :class="head.tone">
      <div class="ib-hero-t">
        <b>{{ head.main }}</b>
        <span>{{ head.sub }}</span>
      </div>
      <div class="ib-hero-n">
        <div v-for="s in ORDER" :key="s" class="ib-n" :class="s">
          <b>{{ counts[s] }}</b>
          <span>{{ SEVERITY_META[s].short }}</span>
        </div>
      </div>
    </div>

    <div class="ib-bar">
      <div class="seg ib-seg">
        <button v-for="t in TABS" :key="t.key" :class="{ on: tab === t.key }" @click="tab = t.key">
          {{ t.label }} <em>{{ tabCount(t.key) }}</em>
        </button>
      </div>
      <div class="ib-srcs">
        <button :class="{ on: !src }" @click="src = ''">全部</button>
        <button v-for="(m, k) in SOURCE_META" :key="k" :class="{ on: src === k }" @click="src = k">
          <component :is="SRC_ICON[k]" />{{ m.label }}
        </button>
      </div>
      <div class="ib-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜标题或证据" />
        <button v-if="kw" title="清除" @click="kw = ''"><CloseOutline /></button>
      </div>
    </div>

    <!-- 首屏镜像骨架：左侧分组 + 信号卡（时间块 / 标题 / 说明 / 证据 / 操作），右侧两张说明卡 -->
    <div v-if="loading && !loaded" class="ib-mirror" aria-busy="true" aria-label="正在扫描风险与待办">
      <div class="ib-grid">
        <div class="ib-main">
          <section v-for="(count, gi) in MIRROR_CARDS" :key="gi" class="ib-sec">
            <header class="ib-sec-h ib-m-sech">
              <i class="sk-b ib-m-dot" />
              <div class="sk-b ib-m-line w28" />
              <div class="sk-b ib-m-line w14" />
            </header>
            <article v-for="c in count" :key="c" class="ib-card ib-m-card">
              <div class="ib-when ib-m-when">
                <div class="sk-b ib-m-day" />
                <div class="sk-b ib-m-when-l" />
              </div>
              <div class="ib-body">
                <div class="ib-m-trow">
                  <div class="sk-b ib-m-pill" />
                  <div class="sk-b ib-m-line w60" />
                </div>
                <div class="sk-b ib-m-line w92" />
                <div class="sk-b ib-m-line w78" />
                <div class="sk-b ib-m-line w40" />
                <div class="ib-m-acts">
                  <div class="sk-b ib-m-btn" />
                  <div class="sk-b ib-m-btn sm" />
                  <div class="sk-b ib-m-btn sm" />
                  <div class="sk-b ib-m-btn sm" />
                </div>
              </div>
            </article>
          </section>
        </div>
        <aside class="ib-side">
          <div class="card ib-m-panel">
            <div class="sk-b ib-m-line w40" />
            <div class="sk-b ib-m-line w92" />
            <div class="sk-b ib-m-line w84" />
            <div class="sk-b ib-m-line w62" />
          </div>
          <div class="card ib-m-panel">
            <div class="sk-b ib-m-line w40" />
            <div v-for="r in 4" :key="r" class="ib-m-row">
              <div class="sk-b ib-m-line w26" />
              <div class="sk-b ib-m-track" />
              <div class="sk-b ib-m-count" />
            </div>
            <div class="sk-b ib-m-line w52" />
          </div>
        </aside>
      </div>
    </div>

    <div v-else-if="loadError && !loaded" class="card ib-empty ib-error" role="alert">
      <WarningOutline />
      <b>扫描失败</b>
      <span>{{ loadError }}</span>
      <AButton :loading="loading" @click="load">重新扫描</AButton>
    </div>

    <div v-else class="ib-grid">
      <div class="ib-main">
        <div v-if="!buckets.length" class="card ib-empty">
          <CheckmarkCircleOutline />
          <b>{{ emptyTitle }}</b>
          <span>{{ emptyDesc }}</span>
          <button v-if="tab !== 'open'" class="btn btn-sm" @click="tab = 'open'">回到未处理</button>
        </div>

        <section v-for="b in buckets" :key="b.severity" class="ib-sec">
          <header class="ib-sec-h">
            <i class="ib-sec-dot" :class="b.severity" />
            <h2>{{ b.meta.label }}</h2>
            <em>{{ b.list.length }}</em>
            <span>{{ b.meta.hint }}</span>
          </header>

          <article
            v-for="sig in b.list"
            :key="sig.id"
            v-row
              class="ib-card"
            :class="[sig.severity, { flat: !sig.deadline }]"
            @click="go(sig)"
          >
            <div class="ib-when" :class="urgencyTone(sig.deadline)">
              <template v-if="daysTil(sig.deadline) !== null">
                <b v-if="daysTil(sig.deadline)! < 0">{{ -(daysTil(sig.deadline)!) }}</b>
                <b v-else-if="daysTil(sig.deadline) === 0" class="small">今天</b>
                <b v-else>{{ daysTil(sig.deadline) }}</b>
                <span>{{ whenLabel(sig.deadline) }}</span>
              </template>
              <template v-else-if="sig.severity === 'critical' || sig.severity === 'high'">
                <b class="bang">!</b>
                <span>持续中</span>
              </template>
              <template v-else>
                <b class="none">—</b>
                <span>无期限</span>
              </template>
            </div>

            <div class="ib-body">
              <div class="ib-t">
                <span class="ib-tag">
                  <component :is="SRC_ICON[sig.source]" />{{ SOURCE_META[sig.source].label }}
                </span>
                <b>{{ sig.title }}</b>
              </div>
              <p class="ib-why">{{ sig.why }}</p>
              <div class="ib-ev">
                <TimeOutline />
                <span>{{ sig.evidence }}</span>
                <em v-if="sig.impact">影响 {{ sig.impact }} {{ sig.impactUnit }}</em>
              </div>

              <div v-if="snoozing === sig.id" class="ib-snooze">
                <span>多久之后再看？</span>
                <button
                  v-for="o in SNOOZE"
                  :key="o.key"
                  :class="{ 'is-busy': isActing(sig.id, 'snooze', o.key) }"
                  :aria-busy="isActing(sig.id, 'snooze', o.key) || undefined"
                  :disabled="!!acting"
                  @click.stop="snooze(sig, o.days, o.label, o.key)"
                >{{ o.label }}</button>
                <button class="ib-cancel" :disabled="!!acting" @click.stop="snoozing = ''">取消</button>
              </div>
              <div v-else class="ib-acts">
                <button class="ib-go" :disabled="!!acting" @click.stop="go(sig)">
                  {{ sig.action }}<ArrowForwardOutline />
                </button>
                <button v-if="sig.state === 'open'" class="ib-mini" :disabled="!!acting" @click.stop="snoozing = sig.id">稍后</button>
                <button
                  v-if="sig.state === 'open'"
                  class="ib-mini"
                  :class="{ 'is-busy': isActing(sig.id, 'ignore') }"
                  :aria-busy="isActing(sig.id, 'ignore') || undefined"
                  :disabled="!!acting"
                  @click.stop="ignore(sig)"
                >忽略</button>
                <button
                  v-if="sig.state !== 'open'"
                  class="ib-mini"
                  :class="{ 'is-busy': isActing(sig.id, 'restore') }"
                  :aria-busy="isActing(sig.id, 'restore') || undefined"
                  :disabled="!!acting"
                  @click.stop="restore(sig)"
                >恢复</button>
                <span class="left" />
                <span v-if="sig.state === 'snoozed' && sig.snoozeUntil" class="ib-since">延后至 {{ sig.snoozeUntil }}</span>
                <span v-else class="ib-since">首次发现 {{ sig.since }}</span>
              </div>
            </div>
          </article>
        </section>
      </div>

      <aside class="ib-side">
        <div class="card ib-flow">
          <h3>扫描范围</h3>
          <p class="ib-scan" style="margin-top: 8px">
            每次打开页面实时读取当前账号可见的：证书订单（到期 / 失败）、域名到期、部署任务失败、部署账户到期与验证失败。
          </p>
          <p class="ib-scan">
            「稍后 / 忽略」只写个人视图状态，不改动底层证书、域名、任务或告警；稍后到期会自动回到未处理。
          </p>
          <p class="ib-scan">扫描于 {{ scannedAt || '—' }} · 没有数据来源的信号（策略、站点）不在这里编造</p>
        </div>

        <div class="card ib-by">
          <h3>问题分布</h3>
          <div v-for="s in sourceStats" :key="s.key" class="ib-byrow">
            <span class="ib-byname"><component :is="SRC_ICON[s.key]" />{{ s.label }}</span>
            <div class="ib-bybar">
              <i :class="{ crit: s.critical }" :style="{ width: `${s.pct}%` }" />
            </div>
            <b>{{ s.count }}</b>
          </div>
          <p class="ib-scan">只统计「未处理」的条目；稍后或忽略后不计入这里</p>
        </div>
      </aside>
    </div>

    <div v-if="toastText" class="ib-toast" :class="toastTone" role="status" aria-live="polite">{{ toastText }}</div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  ArrowForwardOutline,
  CheckmarkCircleOutline,
  CloseOutline,
  CloudUploadOutline,
  GlobeOutline,
  KeyOutline,
  RefreshOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import {
  SNOOZE,
  SOURCE_META,
  SEVERITY_META,
  ORDER,
  bucketize,
  bySource,
  counts as countOf,
  daysTil,
  headline,
  urgencyTone,
  type Signal,
  type SignalSource,
  type SignalState,
  type Severity,
} from '../inbox';

const router = useRouter();

const SRC_ICON: Record<SignalSource, any> = {
  cert: ShieldCheckmarkOutline,
  domain: GlobeOutline,
  deploy: CloudUploadOutline,
  credential: KeyOutline,
};

const TABS: { key: SignalState; label: string }[] = [
  { key: 'open', label: '未处理' },
  { key: 'snoozed', label: '已稍后' },
  { key: 'ignored', label: '已忽略' },
];

const loading = ref(true);
const loaded = ref(false);
const loadError = ref('');
const signals = ref<Signal[]>([]);
const scannedAt = ref('');
const tab = ref<SignalState>('open');
const src = ref<'' | SignalSource>('');
const kw = ref('');
const snoozing = ref('');
/** 首屏镜像骨架的分组卡片数（与真实分组结构一致：第一组 3 张、第二组 2 张） */
const MIRROR_CARDS = [3, 2];
/** 当前正在提交的条目动作：按钮行内转圈 + 防重复点击 */
const acting = ref<{ id: string; act: 'snooze' | 'ignore' | 'restore'; opt?: string } | null>(null);
function isActing(id: string, act: string, opt = '') {
  const a = acting.value;
  if (!a || a.id !== id || a.act !== act) return false;
  return act === 'snooze' ? a.opt === opt : true;
}

const counts = computed(() => countOf(signals.value));
const head = computed(() => headline(signals.value));

const visible = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return signals.value.filter((s) => {
    if (s.state !== tab.value) return false;
    if (src.value && s.source !== src.value) return false;
    if (!q) return true;
    return `${s.title} ${s.why} ${s.evidence}`.toLowerCase().includes(q);
  });
});

const buckets = computed(() => {
  if (tab.value !== 'open') {
    // 已稍后 / 已忽略不按严重度分组，平铺更省地方
    return visible.value.length
      ? [{ severity: 'low' as Severity, meta: { ...SEVERITY_META.low, label: tab.value === 'snoozed' ? '已稍后' : '已忽略', hint: tab.value === 'snoozed' ? '到时间会自动回到未处理' : '不再计入统计，随时可恢复' }, list: visible.value }]
      : [];
  }
  return bucketize(visible.value);
});

const sourceStats = computed(() => bySource(signals.value));

function tabCount(k: SignalState) {
  return signals.value.filter((s) => s.state === k).length;
}

function whenLabel(date?: string) {
  const d = daysTil(date);
  if (d === null) return '';
  if (d < 0) return '天前已过期';
  if (d === 0) return '今天到期';
  return '天后到期';
}

const emptyTitle = computed(() => {
  if (kw.value || src.value) return '没有匹配的条目';
  if (tab.value === 'snoozed') return '没有延后的条目';
  if (tab.value === 'ignored') return '没有忽略的条目';
  return '全部处理完了';
});
const emptyDesc = computed(() => {
  if (kw.value || src.value) return '换个关键词，或者清掉来源筛选';
  if (tab.value === 'snoozed') return '点条目上的「稍后」，它就会出现在这里';
  if (tab.value === 'ignored') return '忽略过的条目会留在这里，可以随时恢复';
  return '证书、域名、部署与凭据都在正常范围内';
});

/* ---------------- 数据 ---------------- */

let inflight = false;
async function load() {
  if (inflight) return;
  inflight = true;
  loading.value = true;
  loadError.value = '';
  try {
    const res = await api<any>('GET', '/inbox/overview', undefined, { cache: false });
    if (res && res.code !== undefined && res.code !== 0) throw new Error(res.msg || '加载失败');
    const d = res?.data ?? res;
    signals.value = d?.signals || [];
    scannedAt.value = d?.scannedAt || '';
    loaded.value = true;
  } catch {
    // 首次失败给出可重试的错误态；刷新失败保留旧列表并提示
    if (loaded.value) toast('扫描失败，显示的是上一次的结果', 'danger');
    else loadError.value = '扫描失败，请检查后端服务后重试';
  } finally {
    inflight = false;
    loading.value = false;
  }
}

onMounted(load);

/* ---------------- 提示 ---------------- */

const toastText = ref('');
const toastTone = ref('ok');
let toastTimer: any = null;
function toast(text: string, tone = 'ok') {
  toastText.value = text;
  toastTone.value = tone;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastText.value = ''), 2600);
}

/* ---------------- 动作 ---------------- */

function go(s: Signal) {
  router.push(s.to);
}

/** 统一动作提交：按钮行内转圈 + 防连点，成功后改状态并给结果提示，失败不改状态 */
async function runAction(
  s: Signal,
  act: 'snooze' | 'ignore' | 'restore',
  opt: string,
  call: () => Promise<any>,
  apply: (res: any) => void,
) {
  if (acting.value) return;
  acting.value = { id: s.id, act, opt };
  try {
    const res = await call();
    if (res && res.code !== undefined && res.code !== 0) throw new Error(res.msg || '操作失败');
    apply(res);
  } catch (e: any) {
    toast(e?.message && e.message !== '操作失败' ? e.message : '操作失败，状态未改变', 'danger');
  } finally {
    acting.value = null;
  }
}

async function snooze(s: Signal, days: number, label: string, optKey: string) {
  const until = new Date(Date.now() + days * 86400000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${until.getFullYear()}-${pad(until.getMonth() + 1)}-${pad(until.getDate())}`;
  await runAction(
    s,
    'snooze',
    optKey,
    () => api('POST', '/inbox/snooze', { ids: [s.id], days }),
    (res) => {
      s.state = 'snoozed';
      s.snoozeUntil = String(res?.data?.until || stamp);
      snoozing.value = '';
      // 延后不等于问题消失，尤其故障项——提示里把这件事说清楚
      toast(s.severity === 'critical' ? `已延后到 ${s.snoozeUntil}，这条仍在故障中` : `已延后到 ${s.snoozeUntil}（${label}）`);
    },
  );
}

async function ignore(s: Signal) {
  await runAction(s, 'ignore', '', () => api('POST', '/inbox/ignore', { ids: [s.id] }), () => {
    s.state = 'ignored';
    toast('已忽略，可在「已忽略」里恢复');
  });
}

async function restore(s: Signal) {
  await runAction(s, 'restore', '', () => api('POST', '/inbox/restore', { ids: [s.id] }), () => {
    s.state = 'open';
    toast('已恢复到未处理');
  });
}
</script>

<style scoped>
/* ---------- 顶部一句话 ---------- */
.ib-hero {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 18px 20px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: linear-gradient(105deg, color-mix(in srgb, var(--ok) 6%, var(--surface)), var(--surface) 60%);
  margin-bottom: 14px;
}
.ib-hero.danger {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: linear-gradient(105deg, color-mix(in srgb, var(--danger) 9%, var(--surface)), var(--surface) 62%);
}
.ib-hero.warn {
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
  background: linear-gradient(105deg, color-mix(in srgb, var(--warn) 8%, var(--surface)), var(--surface) 62%);
}
.ib-hero-t {
  flex: 1;
  min-width: 0;
}
.ib-hero-t b {
  display: block;
  font-family: var(--font-display);
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.3;
}
.ib-hero-t span {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-3);
}
.ib-hero-n {
  display: flex;
  gap: 18px;
  flex: 0 0 auto;
}
.ib-n {
  text-align: right;
  min-width: 42px;
}
.ib-n b {
  display: block;
  font-family: var(--font-mono);
  font-size: 22px;
  font-weight: 600;
  line-height: 1;
  color: var(--text-2);
}
.ib-n span {
  display: block;
  font-size: 9.5px;
  color: var(--text-4);
  margin-top: 4px;
  letter-spacing: 0.04em;
}
.ib-n.critical b {
  color: var(--danger);
}
.ib-n.high b {
  color: var(--warn);
}
.ib-n.medium b {
  color: var(--info);
}

/* ---------- 工具条 ---------- */
.ib-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}
.ib-seg button em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  margin-left: 3px;
}
.ib-srcs {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}
.ib-srcs::-webkit-scrollbar {
  display: none;
}
.ib-srcs button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
.ib-srcs button svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.ib-srcs button:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.ib-srcs button.on {
  color: var(--text);
  border-color: var(--line-2);
  background: var(--surface-2);
}
.ib-search {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 10px;
  width: 200px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
}
.ib-search > svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
}
.ib-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 12.5px;
  font-family: inherit;
}
.ib-search button {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
  padding: 0;
}
.ib-search button svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.2;
}

/* ---------- 布局 ---------- */
.ib-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 16px;
  align-items: start;
}
.ib-main {
  min-width: 0;
}

/* ---------- 分组 ---------- */
.ib-sec {
  margin-bottom: 18px;
}
.ib-sec:last-child {
  margin-bottom: 0;
}
.ib-sec-h {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 0 2px 8px;
}
.ib-sec-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-4);
  transform: translateY(-2px);
}
.ib-sec-dot.critical {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 14%, transparent);
}
.ib-sec-dot.high {
  background: var(--warn);
}
.ib-sec-dot.medium {
  background: var(--info);
}
.ib-sec-h h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.ib-sec-h em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
.ib-sec-h span {
  font-size: 10.5px;
  color: var(--text-4);
}

/* ---------- 信号卡 ---------- */
.ib-card {
  position: relative;
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 0;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  margin-bottom: 6px;
  cursor: pointer;
  overflow: hidden;
  transition: border-color 0.16s, background 0.16s;
}
.ib-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--text-4);
}
.ib-card.critical::before {
  background: var(--danger);
}
.ib-card.high::before {
  background: var(--warn);
}
.ib-card.medium::before {
  background: var(--info);
}
.ib-card:hover {
  border-color: color-mix(in srgb, var(--text) 15%, var(--line));
  background: color-mix(in srgb, var(--text) 2%, var(--surface));
}
.ib-card.critical {
  border-color: color-mix(in srgb, var(--danger) 20%, var(--line));
}

/* 左侧时间块 */
.ib-when {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 14px 6px;
  border-right: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 2%, transparent);
}
.ib-when b {
  font-family: var(--font-mono);
  font-size: 24px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.04em;
  color: var(--text-2);
}
.ib-when b.small {
  font-size: 15px;
  letter-spacing: -0.02em;
}
.ib-when b.bang {
  font-size: 20px;
  color: var(--danger);
}
.ib-when b.none {
  font-size: 18px;
  color: var(--text-4);
  font-weight: 400;
}
.ib-when span {
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
}
.ib-when.danger b {
  color: var(--danger);
}
.ib-when.warn b {
  color: var(--warn);
}
.ib-when.info b {
  color: var(--info);
}

.ib-body {
  padding: 12px 14px 11px;
  min-width: 0;
}
.ib-t {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}
.ib-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: 0 0 auto;
  height: 19px;
  padding: 0 6px;
  border-radius: 5px;
  font-size: 9.5px;
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 5%, transparent);
  margin-top: 1px;
}
.ib-tag svg {
  width: 10px;
  height: 10px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.ib-t b {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: -0.005em;
}
.ib-why {
  margin: 6px 0 0;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--text-2);
}
.ib-ev {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
  flex-wrap: wrap;
}
.ib-ev svg {
  width: 11px;
  height: 11px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.ib-ev em {
  font-style: normal;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  font-family: var(--font-ui);
  font-size: 9.5px;
}

.ib-acts {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px dashed var(--line);
}
.ib-go {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  color: var(--accent);
  font-size: 11px;
  cursor: pointer;
}
.ib-go:hover {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
}
.ib-go svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.2;
}
.ib-mini {
  height: 26px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  cursor: pointer;
}
.ib-mini:hover {
  color: var(--text);
  border-color: var(--line-3);
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.ib-acts .left {
  flex: 1;
}
.ib-since {
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}

.ib-snooze {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px dashed var(--line);
  flex-wrap: wrap;
}
.ib-snooze > span {
  font-size: 10.5px;
  color: var(--text-4);
}
.ib-snooze button {
  height: 25px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 10.5px;
  cursor: pointer;
}
.ib-snooze button:hover {
  border-color: color-mix(in srgb, var(--accent) 36%, transparent);
  color: var(--accent);
}
.ib-snooze .ib-cancel {
  border-color: transparent;
  background: transparent;
  color: var(--text-4);
}

/* ---------- 右栏 ---------- */
.ib-side {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ib-side .card {
  padding: 14px 16px 16px;
}
.ib-side h3 {
  margin: 0 0 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}
.ib-flow-sum {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 10px;
}
.ib-flow-sum .up {
  font-family: var(--font-mono);
  font-size: 17px;
  color: var(--danger);
}
.ib-flow-sum .down {
  font-family: var(--font-mono);
  font-size: 17px;
  color: var(--ok);
}
.ib-flow-sum em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  margin-left: auto;
}
.ib-chart {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 78px;
}
.ib-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  height: 100%;
}
.ib-bars {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 2px;
}
.ib-bars i {
  width: 42%;
  border-radius: 2px 2px 0 0;
  min-height: 3px;
}
.ib-bars i.add {
  background: color-mix(in srgb, var(--danger) 72%, transparent);
}
.ib-bars i.done {
  background: color-mix(in srgb, var(--ok) 72%, transparent);
}
.ib-col span {
  font-size: 8.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.ib-legend {
  display: flex;
  gap: 12px;
  margin-top: 8px;
}
.ib-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 9.5px;
  color: var(--text-4);
}
.ib-legend i {
  width: 6px;
  height: 6px;
  border-radius: 1px;
}
.ib-legend i.add {
  background: color-mix(in srgb, var(--danger) 72%, transparent);
}
.ib-legend i.done {
  background: color-mix(in srgb, var(--ok) 72%, transparent);
}

.ib-byrow {
  display: grid;
  grid-template-columns: 66px minmax(0, 1fr) 18px;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
}
.ib-byname {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  color: var(--text-3);
}
.ib-byname svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.ib-bybar {
  height: 4px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  overflow: hidden;
}
.ib-bybar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 26%, transparent);
}
.ib-bybar i.crit {
  background: color-mix(in srgb, var(--danger) 62%, transparent);
}
.ib-byrow b {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-2);
  text-align: right;
}
.ib-byrow em {
  grid-column: 2 / -1;
  font-style: normal;
  font-size: 9px;
  color: var(--danger);
  margin-top: -2px;
}
.ib-scan {
  margin: 10px 0 0;
  font-size: 9.5px;
  color: var(--text-4);
}

/* ---------- 空态 / 骨架 ---------- */
.ib-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 52px 20px;
  text-align: center;
}
.ib-empty > svg {
  width: 28px;
  height: 28px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 1.6;
  margin-bottom: 4px;
}
.ib-empty b {
  font-size: 13.5px;
}
.ib-empty span {
  font-size: 11.5px;
  color: var(--text-3);
}
.ib-empty .btn {
  margin-top: 8px;
}
.ib-error {
  border-style: dashed;
  padding: 60px 20px;
}
.ib-error > svg {
  stroke: var(--warn);
}
.ib-error .btn {
  margin-top: 10px;
}

/* ---------- 首屏镜像骨架（按加载后的真实结构） ---------- */
.ib-hero-loading .ib-hero-t {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.ib-m-title {
  width: 46%;
  height: 20px;
  border-radius: 7px;
}
.ib-m-sub {
  width: 34%;
  height: 11px;
  border-radius: 5px;
}
.ib-m-num {
  width: 30px;
  height: 20px;
  border-radius: 6px;
}
.ib-hero-loading .ib-m-num {
  margin-left: auto;
}
.ib-hero-loading .ib-m-cap {
  width: 24px;
  height: 9px;
  border-radius: 4px;
  margin: 6px 0 0 auto;
}
.ib-mirror .ib-m-line {
  height: 10px;
  border-radius: 5px;
}
.ib-mirror .ib-m-line.w14 { width: 14%; }
.ib-mirror .ib-m-line.w26 { width: 26%; }
.ib-mirror .ib-m-line.w28 { width: 28%; }
.ib-mirror .ib-m-line.w40 { width: 40%; }
.ib-mirror .ib-m-line.w52 { width: 52%; }
.ib-mirror .ib-m-line.w62 { width: 62%; }
.ib-mirror .ib-m-line.w78 { width: 78%; }
.ib-mirror .ib-m-line.w84 { width: 84%; }
.ib-mirror .ib-m-line.w92 { width: 92%; }
.ib-m-sech {
  align-items: center;
}
.ib-m-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.ib-m-card {
  grid-template-columns: 76px minmax(0, 1fr);
  cursor: default;
  margin-bottom: 6px;
}
.ib-m-card::before {
  background: color-mix(in srgb, var(--text) 16%, transparent);
}
.ib-m-when {
  gap: 7px;
  padding: 16px 8px;
}
.ib-m-day {
  width: 30px;
  height: 24px;
  border-radius: 6px;
}
.ib-m-when-l {
  width: 36px;
  height: 8px;
  border-radius: 4px;
}
.ib-m-trow {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ib-m-pill {
  width: 44px;
  height: 17px;
  border-radius: 5px;
  flex: 0 0 auto;
}
.ib-m-trow .ib-m-line {
  flex: 0 0 58%;
  height: 13px;
  border-radius: 6px;
}
.ib-body > .ib-m-line {
  height: 10px;
  border-radius: 5px;
  margin-top: 9px;
}
.ib-m-acts {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}
.ib-m-btn {
  width: 78px;
  height: 26px;
  border-radius: 7px;
  flex: 0 0 auto;
}
.ib-m-btn.sm {
  width: 46px;
}
.ib-m-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 16px 14px;
}
.ib-m-panel .ib-m-line.w40 {
  margin-bottom: 2px;
}
.ib-m-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ib-m-row .ib-m-line.w26 {
  flex: 0 0 26%;
}
.ib-m-track {
  flex: 1;
  height: 6px;
  border-radius: 4px;
}
.ib-m-count {
  width: 14px;
  height: 10px;
  border-radius: 4px;
  flex: 0 0 auto;
}

/* ---------- toast ---------- */
.ib-toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  z-index: 90;
  padding: 9px 16px;
  border-radius: 99px;
  font-size: 12px;
  color: var(--text);
  background: color-mix(in srgb, var(--panel) 92%, transparent);
  border: 1px solid var(--line-2);
  box-shadow: var(--shadow-lg);
  backdrop-filter: blur(12px);
  animation: ib-rise 0.22s ease-out;
}
.ib-toast.danger {
  border-color: color-mix(in srgb, var(--danger) 34%, transparent);
  color: var(--danger);
}
@keyframes ib-rise {
  from {
    opacity: 0;
    transform: translate(-50%, 8px);
  }
}

/* ---------- 响应式 ---------- */
@media (max-width: 1100px) {
  .ib-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .ib-side {
    position: static;
    order: 2;
  }
  .ib-hero {
    flex-wrap: wrap;
    gap: 14px;
  }
}

@media (max-width: 640px) {
  .ib-hero {
    padding: 14px 15px;
  }
  .ib-hero-t b {
    font-size: 17px;
  }
  .ib-hero-n {
    width: 100%;
    justify-content: space-between;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .ib-n {
    text-align: left;
    min-width: 0;
    flex: 1;
  }
  .ib-n b {
    font-size: 18px;
  }
  .ib-search {
    width: 100%;
    margin-left: 0;
    order: 3;
  }
  .ib-card {
    grid-template-columns: 62px minmax(0, 1fr);
  }
  .ib-when {
    padding: 12px 4px;
  }
  .ib-when b {
    font-size: 20px;
  }
  .ib-body {
    padding: 11px 12px 10px;
  }
  .ib-t {
    flex-wrap: wrap;
    gap: 5px;
  }
  .ib-t b {
    font-size: 12.5px;
  }
  .ib-since {
    display: none;
  }
  .ib-toast {
    bottom: calc(76px + env(safe-area-inset-bottom));
  }
}
</style>
