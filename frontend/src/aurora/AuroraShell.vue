<template>
  <div class="aurora-root">
    <TopProgress :active="routeLoading" label="页面切换中" />
    <div class="app" :class="{ 'panel-open': panelOpen }">
        <!-- rail -->
        <nav class="rail">
          <div class="brand">D</div>
          <button
            v-for="s in SECTIONS"
            :key="s.key"
            type="button"
            class="rail-item"
            :class="{ 'is-active': activeSection.key === s.key }"
            :title="s.label"
            :aria-current="activeSection.key === s.key ? 'page' : undefined"
            @click="onRail(s)"
          >
            <component :is="s.icon" />
            <span>{{ s.label }}</span>
            <i v-if="s.key === 'automation'" class="dot" />
          </button>
          <div class="rail-foot">
            <div class="rail-avatar">{{ initial }}</div>
          </div>
        </nav>

        <!-- context panel -->
        <aside id="shell-panel" class="panel">
          <div class="panel-head">
            <div class="panel-kicker">{{ activeSection.kicker }}</div>
            <div class="panel-title">{{ activeSection.title }}</div>
          </div>
          <div class="panel-nav">
            <button
              v-for="item in activeSection.items"
              :key="item.path"
              type="button"
              class="nav-item"
              :class="{ 'is-active': isActive(item) }"
              :aria-current="isActive(item) ? 'page' : undefined"
              @click="go(item)"
            >
              <component :is="item.icon" />
              <span>{{ item.label }}</span>
              <span
                v-if="summaryPending && (item.label === '域名' || item.label === '站点')"
                class="count count-wait"
                aria-hidden="true"
              >
                <i class="sk-b" />
              </span>
              <span v-else-if="countFor(item)" class="count">{{ countFor(item) }}</span>
              <!-- 未接后端的页面先标出来：点进去看到空表格再猜「是不是没数据」，
                   比提前知道「这一页还没接」难受得多。有未接入标就不再显示 NEW -->
              <span v-if="unbackedOf(item.path)" class="tag-off" title="这一页调用的接口后端还没有">未接入</span>
              <span v-else-if="item.tag" class="tag-new">{{ item.tag }}</span>
            </button>
          </div>
          <div class="panel-foot">
            <div class="mini-card">
              <div class="t"><span>当前版本</span><span class="mono">v{{ version }}</span></div>
              <div class="v">Aurora Preview</div>
              <div class="meter"><i /></div>
            </div>
          </div>
        </aside>
        <div class="panel-scrim" aria-hidden="true" @click="panelOpen = false" />

        <!-- main -->
        <div class="main">
          <header class="topbar">
            <button
              type="button"
              class="icon-btn panel-toggle"
              title="展开或收起导航"
              aria-label="展开或收起导航"
              aria-controls="shell-panel"
              :aria-expanded="panelOpen"
              @click="panelOpen = !panelOpen"
            >
              <MenuOutline />
            </button>
            <button
              type="button"
              class="mtop-brand"
              aria-label="打开全部功能"
              aria-haspopup="dialog"
              :aria-expanded="navOpen"
              @click="openNav"
            >
              D
            </button>
            <div class="crumb">
              <span class="c1">{{ crumbTop }}</span>
              <span class="sep">/</span>
              <b>{{ pageTitle }}</b>
            </div>
            <button
              ref="searchBtn"
              type="button"
              class="searchbtn"
              aria-label="搜索页面、域名、服务商"
              aria-haspopup="dialog"
              :aria-expanded="paletteOpen"
              @click="openPalette"
            >
              <SearchOutline />
              <span>搜索页面、域名、服务商…</span>
              <span class="kbd">⌘K</span>
            </button>
            <div class="top-actions">
              <span class="status-pill"><i class="pulse" /><span>系统在线</span></span>
              <button
                type="button"
                class="icon-btn"
                :title="isDark ? '切换到浅色主题' : '切换到深色主题'"
                :aria-label="isDark ? '切换到浅色主题' : '切换到深色主题'"
                @click="toggleTheme"
              >
                <SunnyOutline v-if="isDark" />
                <MoonOutline v-else />
              </button>
              <button
                type="button"
                class="icon-btn"
                :class="{ 'is-active': route.path.startsWith('/v2/alerts') }"
                title="告警中心"
                aria-label="告警中心"
                @click="goPath('/v2/alerts')"
              >
                <NotificationsOutline />
                <i class="badge" />
              </button>
              <AuroraMenu label="账户菜单" :options="userOptions" @select="onUserSelect">
                <div class="top-avatar">{{ initial }}</div>
              </AuroraMenu>
            </div>
          </header>

          <div class="viewport">
            <!-- 当前页的接口后端还没有时，在内容上方说一句。
                 不靠每个页面自己写：那是 19 处重复，而且总有人漏。
                 不写的话，用户看到的是「暂无数据」——那是在把「没做」说成「没有」。 -->
            <div v-if="unbackedHere" class="unbacked-bar">
              <span class="ub-dot" />
              <b>这一页还没接后端</b>
              <span class="ub-warn">下面的操作暂时不会生效</span>
              <span class="ub-note">{{ unbackedHere.note }}</span>
            </div>
            <router-view />
          </div>

          <nav class="bottomnav" aria-label="主导航">
            <button
              type="button"
              class="bnav"
              :class="{ on: activeSection.key === 'overview' }"
              :aria-current="activeSection.key === 'overview' ? 'page' : undefined"
              @click="goPath('/v2/overview')"
            >
              <GridOutline /><span>概览</span>
            </button>
            <button
              type="button"
              class="bnav"
              :class="{ on: activeSection.key === 'assets' }"
              :aria-current="activeSection.key === 'assets' ? 'page' : undefined"
              @click="goPath('/v2/domains')"
            >
              <LayersOutline /><span>资产</span>
            </button>
            <button
              type="button"
              class="bnav"
              :class="{ on: activeSection.key === 'providers' }"
              :aria-current="activeSection.key === 'providers' ? 'page' : undefined"
              @click="goPath('/v2/providers')"
            >
              <ServerOutline /><span>服务商</span>
            </button>
            <button
              type="button"
              class="bnav"
              :class="{ on: activeSection.key === 'automation' }"
              :aria-current="activeSection.key === 'automation' ? 'page' : undefined"
              @click="goPath('/v2/tasks')"
            >
              <FlashOutline /><span>任务</span>
            </button>
            <button
              ref="navBtn"
              type="button"
              class="bnav"
              :class="{ on: navTabActive || navOpen }"
              :aria-current="navTabActive ? 'page' : undefined"
              aria-label="全部功能"
              aria-haspopup="dialog"
              :aria-expanded="navOpen"
              @click="openNav"
            >
              <AppsOutline /><span>全部</span>
            </button>
          </nav>
        </div>

        <!-- command palette -->
        <div
          v-if="paletteOpen"
          class="overlay palette show"
          role="dialog"
          aria-modal="true"
          aria-label="页面与功能搜索"
          @click.self="closePalette"
        >
          <div class="cmd">
            <div class="cmd-input">
              <SearchOutline />
              <input
                ref="cmdInput"
                v-model="cmdQuery"
                placeholder="搜索页面或功能…"
                aria-label="搜索页面或功能"
                role="combobox"
                aria-expanded="true"
                aria-controls="cmd-list"
                aria-autocomplete="list"
                :aria-activedescendant="cmdFlat.length ? `cmd-opt-${cmdIndex}` : undefined"
                @keydown.esc="closePalette"
                @keydown.down.prevent="moveCmd(1)"
                @keydown.up.prevent="moveCmd(-1)"
                @keydown.enter.prevent="runCmd"
              />
              <span class="kbd">ESC</span>
            </div>
            <div id="cmd-list" ref="cmdList" class="cmd-list" role="listbox" aria-label="页面与功能">
              <template v-for="group in cmdGroups" :key="group.label">
                <div v-if="group.items.length" class="cmd-group" role="presentation">{{ group.label }}</div>
                <div
                  v-for="item in group.items"
                  :id="`cmd-opt-${item.gi}`"
                  :key="item.path"
                  class="cmd-item"
                  :class="{ on: item.gi === cmdIndex }"
                  role="option"
                  :aria-selected="item.gi === cmdIndex"
                  @mouseenter="cmdIndex = item.gi"
                  @click="go(item, true)"
                >
                  <component :is="item.icon" />
                  {{ item.label }}
                  <span class="k">↵</span>
                </div>
              </template>
              <div v-if="!cmdGroups.some((g) => g.items.length)" class="cmd-empty">
                <SearchOutline />
                <b>没有匹配的页面</b>
                <span>换一个页面名称或关键词试试，按 Esc 关闭</span>
              </div>
            </div>
          </div>
        </div>

        <MobileNav v-model:open="navOpen" />
        <ToastHost />
    </div>
  </div>
</template>

<script setup lang="ts">
import AuroraMenu from './components/AuroraMenu.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  GridOutline,
  LayersOutline,
  ServerOutline,
  FlashOutline,
  SearchOutline,
  SunnyOutline,
  MoonOutline,
  NotificationsOutline,
  MenuOutline,
  AppsOutline,
} from '@vicons/ionicons5';
import { SECTIONS, sectionOf, isNavItemActive, type NavItem } from './nav';
import { unbackedOf } from './unbacked';
import { applyMode, readMode, type ThemeMode } from '../theme-mode';
import { api } from '../api';
import { useAuthStore } from '../stores/auth';
import { mountAuroraCss, releaseAuroraCss } from './inject';
import ToastHost from './components/ToastHost.vue';
import MobileNav from './components/MobileNav.vue';
import TopProgress from './components/TopProgress.vue';
import { toast as pushToast } from './toast';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const version = __APP_VERSION__;

/* 样式按引用计数注入：入口页也用同一份，最后一个卸载的人才移除 */
mountAuroraCss();

/* 当前路由对应的缺口说明；没有就不渲染提示条 */
const unbackedHere = computed(() => unbackedOf(route.path));

const mode = ref<ThemeMode>(readMode());
const isDark = computed(() => mode.value === 'dark');
function toggleTheme() {
  const next: ThemeMode = isDark.value ? 'light' : 'dark';
  mode.value = next;
  applyMode(next);
}

// 偏好页改主题时派发事件，壳层同步 mode，避免两边各存一份状态
function onThemeEvent(e: Event) {
  const v = (e as CustomEvent).detail;
  if (v === 'dark' || v === 'light') {
    mode.value = v;
    applyMode(v);
  }
}

const panelOpen = ref(false);
const paletteOpen = ref(false);
const navOpen = ref(false);
const navBtn = ref<HTMLButtonElement | null>(null);
const cmdQuery = ref('');
const cmdInput = ref<HTMLInputElement | null>(null);
const searchBtn = ref<HTMLButtonElement | null>(null);

const summary = ref({ domains: 0, accounts: 0, cdnDomains: 0 });
const summaryPending = ref(true);
const user = computed(() => auth.user);
const initial = computed(() => String(user.value?.username || 'A').slice(0, 1).toUpperCase());

const activeSection = computed(() => sectionOf(route.path, route.query.section as string | undefined));
const pageTitle = computed(() => String(route.meta.title || activeSection.value.title));
/* 面包屑第一段默认取所在分区；404 这类不属于任何分区的页面用 meta.crumb 覆盖，
   否则会显示成「概览 / 页面不存在」 */
const crumbTop = computed(() => String((route.meta as any).crumb || activeSection.value.label));

const userOptions = [
  { label: '偏好设置', key: 'preferences' },
  { label: '我的安全', key: 'security' },
  { label: '', key: 'divider', type: 'divider' },
  { label: '退出登录', key: 'logout', danger: true },
];

function onUserSelect(key: string) {
  if (key === 'preferences') router.push('/v2/preferences');
  else if (key === 'security') router.push('/v2/account/security');
  else if (key === 'logout') {
    auth.logout();
    router.push('/login');
  }
}

function isActive(item: NavItem) {
  return isNavItemActive(route, item);
}

/* 底栏固定 4 个常用分区；其它分区（观测 / 系统）都在「全部功能」里，此时底栏最后一项保持选中 */
const navTabActive = computed(() => !['overview', 'assets', 'providers', 'automation'].includes(activeSection.value.key));

let navTrigger: HTMLElement | null = null;
function openNav(e?: Event) {
  navTrigger = (e?.currentTarget as HTMLElement | null) || navBtn.value;
  navOpen.value = true;
}

/* 关闭「全部功能」后焦点回到触发它的按钮（底栏「全部」或左上角品牌键） */
watch(navOpen, (open) => {
  if (!open) {
    const back = navTrigger || navBtn.value;
    nextTick(() => back?.focus());
    navTrigger = null;
  }
});

function countFor(item: NavItem): number | string {
  if (item.label === '域名') return summary.value.domains || '';
  if (item.label === '站点') return summary.value.cdnDomains || '';
  return '';
}

function go(item: NavItem, fromPalette = false) {
  panelOpen.value = false;
  if (fromPalette) paletteOpen.value = false;
  router.push(item.path);
}

function goPath(path: string) {
  panelOpen.value = false;
  router.push(path);
}

function onRail(s: (typeof SECTIONS)[number]) {
  const first = s.items[0];
  if (first) router.push(first.path);
  if (window.innerWidth <= 980) panelOpen.value = true;
}

/**
 * 命令面板的结果。
 *
 * gi 是「在整张结果表里的序号」——分组只是为了好读，键盘只认一条扁平的列表。
 * 没有它，↑↓ 就得跨组算，按回车还得先猜自己在第几组。
 */
const cmdGroups = computed(() => {
  const q = cmdQuery.value.trim().toLowerCase();
  const match = (i: NavItem) => !q || i.label.toLowerCase().includes(q) || i.path.toLowerCase().includes(q);
  const groups = [
    { label: '跳转', items: SECTIONS.flatMap((s) => s.items).filter(match).slice(0, 9) },
    {
      label: '快捷操作',
      items: [
        { label: '接入服务商', path: '/v2/providers', icon: ServerOutline },
        { label: '添加解析', path: '/v2/domains', icon: GridOutline },
      ].filter(match),
    },
  ];
  let n = 0;
  return groups.map((g) => ({ ...g, items: g.items.map((it) => ({ ...it, gi: n++ })) }));
});

const cmdFlat = computed(() => cmdGroups.value.flatMap((g) => g.items));
const cmdIndex = ref(0);
const cmdList = ref<HTMLElement | null>(null);

/* 改了关键词，高亮回到第一条：否则输入「证书」后还停在上一次的第 5 行 */
watch(cmdQuery, () => {
  cmdIndex.value = 0;
});

function moveCmd(d: number) {
  const n = cmdFlat.value.length;
  if (!n) return;
  cmdIndex.value = (cmdIndex.value + d + n) % n;
  nextTick(() => cmdList.value?.querySelector('.cmd-item.on')?.scrollIntoView({ block: 'nearest' }));
}

function runCmd() {
  const item = cmdFlat.value[cmdIndex.value];
  if (item) go(item, true);
}

function openPalette() {
  cmdQuery.value = '';
  cmdIndex.value = 0;
  paletteOpen.value = true;
  setTimeout(() => cmdInput.value?.focus(), 80);
}

/* Esc / 点遮罩关闭时把焦点还给搜索按钮，键盘用户不至于掉回页面开头 */
function closePalette() {
  if (!paletteOpen.value) return;
  paletteOpen.value = false;
  nextTick(() => searchBtn.value?.focus());
}

/* 页面还能通过 ref 调 shell.toast()，内部走全站唯一那套提示 */
function toast(text: string) {
  pushToast(text);
}

watch(
  () => route.fullPath,
  () => {
    paletteOpen.value = false;
  },
);

/**
 * 遮罩打开时锁住背后的滚动。
 *
 * 抽屉与弹窗是各页自己渲染的（`<div class="overlay show">`），壳层拿不到它们的状态，
 * 所以这里只观察 DOM：有任何 `.overlay.show` 就给根节点挂 `ov-lock`，最后一个关掉时摘掉。
 * 用 class 而不是写 `body.style.overflow`，是为了不和组件内部的锁打架——
 * 谁先关都不影响，最终以「屏幕上还有没有遮罩」为准。
 */
let overlayObserver: MutationObserver | null = null;
let overlayTick = 0;

function syncOverlayLock() {
  const any = !!document.querySelector('.overlay.show');
  document.documentElement.classList.toggle('ov-lock', any);
}

function startOverlayWatch() {
  if (overlayObserver) return;
  overlayObserver = new MutationObserver(() => {
    // 一帧内多次 DOM 变化只量一次
    if (overlayTick) return;
    overlayTick = window.requestAnimationFrame(() => {
      overlayTick = 0;
      syncOverlayLock();
    });
  });
  overlayObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
  syncOverlayLock();
}

function stopOverlayWatch() {
  overlayObserver?.disconnect();
  overlayObserver = null;
  document.documentElement.classList.remove('ov-lock');
}

function onKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette();
  }
  if (e.key === 'Escape') {
    if (paletteOpen.value) {
      closePalette();
      return;
    }
    panelOpen.value = false;
    /*
     * 手写抽屉的 Esc 兜底。
     * 九个页面还留着 `overlay + aside.drawer` 的写法，它们自己没绑 keydown，
     * 按 Esc 只能干等着。这里替它们点一次遮罩——各页 `@click.self` 的关闭逻辑
     * 该怎么走还怎么走（包括「保存中不许关」这种判断），不另写一套。
     * AuroraDrawer 的遮罩带 data-esc，由组件自己处理，这里跳过。
     */
    const ov = document.querySelector<HTMLElement>('.overlay.show:not([data-esc])');
    if (ov) ov.click();
  }
}

const routeLoading = ref(false);
let stopBefore: (() => void) | null = null;
let stopAfter: (() => void) | null = null;
let stopError: (() => void) | null = null;

let prevOverflow = '';
onMounted(async () => {
  // 路由切换时的顶部进度条（延迟 160ms 显示，快切不闪）
  stopBefore = router.beforeEach((to, from) => {
    if (to.fullPath !== from.fullPath) routeLoading.value = true;
  });
  stopAfter = router.afterEach(() => {
    routeLoading.value = false;
  });
  stopError = router.onError(() => {
    routeLoading.value = false;
  });
  window.addEventListener('keydown', onKey);
  startOverlayWatch();
  window.addEventListener('aurora:theme', onThemeEvent);
  prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  try {
    const res = await api<any>('GET', '/dashboard/summary');
    if (res.code === 0 && res.data) summary.value = { ...summary.value, ...res.data };
  } catch {
    /* 概览计数失败不阻塞壳层 */
  } finally {
    summaryPending.value = false;
  }
});

onBeforeUnmount(() => {
  stopBefore?.();
  stopAfter?.();
  stopError?.();
  stopOverlayWatch();
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('aurora:theme', onThemeEvent);
  document.body.style.overflow = prevOverflow;
  releaseAuroraCss();
});

// 供子页面调用（例如服务商页提示）
defineExpose({ toast });
</script>
