<template>
  <section class="view is-active nf">
    <div class="nf-wrap">
      <div class="nf-code">404</div>
      <h1>这个地址没有对应页面</h1>
      <p class="nf-sub">
        控制台里没有 <code>{{ path }}</code> 这一页。可能是链接过期、手打时拼错了一个字符，
        或者这一版还没做出来。
      </p>

      <div class="nf-path">
        <span class="k">请求路径</span>
        <b class="mono">{{ path }}</b>
        <button class="nf-copy" type="button" :disabled="copied" :aria-label="copied ? '路径已复制' : '复制请求路径'" @click="copy">
          {{ copied ? '已复制' : '复制路径' }}
        </button>
      </div>

      <div class="nf-acts">
        <AButton variant="primary" @click="go('/v2/overview')">
          <GridOutline />回到总览
        </AButton>
        <AButton @click="openSearch">
          <SearchOutline />打开页面搜索
          <kbd>⌘K</kbd>
        </AButton>
        <AButton variant="ghost" @click="go('/v2/audit')">
          <ListOutline />查看审计日志
        </AButton>
      </div>

      <div class="nf-hint">
        <InformationCircleOutline />
        <span>
          从旧版控制台存下的书签不用改：<code>/domain</code>、<code>/task</code> 这类老地址会在进入时
          自动翻译到新页面。只有真正不存在的路径才会停在这里。
        </span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * 404 页。
 *
 * 之前那条通配路由直接 redirect 到总览——用户手打错一个字符，
 * 或者收藏的链接指向一个已改名的页面，会被静默丢回首页，看不出发生过什么，
 * 只会觉得「我刚才点的那个东西怎么没了」。
 *
 * 这里把路径原样显示出来，并给三条出口。旧地址翻译仍然由 `lib/v2map.ts` 负责，
 * 所以只有真的不存在时才会到这一页。
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { GridOutline, InformationCircleOutline, ListOutline, SearchOutline } from '@vicons/ionicons5';
import AButton from '../components/AButton.vue';
import { toast } from '../toast';

const route = useRoute();
const router = useRouter();
const copied = ref(false);

const path = computed(() => route.fullPath || route.path);

let copyTimer: number | undefined;

async function copy() {
  if (copied.value) return;
  try {
    await navigator.clipboard.writeText(path.value);
    copied.value = true;
    toast.ok('请求路径已复制');
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => (copied.value = false), 1600);
  } catch {
    toast.warn('浏览器不允许写剪贴板，请手动选中路径后复制');
  }
}

/** 命令面板挂在壳层上，用同一个快捷键信令打开，避免这里再维护一份搜索逻辑 */
function openSearch() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
  toast.info('已打开页面搜索，输入页面名称或关键词');
}

function go(to: string) {
  router.push(to);
}

onBeforeUnmount(() => window.clearTimeout(copyTimer));
</script>

<style scoped>
/* .view.is-active{display:block} 权重更高，这里必须同样带上 .view.is-active 才能居中 */
.view.nf.is-active {
  display: grid;
  place-items: center;
  min-height: calc(100dvh - 220px);
}
.nf-wrap {
  width: min(560px, 100%);
  text-align: left;
}

.nf-code {
  font-family: var(--font-display, inherit);
  font-size: 64px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.03em;
  color: var(--text-4);
  opacity: 0.5;
}

h1 {
  margin: 14px 0 0;
  font-size: 22px;
  font-weight: 600;
  color: var(--text);
  line-height: 1.35;
}

.nf-sub {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-3);
}

code {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.92em;
  padding: 1px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
}

.nf-path {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 18px;
  padding: 11px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r-md, 12px);
  background: var(--surface-2);
}
.nf-path .k {
  flex: 0 0 auto;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--text-4);
  font-family: var(--font-mono, ui-monospace, monospace);
}
.nf-path b {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text);
}
.mono {
  font-family: var(--font-mono, ui-monospace, monospace);
}
.nf-copy {
  flex: 0 0 auto;
  border: 0;
  background: transparent;
  color: var(--text-3);
  font-family: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.nf-copy:hover:not(:disabled) {
  color: var(--accent);
}
.nf-copy:disabled {
  color: var(--text-4);
  cursor: default;
}

.nf-acts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
}
.nf-acts kbd {
  margin-left: 4px;
  padding: 1px 4px;
  border-radius: 4px;
  border: 1px solid var(--line-2);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  color: var(--text-4);
}

.nf-hint {
  display: flex;
  gap: 8px;
  margin-top: 22px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-3);
}
.nf-hint svg {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  margin-top: 2px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.7;
}

@media (max-width: 560px) {
  .nf-code {
    font-size: 48px;
  }
  h1 {
    font-size: 19px;
  }
  .nf-acts .btn {
    flex: 1 1 auto;
    justify-content: center;
  }
}
</style>
