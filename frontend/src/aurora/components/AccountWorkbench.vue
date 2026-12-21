<template>
  <AuroraDrawer
    :show="true"
    size="lg"
    :meta="`${providerMeta(account.type).name} · ${sourcesLabel} · #${account.id}`"
    :title="account.name"
    :accent="providerMeta(account.type).color"
    :busy="busy"
    @update:show="() => $emit('close')"
  >
    <template #icon><b class="aw-ini">{{ providerMeta(account.type).initial }}</b></template>
    <template v-if="account.disabled" #tags><span class="chip neutral">已停用</span></template>

        <!-- 一句话判断 -->
        <div class="aw-verdict" :class="verdictView.tone">
          <span class="ic"><component :is="verdictIcon" /></span>
          <div>
            <div class="t">{{ verdictView.title }}</div>
            <div class="s">{{ verdictView.sub }}</div>
          </div>
        </div>

        <button v-if="credAlerts.length" class="aw-alert" @click="openAlert">
          <WarningOutline />
          <span>告警中心跟踪中 · <b>{{ credAlerts[0].title }}</b></span>
          <em>#{{ credAlerts[0].id }} →</em>
        </button>

        <div v-if="locked" class="aw-actions">
          <AButton size="sm" variant="primary" :disabled="busy" @click="unlockOpen = true">
            <LockClosedOutline />解锁保险库
          </AButton>
          <span class="hint" style="align-self: center">解锁只在本会话内有效，不会把主密码存到浏览器里。</span>
        </div>

        <!-- 轮换提示 -->
        <div v-if="rotation" class="aw-rolled">
          <div class="top">
            <ShieldCheckmarkOutline />
            <div>
              <div class="t">{{ rotation.text }}</div>
              <div class="s">{{ rotation.remainText }}；如出现问题可回滚至旧凭据，无需重新填写。</div>
            </div>
          </div>
          <AButton v-if="rotation.canRollback" size="sm" :disabled="busy" @click="rollbackOpen = true">回滚到旧凭据</AButton>
        </div>

        <!-- 影响范围 -->
        <div class="section-title">影响范围</div>
        <div v-if="impact.total === 0" class="aw-empty">
          <p>还没有域名、站点或证书挂在这个账户下。</p>
          <p class="hint">删除不会影响任何东西——但也说明它还没被真正用起来。</p>
        </div>
        <div v-else class="aw-impact">
          <div v-for="g in groups" :key="g.kind" class="aw-group">
            <div class="h">
              <component :is="g.icon" />
              <span>{{ g.label }}</span>
              <b class="tnum">{{ g.items.length }}</b>
            </div>
            <button
              v-for="it in previewItems(g.items, 3)"
              :key="it.id"
              class="aw-item"
              @click="goItem(it)"
            >
              <span class="n">{{ it.name }}</span>
              <span class="s">{{ it.sub }}</span>
              <ChevronForwardOutline />
            </button>
            <button v-if="g.items.length > 3" class="aw-more" @click="goGroup(g.kind)">
              还有 {{ g.items.length - 3 }} 个 · 全部查看
            </button>
            <div v-else-if="g.items.length === 0" class="aw-none">没有{{ g.label }}</div>
          </div>
        </div>

        <!-- 凭据 -->
        <div v-if="!locked" class="section-title" style="margin-top: 20px">
          凭据状态
          <button class="aw-link" @click="$emit('history')">轮换记录 →</button>
        </div>
        <div v-if="detailFirstLoading" class="aw-health aw-mirror" aria-busy="true" aria-label="正在读取凭据状态">
          <div v-for="n in 3" :key="n" class="cell">
            <div class="l"><span class="sk-b aw-m-label" /></div>
            <div class="v"><span class="sk-b aw-m-value" /></div>
          </div>
        </div>
        <div v-else-if="loadError && !detail" class="aw-loaderr">
          <span><WarningOutline />凭据状态读取失败，请重试</span>
          <AButton size="sm" :loading="loading" @click="load">重新读取</AButton>
        </div>
        <div v-else class="aw-health">
          <div class="cell">
            <div class="l">最近探测</div>
            <div class="v" :class="detail?.health.ok ? 'ok' : 'bad'">{{ detail ? agoText(detail.health.lastProbeMinAgo) : '—' }}</div>
          </div>
          <div class="cell">
            <div class="l">连续失败</div>
            <div class="v" :class="detail && detail.health.fails ? 'bad' : ''">{{ detail?.health.fails ?? 0 }} 次</div>
          </div>
          <div class="cell">
            <div class="l">轮换</div>
            <div class="v" style="font-size: 13px">{{ rotation ? rotation.remainText : '没轮换过' }}</div>
          </div>
        </div>

        <div v-if="!locked" class="aw-actions">
          <AButton size="sm" :loading="busyAct === 'probe'" :disabled="busy" @click="probeNow">
            <RefreshOutline />重新探测
          </AButton>
          <AButton size="sm" :disabled="locked || busy" @click="rotateOpen = true">
            <SwapHorizontalOutline />轮换凭据
          </AButton>
          <AButton
            v-for="m in memberSources"
            :key="m.source"
            size="sm"
            :disabled="locked || busy"
            @click="$emit('edit', m)"
          >
            编辑「{{ sourceLabel(m.source) }}」
          </AButton>
        </div>

        <div v-if="errorInfo" class="aw-error" :class="errorInfo.tone">
          <div class="tag">{{ errorInfo.label }}</div>
          <div class="body">
            <div class="text">{{ detail?.health.error?.text }}</div>
            <div class="act">{{ errorInfo.action }}</div>
          </div>
        </div>

        <div v-if="detailFirstLoading" class="aw-probes aw-mirror" aria-hidden="true">
          <div v-for="n in 2" :key="n" class="row">
            <span class="sk-b aw-m-dot" />
            <span class="sk-b aw-m-time" />
            <span class="sk-b aw-m-res" />
          </div>
        </div>
        <div v-else-if="probes.length" class="aw-probes">
          <div v-for="p in probes" :key="p.atMinAgo" class="row">
            <span class="dot" :class="p.ok ? 'ok' : 'bad'" />
            <span class="t mono">{{ p.atMinAgo === 0 ? '刚刚' : `${p.atMinAgo} 分钟前` }}</span>
            <span class="r" :class="p.ok ? 'ok' : 'bad'">{{ p.ok ? (p.ms ? `${p.ms}ms` : '通过') : '失败' }}</span>
            <span class="e">{{ p.ok ? '' : p.error }}</span>
          </div>
        </div>

        <!-- 账户信息 -->
        <div class="section-title" style="margin-top: 20px">账户信息</div>
        <div class="info-row"><span class="k">账户记录 ID</span><span class="v mono">{{ memberIds }}</span></div>
        <div class="info-row"><span class="k">能力</span><span class="v">{{ capsText }}</span></div>
        <div class="info-row"><span class="k">归属</span><span class="v">{{ account.visibility === 'private' ? '私有账户' : '共享账户' }}</span></div>
        <div class="info-row"><span class="k">接入时间</span><span class="v mono">{{ account.addtime || '—' }}</span></div>
        <div v-if="account.remark" class="info-row"><span class="k">备注</span><span class="v">{{ account.remark }}</span></div>

    <template #foot>
      <AButton :disabled="busy" @click="$emit('close')">关闭</AButton>
      <AButton v-if="account.disabled" :loading="busyAct === 'enable'" :disabled="busy" @click="doEnable">恢复启用</AButton>
      <AButton v-else :disabled="busy" @click="disableOpen = true">停用账户</AButton>
      <AButton v-if="canRemove(impact)" variant="danger" :loading="busyAct === 'remove'" :disabled="busy" @click="removeOpen = true">移除账户</AButton>
    </template>
  </AuroraDrawer>

  <!-- 轮换 -->
    <AppModal
      v-if="rotateOpen"
      title="轮换凭据"
      subtitle="先验证再切换；旧凭据保留 7 天，出问题可以回滚"
      :icon="SwapHorizontalOutline"
      size="md"
      :busy="rotating"
      @close="closeRotate"
    >
      <p class="aw-note">
        轮换不会中断同步：新凭据验证通过后才切换，切换失败时继续使用旧凭据。
      </p>
      <SchemaForm v-if="rotateSchema.length" :schema="rotateSchema" :model="rotateForm" :errors="rotateErrors" narrow />
      <div v-else class="aw-note warn">这个服务商没有可填写的凭据字段，无法在这里轮换。</div>

      <div v-if="steps.length" class="aw-steps">
        <div v-for="(s, i) in steps" :key="i" class="aw-step" :class="{ bad: !s.ok }">
          <span class="n">{{ i + 1 }}</span>
          <div>
            <div class="l">{{ s.label }}</div>
            <div class="d">{{ s.note }}</div>
          </div>
          <component :is="s.ok ? CheckmarkCircleOutline : CloseCircleOutline" />
        </div>
      </div>

      <template #foot>
        <span class="left">验证只在服务商侧读一次资源，不改任何配置</span>
        <AButton :disabled="rotateAny" @click="closeRotate">取消</AButton>
        <AButton :loading="testing" :disabled="rotateAny || !filled" @click="doRotate('test')">只验证</AButton>
        <AButton variant="primary" :loading="rotating" :disabled="rotateAny || !tested" @click="doRotate('apply')">验证并切换</AButton>
      </template>
    </AppModal>

    <!-- 回滚 -->
    <ConfirmDialog
      v-if="rollbackOpen"
      title="回滚到旧凭据"
      :message="`将「${account.name}」恢复为轮换前的凭据。旧凭据仍在保留期内，回滚后立即生效。`"
      hint="如果新凭据是被人为吊销的，回滚会再次失败"
      confirm-text="确认回滚"
      :busy="busy"
      @close="rollbackOpen = false"
      @confirm="doRollback"
    />

    <!-- 停用 -->
    <ConfirmDialog
      v-if="disableOpen"
      :danger="false"
      title="停用账户"
      :message="`停用后「${account.name}」不再参与同步：它名下的 ${impact.total} 个资源会保留现状，但不会再被更新。`"
      hint="凭据与数据都保留，随时可以恢复启用"
      confirm-text="确认停用"
      :busy="busy"
      @close="disableOpen = false"
      @confirm="doDisable"
    />

    <!-- 移除 -->
    <ConfirmDialog
      v-if="removeOpen"
      danger
      title="移除账户"
      :message="`移除「${account.name}」后，这张卡的凭据会一起删掉，且不能恢复。`"
      hint="仅删除账户记录，不会动服务商侧的配置"
      confirm-text="确认移除"
      :busy="busy"
      @close="removeOpen = false"
      @confirm="doRemove"
    />

    <!-- 解锁保险库 -->
    <AppModal
      v-if="unlockOpen"
      title="解锁保险库"
      subtitle="私有账户的凭据用主密码加密，本次会话内有效"
      :icon="LockClosedOutline"
      size="sm"
      :busy="busy"
      @close="unlockOpen = false"
    >
      <div class="field">
        <label>主密码</label>
        <div class="control">
          <input v-model="passphrase" type="password" placeholder="至少 4 位（演示环境）" @keyup.enter="doUnlock" />
        </div>
        <div class="hint">解锁只影响当前会话；关掉浏览器后需要重新解锁。</div>
      </div>
      <template #foot>
        <AButton :disabled="busy" @click="unlockOpen = false">取消</AButton>
        <AButton variant="primary" :loading="busyAct === 'unlock'" :disabled="busy || passphrase.length < 4" @click="doUnlock">解锁</AButton>
      </template>
    </AppModal>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  LockClosedOutline,
  ShieldCheckmarkOutline,
  SwapHorizontalOutline,
  RefreshOutline,
  CheckmarkCircleOutline,
  CloseCircleOutline,
  WarningOutline,
  InformationCircleOutline,
  ChevronForwardOutline,
  GlobeOutline,
  CloudOutline,
  RibbonOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { CAP_META, providerMeta } from '../lib';
import {
  type AccountDetail,
  type ImpactItem,
  type Member,
  PROBE_META,
  agoText,
  canRemove,
  impactOf,
  previewItems,
  rotationOf,
  verdictOf,
} from '../providers';
import { type SchemaField } from '../form';
import SchemaForm from './SchemaForm.vue';
import AuroraDrawer from './AuroraDrawer.vue';
import AButton from './AButton.vue';
import AppModal from './AppModal.vue';
import ConfirmDialog from './ConfirmDialog.vue';

const props = defineProps<{
  account: {
    key: string;
    id: number;
    type: string;
    name: string;
    remark?: string;
    addtime?: string;
    visibility?: string;
    caps: string[];
    configError: boolean;
    disabled?: boolean;
    members: { source: 'dns' | 'cdn' | 'cert'; id: number }[];
  };
  fields: SchemaField[];
  sources: { domains: any[]; sites: any[]; certs: any[] };
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'edit', member: Member): void;
  (e: 'changed'): void;
  (e: 'history'): void;
}>();

const router = useRouter();

const loading = ref(true);
const loadError = ref(false);
const details = ref<Record<string, AccountDetail>>({});
/** 告警中心跟踪中（有的话） */
const credAlerts = ref<any[]>([]);
const busy = ref(false);
/** 当前进行中的动作，用于只让对应按钮显示转圈 */
const busyAct = ref<'' | 'probe' | 'rollback' | 'disable' | 'enable' | 'remove' | 'unlock'>('');

const rollbackOpen = ref(false);
const removeOpen = ref(false);
const rotateOpen = ref(false);
const unlockOpen = ref(false);
const disableOpen = ref(false);
const passphrase = ref('');

const rotateForm = reactive<Record<string, any>>({});
const rotateErrors = ref<Record<string, string>>({});
const steps = ref<{ label: string; ok: boolean; note: string }[]>([]);
const testing = ref(false);
const rotating = ref(false);
const tested = ref(false);

const memberSources = computed<Member[]>(() => {
  const seen = new Set<string>();
  return props.account.members
    .filter((m) => (seen.has(m.source) ? false : (seen.add(m.source), true)))
    .map((m) => ({ ...m, name: props.account.name }));
});

const sourcesLabel = computed(() => [...new Set(memberSources.value.map((m) => sourceLabel(m.source)))].join(' · '));
const memberIds = computed(() => props.account.members.map((m) => `${m.source}#${m.id}`).join(' / '));
const capsText = computed(() =>
  props.account.caps.map((c) => CAP_META[c as keyof typeof CAP_META]?.label || c).join(' · '),
);

function sourceLabel(s: string) {
  return s === 'dns' ? '域名解析' : s === 'cdn' ? '加速与边缘' : '证书 / 部署';
}

/** 合并账户里「最坏的那一条」代表整张卡：一个成员的钥匙失效，这个账户就不能算健康 */
function rankOf(d: AccountDetail): number {
  if (d.vault === 'locked') return 6;
  const e = d.health.error?.type;
  if (!d.health.ok && (e === 'auth' || e === 'perm')) return 5;
  if (!d.health.ok && e === 'net') return 4;
  if (!d.health.ok) return 4;
  if (d.health.fails >= 2) return 4;
  if (d.health.lastProbeMinAgo == null) return 3;
  return 1;
}

const detail = computed<AccountDetail | null>(() => {
  const list = Object.values(details.value);
  if (!list.length) return null;
  return list.reduce((worst, cur) => (rankOf(cur) > rankOf(worst) ? cur : worst), list[0]);
});
/** 首屏读取详情期间才显示镜像占位；已有详情时重新读取保留旧内容 */
const detailFirstLoading = computed(() => loading.value && !detail.value);
const rotateAny = computed(() => testing.value || rotating.value);

const impact = computed(() => impactOf(memberSources.value, props.sources));
const verdict = computed(() => verdictOf(detail.value, impact.value));
const verdictView = computed(() => {
  if (loadError.value && !detail.value) {
    return {
      tone: 'warn' as const,
      title: '账户状态读取失败',
      sub: '探测记录与轮换状态没有读到；影响范围仍按域名、站点与证书实时汇总。',
    };
  }
  return verdict.value;
});
const locked = computed(() => detail.value?.vault === 'locked');
const rotation = computed(() => {
  const hit = Object.values(details.value).find((d) => d.rotation);
  return rotationOf(hit?.rotation ?? null);
});
const probes = computed(() => detail.value?.probes || []);
const errorInfo = computed(() => {
  const e = detail.value?.health.error;
  if (!e || detail.value?.health.ok) return null;
  return PROBE_META[e.type] || PROBE_META.unknown;
});

const verdictIcon = computed(() => {
  if (verdictView.value.tone === 'danger') return WarningOutline;
  if (verdictView.value.tone === 'ok') return ShieldCheckmarkOutline;
  if (verdictView.value.tone === 'warn') return WarningOutline;
  return InformationCircleOutline;
});

const groups = computed(() => [
  { kind: 'domain', label: '域名', icon: GlobeOutline, items: impact.value.domains },
  { kind: 'site', label: '站点', icon: CloudOutline, items: impact.value.sites },
  { kind: 'cert', label: '证书', icon: RibbonOutline, items: impact.value.certs },
]);

const rotateSchema = computed(() => props.fields);
const filled = computed(() => Object.values(rotateForm).some((v) => String(v ?? '').trim() !== ''));

function goItem(it: ImpactItem) {
  if (it.kind === 'domain') router.push(`/v2/domains/${it.id}`);
  else if (it.kind === 'site') router.push(`/v2/sites/${it.id}`);
  else router.push('/v2/certificates');
  emit('close');
}

function goGroup(kind: string) {
  if (kind === 'domain') router.push('/v2/domains');
  else if (kind === 'site') router.push('/v2/sites');
  else router.push('/v2/certificates');
  emit('close');
}

async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    const rows = await Promise.all(
      props.account.members.map((m) =>
        api<AccountDetail>('GET', '/providers/account', { kind: m.source, id: m.id }).catch(() => null),
      ),
    );
    // 告警中心里跟这个账户有关的：有就点明，没有就不占地方
    const al = await Promise.all(
      props.account.members.map((m) =>
        api<any>('GET', '/credentials/alerts', { key: `${m.source}:${m.id}` }).catch(() => null),
      ),
    );
    credAlerts.value = al.flatMap((r: any) => (Array.isArray(r?.data) ? r.data : []));
    const next: Record<string, AccountDetail> = {};
    props.account.members.forEach((m, i) => {
      const res: any = rows[i];
      if (res?.code === 0 && res.data) next[m.source] = res.data;
    });
    if (props.account.members.length && !Object.keys(next).length) {
      throw new Error('凭据状态接口不可用');
    }
    details.value = next;
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

/** 账户工作台 → 告警中心：带上 focus，进去就是这一条 */
function openAlert() {
  const a = credAlerts.value[0];
  if (a) router.push({ path: '/v2/alerts', query: { focus: String(a.id) } });
}

async function probeNow() {
  if (busy.value) return;
  const m = memberSources.value[0];
  busy.value = true;
  busyAct.value = 'probe';
  try {
    const res = await api<any>('POST', '/providers/account/probe', { kind: m.source, id: m.id });
    if (res?.code === 0) {
      toast.ok(res.msg || '探测通过');
      await load();
      emit('changed');
    } else {
      toast.warn(res?.msg || '还是失败');
      await load();
    }
  } catch {
    toast.error('探测请求没有完成，请检查网络后重试');
  } finally {
    busy.value = false;
    busyAct.value = '';
  }
}

function closeRotate() {
  if (rotating.value) return;
  rotateOpen.value = false;
  steps.value = [];
  tested.value = false;
  rotateErrors.value = {};
  for (const k of Object.keys(rotateForm)) delete rotateForm[k];
}

watch(rotateOpen, (v) => {
  if (v) {
    steps.value = [];
    tested.value = false;
    rotateErrors.value = {};
  }
});

async function doRotate(mode: 'test' | 'apply') {
  if (rotateAny.value) return;
  const missing = rotateSchema.value.filter(
    (f) => f.required && (!f.when || f.when(rotateForm)) && !String(rotateForm[f.key] ?? '').trim(),
  );
  if (missing.length) {
    rotateErrors.value = Object.fromEntries(missing.map((f) => [f.key, '必填']));
    return toast.warn('新凭据还有必填项没填');
  }
  const m = memberSources.value[0];
  const body = { kind: m.source, id: m.id, config: { ...rotateForm }, mode };
  if (mode === 'test') testing.value = true;
  else rotating.value = true;
  try {
    const res = await api<any>('POST', '/providers/account/rotate', body);
    if (res?.code === 0) {
      steps.value = res.data?.steps || [];
      tested.value = true;
      if (mode === 'test') {
        toast.ok('验证通过，可以切换了');
      } else {
        toast.ok(res.msg || '已切换');
        rotateOpen.value = false;
        await load();
        emit('changed');
      }
    } else {
      // 失败也要把三步摆出来：哪一步红了，比一句「验证失败」有用得多
      steps.value = res?.data?.steps || [];
      tested.value = false;
      toast.error(res?.msg || '验证失败');
    }
  } catch {
    tested.value = false;
    toast.error(mode === 'test' ? '验证请求没有完成，请重试' : '切换请求没有完成，请重试');
  } finally {
    testing.value = false;
    rotating.value = false;
  }
}

async function doRollback() {
  if (busy.value) return;
  const m = memberSources.value[0];
  busy.value = true;
  busyAct.value = 'rollback';
  try {
    const res = await api<any>('POST', '/providers/account/rollback', { kind: m.source, id: m.id });
    if (res?.code === 0) {
      toast.ok(res.msg || '已回滚');
      rollbackOpen.value = false;
      await load();
      emit('changed');
    } else toast.error(res?.msg || '回滚失败');
  } catch {
    toast.error('回滚请求没有完成，请重试');
  } finally {
    busy.value = false;
    busyAct.value = '';
  }
}

async function doDisable() {
  if (busy.value) return;
  const m = memberSources.value[0];
  busy.value = true;
  busyAct.value = 'disable';
  try {
    const res = await api<any>('POST', '/providers/account/disable', { kind: m.source, id: m.id });
    if (res?.code === 0) {
      toast.ok(res.msg || '已停用');
      disableOpen.value = false;
      await load();
      emit('changed');
    } else toast.error(res?.msg || '操作失败');
  } catch {
    toast.error('停用请求没有完成，请重试');
  } finally {
    busy.value = false;
    busyAct.value = '';
  }
}

async function doEnable() {
  if (busy.value) return;
  const m = memberSources.value[0];
  busy.value = true;
  busyAct.value = 'enable';
  try {
    const res = await api<any>('POST', '/providers/account/enable', { kind: m.source, id: m.id });
    if (res?.code === 0) {
      toast.ok(res.msg || '已恢复');
      await load();
      emit('changed');
    } else toast.error(res?.msg || '操作失败');
  } catch {
    toast.error('恢复启用请求没有完成，请重试');
  } finally {
    busy.value = false;
    busyAct.value = '';
  }
}

const BASE: Record<string, string> = { dns: '/dns', cdn: '/cdn', cert: '/cert' };

async function doRemove() {
  if (busy.value) return;
  const m = memberSources.value[0];
  busy.value = true;
  busyAct.value = 'remove';
  try {
    const res = await api<any>('DELETE', `${BASE[m.source]}/accounts/${m.id}`);
    if (res?.code === 0) {
      toast.ok(res.msg || '已移除');
      removeOpen.value = false;
      emit('changed');
      emit('close');
    } else toast.error(res?.msg || '移除失败');
  } catch {
    toast.error('移除请求没有完成，请重试');
  } finally {
    busy.value = false;
    busyAct.value = '';
  }
}

async function doUnlock() {
  if (busy.value) return;
  busy.value = true;
  busyAct.value = 'unlock';
  try {
    const res = await api<any>('POST', '/vault/unlock', { passphrase: passphrase.value });
    if (res?.code === 0) {
      toast.ok(res.msg || '已解锁');
      unlockOpen.value = false;
      passphrase.value = '';
      await load();
      emit('changed');
    } else toast.error(res?.msg || '解锁失败');
  } catch {
    toast.error('解锁请求没有完成，请重试');
  } finally {
    busy.value = false;
    busyAct.value = '';
  }
}

onMounted(load);
</script>

<style scoped>
.aw-ini {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
  /* 品牌色多数偏深（#1664FF 这类），直接铺在 12% 的同色底上几乎看不见。
     往白里提一档，保留色相的同时把对比度拉到能读。 */
  color: color-mix(in srgb, var(--sc) 55%, #fff);
}
.aw-verdict {
  display: flex;
  gap: 11px;
  padding: 13px 14px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface-2);
  margin-bottom: 16px;
}
.aw-verdict .ic {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
.aw-verdict .ic svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.aw-verdict .t {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}
.aw-verdict .s {
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.6;
  margin-top: 3px;
}
.aw-verdict.ok .ic {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 12%, transparent);
}
.aw-verdict.warn .ic {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 14%, transparent);
}
.aw-verdict.danger {
  border-color: color-mix(in srgb, var(--danger) 32%, transparent);
  background: color-mix(in srgb, var(--danger) 7%, transparent);
}
.aw-verdict.danger .ic {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}
.aw-empty p {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-2);
}
.aw-empty .hint {
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-4);
}
.aw-impact {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.aw-group {
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  padding: 11px 12px;
  background: var(--surface-2);
}
.aw-group .h {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  color: var(--text-2);
  margin-bottom: 6px;
}
.aw-group .h svg {
  width: 14px;
  height: 14px;
  stroke: var(--text-3);
  fill: none;
  stroke-width: 1.8;
}
.aw-group .h b {
  margin-left: auto;
  font-size: 13px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.aw-item {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  gap: 2px 8px;
  width: 100%;
  padding: 6px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: inherit;
}
.aw-item:hover {
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.aw-item .n {
  grid-column: 2;
  font-size: 12px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.aw-item .s {
  grid-column: 2;
  font-size: 10.5px;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.aw-item svg {
  grid-column: 1;
  grid-row: 1 / span 2;
  align-self: center;
  width: 13px;
  height: 13px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.8;
}
.aw-more {
  margin-top: 4px;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 11px;
  cursor: pointer;
  padding: 2px 6px;
}
.aw-none {
  font-size: 11px;
  color: var(--text-4);
  padding: 2px 6px;
}
.aw-health {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-bottom: 10px;
}
.aw-health .cell {
  border: 1px solid var(--line);
  border-radius: var(--r-sm);
  padding: 9px 10px;
  background: var(--surface-2);
}
.aw-health .l {
  font-size: 10.5px;
  color: var(--text-4);
}
.aw-health .v {
  font-size: 15px;
  margin-top: 3px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.aw-health .v.ok {
  color: var(--ok);
}
.aw-health .v.bad {
  color: var(--danger);
}
.aw-error {
  display: flex;
  gap: 10px;
  padding: 11px 12px;
  border-radius: var(--r-sm);
  background: color-mix(in srgb, var(--danger) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent);
  margin-bottom: 10px;
}
.aw-error.warn {
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
}
.aw-error .tag {
  align-self: flex-start;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 10.5px;
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
  white-space: nowrap;
}
.aw-error.warn .tag {
  background: color-mix(in srgb, var(--warn) 16%, transparent);
  color: var(--warn);
}
.aw-error .code {
  font-size: 11px;
  color: var(--text);
  margin-bottom: 2px;
}
.aw-error .text {
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.6;
}
.aw-error .act {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 5px;
}
.aw-probes {
  border-top: 1px solid var(--line);
  padding-top: 4px;
  margin-bottom: 12px;
}
.aw-probes .row {
  display: grid;
  grid-template-columns: 8px 72px 56px minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  padding: 5px 2px;
  font-size: 11px;
  color: var(--text-3);
  border-bottom: 1px dashed var(--line);
}
.aw-probes .row:last-child {
  border-bottom: 0;
}
.aw-probes .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-4);
}
.aw-probes .dot.ok {
  background: var(--ok);
}
.aw-probes .dot.bad {
  background: var(--danger);
}
.aw-probes .r.ok {
  color: var(--ok);
}
.aw-probes .r.bad {
  color: var(--danger);
}
.aw-probes .e {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.aw-link {
  margin-left: auto;
  background: none;
  border: 0;
  padding: 0;
  font-size: 11px;
  color: var(--accent);
  cursor: pointer;
  font-weight: 500;
}
.aw-alert {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 10px 0 4px;
  padding: 9px 11px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 6%, transparent);
  text-align: left;
  cursor: pointer;
}
.aw-alert svg {
  flex: 0 0 auto;
  width: 13px;
  height: 13px;
  stroke: var(--warn);
  stroke-width: 1.8;
  fill: none;
}
.aw-alert span {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.aw-alert b {
  color: var(--text);
  font-weight: 600;
}
.aw-alert em {
  flex: 0 0 auto;
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-3);
}
.aw-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}
.aw-rolled {
  margin-bottom: 16px;
  border: 1px solid color-mix(in srgb, var(--ok) 26%, transparent);
  background: color-mix(in srgb, var(--ok) 7%, transparent);
  border-radius: var(--r-md);
  padding: 12px;
}
.aw-rolled .top {
  display: flex;
  gap: 9px;
}
.aw-rolled svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 1.8;
}
.aw-rolled .t {
  font-size: 12px;
  color: var(--text);
  line-height: 1.6;
}
.aw-rolled .s {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 3px;
  line-height: 1.6;
}
.aw-rolled .btn {
  margin-top: 9px;
}
.aw-note {
  font-size: 12px;
  color: var(--text-2);
  margin: 0 0 12px;
  line-height: 1.7;
}
.aw-note.warn {
  color: var(--warn);
}
.aw-steps {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.aw-steps .aw-step {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--ok) 22%, transparent);
  background: color-mix(in srgb, var(--ok) 6%, transparent);
}
.aw-steps .aw-step.bad {
  background: color-mix(in srgb, var(--danger) 7%, transparent);
}
.aw-steps .n {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 10px;
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 10%, transparent);
  flex: 0 0 auto;
}
.aw-steps .l {
  font-size: 12.5px;
  color: var(--text);
  font-weight: 500;
}
.aw-steps .d {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 1px;
}
.aw-steps svg {
  margin-left: auto;
  width: 14px;
  height: 14px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
}
.aw-steps .aw-step.bad svg {
  stroke: var(--danger);
}
.aw-mirror {
  pointer-events: none;
}
.aw-m-label {
  display: block;
  width: 56px;
  height: 9px;
  border-radius: 4px;
}
.aw-m-value {
  display: block;
  width: 64px;
  height: 16px;
  margin-top: 4px;
  border-radius: 4px;
}
.aw-loaderr {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  margin-bottom: 10px;
  border: 1px dashed var(--line-2);
  border-radius: var(--r-sm);
  font-size: 11.5px;
  color: var(--text-3);
}
.aw-loaderr > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.aw-loaderr svg {
  width: 14px;
  height: 14px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
  flex: 0 0 auto;
}
.aw-probes.aw-mirror .row {
  height: 28px;
}
.aw-m-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.aw-m-time {
  width: 64px;
  height: 9px;
  border-radius: 4px;
}
.aw-m-res {
  width: 44px;
  height: 9px;
  border-radius: 4px;
  margin-left: auto;
}
@media (max-width: 760px) {
  .aw-health {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
