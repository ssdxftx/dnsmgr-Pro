<template>
  <section class="view is-active" data-view="cert-wizard">
    <button class="backlink" @click="router.push('/v2/certificates')"><ArrowBackOutline />证书</button>

    <template v-if="result">
      <div class="card cert-success">
        <div class="ok-ring"><CheckmarkOutline /></div>
        <div class="kicker mono">ORDER #{{ result.id }}</div>
        <h1>申请已提交</h1>
        <p>
          正在为 <b>{{ result.domains.length }}</b> 个域名向 {{ result.account }} 申请证书。
          <template v-if="result.auto">到期前 30 天会自动续签。</template>
          <template v-else>自动续签已关闭，请在证书中心手动处理。</template>
        </p>
        <div class="success-domains">
          <span v-for="d in result.domains" :key="d" class="mono">{{ d }}</span>
        </div>
        <div class="success-meta">
          <div><span>签发账户</span><b>{{ result.account }}</b></div>
          <div><span>密钥</span><b class="mono">{{ result.key }}</b></div>
          <div><span>预计完成</span><b>{{ result.eta }}</b></div>
        </div>
        <div class="success-actions">
          <button class="btn" @click="reset"><AddOutline />再申请一张</button>
          <button class="btn btn-primary" @click="router.push('/v2/certificates')">查看证书中心<ArrowForwardOutline /></button>
        </div>
        <div class="next-steps">
          <div class="ns on"><span>01</span><b>写入 DNS</b><em>自动添加 _acme-challenge TXT 记录</em></div>
          <div class="ns"><span>02</span><b>CA 完成验证</b><em>无需手动操作，通常 1–3 分钟</em></div>
          <div class="ns"><span>03</span><b>签发归档</b><em>在证书中心下载与部署</em></div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Assets / Certificates / New</div>
          <h1>申请证书</h1>
          <p>选签发账户、绑定已接入的域名，提交后由后台完成 DNS 验证与签发，不需要再填一堆表单。</p>
        </div>
        <div class="page-actions">
          <span class="chip info"><TimeOutline />ACME 通常 1–3 分钟</span>
          <button class="btn" @click="router.push('/v2/certificates')">返回证书中心</button>
        </div>
      </div>

      <div class="steps cert-steps">
        <div class="step" :class="{ on: step === 1, done: step > 1 }"><div class="bar" /><div class="l">01 签发账户</div></div>
        <div class="step" :class="{ on: step === 2, done: step > 2 }"><div class="bar" /><div class="l">02 绑定域名</div></div>
        <div class="step" :class="{ on: step === 3, done: false }"><div class="bar" /><div class="l">03 确认提交</div></div>
      </div>

      <div v-if="loading" class="wiz-grid">
        <div class="card wiz-card"><div class="wiz-body"><div class="sk-b" style="width: 30%; height: 14px" /><div class="sk-b" style="width: 100%; height: 160px; margin-top: 16px" /></div></div>
        <div class="card wiz-side"><div class="sk-b" style="width: 60%; height: 12px" /><div class="sk-b" style="width: 100%; height: 90px; margin-top: 12px" /></div>
      </div>

      <div v-else class="wiz-grid">
        <div class="card wiz-card">
          <div class="wiz-body">
            <!-- step 1 -->
            <template v-if="step === 1">
              <div class="wiz-title">
                <h3>选择签发账户</h3>
                <span>不同账户的泛域名支持、域名数量上限和签发速度不同。</span>
              </div>
              <div v-if="accounts.length" class="ca-grid">
                <button
                  v-for="a in accounts"
                  :key="a.id"
                  class="ca-card"
                  :class="{ on: form.aid === a.id }"
                  @click="pickAccount(a)"
                >
                  <div class="ca-top">
                    <span class="ca-logo" :style="{ background: providerMeta(a.type).color }">{{ providerMeta(a.type).initial }}</span>
                    <div class="ca-name">
                      <b>{{ metaOf(a).name || a.name }}</b>
                      <span>{{ classLabel(metaOf(a)) }}</span>
                    </div>
                    <span class="ca-radio" :class="{ on: form.aid === a.id }"><CheckmarkOutline v-if="form.aid === a.id" /></span>
                  </div>
                  <p class="ca-note">{{ metaOf(a).note || '由该账户完成域名验证与证书签发。' }}</p>
                  <div class="ca-caps">
                    <span class="chip" :class="metaOf(a).wildcard ? 'ok' : 'neutral'">{{ metaOf(a).wildcard ? '支持泛域名' : '不支持泛域名' }}</span>
                    <span class="chip neutral">最多 {{ metaOf(a).max_domains || 1 }} 个域名</span>
                  </div>
                </button>
              </div>
              <div v-else class="site-empty">
                <ShieldCheckmarkOutline />
                <div>还没有可用的签发账户</div>
                <span>先到「服务商」里添加 Let's Encrypt、ZeroSSL 或云厂商证书账户。</span>
                <button class="btn btn-sm" @click="router.push('/v2/providers')">去添加账户</button>
              </div>
            </template>

            <!-- step 2 -->
            <template v-else-if="step === 2">
              <div class="wiz-title">
                <h3>绑定域名</h3>
                <span>只能选择已接入本系统的域名，验证记录会自动写入对应的解析账户。</span>
              </div>

              <div class="dom-toolbar">
                <div class="input grow"><SearchOutline /><input v-model="domKw" placeholder="搜索域名或解析账户…" /></div>
                <span class="dim mono" style="font-size: 10.5px">已选 {{ finalDomains.length }} / {{ maxDomains }}</span>
              </div>

              <div v-if="finalDomains.length" class="picked">
                <span v-for="d in finalDomains" :key="d" class="picked-chip">
                  {{ d }}
                  <button v-if="!d.startsWith('*.')" @click="removeDomain(d)"><CloseOutline /></button>
                  <button v-else @click="form.wildcard = false"><CloseOutline /></button>
                </span>
              </div>

              <div v-if="filteredDomains.length" class="dom-list">
                <button
                  v-for="d in filteredDomains"
                  :key="d.id"
                  class="dom-row"
                  :class="{ on: form.selected.includes(d.name) }"
                  @click="toggleDomain(d.name)"
                >
                  <span class="dom-box" :class="{ on: form.selected.includes(d.name) }"><CheckmarkOutline v-if="form.selected.includes(d.name)" /></span>
                  <span class="dom-name">
                    <b>{{ d.name }}</b>
                    <span>{{ d.recordcount || 0 }} 条解析记录 · {{ d.account_name || providerMeta(d.account_type).name }}</span>
                  </span>
                  <span class="chip dns">{{ providerMeta(d.account_type).name }}</span>
                </button>
              </div>
              <div v-else class="site-empty" style="padding: 28px 16px">
                <GlobeOutline />
                <div>{{ domains.length ? '没有匹配的域名' : '还没有可用的域名' }}</div>
                <span>{{ domains.length ? '换个关键词试试' : '先接入域名解析，证书验证记录才能自动写入。' }}</span>
              </div>

              <div class="wildcard" :class="{ disabled: !canWildcard }">
                <span class="wc-ic"><GlobeOutline /></span>
                <div class="wc-txt">
                  <b>同时申请泛域名</b>
                  <span>{{ canWildcard ? `*.${baseDomain} · 一张证书覆盖所有子域名` : wildcardHint }}</span>
                </div>
                <button class="switch" :class="{ on: form.wildcard }" :disabled="!canWildcard" @click="form.wildcard = !form.wildcard" />
              </div>

              <div v-if="domError" class="wiz-error"><WarningOutline />{{ domError }}</div>
              <p v-else class="hint" style="margin: 10px 0 0">
                {{ metaOf(selectedAccount).wildcard
                  ? '同一个域名可以同时申请主域名与泛域名；HTTP-01 无法验证泛域名，本系统统一使用 DNS-01。'
                  : '该账户只支持单域名证书；需要泛域名或多域名时，请返回上一步选择 ACME 账户。' }}
              </p>
            </template>

            <!-- step 3 -->
            <template v-else>
              <div class="wiz-title">
                <h3>确认并发起签发</h3>
                <span>提交后会立即创建订单，DNS 验证记录由后台自动写入。</span>
              </div>

              <div class="review-list">
                <div class="review-row"><span class="k">签发账户</span><span class="v">{{ accountName }}<em class="chip neutral">{{ classLabel(metaOf(selectedAccount)) }}</em></span></div>
                <div class="review-row"><span class="k">验证方式</span><span class="v">{{ validateText }}</span></div>
                <div class="review-row"><span class="k">绑定域名</span><span class="v">{{ finalDomains.length }} 个</span></div>
                <div class="review-row"><span class="k">预计完成</span><span class="v">{{ eta }}</span></div>
              </div>

              <div class="review-domains">
                <span v-for="d in finalDomains" :key="d" class="mono">{{ d }}</span>
              </div>

              <div class="field-2" style="margin-top: 16px">
                <div class="field">
                  <label>密钥算法</label>
                  <div class="seg" style="width: 100%">
                    <button style="flex: 1" :class="{ on: form.keytype === 'RSA' }" @click="setKeyType('RSA')">RSA</button>
                    <button style="flex: 1" :class="{ on: form.keytype === 'ECDSA' }" @click="setKeyType('ECDSA')">ECDSA</button>
                  </div>
                </div>
                <div class="field">
                  <label>密钥长度</label>
                  <div class="seg" style="width: 100%">
                    <button v-for="s in keySizes" :key="s" style="flex: 1" :class="{ on: form.keysize === s }" @click="form.keysize = s">{{ s }}</button>
                  </div>
                </div>
              </div>

              <div class="auto-row">
                <div>
                  <b>自动续签</b>
                  <span>到期前 30 天自动重新申请，并沿用同一组域名。</span>
                </div>
                <button class="switch" :class="{ on: form.auto }" @click="form.auto = !form.auto" />
              </div>

              <div class="submit-note">
                <InformationCircleOutline />
                <span>提交即开始申请。失败会在证书中心给出具体原因，可一键重试。</span>
              </div>
              <div v-if="submitError" class="wiz-error"><WarningOutline />{{ submitError }}</div>
            </template>
          </div>

          <div class="wiz-foot">
            <button v-if="step > 1" class="btn btn-ghost" @click="prev"><ArrowBackOutline />上一步</button>
            <span class="stepno">STEP {{ step }} / 3</span>
            <button v-if="step < 3" class="btn btn-primary" :disabled="!canNext" @click="next">下一步<ArrowForwardOutline /></button>
            <button v-else class="btn btn-primary" :disabled="submitting || !canSubmit" @click="submit">
              {{ submitting ? '提交中…' : '提交申请' }}
            </button>
          </div>
        </div>

        <aside class="card wiz-side">
          <h4><ShieldCheckmarkOutline />订单摘要</h4>
          <div class="sum-account">
            <span class="ca-logo" :style="{ background: providerMeta(selectedAccount?.type || '').color }">{{ providerMeta(selectedAccount?.type || '').initial }}</span>
            <div>
              <b>{{ accountName }}</b>
              <span>{{ selectedAccount ? classLabel(metaOf(selectedAccount)) : '尚未选择' }}</span>
            </div>
          </div>
          <div class="sum-row"><span>密钥</span><b class="mono">{{ form.keytype }} {{ form.keysize }}</b></div>
          <div class="sum-row"><span>域名</span><b>{{ finalDomains.length }} 个</b></div>
          <div class="sum-row"><span>验证</span><b>{{ classOf(metaOf(selectedAccount)) === 2 ? '云厂商 API' : 'DNS-01 自动' }}</b></div>
          <div class="sum-row"><span>预计</span><b>{{ eta }}</b></div>
          <div v-if="finalDomains.length" class="sum-domains">
            <span v-for="d in finalDomains.slice(0, 5)" :key="d" class="mono">{{ d }}</span>
            <span v-if="finalDomains.length > 5" class="dim">+{{ finalDomains.length - 5 }} 个</span>
          </div>
          <div class="sum-flow">
            <div><i>1</i><span>创建订单</span></div>
            <div><i>2</i><span>{{ flowVerify }}</span></div>
            <div><i>3</i><span>签发并出现在证书中心</span></div>
          </div>
          <div class="sum-note"><LockClosedOutline /><span>私钥仅在签发后通过密码验证下载。</span></div>
        </aside>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  ArrowBackOutline,
  ArrowForwardOutline,
  CheckmarkOutline,
  CloseOutline,
  GlobeOutline,
  InformationCircleOutline,
  LockClosedOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { providerMeta } from '../lib';

interface Provider {
  name?: string;
  class?: number;
  wildcard?: boolean;
  max_domains?: number;
  cname?: boolean;
  note?: string;
}

const router = useRouter();

const loading = ref(true);
const accounts = ref<any[]>([]);
const providers = ref<Record<string, Provider>>({});
const domains = ref<any[]>([]);
const step = ref(1);
const domKw = ref('');
const submitting = ref(false);
const submitError = ref('');

const form = reactive({
  aid: 0,
  keytype: 'RSA',
  keysize: '2048',
  selected: [] as string[],
  wildcard: false,
  auto: true,
});

const result = ref<{ id: number; domains: string[]; account: string; key: string; auto: boolean; eta: string } | null>(null);

const selectedAccount = computed(() => accounts.value.find((a) => a.id === form.aid) || null);
const metaOf = (a: any): Provider => (a ? providers.value[a.type] || {} : {});
const classOf = (m: Provider) => Number(m?.class ?? 1);
const classLabel = (m: Provider) => (classOf(m) === 2 ? '云厂商 · API 签发' : 'ACME · 自动验证');
const maxDomains = computed(() => Number(metaOf(selectedAccount.value).max_domains || 100));
const accountName = computed(() => metaOf(selectedAccount.value).name || selectedAccount.value?.name || '尚未选择');

const keySizes = computed(() => (form.keytype === 'RSA' ? ['2048', '3072', '4096'] : ['256', '384', '521']));

const eta = computed(() => (classOf(metaOf(selectedAccount.value)) === 2 ? '5–30 分钟' : '1–3 分钟'));
const validateText = computed(() =>
  classOf(metaOf(selectedAccount.value)) === 2 ? '云厂商 API 自动提交' : 'DNS-01 · 自动写入 TXT 记录',
);
const flowVerify = computed(() => (classOf(metaOf(selectedAccount.value)) === 2 ? '提交云厂商验证' : '自动写入 DNS 验证记录'));

const filteredDomains = computed(() => {
  const q = domKw.value.trim().toLowerCase();
  if (!q) return domains.value;
  return domains.value.filter((d) => `${d.name} ${d.account_name || ''}`.toLowerCase().includes(q));
});

const baseDomain = computed(() => {
  const plain = form.selected.find((d) => !d.startsWith('*.'));
  if (plain) return plain;
  const wild = form.selected.find((d) => d.startsWith('*.'));
  return wild ? wild.slice(2) : '';
});

const canWildcard = computed(
  () => !!baseDomain.value && !!metaOf(selectedAccount.value).wildcard && maxDomains.value > 1 && !form.selected.some((d) => d.startsWith('*.')),
);

const wildcardHint = computed(() => {
  if (!selectedAccount.value) return '先选择签发账户';
  if (!metaOf(selectedAccount.value).wildcard) return '该账户不支持泛域名';
  if (!baseDomain.value) return '先选择一个主域名';
  if (form.selected.some((d) => d.startsWith('*.'))) return '已选择泛域名';
  return '当前账户不支持';
});

const finalDomains = computed(() => {
  const list = [...form.selected];
  if (form.wildcard && baseDomain.value) list.push(`*.${baseDomain.value}`);
  return [...new Set(list)];
});

const domError = computed(() => {
  if (!finalDomains.value.length) return '';
  if (finalDomains.value.length > maxDomains.value) return `该账户最多绑定 ${maxDomains.value} 个域名，请减少选择`;
  if (finalDomains.value.some((d) => d.length > 253)) return '域名长度超出限制';
  return '';
});

const canNext = computed(() => {
  if (step.value === 1) return !!form.aid;
  if (step.value === 2) return finalDomains.value.length > 0 && !domError.value;
  return true;
});

const canSubmit = computed(() => canNext.value && !domError.value);

watch(baseDomain, (v) => {
  if (!v) form.wildcard = false;
});

function pickAccount(a: any) {
  form.aid = a.id;
  const max = Number(metaOf(a).max_domains || 100);
  if (max === 1 && form.selected.length > 1) form.selected = form.selected.slice(0, 1);
  if (!metaOf(a).wildcard) form.wildcard = false;
}

function toggleDomain(name: string) {
  const idx = form.selected.indexOf(name);
  if (idx >= 0) {
    form.selected.splice(idx, 1);
    return;
  }
  if (maxDomains.value === 1) {
    form.selected = [name];
    form.wildcard = false;
    return;
  }
  const reserved = form.wildcard ? 1 : 0;
  if (form.selected.length + reserved >= maxDomains.value) {
    toast.warn(`该账户最多绑定 ${maxDomains.value} 个域名`);
    return;
  }
  form.selected.push(name);
}

function removeDomain(name: string) {
  form.selected = form.selected.filter((d) => d !== name);
}

function setKeyType(t: 'RSA' | 'ECDSA') {
  form.keytype = t;
  form.keysize = t === 'RSA' ? '2048' : '256';
}

function scrollTop() {
  nextTick(() => {
    const el = document.querySelector('.viewport');
    if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function next() {
  if (!canNext.value) return;
  submitError.value = '';
  step.value += 1;
  scrollTop();
}

function prev() {
  if (step.value <= 1) return;
  step.value -= 1;
  scrollTop();
}

async function submit() {
  if (!canSubmit.value || submitting.value) return;
  submitting.value = true;
  submitError.value = '';
  try {
    const res = await api<any>('POST', '/cert/orders', {
      aid: form.aid,
      keytype: form.keytype,
      keysize: form.keysize,
      domains: finalDomains.value,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '申请失败');
    const id = Number(res.data || 0);
    if (!form.auto && id) {
      await api('POST', `/cert/orders/${id}/setauto`, { isauto: false }).catch(() => null);
    }
    result.value = {
      id,
      domains: finalDomains.value,
      account: accountName.value,
      key: `${form.keytype} ${form.keysize}`,
      auto: form.auto,
      eta: eta.value,
    };
    toast.ok('证书申请已提交');
  } catch (e: any) {
    submitError.value = e?.message || '申请失败，请稍后重试';
  } finally {
    submitting.value = false;
  }
}

function reset() {
  result.value = null;
  step.value = 1;
  form.selected = [];
  form.wildcard = false;
  submitError.value = '';
}

async function load() {
  loading.value = true;
  try {
    const [accRes, provRes, domRes] = await Promise.all([
      api<any>('GET', '/cert/accounts'),
      api<any>('GET', '/cert/providers'),
      api<any>('GET', '/domains', { limit: 1000 }),
    ]);
    if (provRes?.code === 0 && provRes.data && typeof provRes.data === 'object') providers.value = provRes.data;
    const accList: any[] = accRes?.code === 0 && Array.isArray(accRes.data) ? accRes.data : [];
    accounts.value = accList
      .filter((a) => a.type !== 'manual' && classOf(providers.value[a.type] || {}) !== 0)
      .sort((a, b) => classOf(providers.value[a.type] || {}) - classOf(providers.value[b.type] || {}));
    if (accounts.value.length) {
      const first = accounts.value[0];
      form.aid = first.id;
      if (Number(metaOf(first).max_domains || 100) === 1) form.keysize = '2048';
    }
    if (domRes?.code === 0) {
      const list = Array.isArray(domRes.data) ? domRes.data : domRes.data?.list || [];
      domains.value = [...list].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }
  } catch (e: any) {
    toast.error(e?.message || '数据加载失败');
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.success-domains {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
  margin: 14px 0 6px;
}
.success-domains span {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  color: var(--accent);
}
</style>
