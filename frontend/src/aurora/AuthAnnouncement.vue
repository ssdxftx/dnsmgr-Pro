<template>
  <div v-if="visible.length" class="an-overlay" @click.self="dismissAll">
    <div class="an-panel" role="dialog" aria-modal="true" @keydown.esc="dismissAll">
      <div class="an-head">
        <MegaphoneOutline />
        <span>{{ t('announcement.modalTitle') }}</span>
        <button class="x" type="button" :title="t('common.close')" :aria-label="t('common.close')" @click="dismissAll"><CloseOutline /></button>
      </div>
      <div class="an-body">
        <article v-for="item in visible" :key="item.id" class="an-item">
          <h3>{{ item.title }}</h3>
          <p class="t">{{ item.content }}</p>
          <div class="f">
            <span v-if="itemTime(item)">{{ t('announcement.updatedAt', { time: itemTime(item) }) }}</span>
            <AButton size="sm" variant="ghost" @click="dismiss(item)">{{ t('announcement.confirm') }}</AButton>
          </div>
        </article>
      </div>
      <div v-if="visible.length > 1" class="an-foot">
        <AButton size="sm" @click="dismissAll">{{ t('announcement.closeAll') }}</AButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { CloseOutline, MegaphoneOutline } from '@vicons/ionicons5';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import AButton from './components/AButton.vue';

interface Announcement {
  id: number;
  title: string;
  content: string;
  type?: string;
  addtime?: string;
  updatetime?: string;
}

const { t } = useI18n();
const STORAGE_KEY = 'dnsmgr_announcement_read';
const visible = ref<Announcement[]>([]);

function readMap(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function versionOf(item: Announcement): string {
  return String(item.updatetime || item.addtime || '');
}

function itemTime(item: Announcement): string {
  const v = item.updatetime || item.addtime;
  return v ? String(v).replace('T', ' ').slice(0, 16) : '';
}

function dismiss(item: Announcement) {
  const map = readMap();
  map[String(item.id)] = versionOf(item);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* 存不了就只在这次会话里关掉 */
  }
  visible.value = visible.value.filter((x) => x.id !== item.id);
}

function dismissAll() {
  for (const item of visible.value) dismiss(item);
  visible.value = [];
}

onMounted(async () => {
  try {
    const res = await api<any>('GET', '/announcements', undefined, { cache: false });
    if (res.code !== 0 || !Array.isArray(res.data)) return;
    const read = readMap();
    visible.value = res.data
      .filter((item: any) => item && Number(item.id) > 0 && item.title && item.content)
      .filter((item: any) => read[String(item.id)] !== versionOf(item));
  } catch {
    /* 公告加载失败不影响登录 */
  }
});
</script>
