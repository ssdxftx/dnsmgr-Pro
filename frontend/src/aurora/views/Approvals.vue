<template>
  <section class="view is-active" data-view="approvals">
    <TopProgress :active="loading && loadedOnce" />
    <div class="ap-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />系统 / 变更审批</div>
          <h1>变更审批</h1>
          <p>
            危险操作的最后一道防线不是弹窗里那个「确认」，是另一个人。一个人点确认，点一百次也不会变慢；
            审批规则明确每类变更的执行人数与有效期，降低个人判断遗漏的风险。
          </p>
        </div>
        <div class="page-actions">
          <AButton :loading="loading" :disabled="loading" @click="load(true)">
            <RefreshOutline />刷新
          </AButton>
          <AButton variant="primary" :disabled="firstLoading || loadFailed" @click="openSubmit">
            <AddOutline />提交变更申请
          </AButton>
        </div>
      </div>

      <!-- ============ 结论 ============ -->
      <div v-if="firstLoading" class="ap-brief ap-brief--mirror" aria-busy="true" aria-label="正在加载审批结论">
        <span class="sk-b ap-m-bico" />
        <div class="ap-brief-t">
          <span class="sk-b ap-m-btitle" />
          <span class="sk-b ap-m-bsub" />
        </div>
        <span class="sk-b ap-m-bbtn" />
      </div>
      <div v-else-if="!loadFailed" class="ap-brief" :class="brief.tone">
        <div class="ap-brief-ico">
          <LockClosedOutline v-if="brief.tone === 'calm'" />
          <WarningOutline v-else />
        </div>
        <div class="ap-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button v-if="urgentOpen" class="btn btn-sm ap-brief-go" @click="openDetail(urgentOpen)">
          去复核<ChevronForwardOutline />
        </button>
      </div>

      <div v-if="loadFailed" class="card empty-state ap-loaderr">
        <WarningOutline />
        <b>审批数据加载失败</b>
        <span>没有取到审批队列、审批规则与自助执行记录；待批的变更不会因为页面没加载而自动通过，请检查网络或服务后重试。</span>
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
      <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载审批统计">
        <div v-for="n in 4" :key="n" class="kpi">
          <div class="l"><span class="sk-b ap-m-klabel" /></div>
          <div class="v tnum"><span class="sk-b ap-m-kpi" /></div>
          <div class="d"><span class="sk-b ap-m-kpid" /></div>
        </div>
      </div>
      <div v-else class="kpi-row">
        <div class="kpi" :class="{ accent: waitingMine.length > 0 }">
          <div class="l"><PeopleOutline /><span class="full">等你批</span><span class="short">待我批</span></div>
          <div class="v tnum">{{ waitingMine.length }}</div>
          <div class="d">{{ waitingMine.length ? `最早 ${countdown(minLeft)} 后失效` : '没有需要你处理的' }}</div>
        </div>
        <div class="kpi">
          <div class="l"><TimeOutline /><span class="full">我发起的</span><span class="short">我发起</span></div>
          <div class="v tnum">{{ mineOpen.length }}</div>
          <div class="d">{{ mineOpen.length ? '还在流程里，可以撤回' : '没有进行中的申请' }}</div>
        </div>
        <div class="kpi">
          <div class="l"><ShieldCheckmarkOutline /><span class="full">7 天通过</span><span class="short">通过</span></div>
          <div class="v tnum">{{ passed }}</div>
          <div class="d">另有 {{ selfServed }} 次低风险自助执行，全部留痕</div>
        </div>
        <div class="kpi">
          <div class="l"><HourglassOutline /><span class="full">平均等待</span><span class="short">等待</span></div>
          <div class="v tnum">{{ avgWait }}<em>分</em></div>
          <div class="d">{{ avgWait > 60 ? '等待偏长，审批人可能没收到提醒' : '在可接受范围内' }}</div>
        </div>
      </div>

      <!-- ============ 两栏 ============ -->
      <div class="ap-split">
        <div class="ap-main">
          <div class="ap-card ap-queue">
            <div class="ap-sec-head">
              <h3>审批队列</h3>
              <span class="ap-sec-sub">{{ queueHint }}</span>
              <div class="seg ap-seg">
                <button :class="{ on: tab === 'mine' }" @click="tab = 'mine'">
                  等我的<em v-if="!firstLoading">{{ waitingMine.length }}</em>
                </button>
                <button :class="{ on: tab === 'asking' }" @click="tab = 'asking'">
                  我发起的<em v-if="!firstLoading">{{ mineOpen.length }}</em>
                </button>
                <button :class="{ on: tab === 'all' }" @click="tab = 'all'">
                  全部<em v-if="!firstLoading">{{ openAll.length }}</em>
                </button>
              </div>
            </div>

            <div v-if="firstLoading" class="ap-list" aria-busy="true" aria-label="正在加载审批队列">
              <article v-for="n in 2" :key="n" class="ap-item ap-item--mirror">
                <div class="ap-item-top">
                  <span class="sk-b ap-m-risk" />
                  <span class="sk-b ap-m-no" />
                  <span class="sk-b ap-m-who" />
                  <span class="sk-b ap-m-clock" />
                </div>
                <span class="sk-b ap-m-title" />
                <div class="ap-chg">
                  <span class="sk-b ap-m-kind" />
                  <span class="sk-b ap-m-target" />
                </div>
                <span class="sk-b ap-m-reason" />
                <span class="sk-b ap-m-reason short" />
                <div class="ap-diff ap-diff--mirror">
                  <div class="ap-dline">
                    <span class="sk-b ap-m-dlabel" />
                    <span class="sk-b ap-m-dtext" />
                  </div>
                  <div class="ap-dline">
                    <span class="sk-b ap-m-dlabel" />
                    <span class="sk-b ap-m-dtext short" />
                  </div>
                </div>
                <div class="ap-item-foot">
                  <div class="ap-prog">
                    <div class="ap-avs">
                      <span class="sk-b ap-m-av" />
                      <span class="sk-b ap-m-av" />
                    </div>
                    <span class="sk-b ap-m-progtxt" />
                  </div>
                  <div class="ap-acts">
                    <span class="sk-b ap-m-act" />
                    <span class="sk-b ap-m-act pri" />
                  </div>
                </div>
              </article>
            </div>

            <div v-else-if="filtered.length" class="ap-list">
              <article
                v-for="a in filtered"
                :key="a.id"
                class="ap-item"
                :class="[a.risk.level, { urgent: a.urgent && a.review && !a.review.done }]"
              >
                <div class="ap-item-top">
                  <span class="ap-risk" :class="a.risk.level"><i />{{ RISK_META[a.risk.level].label }}<em>{{ a.risk.score }}</em></span>
                  <span class="ap-no mono">{{ a.no }}</span>
                  <span class="ap-who">{{ a.requester.name }} · {{ a.requester.dept }}</span>
                  <div class="ap-clock" :class="urg(liveSec(a))">
                    <b>{{ clockMain(liveSec(a)) }}</b>
                    <span>{{ clockUnit(liveSec(a)) }}</span>
                  </div>
                </div>

                <h4 class="ap-ttl" @click="openDetail(a)">{{ a.title }}</h4>

                <div class="ap-chg">
                  <span class="ap-kind">{{ ACTION_META[a.change.action].label }}{{ KIND_META[a.change.kind].label }}</span>
                  <span class="ap-target">{{ a.change.target }}</span>
                </div>

                <p class="ap-reason">{{ a.reason }}</p>

                <div v-row class="ap-diff" @click="openDetail(a)">
                  <div v-for="d in a.change.diff.slice(0, 2)" :key="d.key" class="ap-dline" :class="d.tone">
                    <span class="ap-dlabel">{{ d.label }}</span>
                    <span class="ap-dtext">{{ dtext(d) }}</span>
                  </div>
                  <div v-if="a.change.diff.length > 2" class="ap-dmore">
                    还有 {{ a.change.diff.length - 2 }} 行变更 · 展开看全部
                  </div>
                </div>

                <div class="ap-item-foot">
                  <div class="ap-prog">
                    <div class="ap-avs">
                      <span
                        v-for="p in a.approvers"
                        :key="p.name"
                        class="ap-av"
                        :class="p.state"
                        :title="`${p.name} · ${p.role}${p.note ? '：' + p.note : ''}`"
                      >{{ initialOf(p.name) }}</span>
                      <span v-if="!a.approvers.length" class="ap-av none">—</span>
                    </div>
                    <span class="ap-progtxt">{{ progressText(liveA(a)) }}</span>
                  </div>

                  <div class="ap-acts">
                    <button class="btn btn-sm btn-ghost" @click="openDetail(a)">看全部</button>

                    <template v-if="a.state === 'approved'">
                      <span class="ap-win" :class="{ hot: winLeft(a) < 300 }">窗口 {{ countdown(winLeft(a)) }}</span>
                      <button class="btn btn-sm btn-primary" @click="execute(a)"><PlayOutline />执行</button>
                    </template>
                    <template v-else-if="canAct(liveA(a), me)">
                      <button class="btn btn-sm btn-danger" @click="askReject(a)">驳回</button>
                      <button class="btn btn-sm btn-primary" @click="askApprove(a)">
                        {{ shortOf(liveA(a)) <= 1 ? '批准' : `批准（还差 ${shortOf(liveA(a))} 人）` }}
                      </button>
                    </template>
                    <template v-else-if="a.urgent && a.review && !a.review.done">
                      <button class="btn btn-sm btn-primary" @click="askReview(a)">完成复核</button>
                    </template>
                    <span v-else class="ap-blocked">{{ blockSay(blockOf(liveA(a), me)) }}</span>
                  </div>
                </div>
              </article>
            </div>

            <div v-if="!firstLoading && tab === 'mine' && recentApproved.length" class="ap-recent">
              <CheckmarkOutline />
              <span>你刚批的 {{ recentApproved.length }} 张还在流程里</span>
              <button class="linkbtn" @click="tab = 'all'">看全部</button>
            </div>

            <div v-if="!firstLoading && !filtered.length" class="ap-empty">
              <CheckmarkCircleOutline />
              <b>{{ emptyTitle }}</b>
              <span>{{ emptySub }}</span>
            </div>
          </div>

          <div v-if="firstLoading" class="ap-card ap-self ap-self--mirror" aria-busy="true" aria-label="正在加载自助执行记录">
            <div class="ap-sec-head">
              <span class="sk-b ap-m-sechead" />
              <span class="sk-b ap-m-secsub" />
            </div>
            <div class="ap-self-list">
              <div v-for="n in 3" :key="n" class="ap-self-row ap-self-row--mirror">
                <span class="sk-b ap-m-sdot" />
                <span class="sk-b ap-m-sact" />
                <span class="sk-b ap-m-starget" />
                <span class="sk-b ap-m-swho" />
                <span class="sk-b ap-m-sscore" />
              </div>
            </div>
            <span class="sk-b ap-m-snote" />
          </div>
          <div v-else class="ap-card ap-self">
            <div class="ap-sec-head">
              <h3>不需要审批的改动</h3>
              <span class="ap-sec-sub">30 天 {{ selfServed }} 次，全部写进审计</span>
            </div>
            <div class="ap-self-list">
              <div v-for="x in selfList" :key="x.at" class="ap-self-row">
                <span class="ap-self-dot" />
                <span class="ap-self-act">{{ x.act }}</span>
                <span class="ap-self-target">{{ x.target }}</span>
                <span class="ap-self-who">{{ x.who }}</span>
                <span class="ap-self-score">{{ x.score }}</span>
              </div>
            </div>
            <p class="ap-self-note">
              低风险不是「不重要」，是「一个人出错也收得回来」。这类改动不拦人，但每一步都留痕——
              真正的风险控制靠的是可回溯，不是让人多点两次确认。
            </p>
          </div>
        </div>

        <aside class="ap-side">
          <template v-if="firstLoading">
            <div class="ap-card ap-sidecard--mirror" aria-busy="true" aria-label="正在加载审批规则">
              <div class="ap-sec-head">
                <span class="sk-b ap-m-sechead" />
                <span class="sk-b ap-m-secsub" />
              </div>
              <div class="ap-rule-list">
                <div v-for="n in 3" :key="n" class="ap-rule ap-rule--mirror">
                  <span class="sk-b ap-m-sw" />
                  <div class="ap-rule-main">
                    <span class="sk-b ap-m-rname" />
                    <span class="sk-b ap-m-rnote" />
                    <span class="sk-b ap-m-rmeta" />
                  </div>
                  <span class="sk-b ap-m-rhit" />
                </div>
              </div>
            </div>
            <div class="ap-card ap-sidecard--mirror" aria-busy="true" aria-label="正在加载最近决策">
              <div class="ap-sec-head">
                <span class="sk-b ap-m-sechead" />
                <span class="sk-b ap-m-secsub" />
              </div>
              <div class="ap-dec-list">
                <div v-for="n in 3" :key="n" class="ap-dec ap-dec--mirror">
                  <span class="sk-b ap-m-dact" />
                  <div class="ap-dec-main">
                    <span class="sk-b ap-m-dwho" />
                    <span class="sk-b ap-m-dnote" />
                  </div>
                  <span class="sk-b ap-m-dcost" />
                </div>
              </div>
            </div>
          </template>
          <template v-else>
          <!-- 紧急复核 -->
          <div v-if="urgentOpen" class="ap-card ap-review">
            <div class="ap-review-head">
              <span class="ap-review-tag"><WarningOutline />紧急执行待复核</span>
              <span class="ap-review-left">{{ countdown(liveSec(urgentOpen)) }}后到期</span>
            </div>
            <b>{{ urgentOpen.title }}</b>
            <p>{{ urgentOpen.execution?.note }}</p>
            <div class="ap-review-who">{{ urgentOpen.requester.name }} · {{ urgentOpen.execution?.at }} · 未走审批</div>
            <button class="btn btn-sm btn-block" @click="askReview(urgentOpen)">确认这次紧急执行是必要的</button>
          </div>

          <!-- 规则 -->
          <div class="ap-card ap-rules">
            <div class="ap-sec-head">
              <h3>审批规则</h3>
              <span class="ap-sec-sub">按分数从高到低匹配，命中第一条</span>
            </div>
            <div class="ap-rule-list">
              <div v-for="r in rules" :key="r.id" class="ap-rule" :class="{ off: !r.enabled }">
                <button
                  class="ap-sw"
                  :class="{ on: r.enabled, 'is-busy': ruleBusy === r.id }"
                  :title="r.enabled ? '停用' : '启用'"
                  :disabled="ruleBusy !== null"
                  :aria-busy="ruleBusy === r.id ? 'true' : undefined"
                  :aria-label="`${r.enabled ? '停用' : '启用'}规则 ${r.name}`"
                  @click="toggleRule(r)"
                >
                  <i />
                </button>
                <div class="ap-rule-main">
                  <b>{{ r.name }}</b>
                  <span>{{ r.note }}</span>
                  <div class="ap-rule-meta">
                    <em v-if="r.need === 0">无需他人批准</em>
                    <em v-else>{{ r.need }} 人 · {{ r.roles.join(' / ') }}</em>
                    <em class="dot">·</em>
                    <em>窗口 {{ r.windowMin }} 分</em>
                    <em class="dot">·</em>
                    <em>{{ r.ttlHours }}h 内有效</em>
                  </div>
                </div>
                <span class="ap-rule-hit">{{ r.hits30d }}<i>次/30d</i></span>
              </div>
            </div>
          </div>

          <!-- 最近决策 -->
          <div class="ap-card ap-decisions">
            <div class="ap-sec-head">
              <h3>最近决策</h3>
              <span class="ap-sec-sub">右边是处理耗时</span>
            </div>
            <div class="ap-dec-list">
              <div v-for="d in decisions" :key="d.at + d.target" class="ap-dec">
                <span class="ap-dec-act" :class="d.act === '驳回' ? 'no' : d.act === '紧急执行' ? 'urgent' : 'ok'">{{ d.act }}</span>
                <div class="ap-dec-main">
                  <b>{{ d.who }} · {{ d.target }}</b>
                  <span>{{ d.note }}</span>
                </div>
                <span class="ap-dec-cost">{{ costText(d.costMin) }}</span>
              </div>
            </div>
          </div>
          </template>
        </aside>
      </div>

      <!-- ============ 历史 ============ -->
      <div class="ap-history">
        <div class="ap-sec-head">
          <h3>已结束</h3>
          <span class="ap-sec-sub">已驳回、已过期与已作废的申请会保留，便于追溯审批规则执行情况</span>
        </div>
        <div v-if="firstLoading" class="ap-hist-list" aria-busy="true" aria-label="正在加载已结束的审批">
          <div v-for="n in 3" :key="n" class="ap-hist ap-hist--mirror">
            <span class="sk-b ap-m-hstate" />
            <span class="sk-b ap-m-hno" />
            <span class="sk-b ap-m-htitle" />
            <span class="sk-b ap-m-hsay" />
          </div>
        </div>
        <div v-else class="ap-hist-list">
          <button v-for="a in history" :key="a.id" class="ap-hist" @click="openDetail(a)">
            <span class="ap-hist-state" :class="STATE_META[a.state].tone">{{ STATE_META[a.state].label }}</span>
            <span class="ap-hist-no mono">{{ a.no }}</span>
            <span class="ap-hist-title">{{ a.title }}</span>
            <span class="ap-hist-say">{{ histSay(a) }}</span>
            <ChevronForwardOutline />
          </button>
        </div>
      </div>

      <div class="ap-tip">
        <InformationCircleOutline />
        <span>
          审批不是流程装饰。批准后有执行窗口（默认 30 分钟），过期作废；执行前会再校验一次目标，
          批准时的配置和现在的配置不一致就拒绝执行——否则批的和你做的是两件事。
        </span>
      </div>
      </template>

      <!-- ============ 详情抽屉（第 65 阶段：改用 AuroraDrawer，头部不再各页自己拼） ============ -->
      <AuroraDrawer
        v-if="detail"
        :show="true"
        size="xl"
        :meta="`${detail.no} · ${RISK_META[detail.risk.level].label}风险 ${detail.risk.score} 分 · ${STATE_META[detail.state].label}`"
        :title="detail.title"
        :subtitle="detail.change.target"
        :tone="riskTone(detail.risk.level)"
        @update:show="(v: boolean) => { if (!v) detail = null }"
      >
        <template #icon><LockClosedOutline /></template>
        <div class="ap-note" :class="detail.risk.level">
          <b>{{ RISK_META[detail.risk.level].label }}风险：{{ RISK_META[detail.risk.level].say }}</b>
          <span>{{ detail.stateNote || progressText(liveA(detail)) + '；申请单 ' + countdown(liveSec(detail)) + '后失效' }}</span>
        </div>

        <div class="ap-block">
          <h4>变更内容 <em>{{ detail.change.diff.length }} 行</em></h4>
          <div class="ap-diff full">
            <div v-for="d in detail.change.diff" :key="d.key" class="ap-dline" :class="d.tone">
              <span class="ap-dlabel">{{ d.label }}</span>
              <span class="ap-dtext">{{ dtext(d) }}</span>
            </div>
          </div>
          <div v-if="detail.change.payload && Object.keys(detail.change.payload).length" class="ap-payload">
            <span>执行参数</span>
            <code>{{ JSON.stringify(detail.change.payload) }}</code>
          </div>
        </div>

        <div class="ap-block">
          <h4>风险是怎么算出来的 <em>共 {{ detail.risk.score }} 分</em></h4>
          <div class="ap-factors">
            <div v-for="f in detail.risk.factors" :key="f.label" class="ap-factor">
              <span class="ap-factor-l">{{ f.label }}</span>
              <span class="ap-factor-bar"><i :style="{ width: Math.min(100, (f.points / 45) * 100) + '%' }" /></span>
              <b>+{{ f.points }}</b>
              <em>{{ f.note }}</em>
            </div>
          </div>
          <p class="ap-hint">
            阈值：46 分以下自助，46–61 需要一人，62–77 需要两人，78 以上进入变更窗口并要求事后复盘。
          </p>
        </div>

        <div class="ap-block">
          <h4>审批链 <em>{{ progressText(liveA(detail)) }}</em></h4>
          <div class="ap-chain">
            <div class="ap-node req">
              <span class="ap-av lg">{{ initialOf(detail.requester.name) }}</span>
              <b>{{ detail.requester.name }}</b>
              <em>{{ detail.requester.role }} · 发起</em>
              <span class="ap-node-at">{{ detail.createdAt }}</span>
            </div>
            <div v-for="p in detail.approvers" :key="p.name" class="ap-node" :class="p.state">
              <span class="ap-av lg" :class="p.state">{{ initialOf(p.name) }}</span>
              <b>{{ p.name }}</b>
              <em>{{ p.role }} · {{ p.state === 'ok' ? '已批' : p.state === 'no' ? '已驳回' : '待处理' }}</em>
              <span class="ap-node-at">{{ p.at || '—' }}</span>
              <span v-if="p.note" class="ap-node-note">{{ p.note }}</span>
            </div>
          </div>
        </div>

        <div class="ap-block">
          <h4>时间与窗口</h4>
          <div class="ap-kv">
            <div><span>提交时间</span><b>{{ detail.createdAt }}</b></div>
            <div><span>申请有效期</span><b>{{ detail.ttlHours }} 小时 · 还剩 {{ countdown(liveSec(detail)) }}</b></div>
            <div><span>批准后可执行</span><b>{{ detail.windowMin || 30 }} 分钟</b></div>
            <div><span>当前窗口</span><b>{{ detail.windowLeftSec !== undefined ? countdown(winLeft(detail)) : '未进入' }}</b></div>
          </div>
          <div v-if="detail.snapshot" class="ap-snap" :class="{ bad: !detail.snapshot.ok }">
            <ShieldCheckmarkOutline v-if="detail.snapshot.ok" />
            <WarningOutline v-else />
            <span>{{ detail.snapshot.label }}</span>
          </div>
        </div>

        <div class="ap-block">
          <h4>影响面</h4>
          <div class="ap-scope">
            <div v-if="detail.change.scope.records"><b>{{ detail.change.scope.records }}</b><span>解析记录</span></div>
            <div v-if="detail.change.scope.domains"><b>{{ detail.change.scope.domains }}</b><span>域名</span></div>
            <div v-if="detail.change.scope.sites"><b>{{ detail.change.scope.sites }}</b><span>站点</span></div>
            <div v-if="detail.change.scope.nodes"><b>{{ detail.change.scope.nodes }}</b><span>节点</span></div>
            <div><b>{{ detail.change.scope.production ? '是' : '否' }}</b><span>生产环境</span></div>
          </div>
          <div v-if="detail.related?.length" class="ap-related">
            <button v-for="r in detail.related" :key="r.label" class="ap-rel" @click="go(r.path)">
              <span>{{ r.label }}</span>
              <ChevronForwardOutline />
            </button>
          </div>
        </div>

        <div class="ap-block">
          <h4>申请理由</h4>
          <p class="ap-why">{{ detail.reason }}</p>
        </div>

        <div v-if="detail.execution" class="ap-block">
          <h4>执行结果</h4>
          <div class="ap-exec" :class="detail.execution.result">
            <b>{{ detail.execution.result === 'ok' ? '执行成功' : '执行失败' }} · {{ detail.execution.at }}</b>
            <span>{{ detail.execution.note }}</span>
          </div>
        </div>

        <template #foot>
          <AButton variant="ghost" :disabled="withdrawBusy === detail.id" @click="detail = null">关闭</AButton>
          <span class="ap-spacer" />
        <template v-if="detail.state === 'approved'">
          <span class="ap-win" :class="{ hot: winLeft(detail) < 300 }">窗口 {{ countdown(winLeft(detail)) }}</span>
          <AButton variant="primary" @click="execute(detail)"><PlayOutline />执行变更</AButton>
        </template>
        <template v-else-if="canAct(liveA(detail), me)">
          <AButton variant="danger" :disabled="withdrawBusy === detail.id" @click="askReject(detail)">驳回</AButton>
          <AButton variant="primary" :disabled="withdrawBusy === detail.id" @click="askApprove(detail)">批准</AButton>
        </template>
        <template v-else-if="detail.state === 'pending' && detail.requester.name === me.name">
          <AButton :loading="withdrawBusy === detail.id" :disabled="withdrawBusy !== null" @click="withdraw(detail)">
            撤回申请
          </AButton>
        </template>
        <template v-else-if="detail.urgent && detail.review && !detail.review.done">
          <AButton variant="primary" @click="askReview(detail)">完成复核</AButton>
        </template>
        </template>
      </AuroraDrawer>

      <!-- ============ 批准 ============ -->
      <AppModal
        v-if="modal === 'approve' && target"
        title="批准这次变更"
        :subtitle="`${target.no} · ${target.requester.name} 发起`"
        :icon="ShieldCheckmarkOutline"
        size="md"
        :busy="acting"

        @close="modal = null"
      >
        <div class="ap-m-main">{{ target.title }}</div>
        <div class="ap-m-row">
          <span class="ap-risk" :class="target.risk.level"><i />{{ RISK_META[target.risk.level].label }}风险 {{ target.risk.score }}</span>
          <span class="ap-m-say">{{ RISK_META[target.risk.level].say }}</span>
        </div>
        <div class="ap-diff full ap-m-diff">
          <div v-for="d in target.change.diff.slice(0, 3)" :key="d.key" class="ap-dline" :class="d.tone">
            <span class="ap-dlabel">{{ d.label }}</span>
            <span class="ap-dtext">{{ dtext(d) }}</span>
          </div>
        </div>
        <div class="ap-m-warn">
          <HourglassOutline />
          <span>
            批准后进入 {{ target.windowMin || 30 }} 分钟执行窗口，过期作废。
            {{ shortOf(liveA(target)) <= 1 ? '这是最后一票，批完就等执行。' : `还差 ${shortOf(liveA(target))} 个人，你这一票只是记录。` }}
          </span>
        </div>
        <div class="ap-field">
          <label>备注（可留空）</label>
          <div class="control ap-tacontrol"><textarea v-model="note" rows="2" placeholder="例如：核对过灰度服务确已下线" /></div>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">取消</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting" @click="doApprove">确认批准</AButton>
        </template>
      </AppModal>

      <!-- ============ 驳回 ============ -->
      <AppModal
        v-if="modal === 'reject' && target"
        title="驳回这次变更"
        :subtitle="`${target.no} · 驳回会直接结束这张单`"
        :icon="CloseOutline"
        tone="danger"
        :busy="acting"

        @close="modal = null"
      >
        <div class="ap-m-main">{{ target.title }}</div>
        <p class="ap-m-ask">驳回时必须填写理由，便于申请人了解需修改的内容。</p>
        <div class="ap-field">
          <label>驳回理由</label>
          <div class="control ap-tacontrol"><textarea v-model="note" rows="3" placeholder="例如：这个域名还挂着测试站点，上周还有 200 多次解析请求。先确认测试环境迁走。" /></div>
        </div>
        <div v-if="rejectShort" class="ap-m-hint">{{ rejectShort }}</div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">取消</AButton>
          <AButton variant="danger" :loading="acting" :disabled="acting || note.trim().length < 8" @click="doReject">
            确认驳回
          </AButton>
        </template>
      </AppModal>

      <!-- ============ 提交申请 ============ -->
      <AppModal
        v-if="modal === 'submit'"
        title="提交变更申请"
        subtitle="填完就能看到需要几个人批、多久内有效"
        :icon="AddOutline"
        size="lg"
        :busy="acting"

        @close="modal = null"
      >
        <div class="ap-form" @input="touched = true" @change="touched = true">
          <div class="ap-frow">
            <div class="ap-field">
              <label>改什么</label>
              <div class="control"><input v-model="draft.title" placeholder="例如：清理 api 域名下 12 条停用的解析记录" /></div>
            </div>
          </div>

          <div class="ap-frow three">
            <div class="ap-field">
              <label>类型</label>
              <div class="control">
                <select v-model="draft.kind">
                  <option v-for="k in kindKeys" :key="k" :value="k">{{ KIND_META[k].label }}</option>
                </select>
              </div>
            </div>
            <div class="ap-field">
              <label>动作</label>
              <div class="control">
                <select v-model="draft.action">
                  <option v-for="k in actionKeys" :key="k" :value="k">{{ ACTION_META[k].label }}</option>
                </select>
              </div>
            </div>
            <div class="ap-field">
              <label>影响条数</label>
              <div class="control"><input v-model.number="draft.records" type="number" min="0" /></div>
            </div>
          </div>

          <div class="ap-frow">
            <div class="ap-field">
              <label>具体资源</label>
              <div class="control"><input v-model="draft.target" placeholder="例如：api.example.com 的 12 条 A 记录" /></div>
            </div>
          </div>

          <div class="ap-frow">
            <div class="ap-field">
              <label>为什么改</label>
              <div class="control ap-tacontrol"><textarea v-model="draft.reason" rows="3" placeholder="请填写变更原因，供事后追溯" /></div>
            </div>
          </div>

          <div class="ap-frow">
            <div class="ap-field">
              <label>执行参数（可选，JSON）</label>
              <div class="control ap-tacontrol"><textarea v-model="draft.payload" rows="2" placeholder='例如删除域名：{"ids":[12]}；当前仅支持自动执行「删除域名」，其他类型请到对应页面执行' /></div>
            </div>
          </div>

          <div class="ap-checks">
            <button class="ap-check" :class="{ on: draft.production }" @click="draft.production = !draft.production">
              <i v-if="draft.production"><CheckmarkOutline /></i>作用于生产环境
            </button>
            <button class="ap-check" :class="{ on: draft.paid }" @click="draft.paid = !draft.paid">
              <i v-if="draft.paid"><CheckmarkOutline /></i>影响对外服务
            </button>
            <button class="ap-check" :class="{ on: draft.sites > 0 }" @click="draft.sites = draft.sites ? 0 : 1">
              <i v-if="draft.sites"><CheckmarkOutline /></i>有站点依赖
            </button>
          </div>

          <div class="ap-preview" :class="preview.level">
            <div class="ap-preview-head">
              <span class="ap-risk" :class="preview.level"><i />{{ RISK_META[preview.level].label }}风险</span>
              <b>{{ preview.score }} 分</b>
              <span class="ap-preview-rule">{{ previewNote }}</span>
            </div>
            <div class="ap-preview-bar"><i :style="{ width: Math.min(100, (preview.score / 100) * 100) + '%' }" /></div>
          </div>

          <div v-for="i in issues" :key="i.field + i.text" class="ap-issue" :class="i.level">
            <WarningOutline />{{ i.text }}
          </div>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">取消</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting" @click="doSubmit">
            {{ preview.need.count ? '提交，等审批' : '提交并执行' }}
          </AButton>
        </template>
      </AppModal>

      <!-- ============ 执行 ============ -->
      <AppModal
        v-if="modal === 'execute' && target"
        title="执行这次变更"
        :subtitle="`${target.no} · 批准后 ${target.windowLeftSec !== undefined ? countdown(target.windowLeftSec) + '内有效' : ''}`"
        :icon="PlayOutline"
        size="md"
        :busy="acting"
        @close="modal = null"
      >
        <div class="ap-m-main">{{ target.title }}</div>
        <div class="ap-m-warn">
          <WarningOutline />
          <span>
            {{ target.change.kind === 'domain' && target.change.action === 'delete'
              ? '会以你的身份调用现有删除域名接口，权限与引用校验照常执行；审批单里的执行参数需要包含目标 id。'
              : '当前仅支持自动执行「删除域名」；其他类型将提示前往对应页面执行。' }}
          </span>
        </div>
        <div class="ap-field">
          <label>登录密码（执行前二次确认）</label>
          <div class="control"><input v-model="execPwd" type="password" autocomplete="current-password" placeholder="输入当前账号的登录密码" /></div>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">取消</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting || !execPwd" @click="doExecute">确认执行</AButton>
        </template>
      </AppModal>

      <!-- ============ 复核 ============ -->
      <AppModal
        v-if="modal === 'review' && target"
        title="复核紧急执行"
        subtitle="紧急通道允许先做后补，但必须有人回头看"
        :icon="WarningOutline"
        tone="warn"
        :busy="acting"

        @close="modal = null"
      >
        <div class="ap-m-main">{{ target.title }}</div>
        <div class="ap-m-warn">
          <WarningOutline />
          <span>{{ target.execution?.note }}　当时写的理由：{{ target.reason }}</span>
        </div>
        <p class="ap-m-ask">复核要回答一个问题：换一次，还会这么处理吗。如果不会，说明流程要改，不是人做错了。</p>
        <div class="ap-field">
          <label>复核意见（可留空）</label>
          <div class="control ap-tacontrol"><textarea v-model="note" rows="2" placeholder="例如：处理正确，但监控告警晚了 4 分钟，需要调整阈值" /></div>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">稍后</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting" @click="doReview">确认已复核</AButton>
        </template>
      </AppModal>

    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronForwardOutline,
  CloseOutline,
  HourglassOutline,
  InformationCircleOutline,
  LockClosedOutline,
  PeopleOutline,
  PlayOutline,
  RefreshOutline,
  ShieldCheckmarkOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import { vSheet } from '../sheet';
import {
  ACTION_META,
  blockOf,
  blockSay,
  canAct,
  countdown,
  KIND_META,
  matchRule,
  needOf,
  progressText,
  RISK_META,
  scoreOf,
  shortOf,
  STATE_META,
  validateDraft,
  type Approval,
  type ApprovalChange,
  type ApprovalRule,
  type ChangeAction,
  type ChangeKind,
  type DiffRow,
  type Me,
  type RiskLevel,
} from '../approvals';

/** 风险等级 → 抽屉头部的强调色（AuroraDrawer 只认这五种语义色） */
function riskTone(level: RiskLevel): 'ok' | 'info' | 'warn' | 'danger' {
  if (level === 'critical') return 'danger';
  if (level === 'high') return 'warn';
  if (level === 'medium') return 'info';
  return 'ok';
}

const router = useRouter();

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const acting = ref(false);
const withdrawBusy = ref<number | null>(null);
const ruleBusy = ref<number | null>(null);
const approvals = ref<Approval[]>([]);
const rules = ref<ApprovalRule[]>([]);
const decisions = ref<any[]>([]);
const selfList = ref<any[]>([]);
const stats = ref<any>({});
const me = ref<Me>({ name: 'ops', role: '运维' });
const tab = ref<'mine' | 'asking' | 'all'>('mine');

const detail = ref<Approval | null>(null);
const modal = ref<'approve' | 'reject' | 'submit' | 'review' | 'execute' | null>(null);
const execPwd = ref('');
const target = ref<Approval | null>(null);
const note = ref('');
const touched = ref(false);
/** 刚批过的单号：批完就从「等我的」消失，但得给一句交代 */
const recentApproved = ref<string[]>([]);

/* ---------------- 倒计时 ---------------- */
const tick = ref(0);
/** 只记首次加载的时刻：之后刷新不能让倒计时往回跳 */
let t0 = 0;
let timer: any = null;

function liveSec(a: Approval): number {
  void tick.value;
  return Math.max(0, a.expireInSec - Math.floor((Date.now() - t0) / 1000));
}

function winLeft(a: Approval): number {
  void tick.value;
  if (a.windowLeftSec === undefined) return 0;
  return Math.max(0, a.windowLeftSec - Math.floor((Date.now() - t0) / 1000));
}

/** 让判定函数拿到「实时」的有效期 */
function liveA(a: Approval): Approval {
  return { ...a, expireInSec: liveSec(a), windowLeftSec: a.windowLeftSec === undefined ? undefined : winLeft(a) };
}

type Urg = 'now' | 'soon' | 'calm' | 'dead';
function urg(sec: number): Urg {
  if (sec <= 0) return 'dead';
  if (sec <= 7200) return 'now';
  if (sec <= 43200) return 'soon';
  return 'calm';
}

function clockMain(sec: number): string {
  if (sec <= 0) return '0';
  if (sec >= 172800) return String(Math.floor(sec / 86400));
  if (sec >= 3600) return String(Math.floor(sec / 3600));
  return String(Math.max(1, Math.floor(sec / 60)));
}

function clockUnit(sec: number): string {
  if (sec <= 0) return '已失效';
  if (sec >= 172800) return '天';
  if (sec >= 3600) return '小时';
  return '分';
}

/* ---------------- 列表 ---------------- */
const openAll = computed(() =>
  approvals.value.filter((a) => a.state === 'pending' || a.state === 'approved' || a.state === 'executing'),
);

const waitingMine = computed(() =>
  openAll.value
    .filter((a) => canAct(liveA(a), me.value) || (a.urgent && a.review && !a.review.done))
    .sort((a, b) => liveSec(a) - liveSec(b)),
);

const mineOpen = computed(() =>
  openAll.value.filter((a) => a.requester.name === me.value.name).sort((a, b) => liveSec(a) - liveSec(b)),
);

const filtered = computed(() => {
  if (tab.value === 'asking') return mineOpen.value;
  if (tab.value === 'all') return [...openAll.value].sort((a, b) => liveSec(a) - liveSec(b));
  return waitingMine.value;
});

const history = computed(() =>
  approvals.value
    .filter((a) => ['done', 'rejected', 'expired', 'withdrawn', 'invalidated'].includes(a.state))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
);

const passed = computed(() => stats.value.passed7d ?? 0);
const avgWait = computed(() => stats.value.avgWaitMin ?? 0);
const selfServed = computed(() => stats.value.selfServed30d ?? 0);
const minLeft = computed(() => (waitingMine.value.length ? Math.min(...waitingMine.value.map(liveSec)) : 0));

const urgentOpen = computed(() => approvals.value.find((a) => a.urgent && a.review && !a.review.done) || null);

const queueHint = computed(() => {
  if (tab.value === 'mine') return '按「还剩多久失效」排，不按提交时间';
  if (tab.value === 'asking') return '还在流程里的申请，可以撤回';
  return '待批与已批待执行';
});

const emptyTitle = computed(() => {
  if (tab.value === 'mine') return '没有需要你处理的变更';
  if (tab.value === 'asking') return '你没有进行中的申请';
  return '当前没有待审批的申请';
});

const emptySub = computed(() => {
  if (tab.value === 'mine') return '有人提交高风险变更时会出现在这里，同时发通知给你。';
  if (tab.value === 'asking') return '低风险变更不需要申请，直接执行并留痕。';
  return '所有待批和待执行的变更都已经处理完。';
});

const brief = computed(() => {
  const n = waitingMine.value.length;
  const u = urgentOpen.value;
  // 待批单在阻塞别人，优先级高于事后复核——除非复核两小时内到期
  if (u && (!n || liveSec(u) <= 7200)) {
    return {
      tone: 'warn',
      title: `有一次紧急执行还没复核，${countdown(liveSec(u))}后到期`,
      sub: `${u.requester.name} 在 ${u.execution?.at} 未走审批直接回滚了回源。复核不是追责，是确认「换一次还会这么做」。`,
    };
  }
  if (!n) {
    return {
      tone: 'calm',
      title: '现在没有等你批的变更',
      sub: openAll.value.length
        ? `另有 ${openAll.value.length} 项申请正在审批流程中，无需您处理。`
        : '所有变更都处理完了。低风险改动会直接执行，但每一笔都在审计里。',
    };
  }
  const first = waitingMine.value[0];
  return {
    tone: minLeft.value <= 7200 ? 'danger' : 'warn',
    title: `${n} 张单等你批，最近的一张 ${countdown(minLeft.value)}后失效`,
    sub: `「${first.title}」· ${first.requester.name} 发起 · ${RISK_META[first.risk.level].label}风险 ${first.risk.score} 分。失效不是自动通过，是重新申请。`,
  };
});

function initialOf(name: string): string {
  if (!name) return '—';
  return /[\u4e00-\u9fa5]/.test(name) ? name.slice(-1) : name.slice(0, 1).toUpperCase();
}

function histSay(a: Approval): string {
  if (a.stateNote) return a.stateNote;
  if (a.execution?.note) return a.execution.note;
  const withNote = a.approvers.find((x) => !!x.note);
  return withNote?.note || '';
}

function dtext(d: DiffRow): string {
  if (d.tone === 'add') return `+ ${d.after}`;
  if (d.tone === 'del') return `- ${d.before}`;
  if (d.tone === 'mod') return `${d.before} → ${d.after}`;
  return d.before;
}

function costText(min: number): string {
  if (!min) return '—';
  if (min < 60) return `${min} 分`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${m}m` : `${h}h`;
}

/* ---------------- 加载 ---------------- */
async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/approvals/overview', undefined, { cache: false, force });
    const d = res?.data ?? res;
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    approvals.value = d?.approvals || [];
    rules.value = d?.rules || [];
    decisions.value = d?.decisions || [];
    selfList.value = d?.selfList || [];
    stats.value = d?.stats || {};
    if (d?.me) me.value = d.me;
    if (!t0) t0 = Date.now();
    loadedOnce.value = true;
    loadError.value = false;
    if (detail.value) {
      const fresh = approvals.value.find((x) => x.id === detail.value!.id);
      detail.value = fresh || null;
    }
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error('刷新失败，当前显示的是上一次的审批队列');
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

/* ---------------- 批准 / 驳回 ---------------- */
function askApprove(a: Approval) {
  target.value = a;
  note.value = '';
  modal.value = 'approve';
}

function askReject(a: Approval) {
  target.value = a;
  note.value = '';
  modal.value = 'reject';
}

const rejectShort = computed(() => {
  const n = note.value.trim().length;
  if (!n) return '至少写 8 个字';
  if (n < 8) return `还差 ${8 - n} 个字`;
  return '';
});

async function doApprove() {
  if (!target.value || acting.value) return;
  const t = target.value;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/approvals/decision', { id: t.id, decision: 'approve', note: note.value });
    if (res?.code !== 0) throw new Error(res?.msg || '提交失败');
    const d = res?.data ?? res;
    recentApproved.value = [...new Set([...recentApproved.value, t.no])];
    modal.value = null;
    await load(true);
    appToast.ok(d?.state === 'approved' ? `已通过「${t.title}」，进入执行窗口` : `已批准「${t.title}」，还差其他人`);
  } catch (e: any) {
    appToast.error(`批准「${t.title}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

async function doReject() {
  if (!target.value || acting.value) return;
  const t = target.value;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/approvals/decision', { id: t.id, decision: 'reject', note: note.value });
    if (res?.code !== 0) throw new Error(res?.msg || '提交失败');
    modal.value = null;
    await load(true);
    appToast.ok(`已驳回「${t.title}」，申请人会收到理由`);
  } catch (e: any) {
    appToast.error(`驳回「${t.title}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

function execute(a: Approval) {
  target.value = a;
  execPwd.value = '';
  modal.value = 'execute';
}

async function doExecute() {
  if (!target.value || acting.value) return;
  if (!execPwd.value) {
    appToast.warn('需要输入登录密码才能确认执行');
    return;
  }
  const t = target.value;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/approvals/execute', { id: t.id, password: execPwd.value });
    if (res?.code !== 0) throw new Error(res?.msg || '执行失败');
    modal.value = null;
    execPwd.value = '';
    await load(true);
    appToast.ok(`已执行「${t.title}」`);
  } catch (e: any) {
    appToast.error(`执行「${t.title}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

async function withdraw(a: Approval) {
  if (withdrawBusy.value !== null) return;
  withdrawBusy.value = a.id;
  try {
    const res = await api<any>('POST', '/approvals/withdraw', { id: a.id });
    if (res?.code !== 0) throw new Error(res?.msg || '撤回失败');
    await load(true);
    appToast.ok(`已撤回申请「${a.no}」`);
  } catch (e: any) {
    appToast.error(`撤回「${a.no}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    withdrawBusy.value = null;
  }
}

function askReview(a: Approval) {
  target.value = a;
  note.value = '';
  modal.value = 'review';
}

async function doReview() {
  if (!target.value || acting.value) return;
  const t = target.value;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/approvals/review', { id: t.id, note: note.value });
    if (res?.code !== 0) throw new Error(res?.msg || '提交失败');
    modal.value = null;
    await load(true);
    appToast.ok(`已标记「${t.no}」复核完成`);
  } catch (e: any) {
    appToast.error(`标记「${t.no}」复核失败：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

async function toggleRule(r: ApprovalRule) {
  if (ruleBusy.value !== null) return;
  const next = !r.enabled;
  ruleBusy.value = r.id;
  try {
    const res = await api<any>('POST', '/approvals/rule', { id: r.id, enabled: next });
    if (res?.code !== 0) throw new Error(res?.msg || '操作失败');
    r.enabled = next;
    if (next) appToast.ok(`审批规则「${r.name}」已启用`);
    else appToast.warn(`审批规则「${r.name}」已停用，此类变更将不再拦截`);
  } catch (e: any) {
    appToast.error(`${next ? '启用' : '停用'}审批规则「${r.name}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    ruleBusy.value = null;
  }
}

/* ---------------- 提交申请 ---------------- */
const kindKeys: ChangeKind[] = ['dns', 'domain', 'cert', 'backup', 'task', 'site', 'directory'];
const actionKeys: ChangeAction[] = ['update', 'delete', 'disable', 'switch', 'create'];

const draft = reactive({
  title: '',
  reason: '',
  kind: 'dns' as ChangeKind,
  action: 'delete' as ChangeAction,
  target: '',
  records: 1,
  sites: 0,
  production: true,
  paid: false,
  payload: '',
});

function openSubmit() {
  Object.assign(draft, {
    title: '',
    reason: '',
    kind: 'dns',
    action: 'delete',
    target: '',
    records: 1,
    sites: 0,
    production: true,
    paid: false,
    payload: '',
  });
  touched.value = false;
  modal.value = 'submit';
}

const previewChange = computed<ApprovalChange>(() => ({
  kind: draft.kind,
  action: draft.action,
  label: ACTION_META[draft.action].label + KIND_META[draft.kind].label,
  target: draft.target,
  diff: [],
  scope: {
    records: draft.kind === 'dns' ? Number(draft.records) || 0 : 0,
    domains: draft.kind === 'domain' ? Number(draft.records) || 0 : 0,
    nodes: draft.kind === 'cert' ? Number(draft.records) || 0 : 0,
    sites: Number(draft.sites) || 0,
    production: draft.production,
    paid: draft.paid,
  },
}));

const preview = computed(() => {
  const change = previewChange.value;
  const risk = scoreOf(change);
  // 命中规则优先于按等级推导：删除类一律双人，不因为只删一条就放行
  const rule = matchRule(change, risk.score, rules.value);
  const need = rule
    ? { count: rule.need, roles: rule.roles, excludeRequester: rule.excludeRequester }
    : needOf(risk.level);
  return { level: risk.level as RiskLevel, score: risk.score, need, rule };
});

const previewNote = computed(() => {
  const p = preview.value;
  if (!p.need.count) return `命中「${p.rule?.name || '低风险自助'}」，提交后可立即执行`;
  return `命中「${p.rule?.name || '默认规则'}」→ ${p.need.count} 人（${p.need.roles.join(' / ')}），${p.rule?.ttlHours || 48} 小时内有效`;
});

const issues = computed(() => (touched.value ? validateDraft({
  title: draft.title,
  reason: draft.reason,
  kind: draft.kind,
  action: draft.action,
  target: draft.target,
  records: Number(draft.records) || 0,
  domains: draft.kind === 'domain' ? Number(draft.records) || 0 : 0,
  nodes: draft.kind === 'cert' ? Number(draft.records) || 0 : 0,
  production: draft.production,
  paid: draft.paid,
}) : []));

async function doSubmit() {
  if (acting.value) return;
  touched.value = true;
  if (issues.value.some((i) => i.level === 'error')) {
    appToast.warn('先把标红的地方补上，再提交申请');
    return;
  }
  const title = draft.title.trim() || '未命名变更';
  acting.value = true;
  try {
    const res = await api<any>('POST', '/approvals/submit', {
      draft: {
        ...draft,
        records: Number(draft.records) || 0,
        sites: Number(draft.sites) || 0,
        baseScore: scoreOf(previewChange.value).factors[0]?.points || 20,
        payload: draft.payload.trim() ? draft.payload.trim() : undefined,
      },
    });
    if (res?.code !== 0) throw new Error(res?.msg || '提交失败');
    const d = res?.data ?? res;
    modal.value = null;
    tab.value = 'asking';
    await load(true);
    appToast.ok(
      d?.state === 'approved'
        ? `「${title}」属低风险，已进入执行窗口`
        : `已提交「${title}」，编号 ${d?.no || '—'}`,
    );
  } catch (e: any) {
    appToast.error(`提交「${title}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

/* ---------------- 其他 ---------------- */
function openDetail(a: Approval) {
  detail.value = a;
}

function go(path: string) {
  detail.value = null;
  router.push(path);
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (modal.value) {
    modal.value = null;
    return;
  }
  if (detail.value) detail.value = null;
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  load();
  timer = setInterval(() => {
    tick.value += 1;
  }, 1000);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  clearInterval(timer);
});
</script>

<style scoped>
.ap-page { padding-bottom: 40px; }

/* ---------------- 结论 ---------------- */
.ap-brief {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 16px; margin-bottom: 16px;
  border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--surface); box-shadow: var(--shadow-sm);
}
.ap-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 28%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--warn) 8%, var(--surface)), var(--surface) 64%);
}
.ap-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--danger) 10%, var(--surface)), var(--surface) 64%);
}
.ap-brief-ico {
  width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, currentColor 12%, transparent);
  color: var(--accent);
}
.ap-brief.warn .ap-brief-ico { color: var(--warn); }
.ap-brief.danger .ap-brief-ico { color: var(--danger); }
.ap-brief-ico svg { width: 16px; height: 16px; }
.ap-brief-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ap-brief-t b { font-size: 13px; font-weight: 500; }
.ap-brief-t span { font-size: 11.5px; color: var(--text-3); line-height: 1.55; }
.ap-brief-go { flex: 0 0 auto; }

.kpi .v em { font-style: normal; font-size: 12px; color: var(--text-3); margin-left: 3px; }
.kpi .l .short { display: none; }

/* ---------------- 两栏 ---------------- */
.ap-split { display: grid; grid-template-columns: 1.62fr 1fr; gap: 12px; align-items: start; }
.ap-main, .ap-side { min-width: 0; display: flex; flex-direction: column; gap: 12px; }

.ap-card {
  border: 1px solid var(--line); border-radius: var(--r-lg);
  background: var(--surface); box-shadow: var(--shadow-sm);
  overflow: hidden;
}
.ap-sec-head {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 14px 16px 10px;
}
.ap-sec-head h3 { margin: 0; font-size: 12.5px; font-weight: 500; }
.ap-sec-sub { font-size: 10px; color: var(--text-4); flex: 1; min-width: 0; }
.ap-seg { flex: 0 0 auto; }
.ap-seg em {
  font-style: normal; font-size: 9.5px; margin-left: 4px;
  color: var(--text-4); font-family: var(--font-mono);
}
.ap-seg button.on em { color: var(--accent); }

/* ---------------- 队列卡片 ---------------- */
.ap-list { display: flex; flex-direction: column; gap: 10px; padding: 0 12px 14px; }

.ap-item {
  position: relative; overflow: hidden;
  padding: 12px 14px 11px;
  border: 1px solid var(--line); border-radius: 13px;
  background: var(--surface-2);
  transition: border-color var(--dur-2) var(--ease), background var(--dur-2);
}
.ap-item::before {
  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 2px;
  background: var(--text-4);
}
.ap-item.low { border-color: color-mix(in srgb, var(--text-4) 26%, var(--line)); }
.ap-item.medium { border-color: color-mix(in srgb, var(--info) 26%, var(--line)); }
.ap-item.medium::before { background: var(--info); }
.ap-item.high { border-color: color-mix(in srgb, var(--warn) 30%, var(--line)); }
.ap-item.high::before { background: var(--warn); }
.ap-item.critical {
  border-color: color-mix(in srgb, var(--danger) 32%, var(--line));
  background: color-mix(in srgb, var(--danger) 4%, var(--surface-2));
}
.ap-item.critical::before { background: var(--danger); }
.ap-item.urgent { box-shadow: 0 0 0 1px color-mix(in srgb, var(--warn) 26%, transparent); }

.ap-item-top { display: flex; align-items: center; gap: 8px; min-width: 0; }

.ap-risk {
  display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto;
  height: 19px; padding: 0 6px; border-radius: 5px;
  font-size: 9.5px; border: 1px solid var(--line-2); color: var(--text-3);
  background: transparent; white-space: nowrap;
}
.ap-risk i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; }
.ap-risk em { font-style: normal; font-family: var(--font-mono); opacity: .72; margin-left: 1px; }
.ap-risk.low { color: var(--text-3); }
.ap-risk.medium { color: var(--info); border-color: color-mix(in srgb, var(--info) 32%, transparent); background: color-mix(in srgb, var(--info) 8%, transparent); }
.ap-risk.high { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 32%, transparent); background: color-mix(in srgb, var(--warn) 8%, transparent); }
.ap-risk.critical { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 34%, transparent); background: color-mix(in srgb, var(--danger) 9%, transparent); }

.ap-no { font-size: 9.5px; color: var(--text-4); letter-spacing: .02em; flex: 0 0 auto; }
.ap-who {
  flex: 1; min-width: 0; font-size: 10px; color: var(--text-4);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

.ap-clock {
  flex: 0 0 auto; width: 54px; height: 38px; border-radius: 8px;
  border: 1px solid var(--line-2); background: var(--surface);
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  line-height: 1.05;
}
.ap-clock b { font-family: var(--font-mono); font-size: 15px; font-weight: 500; color: var(--text-2); }
.ap-clock span { font-size: 8.5px; color: var(--text-4); margin-top: 1px; }
.ap-clock.now { border-color: color-mix(in srgb, var(--danger) 40%, transparent); background: color-mix(in srgb, var(--danger) 8%, var(--surface)); }
.ap-clock.now b { color: var(--danger); }
.ap-clock.now span { color: color-mix(in srgb, var(--danger) 72%, var(--text-4)); }
.ap-clock.soon { border-color: color-mix(in srgb, var(--warn) 34%, transparent); background: color-mix(in srgb, var(--warn) 6%, var(--surface)); }
.ap-clock.soon b { color: var(--warn); }
.ap-clock.dead { opacity: .6; }

.ap-item h4 {
  margin: 9px 0 0; font-family: var(--font-display); font-size: 14px; font-weight: 600;
  letter-spacing: -.01em; line-height: 1.4; cursor: pointer;
}
.ap-item h4:hover { color: var(--accent); }

.ap-chg { display: flex; align-items: center; gap: 6px; margin-top: 5px; min-width: 0; }
.ap-kind {
  flex: 0 0 auto; font-size: 9px; padding: 1px 5px; border-radius: 6px;
  color: var(--text-3); border: 1px solid var(--line); background: var(--surface);
}
.ap-target {
  font-size: 10.5px; color: var(--text-3); min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

.ap-reason {
  margin: 6px 0 0; font-size: 10.5px; color: var(--text-4); line-height: 1.6;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}

/* diff */
.ap-diff {
  margin-top: 8px; padding: 7px 9px; border-radius: var(--r-md);
  border: 1px solid var(--line); background: var(--surface);
  display: flex; flex-direction: column; gap: 3px; cursor: pointer;
}
.ap-diff.full { cursor: default; margin-top: 0; padding: 9px 11px; }
.ap-payload {
  display: flex; align-items: flex-start; gap: 8px;
  margin-top: 9px; padding: 8px 10px;
  border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--surface-2);
  font-size: 10px; color: var(--text-3);
}
.ap-payload > span { flex: none; }
.ap-payload > code {
  min-width: 0; overflow-wrap: anywhere;
  font-family: var(--font-mono); color: var(--text-2);
}
.ap-dline {
  display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 8px;
  font-family: var(--font-mono); font-size: 10px; line-height: 1.5;
  padding: 1px 0;
}
.ap-dlabel {
  color: var(--text-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: var(--font-ui); font-size: 9.5px;
}
.ap-dtext { min-width: 0; word-break: break-all; }
.ap-item .ap-dtext {
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; word-break: normal;
}
.ap-dline.del .ap-dtext { color: var(--danger); }
.ap-dline.add .ap-dtext { color: var(--ok); }
.ap-dline.mod .ap-dtext { color: var(--text-2); }
.ap-dline.same .ap-dtext { color: var(--text-3); }
.ap-dmore {
  margin-top: 3px; font-size: 9.5px; color: var(--text-4);
  font-family: var(--font-ui); padding-top: 4px; border-top: 1px solid var(--line);
}

/* foot */
.ap-item-foot { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.ap-prog { display: flex; align-items: center; gap: 7px; flex: 1; min-width: 0; }
.ap-avs { display: flex; align-items: center; }
.ap-av {
  width: 20px; height: 20px; border-radius: 50%; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  font-size: 9px; color: var(--text-3);
  background: var(--surface-3); border: 1px solid var(--line-2);
  margin-left: -5px;
}
.ap-av:first-child { margin-left: 0; }
.ap-av.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 42%, transparent); background: color-mix(in srgb, var(--ok) 12%, var(--surface)); }
.ap-av.no { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 42%, transparent); background: color-mix(in srgb, var(--danger) 12%, var(--surface)); }
.ap-av.wait { color: var(--text-4); border-style: dashed; }
.ap-av.none { color: var(--text-4); }
.ap-progtxt { font-size: 10px; color: var(--text-3); white-space: nowrap; }

.ap-acts { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.ap-acts .btn { height: 28px; }
.ap-win {
  font-size: 9.5px; color: var(--ok); font-family: var(--font-mono);
  border: 1px solid color-mix(in srgb, var(--ok) 30%, transparent);
  background: color-mix(in srgb, var(--ok) 8%, transparent);
  border-radius: 5px; padding: 2px 6px; white-space: nowrap;
}
.ap-win.hot { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 32%, transparent); background: color-mix(in srgb, var(--warn) 8%, transparent); }
.ap-blocked { font-size: 10px; color: var(--text-4); white-space: nowrap; }

/* 刚批过 */
.ap-recent {
  display: flex; align-items: center; gap: 7px;
  margin: 0 12px 12px; padding: 9px 11px;
  border: 1px dashed var(--line-2); border-radius: 9px;
  font-size: 10.5px; color: var(--text-3);
}
.ap-recent svg { width: 13px; height: 13px; color: var(--ok); flex: 0 0 auto; }
.ap-recent span { flex: 1; min-width: 0; }
.ap-recent .linkbtn {
  flex: 0 0 auto; font-size: 10.5px; margin-left: 6px; padding-left: 10px;
  border-left: 1px solid var(--line);
}

/* 空 */
.ap-empty {
  display: flex; flex-direction: column; align-items: center; gap: 5px;
  padding: 40px 20px 46px; text-align: center;
}
.ap-empty svg { width: 24px; height: 24px; color: var(--ok); opacity: .8; }
.ap-empty b { font-size: 12.5px; font-weight: 500; }
.ap-empty span { font-size: 10.5px; color: var(--text-4); max-width: 300px; line-height: 1.65; }

/* ---------------- 紧急复核 ---------------- */
.ap-review {
  padding: 13px 15px 14px;
  border-color: color-mix(in srgb, var(--warn) 34%, var(--line));
  background: linear-gradient(110deg, color-mix(in srgb, var(--warn) 9%, var(--surface)), var(--surface) 70%);
}
.ap-review-head { display: flex; align-items: center; gap: 8px; }
.ap-review-tag {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 9.5px; color: var(--warn);
  border: 1px solid color-mix(in srgb, var(--warn) 32%, transparent);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  border-radius: 5px; padding: 2px 6px;
}
.ap-review-tag svg { width: 11px; height: 11px; }
.ap-review-left { margin-left: auto; font-size: 9.5px; color: var(--text-4); font-family: var(--font-mono); }
.ap-review > b { display: block; margin-top: 8px; font-size: 12.5px; font-weight: 500; line-height: 1.5; }
.ap-review p { margin: 4px 0 0; font-size: 10.5px; color: var(--text-3); line-height: 1.6; }
.ap-review-who { margin-top: 6px; font-size: 9.5px; color: var(--text-4); font-family: var(--font-mono); }
.ap-review .btn { margin-top: 10px; }

/* ---------------- 规则 ---------------- */
.ap-rule-list { display: flex; flex-direction: column; padding: 0 8px 10px; }
.ap-rule {
  display: flex; align-items: flex-start; gap: 9px;
  padding: 9px 8px; border-radius: 9px;
  transition: background var(--dur-1);
}
.ap-rule:hover { background: var(--surface-2); }
.ap-rule.off { opacity: .5; }
.ap-sw {
  flex: 0 0 auto; width: 26px; height: 15px; border-radius: 8px; padding: 2px;
  border: 1px solid var(--line-2); background: var(--surface-3);
  display: flex; align-items: center; cursor: pointer; margin-top: 2px;
  transition: background var(--dur-2), border-color var(--dur-2);
}
.ap-sw i {
  width: 9px; height: 9px; border-radius: 50%; background: var(--text-4);
  transition: transform var(--dur-2) var(--ease), background var(--dur-2);
}
.ap-sw.on { background: color-mix(in srgb, var(--accent) 22%, transparent); border-color: color-mix(in srgb, var(--accent) 40%, transparent); }
.ap-sw.on i { transform: translateX(11px); background: var(--accent); }
.ap-rule-main { flex: 1; min-width: 0; }
.ap-rule-main b { display: block; font-size: 11.5px; font-weight: 500; }
.ap-rule-main > span {
  display: block; margin-top: 2px; font-size: 10px; color: var(--text-4); line-height: 1.55;
}
.ap-rule-meta { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.ap-rule-meta em { font-style: normal; font-size: 9px; color: var(--text-3); }
.ap-rule-meta em.dot { color: var(--text-4); }
.ap-rule-hit {
  flex: 0 0 auto; text-align: right; font-family: var(--font-mono);
  font-size: 11px; color: var(--text-2); padding-top: 2px;
}
.ap-rule-hit i { display: block; font-style: normal; font-size: 8px; color: var(--text-4); }

/* ---------------- 决策 ---------------- */
.ap-dec-list { display: flex; flex-direction: column; padding: 0 8px 10px; }
.ap-dec { display: flex; align-items: flex-start; gap: 8px; padding: 7px 8px; border-radius: 8px; }
.ap-dec:hover { background: var(--surface-2); }
.ap-dec-act {
  flex: 0 0 auto; font-size: 9px; padding: 1px 5px; border-radius: 4px;
  border: 1px solid var(--line-2); color: var(--text-3); line-height: 14px;
}
.ap-dec-act.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 30%, transparent); }
.ap-dec-act.no { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 30%, transparent); }
.ap-dec-act.urgent { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); }
.ap-dec-main { flex: 1; min-width: 0; }
.ap-dec-main b { display: block; font-size: 10.5px; font-weight: 500; }
.ap-dec-main span {
  display: block; margin-top: 1px; font-size: 9.5px; color: var(--text-4);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ap-dec-cost { flex: 0 0 auto; font-size: 9px; color: var(--text-4); font-family: var(--font-mono); padding-top: 2px; }

/* ---------------- 历史 ---------------- */
.ap-history { margin-top: 24px; }
.ap-history .ap-sec-head { padding: 0 2px 9px; }
.ap-hist-list {
  border: 1px solid var(--line); border-radius: var(--r-md);
  overflow: hidden; background: var(--surface);
}
.ap-hist {
  display: flex; align-items: center; gap: 10px; width: 100%;
  padding: 9px 14px; border: 0; border-bottom: 1px solid var(--line);
  background: transparent; color: var(--text-2); font-family: inherit;
  font-size: 11px; text-align: left; cursor: pointer;
}
.ap-hist:last-child { border-bottom: 0; }
.ap-hist:hover { background: var(--surface-2); }
.ap-hist-state {
  flex: 0 0 auto; font-size: 9px; padding: 1px 5px; border-radius: 4px;
  border: 1px solid var(--line-2); color: var(--text-3); min-width: 52px; text-align: center;
}
.ap-hist-state.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 28%, transparent); }
.ap-hist-state.no { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 28%, transparent); }
.ap-hist-state.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 28%, transparent); }
.ap-hist-state.dead { color: var(--text-4); border-style: dashed; }
.ap-hist-no { flex: 0 0 auto; font-size: 9.5px; color: var(--text-4); }
.ap-hist-title { flex: 0 1 auto; font-size: 11.5px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ap-hist-say {
  flex: 1 1 40%; min-width: 0; font-size: 10px; color: var(--text-4);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ap-hist svg { width: 12px; height: 12px; color: var(--text-4); flex: 0 0 auto; }

.ap-tip {
  display: flex; gap: 8px; margin-top: 20px; padding: 11px 14px;
  border: 1px dashed var(--line-2); border-radius: var(--r-md);
  font-size: 11px; color: var(--text-3); line-height: 1.65;
}
.ap-tip svg { width: 14px; height: 14px; flex: 0 0 auto; margin-top: 1px; color: var(--text-4); }

/* ---------------- 抽屉 ---------------- */
/* 头部（图标/标题/关闭/语义色微光）已交给 AuroraDrawer，这里只留审批页自己的内容块 */


.ap-note {
  display: flex; flex-direction: column; gap: 3px;
  padding: 10px 12px; margin-bottom: 18px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--surface-2);
}
.ap-note b { font-size: 12px; font-weight: 500; line-height: 1.55; }
.ap-note span { font-size: 10.5px; color: var(--text-3); line-height: 1.6; }
.ap-note.medium { border-color: color-mix(in srgb, var(--info) 24%, transparent); background: color-mix(in srgb, var(--info) 5%, var(--surface-2)); }
.ap-note.high { border-color: color-mix(in srgb, var(--warn) 26%, transparent); background: color-mix(in srgb, var(--warn) 5%, var(--surface-2)); }
.ap-note.critical { border-color: color-mix(in srgb, var(--danger) 28%, transparent); background: color-mix(in srgb, var(--danger) 6%, var(--surface-2)); }

.ap-block { margin-bottom: 18px; }
.ap-block h4 {
  margin: 0 0 8px; font-size: 10.5px; font-weight: 500; color: var(--text-3);
  display: flex; align-items: center; gap: 6px;
}
.ap-block h4 em { font-style: normal; font-size: 9.5px; color: var(--text-4); }

.ap-factors { display: flex; flex-direction: column; gap: 5px; }
.ap-factor {
  display: grid; grid-template-columns: 108px minmax(0, 1fr) 34px;
  gap: 8px; align-items: center; padding: 5px 0;
}
.ap-factor-l { font-size: 10.5px; color: var(--text-2); }
.ap-factor-bar { height: 5px; border-radius: 3px; background: var(--surface-3); overflow: hidden; }
.ap-factor-bar i { display: block; height: 100%; background: color-mix(in srgb, var(--warn) 62%, transparent); border-radius: 3px; }
.ap-factor b { font-size: 10px; font-weight: 500; color: var(--text-2); font-family: var(--font-mono); text-align: right; }
.ap-factor em { grid-column: 2 / -1; font-style: normal; font-size: 9.5px; color: var(--text-4); margin-top: -1px; }

.ap-hint { margin: 8px 0 0; font-size: 9.5px; color: var(--text-4); line-height: 1.6; }

/* 审批链 */
.ap-chain { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; }
.ap-node {
  position: relative; flex: 0 0 auto; min-width: 108px; max-width: 150px;
  display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
  padding: 9px 10px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--surface-2);
}
.ap-node.req { border-style: dashed; }
.ap-node.ok { border-color: color-mix(in srgb, var(--ok) 26%, var(--line)); background: color-mix(in srgb, var(--ok) 4%, var(--surface-2)); }
.ap-node.no { border-color: color-mix(in srgb, var(--danger) 26%, var(--line)); background: color-mix(in srgb, var(--danger) 4%, var(--surface-2)); }
.ap-node b { font-size: 11px; font-weight: 500; margin-top: 3px; }
.ap-node em { font-style: normal; font-size: 9px; color: var(--text-4); }
.ap-node-at { font-size: 8.5px; color: var(--text-4); font-family: var(--font-mono); }
.ap-node-note {
  margin-top: 4px; font-size: 9px; color: var(--text-3); line-height: 1.5;
  padding-left: 6px; border-left: 1px solid var(--line-2);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.ap-av.lg {
  width: 28px; height: 28px; font-size: 11px; margin-left: 0;
}

.ap-kv {
  display: grid; grid-template-columns: 1fr 1fr; gap: 1px;
  background: var(--line); border: 1px solid var(--line); border-radius: 10px; overflow: hidden;
}
.ap-kv > div { background: var(--surface); padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
.ap-kv span { font-size: 9.5px; color: var(--text-4); }
.ap-kv b { font-size: 11px; font-weight: 500; }

.ap-snap {
  display: flex; gap: 7px; align-items: flex-start; margin-top: 8px;
  padding: 8px 10px; border-radius: 8px; font-size: 10px; line-height: 1.55;
  color: var(--ok); border: 1px solid color-mix(in srgb, var(--ok) 24%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, var(--surface-2));
}
.ap-snap.bad { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 26%, transparent); background: color-mix(in srgb, var(--danger) 5%, var(--surface-2)); }
.ap-snap svg { width: 13px; height: 13px; flex: 0 0 auto; margin-top: 1px; }

.ap-scope { display: flex; gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.ap-scope > div { flex: 1 1 0; min-width: 0; background: var(--surface); padding: 9px 10px; display: flex; flex-direction: column; gap: 1px; }
.ap-scope b { font-family: var(--font-display); font-size: 15px; font-weight: 600; }
.ap-scope span { font-size: 9px; color: var(--text-4); }

.ap-related { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.ap-rel {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 4px 8px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface-2);
  color: var(--text-3); font-size: 10px; font-family: inherit;
}
.ap-rel:hover { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 30%, transparent); }
.ap-rel svg { width: 10px; height: 10px; }

.ap-why { margin: 0; font-size: 11.5px; color: var(--text-2); line-height: 1.75; white-space: pre-wrap; }

.ap-exec {
  display: flex; flex-direction: column; gap: 3px;
  padding: 9px 11px; border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--ok) 24%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, var(--surface-2));
}
.ap-exec.failed { border-color: color-mix(in srgb, var(--danger) 26%, transparent); background: color-mix(in srgb, var(--danger) 5%, var(--surface-2)); }
.ap-exec b { font-size: 11px; font-weight: 500; }
.ap-exec span { font-size: 10px; color: var(--text-3); line-height: 1.55; }

.ap-spacer { flex: 1; }

/* ---------------- 弹窗内容 ---------------- */
.ap-m-main { font-size: 13px; font-weight: 500; line-height: 1.55; margin-bottom: 9px; }
.ap-m-row { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.ap-m-say { font-size: 10.5px; color: var(--text-3); }
.ap-m-diff { margin-bottom: 12px; }
.ap-m-diff .ap-dline { grid-template-columns: 62px minmax(0, 1fr); font-size: 9.5px; }
.ap-m-warn {
  display: flex; gap: 8px; padding: 9px 11px; margin-bottom: 13px;
  border-radius: 9px; font-size: 10.5px; line-height: 1.6; color: var(--text-2);
  border: 1px solid color-mix(in srgb, var(--warn) 24%, var(--line));
  background: color-mix(in srgb, var(--warn) 6%, var(--surface-2));
}
.ap-m-warn svg { width: 13px; height: 13px; flex: 0 0 auto; margin-top: 1px; color: var(--warn); }
.ap-m-ask { margin: 0 0 10px; font-size: 11px; color: var(--text-3); line-height: 1.65; }
.ap-m-hint { margin-top: 6px; font-size: 10px; color: var(--warn); }

.ap-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
.ap-field label { font-size: 10px; color: var(--text-4); }
.ap-field .control {
  display: flex; align-items: center; padding: 0 10px;
  border: 1px solid var(--line); border-radius: 9px; background: var(--surface-2);
}
.ap-field .control:focus-within { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
.ap-field .control input, .ap-field .control select, .ap-field .control textarea {
  border: 0; background: transparent; outline: none; color: var(--text);
  font-size: 12.5px; font-family: inherit; width: 100%; padding: 8px 0;
}
.ap-field .control select { cursor: pointer; }
.ap-tacontrol { align-items: stretch !important; height: auto !important; padding: 8px 11px !important; }
.ap-tacontrol textarea { resize: vertical; line-height: 1.65; min-height: 52px; }

.ap-form { display: flex; flex-direction: column; }
.ap-frow { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.ap-frow.three { grid-template-columns: 1fr 1fr 100px; }

.ap-checks { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.ap-check {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 9px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface-2);
  color: var(--text-3); font-size: 11px; font-family: inherit;
}
.ap-check.on {
  color: var(--text); border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
}
.ap-check i { display: flex; color: var(--accent); }
.ap-check i svg { width: 11px; height: 11px; }

.ap-preview {
  padding: 10px 12px; border-radius: 10px; margin-bottom: 10px;
  border: 1px solid var(--line); background: var(--surface-2);
}
.ap-preview.medium { border-color: color-mix(in srgb, var(--info) 26%, transparent); background: color-mix(in srgb, var(--info) 5%, var(--surface-2)); }
.ap-preview.high { border-color: color-mix(in srgb, var(--warn) 26%, transparent); background: color-mix(in srgb, var(--warn) 5%, var(--surface-2)); }
.ap-preview.critical { border-color: color-mix(in srgb, var(--danger) 28%, transparent); background: color-mix(in srgb, var(--danger) 6%, var(--surface-2)); }
.ap-preview-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ap-preview-head b { font-family: var(--font-mono); font-size: 12px; font-weight: 500; }
.ap-preview-rule { flex: 1 1 100%; margin-top: 3px; font-size: 10px; color: var(--text-3); line-height: 1.5; }
.ap-preview-bar { height: 4px; border-radius: 2px; background: var(--surface-3); margin-top: 8px; overflow: hidden; }
.ap-preview-bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--accent), var(--warn)); border-radius: 2px; transition: width var(--dur-3) var(--ease); }

.ap-issue {
  display: flex; gap: 7px; align-items: flex-start;
  padding: 8px 10px; margin-bottom: 6px; border-radius: 8px;
  font-size: 10.5px; line-height: 1.55;
}
.ap-issue.error { color: var(--danger); border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent); background: color-mix(in srgb, var(--danger) 6%, var(--surface-2)); }
.ap-issue.warn { color: var(--warn); border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent); background: color-mix(in srgb, var(--warn) 5%, var(--surface-2)); }
.ap-issue svg { width: 12px; height: 12px; flex: 0 0 auto; margin-top: 1px; }

/* ---------------- 首屏镜像骨架 / 错误态 ---------------- */
.ap-brief--mirror { color: var(--text-3); }
.ap-m-bico { width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto; }
.ap-m-btitle { display: block; width: 44%; height: 12px; border-radius: 6px; }
.ap-m-bsub { display: block; width: 68%; height: 9px; margin-top: 4px; }
.ap-m-bbtn { width: 96px; height: 26px; border-radius: 8px; flex: 0 0 auto; }
.ap-m-klabel { display: inline-block; width: 48px; height: 10px; border-radius: 5px; }
.ap-m-kpi { display: inline-block; width: 52px; height: 21px; border-radius: 6px; vertical-align: middle; }
.ap-m-kpid { display: block; width: 76%; height: 9px; border-radius: 5px; margin-top: 1px; }
.ap-item--mirror { cursor: default; background: var(--surface-2); border-color: var(--line); box-shadow: none; }
.ap-item--mirror::before { background: var(--line-2); }
.ap-m-risk { width: 62px; height: 19px; border-radius: 5px; flex: 0 0 auto; }
.ap-m-no { width: 76px; height: 10px; border-radius: 4px; flex: 0 0 auto; }
.ap-m-who { flex: 1; max-width: 110px; height: 10px; border-radius: 4px; }
.ap-m-clock { width: 54px; height: 38px; border-radius: 8px; flex: 0 0 auto; }
.ap-m-title { display: block; width: 66%; height: 15px; border-radius: 6px; margin-top: 10px; }
.ap-m-kind { width: 66px; height: 16px; border-radius: 5px; flex: 0 0 auto; }
.ap-m-target { width: 150px; height: 10px; border-radius: 4px; }
.ap-m-reason { display: block; width: 92%; height: 10px; border-radius: 5px; margin-top: 8px; }
.ap-m-reason.short { width: 60%; margin-top: 5px; }
.ap-diff--mirror { cursor: default; }
.ap-m-dlabel { width: 52px; height: 9px; border-radius: 4px; }
.ap-m-dtext { width: 70%; height: 9px; border-radius: 4px; }
.ap-m-dtext.short { width: 46%; }
.ap-m-av { width: 20px; height: 20px; border-radius: 50%; flex: 0 0 auto; }
.ap-m-av + .ap-m-av { margin-left: -5px; }
.ap-m-progtxt { width: 84px; height: 9px; border-radius: 4px; }
.ap-m-act { width: 62px; height: 28px; border-radius: 8px; flex: 0 0 auto; }
.ap-m-act.pri { width: 76px; }
.ap-self-row--mirror { cursor: default; }
.ap-m-sdot { width: 4px; height: 4px; border-radius: 50%; flex: 0 0 auto; }
.ap-m-sact { width: 40px; height: 14px; border-radius: 4px; flex: 0 0 auto; }
.ap-m-starget { flex: 1; max-width: 160px; height: 10px; border-radius: 4px; }
.ap-m-swho { width: 44px; height: 9px; border-radius: 4px; flex: 0 0 auto; }
.ap-m-sscore { width: 26px; height: 9px; border-radius: 4px; flex: 0 0 auto; }
.ap-m-snote { display: block; height: 10px; width: 76%; border-radius: 5px; margin: 12px 16px 16px; }
.ap-m-sechead { display: inline-block; width: 104px; height: 12px; border-radius: 6px; }
.ap-m-secsub { display: inline-block; width: 108px; height: 9px; border-radius: 4px; }
.ap-rule--mirror { cursor: default; }
.ap-rule--mirror:hover { background: transparent; }
.ap-m-sw { width: 34px; height: 19px; border-radius: 10px; flex: 0 0 auto; }
.ap-m-rname { display: block; width: 44%; height: 11px; border-radius: 5px; }
.ap-m-rnote { display: block; width: 72%; height: 9px; border-radius: 4px; margin-top: 5px; }
.ap-m-rmeta { display: block; width: 58%; height: 8px; border-radius: 4px; margin-top: 6px; }
.ap-m-rhit { width: 34px; height: 18px; border-radius: 5px; flex: 0 0 auto; }
.ap-dec--mirror { cursor: default; }
.ap-m-dact { width: 38px; height: 18px; border-radius: 5px; flex: 0 0 auto; }
.ap-m-dwho { display: block; width: 56%; height: 10px; border-radius: 5px; }
.ap-m-dnote { display: block; width: 82%; height: 8px; border-radius: 4px; margin-top: 5px; }
.ap-m-dcost { width: 30px; height: 10px; border-radius: 4px; flex: 0 0 auto; }
.ap-hist--mirror { cursor: default; }
.ap-hist--mirror:hover { background: transparent; }
.ap-m-hstate { width: 44px; height: 17px; border-radius: 5px; flex: 0 0 auto; }
.ap-m-hno { width: 78px; height: 9px; border-radius: 4px; flex: 0 0 auto; }
.ap-m-htitle { flex: 0 1 auto; width: 30%; height: 11px; border-radius: 5px; }
.ap-m-hsay { flex: 1; height: 9px; border-radius: 4px; max-width: 36%; }
.ap-loaderr { border-radius: var(--r-lg); padding: 46px 20px; }
.ap-loaderr > svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.ap-loaderr b { font-size: 13.5px; color: var(--text); }
.ap-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 460px; }

/* ---------------- 响应式 ---------------- */
@container (max-width: 1180px) {
  .ap-split { grid-template-columns: 1fr; }
  .ap-side { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .ap-review { grid-column: 1 / -1; }
}

@container (max-width: 900px) {
  .ap-side { grid-template-columns: 1fr; }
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
  .ap-brief { align-items: flex-start; }
  .ap-brief-t span { white-space: normal; }
  .ap-brief-go { display: none; }
  .ap-item h4 { font-size: 13.5px; }
  .ap-acts { flex-wrap: wrap; }
  .ap-dline { grid-template-columns: 74px minmax(0, 1fr); }
  .ap-frow.three { grid-template-columns: 1fr 1fr; }
  .ap-frow.three .ap-field:last-child { grid-column: 1 / -1; }
  .ap-factor { grid-template-columns: 92px minmax(0, 1fr) 30px; }
.ap-scope { flex-wrap: wrap; }
  .ap-scope > div { flex: 1 1 30%; }
}

@container (max-width: 520px) {
  .ap-list { padding: 0 8px 12px; }
  .ap-item { padding: 11px 12px 10px; }
  .ap-who { display: none; }
  .ap-item-top { gap: 6px; }
  .ap-clock { width: 46px; height: 34px; }
  .ap-clock b { font-size: 13px; }
  .ap-item-foot { flex-wrap: wrap; gap: 8px; }
  .ap-prog { flex: 1 1 100%; }
  .ap-acts { flex: 1 1 auto; justify-content: flex-end; }
  .ap-acts .btn { height: 30px; }
  .ap-blocked { white-space: normal; text-align: right; line-height: 1.4; }
  .ap-sec-head { padding: 12px 12px 8px; }
  .ap-sec-sub { flex: 1 1 100%; order: 3; }
  .ap-seg { order: 2; }
  .ap-hist { flex-wrap: wrap; row-gap: 3px; padding: 9px 12px; }
  .ap-hist-title { flex: 1 1 auto; }
  .ap-hist-say { flex: 1 1 100%; white-space: normal; }
  .ap-kv { grid-template-columns: 1fr; }
.ap-scope > div { flex: 1 1 45%; }
  .ap-factor { grid-template-columns: 1fr 30px; }
  .ap-factor-l { grid-column: 1 / -1; }
  .ap-factor em { grid-column: 1 / -1; }
}
/* ---------------- 自助执行 ---------------- */
.ap-self { margin-top: 0; }
.ap-self-list { display: flex; flex-direction: column; padding: 0 12px; }
.ap-self-row {
  display: flex; align-items: center; gap: 8px;
  padding: 7px 4px; border-bottom: 1px solid var(--line); font-size: 10.5px;
}
.ap-self-row:last-child { border-bottom: 0; }
.ap-self-dot { width: 4px; height: 4px; border-radius: 50%; background: var(--ok); flex: 0 0 auto; opacity: .7; }
.ap-self-act {
  flex: 0 0 auto; font-size: 9px; color: var(--text-3);
  border: 1px solid var(--line); border-radius: 4px; padding: 1px 5px;
}
.ap-self-target {
  flex: 1; min-width: 0; color: var(--text-2);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ap-self-who { flex: 0 0 auto; font-size: 9.5px; color: var(--text-4); }
.ap-self-score {
  flex: 0 0 auto; width: 26px; text-align: right;
  font-family: var(--font-mono); font-size: 9.5px; color: var(--text-4);
}
.ap-self-note {
  margin: 10px 16px 14px; padding-top: 10px; border-top: 1px solid var(--line);
  font-size: 10px; color: var(--text-4); line-height: 1.7;
}
</style>
