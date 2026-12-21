<template>
  <AuthLayout>
    <div class="auth2-head">
      <h2>{{ t('register.title') }}</h2>
      <p>{{ t('register.subtitle') }}</p>
    </div>

    <div v-if="loading && !attempted" class="auth-form-mirror" aria-hidden="true">
      <div v-for="n in 3" :key="n" class="auth-ph-field">
        <span class="sk-b auth-ph-label" />
        <span class="sk-b auth-ph-input" />
      </div>
      <span class="sk-b auth-ph-submit" />
    </div>

    <template v-else-if="loadError">
      <div class="anote danger auth-err" role="alert">{{ t('register.configFailed') }}</div>
      <AButton variant="primary" block :loading="loading" :disabled="loading" @click="loadConfig">{{ t('common.retry') }}</AButton>
    </template>

    <template v-else>
      <div v-if="!config.enable" class="anote warn">{{ t('register.disabled') }}</div>

      <form v-else novalidate @submit.prevent="onRegister">
        <div class="afield">
          <label for="rg-user">{{ t('register.username') }}</label>
          <input
            id="rg-user"
            v-model="form.username"
            class="ainput"
            :placeholder="t('register.usernamePlaceholder')"
            autocomplete="username"
            autocapitalize="off"
            spellcheck="false"
            :aria-invalid="formError ? 'true' : undefined"
            :aria-describedby="formError ? 'rg-err' : undefined"
          />
        </div>
        <div class="afield">
          <label for="rg-pass">{{ t('register.password') }}</label>
          <input
            id="rg-pass"
            v-model="form.password"
            class="ainput"
            type="password"
            :placeholder="t('register.passwordPlaceholder')"
            autocomplete="new-password"
            :aria-invalid="formError ? 'true' : undefined"
            :aria-describedby="formError ? 'rg-err' : undefined"
          />
        </div>
        <div class="afield">
          <label for="rg-pass2">{{ t('register.confirmPassword') }}</label>
          <input
            id="rg-pass2"
            v-model="form.password2"
            class="ainput"
            type="password"
            :placeholder="t('register.confirmPasswordPlaceholder')"
            autocomplete="new-password"
            :aria-invalid="formError ? 'true' : undefined"
            :aria-describedby="formError ? 'rg-err' : undefined"
          />
        </div>

        <template v-if="config.mode === 'email'">
          <div class="afield">
            <label for="rg-email">{{ t('register.email') }}</label>
            <input
              id="rg-email"
              v-model="form.email"
              class="ainput"
              type="email"
              :placeholder="t('register.emailPlaceholder')"
              autocomplete="email"
              :aria-invalid="formError ? 'true' : undefined"
              :aria-describedby="formError ? 'rg-err' : undefined"
            />
          </div>
          <div class="afield">
            <label for="rg-code">{{ t('register.emailCode') }}</label>
            <div class="afield-row">
              <input
                id="rg-code"
                v-model="form.code"
                class="ainput mono"
                maxlength="6"
                inputmode="numeric"
                :placeholder="t('register.emailCodePlaceholder')"
                :aria-invalid="formError ? 'true' : undefined"
                :aria-describedby="formError ? 'rg-err' : undefined"
              />
              <AButton :loading="sendBusy" :disabled="countdown > 0 || sendBusy" @click="onSendCode">
                {{ countdown > 0 ? t('register.resendIn', { n: countdown }) : t('register.sendCode') }}
              </AButton>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="afield">
            <label for="rg-reg">{{ t('register.regCode') }}</label>
            <input
              id="rg-reg"
              v-model="form.reg_code"
              class="ainput"
              :placeholder="t('register.regCodePlaceholder')"
              :aria-invalid="formError ? 'true' : undefined"
              :aria-describedby="formError ? 'rg-err' : undefined"
            />
          </div>
          <div class="afield">
            <label for="rg-email2">{{ t('register.emailOptional') }}</label>
            <input
              id="rg-email2"
              v-model="form.email"
              class="ainput"
              type="email"
              :placeholder="t('register.emailOptionalPlaceholder')"
              autocomplete="email"
              :aria-invalid="formError ? 'true' : undefined"
              :aria-describedby="formError ? 'rg-err' : undefined"
            />
          </div>
          <!-- 填了邮箱就必须验证归属，避免抢注他人邮箱：注册码只证明有邀请 -->
          <div v-if="form.email" class="afield">
            <label for="rg-code2">{{ t('register.emailCode') }}</label>
            <div class="afield-row">
              <input
                id="rg-code2"
                v-model="form.code"
                class="ainput mono"
                maxlength="6"
                inputmode="numeric"
                :placeholder="t('register.emailCodePlaceholder')"
                :aria-invalid="formError ? 'true' : undefined"
                :aria-describedby="formError ? 'rg-err' : undefined"
              />
              <AButton :loading="sendBusy" :disabled="countdown > 0 || sendBusy" @click="onSendCode">
                {{ countdown > 0 ? t('register.resendIn', { n: countdown }) : t('register.sendCode') }}
              </AButton>
            </div>
          </div>
        </template>

        <div v-if="formError" id="rg-err" class="anote danger auth-err" role="alert">{{ formError }}</div>
        <AButton variant="primary" block type="submit" :loading="registerBusy" :disabled="registerBusy">
          {{ t('register.submit') }}
        </AButton>
      </form>
    </template>

    <button class="alink" type="button" :disabled="registerBusy || sendBusy" @click="router.push('/login')">
      {{ t('register.toLogin') }}
    </button>
  </AuthLayout>
</template>

<script setup lang="ts">
import { toast } from '../aurora/toast';
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import AuthLayout from '../aurora/AuthLayout.vue';
import AButton from '../aurora/components/AButton.vue';

const { t } = useI18n();
const router = useRouter();
const loading = ref(true);
const attempted = ref(false);
const loadError = ref(false);
const registerBusy = ref(false);
const sendBusy = ref(false);
const formError = ref('');
const countdown = ref(0);
const config = reactive<{ enable: boolean; mode: string }>({ enable: false, mode: 'email' });
const form = reactive({ username: '', password: '', password2: '', email: '', code: '', reg_code: '' });

let timer: ReturnType<typeof setInterval> | null = null;
let inflight = false;

async function loadConfig() {
  if (inflight) return;
  inflight = true;
  loading.value = true;
  try {
    const res = await api<any>('GET', '/register/config', undefined, { cache: false });
    if (res?.code !== 0) throw new Error(res?.msg || 'register config unavailable');
    config.enable = !!res.data?.enable;
    config.mode = res.data?.mode || 'email';
    loadError.value = false;
  } catch {
    /* 接口失败与「未开放」是两回事：前者给重试，不能直接说暂未开放 */
    loadError.value = true;
  } finally {
    loading.value = false;
    attempted.value = true;
    inflight = false;
  }
}

onMounted(loadConfig);

onBeforeUnmount(() => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
});

function startCountdown() {
  countdown.value = 60;
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    countdown.value -= 1;
    if (countdown.value <= 0) {
      countdown.value = 0;
      if (timer) clearInterval(timer);
      timer = null;
    }
  }, 1000);
}

async function onSendCode() {
  if (sendBusy.value || countdown.value > 0) return;
  formError.value = '';
  if (!form.email) {
    formError.value = t('register.emailRequired');
    return;
  }
  sendBusy.value = true;
  try {
    const res = await api<any>('POST', '/register/send-code', { email: form.email });
    if (res?.code === 0) {
      toast.ok(t('register.codeSent'));
      startCountdown();
    } else {
      formError.value = res?.msg || '验证码发送失败，请稍后重试';
    }
  } catch (e: any) {
    formError.value = e?.message || t('register.networkError');
  } finally {
    sendBusy.value = false;
  }
}

async function onRegister() {
  if (registerBusy.value) return;
  formError.value = '';
  if (form.username.length < 3) {
    formError.value = t('register.usernameMin');
    return;
  }
  if (form.password.length < 8) {
    formError.value = t('register.passwordMin');
    return;
  }
  if (form.password !== form.password2) {
    formError.value = t('register.passwordMismatch');
    return;
  }
  if (config.mode === 'email' && !form.code) {
    formError.value = t('register.emailCodeRequired');
    return;
  }
  if (config.mode === 'code' && !form.reg_code) {
    formError.value = t('register.regCodeRequired');
    return;
  }
  if (config.mode === 'code' && form.email && !form.code) {
    formError.value = t('register.emailCodeRequired');
    return;
  }

  registerBusy.value = true;
  try {
    const body: Record<string, string> = { username: form.username, password: form.password };
    if (config.mode === 'email') {
      body.email = form.email;
      body.code = form.code;
    } else {
      body.reg_code = form.reg_code;
      if (form.email) {
        body.email = form.email;
        body.code = form.code;
      }
    }
    const res = await api<any>('POST', '/register', body);
    if (res?.code === 0) {
      toast.ok(t('register.registered'));
      router.push('/login');
    } else {
      formError.value = res?.msg || '注册失败，请稍后重试';
    }
  } catch (e: any) {
    formError.value = e?.message || t('register.networkError');
  } finally {
    registerBusy.value = false;
  }
}
</script>
