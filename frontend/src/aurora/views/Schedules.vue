<template>
  <section class="view is-active" data-view="schedules">
    <TopProgress :active="loading && loaded" />
    <div class="sc-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Automation / Scheduled Changes</div>
          <h1>定时变更</h1>
          <p>
            定时任务会在没人看着的时候改线上解析。所以这一页不只回答「有几条任务」，而是把「改成什么、什么时候、会不会撞上」放在同一屏——看不到目标值，就不算看过这条计划。
          </p>
        </div>
        <div class="page-actions">
          <AButton size="sm" :loading="loading" @click="load(true)"><RefreshOutline />刷新</AButton>
          <AButton size="sm" variant="primary" :loading="opening" :disabled="opening" @click="openCreate"><AddOutline />新建变更</AButton>
        </div>
      </div>

      <div v-if="firstLoading" class="sc-brief sc-brief--mirror" aria-busy="true" aria-label="正在加载定时策略结论">
        <span class="sk-b sc-m-bico" />
        <div class="sc-brief-t" style="flex: 1">
          <span class="sk-b sc-m-btitle" />
          <span class="sk-b sc-m-bsub" />
        </div>
        <span class="sk-b sc-m-bbtn" />
      </div>
      <div v-else-if="brief" class="sc-brief" :class="brief.tone">
        <div class="sc-brief-ico">
          <CheckmarkCircleOutline v-if="brief.tone === 'calm'" />
          <AlertCircleOutline v-else />
        </div>
        <div class="sc-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button class="sc-brief-go" @click="briefAction">
          {{ brief.cta }}
          <ChevronForwardOutline />
        </button>
      </div>

      <div class="kpi-row">
        <div class="kpi">
          <div class="l"><TimerOutline />启用中的计划</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b sc-m-kpi" /><template v-else>{{ activeCount }}<small>/{{ plans.length }}</small></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b sc-m-kpid" /><template v-else>{{ onceCount }} 条单次 · {{ plans.length - onceCount }} 条循环</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><CalendarClearOutline />未来 24 小时</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b sc-m-kpi" /><template v-else>{{ runs24 }}<small>次</small></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b sc-m-kpid" /><template v-else>{{ nextPlan ? `最近 ${nextText(nextPlan)}` : '没有待执行的计划' }}</template>
          </div>
        </div>
        <div class="kpi" :class="{ 'kpi-danger': !firstLoading && conflictPlans.length > 0 }">
          <div class="l"><WarningOutline />时间冲突</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b sc-m-kpi" /><template v-else>{{ conflictPlans.length }}<small>条</small></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b sc-m-kpid" /><template v-else>{{ conflictPlans.length ? `涉及 ${conflictRecords} 条记录` : '同记录 30 分钟内没有第二条' }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><PlayOutline />近 7 天失败</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b sc-m-kpi" /><template v-else>{{ health ? failed7 : '—' }}<small>天次</small></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b sc-m-kpid" /><template v-else>{{ health ? (failed7 ? '来自任务健康度的逐日记录' : '近 7 天没有失败格') : '健康度接口未返回' }}</template>
          </div>
        </div>
      </div>

      <!-- 未来 7 天：首屏镜像骨架（7 天列，与真实议程同结构） -->
      <div v-if="firstLoading" class="card sc-agenda sc-agenda--mirror" aria-busy="true" aria-label="正在加载未来 7 天议程">
        <div class="sc-agenda-h">
          <b>未来 7 天</b>
          <span>正在加载启用中的计划…</span>
        </div>
        <div class="sc-week">
          <div v-for="i in 7" :key="i" class="sc-day">
            <div class="sc-day-h">
              <span class="sk-b sc-m-daylab" />
              <span class="sk-b sc-m-daysub" />
            </div>
            <span v-if="i % 2 === 1" class="sk-b sc-m-slotrow" />
            <span v-if="i % 3 === 1" class="sk-b sc-m-slotrow" />
          </div>
        </div>
      </div>
      <div v-else class="card sc-agenda">
        <div class="sc-agenda-h">
          <b>未来 7 天</b>
          <span>只显示启用中的计划；点某一条打开详情</span>
          <em v-if="pausedCount">{{ pausedCount }} 条已暂停，未计入</em>
        </div>
        <div class="sc-week">
          <div v-for="d in agenda" :key="d.key" class="sc-day" :class="{ empty: !d.entries.length }">
            <div class="sc-day-h">
              <b>{{ d.label }}</b>
              <span>{{ d.label === '今天' ? d.weekday : d.key.slice(5).replace('-', '/') }}</span>
              <em v-if="d.entries.length">{{ d.entries.length }}</em>
            </div>
            <button v-for="(e, i) in d.entries.slice(0, 3)" :key="i" class="sc-slot" @click="open(e.plan)">
              <span class="sc-slot-t tnum">{{ fmtClock(e.at) }}</span>
              <span class="sc-slot-d" :class="ACTION_META[e.plan.action].tone" />
              <span class="sc-slot-n" :title="e.plan.fqdn">{{ slotName(e.plan) }}</span>
            </button>
            <span v-if="d.entries.length > 3" class="sc-more">还有 {{ d.entries.length - 3 }} 条</span>
            <span v-else-if="!d.entries.length" class="sc-none">没有变更</span>
          </div>
        </div>
      </div>

      <div class="sc-split">
        <div class="sc-main">
          <div class="sc-bar">
            <div class="sc-seg">
              <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">
                {{ f.label }}<em v-if="f.key === 'risk' && riskPlans.length">{{ riskPlans.length }}</em>
              </button>
            </div>
            <label class="sc-search">
              <SearchOutline />
              <input v-model="kw" placeholder="域名 / 记录 / 备注" />
              <button v-if="kw" class="sc-search-x" @click="kw = ''"><CloseOutline /></button>
            </label>
          </div>

          <!-- 首屏镜像骨架：与真实计划行同结构（时刻 / 周期、目标与变更、计划列、下次执行、状态） -->
          <div v-if="firstLoading" class="sc-list" aria-busy="true" aria-label="正在加载定时策略">
            <div v-for="i in 5" :key="i" class="sc-item sc-item--mirror">
              <div class="sc-time"><span class="sk-b sc-m-time" /><span class="sk-b sc-m-pat" /></div>
              <div class="sc-id">
                <div class="sc-id-top"><span class="sk-b sc-m-name" /><span class="sk-b sc-m-chip" /></div>
                <div class="sc-change"><span class="sk-b sc-m-line" /><span class="sk-b sc-m-line short" /></div>
              </div>
              <div class="sc-plan"><span class="sk-b sc-m-plan" /><span class="sk-b sc-m-plansub" /></div>
              <div class="sc-next"><span class="sk-b sc-m-next" /><span class="sk-b sc-m-plansub" /></div>
              <div class="sc-state"><span class="sk-b sc-m-state" /><span class="sk-b sc-m-plansub" /></div>
            </div>
          </div>

          <div v-else-if="loadFailed" class="empty-state sc-loaderr">
            <WarningOutline />
            <b>定时策略加载失败</b>
            <span>没有取到计划列表；已保存的计划不受影响，请检查网络或服务后重试。</span>
            <AButton size="sm" variant="primary" style="margin-top: 10px" :loading="loading" @click="load(true)"><RefreshOutline />重新加载</AButton>
          </div>

          <div v-else-if="!list.length" class="empty-state">
            <TimerOutline />
            <b>{{ loaded ? '没有符合条件的计划' : '还没有定时变更' }}</b>
            <span>{{ loaded ? '换个筛选条件，或者清空搜索词。' : '把「什么时候把哪条记录改成什么」写成计划，到点自动执行。' }}</span>
            <AButton v-if="!loaded" size="sm" :loading="opening" :disabled="opening" @click="openCreate"><AddOutline />新建变更</AButton>
          </div>

          <div v-else class="sc-list">
            <article v-for="p in list" :key="p.id" v-row class="sc-item" :class="[`st-${p.active ? 'on' : 'off'}`, { sel: sel && sel.id === p.id }]" @click="open(p)">
              <div class="sc-time">
                <b class="tnum">{{ p.time || '—' }}</b>
                <span>{{ p.pattern === 'once' ? dayLabelOf(p) : p.pattern === 'weekly' ? WEEKDAYS[p.weekday || 1] : p.pattern === 'monthly' ? `每月 ${p.monthDay} 日` : '每天' }}</span>
              </div>

              <div class="sc-id">
                <div class="sc-id-top">
                  <b class="sc-fqdn">{{ p.fqdn }}</b>
                  <span class="sc-chip" :class="ACTION_META[p.action].tone">{{ ACTION_META[p.action].short }}</span>
                  <span v-if="conflicts.has(p.id)" class="sc-chip danger"><WarningOutline />冲突</span>
                  <span v-if="p.active && p.action === 'modify' && !p.recordinfoOk" class="sc-chip danger">缺 Line/TTL</span>
                  <span v-if="p.active && !p.nextAt" class="sc-chip danger">未排期</span>
                  <span v-if="!p.active" class="sc-chip muted">已暂停</span>
                </div>
                <div class="sc-change">
                  <template v-if="p.action === 'modify'">
                    <code class="sc-old" :title="p.snapshot || ''">{{ diffOf(p).old }}</code>
                    <ArrowForwardOutline />
                    <code class="sc-new" :class="{ same: p.after === p.snapshot }" :title="p.after || ''">{{ diffOf(p).next }}</code>
                  </template>
                  <template v-else>
                    <span class="sc-act" :class="ACTION_META[p.action].tone">{{ ACTION_META[p.action].label }}</span>
                    <span class="sc-act-v">解析记录 #{{ p.recordId }}</span>
                  </template>
                  <span v-if="p.remark" class="sc-remark">{{ p.remark }}</span>
                </div>
              </div>

              <div class="sc-plan">
                <b>{{ p.pattern === 'once' ? '单次' : p.pattern === 'daily' ? '每天' : p.pattern === 'weekly' ? `每${WEEKDAYS[p.weekday || 1]}` : '每月' }}</b>
                <span>{{ p.recordId }} · TTL {{ p.ttl ?? '—' }}s</span>
              </div>

              <div class="sc-next">
                <b class="tnum">{{ p.active ? nextText(p) : '—' }}</b>
                <span>{{ p.active ? nextDayLabel(p) : '暂停中' }}</span>
              </div>

              <div class="sc-state">
                <span class="sc-dot" :class="stateTone(p)" />
                <b>{{ stateText(p) }}</b>
                <span>{{ p.lastAt ? `上次 ${fmtAgoTs(p.lastAt)}` : '还没执行过' }}</span>
              </div>

              <ChevronForwardOutline class="sc-go" />
            </article>
          </div>
        </div>

        <aside class="sc-side">
          <template v-if="firstLoading">
            <div v-for="n in 3" :key="n" class="card sc-card sc-card--mirror" aria-busy="true" aria-label="正在加载调度侧栏">
              <span class="sk-b sc-m-sideh" />
              <span v-for="m in 3" :key="m" class="sk-b sc-m-siderow" />
            </div>
          </template>
          <template v-else>
          <div class="card sc-card">
            <div class="sc-card-h">
              <b>接下来 24 小时</b>
              <span class="sc-hint">{{ next24.length }} 次</span>
            </div>
            <div v-if="!next24.length" class="sc-empty-line">24 小时内没有计划执行。</div>
            <div v-else class="sc-soon">
              <button v-for="(x, i) in next24.slice(0, 5)" :key="i" class="sc-soon-row" @click="open(x.plan)">
                <span class="sc-soon-t tnum">{{ fmtClock(x.at) }}</span>
                <span class="sc-soon-d" :class="ACTION_META[x.plan.action].tone" />
                <span class="sc-soon-n">{{ shortFqdn(x.plan.fqdn) }}</span>
                <span class="sc-soon-l">{{ dayLabel(x.at) }}</span>
              </button>
            </div>
            <p class="sc-card-note">时间是本地时区。到点后由后端调度器直接改记录，不比对当前值；接口失败会按重试规则再试。</p>
          </div>

          <div class="card sc-card">
            <div class="sc-card-h">
              <b>执行前检查</b>
              <span class="sc-hint">按计划扫描</span>
            </div>
            <button v-for="c in checks" :key="c.key" class="sc-check" :class="c.state" @click="filter = 'risk'">
              <span class="sc-check-ico">
                <CheckmarkOutline v-if="c.state === 'ok'" />
                <WarningOutline v-else />
              </span>
              <div class="sc-check-b">
                <b>{{ c.label }}</b>
                <span>{{ c.note }}</span>
              </div>
              <em class="tnum">{{ c.count }}</em>
            </button>
          </div>

          <div class="card sc-card">
            <div class="sc-card-h">
              <b>最近执行</b>
              <span class="sc-hint">按最近执行时间</span>
            </div>
            <div v-if="!recentRuns.length" class="sc-empty-line">还没有任务执行过。</div>
            <div v-else class="sc-runs">
              <div v-for="p in recentRuns" :key="p.id" class="sc-run">
                <span class="sc-run-dot" :class="todayStateOf(health, p.id) === 'failed' ? 'failed' : 'ok'" />
                <div class="sc-run-b">
                  <b>{{ shortFqdn(p.fqdn) }}</b>
                  <span>{{ ACTION_META[p.action].short }} · 最近一次执行</span>
                </div>
                <em>{{ fmtAgoTs(p.lastAt) }}</em>
              </div>
            </div>
          </div>
          </template>
        </aside>
      </div>

      <!-- 详情 -->
      <AuroraDrawer
        v-if="sel"
        :show="true"
        size="lg"
        :meta="`#${sel.id}`"
        :title="sel.fqdn"
        :subtitle="`${patternText(sel, nextRunOf(sel))} · ${sel.active ? nextText(sel) : '不会执行'}`"
        :tone="ACTION_META[sel.action].tone"
        @update:show="(v: boolean) => !v && (sel = null)"
      >
        <template #icon>
          <TimerOutline v-if="sel.action === 'modify'" />
          <PlayOutline v-else-if="sel.action === 'enable'" />
          <PauseOutline v-else-if="sel.action === 'pause'" />
          <TrashOutline v-else />
        </template>
        <template #tags>
          <span class="sc-chip" :class="ACTION_META[sel.action].tone">{{ ACTION_META[sel.action].label }}</span>
          <span class="sc-chip" :class="sel.active ? 'ok' : 'muted'">{{ sel.active ? '启用中' : '已暂停' }}</span>
          <span v-if="conflicts.has(sel.id)" class="sc-chip danger"><WarningOutline />时间冲突</span>
        </template>

        <div class="sc-dbody">
            <div class="sc-change-card" :class="ACTION_META[sel.action].tone">
              <div class="sc-change-l">
                <span>提交时记录值</span>
                <code>{{ sel.snapshot || '（快照缺失）' }}</code>
              </div>
              <ArrowForwardOutline class="sc-change-arrow" />
              <div class="sc-change-r">
                <span>到点之后</span>
                <code v-if="sel.action === 'modify'" :class="{ same: sel.after === sel.snapshot }">{{ sel.after || '未填目标值' }}</code>
                <code v-else-if="sel.action === 'enable'">启用这条记录</code>
                <code v-else-if="sel.action === 'pause'">暂停解析</code>
                <code v-else class="danger">删除记录，不再解析</code>
              </div>
            </div>
            <p v-if="sel.ttl" class="sc-tll">TTL {{ sel.ttl }} 秒：改完之后旧值还会被缓存一段时间，大约 {{ Math.max(1, Math.ceil((sel.ttl / 60) * 2)) }} 分钟全网切完。</p>
            <p v-else class="sc-tll">没有可解析的 TTL：修改解析缺少 recordinfo 时，后端到点会直接判失败。</p>

            <div v-if="conflicts.has(sel.id)" class="sc-alert">
              <WarningOutline />
              <span>{{ conflicts.get(sel.id)?.message }}。两条计划都会改这条记录，后执行的会覆盖先执行的。建议把其中一条改到别的时间，或暂停一条。</span>
            </div>

            <div class="sc-facts">
              <div><span>解析记录</span><b>#{{ sel.recordId }} · {{ sel.line || '未记录线路' }}</b></div>
              <div><span>周期</span><b>{{ patternText(sel, nextRunOf(sel)) }}</b></div>
              <div><span>下次执行</span><b class="tnum">{{ sel.active ? nextText(sel) : '已暂停' }}</b></div>
              <div><span>提交时间</span><b>{{ sel.addtime || '—' }}</b></div>
              <div><span>最近执行</span><b>{{ sel.lastAt ? fmtTimestamp(sel.lastAt) : '还没执行过' }}</b></div>
              <div><span>连续失败</span><b :class="{ 'sc-bad': sel.retry > 0 }">{{ sel.retry ? `${sel.retry} 次` : '0 次' }}</b></div>
            </div>
            <p v-if="sel.remark" class="sc-remark-line">备注：{{ sel.remark }}</p>

            <section v-if="sel.active" class="sc-sec">
              <h4>接下来 5 次<em>{{ sel.pattern === 'once' ? '执行一次后自动结束' : '按当前周期推算' }}</em></h4>
              <div class="sc-upcoming">
                <div v-for="(d, i) in upcoming" :key="i" class="sc-up" :class="{ first: i === 0 }">
                  <span class="sc-up-dot" />
                  <b>{{ dayLabel(d) }}</b>
                  <em>{{ WEEKDAYS[d.getDay() === 0 ? 7 : d.getDay()] }}</em>
                  <span class="tnum">{{ fmtClock(d) }}</span>
                </div>
              </div>
            </section>

            <section class="sc-sec">
              <h4>执行前检查<em>按当前配置判断</em></h4>
              <div class="sc-risks">
                <div v-for="r in selRisks" :key="r.key" class="sc-risk" :class="r.state">
                  <span class="sc-risk-ico">
                    <CheckmarkOutline v-if="r.state === 'ok'" />
                    <WarningOutline v-else />
                  </span>
                  <div>
                    <b>{{ r.label }}</b>
                    <span>{{ r.note }}</span>
                  </div>
                </div>
              </div>
            </section>

            <section class="sc-sec">
              <h4>近 7 天执行<em>来自任务健康度（按天汇总）</em></h4>
              <div v-if="selBeat" class="sc-beats">
                <div v-for="(ch, i) in selBeat.code" :key="i" class="sc-beat" :class="beatTone(ch)" :title="selBeat.times[i] || BEAT_LABEL[ch]">
                  <b>{{ (health?.days?.[i] || '').slice(-5) }}</b>
                  <span>{{ BEAT_LABEL[ch] || ch }}</span>
                </div>
              </div>
              <p v-else class="sc-empty-line">这个任务还没有健康度记录。</p>
            </section>

            <p class="sc-foot-note">
              到点执行时直接按这份配置调用厂商接口，不会重新比对当前值。接口失败会记为一次失败并延后 60 秒重试，连续 5 次失败自动停用。
            </p>
          </div>

        <template #foot>
          <AButton v-if="sel.active" size="sm" variant="primary" :disabled="saving || !!toggling || !sel.nextAt" :title="sel.nextAt ? '' : '没有下次执行时间，后端会拒绝执行'" @click="askRun(sel)">
            <PlayOutline />立即执行
          </AButton>
          <AButton size="sm" :loading="toggling === sel.id" :disabled="saving || !!toggling" @click="toggle(sel)">
            <PauseOutline v-if="sel.active" /><PlayOutline v-else />
            {{ sel.active ? '暂停' : '启用' }}
          </AButton>
          <AButton size="sm" variant="ghost" :loading="opening" :disabled="saving || !!toggling || opening" @click="openEdit(sel)"><CreateOutline />编辑</AButton>
          <span style="flex: 1" />
          <AButton size="sm" variant="danger" :disabled="saving || !!toggling" @click="askDelete(sel)"><TrashOutline />删除</AButton>
        </template>
      </AuroraDrawer>

      <!-- 立即执行确认 -->
      <AppModal
        v-if="running"
        title="现在就执行一次？"
        subtitle="会立刻改线上解析，不等原定时间"
        :icon="PlayOutline"
        tone="warn"
        size="sm"
        :busy="saving"
        @close="running = null"
      >
        <div class="sc-confirm">
          <div class="sc-confirm-row"><span>解析记录</span><code>{{ running.fqdn }}</code></div>
          <div class="sc-confirm-row"><span>动作</span><code class="hl">{{ changeText(running) }}</code></div>
        </div>
        <p class="sc-confirm-note">TTL {{ running.ttl ?? '—' }} 秒，大约 {{ running.ttl ? Math.max(1, Math.ceil((running.ttl / 60) * 2)) : '—' }} 分钟后全网生效。单次计划执行后会停用。</p>
        <template #foot>
          <span class="left" />
          <AButton :disabled="saving" @click="running = null">取消</AButton>
          <AButton variant="primary" :loading="saving" :disabled="saving" @click="doRun">现在执行</AButton>
        </template>
      </AppModal>

      <!-- 删除确认 -->
      <AppModal
        v-if="deleting"
        title="删除这条计划？"
        subtitle="只删计划，不会删除解析记录"
        :icon="TrashOutline"
        tone="danger"
        size="sm"
        :busy="saving"
        @close="deleting = null"
      >
        <p class="sc-confirm-text">
          {{ deleting.fqdn }} 的「{{ patternText(deleting, nextRunOf(deleting)) }}」不会再执行。已经改过的解析值不会被还原——要还原请再建一条反向计划。
        </p>
        <template #foot>
          <span class="left" />
          <AButton :disabled="saving" @click="deleting = null">取消</AButton>
          <AButton variant="danger" :loading="saving" :disabled="saving" @click="doDelete">删除计划</AButton>
        </template>
      </AppModal>

      <!-- 新建 / 编辑 -->
      <AppModal
        v-if="editing"
        :title="form.id ? '编辑定时变更' : '新建定时变更'"
        subtitle="到点自动修改解析；执行时直接调用厂商接口"
        :icon="TimerOutline"
        :busy="saving"
        @close="editing = false"
      >
        <div class="sc-form">
          <p v-if="domainsError" class="sc-err" style="margin: 0 0 10px">{{ domainsError }}</p>
          <div class="sc-form-2">
            <label class="sc-field">
              <span>域名</span>
              <select v-model.number="form.did" @change="onDomainChange">
                <option value="" disabled>选择域名</option>
                <option v-for="d in domains" :key="d.id" :value="d.id">{{ d.name }}</option>
              </select>
            </label>
            <label class="sc-field">
              <span>解析记录</span>
              <select v-model="form.recordid" :disabled="!form.did || recordsLoading" @change="onRecordChange">
                <option value="" disabled>{{ recordsLoading ? '加载中…' : '选择记录' }}</option>
                <option v-for="r in recordOptions" :key="String(r.RecordId)" :value="String(r.RecordId)">
                  {{ valueText(r) }} · {{ r.Type || '?' }} · {{ r.Name }}
                </option>
              </select>
            </label>
          </div>
          <p v-if="recordsError" class="sc-form-hint">{{ recordsError }}</p>

          <div class="sc-form-row">
            <span class="sc-label">做什么</span>
            <div class="sc-seg">
              <button v-for="a in ACTIONS" :key="a" :class="{ on: form.action === a }" @click="form.action = a">
                {{ ACTION_META[a].short }}
              </button>
            </div>
          </div>

          <label v-if="form.action === 'modify'" class="sc-field">
            <span>目标值</span>
            <input v-model="form.after" placeholder="例如 203.0.113.55" />
          </label>
          <p v-if="form.action === 'modify'" class="sc-form-hint">提交时的记录值 {{ currentRecordValue || '—' }}。执行时会写成上面的目标值，不会先比对是否被改过。</p>
          <p v-else-if="form.action === 'delete'" class="sc-form-warn">
            <WarningOutline />删除后这条记录不再解析。如果只是想停一会儿，选「暂停」。
          </p>

          <div class="sc-form-row">
            <span class="sc-label">什么时候</span>
            <div class="sc-seg">
              <button :class="{ on: form.pattern === 'once' }" @click="form.pattern = 'once'">单次</button>
              <button :class="{ on: form.pattern === 'daily' }" @click="form.pattern = 'daily'">每天</button>
              <button :class="{ on: form.pattern === 'weekly' }" @click="form.pattern = 'weekly'">每周</button>
              <button :class="{ on: form.pattern === 'monthly' }" @click="form.pattern = 'monthly'">每月</button>
            </div>
          </div>

          <div class="sc-form-2">
            <label v-if="form.pattern === 'once'" class="sc-field">
              <span>日期</span>
              <input v-model="form.date" type="date" />
            </label>
            <label v-if="form.pattern === 'weekly'" class="sc-field">
              <span>星期</span>
              <select v-model.number="form.weekday">
                <option v-for="w in 7" :key="w" :value="w">{{ WEEKDAYS[w] }}</option>
              </select>
            </label>
            <label v-if="form.pattern === 'monthly'" class="sc-field">
              <span>每月几号</span>
              <input v-model.number="form.monthDay" type="number" min="1" max="31" />
            </label>
            <label class="sc-field">
              <span>时间</span>
              <input v-model="form.time" type="time" />
            </label>
          </div>

          <label class="sc-field">
            <span>备注（可选）</span>
            <input v-model="form.remark" placeholder="为什么改 / 对应哪个发布或工单" />
          </label>

          <div v-if="preview.length" class="sc-preview">
            <span>接下来：</span>
            <b v-for="(d, i) in preview" :key="i">{{ dayLabel(d) }} {{ fmtClock(d) }}</b>
            <em v-if="form.pattern === 'once'">执行后自动结束</em>
          </div>
          <p v-if="previewConflict" class="sc-form-warn warn"><WarningOutline />{{ previewConflict }}</p>
          <p v-if="form.action === 'modify' && form.after && form.after === currentRecordValue" class="sc-err">
            目标值和提交时的记录值一样，这条计划执行时等于没改。
          </p>
          <p v-if="touched && !formOk" class="sc-err">{{ formError }}</p>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="saving" @click="editing = false">取消</AButton>
          <AButton variant="primary" :loading="saving" :disabled="saving" @click="save">{{ form.id ? '保存' : '创建计划' }}</AButton>
        </template>
      </AppModal>

    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  AddOutline,
  AlertCircleOutline,
  ArrowForwardOutline,
  CalendarClearOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronForwardOutline,
  CloseOutline,
  CreateOutline,
  PauseOutline,
  PlayOutline,
  RefreshOutline,
  SearchOutline,
  TimerOutline,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import { toast as appToast } from '../toast';
import AButton from '../components/AButton.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import TopProgress from '../components/TopProgress.vue';
import AppModal from '../components/AppModal.vue';
import { vRow } from '../a11y';
import {
  ACTION_META,
  BEAT_LABEL,
  WEEKDAYS,
  backendWeekdayFromUi,
  briefOf,
  changeText,
  conflictMap,
  dayLabel,
  failedDaysOf,
  fmtAgoTs,
  fmtClock,
  fmtTimestamp,
  nextRunOf,
  nextRunsOf,
  nextText,
  patternText,
  planFromTask,
  riskOf,
  runsIn24h,
  switchtypeOfAction,
  todayStateOf,
  type ChangeAction,
  type PlanPattern,
  type ScheduleHealth,
  type SchedulePlan,
  type SwitchBeat,
} from '../schedules';

const loading = ref(true);
const loaded = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loaded.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !plans.value.length && !firstLoading.value);
const plans = ref<SchedulePlan[]>([]);
const health = ref<ScheduleHealth | null>(null);
const filter = ref<'all' | 'active' | 'paused' | 'risk'>('all');
const kw = ref('');
const sel = ref<SchedulePlan | null>(null);
const saving = ref(false);
const toggling = ref<number | null>(null);
const touched = ref(false);
const domainsError = ref('');

const ACTIONS: ChangeAction[] = ['modify', 'enable', 'pause', 'delete'];
const FILTERS = [
  { key: 'all' as const, label: '全部' },
  { key: 'active' as const, label: '启用中' },
  { key: 'paused' as const, label: '已暂停' },
  { key: 'risk' as const, label: '有问题' },
];

const conflicts = computed(() => conflictMap(plans.value));
const failed7 = computed(() => failedDaysOf(health.value));

const activeCount = computed(() => plans.value.filter((p) => p.active).length);
const pausedCount = computed(() => plans.value.filter((p) => !p.active).length);
const onceCount = computed(() => plans.value.filter((p) => p.pattern === 'once').length);
const runs24 = computed(() => runsIn24h(plans.value));
const conflictPlans = computed(() => plans.value.filter((p) => p.active && conflicts.value.has(p.id)));
const conflictRecords = computed(() => new Set(conflictPlans.value.map((p) => p.fqdn)).size);

const badInfoPlans = computed(() => plans.value.filter((p) => p.active && p.action === 'modify' && !p.recordinfoOk));
const noNextPlans = computed(() => plans.value.filter((p) => p.active && (p.pattern === 'once' ? !p.onceAt : !p.nextAt)));
const noopPlans = computed(
  () => plans.value.filter((p) => p.active && p.action === 'modify' && p.after && p.after === p.snapshot),
);
const retryPlans = computed(
  () => plans.value.filter((p) => p.active && (p.retry > 0 || todayStateOf(health.value, p.id) === 'failed')),
);
const riskPlans = computed(() => {
  const ids = new Set<number>();
  conflictPlans.value.forEach((p) => ids.add(p.id));
  noopPlans.value.forEach((p) => ids.add(p.id));
  badInfoPlans.value.forEach((p) => ids.add(p.id));
  noNextPlans.value.forEach((p) => ids.add(p.id));
  retryPlans.value.forEach((p) => ids.add(p.id));
  return plans.value.filter((p) => ids.has(p.id));
});

const brief = computed(() =>
  plans.value.length || loaded.value ? briefOf(plans.value, conflicts.value, failed7.value) : null,
);

const nextPlan = computed(() => {
  const rows = plans.value
    .filter((p) => p.active)
    .map((p) => ({ p, at: nextRunOf(p) }))
    .filter((x): x is { p: SchedulePlan; at: Date } => !!x.at)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return rows[0]?.p || null;
});

const agenda = computed(() => {
  const now = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    d.setHours(0, 0, 0, 0);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return {
      date: d,
      key,
      label: dayLabel(d, now),
      weekday: WEEKDAYS[d.getDay() === 0 ? 7 : d.getDay()],
      entries: [] as { plan: SchedulePlan; at: Date }[],
    };
  }).map((day) => {
    for (const p of plans.value) {
      if (!p.active) continue;
      for (const at of nextRunsOf(p, 8, now)) {
        if (`${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}` === day.key) {
          day.entries.push({ plan: p, at });
        }
      }
    }
    day.entries.sort((a, b) => a.at.getTime() - b.at.getTime());
    return day;
  });
});

const next24 = computed(() => {
  const now = new Date();
  const end = now.getTime() + 24 * 3600_000;
  const out: { plan: SchedulePlan; at: Date }[] = [];
  for (const p of plans.value) {
    if (!p.active) continue;
    for (const at of nextRunsOf(p, 3, now)) {
      if (at.getTime() <= end) out.push({ plan: p, at });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
});

const checks = computed(() => [
  {
    key: 'conflict',
    label: '同一记录时间重叠',
    count: conflictPlans.value.length,
    state: conflictPlans.value.length ? 'danger' : 'ok',
    note: conflictPlans.value.length ? '30 分钟内两条，后跑的会覆盖先跑的' : '没有被两条计划同时改的记录',
  },
  {
    key: 'recordinfo',
    label: '记录信息不完整',
    count: badInfoPlans.value.length,
    state: badInfoPlans.value.length ? 'danger' : 'ok',
    note: badInfoPlans.value.length ? '修改解析缺 Line / TTL，到点会直接失败并停用' : '修改计划都带得出 Line 与 TTL',
  },
  {
    key: 'noNext',
    label: '启用但未排期',
    count: noNextPlans.value.length,
    state: noNextPlans.value.length ? 'danger' : 'ok',
    note: noNextPlans.value.length ? 'nexttime=0，调度器永远不会选中' : '所有启用中的计划都有下次执行时间',
  },
  {
    key: 'retry',
    label: '连续失败 / 今日失败',
    count: retryPlans.value.length,
    state: retryPlans.value.length ? 'warn' : 'ok',
    note: retryPlans.value.length ? '瞬时错误每分钟重试，满 5 次自动停用' : '没有正在重试的计划',
  },
]);

const list = computed(() => {
  const k = kw.value.trim().toLowerCase();
  return plans.value.filter((p) => {
    if (filter.value === 'active' && !p.active) return false;
    if (filter.value === 'paused' && p.active) return false;
    if (filter.value === 'risk' && !riskPlans.value.some((x) => x.id === p.id)) return false;
    if (k && !`${p.fqdn} ${p.remark} ${p.after || ''} ${p.snapshot || ''} ${p.recordId}`.toLowerCase().includes(k)) return false;
    return true;
  });
});

const recentRuns = computed(() =>
  plans.value
    .filter((p) => p.lastAt > 0)
    .slice()
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, 4),
);

const upcoming = computed(() => (sel.value ? nextRunsOf(sel.value, 5) : []));
const selRisks = computed(() =>
  sel.value ? riskOf(sel.value, conflicts.value, todayStateOf(health.value, sel.value.id) === 'failed') : [],
);
const selBeat = computed<SwitchBeat | null>(() => {
  if (!sel.value) return null;
  return health.value?.beats?.[`switch-${sel.value.id}`] || null;
});

/** 议程格子只有一百多像素，放 @ 的域名或子域名前缀就够，完整值在 title 里 */
function slotName(p: SchedulePlan): string {
  return p.rr === '@' ? p.domain : p.rr || p.domain;
}
/** 两条 CNAME 前半段一样时，省略公共前缀，只留下真正变了的部分 */
function diffOf(p: SchedulePlan): { old: string; next: string } {
  const before = p.snapshot || '';
  if (!p.after) return { old: before || '（无快照）', next: '未填' };
  let i = 0;
  while (i < before.length && i < p.after.length && before[i] === p.after[i]) i++;
  if (i > 12) return { old: `…${before.slice(i)}`, next: `…${p.after.slice(i)}` };
  return { old: before || '（无快照）', next: p.after };
}
function shortFqdn(fqdn: string): string {
  const parts = fqdn.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts.slice(-2).join('.')}` : fqdn;
}
function dayLabelOf(p: SchedulePlan): string {
  const d = nextRunOf(p);
  if (d) return dayLabel(d);
  if (p.onceAt) return p.onceAt.slice(5, 10).replace('-', '/');
  return '未排期';
}
function nextDayLabel(p: SchedulePlan): string {
  const d = nextRunOf(p);
  return d ? dayLabel(d) : p.pattern === 'once' ? '未排期' : '—';
}
function stateTone(p: SchedulePlan): string {
  if (!p.active) return 'off';
  if (todayStateOf(health.value, p.id) === 'failed' || p.retry > 0) return 'bad';
  if (!p.nextAt) return 'skip';
  return 'ok';
}
function stateText(p: SchedulePlan): string {
  if (!p.active) return '暂停';
  if (todayStateOf(health.value, p.id) === 'failed') return '今日失败';
  if (p.retry > 0) return `重试 ${p.retry}`;
  if (!p.nextAt) return '未排期';
  return '正常';
}
function beatTone(ch: string): string {
  if (ch === 'f') return 'beat-f';
  if (ch === 'p') return 'beat-p';
  if (ch === 's') return 'beat-s';
  if (ch === 'm') return 'beat-m';
  return 'beat-x';
}
function valueText(r: any): string {
  const v = r?.Value ?? r?.value ?? '';
  if (Array.isArray(v)) return v.join(' / ');
  if (v && typeof v === 'object') return JSON.stringify(v);
  return String(v ?? '');
}
async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loaded.value) loadError.value = false;
  try {
    const [tr, hr] = await Promise.all([
      api<any>('GET', '/schedule/tasks', { limit: 100, offset: 0 }, { cache: false, force }),
      api<any>('GET', '/tasks/health', undefined, { cache: false }).catch(() => null),
    ]);
    if (tr?.code !== 0) throw new Error(tr?.msg || '拉取定时策略失败');
    const rows = tr.data?.list || [];
    plans.value = rows.map(planFromTask);
    loaded.value = true;
    loadError.value = false;
    health.value = hr?.code === 0 ? hr.data : null;
    if (sel.value) sel.value = plans.value.find((p) => p.id === sel.value!.id) || null;
  } catch (e: any) {
    if (!loaded.value) {
      loadError.value = true;
      plans.value = [];
      health.value = null;
    } else {
      appToast.error('刷新失败，当前显示的是上一次的定时策略');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}
function open(p: SchedulePlan) {
  sel.value = p;
}

function briefAction() {
  if (!brief.value) return;
  if (brief.value.cta === '新建变更') return openCreate();
  if (brief.value.cta === '看冲突') {
    filter.value = 'risk';
    const p = conflictPlans.value[0];
    if (p) sel.value = p;
    return;
  }
  if (brief.value.cta === '处理失效计划') {
    filter.value = 'risk';
    if (badInfoPlans.value[0]) sel.value = badInfoPlans.value[0];
    else if (noNextPlans.value[0]) sel.value = noNextPlans.value[0];
    return;
  }
  if (brief.value.cta === '检查目标值') {
    filter.value = 'risk';
    if (retryPlans.value[0]) sel.value = retryPlans.value[0];
    else if (noopPlans.value[0]) sel.value = noopPlans.value[0];
    return;
  }
  if (nextPlan.value) sel.value = nextPlan.value;
}

/* ---------- 启停 / 执行 / 删除 ---------- */
async function toggle(p: SchedulePlan) {
  if (saving.value || toggling.value !== null) return;
  toggling.value = p.id;
  try {
    const res: any = await api('POST', `/schedule/tasks/${p.id}/active`, { active: p.active ? 0 : 1 });
    if (res?.code !== 0) {
      appToast.error(res?.msg || '操作失败');
      return;
    }
    appToast.ok(p.active ? '已暂停，到点不会再执行' : '已启用');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '操作失败');
  } finally {
    toggling.value = null;
  }
}

const running = ref<SchedulePlan | null>(null);
function askRun(p: SchedulePlan) {
  running.value = p;
}
async function doRun() {
  if (!running.value) return;
  saving.value = true;
  try {
    const res: any = await api('POST', `/schedule/tasks/${running.value.id}/run`, {});
    if (res?.code !== 0) {
      appToast.error(res?.msg || '执行失败');
      running.value = null;
      await load(true);
      return;
    }
    running.value = null;
    sel.value = null;
    appToast.ok(res.msg || '已执行一次定时切换');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '执行失败');
  } finally {
    saving.value = false;
  }
}

const deleting = ref<SchedulePlan | null>(null);
function askDelete(p: SchedulePlan) {
  deleting.value = p;
}
async function doDelete() {
  if (!deleting.value) return;
  saving.value = true;
  try {
    const res: any = await api('DELETE', `/schedule/tasks/${deleting.value.id}`);
    if (res?.code !== 0) {
      appToast.error(res?.msg || '删除失败');
      return;
    }
    deleting.value = null;
    sel.value = null;
    appToast.ok('已删除计划');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '删除失败');
  } finally {
    saving.value = false;
  }
}

/* ---------- 新建 / 编辑 ---------- */
const editing = ref(false);
const domains = ref<{ id: number; name: string; type?: string }[]>([]);
const records = ref<any[]>([]);
const recordsLoading = ref(false);
const recordsError = ref('');
const form = ref({
  id: 0,
  did: 0 as number | '',
  recordid: '',
  rr: '',
  line: '',
  recordinfo: '',
  ttl: 0,
  action: 'modify' as ChangeAction,
  after: '',
  pattern: 'once' as PlanPattern,
  time: '02:00',
  weekday: 1,
  monthDay: 1,
  date: '',
  remark: '',
});

/** 编辑时记录可能已不在列表里（被删或超过 100 条），保留一个占位项以免下拉变空 */
const recordOptions = computed(() => {
  const list = records.value.slice();
  if (form.value.recordid && !list.some((r) => String(r.RecordId) === String(form.value.recordid))) {
    list.unshift({
      RecordId: form.value.recordid,
      Name: form.value.rr || '当前记录',
      Type: '',
      Value: form.value.after || '（未取到当前记录）',
      Line: form.value.line,
      TTL: form.value.ttl,
    });
  }
  return list;
});

const currentRecord = computed(
  () => records.value.find((r) => String(r.RecordId) === String(form.value.recordid)) || null,
);
const currentRecordValue = computed(() => {
  if (currentRecord.value) return valueText(currentRecord.value);
  return '';
});

function toDateInput(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function loadDomains() {
  domainsError.value = '';
  try {
    const res: any = await api<any>('GET', '/schedule/domains', undefined, { cache: false });
    if (res?.code !== 0) throw new Error(res?.msg || '拉取域名失败');
    domains.value = (res.data || []).map((d: any) => ({ id: Number(d.id), name: String(d.name), type: d.type }));
  } catch (e: any) {
    domainsError.value = e?.message || '拉取域名失败';
    appToast.error(domainsError.value);
  }
}

async function loadRecords(did: number) {
  records.value = [];
  recordsError.value = '';
  if (!did) return;
  recordsLoading.value = true;
  try {
    const res: any = await api<any>('GET', `/domains/${did}/records`, { pagesize: 100, page: 1 }, { cache: false });
    if (res?.code !== 0) {
      recordsError.value = res?.msg || '拉取解析记录失败';
      return;
    }
    records.value = res.data?.list || [];
    if (!records.value.length) recordsError.value = '这个域名下没有解析记录';
  } catch (e: any) {
    recordsError.value = e?.message || '拉取解析记录失败';
  } finally {
    recordsLoading.value = false;
  }
}

async function onDomainChange() {
  form.value.recordid = '';
  form.value.rr = '';
  form.value.line = '';
  form.value.recordinfo = '';
  form.value.ttl = 0;
  await loadRecords(Number(form.value.did));
}

function onRecordChange() {
  const r = currentRecord.value;
  if (!r) return;
  form.value.rr = String(r.Name ?? '');
  form.value.line = String(r.Line ?? '');
  const ttl = Number(r.TTL);
  form.value.ttl = Number.isFinite(ttl) && ttl > 0 ? ttl : 0;
  form.value.recordinfo = JSON.stringify({
    Value: valueText(r),
    Line: form.value.line,
    TTL: form.value.ttl || 600,
  });
}

const opening = ref(false);

async function openCreate() {
  if (opening.value) return;
  opening.value = true;
  try {
    await loadDomains();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    form.value = {
    id: 0,
    did: domains.value[0]?.id || '',
    recordid: '',
    rr: '',
    line: '',
    recordinfo: '',
    ttl: 0,
    action: 'modify',
    after: '',
    pattern: 'once',
    time: '02:00',
    weekday: 1,
    monthDay: 1,
    date: toDateInput(tomorrow),
    remark: '',
    };
    touched.value = false;
    editing.value = true;
    if (form.value.did) await loadRecords(Number(form.value.did));
  } finally {
    opening.value = false;
  }
}

async function openEdit(p: SchedulePlan) {
  if (opening.value) return;
  opening.value = true;
  try {
    await loadDomains();
    if (p.did && !domains.value.some((d) => d.id === p.did)) {
    domains.value.unshift({ id: p.did, name: p.domain || `域名 #${p.did}`, type: '' });
    }
    const onceParts = p.onceAt ? p.onceAt.split(' ') : [];
    form.value = {
    id: p.id,
    did: p.did,
    recordid: p.recordId,
    rr: p.rr,
    line: p.line,
    recordinfo: p.ttl && p.line ? JSON.stringify({ Value: p.snapshot ?? '', Line: p.line, TTL: p.ttl }) : '',
    ttl: p.ttl || 0,
    action: p.action,
    after: p.after || '',
    pattern: p.pattern,
    time: p.time || '02:00',
    weekday: p.weekday || 1,
    monthDay: p.monthDay || 1,
    date: onceParts[0] || toDateInput(new Date(Date.now() + 86400000)),
    remark: p.remark || '',
    };
    touched.value = false;
    editing.value = true;
    await loadRecords(p.did);
  } finally {
    opening.value = false;
  }
}

const onceDateObj = computed(() => {
  if (form.value.pattern !== 'once' || !form.value.date) return null;
  const d = new Date(`${form.value.date}T${form.value.time || '00:00'}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
});

const formOk = computed(() => {
  const f = form.value;
  if (!f.did || !f.recordid || !f.rr) return false;
  if (f.action === 'modify' && !f.after.trim()) return false;
  if (f.pattern === 'once') {
    const d = onceDateObj.value;
    if (!d || d.getTime() <= Date.now()) return false;
  } else {
    if (!/^\d{2}:\d{2}$/.test(f.time)) return false;
    if (f.pattern === 'monthly' && (!Number.isInteger(Number(f.monthDay)) || Number(f.monthDay) < 1 || Number(f.monthDay) > 31)) return false;
  }
  return true;
});
const formError = computed(() => {
  const f = form.value;
  if (!f.did) return '先选一个域名。';
  if (!f.recordid) return f.rr ? '当前记录不在可选列表里，请重新选择解析记录。' : '先选一条解析记录。';
  if (f.action === 'modify' && !f.after.trim()) return '修改记录值必须填目标值。';
  if (f.pattern === 'once') {
    const d = onceDateObj.value;
    if (!d) return '单次计划要选一个有效的日期和时间。';
    if (d.getTime() <= Date.now()) return '单次计划的执行时间必须晚于当前时间。';
  } else {
    if (!/^\d{2}:\d{2}$/.test(f.time)) return '执行时间格式应为 HH:mm。';
    if (f.pattern === 'monthly' && (!Number.isInteger(Number(f.monthDay)) || Number(f.monthDay) < 1 || Number(f.monthDay) > 31)) {
      return '每月日期必须在 1-31 之间。';
    }
  }
  return '';
});

/** 用表单当前值造一个临时计划，只为了算「接下来几次」和冲突 */
const previewPlan = computed<SchedulePlan | null>(() => {
  const f = form.value;
  if (!f.did || !f.recordid || !f.rr) return null;
  const dom = domains.value.find((d) => d.id === Number(f.did));
  const domain = dom?.name || '';
  return {
    id: f.id || -1,
    did: Number(f.did),
    rr: f.rr,
    domain,
    fqdn: f.rr === '@' ? domain : `${f.rr}.${domain}`,
    recordId: f.recordid,
    line: f.line,
    ttl: f.ttl || null,
    snapshot: currentRecordValue.value || null,
    action: f.action,
    after: f.action === 'modify' ? f.after.trim() || null : null,
    pattern: f.pattern,
    time: f.time,
    weekday: f.pattern === 'weekly' ? f.weekday : undefined,
    monthDay: f.pattern === 'monthly' ? Number(f.monthDay) : undefined,
    onceAt: f.pattern === 'once' && f.date ? `${f.date} ${f.time}` : null,
    active: true,
    remark: f.remark,
    addtime: '',
    lastAt: 0,
    nextAt: 0,
    retry: 0,
    recordinfoOk: f.action !== 'modify' || !!f.recordinfo,
  };
});
const preview = computed(() => (previewPlan.value ? nextRunsOf(previewPlan.value, 3) : []));
const previewConflict = computed(() => {
  const p = previewPlan.value;
  if (!p) return '';
  const at = nextRunOf(p);
  if (!at) return '';
  for (const other of plans.value) {
    if (!other.active || other.id === p.id || other.fqdn !== p.fqdn) continue;
    const oa = nextRunOf(other);
    if (!oa) continue;
    const gap = Math.abs(oa.getTime() - at.getTime()) / 60000;
    if (gap <= 30) {
      return `和 #${other.id}（${patternText(other, oa)}）只差 ${Math.round(gap)} 分钟，后执行的会覆盖先执行的。`;
    }
  }
  return '';
});

async function save() {
  touched.value = true;
  if (!formOk.value) return;
  const f = form.value;
  saving.value = true;
  try {
    const body = {
      did: Number(f.did),
      rr: f.rr.trim(),
      recordid: f.recordid,
      type: f.pattern === 'once' ? 0 : 1,
      cycle: f.pattern === 'weekly' ? 1 : f.pattern === 'monthly' ? 2 : 0,
      switchtype: switchtypeOfAction(f.action),
      switchdate: f.pattern === 'weekly' ? String(backendWeekdayFromUi(f.weekday)) : f.pattern === 'monthly' ? String(f.monthDay) : '',
      switchtime: f.pattern === 'once' ? `${f.date} ${f.time}` : f.time,
      value: f.action === 'modify' ? f.after.trim() : '',
      line: f.line,
      recordinfo: f.action === 'modify' ? f.recordinfo : '',
      remark: f.remark.trim(),
    };
    const res: any = f.id
      ? await api('PUT', `/schedule/tasks/${f.id}`, body)
      : await api('POST', '/schedule/tasks', body);
    if (res?.code !== 0) {
      appToast.error(res?.msg || '保存失败');
      return;
    }
    editing.value = false;
    sel.value = null;
    appToast.ok(res.msg || '已保存');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '保存失败');
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
/* ---------- 结论带 ---------- */
.sc-brief {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
  border: 1px solid var(--line-2);
  border-radius: var(--r-md);
  background: var(--surface);
}
.sc-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 32%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.sc-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 6%, var(--surface));
}
.sc-brief-ico {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
}
.sc-brief.danger .sc-brief-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.sc-brief.warn .sc-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.sc-brief-ico svg {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.sc-brief-t {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sc-brief-t b {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.sc-brief-t span {
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.5;
}
.sc-brief-go {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11.5px;
  white-space: nowrap;
  cursor: pointer;
}
.sc-brief-go:hover {
  color: var(--text);
  border-color: var(--line-3);
}
.sc-brief-go svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}

/* ---------- 7 天 ---------- */
.sc-agenda {
  padding: 14px 16px 12px;
  margin-bottom: 14px;
}
.sc-agenda-h {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 10px;
}
.sc-agenda-h b {
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}
.sc-agenda-h span {
  font-size: 10px;
  color: var(--text-4);
}
.sc-agenda-h em {
  margin-left: auto;
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
}
.sc-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
}
.sc-day {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: color-mix(in srgb, var(--text) 2%, transparent);
  padding: 8px 8px 7px;
  min-height: 108px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.sc-day.empty {
  background: transparent;
  border-style: dashed;
}
.sc-day-h {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin-bottom: 2px;
}
.sc-day-h b {
  font-size: 11px;
  font-weight: 600;
}
.sc-day-h span {
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-4);
}
.sc-day-h em {
  margin-left: auto;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-3);
}
.sc-slot {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  padding: 2px 3px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-2);
  font-size: 9.5px;
  text-align: left;
  cursor: pointer;
  min-width: 0;
}
.sc-slot:hover {
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text);
}
.sc-slot:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.sc-slot-t {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-3);
  flex: 0 0 auto;
}
.sc-slot-d {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  flex: 0 0 auto;
  background: var(--text-4);
}
.sc-slot-d.info {
  background: var(--info);
}
.sc-slot-d.ok {
  background: var(--ok);
}
.sc-slot-d.warn {
  background: var(--warn);
}
.sc-slot-d.danger {
  background: var(--danger);
}
.sc-slot-n {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-more,
.sc-none {
  margin-top: auto;
  font-size: 8.5px;
  color: var(--text-4);
  padding-left: 3px;
}

/* ---------- 布局 ---------- */
.sc-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 318px;
  gap: 16px;
  align-items: start;
}
.sc-main {
  min-width: 0;
}
.sc-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.sc-seg {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.sc-seg button {
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.sc-seg button:hover {
  color: var(--text);
}
.sc-seg button.on {
  background: color-mix(in srgb, var(--text) 10%, transparent);
  color: var(--text);
  font-weight: 600;
}
.sc-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--danger) 18%, transparent);
  color: var(--danger);
}
.sc-search {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface);
  min-width: 0;
  max-width: 220px;
}
.sc-search svg {
  width: 13px;
  height: 13px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.8;
  flex: 0 0 auto;
}
.sc-search input {
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 11.5px;
  width: 100%;
  min-width: 0;
}
.sc-search-x {
  border: 0;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
  display: grid;
  place-items: center;
  padding: 0;
}
.sc-search-x svg {
  width: 12px;
  height: 12px;
}

/* ---------- 行 ---------- */
.sc-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sc-item {
  display: grid;
  grid-template-areas: 't i p n s g';
  grid-template-columns: 56px minmax(0, 1fr) 82px 82px 84px 14px;
  align-items: center;
  gap: 12px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease), background var(--dur-1) var(--ease);
}
.sc-item:hover {
  border-color: var(--line-3);
  background: color-mix(in srgb, var(--text) 2.5%, var(--surface));
}
.sc-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.sc-item.sel {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: color-mix(in srgb, var(--accent) 4%, var(--surface));
}
.sc-item.st-off {
  opacity: 0.72;
}
.sc-item.st-off:hover {
  opacity: 1;
}
.sc-time {
  grid-area: t;
  text-align: center;
  border-right: 1px solid var(--line);
  padding-right: 8px;
}
.sc-time b {
  display: block;
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 500;
  letter-spacing: -0.01em;
}
.sc-time span {
  font-size: 9px;
  color: var(--text-4);
}
.sc-id {
  grid-area: i;
  min-width: 0;
}
.sc-id-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.sc-fqdn {
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sc-change {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  min-width: 0;
  font-size: 10px;
  color: var(--text-3);
  white-space: nowrap;
}
.sc-change code {
  font-family: var(--font-mono);
  font-size: 10px;
  background: transparent;
  padding: 0;
}
.sc-old {
  color: var(--text-3);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 60%, transparent);
  max-width: min(180px, 24vw);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 0 1 auto;
}
.sc-new {
  color: var(--accent);
  max-width: min(190px, 26vw);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 0 1 auto;
}
.sc-new.same {
  color: var(--warn);
}
.sc-change svg {
  width: 11px;
  height: 11px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
  flex: 0 0 auto;
}
.sc-act {
  color: var(--text-2);
}
.sc-act.danger {
  color: var(--danger);
}
.sc-act.warn {
  color: var(--warn);
}
.sc-act-v {
  color: var(--text-4);
}
.sc-remark {
  margin-left: 6px;
  padding-left: 7px;
  border-left: 1px solid var(--line-2);
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 0 1 auto;
  min-width: 0;
}
.sc-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 18px;
  padding: 0 5px;
  border-radius: 5px;
  border: 1px solid transparent;
  font-size: 9.5px;
  white-space: nowrap;
}
.sc-chip svg {
  width: 9px;
  height: 9px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.4;
}
.sc-chip.info {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 11%, transparent);
  border-color: color-mix(in srgb, var(--info) 18%, transparent);
}
.sc-chip.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, transparent);
  border-color: color-mix(in srgb, var(--ok) 18%, transparent);
}
.sc-chip.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  border-color: color-mix(in srgb, var(--warn) 20%, transparent);
}
.sc-chip.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 11%, transparent);
  border-color: color-mix(in srgb, var(--danger) 20%, transparent);
}
.sc-chip.muted {
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
.sc-plan {
  grid-area: p;
}
.sc-plan b {
  display: block;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
}
.sc-plan span {
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
}
.sc-next {
  grid-area: n;
}
.sc-next b {
  display: block;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
}
.sc-next span {
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sc-state {
  grid-area: s;
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.sc-state b {
  font-size: 10px;
  font-weight: 500;
  color: var(--text-2);
}
.sc-state > span:last-child {
  flex-basis: 100%;
  padding-left: 11px;
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
}
.sc-dot {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  background: var(--text-4);
  flex: 0 0 auto;
}
.sc-dot.ok {
  background: var(--ok);
}
.sc-dot.bad {
  background: var(--danger);
}
.sc-dot.skip {
  background: var(--warn);
}
.sc-dot.off {
  background: var(--line-3);
}
.sc-go {
  grid-area: g;
  width: 13px;
  height: 13px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
}
.sc-skel {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 13px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
}

/* ---------- 右栏 ---------- */
.sc-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.sc-card {
  padding: 14px 15px 13px;
}
.sc-card-h {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.sc-card-h b {
  font-size: 12.5px;
  font-weight: 600;
}
.sc-hint {
  margin-left: auto;
  font-size: 10px;
  color: var(--text-4);
}
.sc-empty-line {
  font-size: 10.5px;
  color: var(--text-4);
  padding: 6px 0 2px;
}
.sc-soon {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sc-soon-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  font-size: 10.5px;
  text-align: left;
  cursor: pointer;
  min-width: 0;
}
.sc-soon-row:hover {
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text);
}
.sc-soon-t {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
  flex: 0 0 auto;
}
.sc-soon-d {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  flex: 0 0 auto;
  background: var(--text-4);
}
.sc-soon-d.info {
  background: var(--info);
}
.sc-soon-d.ok {
  background: var(--ok);
}
.sc-soon-d.warn {
  background: var(--warn);
}
.sc-soon-d.danger {
  background: var(--danger);
}
.sc-soon-n {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-soon-l {
  font-size: 9px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.sc-card-note {
  margin: 9px 0 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}
.sc-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 7px 0;
  border: 0;
  border-top: 1px solid var(--line);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.sc-check:first-of-type {
  border-top: 0;
  padding-top: 0;
}
.sc-check-ico {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ok) 14%, transparent);
  color: var(--ok);
  margin-top: 1px;
}
.sc-check-ico svg {
  width: 9px;
  height: 9px;
  stroke: currentColor;
  fill: none;
  stroke-width: 3;
}
.sc-check.warn .sc-check-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.sc-check.danger .sc-check-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.sc-check-b {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sc-check-b b {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-2);
}
.sc-check-b span {
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.sc-check > em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
}
.sc-check.danger > em {
  color: var(--danger);
}
.sc-check.warn > em {
  color: var(--warn);
}
.sc-runs {
  display: flex;
  flex-direction: column;
}
.sc-run {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 6px 0;
  border-top: 1px solid var(--line);
}
.sc-run:first-child {
  border-top: 0;
  padding-top: 0;
}
.sc-run-dot {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  flex: 0 0 auto;
  margin-top: 4px;
  background: var(--ok);
}
.sc-run-dot.failed {
  background: var(--danger);
}
.sc-run-dot.skipped {
  background: var(--warn);
}
.sc-run-b {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.sc-run-b b {
  font-size: 10px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sc-run-b span {
  font-size: 9px;
  color: var(--text-4);
}
.sc-run > em {
  font-style: normal;
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
}

/* ---------- 抽屉 ---------- */
.sc-change-card {
  display: flex;
  align-items: stretch;
  gap: 10px;
  padding: 12px 13px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
}
.sc-change-card.info {
  border-color: color-mix(in srgb, var(--info) 26%, transparent);
  background: color-mix(in srgb, var(--info) 5%, var(--surface));
}
.sc-change-card.danger {
  border-color: color-mix(in srgb, var(--danger) 28%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, var(--surface));
}
.sc-change-card.warn {
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, var(--surface));
}
.sc-change-l,
.sc-change-r {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.sc-change-l span,
.sc-change-r span {
  font-size: 9px;
  color: var(--text-4);
}
.sc-change-card code {
  font-family: var(--font-mono);
  font-size: 12px;
  word-break: break-all;
  background: transparent;
  padding: 0;
}
.sc-change-l code {
  color: var(--text-3);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 55%, transparent);
}
.sc-change-r code {
  color: var(--text);
  font-weight: 500;
}
.sc-change-r code.same {
  color: var(--warn);
}
.sc-change-r code.danger {
  color: var(--danger);
}
.sc-change-arrow {
  width: 14px;
  height: 14px;
  align-self: center;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
  flex: 0 0 auto;
}
.sc-tll {
  margin: -4px 0 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}
.sc-alert {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--danger) 28%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-2);
}
.sc-alert svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: var(--danger);
  fill: none;
  stroke-width: 2;
  margin-top: 1px;
}
.sc-foot-note {
  margin: 2px 0 0;
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.sc-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 12px;
}
.sc-facts div {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sc-facts span {
  font-size: 9.5px;
  color: var(--text-4);
}
.sc-facts b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sc-facts b.sc-bad {
  color: var(--danger);
}
.sc-remark-line {
  margin: -2px 0 0;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-3);
}
.sc-sec h4 {
  margin: 0 0 8px;
  font-size: 11.5px;
  font-weight: 600;
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.sc-sec h4 em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  font-weight: 400;
}
.sc-upcoming {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
}
.sc-up {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-top: 1px solid var(--line);
  font-size: 10.5px;
  color: var(--text-2);
  background: var(--surface);
}
.sc-up:first-child {
  border-top: 0;
}
.sc-up.first {
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}
.sc-up-dot {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  background: var(--line-3);
  flex: 0 0 auto;
}
.sc-up.first .sc-up-dot {
  background: var(--accent);
}
.sc-up b {
  font-weight: 500;
  min-width: 56px;
}
.sc-up em {
  font-style: normal;
  color: var(--text-4);
  font-size: 9.5px;
  flex: 1;
}
.sc-up span.tnum {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
}
.sc-risks {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
}
.sc-risk {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-top: 1px solid var(--line);
  background: var(--surface);
}
.sc-risk:first-child {
  border-top: 0;
}
.sc-risk-ico {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 99px;
  background: color-mix(in srgb, var(--ok) 13%, transparent);
  color: var(--ok);
  margin-top: 1px;
}
.sc-risk-ico svg {
  width: 9px;
  height: 9px;
  stroke: currentColor;
  fill: none;
  stroke-width: 3;
}
.sc-risk.warn .sc-risk-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.sc-risk.danger .sc-risk-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.sc-risk > div {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sc-risk b {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-2);
}
.sc-risk span {
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.sc-history {
  display: flex;
  flex-direction: column;
}
.sc-hrow {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 6px 0;
  border-top: 1px solid var(--line);
}
.sc-hrow:first-child {
  border-top: 0;
}
.sc-hwhen {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  width: 64px;
  flex: 0 0 auto;
}
.sc-hnote {
  font-size: 10px;
  color: var(--text-2);
  line-height: 1.5;
}

/* ---------- 弹窗 ---------- */
.sc-confirm {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-2);
}
.sc-confirm-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 11px;
}
.sc-confirm-row span {
  width: 36px;
  flex: 0 0 auto;
  color: var(--text-4);
}
.sc-confirm-row code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  background: transparent;
  padding: 0;
  color: var(--text-2);
  word-break: break-all;
}
.sc-confirm-row code.hl {
  color: var(--accent);
}
.sc-confirm-note {
  margin: 10px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.sc-confirm-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-2);
}
.sc-form {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.sc-form-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 28px;
}
.sc-label {
  width: 52px;
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--text-3);
}
.sc-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.sc-field > span {
  font-size: 10.5px;
  color: var(--text-3);
}
.sc-field input,
.sc-field select {
  width: 100%;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text);
  font-size: 12px;
  padding: 8px 10px;
  font-family: inherit;
  outline: none;
}
.sc-field input:focus,
.sc-field select:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
.sc-form-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.sc-form-hint {
  margin: -4px 0 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}
.sc-form-warn {
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
  border-radius: 8px;
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-2);
}
.sc-form-warn svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: var(--danger);
  fill: none;
  stroke-width: 2;
  margin-top: 1px;
}
.sc-form-warn.warn {
  border-color: color-mix(in srgb, var(--warn) 28%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
}
.sc-form-warn.warn svg {
  stroke: var(--warn);
}
.sc-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--accent) 5%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
  font-size: 10px;
  color: var(--text-3);
}
.sc-preview b {
  font-weight: 500;
  color: var(--text-2);
  font-family: var(--font-mono);
  font-size: 9.5px;
}
.sc-preview em {
  font-style: normal;
  color: var(--text-4);
}
.sc-err {
  margin: 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--danger);
  display: flex;
  align-items: flex-start;
  gap: 5px;
}
.sc-err svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
  margin-top: 1px;
}

/* ---------- 响应式 ---------- */
@media (max-width: 1280px) {
  .sc-item {
    grid-template-areas: 't i p s g';
    grid-template-columns: 56px minmax(0, 1fr) 78px 84px 14px;
  }
  .sc-next {
    display: none;
  }
}
@media (max-width: 1100px) {
  .sc-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .sc-brief {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr);
    gap: 8px 10px;
    align-items: start;
  }
  .sc-brief-t {
    grid-column: 2;
  }
  .sc-brief-go {
    grid-column: 2;
    margin: 0;
    justify-self: start;
  }
  .sc-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .sc-week {
    display: flex;
    overflow-x: auto;
    gap: 8px;
    padding-bottom: 4px;
  }
  .sc-day {
    flex: 0 0 150px;
    min-height: 104px;
  }
}
@media (max-width: 900px) {
  .sc-item {
    grid-template-areas: 't i g';
    grid-template-columns: 50px minmax(0, 1fr) 14px;
    row-gap: 7px;
  }
  .sc-plan,
  .sc-state {
    display: none;
  }
  .sc-time {
    border-right: 0;
    text-align: left;
    padding-right: 0;
  }
  .sc-change .sc-remark {
    display: none;
  }
}
@media (max-width: 760px) {
  .sc-side {
    display: flex;
  }
  .sc-agenda-h {
    flex-wrap: wrap;
    row-gap: 2px;
  }
  .sc-agenda-h em {
    margin-left: 0;
  }
  .sc-facts {
    grid-template-columns: 1fr 1fr;
  }
  .sc-form-2 {
    grid-template-columns: 1fr;
  }
  .sc-bar {
    flex-wrap: wrap;
  }
  .sc-search {
    margin-left: 0;
    max-width: none;
    flex: 1 1 100%;
  }
  .sc-upcoming {
    font-size: 10px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sc-item,
  .sc-slot {
    transition: none;
  }
}


/* ---------- 第 84 阶段：近 7 天健康度（任务健康度接口的逐日格） ---------- */
.sc-beats {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
}
.sc-beat {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 7px 4px 6px;
  text-align: center;
  background: color-mix(in srgb, var(--text) 2%, transparent);
  min-width: 0;
}
.sc-beat b {
  display: block;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  font-weight: 500;
}
.sc-beat span {
  display: block;
  margin-top: 3px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-beat.beat-s {
  border-color: color-mix(in srgb, var(--ok) 32%, transparent);
  background: color-mix(in srgb, var(--ok) 8%, transparent);
}
.sc-beat.beat-s span { color: var(--ok); }
.sc-beat.beat-p {
  border-color: color-mix(in srgb, var(--warn) 32%, transparent);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
}
.sc-beat.beat-p span { color: var(--warn); }
.sc-beat.beat-f {
  border-color: color-mix(in srgb, var(--danger) 36%, transparent);
  background: color-mix(in srgb, var(--danger) 9%, transparent);
}
.sc-beat.beat-f span { color: var(--danger); }
.sc-beat.beat-m span { color: var(--text-3); }


/* ---------------- 阶段 9：定时变更镜像骨架与错误态 ---------------- */
.sc-brief--mirror {
  align-items: center;
}
.sc-m-bico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex: 0 0 auto;
}
.sc-brief-t .sc-m-btitle {
  display: block;
  width: 190px;
  max-width: 70%;
  height: 12px;
}
.sc-brief-t .sc-m-bsub {
  display: block;
  width: 260px;
  max-width: 90%;
  height: 9px;
  margin-top: 7px;
}
.sc-m-bbtn {
  width: 84px;
  height: 26px;
  border-radius: 8px;
  flex: 0 0 auto;
}
.sc-m-kpi {
  display: inline-block;
  width: 44px;
  height: 24px;
  vertical-align: middle;
}
.sc-m-kpid {
  display: inline-block;
  width: 130px;
  height: 10px;
  vertical-align: middle;
}
.sc-item--mirror {
  cursor: default;
  pointer-events: none;
}
.sc-item--mirror .sk-b {
  display: block;
}
.sc-m-time {
  width: 42px;
  height: 14px;
  margin: 0 auto 6px;
}
.sc-m-pat {
  width: 34px;
  height: 8px;
  margin: 0 auto;
}
.sc-id .sc-m-name {
  width: 150px;
  max-width: 48%;
  height: 12px;
}
.sc-m-chip {
  width: 44px;
  height: 15px;
  border-radius: 99px;
}
.sc-change .sc-m-line {
  width: 170px;
  max-width: 48%;
  height: 10px;
}
.sc-change .sc-m-line.short {
  width: 96px;
}
.sc-m-plan {
  width: 64px;
  height: 11px;
}
.sc-m-plansub {
  width: 82px;
  height: 8px;
  margin-top: 6px;
}
.sc-m-next {
  width: 96px;
  height: 11px;
}
.sc-m-state {
  width: 60px;
  height: 11px;
}
.sc-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}

/* 阶段 9：未来 7 天与侧栏骨架 */
.sc-agenda--mirror .sc-day {
  min-height: 113px;
}
.sc-m-daylab {
  display: inline-block;
  width: 34px;
  height: 11px;
  vertical-align: middle;
}
.sc-m-daysub {
  display: inline-block;
  width: 22px;
  height: 8px;
  margin-left: 6px;
  vertical-align: middle;
}
.sc-m-slotrow {
  display: block;
  width: 100%;
  height: 20px;
  margin-top: 8px;
  border-radius: 6px;
}
.sc-card--mirror {
  pointer-events: none;
}
.sc-card--mirror .sk-b {
  display: block;
}
.sc-m-sideh {
  width: 96px;
  height: 11px;
  margin-bottom: 14px;
}
.sc-m-siderow {
  width: 100%;
  height: 28px;
  margin-top: 8px;
  border-radius: 7px;
}
</style>
