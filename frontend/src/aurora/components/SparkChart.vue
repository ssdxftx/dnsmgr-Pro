<template>
  <div class="sc" :style="{ height: height + 'px' }">
    <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="sc-svg">
      <defs>
        <linearGradient :id="gid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" :stop-color="stroke" stop-opacity="0.32" />
          <stop offset="70%" :stop-color="stroke" stop-opacity="0.05" />
          <stop offset="100%" :stop-color="stroke" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path v-if="area" :d="areaPath" :fill="`url(#${gid})`" />
      <path :d="linePath" fill="none" :stroke="stroke" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
    </svg>
    <span v-if="showLast && coords.length" class="sc-dot" :style="{ top: lastY, background: stroke, boxShadow: `0 0 0 4px ${glow}` }" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    points: number[];
    height?: number;
    stroke?: string;
    area?: boolean;
    showLast?: boolean;
    minPad?: number;
  }>(),
  { height: 56, stroke: 'var(--accent)', area: true, showLast: true, minPad: 0.18 },
);

const W = 600;
const H = 100;
const gid = `sg-${Math.random().toString(36).slice(2, 8)}`;
const glow = computed(() => `color-mix(in srgb, ${props.stroke} 18%, transparent)`);

const coords = computed(() => {
  const arr = (props.points || []).map((n) => Number(n) || 0);
  if (!arr.length) return [] as { x: number; y: number }[];
  const max = Math.max(...arr);
  const min = Math.min(...arr);
  const span = max - min || max || 1;
  const pad = H * (props.minPad || 0.18);
  const usable = H - pad * 2;
  return arr.map((v, i) => ({
    x: arr.length === 1 ? W / 2 : (i / (arr.length - 1)) * W,
    y: pad + (1 - (v - min) / span) * usable,
  }));
});

const lastY = computed(() => {
  const c = coords.value;
  if (!c.length) return '50%';
  return `${(c[c.length - 1].y / H) * 100}%`;
});

const linePath = computed(() => {  const c = coords.value;
  if (!c.length) return `M0 ${H / 2} L${W} ${H / 2}`;
  if (c.length === 1) return `M0 ${c[0].y} L${W} ${c[0].y}`;
  let d = `M${c[0].x.toFixed(1)} ${c[0].y.toFixed(1)}`;
  for (let i = 1; i < c.length; i++) {
    const prev = c[i - 1];
    const cur = c[i];
    const cx = (prev.x + cur.x) / 2;
    d += ` C${cx.toFixed(1)} ${prev.y.toFixed(1)} ${cx.toFixed(1)} ${cur.y.toFixed(1)} ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
  }
  return d;
});

const areaPath = computed(() => {
  const c = coords.value;
  if (!c.length) return `M0 ${H} L${W} ${H} L${W} ${H} Z`;
  return `${linePath.value} L${W} ${H} L0 ${H} Z`;
});
</script>

<style scoped>
.sc {
  position: relative;
  width: 100%;
  overflow: hidden;
}
.sc-svg {
  display: block;
  width: 100%;
  height: 100%;
}
.sc-dot {
  position: absolute;
  right: 1px;
  top: 50%;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  transform: translate(0, -50%);
}
</style>
