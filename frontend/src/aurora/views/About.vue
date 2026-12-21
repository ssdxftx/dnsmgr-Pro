<template>
  <section class="view is-active" data-view="about">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / About</div>
        <h1>关于</h1>
        <p>
          这一页只展示后端真实返回的信息：版本、运行环境与更新检查结果。
          前端版本与构建时间来自构建期注入，没有数据来源的区块一律不展示。
        </p>
      </div>
      <div class="page-actions">
        <AButton :disabled="firstLoading || loadFailed" @click="exportDiag"><DownloadOutline />导出诊断包</AButton>
        <AButton :disabled="firstLoading || loadFailed" @click="copyVersion"><CopyOutline />复制版本信息</AButton>
        <AButton
          variant="primary"
          :loading="checkingUpdate"
          :disabled="checkingUpdate || !isAdmin || firstLoading || loadFailed"
          :title="isAdmin ? (firstLoading ? '正在读取后端信息' : '') : '仅管理员可检查更新'"
          @click="checkUpdate"
        >
          <RefreshOutline :class="{ spin: checkingUpdate }" />{{ checkingUpdate ? '检查中…' : '检查更新' }}
        </AButton>
      </div>
    </div>

    <template v-if="firstLoading">
      <div class="kpi-row" aria-busy="true" aria-label="正在加载关于信息">
        <div v-for="n in 4" :key="n" class="kpi">
          <div class="l"><span class="sk-b ab-m-kl" /></div>
          <div class="v tnum"><span class="sk-b ab-m-kv" /></div>
          <div class="d"><span class="sk-b ab-m-kd" /></div>
        </div>
      </div>
      <div class="ab-grid" aria-busy="true" aria-label="正在加载关于信息">
        <div class="ab-main">
          <div class="card ab-hero ab-hero--mirror">
            <span class="sk-b ab-m-prod" />
            <div class="ab-verline">
              <span class="sk-b ab-m-ver" />
              <span class="sk-b ab-m-chip" />
              <span class="sk-b ab-m-chip sm" />
            </div>
            <span class="sk-b ab-m-desc" />
            <span class="sk-b ab-m-desc short" />
            <div class="ab-facts">
              <div v-for="n in 4" :key="n">
                <span class="sk-b ab-m-fl" />
                <b class="sk-b ab-m-fv" />
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3>更新检查</h3><span class="sub">正在读取检查结果</span></div>
            <div class="ab-upd ab-upd--mirror">
              <div class="ab-flow">
                <div class="ab-flow-v"><span class="sk-b ab-m-fl" /><b class="sk-b ab-m-fv" /></div>
                <span class="sk-b ab-m-arrow" />
                <div class="ab-flow-v"><span class="sk-b ab-m-fl" /><b class="sk-b ab-m-fv" /></div>
              </div>
              <span class="sk-b ab-m-line" />
              <span class="sk-b ab-m-line short" />
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3>诊断信息</h3><span class="sub">正在读取运行环境</span></div>
            <div class="ab-pre ab-pre--mirror">
              <span v-for="n in 5" :key="n" class="sk-b ab-m-pre" :class="{ short: n > 3 }" />
            </div>
          </div>
        </div>
        <aside class="ab-side">
          <div class="card">
            <div class="card-head"><h3>运行环境</h3></div>
            <div class="ab-kv ab-kv--mirror">
              <div v-for="n in 6" :key="n"><span class="sk-b ab-m-kvk" /><b class="sk-b ab-m-kvv" /></div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3>资料</h3></div>
            <div class="ab-lk ab-lk--mirror">
              <a v-for="n in 4" :key="n" href="#" @click.prevent><span class="sk-b ab-m-lk" /></a>
            </div>
          </div>
        </aside>
      </div>
    </template>

    <div v-else-if="loadFailed" class="card empty-state ab-loaderr">
      <AlertCircleOutline />
      <b>关于信息加载失败</b>
      <span>没有取到后端返回的版本、运行环境与更新检查结果；请检查服务是否可用后重试。</span>
      <AButton variant="primary" size="sm" style="margin-top: 10px" :loading="loading" :disabled="loading" @click="load()">
        <RefreshOutline />重新加载
      </AButton>
    </div>

    <template v-else>
    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><CubeOutline />当前版本</div>
        <div class="v tnum">{{ about.version ? `v${about.version}` : '—' }}</div>
        <div class="d">{{ about.name || '未取到后端信息' }} · {{ about.license || '—' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />运行时长</div>
        <div class="v tnum">{{ isAdmin ? formatUptime(about.uptime) : '—' }}</div>
        <div class="d">{{ isAdmin ? `${formatBuiltAt(about.startedAt || '')} 启动` : '运行环境仅管理员可见' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><DesktopOutline />前端版本</div>
        <div class="v tnum">v{{ fe.version }}</div>
        <div class="d">{{ vs.label }} · 构建于 {{ formatBuiltAt(fe.builtAt) }}</div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': !!updateInfo && (updateInfo.hasUpdate || !!updateInfo.error) }">
        <div class="l"><ArrowUpCircleOutline />更新检查</div>
        <div class="v tnum">{{ ul.text }}</div>
        <div class="d">{{ updateInfo ? `检查于 ${formatBuiltAt(updateInfo.checkedAt)}` : '点右上角「检查更新」' }}</div>
      </div>
    </div>

    <div class="ab-grid">
      <div class="ab-main">
        <div class="card ab-hero">
          <div class="ab-hero-top">
            <div>
              <div class="ab-prod">{{ about.name || 'dnsmgr Pro' }}</div>
              <div class="ab-verline">
                <span class="ab-ver">{{ about.version ? `v${about.version}` : '—' }}</span>
                <span class="chip neutral">{{ about.license || '—' }}</span>
                <span class="chip" :class="vs.tone"><i v-if="vs.same" class="g" />{{ vs.label }}</span>
              </div>
              <p class="ab-desc">{{ about.description || '—' }}</p>
            </div>
          </div>
          <div class="ab-facts">
            <div>
              <span>后端版本</span>
              <b class="mono">{{ about.version || '—' }}</b>
            </div>
            <div>
              <span>前端版本</span>
              <b class="mono">{{ fe.version }}</b>
            </div>
            <div>
              <span>数据库</span>
              <b>{{ about.db || '—' }}</b>
            </div>
            <div>
              <span>MCP 旧版接口</span>
              <b>{{ about.mcpLegacy ? '已开启' : '未开启' }}</b>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>更新检查</h3>
            <span class="sub">对比仓库 {{ about.updateRepo || '—' }}</span>
            <div class="right"><span class="chip" :class="ul.tone">{{ ul.text }}</span></div>
          </div>
          <div v-if="!updateInfo" class="ab-empty">
            <p>还没有检查过更新。检查会请求 GitHub 标签接口（仅管理员），结果由后端缓存 10 分钟。</p>
          </div>
          <div v-else class="ab-upd">
            <div v-if="updateInfo.error" class="ab-fail">
              <AlertCircleOutline />
              <div>
                <b>检查没有成功</b>
                <span>{{ updateInfo.error }}</span>
              </div>
            </div>
            <template v-else>
              <div class="ab-flow">
                <div class="ab-flow-v">
                  <span>当前</span>
                  <b class="tnum">v{{ updateInfo.current }}</b>
                </div>
                <ChevronForwardOutline class="ab-arrow" />
                <div class="ab-flow-v" :class="{ new: updateInfo.hasUpdate }">
                  <span>{{ updateInfo.hasUpdate ? '可用' : '最新' }}</span>
                  <b class="tnum">{{ updateInfo.latest ? `v${updateInfo.latest}` : '—' }}</b>
                </div>
                <div class="ab-flow-meta">
                  {{ updateInfo.publishedAt ? `发布于 ${String(updateInfo.publishedAt).slice(0, 10)}` : '无发布时间' }}
                  <em>{{ updateInfo.cached ? '缓存结果' : '实时查询' }}</em>
                </div>
              </div>
              <ul v-if="lines.length" class="ab-ul">
                <li v-for="l in lines" :key="l">{{ l }}</li>
              </ul>
              <div class="ab-links-row">
                <a v-if="updateInfo.releaseUrl" class="btn btn-sm" :href="updateInfo.releaseUrl" target="_blank" rel="noreferrer">
                  <OpenOutline />打开发布页
                </a>
                <a v-if="updateInfo.compareUrl" class="btn btn-sm" :href="updateInfo.compareUrl" target="_blank" rel="noreferrer">
                  <OpenOutline />查看差异
                </a>
              </div>
            </template>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>诊断信息</h3>
            <span class="sub">导出或复制给排障同事</span>
            <div class="right">
              <button class="btn btn-sm" @click="copyDiag"><CopyOutline />复制</button>
            </div>
          </div>
          <pre class="ab-pre">{{ diag }}</pre>
        </div>
      </div>

      <aside class="ab-side">
        <div class="card">
          <div class="card-head"><h3>运行环境</h3></div>
          <div v-if="isAdmin" class="ab-kv">
            <div><span>Node</span><b class="mono">{{ about.node || '—' }}</b></div>
            <div><span>平台</span><b class="mono">{{ about.platform || '—' }}</b></div>
            <div><span>运行时长</span><b>{{ formatUptime(about.uptime) }}</b></div>
            <div><span>启动于</span><b class="mono">{{ formatBuiltAt(about.startedAt || '') }}</b></div>
            <div><span>数据库</span><b>{{ about.db || '—' }}</b></div>
            <div><span>MCP 旧版接口</span><b>{{ about.mcpLegacy ? '已开启' : '未开启' }}</b></div>
          </div>
          <div v-else class="ab-empty">
            <p>Node 版本、平台与启动时间属于部署信息，仅管理员可见。</p>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>资料</h3></div>
          <div class="ab-lk">
            <a :href="about.repo || repoBase" target="_blank" rel="noreferrer">
              <LogoGithub /><span>源码仓库</span><OpenOutline />
            </a>
            <a :href="`${repoBase}/releases`" target="_blank" rel="noreferrer">
              <DocumentTextOutline /><span>发布记录</span><OpenOutline />
            </a>
            <a :href="`${repoBase}/issues`" target="_blank" rel="noreferrer">
              <AlertCircleOutline /><span>问题反馈</span><OpenOutline />
            </a>
            <a :href="`${repoBase}#readme`" target="_blank" rel="noreferrer">
              <BookOutline /><span>部署文档</span><OpenOutline />
            </a>
          </div>
        </div>
      </aside>
    </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  AlertCircleOutline,
  ArrowUpCircleOutline,
  BookOutline,
  ChevronForwardOutline,
  CopyOutline,
  CubeOutline,
  DesktopOutline,
  DocumentTextOutline,
  DownloadOutline,
  LogoGithub,
  OpenOutline,
  RefreshOutline,
  TimeOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  EMPTY_ABOUT,
  buildDiagnostics,
  formatBuiltAt,
  formatUptime,
  releaseLines,
  updateLabel,
  versionState,
  type AboutData,
  type UpdateInfo,
} from '../about';

const about = ref<AboutData>({ ...EMPTY_ABOUT });
const updateInfo = ref<UpdateInfo | null>(null);
const checkingUpdate = ref(false);
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const fe = { version: __APP_VERSION__, builtAt: __BUILD_TIME__ };

// 后端只对管理员返回 node / platform / uptime；据此判断能否检查更新
const isAdmin = computed(() => typeof about.value.uptime === 'number' || !!about.value.node);
const vs = computed(() => versionState(about.value.version, fe.version));
const ul = computed(() => updateLabel(updateInfo.value));
const lines = computed(() => releaseLines(updateInfo.value?.notes));
const diag = computed(() => buildDiagnostics(about.value, fe, updateInfo.value));
const repoBase = computed(() =>
  (about.value.repo || 'https://github.com/ssdxftx/dnsmgr-Pro').replace(/\/+$/, ''),
);

function toast(t: string) {
  appToast(t);
}

function writeClipboard(text: string, okMsg: string) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => toast(okMsg))
      .catch(() => appToast.warn('浏览器不允许写入剪贴板，请手动选中'));
    return;
  }
  appToast.warn('浏览器不支持剪贴板，请手动选中');
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/about', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const d = res?.data ?? res;
    about.value = { ...EMPTY_ABOUT, ...d };
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新关于信息失败：${e?.message || '请稍后重试'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

async function checkUpdate() {
  if (checkingUpdate.value) return;
  if (!isAdmin.value) {
    toast('仅管理员可检查更新');
    return;
  }
  checkingUpdate.value = true;
  try {
    const res = await api<any>('POST', '/about/check-update', { force: 1 }, { cache: false });
    if (res?.code !== 0) {
      appToast.error(res?.msg || '检查更新失败');
      return;
    }
    updateInfo.value = res.data as UpdateInfo;
    const label = updateLabel(updateInfo.value);
    if (updateInfo.value?.error) appToast.warn(`检查更新失败：${updateInfo.value.error}`);
    else appToast.ok(label.text);
  } catch (e: any) {
    appToast.error(e?.message || '检查更新请求失败');
  } finally {
    checkingUpdate.value = false;
  }
}

function copyVersion() {
  const text = [
    `${about.value.name || 'dnsmgr Pro'} v${about.value.version || '—'} (${about.value.license || '—'})`,
    `前端 v${fe.version} · 构建于 ${formatBuiltAt(fe.builtAt)}`,
    `数据库 ${about.value.db || '—'} · Node ${about.value.node || '仅管理员可见'}`,
    `仓库 ${about.value.repo || '—'}`,
    updateInfo.value ? `更新 ${updateLabel(updateInfo.value).text}（${updateInfo.value.checkedAt}）` : '更新 尚未检查',
  ].join('\n');
  writeClipboard(text, '版本信息已复制');
}

function copyDiag() {
  writeClipboard(diag.value, '诊断信息已复制');
}

function exportDiag() {
  const blob = new Blob([diag.value], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  a.href = url;
  a.download = `dnsmgr-diag-${about.value.version || 'unknown'}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  toast('诊断包已导出');
}

onMounted(() => load());
</script>

<style scoped>
.ab-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 326px;
  gap: 16px;
  align-items: start;
}
.ab-main,
.ab-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.ab-hero {
  padding: 18px 20px 16px;
  background:
    radial-gradient(38rem 12rem at 0% -30%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 60%),
    var(--surface);
  border-color: color-mix(in srgb, var(--accent) 18%, var(--line));
}
.ab-prod {
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  font-family: var(--font-mono);
  color: var(--text-3);
}
.ab-verline {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 4px;
}
.ab-ver {
  font-family: var(--font-display);
  font-size: 30px;
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.1;
}
.ab-desc {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.6;
}
.ab-facts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
}
.ab-facts > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-left: 10px;
  border-left: 1px solid var(--line);
  min-width: 0;
}
.ab-facts > div:first-child {
  border-left: 0;
  padding-left: 0;
}
.ab-facts span {
  font-size: 10px;
  color: var(--text-4);
}
.ab-facts b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ab-empty {
  padding: 16px 18px;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.6;
}
.ab-empty p {
  margin: 0;
}
.ab-upd {
  padding: 14px 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ab-flow {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.ab-flow-v {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ab-flow-v span {
  font-size: 10px;
  color: var(--text-4);
}
.ab-flow-v b {
  font-family: var(--font-mono);
  font-size: 18px;
  color: var(--text-2);
}
.ab-flow-v.new b {
  color: var(--accent);
}
.ab-arrow {
  width: 16px;
  height: 16px;
  color: var(--text-4);
}
.ab-flow-meta {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-3);
  display: flex;
  gap: 8px;
  align-items: center;
}
.ab-flow-meta em {
  font-style: normal;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.ab-ul {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.55;
}
.ab-links-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.ab-fail {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--warn) 30%, var(--line));
  background: color-mix(in srgb, var(--warn) 6%, transparent);
  font-size: 12px;
}
.ab-fail svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  color: var(--warn);
}
.ab-fail div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ab-fail span {
  color: var(--text-3);
  word-break: break-word;
}
.ab-pre {
  margin: 0;
  padding: 14px 18px 16px;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 320px;
  overflow: auto;
}
.ab-kv {
  padding: 6px 16px 12px;
  display: flex;
  flex-direction: column;
}
.ab-kv > div {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
}
.ab-kv > div:last-child {
  border-bottom: 0;
}
.ab-kv span {
  color: var(--text-3);
  flex: 0 0 auto;
}
.ab-kv b {
  font-weight: 500;
  color: var(--text-2);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ab-lk {
  padding: 6px 10px 10px;
  display: flex;
  flex-direction: column;
}
.ab-lk a {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 8px;
  border-radius: 8px;
  font-size: 12px;
  color: var(--text-2);
  text-decoration: none;
}
.ab-lk a:hover {
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.ab-lk a svg {
  width: 15px;
  height: 15px;
  color: var(--text-3);
}
.ab-lk a span {
  flex: 1;
}
.spin {
  animation: ab-spin 0.9s linear infinite;
}

/* 首次加载镜像骨架：与真实 KPI / 主栏三卡 / 侧栏两卡同结构 */
.ab-m-kl, .ab-m-kv, .ab-m-kd, .ab-m-prod, .ab-m-ver, .ab-m-chip,
.ab-m-desc, .ab-m-fl, .ab-m-fv, .ab-m-arrow, .ab-m-line, .ab-m-pre,
.ab-m-kvk, .ab-m-kvv, .ab-m-lk {
  display: block;
}
.ab-m-kl { width: 64px; height: 9px; }
.ab-m-kv { width: 92px; height: 24px; margin-top: 4px; }
.ab-m-kd { width: 72%; height: 9px; margin-top: 6px; }
.ab-m-prod { width: 96px; height: 10px; }
.ab-verline { min-height: 34px; }
.ab-m-ver { width: 108px; height: 28px; border-radius: 7px; }
.ab-m-chip { width: 64px; height: 18px; border-radius: 999px; }
.ab-m-chip.sm { width: 82px; }
.ab-m-desc { width: 88%; height: 10px; margin-top: 12px; }
.ab-m-desc.short { width: 56%; margin-top: 6px; }
.ab-facts > div { min-height: 30px; }
.ab-m-fl { width: 46px; height: 8px; }
.ab-m-fv { width: 74%; height: 11px; margin-top: 5px; }
.ab-m-arrow { width: 16px; height: 10px; border-radius: 4px; }
.ab-m-line { width: 100%; height: 11px; }
.ab-m-line.short { width: 62%; }
.ab-m-pre { width: 100%; height: 10px; margin-bottom: 7px; }
.ab-m-pre.short { width: 68%; }
.ab-m-kvk { width: 54px; height: 10px; }
.ab-m-kvv { width: 72px; height: 10px; }
.ab-m-lk { width: 62%; height: 11px; }
.ab-loaderr { padding: 44px 20px; }
.ab-loaderr > svg { width: 26px; height: 26px; stroke: var(--text-3); fill: none; stroke-width: 1.6; }
@keyframes ab-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (max-width: 1080px) {
  .ab-grid {
    grid-template-columns: 1fr;
  }
  .ab-facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
