<template>
  <section class="view is-active">
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Assets / Certificates</div>
        <h1>证书</h1>
        <p>申请、签发、到期与部署状态集中在一页。哪张快过期、哪张没自动续签，一眼能看出来。</p>
      </div>
      <div class="page-actions">
        <button class="btn" :disabled="loading" @click="load">
          <RefreshOutline />{{ loading ? '同步中' : '同步状态' }}
        </button>
        <button class="btn btn-primary" @click="router.push('/v2/certificates/new')">
          <AddOutline />申请证书
        </button>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><ShieldCheckmarkOutline />证书健康</div>
        <div class="v tnum">{{ stat.valid }}</div>
        <div class="d">全部 {{ orders.length }} 张 · {{ stat.auto }} 张自动续签</div>
      </div>
      <div class="kpi">
        <div class="l"><AlarmOutline />30 天内到期</div>
        <div class="v tnum" :style="{ color: stat.expiring ? 'var(--warn)' : undefined }">{{ stat.expiring }}</div>
        <div class="d">{{ stat.expired }} 张已过期</div>
      </div>
      <div class="kpi">
        <div class="l"><SyncOutline />签发中</div>
        <div class="v tnum">{{ stat.pending }}</div>
        <div class="d">{{ stat.failed ? `${stat.failed} 张失败` : '无失败订单' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><CloudUploadOutline />已部署</div>
        <div class="v tnum">{{ stat.deployed }}</div>
        <div class="d">{{ stat.undeployed }} 张未配置部署</div>
      </div>
    </div>

    <div class="capbar">
      <button v-for="c in facets" :key="c.key" class="cap-pill" :class="{ on: status === c.key }" @click="status = c.key">
        {{ c.label }} <span class="c">{{ c.count }}</span>
      </button>
    </div>

    <div class="toolbar">
      <div class="input grow">
        <SearchOutline />
        <input v-model="kw" placeholder="搜索域名或颁发机构…" />
      </div>
      <button v-if="kw || status !== 'all'" class="btn btn-sm btn-ghost" @click="clearFilter">清除</button>
      <span class="dim" style="font-size: 11.5px; margin-left: auto">显示 {{ filtered.length }} / {{ orders.length }}</span>
    </div>

    <div v-if="picked.length" class="bulkbar">
      <div class="bulk-n"><b>{{ picked.length }}</b> 张已选</div>
      <span class="bulk-hint">{{ bulkSummary }}</span>
      <button class="btn btn-sm" @click="openBulk"><SyncOutline />批量续签</button>
      <button class="btn btn-sm" @click="bulkAuto(1)">开自动续签</button>
      <button class="btn btn-sm" @click="bulkAuto(0)">关闭</button>
      <button class="btn btn-sm" @click="exportCsv"><DocumentTextOutline />导出清单</button>
      <button class="btn btn-sm btn-ghost" @click="picked = []">取消</button>
    </div>

    <div class="card tablecard">
      <div v-if="loading" class="sk-table">
        <div v-for="n in 6" :key="n" class="sk-row">
          <span class="sk-b" style="width: 26%" /><span class="sk-b" style="width: 16%" />
          <span class="sk-b" style="width: 20%" /><span class="sk-b" style="width: 12%" />
        </div>
      </div>

      <div v-else-if="!filtered.length" class="empty-state">
        <ShieldCheckmarkOutline />
        <div>{{ orders.length ? '没有匹配的证书' : '还没有证书' }}</div>
        <span>{{ orders.length ? '换个状态或关键词' : '申请第一张证书，签发后自动出现在这里' }}</span>
        <button v-if="orders.length" class="btn btn-sm" @click="clearFilter">清空筛选</button>
        <button v-else class="btn btn-sm btn-primary" @click="router.push('/v2/certificates/new')">申请第一张证书</button>
      </div>

      <table v-else class="dtable fixed" style="table-layout: fixed">
        <thead>
          <tr>
            <th class="sel-col">
              <button class="cbx" :class="{ on: allPicked }" role="checkbox" :aria-checked="allPicked" @click.stop="toggleAll">
                <CheckmarkOutline v-if="allPicked" />
                <i v-else-if="somePicked" class="half" />
              </button>
            </th>
            <th>证书</th>
            <th class="hide-m hide-s" style="width: 146px">颁发机构</th>
            <th class="hide-m hide-s" style="width: 96px">密钥</th>
            <th style="width: 186px">到期</th>
            <th class="auto-col" style="width: 88px">自动续签</th>
            <th class="deploy-col" style="width: 84px">部署</th>
            <th class="status-col" style="width: 104px">状态</th>
            <th style="width: 104px" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in filtered" :key="o.id" v-row.plain :class="{ 'is-picked': picked.includes(o.id) }" @click="openDetail(o)">
            <td class="sel-col" @click.stop>
              <button class="cbx" :class="{ on: picked.includes(o.id) }" role="checkbox" :aria-checked="picked.includes(o.id)" @click="togglePick(o.id)">
                <CheckmarkOutline v-if="picked.includes(o.id)" />
              </button>
            </td>
            <td class="c-main" data-l="证书">
              <div class="cell-cert">
                <span class="cert-ico" :class="statusMeta(o).key">
                  <ShieldCheckmarkOutline v-if="Number(o.status) === 3 && (o.end_day ?? 1) >= 0" />
                  <AlarmOutline v-else-if="statusMeta(o).key === 'expiring' || statusMeta(o).key === 'expired'" />
                  <SyncOutline v-else-if="statusMeta(o).key === 'pending'" />
                  <CloseCircleOutline v-else />
                </span>
                <div class="tt">
                  <div class="nline">
                    <span class="n" :title="o.domains?.[0]">{{ o.domains?.[0] || `证书 #${o.id}` }}</span>
                    <span class="chip status-inline" :class="statusMeta(o).cls">{{ statusMeta(o).label }}</span>
                  </div>
                  <div class="sub">
                    <span v-if="(o.domains?.length || 0) > 1" class="chip neutral">+{{ o.domains.length - 1 }} 个域名</span>
                    <span class="mono dim">#{{ o.id }}</span>
                  </div>
                </div>
              </div>
            </td>
            <td class="hide-m hide-s" data-l="颁发机构">
              <span class="issuer">{{ o.issuer || o.typename || '—' }}</span>
            </td>
            <td class="hide-m hide-s mono" data-l="密钥">{{ o.keytype }} {{ o.keysize }}</td>
            <td data-l="到期">
              <div class="expiry" :class="expiryTone(o)">
                <div class="bar"><i :style="{ width: expiryWidth(o) }" /></div>
                <span class="d mono">{{ expiryLabel(o) }}</span>
              </div>
            </td>
            <td class="auto-col" data-l="自动续签">
              <button class="switch" :class="{ on: Number(o.isauto) === 1 }" @click.stop="toggleAuto(o)" />
            </td>
            <td class="deploy-col" data-l="部署">
              <span class="chip" :class="deployCount(o) ? 'ok' : 'neutral'" :title="deployTargets(o).join('、')">
                {{ deployCount(o) ? `${deployCount(o)} 处` : '未部署' }}
              </span>
            </td>
            <td class="status-col" data-l="状态">
              <span class="chip" :class="statusMeta(o).cls"><i class="g" />{{ statusMeta(o).label }}</span>
            </td>
            <td class="c-actions" @click.stop>
              <div class="row-actions">
                <button v-if="Number(o.status) === 1" class="linkbtn warn-link" @click="openDns(o)">验证</button>
                <button v-else class="linkbtn" :disabled="busy === o.id || !canRenew(o)" @click="renew(o)">
                  {{ busy === o.id ? '提交中' : Number(o.status) < 0 ? '重试' : '续签' }}
                </button>
                <button class="linkbtn" @click="openDetail(o)">详情</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- ============ 详情抽屉 ============ -->
    <AuroraDrawer
      v-if="selected"
      :show="true"
      size="md"
      :meta="`${selected.issuer || selected.typename || '未知颁发机构'} · #${selected.id}`"
      :title="selected.domains?.[0] || `证书 #${selected.id}`"
      :tone="statusMeta(selected).cls"
      @update:show="(v: boolean) => !v && (selected = null)"
    >
      <template #icon><ShieldCheckmarkOutline /></template>
      <template #tags>
        <span class="chip" :class="statusMeta(selected).cls"><i class="g" />{{ statusMeta(selected).label }}</span>
        <span class="chip" :class="Number(selected.isauto) === 1 ? 'ok' : 'neutral'">
          {{ Number(selected.isauto) === 1 ? '自动续签已开' : '自动续签已关' }}
        </span>
      </template>

        <div v-if="selected.error" class="cert-error">
          <WarningOutline />
          <span>{{ selected.error }}</span>
        </div>

          <div class="section-title">证书信息</div>
          <div class="info-row"><span class="k">颁发机构</span><span class="v">{{ selected.issuer || selected.typename || '—' }}</span></div>
          <div class="info-row"><span class="k">密钥算法</span><span class="v mono">{{ selected.keytype }} {{ selected.keysize }}</span></div>
          <div class="info-row"><span class="k">签发时间</span><span class="v mono">{{ fmtDate(selected.issuetime) }}</span></div>
          <div class="info-row"><span class="k">到期时间</span><span class="v mono">{{ fmtDate(selected.expiretime) }}</span></div>
          <div class="info-row"><span class="k">剩余</span><span class="v" :style="{ color: expiryColor(selected) }">{{ expiryLabel(selected) }}</span></div>
          <div class="info-row"><span class="k">创建时间</span><span class="v mono">{{ selected.addtime || '—' }}</span></div>
          <div class="info-row">
            <span class="k">自动续签</span>
            <span class="v"><button class="switch" :class="{ on: Number(selected.isauto) === 1 }" @click="toggleAuto(selected)" /></span>
          </div>

          <div class="section-title" style="margin-top: 18px">证书文件</div>
          <div v-if="Number(selected.status) === 3" class="file-box">
            <span class="fi"><KeyOutline /></span>
            <div>
              <b>证书链 / 私钥 / PFX</b>
              <span>fullchain.crt · private.key · cert.pfx</span>
            </div>
            <button class="btn btn-sm" @click="filesTarget = selected">验证并下载</button>
          </div>
          <p v-else class="hint" style="margin: 0">证书签发完成后即可下载证书链、私钥与 PFX。</p>

          <div class="section-title" style="margin-top: 18px">覆盖域名 <span class="dim">{{ selected.domains?.length || 0 }}</span></div>
          <div class="domain-list">
            <div v-for="(d, i) in selected.domains" :key="d" class="domain-row">
              <span class="mono">{{ d }}</span>
              <span v-if="i === 0" class="chip neutral">主域名</span>
              <span v-else class="chip neutral">SAN</span>
            </div>
          </div>

          <div class="section-title" style="margin-top: 18px">部署目标 <span class="dim">{{ deployCount(selected) }}</span></div>
          <div v-if="deployCount(selected)" class="domain-list">
            <div v-for="t in deployTargets(selected)" :key="t" class="domain-row">
              <span>{{ t }}</span>
              <span class="chip ok"><i class="g" />已部署</span>
            </div>
          </div>
          <p v-else class="hint" style="margin: 0">还没有为这张证书配置部署任务。<button class="linkbtn" @click="gotoLegacy('/deploy-tasks')">去配置</button></p>

          <div class="section-title" style="margin-top: 18px">最近操作</div>
          <div v-if="logs.length" class="log-list">
            <div v-for="(l, i) in logs" :key="i" class="log-row">
              <span class="dot" />
              <div>
                <div class="t">{{ l.message || '操作记录' }}</div>
                <div v-if="l.time" class="m mono">{{ l.time }}</div>
              </div>
            </div>
          </div>
          <p v-else class="hint" style="margin: 0">暂无操作记录。变更会在签发、续签、部署后记录在这里。</p>

      <template #foot>
        <button class="btn" @click="selected = null">关闭</button>
        <button v-if="Number(selected.status) === 1" class="btn" @click="openDns(selected)">DNS 验证</button>
        <button v-if="Number(selected.status) === 3 || Number(selected.status) < 0" class="btn" :disabled="busy === selected.id || !canRenew(selected)" @click="renew(selected)">
          {{ busy === selected.id ? '提交中…' : Number(selected.status) < 0 ? '重试签发' : '立即续签' }}
        </button>
        <button class="btn btn-danger" :disabled="!canRevoke(selected)" @click="askRevoke(selected)">吊销</button>
      </template>
    </AuroraDrawer>

    <!-- ============ 批量续签 ============ -->
    <AppModal
      v-if="bulkOpen"
      :title="bulkDone ? '续签已提交' : '批量续签'"
      :subtitle="bulkDone ? '' : `${picked.length} 张已选，按到期情况自动分成三组；提交后会重置订单并重新走完整签发流程`"
      :icon="SyncOutline"
      :busy="bulkBusy"
      size="lg"
      :mask-closable="!bulkBusy"
      @close="closeBulk"
    >
      <div v-if="!bulkDone" class="bl-list">
        <div v-for="g in bulkGroups" :key="g.key" class="bl-group">
          <div class="bl-ghead">
            <i class="chip" :class="GROUP_META[g.key].tone">{{ GROUP_META[g.key].title }}</i>
            <span>{{ g.rows.length }} 张</span>
          </div>
          <div v-for="r in g.rows" :key="r.o.id" class="bl-row" :class="{ off: g.key !== 'now' }">
            <button
              v-if="g.key === 'now'"
              class="cbx"
              :class="{ on: bulkPicked.includes(r.o.id) }"
              @click="toggleBulkPick(r.o.id)"
            >
              <CheckmarkOutline v-if="bulkPicked.includes(r.o.id)" />
            </button>
            <span v-else class="bl-dash">—</span>
            <div class="bl-dom">
              <b>{{ r.o.domains?.[0] }}</b>
              <span>{{ r.o.typename }} · {{ r.o.keytype }} {{ r.o.keysize }}</span>
            </div>
            <div class="bl-why">{{ r.plan.reason }}</div>
            <span class="bl-day" :class="dayTone(r.o)">{{ r.o.expiretime ? shortDay(r.o.expiretime) + ' 到期' : '—' }}</span>
          </div>
        </div>
      </div>

      <div v-else class="bl-done">
        <div class="bl-done-ic"><CheckmarkOutline /></div>
        <b>已提交 {{ bulkDone.applied }} 张续签</b>
        <div class="bl-stats">
          <span><b class="ok">{{ bulkDone.applied }}</b>已重置并开始处理</span>
          <span><b>{{ bulkDone.skipped.length }}</b>被跳过</span>
          <span><b>{{ Math.max(0, bulkDone.total - bulkDone.applied - bulkDone.skipped.length) }}</b>未提交</span>
        </div>
        <ul v-if="bulkDone.skipped.length" class="bl-skip">
          <li v-for="sk in bulkDone.skipped" :key="sk.id">
            <code>#{{ sk.id }}</code>
            <span>{{ sk.reason }}</span>
          </li>
        </ul>
        <p>
          后台任务{{ bulkDone.jobId ? ` #${bulkDone.jobId} ` : '' }}会逐张推进，需要完成 DNS 验证的订单由调度器继续，结果自动更新到列表。
          {{ bulkDone.skipped.length ? '被跳过的订单原因见上，这次操作已记入审计。' : '这次操作已记入审计。' }}
        </p>
      </div>

      <template #foot>
        <span class="left" />
        <template v-if="!bulkDone">
          <button class="btn" :disabled="bulkBusy" @click="closeBulk">取消</button>
          <button class="btn btn-primary" :disabled="bulkBusy || !bulkPicked.length" @click="runBulk">
            <PlayOutline />{{ bulkBusy ? '提交中…' : `提交 ${bulkPicked.length} 张` }}
          </button>
        </template>
        <button v-else class="btn btn-primary" @click="closeBulk">知道了</button>
      </template>
    </AppModal>

    <!-- ============ DNS 验证 ============ -->
    <AuroraDrawer
      v-if="dnsTarget"
      :show="true"
      size="md"
      :meta="`${dnsTarget.domains?.[0]} · #${dnsTarget.id}`"
      title="DNS 验证记录"
      :tone="dnsCheck ? dnsStateMeta(dnsCheck.state).tone : undefined"
      @update:show="(v: boolean) => !v && closeDns()"
    >
      <template #icon><KeyOutline /></template>

      <div v-if="dnsChecking && !dnsCheck" class="dns-loading">
        <i class="spin" />正在查询公网 DNS…
      </div>

      <div v-else-if="dnsCheck" class="dns-body">
        <div class="dns-state" :class="dnsCheck.state">
          <i class="dt-dot" :class="dnsStateMeta(dnsCheck.state).tone" />
          <div>
            <b>{{ dnsStateMeta(dnsCheck.state).label }}</b>
            <p>{{ dnsStateMeta(dnsCheck.state).hint }}</p>
          </div>
        </div>

        <div v-if="dnsCheck.records.length" class="dns-sec">
          <div class="dns-label">挑战记录 <em>{{ dnsCheck.records.length }} 条 · 期望值由 CA 生成</em></div>
          <div v-for="r in dnsCheck.records" :key="r.host + r.value" class="dns-rec" :class="{ ok: r.matched }">
            <div class="dns-rec-t">
              <i class="chip neutral">{{ r.type }}</i>
              <span class="mono">{{ r.host }}</span>
              <span class="chip" :class="r.matched ? 'ok' : r.actual.length ? 'warn' : 'danger'">
                {{ r.matched ? '一致' : r.actual.length ? '值不对' : '未查到' }}
              </span>
            </div>
            <div class="dns-val">
              <em>期望值</em>
              <code>{{ r.value }}</code>
              <button class="icon-btn sm" :title="copied === r.value ? '已复制' : '复制记录值'" @click="copy(r.value)">
                <CheckmarkOutline v-if="copied === r.value" />
                <CopyOutline v-else />
              </button>
            </div>
            <div class="dns-val now" :class="{ bad: !r.matched }">
              <em>当前解析</em>
              <code>{{ detectedText(r) }}</code>
            </div>
            <div class="dns-meta">
              主机记录 <code>{{ r.name || hostZone(r.host) }}</code> · 加在 <code>{{ r.zone || hostZone(r.host) }}</code> 的 DNS 服务商处
            </div>
          </div>
        </div>

        <div class="dns-sec">
          <div class="dns-label">检查信息</div>
          <div class="dns-kv"><span>查询链</span><b class="mono">{{ dnsCheck.resolver || '—' }}</b></div>
          <div class="dns-kv"><span>上次检查</span><b class="mono">{{ dnsCheck.checkedAt || '—' }}</b></div>
          <div class="dns-kv">
            <span>订单状态</span>
            <b>{{ statusTextOf({ status: dnsCheck.status }) }} · 调度器已重试 {{ dnsCheck.retry }} 次</b>
          </div>
          <div v-if="dnsCheck.retrytime" class="dns-kv"><span>下次自动验证</span><b class="mono">{{ dnsCheck.retrytime }}</b></div>
          <p class="dns-note">{{ dnsCheck.note }}</p>
        </div>

        <div class="dns-tip">
          <WarningOutline />
          检查只重新查询公网 DNS，不会重新向 CA 提交申请，也不会改动任何解析记录。
        </div>
      </div>

      <div v-else class="dns-loading">
        <WarningOutline />还没拿到检查结果，点下方按钮重试。
      </div>

      <template #foot>
        <button class="btn" @click="closeDns">关闭</button>
        <button class="btn btn-primary" :disabled="dnsChecking" @click="checkDns">
          <SyncOutline />{{ dnsChecking ? '检测中…' : '重新检查' }}
        </button>
      </template>
    </AuroraDrawer>

    <CertFilesModal v-if="filesTarget" :order="filesTarget" @close="filesTarget = null" />

    <ConfirmDialog
      v-if="revokeTarget"
      title="吊销证书"
      :subtitle="revokeTarget.domains?.[0]"
      :message="`吊销后该证书立即失效，使用它的站点会出现访问中断。确认吊销 ${revokeTarget.domains?.[0]} 的证书？`"
      confirm-text="确认吊销"
      danger
      :busy="!!busy"
      @close="revokeTarget = null"
      @confirm="confirmRevoke"
    />
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  AlarmOutline,
  CheckmarkOutline,
  CloseCircleOutline,
  CloudUploadOutline,
  CopyOutline,
  DocumentTextOutline,
  PlayOutline,
  RefreshOutline,
  KeyOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  SyncOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import CertFilesModal from '../components/CertFilesModal.vue';
import { fmtDate } from '../lib';
import { vRow } from '../a11y';
import {
  GROUP_META,
  canRenew as canRenewOrder,
  detectedText,
  dnsStateMeta,
  downloadText,
  normalizeDnsCheck,
  parseCertLog,
  renewPlan,
  statusMeta,
  statusTextOf,
  toCsv,
  type CertLogRow,
  type DnsCheckResult,
} from '../certificates';

const router = useRouter();

const orders = ref<any[]>([]);
const deployments = ref<any[]>([]);
const logs = ref<CertLogRow[]>([]);
const loading = ref(false);
const busy = ref<number | null>(null);
const selected = ref<any>(null);
const revokeTarget = ref<any>(null);
const filesTarget = ref<any>(null);
const kw = ref('');
const status = ref('all');

/* ---------- 批量与验证 ---------- */
const picked = ref<number[]>([]);
const bulkOpen = ref(false);
const bulkBusy = ref(false);
const bulkPicked = ref<number[]>([]);
const bulkDone = ref<{ applied: number; skipped: { id: number; reason: string }[]; total: number; jobId: number } | null>(null);
const dnsTarget = ref<any>(null);
const dnsCheck = ref<DnsCheckResult | null>(null);
const dnsChecking = ref(false);
const copied = ref('');



const stat = computed(() => {
  const list = orders.value;
  return {
    valid: list.filter((o) => statusMeta(o).key === 'valid').length,
    expiring: list.filter((o) => statusMeta(o).key === 'expiring').length,
    expired: list.filter((o) => statusMeta(o).key === 'expired').length,
    pending: list.filter((o) => statusMeta(o).key === 'pending').length,
    failed: list.filter((o) => statusMeta(o).key === 'failed').length,
    revoked: list.filter((o) => statusMeta(o).key === 'revoked').length,
    auto: list.filter((o) => Number(o.isauto) === 1).length,
    deployed: list.filter((o) => deployCount(o) > 0).length,
    undeployed: list.filter((o) => deployCount(o) === 0).length,
  };
});

const facets = computed(() => {
  const list = orders.value;
  const count = (k: string) => list.filter((o) => statusMeta(o).key === k).length;
  const items = [
    { key: 'all', label: '全部', count: list.length },
    { key: 'valid', label: '有效', count: count('valid') },
    { key: 'expiring', label: '30 天内到期', count: count('expiring') },
    { key: 'expired', label: '已过期', count: count('expired') },
    { key: 'pending', label: '签发中', count: count('pending') },
    { key: 'failed', label: '失败', count: count('failed') },
  ];
  if (count('revoked')) items.push({ key: 'revoked', label: '已吊销', count: count('revoked') });
  return items;
});

const filtered = computed(() =>
  orders.value.filter((o) => {
    if (status.value !== 'all' && statusMeta(o).key !== status.value) return false;
    const k = kw.value.trim().toLowerCase();
    if (!k) return true;
    const hay = `${(o.domains || []).join(' ')} ${o.issuer || ''} ${o.typename || ''}`.toLowerCase();
    return hay.includes(k);
  }),
);

/* ---------------- 部署关联 ---------------- */
function deployRows(o: any) {
  return deployments.value.filter((d) => Number(d.oid) === Number(o.id));
}
function deployCount(o: any) {
  return deployRows(o).length;
}
function deployTargets(o: any) {
  return deployRows(o).map((d) => d.typename || d.remark || `部署 #${d.id}`);
}

/* ---------------- 到期 ---------------- */
function expiryWidth(o: any) {
  const k = statusMeta(o).key;
  if (k === 'revoked') return '0%';
  const day = o?.end_day;
  if (day === null || day === undefined) return '0%';
  return `${Math.max(3, Math.min(100, Math.round((Number(day) / 90) * 100)))}%`;
}
function expiryTone(o: any) {
  const k = statusMeta(o).key;
  if (k === 'revoked' || k === 'expired' || k === 'failed') return 'danger';
  if (k === 'expiring') return 'warn';
  if (k === 'pending') return 'muted';
  return 'ok';
}
function expiryColor(o: any) {
  const k = statusMeta(o).key;
  if (k === 'expired' || k === 'failed') return 'var(--danger)';
  if (k === 'expiring') return 'var(--warn)';
  return undefined;
}
function expiryLabel(o: any) {
  const k = statusMeta(o).key;
  if (k === 'revoked') return '已吊销';
  const day = o?.end_day;
  if (day === null || day === undefined) return k === 'pending' ? '签发中' : '—';
  return Number(day) < 0 ? `已过期 ${Math.abs(Number(day))} 天` : `剩余 ${day} 天`;
}

function canRenew(o: any) {
  return canRenewOrder(o);
}
function canRevoke(o: any) {
  return Number(o.status) === 3;
}
function shortDay(v: any) {
  const s = String(v || '');
  return s.length >= 10 ? s.slice(5, 10) : s;
}

/* ---------------- 批量选择 ---------------- */
const allPicked = computed(() => filtered.value.length > 0 && filtered.value.every((o) => picked.value.includes(o.id)));
const somePicked = computed(() => !allPicked.value && filtered.value.some((o) => picked.value.includes(o.id)));

const bulkSummary = computed(() => {
  const list = orders.value.filter((o) => picked.value.includes(o.id));
  const now = list.filter((o) => renewPlan(o).group === 'now').length;
  const blocked = list.filter((o) => renewPlan(o).group === 'blocked').length;
  return `${now} 张可立即续签${blocked ? ` · ${blocked} 张无法续签` : ''}`;
});

const bulkGroups = computed(() => {
  const list = orders.value.filter((o) => picked.value.includes(o.id)).map((o) => ({ o, plan: renewPlan(o) }));
  const order: ('now' | 'later' | 'blocked')[] = ['now', 'later', 'blocked'];
  return order.map((k) => ({ key: k, rows: list.filter((r) => r.plan.group === k) })).filter((g) => g.rows.length);
});

function togglePick(id: number) {
  picked.value = picked.value.includes(id) ? picked.value.filter((x) => x !== id) : [...picked.value, id];
}

function toggleAll() {
  const ids = filtered.value.map((o) => o.id);
  picked.value = allPicked.value ? picked.value.filter((x) => !ids.includes(x)) : Array.from(new Set([...picked.value, ...ids]));
}

function openBulk() {
  bulkDone.value = null;
  bulkPicked.value = bulkGroups.value.find((g) => g.key === 'now')?.rows.map((r) => r.o.id) || [];
  bulkOpen.value = true;
}

function toggleBulkPick(id: number) {
  bulkPicked.value = bulkPicked.value.includes(id) ? bulkPicked.value.filter((x) => x !== id) : [...bulkPicked.value, id];
}

function closeBulk() {
  bulkOpen.value = false;
  if (bulkDone.value) picked.value = [];
}

async function runBulk() {
  if (bulkBusy.value || !bulkPicked.value.length) return;
  bulkBusy.value = true;
  try {
    const res = await api<any>('POST', '/cert/orders/batch-renew', { ids: bulkPicked.value });
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '提交失败');
    const d = res?.data ?? res;
    const skipped = Array.isArray(d.skipped)
      ? d.skipped.map((x: any) => ({ id: Number(x?.id) || 0, reason: String(x?.reason || '无法续签') }))
      : [];
    bulkDone.value = {
      applied: Number(d.applied ?? 0),
      skipped,
      total: picked.value.length,
      jobId: Number(d.job_id || 0),
    };
    await load();
  } catch (e: any) {
    toast.error(e?.message || '批量续签失败');
  } finally {
    bulkBusy.value = false;
  }
}

async function bulkAuto(v: 0 | 1) {
  const ids = [...picked.value];
  let n = 0;
  for (const id of ids) {
    const o = orders.value.find((x) => x.id === id);
    if (!o || Number(o.isauto) === v) continue;
    try {
      await api('POST', `/cert/orders/${id}/setauto`, { isauto: v });
      o.isauto = v;
      n++;
    } catch {
      /* 单张失败不影响其余 */
    }
  }
  toast.ok(n ? `已${v ? '开启' : '关闭'} ${n} 张的自动续签` : '所选证书已经是这个状态');
}

function exportCsv() {
  const list = orders.value
    .filter((o) => picked.value.includes(o.id))
    .map((o) => ({ ...o, deployCount: deployCount(o) }));
  downloadText(`证书清单-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(list));
  toast.ok(`已导出 ${list.length} 张证书清单`);
}

/* ---------------- DNS 验证 ---------------- */
function openDns(o: any) {
  selected.value = null;
  dnsTarget.value = o;
  dnsCheck.value = null;
  copied.value = '';
  checkDns();
}

function closeDns() {
  dnsTarget.value = null;
  dnsCheck.value = null;
  dnsChecking.value = false;
}

function hostZone(host: string) {
  const s = String(host || '');
  const i = s.indexOf('.');
  return i > 0 ? s.slice(i + 1) : s;
}

async function checkDns() {
  if (!dnsTarget.value || dnsChecking.value) return;
  dnsChecking.value = true;
  try {
    const res = await api<any>('POST', `/cert/orders/${dnsTarget.value.id}/dns-check`, {});
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '检测失败');
    dnsCheck.value = normalizeDnsCheck(res?.data, dnsTarget.value.id);
    if (dnsCheck.value.state === 'ok') toast.ok('验证记录已生效，签发会自动继续');
    else if (dnsCheck.value.state === 'stale') toast.warn('查到了记录，但值与本次申请不一致');
    else if (dnsCheck.value.state === 'missing') toast.warn('公网 DNS 还没查到记录，稍等 TTL 生效后再查');
  } catch (e: any) {
    toast.error(e?.message || '检测失败');
  } finally {
    dnsChecking.value = false;
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  copied.value = text;
  window.setTimeout(() => (copied.value = ''), 1600);
}

function dayTone(o: any) {
  const d = o?.end_day;
  if (d === null || d === undefined) return '';
  if (Number(d) < 0) return 'bad';
  if (Number(d) <= 30) return 'warn';
  return '';
}

/* ---------------- 操作 ---------------- */
async function load() {
  loading.value = true;
  try {
    const [res, dep] = await Promise.all([
      api<any>('GET', '/cert/orders', { limit: 200, offset: 0 }),
      api<any>('GET', '/deploy/tasks', { limit: 200, offset: 0 }).catch(() => null),
    ]);
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '证书加载失败');
    orders.value = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
    const depData = dep?.data !== undefined ? dep.data : dep;
    deployments.value = Array.isArray(depData) ? depData : Array.isArray(depData?.list) ? depData.list : [];
  } catch (e: any) {
    toast.error(e?.message || '证书加载失败');
    orders.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadLogs(id: number) {
  try {
    const res = await api<any>('GET', `/cert/orders/${id}/log`);
    if (res?.code !== undefined && res.code !== 0) {
      logs.value = [];
      return;
    }
    // 后端 /log 返回一段文本；兼容 mock 与旧接口的 { list: [...] } 形态
    const data = res?.data !== undefined ? res.data : res;
    const raw = data && !Array.isArray(data) && typeof data === 'object' && Array.isArray(data.list) ? data.list : data;
    logs.value = parseCertLog(raw);
  } catch {
    logs.value = [];
  }
}

async function openDetail(o: any) {
  selected.value = o;
  logs.value = [];
  await loadLogs(o.id);
}

async function toggleAuto(o: any) {
  const target = Number(o.isauto) === 1 ? 0 : 1;
  try {
    const res = await api<any>('POST', `/cert/orders/${o.id}/setauto`, { isauto: target });
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '设置失败');
    o.isauto = target;
    const fresh = orders.value.find((x) => x.id === o.id);
    if (fresh && fresh !== o) fresh.isauto = target;
    toast.ok(target ? '已开启自动续签' : '已关闭自动续签');
  } catch (e: any) {
    toast.error(e?.message || '设置失败');
  }
}

async function renew(o: any) {
  if (busy.value) return;
  busy.value = o.id;
  const isIssued = Number(o.status) === 3;
  try {
    // 已签发的证书 process 会直接返回 3（幂等空操作），必须先 reset 重新走签发；
    // 失败的订单保留现场从失败步骤继续，不重置。
    const res = await api<any>('POST', `/cert/orders/${o.id}/process`, isIssued ? { reset: 1 } : {});
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '续签提交失败');
    toast.ok(res?.msg || (isIssued ? '已提交续签' : '已重新提交签发'));
  } catch (e: any) {
    toast.error(e?.message || '续签提交失败');
  } finally {
    busy.value = null;
    // 处理失败时后端已经把订单状态和 error 写回库，页面必须跟着刷新，
    // 否则失败后列表还停在「已签发」，看起来像什么都没发生。
    await load();
    const fresh = orders.value.find((x) => x.id === o.id);
    if (fresh && selected.value?.id === o.id) selected.value = fresh;
  }
}

function askRevoke(o: any) {
  revokeTarget.value = o;
}
async function confirmRevoke() {
  if (!revokeTarget.value) return;
  const target = revokeTarget.value;
  busy.value = target.id;
  try {
    const res = await api<any>('POST', `/cert/orders/${target.id}/revoke`, {});
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '吊销失败');
    toast.ok('证书已吊销');
    revokeTarget.value = null;
    if (selected.value?.id === target.id) selected.value = null;
    await load();
  } catch (e: any) {
    toast.error(e?.message || '吊销失败');
  } finally {
    busy.value = null;
  }
}

function gotoLegacy(path: string) {
  router.push(path);
}
function clearFilter() {
  kw.value = '';
  status.value = 'all';
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (revokeTarget.value) revokeTarget.value = null;
    else selected.value = null;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  load();
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.cell-cert {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.cert-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-3);
}
.cert-ico svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.cert-ico.lg {
  width: 40px;
  height: 40px;
  border-radius: 12px;
}
.cert-ico.lg svg {
  width: 20px;
  height: 20px;
}
.cert-ico.valid {
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  color: var(--ok);
}
.cert-ico.expiring {
  background: color-mix(in srgb, var(--warn) 13%, transparent);
  color: var(--warn);
}
.cert-ico.expired,
.cert-ico.failed {
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
}
.cert-ico.pending {
  background: color-mix(in srgb, var(--info) 12%, transparent);
  color: var(--info);
}

.cell-cert .tt {
  min-width: 0;
}
.cell-cert .nline {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.cell-cert .n {
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cell-cert .sub {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 2px;
  font-size: 10.5px;
}
.issuer {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: block;
}
.status-inline {
  display: none;
}

/* 到期进度 */
.expiry {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.expiry .bar {
  flex: 1;
  height: 5px;
  min-width: 72px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
  overflow: hidden;
}
.expiry .bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--ok);
}
.expiry.warn .bar i {
  background: var(--warn);
}
.expiry.danger .bar i {
  background: var(--danger);
}
.expiry.muted .bar i {
  background: var(--text-4);
}
.expiry .d {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  flex: 0 0 auto;
}
.expiry.warn .d {
  color: var(--warn);
}
.expiry.danger .d {
  color: var(--danger);
}

.cert-error {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 16px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 24%, transparent);
  color: var(--danger);
  font-size: 12px;
  line-height: 1.6;
}
.cert-error svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  flex: 0 0 auto;
  margin-top: 2px;
}

.domain-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.domain-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--surface-2);
  font-size: 12px;
  color: var(--text-2);
}
.domain-row .mono {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.log-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.log-row {
  display: flex;
  gap: 9px;
  font-size: 12px;
}
.log-row .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  margin-top: 7px;
  flex: 0 0 auto;
}
.log-row .t {
  color: var(--text-2);
}
.log-row .m {
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}




.sk-table {
  padding: 8px 16px;
}
.sk-row {
  display: flex;
  gap: 16px;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}
.sk-row:last-child {
  border-bottom: 0;
}



tbody tr {
  cursor: pointer;
}

@container (max-width: 1180px) {
  .status-inline {
    display: inline-flex;
  }
  .deploy-col {
    display: none !important;
  }
}

@container (max-width: 760px) {
  .kpi-row {
    grid-template-columns: 1fr 1fr;
  }
  .dtable td.deploy-col {
    display: flex !important;
  }
  .expiry .bar {
    max-width: 100px;
  }
  .cell-cert .sub .chip {
    display: none;
  }
}

/* ---------------- 批量选择 ---------------- */
.sel-col {
  width: 34px;
  padding-right: 0 !important;
}
.cbx {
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
  padding: 0;
  transition: all 0.14s;
}
.cbx svg {
  width: 11px;
  height: 11px;
  stroke-width: 3.4;
}
.cbx:hover {
  border-color: var(--accent);
}
.cbx.on {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.cbx .half {
  width: 7px;
  height: 1.5px;
  border-radius: 1px;
  background: var(--accent);
}
tr.is-picked td {
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}

.bulkbar {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  flex-wrap: wrap;
}
.bulk-n {
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
}
.bulk-n b {
  font-family: var(--font-mono);
  font-size: 14px;
  color: var(--accent);
  margin-right: 2px;
}
.bulk-hint {
  font-size: 10px;
  color: var(--text-4);
  margin-right: auto;
  white-space: nowrap;
}

/* ---------------- 批量续签弹窗 ---------------- */
.bl-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.bl-group {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}
.bl-ghead {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 11px;
  background: color-mix(in srgb, var(--surface-2) 65%, transparent);
  border-bottom: 1px solid var(--line);
  font-size: 10px;
  color: var(--text-4);
}
.bl-row {
  display: grid;
  grid-template-columns: 17px minmax(0, 1.5fr) minmax(0, 1.5fr) 76px;
  align-items: center;
  gap: 10px;
  padding: 8px 11px;
  border-bottom: 1px solid var(--line);
}
.bl-row:last-child {
  border-bottom: 0;
}
.bl-row.off {
  opacity: 0.62;
}
.bl-dash {
  text-align: center;
  color: var(--text-4);
  font-size: 11px;
}
.bl-dom {
  min-width: 0;
}
.bl-dom b {
  display: block;
  font-size: 11.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bl-dom span {
  display: block;
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--text-4);
}
.bl-why {
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-3);
}
.bl-day {
  text-align: right;
  font-size: 10px;
  font-family: var(--font-mono);
  color: var(--text-4);
  white-space: nowrap;
}
.bl-day.warn {
  color: var(--warn);
}
.bl-day.bad {
  color: var(--danger);
}
.bl-done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 16px 8px 8px;
  text-align: center;
}
.bl-done-ic {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--ok) 14%, transparent);
  color: var(--ok);
  margin-bottom: 3px;
}
.bl-done-ic svg {
  width: 20px;
  height: 20px;
  stroke-width: 2.6;
}
.bl-done b {
  font-size: 13px;
}
.bl-stats {
  display: flex;
  gap: 22px;
  margin: 8px 0 2px;
}
.bl-stats span {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  font-size: 9.5px;
  color: var(--text-4);
}
.bl-stats b {
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 550;
  color: var(--text-2);
}
.bl-stats b.ok {
  color: var(--ok);
}
.bl-done p {
  margin: 4px 0 0;
  max-width: 420px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-4);
}
.bl-done code {
  font-family: var(--font-mono);
  color: var(--accent);
}

/* ---------------- DNS 验证抽屉 ---------------- */
.dns-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.dns-state {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--surface-2) 70%, transparent);
  border: 1px solid var(--line);
}
.dns-state.ok {
  background: color-mix(in srgb, var(--ok) 8%, transparent);
  border-color: color-mix(in srgb, var(--ok) 26%, transparent);
}
.dns-state.missing {
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
}
.dns-state.stale {
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
}
.dns-state .dt-dot {
  margin-top: 5px;
}
.dns-state b {
  font-size: 13px;
}
.dns-state p {
  margin: 3px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.dns-label {
  font-size: 11px;
  font-weight: 550;
  color: var(--text-2);
  margin-bottom: 7px;
  letter-spacing: 0.02em;
}
.dns-rec {
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
}
.dns-rec-t {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 6px;
}
.dns-rec-t span {
  font-size: 11.5px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dns-val {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--surface);
  border: 1px solid var(--line-2);
}
.dns-val code {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-1);
  word-break: break-all;
  line-height: 1.5;
}
.icon-btn.sm {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
}
.icon-btn.sm svg {
  width: 12px;
  height: 12px;
}
.dns-meta {
  margin-top: 7px;
  font-size: 10px;
  color: var(--text-4);
}
.dns-meta code {
  font-family: var(--font-mono);
  color: var(--text-3);
}
.dns-kv {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--line);
  font-size: 11.5px;
}
.dns-kv:last-of-type {
  border-bottom: 0;
}
.dns-kv span {
  width: 84px;
  flex: 0 0 auto;
  color: var(--text-4);
}
.dns-kv b {
  font-weight: 500;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dns-kv b.bad {
  color: var(--danger);
  font-family: var(--font-mono);
  font-size: 9.5px;
}
.dns-note {
  margin: 8px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.dns-tip {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--warn) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 22%, transparent);
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.dns-tip svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  color: var(--warn);
  margin-top: 1px;
}

.dns-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 26px 4px;
  font-size: 12px;
  color: var(--text-3);
}
.dns-loading .spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 1.6px solid color-mix(in srgb, var(--accent) 26%, transparent);
  border-top-color: var(--accent);
  animation: cert-spin 0.8s linear infinite;
}
@keyframes cert-spin {
  to {
    transform: rotate(360deg);
  }
}
.dns-loading :deep(svg) {
  width: 14px;
  height: 14px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.dns-label em {
  font-style: normal;
  font-weight: 400;
  font-size: 10px;
  color: var(--text-4);
  margin-left: 6px;
}
.dns-rec.ok {
  border-color: color-mix(in srgb, var(--ok) 30%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, transparent);
}
.dns-rec-t .chip {
  margin-left: auto;
  flex: 0 0 auto;
  height: 18px;
  font-size: 9px;
  padding: 0 5px;
}
.dns-val em {
  flex: 0 0 auto;
  font-style: normal;
  font-size: 9px;
  letter-spacing: 0.04em;
  color: var(--text-4);
  width: 42px;
}
.dns-val.now {
  margin-top: 5px;
  background: color-mix(in srgb, var(--text) 3%, var(--surface));
}
.dns-val.now.bad code {
  color: var(--danger);
}
.dns-rec.ok .dns-val.now code {
  color: var(--ok);
}
.bl-skip {
  margin: 8px 0 2px;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 132px;
  overflow: auto;
  text-align: left;
  width: 100%;
  max-width: 420px;
}
.bl-skip li {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 5px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--danger) 6%, transparent);
  font-size: 10.5px;
  color: var(--text-3);
}
.bl-skip code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.warn-link {
  color: var(--warn) !important;
}

@media (max-width: 900px) {
  .sel-col,
  .bulkbar {
    display: none;
  }
}
@media (max-width: 600px) {
  .bl-row {
    grid-template-columns: 17px minmax(0, 1fr) 68px;
    row-gap: 3px;
  }
  .bl-why {
    grid-column: 2 / -1;
    font-size: 9.5px;
  }
}
</style>
