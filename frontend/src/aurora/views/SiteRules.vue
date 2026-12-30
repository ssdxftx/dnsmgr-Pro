<template>
  <section class="view is-active" data-view="site-rules">
  <div class="sr">
    <TopProgress :active="loading && loadedOnce" />
    <!-- 风险带 -->
    <div v-if="crit" class="sr-alert" :class="crit.tone">
      <component :is="crit.icon" />
      <div class="sr-alert-t">
        <b>{{ crit.title }}</b>
        <span :title="crit.desc">{{ crit.desc }}</span>
      </div>
      <div class="sr-alert-a">
        <AButton size="sm" :loading="crit.actText === '重新下发' && applying" :disabled="crit.actText === '重新下发' && applying" @click="crit.act">{{ crit.actText }}</AButton>
      </div>
    </div>

    <div class="page-head">
      <div>
        <div class="eyebrow"><i />资产 / 站点策略</div>
        <h1>站点策略</h1>
        <p>当前支持强制 HTTPS 与缓存时长两类规则，可在一处定义并逐站点下发到现有 CDN 站点，并查看未生效的站点。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新列表</AButton>
        <AButton :loading="applying" :disabled="applying || firstLoading || !policies.length" @click="applyAll"><CloudUploadOutline />重新下发</AButton>
        <AButton :disabled="firstLoading" @click="openSim"><PlayOutline />模拟请求</AButton>
        <AButton variant="primary" :disabled="firstLoading" @click="openCreate"><AddOutline />新建策略</AButton>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><LayersOutline />策略总数</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b sr-m-kpi" /><template v-else>{{ policies.length }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b sr-m-kd" /><template v-else>{{ enabledCount }} 条启用 · {{ policies.length - enabledCount }} 条停用</template></div>
      </div>
      <div class="kpi">
        <div class="l"><CheckmarkCircleOutline />覆盖生效</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b sr-m-kpi" /><template v-else>{{ cov.pct }}<small>%</small></template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b sr-m-kd" /><template v-else>{{ cov.ok }}/{{ cov.total }} 组合已生效</template></div>
      </div>
      <div class="kpi">
        <div class="l"><GitCompareOutline />规则冲突</div>
        <div class="v tnum" :style="{ color: !firstLoading && conflicts.length ? 'var(--danger)' : undefined }"><span v-if="firstLoading" class="sk-b sr-m-kpi" /><template v-else>{{ conflicts.length }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b sr-m-kd" /><template v-else>{{ conflicts.length ? '两条规则在同一站点互相抵消' : '没有发现互相抵消的规则' }}</template></div>
      </div>
      <div class="kpi">
        <div class="l"><WarningOutline />下发失败</div>
        <div class="v tnum" :style="{ color: !firstLoading && fails.length ? 'var(--warn)' : undefined }"><span v-if="firstLoading" class="sk-b sr-m-kpi" /><template v-else>{{ fails.length }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b sr-m-kd" /><template v-else>{{ fails.length ? '厂商拒绝或站点未就绪' : '所有变更都已落地' }}</template></div>
      </div>
    </div>

    <div class="sr-bar">
      <div class="seg sr-seg">
        <button :class="{ on: !group }" @click="group = ''">
          全部 <em><span v-if="firstLoading" class="sk-b sr-m-em" /><template v-else>{{ policies.length }}</template></em>
        </button>
        <button v-for="g in GROUPS" :key="g.key" :class="{ on: group === g.key }" @click="group = g.key">
          {{ g.short }} <em><span v-if="firstLoading" class="sk-b sr-m-em" /><template v-else>{{ countOf(g.key) }}</template></em>
        </button>
      </div>
      <div class="sr-search">
        <SearchOutline />
        <input v-model="kw" placeholder="搜策略名或路径" />
        <button v-if="kw" class="sr-clear" type="button" title="清除" @click="kw = ''"><CloseOutline /></button>
      </div>
    </div>

    <!-- 首次加载失败：不能掉进「没有匹配的策略」空态 -->
    <div v-if="loadError && !policies.length" class="card sr-empty sr-loaderr">
      <WarningOutline />
      <b>站点策略加载失败</b>
      <span>请检查网络或服务状态后重试；页面不会把失败显示成「没有策略」。</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="load(true)">重新加载</AButton>
    </div>

    <template v-else>
    <!-- 规则列表 -->
    <div v-if="firstLoading" class="sr-list" aria-busy="true" aria-label="正在加载站点策略">
      <div v-for="i in 6" :key="i" class="sr-rule sr-m-row">
        <span class="sr-m-ico sk-b" />
        <div class="sr-main">
          <div class="sr-title">
            <span class="sk-b sr-m-title" />
            <span class="sk-b sr-m-pri" />
          </div>
          <div class="sr-flow">
            <span class="sk-b sr-m-if" />
            <span class="sk-b sr-m-cond" />
            <span class="sr-tail">
              <span class="sk-b sr-m-arrow" />
              <span class="sk-b sr-m-then" />
              <span class="sk-b sr-m-act" />
            </span>
          </div>
        </div>
        <div class="sr-side">
          <div class="sr-dots">
            <span v-for="d in 6" :key="d" class="sr-m-dot sk-b" />
          </div>
          <span class="sk-b sr-m-cover" />
          <span class="sk-b sr-m-hits" />
        </div>
        <span class="sr-m-sw sk-b" />
      </div>
    </div>

    <div v-else-if="!filtered.length" class="card sr-empty">
      <SearchOutline />
      <b>没有匹配的策略</b>
      <span>换个关键词，或者清掉筛选看看全部 {{ policies.length }} 条</span>
    </div>

    <div v-else class="sr-list">
      <article
        v-for="pol in filtered"
        :key="pol.id"
        class="sr-rule"
        role="button"
        tabindex="0"
        :aria-label="`查看策略 ${pol.name}`"
        :class="[`g-${pol.group}`, { off: !pol.enabled, bad: statusOf(pol).tone === 'danger' }]"
        @click="openDetail(pol)"
        @keydown.enter="openDetail(pol)"
        @keydown.space.prevent="openDetail(pol)"
      >
        <div class="sr-idx">
          <component :is="GROUP_ICON[pol.group]" />
        </div>

        <div class="sr-main">
          <div class="sr-title">
            <b :title="pol.name">{{ pol.name }}</b>
            <span class="sr-pri mono">P{{ pol.priority }}</span>
            <span v-if="statusOf(pol).show" class="chip" :class="statusOf(pol).tone">{{ statusOf(pol).label }}</span>
          </div>

          <div class="sr-flow">
            <span class="sr-tag if">IF</span>
            <span v-if="!pol.conditions.length" class="sr-any">任意请求</span>
            <template v-else>
              <template v-for="(c, i) in pol.conditions.slice(0, 2)" :key="i">
                <span v-if="i" class="sr-and">且</span>
                <span class="sr-cond">{{ condText(c) }}</span>
              </template>
              <span v-if="pol.conditions.length > 2" class="sr-more">+{{ pol.conditions.length - 2 }}</span>
            </template>
            <span class="sr-tail">
              <ArrowForwardOutline class="sr-arrow" />
              <span class="sr-tag then">THEN</span>
              <span class="sr-act" :class="`a-${pol.group}`" :title="actionText(pol.action)">
                <component :is="ACTION_ICON[pol.action.type]" />
                {{ shortAction(pol) }}
              </span>
            </span>
          </div>
        </div>

        <div class="sr-side">
          <div class="sr-dots">
            <i
              v-for="s in sites"
              :key="s.id"
              :class="dotClass(pol, s.id)"
              :title="`${s.name} · ${dotTitle(pol, s.id)}`"
            />
          </div>
          <div class="sr-cover-t" :class="{ dim: !pol.enabled }">
            <template v-if="pol.enabled">{{ coverOf(pol).synced }}/{{ coverOf(pol).total }} 站点生效</template>
            <template v-else>已停用</template>
          </div>
          <div class="sr-hits wide-only">{{ fmtHits(pol.hits7d) }}</div>
        </div>

        <button
          class="sr-switch"
          :class="{ on: pol.enabled, 'is-busy': toggleBusy === pol.id }"
          :disabled="!!toggleBusy || applying"
          :aria-pressed="pol.enabled"
          :title="pol.enabled ? '停用' : '启用'"
          @click.stop="toggle(pol)"
        >
          <i />
        </button>
      </article>
    </div>

    <!-- 覆盖矩阵：首屏用同表头 / 同网格的镜像骨架，不空等 -->
    <div v-if="firstLoading" class="card sr-matrix sr-matrix-mirror" aria-busy="true" aria-label="正在加载覆盖矩阵">
      <div class="card-head">
        <h3>覆盖矩阵</h3>
        <span class="sub">正在汇总策略与站点覆盖情况…</span>
        <div class="right">
          <span class="sr-lg"><i class="synced" />已生效</span>
          <span class="sr-lg"><i class="syncing" />下发中</span>
          <span class="sr-lg"><i class="failed" />失败</span>
          <span class="sr-lg"><i class="missing" />未覆盖</span>
        </div>
      </div>
      <div class="card-body sr-mx-body">
        <div class="sr-mx-scroll">
          <table class="sr-mx">
            <thead>
              <tr>
                <th class="sr-mx-name">策略</th>
                <th v-for="n in 4" :key="n">
                  <span class="sk-b sr-m-th" />
                  <em class="sk-b sr-m-th2" />
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in 5" :key="r">
                <td class="sr-mx-name"><span class="sk-b sr-m-name" /></td>
                <td v-for="c in 4" :key="c"><span class="sk-b sr-m-cell" /></td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="sr-mx-name"><span class="sk-b sr-m-name" /></td>
                <td v-for="c in 4" :key="c"><span class="sk-b sr-m-sum" /></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>

    <div v-else-if="matrix.length" class="card sr-matrix">
      <div class="card-head">
        <h3>覆盖矩阵</h3>
        <span class="sub">列看站点缺了哪条，行看策略漏了哪个站点</span>
        <div class="right">
          <span class="sr-lg"><i class="synced" />已生效</span>
          <span class="sr-lg"><i class="syncing" />下发中</span>
          <span class="sr-lg"><i class="failed" />失败</span>
          <span class="sr-lg"><i class="missing" />未覆盖</span>
        </div>
      </div>
      <div class="card-body sr-mx-body">
        <div class="sr-mx-scroll">
          <table class="sr-mx">
            <thead>
              <tr>
                <th class="sr-mx-name">策略</th>
                <th v-for="s in sites" :key="s.id" :title="s.name">
                  <span>{{ short(s.name) }}</span>
                  <em>{{ s.provider }}</em>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in matrix" :key="row.policyId">
                <td class="sr-mx-name" :class="{ off: !policyById(row.policyId)?.enabled }">
                  {{ policyById(row.policyId)?.name }}
                </td>
                <td v-for="c in row.cells" :key="c.siteId">
                  <i :class="c.state" :title="`${siteName(c.siteId)} · ${DISPATCH_META[c.state]?.label}`" />
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td class="sr-mx-name">站点覆盖</td>
                <td v-for="s in sites" :key="s.id">
                  <span class="sr-colsum" :class="{ low: colStat(s.id).pct < 80 }">{{ colStat(s.id).ok }}/{{ colStat(s.id).total }}</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
    </template>

    <!-- 详情抽屉 -->
    <AuroraDrawer
      v-if="detail"
      :show="true"
      :busy="!!toggleBusy || delBusy"
      :meta="`${GROUP_META[detail.group].label} · 优先级 P${detail.priority}`"
      :title="detail.name"
      :accent="GROUP_META[detail.group].color"
      @update:show="(v: boolean) => !v && (detail = null)"
    >
      <template #icon><component :is="GROUP_ICON[detail.group]" /></template>
          <p v-if="detail.note" class="sr-note">{{ detail.note }}</p>

          <!-- 规则本体 -->
          <div class="sr-block">
            <div class="sr-line">
              <span class="sr-tag if">IF</span>
              <div class="sr-line-c">
                <span v-if="!detail.conditions.length" class="sr-any">任意请求</span>
                <span v-for="(c, i) in detail.conditions" :key="i" class="sr-cond">{{ condText(c) }}</span>
              </div>
            </div>
            <div class="sr-line">
              <span class="sr-tag then">THEN</span>
              <div class="sr-line-c">
                <span class="sr-act big" :class="`a-${detail.group}`">
                  <component :is="ACTION_ICON[detail.action.type]" />
                  {{ actionText(detail.action) }}
                </span>
              </div>
            </div>
          </div>

          <!-- 影响范围 -->
          <div class="sr-block sr-impact" :class="impactTone">
            <h4>影响范围</h4>
            <p>{{ impactText }}</p>
          </div>

          <!-- 下发状态 -->
          <div class="sr-block">
            <h4>下发状态 <em>{{ coverOf(detail).synced }}/{{ coverOf(detail).total }}</em></h4>
            <div v-if="!detail.enabled" class="sr-hint">策略已停用，不会下发到任何站点。</div>
            <template v-else>
              <div v-for="row in dispatchRows" :key="row.siteId" class="sr-drow" :class="row.state">
                <span class="sr-dot" :class="row.state" />
                <b>{{ row.name }}</b>
                <span class="chip" :class="DISPATCH_META[row.state].tone">{{ DISPATCH_META[row.state].label }}</span>
                <em>{{ row.reason || '' }}</em>
              </div>
              <div v-if="!dispatchRows.length" class="sr-hint">全部站点都已生效。</div>
              <div v-if="hiddenSynced" class="sr-hint">其余 {{ hiddenSynced }} 个站点已生效，未列出。</div>
            </template>
          </div>

          <!-- 使用数据 -->
          <div class="sr-block">
            <h4>近 7 天</h4>
            <div class="sr-usage">
              <div>
                <b>{{ fmtHits(detail.hits7d) }}</b>
                <span>次命中</span>
              </div>
              <div>
                <b>{{ coverOf(detail).synced }}<em>/{{ coverOf(detail).total }}</em></b>
                <span>站点生效</span>
              </div>
            </div>
            <p class="sr-hint">
              上次修改 {{ lastEdit }} · {{ detail.updatedBy }}。命中数来自边缘日志抽样；「加响应头」不改写响应体，计数为 0 是正常的。
            </p>
          </div>

          <!-- 同组其它策略 -->
          <div v-if="sameGroup.length" class="sr-block">
            <h4>同组其它策略</h4>
            <div class="sr-sibs">
              <button v-for="sib in sameGroup" :key="sib.id" @click="detail = sib">
                <i :class="`dot-${sib.group}`" />
                <b>{{ sib.name }}</b>
                <em class="mono">P{{ sib.priority }}</em>
                <span class="chip" :class="statusOf(sib).tone">{{ statusOf(sib).show ? statusOf(sib).label : '生效中' }}</span>
              </button>
            </div>
          </div>

          <!-- 冲突 -->
          <div v-if="myConflicts.length" class="sr-block sr-conflict">
            <h4><GitCompareOutline />与这些策略互相抵消</h4>
            <div v-for="c in myConflicts" :key="c.pair.join('-')" class="sr-cf">
              <b>{{ otherName(c) }}</b>
              <span>{{ c.reason }}</span>
            </div>
            <AButton size="sm" @click="goFix">查看并处理</AButton>
          </div>

      <template #foot>
        <AButton variant="danger" :loading="delBusy" :disabled="delBusy || !!toggleBusy" @click="askDelete"><TrashOutline />删除</AButton>
        <span class="sr-foot-spacer" />
        <AButton :loading="toggleBusy === detail.id" :disabled="!!toggleBusy || delBusy" @click="toggle(detail)">{{ detail.enabled ? '停用' : '启用' }}</AButton>
        <AButton variant="primary" :disabled="delBusy || !!toggleBusy" @click="openEdit(detail)"><CreateOutline />编辑</AButton>
      </template>
    </AuroraDrawer>

    <!-- 编辑 / 新建 -->
    <AppModal
      v-if="showEdit"
      :title="editing ? '编辑策略' : '新建策略'"
      :subtitle="editing ? '改完会重新下发到所有作用站点' : '先选一个分组，字段会跟着变'"
      :busy="saveBusy"
      size="lg"
      :mask-closable="!saveBusy"

      @close="showEdit = false"
    >
      <div class="sr-form">
        <div class="field">
          <label>策略名称<span class="req">*</span></label>
          <div class="control" :class="{ err: errors.name }"><input v-model="form.name" placeholder="例如 静态资源长缓存" /></div>
          <div class="hint">写清「对什么做什么」，别写「规则 1」</div>
        </div>

        <div class="field">
          <label>分组</label>
          <div class="sr-gsel">
            <button
              v-for="g in GROUPS"
              :key="g.key"
              type="button"
              :class="{ on: form.group === g.key }"
              @click="form.group = g.key"
            >
              <component :is="GROUP_ICON[g.key]" />
              <b>{{ g.short }}</b>
              <em>{{ g.label }}</em>
            </button>
          </div>
        </div>

        <div class="field">
          <label>匹配条件 <span class="sr-req">强制 HTTPS 为站点级开关不支持条件；缓存时长最多一条路径条件</span></label>
          <div class="sr-conds">
            <div v-for="(c, i) in form.conditions" :key="i" class="sr-crow">
              <span class="sr-cjoin">{{ i === 0 ? '当' : '且' }}</span>
              <div class="sr-sel">
                <select v-model="c.field">
                  <option v-for="(m, k) in FIELD_META" :key="k" :value="k">{{ m.label }}</option>
                </select>
                <ChevronDownOutline />
              </div>
              <div class="sr-sel narrow">
                <select v-model="c.op">
                  <option v-for="(m, k) in OP_META" :key="k" :value="k">{{ m.label }}</option>
                </select>
                <ChevronDownOutline />
              </div>
              <div class="control sr-cval"><input v-model="c.value" :placeholder="sampleOf(c.field)" /></div>
              <button type="button" class="sr-del" title="移除" @click="form.conditions.splice(i, 1)"><CloseOutline /></button>
            </div>
            <button type="button" class="sr-addc" @click="addCond"><AddOutline />添加条件</button>
            <div v-if="!form.conditions.length" class="hint">没有条件 = 对所有请求生效，慎用</div>
          </div>
        </div>

        <div class="field">
          <label>执行动作</label>
          <div class="sr-actrow">
            <div class="sr-sel">
              <select v-model="form.action.type">
                <option v-for="(m, k) in SUPPORTED_ACTION_META" :key="k" :value="k">{{ m.label }}</option>
              </select>
              <ChevronDownOutline />
            </div>
            <div v-if="actionNeedsValue" class="control sr-cval">
              <input v-model="form.action.value" :placeholder="actionPlaceholder" />
              <span v-if="actMeta(form.action.type).unit" class="sr-unit">{{ actMeta(form.action.type).unit }}</span>
            </div>
          </div>
          <div class="hint">{{ actMeta(form.action.type).hint }}；当前仅支持强制 HTTPS 与缓存时长两类</div>
        </div>

        <div class="field">
          <label>作用范围</label>
          <div class="seg sr-scope">
            <button type="button" :class="{ on: form.scope === 'all' }" @click="form.scope = 'all'">全部站点</button>
            <button type="button" :class="{ on: form.scope === 'sites' }" @click="form.scope = 'sites'">指定站点</button>
          </div>
          <div v-if="form.scope === 'all'" class="hint">包括以后新接入的站点——这是默认继承的意义</div>
          <div v-else class="sr-sites">
            <button
              v-for="s in sites"
              :key="s.id"
              type="button"
              :class="{ on: form.siteIds.includes(s.id) }"
              @click="toggleSite(s.id)"
            >
              <i />
              {{ s.name }}
            </button>
          </div>
        </div>

        <div class="field">
          <label>优先级 <span class="sr-req">数字小的先匹配，1–99</span></label>
          <div class="control narrow"><input v-model.number="form.priority" type="number" min="1" max="99" /></div>
          <div class="hint">「拦截」会终止后续匹配；「缓存」「加头」会继续往下走</div>
        </div>

        <div class="field">
          <label>备注</label>
          <div class="control"><input v-model="form.note" placeholder="为什么加这条、什么时候可以删" /></div>
        </div>
      </div>

      <template #foot>
        <span class="left" />
        <AButton :disabled="saveBusy" @click="showEdit = false">取消</AButton>
        <AButton variant="primary" :loading="saveBusy" :disabled="saveBusy" @click="save">保存并下发</AButton>
      </template>
    </AppModal>

    <!-- 删除确认 -->
    <AppModal
      v-if="deleting"
      title="删除策略"
      tone="danger"
      size="sm"
      :busy="delBusy"

      @close="deleting = null"
    >
      <p class="sr-deltext">
        删除「<b>{{ deleting.name }}</b>」后，{{ deleting.scope === 'all' ? `全部 ${sites.length} 个站点` : `${deleting.siteIds.length} 个站点` }}
        会立即失去这条规则。
      </p>
      <p class="sr-deltext sub">如果只是想暂时关掉，用「停用」——配置会保留，随时能开回来。</p>
      <template #foot>
        <span class="left" />
        <AButton :disabled="delBusy" @click="deleting = null">取消</AButton>
        <AButton variant="danger" :loading="delBusy" :disabled="delBusy" @click="doDelete">确认删除</AButton>
      </template>
    </AppModal>

    <!-- 模拟器 -->
    <AppModal
      v-if="showSim"
      title="模拟一个请求"
      subtitle="按优先级走一遍，看它到底会命中哪几条"
      size="lg"

      @close="showSim = false"
    >
      <div class="sr-sim">
        <div class="sr-simbar">
          <div class="sr-sel">
            <select v-model="simSite">
              <option v-for="s in sites" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
            <ChevronDownOutline />
          </div>
          <button
            class="sr-scheme"
            :class="simScheme"
            :title="`点击切换成 ${simScheme === 'https' ? 'HTTP' : 'HTTPS'} 请求`"
            @click="simScheme = simScheme === 'https' ? 'http' : 'https'"
          >
            {{ simScheme.toUpperCase() }}
          </button>
          <div class="control sr-simpath">
            <span class="sr-proto">GET</span>
            <input v-model="simPath" placeholder="/assets/app.js" @keyup.enter="runSim" />
          </div>
          <AButton variant="primary" :disabled="!simSite" @click="runSim"><PlayOutline />模拟</AButton>
        </div>

        <div class="sr-samples">
          <span>试试：</span>
          <button v-for="s in SAMPLES" :key="s.path" type="button" :disabled="!simSite" @click="applySample(s)">{{ s.label }}</button>
        </div>

        <div v-if="simDone" class="sr-simout">
          <div class="sr-final" :class="simFinalTone">
            <div class="sr-final-k">最终结果</div>
            <div class="sr-final-v">
              <component v-if="simFinal" :is="ACTION_ICON[simFinal.type]" />
              <b>{{ simFinal ? actionText(simFinal) : '直接回源，没有策略命中' }}</b>
            </div>
            <div class="sr-final-d">{{ simDesc }}</div>
          </div>

          <div class="sr-steps">
            <div v-for="row in simRows" :key="row.id" class="sr-step" :class="{ hit: row.hit, stop: row.stop }">
              <i class="sr-sn">{{ row.hit ? row.step : '·' }}</i>
              <div class="sr-st-main">
                <b>{{ row.name }}</b>
                <span>{{ row.line }}</span>
              </div>
              <span class="chip" :class="row.hit ? 'ok' : 'neutral'">{{ row.hit ? '命中' : row.reason }}</span>
            </div>
          </div>
          <div class="sr-hint">
            只列出作用在「{{ siteName(simSite) }}」上的启用策略，共 {{ simRows.length }} 条。停用的和不适用这个站点的没有参与。
          </div>
        </div>
      </div>

      <template #foot>
        <span class="left" />
        <AButton @click="showSim = false">关闭</AButton>
      </template>
    </AppModal>

  </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  ArrowForwardOutline,
  BanOutline,
  CheckmarkCircleOutline,
  ChevronDownOutline,
  CloseOutline,
  CloudUploadOutline,
  CreateOutline,
  FlashOutline,
  GitCompareOutline,
  LayersOutline,
  LockClosedOutline,
  PlayOutline,
  RefreshOutline,
  SearchOutline,
  ServerOutline,
  ShieldCheckmarkOutline,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import AppModal from '../components/AppModal.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { api } from '../../api';
import { toast as appToast } from '../toast';
import { vSheet } from '../sheet';
import {
  ACTION_META,
  DISPATCH_META,
  FIELD_META,
  GROUP_META,
  OP_META,
  actionText,
  condText,
  coverage,
  coverageStats,
  findConflicts,
  finalAction,
  matchCond,
  policyLine,
  simulate,
  type ActionType,
  type CondField,
  type DispatchState,
  type Policy,
  type PolicyGroup,
  type PolicySite,
  type SimRequest,
} from '../siteRules';

const router = useRouter();

const GROUP_ICON: Record<PolicyGroup, any> = {
  security: ShieldCheckmarkOutline,
  cache: FlashOutline,
  origin: ServerOutline,
  access: LockClosedOutline,
};

const ACTION_ICON: Record<string, any> = {
  forceHttps: LockClosedOutline,
  hsts: ShieldCheckmarkOutline,
  redirect: ArrowForwardOutline,
  cacheTTL: FlashOutline,
  bypass: BanOutline,
  addHeader: LayersOutline,
  setOrigin: ServerOutline,
  block: CloseOutline,
  rateLimit: PlayOutline,
};

const GROUPS: { key: PolicyGroup; label: string; short: string }[] = [
  { key: 'security', label: '安全与加密', short: '安全' },
  { key: 'cache', label: '缓存与刷新', short: '缓存' },
  { key: 'origin', label: '回源与请求头', short: '回源' },
  { key: 'access', label: '访问控制', short: '访问' },
];

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const applying = ref(false);
const toggleBusy = ref(0);
const policies = ref<Policy[]>([]);
const sites = ref<PolicySite[]>([]);
const failures = ref<Record<string, string>>({});
const group = ref<'' | PolicyGroup>('');
const kw = ref('');
const detail = ref<Policy | null>(null);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);

const enabledCount = computed(() => policies.value.filter((p) => p.enabled).length);

const filtered = computed(() => {
  const q = kw.value.trim().toLowerCase();
  return policies.value
    .filter((p) => {
      if (group.value && p.group !== group.value) return false;
      if (!q) return true;
      return `${p.name} ${policyLine(p)} ${actionText(p.action)}`.toLowerCase().includes(q);
    })
    // 列表顺序就是执行顺序：数字小的先匹配，人眼从上往下读才对得上
    .slice()
    .sort((a, b) => a.priority - b.priority);
});

const cov = computed(() => coverageStats(policies.value, sites.value));
const conflicts = computed(() => findConflicts(policies.value, sites.value));
// 矩阵跟着筛选走：搜了 image，矩阵也只留这几条，不然两头对不上
const matrix = computed(() => {
  const rows = coverage(filtered.value, sites.value);
  // 冲突是「两条都下发成功、但互相抵消」，光看 dispatch 是绿色的，得单独标出来
  const conf = new Set<string>();
  conflicts.value.forEach((c) => {
    conf.add(`${c.pair[0]}:${c.siteId}`);
    conf.add(`${c.pair[1]}:${c.siteId}`);
  });
  return rows.map((r) => {
    const cells = r.cells.map((c) =>
      conf.has(`${r.policyId}:${c.siteId}`) ? { ...c, state: 'conflict' as DispatchState } : c,
    );
    const targeted = cells.filter((c) => c.state !== 'na');
    return {
      ...r,
      cells,
      synced: targeted.filter((c) => c.state === 'synced').length,
      total: targeted.length,
    };
  });
});

const fails = computed(() => {
  const out: { policy: Policy; siteId: string; reason: string }[] = [];
  policies.value.forEach((p) => {
    if (!p.enabled) return;
    Object.entries(p.dispatch || {}).forEach(([sid, st]) => {
      if (st === 'failed') {
        out.push({ policy: p, siteId: sid, reason: failures.value[`${p.id}:${sid}`] || '厂商返回错误' });
      }
    });
  });
  return out;
});

/** 顶部风险带：冲突优先于下发失败 */
const crit = computed(() => {
  if (conflicts.value.length) {
    const c = conflicts.value[0];
    return {
      tone: 'danger',
      icon: GitCompareOutline,
      title: `${conflicts.value.length} 处规则冲突，同一条路径给出了两个答案`,
      desc: `${siteName(c.siteId)}：${policyName(c.pair[0])} 与 ${policyName(c.pair[1])} —— ${c.reason}`,
      actText: '查看冲突',
      act: () => {
        const p = policies.value.find((x) => x.id === c.pair[0]);
        if (p) openDetail(p);
      },
    };
  }
  if (fails.value.length) {
    const f = fails.value[0];
    return {
      tone: 'warn',
      icon: WarningOutline,
      title: `${fails.value.length} 处下发失败，配置没有真正落地`,
      desc: `${f.policy.name} → ${siteName(f.siteId)}：${f.reason}`,
      actText: '重新下发',
      act: applyAll,
    };
  }
  return null;
});

function countOf(g: PolicyGroup) {
  return policies.value.filter((p) => p.group === g).length;
}

function policyById(id: number) {
  return policies.value.find((p) => p.id === id);
}
function policyName(id: number) {
  return policyById(id)?.name || `#${id}`;
}
function siteName(id: string) {
  return sites.value.find((s) => s.id === id)?.name || id;
}
function short(name: string) {
  return name.length > 14 ? `${name.slice(0, 12)}…` : name;
}

function statusOf(p: Policy): { label: string; tone: string; show: boolean } {
  if (!p.enabled) return { label: '已停用', tone: 'neutral', show: true };
  const mine = conflicts.value.filter((c) => c.pair.includes(p.id));
  if (mine.length) return { label: '冲突', tone: 'danger', show: true };
  const st = Object.values(p.dispatch || {});
  if (st.includes('failed')) return { label: '下发失败', tone: 'danger', show: true };
  if (st.includes('syncing')) return { label: '下发中', tone: 'info', show: true };
  if (st.includes('missing')) return { label: '部分未覆盖', tone: 'warn', show: true };
  return { label: '生效中', tone: 'ok', show: false };
}

function coverOf(p: Policy) {
  const ids = p.scope === 'all' ? sites.value.map((s) => s.id) : p.siteIds;
  const ok = ids.filter((id) => (p.dispatch?.[id] || 'synced') === 'synced').length;
  return { synced: ok, total: ids.length };
}

function dotClass(p: Policy, siteId: string) {
  const targeted = p.scope === 'all' || p.siteIds.includes(siteId);
  if (!targeted) return 'na';
  if (!p.enabled) return 'off';
  const st = p.dispatch?.[siteId] || 'synced';
  if (st === 'na') return 'na';
  if (conflicts.value.some((c) => c.pair.includes(p.id) && c.siteId === siteId)) return 'conflict';
  return st;
}

function dotTitle(p: Policy, siteId: string) {
  const cls = dotClass(p, siteId);
  if (cls === 'na') return '不适用于此站点';
  if (cls === 'off') return '策略已停用';
  return DISPATCH_META[cls]?.label || cls;
}

function sampleOf(f: string) {
  return FIELD_META[f as CondField]?.sample || '';
}
function actMeta(t: string) {
  return ACTION_META[t as ActionType] || { label: '', hint: '', unit: undefined as string | undefined };
}

function shortAction(p: Policy) {
  const t = actionText(p.action);
  return t.length > 30 ? `${t.slice(0, 28)}…` : t;
}

function fmtHits(n: number) {
  if (!n) return '—';
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(1)} 万`;
  return String(n);
}

const SUPPORTED_ACTION_META = {
  forceHttps: ACTION_META.forceHttps,
  cacheTTL: ACTION_META.cacheTTL,
};

/* ---------------- 数据 ---------------- */

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/site-rules/overview', undefined, { cache: false, force });
    if (res?.code && res.code !== 0) throw new Error(res.msg || '站点策略加载失败');
    const d = res?.data ?? res;
    policies.value = d?.policies || [];
    sites.value = d?.sites || [];
    failures.value = d?.failures || {};
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
      policies.value = [];
      sites.value = [];
      failures.value = {};
    } else {
      toast('刷新失败，当前显示的是上一次的策略数据', 'danger');
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
  if (detail.value) {
    detail.value = policies.value.find((p) => p.id === detail.value!.id) || null;
  }
}

onMounted(() => load());

/* ---------------- 提示（统一走全局 toast） ---------------- */

function toast(text: string, tone = 'ok') {
  if (tone === 'danger') appToast.error(text);
  else if (tone === 'warn') appToast.warn(text);
  else appToast.ok(text);
}

/* ---------------- 启停 ---------------- */

async function toggle(p: Policy) {
  if (toggleBusy.value || applying.value) return;
  const next = !p.enabled;
  toggleBusy.value = p.id;
  try {
    const res = await api<any>('POST', '/site-rules/toggle', { id: p.id, enabled: next });
    if (res?.code && res.code !== 0) throw new Error(res.msg || '操作失败');
    toast(res?.msg || (next ? `已启用「${p.name}」` : `已停用「${p.name}」`));
    await load();
  } catch (e: any) {
    toast(e?.message || '操作失败，状态未改变', 'danger');
  } finally {
    toggleBusy.value = 0;
  }
}

async function applyAll() {
  if (applying.value) return;
  if (policies.value.some((p) => p.action?.type === 'cacheTTL')) {
    if (!window.confirm('缓存 TTL 策略会按本地规则整体下发，可能覆盖云控制台里手工添加的缓存规则。确定继续？')) return;
  }
  applying.value = true;
  try {
    const res = await api<any>('POST', '/site-rules/apply', {});
    if (res?.code && res.code !== 0) throw new Error(res.msg || '下发失败');
    await load(true);
    const d = res?.data ?? res;
    const synced = Number(d?.synced ?? d?.fixed ?? 0);
    const failed = Number(d?.failed ?? 0);
    const na = Number(d?.na ?? 0);
    if (synced) {
      toast(`已下发 ${synced} 个站点${failed ? `，失败 ${failed} 个` : ''}${na ? `，不适用 ${na} 个` : ''}`);
    } else {
      toast(res?.msg || '没有需要重新下发的站点', 'warn');
    }
  } catch (e: any) {
    toast(e?.message || '下发失败', 'danger');
  } finally {
    applying.value = false;
  }
}

/* ---------------- 详情 ---------------- */

function openDetail(p: Policy) {
  detail.value = p;
}

const dispatchRows = computed(() => {
  const p = detail.value;
  if (!p) return [];
  const ids = p.scope === 'all' ? sites.value.map((s) => s.id) : p.siteIds;
  const out = ids
    .map((id) => {
      const state = (p.dispatch?.[id] || 'synced') as DispatchState;
      return {
        siteId: id,
        name: siteName(id),
        state,
        reason: failures.value[`${p.id}:${id}`] || '',
      };
    })
    .filter((r) => r.state !== 'synced' && r.state !== 'na');
  return out;
});

const hiddenSynced = computed(() => {
  const p = detail.value;
  if (!p) return 0;
  return coverOf(p).synced;
});

const lastEdit = computed(() => {
  const p = detail.value;
  if (!p) return '';
  return String(p.updatedAt || '').slice(0, 10);
});

const sameGroup = computed(() => {
  const p = detail.value;
  if (!p) return [];
  return policies.value
    .filter((x) => x.group === p.group && x.id !== p.id)
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 5);
});

const myConflicts = computed(() => {
  const p = detail.value;
  if (!p) return [];
  return conflicts.value.filter((c) => c.pair.includes(p.id));
});

function otherName(c: { pair: [number, number] }) {
  const p = detail.value;
  const other = c.pair[0] === p?.id ? c.pair[1] : c.pair[0];
  return policyName(other);
}

function goFix() {
  const c = myConflicts.value[0];
  if (!c || !detail.value) return;
  const other = c.pair[0] === detail.value.id ? c.pair[1] : c.pair[0];
  const target = policyById(other);
  if (target) detail.value = target;
}

const impactText = computed(() => {
  const p = detail.value;
  if (!p) return '';
  const c = coverOf(p);
  const miss = c.total - c.synced;
  const s = p.scope === 'all' ? `全部 ${sites.value.length} 个站点` : `${p.siteIds.length} 个站点`;
  const base = `作用在${s}，${c.synced} 个已生效`;
  const tail = miss ? `，${miss} 个站点尚未生效；规则在这些站点上未生效。` : '。';
  const hits = p.hits7d ? `近 7 天命中 ${fmtHits(p.hits7d)} 次。` : '';
  return base + tail + hits;
});

const impactTone = computed(() => {
  const c = detail.value ? coverOf(detail.value) : { synced: 0, total: 0 };
  if (!detail.value?.enabled) return 'muted';
  if (c.total && c.synced < c.total) return 'warn';
  return 'ok';
});

/* ---------------- 矩阵统计 ---------------- */

function colStat(siteId: string) {
  let ok = 0;
  let total = 0;
  policies.value.forEach((p) => {
    if (!p.enabled) return;
    const targeted = p.scope === 'all' || p.siteIds.includes(siteId);
    if (!targeted) return;
    total += 1;
    if ((p.dispatch?.[siteId] || 'synced') === 'synced') ok += 1;
  });
  return { ok, total, pct: total ? Math.round((ok / total) * 100) : 100 };
}

/* ---------------- 编辑 ---------------- */

const showEdit = ref(false);
const editing = ref<Policy | null>(null);
const saveBusy = ref(false);
const errors = reactive<{ name?: string }>({});

const form = reactive<{
  name: string;
  group: PolicyGroup;
  priority: number;
  conditions: { field: string; op: string; value: string }[];
  action: { type: string; value: string };
  scope: 'all' | 'sites';
  siteIds: string[];
  note: string;
}>({
  name: '',
  group: 'security',
  priority: 50,
  conditions: [],
  action: { type: 'cacheTTL', value: '3600' },
  scope: 'all',
  siteIds: [],
  note: '',
});

const actionNeedsValue = computed(() => form.action.type !== 'forceHttps' && form.action.type !== 'bypass' && form.action.type !== 'block');
const actionPlaceholder = computed(() => {
  const t = form.action.type;
  if (t === 'redirect') return 'https://www.example.com$request_uri';
  if (t === 'addHeader') return 'X-Frame-Options: DENY';
  if (t === 'setOrigin') return 'oss-cn-hangzhou.aliyuncs.com:443';
  if (t === 'cacheTTL') return '3600';
  if (t === 'hsts') return '180';
  if (t === 'rateLimit') return '20';
  return '';
});

function openCreate() {
  editing.value = null;
  form.name = '';
  form.group = 'security';
  form.priority = 50;
  form.conditions = [{ field: 'path', op: 'prefix', value: '' }];
  form.action = { type: 'cacheTTL', value: '3600' };
  form.scope = 'all';
  form.siteIds = [];
  form.note = '';
  errors.name = undefined;
  showEdit.value = true;
}

function openEdit(p: Policy) {
  editing.value = p;
  form.name = p.name;
  form.group = p.group;
  form.priority = p.priority;
  form.conditions = p.conditions.map((c) => ({ ...c }));
  form.action = { ...p.action, value: String(p.action.value ?? '') };
  form.scope = p.scope;
  form.siteIds = [...p.siteIds];
  form.note = p.note || '';
  errors.name = undefined;
  showEdit.value = true;
}

// 动作换成不带参数的类型时，把旧值清掉，否则会显示成「不缓存 3600」
watch(
  () => form.action.type,
  (t) => {
    if (t === 'forceHttps' || t === 'bypass' || t === 'block') form.action.value = '';
  },
);

function addCond() {
  form.conditions.push({ field: 'path', op: 'prefix', value: '' });
}

function toggleSite(id: string) {
  const i = form.siteIds.indexOf(id);
  if (i >= 0) form.siteIds.splice(i, 1);
  else form.siteIds.push(id);
}

async function save() {
  if (saveBusy.value) return;
  errors.name = !form.name.trim() ? '给策略起个名字' : undefined;
  if (errors.name) return toast('还有必填项没填', 'warn');
  if (form.scope === 'sites' && !form.siteIds.length) return toast('选「指定站点」时至少勾一个', 'warn');
  const bad = form.conditions.find((c) => !String(c.value).trim());
  if (bad) return toast('有条件没填值', 'warn');
  if (form.action.type === 'cacheTTL') {
    if (!window.confirm('缓存 TTL 策略会按本地规则整体下发，可能覆盖云控制台里手工添加的缓存规则。确定保存并下发？')) return;
  }

  saveBusy.value = true;
  try {
    const res = await api<any>('POST', '/site-rules/save', {
      id: editing.value?.id || 0,
      name: form.name.trim(),
      group: form.group,
      priority: Number(form.priority) || 50,
      enabled: editing.value ? editing.value.enabled : true,
      conditions: form.conditions,
      action: form.action,
      scope: form.scope,
      siteIds: form.siteIds,
      note: form.note,
    });
    if (res?.code && res.code !== 0) throw new Error(res.msg);
    showEdit.value = false;
    await load();
    toast(res?.msg || (editing.value ? '已保存' : '已创建'));
  } catch (e: any) {
    toast(e?.message || '保存失败', 'danger');
  } finally {
    saveBusy.value = false;
  }
}

/* ---------------- 删除 ---------------- */

const deleting = ref<Policy | null>(null);
const delBusy = ref(false);

function askDelete() {
  if (!detail.value) return;
  deleting.value = detail.value;
}

async function doDelete() {
  if (!deleting.value || delBusy.value) return;
  delBusy.value = true;
  try {
    const res = await api<any>('POST', '/site-rules/delete', { id: deleting.value.id });
    if (res?.code && res.code !== 0) throw new Error(res.msg || '删除失败');
    const name = deleting.value.name;
    deleting.value = null;
    detail.value = null;
    await load();
    toast(res?.msg || `已删除「${name}」`);
  } catch (e: any) {
    toast(e?.message || '删除失败', 'danger');
  } finally {
    delBusy.value = false;
  }
}

/* ---------------- 模拟器 ---------------- */

const showSim = ref(false);
const simSite = ref('');
const simPath = ref('/assets/app.7f3c.js');
const simScheme = ref<'http' | 'https'>('https');
const simDone = ref(false);

const SAMPLES = [
  { label: '静态资源', path: '/assets/app.7f3c.js' },
  { label: '接口', path: '/api/orders' },
  { label: '页面', path: '/index.html' },
  { label: '后台', path: '/admin/login' },
];

function openSim() {
  if (!simSite.value) simSite.value = sites.value[0]?.id || '';
  simDone.value = false;
  showSim.value = true;
}

function applySample(s: { path: string }) {
  simPath.value = s.path;
  runSim();
}

const simReq = computed<SimRequest>(() => {
  const host = siteName(simSite.value);
  const path = simPath.value.startsWith('/') ? simPath.value : `/${simPath.value}`;
  const dot = path.lastIndexOf('.');
  const ext = dot > path.lastIndexOf('/') ? path.slice(dot + 1).toLowerCase() : '';
  return { scheme: simScheme.value, host, path, method: 'GET', ua: 'Mozilla/5.0 Chrome/130.0', geo: 'CN', ext };
});

const simHits = computed(() => simulate(policies.value, simSite.value, simReq.value));

const simRows = computed(() => {
  const list = policies.value
    .filter((p) => p.enabled && (p.scope === 'all' || p.siteIds.includes(simSite.value)))
    .slice()
    .sort((a, b) => a.priority - b.priority);
  const hits = simHits.value;
  const hitIds = new Set(hits.map((h) => h.policy.id));
  // 谁终止了这一轮：它之后的策略根本没被评估，不能标成「条件不满足」
  const stopper = hits.find((h) => ['block', 'redirect', 'forceHttps'].includes(h.policy.action.type));
  const stopIdx = stopper ? list.findIndex((p) => p.id === stopper.policy.id) : -1;
  let step = 0;
  return list.map((p, i) => {
    const hit = hitIds.has(p.id);
    if (hit) step += 1;
    let reason = '命中';
    if (!hit) {
      if (p.action.type === 'forceHttps' && simScheme.value === 'https') reason = '已是 HTTPS';
      else if (stopIdx >= 0 && i > stopIdx) reason = '前一条已终止';
      else {
        const failed = p.conditions.find((c) => !matchCond(c, simReq.value));
        reason = failed ? `${FIELD_META[failed.field].label}不符` : '未命中';
      }
    }
    return {
      id: p.id,
      name: p.name,
      line: policyLine(p),
      hit,
      step: hit ? step : 0,
      reason,
      stop: hit && ['block', 'redirect', 'forceHttps'].includes(p.action.type),
    };
  });
});

const simFinal = computed(() => (simDone.value ? finalAction(simHits.value) : null));

const simFinalTone = computed(() => {
  const t = simFinal.value?.type;
  if (!t) return 'muted';
  if (t === 'block') return 'danger';
  if (t === 'forceHttps' || t === 'redirect') return 'warn';
  return 'ok';
});

const simDesc = computed(() => {
  if (!simDone.value) return '';
  if (!simHits.value.length) return `没有任何策略匹配，请求直接回源到 ${siteName(simSite.value)} 的源站。`;
  const n = simHits.value.length;
  const last = simFinal.value;
  if (!last) return `命中 ${n} 条，但都是加头类动作。`;
  if (last.type === 'block') return `命中 ${n} 条，最后被拦截——客户端收到 403，请求不会到源站。`;
  if (last.type === 'redirect' || last.type === 'forceHttps') return `命中 ${n} 条，最后发生跳转，浏览器会重新发起一次请求。`;
  if (last.type === 'cacheTTL') return `命中 ${n} 条，边缘节点${actionText(last)}后直接返回，不消耗源站带宽。`;
  if (last.type === 'bypass') return `命中 ${n} 条，结果是不缓存——每次请求都回源。`;
  return `命中 ${n} 条，最外层生效的是「${actionText(last)}」。`;
});

function runSim() {
  simDone.value = true;
}
</script>

<style scoped>
/* ---------- 风险带 ---------- */
.sr-alert {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 14px;
  border-radius: 14px;
  margin-bottom: 14px;
  border: 1px solid color-mix(in srgb, var(--warn) 26%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--warn) 9%, var(--surface)), var(--surface) 72%);
}
.sr-alert.danger {
  border-color: color-mix(in srgb, var(--danger) 28%, transparent);
  background: linear-gradient(100deg, color-mix(in srgb, var(--danger) 10%, var(--surface)), var(--surface) 72%);
}
.sr-alert > svg {
  width: 19px;
  height: 19px;
  flex: 0 0 auto;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.sr-alert.danger > svg {
  stroke: var(--danger);
}
.sr-alert-t {
  min-width: 0;
  flex: 1;
}
.sr-alert-t b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
}
.sr-alert-t span {
  display: block;
  font-size: 11.5px;
  color: var(--text-3);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sr-alert-a {
  flex: 0 0 auto;
}

/* ---------- 工具条 ---------- */
.sr-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}
.sr-seg {
  overflow-x: auto;
  scrollbar-width: none;
  max-width: 100%;
}
.sr-seg::-webkit-scrollbar {
  display: none;
}
.sr-seg button {
  white-space: nowrap;
}
.sr-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  margin-left: 3px;
}
.sr-search {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 10px;
  width: 216px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
}
.sr-search > svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.9;
}
.sr-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 12.5px;
  font-family: inherit;
}
.sr-search button {
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
  padding: 0;
}
.sr-search button svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.2;
}

/* ---------- 规则卡 ---------- */
.sr-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sr-rule {
  position: relative;
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) 168px 38px;
  align-items: center;
  gap: 12px;
  padding: 11px 12px 11px 0;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  transition: border-color 0.16s, background 0.16s, transform 0.16s;
  overflow: hidden;
}
.sr-rule::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--accent);
  opacity: 0.7;
}
.sr-rule.g-cache::before {
  background: var(--info);
}
.sr-rule.g-origin::before {
  background: var(--warn);
}
.sr-rule.g-access::before {
  background: var(--violet);
}
.sr-rule:hover {
  border-color: color-mix(in srgb, var(--text) 16%, var(--line));
  background: color-mix(in srgb, var(--text) 2.5%, var(--surface));
}
.sr-rule.bad {
  border-color: color-mix(in srgb, var(--danger) 30%, var(--line));
}
.sr-rule.off {
  opacity: 0.62;
}
.sr-rule.off::before {
  background: var(--text-4);
}

.sr-idx {
  display: grid;
  place-items: center;
  padding-left: 12px;
}
.sr-idx svg {
  width: 17px;
  height: 17px;
  stroke: var(--text-3);
  fill: none;
  stroke-width: 1.7;
}
.sr-rule.g-security .sr-idx svg {
  stroke: var(--accent);
}
.sr-rule.g-cache .sr-idx svg {
  stroke: var(--info);
}
.sr-rule.g-origin .sr-idx svg {
  stroke: var(--warn);
}
.sr-rule.g-access .sr-idx svg {
  stroke: var(--violet);
}
.sr-rule.off .sr-idx svg {
  stroke: var(--text-4);
}

.sr-main {
  min-width: 0;
}
.sr-title {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.sr-title b {
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sr-title .chip {
  flex: 0 0 auto;
}
.sr-pri {
  flex: 0 0 auto;
  font-size: 10px;
  color: var(--text-3);
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  flex: 0 0 auto;
}

.sr-flow {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  min-width: 0;
  flex-wrap: wrap;
  row-gap: 5px;
}
.sr-tag {
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  padding: 2px 5px;
  border-radius: 4px;
  flex: 0 0 auto;
  font-weight: 600;
}
.sr-tag.if {
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
.sr-tag.then {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.sr-cond {
  font-size: 11px;
  font-family: var(--font-mono);
  color: var(--text-2);
  padding: 2px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 4.5%, transparent);
  border: 1px solid var(--line);
  white-space: nowrap;
}
.sr-and {
  font-family: var(--font-ui);
  font-size: 10px;
  color: var(--text-3);
  flex: 0 0 auto;
}
.sr-any {
  font-size: 11px;
  color: var(--text-3);
  font-style: italic;
}
.sr-more {
  font-size: 10px;
  font-family: var(--font-mono);
  color: var(--text-4);
}
.sr-tail {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}
.sr-arrow {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
  margin: 0 1px;
}
.sr-act {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 500;
  padding: 3px 8px;
  border-radius: 6px;
  white-space: nowrap;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 22%, transparent);
}
.sr-act svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.sr-act.a-cache {
  color: var(--info);
  background: color-mix(in srgb, var(--info) 10%, transparent);
  border-color: color-mix(in srgb, var(--info) 22%, transparent);
}
.sr-act.a-origin {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 10%, transparent);
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
}
.sr-act.a-access {
  color: var(--violet);
  background: color-mix(in srgb, var(--violet) 10%, transparent);
  border-color: color-mix(in srgb, var(--violet) 24%, transparent);
}

.sr-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.sr-dots {
  display: flex;
  gap: 3px;
}
.sr-dots i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ok);
}
.sr-dots i.syncing {
  background: var(--info);
  animation: sr-pulse 1.4s ease-in-out infinite;
}
.sr-dots i.missing {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--line-3);
}
.sr-dots i.failed,
.sr-dots i.conflict {
  background: var(--danger);
}
.sr-dots i.conflict {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 22%, transparent);
}
.sr-dots i.na {
  background: color-mix(in srgb, var(--text) 8%, transparent);
}
.sr-dots i.off {
  background: var(--text-4);
  opacity: 0.5;
}
@keyframes sr-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.sr-cover-t {
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
}
.sr-cover-t.dim {
  color: var(--text-4);
  opacity: 0.7;
}
.sr-hits {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}

/* 开关 */
.sr-switch {
  width: 34px;
  height: 19px;
  border-radius: 99px;
  border: 1px solid var(--line-2);
  background: color-mix(in srgb, var(--text) 8%, transparent);
  padding: 0;
  cursor: pointer;
  position: relative;
  transition: background 0.18s, border-color 0.18s;
  flex: 0 0 auto;
}
.sr-switch i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--text-3);
  transition: transform 0.18s, background 0.18s;
}
.sr-switch.on {
  background: color-mix(in srgb, var(--accent) 30%, transparent);
  border-color: color-mix(in srgb, var(--accent) 48%, transparent);
}
.sr-switch.on i {
  transform: translateX(15px);
  background: var(--accent);
}

/* ---------- 首屏镜像骨架（阶段 7） / 空态 ---------- */
.sr-rule[role='button']:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.sr-loaderr {
  margin-top: 4px;
}
.sr-matrix-mirror {
  pointer-events: none;
}
.sr-m-row {
  cursor: default;
  pointer-events: none;
}
.sr-m-row::before {
  background: var(--line-2);
  opacity: 0.55;
}
.sr-m-ico {
  width: 34px;
  height: 34px;
  border-radius: 9px;
}
.sr-m-row .sr-main {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.sr-m-row .sr-title {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sr-m-title {
  display: inline-block;
  width: 42%;
  height: 13px;
  border-radius: 5px;
}
.sr-m-pri {
  display: inline-block;
  width: 26px;
  height: 13px;
  border-radius: 4px;
}
.sr-m-row .sr-flow {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.sr-m-if,
.sr-m-then {
  display: inline-block;
  width: 24px;
  height: 15px;
  border-radius: 4px;
  flex: 0 0 auto;
}
.sr-m-cond {
  display: inline-block;
  width: 96px;
  height: 9px;
  border-radius: 4px;
}
.sr-m-row .sr-tail {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.sr-m-arrow {
  display: inline-block;
  width: 12px;
  height: 8px;
  border-radius: 3px;
}
.sr-m-act {
  display: inline-block;
  width: 92px;
  height: 18px;
  border-radius: 5px;
}
.sr-side .sr-m-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.sr-m-cover {
  display: block;
  width: 100%;
  height: 9px;
  border-radius: 4px;
  margin-top: 7px;
}
.sr-m-hits {
  display: block;
  width: 34px;
  height: 9px;
  border-radius: 4px;
  margin: 7px 0 0 auto;
}
.sr-m-sw {
  width: 36px;
  height: 20px;
  border-radius: 99px;
  justify-self: center;
}
.sr-m-kpi {
  display: inline-block;
  width: 44px;
  height: 26px;
  border-radius: 6px;
  vertical-align: middle;
}
.sr-m-kd {
  display: inline-block;
  width: 72%;
  height: 9px;
  border-radius: 4px;
  vertical-align: middle;
}
.sr-m-em {
  display: inline-block;
  width: 12px;
  height: 8px;
  border-radius: 3px;
  vertical-align: middle;
}
.sr-m-th {
  display: block;
  width: 44px;
  height: 8px;
  border-radius: 4px;
  margin: 0 auto;
}
.sr-m-th2 {
  display: block;
  width: 28px;
  height: 7px;
  border-radius: 3px;
  margin: 4px auto 0;
}
.sr-m-name {
  display: inline-block;
  width: 72%;
  height: 10px;
  border-radius: 4px;
}
.sr-m-cell {
  display: inline-block;
  width: 11px;
  height: 11px;
  border-radius: 50%;
}
.sr-m-sum {
  display: inline-block;
  width: 26px;
  height: 9px;
  border-radius: 4px;
}
.sr-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 46px 20px;
  text-align: center;
}
.sr-empty > svg {
  width: 26px;
  height: 26px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 1.6;
  margin-bottom: 4px;
}
.sr-empty b {
  font-size: 13px;
}
.sr-empty span {
  font-size: 11.5px;
  color: var(--text-3);
}

/* ---------- 矩阵 ---------- */
.sr-matrix {
  margin-top: 16px;
}
.sr-lg {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  color: var(--text-3);
}
.sr-lg i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok);
}
.sr-lg i.syncing {
  background: var(--info);
}
.sr-lg i.failed {
  background: var(--danger);
}
.sr-lg i.missing {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--line-3);
}
.sr-mx-body {
  padding-top: 12px;
}
.sr-mx-scroll {
  overflow-x: auto;
}
.sr-mx {
  width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
}
.sr-mx th {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-3);
  font-weight: 500;
  padding: 0 4px 8px;
  text-align: center;
}
.sr-mx th span {
  display: block;
  font-size: 9.5px;
  color: var(--text-2);
  text-transform: none;
  letter-spacing: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
  margin: 0 auto;
}
.sr-mx th em {
  display: none;
  font-size: 8px;
  font-style: normal;
  color: var(--text-4);
  text-transform: none;
  letter-spacing: 0;
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 86px;
  margin-left: auto;
  margin-right: auto;
  opacity: 0.7;
}
.sr-mx .sr-mx-name {
  width: 172px;
  text-align: left;
  font-size: 11px;
  color: var(--text-2);
  padding: 0 10px 0 2px;
  white-space: nowrap;
  max-width: 210px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sr-mx th.sr-mx-name {
  font-family: var(--font-mono);
  font-size: 9px;
  text-transform: uppercase;
  color: var(--text-4);
}
.sr-mx td {
  padding: 5px 6px;
  text-align: center;
  border-top: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}
.sr-mx tbody tr:hover td {
  background: color-mix(in srgb, var(--text) 2.4%, transparent);
}
.sr-mx td.sr-mx-name.off {
  opacity: 0.45;
  text-decoration: line-through;
}
.sr-mx i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ok);
  vertical-align: middle;
}
.sr-mx i.syncing {
  background: var(--info);
  animation: sr-pulse 1.4s ease-in-out infinite;
}
.sr-mx i.missing {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--line-3);
}
.sr-mx i.failed {
  background: var(--danger);
}
.sr-mx i.conflict {
  background: var(--danger);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 20%, transparent);
}
.sr-mx i.na {
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.sr-mx tfoot td {
  border-top: 1px solid var(--line-2);
  padding-top: 8px;
}
.sr-colsum {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-2);
  padding: 1px 4px;
  border-radius: 4px;
}
.sr-colsum.low {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 10%, transparent);
}

/* ---------- 抽屉 ---------- */
/* 头部交给 AuroraDrawer（分组色走 accent），这里只留内容块 */
.sr-note {
  margin: 0 0 14px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-2);
  padding-left: 10px;
  border-left: 2px solid var(--line-3);
}
.sr-block {
  margin-bottom: 18px;
}
.sr-block > h4 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 9px;
  font-size: 11px;
  font-family: var(--font-mono);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-4);
  font-weight: 500;
}
.sr-block > h4 em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-3);
  letter-spacing: 0;
  text-transform: none;
}
.sr-block > h4 svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.sr-line {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin-bottom: 7px;
}
.sr-line .sr-tag {
  margin-top: 3px;
}
.sr-line-c {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}
.sr-act.big {
  font-size: 12.5px;
  padding: 5px 10px;
}
.sr-act.big svg {
  width: 13px;
  height: 13px;
}

.sr-impact {
  padding: 11px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--ok) 6%, var(--surface-2));
  border: 1px solid color-mix(in srgb, var(--ok) 16%, transparent);
}
.sr-impact.warn {
  background: color-mix(in srgb, var(--warn) 7%, var(--surface-2));
  border-color: color-mix(in srgb, var(--warn) 20%, transparent);
}
.sr-impact.muted {
  background: var(--surface-2);
  border-color: var(--line);
}
.sr-impact h4 {
  margin-bottom: 5px !important;
  color: var(--text-3) !important;
}
.sr-impact p {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--text-2);
}

.sr-drow {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px dashed var(--line);
  font-size: 11.5px;
}
.sr-drow:last-of-type {
  border-bottom: 0;
}
.sr-drow b {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sr-drow em {
  grid-column: 2 / -1;
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  line-height: 1.5;
}
.sr-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ok);
}
.sr-dot.syncing {
  background: var(--info);
}
.sr-dot.failed,
.sr-dot.conflict {
  background: var(--danger);
}
.sr-dot.missing {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--line-3);
}

.sr-usage {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.sr-usage > div {
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--line);
}
.sr-usage b {
  display: block;
  font-size: 16px;
  font-family: var(--font-mono);
  letter-spacing: -0.02em;
}
.sr-usage em {
  font-style: normal;
  font-size: 11px;
  color: var(--text-4);
}
.sr-usage span {
  display: block;
  font-size: 10px;
  color: var(--text-4);
  margin-top: 2px;
}
.sr-hint {
  margin: 8px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}

.sr-sibs {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sr-sibs button {
  display: grid;
  grid-template-columns: 7px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  text-align: left;
}
.sr-sibs button:hover {
  background: color-mix(in srgb, var(--text) 4%, transparent);
  border-color: var(--line-2);
}
.sr-sibs i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-4);
}
.sr-sibs i.dot-security {
  background: var(--accent);
}
.sr-sibs i.dot-cache {
  background: var(--info);
}
.sr-sibs i.dot-origin {
  background: var(--warn);
}
.sr-sibs i.dot-access {
  background: var(--violet);
}
.sr-sibs b {
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sr-sibs em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}

.sr-conflict {
  padding: 11px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger) 7%, var(--surface-2));
  border: 1px solid color-mix(in srgb, var(--danger) 20%, transparent);
}
.sr-conflict h4 {
  color: var(--danger) !important;
}
.sr-cf {
  margin-bottom: 8px;
}
.sr-cf b {
  display: block;
  font-size: 12px;
  font-weight: 600;
}
.sr-cf span {
  display: block;
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 2px;
  line-height: 1.55;
}

/* 底栏由 AuroraDrawer 提供，这里只负责把右侧按钮推到边上 */
.sr-foot-spacer {
  flex: 1;
}

/* ---------- 表单 ---------- */
.sr-form .field {
  margin-bottom: 15px;
}
.sr-form .control.narrow {
  width: 96px;
}
.sr-req {
  font-size: 10px;
  color: var(--text-4);
  font-weight: 400;
  margin-left: 4px;
}
.sr-gsel {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
.sr-gsel button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-3);
  cursor: pointer;
  text-align: left;
  min-width: 0;
}
.sr-gsel button svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  margin-bottom: 3px;
}
.sr-gsel button b {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}
.sr-gsel button em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.sr-gsel button.on {
  border-color: color-mix(in srgb, var(--accent) 44%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, var(--surface-2));
}
.sr-gsel button.on svg {
  stroke: var(--accent);
}
.sr-gsel button.on b {
  color: var(--text);
}

.sr-conds {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sr-crow {
  display: grid;
  grid-template-columns: 26px 1fr 92px 1.1fr 26px;
  gap: 6px;
  align-items: center;
}
.sr-cjoin {
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
  text-align: center;
}
.sr-sel {
  position: relative;
  height: 34px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  display: flex;
  align-items: center;
  min-width: 0;
}
.sr-sel select {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  font-family: inherit;
  padding: 0 24px 0 10px;
  appearance: none;
  cursor: pointer;
}
.sr-sel select option {
  background: var(--panel);
  color: var(--text);
}
.sr-sel > svg {
  position: absolute;
  right: 7px;
  width: 12px;
  height: 12px;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
  pointer-events: none;
}
.sr-sel.narrow select {
  padding-left: 8px;
  font-size: 11.5px;
}
.sr-cval {
  height: 34px !important;
  border-radius: 9px !important;
}
.sr-cval input {
  font-family: var(--font-mono);
  font-size: 11.5px !important;
}
.sr-del {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-4);
  cursor: pointer;
}
.sr-del:hover {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 10%, transparent);
}
.sr-del svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.2;
}
.sr-addc {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px dashed var(--line-2);
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  cursor: pointer;
}
.sr-addc:hover {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}
.sr-addc svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.sr-actrow {
  display: grid;
  grid-template-columns: 1fr 1.2fr;
  gap: 8px;
}
.sr-unit {
  font-size: 10.5px;
  color: var(--text-4);
  flex: 0 0 auto;
  margin-left: 4px;
}
.sr-scope {
  margin-bottom: 2px;
}
.sr-sites {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 8px;
}
.sr-sites button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 27px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-3);
  font-size: 11px;
  cursor: pointer;
}
.sr-sites button i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px var(--text-4);
}
.sr-sites button.on {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, var(--surface-2));
  color: var(--text);
}
.sr-sites button.on i {
  background: var(--accent);
  box-shadow: none;
}

/* ---------- 删除 ---------- */
.sr-deltext {
  margin: 0 0 8px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--text-2);
}
.sr-deltext.sub {
  color: var(--text-3);
  font-size: 11.5px;
}

/* ---------- 模拟器 ---------- */
.sr-simbar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sr-simbar .sr-sel {
  width: 178px;
  flex: 0 0 auto;
}
.sr-scheme {
  width: 66px;
  flex: 0 0 auto;
  height: 34px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  cursor: pointer;
}
.sr-scheme.http {
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  color: var(--warn);
}
.sr-simpath {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: 9px;
  background: var(--surface-2);
}
.sr-simpath:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
.sr-simpath input {
  flex: 1;
  min-width: 0;
  width: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  padding: 0;
}
.sr-simpath input::placeholder {
  color: var(--text-4);
}
.sr-proto {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: var(--accent);
  padding: 2px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  flex: 0 0 auto;
}
.sr-simpath input {
  font-family: var(--font-mono);
  font-size: 12px !important;
}
.sr-samples {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  flex-wrap: wrap;
}
.sr-samples > span {
  font-size: 10.5px;
  color: var(--text-4);
}
.sr-samples button {
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-3);
  font-size: 10.5px;
  cursor: pointer;
}
.sr-samples button:hover {
  color: var(--text);
  border-color: var(--line-3);
  background: color-mix(in srgb, var(--text) 4%, transparent);
}

.sr-simout {
  margin-top: 16px;
}
.sr-final {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--ok) 22%, transparent);
  background: linear-gradient(110deg, color-mix(in srgb, var(--ok) 8%, var(--surface-2)), var(--surface-2) 70%);
  margin-bottom: 14px;
}
.sr-final.warn {
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
  background: linear-gradient(110deg, color-mix(in srgb, var(--warn) 8%, var(--surface-2)), var(--surface-2) 70%);
}
.sr-final.danger {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: linear-gradient(110deg, color-mix(in srgb, var(--danger) 8%, var(--surface-2)), var(--surface-2) 70%);
}
.sr-final.muted {
  border-color: var(--line);
  background: var(--surface-2);
}
.sr-final-k {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--text-4);
}
.sr-final-v {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 4px 0 3px;
}
.sr-final-v svg {
  width: 16px;
  height: 16px;
  stroke: var(--text-2);
  fill: none;
  stroke-width: 2;
}
.sr-final-v b {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.sr-final-d {
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.55;
}

.sr-steps {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}
.sr-step {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  opacity: 0.5;
}
.sr-step:last-child {
  border-bottom: 0;
}
.sr-step.hit {
  opacity: 1;
  background: color-mix(in srgb, var(--accent) 4%, var(--surface));
}
.sr-step.stop {
  background: color-mix(in srgb, var(--danger) 5%, var(--surface));
}
.sr-sn {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-4);
}
.sr-step.hit .sr-sn {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
}
.sr-st-main {
  min-width: 0;
}
.sr-st-main b {
  display: block;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sr-st-main span {
  display: block;
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
  margin-top: 1px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ---------- 响应式 ---------- */
@media (max-width: 1180px) {
  .sr-rule {
    grid-template-columns: 30px minmax(0, 1fr) 118px 36px;
    gap: 9px;
  }
  .sr-mx th em {
    display: none;
  }
}

@media (max-width: 900px) {
  .sr-bar {
    flex-wrap: wrap;
  }
  .sr-search {
    width: 100%;
    margin-left: 0;
  }
  .sr-rule {
    grid-template-columns: 28px minmax(0, 1fr) 96px 34px;
    gap: 8px;
    padding: 10px 10px 10px 0;
  }
  .sr-idx {
    padding-left: 10px;
  }
  .sr-gsel {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .sr-mx th span {
    max-width: 64px;
  }
}

@media (max-width: 720px) {
  .wide-only {
    display: none;
  }
}

@media (max-width: 640px) {
  .sr-alert {
    align-items: flex-start;
    flex-wrap: wrap;
    row-gap: 10px;
  }
  .sr-alert-t span {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .sr-alert-a {
    width: 100%;
    display: flex;
    justify-content: flex-end;
    margin-left: 0;
  }
  .sr-rule {
    grid-template-columns: 26px minmax(0, 1fr) 34px;
    grid-template-areas:
      'ico main sw'
      'ico side sw';
    row-gap: 7px;
  }
  .sr-idx {
    grid-area: ico;
    align-self: start;
    padding-left: 9px;
    padding-top: 2px;
  }
  .sr-main {
    grid-area: main;
  }
  .sr-side {
    grid-area: side;
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }
  .sr-switch {
    grid-area: sw;
    align-self: start;
  }
  .sr-flow {
    gap: 4px;
  }
  .sr-cond {
    font-size: 10px;
    padding: 1px 5px;
  }
  .sr-act {
    font-size: 10.5px;
  }
  .sr-arrow {
    width: 11px;
    height: 11px;
  }
  .sr-cover-t {
    font-size: 9.5px;
  }
  .sr-dots {
    gap: 2.5px;
  }
  .sr-dots i {
    width: 6px;
    height: 6px;
  }
  .sr-mx-scroll {
    overflow-x: auto;
  }
  .sr-mx {
    min-width: 620px;
  }
  .sr-crow {
    grid-template-columns: 22px minmax(0, 1fr) 26px;
    grid-template-areas:
      'join field del'
      'join op val';
    row-gap: 5px;
  }
  .sr-crow .sr-cjoin {
    grid-area: join;
    align-self: start;
    padding-top: 10px;
  }
  .sr-crow > .sr-sel:first-of-type {
    grid-area: field;
  }
  .sr-crow > .sr-sel.narrow {
    grid-area: op;
  }
  .sr-crow > .sr-cval {
    grid-area: val;
  }
  .sr-crow > .sr-del {
    grid-area: del;
    justify-self: end;
  }
  .sr-actrow {
    grid-template-columns: 1fr;
  }
  .sr-simbar {
    flex-wrap: wrap;
  }
  .sr-simbar .sr-sel {
    flex: 1 1 140px;
    width: auto;
  }
  .sr-simpath {
    flex: 1 1 100%;
    order: 3;
  }
  .sr-simbar > .btn-primary {
    flex: 1 1 100%;
    order: 4;
  }
}

@media (max-width: 380px) {
  .sr-dots {
    display: none;
  }
  .sr-gsel {
    grid-template-columns: 1fr;
  }
}
</style>
