<template>
  <section class="view is-active" data-view="preferences">
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / Preferences</div>
        <h1>个人偏好</h1>
        <p>
          偏好只影响你自己，不动别人的界面，也不改任何解析与证书的设置。
          改完立刻在本机生效，点保存才会同步到其他设备——所以先看右栏的预览，再决定要不要留。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" :disabled="!dirtyCount || saving" @click="resetAll">
          <ArrowUndoOutline />{{ dirtyCount ? `撤销 ${dirtyCount} 项` : '撤销' }}
        </button>
        <button class="btn btn-primary" :disabled="!dirtyCount || saving" @click="save">
          <SaveOutline />{{ saving ? '保存中…' : '保存并同步' }}
        </button>
      </div>
    </div>

    <transition name="pf-fade">
      <div v-if="savedTip" class="pf-banner">
        <CheckmarkCircleOutline />
        <span>偏好已保存并同步到其他设备，审计 <code class="pf-audit" @click="goAudit">{{ '#' + savedTip.auditId }}</code>。</span>
        <button class="icon-btn" @click="savedTip = null"><CloseOutline /></button>
      </div>
    </transition>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><LayersOutline />偏好项</div>
        <div class="v tnum">{{ total }}</div>
        <div class="d">{{ dirtyCount ? `${dirtyCount} 项改动未保存` : `${driftCount} 项偏离默认值` }}</div>
      </div>
      <div class="kpi">
        <div class="l"><ContrastOutline />主题</div>
        <div class="v">{{ themeLabel }}</div>
        <!-- 主题是「本机优先、换设备跟随账号」：同一台机器几个人轮流用时，
             不该被上一个人的浅色带着走，所以读的时候本机覆盖服务端 -->
        <div class="d">
          {{ prefs.theme === 'system' ? `当前按系统解析为${resolved === 'dark' ? '深色' : '浅色'}` : '本机优先，换设备跟随账号' }}
        </div>
      </div>
      <div class="kpi">
        <div class="l"><LanguageOutline />语言</div>
        <div class="v">{{ prefs.lang === 'zh-CN' ? '简体中文' : 'English' }}</div>
        <div class="d">{{ prefs.lang === 'zh-CN' ? '界面文案与日期格式' : '部分页面仍为中文' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><GlobeOutline />时区</div>
        <div class="v">{{ prefs.tz === 'Asia/Shanghai' ? 'UTC+8' : prefs.tz === 'UTC' ? 'UTC' : '浏览器' }}</div>
        <div class="d">{{ prefs.tz === 'Asia/Shanghai' ? '北京时间，与证书到期一致' : prefs.tz === 'UTC' ? '与服务器日志一致' : '按当前设备判断' }}</div>
      </div>
    </div>

    <div class="pf-grid">
      <div class="pf-main">
        <!-- 外观 -->
        <div class="card pf-card">
          <div class="card-head">
            <h3>外观</h3>
            <span class="sub">改动立刻生效，不用保存也能先看效果</span>
          </div>

          <div class="pf-sec">
            <div class="pf-label">主题</div>
            <div class="theme-row">
              <button v-for="t in THEMES" :key="t.value" class="theme" :class="{ on: prefs.theme === t.value }" @click="setTheme(t.value)">
                <span class="theme-sw">
                  <i v-for="(c, i) in t.swatch" :key="i" :style="{ background: c }" />
                </span>
                <div class="theme-txt">
                  <b>{{ t.label }}</b>
                  <p>{{ t.desc }}</p>
                </div>
                <CheckmarkCircleOutline v-if="prefs.theme === t.value" class="theme-ck" />
              </button>
            </div>
            <p v-if="prefs.theme === 'system'" class="pf-hint">
              <InformationCircleOutline />
              当前系统偏好是{{ systemDark ? '深色' : '浅色' }}；系统切换时会自动跟着变，不需要刷新。
            </p>
          </div>

          <div class="pf-sec">
            <div class="pf-label">列表密度<span class="pf-sub">作用于 v2 的列表与表格</span></div>
            <div class="seg pf-seg">
              <button v-for="d in DENSITIES" :key="d.value" :class="{ on: prefs.density === d.value }" @click="prefs.density = d.value">
                {{ d.label }}
              </button>
            </div>
            <p class="pf-hint">{{ densityDesc }}</p>
          </div>

          <div class="pf-sec">
            <div class="pf-label">减弱动效<span class="pf-sub">过渡与呼吸动画降为瞬时</span></div>
            <button type="button" class="pf-row" role="switch" :aria-checked="!prefs.motion" @click="prefs.motion = !prefs.motion">
              <span class="pf-row-t">关闭动画</span>
              <span class="switch" :class="{ on: !prefs.motion }" />
            </button>
            <p class="pf-hint">前庭功能敏感、或远程桌面下动画卡顿时打开；不影响任何功能。</p>
          </div>
        </div>

        <!-- 语言与地区 -->
        <div class="card pf-card">
          <div class="card-head">
            <h3>语言与地区</h3>
            <span class="sub">决定日期、时间与数字怎么写</span>
          </div>

          <div class="pf-sec">
            <div class="pf-label">界面语言</div>
            <div class="seg pf-seg">
              <button :class="{ on: prefs.lang === 'zh-CN' }" @click="prefs.lang = 'zh-CN'">简体中文</button>
              <button :class="{ on: prefs.lang === 'en-US' }" @click="prefs.lang = 'en-US'">English</button>
            </div>
            <p v-if="prefs.lang === 'en-US'" class="pf-hint warn">
              <InformationCircleOutline />
              英文界面目前只覆盖部分页面（总览、域名、任务与设置），其余仍是中文。切换不会丢失任何数据。
            </p>
          </div>

          <div class="pf-sec">
            <div class="pf-label">时区</div>
            <div class="tz-row">
              <button v-for="t in TZS" :key="t.value" class="tz" :class="{ on: prefs.tz === t.value }" @click="prefs.tz = t.value">
                <b>{{ t.label }}</b>
                <p>{{ t.desc }}</p>
              </button>
            </div>
          </div>

          <div class="pf-sec two">
            <div>
              <div class="pf-label">时间格式</div>
              <div class="seg pf-seg">
                <button :class="{ on: prefs.timeFormat === '24' }" @click="prefs.timeFormat = '24'">24 小时</button>
                <button :class="{ on: prefs.timeFormat === '12' }" @click="prefs.timeFormat = '12'">12 小时</button>
              </div>
              <p class="pf-hint">现在显示为 <code>{{ now.time }}</code></p>
            </div>
            <div>
              <div class="pf-label">日期格式</div>
              <div class="seg pf-seg">
                <button :class="{ on: prefs.dateFormat === 'ymd' }" @click="prefs.dateFormat = 'ymd'">2026-12-05</button>
                <button :class="{ on: prefs.dateFormat === 'dmy' }" @click="prefs.dateFormat = 'dmy'">05/12/2026</button>
              </div>
              <p class="pf-hint">现在显示为 <code>{{ now.date }}</code></p>
            </div>
          </div>
        </div>

        <!-- 默认行为 -->
        <div class="card pf-card">
          <div class="card-head">
            <h3>默认行为</h3>
            <span class="sub">登录后落到哪、一页看多少、点行怎么开</span>
          </div>

          <div class="pf-sec two">
            <div>
              <div class="pf-label">登录后打开</div>
              <div class="seg pf-seg">
                <button v-for="l in LANDINGS" :key="l.value" :class="{ on: prefs.landing === l.value }" @click="prefs.landing = l.value">
                  {{ l.label }}
                </button>
              </div>
              <p class="pf-hint">只影响登录与点 Logo 的跳转，侧栏菜单不变。</p>
            </div>
            <div>
              <div class="pf-label">每页条数</div>
              <div class="seg pf-seg">
                <button v-for="n in [25, 50, 100]" :key="n" :class="{ on: prefs.pageSize === n }" @click="prefs.pageSize = n as 25 | 50 | 100">
                  {{ n }}
                </button>
              </div>
              <p class="pf-hint">域名、记录、任务与审计列表共用这个值。</p>
            </div>
          </div>

          <div class="pf-sec">
            <div class="pf-label">点击列表行</div>
            <div class="seg pf-seg">
              <button :class="{ on: prefs.rowOpen === 'drawer' }" @click="prefs.rowOpen = 'drawer'">侧边抽屉</button>
              <button :class="{ on: prefs.rowOpen === 'page' }" @click="prefs.rowOpen = 'page'">跳到详情页</button>
            </div>
            <p class="pf-hint">
              抽屉不打断筛选与滚动，适合连着看十几条；整页有独立地址，适合发给同事。
            </p>
          </div>
        </div>

        <!-- 通知偏好 -->
        <div class="card pf-card">
          <div class="card-head">
            <h3>通知偏好</h3>
            <span class="sub">只管你自己收不收，不影响团队渠道</span>
            <div class="right">
              <button class="pf-link" @click="goNotify">团队渠道</button>
            </div>
          </div>

          <div class="pf-sec">
            <button type="button" class="pf-row" role="switch" :aria-checked="prefs.browserNotify" @click="prefs.browserNotify = !prefs.browserNotify">
              <div class="pf-row-l">
                <b>浏览器通知</b>
                <p>任务失败、证书到期这类事弹出系统提示</p>
              </div>
              <span class="switch" :class="{ on: prefs.browserNotify }" />
            </button>
            <button type="button" class="pf-row" :class="{ dim: !prefs.browserNotify }" role="switch" :aria-checked="prefs.sound" @click="prefs.browserNotify && (prefs.sound = !prefs.sound)">
              <div class="pf-row-l">
                <b>提示音</b>
                <p>只在「失败」与「到期」时响，成功不响</p>
              </div>
              <span class="switch" :class="{ on: prefs.sound && prefs.browserNotify }" />
            </button>
            <button type="button" class="pf-row" :class="{ dim: !prefs.browserNotify }" role="switch" :aria-checked="prefs.importantOnly" @click="prefs.browserNotify && (prefs.importantOnly = !prefs.importantOnly)">
              <div class="pf-row-l">
                <b>只推重要事件</b>
                <p>忽略批量刷新、单条记录修改这类高频动作</p>
              </div>
              <span class="switch" :class="{ on: prefs.importantOnly && prefs.browserNotify }" />
            </button>
          </div>

          <div class="pf-sec">
            <button type="button" class="pf-row" role="switch" :aria-checked="prefs.quiet" @click="prefs.quiet = !prefs.quiet">
              <div class="pf-row-l">
                <b>免打扰时段</b>
                <p>这段时间的通知不弹窗，收进「未读」，早上一次性补齐</p>
              </div>
              <span class="switch" :class="{ on: prefs.quiet }" />
            </button>
            <div v-if="prefs.quiet" class="quiet-bar">
              <span>从</span>
              <input v-model="prefs.quietFrom" class="pf-time" type="time" />
              <span>到</span>
              <input v-model="prefs.quietTo" class="pf-time" type="time" />
              <em>共 {{ quietHours }} 小时</em>
            </div>
          </div>
        </div>
      </div>

      <!-- 右栏 -->
      <aside class="pf-side">
        <div class="card pf-preview">
          <div class="card-head">
            <h3>实时预览</h3>
            <span class="sub">松手即变</span>
          </div>
          <div class="pv" :class="`d-${prefs.density}`">
            <div class="pv-head">
              <span>{{ L.pvName }}</span>
              <span>{{ L.pvType }}</span>
              <span>{{ L.pvValue }}</span>
              <span>{{ L.pvTime }}</span>
            </div>
            <div v-for="(r, i) in previewRows" :key="i" class="pv-row">
              <span class="pv-n"><i :class="r.tone" />{{ r.name }}</span>
              <span class="pv-t">{{ r.type }}</span>
              <span class="pv-v">{{ r.value }}</span>
              <span class="pv-tm">{{ fmtRow(r.offset) }}</span>
            </div>
          </div>
          <p class="pv-tip">
            行高 {{ densityPx }}px · {{ now.date }} {{ now.time }} · {{ tzShort }}
          </p>
        </div>

        <div class="card pf-account">
          <div class="pf-acc">
            <div class="pf-av">{{ account.name.slice(0, 1).toUpperCase() || '?' }}</div>
            <div class="pf-acc-t">
              <b>{{ account.name || '—' }}</b>
              <span>{{ account.email || '未填写邮箱' }}</span>
            </div>
            <i class="chip ok">{{ account.role }}</i>
          </div>
          <div class="pf-acc-meta">
            <span v-if="account.joinedAt">加入于 {{ account.joinedAt }}</span>
            <!-- 原来这里写「3 台可信设备」——库里没有设备表，那个 3 是编的 -->
            <span v-if="!account.joinedAt">账号信息读取中</span>
          </div>
          <button class="btn btn-sm pf-acc-btn" @click="goSecurity"><ShieldCheckmarkOutline />安全与登录方式</button>
        </div>

        <div class="card pf-note">
          <h4>偏好存在哪</h4>
          <ul>
            <li><b>本机</b>：主题、密度、动效写在浏览器里，换设备不跟随，也不会影响别人。</li>
            <li><b>账号</b>：语言、时区、条数、通知偏好保存在服务端，登录即生效。</li>
            <li><b>保存前</b>：所有改动已在本机生效，但刷新会回到上次保存的状态。</li>
          </ul>
          <p class="pf-note-t">
            {{ savedAt ? `上次同步 ${savedAt} · 换设备登录后自动生效` : '还没有保存过：现在用的是默认值' }}
          </p>
        </div>
      </aside>
    </div>


    <transition name="pf-fade">
      <div v-if="toastText" class="pf-toast">{{ toastText }}</div>
    </transition>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  ArrowUndoOutline,
  CheckmarkCircleOutline,
  CloseOutline,
  ContrastOutline,
  GlobeOutline,
  InformationCircleOutline,
  LanguageOutline,
  LayersOutline,
  SaveOutline,
  ShieldCheckmarkOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { applyMode } from '../../theme-mode';
import {
  DEFAULTS,
  DENSITIES,
  LANDINGS,
  THEMES,
  TZS,
  diffOf,
  fmtByPref,
  resolveTheme,
  type Prefs,
} from '../preferences';

const router = useRouter();
const prefs = reactive<Prefs>({ ...DEFAULTS });
const baseline = ref<Prefs>({ ...DEFAULTS });
const total = 16;
const saving = ref(false);
const savedTip = ref<{ auditId: number } | null>(null);
/** 服务端最近一次保存偏好的时间。空表示这个账号从没存过 */
const savedAt = ref('');
/** 账号卡：从 /account/security 拿，不写死 */
const account = ref({ name: '', email: '', role: '', joinedAt: '' });
const toastText = ref('');
let toastTimer = 0;

const THEME_PREF_KEY = 'dnsmgr_theme_pref';

const themeLabel = computed(() => THEMES.find((t) => t.value === prefs.theme)?.label || '深色');
const resolved = computed(() => resolveTheme(prefs.theme));
const systemDark = computed(() => !window.matchMedia?.('(prefers-color-scheme: light)').matches);
const driftCount = computed(() => diffOf(prefs).length);
const dirtyCount = computed(() => {
  const keys = Object.keys(DEFAULTS) as (keyof Prefs)[];
  return keys.filter((k) => JSON.stringify(prefs[k]) !== JSON.stringify(baseline.value[k])).length;
});
const densityDesc = computed(() => DENSITIES.find((d) => d.value === prefs.density)?.desc || '');
const densityPx = computed(() => (prefs.density === 'compact' ? 30 : prefs.density === 'wide' ? 50 : 38));

const quietHours = computed(() => {
  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + (m || 0);
  };
  const a = toMin(prefs.quietFrom);
  const b = toMin(prefs.quietTo);
  const diff = b >= a ? b - a : 1440 - a + b;
  return Math.round((diff / 60) * 10) / 10;
});

/** 预览行的文案随语言切换——这是「语言设置真的生效了」最直接的证据 */
const L = computed(() =>
  prefs.lang === 'zh-CN'
    ? { pvName: '域名', pvType: '类型', pvValue: '值', pvTime: '更新时间' }
    : { pvName: 'Name', pvType: 'Type', pvValue: 'Value', pvTime: 'Updated' },
);

const base = new Date();
const previewRows = [
  { name: 'www.example.com', type: 'A', value: '203.0.113.10', tone: 'ok', offset: -2 },
  { name: 'api.example.com', type: 'CNAME', value: 'edge.example.net', tone: 'ok', offset: -6 },
  { name: 'cdn.example.com', type: 'CAA', value: 'letsencrypt.org', tone: 'warn', offset: -14 },
  { name: 'mail.example.com', type: 'MX', value: 'mx1.example.com', tone: 'ok', offset: -31 },
];

const now = computed(() => fmtByPref(new Date(), prefs));
const tzShort = computed(() => (prefs.tz === 'Asia/Shanghai' ? 'UTC+8' : prefs.tz === 'UTC' ? 'UTC+0' : '本地'));

function fmtRow(offsetMin: number) {
  const d = new Date(base.getTime() + offsetMin * 60000);
  const f = fmtByPref(d, prefs);
  return prefs.dateFormat === 'ymd' ? `${f.date.slice(5)} ${f.time}` : `${f.date.slice(0, 5)} ${f.time}`;
}

/** 主题与密度是「看得见」的，改完立刻落本机；语言与条数等保存时才同步 */
function applyLocal() {
  const r = resolveTheme(prefs.theme);
  // 统一入口：写 <html data-theme> 与 local storage，壳层再通过事件同步
  applyMode(r);
  localStorage.setItem(THEME_PREF_KEY, prefs.theme);
  window.dispatchEvent(new CustomEvent('aurora:theme', { detail: r }));

  const el = document.documentElement;
  el.dataset.density = prefs.density;
  el.dataset.motion = prefs.motion ? 'full' : 'reduce';
}

function setTheme(t: Prefs['theme']) {
  prefs.theme = t;
  applyLocal();
}

function resetAll() {
  Object.assign(prefs, baseline.value);
  applyLocal();
  toast('已撤销未保存的改动');
}

function goAudit() {
  router.push({ path: '/v2/audit', query: { kw: '个人偏好' } });
}

function goNotify() {
  router.push('/v2/notify');
}

function goSecurity() {
  router.push('/v2/account/security');
}

function toast(t: string) {
  toastText.value = t;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastText.value = ''), 2400);
}

async function load() {
  // 账号卡要真的用户名与角色，顺手一起拉——一次请求能拿到的别开第二次
  api('GET', '/account/security', undefined, { cache: false })
    .then((r: any) => {
      const p = (r?.data ?? r)?.profile;
      if (p) account.value = { name: p.name || p.username || '', email: p.email || '', role: p.role || '', joinedAt: p.joinedAt || '' };
    })
    .catch(() => undefined);

  const res = await api('GET', '/preferences', undefined, { cache: false });
  const d = res?.data ?? res;
  savedAt.value = String(d?.savedAt || '');
  if (d?.prefs) {
    Object.assign(prefs, d.prefs);
    baseline.value = { ...d.prefs };
    // 服务端存的是账号级偏好；本机主题以浏览器为准，避免换账号把别人主题带过来
    const local = localStorage.getItem(THEME_PREF_KEY) as Prefs['theme'] | null;
    if (local) prefs.theme = local;
    applyLocal();
  }
}

async function save() {
  saving.value = true;
  const res = await api('POST', '/preferences/save', { prefs: { ...prefs } }, { cache: false });
  saving.value = false;
  if (res?.code !== 0) {
    toast(res?.msg || '保存失败，请重试');
    return;
  }
  const d = res?.data ?? res;
  baseline.value = { ...prefs };
  savedAt.value = '刚刚';
  savedTip.value = { auditId: d?.auditId || 0 };
  document.querySelector('.viewport')?.scrollTo({ top: 0, behavior: 'smooth' });
  window.setTimeout(() => (savedTip.value = null), 6000);
}

onMounted(load);
onBeforeUnmount(() => window.clearTimeout(toastTimer));
</script>

<style scoped>
.pf-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.pf-main,
.pf-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.pf-card .card-head {
  padding-bottom: 10px;
}
.pf-sec {
  padding: 11px 16px;
  border-top: 1px solid var(--line);
}
.pf-sec.two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}
.pf-label {
  font-size: 11px;
  font-weight: 550;
  color: var(--text-2);
  margin-bottom: 7px;
}
.pf-sub {
  margin-left: 7px;
  font-weight: 400;
  font-size: 9.5px;
  color: var(--text-4);
}
.pf-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 7px 0 0;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
}
.pf-hint svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.pf-hint.warn {
  color: color-mix(in srgb, var(--warn) 82%, var(--text-3));
}
.pf-link {
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 10px;
  cursor: pointer;
  padding: 0;
}
.pf-link:hover {
  text-decoration: underline;
}
.pf-hint code {
  font-family: var(--font-mono);
  padding: 0 4px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--text-2);
}

/* 主题三卡 */
.theme-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}
.theme {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.16s, background 0.16s;
}
.theme:hover {
  border-color: var(--line-2);
}
.theme.on {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  background: color-mix(in srgb, var(--accent) 6%, var(--surface));
}
.theme-sw {
  display: flex;
  gap: 2px;
  height: 24px;
  padding: 2px;
  border-radius: 6px;
  border: 1px solid var(--line-2);
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
}
.theme-sw i {
  flex: 1;
  border-radius: 3px;
  /* 浅色块与深色块都要有边界，否则中间那块会和容器底色糊在一起 */
  box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.32);
}
.theme-txt b {
  font-size: 11.5px;
  font-weight: 550;
  display: block;
}
.theme-txt p {
  margin: 2px 0 0;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.theme-ck {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 13px;
  height: 13px;
  color: var(--accent);
}

.pf-seg {
  width: max-content;
  max-width: 100%;
}
.pf-seg button {
  white-space: nowrap;
}

/* 时区 */
.tz-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tz {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: all 0.15s;
}
.tz:hover {
  border-color: var(--line-2);
}
.tz.on {
  border-color: color-mix(in srgb, var(--accent) 50%, transparent);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.tz b {
  font-size: 11px;
  font-weight: 550;
  white-space: nowrap;
  font-family: var(--font-mono);
}
.tz p {
  margin: 0;
  font-size: 9.5px;
  line-height: 1.45;
  color: var(--text-4);
}
.tz.on b {
  color: var(--accent);
}

/* 开关行 */
.pf-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 7px 0;
  border: 0;
  background: transparent;
  width: 100%;
  text-align: left;
  /* 五个开关行都是 <button>，默认字体与颜色不会继承，得显式接上 */
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.pf-row + .pf-row {
  border-top: 1px dashed var(--line);
}
.pf-row-l,
.pf-row > span:first-child {
  flex: 1;
  min-width: 0;
}
.pf-row b,
.pf-row-t {
  font-size: 11.5px;
  font-weight: 500;
  display: block;
}
.pf-row p {
  margin: 2px 0 0;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.pf-row.dim {
  opacity: 0.45;
}
.quiet-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 8px;
  font-size: 10.5px;
  color: var(--text-4);
}
.quiet-bar em {
  font-style: normal;
  margin-left: 2px;
  color: var(--text-3);
}
.pf-time {
  width: 92px;
  height: 27px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-1);
  font-family: var(--font-mono);
  font-size: 10.5px;
}
.pf-time::-webkit-calendar-picker-indicator {
  filter: invert(0.6);
  cursor: pointer;
}

/* 预览 */
.pv {
  margin: 0 14px;
  border-radius: 9px;
  border: 1px solid var(--line);
  overflow: hidden;
}
.pv-head,
.pv-row {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) 40px minmax(0, 1.62fr) 66px;
  gap: 6px;
  align-items: center;
  padding: 0 9px;
}
.pv-head {
  height: 24px;
  font-size: 9px;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--text-4);
  background: color-mix(in srgb, var(--surface-2) 75%, transparent);
  border-bottom: 1px solid var(--line);
}
.pv-row {
  height: 38px;
  font-size: 10.5px;
  border-bottom: 1px solid var(--line);
}
.d-compact .pv-row {
  height: 30px;
}
.d-wide .pv-row {
  height: 50px;
}
.pv-row:last-child {
  border-bottom: 0;
}
.pv-n {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-1);
}
.pv-n i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--ok);
}
.pv-n i.warn {
  background: var(--warn);
}
.pv-t {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-3);
  padding: 0 4px;
  border-radius: 4px;
  background: var(--surface-2);
  text-align: center;
}
.pv-v {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pv-tm {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  text-align: right;
  white-space: nowrap;
}
.pv-tip {
  margin: 8px 14px 12px;
  font-size: 9.5px;
  color: var(--text-4);
}

/* 账户 */
.pf-acc {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 14px 9px;
}
.pf-av {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--accent-ink);
  background: linear-gradient(135deg, var(--accent), #8ba4ff);
}
.pf-acc-t {
  flex: 1;
  min-width: 0;
}
.pf-acc-t b {
  font-size: 12.5px;
  display: block;
}
.pf-acc-t span {
  font-size: 9.5px;
  color: var(--text-4);
  display: block;
  margin-top: 1px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pf-acc-meta {
  display: flex;
  gap: 12px;
  padding: 0 14px 10px;
  font-size: 9.5px;
  color: var(--text-4);
}
.pf-acc-btn {
  width: calc(100% - 28px);
  margin: 0 14px 13px;
  justify-content: center;
}

/* 说明 */
.pf-note {
  padding: 13px 14px;
}
.pf-note h4 {
  margin: 0 0 7px;
  font-size: 11px;
  font-weight: 550;
  color: var(--text-2);
}
.pf-note ul {
  margin: 0;
  padding-left: 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.pf-note li {
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
}
.pf-note li b {
  color: var(--text-2);
  font-weight: 550;
}
.pf-note-t {
  margin: 9px 0 0;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
  font-size: 9.5px;
  color: var(--text-4);
}

/* 提示 */
.pf-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
  padding: 9px 12px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--ok) 10%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--ok) 28%, transparent);
  font-size: 11px;
  color: var(--text-2);
}
.pf-banner svg {
  width: 14px;
  height: 14px;
  color: var(--ok);
  flex: 0 0 auto;
}
.pf-audit {
  font-family: var(--font-mono);
  color: var(--accent);
  cursor: pointer;
}
.pf-audit:hover {
  text-decoration: underline;
}
.pf-banner .icon-btn {
  margin-left: auto;
}
.pf-toast {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translateX(-50%);
  z-index: 60;
  padding: 8px 14px;
  border-radius: 8px;
  background: var(--surface-3);
  border: 1px solid var(--line-2);
  box-shadow: var(--shadow-md);
  font-size: 11px;
  white-space: nowrap;
}
.pf-fade-enter-active,
.pf-fade-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.pf-fade-enter-from,
.pf-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}

/* 响应式 */
@media (max-width: 1240px) {
  .pf-grid {
    grid-template-columns: 1fr;
  }
  .pf-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    align-items: start;
  }
  .pf-preview {
    grid-column: 1 / -1;
  }
}
@media (max-width: 900px) {
  .theme-row {
    grid-template-columns: 1fr;
  }
  .theme {
    flex-direction: row;
    align-items: center;
  }
  .theme-sw {
    width: 54px;
    flex: 0 0 auto;
  }
  .theme-txt p {
    display: none;
  }
}
@media (max-width: 760px) {
  .pf-side {
    grid-template-columns: 1fr;
  }
  .pf-preview {
    grid-column: auto;
  }
  .pf-sec.two {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .pv-head,
  .pv-row {
    grid-template-columns: minmax(0, 1.4fr) 38px 68px;
  }
  .pv-head > span:nth-child(3),
  .pv-v {
    display: none;
  }
}
@media (max-width: 600px) {
  .pf-sec {
    padding: 10px 13px;
  }
  .pf-seg {
    width: 100%;
  }
  .pf-seg button {
    flex: 1;
    justify-content: center;
    padding: 0 6px;
    font-size: 10.5px;
  }
  .tz {
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }
  .tz p {
    white-space: normal;
    line-height: 1.45;
  }
  .quiet-bar {
    flex-wrap: wrap;
  }
}
</style>
