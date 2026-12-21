<template>
  <section class="view is-active" data-view="alerts">
    <TopProgress :active="loading && loadedOnce" />
    <div class="al-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Observability / Alerts</div>
          <h1>告警中心</h1>
          <p>
            告警不是一条消息，是有人得动手的事。这一页只回答三个问题：什么在响、谁接了、还没接的还剩多少时间。
          </p>
        </div>
        <div class="page-actions">
          <AButton :loading="loading" :disabled="loading" @click="load(true)">
            <RefreshOutline />刷新
          </AButton>
          <AButton @click="openSilenceGlobal">
            <MoonOutline />全局静默
          </AButton>
        </div>
      </div>

      <!-- ============ 结论 ============ -->
      <div
        v-if="firstLoading"
        class="al-brief al-brief--mirror"
        aria-busy="true"
        aria-label="正在加载告警结论"
      >
        <span class="sk-b al-m-bico" />
        <div class="al-brief-t" style="flex: 1">
          <span class="sk-b al-m-btitle" />
          <span class="sk-b al-m-bsub" />
        </div>
        <span class="sk-b al-m-bbtn" />
      </div>
      <div v-else-if="!loadFailed" class="al-brief" :class="brief.tone">
        <div class="al-brief-ico">
          <WarningOutline v-if="brief.tone !== 'calm'" />
          <CheckmarkCircleOutline v-else />
        </div>
        <div class="al-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button v-if="overdue.length" class="btn btn-sm al-brief-go" @click="filter = 'unacked'">
          看没人接的 {{ needAck.length }} 条<ChevronForwardOutline />
        </button>
      </div>

      <div class="kpi-row">
        <div class="kpi" :class="{ 'kpi-danger': !firstLoading && !loadFailed && unacked.length > 0 }">
          <div class="l"><AlertCircleOutline />正在响</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b al-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ openList.length }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b al-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ needAck.length ? `${needAck.length} 条还没人认领` : '要认领的都接了' }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><PulseOutline />24 小时新增</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b al-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ last24 }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b al-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ mergedCount ? `另有 ${mergedCount} 条被同因合并` : '没有重复推送' }}</template>
          </div>
        </div>
        <div class="kpi" :class="{ accent: !firstLoading && !loadFailed && !overAck }">
          <div class="l"><TimeOutline />平均认领</div>
          <div class="v tnum al-kv-sm">
            <span v-if="firstLoading" class="sk-b al-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ mttaText }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b al-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ overAck ? `${overAck} 条超过自己的时限` : '都在时限内' }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><CheckmarkCircleOutline />平均恢复</div>
          <div class="v tnum al-kv-sm">
            <span v-if="firstLoading" class="sk-b al-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ mttrText }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b al-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ slowest ? `最慢一条 ${slowest}` : '还没有恢复记录' }}</template>
          </div>
        </div>
      </div>

      <!-- ============ 24 小时节奏 ============ -->
      <div class="card al-rhythm">
        <div class="al-rhythm-head">
          <div>
            <h3>过去 24 小时</h3>
            <span>哪几个小时最吵，一眼能看出来。柱子颜色取该小时最严重的一条。</span>
          </div>
          <div class="al-legend">
            <span><i class="d" />严重</span>
            <span><i class="w" />重要</span>
            <span><i class="i" />次要</span>
            <span><i class="m" />提示</span>
          </div>
        </div>
        <div
          v-if="firstLoading"
          class="al-bars al-bars--mirror"
          aria-busy="true"
          aria-label="正在加载过去 24 小时告警节奏"
        >
          <div v-for="n in 24" :key="n" class="al-barcol al-barcol--mirror">
            <span class="sk-b al-m-bar" :style="{ height: 10 + ((n * 11) % 36) + 'px' }" />
          </div>
        </div>
        <div v-else-if="loadFailed" class="al-rhythm-empty">加载失败，过去 24 小时的告警节奏暂未取到。</div>
        <div v-else class="al-bars">
          <div
            v-for="b in buckets"
            :key="b.hour"
            class="al-barcol"
            :class="{ now: b.hour === nowHour }"
            :title="`${b.label} · ${b.total} 条`"
          >
            <span v-if="b.total" class="al-bar-n">{{ b.total }}</span>
            <i :class="b.sev || 'none'" :style="{ height: barH(b) }" />
            <em v-if="b.hour % 3 === 0">{{ b.label.slice(0, 2) }}</em>
          </div>
        </div>
      </div>

      <!-- ============ 主体 ============ -->
      <div v-if="loadFailed" class="card empty-state al-loaderr">
        <WarningOutline />
        <b>告警数据加载失败</b>
        <span>没有取到告警列表、抑制规则与静默记录；请检查网络或服务后重试。</span>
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

      <div v-else class="al-body">
        <div class="al-col-main">
          <div class="al-tabs">
            <button :class="{ on: tab === 'stream' }" @click="tab = 'stream'">
              告警流<span v-if="!firstLoading" class="n">{{ openList.length }}</span>
            </button>
            <button :class="{ on: tab === 'rules' }" @click="tab = 'rules'">
              抑制规则<span v-if="!firstLoading" class="n">{{ rules.filter((r) => r.enabled).length }}/{{ rules.length }}</span>
            </button>
            <button :class="{ on: tab === 'log' }" @click="tab = 'log'">
              恢复记录<span v-if="!firstLoading" class="n">{{ resolvedList.length }}</span>
            </button>
          </div>

          <!-- 首屏镜像骨架：工具条 + 4 条告警条目（严重度 / 标题 / 标签 / 摘要两行 / 元信息 / 右侧操作） -->
          <template v-if="firstLoading">
            <div class="al-toolbar al-toolbar--mirror" aria-busy="true" aria-label="正在加载告警列表">
              <span class="sk-b al-m-seg" />
              <span class="sk-b al-m-search" />
            </div>
            <div class="al-list">
              <article v-for="n in 4" :key="n" class="al-item al-item--mirror">
                <div class="al-item-main">
                  <div class="al-item-top">
                    <span class="sk-b al-m-sev" />
                    <span class="sk-b al-m-title" />
                    <span class="sk-b al-m-tag" />
                  </div>
                  <span class="sk-b al-m-sum" />
                  <span class="sk-b al-m-sum short" />
                  <div class="al-meta">
                    <span class="sk-b al-m-meta" />
                    <span class="sk-b al-m-meta sm" />
                    <span class="sk-b al-m-meta lg" />
                  </div>
                </div>
                <div class="al-acts">
                  <span class="sk-b al-m-act" />
                  <span class="sk-b al-m-act ghost" />
                  <span class="sk-b al-m-act icon" />
                </div>
              </article>
            </div>
          </template>

          <!-- ---------- 告警流 ---------- -->
          <template v-else-if="tab === 'stream'">
            <div class="al-toolbar">
              <div class="seg al-seg">
                <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">
                  {{ f.label }}<em>{{ countBy(alerts, f.key) }}</em>
                </button>
              </div>
              <div class="input al-search">
                <SearchOutline />
                <input v-model="kw" placeholder="搜标题、对象" />
              </div>
            </div>

            <div v-if="!list.length" class="card al-empty">
              <CheckmarkCircleOutline v-if="filter !== 'unacked'" />
              <ShieldCheckmarkOutline v-else />
              <b>{{ filter === 'unacked' ? '没有没人接的告警' : '这一类里没有告警' }}</b>
              <span>{{ filter === 'unacked' ? '每条都有人认领了，接下来看恢复。' : '换个筛选条件，或者清空搜索词。' }}</span>
            </div>

            <div v-else class="al-list">
              <article
                v-for="a in list"
                :key="a.id"
                v-row
                class="al-item"
                :class="[
                  `sev-${a.sev}`,
                  {
                    'is-live': a.state === 'firing' || a.state === 'acked',
                    'is-over': isOver(a),
                    'is-resolved': a.state === 'resolved' || a.state === 'false',
                    'is-muted': a.state === 'silenced',
                  },
                ]"
                @click="openDetail(a)"
              >
                <span class="al-bar" />
                <div class="al-item-main">
                  <div class="al-item-top">
                    <span class="al-sev">{{ SEV_META[a.sev].short }}</span>
                    <h3>{{ a.title }}</h3>
                    <span v-if="a.children?.length" class="al-merge">
                      <GitBranchOutline />同因 ×{{ a.children.length + 1 }}
                    </span>
                    <span v-if="a.state === 'silenced'" class="al-mute">
                      <MoonOutline />静默 {{ silenceText(a) }}
                    </span>
                    <span v-if="a.state === 'false'" class="al-false">误报</span>
                    <span v-if="a.escalatedTo" class="al-esc">已升级 {{ a.escalatedTo }}</span>
                  </div>
                  <p class="al-sum">{{ a.summary }}</p>
                  <div class="al-meta">
                    <span class="al-target" @click.stop="goTarget(a)">
                      <component :is="targetIcon(a)" />{{ a.target.name }}
                    </span>
                    <span class="al-clock" :class="{ over: isOver(a) }">
                      <TimeOutline />
                      <template v-if="a.state === 'resolved' || a.state === 'false'">
                        响了 {{ fmtMin(recoverMin(a) || 0) }}
                      </template>
                      <template v-else>
                        已响 <b>{{ fmtStopwatch(elapsedSec(a, base, now)) }}</b>
                      </template>
                    </span>
                    <span v-if="a.ackBy" class="al-ack">
                      <CheckmarkOutline />{{ a.ackBy }}<span v-if="ackCost(a)" class="al-ack-x">
                        · {{ ackCost(a) }}才接</span
                      >
                    </span>
                    <span v-else-if="a.state === 'firing' && isCred(a)" class="al-ack none">
                      <KeyOutline />凭据类 · 不走认领时限
                    </span>
                    <span v-else-if="a.state === 'firing'" class="al-ack none">
                      <WarningOutline />还没人认领 · 时限 {{ SEV_META[a.sev].sla }} 分钟
                    </span>
                  </div>
                </div>
                <div class="al-acts" @click.stop>
                  <!-- 凭据类不给「认领」：它等的是排期不是认领，给了按钮就会有人点，
                       点完这把坏钥匙还是坏的，只是看上去有人在管 -->
                  <AButton
                    v-if="a.state === 'firing' && !isCred(a)"
                    size="sm"
                    variant="primary"
                    :loading="ackBusy === a.id"
                    :disabled="ackBusy !== null"
                    @click="ack(a)"
                  >
                    认领
                  </AButton>
                  <!-- 凭据类多给一个「去换钥匙」：静默不会修好一把坏钥匙 -->
                  <AButton
                    v-if="isCred(a) && a.state !== 'resolved' && a.state !== 'false'"
                    size="sm"
                    class="al-hide-sm"
                    @click="goCred(a)"
                  >
                    {{ a.credKind === 'leaked' ? '去处置' : a.credKind === 'overdue' ? '去排期' : '去轮换' }}
                  </AButton>
                  <AButton
                    v-if="a.state !== 'resolved' && a.state !== 'false' && !isCred(a)"
                    size="sm"
                    variant="ghost"
                    class="al-hide-sm"
                    @click="openSilence(a)"
                  >
                    静默
                  </AButton>
                  <AButton
                    v-if="a.state !== 'resolved' && a.state !== 'false'"
                    size="sm"
                    variant="ghost"
                    class="al-hide-sm"
                    @click="openClose(a, 'resolve')"
                  >
                    关单
                  </AButton>
                  <button class="icon-btn al-go" title="看详情" @click="openDetail(a)"><ChevronForwardOutline /></button>
                </div>
              </article>
            </div>
          </template>

          <!-- ---------- 抑制规则 ---------- -->
          <template v-else-if="tab === 'rules'">
            <div class="al-rule-hint">
              规则是为了少推没用的，不是为了把问题藏起来。每条都写清了「关掉会怎样」——停用前先读一遍。
            </div>
            <div class="al-rules">
              <div v-for="r in rules" :key="r.id" class="al-rule" :class="{ off: !r.enabled }">
                <div class="al-rule-top">
                  <span class="al-rule-act" :class="RULE_ACTION[r.action].tone">{{ RULE_ACTION[r.action].label }}</span>
                  <b>{{ r.name }}</b>
                  <span class="al-rule-hits tnum">24h 命中 {{ r.hits24h }} 次</span>
                  <button
                    class="al-switch"
                    :class="{ on: r.enabled, 'is-busy': ruleBusy === r.id }"
                    :disabled="ruleBusy !== null"
                    :aria-busy="ruleBusy === r.id ? 'true' : undefined"
                    :aria-label="r.enabled ? `停用规则 ${r.name}` : `启用规则 ${r.name}`"
                    @click="toggleRule(r)"
                  >
                    <i />
                  </button>
                </div>
                <div class="al-rule-when"><span>什么时候</span>{{ r.when }}</div>
                <div v-if="r.note" class="al-rule-note">{{ r.note }}</div>
                <div class="al-rule-impact">
                  <div class="al-rule-bar"><i :style="{ width: ruleBar(r) }" /></div>
                  <span v-if="r.enabled">占全部命中的 <b>{{ ruleShare(r) }}%</b></span>
                  <span v-else class="off">已停用，这条不再生效</span>
                </div>
              </div>
            </div>
            <div class="al-rule-foot">
              规则只改推送行为，不改采集：被抑制的告警仍然会写进这张表和审计日志。
            </div>
          </template>

          <!-- ---------- 恢复记录 ---------- -->
          <template v-else>
            <div class="al-log-brief">
              <div>
                <b>最近 {{ resolvedList.length }} 次恢复</b>
                <span>每条都留了处置说明。同样的问题第二次出现，说明上次只是把报警按掉，没修根因。</span>
              </div>
              <div v-if="repeatKinds.length" class="al-repeat-tip">
                <RepeatOutline />{{ repeatKinds.length }} 个原因反复出现
              </div>
            </div>
            <div class="al-list al-log">
              <article
                v-for="a in resolvedList"
                :key="a.id"
                v-row
                class="al-item al-logitem"
                :class="[`sev-${a.sev}`, { 'is-resolved': a.state === 'resolved' }]"
                @click="openDetail(a)"
              >
                <span class="al-bar" />
                <div class="al-item-main">
                  <div class="al-item-top">
                    <span class="al-sev">{{ SEV_META[a.sev].short }}</span>
                    <h3>{{ a.title }}</h3>
                    <span v-if="a.repeat7d > 1" class="al-repeat">
                      <RepeatOutline />7 天第 {{ a.repeat7d }} 次
                    </span>
                  </div>
                  <div class="al-log-note">
                    <CheckmarkCircleOutline />
                    <span>{{ a.closeNote || a.falseReason || '没有留下处置说明' }}</span>
                  </div>
                  <div class="al-meta">
                    <span class="al-target"><component :is="targetIcon(a)" />{{ a.target.name }}</span>
                    <span>{{ dateOf(a.resolvedMinAgo || 0, base) }} {{ clockOf(a.resolvedMinAgo || 0, base) }} 恢复</span>
                    <span v-if="ackCost(a)">认领用了 {{ ackCost(a) }}</span>
                    <span>总共 {{ fmtMin(recoverMin(a) || 0) }}</span>
                  </div>
                </div>
                <div class="al-acts" @click.stop>
                  <button class="icon-btn" @click="openDetail(a)"><ChevronForwardOutline /></button>
                </div>
              </article>
            </div>
          </template>
        </div>

        <!-- ---------- 右栏 ---------- -->
        <aside class="al-col-side">
          <template v-if="firstLoading">
            <div
              v-for="n in 3"
              :key="n"
              class="card al-sidecard al-sidecard--mirror"
              aria-busy="true"
              aria-label="正在加载告警侧栏"
            >
              <div class="al-sidehead">
                <span class="sk-b al-m-sidea" />
                <div style="flex: 1">
                  <span class="sk-b al-m-stitle" />
                  <span class="sk-b al-m-ssub" />
                </div>
              </div>
              <span class="sk-b al-m-sline" />
              <span class="sk-b al-m-sline" />
              <span class="sk-b al-m-sline short" />
            </div>
          </template>
          <template v-else>
          <div class="card al-sidecard">
            <div class="al-sidehead">
              <span class="al-sidea"><FlashOutline /></span>
              <div><b>告警风暴</b><em>10 分钟内的同一原因</em></div>
            </div>
            <template v-if="storm">
              <div class="al-storm-n tnum">{{ storm.count }}<small>条</small></div>
              <div class="al-storm-t">{{ storm.title }}</div>
              <div class="al-storm-d">
                {{ storm.spanMin }} 分钟内反复触发，对象 {{ storm.target }}。已合并成一条，别一个个回。
              </div>
              <div class="al-side-acts">
                <AButton size="sm" @click="focusStorm">看合并后的</AButton>
                <AButton size="sm" variant="ghost" @click="silenceStorm">静默 15 分钟</AButton>
              </div>
            </template>
            <div v-else class="al-side-empty">
              <CheckmarkCircleOutline />
              <span>最近 10 分钟没有同一原因重复出现。</span>
            </div>
          </div>

          <div class="card al-sidecard">
            <div class="al-sidehead">
              <span class="al-sidea mute"><MoonOutline /></span>
              <div><b>静默中</b><em>不推送，但仍然记录</em></div>
              <span class="al-siden tnum">{{ silences.length }}</span>
            </div>
            <div v-if="!silences.length" class="al-side-empty">
              <span>现在没有静默。所有告警都会推送。</span>
            </div>
            <div v-else class="al-silist">
              <div v-for="s in silences" :key="s.id" class="al-sitem">
                <div class="al-sitem-top">
                  <b>{{ s.target }}</b>
                  <span class="tnum">{{ fmtMin(leftOfSilence(s)) }}</span>
                </div>
                <div class="al-sitem-r">{{ s.reason }} · {{ s.by }}</div>
                <div class="al-sitem-b">
                  <span>{{ s.scope }}</span>
                  <button
                    class="al-link"
                    :class="{ 'is-busy': extendBusy === s.id }"
                    :disabled="extendBusy !== null || endBusy !== null"
                    :aria-busy="extendBusy === s.id ? 'true' : undefined"
                    @click="extendSilence(s)"
                  >
                    延长 30 分
                  </button>
                  <button
                    class="al-link danger"
                    :class="{ 'is-busy': endBusy === s.id }"
                    :disabled="extendBusy !== null || endBusy !== null"
                    :aria-busy="endBusy === s.id ? 'true' : undefined"
                    @click="endSilence(s)"
                  >
                    取消
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="card al-sidecard">
            <div class="al-sidehead">
              <span class="al-sidea"><ShieldCheckmarkOutline /></span>
              <div><b>规则命中</b><em>今天少推了多少</em></div>
              <button class="al-link al-sidehead-go" @click="tab = 'rules'">全部<ChevronForwardOutline /></button>
            </div>
            <div class="al-minirules">
              <div v-for="r in topRules" :key="r.id" class="al-minirule">
                <span class="al-minirule-n tnum">{{ r.hits24h }}</span>
                <div class="al-minirule-b">
                  <div><b>{{ r.name }}</b><em>{{ RULE_ACTION[r.action].label }}</em></div>
                  <div class="al-minirule-bar"><i :style="{ width: ruleBar(r) }" /></div>
                </div>
              </div>
            </div>
          </div>
          </template>
        </aside>
      </div>
    </div>

    <!-- ============ 详情抽屉 ============ -->
    <AuroraDrawer
      v-if="cur"
      :show="true"
      size="xl"
      :title="cur.title"
      :subtitle="cur.summary"
      :tone="sevTone(cur.sev)"
      @update:show="(v: boolean) => !v && (cur = null)"
    >
      <template #icon><NotificationsOutline /></template>
      <template #tags>
        <span class="al-sev big" :class="cur.sev">{{ SEV_META[cur.sev].short }} · {{ SEV_META[cur.sev].label }}</span>
        <span class="al-state" :class="STATE_META[cur.state].tone">{{ STATE_META[cur.state].label }}</span>
        <span v-if="cur.repeat7d > 1" class="al-repeat"><RepeatOutline />7 天第 {{ cur.repeat7d }} 次</span>
      </template>
          <div v-if="detailSyncing" class="al-detail-sync" role="status">
            <AppSpinner size="sm" label="正在同步这条告警的最新状态…" />
          </div>
          <div class="al-next" :class="nextTone">
            <span>下一步</span>
            <b>{{ nextStepOf(cur) }}</b>
          </div>

          <div v-if="isCred(cur)" class="al-cred" :class="cur.credKind">
            <div class="al-cred-h">
              <KeyOutline />
              <b>{{ credPolicy(cur)?.label }}</b>
              <span>这类告警不会自己好</span>
            </div>
            <p>{{ credPolicy(cur)?.hint }}</p>
            <div class="al-cred-f">
              <span>静默：{{ credSilenceCap(cur) ? `最长 ${credSilenceCap(cur) / 60} 小时` : '不允许' }}</span>
              <AButton size="sm" variant="primary" @click="goCred(cur)">{{ credPolicy(cur)?.action }}</AButton>
            </div>
          </div>

          <div class="al-facts">
            <div><span>对象</span><b>{{ TARGET_META[cur.target.kind].label }} · {{ cur.target.name }}</b></div>
            <div><span>首次触发</span><b class="tnum">{{ clockOf(cur.startMinAgo, base) }}（{{ fmtMin(cur.startMinAgo) }}前）</b></div>
            <div><span>已响</span><b class="tnum">{{ fmtStopwatch(elapsedSec(cur, base, now)) }}</b></div>
            <div><span>认领</span><b>{{ ackText(cur) }}</b></div>
            <div>
              <span>时限</span>
              <b v-if="isCred(cur)">不走认领时限</b>
              <b v-else>{{ SEV_META[cur.sev].sla }} 分钟</b>
            </div>
            <div><span>Runbook</span><b class="mono">{{ cur.runbook || '没有' }}</b></div>
          </div>

          <div v-if="cur.metric" class="al-sec">
            <div class="al-sech">
              <b>{{ cur.metric.name }}</b>
              <span class="tnum">
                现在 {{ cur.metric.points[cur.metric.points.length - 1] }}{{ cur.metric.unit }} · 阈值
                {{ cur.metric.threshold }}{{ cur.metric.unit }}
              </span>
            </div>
            <svg class="al-spark" viewBox="0 0 260 56" preserveAspectRatio="none">
              <line
                :x1="0"
                :y1="lineY(cur.metric.threshold, cur.metric.points)"
                x2="260"
                :y2="lineY(cur.metric.threshold, cur.metric.points)"
                class="al-spark-th"
              />
              <polygon :points="sparkArea(cur.metric.points)" class="al-spark-area" />
              <polyline :points="sparkPoints(cur.metric.points)" class="al-spark-line" />
              <circle
                :cx="260"
                :cy="lastY(cur.metric.points)"
                r="3.2"
                class="al-spark-dot"
                :class="{ bad: breached(cur.metric) }"
              />
            </svg>
            <div class="al-spark-x"><span>近 7 次采样</span><span>过去 30 分钟</span></div>
          </div>

          <div v-if="cur.children?.length" class="al-sec">
            <div class="al-sech">
              <b>同一个原因，已合并 {{ cur.children.length }} 条</b>
              <span>处理这条就等于处理全部</span>
            </div>
            <div class="al-children">
              <div v-for="c in cur.children" :key="c.id" class="al-child">
                <GitBranchOutline />
                <span>{{ c.msg }}</span>
                <em class="tnum">{{ clockOf(c.atMinAgo, base) }}</em>
              </div>
            </div>
          </div>

          <div class="al-sec">
            <div class="al-sech"><b>经过了什么</b><span>从触发到现在的每一步</span></div>
            <ol class="al-timeline">
              <li v-for="(e, i) in sortedEvents(cur)" :key="i" :class="e.kind">
                <div class="al-tl-top">
                  <b>{{ EVENT_META[e.kind].label }}</b>
                  <em class="tnum">{{ clockOf(e.atMinAgo, base) }}</em>
                </div>
                <p>{{ e.text }}</p>
              </li>
            </ol>
          </div>

          <div v-if="cur.auto?.length" class="al-sec">
            <div class="al-sech"><b>系统自己做过什么</b><span>这些动作不需要你重复</span></div>
            <ul class="al-auto">
              <li v-for="(t, i) in cur.auto" :key="i"><CheckmarkOutline />{{ t }}</li>
            </ul>
          </div>

          <div v-if="sameCause.length" class="al-sec">
            <div class="al-sech"><b>同一个原因的其他记录</b><span>7 天内</span></div>
            <div class="al-others">
              <button v-for="o in sameCause" :key="o.id" class="al-other" @click="openDetail(o)">
                <span class="al-other-t">{{ o.title }}</span>
                <span class="al-other-m tnum">{{ clockOf(o.startMinAgo, base) }} · {{ STATE_META[o.state].label }}</span>
                <ChevronForwardOutline />
              </button>
            </div>
          </div>

      <template #foot>
          <AButton
            v-if="cur.state === 'firing' && !isCred(cur)"
            variant="primary"
            :loading="ackBusy === cur.id"
            :disabled="ackBusy !== null"
            @click="ack(cur)"
          >
            认领
          </AButton>
          <AButton
            v-if="isCred(cur) && cur.state !== 'resolved' && cur.state !== 'false'"
            @click="goCred(cur)"
          >
            {{ cur.credKind ? shortActionOf(cur.credKind) : '去处理' }}
          </AButton>
          <AButton
            v-if="cur.state !== 'resolved' && cur.state !== 'false' && (!isCred(cur) || cur.credKind !== 'leaked')"
            @click="openSilence(cur)"
          >
            静默
          </AButton>
          <AButton
            v-if="cur.state !== 'resolved' && cur.state !== 'false'"
            @click="openEscalate()"
          >
            升级
          </AButton>
          <AButton
            v-if="cur.state !== 'resolved' && cur.state !== 'false'"
            @click="openClose(cur, 'resolve')"
          >
            关单
          </AButton>
          <AButton
            v-if="cur.state !== 'resolved' && cur.state !== 'false'"
            variant="ghost"
            @click="openClose(cur, 'false')"
          >
            误报
          </AButton>
      </template>
    </AuroraDrawer>

    <!-- ============ 静默 ============ -->
    <AppModal
      v-if="silenceFor"
      :title="silenceFor.alert ? '静默这条告警' : '全局静默'"
      :subtitle="silenceFor.alert ? silenceFor.alert.title : '所有告警都不推送，直到你选的时长结束'"
      :icon="MoonOutline"
      tone="warn"
      size="sm"
      :busy="silenceBusy"
      @close="silenceFor = null"
    >
      <div class="al-form">
        <label>静默多久</label>
        <div class="al-chiprow">
          <button
            v-for="o in SILENCE_OPTIONS"
            :key="o.min"
            class="al-chipbtn"
            :class="{ on: silenceFor.minutes === o.min, off: o.min > silenceCap }"
            :disabled="o.min > silenceCap"
            @click="silenceFor.minutes = o.min"
          >
            <b>{{ o.label }}</b><span>{{ o.hint }}</span>
          </button>
        </div>
        <p v-if="silenceCap < 1440" class="al-caphint">
          <KeyOutline />
          {{ silenceCap === 0 ? '这类告警不允许静默——它不会自己好，静默只会把问题藏起来' : `凭据类最长静默 ${silenceCap / 60} 小时：静默期过了，钥匙还是坏的` }}
        </p>
        <label>为什么</label>
        <textarea
          v-model="silenceFor.reason"
          class="al-ta"
          rows="3"
          placeholder="例：正在改源站地址重发，失败通知会刷屏"
        />
        <div v-if="silenceFor.err" class="al-err">{{ silenceFor.err }}</div>
        <div class="al-formhint">
          静默期间这条告警仍然会记录，只是不推送；同一个对象的其他告警照常推送。结束前 5 分钟会提醒你一次。
        </div>
      </div>
      <template #foot>
        <span class="left">会写进审计日志</span>
        <AButton variant="ghost" :disabled="silenceBusy" @click="silenceFor = null">取消</AButton>
        <AButton variant="primary" :loading="silenceBusy" :disabled="silenceBusy" @click="doSilence">
          {{ silenceFor.alert ? '确认静默' : '确认全局静默' }}
        </AButton>
      </template>
    </AppModal>

    <!-- ============ 关单 / 误报 ============ -->
    <AppModal
      v-if="closeFor"
      :title="closeFor.mode === 'resolve' ? '关闭告警' : '标记为误报'"
      :subtitle="closeFor.alert.title"
      :icon="closeFor.mode === 'resolve' ? CheckmarkCircleOutline : ShieldOutline"
      :tone="closeFor.mode === 'resolve' ? 'accent' : 'warn'"
      size="sm"
      :busy="closeBusy"
      @close="closeFor = null"
    >
      <div class="al-form">
        <label>{{ closeFor.mode === 'resolve' ? '怎么处理的' : '为什么是误报' }}</label>
        <textarea
          v-model="closeFor.note"
          class="al-ta"
          rows="3"
          :placeholder="
            closeFor.mode === 'resolve'
              ? '例：联通节点缓存旧 NS，TTL 到期后自己好了'
              : '例：测试域名已停用，监控没摘'
          "
        />
        <div class="al-quick">
          <button
            v-for="q in closeFor.mode === 'resolve' ? QUICK_FIX : QUICK_FALSE"
            :key="q"
            class="al-quickbtn"
            @click="closeFor.note = q"
          >
            {{ q }}
          </button>
        </div>
        <div v-if="closeFor.err" class="al-err">{{ closeFor.err }}</div>
      </div>
      <template #foot>
        <span class="left">写下的这句话，下次同因复发时会被翻出来</span>
        <AButton variant="ghost" :disabled="closeBusy" @click="closeFor = null">取消</AButton>
        <AButton variant="primary" :loading="closeBusy" :disabled="closeBusy" @click="doClose">
          {{ closeFor.mode === 'resolve' ? '关闭' : '标记误报' }}
        </AButton>
      </template>
    </AppModal>

    <!-- ============ 升级 ============ -->
    <AppModal
      v-if="escalateFor"
      title="升级给谁"
      subtitle="升级后对方会收到通知，并接手这条告警"
      :icon="ArrowUpOutline"
      size="sm"
      :busy="escalateBusy"
      @close="escalateFor = null"
    >
      <div class="al-people">
        <button
          v-for="p in ESCALATE_TO"
          :key="p.name"
          class="al-person"
          :class="{ on: escalateFor.to === p.name }"
          @click="escalateFor.to = p.name"
        >
          <span class="al-avatar">{{ p.name.slice(0, 1) }}</span>
          <span><b>{{ p.name }}</b><em>{{ p.role }}</em></span>
        </button>
      </div>
      <template #foot>
        <span class="left">升级不会自动静默，原值班仍能看到</span>
        <AButton variant="ghost" :disabled="escalateBusy" @click="escalateFor = null">取消</AButton>
        <AButton
          variant="primary"
          :loading="escalateBusy"
          :disabled="escalateBusy || !escalateFor.to"
          @click="doEscalate"
        >
          确认升级
        </AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AlertCircleOutline,
  ArrowUpOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronForwardOutline,
  CloseOutline,
  FlashOutline,
  GitBranchOutline,
  GlobeOutline,
  CloudOutline,
  ShieldCheckmarkOutline,
  ShieldOutline,
  MoonOutline,
  PulseOutline,
  RefreshOutline,
  RepeatOutline,
  SearchOutline,
  ServerOutline,
  TimeOutline,
  WarningOutline,
  KeyOutline,
  NotificationsOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import AppSpinner from '../components/AppSpinner.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import { vSheet } from '../sheet';
import { vRow } from '../a11y';
import {
  ackMin,
  briefOf,
  clockOf,
  countBy,
  dateOf,
  elapsedSec,
  EVENT_META,
  filterAlerts,
  fmtMin,
  fmtStopwatch,
  hourBuckets,
  mtta,
  mttr,
  nextStepOf,
  recoverMin,
  SEV_META,
  SILENCE_OPTIONS,
  STATE_META,
  stormOf,
  TARGET_META,
  validateClose,
  validateSilence,
  type Alert,
  type AlertRule,
  type AlertSilence,
  type Filter,
  type Sev,
} from '../alerts';
import { CRED_POLICY, shortActionOf } from '../credAlerts';

/** 严重度 → 抽屉头部语义色（P4「提示」不给她颜色，灰着） */
function sevTone(sev: Sev): 'danger' | 'warn' | 'info' | 'neutral' {
  const t = SEV_META[sev].tone;
  return t === 'danger' || t === 'warn' || t === 'info' ? t : 'neutral';
}

const route = useRoute();
const router = useRouter();

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !alerts.value.length && !firstLoading.value);
const detailSyncing = ref(false);
const ackBusy = ref<number | null>(null);
const silenceBusy = ref(false);
const closeBusy = ref(false);
const escalateBusy = ref(false);
const ruleBusy = ref<number | null>(null);
const extendBusy = ref<number | null>(null);
const endBusy = ref<number | null>(null);
const alerts = ref<Alert[]>([]);
const rules = ref<AlertRule[]>([]);
const silences = ref<AlertSilence[]>([]);

/** 加载时刻作为所有相对时间的基准，避免「每刷新一次就回跳」 */
const base = ref(0);
const now = ref(Date.now());
let timer: any = null;

const tab = ref<'stream' | 'rules' | 'log'>('stream');
const filter = ref<Filter>('open');
const kw = ref('');

const cur = ref<Alert | null>(null);
const silenceFor = ref<{ alert: Alert | null; minutes: number; reason: string; err: string } | null>(null);

/** 凭据类告警的静默上限：泄露处置中干脆不允许 */
const silenceCap = computed(() => (silenceFor.value?.alert ? credSilenceCap(silenceFor.value.alert) : 1440));
const closeFor = ref<{ alert: Alert; mode: 'resolve' | 'false'; note: string; err: string } | null>(null);
const escalateFor = ref<{ alert: Alert; to: string } | null>(null);

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'open', label: '正在响' },
  { key: 'unacked', label: '没人接' },
  { key: 'resolved', label: '已恢复' },
  { key: 'all', label: '全部' },
];

const RULE_ACTION: Record<string, { label: string; tone: string }> = {
  silence: { label: '静默', tone: 'warn' },
  merge: { label: '合并', tone: 'violet' },
  close: { label: '自动关闭', tone: 'ok' },
  log: { label: '只记录', tone: 'neutral' },
};

const QUICK_FIX = ['已回滚到上一版本', '已改回正确配置', '源站恢复后自动好了', '补了权限 / 证书链', '等上游恢复，已确认不是我们的问题'];
const QUICK_FALSE = ['测试域名，监控没摘', '维护窗口内的预期告警', '阈值设置过低', '同一事件被两个探针重复上报'];

const ESCALATE_TO = [
  { name: '张予', role: '证书与解析负责人' },
  { name: '王岩', role: '部署与源站负责人' },
  { name: '陈迟', role: '值班主管' },
];

/* ---------------- 数据 ---------------- */
/** silent = 后台同步（打开详情抽屉时），不动页面 loading，不弹失败提示，保留现有数据 */
async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/alerts/overview', undefined, { force });
    if (res && res.code !== 0) throw new Error(res.msg || '加载失败');
    const d = res?.data ?? res ?? {};
    alerts.value = d.alerts || [];
    rules.value = d.rules || [];
    silences.value = d.silences || [];
    if (!base.value) base.value = Date.now();
    loadedOnce.value = true;
    loadError.value = false;
    if (cur.value) {
      const fresh = alerts.value.find((x) => x.id === cur.value!.id) || null;
      if (fresh) cur.value = fresh;
      else if (!silent) cur.value = null;
    }
    // 从凭据页点「去告警中心」进来：直接把那一条摊开，不用人在列表里找
    const focus = Number(route.query.focus || 0);
    if (focus && !cur.value) {
      const hit = alerts.value.find((x) => Number(x.id) === focus);
      if (hit) cur.value = hit;
    }
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error('刷新失败，当前显示的是上一次的告警列表');
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

/* ---------------- 派生 ---------------- */
const elapsedMin = computed(() => (now.value - base.value) / 60000);

const openList = computed(() => alerts.value.filter((a) => a.state !== 'resolved' && a.state !== 'false'));
const unacked = computed(() => alerts.value.filter((a) => a.state === 'firing'));
const resolvedList = computed(() =>
  alerts.value
    .filter((a) => a.state === 'resolved' || a.state === 'false')
    .slice()
    .sort((a, b) => (a.resolvedMinAgo || 0) - (b.resolvedMinAgo || 0)),
);
const last24 = computed(() => alerts.value.filter((a) => a.startMinAgo <= 1440).length);
const mergedCount = computed(() => alerts.value.reduce((n, a) => n + (a.children?.length || 0), 0));

/** 超时：还没认领，且已响超过自己的时限 */
function isOver(a: Alert) {
  // 凭据类没有「几分钟内要有人接」这回事，见 alerts.ts 的 slaState
  if (a.target.kind === 'account') return false;
  if (a.ackMinAgo != null || a.state === 'resolved' || a.state === 'false') return false;
  return a.startMinAgo + elapsedMin.value > SEV_META[a.sev].sla;
}
const overdue = computed(() => unacked.value.filter((a) => isOver(a)));
/** 「还没人认领」只算真要有人认领的：凭据类等的是排期，不是认领 */
const needAck = computed(() => unacked.value.filter((a) => a.target.kind !== 'account'));

const overAck = computed(
  () => alerts.value.filter((a) => ackMin(a) != null && ackMin(a)! > SEV_META[a.sev].sla).length,
);

const brief = computed(() => briefOf(alerts.value, elapsedMin.value));
const storm = computed(() => stormOf(alerts.value));

const mttaText = computed(() => {
  const v = mtta(alerts.value);
  return v == null ? '—' : `${Math.round(v * 10) / 10} 分`;
});
const mttrText = computed(() => {
  const v = mttr(alerts.value);
  return v == null ? '—' : fmtMin(v);
});
const slowest = computed(() => {
  const arr = resolvedList.value.map((a) => recoverMin(a) || 0);
  if (!arr.length) return '';
  return fmtMin(Math.max(...arr));
});

const buckets = computed(() => hourBuckets(alerts.value, base.value || Date.now()));
const maxBucket = computed(() => Math.max(1, ...buckets.value.map((b) => b.total)));
const nowHour = computed(() => new Date(now.value).getHours());

function barH(b: { total: number }) {
  const h = Math.round((b.total / maxBucket.value) * 46);
  return b.total ? `${Math.max(4, h)}px` : '2px';
}

const list = computed(() => filterAlerts(alerts.value, filter.value, kw.value));

const topRules = computed(() =>
  rules.value.filter((r) => r.enabled).slice().sort((a, b) => b.hits24h - a.hits24h).slice(0, 3),
);
const maxHits = computed(() => Math.max(1, ...rules.value.map((r) => r.hits24h)));
function ruleBar(r: AlertRule) {
  return `${Math.round((r.hits24h / maxHits.value) * 100)}%`;
}
function ruleShare(r: AlertRule) {
  const total = rules.value.reduce((n, x) => n + x.hits24h, 0) || 1;
  return Math.round((r.hits24h / total) * 100);
}

const repeatKinds = computed(() => {
  const map = new Map<string, number>();
  resolvedList.value.forEach((a) => {
    if (a.repeat7d > 1) map.set(a.fp, Math.max(map.get(a.fp) || 0, a.repeat7d));
  });
  return [...map.keys()];
});

const sameCause = computed(() => {
  if (!cur.value) return [];
  return alerts.value.filter((a) => a.fp === cur.value!.fp && a.id !== cur.value!.id);
});

const nextTone = computed(() => {
  if (!cur.value) return '';
  if (cur.value.state === 'firing') return 'warn';
  if (cur.value.state === 'acked') return 'accent';
  if (cur.value.state === 'silenced') return 'mute';
  return 'ok';
});

/* ---------------- 展示助手 ---------------- */
function targetIcon(a: Alert) {
  if (a.target.kind === 'site') return CloudOutline;
  if (a.target.kind === 'domain') return GlobeOutline;
  if (a.target.kind === 'task') return ServerOutline;
  if (a.target.kind === 'account') return KeyOutline;
  return ShieldCheckmarkOutline;
}

/* 凭据类：告警中心对它们没有「等恢复」这条路 */
function isCred(a: Alert) {
  return a.target.kind === 'account' && !!a.credKind;
}

function credPolicy(a: Alert) {
  return a.credKind ? CRED_POLICY[a.credKind] : null;
}

function credSilenceCap(a: Alert) {
  return a.credKind ? CRED_POLICY[a.credKind].maxSilence : 1440;
}

function goCred(a: Alert) {
  const p = a.credKind === 'leaked' ? '/v2/credentials/revoke' : '/v2/credentials';
  router.push({ path: p, query: a.credKind === 'leaked' ? {} : { key: String(a.target.id) } });
}

function ackCost(a: Alert) {
  const m = ackMin(a);
  return m == null ? '' : fmtMin(m);
}

function openEscalate() {
  if (!cur.value) return;
  escalateFor.value = { alert: cur.value, to: '' };
}

function ackText(a: Alert) {
  const m = ackMin(a);
  if (m == null) return a.state === 'resolved' || a.state === 'false' ? '没记录' : '还没人';
  return `${a.ackBy} · 触发后 ${fmtMin(m)}`;
}

function silenceText(a: Alert) {
  const base0 = a.silenceMin || 0;
  const left = a.silencedAt ? base0 - (now.value - a.silencedAt) / 60000 : base0 - elapsedMin.value;
  return left > 0 ? fmtMin(left) : '即将结束';
}

function leftOfSilence(s: AlertSilence) {
  const left = s.startedAt ? s.remainMin - (now.value - s.startedAt) / 60000 : s.remainMin - elapsedMin.value;
  return Math.max(0, left);
}

function sortedEvents(a: Alert) {
  return a.events.slice().sort((x, y) => y.atMinAgo - x.atMinAgo);
}

/* ---------------- 指标小图 ---------------- */
function sparkPoints(points: number[]) {
  const w = 260;
  const h = 56;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  return points
    .map((p, i) => `${(i / Math.max(1, points.length - 1)) * w},${h - ((p - min) / span) * (h - 10) - 5}`)
    .join(' ');
}
function sparkArea(points: number[]) {
  return `0,56 ${sparkPoints(points)} 260,56`;
}

function breached(m: { points: number[]; threshold: number; dir: 'up' | 'down' }) {
  const last = m.points[m.points.length - 1];
  return m.dir === 'down' ? last <= m.threshold : last >= m.threshold;
}

function lineY(v: number, points: number[]) {
  const h = 56;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  return h - ((v - min) / span) * (h - 10) - 5;
}
function lastY(points: number[]) {
  return lineY(points[points.length - 1], points);
}

/* ---------------- 动作 ---------------- */
function goTarget(a: Alert) {
  router.push(TARGET_META[a.target.kind].path(a));
}

function openDetail(a: Alert) {
  cur.value = a;
  syncDetail();
}

/** 详情抽屉打开时后台同步一次最新状态：保留当前内容，抽屉内显示同步指示 */
async function syncDetail() {
  if (detailSyncing.value || inflight.value) return;
  detailSyncing.value = true;
  try {
    await load(false, true);
  } finally {
    detailSyncing.value = false;
  }
}

function focusStorm() {
  if (!storm.value) return;
  filter.value = 'all';
  tab.value = 'stream';
  kw.value = storm.value.target;
}

function openSilenceGlobal() {
  silenceFor.value = { alert: null, minutes: 60, reason: '', err: '' };
}

/** 统一写接口：只判断结果，不弹提示；文案由调用方带上对象名 */
async function postAction(path: string, body: any): Promise<{ ok: boolean; msg: string; data?: any }> {
  try {
    const res = await api<any>('POST', path, body);
    if (res && res.code !== 0) return { ok: false, msg: res.msg || '操作失败' };
    return { ok: true, msg: res?.msg || '', data: res?.data };
  } catch {
    return { ok: false, msg: '网络异常，请稍后再试' };
  }
}

async function ack(a: Alert) {
  if (ackBusy.value !== null) return;
  ackBusy.value = a.id;
  try {
    const r = await postAction('/alerts/ack', { id: a.id });
    if (!r.ok) {
      appToast.error(`认领「${a.title}」失败：${r.msg}`);
      return;
    }
    await load(true);
    const fresh = alerts.value.find((x) => x.id === a.id);
    if (fresh && cur.value?.id === a.id) cur.value = fresh;
    appToast.ok(`已认领「${a.title}」`);
  } finally {
    ackBusy.value = null;
  }
}

function openSilence(a: Alert | null) {
  const cap = a ? credSilenceCap(a) : 1440;
  // 默认值必须落在上限内，否则一打开就是「非法状态」
  const minutes = Math.min(60, cap) || 15;
  silenceFor.value = { alert: a, minutes, reason: '', err: '' };
}

async function doSilence() {
  const f = silenceFor.value;
  if (!f || silenceBusy.value) return;
  const err = validateSilence(f.minutes, f.reason, f.alert ? credSilenceCap(f.alert) : 1440);
  if (err) {
    f.err = err;
    return;
  }
  if (!f.alert) {
    // 全局静默：对当前所有正在响的告警逐条静默
    // 全局静默要跳过凭据类：一次「静音全部」不该顺手把坏掉的钥匙也藏起来
    const targets = openList.value.filter((a) => !isCred(a)).slice();
    if (!targets.length) {
      f.err = '现在没有正在响的告警，不用静默';
      return;
    }
    silenceBusy.value = true;
    try {
      let okCount = 0;
      const failed: string[] = [];
      for (const a of targets) {
        const r = await postAction('/alerts/silence', { id: a.id, minutes: f.minutes, reason: f.reason });
        if (r.ok) okCount += 1;
        else failed.push(a.title);
      }
      if (okCount) {
        silenceFor.value = null;
        await load(true);
      }
      if (!failed.length) {
        appToast.ok(`已全局静默 ${okCount} 条告警，${f.minutes} 分钟后恢复推送`);
      } else if (okCount) {
        const names = failed.slice(0, 2).join('、') + (failed.length > 2 ? ` 等 ${failed.length} 条` : '');
        appToast.warn(`已全局静默 ${okCount} 条，${names}失败，可稍后重试`);
      } else {
        f.err = `全部 ${failed.length} 条静默失败，请检查服务后重试`;
      }
    } finally {
      silenceBusy.value = false;
    }
    return;
  }
  silenceBusy.value = true;
  try {
    const r = await postAction('/alerts/silence', { id: f.alert.id, minutes: f.minutes, reason: f.reason });
    if (!r.ok) {
      f.err = r.msg;
      appToast.error(`静默「${f.alert.title}」失败：${r.msg}`);
      return;
    }
    silenceFor.value = null;
    await load(true);
    appToast.ok(`已静默「${f.alert.title}」${f.minutes} 分钟，期间仍会记录`);
  } finally {
    silenceBusy.value = false;
  }
}

async function silenceStorm() {
  if (!storm.value) return;
  const target = alerts.value.find((a) => a.fp === storm.value!.fp && a.state !== 'resolved' && a.state !== 'false');
  if (!target) return;
  openSilence(target);
}

async function extendSilence(s: AlertSilence) {
  if (extendBusy.value !== null || endBusy.value !== null) return;
  extendBusy.value = s.id;
  try {
    const r = await postAction('/alerts/silence', {
      id: alerts.value.find((a) => a.target.name === s.target)?.id || 0,
      minutes: 30,
      reason: `${s.reason}（延长 30 分钟）`,
    });
    if (!r.ok) {
      appToast.error(`延长「${s.target}」的静默失败：${r.msg}`);
      return;
    }
    await load(true);
    appToast.ok(`已把「${s.target}」的静默再延长 30 分钟`);
  } finally {
    extendBusy.value = null;
  }
}

async function endSilence(s: AlertSilence) {
  if (extendBusy.value !== null || endBusy.value !== null) return;
  endBusy.value = s.id;
  try {
    const a = alerts.value.find((x) => x.target.name === s.target);
    if (!a) {
      silences.value = silences.value.filter((x) => x.id !== s.id);
      appToast.ok(`已取消「${s.target}」的静默`);
      return;
    }
    const r = await postAction('/alerts/resolve', { id: a.id, note: '提前结束静默，确认问题已处理' });
    if (!r.ok) {
      appToast.error(`结束「${s.target}」的静默失败：${r.msg}`);
      return;
    }
    await load(true);
    appToast.ok(`已结束「${s.target}」的静默并关闭这条告警`);
  } finally {
    endBusy.value = null;
  }
}

function openClose(a: Alert, mode: 'resolve' | 'false') {
  closeFor.value = { alert: a, mode, note: '', err: '' };
}

async function doClose() {
  const f = closeFor.value;
  if (!f || closeBusy.value) return;
  const err = validateClose(f.note);
  if (err) {
    f.err = err;
    return;
  }
  closeBusy.value = true;
  try {
    const path = f.mode === 'resolve' ? '/alerts/resolve' : '/alerts/false';
    const r = await postAction(path, { id: f.alert.id, note: f.note, reason: f.note });
    if (!r.ok) {
      f.err = r.msg;
      appToast.error(`${f.mode === 'resolve' ? '关闭' : '标记误报'}「${f.alert.title}」失败：${r.msg}`);
      return;
    }
    closeFor.value = null;
    await load(true);
    if (cur.value?.id === f.alert.id) cur.value = alerts.value.find((x) => x.id === f.alert.id) || null;
    appToast.ok(
      f.mode === 'resolve'
        ? `已关闭「${f.alert.title}」，恢复记录里能查到`
        : `已将「${f.alert.title}」标记为误报`,
    );
  } finally {
    closeBusy.value = false;
  }
}

async function doEscalate() {
  const f = escalateFor.value;
  if (!f || !f.to || escalateBusy.value) return;
  escalateBusy.value = true;
  try {
    const r = await postAction('/alerts/escalate', { id: f.alert.id, to: f.to });
    if (!r.ok) {
      appToast.error(`升级「${f.alert.title}」失败：${r.msg}`);
      return;
    }
    escalateFor.value = null;
    await load(true);
    if (cur.value?.id === f.alert.id) cur.value = alerts.value.find((x) => x.id === f.alert.id) || null;
    appToast.ok(`已将「${f.alert.title}」升级给 ${f.to}`);
  } finally {
    escalateBusy.value = false;
  }
}

async function toggleRule(r: AlertRule) {
  if (ruleBusy.value !== null) return;
  ruleBusy.value = r.id;
  try {
    const res = await postAction('/alerts/rule', { id: r.id });
    if (!res.ok) {
      appToast.error(`切换规则「${r.name}」失败：${res.msg}`);
      return;
    }
    await load(true);
    appToast.ok(r.enabled ? `规则「${r.name}」已停用，告警会按原样推送` : `规则「${r.name}」已启用`);
  } finally {
    ruleBusy.value = null;
  }
}

/* ---------------- 生命周期 ---------------- */
onMounted(() => {
  load();
  timer = setInterval(() => (now.value = Date.now()), 1000);
});

onBeforeUnmount(() => {
  clearInterval(timer);
});

</script>

<style scoped>
/* ================= 结论 ================= */
.al-page {
  min-width: 0;
}
.al-brief {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 13px 18px 13px 20px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  margin-bottom: 14px;
  overflow: hidden;
}
.al-brief::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--text-4);
}
.al-brief.danger::before {
  background: var(--danger);
}
.al-brief.warn::before {
  background: var(--warn);
}
.al-brief.calm::before {
  background: var(--ok);
}
.al-brief-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
}
.al-brief.danger .al-brief-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.al-brief.warn .al-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.al-brief.calm .al-brief-ico {
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  color: var(--ok);
}
.al-brief-ico svg {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.al-brief-t {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.al-brief-t b {
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.005em;
}
.al-brief-t span {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}
.al-brief-go {
  margin-left: auto;
  flex: 0 0 auto;
}
.al-brief-go svg {
  width: 14px;
  height: 14px;
}

/* ================= KPI ================= */
.al-kv-sm {
  font-size: 21px !important;
}

/* ================= 24h 节奏 ================= */
.al-rhythm {
  padding: 14px 18px 10px;
  margin-bottom: 16px;
}
.al-rhythm-head {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}
.al-rhythm-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.al-rhythm-head span {
  display: block;
  font-size: 11.5px;
  color: var(--text-3);
  margin-top: 2px;
}
.al-legend {
  margin-left: auto;
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.al-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: var(--text-3);
  margin: 0;
}
.al-legend i {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  display: inline-block;
}
.al-legend i.d {
  background: var(--danger);
}
.al-legend i.w {
  background: var(--warn);
}
.al-legend i.i {
  background: var(--info);
}
.al-legend i.m {
  background: var(--text-4);
}
.al-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 74px;
  margin-top: 8px;
}
.al-barcol {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  position: relative;
  border-radius: 3px;
}
.al-barcol.now {
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}
.al-barcol i {
  display: block;
  width: 100%;
  max-width: 26px;
  border-radius: 2px 2px 0 0;
  background: var(--text-4);
  transition: height var(--dur-3) var(--ease);
}
.al-barcol i.critical {
  background: linear-gradient(180deg, var(--danger), color-mix(in srgb, var(--danger) 55%, transparent));
}
.al-barcol i.major {
  background: linear-gradient(180deg, var(--warn), color-mix(in srgb, var(--warn) 55%, transparent));
}
.al-barcol i.minor {
  background: linear-gradient(180deg, var(--info), color-mix(in srgb, var(--info) 55%, transparent));
}
.al-barcol i.info,
.al-barcol i.none {
  background: color-mix(in srgb, var(--text-4) 70%, transparent);
}
.al-barcol em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  margin-top: 4px;
  height: 10px;
}
.al-bar-n {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-3);
  margin-bottom: 2px;
}

/* ================= 主体两栏 ================= */
.al-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 16px;
  align-items: start;
}
.al-col-main {
  min-width: 0;
}
.al-col-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  position: sticky;
  top: 2px;
}

/* ================= tab ================= */
.al-tabs {
  display: flex;
  gap: 2px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 12px;
}
.al-tabs button {
  height: 34px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  color: var(--text-3);
  font-size: 12.5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: color var(--dur-1);
}
.al-tabs button:hover {
  color: var(--text);
}
.al-tabs button.on {
  color: var(--text);
  border-bottom-color: var(--accent);
}
.al-tabs button .n {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 6%, transparent);
  padding: 1px 5px;
  border-radius: 5px;
}
.al-tabs button.on .n {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

/* ================= 工具条 ================= */
.al-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.al-seg button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.al-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.al-seg button.on em {
  color: var(--accent);
}
.al-search {
  flex: 1;
  min-width: 140px;
  max-width: 260px;
  height: 32px;
}

/* ================= 告警条目 ================= */
.al-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.al-item {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 13px 12px 13px 18px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-1), background var(--dur-1), transform var(--dur-1);
  overflow: hidden;
}
.al-item:hover {
  border-color: var(--line-3);
  background: color-mix(in srgb, var(--text) 2%, var(--surface));
}
.al-item .al-bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--text-4);
}
.al-item.sev-critical .al-bar {
  background: var(--danger);
}
.al-item.sev-major .al-bar {
  background: var(--warn);
}
.al-item.sev-minor .al-bar {
  background: var(--info);
}
.al-item.sev-info .al-bar {
  background: var(--text-4);
}
.al-item.is-live.sev-critical .al-bar {
  animation: al-beat 2.6s ease-in-out infinite;
  box-shadow: 0 0 14px color-mix(in srgb, var(--danger) 60%, transparent);
}
@keyframes al-beat {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.45;
  }
}
.al-item.is-over {
  border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 5%, var(--surface)), var(--surface) 45%);
}
.al-item.is-resolved {
  opacity: 0.86;
}
.al-item.is-resolved:hover {
  opacity: 1;
}
.al-item-main {
  flex: 1;
  min-width: 0;
}
.al-item-top {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.al-item-top h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.005em;
  line-height: 1.35;
  min-width: 0;
}
.al-sev {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.06em;
  padding: 2px 5px;
  border-radius: 5px;
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 7%, transparent);
  flex: 0 0 auto;
}
.al-item.sev-critical .al-sev {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}
.al-item.sev-major .al-sev {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 13%, transparent);
}
.al-item.sev-minor .al-sev {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 12%, transparent);
}
.al-merge,
.al-mute,
.al-false,
.al-esc,
.al-repeat {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px dashed color-mix(in srgb, var(--text-3) 34%, transparent);
  color: var(--text-3);
  flex: 0 0 auto;
}
.al-merge svg,
.al-mute svg,
.al-repeat svg {
  width: 10px;
  height: 10px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.al-merge {
  color: var(--violet);
  border-color: color-mix(in srgb, var(--violet) 34%, transparent);
  background: color-mix(in srgb, var(--violet) 8%, transparent);
}
.al-mute {
  color: var(--text-3);
  border-style: solid;
}
.al-false {
  color: var(--text-4);
  border-style: solid;
}
.al-esc {
  color: var(--warn);
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  border-style: solid;
}
.al-repeat {
  color: var(--warn);
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 7%, transparent);
}
.al-sum {
  margin: 5px 0 0;
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.al-meta {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  margin-top: 8px;
  font-size: 11px;
  color: var(--text-3);
}
.al-meta > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.al-meta svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.al-target {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-2);
  cursor: pointer;
  border-radius: 4px;
  border-bottom: 1px dotted color-mix(in srgb, var(--text-3) 40%, transparent);
}
.al-target:hover {
  color: var(--accent);
  border-bottom-color: var(--accent);
}
.al-clock b {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--text-2);
  font-weight: 600;
  font-size: 11.5px;
}
.al-clock.over b,
.al-clock.over {
  color: var(--danger);
}
.al-ack.none {
  color: var(--warn);
}
.al-acts {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  padding-top: 1px;
}
.al-go {
  color: var(--text-4);
}

/* ================= 首屏镜像骨架 / 错误态 ================= */
.al-brief--mirror::before {
  background: var(--line-2);
}
.al-m-bico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex: 0 0 auto;
}
.al-m-btitle {
  display: block;
  width: 42%;
  height: 12px;
  border-radius: 6px;
}
.al-m-bsub {
  display: block;
  width: 68%;
  height: 9px;
  margin-top: 4px;
}
.al-m-bbtn {
  width: 104px;
  height: 26px;
  border-radius: 8px;
  flex: 0 0 auto;
  margin-left: auto;
}
.al-m-kpi {
  display: inline-block;
  width: 56px;
  height: 21px;
  border-radius: 6px;
  vertical-align: middle;
}
.al-m-kpid {
  display: block;
  width: 72%;
  height: 9px;
  border-radius: 5px;
  margin-top: 1px;
}
.al-barcol--mirror {
  justify-content: flex-end;
}
.al-m-bar {
  display: block;
  width: 100%;
  max-width: 26px;
  border-radius: 2px 2px 0 0;
}
.al-rhythm-empty {
  padding: 24px 0 18px;
  font-size: 11.5px;
  color: var(--text-3);
  text-align: center;
}
.al-toolbar--mirror {
  pointer-events: none;
}
.al-m-seg {
  display: inline-block;
  width: 236px;
  height: 30px;
  border-radius: 8px;
}
.al-m-search {
  display: inline-block;
  width: 200px;
  height: 30px;
  border-radius: 8px;
}
.al-item--mirror {
  cursor: default;
}
.al-item--mirror:hover {
  border-color: var(--line);
  background: var(--surface);
}
.al-m-sev {
  display: inline-block;
  width: 34px;
  height: 16px;
  border-radius: 5px;
}
.al-m-title {
  display: inline-block;
  width: 38%;
  height: 13px;
  border-radius: 6px;
}
.al-m-tag {
  display: inline-block;
  width: 58px;
  height: 14px;
  border-radius: 5px;
}
.al-m-sum {
  display: block;
  width: 92%;
  height: 10px;
  border-radius: 5px;
  margin-top: 9px;
}
.al-m-sum.short {
  width: 64%;
  margin-top: 6px;
}
.al-m-meta {
  display: inline-block;
  width: 96px;
  height: 10px;
  border-radius: 5px;
}
.al-m-meta.sm {
  width: 72px;
}
.al-m-meta.lg {
  width: 132px;
}
.al-m-act {
  display: inline-block;
  width: 46px;
  height: 26px;
  border-radius: 8px;
}
.al-m-act.ghost {
  width: 46px;
}
.al-m-act.icon {
  width: 26px;
}
.al-sidecard--mirror .al-sidehead {
  margin-bottom: 12px;
}
.al-m-sidea {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  flex: 0 0 auto;
}
.al-m-stitle {
  display: block;
  width: 44%;
  height: 11px;
  border-radius: 5px;
}
.al-m-ssub {
  display: block;
  width: 60%;
  height: 8px;
  margin-top: 4px;
}
.al-m-sline {
  display: block;
  height: 10px;
  border-radius: 5px;
  margin-top: 8px;
}
.al-m-sline.short {
  width: 62%;
}
.al-loaderr {
  padding: 46px 20px;
}
.al-loaderr svg {
  width: 26px;
  height: 26px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.5;
  opacity: 0.85;
}
.al-loaderr b {
  font-size: 13.5px;
  color: var(--text);
}
.al-loaderr span {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.6;
  max-width: 420px;
}
.al-detail-sync {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--accent) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
}
.al-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 46px 20px;
  text-align: center;
}
.al-empty svg {
  width: 26px;
  height: 26px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 1.5;
  opacity: 0.8;
}
.al-empty b {
  font-size: 13px;
  margin-top: 4px;
}
.al-empty span {
  font-size: 11.5px;
  color: var(--text-3);
}

/* ================= 规则 tab ================= */
.al-rule-hint {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.6;
  padding: 11px 14px;
  border-radius: var(--r-md);
  border: 1px dashed var(--line-2);
  background: color-mix(in srgb, var(--text) 2%, transparent);
  margin-bottom: 12px;
}
.al-rules {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.al-rule {
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  transition: opacity var(--dur-2);
}
.al-rule.off {
  opacity: 0.72;
}
.al-rule.off .al-rule-bar i {
  background: var(--text-4);
}
.al-rule-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.al-rule-top b {
  font-size: 13.5px;
  font-weight: 600;
}
.al-rule-act {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-2);
}
.al-rule-act.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 12%, transparent);
}
.al-rule-act.violet {
  color: var(--violet);
  background: color-mix(in srgb, var(--violet) 12%, transparent);
}
.al-rule-act.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, transparent);
}
.al-rule-hits {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.al-switch {
  width: 34px;
  height: 19px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: color-mix(in srgb, var(--text) 7%, transparent);
  padding: 2px;
  cursor: pointer;
  flex: 0 0 auto;
  transition: background var(--dur-2);
}
.al-switch i {
  display: block;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--text-3);
  transition: transform var(--dur-2) var(--ease), background var(--dur-2);
}
.al-switch.on {
  background: color-mix(in srgb, var(--accent) 30%, transparent);
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}
.al-switch.on i {
  transform: translateX(15px);
  background: var(--accent);
}
.al-rule-when {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.55;
}
.al-rule-when span {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
  margin-right: 8px;
}
.al-rule-note {
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.55;
  padding-left: 10px;
  border-left: 2px solid var(--line-2);
}
.al-rule-impact {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  font-size: 11px;
  color: var(--text-4);
}
.al-rule-bar {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  overflow: hidden;
}
.al-rule-bar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: color-mix(in srgb, var(--accent) 70%, transparent);
}
.al-rule-impact b {
  color: var(--text-2);
  font-family: var(--font-mono);
}
.al-rule-foot {
  margin-top: 12px;
  font-size: 11px;
  color: var(--text-4);
  text-align: center;
}

/* ================= 恢复记录 ================= */
.al-log-brief {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  margin-bottom: 12px;
}
.al-log-brief b {
  font-size: 13px;
  display: block;
}
.al-log-brief span {
  font-size: 11.5px;
  color: var(--text-3);
}
.al-repeat-tip {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent);
  padding: 4px 9px;
  border-radius: 20px;
  flex: 0 0 auto;
}
.al-repeat-tip svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.al-logitem {
  padding-top: 12px;
  padding-bottom: 12px;
}
.al-log-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.55;
}
.al-log-note svg {
  width: 13px;
  height: 13px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
  flex: 0 0 auto;
  margin-top: 2px;
}
.al-log-note span {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ================= 右栏卡 ================= */
.al-sidecard {
  padding: 14px 15px 15px;
}
.al-sidehead {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 11px;
}
.al-sidea {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
  flex: 0 0 auto;
}
.al-sidea.mute {
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-2);
}
.al-sidea svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.al-sidehead b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
}
.al-sidehead em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
}
.al-siden {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--text-2);
}
.al-sidehead-go {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.al-sidehead-go svg {
  width: 11px;
  height: 11px;
}
.al-storm-n {
  font-family: var(--font-display);
  font-size: 30px;
  font-weight: 600;
  line-height: 1;
  color: var(--warn);
  letter-spacing: -0.03em;
}
.al-storm-n small {
  font-size: 12px;
  font-family: var(--font-ui);
  color: var(--text-3);
  margin-left: 3px;
  font-weight: 400;
}
.al-storm-t {
  margin-top: 6px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.al-storm-d {
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.6;
}
.al-side-acts {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}
.al-side-empty {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.6;
  padding: 4px 0 2px;
}
.al-side-empty svg {
  width: 13px;
  height: 13px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
  flex: 0 0 auto;
  margin-top: 2px;
}
.al-silist {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.al-sitem {
  padding: 9px 10px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--text) 3%, transparent);
  border: 1px solid var(--line);
}
.al-sitem-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.al-sitem-top b {
  font-size: 11.5px;
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.al-sitem-top span {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--warn);
  flex: 0 0 auto;
}
.al-sitem-r {
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 3px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.al-sitem-b {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 10px;
  color: var(--text-4);
}
.al-sitem-b span {
  margin-right: auto;
}
.al-link {
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 10.5px;
  padding: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.al-link:hover {
  text-decoration: underline;
}
.al-link.danger {
  color: var(--danger);
}
.al-minirules {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.al-minirule {
  display: flex;
  align-items: center;
  gap: 9px;
}
.al-minirule-n {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-2);
  width: 22px;
  text-align: right;
  flex: 0 0 auto;
}
.al-minirule-b {
  flex: 1;
  min-width: 0;
}
.al-minirule-b > div:first-child {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.al-minirule-b b {
  font-size: 11.5px;
  font-weight: 500;
}
.al-minirule-b em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
}
.al-minirule-bar {
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  margin-top: 4px;
  overflow: hidden;
}
.al-minirule-bar i {
  display: block;
  height: 100%;
  background: color-mix(in srgb, var(--accent) 60%, transparent);
}

/* ================= 抽屉 ================= */
/* 头部交给 AuroraDrawer，这里只留内容块 */
.al-sev.big {
  font-size: 10px;
  padding: 3px 7px;
  letter-spacing: 0.08em;
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 8%, transparent);
}
.al-sev.big.critical {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}
.al-sev.big.major {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 13%, transparent);
}
.al-sev.big.minor {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 12%, transparent);
}
.al-state {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-2);
}
.al-state.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 11%, transparent);
}
.al-state.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 12%, transparent);
}
.al-state.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, transparent);
}
.al-next {
  display: flex;
  align-items: baseline;
  gap: 9px;
  padding: 10px 13px;
  border-radius: var(--r-md);
  background: color-mix(in srgb, var(--text) 4%, transparent);
  border: 1px solid var(--line);
  margin-bottom: 14px;
}
.al-next span {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--text-4);
  flex: 0 0 auto;
}
.al-next b {
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
}
.al-next.warn {
  background: color-mix(in srgb, var(--warn) 7%, transparent);
  border-color: color-mix(in srgb, var(--warn) 22%, transparent);
}
.al-next.accent {
  background: color-mix(in srgb, var(--accent) 7%, transparent);
  border-color: color-mix(in srgb, var(--accent) 20%, transparent);
}
.al-next.ok {
  background: color-mix(in srgb, var(--ok) 7%, transparent);
  border-color: color-mix(in srgb, var(--ok) 20%, transparent);
}
.al-facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  overflow: hidden;
  margin-bottom: 16px;
}
.al-facts > div {
  background: var(--surface);
  padding: 9px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.al-facts span {
  font-size: 10px;
  color: var(--text-4);
}
.al-facts b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.al-facts b.mono {
  font-family: var(--font-mono);
  font-size: 10.5px;
}
.al-sec {
  margin-bottom: 18px;
}
.al-sech {
  display: flex;
  align-items: baseline;
  gap: 9px;
  margin-bottom: 8px;
}
.al-sech b {
  font-size: 12px;
  font-weight: 600;
}
.al-sech span {
  font-size: 10.5px;
  color: var(--text-4);
}
.al-spark {
  width: 100%;
  height: 56px;
  display: block;
  overflow: visible;
}
.al-spark-th {
  stroke: color-mix(in srgb, var(--danger) 50%, transparent);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}
.al-spark-line {
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.8;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.al-spark-area {
  fill: color-mix(in srgb, var(--accent) 9%, transparent);
}
.al-spark-dot {
  fill: var(--accent);
  stroke: var(--surface);
  stroke-width: 1.4;
}
.al-spark-dot.bad {
  fill: var(--danger);
}
.al-rule-impact .off {
  color: var(--danger);
}
.al-spark-x {
  display: flex;
  justify-content: space-between;
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
  margin-top: 2px;
}
.al-children {
  display: flex;
  flex-direction: column;
  gap: 1px;
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
}
.al-child {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 11px;
  background: var(--surface);
  font-size: 11.5px;
  color: var(--text-2);
}
.al-child svg {
  width: 11px;
  height: 11px;
  stroke: var(--violet);
  fill: none;
  stroke-width: 2;
  flex: 0 0 auto;
}
.al-child em {
  margin-left: auto;
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.al-timeline {
  list-style: none;
  margin: 0;
  padding: 0 0 0 16px;
  position: relative;
}
.al-timeline::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 7px;
  bottom: 10px;
  width: 1px;
  background: color-mix(in srgb, var(--text) 15%, transparent);
}
.al-timeline li {
  position: relative;
  padding-bottom: 12px;
}
.al-timeline li:last-child {
  padding-bottom: 0;
}
.al-timeline li::before {
  content: '';
  position: absolute;
  left: -16px;
  top: 5px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--surface);
  border: 1.5px solid var(--line-3);
}
.al-timeline li.ack::before {
  background: var(--accent);
  border-color: var(--accent);
}
.al-timeline li.action::before,
.al-timeline li.check::before {
  border-color: var(--accent);
}
.al-timeline li.trigger::before {
  background: var(--danger);
  border-color: var(--danger);
}
.al-timeline li.resolve::before {
  background: var(--ok);
  border-color: var(--ok);
}
.al-tl-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.al-tl-top b {
  font-size: 10px;
  font-weight: 500;
  color: var(--text-3);
  letter-spacing: 0.04em;
}
.al-tl-top em {
  margin-left: auto;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.al-timeline p {
  margin: 2px 0 0;
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.55;
}
.al-auto {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.al-auto li {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.55;
  padding: 7px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.al-auto svg {
  width: 12px;
  height: 12px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2.2;
  flex: 0 0 auto;
  margin-top: 2px;
}
.al-others {
  display: flex;
  flex-direction: column;
  gap: 1px;
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
}
.al-other {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  background: var(--surface);
  border: 0;
  text-align: left;
  cursor: pointer;
  color: var(--text-2);
}
.al-other:hover {
  background: color-mix(in srgb, var(--text) 4%, var(--surface));
}
.al-other-t {
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.al-other-m {
  margin-left: auto;
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
  flex: 0 0 auto;
}
.al-other svg {
  width: 12px;
  height: 12px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
  flex: 0 0 auto;
}
/* ================= 弹窗内表单 ================= */
.al-form {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.al-form > label {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 2px;
}
.al-chiprow {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.al-chipbtn {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-start;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-1), background var(--dur-1);
}
.al-chipbtn b {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.al-chipbtn.off {
  opacity: 0.4;
  cursor: not-allowed;
}
.al-caphint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--warn);
}
.al-caphint svg {
  flex: 0 0 auto;
  width: 13px;
  height: 13px;
  margin-top: 1px;
  stroke: currentColor;
  stroke-width: 1.8;
  fill: none;
}
.al-cred {
  margin: 12px 0 4px;
  padding: 13px 14px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--info) 26%, transparent);
  background: color-mix(in srgb, var(--info) 6%, transparent);
}
.al-cred.leaked,
.al-cred.failed {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.al-cred-h {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
}
.al-cred-h svg {
  width: 14px;
  height: 14px;
  stroke: var(--text-2);
  stroke-width: 1.8;
  fill: none;
}
.al-cred-h b {
  font-size: 12px;
}
.al-cred-h span {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-3);
}
.al-cred p {
  margin: 7px 0 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--text-2);
}
.al-cred-f {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 11px;
}
.al-cred-f span {
  font-size: 10.5px;
  color: var(--text-3);
}
.al-cred-f .btn {
  margin-left: auto;
}
.al-chipbtn span {
  font-size: 10px;
  color: var(--text-4);
}
.al-chipbtn.on {
  border-color: color-mix(in srgb, var(--accent) 46%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
}
.al-chipbtn.on b {
  color: var(--accent);
}
.al-ta {
  width: 100%;
  min-height: 76px;
  resize: vertical;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.55;
  outline: none;
}
.al-ta:focus {
  border-color: color-mix(in srgb, var(--accent) 46%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
.al-ta::placeholder {
  color: var(--text-4);
}
.al-err {
  font-size: 11px;
  color: var(--danger);
}
.al-formhint {
  font-size: 10.5px;
  color: var(--text-4);
  line-height: 1.55;
}
.al-quick {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.al-quickbtn {
  font-size: 10.5px;
  padding: 3px 8px;
  border-radius: 20px;
  border: 1px solid var(--line-2);
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
}
.al-quickbtn:hover {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  color: var(--accent);
}
.al-people {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.al-person {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  cursor: pointer;
  text-align: left;
}
.al-person.on {
  border-color: color-mix(in srgb, var(--accent) 48%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.al-avatar {
  width: 28px;
  height: 28px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  flex: 0 0 auto;
}
.al-person b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
}
.al-person em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
}

/* ================= 响应式 ================= */
/* 全局在容器 1180 下把 KPI 压成两列，这一页四格文字都短，保持四列更省首屏高度 */
@media (max-width: 1180px) {
  .al-page .kpi-row {
    grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
  }
}
@media (max-width: 900px) {
  .al-page .kpi-row {
    grid-template-columns: 1fr 1fr !important;
  }
}
@media (max-width: 1100px) {
  .al-brief {
    flex-wrap: wrap;
  }
  .al-brief-go {
    margin-left: 44px;
  }
}
@media (max-width: 1180px) {
  .al-body {
    grid-template-columns: minmax(0, 1fr) 300px;
  }
}
@media (max-width: 1040px) {
  .al-body {
    grid-template-columns: 1fr;
  }
  .al-col-side {
    position: static;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 820px) {
  .al-col-side {
    grid-template-columns: 1fr;
  }
  .al-item {
    flex-wrap: wrap;
  }
  .al-acts {
    width: 100%;
    justify-content: flex-end;
    padding-top: 4px;
  }
  .al-hide-sm {
    display: none;
  }
  /* 手机上整张卡就是入口，不需要再放一个孤零零的箭头 */
  .al-go {
    display: none;
  }
  .al-brief {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .al-brief-go {
    margin-left: 44px;
  }

}
@media (max-width: 560px) {
  /* 手机上先把「现在该处理什么」露出来，节奏图往下压 */
  .al-rhythm {
    display: none;
  }
  .al-page :deep(.kpi) {
    padding: 11px 12px;
  }
  .al-page :deep(.kpi .v) {
    font-size: 22px;
  }
  .al-page :deep(.kpi-row) {
    gap: 8px;
    margin-bottom: 12px;
  }
  .al-rhythm-head {
    flex-direction: column;
    gap: 6px;
  }
  .al-legend {
    margin-left: 0;
  }
  .al-bars {
    height: 64px;
  }
  .al-barcol em {
    display: none;
  }
  .al-barcol:nth-child(3n + 1) em {
    display: block;
  }
  .al-meta {
    gap: 8px 12px;
  }
  .al-tabs {
    overflow-x: auto;
    scrollbar-width: none;
  }
  .al-tabs::-webkit-scrollbar {
    display: none;
  }
  .al-tabs button {
    flex: 0 0 auto;
    white-space: nowrap;
    padding: 0 9px;
    font-size: 12px;
  }
  .al-toolbar {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .al-seg {
    display: flex;
    width: 100%;
  }
  .al-seg button {
    flex: 1;
    justify-content: center;
    padding: 0 4px;
  }
  .al-search {
    max-width: none;
    height: 34px;
  }
  .al-chiprow {
    grid-template-columns: 1fr;
  }
  .al-rule-hits {
    width: 100%;
    margin-left: 0;
    order: 3;
  }
  .al-switch {
    margin-left: auto;
  }
  .al-log-brief {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
  .al-repeat-tip {
    margin-left: 0;
  }
  .al-facts > div {
    padding: 7px 10px;
  }
  .al-facts b {
    font-size: 11px;
  }
}
</style>
