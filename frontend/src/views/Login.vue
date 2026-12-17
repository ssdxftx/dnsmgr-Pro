<template>
  <AuthLayout>
    <div class="auth2-head">
      <h2>{{ t('login.welcome') }}</h2>
      <p>{{ t('login.subtitle') }}</p>
    </div>

    <div v-if="sso.enabled && !needTotp" class="sso-entry">
      <button class="btn btn-primary btn-block" type="button" :disabled="loadBusy" @click="goSso">
        使用企业账号登录{{ sso.provider ? `（${sso.provider}）` : '' }}
      </button>
      <p v-if="sso.forceSso && !localFallback" class="sso-entry-hint">
        已启用强制单点登录；
        <button type="button" class="alink" @click="localFallback = true">本地超级管理员应急登录</button>
      </p>
      <div v-if="!sso.forceSso || localFallback" class="sso-divider"><span>或使用本地账号</span></div>
    </div>

    <form v-if="!needTotp && (!sso.forceSso || localFallback)" novalidate @submit.prevent="onLogin">
      <div class="afield">
        <label for="lg-user">{{ t('login.username') }}</label>
        <input
          id="lg-user"
          ref="userEl"
          v-model="form.username"
          class="ainput"
          :placeholder="t('login.usernamePlaceholder')"
          autocomplete="username"
          autocapitalize="off"
          spellcheck="false"
        />
      </div>
      <div class="afield">
        <label for="lg-pass">{{ t('login.password') }}</label>
        <div class="awrap">
          <input
            id="lg-pass"
            v-model="form.password"
            class="ainput"
            :type="showPwd ? 'text' : 'password'"
            :placeholder="t('login.passwordPlaceholder')"
            autocomplete="current-password"
          />
          <button type="button" class="aeye" :aria-label="showPwd ? '隐藏密码' : '显示密码'" @click="showPwd = !showPwd">
            <EyeOffOutline v-if="showPwd" />
            <EyeOutline v-else />
          </button>
        </div>
      </div>
      <button class="btn btn-primary btn-block" type="submit" :disabled="loadBusy">
        {{ loadBusy ? `${t('login.submit')}…` : t('login.submit') }}
      </button>
    </form>

    <form v-else novalidate @submit.prevent="onTotp">
      <div class="anote info">{{ t('login.totpAlert') }}</div>
      <div class="afield">
        <label for="lg-totp">{{ t('login.totp') }}</label>
        <input
          id="lg-totp"
          ref="totpEl"
          v-model="totpCode"
          class="ainput mono"
          maxlength="11"
          inputmode="text"
          :placeholder="t('login.totpPlaceholder')"
          autocomplete="one-time-code"
        />
      </div>
      <label class="acheck">
        <input v-model="remember" type="checkbox" />
        <span>{{ t('login.rememberDevice') }}</span>
      </label>
      <p class="acheck-hint">{{ t('login.rememberHint') }}</p>

      <button class="btn btn-primary btn-block" type="submit" :disabled="loadBusy">
        {{ loadBusy ? `${t('login.verify')}…` : t('login.verify') }}
      </button>
      <button class="alink" type="button" @click="resetLogin">{{ t('login.backToLogin') }}</button>
    </form>

    <button v-if="!needTotp && (!sso.forceSso || localFallback)" class="alink" type="button" @click="router.push('/register')">{{ t('login.toRegister') }}</button>
  </AuthLayout>
</template>

<script setup lang="ts">
import { toast } from '../aurora/toast';
import { nextTick, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { EyeOffOutline, EyeOutline } from '@vicons/ionicons5';
import { api, setToken, setUser } from '../api';
import { useAuthStore } from '../stores/auth';
import AuthLayout from '../aurora/AuthLayout.vue';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const sso = reactive({ enabled: false, forceSso: false, provider: '' });
const localFallback = ref(false);
const auth = useAuthStore();

const loadBusy = ref(false);
const showPwd = ref(false);
const form = reactive({ username: '', password: '' });
const needTotp = ref(false);
const preToken = ref('');
const totpCode = ref('');
/* 记住这台设备：勾了之后 30 天内输完密码就进来，不再问动态码。
   默认不勾——它降低安全性，得让用户主动选择。 */
const remember = ref(false);
const userEl = ref<HTMLInputElement | null>(null);
const totpEl = ref<HTMLInputElement | null>(null);

onMounted(async () => {
  userEl.value?.focus();
  try {
    const res = await api<any>('GET', '/auth/sso/status');
    const d = res?.data ?? res;
    if (d) {
      sso.enabled = !!d.enabled;
      sso.forceSso = !!d.forceSso;
      sso.provider = String(d.provider || '');
    }
  } catch {
    /* 接口不可用时保留本地密码登录 */
  }
  const ticket = typeof route.query.sso_ticket === 'string' ? route.query.sso_ticket : '';
  if (ticket) {
    loadBusy.value = true;
    let exchanged = false;
    try {
      const res = await api<any>('POST', '/auth/sso/exchange', { ticket });
      if (res?.code === 0) {
        exchanged = true;
        await doSuccess(res);
      } else toast.error(res?.msg || '单点登录失败');
    } catch (e: any) {
      toast.error(e?.message || '单点登录失败');
    } finally {
      loadBusy.value = false;
      // 失败时清掉一次性 ticket，避免刷新页面重复交换；成功时由 doSuccess 跳总览
      if (!exchanged) router.replace('/login');
    }
  }
  const err = typeof route.query.sso_error === 'string' ? route.query.sso_error : '';
  if (err) {
    toast.error(err);
    router.replace('/login');
  }
});

function goSso() {
  window.location.href = '/api/auth/sso/start';
}

async function doSuccess(res: any) {
  setToken(res.data.token);
  setUser(res.data.user);
  auth.setAuth(res.data.token, res.data.user);
  // 后端成功时的 msg 是机器词（"ok"），直接显示等于没提示
  toast.ok(t('login.success'));
  /* 用恢复码进来的时候，服务端会把剩余条数带回来。
     这时候最该知道的不是「登录成功」，而是「你刚刚用掉了一条，还剩几条」——
     剩 0 条意味着这个账号已经没有备用入口了。 */
  const left = res.data?.recovery_remaining;
  if (typeof left === 'number') {
    toast.warn(
      left > 0
        ? `已用掉一条恢复码，还剩 ${left} 条。建议进「安全设置」重新生成一组。`
        : '这是最后一条恢复码，已经用掉了。请立刻进「安全设置」重新生成，否则验证器再出问题就进不来了。',
      6000,
    );
  }
  // 登录后统一落到总览，由总览按角色展示可见范围
  router.push('/v2/overview');
}

async function onLogin() {
  if (!form.username || !form.password) {
    toast.warn(t('login.requiredInput'));
    return;
  }
  loadBusy.value = true;
  try {
    const res = await api<any>('POST', '/auth/login', form);
    if (res.code === 0) {
      await doSuccess(res);
    } else if (res.vcode === 2) {
      // 密码已经对了，但还需要一次二次验证；此时后端只发 pre_token
      needTotp.value = true;
      preToken.value = res.data?.pre_token || '';
      totpCode.value = '';
      await nextTick();
      totpEl.value?.focus();
    } else {
      toast.error(res.msg);
    }
  } catch (e: any) {
    toast.error(e.message || t('login.networkError'));
  } finally {
    loadBusy.value = false;
  }
}

async function onTotp() {
  if (!totpCode.value) {
    toast.warn(t('login.totpRequired'));
    return;
  }
  loadBusy.value = true;
  try {
    const res = await api<any>('POST', '/auth/totp', {
      pre_token: preToken.value,
      code: totpCode.value,
      remember: remember.value,
    });
    if (res.code === 0) {
      await doSuccess(res);
    } else {
      toast.error(res.msg);
      totpCode.value = '';
      totpEl.value?.focus();
    }
  } catch (e: any) {
    toast.error(e.message || t('login.networkError'));
  } finally {
    loadBusy.value = false;
  }
}

function resetLogin() {
  needTotp.value = false;
  preToken.value = '';
  totpCode.value = '';
  remember.value = false;
  form.password = '';
  nextTick(() => userEl.value?.focus());
}
</script>

<style scoped>
.sso-entry { margin-bottom: 14px; }
.sso-entry-hint { margin: 8px 0 0; font-size: 12px; color: var(--text-3); text-align: center; }
.sso-divider { display: flex; align-items: center; gap: 10px; margin: 14px 0 4px; color: var(--text-4); font-size: 12px; }
.sso-divider::before, .sso-divider::after { content: ''; flex: 1; height: 1px; background: var(--line); }
</style>
