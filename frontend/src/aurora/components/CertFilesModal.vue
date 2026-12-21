<template>
  <AppModal
    title="证书文件"
    :subtitle="order?.domains?.[0] ? `${order.domains[0]}${order.domains.length > 1 ? ` 等 ${order.domains.length} 个域名` : ''}` : `#${order?.id}`"
    :icon="KeyOutline"
    :busy="busy"
    @close="close"
  >
    <template v-if="!info">
      <p class="cf-lead">证书链与私钥属于敏感凭据。验证当前账号的登录密码后，可在本次会话中下载。</p>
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
          <button class="btn btn-sm" :disabled="!f.ready" @click="f.download()">{{ f.ready ? '下载' : '不可用' }}</button>
        </div>
      </div>

      <div v-if="info.pfx_pass" class="cf-pass">
        <span>PFX 口令</span>
        <code>{{ info.pfx_pass }}</code>
        <button class="copy" style="margin-left: auto" title="复制口令" @click="copyPass"><CopyOutline /></button>
      </div>

      <div style="margin-top: 12px">
        <div class="info-row"><span class="k">签发时间</span><span class="v mono">{{ info.issuetime || '—' }}</span></div>
        <div class="info-row"><span class="k">到期时间</span><span class="v mono">{{ info.expiretime || '—' }}</span></div>
      </div>
      <p v-if="!info.pfx" class="cf-hint">PFX 未生成：容器缺少 openssl，或证书尚未签发。证书链与私钥不受影响。</p>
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

const props = defineProps<{ order: any }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const pwd = ref('');
const show = ref(false);
const focused = ref(false);
const busy = ref(false);
const error = ref('');
const info = ref<any>(null);
const pwdInput = ref<HTMLInputElement | null>(null);

const files = computed(() => [
  { name: 'fullchain.crt', desc: '证书链（PEM），Nginx / Apache 使用', ready: !!info.value?.crt, download: downloadCert },
  { name: 'private.key', desc: '私钥（PEM），请与证书一并保管', ready: !!info.value?.key, download: downloadKey },
  { name: 'cert.pfx', desc: 'PKCS#12 打包，适合 IIS / Windows', ready: !!info.value?.pfx, download: downloadPfx },
]);

function close() {
  info.value = null;
  pwd.value = '';
  error.value = '';
  emit('close');
}

function lock() {
  info.value = null;
  pwd.value = '';
  nextTick(() => pwdInput.value?.focus());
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
    info.value = res.data;
    pwd.value = '';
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
  a.click();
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

function downloadPfx() {
  if (!info.value?.pfx) return toast.warn('服务端未生成 PFX');
  const bytes = Uint8Array.from(atob(info.value.pfx), (c) => c.charCodeAt(0));
  downloadBlob('cert.pfx', new Blob([bytes], { type: 'application/x-pkcs12' }));
}

async function copyPass() {
  try {
    await navigator.clipboard.writeText(String(info.value?.pfx_pass || ''));
    toast.ok('口令已复制');
  } catch {
    toast.warn('浏览器未授权剪贴板');
  }
}

onMounted(() => nextTick(() => pwdInput.value?.focus()));
</script>
