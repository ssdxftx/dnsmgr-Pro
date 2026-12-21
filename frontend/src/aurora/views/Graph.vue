<template>
  <section class="view is-active" data-view="graph">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Assets / Asset Graph</div>
        <h1>资产图谱</h1>
        <p>
          证书不是一份文件，是一条链的一环：域名被它覆盖，它被推到哪台机器，那台机器的凭据什么时候过期。
          任何一环断掉，HTTPS 就断在用户那一侧——而断点往往在链的最后一节，离证书最远。
        </p>
      </div>
      <div class="page-actions">
        <AButton class="gr-export" :disabled="!layout.nodes.length || firstLoading || loadFailed" @click="exportSvg">
          <DownloadOutline />导出 SVG
        </AButton>
        <AButton :loading="loading" :disabled="loading" @click="load(true)">
          <RefreshOutline />刷新
        </AButton>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载资产图谱统计">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b gr-m-klabel" /></div>
        <div class="v tnum"><span class="sk-b gr-m-kpi" /></div>
        <div class="d"><span class="sk-b gr-m-kpid" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi accent">
        <div class="l"><LayersOutline />资产节点</div>
        <div class="v tnum">{{ stats.nodes }}<small> 个</small></div>
        <div class="d">{{ stats.domains }} 域名 · {{ stats.certs }} 证书<span class="wide-only"> · {{ stats.creds }} 目标</span></div>
      </div>
      <div class="kpi">
        <div class="l"><GitNetworkOutline />链路</div>
        <div class="v tnum">{{ stats.edges }}<small> 条</small></div>
        <div class="d">{{ stats.tasks }} 个部署任务串起来</div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': stats.bare > 0 }">
        <div class="l"><ShieldOutline />裸露的证书</div>
        <div class="v tnum">{{ stats.bare }}<small> 张</small></div>
        <div class="d">已签发 · 未接部署</div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': stats.sharedCreds > 0 }">
        <div class="l"><KeyOutline />单点凭据</div>
        <div class="v tnum">{{ stats.sharedCreds }}<small> 套</small></div>
        <div class="d">最多一套撑着 {{ stats.sharedTasks }} 个任务</div>
      </div>
    </div>

    <div v-if="loadFailed" class="card empty-state gr-loaderr">
      <WarningOutline />
      <b>资产图谱加载失败</b>
      <span>没有取到域名、证书、部署任务与目标凭据的关联数据；图谱为空时不代表没有风险，请检查网络或服务后重试。</span>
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
    <template v-else>
    <div class="gr-toolbar">
      <div class="seg">
        <button :class="{ on: mode === 'all' }" @click="mode = 'all'">全部链路</button>
        <button :class="{ on: mode === 'risk' }" @click="mode = 'risk'">只看有问题的</button>
        <button :class="{ on: mode === 'bare' }" @click="mode = 'bare'">未接入部署</button>
      </div>
      <div class="gr-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜域名、证书、任务或目标" />
        <button v-if="kw" class="gr-clear" @click="kw = ''"><CloseOutline /></button>
      </div>
      <div class="gr-legend">
        <span><i class="dot ok" />正常</span>
        <span><i class="dot warn" />有风险</span>
        <span><i class="dot danger" />有问题</span>
        <span><i class="dot idle" />未使用</span>
      </div>
    </div>

    <div class="card gr-card">
      <div v-if="firstLoading" class="gr-canvas gr-canvas--mirror" aria-busy="true" aria-label="正在加载资产图谱">
        <div class="gr-m-cols">
          <div v-for="n in 4" :key="n" class="gr-m-col">
            <span class="sk-b gr-m-colhead" />
            <span v-for="i in 2" :key="i" class="sk-b gr-m-node" :class="{ second: i > 1 }" />
          </div>
        </div>
      </div>

      <div v-else class="gr-canvas" ref="wrapRef">
        <svg
          ref="svgRef"
          :viewBox="`0 0 ${layout.width} ${layout.height}`"
          :width="layout.width"
          :height="layout.height"
          class="gr-svg"
        >
          <!-- 列标题：每列回答「这一列是什么」 -->
          <g class="gr-cols">
            <text v-for="c in layout.columns" :key="c.kind" :x="c.x" :y="c.y" class="col-t">{{ c.label }}</text>
            <text v-for="c in layout.columns" :key="`${c.kind}-n`" :x="c.x + c.w" :y="c.y" class="col-n" text-anchor="end">
              {{ colCount[c.kind] }}
            </text>
          </g>

          <!-- 连线先画，节点压在上面 -->
          <g class="gr-edges">
            <path
              v-for="e in layout.edges"
              :key="e.id"
              :d="e.path"
              class="ge"
              :class="[e.state, { on: edgeOn(e), dim: edgeDim(e) }]"
            />
          </g>

          <g
            v-for="n in layout.nodes"
            :key="n.id"
            class="gn"
            :class="[n.kind, n.state, { on: nodeOn(n), dim: nodeDim(n), sel: selected?.id === n.id }]"
            :transform="`translate(${n.x},${n.y})`"
            @click="openNode(n)"
            @mouseenter="hoverId = n.id"
            @mouseleave="hoverId = ''"
          >
            <rect :width="n.w" :height="n.h" rx="9" />
            <circle class="st" cx="12" cy="17" r="3" />
            <text class="lb" x="22" y="14">{{ clip(n.label, n.kind === 'domain' ? 24 : 20) }}</text>
            <text class="sb" x="22" y="26">{{ clip(n.sub || '', 24) }}</text>
          </g>
        </svg>
      </div>

      <div v-if="!firstLoading && !layout.nodes.length" class="gr-empty">
        <GitNetworkOutline />
        <b>没有可展示的链路</b>
        <span>先签一张证书，再把它的域名和部署任务串起来。</span>
      </div>
    </div>

    <p class="gr-caption">
      节点按「域名 → 证书 → 部署任务 → 目标凭据」四列排布，同一条链上下游相邻。点任意节点看它的完整链路与影响面；悬停会让无关节点淡出。
    </p>

    <!-- 窄屏：图不可读，换成逐条链路 -->
    <div class="gr-list">
      <div class="gr-list-head">
        <h3>链路清单</h3>
        <span v-if="!firstLoading">{{ chains.length }} 张证书</span>
        <span v-else class="sk-b gr-m-listcount" />
      </div>
      <template v-if="firstLoading">
        <div v-for="n in 3" :key="n" class="gr-chain gr-chain--mirror">
          <div class="gr-chain-top">
            <span class="sk-b gr-m-chainname" />
            <span class="sk-b gr-m-chainstate" />
          </div>
          <div class="gr-chain-flow">
            <span class="sk-b gr-m-pill" />
            <span class="sk-b gr-m-pill" />
            <span class="sk-b gr-m-pill lg" />
            <span class="sk-b gr-m-pill" />
          </div>
        </div>
      </template>
      <template v-else>
        <button v-for="ch in chains" :key="ch.id" class="gr-chain" :class="ch.state" @click="openNode(ch.cert)">
          <div class="gr-chain-top">
            <b>{{ ch.domain }}</b>
            <span class="chip" :class="STATE_META[ch.state].tone"><i class="g" />{{ ch.label }}</span>
          </div>
          <div class="gr-chain-flow">
            <span class="gr-pill">{{ ch.domains }} 域名</span>
            <ChevronForwardOutline />
            <span class="gr-pill cert">{{ ch.certDays }}</span>
            <ChevronForwardOutline />
            <span class="gr-pill" :class="{ muted: !ch.task }">{{ ch.task || '未部署' }}</span>
            <ChevronForwardOutline />
            <span class="gr-pill" :class="{ muted: !ch.cred }">{{ ch.cred || '无目标' }}</span>
          </div>
        </button>
      </template>
    </div>

    <div v-if="firstLoading" class="gr-insights" aria-busy="true" aria-label="正在加载图谱洞察">
      <div v-for="n in 3" :key="n" class="gr-ins gr-ins--mirror">
        <span class="sk-b gr-m-insico" />
        <span class="gr-ins-t">
          <span class="sk-b gr-m-institle" />
          <span class="sk-b gr-insdesc" />
        </span>
      </div>
    </div>
    <div v-else class="gr-insights">
      <button v-for="ins in insights" :key="ins.key" class="gr-ins" :class="ins.tone" @click="ins.go()">
        <span class="gr-ins-ico"><component :is="ins.icon" /></span>
        <span class="gr-ins-t">
          <b>{{ ins.title }}</b>
          <em>{{ ins.desc }}</em>
        </span>
        <ChevronForwardOutline />
      </button>
    </div>
    </template>

    <!-- 节点详情 -->
    <AuroraDrawer
      v-if="selected"
      :show="true"
      size="md"
      :meta="KIND_META[selected.kind].label"
      :title="selected.label"
      :subtitle="STATE_META[selected.state].label"
      :tone="STATE_META[selected.state].tone"
      @update:show="(v: boolean) => !v && (selected = null)"
    >
      <template #icon><component :is="KIND_ICON[selected.kind]" /></template>

          <div class="gr-kv" v-for="row in detailRows" :key="row.label">
            <span>{{ row.label }}</span>
            <b :class="{ mono: row.mono, danger: row.danger, warn: row.warn }">{{ row.value }}</b>
          </div>

          <div class="gr-sec gr-impact" :class="impactTone">
            <h4>{{ kindText.impactTitle }}</h4>
            <p>{{ kindText.impact }}</p>
          </div>

          <div class="gr-sec">
            <h4>上游 <em>{{ ups.length }}</em></h4>
            <button v-for="u in ups" :key="u.id" class="gr-link" @click="openNode(u)">
              <i :class="u.state" />
              <span class="gr-link-t">{{ u.label }}</span>
              <em>{{ KIND_META[u.kind].label }}</em>
              <ChevronForwardOutline />
            </button>
            <p v-if="!ups.length" class="gr-muted">{{ kindText.emptyUp }}</p>
          </div>

          <div class="gr-sec">
            <h4>下游 <em>{{ downs.length }}</em></h4>
            <button v-for="d in downs" :key="d.id" class="gr-link" @click="openNode(d)">
              <i :class="d.state" />
              <span class="gr-link-t">{{ d.label }}</span>
              <em>{{ KIND_META[d.kind].label }}</em>
              <ChevronForwardOutline />
            </button>
            <p v-if="!downs.length" class="gr-muted">{{ kindText.emptyDown }}</p>
          </div>

      <template #foot>
        <AButton @click="selected = null">关闭</AButton>
        <AButton variant="primary" @click="goPage">
          {{ kindText.action }}<ChevronForwardOutline />
        </AButton>
      </template>
    </AuroraDrawer>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertCircleOutline,
  ChevronForwardOutline,
  CloseOutline,
  CloudUploadOutline,
  DownloadOutline,
  GitNetworkOutline,
  GlobeOutline,
  KeyOutline,
  LayersOutline,
  RefreshOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  ShieldOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  KIND_META,
  STATE_META,
  clip,
  layoutGraph,
  relatedIds,
  type GraphOverview,
  type LaidNode,
  type NodeKind,
  type NodeState,
  type RawNode,
} from '../graph';

const router = useRouter();

const KIND_ICON: Record<NodeKind, any> = {
  domain: GlobeOutline,
  cert: ShieldCheckmarkOutline,
  deploy: CloudUploadOutline,
  cred: KeyOutline,
};

const EMPTY: GraphOverview = {
  nodes: [],
  edges: [],
  stats: { nodes: 0, edges: 0, domains: 0, certs: 0, tasks: 0, creds: 0, bare: 0, expired: 0, sharedCreds: 0, sharedTasks: 0, failed: 0 },
};

const data = ref<GraphOverview>({ ...EMPTY });
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const mode = ref<'all' | 'risk' | 'bare'>('all');
const kw = ref('');
const hoverId = ref('');
const selected = ref<LaidNode | null>(null);
const svgRef = ref<SVGSVGElement | null>(null);
const wrapRef = ref<HTMLElement | null>(null);

const stats = computed(() => data.value.stats);
const layout = computed(() => layoutGraph(data.value));

const colCount = computed(() => {
  const m: Record<string, number> = {};
  data.value.nodes.forEach((n) => (m[n.kind] = (m[n.kind] || 0) + 1));
  return m;
});

async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res: any = await api('GET', '/graph/overview', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const d = res?.data ?? res;
    if (!d?.nodes) throw new Error('图谱数据格式异常');
    data.value = d;
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error(`刷新资产图谱失败：${e?.message || '请稍后重试'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

/* ---------------- 高亮与淡化 ---------------- */

const bareIds = computed(() => {
  // 没被任何部署任务接住的**已签发**证书；还在申请中的不算「裸证书」
  const hit = new Set(data.value.edges.filter((e) => e.kind === 'deploys').map((e) => e.from));
  return new Set(
    data.value.nodes
      .filter((n) => n.kind === 'cert' && Number(n.meta?.status) === 3 && !hit.has(n.id))
      .map((n) => n.id),
  );
});

const focusId = computed(() => hoverId.value || selected.value?.id || '');
const related = computed(() => (focusId.value ? relatedIds(data.value.edges, focusId.value) : null));

const kwHit = computed(() => {
  const q = kw.value.trim().toLowerCase();
  if (!q) return null;
  const base = new Set(
    data.value.nodes
      .filter((n) => `${n.label} ${n.sub || ''}`.toLowerCase().includes(q))
      .map((n) => n.id),
  );
  // 命中的是节点，但用户要看的是整条链：域名 → 证书 → 任务 → 凭据
  const out = new Set(base);
  base.forEach((id) => relatedIds(data.value.edges, id).forEach((x) => out.add(x)));
  return out;
});

function nodeDim(n: RawNode) {
  if (kwHit.value) return !kwHit.value.has(n.id);
  if (related.value) return !related.value.has(n.id);
  if (mode.value === 'risk') return n.state === 'ok' || n.state === 'idle';
  if (mode.value === 'bare') return !bareIds.value.has(n.id) && n.kind !== 'domain';
  return false;
}

function nodeOn(n: RawNode) {
  if (kwHit.value) return kwHit.value.has(n.id);
  if (related.value && focusId.value === n.id) return true;
  if (mode.value === 'risk') return n.state === 'danger' || n.state === 'warn';
  if (mode.value === 'bare') return bareIds.value.has(n.id);
  return false;
}

function edgeDim(e: { from: string; to: string }) {
  if (kwHit.value) return !(kwHit.value.has(e.from) && kwHit.value.has(e.to));
  if (related.value) return !(related.value.has(e.from) && related.value.has(e.to));
  return false;
}

function edgeOn(e: { from: string; to: string; state: NodeState }) {
  if (related.value && focusId.value) return related.value.has(e.from) && related.value.has(e.to);
  if (mode.value === 'risk') return e.state === 'danger' || e.state === 'warn';
  return false;
}

/* ---------------- 洞察 ---------------- */

const insights = computed(() => {
  const out: any[] = [];
  const certs = data.value.nodes.filter((n) => n.kind === 'cert');
  const bare = certs.filter((n) => bareIds.value.has(n.id));
  if (bare.length) {
    out.push({
      key: 'bare',
      tone: 'warn',
      icon: ShieldOutline,
      title: `${bare.length} 张证书签了但没推出去`,
      desc: `${bare.slice(0, 3).map((n) => n.label).join('、')}${bare.length > 3 ? ' 等' : ''}——证书有效，但线上用的还是旧的`,
      go: () => {
        mode.value = 'bare';
        scrollToNode(bare[0].id);
      },
    });
  }
  const creds = data.value.nodes.filter((n) => n.kind === 'cred' && Number(n.meta?.used) >= 2);
  if (creds.length) {
    const top = creds.sort((a, b) => Number(b.meta?.used) - Number(a.meta?.used))[0];
    out.push({
      key: 'spof',
      tone: 'danger',
      icon: KeyOutline,
      title: `${top.label} 撑起 ${top.meta?.used} 个部署任务`,
      desc: '这套凭据一旦失效，几条链路一起断——先把它当成单点来对待',
      go: () => openNode(top as LaidNode),
    });
  }
  const broken = data.value.nodes.filter((n) => n.state === 'danger');
  if (broken.length) {
    out.push({
      key: 'broken',
      tone: 'danger',
      icon: AlertCircleOutline,
      title: `${broken.length} 个节点已经出问题`,
      desc: broken.slice(0, 3).map((n) => n.label).join('、') + (broken.length > 3 ? ' 等' : ''),
      go: () => {
        mode.value = 'risk';
        scrollToNode(broken[0].id);
      },
    });
  } else {
    out.push({
      key: 'ok',
      tone: 'ok',
      icon: ShieldCheckmarkOutline,
      title: '链路上没有红点',
      desc: '所有证书、任务与凭据都在可用状态；下一次检查会重新比对',
      go: () => load(),
    });
  }
  return out.slice(0, 3);
});

/* ---------------- 窄屏链路 ---------------- */

const chains = computed(() => {
  const nodeMap = new Map(data.value.nodes.map((n) => [n.id, n]));
  const taskByOid = new Map<string, RawNode>();
  data.value.nodes.filter((n) => n.kind === 'deploy').forEach((t) => {
    taskByOid.set(String(t.meta?.oid), t);
  });
  const credByTask = new Map<string, RawNode>();
  data.value.edges.filter((e) => e.kind === 'uses').forEach((e) => {
    const c = nodeMap.get(e.to);
    if (c) credByTask.set(e.from, c);
  });

  return data.value.nodes
    .filter((n) => n.kind === 'cert')
    .map((c) => {
      const task = taskByOid.get(String(c.meta?.oid));
      const cred = task ? credByTask.get(task.id) : undefined;
      const domainCount = data.value.edges.filter((e) => e.to === c.id && e.kind === 'covers').length;
      const state = [c.state, task?.state, cred?.state].includes('danger')
        ? 'danger'
        : [c.state, task?.state, cred?.state].includes('warn')
          ? 'warn'
          : c.state;
      const days = c.meta?.days;
      const label =
        state === 'ok'
          ? '正常'
          : state === 'warn'
            ? '有风险'
            : state === 'danger'
              ? '有问题'
              : task
                ? '任务暂停'
                : Number(c.meta?.status) === 3
                  ? '未部署'
                  : '未签发';
      return {
        label,
        id: c.id,
        oid: c.meta?.oid,
        certDays: days === null || days === undefined ? '未签发' : days < 0 ? `过期 ${-days} 天` : `${days} 天`,
        domain: c.label,
        domains: domainCount,
        state: state as NodeState,
        task: task?.label || '',
        cred: cred?.label || '',
        cert: { ...c, x: 0, y: 0, w: 0, h: 0 } as LaidNode,
      };
    });
});

/* ---------------- 详情 ---------------- */

function openNode(n: RawNode) {
  selected.value = { ...(n as LaidNode) };
}

const ups = computed(() => {
  if (!selected.value) return [];
  const map = new Map(data.value.nodes.map((n) => [n.id, n]));
  return data.value.edges
    .filter((e) => e.to === selected.value!.id)
    .map((e) => map.get(e.from))
    .filter((n): n is RawNode => !!n);
});

const downs = computed(() => {
  if (!selected.value) return [];
  const map = new Map(data.value.nodes.map((n) => [n.id, n]));
  return data.value.edges
    .filter((e) => e.from === selected.value!.id)
    .map((e) => map.get(e.to))
    .filter((n): n is RawNode => !!n);
});

const detailRows = computed(() => {
  const n = selected.value;
  if (!n) return [];
  const m = n.meta || {};
  const rows: { label: string; value: string; mono?: boolean; danger?: boolean; warn?: boolean }[] = [];
  if (n.kind === 'domain') {
    rows.push({ label: '解析记录', value: m.managed ? `${m.recordcount} 条` : '未纳入域名管理', mono: true });
    rows.push({ label: '分类', value: String(m.category || '—') });
    rows.push({ label: '域名到期', value: String(m.expiretime || '未设置'), mono: true, warn: !!m.expiretime && new Date(m.expiretime.replace(/-/g, '/')).getTime() < Date.now() });
    if (m.remark) rows.push({ label: '备注', value: String(m.remark) });
  } else if (n.kind === 'cert') {
    rows.push({ label: '订单', value: `#${m.oid}`, mono: true });
    rows.push({ label: '颁发机构', value: String(m.issuer || '未签发'), mono: true });
    rows.push({ label: '密钥', value: String(m.keytype || '—'), mono: true });
    rows.push({
      label: '到期时间',
      value: m.expiretime ? `${m.expiretime}${typeof m.days === 'number' ? `（${m.days < 0 ? `已过期 ${-m.days} 天` : `${m.days} 天后`}）` : ''}` : '未签发',
      mono: true,
      danger: typeof m.days === 'number' && m.days < 0,
      warn: typeof m.days === 'number' && m.days >= 0 && m.days <= 30,
    });
    rows.push({ label: '覆盖域名', value: `${(m.domains || []).length} 个`, mono: true });
    rows.push({ label: '自动续签', value: Number(m.isauto) === 1 ? '已开启' : '未开启', warn: Number(m.isauto) !== 1 });
    if (m.error) rows.push({ label: '失败原因', value: String(m.error), danger: true });
  } else if (n.kind === 'deploy') {
    rows.push({ label: '绑定订单', value: `#${m.oid}`, mono: true });
    rows.push({ label: '部署商', value: String(m.provider || '—') });
    rows.push({ label: '上次部署', value: String(m.lasttime || '从未'), mono: true });
    if (Array.isArray(m.nodes) && m.nodes.length) {
      rows.push({ label: '节点', value: `${m.nodes.filter((x: any) => x.status === 'ok').length}/${m.nodes.length} 正常` });
    }
    rows.push({ label: '跟随续签', value: m.followRenew ? '是' : '否', warn: !m.followRenew });
    if (m.error) rows.push({ label: '失败原因', value: String(m.error), danger: true });
  } else {
    rows.push({ label: '类型', value: KIND_META[n.kind].label === '目标' ? String(m.type || '') : String(m.type || ''), mono: true });
    rows.push({ label: '被引用', value: `${m.used || 0} 个任务`, danger: Number(m.used) >= 2 });
    rows.push({ label: '凭据到期', value: String(m.expireAt || '长期有效'), mono: true });
    rows.push({ label: '最近验证', value: m.verifyOk ? '通过' : '未通过', danger: !m.verifyOk });
    rows.push({ label: '归属人', value: String(m.owner || '—') });
  }
  return rows;
});

const kindText = computed(() => {
  const n = selected.value;
  if (!n) return { emptyUp: '', emptyDown: '', impactTitle: '', impact: '', action: '' };
  const upN = ups.value.length;
  const downN = downs.value.length;
  if (n.kind === 'domain') {
    return {
      emptyUp: '这是链路的起点，上面没有东西。',
      emptyDown: '还没有证书覆盖这个域名。',
      impactTitle: '影响面',
      impact: downN
        ? `这个域名被 ${downN} 张证书覆盖；域名一旦解析不了，证书续签的 DNS 验证也会一起失败。`
        : '没有证书覆盖它——如果它对外提供 HTTPS，这里就是断点。',
      action: '去域名工作台',
    };
  }
  if (n.kind === 'cert') {
    const expired = typeof n.meta?.days === 'number' && n.meta.days < 0;
    return {
      emptyUp: '没有域名绑定这张证书。',
      emptyDown: '没有部署任务接住这张证书。',
      impactTitle: '影响面',
      impact: downN
        ? `这张证书覆盖 ${upN} 个域名，通过 ${downN} 个任务推送。证书换掉之后，这些任务需要重新部署一次才生效。`
        : expired
          ? `这张证书已过期 ${-Number(n.meta?.days)} 天，而且没有部署任务——覆盖的 ${upN} 个域名现在大概率已经在报证书错误。`
          : `这张证书覆盖 ${upN} 个域名，但没有部署任务。续签成功也不会自动上线——这是「裸证书」。`,
      action: '去证书中心',
    };
  }
  if (n.kind === 'deploy') {
    return {
      emptyUp: '这个任务没有绑定证书订单。',
      emptyDown: '这个任务没有配置部署目标。',
      impactTitle: '影响面',
      impact: `任务失败不影响证书本身，也不影响其他任务——但这一条链路上的机器会继续用旧证书，直到下次成功为止。`,
      action: '去部署任务',
    };
  }
  return {
    emptyUp: '没有任务在用这套凭据。',
    emptyDown: '凭据是链路的终点。',
    impactTitle: '影响面',
    impact: upN
      ? `这套凭据被 ${upN} 个任务使用。它过期或被撤销时，这些任务会同时认证失败——修一次，全部恢复。`
      : '这套凭据目前没有任务在用，可以安全删除或留作备用。',
    action: '去部署账户',
  };
});

const impactTone = computed(() => {
  const n = selected.value;
  if (!n) return '';
  if (n.kind === 'cert' && !downs.value.length) return 'warn';
  if (n.state === 'danger') return 'danger';
  return '';
});

function goPage() {
  const n = selected.value;
  if (!n) return;
  const map: Record<NodeKind, string> = {
    domain: n.meta?.domainId ? `/v2/domains/${n.meta.domainId}` : '/v2/domains',
    cert: '/v2/certificates',
    deploy: '/v2/deploy',
    cred: '/v2/deploy-accounts',
  };
  selected.value = null;
  router.push(map[n.kind]);
}

/* ---------------- 定位与导出 ---------------- */

function scrollToNode(id: string) {
  const n = layout.value.nodes.find((x) => x.id === id);
  const wrap = wrapRef.value;
  if (!n || !wrap) return;
  wrap.scrollTo({ top: Math.max(0, n.y - 120), behavior: 'smooth' });
}

function exportSvg() {
  const el = svgRef.value;
  if (!el) return;
  const clone = el.cloneNode(true) as SVGSVGElement;
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = `
    .col-t{font:600 10px ui-monospace,monospace;letter-spacing:.14em;fill:#6d7b94;text-transform:uppercase}
    .col-n{font:10px ui-monospace,monospace;fill:#4c5a72}
    .ge{fill:none;stroke:rgba(120,140,170,.34);stroke-width:1.2}
    .ge.danger{stroke:rgba(217,45,75,.5)}
    .ge.warn{stroke:rgba(255,196,107,.42)}
    .gn rect{fill:#111a29;stroke:rgba(255,255,255,.13);stroke-width:1}
    .gn .lb{font:600 11px Inter,'Noto Sans SC',sans-serif;fill:#e8eefb}
    .gn .sb{font:9.5px ui-monospace,monospace;fill:#8b97ad}
    .gn .st{fill:#3be39b}
    .gn.warn .st{fill:#ffc46b}.gn.warn rect{stroke:rgba(255,196,107,.45)}
    .gn.danger .st{fill:#ff5470}.gn.danger rect{stroke:rgba(255,84,112,.5)}
    .gn.idle .st{fill:#5c6a82}.gn.idle rect{stroke:rgba(255,255,255,.09)}
    .gn.dim{opacity:.16}
    .gn.on rect{stroke:rgba(43,232,176,.6);stroke-width:1.4}
    .ge.dim{opacity:.08}
    .ge.on{stroke:rgba(43,232,176,.75);stroke-width:1.6}
  `;
  clone.insertBefore(style, clone.firstChild);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.style.background = '#06080f';
  const str = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  a.download = `dnsmgr-graph-${day}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

onMounted(() => load());
onBeforeUnmount(() => {
  selected.value = null;
});
</script>

<style scoped>
.gr-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.gr-search {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  width: 250px;
}
.gr-search svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
}
.gr-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 12px;
}
.gr-search input::placeholder {
  color: var(--text-4);
}
.gr-clear {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
}
.gr-clear svg {
  width: 11px;
  height: 11px;
}
.gr-legend {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 11px;
  color: var(--text-3);
}
.gr-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  display: inline-block;
}
.dot.ok {
  background: var(--ok);
}
.dot.warn {
  background: var(--warn);
}
.dot.danger {
  background: var(--danger);
}
.dot.idle {
  background: var(--text-4);
}

.gr-card {
  padding: 10px 12px;
}
.gr-canvas {
  overflow: auto;
  border-radius: 12px;
  background:
    radial-gradient(60rem 24rem at 20% -20%, color-mix(in srgb, var(--accent) 7%, transparent), transparent 70%),
    linear-gradient(color-mix(in srgb, var(--text) 3.2%, transparent) 1px, transparent 1px) 0 0 / 100% 42px,
    linear-gradient(90deg, color-mix(in srgb, var(--text) 3.2%, transparent) 1px, transparent 1px) 0 0 / 42px 100%;
  scrollbar-width: thin;
}
.gr-svg {
  display: block;
}
/* 浅色下 14% 的灰几乎看不见：连线是图的主干，得提到 24% */
[data-theme='light'] .ge {
  stroke: color-mix(in srgb, var(--text) 24%, transparent);
}
[data-theme='light'] .ge.danger {
  stroke: color-mix(in srgb, var(--danger) 52%, transparent);
}
[data-theme='light'] .ge.warn {
  stroke: color-mix(in srgb, var(--warn) 46%, transparent);
}
[data-theme='light'] .gr-canvas {
  background:
    radial-gradient(60rem 24rem at 20% -20%, color-mix(in srgb, var(--accent) 8%, transparent), transparent 70%),
    linear-gradient(color-mix(in srgb, var(--text) 5%, transparent) 1px, transparent 1px) 0 0 / 100% 42px,
    linear-gradient(90deg, color-mix(in srgb, var(--text) 5%, transparent) 1px, transparent 1px) 0 0 / 42px 100%;
}
.col-t {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  fill: var(--text-4);
}
.col-n {
  font-family: var(--font-mono);
  font-size: 9.5px;
  fill: var(--text-4);
  opacity: 0.7;
}
.ge {
  fill: none;
  stroke: color-mix(in srgb, var(--text) 14%, transparent);
  stroke-width: 1.1;
  transition: opacity var(--dur-2), stroke var(--dur-2), stroke-width var(--dur-2);
}
.ge.danger {
  stroke: color-mix(in srgb, var(--danger) 40%, transparent);
}
.ge.warn {
  stroke: color-mix(in srgb, var(--warn) 34%, transparent);
}
.ge.on {
  stroke: color-mix(in srgb, var(--accent) 62%, transparent);
  stroke-width: 1.5;
  stroke-dasharray: 5 6;
  animation: gr-flow 1.1s linear infinite;
}
/* 流动的线跟着链路状态走：出问题的链路不能画成绿色 */
.ge.on.danger {
  stroke: color-mix(in srgb, var(--danger) 72%, transparent);
}
.ge.on.warn {
  stroke: color-mix(in srgb, var(--warn) 64%, transparent);
}
.ge.dim {
  opacity: 0.1;
}
@keyframes gr-flow {
  to {
    stroke-dashoffset: -11;
  }
}
.gn {
  cursor: pointer;
  transform-box: fill-box;
  transform-origin: center;
  transition: scale var(--press-dur) var(--press-ease), opacity var(--dur-1) var(--ease);
}
.gn:active {
  scale: 0.96;
  opacity: 0.86;
}
.gn rect {
  fill: var(--surface);
  stroke: var(--line-2);
  stroke-width: 1;
  transition: stroke var(--dur-2), fill var(--dur-2);
}
.gn:hover rect,
.gn.sel rect {
  stroke: color-mix(in srgb, var(--accent) 55%, transparent);
}
.gn.on rect {
  stroke: color-mix(in srgb, var(--accent) 62%, transparent);
  stroke-width: 1.3;
}
.gn .st {
  fill: var(--ok);
}
.gn.warn .st {
  fill: var(--warn);
}
.gn.warn rect {
  stroke: color-mix(in srgb, var(--warn) 40%, var(--line-2));
}
.gn.danger .st {
  fill: var(--danger);
}
.gn.danger rect {
  stroke: color-mix(in srgb, var(--danger) 45%, var(--line-2));
}
.gn.idle .st {
  fill: var(--text-4);
}
.gn.idle rect {
  fill: color-mix(in srgb, var(--text) 3%, var(--surface));
}
.gn .lb {
  font-family: var(--font-ui);
  font-size: 11px;
  font-weight: 600;
  fill: var(--text);
}
.gn .sb {
  font-family: var(--font-mono);
  font-size: 9.5px;
  fill: var(--text-4);
}
.gn.dim {
  opacity: 0.16;
}
.gn {
  transition: opacity var(--dur-2), scale var(--press-dur) var(--press-ease);
}

/* ---------- 首屏镜像骨架 / 错误态 ---------- */
.gr-m-klabel { display: inline-block; width: 56px; height: 10px; border-radius: 5px; }
.gr-m-kpi { display: inline-block; width: 52px; height: 21px; border-radius: 6px; vertical-align: middle; }
.gr-m-kpid { display: inline-block; width: 76%; height: 9px; border-radius: 5px; margin-top: 3px; }
.gr-canvas--mirror { cursor: default; }
.gr-m-cols {
  display: grid;
  grid-template-columns: repeat(4, minmax(150px, 1fr));
  gap: 42px;
  padding: 28px 24px;
  min-height: 460px;
  align-content: start;
}
.gr-m-col { display: flex; flex-direction: column; min-width: 0; }
.gr-m-colhead { width: 70px; height: 10px; border-radius: 4px; margin-bottom: 12px; }
.gr-m-node { width: 100%; height: 40px; border-radius: 9px; }
.gr-m-node.second { margin-top: 44px; }
.gr-m-listcount { display: inline-block; width: 56px; height: 10px; border-radius: 4px; }
.gr-chain--mirror { cursor: default; }
.gr-chain--mirror:hover { border-color: var(--line); }
.gr-m-chainname { width: 44%; height: 12px; border-radius: 5px; }
.gr-m-chainstate { width: 50px; height: 18px; border-radius: 5px; margin-left: auto; flex: 0 0 auto; }
.gr-m-pill { width: 44px; height: 18px; border-radius: 5px; }
.gr-m-pill.lg { width: 64px; }
.gr-ins--mirror { cursor: default; }
.gr-ins--mirror:hover { border-color: var(--line); transform: none; }
.gr-m-insico { width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto; }
.gr-m-institle { display: block; width: 52%; height: 12px; border-radius: 5px; }
.gr-insdesc { display: block; width: 84%; height: 9px; border-radius: 4px; margin-top: 5px; }
.gr-loaderr { border-radius: var(--r-lg); padding: 46px 20px; }
.gr-loaderr > svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.gr-loaderr b { font-size: 13.5px; color: var(--text); }
.gr-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 460px; }
.gr-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 70px 20px;
  text-align: center;
}
.gr-empty svg {
  width: 26px;
  height: 26px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.6;
}
.gr-empty b {
  font-size: 13px;
}
.gr-empty span {
  font-size: 11.5px;
  color: var(--text-3);
}

.gr-caption {
  margin: 10px 2px 0;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-4);
}

.gr-insights {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
}
.gr-ins {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 13px 14px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur-2), transform var(--dur-2) var(--ease);
}
.gr-ins:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--accent) 24%, var(--line));
}
.gr-ins-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text-2);
}
.gr-ins-ico svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.gr-ins.danger .gr-ins-ico {
  background: color-mix(in srgb, var(--danger) 11%, transparent);
  color: var(--danger);
}
.gr-ins.warn .gr-ins-ico {
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
}
.gr-ins.ok .gr-ins-ico {
  background: color-mix(in srgb, var(--ok) 11%, transparent);
  color: var(--ok);
}
.gr-ins-t {
  flex: 1;
  min-width: 0;
}
.gr-ins-t b {
  display: block;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gr-ins-t em {
  display: block;
  font-style: normal;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-3);
  margin-top: 3px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.gr-ins > svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
}

/* 窄屏链路清单 */
.gr-list {
  display: none;
}
.gr-list-head {
  display: flex;
  align-items: baseline;
  gap: 9px;
  margin-bottom: 10px;
}
.gr-list-head h3 {
  margin: 0;
  font-size: 13.5px;
}
.gr-list-head span {
  font-size: 11px;
  color: var(--text-4);
}
.gr-chain {
  display: block;
  width: 100%;
  padding: 12px 13px;
  margin-bottom: 9px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  text-align: left;
  cursor: pointer;
}
.gr-chain.danger {
  border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
}
.gr-chain.warn {
  border-color: color-mix(in srgb, var(--warn) 26%, var(--line));
}
.gr-chain-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 9px;
}
.gr-chain-top b {
  font-size: 12.5px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gr-chain-flow {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.gr-chain-flow > svg {
  width: 11px;
  height: 11px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
}
.gr-pill {
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gr-pill.cert {
  font-family: var(--font-mono);
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
}
.gr-pill.muted {
  color: var(--text-4);
  text-decoration: line-through;
}

.gr-kv {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
  padding: 7px 0;
  border-bottom: 1px dashed var(--line);
}
.gr-kv span {
  font-size: 11px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.gr-kv b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  text-align: right;
  word-break: break-all;
}
.gr-kv b.mono {
  font-family: var(--font-mono);
  font-size: 10.5px;
}
.gr-kv b.danger {
  color: var(--danger);
}
.gr-kv b.warn {
  color: var(--warn);
}

.gr-sec {
  padding: 15px 0 0;
}
.gr-sec h4 {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 8px;
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-3);
}
.gr-sec h4 em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  letter-spacing: 0;
}
.gr-link {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 9px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--text-2);
  text-align: left;
  cursor: pointer;
  margin-bottom: 5px;
}
.gr-link:hover {
  border-color: color-mix(in srgb, var(--accent) 26%, var(--line));
}
.gr-link > i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--ok);
}
.gr-link > i.warn {
  background: var(--warn);
}
.gr-link > i.danger {
  background: var(--danger);
}
.gr-link > i.idle {
  background: var(--text-4);
}
.gr-link-t {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gr-link em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.gr-link svg {
  width: 12px;
  height: 12px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
  flex: 0 0 auto;
}
.gr-muted {
  margin: 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-4);
}
.gr-impact {
  margin-top: 16px;
  padding: 12px 13px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 16%, transparent);
  background: color-mix(in srgb, var(--accent) 5%, var(--surface-2));
}
.gr-impact h4 {
  margin-bottom: 6px;
  color: var(--text-3);
}
.gr-impact p {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--text-2);
}
.gr-impact.warn {
  border-color: color-mix(in srgb, var(--warn) 22%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, var(--surface-2));
}
.gr-impact.danger {
  border-color: color-mix(in srgb, var(--danger) 22%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, var(--surface-2));
}

@media (max-width: 1240px) {
  .gr-legend {
    width: 100%;
    margin-left: 0;
  }
}
@media (max-width: 1024px) {
  .gr-legend,
  .gr-export {
    display: none;
  }
  .gr-card,
  .gr-caption,
  .gr-toolbar .gr-search {
    display: none;
  }
  .gr-list {
    display: block;
  }
  .gr-toolbar {
    margin-bottom: 10px;
  }
  .gr-insights {
    grid-template-columns: 1fr;
    margin-top: 12px;
  }
}
@media (max-width: 600px) {
  .gr-toolbar .seg {
    width: 100%;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .gr-toolbar .seg::-webkit-scrollbar {
    display: none;
  }
  .gr-toolbar .seg button {
    flex: 1;
    white-space: nowrap;
  }
  .gr-pill {
    max-width: 108px;
  }
}
</style>
