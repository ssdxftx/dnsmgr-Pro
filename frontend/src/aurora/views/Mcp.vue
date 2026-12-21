<template>
  <section class="view is-active" data-view="mcp">
    <TopProgress :active="loading && loadedOnce" />
    <div class="mc-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Integration / Model Context Protocol</div>
          <h1>MCP 接入</h1>
          <p>
            接上 MCP，模型就能用一句「把 shop 的 A 记录换成新 IP」直接改线上解析——没有第二次确认，也没有弹窗问它确不确定。所以这一页先列清楚<strong>它能做什么</strong>，再说谁在用、怎么接。
          </p>
        </div>
        <div class="page-actions">
          <AButton size="sm" :loading="loading" :disabled="loading" @click="load(true)">
            <RefreshOutline />刷新
          </AButton>
          <AButton size="sm" variant="primary" :disabled="firstLoading || loadFailed" @click="openWizard">
            <AddOutline />接入客户端
          </AButton>
        </div>
      </div>

      <div v-if="firstLoading" class="mc-brief mc-brief--mirror" aria-busy="true" aria-label="正在加载 MCP 接入结论">
        <span class="sk-b mc-m-bico" />
        <div class="mc-brief-t">
          <span class="sk-b mc-m-btitle" />
          <span class="sk-b mc-m-bsub" />
        </div>
        <span class="sk-b mc-m-bbtn" />
      </div>
      <div v-else-if="brief && !loadFailed" class="mc-brief" :class="brief.tone">
        <div class="mc-brief-ico">
          <CheckmarkCircleOutline v-if="brief.tone === 'calm'" />
          <AlertCircleOutline v-else />
        </div>
        <div class="mc-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button class="mc-brief-go" @click="briefGo">
          {{ brief.cta }}
          <ChevronForwardOutline />
        </button>
      </div>

      <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载 MCP 统计">
        <div v-for="n in 4" :key="n" class="kpi">
          <div class="l"><span class="sk-b mc-m-klabel" /></div>
          <div class="v tnum"><span class="sk-b mc-m-kpi" /></div>
          <div class="d"><span class="sk-b mc-m-kpid" /></div>
        </div>
      </div>
      <div v-else-if="!loadFailed" class="kpi-row">
        <div class="kpi">
          <div class="l"><CubeOutline />已接入客户端</div>
          <div class="v tnum">{{ clients.length }}<small>个</small></div>
          <div class="d">{{ errorCount ? `${errorCount} 个调用失败` : '全部在线' }}</div>
        </div>
        <div class="kpi">
          <div class="l"><CodeSlashOutline />可用工具</div>
          <div class="v tnum">{{ readonly ? exposedCount : tools.length }}<small v-if="readonly">/{{ tools.length }}</small><small v-else>个</small></div>
          <div class="d">{{ readonly ? '只读模式：写操作不暴露' : `读 ${readCount} · 写 ${writeCount + dangerCount}（含 ${dangerCount} 个删除）` }}</div>
        </div>
        <div class="kpi">
          <div class="l"><FlashOutline />24 小时调用</div>
          <div class="v tnum">{{ kpi?.calls24h ?? '—' }}<small>次</small></div>
          <div class="d">{{ kpi?.fails24h ? `失败 ${kpi.fails24h} 次，都是权限被拒` : '没有失败调用' }}</div>
        </div>
        <div class="kpi">
          <div class="l"><TerminalOutline />平均响应</div>
          <div class="v tnum">{{ kpi?.avgMs ?? '—' }}<small>ms</small></div>
          <div class="d">按审计日志 cost_ms 统计</div>
        </div>
      </div>

      <div v-if="loadFailed" class="card empty-state mc-loaderr">
        <AlertCircleOutline />
        <b>MCP 接入数据加载失败</b>
        <span>没有取到客户端列表、工具清单与调用统计；只读开关和客户端管理都依赖这份数据，请检查网络或服务后重试。</span>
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
      <div v-else class="mc-split">
        <div class="mc-main">
          <div class="mc-bar">
            <div class="mc-seg">
              <button v-for="f in FILTERS" :key="f.key" :class="{ on: kindFilter === f.key }" @click="kindFilter = f.key">
                {{ f.label }}<em v-if="f.key === 'write' && writeCount + dangerCount">{{ writeCount + dangerCount }}</em>
              </button>
            </div>
            <label class="mc-search">
              <SearchOutline />
              <input v-model="kw" placeholder="工具名 / 作用" />
              <button v-if="kw" class="mc-search-x" @click="kw = ''"><CloseOutline /></button>
            </label>
          </div>

          <div v-if="readonly" class="mc-ro-note">
            <LockClosedOutline />
            <span>只读模式已打开：{{ writeCount + dangerCount }} 个写操作不会出现在 <code>tools/list</code> 里，模型连它们的存在都看不到。</span>
            <button
              :class="{ 'is-busy': roBusy }"
              :disabled="roBusy"
              :aria-busy="roBusy ? 'true' : undefined"
              @click="toggleReadonly"
            >
              关掉
            </button>
          </div>

          <div v-if="firstLoading" class="mc-groups" aria-busy="true" aria-label="正在加载 MCP 工具">
            <section v-for="g in 2" :key="g" class="mc-group">
              <div class="mc-group-h">
                <span class="sk-b mc-m-kicker" />
                <span class="sk-b mc-m-gname" />
                <span class="sk-b mc-m-gdesc" />
              </div>
              <div class="mc-tools">
                <div v-for="n in 2" :key="n" class="mc-tool mc-tool--mirror">
                  <div class="mc-tool-name">
                    <span class="sk-b mc-m-code" />
                    <span class="sk-b mc-m-kind" />
                  </div>
                  <div class="mc-tool-body">
                    <span class="sk-b mc-m-label" />
                    <span class="sk-b mc-m-desc" />
                  </div>
                  <div class="mc-tool-stat">
                    <span class="sk-b mc-m-stat" />
                    <span class="sk-b mc-m-statxs" />
                  </div>
                </div>
              </div>
            </section>
          </div>

          <div v-else-if="!visibleGroups.length" class="empty-state">
            <CodeSlashOutline />
            <b>没有匹配的工具</b>
            <span>换个关键词，或者把筛选切回「全部」。</span>
          </div>

          <div v-else class="mc-groups">
            <section v-for="g in visibleGroups" :key="g.key" class="mc-group">
              <div class="mc-group-h">
                <span class="mc-kicker">{{ GROUPS[g.key].kicker }}</span>
                <b>{{ GROUPS[g.key].label }}</b>
                <span class="mc-group-desc">{{ GROUPS[g.key].desc }}</span>
                <em>{{ g.tools.length }}</em>
              </div>

              <div class="mc-tools">
                <article
                  v-for="t in g.tools"
                  :key="t.name"
                  v-row
                  class="mc-tool"
                  :class="[`k-${t.kind}`, { off: !isExposed(t, !!readonly) }]"
                  @click="selName = t.name"
                >
                  <div class="mc-tool-name">
                    <code>{{ t.name }}</code>
                    <span class="mc-chip" :class="KIND_META[t.kind].tone">{{ KIND_META[t.kind].short }}</span>
                  </div>
                  <div class="mc-tool-body">
                    <b>{{ t.label }}</b>
                    <p>{{ t.desc }}</p>
                  </div>
                  <div class="mc-tool-stat">
                    <b class="tnum" :class="{ zero: !t.calls24h }">{{ t.calls24h }}</b>
                    <span>24h 调用</span>
                  </div>
                </article>
              </div>
            </section>
          </div>
        </div>

        <aside class="mc-side">
          <template v-if="firstLoading">
            <div v-for="n in 3" :key="n" class="card mc-card mc-card--mirror" aria-busy="true" aria-label="正在加载 MCP 侧栏信息">
              <div class="mc-card-h"><span class="sk-b mc-m-cardh" /></div>
              <span class="sk-b mc-m-line" />
              <span class="sk-b mc-m-line short" />
              <span class="sk-b mc-m-line" />
            </div>
          </template>
          <template v-else>
          <div class="card mc-card">
            <div class="mc-card-h">
              <b>接入端点</b>
              <span>{{ readonly ? '只读' : '可写' }}</span>
            </div>
            <div class="mc-endpoint">
              <code :title="endpoint">{{ endpoint }}</code>
              <button class="mc-copy" title="复制地址" @click="copy(endpoint, '端点地址')"><CopyOutline /></button>
            </div>
            <div class="mc-ro">
              <div>
                <b>只读模式</b>
                <span>{{ readonly ? '写操作不会暴露给客户端' : '客户端可以改记录、刷缓存' }}</span>
              </div>
              <button
                class="mc-sw"
                :class="{ on: readonly, 'is-busy': roBusy }"
                role="switch"
                :aria-checked="readonly"
                :disabled="roBusy"
                :aria-busy="roBusy ? 'true' : undefined"
                aria-label="只读模式开关"
                @click="toggleReadonly"
              >
                <i />
              </button>
            </div>
            <button class="btn btn-sm mc-full" @click="openWizard"><TerminalOutline />生成配置片段</button>
          </div>

          <div class="card mc-card">
            <div class="mc-card-h">
              <b>客户端</b>
              <span>{{ clients.length }} 个</span>
            </div>
            <button v-for="c in clients" :key="c.id" class="mc-client" @click="openClient(c)">
              <span class="mc-dot" :class="STATUS_META[c.status].tone" />
              <span class="mc-client-main">
                <b>{{ c.name }}</b>
                <span class="mc-client-sub">
                  {{ c.status === 'never' ? '还没连过' : `${c.calls24h} 次 / 24h · ${fmtAgo(c.lastMinAgo)}` }}
                </span>
              </span>
              <span class="mc-scopes">
                <i v-for="s in c.scopes.slice(0, 2)" :key="s" :class="{ w: s.endsWith(':write') }">{{ scopeShort(s) }}</i>
                <i v-if="c.scopes.length > 2">+{{ c.scopes.length - 2 }}</i>
              </span>
            </button>
            <p v-if="!clients.length" class="mc-card-note">还没有客户端。接一个之后这里会显示它的调用量和权限。</p>
          </div>

          <div class="card mc-card">
            <div class="mc-card-h">
              <b>权限边界</b>
            </div>
            <ul class="mc-rules">
              <li><b>写操作进审计</b><span>每一次 create / update / delete 都记下令牌、客户端和时间。</span></li>
              <li><b>令牌分开给</b><span>查询用一个只读令牌，需要改东西时再换一个带写权限的。</span></li>
              <li><b>按令牌限流</b><span>单个令牌 60 次/分钟；超了返回 429，不会拖垮后台。</span></li>
            </ul>
          </div>
          </template>
        </aside>
      </div>
    </div>

    <!-- 工具详情 -->
    <AuroraDrawer
      v-if="sel"
      :show="true"
      size="lg"
      :title="sel.label"
      :tone="sel.kind === 'write' ? 'warn' : 'info'"
      @update:show="(v: boolean) => !v && (selName = null)"
    >
      <template #icon><TerminalOutline /></template>
      <template #tags>
        <span class="mc-chip" :class="KIND_META[sel.kind].tone">{{ KIND_META[sel.kind].label }}</span>
        <span class="mc-chip muted">{{ GROUPS[sel.group].label }}</span>
        <span v-if="!isExposed(sel, !!readonly)" class="mc-chip danger">只读模式下不暴露</span>
      </template>
      <template #subtitle>
        <code>{{ sel.name }}</code> · 24 小时调用 {{ sel.calls24h }} 次 · 最近 {{ fmtAgo(sel.lastMinAgo) }}
      </template>
          <div v-if="sel.example" class="mc-quote">
            <span>在客户端里这样说</span>
            <b>「{{ sel.example }}」</b>
          </div>

          <section class="mc-sec">
            <h4>做什么</h4>
            <p class="mc-desc">{{ sel.desc }}</p>
          </section>

          <section class="mc-sec">
            <h4>参数<em>{{ sel.params.length ? `${sel.params.length} 个` : '不需要参数' }}</em></h4>
            <div v-if="sel.params.length" class="mc-table">
              <div class="mc-tr mc-th">
                <span>名称</span>
                <span>类型</span>
                <span>说明</span>
              </div>
              <div v-for="p in sel.params" :key="p.name" class="mc-tr">
                <span class="mc-td-name">
                  <code>{{ p.name }}</code>
                  <i v-if="p.required" class="mc-req">必填</i>
                </span>
                <span class="mc-td-type">{{ p.type }}</span>
                <span class="mc-td-desc">{{ p.desc }}</span>
              </div>
            </div>
            <p v-else class="mc-sec-note">这个工具不需要任何参数，直接调用即可。</p>
          </section>

          <section class="mc-sec">
            <h4>返回</h4>
            <pre class="mc-code">{{ sel.returns }}</pre>
          </section>

          <section class="mc-sec">
            <h4>需要的权限</h4>
            <div class="mc-scope-row">
              <code>{{ sel.scope }}</code>
              <span>{{ SCOPE_LABEL[sel.scope] || sel.scope }}</span>
            </div>
            <p v-if="sel.kind !== 'read'" class="mc-warn">
              <WarningOutline />
              这是写操作。模型调用它不需要二次确认——如果不想让它改，把客户端的令牌换成只读的。
            </p>
          </section>
      <template #foot>
        <AButton @click="copy(sel.name, '工具名')"><CopyOutline />复制工具名</AButton>
        <span class="mc-foot-gap" />
        <AButton variant="primary" @click="selName = null">知道了</AButton>
      </template>
    </AuroraDrawer>

    <!-- 客户端管理 -->
    <AppModal
      v-if="manage"
      :title="manage.name"
      :subtitle="`令牌 ${manage.tokenPrefix}… · ${manage.ua}`"
      :icon="CubeOutline"
      :tone="manage.status === 'error' ? 'danger' : 'accent'"
      size="md"
      :busy="revokeBusy || testBusy"
      @close="manage = null"
    >
      <div class="mc-mrow">
        <div><span>状态</span><b class="mc-chip" :class="STATUS_META[manage.status].tone">{{ STATUS_META[manage.status].label }}</b></div>
        <div><span>24 小时调用</span><b>{{ manage.calls24h }} 次<template v-if="manage.fails24h"> · 失败 {{ manage.fails24h }}</template></b></div>
        <div><span>最近一次</span><b>{{ fmtAgo(manage.lastMinAgo) }}</b></div>
      </div>

      <div class="mc-perm">
        <span>这个令牌能做什么</span>
        <div class="mc-perm-list">
          <i v-for="s in manage.scopes" :key="s" :class="{ w: s.endsWith(':write') }">{{ SCOPE_LABEL[s] || s }}</i>
          <i v-if="!manage.scopes.length" class="none">没有任何权限</i>
        </div>
      </div>

      <div v-for="r in manageRisks" :key="r.key" class="mc-risk" :class="r.tone">
        <b>{{ r.label }}</b>
        <p>{{ r.detail }}</p>
      </div>

      <div class="mc-tools-mini">
        <span>它能调用的工具</span>
        <div>
          <code v-for="t in allowedTools" :key="t.name" :class="{ off: !isExposed(t, !!readonly) }">{{ t.name }}</code>
          <em v-if="!allowedTools.length">没有</em>
        </div>
      </div>

      <div class="mc-perm" style="margin-top: 10px">
        <span>吊销前确认当前登录密码</span>
        <input
          v-model="managePwd"
          class="mc-select"
          type="password"
          autocomplete="current-password"
          placeholder="当前登录密码（吊销是高风险操作）"
          style="width: 100%; margin-top: 6px"
        />
      </div>

      <template #foot>
        <AButton
          variant="danger"
          :loading="revokeBusy"
          :disabled="revokeBusy || testBusy"
          @click="revoke(manage)"
        >
          <TrashOutline />吊销令牌
        </AButton>
        <span class="left" />
        <AButton :loading="testBusy" :disabled="testBusy || revokeBusy" @click="testClient(manage)">
          <PlayOutline />测一下
        </AButton>
        <AButton variant="primary" :disabled="revokeBusy || testBusy" @click="manage = null">关闭</AButton>
      </template>
    </AppModal>

    <!-- 接入向导 -->
    <AppModal
      v-if="wizard"
      title="接入客户端"
      subtitle="三步：选客户端、选令牌、把这段粘进去"
      :icon="TerminalOutline"
      size="lg"
      :busy="addBusy"
      @close="wizard = false"
    >
      <div class="mc-step">
        <span class="mc-step-n">1</span>
        <div class="mc-step-b">
          <b>用哪个客户端</b>
          <div class="mc-picks">
            <button v-for="k in CLIENT_KINDS" :key="k" :class="{ on: wKind === k }" @click="wKind = k">
              {{ CLIENT_META[k].label }}
            </button>
          </div>
        </div>
      </div>

      <div class="mc-step">
        <span class="mc-step-n">2</span>
        <div class="mc-step-b">
          <b>用哪个令牌</b>
          <select v-model.number="wTokenId" class="mc-select">
            <option :value="0">新建一个只读令牌（推荐）</option>
            <option v-for="c in clients" :key="c.id" :value="c.id">
              {{ c.tokenName }}（{{ c.scopes.map(scopeShort).join(' / ') }}）
            </option>
          </select>
          <p class="mc-step-hint">
            {{ wTokenId === 0
              ? '新建令牌默认给只读业务作用域 + mcp 标记，模型只能查不能改；创建时需要重输当前登录密码。'
              : `注意：这个令牌带着 ${tokenWrites} 项写权限，粘进去之后模型可以直接改线上解析。已有令牌不返回明文，只能做连通性测试。` }}
          </p>
          <div v-if="wTokenId === 0" class="input" style="margin-top: 8px">
            <input
              v-model="wPassword"
              type="password"
              autocomplete="current-password"
              placeholder="当前登录密码（创建令牌必须验证）"
              :disabled="addBusy"
            />
          </div>
        </div>
      </div>

      <div class="mc-step">
        <span class="mc-step-n">3</span>
        <div class="mc-step-b">
          <b>粘到这里</b>
          <p class="mc-step-hint">{{ CLIENT_META[wKind].where }}</p>
          <div class="mc-path">
            <code>{{ CLIENT_META[wKind].path }}</code>
            <button class="mc-copy" @click="copy(CLIENT_META[wKind].path, '配置路径')"><CopyOutline /></button>
          </div>
          <div class="mc-snippet">
            <pre>{{ snippet }}</pre>
            <button class="mc-copy abs" title="复制配置" @click="copy(snippet, '配置片段')"><CopyOutline /></button>
          </div>
          <p v-if="wIssued" class="mc-step-hint" style="color: var(--ok)">
            令牌已创建（明文只显示这一次）：{{ wIssued.name }} · 当前可见 {{ wIssued.tools }} 个工具。关闭弹窗后无法再查看完整令牌。
          </p>
        </div>
      </div>

      <p class="mc-wizard-note">
        粘完<b>重启客户端</b>即可连上。新建令牌时片段里是真实明文（只显示这一次）；选择已有令牌时只能测试连通性，明文需到「集成与 API」轮换后重新复制。
      </p>

      <template #foot>
        <span class="left" />
        <AButton :disabled="addBusy" @click="wizard = false">{{ wIssued ? '完成' : '取消' }}</AButton>
        <AButton v-if="!wIssued" :loading="addBusy" :disabled="addBusy" @click="addClient">
          <PlayOutline />{{ wTokenId > 0 ? '测试连通性' : '添加并验证' }}
        </AButton>
        <AButton variant="primary" :disabled="addBusy" @click="copy(snippet, '配置片段')">
          <CopyOutline />复制配置
        </AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  AddOutline,
  AlertCircleOutline,
  CheckmarkCircleOutline,
  ChevronForwardOutline,
  CloseOutline,
  CodeSlashOutline,
  CopyOutline,
  CubeOutline,
  FlashOutline,
  LockClosedOutline,
  PlayOutline,
  RefreshOutline,
  SearchOutline,
  TerminalOutline,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import { vSheet } from '../sheet';
import { vRow } from '../a11y';
import {
  CLIENT_META,
  GROUPS,
  KIND_META,
  SCOPE_LABEL,
  STATUS_META,
  briefOf,
  configOf,
  fmtAgo,
  isExposed,
  hasScope,
  riskOf,
  tokenInSnippet,
  type ClientKind,
  type McpClient,
  type McpOverview,
  type McpTool,
  type ToolGroup,
} from '../mcp';

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const roBusy = ref(false);
const testBusy = ref(false);
const revokeBusy = ref(false);
const addBusy = ref(false);
const o = ref<McpOverview | null>(null);
const kindFilter = ref<'all' | 'read' | 'write' | 'danger'>('all');
const kw = ref('');
const selName = ref<string | null>(null);
const manage = ref<McpClient | null>(null);
const wizard = ref(false);
const wKind = ref<ClientKind>('claude');
const wTokenId = ref(0);
const wPassword = ref('');
const wIssued = ref<{ id: number; token: string; name: string; tools: number } | null>(null);
const managePwd = ref('');

const FILTERS = [
  { key: 'all' as const, label: '全部' },
  { key: 'read' as const, label: '只读' },
  { key: 'write' as const, label: '会改' },
  { key: 'danger' as const, label: '会删' },
];

const CLIENT_KINDS: ClientKind[] = ['claude', 'cursor', 'cline', 'custom'];

const tools = computed<McpTool[]>(() => o.value?.tools || []);
const clients = computed<McpClient[]>(() => o.value?.clients || []);
const kpi = computed(() => o.value?.kpi);
const endpoint = computed(() => o.value?.endpoint || '');
const readonly = computed(() => !!o.value?.readonly);

const sel = computed<McpTool | null>(() => tools.value.find((t) => t.name === selName.value) || null);
const brief = computed(() => (o.value ? briefOf(clients.value, tools.value, readonly.value) : null));

const readCount = computed(() => tools.value.filter((t) => t.kind === 'read').length);
const writeCount = computed(() => tools.value.filter((t) => t.kind === 'write').length);
const dangerCount = computed(() => tools.value.filter((t) => t.kind === 'danger').length);
const exposedCount = computed(() => tools.value.filter((t) => isExposed(t, readonly.value)).length);
const errorCount = computed(() => clients.value.filter((c) => c.status === 'error').length);

const visibleGroups = computed<{ key: ToolGroup; tools: McpTool[] }[]>(() => {
  const k = kw.value.trim().toLowerCase();
  const list = tools.value.filter((t) => {
    if (kindFilter.value === 'write' && t.kind === 'read') return false;
    if (kindFilter.value !== 'all' && kindFilter.value !== 'write' && t.kind !== kindFilter.value) return false;
    if (!k) return true;
    return `${t.name} ${t.label} ${t.desc}`.toLowerCase().includes(k);
  });
  return (Object.keys(GROUPS) as ToolGroup[])
    .map((key) => ({ key, tools: list.filter((t) => t.group === key) }))
    .filter((g) => g.tools.length > 0);
});

const manageRisks = computed(() => (manage.value ? riskOf(manage.value, tools.value) : []));

const allowedTools = computed(() => {
  if (!manage.value) return [];
  return tools.value.filter((t) => hasScope(manage.value!, t.scope));
});

const tokenWrites = computed(() => {
  const c = clients.value.find((x) => x.id === wTokenId.value);
  return c ? c.scopes.filter((s) => s === '*' || s === 'write' || s.endsWith(':write')).length : 0;
});

const wToken = computed(() => {
  if (wIssued.value) return wIssued.value.token;
  const c = clients.value.find((x) => x.id === wTokenId.value);
  return tokenInSnippet(c ? c.tokenPrefix : 'dnsmgr_new');
});

const snippet = computed(() => configOf(wKind.value, endpoint.value, wToken.value));

function scopeShort(s: string): string {
  const [mod, act] = String(s || '').split(':');
  const name: Record<string, string> = {
    dns: '解析记录', cdn: 'CDN', cert: '证书', deploy: '部署', monitor: '监控',
    schedule: '定时', users: '日志', audit: '审计', jobs: '任务', general: '总览',
  };
  if (mod === '*') return '全部';
  if (!name[mod]) return s;
  if (act === 'write') return `写${name[mod]}`;
  if (act === 'read') return `读${name[mod]}`;
  return `${name[mod]}全部`;
}

async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res: any = await api('GET', '/mcp/overview', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    o.value = (res?.data ?? res) as McpOverview;
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error(`刷新 MCP 数据失败：${e?.message || '请稍后重试'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

function briefGo() {
  if (brief.value?.focus) {
    const c = clients.value.find((x) => x.id === brief.value!.focus);
    if (c) manage.value = c;
    return;
  }
  if (!clients.value.length) {
    openWizard();
    return;
  }
  kindFilter.value = 'all';
  kw.value = '';
}

function openWizard() {
  wKind.value = 'claude';
  wTokenId.value = 0;
  wPassword.value = '';
  wIssued.value = null;
  wizard.value = true;
}

function openClient(c: McpClient) {
  managePwd.value = '';
  manage.value = c;
}

async function toggleReadonly() {
  if (roBusy.value) return;
  const next = !readonly.value;
  roBusy.value = true;
  try {
    const res: any = await api('POST', '/mcp/readonly', { readonly: next });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '切换失败');
    await load(true);
    appToast.ok(next ? '已开启只读模式，写操作不再暴露给客户端' : '已关闭只读模式，写操作重新暴露');
  } catch (e: any) {
    appToast.error(`${next ? '开启' : '关闭'}只读模式失败：${e?.message || '请稍后重试'}`);
  } finally {
    roBusy.value = false;
  }
}

async function testClient(c: McpClient) {
  if (testBusy.value) return;
  testBusy.value = true;
  try {
    const res: any = await api('POST', '/mcp/test', { id: c.id });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '连接失败');
    await load(true);
    appToast.ok(`客户端「${c.name}」连通性正常`);
  } catch (e: any) {
    appToast.error(`客户端「${c.name}」连通性测试失败：${e?.message || '请稍后重试'}`);
  } finally {
    testBusy.value = false;
  }
}

async function revoke(c: McpClient) {
  if (revokeBusy.value) return;
  revokeBusy.value = true;
  try {
    const res: any = await api('POST', '/mcp/revoke', { id: c.id, password: managePwd.value });
    if (res?.code !== 0 && res?.code !== undefined) {
      appToast.error(`吊销客户端「${c.name}」失败：${res?.msg || '请检查登录密码后重试'}`);
      return;
    }
    managePwd.value = '';
    manage.value = null;
    await load(true);
    appToast.ok(`已吊销客户端「${c.name}」的令牌`);
  } catch (e: any) {
    appToast.error(`吊销客户端「${c.name}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    revokeBusy.value = false;
  }
}

async function addClient() {
  if (addBusy.value) return;
  addBusy.value = true;
  try {
    if (wTokenId.value > 0) {
      const existing = clients.value.find((x) => x.id === wTokenId.value);
      const label = existing?.tokenName || existing?.name || '所选令牌';
      const res: any = await api('POST', '/mcp/test', { id: wTokenId.value });
      if (res?.code !== 0 && res?.code !== undefined) {
        appToast.error(`测试令牌「${label}」连通性失败：${res?.msg || '请稍后重试'}`);
        return;
      }
      wizard.value = false;
      await load(true);
      appToast.ok(`令牌「${label}」连通性正常`);
      return;
    }
    const res: any = await api('POST', '/mcp/client/add', { kind: wKind.value, password: wPassword.value });
    if (res?.code !== 0 && res?.code !== undefined) {
      appToast.error(`添加 ${CLIENT_META[wKind.value].label} 客户端失败：${res?.msg || '请检查登录密码后重试'}`);
      return;
    }
    const d = res?.data || {};
    wIssued.value = { id: Number(d.id || 0), token: String(d.token || ''), name: String(d.name || ''), tools: Number(d.tools || 0) };
    wPassword.value = '';
    await load(true);
    appToast.ok(`已添加客户端「${wIssued.value.name || CLIENT_META[wKind.value].label}」，令牌明文只显示这一次`);
  } catch (e: any) {
    appToast.error(`接入客户端失败：${e?.message || '请稍后重试'}`);
  } finally {
    addBusy.value = false;
  }
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    appToast.ok(`${what}已复制`);
  } catch {
    appToast.error(`复制${what}失败：浏览器不允许写剪贴板，请手动选中复制`);
  }
}

onMounted(() => load());
</script>

<style scoped>
.mc-page {
  padding-bottom: 8px;
}

/* ---------------- 结论带 ---------------- */
.mc-brief {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
  border-radius: var(--r-md);
  border: 1px solid color-mix(in srgb, var(--ok) 26%, transparent);
  background: color-mix(in srgb, var(--ok) 6%, var(--surface));
}
.mc-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 7%, var(--surface));
}
.mc-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.mc-brief-ico {
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: color-mix(in srgb, var(--ok) 14%, transparent);
}
.mc-brief.warn .mc-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
}
.mc-brief.danger .mc-brief-ico {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}
.mc-brief-ico svg {
  width: 15px;
  height: 15px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
}
.mc-brief.warn .mc-brief-ico svg {
  stroke: var(--warn);
}
.mc-brief.danger .mc-brief-ico svg {
  stroke: var(--danger);
}
.mc-brief-t {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mc-brief-t b {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.mc-brief-t span {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-3);
}
.mc-brief-go {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 5px 9px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 11px;
  color: var(--text-2);
  cursor: pointer;
}
.mc-brief-go:hover {
  color: var(--text);
  border-color: var(--line-3);
}
.mc-brief-go svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}

/* ---------------- 布局 ---------------- */
.mc-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 282px;
  gap: 16px;
  align-items: start;
}
.mc-main {
  min-width: 0;
}

.mc-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.mc-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.mc-seg button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  font-size: 11.5px;
  color: var(--text-3);
  cursor: pointer;
  white-space: nowrap;
}
.mc-seg button:hover {
  color: var(--text);
}
.mc-seg button.on {
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.18);
}
.mc-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 0 4px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--warn) 16%, transparent);
  color: var(--warn);
}
.mc-search {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  height: 30px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.mc-search svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
}
.mc-search input {
  width: 150px;
  border: 0;
  background: transparent;
  font-size: 11.5px;
  color: var(--text);
  outline: none;
}
.mc-search input::placeholder {
  color: var(--text-4);
}
.mc-search-x {
  border: 0;
  background: transparent;
  padding: 0;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.mc-search-x svg {
  width: 11px;
  height: 11px;
}

.mc-ro-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  margin-bottom: 10px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--info) 26%, transparent);
  background: color-mix(in srgb, var(--info) 5%, transparent);
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-2);
}
.mc-ro-note svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: var(--info);
  fill: none;
  stroke-width: 2;
}
.mc-ro-note code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text);
}
.mc-ro-note button {
  margin-left: auto;
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--line-2);
  background: transparent;
  font-size: 10px;
  color: var(--text-2);
  cursor: pointer;
}

/* ---------------- 工具分组 ---------------- */
.mc-groups {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.mc-group-h {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 7px;
}
.mc-kicker {
  font-family: var(--font-mono);
  font-size: 8px;
  letter-spacing: 0.12em;
  color: var(--text-4);
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.mc-group-h b {
  font-size: 11.5px;
  font-weight: 600;
  margin-left: 2px;
}
.mc-group-desc {
  font-size: 10px;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.mc-group-h em {
  margin-left: auto;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}

.mc-tools {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mc-tool {
  display: grid;
  grid-template-columns: 176px minmax(0, 1fr) 68px;
  gap: 12px;
  align-items: center;
  padding: 9px 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-1) ease, background var(--dur-1) ease;
}
.mc-tool:hover {
  border-color: var(--line-3);
  background: var(--surface-2);
}
.mc-tool.off {
  opacity: 0.42;
}
.mc-tool.k-danger {
  border-left: 2px solid color-mix(in srgb, var(--danger) 55%, transparent);
}
.mc-tool-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}
.mc-tool-name code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text);
  letter-spacing: -0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}
.mc-chip {
  flex: 0 0 auto;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 9px;
  font-family: var(--font-mono);
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
  white-space: nowrap;
}
.mc-chip.muted {
  color: var(--text-3);
}
.mc-chip.warn {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.mc-chip.danger {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
}
.mc-chip.ok {
  background: color-mix(in srgb, var(--ok) 13%, transparent);
  color: var(--ok);
}
.mc-tool-body {
  min-width: 0;
}
.mc-tool-body b {
  display: block;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.35;
}
.mc-tool-body p {
  margin: 3px 0 0;
  font-size: 10px;
  line-height: 1.45;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
}
.mc-tool-stat {
  text-align: right;
}
.mc-tool-stat b {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
}
.mc-tool-stat b.zero {
  color: var(--text-4);
  font-weight: 400;
}
.mc-tool-stat span {
  display: block;
  font-size: 8.5px;
  color: var(--text-4);
  margin-top: 1px;
}

/* ---------------- 右栏 ---------------- */
.mc-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.mc-card {
  padding: 13px 14px;
}
.mc-card-h {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.mc-card-h b {
  font-size: 11.5px;
  font-weight: 600;
}
.mc-card-h span {
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.mc-card-note {
  margin: 8px 0 0;
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-4);
}

.mc-endpoint {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
}
.mc-endpoint code {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mc-copy {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  cursor: pointer;
  color: var(--text-4);
}
.mc-copy:hover {
  background: color-mix(in srgb, var(--text) 8%, transparent);
  color: var(--text);
}
.mc-copy svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.mc-copy.abs {
  position: absolute;
  top: 7px;
  right: 7px;
  background: color-mix(in srgb, var(--surface) 80%, transparent);
}

.mc-ro {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line-2);
}
.mc-ro > div {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.mc-ro b {
  font-size: 10.5px;
  font-weight: 500;
}
.mc-ro span {
  font-size: 9px;
  color: var(--text-4);
}
.mc-sw {
  flex: 0 0 auto;
  width: 30px;
  height: 17px;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--line-3);
  background: color-mix(in srgb, var(--text) 10%, transparent);
  cursor: pointer;
  transition: background var(--dur-1) ease, border-color var(--dur-1) ease;
}
.mc-sw i {
  display: block;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--text-3);
  transition: transform var(--dur-1) ease, background var(--dur-1) ease;
}
.mc-sw.on {
  background: color-mix(in srgb, var(--accent) 26%, transparent);
  border-color: color-mix(in srgb, var(--accent) 50%, transparent);
}
.mc-sw.on i {
  transform: translateX(13px);
  background: var(--accent);
}
.mc-full {
  width: 100%;
  justify-content: center;
  margin-top: 10px;
}

.mc-client {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 0;
  border: 0;
  border-top: 1px solid var(--line-2);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.mc-client:first-of-type {
  border-top: 0;
  padding-top: 0;
}
.mc-client:hover .mc-client-main b {
  color: var(--accent);
}
.mc-dot {
  width: 6px;
  height: 6px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--text-4);
}
.mc-dot.ok {
  background: var(--ok);
}
.mc-dot.danger {
  background: var(--danger);
}
.mc-dot.muted {
  background: var(--text-4);
}
.mc-client-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.mc-client-main b {
  font-size: 11px;
  font-weight: 500;
  transition: color var(--dur-1) ease;
}
.mc-client-sub {
  font-size: 9px;
  color: var(--text-4);
}
.mc-scopes {
  display: flex;
  gap: 3px;
  flex: 0 0 auto;
}
.mc-scopes i {
  font-style: normal;
  font-size: 8.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
  white-space: nowrap;
}
.mc-scopes i.w {
  background: color-mix(in srgb, var(--warn) 13%, transparent);
  color: var(--warn);
}

.mc-rules {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.mc-rules li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
}
.mc-rules b {
  font-size: 10.5px;
  font-weight: 500;
}
.mc-rules span {
  font-size: 9.5px;
  line-height: 1.55;
  color: var(--text-4);
}

/* ---------------- 抽屉 ---------------- */
/* 头部交给 AuroraDrawer，这里只留内容块 */

.mc-quote {
  padding: 10px 12px;
  margin-bottom: 16px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}
.mc-quote span {
  display: block;
  font-size: 9px;
  letter-spacing: 0.04em;
  color: var(--text-4);
  margin-bottom: 3px;
}
.mc-quote b {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.5;
}

.mc-sec {
  margin-bottom: 16px;
}
.mc-sec h4 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 7px;
  font-size: 11px;
  font-weight: 600;
}
.mc-sec h4 em {
  font-style: normal;
  font-size: 9.5px;
  font-weight: 400;
  color: var(--text-4);
  margin-left: auto;
}
.mc-desc {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--text-2);
}

.mc-table {
  border-radius: 10px;
  border: 1px solid var(--line-2);
  overflow: hidden;
}
.mc-tr {
  display: grid;
  grid-template-columns: 120px 58px minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
  padding: 6px 10px;
  font-size: 10.5px;
  border-top: 1px solid var(--line-2);
}
.mc-tr:first-child {
  border-top: 0;
}
.mc-tr.mc-th {
  padding: 5px 10px;
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.mc-td-name {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.mc-td-name code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text);
}
.mc-req {
  font-style: normal;
  font-size: 8px;
  padding: 0 3px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.mc-td-type {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
}
.mc-td-desc {
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-3);
}

.mc-code {
  margin: 0;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: 9.5px;
  line-height: 1.65;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-word;
}
.mc-scope-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 10.5px;
  color: var(--text-3);
}
.mc-scope-row code {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text);
}
.mc-warn {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 9px 0 0;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-2);
}
.mc-warn svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  stroke: var(--warn);
  fill: none;
  stroke-width: 2;
  margin-top: 1px;
}
.mc-sec-note {
  margin: 0;
  font-size: 9.5px;
  color: var(--text-4);
}
.mc-foot-gap {
  flex: 1;
}

/* ---------------- 客户端弹窗 ---------------- */
.mc-mrow {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 1px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--line-2);
  margin-bottom: 14px;
}
.mc-mrow > div {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  background: var(--surface);
}
.mc-mrow span {
  font-size: 9px;
  color: var(--text-4);
}
.mc-mrow b {
  font-size: 11px;
  font-weight: 500;
}
.mc-mrow b.mc-chip {
  align-self: flex-start;
  font-size: 9.5px;
}
.mc-perm {
  margin-bottom: 12px;
}
.mc-perm > span {
  font-size: 9.5px;
  color: var(--text-4);
}
.mc-perm-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}
.mc-perm-list i {
  font-style: normal;
  font-size: 9.5px;
  padding: 2px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
}
.mc-perm-list i.w {
  background: color-mix(in srgb, var(--warn) 13%, transparent);
  color: var(--warn);
}
.mc-perm-list i.none {
  color: var(--text-4);
}
.mc-risk {
  padding: 8px 10px;
  margin-bottom: 6px;
  border-radius: 9px;
  border-left: 2px solid var(--line-3);
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.mc-risk.warn {
  border-left-color: color-mix(in srgb, var(--warn) 70%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
}
.mc-risk.danger {
  border-left-color: color-mix(in srgb, var(--danger) 70%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.mc-risk b {
  font-size: 10.5px;
  display: block;
}
.mc-risk p {
  margin: 3px 0 0;
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.mc-tools-mini {
  margin-top: 10px;
}
.mc-tools-mini > span {
  font-size: 9.5px;
  color: var(--text-4);
}
.mc-tools-mini > div {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}
.mc-tools-mini code {
  font-family: var(--font-mono);
  font-size: 9px;
  padding: 2px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
}
.mc-tools-mini code.off {
  text-decoration: line-through;
  color: var(--text-4);
}
.mc-tools-mini em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}

/* ---------------- 接入向导 ---------------- */
.mc-step {
  display: flex;
  gap: 10px;
  margin-bottom: 14px;
}
.mc-step-n {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--line-3);
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-3);
  margin-top: 1px;
}
.mc-step-b {
  flex: 1;
  min-width: 0;
}
.mc-step-b > b {
  display: block;
  font-size: 11.5px;
  font-weight: 600;
  margin-bottom: 6px;
}
.mc-picks {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}
.mc-picks button {
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: transparent;
  font-size: 10.5px;
  color: var(--text-3);
  cursor: pointer;
}
.mc-picks button.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  color: var(--text);
}
.mc-select:focus {
  outline: none;
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}
.mc-select {
  width: 100%;
  height: 31px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 11px;
  color: var(--text);
  outline: none;
}
.mc-step-hint {
  margin: 5px 0 0;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-3);
}
.mc-path {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  margin-top: 6px;
}
.mc-path code {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mc-snippet {
  position: relative;
  margin-top: 6px;
}
.mc-snippet pre {
  margin: 0;
  padding: 9px 34px 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 168px;
  overflow: auto;
}
.mc-wizard-note {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--text) 3%, transparent);
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-3);
}

/* ---------------- 首屏镜像骨架 / 错误态 ---------------- */
.mc-brief--mirror { border-color: var(--line); background: var(--surface); }
.mc-m-bico { width: 28px; height: 28px; border-radius: 9px; flex: 0 0 auto; }
.mc-m-btitle { display: block; width: 44%; height: 12px; border-radius: 6px; }
.mc-m-bsub { display: block; width: 70%; height: 9px; border-radius: 4px; margin-top: 4px; }
.mc-m-bbtn { width: 96px; height: 26px; border-radius: 8px; flex: 0 0 auto; }
.mc-m-klabel { display: inline-block; width: 56px; height: 10px; border-radius: 5px; }
.mc-m-kpi { display: inline-block; width: 52px; height: 21px; border-radius: 6px; vertical-align: middle; }
.mc-m-kpid { display: inline-block; width: 74%; height: 9px; border-radius: 5px; margin-top: 3px; }
.mc-m-kicker { display: inline-block; width: 42px; height: 9px; border-radius: 4px; flex: 0 0 auto; }
.mc-m-gname { display: inline-block; width: 78px; height: 12px; border-radius: 5px; flex: 0 0 auto; }
.mc-m-gdesc { display: inline-block; width: 46%; height: 9px; border-radius: 4px; flex: 1; }
.mc-tool--mirror { cursor: default; }
.mc-m-code { width: 52%; height: 11px; border-radius: 4px; }
.mc-m-kind { width: 32px; height: 16px; border-radius: 5px; flex: 0 0 auto; }
.mc-m-label { display: block; width: 40%; height: 11px; border-radius: 5px; }
.mc-m-desc { display: block; width: 82%; height: 9px; border-radius: 4px; margin-top: 5px; }
.mc-m-stat { display: inline-block; width: 24px; height: 12px; border-radius: 4px; }
.mc-m-statxs { display: block; width: 38px; height: 8px; border-radius: 4px; margin-top: 4px; margin-left: auto; }
.mc-card--mirror { cursor: default; }
.mc-m-cardh { display: inline-block; width: 68px; height: 12px; border-radius: 5px; }
.mc-m-line { display: block; width: 88%; height: 10px; border-radius: 5px; margin-top: 9px; }
.mc-m-line.short { width: 56%; }
.mc-loaderr { border-radius: var(--r-lg); padding: 46px 20px; }
.mc-loaderr > svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.mc-loaderr b { font-size: 13.5px; color: var(--text); }
.mc-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 460px; }

/* ---------------- 响应式 ---------------- */
@media (min-width: 901px) {
  .kpi-row {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 1280px) {
  .mc-split {
    grid-template-columns: minmax(0, 1fr) 262px;
  }
  .mc-tool {
    grid-template-columns: 156px minmax(0, 1fr) 60px;
  }
}

@media (max-width: 1100px) {
  .mc-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .mc-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .mc-side > .mc-card:last-child {
    grid-column: 1 / -1;
  }
}

@media (max-width: 900px) {
  .mc-tool {
    grid-template-columns: minmax(0, 1fr) 60px;
    grid-template-areas:
      'name stat'
      'body body';
    row-gap: 4px;
  }
  .mc-tool-name {
    grid-area: name;
    justify-content: flex-start;
  }
  .mc-tool-name code {
    flex: 0 1 auto;
  }
  .mc-tool-body {
    grid-area: body;
  }
  .mc-tool-stat {
    grid-area: stat;
  }
  .mc-tool-body p {
    -webkit-line-clamp: 2;
  }
}

@media (max-width: 760px) {
  .mc-page {
    padding: 0;
  }
  .mc-brief {
    align-items: flex-start;
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .mc-brief-t {
    flex: 1 1 calc(100% - 40px);
  }
  .mc-brief-go {
    margin-left: 40px;
  }
  .kpi .v {
    font-size: 22px;
  }
  .kpi {
    padding: 12px 13px;
  }
  .mc-bar {
    flex-wrap: wrap;
  }
  .mc-seg {
    width: 100%;
    overflow-x: auto;
  }
  .mc-seg button {
    flex: 1;
    justify-content: center;
  }
  .mc-search {
    margin-left: 0;
    width: 100%;
  }
  .mc-search input {
    width: 100%;
  }
  .mc-side {
    display: flex;
  }
  .mc-group-desc {
    display: none;
  }
  .mc-mrow {
    grid-template-columns: 1fr 1fr;
  }
  .mc-mrow > div:last-child {
    grid-column: 1 / -1;
  }
  .mc-tr {
    grid-template-columns: 100px 50px minmax(0, 1fr);
    gap: 6px;
    padding: 6px 8px;
  }
}
</style>
