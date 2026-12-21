<template>
  <section class="view is-active" data-view="probes">
  <TopProgress :active="loading && loaded" />
  <div class="pb-page">
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Observability / Failover</div>
        <h1>解析容灾</h1>
        <p>每条策略看护一条解析记录：定时探主值通不通，连续失败达到确认次数后按策略动手——切到备用、暂停解析，或者只记一条日志。</p>
      </div>
      <div class="page-actions">
        <AButton size="sm" :loading="loading" @click="load(true)">
          <RefreshOutline />刷新
        </AButton>
        <AButton size="sm" variant="primary" @click="openNew"><AddOutline />新建策略</AButton>
      </div>
    </div>

    <!-- 结论带 -->
    <div v-if="firstLoading" class="pb-brief pb-brief--mirror" aria-busy="true" aria-label="正在加载容灾结论">
      <span class="sk-b pb-m-bico" />
      <div class="pb-brief-t" style="flex: 1">
        <span class="sk-b pb-m-btitle" />
        <span class="sk-b pb-m-bsub" />
      </div>
      <span class="sk-b pb-m-bbtn" />
    </div>
    <div v-else-if="brief" class="pb-brief" :class="brief.tone">
      <div class="pb-brief-ico">
        <CheckmarkCircleOutline v-if="brief.tone === 'ok'" />
        <AlertCircleOutline v-else />
      </div>
      <div class="pb-brief-t">
        <b>{{ brief.title }}</b>
        <span>{{ brief.sub }}</span>
      </div>
      <button class="pb-brief-go" @click="focusWorst">
        {{ brief.tone === 'ok' ? '看全部策略' : '看这一条' }}
        <ChevronForwardOutline />
      </button>
    </div>

    <!-- KPI -->
    <div class="kpi-row">
      <div class="kpi">
        <div class="k-l"><PulseOutline />策略</div>
        <div class="k-v tnum">
          <span v-if="firstLoading" class="sk-b pb-m-kpi" /><template v-else>{{ activeCount }}<i>/{{ tasks.length }}</i></template>
        </div>
        <div class="k-s"><span v-if="firstLoading" class="sk-b pb-m-kpid" /><template v-else>{{ tasks.length - activeCount }} 条已停用</template></div>
      </div>
      <div class="kpi">
        <div class="k-l"><SwapHorizontalOutline />已触发</div>
        <div class="k-v tnum">
          <span v-if="firstLoading" class="sk-b pb-m-kpi" /><template v-else>{{ switchedCount }}</template>
        </div>
        <div class="k-s"><span v-if="firstLoading" class="sk-b pb-m-kpid" /><template v-else>{{ switchedCount ? '停在备用值 / 暂停状态' : '全部在主值上' }}</template></div>
      </div>
      <div class="kpi">
        <div class="k-l"><WarningOutline />连续失败</div>
        <div class="k-v tnum">
          <span v-if="firstLoading" class="sk-b pb-m-kpi" /><template v-else>{{ failingCount }}</template>
        </div>
        <div class="k-s"><span v-if="firstLoading" class="sk-b pb-m-kpid" /><template v-else>还没到确认次数，暂不动作</template></div>
      </div>
      <div class="kpi">
        <div class="k-l"><TimeOutline />24 小时动作</div>
        <div class="k-v tnum">
          <span v-if="firstLoading" class="sk-b pb-m-kpi" /><template v-else>{{ o?.switch_count ?? 0 }}</template>
        </div>
        <div class="k-s"><span v-if="firstLoading" class="sk-b pb-m-kpid" /><template v-else>其中切到备用 {{ o?.fail_count ?? 0 }} 次</template></div>
      </div>
    </div>

    <div class="pb-split">
      <div class="pb-main">
        <div class="pb-toolbar">
          <div class="pb-seg">
            <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">
              {{ f.label }}<em v-if="f.key !== 'all' && !firstLoading">{{ countOf(f.key) }}</em><span v-else-if="f.key !== 'all'" class="sk-b pb-m-count" />
            </button>
          </div>
          <label class="pb-search">
            <SearchOutline />
            <input v-model="kw" placeholder="域名、记录值或备注" />
            <button v-if="kw" class="pb-search-x" @click="kw = ''"><CloseOutline /></button>
          </label>
        </div>

        <!-- 首屏镜像骨架：与真实策略行同结构（状态点 / 名称 / 类型 / 主备值 / 副信息 / 右侧判定与时间） -->
        <div v-if="firstLoading" class="pb-list" aria-busy="true" aria-label="正在加载容灾策略">
          <div v-for="i in 4" :key="i" class="pb-item pb-item--mirror">
            <div class="pb-item-main">
              <div class="pb-item-top">
                <span class="sk-b pb-m-dot" />
                <span class="sk-b pb-m-name" />
                <span class="sk-b pb-m-type" />
                <span class="sk-b pb-m-int" />
              </div>
              <div class="pb-item-sub">
                <span class="sk-b pb-m-sub" />
                <span class="sk-b pb-m-sub short" />
              </div>
            </div>
            <div class="pb-verdict">
              <span class="sk-b pb-m-verdict" />
              <span class="sk-b pb-m-sub short" />
            </div>
            <div class="pb-when">
              <span class="sk-b pb-m-when" />
              <span class="sk-b pb-m-sub short" />
            </div>
            <span class="sk-b pb-m-go" />
          </div>
        </div>

        <div v-else-if="loadFailed" class="empty-state pb-loaderr">
          <WarningOutline />
          <b>容灾策略加载失败</b>
          <span>没有取到策略列表与调度状态；已有策略不会停止检测，请检查网络或服务后重试。</span>
          <AButton size="sm" variant="primary" style="margin-top: 10px" :loading="loading" @click="load(true)"><RefreshOutline />重新加载</AButton>
        </div>

        <!-- 空态 -->
        <div v-else-if="!list.length" class="empty-state">
          <PulseOutline />
          <b>{{ loaded ? '没有符合条件的策略' : '还没有容灾策略' }}</b>
          <span>{{ loaded ? '换个筛选条件，或者清空搜索词。' : '新建一条策略：选一条解析记录，填主值和备用值（或检测方式），系统会按间隔去探。' }}</span>
          <AButton v-if="!loaded" size="sm" @click="openNew"><AddOutline />新建策略</AButton>
        </div>

        <!-- 列表 -->
        <div v-else class="pb-list">
          <article
            v-for="t in list"
            :key="t.id"
            v-row
            class="pb-item"
            :class="stateOf(t)"
            @click="open(t)"
          >
            <div class="pb-item-main">
              <div class="pb-item-top">
                <span class="pb-dot" :class="stateOf(t)" />
                <b>{{ fqdnOf(t) }}</b>
                <span class="pb-type">{{ taskTypeOf(t.type).label }}</span>
                <span v-if="t.type === 2 && t.backup_value" class="pb-int">
                  <code>{{ t.main_value || '—' }}</code>
                  <span class="pb-sep">→</span>
                  <code>{{ t.backup_value }}</code>
                </span>
                <span v-else class="pb-int">{{ checkTypeOf(t.checktype).label }} · {{ targetOf(t) }}</span>
              </div>
              <div class="pb-item-sub">
                <span class="pb-int">每 {{ fmtEvery(t.frequency) }} 检测</span>
                <span class="pb-sep">·</span>
                <span class="pb-int">{{ confirmText(t) }}</span>
                <template v-if="t.remark">
                  <span class="pb-sep">·</span>
                  <span class="pb-int">{{ t.remark }}</span>
                </template>
              </div>
            </div>

            <div class="pb-verdict">
              <template v-if="stateOf(t) === 'failing'">
                <b class="tnum">{{ t.errcount }}<i>/{{ t.cycle }}</i></b>
                <span>连续失败</span>
              </template>
              <template v-else>
                <b>{{ STATE_META[stateOf(t)].label }}</b>
                <span>{{ shortState(t) }}</span>
              </template>
            </div>

            <div class="pb-when">
              <b class="tnum">{{ fmtAgo(t.checktime) }}</b>
              <span>{{ t.active ? fmtNext(t.checknexttime) : '已停用' }}</span>
            </div>

            <ChevronForwardOutline class="pb-go" />
          </article>
        </div>
      </div>

      <!-- 右栏 -->
      <aside class="pb-side">
        <template v-if="firstLoading">
          <div v-for="n in 3" :key="n" class="card pb-card pb-card--mirror" aria-busy="true" aria-label="正在加载容灾侧栏">
            <span class="sk-b pb-m-sideh" />
            <span v-for="m in 3" :key="m" class="sk-b pb-m-siderow" />
          </div>
        </template>
        <template v-else>
        <div class="card pb-card">
          <div class="pb-card-h">
            <b>调度引擎</b>
            <span class="pb-live" :class="{ on: o?.run_state === 1 }">
              <i />{{ o?.run_state === 1 ? '运行中' : '已停止' }}
            </span>
          </div>
          <div class="pb-engine">
            <div><span>累计执行</span><b class="tnum">{{ o?.run_count ?? '—' }} 次</b></div>
            <div><span>上次运行</span><b class="tnum">{{ o?.run_time || '—' }}</b></div>
            <div><span>24h 动作</span><b class="tnum">{{ o?.switch_count ?? 0 }} 次</b></div>
            <div><span>24h 切到备用</span><b class="tnum">{{ o?.fail_count ?? 0 }} 次</b></div>
          </div>
          <div v-if="o?.run_error" class="pb-engine-note pb-runerr">上次报错：{{ o.run_error }}</div>
          <div v-else class="pb-engine-note">
            调度器按每条策略的间隔逐条执行；连续失败没到确认次数之前不会动手。
          </div>
        </div>

        <div class="card pb-card">
          <div class="pb-card-h">
            <b>最近触发</b>
            <span class="pb-hint">{{ switched.length }} 条</span>
          </div>
          <div v-if="!switched.length" class="pb-side-empty">没有策略被触发过，全部在主值上。</div>
          <div v-else class="pb-switches">
            <button v-for="t in switched.slice(0, 4)" :key="t.id" class="pb-switch" @click="open(t)">
              <div class="pb-switch-top">
                <span class="pb-switch-tag" :class="STATE_META.switched.tone">{{ shortState(t) }}</span>
                <em class="tnum">{{ fmtAgo(t.switchtime) }}</em>
              </div>
              <b>{{ fqdnOf(t) }}</b>
              <span>{{ t.type === 2 ? `主值 ${t.main_value} → 备用 ${t.backup_value}` : taskTypeOf(t.type).note }}</span>
            </button>
          </div>
        </div>

        <div class="card pb-card">
          <div class="pb-card-h">
            <b>四种策略</b>
            <span class="pb-hint">类型</span>
          </div>
          <div class="pb-attr">
            <div v-for="tt in TASK_TYPES" :key="tt.value" class="pb-attr-row pb-type-row">
              <span class="pb-attr-line">{{ tt.label }}</span>
              <span class="pb-type-note">{{ tt.note }}</span>
            </div>
          </div>
        </div>
        </template>
      </aside>
    </div>

    <!-- 详情抽屉 -->
    <AuroraDrawer
      v-if="sel"
      :show="true"
      size="lg"
      :meta="`${fqdnOf(sel)} · ${taskTypeOf(sel.type).label} · 每 ${fmtEvery(sel.frequency)}`"
      :title="fqdnOf(sel)"
      :tone="STATE_META[stateOf(sel)].tone"
      @update:show="(v: boolean) => !v && closeSel()"
    >
      <template #icon><PulseOutline /></template>
      <template #tags>
        <span class="pb-pill" :class="STATE_META[stateOf(sel)].tone">{{ STATE_META[stateOf(sel)].label }}</span>
        <span class="pb-pill muted">{{ taskTypeOf(sel.type).label }}</span>
      </template>

      <div class="pb-verdict-block" :class="stateOf(sel)">
        <span>现在的情况</span>
        <b>{{ verdictOf(sel) }}</b>
      </div>

      <div class="pb-facts">
        <div>
          <span>主值</span>
          <b class="mono">{{ sel.main_value || '—' }}</b>
        </div>
        <div v-if="sel.type === 2">
          <span>备用值</span>
          <b class="mono">{{ sel.backup_value || '未配置' }}</b>
        </div>
        <div>
          <span>检测方式</span>
          <b>{{ checkTypeOf(sel.checktype).label }}</b>
        </div>
        <div>
          <span>检测目标</span>
          <b class="mono">{{ targetOf(sel) }}</b>
        </div>
        <div><span>最近检查</span><b class="tnum">{{ fmtAgo(sel.checktime) }}</b></div>
        <div><span>下次检查</span><b class="tnum">{{ sel.active ? fmtNext(sel.checknexttime) : '已停用' }}</b></div>
      </div>

      <section class="pb-sec">
        <h4>策略参数<em>连续失败到这个次数才动手</em></h4>
        <div class="pb-kv">
          <div><span>检测间隔</span><b>{{ fmtEvery(sel.frequency) }}</b></div>
          <div><span>确认次数</span><b>连续 {{ sel.cycle }} 次</b></div>
          <div><span>单次超时</span><b>{{ sel.timeout }} 秒</b></div>
          <div><span>当前失败计数</span><b>{{ sel.errcount || 0 }} / {{ sel.cycle }}</b></div>
          <div><span>最近切换</span><b>{{ fmtAgo(sel.switchtime) }}</b></div>
          <div><span>创建时间</span><b>{{ sel.addtimestr || '—' }}</b></div>
        </div>
        <div class="pb-note">
          <InformationCircleOutline />
          <span>{{ taskTypeOf(sel.type).note }}。{{ checkTypeOf(sel.checktype).label }} 探的是 <code>{{ targetOf(sel) }}</code>，连续失败 {{ sel.cycle }} 次才触发。</span>
        </div>
      </section>

      <section class="pb-sec">
        <h4>
          执行记录
          <em v-if="logs.length">最近 {{ logs.length }} 条</em>
        </h4>
        <div v-if="logsLoading" class="pb-timeline pb-mirror-logs" aria-busy="true" aria-label="正在读取执行记录">
          <div v-for="n in 3" :key="n" class="pb-tl">
            <span class="sk-b pb-m-logdot" />
            <div class="pb-tl-b">
              <span class="sk-b pb-m-logline" />
              <span class="sk-b pb-m-logtime" />
            </div>
          </div>
        </div>
        <div v-else-if="logsError" class="pb-logerr">
          <WarningOutline />
          <span>执行记录读取失败</span>
          <AButton size="sm" :loading="logsLoading" @click="retryLogs">重新读取</AButton>
        </div>
        <div v-else-if="!logs.length" class="pb-side-empty">还没有执行记录。点下面的「立即检测」跑一次。</div>
        <div v-else class="pb-timeline">
          <div v-for="l in logs" :key="l.id" class="pb-tl">
            <span class="pb-tl-dot" :class="actionLabel(sel, l.action).tone" />
            <div class="pb-tl-b">
              <div class="pb-tl-top">
                <b class="mono">{{ l.date }}</b>
                <span class="pb-switch-tag" :class="actionLabel(sel, l.action).tone">{{ actionLabel(sel, l.action).label }}</span>
              </div>
              <p v-if="l.errmsg">{{ l.errmsg }}</p>
            </div>
          </div>
        </div>
      </section>

      <template #foot>
        <AButton size="sm" :loading="probing" :disabled="probing || toggling" @click="runTask(sel)">
          <SyncOutline />立即检测
        </AButton>
        <AButton size="sm" variant="ghost" :loading="toggling" :disabled="probing || toggling" @click="toggleTask(sel)">
          {{ sel.active ? '停用策略' : '启用策略' }}
        </AButton>
        <AButton size="sm" variant="ghost" :disabled="probing || toggling" @click="openEdit(sel)"><CreateOutline />编辑</AButton>
        <span style="flex: 1" />
        <AButton size="sm" variant="ghost" :disabled="probing || toggling" @click="askDelete(sel)"><TrashOutline />删除</AButton>
      </template>
    </AuroraDrawer>

    <!-- 新建 / 编辑 -->
    <AppModal
      v-if="editing"
      :title="form.id ? '编辑容灾策略' : '新建容灾策略'"
      :subtitle="form.id ? fqdnOf(sel || { rr: form.rr, domain: form.domain }) : '选一条解析记录，再决定探什么、失败了做什么'"
      :icon="PulseOutline"
      :busy="saving"
      @close="editing = false"
    >
      <div class="pb-form">
        <template v-if="!form.id">
          <div class="pb-form-2">
            <label class="pb-field">
              <span>域名</span>
              <select v-model="form.did" @change="onDomainChange">
                <option :value="0" disabled>选择域名</option>
                <option v-for="d in domains" :key="d.id" :value="d.id">{{ d.name }}</option>
              </select>
            </label>
            <label class="pb-field">
              <span>解析记录</span>
              <select v-model="form.recordid" :disabled="!form.did || recordsLoading" @change="onRecordChange">
                <option :value="''" disabled>{{ recordsLoading ? '加载中…' : records.length ? '选择记录' : form.did ? '没有可用记录' : '先选域名' }}</option>
                <option v-for="r in records" :key="r.RecordId" :value="String(r.RecordId)">
                  {{ r.Name || '@' }} · {{ r.Type }} · {{ valueText(r.Value) }}
                </option>
              </select>
            </label>
          </div>
          <div v-if="recordsError" class="pb-err">{{ recordsError }}</div>
        </template>
        <div v-else class="pb-form-2">
          <label class="pb-field">
            <span>域名</span>
            <input :value="form.domain" disabled />
          </label>
          <label class="pb-field">
            <span>主机记录</span>
            <input :value="form.rr" disabled />
          </label>
        </div>

        <div class="pb-form-2">
          <label class="pb-field">
            <span>策略类型</span>
            <select v-model.number="form.type">
              <option v-for="tt in TASK_TYPES" :key="tt.value" :value="tt.value">{{ tt.label }}</option>
            </select>
          </label>
          <label class="pb-field">
            <span>{{ form.type === 2 ? '备用值' : '备注' }}</span>
            <input v-if="form.type === 2" v-model="form.backup_value" placeholder="主值不可达时切到这个值" />
            <input v-else v-model="form.remark" placeholder="例如：主站 A 记录" />
          </label>
        </div>
        <p class="pb-form-note">{{ taskTypeOf(form.type).note }}。</p>

        <div class="pb-form-2">
          <label class="pb-field">
            <span>主值（被探测的值）</span>
            <input v-model="form.main_value" placeholder="1.1.1.1" />
          </label>
          <label class="pb-field">
            <span>检测方式</span>
            <select v-model.number="form.checktype">
              <option v-for="ct in CHECK_TYPES" :key="ct.value" :value="ct.value">{{ ct.label }}</option>
            </select>
          </label>
        </div>

        <div class="pb-form-2">
          <label class="pb-field">
            <span>{{ checkTypeOf(form.checktype).targetLabel }}</span>
            <input v-model="form.checkurl" :placeholder="checkTypeOf(form.checktype).placeholder" />
          </label>
          <label v-if="form.checktype === 1" class="pb-field">
            <span>TCP 端口</span>
            <input v-model.number="form.tcpport" type="number" min="1" max="65535" placeholder="443" />
          </label>
          <label v-else-if="form.type === 2" class="pb-field">
            <span>备注</span>
            <input v-model="form.remark" placeholder="例如：主站 A 记录" />
          </label>
          <span v-else />
        </div>

        <div class="pb-form-3">
          <label class="pb-field">
            <span>检测间隔（秒）</span>
            <input v-model.number="form.frequency" type="number" min="1" max="86400" />
          </label>
          <label class="pb-field">
            <span>确认次数</span>
            <input v-model.number="form.cycle" type="number" min="1" max="100" />
          </label>
          <label class="pb-field">
            <span>超时（秒）</span>
            <input v-model.number="form.timeout" type="number" min="1" max="3600" />
          </label>
        </div>
        <p v-if="formTouched && formError" class="pb-err">{{ formError }}</p>
        <p v-else class="pb-form-note">超时不能大于间隔；确认次数是「连续失败几次」——第 {{ form.cycle }} 次失败才会动手。</p>
      </div>
      <template #foot>
        <span class="left" />
        <AButton :disabled="saving" @click="editing = false">取消</AButton>
        <AButton variant="primary" :loading="saving" :disabled="saving" @click="saveForm">{{ form.id ? '保存修改' : '创建策略' }}</AButton>
      </template>
    </AppModal>

    <!-- 删除确认 -->
    <ConfirmDialog
      v-if="deleting"
      title="删除这条策略？"
      :message="`${fqdnOf(deleting)} 将不再被检测，它的执行记录也会一起删除。`"
      confirm-text="删除"
      danger
      :busy="saving"
      @close="deleting = null"
      @confirm="doDelete"
    />

  </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import {
  AddOutline,
  AlertCircleOutline,
  ArrowForwardOutline,
  CheckmarkCircleOutline,
  ChevronForwardOutline,
  CloseOutline,
  CreateOutline,
  InformationCircleOutline,
  PulseOutline,
  RefreshOutline,
  SearchOutline,
  SwapHorizontalOutline,
  SyncOutline,
  TimeOutline,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import { toast as appToast } from '../toast';
import AButton from '../components/AButton.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import {
  CHECK_TYPES,
  STATE_META,
  TASK_TYPES,
  actionLabel,
  checkTypeOf,
  confirmText,
  fmtAgo,
  fmtEvery,
  fmtNext,
  fqdnOf,
  stateOf,
  targetOf,
  taskTypeOf,
  type DmLog,
  type DmOverview,
  type DmTask,
} from '../probes';

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'switched', label: '已触发' },
  { key: 'failing', label: '连续失败' },
  { key: 'off', label: '已停用' },
] as const;

const loading = ref(true);
const loaded = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loaded.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !tasks.value.length && !firstLoading.value);
const saving = ref(false);
const probing = ref(false);
const toggling = ref(false);
const logsLoading = ref(false);
const logsError = ref(false);

const tasks = ref<DmTask[]>([]);
const o = ref<DmOverview | null>(null);
const filter = ref<(typeof FILTERS)[number]['key']>('all');
const kw = ref('');
const sel = ref<DmTask | null>(null);
const logs = ref<DmLog[]>([]);

const editing = ref(false);
const deleting = ref<DmTask | null>(null);
const formTouched = ref(false);
const domains = ref<{ id: number; name: string; type: string }[]>([]);
const records = ref<any[]>([]);
const recordsLoading = ref(false);
const recordsError = ref('');

const form = ref({
  id: 0,
  did: 0,
  domain: '',
  rr: '',
  recordid: '',
  type: 2,
  main_value: '',
  backup_value: '',
  checktype: 0,
  checkurl: '',
  tcpport: null as number | null,
  frequency: 60,
  cycle: 3,
  timeout: 2,
  remark: '',
  recordinfo: '',
});

const activeCount = computed(() => tasks.value.filter((t) => Number(t.active) === 1).length);
const switched = computed(() => tasks.value.filter((t) => stateOf(t) === 'switched'));
const switchedCount = computed(() => switched.value.length);
const failingCount = computed(() => tasks.value.filter((t) => stateOf(t) === 'failing').length);

const list = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return tasks.value.filter((t) => {
    const st = stateOf(t);
    if (filter.value !== 'all' && st !== filter.value) return false;
    if (!q) return true;
    return (
      fqdnOf(t).toLowerCase().includes(q) ||
      String(t.main_value || '').toLowerCase().includes(q) ||
      String(t.backup_value || '').toLowerCase().includes(q) ||
      String(t.remark || '').toLowerCase().includes(q)
    );
  });
});

function countOf(key: string) {
  if (key === 'all') return tasks.value.length;
  return tasks.value.filter((t) => stateOf(t) === key).length;
}

const brief = computed(() => {
  if (!loaded.value) return null;
  if (switchedCount.value) {
    return {
      tone: 'warn',
      title: `${switchedCount.value} 条策略已触发`,
      sub: `${switched.value[0].type === 2 ? '主值不可用，已切到备用值' : taskTypeOf(switched.value[0].type).label} · ${fqdnOf(switched.value[0])}`,
    };
  }
  if (failingCount.value) {
    const one = tasks.value.find((t) => stateOf(t) === 'failing')!;
    return {
      tone: 'warn',
      title: `${failingCount.value} 条策略连续失败中`,
      sub: `${fqdnOf(one)} 已失败 ${one.errcount}/${one.cycle} 次，达到确认次数会${one.type === 2 ? '切到备用值' : one.type === 1 ? '暂停解析' : '记一条日志'}`,
    };
  }
  if (!tasks.value.length) {
    return { tone: 'ok', title: '还没有容灾策略', sub: '新建一条策略，把主值（和备用值）交给它看护' };
  }
  return { tone: 'ok', title: `${tasks.value.length} 条策略全部正常`, sub: '最近一次检测主值都可达，没有触发动作' };
});

function focusWorst() {
  const t = switched.value[0] || tasks.value.find((x) => stateOf(x) === 'failing') || tasks.value[0];
  if (t) open(t);
}

function shortState(t: DmTask): string {
  const st = stateOf(t);
  if (st === 'off') return '不检测';
  if (st === 'ok') return '主值正常';
  if (st === 'failing') return '未达确认次数';
  if (t.type === 2) return '停在备用';
  if (t.type === 1) return '已暂停';
  if (t.type === 3) return '保持开启';
  return '已触发';
}

function verdictOf(t: DmTask): string {
  const st = stateOf(t);
  if (st === 'off') return '策略已停用，不会自动检测，也不会触发动作';
  if (st === 'switched') {
    if (t.type === 2) return `主值不可达，当前已切到备用值 ${t.backup_value || ''}`;
    if (t.type === 1) return '主值不可达，这条解析已被暂停';
    if (t.type === 3) return '同主机名下仍有暂停策略，这条保持开启';
    return '已触发';
  }
  if (st === 'failing') {
    return `连续失败 ${t.errcount}/${t.cycle} 次，再失败 ${Math.max(1, t.cycle - Number(t.errcount || 0))} 次将触发`;
  }
  return '主值可达，解析保持现状';
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loaded.value) loadError.value = false;
  try {
    const [ov, tk] = await Promise.all([
      api<any>('GET', '/dmonitor/overview', { cache: false }, { cache: false, force }).catch(() => null),
      api<any>('GET', '/dmonitor/tasks?limit=200&offset=0', { cache: false }, { cache: false, force }),
    ]);
    if (tk?.code !== 0) throw new Error(tk?.msg || '拉取容灾策略失败');
    if (ov?.code === 0) o.value = ov.data as DmOverview;
    tasks.value = (tk.data?.list || []) as DmTask[];
    loaded.value = true;
    loadError.value = false;
    if (sel.value) sel.value = tasks.value.find((x) => x.id === sel.value!.id) || null;
  } catch (e: any) {
    if (!loaded.value) {
      loadError.value = true;
      tasks.value = [];
      o.value = null;
    } else {
      appToast.error('刷新失败，当前显示的是上一次的容灾策略');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}
async function open(t: DmTask) {
  sel.value = t;
  logs.value = [];
  logsLoading.value = true;
  logsError.value = false;
  try {
    const [detail, lg] = await Promise.all([
      api<any>('GET', `/dmonitor/tasks/${t.id}`, { cache: false }).catch(() => null),
      api<any>('GET', `/dmonitor/tasks/${t.id}/logs?limit=30&offset=0`, { cache: false }).catch(() => null),
    ]);
    if (detail?.code === 0 && detail.data) sel.value = { ...t, ...detail.data };
    if (lg?.code === 0) logs.value = (lg.data?.list || []) as DmLog[];
    else logsError.value = true;
  } catch {
    logsError.value = true;
  } finally {
    logsLoading.value = false;
  }
}

function retryLogs() {
  if (!sel.value || logsLoading.value) return;
  void open(sel.value);
}

function closeSel() {
  sel.value = null;
  logs.value = [];
}

async function refreshSel() {
  if (!sel.value) return;
  const id = sel.value.id;
  await load();
  const fresh = tasks.value.find((x) => x.id === id);
  if (fresh) await open(fresh);
  else closeSel();
}

async function runTask(t: DmTask) {
  if (probing.value || toggling.value) return;
  probing.value = true;
  const before = Number(t.errcount || 0);
  try {
    const res: any = await api('POST', `/dmonitor/tasks/${t.id}/run`, {});
    if (res?.code !== 0) {
      appToast.error(res?.msg || '提交失败');
      return;
    }
    // 后台执行：最多等 4 次，看失败计数或检测时间有没有变
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 800));
      const d: any = await api<any>('GET', `/dmonitor/tasks/${t.id}`, { cache: false });
      if (d?.code === 0 && (Number(d.data?.errcount || 0) !== before || Number(d.data?.checktime || 0) !== Number(t.checktime || 0))) break;
    }
    await refreshSel();
    appToast.ok(`已检测「${fqdnOf(t)}」，结果已刷新`);
  } catch (e: any) {
    appToast.error(e?.message || '检测失败');
  } finally {
    probing.value = false;
  }
}

async function toggleTask(t: DmTask) {
  if (probing.value || toggling.value) return;
  const next = Number(t.active) === 1 ? 0 : 1;
  toggling.value = true;
  try {
    const res: any = await api('POST', `/dmonitor/tasks/${t.id}/active`, { active: next });
    if (res?.code !== 0) {
      appToast.error(res?.msg || '操作失败');
      return;
    }
    await refreshSel();
    appToast.ok(next ? '已启用，下一次调度会开始检测' : '已停用，不再自动检测');
  } catch {
    appToast.error('操作失败');
  } finally {
    toggling.value = false;
  }
}

function askDelete(t: DmTask) {
  deleting.value = t;
}

async function doDelete() {
  const t = deleting.value;
  if (!t || saving.value) return;
  saving.value = true;
  try {
    const res: any = await api('DELETE', `/dmonitor/tasks/${t.id}`);
    if (res?.code !== 0) {
      appToast.error(res?.msg || '删除失败');
      return;
    }
    deleting.value = null;
    if (sel.value?.id === t.id) closeSel();
    await load(true);
    appToast.ok('已删除策略');
  } catch {
    appToast.error('删除失败');
  } finally {
    saving.value = false;
  }
}

function openNew() {
  form.value = {
    id: 0,
    did: 0,
    domain: '',
    rr: '',
    recordid: '',
    type: 2,
    main_value: '',
    backup_value: '',
    checktype: 0,
    checkurl: '',
    tcpport: null,
    frequency: 60,
    cycle: 3,
    timeout: 2,
    remark: '',
    recordinfo: '',
  };
  records.value = [];
  recordsError.value = '';
  formTouched.value = false;
  editing.value = true;
  if (!domains.value.length) {
    api<any>('GET', '/dmonitor/domains', { cache: false })
      .then((res) => {
        if (res?.code === 0) domains.value = (res.data || []) as any[];
      })
      .catch(() => undefined);
  }
}

function openEdit(t: DmTask) {
  form.value = {
    id: t.id,
    did: t.did,
    domain: t.domain || '',
    rr: t.rr,
    recordid: String(t.recordid || ''),
    type: Number(t.type),
    main_value: String(t.main_value || ''),
    backup_value: String(t.backup_value || ''),
    checktype: Number(t.checktype || 0),
    checkurl: String(t.checkurl || ''),
    tcpport: t.tcpport == null ? null : Number(t.tcpport),
    frequency: Number(t.frequency || 60),
    cycle: Number(t.cycle || 3),
    timeout: Number(t.timeout || 2),
    remark: String(t.remark || ''),
    recordinfo: '',
  };
  formTouched.value = false;
  recordsError.value = '';
  editing.value = true;
}

function valueText(v: any): string {
  return Array.isArray(v) ? v.join(', ') : String(v ?? '');
}

async function onDomainChange() {
  records.value = [];
  form.value.recordid = '';
  form.value.rr = '';
  form.value.main_value = '';
  recordsError.value = '';
  if (!form.value.did) return;
  recordsLoading.value = true;
  try {
    const res: any = await api<any>('GET', `/domains/${form.value.did}/records?pagesize=100&page=1`, { cache: false });
    if (res?.code !== 0) {
      recordsError.value = res?.msg || '拉取解析记录失败';
      return;
    }
    records.value = res.data?.list || [];
    if (!records.value.length) recordsError.value = '这个域名下没有解析记录';
  } catch (e: any) {
    recordsError.value = e?.message || '拉取解析记录失败';
  } finally {
    recordsLoading.value = false;
  }
}

function onRecordChange() {
  const r = records.value.find((x) => String(x.RecordId) === String(form.value.recordid));
  if (!r) return;
  form.value.rr = String(r.Name ?? '');
  form.value.main_value = valueText(r.Value);
  form.value.recordinfo = JSON.stringify({ Line: r.Line ?? '', TTL: r.TTL ?? 0 });
}

const formError = computed(() => {
  const f = form.value;
  if (!f.id && !f.did) return '先选域名';
  if (!f.rr) return '先选一条解析记录';
  if (!f.recordid) return '缺少记录 ID';
  if (!String(f.main_value || '').trim()) return '主值不能为空';
  if (Number(f.checktype) === 2 && !String(f.checkurl || '').trim()) return 'HTTP 检测必须填检测 URL';
  if (Number(f.checktype) === 2 && !/^https?:\/\//i.test(String(f.checkurl || '').trim())) return '检测 URL 需以 http:// 或 https:// 开头';
  if (Number(f.type) === 2) {
    if (!String(f.backup_value || '').trim()) return '主备切换必须填备用值';
    if (f.backup_value.trim() === String(f.main_value).trim()) return '主值与备用值不能相同';
  }
  if (!Number.isInteger(Number(f.frequency)) || f.frequency < 1 || f.frequency > 86400) return '检测间隔需为 1-86400 秒';
  if (!Number.isInteger(Number(f.cycle)) || f.cycle < 1 || f.cycle > 100) return '确认次数需为 1-100';
  if (!Number.isInteger(Number(f.timeout)) || f.timeout < 1 || f.timeout > 3600) return '超时需为 1-3600 秒';
  if (Number(f.timeout) > Number(f.frequency)) return '超时不能大于检测间隔';
  if (f.checktype === 1 && f.tcpport != null && (!Number.isInteger(f.tcpport) || f.tcpport < 1 || f.tcpport > 65535)) return 'TCP 端口需为 1-65535';
  return '';
});

async function saveForm() {
  formTouched.value = true;
  if (formError.value) return;
  if (saving.value) return;
  saving.value = true;
  const f = form.value;
  try {
    const payload: any = {
      did: Number(f.did),
      rr: f.rr,
      recordid: String(f.recordid),
      type: Number(f.type),
      main_value: String(f.main_value).trim(),
      backup_value: String(f.backup_value || '').trim(),
      checktype: Number(f.checktype),
      checkurl: String(f.checkurl || '').trim(),
      tcpport: f.checktype === 1 ? (f.tcpport == null ? null : Number(f.tcpport)) : null,
      frequency: Number(f.frequency),
      cycle: Number(f.cycle),
      timeout: Number(f.timeout),
      remark: String(f.remark || '').trim(),
      recordinfo: f.recordinfo || '',
    };
    const res: any = f.id
      ? await api('PUT', `/dmonitor/tasks/${f.id}`, payload)
      : await api('POST', '/dmonitor/tasks', payload);
    if (res?.code !== 0) {
      appToast.error(res?.msg || '保存失败');
      return;
    }
    editing.value = false;
    await load(true);
    appToast.ok(f.id ? '已保存' : '策略已创建，下一次调度会开始检测');
  } catch (e: any) {
    appToast.error(e?.message || '保存失败');
  } finally {
    saving.value = false;
  }
}

load();
</script>

<style scoped>
.pb-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 结论带 */
.pb-brief {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 16px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
}
.pb-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 32%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.pb-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 6%, var(--surface));
}
.pb-brief-ico {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  color: var(--ok);
}
.pb-brief.danger .pb-brief-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.pb-brief.warn .pb-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.pb-brief-ico svg {
  width: 17px;
  height: 17px;
}
.pb-brief-t {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pb-brief-t b {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.pb-brief-t span {
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.5;
}
.pb-brief-go {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
}
.pb-brief-go:hover {
  color: var(--text);
  border-color: var(--line-3);
}
.pb-brief-go svg {
  width: 13px;
  height: 13px;
}

/* KPI */
.pb-page :deep(.kpi) {
  padding: 12px 14px;
}
.pb-page :deep(.kpi .k-l) {
  font-size: 11px;
  color: var(--text-3);
  display: flex;
  align-items: center;
  gap: 5px;
}
.pb-page :deep(.kpi .k-l svg) {
  width: 13px;
  height: 13px;
}
.pb-page :deep(.kpi .k-v) {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-top: 3px;
}
.pb-page :deep(.kpi .k-v i) {
  font-style: normal;
  font-size: 12px;
  color: var(--text-4);
  font-weight: 500;
  margin-left: 2px;
}
.pb-page :deep(.kpi .k-s) {
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 2px;
}

/* 布局 */
.pb-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 14px;
  align-items: start;
}
.pb-main {
  min-width: 0;
}
.pb-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.pb-seg {
  display: flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface);
}
.pb-seg button {
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-3);
  font-size: 11.5px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
}
.pb-seg button.on {
  background: var(--surface-3);
  color: var(--text);
}
.pb-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.pb-search {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 210px;
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface);
}
.pb-search svg {
  width: 13px;
  height: 13px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.pb-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 12px;
}
.pb-search-x {
  border: 0;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
  padding: 0;
  display: grid;
}
.pb-search-x svg {
  width: 12px;
  height: 12px;
}

/* 列表 */
.pb-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.pb-item {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 11px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-2) var(--ease), background var(--dur-2) var(--ease);
}
.pb-item:hover {
  border-color: var(--line-2);
  background: color-mix(in srgb, var(--text) 2%, var(--surface));
}
.pb-item.sel {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}
.pb-item.st-mismatch {
  border-left: 2px solid var(--danger);
}
.pb-item.st-timeout {
  border-left: 2px solid var(--warn);
}
.pb-item-main {
  flex: 1;
  min-width: 0;
}
.pb-item-top {
  display: flex;
  align-items: center;
  gap: 7px;
}
.pb-item-top b {
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pb-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--ok);
}
.pb-dot.mismatch {
  background: var(--danger);
}
.pb-dot.timeout {
  background: var(--warn);
}
.pb-dot.paused {
  background: var(--text-4);
}
.pb-type {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.05em;
  padding: 1px 4px;
  border-radius: 4px;
  border: 1px solid var(--line-2);
  color: var(--text-3);
  flex: 0 0 auto;
}
.pb-item-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
  font-size: 11px;
  color: var(--text-3);
  min-width: 0;
}
.pb-item-sub code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pb-item-sub .pb-expect {
  color: var(--text-4);
}
.pb-sep {
  color: var(--text-4);
  flex: 0 0 auto;
}
.pb-int {
  margin-left: 4px;
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}

.pb-verdict {
  flex: 0 0 64px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
}
.pb-verdict b,
.pb-verdict span {
  white-space: nowrap;
}
.pb-verdict b {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
}
.pb-verdict b i {
  font-style: normal;
  color: var(--text-4);
  font-size: 10px;
}
.pb-verdict span {
  font-size: 9.5px;
  color: var(--text-4);
}
.pb-when {
  flex: 0 0 92px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
}
.pb-when b {
  font-size: 10.5px;
  color: var(--text-3);
  font-weight: 500;
  white-space: nowrap;
}
.pb-when span {
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.pb-go {
  width: 13px;
  height: 13px;
  color: var(--text-4);
  flex: 0 0 auto;
}

.pb-skel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
}

/* 右栏 */
.pb-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.pb-card {
  padding: 13px 14px;
}
.pb-card-h {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.pb-card-h b {
  font-size: 12px;
  font-weight: 600;
}
.pb-hint {
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.pb-live {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  color: var(--text-4);
}
.pb-live i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--text-4);
}
.pb-live.on {
  color: var(--ok);
}
.pb-live.on i {
  background: var(--ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 16%, transparent);
}
.pb-engine {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 10px;
}
.pb-engine > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.pb-engine span {
  font-size: 10px;
  color: var(--text-4);
}
.pb-engine b {
  font-size: 12px;
  font-weight: 500;
}
.pb-engine-note {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--line);
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
}
.pb-side-empty {
  font-size: 11px;
  color: var(--text-4);
  padding: 6px 0 2px;
}
.pb-switches {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pb-switch {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 9px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-2);
  text-align: left;
  cursor: pointer;
}
.pb-switch:hover {
  border-color: var(--line-2);
}
.pb-switch-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pb-switch-top em {
  margin-left: auto;
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.pb-switch b {
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pb-switch > span {
  font-size: 10px;
  color: var(--text-4);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.pb-switch-tag {
  font-size: 9px;
  padding: 1px 5px;
  border-radius: 99px;
  white-space: nowrap;
}
.pb-switch-tag.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 13%, transparent);
}
.pb-switch-tag.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 14%, transparent);
}
.pb-switch-tag.muted {
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 6%, transparent);
}

.pb-attr {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.pb-attr-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pb-attr-line {
  flex: 0 0 26px;
  font-size: 10.5px;
  color: var(--text-3);
}
.pb-attr-row b {
  flex: 0 0 32px;
  text-align: right;
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 500;
}
.pb-attr-row b i {
  font-style: normal;
  font-size: 9px;
  color: var(--text-4);
}

/* 抽屉 */
.pb-pill {
  font-size: 9.5px;
  padding: 2px 7px;
  border-radius: 99px;
}
.pb-pill.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 13%, transparent);
}
.pb-pill.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}
.pb-pill.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 15%, transparent);
}
.pb-pill.muted {
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}

.pb-verdict-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 13px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--ok) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--ok) 20%, transparent);
  margin-bottom: 14px;
}
.pb-verdict-block.mismatch {
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
}
.pb-verdict-block.timeout {
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border-color: color-mix(in srgb, var(--warn) 22%, transparent);
}
.pb-verdict-block.paused {
  background: color-mix(in srgb, var(--text) 4%, transparent);
  border-color: var(--line);
}
.pb-verdict-block > span {
  font-size: 9.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.pb-verdict-block b {
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.55;
}

.pb-facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
  border-radius: 11px;
  overflow: hidden;
  margin-bottom: 16px;
}
.pb-facts > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 11px;
  background: var(--surface);
}
.pb-facts span {
  font-size: 10px;
  color: var(--text-4);
}
.pb-facts b {
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pb-facts b.mono {
  font-family: var(--font-mono);
  font-size: 11px;
}

.pb-sec {
  margin-bottom: 16px;
}
.pb-sec h4 {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 8px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-3);
  letter-spacing: 0.04em;
}
.pb-sec h4 em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  letter-spacing: 0;
}

.pb-timeline {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pb-tl {
  display: flex;
  gap: 9px;
}
.pb-tl-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  margin-top: 4px;
  flex: 0 0 auto;
  background: var(--text-4);
}
.pb-tl-dot.ok {
  background: var(--ok);
}
.pb-tl-dot.warn {
  background: var(--warn);
}
.pb-tl-b {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.pb-tl-top {
  display: flex;
  align-items: center;
  gap: 7px;
}
.pb-tl-top b {
  font-size: 11px;
  font-weight: 500;
}
.pb-tl-top em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}
.pb-tl-b p {
  margin: 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--text-2);
}

.pb-note {
  display: flex;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--info) 7%, transparent);
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.pb-note svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--info);
}

.spin {
  animation: pb-spin 1s linear infinite;
}
@keyframes pb-spin {
  to {
    transform: rotate(360deg);
  }
}
.pb-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 12px;
}
.pb-field > span {
  font-size: 10.5px;
  color: var(--text-3);
}
.pb-field input,
.pb-field select {
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--text);
  font-size: 12px;
  outline: 0;
}
.pb-field input:focus,
.pb-field select:focus {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}
.pb-err {
  margin: 7px 0 0;
  font-size: 10.5px;
  color: var(--danger);
}
.pb-form {
  display: flex;
  flex-direction: column;
}
.pb-form .pb-field:first-child {
  margin-top: 0;
}
.pb-form-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}


/* 响应式 */
/* 四格文字都短，中等宽度保持一行，避免 2×2 把列表挤到第二屏 */
@media (max-width: 1180px) and (min-width: 900px) {
  .pb-page :deep(.kpi-row) {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 1180px) {
  .pb-split {
    grid-template-columns: 1fr;
  }
  .pb-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .pb-side > .pb-card:last-child {
    grid-column: 1 / -1;
  }
}
@media (max-width: 860px) {
  .pb-side {
    grid-template-columns: 1fr;
  }
  .pb-side > .pb-card:last-child {
    grid-column: auto;
  }
  .pb-item {
    gap: 10px;
    padding: 10px 12px;
  }
  .pb-when {
    display: none;
  }
}
@media (max-width: 640px) {
  .pb-page :deep(.kpi-row) {
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .pb-page :deep(.kpi) {
    padding: 11px 12px;
  }
  .pb-page :deep(.kpi .k-v) {
    font-size: 21px;
  }
  .pb-toolbar {
    flex-direction: column;
    align-items: stretch;
    gap: 7px;
  }
  .pb-search {
    width: 100%;
  }
  .pb-seg {
    width: 100%;
  }
  .pb-seg button {
    flex: 1;
    justify-content: center;
  }
  .pb-brief {
    flex-wrap: wrap;
    align-items: flex-start;
    position: relative;
    padding-left: 48px;
  }
  .pb-brief-go {
    flex: 1 1 100%;
    justify-content: center;
    margin-top: 2px;
  }
  .pb-brief-ico {
    position: absolute;
    left: 14px;
    top: 13px;
  }
  .pb-brief-t {
    width: 100%;
  }
  .pb-brief-go {
    margin-left: 0;
  }
  .pb-item {
    flex-wrap: wrap;
  }
  .pb-verdict {
    flex: 0 0 auto;
  }
  .pb-go {
    display: none;
  }
  /* 六个字段都短，手机上保持两列，别把详情撑成一屏 */
  .pb-facts > div {
    padding: 8px 10px;
  }
  .pb-facts b {
    font-size: 11px;
  }
  .pb-form-2 {
    grid-template-columns: 1fr;
  }
}
/* ---------- 第 83 阶段：容灾策略模型新增 ---------- */
.pb-dot.ok { background: var(--ok); }
.pb-dot.failing { background: var(--warn); }
.pb-dot.switched { background: var(--danger); }
.pb-dot.off { background: var(--text-4); }
.pb-tl-dot.danger { background: var(--danger); }
.pb-verdict b { font-family: inherit; font-size: 12px; }
.pb-type-row { align-items: flex-start; }
.pb-type-row .pb-attr-line { flex: 0 0 58px; white-space: nowrap; }
.pb-type-note { font-size: 11px; line-height: 1.55; color: var(--text-3); }
.pb-kv {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 16px;
}
.pb-kv > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.pb-kv span { font-size: 10.5px; color: var(--text-4); }
.pb-kv b { font-size: 12px; font-weight: 500; color: var(--text); overflow-wrap: anywhere; }
.pb-form-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.pb-form-note { margin: 2px 0 0; font-size: 11.5px; line-height: 1.6; color: var(--text-3); }
.pb-runerr { color: var(--warn); }
.pb-del { color: var(--danger); }
@media (max-width: 640px) {
  .pb-form-3 { grid-template-columns: 1fr; }
  .pb-kv { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

/* ---------------- 阶段 9：解析容灾镜像骨架与错误态 ---------------- */
.pb-brief--mirror {
  align-items: center;
}
.pb-m-bico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex: 0 0 auto;
}
.pb-brief-t .pb-m-btitle {
  display: block;
  width: 190px;
  max-width: 70%;
  height: 12px;
}
.pb-m-bsub {
  display: block;
  width: 260px;
  max-width: 90%;
  height: 9px;
  margin-top: 7px;
}
.pb-m-bbtn {
  width: 82px;
  height: 26px;
  border-radius: 8px;
  flex: 0 0 auto;
}
.pb-m-kpi {
  display: inline-block;
  width: 40px;
  height: 24px;
  vertical-align: middle;
}
.pb-m-kpid {
  display: inline-block;
  width: 128px;
  height: 10px;
  vertical-align: middle;
}
.pb-item--mirror {
  cursor: default;
  pointer-events: none;
}
.pb-item--mirror .sk-b {
  display: inline-block;
  vertical-align: middle;
}
.pb-m-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.pb-m-name {
  width: 160px;
  max-width: 42%;
  height: 12px;
}
.pb-m-type {
  width: 54px;
  height: 16px;
  border-radius: 99px;
}
.pb-m-int {
  width: 140px;
  max-width: 34%;
  height: 10px;
}
.pb-item--mirror .pb-item-sub {
  display: flex;
  gap: 10px;
  margin-top: 8px;
}
.pb-m-sub {
  width: 110px;
  height: 9px;
}
.pb-m-sub.short {
  width: 58px;
}
.pb-item--mirror .pb-verdict,
.pb-item--mirror .pb-when {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.pb-m-verdict {
  width: 52px;
  height: 12px;
}
.pb-m-when {
  width: 44px;
  height: 10px;
}
.pb-m-go {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  flex: 0 0 auto;
}
.pb-mirror-logs .pb-tl-b {
  flex: 1;
  min-width: 0;
}
.pb-m-logdot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 auto;
  margin-top: 3px;
}
.pb-m-logline {
  display: block;
  width: 72%;
  height: 10px;
}
.pb-m-logtime {
  display: block;
  width: 90px;
  height: 8px;
  margin-top: 6px;
}
.pb-logerr {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 20%, transparent);
  color: var(--danger);
  font-size: 11px;
}
.pb-logerr svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.pb-logerr .btn {
  margin-left: auto;
}
.pb-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}

.pb-m-count {
  display: inline-block;
  width: 16px;
  height: 8px;
  margin-left: 4px;
  vertical-align: middle;
}
.pb-card--mirror {
  pointer-events: none;
}
.pb-card--mirror .sk-b {
  display: block;
}
.pb-m-sideh {
  width: 96px;
  height: 11px;
  margin-bottom: 14px;
}
.pb-m-siderow {
  width: 100%;
  height: 28px;
  margin-top: 8px;
  border-radius: 7px;
}
</style>
