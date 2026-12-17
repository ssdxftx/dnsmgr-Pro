<template>
  <AuthLayout>
    <div class="auth2-head">
      <h2>{{ t('register.title') }}</h2>
      <p>{{ t('register.subtitle') }}</p>
    </div>

    <div v-if="!loadBusy && !config.enable" class="anote warn">{{ t('register.disabled') }}</div>

    <form v-else-if="!loadBusy" novalidate @submit.prevent="onRegister">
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
        />
      </div>

      <template v-if="config.mode === 'email'">
        <div class="afield">
          <label for="rg-email">{{ t('register.email') }}</label>
          <input id="rg-email" v-model="form.email" class="ainput" type="email" :placeholder="t('register.emailPlaceholder')" autocomplete="email" />
        </div>
        <div class="afield">
          <label for="rg-code">{{ t('register.emailCode') }}</label>
          <div class="afield-row">
            <input id="rg-code" v-model="form.code" class="ainput mono" maxlength="6" inputmode="numeric" :placeholder="t('register.emailCodePlaceholder')" />
            <button class="btn" type="button" :disabled="countdown > 0 || sendBusy" @click="onSendCode">
              {{ countdown > 0 ? countdown + 's' : sendBusy ? t('register.sending') : t('register.sendCode') }}
            </button>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="afield">
          <label for="rg-reg">{{ t('register.regCode') }}</label>
          <input id="rg-reg" v-model="form.reg_code" class="ainput" :placeholder="t('register.regCodePlaceholder')" />
        </div>
        <div class="afield">
          <label for="rg-email2">{{ t('register.emailOptional') }}</label>
          <input id="rg-email2" v-model="form.email" class="ainput" type="email" :placeholder="t('register.emailOptionalPlaceholder')" autocomplete="email" />
        </div>
        <!-- 填了邮箱就必须验证归属，避免抢注他人邮箱：注册码只证明有邀请 -->
        <div v-if="form.email" class="afield">
          <label for="rg-code2">{{ t('register.emailCode') }}</label>
          <div class="afield-row">
            <input id="rg-code2" v-model="form.code" class="ainput mono" maxlength="6" inputmode="numeric" :placeholder="t('register.emailCodePlaceholder')" />
            <button class="btn" type="button" :disabled="countdown > 0 || sendBusy" @click="onSendCode">
              {{ countdown > 0 ? countdown + 's' : sendBusy ? t('register.sending') : t('register.sendCode') }}
            </button>
          </div>
        </div>
      </template>

      <button class="btn btn-primary btn-block" type="submit" :disabled="registerBusy">
        {{ registerBusy ? `${t('register.submit')}…` : t('register.submit') }}
      </button>
    </form>

    <button class="alink" type="button" @click="router.push('/login')">{{ t('register.toLogin') }}</button>
  </AuthLayout>
</template>

<script setup lang="ts">
import { toast } from '../aurora/toast';
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import AuthLayout from '../aurora/AuthLayout.vue';

const { t } = useI18n();
const router = useRouter();
const loadBusy = ref(true);
const registerBusy = ref(false);
const sendBusy = ref(false);
const countdown = ref(0);
const config = reactive<{ enable: boolean; mode: string }>({ enable: false, mode: 'email' });
const form = reactive({ username: '', password: '', password2: '', email: '', code: '', reg_code: '' });

let timer: any = null;

onMounted(async () => {
  try {
    const res = await api<any>('GET', '/register/config');
    if (res.code === 0) {
      config.enable = res.data.enable;
      config.mode = res.data.mode || 'email';
    }
  } catch {
    /* 配置拿不到时按「未开放」处理 */
  } finally {
    loadBusy.value = false;
  }
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});

async function onSendCode() {
  if (!form.email) {
    toast.warn(t('register.emailRequired'));
    return;
  }
  sendBusy.value = true;
  try {
    const res = await api<any>('POST', '/register/send-code', { email: form.email });
    if (res.code === 0) {
      toast.ok(t('register.codeSent'));
      countdown.value = 60;
      timer = setInterval(() => {
        countdown.value--;
        if (countdown.value <= 0) clearInterval(timer);
      }, 1000);
    } else {
      toast.error(res.msg);
    }
  } catch (e: any) {
    toast.error(e.message || t('register.networkError'));
  } finally {
    sendBusy.value = false;
  }
}

async function onRegister() {
  if (form.username.length < 3) return toast.warn(t('register.usernameMin'));
  if (form.password.length < 8) return toast.warn(t('register.passwordMin'));
  if (form.password !== form.password2) return toast.warn(t('register.passwordMismatch'));
  if (config.mode === 'email' && !form.code) return toast.warn(t('register.emailCodeRequired'));
  if (config.mode === 'code' && !form.reg_code) return toast.warn(t('register.regCodeRequired'));
  if (config.mode === 'code' && form.email && !form.code) return toast.warn(t('register.emailCodeRequired'));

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
    if (res.code === 0) {
      toast.ok(t('register.registered'));
      router.push('/login');
    } else {
      toast.error(res.msg);
    }
  } catch (e: any) {
    toast.error(e.message || t('register.networkError'));
  } finally {
    registerBusy.value = false;
  }
}
</script>
