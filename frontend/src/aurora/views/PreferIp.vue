<template>
  <section class="view is-active" data-view="optimize">
    <TopProgress :active="loading && loaded" />
    <div class="op-page">
      <div class="page-head">
        <div>
          <div class="eyebrow"><i />Records / Prefer IP</div>
          <h1>优选 IP</h1>
          <p>
            按全局间隔从数据源拉一批 IP，按线路写进解析记录。后端只保存任务配置、最近一次成功或失败与失败原因——不保存每条线路此刻写了哪些 IP、也没有延迟曲线，所以这一页只说任务与结果，不画测速图。
          </p>
        </div>
        <div class="page-actions">
          <AButton size="sm" :loading="loading" @click="load(true)"><RefreshOutline />刷新</AButton>
          <AButton size="sm" @click="openSettings"><SettingsOutline />数据源设置</AButton>
          <AButton size="sm" variant="primary" @click="openCreate()"><AddOutline />新建任务</AButton>
        </div>
      </div>

      <div v-if="firstLoading" class="op-brief op-brief--mirror" aria-busy="true" aria-label="正在加载优选任务结论">
        <span class="sk-b op-m-bico" />
        <div class="op-brief-t" style="flex: 1">
          <span class="sk-b op-m-btitle" />
          <span class="sk-b op-m-bsub" />
        </div>
        <span class="sk-b op-m-bbtn" />
      </div>
      <div v-else-if="brief" class="op-brief" :class="brief.tone">
        <div class="op-brief-ico">
          <CheckmarkCircleOutline v-if="brief.tone === 'calm'" />
          <AlertCircleOutline v-else />
        </div>
        <div class="op-brief-t">
          <b>{{ brief.title }}</b>
          <span>{{ brief.sub }}</span>
        </div>
        <button class="op-brief-go" @click="briefGo">
          {{ brief.cta }}
          <ChevronForwardOutline />
        </button>
      </div>

      <div class="kpi-row">
        <div class="kpi">
          <div class="l"><LayersOutline />生效中的任务</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b op-m-kpi" /><template v-else>{{ activeCount }}<small>/{{ tasks.length }}</small></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b op-m-kpid" /><template v-else>{{ pausedCount }} 条暂停 · {{ failedCount }} 条失败</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><AlertCircleOutline />最近一次失败</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b op-m-kpi" /><template v-else>{{ failedCount }}<small>条</small></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b op-m-kpid" /><template v-else>{{ failedCount ? (failed[0]?.errmsg || '后端没给失败原因').slice(0, 24) + '…' : '没有失败任务' }}</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><PulseOutline />更新间隔</div>
          <div class="v tnum">
            <span v-if="firstLoading" class="sk-b op-m-kpi" /><template v-else>{{ settings ? settings.min : '—' }}<small>分钟</small></template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b op-m-kpid" /><template v-else>全局共用，在「数据源设置」里改</template>
          </div>
        </div>
        <div class="kpi">
          <div class="l"><CloudOutline />数据源</div>
          <div class="v" style="font-size: 18px">
            <span v-if="firstLoading" class="sk-b op-m-kpi" /><template v-else>{{ apiMeta?.short || '—' }}</template>
          </div>
          <div class="d">
            <span v-if="firstLoading" class="sk-b op-m-kpid" /><template v-else>{{ keyStateText }} · 状态 {{ runState || '未知' }}</template>
          </div>
        </div>
      </div>

      <div class="op-split">
        <div class="op-main">
          <div class="op-bar">
            <div class="op-seg">
              <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">
                {{ f.label }}<em v-if="f.key === 'risk' && riskCount">{{ riskCount }}</em>
              </button>
            </div>
            <label class="op-search">
              <SearchOutline />
              <input v-model="kw" placeholder="域名 / 主机记录 / 备注 / 错误" />
              <button v-if="kw" class="op-search-x" @click="kw = ''"><CloseOutline /></button>
            </label>
          </div>

          <!-- 首屏镜像骨架：与真实任务卡同结构（名称 / 标签 / 解析记录与写入两行 / 右侧状态统计） -->
          <div v-if="firstLoading" class="op-list" aria-busy="true" aria-label="正在加载优选任务">
            <div v-for="i in 4" :key="i" class="op-item op-item--mirror">
              <div class="op-id">
                <div class="op-id-top"><span class="sk-b op-m-name" /></div>
                <div class="op-tags">
                  <span class="sk-b op-m-chip" /><span class="sk-b op-m-chip" /><span class="sk-b op-m-chip" /><span class="sk-b op-m-chip" />
                </div>
                <div class="op-id-sub"><span class="sk-b op-m-sub" /></div>
              </div>
              <div class="op-lines">
                <div class="op-line"><span class="sk-b op-m-k" /><span class="sk-b op-m-v" /></div>
                <div class="op-line"><span class="sk-b op-m-k" /><span class="sk-b op-m-v" /></div>
              </div>
              <div class="op-stat">
                <span class="sk-b op-m-state" />
                <span class="sk-b op-m-stat" />
                <span class="sk-b op-m-stat short" />
              </div>
            </div>
          </div>

          <div v-else-if="loadFailed" class="empty-state op-loaderr">
            <WarningOutline />
            <b>优选任务加载失败</b>
            <span>没有取到任务列表与数据源设置；已写入解析的 IP 不受影响，请检查网络或服务后重试。</span>
            <AButton size="sm" variant="primary" style="margin-top: 10px" :loading="loading" @click="load(true)"><RefreshOutline />重新加载</AButton>
          </div>

          <div v-else-if="!list.length" class="empty-state">
            <SpeedometerOutline />
            <b>{{ loaded ? '没有符合条件的任务' : '还没有优选任务' }}</b>
            <span>{{ loaded ? '换个筛选条件，或者清空搜索词。' : '把一条需要按解析线路写入优质 IP 的解析记录建成任务，之后按全局间隔自动更新。' }}</span>
            <AButton v-if="!loaded" size="sm" @click="openCreate()"><AddOutline />新建任务</AButton>
          </div>

          <div v-else class="op-list">
            <article
              v-for="t in list"
              :key="t.id"
              v-row
              class="op-item"
              :class="[`st-${stateOf(t)}`, { sel: selId === t.id }]"
              @click="selId = t.id"
            >
              <div class="op-id">
                <div class="op-id-top">
                  <b class="op-fqdn" :title="fqdnOf(t)">{{ fqdnOf(t) }}</b>
                </div>
                <div class="op-tags">
                  <span class="op-chip" :class="PROVIDERS[t.provider].tone">{{ PROVIDERS[t.provider].short }}</span>
                  <span class="op-chip muted">{{ MODE_META[t.mode].short }}</span>
                  <span class="op-chip muted">{{ ipKindText(t.ipKind) }}</span>
                  <span class="op-chip" :class="t.perLine === 1 ? 'warn' : 'muted'">{{ t.perLine }} 个/线</span>
                </div>
                <div class="op-id-sub">
                  <span>{{ t.active ? `每 ${fmtCycle(settings?.min ?? 30)}一轮` : '已暂停，不参与更新' }}</span>
                  <em>·</em>
                  <span>{{ t.updatetime ? agoOf(t.updatetime) + '更新' : '还没执行过' }}</span>
                </div>
              </div>

              <div class="op-lines">
                <div class="op-line">
                  <span class="op-line-k">解析记录</span>
                  <span class="op-line-ips">
                    <code class="op-code">{{ t.rr }}</code>
                    <span class="op-param-t">→ {{ t.domain }}</span>
                  </span>
                </div>
                <div class="op-line">
                  <span class="op-line-k">写入</span>
                  <span class="op-line-ips">
                    <span class="op-param-t">{{ ipKindText(t.ipKind) }} · 每线 {{ t.perLine }} 个 · TTL {{ t.ttl }}s</span>
                    <span v-if="t.remark" class="op-more">{{ t.remark }}</span>
                  </span>
                </div>
                <div v-if="stateOf(t) === 'failed'" class="op-line-empty">
                  <WarningOutline />
                  <span class="op-err-line">{{ t.errmsg || '后端没有给出失败原因' }}</span>
                </div>
              </div>

              <div class="op-stat">
                <div class="op-stat-row">
                  <b :class="STATE_META[stateOf(t)].tone">{{ STATE_META[stateOf(t)].label }}</b>
                </div>
                <div class="op-stat-sub">{{ providerLabel(t) }}</div>
                <div class="op-stat-next">{{ t.updatetime ? t.updatetime.slice(5, 16) : '尚未执行' }}</div>
              </div>
            </article>
          </div>
        </div>

        <aside class="op-side">
          <template v-if="firstLoading">
            <div v-for="n in 3" :key="n" class="card op-card op-card--mirror" aria-busy="true" aria-label="正在加载优选侧栏">
              <span class="sk-b op-m-sideh" />
              <span v-for="m in 3" :key="m" class="sk-b op-m-siderow" />
            </div>
          </template>
          <template v-else>
          <div class="card op-card">
            <div class="op-card-h">
              <b>数据源设置</b>
              <span>{{ apiMeta?.label || '未读取' }}</span>
            </div>
            <div class="op-kv">
              <div><span>接口类型</span><b>{{ apiMeta?.label || '—' }}</b></div>
              <div><span>更新间隔</span><b>{{ settings ? fmtCycle(settings.min) : '—' }}</b></div>
              <div><span>密钥</span><b>{{ settings ? keyStateText : '—' }}</b></div>
              <div><span>代理</span><b>{{ settings ? (settings.proxy ? '已配置' : '直连') : '—' }}</b></div>
            </div>
            <p class="op-card-note">{{ apiMeta?.note || '读取设置失败。' }}</p>
            <p v-if="balanceMsg" class="op-card-note op-balance">{{ balanceMsg }}</p>
            <div class="op-set-actions">
              <AButton size="sm" :disabled="busy || querying" @click="openSettings"><SettingsOutline />修改设置</AButton>
              <AButton size="sm" :loading="querying" :disabled="busy || querying" @click="queryBalance()"><CloudOutline />查余额</AButton>
            </div>
          </div>

          <div class="card op-card">
            <div class="op-card-h">
              <b>最近更新</b>
              <span>{{ recentTasks.length }} 条</span>
            </div>
            <div v-if="!recentTasks.length" class="op-empty-line">还没有任务执行过。</div>
            <div v-else class="op-runs">
              <button v-for="t in recentTasks" :key="t.id" class="op-runrow" @click="selId = t.id">
                <span class="op-rundot" :class="STATE_META[stateOf(t)].tone" />
                <span class="op-runname">{{ fqdnOf(t) }}</span>
                <span class="op-runtime" :title="t.updatetime || ''">{{ agoOf(t.updatetime) }}</span>
              </button>
            </div>
          </div>

          <div class="card op-card">
            <div class="op-card-h">
              <b>可添加的域名</b>
              <span>{{ domains.length }} 个</span>
            </div>
            <div v-if="!domains.length" class="op-empty-line">没有可选域名（CloudFlare 账户的域名不在列表里）。</div>
            <div v-else class="op-runs">
              <button v-for="d in domains.slice(0, 5)" :key="d.id" class="op-runrow" @click="openCreate(d)">
                <span class="op-rundot beat-m" />
                <span class="op-runname">{{ d.name }}</span>
                <span class="op-runtime">建任务</span>
              </button>
            </div>
            <p class="op-card-note">来自 /api/optimize/domains，已排除 CloudFlare 账户的域名。</p>
          </div>
          </template>
        </aside>
      </div>
    </div>

    <!-- 抽屉：任务详情 -->
    <AuroraDrawer
      v-if="sel"
      :show="true"
      size="lg"
      :meta="`#${sel.id}`"
      :title="fqdnOf(sel)"
      :subtitle="`${ipKindText(sel.ipKind)} · 每线 ${sel.perLine} 个 · TTL ${sel.ttl}s`"
      :tone="STATE_META[stateOf(sel)].tone"
      @update:show="(v: boolean) => !v && (selId = null)"
    >
      <template #icon><SpeedometerOutline /></template>
      <template #tags>
        <span class="op-chip" :class="STATE_META[stateOf(sel)].tone">{{ STATE_META[stateOf(sel)].label }}</span>
        <span class="op-chip" :class="PROVIDERS[sel.provider].tone">{{ PROVIDERS[sel.provider].label }}</span>
        <span class="op-chip muted">{{ MODE_META[sel.mode].label }}</span>
      </template>

      <div class="op-dbody">
        <div v-if="stateOf(sel) === 'failed'" class="op-alert">
          <WarningOutline />
          <div>
            <b>最近一次执行失败</b>
            <p>{{ sel.errmsg || '后端没有给出失败原因' }}</p>
            <p class="op-alert-hint">失败时不会写入新 IP，记录里保持上一次成功的样子；修好原因后点「立即执行」。</p>
          </div>
        </div>

        <div v-if="stateOf(sel) === 'ok'" class="op-ok-note">
          <CheckmarkCircleOutline />
          <span>最近一次执行成功：{{ sel.updatetime || '—' }}（{{ agoOf(sel.updatetime) }}）</span>
        </div>

        <section class="op-sec">
          <h4>任务参数<em>来自 optimizeip 表</em></h4>
          <div class="op-facts">
            <div><span>域名</span><b>{{ sel.domain || '—' }}</b></div>
            <div><span>主机记录</span><b><code>{{ sel.rr }}</code></b></div>
            <div><span>CDN 厂商</span><b>{{ PROVIDERS[sel.provider].label }}</b></div>
            <div><span>解析线路模式</span><b>{{ MODE_META[sel.mode].label }}</b></div>
            <div><span>IP 类型</span><b>{{ ipKindText(sel.ipKind) }}</b></div>
            <div><span>每线数量</span><b>{{ sel.perLine }} 个</b></div>
            <div><span>TTL</span><b>{{ sel.ttl }} 秒</b></div>
            <div><span>全局更新间隔</span><b>{{ settings ? fmtCycle(settings.min) : '—' }}</b></div>
            <div><span>添加时间</span><b>{{ sel.addtime || '—' }}</b></div>
          </div>
          <p class="op-sec-note">{{ MODE_META[sel.mode].desc }}</p>
          <p v-if="sel.remark" class="op-sec-note">备注：{{ sel.remark }}</p>
        </section>

        <section class="op-sec">
          <h4>近 7 天执行<em>来自任务健康度（按天汇总）</em></h4>
          <div v-if="selBeat" class="op-beats">
            <div v-for="(ch, i) in selBeat.code" :key="i" class="op-beat" :class="beatTone(ch)" :title="selBeat.times[i] || BEAT_LABEL[ch]">
              <b>{{ (health?.days?.[i] || '').slice(-5) }}</b>
              <span>{{ BEAT_LABEL[ch] || ch }}</span>
            </div>
          </div>
          <p v-else class="op-sec-note">这个任务还没有健康度记录。</p>
        </section>

        <section class="op-sec">
          <h4>执行时会做什么</h4>
          <ul class="op-bullets">
            <li>按 <code>cdn_type={{ PROVIDERS[sel.provider].cdnType }}</code> 从数据源取 IP，按 <code>ip_type={{ sel.ipRaw }}</code> 逐个类型写入。</li>
            <li>每条线路保留最多 {{ sel.perLine }} 条 A / AAAA 记录，多出的删除、缺的补上；同线路上的 CNAME 会先被删除。</li>
            <li>调度器按全局设置的 {{ settings ? fmtCycle(settings.min) : '—' }} 巡检一轮；「立即执行」走同一套逻辑，失败会写 <code>status=2</code> 与 <code>errmsg</code>。</li>
          </ul>
        </section>
      </div>

      <template #foot>
        <AButton size="sm" variant="danger" :disabled="busy || !!actBusy" @click="askDelete(sel)"><TrashOutline />删除</AButton>
        <span class="op-foot-gap" />
        <AButton size="sm" :disabled="busy || !!actBusy" @click="openEdit(sel)"><CreateOutline />编辑</AButton>
        <AButton size="sm" :loading="actBusy === 'toggle'" :disabled="busy || !!actBusy" @click="toggle(sel)">
          <PlayOutline v-if="!sel.active" />
          <PauseOutline v-else />
          {{ sel.active ? '暂停' : '启用' }}
        </AButton>
        <AButton size="sm" variant="primary" :loading="actBusy === 'run'" :disabled="busy || !!actBusy" @click="runTask(sel)">
          <RefreshOutline />立即执行
        </AButton>
      </template>
    </AuroraDrawer>

    <!-- 删除确认 -->
    <AppModal
      v-if="deleting"
      title="删除这条优选任务？"
      subtitle="只删任务，记录里现有的 IP 留在原地"
      :icon="TrashOutline"
      tone="danger"
      size="sm"
      :busy="busy"
      @close="deleting = null"
    >
      <p class="op-confirm-text">
        {{ fqdnOf(deleting) }} 不会再自动更新。已经写入解析记录的 IP 不会被清理——要改得去「域名」里手动处理。
      </p>
      <template #foot>
        <span class="left" />
        <AButton :disabled="busy" @click="deleting = null">取消</AButton>
        <AButton variant="danger" :loading="busy" :disabled="busy" @click="doDelete">删除任务</AButton>
      </template>
    </AppModal>

    <!-- 新建 / 编辑 -->
    <AppModal
      v-if="formOpen"
      :title="form.id ? '编辑优选任务' : '新建优选任务'"
      subtitle="按全局间隔从数据源取 IP，写进这条解析记录的对应解析线路"
      :icon="SpeedometerOutline"
      :busy="busy"
      @close="formOpen = false"
    >
      <div class="op-form">
        <div class="op-row">
          <label class="op-field">
            <span>域名</span>
            <select v-model.number="form.did">
              <option value="" disabled>选择域名</option>
              <option v-for="d in domainOptions" :key="d.id" :value="d.id">{{ d.name }}</option>
            </select>
          </label>
          <label class="op-field">
            <span>主机记录</span>
            <input v-model="form.rr" placeholder="@ 或子域名，例如 cdn" />
          </label>
        </div>

        <div class="op-field">
          <span>CDN 厂商</span>
          <div class="op-seg full">
            <button v-for="p in PROVIDER_LIST" :key="p" :class="{ on: form.provider === p }" @click="form.provider = p">
              {{ PROVIDERS[p].label }}
            </button>
          </div>
        </div>

        <div class="op-field">
          <span>解析线路模式</span>
          <div class="op-seg full">
            <button :class="{ on: form.mode === 'tri' }" @click="form.mode = 'tri'">三网分开</button>
            <button :class="{ on: form.mode === 'default' }" @click="form.mode = 'default'">默认线路承载</button>
          </div>
          <em>{{ MODE_META[form.mode].desc }}</em>
        </div>

        <div class="op-field">
          <span>IP 类型</span>
          <div class="op-seg full">
            <button v-for="k in IP_KINDS" :key="k" :class="{ on: form.ipKind === k }" @click="form.ipKind = k">
              {{ IP_KIND_META[k].label }}
            </button>
          </div>
        </div>

        <div class="op-row">
          <label class="op-field">
            <span>每线 IP 数</span>
            <input v-model.number="form.perLine" type="number" min="1" max="50" />
          </label>
          <label class="op-field">
            <span>TTL（秒）</span>
            <input v-model.number="form.ttl" type="number" min="1" max="604800" />
          </label>
        </div>

        <label class="op-field">
          <span>备注</span>
          <input v-model="form.remark" placeholder="可留空，例如「大促活动页」" />
        </label>

        <p class="op-form-note">更新间隔由「数据源设置」统一控制，当前每 {{ settings ? fmtCycle(settings.min) : '—' }} 一轮。</p>
        <p v-if="formWarn" class="op-warn"><WarningOutline />{{ formWarn }}</p>
        <p v-if="touched && formError" class="op-err">{{ formError }}</p>
      </div>

      <template #foot>
        <span class="left" />
        <AButton :disabled="busy" @click="formOpen = false">取消</AButton>
        <AButton variant="primary" :loading="busy" :disabled="busy" @click="save">{{ form.id ? '保存' : '创建任务' }}</AButton>
      </template>
    </AppModal>

    <!-- 数据源设置 -->
    <AuroraDrawer
      v-if="setOpen"
      :show="true"
      size="md"
      title="数据源设置"
      subtitle="修改后对本页所有任务生效"
      @update:show="(v: boolean) => !v && (setOpen = false)"
      :busy="busy">
      <template #icon><CloudOutline /></template>
      <div class="op-form op-setform">
        <div class="op-field">
          <span>接口类型</span>
          <div class="op-seg full">
            <button v-for="k in API_LIST" :key="k" :class="{ on: sForm.api === k }" @click="sForm.api = k">
              {{ API_META[k].label }}
            </button>
          </div>
          <em>{{ API_META[sForm.api]?.note }}</em>
        </div>

        <label class="op-field">
          <span>密钥{{ API_META[sForm.api]?.needsKey ? '' : '（当前接口不需要）' }}</span>
          <input v-model="sForm.key" :disabled="!API_META[sForm.api]?.needsKey" placeholder="粘贴数据源密钥" autocomplete="off" />
          <em>接口只回显掩码；不改就保持原样，清空会删掉已保存的密钥。</em>
        </label>

        <label class="op-field">
          <span>代理地址（可选）</span>
          <input v-model="sForm.proxy" placeholder="http://user:pass@host:port" autocomplete="off" />
          <em>支持 http / https；含账号密码时回显掩码，保持掩码表示沿用原值。</em>
        </label>

        <label class="op-field">
          <span>最小更新间隔（分钟）</span>
          <input v-model.number="sForm.min" type="number" min="10" max="10080" />
          <em>全局共用，范围 10–10080 分钟。改完之后所有任务按新的间隔巡检。</em>
        </label>

        <p v-if="sBalance" class="op-balance-note">{{ sBalance }}</p>
        <p v-if="sTouched && sError" class="op-err">{{ sError }}</p>
      </div>

      <template #foot>
        <AButton size="sm" :loading="querying" :disabled="busy || querying" @click="queryBalance(true)"><CloudOutline />查询余额</AButton>
        <span class="op-foot-gap" />
        <AButton size="sm" :disabled="busy || querying" @click="setOpen = false">取消</AButton>
        <AButton variant="primary" size="sm" :loading="busy" :disabled="busy || querying" @click="saveSettings">保存设置</AButton>
      </template>
    </AuroraDrawer>

  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  AddOutline,
  AlertCircleOutline,
  CheckmarkCircleOutline,
  ChevronForwardOutline,
  CloseOutline,
  CloudOutline,
  CreateOutline,
  LayersOutline,
  PauseOutline,
  PlayOutline,
  PulseOutline,
  RefreshOutline,
  SearchOutline,
  SettingsOutline,
  SpeedometerOutline,
  TrashOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import { toast as appToast } from '../toast';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import { vRow } from '../a11y';
import {
  API_LIST,
  API_META,
  IP_KIND_META,
  MODE_META,
  PROVIDERS,
  PROVIDER_LIST,
  STATE_META,
  agoOf,
  briefOf,
  fmtCycle,
  ipKindText,
  parseStamp,
  settingsFromData,
  sortTasks,
  stateOf,
  taskFromRow,
  type IpKind,
  type LineMode,
  type OptSettings,
  type OptTask,
  type ProviderKey,
  type TaskState,
} from '../optimize';

type Beat = { code: string; times: string[] };
type Health = { days: string[]; beats: Record<string, Beat> } | null;

const loading = ref(true);
const loaded = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loaded.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !tasks.value.length && !firstLoading.value);
const busy = ref(false);
const actBusy = ref<'run' | 'toggle' | null>(null);
const querying = ref(false);
const tasks = ref<OptTask[]>([]);
const settings = ref<OptSettings | null>(null);
const health = ref<Health>(null);
const runState = ref('');
const domains = ref<{ id: number; name: string }[]>([]);
const balanceMsg = ref('');
const filter = ref<'all' | 'risk' | 'ok' | 'paused'>('all');
const kw = ref('');
const selId = ref<number | null>(null);
const deleting = ref<OptTask | null>(null);
const formOpen = ref(false);
const setOpen = ref(false);

const FILTERS = [
  { key: 'all' as const, label: '全部' },
  { key: 'risk' as const, label: '要处理' },
  { key: 'ok' as const, label: '正常' },
  { key: 'paused' as const, label: '已暂停' },
];

const IP_KINDS: IpKind[] = ['v4', 'v6', 'both'];

const form = ref({
  id: 0,
  did: '' as number | '',
  domain: '',
  rr: '',
  provider: 'cloudflare' as ProviderKey,
  mode: 'tri' as LineMode,
  ipKind: 'v4' as IpKind,
  perLine: 2,
  ttl: 60,
  remark: '',
});
const touched = ref(false);

const sForm = ref({ api: '0', key: '', proxy: '', min: 30 });
const sBalance = ref('');
const sTouched = ref(false);
const sError = ref('');

const BEAT_LABEL: Record<string, string> = {
  s: '成功', p: '部分成功', f: '失败', m: '今天还没执行', '-': '当时没在运行', '?': '没有记录',
};

const apiMeta = computed(() => API_META[settings.value?.api || '0'] || API_META['0']);
const keyStateText = computed(() => {
  if (!settings.value) return '—';
  if (!apiMeta.value.needsKey) return '无需密钥';
  return settings.value.key ? '已配置' : '未配置';
});

const failed = computed(() => tasks.value.filter((t) => stateOf(t) === 'failed'));
const activeCount = computed(() => tasks.value.filter((t) => t.active).length);
const pausedCount = computed(() => tasks.value.filter((t) => !t.active).length);
const failedCount = computed(() => failed.value.length);
const riskCount = computed(() => tasks.value.filter((t) => stateOf(t) === 'failed' || stateOf(t) === 'idle').length);

const list = computed(() => {
  let arr = tasks.value;
  if (filter.value === 'risk') arr = arr.filter((t) => stateOf(t) === 'failed' || stateOf(t) === 'idle');
  if (filter.value === 'ok') arr = arr.filter((t) => stateOf(t) === 'ok');
  if (filter.value === 'paused') arr = arr.filter((t) => !t.active);
  const k = kw.value.trim().toLowerCase();
  if (k) {
    arr = arr.filter((t) =>
      `${t.fqdn} ${t.rr} ${t.remark} ${t.errmsg} ${PROVIDERS[t.provider].label}`.toLowerCase().includes(k),
    );
  }
  return sortTasks(arr);
});

const recentTasks = computed(() =>
  tasks.value
    .filter((t) => parseStamp(t.updatetime) > 0)
    .slice()
    .sort((a, b) => parseStamp(b.updatetime) - parseStamp(a.updatetime))
    .slice(0, 4),
);

const brief = computed(() => briefOf(tasks.value, settings.value));
const sel = computed<OptTask | null>(() => tasks.value.find((t) => t.id === selId.value) || null);
const selBeat = computed<Beat | null>(() => {
  if (!sel.value) return null;
  return health.value?.beats?.[`optimize-${sel.value.id}`] || null;
});

const domainOptions = computed(() => {
  const arr = domains.value.slice();
  if (form.value.id && form.value.did && !arr.some((d) => d.id === Number(form.value.did))) {
    arr.unshift({ id: Number(form.value.did), name: form.value.domain || `域名 #${form.value.did}` });
  }
  return arr;
});

const formError = computed(() => {
  const f = form.value;
  if (!f.did) return '先选一个域名。';
  if (!f.rr.trim()) return '主机记录不能为空（根域名填 @）。';
  if (!Number.isInteger(Number(f.perLine)) || Number(f.perLine) < 1 || Number(f.perLine) > 50) return '每线 IP 数必须是 1-50 之间的整数。';
  if (!Number.isInteger(Number(f.ttl)) || Number(f.ttl) < 1 || Number(f.ttl) > 604800) return 'TTL 必须是 1-604800 之间的整数。';
  return '';
});
const formOk = computed(() => !formError.value);

const formWarn = computed(() => {
  const f = form.value;
  const api = settings.value?.api || '0';
  const notes: string[] = [];
  if ((api === '1' || api === '2') && f.provider !== 'cloudflare') {
    notes.push(`${API_META[api].label} 只支持 CloudFlare，当前选的 ${PROVIDERS[f.provider].label} 会在执行时失败。`);
  }
  if (api === '2' && f.ipKind !== 'v4') {
    notes.push('xingpingcn.top 不支持 IPv6，选择 IPv6 会在执行时失败。');
  }
  return notes.join(' ');
});

const sErrorComputed = computed(() => {
  const m = Number(sForm.value.min);
  if (!Number.isInteger(m) || m < 10 || m > 10080) return '最小更新间隔需为 10-10080 分钟之间的整数。';
  return '';
});

function providerLabel(t: OptTask): string {
  return PROVIDERS[t.provider].label;
}
function fqdnOf(t: OptTask): string {
  return t.fqdn;
}
function beatTone(ch: string): string {
  if (ch === 'f') return 'beat-f';
  if (ch === 'p') return 'beat-p';
  if (ch === 's') return 'beat-s';
  if (ch === 'm') return 'beat-m';
  return 'beat-x';
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loaded.value) loadError.value = false;
  try {
    const [tr, sr, st, hr, dr] = await Promise.all([
      api<any>('GET', '/optimize/tasks', { limit: 100, offset: 0 }, { cache: false, force }),
      api<any>('GET', '/optimize/settings', undefined, { cache: false }).catch(() => null),
      api<any>('GET', '/optimize/status', undefined, { cache: false }).catch(() => null),
      api<any>('GET', '/tasks/health', undefined, { cache: false }).catch(() => null),
      api<any>('GET', '/optimize/domains', undefined, { cache: false }).catch(() => null),
    ]);
    if (tr?.code !== 0) throw new Error(tr?.msg || '拉取优选任务失败');
    tasks.value = (tr.data?.list || []).map(taskFromRow);
    settings.value = sr?.code === 0 ? settingsFromData(sr.data) : null;
    runState.value = st?.code === 0 ? String(st.data || '') : '';
    health.value = hr?.code === 0 ? hr.data : null;
    domains.value = dr?.code === 0 ? (dr.data || []).map((d: any) => ({ id: Number(d.id), name: String(d.name) })) : [];
    loaded.value = true;
    loadError.value = false;
    if (selId.value && !tasks.value.some((t) => t.id === selId.value)) selId.value = null;
  } catch (e: any) {
    if (!loaded.value) {
      loadError.value = true;
      tasks.value = [];
      settings.value = null;
      health.value = null;
    } else {
      appToast.error('刷新失败，当前显示的是上一次的优选任务');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}
function briefGo() {
  const b = brief.value;
  if (!b) return;
  if (b.focus === 'settings') return openSettings();
  if (typeof b.focus === 'number') {
    selId.value = b.focus;
    return;
  }
  if (b.cta === '新建任务') return openCreate();
  filter.value = 'paused';
}

/* ---------- 动作 ---------- */
async function runTask(t: OptTask) {
  if (actBusy.value || busy.value) return;
  actBusy.value = 'run';
  try {
    const res: any = await api('POST', `/optimize/tasks/${t.id}/run`, {});
    if (res?.code !== 0) {
      appToast.error(res?.msg || '执行失败');
      return;
    }
    appToast.ok(res?.msg || '已执行');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '执行失败');
  } finally {
    actBusy.value = null;
  }
}

async function toggle(t: OptTask) {
  if (actBusy.value || busy.value) return;
  actBusy.value = 'toggle';
  try {
    const res: any = await api('POST', `/optimize/tasks/${t.id}/active`, { active: t.active ? 0 : 1 });
    if (res?.code !== 0) {
      appToast.error(res?.msg || '操作失败');
      return;
    }
    appToast.ok(t.active ? '已暂停，不参与自动更新' : '已启用');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '操作失败');
  } finally {
    actBusy.value = null;
  }
}

function askDelete(t: OptTask) {
  deleting.value = t;
}
async function doDelete() {
  if (!deleting.value || busy.value) return;
  busy.value = true;
  try {
    const res: any = await api('DELETE', `/optimize/tasks/${deleting.value.id}`);
    if (res?.code !== 0) {
      appToast.error(res?.msg || '删除失败');
      return;
    }
    deleting.value = null;
    selId.value = null;
    appToast.ok('已删除任务');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '删除失败');
  } finally {
    busy.value = false;
  }
}

/* ---------- 新建 / 编辑 ---------- */
async function openCreate(d?: { id: number; name: string }) {
  form.value = {
    id: 0,
    did: d?.id || domains.value[0]?.id || '',
    domain: d?.name || domains.value[0]?.name || '',
    rr: '',
    provider: 'cloudflare',
    mode: 'tri',
    ipKind: 'v4',
    perLine: 2,
    ttl: 60,
    remark: '',
  };
  touched.value = false;
  formOpen.value = true;
}

function openEdit(t: OptTask) {
  form.value = {
    id: t.id,
    did: t.did,
    domain: t.domain,
    rr: t.rr,
    provider: t.provider,
    mode: t.mode,
    ipKind: t.ipKind,
    perLine: t.perLine,
    ttl: t.ttl,
    remark: t.remark,
  };
  touched.value = false;
  formOpen.value = true;
}

async function save() {
  touched.value = true;
  if (!formOk.value) return;
  const f = form.value;
  busy.value = true;
  try {
    const body = {
      did: Number(f.did),
      rr: f.rr.trim(),
      type: f.mode === 'default' ? 1 : 0,
      ip_type: IP_KIND_META[f.ipKind].value,
      cdn_type: PROVIDERS[f.provider].cdnType,
      recordnum: Number(f.perLine),
      ttl: Number(f.ttl),
      remark: f.remark.trim(),
    };
    const res: any = f.id
      ? await api('PUT', `/optimize/tasks/${f.id}`, body)
      : await api('POST', '/optimize/tasks', body);
    if (res?.code !== 0) {
      appToast.error(res?.msg || '保存失败');
      return;
    }
    formOpen.value = false;
    appToast.ok(res.msg || '已保存');
    await load(true);
  } catch (e: any) {
    appToast.error(e?.message || '保存失败');
  } finally {
    busy.value = false;
  }
}

/* ---------- 数据源设置 ---------- */
function openSettings() {
  const s = settings.value;
  sForm.value = {
    api: s?.api || '0',
    key: s?.key || '',
    proxy: s?.proxy || '',
    min: s?.min || 30,
  };
  sBalance.value = '';
  sTouched.value = false;
  sError.value = '';
  setOpen.value = true;
}

async function queryBalance(fromDrawer = false) {
  if (querying.value || busy.value) return;
  const apiKey = fromDrawer ? sForm.value.api : settings.value?.api || '0';
  const meta = API_META[apiKey] || API_META['0'];
  // 免费接口没有积分可查；后端 queryapi 要求先有密钥才走到 getLicense，所以这里直接给结论，不硬触发 400
  if (!meta.needsKey) {
    const msg = `${meta.label} 接口免费使用，无需密钥，无积分限制`;
    if (fromDrawer) sBalance.value = msg;
    else {
      balanceMsg.value = msg;
      appToast.info(msg);
    }
    return;
  }
  querying.value = true;
  try {
    const apiVal = Number(apiKey);
    const keyVal = fromDrawer ? sForm.value.key : settings.value?.key || '';
    const res: any = await api('POST', '/optimize/queryapi', { optimize_ip_api: apiVal, optimize_ip_key: keyVal });
    const msg = res?.msg || (res?.code === 0 ? '查询完成' : '查询失败');
    if (fromDrawer) sBalance.value = msg;
    else {
      balanceMsg.value = msg;
      if (res?.code === 0) appToast.ok(msg);
      else appToast.warn(msg);
    }
  } catch (e: any) {
    const msg = e?.message || '查询失败';
    if (fromDrawer) sBalance.value = msg;
    else appToast.error(msg);
  } finally {
    querying.value = false;
  }
}

async function saveSettings() {
  if (busy.value || querying.value) return;
  sTouched.value = true;
  sError.value = sErrorComputed.value;
  if (sError.value) return;
  busy.value = true;
  try {
    const body = {
      optimize_ip_api: sForm.value.api,
      optimize_ip_key: sForm.value.key,
      optimize_ip_proxy: sForm.value.proxy,
      optimize_ip_min: Number(sForm.value.min),
    };
    const res: any = await api('POST', '/optimize/settings', body);
    if (res?.code !== 0) {
      sError.value = res?.msg || '保存失败';
      appToast.error(sError.value);
      return;
    }
    setOpen.value = false;
    appToast.ok('数据源设置已保存');
    await load(true);
  } catch (e: any) {
    sError.value = e?.message || '保存失败';
    appToast.error(sError.value);
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.op-page {
  padding-bottom: 8px;
}

/* ---------------- 结论带 ---------------- */
.op-brief {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
  border-radius: var(--r-md);
  border: 1px solid color-mix(in srgb, var(--ok) 26%, transparent);
  background: color-mix(in srgb, var(--ok) 6%, var(--surface));
}
.op-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: color-mix(in srgb, var(--warn) 7%, var(--surface));
}
.op-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, var(--surface));
}
.op-brief-ico {
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: color-mix(in srgb, var(--ok) 14%, transparent);
}
.op-brief.warn .op-brief-ico {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
}
.op-brief.danger .op-brief-ico {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}
.op-brief-ico svg {
  width: 15px;
  height: 15px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
}
.op-brief.warn .op-brief-ico svg {
  stroke: var(--warn);
}
.op-brief.danger .op-brief-ico svg {
  stroke: var(--danger);
}
.op-brief-t {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.op-brief-t b {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.op-brief-t span {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-3);
}
.op-brief-go {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 5px 9px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 11px;
  color: var(--text-2);
  cursor: pointer;
}
.op-brief-go:hover {
  color: var(--text);
  border-color: var(--line-3);
}
.op-brief-go svg {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}

/* ---------------- 布局 ---------------- */
.op-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 286px;
  gap: 16px;
  align-items: start;
}
.op-main {
  min-width: 0;
}

.op-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.op-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.op-seg button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  font-size: 11.5px;
  color: var(--text-3);
  cursor: pointer;
  white-space: nowrap;
}
.op-seg button:hover {
  color: var(--text);
}
.op-seg button.on {
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.18);
}
.op-seg em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 0 4px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  color: var(--danger);
}
.op-seg.full {
  display: flex;
  width: 100%;
}
.op-seg.full button {
  flex: 1;
  justify-content: center;
  padding: 6px 8px;
}

.op-search {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  height: 30px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.op-search svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: var(--text-4);
  fill: none;
  stroke-width: 2;
}
.op-search input {
  width: 150px;
  border: 0;
  background: transparent;
  font-size: 11.5px;
  color: var(--text);
  outline: none;
}
.op-search input::placeholder {
  color: var(--text-4);
}
.op-search-x {
  border: 0;
  background: transparent;
  padding: 0;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.op-search-x svg {
  width: 11px;
  height: 11px;
}

/* ---------------- 列表 ---------------- */
.op-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.op-item {
  display: grid;
  grid-template-columns: 196px minmax(0, 1fr) 112px;
  gap: 14px;
  align-items: center;
  padding: 11px 13px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-1) ease, background var(--dur-1) ease;
}
.op-item:hover {
  border-color: var(--line-3);
  background: var(--surface-2);
}
.op-item.sel {
  border-color: color-mix(in srgb, var(--accent) 42%, transparent);
}
.op-item.st-failed {
  border-left: 2px solid color-mix(in srgb, var(--danger) 60%, transparent);
}
.op-item.st-slow {
  border-left: 2px solid color-mix(in srgb, var(--warn) 60%, transparent);
}
.op-item.st-paused {
  opacity: 0.66;
}

.op-id {
  min-width: 0;
}
.op-id-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.op-fqdn {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.op-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}
.op-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 5px;
  font-size: 9.5px;
  font-family: var(--font-mono);
  letter-spacing: 0.02em;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text-3);
  white-space: nowrap;
}
.op-chip.warn {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.op-chip.violet {
  background: color-mix(in srgb, var(--violet) 15%, transparent);
  color: var(--violet);
}
.op-chip.info {
  background: color-mix(in srgb, var(--info) 14%, transparent);
  color: var(--info);
}
.op-chip.ok {
  background: color-mix(in srgb, var(--ok) 13%, transparent);
  color: var(--ok);
}
.op-chip.danger {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
  color: var(--danger);
}
.op-chip.muted {
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-3);
}
.op-id-sub {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 5px;
  font-size: 9.5px;
  color: var(--text-4);
}
.op-id-sub em {
  font-style: normal;
  opacity: 0.6;
}
.op-stale {
  color: color-mix(in srgb, var(--danger) 82%, var(--text-3));
}

.op-lines {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.op-line-empty {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  color: var(--danger);
}
.op-line-empty svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
}
.op-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.op-line-k {
  flex: 0 0 auto;
  width: 26px;
  font-size: 9.5px;
  color: var(--text-4);
  letter-spacing: 0.04em;
}
.op-line-k.info {
  color: color-mix(in srgb, var(--info) 78%, var(--text));
}
.op-line-k.violet {
  color: color-mix(in srgb, var(--violet) 78%, var(--text));
}
.op-line-k.ok {
  color: color-mix(in srgb, var(--ok) 74%, var(--text));
}
.op-line-ips {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
.op-ip {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}
.op-ip code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-2);
  letter-spacing: -0.01em;
  white-space: nowrap;
}
.op-ip em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  margin-left: 3px;
  padding: 0 3px;
  border-radius: 4px;
  line-height: 1.5;
}
.op-ip em small {
  font-size: 7.5px;
  opacity: 0.72;
}
.op-ip em.ok {
  color: color-mix(in srgb, var(--ok) 62%, var(--text-2));
}
.op-ip em.warn {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 13%, transparent);
}
.op-ip em.danger {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 15%, transparent);
}
.op-ip.none {
  font-size: 10px;
  color: var(--danger);
  font-style: normal;
}
.op-ip.none::before {
  content: '';
}
.op-dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--text-4);
  margin: 0 2px;
  align-self: center;
  opacity: 0.55;
}
.op-more {
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}

.op-stat {
  min-width: 0;
  text-align: right;
}
.op-stat-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
}
.op-stat-row b {
  font-family: var(--font-mono);
  font-size: 12.5px;
  font-weight: 500;
  letter-spacing: -0.02em;
}
.op-stat-row b small {
  font-size: 9px;
  color: var(--text-4);
  margin-left: 1px;
}
.op-stat-row b.ok {
  color: color-mix(in srgb, var(--ok) 70%, var(--text));
}
.op-stat-row b.warn {
  color: var(--warn);
}
.op-stat-row b.danger {
  color: var(--danger);
}
.op-spark {
  width: 52px;
  height: 18px;
  flex: 0 0 auto;
  overflow: visible;
}
.op-spark polyline {
  fill: none;
  stroke: color-mix(in srgb, var(--text-4) 70%, transparent);
  stroke-width: 1.2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.op-stat-sub {
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--text-4);
}
.op-fail {
  color: var(--danger);
}
.op-stat-next {
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--text-3);
}

.op-skel {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 14px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface);
}

/* ---------------- 右栏 ---------------- */
.op-side {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.op-card {
  padding: 13px 14px;
}
.op-card-h {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.op-card-h b {
  font-size: 11.5px;
  font-weight: 600;
}
.op-card-h span {
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.op-card-note {
  margin: 9px 0 0;
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-4);
}

.op-src {
  padding: 8px 0;
  border-top: 1px solid var(--line-2);
}
.op-src:first-of-type {
  border-top: 0;
  padding-top: 0;
}
.op-src-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.op-src-top b {
  font-size: 11px;
  font-weight: 500;
}
.op-src-top span {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
}
.op-src-top span.warn {
  color: var(--warn);
}
.op-src-top span.danger {
  color: var(--danger);
}
.op-src-bar {
  height: 3px;
  margin: 6px 0 5px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  overflow: hidden;
}
.op-src-bar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: color-mix(in srgb, var(--ok) 62%, transparent);
}
.op-src-bar i.warn {
  background: color-mix(in srgb, var(--warn) 66%, transparent);
}
.op-src-bar i.danger {
  background: color-mix(in srgb, var(--danger) 66%, transparent);
}
.op-src-note {
  font-size: 9px;
  line-height: 1.5;
  color: var(--text-4);
}
.op-src-note em {
  font-style: normal;
  color: var(--text-3);
  margin-left: 4px;
}

.op-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 54px;
  margin-top: 2px;
}
.op-bars i {
  flex: 1;
  min-width: 0;
  border-radius: 2px 2px 0 0;
  background: color-mix(in srgb, var(--accent) 42%, transparent);
}
.op-bars i.hot {
  background: color-mix(in srgb, var(--warn) 62%, transparent);
}
.op-bars i.bad {
  background: color-mix(in srgb, var(--danger) 66%, transparent);
}
.op-bars-x {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  font-size: 8.5px;
  color: var(--text-4);
}

.op-cand {
  display: block;
  width: 100%;
  text-align: left;
  padding: 8px;
  margin-bottom: 6px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: transparent;
  cursor: pointer;
}
.op-cand:hover {
  border-color: var(--line-3);
  background: var(--surface-2);
}
.op-cand:last-child {
  margin-bottom: 0;
}
.op-cand-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.op-cand-top b {
  font-size: 11px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.op-cand p {
  margin: 3px 0 0;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}

/* ---------------- 抽屉 ---------------- */
/* 头部交给 AuroraDrawer，这里只留内容块 */

.op-alert {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 12px;
  margin-bottom: 14px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.op-alert svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--danger);
  fill: none;
  stroke-width: 2;
  margin-top: 2px;
}
.op-alert b {
  font-size: 12px;
  display: block;
}
.op-alert p {
  margin: 4px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-2);
  font-family: var(--font-mono);
}
.op-alert p.op-alert-hint {
  font-family: var(--font-ui);
  color: var(--text-3);
  margin-top: 6px;
}

.op-ok-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 11px;
  margin-bottom: 14px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--ok) 22%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, transparent);
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-2);
}
.op-ok-note svg {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
}

.op-sec {
  margin-bottom: 18px;
}
.op-sec h4 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.op-sec h4 em {
  font-style: normal;
  font-size: 9.5px;
  font-weight: 400;
  color: var(--text-4);
  margin-left: auto;
}
.op-sec-note {
  margin: 7px 0 0;
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.op-tll {
  margin: 7px 0 0;
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-4);
}

.op-table {
  border-radius: 10px;
  border: 1px solid var(--line-2);
  overflow: hidden;
}
.op-tr {
  display: grid;
  grid-template-columns: 54px minmax(0, 1fr) 52px 42px 68px;
  gap: 8px;
  align-items: center;
  padding: 6px 10px;
  font-size: 10.5px;
  border-top: 1px solid var(--line-2);
}
.op-tr:first-child {
  border-top: 0;
}
.op-tr.op-th {
  padding: 5px 10px;
  font-size: 9px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.op-tr.empty {
  color: var(--text-4);
}
.op-td-line {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--text-3);
}
.op-td-line i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--text-4);
  flex: 0 0 auto;
}
.op-tr.empty .op-td-line i {
  background: color-mix(in srgb, var(--danger) 60%, transparent);
}
.op-td-line i.info {
  background: var(--info);
}
.op-td-line i.violet {
  background: var(--violet);
}
.op-td-line i.ok {
  background: var(--ok);
}
.op-td-ip code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text);
  letter-spacing: -0.01em;
}
.op-td-ip.muted {
  font-size: 9.5px;
  color: var(--danger);
}
.op-tr .ok {
  color: color-mix(in srgb, var(--ok) 72%, var(--text-3));
}
.op-tr .warn {
  color: var(--warn);
}
.op-tr .danger {
  color: var(--danger);
}
.op-tr .muted {
  color: var(--text-4);
}
.op-td-when {
  font-size: 9.5px;
  color: var(--text-4);
}

.op-diffs {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.op-diff {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.op-diff-k {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
  width: 40px;
  font-size: 9.5px;
  color: var(--text-3);
}
.op-diff-k i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--text-4);
}
.op-diff-k i.info {
  background: var(--info);
}
.op-diff-k i.violet {
  background: var(--violet);
}
.op-diff-k i.ok {
  background: var(--ok);
}
.op-diff-v {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.op-diff-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.op-diff-row em {
  font-style: normal;
  font-size: 9px;
  color: var(--text-4);
  flex: 0 0 auto;
  width: 22px;
}
.op-old {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 50%, transparent);
}
.op-new {
  font-family: var(--font-mono);
  font-size: 10px;
  color: color-mix(in srgb, var(--accent) 88%, var(--text));
}

.op-facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--line-2);
}
.op-facts > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: var(--surface);
  font-size: 10.5px;
}
.op-facts span {
  color: var(--text-4);
  font-size: 9.5px;
}
.op-facts b {
  font-weight: 500;
}

.op-risk {
  padding: 8px 10px;
  margin-bottom: 6px;
  border-radius: 9px;
  border-left: 2px solid var(--line-3);
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.op-risk:last-child {
  margin-bottom: 0;
}
.op-risk.warn {
  border-left-color: color-mix(in srgb, var(--warn) 70%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
}
.op-risk.danger {
  border-left-color: color-mix(in srgb, var(--danger) 70%, transparent);
  background: color-mix(in srgb, var(--danger) 5%, transparent);
}
.op-risk b {
  font-size: 10.5px;
  display: block;
}
.op-risk p {
  margin: 3px 0 0;
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-3);
}

.op-hist {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.op-hrow {
  display: grid;
  grid-template-columns: 6px 62px 62px minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
  padding: 4px 0;
  font-size: 9.5px;
}
.op-hdot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ok);
  align-self: center;
}
.op-hdot.failed {
  background: var(--danger);
}
.op-hdot.skipped {
  background: var(--text-4);
}
.op-hwhen {
  color: var(--text-4);
}
.op-hres {
  color: var(--text-2);
}
.op-hnote {
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.op-foot-gap {
  flex: 1;
}

/* ---------------- 弹窗 ---------------- */
.op-confirm-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-2);
}
.op-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.op-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.op-field > span {
  font-size: 10.5px;
  color: var(--text-3);
}
.op-field > em {
  font-style: normal;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.op-field input {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 12px;
  color: var(--text);
  outline: none;
}
.op-field input:focus {
  border-color: color-mix(in srgb, var(--accent) 48%, transparent);
}
.op-field input:disabled {
  color: var(--text-3);
  cursor: not-allowed;
}
.op-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1.2fr;
  gap: 10px;
}
.op-cands {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: -6px;
}
.op-cands > span {
  font-size: 9.5px;
  color: var(--text-4);
}
.op-cands button {
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--line-2);
  background: transparent;
  font-size: 9.5px;
  color: var(--text-3);
  cursor: pointer;
}
.op-cands button.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  color: var(--text);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.op-preview {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1px;
  border-radius: 10px;
  overflow: hidden;
  background: var(--line-2);
}
.op-preview > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  background: var(--surface-2);
}
.op-preview span {
  font-size: 9px;
  color: var(--text-4);
}
.op-preview b {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--text);
}
.op-warn {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
  font-size: 9.5px;
  line-height: 1.6;
  color: var(--text-2);
}
.op-warn svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  stroke: var(--warn);
  fill: none;
  stroke-width: 2;
  margin-top: 1px;
}


/* ---------------- 响应式 ---------------- */
@media (max-width: 1280px) {
  .op-split {
    grid-template-columns: minmax(0, 1fr) 260px;
  }
  .op-item {
    grid-template-columns: 176px minmax(0, 1fr) 104px;
    gap: 12px;
  }
}

@media (min-width: 901px) {
  /* 容器查询在 980 以下会把四格压成 2×2；这一页四个指标都短，四列更紧凑 */
  .kpi-row {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 1100px) {
  .op-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .op-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .op-side > .op-card:last-child {
    grid-column: 1 / -1;
  }
}

@media (max-width: 900px) {
  .op-item {
    grid-template-columns: minmax(0, 1fr) 96px;
    grid-template-areas:
      'id stat'
      'lines lines';
    row-gap: 8px;
  }
  .op-id {
    grid-area: id;
  }
  .op-lines {
    grid-area: lines;
  }
  .op-stat {
    grid-area: stat;
  }
  .op-dot {
    display: none;
  }
  .op-ip {
    gap: 3px;
  }
  .op-line-ips {
    gap: 10px;
  }
}

@media (max-width: 760px) {
  .op-page {
    padding: 0;
  }
  .op-brief {
    align-items: flex-start;
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .op-brief-t {
    flex: 1 1 calc(100% - 40px);
  }
  .op-brief-go {
    margin-left: 40px;
  }
  .kpi .v {
    font-size: 22px;
  }
  .kpi {
    padding: 12px 13px;
  }
  .op-bar {
    flex-wrap: wrap;
  }
  .op-seg {
    width: 100%;
    overflow-x: auto;
  }
  .op-seg button {
    flex: 1;
    justify-content: center;
  }
  .op-search {
    margin-left: 0;
    width: 100%;
  }
  .op-search input {
    width: 100%;
  }
  .op-side {
    display: flex;
  }
  .op-item {
    grid-template-columns: minmax(0, 1fr) 88px;
    padding: 10px 11px;
  }
  .op-fqdn {
    font-size: 12px;
  }
  .op-spark {
    display: none;
  }
  .op-row {
    grid-template-columns: 1fr 1fr;
  }
  .op-row > .op-field:last-child {
    grid-column: 1 / -1;
  }
  .op-preview {
    grid-template-columns: 1fr;
  }
  .op-facts {
    grid-template-columns: 1fr;
  }
  .op-tr {
    grid-template-columns: 44px minmax(0, 1fr) 44px 36px;
    gap: 6px;
    padding: 6px 8px;
  }
  .op-tr.op-th > span:last-child,
  .op-tr > span:last-child {
    display: none;
  }
}


/* ---------- 第 85 阶段：按后端 optimizeip 字段重建 ---------- */
.op-field select {
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 12px;
  color: var(--text);
  outline: none;
}
.op-field select:focus {
  border-color: color-mix(in srgb, var(--accent) 48%, transparent);
}
.op-row {
  grid-template-columns: 1fr 1fr;
}
.op-code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  padding: 1px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-2);
  white-space: nowrap;
}
.op-param-t {
  font-size: 10.5px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.op-err-line {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.op-empty-line {
  font-size: 10px;
  color: var(--text-4);
  padding: 3px 0;
}
.op-runrow {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 5px 4px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-2);
  font-size: 10.5px;
  text-align: left;
  cursor: pointer;
}
.op-runrow:hover {
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text);
}
.op-runrow:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.op-rundot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-4);
  flex: 0 0 auto;
}
.op-rundot.ok { background: var(--ok); }
.op-rundot.danger { background: var(--danger); }
.op-rundot.muted { background: var(--text-4); }
.op-runname {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.op-runtime {
  flex: 0 0 auto;
  font-size: 9.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.op-kv {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 10px;
  margin: 8px 0 6px;
}
.op-kv > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.op-kv span {
  font-size: 9.5px;
  color: var(--text-4);
}
.op-kv b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.op-balance {
  color: var(--text-2) !important;
  font-family: var(--font-mono);
}
.op-balance-note {
  margin: 2px 0 0;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-2);
}
.op-set-actions {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.op-beats {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
}
.op-beat {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 7px 4px 6px;
  text-align: center;
  background: color-mix(in srgb, var(--text) 2%, transparent);
  min-width: 0;
}
.op-beat b {
  display: block;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  font-weight: 500;
}
.op-beat span {
  display: block;
  margin-top: 3px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.op-beat.beat-s { border-color: color-mix(in srgb, var(--ok) 32%, transparent); background: color-mix(in srgb, var(--ok) 8%, transparent); }
.op-beat.beat-s span { color: var(--ok); }
.op-beat.beat-p { border-color: color-mix(in srgb, var(--warn) 32%, transparent); background: color-mix(in srgb, var(--warn) 8%, transparent); }
.op-beat.beat-p span { color: var(--warn); }
.op-beat.beat-f { border-color: color-mix(in srgb, var(--danger) 36%, transparent); background: color-mix(in srgb, var(--danger) 9%, transparent); }
.op-beat.beat-f span { color: var(--danger); }
.op-bullets {
  margin: 0;
  padding-left: 17px;
  font-size: 10.5px;
  line-height: 1.7;
  color: var(--text-2);
}
.op-bullets code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.op-form-note {
  margin: 0;
  font-size: 9.5px;
  line-height: 1.55;
  color: var(--text-4);
}
.op-err {
  margin: 0;
  font-size: 10.5px;
  color: var(--danger);
}
.op-setform {
  padding-bottom: 4px;
}
.op-dbody {
  min-width: 0;
}
@media (max-width: 760px) {
  .op-row { grid-template-columns: 1fr; }
  .op-beats { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}


/* ---------------- 阶段 9：优选 IP 镜像骨架与错误态 ---------------- */
.op-brief--mirror {
  align-items: center;
}
.op-m-bico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex: 0 0 auto;
}
.op-brief-t .op-m-btitle {
  display: block;
  width: 190px;
  max-width: 70%;
  height: 12px;
}
.op-m-bsub {
  display: block;
  width: 260px;
  max-width: 90%;
  height: 9px;
  margin-top: 7px;
}
.op-m-bbtn {
  width: 82px;
  height: 26px;
  border-radius: 8px;
  flex: 0 0 auto;
}
.op-m-kpi {
  display: inline-block;
  width: 44px;
  height: 24px;
  vertical-align: middle;
}
.op-m-kpid {
  display: inline-block;
  width: 132px;
  height: 10px;
  vertical-align: middle;
}
.op-item--mirror {
  cursor: default;
  pointer-events: none;
}
.op-item--mirror .sk-b {
  display: inline-block;
  vertical-align: middle;
}
.op-m-name {
  width: 170px;
  max-width: 60%;
  height: 13px;
}
.op-m-chip {
  width: 52px;
  height: 18px;
  border-radius: 99px;
  margin-right: 5px;
}
.op-m-sub {
  width: 150px;
  max-width: 70%;
  height: 9px;
}
.op-item--mirror .op-line {
  display: flex;
  align-items: center;
  gap: 8px;
}
.op-m-k {
  width: 44px;
  height: 9px;
  flex: 0 0 auto;
}
.op-m-v {
  width: 170px;
  max-width: 70%;
  height: 10px;
}
.op-item--mirror .op-stat {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 7px;
}
.op-m-state {
  width: 56px;
  height: 18px;
  border-radius: 99px;
}
.op-m-stat {
  width: 82px;
  height: 9px;
}
.op-m-stat.short {
  width: 54px;
}
.op-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}

/* 阶段 9：优选 IP 侧栏骨架 */
.op-card--mirror {
  pointer-events: none;
}
.op-card--mirror .sk-b {
  display: block;
}
.op-m-sideh {
  width: 96px;
  height: 11px;
  margin-bottom: 14px;
}
.op-m-siderow {
  width: 100%;
  height: 28px;
  margin-top: 8px;
  border-radius: 7px;
}
</style>
