<template>
  <div ref="wrap" class="tc" :style="{ height: height + 'px' }">
    <svg v-if="w > 4" :width="w" :height="height" class="tc-svg">
      <defs>
        <linearGradient v-for="s in areaSeries" :id="gradId(s)" :key="gradId(s)" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" :stop-color="s.color" stop-opacity="0.34" />
          <stop offset="58%" :stop-color="s.color" stop-opacity="0.1" />
          <stop offset="100%" :stop-color="s.color" stop-opacity="0.01" />
        </linearGradient>
      </defs>

      <!-- y 网格与刻度 -->
      <g class="tc-grid">
        <template v-for="(t, i) in ticks" :key="i">
          <line :x1="pad.l" :x2="w - pad.r" :y1="t.y" :y2="t.y" :class="{ base: i === ticks.length - 1 }" />
          <text :x="pad.l - 8" :y="t.y + 3.5" text-anchor="end">{{ t.label }}</text>
        </template>
      </g>

      <!-- x 轴标签 -->
      <g class="tc-x">
        <text
          v-for="t in xLabels"
          :key="t.index"
          :x="xAt(t.index)"
          :y="height - pad.b + 17"
          :text-anchor="t.index === 0 ? 'start' : t.index === n - 1 ? 'end' : 'middle'"
        >
          {{ t.label }}
        </text>
      </g>

      <g class="tc-plot" :key="plotKey">
        <!-- 柱 -->
        <template v-for="(s, si) in barSeries" :key="`b${si}`">
          <rect
            v-for="(v, i) in s.values"
            :key="i"
            :x="xAt(i) - barW / 2"
            :y="yOf(v, s)"
            :width="barW"
            :height="Math.max(0, y0 - yOf(v, s))"
            :rx="barW > 6 ? 2.5 : 1"
            :fill="s.color"
            :opacity="0.72"
            class="tc-bar"
            :style="{ animationDelay: `${Math.min(i * 12, 260)}ms` }"
          />
        </template>

        <!-- 面积 -->
        <path v-for="(s, si) in areaSeries" :key="`a${si}`" :d="areaPath(s)" :fill="`url(#${gradId(s)})`" />

        <!-- 线 -->
        <path
          v-for="(s, si) in lineSeries"
          :key="`l${si}`"
          :d="linePath(s)"
          fill="none"
          :stroke="s.color"
          :stroke-width="s.stack ? 1.5 : 2"
          :stroke-dasharray="s.dashed ? '5 5' : undefined"
          stroke-linejoin="round"
          stroke-linecap="round"
          class="tc-line"
          :style="{ animationDelay: `${si * 80}ms` }"
        />

        <!-- 目标线 -->
        <g v-if="target" class="tc-target">
          <line :x1="pad.l" :x2="w - pad.r" :y1="yOf(target.value)" :y2="yOf(target.value)" />
        </g>

        <!-- hover -->
        <g v-if="hover >= 0" class="tc-cross">
          <line :x1="xAt(hover)" :x2="xAt(hover)" :y1="pad.t" :y2="height - pad.b" />
          <circle
            v-for="(s, si) in dotSeries"
            :key="`d${si}`"
            :cx="xAt(hover)"
            :cy="yOf(Number(s.values[hover] || 0), s)"
            r="3.4"
            :fill="s.color"
            stroke="var(--surface)"
            stroke-width="2"
          />
        </g>
      </g>

      <rect
        class="tc-hit"
        :x="pad.l"
        :y="pad.t"
        :width="Math.max(0, w - pad.l - pad.r)"
        :height="Math.max(0, height - pad.t - pad.b)"
        @pointermove="onMove"
        @pointerdown="onMove"
        @pointerleave="hover = -1"
      />
    </svg>

    <div v-if="hover >= 0 && w > 4" class="tc-tip" :style="tipStyle">
      <div class="tc-tip__h">{{ tips?.[hover] || labels[hover] }}</div>
      <div v-for="(s, si) in shownSeries" :key="si" class="tc-tip__r">
        <i :style="{ background: s.color }" />
        <span class="n">{{ s.name }}</span>
        <b>{{ fmtV(Number(s.values[hover] || 0), s.unit) }}</b>
      </div>
      <div v-if="extraTip" class="tc-tip__x">{{ extraTip(hover) }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { fmtByUnit, type ChartSeries } from '../analytics';

const props = withDefaults(
  defineProps<{
    series: ChartSeries[];
    labels: string[];
    /** 提示框里的完整时间（轴标签可能是简写） */
    tips?: string[];
    height?: number;
    unit?: 'bytes' | 'bps' | 'count' | 'percent';
    targetLine?: { value: number; label: string } | null;
    /** 悬浮时额外显示的一行说明，例如「回源 8.2%」 */
    extraTip?: ((i: number) => string) | null;
  }>(),
  { height: 300, unit: 'bytes', targetLine: null, extraTip: null },
);

const pad = { l: 54, r: 14, t: 18, b: 30 };
const wrap = ref<HTMLElement | null>(null);
const w = ref(0);
const hover = ref(-1);
const plotKey = ref(0);

let ro: ResizeObserver | null = null;
onMounted(() => {
  const el = wrap.value;
  if (!el) return;
  const read = () => (w.value = el.clientWidth || 0);
  read();
  ro = new ResizeObserver(read);
  ro.observe(el);
});
onBeforeUnmount(() => ro?.disconnect());

watch(
  () => props.series,
  () => {
    hover.value = -1;
    plotKey.value++;
  },
  { deep: true },
);

const n = computed(() => props.labels.length || props.series[0]?.values.length || 0);
const target = computed(() => props.targetLine);
const innerW = computed(() => Math.max(10, w.value - pad.l - pad.r));
const innerH = computed(() => Math.max(10, props.height - pad.t - pad.b));
const stepW = computed(() => innerW.value / Math.max(1, n.value));
const barW = computed(() => Math.min(26, Math.max(4, stepW.value * 0.56)));

const areaSeries = computed(() => props.series.filter((s) => (s.type || 'area') === 'area'));
const lineSeries = computed(() => props.series.filter((s) => s.type === 'line'));
const barSeries = computed(() => props.series.filter((s) => s.type === 'bar'));
const shownSeries = computed(() => props.series);
const dotSeries = computed(() => props.series.filter((s) => s.type !== 'bar'));

/** 堆叠：同 stack 的系列累加，返回每个点的上下沿 */
function stackBounds(s: ChartSeries): { from: number[]; to: number[] } {
  const from = s.values.map(() => 0);
  const to = s.values.map((v) => Number(v) || 0);
  if (!s.stack) return { from, to };
  const idx = props.series.indexOf(s);
  for (let j = 0; j < idx; j++) {
    const prev = props.series[j];
    if (prev.stack !== s.stack) continue;
    prev.values.forEach((v, i) => {
      from[i] += Number(v) || 0;
      to[i] += Number(v) || 0;
    });
  }
  return { from, to };
}

const maxV = computed(() => {
  let m = 0;
  for (const s of props.series) {
    if (s.type === 'bar' && s.stack) continue;
    const { to } = stackBounds(s);
    for (const v of to) m = Math.max(m, v);
  }
  if (props.targetLine) m = Math.max(m, props.targetLine.value * 1.02);
  if (props.unit === 'percent') m = Math.min(100, Math.max(m + 2, 50));
  return m;
});

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  const f = v / base;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * base;
}

const yMax = computed(() => (props.unit === 'percent' ? 100 : niceMax(maxV.value)));
const yMin = computed(() => {
  if (props.unit !== 'percent') return 0;
  let m = 100;
  for (const s of props.series) for (const v of s.values) m = Math.min(m, Number(v) || 100);
  // 百分比轴取 5 的整数倍，避免出现 87% / 91% 这种别扭刻度
  return Math.max(0, Math.min(90, Math.floor((m - 2) / 5) * 5));
});

function yOf(v: number, _s?: ChartSeries) {
  const span = yMax.value - yMin.value || 1;
  const r = (Math.max(yMin.value, Math.min(yMax.value, v)) - yMin.value) / span;
  return pad.t + (1 - r) * innerH.value;
}
const y0 = computed(() => yOf(yMin.value));

function xAt(i: number) {
  return pad.l + (i + 0.5) * stepW.value;
}

const ticks = computed(() => {
  const out: { y: number; label: string }[] = [];
  for (let i = 0; i < 4; i++) {
    const v = yMin.value + ((yMax.value - yMin.value) * (3 - i)) / 3;
    out.push({ y: yOf(v), label: fmtV(v, props.unit, true) });
  }
  out.push({ y: yOf(yMin.value), label: fmtV(yMin.value, props.unit, true) });
  return out;
});

const xLabels = computed(() => {
  const total = n.value;
  const count = w.value < 460 ? 4 : w.value < 760 ? 6 : 8;
  const out: { label: string; index: number }[] = [];
  const lastIdx = total - 1;
  for (let i = 0; i < count; i++) {
    const idx = Math.round((i * lastIdx) / (count - 1));
    if (out.some((o) => o.index === idx)) continue;
    out.push({ label: props.labels[idx] || '', index: idx });
  }
  if (out[out.length - 1]?.index !== lastIdx) out.push({ label: props.labels[lastIdx] || '', index: lastIdx });
  return out;
});

function linePath(s: ChartSeries) {
  const { to } = stackBounds(s);
  const pts = to.map((v, i) => ({ x: xAt(i), y: yOf(v, s) }));
  if (!pts.length) return '';
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const cx = (b.x - a.x) / 3;
    d += ` C${(a.x + cx).toFixed(1)} ${a.y.toFixed(1)} ${(b.x - cx).toFixed(1)} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  return d;
}

function areaPath(s: ChartSeries) {
  const { from, to } = stackBounds(s);
  const top = to.map((v, i) => ({ x: xAt(i), y: yOf(v, s) }));
  const bot = from.map((v, i) => ({ x: xAt(i), y: yOf(v, s) })).reverse();
  if (!top.length) return '';
  let d = `M${top[0].x.toFixed(1)} ${top[0].y.toFixed(1)}`;
  for (let i = 1; i < top.length; i++) {
    const a = top[i - 1];
    const b = top[i];
    const cx = (b.x - a.x) / 3;
    d += ` C${(a.x + cx).toFixed(1)} ${a.y.toFixed(1)} ${(b.x - cx).toFixed(1)} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  d += ` L${bot[0].x.toFixed(1)} ${bot[0].y.toFixed(1)}`;
  for (let i = 1; i < bot.length; i++) {
    const a = bot[i - 1];
    const b = bot[i];
    const cx = (b.x - a.x) / 3;
    d += ` C${(a.x + cx).toFixed(1)} ${a.y.toFixed(1)} ${(b.x - cx).toFixed(1)} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  return `${d} Z`;
}

function fmtV(v: number, unit?: string, tick = false): string {
  const u = (unit || props.unit) as any;
  if (u === 'percent') return `${Number(v).toFixed(tick ? 0 : 1)}%`;
  if (u === 'bps') return fmtByUnit(v, 'bps');
  if (u === 'count') return tick ? compact(v) : fmtByUnit(v, 'count');
  return fmtByUnit(v, 'bytes');
}
function compact(v: number) {
  if (Math.abs(v) >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return String(Math.round(v));
}

let gidSeq = 0;
const gids = new WeakMap<object, string>();
function gradId(s: ChartSeries) {
  let g = gids.get(s);
  if (!g) {
    g = `tcg-${++gidSeq}`;
    gids.set(s, g);
  }
  return g;
}

function onMove(e: PointerEvent) {
  const svg = (e.currentTarget as SVGRectElement).ownerSVGElement;
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  const rel = e.clientX - rect.left - pad.l;
  const idx = Math.round(rel / stepW.value - 0.5);
  hover.value = Math.max(0, Math.min(n.value - 1, idx));
}

const tipStyle = computed(() => {
  const x = xAt(hover.value);
  const left = x > w.value - 170 ? x - 156 : x + 14;
  return { left: `${Math.max(6, left)}px`, top: `${pad.t + 2}px` };
});
</script>

<style scoped>
.tc {
  position: relative;
  width: 100%;
  user-select: none;
  touch-action: pan-y;
}
.tc-svg {
  display: block;
  overflow: visible;
}
.tc-grid line {
  stroke: color-mix(in srgb, var(--text) 7%, transparent);
  stroke-dasharray: 2 4;
}
.tc-grid line.base {
  stroke: color-mix(in srgb, var(--text) 12%, transparent);
  stroke-dasharray: none;
}
.tc-grid text {
  font-family: var(--font-mono);
  font-size: 9.5px;
  fill: var(--text-4);
}
.tc-x text {
  font-family: var(--font-mono);
  font-size: 9.5px;
  fill: var(--text-4);
}
.tc-line {
  animation: tc-draw 0.55s var(--ease) both;
}
@keyframes tc-draw {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
.tc-bar {
  transform-box: fill-box;
  transform-origin: bottom;
  animation: tc-grow 0.5s var(--ease) both;
}
@keyframes tc-grow {
  from {
    transform: scaleY(0.02);
    opacity: 0;
  }
}
.tc-plot {
  animation: tc-fade 0.45s var(--ease) both;
}
@keyframes tc-fade {
  from {
    opacity: 0.2;
  }
}
.tc-target line {
  stroke: color-mix(in srgb, var(--warn) 55%, transparent);
  stroke-dasharray: 3 4;
  stroke-width: 1;
}
.tc-cross line {
  stroke: color-mix(in srgb, var(--text) 26%, transparent);
  stroke-width: 1;
}
.tc-hit {
  fill: transparent;
  cursor: crosshair;
}
.tc-tip {
  position: absolute;
  z-index: 3;
  min-width: 142px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: color-mix(in srgb, var(--bg-2) 92%, transparent);
  backdrop-filter: blur(12px);
  box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.8);
  pointer-events: none;
}
.tc-tip__h {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
  color: var(--text-3);
  margin-bottom: 6px;
}
.tc-tip__r {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  line-height: 1.7;
}
.tc-tip__r i {
  width: 6px;
  height: 6px;
  border-radius: 2px;
  flex: 0 0 auto;
}
.tc-tip__r .n {
  color: var(--text-3);
}
.tc-tip__r b {
  margin-left: auto;
  font-family: var(--font-mono);
  font-weight: 500;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.tc-tip__x {
  margin-top: 5px;
  padding-top: 5px;
  border-top: 1px solid var(--line);
  font-size: 10.5px;
  color: var(--text-3);
}
</style>
