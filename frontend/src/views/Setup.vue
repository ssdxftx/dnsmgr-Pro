<template>
  <AuthLayout max-width="520px" :announcements="false">
    <div class="auth2-head">
      <h2>{{ t('setup.title') }}</h2>
      <p>{{ t('setup.subtitle') }}</p>
    </div>

    <div v-if="detected" class="anote info">{{ t('setup.dbDetected') }}</div>
    <div v-else-if="checked" class="anote ok">{{ t('setup.dbConnected') }}</div>
    <div v-if="statusError" class="anote danger">
      <div>{{ t('common.loadFailedHint') }}</div>
      <AButton size="sm" class="auth-retry" :loading="probeBusy" :disabled="probeBusy" @click="probeStatus">{{ t('common.retry') }}</AButton>
    </div>

    <div class="afield">
      <label>{{ t('setup.dbType') }}</label>
      <div class="aseg">
        <button type="button" :class="{ on: form.db_type === 'sqlite' }" :disabled="!sqliteAvailable" @click="pickDb('sqlite')">
          {{ t('setup.dbTypeSqlite') }}
        </button>
        <button type="button" :class="{ on: form.db_type === 'mysql' }" @click="pickDb('mysql')">{{ t('setup.dbTypeMysql') }}</button>
      </div>
      <div class="ahint">{{ dbTypeHint }}</div>
    </div>

    <div v-if="form.db_type === 'sqlite'" class="anote warn">{{ t('setup.sqliteWarning') }}</div>
    <div v-if="form.db_type === 'sqlite'" class="afield">
      <label>{{ t('setup.sqliteFile') }}</label>
      <input class="ainput mono" :value="sqlitePath" readonly />
    </div>

    <template v-if="form.db_type === 'mysql'">
      <div class="afield">
        <label for="su-host">{{ t('setup.dbHost') }}</label>
        <input id="su-host" v-model="form.db_host" class="ainput" :placeholder="t('setup.dbHostPlaceholder')" spellcheck="false" />
      </div>
      <div class="afield">
        <label for="su-port">{{ t('setup.dbPort') }}</label>
        <input id="su-port" v-model.number="form.db_port" class="ainput mono" type="number" min="1" max="65535" />
      </div>
      <div class="afield">
        <label for="su-user">{{ t('setup.dbUser') }}</label>
        <input id="su-user" v-model="form.db_user" class="ainput" :placeholder="t('setup.dbUserPlaceholder')" autocomplete="off" spellcheck="false" />
      </div>
      <div class="afield">
        <label for="su-pass">{{ t('setup.dbPassword') }}</label>
        <input id="su-pass" v-model="form.db_password" class="ainput" type="password" :placeholder="t('setup.dbPasswordPlaceholder')" autocomplete="new-password" />
      </div>
      <div class="afield">
        <label for="su-name">{{ t('setup.dbName') }}</label>
        <input id="su-name" v-model="form.db_name" class="ainput mono" :placeholder="t('setup.dbNamePlaceholder')" spellcheck="false" />
      </div>
    </template>

    <div class="afield">
      <label for="su-prefix">{{ t('setup.dbPrefix') }}</label>
      <input id="su-prefix" v-model="form.db_prefix" class="ainput mono" :placeholder="t('setup.dbPrefixPlaceholder')" spellcheck="false" />
    </div>
    <div class="afield">
      <label for="su-token">{{ t('setup.setupToken') }}</label>
      <input id="su-token" v-model="form.setup_token" class="ainput" type="password" :placeholder="t('setup.setupTokenPlaceholder')" autocomplete="off" />
    </div>

    <div class="asec">{{ t('setup.adminSection') }}</div>

    <div class="afield">
      <label for="su-admin">{{ t('setup.adminUsername') }}</label>
      <input id="su-admin" v-model="form.admin_username" class="ainput" :placeholder="t('setup.freshOnly')" autocomplete="off" spellcheck="false" />
    </div>
    <div class="afield">
      <label for="su-admin-pass">{{ t('setup.adminPassword') }}</label>
      <input id="su-admin-pass" v-model="form.admin_password" class="ainput" type="password" :placeholder="t('setup.freshOnly')" autocomplete="new-password" />
    </div>

    <div v-if="formError" id="su-err" class="anote danger auth-err" role="alert">{{ formError }}</div>
    <div class="asetup-actions">
      <AButton :loading="checkBusy" :disabled="checkBusy || installBusy" @click="onCheck">{{ t('setup.testConnection') }}</AButton>
      <AButton variant="primary" :loading="installBusy" :disabled="installBusy || checkBusy" @click="onInstall">{{ t('setup.installNow') }}</AButton>
    </div>

    <!-- 安装成功后才会出现：把旧站备份导进来 -->
    <div v-if="showImport" class="asetup-import">
      <h3>{{ t('setup.importTitle') }}</h3>
      <p>{{ t('setup.importHint') }}</p>
      <label class="afile">
        <input ref="fileEl" type="file" accept=".dnsmgrbk" @change="onFile" />
        <CloudUploadOutline />
        <span>{{ importFile?.name || t('setup.importFile') }}</span>
      </label>
      <div class="afield">
        <label for="su-ikey">{{ t('setup.importKey') }}</label>
        <input id="su-ikey" v-model="importKey" class="ainput" type="password" :placeholder="t('setup.importKey')" autocomplete="off" />
      </div>
      <div class="afield">
        <label for="su-ipass">{{ t('setup.importPassphrase') }}</label>
        <input id="su-ipass" v-model="importPass" class="ainput" type="password" :placeholder="t('setup.importPassphrase')" autocomplete="off" />
      </div>
      <div v-if="importError" id="su-ierr" class="anote danger auth-err" role="alert">{{ importError }}</div>
      <div class="asetup-actions">
        <AButton variant="primary" :loading="importBusy" :disabled="importBusy || skipBusy || !importFile" @click="doImport">{{ t('setup.importNow') }}</AButton>
        <AButton variant="ghost" :loading="skipBusy" :disabled="skipBusy || importBusy" @click="skipImport">{{ t('setup.skip') }}</AButton>
      </div>
    </div>
  </AuthLayout>
</template>

<script setup lang="ts">
import { toast } from '../aurora/toast';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { CloudUploadOutline } from '@vicons/ionicons5';
import { api } from '../api';
import { markSetupInstalled } from '../router';
import AuthLayout from '../aurora/AuthLayout.vue';
import AButton from '../aurora/components/AButton.vue';

const { t } = useI18n();
const router = useRouter();
const checkBusy = ref(false);
const installBusy = ref(false);
const importBusy = ref(false);
const skipBusy = ref(false);
const probeBusy = ref(false);
const formError = ref('');
const importError = ref('');
const showImport = ref(false);
const installToken = ref('');
const importFile = ref<File | null>(null);
const importPass = ref('');
const importKey = ref('');
const fileEl = ref<HTMLInputElement | null>(null);
const checked = ref(false);
const detected = ref(false);
const statusError = ref(false);
const sqliteAvailable = ref(false);
const sqlitePath = ref('');
const dataDir = ref('');
const sqliteReason = ref('');
const form = reactive({
  db_type: 'mysql' as 'mysql' | 'sqlite',
  db_host: '127.0.0.1',
  db_port: 3306,
  db_user: '',
  db_password: '',
  db_name: 'dnsmgr',
  db_prefix: 'dnsmgr_',
  db_file: '',
  setup_token: '',
  admin_username: 'admin',
  admin_password: '',
});

const dbTypeHint = computed(() => {
  if (sqliteAvailable.value) return t('setup.sqliteAvailableHint', { dir: dataDir.value });
  return t('setup.sqliteUnavailableHint', { reason: sqliteReason.value || t('setup.sqliteChecking') });
});

/** 分段按钮：只有真的换了类型才清掉上一次的检测结果 */
function pickDb(v: 'mysql' | 'sqlite') {
  if (form.db_type === v) return;
  form.db_type = v;
  checked.value = false;
  detected.value = false;
}

function validateConnection(msgKey: 'setup.dbInfoRequired' | 'setup.dbConnRequired'): boolean {
  if (form.db_type === 'sqlite') return true;
  if (!form.db_host || !form.db_user || !form.db_name) {
    formError.value = t(msgKey);
    return false;
  }
  return true;
}

async function onCheck() {
  if (checkBusy.value || installBusy.value) return;
  formError.value = '';
  if (!validateConnection('setup.dbInfoRequired')) return;
  checkBusy.value = true;
  try {
    const res = await api<any>('POST', '/setup/check', form);
    if (res.code === 0) {
      checked.value = true;
      detected.value = !!res.data.initialized;
      formError.value = '';
      toast.ok(t('setup.dbOk'));
    } else {
      checked.value = false;
      detected.value = false;
      formError.value = res?.msg || '数据库连接测试失败，请检查连接信息';
    }
  } catch (e: any) {
    formError.value = e?.message || t('setup.networkError');
  } finally {
    checkBusy.value = false;
  }
}

async function onInstall() {
  if (installBusy.value || checkBusy.value) return;
  formError.value = '';
  if (!validateConnection('setup.dbConnRequired')) return;
  if (!detected.value && (!form.admin_username || !form.admin_password)) {
    formError.value = t('setup.adminRequired');
    return;
  }
  installBusy.value = true;
  try {
    const res = await api<any>('POST', '/setup/install', form);
    if (res.code === 0) {
      const token = res?.data?.install_token;
      if (token) {
        installToken.value = token;
        showImport.value = true;
        importError.value = '';
        toast.ok(t('setup.installedReady'));
      } else {
        toast.ok(t('setup.installed'));
        await waitRestart();
      }
    } else {
      formError.value = res?.msg || '安装失败，请稍后重试';
    }
  } catch (e: any) {
    formError.value = e?.message || t('setup.networkError');
  } finally {
    installBusy.value = false;
  }
}

function onFile(e: Event) {
  importFile.value = (e.target as HTMLInputElement).files?.[0] || null;
}

async function doImport() {
  if (!importFile.value || importBusy.value || skipBusy.value) return;
  importError.value = '';
  importBusy.value = true;
  try {
    const fd = new FormData();
    // 字段必须在文件之前追加：multipart 字段只有在文件流被消费后才可读
    if (importKey.value) fd.append('backup_key', importKey.value);
    if (importPass.value) fd.append('passphrase', importPass.value);
    fd.append('file', importFile.value);
    // 安装令牌走请求头，服务端可在落盘前完成校验
    const res = await fetch('/api/setup/import', {
      method: 'POST',
      headers: { 'x-install-token': installToken.value },
      body: fd,
    });
    const json = await res.json();
    if (json.code !== 0) {
      importError.value = json.msg || t('setup.importFailed');
      return;
    }
    toast.ok(t('setup.importDone'));
    await waitRestart();
  } catch (e: any) {
    importError.value = e?.message || t('setup.importFailed');
  } finally {
    importBusy.value = false;
  }
}

async function skipImport() {
  if (skipBusy.value || importBusy.value) return;
  importError.value = '';
  skipBusy.value = true;
  try {
    const res = await fetch('/api/setup/skip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ install_token: installToken.value }),
    });
    const json = await res.json().catch(() => ({}));
    if (json.code !== 0) {
      importError.value = json.msg || t('setup.importFailed');
      return;
    }
    await waitRestart();
  } catch (e: any) {
    importError.value = e?.message || t('setup.networkError');
  } finally {
    skipBusy.value = false;
  }
}

let waitStopped = false;
let waitTimer: ReturnType<typeof setTimeout> | null = null;

function waitSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    waitTimer = setTimeout(() => {
      waitTimer = null;
      resolve();
    }, ms);
  });
}

async function waitRestart() {
  waitStopped = false;
  // 服务端会先退出再被编排拉起，先等待退出，避免读到重启前的状态
  await waitSleep(2500);
  if (waitStopped) return;
  for (let i = 0; i < 60; i++) {
    await waitSleep(2000);
    if (waitStopped) return;
    try {
      const res = await fetch('/api/setup/status');
      const json = await res.json();
      if (json?.data?.installed) {
        if (waitStopped) return;
        markSetupInstalled();
        toast.ok(t('setup.installDone'));
        router.push('/login');
        return;
      }
    } catch {
      // 进程重启中，继续等待
    }
  }
  if (!waitStopped) toast.warn(t('setup.stillStarting'));
}

async function probeStatus() {
  if (probeBusy.value) return;
  probeBusy.value = true;
  try {
    const res = await api<any>('GET', '/setup/status');
    if (res.code === 0 && res.data?.installed) {
      statusError.value = false;
      router.replace('/login');
      return;
    }
    const data = res.data || {};
    sqliteAvailable.value = !!data.sqlite_available;
    sqlitePath.value = String(data.sqlite_path || '');
    dataDir.value = String(data.data_dir || '');
    sqliteReason.value = String(data.sqlite_reason || '');
    form.db_type = data.default_db_type === 'sqlite' && sqliteAvailable.value ? 'sqlite' : 'mysql';
    statusError.value = false;
  } catch {
    /* 重试期间保留错误条：按钮在原地转圈，成功后整条消失 */
    statusError.value = true;
    sqliteReason.value = t('setup.networkError');
  } finally {
    probeBusy.value = false;
  }
}

onMounted(probeStatus);
onBeforeUnmount(() => {
  waitStopped = true;
  if (waitTimer) {
    clearTimeout(waitTimer);
    waitTimer = null;
  }
});
</script>

<style scoped>
.ahint {
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-4);
  word-break: break-all;
}
.asetup-actions {
  display: flex;
  gap: 8px;
  margin-top: 20px;
}
.asetup-actions .btn {
  flex: 1;
  height: 42px;
  border-radius: 10px;
  font-size: 13.5px;
}
.asetup-import {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
}
.asetup-import h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
}
.asetup-import p {
  margin: 6px 0 12px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-3);
}
</style>
