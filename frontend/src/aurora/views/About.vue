<template>
  <section class="view is-active" data-view="about">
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
        <button class="btn" @click="exportDiag"><DownloadOutline />导出诊断包</button>
        <button class="btn" @click="copyVersion"><CopyOutline />复制版本信息</button>
        <button
          class="btn btn-primary"
          :disabled="checkingUpdate || !isAdmin"
          :title="isAdmin ? '' : '仅管理员可检查更新'"
          @click="checkUpdate"
        >
          <RefreshOutline :class="{ spin: checkingUpdate }" />{{ checkingUpdate ? '检查中…' : '检查更新' }}
        </button>
      </div>
    </div>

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

    <div class="ab-toast" :class="{ show: !!toastText }">{{ toastText }}</div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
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

const toastText = ref('');
let toastTimer: number | undefined;
function toast(t: string) {
  toastText.value = t;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastText.value = ''), 2600);
}

function writeClipboard(text: string, okMsg: string) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => toast(okMsg))
      .catch(() => toast('浏览器不允许写入剪贴板，请手动选中'));
    return;
  }
  toast('浏览器不支持剪贴板，请手动选中');
}

async function load() {
  try {
    const res = await api<any>('GET', '/about', { cache: false });
    if (res?.code !== 0) return;
    const d = res.data ?? res;
    about.value = { ...EMPTY_ABOUT, ...d };
  } catch {
    toast('加载失败，检查后端是否可用');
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
      toast(res?.msg || '检查更新失败');
      return;
    }
    updateInfo.value = res.data as UpdateInfo;
    const label = updateLabel(updateInfo.value);
    toast(updateInfo.value?.error ? `检查失败：${updateInfo.value.error}` : label.text);
  } catch (e: any) {
    toast(e?.message || '检查更新请求失败');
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

onMounted(load);
onBeforeUnmount(() => window.clearTimeout(toastTimer));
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
.ab-toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translate(-50%, 16px);
  padding: 8px 16px;
  border-radius: 999px;
  background: var(--text);
  color: var(--surface);
  font-size: 12px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.18s, transform 0.18s;
  z-index: 50;
}
.ab-toast.show {
  opacity: 1;
  transform: translate(-50%, 0);
}
.spin {
  animation: ab-spin 0.9s linear infinite;
}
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
