<template>
  <section class="view is-active" data-view="oncall">
    <TopProgress :active="loading && loadedOnce" />
    <div class="oc-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />自动化 / 值班交接</div>
          <h1>值班与交接</h1>
          <p>
            告警应发送给当前负责人。交接信息若未记录，后续难以追溯。
            本页集中展示当前值班人、交接事项确认状态与超时升级规则。
          </p>
        </div>
        <div class="page-actions">
          <AButton :loading="loading" :disabled="loading" @click="load(true)">
            <RefreshOutline />刷新
          </AButton>
          <AButton :disabled="firstLoading || loadFailed" @click="openSwap">
            <SwapHorizontalOutline />我要换班
          </AButton>
          <AButton :disabled="firstLoading || loadFailed" @click="openSilence">
            <MoonOutline />静默告警
          </AButton>
        </div>
      </div>

      <!-- ============ 结论 ============ -->
      <div
        v-if="firstLoading"
        class="oc-brief oc-brief--mirror"
        aria-busy="true"
        aria-label="正在加载值班结论"
      >
        <span class="sk-b oc-m-bico" />
        <div class="oc-brief-t" style="flex: 1">
          <span class="sk-b oc-m-btitle" />
          <span class="sk-b oc-m-bsub" />
        </div>
        <span class="sk-b oc-m-bbtn" />
      </div>
      <div v-else-if="!loadFailed" class="oc-brief" :class="brief.tone">
        <div class="oc-brief-ico">
          <WarningOutline v-if="brief.tone !== 'calm'" />
          <CheckmarkCircleOutline v-else />
        </div>
        <div class="oc-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button v-if="pending.length" class="btn btn-sm oc-brief-go" @click="focusPending">
          看没接住的 {{ pending.length }} 件<ChevronForwardOutline />
        </button>
      </div>

      <div class="kpi-row">
        <div class="kpi" :class="{ 'kpi-danger': !firstLoading && !loadFailed && alarmStats.unacked > 0 }">
          <div class="l"><NotificationsOutline /><span class="full">今夜告警</span><span class="short">告警</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b oc-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ alarmStats.total }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b oc-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ alarmStats.unacked ? `${alarmStats.unacked} 条还没人认领` : `全部已响应，平均 ${alarmStats.avgAckMin.toFixed(0)} 分` }}</template>
          </div>
        </div>
        <div class="kpi" :class="{ accent: !firstLoading && !loadFailed && !pending.length }">
          <div class="l"><ShieldCheckmarkOutline /><span class="full">告警待认领</span><span class="short">待认领</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b oc-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ pending.length }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b oc-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ pending.length ? `最久的一条 ${atText(Math.max(...pending.map((x) => x.atMinAgo)))}产生` : '近 24 小时告警都已认领' }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><TimeOutline /><span class="full">我的下一班</span><span class="short">下一班</span></div>
          <div class="v tnum oc-kv-sm">
            <span v-if="firstLoading" class="sk-b oc-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ myNext ? hhmm(nextIn) : '—' }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b oc-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ myNext ? `${dayLabel(myNext.offset, now)} ${shiftRangeText(myNext.offset, now)} · ${ROLE_META[myNext.slot.role].label}` : '本周没有排班' }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><CalendarOutline /><span class="full">本周我值班</span><span class="short">本周</span></div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b oc-m-kpi" />
            <template v-else-if="loadFailed">—</template>
            <template v-else>{{ myWeekDays }}<em>天</em></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b oc-m-kpid" />
            <template v-else-if="loadFailed">加载失败，暂未取到</template>
            <template v-else>{{ myWeekDays ? '按班表统计，换班后以最新值班人为准' : '本周不值班，临时事情找在班的人' }}</template>
          </div>
        </div>
      </div>

      <!-- ============ 两栏 ============ -->
      <div class="oc-split">
        <div class="oc-main">
          <template v-if="firstLoading">
            <!-- 现在在班 -->
            <div class="oc-card oc-duty oc-duty--mirror" aria-busy="true" aria-label="正在加载当前在班信息">
              <div class="oc-duty-top">
                <span class="sk-b oc-m-ava" />
                <div class="oc-duty-main">
                  <span class="sk-b oc-m-kicker" />
                  <span class="sk-b oc-m-name" />
                  <span class="sk-b oc-m-sub" />
                </div>
                <div class="oc-duty-clock">
                  <span class="sk-b oc-m-clock" />
                  <span class="sk-b oc-m-clocksub" />
                </div>
              </div>
              <div class="oc-duty-bar oc-m-bar"><span class="sk-b oc-m-progress" /></div>
              <div class="oc-roles">
                <div v-for="n in 3" :key="n" class="oc-role">
                  <span class="sk-b oc-m-avasm" />
                  <div class="oc-role-main">
                    <span class="sk-b oc-m-role" />
                    <span class="sk-b oc-m-rolesub" />
                  </div>
                  <span class="sk-b oc-m-roletag" />
                </div>
              </div>
            </div>

            <!-- 本周排班 -->
            <div class="oc-card oc-week oc-week--mirror" aria-busy="true" aria-label="正在加载本周排班">
              <div class="oc-sec-head">
                <span class="sk-b oc-m-sechead" />
              </div>
              <div class="oc-grid">
                <div class="oc-grid-corner" />
                <div v-for="d in 7" :key="d" class="oc-grid-day">
                  <span class="sk-b oc-m-daylab" />
                  <span class="sk-b oc-m-daysub" />
                </div>
                <template v-for="r in 3" :key="r">
                  <div class="oc-grid-role"><span class="sk-b oc-m-rolelab" /></div>
                  <div v-for="d in 7" :key="r + '-' + d" class="oc-cell oc-cell--mirror">
                    <span class="sk-b oc-m-cell" />
                  </div>
                </template>
              </div>
            </div>

            <!-- 近 24 小时告警 -->
            <div class="oc-card oc-handoff" aria-busy="true" aria-label="正在加载近 24 小时告警">
              <div class="oc-sec-head">
                <span class="sk-b oc-m-sechead" />
              </div>
              <div class="oc-hlist">
                <div v-for="n in 3" :key="n" class="oc-hitem oc-hitem--mirror">
                  <div class="oc-h-top">
                    <span class="sk-b oc-m-kind" />
                    <span class="sk-b oc-m-htitle" />
                    <span class="sk-b oc-m-hack" />
                  </div>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="loadFailed">
            <div class="card empty-state oc-loaderr">
              <WarningOutline />
              <b>值班与交接数据加载失败</b>
              <span>没有取到排班表、待认领告警与静默记录；请检查网络或服务后重试。</span>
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
          </template>

          <template v-else>
          <!-- 现在在班 -->
          <div class="oc-card oc-duty">
            <div class="oc-duty-top">
              <div class="oc-avatar lg" :style="avatarStyle(dutyPrimary?.person)">{{ initial(dutyPrimary?.person?.name) }}</div>
              <div class="oc-duty-main">
                <div class="oc-duty-kicker">
                  <span class="oc-live"><i />现在在班</span>
                  <span class="oc-duty-range">{{ shiftRangeText(currentOffset(now), now) }}</span>
                </div>
                <h2>
                  {{ dutyPrimary ? dutyPrimary.person.name : '没有人在班' }}
                  <em v-if="dutyPrimary?.swapped">替 {{ dutyPrimary.coverFor }}</em>
                </h2>
                <p>{{ dutyPrimary ? dutyPrimary.person.role : '' }} · 本班还剩 {{ fmtDur(remain) }}</p>
              </div>
              <div class="oc-duty-clock">
                <b>{{ clockHM }}</b>
                <span>本班已过 {{ Math.round(progress) }}%</span>
              </div>
            </div>
            <div class="oc-duty-bar"><i :style="{ width: progress + '%' }" /></div>
            <div class="oc-roles">
              <div v-for="s in duty" :key="s.role" class="oc-role" :class="s.role">
                <span class="oc-avatar sm" :style="avatarStyle(s.person)">{{ initial(s.person.name) }}</span>
                <div class="oc-role-main">
                  <b>{{ s.person.name }}<em v-if="s.swapped">替 {{ s.coverFor }}</em></b>
                  <span>{{ ROLE_META[s.role].label }} · {{ ROLE_META[s.role].duty }}</span>
                </div>
                <div class="oc-role-acts">
                  <span class="oc-role-tag">{{ s.role === 'primary' ? '告警先发给 TA' : ROLE_META[s.role].label }}</span>
                </div>
              </div>
            </div>
            <div class="oc-duty-foot">
              <span>下次交接 {{ dayLabel(currentOffset(now) + 1, now) }} 09:00</span>
              <span v-if="leavesToday.length" class="oc-warnline">
                <WarningOutline />{{ leavesToday.map((l) => l.person).join('、') }} 在休假，相关告警已转给 {{ leavesToday.map((l) => l.cover).join('、') }}
              </span>
            </div>
          </div>

          <!-- 本周班次 -->
          <div class="oc-card oc-week">
            <div class="oc-sec-head">
              <h3>本周排班</h3>
              <span class="oc-sec-sub">深色列是今天；描边的是你</span>
            </div>
            <div class="oc-grid">
              <div class="oc-grid-corner" />
              <div
                v-for="d in days"
                :key="d.offset"
                class="oc-grid-day"
                :class="{ today: d.offset === currentOffset(now) }"
              >
                <b>{{ dayLabel(d.offset, now) }}</b>
                <span>{{ dateLabel(d.offset, now) }}</span>
              </div>

              <template v-for="role in roles" :key="role">
                <div class="oc-grid-role">{{ ROLE_META[role].label }}</div>
                <button
                  v-for="d in days"
                  :key="role + d.offset"
                  class="oc-cell"
                  :class="{
                    today: d.offset === currentOffset(now),
                    mine: slotOf(d, role)?.person.name === me.name,
                    swapped: slotOf(d, role)?.swapped,
                    empty: !slotOf(d, role),
                  }"
                  @click="cellClick(d, role)"
                >
                  <span class="oc-avatar xs" :style="avatarStyle(slotOf(d, role)?.person)">{{ initial(slotOf(d, role)?.person?.name) }}</span>
                  <em>{{ slotOf(d, role)?.person.name || '—' }}</em>
                  <i v-if="slotOf(d, role)?.swapped" class="oc-swap-dot" title="替班" />
                </button>
              </template>
            </div>
            <p class="oc-week-note">
              替班标记会一直留在班表上——不是为了让谁难看，是因为「那天其实不是他」这件事，事后查故障时很重要。
            </p>
          </div>

          <!-- 待认领告警 -->
          <div class="oc-card oc-handoff" ref="handoffEl">
            <div class="oc-sec-head">
              <h3>近 24 小时告警 <em>{{ handoff.length }}</em></h3>
              <span class="oc-sec-sub">值班人：{{ handoff[0]?.to || '未排班' }}，未认领的排在最前</span>
            </div>
            <div class="oc-hlist">
              <div
                v-for="h in sortedHandoff"
                :key="h.id"
                class="oc-hitem"
                :class="[h.kind, ackState(h)]"
              >
                <div v-row class="oc-h-top" @click="toggle(h.id)">
                  <span class="oc-kind" :class="h.kind">{{ KIND_META[h.kind].label }}</span>
                  <b class="oc-h-title">{{ h.title }}</b>
                  <span class="oc-ack" :class="ackState(h)">
                    <CheckmarkOutline v-if="ackState(h) === 'ack'" />
                    <WarningOutline v-else />
                    {{ ackSay(h) }}
                  </span>
                  <ChevronDownOutline class="oc-chev" :class="{ open: expanded.has(h.id) }" />
                </div>

                <div v-if="expanded.has(h.id)" class="oc-h-body">
                  <div class="oc-h-row">
                    <span>为什么留给你</span>
                    <p>{{ h.why }}</p>
                  </div>
                  <div v-if="h.risk" class="oc-h-row risk">
                    <span>如果不做会怎样</span>
                    <p>{{ h.risk }}</p>
                  </div>
                  <div class="oc-h-acts">
                    <AButton v-if="h.ref" size="sm" variant="ghost" @click="go(h.ref.path)">
                      {{ h.ref.label }}<ChevronForwardOutline />
                    </AButton>
                    <span class="oc-spacer" />
                    <template v-if="!h.ack">
                      <AButton
                        size="sm"
                        :loading="busy === h.id"
                        :disabled="busy !== 0"
                        @click="nag(h)"
                      >
                        <NotificationsOutline />催办 {{ h.to }}
                      </AButton>
                      <AButton size="sm" variant="danger" :disabled="busy !== 0" @click="askEscalate(h)">
                        <ArrowUpOutline />升级
                      </AButton>
                    </template>
                    <span v-else class="oc-h-done">已认领，不用再管</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </template>
        </div>

        <aside v-if="!loadFailed" class="oc-side">
          <template v-if="firstLoading">
            <div
              v-for="n in 4"
              :key="n"
              class="oc-card oc-card--mirror"
              aria-busy="true"
              aria-label="正在加载值班侧栏"
            >
              <div class="oc-sec-head">
                <span class="sk-b oc-m-sechead" />
              </div>
              <div class="oc-m-slines">
                <span class="sk-b oc-m-sline" />
                <span class="sk-b oc-m-sline" />
                <span class="sk-b oc-m-sline short" />
              </div>
            </div>
          </template>
          <template v-else>
          <!-- 今夜告警 -->
          <div class="oc-card oc-alarms">
            <div class="oc-sec-head">
              <h3>今夜告警</h3>
              <span class="oc-sec-sub">从换班算起</span>
            </div>
            <div class="oc-alist">
              <div v-for="a in alarms" :key="a.id" class="oc-alarm" :class="{ unacked: a.ackMin === undefined }">
                <div class="oc-alarm-top">
                  <span class="oc-alarm-kind">{{ kindLabel(a.kind) }}</span>
                  <b>{{ a.title }}</b>
                </div>
                <p>{{ a.detail }}</p>
                <div class="oc-alarm-foot">
                  <span class="oc-alarm-at">{{ atText(a.atMinAgo) }}</span>
                  <template v-if="a.ackMin !== undefined">
                    <span class="oc-alarm-ok"><CheckmarkOutline />{{ a.by }} · {{ a.ackMin }} 分内响应</span>
                  </template>
                  <template v-else>
                    <span class="oc-alarm-bad"><WarningOutline />无人认领</span>
                    <AButton size="sm" variant="danger" @click="escalateAlarm(a)">立即升级</AButton>
                  </template>
                </div>
              </div>
            </div>
          </div>

          <!-- 升级链 -->
          <div class="oc-card oc-esc">
            <div class="oc-sec-head">
              <h3>升级链</h3>
              <span class="oc-sec-sub">没人接的时候，下一棒是谁</span>
            </div>
            <div class="oc-esc-list">
              <div v-for="(e, i) in escalations" :key="e.level" class="oc-esc-step">
                <div class="oc-esc-no" :class="'lv' + e.level">{{ e.level }}</div>
                <div class="oc-esc-main">
                  <b>{{ e.who }}<em>{{ e.how }}</em></b>
                  <span>{{ e.note }}</span>
                </div>
                <span class="oc-esc-min">{{ e.afterMin }} 分</span>
              </div>
            </div>
            <p class="oc-esc-note">
              升级不是不信任一线，是承认「人可能在开车、在睡觉、在另一个故障里」。规则替你做这个判断。
            </p>
          </div>

          <!-- 告警路由 -->
          <div class="oc-card oc-routes">
            <div class="oc-sec-head">
              <h3>告警发给谁</h3>
              <span class="oc-sec-sub">按类型分，不按心情分</span>
            </div>
            <div class="oc-route-list">
              <div v-for="r in routes" :key="r.kind" class="oc-route">
                <span>{{ r.kind }}</span>
                <em :class="r.to">{{ ROLE_META[r.to].label }}</em>
              </div>
            </div>
            <p class="oc-route-note">凭据与账户类走二线：涉及账户权限，交给二线确认后再动。</p>
          </div>

          <!-- 休假与静默 -->
          <div class="oc-card oc-exc">
            <div class="oc-sec-head">
              <h3>例外</h3>
              <span class="oc-sec-sub">休假与静默</span>
            </div>
            <div v-for="l in leaves" :key="l.person" class="oc-leave">
              <span class="oc-avatar xs" :style="avatarStyle(personByName(l.person))">{{ initial(l.person) }}</span>
              <div class="oc-leave-main">
                <b>{{ l.person }} 休假</b>
                <span>{{ dateLabel(l.fromOffset, now) }} — {{ dateLabel(l.toOffset, now) }} · {{ l.reason }}</span>
              </div>
              <span class="oc-leave-cover">已转给 {{ l.cover }}</span>
            </div>
            <div v-for="s in silences" :key="s.id" class="oc-silence">
              <div class="oc-silence-top">
                <MoonOutline />
                <b>{{ s.target }}</b>
                <span>{{ s.durationMin }} 分钟</span>
              </div>
              <p>{{ s.reason }}</p>
              <div class="oc-silence-foot">
                <span>{{ s.inMin > 0 ? `${Math.round(s.inMin / 60)} 小时后开始` : '已生效' }} · {{ s.by }} 设</span>
                <AButton
                  size="sm"
                  variant="ghost"
                  :loading="extendBusy === s.id"
                  :disabled="extendBusy !== null"
                  @click="extendSilence(s)"
                >
                  延长 30 分
                </AButton>
              </div>
            </div>
            <p class="oc-exc-note">静默期内告警照常记录，只是不推送。它不会让故障消失，只是让你晚点知道。</p>
          </div>
          </template>
        </aside>
      </div>

      <!-- ============ 值班动作 ============ -->
      <div v-if="!loadFailed" class="oc-history">
        <div class="oc-sec-head">
          <h3>最近值班动作</h3>
          <span class="oc-sec-sub">排班、换班、催办、升级、静默的审计记录</span>
        </div>
        <div class="oc-his-list">
          <template v-if="firstLoading">
            <div v-for="n in 3" :key="n" class="oc-his oc-his--mirror" aria-busy="true">
              <span class="sk-b oc-m-histime" />
              <span class="sk-b oc-m-hissum" />
              <span class="sk-b oc-m-hisby" />
            </div>
          </template>
          <template v-else>
            <div v-if="!history.length" class="oc-his">
              <span class="oc-his-at">暂无记录</span>
              <span class="oc-his-who">还没有排班或交接动作，先在班表里安排值班人。</span>
            </div>
            <div v-for="(h, hi) in history" :key="hi" class="oc-his">
              <span class="oc-his-at">{{ atText(h.atMinAgo) }}</span>
              <span class="oc-his-who">{{ h.summary }}</span>
              <span class="oc-his-count">{{ h.by }}</span>
            </div>
          </template>
        </div>
      </div>

      <div class="oc-tip">
        <InformationCircleOutline />
        <span>
          告警本身不落库，按排班表找到当前一线并通过通知日志留下记录；静默期内仍会产生告警，只是不推送，
          到期后下一轮扫描会补上通知。「今夜告警」与告警列表是同一份派生结果。
        </span>
      </div>

      <!-- ============ 换班 ============ -->
      <AppModal
        v-if="modal === 'swap'"
        title="换班"
        subtitle="换班后立即生效，班表保留替班记录"
        :icon="SwapHorizontalOutline"
        :busy="acting"

        @close="modal = null"
      >
        <div class="oc-form" @input="touched = true" @change="touched = true">
          <div class="oc-field">
            <label>换哪一天的班</label>
            <div class="control">
              <select v-model.number="swap.offset">
                <option v-for="d in myDays" :key="d.offset" :value="d.offset">
                  {{ dayLabel(d.offset, now) }} {{ dateLabel(d.offset, now) }} · {{ ROLE_META[mySlotOf(d).role].label }}
                </option>
              </select>
            </div>
          </div>
          <div class="oc-field">
            <label>跟谁换</label>
            <div class="control">
              <select v-model="swap.withWho">
                <option value="">选一个人</option>
                <option v-for="p in members.filter((x) => x.name !== me.name)" :key="p.name" :value="p.name">{{ p.name }} · {{ p.role }}</option>
              </select>
            </div>
          </div>
          <div class="oc-field">
            <label>为什么换</label>
            <div class="control oc-tacontrol"><textarea v-model="swap.reason" rows="3" placeholder="例如：12-09 上午要去客户现场，赶不回来看告警" /></div>
          </div>
          <div v-if="swapHint" class="oc-swap-note" :class="swapHint.tone">
            <InformationCircleOutline />{{ swapHint.text }}
          </div>
          <div v-for="i in swapIssues" :key="i.text" class="oc-issue" :class="i.level">
            <WarningOutline />{{ i.text }}
          </div>
          <p class="oc-hint">换班后班表会立刻标上「替」，通知与告警催办都会跟到接手人。</p>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">取消</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting" @click="doSwap">确认换班</AButton>
        </template>
      </AppModal>

      <!-- ============ 静默 ============ -->
      <AppModal
        v-if="modal === 'silence'"
        title="静默告警"
        subtitle="静默期内仍然记录，只是不推送"
        :icon="MoonOutline"
        :busy="acting"

        @close="modal = null"
      >
        <div class="oc-form" @input="touched = true" @change="touched = true">
          <div class="oc-field">
            <label>静默范围</label>
            <div class="control">
              <select v-model="silence.target">
                <option v-for="opt in silenceOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
          </div>
          <div class="oc-field">
            <label>多久</label>
            <div class="oc-chips">
              <button v-for="m in [30, 60, 120, 180]" :key="m" class="oc-chip" :class="{ on: silence.minutes === m }" @click="silence.minutes = m">
                {{ m }} 分钟
              </button>
            </div>
          </div>
          <div class="oc-field">
            <label>为什么静默</label>
            <div class="control oc-tacontrol"><textarea v-model="silence.reason" rows="3" placeholder="例如：计划内数据库维护，重启期间 CPU 与连接数会短时冲高" /></div>
          </div>
          <div v-if="silence.minutes > 120" class="oc-issue warn">
            <WarningOutline />静默超过 2 小时需负责人确认；长时间静默可能导致告警无法及时发现
          </div>
          <div v-for="i in silenceIssues.filter((x) => x.level === 'error')" :key="i.text" class="oc-issue error">
            <WarningOutline />{{ i.text }}
          </div>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">取消</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting" @click="doSilence">开始静默</AButton>
        </template>
      </AppModal>

      <!-- ============ 升级 ============ -->
      <AppModal
        v-if="modal === 'escalate' && escalateItem"
        title="升级这条告警"
        subtitle="升级会记录对象与时间，并写一条通知日志"
        :icon="ArrowUpOutline"
        tone="warn"
        :busy="acting"

        @close="modal = null"
      >
        <div class="oc-m-main">{{ escalateItem.title }}</div>
        <p class="oc-m-ask">{{ atText(escalateItem.atMinAgo) }}产生的告警，至今还没人认领。升级会把提醒直接记到指定的人名下。</p>
        <div class="oc-field">
          <label>升给</label>
          <div class="control">
            <select v-model="escalateTo">
              <option value="">选一个人</option>
              <option v-for="m in members.filter((x) => x.name !== me.name)" :key="m.name" :value="m.name">{{ m.name }} · {{ m.role }}</option>
            </select>
          </div>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">再等等</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting || !escalateTo" @click="doEscalate">
            {{ `升级给 ${escalateTo || '…'}` }}
          </AButton>
        </template>
      </AppModal>

      <!-- ============ 排班 ============ -->
      <AppModal
        v-if="modal === 'shift'"
        title="安排值班"
        subtitle="按值班日（每天 09:00 换班）生效"
        :icon="CalendarOutline"
        :busy="acting"
        @close="modal = null"
      >
        <div class="oc-form">
          <div class="oc-m-main">{{ dayLabel(shiftDraft.offset, now) }} {{ dateLabel(shiftDraft.offset, now) }} · {{ ROLE_META[shiftDraft.role].label }}</div>
          <div class="oc-field">
            <label>值班人</label>
            <div class="control">
              <select v-model="shiftDraft.username">
                <option value="">选一个人</option>
                <option v-for="m in members" :key="m.name" :value="m.name">{{ m.name }} · {{ m.role }}</option>
              </select>
            </div>
          </div>
          <p class="oc-hint">保存后班表立即更新；当天的告警通知会发给一线值班人。</p>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="acting" @click="modal = null">取消</AButton>
          <AButton variant="primary" :loading="acting" :disabled="acting || !shiftDraft.username" @click="saveShift">
            保存排班
          </AButton>
        </template>
      </AppModal>

    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  ArrowUpOutline,
  CalendarOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronDownOutline,
  ChevronForwardOutline,
  InformationCircleOutline,
  MoonOutline,
  NotificationsOutline,
  RefreshOutline,
  ShieldCheckmarkOutline,
  SwapHorizontalOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  ackSay,
  ackState,
  alarmStat,
  atText,
  currentOffset,
  dateLabel,
  dayLabel,
  fmtDur,
  KIND_META,
  nextShiftOf,
  onDuty,
  pendingOf,
  remainSec,
  ROLE_META,
  shiftBounds,
  shiftProgress,
  shiftRangeText,
  validateSilence,
  validateSwap,
  type Alarm,
  type EscalationStep,
  type HandoffItem,
  type Leave,
  type Person,
  type ShiftDay,
  type ShiftRole,
  type Silence,
} from '../oncall';

const router = useRouter();

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const acting = ref(false);
const busy = ref(0);
const extendBusy = ref<number | null>(null);
const days = ref<ShiftDay[]>([]);
const handoff = ref<HandoffItem[]>([]);
const escalations = ref<EscalationStep[]>([]);
const routes = ref<{ kind: string; to: ShiftRole; note: string }[]>([]);
const leaves = ref<Leave[]>([]);
const silences = ref<Silence[]>([]);
const alarms = ref<Alarm[]>([]);
const history = ref<any[]>([]);
const members = ref<Person[]>([]);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !days.value.length && !firstLoading.value);
const canManage = ref(false);
const me = ref<{ name: string; role: string }>({ name: 'ops', role: '运维' });
const now = ref(new Date());

const expanded = ref<Set<number>>(new Set([2]));
const modal = ref<'swap' | 'silence' | 'escalate' | 'shift' | null>(null);
const touched = ref(false);
const escalateItem = ref<HandoffItem | null>(null);
const escalateTo = ref('');
const handoffEl = ref<HTMLElement | null>(null);

const swap = reactive({ offset: 1, withWho: '', reason: '' });
const shiftDraft = reactive({ offset: 0, role: 'primary' as ShiftRole, username: '' });
const silence = reactive({ target: '证书', minutes: 60, reason: '' });

// 「全部告警」是全局静默，后端只允许管理员设置；普通用户只能按类别静默。
const SILENCE_CATEGORIES = [
  { value: '证书', label: '证书' },
  { value: '解析', label: '域名解析' },
  { value: '解析记录', label: '解析记录' },
  { value: '站点', label: '站点' },
  { value: '任务', label: '任务' },
  { value: '账户', label: '解析账户' },
];
const silenceOptions = computed(() =>
  canManage.value ? [{ value: '全部告警', label: '全部告警' }, ...SILENCE_CATEGORIES] : SILENCE_CATEGORIES,
);

let timer: any = null;

const roles: ShiftRole[] = ['primary', 'secondary', 'lead'];

/* ---------------- 时间 ---------------- */
const curOffset = computed(() => currentOffset(now.value));
const duty = computed(() => onDuty(days.value, now.value));
const dutyPrimary = computed(() => duty.value.find((s) => s.role === 'primary') || null);
const remain = computed(() => remainSec(curOffset.value, now.value));
const progress = computed(() => shiftProgress(curOffset.value, now.value));
const clockHM = computed(() => {
  const d = now.value;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
});

const myNext = computed(() => nextShiftOf(days.value, me.value.name, now.value));
const nextIn = computed(() => {
  if (!myNext.value) return 0;
  const start = shiftBounds(myNext.value.offset, now.value).start;
  return Math.max(0, Math.round((start.getTime() - now.value.getTime()) / 1000));
});
const myWeekDays = computed(() => days.value.filter((d) => d.slots.some((s) => s.person.name === me.value.name)).length);
const myDays = computed(() => days.value.filter((d) => d.slots.some((s) => s.person.name === me.value.name)));

const pending = computed(() => pendingOf(handoff.value));
const sortedHandoff = computed(() => [...handoff.value].sort((a, b) => {
  if (a.ack !== b.ack) return a.ack ? 1 : -1;
  return b.atMinAgo - a.atMinAgo;
}));
const alarmStats = computed(() => alarmStat(alarms.value));
/** 告警类型标签：后端 / mock 按短值归类（解析 / 账户），页面显示为完整术语 */
function kindLabel(k: string) {
  if (k === '解析') return '解析记录';
  if (k === '账户') return '解析账户';
  return k;
}
const leavesToday = computed(() => leaves.value.filter((l) => curOffset.value >= l.fromOffset && curOffset.value <= l.toOffset));

function hhmm(sec: number): string {
  if (sec <= 0) return '进行中';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m`;
}

const brief = computed(() => {
  const p = pending.value;
  const name = dutyPrimary.value?.person.name || '没有人在班';
  if (!p.length) {
    return {
      tone: 'calm',
      title: `${name}${dutyPrimary.value ? ` 在班，还剩 ${fmtDur(remain.value)}` : ''}`,
      sub: handoff.value.length ? `近 24 小时 ${handoff.value.length} 条告警全部已认领。` : '近 24 小时没有需要认领的告警；可以在班表里调整值班人。',
    };
  }
  const worst = p[0];
  return {
    tone: worst.escalatedTo ? 'danger' : 'warn',
    title: `${name}${dutyPrimary.value ? ` 在班，还剩 ${fmtDur(remain.value)}` : ''}。还有 ${p.length} 条告警没人认领`,
    sub: `「${worst.title}」${atText(worst.atMinAgo)}产生${worst.escalatedTo ? `，已升级给 ${worst.escalatedTo}` : '，仍在等待值班人认领'}。告警未被认领不代表问题已解决。`,
  };
});

/* ---------------- 人物辅助 ---------------- */
function initial(name?: string): string {
  if (!name) return '—';
  return /[\u4e00-\u9fa5]/.test(name) ? name.slice(-1) : name.slice(0, 1).toUpperCase();
}

function avatarStyle(p?: Person) {
  if (!p) return {};
  return {
    background: `linear-gradient(140deg, hsl(${p.hue} 52% 42%), hsl(${p.hue + 18} 48% 28%))`,
    color: '#fff',
  };
}

function personByName(name: string): Person | undefined {
  for (const d of days.value) {
    for (const s of d.slots) if (s.person.name === name) return s.person;
  }
  return undefined;
}

const others = computed(() => {
  const seen = new Set<string>([me.value.name]);
  const out: Person[] = [];
  for (const d of days.value) {
    for (const s of d.slots) {
      if (seen.has(s.person.name)) continue;
      seen.add(s.person.name);
      out.push(s.person);
    }
  }
  return out;
});

function slotOf(d: ShiftDay, role: ShiftRole) {
  return d.slots.find((s) => s.role === role);
}

function mySlotOf(d: ShiftDay) {
  return d.slots.find((s) => s.person.name === me.value.name) || { role: 'primary' as ShiftRole, person: { name: me.value.name } as Person };
}

function cellClick(d: ShiftDay, role: ShiftRole) {
  if (!canManage.value) {
    const s = slotOf(d, role);
    appToast.info(s ? `${dayLabel(d.offset, now.value)} ${dateLabel(d.offset, now.value)} · ${ROLE_META[role].label} · ${s.person.name}` : '只有管理员可以调整排班');
    return;
  }
  const s = slotOf(d, role);
  shiftDraft.offset = d.offset;
  shiftDraft.role = role;
  shiftDraft.username = s?.person?.name || '';
  modal.value = 'shift';
}

async function saveShift() {
  if (!shiftDraft.username || acting.value) return;
  const who = shiftDraft.username;
  const day = `${dayLabel(shiftDraft.offset, now.value)} ${dateLabel(shiftDraft.offset, now.value)} · ${ROLE_META[shiftDraft.role].label}`;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/oncall/shift', { ...shiftDraft });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '保存失败');
    modal.value = null;
    await load(true);
    appToast.ok(`已保存排班：${day} · ${who}`);
  } catch (e: any) {
    appToast.error(`保存排班失败（${day}）：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

/* ---------------- 加载 ---------------- */
async function load(force = false, silent = false) {
  if (inflight.value) return;
  inflight.value = true;
  if (!silent) loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/oncall/overview', undefined, { cache: false, force });
    const d = res?.data ?? res;
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    days.value = d?.days || [];
    handoff.value = d?.handoff || [];
    escalations.value = d?.escalations || [];
    routes.value = d?.routes || [];
    leaves.value = d?.leaves || [];
    silences.value = d?.silences || [];
    alarms.value = d?.alarms || [];
    history.value = d?.history || [];
    members.value = d?.members || [];
    canManage.value = !!d?.canManage;
    if (d?.me) me.value = d.me;
    now.value = new Date();
    loadedOnce.value = true;
    loadError.value = false;
    if (swap.offset && !myDays.value.some((x) => x.offset === swap.offset)) {
      swap.offset = myDays.value[0]?.offset ?? 1;
    }
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else if (!silent) {
      appToast.error('刷新失败，当前显示的是上一次的排班与告警');
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

/* ---------------- 交接操作 ---------------- */
function toggle(id: number) {
  const s = new Set(expanded.value);
  if (s.has(id)) s.delete(id);
  else s.add(id);
  expanded.value = s;
}

async function nag(h: HandoffItem) {
  if (busy.value) return;
  busy.value = h.id;
  try {
    const res = await api<any>('POST', '/oncall/nag', { id: h.id });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '操作失败');
    h.nags = (res?.data ?? res)?.nags ?? h.nags + 1;
    appToast.ok(`已催办 ${h.to}：「${h.title}」第 ${h.nags} 次`);
  } catch (e: any) {
    appToast.error(`催办「${h.title}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    busy.value = 0;
  }
}

function askEscalate(h: HandoffItem) {
  escalateItem.value = h;
  const fallback = members.value.find((m) => m.name !== me.value.name && m.name !== h.to)?.name || '';
  escalateTo.value = h.escalatedTo || fallback;
  modal.value = 'escalate';
}

async function doEscalate() {
  if (!escalateItem.value || !escalateTo.value || acting.value) return;
  const item = escalateItem.value;
  const to = escalateTo.value;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/oncall/escalate', { id: item.id, to });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '操作失败');
    item.escalatedTo = to;
    modal.value = null;
    await load(true);
    appToast.ok(`已将「${item.title}」升级给 ${to}`);
  } catch (e: any) {
    appToast.error(`升级「${item.title}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

function focusPending() {
  const first = pending.value[0];
  if (!first) return;
  const s = new Set(expanded.value);
  s.add(first.id);
  expanded.value = s;
  handoffEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------------- 告警 ---------------- */
function escalateAlarm(a: Alarm) {
  const item: HandoffItem = {
    id: a.id,
    kind: 'watch',
    title: a.title,
    why: a.detail,
    risk: '',
    from: '系统',
    to: dutyPrimary.value?.person.name || '未排班',
    atMinAgo: a.atMinAgo,
    ack: false,
    escalateAfterMin: escalations.value[0]?.afterMin || 5,
    nags: 0,
    ref: { label: '告警中心', path: '/v2/alerts' },
  };
  askEscalate(item);
}

/* ---------------- 换班 ---------------- */
function openSwap() {
  swap.offset = myDays.value[0]?.offset ?? 1;
  swap.withWho = '';
  swap.reason = '';
  touched.value = false;
  modal.value = 'swap';
}

const swapHint = computed(() => {
  if (!swap.withWho) return null;
  const day = days.value.find((d) => d.offset === swap.offset);
  const mine = day?.slots.find((s) => s.person.name === me.value.name);
  const theirs = day?.slots.find((s) => s.person.name === swap.withWho);
  const myRole = mine ? ROLE_META[mine.role].label : '—';
  if (theirs) {
    return {
      tone: theirs.role === 'lead' ? 'warn' : '',
      text: `互换后你顶「${ROLE_META[theirs.role].label}」的班，对方顶你的「${myRole}」。${theirs.role === 'lead' ? '负责人需负责停机决策与对外沟通，请确认可承担该职责。' : ''}`,
    };
  }
  return {
    tone: 'warn',
    text: `${swap.withWho} 当天不值班，只会顶你的「${myRole}」，没有回换——你这一天的班就交出去了。`,
  };
});

const swapIssues = computed(() =>
  touched.value
    ? validateSwap({ withWho: swap.withWho, offset: swap.offset, reason: swap.reason }, days.value, me.value.name)
    : [],
);

async function doSwap() {
  if (acting.value) return;
  touched.value = true;
  if (swapIssues.value.some((i) => i.level === 'error')) return;
  const withWho = swap.withWho;
  const day = `${dayLabel(swap.offset, now.value)} ${dateLabel(swap.offset, now.value)}`;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/oncall/swap', { withWho, offset: swap.offset, reason: swap.reason });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '提交失败');
    modal.value = null;
    await load(true);
    appToast.ok(`已换班：${day} 与 ${withWho} 互换`);
  } catch (e: any) {
    appToast.error(`换班失败（${day}）：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

/* ---------------- 静默 ---------------- */
function openSilence() {
  silence.target = canManage.value ? '全部告警' : '证书';
  silence.minutes = 60;
  silence.reason = '';
  touched.value = false;
  modal.value = 'silence';
}

const silenceIssues = computed(() =>
  touched.value ? validateSilence(silence.minutes, silence.reason) : [],
);

async function doSilence() {
  if (acting.value) return;
  touched.value = true;
  if (silenceIssues.value.some((i) => i.level === 'error')) return;
  const target = silence.target;
  const minutes = silence.minutes;
  acting.value = true;
  try {
    const res = await api<any>('POST', '/oncall/silence', { ...silence });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '提交失败');
    modal.value = null;
    await load(true);
    appToast.ok(`已静默「${target}」${minutes} 分钟，期间告警仍会记录`);
  } catch (e: any) {
    appToast.error(`静默「${target}」失败：${e?.message || '请稍后重试'}`);
  } finally {
    acting.value = false;
  }
}

async function extendSilence(s: Silence) {
  if (extendBusy.value !== null) return;
  extendBusy.value = s.id;
  try {
    const res = await api<any>('POST', '/oncall/silence/extend', { id: s.id });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '操作失败');
    s.durationMin = res?.data?.durationMin ?? s.durationMin + 30;
    s.extended = res?.data?.extended ?? s.extended + 1;
    appToast.ok(`已把「${s.target}」的静默延长 30 分钟`);
  } catch (e: any) {
    appToast.error(`延长「${s.target}」的静默失败：${e?.message || '请稍后重试'}`);
  } finally {
    extendBusy.value = null;
  }
}

/* ---------------- 其他 ---------------- */


function go(path: string) {
  router.push(path);
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && modal.value) modal.value = null;
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  load();
  timer = setInterval(() => {
    now.value = new Date();
  }, 20000);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  clearInterval(timer);
});
</script>

<style scoped>
.oc-role-tag { font-size: 11px; color: var(--text-3); white-space: nowrap; }
.oc-page { padding-bottom: 40px; }

/* ---------------- 结论 ---------------- */
.oc-brief {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 16px; margin-bottom: 16px;
  border: 1px solid var(--line); border-radius: var(--r-md);
  background: var(--surface); box-shadow: var(--shadow-sm);
}
.oc-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 28%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--warn) 8%, var(--surface)), var(--surface) 64%);
}
.oc-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--danger) 9%, var(--surface)), var(--surface) 64%);
}
.oc-brief-ico {
  width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, currentColor 12%, transparent);
  color: var(--accent);
}
.oc-brief.warn .oc-brief-ico { color: var(--warn); }
.oc-brief.danger .oc-brief-ico { color: var(--danger); }
.oc-brief-ico svg { width: 16px; height: 16px; }
.oc-brief-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.oc-brief-t b { font-size: 13px; font-weight: 500; line-height: 1.5; }
.oc-brief-t span { font-size: 11.5px; color: var(--text-3); line-height: 1.55; }
.oc-brief-go { flex: 0 0 auto; }

.kpi .v em { font-style: normal; font-size: 12px; color: var(--text-3); margin-left: 3px; }
.kpi .l .short { display: none; }
.oc-kv-sm { font-size: 19px !important; line-height: 1.35; letter-spacing: -.01em; }

/* ---------------- 两栏 ---------------- */
.oc-split { display: grid; grid-template-columns: 1.55fr 1fr; gap: 12px; align-items: start; }
.oc-main, .oc-side { min-width: 0; display: flex; flex-direction: column; gap: 12px; }

.oc-card {
  border: 1px solid var(--line); border-radius: var(--r-lg);
  background: var(--surface); box-shadow: var(--shadow-sm);
  overflow: hidden;
}
.oc-sec-head { display: flex; align-items: baseline; gap: 10px; padding: 13px 16px 10px; flex-wrap: wrap; }
.oc-sec-head h3 { margin: 0; font-size: 12.5px; font-weight: 500; }
.oc-sec-head h3 em {
  font-style: normal; font-size: 10px; color: var(--text-4);
  font-family: var(--font-mono); margin-left: 4px;
}
.oc-sec-sub { font-size: 10px; color: var(--text-4); flex: 1; min-width: 0; }

/* ---------------- 头像 ---------------- */
.oc-avatar {
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%; flex: 0 0 auto; color: #fff;
  font-family: var(--font-display); font-weight: 600;
  box-shadow: 0 0 0 1px color-mix(in srgb, #fff 8%, transparent) inset;
}
.oc-avatar.lg { width: 52px; height: 52px; font-size: 20px; }
.oc-avatar.sm { width: 26px; height: 26px; font-size: 11px; }
.oc-avatar.xs { width: 20px; height: 20px; font-size: 9px; }

/* ---------------- 现在在班 ---------------- */
.oc-duty {
  position: relative;
  background:
    radial-gradient(120% 130% at 0 0, color-mix(in srgb, var(--accent) 9%, transparent), transparent 60%),
    var(--surface);
}
.oc-duty-top { display: flex; align-items: center; gap: 14px; padding: 16px 18px 12px; }
.oc-duty-main { flex: 1; min-width: 0; }
.oc-duty-kicker { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.oc-live {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 9.5px; letter-spacing: .06em; color: var(--ok);
  border: 1px solid color-mix(in srgb, var(--ok) 32%, transparent);
  background: color-mix(in srgb, var(--ok) 10%, transparent);
  border-radius: 5px; padding: 1px 6px;
}
.oc-live i {
  width: 5px; height: 5px; border-radius: 50%; background: var(--ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 16%, transparent);
  animation: ocPulse 2.4s ease-in-out infinite;
}
@keyframes ocPulse { 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--ok) 0%, transparent); } }
.oc-duty-range { font-size: 9.5px; color: var(--text-4); font-family: var(--font-mono); }

.oc-duty-main h2 {
  margin: 6px 0 0; font-family: var(--font-display); font-size: 24px;
  font-weight: 600; letter-spacing: -.02em; line-height: 1.2;
  display: flex; align-items: baseline; gap: 8px;
}
.oc-duty-main h2 em {
  font-style: normal; font-size: 10px; font-weight: 400; color: var(--warn);
  border: 1px solid color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border-radius: 4px; padding: 1px 5px; letter-spacing: 0;
}
.oc-duty-main p { margin: 3px 0 0; font-size: 11.5px; color: var(--text-3); }

.oc-duty-clock { flex: 0 0 auto; text-align: right; }
.oc-duty-clock b {
  display: block; font-family: var(--font-mono); font-size: 22px;
  font-weight: 500; letter-spacing: -.02em; color: var(--text-2);
}
.oc-duty-clock span { display: block; font-size: 9px; color: var(--text-4); margin-top: 1px; }

.oc-duty-bar {
  height: 3px; margin: 0 18px; border-radius: 2px; overflow: hidden;
  background: color-mix(in srgb, var(--text-4) 20%, transparent);
}
.oc-duty-bar i {
  display: block; height: 100%; border-radius: 2px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 60%, transparent), var(--accent));
  transition: width 1s linear;
}

.oc-roles { display: flex; flex-direction: column; padding: 10px 10px 4px; }
.oc-role {
  display: flex; align-items: center; gap: 9px;
  padding: 8px 8px; border-radius: 9px;
}
.oc-role:hover { background: var(--surface-2); }
.oc-role-main { flex: 1; min-width: 0; }
.oc-role-main b { display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 500; }
.oc-role-main b em {
  font-style: normal; font-size: 8.5px; color: var(--text-4);
  border: 1px solid var(--line); border-radius: 3px; padding: 0 3px;
}
.oc-role-main span {
  display: block; margin-top: 1px; font-size: 10px; color: var(--text-4);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.oc-role-acts { display: flex; gap: 2px; flex: 0 0 auto; }
.oc-ico {
  width: 26px; height: 26px; border-radius: 7px; border: 1px solid transparent;
  background: transparent; color: var(--text-4); cursor: pointer;
  display: flex; align-items: center; justify-content: center;
}
.oc-ico:hover { background: var(--surface-3); color: var(--text-2); border-color: var(--line); }
.oc-ico svg { width: 13px; height: 13px; }

.oc-duty-foot {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
  padding: 9px 18px 11px; border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 45%, transparent);
  font-size: 10px; color: var(--text-4);
}
.oc-warnline { display: inline-flex; align-items: center; gap: 5px; color: var(--warn); }
.oc-warnline svg { width: 12px; height: 12px; }

/* ---------------- 本周排班 ---------------- */
.oc-grid {
  display: grid;
  grid-template-columns: 58px repeat(7, minmax(0, 1fr));
  gap: 1px; padding: 0 12px;
  background: var(--line);
  border-top: 1px solid var(--line); border-bottom: 1px solid var(--line);
}
.oc-grid-corner { background: var(--surface); }
.oc-grid-day {
  background: var(--surface); padding: 7px 4px 6px; text-align: center;
  display: flex; flex-direction: column; gap: 1px;
}
.oc-grid-day b { font-size: 10px; font-weight: 500; color: var(--text-3); }
.oc-grid-day span { font-size: 9px; color: var(--text-4); font-family: var(--font-mono); }
.oc-grid-day.today { background: color-mix(in srgb, var(--accent) 9%, var(--surface)); }
.oc-grid-day.today b { color: var(--accent); }

.oc-grid-role {
  background: var(--surface); display: flex; align-items: center;
  padding: 0 8px; font-size: 9.5px; color: var(--text-4);
}

.oc-cell {
  position: relative; background: var(--surface); border: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 3px; padding: 7px 2px; cursor: pointer; font-family: inherit;
  transition: background var(--dur-1);
}
.oc-cell:hover { background: var(--surface-2); }
.oc-cell.today { background: color-mix(in srgb, var(--accent) 6%, var(--surface)); }
.oc-cell em {
  font-style: normal; font-size: 9.5px; color: var(--text-3);
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.oc-cell.mine { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 46%, transparent); }
.oc-cell.mine em { color: var(--accent); font-weight: 500; }
.oc-cell.swapped .oc-avatar { opacity: .82; }
.oc-swap-dot {
  position: absolute; top: 5px; right: 5px; width: 5px; height: 5px;
  border-radius: 50%; background: var(--warn);
}
.oc-week-note {
  margin: 9px 16px 12px; font-size: 10px; color: var(--text-4); line-height: 1.6;
}

/* ---------------- 交接 ---------------- */
.oc-hlist { display: flex; flex-direction: column; gap: 8px; padding: 0 12px 12px; }
.oc-hitem {
  position: relative; border: 1px solid var(--line); border-radius: 11px;
  background: var(--surface-2); overflow: hidden;
}
.oc-hitem::before {
  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 2px;
  background: var(--text-4);
}
.oc-hitem.watch::before { background: var(--info); }
.oc-hitem.todo::before { background: var(--warn); }
.oc-hitem.incident::before { background: var(--danger); }
.oc-hitem.change::before { background: var(--violet); }
.oc-hitem.overdue {
  border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
  background: color-mix(in srgb, var(--danger) 4%, var(--surface-2));
}
.oc-hitem.wait { border-color: color-mix(in srgb, var(--warn) 24%, var(--line)); }

.oc-h-top {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 11px; cursor: pointer; min-width: 0;
}
.oc-kind {
  flex: 0 0 auto; font-size: 9px; padding: 1px 5px; border-radius: 4px;
  border: 1px solid var(--line-2); color: var(--text-3);
}
.oc-kind.watch { color: var(--info); border-color: color-mix(in srgb, var(--info) 30%, transparent); }
.oc-kind.todo { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); }
.oc-kind.incident { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 30%, transparent); }
.oc-kind.change { color: var(--violet); border-color: color-mix(in srgb, var(--violet) 30%, transparent); }

.oc-h-title {
  flex: 1; min-width: 0; font-size: 11.5px; font-weight: 500; line-height: 1.45;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.oc-ack {
  flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px;
  font-size: 9.5px; font-family: var(--font-mono); white-space: nowrap;
}
.oc-ack svg { width: 11px; height: 11px; }
.oc-ack.ack { color: var(--ok); }
.oc-ack.wait { color: var(--warn); }
.oc-ack.overdue { color: var(--danger); }
.oc-chev {
  width: 12px; height: 12px; flex: 0 0 auto; color: var(--text-4);
  transition: transform var(--dur-2) var(--ease);
}
.oc-chev.open { transform: rotate(180deg); }

.oc-h-body { padding: 0 11px 11px 19px; }
.oc-h-row { display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 8px; padding: 5px 0; }
.oc-h-row > span { font-size: 9.5px; color: var(--text-4); padding-top: 1px; }
.oc-h-row p { margin: 0; font-size: 10.5px; color: var(--text-2); line-height: 1.65; }
.oc-h-row.risk p {
  color: var(--text-2); padding-left: 8px; border-left: 2px solid color-mix(in srgb, var(--warn) 45%, transparent);
}
.oc-h-acts { display: flex; align-items: center; gap: 6px; margin-top: 7px; flex-wrap: wrap; }
.oc-h-acts .btn { height: 28px; }
.oc-h-acts svg { width: 12px; height: 12px; }
.oc-spacer { flex: 1; }
.oc-h-done { font-size: 10px; color: var(--text-4); }

/* ---------------- 告警 ---------------- */
.oc-alist { display: flex; flex-direction: column; gap: 7px; padding: 0 10px 10px; }
.oc-alarm {
  padding: 9px 10px; border-radius: 9px;
  border: 1px solid var(--line); background: var(--surface-2);
}
.oc-alarm.unacked {
  border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
  background: color-mix(in srgb, var(--danger) 5%, var(--surface-2));
}
.oc-alarm-top { display: flex; align-items: center; gap: 6px; }
.oc-alarm-kind {
  flex: 0 0 auto; font-size: 8.5px; color: var(--text-4);
  border: 1px solid var(--line); border-radius: 3px; padding: 0 4px;
}
.oc-alarm-top b { flex: 1; min-width: 0; font-size: 11px; font-weight: 500; line-height: 1.4; }
.oc-alarm p { margin: 4px 0 0; font-size: 10px; color: var(--text-3); line-height: 1.55; }
.oc-alarm-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
.oc-alarm-at { font-size: 9px; color: var(--text-4); font-family: var(--font-mono); }
.oc-alarm-ok { display: inline-flex; align-items: center; gap: 3px; font-size: 9px; color: var(--ok); }
.oc-alarm-bad { display: inline-flex; align-items: center; gap: 3px; font-size: 9px; color: var(--danger); }
.oc-alarm-foot svg { width: 10px; height: 10px; }
.oc-alarm-foot .btn { height: 24px; padding: 0 7px; font-size: 10px; margin-left: auto; }

/* ---------------- 升级链 ---------------- */
.oc-esc-list { display: flex; flex-direction: column; padding: 0 12px; }
.oc-esc-step { position: relative; display: flex; align-items: flex-start; gap: 9px; padding: 7px 0 11px; }
.oc-esc-step::before {
  content: ''; position: absolute; left: 10px; top: 27px; bottom: 0; width: 1px;
  background: color-mix(in srgb, var(--text-4) 32%, transparent);
}
.oc-esc-step:last-child::before { display: none; }
.oc-esc-no {
  width: 21px; height: 21px; border-radius: 6px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  font-size: 9.5px; font-family: var(--font-mono);
  border: 1px solid var(--line-2); color: var(--text-3); background: var(--surface);
}
.oc-esc-no.lv1 { color: var(--info); border-color: color-mix(in srgb, var(--info) 34%, transparent); }
.oc-esc-no.lv2 { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 34%, transparent); }
.oc-esc-no.lv3 { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 34%, transparent); }
.oc-esc-main { flex: 1; min-width: 0; }
.oc-esc-main b { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 500; flex-wrap: wrap; }
.oc-esc-main b em {
  font-style: normal; font-size: 9px; color: var(--text-4);
  border: 1px solid var(--line); border-radius: 3px; padding: 0 4px;
}
.oc-esc-main span { display: block; margin-top: 2px; font-size: 9.5px; color: var(--text-4); line-height: 1.55; }
.oc-esc-min { flex: 0 0 auto; font-size: 9px; color: var(--text-4); font-family: var(--font-mono); padding-top: 2px; }
.oc-esc-note {
  margin: 2px 16px 13px; padding-top: 9px; border-top: 1px solid var(--line);
  font-size: 10px; color: var(--text-4); line-height: 1.65;
}

/* ---------------- 路由 ---------------- */
.oc-route-list { display: flex; flex-direction: column; padding: 0 12px; }
.oc-route {
  display: flex; align-items: center; gap: 8px;
  padding: 6px 0; border-bottom: 1px solid var(--line); font-size: 10.5px;
}
.oc-route:last-child { border-bottom: 0; }
.oc-route > span { flex: 1; min-width: 0; color: var(--text-2); }
.oc-route em {
  flex: 0 0 auto; font-style: normal; font-size: 9px; padding: 1px 6px; border-radius: 4px;
  border: 1px solid var(--line-2); color: var(--text-3);
}
.oc-route em.primary { color: var(--info); border-color: color-mix(in srgb, var(--info) 30%, transparent); }
.oc-route em.secondary { color: var(--violet); border-color: color-mix(in srgb, var(--violet) 30%, transparent); }
.oc-route em.lead { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, transparent); }
.oc-route-note {
  margin: 8px 16px 12px; font-size: 9.5px; color: var(--text-4); line-height: 1.6;
}

/* ---------------- 例外 ---------------- */
.oc-leave {
  display: flex; align-items: center; gap: 8px;
  margin: 0 10px 7px; padding: 8px 9px;
  border: 1px dashed var(--line-2); border-radius: 9px;
}
.oc-leave-main { flex: 1; min-width: 0; }
.oc-leave-main b { display: block; font-size: 10.5px; font-weight: 500; }
.oc-leave-main span { display: block; margin-top: 1px; font-size: 9px; color: var(--text-4); }
.oc-leave-cover { flex: 0 0 auto; font-size: 9px; color: var(--warn); }

.oc-silence {
  margin: 0 10px 8px; padding: 9px 10px; border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--violet) 24%, var(--line));
  background: color-mix(in srgb, var(--violet) 5%, var(--surface-2));
}
.oc-silence-top { display: flex; align-items: center; gap: 6px; }
.oc-silence-top svg { width: 12px; height: 12px; color: var(--violet); flex: 0 0 auto; }
.oc-silence-top b {
  flex: 1; min-width: 0; font-size: 10.5px; font-weight: 500;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.oc-silence-top span { flex: 0 0 auto; font-size: 9px; color: var(--text-4); font-family: var(--font-mono); }
.oc-silence p { margin: 4px 0 0; font-size: 9.5px; color: var(--text-3); line-height: 1.55; }
.oc-silence-foot { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
.oc-silence-foot > span { flex: 1; font-size: 9px; color: var(--text-4); }
.oc-silence-foot .btn { height: 24px; padding: 0 7px; font-size: 10px; }
.oc-exc-note {
  margin: 4px 16px 13px; padding-top: 9px; border-top: 1px solid var(--line);
  font-size: 9.5px; color: var(--text-4); line-height: 1.65;
}

/* ---------------- 历史 ---------------- */
.oc-history { margin-top: 22px; }
.oc-history .oc-sec-head { padding: 0 2px 8px; }
.oc-his-list { border: 1px solid var(--line); border-radius: var(--r-md); overflow: hidden; background: var(--surface); }
.oc-his {
  display: grid; grid-template-columns: 76px 1fr 54px 88px;
  gap: 10px; align-items: center; padding: 8px 14px;
  font-size: 10.5px; border-bottom: 1px solid var(--line);
}
.oc-his:last-child { border-bottom: 0; }
.oc-his-at { color: var(--text-4); font-size: 9.5px; font-family: var(--font-mono); }
.oc-his-who { color: var(--text-2); }
.oc-his-count { color: var(--text-4); font-family: var(--font-mono); }
.oc-his-un { color: var(--text-4); font-size: 10px; text-align: right; }
.oc-his-un.bad { color: var(--danger); }

.oc-tip {
  display: flex; gap: 8px; margin-top: 18px; padding: 11px 14px;
  border: 1px dashed var(--line-2); border-radius: var(--r-md);
  font-size: 11px; color: var(--text-3); line-height: 1.65;
}
.oc-tip svg { width: 14px; height: 14px; flex: 0 0 auto; margin-top: 1px; color: var(--text-4); }

/* ---------------- 表单 ---------------- */
.oc-form { display: flex; flex-direction: column; }
.oc-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
.oc-field label { font-size: 10px; color: var(--text-4); }
.oc-field .control {
  display: flex; align-items: center; padding: 0 10px;
  border: 1px solid var(--line); border-radius: 9px; background: var(--surface-2);
}
.oc-field .control:focus-within { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
.oc-field .control input, .oc-field .control select, .oc-field .control textarea {
  border: 0; background: transparent; outline: none; color: var(--text);
  font-size: 12.5px; font-family: inherit; width: 100%; padding: 8px 0;
}
.oc-field .control select { cursor: pointer; }
.oc-tacontrol { align-items: stretch !important; padding: 8px 11px !important; }
.oc-tacontrol textarea { resize: vertical; line-height: 1.65; min-height: 52px; }

.oc-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.oc-chip {
  padding: 6px 10px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface-2);
  color: var(--text-3); font-size: 11px; font-family: inherit;
}
.oc-chip.on {
  color: var(--text); border-color: color-mix(in srgb, var(--accent) 42%, var(--line));
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
}
.oc-issue {
  display: flex; gap: 7px; align-items: flex-start;
  padding: 8px 10px; margin-bottom: 6px; border-radius: 8px;
  font-size: 10.5px; line-height: 1.55;
}
.oc-issue.error { color: var(--danger); border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent); background: color-mix(in srgb, var(--danger) 6%, var(--surface-2)); }
.oc-issue.warn { color: var(--warn); border: 1px solid color-mix(in srgb, var(--warn) 24%, transparent); background: color-mix(in srgb, var(--warn) 5%, var(--surface-2)); }
.oc-issue svg { width: 12px; height: 12px; flex: 0 0 auto; margin-top: 1px; }
.oc-hint { margin: 2px 0 0; font-size: 9.5px; color: var(--text-4); line-height: 1.6; }
.oc-swap-note {
  display: flex; gap: 7px; align-items: flex-start;
  padding: 8px 10px; margin-bottom: 8px; border-radius: 8px;
  font-size: 10.5px; line-height: 1.6; color: var(--text-3);
  border: 1px solid var(--line); background: var(--surface-2);
}
.oc-swap-note.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 24%, transparent); background: color-mix(in srgb, var(--warn) 5%, var(--surface-2)); }
.oc-swap-note svg { width: 12px; height: 12px; flex: 0 0 auto; margin-top: 1px; }

.oc-m-main { font-size: 13px; font-weight: 500; line-height: 1.55; margin-bottom: 8px; }
.oc-m-ask { margin: 0 0 12px; font-size: 11px; color: var(--text-3); line-height: 1.65; }

/* ---------------- 首屏镜像骨架 / 错误态 ---------------- */
.oc-brief--mirror { color: var(--text-3); }
.oc-m-bico { width: 30px; height: 30px; border-radius: 9px; flex: 0 0 auto; }
.oc-m-btitle { display: block; width: 40%; height: 12px; border-radius: 6px; }
.oc-m-bsub { display: block; width: 66%; height: 9px; margin-top: 4px; }
.oc-m-bbtn { width: 108px; height: 26px; border-radius: 8px; flex: 0 0 auto; }
.oc-m-kpi { display: inline-block; width: 52px; height: 21px; border-radius: 6px; vertical-align: middle; }
.oc-m-kpid { display: block; width: 74%; height: 9px; border-radius: 5px; margin-top: 1px; }
.oc-duty--mirror .oc-duty-bar { background: transparent; }
.oc-m-bar { margin-top: 2px; }
.oc-m-progress { display: block; width: 38%; height: 100%; border-radius: 2px; }
.oc-m-ava { width: 52px; height: 52px; border-radius: 50%; flex: 0 0 auto; }
.oc-m-kicker { display: block; width: 132px; height: 10px; border-radius: 5px; }
.oc-m-name { display: block; width: 168px; height: 20px; border-radius: 7px; margin-top: 9px; }
.oc-m-sub { display: block; width: 210px; height: 10px; border-radius: 5px; margin-top: 7px; }
.oc-m-clock { display: block; width: 64px; height: 20px; border-radius: 6px; margin-left: auto; }
.oc-m-clocksub { display: block; width: 84px; height: 8px; border-radius: 4px; margin-top: 5px; margin-left: auto; }
.oc-m-avasm { width: 26px; height: 26px; border-radius: 50%; flex: 0 0 auto; }
.oc-m-role { display: block; width: 42%; height: 11px; border-radius: 5px; }
.oc-m-rolesub { display: block; width: 68%; height: 8px; border-radius: 4px; margin-top: 4px; }
.oc-m-roletag { width: 54px; height: 18px; border-radius: 6px; flex: 0 0 auto; }
.oc-m-sechead { display: inline-block; width: 112px; height: 12px; border-radius: 6px; }
.oc-m-daylab { display: block; width: 60%; height: 10px; border-radius: 5px; }
.oc-m-daysub { display: block; width: 76%; height: 8px; border-radius: 4px; margin-top: 3px; }
.oc-m-rolelab { display: block; width: 60%; height: 10px; border-radius: 5px; }
.oc-cell--mirror { cursor: default; background: transparent; border: 1px dashed color-mix(in srgb, var(--text) 10%, transparent); }
.oc-m-cell { width: 72%; height: 14px; border-radius: 5px; }
.oc-m-kind { width: 38px; height: 16px; border-radius: 5px; flex: 0 0 auto; }
.oc-m-htitle { flex: 1; height: 12px; border-radius: 6px; max-width: 52%; }
.oc-m-hack { width: 74px; height: 16px; border-radius: 5px; flex: 0 0 auto; }
.oc-hitem--mirror { cursor: default; }
.oc-m-slines { padding: 2px 14px 12px; }
.oc-m-sline { display: block; height: 10px; border-radius: 5px; margin-top: 8px; }
.oc-m-sline.short { width: 62%; }
.oc-card--mirror .oc-sec-head { padding-bottom: 4px; }
.oc-his--mirror { cursor: default; }
.oc-m-histime { width: 48px; height: 10px; border-radius: 5px; flex: 0 0 auto; }
.oc-m-hissum { flex: 1; height: 10px; border-radius: 5px; }
.oc-m-hisby { width: 40px; height: 10px; border-radius: 5px; flex: 0 0 auto; }
.oc-loaderr { border-radius: var(--r-lg); box-shadow: var(--shadow-sm); padding: 46px 20px; }
.oc-loaderr svg { width: 26px; height: 26px; stroke: var(--warn); fill: none; stroke-width: 1.5; opacity: .85; }
.oc-loaderr b { font-size: 13.5px; color: var(--text); }
.oc-loaderr span { font-size: 12px; color: var(--text-3); line-height: 1.6; max-width: 420px; }

/* ---------------- 响应式 ---------------- */
@container (max-width: 1180px) {
  .oc-split { grid-template-columns: 1fr; }
  .oc-side { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .oc-exc { grid-column: 1 / -1; }
}

@container (max-width: 900px) {
  .oc-side { grid-template-columns: 1fr; }
  .oc-exc { grid-column: auto; }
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
  .oc-kv-sm { font-size: 14px !important; }
  .oc-brief { align-items: flex-start; }
  .oc-brief-t span { white-space: normal; }
  .oc-brief-go { display: none; }
  .oc-duty-top { padding: 13px 13px 10px; gap: 11px; }
  .oc-duty-main h2 { font-size: 20px; }
  .oc-duty-clock b { font-size: 18px; }
  .oc-duty-bar { margin: 0 13px; }
  .oc-duty-foot { padding: 8px 13px 10px; }
  .oc-grid { grid-template-columns: 46px repeat(7, minmax(0, 1fr)); padding: 0 6px; }
  .oc-grid-role { padding: 0 5px; }
  .oc-cell em { font-size: 8.5px; }
  .oc-h-row { grid-template-columns: 74px minmax(0, 1fr); }
  .oc-his { grid-template-columns: 70px 1fr 46px; }
  .oc-his-un { display: none; }
}

@container (max-width: 520px) {
  .oc-duty-top { flex-wrap: wrap; }
  .oc-duty-main { flex: 1 1 calc(100% - 64px); }
  .oc-duty-clock { flex: 1 1 100%; text-align: left; display: flex; align-items: baseline; gap: 8px; }
  .oc-duty-clock span { margin-top: 0; }
  .oc-grid { grid-template-columns: 34px repeat(7, minmax(0, 1fr)); padding: 0 4px; }
  .oc-grid-day b { font-size: 9px; }
  .oc-grid-day span { font-size: 8px; }
  .oc-grid-role { font-size: 8.5px; padding: 0 3px; }
  .oc-cell { padding: 6px 1px; }
  .oc-cell em { font-size: 8px; }
  .oc-cell .oc-avatar { width: 17px; height: 17px; font-size: 8px; }
  .oc-hlist { padding: 0 8px 10px; }
  .oc-h-top { padding: 9px 9px; gap: 6px; }
  .oc-h-title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .oc-ack { font-size: 8.5px; }
  .oc-h-body { padding: 0 9px 9px 15px; }
  .oc-h-row { grid-template-columns: 1fr; gap: 2px; }
  .oc-alist { padding: 0 8px 8px; }
  .oc-his { padding: 8px 10px; }
}
</style>
