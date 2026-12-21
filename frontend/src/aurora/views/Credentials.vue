<template>
  <section class="view is-active" data-view="credentials">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Providers / Key Rotation</div>
        <h1>凭据轮换</h1>
        <p>
          AccessKey 没有到期日。它不会自己失效，只会一直有效——所以这里管的不是「什么时候过期」，
          而是「你答应过什么时候换」。一把钥匙用满一年没动过，是这份清单里最常见的风险。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load">
          <RefreshOutline />重新体检
        </AButton>
        <AButton @click="router.push('/v2/credentials/revoke')">
          <AlertCircleOutline />应急吊销
        </AButton>
        <AButton variant="primary" :disabled="!queue.length || firstLoad" @click="openSchedule(queue[0])">
          <CalendarOutline />排下一次
        </AButton>
      </div>
    </div>

    <div v-if="firstLoad" class="ck-brief ck-brief-mirror" aria-busy="true" aria-label="正在读取凭据体检结果">
      <span class="sk-b ck-m-bic" />
      <div class="ck-brief-t">
        <span class="sk-b ck-m-bt" />
        <span class="sk-b ck-m-bs" />
      </div>
      <span class="sk-b ck-m-bn" />
    </div>
    <div v-else-if="!loadError || loadedOnce" class="ck-brief" :class="brief.tone">
      <component :is="brief.tone === 'ok' ? CheckmarkCircleOutline : brief.tone === 'danger' ? AlertCircleOutline : WarningOutline" />
      <div class="ck-brief-t">
        <b>{{ brief.title }}</b>
        <span>{{ brief.sub }}</span>
      </div>
      <span class="ck-brief-n">待处理 {{ queue.length }}</span>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><KeyOutline />在管钥匙</div>
        <div class="v tnum"><span v-if="firstLoad" class="sk-b ck-m-num" /><template v-else>{{ liveCount }}</template></div>
        <div class="d"><span v-if="firstLoad" class="sk-b ck-m-desc" /><template v-else>{{ exCount }} 把不轮换 · {{ totalImpact }} 个资源</template></div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': counts.fail > 0 }">
        <div class="l"><AlertCircleOutline />已失效</div>
        <div class="v tnum"><span v-if="firstLoad" class="sk-b ck-m-num" /><template v-else>{{ counts.fail }}</template></div>
        <div class="d"><span v-if="firstLoad" class="sk-b ck-m-desc" /><template v-else>{{ counts.fail ? '现在就已经调不通' : '没有失效的凭据' }}</template></div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': counts.overdue > 0 }">
        <div class="l"><TimeOutline />超期未换</div>
        <div class="v tnum"><span v-if="firstLoad" class="sk-b ck-m-num" /><template v-else>{{ counts.overdue }}</template></div>
        <div class="d"><span v-if="firstLoad" class="sk-b ck-m-desc" /><template v-else>{{ counts.overdue ? `最久 ${worstOverdue} 天` : '全部在轮换周期内' }}</template></div>
      </div>
      <div class="kpi">
        <div class="l"><WarningOutline />未设轮换周期</div>
        <div class="v tnum"><span v-if="firstLoad" class="sk-b ck-m-num" /><template v-else>{{ counts.none }}</template></div>
        <div class="d"><span v-if="firstLoad" class="sk-b ck-m-desc" /><template v-else>{{ counts.none ? '等于一直不轮换' : '每把都设了轮换周期' }}</template></div>
      </div>
    </div>

    <div v-if="firstLoad" class="ck-grid ck-mirror" aria-busy="true" aria-label="正在读取凭据轮换">
      <div class="ck-left">
        <div class="section-title">待处理<span class="sk-b ck-m-count" /></div>
        <div class="ck-list">
          <div v-for="n in 5" :key="n" class="ck-row ck-m-row">
            <span class="ck-logo sk-b ck-m-logo" />
            <div class="ck-main">
              <div class="ck-t">
                <span class="sk-b ck-m-name" />
                <span class="sk-b ck-m-tail" />
              </div>
              <div class="ck-s"><span class="sk-b ck-m-sub" /></div>
              <div class="ck-bar"><span class="sk-b ck-m-bar" /></div>
              <div class="ck-m"><span class="sk-b ck-m-meta" /></div>
            </div>
            <div class="ck-state">
              <span class="sk-b ck-m-chip" />
              <span class="sk-b ck-m-lt" />
            </div>
            <span class="sk-b ck-m-go ck-go" />
          </div>
        </div>
      </div>
      <aside class="ck-side">
        <div class="card ck-card">
          <div class="ck-card-h">
            <span class="sk-b ck-m-ch" />
            <span class="sk-b ck-m-chn" />
          </div>
          <div class="ck-days">
            <div v-for="n in 4" :key="n" class="ck-day">
              <div class="ck-day-h"><span class="sk-b ck-m-day" /></div>
              <div class="ck-day-b"><span class="sk-b ck-m-pill" /></div>
            </div>
          </div>
        </div>
        <div class="card ck-card">
          <div class="ck-card-h"><span class="sk-b ck-m-ch" /></div>
          <div class="ck-days">
            <div v-for="n in 2" :key="n" class="ck-day">
              <div class="ck-day-b"><span class="sk-b ck-m-broad" /></div>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <div v-else-if="loadError && !loadedOnce" class="card ck-error">
      <AlertCircleOutline />
      <b>凭据轮换数据加载失败</b>
      <span>请检查后端服务后重试；其它页面不受影响。</span>
      <AButton variant="primary" :loading="loading" @click="load">重新体检</AButton>
    </div>

    <div v-else class="ck-grid">
      <!-- 左：待处理队列 -->
      <div class="ck-left">
        <div class="section-title">待处理<span class="ck-count">{{ queue.length }}</span></div>

        <div v-if="!queue.length" class="card ck-none">
          <CheckmarkCircleOutline />
          <b>没有需要处理的钥匙</b>
          <span>全部在轮换周期内。下一次计划轮换在 {{ nextDueText }}。</span>
        </div>

        <div v-else class="ck-list">
          <div
            v-for="k in queue"
            :key="k.key"
            role="button"
            tabindex="0"
            v-row
            class="ck-row"
            :aria-label="`查看 ${k.name} 的轮换详情`"
            :class="{ flat: impactTotal(k.impact) === 0 }"
            @click="selected = k"
            @keydown.enter="selected = k"
            @keydown.space.prevent="selected = k"
          >
            <div class="ck-logo" :style="{ background: providerMeta(k.type).color }">{{ providerMeta(k.type).initial }}</div>

            <div class="ck-main">
              <div class="ck-t">
                <span class="ck-name">{{ k.name }}</span>
                <span class="ck-tail mono">{{ SRC_LABEL[k.source] }} {{ k.tail }}</span>
                <span v-if="plans[k.key]" class="ck-tag">已排 {{ shortDate(plans[k.key].date, today) }}</span>
              </div>
              <div class="ck-s">
                {{ providerMeta(k.type).name }} · {{ SCOPE_META[k.scope].label }} · {{ k.owner }} 负责
              </div>
              <div class="ck-bar">
                <i :class="stateOf(k, today)" :style="{ width: pct(k) + '%' }" />
              </div>
              <div class="ck-m">
                用了 {{ ageTextOf(ageDaysOf(k, today)) }}
                <span class="ck-m-last">
                  <i class="ck-dot" />{{ k.rotatedAt ? `上次轮换 ${shortDate(k.rotatedAt, today)}` : '从没轮换过' }}
                </span>
                <i class="ck-dot" />
                {{ k.cycleDays ? `轮换周期 ${k.cycleDays} 天` : '未设轮换周期' }}
                <span class="ck-imp-inline">{{ impactLine(k) }}</span>
              </div>
            </div>

            <div class="ck-state">
              <span class="chip" :class="STATE_META[stateOf(k, today)].tone">
                {{ STATE_META[stateOf(k, today)].label }}
              </span>
              <div class="ck-lt" :class="STATE_META[stateOf(k, today)].tone">{{ leftTextOf(k, today) }}</div>
              <div class="ck-imp">{{ impactLine(k) }}</div>
            </div>

            <AButton size="sm" class="ck-go" @click.stop="openSchedule(k)">安排</AButton>
          </div>
        </div>

        <div v-if="rest.length" class="ck-rest">
          <button class="ck-rest-h" @click="showRest = !showRest">
            <ChevronForwardOutline :class="{ open: showRest }" />
            {{ showRest ? '收起' : `还有 ${rest.length} 把在轮换周期内（展开看一眼）` }}
          </button>
          <div v-if="showRest" class="ck-list">
            <div
              v-for="k in rest"
              :key="k.key"
              role="button"
              tabindex="0"
              v-row
              class="ck-row slim"
              :aria-label="`查看 ${k.name} 的轮换详情`"
              @click="selected = k"
              @keydown.enter="selected = k"
              @keydown.space.prevent="selected = k"
            >
              <div class="ck-logo sm" :style="{ background: providerMeta(k.type).color }">{{ providerMeta(k.type).initial }}</div>
              <div class="ck-main">
                <div class="ck-t">
                  <span class="ck-name">{{ k.name }}</span>
                  <span class="ck-tail mono">{{ SRC_LABEL[k.source] }} {{ k.tail }}</span>
                </div>
                <div class="ck-m">用了 {{ ageTextOf(ageDaysOf(k, today)) }} · 计划 {{ shortDate(dueDayOf(k) || '', today) || '—' }}</div>
              </div>
              <div class="ck-state">
                <div class="ck-lt ok">{{ leftTextOf(k, today) }}</div>
                <div class="ck-imp">{{ impactLine(k) }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 右：日程与风险 -->
      <aside class="ck-side">
        <div class="card ck-card">
          <div class="ck-card-h">
            <CalendarOutline /><b>未来 5 周</b>
            <span class="ck-card-n">{{ calendar.length }} 天有安排</span>
          </div>
          <div class="ck-days">
            <div v-for="d in calendar" :key="d.date" class="ck-day" :class="{ frozen: d.frozen }">
              <div class="ck-day-h">
                <b>{{ shortDate(d.date, today) }}</b>
                <span>{{ weekdayOf(d.date) }}</span>
                <em v-if="d.frozen">{{ d.frozen }}</em>
              </div>
              <div class="ck-day-b">
                <span v-for="k in d.keys" :key="k.key" class="ck-pill" :class="stateOf(k, today)">
                  {{ k.name }}
                </span>
              </div>
            </div>
            <div v-if="!calendar.length" class="ck-empty">没有需要排的轮换</div>
          </div>
          <p v-if="warnings.length" class="ck-warnline">
            <WarningOutline />{{ warnings[0] }}
          </p>
          <p class="ck-freeze">12-24 ~ 01-02 跨年冻结、月末与月初各一天不排变更，自动排期已避开。</p>
        </div>

        <div v-if="broad.length" class="card ck-card">
          <div class="ck-card-h"><ShieldCheckmarkOutline /><b>权限过大的钥匙</b></div>
          <p class="ck-card-s">全量权限，且至少 3 个资源靠它活着。泄露一次，等于把整个账号交出去。</p>
          <button v-for="k in broad" :key="k.key" class="ck-broad" @click="selected = k">
            <span class="ck-broad-n">{{ k.name }}</span>
            <span class="ck-broad-t">{{ impactTotal(k.impact) }} 个资源</span>
            <ChevronForwardOutline />
          </button>
          <p class="ck-card-s" style="margin: 10px 0 0">建议拆成项目级子账号 + 只读 Key，主账号只留给人用。</p>
        </div>
      </aside>
    </div>

    <!-- 抽屉：一把钥匙的一生 -->
    <AuroraDrawer
      v-if="selected"
      :show="true"
      size="lg"
      :meta="`${providerMeta(selected.type).name} · ${SRC_LABEL[selected.source]}账户 · 尾号 ${selected.tail}`"
      :title="selected.name"
      :accent="providerMeta(selected.type).color"
      @update:show="(v: boolean) => !v && (selected = null)"
    >
      <template #icon>
        <b class="ck-ini">{{ providerMeta(selected.type).initial }}</b>
      </template>

          <div class="ck-verdict" :class="STATE_META[stateOf(selected, today)].tone">
            <span class="chip" :class="STATE_META[stateOf(selected, today)].tone">
              {{ STATE_META[stateOf(selected, today)].label }}
            </span>
            <p>{{ verdictLine(selected) }}</p>
          </div>

          <!-- 告警中心里的同一条：不是重复，是告诉人「已经有系统在跟了」 -->
          <div v-if="alertsFor(selected.key).length" class="ck-alerts">
            <button
              v-for="a in alertsFor(selected.key)"
              :key="a.id"
              class="ck-alert"
              :class="a.credKind"
              @click="openAlert(a)"
            >
              <span class="ck-alert-id mono">#{{ a.id }}</span>
              <b>告警中心</b>
              <span class="ck-alert-t">{{ a.title }}</span>
              <span class="ck-alert-go">去告警中心<ChevronForwardOutline /></span>
            </button>
          </div>

          <div class="ck-facts">
            <div>
              <div class="l">这把钥匙用了</div>
              <div class="v">{{ ageTextOf(ageDaysOf(selected, today)) }}</div>
            </div>
            <div>
              <div class="l">上次轮换</div>
              <div class="v">{{ selected.rotatedAt ? shortDate(selected.rotatedAt, today) : '从没换过' }}</div>
            </div>
            <div>
              <div class="l">轮换周期</div>
              <div class="v">{{ selected.cycleDays ? `${selected.cycleDays} 天` : '未设置' }}</div>
            </div>
            <div>
              <div class="l">权限范围</div>
              <div class="v">{{ SCOPE_META[selected.scope].label }}</div>
            </div>
          </div>

          <p class="hint" style="margin: 10px 0 0">
            {{ selected.cycleDays ? `计划轮换日 ${dueDayOf(selected)}，${leftTextOf(selected, today)}。` : '未设轮换周期：这把钥匙从接入那天起就不会再变，直到有人手动处理。' }}
            {{ SCOPE_META[selected.scope].hint }}
          </p>

          <div class="section-title" style="margin-top: 22px">如果这把钥匙今天失效</div>
          <div class="ck-imp-grid">
            <button class="ck-imp-cell" @click="go('/v2/domains')">
              <b class="tnum">{{ selected.impact.domains }}</b><span>解析域名</span>
            </button>
            <button class="ck-imp-cell" @click="go('/v2/sites')">
              <b class="tnum">{{ selected.impact.sites }}</b><span>加速站点</span>
            </button>
            <button class="ck-imp-cell" @click="go('/v2/certificates')">
              <b class="tnum">{{ selected.impact.certs }}</b><span>证书</span>
            </button>
          </div>
          <p class="hint" style="margin-top: 10px">
            {{
              impactTotal(selected.impact)
                ? `下一次同步会在这 ${impactTotal(selected.impact)} 个资源上失败。任务不会自己重试到成功，要等这里的凭据修好。`
                : '名下没有资源。换掉或直接删掉都不会有人受影响——留着只是多一个泄露面。'
            }}
          </p>

          <div class="section-title" style="margin-top: 22px">轮换记录</div>
          <div class="ck-tl">
            <div v-if="plans[selected.key]" class="ck-tl-row">
              <i class="ck-tl-dot plan" />
              <div class="ck-tl-body">
                <b>已排期</b>
                <span>{{ shortDate(plans[selected.key].date, today) }} {{ weekdayOf(plans[selected.key].date) }} · {{ winLabel(plans[selected.key].window) }}{{ plans[selected.key].review ? ' · 双人复核' : '' }}</span>
              </div>
              <em>待执行</em>
            </div>
            <div class="ck-tl-row">
              <i class="ck-tl-dot now" />
              <div class="ck-tl-body">
                <b>今天</b>
                <span>{{ leftTextOf(selected, today) }}</span>
              </div>
              <em>{{ today }}</em>
            </div>
            <div v-for="(h, i) in historyOf(selected.key)" :key="i" class="ck-tl-row">
              <i class="ck-tl-dot" :class="h.ok ? 'ok' : 'bad'" />
              <div class="ck-tl-body">
                <b>{{ h.ok ? '轮换完成' : '轮换未完成' }}</b>
                <span>
                  {{ h.oldTail === 'acme-old' ? '旧邮箱' : `尾号 ${h.oldTail}` }} → {{ h.newTail ? `尾号 ${h.newTail}` : '无新凭据' }}
                  · {{ h.by }}{{ h.note ? ` · ${h.note}` : '' }}
                </span>
              </div>
              <em>{{ shortDate(h.at, today) }}</em>
            </div>
            <div class="ck-tl-row">
              <i class="ck-tl-dot" />
              <div class="ck-tl-body">
                <b>首次录入</b>
                <span>{{ SCOPE_META[selected.scope].label }}，负责人 {{ selected.owner }}</span>
              </div>
              <em>{{ shortDate(selected.createdAt, today) }}</em>
            </div>
          </div>

          <div v-if="selected.scope === 'full' || stateOf(selected, today) === 'fail'" class="ck-tips">
            <div class="ck-tips-h"><InformationCircleOutline />换之前先确认三件事</div>
            <ul>
              <li>这把钥匙有没有被写进 CI、脚本或本地配置。换了那边会一起断，而且不会报错，只会失败。</li>
              <li>换的窗口里有没有发布或定时任务指着这个账户。有就换到窗口外，别赌它这一轮没在跑。</li>
              <li>换完盯 24 小时的同步记录。凭据问题不立刻报错，会等到下一次同步才浮出来。</li>
            </ul>
          </div>
      <template #foot>
        <AButton @click="go('/v2/providers')">去服务商页</AButton>
        <AButton variant="primary" @click="openSchedule(selected)">
          <SwapHorizontalOutline />安排轮换
        </AButton>
      </template>
    </AuroraDrawer>

    <!-- 弹窗：安排轮换 -->
    <AppModal
      v-if="scheduling"
      title="安排轮换"
      :subtitle="`${scheduling.name} · 尾号 ${scheduling.tail}`"
      :icon="CalendarOutline"
      size="md"
      :busy="saving"
      :mask-closable="!saving"
      @close="scheduling = null"
    >
      <div class="ck-form">
        <div class="field">
          <label>日期</label>
          <div class="control">
            <input v-model="form.date" type="date" :min="today" />
          </div>
          <div v-if="formFrozen" class="hint bad">{{ formFrozen }}，换一天</div>
          <div v-else class="hint">
            {{ fullDate(form.date) }} {{ weekdayOf(form.date) }} · 这天已有 {{ dayLoad }} 把{{ dayLoad >= 2 ? '，再加就超过每天 2 把了' : '' }}
          </div>
        </div>

        <div class="field">
          <label>执行窗口</label>
          <div class="ck-opts three">
            <button
              v-for="w in WINDOWS"
              :key="w.key"
              type="button"
              :class="{ on: form.window === w.key }"
              @click="form.window = w.key"
            >
              <b>{{ w.label }}</b><span>{{ w.hint }}</span>
            </button>
          </div>
        </div>

        <div class="field">
          <label>切换方式</label>
          <div class="ck-opts">
            <button
              v-for="m in MODES"
              :key="m.key"
              type="button"
              :class="{ on: form.mode === m.key }"
              @click="form.mode = m.key"
            >
              <b>{{ m.label }}</b><span>{{ m.hint }}</span>
            </button>
          </div>
        </div>

        <label class="ck-check">
          <input v-model="form.review" type="checkbox" />
          <span><b>双人复核</b>：切换前需要另一位管理员在变更审批里点一次确认</span>
        </label>

        <div class="ck-note" :class="{ warn: impactTotal(scheduling.impact) > 0 }">
          <WarningOutline />
          <span v-if="impactTotal(scheduling.impact)">
            {{ impactTotal(scheduling.impact) }} 个资源依赖这把钥匙。默认走「双钥并存」，新钥匙验证通过才切换，
            旧钥匙保留 7 天——但这 7 天里两把都能用，别忘了解除旧的。
          </span>
          <span v-else>名下没有资源，随时可以换；换完建议直接把它删掉。</span>
        </div>
      </div>

      <template #foot>
        <AButton :disabled="saving" @click="scheduling = null">取消</AButton>
        <AButton variant="primary" :loading="saving" :disabled="saving || !!formFrozen" @click="savePlan">排入日程</AButton>
      </template>
    </AppModal>

    <div v-if="toast" class="ck-toast" role="status" aria-live="polite" :style="toast.bad ? 'background:var(--danger);color:#fff' : ''">{{ toast.text }}</div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  RefreshOutline,
  CalendarOutline,
  KeyOutline,
  AlertCircleOutline,
  CheckmarkCircleOutline,
  ShieldCheckmarkOutline,
  WarningOutline,
  TimeOutline,
  SwapHorizontalOutline,
  ChevronForwardOutline,
  InformationCircleOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { providerMeta } from '../lib';
import AppModal from '../components/AppModal.vue';
import {
  type CredKey,
  type PlanDay,
  STATE_META,
  SCOPE_META,
  queueOf,
  briefOf,
  planOf,
  planWarnings,
  broadKeys,
  stateOf,
  leftTextOf,
  ageTextOf,
  ageDaysOf,
  dueDayOf,
  dayDiff,
  shortDate,
  weekdayOf,
  impactTotal,
  baseDayOf,
  frozenOf,
  addDays,
  todayStr,
} from '../credentials';

const route = useRoute();
const router = useRouter();

const loading = ref(true);
/** 成功拿到过一次数据才离开骨架；已有旧数据时刷新保留旧内容 */
const loadedOnce = ref(false);
const loadError = ref(false);
let inflight = false;
const firstLoad = computed(() => loading.value && !loadedOnce.value);
const keys = ref<CredKey[]>([]);
/** 告警中心里正在跟踪的凭据类告警：和本页同源，所以数字不会打架 */
const credAlerts = ref<any[]>([]);
const plans = ref<Record<string, any>>({});
const history = ref<Record<string, any[]>>({});
const today = ref(todayStr());

const selected = ref<CredKey | null>(null);
const showRest = ref(false);

const live = computed(() => keys.value.filter((k) => !k.disabled && !k.exempt));
const exCount = computed(() => keys.value.filter((k) => k.exempt).length);
const liveCount = computed(() => live.value.length);
const totalImpact = computed(() => keys.value.reduce((n, k) => n + impactTotal(k.impact), 0));

const counts = computed(() => {
  const c = { fail: 0, overdue: 0, soon: 0, none: 0 };
  for (const k of live.value) {
    const s = stateOf(k, today.value);
    if (s === 'fail') c.fail++;
    else if (s === 'overdue') c.overdue++;
    else if (s === 'soon') c.soon++;
    else if (s === 'none') c.none++;
  }
  return c;
});

const worstOverdue = computed(() => {
  let worst = 0;
  for (const k of live.value) {
    if (stateOf(k, today.value) !== 'overdue') continue;
    worst = Math.max(worst, -(dueDayOf(k) ? dayDiff(today.value, dueDayOf(k)!) : 0));
  }
  return worst;
});

const queue = computed(() => queueOf(keys.value, today.value));
const rest = computed(() => keys.value.filter((k) => stateOf(k, today.value) === 'ok'));
const brief = computed(() => briefOf(keys.value, today.value));
const broad = computed(() => broadKeys(keys.value));

const nextDueText = computed(() => {
  const dues = rest.value.map((k) => dueDayOf(k)).filter(Boolean).sort() as string[];
  return dues.length ? shortDate(dues[0], today.value) : '暂未安排';
});

/** 自动排期 + 人工已排的，合并成一张日程 */
const calendar = computed<PlanDay[]>(() => {
  const manual: Record<string, CredKey[]> = {};
  for (const k of keys.value) {
    const p = plans.value[k.key];
    if (!p || !p.date) continue;
    (manual[p.date] ||= []).push(k);
  }
  const auto = planOf(
    keys.value.filter((k) => !plans.value[k.key]),
    today.value,
    35,
  );
  const map = new Map<string, PlanDay>();
  for (const d of auto) map.set(d.date, { date: d.date, keys: [...d.keys], frozen: d.frozen });
  for (const [date, list] of Object.entries(manual)) {
    const hit = map.get(date);
    if (hit) hit.keys.push(...list);
    else map.set(date, { date, keys: list, frozen: frozenOf(date) || undefined });
    const f = frozenOf(date);
    if (f) map.get(date)!.frozen = f;
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 7);
});

const warnings = computed(() => planWarnings(calendar.value, today.value));

/* ---------------- 展示辅助 ---------------- */

function pct(k: CredKey) {
  const cycle = k.cycleDays || 365;
  const used = dayDiff(baseDayOf(k), today.value);
  return Math.min(100, Math.max(6, Math.round((used / cycle) * 100)));
}

function impactLine(k: CredKey) {
  const parts: string[] = [];
  if (k.impact.domains) parts.push(`域名 ${k.impact.domains}`);
  if (k.impact.sites) parts.push(`站点 ${k.impact.sites}`);
  if (k.impact.certs) parts.push(`证书 ${k.impact.certs}`);
  return parts.length ? parts.join(' · ') : '名下无资源';
}

function verdictLine(k: CredKey) {
  const s = stateOf(k, today.value);
  const base = STATE_META[s].hint;
  if (s === 'overdue') {
    return '它现在还能用，明天也能用——这正是问题：不换不会失效，所以没人会主动发现，直到出事。';
  }
  if (s === 'fail') {
    return `最近一次验证失败。${impactTotal(k.impact) ? `名下有 ${impactTotal(k.impact)} 个资源，下一次同步就会失败。` : '名下没有资源，直接换掉即可。'}`;
  }
  if (s === 'none') return '从没设过轮换周期。等于从接入那天起，这把钥匙就不会再变。';
  return base;
}

function historyOf(key: string) {
  return history.value[key] || [];
}

function go(path: string) {
  selected.value = null;
  router.push(path);
}

/* ---------------- 排期弹窗 ---------------- */

const SRC_LABEL: Record<string, string> = { dns: 'DNS 解析', cdn: 'CDN 加速', cert: '证书' };

const WINDOWS = [
  { key: 'low', label: '02:00 – 04:00', hint: '业务低谷' },
  { key: 'noon', label: '12:30 – 13:30', hint: '午休窗口' },
  { key: 'now', label: '立即', hint: '不排队' },
];

const MODES = [
  { key: 'pair', label: '双钥并存', hint: '先建新钥、验证通过再切，旧钥留 7 天' },
  { key: 'replace', label: '直接替换', hint: '快，但出错没有退路' },
];

const scheduling = ref<CredKey | null>(null);
const saving = ref(false);
const form = ref({ date: '', window: 'low', mode: 'pair', review: false });

const formFrozen = computed(() => (form.value.date ? frozenOf(form.value.date) : null));

const dayLoad = computed(() => {
  const d = calendar.value.find((x) => x.date === form.value.date);
  if (!d) return 0;
  return d.keys.filter((k) => k.key !== scheduling.value?.key).length;
});

function firstFreeDay(from: string) {
  // 今天不排：换钥要人在旁边看着，默认从明天开始
  const start = today.value;
  let cur = dayDiff(start, from) >= 1 ? from : addDays(start, 1);
  for (let i = 0; i < 45; i++) {
    // 算占用时要排掉自己：自动排期里已经给这把钥匙占了一天，否则一打开就往后跳一周
    const day = calendar.value.find((d) => d.date === cur);
    const load = (day?.keys || []).filter((k) => k.key !== scheduling.value?.key).length;
    if (!frozenOf(cur) && load < 2) return cur;
    cur = addDays(cur, 1);
  }
  return from;
}

function openSchedule(k: CredKey) {
  scheduling.value = k;
  const due = dueDayOf(k);
  const base = due && dayDiff(today.value, due) > 1 ? due : today.value;
  form.value = {
    date: firstFreeDay(base),
    window: 'low',
    mode: 'pair',
    review: impactTotal(k.impact) >= 3,
  };
}

async function savePlan() {
  if (!scheduling.value || saving.value) return;
  saving.value = true;
  try {
    const res = await api<any>('POST', '/credentials/plan', {
      key: scheduling.value.key,
      ...form.value,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    plans.value = { ...plans.value, [scheduling.value.key]: res.data?.plan || res.data || form.value };
    messageOk(res?.msg || '已排入日程');
    scheduling.value = null;
  } catch (e: any) {
    messageErr(e?.message || '保存失败，排期未生效');
  } finally {
    saving.value = false;
  }
}

/* ---------------- toast（复用全局的 message 太吵，这里用轻提示） ---------------- */

const toast = ref<{ text: string; bad: boolean } | null>(null);
let toastTimer: any = null;

function say(text: string, bad = false) {
  toast.value = { text, bad };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = null), 2600);
}
function messageOk(t: string) {
  say(t);
}
function messageErr(t: string) {
  say(t, true);
}


/** 原生日期框在中文浏览器里也常显示成 MM/DD，下面补一句确定的写法 */
function fullDate(s: string) {
  if (!s) return '';
  const [y, m, d] = s.split('-');
  return `${y} 年 ${Number(m)} 月 ${Number(d)} 日`;
}

function winLabel(key: string) {
  return WINDOWS.find((w) => w.key === key)?.label || key;
}

/* ---------------- 数据 ---------------- */

function alertsFor(key: string) {
  return credAlerts.value.filter((a) => a.target?.id === key && a.state !== 'resolved');
}

/** 从凭据页跳告警中心：带上 focus，进去直接展开这一条 */
function openAlert(a: any) {
  router.push({ path: '/v2/alerts', query: { focus: String(a.id) } });
}

async function load() {
  if (inflight) return;
  inflight = true;
  loading.value = true;
  try {
    const [res, al] = await Promise.all([
      api<any>('GET', '/credentials/overview'),
      api<any>('GET', '/credentials/alerts').catch(() => null),
    ]);
    if (res?.code !== 0) throw new Error(res?.msg || '凭据体检数据读取失败');
    credAlerts.value = Array.isArray(al?.data) ? al.data : [];
    const d = res.data || {};
    keys.value = Array.isArray(d.keys) ? d.keys : [];
    plans.value = d.plans || {};
    history.value = d.history || {};
    if (d.today) today.value = d.today;
    // 从服务商页点「轮换记录」进来时，直接打开那一把钥匙
    const want = String(route.query.key || '');
    if (want) selected.value = keys.value.find((k) => k.key === want) || null;
    loadError.value = false;
    loadedOnce.value = true;
  } catch {
    loadError.value = true;
    if (loadedOnce.value) messageErr('刷新失败，当前显示的是上一次的体检结果');
  } finally {
    loading.value = false;
    inflight = false;
  }
}

onMounted(load);
</script>

<style scoped>
/* ---------------- 结论带 ---------------- */
.ck-brief {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  margin-bottom: 14px;
  border-radius: var(--r-md);
  border: 1px solid color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 7%, var(--surface));
}
.ck-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.ck-brief.ok {
  border-color: color-mix(in srgb, var(--ok) 24%, transparent);
  background: color-mix(in srgb, var(--ok) 6%, var(--surface));
}
.ck-brief > svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: var(--warn);
  stroke-width: 1.8;
  fill: none;
}
.ck-brief.danger > svg {
  stroke: var(--danger);
}
.ck-brief.ok > svg {
  stroke: var(--ok);
}
.ck-brief-t {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.ck-brief-t b {
  font-size: 13px;
  color: var(--text);
}
.ck-brief-t span {
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.55;
}
.ck-brief-n {
  margin-left: auto;
  flex: 0 0 auto;
  font-size: 11px;
  font-family: var(--font-mono);
  color: var(--text-3);
  padding-top: 3px;
}

/* ---------------- 两栏 ---------------- */
.ck-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 18px;
  align-items: start;
}
.ck-left {
  min-width: 0;
}
.ck-count {
  margin-left: 6px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-4);
  font-weight: 500;
}

/* ---------------- 队列 ---------------- */
.ck-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ck-row {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) 152px auto;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition: border-color var(--dur-2), transform var(--dur-2), box-shadow var(--dur-2);
}
.ck-row:hover {
  border-color: color-mix(in srgb, var(--accent) 30%, var(--line));
  box-shadow: var(--shadow-md);
}
.ck-row.flat {
  background: color-mix(in srgb, var(--text) 1.5%, var(--surface));
}
.ck-row.slim {
  grid-template-columns: 26px minmax(0, 1fr) auto;
  padding: 9px 12px;
  box-shadow: none;
}
.ck-logo {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
  flex: 0 0 auto;
}
.ck-logo.sm {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  font-size: 10.5px;
}
.ck-logo.lg {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  font-size: 14px;
}
.ck-main {
  min-width: 0;
}
.ck-t {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.ck-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ck-tail {
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.ck-tag {
  flex: 0 0 auto;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 5px;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  font-family: var(--font-mono);
}
.ck-s {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ck-bar {
  height: 4px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  margin: 8px 0 6px;
  overflow: hidden;
}
.ck-bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  transition: width var(--dur-3);
}
.ck-bar i.fail,
.ck-bar i.overdue {
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 55%, transparent), var(--danger));
}
.ck-bar i.soon {
  background: linear-gradient(90deg, color-mix(in srgb, var(--warn) 50%, transparent), var(--warn));
}
.ck-bar i.none {
  background: repeating-linear-gradient(
    90deg,
    color-mix(in srgb, var(--warn) 45%, transparent) 0 6px,
    transparent 6px 10px
  );
}
.ck-m {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 10.5px;
  color: var(--text-3);
  font-family: var(--font-mono);
}
.ck-m-last {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.ck-dot {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--text-4);
}
.ck-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}
.ck-lt {
  font-size: 11px;
  font-weight: 600;
  font-family: var(--font-mono);
}
.ck-lt.danger {
  color: var(--danger);
}
.ck-lt.warn {
  color: var(--warn);
}
.ck-lt.ok {
  color: var(--ok);
}
.ck-lt.neutral {
  color: var(--text-3);
}
.ck-imp-inline {
  display: none;
  color: var(--text-4);
}
.ck-imp {
  font-size: 10.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.ck-go {
  flex: 0 0 auto;
  margin-left: 2px;
}

/* 空态 */
.ck-none {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 38px 20px;
  text-align: center;
}
.ck-none > svg {
  width: 26px;
  height: 26px;
  stroke: var(--ok);
  stroke-width: 1.6;
  fill: none;
}
.ck-none b {
  font-size: 13px;
}
.ck-none span {
  font-size: 11.5px;
  color: var(--text-3);
}

/* 折叠区 */
.ck-rest {
  margin-top: 12px;
}
.ck-rest-h {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 8px 2px;
  background: none;
  border: 0;
  color: var(--text-3);
  font-size: 11.5px;
  cursor: pointer;
  text-align: left;
}
.ck-rest-h:hover {
  color: var(--text);
}
.ck-rest-h svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  stroke-width: 2;
  fill: none;
  transition: transform var(--dur-2);
}
.ck-rest-h svg.open {
  transform: rotate(90deg);
}
.ck-rest .ck-list {
  margin-top: 6px;
}

/* ---------------- 右栏 ---------------- */
.ck-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  /* 队列有十一行，右栏跟着滚走就白做了 */
  position: sticky;
  top: 10px;
}
.ck-card {
  padding: 14px 15px;
}
.ck-card-h {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 10px;
}
.ck-card-h svg {
  width: 14px;
  height: 14px;
  stroke: var(--text-2);
  stroke-width: 1.8;
  fill: none;
}
.ck-card-h b {
  font-size: 12.5px;
}
.ck-card-n {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
}
.ck-card-s {
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.6;
  margin: 0 0 8px;
}
.ck-days {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ck-day {
  padding: 7px 0;
  border-bottom: 1px dashed color-mix(in srgb, var(--line) 60%, transparent);
}
.ck-day:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}
.ck-day-h {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ck-day-h b {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text);
}
.ck-day-h span {
  font-size: 10.5px;
  color: var(--text-4);
}
.ck-day-h em {
  margin-left: auto;
  font-style: normal;
  font-size: 9.5px;
  color: var(--warn);
  white-space: nowrap;
}
.ck-day-b {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}
.ck-pill {
  font-size: 10.5px;
  padding: 2px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ck-pill.fail,
.ck-pill.overdue {
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  color: var(--danger);
}
.ck-pill.soon,
.ck-pill.none {
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
}
.ck-freeze {
  margin: 10px 0 0;
  padding-top: 9px;
  border-top: 1px dashed var(--line-2);
  font-size: 10.5px;
  color: var(--text-4);
  line-height: 1.55;
}
.ck-empty {
  font-size: 11.5px;
  color: var(--text-4);
  padding: 6px 0;
}
.ck-warnline {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 10px 0 0;
  font-size: 10.5px;
  color: var(--warn);
  line-height: 1.5;
}
.ck-warnline svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  stroke-width: 2;
  fill: none;
}

.ck-broad {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 9px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-2);
}
.ck-broad + .ck-broad {
  margin-top: 6px;
}
.ck-broad:hover {
  border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
}
.ck-broad-n {
  font-size: 12px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ck-broad-t {
  margin-left: auto;
  font-size: 10.5px;
  font-family: var(--font-mono);
  color: var(--danger);
  flex: 0 0 auto;
}
.ck-broad svg {
  width: 12px;
  height: 12px;
  stroke: var(--text-4);
  stroke-width: 2;
  fill: none;
  flex: 0 0 auto;
}

/* ---------------- 抽屉 ---------------- */
.ck-ini {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
  /* 品牌色多数偏深（#1664FF 这类），直接铺在 12% 的同色底上几乎看不见。
     往白里提一档，保留色相的同时把对比度拉到能读。 */
  color: color-mix(in srgb, var(--sc) 55%, #fff);
}
.ck-verdict {
  padding: 11px 13px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
  background: color-mix(in srgb, var(--warn) 6%, transparent);
}
.ck-verdict.danger {
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.ck-verdict.ok {
  border-color: color-mix(in srgb, var(--ok) 24%, transparent);
  background: color-mix(in srgb, var(--ok) 6%, transparent);
}
.ck-verdict p {
  margin: 7px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-2);
}
.ck-facts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}
.ck-facts > div {
  padding: 9px 10px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--line-2);
}
.ck-facts .l {
  font-size: 10px;
  color: var(--text-4);
}
.ck-facts .v {
  font-size: 12.5px;
  font-weight: 600;
  margin-top: 3px;
  color: var(--text);
}
.ck-imp-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.ck-imp-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 11px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-2);
}
.ck-imp-cell:hover {
  border-color: color-mix(in srgb, var(--accent) 34%, var(--line));
}
.ck-imp-cell b {
  font-family: var(--font-display);
  font-size: 19px;
  font-weight: 600;
  color: var(--text);
}
.ck-imp-cell span {
  font-size: 10.5px;
  color: var(--text-3);
}

/* 时间线 */
.ck-tl {
  position: relative;
  padding-left: 4px;
}
.ck-tl-row {
  position: relative;
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 10px;
  padding: 0 0 14px;
}
.ck-tl-row:last-child {
  padding-bottom: 0;
}
.ck-tl-row::before {
  content: '';
  position: absolute;
  left: 6px;
  top: 12px;
  bottom: 0;
  width: 1px;
  background: var(--line-2);
}
.ck-tl-row:last-child::before {
  display: none;
}
.ck-tl-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-top: 3px;
  background: var(--surface);
  border: 1.5px solid var(--line-3);
  z-index: 1;
}
.ck-tl-dot.ok {
  border-color: var(--ok);
  background: color-mix(in srgb, var(--ok) 30%, var(--surface));
}
.ck-tl-dot.bad {
  border-color: var(--danger);
  background: color-mix(in srgb, var(--danger) 30%, var(--surface));
}
.ck-tl-dot.now {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}
.ck-tl-dot.plan {
  border-color: var(--accent);
  border-style: dashed;
}
.ck-tl-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ck-tl-body b {
  font-size: 12px;
  color: var(--text);
}
.ck-tl-body span {
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.55;
}
.ck-tl-row em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  padding-top: 2px;
}

.ck-alerts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
}
.ck-alert {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
  background: color-mix(in srgb, var(--warn) 6%, transparent);
  text-align: left;
  cursor: pointer;
}
.ck-alert.failed,
.ck-alert.leaked {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.ck-alert:hover {
  border-color: color-mix(in srgb, var(--danger) 46%, transparent);
}
.ck-alert-id {
  font-size: 10px;
  color: var(--text-4);
}
.ck-alert b {
  font-size: 11px;
  font-weight: 600;
  color: var(--text);
  flex: 0 0 auto;
}
.ck-alert-t {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ck-alert-go {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--accent);
}
.ck-alert-go svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  stroke-width: 2;
  fill: none;
}
.ck-tips {
  margin-top: 22px;
  padding: 13px 14px;
  border-radius: var(--r-sm);
  border: 1px dashed var(--line-2);
  background: var(--surface-2);
}
.ck-tips-h {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
}
.ck-tips-h svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  stroke-width: 1.8;
  fill: none;
}
.ck-tips ul {
  margin: 8px 0 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ck-tips li {
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.65;
}

/* ---------------- 弹窗 ---------------- */
.ck-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.ck-opts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.ck-opts.three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.ck-opts button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 9px 11px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-2), background var(--dur-2);
}
.ck-opts button:hover {
  border-color: color-mix(in srgb, var(--accent) 30%, var(--line));
}
.ck-opts button.on {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  background: color-mix(in srgb, var(--accent) 7%, var(--surface));
}
.ck-opts b {
  font-size: 12px;
  color: var(--text);
  font-family: var(--font-mono);
}
.ck-opts span {
  font-size: 10.5px;
  color: var(--text-3);
  line-height: 1.45;
}
.ck-check {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  cursor: pointer;
}
.ck-check input {
  margin-top: 2px;
  accent-color: var(--accent);
}
.ck-check span {
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.6;
}
.ck-check b {
  color: var(--text);
}
.ck-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.6;
}
.ck-note.warn {
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
  background: color-mix(in srgb, var(--warn) 6%, transparent);
  color: var(--text-2);
}
.ck-note svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: currentColor;
  stroke-width: 1.9;
  fill: none;
}
.hint.bad {
  color: var(--danger);
}

/* 轻提示 */
.ck-toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  z-index: 60;
  padding: 9px 16px;
  border-radius: 99px;
  font-size: 12px;
  background: color-mix(in srgb, var(--text) 88%, transparent);
  color: var(--surface);
  box-shadow: var(--shadow-lg);
}

/* 首屏镜像骨架：与真实队列行（4 列）/ 侧栏卡片同结构 */
.ck-mirror {
  pointer-events: none;
}
.ck-m-row {
  cursor: default;
}
.ck-m-row:hover {
  border-color: var(--line);
  box-shadow: var(--shadow-sm);
}
.ck-m-logo {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  flex: 0 0 auto;
}
.ck-m-row .ck-main {
  min-width: 0;
}
.ck-m-name {
  display: inline-block;
  width: 42%;
  height: 13px;
  border-radius: 5px;
  vertical-align: middle;
}
.ck-m-tail {
  display: inline-block;
  width: 64px;
  height: 10px;
  border-radius: 4px;
  margin-left: 8px;
  vertical-align: middle;
}
.ck-m-sub {
  display: block;
  width: 62%;
  height: 10px;
  border-radius: 4px;
  margin-top: 8px;
}
.ck-m-bar {
  display: block;
  width: 100%;
  height: 5px;
  border-radius: 99px;
  margin-top: 12px;
}
.ck-m-meta {
  display: block;
  width: 74%;
  height: 9px;
  border-radius: 4px;
  margin-top: 10px;
}
.ck-m-chip {
  display: block;
  width: 48px;
  height: 20px;
  border-radius: 99px;
}
.ck-m-lt {
  display: block;
  width: 64px;
  height: 9px;
  border-radius: 4px;
  margin-top: 7px;
}
.ck-m-go {
  display: block;
  width: 48px;
  height: 28px;
  border-radius: 8px;
}
.ck-m-count {
  display: inline-block;
  width: 18px;
  height: 10px;
  margin-left: 6px;
  border-radius: 4px;
  vertical-align: middle;
}
.ck-brief-mirror {
  align-items: center;
  border-color: var(--line);
  background: var(--surface);
}
.ck-m-bic {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.ck-m-bt {
  display: block;
  width: 36%;
  height: 12px;
  border-radius: 4px;
}
.ck-m-bs {
  display: block;
  width: 72%;
  height: 10px;
  border-radius: 4px;
  margin-top: 6px;
}
.ck-m-bn {
  display: block;
  width: 56px;
  height: 10px;
  border-radius: 4px;
  margin-left: auto;
  flex: 0 0 auto;
}
.ck-m-num {
  display: inline-block;
  width: 44px;
  height: 24px;
  border-radius: 5px;
  vertical-align: middle;
}
.ck-m-desc {
  display: inline-block;
  width: 78%;
  height: 10px;
  border-radius: 4px;
  vertical-align: middle;
}
.ck-m-ch {
  width: 84px;
  height: 12px;
  border-radius: 4px;
}
.ck-m-chn {
  width: 48px;
  height: 9px;
  border-radius: 4px;
  margin-left: auto;
}
.ck-m-day {
  display: block;
  width: 60px;
  height: 11px;
  border-radius: 4px;
}
.ck-m-pill {
  display: inline-block;
  width: 76px;
  height: 20px;
  border-radius: 99px;
}
.ck-m-broad {
  display: block;
  width: 100%;
  height: 34px;
  border-radius: 9px;
}
.ck-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 46px 20px;
  text-align: center;
  font-size: 12.5px;
  color: var(--text-2);
}
.ck-error > svg {
  width: 26px;
  height: 26px;
  stroke: var(--danger);
  fill: none;
  stroke-width: 1.6;
}
.ck-error b {
  font-size: 13px;
  color: var(--text);
}
.ck-error span {
  font-size: 11.5px;
  color: var(--text-3);
}
.ck-error .btn {
  margin-top: 6px;
}

/* ---------------- 响应式 ---------------- */
/* 全局容器查询在 980 以下把四格压成 2×2；本页四个数字都是短数字，四列更好扫 */
@media (min-width: 960px) {
  .kpi-row {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 1120px) {
  .ck-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .ck-side {
    position: static;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
}
@media (max-width: 900px) {
  /* 状态改成横排：竖排三行会把整行撑到 150px 高，一屏只看得见两条 */
  .ck-row {
    grid-template-columns: 34px minmax(0, 1fr) auto auto;
    grid-template-areas: 'logo main state go';
    gap: 10px;
  }
  .ck-logo {
    grid-area: logo;
    width: 34px;
    height: 34px;
    border-radius: 10px;
  }
  .ck-main {
    grid-area: main;
  }
  .ck-state {
    grid-area: state;
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }
  .ck-go {
    grid-area: go;
  }
  .ck-imp {
    display: none;
  }
  .ck-imp-inline {
    display: inline;
  }
  .ck-facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 720px) {
  .ck-side {
    grid-template-columns: minmax(0, 1fr);
  }
  .ck-brief-n {
    display: none;
  }
}
@media (max-width: 640px) {
  .ck-row {
    grid-template-columns: 32px minmax(0, 1fr);
    grid-template-areas:
      'logo main'
      'state state'
      'go go';
  }
  .ck-state {
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    flex-wrap: wrap;
  }
  .ck-go {
    justify-self: stretch;
    width: 100%;
  }
  .ck-imp-inline {
    display: none;
  }
  .ck-imp {
    display: block;
  }
  .ck-m-last {
    display: none;
  }
  .ck-imp-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .ck-opts {
    grid-template-columns: minmax(0, 1fr);
  }
  .ck-tl-row {
    grid-template-columns: 14px minmax(0, 1fr);
  }
  .ck-tl-row em {
    grid-column: 2;
    padding-top: 0;
  }
}
</style>
