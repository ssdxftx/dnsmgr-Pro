<template>
  <section class="view is-active" data-view="credentials-revoke">
    <TopProgress :active="loading && loadedOnce" />
    <!-- ============ 平时：说明 + 记录 ============ -->
    <template v-if="!phase">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Providers / Credentials / Emergency</div>
          <h1>应急吊销</h1>
          <p>
            轮换是计划内的，泄露是计划外的。区别不在操作，在时间压力——轮换可以等到凌晨两点，泄露是每多一分钟就多一分钟的暴露窗口。
            所以这个流程不先问「怎么泄露的」，先让那把钥匙失效。
          </p>
        </div>
        <div class="page-actions">
          <AButton @click="router.push('/v2/credentials')"><ArrowBackOutline />回到轮换</AButton>
          <AButton variant="danger" :disabled="loading && !loadedOnce" @click="start"><AlertCircleOutline />开始应急吊销</AButton>
        </div>
      </div>

      <div class="rv-alert">
        <AlertCircleOutline />
        <div>
          <b>吊销不可逆，所以它前面必须有一步「看清楚会断什么」</b>
          <span>旧钥一失效就再也拿不回来。这个流程的五步是固定的，中间不能跳，因为跳过的那步通常正是事后要复盘的那步。</span>
        </div>
      </div>

      <div class="rv-rules">
        <div class="card rv-rule">
          <span class="rv-n">1</span>
          <b>先停血，先清本机再清厂商</b>
          <p>清掉本机密钥只要几秒，但厂商控制台里的旧钥仍然有效——两步都做完，才算真正止住了暴露。</p>
        </div>
        <div class="card rv-rule">
          <span class="rv-n">2</span>
          <b>吊销只关一扇门</b>
          <p>它不会告诉你钥匙怎么出去的。仓库、日志、同事电脑、工单附件——泄露路径要单独查，而且通常不止一处。</p>
        </div>
        <div class="card rv-rule">
          <span class="rv-n">3</span>
          <b>不会自己恢复的东西要人盯</b>
          <p>定时任务会连续失败、证书续签会静默失败、流水线下一次发布会挂。这些都不会给你发告警。</p>
        </div>
      </div>

      <div class="section-title">处置记录<span class="rv-count">{{ history.length }}</span></div>
      <div class="card rv-tablewrap">
        <table class="dtable rv-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>钥匙</th>
              <th>发现方式</th>
              <th>发现 → 吊销</th>
              <th>影响</th>
              <th>结果</th>
            </tr>
          </thead>
          <tbody>
            <template v-if="loading && !loadedOnce">
              <tr v-for="n in 3" :key="n" class="rv-m-row" aria-hidden="true">
                <td><span class="sk-b rv-m-w1" /></td>
                <td><span class="sk-b rv-m-w2" /></td>
                <td><span class="sk-b rv-m-chip" /></td>
                <td><span class="sk-b rv-m-w3" /></td>
                <td><span class="sk-b rv-m-w4" /></td>
                <td><span class="sk-b rv-m-w5" /></td>
              </tr>
            </template>
            <tr v-else-if="loadError && !loadedOnce">
              <td colspan="6" class="rv-empty rv-loaderr">
                <span>处置记录读取失败，请检查后端服务后重试。</span>
                <AButton size="sm" :loading="loading" @click="load">重新加载</AButton>
              </td>
            </tr>
            <template v-else-if="!history.length">
              <tr>
                <td colspan="6" class="rv-empty">没有处置记录。这类记录少，是好事。</td>
              </tr>
            </template>
            <template v-else>
              <tr v-for="(h, i) in history" :key="i">
                <td class="mono" data-l="时间">{{ h.at }}</td>
                <td data-l="钥匙">{{ h.keyName }}</td>
                <td data-l="发现方式"><span class="chip neutral">{{ DISCOVERY[h.method].label }}</span></td>
                <td data-l="发现 → 吊销">
                  <span class="rv-lat" :class="latencyTone(h.latencySec)">{{ latencyText(h.latencySec) }}</span>
                </td>
                <td class="tnum" data-l="影响">{{ h.impact }} 个资源</td>
                <td data-l="结果">
                  <span class="chip" :class="h.ok ? 'ok' : 'danger'">{{ h.ok ? '已恢复' : '有遗留' }}</span>
                  <span class="rv-note">{{ h.note }}</span>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <p class="rv-foot-note">
        「发现 → 吊销」这一列是这套流程唯一真正的指标：组织越大，这个数越难压到 15 分钟以内。
      </p>

      <div class="rv-why">
        <b>为什么应急不走变更审批</b>
        <p>
          审批要 30 分钟，泄露的暴露窗口也就多 30 分钟。所以这里的顺序是「先吊销、再补单」——第五步的善后清单里有一条就是补工单。
          审批中心照样会收到记录，只是它在事发之后，而不是之前。这是少见的、值得破例的场景。
        </p>
      </div>
    </template>

    <!-- ============ 向导 ============ -->
    <template v-else>
      <div class="rv-head">
        <button class="icon-btn" title="退出" @click="abort"><ArrowBackOutline /></button>
        <div style="min-width: 0">
          <div class="rv-kicker">Emergency Revoke · 第 {{ idx + 1 }} / 5 步</div>
          <h2>{{ headTitle }}</h2>
        </div>
        <div v-if="idx >= 2" class="rv-clock">
          <TimeOutline />
          <em>已用</em>
          <span class="tnum">{{ clockText }}</span>
        </div>
      </div>

      <div class="rv-grid">
        <aside class="rv-steps">
          <div
            v-for="(s, i) in STEPS"
            :key="s.key"
            class="rv-step"
            :class="{ on: i === idx, done: i < idx }"
          >
            <span class="rv-dot">{{ i < idx ? '✓' : i + 1 }}</span>
            <div>
              <b>{{ s.label }}</b>
              <span>{{ s.desc }}</span>
            </div>
          </div>
        </aside>

        <div class="rv-body card">
          <!-- 1 选钥匙 -->
          <div v-if="idx === 0" class="rv-pane">
            <h3>哪一把钥匙泄露了</h3>
            <p class="rv-lead">不确定就选「可能都泄露了」，按最坏情况处置——多换一把的代价，远小于漏掉一把。</p>
            <div class="input rv-search">
              <SearchOutline />
              <input v-model="kw" placeholder="搜账户名或服务商…" />
            </div>
            <div class="rv-keys">
              <button
                v-for="k in candidates"
                :key="k.key"
                class="rv-key"
                :class="{ on: picked === k.key, off: !revocable(k) }"
                :disabled="!revocable(k)"
                @click="picked = k.key"
              >
                <span class="rv-key-logo" :style="{ background: providerMeta(k.type).color }">{{ providerMeta(k.type).initial }}</span>
                <span class="rv-key-main">
                  <b>{{ k.name }}</b>
                  <em>{{ providerMeta(k.type).name }} · {{ SRC_LABEL[k.source] }} · 尾号 {{ k.tail }}</em>
                </span>
                <span class="rv-key-impact">{{ impactSum(k) }} 个资源</span>
                <span v-if="!revocable(k)" class="chip neutral">无长期密钥</span>
                <span v-else class="chip" :class="SCOPE_META[k.scope].tone">{{ SCOPE_META[k.scope].label }}</span>
              </button>
              <div v-if="!candidates.length" class="rv-empty">没有匹配的账户</div>
            </div>
            <div class="rv-actions">
              <AButton @click="abort">取消</AButton>
              <AButton variant="danger" :disabled="!current" @click="idx = 1">下一步 · 看影响</AButton>
            </div>
          </div>

          <!-- 2 预演 -->
          <div v-else-if="idx === 1" class="rv-pane">
            <h3>吊销之后会断什么</h3>
            <p class="rv-lead">
              这些是「立刻会断」的部分。系统内立即生效；什么时候恢复，取决于你何时在厂商控制台建好新钥并填回系统。
            </p>

            <div class="rv-impact">
              <div class="rv-impact-cell">
                <b class="tnum">{{ current!.impact.domains }}</b><span>解析域名</span>
              </div>
              <div class="rv-impact-cell">
                <b class="tnum">{{ current!.impact.sites }}</b><span>加速站点</span>
              </div>
              <div class="rv-impact-cell">
                <b class="tnum">{{ current!.impact.certs }}</b><span>证书</span>
              </div>
              <div class="rv-impact-cell total">
                <b class="tnum">{{ impactSum(current!) }}</b><span>合计</span>
              </div>
            </div>

            <div class="rv-speed">
              <div class="rv-speed-h"><TimeOutline />系统会做什么、不会做什么</div>
              <div class="rv-speed-legend">
                <span><i class="a" />系统内：清空本机密钥并停用账户，立即生效</span>
                <span><i class="b" />厂商侧：需要你到控制台禁用旧钥，再回来确认</span>
                <span><i class="c" />恢复：在服务商页填回新凭据并重新启用</span>
              </div>
              <p class="rv-speed-note">
                系统不会替你调用厂商接口吊销密钥，也不会自动签发新凭据。旧钥在厂商侧失效之前，仍然可能被别人使用。
              </p>
            </div>

            <div class="rv-blind">
              <div class="rv-blind-h"><WarningOutline />不会自己恢复的</div>
              <ul>
                <li v-for="(b, i) in blinds" :key="i">{{ b }}</li>
              </ul>
            </div>

            <div class="rv-method">
              <label>怎么发现的<span class="req">*</span></label>
              <div class="rv-methods">
                <button
                  v-for="m in DISCOVERY_ORDER"
                  :key="m"
                  type="button"
                  :class="{ on: method === m }"
                  @click="method = m"
                >
                  <b>{{ DISCOVERY[m].label }}</b>
                  <span>{{ DISCOVERY[m].hint }}</span>
                </button>
              </div>
            </div>

            <label class="rv-confirm">
              <input v-model="acked" type="checkbox" />
              <span>我知道这会中断上面 {{ impactSum(current!) }} 个资源的同步，且<strong>旧钥吊销后无法恢复</strong></span>
            </label>

            <div class="rv-actions">
              <AButton :disabled="runBusy" @click="idx = 0">上一步</AButton>
              <AButton variant="danger" :disabled="!method || !acked || runBusy" :loading="runBusy" @click="run">
                <AlertCircleOutline />确认吊销
              </AButton>
            </div>
          </div>

          <!-- 3 执行 -->
          <div v-else-if="idx === 2" class="rv-pane">
            <h3>正在执行</h3>
            <p class="rv-lead">
              别关页面。这四步都是「已经开始、无法回退」的动作，中途断开只能从头再来，而且旧钥已经没了。
            </p>
            <div class="rv-progress">
              <div v-for="(s, i) in stepList" :key="s.key" class="rv-pr" :class="{ done: progress[i] >= 100, run: running === i }">
                <span class="rv-pr-icon">
                  <CheckmarkCircleOutline v-if="progress[i] >= 100" />
                  <span v-else-if="running === i" class="rv-spin" />
                  <span v-else class="rv-wait" />
                </span>
                <div class="rv-pr-main">
                  <b>{{ s.label }}</b>
                  <span>{{ s.detail }}</span>
                  <div class="rv-pr-bar"><i :style="{ width: (progress[i] || 0) + '%' }" /></div>
                </div>
                <em class="mono">{{ progress[i] >= 100 ? '完成' : running === i ? '进行中' : '等待' }}</em>
              </div>
            </div>
            <div v-if="runError" class="rv-fail">
              <AlertCircleOutline />
              <div>
                <b>吊销没有执行成功</b>
                <span>{{ runError }}</span>
              </div>
            </div>
            <div v-if="runError" class="rv-actions">
              <AButton @click="abort">退出</AButton>
              <AButton variant="danger" :loading="runBusy" :disabled="runBusy" @click="run"><AlertCircleOutline />重试</AButton>
            </div>
          </div>

          <!-- 4 验证 -->
          <div v-else-if="idx === 3" class="rv-pane">
            <h3>核实处置</h3>
            <p class="rv-lead">
              本机密钥已经清除、账户已经停用。还差最后一步：厂商控制台里的旧钥要由你手动禁用，系统没有厂商的吊销权限。
            </p>

            <div class="rv-verify">
              <div v-for="(v, i) in verify" :key="i" class="rv-v" :class="{ bad: !v.ok }">
                <span class="rv-v-ico"><CheckmarkCircleOutline v-if="v.ok" /><CloseOutline v-else /></span>
                <div>
                  <b>{{ v.label }}</b>
                  <span>{{ v.detail }}</span>
                </div>
                <em class="mono">{{ v.ok ? '通过' : '未确认' }}</em>
              </div>
            </div>

            <div v-if="verifyFail" class="rv-fail">
              <AlertCircleOutline />
              <div>
                <b>厂商侧旧钥还没有确认禁用</b>
                <span>请登录厂商控制台禁用这把旧钥，再回来点「我已在厂商控制台禁用」。不确认就归档，这条记录会记成「有遗留」。</span>
              </div>
            </div>

            <div v-if="checkErr" class="rv-fail">
              <AlertCircleOutline />
              <div>
                <b>核实没有完成</b>
                <span>{{ checkErr }}</span>
              </div>
            </div>

            <div class="rv-actions">
              <AButton :disabled="verifyFail || !!checking" @click="idx = 4">下一步 · 善后</AButton>
              <template v-if="verifyFail">
                <AButton :loading="checking === 'recheck'" :disabled="!!checking" @click="recheck(false)">重新检查</AButton>
                <AButton variant="danger" :loading="checking === 'vendor'" :disabled="!!checking" @click="confirmVendor">
                  <CheckmarkCircleOutline />我已在厂商控制台禁用
                </AButton>
              </template>
            </div>
          </div>

          <!-- 5 善后 -->
          <div v-else class="rv-pane">
            <h3>善后</h3>
            <p class="rv-lead">
              钥匙换完了，事情只做了一半。下面这些不勾完，三天后还会以「任务失败」「发布挂了」的形式回来。
            </p>

            <div class="rv-advice">
              <InformationCircleOutline />
              <div>
                <b>按「{{ methodMeta.label }}」处置</b>
                <span>{{ methodMeta.advice }}</span>
              </div>
            </div>

            <div class="rv-after">
              <label v-for="a in afterItems" :key="a.key" class="rv-after-row" :class="{ on: after[a.key] }">
                <input v-model="after[a.key]" type="checkbox" />
                <div>
                  <b>{{ a.label }}</b>
                  <span>{{ a.hint }}</span>
                </div>
              </label>
            </div>

            <div class="rv-watch">
              <TimeOutline />
              <div>
                <b>接下来 24 小时盯着这条链路</b>
                <span>凭据问题不会立刻报错，会等到下一次同步或下一次续签。观察窗口到 {{ watchUntil }} 结束。</span>
              </div>
            </div>

            <div v-if="closeErr" class="rv-fail">
              <AlertCircleOutline />
              <div>
                <b>归档失败</b>
                <span>{{ closeErr }}</span>
              </div>
            </div>
            <div class="rv-actions">
              <AButton :loading="saving" :disabled="saving" @click="finish">完成并归档</AButton>
            </div>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertCircleOutline,
  ArrowBackOutline,
  CheckmarkCircleOutline,
  CloseOutline,
  InformationCircleOutline,
  SearchOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { toast } from '../toast';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { providerMeta } from '../lib';
import {
  type CredKey,
  SCOPE_META,
  stateOf,
  impactTotal,
  todayStr,
  addDays,
} from '../credentials';
import {
  type DiscoverMethod,
  type RevokeRecord,
  DISCOVERY,
  DISCOVERY_ORDER,
  revocableKey,
  stepsOf,
  blindSpots,
  aftercareOf,
  latencyTone,
  latencyText,
} from '../revoke';

const router = useRouter();

const SRC_LABEL: Record<string, string> = { dns: 'DNS 解析', cdn: 'CDN 加速', cert: '证书' };

const STEPS = [
  { key: 'pick', label: '选钥匙', desc: '哪一把泄露了' },
  { key: 'preview', label: '看影响', desc: '会断什么、系统会做什么' },
  { key: 'run', label: '执行', desc: '清本机密钥 → 停用 → 留痕' },
  { key: 'verify', label: '核实', desc: '本机状态与厂商确认' },
  { key: 'after', label: '善后', desc: '通知与手工收尾' },
];

/* ---------------- 数据 ---------------- */

const keys = ref<CredKey[]>([]);
const history = ref<RevokeRecord[]>([]);
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
let inflight = false;

const phase = ref(false);
const idx = ref(0);
const picked = ref('');
const kw = ref('');
const method = ref<DiscoverMethod | ''>('');
const acked = ref(false);
const saving = ref(false);

/** ACME 账号靠邮箱注册，没有可吊销的长期密钥：列出来但不让选，比藏起来清楚 */
function revocable(k: CredKey) {
  return revocableKey(k.type);
}

const candidates = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return keys.value
    .filter((k) => !k.disabled && !k.exempt)
    .filter((k) => !q || k.name.toLowerCase().includes(q) || providerMeta(k.type).name.toLowerCase().includes(q))
    .sort((a, b) => {
      // 全量权限泄露比只读严重得多，先按这个分，再按影响面
      const fa = a.scope === 'full' ? 1 : 0;
      const fb = b.scope === 'full' ? 1 : 0;
      if (fa !== fb) return fb - fa;
      return impactTotal(b.impact) - impactTotal(a.impact);
    });
});

const current = computed(() => keys.value.find((k) => k.key === picked.value) || null);
const blinds = computed(() => (current.value ? blindSpots((method.value || 'audit') as DiscoverMethod, current.value.impact) : []));

const headTitle = computed(() => {
  if (idx.value === 0) return '选择要吊销的钥匙';
  if (idx.value === 1) return current.value?.name || '';
  if (idx.value === 2) return '执行中，别关页面';
  if (idx.value === 3) return '核实处置';
  return '善后';
});

function impactSum(k: CredKey) {
  return impactTotal(k.impact);
}

/* ---------------- 计时 ---------------- */

const startedAt = ref(0);
const now = ref(0);
let tick: any = null;

const clockText = computed(() => {
  const sec = Math.max(0, Math.floor((now.value - startedAt.value) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
});

/* ---------------- 执行 ---------------- */

const stepList = computed(() => stepsOf());
const progress = ref<number[]>([]);
const running = ref(-1);
const runError = ref('');
const closeErr = ref('');
/** 正在进行的核实动作：只让被点的那颗按钮转圈 */
const checking = ref<'' | 'recheck' | 'vendor'>('');
const checkErr = ref('');
/** 吊销步骤动画 + 请求期间为 true：防连点、防重试重复提交 */
const runBusy = ref(false);
let stepTimer: any = null;
let runSeq = 0;

const verify = ref<{ label: string; detail: string; ok: boolean }[]>([]);
const verifyFail = computed(() => verify.value.some((v) => !v.ok));

const after = ref<Record<string, boolean>>({});
const afterItems = computed(() => aftercareOf((method.value || 'audit') as DiscoverMethod));

const methodMeta = computed(() => DISCOVERY[(method.value || 'audit') as DiscoverMethod]);

const watchUntil = computed(() => addDays(todayStr(), 1));

function start() {
  phase.value = true;
  idx.value = 0;
  picked.value = candidates.value.find(revocable)?.key || '';
  reset();
}

function clearRunTimers() {
  runSeq += 1;
  clearInterval(tick);
  clearInterval(stepTimer);
  stepTimer = null;
}

function reset() {
  clearRunTimers();
  runBusy.value = false;
  method.value = '';
  acked.value = false;
  progress.value = stepList.value.map(() => 0);
  running.value = -1;
  runError.value = '';
  checkErr.value = '';
  closeErr.value = '';
  checking.value = '';
  verify.value = [];
  after.value = {};
}

function abort() {
  clearRunTimers();
  phase.value = false;
  idx.value = 0;
  reset();
}

/** 四步串行推进：每步按厂商耗时换算成动画时长，跑完自动进验证 */
function run() {
  if (runBusy.value) return;
  runBusy.value = true;
  runError.value = '';
  idx.value = 2;
  startedAt.value = Date.now();
  now.value = startedAt.value;
  clearRunTimers();
  const seq = runSeq;
  tick = setInterval(() => (now.value = Date.now()), 250);

  progress.value = stepList.value.map(() => 0);
  let i = 0;

  const stepOnce = () => {
    if (seq !== runSeq) return;
    if (i >= stepList.value.length) {
      clearInterval(tick);
      setTimeout(() => {
        if (seq === runSeq) finishRun();
      }, 500);
      return;
    }
    running.value = i;
    const total = stepList.value[i].ms;
    const t0 = Date.now();
    clearInterval(stepTimer);
    stepTimer = setInterval(() => {
      if (seq !== runSeq) {
        clearInterval(stepTimer);
        return;
      }
      const p = Math.min(100, Math.round(((Date.now() - t0) / total) * 100));
      progress.value = progress.value.map((v, j) => (j === i ? p : v));
      if (p >= 100) {
        clearInterval(stepTimer);
        i += 1;
        setTimeout(stepOnce, 180);
      }
    }, 60);
  };
  stepOnce();
}

async function finishRun() {
  running.value = -1;
  progress.value = stepList.value.map(() => 100);
  try {
    const res = await api<any>('POST', '/credentials/revoke/run', {
      key: picked.value,
      method: method.value,
    });
    if (res?.code !== 0) {
      runError.value = res?.msg || '吊销失败，请稍后重试';
      return;
    }
    const d = res?.data || {};
    verify.value = Array.isArray(d.verify) ? d.verify : [];
    // 通知类默认勾上，手工改类留给人自己确认
    after.value = Object.fromEntries(
      aftercareOf((method.value || 'audit') as DiscoverMethod).map((a) => [a.key, a.on]),
    );
    idx.value = 3;
  } catch (e: any) {
    runError.value = e?.message || '网络异常，吊销请求没有完成';
  } finally {
    runBusy.value = false;
  }
}

async function recheck(confirm = false) {
  if (checking.value) return;
  checking.value = confirm ? 'vendor' : 'recheck';
  checkErr.value = '';
  try {
    const res = await api<any>('POST', '/credentials/revoke/check', {
      key: picked.value,
      confirm,
    });
    if (res?.code !== 0) {
      checkErr.value = res?.msg || '核实失败，请稍后重试';
      return;
    }
    const d = res?.data || {};
    if (Array.isArray(d.verify)) verify.value = d.verify;
  } catch (e: any) {
    checkErr.value = e?.message || '核实请求没有完成，请重试';
  } finally {
    checking.value = '';
  }
}

function confirmVendor() {
  return recheck(true);
}

async function finish() {
  if (saving.value) return;
  saving.value = true;
  closeErr.value = '';
  try {
    const res = await api<any>('POST', '/credentials/revoke/close', {
      key: picked.value,
      method: method.value,
      after: after.value,
      seconds: Math.round((now.value - startedAt.value) / 1000),
    });
    if (res?.code !== 0) {
      closeErr.value = res?.msg || '归档失败';
      return;
    }
    await load();
    abort();
  } catch (e: any) {
    closeErr.value = e?.message || '归档请求没有完成，请重试';
  } finally {
    saving.value = false;
  }
}

/* ---------------- 加载 ---------------- */

async function load() {
  if (inflight) return;
  inflight = true;
  loading.value = true;
  try {
    const [k, r] = await Promise.all([
      api<any>('GET', '/credentials/overview').catch(() => null),
      api<any>('GET', '/credentials/revoke').catch(() => null),
    ]);
    if (k?.code !== 0 && r?.code !== 0) throw new Error('处置记录读取失败');
    if (k?.code === 0) keys.value = k.data?.keys || [];
    if (r?.code === 0) history.value = r.data?.history || [];
    loadError.value = false;
    loadedOnce.value = true;
  } catch {
    loadError.value = true;
    if (loadedOnce.value) toast.error('刷新失败，当前显示的是上一次的处置记录');
  } finally {
    loading.value = false;
    inflight = false;
  }
}

onMounted(load);
onBeforeUnmount(clearRunTimers);
</script>

<style scoped>
/* ---------------- 平时 ---------------- */
.rv-alert {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 13px 15px;
  margin-bottom: 16px;
  border-radius: var(--r-md);
  border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.rv-alert > svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: var(--danger);
  stroke-width: 1.8;
  fill: none;
}
.rv-alert > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.rv-alert b {
  font-size: 13px;
}
.rv-alert span {
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.6;
}

.rv-rules {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 22px;
}
.rv-rule {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  gap: 2px 11px;
  padding: 15px 16px;
  align-items: start;
}
.rv-rule .rv-n {
  grid-row: 1 / span 2;
}
.rv-rule b {
  grid-column: 2;
}
.rv-rule p {
  grid-column: 2;
}
.rv-n {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 7px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  margin-top: 1px;
}
.rv-rule b {
  display: block;
  font-size: 13px;
  margin-bottom: 5px;
}
.rv-rule p {
  margin: 0;
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.65;
}

.rv-count {
  margin-left: 6px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-4);
}
.rv-tablewrap {
  padding: 4px 0 2px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.rv-table td {
  vertical-align: middle;
  white-space: nowrap;
}
.rv-table td:last-child {
  white-space: normal;
  min-width: 150px;
}
.rv-table th {
  white-space: nowrap;
}
.rv-lat {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 600;
}
.rv-lat.ok {
  color: var(--ok);
}
.rv-lat.warn {
  color: var(--warn);
}
.rv-lat.danger {
  color: var(--danger);
}
.rv-note {
  display: block;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 2px;
}
.rv-empty {
  text-align: center;
  color: var(--text-4);
  font-size: 11.5px;
  padding: 26px 0 !important;
}
.rv-m-row td {
  padding-top: 13px !important;
  padding-bottom: 13px !important;
}
.rv-m-row span {
  display: inline-block;
  vertical-align: middle;
}
.rv-m-w1 {
  width: 112px;
  height: 10px;
  border-radius: 4px;
}
.rv-m-w2 {
  width: 96px;
  height: 10px;
  border-radius: 4px;
}
.rv-m-chip {
  width: 62px;
  height: 20px;
  border-radius: 99px;
}
.rv-m-w3 {
  width: 48px;
  height: 10px;
  border-radius: 4px;
}
.rv-m-w4 {
  width: 56px;
  height: 10px;
  border-radius: 4px;
}
.rv-m-w5 {
  width: 120px;
  height: 10px;
  border-radius: 4px;
}
.rv-loaderr {
  white-space: normal !important;
}
.rv-loaderr .btn {
  margin-left: 10px;
  vertical-align: middle;
}
.rv-why {
  margin-top: 22px;
  padding: 15px 17px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
}
.rv-why b {
  font-size: 12.5px;
}
.rv-why p {
  margin: 6px 0 0;
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.7;
}
.rv-foot-note {
  font-size: 11px;
  color: var(--text-4);
  margin: 10px 0 0;
  line-height: 1.6;
}

/* ---------------- 向导头 ---------------- */
.rv-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 18px;
}
.rv-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--danger);
  margin-bottom: 3px;
}
.rv-head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 22px;
  letter-spacing: -0.02em;
}
.rv-clock {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: 99px;
  border: 1px solid color-mix(in srgb, var(--danger) 24%, transparent);
  background: color-mix(in srgb, var(--danger) 7%, var(--surface));
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--danger);
}
.rv-clock svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  stroke-width: 1.8;
  fill: none;
}
.rv-clock em {
  font-style: normal;
  font-size: 9.5px;
  font-weight: 400;
  color: var(--text-3);
  letter-spacing: 0.06em;
}

/* ---------------- 两栏 ---------------- */
.rv-grid {
  display: grid;
  grid-template-columns: 232px minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
.rv-steps {
  display: flex;
  flex-direction: column;
  gap: 2px;
  position: sticky;
  top: 10px;
}
.rv-step {
  display: flex;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 9px;
  opacity: 0.55;
  transition: opacity var(--dur-2), background var(--dur-2);
}
.rv-step.on {
  opacity: 1;
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.rv-step.done {
  opacity: 1;
}
.rv-dot {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  color: var(--text-3);
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  margin-top: 1px;
}
.rv-step.on .rv-dot {
  color: #fff;
  border-color: transparent;
  background: var(--danger);
}
.rv-step.done .rv-dot {
  color: var(--ok);
  border-color: color-mix(in srgb, var(--ok) 40%, transparent);
  background: color-mix(in srgb, var(--ok) 10%, transparent);
}
.rv-step b {
  display: block;
  font-size: 12px;
  color: var(--text);
}
.rv-step span {
  display: block;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}

.rv-body {
  padding: 20px 22px 18px;
  min-width: 0;
  min-height: 540px;
  display: flex;
  flex-direction: column;
}
.rv-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
}
.rv-pane > .rv-actions {
  margin-top: auto;
}
.rv-pane h3 {
  margin: 0 0 6px;
  font-size: 15px;
}
.rv-lead {
  margin: 0 0 16px;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.65;
}
.rv-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--line-2);
}

/* 选钥匙 */
.rv-search {
  margin-bottom: 10px;
}
.rv-keys {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 420px;
  overflow-y: auto;
}
.rv-key {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 11px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-2), background var(--dur-2);
}
.rv-key:hover {
  border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
}
.rv-key.on {
  border-color: color-mix(in srgb, var(--danger) 55%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, var(--surface));
}
.rv-key.off {
  opacity: 0.45;
  cursor: not-allowed;
}
.rv-key.off:hover {
  border-color: var(--line);
}
.rv-key-logo {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  flex: 0 0 auto;
}
.rv-key-main {
  min-width: 0;
  flex: 1;
}
.rv-key-main b {
  display: block;
  font-size: 12.5px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rv-key-main em {
  display: block;
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}
.rv-key-impact {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
  flex: 0 0 auto;
}

/* 影响 */
.rv-impact {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.rv-impact-cell {
  padding: 12px 13px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.rv-impact-cell b {
  display: block;
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
  line-height: 1.1;
}
.rv-impact-cell span {
  display: block;
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 3px;
}
.rv-impact-cell.total {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.rv-impact-cell.total b {
  color: var(--danger);
}

.rv-speed {
  margin-top: 16px;
  padding: 13px 14px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line-2);
  background: var(--surface-2);
}
.rv-speed-h {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
  margin-bottom: 9px;
}
.rv-speed-h svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  stroke-width: 1.8;
  fill: none;
}
.rv-speed-bar {
  display: flex;
  gap: 3px;
  height: 7px;
  margin-bottom: 8px;
}
.rv-speed-bar .seg {
  border-radius: 99px;
}
.rv-speed-bar .seg.revoke {
  background: var(--danger);
}
.rv-speed-bar .seg.issue {
  background: var(--warn);
}
.rv-speed-bar .seg.boot {
  background: color-mix(in srgb, var(--text) 18%, transparent);
}
.rv-speed-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 10.5px;
  color: var(--text-3);
}
.rv-speed-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.rv-speed-legend i {
  width: 7px;
  height: 7px;
  border-radius: 2px;
}
.rv-speed-legend i.a {
  background: var(--danger);
}
.rv-speed-legend i.b {
  background: var(--warn);
}
.rv-speed-legend i.c {
  background: color-mix(in srgb, var(--text) 18%, transparent);
}
.rv-speed-legend b {
  margin-left: auto;
  font-family: var(--font-mono);
  color: var(--text);
}
.rv-speed-note {
  margin: 8px 0 0;
  font-size: 10.5px;
  color: var(--text-4);
  line-height: 1.55;
}

.rv-blind {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: var(--r-sm);
  border: 1px dashed color-mix(in srgb, var(--warn) 34%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
}
.rv-blind-h {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--warn);
  margin-bottom: 6px;
}
.rv-blind-h svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  stroke-width: 1.9;
  fill: none;
}
.rv-blind ul {
  margin: 0;
  padding-left: 17px;
}
.rv-blind li {
  font-size: 11px;
  color: var(--text-2);
  line-height: 1.65;
  margin: 3px 0;
}

.rv-method {
  margin-top: 18px;
}
.rv-method > label {
  display: block;
  font-size: 11.5px;
  color: var(--text-2);
  margin-bottom: 8px;
}
.rv-method .req {
  color: var(--danger);
  margin-left: 3px;
}
.rv-methods {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.rv-methods button {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 11px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-2), background var(--dur-2);
}
.rv-methods button:hover {
  border-color: color-mix(in srgb, var(--danger) 28%, var(--line));
}
.rv-methods button.on {
  border-color: color-mix(in srgb, var(--danger) 50%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.rv-methods b {
  font-size: 12px;
  color: var(--text);
}
.rv-methods span {
  font-size: 10.5px;
  color: var(--text-3);
  line-height: 1.45;
}
.rv-methods button:last-child:nth-child(odd) {
  grid-column: span 2;
}

.rv-confirm {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin-top: 16px;
  cursor: pointer;
}
.rv-confirm input,
.rv-after-row input {
  appearance: none;
  -webkit-appearance: none;
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  margin: 2px 0 0;
  border-radius: 4px;
  border: 1.5px solid var(--line-3);
  background: var(--surface);
  cursor: pointer;
  position: relative;
  transition: background var(--dur-2), border-color var(--dur-2);
}
.rv-confirm input:checked {
  background: var(--danger);
  border-color: var(--danger);
}
.rv-confirm input:checked::after,
.rv-after-row input:checked::after {
  content: '';
  position: absolute;
  left: 4px;
  top: 1px;
  width: 4px;
  height: 8px;
  border: solid #fff;
  border-width: 0 1.8px 1.8px 0;
  transform: rotate(42deg);
}
.rv-confirm span {
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.6;
}
.rv-confirm strong {
  color: var(--danger);
}

/* 执行 */
.rv-progress {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.rv-pr {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  gap: 11px;
  padding: 12px 13px;
  border-radius: var(--r-sm);
  border: 1px solid var(--line);
  background: var(--surface-2);
  opacity: 0.6;
  transition: opacity var(--dur-2), border-color var(--dur-2);
}
.rv-pr.run,
.rv-pr.done {
  opacity: 1;
}
.rv-pr.run {
  border-color: color-mix(in srgb, var(--danger) 40%, transparent);
}
.rv-pr.done {
  border-color: color-mix(in srgb, var(--ok) 26%, transparent);
}
.rv-pr-icon {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
}
.rv-pr-icon svg {
  width: 17px;
  height: 17px;
  stroke: var(--ok);
  stroke-width: 1.9;
  fill: none;
}
.rv-spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--danger) 25%, transparent);
  border-top-color: var(--danger);
  animation: rvspin 0.7s linear infinite;
}
@keyframes rvspin {
  to {
    transform: rotate(360deg);
  }
}
.rv-wait {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--text) 20%, transparent);
}
.rv-pr-main {
  min-width: 0;
}
.rv-pr-main b {
  display: block;
  font-size: 12.5px;
}
.rv-pr-main span {
  display: block;
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 2px;
}
.rv-pr-bar {
  height: 3px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  margin-top: 7px;
  overflow: hidden;
}
.rv-pr-bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--danger);
  transition: width 0.12s linear;
}
.rv-pr.done .rv-pr-bar i {
  background: var(--ok);
}
.rv-pr em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  align-self: center;
}

/* 验证 */
.rv-verify {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.rv-v {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding: 11px 13px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--ok) 22%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, transparent);
}
.rv-v.bad {
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.rv-v-ico svg {
  width: 15px;
  height: 15px;
  stroke: var(--ok);
  stroke-width: 2;
  fill: none;
}
.rv-v.bad .rv-v-ico svg {
  stroke: var(--danger);
}
.rv-v b {
  display: block;
  font-size: 12px;
}
.rv-v span {
  display: block;
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 1px;
}
.rv-v em {
  font-style: normal;
  font-size: 10px;
  color: var(--ok);
}
.rv-v.bad em {
  color: var(--danger);
}
.rv-fail {
  display: flex;
  gap: 9px;
  margin-top: 12px;
  padding: 12px 13px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.rv-fail > svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--danger);
  stroke-width: 1.8;
  fill: none;
}
.rv-fail b {
  display: block;
  font-size: 12px;
}
.rv-fail span {
  display: block;
  font-size: 11px;
  color: var(--text-2);
  margin-top: 2px;
  line-height: 1.6;
}

/* 善后 */
.rv-advice {
  display: flex;
  gap: 9px;
  padding: 12px 13px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--info) 24%, transparent);
  background: color-mix(in srgb, var(--info) 5%, transparent);
}
.rv-advice > svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--info);
  stroke-width: 1.8;
  fill: none;
}
.rv-advice b {
  display: block;
  font-size: 12px;
}
.rv-advice span {
  display: block;
  font-size: 11px;
  color: var(--text-2);
  margin-top: 2px;
  line-height: 1.6;
}

.rv-after {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 14px;
}
.rv-after-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  cursor: pointer;
  transition: background var(--dur-2);
}
.rv-after-row:hover {
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.rv-after-row.on {
  background: color-mix(in srgb, var(--ok) 5%, transparent);
}
.rv-after-row input:checked {
  background: var(--ok);
  border-color: var(--ok);
}
.rv-after-row b {
  display: block;
  font-size: 12px;
  color: var(--text);
}
.rv-after-row span {
  display: block;
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 1px;
}

.rv-watch {
  display: flex;
  gap: 9px;
  margin-top: 14px;
  padding: 12px 13px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--accent) 22%, transparent);
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}
.rv-watch svg {
  stroke: var(--accent);
}
.rv-watch svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--text-3);
  stroke-width: 1.8;
  fill: none;
}
.rv-watch b {
  display: block;
  font-size: 11.5px;
}
.rv-watch span {
  display: block;
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 2px;
  line-height: 1.6;
}

/* ---------------- 响应式 ---------------- */
@media (max-width: 1000px) {
  .rv-rules {
    grid-template-columns: minmax(0, 1fr);
  }
  .rv-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .rv-steps {
    position: static;
    flex-direction: row;
    overflow-x: auto;
    gap: 4px;
    padding-bottom: 2px;
  }
  .rv-step {
    flex: 0 0 auto;
    padding: 7px 9px;
  }
  .rv-step span {
    display: none;
  }
}
@media (max-width: 640px) {
  .rv-head h2 {
    font-size: 18px;
  }
  .rv-clock {
    padding: 5px 9px;
    font-size: 11.5px;
  }
  .rv-clock em {
    display: none;
  }
  .rv-body {
    padding: 16px 14px 14px;
  }
  .rv-impact {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .rv-methods {
    grid-template-columns: minmax(0, 1fr);
  }
  .rv-methods button:last-child:nth-child(odd) {
    grid-column: auto;
  }
  .rv-actions {
    flex-direction: column-reverse;
  }
  .rv-actions .btn {
    width: 100%;
  }
}
</style>
