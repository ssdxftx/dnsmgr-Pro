<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / Integrations</div>
        <h1>集成与 API</h1>
        <p>
          令牌不是万能钥匙：<b style="color: var(--text)">一个用途一把、只给需要的权限、到期自动失效</b>。
          每次令牌变更写入审计，最近一次使用时间与来源 IP 由服务端记下。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" :disabled="loading" @click="load(true)">
          <RefreshOutline />刷新
        </AButton>
        <AButton variant="primary" :disabled="firstLoading || loadFailed" @click="openCreate">
          <AddOutline />新建令牌
        </AButton>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载令牌统计">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b it-m-klabel" /></div>
        <div class="v tnum"><span class="sk-b it-m-kpi" /></div>
        <div class="d"><span class="sk-b it-m-kpid" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi accent">
        <div class="l"><KeyOutline />启用中的令牌</div>
        <div class="v tnum">{{ kpi.active }}<small>/ {{ kpi.total }}</small></div>
        <div class="d">{{ kpi.disabled ? `${kpi.disabled} 把已停用` : '没有停用的令牌' }}</div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': kpi.expired > 0 }">
        <div class="l"><TimeOutline />30 天内到期</div>
        <div class="v tnum">{{ kpi.expiring }}</div>
        <div class="d">{{ kpi.expired ? `${kpi.expired} 把已过期` : '其余不会自动过期' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><FlashOutline />从未使用</div>
        <div class="v tnum">{{ kpi.neverUsed }}</div>
        <div class="d">启用中且还没有调用记录</div>
      </div>
      <div class="kpi">
        <div class="l"><SpeedometerOutline />最近使用</div>
        <div class="v tnum kpi-sm">{{ kpi.lastUsedAt ? ago(kpi.lastUsedAt, now) : '—' }}</div>
        <div class="d">{{ kpi.lastUsedAt ? `${kpi.lastUsedName}${kpi.lastUsedIp ? ' · ' + kpi.lastUsedIp : ''}` : '还没有令牌被使用过' }}</div>
      </div>
    </div>

    <div v-if="loadFailed" class="card empty-state it-loaderr">
      <WarningOutline />
      <b>令牌与审计数据加载失败</b>
      <span>没有取到令牌列表、作用域与最近变更留痕；此时新建令牌可能重复，请检查网络或服务后重试。</span>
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
    <div v-else class="it-grid">
      <div class="it-main">
        <!-- 令牌 -->
        <div class="card tk-card">
          <div class="card-head">
            <h3>令牌</h3>
            <span class="sub">属于当前账号 · 明文只在创建或轮换时出现一次</span>
            <div class="right">
              <span v-if="kpi.expiring" class="chip warn"><i class="g" />{{ kpi.expiring }} 把 30 天内到期</span>
              <button v-if="kpi.active" class="tk-all" @click="ask('revokeAll')">停用全部</button>
            </div>
          </div>

          <div v-if="firstLoading" class="tk-grid" aria-busy="true" aria-label="正在加载令牌">
            <div v-for="n in 4" :key="n" class="tk tk--mirror">
              <div class="tk-top">
                <span class="sk-b it-m-name" />
                <span class="sk-b it-m-state" />
              </div>
              <div class="tk-key">
                <span class="sk-b it-m-code" />
                <span class="sk-b it-m-exp" />
              </div>
              <div class="tk-scopes">
                <span class="sk-b it-m-scope" />
                <span class="sk-b it-m-scope sm" />
              </div>
              <div class="tk-meta">
                <span class="sk-b it-m-meta" />
                <span class="sk-b it-m-meta lg" />
              </div>
              <div class="tk-foot">
                <span class="sk-b it-m-act" />
                <span class="sk-b it-m-act" />
                <span class="sk-b it-m-act danger" />
              </div>
            </div>
          </div>
          <div v-else-if="!rows.length" class="empty-state">
            <KeyOutline />
            <b>还没有创建过令牌</b>
            <span>新建一把并选好作用域，就能用它调用 /api 或接入 MCP。</span>
          </div>
          <div v-else class="tk-grid">
            <div v-for="row in rows" :key="row.id" class="tk" :data-id="row.id" :class="stateOf(row)">
              <div class="tk-top">
                <b>{{ row.name }}</b>
                <span class="chip" :class="stateMeta(stateOf(row)).tone">
                  <i v-if="stateOf(row) !== 'disabled'" class="g" />{{ stateMeta(stateOf(row)).label }}
                </span>
              </div>

              <div class="tk-key">
                <code>{{ maskPrefix(row.key_prefix) }}</code>
                <em :class="stateOf(row)">{{ expiryText(row, now) }}</em>
              </div>

              <div class="tk-scopes">
                <span v-for="s in row.scopes" :key="s" class="chip" :class="scopeTone(s)">{{ scopeLabel(s) }}</span>
              </div>

              <div class="tk-meta">
                <span><em>创建</em>{{ shortDate(row.created_at) }}</span>
                <span>
                  <em>最近使用</em>
                  <template v-if="row.last_used_at">{{ ago(row.last_used_at, now) }}<i v-if="row.last_used_ip"> · {{ row.last_used_ip }}</i></template>
                  <template v-else>从未使用</template>
                </span>
              </div>

              <div v-if="row.ip_allowlist && row.ip_allowlist.length" class="tk-ips" :title="row.ip_allowlist.join('\n')">
                <LockClosedOutline />
                仅允许 {{ row.ip_allowlist.length }} 个来源：{{ row.ip_allowlist.slice(0, 2).join('、') }}{{ row.ip_allowlist.length > 2 ? ' 等' : '' }}
              </div>

              <div class="tk-foot">
                <button class="tk-act" @click="openEdit(row)">编辑</button>
                <button class="tk-act" @click="ask('rotate', row)">轮换</button>
                <button
                  v-if="stateOf(row) === 'expiring' || stateOf(row) === 'expired'"
                  class="tk-act"
                  @click="ask('renew', row)"
                >续期</button>
                <button v-if="stateOf(row) === 'disabled'" class="tk-act" @click="ask('enable', row)">启用</button>
                <button v-else class="tk-revoke" @click="ask('revoke', row)">停用</button>
              </div>
            </div>
          </div>

          <p class="tk-note">
            <LockClosedOutline />
            密钥只在创建或轮换时显示一次，服务端只保留前缀与哈希。忘了就只能轮换——这是设计，不是疏忽。
          </p>
        </div>

        <!-- 变更留痕 -->
        <div class="card cl-card">
          <div class="card-head">
            <h3>变更留痕</h3>
            <span class="sub">创建、修改、轮换、停用都写进审计</span>
            <div class="right">
              <router-link class="cl-more" to="/v2/audit">在审计日志里查看 →</router-link>
            </div>
          </div>

          <div class="cl-head">
            <span>时间</span>
            <span>动作</span>
            <span>令牌</span>
            <span>结果</span>
            <span>来源</span>
          </div>

          <div v-if="firstLoading" class="cl-list" aria-busy="true" aria-label="正在加载变更留痕">
            <div v-for="n in 3" :key="n" class="cl-row cl-row--mirror">
              <span class="sk-b it-m-cltime cl-time" />
              <span class="sk-b it-m-clact cl-act" />
              <span class="sk-b it-m-cltk cl-tk" />
              <span class="sk-b it-m-clres cl-res" />
              <span class="sk-b it-m-clip cl-ip" />
            </div>
          </div>
          <div v-else class="cl-list">
            <div v-for="a in audits" :key="a.id" class="cl-row" :class="{ bad: a.result !== 1 }">
              <span class="cl-time tnum">{{ shortTime(a.addtime) }}</span>
              <span class="cl-act">
                <span class="chip" :class="auditActionTone(a.action)">{{ auditActionLabel(a.action) }}</span>
              </span>
              <span class="cl-tk" :title="a.summary">{{ a.target_name || a.summary || '—' }}</span>
              <span class="cl-res">
                <span class="chip" :class="a.result === 1 ? 'ok' : 'danger'">{{ a.result === 1 ? '成功' : '失败' }}</span>
              </span>
              <span class="cl-ip">{{ a.username || '—' }} · {{ a.ip || '—' }}</span>
            </div>
          </div>

          <div v-if="!firstLoading && !audits.length" class="cl-empty">最近 7 天没有令牌变更记录</div>
        </div>
      </div>

      <aside class="it-side">
        <!-- 接入方式 -->
        <div class="card acc-card">
          <div class="card-head">
            <h3>接入方式</h3>
            <div class="right">
              <div class="seg">
                <button :class="{ on: tab === 'curl' }" @click="tab = 'curl'">cURL</button>
                <button :class="{ on: tab === 'mcp' }" @click="tab = 'mcp'">MCP</button>
              </div>
            </div>
          </div>
          <div class="card-body">
            <div class="acc-url">
              <span class="acc-k">Endpoint</span>
              <code>{{ endpoint }}</code>
              <button class="acc-copy" title="复制地址" @click="copy(endpoint, '接口地址')"><CopyOutline /></button>
            </div>
            <div class="acc-code">
              <button class="acc-copy code" title="复制片段" @click="copy(activeSnippet, tab === 'mcp' ? 'MCP 配置' : 'cURL')">
                <CopyOutline />
              </button>
              <pre>{{ activeSnippet }}</pre>
            </div>
            <p class="acc-note">
              {{ tab === 'mcp'
                ? 'MCP 端点与 API 共用同一批令牌：Header 里放 X-API-Key，作用域按工具访问的路由校验。'
                : '所有请求带 X-API-Key。写操作建议先 GET 一次确认当前值，避免覆盖别人的改动。' }}
            </p>
          </div>
        </div>

        <!-- 旧版 API Key -->
        <div class="card lg-card">
          <div class="card-head">
            <h3>旧版 API Key</h3>
            <span class="sub">用户表里的单个 apikey 字段</span>
          </div>
          <div class="card-body lg-body">
            <template v-if="firstLoading">
              <div class="lg-row">
                <span class="sk-b it-m-lgkey" />
                <span class="sk-b it-m-lgchip" />
              </div>
              <span class="sk-b it-m-lgline" />
              <span class="sk-b it-m-lgbtn" />
            </template>
            <template v-else-if="legacy && legacy.prefix">
              <div class="lg-row">
                <code>{{ maskPrefix(legacy.prefix) }}</code>
                <span class="chip" :class="legacy.enabled ? 'ok' : 'neutral'">
                  <i v-if="legacy.enabled" class="g" />{{ legacy.enabled ? '已启用' : '未启用' }}
                </span>
              </div>
              <p class="lg-note">
                旧版密钥不设过期时间、不受作用域限制，只用于兼容老脚本与旧版 MCP 协议。
              </p>
              <AButton size="sm" @click="ask('disableLegacy')">停用旧版 Key</AButton>
            </template>
            <div v-else class="lg-empty">当前账号没有旧版 API Key</div>
          </div>
        </div>

        <!-- 作用域 -->
        <div class="card sc-card">
          <div class="card-head">
            <h3>作用域</h3>
            <span class="sub">{{ scopeModules.length }} 个模块</span>
          </div>
          <div v-if="firstLoading" class="card-body sc-body" aria-busy="true" aria-label="正在加载作用域说明">
            <div v-for="n in 4" :key="n" class="sc-row sc-row--mirror">
              <span class="sk-b it-m-scchip" />
              <div class="sc-txt">
                <span class="sk-b it-m-sccode" />
                <span class="sk-b it-m-scdesc" />
              </div>
            </div>
          </div>
          <div v-else class="card-body sc-body">
            <p class="sc-lead">
              每个模块可配 <code>:read</code> / <code>:write</code> / <code>:*</code>；全局可用
              <code>read</code>、<code>write</code> 或 <code>*</code>。
            </p>
            <div v-for="m in scopeModules" :key="m.key" class="sc-row">
              <span class="chip info">{{ m.label }}</span>
              <div class="sc-txt">
                <code>{{ m.key }}</code>
                <em>{{ m.desc }}</em>
              </div>
            </div>
          </div>
        </div>

        <!-- 操作限制 -->
        <div class="card rl-card">
          <div class="card-head"><h3>操作限制</h3><span class="sub">后端固定规则</span></div>
          <div class="card-body rl-body">
            <div class="rl-rows">
              <div class="rl-row"><span>创建令牌</span><b>每小时最多 {{ CREATE_LIMIT_PER_HOUR }} 把</b></div>
              <div class="rl-row"><span>敏感操作</span><b>需再次输入登录密码</b></div>
              <div class="rl-row"><span>密码确认</span><b>15 分钟最多 10 次</b></div>
            </div>
            <p class="rl-note">创建、修改、轮换、停用、续期都要密码确认；连续操作太多会被频控拦下，等一会儿再试。</p>
          </div>
        </div>
      </aside>
    </div>

    <!-- 新建 / 编辑令牌 -->
    <AppModal
      v-if="formOpen"
      :title="editing ? '编辑令牌' : '新建令牌'"
      :subtitle="editing ? `修改「${editing.name}」的权限范围与有效期` : '选它能做什么，比给它一个名字更重要'"
      :icon="KeyOutline"
      size="lg"
      :busy="formBusy"
      @close="formOpen = false"
    >
      <div class="cf">
        <label class="fld">
          <span>名称</span>
          <input v-model="form.name" placeholder="例如：CI 部署流水线" maxlength="64" />
        </label>

        <div class="fld">
          <span>作用域</span>
          <div class="seg big sc-preset">
            <button :class="{ on: draft.mode === 'readAll' }" @click="draft.mode = 'readAll'">全部只读</button>
            <button :class="{ on: draft.mode === 'writeAll' }" @click="draft.mode = 'writeAll'">全部读写</button>
            <button :class="{ on: draft.mode === 'custom' }" @click="draft.mode = 'custom'">按模块选择</button>
            <button :class="{ on: draft.mode === 'all' }" @click="draft.mode = 'all'">全权限 *</button>
          </div>

          <div v-if="draft.mode === 'all'" class="sc-global warn">
            <WarningOutline />全权限等同账号本身：可读写所有模块，包括令牌与系统参数。只在确有需要时使用。
          </div>
          <div v-else-if="draft.mode === 'readAll'" class="sc-global">
            <LockClosedOutline />所有模块只读：可以查看与导出，不能修改任何内容。
          </div>
          <div v-else-if="draft.mode === 'writeAll'" class="sc-global warn">
            <WarningOutline />所有模块读写：包含停止令牌、修改系统参数等敏感操作。
          </div>

          <div v-if="draft.mode === 'custom'" class="sc-mods">
            <div v-for="m in MODULES" :key="m.key" class="sc-mod" :data-key="m.key" :class="{ on: pickOn(m.key) }">
              <div class="sc-mod-name">
                <b>{{ m.label }}</b>
                <code>{{ m.key }}</code>
              </div>
              <button class="sc-bit" :class="{ on: draft.picks[m.key].read }" @click="togglePick(m.key, 'read')">读</button>
              <button class="sc-bit write" :class="{ on: draft.picks[m.key].write }" @click="togglePick(m.key, 'write')">写</button>
            </div>
          </div>
          <p class="fld-hint">
            {{ draftSummary(draft) }}<span v-if="draft.mode === 'all'" class="warn"> · 提交值为 *</span>
          </p>
        </div>

        <div class="fld">
          <span>有效期</span>
          <div class="seg big">
            <button v-for="d in DAY_OPTIONS" :key="d.value" :class="{ on: form.expires === datePlusDays(d.value) }" @click="form.expires = d.value ? datePlusDays(d.value) : ''">
              {{ d.label }}
            </button>
          </div>
          <input v-model="form.expires" type="date" class="fld-date" aria-label="到期日期" />
          <p class="fld-hint">{{ form.expires ? `到期时间 ${form.expires} 23:59:59，过期后自动失效` : '留空表示永不过期' }}</p>
        </div>

        <label class="fld">
          <span>IP 白名单（可选，一行一个，支持 CIDR）</span>
          <textarea v-model="form.ips" rows="2" placeholder="203.0.113.0/24" spellcheck="false" />
          <p class="fld-hint">留空表示不限制来源，适合本地 MCP 客户端。</p>
        </label>

        <label class="fld">
          <span>登录密码（确认是你本人在操作）</span>
          <input v-model="form.password" type="password" autocomplete="current-password" placeholder="再次输入登录密码" />
        </label>

        <div v-if="formErr" class="fld-err">{{ formErr }}</div>
      </div>

      <template #foot>
        <span class="cf-note">令牌变更会写入审计</span>
        <span style="flex: 1" />
        <AButton :disabled="formBusy" @click="formOpen = false">取消</AButton>
        <AButton variant="primary" :loading="formBusy" :disabled="formBusy" @click="saveForm">
          {{ editing ? '保存修改' : '创建令牌' }}
        </AButton>
      </template>
    </AppModal>

    <!-- 操作确认（带密码） -->
    <AppModal
      v-if="act"
      :title="actMeta.title"
      :subtitle="actMeta.subtitle"
      :icon="actMeta.danger ? WarningOutline : KeyOutline"
      :tone="actMeta.danger ? 'danger' : 'accent'"
      size="sm"
      @close="act = null"
      :busy="actBusy">
      <p class="act-msg">{{ actMeta.message }}</p>
      <label class="fld act-pw">
        <span>登录密码</span>
        <input
          v-model="actPw"
          type="password"
          autocomplete="current-password"
          placeholder="再次输入登录密码以确认"
          @keyup.enter="runAct"
        />
      </label>
      <div v-if="actErr" class="fld-err">{{ actErr }}</div>
      <template #foot>
        <span style="flex: 1" />
        <AButton :disabled="actBusy" @click="act = null">取消</AButton>
        <AButton
          :variant="actMeta.danger ? 'danger' : 'primary'"
          :loading="actBusy"
          :disabled="actBusy"
          @click="runAct"
        >
          {{ actMeta.confirmText }}
        </AButton>
      </template>
    </AppModal>

    <!-- 一次性密钥 -->
    <AppModal
      v-if="secret"
      title="请保存这串密钥"
      subtitle="只显示这一次，关闭后无法再次查看"
      :icon="KeyOutline"
      :mask-closable="false"
      @close="clearSecret"
    >
      <div class="sec-box">
        <code>{{ secret }}</code>
        <button class="sec-copy" @click="copy(secret, '密钥')"><CopyOutline />复制</button>
      </div>
      <div class="sec-warn"><WarningOutline />服务端只保存前缀与哈希。丢了只能轮换，旧密钥会立即失效。</div>
      <div class="sec-meta">
        <span>名称 <b>{{ secretName }}</b></span>
        <span>作用域 <b>{{ secretMeta.scopes.length }} 项</b></span>
        <span>{{ secretMeta.expires ? `到期 ${secretMeta.expires}` : '永不过期' }}</span>
      </div>
      <template #foot>
        <span style="flex: 1" />
        <AButton variant="primary" @click="clearSecret">我已保存</AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  AddOutline,
  CopyOutline,
  FlashOutline,
  KeyOutline,
  LockClosedOutline,
  RefreshOutline,
  SpeedometerOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  CREATE_LIMIT_PER_HOUR,
  MODULES,
  ago,
  auditActionLabel,
  auditActionTone,
  dateInput,
  datePlusDays,
  draftFromScopes,
  draftSummary,
  emptyDraft,
  expiryText,
  joinIps,
  keyState,
  kpiOf,
  maskPrefix,
  parseTime,
  scopeLabel,
  scopeTone,
  scopesFromDraft,
  shortDate,
  shortTime,
  splitIps,
  stateMeta,
  type ApiKeyRow,
  type KeyState,
  type LegacyKey,
  type ScopeDraft,
  type ScopeModule,
} from '../integrations';

const DAY_OPTIONS = [
  { label: '30 天', value: 30 },
  { label: '90 天', value: 90 },
  { label: '1 年', value: 365 },
  { label: '永久', value: 0 },
];

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const rows = ref<ApiKeyRow[]>([]);
const audits = ref<any[]>([]);
const legacy = ref<LegacyKey | null>(null);
const serverModules = ref<string[]>([]);
const now = ref(Date.now());
const tab = ref<'curl' | 'mcp'>('curl');
let clock: number | undefined;

const kpi = computed(() => kpiOf(rows.value, now.value));
const scopeModules = computed<ScopeModule[]>(() => {
  const known = MODULES.filter((m) => !serverModules.value.length || serverModules.value.includes(m.key));
  const extra = serverModules.value
    .filter((k) => !MODULES.some((m) => m.key === k))
    .map((k) => ({ key: k, label: k, desc: '后端已登记、前端尚未补充说明' }));
  return [...known, ...extra];
});

const stateOf = (row: ApiKeyRow): KeyState => keyState(row, now.value);
const pickOn = (key: string) => {
  const p = draft.value.picks[key];
  return !!p && (p.read || p.write);
};

const origin = typeof location !== 'undefined' ? location.origin : '';
const endpoint = `${origin}/api`;
const activeSnippet = computed(() => {
  if (tab.value === 'mcp') {
    return `{
  "mcpServers": {
    "dnsmgr": {
      "url": "${origin}/mcp",
      "headers": { "X-API-Key": "<YOUR_TOKEN>" }
    }
  }
}`;
  }
  return `curl -s ${endpoint}/domains \\
  -H "X-API-Key: $DNSMGR_TOKEN" \\
  -H "Accept: application/json"`;
});

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  now.value = Date.now();
  if (!loadedOnce.value) loadError.value = false;
  try {
    const [keysRes, scopeRes, auditRes] = await Promise.all([
      api<any>('GET', '/api-keys', undefined, { force }),
      api<any>('GET', '/api-keys/scopes', undefined, { cache: 300000, force }),
      api<any>('GET', '/audit/logs', { module: 'apikeys', limit: 12 }, { cache: false, force }),
    ]);
    if (keysRes?.code !== 0 && keysRes?.code !== undefined) throw new Error(keysRes?.msg || '令牌列表加载失败');
    if (scopeRes?.code !== 0 && scopeRes?.code !== undefined) throw new Error(scopeRes?.msg || '作用域加载失败');
    if (auditRes?.code !== 0 && auditRes?.code !== undefined) throw new Error(auditRes?.msg || '变更留痕加载失败');
    if (keysRes?.data) {
      rows.value = (keysRes.data.list || []) as ApiKeyRow[];
      legacy.value = keysRes.data.legacy || { enabled: false, prefix: '' };
    }
    if (scopeRes.data?.modules && Array.isArray(scopeRes.data.modules)) {
      serverModules.value = scopeRes.data.modules.map(String);
    }
    audits.value = Array.isArray(auditRes?.data?.list) ? auditRes.data.list : [];
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新令牌与审计失败：${e?.message || '请稍后重试'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

async function copy(text: string, what = '内容') {
  try {
    await navigator.clipboard.writeText(text);
    appToast.ok(`${what}已复制`);
  } catch {
    appToast.error(`复制${what}失败：浏览器不允许写剪贴板，请手动选中`);
  }
}

/* ---------------- 新建 / 编辑 ---------------- */
const formOpen = ref(false);
const editing = ref<ApiKeyRow | null>(null);
const formBusy = ref(false);
const formErr = ref('');
const draft = ref<ScopeDraft>(emptyDraft());
const form = reactive({ name: '', expires: '', ips: '', password: '' });

function openCreate() {
  editing.value = null;
  form.name = '';
  form.expires = datePlusDays(90);
  form.ips = '';
  form.password = '';
  formErr.value = '';
  const d = emptyDraft();
  d.picks.dns.read = true;
  draft.value = d;
  formOpen.value = true;
}

function openEdit(row: ApiKeyRow) {
  editing.value = row;
  form.name = row.name || '';
  form.expires = dateInput(row.expires_at);
  form.ips = joinIps(row.ip_allowlist);
  form.password = '';
  formErr.value = '';
  draft.value = draftFromScopes(row.scopes || []);
  formOpen.value = true;
}

/** 从预设切到「按模块选择」时，把预设展开成勾选状态，避免看起来像被清空 */
function enterCustom() {
  if (draft.value.mode === 'custom') return;
  const mode = draft.value.mode;
  const picks: Record<string, { read: boolean; write: boolean }> = {};
  for (const m of MODULES) {
    picks[m.key] = {
      read: mode === 'all' || mode === 'readAll',
      write: mode === 'all' || mode === 'writeAll',
    };
  }
  draft.value = { mode: 'custom', picks };
}

function togglePick(key: string, kind: 'read' | 'write') {
  enterCustom();
  const p = draft.value.picks[key];
  if (!p) return;
  p[kind] = !p[kind];
}

async function saveForm() {
  if (formBusy.value) return;
  const name = form.name.trim();
  if (!name) {
    formErr.value = '先给令牌起个名字';
    return;
  }
  const scopes = scopesFromDraft(draft.value);
  if (!scopes.length) {
    formErr.value = '至少选择一个权限范围';
    return;
  }
  if (!form.password) {
    formErr.value = '请输入登录密码以确认此操作';
    return;
  }
  formBusy.value = true;
  formErr.value = '';
  const wasEdit = !!editing.value;
  try {
    const body: any = {
      name,
      scopes,
      ip_allowlist: splitIps(form.ips),
      expires_at: form.expires || null,
      password: form.password,
    };
    const res: any = wasEdit
      ? await api('PATCH', `/api-keys/${editing.value!.id}`, body)
      : await api('POST', '/api-keys', body);
    if (res?.code !== 0) {
      formErr.value = res?.msg || '保存失败';
      appToast.error(`${wasEdit ? '保存' : '创建'}令牌「${name}」失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    formOpen.value = false;
    form.password = '';
    if (!wasEdit && res.data?.key) {
      secret.value = String(res.data.key);
      secretName.value = name;
      secretMeta.value = { scopes, expires: form.expires || '' };
      appToast.ok(`令牌「${name}」已创建，请保存这串一次性密钥`);
    } else {
      appToast.ok(`令牌「${name}」已保存`);
    }
    await load(true);
  } catch (e: any) {
    formErr.value = String(e?.message || '保存失败');
    appToast.error(`${wasEdit ? '保存' : '创建'}令牌「${name}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    formBusy.value = false;
  }
}

/* ---------------- 确认操作 ---------------- */
type ActKind = 'revoke' | 'enable' | 'rotate' | 'renew' | 'disableLegacy' | 'revokeAll';
const act = ref<{ kind: ActKind; row?: ApiKeyRow } | null>(null);
const actPw = ref('');
const actErr = ref('');
const actBusy = ref(false);

function renewDate(row: ApiKeyRow, nowMs = Date.now()): string {
  const ts = parseTime(row.expires_at);
  const base = ts > nowMs ? new Date(ts) : new Date(nowMs);
  return datePlusDays(90, base);
}

function ask(kind: ActKind, row?: ApiKeyRow) {
  act.value = { kind, row };
  actPw.value = '';
  actErr.value = '';
}

const actMeta = computed(() => {
  const a = act.value;
  if (!a) return { title: '', subtitle: '', message: '', confirmText: '确认', danger: false };
  const name = a.row?.name || '';
  if (a.kind === 'revoke') {
    return {
      title: '停用令牌',
      subtitle: name,
      message: `「${name}」停用后立即失效，正在使用它的调用会返回认证失败。需要时可以在列表里重新启用。`,
      confirmText: '停用',
      danger: true,
    };
  }
  if (a.kind === 'enable') {
    return {
      title: '启用令牌',
      subtitle: name,
      message: `重新启用「${name}」。如果它已经过期，启用后还需要续期才能调用。`,
      confirmText: '启用',
      danger: false,
    };
  }
  if (a.kind === 'rotate') {
    return {
      title: '轮换密钥',
      subtitle: name,
      message: `「${name}」会生成新密钥并立即替换旧密钥，旧密钥随即失效；令牌同时被设为启用。`,
      confirmText: '轮换并生成新密钥',
      danger: true,
    };
  }
  if (a.kind === 'renew') {
    const target = a.row ? renewDate(a.row) : '';
    return {
      title: '续期 90 天',
      subtitle: name,
      message: a.row?.expires_at
        ? `「${name}」原到期时间未过则顺延，已过期则从今天起算，新到期日期为 ${target} 23:59:59。`
        : `「${name}」将设为 ${target} 23:59:59 到期。`,
      confirmText: '续期',
      danger: false,
    };
  }
  if (a.kind === 'revokeAll') {
    return {
      title: '停用全部令牌',
      subtitle: '当前账号',
      message: `当前账号下所有启用中的 API 令牌与旧版 API Key 都会立即失效，正在使用它们的调用会全部失败。`,
      confirmText: '全部停用',
      danger: true,
    };
  }
  return {
    title: '停用旧版 API Key',
    subtitle: legacy.value?.prefix || '',
    message: '停用后旧版 apikey 字段会被清空，仍在使用旧版密钥的老脚本或旧版 MCP 协议会立即认证失败。',
    confirmText: '停用旧版 Key',
    danger: true,
  };
});

async function runAct() {
  const a = act.value;
  if (!a || actBusy.value) return;
  if (!actPw.value) {
    actErr.value = '请输入登录密码以确认此操作';
    return;
  }
  actBusy.value = true;
  actErr.value = '';
  const pw = actPw.value;
  const id = a.row?.id || 0;
  const name = a.row?.name || '';
  const actTitle = actMeta.value.title;
  try {
    let res: any;
    if (a.kind === 'revoke') res = await api('DELETE', `/api-keys/${id}`, { password: pw });
    else if (a.kind === 'enable') res = await api('PATCH', `/api-keys/${id}`, { active: 1, password: pw });
    else if (a.kind === 'rotate') {
      res = await api('POST', `/api-keys/${id}/rotate`, { password: pw });
      if (res?.code === 0 && res.data?.key) {
        secret.value = String(res.data.key);
        secretName.value = name;
        secretMeta.value = { scopes: a.row?.scopes || [], expires: dateInput(a.row?.expires_at || null) };
      }
    } else if (a.kind === 'renew') {
      res = await api('PATCH', `/api-keys/${id}`, { expires_at: renewDate(a.row!), password: pw });
    } else if (a.kind === 'disableLegacy') res = await api('DELETE', '/api-keys/legacy', { password: pw });
    else if (a.kind === 'revokeAll') res = await api('POST', '/api-keys/revoke-all', { password: pw });
    if (res?.code !== 0) {
      actErr.value = res?.msg || '操作失败';
      appToast.error(`${actTitle}${name ? `「${name}」` : ''}失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    act.value = null;
    actPw.value = '';
    const done =
      a.kind === 'revoke' ? `「${name}」已停用`
        : a.kind === 'enable' ? `「${name}」已启用`
          : a.kind === 'rotate' ? `「${name}」已轮换，请保存新密钥`
            : a.kind === 'renew' ? `「${name}」已续期 90 天`
              : a.kind === 'revokeAll' ? `已停用 ${res.data?.count ?? ''} 把令牌及旧版 Key`
                : '旧版 API Key 已停用';
    await load(true);
    appToast.ok(done);
  } catch (e: any) {
    actErr.value = String(e?.message || '操作失败');
    appToast.error(`${actTitle}${name ? `「${name}」` : ''}失败：${e?.message || '请稍后重试'}`);
  } finally {
    actBusy.value = false;
  }
}

/* ---------------- 一次性密钥 ---------------- */
const secret = ref('');
const secretName = ref('');
const secretMeta = ref<{ scopes: string[]; expires: string }>({ scopes: [], expires: '' });

function clearSecret() {
  secret.value = '';
}

onMounted(() => {
  load();
  clock = window.setInterval(() => (now.value = Date.now()), 60000);
});
onBeforeUnmount(() => {
  window.clearInterval(clock);
});
</script>

<style scoped>
.it-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 16px;
  align-items: start;
}
.it-main {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.it-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.kpi-sm {
  font-size: 22px !important;
}

/* ---------------- 令牌卡 ---------------- */
.tk-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
  gap: 10px;
  padding: 16px 18px 14px;
}
.tk {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 12px 13px 11px 15px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
  min-width: 0;
  overflow: hidden;
}
.tk::before {
  content: '';
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 2px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 10%, transparent);
}
.tk.active::before {
  background: var(--ok);
}
.tk.expiring::before {
  background: var(--warn);
}
.tk.expired::before {
  background: var(--danger);
}
.tk.disabled {
  opacity: 0.7;
  background: color-mix(in srgb, var(--surface-2) 34%, transparent);
}

.tk-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.tk-top b {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.tk-top .chip {
  flex: 0 0 auto;
  margin-left: auto;
  height: 19px;
  font-size: 10px;
  padding: 0 6px;
}

.tk-key {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.tk-key code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-2);
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-key em {
  margin-left: auto;
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  flex: 0 0 auto;
}
.tk-key em.expiring {
  color: var(--warn);
}
.tk-key em.expired {
  color: var(--danger);
}

.tk-scopes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-height: 21px;
}
.tk-scopes .chip {
  height: 19px;
  font-size: 9.5px;
  padding: 0 6px;
}

.tk-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 3px;
  font-size: 10px;
  color: var(--text-3);
  min-width: 0;
}
.tk-meta span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-meta em {
  font-style: normal;
  color: var(--text-4);
  margin-right: 6px;
}
.tk-meta i {
  font-style: normal;
  font-family: var(--font-mono);
  color: var(--text-4);
}

.tk-ips {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 7px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--info) 8%, transparent);
  color: var(--text-3);
  font-size: 9.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-ips :deep(svg) {
  width: 10px;
  height: 10px;
  flex: 0 0 10px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}

.tk-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  padding-top: 8px;
  border-top: 1px solid color-mix(in srgb, var(--line) 40%, transparent);
}
.tk-act,
.tk-revoke {
  height: 22px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-2);
  font-size: 10px;
  cursor: pointer;
  flex: 0 0 auto;
}
.tk-revoke {
  margin-left: auto;
}
.tk-act:hover {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}
.tk-revoke:hover {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 36%, transparent);
}

.tk-all {
  height: 24px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-3);
  font-size: 10px;
  cursor: pointer;
}
.tk-all:hover {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 36%, transparent);
}

.tk-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 0;
  padding: 11px 18px 15px;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
  border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.tk-note :deep(svg) {
  width: 12px;
  height: 12px;
  flex: 0 0 12px;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}

/* ---------------- 变更留痕 ---------------- */
.cl-head,
.cl-row {
  display: grid;
  grid-template-columns: 84px 88px minmax(0, 1fr) 62px 128px;
  align-items: center;
  gap: 10px;
  padding: 0 18px;
}
.cl-head {
  height: 28px;
  margin-top: 12px;
  font-size: 9.5px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-4);
  font-family: var(--font-mono);
  border-bottom: 1px solid color-mix(in srgb, var(--line) 62%, transparent);
}
.cl-list {
  padding: 2px 0 8px;
}
.cl-row {
  height: 36px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 38%, transparent);
}
.cl-row:last-child {
  border-bottom: 0;
}
.cl-row.bad {
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 7%, transparent), transparent 46%);
}
.cl-time {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
}
.cl-tk {
  font-size: 10.5px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cl-act .chip,
.cl-res .chip {
  height: 18px;
  font-size: 9px;
  padding: 0 5px;
}
.cl-ip {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cl-empty {
  padding: 34px 18px;
  text-align: center;
  font-size: 12px;
  color: var(--text-4);
}
.cl-more {
  font-size: 10.5px;
  color: var(--text-3);
  text-decoration: none;
  white-space: nowrap;
}
.cl-more:hover {
  color: var(--accent);
}

/* ---------------- 右栏 ---------------- */
.acc-url {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.acc-k {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
  flex: 0 0 auto;
}
.acc-url code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.acc-copy {
  flex: 0 0 auto;
  margin-left: auto;
  width: 22px;
  height: 22px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-3);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.acc-copy:hover {
  color: var(--text);
}
.acc-copy :deep(svg) {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.acc-code {
  position: relative;
  margin-top: 8px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 4%, var(--surface-2));
  max-height: 208px;
  overflow: auto;
}
.acc-code pre {
  margin: 0;
  padding: 10px 12px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  line-height: 1.65;
  color: var(--text-2);
  white-space: pre;
  overflow-x: auto;
}
.acc-copy.code {
  position: absolute;
  right: 6px;
  top: 6px;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
}
.acc-note {
  margin: 9px 0 0;
  font-size: 10px;
  line-height: 1.65;
  color: var(--text-4);
}

.lg-body {
  padding-top: 13px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
}
.lg-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.lg-row code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lg-row .chip {
  margin-left: auto;
  flex: 0 0 auto;
  height: 19px;
  font-size: 9.5px;
}
.lg-note {
  margin: 0;
  font-size: 10px;
  line-height: 1.65;
  color: var(--text-4);
}
.lg-empty {
  font-size: 11px;
  color: var(--text-4);
  padding: 4px 0;
}

.sc-body {
  padding-top: 10px;
}
.sc-lead {
  margin: 0 0 8px;
  font-size: 10px;
  line-height: 1.65;
  color: var(--text-4);
}
.sc-lead code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
}
.sc-row {
  display: flex;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
}
.sc-row:last-child {
  border-bottom: 0;
}
.sc-row .chip {
  flex: 0 0 auto;
  height: 19px;
  font-size: 9.5px;
  align-self: flex-start;
}
.sc-txt {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sc-txt code {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}
.sc-txt em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-3);
  line-height: 1.45;
}

.rl-body {
  padding-top: 8px;
}
.rl-rows {
  margin-top: 2px;
}
.rl-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
  font-size: 10.5px;
  color: var(--text-3);
}
.rl-row:last-child {
  border-bottom: 0;
}
.rl-row b {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  color: var(--text-2);
  text-align: right;
}
.rl-note {
  margin: 8px 0 0;
  font-size: 10px;
  line-height: 1.65;
  color: var(--text-4);
}

/* ---------------- 表单 ---------------- */
.cf {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.fld {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.fld > span {
  font-size: 10.5px;
  color: var(--text-4);
}
.fld input,
.fld textarea {
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--text);
  font-size: 12px;
  padding: 8px 10px;
  outline: none;
  resize: vertical;
  font-family: var(--font-mono);
}
.fld input:focus,
.fld textarea:focus {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}
.fld .fld-date {
  max-width: 180px;
  font-size: 11.5px;
}
.fld-hint {
  margin: 1px 0 0;
  font-size: 10px;
  color: var(--text-4);
}
.fld-hint .warn {
  color: var(--warn);
}
.fld-err {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--danger) 32%, transparent);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  font-size: 11px;
  line-height: 1.55;
  color: var(--danger);
}
.seg.big button {
  height: 28px;
  padding: 0 10px;
  font-size: 11px;
}
.sc-preset {
  flex-wrap: wrap;
}
.sc-global {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--info) 7%, transparent);
  color: var(--text-3);
  font-size: 10.5px;
  line-height: 1.55;
}
.sc-global.warn {
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  color: var(--text-2);
}
.sc-global :deep(svg) {
  width: 12px;
  height: 12px;
  flex: 0 0 12px;
  margin-top: 2px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.sc-mods {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
.sc-mod {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
  min-width: 0;
}
.sc-mod.on {
  border-color: color-mix(in srgb, var(--accent) 34%, transparent);
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}
.sc-mod-name {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1 1 auto;
  line-height: 1.3;
}
.sc-mod-name b {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sc-mod-name code {
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sc-bit {
  flex: 0 0 auto;
  width: 24px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-4);
  font-size: 9.5px;
  cursor: pointer;
}
.sc-bit.on {
  border-color: color-mix(in srgb, var(--info) 45%, transparent);
  background: color-mix(in srgb, var(--info) 14%, transparent);
  color: var(--info);
}
.sc-bit.write.on {
  border-color: color-mix(in srgb, var(--warn) 45%, transparent);
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.cf-note {
  font-size: 10.5px;
  color: var(--text-4);
}

/* ---------------- 确认弹窗 ---------------- */
.act-msg {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.75;
  color: var(--text-2);
}
.act-pw {
  margin-bottom: 10px;
}

/* ---------------- 一次性密钥 ---------------- */
.sec-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px dashed color-mix(in srgb, var(--accent) 42%, transparent);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.sec-box code {
  font-family: var(--font-mono);
  font-size: 12.5px;
  color: var(--text);
  word-break: break-all;
  line-height: 1.5;
}
.sec-copy {
  margin-left: auto;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--accent) 34%, transparent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
  font-size: 11px;
  cursor: pointer;
}
.sec-copy :deep(svg) {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.sec-warn {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 11px;
  color: var(--warn);
}
.sec-warn :deep(svg) {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.sec-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: 10.5px;
  color: var(--text-4);
}
.sec-meta b {
  color: var(--text-2);
  font-weight: 500;
}

/* ---------------- 首屏镜像骨架 / 错误态 ---------------- */
.it-m-klabel { display: inline-block; width: 56px; height: 10px; border-radius: 5px; }
.it-m-kpi { display: inline-block; width: 52px; height: 21px; border-radius: 6px; vertical-align: middle; }
.it-m-kpid { display: inline-block; width: 76%; height: 9px; border-radius: 5px; margin-top: 3px; }
.tk--mirror { cursor: default; }
.tk--mirror::before { background: var(--line-2); }
.it-m-name { width: 42%; height: 13px; border-radius: 5px; }
.it-m-state { width: 54px; height: 19px; border-radius: 5px; margin-left: auto; flex: 0 0 auto; }
.it-m-code { width: 44%; height: 12px; border-radius: 4px; }
.it-m-exp { width: 24%; height: 9px; border-radius: 4px; margin-left: auto; }
.it-m-scope { width: 60px; height: 18px; border-radius: 5px; }
.it-m-scope.sm { width: 44px; }
.it-m-meta { width: 38%; height: 9px; border-radius: 4px; }
.it-m-meta.lg { width: 52%; }
.it-m-act { width: 42px; height: 22px; border-radius: 6px; }
.it-m-act.danger { width: 50px; margin-left: auto; }
.cl-row--mirror { cursor: default; }
.it-m-cltime { width: 64px; height: 10px; border-radius: 4px; }
.it-m-clact { width: 44px; height: 16px; border-radius: 5px; }
.it-m-cltk { width: 68%; height: 10px; border-radius: 4px; }
.it-m-clres { width: 36px; height: 16px; border-radius: 5px; }
.it-m-clip { width: 82px; height: 10px; border-radius: 4px; }
.lg-body .it-m-lgkey { width: 46%; height: 12px; border-radius: 4px; }
.lg-body .it-m-lgchip { width: 52px; height: 18px; border-radius: 5px; margin-left: auto; flex: 0 0 auto; }
.it-m-lgline { display: block; width: 88%; height: 9px; border-radius: 4px; margin-top: 9px; }
.it-m-lgbtn { display: block; width: 110px; height: 30px; border-radius: 8px; margin-top: 11px; }
.sc-row--mirror { cursor: default; }
.it-m-scchip { width: 54px; height: 18px; border-radius: 5px; flex: 0 0 auto; }
.it-m-sccode { display: block; width: 30%; height: 10px; border-radius: 4px; }
.it-m-scdesc { display: block; width: 78%; height: 9px; border-radius: 4px; margin-top: 5px; }
.it-loaderr { border-radius: var(--r-lg); padding: 46px 20px; }
.it-loaderr > svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.it-loaderr b { font-size: 13.5px; color: var(--text); }
.it-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 460px; }

/* ---------------- 响应式 ---------------- */
@media (max-width: 1240px) {
  .it-grid {
    grid-template-columns: minmax(0, 1fr) 300px;
  }
  .tk-grid {
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  }
}

@media (max-width: 1080px) {
  .it-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .it-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .acc-card {
    grid-column: 1 / -1;
  }
}

@media (max-width: 860px) {
  .cl-head {
    display: none;
  }
  .cl-row {
    grid-template-columns: 84px minmax(0, 1fr) auto;
    grid-template-areas:
      'time tk st2'
      'time act st';
    gap: 4px 8px;
    height: auto;
    padding: 9px 14px;
  }
  .cl-time {
    grid-area: time;
    align-self: start;
  }
  .cl-tk {
    grid-area: tk;
  }
  .cl-act {
    grid-area: act;
    justify-self: start;
  }
  .cl-res {
    grid-area: st;
    justify-self: end;
  }
  .cl-ip {
    grid-area: st2;
    justify-self: end;
  }
}

@media (max-width: 700px) {
  .view.is-active {
    padding-bottom: 84px;
  }
  .tk-grid {
    grid-template-columns: 1fr;
    padding: 14px 14px 12px;
  }
  .it-side {
    grid-template-columns: 1fr;
  }
  .acc-card {
    grid-column: auto;
  }
  .cl-card .card-head {
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .cl-card .card-head .right {
    margin-left: 0;
    width: 100%;
  }
  .sc-mods {
    grid-template-columns: 1fr;
    max-height: 252px;
    overflow: auto;
  }
}

@media (max-width: 420px) {
  .tk-card .card-head {
    flex-wrap: wrap;
    row-gap: 7px;
  }
  .tk-card .card-head h3 {
    white-space: nowrap;
  }
  .tk-card .card-head .sub {
    flex: 1 1 auto;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tk-card .card-head .right {
    margin-left: 0;
    width: 100%;
  }
  .page-actions .btn {
    flex: 1 1 0;
  }
  .sc-preset button {
    flex: 1 1 46%;
  }
}
</style>
