<template>
  <div ref="root" class="rp-pick" :data-floating-menu="open ? '' : undefined">
    <button
      type="button"
      class="rp-pick-trigger"
      :class="{ open }"
      :disabled="disabled"
      :aria-expanded="open"
      aria-haspopup="listbox"
      @click="toggle"
    >
      <span class="rp-pick-cur" :class="{ empty: !current }">{{ current ? current.label : placeholder || '请选择' }}</span>
      <span v-if="current?.tag" class="rp-pick-tag">{{ current.tag }}</span>
      <ChevronDownOutline class="rp-pick-arrow" />
    </button>
    <Teleport :to="teleportTo">
      <div v-if="open" ref="panelRef" class="rp-pick-panel" data-floating-menu :style="panelStyle" role="listbox">
        <div v-if="searchable" class="rp-pick-search">
          <input v-model="kw" class="rp-input" placeholder="搜索" @keydown.esc.stop="open = false" />
        </div>
        <div class="rp-pick-list">
          <template v-for="g in sections" :key="g.key">
            <div v-if="g.label" class="rp-pick-group">{{ g.label }}</div>
            <button
              v-for="opt in g.options"
              :key="opt.value"
              type="button"
              role="option"
              class="rp-pick-opt"
              :class="{ on: opt.value === modelValue }"
              :aria-selected="opt.value === modelValue"
              @click="pick(opt.value)"
            >
              <span class="rp-pick-opt__head">
                <span class="rp-pick-opt__title">{{ opt.label }}</span>
                <span v-if="opt.tag && !opt.group" class="rp-pick-opt__tag">{{ opt.tag }}</span>
              </span>
              <span v-if="opt.desc" class="rp-pick-opt__desc">{{ opt.desc }}</span>
              <code v-if="showCode" class="rp-pick-opt__code">{{ opt.value }}</code>
            </button>
          </template>
          <div v-if="!total" class="rp-pick-empty">没有匹配项</div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
/**
 * 卡片下拉选择器：官方控制台里「匹配类型 / 运算符 / 操作」都是带说明的选项卡片，
 * 这里用固定定位弹层承载，避免被弹窗滚动容器裁切；支持搜索与分组。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ChevronDownOutline } from '@vicons/ionicons5';

export interface PickCardOption {
  value: string;
  label: string;
  desc?: string;
  tag?: string;
  group?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    options: PickCardOption[];
    placeholder?: string;
    disabled?: boolean;
    searchable?: boolean;
    showCode?: boolean;
  }>(),
  { placeholder: '', disabled: false, searchable: false, showCode: false },
);
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();

const root = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const open = ref(false);
const kw = ref('');
const panelStyle = ref<Record<string, string>>({});
const teleportTo = ref<string | HTMLElement>('body');

const current = computed(() => props.options.find((o) => o.value === props.modelValue));
const filtered = computed(() => {
  const k = kw.value.trim().toLowerCase();
  if (!k) return props.options;
  return props.options.filter((o) =>
    [o.value, o.label, o.desc || '', o.tag || ''].join(' ').toLowerCase().includes(k),
  );
});
const sections = computed(() => {
  const groups: { key: string; label: string; options: PickCardOption[] }[] = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  for (const o of filtered.value) {
    const key = o.group || '__';
    let g = byKey.get(key);
    if (!g) {
      g = { key, label: o.group || '', options: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.options.push(o);
  }
  return groups;
});
const total = computed(() => sections.value.reduce((n, g) => n + g.options.length, 0));

function updatePos() {
  const r = root.value?.getBoundingClientRect();
  if (!r) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const width = Math.min(Math.max(r.width, 240), Math.max(220, vw - margin * 2), 420);
  let left = r.left;
  left = Math.min(Math.max(left, margin), Math.max(margin, vw - width - margin));
  const below = vh - r.bottom - 6 - margin;
  const above = r.top - 6 - margin;
  // 浮层高度上限：长列表不再一路顶到视口边缘，内部滚动即可
  const cap = Math.min(440, Math.max(220, Math.round(vh * 0.52)));
  const wantBelow = below >= 200 || below >= above;
  if (wantBelow) {
    panelStyle.value = {
      left: `${Math.round(left)}px`,
      top: `${Math.round(r.bottom + 6)}px`,
      width: `${Math.round(width)}px`,
      maxHeight: `${Math.max(140, Math.min(Math.floor(below), cap))}px`,
    };
  } else {
    panelStyle.value = {
      left: `${Math.round(left)}px`,
      bottom: `${Math.round(vh - r.top + 6)}px`,
      width: `${Math.round(width)}px`,
      maxHeight: `${Math.max(140, Math.min(Math.floor(above), cap))}px`,
    };
  }
}

function onDocDown(e: MouseEvent) {
  if (!open.value) return;
  const t = e.target as Node;
  if (root.value?.contains(t) || panelRef.value?.contains(t)) return;
  open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (!open.value || e.key !== 'Escape') return;
  // 只收起下拉：阻止冒泡到 AppModal 的 sheet 处理器，避免顺带关掉整个编辑弹窗
  e.preventDefault();
  e.stopImmediatePropagation();
  e.stopPropagation();
  open.value = false;
}
function onViewport() {
  if (open.value) updatePos();
}

watch(open, (v) => {
  if (!v) return;
  kw.value = '';
  nextTick(() => {
    updatePos();
    nextTick(updatePos);
  });
});

function toggle() {
  if (props.disabled) return;
  open.value = !open.value;
}
function pick(v: string) {
  emit('update:modelValue', v);
  open.value = false;
}

onMounted(() => {
  const el = document.querySelector<HTMLElement>('.aurora-root');
  if (el) teleportTo.value = el;
  document.addEventListener('mousedown', onDocDown);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onViewport);
  window.addEventListener('scroll', onViewport, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocDown);
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', onViewport);
  window.removeEventListener('scroll', onViewport, true);
});
</script>
