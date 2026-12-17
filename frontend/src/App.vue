<template>
  <router-view />
</template>

<script setup lang="ts">
/**
 * 第 77 阶段之前，这里挂着五层 naive-ui provider：
 *   NConfigProvider（主题 + 主题覆盖 + 语言包）
 *     └ NGlobalStyle（往 body 写底色、字体、盒模型）
 *        └ NMessageProvider
 *           └ NDialogProvider
 *              └ router-view
 *
 * 但 v2 页面里已经没有任何 naive 组件了（第 65～76 阶段陆续换成了自绘的
 * ToastHost / AuroraMenu / AppModal / AuroraDrawer），useMessage / useDialog
 * 也早就是 0 处使用。这五层只剩两个副作用：
 *   · NGlobalStyle 往 body 写一遍 base.css 里已经写过的样式
 *   · 主题覆盖对象拖着一个 272 行的映射表，只为了让一个不存在的组件库变好看
 *
 * 所以整块拆掉，根组件只剩路由出口。
 * 文档级样式由 styles/base.css 负责，主题属性由 main.ts 里的 applyMode() 写。
 */
</script>
