<template>
  <section class="view is-active" data-view="tasks">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />自动化 / 任务中心</div>
        <h1>任务中心</h1>
        <p>集中查看容灾切换、优选 IP、解析检测、证书部署与预热刷新任务的运行状态。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新</AButton>
        <AuroraMenu :options="createOptions" @select="createTask">
          <button class="btn btn-primary"><AddOutline />新建任务</button>
        </AuroraMenu>
      </div>
    </div>

    <!-- ============ 调度结论 ============ -->
    <div v-if="firstLoading" class="tk-brief tk-brief--mirror" aria-busy="true" aria-label="正在加载调度结论">
      <div class="tk-brief-main">
        <span class="sk-b tk-m-bico" />
        <div style="flex: 1; min-width: 0">
          <span class="sk-b tk-m-btitle" />
          <span class="sk-b tk-m-bsub" />
        </div>
      </div>
      <div class="tk-brief-stats">
        <div v-for="n in 3" :key="n">
          <span class="sk-b tk-m-bstat" />
          <span class="sk-b tk-m-blab" />
        </div>
      </div>
    </div>
    <div v-else class="tk-brief" :class="briefTone">
      <div class="tk-brief-main">
        <span class="tk-brief-ico">
          <WarningOutline v-if="fleet.stalled || fleet.late" />
          <CheckmarkCircleOutline v-else />
        </span>
        <div>
          <b>{{ fleet.headline }}</b>
          <span>{{ cadenceLine(fleet) }}</span>
        </div>
      </div>
      <div class="tk-brief-stats">
        <div>
          <b :class="{ bad: fleet.punctual < 90 }">{{ fleet.punctual }}<em>%</em></b>
          <span>按时率</span>
        </div>
        <div>
          <b :class="{ bad: fleet.missed > 0 }">{{ fleet.missed }}</b>
          <span>漏执行</span>
        </div>
        <div>
          <b :class="{ bad: fleet.stalled > 0 }">{{ fleet.stalled }}</b>
          <span>已停止调度</span>
        </div>
      </div>
      <button v-if="fleet.stalled || fleet.late" class="btn btn-sm tk-brief-go" @click="focusBad">
        只看有问题的<ChevronForwardOutline />
      </button>
    </div>

    <!-- 首次加载失败：不能掉进「还没有自动化任务」的空态 -->
    <div v-if="loadFailed" class="card empty-state tk-loaderr">
      <WarningOutline />
      <div>任务数据加载失败</div>
      <span>没有取到任务列表与调度心跳；已有任务不受影响，请检查网络或服务后重试。</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="load(true)"><RefreshOutline />重新加载</AButton>
    </div>

    <template v-else>
    <!-- ============ 工具行 ============ -->
    <div class="tk-bar">
      <div class="seg tk-viewseg">
        <button :class="{ on: view === 'kind' }" @click="setView('kind')">按类型</button>
        <button :class="{ on: view === 'target' }" @click="setView('target')">按目标</button>
      </div>

      <div class="seg tk-stateseg">
        <button v-for="s in STATE_FILTERS" :key="s.key" :class="{ on: state === s.key }" @click="state = s.key">
          {{ s.label }}<em v-if="s.key !== 'all' && !firstLoading">{{ countOf(s.key) }}</em>
        </button>
      </div>

      <div class="input tk-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜索任务、目标或备注…" />
      </div>

      <button v-if="kw || state !== 'all' || kind !== 'all'" class="btn btn-sm btn-ghost" @click="clearFilter">清除</button>
      <span class="tk-count">
        <span v-if="firstLoading" class="sk-b tk-m-count" />
        <template v-else>{{ filtered.length }} 个任务</template>
      </span>
    </div>

    <!-- 类型快筛 -->
    <div class="tk-kinds">
      <button class="tk-kind" :class="{ on: kind === 'all' }" @click="kind = 'all'">
        全部<em v-if="!firstLoading">{{ tasks.length }}</em><span v-else class="sk-b tk-m-kindcount" />
      </button>
      <button
        v-for="k in KIND_ORDER"
        :key="k"
        class="tk-kind"
        :class="{ on: kind === k, bad: !firstLoading && kindBad[k] > 0 }"
        @click="kind = k"
      >
        <i :style="{ background: KIND_META[k].tone }" />{{ KIND_META[k].label }}
        <em v-if="!firstLoading">{{ kindCount[k] }}</em><span v-else class="sk-b tk-m-kindcount" />
        <b v-if="!firstLoading && kindBad[k]" class="tk-kind-bad">{{ kindBad[k] }}</b>
      </button>
    </div>

    <!-- ============ 按类型：表格 ============ -->
    <div v-if="view === 'kind'" class="card tk-tablecard">
      <!-- 首屏镜像骨架：同表头 8 列 × 8 行（勾选 / 任务 / 目标 / 调度 / 心跳 / 近 7 天 / 状态 / 操作） -->
      <table v-if="firstLoading" class="dtable fixed tk-table tk-mtable" aria-busy="true" aria-label="正在加载任务列表">
        <thead>
          <tr>
            <th class="tk-c-check"><span class="sk-b tk-m-check" /></th>
            <th>任务</th>
            <th class="hide-m tk-col-target" style="width: 152px">目标</th>
            <th class="hide-m" style="width: 126px">调度</th>
            <th style="width: 186px">心跳</th>
            <th class="hide-s tk-col-week" style="width: 112px">近 7 天</th>
            <th class="hide-m tk-col-state" style="width: 92px">状态</th>
            <th style="width: 76px" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="n in 8" :key="n">
            <td class="tk-c-check"><span class="sk-b tk-m-check" /></td>
            <td class="c-main">
              <div class="tk-name">
                <span class="sk-b tk-m-dot" />
                <div class="tk-name-txt">
                  <div class="tk-name-l1"><span class="sk-b tk-m-name" /><span class="sk-b tk-m-chip" /></div>
                  <div class="tk-name-l2"><span class="sk-b tk-m-sub" /><span class="sk-b tk-m-heart" /></div>
                </div>
              </div>
            </td>
            <td class="hide-m tk-col-target"><span class="sk-b tk-m-line" /></td>
            <td class="hide-m"><span class="sk-b tk-m-line short" /></td>
            <td class="tk-pulse-cell">
              <div class="tk-pulse tk-m-pulse">
                <div class="tk-pulse-top"><span class="sk-b tk-m-pulse-t" /></div>
                <div class="tk-pulse-line"><span class="sk-b tk-m-pbar" /></div>
                <span class="sk-b tk-m-pulse-s" />
              </div>
            </td>
            <td class="hide-s tk-col-week">
              <div class="tk-week"><span v-for="w in 7" :key="w" class="sk-b tk-m-beat" /></div>
            </td>
            <td class="hide-m tk-col-state"><span class="sk-b tk-m-state" /></td>
            <td class="c-actions"><span class="sk-b tk-m-act" /></td>
          </tr>
        </tbody>
      </table>

      <div v-else-if="!filtered.length" class="empty-state">
        <FlashOutline />
        <div>{{ tasks.length ? '没有匹配的任务' : '还没有自动化任务' }}</div>
        <span>{{ tasks.length ? '换个类型、状态或关键词' : '新建任务后，这里会显示调度心跳' }}</span>
        <button v-if="tasks.length" class="btn btn-sm" @click="clearFilter">清空筛选</button>
      </div>

      <table v-else class="dtable tk-table">
        <thead>
          <tr>
            <th class="tk-c-check">
              <button class="tk-check" :class="{ on: allPicked, half: somePicked }" @click="toggleAll">
                <CheckmarkDoneOutline v-if="allPicked" />
                <i v-else-if="somePicked" />
              </button>
            </th>
            <th>任务</th>
            <th class="hide-m tk-col-target" style="width: 152px">目标</th>
            <th class="hide-m" style="width: 126px">调度</th>
            <th style="width: 186px">心跳</th>
            <th class="hide-s tk-col-week" style="width: 112px">近 7 天</th>
            <th class="hide-m tk-col-state" style="width: 92px">状态</th>
            <th style="width: 76px" />
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="t in filtered"
            :key="t.key"
            v-row.plain
            :class="{ 'is-picked': picked.has(t.key), 'tk-off': !t.active, 'tk-flash': flashKey === t.key }"
            @click="selected = t"
          >
            <td class="tk-c-check" @click.stop>
              <button class="tk-check" :class="{ on: picked.has(t.key) }" @click="togglePick(t.key)">
                <CheckmarkDoneOutline v-if="picked.has(t.key)" />
              </button>
            </td>
            <td class="c-main" data-l="任务">
              <div class="tk-name">
                <span class="tk-dot" :style="{ background: KIND_META[t.kind].tone }" />
                <div class="tk-name-txt">
                  <div class="tk-name-l1">
                    <span class="n" :title="t.title">{{ t.title }}</span>
                    <span class="chip" :class="KIND_META[t.kind].cls">{{ KIND_META[t.kind].label }}</span>
                  </div>
                  <div class="tk-name-l2">
                    <span class="mono tk-m-target">{{ domainOf(t) }}</span>
                    <span class="tk-inline-state">
                      <i :style="{ background: HEALTH_META[healthOfTask(t).state].color }" />
                      {{ healthOfTask(t).label }}
                    </span>
                    <span
                      class="tk-m-heart"
                      :class="{ bad: healthOfTask(t).tone === 'danger', warn: healthOfTask(t).tone === 'warn' }"
                    >{{ healthOfTask(t).headline }}</span>
                  </div>
                </div>
              </div>
            </td>
            <td class="hide-m tk-col-target">
              <span class="mono tk-target" :title="t.target">{{ t.target }}</span>
            </td>
            <td class="hide-m">
              <span class="tk-sched" :title="t.schedule">{{ schedText(t) }}</span>
            </td>
            <td class="tk-pulse-cell" data-l="心跳">
              <div class="tk-pulse" :class="[healthOfTask(t).state, { 'is-bad': healthOfTask(t).tone === 'danger' }]">
                <div class="tk-pulse-top">
                  <b>{{ healthOfTask(t).headline }}</b>
                </div>
                <div class="tk-pulse-line">
                  <i :style="{ width: `${pulsePct(healthOfTask(t))}%` }" />
                </div>
                <span class="tk-pulse-sub">{{ healthOfTask(t).sub }}</span>
              </div>
            </td>
            <td class="hide-s tk-col-week">
              <div class="tk-week">
                <i
                  v-for="(b, i) in healthOfTask(t).beats"
                  :key="i"
                  :class="b.state"
                  :title="`${b.day} ${b.week} · ${b.note}`"
                />
              </div>
            </td>
            <td class="hide-m tk-col-state">
              <span class="chip" :class="healthOfTask(t).tone">
                <i class="g" />{{ healthOfTask(t).label }}
              </span>
            </td>
            <td class="c-actions" @click.stop>
              <div class="tk-rowacts">
                <button
                  class="icon-btn"
                  :class="{ 'is-busy': running === t.key }"
                  :disabled="running === t.key"
                  :title="running === t.key ? '正在触发' : '立即运行'"
                  @click="runTask(t)"
                >
                  <PlayOutline />
                </button>
                <button
                  class="icon-btn"
                  :class="{ 'is-busy': toggling === t.key }"
                  :disabled="toggling === t.key"
                  :title="t.active ? '暂停调度' : '恢复调度'"
                  @click="toggleTask(t)"
                >
                  <PauseOutline v-if="t.active" />
                  <PlayCircleOutline v-else />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- ============ 按目标：分组 ============ -->
    <div v-else class="tk-groups">
      <template v-if="firstLoading">
        <div v-for="n in 3" :key="n" class="card tk-group tk-group--mirror" aria-busy="true" aria-label="正在加载任务分组">
          <div class="tk-group-head">
            <span class="sk-b tk-m-gava" />
            <div class="tk-group-t">
              <span class="sk-b tk-m-gname" />
              <span class="sk-b tk-m-gsub" />
            </div>
            <span class="sk-b tk-m-gchip" />
          </div>
          <div class="tk-group-body">
            <div v-for="m in 3" :key="m" class="tk-grow tk-grow--mirror">
              <span class="sk-b tk-m-gdot" />
              <span class="tk-grow-name">
                <span class="sk-b tk-m-grow-n" />
                <span class="sk-b tk-m-grow-s" />
              </span>
              <span class="sk-b tk-m-grow-h" />
            </div>
          </div>
        </div>
      </template>
      <div v-else-if="!groups.length" class="card empty-state">
        <GlobeOutline />
        <div>没有匹配的域名</div>
        <span>换个状态或关键词</span>
      </div>
      <template v-else>
        <div v-for="g in groups" :key="g.key" class="card tk-group" :class="{ bad: g.worst === 'stalled' || g.worst === 'late' }">
          <div class="tk-group-head">
            <GlobeOutline />
            <div class="tk-group-t">
              <button v-if="groupDomainId(g)" class="linkbtn mono" @click.stop="router.push(`/v2/domains/${groupDomainId(g)}`)">{{ g.domain }}</button>
              <b v-else class="mono">{{ g.domain }}</b>
              <span>{{ g.summary }}</span>
            </div>
            <span class="chip" :class="HEALTH_META[g.worst].tone">{{ HEALTH_META[g.worst].label }}</span>
          </div>
          <div class="tk-group-body">
            <button
              v-for="t in g.tasks"
              :key="t.key"
              class="tk-grow"
              :class="{ 'is-picked': picked.has(t.key), off: !t.active }"
              @click="selected = t"
            >
              <span class="tk-dot" :style="{ background: KIND_META[t.kind].tone }" />
              <span class="tk-grow-name">
                <b>{{ t.title }}</b>
                <em>{{ KIND_META[t.kind].label }} · {{ t.schedule }}</em>
              </span>
              <span class="tk-grow-heart" :title="`${healthOfTask(t).headline} · ${healthOfTask(t).sub}`">
                <i :class="healthOfTask(t).state" />
                {{ healthOfTask(t).headline }}
              </span>
              <span class="tk-week mini">
                <i v-for="(b, i) in healthOfTask(t).beats" :key="i" :class="b.state" :title="`${b.day} · ${b.note}`" />
              </span>
            </button>
          </div>
        </div>
      </template>
    </div>

    <!-- ============ 批量条 ============ -->
    <transition name="tk-rise">
      <div v-if="picked.size" class="tk-bulk">
        <b>{{ picked.size }}</b>
        <span>个任务已选</span>
        <span class="tk-bulk-sep" />
        <AButton size="sm" :loading="bulkAct === 'on'" :disabled="!!bulkAct" @click="bulkActive(true)"><PlayCircleOutline />恢复调度</AButton>
        <AButton size="sm" :loading="bulkAct === 'off'" :disabled="!!bulkAct" @click="bulkActive(false)"><PauseCircleOutline />暂停调度</AButton>
        <AButton size="sm" variant="danger" :disabled="!!bulkAct" @click="askBulkDelete"><TrashOutline />删除</AButton>
        <button class="icon-btn tk-bulk-x" title="取消选择" :disabled="!!bulkAct" @click="picked = new Set()"><CloseOutline /></button>
      </div>
    </transition>
    </template>

    <!-- ============ 任务详情 ============ -->
    <AuroraDrawer
      v-if="selected && selHealth"
      :show="true"
      size="lg"
      :title="selected.title"
      :accent="KIND_META[selected.kind].tone"
      @update:show="(v: boolean) => !v && (selected = null)"
    >
      <template #icon><component :is="KIND_ICON[selected.kind]" /></template>
      <template #subtitle>
        {{ KIND_META[selected.kind].label }} · <code class="mono">{{ domainOf(selected) }}</code>
      </template>
          <!-- 心跳 -->
          <div class="tk-heart" :class="selHealth.tone">
            <div class="tk-heart-top">
              <span class="chip" :class="selHealth.tone">
                <i class="g" />{{ selHealth.label }}
              </span>
              <span v-if="!selected.active" class="chip neutral">调度已关</span>
              <span v-if="selHealth.score !== null" class="tk-heart-score">近 7 天 {{ selHealth.score }}%</span>
            </div>
            <b class="tk-heart-big">{{ selHealth.headline }}</b>
            <span class="tk-heart-sub">{{ selHealth.sub }}</span>
            <div class="tk-heart-bar"><i :style="{ width: `${pulsePct(selHealth)}%` }" /></div>
          </div>

          <!-- 为什么 -->
          <div class="tk-reason" :class="selHealth.tone">
            <InformationCircleOutline />
            <p>{{ selHealth.reason }}</p>
          </div>

          <!-- 7 天 -->
          <div class="tk-sec">
            <h4>
              近 7 天节奏
              <em>{{ selHealth.score === null ? '无固定周期' : `${selHealth.success}/${selHealth.success + selHealth.partial + selHealth.failed + selHealth.missed} 按时` }}</em>
            </h4>
            <!-- 7 格全是「没在跑 / 无记录」时，画出来只是一排空格子。
                 那种情况占位不如给一句话：停用任务的心跳没有信息量 -->
            <p v-if="beatsBlank" class="tk-cover tk-cover-lead">
              该任务暂无执行节奏：已暂停调度，或恢复后尚无执行记录。
            </p>
            <div v-else class="tk-days">
              <div v-for="(b, i) in selHealth.beats" :key="i" class="tk-day" :class="b.state">
                <span>{{ b.week }}</span>
                <i />
                <em>{{ b.day.replace('-', '/') }}</em>
                <b>{{ dayShort(b.state) }}</b>
              </div>
            </div>
            <div v-if="!beatsBlank" class="tk-legend">
              <span><i class="success" />成功</span>
              <span><i class="partial" />部分</span>
              <span><i class="failed" />失败</span>
              <span><i class="missed" />漏执行</span>
              <span><i class="off" />未运行</span>
              <span><i class="none" />无记录</span>
            </div>
            <!-- 覆盖率必须写出来：一栏灰格不加解释，会读成「这些天它一直没跑」 -->
            <p v-if="coverText && !beatsBlank" class="tk-cover">{{ coverText }}</p>
          </div>

          <!-- 参数 -->
          <div class="tk-sec">
            <h4>调度与目标</h4>
            <div class="tk-kv"><span>调度</span><b>{{ selected.schedule }}</b></div>
            <div class="tk-kv"><span>目标</span><b class="mono">{{ selected.target }}</b></div>
            <div class="tk-kv"><span>上次运行</span><b class="mono">{{ selected.lastRun || '从未运行' }}</b></div>
            <div class="tk-kv"><span>下次运行</span><b class="mono">{{ selected.nextRun || '—' }}</b></div>
            <div v-if="selHealth.periodMin" class="tk-kv">
              <span>周期</span>
              <b>{{ periodText(selHealth.periodMin) }}<em v-if="selHealth.missedRuns"> · 已欠 {{ selHealth.missedRuns }} 次</em></b>
            </div>
            <div v-if="selected.detail" class="tk-kv"><span>备注</span><b>{{ selected.detail }}</b></div>
          </div>

          <!-- 同域名 -->
          <div v-if="siblings.length" class="tk-sec">
            <h4>同一域名下的其它自动化 <em>{{ siblings.length }}</em></h4>
            <div class="tk-sibs">
              <button v-for="s in siblings" :key="s.key" @click="selected = s">
                <i :style="{ background: KIND_META[s.kind].tone }" />
                <b>{{ s.title }}</b>
                <span class="chip" :class="healthOfTask(s).tone">{{ healthOfTask(s).label }}</span>
              </button>
            </div>
            <p class="tk-tip">同一域名下的自动化通常相互配合，如切换解析、刷新缓存与部署证书。任一任务停止都可能导致配置未生效，请一并检查。</p>
          </div>


          <div class="tk-danger">
            <button class="linkbtn danger" @click="askDelete(selected)"><TrashOutline />删除这个任务</button>
          </div>
      <template #foot>
        <AButton size="sm" :disabled="running === selected.key" @click="openEdit(selected)"><CreateOutline />编辑参数</AButton>
        <AButton size="sm" :disabled="running === selected.key" @click="openClone(selected)"><CopyOutline />克隆</AButton>
        <span class="tk-foot-spacer" />
        <AButton @click="selected = null">关闭</AButton>
        <AButton variant="primary" :loading="running === selected.key" :disabled="running === selected.key" @click="runTask(selected)">
          <PlayOutline />立即运行
        </AButton>
      </template>
    </AuroraDrawer>

    <TaskEditModal
      v-if="editing"
      :kind="editing.kind"
      :task="editing.task"
      :clone-from="editing.cloneFrom || null"
      :prefill="editing.prefill"
      @close="editing = null"
      @saved="onSaved"
    />

    <ConfirmDialog
      v-if="pendingDelete"
      danger
      title="删除这个任务？"
      :subtitle="pendingDelete.title"
      :message="`「${pendingDelete.title}」的调度规则与参数会一并删除，已产生的运行记录保留。`"
      confirm-text="删除任务"
      :busy="deleting"
      hint="删除后无法恢复"
      @close="pendingDelete = null"
      @confirm="doDelete"
    />

    <ConfirmDialog
      v-if="bulkDelete"
      danger
      :title="`删除这 ${picked.size} 个任务？`"
      :message="`这些任务的调度与参数将一并删除。其中 ${pickedActiveCount} 个任务处于启用状态，删除后其自动化将停止运行。`"
      confirm-text="全部删除"
      :busy="deleting"
      hint="运行记录会保留"
      @close="bulkDelete = false"
      @confirm="doBulkDelete"
    />
  </section>
</template>

<script setup lang="ts">
import AuroraMenu from '../components/AuroraMenu.vue';
import { toast } from '../toast';
import AButton from '../components/AButton.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AddOutline,
  CheckmarkCircleOutline,
  CheckmarkDoneOutline,
  ChevronForwardOutline,
  CloseOutline,
  CloudUploadOutline as UploadIcon,
  CopyOutline,
  CreateOutline,
  FlashOutline,
  FlashOutline as FlashIcon,
  GlobeOutline,
  InformationCircleOutline,
  LayersOutline as LayersIcon,
  PauseCircleOutline,
  PauseOutline,
  PlayCircleOutline,
  PlayOutline,
  PulseOutline as PulseIcon,
  RefreshOutline,
  SearchOutline,
  ShieldCheckmarkOutline as ShieldIcon,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import TaskEditModal from '../components/TaskEditModal.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import {
  deleteTaskById,
  fetchTasks,
  KIND_META,
  KIND_ORDER,
  runTaskNow,
  setTaskActive,
  type TaskKind,
  type TaskVM,
} from '../tasks';
import { vSheet } from '../sheet';
import { vRow } from '../a11y';
import {
  cadenceLine,
  decodeBeats,
  domainOf,
  fleetOf,
  groupByDomain,
  healthOf,
  HEALTH_META,
  type BeatState,
  type HealthState,
  type TaskHealth,
} from '../taskHealth';

const router = useRouter();
const route = useRoute();

const tasks = ref<TaskVM[]>([]);
const healthMap = ref<Map<string, TaskHealth>>(new Map());
const weekDays = ref<string[]>([]);
/** 逐日记录的覆盖率说明。空字符串表示 7 天全有记录，不用提 */
const coverText = ref('');
/** 7 格全是「未运行 / 无记录」：画格子没意义，抽屉里改说一句话 */
const beatsBlank = computed(() =>
  (selHealth.value?.beats || []).every((b) => b.state === 'off' || b.state === 'none'),
);
const rawBeats = ref<Record<string, { code: string; times: string[] }>>({});
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !tasks.value.length && !firstLoading.value);
const running = ref('');
const toggling = ref('');
const bulkAct = ref<'' | 'on' | 'off'>('');
/** 刚操作过的那一行：列表按状态重排后它会跳走，闪一下让人跟得上 */
const flashKey = ref('');
let flashTimer: number | undefined;
const selected = ref<TaskVM | null>(null);
const editing = ref<{ kind: TaskKind; task: TaskVM | null; cloneFrom?: TaskVM | null; prefill?: Record<string, any> } | null>(null);
const pendingDelete = ref<TaskVM | null>(null);
const bulkDelete = ref(false);
const deleting = ref(false);

const picked = ref<Set<string>>(new Set());
const view = ref<'kind' | 'target'>((localStorage.getItem('dnsmgr_task_view') as 'kind' | 'target') || 'kind');
const kind = ref<'all' | TaskKind>('all');
const state = ref<'all' | 'bad' | 'healthy' | 'paused' | 'passive'>('all');
const kw = ref('');

const STATE_FILTERS = [
  { key: 'all' as const, label: '全部' },
  { key: 'bad' as const, label: '有问题' },
  { key: 'healthy' as const, label: '按计划' },
  { key: 'paused' as const, label: '已暂停' },
  { key: 'passive' as const, label: '事件触发' },
];

const createOptions = KIND_ORDER.map((k) => ({ label: `新建${KIND_META[k].label}任务`, key: k }));

const KIND_ICON: Record<TaskKind, any> = {
  switch: ShieldIcon,
  optimize: FlashIcon,
  check: PulseIcon,
  deploy: UploadIcon,
  preheat: LayersIcon,
};

/* ---------------- 心跳 ---------------- */
function healthOfTask(t: TaskVM): TaskHealth {
  return healthMap.value.get(t.key) || healthOf(t, Date.now(), []);
}

function recompute(t: TaskVM) {
  const raw = rawBeats.value[t.key];
  const now = Date.now();
  const next = new Map(healthMap.value);
  next.set(t.key, healthOf(t, now, decodeBeats(raw?.code, now, raw?.times, weekDays.value.length ? weekDays.value : undefined)));
  healthMap.value = next;
}

const healthList = computed(() => tasks.value.map((t) => healthOfTask(t)));
const fleet = computed(() => fleetOf(healthList.value));

const briefTone = computed(() => {
  if (fleet.value.stalled) return 'danger';
  if (fleet.value.late || fleet.value.punctual < 95) return 'warn';
  return 'ok';
});

/* ---------------- 计数 ---------------- */
const kindCount = computed(() => {
  const out = {} as Record<TaskKind, number>;
  KIND_ORDER.forEach((k) => (out[k] = tasks.value.filter((t) => t.kind === k).length));
  return out;
});
const kindBad = computed(() => {
  const out = {} as Record<TaskKind, number>;
  KIND_ORDER.forEach((k) => {
    out[k] = tasks.value.filter((t) => {
      if (t.kind !== k) return false;
      const s = healthOfTask(t).state;
      return s === 'stalled' || s === 'late';
    }).length;
  });
  return out;
});

function hitState(t: TaskVM, s: typeof state.value) {
  const st = healthOfTask(t).state;
  if (s === 'bad') return st === 'stalled' || st === 'late';
  if (s === 'healthy') return st === 'healthy';
  if (s === 'paused') return st === 'paused';
  if (s === 'passive') return st === 'event' || st === 'once' || st === 'pending';
  return true;
}

function countOf(s: typeof state.value) {
  return tasks.value.filter((t) => hitState(t, s)).length;
}

const SEVERITY: Record<HealthState, number> = { stalled: 5, late: 4, pending: 2, paused: 1, once: 1, healthy: 0, event: 0 };

const filtered = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return tasks.value
    .filter((t) => {
      if (kind.value !== 'all' && t.kind !== kind.value) return false;
      if (!hitState(t, state.value)) return false;
      if (q && !`${t.title} ${t.target} ${t.detail || ''} ${domainOf(t)}`.toLowerCase().includes(q)) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      const d = SEVERITY[healthOfTask(b).state] - SEVERITY[healthOfTask(a).state];
      if (d) return d;
      const k = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
      if (k) return k;
      return a.title.localeCompare(b.title);
    });
});

const groups = computed(() => {
  const map = new Map<string, TaskHealth>();
  filtered.value.forEach((t) => map.set(t.key, healthOfTask(t)));
  return groupByDomain(filtered.value, map);
});

function groupDomainId(g: { tasks: TaskVM[] }) {
  for (const t of g.tasks) {
    const did = Number((t.raw as any)?.did || (t.raw as any)?.domain_id || 0);
    if (did > 0) return did;
  }
  return 0;
}

/* ---------------- 选择 ---------------- */
const allPicked = computed(() => filtered.value.length > 0 && filtered.value.every((t) => picked.value.has(t.key)));
const somePicked = computed(() => filtered.value.some((t) => picked.value.has(t.key)) && !allPicked.value);

function togglePick(key: string) {
  const next = new Set(picked.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  picked.value = next;
}
function toggleAll() {
  const next = new Set(picked.value);
  if (allPicked.value) filtered.value.forEach((t) => next.delete(t.key));
  else filtered.value.forEach((t) => next.add(t.key));
  picked.value = next;
}
const pickedActiveCount = computed(() => tasks.value.filter((t) => picked.value.has(t.key) && t.active).length);

/* ---------------- 数据 ---------------- */
async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const [list, res] = await Promise.all([
      fetchTasks(),
      api<any>('GET', '/tasks/health', undefined, { cache: false, force }).catch(() => null),
    ]);
    const payload = (res as any)?.data ?? res;
    const beats: Record<string, { code: string; times: string[] }> = payload?.beats || {};
    const days: string[] = payload?.days || [];
    const now = Date.now();

    rawBeats.value = beats;
    weekDays.value = days;

    const recorded = Number(payload?.recordedDays || 0);
    const since = String(payload?.sinceDay || '');
    coverText.value =
      recorded >= days.length
        ? ''
        : recorded > 0
          ? `逐日记录从 ${since.slice(5).replace('-', '/')} 开始，更早的格子没有依据，只能记「无记录」。`
          : '还没有逐日记录：从今天起每次执行留一行，满 7 天后这一栏才是完整的。';

    const map = new Map<string, TaskHealth>();
    list.forEach((t) => {
      const b = beats[t.key];
      map.set(t.key, healthOf(t, now, decodeBeats(b?.code, now, b?.times, days.length ? days : undefined)));
    });

    tasks.value = list;
    healthMap.value = map;
    loadedOnce.value = true;
    loadError.value = false;

    // 选中项要重新指向新对象，否则抽屉里显示的是旧快照
    const key = selected.value?.key;
    selected.value = key ? list.find((t) => t.key === key) || null : null;
    // 已删除的任务不能留在选择集里
    const alive = new Set(list.map((t) => t.key));
    picked.value = new Set([...picked.value].filter((k) => alive.has(k)));
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
      tasks.value = [];
      healthMap.value = new Map();
    } else if (!silent) {
      toast.error('刷新失败，当前显示的是上一次的任务列表');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
  openFocused();
}
function openFocused() {
  const key = String(route.query.focus || '');
  if (key) {
    const hit = tasks.value.find((t) => t.key === key);
    if (hit) nextTick(() => (selected.value = hit));
    return;
  }
  const fresh = String(route.query.new || '');
  if (fresh && KIND_ORDER.includes(fresh as TaskKind)) {
    const did = Number(route.query.did || 0);
    nextTick(() => (editing.value = { kind: fresh as TaskKind, task: null, prefill: did ? { did } : undefined }));
  }
}

/* ---------------- 操作 ---------------- */
async function runTask(t: TaskVM) {
  if (running.value || toggling.value === t.key) return;
  running.value = t.key;
  try {
    t.lastRun = await runTaskNow(t);
    if (t.active) {
      t.status = 'ok';
      t.statusText = '已执行';
    }
    toast.ok(`已触发「${t.title}」`);
    markFlash(t.key);
    // 后端会顺手把「下次运行」往后推；不重新拉一次，这一行会一直停在「本该跑」
    await load(true, true);
  } catch (e: any) {
    toast.error(e?.message || '触发失败');
  } finally {
    running.value = '';
  }
}

async function toggleTask(t: TaskVM) {
  if (toggling.value || running.value === t.key) return;
  const target = !t.active;
  toggling.value = t.key;
  try {
    await setTaskActive(t, target);
    t.active = target;
    recompute(t);
    toast.ok(target ? '已恢复调度' : '已暂停调度');
    markFlash(t.key);
    await load(true, true);
  } catch (e: any) {
    toast.error(e?.message || '操作失败');
  } finally {
    toggling.value = '';
  }
}

/** 批量写操作限并发，避免一次选中上百个任务时瞬间打满连接/触发限流。 */
async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let next = 0;
  const lanes = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(lanes);
}

async function bulkActive(active: boolean) {
  if (bulkAct.value) return;
  const list = tasks.value.filter((t) => picked.value.has(t.key) && t.active !== active);
  if (!list.length) {
    toast.info(active ? '选中的任务均已启用' : '选中的任务均已暂停');
    return;
  }
  bulkAct.value = active ? 'on' : 'off';
  const fails: string[] = [];
  try {
    await runPool(list, 4, async (t) => {
        try {
          await setTaskActive(t, active);
          t.active = active;
          recompute(t);
        } catch {
          fails.push(t.title);
        }
    });
    if (fails.length) toast.warn(`${list.length - fails.length} 个已${active ? '恢复' : '暂停'}，${fails.length} 个失败`);
    else toast.ok(`${list.length} 个任务已${active ? '恢复调度' : '暂停调度'}`);
    await load(true, true);
  } finally {
    bulkAct.value = '';
  }
}

function markFlash(key: string) {
  flashKey.value = key;
  if (flashTimer) window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => {
    if (flashKey.value === key) flashKey.value = '';
    flashTimer = undefined;
  }, 2400);
}

function askDelete(t: TaskVM) {
  pendingDelete.value = t;
}
function askBulkDelete() {
  bulkDelete.value = true;
}

async function doDelete() {
  const t = pendingDelete.value;
  if (!t || deleting.value) return;
  deleting.value = true;
  try {
    await deleteTaskById(t.kind, t.id);
    toast.ok(`已删除「${t.title}」`);
    if (selected.value?.key === t.key) selected.value = null;
    pendingDelete.value = null;
    await load(true, true);
  } catch (e: any) {
    toast.error(e?.message || '删除失败');
  } finally {
    deleting.value = false;
  }
}

async function doBulkDelete() {
  if (deleting.value) return;
  deleting.value = true;
  const list = tasks.value.filter((t) => picked.value.has(t.key));
  const selKey = selected.value?.key;
  const fails: string[] = [];
  await runPool(list, 4, async (t) => {
    try {
      await deleteTaskById(t.kind, t.id);
    } catch {
      fails.push(t.title);
    }
  });
  deleting.value = false;
  bulkDelete.value = false;
  picked.value = new Set();
  if (selKey && list.some((t) => t.key === selKey)) selected.value = null;
  toast[fails.length ? 'warn' : 'ok'](
    fails.length ? `删了 ${list.length - fails.length} 个，${fails.length} 个失败` : `已删除 ${list.length} 个任务`,
  );
  await load(true, true);
}

function openEdit(t: TaskVM) {
  editing.value = { kind: t.kind, task: t };
}
function openClone(t: TaskVM) {
  editing.value = { kind: t.kind, task: null, cloneFrom: t };
}
function createTask(k: TaskKind) {
  editing.value = { kind: k, task: null };
}

async function onSaved() {
  const created = editing.value && !editing.value.task ? editing.value.kind : '';
  const isClone = !!editing.value?.cloneFrom;
  await load(true, true);
  if (created) kind.value = created;
  if (isClone) selected.value = null;
}

/* ---------------- 展示 ---------------- */
function setView(v: 'kind' | 'target') {
  view.value = v;
  localStorage.setItem('dnsmgr_task_view', v);
}
function focusBad() {
  state.value = 'bad';
  kind.value = 'all';
}
function clearFilter() {
  kw.value = '';
  kind.value = 'all';
  state.value = 'all';
}

/** 本轮周期走了多少——超过 100% 就是该跑没跑，条要顶满 */
function pulsePct(h: TaskHealth) {
  if (!h.periodMin) return 0;
  if (h.state === 'paused') return 0;
  if (h.lagMin > 0) return 100;
  const used = 1 + h.lagMin / h.periodMin;
  return Math.max(4, Math.min(100, Math.round(used * 100)));
}

function schedText(t: TaskVM) {
  // 「证书签发 / 续期后触发」在 126px 里会被截成半句话，表格里给短版
  return t.kind === 'deploy' ? '证书事件触发' : t.schedule;
}

function periodText(min: number) {
  if (min >= 10080) return Math.round(min / 10080) === 1 ? '每周' : `每 ${Math.round(min / 10080)} 周`;
  if (min >= 1440) return Math.round(min / 1440) === 1 ? '每天' : `每 ${Math.round(min / 1440)} 天`;
  if (min >= 60) return Math.round(min / 60) === 1 ? '每小时' : `每 ${Math.round(min / 60)} 小时`;
  return `每 ${min} 分钟`;
}

function dayShort(s: BeatState) {
  if (s === 'success') return '完成';
  if (s === 'partial') return '部分';
  if (s === 'failed') return '失败';
  if (s === 'missed') return '漏执行';
  if (s === 'none') return '无记录';
  return '—';
}

const siblings = computed(() => {
  const t = selected.value;
  if (!t) return [] as TaskVM[];
  const d = domainOf(t);
  return tasks.value.filter((x) => x.key !== t.key && domainOf(x) === d);
});

const selHealth = computed<TaskHealth | null>(() => (selected.value ? healthOfTask(selected.value) : null));

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (selected.value) selected.value = null;
    else if (picked.value.size) picked.value = new Set();
  }
}

// 从调度日历 / 域名工作台跳进来
watch(
  () => [route.query.focus, route.query.new],
  () => openFocused(),
);

onMounted(() => {
  window.addEventListener('keydown', onKey);
  // 老链接 /v2/tasks?tab=runs 直接转到运行记录
  if (route.query.tab === 'runs') router.replace('/v2/runs');
  load();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  if (flashTimer) window.clearTimeout(flashTimer);
});
</script>

<style scoped>
/* ---------------- 结论带 ---------------- */
.tk-brief {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 14px 16px;
  border-radius: 13px;
  border: 1px solid var(--line);
  background: var(--surface);
  margin-bottom: 14px;
  position: relative;
  overflow: hidden;
}
.tk-brief::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--ok);
}
.tk-brief.warn::before {
  background: var(--warn);
}
.tk-brief.danger::before {
  background: var(--danger);
}
.tk-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 24%, var(--line));
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 6%, transparent), transparent 55%), var(--surface);
}
.tk-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 22%, var(--line));
}
.tk-brief-main {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  min-width: 0;
  flex: 1;
}
.tk-brief-ico {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: color-mix(in srgb, var(--ok) 13%, transparent);
  color: var(--ok);
}
.tk-brief.warn .tk-brief-ico {
  background: color-mix(in srgb, var(--warn) 13%, transparent);
  color: var(--warn);
}
.tk-brief.danger .tk-brief-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.tk-brief-ico svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.tk-brief-main b {
  display: block;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--text);
}
.tk-brief-main span {
  display: block;
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.tk-brief-stats {
  display: flex;
  gap: 20px;
  flex: 0 0 auto;
  padding-left: 18px;
  border-left: 1px solid var(--line);
}
.tk-brief-stats > div {
  text-align: right;
}
.tk-brief-stats b {
  display: block;
  font-family: var(--font-mono);
  font-size: 19px;
  line-height: 1.1;
  color: var(--text);
  font-weight: 600;
}
.tk-brief-stats b em {
  font-style: normal;
  font-size: 11px;
  color: var(--text-4);
  margin-left: 1px;
}
.tk-brief-stats b.bad {
  color: var(--danger);
}
.tk-brief-stats span {
  font-size: 10px;
  color: var(--text-4);
  letter-spacing: 0.02em;
}
.tk-brief-go {
  flex: 0 0 auto;
}
.tk-brief-go svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}

/* ---------------- 工具行 ---------------- */
.tk-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.tk-viewseg {
  flex: 0 0 auto;
}
.tk-stateseg button em {
  font-style: normal;
  margin-left: 5px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.tk-stateseg button.on em {
  color: var(--accent);
}
.tk-search {
  width: 236px;
  margin-left: auto;
}
.tk-count {
  font-size: 11px;
  color: var(--text-4);
  white-space: nowrap;
}

/* 类型快筛 */
.tk-kinds {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.tk-kind {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 27px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-3);
  font-size: 11.5px;
  cursor: pointer;
  position: relative;
}
.tk-kind:hover {
  border-color: var(--line-2);
  color: var(--text-2);
}
.tk-kind.on {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border-color: color-mix(in srgb, var(--accent) 30%, transparent);
  color: var(--accent);
}
.tk-kind i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.tk-kind em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.tk-kind.on em {
  color: var(--accent);
}
.tk-kind-bad {
  font-size: 9px;
  font-weight: 600;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 7px;
  background: var(--danger);
  color: #fff;
  display: grid;
  place-items: center;
  font-family: var(--font-mono);
}

/* ---------------- 表格 ---------------- */
.tk-tablecard {
  padding: 2px 0 0;
  overflow: hidden;
}
.tk-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}
.tk-table thead th {
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-4);
  padding: 9px 10px;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
  text-align: left;
}
.tk-table tbody td {
  padding: 9px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
  vertical-align: middle;
}
.tk-table tbody tr:last-child td {
  border-bottom: 0;
}
.tk-table tbody tr {
  cursor: pointer;
  transition: background 0.14s ease;
}
.tk-table tbody tr:hover {
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.tk-table tbody tr.is-picked {
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.tk-table tbody tr.tk-flash {
  animation: tk-flash 1.2s ease 2;
}
@keyframes tk-flash {
  0%,
  100% {
    background: transparent;
  }
  40% {
    background: color-mix(in srgb, var(--accent) 13%, transparent);
  }
}
.tk-table tbody tr.tk-off td:not(.tk-c-check) {
  opacity: 0.62;
}
.tk-c-check {
  width: 34px;
  padding-left: 14px !important;
}
.tk-check {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  border: 1px solid var(--line-2);
  background: transparent;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: transparent;
  padding: 0;
}
.tk-check:hover {
  border-color: var(--accent);
}
.tk-check.on {
  background: var(--accent);
  border-color: var(--accent);
  color: #04160f;
}
.tk-check.half {
  border-color: var(--accent);
}
.tk-check.half i {
  width: 7px;
  height: 2px;
  border-radius: 1px;
  background: var(--accent);
}
.tk-check svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 3;
}

.tk-name {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.tk-dot {
  width: 3px;
  height: 28px;
  border-radius: 2px;
  flex: 0 0 auto;
  opacity: 0.9;
}
.tk-name-txt {
  min-width: 0;
}
.tk-name-l1 {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.tk-name-l1 .n {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-name-l1 .chip {
  flex: 0 0 auto;
  font-size: 9px;
  padding: 1px 5px;
}
.tk-name-l2 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
.tk-m-target {
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-inline-state {
  display: none;
  align-items: center;
  gap: 4px;
  font-size: 9.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.tk-inline-state i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}
.tk-m-heart {
  display: none;
  font-size: 10px;
  color: var(--text-3);
  white-space: nowrap;
}
.tk-m-heart.bad {
  color: var(--danger);
}
.tk-m-heart.warn {
  color: var(--warn);
}
.tk-target {
  display: block;
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 148px;
}
.tk-sched {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 心跳 */
.tk-pulse b {
  display: block;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-pulse-line {
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  margin: 4px 0 3px;
  overflow: hidden;
}
.tk-pulse-line i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--ok);
  transition: width 0.3s ease;
}
.tk-pulse-sub {
  display: block;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-pulse.late .tk-pulse-line i {
  background: var(--warn);
}
.tk-pulse.stalled .tk-pulse-line i {
  background: var(--danger);
}
.tk-pulse.stalled b {
  color: var(--danger);
}
.tk-pulse.paused .tk-pulse-line,
.tk-pulse.event .tk-pulse-line,
.tk-pulse.once .tk-pulse-line,
.tk-pulse.pending .tk-pulse-line {
  display: none;
}
.tk-pulse.paused b,
.tk-pulse.event b {
  color: var(--text-3);
  font-weight: 400;
}
.tk-pulse.is-bad b {
  color: var(--danger);
  font-weight: 500;
}

/* 7 天格子 */
.tk-week {
  display: flex;
  gap: 2.5px;
}
.tk-week i {
  width: 10px;
  height: 15px;
  border-radius: 2.5px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
}
.tk-week i.success {
  background: color-mix(in srgb, var(--ok) 72%, transparent);
}
.tk-week i.partial {
  background: color-mix(in srgb, var(--warn) 76%, transparent);
}
.tk-week i.failed {
  background: color-mix(in srgb, var(--danger) 76%, transparent);
}
.tk-week i.missed {
  background: color-mix(in srgb, var(--violet) 18%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--violet) 70%, transparent);
}
.tk-week i.none {
  /* 无记录：画一个空心格子。实心灰会被读成「跑过但失败了」，虚线才说明「这里本来该有东西」 */
  background: transparent;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 14%, transparent);
}

.tk-week.mini i {
  width: 8px;
  height: 11px;
}

.tk-rowacts {
  display: flex;
  gap: 2px;
  justify-content: flex-end;
}
.tk-rowacts .icon-btn {
  width: 26px;
  height: 26px;
}
.tk-rowacts .icon-btn svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}

/* ---------------- 按目标 ---------------- */
.tk-groups {
  display: grid;
  gap: 10px;
}
.tk-group {
  padding: 0;
  overflow: hidden;
}
.tk-group-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 11px 13px;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 1.6%, transparent);
}
.tk-group.bad .tk-group-head {
  background: color-mix(in srgb, var(--danger) 4%, transparent);
}
.tk-group-head svg {
  width: 14px;
  height: 14px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.8;
  flex: 0 0 auto;
}
.tk-group-t {
  min-width: 0;
  flex: 1;
}
.tk-group-t b {
  display: block;
  font-size: 12.5px;
  color: var(--text);
  font-weight: 500;
}
.tk-group-t span {
  font-size: 10px;
  color: var(--text-4);
}
.tk-group-body {
  padding: 4px;
}
.tk-grow {
  display: grid;
  grid-template-columns: 3px minmax(0, 1fr) 150px 96px;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: var(--text-2);
}
.tk-grow:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.tk-grow.is-picked {
  background: color-mix(in srgb, var(--accent) 7%, transparent);
}
.tk-grow.off {
  opacity: 0.6;
}
.tk-grow .tk-dot {
  height: 22px;
}
.tk-grow-name {
  min-width: 0;
}
.tk-grow-name b {
  display: block;
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-grow-name em {
  display: block;
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-grow-heart {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
}
.tk-grow-heart i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ok);
  flex: 0 0 auto;
}
.tk-grow-heart i.late {
  background: var(--warn);
}
.tk-grow-heart i.stalled {
  background: var(--danger);
}
.tk-grow-heart i.paused {
  background: var(--text-4);
}
.tk-grow-heart i.event,
.tk-grow-heart i.once,
.tk-grow-heart i.pending {
  background: var(--violet);
}
.tk-skel {
  padding: 14px;
  display: grid;
  gap: 12px;
}

/* ---------------- 批量条 ---------------- */
.tk-bulk {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  backdrop-filter: blur(14px);
  box-shadow: 0 16px 40px color-mix(in srgb, #000 34%, transparent);
  z-index: 40;
  animation: tk-up 0.18s ease;
}
@keyframes tk-up {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(8px);
  }
}
.tk-bulk b {
  font-family: var(--font-mono);
  font-size: 14px;
  color: var(--accent);
}
.tk-bulk > span {
  font-size: 11.5px;
  color: var(--text-3);
}
.tk-bulk-sep {
  width: 1px;
  height: 18px;
  background: var(--line);
  margin: 0 2px;
}
.tk-bulk .btn svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.tk-bulk-x {
  margin-left: 2px;
}
.tk-rise-enter-active,
.tk-rise-leave-active {
  transition: opacity 0.16s ease;
}
.tk-rise-enter-from,
.tk-rise-leave-to {
  opacity: 0;
}

/* ---------------- 抽屉 ---------------- */
/* 头部交给 AuroraDrawer，这里只留内容块 */
.tk-heart {
  padding: 13px 14px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--ok) 4%, var(--surface-2));
}
.tk-heart.danger {
  border-color: color-mix(in srgb, var(--danger) 26%, var(--line));
  background: color-mix(in srgb, var(--danger) 5%, var(--surface-2));
}
.tk-heart.warn {
  border-color: color-mix(in srgb, var(--warn) 24%, var(--line));
  background: color-mix(in srgb, var(--warn) 5%, var(--surface-2));
}
.tk-heart.neutral {
  background: color-mix(in srgb, var(--text) 2.5%, var(--surface-2));
}
.tk-heart.info {
  border-color: color-mix(in srgb, var(--info) 22%, var(--line));
  background: color-mix(in srgb, var(--info) 4%, var(--surface-2));
}
.tk-heart.violet {
  border-color: color-mix(in srgb, var(--violet) 22%, var(--line));
  background: color-mix(in srgb, var(--violet) 4%, var(--surface-2));
}
.tk-heart.neutral .tk-heart-bar i {
  background: var(--text-4);
}
.tk-heart.violet .tk-heart-bar i {
  background: var(--violet);
}
.tk-heart.info .tk-heart-bar i {
  background: var(--info);
}
.tk-heart-top {
  display: flex;
  align-items: center;
  gap: 7px;
}
.tk-heart-score {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
}
.tk-heart-big {
  display: block;
  margin-top: 8px;
  font-size: 22px;
  line-height: 1.15;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text);
}
.tk-heart.danger .tk-heart-big {
  color: var(--danger);
}
.tk-heart-sub {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: var(--text-3);
}
.tk-heart-bar {
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  margin-top: 10px;
  overflow: hidden;
}
.tk-heart-bar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--ok);
}
.tk-heart.danger .tk-heart-bar i {
  background: var(--danger);
}
.tk-heart.warn .tk-heart-bar i {
  background: var(--warn);
}

.tk-reason {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--text) 3.2%, transparent);
}
.tk-reason svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.8;
}
.tk-reason p {
  margin: 0;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-3);
}
.tk-reason.danger svg {
  stroke: var(--danger);
}
.tk-reason.danger p {
  color: var(--text-2);
}

.tk-sec {
  margin-top: 18px;
}
.tk-sec h4 {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 9px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-4);
}
.tk-sec h4 em {
  font-style: normal;
  text-transform: none;
  letter-spacing: 0;
  font-size: 9.5px;
  color: var(--text-4);
  font-weight: 400;
}

.tk-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
}
.tk-day {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 7px 2px 6px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 1.5%, transparent);
}
.tk-day span {
  font-size: 8.5px;
  color: var(--text-4);
}
.tk-day i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--line-2);
}
.tk-day em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-3);
}
.tk-day b {
  font-size: 8.5px;
  font-weight: 500;
  color: var(--text-4);
}
.tk-day.none {
  border-style: dashed;
  background: transparent;
}
.tk-day.none i {
  background: transparent;
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--text) 20%, transparent);
}
.tk-day.success i {
  background: var(--ok);
}
.tk-day.success b {
  color: var(--ok);
}
.tk-day.partial i {
  background: var(--warn);
}
.tk-day.partial b {
  color: var(--warn);
}
.tk-day.failed i {
  background: var(--danger);
}
.tk-day.failed b {
  color: var(--danger);
}
.tk-day.missed i {
  background: transparent;
  box-shadow: inset 0 0 0 2px var(--violet);
}
.tk-day.missed b {
  color: var(--violet);
}
.tk-legend {
  display: flex;
  gap: 12px;
  margin-top: 8px;
  flex-wrap: wrap;
}
.tk-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 9.5px;
  color: var(--text-4);
}
.tk-legend i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.tk-legend i.success {
  background: var(--ok);
}
.tk-legend i.partial {
  background: var(--warn);
}
.tk-legend i.failed {
  background: var(--danger);
}
.tk-legend i.missed {
  box-shadow: inset 0 0 0 1.5px var(--violet);
}
.tk-legend i.off {
  background: var(--line-2);
}
.tk-legend i.none {
  background: transparent;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 18%, transparent);
}

.tk-cover-lead {
  margin: 0;
  padding: 12px 13px;
  border-radius: 9px;
  border: 1px dashed color-mix(in srgb, var(--line) 90%, transparent);
  font-size: 11.5px;
  color: var(--text-3);
}
.tk-cover {
  margin: 9px 0 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-4);
}

.tk-kv {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px dashed color-mix(in srgb, var(--line) 70%, transparent);
  font-size: 11.5px;
}
.tk-kv:last-child {
  border-bottom: 0;
}
.tk-kv > span {
  color: var(--text-4);
  font-size: 10.5px;
}
.tk-kv b {
  font-weight: 500;
  color: var(--text-2);
  min-width: 0;
  overflow-wrap: anywhere;
}
.tk-kv b em {
  font-style: normal;
  color: var(--warn);
}

.tk-sibs {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tk-sibs button {
  display: grid;
  grid-template-columns: 5px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  text-align: left;
}
.tk-sibs button:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
  border-color: var(--line-2);
}
.tk-sibs i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}
.tk-sibs b {
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-tip {
  margin: 8px 0 0;
  font-size: 10px;
  line-height: 1.7;
  color: var(--text-4);
}
.tk-danger {
  margin-top: 20px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}
.tk-danger .linkbtn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
}
.tk-danger svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
/* 底栏样式由 AuroraDrawer 提供，只留「把右侧按钮推到边上」这一个职责 */
.tk-foot-spacer {
  flex: 1;
}

/* ---------------- 响应式 ---------------- */
@container (max-width: 1180px) {
  .tk-inline-state {
    display: inline-flex;
  }
  .tk-search {
    width: 190px;
  }
  .tk-brief-stats {
    gap: 16px;
  }
}

/* 1024 起容器只有 ~770px：目标在任务名第二行、状态在心跳旁，都先让位给任务名 */
@container (max-width: 1060px) {
  .tk-table thead th.tk-col-target,
  .tk-table tbody td.tk-col-target,
  .tk-table thead th.tk-col-state,
  .tk-table tbody td.tk-col-state,
  .tk-table thead th.tk-col-week,
  .tk-table tbody td.tk-col-week {
    display: none;
  }
}

@container (max-width: 900px) {
  .tk-table thead th.hide-m,
  .tk-table tbody td.hide-m {
    display: none;
  }
  .tk-search {
    order: 3;
    width: 100%;
    margin-left: 0;
  }
  .tk-bar {
    row-gap: 8px;
  }
  .tk-count {
    margin-left: auto;
  }
  .tk-brief {
    flex-wrap: wrap;
    gap: 12px;
  }
  .tk-brief-stats {
    padding-left: 0;
    border-left: 0;
    gap: 22px;
  }
  .tk-brief-go {
    width: 100%;
    justify-content: center;
  }
  .tk-grow {
    grid-template-columns: 3px minmax(0, 1fr) 96px;
  }
  .tk-grow-heart {
    display: none;
  }
}

@container (max-width: 720px) {
  /* 窄屏走全局的「表格转卡片」：thead 隐藏、tr 变卡片、td 按 data-l 排成行 */
  .tk-table thead th.hide-s,
  .tk-table tbody td.hide-s,
  .tk-table thead th.hide-xs,
  .tk-table tbody td.hide-xs {
    display: none;
  }
  /* 主块里已经有状态和心跳摘要，卡片下面就不要再重复一遍 */
  .tk-m-heart,
  .tk-inline-state {
    display: none;
  }
  .tk-table tbody td {
    padding: 4px 0;
    border: 0;
  }
  .tk-table tbody td.tk-c-check {
    display: none;
  }
  .tk-table tbody td.c-main {
    display: block;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
    margin-bottom: 4px;
  }
  .tk-table tbody td.c-main::before,
  .tk-table tbody td.tk-pulse-cell::before {
    display: none;
  }
  .tk-table tbody td.tk-pulse-cell {
    display: block;
    padding: 2px 0 4px;
    padding-right: 76px;
  }
  .tk-table tbody td.c-actions {
    position: absolute;
    right: 12px;
    bottom: 10px;
    display: flex;
    padding: 0;
    margin: 0;
    border: 0;
  }
  .tk-pulse {
    max-width: none;
  }
  .tk-pulse b {
    font-size: 12.5px;
  }
  .tk-pulse-sub {
    font-size: 10.5px;
  }
  .tk-rowacts .icon-btn:last-child {
    display: grid;
  }
  .tk-brief-main b {
    font-size: 12.5px;
  }
  .tk-brief-stats b {
    font-size: 17px;
  }
  .tk-pulse {
    max-width: 150px;
  }
  .tk-kinds {
    overflow-x: auto;
    flex-wrap: nowrap;
    padding-bottom: 2px;
    scrollbar-width: none;
  }
  .tk-kinds::-webkit-scrollbar {
    display: none;
  }
  .tk-kind {
    flex: 0 0 auto;
  }
  .tk-stateseg {
    flex-wrap: nowrap;
    overflow-x: auto;
    max-width: 100%;
    scrollbar-width: none;
  }
  .tk-stateseg::-webkit-scrollbar {
    display: none;
  }
  .tk-stateseg button {
    flex: 0 0 auto;
    font-size: 11px;
    padding: 0 8px;
    white-space: nowrap;
  }
  .tk-days {
    gap: 3px;
  }
  .tk-day {
    padding: 6px 1px 5px;
  }
  .tk-day span {
    font-size: 8px;
  }
  .tk-bulk {
    left: 10px;
    right: 10px;
    bottom: calc(74px + env(safe-area-inset-bottom));
    transform: none;
    flex-wrap: wrap;
    justify-content: center;
    animation: none;
  }
  .tk-bulk-sep {
    display: none;
  }
}

@container (max-width: 520px) {
  .tk-brief-stats {
    width: 100%;
    justify-content: flex-start;
    gap: 30px;
  }
  .tk-brief-stats > div {
    text-align: left;
  }
  .tk-name-l1 .chip {
    display: none;
  }
  .tk-pulse {
    max-width: 118px;
  }
  .tk-kv {
    grid-template-columns: 66px minmax(0, 1fr);
    gap: 8px;
  }
}
/* 依赖链位置 */
.tk-chains {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.tk-chains button {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--text-2);
  font-family: inherit;
  font-size: 11.5px;
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-1), background var(--dur-1);
}
.tk-chains button:hover {
  border-color: var(--line-2);
  background: var(--surface-3);
}
.tk-chains b {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tk-chain-no {
  flex: 0 0 auto;
  font-size: 9.5px;
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border-radius: 5px;
  padding: 1px 5px;
  line-height: 14px;
}
.tk-chain-go {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  color: var(--text-4);
}

/* ---------------- 阶段 9：任务中心镜像骨架与错误态 ---------------- */
.tk-m-bico {
  display: block;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  flex: 0 0 auto;
}
.tk-m-btitle {
  display: block;
  width: 190px;
  max-width: 60%;
  height: 13px;
}
.tk-m-bsub {
  display: block;
  width: 280px;
  max-width: 82%;
  height: 9px;
  margin-top: 8px;
}
.tk-brief-stats .tk-m-bstat {
  display: block;
  width: 34px;
  height: 18px;
  margin: 0 auto 7px;
}
.tk-brief-stats .tk-m-blab {
  display: block;
  width: 30px;
  height: 8px;
  margin: 0 auto;
}
.tk-m-count {
  display: inline-block;
  width: 52px;
  height: 10px;
  vertical-align: middle;
}
.tk-m-kindcount {
  display: inline-block;
  width: 18px;
  height: 9px;
  margin-left: 3px;
  vertical-align: middle;
}
.tk-mtable .sk-b {
  display: inline-block;
  vertical-align: middle;
}
.tk-mtable th .sk-b {
  display: block;
}
.tk-m-check {
  width: 15px;
  height: 15px;
  border-radius: 4px;
}
.tk-mable .tk-name {
  display: flex;
  align-items: center;
  gap: 9px;
}
.tk-mtable .tk-name {
  display: flex;
  align-items: center;
  gap: 9px;
}
.tk-m-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.tk-mtable .tk-name-txt {
  flex: 1;
  min-width: 0;
}
.tk-mtable .tk-name-l1,
.tk-mtable .tk-name-l2 {
  display: flex;
  align-items: center;
  gap: 7px;
}
.tk-mtable .tk-name-l2 {
  margin-top: 7px;
}
.tk-m-name {
  width: 140px;
  max-width: 48%;
  height: 12px;
}
.tk-m-chip {
  width: 46px;
  height: 15px;
  border-radius: 99px;
}
.tk-m-sub {
  width: 96px;
  height: 9px;
}
.tk-m-heart {
  width: 74px;
  height: 9px;
}
.tk-m-line {
  width: 104px;
  height: 10px;
}
.tk-m-line.short {
  width: 66px;
}
.tk-m-pulse {
  gap: 8px;
}
.tk-m-pulse-t {
  width: 110px;
  height: 11px;
}
.tk-m-pbar {
  display: block;
  width: 100%;
  height: 5px;
  border-radius: 99px;
}
.tk-m-pulse-s {
  width: 76%;
  height: 9px;
}
.tk-m-beat {
  display: block;
  width: 11px;
  height: 11px;
  border-radius: 3px;
  flex: 0 0 auto;
}
.tk-m-state {
  width: 54px;
  height: 19px;
  border-radius: 99px;
}
.tk-m-act {
  width: 54px;
  height: 22px;
  border-radius: 7px;
}
.tk-group--mirror .tk-m-gava {
  width: 15px;
  height: 15px;
  border-radius: 4px;
  flex: 0 0 auto;
}
.tk-group--mirror .tk-group-t {
  flex: 1;
  min-width: 0;
}
.tk-m-gname {
  display: block;
  width: 140px;
  max-width: 50%;
  height: 12px;
}
.tk-m-gsub {
  display: block;
  width: 200px;
  max-width: 70%;
  height: 8px;
  margin-top: 6px;
}
.tk-m-gchip {
  width: 54px;
  height: 19px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.tk-grow--mirror {
  cursor: default;
  pointer-events: none;
}
.tk-m-gdot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.tk-m-grow-n {
  display: block;
  width: 130px;
  max-width: 80%;
  height: 11px;
}
.tk-m-grow-s {
  display: block;
  width: 180px;
  max-width: 90%;
  height: 8px;
  margin-top: 5px;
}
.tk-m-grow-h {
  width: 92px;
  height: 10px;
  flex: 0 0 auto;
}
.tk-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}
</style>
