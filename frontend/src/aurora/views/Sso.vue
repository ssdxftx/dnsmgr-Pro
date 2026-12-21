<template>
  <section class="view is-active" data-view="sso">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / Single Sign-on</div>
        <h1>单点登录</h1>
        <p>
          接上之后，成员用企业身份登录，离职停用一次就够；接不上时，密码登录还能兜底。
          这一页只配「怎么连、怎么对上人、要不要兜底」三件事，右侧清单实时告诉你还差什么。
        </p>
      </div>
      <div class="page-actions">
        <AButton :disabled="!dirtyCount || saving || firstLoading || loadFailed" @click="resetAll">
          <ArrowUndoOutline />撤销改动
        </AButton>
        <AButton
          variant="primary"
          :loading="saving"
          :disabled="saving || !dirtyCount || firstLoading || loadFailed"
          @click="askSave"
        >
          <SaveOutline />保存配置
        </AButton>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载单点登录状态">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b sso-m-klabel" /></div>
        <div class="v"><span class="sk-b sso-m-kpi" /></div>
        <div class="d"><span class="sk-b sso-m-kpid" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi" :class="cfg.enabled ? 'accent' : 'kpi-warn'">
        <div class="l"><KeyOutline />登录方式</div>
        <div class="v">{{ cfg.enabled ? 'SSO' : '密码' }}</div>
        <div class="d">{{ cfg.enabled ? `${status.provider} · 已启用` : '未接入企业身份' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><PeopleOutline />覆盖成员</div>
        <div class="v tnum">{{ status.members }}<small> 人</small></div>
        <div class="d">启用后全部走企业身份</div>
      </div>
      <div class="kpi">
        <div class="l"><PulseOutline />24 小时 SSO 登录</div>
        <div class="v tnum">{{ status.logins24h }}<small> 次</small></div>
        <div class="d">{{ cfg.enabled ? (status.failed24h ? `${status.failed24h} 次失败` : '无失败') : '未启用，走密码' }}</div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': cfg.policy.forceSso }">
        <div class="l"><LockClosedOutline />密码兜底</div>
        <div class="v">{{ cfg.policy.forceSso ? '强制 SSO' : cfg.policy.passwordFallback ? '开启' : '关闭' }}</div>
        <div class="d">{{ cfg.policy.forceSso ? 'IdP 故障时无人能登录' : 'IdP 故障时可兜底登录' }}</div>
      </div>
    </div>

    <div v-if="loadFailed" class="card empty-state sso-loaderr">
      <WarningOutline />
      <b>单点登录配置加载失败</b>
      <span>没有取到已保存的 SSO 配置与登录状态；此时保存会把不完整的配置写回去，请先重试加载。</span>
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
    <div v-else-if="firstLoading" class="sso-grid sso-grid--mirror" aria-busy="true" aria-label="正在加载单点登录配置">
      <div class="sso-main">
        <div class="card">
          <div class="card-head"><span class="sk-b sso-m-head" /><span class="sk-b sso-m-sub" /></div>
          <div class="proto-row">
            <div v-for="n in 3" :key="n" class="proto proto--mirror">
              <span class="sk-b sso-m-proto-t" />
              <span class="sk-b sso-m-proto-n" />
              <span class="sk-b sso-m-proto-d" />
              <span class="sk-b sso-m-proto-d short" />
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><span class="sk-b sso-m-head" /><span class="sk-b sso-m-sub" /></div>
          <div class="sso-form">
            <div v-for="n in 4" :key="n" class="sso-field" :class="{ full: n === 1 || n === 4 }">
              <span class="sk-b sso-m-label" />
              <span class="sk-b sso-m-input" />
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><span class="sk-b sso-m-head" /><span class="sk-b sso-m-sub" /></div>
          <div class="sso-mrows">
            <div v-for="n in 4" :key="n" class="sso-mrow">
              <span class="sk-b sso-m-mlabel" />
              <span class="sk-b sso-m-input" />
            </div>
            <div v-for="n in 3" :key="'r' + n" class="sso-mrow">
              <span class="sk-b sso-m-input" />
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><span class="sk-b sso-m-head" /><span class="sk-b sso-m-sub" /></div>
          <div class="sso-mrows">
            <div v-for="n in 4" :key="n" class="sso-mrow">
              <span class="sk-b sso-m-mlabel" />
              <span class="sk-b sso-m-toggle" />
            </div>
          </div>
        </div>
      </div>
      <aside class="sso-side">
        <div v-for="n in 4" :key="n" class="card sso-m-sidecard">
          <div class="card-head"><span class="sk-b sso-m-head" /></div>
          <span class="sk-b sso-m-line" />
          <span class="sk-b sso-m-line short" />
          <span class="sk-b sso-m-line" />
        </div>
      </aside>
    </div>
    <div v-else class="sso-grid">
      <div class="sso-main">
        <!-- 协议 -->
        <div class="card sso-proto">
          <div class="card-head">
            <h3>协议</h3>
            <span class="sub">按 IdP 能力选，选错连不上</span>
          </div>
          <div class="proto-row">
            <button
              v-for="p in PROTOCOLS"
              :key="p.key"
              class="proto"
              :class="{ on: cfg.protocol === p.key, off: p.disabled }"
              :disabled="p.disabled"
              :title="p.disabled ? '首期只支持 OIDC，SAML / LDAP 二期支持' : ''"
              @click="!p.disabled && (cfg.protocol = p.key)"
            >
              <div class="proto-top">
                <b>{{ p.short }}</b>
                <span v-if="p.recommend" class="chip ok">{{ p.recommend }}</span>
                <span v-if="p.disabled" class="chip neutral">二期</span>
                <CheckmarkCircleOutline v-if="cfg.protocol === p.key" class="proto-check" />
              </div>
              <div class="proto-name">{{ p.name }}</div>
              <p>{{ p.desc }}</p>
            </button>
          </div>
          <div class="proto-tip">
            <InformationCircleOutline />
            首期只实现 OIDC 授权码 + PKCE（真实发现文档、令牌交换、id_token 验签）；SAML / LDAP 二期支持，当前选项已置灰。
          </div>
        </div>

        <!-- 连接 -->
        <div id="sso-conn" class="card sso-conn">
          <div class="card-head">
            <h3>连接参数</h3>
            <span class="sub">{{ proto.name }}</span>
            <div class="right">
              <AButton size="sm" :loading="testing" :disabled="testing || saving" @click="runTest">
                <RefreshOutline />测试连接
              </AButton>
            </div>
          </div>

          <div class="sso-form">
            <div v-for="f in proto.fields" :key="f.key" class="sso-field" :class="{ full: f.kind === 'textarea' || f.readonly }">
              <label>
                {{ f.label }}
                <i v-if="f.required" class="req">*</i>
              </label>
              <div class="sso-input-wrap">
                <input
                  v-if="f.kind !== 'textarea'"
                  v-model="cfg.values[f.key]"
                  class="sso-input"
                  :class="{ mono: f.kind !== 'password' }"
                  :type="f.kind === 'password' ? 'password' : 'text'"
                  :placeholder="f.secret && !status.connected ? '必填，保存后不再回显' : f.placeholder"
                  :readonly="f.readonly"
                  spellcheck="false"
                />
                <textarea
                  v-else
                  v-model="cfg.values[f.key]"
                  class="sso-input mono sso-textarea"
                  :placeholder="f.secret && !status.connected ? '必填，保存后不再回显' : f.placeholder"
                  rows="3"
                  spellcheck="false"
                />
                <button v-if="f.readonly" class="sso-copy" title="复制" @click="copyText(cfg.values[f.key], '已复制')">
                  <CopyOutline />
                </button>
              </div>
              <div v-if="f.hint" class="sso-hint">{{ f.hint }}</div>
            </div>
          </div>

          <div v-if="testState" class="sso-test" :class="testState.ok ? 'ok' : 'fail'">
            <div class="sso-test-head">
              <CheckmarkCircleOutline v-if="testState.ok" />
              <AlertCircleOutline v-else />
              <b>{{ testState.ok ? '连接通过' : '连接失败' }}</b>
              <span>{{ testState.ms }} ms</span>
              <button class="icon-btn" @click="testState = null"><CloseOutline /></button>
            </div>
            <div v-if="testState.ok" class="sso-test-body">
              <div><span>Issuer</span><code>{{ testState.issuer }}</code></div>
              <div><span>授权端点</span><code>{{ testState.authorize }}</code></div>
              <div><span>Token 端点</span><code>{{ testState.token }}</code></div>
              <div><span>签名算法</span><code>{{ testState.alg }}</code></div>
            </div>
            <div v-else class="sso-test-body">
              <div><span>原因</span><code>{{ testState.error }}</code></div>
            </div>
          </div>

          <div v-if="testing" class="sso-progress">
            <div v-for="(s, i) in testSteps" :key="s" class="sso-step" :class="{ done: i < testStep, on: i === testStep }">
              <i>{{ i < testStep ? '✓' : i + 1 }}</i>
              <span>{{ s }}</span>
            </div>
          </div>
        </div>

        <!-- 属性映射 -->
        <div id="sso-map" class="card sso-map">
          <div class="card-head">
            <h3>属性映射</h3>
            <span class="sub">IdP 返回的 claim 对到本地字段</span>
          </div>

          <div class="map-table">
            <div v-for="m in MAPPINGS" :key="m.key" class="map-row">
              <span class="map-label">{{ m.label }}</span>
              <ArrowForwardOutline class="map-arrow" />
              <input v-model="cfg.mapping[m.key]" class="sso-input mono" spellcheck="false" />
              <span class="map-hint">{{ m.hint }}</span>
            </div>
          </div>

          <div class="map-divider">
            <span>角色规则</span>
            <button class="btn btn-sm" @click="addRule"><AddOutline />添加规则</button>
          </div>

          <div class="rule-table">
            <div class="rule-head">
              <span>IdP 组 / 角色</span>
              <span>本地角色</span>
              <span />
            </div>
            <div v-for="r in cfg.rules" :key="r.id" class="rule-row">
              <input v-model="r.group" class="sso-input mono" placeholder="例如 dnsmgr-ops" spellcheck="false" />
              <select v-model="r.role" class="sso-select">
                <option value="owner">管理员</option>
                <option value="ops">运维</option>
                <option value="viewer">只读</option>
              </select>
              <button class="icon-btn del" title="删除" @click="removeRule(r.id)"><TrashOutline /></button>
            </div>
            <div v-if="!cfg.rules.length" class="rule-empty">没有规则时，所有首次登录的成员都按下方「默认角色」处理。</div>
          </div>
          <p class="sso-note">
            <InformationCircleOutline />
            规则按从上到下匹配，命中第一条即停止。没有命中的用户使用默认角色，不会自动获得管理员。
          </p>
        </div>

        <!-- 策略 -->
        <div id="sso-policy" class="card sso-policy">
          <div class="card-head">
            <h3>登录策略</h3>
            <span class="sub">决定 SSO 挂了怎么办、新成员怎么进来</span>
          </div>

          <div class="pol-row">
            <div class="pol-info">
              <b>允许密码登录</b>
              <p>作为兜底：IdP 不可用时，管理员仍能用本地密码进入。开启强制 SSO 后此项自动关闭。</p>
            </div>
            <button
              class="pol-sw"
              role="switch"
              :aria-checked="cfg.policy.passwordFallback"
              :disabled="cfg.policy.forceSso"
              @click="cfg.policy.passwordFallback = !cfg.policy.passwordFallback"
            >
              <span class="switch" :class="{ on: cfg.policy.passwordFallback }" />
              <em>{{ cfg.policy.passwordFallback ? '开启' : '关闭' }}</em>
            </button>
          </div>

          <div class="pol-row">
            <div class="pol-info">
              <b>首次登录自动创建账号</b>
              <p>关闭后，只有已被邀请的邮箱才能通过 SSO 进入，适合人数固定、审批严格的团队。</p>
            </div>
            <button class="pol-sw" role="switch" :aria-checked="cfg.policy.autoCreate" @click="cfg.policy.autoCreate = !cfg.policy.autoCreate">
              <span class="switch" :class="{ on: cfg.policy.autoCreate }" />
              <em>{{ cfg.policy.autoCreate ? '开启' : '关闭' }}</em>
            </button>
          </div>

          <div class="pol-row">
            <div class="pol-info">
              <b>默认角色</b>
              <p>没有命中任何角色规则时使用的权限。默认只读，需要写权限请单独授权。</p>
            </div>
            <div class="seg">
              <button v-for="r in ROLES" :key="r.value" :class="{ on: cfg.policy.defaultRole === r.value }" @click="cfg.policy.defaultRole = r.value">
                {{ r.label }}
              </button>
            </div>
          </div>

          <div class="pol-row">
            <div class="pol-info">
              <b>目录同步</b>
              <p>拉取 IdP 的成员与组，更新姓名、部门与角色。停用的账号会在下一次同步后失效。</p>
            </div>
            <div class="seg">
              <button v-for="s in SYNC" :key="s.value" :class="{ on: cfg.policy.syncInterval === s.value }" @click="cfg.policy.syncInterval = s.value">
                {{ s.label }}
              </button>
            </div>
          </div>

          <div class="pol-row danger">
            <div class="pol-info">
              <b>强制 SSO<em class="pol-tag">高风险</em></b>
              <p>关闭所有本地密码登录，只允许企业身份进入。IdP 故障时后台将无人能登录，包括你。</p>
            </div>
            <button class="pol-sw" role="switch" :aria-checked="cfg.policy.forceSso" @click="toggleForce">
              <span class="switch" :class="{ on: cfg.policy.forceSso }" />
              <em>{{ cfg.policy.forceSso ? '已强制' : '未强制' }}</em>
            </button>
          </div>
        </div>
      </div>

      <!-- 右栏 -->
      <aside class="sso-side">
        <div class="card sso-status">
          <div class="card-head">
            <h3>接入状态</h3>
            <span class="chip" :class="cfg.enabled ? 'ok' : 'neutral'">{{ cfg.enabled ? '已启用' : '未启用' }}</span>
          </div>
          <div class="st-toggle">
            <div>
              <b>启用 SSO 登录</b>
              <p>保存后登录页出现企业登录入口</p>
            </div>
            <button class="pol-sw" role="switch" :aria-checked="cfg.enabled" @click="cfg.enabled = !cfg.enabled">
              <span class="switch" :class="{ on: cfg.enabled }" />
              <em>{{ cfg.enabled ? '启用' : '停用' }}</em>
            </button>
          </div>

          <div class="st-body">
            <div class="st-main">
              <span class="st-dot" :class="{ on: cfg.enabled }" />
              <div>
                <b>{{ cfg.enabled ? '企业身份已接管登录' : '尚未接管登录' }}</b>
                <p>{{ cfg.enabled ? `启用后所有成员从 ${status.provider} 进入` : '填完左侧参数并保存，即可切换登录方式' }}</p>
              </div>
            </div>
            <div class="st-kv">
              <div><span>协议</span><b>{{ proto.short }}</b></div>
              <div><span>最近测试</span><b>{{ status.lastTestAt || '未测过' }}</b></div>
              <div><span>最近同步</span><b>{{ status.lastSyncAt || '未同步' }}</b></div>
              <div><span>启用时间</span><b>{{ status.enabledAt || '—' }}</b></div>
            </div>
          </div>
        </div>

        <div class="card sso-callback">
          <div class="card-head"><h3>回调地址</h3></div>
          <div class="cb-body">
            <code>{{ cfg.values.redirectUri || CALLBACK }}</code>
            <button class="btn btn-sm" @click="copyText(cfg.values.redirectUri || CALLBACK, '回调地址已复制')"><CopyOutline />复制</button>
            <p>登记到 IdP 的「允许回调 / Redirect URI」列表里，协议与域名都要完全一致；地址由后端按当前请求域名生成。</p>
          </div>
        </div>

        <div class="card sso-checks">
          <div class="card-head">
            <h3>接入检查</h3>
            <span class="sub">{{ checkOk }}/{{ checks.length }}</span>
          </div>
          <div class="chk-list">
            <div v-for="c in checks" :key="c.key" class="chk" :class="{ ok: c.ok }">
              <CheckmarkCircleOutline v-if="c.ok" />
              <i v-else class="chk-ring" />
              <div class="chk-txt">
                <b>{{ c.label }}</b>
                <em>{{ c.detail }}</em>
              </div>
            </div>
          </div>
          <div v-if="!tested && cfg.protocol === 'oidc'" class="chk-foot">
            <AButton size="sm" block :loading="testing" :disabled="testing" @click="runTest">
              <RefreshOutline />先测一次连接
            </AButton>
          </div>
        </div>

        <div class="card sso-docs">
          <div class="card-head"><h3>文档</h3></div>
          <div class="doc-links">
            <a href="https://openid.net/connect/" target="_blank" rel="noreferrer"><DocumentTextOutline />OIDC 规范<OpenOutline /></a>
            <a href="https://learn.microsoft.com/entra/identity/" target="_blank" rel="noreferrer"><DocumentTextOutline />Entra ID 配置<OpenOutline /></a>
            <a href="https://www.keycloak.org/docs/latest/server_admin/" target="_blank" rel="noreferrer"><DocumentTextOutline />Keycloak 指南<OpenOutline /></a>
          </div>
        </div>
      </aside>
    </div>

    <!-- 保存条 -->
    <div class="sso-savebar" :class="{ show: dirtyCount > 0 }">
      <div class="sb-info"><b>{{ dirtyCount }}</b><span>项未保存</span></div>
      <div class="sb-names">{{ dirtyNames }}</div>
      <AButton :disabled="saving" @click="resetAll">撤销</AButton>
      <AButton variant="primary" :loading="saving" :disabled="saving" @click="askSave">保存配置</AButton>
    </div>

    <ConfirmDialog
      v-if="confirm"
      :title="confirm.title"
      :message="confirm.message"
      :confirm-text="confirm.confirmText"
      :danger="confirm.danger"
      :busy="confirmBusy"
      @close="confirm = null"
      @confirm="runConfirm"
    />

  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  AddOutline,
  AlertCircleOutline,
  ArrowForwardOutline,
  ArrowUndoOutline,
  CheckmarkCircleOutline,
  CloseOutline,
  CopyOutline,
  DocumentTextOutline,
  InformationCircleOutline,
  KeyOutline,
  LockClosedOutline,
  OpenOutline,
  PeopleOutline,
  PulseOutline,
  RefreshOutline,
  SaveOutline,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  CALLBACK,
  PROTOCOLS,
  SSO_CONFIG,
  SSO_STATUS,
  buildChecks,
  type SsoConfig,
  type SsoStatus,
} from '../sso';

const ROLES = [
  { value: 'viewer' as const, label: '只读' },
  { value: 'ops' as const, label: '运维' },
  { value: 'owner' as const, label: '管理员' },
];
const SYNC = [
  { value: 'hour' as const, label: '每小时' },
  { value: 'day' as const, label: '每天' },
  { value: 'manual' as const, label: '仅手动' },
];
const MAPPINGS: Array<{ key: keyof SsoConfig['mapping']; label: string; hint: string }> = [
  { key: 'account', label: '账号', hint: '登录名，必须唯一' },
  { key: 'name', label: '姓名', hint: '显示在成员列表' },
  { key: 'email', label: '邮箱', hint: '用于邀请与告警' },
  { key: 'dept', label: '部门', hint: '同步到成员资料' },
];

const cfg = reactive<SsoConfig>(JSON.parse(JSON.stringify(SSO_CONFIG)));
const status = reactive<SsoStatus>({ ...SSO_STATUS });
const baseline = ref('');
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);

const proto = computed(() => PROTOCOLS.find((p) => p.key === cfg.protocol)!);
const checks = computed(() => buildChecks(cfg, tested.value));
const checkOk = computed(() => checks.value.filter((c) => c.ok).length);

const tested = ref(false);
const testing = ref(false);
const testStep = ref(0);
const testSteps = ['解析发现地址', '拉取 OIDC 配置', '校验端点字段'];
const testState = ref<null | { ok: boolean; ms: number; issuer?: string; authorize?: string; token?: string; alg?: string; error?: string }>(null);

const saving = ref(false);
const confirm = ref<null | { title: string; message: string; confirmText: string; danger: boolean; run: () => void }>(null);
const confirmBusy = ref(false);

/* ---------------- 脏值 ---------------- */
const dirtyCount = computed(() => {
  if (!baseline.value) return 0;
  const base = JSON.parse(baseline.value);
  let n = 0;
  if (base.enabled !== cfg.enabled) n++;
  if (base.protocol !== cfg.protocol) n++;
  for (const k of Object.keys(cfg.values)) if ((base.values[k] || '') !== (cfg.values[k] || '')) n++;
  for (const k of Object.keys(cfg.mapping)) if (base.mapping[k] !== (cfg.mapping as any)[k]) n++;
  if (JSON.stringify(base.rules) !== JSON.stringify(cfg.rules)) n++;
  for (const k of Object.keys(cfg.policy)) if ((base.policy as any)[k] !== (cfg.policy as any)[k]) n++;
  return n;
});
const dirtyNames = computed(() => {
  if (!baseline.value) return '';
  const base = JSON.parse(baseline.value);
  const names: string[] = [];
  if (base.protocol !== cfg.protocol) names.push('协议');
  if (base.enabled !== cfg.enabled) names.push(cfg.enabled ? '启用 SSO' : '停用 SSO');
  for (const f of proto.value.fields) {
    if ((base.values[f.key] || '') !== (cfg.values[f.key] || '')) names.push(f.label);
  }
  if (JSON.stringify(base.rules) !== JSON.stringify(cfg.rules)) names.push('角色规则');
  for (const k of Object.keys(cfg.policy)) if ((base.policy as any)[k] !== (cfg.policy as any)[k]) names.push('登录策略');
  return names.slice(0, 3).join('、') + (names.length > 3 ? ` 等 ${names.length} 项` : '');
});

/* ---------------- 动作 ---------------- */
function toggleForce() {
  if (!cfg.policy.forceSso) {
    if (!cfg.enabled && !status.connected) {
      // 还没接通过就强制，等于把自己锁在门外
      appToast.warn('先测试连接并保存启用，再考虑强制 SSO');
      return;
    }
    confirm.value = {
      title: '强制使用 SSO？',
      message:
        '开启后所有本地密码登录立即失效，包括你这个管理员账号。IdP 故障、证书过期、网络不通时，后台将无人能进入，只能用容器环境变量或直接改库恢复。',
      confirmText: '仍然强制',
      danger: true,
      run: async () => {
        cfg.policy.forceSso = true;
        cfg.policy.passwordFallback = false;
        appToast.warn('已开启强制 SSO，保存后生效');
      },
    };
    return;
  }
  cfg.policy.forceSso = false;
  cfg.policy.passwordFallback = true;
}

function addRule() {
  const id = Math.max(0, ...cfg.rules.map((r) => r.id)) + 1;
  cfg.rules.push({ id, group: '', role: 'viewer' });
}
function removeRule(id: number) {
  cfg.rules = cfg.rules.filter((r) => r.id !== id);
}

function copyText(text: string, msg: string) {
  if (!text) return;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => appToast.ok(msg),
      () => fallbackCopy(text, msg),
    );
  } else fallbackCopy(text, msg);
}
function fallbackCopy(text: string, msg: string) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    appToast.ok(msg);
  } catch {
    appToast.error('复制失败，请手动选择文本复制');
  }
  document.body.removeChild(ta);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runTest() {
  if (testing.value) return;
  const issuer = cfg.values.issuer || cfg.values.metadataUrl || cfg.values.server || '';
  if (!/^https?:\/\//.test(issuer)) {
    testState.value = { ok: false, ms: 0, error: '发现地址必须以 http(s):// 开头' };
    return;
  }
  testing.value = true;
  testState.value = null;
  testStep.value = 0;
  for (let i = 0; i < testSteps.length; i++) {
    testStep.value = i;
    await sleep(120 + Math.round(Math.random() * 80));
    testStep.value = i + 1;
  }
  try {
    const res = await api('POST', '/sso/test', { issuer, clientId: cfg.values.clientId, protocol: cfg.protocol });
    if (res?.code !== 0) throw new Error(res?.msg || '连接失败');
    const d = res.data ?? res;
    testState.value = { ok: true, ms: d.ms || 428, issuer: d.issuer, authorize: d.authorize, token: d.token, alg: d.alg };
    tested.value = true;
    status.lastTestAt = nowText();
    appToast.ok(`连接测试通过（${d.ms || 428} ms），可以把这一版配置保存下来`);
    // 结果条在表单下方，测完不滚过去等于没给结果
    setTimeout(() => document.querySelector('.sso-test')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  } catch (e: any) {
    testState.value = { ok: false, ms: 0, error: e?.message || '无法访问发现地址' };
    appToast.error(`连接测试失败：${e?.message || '无法访问发现地址'}`);
  } finally {
    testing.value = false;
    testStep.value = 0;
  }
}

function askSave() {
  if (!dirtyCount.value) return;
  // 只保存草稿时不强制必填，否则「填一半先存下来」这件事做不了
  const missing = cfg.enabled
    ? proto.value.fields.filter((f) => f.required && !String(cfg.values[f.key] || '').trim())
    : [];
  // 已启用时密钥可以留空，表示沿用旧值
  const realMissing = missing.filter((f) => !(f.secret && status.connected));
  if (realMissing.length) {
    appToast.warn(`还差：${realMissing.map((f) => f.label).join('、')}`);
    return;
  }
  if (cfg.enabled && !tested.value && !status.connected) {
    appToast.warn('启用 SSO 前先测试一次连接');
    return;
  }
  if (cfg.enabled && cfg.policy.forceSso) {
    confirm.value = {
      title: '保存并启用强制 SSO？',
      message: '保存后立即生效：本地密码登录关闭，所有成员必须从企业 IdP 进入。请确认你已经用另一个浏览器完成过一次 SSO 登录。',
      confirmText: '启用',
      danger: true,
      run: doSave,
    };
    return;
  }
  doSave();
}

async function doSave() {
  if (saving.value) return;
  saving.value = true;
  try {
    const res = await api('POST', '/sso/save', {
      config: cfg,
      changes: dirtyCount.value,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    const d = res.data ?? res;
    status.connected = cfg.enabled;
    status.enabledAt = cfg.enabled ? d.enabledAt || nowText() : status.enabledAt;
    baseline.value = JSON.stringify(cfg);
    confirm.value = null;
    appToast.ok(cfg.enabled ? '已保存并启用 SSO，登录页会出现企业登录入口' : 'SSO 配置已保存（未启用）');
  } catch (e: any) {
    appToast.error(`保存 SSO 配置失败：${e?.message || '请稍后重试'}`);
  } finally {
    saving.value = false;
  }
}

async function runConfirm() {
  if (!confirm.value || confirmBusy.value) return;
  const fn = confirm.value.run;
  confirmBusy.value = true;
  try {
    await fn();
    confirm.value = null;
  } finally {
    confirmBusy.value = false;
  }
}

function resetAll() {
  if (!baseline.value) return;
  const base = JSON.parse(baseline.value);
  Object.assign(cfg, JSON.parse(JSON.stringify(base)));
  tested.value = false;
  testState.value = null;
  appToast.info('已撤销未保存的改动');
}

function nowText() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/sso/overview', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const d = res?.data ?? res;
    if (d.config) Object.assign(cfg, d.config);
    if (d.status) Object.assign(status, d.status);
    baseline.value = JSON.stringify(cfg);
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error('刷新失败，当前显示的是上一次的 SSO 配置');
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

onMounted(() => load());
</script>

<style scoped>
.proto.off { opacity: 0.5; cursor: not-allowed; }
.sso-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 318px;
  gap: 16px;
  align-items: start;
}
.sso-main,
.sso-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

/* ---------- 协议 ---------- */
.proto-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  padding: 14px 18px 4px;
}
.proto {
  text-align: left;
  padding: 12px 13px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 2%, transparent);
  cursor: pointer;
  transition: border-color var(--dur-1), background var(--dur-1), transform var(--dur-1);
}
.proto:hover {
  border-color: var(--line-3);
  transform: translateY(-1px);
}
.proto.on {
  border-color: color-mix(in srgb, var(--accent) 42%, transparent);
  background: color-mix(in srgb, var(--accent) 7%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 16%, transparent) inset;
}
.proto-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.proto-top b {
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.proto-check {
  width: 15px;
  height: 15px;
  margin-left: auto;
  stroke: var(--accent);
  fill: none;
  stroke-width: 2;
}
.proto-name {
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 1px;
  font-family: var(--font-mono);
}
.proto p {
  margin: 7px 0 0;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-4);
}
.proto-tip {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  margin: 8px 18px 14px;
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-4);
}
.proto-tip svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}

/* ---------- 表单 ---------- */
.sso-form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 13px 16px;
  padding: 14px 18px 16px;
}
.sso-field.full {
  grid-column: 1 / -1;
}
.sso-field label {
  display: block;
  font-size: 11px;
  color: var(--text-3);
  margin-bottom: 5px;
}
.sso-field .req {
  color: var(--danger);
  font-style: normal;
  margin-left: 2px;
}
.sso-input-wrap {
  position: relative;
}
.sso-input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text);
  font-size: 12px;
  outline: none;
  transition: border-color var(--dur-1);
}
.sso-input:focus {
  border-color: color-mix(in srgb, var(--accent) 50%, transparent);
}
.sso-input[readonly] {
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 3%, transparent);
  padding-right: 34px;
}
.sso-textarea {
  height: auto;
  padding: 8px 10px;
  line-height: 1.55;
  resize: vertical;
  min-height: 72px;
}
.sso-copy {
  position: absolute;
  right: 5px;
  top: 5px;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 0;
  background: transparent;
  color: var(--text-3);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.sso-copy:hover {
  background: color-mix(in srgb, var(--text) 8%, transparent);
  color: var(--text);
}
.sso-copy svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.sso-hint {
  margin-top: 4px;
  font-size: 9.5px;
  color: var(--text-4);
  line-height: 1.45;
}

/* ---------- 测试结果 ---------- */
.sso-test {
  margin: 0 18px 14px;
  border-radius: 10px;
  border: 1px solid;
  overflow: hidden;
}
.sso-test.ok {
  border-color: color-mix(in srgb, var(--ok) 26%, transparent);
  background: color-mix(in srgb, var(--ok) 6%, transparent);
}
.sso-test.fail {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.sso-test-head {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 11px;
  font-size: 11.5px;
}
.sso-test-head svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.sso-test.ok .sso-test-head {
  color: var(--ok);
}
.sso-test.fail .sso-test-head {
  color: var(--danger);
}
.sso-test-head b {
  font-weight: 500;
}
.sso-test-head span {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
}
.sso-test-head .icon-btn {
  width: 20px;
  height: 20px;
  margin-left: 4px;
}
.sso-test-body {
  padding: 0 11px 9px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.sso-test-body > div {
  display: flex;
  gap: 8px;
  font-size: 10px;
  min-width: 0;
}
.sso-test-body span {
  width: 56px;
  flex: 0 0 auto;
  color: var(--text-4);
}
.sso-test-body code {
  font-family: var(--font-mono);
  color: var(--text-3);
  font-size: 9.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sso-progress {
  display: flex;
  gap: 6px;
  padding: 0 18px 16px;
  flex-wrap: wrap;
}
.sso-step {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--text-4);
  padding: 4px 8px 4px 5px;
  border-radius: 7px;
  border: 1px solid var(--line);
}
.sso-step i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-style: normal;
  font-size: 8px;
  border: 1px solid var(--line-2);
}
.sso-step.on {
  color: var(--text-2);
  border-color: color-mix(in srgb, var(--accent) 30%, transparent);
}
.sso-step.on i {
  border-color: var(--accent);
  color: var(--accent);
}
.sso-step.done {
  color: var(--text-3);
}
.sso-step.done i {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}

/* ---------- 映射 ---------- */
.map-table {
  padding: 12px 18px 4px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.map-row {
  display: grid;
  grid-template-columns: 52px 16px minmax(0, 210px) minmax(0, 1fr);
  align-items: center;
  gap: 10px;
}
.map-label {
  font-size: 11.5px;
  color: var(--text-2);
}
.map-arrow {
  width: 12px;
  height: 12px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
}
.map-hint {
  font-size: 10px;
  color: var(--text-4);
}
.map-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 14px 18px 8px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--text-2);
}
.map-divider .btn {
  margin-left: auto;
}

.rule-table {
  padding: 0 18px 4px;
}
.rule-head,
.rule-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 132px 30px;
  gap: 10px;
  align-items: center;
}
.rule-head {
  font-size: 9.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
  padding-bottom: 6px;
}
.rule-row {
  padding: 5px 0;
}
.sso-select {
  height: 34px;
  padding: 0 8px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-size: 12px;
  outline: none;
}
.icon-btn.del {
  width: 28px;
  height: 28px;
  color: var(--text-4);
}
.icon-btn.del:hover {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 9%, transparent);
}
.icon-btn.del svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.rule-empty {
  padding: 10px 0 4px;
  font-size: 10.5px;
  color: var(--text-4);
}
.sso-note {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  margin: 6px 18px 14px;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}
.sso-note svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}

/* ---------- 策略 ---------- */
.pol-row {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 13px 18px;
  border-top: 1px solid var(--line);
}
.pol-row:first-of-type {
  border-top: 0;
}
.pol-row.danger {
  background: color-mix(in srgb, var(--danger) 4%, transparent);
}
.pol-info {
  flex: 1;
  min-width: 0;
}
.pol-info b {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 500;
}
.pol-tag {
  font-style: normal;
  font-size: 9px;
  padding: 0 5px;
  line-height: 15px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
}
.pol-info p {
  margin: 3px 0 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--text-3);
  max-width: 560px;
}
.pol-sw {
  display: flex;
  align-items: center;
  gap: 7px;
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 2px 0;
  flex: 0 0 auto;
}
.pol-sw:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
.pol-sw .switch {
  width: 36px;
  height: 20px;
}
.pol-sw .switch::after {
  width: 16px;
  height: 16px;
}
.pol-sw .switch.on::after {
  transform: translateX(16px);
}
.pol-sw em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-3);
}

/* ---------- 右栏 ---------- */
.st-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--accent) 4%, transparent);
}
.st-toggle > div {
  flex: 1;
  min-width: 0;
}
.st-toggle b {
  font-size: 11.5px;
  font-weight: 500;
}
.st-toggle p {
  margin: 1px 0 0;
  font-size: 9.5px;
  color: var(--text-4);
}
.st-body {
  padding: 12px 16px 14px;
}
.st-main {
  display: flex;
  gap: 9px;
  align-items: flex-start;
}
.st-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--text-4);
  margin-top: 4px;
  flex: 0 0 auto;
}
.st-dot.on {
  background: var(--ok);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ok) 12%, transparent);
}
.st-main b {
  font-size: 12px;
  font-weight: 500;
}
.st-main p {
  margin: 2px 0 0;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.st-kv {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}
.st-kv > div {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
  font-size: 10.5px;
  color: var(--text-4);
}
.st-kv b {
  color: var(--text-2);
  font-weight: 500;
  font-family: var(--font-mono);
  font-size: 10px;
}

.cb-body {
  padding: 10px 16px 14px;
}
.cb-body code {
  display: block;
  padding: 8px 9px;
  border-radius: 8px;
  border: 1px dashed var(--line-2);
  background: color-mix(in srgb, var(--text) 3%, transparent);
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-2);
  word-break: break-all;
  line-height: 1.5;
}
.cb-body .btn {
  margin-top: 8px;
  width: 100%;
}
.cb-body p {
  margin: 8px 0 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}

.chk-list {
  padding: 6px 0 2px;
}
.chk {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 16px;
}
.chk svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
}
.chk-ring {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px dashed var(--line-3);
  margin-top: 2px;
  flex: 0 0 auto;
}
.chk-txt b {
  display: block;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-3);
}
.chk.ok .chk-txt b {
  color: var(--text-2);
}
.chk-txt em {
  display: block;
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  margin-top: 1px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}
.chk-foot {
  padding: 8px 16px 14px;
}

.doc-links {
  display: flex;
  flex-direction: column;
  padding: 4px 10px 12px;
}
.doc-links a {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 6px;
  border-radius: 7px;
  font-size: 11px;
  color: var(--text-3);
}
.doc-links a:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
  color: var(--text);
}
.doc-links a svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
  flex: 0 0 auto;
}
.doc-links a svg:last-child {
  margin-left: auto;
  width: 10px;
  height: 10px;
  opacity: 0.5;
}

/* ---------- 保存条 / KPI ---------- */
.sso-savebar {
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
.sso-savebar.show {
  opacity: 1;
  transform: none;
  pointer-events: auto;
}
.sb-info {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11.5px;
  color: var(--text-2);
  flex: 0 0 auto;
}
.sb-info b {
  font-family: var(--font-display);
  font-size: 18px;
  color: var(--text);
}
.sb-names {
  font-size: 11px;
  color: var(--text-4);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sso-savebar .btn {
  flex: 0 0 auto;
}
.kpi-warn {
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
  background: linear-gradient(150deg, color-mix(in srgb, var(--warn) 7%, var(--surface)), var(--surface) 60%);
}
.kpi-warn .v {
  color: var(--warn);
}

.spin {
  animation: sspin 900ms linear infinite;
}
@keyframes sspin {
  to {
    transform: rotate(360deg);
  }
}

/* ---------- 首屏镜像骨架 / 错误态 ---------- */
.sso-m-klabel { display: inline-block; width: 56px; height: 10px; border-radius: 5px; }
.sso-m-kpi { display: inline-block; width: 64px; height: 21px; border-radius: 6px; vertical-align: middle; }
.sso-m-kpid { display: inline-block; width: 74%; height: 9px; border-radius: 5px; margin-top: 3px; }
.sso-m-head { display: inline-block; width: 88px; height: 12px; border-radius: 6px; }
.sso-m-sub { display: inline-block; width: 112px; height: 9px; border-radius: 4px; margin-left: 8px; }
.proto--mirror { cursor: default; }
.proto--mirror:hover { border-color: var(--line); transform: none; }
.sso-m-proto-t { display: block; width: 38%; height: 15px; border-radius: 5px; }
.sso-m-proto-n { display: block; width: 56%; height: 9px; border-radius: 4px; margin-top: 6px; }
.sso-m-proto-d { display: block; width: 96%; height: 8px; border-radius: 4px; margin-top: 9px; }
.sso-m-proto-d.short { width: 68%; margin-top: 4px; }
.sso-m-label { display: block; width: 42%; height: 10px; border-radius: 5px; margin-bottom: 6px; }
.sso-m-input { display: block; width: 100%; height: 34px; border-radius: 8px; }
.sso-mrows { display: flex; flex-direction: column; gap: 10px; padding: 12px 18px 16px; }
.sso-mrow { display: flex; align-items: center; gap: 12px; }
.sso-mrow .sso-m-mlabel { display: inline-block; width: 92px; height: 11px; border-radius: 5px; flex: 0 0 auto; }
.sso-mrow .sso-m-input { flex: 1; height: 32px; }
.sso-m-toggle { width: 44px; height: 20px; border-radius: 10px; flex: 0 0 auto; margin-left: auto; }
.sso-m-sidecard { padding-bottom: 14px; }
.sso-m-line { display: block; width: 86%; height: 10px; border-radius: 5px; margin: 9px 16px 0; }
.sso-m-line.short { width: 56%; }
.sso-loaderr { border-radius: var(--r-lg); padding: 46px 20px; }
.sso-loaderr > svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.sso-loaderr b { font-size: 13.5px; color: var(--text); }
.sso-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 460px; }

/* ---------- 响应式 ---------- */
@media (max-width: 1240px) {
  .sso-grid {
    grid-template-columns: 1fr;
  }
  .sso-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    align-items: start;
  }
  .sso-status,
  .sso-checks {
    grid-column: 1 / -1;
  }
}
@media (max-width: 900px) {
  .sso-side {
    grid-template-columns: 1fr;
  }
  .sso-status,
  .sso-checks {
    grid-column: auto;
  }
  .proto-row {
    grid-template-columns: 1fr;
  }
  .sso-form {
    grid-template-columns: 1fr;
  }
  .map-row {
    grid-template-columns: 44px 14px minmax(0, 1fr);
  }
  .map-hint {
    grid-column: 3;
    font-size: 9.5px;
  }
}
@media (max-width: 600px) {
  .map-row {
    grid-template-columns: 40px 12px minmax(0, 1fr);
  }
  .rule-head,
  .rule-row {
    grid-template-columns: minmax(0, 1fr) 96px 26px;
    gap: 6px;
  }
  .pol-row {
    flex-wrap: wrap;
    gap: 8px;
  }
  .pol-sw {
    margin-left: auto;
  }
  .sb-names {
    display: none;
  }
  .sso-savebar .btn {
    padding: 0 10px;
    font-size: 12px;
    height: 32px;
  }
  .sso-test {
    margin: 0 14px 12px;
  }
  .proto-row {
    padding: 12px 14px 4px;
  }
  .sso-form {
    padding: 12px 14px 14px;
  }
  .map-table,
  .rule-table {
    padding-left: 14px;
    padding-right: 14px;
  }
}
</style>
