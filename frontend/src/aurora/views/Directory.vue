<template>
  <section class="view is-active" data-view="directory">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / Directory Sync</div>
        <h1>目录同步</h1>
        <p>
          成员和组来自 IdP，但「同步」不等于「照抄」：新增要建号、离职要停用、组改名要改规则。
          这一页先把差异摊开，你勾完再落库——停用一个人，等于拿走他名下所有权限。
        </p>
      </div>
      <div class="page-actions">
        <AButton :disabled="pulling || firstLoading || loadFailed" @click="openCfg">
          <SettingsOutline />连接与规则
        </AButton>
        <AButton
          variant="primary"
          :loading="pulling"
          :disabled="pulling || firstLoading || loadFailed"
          @click="pull"
        >
          <RefreshOutline />重新拉取
        </AButton>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载目录同步统计">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b dt-m-klabel" /></div>
        <div class="v"><span class="sk-b dt-m-kpi" /></div>
        <div class="d"><span class="sk-b dt-m-kpid" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi accent">
        <div class="l"><PeopleOutline />已同步成员</div>
        <div class="v tnum">{{ ov.kpi.synced }}<small> / {{ ov.kpi.total }} 人</small></div>
        <div class="d">{{ ov.kpi.total - ov.kpi.synced }} 人在目录里、本地还没有</div>
      </div>
      <div class="kpi" :class="pending ? 'kpi-danger' : ''">
        <div class="l"><SyncOutline />待确认变更</div>
        <div class="v tnum">{{ pending }}<small> 项</small></div>
        <div class="d">
          <template v-if="pending">
            <span v-for="(p, i) in pendingBrief" :key="p.t" :class="{ 'wide-only': i >= 2 }">{{ i ? ' · ' : '' }}{{ p.n }} {{ p.t }}</span>
          </template>
          <template v-else>已与目录一致</template>
        </div>
      </div>
      <div class="kpi" :class="ov.sources.some((s) => s.status !== 'ok') ? 'kpi-warn' : ''">
        <div class="l"><CloudDownloadOutline />同步源</div>
        <div class="v tnum">{{ ov.sources.length }}<small> 个</small></div>
        <div class="d">{{ okSources }} 个正常<span class="wide-only">，{{ ov.sources.length - okSources }} 个有告警</span></div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />上次同步</div>
        <div class="v">{{ ov.kpi.lastAt }}</div>
        <div class="d">{{ lastRun ? `${RUN_META[lastRun.result].label} · ${lastRun.ms} ms` : '尚未同步' }}</div>
      </div>
    </div>

    <div v-if="loadFailed" class="card empty-state dt-loaderr">
      <WarningOutline />
      <b>目录同步数据加载失败</b>
      <span>没有取到目录差异、同步源与最近日志；在拿到最新差异前不要修改同步源，请检查网络或服务后重试。</span>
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
    <div v-else class="dt-grid">
      <div class="dt-main">
        <!-- 差异清单 -->
        <div v-if="firstLoading" class="card dt-changes dt-changes--mirror" aria-busy="true" aria-label="正在加载本次目录差异">
          <div class="card-head">
            <span class="sk-b dt-m-head" />
            <span class="sk-b dt-m-sub" />
            <div class="right"><span class="sk-b dt-m-sel" /></div>
          </div>
          <div class="dt-tabs">
            <span v-for="n in 4" :key="n" class="sk-b dt-m-tab" />
          </div>
          <div class="dt-tool">
            <span class="sk-b dt-m-cbx" />
            <span class="sk-b dt-m-tool" />
          </div>
          <div class="dt-list">
            <div v-for="n in 3" :key="n" class="dt-row dt-row--mirror">
              <span class="sk-b dt-m-cbx" />
              <span class="sk-b dt-m-av" />
              <div class="dt-who">
                <span class="sk-b dt-m-name" />
                <span class="sk-b dt-m-wsub" />
              </div>
              <div class="dt-move">
                <span class="sk-b dt-m-from" />
                <ArrowForwardOutline />
                <span class="sk-b dt-m-to" />
                <span class="sk-b dt-m-reason" />
              </div>
              <div class="dt-impact">
                <span class="sk-b dt-m-imp" />
              </div>
              <span class="sk-b dt-m-more" />
            </div>
          </div>
          <div class="dt-foot">
            <div class="dt-foot-info">
              <span class="sk-b dt-m-footinfo" />
            </div>
            <span class="sk-b dt-m-btn" />
            <span class="sk-b dt-m-btn pri" />
          </div>
        </div>
        <div v-else class="card dt-changes">
          <div class="card-head">
            <h3>本次差异</h3>
            <span class="sub">与 IdP 对过一遍，以下 {{ ov.changes.length }} 项等你决定</span>
            <div class="right">
              <span class="dt-sel">已选 <b>{{ selected.size }}</b> 项</span>
            </div>
          </div>

          <div v-if="applied" class="dt-result">
            <CheckmarkCircleOutline />
            <div>
              <b>已应用 {{ applied.count }} 项变更</b>
              <p>{{ applied.text }}。{{ applied.keep }}</p>
            </div>
            <button class="btn btn-sm" @click="goAudit">审计 #{{ applied.auditId }}</button>
          </div>

          <div class="dt-tabs" role="tablist">
            <button
              v-for="t in TABS"
              :key="t.key"
              class="dt-tab"
              :class="{ on: tab === t.key }"
              role="tab"
              :aria-selected="tab === t.key"
              @click="tab = t.key"
            >
              {{ t.label }}
              <em :class="t.tone">{{ countOf(t.key) }}</em>
            </button>
          </div>

          <div v-if="rows.length" class="dt-tool">
            <button class="dt-cbx" :class="{ on: allOn }" role="checkbox" :aria-checked="allOn" @click="toggleAll">
              <CheckmarkOutline v-if="allOn" />
              <span v-else-if="someOn" class="dt-cbx-half" />
            </button>
            <span class="dt-tool-t">全选当前 {{ rows.length }} 项</span>
            <span v-if="offCount" class="dt-tool-warn">{{ offCount }} 项默认未勾选，需要你确认</span>
          </div>

          <div v-if="rows.length" class="dt-list">
            <div
              v-for="c in rows"
              :key="c.id"
              class="dt-row"
              :class="[c.kind, { off: !selected.has(c.id), open: expanded.has(c.id) }]"
            >
              <button class="dt-cbx" :class="{ on: selected.has(c.id) }" role="checkbox" :aria-checked="selected.has(c.id)" @click="toggle(c.id)">
                <CheckmarkOutline v-if="selected.has(c.id)" />
              </button>

              <div class="dt-av" :style="{ background: avatarGrad(c.username + c.name) }">
                <PersonAddOutline v-if="c.kind === 'add'" />
                <PersonRemoveOutline v-else-if="c.kind === 'disable'" />
                <GitBranchOutline v-else-if="c.kind === 'group'" />
                <WarningOutline v-else />
              </div>

              <div class="dt-who">
                <div class="dt-name">
                  <span class="dt-nm" :title="c.name">{{ c.name }}</span>
                  <i class="chip" :class="KIND_META[c.kind].tone">{{ KIND_META[c.kind].label }}</i>
                </div>
                <div class="dt-sub">
                  <code v-if="c.username !== '—'">{{ c.username }}</code>
                  <span>{{ c.dept }}</span>
                </div>
              </div>

              <div class="dt-move">
                <span class="dt-from" :class="{ dash: c.from === '—' }">{{ c.from === '—' ? '本地无' : c.from }}</span>
                <ArrowForwardOutline />
                <span class="dt-to">{{ c.to }}</span>
                <div class="dt-reason" :title="c.reason">{{ c.reason }}</div>
              </div>

              <div class="dt-impact">
                <b v-if="c.owned">{{ c.owned }}</b>
                <b v-else class="muted">—</b>
                <span>{{ c.kind === 'add' ? '新建' : c.kind === 'group' ? '人' : '资源' }}</span>
              </div>

              <button class="dt-more" :aria-expanded="expanded.has(c.id)" @click="expand(c.id)">
                <ChevronForwardOutline />
              </button>

              <div v-if="expanded.has(c.id)" class="dt-detail">
                <p v-if="c.detail">{{ c.detail }}</p>
                <div class="dt-detail-meta">
                  <span v-if="c.groups.length">
                    目录组
                    <i v-for="g in c.groups" :key="g" class="dt-grp">{{ g }}</i>
                  </span>
                  <span v-else>目录组 <i class="dt-grp none">无</i></span>
                  <span>上次登录 {{ c.lastLogin }}</span>
                </div>
              </div>
            </div>
          </div>

          <div v-else class="dt-empty">
            <CheckmarkCircleOutline />
            <b>这一类没有待确认项</b>
            <p>换一个分类看看，或者直接点右上角「重新拉取」。</p>
          </div>

          <div class="dt-foot">
            <div class="dt-foot-info">
              <template v-if="selected.size">
                <b>{{ selected.size }}</b>
                <span>项将被应用</span>
              </template>
              <span v-else class="dt-foot-idle">未勾选，勾一项再应用</span>
              <template v-if="disableOn"><i /> <em class="danger">{{ disableOn }} 人停用</em></template>
              <template v-if="addOn"><i /> <em class="ok">{{ addOn }} 人建号</em></template>
            </div>
            <AButton :disabled="!selected.size || applying" @click="clearSel">清空</AButton>
            <AButton
              variant="primary"
              :loading="applying"
              :disabled="!selected.size || applying"
              @click="apply"
            >
              <PlayOutline />{{ selected.size ? `应用 ${selected.size} 项` : '应用' }}
            </AButton>
          </div>
        </div>

        <!-- 同步计划 -->
        <div v-if="firstLoading" class="card dt-plan dt-plan--mirror" aria-busy="true" aria-label="正在加载同步方式">
          <div class="card-head">
            <span class="sk-b dt-m-head" />
            <span class="sk-b dt-m-sub" />
          </div>
          <div v-for="n in 3" :key="n" class="dt-prow">
            <div class="dt-pl">
              <span class="sk-b dt-m-pname" />
              <span class="sk-b dt-m-pdesc" />
            </div>
          </div>
        </div>
        <div v-else class="card dt-plan">
          <div class="card-head">
            <h3>同步方式</h3>
            <span class="sub">首期只手动：拉取只发现差异，应用才写用户表</span>
          </div>
          <div class="dt-prow">
            <div class="dt-pl">
              <b>SCIM 2.0（只读拉取）</b>
              <p>点右上角「重新拉取」读取目录并计算差异，不在后台自动改账号；确认后逐项应用并写审计。</p>
            </div>
            <div class="right">
              <span class="chip" :class="plan.enabled ? 'ok' : 'neutral'">{{ plan.enabled ? '已启用' : '未启用' }}</span>
            </div>
          </div>
          <div class="dt-prow">
            <div class="dt-pl">
              <b>上次同步</b>
              <p>{{ plan.lastAt }}</p>
            </div>
          </div>
          <div class="dt-prow">
            <div class="dt-pl">
              <b>停用保护</b>
              <p>本地超级管理员与已绑定 SSO 的账号不会被目录同步停用，组规则未命中时保持现有角色。</p>
            </div>
          </div>
        </div>
      </div>

      <!-- 右栏 -->
      <aside class="dt-side">
        <template v-if="firstLoading">
          <div class="card dt-m-sidecard" aria-busy="true" aria-label="正在加载同步源">
            <div class="card-head">
              <span class="sk-b dt-m-head" />
              <span class="sk-b dt-m-sub" />
            </div>
            <div v-for="n in 2" :key="n" class="dt-m-sideblock">
              <span class="sk-b dt-m-srcname" />
              <span class="sk-b dt-m-srcline" />
              <span class="sk-b dt-m-srcline short" />
            </div>
          </div>
          <div class="card dt-m-sidecard" aria-busy="true" aria-label="正在加载角色规则">
            <div class="card-head">
              <span class="sk-b dt-m-head" />
            </div>
            <div v-for="n in 3" :key="n" class="dt-m-sideblock">
              <span class="sk-b dt-m-srcline" />
            </div>
          </div>
          <div class="card dt-m-sidecard" aria-busy="true" aria-label="正在加载同步日志">
            <div class="card-head">
              <span class="sk-b dt-m-head" />
              <span class="sk-b dt-m-sub" />
            </div>
            <div v-for="n in 3" :key="n" class="dt-m-sideblock">
              <span class="sk-b dt-m-srcname short" />
              <span class="sk-b dt-m-srcline" />
            </div>
          </div>
        </template>
        <template v-else>
        <div class="card dt-sources">
          <div class="card-head">
            <h3>同步源</h3>
            <span class="sub">{{ okSources }}/{{ ov.sources.length }} 正常</span>
            <div class="right"><button class="dt-link" @click="openCfg"><SettingsOutline />配置</button></div>
          </div>
          <div class="dt-src" v-for="s in ov.sources" :key="s.key">
            <div class="dt-src-top">
              <b>{{ s.name }}</b>
              <i class="chip" :class="SOURCE_META[s.kind].tone">{{ SOURCE_META[s.kind].label }}</i>
              <span class="dt-dot" :class="s.status" />
            </div>
            <div class="dt-src-num">
              <span><b class="tnum">{{ s.users }}</b> 成员</span>
              <span><b class="tnum">{{ s.groups }}</b> 组</span>
              <span>{{ s.tookMs ? `${s.tookMs} ms` : '—' }}</span>
              <span>{{ s.lastAt }}</span>
            </div>
            <p :class="{ warn: s.status !== 'ok' }">{{ s.note }}</p>
          </div>
        </div>

        <div class="card dt-rules">
          <div class="card-head">
            <h3>组 → 角色</h3>
            <div class="right">
              <button class="dt-link" @click="openCfg">配置</button>
            </div>
          </div>
          <div class="dt-rule" v-for="r in ov.rules" :key="r.group">
            <code>{{ r.group }}</code>
            <ArrowForwardOutline />
            <i class="chip" :class="r.tone">{{ r.role }}</i>
            <span class="tnum">{{ r.members }} 人</span>
          </div>
          <p class="dt-rules-tip">
            从上到下命中第一条即停。组改名后旧规则会失配，成员保持原角色而不是掉到只读。
          </p>
        </div>

        <div class="card dt-runs">
          <div class="card-head">
            <h3>同步日志</h3>
            <span class="sub">最近 5 次</span>
          </div>
          <div class="dt-run" v-for="r in ov.runs" :key="r.id">
            <span class="dt-dot" :class="RUN_META[r.result].tone" />
            <div class="dt-run-main">
              <div class="dt-run-t">
                <b>#{{ r.id }}</b>
                <i class="chip" :class="RUN_META[r.result].tone">{{ RUN_META[r.result].label }}</i>
                <span>{{ r.trigger === 'manual' ? '手动' : '定时' }}</span>
              </div>
              <p>{{ r.note }}</p>
            </div>
            <div class="dt-run-r">
              <span>{{ r.at }}</span>
              <em>{{ r.ms }} ms</em>
            </div>
          </div>
          <p class="dt-runs-tip">
            每轮都会写入审计；失败的那一轮不会留下半截数据——要么整轮生效，要么一项不动。
          </p>
        </div>
        </template>
      </aside>
    </div>

    <AppModal
      v-if="cfgOpen"
      title="配置 SCIM 同步源"
      subtitle="读取企业目录（只读拉取），令牌只写不读"
      :icon="SettingsOutline"
      size="md"
      :busy="cfgBusy"
      @close="cfgOpen = false"
    >
      <div class="dt-cfg">
        <label>名称</label>
        <input v-model="cfg.name" placeholder="企业目录（SCIM 2.0）" />
        <label>SCIM Base URL</label>
        <input v-model="cfg.baseUrl" placeholder="https://directory.example.com/scim/v2" />
        <label>访问令牌（Bearer Token，留空沿用已保存的值）</label>
        <input v-model="cfg.token" type="password" autocomplete="new-password" placeholder="只写不读；不会回显" />
        <label>默认角色（组规则未命中时使用）</label>
        <select v-model="cfg.defaultRole">
          <option value="viewer">只读</option>
          <option value="ops">运维</option>
          <option value="owner">管理员</option>
        </select>
        <label>组 → 角色映射（每行一条：组名=角色，角色取 owner/ops/viewer）</label>
        <textarea v-model="cfg.mapText" rows="3" placeholder="dnsmgr-ops=ops&#10;dnsmgr-viewers=viewer" />
        <label class="dt-cfg-check"><input v-model="cfg.enabled" type="checkbox" /> 启用该同步源（启用后 overview 才会实际拉取目录）</label>
        <p class="dt-cfg-hint">保存后只更新连接配置，不会修改任何成员；成员变更仍需回到清单勾选并应用。</p>
      </div>
      <template #foot>
        <span class="left" />
        <AButton :disabled="cfgBusy" @click="cfgOpen = false">取消</AButton>
        <AButton variant="primary" :loading="cfgBusy" :disabled="cfgBusy" @click="saveCfg">保存配置</AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  ArrowForwardOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronForwardOutline,
  CloudDownloadOutline,
  GitBranchOutline,
  PeopleOutline,
  PersonAddOutline,
  PersonRemoveOutline,
  PlayOutline,
  RefreshOutline,
  SettingsOutline,
  SyncOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  avatarGrad,
  KIND_META,
  RUN_META,
  SOURCE_META,
  type ChangeKind,
  type DirChange,
  type DirOverview,
} from '../directory';

const TABS: { key: ChangeKind | 'all'; label: string; tone: string }[] = [
  { key: 'all', label: '全部', tone: 'neutral' },
  { key: 'add', label: '新增', tone: 'ok' },
  { key: 'disable', label: '停用', tone: 'danger' },
  { key: 'group', label: '组变更', tone: 'warn' },
  { key: 'conflict', label: '冲突', tone: 'violet' },
];

const ov = reactive<DirOverview>({
  changes: [],
  sources: [],
  runs: [],
  rules: [],
  plan: { enabled: true, interval: 'hour', nextAt: '—', lastAt: '—', dryRun: false, confirmDisable: true },
  kpi: { synced: 0, total: 0, pending: 0, lastResult: 'ok', lastAt: '—' },
});
const plan = reactive({ ...ov.plan });
const cfgOpen = ref(false);
const cfgBusy = ref(false);
const cfg = reactive({ name: '', baseUrl: '', token: '', enabled: false, defaultRole: 'viewer', mapText: '' });

const tab = ref<ChangeKind | 'all'>('all');
const selected = ref(new Set<string>());
const expanded = ref(new Set<string>());
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const applying = ref(false);
const pulling = ref(false);
const applied = ref<{ count: number; text: string; keep: string; auditId?: number } | null>(null);

const lastRun = computed(() => ov.runs[0]);
const okSources = computed(() => ov.sources.filter((s) => s.status === 'ok').length);
const pending = computed(() => ov.changes.length);

const rows = computed<DirChange[]>(() =>
  tab.value === 'all' ? ov.changes : ov.changes.filter((c) => c.kind === tab.value),
);
const allOn = computed(() => rows.value.length > 0 && rows.value.every((c) => selected.value.has(c.id)));
const someOn = computed(() => !allOn.value && rows.value.some((c) => selected.value.has(c.id)));
const offCount = computed(() => rows.value.filter((c) => c.defaultOn === false).length);
const disableOn = computed(() => ov.changes.filter((c) => selected.value.has(c.id) && c.kind === 'disable').length);
const addOn = computed(() => ov.changes.filter((c) => selected.value.has(c.id) && c.kind === 'add').length);

/** KPI 副标题：只列真实存在的分类，窄屏最多两项 */
const pendingBrief = computed(() => {
  const order: { t: string; k: ChangeKind }[] = [
    { t: '新增', k: 'add' },
    { t: '停用', k: 'disable' },
    { t: '冲突', k: 'conflict' },
    { t: '组变更', k: 'group' },
  ];
  return order.map((o) => ({ n: countOf(o.k), t: o.t })).filter((o) => o.n > 0).slice(0, 3);
});

function countOf(k: ChangeKind | 'all') {
  return k === 'all' ? ov.changes.length : ov.changes.filter((c) => c.kind === k).length;
}

function toggle(id: string) {
  const s = new Set(selected.value);
  s.has(id) ? s.delete(id) : s.add(id);
  selected.value = s;
}

function toggleAll() {
  const s = new Set(selected.value);
  if (allOn.value) rows.value.forEach((c) => s.delete(c.id));
  else rows.value.forEach((c) => s.add(c.id));
  selected.value = s;
}

function expand(id: string) {
  const s = new Set(expanded.value);
  s.has(id) ? s.delete(id) : s.add(id);
  expanded.value = s;
}

function clearSel() {
  selected.value = new Set();
}

const router = useRouter();

function goAudit() {
  router.push({ path: '/v2/audit', query: { kw: '目录同步' } });
}

async function load(force = false): Promise<boolean> {
  if (inflight.value) return false;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/directory/overview', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const d = res?.data ?? res;
    if (d?.changes) {
      Object.assign(ov, d);
      Object.assign(plan, d.plan);
      selected.value = new Set(d.changes.filter((c: DirChange) => c.defaultOn).map((c: DirChange) => c.id));
    }
    loadedOnce.value = true;
    loadError.value = false;
    return true;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新目录差异失败：${e?.message || '请稍后重试'}`);
    }
    return false;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

async function pull() {
  if (pulling.value) return;
  pulling.value = true;
  applied.value = null;
  try {
    const ok = await load(true);
    if (!ok) return;
    const src = ov.sources[0];
    if (!src) appToast.warn('尚未配置同步源，点「连接与规则」填写 SCIM 地址与令牌');
    else if (src.status === 'error') appToast.error(`拉取目录失败：${src.note || '同步源返回错误'}`);
    else appToast.ok(src.note || `已重新拉取，${ov.changes.length} 项待确认`);
  } finally {
    pulling.value = false;
  }
}

function openCfg() {
  const s = ov.source;
  cfg.name = s?.name || '企业目录（SCIM 2.0）';
  cfg.baseUrl = s?.baseUrl || '';
  cfg.token = '';
  cfg.enabled = !!s?.enabled;
  cfg.defaultRole = s?.defaultRole || 'viewer';
  cfg.mapText = (s?.groupMap || []).map((g) => `${g.group}=${g.role}`).join('\n');
  cfgOpen.value = true;
}

async function saveCfg() {
  if (cfgBusy.value) return;
  const groupMap = cfg.mapText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [group, role] = l.split('=').map((x) => x.trim());
      return { group, role: role || 'viewer' };
    })
    .filter((x) => x.group);
  cfgBusy.value = true;
  try {
    const res = await api<any>('POST', '/directory/source', {
      name: cfg.name.trim(),
      baseUrl: cfg.baseUrl.trim(),
      token: cfg.token.trim(),
      enabled: cfg.enabled,
      defaultRole: cfg.defaultRole,
      groupMap,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    cfgOpen.value = false;
    appToast.ok(`同步源「${cfg.name.trim() || '未命名'}」配置已保存`);
    await load(true);
  } catch (e: any) {
    appToast.error(`保存同步源配置失败：${e?.message || '请稍后重试'}`);
  } finally {
    cfgBusy.value = false;
  }
}

async function apply() {
  if (applying.value || !selected.value.size) return;
  applying.value = true;
  const ids = Array.from(selected.value);
  try {
    const res = await api<any>('POST', '/directory/apply', { ids }, { cache: false });
    if (res?.code !== 0) {
      appToast.error(`应用 ${ids.length} 项变更失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    const d = res?.data ?? res;
    const parts: string[] = [];
    if (d?.added) parts.push(`新建 ${d.added} 个账号`);
    if (d?.disabled) parts.push(`停用 ${d.disabled} 人`);
    if (d?.groupsChanged) parts.push(`调整 ${d.groupsChanged} 项角色`);
    const skippedList: Array<{ id: string; reason: string }> = d?.skipped || [];
    applied.value = {
      count: d?.applied ?? ids.length,
      text: parts.join('，') || '没有需要写入的项',
      keep: skippedList.length
        ? `跳过 ${skippedList.length} 项：${skippedList.slice(0, 2).map((s) => s.reason).join('；')}${skippedList.length > 2 ? ' 等' : ''}`
        : `服务端记录：${res?.msg || '已写入审计'}`,
    };
    const appliedN = d?.applied ?? ids.length;
    appToast.ok(
      skippedList.length
        ? `已应用 ${appliedN} 项目录变更，跳过 ${skippedList.length} 项（${skippedList[0]?.reason || '保留本地值'}）`
        : `已应用 ${appliedN} 项目录变更，写入审计`,
    );
    await load(true);
  } catch (e: any) {
    appToast.error(`应用 ${ids.length} 项变更失败：${e?.message || '请稍后重试'}`);
  } finally {
    applying.value = false;
    // 结果条在卡片顶部，滚过去才能看到「跳过了哪几项」
    setTimeout(() => document.querySelector('.dt-result')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 90);
  }
}

onMounted(() => load());
</script>

<style scoped>
.dt-cfg { display: flex; flex-direction: column; gap: 6px; }
.dt-cfg label { font-size: 12px; color: var(--text-3); margin-top: 6px; }
.dt-cfg input, .dt-cfg select, .dt-cfg textarea { padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); color: var(--text); font-size: 13px; }
.dt-cfg-check { display: flex; align-items: center; gap: 8px; }
.dt-cfg-hint { margin: 6px 0 0; font-size: 12px; color: var(--text-3); }
.dt-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.62fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.dt-main,
.dt-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

/* ---------- 变更清单 ---------- */
.dt-tabs {
  display: flex;
  gap: 2px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
  overflow-x: auto;
  scrollbar-width: none;
}
.dt-tabs::-webkit-scrollbar {
  display: none;
}
.dt-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 10px;
  border: 0;
  background: transparent;
  color: var(--text-3);
  font-size: 11.5px;
  white-space: nowrap;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: color 0.16s;
}
.dt-tab:hover {
  color: var(--text-1);
}
.dt-tab.on {
  color: var(--text-1);
  border-bottom-color: var(--accent);
}
.dt-tab em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 0 5px;
  border-radius: 20px;
  background: var(--surface-2);
  color: var(--text-3);
  line-height: 15px;
}
.dt-tab em.danger {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.dt-tab em.ok {
  background: color-mix(in srgb, var(--ok) 13%, transparent);
  color: var(--ok);
}
.dt-tab em.warn {
  background: color-mix(in srgb, var(--warn) 15%, transparent);
  color: var(--warn);
}
.dt-tab em.violet {
  background: color-mix(in srgb, #b79bff 16%, transparent);
  color: #b79bff;
}

.dt-tool {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
}
.dt-tool-t {
  font-size: 10.5px;
  color: var(--text-4);
}
.dt-tool-warn {
  margin-left: auto;
  font-size: 10px;
  color: var(--warn);
}

.dt-cbx {
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--line-2);
  border-radius: 5px;
  background: transparent;
  color: transparent;
  cursor: pointer;
  transition: all 0.14s;
  padding: 0;
}
.dt-cbx svg {
  width: 11px;
  height: 11px;
  stroke-width: 3.4;
}
.dt-cbx.on {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.dt-cbx:hover {
  border-color: var(--accent);
}
.dt-cbx-half {
  width: 7px;
  height: 1.5px;
  background: var(--accent);
  border-radius: 1px;
}

.dt-list {
  display: flex;
  flex-direction: column;
}
.dt-row {
  display: grid;
  grid-template-columns: 17px 30px minmax(0, 1.45fr) minmax(0, 1.5fr) 44px 16px;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  transition: background 0.14s;
}
.dt-row:hover {
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
}
.dt-row.off .dt-who,
.dt-row.off .dt-move {
  opacity: 0.48;
}
.dt-row.disable {
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--danger) 65%, transparent);
}
.dt-row.conflict {
  box-shadow: inset 2px 0 0 color-mix(in srgb, #b79bff 65%, transparent);
}
.dt-row.group {
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--warn) 65%, transparent);
}

.dt-av {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  color: #06100d;
  flex: 0 0 auto;
}
.dt-av svg {
  width: 15px;
  height: 15px;
  stroke-width: 2.2;
}
.dt-row.off .dt-av {
  filter: grayscale(0.75);
  opacity: 0.6;
}

.dt-who {
  min-width: 0;
}
.dt-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 550;
}
.dt-nm {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dt-name .chip {
  font-size: 9px;
  padding: 0 5px;
  line-height: 15px;
  flex: 0 0 auto;
}
.dt-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
}
.dt-sub code {
  font-size: 9.5px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--text-3);
}
.dt-sub span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.dt-move {
  min-width: 0;
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.dt-move > svg {
  width: 11px;
  height: 11px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.dt-from.dash {
  text-decoration: none;
}
.dt-from {
  color: var(--text-4);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 55%, transparent);
  white-space: nowrap;
}
.dt-to {
  color: var(--text-1);
  font-weight: 500;
  white-space: nowrap;
}
.dt-reason {
  flex-basis: 100%;
  font-size: 9.5px;
  color: var(--text-4);
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dt-impact {
  text-align: right;
  line-height: 1.25;
}
.dt-impact b {
  display: block;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 550;
}
.dt-impact b.muted {
  color: var(--text-4);
}
.dt-impact span {
  font-size: 9px;
  color: var(--text-4);
}

.dt-more {
  width: 16px;
  height: 20px;
  border: 0;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
  display: grid;
  place-items: center;
  padding: 0;
  transition: transform 0.18s, color 0.16s;
}
.dt-more svg {
  width: 12px;
  height: 12px;
}
.dt-row.open .dt-more {
  transform: rotate(90deg);
  color: var(--accent);
}
.dt-more:hover {
  color: var(--text-1);
}

.dt-detail {
  grid-column: 1 / -1;
  margin: 2px 0 0 57px;
  padding: 9px 11px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--surface-2) 80%, transparent);
}
.dt-detail p {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.65;
  color: var(--text-3);
}
.dt-detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-top: 6px;
  font-size: 9.5px;
  color: var(--text-4);
}
.dt-grp {
  font-style: normal;
  font-family: var(--font-mono);
  padding: 0 5px;
  margin-left: 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent);
}
.dt-grp.none {
  background: var(--surface-2);
  color: var(--text-4);
}

.dt-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 42px 16px;
  text-align: center;
}
.dt-empty svg {
  width: 22px;
  height: 22px;
  color: var(--ok);
  margin-bottom: 3px;
}
.dt-empty b {
  font-size: 12px;
}
.dt-empty p {
  margin: 0;
  font-size: 10.5px;
  color: var(--text-4);
}

.dt-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 16px;
  background: color-mix(in srgb, var(--surface-2) 70%, transparent);
}
.dt-foot-info {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}
.dt-foot-info b {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--text-1);
}
.dt-foot-info i {
  width: 1px;
  height: 10px;
  background: var(--line-2);
}
.dt-foot-info em {
  font-style: normal;
  margin-left: 1px;
}
.dt-foot-info .danger {
  color: var(--danger);
}
.dt-foot-info .ok {
  color: var(--ok);
}
.dt-foot-idle {
  color: var(--text-4);
}

.dt-result {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--ok) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--ok) 26%, transparent);
}
.dt-result > svg {
  width: 15px;
  height: 15px;
  color: var(--ok);
  flex: 0 0 auto;
  margin-top: 1px;
}
.dt-result > div {
  flex: 1;
  min-width: 0;
}
.dt-result b {
  font-size: 11.5px;
}
.dt-result p {
  margin: 2px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}

/* ---------- 同步计划 ---------- */
.dt-prow {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
}
.dt-prow:last-of-type {
  border-bottom: 0;
  padding-bottom: 13px;
}
.dt-pl {
  flex: 1;
  min-width: 0;
}
.dt-pl b {
  font-size: 11.5px;
  font-weight: 500;
}
.dt-pl p {
  margin: 2px 0 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}
.dt-pl code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--text-2);
}
.pol-sw {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 0;
}
.pol-sw em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  min-width: 14px;
}
.dt-warn {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 0 16px 12px;
  padding: 9px 11px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 22%, transparent);
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.dt-warn svg {
  width: 13px;
  height: 13px;
  color: var(--danger);
  flex: 0 0 auto;
  margin-top: 1px;
}

/* ---------- 右栏 ---------- */
.dt-src {
  padding: 9px 14px;
  border-bottom: 1px solid var(--line);
}
.dt-src:last-child {
  border-bottom: 0;
}
.dt-src-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-src-top b {
  font-size: 11.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dt-src-top .chip {
  font-size: 9px;
  padding: 0 5px;
  line-height: 15px;
}
.dt-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 auto;
  margin-left: auto;
  background: var(--ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 15%, transparent);
}
.dt-dot.warn {
  background: var(--warn);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 15%, transparent);
}
.dt-dot.danger,
.dt-dot.fail {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 15%, transparent);
}
.dt-dot.partial {
  background: var(--warn);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 15%, transparent);
}
.dt-dot.violet {
  background: #b79bff;
  box-shadow: 0 0 0 3px color-mix(in srgb, #b79bff 15%, transparent);
}
.dt-src-num {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-top: 4px;
  font-size: 9.5px;
  color: var(--text-4);
}
.dt-src-num b {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 550;
  color: var(--text-2);
  margin-right: 2px;
}
.dt-src p {
  margin: 3px 0 0;
  font-size: 9.5px;
  line-height: 1.55;
  color: var(--text-4);
}
.dt-src p.warn {
  color: color-mix(in srgb, var(--warn) 85%, var(--text-2));
}

.dt-rules .card-head,
.dt-runs .card-head {
  padding-bottom: 8px;
}
.dt-rule {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 14px;
  font-size: 10.5px;
}
.dt-rule code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dt-rule > svg {
  width: 10px;
  height: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.dt-rule .chip {
  font-size: 9px;
  padding: 0 5px;
  line-height: 15px;
}
.dt-rule > span {
  margin-left: auto;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.dt-rules-tip,
.dt-runs-tip {
  margin: 6px 14px 11px;
  padding-top: 7px;
  border-top: 1px dashed var(--line);
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.dt-link {
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 10px;
  cursor: pointer;
  padding: 0;
}
.dt-link:hover {
  text-decoration: underline;
}

.dt-run {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 14px;
  border-bottom: 1px solid var(--line);
}
.dt-run:last-of-type {
  border-bottom: 0;
}
.dt-run .dt-dot {
  margin-left: 0;
  margin-top: 5px;
}
.dt-run-main {
  flex: 1;
  min-width: 0;
}
.dt-run-t {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--text-4);
}
.dt-run-t b {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  font-weight: 550;
}
.dt-run-t .chip {
  font-size: 8.5px;
  padding: 0 4px;
  line-height: 14px;
}
.dt-run-main p {
  margin: 2px 0 0;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dt-run-r {
  text-align: right;
  white-space: nowrap;
  font-size: 9px;
  color: var(--text-4);
  line-height: 1.5;
}
.dt-run-r em {
  font-style: normal;
  display: block;
  font-family: var(--font-mono);
  opacity: 0.75;
}

.dt-sel {
  font-size: 10px;
  color: var(--text-4);
}
.dt-sel b {
  font-family: var(--font-mono);
  color: var(--accent);
}

/* ---------- 首屏镜像骨架 / 错误态 ---------- */
.dt-m-klabel { display: inline-block; width: 56px; height: 10px; border-radius: 5px; }
.dt-m-kpi { display: inline-block; width: 64px; height: 21px; border-radius: 6px; vertical-align: middle; }
.dt-m-kpid { display: inline-block; width: 76%; height: 9px; border-radius: 5px; margin-top: 3px; }
.dt-m-head { display: inline-block; width: 84px; height: 12px; border-radius: 6px; }
.dt-m-sub { display: inline-block; width: 118px; height: 9px; border-radius: 4px; margin-left: 8px; }
.dt-m-sel { display: inline-block; width: 64px; height: 10px; border-radius: 5px; }
.dt-changes--mirror .dt-tabs { display: flex; gap: 8px; padding: 0 16px 10px; }
.dt-m-tab { width: 72px; height: 28px; border-radius: 8px; }
.dt-changes--mirror .dt-tool { padding: 8px 16px; }
.dt-m-cbx { width: 16px; height: 16px; border-radius: 4px; flex: 0 0 auto; }
.dt-m-tool { width: 140px; height: 10px; border-radius: 5px; }
.dt-row--mirror { cursor: default; }
.dt-row--mirror:hover { background: transparent; }
.dt-m-av { width: 32px; height: 32px; border-radius: 50%; flex: 0 0 auto; }
.dt-m-name { display: block; width: 58%; height: 11px; border-radius: 5px; }
.dt-m-wsub { display: block; width: 42%; height: 9px; border-radius: 4px; margin-top: 5px; }
.dt-move .dt-m-from,
.dt-move .dt-m-to { display: inline-block; width: 48px; height: 10px; border-radius: 4px; flex: 0 0 auto; }
.dt-move .dt-m-reason { display: block; width: 74%; height: 8px; border-radius: 4px; margin-top: 5px; }
.dt-m-imp { display: inline-block; width: 26px; height: 12px; border-radius: 4px; }
.dt-m-more { width: 24px; height: 24px; border-radius: 7px; flex: 0 0 auto; }
.dt-changes--mirror .dt-foot { align-items: center; }
.dt-m-footinfo { display: inline-block; width: 150px; height: 10px; border-radius: 5px; }
.dt-m-btn { width: 62px; height: 30px; border-radius: 8px; flex: 0 0 auto; }
.dt-m-btn.pri { width: 92px; }
.dt-m-pname { display: block; width: 36%; height: 11px; border-radius: 5px; }
.dt-m-pdesc { display: block; width: 82%; height: 9px; border-radius: 4px; margin-top: 6px; }
.dt-m-sideblock { display: flex; flex-direction: column; gap: 6px; padding: 10px 16px 0; }
.dt-m-srcname { display: block; width: 42%; height: 11px; border-radius: 5px; }
.dt-m-srcname.short { width: 28%; }
.dt-m-srcline { display: block; width: 88%; height: 9px; border-radius: 4px; }
.dt-m-srcline.short { width: 56%; }
.dt-m-sidecard { padding-bottom: 14px; }
.dt-loaderr { border-radius: var(--r-lg); padding: 46px 20px; }
.dt-loaderr > svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.dt-loaderr b { font-size: 13.5px; color: var(--text); }
.dt-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 460px; }

/* ---------- 响应式 ---------- */
@media (max-width: 1240px) {
  .dt-grid {
    grid-template-columns: 1fr;
  }
  .dt-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    align-items: start;
  }
  .dt-runs {
    grid-column: 1 / -1;
  }
}
@media (max-width: 980px) {
  .dt-row {
    grid-template-columns: 17px 30px minmax(0, 1.3fr) minmax(0, 1.2fr) 16px;
  }
  .dt-impact {
    display: none;
  }
}
@media (max-width: 760px) {
  .dt-side {
    grid-template-columns: 1fr;
  }
  .dt-runs {
    grid-column: auto;
  }
  .dt-row {
    grid-template-columns: 17px 28px minmax(0, 1fr) 16px;
    gap: 5px 9px;
    padding: 9px 13px;
  }
  /* 自动流在隐藏了影响列之后会错位，这里逐个钉住 */
  .dt-row > .dt-cbx {
    grid-column: 1;
    grid-row: 1;
    align-self: center;
  }
  .dt-row > .dt-av {
    grid-column: 2;
    grid-row: 1;
    align-self: center;
  }
  .dt-row > .dt-who {
    grid-column: 3;
    grid-row: 1;
    min-width: 0;
  }
  .dt-row > .dt-move {
    grid-column: 3;
    grid-row: 2;
  }
  .dt-row > .dt-more {
    grid-column: 4;
    grid-row: 1 / span 2;
    align-self: center;
  }
  .dt-av {
    width: 28px;
    height: 28px;
    border-radius: 8px;
  }
  .dt-move {
    grid-column: 3;
    grid-row: 2;
    margin-top: 1px;
  }
  .dt-reason {
    display: none;
  }
  .dt-detail {
    margin-left: 0;
    grid-column: 1 / -1;
  }
  .dt-more {
    grid-row: 1 / span 2;
    align-self: center;
  }
  .dt-tool-warn,
  .dt-changes > .card-head .sub {
    display: none;
  }
  .dt-changes > .card-head h3 {
    white-space: nowrap;
  }
  .dt-foot-info .dt-foot-idle {
    display: block;
  }
  .dt-result {
    flex-wrap: wrap;
  }
  .dt-result .btn {
    margin-left: 24px;
  }
}
@media (max-width: 600px) {
  .wide-only {
    display: none;
  }
  .dt-foot {
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .dt-foot-info {
    flex-basis: 100%;
  }
  .dt-foot .btn {
    flex: 1;
    justify-content: center;
    height: 32px;
    font-size: 12px;
  }
  .dt-pl p {
    font-size: 9.5px;
  }
  .dt-prow {
    align-items: flex-start;
    gap: 10px;
    padding: 10px 14px;
  }
  /* 分段控件放不进一行，让它单独占一行；开关类保持与标题同行 */
  .dt-prow:has(.seg) {
    flex-direction: column;
    align-items: stretch;
    gap: 7px;
  }
  .dt-prow:has(.seg) .right {
    align-self: flex-end;
  }
  .dt-tab {
    padding: 8px 8px;
    font-size: 11px;
  }
}
</style>
