<template>
  <AuthLayout>
    <div class="auth2-head">
      <h2>{{ t('login.welcome') }}</h2>
      <p>{{ t('login.subtitle') }}</p>
    </div>

    <div v-if="sso.enabled && !needTotp" class="sso-entry">
      <AButton variant="primary" block :loading="ssoBusy" :disabled="ssoBusy || loadBusy" @click="goSso">
        使用企业账号登录{{ sso.provider ? `（${sso.provider}）` : '' }}
      </AButton>
      <p v-if="!showLocal" class="sso-entry-hint">
        本地密码登录已关闭；
        <button type="button" class="btn-link" :disabled="ssoBusy" @click="useLocalFallback">本地超级管理员应急登录</button>
      </p>
      <div v-if="showLocal" class="sso-divider"><span>或使用本地账号</span></div>
    </div>

    <form v-if="!needTotp && showLocal" novalidate @submit.prevent="onLogin">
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
          :aria-invalid="formError ? 'true' : undefined"
          :aria-describedby="formError ? 'lg-err' : undefined"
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
            :aria-invalid="formError ? 'true' : undefined"
            :aria-describedby="formError ? 'lg-err' : undefined"
          />
          <button
            type="button"
            class="aeye"
            :aria-label="showPwd ? '隐藏密码' : '显示密码'"
            :aria-pressed="showPwd"
            @click="showPwd = !showPwd"
          >
            <EyeOffOutline v-if="showPwd" />
            <EyeOutline v-else />
          </button>
        </div>
      </div>
      <div v-if="formError" id="lg-err" class="anote danger auth-err" role="alert">{{ formError }}</div>
      <AButton variant="primary" block type="submit" :loading="loadBusy" :disabled="loadBusy">
        {{ t('login.submit') }}
      </AButton>
    </form>

    <form v-else-if="needTotp" novalidate @submit.prevent="onTotp">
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
          :aria-invalid="formError ? 'true' : undefined"
          :aria-describedby="formError ? 'lg-err' : undefined"
        />
      </div>
      <label class="acheck">
        <input v-model="remember" type="checkbox" />
        <span>{{ t('login.rememberDevice') }}</span>
      </label>
      <p class="acheck-hint">{{ t('login.rememberHint') }}</p>

      <div v-if="formError" id="lg-err" class="anote danger auth-err" role="alert">{{ formError }}</div>
      <AButton variant="primary" block type="submit" :loading="loadBusy" :disabled="loadBusy">
        {{ t('login.verify') }}
      </AButton>
      <button class="alink" type="button" :disabled="loadBusy" @click="resetLogin">{{ t('login.backToLogin') }}</button>
    </form>

    <button
      v-if="!needTotp && showLocal"
      class="alink"
      type="button"
      :disabled="loadBusy || ssoBusy"
      @click="router.push('/register')"
    >
      {{ t('login.toRegister') }}
    </button>
  </AuthLayout>
</template>

<script setup lang="ts">
import { toast } from '../aurora/toast';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { EyeOffOutline, EyeOutline } from '@vicons/ionicons5';
import { api, setToken, setUser } from '../api';
import { useAuthStore } from '../stores/auth';
import AuthLayout from '../aurora/AuthLayout.vue';
import AButton from '../aurora/components/AButton.vue';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const sso = reactive({ enabled: false, forceSso: false, passwordFallback: true, provider: '' });
const localFallback = ref(false);
const showLocal = computed(() => !sso.enabled || (!sso.forceSso && sso.passwordFallback) || localFallback.value);
const auth = useAuthStore();

const loadBusy = ref(false);
const ssoBusy = ref(false);
const formError = ref('');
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
      sso.passwordFallback = d.passwordFallback !== false;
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
  if (ssoBusy.value || loadBusy.value) return;
  formError.value = '';
  ssoBusy.value = true;
  window.addEventListener('pageshow', onPageShow);
  window.location.href = '/api/auth/sso/start';
}

/* 页面从浏览器往返缓存恢复（用户点了返回）时，把按钮的等待态复位 */
function onPageShow(e: PageTransitionEvent) {
  if (e.persisted) ssoBusy.value = false;
}

function useLocalFallback() {
  if (ssoBusy.value) return;
  formError.value = '';
  localFallback.value = true;
  nextTick(() => userEl.value?.focus());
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
  if (loadBusy.value) return;
  formError.value = '';
  if (!form.username || !form.password) {
    formError.value = t('login.requiredInput');
    return;
  }
  loadBusy.value = true;
  try {
    const res = await api<any>('POST', '/auth/login', form);
    if (res?.code === 0) {
      await doSuccess(res);
    } else if (res?.vcode === 2) {
      // 密码已经对了，但还需要一次二次验证；此时后端只发 pre_token
      needTotp.value = true;
      preToken.value = res.data?.pre_token || '';
      totpCode.value = '';
      formError.value = '';
      await nextTick();
      totpEl.value?.focus();
    } else {
      formError.value = res?.msg || '登录失败，请稍后重试';
    }
  } catch (e: any) {
    formError.value = e?.message || t('login.networkError');
  } finally {
    loadBusy.value = false;
  }
}

async function onTotp() {
  if (loadBusy.value) return;
  formError.value = '';
  if (!totpCode.value) {
    formError.value = t('login.totpRequired');
    return;
  }
  loadBusy.value = true;
  try {
    const res = await api<any>('POST', '/auth/totp', {
      pre_token: preToken.value,
      code: totpCode.value,
      remember: remember.value,
    });
    if (res?.code === 0) {
      await doSuccess(res);
    } else {
      formError.value = res?.msg || '验证失败，请检查动态口令后重试';
      totpCode.value = '';
      totpEl.value?.focus();
    }
  } catch (e: any) {
    formError.value = e?.message || t('login.networkError');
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
  formError.value = '';
  nextTick(() => userEl.value?.focus());
}

onBeforeUnmount(() => window.removeEventListener('pageshow', onPageShow));
</script>

<style scoped>
.sso-entry { margin-bottom: 14px; }
.sso-entry-hint { margin: 8px 0 0; font-size: 12px; color: var(--text-3); text-align: center; line-height: 1.7; }
.sso-divider { display: flex; align-items: center; gap: 10px; margin: 14px 0 4px; color: var(--text-4); font-size: 12px; }
.sso-divider::before, .sso-divider::after { content: ''; flex: 1; height: 1px; background: var(--line); }
</style>
