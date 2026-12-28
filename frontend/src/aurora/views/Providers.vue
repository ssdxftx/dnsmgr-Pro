<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />服务商 / 全部账户</div>
        <h1>服务商与凭据</h1>
        <p>一个账户只录入一次，按能力复用。解析、加速、证书、部署不再各自维护一套账号。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load">
          <RefreshOutline />重新加载
        </AButton>
        <AuroraMenu :options="addOptions" @select="onAdd">
          <AButton variant="primary"><AddOutline />添加服务商</AButton>
        </AuroraMenu>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><ServerOutline />账户总数</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b pr-m-num" /><template v-else>{{ accounts.length }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b pr-m-desc" /><template v-else>{{ providersCount }} 个服务商 · {{ privateCount }} 个私有</template></div>
      </div>
      <div class="kpi">
        <div class="l"><CheckmarkCircleOutline />凭据健康</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b pr-m-num" />
          <template v-else>{{ healthyCount }} <small>/ {{ accounts.length }}</small></template>
        </div>
        <div class="d"><span v-if="firstLoading" class="sk-b pr-m-desc" /><template v-else>{{ healthHint }}</template></div>
      </div>
      <div class="kpi">
        <div class="l"><LayersOutline />能力覆盖</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b pr-m-num" />
          <template v-else>{{ capCoverage }} <small>/ 4</small></template>
        </div>
        <div class="d"><span v-if="firstLoading" class="sk-b pr-m-desc" /><template v-else>解析 · 加速 · 证书 · 部署</template></div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />最近接入</div>
        <div class="v" style="font-size: 20px">
          <span v-if="firstLoading" class="sk-b pr-m-num" />
          <template v-else>{{ latestAdded }}</template>
        </div>
        <div class="d"><span v-if="firstLoading" class="sk-b pr-m-desc" /><template v-else>按账户创建时间</template></div>
      </div>
    </div>

    <div class="capbar" :aria-busy="firstLoading ? 'true' : undefined">
      <template v-if="firstLoading">
        <span v-for="n in 6" :key="n" class="cap-pill pr-m-pill sk-b" />
      </template>
      <template v-else>
        <button
          v-for="c in capFilters"
          :key="c.key"
          class="cap-pill"
          :class="{ on: activeCap === c.key }"
          @click="setCap(c.key)"
        >
          {{ c.label }} <span class="c">{{ c.count }}</span>
        </button>
      </template>
    </div>

    <div class="toolbar">
      <div class="input grow">
        <SearchOutline />
        <input v-model="kw" placeholder="搜索账户名称、服务商或备注…" />
      </div>
      <button class="btn btn-sm" @click="kw = ''">清空</button>
      <span class="dim" style="font-size: 11.5px; margin-left: auto">
        <span v-if="firstLoading" class="sk-b pr-m-count" />
        <template v-else>共 {{ filtered.length }} 个账户</template>
      </span>
    </div>

    <div v-if="firstLoading" class="provider-grid pr-mirror" aria-busy="true" aria-label="正在加载服务商账户">
      <div v-for="n in 6" :key="n" class="card pcard pr-m-card">
        <div class="pcard-top">
          <span class="sk-b pr-m-logo" />
          <div class="nm">
            <div class="n"><span class="sk-b pr-m-name" /></div>
            <div class="p"><span class="sk-b pr-m-sub" /></div>
          </div>
          <span class="sk-b pr-m-kebab" />
        </div>
        <div class="caps">
          <span class="sk-b pr-m-cap" />
          <span class="sk-b pr-m-cap sm" />
        </div>
        <div class="pstats">
          <div class="s"><span class="sk-b pr-m-stat" /><span class="sk-b pr-m-sl" /></div>
          <div class="s"><span class="sk-b pr-m-stat" /><span class="sk-b pr-m-sl" /></div>
          <div class="s"><span class="sk-b pr-m-stat" /><span class="sk-b pr-m-sl" /></div>
        </div>
        <div class="pcard-foot"><span class="sk-b pr-m-foot" /></div>
      </div>
    </div>

    <div v-else-if="loadError && !loadedOnce" class="card">
      <div class="pr-empty">
        <WarningOutline />
        <div>服务商账户加载失败</div>
        <span>请检查服务状态后重试；其它页面不受影响。</span>
        <AButton variant="primary" :loading="loading" @click="load">重新加载</AButton>
      </div>
    </div>

    <div v-else-if="!filtered.length" class="card">
      <div class="pr-empty">
        <ServerOutline />
        <div>{{ accounts.length ? '没有匹配的账户' : '还没有接入服务商' }}</div>
        <span>{{ accounts.length ? '换个关键词或能力筛选试试' : '接入后，域名、站点与证书会自动关联到这个账户' }}</span>
        <AButton v-if="!accounts.length" variant="primary" :disabled="loading" @click="onAdd('dns')">添加第一个账户</AButton>
      </div>
    </div>

    <div v-else class="provider-grid">
      <div
        v-for="a in filtered"
        :key="a.key"
        role="button"
        tabindex="0"
        v-row
        class="card pcard"
        :aria-label="`打开 ${a.name} 的账户工作台`"
        @click="selected = a"
        @keydown.enter="selected = a"
        @keydown.space.prevent="selected = a"
      >
        <div class="pcard-top">
          <div class="logo" :style="{ background: providerMeta(a.type).color }">{{ providerMeta(a.type).initial }}</div>
          <div class="nm">
            <div class="n">
              {{ a.name }}
              <span v-if="a.disabled" class="chip neutral pr-off">已停用</span>
            </div>
            <div class="p">{{ providerMeta(a.type).name }} · {{ visibilityLabel(a.visibility) }}<template v-if="a.members.length > 1"> · 已合并 {{ a.members.length }} 个来源</template></div>
          </div>
          <button class="icon-btn kebab" title="编辑账户" @click.stop="editFromCard(a)"><EllipsisHorizontalOutline /></button>
        </div>
        <div class="caps">
          <span v-for="cap in a.caps" :key="cap" class="chip" :class="CAP_META[cap].cls">{{ CAP_META[cap].label }}</span>
          <span v-if="!a.caps.length" class="chip neutral">未标注能力</span>
        </div>
        <div class="pstats">
          <div class="s"><div class="n tnum">{{ a.caps.length }}</div><div class="l">能力</div></div>
          <div class="s"><div class="n tnum">{{ hasDns(a) ? domainCount(a) : '—' }}</div><div class="l">域名</div></div>
          <div class="s"><div class="n tnum" style="font-size: 13px">{{ fmtDate(a.addtime) }}</div><div class="l">接入时间</div></div>
        </div>
        <div class="pcard-foot" :class="{ bad: (a.configError || a.probeFailing) && !a.disabled, off: a.disabled }">
          <i class="ok" />{{ footText(a) }}
        </div>
      </div>
    </div>

    <div class="pr-note">
      <InformationCircleOutline />
      <span>账户能力由接入类型自动确定。开启部署的证书账户也会出现在「部署通道」筛选中。</span>
    </div>

    <!-- 账户工作台：判断、影响范围、凭据状态、轮换 -->
    <AccountWorkbench
      v-if="selected"
      :account="selected"
      :fields="fieldsOf(selected)"
      :sources="impactSources"
      @close="selected = null"
      @edit="onEditFromWorkbench"
      @changed="onAccountChanged"
      @history="goHistory"
    />

    <!-- 新建 / 编辑账户 -->
    <AuroraDrawer
      v-if="editor"
      class="pr-overlay"
      :show="true"
      size="md"
      :meta="editor.mode === 'create' ? '' : `#${editor.id}`"
      :title="`${editor.mode === 'create' ? '接入' : '编辑'}${KIND_META[editor.kind].label}`"
      :subtitle="editor.mode === 'create' ? '同一账户只录入一次，按能力复用' : providerMeta(form.type).name"
      :accent="providerMeta(form.type || 'manual').color"
      @update:show="(v: boolean) => !v && closeEditor()"
      :busy="saving">
      <template #icon><b class="pr-ini">{{ providerMeta(form.type || 'manual').initial }}</b></template>

          <div class="field">
            <label>服务商<span class="req">*</span></label>
            <AuroraMenu
              :options="providerOptions"
              :disabled="editor.mode === 'edit'"
              style="display: block; width: 100%"
              @select="pickType"
            >
              <button class="control" type="button" style="width: 100%; justify-content: space-between" :disabled="editor.mode === 'edit'">
                <span :style="{ color: form.type ? 'var(--text)' : 'var(--text-4)' }">
                  {{ form.type ? providerMeta(form.type).name : '选择服务商' }}
                </span>
                <ChevronDownOutline style="width: 14px; height: 14px; stroke: var(--text-3)" />
              </button>
            </AuroraMenu>
            <div class="hint">
              {{ editor.mode === 'edit' ? '服务商类型创建后不可改，换厂商请新建账户' : KIND_META[editor.kind].tip }}
            </div>
          </div>

          <div class="field">
            <label>账户名称<span class="req">*</span></label>
            <div class="control">
              <input v-model="form.name" maxlength="40" :placeholder="KIND_META[editor.kind].namePh" />
            </div>
            <div class="hint">同名账户会被合并成一张卡片，用它区分「主账号」和「项目专用」</div>
          </div>

          <div v-if="schema.length" class="pr-schema">
            <div class="section-title" style="margin-bottom: 10px">凭据</div>
            <SchemaForm :schema="schema" :model="form.config" :errors="errors" narrow />
          </div>
          <div v-else class="pr-check">
            <InformationCircleOutline />
            <span>这个服务商没有可填写的凭据字段，保存后会以「待补充」状态出现在列表里。</span>
          </div>

          <div class="field" style="margin-top: 14px">
            <label>备注</label>
            <div class="control">
              <input v-model="form.remark" maxlength="60" placeholder="用途、归属环境、负责人…" />
            </div>
          </div>

          <div v-if="editor.mode === 'create'" class="pr-check">
            <CheckmarkCircleOutline />
            <span>保存后会立即探测一次凭据；探测失败不影响保存，但卡片会标红为「配置异常」。</span>
          </div>
          <div v-else class="pr-check">
            <CheckmarkCircleOutline />
            <span>只填要改的字段，留空的凭据会保留服务端已存的值。</span>
          </div>
      <template #foot>
        <AButton :disabled="saving" @click="closeEditor">取消</AButton>
        <AButton variant="primary" :loading="saving" :disabled="!form.type || !form.name.trim()" @click="saveAccount">
          {{ editor.mode === 'create' ? '接入账户' : '保存修改' }}
        </AButton>
      </template>
    </AuroraDrawer>

  </section>
</template>

<script setup lang="ts">
import AuroraMenu from '../components/AuroraMenu.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast } from '../toast';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  RefreshOutline,
  AddOutline,
  ServerOutline,
  CheckmarkCircleOutline,
  LayersOutline,
  TimeOutline,
  SearchOutline,
  EllipsisHorizontalOutline,
  ChevronDownOutline,
  InformationCircleOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { CAP_META, type Capability, fmtDate, providerMeta, visibilityLabel } from '../lib';
import { type SchemaField, toOptions } from '../form';
import SchemaForm from '../components/SchemaForm.vue';
import AccountWorkbench from '../components/AccountWorkbench.vue';

const route = useRoute();
const router = useRouter();

type AccountSource = 'dns' | 'cdn' | 'cert';

interface AccountMember {
  source: AccountSource;
  id: number;
}

interface AccountVM {
  key: string;
  id: number;
  source: AccountSource;
  type: string;
  name: string;
  remark?: string;
  addtime?: string;
  visibility?: string;
  caps: Capability[];
  configError: boolean;
  /** 最近一次真实探测失败：配置能解密不等于这把钥匙能用 */
  probeFailing?: boolean;
  probeErrorType?: string;
  disabled?: boolean;
  members: AccountMember[];
}

const loading = ref(true);
/** 是否已经成功拿到过一次数据：首次失败给错误态，已有数据刷新失败保留旧内容 */
const loadedOnce = ref(false);
const loadError = ref(false);
let inflight = false;
const accounts = ref<AccountVM[]>([]);
const domains = ref<any[]>([]);
/** 影响范围：账户详情要知道「谁在用它」，站点与证书一次性拉齐，和域名一起在前端按 id 关联 */
const impactSources = ref<{ domains: any[]; sites: any[]; certs: any[] }>({ domains: [], sites: [], certs: [] });
const kw = ref('');
const selected = ref<AccountVM | null>(null);
const firstLoading = computed(() => loading.value && !loadedOnce.value);

const activeCap = computed(() => String(route.query.cap || 'all'));

const capFilters = computed(() => [
  { key: 'all', label: '全部', count: accounts.value.length },
  { key: 'dns', label: '域名解析', count: accounts.value.filter((a) => a.caps.includes('dns')).length },
  { key: 'cdn', label: '加速与边缘', count: accounts.value.filter((a) => a.caps.includes('cdn')).length },
  { key: 'ca', label: '证书颁发', count: accounts.value.filter((a) => a.caps.includes('ca')).length },
  { key: 'deploy', label: '部署通道', count: accounts.value.filter((a) => a.caps.includes('deploy')).length },
  { key: 'storage', label: '对象存储', count: 0 },
]);

const filtered = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return accounts.value.filter((a) => {
    const capOk = activeCap.value === 'all' || a.caps.includes(activeCap.value as Capability);
    const kwOk =
      !q ||
      a.name.toLowerCase().includes(q) ||
      a.type.toLowerCase().includes(q) ||
      String(a.remark || '').toLowerCase().includes(q);
    return capOk && kwOk;
  });
});

const providersCount = computed(() => new Set(accounts.value.map((a) => a.type)).size);
const privateCount = computed(() => accounts.value.filter((a) => a.visibility === 'private').length);
const badCount = computed(() => accounts.value.filter((a) => a.configError).length);
const failCount = computed(
  () => accounts.value.filter((a) => !a.configError && a.probeFailing && !a.disabled).length,
);
const healthyCount = computed(() => accounts.value.length - badCount.value - failCount.value);
const healthHint = computed(() => {
  const parts: string[] = [];
  if (badCount.value) parts.push(`${badCount.value} 个配置异常`);
  if (failCount.value) parts.push(`${failCount.value} 个探测失败`);
  return parts.length ? parts.join(' · ') : '全部配置正常';
});
const PROBE_TEXT: Record<string, string> = {
  auth: '密钥无效或签名不通过',
  perm: '权限不足，读不到资源',
  quota: '被厂商限流，稍后重试',
  net: '连不上厂商接口',
  unknown: '原因不明',
};
function footText(a: AccountVM): string {
  if (a.disabled) return '已停用，不参与同步';
  if (a.configError) return '配置异常，请检查凭据';
  if (a.probeFailing) return `探测失败：${PROBE_TEXT[a.probeErrorType || 'unknown'] || PROBE_TEXT.unknown}`;
  return '配置正常';
}
const capCoverage = computed(() => {
  const set = new Set<Capability>();
  accounts.value.forEach((a) => a.caps.forEach((c) => set.add(c)));
  return ['dns', 'cdn', 'ca', 'deploy'].filter((c) => set.has(c as Capability)).length;
});
const latestAdded = computed(() => {
  const list = accounts.value.filter((a) => a.addtime).sort((x, y) => String(y.addtime).localeCompare(String(x.addtime)));
  return list[0]?.addtime ? fmtDate(list[0].addtime) : '—';
});

const addOptions = [
  { label: '域名解析账户', key: 'dns' },
  { label: 'CDN / 边缘账户', key: 'cdn' },
  { label: '证书签发账户', key: 'cert' },
  { label: '证书部署通道', key: 'deploy' },
];

type Kind = 'dns' | 'cdn' | 'cert';

const KIND_META: Record<Kind, { label: string; base: string; tip: string; namePh: string }> = {
  dns: {
    label: '解析账户',
    base: '/dns',
    tip: '选择服务商后，下方会列出其所需的凭据字段',
    namePh: '例如 阿里云主账号',
  },
  cdn: {
    label: '加速账户',
    base: '/cdn',
    tip: '同一个账号可以同时是解析账户与加速账户，保存后会自动合并成一张卡片',
    namePh: '例如 腾讯云 CDN',
  },
  cert: {
    label: '证书账户',
    base: '/cert',
    tip: 'ACME 厂商只需要邮箱；云厂商免费证书需要云账号密钥',
    namePh: '例如 Let\'s Encrypt',
  },
};

interface ProviderDef {
  name: string;
  fields: SchemaField[];
  defaults: Record<string, any>;
}

const providers = ref<Record<Kind, Record<string, ProviderDef>>>({ dns: {}, cdn: {}, cert: {} });

const editor = ref<{ mode: 'create' | 'edit'; kind: Kind; id?: number } | null>(null);
const form = reactive<{ type: string; name: string; remark: string; config: Record<string, any> }>({
  type: '',
  name: '',
  remark: '',
  config: {},
});
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const schema = computed<SchemaField[]>(() => {
  if (!editor.value) return [];
  return providers.value[editor.value.kind][form.type]?.fields || [];
});

const providerOptions = computed(() => {
  if (!editor.value) return [];
  const dict = providers.value[editor.value.kind];
  return Object.entries(dict)
    .map(([key, def]) => ({ key, label: `${providerMeta(key).name}${def.name && def.name !== providerMeta(key).name ? ` · ${def.name}` : ''}` }))
    .sort((a, b) => a.label.localeCompare(b.label, 'zh-Hans-CN'));
});

/** 后端 show 表达式只用到「字段 == / != 某值」，编译成 when() 而不是 eval */
function compileShow(expr: string): ((m: Record<string, any>) => boolean) | undefined {
  const parts = String(expr || '').split('&&').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return undefined;
  const tests = parts.map((part) => {
    const m = part.match(/^([\w.]+)\s*(==|!=)\s*['"]?([^'"]*)['"]?$/);
    if (!m) return null;
    const [, key, op, val] = m;
    return (model: Record<string, any>) => {
      const cur = String(model[key] ?? '');
      return op === '==' ? cur === val : cur !== val;
    };
  });
  if (tests.some((t) => !t)) return undefined;
  return (model) => (tests as ((m: Record<string, any>) => boolean)[]).every((t) => t(model));
}

/** 把后端 meta 的 config / inputs 描述转成 SchemaForm 的字段声明 */
function toSchema(kind: Kind, fields: Record<string, any>): { schema: SchemaField[]; defaults: Record<string, any> } {
  const out: SchemaField[] = [];
  const defaults: Record<string, any> = {};
  for (const [key, f] of Object.entries(fields || {})) {
    if (!f || typeof f !== 'object') continue;
    if (f.value !== undefined && f.value !== '') defaults[key] = f.value;
    const type = f.type === 'radio' ? 'radio' : f.type === 'select' ? 'select' : 'text';
    const secret = /secret|token|apikey|api_key|password|key$/i.test(key) && key !== 'eabMode';
    out.push({
      key,
      label: String(f.name || key),
      type: secret ? 'password' : type,
      required: Boolean(f.required),
      placeholder: f.placeholder || (secret ? '粘贴凭据，仅保存加密后的密文' : ''),
      options: f.options ? toOptions(f.options) : undefined,
      span: type === 'radio' || type === 'select' ? 2 : 1,
      when: f.show ? compileShow(String(f.show)) : undefined,
    });
  }
  // 代理开关在凭据表单里意义不大，放最后且折叠成交互成本最低的一行
  return { schema: out.filter((f) => f.key !== 'proxy'), defaults };
}

/** 三个 runtime 的 meta 形状略有差异：dns 是 { type: {config} }，cdn 同构，cert 用 inputs */
async function loadProviders() {
  const grab = async (path: string, kind: Kind, key: 'config' | 'inputs') => {
    try {
      const res = await api<any>('GET', path);
      const dict = res?.code === 0 ? res.data : null;
      if (!dict || typeof dict !== 'object') return;
      const next: Record<string, ProviderDef> = {};
      for (const [type, meta] of Object.entries<any>(dict)) {
        if (!meta || typeof meta !== 'object') continue;
        if (meta.implemented === false) continue;
        const built = toSchema(kind, meta[key] || {});
        next[type] = { name: String(meta.name || providerMeta(type).name), fields: built.schema, defaults: built.defaults };
      }
      providers.value[kind] = next;
    } catch {
      /* meta 拉不到就退化成「只填名称」，不阻塞新建 */
    }
  };
  await Promise.all([
    grab('/dns/providers', 'dns', 'config'),
    grab('/cdn/providers', 'cdn', 'config'),
    grab('/cert/providers', 'cert', 'inputs'),
  ]);
}

function hasDns(a: AccountVM) {
  return a.members.some((m) => m.source === 'dns');
}

function domainCount(a: AccountVM) {
  const member = a.members.find((m) => m.source === 'dns');
  if (!member) return '—';
  return domains.value.filter(
    (d) => (d.aid !== undefined && Number(d.aid) === member.id) || (d.account_name && d.account_name === a.name),
  ).length;
}

function sourceLabel(s: string) {
  if (s === 'dns') return '域名解析';
  if (s === 'cdn') return '加速与边缘';
  return '证书 / 部署';
}

/** 历史数据里同一个厂商有两个键名（tencent / dnspod、volcengine / huoshan），查表时互为别名 */
const META_ALIAS: Record<string, string> = { tencent: 'dnspod', volcengine: 'huoshan', dnspod: 'tencent', huoshan: 'volcengine' };

/** 轮换表单沿用「接入」的字段表：同一把钥匙，不该有两套写法 */
function fieldsOf(a: AccountVM): SchemaField[] {
  const m = a.members[0];
  const dict = providers.value[m.source as Kind] || {};
  const def = dict[a.type] || dict[META_ALIAS[a.type]];
  return def?.fields || [];
}

/** 两页是一对：这里看「现在能不能用」，那里看「什么时候该换」 */
function goHistory() {
  const m = selected.value?.members[0];
  if (!m) return;
  router.push({ path: '/v2/credentials', query: { key: `${m.source}:${m.id}` } });
}

function onEditFromWorkbench(member: AccountMember) {
  const vm = selected.value;
  if (!vm) return;
  openEdit(vm, member);
}

function editFromCard(a: AccountVM) {
  const member = a.members[0];
  if (member) openEdit(a, member);
}

async function onAccountChanged() {
  await load();
  // 重新拼出同一张卡，抽屉里的状态才会跟着更新
  const key = selected.value?.key;
  if (key) selected.value = accounts.value.find((a) => a.key === key) || null;
}

function setCap(key: string) {
  router.replace({ path: '/v2/providers', query: key === 'all' ? {} : { cap: key } });
}

function onAdd(key: string) {
  // 部署通道有独立工作台（含 SSH / 面板 / 对象存储的分步表单），不在这里重复实现
  if (key === 'deploy') {
    router.push('/v2/deploy-accounts');
    return;
  }
  openCreate((key === 'ca' ? 'cert' : key) as Kind);
}

function openCreate(kind: Kind) {
  editor.value = { mode: 'create', kind };
  form.type = '';
  form.name = '';
  form.remark = '';
  form.config = {};
  errors.value = {};
  selected.value = null;
}

function openEdit(a: AccountVM, member: AccountMember) {
  editor.value = { mode: 'edit', kind: member.source as Kind, id: member.id };
  form.type = a.type;
  form.name = a.name;
  form.remark = a.remark || '';
  form.config = {};
  errors.value = {};
}

function closeEditor() {
  editor.value = null;
  errors.value = {};
}

function pickType(type: string) {
  if (!editor.value || editor.value.mode === 'edit') return;
  form.type = type;
  const def = providers.value[editor.value.kind][type];
  form.config = { ...(def?.defaults || {}) };
  if (!form.name.trim()) form.name = def?.name || providerMeta(type).name;
  errors.value = {};
}

async function saveAccount() {
  if (!editor.value) return;
  const kind = editor.value.kind;
  const base = KIND_META[kind].base;
  const name = form.name.trim();
  if (!form.type) return toast.warn('先选一个服务商');
  if (!name) return toast.warn('账户名称不能为空');

  const errs: Record<string, string> = {};
  for (const f of schema.value) {
    if (!f.required) continue;
    // 条件字段不满足 show 条件时不该拦提交（ZeroSSL 的 EAB 只在「手动输入」下必填）
    if (f.when && !f.when(form.config)) continue;
    const val = String(form.config[f.key] ?? '').trim();
    // 编辑态留空表示沿用服务端密文，不当作「没填」
    if (!val && editor.value.mode === 'create') errs[f.key] = '必填';
  }
  errors.value = errs;
  if (Object.keys(errs).length) return toast.warn('还有必填凭据没填');

  const filled: Record<string, any> = {};
  for (const [k, v] of Object.entries(form.config)) {
    if (String(v ?? '').trim() !== '') filled[k] = v;
  }
  const payload: Record<string, any> = { type: form.type, name, remark: form.remark.trim() };
  if (editor.value.mode === 'create') payload.config = filled;
  else if (Object.keys(filled).length) payload.config = filled;

  saving.value = true;
  try {
    const res = editor.value.mode === 'create'
      ? await api<any>('POST', `${base}/accounts`, payload)
      : await api<any>('PUT', `${base}/accounts/${editor.value.id}`, payload);
    if (res?.code === 0) {
      toast.ok(res.msg || '已保存');
      closeEditor();
      selected.value = null;
      await load();
    } else {
      toast.error(res?.msg || '保存失败');
    }
  } catch (e: any) {
    toast.error(e?.message || '保存失败');
  } finally {
    saving.value = false;
  }
}

async function load() {
  if (inflight) return;
  inflight = true;
  loading.value = true;
  try {
    const [dns, cdn, cert, dom, siteRes, certRes, ov] = await Promise.all([
      api<any>('GET', '/dns/accounts', undefined, { force: true }).catch(() => null),
      api<any>('GET', '/cdn/accounts', undefined, { force: true }).catch(() => null),
      api<any>('GET', '/cert/accounts', { limit: 200 }, { force: true }).catch(() => null),
      api<any>('GET', '/domains', { limit: 1000 }, { force: true }).catch(() => null),
      api<any>('GET', '/cdn/sites', undefined, { force: true }).catch(() => null),
      api<any>('GET', '/cert/orders', { limit: 200 }, { force: true }).catch(() => null),
      // 配置能不能解密，和这把钥匙现在能不能用，是两件事。
      // 没有这一份，卡片会在钥匙已经失效时继续显示「配置正常」。
      api<any>('GET', '/credentials/overview', undefined, { force: true }).catch(() => null),
    ]);

    if (dns?.code !== 0 && cdn?.code !== 0 && cert?.code !== 0) {
      throw new Error('服务商账户接口不可用');
    }
    // 跨表聚合：同服务商 + 同账户名视为同一个真实账户，能力取并集
    const list: AccountVM[] = [];
    const byKey = new Map<string, AccountVM>();
    const push = (rows: any[], source: AccountSource) => {
      rows.forEach((r) => {
        if (!r || r.id === undefined) return;
        const caps: Capability[] = source === 'dns' ? ['dns'] : source === 'cdn' ? ['cdn'] : ['ca'];
        if (source === 'cert' && Number(r.deploy) === 1) caps.push('deploy');
        const type = String(r.type || '');
        const name = String(r.name || `#${r.id}`);
        const key = `${type.toLowerCase()}::${name.trim().toLowerCase()}`;
        const exist = byKey.get(key);
        if (exist) {
          exist.caps = [...new Set([...exist.caps, ...caps])];
          exist.members.push({ source, id: Number(r.id) });
          exist.configError = exist.configError || Boolean(r.config_error) || r.config_state === 'error';
          exist.disabled = exist.disabled || Number(r.disabled) === 1;
          if (source === 'dns' && exist.source !== 'dns') {
            exist.source = 'dns';
            exist.id = Number(r.id);
          }
          return;
        }
        const vm: AccountVM = {
          key,
          id: Number(r.id),
          source,
          type,
          name,
          remark: r.remark,
          addtime: r.addtime,
          visibility: r.visibility,
          caps,
          configError: Boolean(r.config_error) || r.config_state === 'error',
          disabled: Number(r.disabled) === 1,
          members: [{ source, id: Number(r.id) }],
        };
        byKey.set(key, vm);
        list.push(vm);
      });
    };
    if (dns?.code === 0 && Array.isArray(dns.data)) push(dns.data, 'dns');
    if (cdn?.code === 0 && Array.isArray(cdn.data)) push(cdn.data, 'cdn');
    if (cert?.code === 0) {
      const rows = Array.isArray(cert.data) ? cert.data : cert.data?.list || [];
      push(rows, 'cert');
    }
    const probeMap = new Map<string, { failing: boolean; errorType?: string; disabled?: boolean }>();
    if (ov?.code === 0 && Array.isArray(ov.data?.keys)) {
      for (const k of ov.data.keys) {
        probeMap.set(`${k.source}:${k.id}`, {
          failing: Boolean(k.failing),
          errorType: k.errorType,
          disabled: Boolean(k.disabled),
        });
      }
    }
    for (const vm of list) {
      const hit = vm.members.map((m) => probeMap.get(`${m.source}:${m.id}`)).find(Boolean);
      vm.probeFailing = Boolean(hit?.failing) && !hit?.disabled;
      vm.probeErrorType = hit?.errorType;
    }
    accounts.value = list;
    if (dom?.code === 0) {
      domains.value = Array.isArray(dom.data) ? dom.data : dom.data?.list || [];
    }
    impactSources.value = {
      domains: domains.value,
      sites: Array.isArray(siteRes?.data) ? siteRes.data : siteRes?.data?.list || [],
      certs: Array.isArray(certRes?.data) ? certRes.data : certRes?.data?.list || [],
    };
    loadError.value = false;
    loadedOnce.value = true;
  } catch {
    loadError.value = true;
    // 已有旧卡片时保留，只提示这一次刷新失败
    if (loadedOnce.value) toast.error('刷新失败，当前显示的是上一次的服务商账户');
  } finally {
    loading.value = false;
    inflight = false;
  }
}

onMounted(async () => {
  await Promise.all([load(), loadProviders()]);
});
</script>

<style scoped>
.pr-mirror {
  pointer-events: none;
}
.pr-m-card {
  cursor: default;
}
.pr-m-card:hover {
  transform: none;
  border-color: var(--line);
  box-shadow: var(--shadow-sm);
}
.pr-m-card .nm {
  flex: 1;
  min-width: 0;
}
.pr-m-num {
  display: inline-block;
  width: 52px;
  height: 24px;
  vertical-align: middle;
}
.pr-m-desc {
  display: inline-block;
  width: 70%;
  height: 10px;
  vertical-align: middle;
}
.pr-m-count {
  display: inline-block;
  width: 84px;
  height: 10px;
  vertical-align: middle;
}
.pr-m-pill {
  display: inline-block;
  width: 72px;
  height: 28px;
  border-radius: 99px;
}
.pr-m-logo {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  flex: 0 0 auto;
}
.pr-m-name {
  display: block;
  width: 72%;
  height: 13px;
  border-radius: 5px;
}
.pr-m-sub {
  display: block;
  width: 86%;
  height: 9px;
  margin-top: 5px;
  border-radius: 4px;
}
.pr-m-kebab {
  width: 18px;
  height: 18px;
  border-radius: 6px;
  flex: 0 0 auto;
  margin-left: auto;
}
.pr-m-cap {
  display: inline-block;
  width: 52px;
  height: 22px;
  border-radius: 99px;
}
.pr-m-cap.sm {
  width: 40px;
}
.pr-m-card .pstats .s {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.pr-m-stat {
  display: block;
  width: 22px;
  height: 16px;
  border-radius: 4px;
}
.pr-m-sl {
  display: block;
  width: 28px;
  height: 9px;
  border-radius: 4px;
}
.pr-m-foot {
  display: block;
  width: 46%;
  height: 10px;
  border-radius: 4px;
}
.pr-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 54px 20px;
  text-align: center;
  color: var(--text-2);
  font-size: 13px;
}
.pr-empty svg {
  width: 30px;
  height: 30px;
  stroke: var(--text-3);
  fill: none;
  stroke-width: 1.6;
}
.pr-empty span {
  font-size: 11.5px;
  color: var(--text-4);
  max-width: 380px;
}
.pr-empty .btn {
  margin-top: 8px;
}
.pr-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 16px;
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.6;
}
.pr-note svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  flex: 0 0 auto;
  margin-top: 2px;
}
.pcard .logo {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: 14px;
  color: var(--accent-ink);
  flex: 0 0 auto;
}
.pcard .kebab {
  pointer-events: none;
  color: var(--text-4);
}
.pcard-foot.bad {
  color: var(--danger);
}
.pcard-foot.bad .ok {
  background: var(--danger);
}
.pcard-foot.off {
  color: var(--text-4);
}
.pcard-foot.off .ok {
  background: var(--text-4);
}
.pr-off {
  margin-left: 6px;
  vertical-align: 1px;
}
.pr-caprow {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  font-size: 12px;
  color: var(--text-2);
  border-bottom: 1px dashed var(--line);
}
.pr-caprow:last-child {
  border-bottom: 0;
}
.pr-ini {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
  /* 品牌色多数偏深（#1664FF 这类），直接铺在 12% 的同色底上几乎看不见。
     往白里提一档，保留色相的同时把对比度拉到能读。 */
  color: color-mix(in srgb, var(--sc) 55%, #fff);
}
.pr-schema {
  margin-top: 4px;
  padding: 14px 14px 6px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: color-mix(in srgb, var(--text) 2%, transparent);
}
.pr-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: color-mix(in srgb, var(--accent) 7%, transparent);
  color: var(--text-2);
  font-size: 11.5px;
  line-height: 1.6;
}
.pr-check svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--accent);
  fill: none;
  stroke-width: 1.8;
}
/* 这一页的抽屉要盖住整块视口（父级 .view 有独立的滚动上下文），
   其余页面沿用 aurora.css 的 absolute 版本 */
.pr-overlay {
  position: fixed;
  z-index: 80;
}
</style>
