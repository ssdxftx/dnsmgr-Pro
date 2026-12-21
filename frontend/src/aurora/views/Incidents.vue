<template>
  <section class="view is-active" data-view="incidents">
    <TopProgress :active="loading && loadedOnce" />
    <div class="in-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Observability / Incidents</div>
          <h1>事故复盘</h1>
          <p>
            一条告警只是信号，一次事故是多条信号、几次变更和一堆人工动作缠在一起。
            这一页把「发生了什么、影响了谁、为什么、下次怎么不犯」放成一条能回放的线。
          </p>
        </div>
        <div class="page-actions">
          <AButton :loading="loading" :disabled="loading" @click="load(true)">
            <RefreshOutline />刷新
          </AButton>
          <AButton variant="primary" :disabled="firstLoading || loadFailed || createBusy" @click="openNew">
            <AddOutline />记录一起事故
          </AButton>
        </div>
      </div>

      <!-- ============ 结论 ============ -->
      <div
        v-if="firstLoading"
        class="in-brief in-brief--mirror"
        aria-busy="true"
        aria-label="正在加载事故结论"
      >
        <span class="sk-b in-m-bico" />
        <div class="in-brief-t" style="flex: 1">
          <span class="sk-b in-m-btitle" />
          <span class="sk-b in-m-bsub" />
        </div>
        <span class="sk-b in-m-bbtn" />
      </div>
      <div v-else-if="!loadFailed" class="in-brief" :class="brief.tone">
        <div class="in-brief-ico">
          <WarningOutline v-if="brief.tone !== 'calm'" />
          <CheckmarkCircleOutline v-else />
        </div>
        <div class="in-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button v-if="live.length" class="btn btn-sm in-brief-go" @click="filter = 'live'">
          看进行中的 {{ live.length }} 起<ChevronForwardOutline />
        </button>
      </div>

      <div class="kpi-row">
        <div class="kpi" :class="{ 'kpi-danger': !firstLoading && !loadFailed && live.length > 0 }">
          <div class="l"><AlertCircleOutline />本月事故</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b in-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ list.length }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b in-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ live.length ? `${live.length} 起还在进行` : `${stat.sev1} 起一级，${closedCount} 起已恢复` }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><TimeOutline />待复盘</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b in-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ list.filter((i) => i.state === 'mitigated' || i.state === 'reviewing').length }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b in-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>已缓解或复盘中，还没关闭</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><CheckmarkCircleOutline />平均持续</div>
          <div class="v tnum in-kv-sm">
            <span v-if="firstLoading" class="sk-b in-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ closedCount ? fmtDur(stat.mttr) : '—' }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b in-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>只算已关闭的 {{ closedCount }} 起</template>
          </div>
        </div>
        <div class="kpi" :class="{ accent: !firstLoading && !loadFailed && openActions === 0, 'kpi-danger': !firstLoading && !loadFailed && overdueActions > 0 }">
          <div class="l"><FlagOutline />行动项</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b in-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ openActions }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b in-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ overdueActions ? `${overdueActions} 条已经逾期` : '都在期内，没有拖着的' }}</template>
          </div>
        </div>
      </div>

      <!-- ============ 主从 ============ -->
      <div class="in-split" :class="{ 'mobile-detail': mobileDetail }">
        <aside class="in-list">
          <div class="in-filters">
            <div class="seg in-seg">
              <button
                v-for="f in FILTERS"
                :key="f.key"
                :class="{ on: filter === f.key }"
                :disabled="firstLoading || loadFailed"
                @click="filter = f.key"
              >
                {{ f.label }}<em v-if="!firstLoading && !loadFailed">{{ countOf(f.key) }}</em>
              </button>
            </div>
          </div>

          <div v-if="firstLoading" class="in-items" aria-busy="true" aria-label="正在加载事故列表">
            <div v-for="n in 3" :key="n" class="in-item in-item--mirror">
              <span class="sk-b in-m-sev" />
              <div class="in-item-main">
                <span class="sk-b in-m-title" />
                <div class="in-item-meta">
                  <span class="sk-b in-m-meta" />
                  <span class="sk-b in-m-meta sm" />
                  <span class="sk-b in-m-meta sm" />
                </div>
                <span class="sk-b in-m-bar" />
              </div>
              <span class="sk-b in-m-state" />
            </div>
          </div>

          <div v-else-if="loadFailed" class="empty-state in-loaderr">
            <WarningOutline />
            <b>事故数据加载失败</b>
            <span>没有取到事故列表与复盘内容，请检查网络或服务后重试。</span>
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

          <div v-else-if="!filtered.length" class="in-list-empty">
            <ShieldCheckmarkOutline />
            <b>这一类里没有事故</b>
            <span>换个筛选，或者记录一起。</span>
          </div>

          <div v-else class="in-items">
            <button
              v-for="i in filtered"
              :key="i.id"
              v-row
              class="in-item"
              :class="[`sev-${i.sev}`, { sel: cur && cur.id === i.id }]"
              @click="open(i)"
            >
              <span class="in-item-sev">{{ SEV_META[i.sev].short }}</span>
              <div class="in-item-main">
                <b>{{ i.title }}</b>
                <div class="in-item-meta">
                  <span class="mono">{{ i.code }}</span>
                  <span>{{ fmtDur(durationMin(i, elapsedMin)) }}</span>
                  <span v-if="i.impact.users">{{ fmtPeople(i.impact.users) }} 用户</span>
                  <span>{{ actionStats(i).done }}/{{ actionStats(i).total }} 行动项</span>
                </div>
                <div class="in-item-bar">
                  <i :style="{ width: actionStats(i).percent + '%' }" />
                </div>
              </div>
              <span class="in-item-state" :class="STATE_META[i.state].tone">{{ STATE_META[i.state].label }}</span>
            </button>
          </div>
        </aside>

        <main v-if="!loadFailed" class="in-detail">
          <template v-if="firstLoading">
            <div class="in-dhead in-dhead--mirror" aria-busy="true" aria-label="正在加载事故详情">
              <div class="in-dhead-top">
                <span class="sk-b in-m-code" />
                <span class="sk-b in-m-sevtag" />
                <span class="sk-b in-m-badge" />
                <span class="sk-b in-m-acts" style="margin-left: auto" />
              </div>
              <span class="sk-b in-m-dtitle" />
              <div class="in-dhead-meta">
                <span class="sk-b in-m-dmeta" />
                <span class="sk-b in-m-dmeta sm" />
                <span class="sk-b in-m-dmeta lg" />
              </div>
            </div>
            <div class="in-scroll in-scroll--mirror">
              <span class="sk-b in-m-dsum" />
              <div class="in-sec">
                <div class="in-sech"><span class="sk-b in-m-sech" /></div>
                <div class="in-track">
                  <div class="in-track-bar in-track-bar--mirror">
                    <span class="sk-b in-m-seg a" /><span class="sk-b in-m-seg b" /><span class="sk-b in-m-seg c" />
                  </div>
                </div>
              </div>
              <div class="in-sec">
                <div class="in-sech"><span class="sk-b in-m-sech" /></div>
                <div class="in-tl-mirror">
                  <div v-for="n in 3" :key="n" class="in-tl-row">
                    <span class="sk-b in-m-dot" />
                    <div style="flex: 1">
                      <span class="sk-b in-m-tlhead" />
                      <span class="sk-b in-m-tltext" />
                    </div>
                  </div>
                </div>
              </div>
              <div class="in-sec">
                <div class="in-sech"><span class="sk-b in-m-sech" /></div>
                <span class="sk-b in-m-block" />
                <span class="sk-b in-m-block" />
                <span class="sk-b in-m-block short" />
              </div>
            </div>
          </template>
          <template v-else-if="cur">
            <div class="in-dhead">
              <div class="in-dhead-top">
                <button class="in-back" title="返回列表" @click="mobileDetail = false">
                  <ChevronBackOutline />
                </button>
                <span class="in-code">{{ cur.code }}</span>
                <span class="in-sevtag" :class="cur.sev">{{ SEV_META[cur.sev].short }}</span>
                <span class="in-state" :class="STATE_META[cur.state].tone">{{ STATE_META[cur.state].label }}</span>
                <span v-if="cur.impact.external" class="in-badge" :class="{ on: cur.announced }">
                  {{ cur.announced ? '已对外公告' : '对外可见 · 未公告' }}
                </span>
                <div class="in-dhead-acts">
                  <AButton size="sm" :disabled="!cur.canManage || reviewBusy || advanceBusy" @click="openReview">
                    编辑复盘
                  </AButton>
                  <AButton
                    v-if="cur.canManage && cur.state !== 'closed'"
                    size="sm"
                    variant="primary"
                    :loading="advanceBusy"
                    :disabled="advanceBusy || reviewBusy"
                    @click="advance"
                  >
                    {{ nextLabel }}
                  </AButton>
                </div>
              </div>
              <h2>{{ cur.title }}</h2>
              <div class="in-dhead-meta">
                <span><TimeOutline />持续 {{ fmtDur(durationMin(cur, elapsedMin)) }}</span>
                <span v-if="cur.impact.users"><PeopleOutline />{{ fmtPeople(cur.impact.users) }} 用户</span>
                <span><PersonOutline />{{ cur.owner || '未指定负责人' }}</span>
                <span v-if="cur.impact.sites.length"><LayersOutline />涉及 {{ cur.impact.sites.length }} 个对象</span>
              </div>
            </div>

            <div class="in-scroll">
              <div class="in-sum">{{ cur.summary }}</div>

              <!-- 阶段轴 -->
              <div class="in-sec">
                <div class="in-sech">
                  <b>阶段轴</b>
                  <span>按时间线里的节点折算，全程 {{ fmtDur(stage.total) }}</span>
                </div>
                <div class="in-track">
                  <div class="in-track-bar">
                    <i v-for="(s, idx) in stage.segs" :key="idx" :class="s.tone" :style="{ width: s.pct + '%' }" />
                  </div>
                  <div class="in-marks">
                    <span
                      v-for="m in stage.marks"
                      :key="m.label"
                      :class="{ 'in-mark-sm': m.hideSm }"
                      :style="{ left: m.pct + '%' }"
                    >
                      <b>{{ m.label }}</b><em class="tnum">{{ m.min }}′</em>
                    </span>
                  </div>
                </div>
              </div>

              <!-- 涉及对象 -->
              <div v-if="cur.impact.sites.length" class="in-sec">
                <div class="in-sech"><b>涉及对象</b><span>来自关联告警的目标</span></div>
                <div class="in-sites">
                  <span v-for="s in cur.impact.sites" :key="s" class="in-site">
                    <CloudOutline />{{ s }}
                  </span>
                </div>
              </div>

              <!-- 时间线 -->
              <div class="in-sec">
                <div class="in-sech"><b>经过了什么</b><span>{{ cur.timeline.length }} 个节点，按发生顺序</span></div>
                <ol class="in-tl">
                  <li v-for="(e, idx) in sortedTl" :key="idx" :class="e.kind">
                    <span class="in-tl-dot" />
                    <div class="in-tl-main">
                      <div class="in-tl-top">
                        <span class="in-tl-k">{{ EVENT_META[e.kind].label }}</span>
                        <em class="tnum">+{{ untilMilestone(cur, e.atMinAgo) }}′</em>
                        <span class="in-tl-clock tnum">{{ clockOf(e.atMinAgo, base) }}</span>
                        <span v-if="e.by" class="in-tl-by">{{ e.by }}</span>
                      </div>
                      <p>{{ e.text }}</p>
                      <button v-if="e.ref" class="in-tl-ref" @click="router.push(e.ref.to)">
                        {{ e.ref.label }}<ChevronForwardOutline />
                      </button>
                    </div>
                  </li>
                </ol>
              </div>

              <!-- 复盘 -->
              <div class="in-sec">
                <div class="in-sech">
                  <b>根因与复盘</b>
                  <span class="in-score">完成度 {{ reviewScore(cur) }}%</span>
                </div>
                <div class="in-root">
                  <span class="in-root-k">根因</span>
                  <p>{{ cur.rootCause }}</p>
                </div>

                <div v-if="cur.whys.length" class="in-whys">
                  <div class="in-why-h">5 Why</div>
                  <div v-for="(w, i) in cur.whys" :key="i" class="in-why" :style="{ marginLeft: i * 14 + 'px' }">
                    <span class="in-why-n tnum">{{ String(i + 1).padStart(2, '0') }}</span>
                    <div>
                      <b>{{ w.q }}</b>
                      <p>{{ w.a }}</p>
                    </div>
                  </div>
                  <div v-if="!whyComplete(cur.whys)" class="in-why-warn">
                    最后一条答案还停在「操作失误」上。再往下问一层：为什么会失误，是什么让它容易失误？
                  </div>
                </div>

                <div v-if="cur.good.length || cur.bad.length" class="in-goodbad">
                  <div class="in-gb good">
                    <h5><CheckmarkOutline />做对了</h5>
                    <ul>
                      <li v-for="(g, i) in cur.good" :key="i">{{ g }}</li>
                    </ul>
                  </div>
                  <div class="in-gb bad">
                    <h5><WarningOutline />做错了</h5>
                    <ul>
                      <li v-for="(b, i) in cur.bad" :key="i">{{ b }}</li>
                    </ul>
                  </div>
                </div>
                <p v-else class="in-formhint">还没有填写「做对了 / 做错了」，点右上角「编辑复盘」补充。</p>
              </div>

              <!-- 行动项 -->
              <div class="in-sec">
                <div class="in-sech">
                  <b>行动项</b>
                  <span>
                    {{ actionStats(cur).done }}/{{ actionStats(cur).total }} 完成<template v-if="actionStats(cur).overdue">
                      · <em class="bad">{{ actionStats(cur).overdue }} 条逾期</em></template
                    >
                  </span>
                </div>
                <div class="in-acts">
                  <div
                    v-for="a in cur.actions"
                    :key="a.id"
                    class="in-act"
                    :class="{ done: a.state === 'done', dropped: a.state === 'dropped' }"
                  >
                    <button
                      class="in-check"
                      :class="[a.state, { 'is-busy': cycleBusy === a.id }]"
                      :disabled="cycleBusy !== null || !cur.canManage"
                      :aria-busy="cycleBusy === a.id ? 'true' : undefined"
                      :aria-label="`切换「${a.text}」的状态`"
                      @click="cycle(a)"
                    >
                      <CheckmarkOutline v-if="a.state === 'done'" />
                      <span v-else-if="a.state === 'doing'" class="in-half" />
                    </button>
                    <div class="in-act-main">
                      <b>{{ a.text }}</b>
                      <div class="in-act-meta">
                        <span>{{ a.owner }}</span>
                        <button
                          class="in-due"
                          :class="dueTone(a.dueDay, a.state)"
                          :disabled="!cur.canManage || cycleBusy === a.id"
                          @click="openDue(a)"
                        >
                          {{ dueText(a.dueDay) }}
                        </button>
                      </div>
                    </div>
                    <span class="in-act-state" :class="ACTION_META[a.state].tone">
                      {{ ACTION_META[a.state].label }}
                    </span>
                  </div>
                  <div v-if="cur.canManage" class="in-addact">
                    <input
                      v-model="newAction"
                      :disabled="addBusy"
                      placeholder="新增改进项，例如：延长 ACME 校验等待时间"
                      @keyup.enter="addAction"
                    />
                    <AButton
                      size="sm"
                      :loading="addBusy"
                      :disabled="addBusy || newAction.trim().length < 4"
                      @click="addAction"
                    >
                      添加改进项
                    </AButton>
                  </div>
                </div>
              </div>

              <!-- 同因 -->
              <div v-if="related.length" class="in-sec">
                <div class="in-sech"><b>同一个原因的其它事故</b><span>修完这一次，下一次还会来吗</span></div>
                <div class="in-others">
                  <button v-for="r in related" :key="r.id" class="in-other" @click="open(r)">
                    <span class="in-other-code mono">{{ r.code }}</span>
                    <span class="in-other-t">{{ r.title }}</span>
                    <span class="in-other-m">{{ fmtDur(durationMin(r, elapsedMin)) }}</span>
                    <ChevronForwardOutline />
                  </button>
                </div>
              </div>
            </div>
          </template>

          <div v-else class="in-empty">
            <DocumentTextOutline />
            <b>从左边选一起事故</b>
            <span>或者先看正在进行的那起：先恢复，复盘可以晚点写，但不能不写。</span>
          </div>
        </main>
      </div>
    </div>

    <!-- ============ 记录事故 ============ -->
    <AppModal
      v-if="newOpen"
      title="记录一起事故"
      subtitle="先记录事实，根因与改进项可以稍后补"
      :icon="AddOutline"
      size="md"
      :busy="createBusy"
      @close="newOpen = false"
    >
      <div class="in-form">
        <label>标题</label>
        <input v-model="newInc.title" class="in-in" placeholder="例：img.example.com 证书过期，图片全站被拦截" />
        <label>等级</label>
        <div class="in-duepick">
          <button v-for="k in sevKeys" :key="k" class="in-duebtn" :class="{ on: newInc.sev === k }" @click="newInc.sev = k">
            <b>{{ SEV_META[k].short }}</b><span>{{ SEV_META[k].label.split(' · ')[1] }}</span>
          </button>
        </div>
        <label>经过摘要</label>
        <textarea v-model="newInc.summary" class="in-ta" rows="3" placeholder="发生了什么、影响哪些对象、现在状态如何" />
        <label>关联告警编号（可选，多个用逗号分隔）</label>
        <input v-model="newInc.alertIds" class="in-in" placeholder="例如 701, 702（来自告警中心）" />
        <div v-if="newInc.err" class="in-err">{{ newInc.err }}</div>
        <div class="in-formhint">时间线只拼接真实事件：关联告警的认领/关闭、窗口内失败的任务与部署、以及人工推进的状态。</div>
      </div>
      <template #foot>
        <span class="left" />
        <AButton variant="ghost" :disabled="createBusy" @click="newOpen = false">取消</AButton>
        <AButton
          variant="primary"
          :loading="createBusy"
          :disabled="createBusy || newInc.title.trim().length < 4"
          @click="createIncident"
        >
          记录事故
        </AButton>
      </template>
    </AppModal>

    <!-- ============ 复盘编辑 ============ -->
    <AppModal
      v-if="reviewOpen"
      title="编辑复盘"
      :subtitle="cur ? cur.code + ' · ' + cur.title : ''"
      :icon="DocumentTextOutline"
      size="lg"
      :busy="reviewBusy"
      @close="reviewOpen = false"
    >
      <div class="in-form">
        <label>根因（一句话，别写「操作失误」）</label>
        <textarea v-model="draft.rootCause" class="in-ta" rows="2" placeholder="例：DNS 接口写入延迟 90 秒，超过 ACME 校验的 60 秒等待" />
        <div class="in-form2">
          <div>
            <label>做对了什么（每行一条）</label>
            <textarea v-model="draft.good" class="in-ta" rows="4" placeholder="例：健康检查自动摘除了故障节点" />
          </div>
          <div>
            <label>做错了什么（每行一条）</label>
            <textarea v-model="draft.bad" class="in-ta" rows="4" placeholder="例：续签失败只重试 3 次，没有升级成人" />
          </div>
        </div>
        <div v-if="draft.err" class="in-err">{{ draft.err }}</div>
        <div class="in-formhint">保存后状态会从「已缓解」推进到「复盘中」；行动项在详情里单独维护。</div>
      </div>
      <template #foot>
        <span class="left">复盘不是写给上级看的，是写给下一次的自己</span>
        <AButton variant="ghost" :disabled="reviewBusy" @click="reviewOpen = false">取消</AButton>
        <AButton variant="primary" :loading="reviewBusy" :disabled="reviewBusy" @click="saveReview">保存复盘</AButton>
      </template>
    </AppModal>

    <!-- ============ 改期 ============ -->
    <AppModal
      v-if="dueFor"
      title="这条什么时候能做完"
      :subtitle="dueFor.action.text"
      :icon="CalendarOutline"
      size="sm"
      :busy="dueBusy"
      @close="dueFor = null"
    >
      <div class="in-duepick">
        <button v-for="d in DUE_OPTS" :key="d.day" class="in-duebtn" :class="{ on: dueFor.day === d.day }" @click="dueFor.day = d.day">
          <b>{{ d.label }}</b><span>{{ d.hint }}</span>
        </button>
      </div>
      <div class="in-formhint">改期不会掩盖逾期：历史里仍会记一笔「原定那天没做完」。</div>
      <template #foot>
        <span class="left">负责人会收到通知</span>
        <AButton variant="ghost" :disabled="dueBusy" @click="dueFor = null">取消</AButton>
        <AButton variant="primary" :loading="dueBusy" :disabled="dueBusy" @click="saveDue">确定改期</AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  AlertCircleOutline,
  CalendarOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronBackOutline,
  ChevronForwardOutline,
  CloudOutline,
  DocumentTextOutline,
  FlagOutline,
  LayersOutline,
  PeopleOutline,
  PersonOutline,
  RefreshOutline,
  ShieldCheckmarkOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import { vRow } from '../a11y';
import {
  actionStats,
  ACTION_META,
  briefOf,
  clockOf,
  dueText,
  dueTone,
  durationMin,
  EVENT_META,
  fmtDur,
  fmtPeople,
  monthStat,
  reviewScore,
  SEV_META,
  stageOf,
  STATE_META,
  untilMilestone,
  whyComplete,
  type ActionState,
  type IncAction,
  type Incident,
  type IncSev,
} from '../incidents';

const router = useRouter();

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !list.value.length && !firstLoading.value);
const createBusy = ref(false);
const reviewBusy = ref(false);
const advanceBusy = ref(false);
const addBusy = ref(false);
const dueBusy = ref(false);
const cycleBusy = ref<number | null>(null);
const canManage = ref(false);
const list = ref<Incident[]>([]);
const base = ref(0);
const now = ref(Date.now());
let timer: any = null;

type FilterKey = 'all' | 'live' | 'review' | 'closed';
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'live', label: '进行中' },
  { key: 'review', label: '待复盘' },
  { key: 'closed', label: '已关闭' },
  { key: 'all', label: '全部' },
];
const filter = ref<FilterKey>('all');

const selId = ref<number | null>(null);
const mobileDetail = ref(false);

const reviewOpen = ref(false);
const newOpen = ref(false);
const newAction = ref('');
const sevKeys: IncSev[] = ['sev1', 'sev2', 'sev3'];
const newInc = reactive({ title: '', sev: 'sev2' as IncSev, summary: '', alertIds: '', err: '' });
const dueFor = ref<{ action: IncAction; day: number } | null>(null);
const draft = reactive({ rootCause: '', good: '', bad: '', err: '' });

const DUE_OPTS = [
  { day: 3, label: '3 天', hint: '能马上排上' },
  { day: 7, label: '1 周', hint: '排进本周迭代' },
  { day: 14, label: '2 周', hint: '要协调别人' },
  { day: 30, label: '1 个月', hint: '要立项' },
];

/* ---------------- 数据 ---------------- */
async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/incidents/overview', undefined, { force });
    if (res && res.code !== 0) throw new Error(res.msg || '加载失败');
    const d = res?.data ?? res ?? {};
    list.value = d.incidents || [];
    canManage.value = d.canManage !== false;
    if (!base.value) base.value = Date.now();
    loadedOnce.value = true;
    loadError.value = false;
    if (selId.value == null && list.value.length) {
      const first = live.value[0] || list.value[0];
      selId.value = first.id;
    }
    if (selId.value != null) {
      const cur = list.value.find((x) => x.id === selId.value);
      if (!cur) selId.value = list.value[0]?.id ?? null;
    }
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error('刷新失败，当前显示的是上一次的事故列表');
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

/* ---------------- 派生 ---------------- */
const elapsedMin = computed(() => (now.value - base.value) / 60000);
const live = computed(() => list.value.filter((i) => i.state === 'ongoing'));
const closedCount = computed(() => list.value.filter((i) => i.endMinAgo != null).length);
const stat = computed(() => monthStat(list.value, elapsedMin.value));
const brief = computed(() => briefOf(list.value, elapsedMin.value));

const openActions = computed(() =>
  list.value.reduce((n, i) => n + i.actions.filter((a) => a.state !== 'done' && a.state !== 'dropped').length, 0),
);
const overdueActions = computed(() =>
  list.value.reduce(
    (n, i) => n + i.actions.filter((a) => a.state !== 'done' && a.state !== 'dropped' && a.dueDay < 0).length,
    0,
  ),
);

function countOf(k: FilterKey) {
  if (k === 'all') return list.value.length;
  if (k === 'live') return live.value.length;
  if (k === 'review') return list.value.filter((i) => i.state === 'mitigated' || i.state === 'reviewing').length;
  return list.value.filter((i) => i.state === 'closed').length;
}

const filtered = computed(() => {
  const arr = list.value.filter((i) => {
    if (filter.value === 'live') return i.state === 'ongoing';
    if (filter.value === 'review') return i.state === 'mitigated' || i.state === 'reviewing';
    if (filter.value === 'closed') return i.state === 'closed';
    return true;
  });
  const rank = (i: Incident) => {
    const st = i.state === 'ongoing' ? 4 : i.state === 'mitigated' ? 3 : i.state === 'reviewing' ? 2 : 1;
    return st * 10 + SEV_META[i.sev].rank;
  };
  return arr.slice().sort((a, b) => rank(b) - rank(a) || a.startMinAgo - b.startMinAgo);
});

const cur = computed(() => list.value.find((i) => i.id === selId.value) || null);

const stage = computed(() => (cur.value ? stageOf(cur.value, elapsedMin.value) : { total: 0, marks: [], segs: [] }));

const sortedTl = computed(() => (cur.value ? cur.value.timeline.slice().sort((a, b) => b.atMinAgo - a.atMinAgo) : []));

const related = computed(() => {
  if (!cur.value) return [];
  return list.value.filter((x) => cur.value!.related.includes(x.code));
});

const peak = computed(() => (cur.value ? Math.max(...cur.value.curve) : 0));

const nextLabel = computed(() => {
  if (!cur.value) return '';
  if (cur.value.state === 'ongoing') return '标记已缓解';
  if (cur.value.state === 'mitigated') return '开始复盘';
  if (cur.value.state === 'reviewing') return '关闭事故';
  return '';
});

/* ---------------- 小图 ---------------- */
function curveLine(points: number[]) {
  const w = 300;
  const h = 72;
  const max = Math.max(1, ...points);
  return points
    .map((p, i) => `${(i / Math.max(1, points.length - 1)) * w},${h - (p / max) * (h - 8) - 4}`)
    .join(' ');
}
function curveArea(points: number[]) {
  return `0,72 ${curveLine(points)} 300,72`;
}

/* ---------------- 动作 ---------------- */
function open(inc: Incident) {
  const wasList = mobileDetail.value === false;
  selId.value = inc.id;
  mobileDetail.value = true;
  // 小屏上列表和详情是同一块位置，点开要滚到详情开头，否则看到的还是半截
  if (wasList && window.innerWidth <= 1040) {
    nextTick(() => {
      const el = document.querySelector('.in-detail') as HTMLElement | null;
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  }
}

function openNew() {
  if (!canManage.value) {
    appToast.warn('只有管理员可以记录事故');
    return;
  }
  newInc.title = '';
  newInc.sev = 'sev2';
  newInc.summary = '';
  newInc.alertIds = '';
  newInc.err = '';
  newOpen.value = true;
}

async function createIncident() {
  if (createBusy.value) return;
  if (newInc.title.trim().length < 4) {
    newInc.err = '标题至少写 4 个字';
    return;
  }
  const ids = newInc.alertIds
    .split(/[,，\s]+/)
    .map((x) => Number(x.trim()))
    .filter((x) => Number.isInteger(x) && x > 0);
  createBusy.value = true;
  newInc.err = '';
  try {
    const res = await api<any>('POST', '/incidents/create', {
      title: newInc.title.trim(),
      sev: newInc.sev,
      summary: newInc.summary.trim(),
      alertIds: ids,
    });
    if (res && res.code !== 0) {
      newInc.err = res.msg || '记录失败';
      appToast.error(`记录事故「${newInc.title.trim()}」失败：${res.msg || '请稍后重试'}`);
      return;
    }
    newOpen.value = false;
    await load(true);
    if (res?.data?.id != null) selId.value = Number(res.data.id);
    appToast.ok(`已记录事故 ${res?.data?.code || newInc.title.trim()}`);
  } catch {
    newInc.err = '记录失败，稍后再试';
    appToast.error(`记录事故「${newInc.title.trim()}」失败：网络异常`);
  } finally {
    createBusy.value = false;
  }
}

async function addAction() {
  if (!cur.value || addBusy.value) return;
  const text = newAction.value.trim();
  if (text.length < 4) return;
  const code = cur.value.code;
  addBusy.value = true;
  try {
    const res = await api<any>('POST', '/incidents/action', { id: cur.value.id, text, dueDay: 7 });
    if (res && res.code !== 0) {
      appToast.error(`添加改进项失败（${code}）：${res.msg || '请稍后重试'}`);
      return;
    }
    newAction.value = '';
    await load(true);
    appToast.ok(`已为 ${code} 添加改进项「${text}」`);
  } catch {
    appToast.error(`添加改进项失败（${code}）：网络异常`);
  } finally {
    addBusy.value = false;
  }
}

function openReview() {
  if (!cur.value) return;
  draft.rootCause = cur.value.rootCause;
  draft.good = cur.value.good.join('\n');
  draft.bad = cur.value.bad.join('\n');
  draft.err = '';
  reviewOpen.value = true;
}

async function saveReview() {
  if (!cur.value || reviewBusy.value) return;
  if (draft.rootCause.trim().length < 8) {
    draft.err = '根因至少写 8 个字，别写「操作失误」';
    return;
  }
  const code = cur.value.code;
  reviewBusy.value = true;
  try {
    const res = await api<any>('POST', '/incidents/review', {
      id: cur.value.id,
      rootCause: draft.rootCause.trim(),
      good: draft.good.split('\n').map((x) => x.trim()).filter(Boolean),
      bad: draft.bad.split('\n').map((x) => x.trim()).filter(Boolean),
    });
    if (res && res.code !== 0) {
      draft.err = res.msg || '保存失败';
      appToast.error(`保存复盘失败（${code}）：${res.msg || '请稍后重试'}`);
      return;
    }
    reviewOpen.value = false;
    await load(true);
    appToast.ok(`已保存 ${code} 的复盘`);
  } catch {
    draft.err = '保存失败，稍后再试';
    appToast.error(`保存复盘失败（${code}）：网络异常`);
  } finally {
    reviewBusy.value = false;
  }
}

async function advance() {
  if (!cur.value || advanceBusy.value) return;
  const id = cur.value.id;
  const title = cur.value.title;
  const next =
    cur.value.state === 'ongoing' ? 'mitigated' : cur.value.state === 'mitigated' ? 'reviewing' : 'closed';
  const nextText = STATE_META[next].label;
  advanceBusy.value = true;
  try {
    const res = await api<any>('POST', '/incidents/state', { id, state: next });
    if (res && res.code !== 0) {
      appToast.error(`推进「${title}」失败：${res.msg || '请稍后重试'}`);
      return;
    }
    await load(true);
    appToast.ok(`已把「${title}」推进到「${nextText}」`);
  } catch {
    appToast.error(`推进「${title}」失败：网络异常`);
  } finally {
    advanceBusy.value = false;
  }
}

const CYCLE: Record<ActionState, ActionState> = { todo: 'doing', doing: 'done', done: 'todo', dropped: 'todo' };

async function cycle(a: IncAction) {
  if (!cur.value || cycleBusy.value !== null) return;
  const incId = cur.value.id;
  const next = CYCLE[a.state];
  cycleBusy.value = a.id;
  try {
    const res = await api<any>('POST', '/incidents/action', { id: incId, actionId: a.id, state: next });
    if (res && res.code !== 0) {
      appToast.error(`更新行动项「${a.text}」失败：${res.msg || '请稍后重试'}`);
      return;
    }
    await load(true);
    appToast.ok(`「${a.text}」已标记为「${ACTION_META[next].label}」`);
  } catch {
    appToast.error(`更新行动项「${a.text}」失败：网络异常`);
  } finally {
    cycleBusy.value = null;
  }
}

function openDue(a: IncAction) {
  dueFor.value = { action: a, day: a.dueDay > 0 ? a.dueDay : 7 };
}

async function saveDue() {
  if (!cur.value || !dueFor.value || dueBusy.value) return;
  const action = dueFor.value.action;
  const day = dueFor.value.day;
  dueBusy.value = true;
  try {
    const res = await api<any>('POST', '/incidents/action', {
      id: cur.value.id,
      actionId: action.id,
      dueDay: day,
    });
    if (res && res.code !== 0) {
      appToast.error(`给「${action.text}」改期失败：${res.msg || '请稍后重试'}`);
      return;
    }
    dueFor.value = null;
    await load(true);
    appToast.ok(`已把「${action.text}」改期到 ${day} 天内`);
  } catch {
    appToast.error(`给「${action.text}」改期失败：网络异常`);
  } finally {
    dueBusy.value = false;
  }
}

onMounted(() => {
  load();
  timer = setInterval(() => (now.value = Date.now()), 30000);
});
onBeforeUnmount(() => {
  clearInterval(timer);
});
</script>

<style scoped>
.in-in { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); color: var(--text); font-size: 13px; }
.in-addact { display: flex; gap: 8px; margin-top: 10px; }
.in-addact input { flex: 1; min-width: 0; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); color: var(--text); font-size: 13px; }
.in-form > label { display: block; margin: 10px 0 4px; font-size: 12px; color: var(--text-3); }
/* ================= 结论 ================= */
.in-page {
  min-width: 0;
}
.in-brief {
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
.in-brief::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--text-4);
}
.in-brief.danger::before {
  background: var(--danger);
}
.in-brief.warn::before {
  background: var(--warn);
}
.in-brief.accent::before {
  background: var(--accent);
}
.in-brief.calm::before {
  background: var(--ok);
}
.in-brief-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
}
.in-brief.danger .in-brief-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.in-brief.warn .in-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.in-brief.accent .in-brief-ico {
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
}
.in-brief.calm .in-brief-ico {
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  color: var(--ok);
}
.in-brief-ico svg {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.in-brief-t {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.in-brief-t b {
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.005em;
}
.in-brief-t span {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}
.in-brief-go {
  margin-left: auto;
  flex: 0 0 auto;
}
.in-brief-go svg {
  width: 14px;
  height: 14px;
}
.in-kv-sm {
  font-size: 21px !important;
}

/* ================= 主从 ================= */
.in-split {
  display: grid;
  grid-template-columns: 336px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.in-list {
  min-width: 0;
  position: sticky;
  top: 10px;
}
.in-filters {
  margin-bottom: 10px;
}
.in-seg {
  display: flex;
  width: 100%;
}
.in-seg button {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 0 4px;
  white-space: nowrap;
}
.in-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.in-seg button.on em {
  color: var(--accent);
}
.in-items {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.in-item {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: 100%;
  text-align: left;
  padding: 12px 11px 11px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-1), background var(--dur-1);
  overflow: hidden;
}
.in-item::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--text-4);
}
.in-item.sev-sev1::before {
  background: var(--danger);
}
.in-item.sev-sev2::before {
  background: var(--warn);
}
.in-item.sev-sev3::before {
  background: var(--info);
}
.in-item:hover {
  border-color: var(--line-3);
  background: color-mix(in srgb, var(--text) 3%, var(--surface));
}
.in-item.sel {
  border-color: color-mix(in srgb, var(--accent) 38%, transparent);
  background: color-mix(in srgb, var(--accent) 7%, var(--surface));
}
.in-item-sev {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.05em;
  padding: 2px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
  flex: 0 0 auto;
  margin-top: 1px;
}
.in-item.sev-sev1 .in-item-sev {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}
.in-item.sev-sev2 .in-item-sev {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 13%, transparent);
}
.in-item-main {
  flex: 1;
  min-width: 0;
}
.in-item-main > b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.in-item-meta {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 4px;
  font-size: 10px;
  color: var(--text-4);
}
.in-item-meta .mono {
  font-family: var(--font-mono);
}
.in-item-bar {
  position: relative;
  height: 3px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  margin-top: 7px;
  overflow: visible;
}
.in-item-bar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: color-mix(in srgb, var(--accent) 62%, transparent);
}
.in-item-state {
  font-size: 9.5px;
  padding: 2px 5px;
  border-radius: 5px;
  flex: 0 0 auto;
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 6%, transparent);
  margin-top: 1px;
}
.in-item-state.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 11%, transparent);
}
.in-item-state.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 12%, transparent);
}
.in-item-state.info {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 11%, transparent);
}
.in-item-state.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, transparent);
}
/* ================= 首屏镜像骨架 / 错误态 ================= */
.in-brief--mirror::before {
  background: var(--line-2);
}
.in-m-bico { width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto; }
.in-m-btitle { display: block; width: 42%; height: 12px; border-radius: 6px; }
.in-m-bsub { display: block; width: 68%; height: 9px; margin-top: 4px; }
.in-m-bbtn { width: 108px; height: 26px; border-radius: 8px; flex: 0 0 auto; }
.in-m-kpi { display: inline-block; width: 52px; height: 21px; border-radius: 6px; vertical-align: middle; }
.in-m-kpid { display: block; width: 72%; height: 9px; border-radius: 5px; margin-top: 1px; }
.in-item--mirror { cursor: default; }
.in-item--mirror:hover { border-color: var(--line); background: var(--surface); }
.in-item--mirror::before { background: var(--line-2); }
.in-m-sev { width: 30px; height: 16px; border-radius: 5px; flex: 0 0 auto; }
.in-m-title { display: block; width: 76%; height: 13px; border-radius: 6px; }
.in-m-meta { display: inline-block; width: 84px; height: 9px; border-radius: 5px; }
.in-m-meta.sm { width: 54px; }
.in-m-bar { display: block; height: 4px; border-radius: 2px; margin-top: 9px; }
.in-m-state { width: 48px; height: 18px; border-radius: 6px; flex: 0 0 auto; }
.in-loaderr { border: 1px dashed var(--line-2); border-radius: var(--r-md); padding: 44px 16px; }
.in-loaderr svg { width: 24px; height: 24px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: 0.85; }
.in-loaderr b { font-size: 13px; color: var(--text); }
.in-loaderr span { font-size: 11.5px; color: var(--text-3); line-height: 1.6; max-width: 280px; }
.in-dhead--mirror .in-dhead-top { gap: 8px; }
.in-m-code { width: 76px; height: 18px; border-radius: 5px; }
.in-m-sevtag { width: 46px; height: 16px; border-radius: 5px; }
.in-m-badge { width: 92px; height: 18px; border-radius: 5px; }
.in-m-acts { width: 132px; height: 28px; border-radius: 8px; flex: 0 0 auto; }
.in-m-dtitle { display: block; width: 58%; height: 24px; border-radius: 8px; margin-top: 10px; }
.in-dhead--mirror .in-dhead-meta { gap: 10px; margin-top: 10px; }
.in-m-dmeta { display: inline-block; width: 96px; height: 10px; border-radius: 5px; }
.in-m-dmeta.sm { width: 68px; }
.in-m-dmeta.lg { width: 126px; }
.in-scroll--mirror { padding-bottom: 24px; }
.in-m-dsum { display: block; height: 11px; width: 88%; border-radius: 5px; margin: 14px 0 6px; }
.in-track-bar--mirror { display: flex; gap: 2px; background: transparent; height: 8px; }
.in-m-seg { display: block; height: 100%; border-radius: 3px; }
.in-m-seg.a { width: 24%; }
.in-m-seg.b { width: 42%; }
.in-m-seg.c { width: 34%; }
.in-sech .in-m-sech { display: inline-block; width: 108px; height: 12px; border-radius: 6px; }
.in-tl-mirror { display: flex; flex-direction: column; gap: 12px; }
.in-tl-row { display: flex; align-items: flex-start; gap: 10px; }
.in-m-dot { width: 9px; height: 9px; border-radius: 50%; margin-top: 2px; flex: 0 0 auto; }
.in-m-tlhead { display: block; width: 46%; height: 10px; border-radius: 5px; }
.in-m-tltext { display: block; width: 86%; height: 10px; border-radius: 5px; margin-top: 6px; }
.in-m-block { display: block; height: 11px; border-radius: 5px; margin-top: 8px; }
.in-m-block.short { width: 66%; }
.in-list-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 44px 16px;
  text-align: center;
  border: 1px dashed var(--line-2);
  border-radius: var(--r-md);
}
.in-list-empty svg {
  width: 22px;
  height: 22px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 1.5;
  opacity: 0.8;
}
.in-list-empty b {
  font-size: 12.5px;
  margin-top: 4px;
}
.in-list-empty span {
  font-size: 11px;
  color: var(--text-4);
}

/* ================= 详情 ================= */
.in-detail {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  overflow: hidden;
}
.in-dhead {
  padding: 16px 20px 13px;
  border-bottom: 1px solid var(--line);
  background: linear-gradient(180deg, color-mix(in srgb, var(--text) 2%, transparent), transparent);
}
.in-dhead-top {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.in-back {
  display: none;
  border: 0;
  background: transparent;
  color: var(--text-2);
  padding: 2px;
  cursor: pointer;
}
.in-back svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.in-code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-4);
  letter-spacing: 0.04em;
}
.in-sevtag {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.06em;
  padding: 2px 5px;
  border-radius: 5px;
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.in-sevtag.sev1 {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}
.in-sevtag.sev2 {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 13%, transparent);
}
.in-sevtag.sev3 {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 12%, transparent);
}
.in-state {
  font-size: 9.5px;
  padding: 2px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-3);
}
.in-state.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 11%, transparent);
}
.in-state.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 12%, transparent);
}
.in-state.info {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 11%, transparent);
}
.in-state.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, transparent);
}
.in-badge {
  font-size: 9.5px;
  padding: 2px 6px;
  border-radius: 5px;
  color: var(--text-4);
  border: 1px solid var(--line-2);
}
.in-badge.on {
  color: var(--ok);
  border-color: color-mix(in srgb, var(--ok) 30%, transparent);
  background: color-mix(in srgb, var(--ok) 8%, transparent);
}
.in-dhead-acts {
  margin-left: auto;
  display: flex;
  gap: 6px;
}
.in-dhead h2 {
  margin: 8px 0 0;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.015em;
}
.in-dhead-meta {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  margin-top: 8px;
  font-size: 11px;
  color: var(--text-3);
}
.in-dhead-meta span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.in-dhead-meta svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.in-scroll {
  padding: 16px 20px 22px;
}
.in-sum {
  font-size: 13px;
  line-height: 1.75;
  color: var(--text-2);
  padding: 12px 14px;
  border-radius: var(--r-md);
  background: color-mix(in srgb, var(--text) 3%, transparent);
  border-left: 2px solid color-mix(in srgb, var(--accent) 40%, transparent);
  margin-bottom: 18px;
}
.in-sec {
  margin-bottom: 20px;
}
.in-sech {
  display: flex;
  align-items: baseline;
  gap: 9px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.in-sech b {
  font-size: 12.5px;
  font-weight: 600;
}
.in-sech span {
  font-size: 10.5px;
  color: var(--text-4);
}
.in-sech em.bad {
  font-style: normal;
  color: var(--danger);
}
.in-score {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
  border: 1px solid var(--line-2);
  padding: 1px 6px;
  border-radius: 5px;
}

/* 阶段轴 */
.in-track {
  padding: 6px 4px 0;
}
.in-track-bar {
  display: flex;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
.in-track-bar i {
  display: block;
  height: 100%;
}
.in-track-bar i.pre {
  background: color-mix(in srgb, var(--danger) 55%, transparent);
}
.in-track-bar i.mid {
  background: color-mix(in srgb, var(--warn) 62%, transparent);
}
.in-track-bar i.post {
  background: color-mix(in srgb, var(--ok) 60%, transparent);
}
.in-marks {
  position: relative;
  height: 30px;
  margin-top: 6px;
}
.in-marks span {
  position: absolute;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 1px;
  white-space: nowrap;
}
.in-marks span:first-child {
  transform: translateX(0);
  align-items: flex-start;
}
.in-marks span:last-child {
  transform: translateX(-100%);
  align-items: flex-end;
}
.in-marks b {
  font-size: 10px;
  font-weight: 500;
  color: var(--text-3);
}
.in-marks em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}

/* 影响 */
.in-sites {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 10px;
}
.in-site {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  padding: 3px 8px;
  border-radius: 20px;
  border: 1px solid var(--line);
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 2%, transparent);
}
.in-site svg {
  width: 11px;
  height: 11px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.8;
}
.in-impact {
  display: flex;
  gap: 16px;
  align-items: stretch;
}
.in-curve {
  flex: 1;
  min-width: 0;
}
.in-curve svg {
  width: 100%;
  height: 72px;
  display: block;
}
.in-curve .fill {
  fill: color-mix(in srgb, var(--danger) 12%, transparent);
}
.in-curve .ln {
  fill: none;
  stroke: var(--danger);
  stroke-width: 1.8;
  stroke-linejoin: round;
}
.in-curve-x {
  display: flex;
  justify-content: space-between;
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
  margin-top: 2px;
}
.in-ifacts {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 0 0 128px;
}
.in-ifacts > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.in-ifacts span {
  font-size: 10px;
  color: var(--text-4);
}
.in-ifacts b {
  font-size: 14px;
  font-weight: 600;
  font-family: var(--font-display);
  letter-spacing: -0.01em;
}
.in-ifacts b.bad {
  color: var(--danger);
}

/* 时间线 */
.in-tl {
  list-style: none;
  margin: 0;
  padding: 0 0 0 18px;
  position: relative;
}
.in-tl::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 8px;
  bottom: 8px;
  width: 1px;
  background: color-mix(in srgb, var(--text) 14%, transparent);
}
.in-tl li {
  position: relative;
  padding-bottom: 14px;
}
.in-tl li:last-child {
  padding-bottom: 0;
}
.in-tl-dot {
  position: absolute;
  left: -18px;
  top: 4px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--surface);
  border: 1.5px solid var(--line-3);
}
.in-tl li.detect .in-tl-dot {
  border-color: var(--info);
  background: var(--info);
}
.in-tl li.alert .in-tl-dot {
  border-color: var(--danger);
  background: var(--danger);
}
.in-tl li.change .in-tl-dot {
  border-color: var(--violet);
  background: var(--violet);
}
.in-tl li.manual .in-tl-dot {
  border-color: var(--accent);
}
.in-tl li.mitigate .in-tl-dot {
  border-color: var(--warn);
  background: var(--warn);
}
.in-tl li.recover .in-tl-dot {
  border-color: var(--ok);
  background: var(--ok);
}
.in-tl-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}
.in-tl-k {
  font-size: 9.5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-3);
}
.in-tl li.alert .in-tl-k {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 10%, transparent);
}
.in-tl li.change .in-tl-k {
  color: var(--violet);
  background: color-mix(in srgb, var(--violet) 11%, transparent);
}
.in-tl li.recover .in-tl-k {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 10%, transparent);
}
.in-tl li.mitigate .in-tl-k {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 11%, transparent);
}
.in-tl-top em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
}
.in-tl-clock {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.in-tl-by {
  font-size: 9.5px;
  color: var(--text-4);
  margin-left: auto;
}
.in-tl-main p {
  margin: 3px 0 0;
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.6;
}
.in-tl-ref {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-top: 3px;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 10px;
  padding: 0;
  cursor: pointer;
}
.in-tl-ref svg {
  width: 10px;
  height: 10px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.in-tl-ref:hover {
  text-decoration: underline;
}

/* 复盘 */
.in-root {
  display: flex;
  gap: 10px;
  padding: 11px 13px;
  border-radius: var(--r-md);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 16%, transparent);
  margin-bottom: 12px;
}
.in-root-k {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: var(--danger);
  flex: 0 0 auto;
  padding-top: 2px;
}
.in-root p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text);
}
.in-whys {
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  padding: 12px 13px;
  background: color-mix(in srgb, var(--text) 2%, transparent);
}
.in-why-h {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-4);
  margin-bottom: 8px;
}
.in-why {
  display: flex;
  gap: 8px;
  padding: 6px 0;
  border-top: 1px solid var(--line);
}
.in-why:first-of-type {
  border-top: 0;
}
.in-why-n {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
  padding-top: 1px;
}
.in-why b {
  display: block;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.5;
}
.in-why p {
  margin: 2px 0 0;
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.55;
}
.in-why-warn {
  margin-top: 9px;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 20%, transparent);
  font-size: 10.5px;
  color: var(--warn);
  line-height: 1.6;
}
.in-goodbad {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 12px;
}
.in-gb {
  border-radius: var(--r-md);
  padding: 11px 13px;
  border: 1px solid var(--line);
}
.in-gb.good {
  background: color-mix(in srgb, var(--ok) 5%, transparent);
  border-color: color-mix(in srgb, var(--ok) 16%, transparent);
}
.in-gb.bad {
  background: color-mix(in srgb, var(--warn) 5%, transparent);
  border-color: color-mix(in srgb, var(--warn) 16%, transparent);
}
.in-gb h5 {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0 0 7px;
  font-size: 10.5px;
  font-weight: 600;
}
.in-gb.good h5 {
  color: var(--ok);
}
.in-gb.bad h5 {
  color: var(--warn);
}
.in-gb h5 svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.in-gb ul {
  margin: 0;
  padding: 0 0 0 13px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.in-gb li {
  font-size: 11px;
  line-height: 1.55;
  color: var(--text-2);
}

/* 行动项 */
.in-acts {
  display: flex;
  flex-direction: column;
  gap: 1px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  overflow: hidden;
}
.in-act {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  background: var(--surface);
  transition: background var(--dur-1);
}
.in-act:hover {
  background: color-mix(in srgb, var(--text) 3%, var(--surface));
}
.in-act.done {
  background: color-mix(in srgb, var(--ok) 3%, var(--surface));
}
.in-act.dropped {
  opacity: 0.6;
}
.in-check {
  width: 17px;
  height: 17px;
  border-radius: 5px;
  border: 1.5px solid var(--line-3);
  background: transparent;
  cursor: pointer;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  margin-top: 1px;
  padding: 0;
  transition: border-color var(--dur-1), background var(--dur-1);
}
.in-check.done {
  background: var(--ok);
  border-color: var(--ok);
}
.in-check.doing {
  border-color: var(--warn);
}
.in-check svg {
  width: 11px;
  height: 11px;
  stroke: var(--accent-ink);
  fill: none;
  stroke-width: 3;
}
.in-half {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background: var(--warn);
}
.in-act-main {
  flex: 1;
  min-width: 0;
}
.in-act-main > b {
  display: block;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.5;
  color: var(--text);
}
.in-act.done .in-act-main > b {
  color: var(--text-3);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 60%, transparent);
}
.in-act-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 3px;
  font-size: 10px;
  color: var(--text-4);
}
.in-due {
  border: 0;
  background: transparent;
  padding: 0;
  font-size: 10px;
  color: var(--text-4);
  cursor: pointer;
  border-bottom: 1px dotted color-mix(in srgb, var(--text-4) 50%, transparent);
}
.in-due.danger {
  color: var(--danger);
  border-bottom-color: color-mix(in srgb, var(--danger) 50%, transparent);
}
.in-due.warn {
  color: var(--warn);
  border-bottom-color: color-mix(in srgb, var(--warn) 50%, transparent);
}
.in-due.muted {
  color: var(--text-3);
}
.in-act-state {
  font-size: 9.5px;
  padding: 1px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-3);
  flex: 0 0 auto;
  margin-top: 1px;
}
.in-act-state.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 11%, transparent);
}
.in-act-state.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 10%, transparent);
}

/* 同因 */
.in-others {
  display: flex;
  flex-direction: column;
  gap: 1px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  overflow: hidden;
}
.in-other {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  background: var(--surface);
  border: 0;
  text-align: left;
  cursor: pointer;
  color: var(--text-2);
}
.in-other:hover {
  background: color-mix(in srgb, var(--text) 4%, var(--surface));
}
.in-other-code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.in-other-t {
  font-size: 11.5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.in-other-m {
  margin-left: auto;
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
  flex: 0 0 auto;
}
.in-other svg {
  width: 12px;
  height: 12px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
  flex: 0 0 auto;
}

.in-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 90px 20px;
  text-align: center;
}
.in-empty svg {
  width: 26px;
  height: 26px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.5;
}
.in-empty b {
  font-size: 13px;
  margin-top: 4px;
}
.in-empty span {
  font-size: 11.5px;
  color: var(--text-3);
  max-width: 300px;
  line-height: 1.6;
}

/* ================= 弹窗 ================= */
.in-form {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.in-form > label,
.in-form2 label {
  font-size: 11px;
  color: var(--text-3);
}
.in-form2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.in-form2 > div {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.in-ta {
  width: 100%;
  resize: vertical;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.6;
  outline: none;
}
.in-ta:focus {
  border-color: color-mix(in srgb, var(--accent) 46%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
.in-ta::placeholder {
  color: var(--text-4);
}
.in-err {
  font-size: 11px;
  color: var(--danger);
}
.in-formhint {
  font-size: 10.5px;
  color: var(--text-4);
  line-height: 1.6;
}
.in-duepick {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
}
.in-duebtn {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-start;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  cursor: pointer;
}
.in-duebtn b {
  font-size: 12px;
  font-weight: 600;
}
.in-duebtn span {
  font-size: 10px;
  color: var(--text-4);
}
.in-duebtn.on {
  border-color: color-mix(in srgb, var(--accent) 46%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
}
.in-duebtn.on b {
  color: var(--accent);
}

/* ================= 响应式 ================= */
@media (max-width: 1180px) {
  .in-split {
    grid-template-columns: 300px minmax(0, 1fr);
  }
  .in-page .kpi-row {
    grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
  }
}
@media (max-width: 980px) {
  .in-page .kpi-row {
    grid-template-columns: 1fr 1fr !important;
  }
}
@media (max-width: 1040px) {
  .in-split {
    grid-template-columns: 1fr;
  }
  .in-list {
    position: static;
  }
  .in-detail {
    display: none;
  }
  .in-split.mobile-detail .in-list {
    display: none;
  }
  .in-split.mobile-detail .in-detail {
    display: block;
  }
  .in-items {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    align-items: start;
  }
  .in-back {
    display: inline-flex;
  }
}
@media (max-width: 720px) {
  .in-impact {
    flex-direction: column;
    gap: 10px;
  }
  .in-ifacts {
    flex-direction: row;
    flex: 1 1 auto;
    gap: 18px;
  }
  .in-goodbad {
    grid-template-columns: 1fr;
  }
  .in-form2 {
    grid-template-columns: 1fr;
  }
  .in-dhead-acts {
    margin-left: 0;
    width: 100%;
    justify-content: flex-end;
    padding-top: 4px;
  }
  .in-dhead h2 {
    font-size: 17px;
  }
  .in-brief {
    flex-wrap: wrap;
    align-items: flex-start;
    position: relative;
    padding-left: 52px;
  }
  .in-brief-ico {
    position: absolute;
    left: 16px;
    top: 14px;
  }
  .in-brief-t {
    width: 100%;
  }
  .in-brief-go {
    margin-left: 0;
  }
}
@media (max-width: 700px) {
  .in-items {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 560px) {
  .in-dhead {
    padding: 14px 14px 12px;
  }
  .in-scroll {
    padding: 14px 14px 20px;
  }
  .in-marks b,
  .in-marks em {
    font-size: 9px;
  }
  .in-mark-sm {
    display: none;
  }
  .in-ifacts b {
    font-size: 13px;
  }
}
</style>
