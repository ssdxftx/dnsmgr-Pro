<template>
  <AppModal
    title="调整执行时间"
    :subtitle="`已选 ${tasks.length} 个任务，只改时间，域名与其它参数保持不动`"
    :icon="TimeOutline"
    size="md"
    :busy="busy"
    :mask-closable="!busy"
    @close="close"
  >
    <div class="bt-list">
      <div v-for="g in groups" :key="g.key" class="bt-group" :class="{ on: ready(g), bad: !!errOf(g) }">
        <div class="bt-info">
          <div class="bt-head">
            <i :style="{ background: KIND_META[g.kind].tone }" />
            <b>{{ g.label }}</b>
            <em>{{ g.items.length }}</em>
          </div>
          <div class="bt-now" :title="g.nowAll">
            当前 <span class="mono">{{ g.now }}</span>
          </div>
        </div>

        <div class="bt-ctl">
          <span class="bt-arrow" aria-hidden="true">→</span>
          <input
            v-if="g.form === 'daily' || g.form === 'cycle'"
            class="bt-in mono"
            type="text"
            inputmode="numeric"
            maxlength="5"
            placeholder="HH:mm"
            :value="values[g.key] || ''"
            :disabled="busy"
            @input="values[g.key] = normalizeTime(($event.target as HTMLInputElement).value)"
          />
          <template v-else-if="g.form === 'interval'">
            <input
              class="bt-in mono"
              type="number"
              min="5"
              max="10080"
              step="5"
              placeholder="60"
              :value="values[g.key] || ''"
              :disabled="busy"
              @input="values[g.key] = ($event.target as HTMLInputElement).value"
            />
            <span class="bt-unit">分钟</span>
          </template>
          <input
            v-else
            class="bt-in mono"
            type="datetime-local"
            :value="values[g.key] || ''"
            :disabled="busy"
            @input="values[g.key] = ($event.target as HTMLInputElement).value"
          />
        </div>

        <p v-if="errOf(g)" class="bt-err">{{ errOf(g) }}</p>
        <p v-else class="bt-hint">{{ hintOf(g) }}</p>
      </div>

      <div v-if="skipped.length" class="bt-skip">
        <InformationCircleOutline />
        <span>{{ skipped.length }} 个任务没有固定时刻（{{ skippedText }}），本次不调整</span>
      </div>
    </div>

    <template #foot>
      <span class="left">{{ footHint }}</span>
      <AButton :disabled="busy" @click="close">取消</AButton>
      <AButton variant="primary" :loading="busy" :disabled="!count" @click="apply">
        {{ count ? `调整 ${count} 个` : '调整时间' }}
      </AButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { InformationCircleOutline, TimeOutline } from '@vicons/ionicons5';
import AppModal from './AppModal.vue';
import AButton from './AButton.vue';
import { api } from '../../api';
import { isTime, normalizeTime } from '../form';
import { bodyFor, emptyCtx, endpointFor, initModel, loadFormCtx, type FormCtx } from '../taskForm';
import { KIND_META, KIND_ORDER, scheduleFormOf, type ScheduleForm, type TaskKind, type TaskVM } from '../tasks';

const props = defineProps<{ tasks: TaskVM[] }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'saved', r: { ok: number; failed: number; fails: string[] }): void;
}>();

interface Slot {
  key: string;
  kind: TaskKind;
  form: SlotForm;
  label: string;
  items: TaskVM[];
  now: string;
  nowAll: string;
}

type SlotForm = ScheduleForm;

const FORM_LABEL: Record<SlotForm, string> = {
  daily: '每天定点',
  interval: '按间隔',
  cycle: '周期执行',
  once: '单次执行',
};

const formOf = scheduleFormOf;

function nowText(t: TaskVM, form: SlotForm): string {
  if (form === 'interval') return `每 ${Number(t.raw?.interval_min) || 60} 分钟`;
  if (form === 'daily') return String(t.raw?.run_time || '—');
  return String(t.raw?.switchtime || '—');
}

const groups = computed<Slot[]>(() => {
  const map = new Map<string, Slot>();
  for (const t of props.tasks) {
    const form = formOf(t);
    if (!form) continue;
    const key = `${t.kind}-${form}`;
    let g = map.get(key);
    if (!g) {
      g = { key, kind: t.kind, form, label: `${KIND_META[t.kind].label} · ${FORM_LABEL[form]}`, items: [], now: '', nowAll: '' };
      map.set(key, g);
    }
    g.items.push(t);
  }
  const list = [...map.values()].sort((a, b) => {
    const byKind = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
    return byKind || a.form.localeCompare(b.form);
  });
  for (const g of list) {
    const vals = [...new Set(g.items.map((t) => nowText(t, g.form)))];
    g.nowAll = vals.join(' / ');
    // 两种以内全列出来，用户才知道改完会覆盖掉哪几个时刻
    g.now = vals.length <= 2 ? vals.join(' / ') : `${vals.slice(0, 2).join(' / ')} 等 ${vals.length} 种`;
  }
  return list;
});

const skipped = computed(() => props.tasks.filter((t) => !formOf(t)));
const skippedText = computed(() => {
  const kinds = [...new Set(skipped.value.map((t) => KIND_META[t.kind].label))];
  return kinds.join('、');
});

const values = reactive<Record<string, string>>({});

function errOf(g: Slot): string {
  const v = String(values[g.key] || '').trim();
  if (!v) return '';
  if (g.form === 'daily' || g.form === 'cycle') return isTime(v) ? '' : '格式应为 HH:mm';
  if (g.form === 'interval') {
    const n = Number(v);
    if (!Number.isFinite(n)) return '填写分钟数';
    if (n < 5) return '间隔不能小于 5 分钟';
    if (n > 10080) return '间隔最多 7 天（10080 分钟）';
    return '';
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return '选一个完整的时间';
  if (new Date(v).getTime() <= Date.now()) return '单次执行必须晚于当前时间';
  return '';
}

function ready(g: Slot): boolean {
  return !!String(values[g.key] || '').trim() && !errOf(g);
}

function hintOf(g: Slot): string {
  if (g.form === 'cycle') {
    const cycles = [...new Set(g.items.map((t) => Number(t.raw?.cycle) || 0))];
    if (cycles.length > 1) return '组内周期不同（每天 / 每周 / 每月），改完仍各按原周期运行';
    const one = cycles[0] === 1 ? '每周' : cycles[0] === 2 ? '每月' : '每天';
    return `组内都是${one}执行，只改时刻，日期不变`;
  }
  if (g.form === 'daily') return '改成这个时刻后，按每天运行';
  if (g.form === 'interval') return '按间隔运行，5 分钟到 7 天';
  return '只对单次任务生效，改完按新时间等一次';
}

const readyGroups = computed(() => groups.value.filter(ready));
const count = computed(() => readyGroups.value.reduce((n, g) => n + g.items.length, 0));

const footHint = computed(() => {
  if (busy.value) return `正在保存 ${done.value}/${total.value}`;
  if (count.value) return `将调整 ${count.value} 个任务`;
  if (groups.value.some((g) => errOf(g))) return '请先修正上方标红的时间项';
  return '填一个时间即可开始';
});

const busy = ref(false);
const done = ref(0);
const total = ref(0);

let domainsCache: FormCtx['domains'] | null = null;

/** 除预热外，其它类型只用到域名列表；预热要详情拿 urls，不能共用缓存 */
async function ctxFor(t: TaskVM): Promise<FormCtx> {
  if (t.kind === 'preheat') return loadFormCtx(t, 'preheat');
  if (!domainsCache) {
    const c = await loadFormCtx(t, t.kind);
    domainsCache = c.domains;
    return c;
  }
  return { ...emptyCtx(), domains: domainsCache };
}

async function saveOne(t: TaskVM, form: SlotForm, val: string) {
  const ctx = await ctxFor(t);
  const m = initModel(t.kind, t, ctx);
  if (form === 'daily') {
    m.cycle = 'daily';
    m.run_time = val;
  } else if (form === 'interval') {
    m.cycle = 'interval';
    m.interval_min = Number(val);
  } else if (form === 'cycle') {
    m.time = val;
  } else {
    m.onceAt = val;
  }
  const ep = endpointFor(t.kind, t.id);
  const res = await api<any>(ep.method, ep.url, bodyFor(t.kind, m, t));
  if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
}

async function apply() {
  if (busy.value) return;
  const jobs = readyGroups.value.map((g) => ({ g, val: String(values[g.key]).trim() }));
  if (!jobs.length) return;
  busy.value = true;
  done.value = 0;
  total.value = count.value;
  let ok = 0;
  const fails: string[] = [];
  for (const { g, val } of jobs) {
    for (const t of g.items) {
      try {
        await saveOne(t, g.form, val);
        ok += 1;
      } catch {
        fails.push(t.title);
      }
      done.value += 1;
    }
  }
  busy.value = false;
  emit('saved', { ok, failed: fails.length, fails });
}

function close() {
  if (!busy.value) emit('close');
}
</script>

<style scoped>
.bt-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bt-group {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px 14px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-2);
  transition: border-color 0.15s, background 0.15s;
}

.bt-group.on {
  border-color: color-mix(in srgb, var(--accent) 36%, var(--line));
  background: color-mix(in srgb, var(--accent) 5%, var(--surface-2));
}

.bt-group.bad {
  border-color: color-mix(in srgb, var(--danger) 40%, var(--line));
}

.bt-info {
  min-width: 0;
}

.bt-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.bt-head i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
}

.bt-head b {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bt-head em {
  flex: 0 0 auto;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 1px 5px;
  border-radius: 5px;
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}

.bt-now {
  margin-top: 3px;
  font-size: 10.5px;
  color: var(--text-4);
}

.bt-now .mono {
  color: var(--text-2);
}

.bt-ctl {
  display: flex;
  align-items: center;
  gap: 6px;
}

.bt-arrow {
  font-size: 11px;
  color: var(--text-4);
  flex: 0 0 auto;
}

.bt-in {
  width: 96px;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12.5px;
  text-align: center;
}

.bt-in[type='number'] {
  text-align: left;
}

/* 数字框的上下箭头会把值挤到一边，这里不需要它 */
.bt-in[type='number']::-webkit-inner-spin-button,
.bt-in[type='number']::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.bt-in[type='datetime-local'] {
  width: 192px;
  text-align: left;
}

.bt-in::placeholder {
  color: var(--text-4);
}

.bt-in:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 13%, transparent);
}

.bt-unit {
  font-size: 10.5px;
  color: var(--text-4);
}

.bt-hint,
.bt-err {
  grid-column: 1 / -1;
  font-size: 10.5px;
  line-height: 1.4;
}

.bt-hint {
  color: var(--text-4);
}

.bt-err {
  color: var(--danger);
}

.bt-skip {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px dashed var(--line-2);
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-3);
}

.bt-skip svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--text-4);
}

@container (max-width: 640px) {
  .bt-group {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 10px 11px;
  }
  .bt-ctl {
    width: 100%;
  }
  .bt-arrow {
    display: none;
  }
  .bt-in {
    flex: 1;
    width: 100%;
  }
  .bt-in[type='datetime-local'] {
    width: 100%;
  }
}
</style>
