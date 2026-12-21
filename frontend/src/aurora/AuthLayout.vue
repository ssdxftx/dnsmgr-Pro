<template>
  <div class="aurora-root auth2" :data-theme="mode">
    <section class="auth2-hero">
      <div class="auth2-brand">
        <div class="auth2-mark"><GlobeOutline /></div>
        <div>
          <div class="auth2-name">{{ t('auth.brandName') }}</div>
          <div class="auth2-sub">{{ t('auth.brandSub') }}</div>
        </div>
      </div>

      <p class="auth2-eyebrow">{{ t('auth.heroEyebrow') }}</p>
      <h1 class="auth2-title">{{ t('auth.heroTitle1') }}<br /><em>{{ t('auth.heroTitle2') }}</em></h1>
      <p class="auth2-desc">{{ t('auth.heroDesc') }}</p>

      <ul class="auth2-stats">
        <li><b>{{ n1 }}<i>+</i></b><span>{{ t('auth.statDns') }}</span></li>
        <li><b>{{ n2 }}<i>+</i></b><span>{{ t('auth.statDeploy') }}</span></li>
        <li><b>{{ n3 }}</b><span>{{ t('auth.statCdn') }}</span></li>
      </ul>

      <div class="auth2-platforms">
        <span v-for="p in shownPlatforms" :key="p"><i class="dot" />{{ p }}</span>
        <span v-if="platforms.length > shownPlatforms.length" class="more">+{{ platforms.length - shownPlatforms.length }}</span>
      </div>
    </section>

    <section class="auth2-side">
      <div class="auth2-tools" role="group" aria-label="语言与主题">
        <button
          type="button"
          class="auth2-tool"
          :class="{ on: locale === 'zh-CN' }"
          :aria-pressed="locale === 'zh-CN'"
          @click="setLocale('zh-CN')"
        >
          中文
        </button>
        <button
          type="button"
          class="auth2-tool"
          :class="{ on: locale === 'en-US' }"
          :aria-pressed="locale === 'en-US'"
          @click="setLocale('en-US')"
        >
          EN
        </button>
        <button
          type="button"
          class="auth2-tool"
          :title="mode === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
          :aria-label="mode === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
          @click="toggleTheme"
        >
          <SunnyOutline v-if="mode === 'dark'" />
          <MoonOutline v-else />
        </button>
      </div>

      <div class="auth2-card" :style="{ maxWidth }">
        <slot />
      </div>
      <div class="auth2-foot">{{ t('auth.foot') }}</div>
    </section>

    <AuthAnnouncement v-if="announcements" />
    <ToastHost />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { GlobeOutline, MoonOutline, SunnyOutline } from '@vicons/ionicons5';
import { useI18n } from 'vue-i18n';
import { useLocale } from '../composables/useLocale';
import { mountAuroraCss, releaseAuroraCss } from './inject';
import { applyMode, readMode, type ThemeMode } from '../theme-mode';
import AuthAnnouncement from './AuthAnnouncement.vue';
import ToastHost from './components/ToastHost.vue';

withDefaults(defineProps<{ maxWidth?: string; announcements?: boolean }>(), {
  maxWidth: '420px',
  announcements: true,
});

mountAuroraCss();

const { t } = useI18n();
const { locale, setLocale } = useLocale();

const platforms = computed(() => String(t('auth.platforms') || '').split(',').filter(Boolean));
// 只摆一行：入口页不需要展示全部 32 家，摆满了像广告
const shownPlatforms = computed(() => platforms.value.slice(0, 7));

/* 主题与壳层共用同一份来源：applyMode 同时写 <html data-theme> 与本地存储 */
const mode = ref<ThemeMode>(readMode());
function toggleTheme() {
  const next: ThemeMode = mode.value === 'dark' ? 'light' : 'dark';
  mode.value = next;
  applyMode(next);
}

/* 三个数字：从 0 数上去。尊重「减少动效」的系统设置 */
const n1 = ref(0);
const n2 = ref(0);
const n3 = ref(0);
const rafIds = new Set<number>();
function countTo(target: number, out: typeof n1, dur = 1100) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    out.value = target;
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / dur);
    out.value = Math.round(target * (1 - Math.pow(1 - p, 3)));
    if (p < 1) rafIds.add(requestAnimationFrame(step));
  };
  rafIds.add(requestAnimationFrame(step));
}

onMounted(() => {
  countTo(20, n1);
  countTo(40, n2, 1300);
  countTo(4, n3, 800);
});
onBeforeUnmount(() => {
  for (const id of rafIds) cancelAnimationFrame(id);
  rafIds.clear();
  releaseAuroraCss();
});
</script>
