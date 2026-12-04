<template>
  <div class="app-stack">
    <PageHeader :title="t('preferences.title')" :subtitle="t('preferences.subtitle')" />
    <n-card :bordered="false" :title="t('preferences.languageTitle')" size="small" style="max-width:720px">
      <n-radio-group :value="locale" @update:value="onChange">
        <n-space>
          <n-radio-button value="zh-CN">{{ t('common.chinese') }}</n-radio-button>
          <n-radio-button value="en-US">{{ t('common.english') }}</n-radio-button>
        </n-space>
      </n-radio-group>
      <p class="pref-hint">{{ t('preferences.languageHint') }}</p>
    </n-card>

    <n-card :bordered="false" :title="t('preferences.passwordTitle')" size="small" style="max-width:720px">
      <p class="pref-hint">{{ t('preferences.passwordCardHint') }}</p>
      <n-form label-placement="top">
        <n-form-item :label="t('preferences.currentPassword')">
          <n-input v-model:value="passwordForm.current" type="password" show-password-on="click" />
        </n-form-item>
        <n-form-item :label="t('preferences.newPassword')">
          <n-input v-model:value="passwordForm.next" type="password" show-password-on="click" />
        </n-form-item>
        <n-form-item :label="t('preferences.confirmPassword')">
          <n-input v-model:value="passwordForm.confirm" type="password" show-password-on="click" />
        </n-form-item>
        <n-form-item v-if="totpRequired" :label="t('login.totp')">
          <n-input v-model:value="passwordForm.code" maxlength="6" :placeholder="t('login.totpPlaceholder')" />
        </n-form-item>
      </n-form>
      <n-button type="primary" :loading="passwordSubmitting" @click="submitPassword">{{ t('preferences.changePassword') }}</n-button>
    </n-card>

    <n-card :bordered="false" :title="t('preferences.apiKeysTitle')" size="small" style="max-width:920px">
      <template #header-extra>
        <n-button v-if="!activeKey" size="small" type="primary" @click="openCreate">{{ t('preferences.createKey') }}</n-button>
      </template>
      <p class="pref-hint">{{ t('preferences.apiKeysHint') }}</p>

      <n-table v-if="activeKey" :single-line="false" size="small">
        <thead>
          <tr>
            <th>{{ t('preferences.keyName') }}</th>
            <th>{{ t('preferences.keyPrefix') }}</th>
            <th>{{ t('preferences.expires') }}</th>
            <th>{{ t('preferences.lastUsed') }}</th>
            <th>{{ t('preferences.status') }}</th>
            <th>{{ t('preferences.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{{ activeKey.name || ('#' + activeKey.id) }}</td>
            <td class="mono">{{ activeKey.key_prefix }}…</td>
            <td>{{ activeKey.expires_at || t('preferences.never') }}</td>
            <td>{{ activeKey.last_used_at || t('preferences.never') }}<span v-if="activeKey.last_used_ip" class="muted"> / {{ activeKey.last_used_ip }}</span></td>
            <td>
              <n-tag size="small" type="success" :bordered="false">{{ t('preferences.active') }}</n-tag>
            </td>
            <td>
              <n-space :size="6">
                <n-button size="tiny" quaternary type="primary" @click="askReauth('rotate', activeKey.id)">{{ t('preferences.rotate') }}</n-button>
                <n-button size="tiny" quaternary type="error" @click="askReauth('revoke', activeKey.id)">{{ t('preferences.revoke') }}</n-button>
              </n-space>
            </td>
          </tr>
        </tbody>
      </n-table>
      <n-empty v-else :description="t('preferences.noKeys')" />
    </n-card>

    <n-modal v-model:show="createShow" preset="card" :title="t('preferences.createKey')" style="max-width:640px">
      <n-form label-placement="top">
        <n-form-item :label="t('preferences.keyName')">
          <n-input v-model:value="createForm.name" :placeholder="t('preferences.keyNamePlaceholder')" maxlength="64" />
        </n-form-item>
        <n-form-item :label="t('preferences.expires')">
          <n-date-picker v-model:value="createForm.expiresAt" type="datetime" clearable style="width:100%" />
        </n-form-item>
        <n-form-item :label="t('preferences.ipAllowlist')">
          <n-input v-model:value="createForm.ipAllowlist" type="textarea" :rows="2" :placeholder="t('preferences.ipPlaceholder')" />
          <p class="pref-hint">{{ t('preferences.ipHint') }}</p>
        </n-form-item>
        <n-form-item :label="t('preferences.password')">
          <n-input v-model:value="createForm.password" type="password" show-password-on="click" :placeholder="t('preferences.passwordHint')" />
        </n-form-item>
        <n-form-item v-if="totpRequired" :label="t('login.totp')">
          <n-input v-model:value="createForm.code" maxlength="6" :placeholder="t('login.totpPlaceholder')" />
        </n-form-item>
      </n-form>
      <template #footer>
        <n-space justify="end">
          <n-button @click="createShow = false">{{ t('preferences.cancel') }}</n-button>
          <n-button type="primary" :loading="submitting" @click="submitCreate">{{ t('preferences.confirm') }}</n-button>
        </n-space>
      </template>
    </n-modal>

    <n-modal v-model:show="secretShow" preset="card" :title="t('preferences.createdTitle')" style="max-width:680px">
      <n-alert type="success" :bordered="false">{{ t('preferences.createdHint') }}</n-alert>
      <n-input :value="createdKey" type="textarea" :rows="3" readonly class="secret-box" />
      <template #footer>
        <n-space justify="end">
          <n-button @click="copyCreated">{{ t('preferences.copy') }}</n-button>
          <n-button type="primary" @click="secretShow = false">{{ t('preferences.close') }}</n-button>
        </n-space>
      </template>
    </n-modal>

    <n-modal v-model:show="reauthShow" preset="card" :title="t('preferences.reauthTitle')" style="max-width:520px">
      <p class="pref-hint">{{ reauthHint }}</p>
      <n-input v-model:value="reauthPassword" type="password" show-password-on="click" :placeholder="t('preferences.passwordHint')" @keyup.enter="submitReauth" />
      <n-input v-if="totpRequired" v-model:value="reauthCode" maxlength="6" class="mt-2" :placeholder="t('login.totpPlaceholder')" />
      <template #footer>
        <n-space justify="end">
          <n-button @click="reauthShow = false">{{ t('preferences.cancel') }}</n-button>
          <n-button type="primary" :loading="submitting" @click="submitReauth">{{ t('preferences.confirm') }}</n-button>
        </n-space>
      </template>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  NAlert, NButton, NCard, NDatePicker, NEmpty, NForm, NFormItem, NInput, NModal,
  NRadioButton, NRadioGroup, NSpace, NTable, NTag, useMessage,
} from 'naive-ui';
import PageHeader from '../components/PageHeader.vue';
import { useLocale } from '../composables/useLocale';
import type { AppLocale } from '../i18n';
import { api } from '../api';
import { useAuthStore } from '../stores/auth';

interface ApiKeyRow {
  id: number;
  name: string;
  key_prefix: string;
  active: number;
  expired: boolean;
  expires_at: string | null;
  last_used_at: string | null;
  last_used_ip: string | null;
}

const { t } = useI18n();
const { locale, setLocale } = useLocale();
const message = useMessage();
const auth = useAuthStore();
const totpRequired = computed(() => Number(auth.user?.totp_open) === 1);

const keys = ref<ApiKeyRow[]>([]);
const activeKey = computed(() => keys.value.find((key) => Number(key.active) === 1 && !key.expired) || null);
const createShow = ref(false);
const secretShow = ref(false);
const reauthShow = ref(false);
const submitting = ref(false);
const createdKey = ref('');
const reauthPassword = ref('');
const reauthCode = ref('');
const pending = reactive<{ action: 'rotate' | 'revoke'; id: number }>({ action: 'revoke', id: 0 });
const passwordSubmitting = ref(false);
const passwordForm = reactive({ current: '', next: '', confirm: '', code: '' });
watch(secretShow, (v) => { if (!v) createdKey.value = ''; });
watch(createShow, (v) => { if (!v) { createForm.password = ''; createForm.code = ''; } });
watch(reauthShow, (v) => { if (!v) { reauthPassword.value = ''; reauthCode.value = ''; } });
const createForm = reactive({
  name: '',
  expiresAt: null as number | null,
  ipAllowlist: '',
  password: '',
  code: '',
});

const reauthHint = computed(() => (pending.action === 'rotate' ? t('preferences.reauthRotate') : t('preferences.reauthRevoke')));


async function submitPassword() {
  if (passwordForm.next.length < 8) return message.warning(t('preferences.passwordTooShort'));
  if (passwordForm.next !== passwordForm.confirm) return message.warning(t('preferences.passwordMismatch'));
  passwordSubmitting.value = true;
  try {
    const res = await fetch('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth.token },
      body: JSON.stringify({
        current_password: passwordForm.current,
        new_password: passwordForm.next,
        current_code: passwordForm.code || undefined,
      }),
    });
    const json = await res.json();
    if (json.code !== 0) return message.error(json.msg || t('preferences.submitFailed'));
    message.success(t('preferences.passwordChanged'));
    auth.logout();
    location.href = '/login';
  } catch (e: any) {
    message.error(e?.message || t('preferences.submitFailed'));
  } finally {
    passwordSubmitting.value = false;
  }
}

async function onChange(value: string) {
  await setLocale(value as AppLocale);
  message.success(t('preferences.languageSaved'));
}

async function load() {
  const res = await api<any>('GET', '/api-keys', undefined, { force: true });
  if (res?.code === 0) keys.value = res.data?.list || [];
}

function openCreate() {
  createForm.name = '';
  createForm.expiresAt = null;
  createForm.ipAllowlist = '';
  createForm.password = '';
  createShow.value = true;
}

function fmtDate(ts: number | null): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

async function getReauthToken(password: string, code = ''): Promise<string> {
  const res = await api<any>('POST', '/auth/reauth', { password, op: 'api-key.write', current_code: code });
  if (res?.code !== 0 || !res.data?.token) throw new Error(res?.msg || t('preferences.reauthFailed'));
  return String(res.data.token);
}

async function submitCreate() {
  if (!createForm.password) {
    message.warning(t('preferences.passwordHint'));
    return;
  }
  if (totpRequired.value && !createForm.code) {
    message.warning(t('login.totpRequired'));
    return;
  }
  submitting.value = true;
  try {
    const token = await getReauthToken(createForm.password, createForm.code);
    const res = await api<any>('POST', '/api-keys', {
      name: createForm.name || 'API Key',
      expires_at: fmtDate(createForm.expiresAt),
      ip_allowlist: createForm.ipAllowlist.split(/[\s,]+/).filter(Boolean),
    }, { headers: { 'X-Reauth-Token': token } });
    if (res?.code !== 0) throw new Error(res?.msg || t('preferences.submitFailed'));
    createdKey.value = String(res.data?.key || '');
    createShow.value = false;
    secretShow.value = true;
    message.success(t('preferences.createSuccess'));
    await load();
  } catch (e: any) {
    message.error(e?.message || t('preferences.submitFailed'));
  } finally {
    submitting.value = false;
  }
}

function askReauth(action: 'rotate' | 'revoke', id = 0) {
  pending.action = action;
  pending.id = id;
  reauthPassword.value = '';
  reauthCode.value = '';
  reauthShow.value = true;
}

async function submitReauth() {
  if (!reauthPassword.value) {
    message.warning(t('preferences.passwordHint'));
    return;
  }
  if (totpRequired.value && !reauthCode.value) {
    message.warning(t('login.totpRequired'));
    return;
  }
  submitting.value = true;
  try {
    const token = await getReauthToken(reauthPassword.value, reauthCode.value);
    if (pending.action === 'rotate') {
      const res = await api<any>('POST', `/api-keys/${pending.id}/rotate`, undefined, { headers: { 'X-Reauth-Token': token } });
      if (res?.code !== 0) throw new Error(res?.msg || t('preferences.submitFailed'));
      createdKey.value = String(res.data?.key || '');
      secretShow.value = true;
      message.success(t('preferences.rotateSuccess'));
    } else {
      const res = await api<any>('DELETE', `/api-keys/${pending.id}`, undefined, { headers: { 'X-Reauth-Token': token } });
      if (res?.code !== 0) throw new Error(res?.msg || t('preferences.submitFailed'));
      message.success(t('preferences.revokeSuccess'));
    }
    reauthShow.value = false;
    await load();
  } catch (e: any) {
    message.error(e?.message || t('preferences.submitFailed'));
  } finally {
    submitting.value = false;
  }
}

async function copyCreated() {
  try {
    await navigator.clipboard.writeText(createdKey.value);
    message.success(t('preferences.copied'));
  } catch {
    message.warning(t('preferences.copyManual'));
  }
}

onMounted(load);
</script>

<style scoped>
.pref-hint {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--app-text-3);
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.muted {
  color: var(--app-text-3);
}
.secret-box {
  margin-top: 12px;
}
.mt-2 {
  margin-top: 8px;
}
</style>
