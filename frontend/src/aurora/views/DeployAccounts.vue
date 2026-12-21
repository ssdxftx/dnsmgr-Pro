<template>
  <section class="view is-active" data-view="deploy-accounts">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Providers / Deploy Credentials</div>
        <h1>部署账户</h1>
        <p>
          部署失败十次有八次不是证书的问题，是凭据过期了。宝塔面板、全栈云、S3 存储与 SSH 的部署凭据在这里统一管——
          类型和字段取自后端部署商定义，保存、测试、轮换都真的去连一次，不是把「已验证」写在页面上。
        </p>
      </div>
      <div class="page-actions">
        <span v-if="verifyingAll" class="da-verify-live" role="status" aria-live="polite">验证中 {{ verifyDone }}/{{ accounts.length }}</span>
        <AButton :loading="loading" @click="load"><RefreshOutline />刷新列表</AButton>
        <AButton :loading="verifyingAll" :disabled="verifyingAll || firstLoading" @click="verifyAll">
          <ShieldCheckmarkOutline />验证全部
        </AButton>
        <AButton variant="primary" :disabled="verifyingAll" @click="openCreate"><AddOutline />新建账户</AButton>
      </div>
    </div>

    <!-- 有失效凭据时先把后果说清楚，再给出口 -->
    <div v-if="critical" class="da-alert">
      <AlertCircleOutline />
      <div class="da-alert-t">
        <b>{{ critical.name }} 的 {{ SECRET_LABEL[critical.type] || '密钥' }} {{ healthOf(critical) === 'expired' ? `已于 ${critical.expireAt} 过期` : '验证失败' }}</b>
        <span>{{ impactText(critical) }}</span>
      </div>
      <div class="da-alert-a">
        <button class="btn btn-sm" @click="openDetail(critical)">查看影响</button>
        <button class="btn btn-sm btn-primary" @click="openRotate(critical)">立即轮换</button>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><KeyOutline />部署账户</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b da-m-kpi" /><template v-else>{{ accounts.length }}<small> 套</small></template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b da-m-kd" /><template v-else>{{ enabledCount }} 套启用<span class="wide-only"> · {{ typeCount }} 类凭据</span></template></div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': (health.expired || 0) + (health.invalid || 0) > 0 }">
        <div class="l"><ShieldCheckmarkOutline />凭据可用</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b da-m-kpi" /><template v-else>{{ healthyCount }}<small> / {{ accounts.length }}</small></template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b da-m-kd" /><template v-else>{{ health.ok || 0 }} 正常 · {{ health.expiring || 0 }} 快到期 · {{ (health.expired || 0) + (health.invalid || 0) }} 异常</template></div>
      </div>
      <div class="kpi">
        <div class="l"><CloudUploadOutline />覆盖部署</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b da-m-kpi" /><template v-else>{{ taskCovered }}<small> 个任务</small></template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b da-m-kd" /><template v-else>影响 {{ certsCovered }} 张证书的推送</template></div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />最近验证</div>
        <div class="v tnum da-sm"><span v-if="firstLoading" class="sk-b da-m-kpi" /><template v-else>{{ lastVerified }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b da-m-kd" /><template v-else>{{ unverifiedCount ? `${unverifiedCount} 套还没验证过` : '全部账户都验证过' }}</template></div>
      </div>
    </div>

    <div class="da-bar">
      <div class="seg da-seg" :aria-busy="firstLoading ? 'true' : undefined">
        <template v-if="firstLoading">
          <span v-for="n in 5" :key="n" class="sk-b da-m-pill" />
        </template>
        <template v-else>
          <button :class="{ on: typeFilter === 'all' }" @click="typeFilter = 'all'">全部 {{ accounts.length }}</button>
          <button v-for="t in TYPES" :key="t" :class="{ on: typeFilter === t }" @click="typeFilter = t">
            {{ TYPE_META[t].short }} {{ typeCounts[t] || 0 }}
          </button>
        </template>
      </div>
      <div class="da-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜账户名、地址、AK 尾号" />
      </div>
    </div>

    <div v-if="firstLoading" class="da-grid da-mirror" aria-busy="true" aria-label="正在加载部署账户">
      <article v-for="i in 4" :key="i" class="da-card da-m-card">
        <header>
          <span class="da-ico sk-b da-m-ico" />
          <div class="da-id">
            <b><span class="sk-b da-m-name" /></b>
            <span class="sk-b da-m-target" />
          </div>
          <span class="sk-b da-m-chip" />
        </header>
        <div class="da-cred">
          <span class="sk-b da-m-k" />
          <span class="sk-b da-m-v" />
        </div>
        <div class="da-exp">
          <div class="da-exp-top">
            <span class="sk-b da-m-exp" />
            <span class="sk-b da-m-date" />
          </div>
          <div class="da-bar-bg"><span class="sk-b da-m-bar" style="width: 42%" /></div>
        </div>
        <footer>
          <span class="sk-b da-m-use" />
          <span class="sk-b da-m-ago" />
        </footer>
        <div class="da-ops">
          <span class="sk-b da-m-btn" />
          <span class="sk-b da-m-btn" />
          <span class="sk-b da-m-ic" />
        </div>
      </article>
    </div>

    <div v-else-if="loadError && !loadedOnce" class="card da-empty da-loaderr">
      <AlertCircleOutline />
      <b>部署账户加载失败</b>
      <span>请检查后端服务后重试；其它页面不受影响。</span>
      <AButton variant="primary" :loading="loading" @click="load">重新加载</AButton>
    </div>

    <div v-else-if="!filtered.length" class="card da-empty da-loaderr">
      <KeyOutline />
      <b>{{ accounts.length ? '没有匹配的账户' : '还没有部署账户' }}</b>
      <span>{{ accounts.length ? '换个关键词，或切到「全部」' : '先把宝塔面板或云厂商密钥加进来，部署任务才有地方推证书' }}</span>
      <AButton v-if="!accounts.length" variant="primary" @click="openCreate">新建账户</AButton>
    </div>

    <div v-else class="da-grid">
      <article
        v-for="a in filtered"
        :key="a.id"
        role="button"
        tabindex="0"
        v-row
        class="da-card"
        :class="healthOf(a)"
        :aria-label="`查看 ${a.name} 的部署账户详情`"
        @click="openDetail(a)"
        @keydown.enter="openDetail(a)"
        @keydown.space.prevent="openDetail(a)"
      >
        <header>
          <span class="da-ico" :class="tm(a.type).tone">
            <component :is="tm(a.type).icon" />
          </span>
          <div class="da-id">
            <b>{{ a.name }}</b>
            <span>{{ targetOf(a) }}</span>
          </div>
          <span class="chip" :class="HEALTH_META[healthOf(a)].tone"><i class="g" />{{ HEALTH_META[healthOf(a)].label }}</span>
        </header>

        <div class="da-cred">
          <span class="da-cred-k">{{ SECRET_LABEL[a.type] || '密钥' }}</span>
          <code class="da-cred-v mono">{{ a.tail ? `尾号 ${a.tail}` : '已配置' }}</code>
          <span class="da-cred-hint">明文不回显</span>
        </div>

        <div class="da-exp">
          <div class="da-exp-top">
            <span>{{ expireLine(a.expireAt) || '长期有效' }}</span>
            <em>{{ a.expireAt || (a.type === 'ssh' ? '主机变更后失效' : '未设到期日') }}</em>
          </div>
          <div class="da-bar-bg"><i :style="{ width: expirePct(a.expireAt) + '%' }" /></div>
        </div>

        <footer>
          <span class="da-use"><LinkOutline />{{ a.tasks.length ? `${a.tasks.length} 个部署任务` : '尚未绑定任务' }}</span>
          <span class="da-verify">{{ agoText(a.verifiedAt) }}</span>
        </footer>

        <div class="da-ops">
          <AButton size="sm" :loading="busyId === a.id" :disabled="busyId === a.id || verifyingAll" @click.stop="testOne(a)">
            <PlayOutline />测试连接
          </AButton>
          <AButton size="sm" :disabled="verifyingAll" @click.stop="openRotate(a)">
            <SwapHorizontalOutline />轮换
          </AButton>
          <button class="icon-btn" type="button" title="编辑" aria-label="编辑账户" :disabled="verifyingAll" @click.stop="openEdit(a)">
            <CreateOutline />
          </button>
        </div>
      </article>
    </div>

    <div v-if="firstLoading" class="da-lower da-m-lower" aria-hidden="true">
      <div class="card">
        <div class="card-head">
          <span class="sk-b da-m-lh" />
          <span class="sk-b da-m-ls" />
        </div>
        <div class="da-todo">
          <div v-for="n in 3" :key="n" class="da-m-todo">
            <span class="sk-b da-m-lt" />
            <span class="sk-b da-m-ld" />
            <span class="sk-b da-m-lr" />
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-head">
          <span class="sk-b da-m-lh" />
          <span class="sk-b da-m-ls" />
        </div>
        <div class="da-logs">
          <div v-for="n in 4" :key="n" class="da-m-log">
            <span class="sk-b da-m-lt" />
            <span class="sk-b da-m-ld" />
            <span class="sk-b da-m-lr" />
          </div>
        </div>
      </div>
    </div>

    <div v-else-if="!loadError || loadedOnce" class="da-lower">
      <div class="card">
        <div class="card-head">
          <h3>需要处理</h3>
          <span class="sub">按影响排序</span>
          <div class="right"><span class="da-count">{{ todos.length }}</span></div>
        </div>
        <div class="da-todo">
          <button v-for="t in todos" :key="t.key" class="da-todo-row" :class="t.tone" @click="t.go()">
            <i class="da-todo-dot" />
            <div class="da-todo-t">
              <b>{{ t.title }}</b>
              <span>{{ t.desc }}</span>
            </div>
            <em>{{ t.tag }}</em>
            <ChevronForwardOutline />
          </button>
          <div v-if="!todos.length" class="da-none">
            <CheckmarkCircleOutline />
            <span>所有凭据都在有效期内，也没有长期没验证的账户。</span>
          </div>
          <div class="da-todo-foot">
            <SyncOutline />
            <span>每 6 小时自动复验一次，凭据失效会立刻推送通知</span>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>凭据动态</h3>
          <span class="sub">验证、轮换与到期</span>
        </div>
        <div class="da-logs">
          <div v-for="(l, i) in logs.slice(0, 7)" :key="i" class="da-log" :class="l.tone">
            <i />
            <div>
              <b>{{ l.title }}</b>
              <span>{{ l.detail }}</span>
            </div>
            <em>{{ l.at.slice(5, 16) }}</em>
          </div>
        </div>
      </div>
    </div>

    <!-- 详情抽屉：凭据本身、验证四步、影响范围、轮换历史 -->
    <AuroraDrawer
      v-if="detail"
      :show="true"
      size="lg"
      :meta="tm(detail.type).name"
      :title="detail.name"
      :subtitle="targetOf(detail)"
      :tone="tm(detail.type).tone"
      @update:show="(v: boolean) => !v && (detail = null)"
    >
      <template #icon><component :is="tm(detail.type).icon" /></template>

          <div class="da-d-status">
            <span class="chip" :class="HEALTH_META[healthOf(detail)].tone"><i class="g" />{{ HEALTH_META[healthOf(detail)].label }}</span>
            <span class="da-ago">{{ agoText(detail.verifiedAt) }}验证</span>
          </div>
          <p class="da-state-hint">{{ HEALTH_META[healthOf(detail)].hint }}</p>

          <div class="da-sec">
            <h4>有效期</h4>
            <div class="da-exp-big" :class="healthOf(detail)">
              <div class="da-exp-big-t">
                <b class="mono">{{ detail.expireAt || '长期有效' }}</b>
                <span>{{
                  expireLine(detail.expireAt) ||
                  (detail.type === 'ssh' ? '私钥没有到期日，主机变更后失效' : '没设到期日，不会提前提醒')
                }}</span>
              </div>
              <div class="da-bar-bg"><i :style="{ width: expirePct(detail.expireAt) + '%' }" /></div>
            </div>
          </div>

          <div class="da-sec">
            <h4>凭据 <em>只回显掩码与尾号，明文不回显</em></h4>
            <div v-for="f in fieldRows(detail)" :key="f.label" class="da-kv">
              <span>{{ f.label }}</span>
              <code v-if="f.secret" class="mono">{{ f.value ? '••••••••' : '未设置' }}</code>
              <b v-else>{{ f.value || '——' }}</b>
            </div>
            <p class="da-muted">密钥只写不读：保存后回显固定掩码，这里是 <b>尾号 {{ detail.tail || '——' }}</b>。</p>
          </div>

          <div class="da-sec">
            <h4>
              最近一次验证
              <AButton size="sm" class="da-sec-act" :loading="busyId === detail.id" :disabled="busyId === detail.id || verifyingAll" @click="testOne(detail)">
                <PlayOutline />重新验证
              </AButton>
            </h4>
            <div v-if="detail.steps?.length" class="da-steps">
              <div v-for="(s, i) in detail.steps" :key="i" class="da-step" :class="{ bad: !s.ok }">
                <i>{{ i + 1 }}</i>
                <div>
                  <b>{{ s.name }}</b>
                  <span>{{ s.note || (s.ok ? '通过' : '失败') }}</span>
                </div>
                <em>{{ s.ok ? `${s.ms}ms` : '失败' }}</em>
              </div>
            </div>
            <p v-else class="da-muted">还没有验证记录，点右上角「重新验证」跑一次。</p>
          </div>

          <div class="da-sec">
            <h4>被这些任务使用</h4>
            <button v-for="t in detail.tasks" :key="t.id" class="da-tasklink" @click="goTask(t)">
              <div>
                <b>{{ t.name }}</b>
                <span>{{ t.nodes || 1 }} 个节点走这套凭据</span>
              </div>
              <span class="chip" :class="taskTone(t.state)">{{ t.state }}</span>
              <ChevronForwardOutline />
            </button>
            <p v-if="!detail.tasks.length" class="da-muted">还没有任务绑定这套凭据——去部署任务里新建一个，或给现有任务改绑。</p>
          </div>

          <div class="da-sec">
            <h4>轮换记录</h4>
            <div v-for="(h, i) in detail.history" :key="i" class="da-hist">
              <i />
              <div>
                <b>{{ h.note }}</b>
                <span>{{ h.at }} · {{ h.by }}</span>
              </div>
              <em class="mono">尾号 {{ h.tail }}</em>
            </div>
          </div>

          <div class="da-sec da-danger">
            <h4>停用与删除</h4>
            <p class="da-muted">
              停用后引用它的任务不再执行；有任务在用时不允许删除，先把任务改绑到别的账户。
            </p>
            <div class="da-danger-ops">
              <AButton size="sm" :loading="statusBusy === detail.id" :disabled="!!statusBusy || busyId === detail.id" @click="toggleStatus(detail)">
                {{ detail.status ? '停用账户' : '重新启用' }}
              </AButton>
              <AButton size="sm" variant="danger" :disabled="detail.tasks.length > 0 || !!statusBusy" @click="askDelete(detail)">删除</AButton>
            </div>
          </div>
      <template #foot>
        <AButton :disabled="!!statusBusy || !!busyId" @click="detail = null">关闭</AButton>
        <AButton :disabled="!!statusBusy || busyId === detail.id" @click="openRotate(detail)"><SwapHorizontalOutline />轮换</AButton>
        <AButton variant="primary" :disabled="!!statusBusy || busyId === detail.id" @click="openEdit(detail)"><CreateOutline />编辑</AButton>
      </template>
    </AuroraDrawer>

    <!-- 新建 / 编辑 -->
    <AppModal
      v-if="showEdit"
      :title="editing ? '编辑部署账户' : '新建部署账户'"
      :subtitle="editing ? '改完配置需要重新验证一次' : '一套凭据一条记录，同账号的不同用途分开建'"
      :icon="KeyOutline"
      size="lg"
      :busy="saveBusy"
      :mask-closable="!saveBusy"

      @close="showEdit = false"
    >
      <div class="da-types">
        <button
          v-for="t in TYPES"
          :key="t"
          class="da-type"
          :class="{ on: form.type === t, lock: !!editing }"
          :disabled="!!editing"
          @click="pickType(t)"
        >
          <span class="da-ico" :class="tm(t).tone"><component :is="tm(t).icon" /></span>
          <b>{{ tm(t).name }}</b>
          <em>{{ TYPE_HINT[t] }}</em>
        </button>
      </div>
      <p v-if="editing" class="da-muted da-lock-note">账户类型不可修改——换类型请新建一个，避免旧字段残留成孤儿配置。</p>

      <div class="da-form">
        <div class="field">
          <label>账户名称<span class="req">*</span></label>
          <div class="control" :class="{ err: errors.name }"><input v-model="form.name" placeholder="例如 宝塔面板 · 生产" /></div>
          <div class="hint">写清环境和用途，「账户 1」这种名字三个月后没人认得</div>
        </div>
        <div class="field">
          <label>备注</label>
          <div class="control"><input v-model="form.remark" placeholder="可选，写给未来的自己" /></div>
        </div>
      </div>

      <SchemaForm :schema="fields" :model="form" :errors="errors" />

      <div class="da-tip">
        <InformationCircleOutline />
        <span>{{ tm(form.type).where }} 取凭据 · {{ tm(form.type).tip }}</span>
      </div>

      <template #foot>
        <span class="left" />
        <AButton :disabled="saveBusy" @click="showEdit = false">取消</AButton>
        <AButton variant="primary" :loading="saveBusy" :disabled="saveBusy" @click="saveAccount">{{ editing ? '保存' : '保存并验证' }}</AButton>
      </template>
    </AppModal>

    <!-- 轮换 -->
    <AppModal
      v-if="rotating"
      title="轮换凭据"
      :subtitle="`${rotating.name} · 先验证通过再切换`"
      :icon="SwapHorizontalOutline"
      size="md"
      :busy="rotateBusy"
      :mask-closable="!rotateBusy"

      @close="showRotate = false"
    >
      <div class="da-warn">
        <AlertCircleOutline />
        <div>
          <b>新凭据验证通过才会替换旧的</b>
          <span>会先真实调用部署商接口验证；换好后因它失败的部署任务回到待部署。旧凭据不会保留，切换后请到厂商控制台删除它。</span>
        </div>
      </div>

      <SchemaForm :schema="rotateSchema" :model="rotateForm" :errors="rotateErrors" />

      <div v-if="rotateResult" class="da-test-result" :class="{ bad: !rotateResult.ok }">
        <div v-for="(s, i) in rotateResult.steps" :key="i" class="da-step" :class="{ bad: !s.ok }">
          <i>{{ i + 1 }}</i>
          <div>
            <b>{{ s.name }}</b>
            <span>{{ s.note || (s.ok ? '通过' : '失败') }}</span>
          </div>
          <em>{{ s.ok ? `${s.ms}ms` : '失败' }}</em>
        </div>
      </div>

      <template #foot>
        <span class="left" />
        <AButton :disabled="rotateAnyBusy" @click="showRotate = false">取消</AButton>
        <AButton :loading="rotateTesting" :disabled="rotateAnyBusy || !rotateFilled" @click="testRotate">只验证</AButton>
        <AButton variant="primary" :loading="rotateBusy" :disabled="rotateAnyBusy || !rotateTested" @click="doRotate">验证并切换</AButton>
      </template>
    </AppModal>

    <!-- 删除确认 -->
    <AppModal
      v-if="deleting"
      title="删除部署账户"
      :subtitle="deleting.name"
      :icon="TrashOutline"
      tone="danger"
      size="sm"
      :busy="deleteBusy"

      @close="deleting = null"
    >
      <p class="da-del-text">
        删除后这套凭据会立即失效，<b>无法恢复</b>。已推送出去的证书不受影响，但下一次部署不会再有这个目标。
      </p>
      <template #foot>
        <span class="left" />
        <AButton :disabled="deleteBusy" @click="deleting = null">取消</AButton>
        <AButton variant="danger" :loading="deleteBusy" :disabled="deleteBusy" @click="doDelete">确认删除</AButton>
      </template>
    </AppModal>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  AlertCircleOutline,
  SyncOutline,
  CheckmarkCircleOutline,
  ChevronForwardOutline,
  CloudUploadOutline,
  CreateOutline,
  InformationCircleOutline,
  KeyOutline,
  LinkOutline,
  PlayOutline,
  RefreshOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  SwapHorizontalOutline,
  TimeOutline,
  TrashOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { toast } from '../toast';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import AppModal from '../components/AppModal.vue';
import SchemaForm from '../components/SchemaForm.vue';
import {
  HEALTH_META,
  SECRET_LABEL,
  TYPE_META,
  accountFields,
  agoText,
  defaultExpireDate,
  expireLine,
  expirePct,
  healthOf,
  isCritical,
  rotateFields,
  typeMeta,
  targetOf,
  type CredType,
  type DeployAccount,
} from '../deployAccounts';

const router = useRouter();
const tm = typeMeta;

const TYPES: CredType[] = ['btpanel', 'qzyun', 's3storage', 'ssh'];
const TYPE_HINT: Record<CredType, string> = {
  btpanel: '面板接口密钥',
  qzyun: '邮箱与登录密码',
  s3storage: 'S3 Endpoint 与 AK',
  ssh: '主机与登录凭据',
};
const SECRET_FIELDS = new Set(['key', 'password', 'SecretAccessKey', 'privatekey', 'passphrase']);

const accounts = ref<DeployAccount[]>([]);
const logs = ref<any[]>([]);
const certsCovered = ref(0);
const taskCovered = ref(0);
const loading = ref(true);
/** 首次加载失败给错误态；已有列表时刷新保留旧内容 */
const loadedOnce = ref(false);
const loadError = ref(false);
let inflight = false;
const firstLoading = computed(() => loading.value && !loadedOnce.value);
const typeFilter = ref<'all' | CredType>('all');
const kw = ref('');
const busyId = ref(0);
const statusBusy = ref(0);
const verifyingAll = ref(false);
const verifyDone = ref(0);

async function load() {
  if (inflight) return;
  inflight = true;
  loading.value = true;
  try {
    const res = await api<any>('GET', '/deploy-accounts/overview', undefined, { cache: false });
    if (res?.code !== 0) throw new Error(res?.msg || '部署账户加载失败');
    const d = res?.data ?? res;
    accounts.value = d?.accounts || [];
    logs.value = d?.logs || [];
    certsCovered.value = d?.certsCovered || 0;
    taskCovered.value = d?.coverage?.tasks || 0;
    loadError.value = false;
    loadedOnce.value = true;
  } catch {
    loadError.value = true;
    if (loadedOnce.value) toast.error('刷新失败，当前显示的是上一次的部署账户');
  } finally {
    loading.value = false;
    inflight = false;
  }
}

const enabledCount = computed(() => accounts.value.filter((a) => Number(a.status) === 1).length);
const typeCount = computed(() => new Set(accounts.value.map((a) => a.type)).size);
const typeCounts = computed(() => {
  const m: Record<string, number> = {};
  accounts.value.forEach((a) => (m[a.type] = (m[a.type] || 0) + 1));
  return m;
});
const health = computed(() => {
  const m: Record<string, number> = {};
  accounts.value.forEach((a) => {
    const h = healthOf(a);
    m[h] = (m[h] || 0) + 1;
  });
  return m;
});
const healthyCount = computed(() => (health.value.ok || 0) + (health.value.expiring || 0));
const unverifiedCount = computed(() => (health.value.unverified || 0) + (health.value.invalid || 0));
const critical = computed(() => accounts.value.find((a) => isCritical(healthOf(a))) || null);
const lastVerified = computed(() => {
  const list = accounts.value.filter((a) => a.verifiedAt).map((a) => new Date(a.verifiedAt!.replace(/-/g, '/')).getTime());
  if (!list.length) return '从未';
  // 取最近一次验证（最大时间），不是最早那次
  const latest = Math.max(...list);
  const minDiff = Math.round((Date.now() - latest) / 60000);
  if (minDiff < 1) return '刚刚';
  if (minDiff < 60) return `${minDiff} 分钟前`;
  const hrs = Math.floor(minDiff / 60);
  if (hrs < 24) return `${hrs} 小时前`;
  return `${Math.floor(hrs / 24)} 天前`;
});

const filtered = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return accounts.value.filter((a) => {
    if (typeFilter.value !== 'all' && a.type !== typeFilter.value) return false;
    if (!q) return true;
    const hay = [a.name, a.remark, targetOf(a), a.config.AccessKeyId, a.config.email].join(' ').toLowerCase();
    return hay.includes(q);
  });
});

function impactText(a: DeployAccount) {
  const failed = (a.tasks || []).filter((t) => t.state.includes('失败'));
  const nodes = (a.tasks || []).reduce((s, t) => s + (t.nodes || 1), 0);
  if (failed.length) return `正在导致「${failed.map((t) => t.name).join('、')}」失败，共 ${nodes} 个节点受影响`;
  if (a.tasks.length) return `引用它的 ${a.tasks.length} 个任务会在下一轮同步时认证失败`;
  return '暂时没有任务引用它，但新的部署一旦选中就会失败';
}

const todos = computed(() => {
  const out: { key: string; tone: string; title: string; desc: string; tag: string; go: () => void }[] = [];
  const weight: Record<string, number> = { danger: 0, warn: 1, info: 2, neutral: 3 };
  accounts.value.forEach((a) => {
    const h = healthOf(a);
    if (h === 'disabled') return;
    const label = SECRET_LABEL[a.type] || '密钥';
    if (h === 'expired') {
      out.push({
        key: `exp-${a.id}`,
        tone: 'danger',
        title: `轮换「${a.name}」的 ${label}`,
        desc: `已于 ${a.expireAt} 过期${a.tasks.length ? `，${a.tasks.length} 个任务正在失败` : ''}`,
        tag: expireLine(a.expireAt),
        go: () => openRotate(a),
      });
    } else if (h === 'invalid') {
      out.push({
        key: `bad-${a.id}`,
        tone: 'danger',
        title: `重填「${a.name}」的 ${label}`,
        desc: '最近一次验证没通过，可能密钥被撤销或权限被收回',
        tag: '认证被拒',
        go: () => openRotate(a),
      });
    } else if (h === 'expiring') {
      out.push({
        key: `soon-${a.id}`,
        tone: 'warn',
        title: `安排「${a.name}」轮换`,
        desc: `${a.expireAt} 到期，提前换比过期后再救快得多`,
        tag: expireLine(a.expireAt),
        go: () => openRotate(a),
      });
    } else if (h === 'unverified') {
      out.push({
        key: `new-${a.id}`,
        tone: 'neutral',
        title: `验证「${a.name}」`,
        desc: '建好还没验证过，不确定这套凭据能不能用',
        tag: '未验证',
        go: () => testOne(a),
      });
    } else if (a.type !== 'ssh' && !a.expireAt) {
      out.push({
        key: `nodate-${a.id}`,
        tone: 'neutral',
        title: `给「${a.name}」补上到期日`,
        desc: '没有到期日就不会提前提醒，密钥哪天被平台停用都不知道',
        tag: '缺到期日',
        go: () => openEdit(a),
      });
    } else {
      const days = a.verifiedAt ? (Date.now() - new Date(a.verifiedAt.replace(/-/g, '/')).getTime()) / 86400000 : 999;
      if (h === 'ok' && days > 30) {
        out.push({
          key: `old-${a.id}`,
          tone: 'neutral',
          title: `重新验证「${a.name}」`,
          desc: `上次验证在 ${Math.round(days)} 天前，密钥可能已被人从控制台撤销`,
          tag: '待复验',
          go: () => testOne(a),
        });
      }
    }
  });
  return out.sort((x, y) => (weight[x.tone] ?? 9) - (weight[y.tone] ?? 9)).slice(0, 5);
});

function fieldRows(a: DeployAccount) {
  const optionText: Record<string, Record<string, string>> = {
    proxy: { '0': '否', '1': '是' },
    auth: { '0': '密码认证', '1': '密钥认证' },
  };
  return accountFields(a.type)
    .filter((f) => f.key !== 'expireAt')
    .filter((f) => !f.when || f.when(a.config))
    .map((f) => {
      const raw = String(a.config[f.key] ?? '');
      return { label: f.label, value: optionText[f.key]?.[raw] ?? raw, secret: SECRET_FIELDS.has(f.key) };
    })
    .filter((f) => f.value !== '' || f.secret);
}

function taskTone(state: string) {
  if (state.includes('失败')) return 'danger';
  if (state.includes('暂停')) return 'neutral';
  if (state.includes('待')) return 'info';
  return 'ok';
}

async function testOne(a: DeployAccount) {
  if (busyId.value || verifyingAll.value) return;
  busyId.value = a.id;
  try {
    const res = await api<any>('POST', `/deploy-accounts/${a.id}/test`, {}, { cache: false });
    if (res?.code !== 0) {
      toast.error(res?.msg || '验证请求失败');
      return;
    }
    const d = res?.data ?? res;
    a.verifiedAt = d?.verifiedAt || a.verifiedAt;
    a.verifyOk = !!d?.ok;
    a.steps = d?.steps || a.steps;
    logs.value.unshift({
      at: d?.verifiedAt || '',
      title: a.name,
      detail: d?.ok ? `验证通过 · ${d?.steps?.length || 2} 步全部通过` : `验证失败 · ${res?.msg || '认证被拒'}`,
      tone: d?.ok ? 'ok' : 'danger',
    });
    if (d?.ok) toast.ok(res?.msg || '连接正常');
    else toast.warn(res?.msg || '验证失败');
  } catch {
    toast.error('验证请求没有完成，请检查网络后重试');
  } finally {
    busyId.value = 0;
  }
}

async function verifyAll() {
  if (verifyingAll.value) return;
  verifyingAll.value = true;
  verifyDone.value = 0;
  try {
    for (const a of accounts.value) {
      if (Number(a.status) !== 1) {
        verifyDone.value += 1;
        continue;
      }
      try {
        const res = await api<any>('POST', `/deploy-accounts/${a.id}/test`, {}, { cache: false });
        const d = res?.data ?? res;
        if (res?.code === 0) {
          a.verifiedAt = d?.verifiedAt || a.verifiedAt;
          a.verifyOk = !!d?.ok;
          a.steps = d?.steps || a.steps;
        }
      } catch {
        /* 单套连接失败不阻断整批，继续下一套 */
      }
      verifyDone.value += 1;
      await new Promise((r) => window.setTimeout(r, 160));
    }
    await load();
    toast.ok(`${verifyDone.value} 套凭据验证完成`);
  } finally {
    verifyingAll.value = false;
  }
}

/* ---------------- 新建 / 编辑 ---------------- */
const showEdit = ref(false);
const editing = ref<DeployAccount | null>(null);
const saveBusy = ref(false);
const errors = ref<Record<string, string>>({});
// 表单是扁平的：配置字段和名称、到期日同级，SchemaForm 直接写这一层
const form = reactive<any>({ type: 'btpanel', name: '', remark: '', expireAt: '' });

const fields = computed(() => accountFields(form.type as CredType));

function clearConfigFields() {
  Object.keys(form).forEach((k) => {
    if (!['type', 'name', 'remark', 'expireAt'].includes(k)) delete form[k];
  });
}

function pickType(t: CredType) {
  if (editing.value) return;
  clearConfigFields();
  form.type = t;
  form.expireAt = '';
  Object.assign(form, defaultConfig(t));
  errors.value = {};
}

function defaultConfig(t: CredType): Record<string, string> {
  if (t === 'btpanel') return { url: '', key: '', proxy: '0' };
  if (t === 'qzyun') return { email: '', password: '', proxy: '0' };
  if (t === 's3storage') return { AccessKeyId: '', SecretAccessKey: '', endpoint: '', region: 'us-east-1', proxy: '0' };
  return { host: '', port: '22', username: 'root', auth: '1', password: '', privatekey: '', passphrase: '', host_fingerprint: '' };
}

function openCreate() {
  editing.value = null;
  clearConfigFields();
  form.type = 'btpanel';
  form.name = '';
  form.remark = '';
  form.expireAt = '';
  Object.assign(form, defaultConfig('btpanel'));
  errors.value = {};
  showEdit.value = true;
}

function openEdit(a: DeployAccount) {
  editing.value = a;
  clearConfigFields();
  form.type = a.type;
  form.name = a.name;
  form.remark = a.remark;
  form.expireAt = a.expireAt;
  Object.assign(form, defaultConfig(a.type), a.config);
  errors.value = {};
  showEdit.value = true;
}

function validate() {
  const e: Record<string, string> = {};
  if (!String(form.name || '').trim()) e.name = '给账户起个名字';
  fields.value.forEach((f) => {
    if (f.when && !f.when(form)) return;
    if (f.required && !String(form[f.key] ?? '').trim()) e[f.key] = '必填';
  });
  errors.value = e;
  return !Object.keys(e).length;
}

async function saveAccount() {
  if (saveBusy.value) return;
  if (!validate()) return toast.warn('还有必填项没填');
  saveBusy.value = true;
  try {
    const config: Record<string, string> = {};
    fields.value.forEach((f) => {
      if (f.key === 'expireAt') return;
      if (f.when && !f.when(form)) return;
      config[f.key] = String(form[f.key] ?? '');
    });
    const payload = {
      id: editing.value?.id || 0,
      type: form.type,
      name: form.name,
      remark: form.remark,
      expireAt: form.expireAt,
      config,
    };
    const res = await api<any>('POST', '/deploy-accounts/save', payload, { cache: false });
    if (res?.code !== 0) {
      toast.error(res?.msg || '保存失败');
      return;
    }
    const isNew = !editing.value;
    showEdit.value = false;
    editing.value = null;
    detail.value = null;
    await load();
    toast.ok(res?.msg || (isNew ? '已创建' : '已保存'));
  } catch {
    toast.error('保存请求没有完成，请重试');
  } finally {
    saveBusy.value = false;
  }
}

/* ---------------- 轮换 ---------------- */
const showRotate = ref(false);
const rotating = ref<DeployAccount | null>(null);
const rotateForm = reactive<any>({});
const rotateErrors = ref<Record<string, string>>({});
const rotateResult = ref<{ ok: boolean; steps: any[] } | null>(null);
const rotateTested = ref(false);
const rotateTesting = ref(false);
const rotateBusy = ref(false);
const rotateAnyBusy = computed(() => rotateTesting.value || rotateBusy.value);

const rotateSchema = computed(() =>
  rotating.value ? rotateFields(rotating.value.type, rotating.value.config.auth) : [],
);
const rotateSecretKey = computed(() => {
  const f = rotateSchema.value.find((x) => x.key !== 'expireAt');
  return f?.key || '';
});
const rotateFilled = computed(() => {
  if (!rotating.value) return false;
  return !!String(rotateForm[rotateSecretKey.value] || '').trim();
});

function openRotate(a: DeployAccount) {
  rotating.value = a;
  rotateResult.value = null;
  rotateTested.value = false;
  rotateErrors.value = {};
  Object.keys(rotateForm).forEach((k) => delete rotateForm[k]);
  rotateSchema.value.forEach((f) => (rotateForm[f.key] = ''));
  // 默认给 90 天后：云厂商 AK 的常见有效期，填过期日期提示不了任何事
  if (rotateSchema.value.some((f) => f.key === 'expireAt')) {
    rotateForm.expireAt = defaultExpireDate();
  }
  showRotate.value = true;
}

async function testRotate() {
  if (!rotating.value || rotateAnyBusy.value) return;
  const key = rotateSecretKey.value;
  if (!String(rotateForm[key] || '').trim()) {
    rotateErrors.value = { [key]: '先填新凭据' };
    return;
  }
  rotateErrors.value = {};
  rotateTesting.value = true;
  rotateResult.value = null;
  try {
    const res = await api<any>(
      'POST',
      `/deploy-accounts/${rotating.value.id}/test-new`,
      { config: { ...rotateForm }, expireAt: rotateForm.expireAt },
      { cache: false },
    );
    if (res?.code !== 0) {
      toast.error(res?.msg || '验证失败');
      return;
    }
    const d = res?.data ?? res;
    rotateResult.value = { ok: !!d?.ok, steps: d?.steps || [] };
    rotateTested.value = !!d?.ok;
    if (d?.ok) toast.ok('新凭据可用，可以切换');
    else toast.warn('新凭据验证未通过，先别切换');
  } catch {
    toast.error('验证请求没有完成，请重试');
  } finally {
    rotateTesting.value = false;
  }
}

async function doRotate() {
  if (!rotating.value || !rotateTested.value || rotateAnyBusy.value) return;
  rotateBusy.value = true;
  try {
    const res = await api<any>(
      'POST',
      `/deploy-accounts/${rotating.value.id}/rotate`,
      { config: { ...rotateForm }, expireAt: rotateForm.expireAt },
      { cache: false },
    );
    if (res?.code !== 0) {
      toast.error(res?.msg || '轮换失败');
      return;
    }
    showRotate.value = false;
    detail.value = null;
    rotating.value = null;
    await load();
    toast.ok(res?.msg || '已轮换');
  } catch {
    toast.error('轮换请求没有完成，请重试');
  } finally {
    rotateBusy.value = false;
  }
}

/* ---------------- 停用 / 删除 ---------------- */
const deleting = ref<DeployAccount | null>(null);
const deleteBusy = ref(false);

async function toggleStatus(a: DeployAccount) {
  if (statusBusy.value) return;
  statusBusy.value = a.id;
  try {
    const res = await api<any>('POST', `/deploy-accounts/${a.id}/toggle`, {}, { cache: false });
    if (res?.code !== 0) {
      toast.error(res?.msg || '操作失败');
      return;
    }
    a.status = Number(res?.data?.status ?? (a.status ? 0 : 1));
    toast.ok(res?.msg || (a.status ? '已启用' : '已停用'));
    await load();
  } catch {
    toast.error('操作请求没有完成，请重试');
  } finally {
    statusBusy.value = 0;
  }
}

function askDelete(a: DeployAccount) {
  deleting.value = a;
}

async function doDelete() {
  if (!deleting.value || deleteBusy.value) return;
  deleteBusy.value = true;
  try {
    const res = await api<any>('POST', `/deploy-accounts/${deleting.value.id}/delete`, {}, { cache: false });
    if (res?.code !== 0) {
      deleting.value = null;
      toast.error(res?.msg || '删除失败');
      return;
    }
    deleting.value = null;
    detail.value = null;
    await load();
    toast.ok('已删除');
  } catch {
    toast.error('删除请求没有完成，请重试');
  } finally {
    deleteBusy.value = false;
  }
}

/* ---------------- 详情 ---------------- */
const detail = ref<DeployAccount | null>(null);

function openDetail(a: DeployAccount) {
  detail.value = a;
}

function goTask(_t?: { id: number }) {
  detail.value = null;
  // 任务页没有按 id 定位的参数，先落到列表；后续可加 ?task=id 直接展开
  router.push('/v2/deploy');
}

onMounted(load);
</script>

<style scoped>
/* ---------- 风险带 ---------- */
.da-alert {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 14px;
  margin-bottom: 14px;
  border: 1px solid color-mix(in srgb, var(--danger) 28%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--danger) 10%, var(--surface)), var(--surface) 72%);
}
.da-alert > svg {
  width: 19px;
  height: 19px;
  flex: 0 0 auto;
  stroke: var(--danger);
  fill: none;
  stroke-width: 1.8;
}
.da-alert-t {
  min-width: 0;
  flex: 1;
}
.da-alert-t b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
}
.da-alert-t span {
  display: block;
  font-size: 11.5px;
  color: var(--text-3);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.da-alert-a {
  display: flex;
  gap: 6px;
  flex: 0 0 auto;
}

.da-sm {
  font-size: 19px !important;
  letter-spacing: 0;
}

/* ---------- 筛选条 ---------- */
.da-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}
.da-bar {
  flex-wrap: wrap;
}
.da-seg {
  display: flex;
  flex-wrap: wrap;
  max-width: 100%;
  height: auto;
}
.da-seg::-webkit-scrollbar {
  display: none;
}
.da-seg button {
  white-space: nowrap;
}
.da-search {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  min-width: 0;
  width: 240px;
}
.da-search svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
}
.da-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 12px;
}
.da-search input::placeholder {
  color: var(--text-4);
}

/* ---------- 卡片 ---------- */
.da-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.da-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 15px 16px 13px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  overflow: hidden;
  transition: transform var(--dur-2) var(--ease), border-color var(--dur-2), box-shadow var(--dur-2);
}
.da-card::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--dur-2);
  background: radial-gradient(420px 130px at 8% -30%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 70%);
}
.da-card:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--accent) 26%, var(--line));
  box-shadow: var(--shadow);
}
.da-card:hover::before {
  opacity: 1;
}
.da-card > * {
  position: relative;
  z-index: 1;
  /* 卡片被 grid 拉齐时，flex 子项不能收缩，否则底部一行文字会被压扁裁掉 */
  flex: 0 0 auto;
}
.da-card.expired,
.da-card.invalid {
  border-color: color-mix(in srgb, var(--danger) 26%, var(--line));
}
.da-card.expiring {
  border-color: color-mix(in srgb, var(--warn) 24%, var(--line));
}
.da-card.disabled {
  opacity: 0.6;
}

.da-card header {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}
.da-ico {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-2);
}
.da-ico svg {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.da-ico.lg {
  width: 42px;
  height: 42px;
  border-radius: 12px;
}
.da-ico.lg svg {
  width: 20px;
  height: 20px;
}
.da-ico.violet {
  color: var(--violet);
  background: color-mix(in srgb, var(--violet) 11%, var(--surface-2));
  border-color: color-mix(in srgb, var(--violet) 22%, transparent);
}
.da-ico.info {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 11%, var(--surface-2));
  border-color: color-mix(in srgb, var(--info) 22%, transparent);
}
.da-ico.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 11%, var(--surface-2));
  border-color: color-mix(in srgb, var(--warn) 22%, transparent);
}
.da-ico.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, var(--surface-2));
  border-color: color-mix(in srgb, var(--ok) 22%, transparent);
}
.da-id {
  flex: 1;
  min-width: 0;
}
.da-id b {
  display: block;
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.005em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-id span {
  display: block;
  margin-top: 3px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-card header .chip {
  flex: 0 0 auto;
}

.da-cred {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 9px;
  border-radius: 9px;
  border: 1px dashed var(--line-2);
  background: color-mix(in srgb, var(--text) 3%, var(--surface));
}
.da-cred-hint {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.da-cred-k {
  font-size: 9.5px;
  letter-spacing: 0.03em;
  color: var(--text-3);
  flex: 0 0 auto;
  white-space: nowrap;
}
.da-cred-v {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-cred .icon-btn {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
}
.da-cred .icon-btn svg {
  width: 13px;
  height: 13px;
}

.da-exp {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.da-exp-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--text-3);
}
.da-exp-top em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
}
.da-bar-bg {
  height: 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  overflow: hidden;
}
.da-bar-bg i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: linear-gradient(90deg, var(--accent), #17c79a);
  transition: width var(--dur-3) var(--ease);
}
.da-card.expiring .da-bar-bg i {
  background: linear-gradient(90deg, var(--warn), #e8a33a);
}
.da-card.expired .da-bar-bg i,
.da-card.invalid .da-bar-bg i {
  background: repeating-linear-gradient(
    45deg,
    var(--danger) 0 6px,
    color-mix(in srgb, var(--danger) 55%, transparent) 6px 12px
  );
}

.da-card footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  font-size: 11px;
  color: var(--text-3);
}
.da-use {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.da-use svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.da-verify {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
}

.da-ops {
  display: flex;
  align-items: center;
  gap: 6px;
}
.da-ops .btn {
  flex: 1;
  justify-content: center;
  font-size: 11.5px;
}
.da-ops .icon-btn {
  flex: 0 0 auto;
}

/* ---------- 镜像骨架（与真实卡片同结构） ---------- */
.da-mirror,
.da-m-lower {
  pointer-events: none;
}
.da-seg .da-m-pill {
  display: inline-block;
  width: 56px;
  height: 24px;
  border-radius: 7px;
}
.da-seg .da-m-pill + .da-m-pill {
  margin-left: 4px;
}
.da-m-card {
  cursor: default;
}
.da-m-card:hover {
  transform: none;
  border-color: var(--line);
  box-shadow: var(--shadow-sm);
}
.da-m-card:hover::before {
  opacity: 0;
}
.da-m-card .da-ops .sk-b {
  flex: 1;
  height: 28px;
  border-radius: 8px;
}
.da-m-card .da-ops .da-m-ic {
  flex: 0 0 auto;
  width: 28px;
}
.da-m-ico {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  flex: 0 0 auto;
}
.da-m-name {
  display: block;
  width: 62%;
  height: 13px;
  border-radius: 5px;
}
.da-m-target {
  display: block;
  width: 82%;
  height: 9px;
  margin-top: 5px;
  border-radius: 4px;
}
.da-m-chip {
  width: 58px;
  height: 20px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.da-m-k {
  width: 34px;
  height: 9px;
  border-radius: 4px;
}
.da-m-v {
  width: 64px;
  height: 9px;
  border-radius: 4px;
}
.da-m-exp {
  width: 56%;
  height: 10px;
  border-radius: 4px;
}
.da-m-date {
  width: 64px;
  height: 9px;
  border-radius: 4px;
  margin-left: auto;
}
.da-m-card .da-bar-bg {
  overflow: hidden;
}
.da-m-bar {
  display: block;
  height: 100%;
  border-radius: 99px;
}
.da-m-use {
  width: 86px;
  height: 10px;
  border-radius: 4px;
}
.da-m-ago {
  width: 64px;
  height: 9px;
  border-radius: 4px;
  margin-left: auto;
}
.da-m-lh {
  width: 76px;
  height: 12px;
  border-radius: 4px;
}
.da-m-ls {
  width: 40px;
  height: 9px;
  border-radius: 4px;
  margin-left: 6px;
}
.da-m-todo,
.da-m-log {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 0;
}
.da-m-todo .da-m-lt,
.da-m-log .da-m-lt {
  width: 46%;
  height: 10px;
  border-radius: 4px;
}
.da-m-todo .da-m-ld,
.da-m-log .da-m-ld {
  width: 26%;
  height: 9px;
  border-radius: 4px;
}
.da-m-todo .da-m-lr,
.da-m-log .da-m-lr {
  width: 40px;
  height: 9px;
  border-radius: 4px;
  margin-left: auto;
}
.da-loaderr .btn {
  margin-top: 4px;
}
.da-verify-live {
  align-self: center;
  font-variant-numeric: tabular-nums;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}
.da-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 46px 20px;
  text-align: center;
}
.da-empty svg {
  width: 26px;
  height: 26px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.6;
}
.da-empty b {
  font-size: 13px;
}
.da-empty span {
  font-size: 11.5px;
  color: var(--text-3);
  max-width: 320px;
  line-height: 1.6;
}

/* ---------- 下方两栏 ---------- */
.da-lower {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 14px;
  margin-top: 16px;
  align-items: stretch;
}
.da-lower > .card {
  display: flex;
  flex-direction: column;
}
.da-count {
  font-family: var(--font-display);
  font-size: 12px;
  color: var(--text-3);
}
.da-todo {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 8px 10px 12px;
}
.da-todo-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 10px 8px 2px;
  border-top: 1px dashed var(--line);
  font-size: 10.5px;
  color: var(--text-4);
}
.da-todo-foot svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.da-todo-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 8px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--text-2);
  text-align: left;
  cursor: pointer;
}
.da-todo-row:hover {
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.da-todo-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--text-4);
}
.da-todo-row.danger .da-todo-dot {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 16%, transparent);
}
.da-todo-row.warn .da-todo-dot {
  background: var(--warn);
}
.da-todo-row.info .da-todo-dot {
  background: var(--info);
}
.da-todo-t {
  min-width: 0;
  flex: 1;
}
.da-todo-t b {
  display: block;
  font-size: 12px;
  font-weight: 550;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-todo-t span {
  display: block;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-todo-row em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.da-todo-row.danger em {
  color: var(--danger);
}
.da-todo-row.warn em {
  color: var(--warn);
}
.da-todo-row > svg {
  width: 13px;
  height: 13px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
  flex: 0 0 auto;
}
.da-none {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 18px 8px;
  font-size: 11.5px;
  color: var(--text-3);
}
.da-none svg {
  width: 15px;
  height: 15px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 1.8;
}

.da-logs {
  padding: 10px 16px 16px;
}
.da-log {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 7px 0;
  position: relative;
}
.da-log i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  margin-top: 5px;
  flex: 0 0 auto;
  background: var(--text-4);
}
.da-log.ok i {
  background: var(--ok);
}
.da-log.danger i {
  background: var(--danger);
}
.da-log.info i {
  background: var(--info);
}
.da-log > div {
  min-width: 0;
  flex: 1;
}
.da-log b {
  display: block;
  font-size: 11.5px;
  font-weight: 550;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-log span {
  display: block;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-log em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
  margin-top: 1px;
}

/* ---------- 抽屉 ---------- */
.da-d-status {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.da-ago {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.da-state-hint {
  margin: 8px 0 16px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.da-sec {
  padding: 14px 0;
  border-top: 1px solid var(--line);
}
.da-sec h4 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-3);
}
.da-sec h4 em {
  font-style: normal;
  font-size: 10px;
  letter-spacing: 0;
  text-transform: none;
  color: var(--text-4);
  font-weight: 400;
}
.da-sec-act {
  margin-left: auto;
  text-transform: none;
  letter-spacing: 0;
}
.da-exp-big {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 11px 12px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.da-exp-big-t {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}
.da-exp-big-t b {
  font-size: 15px;
  letter-spacing: -0.01em;
}
.da-exp-big-t span {
  font-size: 11px;
  color: var(--text-3);
}
.da-exp-big.expired,
.da-exp-big.invalid {
  border-color: color-mix(in srgb, var(--danger) 26%, var(--line));
  background: color-mix(in srgb, var(--danger) 6%, var(--surface-2));
}
.da-exp-big.expiring {
  border-color: color-mix(in srgb, var(--warn) 24%, var(--line));
  background: color-mix(in srgb, var(--warn) 6%, var(--surface-2));
}
.da-exp-big.expired .da-bar-bg i,
.da-exp-big.invalid .da-bar-bg i {
  background: repeating-linear-gradient(
    45deg,
    var(--danger) 0 6px,
    color-mix(in srgb, var(--danger) 55%, transparent) 6px 12px
  );
}
.da-exp-big.expiring .da-bar-bg i {
  background: linear-gradient(90deg, var(--warn), #e8a33a);
}

.da-kv {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 24px;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--line);
}
.da-kv:last-of-type {
  border-bottom: 0;
}
.da-kv > span:first-child {
  font-size: 11px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.da-kv b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  word-break: break-all;
}
.da-kv code {
  font-size: 11px;
  color: var(--text-2);
  word-break: break-all;
}
.da-kv .icon-btn {
  width: 24px;
  height: 24px;
}
.da-kv .icon-btn svg {
  width: 13px;
  height: 13px;
}
.da-reveal {
  margin-top: 10px;
}

.da-steps {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.da-step {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
}
.da-step > i {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  font-style: normal;
  font-size: 9.5px;
  font-family: var(--font-mono);
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--ok) 24%, transparent);
}
.da-step.bad > i {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
}
.da-step > div {
  min-width: 0;
  flex: 1;
}
.da-step b {
  display: block;
  font-size: 11.5px;
  font-weight: 550;
}
.da-step span {
  display: block;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}
.da-step em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.da-step.bad em {
  color: var(--danger);
}

.da-tasklink {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--text-2);
  text-align: left;
  cursor: pointer;
  margin-bottom: 6px;
}
.da-tasklink:hover {
  border-color: color-mix(in srgb, var(--accent) 26%, var(--line));
}
.da-tasklink > div {
  min-width: 0;
  flex: 1;
}
.da-tasklink b {
  display: block;
  font-size: 11.5px;
  font-weight: 550;
  color: var(--text);
}
.da-tasklink span {
  display: block;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}
.da-tasklink > svg {
  width: 13px;
  height: 13px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
  flex: 0 0 auto;
}

.da-hist {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 6px 0;
}
.da-hist > i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  margin-top: 5px;
  flex: 0 0 auto;
  background: var(--text-4);
}
.da-hist > div {
  min-width: 0;
  flex: 1;
}
.da-hist b {
  display: block;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
}
.da-hist span {
  display: block;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}
.da-hist em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}

.da-danger {
  border-bottom: 0;
}
.da-danger-ops {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
.da-muted {
  margin: 0;
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-4);
}

/* ---------- 表单 ---------- */
.da-types {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 16px;
}
.da-type {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-2);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-2), background var(--dur-2);
}
.da-type:hover {
  border-color: color-mix(in srgb, var(--accent) 24%, var(--line));
}
.da-type.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 7%, var(--surface-2));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 22%, transparent);
}
.da-type.lock {
  cursor: default;
}
.da-type .da-ico {
  width: 28px;
  height: 28px;
  border-radius: 8px;
}
.da-type .da-ico svg {
  width: 15px;
  height: 15px;
}
.da-type b {
  font-size: 11.5px;
  font-weight: 550;
  color: var(--text);
}
.da-type em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.da-lock-note {
  margin: -8px 0 14px;
}
.da-form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}
.da-form .field {
  min-width: 0;
}
.da-form .control.err {
  border-color: color-mix(in srgb, var(--danger) 55%, var(--line-2));
}
.da-tip {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 9px 11px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--info) 6%, var(--surface-2));
  border: 1px solid color-mix(in srgb, var(--info) 16%, transparent);
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
  margin-top: 4px;
}
.da-tip svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--info);
  fill: none;
  stroke-width: 1.8;
}

.da-warn {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  margin-bottom: 14px;
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
  background: color-mix(in srgb, var(--warn) 7%, var(--surface-2));
}
.da-warn svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.da-warn b {
  display: block;
  font-size: 11.5px;
  font-weight: 600;
}
.da-warn span {
  display: block;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
  margin-top: 2px;
}
.da-test-result {
  margin-top: 14px;
  padding: 8px 11px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--ok) 22%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, var(--surface-2));
}
.da-test-result.bad {
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, var(--surface-2));
}

.da-del-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.75;
  color: var(--text-2);
}
.da-del-text b {
  color: var(--danger);
}

@media (max-width: 1240px) {
  .da-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 1024px) {
  .da-lower {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 900px) {
  .da-types {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .da-search {
    width: 190px;
  }
}
@media (max-width: 720px) {
  .da-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 760px) {
  .da-bar {
    flex-wrap: wrap;
  }
  .da-seg {
    order: 2;
    width: 100%;
  }
  .da-search {
    order: 1;
    width: 100%;
    margin-left: 0;
  }
  .da-form {
    grid-template-columns: 1fr;
  }
  .da-alert {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .da-alert-a {
    width: 100%;
    justify-content: flex-end;
  }
  .da-alert-t span {
    white-space: normal;
    line-height: 1.5;
  }
}
@media (max-width: 600px) {
  .wide-only {
    display: none;
  }
  .da-card {
    padding: 13px 13px 11px;
    gap: 10px;
  }
  .da-card header {
    gap: 9px;
  }
  .da-ops .btn {
    font-size: 11px;
    padding: 0 8px;
  }
  .da-types {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .da-kv {
    grid-template-columns: 92px minmax(0, 1fr) 22px;
    gap: 8px;
  }
  .da-sec h4 {
    flex-wrap: wrap;
  }
  .da-exp-big-t b {
    font-size: 13.5px;
  }
}
</style>
