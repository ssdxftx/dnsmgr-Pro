<template>
  <div class="tstack" role="status" aria-live="polite">
    <TransitionGroup name="tpop">
      <button
        v-for="item in toastState.items"
        :key="item.id"
        type="button"
        class="titem"
        :class="`t-${item.kind}`"
        @click="dismissToast(item.id)"
      >
        <i class="tdot" aria-hidden="true"></i>
        <span class="ttx">{{ item.text }}</span>
      </button>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
/**
 * 提示的渲染端。状态在 `toast.ts`，这里只负责画。
 * 两个宿主：`AuroraShell`（控制台内）与 `AuthLayout`（登录/注册/安装）。
 * 自带样式，不依赖 aurora.css，所以认证页也能直接用。
 */
import { dismissToast, toastState } from '../toast';
</script>

<style scoped>
.tstack {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  z-index: 120;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  /* 容器本身不吃点击，只有药丸可点 */
  pointer-events: none;
  width: max-content;
  max-width: min(92vw, 460px);
}

.titem {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 9px 15px 9px 13px;
  /* 深色玻璃药丸：跟侧栏卡片同一套语言。
     早先用「反色」（深色主题下白底黑字），一条白块压在深色页面上刺眼；
     只调暗又会在深色列表里「沉下去」，所以靠边框亮度 + 大阴影把它托起来 */
  border: 1px solid color-mix(in srgb, var(--text, #fff) 16%, transparent);
  border-radius: 99px;
  background: color-mix(in srgb, var(--surface-3, #1c2027) 94%, var(--text, #fff) 6%);
  color: var(--text, #fff);
  backdrop-filter: blur(12px);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.45;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 12px 32px -12px rgba(0, 0, 0, 0.55);
  transition:
    transform var(--press-dur, 110ms) var(--press-ease, cubic-bezier(0.2, 0.7, 0.3, 1)),
    opacity var(--dur-1, 140ms) var(--ease, ease);
}
.titem:active {
  transform: scale(var(--press-scale, 0.97));
}

.ttx {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tdot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-2, #b6bdc7);
}

/* 类型靠圆点颜色区分，药丸本身不变色——变了就抢眼，反而像报错弹窗 */
.t-ok .tdot {
  background: var(--ok, #3ddc97);
  opacity: 1;
}
.t-warn .tdot {
  background: var(--warn, #f5b544);
  opacity: 1;
}
.t-danger .tdot {
  background: var(--danger, #ff5d5d);
  opacity: 1;
}
.t-danger {
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--danger, #ff5d5d) 55%, transparent),
    0 12px 32px -12px rgba(0, 0, 0, 0.55);
}

.tpop-enter-active,
.tpop-leave-active {
  transition:
    opacity var(--dur-1, 140ms) var(--ease, ease),
    transform var(--dur-2, 220ms) var(--press-ease, cubic-bezier(0.2, 0.7, 0.3, 1));
}
.tpop-enter-from,
.tpop-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.97);
}
/* 离场时脱离文档流，避免剩余药丸跳动 */
.tpop-leave-active {
  position: absolute;
}

@media (max-width: 560px) {
  .tstack {
    bottom: calc(76px + env(safe-area-inset-bottom, 0px));
    max-width: 94vw;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tpop-enter-active,
  .tpop-leave-active {
    transition-duration: 0.01ms;
  }
}
</style>
