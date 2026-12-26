<template>
  <Transition name="mnav">
    <div v-if="open" class="mnav" role="dialog" aria-modal="true" aria-labelledby="mnav-title">
      <div ref="sheetRef" class="mnav-sheet" tabindex="-1">
        <header class="mnav-head">
          <div class="mnav-head-txt">
            <h2 id="mnav-title">全部功能</h2>
            <p>{{ total }} 个页面 · {{ SECTIONS.length }} 个分区</p>
          </div>
          <button type="button" class="icon-btn mnav-close" aria-label="关闭全部功能" @click="close">
            <CloseOutline />
          </button>
        </header>

        <div class="mnav-search">
          <SearchOutline />
          <input
            v-model="q"
            type="search"
            enterkeyhint="search"
            placeholder="搜索页面，如 关于、审计、证书"
            aria-label="搜索页面"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
          />
          <button v-if="q" type="button" class="mnav-clear" aria-label="清空搜索" @click="q = ''">
            <CloseCircleOutline />
          </button>
        </div>

        <div class="mnav-body">
          <section v-if="!kw" class="mnav-sec" aria-labelledby="mnav-quick-title">
            <h3 id="mnav-quick-title" class="mnav-sec-h"><span>常用入口</span></h3>
            <div class="mnav-quick">
              <button
                v-for="it in quickItems"
                :key="it.path"
                type="button"
                class="mnav-q"
                :class="{ 'is-cur': isActive(it) }"
                :aria-current="isActive(it) ? 'page' : undefined"
                @click="pick(it)"
              >
                <component :is="it.icon" />
                <span>{{ it.label }}</span>
              </button>
            </div>
          </section>

          <section v-for="g in groups" :key="g.key" class="mnav-sec" :aria-labelledby="`mnav-${g.key}`">
            <h3 :id="`mnav-${g.key}`" class="mnav-sec-h">
              <component :is="g.icon" />
              <span>{{ g.label }}</span>
              <em>{{ g.kicker }}</em>
              <b>{{ g.items.length }}</b>
            </h3>
            <div class="mnav-grid">
              <button
                v-for="it in g.items"
                :key="it.path"
                type="button"
                class="mnav-item"
                :class="{ 'is-cur': isActive(it) }"
                :aria-current="isActive(it) ? 'page' : undefined"
                @click="pick(it)"
              >
                <component :is="it.icon" />
                <span>{{ it.label }}</span>
                <ChevronForwardOutline />
              </button>
            </div>
          </section>

          <div v-if="!groups.length" class="mnav-empty">
            <SearchOutline />
            <b>没有找到「{{ q.trim() }}」</b>
            <span>换个关键词试试，或清空后按分区浏览全部页面</span>
            <button type="button" class="btn btn-sm" @click="q = ''">清空搜索</button>
          </div>
        </div>

        <footer class="mnav-account">
          <div class="mnav-ava">{{ initial }}</div>
          <div class="mnav-acc-txt">
            <b>{{ username }}</b>
            <span>当前账号</span>
          </div>
          <button type="button" class="mnav-out" @click="onLogout">
            <LogOutOutline />
            <span>退出登录</span>
          </button>
        </footer>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
/**
 * 移动端「全部功能」导航页（≤760px）。
 *
 * 手机上不再把其它分区藏进「更多 → 搜索弹窗」：底栏第 5 项直接给出
 * 一张按分区平铺的完整目录（常用入口 + 6 个分区 + 全部页面），顶部可搜索，
 * 底部带当前账号与退出登录。当前页在目录里高亮，并保留 aria-current。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ChevronForwardOutline,
  CloseCircleOutline,
  CloseOutline,
  LogOutOutline,
  SearchOutline,
} from '@vicons/ionicons5';
import { SECTIONS, isNavItemActive, type NavItem } from '../nav';
import { useAuthStore } from '../../stores/auth';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'update:open', v: boolean): void }>();

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const q = ref('');
const kw = computed(() => q.value.trim().toLowerCase());
const sheetRef = ref<HTMLElement | null>(null);

const total = computed(() => SECTIONS.reduce((n, s) => n + s.items.length, 0));

/* 首屏常用入口：把这几个入口放到不用滚的位置，其中「关于」等原先只能靠搜索才能找到 */
const quickPaths = ['/v2/alerts', '/v2/audit', '/v2/backup', '/v2/settings', '/v2/preferences', '/v2/about'];
const quickItems = computed(() => {
  const map = new Map<string, NavItem>();
  for (const s of SECTIONS) for (const it of s.items) if (!map.has(it.path)) map.set(it.path, it);
  return quickPaths.map((p) => map.get(p)).filter((x): x is NavItem => !!x);
});

/* 搜索命中页面名、分区名与路径；中文 / 英文大小写不敏感 */
const groups = computed(() => {
  const k = kw.value;
  return SECTIONS.map((s) => ({
    key: s.key,
    label: s.label,
    kicker: s.kicker,
    icon: s.icon,
    items: k
      ? s.items.filter((it) =>
          [it.label, s.label, s.kicker, it.path].some((t) => t.toLowerCase().includes(k)),
        )
      : s.items,
  })).filter((g) => g.items.length);
});

const username = computed(() => String(auth.user?.username || '当前账号'));
const initial = computed(() => String(auth.user?.username || 'A').slice(0, 1).toUpperCase());

function isActive(item: NavItem) {
  return isNavItemActive(route, item);
}

function close() {
  emit('update:open', false);
}

function pick(item: NavItem) {
  close();
  if (route.fullPath !== item.path) router.push(item.path);
}

function onLogout() {
  close();
  auth.logout();
  router.push('/login');
}

function onKey(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key === 'Escape') {
    // 捕获阶段拦下：不让壳层的 Esc 兜底顺带点到背后的遮罩
    e.stopPropagation();
    close();
    return;
  }
  // 面板打开时把 Tab 焦点圈在目录里，不落到被遮住的页面上
  if (e.key === 'Tab' && sheetRef.value) {
    const nodes = sheetRef.value.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (!sheetRef.value.contains(active)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && (active === first || active === sheetRef.value)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      q.value = '';
      window.addEventListener('keydown', onKey, true);
      await nextTick();
      // 焦点给面板而不是搜索框：手机上自动聚焦输入框会立刻弹起软键盘，把目录遮掉一半
      sheetRef.value?.focus();
    } else {
      window.removeEventListener('keydown', onKey, true);
    }
  },
);

/* 从别处跳转（如命令面板、浏览器前进后退）时收起，避免目录停在旧页面上 */
watch(
  () => route.fullPath,
  () => {
    if (props.open) close();
  },
);

onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true));
</script>

<style scoped>
.mnav {
  position: fixed;
  inset: 0;
  z-index: 110;
  background: rgba(3, 6, 12, 0.55);
  backdrop-filter: blur(6px);
  transition: opacity var(--dur-2) var(--ease);
}
.mnav-enter-from,
.mnav-leave-to {
  opacity: 0;
}
.mnav-sheet {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 22px 22px 0 0;
  padding-top: env(safe-area-inset-top);
  background:
    radial-gradient(42rem 30rem at 8% -10%, color-mix(in srgb, var(--accent) 9%, transparent), transparent 62%),
    var(--bg);
  color: var(--text);
  outline: none;
  transform: translateY(0);
  transition: transform var(--dur-3) var(--ease);
}
.mnav-enter-from .mnav-sheet,
.mnav-leave-to .mnav-sheet {
  transform: translateY(100%);
}

/* 顶栏 */
.mnav-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 0 0 auto;
  padding: 16px 16px 10px;
}
.mnav-head-txt {
  min-width: 0;
}
.mnav-head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 20px;
  line-height: 1.2;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.mnav-head p {
  margin: 3px 0 0;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  color: var(--text-4);
}
.mnav-close {
  margin-left: auto;
  flex: 0 0 auto;
  width: 38px;
  height: 38px;
}

/* 搜索框 */
.mnav-search {
  display: flex;
  align-items: center;
  gap: 10px;
  /* 固定不参与纵向收缩：目录很长时搜索框也不能被挤扁 */
  flex: 0 0 auto;
  height: 52px;
  margin: 6px 16px 12px;
  padding: 0 10px 0 14px;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  background: var(--surface-2);
  transition:
    border-color var(--dur-1) var(--ease),
    box-shadow var(--dur-1) var(--ease);
}
.mnav-search:focus-within {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent);
}
.mnav-search > svg {
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  color: var(--text-4);
}
.mnav-search input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font: inherit;
  /* 16px 是 iOS Safari 的分界：小于它聚焦输入框会把整页放大，搜索时看不到结果 */
  font-size: 16px;
  line-height: 1.4;
  appearance: none;
}
.mnav-search input::placeholder {
  color: var(--text-4);
}
.mnav-search input::-webkit-search-cancel-button,
.mnav-search input::-webkit-search-decoration {
  display: none;
}
.mnav-clear {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  padding: 0;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
}
.mnav-clear svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.mnav-clear:hover {
  color: var(--text-2);
}

/* 滚动内容 */
.mnav-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 10px 16px 22px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.mnav-sec-h {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 2px 8px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-3);
}
.mnav-sec-h > svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
  color: var(--text-4);
}
.mnav-sec-h em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--text-4);
  opacity: 0.75;
}
.mnav-sec-h b {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  color: var(--text-4);
}

/* 常用入口：390 宽 3 列，320 宽自动落成 2 列 */
.mnav-quick {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(102px, 1fr));
  gap: 8px;
}
.mnav-q {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  min-width: 0;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text-2);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.mnav-q > svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
  color: var(--text-3);
}
.mnav-q > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mnav-q:hover {
  border-color: var(--line-2);
  color: var(--text);
}
.mnav-q.is-cur {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  color: var(--text);
}
.mnav-q.is-cur > svg {
  color: var(--accent);
}

/* 分区页面：2 列 */
.mnav-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.mnav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  min-width: 0;
  padding: 0 10px 0 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text-2);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.mnav-item > svg:first-child {
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
  color: var(--text-3);
}
.mnav-item > span {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mnav-item > svg:last-child {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
  color: var(--text-4);
  opacity: 0.7;
}
.mnav-item:hover {
  border-color: var(--line-2);
  color: var(--text);
}
.mnav-item.is-cur {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  color: var(--text);
}
.mnav-item.is-cur > svg:first-child {
  color: var(--accent);
}

/* 搜索无结果 */
.mnav-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 42px 16px;
  text-align: center;
  font-size: 12.5px;
  color: var(--text-3);
}
.mnav-empty > svg {
  width: 24px;
  height: 24px;
  margin-bottom: 4px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.6;
  color: var(--text-4);
}
.mnav-empty b {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
  word-break: break-all;
}
.mnav-empty span {
  font-size: 11.5px;
  color: var(--text-4);
}
.mnav-empty .btn {
  margin-top: 10px;
}

/* 底部账号条 */
.mnav-account {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 85%, transparent);
  backdrop-filter: blur(16px);
}
.mnav-ava {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: color-mix(in srgb, var(--text) 9%, transparent);
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
}
.mnav-acc-txt {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}
.mnav-acc-txt b {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mnav-acc-txt span {
  font-size: 10px;
  color: var(--text-4);
}
.mnav-out {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
}
.mnav-out svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.mnav-out:hover {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 35%, transparent);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
}

/* 桌面容器里不渲染（只在 ≤760px 的容器中由底部导航打开） */
@container (min-width: 761px) {
  .mnav {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mnav,
  .mnav-sheet {
    transition: none;
  }
}
html[data-motion='reduce'] .mnav,
html[data-motion='reduce'] .mnav-sheet {
  transition: none;
}
</style>
