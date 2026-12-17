<template>
  <section class="view is-active" data-view="overview">
    <div class="db">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />{{ dateLine }}</div>
          <h1>{{ greeting }}，{{ p ? p.me.name : '朋友' }}</h1>
          <p>{{ lead }}</p>
        </div>
        <div class="page-actions">
          <button class="btn" :disabled="loading" @click="load">
            <RefreshOutline />{{ loading ? '刷新中' : '刷新' }}
          </button>
          <button class="btn btn-primary" @click="router.push('/v2/incidents')">
            <AddOutline />记录事故
          </button>
        </div>
      </div>

      <!-- 骨架 -->
      <div v-if="loading && !p" class="db-skel">
        <div class="db-sk-brief" />
        <div class="db-sk-grid"><i v-for="n in 4" :key="n" /></div>
        <div class="db-sk-main" />
      </div>

      <template v-else-if="p">
        <!-- ============ 结论 ============ -->
        <div class="db-brief" :class="brief.tone">
          <div class="db-brief-ico">
            <WarningOutline v-if="brief.tone === 'danger' || brief.tone === 'warn'" />
            <CheckmarkCircleOutline v-else />
          </div>
          <div class="db-brief-t">
            <b>{{ brief.title }}</b>
            <span>{{ brief.sub }}</span>
          </div>
          <button class="btn btn-sm db-brief-go" @click="router.push(brief.to)">
            {{ brief.cta }}<ChevronForwardOutline />
          </button>
        </div>

        <!-- ============ 四格 ============ -->
        <div class="db-quad">
          <div class="card db-health" :class="p.health.level">
            <div class="db-ring">
              <svg viewBox="0 0 120 120">
                <circle class="tr" cx="60" cy="60" r="48" />
                <circle
                  class="vl"
                  cx="60"
                  cy="60"
                  r="48"
                  :stroke-dasharray="`${(p.health.score / 100) * 301.6} 302`"
                />
              </svg>
              <div class="db-ring-n tnum">{{ p.health.score }}</div>
            </div>
            <div class="db-health-t">
              <b>运行健康度</b>
              <span>{{ healthLabel }}</span>
              <em :title="p.health.basis">基于 {{ p.health.dims || 4 }} 项实算，未含事故与审批</em>
            </div>
          </div>

          <button class="card db-stat" @click="router.push('/v2/alerts')">
            <div class="db-stat-h"><AlertCircleOutline />正在响的告警</div>
            <div class="db-stat-n tnum" :class="{ danger: p.now.alerts.overdue > 0 }">{{ p.now.alerts.open }}</div>
            <div class="db-stat-d">
              {{ p.now.alerts.overdue ? `${p.now.alerts.overdue} 条超时未认领` : `${p.now.alerts.unacked} 条还没人接` }}
            </div>
            <div v-if="p.now.alerts.top" class="db-stat-top">{{ p.now.alerts.top.title }}</div>
          </button>

          <button
            v-if="p.now.incidents.available"
            class="card db-stat"
            :class="{ 'is-danger': p.now.incidents.live > 0 }"
            @click="router.push('/v2/incidents')"
          >
            <div class="db-stat-h"><ShieldOutline />未恢复的事故</div>
            <div class="db-stat-n tnum" :class="{ danger: p.now.incidents.live > 0 }">{{ p.now.incidents.live }}</div>
            <div class="db-stat-d">
              {{
                p.now.incidents.live
                  ? `${fmtSpan(p.now.incidents.top!.minutes)} · ${fmtNum(p.now.incidents.top!.users)} 用户`
                  : '本月事故都已恢复'
              }}
            </div>
            <div v-if="p.now.incidents.top" class="db-stat-top">{{ p.now.incidents.top.title }}</div>
          </button>
          <!-- 事故复盘还没有表。显示 0 会让人以为「今天没出事」，所以显示「未接入」 -->
          <button v-else class="card db-stat db-na" @click="router.push('/v2/incidents')">
            <div class="db-stat-h"><ShieldOutline />未恢复的事故</div>
            <div class="db-stat-n tnum">—</div>
            <div class="db-stat-d">事故复盘还没有表，这一项未接入</div>
          </button>

          <button v-if="p.now.oncall.available" class="card db-stat" @click="router.push('/v2/oncall')">
            <div class="db-stat-h"><PersonOutline />现在值班</div>
            <div class="db-stat-n db-stat-name">{{ p.now.oncall.name }}</div>
            <div class="db-stat-d">{{ p.now.oncall.role }} · 还剩 {{ fmtSpan(p.now.oncall.endsInMin) }}</div>
            <div class="db-shift"><i :style="{ width: shiftPct + '%' }" /></div>
            <div class="db-shift-x">
              <span>09:00 交班</span><span>{{ fmtSpan(1440 - p.now.oncall.endsInMin) }}已过</span>
            </div>
          </button>
          <button v-else class="card db-stat db-na" @click="router.push('/v2/oncall')">
            <div class="db-stat-h"><PersonOutline />现在值班</div>
            <div class="db-stat-n db-stat-name">—</div>
            <div class="db-stat-d">值班表还没有，这一项未接入</div>
          </button>
        </div>

        <!-- ============ 主体 ============ -->
        <div class="db-main">
          <div class="card db-tl">
            <div class="card-head">
              <h3>今天的时间轴</h3>
              <span class="sub">
                告警 {{ counts.alert }}<template v-if="p.now.incidents.available"> · 事故 {{ counts.incident }}</template> · 共 24 小时
              </span>
              <div class="right db-legend">
                <span><i class="danger" />告警</span>
                <span><i class="warn" />重要</span>
                <span><i class="info" />提示</span>
              </div>
            </div>
            <div class="db-tl-body">
              <div class="db-bars">
                <div v-for="(b, i) in bars" :key="i" class="db-bar" :class="{ now: b.hour === nowHour }" :title="`${b.label}:00 · ${b.count} 条`">
                  <span v-if="b.count" class="db-bar-n">{{ b.count }}</span>
                  <i :class="b.tone" :style="{ height: b.h + '%' }" />
                </div>
              </div>
              <div class="db-ticks">
                <span v-for="t in ticks" :key="t.label">{{ t.label }}</span>
              </div>

              <div class="db-events">
                <button v-for="(e, i) in p.timeline.slice(0, 7)" :key="i" class="db-ev" @click="router.push(e.ref)">
                  <span class="db-ev-dot" :class="e.tone" />
                  <em class="tnum">{{ hourOf(e.atMinAgo, loadedAt) }}</em>
                  <span class="db-ev-k">{{ kindLabel(e.kind) }}</span>
                  <b>{{ e.title }}</b>
                  <ChevronForwardOutline />
                </button>
                <div v-if="!p.timeline.length" class="db-empty">过去 24 小时没有记录到事件</div>
              </div>
            </div>
          </div>

          <div class="db-side">
            <div class="card db-todos">
              <div class="card-head">
                <h3>等你决定</h3>
                <span class="chip" :class="p.todos.length ? 'warn' : 'ok'">{{ p.todos.length }}</span>
              </div>
              <div class="card-body">
                <button v-for="(t, i) in p.todos" :key="i" class="db-todo" @click="router.push(t.to)">
                  <span class="db-todo-k" :class="t.tone">{{ t.kind }}</span>
                  <div class="db-todo-m">
                    <b>{{ t.title }}</b>
                    <span>{{ t.meta }}</span>
                  </div>
                  <em>{{ t.cta }}</em>
                </button>
                <div v-if="!p.todos.length" class="db-empty db-empty-ok">
                  <CheckmarkCircleOutline />没有等你决定的事
                </div>
              </div>
            </div>

            <button class="card db-quick" :class="{ 'db-na': !p.now.approvals.available }" @click="router.push('/v2/approvals')">
              <div class="db-quick-h"><ShieldCheckmarkOutline />变更审批</div>
              <div class="db-quick-n tnum">{{ p.now.approvals.available ? p.now.approvals.pending : '—' }}</div>
              <div class="db-quick-d">
                {{
                  !p.now.approvals.available
                    ? '审批单还没有表，这一项未接入'
                    : p.now.approvals.soonest
                      ? `最早一张 ${Math.max(1, Math.round(p.now.approvals.soonest.expireInSec / 3600))} 小时后失效`
                      : '没有待批的变更'
                }}
              </div>
            </button>
          </div>
        </div>

        <!-- ============ 底部 ============ -->
        <div class="db-bottom">
          <div class="card db-assets">
            <div class="card-head">
              <h3>资产</h3>
              <span class="sub">按服务商合并后</span>
              <div class="right">
                <button class="linkbtn" @click="router.push('/v2/graph')">资产图谱 →</button>
              </div>
            </div>
            <div class="card-body">
              <div class="db-asset-row">
                <button v-for="a in assets" :key="a.label" class="db-asset" @click="router.push(a.to)">
                  <span class="n tnum">{{ a.n }}</span>
                  <span class="l">{{ a.label }}</span>
                </button>
              </div>
              <div class="db-asset-note">
                {{ p.counts.accounts }} 个账户覆盖 {{ p.counts.domains }} 个域名、{{ p.counts.sites }} 个站点与
                {{ p.counts.certs }} 张在用证书；同名账户已合并，一个服务商只出现一次。
              </div>
            </div>
          </div>

          <div class="card db-activity">
            <div class="card-head">
              <h3>最近操作</h3>
              <div class="right">
                <button class="linkbtn" @click="router.push('/v2/audit')">审计日志 →</button>
              </div>
            </div>
            <div class="db-act-list">
              <button v-for="a in p.activity.slice(0, 5)" :key="a.id" class="db-act" @click="router.push('/v2/audit')">
                <em class="tnum">{{ shortAgo(a.atMinAgo) }}</em>
                <span class="db-act-who">{{ a.who }}</span>
                <b>{{ a.what }}</b>
              </button>
              <div v-if="!p.activity.length" class="db-empty">还没有操作记录</div>
            </div>
          </div>
        </div>
      </template>

      <div v-else class="db-fail">
        <WarningOutline />
        <b>汇总数据暂时取不到</b>
        <span>可能后端还没提供 <code>/api/dashboard/pulse</code>。其它页面不受影响。</span>
        <button class="btn" @click="load">重试</button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  AlertCircleOutline,
  CheckmarkCircleOutline,
  ChevronForwardOutline,
  PersonOutline,
  RefreshOutline,
  ShieldCheckmarkOutline,
  ShieldOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import {
  briefOf,
  dateLineOf,
  fmtNum,
  fmtSpan,
  greetingOf,
  hourBars,
  hourOf,
  leadOf,
  shortAgo,
  ticksOf,
  todayCounts,
  type Pulse,
} from '../pulse';

const router = useRouter();

const loading = ref(false);
const p = ref<Pulse | null>(null);
const loadedAt = ref(new Date());

const dateLine = computed(() => dateLineOf(loadedAt.value));
const greeting = computed(() => greetingOf(new Date().getHours()));
const lead = computed(() => (p.value ? leadOf(p.value) : '正在汇总告警、事故、审批与值班…'));
const brief = computed(() =>
  p.value
    ? briefOf(p.value)
    : { tone: 'calm', title: '正在加载', sub: '', to: '/v2/overview', cta: '刷新' },
);

const ticks = computed(() => ticksOf(loadedAt.value));
const bars = computed(() => (p.value ? hourBars(p.value.timeline, loadedAt.value) : []));
const nowHour = new Date().getHours();
const counts = computed(() =>
  p.value ? todayCounts(p.value.timeline) : { alert: 0, incident: 0, change: 0, task: 0 },
);

const healthLabel = computed(() => {
  const s = p.value?.health.score ?? 100;
  if (s >= 90) return '一切正常';
  if (s >= 75) return '有几件事要处理';
  return '需要马上看';
});

const shiftPct = computed(() => {
  if (!p.value) return 0;
  return Math.max(2, Math.min(100, ((1440 - p.value.now.oncall.endsInMin) / 1440) * 100));
});

const assets = computed(() => {
  if (!p.value) return [];
  const c = p.value.counts;
  return [
    { n: c.domains, label: '域名', to: '/v2/domains' },
    { n: c.sites, label: '站点', to: '/v2/sites' },
    { n: c.certs, label: '证书', to: '/v2/certificates' },
    { n: c.accounts, label: '账户', to: '/v2/providers' },
  ];
});

function kindLabel(k: string) {
  return k === 'incident' ? '事故' : k === 'alert' ? '告警' : k === 'change' ? '变更' : '任务';
}

async function load() {
  loading.value = true;
  try {
    const res = await api<any>('GET', '/dashboard/pulse');
    if (res && res.code !== 0) {
      p.value = null;
      return;
    }
    const d = res?.data ?? res;
    if (d && d.health) {
      p.value = d as Pulse;
      loadedAt.value = new Date();
    } else {
      p.value = null;
    }
  } catch {
    p.value = null;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.db {
  min-width: 0;
}

/* 未接入的维度：灰掉，但保留可点——点进去能看到「这页还没有数据源」而不是死链 */
.db-na {
  opacity: 0.62;
}
.db-na .db-stat-n,
.db-na .db-quick-n {
  color: var(--text-4);
}

/* ============ 结论 ============ */
.db-brief {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 13px 18px 13px 20px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  margin-bottom: 14px;
  overflow: hidden;
}
.db-brief::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--text-4);
}
.db-brief.danger::before {
  background: var(--danger);
}
.db-brief.warn::before {
  background: var(--warn);
}
.db-brief.accent::before {
  background: var(--accent);
}
.db-brief.calm::before {
  background: var(--ok);
}
.db-brief-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
}
.db-brief.danger .db-brief-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.db-brief.warn .db-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.db-brief.accent .db-brief-ico {
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
}
.db-brief.calm .db-brief-ico {
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  color: var(--ok);
}
.db-brief-ico svg {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.db-brief-t {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.db-brief-t b {
  font-size: 13.5px;
  font-weight: 600;
}
.db-brief-t span {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}
.db-brief-go {
  margin-left: auto;
  flex: 0 0 auto;
}
.db-brief-go svg {
  width: 14px;
  height: 14px;
}

/* ============ 四格 ============ */
.db-quad {
  display: grid;
  grid-template-columns: 1.2fr 1fr 1fr 1fr;
  gap: 12px;
  margin-bottom: 14px;
}
.db-health {
  height: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  min-width: 0;
}
.db-ring {
  position: relative;
  width: 76px;
  height: 76px;
  flex: 0 0 auto;
}
.db-ring svg {
  width: 76px;
  height: 76px;
  transform: rotate(-90deg);
}
.db-ring .tr {
  fill: none;
  stroke: color-mix(in srgb, var(--text) 8%, transparent);
  stroke-width: 9;
}
.db-ring .vl {
  fill: none;
  stroke: var(--accent);
  stroke-width: 9;
  stroke-linecap: round;
  transition: stroke-dasharray 0.8s var(--ease);
}
.db-health.warn .vl {
  stroke: var(--warn);
}
.db-health.danger .vl {
  stroke: var(--danger);
}
.db-health.danger {
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
}
.db-health.warn {
  border-color: color-mix(in srgb, var(--warn) 22%, transparent);
}
.db-ring-n {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-size: 23px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.db-health-t {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.db-health-t b {
  font-size: 13px;
  font-weight: 600;
}
.db-health-t span {
  font-size: 12px;
  color: var(--text-2);
}
.db-health-t em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
  line-height: 1.5;
  margin-top: 2px;
}
.db-stat {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  padding: 14px 16px;
  cursor: pointer;
  border: 1px solid var(--line);
  background: var(--surface);
  min-width: 0;
  transition: border-color var(--dur-1), transform var(--dur-1);
}
.db-stat:hover {
  border-color: var(--line-3);
  transform: translateY(-1px);
}
.db-stat.is-danger {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: linear-gradient(150deg, color-mix(in srgb, var(--danger) 6%, var(--surface)), var(--surface) 62%);
}
.db-stat-h {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-3);
}
.db-stat-h svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.db-stat-n {
  font-family: var(--font-display);
  font-size: 27px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.15;
  margin-top: 5px;
}
.db-stat-n.danger {
  color: var(--danger);
}
.db-stat-name {
  font-size: 22px;
}
.db-stat-d {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 2px;
}
.db-stat-top {
  margin-top: 8px;
  font-size: 10.5px;
  color: var(--text-4);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
  width: 100%;
  padding-top: 7px;
  border-top: 1px solid var(--line);
}
.db-shift {
  width: 100%;
  height: 4px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  margin-top: 9px;
  overflow: hidden;
}
.db-shift i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: color-mix(in srgb, var(--accent) 65%, transparent);
}
.db-shift-x {
  display: flex;
  justify-content: space-between;
  width: 100%;
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
  margin-top: 3px;
}

/* ============ 主体 ============ */
.db-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 330px;
  gap: 14px;
  align-items: start;
  margin-bottom: 14px;
}
.db-tl {
  min-width: 0;
}
.db-legend {
  display: flex;
  gap: 10px;
}
.db-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  color: var(--text-4);
}
.db-legend i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.db-legend i.danger {
  background: var(--danger);
}
.db-legend i.warn {
  background: var(--warn);
}
.db-legend i.info {
  background: var(--info);
}
.db-tl-body {
  padding: 6px 20px 16px;
}
.db-bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 96px;
  margin-top: 10px;
  padding: 0 1px;
}
.db-bar {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  border-radius: 3px;
}
.db-bar.now {
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.db-bar i {
  display: block;
  width: 100%;
  max-width: 26px;
  border-radius: 2px 2px 0 0;
  min-height: 2px;
  background: color-mix(in srgb, var(--text) 14%, transparent);
  transition: height var(--dur-3) var(--ease);
}
.db-bar i.danger {
  background: linear-gradient(180deg, var(--danger), color-mix(in srgb, var(--danger) 45%, transparent));
}
.db-bar i.warn {
  background: linear-gradient(180deg, var(--warn), color-mix(in srgb, var(--warn) 45%, transparent));
}
.db-bar i.info {
  background: linear-gradient(180deg, var(--info), color-mix(in srgb, var(--info) 45%, transparent));
}
.db-bar-n {
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-3);
  margin-bottom: 2px;
}
.db-ticks {
  display: flex;
  justify-content: space-between;
  margin-top: 7px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}
.db-events {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
  margin-top: 6px;
}
.db-ev {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 2px;
  border: 0;
  border-bottom: 1px solid var(--line);
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: var(--text-2);
  width: 100%;
}
.db-ev:last-child {
  border-bottom: 0;
}
.db-ev:hover {
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.db-ev:hover b {
  color: var(--text);
}
.db-ev-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--text-4);
}
.db-ev-dot.danger {
  background: var(--danger);
}
.db-ev-dot.warn {
  background: var(--warn);
}
.db-ev-dot.info {
  background: var(--info);
}
.db-ev em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 34px;
}
.db-ev-k {
  font-size: 9.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-3);
  flex: 0 0 auto;
}
.db-ev b {
  font-size: 11.5px;
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color var(--dur-1);
}
.db-ev svg {
  width: 11px;
  height: 11px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
  margin-left: auto;
  flex: 0 0 auto;
}

.db-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.db-todos .card-body {
  padding: 8px 12px 12px;
}
.db-todo {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 9px 6px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  border-radius: 8px;
}
.db-todo:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.db-todo-k {
  font-size: 9px;
  padding: 2px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
  flex: 0 0 auto;
  margin-top: 1px;
}
.db-todo-k.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 11%, transparent);
}
.db-todo-k.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 12%, transparent);
}
.db-todo-k.info {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 11%, transparent);
}
.db-todo-m {
  flex: 1;
  min-width: 0;
}
.db-todo-m b {
  display: block;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.db-todo-m span {
  display: block;
  font-size: 10px;
  color: var(--text-4);
  margin-top: 2px;
  line-height: 1.45;
}
.db-todo em {
  font-style: normal;
  font-size: 10px;
  color: var(--accent);
  flex: 0 0 auto;
  margin-top: 2px;
}
.db-empty {
  padding: 22px 10px;
  text-align: center;
  font-size: 11px;
  color: var(--text-4);
}
.db-empty-ok {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  color: var(--ok);
}
.db-empty-ok svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.db-quick {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  padding: 14px 16px;
  cursor: pointer;
  border: 1px solid var(--line);
  background: var(--surface);
  transition: border-color var(--dur-1);
}
.db-quick:hover {
  border-color: var(--line-3);
}
.db-quick-h {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-3);
}
.db-quick-h svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.db-quick-n {
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
  margin-top: 4px;
}
.db-quick-d {
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}

/* ============ 底部 ============ */
.db-bottom {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 14px;
}
.db-assets .card-body {
  padding: 12px 20px 18px;
}
.db-asset-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.db-asset {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 2%, transparent);
  cursor: pointer;
  transition: border-color var(--dur-1), background var(--dur-1);
}
.db-asset:hover {
  border-color: color-mix(in srgb, var(--accent) 30%, transparent);
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}
.db-asset .n {
  font-family: var(--font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.db-asset .l {
  font-size: 10.5px;
  color: var(--text-3);
}
.db-asset-note {
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid var(--line);
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.6;
}
.db-act-list {
  padding: 4px 12px 10px;
}
.db-act {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 6px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  border-radius: 7px;
  color: var(--text-2);
}
.db-act:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
}
.db-act em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 52px;
}
.db-act-who {
  font-size: 10.5px;
  color: var(--text-3);
  flex: 0 0 44px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.db-act b {
  font-size: 11px;
  font-weight: 400;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ============ 骨架 / 失败 ============ */
.db-sk-brief {
  height: 58px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  margin-bottom: 14px;
}
.db-sk-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 14px;
}
.db-sk-grid i {
  height: 108px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
}
.db-sk-main {
  height: 380px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
}
.db-skel > * {
  background-image: linear-gradient(
    100deg,
    transparent 20%,
    color-mix(in srgb, var(--text) 4%, transparent) 40%,
    transparent 60%
  );
  background-size: 240% 100%;
  animation: db-shine 1.5s linear infinite;
}
@keyframes db-shine {
  from {
    background-position: 140% 0;
  }
  to {
    background-position: -40% 0;
  }
}
.db-fail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 80px 20px;
  text-align: center;
  border: 1px dashed var(--line-2);
  border-radius: var(--r-md);
}
.db-fail svg {
  width: 26px;
  height: 26px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.5;
}
.db-fail b {
  font-size: 13px;
}
.db-fail span {
  font-size: 11.5px;
  color: var(--text-3);
}
.db-fail code {
  font-family: var(--font-mono);
  font-size: 10.5px;
}

/* ============ 响应式 ============ */
@media (max-width: 1180px) {
  .db-quad {
    grid-template-columns: 1fr 1fr;
  }
  .db-main {
    grid-template-columns: minmax(0, 1fr) 300px;
  }
  .db-bottom {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 1100px) {
  .db-main {
    grid-template-columns: 1fr;
  }
  .db-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .db-legend {
    display: none;
  }
}
@media (max-width: 720px) {
  /* 手机上一行放不下「标题 + 计数 + 图例」：标题被挤成两行（今天的时间/轴），图例还占着宽度 */
  .db-tl .card-head {
    flex-wrap: wrap;
    row-gap: 4px;
  }
  .db-tl .card-head h3 {
    white-space: nowrap;
    flex: 0 0 auto;
  }
  .db-tl .card-head .db-legend {
    display: none;
  }
  .db-quad {
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .db-health {
    grid-column: 1 / -1;
  }
  .db-stat:last-child {
    grid-column: 1 / -1;
  }
  .db-side {
    grid-template-columns: 1fr;
  }
  .db-asset-row {
    grid-template-columns: 1fr 1fr;
  }
  .db-bars {
    height: 72px;
    gap: 2px;
  }
  .db-ticks {
    font-size: 8px;
  }
  .db-ticks span:nth-child(even) {
    display: none;
  }
  .db-brief {
    flex-wrap: wrap;
  }
  .db-brief-go {
    margin-left: 44px;
  }
  .db-legend {
    display: none;
  }
}
@media (max-width: 560px) {
  .db-stat-n {
    font-size: 23px;
  }
  .db-stat-name {
    font-size: 19px;
  }
  .db-stat {
    padding: 12px 13px;
  }
  .db-health {
    padding: 12px 14px;
  }
  .db-ring,
  .db-ring svg {
    width: 64px;
    height: 64px;
  }
  .db-ring-n {
    font-size: 20px;
  }
  .db-tl-body {
    padding: 4px 14px 12px;
  }
  .db-ev-k {
    display: none;
  }
  .db-ev em {
    flex-basis: 30px;
  }
}
</style>
