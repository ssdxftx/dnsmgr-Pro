<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / Notify</div>
        <h1>通知渠道</h1>
        <p>
          渠道只是一根管道，<b style="color: var(--text)">事件决定它什么时候响</b>。渠道读写的是系统参数里的真实配置，
          路由表与静默在每次发送前实时生效——夜里只放严重级别出去，不想要的事件可以按渠道单独断开。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" :disabled="loading" @click="load(true)">
          <RefreshOutline />刷新
        </AButton>
        <span v-if="testingAll" class="nt-prog">测试进度 {{ testedCount }}/{{ enabledChannels.length }}</span>
        <AButton
          variant="primary"
          :loading="testingAll"
          :disabled="testingAll || firstLoading || loadFailed || !enabledChannels.length"
          @click="testAll"
        >
          <PaperPlaneOutline />全部测试
        </AButton>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载通知统计">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b nt-m-klabel" /></div>
        <div class="v tnum"><span class="sk-b nt-m-kpi" /></div>
        <div class="d"><span class="sk-b nt-m-kpid" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi accent">
        <div class="l"><NotificationsOutline />渠道</div>
        <div class="v tnum">{{ kpi.enabled }}<small>/ {{ kpi.channels }}</small></div>
        <div class="d">{{ kpi.enabled ? `${kpi.enabled} 个已启用，发送前检查路由与静默` : '还没有启用任何渠道' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><PaperPlaneOutline />24 小时发送</div>
        <div class="v tnum">{{ kpi.sent24h }}</div>
        <div class="d">覆盖 {{ events.length }} 类事件<span class="peak"> · 峰值 {{ peakHour }}</span></div>
      </div>
      <div class="kpi">
        <div class="l"><CheckmarkCircleOutline />送达率</div>
        <div class="v tnum">{{ kpi.successRate }}<small>%</small></div>
        <div class="d">{{ kpi.failed24h }} 条失败 · {{ kpi.pendingRetry }} 条待重试</div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': deadEvents.length > 0 }">
        <div class="l"><CloudOfflineOutline />无人接收</div>
        <div class="v tnum">{{ deadEvents.length }}</div>
        <div class="d">{{ deadNames || '所有事件都有人接' }}</div>
      </div>
    </div>

    <div v-if="loadFailed" class="card empty-state nt-loaderr">
      <CloudOfflineOutline />
      <b>通知渠道与发送记录加载失败</b>
      <span>没有取到渠道配置、事件路由与最近发送记录；此时切换路由或静默可能基于旧状态，请检查网络或服务后重试。</span>
      <AButton
        size="sm"
        variant="primary"
        style="margin-top: 10px"
        :loading="loading"
        :disabled="loading"
        @click="load(true)"
      >
        <RefreshOutline />重新加载
      </AButton>
    </div>
    <div v-else class="nt-grid">
      <div class="nt-main">
        <!-- 渠道 -->
        <div class="card ch-card">
          <div class="card-head">
            <h3>渠道</h3>
            <span class="sub">点开改参数，右下角可直接发测试</span>
          </div>
          <div v-if="firstLoading" class="ch-grid" aria-busy="true" aria-label="正在加载通知渠道">
            <div v-for="n in 4" :key="n" class="ch ch--mirror">
              <div class="ch-top">
                <span class="sk-b nt-m-ico" />
                <span class="ch-id">
                  <span class="sk-b nt-m-ch" />
                  <span class="sk-b nt-m-vendor" />
                </span>
                <span class="sk-b nt-m-status" />
              </div>
              <span class="sk-b nt-m-target" />
              <div class="ch-hours">
                <span v-for="i in 24" :key="i" class="sk-b nt-m-hour" :style="{ height: 4 + ((i * 7) % 16) + 'px' }" />
              </div>
              <div class="ch-foot">
                <span class="sk-b nt-m-stat" />
                <span class="sk-b nt-m-note" />
                <span class="sk-b nt-m-tbtn" />
              </div>
            </div>
          </div>
          <div v-else class="ch-grid">
            <div
              v-for="c in channels"
              :key="c.key"
              class="ch"
              :class="[c.enabled ? c.status : 'idle', { off: !c.enabled }]"
              role="button"
              tabindex="0"
              @click="openChannel(c)"
              @keydown.enter="openChannel(c)"
            >
              <div class="ch-top">
                <span class="ch-ico" :style="icoStyle(c.key)"><component :is="CH_ICON[c.key]" /></span>
                <span class="ch-id">
                  <b>{{ c.label }}</b>
                  <em>{{ c.vendor }}<template v-if="c.detail"> · {{ c.detail }}</template></em>
                </span>
                <span class="chip" :class="CH_STATUS[c.status].tone">
                  <i v-if="c.status !== 'off'" class="g" />{{ CH_STATUS[c.status].label }}
                </span>
              </div>

              <div class="ch-target" :class="{ mono: c.kind !== 'im' }">{{ c.target }}</div>

              <div class="ch-hours" :title="'最近 24 小时逐时发送量'">
                <i
                  v-for="(v, i) in c.hours"
                  :key="i"
                  :class="{ bad: c.failHours.includes(i) }"
                  :style="{ height: barHeight(v, maxHours(c)) + 'px' }"
                />
              </div>

              <div class="ch-foot">
                <span class="ch-stat">
                  <b class="tnum">{{ c.sent24h }}</b> 次
                  <em :class="{ bad: c.failed24h > 0 }">· {{ c.failed24h }} 失败</em>
                </span>
                <span
                  class="ch-note"
                  :class="{ ok: testState[c.key]?.ok, bad: testState[c.key] && !testState[c.key].ok }"
                  :title="testState[c.key]?.msg || ''"
                >{{ testState[c.key]?.short || (c.limit ? `上限 ${c.limit}/分` : '发送时实时读配置') }}</span>
                <AButton
                  size="sm"
                  class="ch-test"
                  :loading="!!testState[c.key]?.busy"
                  :disabled="!c.enabled || !!testState[c.key]?.busy"
                  @click.stop="test(c)"
                >
                  <PaperPlaneOutline />测试
                </AButton>
              </div>
            </div>
          </div>
        </div>

        <!-- 事件路由 -->
        <div class="card rt-card">
          <div class="card-head">
            <h3>事件路由</h3>
            <span class="sub">点格子直接接入或断开</span>
            <div class="right">
              <span v-if="firstLoading" class="sk-b nt-m-chip" />
              <span v-else-if="deadEvents.length" class="chip danger"><i class="g" />{{ deadEvents.length }} 个事件无人接收</span>
              <span v-else class="chip ok"><i class="g" />全部有接收方</span>
            </div>
          </div>

          <div v-if="firstLoading" class="rt-wrap rt-wrap--mirror" aria-busy="true" aria-label="正在加载事件路由">
            <table class="rtb">
              <thead>
                <tr>
                  <th class="rt-ev"><span class="sk-b nt-m-th" /></th>
                  <th v-for="n in 6" :key="n" class="rt-ch"><span class="sk-b nt-m-thch" /></th>
                  <th class="rt-cov"><span class="sk-b nt-m-th" /></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="n in 5" :key="n">
                  <td class="rt-ev">
                    <span class="nt-m-ev">
                      <span class="sk-b nt-m-evname" />
                      <span class="sk-b nt-m-evsub" />
                    </span>
                  </td>
                  <td v-for="c in 6" :key="c" class="rt-cell">
                    <span class="sk-b nt-m-sw" />
                  </td>
                  <td class="rt-cov"><span class="sk-b nt-m-cov" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="rt-wrap">
            <table class="rtb">
              <thead>
                <tr>
                  <th class="rt-ev">事件</th>
                  <th v-for="c in channels" :key="c.key" class="rt-ch">
                    <span class="rch" :class="{ off: !c.enabled }">
                      <i :style="{ background: channelMeta(c.key).color }" />{{ channelMeta(c.key).short }}
                    </span>
                  </th>
                  <th class="rt-cov">通路</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="e in events" :key="e.key" :class="{ dead: cov(e.key) === 0 }">
                  <td class="rt-ev">
                    <i class="lvl" :style="{ background: levelColor(e.level) }" />
                    <span>
                      <b>{{ e.label }}</b>
                      <em>{{ e.hint }}</em>
                    </span>
                  </td>
                  <td v-for="c in channels" :key="c.key" class="rt-cell">
                    <button
                      class="sw"
                      :class="{ on: isOn(e.key, c.key), na: !c.enabled, 'is-busy': routeBusy === e.key + '|' + c.key }"
                      :disabled="!c.enabled || routeBusy === e.key + '|' + c.key"
                      :aria-busy="routeBusy === e.key + '|' + c.key ? 'true' : undefined"
                      :title="!c.enabled ? `${c.label}未启用` : isOn(e.key, c.key) ? '点击断开' : '点击接入'"
                      @click="toggleRoute(e.key, c.key)"
                    >
                      <CheckmarkOutline v-if="isOn(e.key, c.key)" />
                    </button>
                  </td>
                  <td class="rt-cov">
                    <b :class="{ bad: cov(e.key) === 0 }">{{ cov(e.key) }}</b><em>/{{ channels.length }}</em>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="firstLoading" class="rt-cards" aria-busy="true" aria-label="正在加载事件路由">
            <div v-for="n in 4" :key="n" class="rc2 rc2--mirror">
              <div class="rc2-top">
                <span class="sk-b nt-m-evname" />
                <span class="sk-b nt-m-cov" style="margin-left: auto" />
              </div>
              <span class="sk-b nt-m-evsub" style="display: block; margin: 4px 0 8px 11px" />
              <div class="rc2-ch">
                <span v-for="c in 6" :key="c" class="sk-b nt-m-cch" />
              </div>
            </div>
          </div>
          <div v-else class="rt-cards">
            <div v-for="e in events" :key="e.key" class="rc2" :class="{ dead: cov(e.key) === 0 }">
              <div class="rc2-top">
                <i class="lvl" :style="{ background: levelColor(e.level) }" />
                <b>{{ e.label }}</b>
                <span class="cov" :class="{ bad: cov(e.key) === 0 }">{{ cov(e.key) }}/{{ channels.length }}</span>
              </div>
              <div class="rc2-hint">{{ e.hint }}</div>
              <div class="rc2-ch">
                <button
                  v-for="c in channels"
                  :key="c.key"
                  class="cch"
                  :class="{ on: isOn(e.key, c.key), na: !c.enabled, 'is-busy': routeBusy === e.key + '|' + c.key }"
                  :disabled="!c.enabled || routeBusy === e.key + '|' + c.key"
                  :aria-busy="routeBusy === e.key + '|' + c.key ? 'true' : undefined"
                  @click="toggleRoute(e.key, c.key)"
                >{{ channelMeta(c.key).short }}</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 发送记录 -->
        <div class="card dl-card">
          <div class="card-head">
            <h3>最近发送</h3>
            <span class="sub">每条来自 notification_log 的按渠道记录；失败可点重发，重发会再写一条日志</span>
            <div class="right">
              <div class="seg">
                <button :class="{ on: dlFilter === 'all' }" @click="dlFilter = 'all'">全部</button>
                <button :class="{ on: dlFilter === 'fail' }" @click="dlFilter = 'fail'">只看失败</button>
              </div>
            </div>
          </div>

          <div class="dl-head">
            <span>时间</span>
            <span>事件 / 消息</span>
            <span>渠道</span>
            <span>结果</span>
            <span class="ta-r">耗时</span>
            <span />
          </div>

          <div v-if="firstLoading" class="dl-list" aria-busy="true" aria-label="正在加载发送记录">
            <div v-for="n in 4" :key="n" class="dl-row dl-row--mirror">
              <span class="sk-b nt-m-dltime" />
              <span class="dl-ev">
                <span class="sk-b nt-m-dltitle" />
                <span class="sk-b nt-m-dlsub" />
              </span>
              <span class="sk-b nt-m-dlch" />
              <span class="sk-b nt-m-dlres" />
              <span class="sk-b nt-m-dlms" />
              <span />
            </div>
          </div>
          <div v-else class="dl-list">
            <div v-for="d in shownDeliveries" :key="d.id" class="dl-row" :class="{ fail: !d.ok }">
              <span class="dl-time">
                <b class="tnum">{{ hhmm(d.at) }}</b>
                <em>{{ ago(d.at) }}</em>
              </span>
              <span class="dl-ev">
                <b>{{ eventLabel(d.event) }}</b>
                <em>{{ d.title }}</em>
                <em v-if="!d.ok" class="err">{{ d.error }}</em>
              </span>
              <span class="ch-tag" :style="tagStyle(d.channel)">{{ channelMeta(d.channel).short }}</span>
              <span class="dl-res">
                <span class="chip" :class="d.ok ? 'ok' : 'danger'"><i class="g" />{{ d.ok ? '送达' : '失败' }}</span>
              </span>
              <span class="dl-ms tnum">{{ d.ms }} ms</span>
              <span class="dl-act">
                <button
                  v-if="!d.ok"
                  class="dl-retry"
                  :class="{ 'is-busy': resending === d.id }"
                  :disabled="resending === d.id"
                  :aria-busy="resending === d.id ? 'true' : undefined"
                  @click="resend(d)"
                >
                  {{ d.tries >= 3 ? '再试一次' : '重发' }}
                </button>
              </span>
            </div>
          </div>

          <div v-if="!firstLoading && !shownDeliveries.length" class="dl-empty">没有符合条件的发送记录</div>
          <button
            v-else-if="!firstLoading && !dlExpanded && filteredDeliveries.length > DL_LIMIT"
            class="dl-more"
            @click="dlExpanded = true"
          >
            展开全部 {{ filteredDeliveries.length }} 条
            <ArrowDownOutline />
          </button>
        </div>
      </div>

      <aside class="nt-side">
        <template v-if="firstLoading">
          <div class="card nt-m-card" aria-busy="true" aria-label="正在加载夜间静默">
            <div class="card-head"><span class="sk-b nt-m-cardh" /><span class="sk-b nt-m-toggle" /></div>
            <span class="sk-b nt-m-line" />
            <span class="sk-b nt-m-track" />
            <span class="sk-b nt-m-line short" />
          </div>
          <div class="card nt-m-card" aria-busy="true" aria-label="正在加载投递参数">
            <div class="card-head"><span class="sk-b nt-m-cardh" /></div>
            <div v-for="n in 4" :key="n" class="nt-m-prow">
              <span class="sk-b nt-m-pk" />
              <span class="sk-b nt-m-pv" />
            </div>
          </div>
          <div class="card nt-m-card" aria-busy="true" aria-label="正在加载发送占比">
            <div class="card-head"><span class="sk-b nt-m-cardh" /></div>
            <span v-for="n in 3" :key="n" class="sk-b nt-m-bar" :style="{ width: 84 - n * 16 + '%' }" />
          </div>
        </template>
        <template v-else>
        <!-- 静默 -->
        <div class="card sil-card">
          <div class="card-head">
            <h3>夜间静默</h3>
            <div class="right">
              <button
                class="tgl"
                :class="{ on: silence.enabled, 'is-busy': silBusy }"
                :disabled="silBusy"
                :aria-busy="silBusy ? 'true' : undefined"
                aria-label="夜间静默开关"
                @click="toggleSilence"
              >
                <i />
              </button>
            </div>
          </div>
          <div class="card-body">
            <div class="sil-range">
              <b class="tnum">{{ silence.from }}</b>
              <span>→</span>
              <b class="tnum">{{ silence.to }}</b>
              <em>每天 {{ silentHours }} 小时</em>
            </div>
            <div class="sil-track">
              <i v-for="h in 24" :key="h" :class="{ q: isQuiet(h - 1) }" />
            </div>
            <div class="sil-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
            <p class="sil-note">
              静默期内<b>只放「严重」级别</b>出去；其余事件直接跳过，不会在结束后补发。
            </p>
            <button
              class="sil-opt"
              :class="{ 'is-busy': silBusy }"
              :disabled="silBusy"
              :aria-busy="silBusy ? 'true' : undefined"
              @click="toggleOnlyError"
            >
              <i class="cb" :class="{ on: silence.onlyError }"><CheckmarkOutline v-if="silence.onlyError" /></i>
              <span>严重级别穿透静默</span>
            </button>
          </div>
        </div>

        <!-- 投递参数 -->
        <div class="card pol-card">
          <div class="card-head"><h3>投递参数</h3><span class="sub">来自发送器真实配置</span></div>
          <div class="card-body pol-body">
            <div class="pol-row">
              <span class="pol-k"><RefreshOutline />告警队列重试</span>
              <b class="tnum">最多 {{ policy.retryAttempts }} 次</b>
            </div>
            <div class="pol-row">
              <span class="pol-k"><TimeOutline />单渠道超时</span>
              <b class="tnum">{{ Math.round(policy.timeoutMs / 1000) }} 秒</b>
            </div>
            <div class="pol-row">
              <span class="pol-k"><SpeedometerOutline />并发发送</span>
              <b class="tnum">{{ policy.concurrency }} 个渠道</b>
            </div>
            <div class="pol-row">
              <span class="pol-k"><LayersOutline />告警队列上限</span>
              <b class="tnum">{{ policy.queueMax }} 条</b>
            </div>
            <p class="pol-note">
              告警通知先落 <code>notice_queue</code>，进程重启后最多重放 {{ policy.retryAttempts }} 次；
              各渠道并行发送，单渠道失败不阻断其他渠道。没有全局合并机制——控制打扰靠事件路由与夜间静默。
            </p>
          </div>
        </div>

        <!-- 占比 -->
        <div class="card share-card">
          <div class="card-head"><h3>发送占比</h3><span class="sub">近 24 小时</span></div>
          <div class="card-body">
            <BarRank :items="shareItems" unit="count" />
          </div>
        </div>
        </template>
      </aside>
    </div>

    <!-- 渠道编辑 -->
    <AppModal
      v-if="editing"
      :title="editing.label"
      :subtitle="`${channelMeta(editing.key).vendor} · ${editing.target}`"
      :icon="CH_ICON[editing.key]"
      size="lg"
      @close="closeChannel"
      :busy="saving || !!testState[editing.key]?.busy">
      <div class="ed-status">
        <span class="chip" :class="CH_STATUS[editing.status].tone">
          <i v-if="editing.status !== 'off'" class="g" />{{ CH_STATUS[editing.status].label }}
        </span>
        <span v-if="editing.lastError" class="ed-err">{{ editing.lastError }}</span>
        <span v-else-if="editing.lastAt" class="ed-sub">最近一次 {{ ago(editing.lastAt) }} · {{ editing.lastOk ? '送达' : '失败' }}</span>
        <span v-else class="ed-sub">还没有发送记录</span>
      </div>

      <p v-if="edTest" class="ed-test" :class="{ bad: !edTestOk }">{{ edTest }}</p>

      <div class="ed-fields">
        <label v-for="f in fieldDefs" :key="f.key" class="fld" :class="{ wide: f.type === 'area' || f.wide }">
          <span>{{ f.label }}</span>
          <textarea v-if="f.type === 'area'" v-model="draft[f.key]" rows="3" spellcheck="false" />
          <input
            v-else
            v-model="draft[f.key]"
            :type="f.type === 'secret' ? 'password' : 'text'"
            :placeholder="f.ph || ''"
            spellcheck="false"
          />
        </label>
      </div>

      <div
        class="ed-enable"
        role="switch"
        :aria-checked="draftEnabled"
        tabindex="0"
        @click="draftEnabled = !draftEnabled"
        @keydown.space.prevent="draftEnabled = !draftEnabled"
      >
        <span class="tgl" :class="{ on: draftEnabled }"><i /></span>
        <span>
          <b>启用这个渠道</b>
          <em>停用后不再接收任何事件，路由表里对应的格子会变灰</em>
        </span>
      </div>

      <template #foot>
        <AButton
          variant="ghost"
          :loading="!!testState[editing.key]?.busy"
          :disabled="saving || !!testState[editing.key]?.busy"
          @click="test(editing, true)"
        >
          <PaperPlaneOutline />发送测试
        </AButton>
        <span style="flex: 1" />
        <AButton :disabled="saving || !!testState[editing.key]?.busy" @click="closeChannel">取消</AButton>
        <AButton
          variant="primary"
          :loading="saving"
          :disabled="saving || !!testState[editing.key]?.busy"
          @click="saveChannel"
        >
          保存
        </AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { Component } from 'vue';
import {
  ArrowDownOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  CloudOfflineOutline,
  GitNetworkOutline,
  LayersOutline,
  MailOutline,
  NotificationsOutline,
  PaperPlaneOutline,
  RefreshOutline,
  SendOutline,
  SpeedometerOutline,
  TimeOutline,
  ChatbubbleEllipsesOutline,
  ChatbubblesOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import BarRank from '../components/BarRank.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  CHANNEL_META,
  CH_STATUS,
  ago,
  barHeight,
  channelMeta,
  coverage,
  hhmm,
  levelColor,
  type ChannelKey,
  type ChannelVM,
  type NotifyEvent,
  type NotifyOverview,
  type RouteCell,
  type SilenceVM,
} from '../notify';

const CH_ICON: Record<ChannelKey, Component> = {
  email: MailOutline,
  wechat: ChatbubbleEllipsesOutline,
  telegram: SendOutline,
  qqbot: ChatbubblesOutline,
  webhook: PaperPlaneOutline,
  custom: GitNetworkOutline,
};

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const saving = ref(false);
const silBusy = ref(false);
const data = ref<NotifyOverview | null>(null);

const channels = computed<ChannelVM[]>(() => data.value?.channels || []);
const events = computed<NotifyEvent[]>(() => data.value?.events || []);
const routes = computed<RouteCell[]>(() => data.value?.routes || []);
const deliveries = computed(() => data.value?.deliveries || []);
const policy = computed(() => data.value?.policy || { retryAttempts: 0, timeoutMs: 0, concurrency: 0, queueMax: 0 });
const silence = computed<SilenceVM>(
  () => data.value?.silence || { enabled: false, from: '23:30', to: '08:00', onlyError: true },
);

const kpi = computed(
  () =>
    data.value?.kpi || {
      channels: 0,
      enabled: 0,
      tripped: 0,
      sent24h: 0,
      failed24h: 0,
      successRate: 0,
      pendingRetry: 0,
      deadEvents: 0,
    },
);

const enabledChannels = computed(() => channels.value.filter((c) => c.enabled));

/** 夜里最忙的那一小时，比给一个平均数直观 */
const peakHour = computed(() => {
  let best = -1;
  let idx = 0;
  for (const c of channels.value) {
    c.hours.forEach((v, i) => {
      const total = channels.value.reduce((a, x) => a + (x.hours[i] || 0), 0);
      if (total > best) {
        best = total;
        idx = i;
      }
    });
  }
  return best <= 0 ? '—' : `${String(idx).padStart(2, '0')}:00`;
});

const deadEvents = computed(() => events.value.filter((e) => coverage(routes.value, e.key) === 0));
const deadNames = computed(() => deadEvents.value.map((e) => e.label).join('、') || '所有事件都有人接');

const shareItems = computed(() => {
  const total = channels.value.reduce((a, c) => a + c.sent24h, 0) || 1;
  return channels.value
    .filter((c) => c.sent24h > 0)
    .map((c) => ({
      label: c.label,
      value: c.sent24h,
      percent: (c.sent24h / total) * 100,
    }))
    .sort((a, b) => b.value - a.value);
});

const silentHours = computed(() => {
  const t = (v: string) => {
    const [h, m] = (v || '0:0').split(':').map(Number);
    return h * 60 + (m || 0);
  };
  const from = t(silence.value.from);
  const to = t(silence.value.to);
  const mins = to > from ? to - from : 1440 - from + to;
  return Number((mins / 60).toFixed(1));
});

function isQuiet(h: number) {
  const from = Number((silence.value.from || '23:30').split(':')[0]);
  const to = Number((silence.value.to || '08:00').split(':')[0]);
  return from > to ? h >= from || h < to : h >= from && h < to;
}

function icoStyle(key: ChannelKey) {
  const color = channelMeta(key).color;
  return {
    color,
    background: `color-mix(in srgb, ${color} 14%, transparent)`,
    borderColor: `color-mix(in srgb, ${color} 26%, transparent)`,
  };
}

function tagStyle(key: ChannelKey) {
  const color = channelMeta(key).color;
  return {
    color,
    background: `color-mix(in srgb, ${color} 12%, transparent)`,
    borderColor: `color-mix(in srgb, ${color} 22%, transparent)`,
  };
}

function maxHours(c: ChannelVM) {
  return Math.max(...c.hours, 1);
}

function isOn(ev: string, ch: ChannelKey) {
  return !!routes.value.find((r) => r.event === ev && r.channel === ch)?.on;
}

function cov(ev: string) {
  return coverage(routes.value, ev);
}

function eventLabel(key: string) {
  return events.value.find((e) => e.key === key)?.label || key;
}

/* ---------------- 加载 ---------------- */
async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/notify/overview', undefined, {
      cache: force ? false : 30_000,
      force,
    });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const payload = res?.data ?? res;
    if (!payload?.channels) throw new Error('通知数据格式异常');
    data.value = payload as NotifyOverview;
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error(`刷新通知数据失败：${e?.message || '请稍后重试'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

/* ---------------- 测试发送 ---------------- */
const testState = reactive<Record<string, { busy: boolean; ok: boolean; short: string; msg: string }>>({});
const testingAll = ref(false);
const testedCount = ref(0);

async function test(c: ChannelVM, fromModal = false) {
  if (!c.enabled || testState[c.key]?.busy) return;
  testState[c.key] = { busy: true, ok: true, short: '', msg: '' };
  if (fromModal) edTest.value = '';
  const t0 = performance.now();
  try {
    const res = await api<any>('POST', `/notify/channels/${c.key}/test`, {});
    if (res?.code !== 0) throw new Error(res?.msg || '投递失败');
    const payload = res?.data ?? res;
    const ms = payload?.ms || Math.round(performance.now() - t0);
    testState[c.key] = { busy: false, ok: true, short: `测试成功 · ${ms}ms`, msg: `测试消息已送达（${ms} ms）` };
    if (fromModal) {
      edTest.value = `测试消息已送达 · ${ms} ms`;
      edTestOk.value = true;
    } else {
      appToast.ok(`${c.label} 测试已送达 · ${ms} ms`);
    }
  } catch (e: any) {
    const msg = String(e?.message || '投递失败');
    testState[c.key] = { busy: false, ok: false, short: '测试失败', msg };
    if (fromModal) {
      edTest.value = msg;
      edTestOk.value = false;
    } else {
      appToast.error(`${c.label} 测试失败：${msg}`);
    }
  }
  // 8 秒后恢复成「上限 xx/分」，不长期占位
  window.setTimeout(() => {
    if (testState[c.key] && !testState[c.key].busy) delete testState[c.key];
  }, 8000);
}

async function testAll() {
  if (testingAll.value) return;
  const list = [...enabledChannels.value];
  if (!list.length) return;
  testingAll.value = true;
  testedCount.value = 0;
  try {
    for (const c of list) {
      await test(c);
      testedCount.value++;
      await new Promise((r) => setTimeout(r, 240));
    }
    const failed = list.filter((c) => testState[c.key] && !testState[c.key].ok).length;
    if (failed) appToast.warn(`${list.length} 个渠道测试完成，${failed} 个失败`);
    else appToast.ok(`${list.length} 个已启用渠道全部测试送达`);
  } finally {
    testingAll.value = false;
  }
}

/* ---------------- 路由开关 ---------------- */
const routeBusy = ref('');

async function toggleRoute(ev: string, ch: ChannelKey) {
  const cell = routes.value.find((r) => r.event === ev && r.channel === ch);
  if (!cell) return;
  if (routeBusy.value) return;
  const key = ev + '|' + ch;
  const next = !cell.on;
  routeBusy.value = key;
  // 乐观更新：开关必须跟手，失败再回滚
  cell.on = next;
  try {
    const res = await api<any>('POST', '/notify/routes', { event: ev, channel: ch, on: next });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '更新失败');
    appToast.ok(
      next
        ? `「${eventLabel(ev)}」已接入 ${channelMeta(ch).short}`
        : `「${eventLabel(ev)}」不再走 ${channelMeta(ch).short}`,
    );
  } catch (e: any) {
    cell.on = !next;
    appToast.error(
      `更新「${eventLabel(ev)}」→ ${channelMeta(ch).short} 路由失败：${e?.message || '请稍后重试'}`,
    );
  } finally {
    routeBusy.value = '';
  }
}

/* ---------------- 静默 ---------------- */
async function saveSilence(patch: Partial<SilenceVM>) {
  if (!data.value || silBusy.value) return;
  const prev = { ...data.value.silence };
  data.value.silence = { ...prev, ...patch };
  silBusy.value = true;
  try {
    const res = await api<any>('PUT', '/notify/silence', { ...data.value.silence });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '保存失败');
    if (patch.enabled !== undefined) {
      appToast.ok(patch.enabled ? '夜间静默已开启，静默期内只放严重级别' : '夜间静默已关闭');
    } else {
      appToast.ok(patch.onlyError ? '已开启「严重级别穿透静默」' : '已关闭「严重级别穿透静默」');
    }
  } catch (e: any) {
    data.value.silence = prev;
    appToast.error(`保存静默设置失败：${e?.message || '请稍后重试'}`);
  } finally {
    silBusy.value = false;
  }
}

function toggleSilence() {
  saveSilence({ enabled: !silence.value.enabled });
}

function toggleOnlyError() {
  saveSilence({ onlyError: !silence.value.onlyError });
}

/* ---------------- 渠道编辑 ---------------- */
interface FieldDef {
  key: string;
  label: string;
  type?: 'text' | 'secret' | 'area';
  ph?: string;
  wide?: boolean;
}

const FIELDS: Record<string, FieldDef[]> = {
  email: [
    { key: 'host', label: 'SMTP 主机', wide: true },
    { key: 'port', label: '端口', ph: '465 / 587 / 25' },
    { key: 'user', label: '发件邮箱 / 账号' },
    { key: 'pass', label: '密码 / 授权码（SMTP 类型）', type: 'secret' },
    { key: 'to', label: '收件人（逗号分隔）', wide: true },
  ],
  wechat: [
    { key: 'appToken', label: 'appToken', type: 'secret', wide: true },
    { key: 'appUid', label: 'appUid（接收人 UID）', wide: true },
  ],
  telegram: [
    { key: 'token', label: 'Bot Token', type: 'secret', wide: true },
    { key: 'chat', label: 'Chat ID' },
    { key: 'proxy', label: '代理模式', ph: '0 不使用 / 1 系统代理 / 2 自建反代' },
    { key: 'proxyUrl', label: '反代地址' },
  ],
  qqbot: [
    { key: 'appId', label: 'AppID' },
    { key: 'appSecret', label: 'AppSecret', type: 'secret' },
    { key: 'openId', label: 'OpenID', wide: true },
  ],
  webhook: [
    { key: 'url', label: 'Webhook 地址（钉钉 / 企业微信 / 飞书）', wide: true },
    { key: 'user', label: '提醒对象（@手机号 / userid / all）', wide: true },
  ],
  custom: [
    { key: 'url', label: '地址', wide: true },
    { key: 'method', label: '方法', ph: 'POST' },
    { key: 'contentType', label: 'Content-Type' },
    { key: 'headers', label: '请求头（每行 Key: Value）', type: 'area', wide: true },
    { key: 'body', label: '请求体（支持 {title} {content}）', type: 'area', wide: true },
    { key: 'format', label: '正文格式', ph: 'text / markdown' },
  ],
};

const editing = ref<ChannelVM | null>(null);
const draft = reactive<Record<string, string>>({});
const draftEnabled = ref(true);
const edTest = ref('');
const edTestOk = ref(true);

const fieldDefs = computed<FieldDef[]>(() => (editing.value ? FIELDS[editing.value.key] || [] : []));

function openChannel(c: ChannelVM) {
  editing.value = c;
  draftEnabled.value = c.enabled;
  edTest.value = '';
  Object.keys(draft).forEach((k) => delete draft[k]);
  Object.assign(draft, c.config || {});
}

function closeChannel() {
  editing.value = null;
  edTest.value = '';
}

async function saveChannel() {
  const c = editing.value;
  if (!c || saving.value) return;
  saving.value = true;
  try {
    const res = await api<any>('PUT', `/notify/channels/${c.key}`, {
      enabled: draftEnabled.value,
      config: { ...draft },
    });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '保存失败');
    closeChannel();
    await load(true);
    appToast.ok(`渠道「${c.label}」已保存`);
  } catch (e: any) {
    appToast.error(`保存渠道「${c.label}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    saving.value = false;
  }
}

/* ---------------- 重发 ---------------- */
const resending = ref(0);
const dlFilter = ref<'all' | 'fail'>('all');
const dlExpanded = ref(false);
const DL_LIMIT = 12;

const filteredDeliveries = computed(() =>
  dlFilter.value === 'fail' ? deliveries.value.filter((d) => !d.ok) : deliveries.value,
);
const shownDeliveries = computed(() =>
  dlExpanded.value ? filteredDeliveries.value : filteredDeliveries.value.slice(0, DL_LIMIT),
);

async function resend(d: { id: number; ok: boolean; channel: ChannelKey; title?: string }) {
  if (resending.value) return;
  resending.value = d.id;
  const label = d.title || `#${d.id}`;
  try {
    const res = await api<any>('POST', `/notify/deliveries/${d.id}/resend`, {});
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '仍不可达');
    await load(true);
    appToast.ok(`已重新送达「${label}」到 ${channelMeta(d.channel).short}`);
  } catch (e: any) {
    appToast.error(`重发「${label}」到 ${channelMeta(d.channel).short} 失败：${e?.message || '仍不可达'}`);
    await load(true);
  } finally {
    resending.value = 0;
  }
}

onMounted(() => load());

</script>

<style scoped>
/* ---------- 布局 ---------- */
.nt-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 16px;
  align-items: start;
}
.nt-main {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.nt-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

/* ---------- 渠道卡 ---------- */
.ch-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(292px, 1fr));
  gap: 10px;
  padding: 16px 18px 18px;
}
.ch {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px 13px 11px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
  cursor: pointer;
  transition: border-color 0.16s var(--ease), background 0.16s var(--ease), transform 0.16s var(--ease);
  min-width: 0;
}
.ch:hover {
  border-color: var(--line-3);
  background: var(--surface-2);
  transform: translateY(-1px);
}
.ch:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--accent) 50%, transparent);
  outline-offset: 1px;
}
.ch.error {
  border-color: color-mix(in srgb, var(--danger) 32%, transparent);
  background: linear-gradient(150deg, color-mix(in srgb, var(--danger) 6%, var(--surface-2)), var(--surface-2) 62%);
}
.ch.warn {
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
}
.ch.off {
  opacity: 0.62;
}

.ch-top {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.ch-ico {
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  border: 1px solid transparent;
  display: grid;
  place-items: center;
}
.ch-ico :deep(svg) {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.ch-id {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.ch-id b {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ch-id em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ch-top .chip {
  flex: 0 0 auto;
  height: 19px;
  padding: 0 6px;
  font-size: 10px;
}

.ch-target {
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ch-target.mono {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
}

.ch-hours {
  display: flex;
  align-items: flex-end;
  gap: 1px;
  height: 24px;
  padding: 0 1px;
}
.ch-hours i {
  flex: 1 1 0;
  min-width: 1px;
  border-radius: 1px;
  background: color-mix(in srgb, var(--accent) 42%, transparent);
  transition: height 0.4s var(--ease);
}
.ch-hours i.bad {
  background: var(--danger);
}
.ch.off .ch-hours i {
  background: color-mix(in srgb, var(--text) 18%, transparent);
}

.ch-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 2px;
}
.ch-stat {
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.ch-stat b {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text);
}
.ch-stat em {
  font-style: normal;
}
.ch-stat em.bad {
  color: var(--danger);
}
.ch-note {
  margin-left: auto;
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 96px;
}
.ch-note.ok {
  color: var(--ok);
}
.ch-note.bad {
  color: var(--danger);
}
.ch-test {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 23px;
  padding: 0 7px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-2);
  font-size: 10.5px;
  cursor: pointer;
}
.ch-test:hover:not(:disabled) {
  color: var(--text);
  border-color: var(--line-3);
}
.ch-test:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ch-test :deep(svg) {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.spin {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid color-mix(in srgb, var(--text) 22%, transparent);
  border-top-color: var(--accent);
  animation: nt-spin 0.7s linear infinite;
}
@keyframes nt-spin {
  to {
    transform: rotate(360deg);
  }
}

/* ---------- 事件路由 ---------- */
.rt-wrap {
  padding: 12px 18px 16px;
  overflow-x: auto;
}
.rtb {
  width: 100%;
  border-collapse: collapse;
  min-width: 560px;
}
.rtb th {
  font-weight: 500;
  text-align: center;
  padding: 0 0 8px;
}
.rtb th.rt-ev {
  text-align: left;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
  font-family: var(--font-mono);
  padding-left: 2px;
}
.rtb th.rt-cov {
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
  width: 52px;
}
.rch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.rch i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 5px;
}
.rch.off {
  opacity: 0.4;
}
.rtb td {
  border-top: 1px solid color-mix(in srgb, var(--line) 62%, transparent);
}
.rtb td.rt-ev {
  padding: 9px 12px 9px 2px;
  min-width: 190px;
}
.rtb td.rt-ev > span {
  display: inline-flex;
  flex-direction: column;
  gap: 1px;
  vertical-align: middle;
  min-width: 0;
}
.rtb td.rt-ev b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text);
}
.rtb td.rt-ev em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}
.lvl {
  display: inline-block;
  width: 3px;
  height: 22px;
  border-radius: 2px;
  margin-right: 8px;
  vertical-align: middle;
  opacity: 0.85;
}
.rt-cell {
  text-align: center;
  padding: 6px 0;
}
.sw {
  width: 21px;
  height: 21px;
  border-radius: 6px;
  border: 1px dashed color-mix(in srgb, var(--text) 22%, transparent);
  background: transparent;
  color: transparent;
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: all 0.14s var(--ease);
}
.sw:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
.sw.on {
  border: 1px solid transparent;
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
}
.sw.on:hover:not(:disabled) {
  background: color-mix(in srgb, var(--accent) 24%, transparent);
}
.sw.na,
.sw:disabled {
  cursor: not-allowed;
  opacity: 0.3;
}
.sw :deep(svg) {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.4;
}
.rtb td.rt-cov {
  text-align: center;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}
.rtb td.rt-cov b {
  font-weight: 500;
  color: var(--text);
}
.rtb td.rt-cov b.bad {
  color: var(--danger);
}
.rtb td.rt-cov em {
  font-style: normal;
  color: var(--text-4);
  font-size: 9.5px;
}
.rtb tr.dead {
  background: color-mix(in srgb, var(--danger) 4%, transparent);
}
.rtb tr.dead td.rt-ev b {
  color: color-mix(in srgb, var(--danger) 82%, var(--text));
}

.rt-cards {
  display: none;
  padding: 12px 14px 16px;
  gap: 8px;
  flex-direction: column;
}
.rc2 {
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 10px 12px;
  background: color-mix(in srgb, var(--surface-2) 50%, transparent);
}
.rc2.dead {
  border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.rc2-top {
  display: flex;
  align-items: center;
  gap: 0;
}
.rc2-top b {
  font-size: 12px;
  font-weight: 500;
  color: var(--text);
}
.rc2-top .cov {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
}
.rc2-top .cov.bad {
  color: var(--danger);
}
.rc2-hint {
  font-size: 9.5px;
  color: var(--text-4);
  margin: 3px 0 8px 11px;
}
.rc2-ch {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.cch {
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px dashed color-mix(in srgb, var(--text) 20%, transparent);
  background: transparent;
  color: var(--text-4);
  font-size: 10.5px;
  cursor: pointer;
}
.cch.on {
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  background: color-mix(in srgb, var(--accent) 13%, transparent);
  color: var(--accent);
}
.cch.na,
.cch:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

/* ---------- 发送记录 ---------- */
.dl-head,
.dl-row {
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr) 60px 62px 62px 56px;
  align-items: center;
  gap: 8px;
  padding: 0 18px;
}
.dl-head {
  height: 28px;
  font-size: 9.5px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-4);
  font-family: var(--font-mono);
  border-bottom: 1px solid color-mix(in srgb, var(--line) 62%, transparent);
  margin-top: 12px;
}
.dl-head .ta-r,
.dl-ms {
  text-align: right;
}
.dl-list {
  padding: 4px 0 8px;
}
.dl-row {
  min-height: 46px;
  padding-top: 7px;
  padding-bottom: 7px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 40%, transparent);
  position: relative;
}
.dl-row:last-child {
  border-bottom: 0;
}
.dl-row.fail {
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 7%, transparent), transparent 42%);
}
.dl-time {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.dl-time b {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text);
  font-weight: 500;
}
.dl-time em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}
.dl-ev {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dl-ev b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dl-ev em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dl-ev em.err {
  color: var(--danger);
  font-size: 9.5px;
}
.ch-tag {
  display: inline-grid;
  place-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid transparent;
  font-size: 10px;
  white-space: nowrap;
}
.dl-merged {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
}
.dl-res .chip {
  height: 19px;
  font-size: 9.5px;
  padding: 0 6px;
}
.dl-ms {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
}
.dl-retry {
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--danger) 32%, transparent);
  background: color-mix(in srgb, var(--danger) 9%, transparent);
  color: var(--danger);
  font-size: 10px;
  cursor: pointer;
  white-space: nowrap;
}
.dl-retry:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.dl-empty {
  padding: 36px 18px;
  text-align: center;
  font-size: 12px;
  color: var(--text-4);
}
.dl-more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: calc(100% - 36px);
  margin: 10px 18px 4px;
  height: 32px;
  border-radius: 8px;
  border: 1px dashed var(--line-2);
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  cursor: pointer;
}
.dl-more:hover {
  color: var(--text);
  border-color: color-mix(in srgb, var(--accent) 34%, transparent);
}
.dl-more :deep(svg) {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}

/* ---------- 右栏 ---------- */
.sil-range {
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.sil-range b {
  font-family: var(--font-mono);
  font-size: 19px;
  font-weight: 500;
  color: var(--text);
}
.sil-range span {
  color: var(--text-4);
  font-size: 12px;
}
.sil-range em {
  margin-left: auto;
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
}
.sil-track {
  display: flex;
  gap: 2px;
  margin-top: 12px;
}
.sil-track i {
  flex: 1 1 0;
  height: 26px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--accent) 30%, transparent);
}
.sil-track i.q {
  background: repeating-linear-gradient(
    135deg,
    color-mix(in srgb, var(--text) 4.5%, transparent),
    color-mix(in srgb, var(--text) 4.5%, transparent) 2px,
    color-mix(in srgb, var(--text) 1%, transparent) 2px,
    color-mix(in srgb, var(--text) 1%, transparent) 5px
  );
}
.sil-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 5px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}
.sil-note {
  margin: 12px 0 0;
  font-size: 10.5px;
  line-height: 1.65;
  color: var(--text-3);
}
.sil-note b {
  color: var(--text-2);
  font-weight: 500;
}
.sil-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding: 8px 10px;
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
  text-align: left;
}
.cb {
  width: 15px;
  height: 15px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--text) 26%, transparent);
  display: grid;
  place-items: center;
  flex: 0 0 15px;
}
.cb.on {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.cb :deep(svg) {
  width: 10px;
  height: 10px;
  stroke: currentColor;
  fill: none;
  stroke-width: 3;
}

.tgl {
  width: 34px;
  height: 19px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 10%, transparent);
  padding: 2px;
  cursor: pointer;
  display: flex;
  align-items: center;
  transition: background 0.18s var(--ease);
}
.tgl i {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--text-3);
  transition: transform 0.18s var(--ease), background 0.18s var(--ease);
}
.tgl.on {
  background: color-mix(in srgb, var(--accent) 26%, transparent);
  border-color: color-mix(in srgb, var(--accent) 34%, transparent);
}
.tgl.on i {
  transform: translateX(15px);
  background: var(--accent);
}

.pol-body {
  padding-top: 12px;
}
.pol-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 45%, transparent);
}
.pol-row:last-of-type {
  border-bottom: 0;
}
.pol-k {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  color: var(--text-3);
}
.pol-k :deep(svg) {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.pol-row b {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--text);
}
.pol-note {
  margin: 10px 0 0;
  font-size: 10px;
  line-height: 1.65;
  color: var(--text-4);
}

/* ---------- 编辑弹窗 ---------- */
.ed-status {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.ed-err {
  font-size: 11px;
  color: var(--danger);
  flex: 1;
  min-width: 0;
}
.ed-sub {
  font-size: 11px;
  color: var(--text-3);
}
.ed-test {
  margin: 0 0 12px;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 11px;
  background: color-mix(in srgb, var(--ok) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--ok) 22%, transparent);
  color: var(--ok);
}
.ed-test.bad {
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
  color: var(--danger);
}
.ed-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.fld {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.fld.wide {
  grid-column: 1 / -1;
}
.fld > span {
  font-size: 10px;
  color: var(--text-4);
  letter-spacing: 0.02em;
}
.fld input,
.fld textarea {
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--text);
  font-size: 11.5px;
  padding: 7px 9px;
  font-family: var(--font-mono);
  outline: none;
  resize: vertical;
}
.fld input:focus,
.fld textarea:focus {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}
.ed-enable {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  outline: none;
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
  cursor: pointer;
}
.ed-enable span {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ed-enable b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text);
}
.ed-enable em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
}
.ed-enable:focus-visible {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}

/* ---------- 首屏镜像骨架 / 错误态 ---------- */
.nt-prog { font-size: 11px; color: var(--text-3); align-self: center; white-space: nowrap; }
.nt-m-klabel { display: inline-block; width: 56px; height: 10px; border-radius: 5px; }
.nt-m-kpi { display: inline-block; width: 52px; height: 21px; border-radius: 6px; vertical-align: middle; }
.nt-m-kpid { display: inline-block; width: 76%; height: 9px; border-radius: 5px; margin-top: 3px; }
.ch--mirror { cursor: default; }
.ch--mirror:hover { transform: none; border-color: var(--line); }
.nt-m-ico { width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto; }
.ch--mirror .ch-id { flex: 1; min-width: 0; }
.nt-m-ch { display: block; width: 52%; height: 12px; border-radius: 5px; }
.nt-m-vendor { display: block; width: 74%; height: 8px; border-radius: 4px; margin-top: 4px; }
.nt-m-status { width: 44px; height: 18px; border-radius: 5px; flex: 0 0 auto; }
.nt-m-target { display: block; width: 76%; height: 10px; border-radius: 4px; }
.nt-m-hour { flex: 1 1 0; min-width: 1px; border-radius: 1px; }
.nt-m-stat { width: 64px; height: 10px; border-radius: 4px; }
.nt-m-note { flex: 1; max-width: 86px; height: 10px; border-radius: 4px; }
.nt-m-tbtn { width: 52px; height: 24px; border-radius: 7px; flex: 0 0 auto; }
.rt-wrap--mirror { cursor: default; }
.nt-m-th { display: inline-block; width: 42px; height: 10px; border-radius: 4px; }
.nt-m-thch { display: inline-block; width: 28px; height: 10px; border-radius: 4px; }
.nt-m-chip { display: inline-block; width: 84px; height: 20px; border-radius: 6px; }
.nt-m-ev { display: inline-flex; flex-direction: column; gap: 4px; vertical-align: middle; }
.nt-m-evname { display: inline-block; width: 96px; height: 11px; border-radius: 4px; }
.nt-m-evsub { display: inline-block; width: 128px; height: 8px; border-radius: 4px; }
.nt-m-sw { display: inline-block; width: 20px; height: 20px; border-radius: 6px; }
.nt-m-cov { display: inline-block; width: 28px; height: 12px; border-radius: 4px; }
.rc2--mirror { cursor: default; }
.nt-m-cch { width: 42px; height: 24px; border-radius: 6px; }
.dl-row--mirror { cursor: default; }
.nt-m-dltime { width: 40px; height: 12px; border-radius: 4px; }
.nt-m-dltitle { display: block; width: 46%; height: 10px; border-radius: 4px; }
.nt-m-dlsub { display: block; width: 80%; height: 9px; border-radius: 4px; margin-top: 5px; }
.nt-m-dlch { width: 42px; height: 18px; border-radius: 5px; }
.nt-m-dlres { width: 46px; height: 18px; border-radius: 5px; }
.nt-m-dlms { width: 42px; height: 10px; border-radius: 4px; margin-left: auto; }
.nt-m-card { padding: 0 0 14px; }
.nt-m-cardh { display: inline-block; width: 72px; height: 12px; border-radius: 5px; }
.nt-m-toggle { width: 34px; height: 19px; border-radius: 10px; margin-left: auto; }
.nt-m-line { display: block; width: 80%; height: 10px; border-radius: 5px; margin: 12px 16px 0; }
.nt-m-line.short { width: 54%; }
.nt-m-track { display: block; height: 20px; border-radius: 6px; margin: 12px 16px 0; }
.nt-m-prow { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 16px 0; }
.nt-m-pk { width: 84px; height: 10px; border-radius: 4px; }
.nt-m-pv { width: 52px; height: 10px; border-radius: 4px; }
.nt-m-bar { display: block; height: 12px; border-radius: 6px; margin: 12px 16px 0; }
.nt-loaderr { border-radius: var(--r-lg); padding: 46px 20px; }
.nt-loaderr > svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.nt-loaderr b { font-size: 13.5px; color: var(--text); }
.nt-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 460px; }

/* ---------- 响应式 ---------- */
@media (max-width: 1240px) {
  .nt-grid {
    grid-template-columns: minmax(0, 1fr) 300px;
  }
  .ch-grid {
    grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  }
}

@media (max-width: 1080px) {
  .nt-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .nt-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .share-card {
    grid-column: 1 / -1;
  }
  .share-card .card-body {
    padding-top: 12px;
  }
}

@media (max-width: 860px) {
  .rt-wrap {
    display: none;
  }
  .rt-cards {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .nt-side {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 620px) {
  .rt-cards {
    display: flex;
    flex-direction: column;
  }
  .nt-side {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 700px) {
  .view.is-active {
    padding-bottom: 84px;
  }
  .ch-grid {
    grid-template-columns: 1fr;
    padding: 14px 14px 16px;
  }
  .dl-head {
    display: none;
  }
  .dl-row {
    grid-template-columns: 50px minmax(0, 1fr) auto auto;
    grid-template-areas:
      'time ev ch res'
      'time ev ms ms';
    gap: 2px 7px;
    padding: 9px 14px 11px;
    row-gap: 3px;
  }
  .dl-time {
    grid-area: time;
    align-self: start;
    padding-top: 1px;
  }
  .dl-ev {
    grid-area: ev;
  }
  .dl-res {
    grid-area: res;
    justify-self: end;
  }
  .dl-ms {
    grid-area: ms;
    justify-self: end;
  }
  .dl-merged {
    display: none;
  }
  .dl-act {
    display: none;
  }
  .ch-tag {
    grid-area: ch;
    display: inline-grid;
    align-self: center;
    height: 18px;
    font-size: 9.5px;
    padding: 0 5px;
  }
  .dl-row.fail {
    grid-template-areas:
      'time ev ch res'
      'time ev ms ms'
      'time act act act';
  }
  .dl-act {
    grid-area: act;
    display: block;
    justify-self: end;
    margin-top: 4px;
  }
  .dl-ev em.err {
    white-space: normal;
  }
}

@media (max-width: 420px) {
  .peak {
    display: none;
  }
  .page-actions .btn {
    flex: 1 1 0;
  }
  .ch-id em {
    display: none;
  }
  .ch-note {
    max-width: 70px;
  }
  .ed-fields {
    grid-template-columns: 1fr;
  }
  .sil-range b {
    font-size: 17px;
  }
}
</style>
