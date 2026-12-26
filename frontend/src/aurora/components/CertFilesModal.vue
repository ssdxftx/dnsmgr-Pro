<template>
  <AppModal
    title="证书文件"
    :subtitle="order?.domains?.[0] ? `${order.domains[0]}${order.domains.length > 1 ? ` 等 ${order.domains.length} 个域名` : ''}` : `#${order?.id}`"
    :icon="KeyOutline"
    size="lg"
    :busy="busy"
    @close="close"
  >
    <template v-if="!info">
      <p class="cf-lead">证书链与私钥属于敏感凭据。验证当前账号的登录密码后，可在本次会话中在线预览、复制或下载。</p>
      <div class="field">
        <label>登录密码</label>
        <div class="control" :class="{ focus: focused }">
          <input
            ref="pwdInput"
            v-model="pwd"
            :type="show ? 'text' : 'password'"
            placeholder="输入当前账号的登录密码"
            autocomplete="current-password"
            @focus="focused = true"
            @blur="focused = false"
            @keyup.enter="verify"
          />
          <button class="eye" type="button" :title="show ? '隐藏' : '显示'" @click="show = !show">
            <EyeOffOutline v-if="show" />
            <EyeOutline v-else />
          </button>
        </div>
        <div v-if="error" class="cf-error">{{ error }}</div>
        <div class="hint">密码只用于本次校验，不会被保存或记录。</div>
      </div>
      <div class="cf-note">
        <LockClosedOutline />
        <span>私钥泄露等同于证书被接管。请避免在公共设备上下载，也不要通过聊天工具转发。</span>
      </div>
    </template>

    <template v-else>
      <div class="cf-head">
        <span class="chip ok"><i class="g" />密码已验证</span>
        <span class="mono dim" style="font-size: 10px">{{ info.domains?.length || 0 }} 个域名 · #{{ order.id }}</span>
        <button class="linkbtn" style="margin-left: auto" @click="lock"><LockClosedOutline />锁定</button>
      </div>

      <div class="cf-files">
        <div v-for="f in files" :key="f.name" class="cf-file">
          <span class="fi"><DocumentTextOutline /></span>
          <div class="tt">
            <b>{{ f.name }}</b>
            <span>{{ f.desc }}</span>
          </div>
          <button class="btn btn-sm" :disabled="!f.ready || f.busy" @click="f.download()">
            {{ f.busy ? '生成中…' : f.ready ? '下载' : '不可用' }}
          </button>
        </div>
      </div>

      <div v-if="pfxPassText" class="cf-pass">
        <span>PFX 口令</span>
        <code>{{ pfxPassText }}</code>
        <button class="copy" style="margin-left: auto" title="复制口令" @click="copyPass"><CopyOutline /></button>
      </div>
      <p v-if="pfxError" class="cf-error">{{ pfxError }}</p>
      <p v-else-if="!info.pfx && !localPfx" class="cf-hint">
        服务端暂未返回 PFX，需要时会在浏览器本地生成（随机口令，仅用于本次下载）。证书链与私钥不受影响。
      </p>

      <div class="cf-view">
        <div class="cf-view__bar">
          <span class="cf-view__label">在线预览</span>
          <div class="seg" role="tablist" aria-label="选择预览内容">
            <button
              type="button"
              role="tab"
              :class="{ on: previewTab === 'crt' }"
              :aria-selected="previewTab === 'crt'"
              @click="previewTab = 'crt'"
            >
              证书链
            </button>
            <button
              type="button"
              role="tab"
              :class="{ on: previewTab === 'key' }"
              :aria-selected="previewTab === 'key'"
              @click="previewTab = 'key'"
            >
              私钥
            </button>
          </div>
          <span class="cf-view__name mono">{{ previewName }}</span>
          <AButton size="sm" @click="copyPreview"><CopyOutline />{{ previewTab === 'crt' ? '复制证书' : '复制私钥' }}</AButton>
        </div>
        <pre class="cf-code" tabindex="0" :aria-label="previewName + ' 内容预览'">{{ previewText }}</pre>
      </div>

      <div style="margin-top: 12px">
        <div class="info-row"><span class="k">签发时间</span><span class="v mono">{{ info.issuetime || '—' }}</span></div>
        <div class="info-row"><span class="k">到期时间</span><span class="v mono">{{ info.expiretime || '—' }}</span></div>
      </div>
    </template>

    <template #foot>
      <span class="left">{{ info ? '文件在浏览器本地生成，不会留存' : '需要验证登录密码' }}</span>
      <AButton @click="close">关闭</AButton>
      <AButton v-if="!info" variant="primary" :loading="busy" :disabled="!pwd" @click="verify">验证并查看</AButton>
      <AButton v-else variant="primary" @click="downloadCert">下载证书链</AButton>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, nextTick, onMounted, ref } from 'vue';
import {
  CopyOutline,
  DocumentTextOutline,
  EyeOffOutline,
  EyeOutline,
  KeyOutline,
  LockClosedOutline,
} from '@vicons/ionicons5';
import AppModal from './AppModal.vue';
import AButton from './AButton.vue';
import { api } from '../../api';
import { buildClientPfx, randomPfxPass } from '../certificates';

const props = defineProps<{ order: any }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const pwd = ref('');
const show = ref(false);
const focused = ref(false);
const busy = ref(false);
const error = ref('');
const info = ref<any>(null);
const pwdInput = ref<HTMLInputElement | null>(null);
const previewTab = ref<'crt' | 'key'>('crt');
const localPfx = ref<string | null>(null);
const localPfxPass = ref('');
const pfxBusy = ref(false);
const pfxError = ref('');
let pfxPromise: Promise<string | null> | null = null;
let pfxRun = 0;

const previewText = computed(() => (previewTab.value === 'crt' ? String(info.value?.crt || '') : String(info.value?.key || '')));
const previewName = computed(() => (previewTab.value === 'crt' ? 'fullchain.crt' : 'private.key'));
const pfxPassText = computed(() => String(info.value?.pfx_pass || localPfxPass.value || ''));

const files = computed(() => {
  const hasCert = !!info.value?.crt;
  const hasKey = !!info.value?.key;
  return [
    { name: 'fullchain.crt', desc: '证书链（PEM），Nginx / Apache 使用', ready: hasCert, busy: false, download: downloadCert },
    { name: 'private.key', desc: '私钥（PEM），请与证书一并保管', ready: hasKey, busy: false, download: downloadKey },
    {
      name: 'cert.pfx',
      desc: 'PKCS#12 打包，适合 IIS / Windows',
      ready: hasCert && hasKey && !pfxBusy.value,
      busy: pfxBusy.value,
      download: downloadPfx,
    },
  ];
});

function resetSecret() {
  pfxRun += 1;
  previewTab.value = 'crt';
  localPfx.value = null;
  localPfxPass.value = '';
  pfxBusy.value = false;
  pfxError.value = '';
  pfxPromise = null;
}

function close() {
  info.value = null;
  pwd.value = '';
  error.value = '';
  resetSecret();
  emit('close');
}

function lock() {
  info.value = null;
  pwd.value = '';
  resetSecret();
  nextTick(() => pwdInput.value?.focus());
}

/** 服务端没有返回 PFX 时，在浏览器本地按需生成（随机口令），避免部分环境无法下载 PFX */
function ensurePfx(): Promise<string | null> {
  if (info.value?.pfx) return Promise.resolve(String(info.value.pfx));
  if (localPfx.value) return Promise.resolve(localPfx.value);
  if (!info.value?.crt || !info.value?.key) return Promise.resolve(null);
  if (pfxPromise) return pfxPromise;
  pfxBusy.value = true;
  pfxError.value = '';
  const crt = String(info.value.crt);
  const key = String(info.value.key);
  const pass = localPfxPass.value || randomPfxPass();
  const run = ++pfxRun;
  const job = (async () => {
    const pfx = await buildClientPfx(crt, key, pass);
    if (!pfx) throw new Error('证书链或私钥格式不支持导出 PFX');
    if (run !== pfxRun) return null;
    localPfxPass.value = pass;
    localPfx.value = pfx;
    return pfx;
  })();
  pfxPromise = job;
  void job
    .catch((e: any) => {
      if (run === pfxRun) pfxError.value = `PFX 本地生成失败：${e?.message || '未知错误'}。证书链与私钥仍可正常下载。`;
      return null;
    })
    .finally(() => {
      if (pfxPromise === job) pfxPromise = null;
      if (run === pfxRun) pfxBusy.value = false;
    });
  return job;
}

async function verify() {
  if (!pwd.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const bytes = new TextEncoder().encode(pwd.value);
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    const res = await api<any>('GET', `/cert/orders/${props.order.id}/info`, undefined, {
      headers: { 'X-Confirm-Password-B64': btoa(bin) },
      cache: false,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '密码校验失败');
    resetSecret();
    info.value = res.data;
    pwd.value = '';
    // 提前在后台生成 PFX，点击下载时直接触发保存，不因等待异步生成被浏览器拦截
    if (info.value?.crt && info.value?.key && !info.value?.pfx) void ensurePfx();
  } catch (e: any) {
    error.value = e?.message || '密码校验失败，请重试';
  } finally {
    busy.value = false;
  }
}

function downloadBlob(filename: string, blob: Blob) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // 立即 revoke 会让部分浏览器（Safari / Firefox）中断下载，延迟释放
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function downloadCert() {
  if (!info.value?.crt) return toast.warn('证书链尚未就绪');
  downloadBlob('fullchain.crt', new Blob([info.value.crt], { type: 'application/x-pem-file' }));
}

function downloadKey() {
  if (!info.value?.key) return toast.warn('私钥尚未就绪');
  downloadBlob('private.key', new Blob([info.value.key], { type: 'application/x-pem-file' }));
}

async function downloadPfx() {
  if (!info.value?.crt || !info.value?.key) return toast.warn('证书尚未签发，无法生成 PFX');
  try {
    const pfx = info.value.pfx ? String(info.value.pfx) : localPfx.value || (await ensurePfx());
    if (!pfx) {
      toast.warn(pfxError.value || 'PFX 生成失败，请稍后重试');
      return;
    }
    const bytes = Uint8Array.from(atob(pfx), (c) => c.charCodeAt(0));
    downloadBlob('cert.pfx', new Blob([bytes], { type: 'application/x-pkcs12' }));
  } catch (e: any) {
    toast.warn(e?.message || '下载 cert.pfx 失败，请重试');
  }
}

async function copyText(text: string, okMessage: string, emptyMessage: string) {
  if (!text) return toast.warn(emptyMessage);
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(text);
    toast.ok(okMessage);
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (!ok) throw new Error('copy failed');
      toast.ok(okMessage);
    } catch {
      toast.warn('浏览器未授权剪贴板，请在预览框中手动选中文本复制');
    }
  }
}

function copyPass() {
  void copyText(pfxPassText.value, '口令已复制', 'PFX 口令尚未生成');
}

function copyPreview() {
  if (previewTab.value === 'crt') {
    void copyText(previewText.value, '证书链已复制', '证书链尚未就绪');
  } else {
    void copyText(previewText.value, '私钥已复制', '私钥尚未就绪');
  }
}

onMounted(() => nextTick(() => pwdInput.value?.focus()));
</script>

<style scoped>
.cf-pass {
  margin: 10px 0 0;
}
.cf-view {
  margin-top: 12px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-2);
  overflow: hidden;
}
.cf-view__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}
.cf-view__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.cf-view__bar .seg {
  padding: 2px;
  border-radius: 8px;
}
.cf-view__bar .seg button {
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 11.5px;
}
.cf-view__bar .btn {
  margin-left: auto;
}
.cf-view__name {
  font-size: 10.5px;
  color: var(--text-3);
}
.cf-code {
  margin: 0;
  padding: 10px 12px;
  max-height: 190px;
  overflow: auto;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.55;
  color: var(--text-2);
  white-space: pre;
  tab-size: 2;
  overscroll-behavior: contain;
}
.cf-code:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  border-radius: 8px;
}
@media (max-width: 760px) {
  .cf-view__name {
    display: none;
  }
  .cf-view__bar .seg button {
    height: 30px;
  }
  .cf-code {
    max-height: 160px;
    font-size: 10.5px;
  }
}
</style>
