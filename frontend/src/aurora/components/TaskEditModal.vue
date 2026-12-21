<template>
  <AppModal
    :title="task ? `编辑${META.label}任务` : cloneFrom ? `克隆${META.label}任务` : `新建${META.label}任务`"
    :subtitle="subtitle"
    :icon="icon"
    size="lg"
    :busy="saving"
    @close="close"
  >
    <div v-if="loading" class="te-form te-form--mirror" aria-busy="true" aria-label="正在加载任务参数">
      <div v-for="i in 5" :key="i" class="te-m-row">
        <span class="sk-b te-m-label" />
        <span class="sk-b te-m-ctl" :class="{ short: i === 2 || i === 4 }" />
      </div>
    </div>

    <div v-else-if="loadError" class="te-error">
      <p>{{ loadError }}</p>
      <AButton size="sm" :loading="loading" :disabled="loading" @click="load">重试</AButton>
    </div>

    <template v-else>
      <SchemaForm :schema="schema" :model="model" :errors="errors" />

      <p v-if="saveError" class="te-save-error">{{ saveError }}</p>
      <p v-else class="te-note">{{ note }}</p>
    </template>

    <template #foot>
      <AButton :disabled="saving" @click="close">取消</AButton>
      <AButton variant="primary" :loading="saving" :disabled="loading" @click="submit">
        {{ task ? '保存修改' : cloneFrom ? '创建副本' : '创建任务' }}
      </AButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { Component } from 'vue';
import {
  CloudUploadOutline,
  ConstructOutline,
  FlashOutline,
  GitCompareOutline,
  PulseOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { KIND_META, type TaskKind, type TaskVM } from '../tasks';
import {
  bodyFor,
  endpointFor,
  initModel,
  loadFormCtx,
  loadRecords,
  schemaFor,
  validateForm,
  type FormCtx,
} from '../taskForm';
import AppModal from './AppModal.vue';
import AButton from './AButton.vue';
import SchemaForm from './SchemaForm.vue';

const props = defineProps<{
  kind: TaskKind;
  task?: TaskVM | null;
  /** 克隆源：表单按它预填，但保存走 POST 新建 */
  cloneFrom?: TaskVM | null;
  /** 从其他页面带过来的初值，例如域名工作台的 did */
  prefill?: Record<string, any>;
}>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved'): void }>();


const ICONS: Record<TaskKind, Component> = {
  switch: GitCompareOutline,
  optimize: ConstructOutline,
  check: PulseOutline,
  deploy: CloudUploadOutline,
  preheat: FlashOutline,
};

/** 编辑用 task，克隆用 cloneFrom，新建两者都为空 */
const source = computed(() => props.task || props.cloneFrom || null);
const META = computed(() => KIND_META[props.kind]);
const icon = computed(() => ICONS[props.kind]);

const NOTES: Record<TaskKind, string> = {
  switch: '周期任务以当前时刻为相位推算下次执行；单次任务执行后自动失效。',
  optimize: '数据采集与写入由系统按全局周期执行，此处仅调整写入目标与记录数量。',
  check: '检测结果与异常数量会同步到任务中心；邮箱留空时走系统默认通知。',
  deploy: '部署在证书签发或续期后自动触发，密码类字段显示为掩码，留空即保持原值。',
  preheat: '刷新与预热都按链接逐条提交，失败条目会在运行记录里单独列出。',
};

const loading = ref(true);
const loadError = ref('');
const saving = ref(false);
const saveError = ref('');
const ctx = reactive<FormCtx>({ domains: [], records: [], orders: [], accounts: [], providers: {} });
const model = reactive<Record<string, any>>({});
const errors = reactive<Record<string, string>>({});

const schema = computed(() => schemaFor(props.kind, model, ctx));

const subtitle = computed(() => {
  if (props.task) return `${KIND_META[props.kind].label} · #${props.task.id}`;
  if (props.cloneFrom) return '已带出原任务参数，保存后生成新任务；支持启停的类型会先保持暂停';
  return '参数与旧版一致，保存后立即生效';
});

const note = computed(() => NOTES[props.kind]);

/** 用加载到的上下文覆盖 reactive 容器，保持引用不变 */
function applyCtx(next: FormCtx) {
  ctx.domains = next.domains;
  ctx.records = next.records;
  ctx.orders = next.orders;
  ctx.accounts = next.accounts;
  ctx.providers = next.providers;
  ctx.preheat = next.preheat;
  ctx.deploy = next.deploy;
}

function resetModel(data: Record<string, any>) {
  for (const k of Object.keys(model)) delete model[k];
  Object.assign(model, data, props.prefill || {});
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const next = await loadFormCtx(source.value, props.kind);
    applyCtx(next);
    // 定时切换：先用已有记录信息填一条占位选项，避免编辑时下拉为空
    if (props.kind === 'switch' && source.value) {
      const raw = source.value.raw || {};
      let info: any = {};
      try {
        info = JSON.parse(raw.recordinfo || '{}');
      } catch {
        info = {};
      }
      if (raw.recordid) {
        next.records = [
          {
            label: `${info.Value || raw.value || '当前记录'}${info.Line ? ` · ${info.Line}` : ''}`,
            value: raw.recordid,
            record: info,
          },
        ];
      }
    }
    if (props.kind === 'switch') {
      const m = initModel(props.kind, source.value, next);
      resetModel(m);
      if (m.did && m.rr) {
        const list = await loadRecords(m.did, m.rr);
        if (list.length) {
          // 合并：保证当前选中的记录一定在列表里
          const exists = list.some((r) => String(r.value) === String(m.recordid));
          ctx.records = exists ? list : [...next.records, ...list];
        }
      }
    } else {
      resetModel(initModel(props.kind, source.value, next));
    }
    // 克隆：名字加后缀、默认暂停，避免两个任务同时跑
    if (props.cloneFrom) {
      if (typeof model.name === 'string' && model.name) model.name = `${model.name} 副本`;
      if ('active' in model) model.active = false;
    }
  } catch (e: any) {
    loadError.value = e?.message || '任务参数加载失败';
  } finally {
    loading.value = false;
  }
}

/* 定时切换：域名或主机记录变化后重新拉记录 */
let recordTimer: number | undefined;
let recordSeq = 0;
watch(
  () => [model.did, model.rr] as const,
  ([did, rr]) => {
    if (props.kind !== 'switch' || loading.value) return;
    if (recordTimer) window.clearTimeout(recordTimer);
    recordTimer = window.setTimeout(async () => {
      const seq = ++recordSeq;
      const list = await loadRecords(did, String(rr || ''));
      if (seq !== recordSeq) return;
      ctx.records = list;
      if (model.recordid && !list.some((r) => String(r.value) === String(model.recordid))) model.recordid = '';
    }, 320);
  },
);

/* 部署：切换账户后按新部署商重建字段，保留同名项 */
watch(
  () => model.aid,
  (aid) => {
    if (props.kind !== 'deploy' || loading.value) return;
    const acc = ctx.accounts.find((a) => String(a.value) === String(aid));
    const inputs = acc ? ctx.providers[acc.type]?.taskinputs || {} : {};
    const next: Record<string, any> = {};
    for (const [key, f] of Object.entries<any>(inputs)) {
      const prev = model.cfg?.[key];
      next[key] = prev !== undefined && prev !== '' ? prev : f?.value !== undefined ? String(f.value) : '';
    }
    model.cfg = next;
  },
);

function clearErrors() {
  for (const k of Object.keys(errors)) delete errors[k];
}

async function submit() {
  if (saving.value) return;
  clearErrors();
  saveError.value = '';
  const found = validateForm(props.kind, model, ctx);
  if (Object.keys(found).length) {
    Object.assign(errors, found);
    toast.warn('还有必填项未完成');
    return;
  }

  saving.value = true;
  try {
    const ep = endpointFor(props.kind, props.task?.id);
    const res = await api<any>(ep.method, ep.url, bodyFor(props.kind, model, props.task || null));
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    toast.ok(props.task ? '参数已保存' : '任务已创建');
    emit('saved');
    emit('close');
  } catch (e: any) {
    saveError.value = e?.message || '保存失败，请稍后重试';
  } finally {
    saving.value = false;
  }
}

function close() {
  if (saving.value) return;
  emit('close');
}

onMounted(load);
</script>

<style scoped>
/* 首次加载镜像骨架：与 SchemaForm 的「字段标签 + 输入控件」上下结构一致 */
.te-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 2px 0 6px;
}
.te-m-row {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.te-m-label {
  display: block;
  width: 86px;
  height: 10px;
}
.te-m-ctl {
  display: block;
  width: 100%;
  height: 34px;
  border-radius: 9px;
}
.te-m-ctl.short {
  width: 64%;
}

.te-error {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger) 7%, transparent);
}
.te-error p {
  margin: 0;
  flex: 1;
  font-size: 12px;
  color: var(--text-2);
}

.te-note {
  margin: 14px 0 0;
  padding-top: 11px;
  border-top: 1px dashed var(--line);
  font-size: 10.5px;
  line-height: 1.65;
  color: var(--text-4);
}

.te-save-error {
  margin: 12px 0 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  color: var(--danger);
  font-size: 11.5px;
}
</style>
