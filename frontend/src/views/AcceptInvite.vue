<template>
  <AuthLayout>
    <div class="auth2-head">
      <h2>接受邀请</h2>
      <p>设置用户名和密码后即可登录。邀请链接 72 小时内有效，只能使用一次。</p>
    </div>

    <div v-if="!token" class="anote warn">这个链接缺少邀请凭证，请让管理员重新邀请。</div>

    <template v-else-if="done">
      <div class="anote info">账号已创建（用户名 {{ createdUser }}）。现在可以登录了。</div>
      <AButton variant="primary" block @click="router.replace('/login')">去登录</AButton>
    </template>

    <form v-else novalidate @submit.prevent="submit">
      <div class="afield">
        <label for="ai-user">用户名</label>
        <input
          id="ai-user"
          v-model.trim="username"
          class="ainput"
          autocomplete="username"
          autocapitalize="off"
          spellcheck="false"
          placeholder="登录用用户名"
          :disabled="busy"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="error ? 'ai-err' : undefined"
        />
      </div>
      <div class="afield">
        <label for="ai-pass">密码</label>
        <input
          id="ai-pass"
          v-model="password"
          class="ainput"
          type="password"
          autocomplete="new-password"
          placeholder="至少 8 位"
          :disabled="busy"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="error ? 'ai-err' : undefined"
        />
      </div>
      <div class="afield">
        <label for="ai-pass2">确认密码</label>
        <input
          id="ai-pass2"
          v-model="password2"
          class="ainput"
          type="password"
          autocomplete="new-password"
          placeholder="再输入一次"
          :disabled="busy"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="error ? 'ai-err' : undefined"
        />
      </div>
      <div v-if="error" id="ai-err" class="anote danger auth-err" role="alert">{{ error }}</div>
      <AButton variant="primary" block type="submit" :loading="busy" :disabled="busy">创建账号</AButton>
      <button class="alink" type="button" :disabled="busy" @click="router.push('/login')">已有账号，去登录</button>
    </form>
  </AuthLayout>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import AuthLayout from '../aurora/AuthLayout.vue';
import AButton from '../aurora/components/AButton.vue';

const route = useRoute();
const router = useRouter();

const token = computed(() => String(route.query.token || '').trim());
const username = ref('');
const password = ref('');
const password2 = ref('');
const busy = ref(false);
const error = ref('');
const done = ref(false);
const createdUser = ref('');

async function submit() {
  if (busy.value) return;
  error.value = '';
  if (!username.value) {
    error.value = '请填写用户名';
    return;
  }
  if (password.value.length < 8) {
    error.value = '密码至少 8 位';
    return;
  }
  if (password.value !== password2.value) {
    error.value = '两次输入的密码不一致';
    return;
  }
  busy.value = true;
  try {
    const res = await api<any>(
      'POST',
      '/auth/accept-invite',
      { token: token.value, username: username.value, password: password.value },
      { cache: false },
    );
    if (res?.code !== 0) {
      error.value = res?.msg || '创建失败，请稍后再试';
      return;
    }
    createdUser.value = username.value;
    done.value = true;
  } catch (e: any) {
    error.value = e?.message || '网络异常，请稍后再试';
  } finally {
    busy.value = false;
  }
}
</script>
