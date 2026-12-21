<template>
  <section class="view is-active" data-view="retries">
    <TopProgress :active="loading && loadedOnce" />
    <div class="rt-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Automation / Retries</div>
          <h1>失败重试</h1>
          <p>
            失败之后第一件事不是重跑，是判断值不值得再试。认证错了重试三次，等于连续三次失败登录；
            限流了重试三次，等于继续打人家。这一页先把失败分成六类，再让每一类有自己的退避和上限。
          </p>
        </div>
        <div class="page-actions">
          <AButton :loading="loading" :disabled="loading" @click="load(true)">
            <RefreshOutline />刷新
          </AButton>
          <AButton :disabled="firstLoading || loadFailed" @click="openProbe"><FlaskOutline />试一条错误</AButton>
          <AButton
            v-if="canManage || firstLoading"
            variant="primary"
            :disabled="firstLoading || loadFailed"
            @click="openPolicy()"
          >
            <AddOutline />新建策略
          </AButton>
        </div>
      </div>

      <!-- ============ 结论 ============ -->
      <div
        v-if="firstLoading"
        class="rt-brief rt-brief--mirror"
        aria-busy="true"
        aria-label="正在加载重试结论"
      >
        <span class="sk-b rt-m-bico" />
        <div class="rt-brief-t" style="flex: 1">
          <span class="sk-b rt-m-btitle" />
          <span class="sk-b rt-m-bsub" />
        </div>
        <span class="sk-b rt-m-bbtn" />
      </div>
      <div v-else-if="!loadFailed" class="rt-brief" :class="brief.tone">
        <div class="rt-brief-ico">
          <WarningOutline v-if="brief.tone === 'warn'" />
          <CheckmarkCircleOutline v-else />
        </div>
        <div class="rt-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button v-if="misrouted.length" class="btn btn-sm rt-brief-go" @click="focusMisrouted">
          看那条排错的<ChevronForwardOutline />
        </button>
      </div>

      <div class="kpi-row">
        <div class="kpi">
          <div class="l"><WarningOutline /><span class="full">7 天失败</span><span class="short">失败</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b rt-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ totals.failed }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b rt-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>分布在 {{ sourceCount }} 类失败里</template>
          </div>
        </div>
        <div class="kpi" :class="{ accent: !firstLoading && !loadFailed }">
          <div class="l"><CheckmarkCircleOutline /><span class="full">值得重试</span><span class="short">可试</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b rt-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ totals.retryable }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b rt-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>占 {{ pct(totals.retryable, totals.failed) }}%，其余重试也不会成功</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><PlayOutline /><span class="full">重试救回</span><span class="short">救回</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b rt-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ totals.saved }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b rt-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ totals.retried ? `重试 ${totals.retried} 次，救回率 ${pct(totals.saved, totals.retried)}%` : '还没有重试记录' }}</template>
          </div>
        </div>
        <div class="kpi" :class="{ 'kpi-danger': !firstLoading && !loadFailed && totals.worse > 0 }">
          <div class="l"><WarningOutline /><span class="full">反而更糟</span><span class="short">更糟</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b rt-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ totals.worse }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b rt-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ totals.worse ? '重试把问题放大了，详见下方案例' : '没有出现重试放大' }}</template>
          </div>
        </div>
      </div>

      <div v-if="loadFailed" class="card empty-state rt-loaderr">
        <WarningOutline />
        <b>重试策略与队列加载失败</b>
        <span>没有取到重试策略、等待队列与近 7 天统计；已在队列里的重试仍会按原计划执行，请检查网络或服务后重试。</span>
        <AButton
          size="sm"
          variant="primary"
          style="margin-top: 10px"
          :loading="loading"
          :disabled="loading"
          @click="load(true)"
        >
          <RefreshOutline />重新加载
        </AButton>
      </div>

      <template v-else>
      <!-- ============ 分类 + 队列 ============ -->
      <div class="rt-split">
        <template v-if="firstLoading">
          <!-- 六类失败镜像骨架 -->
          <div class="card rt-tax rt-tax--mirror" aria-busy="true" aria-label="正在加载失败分类">
            <div class="rt-sec-head"><span class="sk-b rt-m-sechead" /></div>
            <div class="rt-rows">
              <div v-for="n in 6" :key="n" class="rt-row rt-row--mirror">
                <div class="rt-row-main">
                  <span class="sk-b rt-m-dot" />
                  <div class="rt-name">
                    <span class="sk-b rt-m-name" />
                    <span class="sk-b rt-m-pattern" />
                  </div>
                  <span class="sk-b rt-m-verdict" />
                  <span class="sk-b rt-m-num" />
                </div>
              </div>
            </div>
          </div>
          <!-- 等待队列镜像骨架 -->
          <div class="card rt-queue rt-queue--mirror" aria-busy="true" aria-label="正在加载等待重试队列">
            <div class="rt-sec-head">
              <span class="sk-b rt-m-sechead" />
              <span class="sk-b rt-m-secsub" style="margin-left: auto" />
            </div>
            <div v-for="n in 3" :key="n" class="rt-q rt-q--mirror">
              <div class="rt-q-top">
                <span class="sk-b rt-m-qattempt" />
                <span class="sk-b rt-m-qtitle" />
                <span class="sk-b rt-m-qcount" />
              </div>
              <span class="sk-b rt-m-qtarget" />
              <span class="sk-b rt-m-qerr" />
              <div class="rt-q-foot">
                <span class="sk-b rt-m-qpolicy" />
                <span class="rt-spacer" />
                <span class="sk-b rt-m-qbtn" />
                <span class="sk-b rt-m-qbtn" />
              </div>
            </div>
          </div>
        </template>
        <template v-else>
        <!-- 六类失败 -->
        <div class="card rt-tax">
          <div class="rt-sec-head">
            <h3>六类失败，三种处理方式</h3>
            <span>点一行看判断依据</span>
          </div>
          <div class="rt-rows">
            <div
              v-for="c in classes"
              :key="c.cls"
              v-row
              class="rt-row"
              :class="[c.cls, { open: openCls === c.cls }]"
              @click="openCls = openCls === c.cls ? null : c.cls"
            >
              <div class="rt-row-main">
                <span class="rt-dot" :style="{ background: FAIL_META[c.cls].color }" />
                <div class="rt-name">
                  <b>{{ FAIL_META[c.cls].label }}</b>
                  <span>{{ FAIL_META[c.cls].pattern }}</span>
                </div>
                <span class="rt-verdict" :class="FAIL_META[c.cls].verdict">{{ VERDICT_META[FAIL_META[c.cls].verdict].label }}</span>
                <span class="rt-num"><b>{{ c.failed }}</b> 次</span>
                <ChevronDownOutline class="rt-chev" />
              </div>
              <div v-if="openCls === c.cls" class="rt-row-body">
                <p class="rt-why">{{ FAIL_META[c.cls].why }}</p>
                <div class="rt-row-facts">
                  <div><span>怎么处理</span><b>{{ FAIL_META[c.cls].advice }}</b></div>
                  <div><span>命中策略</span><b>{{ policyNameOf(c.cls) }}</b></div>
                  <div><span>7 天重试 / 救回</span><b>{{ c.retried }} / {{ c.saved }}<em v-if="c.worse"> · 更糟 {{ c.worse }}</em></b></div>
                </div>
              </div>
            </div>
          </div>
          <p class="rt-tax-note">
            分类只看错误文本，所以规则是可读的；认不出来的会落到「未识别」，保守重试一次然后交给人，不硬猜。
          </p>
        </div>

        <!-- 等待队列 -->
        <div class="card rt-queue" :class="{ flash: flashQueue }">
          <div class="rt-sec-head">
            <h3>正在等下一次重试</h3>
            <span>{{ queue.length }} 条</span>
          </div>
          <div v-if="!queue.length" class="rt-qempty">
            <CheckmarkCircleOutline />
            <b>队列是空的</b>
            <span>没有作业在等重试。失败的作业要么已经放弃，要么还在第一次执行。</span>
          </div>
          <div v-for="q in queue" :key="q.id" class="rt-q" :class="{ warn: q.misrouted }">
            <div class="rt-q-top">
              <span class="rt-attempt">第 {{ q.attempt }}/{{ q.maxAttempts }} 次</span>
              <b>{{ q.taskTitle }}</b>
              <span class="rt-count" :class="{ soon: countdown(q) <= 30 }">{{ countText(q) }}</span>
            </div>
            <div class="rt-q-target">{{ q.target }}</div>
            <div class="rt-q-err">
              <span class="rt-cls" :style="{ color: FAIL_META[q.cls].color, borderColor: FAIL_META[q.cls].color }">
                {{ FAIL_META[q.cls].label }}
              </span>
              {{ q.error }}
            </div>
            <div v-if="q.misrouted" class="rt-q-warn">
              <WarningOutline />
              <span>按当前策略，这类失败不该重试。这条是策略修改之前排进来的，建议放弃。</span>
            </div>
            <div class="rt-q-foot">
              <span class="rt-q-policy">{{ q.policyName }}</span>
              <span class="rt-spacer" />
              <AButton
                size="sm"
                variant="ghost"
                :loading="acting === q.id && actingAct === 'drop'"
                :disabled="acting !== 0"
                @click="dropRetry(q)"
              >
                放弃
              </AButton>
              <AButton
                size="sm"
                :loading="acting === q.id && actingAct === 'now'"
                :disabled="acting !== 0"
                @click="retryNow(q)"
              >
                立即重试
              </AButton>
            </div>
          </div>
          <p class="rt-queue-note">
            倒计时到 0 不代表一定重试：策略关闭、任务被暂停、或总窗口已过，都会让它停在这里等人。
          </p>
        </div>
        </template>
      </div>

      <!-- ============ 策略 ============ -->
      <div class="rt-sec-head rt-strategy-head">
        <h3>重试策略</h3>
        <span>一条策略 = 覆盖哪几类失败 + 等多久 + 试几次 + 用完之后做什么</span>
      </div>

      <div v-if="firstLoading" class="rt-policies rt-policies--mirror" aria-busy="true" aria-label="正在加载重试策略">
        <article v-for="n in 2" :key="n" class="rt-policy rt-policy--mirror">
          <header class="rt-p-head">
            <span class="sk-b rt-m-pstate" />
            <div class="rt-p-name">
              <span class="sk-b rt-m-pname" />
              <span class="sk-b rt-m-pnote" />
            </div>
            <span class="sk-b rt-m-pswitch" />
          </header>
          <div class="rt-p-body">
            <div class="rt-p-tags">
              <span class="sk-b rt-m-ptag" /><span class="sk-b rt-m-ptag" /><span class="sk-b rt-m-ptag" />
            </div>
            <div class="rt-bars rt-bars--mirror">
              <div class="rt-bars-grid">
                <div v-for="i in 4" :key="i" class="rt-bar-wrap">
                  <span class="sk-b rt-m-bar" :style="{ height: 16 + ((i * 13) % 34) + 'px' }" />
                </div>
              </div>
            </div>
            <div class="rt-p-foot">
              <span class="sk-b rt-m-pfoot" />
              <span class="sk-b rt-m-pfoot sm" />
            </div>
          </div>
        </article>
      </div>

      <div v-else class="rt-policies">
        <article v-for="p in policies" :key="p.id" class="rt-policy" :class="{ off: !p.enabled }">
          <header class="rt-p-head">
            <span class="rt-p-state" :class="p.enabled ? 'on' : 'off'" />
            <div class="rt-p-name">
              <h4>{{ p.name }}</h4>
              <p>{{ p.note }}</p>
            </div>
            <button
              v-if="canManage"
              class="rt-switch"
              :class="{ on: p.enabled, 'is-busy': toggleBusy === p.id }"
              :title="p.enabled ? '停用' : '启用'"
              :disabled="toggleBusy !== null"
              :aria-busy="toggleBusy === p.id ? 'true' : undefined"
              :aria-label="`${p.enabled ? '停用' : '启用'}策略 ${p.name}`"
              @click="togglePolicy(p)"
            >
              <i />
            </button>
            <AuroraMenu v-if="canManage" :options="policyMenu(p)" @select="(k: string) => onPolicyMenu(String(k), p)">
              <button class="rt-dots" title="更多"><EllipsisHorizontalOutline /></button>
            </AuroraMenu>
          </header>

          <div class="rt-p-body">
            <div class="rt-p-tags">
              <span v-for="c in p.classes" :key="c" class="rt-tag" :style="{ color: FAIL_META[c].color, borderColor: `color-mix(in srgb, ${FAIL_META[c].color} 32%, transparent)` }">
                {{ FAIL_META[c].short }}
              </span>
              <span class="rt-tag scope">{{ p.kinds.length ? p.kinds.map((k) => KIND_META[k as TaskKind]?.label || k).join(' / ') : '全部任务' }}</span>
            </div>

            <div v-if="planOf(p).length" class="rt-bars" :title="scheduleText(p)">
              <div class="rt-bars-grid">
                <div v-for="x in planOf(p)" :key="x.n" class="rt-bar-wrap">
                  <span class="rt-bar-val">{{ shortSpan(x.waitSec) }}</span>
                  <i class="rt-bar" :style="{ height: `${barHeight(x.waitSec, p)}%` }" />
                  <span class="rt-bar-n">#{{ x.n }}</span>
                </div>
              </div>
              <div class="rt-bars-foot">
                <span>最晚 {{ windowText(p) }} 后放弃</span>
                <span>{{ BACKOFF_META[p.mode].label }}<template v-if="p.jitter"> · 抖动 {{ p.jitter }}%</template></span>
              </div>
            </div>
            <div v-else class="rt-none">
              <PauseOutline />
              <b>不重试</b>
              <span>命中后直接{{ EXHAUST_META[p.onExhaust].label }}</span>
            </div>

            <div class="rt-p-foot">
              <span class="rt-p-exhaust">用完：{{ EXHAUST_META[p.onExhaust].label }}</span>
              <span class="rt-p-stat">
                7 天命中 <b>{{ p.hit7d || 0 }}</b> 次<template v-if="p.saved7d"> · 救回 <b>{{ p.saved7d }}</b></template>
              </span>
              <AButton
                v-if="canManage"
                size="sm"
                variant="ghost"
                class="rt-p-edit"
                :disabled="toggleBusy !== null"
                @click="openPolicy(p)"
              >
                <CreateOutline />编辑
              </AButton>
            </div>
          </div>
        </article>
      </div>

      <!-- ============ 效果 ============ -->
      <div class="rt-split rt-split-2">
        <div class="card rt-effect">
          <div class="rt-sec-head">
            <h3>按类型的重试效果</h3>
            <span>7 天</span>
          </div>
          <div v-if="firstLoading" class="rt-echart" aria-busy="true" aria-label="正在加载按类型的重试效果">
            <div v-for="n in 5" :key="n" class="rt-erow rt-erow--mirror">
              <span class="sk-b rt-m-edot" />
              <span class="sk-b rt-m-ename" />
              <div class="rt-ebar"><span class="sk-b rt-m-ebase" /></div>
              <span class="sk-b rt-m-enum" />
            </div>
          </div>
          <div v-else class="rt-echart">
            <div v-for="s in stats" :key="s.cls" class="rt-erow">
              <span class="rt-edot" :style="{ background: FAIL_META[s.cls as FailClass].color }" />
              <span class="rt-ename">{{ FAIL_META[s.cls as FailClass].label }}</span>
              <div class="rt-ebar">
                <i class="base" :style="{ width: `${pct(s.failed, maxFailed)}%` }" />
                <i class="tried" :style="{ width: `${pct(s.retried, maxFailed)}%` }" />
                <i class="saved" :style="{ width: `${pct(s.saved, maxFailed)}%` }" />
                <i v-if="s.worse" class="worse" :style="{ left: `${pct(s.retried, maxFailed)}%`, width: `${pct(s.worse, maxFailed)}%` }" />
              </div>
              <span class="rt-enum">{{ s.failed }} / {{ s.retried }} / {{ s.saved }}</span>
            </div>
          </div>
          <div class="rt-legend">
            <span><i class="base" />失败</span>
            <span><i class="tried" />重试</span>
            <span><i class="saved" />救回</span>
            <span><i class="worse" />更糟</span>
          </div>
          <p class="rt-note">
            统计来自近 7 天真实登记的失败作业与重试记录，按错误特征归到对应类别；认证与配置类的重试不会成功，默认策略把它们排除在外。
          </p>
        </div>

        <div class="card rt-cases">
          <div class="rt-sec-head">
            <h3>值得看的几次重试</h3>
            <span>好坏都有</span>
          </div>
          <template v-if="firstLoading">
            <div v-for="n in 3" :key="n" class="rt-case rt-case--mirror" aria-busy="true">
              <div class="rt-case-top">
                <span class="sk-b rt-m-cdot" />
                <span class="sk-b rt-m-ctask" />
                <span class="sk-b rt-m-cres" />
              </div>
              <span class="sk-b rt-m-cnote" />
              <span class="sk-b rt-m-cmeta" />
            </div>
          </template>
          <template v-else>
          <div v-if="!cases.length" class="rt-case">近 7 天还没有重试过的记录。失败作业命中策略入队并执行后会出现在这里。</div>
          <div v-for="(c, ci) in cases" :key="ci" class="rt-case" :class="c.result">
            <div class="rt-case-top">
              <span class="rt-case-dot" />
              <b>{{ c.task }}</b>
              <span class="rt-case-res">{{ c.result === 'saved' ? '救回' : c.result === 'worse' ? '更糟' : '未救回' }}</span>
            </div>
            <p>{{ c.note }}</p>
            <span class="rt-case-at mono">{{ c.at }} · {{ FAIL_META[c.cls as FailClass].short }}</span>
          </div>
          </template>
        </div>
      </div>

      <div class="rt-tip">
        <InformationCircleOutline />
        <span>
          重试不是免费的：每次重试都占一个并发位、写一条运行记录、失败时再发一次通知。
          所以「退避 + 上限」比「多试几次」重要——上限决定最长多久能发现真问题，退避决定会不会把对方打疼。
        </span>
      </div>
      </template>
    </div>

    <!-- ============ 策略抽屉 ============ -->
    <AuroraDrawer
      v-if="editing"
      :show="true"
      size="lg"
      :meta="form.id ? `重试策略 · #${form.id}` : '重试策略'"
      :title="form.id ? '编辑策略' : '新建策略'"
      subtitle="改完对下一次失败与队列中尚未派发的重试生效"
      @update:show="(v: boolean) => !v && closePolicy()"
      :busy="saving">
      <template #icon><RepeatOutline /></template>
      <div @input="touched = true" @change="touched = true">
          <div class="rt-block">
            <h4>策略名称</h4>
            <div class="rt-input"><input v-model="form.name" placeholder="例如 瞬时故障自动重试" /></div>
            <div class="rt-input rt-input-area"><textarea v-model="form.note" rows="2" placeholder="这条策略解决什么问题，写给半年后的人看" /></div>
          </div>

          <div class="rt-block">
            <h4>覆盖哪几类失败 <em>可多选</em></h4>
            <div class="rt-checks">
              <button
                v-for="c in classKeys"
                :key="c"
                class="rt-check"
                :class="[c, { on: form.classes.includes(c) }]"
                @click="toggleClass(c)"
              >
                <span class="rt-dot" :style="{ background: FAIL_META[c].color }" />
                {{ FAIL_META[c].label }}
                <i v-if="form.classes.includes(c)"><CheckmarkOutline /></i>
              </button>
            </div>
            <p v-if="form.classes.includes('auth') || form.classes.includes('config')" class="rt-inline-warn">
              <WarningOutline />
              认证与配置类失败是确定性的，重试不会成功。这两类的次数建议设为 0。
            </p>
          </div>

          <div class="rt-block">
            <h4>作用范围</h4>
            <div class="rt-checks">
              <button class="rt-check small" :class="{ on: !form.kinds.length }" @click="form.kinds = []">
                全部任务
                <i v-if="!form.kinds.length"><CheckmarkOutline /></i>
              </button>
              <button
                v-for="k in kindKeys"
                :key="k"
                class="rt-check small"
                :class="{ on: form.kinds.includes(k) }"
                @click="toggleKind(k)"
              >
                {{ KIND_META[k].label }}
                <i v-if="form.kinds.includes(k)"><CheckmarkOutline /></i>
              </button>
            </div>
            <p class="rt-hint">一个都不选表示全部任务；选了就只对这些类型生效。</p>
          </div>

          <div class="rt-block">
            <h4>试几次</h4>
            <div class="rt-attempt-row">
              <button v-for="n in 7" :key="n" class="rt-num-btn" :class="{ on: form.maxAttempts === n - 1 }" @click="form.maxAttempts = n - 1">
                {{ n - 1 }}
              </button>
              <span class="rt-attempt-x">次</span>
              <span class="rt-hint inline">0 表示不重试，直接走「用完之后」的动作</span>
            </div>
          </div>

          <div v-if="form.maxAttempts > 0" class="rt-block">
            <h4>间隔怎么拉长</h4>
            <div class="seg rt-modes">
              <button v-for="m in (['fixed', 'exp', 'linear'] as BackoffMode[])" :key="m" :class="{ on: form.mode === m }" @click="form.mode = m">
                {{ BACKOFF_META[m].label }}
              </button>
            </div>
            <div class="rt-nums">
              <label><span>首次等待（秒）</span><input v-model.number="form.baseSec" type="number" min="0" max="3600" /></label>
              <label v-if="form.mode === 'exp'"><span>每次倍数</span><input v-model.number="form.factor" type="number" min="1" max="20" step="0.5" /></label>
              <label><span>单次上限（秒）</span><input v-model.number="form.capSec" type="number" min="0" max="86400" /></label>
              <label><span>抖动（%）</span><input v-model.number="form.jitter" type="number" min="0" max="50" /></label>
              <label><span>总窗口（分钟）</span><input v-model.number="form.windowMin" type="number" min="0" max="1440" /></label>
            </div>
            <p class="rt-hint">抖动是为了避免同一批任务在同一秒一起重试；总窗口到点就放弃，哪怕次数还没用完。</p>
          </div>

          <div class="rt-block">
            <h4>用完之后</h4>
            <div class="rt-exhaust">
              <button
                v-for="e in exhaustKeys"
                :key="e"
                class="rt-ex"
                :class="{ on: form.onExhaust === e }"
                @click="form.onExhaust = e"
              >
                <b>{{ EXHAUST_META[e].label }}</b>
                <span>{{ EXHAUST_META[e].note }}</span>
              </button>
            </div>
            <div v-if="form.onExhaust === 'fallback'" class="rt-input"><input v-model="form.fallback" placeholder="备用通道，例如 备用 CDN 账户 / 备用源站" /></div>
          </div>

          <div class="rt-preview">
            <div class="rt-preview-head">
              <b>预览</b>
              <span v-if="previewPlan.length">{{ previewPlan.length }} 次 · 最晚 {{ shortSpan(previewPlan[previewPlan.length - 1].atSec) }} 后放弃</span>
              <span v-else>不重试</span>
            </div>
            <div v-if="previewPlan.length" class="rt-preview-bars">
              <div v-for="x in previewPlan" :key="x.n" class="rt-pv">
                <span>{{ shortSpan(x.waitSec) }}</span>
                <i :style="{ height: `${barHeight(x.waitSec, previewPolicy)}%` }" />
                <em>#{{ x.n }}</em>
              </div>
            </div>
            <p class="rt-preview-text">{{ previewText }}</p>
          </div>

          <div v-for="(iss, i) in issues" :key="i" class="rt-issue" :class="iss.level">
            <WarningOutline v-if="iss.level === 'error'" />
            <InformationCircleOutline v-else />
            {{ iss.text }}
          </div>
      </div>

      <template #foot>
        <AButton
          v-if="form.id"
          variant="ghost"
          class="rt-danger"
          :disabled="saving"
          @click="askDelete(form.id)"
        >
          <TrashOutline />删除
        </AButton>
        <span class="rt-spacer" />
        <AButton :disabled="saving" @click="closePolicy">取消</AButton>
        <AButton variant="primary" :loading="saving" :disabled="saving" @click="savePolicy">保存</AButton>
      </template>
    </AuroraDrawer>

    <!-- ============ 判定器 ============ -->
    <AppModal
      v-if="showProbe"
      title="这条错误，值得重试吗"
      subtitle="粘贴一条真实的错误文本，看它会被分到哪一类、会走哪条策略"
      :icon="FlaskOutline"
      size="lg"

      @close="showProbe = false"
    >
      <div class="rt-probe">
        <div class="rt-samples">
          <span>试一试：</span>
          <button v-for="s in samples" :key="s.label" class="rt-sample" @click="probeText = s.text">{{ s.label }}</button>
        </div>
        <div class="rt-input rt-input-area">
          <textarea v-model="probeText" rows="3" placeholder="例如：CloudFront API 返回 403 AccessDenied，AccessKey 已过期" />
        </div>

        <div v-if="probeText.trim()" class="rt-result" :class="probe.cls">
          <div class="rt-res-head">
            <span class="rt-res-dot" :style="{ background: FAIL_META[probe.cls].color }" />
            <b>{{ FAIL_META[probe.cls].label }}</b>
            <span class="rt-verdict" :class="FAIL_META[probe.cls].verdict">{{ VERDICT_META[FAIL_META[probe.cls].verdict].label }}</span>
            <span class="rt-res-conf">{{ probe.confidence === 'high' ? '置信度高' : '置信度低' }}</span>
          </div>
          <div class="rt-hits">
            <span>命中特征</span>
            <b v-for="h in probe.hits" :key="h" class="mono">{{ h }}</b>
            <em v-if="!probe.hits.length">没有匹配到任何规则，落到「未识别」</em>
          </div>
          <p class="rt-res-why">{{ FAIL_META[probe.cls].why }}</p>
          <div class="rt-res-plan">
            <b>{{ probeExplain }}</b>
            <span>建议：{{ FAIL_META[probe.cls].advice }}</span>
          </div>
          <div v-if="probePolicy" class="rt-res-policy">
            命中策略：<b>{{ probePolicy.name }}</b>
            <template v-if="probePlan.length">
              · {{ probePlan.map((x) => shortSpan(x.waitSec)).join(' → ') }}
            </template>
          </div>
        </div>
        <div v-else class="rt-probe-empty">
          输入错误文本后会实时分类。分类只看特征词，不看上下文——所以它给的是「大概率」，不是结论。
        </div>
      </div>
    </AppModal>

    <ConfirmDialog
      v-if="pendingDelete"
      danger
      title="删除这条策略？"
      :subtitle="pendingDelete.name"
      :message="`删除后，命中这类失败的作业不会自动重试。已经在队列里的重试继续执行，不受影响。`"
      confirm-text="删除策略"
      :busy="saving"
      hint="删除后无法恢复"
      @close="pendingDelete = null"
      @confirm="doDelete"
    />

  </section>
</template>

<script setup lang="ts">
import AuroraMenu from '../components/AuroraMenu.vue';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import {
  AddOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronDownOutline,
  ChevronForwardOutline,
  CloseOutline,
  CreateOutline,
  EllipsisHorizontalOutline,
  FlaskOutline,
  InformationCircleOutline,
  PauseOutline,
  PlayOutline,
  RefreshOutline,
  RepeatOutline,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import AButton from '../components/AButton.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import { KIND_META, KIND_ORDER, type TaskKind } from '../tasks';
import { vSheet } from '../sheet';
import {
  BACKOFF_META,
  classify,
  EXHAUST_META,
  explain,
  FAIL_META,
  matchPolicy,
  planOf,
  retryable,
  scheduleText,
  shortSpan,
  validatePolicy,
  VERDICT_META,
  windowText,
  type BackoffMode,
  type ClassStat,
  type FailClass,
  type RetryJob,
  type RetryPolicy,
} from '../retries';

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !firstLoading.value);
const saving = ref(false);
const acting = ref(0);
const actingAct = ref<'' | 'now' | 'drop'>('');
const toggleBusy = ref<number | null>(null);
const policies = ref<RetryPolicy[]>([]);
const queue = ref<RetryJob[]>([]);
const canManage = ref(false);
const stats = ref<ClassStat[]>([]);
const cases = ref<any[]>([]);
const openCls = ref<FailClass | null>(null);
const flashQueue = ref(false);

const editing = ref(false);
const form = reactive<any>({
  id: 0,
  name: '',
  note: '',
  enabled: true,
  classes: [],
  kinds: [],
  maxAttempts: 2,
  mode: 'exp',
  baseSec: 5,
  factor: 6,
  capSec: 300,
  jitter: 20,
  onExhaust: 'notify',
  fallback: '',
  windowMin: 10,
});

const showProbe = ref(false);
const probeText = ref('');
const pendingDelete = ref<RetryPolicy | null>(null);

let tickTimer: any = null;
let flashTimer: any = null;

const classKeys: FailClass[] = ['transient', 'rate-limit', 'auth', 'not-ready', 'config', 'unreachable', 'unknown'];
const kindKeys = KIND_ORDER;
const exhaustKeys: RetryPolicy['onExhaust'][] = ['notify', 'pause', 'fallback'];

const samples = [
  { label: '403 AccessKey 过期', text: 'CloudFront API 返回 403 AccessDenied（InvalidAccessKeyId），AccessKey 已过期' },
  { label: '429 限流', text: 'CDN 刷新接口返回 429 Too Many Requests，QPS 超出 20/s 限制' },
  { label: '502 源站', text: '源站返回 502（upstream connect error，连接被拒）' },
  { label: 'DNS 还没生效', text: 'DNS 验证失败：TXT 记录未生效（NXDOMAIN）' },
  { label: '参数格式错', text: '400 InvalidParameter：域名格式不合法' },
  { label: '超时', text: '请求超时（30s），ETIMEDOUT' },
];

/* ---------------- 加载 ---------------- */

async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/retries/overview', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const d = res?.data ?? res;
    policies.value = d?.policies || [];
    queue.value = d?.queue || [];
    stats.value = d?.stats || [];
    cases.value = d?.cases || [];
    canManage.value = !!d?.canManage;
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error('刷新失败，当前显示的是上一次的重试策略与队列');
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

/* ---------------- 统计 ---------------- */

const totals = computed(() => {
  const failed = stats.value.reduce((n, s) => n + s.failed, 0);
  const retried = stats.value.reduce((n, s) => n + s.retried, 0);
  const saved = stats.value.reduce((n, s) => n + s.saved, 0);
  const worse = stats.value.reduce((n, s) => n + s.worse, 0);
  const retryableCount = stats.value.filter((s) => retryable(s.cls)).reduce((n, s) => n + s.failed, 0);
  return { failed, retried, saved, worse, retryable: retryableCount, sources: 0 };
});
const sourceCount = computed(() => new Set(stats.value.filter((s) => s.failed > 0).map((s) => s.cls)).size);
const maxFailed = computed(() => Math.max(1, ...stats.value.map((s) => s.failed)));
const classes = computed(() => stats.value);

const misrouted = computed(() => queue.value.filter((q) => q.misrouted));

const brief = computed(() => {
  if (!totals.value.failed && !queue.value.length) {
    return {
      tone: 'ok',
      title: '近 7 天没有登记到失败作业',
      sub: '失败的后台作业会被自动分类：命中策略的进入队列按退避重试，认证与配置类直接交回人工。',
    };
  }
  if (misrouted.value.length) {
    return {
      tone: 'warn',
      title: `7 天 ${totals.value.failed} 次失败，重试 ${totals.value.retried} 次救回 ${totals.value.saved} 次`,
      sub: `队列里有 ${misrouted.value.length} 条重试对应的策略已停用或不再覆盖该失败类型，建议放弃或重新启用策略。`,
    };
  }
  return {
    tone: 'ok',
    title: `${totals.value.failed} 次失败，${totals.value.saved} 次靠重试救回来`,
    sub: queue.value.length ? `还有 ${queue.value.length} 条在队列里等下一次重试。` : '队列里没有等待重试的作业。',
  };
});

function pct(a: number, b: number) {
  if (!b) return 0;
  return Math.round((a / b) * 100);
}

function policyNameOf(cls: FailClass) {
  const p = matchPolicy(policies.value, cls);
  return p ? p.name : '没有策略覆盖';
}

/* ---------------- 倒计时 ---------------- */

function countdown(q: RetryJob) {
  return Math.max(0, Math.round(q.nextInSec || 0));
}
function countText(q: RetryJob) {
  const s = countdown(q);
  if (s <= 0) return '正在执行';
  return `${s} 秒后`;
}

/* ---------------- 退避图 ---------------- */

function barHeight(sec: number, p: RetryPolicy) {
  const plan = planOf(p);
  const max = Math.max(1, ...plan.map((x) => x.waitSec));
  if (sec <= 0) return 12;
  // 对数刻度：5 秒和 5 分钟要能放在同一张图里
  const h = 22 + (Math.log(1 + sec) / Math.log(1 + max)) * 78;
  return Math.round(Math.min(100, h));
}

/* ---------------- 队列操作 ---------------- */

async function retryNow(q: RetryJob) {
  if (acting.value) return;
  acting.value = q.id;
  actingAct.value = 'now';
  try {
    const res = await api<any>('POST', '/retries/queue', { id: q.id, action: 'now' });
    if (res?.code !== 0 && res?.code !== undefined) {
      appToast.error(`立即重试「${q.taskTitle}」失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    appToast.ok(`已立即重试「${q.taskTitle}」`);
    await load(true);
    flash();
  } catch {
    appToast.error(`立即重试「${q.taskTitle}」失败：网络异常`);
  } finally {
    acting.value = 0;
    actingAct.value = '';
  }
}

async function dropRetry(q: RetryJob) {
  if (acting.value) return;
  acting.value = q.id;
  actingAct.value = 'drop';
  try {
    const res = await api<any>('POST', '/retries/queue', { id: q.id, action: 'drop' });
    if (res?.code !== 0 && res?.code !== undefined) {
      appToast.error(`放弃「${q.taskTitle}」的重试失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    appToast.ok(`已放弃「${q.taskTitle}」的下一次重试`);
    await load(true);
    flash();
  } catch {
    appToast.error(`放弃「${q.taskTitle}」的重试失败：网络异常`);
  } finally {
    acting.value = 0;
    actingAct.value = '';
  }
}

function flash() {
  flashQueue.value = true;
  if (flashTimer) window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => (flashQueue.value = false), 900);
}

function focusMisrouted() {
  flash();
  const el = document.querySelector('.rt-q.warn');
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/* ---------------- 策略操作 ---------------- */

function openPolicy(p?: RetryPolicy) {
  if (p) {
    Object.assign(form, {
      id: p.id,
      name: p.name,
      note: p.note,
      enabled: p.enabled,
      classes: [...p.classes],
      kinds: [...p.kinds],
      maxAttempts: p.maxAttempts,
      mode: p.mode,
      baseSec: p.baseSec,
      factor: p.factor,
      capSec: p.capSec,
      jitter: p.jitter,
      onExhaust: p.onExhaust,
      fallback: p.fallback,
      windowMin: p.windowMin,
    });
  } else {
    Object.assign(form, {
      id: 0,
      name: '',
      note: '',
      enabled: true,
      classes: ['transient'],
      kinds: [],
      maxAttempts: 3,
      mode: 'exp',
      baseSec: 5,
      factor: 6,
      capSec: 300,
      jitter: 20,
      onExhaust: 'notify',
      fallback: '',
      windowMin: 10,
    });
  }
  touched.value = false;
  editing.value = true;
}

function closePolicy() {
  if (saving.value) return;
  editing.value = false;
}

function toggleClass(c: FailClass) {
  touched.value = true;
  const i = form.classes.indexOf(c);
  if (i >= 0) form.classes.splice(i, 1);
  else form.classes.push(c);
}

function toggleKind(k: TaskKind) {
  touched.value = true;
  const i = form.kinds.indexOf(k);
  if (i >= 0) form.kinds.splice(i, 1);
  else form.kinds.push(k);
}

const previewPolicy = computed<RetryPolicy>(() => ({
  id: form.id,
  name: form.name || '当前策略',
  note: '',
  enabled: true,
  classes: form.classes,
  kinds: form.kinds,
  maxAttempts: form.maxAttempts,
  mode: form.mode,
  baseSec: form.baseSec,
  factor: form.factor,
  capSec: form.capSec,
  jitter: form.jitter,
  onExhaust: form.onExhaust,
  fallback: form.fallback,
  windowMin: form.windowMin,
}));

const previewPlan = computed(() => planOf(previewPolicy.value));

const previewText = computed(() => {
  if (!previewPlan.value.length) return '命中后不重试，直接按「用完之后」的动作处理。';
  const total = previewPlan.value[previewPlan.value.length - 1].atSec;
  return `第一次失败后等 ${shortSpan(previewPlan.value[0].waitSec)} 再试，一共 ${previewPlan.value.length} 次，最晚 ${shortSpan(total)} 后交给「${EXHAUST_META[form.onExhaust as RetryPolicy['onExhaust']].label}」。`;
});

const touched = ref(false);
const issues = computed(() => (editing.value && touched.value ? validatePolicy(previewPolicy.value, policies.value) : []));

async function togglePolicy(p: RetryPolicy) {
  if (toggleBusy.value !== null) return;
  const next = !p.enabled;
  toggleBusy.value = p.id;
  try {
    const res = await api<any>('POST', '/retries/toggle', { id: p.id, enabled: next });
    if (res?.code !== 0 && res?.code !== undefined) {
      appToast.error(`${next ? '启用' : '停用'}策略「${p.name}」失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    appToast.ok(`策略「${p.name}」已${next ? '启用' : '停用'}`);
    await load(true);
  } catch {
    appToast.error(`${next ? '启用' : '停用'}策略「${p.name}」失败：网络异常`);
  } finally {
    toggleBusy.value = null;
  }
}

function policyMenu(p: RetryPolicy) {
  return [
    { label: '编辑', key: 'edit' },
    { label: p.enabled ? '停用' : '启用', key: 'toggle' },
    { type: 'divider', key: 'd' },
    { label: '删除', key: 'delete' },
  ];
}

function onPolicyMenu(k: string, p: RetryPolicy) {
  if (k === 'edit') openPolicy(p);
  else if (k === 'toggle') togglePolicy(p);
  else if (k === 'delete') pendingDelete.value = p;
}

function askDelete(id: number) {
  const p = policies.value.find((x) => x.id === id);
  if (p) pendingDelete.value = p;
}

async function doDelete() {
  if (!pendingDelete.value || saving.value) return;
  const target = pendingDelete.value;
  saving.value = true;
  try {
    const res = await api<any>('POST', '/retries/delete', { id: target.id });
    if (res?.code !== 0 && res?.code !== undefined) {
      appToast.error(`删除策略「${target.name}」失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    appToast.ok(`已删除策略「${target.name}」`);
    pendingDelete.value = null;
    editing.value = false;
    await load(true);
  } catch {
    appToast.error(`删除策略「${target.name}」失败：网络异常`);
  } finally {
    saving.value = false;
  }
}

async function savePolicy() {
  if (saving.value) return;
  touched.value = true;
  if (issues.value.some((x) => x.level === 'error')) return;
  const isEdit = !!form.id;
  const name = String(form.name || '').trim() || '未命名策略';
  saving.value = true;
  try {
    const res = await api<any>('POST', '/retries/save', { policy: { ...previewPolicy.value, enabled: form.enabled } });
    if (res?.code !== 0 && res?.code !== undefined) {
      appToast.error(`${isEdit ? '保存' : '创建'}策略「${name}」失败：${res?.msg || '请稍后重试'}`);
      return;
    }
    appToast.ok(isEdit ? `已保存策略「${name}」` : `已创建策略「${name}」`);
    editing.value = false;
    await load(true);
  } catch {
    appToast.error(`${isEdit ? '保存' : '创建'}策略「${name}」失败：网络异常`);
  } finally {
    saving.value = false;
  }
}

/* ---------------- 判定器 ---------------- */

function openProbe() {
  showProbe.value = true;
  if (!probeText.value) probeText.value = '';
}

const probe = computed(() => classify(probeText.value));
const probePolicy = computed(() => matchPolicy(policies.value, probe.value.cls));
const probePlan = computed(() => (probePolicy.value ? planOf(probePolicy.value) : []));
const probeExplain = computed(() => explain(probe.value.cls, probePolicy.value));

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (pendingDelete.value) pendingDelete.value = null;
  else if (showProbe.value) showProbe.value = false;
  else if (editing.value) closePolicy();
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  load();
  // 队列里的倒计时是相对值，每秒减一格；到 0 就停在「正在执行」，不假装成功
  tickTimer = setInterval(() => {
    queue.value.forEach((q) => {
      if (q.nextInSec > 0) q.nextInSec -= 1;
    });
  }, 1000);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  clearInterval(tickTimer);
  if (flashTimer) window.clearTimeout(flashTimer);
});
</script>

<style scoped>
.rt-page { padding-bottom: 40px; }

/* ---------------- 结论 ---------------- */
.rt-brief {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 16px; margin-bottom: 16px;
  border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--surface); box-shadow: var(--shadow-sm);
}
.rt-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 28%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--warn) 8%, var(--surface)), var(--surface) 64%);
}
.rt-brief-ico {
  width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, currentColor 12%, transparent);
  color: var(--accent);
}
.rt-brief.warn .rt-brief-ico { color: var(--warn); }
.rt-brief-ico svg { width: 16px; height: 16px; }
.rt-brief-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.rt-brief-t b { font-size: 13px; font-weight: 500; }
.rt-brief-t span { font-size: 11.5px; color: var(--text-3); line-height: 1.5; }
.rt-brief-go { flex: 0 0 auto; }

.kpi .l .short { display: none; }

/* ---------------- 两栏 ---------------- */
.rt-split { display: grid; grid-template-columns: 1.42fr 1fr; gap: 12px; align-items: start; }
.rt-split-2 { grid-template-columns: 1fr 1fr; margin-top: 12px; }

.rt-sec-head {
  display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap;
  padding: 14px 16px 10px;
}
.rt-sec-head h3 { margin: 0; font-size: 12.5px; font-weight: 500; }
.rt-sec-head span { font-size: 10.5px; color: var(--text-4); }
.rt-strategy-head { padding: 24px 2px 10px; }

/* ---------------- 分类表 ---------------- */
.rt-tax { padding-bottom: 12px; }
.rt-rows { display: flex; flex-direction: column; padding: 0 10px; }
.rt-row {
  border-radius: 10px; cursor: pointer;
  transition: background var(--dur-1);
}
.rt-row:hover { background: var(--surface-2); }
.rt-row.open { background: var(--surface-2); }
.rt-row-main {
  display: flex; align-items: center; gap: 9px;
  padding: 9px 8px; min-height: 46px;
}
.rt-dot { width: 7px; height: 7px; border-radius: 50%; flex: 0 0 auto; }
.rt-name { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.rt-name b { font-size: 12px; font-weight: 500; }
.rt-name span {
  font-size: 10px; color: var(--text-4);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.rt-verdict {
  flex: 0 0 auto; font-size: 9.5px; padding: 2px 6px; border-radius: 4px;
  border: 1px solid var(--line-2); color: var(--text-3); white-space: nowrap;
}
.rt-verdict.yes { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 32%, transparent); background: color-mix(in srgb, var(--ok) 9%, transparent); }
.rt-verdict.limit { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); background: color-mix(in srgb, var(--warn) 8%, transparent); }
.rt-verdict.later { color: var(--info); border-color: color-mix(in srgb, var(--info) 30%, transparent); background: color-mix(in srgb, var(--info) 8%, transparent); }
.rt-verdict.no { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 30%, transparent); background: color-mix(in srgb, var(--danger) 8%, transparent); }
.rt-num { flex: 0 0 auto; font-size: 10px; color: var(--text-4); min-width: 34px; text-align: right; }
.rt-num b { font-size: 12px; font-weight: 500; color: var(--text-2); margin-right: 1px; }
.rt-chev { width: 12px; height: 12px; color: var(--text-4); flex: 0 0 auto; transition: transform var(--dur-2); }
.rt-row.open .rt-chev { transform: rotate(180deg); }

.rt-row-body { padding: 0 8px 12px 24px; }
.rt-why { margin: 0 0 8px; font-size: 11px; color: var(--text-3); line-height: 1.65; }
.rt-row-facts { display: flex; flex-direction: column; gap: 1px; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.rt-row-facts > div {
  display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 8px;
  padding: 6px 9px; background: var(--surface); font-size: 10.5px;
}
.rt-row-facts span { color: var(--text-4); }
.rt-row-facts b { font-weight: 500; color: var(--text-2); }
.rt-row-facts em { font-style: normal; color: var(--danger); }
.rt-tax-note {
  margin: 6px 16px 0; font-size: 10px; color: var(--text-4); line-height: 1.6;
  padding-top: 10px; border-top: 1px solid var(--line);
}

/* ---------------- 队列 ---------------- */
.rt-queue { padding-bottom: 12px; transition: box-shadow var(--dur-2); }
.rt-queue.flash { box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent); }
.rt-q {
  margin: 0 10px 8px; padding: 10px 11px;
  border: 1px solid var(--line); border-radius: 10px;
  background: var(--surface-2);
}
.rt-q.warn {
  border-color: color-mix(in srgb, var(--warn) 34%, var(--line));
  background: color-mix(in srgb, var(--warn) 5%, var(--surface-2));
}
.rt-q-top { display: flex; align-items: center; gap: 7px; }
.rt-attempt {
  flex: 0 0 auto; font-size: 9.5px; padding: 1px 5px; border-radius: 4px;
  color: var(--info); border: 1px solid color-mix(in srgb, var(--info) 30%, transparent);
  background: color-mix(in srgb, var(--info) 9%, transparent);
}
.rt-q-top b { flex: 1; min-width: 0; font-size: 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-count { flex: 0 0 auto; font-size: 10px; color: var(--text-3); font-family: var(--font-mono); }
.rt-count.soon { color: var(--warn); }
.rt-q-target { margin-top: 3px; font-size: 10px; color: var(--text-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-q-err {
  margin-top: 6px; font-size: 10.5px; color: var(--text-2); line-height: 1.55;
  display: flex; gap: 6px; align-items: flex-start;
}
.rt-cls {
  flex: 0 0 auto; font-size: 9px; padding: 1px 5px; border-radius: 4px;
  border: 1px solid currentColor; line-height: 14px; margin-top: 1px;
}
.rt-q-warn {
  display: flex; gap: 6px; margin-top: 7px; padding: 6px 8px;
  border-radius: 7px; font-size: 10px; line-height: 1.55; color: var(--warn);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
}
.rt-q-warn svg { width: 12px; height: 12px; flex: 0 0 auto; margin-top: 1px; }
.rt-q-foot { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
.rt-q-policy { font-size: 9.5px; color: var(--text-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-spacer { flex: 1; }
.rt-qempty {
  margin: 0 10px; padding: 22px 14px; border: 1px dashed var(--line-2); border-radius: 10px;
  text-align: center; display: flex; flex-direction: column; align-items: center; gap: 4px;
}
.rt-qempty svg { width: 20px; height: 20px; color: var(--ok); }
.rt-qempty b { font-size: 11.5px; font-weight: 500; }
.rt-qempty span { font-size: 10px; color: var(--text-4); line-height: 1.6; max-width: 260px; }
.rt-queue-note { margin: 2px 16px 0; font-size: 10px; color: var(--text-4); line-height: 1.6; }

/* ---------------- 策略卡 ---------------- */
.rt-policies { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.rt-policy {
  border: 1px solid var(--line); border-radius: var(--r-lg);
  background: var(--surface); box-shadow: var(--shadow-sm); overflow: hidden;
}
.rt-policy.off { opacity: .66; }
.rt-p-head { display: flex; align-items: flex-start; gap: 9px; padding: 14px 15px 9px; }
.rt-p-state { width: 6px; height: 6px; border-radius: 50%; margin-top: 6px; flex: 0 0 auto; }
.rt-p-state.on { background: var(--ok); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 16%, transparent); }
.rt-p-state.off { background: var(--text-4); }
.rt-p-name { flex: 1; min-width: 0; }
.rt-p-name h4 { margin: 0; font-size: 13px; font-weight: 500; }
.rt-p-name p { margin: 3px 0 0; font-size: 10.5px; color: var(--text-3); line-height: 1.55; }
.rt-switch {
  flex: 0 0 auto; width: 32px; height: 18px; border-radius: 9px; padding: 2px;
  border: 1px solid var(--line-2); background: var(--surface-3); cursor: pointer;
  display: flex; align-items: center; transition: background var(--dur-2), border-color var(--dur-2);
  margin-top: 2px;
}
.rt-switch i {
  width: 12px; height: 12px; border-radius: 50%; background: var(--text-4);
  transition: transform var(--dur-2) var(--ease), background var(--dur-2);
}
.rt-switch.on { background: color-mix(in srgb, var(--accent) 22%, transparent); border-color: color-mix(in srgb, var(--accent) 40%, transparent); }
.rt-switch.on i { transform: translateX(14px); background: var(--accent); }
.rt-dots {
  flex: 0 0 auto; width: 22px; height: 22px; border-radius: 6px;
  border: 0; background: transparent; color: var(--text-4);
  display: flex; align-items: center; justify-content: center; cursor: pointer;
}
.rt-dots:hover { background: var(--surface-3); color: var(--text-2); }
.rt-dots svg { width: 14px; height: 14px; }

.rt-p-body { padding: 0 15px 12px; }
.rt-p-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }
.rt-tag {
  font-size: 9.5px; padding: 1px 6px; border-radius: 4px; line-height: 15px;
  border: 1px solid var(--line-2); color: var(--text-3);
}
.rt-tag.scope { color: var(--text-4); border-style: dashed; }

.rt-bars { padding: 4px 0 0; }
.rt-bars-grid { display: flex; align-items: flex-end; gap: 10px; height: 78px; padding: 0 2px; }
.rt-bar-wrap { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; height: 100%; }
.rt-bar-val { font-size: 9.5px; color: var(--text-3); font-family: var(--font-mono); }
.rt-bar {
  width: 100%; max-width: 46px; border-radius: 4px 4px 2px 2px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--accent) 55%, transparent), color-mix(in srgb, var(--accent) 16%, transparent));
  border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  min-height: 5px; transition: height var(--dur-3) var(--ease);
}
.rt-bar-n { font-size: 9px; color: var(--text-4); font-family: var(--font-mono); }
.rt-bars-foot {
  display: flex; justify-content: space-between; gap: 8px;
  margin-top: 8px; padding-top: 7px; border-top: 1px solid var(--line);
  font-size: 9.5px; color: var(--text-4);
}
.rt-none {
  display: flex; align-items: center; gap: 8px;
  padding: 12px; border: 1px dashed var(--line-2); border-radius: 9px;
  font-size: 10.5px; color: var(--text-3);
}
.rt-none svg { width: 14px; height: 14px; color: var(--text-4); }
.rt-none b { font-weight: 500; font-size: 11px; color: var(--text-2); }
.rt-none span { color: var(--text-4); }

.rt-p-foot {
  display: flex; align-items: center; gap: 8px; margin-top: 10px;
  padding-top: 9px; border-top: 1px solid var(--line);
  font-size: 9.5px; color: var(--text-4);
}
.rt-p-exhaust { flex: 0 0 auto; }
.rt-p-stat { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-p-stat b { font-weight: 500; color: var(--text-2); }
.rt-p-edit { flex: 0 0 auto; }

/* ---------------- 效果 ---------------- */
.rt-effect { padding-bottom: 12px; }
.rt-echart { padding: 0 16px; display: flex; flex-direction: column; gap: 8px; }
.rt-erow { display: flex; align-items: center; gap: 8px; }
.rt-edot { width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto; }
.rt-ename { width: 62px; flex: 0 0 auto; font-size: 10px; color: var(--text-3); }
.rt-ebar { position: relative; flex: 1; height: 7px; border-radius: 4px; background: var(--surface-3); overflow: hidden; }
.rt-ebar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; }
.rt-ebar i.base { background: color-mix(in srgb, var(--text-4) 32%, transparent); }
.rt-ebar i.tried { background: color-mix(in srgb, var(--info) 68%, transparent); }
.rt-ebar i.saved { background: color-mix(in srgb, var(--ok) 78%, transparent); }
.rt-ebar i.worse { background: var(--danger); border-radius: 0 4px 4px 0; }
.rt-enum { width: 62px; flex: 0 0 auto; text-align: right; font-size: 9.5px; color: var(--text-4); font-family: var(--font-mono); }
.rt-legend { display: flex; gap: 12px; padding: 10px 16px 0; font-size: 9.5px; color: var(--text-4); flex-wrap: wrap; }
.rt-legend span { display: inline-flex; align-items: center; gap: 4px; }
.rt-legend i { width: 8px; height: 5px; border-radius: 2px; }
.rt-legend i.base { background: color-mix(in srgb, var(--text-4) 32%, transparent); }
.rt-legend i.tried { background: color-mix(in srgb, var(--info) 68%, transparent); }
.rt-legend i.saved { background: color-mix(in srgb, var(--ok) 78%, transparent); }
.rt-legend i.worse { background: var(--danger); }
.rt-note { margin: 9px 16px 0; font-size: 10px; color: var(--text-4); line-height: 1.65; }

.rt-cases { padding-bottom: 12px; }
.rt-case { margin: 0 12px 8px; padding: 9px 10px; border-radius: 9px; border: 1px solid var(--line); background: var(--surface-2); }
.rt-case.saved { border-color: color-mix(in srgb, var(--ok) 22%, var(--line)); }
.rt-case.worse { border-color: color-mix(in srgb, var(--danger) 26%, var(--line)); background: color-mix(in srgb, var(--danger) 4%, var(--surface-2)); }
.rt-case-top { display: flex; align-items: center; gap: 6px; }
.rt-case-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--ok); flex: 0 0 auto; }
.rt-case.worse .rt-case-dot { background: var(--danger); }
.rt-case-top b { flex: 1; min-width: 0; font-size: 11px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-case-res { font-size: 9px; color: var(--ok); }
.rt-case.worse .rt-case-res { color: var(--danger); }
.rt-case p { margin: 4px 0 4px; font-size: 10px; color: var(--text-3); line-height: 1.6; }
.rt-case-at { font-size: 9px; color: var(--text-4); }

.rt-tip {
  display: flex; gap: 8px; margin-top: 20px; padding: 11px 14px;
  border: 1px dashed var(--line-2); border-radius: var(--r-md);
  font-size: 11px; color: var(--text-3); line-height: 1.65;
}
.rt-tip svg { width: 14px; height: 14px; flex: 0 0 auto; margin-top: 1px; color: var(--text-4); }

/* ---------------- 策略抽屉 ---------------- */
/* 抽屉头部交给 AuroraDrawer，这里只留内容块 */
.rt-block { margin-bottom: 18px; }
.rt-block h4 {
  margin: 0 0 8px; font-size: 10.5px; font-weight: 500; color: var(--text-3);
  display: flex; align-items: center; gap: 6px;
}
.rt-block h4 em { font-style: normal; font-size: 9.5px; color: var(--text-4); }

.rt-input {
  display: flex; align-items: center; border: 1px solid var(--line-2);
  border-radius: 9px; background: var(--surface-2); padding: 0 10px;
  margin-bottom: 8px;
}
.rt-input:focus-within { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
.rt-input input, .rt-input textarea {
  width: 100%; border: 0; outline: none; background: transparent; color: var(--text);
  font-family: inherit; font-size: 12px; padding: 9px 0;
}
.rt-input-area { align-items: stretch; padding: 8px 10px; }
.rt-input-area textarea { resize: vertical; line-height: 1.6; min-height: 48px; }

.rt-checks { display: flex; flex-wrap: wrap; gap: 6px; }
.rt-check {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 9px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface-2);
  color: var(--text-3); font-size: 11px; font-family: inherit;
  transition: border-color var(--dur-1), background var(--dur-1), color var(--dur-1);
}
.rt-check:hover { border-color: var(--line-2); }
.rt-check.on {
  color: var(--text); border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
}
.rt-check.small { padding: 5px 8px; font-size: 10.5px; }
.rt-check i { display: flex; color: var(--accent); }
.rt-check i svg { width: 11px; height: 11px; }
.rt-inline-warn {
  display: flex; gap: 6px; margin: 8px 0 0; padding: 7px 9px;
  border-radius: 7px; font-size: 10px; line-height: 1.55; color: var(--warn);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
}
.rt-inline-warn svg { width: 12px; height: 12px; flex: 0 0 auto; margin-top: 1px; }
.rt-hint { margin: 7px 0 0; font-size: 9.5px; color: var(--text-4); line-height: 1.6; }
.rt-hint.inline { margin: 0; }

.rt-attempt-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.rt-num-btn {
  width: 34px; height: 30px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface-2);
  color: var(--text-3); font-size: 12px; font-family: var(--font-mono);
}
.rt-num-btn.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent);
}
.rt-attempt-x { font-size: 10px; color: var(--text-4); margin-right: 4px; }

.rt-modes { margin-bottom: 10px; }
.rt-nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.rt-nums label { display: flex; flex-direction: column; gap: 4px; }
.rt-nums span { font-size: 9.5px; color: var(--text-4); }
.rt-nums input {
  height: 30px; padding: 0 8px; border-radius: 8px;
  border: 1px solid var(--line); background: var(--surface-2);
  color: var(--text); font-size: 11.5px; font-family: var(--font-mono); outline: none;
}
.rt-nums input:focus { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }

.rt-exhaust { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.rt-ex {
  display: flex; flex-direction: column; gap: 3px; text-align: left;
  padding: 8px 9px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface-2); font-family: inherit;
}
.rt-ex b { font-size: 11px; font-weight: 500; color: var(--text-2); }
.rt-ex span { font-size: 9px; color: var(--text-4); line-height: 1.45; }
.rt-ex.on {
  border-color: color-mix(in srgb, var(--accent) 42%, var(--line));
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
}
.rt-ex.on b { color: var(--text); }

.rt-preview {
  padding: 11px 12px; margin: 4px 0 14px;
  border: 1px solid color-mix(in srgb, var(--accent) 24%, var(--line));
  border-radius: 10px; background: color-mix(in srgb, var(--accent) 4%, var(--surface-2));
}
.rt-preview-head { display: flex; align-items: baseline; gap: 8px; }
.rt-preview-head b { font-size: 10.5px; font-weight: 500; color: var(--accent); }
.rt-preview-head span { font-size: 9.5px; color: var(--text-3); }
.rt-preview-bars { display: flex; align-items: flex-end; gap: 8px; height: 62px; margin-top: 8px; }
.rt-pv { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; height: 100%; }
.rt-pv span { font-size: 9px; color: var(--text-3); font-family: var(--font-mono); }
.rt-pv i {
  width: 100%; max-width: 40px; min-height: 4px; border-radius: 3px 3px 1px 1px;
  background: color-mix(in srgb, var(--accent) 32%, transparent);
}
.rt-pv em { font-style: normal; font-size: 8.5px; color: var(--text-4); font-family: var(--font-mono); }
.rt-preview-text { margin: 8px 0 0; font-size: 10px; color: var(--text-3); line-height: 1.6; }

.rt-issue {
  display: flex; gap: 7px; align-items: flex-start;
  padding: 8px 10px; margin-bottom: 6px; border-radius: 8px;
  font-size: 10.5px; line-height: 1.55;
}
.rt-issue.error { color: var(--danger); border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent); background: color-mix(in srgb, var(--danger) 6%, var(--surface-2)); }
.rt-issue.warn { color: var(--warn); border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent); background: color-mix(in srgb, var(--warn) 5%, var(--surface-2)); }
.rt-issue svg { width: 12px; height: 12px; flex: 0 0 auto; margin-top: 1px; }

.rt-danger { color: var(--danger); }

/* ---------------- 判定器 ---------------- */
.rt-probe { display: flex; flex-direction: column; gap: 12px; }
.rt-samples { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.rt-samples > span { font-size: 10px; color: var(--text-4); }
.rt-sample {
  font-size: 10px; padding: 3px 8px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface-2); color: var(--text-3);
  font-family: inherit;
}
.rt-sample:hover { border-color: var(--line-2); color: var(--text-2); }
.rt-result {
  padding: 12px 13px; border-radius: 11px;
  border: 1px solid var(--line); background: var(--surface-2);
}
.rt-result.auth, .rt-result.config { border-color: color-mix(in srgb, var(--danger) 26%, transparent); background: color-mix(in srgb, var(--danger) 5%, var(--surface-2)); }
.rt-result.transient, .rt-result.unreachable, .rt-result.rate-limit { border-color: color-mix(in srgb, var(--warn) 22%, transparent); background: color-mix(in srgb, var(--warn) 4%, var(--surface-2)); }
.rt-result.not-ready { border-color: color-mix(in srgb, var(--info) 22%, transparent); background: color-mix(in srgb, var(--info) 4%, var(--surface-2)); }
.rt-res-head { display: flex; align-items: center; gap: 7px; }
.rt-res-dot { width: 7px; height: 7px; border-radius: 50%; }
.rt-res-head b { font-size: 13px; font-weight: 500; }
.rt-res-conf { margin-left: auto; font-size: 9.5px; color: var(--text-4); }
.rt-hits { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 9px; }
.rt-hits span { font-size: 9.5px; color: var(--text-4); }
.rt-hits b {
  font-size: 9.5px; font-weight: 400; padding: 1px 5px; border-radius: 4px;
  background: var(--surface-3); color: var(--text-2);
}
.rt-hits em { font-style: normal; font-size: 9.5px; color: var(--text-4); }
.rt-res-why { margin: 9px 0 0; font-size: 10.5px; color: var(--text-3); line-height: 1.65; }
.rt-res-plan {
  margin-top: 10px; padding: 9px 10px; border-radius: var(--r-md);
  background: var(--surface); border: 1px solid var(--line);
  display: flex; flex-direction: column; gap: 3px;
}
.rt-res-plan b { font-size: 11px; font-weight: 500; color: var(--text); line-height: 1.55; }
.rt-res-plan span { font-size: 9.5px; color: var(--text-4); }
.rt-res-policy { margin-top: 8px; font-size: 9.5px; color: var(--text-4); }
.rt-res-policy b { font-weight: 500; color: var(--text-2); }
.rt-probe-empty {
  padding: 18px 14px; border: 1px dashed var(--line-2); border-radius: 10px;
  text-align: center; font-size: 10.5px; color: var(--text-4); line-height: 1.65;
}

/* ---------------- toast ---------------- */
/* ---------------- 响应式 ---------------- */
@container (max-width: 1180px) {
  .rt-split { grid-template-columns: 1fr; }
  .rt-split-2 { grid-template-columns: 1fr; }
}

@container (max-width: 1024px) {
  .rt-policies { grid-template-columns: 1fr; }
  .rt-p-name p { display: none; }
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
  .rt-brief { align-items: flex-start; }
  .rt-brief-t span { white-space: normal; }
  .rt-brief-go { display: none; }
  .rt-row-facts > div { grid-template-columns: 84px minmax(0, 1fr); }
  .rt-nums { grid-template-columns: 1fr 1fr; }
  .rt-exhaust { grid-template-columns: 1fr; }
  .rt-ename { width: 54px; }
  .rt-enum { width: 54px; }
}

@container (max-width: 520px) {
  .rt-sec-head { padding: 12px 13px 8px; }
  .rt-rows { padding: 0 6px; }
  .rt-row-main { gap: 7px; padding: 8px 6px; }
  .rt-name span { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .rt-num { min-width: 28px; }
  .rt-q { margin: 0 6px 8px; }
  .rt-q-top b { font-size: 11.5px; }
  .rt-case { margin: 0 8px 8px; }
  .rt-echart { padding: 0 13px; }
  .rt-ename { width: 48px; font-size: 9.5px; }
  .rt-enum { width: 46px; font-size: 9px; }
  .rt-p-head { padding: 12px 13px 8px; }
  .rt-p-body { padding: 0 13px 11px; }
  .rt-p-foot { flex-wrap: wrap; }
  .rt-p-edit { margin-left: auto; }
  .rt-samples { gap: 4px; }
  .rt-verdict { font-size: 9px; padding: 1px 5px; }
}
</style>
