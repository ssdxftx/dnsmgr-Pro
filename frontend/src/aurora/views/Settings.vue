<template>
  <section class="view is-active" data-view="settings">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / Settings</div>
        <h1>系统参数</h1>
        <p>
          这里决定系统<b style="color: var(--text)">怎么发通知、怎么连厂商、旧接口开不开</b>。
          保存后立即生效（出站代理会当场换掉连接池），每次保存都会写一条审计；
          带「需密码」标记的项属于敏感配置，保存时要重输登录密码。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" :disabled="loading" @click="load(true)">
          <RefreshOutline />{{ loading && loadedOnce ? '刷新中…' : '刷新' }}
        </AButton>
      </div>
    </div>

    <template v-if="firstLoading">
      <div class="kpi-row" aria-busy="true" aria-label="正在加载系统参数">
        <div v-for="n in 4" :key="n" class="kpi">
          <div class="l"><span class="sk-b st-m-kl" /></div>
          <div class="v tnum"><span class="sk-b st-m-kv" /></div>
          <div class="d"><span class="sk-b st-m-kd" /></div>
        </div>
      </div>
      <div class="st-layout" aria-busy="true" aria-label="正在加载系统参数">
        <aside class="st-nav st-nav--mirror">
          <div class="st-nav-head">参数分组</div>
          <span v-for="n in 9" :key="n" class="sk-b st-m-nav" />
        </aside>
        <div class="st-body">
          <div class="st-search st-search--mirror"><span class="sk-b st-m-search" /></div>
          <div v-for="n in 3" :key="n" class="card st-group st-group--mirror">
            <div class="st-group-head">
              <span class="sk-b st-m-gnum" />
              <div class="st-group-txt">
                <span class="sk-b st-m-gtitle" />
                <span class="sk-b st-m-gnote" />
              </div>
            </div>
            <div v-for="r in n === 1 ? 4 : 3" :key="r" class="st-row st-row--mirror">
              <div class="st-info">
                <span class="sk-b st-m-label" />
                <span class="sk-b st-m-desc" />
                <span class="sk-b st-m-meta" />
              </div>
              <div class="st-ctl"><span class="sk-b st-m-ctl" /></div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <div v-else-if="loadFailed" class="card empty-state st-loaderr">
      <WarningOutline />
      <b>系统参数加载失败</b>
      <span>没有取到后端白名单里的参数分组与当前值；此时不显示可编辑的空表单，请检查服务后重试。</span>
      <AButton variant="primary" size="sm" style="margin-top: 10px" :loading="loading" :disabled="loading" @click="load(true)">
        <RefreshOutline />重新加载
      </AButton>
    </div>

    <template v-else>
    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><SettingsOutline />参数</div>
        <div class="v tnum">{{ total }}<small> 项</small></div>
        <div class="d">{{ groups.length }} 组 · 全部来自后端白名单</div>
      </div>
      <div class="kpi">
        <div class="l"><CheckmarkCircleOutline />已配置</div>
        <div class="v tnum">{{ configured }}<small> / {{ total }}</small></div>
        <div class="d">非空即算已配置；密钥类只报「已设置 / 未设置」</div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': !channelCount }">
        <div class="l"><ChatbubblesOutline />通知渠道</div>
        <div class="v tnum">{{ channelCount }}<small> / 5</small></div>
        <div class="d">{{ channelCount ? '邮件 / Telegram / 微信 / QQ / 群机器人' : '一个都没配，告警只能在页面里看' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />本机上次保存</div>
        <div class="v">{{ lastSaved || '未保存过' }}</div>
        <div class="d">只记录这台浏览器；服务端每次保存都会写审计</div>
      </div>
    </div>

    <div v-if="savedTip" class="st-banner ok">
      <CheckmarkCircleOutline />
      <span>已保存 <b>{{ savedTip }}</b> 项，审计已记录为 <a class="st-link" href="#" @click.prevent="goAudit">系统参数</a>。</span>
      <button class="icon-btn" @click="savedTip = null"><CloseOutline /></button>
    </div>

    <div class="st-layout">
      <!-- 分组导航 -->
      <aside class="st-nav">
        <div class="st-nav-head">参数分组</div>
        <button
          v-for="(g, gi) in groups"
          :key="g.key"
          class="st-nav-item"
          :class="{ on: activeGroup === g.key }"
          @click="jump(g.key)"
        >
          <span class="st-nav-num">{{ String(gi + 1).padStart(2, '0') }}</span>
          <span class="st-nav-txt">
            {{ g.label }}
            <em>{{ g.items.length }} 项<template v-if="dirtyIn(g)"> · 改 {{ dirtyIn(g) }}</template></em>
          </span>
          <i v-if="dirtyIn(g)" class="st-nav-dot" />
        </button>

        <div class="st-nav-foot">
          <div class="st-nav-k">保存后</div>
          <div class="st-nav-m">
            立即生效，写入审计。<br />密钥类留空 = 不改。
          </div>
        </div>
      </aside>

      <!-- 表单 -->
      <div class="st-body">
        <div class="st-search">
          <SearchOutline />
          <input v-model="kw" placeholder="搜索参数：SMTP、Telegram、代理、审计…" />
          <span v-if="kw" class="st-search-n">{{ hitCount }} 项命中</span>
          <button v-if="kw" class="icon-btn" @click="kw = ''"><CloseOutline /></button>
        </div>

        <div v-for="(g, gi) in shownGroups" :id="`st-${g.key}`" :key="g.key" class="card st-group">
          <div class="st-group-head">
            <span class="st-group-num">{{ String(groupIndex(g.key) + 1).padStart(2, '0') }}</span>
            <div class="st-group-txt">
              <h3>{{ g.label }}</h3>
              <p>{{ g.note }}</p>
            </div>
            <div class="st-group-right">
              <AButton
                v-if="g.test"
                size="sm"
                class="st-test"
                :loading="testing === g.test"
                :disabled="!!testing || loading"
                @click="testChannel(g)"
              >
                <PaperPlaneOutline />{{ testing === g.test ? '发送中…' : '测试发送' }}
              </AButton>
              <span v-if="dirtyIn(g)" class="chip warn">{{ dirtyIn(g) }} 项未保存</span>
              <span v-else class="chip neutral">{{ g.items.length }} 项</span>
            </div>
          </div>

          <div v-for="it in g.items" :key="it.key" class="st-row" :class="{ dirty: isDirty(it), risky: it.risk && isDirty(it) }">
            <div class="st-info">
              <div class="st-label">
                {{ it.label }}
                <span v-if="it.risk" class="chip neutral st-chip-plain">需密码</span>
                <span v-if="isDirty(it)" class="st-dirty-tag">未保存</span>
              </div>
              <p class="st-desc">{{ it.desc }}</p>
              <div class="st-meta">
                <code class="st-key">{{ it.key }}</code>
                <i />
                <span>{{ it.scope }}</span>
                <template v-if="it.kind === 'secret'">
                  <i />
                  <span>{{ displayValue(it) }}</span>
                </template>
              </div>
              <div v-if="it.hint" class="st-hint"><WarningOutline />{{ it.hint }}</div>
            </div>

            <div class="st-ctl">
              <!-- 开关 -->
              <button
                v-if="it.kind === 'switch'"
                class="st-sw"
                role="switch"
                :aria-checked="!!it.value"
                @click="it.value = !it.value"
              >
                <span class="switch" :class="{ on: !!it.value }" />
                <em>{{ it.value ? '开启' : '关闭' }}</em>
              </button>

              <!-- 分段 -->
              <div v-else-if="it.kind === 'seg'" class="seg st-seg">
                <button
                  v-for="o in it.options"
                  :key="String(o.value)"
                  :class="{ on: String(it.value) === String(o.value) }"
                  @click="it.value = o.value"
                >
                  {{ o.label }}
                </button>
              </div>

              <!-- 数字 -->
              <div v-else-if="it.kind === 'number'" class="st-stepper">
                <button :disabled="Number(it.value) <= Number(it.min)" @click="step(it, -1)">−</button>
                <label>
                  <input v-model.number="it.value" type="number" :min="it.min" :max="it.max" :step="it.step || 1" />
                  <span>{{ it.unit }}</span>
                </label>
                <button :disabled="Number(it.value) >= Number(it.max)" @click="step(it, 1)">+</button>
              </div>

              <!-- 密钥：掩码不下发，留空 = 不改 -->
              <div v-else-if="it.kind === 'secret'" class="st-secret">
                <input
                  v-model="it.value"
                  type="password"
                  class="st-input mono"
                  :placeholder="it.masked && !it.cleared ? '已设置，输入新值才修改' : '未设置'"
                  autocomplete="new-password"
                  spellcheck="false"
                />
                <span v-if="it.masked && !it.cleared" class="st-secret-state on">已设置</span>
                <span v-else-if="it.cleared" class="st-secret-state">将清除</span>
                <button v-if="it.masked && !it.cleared" class="st-reset" @click="clearSecret(it)">清除</button>
                <button v-else-if="it.cleared" class="st-reset" @click="undoClear(it)">撤销</button>
              </div>

              <!-- 文本 -->
              <input v-else v-model="it.value" class="st-input mono" spellcheck="false" />

              <button v-if="isDirty(it)" class="st-reset" @click="resetOne(it)">还原</button>
            </div>
          </div>
        </div>

        <div v-if="!shownGroups.length" class="st-empty">
          <SearchOutline />
          <p>没有匹配「{{ kw }}」的参数</p>
          <button class="btn btn-sm" @click="kw = ''">清空搜索</button>
        </div>

        <div class="st-footnote">
          <InformationCircleOutline />
          <span>
            这一页只列后端真正会读的参数（<code>config</code> 表的白名单键）。改动保存后立即生效；
            密钥类字段服务端只回掩码，留空表示保持原值。
          </span>
        </div>
      </div>
    </div>

    <!-- 保存条 -->
    <div class="st-savebar" :class="{ show: dirtyList.length > 0 }">
      <div class="st-sb-info">
        <b>{{ dirtyList.length }}</b>
        <span class="st-sb-lbl">项未保存</span>
        <span v-if="dirtyRisk" class="st-sb-extra"><i /> <em class="danger">{{ dirtyRisk }} 项需重新验证密码</em></span>
      </div>
      <div class="st-sb-names">{{ dirtyNames }}</div>
      <AButton class="st-sb-undo" :disabled="saving" @click="resetAll">
        <ArrowUndoOutline /><span class="st-sb-undo-t">撤销</span>
      </AButton>
      <AButton variant="primary" :loading="saving" :disabled="saving" @click="askSave">
        <SaveOutline /><span class="st-save-t">{{ saving ? '保存中…' : '保存并写审计' }}</span>
        <span class="st-save-t-short">{{ saving ? '保存中' : '保存' }}</span>
      </AButton>
    </div>
    </template>

    <!-- 保存确认 -->
    <AppModal
      v-if="confirmOpen"
      title="确认修改系统参数"
      subtitle="保存后立即生效，并写入审计日志"
      :icon="WarningOutline"
      tone="warn"
      @close="confirmOpen = false"
      :busy="saving">
      <div class="cf-lead">
        本次保存 <b>{{ dirtyList.length }}</b> 项<template v-if="dirtyRisk">，其中 <b class="cf-danger">{{ dirtyRisk }}</b> 项属于敏感配置</template>。
      </div>
      <div class="cf-list">
        <div v-for="it in dirtyList" :key="it.key" class="cf-item" :class="{ risk: it.risk }">
          <div class="cf-name">
            {{ it.label }}
            <i v-if="it.risk">需密码</i>
          </div>
          <div class="cf-diff">
            <em>{{ baseText(it) }}</em>
            <ChevronForwardOutline />
            <b>{{ it.kind === 'secret' ? (it.cleared ? '（清除）' : '（更新）') : displayValue(it) }}</b>
          </div>
        </div>
      </div>

      <div v-if="needPassword" class="cf-pwd">
        <label>登录密码</label>
        <input
          v-model="password"
          type="password"
          class="st-input"
          autocomplete="current-password"
          placeholder="本次改动包含密钥或访问控制，后端要求重新验证"
          @keydown.enter="doSave"
        />
        <span class="cf-pwd-tip">密码只用于这一次确认，不会保存。</span>
      </div>

      <label class="cf-check">
        <span class="cbox" :class="{ on: confirmed }" role="checkbox" :aria-checked="confirmed" @click.prevent="confirmed = !confirmed">
          <CheckmarkOutline v-if="confirmed" />
        </span>
        <span>我知道这些改动会影响所有用户与新任务，保存后立即生效。</span>
      </label>
      <template #foot>
        <AButton :disabled="saving" @click="confirmOpen = false">再看看</AButton>
        <AButton
          variant="primary"
          :loading="saving"
          :disabled="!confirmed || saving || (needPassword && !password)"
          @click="doSave"
        >
          {{ saving ? '保存中…' : `确认保存 ${dirtyList.length} 项` }}
        </AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import {
  ArrowUndoOutline,
  ChatbubblesOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronForwardOutline,
  CloseOutline,
  InformationCircleOutline,
  PaperPlaneOutline,
  RefreshOutline,
  SaveOutline,
  SearchOutline,
  SettingsOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { useRouter } from 'vue-router';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  buildGroups,
  displayValue,
  isChanged,
  storedValue,
  type SettingGroup,
  type SettingItem,
} from '../settings';

const router = useRouter();
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const saving = ref(false);
const groups = ref<SettingGroup[]>([]);
const kw = ref('');
const activeGroup = ref('mail');
const confirmOpen = ref(false);
const confirmed = ref(false);
const password = ref('');
const savedTip = ref<number | null>(null);
const testing = ref<'' | 'mail' | 'tgbot' | 'qqbot' | 'webhook'>('');
const lastSaved = ref(localStorage.getItem('dnsmgr_settings_saved_at') || '');

const allItems = computed(() => groups.value.flatMap((g) => g.items));
const total = computed(() => allItems.value.length);

/** 已配置：开关按「开启」算，密钥按掩码算，文本按非空算 */
const configured = computed(
  () =>
    allItems.value.filter((it) => {
      if (it.kind === 'secret') return it.masked;
      if (it.kind === 'switch') return !!it.value;
      return String(it.value ?? '').trim() !== '';
    }).length,
);

const has = (key: string) => {
  const it = allItems.value.find((x) => x.key === key);
  if (!it) return false;
  if (it.kind === 'secret') return !!it.masked || !!String(it.value ?? '').trim();
  return String(it.value ?? '').trim() !== '';
};

/** 五个渠道各自的最小可用条件：只配了一半不算「能发」 */
const channelCount = computed(
  () =>
    [
      has('mail_smtp') || has('mail_apiuser'),
      has('tgbot_token') && has('tgbot_chatid'),
      has('wechat_apptoken') && has('wechat_appuid'),
      has('qqbot_appid') && has('qqbot_appsecret') && has('qqbot_openid'),
      has('webhook_url') || has('custom_webhook_url'),
    ].filter(Boolean).length,
);

const dirtyList = computed(() => allItems.value.filter((it) => isChanged(it)));
const dirtyRisk = computed(() => dirtyList.value.filter((it) => it.risk).length);
const needPassword = computed(() => dirtyRisk.value > 0);
const dirtyNames = computed(() => {
  const names = dirtyList.value.slice(0, 3).map((i) => i.label);
  return names.join('、') + (dirtyList.value.length > 3 ? ` 等 ${dirtyList.value.length} 项` : '');
});

const hitCount = computed(() => shownGroups.value.reduce((n, g) => n + g.items.length, 0));

const shownGroups = computed<SettingGroup[]>(() => {
  const q = kw.value.trim().toLowerCase();
  if (!q) return groups.value;
  return groups.value
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.desc.toLowerCase().includes(q) ||
          it.key.toLowerCase().includes(q),
      ),
    }))
    .filter((g) => g.items.length);
});

function groupIndex(key: string) {
  return groups.value.findIndex((g) => g.key === key);
}

const isDirty = (it: SettingItem) => isChanged(it);

function dirtyIn(g: SettingGroup) {
  return g.items.filter((it) => isChanged(it)).length;
}

function step(it: SettingItem, dir: number) {
  const st = Number(it.step || 1);
  const min = Number(it.min ?? 0);
  const max = Number(it.max ?? 999999);
  const cur = Number(it.value) || 0;
  it.value = Math.min(max, Math.max(min, cur + dir * st));
}

function resetOne(it: SettingItem) {
  it.value = it.base;
  it.cleared = false;
}

function resetAll() {
  if (saving.value) return;
  for (const it of allItems.value) {
    it.value = it.base;
    it.cleared = false;
  }
  confirmOpen.value = false;
  appToast('已撤销全部未保存的系统参数改动');
}

function clearSecret(it: SettingItem) {
  it.value = '';
  it.cleared = true;
}

function undoClear(it: SettingItem) {
  it.cleared = false;
}

/** 确认弹窗里的「旧值」：secret 只能报状态，报不出明文 */
function baseText(it: SettingItem) {
  if (it.kind === 'secret') return it.masked ? '已设置' : '未设置';
  return displayValue({ ...it, value: it.base });
}

function jump(key: string) {
  activeGroup.value = key;
  if (kw.value) {
    kw.value = '';
    nextTick(() => document.getElementById(`st-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    return;
  }
  document.getElementById(`st-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res: any = await api('GET', '/system/settings', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    groups.value = buildGroups((res.data ?? {}) as Record<string, string>);
    if (!groups.value.some((g) => g.key === activeGroup.value)) activeGroup.value = groups.value[0]?.key || '';
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新系统参数失败：${e?.message || '请稍后重试'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

function askSave() {
  if (!dirtyList.value.length) return;
  // 文本项去掉首尾空格再比一次，避免「多打一个空格」也要弹确认
  for (const it of allItems.value) if (it.kind === 'text') it.value = String(it.value ?? '').trim();
  if (!dirtyList.value.length) return;
  password.value = '';
  if (!needPassword.value && dirtyList.value.length <= 3) {
    doSave();
    return;
  }
  confirmed.value = false;
  confirmOpen.value = true;
}

async function doSave() {
  if (saving.value) return;
  const items = dirtyList.value.slice();
  if (!items.length) return;
  if (needPassword.value && !password.value) {
    appToast.warn('请输入登录密码');
    return;
  }
  saving.value = true;
  try {
    const body: Record<string, string> = {};
    for (const it of items) body[it.key] = storedValue(it);
    if (needPassword.value) body.password = password.value;
    const res: any = await api('POST', '/system/settings', body);
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    savedTip.value = items.length;
    confirmOpen.value = false;
    password.value = '';
    lastSaved.value = nowText();
    localStorage.setItem('dnsmgr_settings_saved_at', lastSaved.value);
    // 重新拉一次：密钥项要回到「已设置」状态，掩码不能留在输入框里
    await load(true);
    appToast.ok(`系统参数已保存 ${items.length} 项，立即生效`);
  } catch (e: any) {
    appToast.error(`保存系统参数失败：${e?.message || '请重试'}`);
  } finally {
    saving.value = false;
  }
}

function nowText() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const TEST_PATH: Record<string, string> = {
  mail: '/system/mailtest',
  tgbot: '/system/tgbottest',
  qqbot: '/system/qqbottest',
  webhook: '/system/webhooktest',
};

/**
 * 测试发送用的是「已经存进库里」的配置。
 * 组里还有未保存的改动时先拦住——否则用户改了地址、点测试、发现收不到，
 * 会以为是地址错了，其实是改的那份还没存。
 */
async function testChannel(g: SettingGroup) {
  if (!g.test || testing.value) return;
  if (dirtyIn(g)) {
    appToast.warn(`「${g.label}」还有未保存的改动，先保存再测试发送`);
    return;
  }
  testing.value = g.test;
  try {
    const res: any = await api('POST', TEST_PATH[g.test], {});
    if (res?.code === 0) appToast.ok(`「${g.label}」测试消息已发出，请到接收端确认`);
    else appToast.error(`「${g.label}」测试发送失败：${res?.msg || '请检查配置'}`);
  } catch (e: any) {
    appToast.error(`「${g.label}」测试发送失败：${e?.message || '请稍后重试'}`);
  } finally {
    testing.value = '';
  }
}

function goAudit() {
  router.push({ path: '/v2/audit', query: { kw: '系统设置' } });
}

load();
</script>

<style scoped>
/* ---------- 布局 ---------- */
.st-layout {
  display: grid;
  grid-template-columns: 214px minmax(0, 1fr);
  gap: 22px;
  align-items: start;
}

.st-nav {
  position: sticky;
  top: 14px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px 10px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  z-index: 4;
}
.st-nav-head {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--text-4);
  padding: 2px 8px 8px;
}
.st-nav-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 9px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  text-align: left;
  position: relative;
  transition: background var(--dur-1), color var(--dur-1);
}
.st-nav-item:hover {
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text);
}
.st-nav-item.on {
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  color: var(--text);
}
.st-nav-item.on::before {
  content: '';
  position: absolute;
  left: -10px;
  top: 8px;
  bottom: 8px;
  width: 2px;
  border-radius: 2px;
  background: var(--accent);
}
.st-nav-num {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.st-nav-item.on .st-nav-num {
  color: var(--accent);
}
.st-nav-txt {
  font-size: 12.5px;
  line-height: 1.25;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.st-nav-txt em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
}
.st-nav-dot {
  margin-left: auto;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--warn);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 16%, transparent);
}
.st-nav-foot {
  margin-top: 12px;
  padding: 12px 9px 4px;
  border-top: 1px solid var(--line);
}
.st-nav-k {
  font-size: 10px;
  color: var(--text-4);
}
.st-nav-v {
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin: 1px 0 2px;
}
.st-nav-m {
  font-size: 10px;
  color: var(--text-3);
  line-height: 1.5;
  margin-bottom: 9px;
}

.st-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ---------- 搜索 ---------- */
.st-search {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 40px;
  padding: 0 10px 0 13px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}
.st-search > svg {
  width: 15px;
  height: 15px;
  stroke: var(--text-3);
  fill: none;
  stroke-width: 1.9;
  flex: 0 0 auto;
}
.st-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  outline: none;
}
.st-search input::placeholder {
  color: var(--text-4);
}
.st-search-n {
  font-size: 11px;
  color: var(--accent);
  white-space: nowrap;
}

/* ---------- 分组 ---------- */
.st-group {
  overflow: hidden;
  scroll-margin-top: 14px;
}
.st-group-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 18px 14px;
  border-bottom: 1px solid var(--line);
}
.st-group-num {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  padding-top: 3px;
  flex: 0 0 auto;
}
.st-group-txt {
  min-width: 0;
  flex: 1;
}
.st-group-txt h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.st-group-txt p {
  margin: 2px 0 0;
  font-size: 11.5px;
  color: var(--text-3);
}
.st-group-right {
  margin-left: auto;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
}
.st-test {
  white-space: nowrap;
}

/* ---------- 行 ---------- */
.st-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 274px;
  gap: 22px;
  padding: 15px 18px;
  border-top: 1px solid var(--line);
  position: relative;
  transition: background var(--dur-1);
}
.st-group-head + .st-row {
  border-top: 0;
}
.st-row:hover {
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
}
.st-row.dirty::before {
  content: '';
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 2px;
  border-radius: 2px;
  background: var(--accent);
}
.st-row.risky::before {
  background: var(--danger);
}
.st-info {
  min-width: 0;
}
.st-label {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
}
.st-chip-plain {
  background: transparent;
}
.st-dirty-tag {
  font-size: 9.5px;
  color: var(--accent);
  border: 1px dashed color-mix(in srgb, var(--accent) 40%, transparent);
  border-radius: 5px;
  padding: 0 5px;
  line-height: 16px;
}
.st-row.risky .st-dirty-tag {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 40%, transparent);
}
.st-desc {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
  max-width: 620px;
}
.st-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 6px;
  font-size: 10.5px;
  color: var(--text-4);
}
.st-meta b {
  font-weight: 500;
  color: var(--text-3);
}
.st-meta i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--text-4);
}
.st-hint {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin-top: 6px;
  font-size: 10.5px;
  line-height: 1.45;
  color: color-mix(in srgb, var(--warn) 82%, var(--text-2));
}
.st-hint svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}

/* ---------- 控件 ---------- */
.st-ctl {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  min-width: 0;
}
.st-sw {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 2px 0;
}
.st-sw .switch {
  width: 34px;
  height: 19px;
}
.st-sw .switch::after {
  width: 15px;
  height: 15px;
}
.st-sw .switch.on::after {
  transform: translateX(15px);
}
.st-sw em {
  font-style: normal;
  font-size: 11px;
  color: var(--text-3);
}
.st-seg {
  flex-wrap: wrap;
  justify-content: flex-end;
  max-width: 100%;
}
.st-stepper {
  display: inline-flex;
  align-items: center;
  height: 34px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface-2);
  overflow: hidden;
}
.st-stepper button {
  width: 30px;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--text-2);
  font-size: 15px;
  cursor: pointer;
  line-height: 1;
}
.st-stepper button:hover:not(:disabled) {
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text);
}
.st-stepper button:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.st-stepper label {
  display: flex;
  align-items: baseline;
  gap: 3px;
  padding: 0 8px;
  border-left: 1px solid var(--line);
  border-right: 1px solid var(--line);
  height: 100%;
}
.st-stepper input {
  width: 58px;
  border: 0;
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 13px;
  text-align: right;
  outline: none;
  -moz-appearance: textfield;
}
.st-stepper input::-webkit-outer-spin-button,
.st-stepper input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.st-stepper label span {
  font-size: 10.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.st-input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--text);
  font-size: 12px;
  outline: none;
  transition: border-color var(--dur-1);
}
.st-input:focus {
  border-color: color-mix(in srgb, var(--accent) 50%, transparent);
}
.st-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: flex-end;
  width: 100%;
}
.st-tags span {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  color: color-mix(in srgb, var(--accent) 80%, var(--text));
  border: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
}
.st-tags em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
}
.st-reset {
  border: 0;
  background: transparent;
  align-self: flex-start;
  color: var(--text-3);
  font-size: 10.5px;
  cursor: pointer;
  padding: 0;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.st-reset:hover {
  color: var(--text);
}

/* 参数键名：让「这一项在库里叫什么」随时可见，排查时不用翻代码 */
.st-key {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text-4);
}

/* 密钥行：输入框 + 状态 + 清除 */
.st-secret {
  display: flex;
  align-items: center;
  gap: 6px;
}
.st-secret .st-input {
  flex: 1;
  min-width: 0;
}
.st-secret-state {
  font-size: 10.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.st-secret-state.on {
  color: var(--ok);
}

/* 保存确认里的密码框 */
.cf-pwd {
  margin: 14px 0 4px;
}
.cf-pwd label {
  display: block;
  font-size: 11px;
  color: var(--text-3);
  margin-bottom: 5px;
}
.cf-pwd .st-input {
  width: 100%;
}
.cf-pwd-tip {
  display: block;
  margin-top: 5px;
  font-size: 10.5px;
  color: var(--text-4);
}

/* ---------- 提示条 ---------- */
.st-banner {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 14px;
  border-radius: 11px;
  font-size: 12px;
  line-height: 1.55;
  margin-bottom: 14px;
  border: 1px solid;
}
.st-banner svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.st-banner.ok {
  color: var(--ok);
  border-color: color-mix(in srgb, var(--ok) 26%, transparent);
  background: color-mix(in srgb, var(--ok) 7%, transparent);
}
.st-banner.ok span {
  color: var(--text-2);
}
.st-banner.ok b {
  color: var(--ok);
}
.st-banner.warn {
  color: var(--warn);
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 7%, transparent);
}
.st-banner.warn span {
  color: var(--text-2);
}
.st-banner.warn b {
  color: var(--warn);
}
.st-banner .icon-btn {
  margin-left: auto;
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
}
.st-link {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 11.5px;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.kpi-warn {
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
  background: linear-gradient(150deg, color-mix(in srgb, var(--warn) 7%, var(--surface)), var(--surface) 60%);
}
.kpi-warn .v {
  color: var(--warn);
}

/* ---------- 保存条 ---------- */
.st-savebar {
  position: sticky;
  bottom: 12px;
  z-index: 35;
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
  padding: 10px 12px 10px 16px;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(18px);
  box-shadow: 0 24px 60px -30px rgba(0, 0, 0, 0.9);
  opacity: 0;
  transform: translateY(12px);
  pointer-events: none;
  transition: opacity var(--dur-2), transform var(--dur-2) var(--ease);
}
.st-savebar.show {
  opacity: 1;
  transform: none;
  pointer-events: auto;
}
.st-sb-info {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11.5px;
  color: var(--text-2);
  flex: 0 0 auto;
}
.st-sb-info b {
  font-family: var(--font-display);
  font-size: 18px;
  color: var(--text);
}
.st-sb-info i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--text-4);
  margin: 0 3px;
  align-self: center;
}
.st-sb-info em {
  font-style: normal;
}
.st-sb-info .danger {
  color: var(--danger);
}
.st-sb-info .warn {
  color: var(--warn);
}
.st-sb-extra {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.st-save-t-short {
  display: none;
}
.st-sb-names {
  font-size: 11px;
  color: var(--text-4);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.st-savebar .btn {
  flex: 0 0 auto;
}

/* ---------- 空态 ---------- */
.st-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 60px 20px;
  border: 1px dashed var(--line-2);
  border-radius: var(--r-md);
  color: var(--text-3);
}
.st-empty svg {
  width: 26px;
  height: 26px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.5;
}
.st-empty p {
  margin: 0;
  font-size: 12.5px;
}

.st-footnote {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 4px 2px 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-4);
}
.st-footnote svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}

/* ---------- 确认弹窗 ---------- */
.cf-lead {
  font-size: 12.5px;
  color: var(--text-2);
  line-height: 1.6;
}
.cf-lead b {
  color: var(--text);
}
.cf-danger {
  color: var(--danger);
}
.cf-list {
  margin: 12px 0 14px;
  border: 1px solid var(--line);
  border-radius: 11px;
  overflow: hidden;
  max-height: 260px;
  overflow-y: auto;
}
.cf-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border-top: 1px solid var(--line);
  font-size: 12px;
}
.cf-item:first-child {
  border-top: 0;
}
.cf-item.risk {
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.cf-name {
  color: var(--text-2);
  display: flex;
  align-items: center;
  gap: 5px;
  flex: 1;
  min-width: 0;
}
.cf-name i {
  font-style: normal;
  font-size: 9px;
  padding: 0 4px;
  line-height: 15px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
}
.cf-name i.rt {
  background: color-mix(in srgb, var(--text) 8%, transparent);
  color: var(--text-3);
}
.cf-diff {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  flex: 0 0 auto;
}
.cf-diff em {
  font-style: normal;
  color: var(--text-3);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 60%, transparent);
}
.cf-diff svg {
  width: 11px;
  height: 11px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
}
.cf-diff b {
  color: var(--accent);
  font-weight: 500;
}
.cf-item.risk .cf-diff b {
  color: var(--warn);
}
.cf-check {
  display: flex;
  gap: 9px;
  align-items: flex-start;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-3);
  cursor: pointer;
}
.cbox {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  border: 1px solid var(--line-3);
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  margin-top: 1px;
  transition: background var(--dur-1), border-color var(--dur-1);
}
.cbox.on {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.cbox svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 3;
}


/* ---------- 首次加载镜像骨架 ---------- */
.st-m-kl, .st-m-kv, .st-m-kd, .st-m-nav, .st-m-search, .st-m-gnum,
.st-m-gtitle, .st-m-gnote, .st-m-label, .st-m-desc, .st-m-meta, .st-m-ctl {
  display: block;
}
.st-m-kl { width: 58px; height: 9px; }
.st-m-kv { width: 88px; height: 24px; margin-top: 4px; }
.st-m-kd { width: 74%; height: 9px; margin-top: 6px; }
.st-nav--mirror { pointer-events: none; }
.st-m-nav { width: 100%; height: 32px; border-radius: 8px; margin-bottom: 4px; }
.st-search--mirror { pointer-events: none; }
.st-m-search { width: 100%; height: 14px; border-radius: 5px; }
.st-group--mirror { pointer-events: none; }
.st-m-gnum { width: 16px; height: 10px; margin-top: 3px; flex: 0 0 auto; }
.st-m-gtitle { width: 108px; height: 14px; }
.st-m-gnote { width: 58%; height: 9px; margin-top: 7px; }
.st-row--mirror { pointer-events: none; }
.st-row--mirror:hover { background: transparent; }
.st-m-label { width: 168px; height: 12px; }
.st-m-desc { width: 82%; height: 9px; margin-top: 8px; }
.st-m-meta { width: 44%; height: 8px; margin-top: 9px; }
.st-ctl { justify-content: center; }
.st-m-ctl { width: 100%; height: 34px; border-radius: 9px; }
.st-m-ctl { max-width: 274px; }
.st-loaderr { padding: 44px 20px; }
.st-loaderr > svg { width: 26px; height: 26px; stroke: var(--text-3); fill: none; stroke-width: 1.6; }

/* ---------- 响应式 ---------- */
@media (max-width: 1180px) {
  .st-layout {
    grid-template-columns: 1fr;
    gap: 14px;
  }
  .st-nav {
    position: static;
    z-index: auto;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    padding: 8px;
    scrollbar-width: none;
  }
  .st-nav::-webkit-scrollbar {
    display: none;
  }
  .st-nav-head,
  .st-nav-foot {
    display: none;
  }
  .st-nav-item {
    flex: 0 0 auto;
    padding: 7px 11px;
    border: 1px solid transparent;
    background: color-mix(in srgb, var(--text) 4%, transparent);
  }
  .st-nav-item.on {
    border-color: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .st-nav-item.on::before {
    display: none;
  }
  .st-nav-num,
  .st-nav-dot {
    display: none;
  }
  .st-nav-txt em {
    display: none;
  }
}

@media (max-width: 780px) {
  .st-row {
    grid-template-columns: 1fr;
    gap: 11px;
    padding: 14px 15px;
  }
  .st-ctl {
    align-items: stretch;
  }
  .st-seg {
    justify-content: flex-start;
  }
  .st-tags {
    justify-content: flex-start;
  }
  .st-stepper {
    align-self: flex-start;
  }
  .st-sw {
    align-self: flex-start;
  }
  .st-row.dirty::before {
    top: 0;
    bottom: 0;
  }
  .st-group-head {
    padding: 14px 15px 12px;
  }
  .st-desc {
    font-size: 11.5px;
  }
}

@media (max-width: 600px) {
  .wide-only {
    display: none;
  }
  .st-sw {
    padding: 8px 0;
  }
  .st-savebar {
    bottom: 8px;
    gap: 8px;
    padding: 8px 8px 8px 12px;
    border-radius: 12px;
  }
  .st-sb-names,
  .st-sb-extra {
    display: none;
  }
  .st-sb-info {
    flex: 1;
    white-space: nowrap;
  }
  .st-savebar .btn {
    padding: 0 10px;
    font-size: 12px;
    height: 32px;
  }
  .st-save-t {
    display: none;
  }
  .st-save-t-short {
    display: inline;
  }
  .st-sb-undo {
    width: 32px;
    padding: 0;
    justify-content: center;
  }
  .st-sb-undo-t {
    display: none;
  }
  .st-banner {
    font-size: 11px;
    padding: 9px 11px;
  }
  .cf-item {
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }
  .cf-diff {
    width: 100%;
    justify-content: flex-end;
  }
  .st-group-txt p {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
}
</style>
