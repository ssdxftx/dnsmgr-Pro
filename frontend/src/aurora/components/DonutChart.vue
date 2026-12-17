<template>
  <div class="dc" :style="{ width: size + 'px', height: size + 'px' }">
    <svg :viewBox="`0 0 ${size} ${size}`" class="dc-svg" @pointerleave="hover = -1">
      <circle :cx="c" :cy="c" :r="r" class="dc-track" :stroke-width="ring" />
      <circle
        v-for="(s, i) in arcs"
        :key="i"
        :cx="c"
        :cy="c"
        :r="r"
        fill="none"
        :stroke="s.color"
        :stroke-width="hover === i ? ring + 5 : ring"
        :stroke-dasharray="`${s.len} ${circ}`"
        :stroke-dashoffset="-s.start"
        stroke-linecap="butt"
        class="dc-seg"
        :class="{ dim: hover >= 0 && hover !== i }"
        :style="{ transitionDelay: `${i * 70}ms` }"
        @pointerenter="hover = i"
      />
    </svg>
    <div class="dc-center">
      <div class="n tnum">{{ hover >= 0 ? arcs[hover]?.pct : centerValue }}</div>
      <div class="l">{{ hover >= 0 ? arcs[hover]?.short : centerLabel }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

const props = withDefaults(
  defineProps<{
    items: { label: string; short?: string; value: number; color: string }[];
    size?: number;
    ring?: number;
    centerLabel?: string;
    centerValue?: string;
  }>(),
  { size: 156, ring: 14, centerLabel: '总量', centerValue: '—' },
);

const hover = ref(-1);
const ready = ref(false);
onMounted(() => requestAnimationFrame(() => (ready.value = true)));

const c = computed(() => props.size / 2);
const r = computed(() => props.size / 2 - props.ring / 2 - 5);
const circ = computed(() => 2 * Math.PI * r.value);
const total = computed(() => props.items.reduce((a, b) => a + b.value, 0) || 1);

const arcs = computed(() => {
  const gap = 1.6;
  let start = 0;
  return props.items.map((it) => {
    const full = (it.value / total.value) * circ.value;
    const len = ready.value ? Math.max(0, full - gap) : 0;
    const arc = {
      color: it.color,
      start,
      len,
      pct: `${((it.value / total.value) * 100).toFixed(1)}%`,
      short: it.short || it.label,
    };
    start += full;
    return arc;
  });
});
</script>

<style scoped>
.dc {
  position: relative;
  flex: 0 0 auto;
}
.dc-svg {
  display: block;
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}
.dc-track {
  fill: none;
  stroke: color-mix(in srgb, var(--text) 6%, transparent);
}
.dc-seg {
  transition: stroke-width 0.18s var(--ease), opacity 0.18s var(--ease), stroke-dasharray 0.7s var(--ease);
  cursor: default;
}
.dc-seg.dim {
  opacity: 0.42;
}
.dc-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  text-align: center;
  padding: 0 22%;
}
.dc-center .n {
  font-family: var(--font-display);
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.1;
}
.dc-center .l {
  font-size: 10px;
  color: var(--text-4);
  margin-top: 3px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
</style>
