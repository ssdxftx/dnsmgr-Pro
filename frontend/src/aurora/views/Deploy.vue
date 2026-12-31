<template>
  <section class="view is-active" data-view="deploy">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />资产 / 部署任务</div>
        <h1>部署任务</h1>
        <p>
          证书签发只是拿到文件，真正生效要推到面板、CDN 或对象存储上。
          每条任务绑定一个部署账户与一张证书订单——续签之后，启用的任务会自动再推一遍。
        </p>
      </div>
      <div class="page-actions">
        <AButton @click="router.push('/v2/deploy-accounts')"><KeyOutline />部署账户</AButton>
        <AButton :loading="loading" :disabled="loading" @click="load(true)">
          <RefreshOutline />{{ loading && loadedOnce ? '同步中…' : '同步状态' }}
        </AButton>
        <AButton variant="primary" :disabled="firstLoading || loadFailed" @click="openEdit(null)">
          <AddOutline />新建任务
        </AButton>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载部署任务统计">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b dp-m-kl" /></div>
        <div class="v tnum"><span class="sk-b dp-m-kv" /></div>
        <div class="d"><span class="sk-b dp-m-kd" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi accent">
        <div class="l"><CloudUploadOutline />部署任务</div>
        <div class="v tnum">{{ total }}<small> 个</small></div>
        <div class="d">{{ activeCount }} 个启用<span class="wide-only">，{{ pausedCount }} 个暂停</span></div>
      </div>
      <div class="kpi">
        <div class="l"><ShieldCheckmarkOutline />已部署</div>
        <div class="v tnum">{{ deployedCount }}<small> 个</small></div>
        <div class="d">覆盖 {{ coveredCerts }} 张证书</div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': pendingCount > 0 }">
        <div class="l"><TimeOutline />待部署</div>
        <div class="v tnum">{{ pendingCount }}<small> 个</small></div>
        <div class="d">证书已签发，还没成功推送过</div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': failedCount > 0 }">
        <div class="l"><AlertCircleOutline />部署失败</div>
        <div class="v tnum">{{ failedCount }}<small> 个</small></div>
        <div class="d">最近部署 {{ ago(stats?.last_time) }}</div>
      </div>
    </div>

    <template v-if="firstLoading">
      <div class="dp-grid" aria-busy="true" aria-label="正在加载部署任务">
        <div class="dp-main">
          <div class="card dp-card">
            <div class="card-head">
              <h3>任务</h3>
              <span class="sub">正在读取部署任务、账户与证书订单</span>
              <div class="right"><span class="sk-b dp-m-sum" /></div>
            </div>
            <div class="dp-head">
              <span>任务 / 证书</span><span>部署账户</span><span>上次部署</span><span>状态</span><span />
            </div>
            <div class="dp-list">
              <div v-for="n in 5" :key="n" class="dp-row dp-row--mirror">
                <div class="dp-task">
                  <div class="dp-tname"><span class="sk-b dp-m-tname" /></div>
                  <span class="sk-b dp-m-tdom" />
                  <div class="dp-certline">
                    <span class="sk-b dp-m-tcert" /><span class="sk-b dp-m-tcert sm" />
                  </div>
                </div>
                <div class="dp-target"><span class="sk-b dp-m-ttarget" /></div>
                <div class="dp-last"><span class="sk-b dp-m-tlast" /></div>
                <div class="dp-state"><span class="sk-b dp-m-tstate" /></div>
                <div class="dp-ops">
                  <span class="sk-b dp-m-top" /><span class="sk-b dp-m-top sm" />
                  <span class="sk-b dp-m-top sm" /><span class="sk-b dp-m-top xs" />
                </div>
              </div>
            </div>
          </div>
        </div>
        <aside class="dp-side">
          <div class="card dp-sidecard">
            <div class="card-head"><h3>失败任务</h3><span class="sub">正在读取失败任务</span></div>
            <div class="dp-fails">
              <div v-for="n in 2" :key="n" class="dp-fail dp-fail--mirror">
                <span class="sk-b dp-m-fname" />
                <span class="sk-b dp-m-fmsg" />
              </div>
            </div>
          </div>
          <div class="card dp-sidecard">
            <div class="card-head"><h3>怎么工作的</h3></div>
            <span class="sk-b dp-m-fact" />
            <span class="sk-b dp-m-fact" />
            <span class="sk-b dp-m-fact short" />
          </div>
        </aside>
      </div>
    </template>

    <div v-else-if="loadFailed" class="card empty-state dp-loaderr">
      <CloudUploadOutline />
      <b>部署任务加载失败</b>
      <span>没有取到部署任务、部署账户或证书订单；此时不显示空的任务列表，请检查服务后重试。</span>
      <AButton variant="primary" size="sm" style="margin-top: 10px" :loading="loading" :disabled="loading" @click="load(true)">
        <RefreshOutline />重新加载
      </AButton>
    </div>

    <template v-else>
    <div class="dp-grid">
      <div class="dp-main">
        <div class="card dp-card">
          <div class="card-head">
            <h3>任务</h3>
            <span class="sub">点行展开错误与最近日志</span>
            <div class="right">
              <span class="dp-sum">{{ tasks.length }} 条</span>
            </div>
          </div>
          <div v-if="tasksTruncated" class="dp-morehint">
            共 {{ total }} 个部署任务，当前只加载了前 {{ tasks.length }} 个，请先处理已显示的任务或按上方筛选缩小范围。
          </div>

          <div class="dp-head">
            <span>任务 / 证书</span>
            <span>部署账户</span>
            <span>上次部署</span>
            <span>状态</span>
            <span />
          </div>

          <div class="dp-list">
            <div
              v-for="t in tasks"
              :key="t.id"
              class="dp-row"
              :class="[stateOf(t), { open: expanded.includes(t.id), paused: !Number(t.active) }]"
            >
              <div v-row class="dp-task" @click="expand(t.id)">
                <div class="dp-tname">
                  <b>{{ t.typename || t.type || '未知类型' }}</b>
                  <i v-if="t.remark" class="dp-remark">{{ t.remark }}</i>
                </div>
                <div class="dp-tdom">{{ t.domains?.length ? t.domains.join(' · ') : `证书 #${t.oid}（域名不可见）` }}</div>
                <div class="dp-certline">
                  <span class="mono">任务 #{{ t.id }}</span>
                  <span class="mono">证书 #{{ t.oid }}</span>
                </div>
              </div>

              <div class="dp-target">
                <i class="chip info">{{ t.aname || `账户 #${t.aid}` }}</i>
              </div>

              <div class="dp-last">
                <span>{{ t.lasttime ? ago(t.lasttime) : '从未部署' }}</span>
              </div>

              <div class="dp-state">
                <span class="chip" :class="STATE_META[stateOf(t)].tone"><i class="g" />{{ STATE_META[stateOf(t)].label }}</span>
                <div v-if="busyId === t.id" class="dp-prog">
                  <i><b style="width: 100%" /></i>
                  <span>正在部署…</span>
                </div>
              </div>

              <div class="dp-ops" @click.stop>
                <AButton
                  size="sm"
                  :loading="busyId === t.id"
                  :disabled="!Number(t.active) || busyId === t.id"
                  :title="!Number(t.active) ? '先启用任务' : '立即执行一次部署'"
                  @click="runTask(t)"
                >
                  <PlayOutline />{{ busyId === t.id ? '部署中' : '部署' }}
                </AButton>
                <button
                  class="icon-btn"
                  :class="{ 'is-busy': togglingId === t.id }"
                  :title="Number(t.active) ? '暂停任务' : '启用任务'"
                  :disabled="togglingId === t.id"
                  :aria-busy="togglingId === t.id ? 'true' : undefined"
                  @click="toggleActive(t)"
                >
                  <PauseOutline v-if="Number(t.active)" /><PlayOutline v-else />
                </button>
                <button class="icon-btn" title="编辑" @click="openEdit(t)"><SettingsOutline /></button>
                <button class="dp-more" :aria-expanded="expanded.includes(t.id)" @click="expand(t.id)">
                  <ChevronForwardOutline />
                </button>
              </div>

              <div v-if="expanded.includes(t.id)" class="dp-detail">
                <div v-if="t.error" class="dp-err">
                  <AlertCircleOutline />
                  <span>{{ t.error }}</span>
                  <AButton size="sm" :loading="busyId === t.id" :disabled="!Number(t.active) || busyId === t.id" @click="runTask(t)">
                    重试
                  </AButton>
                </div>

                <div class="dp-detail-grid">
                  <div><span>部署账户</span><b>{{ t.aname || `#${t.aid}` }}</b></div>
                  <div><span>账户类型</span><b>{{ t.typename || t.type || '—' }}</b></div>
                  <div><span>创建时间</span><b>{{ t.addtime || '—' }}</b></div>
                  <div><span>上次部署</span><b>{{ t.lasttime || '从未' }}</b></div>
                </div>

                <div class="dp-loghead">
                  <span>最近日志</span>
                  <button
                    class="dp-link"
                    :class="{ 'is-busy': logLoading === t.id }"
                    :disabled="logLoading === t.id"
                    :aria-busy="logLoading === t.id ? 'true' : undefined"
                    @click="refreshLog(t.id)"
                  >
                    {{ logLoading === t.id ? '读取中…' : '刷新日志' }}
                  </button>
                </div>
                <pre class="dp-log">{{ logText(t) }}</pre>

                <div class="dp-detail-foot">
                  <span>{{ STATE_META[stateOf(t)].hint }}</span>
                  <div class="dp-foot-ops">
                    <button
                      class="dp-link"
                      :class="{ 'is-busy': resettingId === t.id }"
                      :disabled="resettingId === t.id"
                      :aria-busy="resettingId === t.id ? 'true' : undefined"
                      @click="resetTask(t)"
                    >
                      {{ resettingId === t.id ? '重置中…' : '重置状态' }}
                    </button>
                    <button class="dp-link danger" :disabled="deleting" @click="pendingDelete = t">删除任务</button>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="!tasks.length" class="dp-empty">
              还没有部署任务。点右上角「新建任务」，把一张已签发的证书推送到面板或对象存储。
            </div>
          </div>
        </div>
      </div>

      <aside class="dp-side">
        <div class="card dp-sidecard">
          <div class="card-head">
            <h3>失败任务</h3>
            <span class="sub">{{ failedTasks.length }} 个</span>
          </div>
          <div v-if="failedTasks.length" class="dp-fails">
            <button v-for="t in failedTasks.slice(0, 5)" :key="t.id" class="dp-fail" @click="openFailed(t)">
              <b>{{ t.typename || t.type }} · 任务 #{{ t.id }}</b>
              <span>{{ t.error || '未返回失败原因' }}</span>
            </button>
          </div>
          <p v-else class="dp-side-note">当前没有失败的部署任务。部署失败时，系统会记录原因并在列表中标记为失败。</p>
        </div>

        <div class="card dp-sidecard">
          <div class="card-head"><h3>怎么工作的</h3></div>
          <ul class="dp-facts">
            <li>一条任务绑定一个部署账户和一张证书订单；证书续签后，启用的任务会重新推送。</li>
            <li>状态包括已部署 / 待部署 / 部署失败 / 已暂停。</li>
            <li>执行日志保存在服务端，展开任务可看最近一次输出。</li>
          </ul>
        </div>
      </aside>
    </div>
    </template>

    <!-- 新建 / 编辑 -->
    <AuroraDrawer
      v-if="editing"
      :show="true"
      size="md"
      :meta="editing.id ? `#${editing.id} · ${editing.typename}` : ''"
      :title="editing.id ? '编辑部署任务' : '新建部署任务'"
      :subtitle="editing.id ? '' : '选证书 → 选部署账户 → 填该厂商参数'"
      :tone="editing.id ? 'ok' : 'neutral'"
      @update:show="(v: boolean) => !v && closeEdit()"
      :busy="saving">
      <template #icon><CloudUploadOutline /></template>

      <div class="dp-body">
          <div class="dp-field">
            <label>部署账户<i class="req">*</i></label>
            <select v-model.number="form.aid" class="dp-input" :disabled="!accounts.length" @change="onAccChange">
              <option v-if="!accounts.length" :value="0">还没有部署账户</option>
              <option v-for="a in accounts" :key="a.id" :value="a.id">
                {{ a.name }}<template v-if="a.typename"> · {{ a.typename }}</template>
              </option>
            </select>
            <p v-if="!accounts.length" class="dp-hint">
              还没有可用的部署账户。请先到「部署账户」页添加（需要开启自动部署的证书账户类型）。
            </p>
          </div>

          <div class="dp-field">
            <label>证书订单<i class="req">*</i></label>
            <select v-model.number="form.oid" class="dp-input" @change="prefillFromOrder">
              <option :value="0" disabled>选择一张已签发的证书</option>
              <option v-for="o in issuedOrders" :key="o.id" :value="o.id">
                {{ o.domains?.[0] || '证书 #' + o.id }} · #{{ o.id }} · {{ o.expiretime || '—' }} 到期
              </option>
            </select>
            <p class="dp-hint">只列已签发的订单。绑定订单而不是文件，续签后才能自动重推。</p>
          </div>

          <div class="dp-field">
            <label>备注</label>
            <input v-model="form.remark" class="dp-input" placeholder="例如 生产集群（可选）" />
          </div>

          <div class="dp-sep"><span>{{ providerName }} 参数</span></div>

          <div v-if="providerImpl === false" class="dp-warn-box">
            <WarningOutline />服务端尚未实现该厂商的部署执行，保存后点「部署」会报错。
          </div>

          <div
            v-for="(f, key) in providerFields"
            :key="key"
            v-show="fieldVisible(String(f.show || ''), form.config)"
            class="dp-field"
          >
            <label>{{ f.name || key }}<i v-if="f.required" class="req">*</i></label>
            <div v-if="f.type === 'radio'" class="dp-radios">
              <button
                v-for="o in fieldOptions(f)"
                :key="o.value"
                type="button"
                class="dp-radio"
                :class="{ on: String(form.config[key] ?? '') === o.value }"
                @click="form.config[key] = o.value"
              >
                {{ o.label }}
              </button>
            </div>
            <select v-else-if="f.type === 'select'" v-model="form.config[key]" class="dp-input">
              <option v-for="o in fieldOptions(f)" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
            <textarea
              v-else-if="f.type === 'textarea'"
              v-model="form.config[key]"
              class="dp-input dp-textarea"
              rows="3"
              :placeholder="f.placeholder || ''"
            />
            <label v-else-if="f.type === 'checkbox'" class="dp-check">
              <input
                type="checkbox"
                :checked="!!form.config[key]"
                @change="form.config[key] = ($event.target as HTMLInputElement).checked"
              />
              <span>开启</span>
            </label>
            <input v-else v-model="form.config[key]" class="dp-input" :placeholder="f.placeholder || ''" />
            <p v-if="f.note" class="dp-hint">{{ f.note }}</p>
          </div>

          <div v-if="editErr" class="dp-err-box"><WarningOutline />{{ editErr }}</div>
      </div>

      <template #foot>
        <AButton :disabled="saving" @click="closeEdit">取消</AButton>
        <AButton variant="primary" :loading="saving" @click="saveTask">
          {{ editing.id ? '保存' : '创建任务' }}
        </AButton>
      </template>
    </AuroraDrawer>

    <ConfirmDialog
      v-if="pendingDelete"
      danger
      title="删除这个部署任务？"
      :subtitle="`${pendingDelete.typename || pendingDelete.type} · 任务 #${pendingDelete.id}`"
      :message="'删除后，这张证书续签时不会再推送到该目标；已经推送上去的证书不受影响。'"
      confirm-text="删除任务"
      :busy="deleting"
      hint="删除后无法恢复"
      @close="pendingDelete = null"
      @confirm="doDelete"
    />

  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  AlertCircleOutline,
  ChevronForwardOutline,
  CloudUploadOutline,
  KeyOutline,
  PauseOutline,
  PlayOutline,
  RefreshOutline,
  SettingsOutline,
  ShieldCheckmarkOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import AButton from '../components/AButton.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  STATE_META,
  ago,
  fieldOptions,
  fieldVisible,
  fieldsOf,
  stateOf,
  type DeployProvider,
  type DeployProviderField,
  type DeployStats,
  type DeployTask,
} from '../deploy';

const router = useRouter();

const tasks = ref<DeployTask[]>([]);
const total = ref(0);
const tasksTruncated = computed(() => total.value > tasks.value.length);
const stats = ref<DeployStats | null>(null);
const providers = ref<Record<string, DeployProvider>>({});
const accounts = ref<{ id: number; type: string; name: string; typename?: string }[]>([]);
const orders = ref<any[]>([]);
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const expanded = ref<number[]>([]);
const logs = ref<Record<number, string>>({});
const logLoading = ref<number | null>(null);
const busyId = ref<number | null>(null);
const togglingId = ref<number | null>(null);
const resettingId = ref<number | null>(null);

const editing = ref<DeployTask | null>(null);
const saving = ref(false);
const editErr = ref('');
const pendingDelete = ref<DeployTask | null>(null);
const deleting = ref(false);
const form = reactive({
  id: 0,
  aid: 0,
  oid: 0,
  type: '',
  remark: '',
  config: {} as Record<string, any>,
});

/** 成功类提示统一走全局 toast；失败与告警直接调用 appToast.error/warn */
function toast(text: string) {
  appToast.ok(text);
}

const issuedOrders = computed(() => orders.value.filter((o) => Number(o.status) === 3));

const activeCount = computed(() => stats.value?.active ?? tasks.value.filter((t) => Number(t.active)).length);
const pausedCount = computed(() => Math.max(0, total.value - activeCount.value));
const deployedCount = computed(() => stats.value?.deployed ?? tasks.value.filter((t) => Number(t.status) === 1).length);
const pendingCount = computed(() => stats.value?.pending ?? tasks.value.filter((t) => Number(t.status) === 0).length);
const failedCount = computed(() => stats.value?.failed ?? tasks.value.filter((t) => Number(t.status) < 0).length);
const coveredCerts = computed(
  () => new Set(tasks.value.filter((t) => Number(t.status) === 1).map((t) => t.oid)).size,
);
const failedTasks = computed(() => tasks.value.filter((t) => stateOf(t) === 'failed'));

const currentAcc = computed(() => accounts.value.find((a) => Number(a.id) === Number(form.aid)));
const currentProvider = computed(() => providers.value[form.type]);
const providerName = computed(() => currentProvider.value?.name || '部署目标');
const providerImpl = computed(() => (currentProvider.value as any)?.implemented);
const providerFields = computed<Record<string, DeployProviderField>>(() => fieldsOf(currentProvider.value));

function expand(id: number) {
  const opening = !expanded.value.includes(id);
  expanded.value = opening ? [...expanded.value, id] : expanded.value.filter((x) => x !== id);
  if (opening && logs.value[id] === undefined) refreshLog(id);
}

function openFailed(t: DeployTask) {
  if (!expanded.value.includes(t.id)) expand(t.id);
  refreshLog(t.id);
}

function logText(t: DeployTask): string {
  if (logLoading.value === t.id) return '读取中…';
  const text = logs.value[t.id];
  return text && text.trim() ? text : '暂无部署日志（任务尚未执行，或日志文件已清理）';
}

async function refreshLog(id: number) {
  if (logLoading.value === id) return;
  logLoading.value = id;
  try {
    const res: any = await api('GET', `/deploy/tasks/${id}/logs`, {}, { cache: false });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '读取失败');
    logs.value = { ...logs.value, [id]: String(res.data || '') };
  } catch (e: any) {
    appToast.error(`读取任务 #${id} 最近日志失败：${e?.message || '请稍后重试'}`);
  } finally {
    if (logLoading.value === id) logLoading.value = null;
  }
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const [taskRes, provRes, accRes, orderRes] = await Promise.all([
      api<any>('GET', '/deploy/tasks', { offset: 0, limit: 200 }, { cache: false, force }),
      // 部署厂商表 60 秒缓存；点「同步状态」时必须绕过缓存，否则改了后端定义也看不到
      api<any>('GET', '/deploy/providers', {}, { cache: force ? false : 60_000, force }),
      api<any>('GET', '/cert/accounts', { deploy: 1, limit: 200 }, { cache: false, force }),
      api<any>('GET', '/cert/orders', { status: 3, limit: 200 }, { cache: false, force }),
    ]);
    // 任一接口失败都当作整次加载失败：不允许悄悄把账户/证书列表当空
    for (const [label, r] of [
      ['部署任务', taskRes],
      ['部署厂商', provRes],
      ['部署账户', accRes],
      ['证书订单', orderRes],
    ] as const) {
      if (r?.code !== 0 && r?.code !== undefined) throw new Error(r?.msg || `${label}读取失败`);
    }
    tasks.value = Array.isArray(taskRes.data) ? taskRes.data : [];
    total.value = Number(taskRes.total ?? tasks.value.length);
    stats.value = taskRes.stats || null;
    providers.value = provRes.data || {};
    accounts.value = Array.isArray(accRes.data) ? accRes.data : [];
    orders.value = Array.isArray(orderRes.data) ? orderRes.data : [];
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新部署任务失败：${e?.message || '当前显示的是上一次的结果'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

async function runTask(t: DeployTask) {
  if (busyId.value || !Number(t.active)) return;
  busyId.value = t.id;
  try {
    const res: any = await api('POST', `/deploy/tasks/${t.id}/process`, {}, { cache: false, timeout: 120_000 });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '部署失败');
    toast(`${t.typename || t.type} #${t.id} 部署成功`);
  } catch (e: any) {
    appToast.error(`任务 #${t.id} 部署失败：${e?.message || '请检查日志后重试'}`);
  } finally {
    busyId.value = null;
    await load();
    if (expanded.value.includes(t.id)) {
      logs.value = { ...logs.value, [t.id]: undefined as any };
      await refreshLog(t.id);
    }
  }
}

async function toggleActive(t: DeployTask) {
  if (togglingId.value) return;
  const next = !Number(t.active);
  togglingId.value = t.id;
  try {
    const res: any = await api('POST', `/deploy/tasks/${t.id}/setactive`, { active: next }, { cache: false });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '操作失败');
    toast(`任务 #${t.id}${next ? '已启用' : '已暂停'}`);
    await load();
  } catch (e: any) {
    appToast.error(`任务 #${t.id} ${next ? '启用' : '暂停'}失败：${e?.message || '请稍后重试'}`);
  } finally {
    togglingId.value = null;
  }
}

async function resetTask(t: DeployTask) {
  if (resettingId.value !== null) return;
  resettingId.value = t.id;
  try {
    const res: any = await api('POST', `/deploy/tasks/${t.id}/reset`, {}, { cache: false });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '重置失败');
    toast(`任务 #${t.id} 状态已重置`);
    await load();
  } catch (e: any) {
    appToast.error(`重置任务 #${t.id} 状态失败：${e?.message || '请稍后重试'}`);
  } finally {
    resettingId.value = null;
  }
}

function askDelete(t: DeployTask) {
  pendingDelete.value = t;
}

async function doDelete() {
  const t = pendingDelete.value;
  if (!t || deleting.value) return;
  deleting.value = true;
  try {
    const res: any = await api('DELETE', `/deploy/tasks/${t.id}`, undefined, { cache: false });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '删除失败');
    pendingDelete.value = null;
    expanded.value = expanded.value.filter((x) => x !== t.id);
    toast(`任务 #${t.id} 已删除`);
    await load();
  } catch (e: any) {
    // 删除失败保留确认弹窗，可修正后重试
    appToast.error(`删除任务 #${t.id} 失败：${e?.message || '请稍后重试'}`);
  } finally {
    deleting.value = false;
  }
}

function defaultConfig() {
  const out: Record<string, any> = {};
  Object.entries(providerFields.value).forEach(([k, f]) => {
    const type = String(f.type || 'input');
    if (type === 'radio' || type === 'select') {
      const opts = fieldOptions(f);
      out[k] = String(f.value ?? opts[0]?.value ?? '');
    } else if (type === 'checkbox') {
      out[k] = f.value ?? false;
    } else {
      out[k] = f.value ?? '';
    }
  });
  return out;
}

function onAccChange() {
  form.type = currentAcc.value?.type || '';
  form.config = defaultConfig();
  prefillFromOrder();
}

/** 选了证书就把主域名带进「站点 / 证书名称 / 域名」这类字段，少打一遍 */
function prefillFromOrder() {
  const o = orders.value.find((x) => x.id === Number(form.oid));
  const main = o?.domains?.[0] || '';
  if (!main) return;
  (['site', 'certificate', 'domain'] as const).forEach((k) => {
    if (k in form.config && !form.config[k]) form.config[k] = main;
  });
}

function openEdit(t: DeployTask | null) {
  editErr.value = '';
  if (t) {
    form.id = t.id;
    form.aid = t.aid;
    form.oid = t.oid;
    form.type = t.type || accounts.value.find((a) => Number(a.id) === Number(t.aid))?.type || '';
    form.remark = t.remark || '';
    form.config = { ...(t.config || {}) };
    editing.value = t;
  } else {
    const acc = accounts.value[0];
    form.id = 0;
    form.aid = acc?.id || 0;
    form.oid = issuedOrders.value[0]?.id || 0;
    form.type = acc?.type || '';
    form.remark = '';
    form.config = defaultConfig();
    prefillFromOrder();
    editing.value = {} as DeployTask;
  }
}

function closeEdit() {
  editing.value = null;
}

async function saveTask() {
  if (saving.value) return;
  editErr.value = '';
  if (!form.aid) {
    editErr.value = '请选择部署账户';
    return;
  }
  if (!form.oid) {
    editErr.value = '请选择一张已签发的证书——没有证书，推上去也没有意义';
    return;
  }
  for (const [key, f] of Object.entries(providerFields.value)) {
    if (!f?.required) continue;
    if (!fieldVisible(String(f.show || ''), form.config)) continue;
    const v = form.config[key];
    if (v === '' || v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
      editErr.value = `请填写${f.name || key}`;
      return;
    }
  }
  saving.value = true;
  try {
    const body = {
      aid: Number(form.aid),
      oid: Number(form.oid),
      config: { ...form.config },
      remark: String(form.remark || '').trim(),
    };
    const res: any = form.id
      ? await api('PUT', `/deploy/tasks/${form.id}`, body, { cache: false })
      : await api('POST', '/deploy/tasks', body, { cache: false });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '保存失败');
    toast(form.id ? `任务 #${form.id} 已保存` : '部署任务已创建，点「部署」推一次');
    closeEdit();
    await load();
  } catch (e: any) {
    editErr.value = e?.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

onMounted(() => load());
</script>

<style scoped>
.dp-morehint {
  margin: 0 16px 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--warn-soft, rgba(245, 166, 35, 0.12));
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.5;
}

.dp-grid {
  display: grid;
  grid-template-columns: minmax(0, 2.15fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.dp-main,
.dp-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.dp-sum {
  font-size: 10px;
  color: var(--text-4);
}

.dp-head,
.dp-row {
  display: grid;
  grid-template-columns: minmax(0, 2.1fr) minmax(0, 0.95fr) minmax(0, 0.85fr) minmax(0, 0.9fr) 138px;
  gap: 10px;
  align-items: center;
}
.dp-head {
  padding: 7px 16px;
  border-bottom: 1px solid var(--line);
  font-size: 9px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-4);
  background: color-mix(in srgb, var(--surface-2) 45%, transparent);
}
.dp-row {
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  transition: background 0.14s;
}
.dp-row:hover {
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
}
.dp-row.failed,
.dp-row.partial {
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--danger) 60%, transparent);
}
.dp-row.partial {
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--warn) 70%, transparent);
}
.dp-row.queued {
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--info) 60%, transparent);
}
.dp-row.paused {
  opacity: 0.62;
}

.dp-task {
  min-width: 0;
  cursor: pointer;
}
.dp-tname {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.dp-tname b {
  font-size: 12px;
  font-weight: 550;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dp-remark {
  font-style: normal;
  font-size: 8.5px;
  padding: 0 5px;
  line-height: 14px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--text-4);
  white-space: nowrap;
  flex: 0 0 auto;
}
.dp-certline {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  font-size: 9px;
  color: var(--text-4);
  min-width: 0;
}
.dp-certline .mono {
  font-size: 9px;
  color: var(--text-3);
}
.dp-tdom {
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dp-target {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.dp-target .chip {
  font-size: 9px;
  padding: 0 5px;
  line-height: 15px;
  flex: 0 0 auto;
}
.dp-nodes {
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dp-exp {
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
}
.dp-exp.near {
  color: var(--warn);
}

.dp-last {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10px;
  color: var(--text-3);
  min-width: 0;
}
.dp-follow {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-style: normal;
  font-size: 9px;
  color: var(--accent);
}
.dp-follow svg {
  width: 9px;
  height: 9px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}

.dp-state {
  min-width: 0;
}
.dp-state .chip {
  font-size: 9.5px;
  padding: 0 6px;
  line-height: 17px;
}
.dp-prog {
  margin-top: 4px;
}
.dp-prog i {
  display: block;
  height: 4px;
  border-radius: 2px;
  background: var(--surface-3);
  overflow: hidden;
}
.dp-prog i b {
  display: block;
  height: 100%;
  background: var(--accent);
  border-radius: 2px;
  transition: width 0.4s;
}
.dp-prog span {
  display: block;
  margin-top: 3px;
  font-size: 8.5px;
  color: var(--accent);
  white-space: nowrap;
}

.dp-ops {
  display: flex;
  align-items: center;
  gap: 4px;
  justify-content: flex-end;
}
.dp-ops .btn-sm {
  height: 26px;
  padding: 0 8px;
  font-size: 10.5px;
}
.dp-ops .btn-sm svg {
  width: 11px;
  height: 11px;
}
.dp-ops .icon-btn {
  width: 26px;
  height: 26px;
}
.dp-more {
  width: 18px;
  height: 22px;
  border: 0;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
  display: grid;
  place-items: center;
  padding: 0;
  transition: transform 0.18s, color 0.16s;
}
.dp-more svg {
  width: 12px;
  height: 12px;
}
.dp-row.open .dp-more {
  transform: rotate(90deg);
  color: var(--accent);
}

.dp-detail {
  grid-column: 1 / -1;
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--surface-2) 75%, transparent);
}
.dp-err {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 9px;
  margin-bottom: 8px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 22%, transparent);
  font-size: 10px;
  color: var(--text-3);
}
.dp-err svg {
  width: 12px;
  height: 12px;
  color: var(--danger);
  flex: 0 0 auto;
}
.dp-err .btn {
  margin-left: auto;
  height: 24px;
  font-size: 10px;
  padding: 0 8px;
}
.dp-node {
  display: grid;
  grid-template-columns: 6px minmax(0, 1.3fr) 56px minmax(0, 1.5fr);
  gap: 9px;
  align-items: center;
  padding: 4px 0;
  font-size: 10px;
  color: var(--text-3);
}
.dp-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ok);
}
.dp-dot.fail {
  background: var(--danger);
}
.dp-dot.skip {
  background: var(--text-4);
}
.dp-nname {
  font-family: var(--font-mono);
  font-size: 9.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dp-nms {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}
.dp-nnote {
  font-size: 9.5px;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dp-detail-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px dashed var(--line);
  font-size: 9.5px;
  color: var(--text-4);
}
.dp-link {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 10px;
  cursor: pointer;
  padding: 0;
}
.dp-link:hover {
  text-decoration: underline;
}

/* 右栏 */
.dp-run {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--line);
}
.dp-run:last-child {
  border-bottom: 0;
}
.dp-run .dt-dot {
  margin-top: 5px;
}
.dp-run-main {
  flex: 1;
  min-width: 0;
}
.dp-run-t {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dp-run-t b {
  min-width: 0;
  font-size: 10.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dp-run-t .chip {
  font-size: 8.5px;
  padding: 0 4px;
  line-height: 14px;
  flex: 0 0 auto;
}
.dp-run-main p {
  margin: 2px 0 0;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dp-run-r {
  text-align: right;
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
  line-height: 1.5;
}
.dp-run-r em {
  display: block;
  font-style: normal;
  font-family: var(--font-mono);
  opacity: 0.8;
}

.dp-hb {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 2px 14px 9px;
}
.dp-hb i {
  flex: 1;
  height: 5px;
  border-radius: 3px;
  background: var(--surface-3);
  overflow: hidden;
}
.dp-hb i b {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--ok), #7dffd4);
  border-radius: 3px;
}
.dp-hb span {
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.dp-bad {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0 14px 6px;
  padding: 7px 9px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--danger) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 20%, transparent);
}
.dp-bad em {
  font-style: normal;
  font-size: 9px;
  color: var(--text-3);
  line-height: 1.5;
}
.dp-skipnote {
  margin: 0 14px 4px;
  font-size: 9px;
  color: var(--text-4);
  line-height: 1.5;
}
.dp-health-tip {
  margin: 4px 14px 12px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-4);
}

/* 抽屉表单 */
.dp-body {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.dp-field label {
  display: block;
  font-size: 10.5px;
  color: var(--text-2);
  margin-bottom: 5px;
}
.dp-field .req {
  color: var(--danger);
  font-style: normal;
  margin-left: 3px;
}
.dp-input {
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-1);
  font-size: 11px;
  outline: none;
}
.dp-input:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
select.dp-input {
  appearance: none;
  background-image: linear-gradient(45deg, transparent 50%, var(--text-4) 50%), linear-gradient(135deg, var(--text-4) 50%, transparent 50%);
  background-position: calc(100% - 14px) 14px, calc(100% - 9px) 14px;
  background-size: 5px 5px, 5px 5px;
  background-repeat: no-repeat;
}
.dp-hint {
  margin: 5px 0 0;
  font-size: 9.5px;
  line-height: 1.55;
  color: var(--text-4);
}
.dp-sep {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 9.5px;
  color: var(--text-4);
}
.dp-sep::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--line);
}
.dp-radios {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}
.dp-radio {
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-3);
  font-size: 10.5px;
  cursor: pointer;
}
.dp-radio.on {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  color: var(--accent);
}
.dp-switch {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  padding: 0;
}
.dp-switch > div {
  flex: 1;
}
.dp-switch b {
  font-size: 11px;
  font-weight: 500;
}
.dp-switch p {
  margin: 2px 0 0;
  font-size: 9.5px;
  line-height: 1.55;
  color: var(--text-4);
}
.dp-switch .switch {
  margin-top: 1px;
}
.dp-err-box {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 10px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 22%, transparent);
  font-size: 10px;
  color: var(--text-3);
}
.dp-err-box svg {
  width: 12px;
  height: 12px;
  color: var(--danger);
}

/* 首次加载镜像骨架：KPI / 5 行任务 / 侧栏失败任务与说明 */
.dp-m-kl, .dp-m-kv, .dp-m-kd, .dp-m-sum, .dp-m-tname, .dp-m-tdom, .dp-m-tcert,
.dp-m-ttarget, .dp-m-tlast, .dp-m-tstate, .dp-m-top, .dp-m-fname, .dp-m-fmsg, .dp-m-fact {
  display: block;
}
.dp-m-kl { width: 56px; height: 9px; }
.dp-m-kv { width: 84px; height: 24px; margin-top: 4px; }
.dp-m-kd { width: 74%; height: 9px; margin-top: 6px; }
.dp-m-sum { width: 36px; height: 10px; }
.dp-row--mirror { pointer-events: none; cursor: default; min-height: 74px; }
.dp-row--mirror:hover { background: transparent; }
.dp-m-tname { width: 96px; height: 12px; }
.dp-m-tdom { width: 70%; height: 9px; margin: 6px 0; }
.dp-m-tcert { width: 56px; height: 8px; }
.dp-m-tcert.sm { width: 44px; }
.dp-certline { display: flex; gap: 10px; align-items: center; }
.dp-m-ttarget { width: 76%; height: 18px; border-radius: 999px; }
.dp-m-tlast { width: 64%; height: 10px; }
.dp-m-tstate { width: 58px; height: 18px; border-radius: 999px; }
.dp-m-top { width: 58px; height: 26px; border-radius: 8px; }
.dp-m-top.sm { width: 26px; }
.dp-m-top.xs { width: 20px; }
.dp-fail--mirror { pointer-events: none; }
.dp-m-fname { width: 62%; height: 11px; }
.dp-m-fmsg { width: 84%; height: 9px; margin-top: 6px; }
.dp-m-fact { width: 92%; height: 10px; margin: 10px 16px 0; }
.dp-m-fact.short { width: 66%; }
.dp-loaderr { padding: 44px 20px; }
.dp-loaderr > svg { width: 26px; height: 26px; stroke: var(--text-3); fill: none; stroke-width: 1.6; }

@media (max-width: 1280px) {
  .dp-grid {
    grid-template-columns: 1fr;
  }
  .dp-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    align-items: start;
  }
}
@media (max-width: 1100px) {
  .dp-head,
  .dp-row {
    grid-template-columns: minmax(0, 1.9fr) minmax(0, 0.9fr) minmax(0, 0.8fr) minmax(0, 0.9fr) 132px;
  }
}
@media (max-width: 860px) {
  .dp-side {
    grid-template-columns: 1fr;
  }
  .dp-head {
    display: none;
  }
  .dp-row {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 10px;
    padding: 11px 13px;
  }
  .dp-target,
  .dp-last {
    grid-column: 1;
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  .dp-state {
    grid-column: 1;
  }
  .dp-ops {
    grid-column: 2;
    grid-row: 1 / span 3;
    flex-direction: column;
    align-items: flex-end;
  }
  .dp-detail {
    grid-column: 1 / -1;
  }
  .dp-node {
    grid-template-columns: 6px minmax(0, 1.4fr) 50px;
  }
  .dp-nnote {
    grid-column: 2 / -1;
    white-space: normal;
  }
}
@media (max-width: 600px) {
  .wide-only {
    display: none;
  }
  .dp-head,
  .dp-row {
    grid-template-columns: minmax(0, 1fr);
  }
  .dp-ops {
    grid-column: 1;
    grid-row: auto;
    flex-direction: row;
    justify-content: flex-start;
  }
}


/* ---------- 第 86 阶段：按后端 cert_deploy 真实字段重建 ---------- */
.dp-row.pending {
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--info) 60%, transparent);
}
.dp-detail-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px 12px;
  margin-bottom: 10px;
}
.dp-detail-grid > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.dp-detail-grid span {
  font-size: 9.5px;
  color: var(--text-4);
}
.dp-detail-grid b {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-2);
  overflow-wrap: anywhere;
}
.dp-loghead {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 5px;
  font-size: 10px;
  color: var(--text-4);
}
.dp-log {
  margin: 0;
  max-height: 180px;
  overflow: auto;
  padding: 9px 10px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 4%, transparent);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-3);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dp-foot-ops {
  display: flex;
  gap: 10px;
}
.dp-link.danger {
  color: var(--danger);
}
.dp-link[disabled] {
  opacity: 0.5;
  cursor: default;
}
.dp-empty {
  padding: 34px 16px;
  text-align: center;
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-4);
}
.dp-textarea {
  height: auto;
  padding: 8px 10px;
  resize: vertical;
  font: inherit;
  line-height: 1.55;
}
.dp-check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
}
.dp-warn-box {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-bottom: 10px;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  font-size: 11px;
  line-height: 1.55;
  color: var(--text-2);
}
.dp-warn-box svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.dp-sidecard {
  padding-bottom: 6px;
}
.dp-side-note {
  margin: 0;
  padding: 4px 16px 14px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-4);
}
.dp-fails {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 8px 10px;
}
.dp-fail {
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: left;
  padding: 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
}
.dp-fail:hover {
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.dp-fail:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.dp-fail b {
  font-size: 11px;
  font-weight: 550;
  color: var(--text-2);
}
.dp-fail span {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-4);
  overflow-wrap: anywhere;
}
.dp-facts {
  margin: 0;
  padding: 4px 16px 14px 30px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-3);
}
.dp-facts code {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 0 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
@media (max-width: 760px) {
  .dp-detail-grid {
    grid-template-columns: 1fr 1fr;
  }
}

</style>
