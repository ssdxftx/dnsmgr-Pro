<template>
  <section class="view is-active" data-view="chains">
    <div class="ch">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Automation / Chains</div>
          <h1>依赖编排</h1>
          <p>
            证书签下来才部署、解析生效才刷缓存——这些顺序以前靠人记，漏一步就是「配置改了但没生效」。
            写成链之后，谁在等谁、卡在第几步，一眼能看见。
          </p>
        </div>
        <div class="page-actions">
          <AButton :loading="loading" :disabled="loading" @click="load()">
            <RefreshOutline />{{ loading ? '同步中…' : '刷新' }}
          </AButton>
          <AButton variant="primary" @click="openEdit()"><AddOutline />新建链</AButton>
        </div>
      </div>

      <!-- ============ 结论 ============ -->
      <div class="ch-brief" :class="brief.tone">
        <div class="ch-brief-ico">
          <WarningOutline v-if="brief.tone === 'danger'" />
          <TimeOutline v-else-if="brief.tone === 'warn'" />
          <CheckmarkCircleOutline v-else />
        </div>
        <div class="ch-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button v-if="brief.tone !== 'ok'" class="btn btn-sm ch-brief-go" @click="filter = 'bad'">
          只看没跑完的<ChevronForwardOutline />
        </button>
      </div>

      <!-- ============ 数字 ============ -->
      <div class="kpi-row">
        <div class="kpi accent">
          <div class="l"><GitBranchOutline /><span class="full">依赖链</span><span class="short">链</span></div>
          <div class="v tnum">{{ chains.length }}</div>
          <div class="d">{{ enabledCount }} 条启用 · {{ chains.length - enabledCount }} 条没开</div>
        </div>
        <div class="kpi">
          <div class="l"><TimeOutline /><span class="full">在等上游</span><span class="short">等待</span></div>
          <div class="v tnum" :style="{ color: waitingSteps ? 'var(--warn)' : undefined }">{{ waitingSteps }}</div>
          <div class="d">{{ waitingSteps ? `最长已等 ${sinceText(longestWait)}` : '没有步骤在等' }}</div>
        </div>
        <div class="kpi" :class="{ 'kpi-danger': blockedSteps > 0 }">
          <div class="l"><LockClosedOutline /><span class="full">没执行</span><span class="short">未跑</span></div>
          <div class="v tnum">{{ blockedSteps }}</div>
          <div class="d">{{ blockedSteps ? '上游没给出结果，这些步骤一步也没跑' : '所有该跑的步骤都跑了' }}</div>
        </div>
        <div class="kpi">
          <div class="l"><CheckmarkDoneOutline /><span class="full">最近轮次</span><span class="short">通过</span></div>
          <div class="v tnum">{{ passRate }}<small>%</small></div>
          <div class="d">{{ passInfo }}</div>
        </div>
      </div>

      <!-- ============ 工具行 ============ -->
      <div class="ch-bar">
        <div class="seg">
          <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">
            {{ f.label }}<em v-if="f.key !== 'all'">{{ filterCount(f.key) }}</em>
          </button>
        </div>
        <div class="ch-search">
          <SearchOutline />
          <input v-model="kw" placeholder="搜链名、步骤或域名" />
          <button v-if="kw" title="清除" @click="kw = ''"><CloseOutline /></button>
        </div>
        <span class="ch-count">{{ list.length }} 条链 · {{ totalSteps }} 个步骤</span>
      </div>

      <!-- ============ 列表 ============ -->
      <div v-if="loading" class="ch-list ch-list--mirror" aria-busy="true" aria-label="正在加载依赖链">
        <div v-for="i in 3" :key="i" class="ch-card ch-card--mirror">
          <header class="ch-head">
            <span class="sk-b ch-m-no" />
            <div class="ch-name">
              <span class="sk-b ch-m-title" />
              <span class="sk-b ch-m-note" />
            </div>
            <span class="sk-b ch-m-trig" />
            <span class="sk-b ch-m-pill" />
          </header>
          <div class="ch-flow">
            <div v-for="j in 3" :key="j" class="ch-step">
              <div class="ch-node"><span class="ch-node-dot" /></div>
              <div class="ch-box ch-box--mirror">
                <span class="sk-b ch-m-boxname" />
                <span class="sk-b ch-m-boxline" />
                <span class="sk-b ch-m-boxline short" />
              </div>
            </div>
          </div>
          <footer class="ch-foot">
            <div class="ch-say"><span class="sk-b ch-m-say" /><span class="sk-b ch-m-say2" /></div>
            <span class="sk-b ch-m-btn" />
          </footer>
        </div>
      </div>

      <div v-else-if="!list.length" class="empty-state">
        <GitBranchOutline />
        <div>{{ chains.length ? '没有匹配的链' : '还没有依赖链' }}</div>
        <span>{{ chains.length ? '换个筛选条件或关键词' : '把「签证书 → 部署 → 刷缓存」写成一条链，顺序就不用再靠人记' }}</span>
        <AButton v-if="!chains.length" size="sm" @click="openEdit()">新建第一条链</AButton>
        <AButton v-else size="sm" @click="clearFilter">清空筛选</AButton>
      </div>

      <div v-else class="ch-list">
        <article
          v-for="c in list"
          :key="c.id"
          class="ch-card"
          :class="[chainStateOf(c), { off: !c.enabled, hot: chainStateOf(c) === 'stuck' }]"
        >
          <header class="ch-head">
            <span class="ch-no mono">{{ String(c.id).padStart(2, '0') }}</span>
            <div v-row class="ch-name" @click="openChain(c)">
              <h3>
                {{ c.name }}
                <span v-if="c.after" class="ch-after">接在 #{{ c.after }} 之后</span>
              </h3>
              <p>{{ c.note }}</p>
            </div>
            <div class="ch-trig" :class="c.trigger">
              <span class="ch-tdot" />
              <div>
                <b>{{ c.triggerText }}</b>
                <em>{{ TRIGGER_META[c.trigger].label }}</em>
              </div>
            </div>
            <span class="ch-pill" :class="CHAIN_STATE[chainStateOf(c)].tone">
              <i />{{ CHAIN_STATE[chainStateOf(c)].label }}
            </span>
            <button class="ch-hist" @click="openChain(c)">历史<ChevronForwardOutline /></button>
          </header>

          <div class="ch-flow">
            <div
              v-for="(s, i) in c.steps"
              :key="s.key"
              class="ch-step"
              :class="[s.state, { first: i === 0, last: i === c.steps.length - 1 }]"
            >
              <div class="ch-node">
                <span class="ch-node-dot"><component :is="stateIcon(s.state)" /></span>
              </div>
              <button class="ch-box" :class="{ flat: !c.enabled }" @click="openStep(c, i)">
                <span class="ch-box-top">
                  <span class="ch-box-kind"><component :is="stepIcon(s)" /></span>
                  <b class="ch-box-name">{{ s.label }}</b>
                  <span
                    v-if="i > 0 && (s.state === 'done' || s.state === 'running')"
                    class="ch-box-gate"
                    :class="s.gate"
                    :title="`上游${gateText(s.gate)}才继续`"
                  >{{ gateShort(s.gate) }}</span>
                </span>
                <span class="ch-box-target">{{ s.target || '—' }}</span>
                <span class="ch-box-line">
                  <template v-if="s.state === 'failed'">
                    <b class="bad">{{ shortTime(s.endedAt) }} 失败</b> · {{ durationText(s.ms) }}
                  </template>
                  <template v-else-if="s.state === 'running'">
                    <b class="live">进行中</b> · 已 {{ sinceText(s.waitedMin) }}
                  </template>
                  <template v-else-if="s.state === 'waiting'">
                    等上游<template v-if="s.waitedMin !== undefined"> · 已等 {{ sinceText(s.waitedMin) }}</template>
                  </template>
                  <template v-else-if="s.state === 'blocked'">上游没成功，没执行</template>
                  <template v-else-if="s.state === 'skipped'">条件不满足，跳过</template>
                  <template v-else-if="s.state === 'done'">
                    {{ shortTime(s.endedAt) }} 完成<template v-if="s.ms"> · {{ durationText(s.ms) }}</template>
                  </template>
                  <template v-else>未开始</template>
                </span>
              </button>
            </div>
          </div>

          <footer class="ch-foot">
            <div class="ch-say">
              <b>{{ headOf(c).title }}</b>
              <span :title="headOf(c).sub">{{ headOf(c).sub }}</span>
            </div>
            <div class="ch-acts">
              <button v-if="stuckOf(c)" class="btn btn-sm" @click="openStep(c, stuckOf(c)!.index)">
                看卡点
              </button>
              <AButton
                size="sm"
                variant="ghost"
                :loading="runningId === c.id"
                :disabled="runningId === c.id || !c.steps.length"
                @click="runChain(c)"
              >
                <PlayOutline />{{ runningId === c.id ? '执行中' : '跑一轮' }}
              </AButton>
              <AuroraMenu :options="menuOf(c)" @select="(k: string) => onMenu(String(k), c)">
                <button class="btn btn-sm btn-ghost ch-dots" title="更多"><EllipsisHorizontalOutline /></button>
              </AuroraMenu>
            </div>
          </footer>
        </article>
      </div>

      <!-- ============ 放行记录 ============ -->
      <div v-if="releases.length" class="ch-releases">
        <div class="ch-sec">
          <h4><PlayForwardOutline />人工放行记录</h4>
          <span>跳过依赖是允许的，但不能是无痕的——每一条都会写进审计。</span>
        </div>
        <div class="ch-rel-list">
          <div v-for="r in releases.slice(0, 4)" :key="r.id" class="ch-rel">
            <span class="ch-rel-at mono">{{ r.at }}</span>
            <span class="ch-rel-who">{{ r.by }}</span>
            <span class="ch-rel-main">
              <b>{{ r.chainName }}</b> · {{ r.stepLabel }}
              <em>{{ r.reason }}</em>
            </span>
            <span class="ch-rel-after">{{ r.after }}</span>
          </div>
        </div>
      </div>

      <div class="ch-tip">
        <InformationCircleOutline />
        <span>
          链只决定「什么时候开始」，不改变任务本身的调度。任务中心里看到的时间仍然按各自周期跑；
          如果一条任务被链引用，它的下一次运行会由链来触发。
        </span>
      </div>
    </div>

    <!-- ============ 步骤抽屉 ============ -->
    <AuroraDrawer
      v-if="step"
      :show="true"
      size="lg"
      :meta="`${step.chain.name} · 第 ${step.index + 1} / ${step.chain.steps.length} 步`"
      :title="step.step.label"
      :subtitle="step.step.target"
      :tone="drawerTone(step.step.state)"
      @update:show="(v: boolean) => !v && (step = null)"
    >
      <template #icon><component :is="stepIcon(step.step)" /></template>
      <template #tags>
        <span class="ch-pill sm" :class="STEP_STATE[step.step.state].tone">{{ STEP_STATE[step.step.state].label }}</span>
      </template>
          <div class="ch-note" :class="STEP_STATE[step.step.state].tone">
            <b>{{ stepExplain(step).title }}</b>
            <span>{{ stepExplain(step).sub }}</span>
          </div>

          <div class="ch-block">
            <h4>这一步发生了什么</h4>
            <div class="ch-kv">
              <div><span>开始</span><b class="mono">{{ step.step.startedAt || '—' }}</b></div>
              <div><span>结束</span><b class="mono">{{ step.step.endedAt || (step.step.state === 'running' ? '还在跑' : '—') }}</b></div>
              <div><span>耗时</span><b>{{ durationText(step.step.ms) }}</b></div>
              <div><span>条件</span><b>{{ step.index === 0 ? '链的起点' : gateText(step.step.gate) + '继续' }}</b></div>
            </div>
            <p v-if="step.step.note" class="ch-note-line">{{ step.step.note }}</p>
            <p v-if="step.step.why" class="ch-note-line bad">{{ step.step.why }}</p>
          </div>

          <div v-if="step.step.artifact" class="ch-block">
            <h4>它产出了什么</h4>
            <div class="ch-artifact">
              <span>{{ step.step.artifact.label }}</span>
              <b class="mono">{{ step.step.artifact.value }}</b>
            </div>
            <p class="ch-hint">下一步拿到的就是这个值。上游失败时，下游没有值可用——所以它不会跑。</p>
          </div>

          <div class="ch-block">
            <h4>{{ step.index === 0 ? '谁触发它' : '它在等谁' }}</h4>
            <div v-if="step.index === 0" class="ch-up">
              <span class="ch-up-ico"><FlashOutline /></span>
              <div>
                <b>{{ step.chain.triggerText }}</b>
                <span>{{ step.chain.triggerDetail }}</span>
              </div>
            </div>
            <div v-else class="ch-up" :class="upState">
              <span class="ch-up-ico"><component :is="stateIcon(upstream!.state)" /></span>
              <div>
                <b>第 {{ step.index }} 步 · {{ upstream!.label }}</b>
                <span>{{ upstreamLine }}</span>
              </div>
              <span class="ch-pill sm" :class="STEP_STATE[upstream!.state].tone">{{ STEP_STATE[upstream!.state].label }}</span>
            </div>
            <p class="ch-hint">
              上游最多等 {{ step.step.timeoutMin }} 分钟。到点不会自动放行——链会停在这一步并通知你，因为继续跑多半是在用旧数据。
            </p>
          </div>

          <div class="ch-block">
            <h4>谁在等它 <em>{{ downstream.length }}</em></h4>
            <div v-if="!downstream.length" class="ch-hint">这是最后一步，跑完这条链就结束了。</div>
            <div v-for="(d, i) in downstream" :key="d.key" class="ch-down" :class="d.state">
              <span class="ch-down-no">{{ step.index + 2 + i }}</span>
              <span class="ch-down-name">{{ d.label }}</span>
              <span class="ch-down-state">{{ STEP_STATE[d.state].label }}</span>
            </div>
            <p v-if="downstream.length" class="ch-hint">
              这一步没成功，后面这些步骤一步都不会跑。它们不是「失败」，是「没执行」——两种情况的处理方式完全不同。
            </p>
          </div>

          <div class="ch-block">
            <h4>这一轮的其它步骤</h4>
            <div class="ch-mini">
              <button
                v-for="(s, i) in step.chain.steps"
                :key="s.key"
                class="ch-mini-row"
                :class="[s.state, { on: i === step.index }]"
                @click="openStep(step!.chain, i)"
              >
                <span class="ch-mini-no">{{ i + 1 }}</span>
                <span class="ch-mini-dot" :class="s.state" />
                <span class="ch-mini-name">{{ s.label }}</span>
                <span class="ch-mini-state">{{ STEP_STATE[s.state].label }}</span>
              </button>
            </div>
          </div>

      <template #foot>
        <AButton variant="ghost" class="ch-back" @click="openChain(step.chain)">看整条链</AButton>
        <span class="ch-spacer" />
        <AButton
          v-if="step.step.mode === 'task' && step.step.taskKey"
          @click="goTask(step.step.taskKey)"
        >
          打开任务<ArrowForwardOutline />
        </AButton>
        <AButton v-if="canSkip(step.step)" :loading="busy" :disabled="busy" @click="skipStep">跳过这步</AButton>
        <AButton v-if="canRelease(step.step)" variant="primary" :loading="busy" :disabled="busy" @click="askRelease">
          <PlayForwardOutline />放行
        </AButton>
      </template>
    </AuroraDrawer>

    <!-- ============ 链抽屉 ============ -->
    <AuroraDrawer
      v-if="detail"
      :show="true"
      size="lg"
      :meta="`依赖链 #${detail.id}`"
      :title="detail.name"
      :subtitle="detail.note"
      :tone="drawerTone(chainStateOf(detail))"
      @update:show="(v: boolean) => !v && (detail = null)"
    >
      <template #icon><GitBranchOutline /></template>
      <template #tags>
        <span class="ch-pill sm" :class="CHAIN_STATE[chainStateOf(detail)].tone">{{ CHAIN_STATE[chainStateOf(detail)].label }}</span>
      </template>
          <div class="ch-kv two">
            <div><span>触发</span><b>{{ detail.triggerText }}</b></div>
            <div><span>负责人</span><b>{{ detail.owner }}</b></div>
            <div><span>本轮开始</span><b class="mono">{{ detail.cycle?.startedAt || '从未运行' }}</b></div>
            <div><span>本轮用时</span><b>{{ detail.cycle?.totalMs ? durationText(detail.cycle.totalMs) : chainStateOf(detail) === 'stuck' ? '还没跑完' : '—' }}</b></div>
          </div>
          <p class="ch-hint">{{ detail.triggerDetail }}</p>

          <div class="ch-block">
            <h4>这一轮怎么走的</h4>
            <ol class="ch-tl">
              <li v-for="(s, i) in detail.steps" :key="s.key" :class="s.state">
                <span class="ch-tl-dot"><component :is="stateIcon(s.state)" /></span>
                <div class="ch-tl-body">
                  <b>{{ s.label }}</b>
                  <span>
                    {{ STEP_STATE[s.state].label }}
                    <template v-if="s.ms"> · {{ durationText(s.ms) }}</template>
                    <template v-if="s.note"> · {{ s.note }}</template>
                  </span>
                </div>
                <span class="ch-tl-at mono">{{ shortTime(s.endedAt || s.startedAt) }}</span>
              </li>
            </ol>
          </div>

          <div class="ch-block">
            <h4>最近几轮 <em>{{ detail.history.length }}</em></h4>
            <div v-if="!detail.history.length" class="ch-hint">还没有跑过。启用后第一轮结束会出现在这里。</div>
            <table v-else class="ch-htable">
              <thead>
                <tr><th>开始</th><th>结果</th><th>用时</th><th>卡在</th></tr>
              </thead>
              <tbody>
                <tr v-for="h in detail.history" :key="h.at">
                  <td class="mono">{{ h.at }}</td>
                  <td>
                    <span class="ch-hr" :class="h.result">{{ h.result === 'ok' ? '走完' : h.result === 'partial' ? '带告警' : '中断' }}</span>
                  </td>
                  <td>{{ durationText(h.ms) }}</td>
                  <td>{{ h.diedAt >= 0 ? `第 ${h.diedAt + 1} 步` : '—' }}</td>
                </tr>
              </tbody>
            </table>
            <p v-for="h in detail.history.filter((x) => x.note)" :key="h.at + 'n'" class="ch-hhint">
              {{ h.at }} · {{ h.note }}
            </p>
          </div>

          <div class="ch-block">
            <h4>停下来会影响什么</h4>
            <div class="ch-impact">
              <b>{{ impactText(detail) }}</b>
              <span v-if="impactOf(detail, chains).chains.length">
                下游还有：{{ impactOf(detail, chains).chains.map((x) => x.name).join('、') }}
              </span>
            </div>
          </div>

          <div v-if="releasesFor(detail).length" class="ch-block">
            <h4>被人工放行过</h4>
            <div v-for="r in releasesFor(detail)" :key="r.id" class="ch-rel-mini">
              <span class="mono">{{ r.at }}</span>
              <b>{{ r.stepLabel }}</b>
              <em>{{ r.reason }}</em>
            </div>
          </div>

      <template #foot>
        <AButton variant="ghost" @click="openEdit(detail)"><CreateOutline />编辑</AButton>
        <AButton
          variant="ghost"
          :loading="togglingId === detail.id"
          :disabled="togglingId === detail.id"
          @click="toggleChain(detail)"
        >
          <PauseOutline v-if="detail.enabled" /><PlayOutline v-else />{{ detail.enabled ? '停用' : '启用' }}
        </AButton>
        <span class="ch-spacer" />
        <AButton :loading="runningId === detail.id" :disabled="runningId === detail.id" @click="runChain(detail)">
          <PlayOutline />{{ runningId === detail.id ? '执行中' : '跑一轮' }}
        </AButton>
      </template>
    </AuroraDrawer>

    <!-- ============ 放行确认 ============ -->
    <AppModal
      v-if="releaseCtx"
      title="放行这一步？"
      :subtitle="`${releaseCtx.chain.name} · 第 ${releaseCtx.index + 1} 步`"
      :icon="PlayForwardOutline"
      tone="warn"
      size="sm"
      :busy="busy"

      @close="releaseCtx = null"
    >
      <div class="ch-rmain">{{ releaseCtx.step.label }}</div>
      <div class="ch-rwarn">
        <WarningOutline />
        <span>{{ releaseText }}</span>
      </div>
      <div class="field">
        <label>原因<span class="req">*</span></label>
        <div class="control ch-tacontrol"><textarea v-model="releaseReason" rows="3" placeholder="例如：节点在维护窗口内，先让其余两台更新" /></div>
        <div class="hint">写进链的历史和审计日志，六个月后还会有人看到。</div>
      </div>
      <template #foot>
        <span class="left" />
        <AButton :disabled="busy" @click="releaseCtx = null">取消</AButton>
        <AButton variant="primary" :loading="busy" :disabled="busy || !releaseReason.trim()" @click="doRelease">
          {{ busy ? '处理中' : '确认放行' }}
        </AButton>
      </template>
    </AppModal>

    <!-- ============ 新建 / 编辑 ============ -->
    <AppModal
      v-if="showEdit"
      :title="form.id ? '编辑依赖链' : '新建依赖链'"
      subtitle="一步接一步，每步写清「等什么结果才继续」"
      :icon="GitBranchOutline"
      size="lg"
      :busy="saving"
      :mask-closable="!saving"

      @close="closeEdit"
    >
      <div class="ch-form" @input="touched = true" @change="touched = true">
        <div class="ch-frow">
          <div class="field">
            <label>链的名字<span class="req">*</span></label>
            <div class="control"><input v-model="form.name" placeholder="例如 证书续期全流程" /></div>
          </div>
          <div class="field">
            <label>什么时候开始</label>
            <div class="control">
              <select v-model="form.trigger">
                <option v-for="t in TRIGGERS" :key="t.key" :value="t.key">{{ t.label }}</option>
              </select>
            </div>
          </div>
        </div>

        <div class="field">
          <label>一句话说明</label>
          <div class="control"><input v-model="form.note" placeholder="这条链解决什么问题" /></div>
        </div>

        <div class="field">
          <label>触发条件</label>
          <div class="control"><input v-model="form.triggerText" :placeholder="triggerPlaceholder" /></div>
          <div class="hint">{{ TRIGGER_META[form.trigger as ChainTrigger].note }}。这句会显示在卡片上，写具体些。</div>
        </div>

        <div class="ch-steps-head">
          <h4>步骤 <em>{{ form.steps.length }}</em></h4>
          <AButton size="sm" @click="addStep"><AddOutline />加一步</AButton>
        </div>

        <div v-if="!form.steps.length" class="ch-emptystep">
          还没有步骤。一条链至少要有一步——否则它没有任何可以执行的东西。
        </div>

        <div v-for="(s, i) in form.steps" :key="i" class="ch-es">
          <div class="ch-es-top">
            <span class="ch-es-no">{{ i + 1 }}</span>
            <select class="ch-es-pick" :value="pickValue(s)" @change="onPick(s, $event)">
              <optgroup label="链自己做的事">
                <option v-for="a in ACTIONS" :key="'a' + a.key" :value="'action:' + a.key">{{ a.label }}</option>
              </optgroup>
              <optgroup label="任务中心里的任务">
                <option v-for="t in catalog" :key="t.key" :value="'task:' + t.key">{{ t.label }}</option>
              </optgroup>
            </select>
            <div class="ch-es-tools">
              <button title="上移" :disabled="i === 0" @click="moveStep(i, -1)"><ChevronUpOutline /></button>
              <button title="下移" :disabled="i === form.steps.length - 1" @click="moveStep(i, 1)"><ChevronDownOutline /></button>
              <button title="删除这步" class="del" @click="removeStep(i)"><CloseOutline /></button>
            </div>
          </div>
          <div class="ch-es-bot">
            <input v-model="s.label" class="ch-es-label" placeholder="这一步叫什么" />
            <input v-model="s.target" class="ch-es-target" placeholder="作用对象（可选）" />
            <select v-model="s.gate" class="ch-es-gate" :disabled="i === 0" title="上游什么结果才继续">
              <option value="success">成功后继续</option>
              <option value="partial">成功或部分成功后</option>
              <option value="always">不论结果都继续</option>
            </select>
            <label class="ch-es-time" title="等上游超过这个时间就停下来通知你">
              <input v-model.number="s.timeoutMin" type="number" min="1" max="240" />
              <span>分钟</span>
            </label>
          </div>
          <div v-if="i === 0" class="ch-es-first">第一步是链的起点，没有上游，条件不生效。</div>
        </div>

        <div v-for="(iss, i) in issues" :key="i" class="ch-issue" :class="iss.level">
          <WarningOutline v-if="iss.level === 'error'" />
          <InformationCircleOutline v-else />
          {{ iss.text }}
        </div>
      </div>

      <template #foot>
        <span class="left" />
        <label class="ch-enable">
          <input v-model="form.enabled" type="checkbox" />保存后立即启用
        </label>
        <AButton :disabled="saving" @click="closeEdit">取消</AButton>
        <AButton variant="primary" :loading="saving" :disabled="saving" @click="save">
          {{ saving ? '保存中' : form.id ? '保存' : '创建' }}
        </AButton>
      </template>
    </AppModal>

    <ConfirmDialog
      v-if="pendingDelete"
      danger
      title="删除这条链？"
      :subtitle="pendingDelete.name"
      :message="`链的 ${pendingDelete.steps.length} 个步骤配置会一起删除，任务本身不受影响——它们会回到各自的调度里单独跑。已产生的轮次记录保留。`"
      confirm-text="删除链"
      :busy="busy"
      hint="删除后无法恢复"
      @close="pendingDelete = null"
      @confirm="doDelete"
    />

  </section>
</template>

<script setup lang="ts">
import AButton from '../components/AButton.vue';
import AuroraMenu from '../components/AuroraMenu.vue';
import { toast as appToast } from '../toast';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AddOutline,
  ArrowForwardOutline,
  CheckmarkCircleOutline,
  CheckmarkDoneOutline,
  CheckmarkOutline,
  ChevronDownOutline,
  ChevronForwardOutline,
  ChevronUpOutline,
  CloseOutline,
  CloudUploadOutline,
  CreateOutline,
  DocumentTextOutline,
  DownloadOutline,
  EllipsisHorizontalOutline,
  ExtensionPuzzleOutline,
  FlashOutline,
  GitBranchOutline,
  GlobeOutline,
  InformationCircleOutline,
  LockClosedOutline,
  NotificationsOutline,
  PauseOutline,
  PlayForwardOutline,
  PlayOutline,
  PulseOutline,
  RefreshOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { fetchTasks, KIND_META, type TaskVM } from '../tasks';
import { vSheet } from '../sheet';
import {
  ACTION_META,
  chainHeadline,
  chainStateOf,
  CHAIN_STATE,
  durationText,
  gateShort,
  gateText,
  impactOf,
  sinceText,
  STEP_STATE,
  stuckOf,
  TRIGGER_META,
  validateChain,
  type Chain,
  type ChainIssue,
  type ChainStep,
  type ChainTrigger,
  type StepAction,
  type StepState,
} from '../chains';

const router = useRouter();
const route = useRoute();

const chains = ref<Chain[]>([]);
const releases = ref<any[]>([]);
const loading = ref(false);
const busy = ref(false);
const saving = ref(false);
const runningId = ref(0);
const togglingId = ref(0);

const filter = ref<'all' | 'bad' | 'live' | 'off'>('all');
const kw = ref('');

const step = ref<{ chain: Chain; index: number; step: ChainStep } | null>(null);
const detail = ref<Chain | null>(null);
const releaseCtx = ref<{ chain: Chain; index: number; step: ChainStep } | null>(null);
const releaseReason = ref('');
const pendingDelete = ref<Chain | null>(null);

const showEdit = ref(false);
const form = reactive<any>({ id: 0, name: '', note: '', trigger: 'manual', triggerText: '', triggerDetail: '', enabled: true, steps: [] });
const catalog = ref<{ key: string; label: string; target: string; kind: string }[]>([]);

/** 提示统一走全局 toast：danger / warn / 其它按语义映射，不再维护页内药丸 */
function toast(text: string, tone = 'ok') {
  if (tone === 'danger') appToast.error(text);
  else if (tone === 'warn') appToast.warn(text);
  else appToast.ok(text);
}

const FILTERS = [
  { key: 'all' as const, label: '全部' },
  { key: 'bad' as const, label: '没跑完' },
  { key: 'live' as const, label: '进行中' },
  { key: 'off' as const, label: '未启用' },
];

const TRIGGERS: { key: ChainTrigger; label: string }[] = [
  { key: 'cron', label: '定时触发' },
  { key: 'event', label: '事件触发' },
  { key: 'manual', label: '手动 / Webhook' },
];

const ACTIONS = (Object.keys(ACTION_META) as StepAction[]).map((k) => ({ key: k, label: `动作 · ${ACTION_META[k].label}` }));

/* ---------------- 加载 ---------------- */

async function load(silent = false) {
  if (!silent) loading.value = true;
  try {
    const res = await api<any>('GET', '/chains/overview', undefined, { cache: false });
    const d = res?.data ?? res;
    chains.value = d?.chains || [];
    releases.value = d?.releases || [];
  } catch {
    toast('加载失败，检查后端是否可用', 'danger');
  } finally {
    if (!silent) loading.value = false;
  }
  // 抽屉里引用的对象会随刷新换掉，按 id 重新挂上
  if (step.value) {
    const idx = step.value.index;
    const c = chains.value.find((x) => x.id === step.value!.chain.id);
    step.value = c && c.steps[idx] ? { chain: c, index: idx, step: c.steps[idx] } : null;
  }
  if (detail.value) detail.value = chains.value.find((x) => x.id === detail.value!.id) || null;
}

/* ---------------- 统计 ---------------- */

const enabledCount = computed(() => chains.value.filter((c) => c.enabled).length);
const totalSteps = computed(() => chains.value.reduce((n, c) => n + c.steps.length, 0));
const waitingSteps = computed(() =>
  chains.value.reduce((n, c) => n + c.steps.filter((s) => s.state === 'waiting' || s.state === 'running').length, 0),
);
const blockedSteps = computed(() => chains.value.reduce((n, c) => n + c.steps.filter((s) => s.state === 'blocked').length, 0));

const longestWait = computed(() => {
  let max = 0;
  chains.value.forEach((c) =>
    c.steps.forEach((s) => {
      if ((s.state === 'waiting' || s.state === 'running') && (s.waitedMin || 0) > max) max = s.waitedMin || 0;
    }),
  );
  return max;
});

const passRate = computed(() => {
  const rows = chains.value.flatMap((c) => c.history);
  if (!rows.length) return 100;
  return Math.round((rows.filter((h) => h.result !== 'fail').length / rows.length) * 100);
});
const passInfo = computed(() => {
  const rows = chains.value.flatMap((c) => c.history);
  if (!rows.length) return '还没有跑过';
  return `${rows.length} 轮里 ${rows.filter((h) => h.result !== 'fail').length} 轮走完`;
});

const brief = computed(() => {
  const stuck = chains.value.filter((c) => c.enabled && chainStateOf(c) === 'stuck');
  const live = chains.value.filter((c) => c.enabled && (chainStateOf(c) === 'running' || chainStateOf(c) === 'waiting'));
  if (stuck.length) {
    const c = stuck[0];
    const st = stuckOf(c)!;
    return {
      tone: 'danger',
      title: `${stuck.length} 条链卡住了，${blockedSteps.value} 个步骤跟着没跑`,
      sub: `「${c.name}」停在第 ${st.index + 1} 步 ${st.step.label}${st.step.why ? `：${st.step.why.split('，')[0]}` : ''}`,
    };
  }
  if (live.length) {
    return {
      tone: 'warn',
      title: `${live.length} 条链正在跑，${waitingSteps.value} 个步骤在等上游`,
      sub: `最长的一步已经等了 ${sinceText(longestWait.value)}。等待本身正常，超过上限才是问题。`,
    };
  }
  return {
    tone: 'ok',
    title: '所有链都停在正常状态',
    sub: `${enabledCount.value} 条启用，最近 ${chains.value.flatMap((c) => c.history).length} 轮里没有中断。`,
  };
});

/* ---------------- 列表 ---------------- */

function stateOf(c: Chain) {
  return chainStateOf(c);
}
function headOf(c: Chain) {
  return chainHeadline(c);
}

function match(c: Chain, f: typeof filter.value) {
  const st = chainStateOf(c);
  if (f === 'bad') return st === 'stuck' || st === 'blocked';
  if (f === 'live') return st === 'running' || st === 'waiting';
  if (f === 'off') return !c.enabled;
  return true;
}

const list = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return chains.value.filter((c) => {
    if (!match(c, filter.value)) return false;
    if (!q) return true;
    const hay = [c.name, c.note, c.triggerText, ...c.steps.map((s) => `${s.label} ${s.target}`)].join(' ').toLowerCase();
    return hay.includes(q);
  });
});

function filterCount(f: typeof filter.value) {
  return chains.value.filter((c) => match(c, f)).length;
}

function clearFilter() {
  filter.value = 'all';
  kw.value = '';
}

/* ---------------- 图标 ---------------- */

const STATE_ICON: Record<StepState, any> = {
  done: CheckmarkOutline,
  running: RefreshOutline,
  waiting: TimeOutline,
  blocked: LockClosedOutline,
  skipped: ArrowForwardOutline,
  failed: CloseOutline,
  idle: EllipsisHorizontalOutline,
};

const ACT_ICON: Record<StepAction, any> = {
  issue: ShieldCheckmarkOutline,
  'dns-wait': GlobeOutline,
  probe: PulseOutline,
  export: DownloadOutline,
  verify: CheckmarkDoneOutline,
  upload: CloudUploadOutline,
  purge: RefreshOutline,
  rules: ExtensionPuzzleOutline,
  notify: NotificationsOutline,
};

const KIND_ICON: Record<string, any> = {
  switch: ShieldCheckmarkOutline,
  optimize: FlashOutline,
  check: PulseOutline,
  deploy: CloudUploadOutline,
  preheat: DocumentTextOutline,
};

function stateIcon(s: StepState) {
  return STATE_ICON[s] || EllipsisHorizontalOutline;
}
function stepIcon(s: ChainStep) {
  if (s.mode === 'action' && s.act) return ACT_ICON[s.act] || FlashOutline;
  const kind = (s.taskKey || '').split('-')[0];
  return KIND_ICON[kind] || FlashOutline;
}

/** 步骤图标底色：任务用类型色，动作统一用青色 */
function stepTone(s: ChainStep): string {
  if (s.mode === 'action') return 'var(--accent)';
  const kind = (s.taskKey || '').split('-')[0];
  return KIND_META[kind as keyof typeof KIND_META]?.tone || 'var(--accent)';
}

/**
 * 步骤 / 链状态 → 抽屉头部语义色。
 * 两套状态名的字面量不同（步骤 done，链 ok），但语义对得上，所以在同一个函数里收。
 */
function drawerTone(state: string): 'ok' | 'info' | 'warn' | 'danger' | 'neutral' {
  if (state === 'done' || state === 'ok') return 'ok';
  if (state === 'running') return 'info';
  if (state === 'waiting' || state === 'partial') return 'warn';
  if (state === 'failed' || state === 'stuck') return 'danger';
  return 'neutral';
}

/* ---------------- 文案 ---------------- */

function shortTime(v?: string): string {
  if (!v) return '';
  return v.slice(11, 16) || v;
}

function stepExplain(sc: { chain: Chain; index: number; step: ChainStep }): { title: string; sub: string } {
  const s = sc.step;
  if (s.state === 'failed') {
    return {
      title: '这一步失败了，后面的步骤没有开始',
      sub: s.why || '任务返回了失败。修好之后可以放行这一步，或整条链重跑。',
    };
  }
  if (s.state === 'blocked') {
    return {
      title: '它一步也没跑',
      sub: `上游没有给出可用的结果，所以这一步停在原地。这不是失败，不用去查它的日志——要查的是第 ${sc.index} 步。`,
    };
  }
  if (s.state === 'waiting') {
    return { title: '在等上游', sub: `上游结束后才会开始。最多等 ${s.timeoutMin} 分钟，超过会通知你。` };
  }
  if (s.state === 'running') {
    return { title: '正在执行', sub: s.note || '已经开始，还没有返回结果。' };
  }
  if (s.state === 'skipped') {
    return { title: '被跳过了', sub: s.note || '条件不满足，这一步没有执行——跳过不等于失败。' };
  }
  if (s.state === 'done') {
    return { title: '已经完成', sub: s.note || `用时 ${durationText(s.ms)}。` };
  }
  return { title: '还没开始', sub: '这一轮还没走到这里。' };
}

const upstream = computed<ChainStep | null>(() => {
  if (!step.value || step.value.index === 0) return null;
  return step.value.chain.steps[step.value.index - 1] || null;
});
const upState = computed(() => (upstream.value ? upstream.value.state : 'idle'));
const upstreamLine = computed(() => {
  const u = upstream.value;
  if (!u) return '';
  const cond = u.state === 'done' ? '已完成，结果可用' : u.state === 'failed' ? '失败了，没有可用结果' : STEP_STATE[u.state].label;
  return `${cond} · 条件：${gateText(step.value!.step.gate)}才继续`;
});
const downstream = computed<ChainStep[]>(() => {
  if (!step.value) return [];
  return step.value.chain.steps.slice(step.value.index + 1);
});

function canRelease(s: ChainStep) {
  return s.state === 'blocked' || s.state === 'failed' || s.state === 'waiting';
}
function canSkip(s: ChainStep) {
  return s.state === 'blocked' || s.state === 'failed' || s.state === 'waiting' || s.state === 'running';
}
const releaseText = computed(() => {
  if (!releaseCtx.value) return '';
  const { chain, index } = releaseCtx.value;
  const rest = chain.steps.slice(index + 1);
  if (!rest.length) return '这是最后一步，放行只会把它标记成完成，不会触发别的东西。';
  return `后面的 ${rest.length} 个步骤会继续执行。它们拿不到上游的正常结果，可能会用旧数据——确认过影响再继续。`;
});

function impactText(c: Chain) {
  const im = impactOf(c, chains.value);
  const tasks = c.steps.filter((s) => s.mode === 'task').length;
  if (!c.enabled) return '这条链现在是停用的，本来就不会自己开始。';
  return `停用后，这条链上的 ${tasks} 个任务会回到各自的调度单独跑，${im.chains.length ? `下游 ${im.chains.length} 条链也不再被触发。` : '没有下游链受影响。'}`;
}

function releasesFor(c: Chain) {
  return releases.value.filter((r) => Number(r.chainId) === c.id);
}

/* ---------------- 操作 ---------------- */

function openStep(c: Chain, index: number) {
  const target = c.steps[index];
  if (!target) return;
  detail.value = null;
  step.value = { chain: c, index, step: target };
}

function openChain(c: Chain) {
  step.value = null;
  detail.value = c;
}

function goTask(key?: string) {
  if (!key) return;
  router.push({ path: '/v2/tasks', query: { focus: key } });
}

async function runChain(c: Chain) {
  if (runningId.value) return;
  runningId.value = c.id;
  try {
    const res = await api<any>('POST', '/chains/run', { id: c.id });
    if (res?.code !== 0 && res?.code !== undefined) {
      toast(res?.msg || '没能开始', 'danger');
      return;
    }
    toast('已开始，按顺序执行');
    // mock 里链会分几步推进，隔一会儿各拉一次就能看到它往前走
    [1100, 2400, 3800, 5200].forEach((ms, i) =>
      setTimeout(async () => {
        await load(true);
        if (i === 3) runningId.value = 0;
      }, ms),
    );
  } catch {
    toast('执行失败', 'danger');
    runningId.value = 0;
  }
}

function askRelease() {
  if (!step.value) return;
  releaseCtx.value = { ...step.value };
  releaseReason.value = '';
}

async function doRelease() {
  if (!releaseCtx.value || busy.value) return;
  busy.value = true;
  try {
    const res = await api<any>('POST', '/chains/step', {
      id: releaseCtx.value.chain.id,
      stepKey: releaseCtx.value.step.key,
      action: 'run',
      reason: releaseReason.value.trim(),
    });
    if (res?.code !== 0 && res?.code !== undefined) {
      toast(res?.msg || '放行失败', 'danger');
      return;
    }
    toast('已放行，后续步骤继续');
    releaseCtx.value = null;
    await load(true);
    setTimeout(() => load(true), 1800);
    setTimeout(() => load(true), 3600);
  } catch {
    toast('放行失败', 'danger');
  } finally {
    busy.value = false;
  }
}

async function skipStep() {
  if (!step.value || busy.value) return;
  busy.value = true;
  try {
    const res = await api<any>('POST', '/chains/step', {
      id: step.value.chain.id,
      stepKey: step.value.step.key,
      action: 'skip',
      reason: '在步骤详情里跳过',
    });
    if (res?.code !== 0 && res?.code !== undefined) {
      toast(res?.msg || '跳过失败', 'danger');
      return;
    }
    toast('已跳过这一步');
    await load(true);
    setTimeout(() => load(true), 2200);
  } finally {
    busy.value = false;
  }
}

async function toggleChain(c: Chain) {
  if (togglingId.value) return;
  togglingId.value = c.id;
  try {
    const res = await api<any>('POST', '/chains/toggle', { id: c.id, enabled: !c.enabled });
    if (res?.code !== 0 && res?.code !== undefined) {
      toast(res?.msg || `「${c.name}」${c.enabled ? '停用' : '启用'}失败`, 'danger');
      return;
    }
    toast(`「${c.name}」${!c.enabled ? '已启用' : '已停用'}`);
    await load(true);
  } catch {
    toast(`「${c.name}」${c.enabled ? '停用' : '启用'}失败`, 'danger');
  } finally {
    togglingId.value = 0;
  }
}

function menuOf(c: Chain) {
  return [
    { label: '历史与配置', key: 'detail' },
    { label: '编辑', key: 'edit' },
    { label: c.enabled ? '停用这条链' : '启用这条链', key: 'toggle' },
    { type: 'divider', key: 'd1' },
    { label: '删除', key: 'delete' },
  ];
}

function onMenu(k: string, c: Chain) {
  if (k === 'detail') openChain(c);
  else if (k === 'edit') openEdit(c);
  else if (k === 'toggle') toggleChain(c);
  else if (k === 'delete') pendingDelete.value = c;
}

async function doDelete() {
  if (!pendingDelete.value || busy.value) return;
  busy.value = true;
  try {
    const res = await api<any>('POST', '/chains/delete', { id: pendingDelete.value.id });
    if (res?.code !== 0 && res?.code !== undefined) {
      toast(res?.msg || '删除失败', 'danger');
      return;
    }
    toast('已删除');
    pendingDelete.value = null;
    detail.value = null;
    await load(true);
  } finally {
    busy.value = false;
  }
}

/* ---------------- 编辑 ---------------- */

const touched = ref(false);
const issues = computed<ChainIssue[]>(() => (showEdit.value && touched.value ? validateChain(form, chains.value) : []));
const hasError = computed(() => issues.value.some((x) => x.level === 'error'));

const triggerPlaceholder = computed(() => {
  if (form.trigger === 'cron') return '例如 每天 03:00';
  if (form.trigger === 'event') return '例如 证书签发成功后';
  return '例如 发布流水线调用 Webhook';
});

function pickValue(s: any): string {
  return s.mode === 'task' ? `task:${s.taskKey}` : `action:${s.act}`;
}

function onPick(s: any, e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  const [mode, key] = v.split(':');
  s.mode = mode === 'task' ? 'task' : 'action';
  if (mode === 'task') {
    s.taskKey = key;
    s.act = undefined;
    const t = catalog.value.find((x) => x.key === key);
    if (t) {
      s.label = t.label;
      s.target = t.target;
    }
  } else {
    s.act = key;
    s.taskKey = undefined;
    s.label = ACTION_META[key as StepAction]?.label || '新步骤';
    s.target = '';
  }
}

function openEdit(c?: Chain) {
  showEdit.value = true;
  touched.value = false;
  if (c) {
    form.id = c.id;
    form.name = c.name;
    form.note = c.note;
    form.trigger = c.trigger;
    form.triggerText = c.triggerText;
    form.triggerDetail = c.triggerDetail;
    form.enabled = c.enabled;
    form.steps = c.steps.map((s) => ({
      mode: s.mode,
      taskKey: s.taskKey,
      act: s.act,
      label: s.label,
      target: s.target,
      gate: s.gate,
      timeoutMin: s.timeoutMin,
    }));
  } else {
    form.id = 0;
    form.name = '';
    form.note = '';
    form.trigger = 'manual';
    form.triggerText = '';
    form.triggerDetail = '';
    form.enabled = true;
    form.steps = [];
  }
  ensureCatalog();
}

function closeEdit() {
  if (saving.value) return;
  showEdit.value = false;
}

async function ensureCatalog() {
  if (catalog.value.length) return;
  try {
    const tasks = await fetchTasks();
    catalog.value = tasks.map((t: TaskVM) => ({ key: t.key, label: t.title, target: t.target, kind: t.kind }));
  } catch {
    /* 拉不到任务就只剩动作可选，不阻塞新建 */
  }
}

function addStep() {
  form.steps.push({
    mode: 'action',
    act: 'probe',
    label: ACTION_META.probe.label,
    target: '',
    gate: 'success',
    timeoutMin: 10,
  });
}

function removeStep(i: number) {
  form.steps.splice(i, 1);
}

function moveStep(i: number, dir: number) {
  const j = i + dir;
  if (j < 0 || j >= form.steps.length) return;
  const [x] = form.steps.splice(i, 1);
  form.steps.splice(j, 0, x);
}

async function save() {
  if (saving.value) return;
  touched.value = true;
  if (hasError.value) {
    toast('先把下面的问题改掉', 'warn');
    return;
  }
  saving.value = true;
  try {
    const res = await api<any>('POST', '/chains/save', {
      chain: {
        id: form.id || undefined,
        name: form.name,
        note: form.note,
        enabled: form.enabled,
        trigger: form.trigger,
        triggerText: form.triggerText || triggerPlaceholder.value,
        triggerDetail: form.triggerDetail,
        steps: form.steps,
      },
    });
    if (res?.code !== 0 && res?.code !== undefined) {
      toast(res?.msg || '保存失败', 'danger');
      return;
    }
    toast(form.id ? '已保存' : '已创建');
    showEdit.value = false;
    await load(true);
  } catch {
    toast('保存失败', 'danger');
  } finally {
    saving.value = false;
  }
}

/* ---------------- 其它 ---------------- */

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (releaseCtx.value) releaseCtx.value = null;
  else if (showEdit.value) closeEdit();
  else if (step.value) step.value = null;
  else if (detail.value) detail.value = null;
}

/** 从任务中心点进来时带着链和步骤，直接打开那一步 */
async function openFromQuery() {
  const id = Number(route.query.chain || 0);
  if (!id) return;
  const c = chains.value.find((x) => x.id === id);
  if (!c) return;
  const key = String(route.query.step || '');
  const idx = key ? c.steps.findIndex((s) => s.key === key) : -1;
  const i = idx >= 0 ? idx : 0;
  if (c.steps[i]) step.value = { chain: c, index: i, step: c.steps[i] };
}

onMounted(async () => {
  // 待办清单首选方案 A：依赖编排与任务中心/定时变更重叠，页面从导航收起并跳到任务中心
  router.replace('/v2/tasks');
  return;
  window.addEventListener('keydown', onKey);
  await load();
  openFromQuery();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
});
</script>

<style scoped>
.ch { padding-bottom: 40px; }

/* ---------------- 结论 ---------------- */
.ch-brief {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 16px; margin-bottom: 16px;
  border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--surface); box-shadow: var(--shadow-sm);
}
.ch-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--danger) 10%, var(--surface)), var(--surface) 64%);
}
.ch-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--warn) 8%, var(--surface)), var(--surface) 64%);
}
.ch-brief-ico {
  width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, currentColor 12%, transparent);
  color: var(--accent);
}
.ch-brief.danger .ch-brief-ico { color: var(--danger); }
.ch-brief.warn .ch-brief-ico { color: var(--warn); }
.ch-brief-ico svg { width: 16px; height: 16px; }
.ch-brief-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ch-brief-t b { font-size: 13px; font-weight: 500; }
.ch-brief-t span { font-size: 11.5px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-brief-go { flex: 0 0 auto; }

.kpi .l .short { display: none; }

/* ---------------- 工具行 ---------------- */
.ch-bar { display: flex; align-items: center; gap: 10px; margin: 14px 0 14px; flex-wrap: wrap; }
.ch-bar .seg em {
  font-style: normal; font-size: 10px; margin-left: 5px;
  color: var(--text-4);
}
.ch-bar .seg button.on em { color: var(--accent); }
.ch-search {
  position: relative; display: flex; align-items: center; gap: 7px;
  height: 32px; padding: 0 10px; min-width: 200px; flex: 0 1 260px;
  border: 1px solid var(--line); border-radius: 9px; background: var(--surface-2);
  color: var(--text-3);
}
.ch-search svg { width: 13px; height: 13px; flex: 0 0 auto; }
.ch-search input {
  border: 0; background: transparent; outline: none; color: var(--text);
  font-size: 12px; width: 100%; font-family: inherit;
}
.ch-search input::placeholder { color: var(--text-4); }
.ch-search button { border: 0; background: transparent; color: var(--text-4); display: flex; cursor: pointer; padding: 0; }
.ch-search button svg { width: 13px; height: 13px; }
.ch-count { margin-left: auto; font-size: 11px; color: var(--text-4); }

/* ---------------- 骨架：与真实链卡片同结构（头 / 3 步流程 / 底栏） ---------------- */
.ch-m-no, .ch-m-title, .ch-m-note, .ch-m-trig, .ch-m-pill,
.ch-m-boxname, .ch-m-boxline, .ch-m-say, .ch-m-say2, .ch-m-btn { display: block; }
.ch-card--mirror { pointer-events: none; }
.ch-m-no { width: 22px; height: 18px; border-radius: 6px; flex: 0 0 auto; }
.ch-m-title { width: 132px; height: 14px; }
.ch-m-note { width: 64%; height: 9px; margin-top: 7px; }
.ch-m-trig { width: 150px; height: 30px; border-radius: 9px; }
.ch-m-pill { width: 58px; height: 18px; border-radius: 999px; }
.ch-box--mirror { pointer-events: none; }
.ch-m-boxname { width: 72%; height: 11px; }
.ch-m-boxline { width: 88%; height: 9px; margin-top: 7px; }
.ch-m-boxline.short { width: 56%; }
.ch-m-say { width: 180px; height: 11px; }
.ch-m-say2 { width: 72%; height: 9px; margin-top: 6px; }
.ch-m-btn { width: 68px; height: 28px; border-radius: 8px; }

/* ---------------- 空状态 ---------------- */
/* 整页空态：在基础空态上补一圈虚线，表示「这里本该有内容」 */
.empty-state {
  border: 1px dashed var(--line-2);
  border-radius: var(--r-lg);
  background: var(--surface);
  padding-block: 42px;
}
.empty-state div { font-size: 13px; color: var(--text-2); margin-top: 2px; }
.empty-state span { max-width: 420px; }

/* ---------------- 链卡片 ---------------- */
.ch-list { display: flex; flex-direction: column; gap: 12px; }
.ch-card {
  position: relative; overflow: hidden;
  border: 1px solid var(--line); border-radius: var(--r-lg);
  background: var(--surface); box-shadow: var(--shadow-sm);
  transition: border-color var(--dur-2) var(--ease), box-shadow var(--dur-2) var(--ease);
}
.ch-card:hover { border-color: var(--line-2); box-shadow: var(--shadow); }
.ch-card.hot { border-color: color-mix(in srgb, var(--danger) 32%, var(--line)); }
.ch-card.hot::before {
  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 2px;
  background: linear-gradient(180deg, var(--danger), color-mix(in srgb, var(--danger) 30%, transparent));
}
.ch-card.off { opacity: .82; }

.ch-head { display: flex; align-items: flex-start; gap: 14px; padding: 15px 18px 12px; }
.ch-no {
  font-size: 10.5px; color: var(--text-4); letter-spacing: .08em;
  padding-top: 4px; flex: 0 0 auto;
}
.ch-name { flex: 1; min-width: 0; cursor: pointer; }
.ch-name:hover h3 { color: var(--accent); }
.ch-name h3 { transition: color var(--dur-1); }
.ch-name h3 {
  margin: 0; font-family: var(--font-display); font-size: 15.5px;
  font-weight: 600; letter-spacing: -.01em;
  display: flex; align-items: center; gap: 8px;
}
.ch-after {
  font-family: var(--font-ui); font-size: 9.5px; font-weight: 400;
  color: var(--text-4); border: 1px solid var(--line);
  border-radius: 4px; padding: 1px 5px; letter-spacing: 0;
}
.ch-name p {
  margin: 4px 0 0; font-size: 11.5px; color: var(--text-3);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

.ch-trig { display: flex; gap: 7px; align-items: flex-start; flex: 0 1 220px; min-width: 0; padding-top: 2px; }
.ch-tdot { width: 5px; height: 5px; border-radius: 50%; margin-top: 6px; flex: 0 0 auto; background: var(--text-4); }
.ch-trig.cron .ch-tdot { background: var(--info); box-shadow: 0 0 0 3px color-mix(in srgb, var(--info) 18%, transparent); }
.ch-trig.event .ch-tdot { background: var(--violet); box-shadow: 0 0 0 3px color-mix(in srgb, var(--violet) 18%, transparent); }
.ch-trig.manual .ch-tdot { background: var(--warn); box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 16%, transparent); }
.ch-trig b {
  display: block; font-size: 11px; font-weight: 500; color: var(--text-2);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ch-trig em { display: block; font-style: normal; font-size: 10px; color: var(--text-4); margin-top: 2px; }

.ch-pill {
  display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 8px;
  border-radius: var(--r-pill); font-size: 10.5px; white-space: nowrap; flex: 0 0 auto;
  border: 1px solid var(--line-2); color: var(--text-2); background: transparent;
}
.ch-pill.sm { height: 19px; font-size: 9.5px; padding: 0 6px; }
.ch-pill i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; }
.ch-pill.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 32%, transparent); background: color-mix(in srgb, var(--ok) 9%, transparent); }
.ch-pill.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 32%, transparent); background: color-mix(in srgb, var(--warn) 9%, transparent); }
.ch-pill.danger { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 32%, transparent); background: color-mix(in srgb, var(--danger) 9%, transparent); }
.ch-pill.info { color: var(--info); border-color: color-mix(in srgb, var(--info) 32%, transparent); background: color-mix(in srgb, var(--info) 9%, transparent); }
.ch-pill.violet { color: var(--violet); border-color: color-mix(in srgb, var(--violet) 32%, transparent); background: color-mix(in srgb, var(--violet) 9%, transparent); }

.ch-hist {
  display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto;
  border: 0; background: transparent; color: var(--text-4);
  font-size: 11px; cursor: pointer; padding: 2px 0 2px 4px; font-family: inherit;
  transition: color var(--dur-1);
}
.ch-hist:hover { color: var(--accent); }
.ch-hist svg { width: 12px; height: 12px; }

/* ---------------- 步骤条 ---------------- */
.ch-flow { display: flex; padding: 2px 16px 14px; }
.ch-step {
  flex: 1 1 0; min-width: 0;
  display: grid; grid-template-rows: 28px auto;
  --sc: var(--line-3);
}
.ch-step.done { --sc: var(--ok); }
.ch-step.failed { --sc: var(--danger); }
.ch-step.running { --sc: var(--info); }
.ch-step.waiting { --sc: var(--warn); }
.ch-step.blocked { --sc: var(--text-4); }
.ch-step.skipped { --sc: var(--text-4); }
.ch-step.idle { --sc: var(--line-3); }

.ch-node { position: relative; display: flex; align-items: center; justify-content: center; }
.ch-node::before {
  content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 1px;
  background: var(--line-2);
}
.ch-step.first .ch-node::before { left: 50%; }
.ch-step.last .ch-node::before { right: 50%; }
.ch-step.done .ch-node::before { background: color-mix(in srgb, var(--ok) 45%, var(--line-2)); }

.ch-node-dot {
  position: relative; z-index: 1;
  width: 22px; height: 22px; border-radius: 50%;
  border: 1.5px solid var(--sc); background: var(--surface); color: var(--sc);
  display: flex; align-items: center; justify-content: center;
}
.ch-node-dot svg { width: 11px; height: 11px; }
.ch-step.done .ch-node-dot { background: color-mix(in srgb, var(--ok) 14%, var(--surface)); }
.ch-step.failed .ch-node-dot { background: color-mix(in srgb, var(--danger) 14%, var(--surface)); animation: chPulse 2.2s ease-in-out infinite; }
.ch-step.running .ch-node-dot { background: color-mix(in srgb, var(--info) 12%, var(--surface)); }
.ch-step.running .ch-node-dot svg { animation: chSpin 2.8s linear infinite; }
.ch-step.waiting .ch-node-dot { border-style: dashed; }
.ch-step.blocked .ch-node-dot { background: var(--surface-2); }
.ch-step.idle .ch-node-dot { border-color: var(--line-3); color: var(--text-4); }

@keyframes chPulse {
  0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--danger) 34%, transparent); }
  50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--danger) 0%, transparent); }
}
@keyframes chSpin { to { transform: rotate(360deg); } }

.ch-box {
  position: relative; display: flex; flex-direction: column; gap: 2px;
  margin: 0 4px; padding: 8px 10px 8px;
  border: 1px solid var(--line); border-radius: 11px;
  background: var(--surface-2); color: var(--text);
  text-align: left; font-family: inherit; cursor: pointer;
  transition: border-color var(--dur-1), transform var(--dur-1), background var(--dur-1);
}
.ch-box:hover {
  border-color: color-mix(in srgb, var(--sc) 42%, var(--line));
  transform: translateY(-1px);
}
.ch-box.flat { background: var(--surface); }
.ch-step.failed .ch-box {
  border-color: color-mix(in srgb, var(--danger) 26%, var(--line));
  background: color-mix(in srgb, var(--danger) 6%, var(--surface-2));
}
.ch-step.waiting .ch-box { border-style: dashed; background: transparent; }
.ch-step.running .ch-box {
  border-color: color-mix(in srgb, var(--info) 34%, var(--line));
  background: color-mix(in srgb, var(--info) 5%, var(--surface-2));
}
.ch-step.blocked .ch-box {
  background: var(--surface-2);
  border-style: dashed;
  border-color: var(--line-2);
}
.ch-step.blocked .ch-box-target, .ch-step.blocked .ch-box-line { color: var(--text-3); }
.ch-step.idle .ch-box { background: transparent; opacity: .9; }

.ch-box-top { display: flex; align-items: center; gap: 5px; min-width: 0; }
.ch-box-kind { color: var(--sc); display: flex; flex: 0 0 auto; }
.ch-box-kind svg { width: 12px; height: 12px; }
.ch-box-name {
  font-size: 11.5px; font-weight: 500; min-width: 0; flex: 1 1 auto;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ch-box-gate {
  flex: 0 0 auto; font-size: 9px; line-height: 13px; padding: 0 4px;
  border: 1px solid var(--line-2); border-radius: 4px; color: var(--text-3);
  font-family: var(--font-mono); letter-spacing: -.02em;
}
.ch-box-target {
  font-size: 10px; color: var(--text-3);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ch-box-line {
  font-size: 10px; color: var(--text-4); margin-top: 2px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ch-box-line b { font-weight: 500; }
.ch-box-line .bad { color: var(--danger); }
.ch-box-line .live { color: var(--info); }

/* ---------------- 卡片底栏 ---------------- */
.ch-foot {
  display: flex; align-items: center; gap: 12px;
  padding: 10px 18px 11px; border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 45%, transparent);
}
.ch-say { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ch-say b {
  font-size: 12px; font-weight: 500;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ch-say span {
  font-size: 11px; color: var(--text-3);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ch-card.stuck .ch-say b { color: var(--danger); }
.ch-card.partial .ch-say b { color: var(--warn); }
.ch-card.running .ch-say b, .ch-card.waiting .ch-say b { color: var(--info); }
.ch-acts { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.ch-acts .btn { height: 29px; }
.ch-dots { width: 29px; padding: 0; justify-content: center; }
.ch-dots svg { width: 15px; height: 15px; }

/* ---------------- 放行记录 ---------------- */
.ch-releases { margin-top: 26px; }
.ch-sec { display: flex; align-items: baseline; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.ch-sec h4 {
  margin: 0; font-size: 11.5px; font-weight: 500; color: var(--text-2);
  display: flex; align-items: center; gap: 6px;
}
.ch-sec h4 svg { width: 13px; height: 13px; color: var(--accent); }
.ch-sec span { font-size: 10.5px; color: var(--text-4); }
.ch-rel-list {
  border: 1px solid var(--line); border-radius: var(--r-md);
  overflow: hidden; background: var(--surface);
}
.ch-rel {
  display: grid; grid-template-columns: 96px 52px minmax(0, 1fr) auto;
  gap: 10px; align-items: center; padding: 9px 14px;
  font-size: 11px; border-bottom: 1px solid var(--line);
}
.ch-rel:last-child { border-bottom: 0; }
.ch-rel-at { color: var(--text-4); font-size: 10.5px; }
.ch-rel-who {
  font-size: 10px; color: var(--text-3); border: 1px solid var(--line);
  border-radius: 4px; padding: 1px 5px; text-align: center;
}
.ch-rel-main { min-width: 0; color: var(--text-2); }
.ch-rel-main b { font-weight: 500; color: var(--text); }
.ch-rel-main em {
  display: block; font-style: normal; font-size: 10.5px; color: var(--text-3);
  margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ch-rel-after { font-size: 10px; color: var(--text-4); white-space: nowrap; }

.ch-tip {
  display: flex; gap: 8px; margin-top: 22px; padding: 11px 14px;
  border: 1px dashed var(--line-2); border-radius: var(--r-md);
  font-size: 11px; color: var(--text-3); line-height: 1.65;
}
.ch-tip svg { width: 14px; height: 14px; flex: 0 0 auto; margin-top: 1px; color: var(--text-4); }

/* ---------------- 抽屉 ---------------- */
/* 头部交给 AuroraDrawer（语义色由 drawerTone 决定），这里只留内容块 */

.ch-note {
  display: flex; flex-direction: column; gap: 4px;
  padding: 11px 13px; margin-bottom: 18px;
  border: 1px solid var(--line); border-radius: 11px; background: var(--surface-2);
}
.ch-note b { font-size: 12.5px; font-weight: 500; }
.ch-note span { font-size: 11.5px; color: var(--text-3); line-height: 1.6; }
.ch-note.danger { border-color: color-mix(in srgb, var(--danger) 26%, transparent); background: color-mix(in srgb, var(--danger) 6%, var(--surface-2)); }
.ch-note.warn { border-color: color-mix(in srgb, var(--warn) 24%, transparent); background: color-mix(in srgb, var(--warn) 5%, var(--surface-2)); }
.ch-note.info { border-color: color-mix(in srgb, var(--info) 22%, transparent); background: color-mix(in srgb, var(--info) 5%, var(--surface-2)); }
.ch-note.ok { border-color: color-mix(in srgb, var(--ok) 24%, transparent); background: color-mix(in srgb, var(--ok) 5%, var(--surface-2)); }

.ch-block { margin-bottom: 20px; }
.ch-block h4 {
  margin: 0 0 9px; font-size: 10.5px; font-weight: 500; color: var(--text-3);
  display: flex; align-items: center; gap: 6px; letter-spacing: .03em;
}
.ch-block h4 em { font-style: normal; color: var(--text-4); font-size: 10px; }

.ch-kv {
  display: grid; grid-template-columns: 1fr 1fr; gap: 1px;
  background: var(--line); border: 1px solid var(--line);
  border-radius: 10px; overflow: hidden;
}
.ch-kv.two { margin-bottom: 8px; }
.ch-kv > div { background: var(--surface); padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
.ch-kv span { font-size: 9.5px; color: var(--text-4); }
.ch-kv b { font-size: 11.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.ch-note-line {
  margin: 8px 0 0; font-size: 11.5px; color: var(--text-2); line-height: 1.6;
  padding-left: 9px; border-left: 2px solid var(--line-2);
}
.ch-note-line.bad { border-left-color: var(--danger); color: var(--text-2); }

.ch-hint { margin: 8px 0 0; font-size: 10.5px; color: var(--text-4); line-height: 1.65; }

.ch-artifact {
  display: flex; align-items: baseline; gap: 10px;
  padding: 9px 11px; border: 1px solid var(--line); border-radius: 9px;
  background: var(--surface-2);
}
.ch-artifact span { font-size: 10px; color: var(--text-4); flex: 0 0 auto; }
.ch-artifact b { font-size: 11.5px; font-weight: 500; color: var(--text); word-break: break-all; }

.ch-up {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 10px 11px; border: 1px solid var(--line); border-radius: 10px;
  background: var(--surface-2);
}
.ch-up-ico { color: var(--text-3); display: flex; margin-top: 1px; }
.ch-up-ico svg { width: 14px; height: 14px; }
.ch-up > div { flex: 1; min-width: 0; }
.ch-up b { display: block; font-size: 11.5px; font-weight: 500; }
.ch-up span { display: block; font-size: 10.5px; color: var(--text-3); margin-top: 2px; line-height: 1.5; }

.ch-down {
  display: flex; align-items: center; gap: 9px;
  padding: 7px 10px; border-bottom: 1px solid var(--line); font-size: 11px;
}
.ch-down:last-of-type { border-bottom: 0; }
.ch-down-no {
  width: 18px; height: 18px; border-radius: 5px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  font-size: 9.5px; color: var(--text-4); background: var(--surface-2);
  border: 1px solid var(--line);
}
.ch-down-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-down-state { font-size: 10px; color: var(--text-4); flex: 0 0 auto; }
.ch-down.done .ch-down-state { color: var(--ok); }
.ch-down.failed .ch-down-state { color: var(--danger); }
.ch-down.running .ch-down-state { color: var(--info); }

.ch-tl { list-style: none; margin: 0; padding: 0; }
.ch-tl li { position: relative; display: flex; gap: 10px; padding-bottom: 15px; }
.ch-tl li::before {
  content: ''; position: absolute; left: 9px; top: 22px; bottom: 2px; width: 1px;
  background: color-mix(in srgb, var(--text-4) 40%, transparent);
}
.ch-tl li:last-child { padding-bottom: 0; }
.ch-tl li:last-child::before { display: none; }
.ch-tl-dot {
  width: 19px; height: 19px; border-radius: 50%; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  border: 1px solid var(--line-2); color: var(--text-4); background: var(--surface);
}
.ch-tl-dot svg { width: 10px; height: 10px; }
.ch-tl li.done .ch-tl-dot { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 45%, transparent); }
.ch-tl li.failed .ch-tl-dot { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 45%, transparent); }
.ch-tl li.running .ch-tl-dot { color: var(--info); border-color: color-mix(in srgb, var(--info) 45%, transparent); }
.ch-tl li.waiting .ch-tl-dot { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 45%, transparent); }
.ch-tl-body { flex: 1; min-width: 0; }
.ch-tl-body b { display: block; font-size: 11.5px; font-weight: 500; }
.ch-tl-body span { display: block; font-size: 10.5px; color: var(--text-3); margin-top: 2px; line-height: 1.5; }
.ch-tl-at { font-size: 10px; color: var(--text-4); flex: 0 0 auto; padding-top: 2px; }

.ch-htable { width: 100%; border-collapse: collapse; font-size: 10.5px; }
.ch-htable th {
  text-align: left; font-weight: 400; color: var(--text-4);
  padding: 0 0 6px; border-bottom: 1px solid var(--line); font-size: 9.5px;
}
.ch-htable th:nth-child(2), .ch-htable td:nth-child(2) { width: 62px; }
.ch-htable th:nth-child(3), .ch-htable td:nth-child(3) { width: 74px; }
.ch-htable th:nth-child(4), .ch-htable td:nth-child(4) { width: 52px; }
.ch-htable td { padding: 7px 0; border-bottom: 1px solid var(--line); color: var(--text-2); }
.ch-htable tr:last-child td { border-bottom: 0; }
.ch-hr { font-size: 9.5px; padding: 1px 6px; border-radius: 4px; border: 1px solid var(--line-2); }
.ch-hr.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 30%, transparent); }
.ch-hr.partial { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); }
.ch-hr.fail { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 30%, transparent); }
.ch-hhint { margin: 7px 0 0; font-size: 10px; color: var(--text-4); }

.ch-mini { display: flex; flex-direction: column; gap: 2px; }
.ch-mini-row {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 6px 8px; border: 1px solid transparent; border-radius: 7px;
  background: transparent; color: var(--text-2); font-size: 11px;
  font-family: inherit; cursor: pointer; text-align: left;
}
.ch-mini-row:hover { background: var(--surface-2); }
.ch-mini-row.on { background: var(--surface-2); border-color: var(--line); }
.ch-mini-no {
  width: 17px; height: 17px; border-radius: 5px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  font-size: 9px; color: var(--text-4); border: 1px solid var(--line);
}
.ch-mini-dot { width: 5px; height: 5px; border-radius: 50%; flex: 0 0 auto; background: var(--text-4); }
.ch-mini-dot.done { background: var(--ok); }
.ch-mini-dot.failed { background: var(--danger); }
.ch-mini-dot.running { background: var(--info); }
.ch-mini-dot.waiting { background: var(--warn); }
.ch-mini-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-mini-state { font-size: 9.5px; color: var(--text-4); flex: 0 0 auto; }

.ch-impact {
  padding: 10px 12px; border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--warn) 22%, var(--line));
  background: color-mix(in srgb, var(--warn) 5%, var(--surface-2));
}
.ch-impact b { display: block; font-size: 11.5px; font-weight: 500; line-height: 1.6; }
.ch-impact span { display: block; font-size: 10.5px; color: var(--text-3); margin-top: 4px; }

.ch-rel-mini {
  display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap;
  padding: 7px 0; border-bottom: 1px solid var(--line); font-size: 10.5px;
}
.ch-rel-mini:last-child { border-bottom: 0; }
.ch-rel-mini span { color: var(--text-4); font-size: 10px; }
.ch-rel-mini b { font-weight: 500; }
.ch-rel-mini em { font-style: normal; color: var(--text-3); flex: 1 1 100%; }

.ch-spacer { flex: 1; }

/* ---------------- 放行确认 ---------------- */
.ch-rmain {
  font-size: 13px; font-weight: 500; padding: 9px 11px; margin-bottom: 10px;
  border: 1px solid var(--line); border-radius: 9px; background: var(--surface-2);
}
.ch-rwarn {
  display: flex; gap: 8px; padding: 9px 11px; margin-bottom: 14px;
  border-radius: 9px; font-size: 11px; line-height: 1.6;
  color: var(--text-2);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, var(--line));
  background: color-mix(in srgb, var(--warn) 6%, var(--surface-2));
}
.ch-rwarn svg { width: 14px; height: 14px; flex: 0 0 auto; margin-top: 1px; color: var(--warn); }
.ch-tacontrol { height: auto !important; align-items: stretch !important; padding: 8px 12px !important; }
.ch-tacontrol textarea {
  width: 100%; min-height: 62px; border: 0; outline: none; resize: vertical;
  background: transparent; color: var(--text); font-family: inherit;
  font-size: 12.5px; line-height: 1.65; padding: 0;
}
.ch-tacontrol textarea::placeholder { color: var(--text-4); }

/* ---------------- 编辑表单 ---------------- */
.ch-form { display: flex; flex-direction: column; gap: 13px; }
.ch-frow { display: grid; grid-template-columns: minmax(0, 1fr) 170px; gap: 12px; }
.ch-form .control { display: flex; align-items: center; border: 1px solid var(--line); border-radius: 9px; background: var(--surface-2); padding: 0 10px; }
.ch-form .control input, .ch-form .control select, .ch-form .control textarea {
  border: 0; background: transparent; outline: none; color: var(--text);
  font-size: 12.5px; font-family: inherit; width: 100%; padding: 9px 0;
}
.ch-form .control select { cursor: pointer; }
.ch-form .control textarea { resize: vertical; line-height: 1.6; }
.ch-form .control:focus-within { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }

.ch-steps-head {
  display: flex; align-items: center; justify-content: space-between;
  padding-top: 4px; border-top: 1px solid var(--line); margin-top: 2px;
}
.ch-steps-head h4 { margin: 10px 0 0; font-size: 11.5px; font-weight: 500; display: flex; gap: 6px; align-items: baseline; }
.ch-steps-head h4 em { font-style: normal; font-size: 10px; color: var(--text-4); }
.ch-steps-head .btn { margin-top: 8px; }

.ch-emptystep {
  padding: 18px; border: 1px dashed var(--line-2); border-radius: 10px;
  font-size: 11px; color: var(--text-4); text-align: center;
}

.ch-es {
  border: 1px solid var(--line); border-radius: 11px;
  background: var(--surface-2); padding: 9px 10px 10px;
}
.ch-es-top { display: flex; align-items: center; gap: 8px; }
.ch-es-no {
  width: 19px; height: 19px; border-radius: 6px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  font-size: 9.5px; color: var(--accent); border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.ch-es-pick {
  flex: 1; min-width: 0; height: 28px; padding: 0 6px;
  border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--surface); color: var(--text); font-size: 11.5px;
  font-family: inherit; cursor: pointer;
}
.ch-es-tools { display: flex; gap: 2px; flex: 0 0 auto; }
.ch-es-tools button {
  width: 24px; height: 24px; display: flex; align-items: center; justify-content: center;
  border: 1px solid transparent; border-radius: 6px; background: transparent;
  color: var(--text-4); cursor: pointer;
}
.ch-es-tools button { color: var(--text-3); }
.ch-es-tools button:hover:not(:disabled) { background: var(--surface-3); color: var(--text); }
.ch-es-tools button:disabled { opacity: .3; cursor: default; }
.ch-es-tools button.del:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
.ch-es-tools svg { width: 13px; height: 13px; }

.ch-es-bot { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 112px 86px; gap: 6px; margin-top: 7px; }
.ch-es-label, .ch-es-target, .ch-es-gate, .ch-es-time input {
  height: 27px; padding: 0 7px; border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--surface); color: var(--text); font-size: 11px; font-family: inherit;
  outline: none; min-width: 0;
}
.ch-es-gate { cursor: pointer; }
.ch-es-time { display: flex; align-items: center; gap: 4px; }
.ch-es-time input { width: 44px; padding: 0 5px; text-align: center; flex: 0 0 auto; }
.ch-es-time span { font-size: 9.5px; color: var(--text-4); white-space: nowrap; }
.ch-es-first { margin-top: 6px; font-size: 9.5px; color: var(--text-4); }

.ch-issue {
  display: flex; gap: 7px; align-items: flex-start;
  padding: 8px 10px; border-radius: 8px; font-size: 11px; line-height: 1.55;
}
.ch-issue.error {
  color: var(--danger);
  border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface-2));
}
.ch-issue.warn {
  color: var(--warn);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, var(--surface-2));
}
.ch-issue svg { width: 13px; height: 13px; flex: 0 0 auto; margin-top: 1px; }

.ch-enable {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 11px; color: var(--text-2); margin-right: auto; cursor: pointer;
}
.ch-enable input { accent-color: var(--accent); }


/* ---------------- 响应式 ---------------- */
@container (max-width: 1180px) {
  .ch-trig { flex-basis: 180px; }
  .ch-box-name { font-size: 11px; }
}

@container (max-width: 1024px) {
  .ch-trig em { display: none; }
  .ch-hist { font-size: 10.5px; }
  .ch-box-gate { display: none; }
}

@container (max-width: 900px) {
  .ch-head { flex-wrap: wrap; gap: 10px; }
  .ch-name { flex: 1 1 calc(100% - 120px); }
  .ch-trig { order: 4; flex: 1 1 100%; max-width: none; padding-left: 34px; }
  .ch-pill { order: 3; }
  .ch-hist { display: none; }
  .ch-box-gate { display: inline-block; }

  .ch-flow { flex-direction: column; padding: 2px 16px 10px; }
  .ch-step { grid-template-columns: 26px minmax(0, 1fr); grid-template-rows: auto; padding-bottom: 6px; }
  .ch-node { align-items: flex-start; padding-top: 11px; }
  .ch-node::before { left: 50%; right: auto; top: 0; bottom: 0; width: 1px; height: auto; }
  .ch-step.first .ch-node::before { left: 50%; top: 50%; bottom: 0; }
  .ch-step.last .ch-node::before { top: 0; bottom: 50%; }
  .ch-box { margin: 0; }
  .ch-box-target { white-space: normal; }
  .ch-box-line { white-space: normal; }
  .ch-step.first .ch-box { margin-top: 0; }
  .ch-card.off .ch-flow { opacity: .9; }
}

@container (max-width: 720px) {
  .kpi-row { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .kpi { padding: 10px 10px 11px; }
  .kpi .l { font-size: 9.5px; gap: 4px; }
  .kpi .l svg { display: none; }
  .kpi .v { font-size: 21px; margin-top: 4px; }
  .kpi .d { display: none; }
  .kpi .l .full { display: none; }
  .kpi .l .short { display: inline; }
  .ch-brief { align-items: flex-start; }
  .ch-brief-t span { white-space: normal; }
  .ch-brief-go { display: none; }
  .ch-search { flex: 1 1 100%; order: 3; }
  .ch-count { order: 2; }
  .ch-foot { flex-wrap: wrap; gap: 8px; }
  .ch-say { flex: 1 1 100%; }
  .ch-acts { flex: 1 1 auto; justify-content: flex-end; }
  .ch-rel { grid-template-columns: 78px 46px minmax(0, 1fr); }
  .ch-rel-after { display: none; }
  .ch-frow { grid-template-columns: 1fr; }
  .ch-es-bot { grid-template-columns: 1fr 1fr; }
  .ch-es-label, .ch-es-target { grid-column: span 1; }
  .ch-kv { grid-template-columns: 1fr; }
}

@container (max-width: 520px) {
  .ch-head { padding: 13px 14px 10px; }
  .ch-name h3 { font-size: 14.5px; }
  .ch-name p {
    white-space: normal;
    display: -webkit-box !important;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    line-height: 1.5;
    max-height: 3em;
  }
  .ch-flow { padding: 2px 12px 8px; }
  .ch-foot { padding: 9px 14px 10px; }
  .ch-acts .btn { height: 30px; }
  .ch-say span { white-space: normal; }
  .ch-es-bot { grid-template-columns: 1fr; }
  .ch-es-time { justify-content: flex-start; }
  .ch-count { display: none; }
  .ch-back { display: none; }
  .ch-rel-list { border-radius: 10px; }
  .ch-rel { grid-template-columns: 1fr auto; row-gap: 2px; }
  .ch-rel-main { grid-column: 1 / -1; }
}
</style>
