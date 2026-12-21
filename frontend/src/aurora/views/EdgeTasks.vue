<template>
  <section class="view is-active" data-view="edge-tasks">
    <div class="eg-page">
      <TopProgress :active="loading && loadedOnce" />
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Assets / Edge Tasks</div>
          <h1>边缘任务</h1>
          <p>
            刷新是把旧内容从节点上赶走，预热是提前把新内容拉过去——方向相反，但都是向 CDN 厂商提交一条任务。这一页记录每次提交的真实回执：哪些条厂商已受理、哪些条失败、失败原因是什么。
          </p>
        </div>
        <div class="page-actions">
          <AButton size="sm" :loading="loading" @click="load(true)">
            <RefreshOutline />刷新任务列表
          </AButton>
          <AButton size="sm" variant="primary" :disabled="firstLoading" @click="openCreate"><AddOutline />新建任务</AButton>
        </div>
      </div>

      <!-- 结论带 -->
      <div v-if="firstLoading" class="eg-brief eg-brief-mirror" aria-busy="true" aria-label="正在加载边缘任务概览">
        <span class="sk-b eg-m-bico" />
        <div class="eg-brief-t">
          <span class="sk-b eg-m-bt" />
          <span class="sk-b eg-m-bs" />
        </div>
        <span class="sk-b eg-m-bgo" />
      </div>
      <div v-else-if="brief" class="eg-brief" :class="brief.tone">
        <div class="eg-brief-ico">
          <CheckmarkCircleOutline v-if="brief.tone === 'calm'" />
          <AlertCircleOutline v-else />
        </div>
        <div class="eg-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button class="eg-brief-go" @click="briefAction">
          {{ brief.cta }}
          <ChevronForwardOutline />
        </button>
      </div>

      <!-- KPI -->
      <div class="kpi-row">
        <div class="kpi">
          <div class="l"><RefreshOutline />今日刷新</div>
          <div class="v tnum"><span v-if="firstLoading" class="sk-b eg-m-kv" /><template v-else>{{ fmtNum(kpi?.refreshToday) }}<small>条</small></template></div>
          <div class="d"><span v-if="firstLoading" class="sk-b eg-m-kd" /><template v-else>今日提交 {{ fmtNum(kpi?.refreshToday ?? 0) }} 条 · 后端不提供配额接口</template></div>
        </div>
        <div class="kpi" :class="{ 'kpi-danger': !firstLoading && (kpi?.failedPending ?? 0) > 0 }">
          <div class="l"><AlertCircleOutline />失败待重试</div>
          <div class="v tnum"><span v-if="firstLoading" class="sk-b eg-m-kv" /><template v-else>{{ kpi?.failedPending ?? '—' }}<small>条</small></template></div>
          <div class="d"><span v-if="firstLoading" class="sk-b eg-m-kd" /><template v-else>{{ kpi?.failedTasks ? `涉及 ${kpi.failedTasks} 个任务` : '没有失败的条目' }}</template></div>
        </div>
        <div class="kpi">
          <div class="l"><CloudDownloadOutline />预热受理率</div>
          <div class="v tnum"><span v-if="firstLoading" class="sk-b eg-m-kv" /><template v-else>{{ kpi?.preheatRate ?? '—' }}<small>%</small></template></div>
          <div class="d"><span v-if="firstLoading" class="sk-b eg-m-kd" /><template v-else>近 24 小时 · 平均提交 {{ kpi?.originMs || '—' }} ms</template></div>
        </div>
        <div class="kpi">
          <div class="l"><TimeOutline />平均提交耗时</div>
          <div class="v tnum"><span v-if="firstLoading" class="sk-b eg-m-kv" /><template v-else>{{ kpi?.avgSec || '—' }}<small>秒</small></template></div>
          <div class="d"><span v-if="firstLoading" class="sk-b eg-m-kd" /><template v-else>P95 {{ kpi?.p95Sec ? fmtDur(kpi.p95Sec) : '—' }}</template></div>
        </div>
      </div>

      <!-- 首次加载失败：给出错误与重试，不伪装成「还没有边缘任务」 -->
      <div v-if="loadError && !o" class="card empty-state eg-loaderr">
        <WarningOutline />
        <div>边缘任务加载失败</div>
        <span>请检查网络或后端服务后重试；页面不会把失败显示成空列表。</span>
        <AButton size="sm" variant="primary" :loading="loading" @click="load(true)">重新加载</AButton>
      </div>

      <div v-else class="eg-split">
        <div class="eg-main">
          <div class="eg-bar">
            <div class="eg-seg">
              <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">
                {{ f.label }}<em v-if="f.key === 'fail' && failCount">{{ failCount }}</em>
              </button>
            </div>
            <span class="eg-live" :class="{ on: queueDepth > 0 }">
              <i />{{ queueDepth ? `队列 ${queueDepth}` : '同步提交' }}
            </span>
          </div>

          <div v-if="firstLoading" class="eg-list" aria-busy="true" aria-label="正在加载边缘任务">
            <div v-for="i in 5" :key="i" class="eg-item eg-m-row">
              <span class="sk-b eg-m-kind" />
              <div class="eg-id">
                <div class="eg-id-top">
                  <span class="sk-b eg-m-title" />
                  <span class="sk-b eg-m-chip" />
                </div>
                <div class="eg-id-sub">
                  <span class="sk-b eg-m-sub" />
                </div>
              </div>
              <div class="eg-prog">
                <span class="sk-b eg-m-track" />
                <div class="eg-prog-l">
                  <span class="sk-b eg-m-pl" />
                  <span class="sk-b eg-m-ps" />
                </div>
              </div>
              <div class="eg-num">
                <span class="sk-b eg-m-num" />
                <span class="sk-b eg-m-cap" />
              </div>
              <div class="eg-when">
                <span class="sk-b eg-m-num" />
                <span class="sk-b eg-m-cap" />
              </div>
              <span class="sk-b eg-m-go" />
            </div>
          </div>

          <div v-else-if="!list.length" class="empty-state">
            <LayersOutline />
            <b>{{ o ? '没有符合条件的任务' : '还没有边缘任务' }}</b>
            <span>{{ o ? '换个筛选条件看看。' : '刷新缓存或预热内容，提交后会在这里看到下发到每个节点的进度。' }}</span>
            <AButton v-if="!o" size="sm" @click="openCreate"><AddOutline />新建任务</AButton>
          </div>

          <div v-else class="eg-list">
            <article
              v-for="t in list"
              :key="t.id"
              v-row
              class="eg-item"
              :class="[`st-${t.status}`, { sel: sel && sel.id === t.id }]"
              @click="open(t)"
            >
              <span class="eg-kind" :class="KIND_META[t.kind].tone">
                <CloudDownloadOutline v-if="t.kind === 'preheat'" />
                <RefreshOutline v-else />
              </span>

              <div class="eg-id">
                <div class="eg-id-top">
                  <b class="eg-target">{{ t.target }}</b>
                  <span class="eg-chip" :class="STATUS_META[t.status].tone">{{ STATUS_META[t.status].label }}</span>
                  <span v-if="t.retryOf" class="eg-retry">重试 #{{ t.retryOf }}</span>
                </div>
                <div class="eg-id-sub">
                  <span class="eg-chip ghost">{{ KIND_META[t.kind].label }}</span>
                  <span class="eg-site">{{ t.site }}</span>
                  <i class="eg-dot" />
                  <span>{{ t.by }} · {{ triggerText(t) }}</span>
                  <span v-if="t.status === 'queued' && t.queueAhead" class="eg-ahead">前面 {{ t.queueAhead }} 个</span>
                  <span v-else-if="t.note" class="eg-note" :title="t.note">有备注</span>
                </div>
              </div>

              <div class="eg-prog">
                <div class="eg-track" :class="{ indet: t.status === 'running' && t.total === 1 && !t.ok }">
                  <i class="ok" :style="{ width: progressOf(t).okPct + '%' }" />
                  <i class="bad" :style="{ width: progressOf(t).failPct + '%' }" />
                </div>
                <div class="eg-prog-l">
                  <b class="tnum" :class="{ bad: t.status === 'failed' }">{{ progressLabel(t) }}</b>
                  <span>{{ t.status === 'queued' ? '等待提交' : `${t.ok}/${t.total} 已受理` }}</span>
                </div>
              </div>

              <div class="eg-num">
                <b class="tnum">{{ t.ok }}<i>/{{ t.total }}</i></b>
                <span>{{ unitOf(t) }}</span>
              </div>

              <div class="eg-when">
                <b class="tnum">{{ whenText(t) }}</b>
                <span>{{ t.status === 'running' ? `已用 ${fmtDur(t.durSec)}` : t.status === 'queued' ? '排队中' : `用时 ${fmtDur(t.durSec)}` }}</span>
              </div>

              <button
                v-if="t.status === 'failed' || t.status === 'partial'"
                type="button"
                class="eg-retry-btn"
                :class="{ 'is-busy': retryBusy === t.id }"
                :disabled="!!retryBusy || saving"
                :title="`只重试 ${t.failed} 条失败项`"
                @click.stop="retry(t)"
              >
                <RepeatOutline />
              </button>
              <ChevronForwardOutline v-else class="eg-go" />
            </article>
          </div>
        </div>

        <!-- 右栏：首屏镜像骨架 -->
        <aside v-if="firstLoading" class="eg-side" aria-busy="true" aria-label="正在加载边缘任务侧栏">
          <div class="card eg-card">
            <div class="eg-card-h">
              <b><span class="sk-b eg-m-h" /></b>
              <span class="sk-b eg-m-hs" />
            </div>
            <div v-for="n in 4" :key="n" class="eg-card-line">
              <span class="sk-b eg-m-k" />
              <span class="sk-b eg-m-v" />
            </div>
          </div>
          <div class="card eg-card">
            <div class="eg-card-h">
              <b><span class="sk-b eg-m-h" /></b>
              <span class="sk-b eg-m-hs" />
            </div>
            <span class="sk-b eg-m-bars" />
          </div>
          <div class="card eg-card">
            <div class="eg-card-h">
              <b><span class="sk-b eg-m-h" /></b>
              <span class="sk-b eg-m-hs" />
            </div>
            <div v-for="n in 2" :key="n" class="eg-card-line">
              <span class="sk-b eg-m-dot2" />
              <span class="sk-b eg-m-k" />
              <span class="sk-b eg-m-v" />
            </div>
          </div>
        </aside>

        <aside v-else class="eg-side">
          <div class="card eg-card">
            <div class="eg-card-h">
              <b>执行方式</b>
              <span class="eg-hint">同步提交</span>
            </div>
            <div class="eg-engine">
              <div><span>任务批次</span><b class="tnum">{{ o?.tasks.length ?? '—' }} 个</b></div>
              <div><span>失败条目</span><b class="tnum">{{ kpi?.failedPending ?? '—' }} 条</b></div>
              <div><span>计划任务</span><b class="tnum">{{ o?.jobs.length ?? '—' }} 个</b></div>
              <div><span>已启用</span><b class="tnum">{{ activeJobs }} 个</b></div>
            </div>
            <p class="eg-card-note">
              刷新/预热是同步调用厂商接口：返回后立即写入 cdn_cache_task，没有节点级异步队列。后端也不提供配额接口，页面不再显示配额与节点进度。
            </p>
          </div>

          <div class="card eg-card">
            <div class="eg-card-h">
              <b>24 小时提交密度</b>
              <span class="eg-hint">刷新 + 预热</span>
            </div>
            <div class="eg-hours">
              <div
                v-for="h in o?.hourly || []"
                :key="h.h"
                class="eg-hour"
                :title="`${h.h}:00 · 刷新 ${h.purge} 条 · 预热 ${h.preheat} 条`"
              >
                <i class="pre" :style="{ height: barH(h.preheat) }" />
                <i class="pur" :style="{ height: barH(h.purge) }" />
              </div>
            </div>
            <div class="eg-hours-x"><span>00</span><span>06</span><span>12</span><span>18</span><span>现在</span></div>
            <div class="eg-legend">
              <span><i class="pur" />刷新</span>
              <span><i class="pre" />预热</span>
            </div>
          </div>

          <div class="card eg-card">
            <div class="eg-card-h">
              <b>计划任务</b>
              <span class="eg-hint">{{ activeJobs }} / {{ o?.jobs.length || 0 }} 启用</span>
            </div>
            <div class="eg-jobs">
              <div v-for="j in o?.jobs || []" :key="j.id" class="eg-job" v-row @click="openJob(j)">
                <span class="eg-job-dot" :class="j.enabled ? (j.lastStatus || 'never') : 'off'" />
                <div class="eg-job-t">
                  <b>{{ j.name }}</b>
                  <em>{{ jobCycleLabel(j) }}<template v-if="j.enabled"> · 下次 {{ fmtIn(j.nextMin) }}</template></em>
                </div>
                <span class="eg-job-n tnum" :title="`${j.urls} 条内容`">{{ j.urls }}</span>
                <button
                  class="eg-sw"
                  :class="{ on: j.enabled, 'is-busy': jobBusyId === j.id }"
                  :disabled="jobBusyId === j.id"
                  role="switch"
                  :aria-checked="j.enabled"
                  :title="j.enabled ? '暂停' : '启用'"
                  @click.stop="toggleJob(j)"
                >
                  <i />
                </button>
              </div>
            </div>
            <p class="eg-card-note">暂停只影响后续自动提交，历史任务和正在跑的不受影响。</p>
          </div>

          <div v-if="o?.reasons.length" class="card eg-card">
            <div class="eg-card-h">
              <b>失败原因</b>
              <span class="eg-hint">近 24 小时</span>
            </div>
            <button v-for="r in o.reasons" :key="r.label" class="eg-reason" @click="focusReason(r.label)">
              <div class="eg-reason-top">
                <b>{{ r.label }}</b>
                <em class="tnum">{{ r.count }}</em>
              </div>
              <div class="eg-reason-bar"><i :class="r.tone" :style="{ width: reasonPct(r.count) + '%' }" /></div>
              <span>{{ r.hint }}</span>
            </button>
          </div>
        </aside>
      </div>

      <!-- 详情抽屉 -->
      <div v-if="sel" class="overlay show" @click.self="sel = null">
        <AuroraDrawer
          :show="true"
          size="lg"
          :busy="retryBusy === sel.id"
          :meta="`${KIND_META[sel.kind].label} · #${sel.id}${sel.retryOf ? ` · 重试 #${sel.retryOf}` : ''}`"
          :title="sel.target"
          :subtitle="`${sel.site}${sel.provider && sel.provider !== '—' ? ` · ${sel.provider}` : ''}`"
          :tone="STATUS_META[sel.status].tone"
          @update:show="(v: boolean) => !v && (sel = null)"
        >
          <template #icon>
            <CloudDownloadOutline v-if="sel.kind === 'preheat'" />
            <RefreshOutline v-else />
          </template>
          <template #tags>
            <span class="eg-chip" :class="STATUS_META[sel.status].tone">{{ STATUS_META[sel.status].label }}</span>
          </template>

          <div class="eg-body">
            <div class="eg-verdict" :class="STATUS_META[sel.status].tone">
              <span>现在的情况</span>
              <b>{{ verdictOf(sel) }}</b>
            </div>

            <div class="eg-facts">
              <div><span>范围</span><b>{{ sel.total }} {{ unitOf(sel) }}</b></div>
              <div><span>站点</span><b>{{ sel.site }}</b></div>
              <div><span>提交人</span><b>{{ sel.by }}</b></div>
              <div><span>触发方式</span><b>{{ triggerText(sel) }}</b></div>
              <div><span>提交时间</span><b class="tnum">{{ fmtAgo(sel.startMinAgo) }}</b></div>
              <div><span>耗时</span><b class="tnum">{{ fmtDur(sel.durSec) }}</b></div>
            </div>

            <section v-if="sel.failures.length" class="eg-sec">
              <h4>失败明细<em>{{ sel.failed }} 条没生效{{ sameReason ? ' · 同一原因' : '' }}</em></h4>
              <div class="eg-fails">
                <div v-for="(f, i) in sel.failures" :key="i" class="eg-fail">
                  <span class="eg-code" :class="codeTone(f.code)">{{ f.code }}</span>
                  <div class="eg-fail-b">
                    <code>{{ f.url }}</code>
                    <span v-if="i === 0 || f.reason !== sel.failures[i - 1].reason">
                      {{ f.reason }}<template v-if="f.hint"> · {{ f.hint }}</template>
                    </span>
                  </div>
                </div>
              </div>
              <p class="eg-sec-note">
                只重试失败的条目，已受理的不会重复提交。改过配置或重新发布之后再点重试。
              </p>
            </section>

            <div class="eg-effect" :class="effectOf(sel).tone">
              <div class="eg-effect-l">
                <span>{{ effectOf(sel).label }}</span>
                <b class="tnum">{{ effectOf(sel).value }}</b>
              </div>
              <p>{{ effectOf(sel).sub }}</p>
            </div>

            <section class="eg-sec">
              <h4>任务到哪一步了<em>{{ KIND_META[sel.kind].dir }}</em></h4>
              <div class="eg-stages">
                <div v-for="(s, i) in stageOf(sel)" :key="s.key" class="eg-stage" :class="s.state">
                  <span class="eg-stage-dot">
                    <CheckmarkOutline v-if="s.state === 'done'" />
                    <CloseOutline v-else-if="s.state === 'bad'" />
                  </span>
                  <b>{{ s.label }}</b>
                  <em>{{ s.note }}</em>
                  <i v-if="i < 3" class="eg-stage-line" />
                </div>
              </div>
            </section>

            <section v-if="sel.nodes" class="eg-sec">
              <h4>厂商回执<em>{{ sel.nodesDone }} / {{ sel.nodes }} 个厂商任务已受理</em></h4>
              <div class="eg-nodes">
                <i v-for="(c, i) in nodeCells(sel)" :key="i" :class="c" />
              </div>
              <div class="eg-legend">
                <span><i class="ok" />已受理</span>
                <span v-if="hasBadNode"><i class="bad" />失败</span>
                <span><i class="todo" />未提交</span>
              </div>
              <p v-if="sel.note" class="eg-sec-note">{{ sel.note }}</p>
            </section>

            <section v-if="relatedTasks.length" class="eg-sec">
              <h4>同站点的最近任务<em>{{ sel.site }}</em></h4>
              <div class="eg-rel">
                <button v-for="r in relatedTasks" :key="r.id" class="eg-rel-row" @click="sel = r">
                  <span class="eg-rel-dot" :class="STATUS_META[r.status].tone" />
                  <span class="eg-rel-t">{{ r.target }}</span>
                  <span class="eg-rel-m tnum">{{ r.ok }}/{{ r.total }}</span>
                  <span class="eg-rel-w">{{ agoShort(r.startMinAgo) }}</span>
                </button>
              </div>
              <p class="eg-sec-note">同一站点的历史任务都在这里；重试只会重跑失败条目，已受理的不会重复提交。</p>
            </section>
          </div>

          <template #foot>
            <AButton v-if="sel.failures.length" size="sm" variant="primary" :loading="retryBusy === sel.id" :disabled="!!retryBusy || saving" @click="retry(sel)">
              <RepeatOutline />重试 {{ sel.failed }} 条
            </AButton>
            <AButton size="sm" variant="ghost" :loading="copying" :disabled="copying || !!retryBusy" @click="copyList(sel)"><CopyOutline />复制清单</AButton>
            <span style="flex: 1" />
            <AButton size="sm" :disabled="retryBusy === sel.id" @click="sel = null">关闭</AButton>
          </template>
        </AuroraDrawer>
      </div>

      <!-- 新建任务 -->
      <AppModal
        v-if="creating"
        :title="form.kind === 'preheat' ? '新建预热' : '新建刷新'"
        subtitle="提交后同步调用厂商刷新/预热接口，回执与失败原因写入任务记录"
        :icon="CloudDownloadOutline"
        :busy="saving"
        @close="creating = false"
      >
        <div class="eg-form">
          <div class="eg-form-row">
            <span class="eg-label">做什么</span>
            <div class="eg-seg">
              <button :class="{ on: form.kind === 'purge' }" @click="setKind('purge')">刷新</button>
              <button :class="{ on: form.kind === 'preheat' }" @click="setKind('preheat')">预热</button>
            </div>
          </div>
          <p class="eg-form-hint">
            {{ form.kind === 'preheat' ? '预热会主动回源把内容拉到节点，适合发布后、活动开始前。' : '刷新会让节点丢掉旧内容，下一次请求回源。适合内容已经更新、但用户还看到旧版。' }}
          </p>

          <label class="eg-field">
            <span>站点</span>
            <input v-model="form.site" list="eg-sites" placeholder="加速域名，例如 shop-example.cn" />
            <datalist id="eg-sites">
              <option v-for="s in siteOptions" :key="s" :value="s" />
            </datalist>
          </label>

          <div v-if="form.kind === 'purge'" class="eg-form-row">
            <span class="eg-label">范围</span>
            <div class="eg-seg">
              <button :class="{ on: form.scope === 'url' }" @click="form.scope = 'url'">URL</button>
              <button :class="{ on: form.scope === 'dir' }" @click="form.scope = 'dir'">目录</button>
            </div>
          </div>

          <template v-if="form.scope !== 'site'">
            <label class="eg-field">
              <span>{{ form.scope === 'dir' ? '目录地址（每行一个，以 / 结尾）' : 'URL（每行一条）' }}</span>
              <textarea
                v-model="form.text"
                rows="5"
                :placeholder="form.scope === 'dir' ? `https://${form.site}/assets/v2/` : `https://${form.site}/sale/1212`"
              />
            </label>
            <div class="eg-count">
              <span>已识别 <b>{{ parsed.count }}</b> 条</span>
              <span v-if="parsed.count">将提交 {{ parsed.count }} 条 · 同步调用厂商接口</span>
              <span v-else>填入地址后给出提交条数</span>
            </div>
            <div v-if="parsed.bad.length" class="eg-bad">
              <div v-for="(b, i) in parsed.bad.slice(0, 3)" :key="i">
                <code>{{ b.raw }}</code><span>{{ b.why }}</span>
              </div>
              <p v-if="parsed.bad.length > 3">另有 {{ parsed.bad.length - 3 }} 条同样的问题。</p>
            </div>
          </template>

          <template v-else>
            <div class="eg-danger-box">
              <WarningOutline />
              <div>
                <b>全站刷新会把 {{ form.site }} 的缓存全部清空</b>
                <p>接下来十几分钟所有请求都会回源，命中率会短暂归零。只清必要的目录，通常比全站更安全。</p>
              </div>
            </div>
            <label class="eg-field">
              <span>为什么要全站刷新（会写进审计）</span>
              <input v-model="form.reason" placeholder="例如：大促结束，活动价缓存必须全部失效" />
            </label>
            <p v-if="touched && form.reason.trim().length < 6" class="eg-err">至少写 6 个字。三个月后有人问「那天为什么清全站」，这条记录就是答案。</p>
          </template>

          <label class="eg-field">
            <span>备注（可选）</span>
            <input v-model="form.note" placeholder="这次改动对应哪个发布 / 工单" />
          </label>
          <p v-if="touched && !formOk" class="eg-err">
            {{ form.scope === 'site' ? '全站刷新需要写清原因。' : '至少要有一条属于该站点的合法地址。' }}
          </p>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="saving" @click="creating = false">取消</AButton>
          <AButton variant="primary" :loading="saving" :disabled="saving" @click="submit">
            {{ parsed.count ? `提交 ${parsed.count} 条` : '提交' }}
          </AButton>
        </template>
      </AppModal>

      <!-- 计划任务编辑 -->
      <AppModal
        v-if="jobEditing"
        title="编辑计划任务"
        subtitle="到点由调度器执行，最近结果写回 last_status"
        :icon="RepeatOutline"
        :busy="saving"
        @close="jobEditing = null"
      >
        <div class="eg-form">
          <div class="eg-job-meta">
            <span class="eg-chip ghost">{{ KIND_META[jobEditing.kind].label }}</span>
            <span>{{ jobEditing.site }}</span>
            <span>当前共 {{ jobEditing.urls }} 条</span>
          </div>
          <label class="eg-field">
            <span>名称</span>
            <input v-model="jobForm.name" placeholder="例如：静态资源预热" />
          </label>
          <div class="eg-form-row">
            <span class="eg-label">周期</span>
            <div class="eg-seg">
              <button :class="{ on: jobForm.cycleType === 'daily' }" @click="jobForm.cycleType = 'daily'">每天</button>
              <button :class="{ on: jobForm.cycleType === 'interval' }" @click="jobForm.cycleType = 'interval'">按间隔</button>
            </div>
          </div>
          <label v-if="jobForm.cycleType === 'daily'" class="eg-field">
            <span>每天几点</span>
            <input v-model="jobForm.runTime" type="time" />
          </label>
          <label v-else class="eg-field">
            <span>每隔多少分钟</span>
            <input v-model.number="jobForm.intervalMin" type="number" min="5" max="10080" />
          </label>
          <label class="eg-field">
            <span>URL 列表（前几条示例）</span>
            <div class="eg-urls">
              <code v-for="(u, i) in jobEditing.sample" :key="i">{{ u }}</code>
              <em v-if="jobEditing.urls > jobEditing.sample.length">… 另有 {{ jobEditing.urls - jobEditing.sample.length }} 条</em>
            </div>
          </label>
          <p class="eg-form-hint">完整的 URL 列表跟着站点走，在站点工作台里维护；这里只调整提交节奏。</p>
          <div class="eg-form-row">
            <span class="eg-label">启用</span>
            <button class="eg-sw" :class="{ on: jobForm.enabled }" role="switch" :aria-checked="jobForm.enabled" @click="jobForm.enabled = !jobForm.enabled">
              <i />
            </button>
            <span class="eg-form-hint inline">{{ jobForm.enabled ? '到点自动提交' : '暂停，不会自动提交' }}</span>
          </div>
          <p v-if="jobEditing.note" class="eg-form-hint">{{ jobEditing.note }}</p>
        </div>
        <template #foot>
          <span class="left" />
          <AButton :disabled="saving" @click="jobEditing = null">取消</AButton>
          <AButton variant="primary" :loading="saving" :disabled="saving" @click="saveJob">保存</AButton>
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
  CheckmarkCircleOutline,
  CheckmarkOutline,
  ChevronForwardOutline,
  CloudDownloadOutline,
  CloseOutline,
  CopyOutline,
  LayersOutline,
  RefreshOutline,
  RepeatOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import AppModal from '../components/AppModal.vue';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import { vRow } from '../a11y';
import {
  KIND_META,
  STATUS_META,
  briefOf,
  effectOf,
  estimateSec,
  fmtAgo,
  fmtDur,
  fmtIn,
  finishedAgo,
  jobCycleLabel,
  nodeCells,
  parseTargets,
  progressOf,
  stageOf,
  verdictOf,
  type EdgeJob,
  type EdgeKind,
  type EdgeOverview,
  type EdgeTask,
} from '../edge';

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const o = ref<EdgeOverview | null>(null);
const filter = ref<'all' | 'purge' | 'preheat' | 'fail'>('all');
const sel = ref<EdgeTask | null>(null);
const creating = ref(false);
const saving = ref(false);
const touched = ref(false);
const retryBusy = ref(0);
const copying = ref(false);
const jobBusyId = ref(0);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);

const FILTERS = [
  { key: 'all' as const, label: '全部' },
  { key: 'purge' as const, label: '刷新' },
  { key: 'preheat' as const, label: '预热' },
  { key: 'fail' as const, label: '失败' },
];

const kpi = computed(() => o.value?.kpi);
const brief = computed(() => (o.value ? briefOf(o.value) : null));

const fmtNum = (n?: number) => (n == null ? '—' : n.toLocaleString('en-US'));

const list = computed(() => {
  const all = o.value?.tasks || [];
  return all.filter((t) => {
    if (filter.value === 'purge' && !t.kind.startsWith('purge')) return false;
    if (filter.value === 'preheat' && t.kind !== 'preheat') return false;
    if (filter.value === 'fail' && t.status !== 'partial' && t.status !== 'failed') return false;
    return true;
  });
});

const failCount = computed(() => (o.value?.tasks || []).filter((t) => t.status === 'partial' || t.status === 'failed').length);
const queueDepth = computed(() => (o.value?.engine.running || 0) + (o.value?.engine.queued || 0));
const activeJobs = computed(() => (o.value?.jobs || []).filter((j) => j.enabled).length);
const relatedTasks = computed(() => {
  if (!sel.value || !o.value) return [];
  return o.value.tasks.filter((t) => t.site === sel.value!.site && t.id !== sel.value!.id).slice(0, 3);
});
const hasBadNode = computed(() => (sel.value ? nodeCells(sel.value).includes('bad') : false));
const sameReason = computed(() => {
  const fs = sel.value?.failures || [];
  return fs.length > 1 && fs.every((f) => f.reason === fs[0].reason);
});

function barH(v: number): string {
  const rows = o.value?.hourly || [];
  const max = Math.max(1, ...rows.map((x) => x.purge + x.preheat));
  if (!v) return '0%';
  return `${Math.max(3, Math.round((v / max) * 100))}%`;
}
function reasonPct(n: number): number {
  const max = Math.max(1, ...(o.value?.reasons || []).map((r) => r.count));
  return Math.round((n / max) * 100);
}
function unitOf(t: EdgeTask): string {
  if (t.kind === 'purge-site') return '个节点';
  if (t.kind === 'purge-dir') return '个目录';
  return '条';
}
function triggerText(t: EdgeTask): string {
  const base = t.trigger === 'manual' ? '手动' : t.trigger === 'schedule' ? '计划任务' : 'API';
  return t.source ? `${base} · ${t.source}` : base;
}
function whenText(t: EdgeTask): string {
  const fin = finishedAgo(t);
  return fin == null ? fmtAgo(t.startMinAgo) : fmtAgo(fin);
}
/** 列表里只放得下一行，去掉「X 分」这种细节 */
function agoShort(min: number): string {
  const m = Math.round(min);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  if (m < 1440) return `${Math.floor(m / 60)} 小时前`;
  return `${Math.floor(m / 1440)} 天前`;
}
/** 「100%」在失败任务上会被读成「成功」，这里换成人话 */
function progressLabel(t: EdgeTask): string {
  if (t.status === 'queued') return '0%';
  if (t.status === 'failed') return '全部失败';
  return `${progressOf(t).pct}%`;
}
function codeTone(code: number): string {
  if (code >= 500) return 'danger';
  if (code >= 400) return 'warn';
  return 'muted';
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res: any = await api('GET', '/edge/overview', undefined, { cache: false, force });
    // 取值必须认 code：404/异常时 data 为空，不能把 {code:-1,msg} 当成数据塞给页面。
    if (res?.code !== 0 || !res.data) throw new Error(res?.msg || '边缘任务加载失败');
    o.value = res.data;
    loadedOnce.value = true;
    loadError.value = false;
    if (sel.value) sel.value = o.value?.tasks.find((t) => t.id === sel.value!.id) || null;
  } catch (e: any) {
    if (!loadedOnce.value) {
      o.value = null;
      loadError.value = true;
    } else {
      toast('刷新失败，当前显示的是上一次的边缘任务', 'danger');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

onMounted(() => load());

function toast(text: string, tone = 'ok') {
  if (tone === 'danger') appToast.error(text);
  else if (tone === 'warn') appToast.warn(text);
  else appToast.ok(text);
}

function open(t: EdgeTask) {
  sel.value = t;
}

function briefAction() {
  if (!o.value || !brief.value) return;
  const t = o.value.tasks.find((x) => x.status === 'failed') || o.value.tasks.find((x) => x.status === 'partial');
  if (brief.value.cta.includes('失败') && t) {
    filter.value = 'fail';
    sel.value = t;
    return;
  }
  if (brief.value.cta === '看队列') {
    filter.value = 'all';
    const first = o.value.tasks.find((x) => x.status === 'running' || x.status === 'queued');
    if (first) sel.value = first;
    return;
  }
  openCreate();
}

function focusReason(label: string) {
  const t = (o.value?.tasks || []).find((x) => x.failures.some((f) => f.reason === label));
  if (t) {
    filter.value = 'all';
    sel.value = t;
  }
}

/* ---------- 新建 ---------- */
const form = ref({
  kind: 'purge' as 'purge' | 'preheat',
  scope: 'url' as 'url' | 'dir' | 'site',
  site: 'shop-example.cn',
  text: '',
  note: '',
  reason: '',
});

const siteOptions = computed(() => {
  const set = new Set<string>();
  for (const t of o.value?.tasks || []) if (t.site && t.site !== '—') set.add(t.site);
  for (const j of o.value?.jobs || []) if (j.site && j.site !== '—') set.add(j.site);
  return [...set];
});

const parsed = computed(() => parseTargets(form.value.scope, form.value.site, form.value.text));
const kindForSubmit = computed<EdgeKind>(() =>
  form.value.kind === 'preheat' ? 'preheat' : form.value.scope === 'site' ? 'purge-site' : form.value.scope === 'dir' ? 'purge-dir' : 'purge-url',
);
const formOk = computed(() => {
  if (form.value.scope === 'site') return form.value.reason.trim().length >= 6;
  return parsed.value.list.length > 0;
});

function openCreate() {
  form.value = { kind: 'purge', scope: 'url', site: siteOptions.value[0] || '', text: '', note: '', reason: '' };
  touched.value = false;
  creating.value = true;
}
function setKind(k: 'purge' | 'preheat') {
  form.value.kind = k;
  if (k === 'preheat') form.value.scope = 'url';
}

async function submit() {
  touched.value = true;
  if (!formOk.value || saving.value) return;
  saving.value = true;
  try {
    const res: any = await api('POST', '/edge/submit', {
      kind: kindForSubmit.value,
      scope: form.value.scope,
      site: form.value.site,
      targets: form.value.scope === 'site' ? [] : parsed.value.list,
      note: [form.value.reason.trim(), form.value.note.trim()].filter(Boolean).join(' · '),
    });
    if (res?.code !== 0) throw new Error(res?.msg || '提交失败');
    creating.value = false;
    toast(res.msg || '已提交，正在排队下发');
    await load();
  } catch (e: any) {
    toast(e?.message || '提交请求没有完成', 'danger');
  } finally {
    saving.value = false;
  }
}

async function retry(t: EdgeTask) {
  if (retryBusy.value || saving.value) return;
  retryBusy.value = t.id;
  try {
    const res: any = await api('POST', '/edge/retry', { id: t.id });
    if (res?.code !== 0) throw new Error(res?.msg || '重试失败');
    toast(res.msg || '已重新提交失败项');
    if (sel.value?.id === t.id) sel.value = null;
    await load();
  } catch (e: any) {
    toast(e?.message || '重试请求没有完成', 'danger');
  } finally {
    retryBusy.value = 0;
  }
}

async function copyList(t: EdgeTask) {
  if (copying.value) return;
  copying.value = true;
  const text = t.failures.length ? t.failures.map((f) => f.url).join('\n') : `${t.site}\n${t.target}`;
  try {
    await Promise.all([
      navigator.clipboard.writeText(text),
      new Promise((r) => window.setTimeout(r, 200)),
    ]);
    toast(t.failures.length ? `已复制 ${t.failures.length} 条失败地址` : '已复制任务信息');
  } catch {
    toast('浏览器不允许写剪贴板', 'danger');
  } finally {
    copying.value = false;
  }
}

/* ---------- 计划任务 ---------- */
const jobEditing = ref<EdgeJob | null>(null);
const jobForm = ref({ name: '', cycleType: 'daily' as 'daily' | 'interval', runTime: '03:00', intervalMin: 60, enabled: true });

function openJob(j: EdgeJob) {
  jobEditing.value = j;
  jobForm.value = {
    name: j.name,
    cycleType: j.cycleType,
    runTime: j.runTime,
    intervalMin: j.intervalMin || 60,
    enabled: j.enabled,
  };
}

async function toggleJob(j: EdgeJob) {
  if (jobBusyId.value) return;
  jobBusyId.value = j.id;
  try {
    const res: any = await api('POST', '/edge/job/toggle', { id: j.id, enabled: !j.enabled });
    if (res?.code !== 0) throw new Error(res?.msg || '操作失败');
    toast(res.msg || '已更新');
    await load();
  } catch (e: any) {
    toast(e?.message || '操作请求没有完成', 'danger');
  } finally {
    jobBusyId.value = 0;
  }
}

async function saveJob() {
  if (!jobEditing.value || saving.value) return;
  saving.value = true;
  try {
    const res: any = await api('POST', '/edge/job/save', {
      id: jobEditing.value.id,
      name: jobForm.value.name,
      cycleType: jobForm.value.cycleType,
      runTime: jobForm.value.runTime,
      intervalMin: jobForm.value.intervalMin,
      enabled: jobForm.value.enabled,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    jobEditing.value = null;
    toast('已保存');
    await load();
  } catch (e: any) {
    toast(e?.message || '保存请求没有完成', 'danger');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.eg-page {
  --eg-pad: 14px;
}

/* ---------- 结论带 ---------- */
.eg-brief {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
  border: 1px solid var(--line-2);
  border-radius: var(--r-md);
  background: var(--surface);
}
.eg-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 32%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.eg-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 6%, var(--surface));
}
.eg-brief-ico {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
}
.eg-brief.danger .eg-brief-ico {
  background: color-mix(in srgb, var(--danger) 13%, transparent);
  color: var(--danger);
}
.eg-brief.warn .eg-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.eg-brief-ico svg {
  width: 17px;
  height: 17px;
}
.eg-brief-t {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.eg-brief-t b {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.eg-brief-t span {
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.5;
}
.eg-brief-go {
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
  cursor: pointer;
  white-space: nowrap;
}
.eg-brief-go:hover {
  color: var(--text);
  border-color: var(--line-3);
}
.eg-brief-go svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}

/* ---------- 布局 ---------- */
.eg-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 318px;
  gap: 16px;
  align-items: start;
}
.eg-main {
  min-width: 0;
}
.eg-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}
.eg-seg {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.eg-seg button {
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
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.eg-seg button:hover {
  color: var(--text);
}
.eg-seg button.on {
  background: color-mix(in srgb, var(--text) 10%, transparent);
  color: var(--text);
  font-weight: 600;
}
.eg-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--danger) 18%, transparent);
  color: var(--danger);
}
.eg-live {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-3);
}
.eg-live i {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  background: var(--text-4);
}
.eg-live.on i {
  background: var(--info);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--info) 16%, transparent);
}

/* ---------- 任务列表 ---------- */
.eg-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.eg-item {
  display: grid;
  grid-template-areas: 'k i p n w g';
  grid-template-columns: 34px minmax(0, 1fr) 142px 74px 86px 22px;
  align-items: center;
  gap: 13px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease), background var(--dur-1) var(--ease), transform var(--dur-1) var(--ease);
}
.eg-item:hover {
  border-color: var(--line-3);
  background: color-mix(in srgb, var(--text) 2.5%, var(--surface));
}
.eg-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.eg-item.sel {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: color-mix(in srgb, var(--accent) 4%, var(--surface));
}
.eg-item.st-failed {
  border-left: 2px solid color-mix(in srgb, var(--danger) 55%, transparent);
}
.eg-item.st-partial {
  border-left: 2px solid color-mix(in srgb, var(--warn) 55%, transparent);
}
.eg-kind {
  grid-area: k;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text-2);
}
.eg-kind.info {
  background: color-mix(in srgb, var(--info) 12%, transparent);
  color: var(--info);
}
.eg-kind.accent {
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
}
.eg-kind.warn {
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
}
.eg-kind svg {
  width: 17px;
  height: 17px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.eg-id {
  grid-area: i;
  min-width: 0;
}
.eg-id-top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.eg-target {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.005em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.eg-id-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 10.5px;
  color: var(--text-3);
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
}
.eg-site {
  overflow: hidden;
  text-overflow: ellipsis;
}
.eg-dot {
  width: 2px;
  height: 2px;
  border-radius: 99px;
  background: var(--text-4);
  flex: 0 0 auto;
}
.eg-ahead {
  color: var(--info);
}
.eg-note {
  color: var(--text-4);
}
.eg-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 6px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 500;
  border: 1px solid transparent;
  white-space: nowrap;
}
.eg-chip.ok {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 11%, transparent);
  border-color: color-mix(in srgb, var(--ok) 18%, transparent);
}
.eg-chip.info {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 11%, transparent);
  border-color: color-mix(in srgb, var(--info) 18%, transparent);
}
.eg-chip.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  border-color: color-mix(in srgb, var(--warn) 20%, transparent);
}
.eg-chip.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 11%, transparent);
  border-color: color-mix(in srgb, var(--danger) 20%, transparent);
}
.eg-chip.muted {
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
.eg-chip.accent {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border-color: color-mix(in srgb, var(--accent) 18%, transparent);
}
.eg-chip.ghost {
  border-color: var(--line-2);
  color: var(--text-3);
  background: transparent;
  height: 17px;
  font-size: 9.5px;
  padding: 0 5px;
}
.eg-retry {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  border-bottom: 1px dashed var(--line-3);
  flex: 0 0 auto;
}
.eg-prog {
  grid-area: p;
  min-width: 0;
}
.eg-track {
  position: relative;
  height: 5px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  overflow: hidden;
  display: flex;
}
.eg-track i {
  display: block;
  height: 100%;
}
.eg-track i.ok {
  background: var(--ok);
  border-radius: 99px 0 0 99px;
}
.eg-track i.bad {
  background: var(--danger);
}
.eg-track.indet::after {
  content: '';
  position: absolute;
  inset: 0;
  width: 40%;
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--info) 70%, transparent), transparent);
  animation: eg-slide 1.4s linear infinite;
}
@keyframes eg-slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(260%);
  }
}
.eg-prog-l {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 5px;
  font-size: 10px;
  color: var(--text-3);
}
.eg-prog-l b {
  font-family: var(--font-mono);
  font-weight: 500;
  color: var(--text-2);
}
.eg-prog-l b.bad {
  color: var(--danger);
}
.eg-prog-l span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.eg-num {
  grid-area: n;
  text-align: right;
}
.eg-num b {
  display: block;
  font-family: var(--font-display);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.2;
}
.eg-num b i {
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
  font-weight: 400;
}
.eg-num span {
  font-size: 9.5px;
  color: var(--text-4);
}
.eg-when {
  grid-area: w;
  text-align: right;
}
.eg-when b {
  display: block;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
}
.eg-when span {
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.eg-go {
  grid-area: g;
  width: 13px;
  height: 13px;
  justify-self: center;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
}
.eg-retry-btn {
  grid-area: g;
  width: 22px;
  height: 22px;
  padding: 0;
  display: grid;
  place-items: center;
  justify-self: center;
  border: 1px solid var(--line-2);
  border-radius: 7px;
  background: var(--surface);
  color: var(--text-3);
  cursor: pointer;
}
.eg-retry-btn:hover {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 34%, var(--line));
}
.eg-retry-btn svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.eg-retry-btn:disabled {
  opacity: 0.55;
}

/* ---------- 首屏镜像骨架（阶段 7） ---------- */
.eg-loaderr {
  margin-top: 4px;
}
.eg-brief-mirror {
  pointer-events: none;
}
.eg-m-bico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex: 0 0 auto;
}
.eg-m-bt {
  display: block;
  width: 36%;
  height: 12px;
  border-radius: 5px;
}
.eg-m-bs {
  display: block;
  width: 64%;
  height: 9px;
  border-radius: 4px;
  margin-top: 6px;
}
.eg-m-bgo {
  width: 68px;
  height: 28px;
  border-radius: 8px;
  flex: 0 0 auto;
}
.eg-m-kv {
  display: inline-block;
  width: 46px;
  height: 24px;
  border-radius: 6px;
  vertical-align: middle;
}
.eg-m-kd {
  display: inline-block;
  width: 72%;
  height: 9px;
  border-radius: 4px;
  vertical-align: middle;
}
.eg-item.eg-m-row {
  cursor: default;
  pointer-events: none;
}
.eg-item.eg-m-row:hover {
  border-color: var(--line);
  background: var(--surface);
}
.eg-m-kind {
  grid-area: k;
  width: 34px;
  height: 34px;
  border-radius: 9px;
}
.eg-m-title {
  display: inline-block;
  width: 40%;
  height: 13px;
  border-radius: 5px;
}
.eg-m-chip {
  display: inline-block;
  width: 56px;
  height: 18px;
  border-radius: 99px;
}
.eg-m-sub {
  display: inline-block;
  width: 46%;
  height: 9px;
  border-radius: 4px;
}
.eg-m-track {
  display: block;
  width: 100%;
  height: 6px;
  border-radius: 99px;
}
.eg-m-row .eg-prog-l {
  margin-top: 8px;
}
.eg-m-pl {
  display: inline-block;
  width: 38px;
  height: 9px;
  border-radius: 4px;
}
.eg-m-ps {
  display: inline-block;
  width: 58px;
  height: 8px;
  border-radius: 4px;
}
.eg-m-num {
  display: block;
  width: 42px;
  height: 14px;
  border-radius: 5px;
  margin-left: auto;
}
.eg-m-cap {
  display: block;
  width: 48px;
  height: 8px;
  border-radius: 4px;
  margin: 5px 0 0 auto;
}
.eg-m-go {
  grid-area: g;
  width: 14px;
  height: 10px;
  border-radius: 4px;
  justify-self: center;
}
.eg-card-line {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--line);
}
.eg-card-line:last-child {
  border-bottom: 0;
}
.eg-m-h {
  display: inline-block;
  width: 64px;
  height: 11px;
  border-radius: 4px;
  vertical-align: middle;
}
.eg-m-hs {
  display: inline-block;
  width: 48px;
  height: 9px;
  border-radius: 4px;
  vertical-align: middle;
}
.eg-m-k {
  display: inline-block;
  width: 60px;
  height: 9px;
  border-radius: 4px;
  flex: 0 0 auto;
}
.eg-m-v {
  display: inline-block;
  width: 44px;
  height: 10px;
  border-radius: 4px;
  margin-left: auto;
  flex: 0 0 auto;
}
.eg-m-bars {
  display: block;
  width: 100%;
  height: 84px;
  border-radius: 8px;
}
.eg-m-dot2 {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex: 0 0 auto;
}

/* ---------- 右栏 ---------- */
.eg-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.eg-card {
  padding: 14px 15px 13px;
}
.eg-card-h {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 11px;
}
.eg-card-h b {
  font-size: 12.5px;
  font-weight: 600;
}
.eg-hint {
  margin-left: auto;
  font-size: 10px;
  color: var(--text-4);
}
.eg-engine {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px 10px;
}
.eg-engine div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.eg-engine span {
  font-size: 10px;
  color: var(--text-3);
}
.eg-engine b {
  font-size: 13px;
  font-weight: 600;
}
.eg-quota {
  margin-top: 12px;
}
.eg-quota-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--text-3);
  margin-bottom: 5px;
}
.eg-quota-top b {
  font-family: var(--font-mono);
  font-weight: 500;
  color: var(--text-2);
}
.eg-card-note {
  margin: 11px 0 0;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-4);
}
.eg-hours {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 54px;
  margin-top: 2px;
}
.eg-hour {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column-reverse;
  gap: 1px;
  border-radius: 2px;
  overflow: hidden;
}
.eg-hour i {
  display: block;
  width: 100%;
  min-height: 0;
}
.eg-hour i.pur {
  background: color-mix(in srgb, var(--info) 62%, transparent);
}
.eg-hour i.pre {
  background: color-mix(in srgb, var(--accent) 62%, transparent);
}
.eg-hour:hover i {
  filter: brightness(1.35);
}
.eg-hours-x {
  display: flex;
  justify-content: space-between;
  margin-top: 5px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  color: var(--text-4);
}
.eg-legend {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 9px;
  font-size: 9.5px;
  color: var(--text-3);
}
.eg-legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.eg-legend i {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  display: inline-block;
}
.eg-legend i.pur {
  background: color-mix(in srgb, var(--info) 62%, transparent);
}
.eg-legend i.pre {
  background: color-mix(in srgb, var(--accent) 62%, transparent);
}
.eg-legend i.ok {
  background: var(--ok);
}
.eg-legend i.bad {
  background: var(--danger);
}
.eg-legend i.todo {
  background: color-mix(in srgb, var(--text) 14%, transparent);
}
.eg-jobs {
  display: flex;
  flex-direction: column;
}
.eg-job {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--line);
  cursor: pointer;
}
.eg-job:first-child {
  border-top: 0;
  padding-top: 0;
}
.eg-job:hover .eg-job-t b {
  color: var(--accent);
}
.eg-job:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 6px;
}
.eg-job-dot {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  flex: 0 0 auto;
  background: var(--text-4);
}
.eg-job-dot.done {
  background: var(--ok);
}
.eg-job-dot.partial {
  background: var(--warn);
}
.eg-job-dot.failed {
  background: var(--danger);
}
.eg-job-dot.off {
  background: var(--line-3);
}
.eg-job-t {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.eg-job-t b {
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color var(--dur-1) var(--ease);
}
.eg-job-t em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.eg-job-n {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
  flex: 0 0 auto;
}
.eg-sw {
  width: 26px;
  height: 15px;
  padding: 2px;
  border-radius: 99px;
  border: 0;
  background: color-mix(in srgb, var(--text) 14%, transparent);
  cursor: pointer;
  flex: 0 0 auto;
  transition: background var(--dur-2) var(--ease);
}
.eg-sw i {
  display: block;
  width: 11px;
  height: 11px;
  border-radius: 99px;
  background: var(--text-3);
  transition: transform var(--dur-2) var(--ease), background var(--dur-2) var(--ease);
}
.eg-sw.on {
  background: color-mix(in srgb, var(--accent) 55%, transparent);
}
.eg-sw.on i {
  transform: translateX(11px);
  background: var(--accent-ink);
}
.eg-sw:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.eg-reason {
  display: block;
  width: 100%;
  padding: 8px 0;
  border: 0;
  border-top: 1px solid var(--line);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.eg-reason:first-of-type {
  border-top: 0;
  padding-top: 0;
}
.eg-reason-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.eg-reason-top b {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-2);
}
.eg-reason-top em {
  font-family: var(--font-mono);
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-3);
}
.eg-reason-bar {
  height: 3px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  margin: 5px 0 4px;
  overflow: hidden;
}
.eg-reason-bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--warn);
}
.eg-reason-bar i.danger {
  background: var(--danger);
}
.eg-reason > span {
  display: block;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}

/* ---------- 抽屉 ---------- */
.eg-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.eg-verdict {
  padding: 11px 13px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.eg-verdict span {
  font-size: 9.5px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.eg-verdict b {
  font-size: 13px;
  line-height: 1.55;
  font-weight: 500;
}
.eg-verdict.danger {
  border-color: color-mix(in srgb, var(--danger) 28%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, var(--surface));
}
.eg-verdict.danger b {
  color: var(--danger);
}
.eg-verdict.warn {
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, var(--surface));
}
.eg-verdict.warn b {
  color: var(--warn);
}
.eg-verdict.info b {
  color: var(--info);
}
.eg-verdict.ok b {
  color: var(--ok);
}
.eg-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 12px;
}
.eg-facts div {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.eg-facts span {
  font-size: 9.5px;
  color: var(--text-4);
}
.eg-facts b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.eg-sec h4 {
  margin: 0 0 9px;
  font-size: 11.5px;
  font-weight: 600;
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.eg-sec h4 em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  font-weight: 400;
}
.eg-fails {
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
}
.eg-fail {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 10px;
  border-top: 1px solid var(--line);
  background: var(--surface);
}
.eg-fail:first-child {
  border-top: 0;
}
.eg-code {
  flex: 0 0 auto;
  min-width: 30px;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 2px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
}
.eg-code.warn {
  background: color-mix(in srgb, var(--warn) 13%, transparent);
  color: var(--warn);
}
.eg-code.danger {
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
}
.eg-fail-b {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.eg-fail-b code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-2);
  word-break: break-all;
  line-height: 1.45;
}
.eg-fail-b span {
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-3);
}
.eg-sec-note {
  margin: 8px 0 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}
.eg-effect {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
}
.eg-effect-l {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-right: 14px;
  border-right: 1px solid var(--line);
}
.eg-effect-l span {
  font-size: 9.5px;
  color: var(--text-4);
}
.eg-effect-l b {
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
}
.eg-effect p {
  margin: 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-3);
}
.eg-effect.warn .eg-effect-l b {
  color: var(--warn);
}
.eg-effect.ok .eg-effect-l b {
  color: var(--ok);
}
.eg-stages {
  display: flex;
  align-items: flex-start;
  padding-top: 4px;
}
.eg-stage {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding-right: 12px;
}
.eg-stage-dot {
  width: 16px;
  height: 16px;
  border-radius: 99px;
  border: 1px solid var(--line-3);
  background: var(--surface);
  display: grid;
  place-items: center;
  color: var(--text-4);
  position: relative;
  z-index: 1;
}
.eg-stage-dot svg {
  width: 9px;
  height: 9px;
  stroke: currentColor;
  fill: none;
  stroke-width: 3;
}
.eg-stage b {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-3);
}
.eg-stage em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.eg-stage.done .eg-stage-dot {
  background: var(--ok);
  border-color: var(--ok);
  color: var(--accent-ink);
}
.eg-stage.done b {
  color: var(--text-2);
}
.eg-stage.now .eg-stage-dot {
  border-color: var(--info);
  color: var(--info);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--info) 14%, transparent);
}
.eg-stage.now b {
  color: var(--info);
}
.eg-stage.bad .eg-stage-dot {
  background: var(--danger);
  border-color: var(--danger);
  color: #fff;
}
.eg-stage.bad b {
  color: var(--danger);
}
.eg-stage.part .eg-stage-dot {
  background: var(--warn);
  border-color: var(--warn);
  color: var(--accent-ink);
}
.eg-stage.part b {
  color: var(--warn);
}
.eg-stage-line {
  position: absolute;
  top: 11px;
  left: 16px;
  right: 10px;
  height: 1px;
  background: var(--line-3);
}
.eg-stage.done .eg-stage-line {
  background: color-mix(in srgb, var(--ok) 42%, transparent);
}
.eg-nodes {
  display: grid;
  grid-template-columns: repeat(16, minmax(0, 1fr));
  gap: 3px;
}
.eg-nodes i {
  height: 10px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
}
.eg-nodes i.ok {
  background: color-mix(in srgb, var(--ok) 65%, transparent);
}
.eg-nodes i.bad {
  background: color-mix(in srgb, var(--danger) 70%, transparent);
}
.eg-rel {
  border: 1px solid var(--line);
  border-radius: 9px;
  overflow: hidden;
}
.eg-rel-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-top: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-2);
  font-size: 10.5px;
  text-align: left;
  cursor: pointer;
}
.eg-rel-row:first-child {
  border-top: 0;
}
.eg-rel-row:hover {
  background: color-mix(in srgb, var(--text) 4%, var(--surface));
}
.eg-rel-row:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.eg-rel-dot {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  flex: 0 0 auto;
  background: var(--text-4);
}
.eg-rel-dot.ok {
  background: var(--ok);
}
.eg-rel-dot.info {
  background: var(--info);
}
.eg-rel-dot.warn {
  background: var(--warn);
}
.eg-rel-dot.danger {
  background: var(--danger);
}
.eg-rel-t {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.eg-rel-m {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
  flex: 0 0 auto;
}
.eg-rel-w {
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
  width: 64px;
  text-align: right;
  white-space: nowrap;
}
/* ---------- 表单 ---------- */
.eg-form {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.eg-form-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 28px;
}
.eg-label {
  font-size: 11px;
  color: var(--text-3);
  width: 52px;
  flex: 0 0 auto;
}
.eg-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.eg-field > span {
  font-size: 10.5px;
  color: var(--text-3);
}
.eg-field input,
.eg-field select,
.eg-field textarea {
  width: 100%;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text);
  font-size: 12px;
  padding: 8px 10px;
  font-family: inherit;
  outline: none;
  transition: border-color var(--dur-1) var(--ease);
}
.eg-field textarea {
  resize: vertical;
  line-height: 1.6;
  font-family: var(--font-mono);
  font-size: 11px;
}
.eg-field input:focus,
.eg-field select:focus,
.eg-field textarea:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
.eg-form-hint {
  margin: -2px 0 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-4);
}
.eg-form-hint.inline {
  margin: 0;
}
.eg-job-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10.5px;
  color: var(--text-3);
  padding-bottom: 2px;
}
.eg-urls {
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: var(--surface-2);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.eg-urls code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.eg-urls em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}
.eg-count {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 10px;
  color: var(--text-3);
}
.eg-count b {
  color: var(--text-2);
  font-family: var(--font-mono);
}
.eg-bad {
  border: 1px solid color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
  border-radius: 8px;
  padding: 8px 10px;
}
.eg-bad div {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 2px 0;
}
.eg-bad code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  max-width: 58%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.eg-bad span {
  font-size: 9.5px;
  color: var(--warn);
}
.eg-bad p {
  margin: 4px 0 0;
  font-size: 9.5px;
  color: var(--text-4);
}
.eg-danger-box {
  display: flex;
  gap: 9px;
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--danger) 28%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.eg-danger-box svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  stroke: var(--danger);
  fill: none;
  stroke-width: 1.9;
  margin-top: 1px;
}
.eg-danger-box b {
  display: block;
  font-size: 11px;
  color: var(--danger);
  margin-bottom: 3px;
}
.eg-danger-box p {
  margin: 0;
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-3);
}
.eg-err {
  margin: 0;
  font-size: 10px;
  color: var(--danger);
}
/* ---------- 响应式 ---------- */
@media (max-width: 1240px) {
  .eg-item {
    grid-template-columns: 34px minmax(0, 1fr) 124px 70px 22px;
    grid-template-areas: 'k i p n g';
  }
  .eg-when {
    display: none;
  }
}
@media (max-width: 1100px) {
  .eg-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .eg-brief {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr);
    gap: 8px 10px;
    align-items: start;
  }
  .eg-brief-t {
    grid-column: 2;
  }
  .eg-brief-go {
    grid-column: 2;
    margin: 0;
    justify-self: start;
  }
  .eg-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .eg-side > .eg-card:nth-child(2) {
    grid-column: 2;
  }
  .eg-side > .eg-card:nth-child(3) {
    grid-column: 1;
  }
  .eg-side > .eg-card:nth-child(4) {
    grid-column: 2;
  }
}
@media (max-width: 900px) {
  .eg-item {
    grid-template-columns: 32px minmax(0, 1fr) 22px;
    grid-template-areas: 'k i g' 'p p p';
    row-gap: 9px;
    padding: 12px 13px;
  }
  .eg-num {
    display: none;
  }
  .eg-prog {
    grid-area: p;
    grid-column: 2 / 4;
  }
  .eg-kind {
    width: 32px;
    height: 32px;
  }
  .eg-m-kind {
    width: 32px;
    height: 32px;
  }
  .eg-m-go {
    display: none;
  }
}
@media (max-width: 760px) {
  .eg-side {
    display: flex;
  }
  .eg-facts {
    grid-template-columns: 1fr 1fr;
  }
  .eg-stages {
    flex-wrap: wrap;
    gap: 10px 0;
  }
  .eg-stage {
    flex: 0 0 50%;
    padding-right: 8px;
  }
  .eg-stage-line {
    display: none;
  }
  .eg-form-row {
    flex-wrap: wrap;
  }
  .eg-count {
    flex-wrap: wrap;
  }
}
@media (max-width: 700px) {
  .eg-brief {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr);
    gap: 8px 10px;
    align-items: start;
  }
  .eg-brief-t {
    grid-column: 2;
  }
  .eg-brief-go {
    grid-column: 2;
    margin: 0;
    justify-self: start;
  }
}
@media (prefers-reduced-motion: reduce) {
  .eg-track.indet::after {
    animation: none;
    width: 100%;
    opacity: 0.4;
  }
}
</style>
