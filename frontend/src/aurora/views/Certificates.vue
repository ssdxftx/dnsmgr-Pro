<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />资产 / 证书</div>
        <h1>证书</h1>
        <p>集中查看证书申请、签发、到期与部署状态，快速定位即将过期或未自动续签的证书。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="reload"><RefreshOutline />同步状态</AButton>
        <AButton variant="primary" @click="router.push('/v2/certificates/new')"><AddOutline />申请证书</AButton>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><ShieldCheckmarkOutline />证书健康</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-v" />
          <span v-else-if="loadFailed" class="cert-kpi-na">—</span>
          <template v-else>{{ stat.valid }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-d" />
          <template v-else-if="loadFailed">证书订单加载失败</template>
          <template v-else>全部 {{ orders.length }} 张 · {{ stat.auto }} 张自动续签</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><AlarmOutline />30 天内到期</div>
        <div class="v tnum" :style="{ color: !firstLoading && !loadFailed && stat.expiring ? 'var(--warn)' : undefined }">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-v" />
          <span v-else-if="loadFailed" class="cert-kpi-na">—</span>
          <template v-else>{{ stat.expiring }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-d" />
          <template v-else-if="loadFailed">点上方同步状态重试</template>
          <template v-else>{{ stat.expired }} 张已过期</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><SyncOutline />签发中</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-v" />
          <span v-else-if="loadFailed" class="cert-kpi-na">—</span>
          <template v-else>{{ stat.pending }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-d" />
          <template v-else-if="loadFailed">点上方同步状态重试</template>
          <template v-else>{{ stat.failed ? `${stat.failed} 张失败` : '无失败订单' }}</template>
        </div>
      </div>
      <div class="kpi">
        <div class="l"><CloudUploadOutline />已部署</div>
        <div class="v tnum">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-v" />
          <span v-else-if="loadFailed" class="cert-kpi-na">—</span>
          <template v-else>{{ stat.deployed }}</template>
        </div>
        <div class="d">
          <span v-if="firstLoading" class="sk-b cert-m-kpi-d" />
          <template v-else-if="loadFailed">点上方同步状态重试</template>
          <template v-else>{{ stat.undeployed }} 张未配置部署</template>
        </div>
      </div>
    </div>

    <div v-if="!loadFailed" class="capbar">
      <button v-for="c in facets" :key="c.key" class="cap-pill" :class="{ on: status === c.key }" :disabled="firstLoading" @click="status = c.key">
        {{ c.label }}
        <span v-if="firstLoading" class="sk-b cert-m-facet" />
        <span v-else class="c">{{ c.count }}</span>
      </button>
    </div>

    <div v-if="!loadFailed" class="toolbar">
      <div class="input grow">
        <SearchOutline />
        <input v-model="kw" placeholder="搜索域名或颁发机构…" />
      </div>
      <button v-if="kw || status !== 'all'" class="btn btn-sm btn-ghost" @click="clearFilter">清除</button>
      <span class="dim" style="font-size: 11.5px; margin-left: auto">
        <template v-if="firstLoading">正在加载证书列表…</template>
        <template v-else>
          显示 {{ filtered.length }} / {{ orders.length }}
          <template v-if="ordersTruncated">（共 {{ orderTotal }} 张，当前只加载了最近 {{ orders.length }} 张，筛选与搜索仅作用于已加载的数据）</template>
        </template>
      </span>
    </div>

    <div v-if="picked.length && !loadFailed" class="bulkbar">
      <div class="bulk-n"><b>{{ picked.length }}</b> 张已选</div>
      <span class="bulk-hint">{{ bulkSummary }}</span>
      <template v-if="bulkRunning">
        <span class="bulk-run"><AppSpinner size="sm" />{{ bulkRunningText }}</span>
        <AButton size="sm" @click="bulkOpen = true">查看进度</AButton>
      </template>
      <template v-else>
        <AButton size="sm" :disabled="bulkBusy || !!bulkAutoBusy" @click="openBulk"><SyncOutline />批量续签</AButton>
        <AButton size="sm" :loading="bulkAutoBusy === 1" :disabled="bulkBusy || bulkAutoBusy !== null" @click="bulkAuto(1)">开自动续签</AButton>
        <AButton size="sm" :loading="bulkAutoBusy === 0" :disabled="bulkBusy || bulkAutoBusy !== null" @click="bulkAuto(0)">关闭自动续签</AButton>
        <button class="btn btn-sm" @click="exportCsv"><DocumentTextOutline />导出清单</button>
        <button class="btn btn-sm btn-ghost" @click="picked = []">取消选择</button>
      </template>
    </div>

    <div class="card tablecard">
      <!-- 首屏镜像骨架：与真实表同表头、同 9 列结构（勾选 / 证书 / 颁发机构 / 密钥 / 到期时间 / 自动续签 / 部署 / 状态 / 操作） -->
      <table v-if="firstLoading" class="dtable fixed cert-mtable" style="table-layout: fixed" aria-busy="true" aria-label="正在加载证书列表">
        <thead>
          <tr>
            <th class="sel-col"><span class="sk-b cert-m-cbx" /></th>
            <th>证书</th>
            <th class="hide-m hide-s" style="width: 146px">颁发机构</th>
            <th class="hide-m hide-s" style="width: 96px">密钥</th>
            <th style="width: 186px">到期时间</th>
            <th class="auto-col" style="width: 88px">自动续签</th>
            <th class="deploy-col" style="width: 84px">部署</th>
            <th class="status-col" style="width: 104px">状态</th>
            <th style="width: 104px" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="n in 8" :key="n">
            <td class="sel-col"><span class="sk-b cert-m-cbx" /></td>
            <td class="c-main">
              <div class="cell-cert">
                <span class="cert-ico sk-b cert-m-ico" />
                <div class="tt">
                  <div class="nline"><span class="sk-b cert-m-name" /><span class="sk-b cert-m-chip" /></div>
                  <div class="sub"><span class="sk-b cert-m-sub" /></div>
                </div>
              </div>
            </td>
            <td class="hide-m hide-s"><span class="sk-b cert-m-line" /></td>
            <td class="hide-m hide-s"><span class="sk-b cert-m-line short" /></td>
            <td>
              <div class="expiry"><span class="sk-b cert-m-bar" /><span class="sk-b cert-m-day" /></div>
            </td>
            <td class="auto-col"><span class="sk-b cert-m-sw" /></td>
            <td class="deploy-col"><span class="sk-b cert-m-pill" /></td>
            <td class="status-col"><span class="sk-b cert-m-pill" /></td>
            <td class="c-actions"><span class="sk-b cert-m-act" /></td>
          </tr>
        </tbody>
      </table>

      <div v-else-if="loadFailed" class="empty-state cert-loaderr">
        <WarningOutline />
        <div>证书列表加载失败</div>
        <span>没有取到证书订单；已签发的证书不受影响，请检查网络或服务后重试。</span>
        <AButton size="sm" variant="primary" :loading="loading" @click="reload"><RefreshOutline />重新加载</AButton>
      </div>

      <div v-else-if="!filtered.length" class="empty-state">
        <ShieldCheckmarkOutline />
        <div>{{ orders.length ? '没有匹配的证书' : '还没有证书' }}</div>
        <span>{{ orders.length ? '换个状态或关键词' : '申请第一张证书，签发后自动出现在这里' }}</span>
        <AButton v-if="orders.length" size="sm" @click="clearFilter">清空筛选</AButton>
        <AButton v-else size="sm" variant="primary" @click="router.push('/v2/certificates/new')"><AddOutline />申请第一张证书</AButton>
      </div>

      <table v-else class="dtable fixed" style="table-layout: fixed">
        <thead>
          <tr>
            <th class="sel-col">
              <button class="cbx" :class="{ on: allPicked }" role="checkbox" :aria-checked="allPicked" @click.stop="toggleAll">
                <CheckmarkOutline v-if="allPicked" />
                <i v-else-if="somePicked" class="half" />
              </button>
            </th>
            <th>证书</th>
            <th class="hide-m hide-s" style="width: 146px">颁发机构</th>
            <th class="hide-m hide-s" style="width: 96px">密钥</th>
            <th style="width: 186px">到期时间</th>
            <th class="auto-col" style="width: 88px">自动续签</th>
            <th class="deploy-col" style="width: 84px">部署</th>
            <th class="status-col" style="width: 104px">状态</th>
            <th style="width: 104px" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in filtered" :key="o.id" v-row.plain :class="{ 'is-picked': picked.includes(o.id) }" @click="openDetail(o)">
            <td class="sel-col" @click.stop>
              <button class="cbx" :class="{ on: picked.includes(o.id) }" role="checkbox" :aria-checked="picked.includes(o.id)" @click="togglePick(o.id)">
                <CheckmarkOutline v-if="picked.includes(o.id)" />
              </button>
            </td>
            <td class="c-main" data-l="证书">
              <div class="cell-cert">
                <span class="cert-ico" :class="statusMeta(o).key">
                  <ShieldCheckmarkOutline v-if="Number(o.status) === 3 && (o.end_day ?? 1) >= 0" />
                  <AlarmOutline v-else-if="statusMeta(o).key === 'expiring' || statusMeta(o).key === 'expired'" />
                  <SyncOutline v-else-if="statusMeta(o).key === 'pending'" />
                  <CloseCircleOutline v-else />
                </span>
                <div class="tt">
                  <div class="nline">
                    <span class="n" :title="o.domains?.[0]">{{ o.domains?.[0] || `证书订单 #${o.id}` }}</span>
                    <span class="chip status-inline" :class="statusMeta(o).cls">{{ statusMeta(o).label }}</span>
                  </div>
                  <div class="sub">
                    <span v-if="(o.domains?.length || 0) > 1" class="chip neutral">+{{ o.domains.length - 1 }} 个域名</span>
                    <span class="mono dim">#{{ o.id }}</span>
                  </div>
                </div>
              </div>
            </td>
            <td class="hide-m hide-s" data-l="颁发机构">
              <span class="issuer">{{ o.issuer || o.typename || '—' }}</span>
            </td>
            <td class="hide-m hide-s mono" data-l="密钥">{{ o.keytype }} {{ o.keysize }}</td>
            <td data-l="到期时间">
              <div class="expiry" :class="expiryTone(o)">
                <div class="bar"><i :style="{ width: expiryWidth(o) }" /></div>
                <span class="d mono">{{ expiryLabel(o) }}</span>
              </div>
            </td>
            <td class="auto-col" data-l="自动续签">
              <button
                class="switch"
                :class="{ on: Number(o.isauto) === 1, 'is-busy': autoBusy === o.id }"
                :disabled="autoBusy === o.id"
                :aria-label="`${Number(o.isauto) === 1 ? '关闭' : '开启'} ${o.domains?.[0] || '证书'} 的自动续签`"
                @click.stop="toggleAuto(o)"
              />
            </td>
            <td class="deploy-col" data-l="部署">
              <span class="chip" :class="deployCount(o) ? 'ok' : 'neutral'" :title="deployTargets(o).join('、')">
                {{ deployCount(o) ? `${deployCount(o)} 处` : '未部署' }}
              </span>
            </td>
            <td class="status-col" data-l="状态">
              <span class="chip" :class="statusMeta(o).cls"><i class="g" />{{ statusMeta(o).label }}</span>
            </td>
            <td class="c-actions" @click.stop>
              <div class="row-actions">
                <button v-if="Number(o.status) === 1" class="linkbtn warn-link" @click="openDns(o)">验证</button>
                <button
                  v-else
                  class="linkbtn"
                  :class="{ 'is-busy': busy === o.id }"
                  :disabled="busy === o.id || !canRenew(o)"
                  @click="renew(o)"
                >
                  {{ Number(o.status) < 0 ? '重试' : '续签' }}
                </button>
                <button class="linkbtn" @click="openDetail(o)">查看详情</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- ============ 详情抽屉 ============ -->
    <AuroraDrawer
      v-if="selected"
      :show="true"
      size="md"
      :meta="`${selected.issuer || selected.typename || '未知颁发机构'} · #${selected.id}`"
      :title="selected.domains?.[0] || `证书 #${selected.id}`"
      :tone="statusMeta(selected).cls"
      @update:show="(v: boolean) => !v && (selected = null)"
    >
      <template #icon><ShieldCheckmarkOutline /></template>
      <template #tags>
        <span class="chip" :class="statusMeta(selected).cls"><i class="g" />{{ statusMeta(selected).label }}</span>
        <span class="chip" :class="Number(selected.isauto) === 1 ? 'ok' : 'neutral'">
          {{ Number(selected.isauto) === 1 ? '自动续签已开' : '自动续签已关' }}
        </span>
      </template>

        <div v-if="selected.error" class="cert-error">
          <WarningOutline />
          <span>{{ selected.error }}</span>
        </div>

          <div class="section-title">证书信息</div>
          <div class="info-row"><span class="k">颁发机构</span><span class="v">{{ selected.issuer || selected.typename || '—' }}</span></div>
          <div class="info-row"><span class="k">密钥算法</span><span class="v mono">{{ selected.keytype }} {{ selected.keysize }}</span></div>
          <div class="info-row"><span class="k">签发时间</span><span class="v mono">{{ fmtDate(selected.issuetime) }}</span></div>
          <div class="info-row"><span class="k">到期时间</span><span class="v mono">{{ fmtDate(selected.expiretime) }}</span></div>
          <div class="info-row"><span class="k">剩余</span><span class="v" :style="{ color: expiryColor(selected) }">{{ expiryLabel(selected) }}</span></div>
          <div class="info-row"><span class="k">创建时间</span><span class="v mono">{{ selected.addtime || '—' }}</span></div>
          <div class="info-row">
            <span class="k">自动续签</span>
            <span class="v">
              <button
                class="switch"
                :class="{ on: Number(selected.isauto) === 1, 'is-busy': autoBusy === selected.id }"
                :disabled="autoBusy === selected.id"
                :aria-label="`${Number(selected.isauto) === 1 ? '关闭' : '开启'}自动续签`"
                @click="toggleAuto(selected)"
              />
            </span>
          </div>

          <div class="section-title" style="margin-top: 18px">证书文件</div>
          <div v-if="Number(selected.status) === 3" class="file-box">
            <span class="fi"><KeyOutline /></span>
            <div>
              <b>证书链 / 私钥 / PFX</b>
              <span>fullchain.crt · private.key · cert.pfx</span>
            </div>
            <AButton size="sm" @click="filesTarget = selected"><KeyOutline />查看与下载</AButton>
          </div>
          <p v-else class="hint" style="margin: 0">证书签发完成后即可下载证书链、私钥与 PFX。</p>

          <div class="section-title" style="margin-top: 18px">覆盖域名 <span class="dim">{{ selected.domains?.length || 0 }}</span></div>
          <div class="domain-list">
            <div v-for="(d, i) in selected.domains" :key="d" class="domain-row">
              <span class="mono">{{ d }}</span>
              <span v-if="i === 0" class="chip neutral">主域名</span>
              <span v-else class="chip neutral">SAN</span>
            </div>
          </div>

          <div class="section-title" style="margin-top: 18px">部署目标 <span class="dim">{{ deployCount(selected) }}</span></div>
          <div v-if="deployCount(selected)" class="domain-list">
            <div v-for="t in deployTargets(selected)" :key="t" class="domain-row">
              <span>{{ t }}</span>
              <span class="chip ok"><i class="g" />已部署</span>
            </div>
          </div>
          <p v-else class="hint" style="margin: 0">还没有为这张证书配置部署任务。<button class="linkbtn" @click="gotoLegacy('/deploy-tasks')">去配置</button></p>

          <div class="section-title" style="margin-top: 18px">最近操作 <span v-if="logsLoading" class="dim">读取中…</span></div>
          <div v-if="logsLoading" class="log-list log-mirror" aria-busy="true" aria-label="正在读取操作记录">
            <div v-for="n in 3" :key="n" class="log-row">
              <span class="dot sk-b cert-m-logdot" />
              <div style="flex: 1; min-width: 0">
                <span class="sk-b cert-m-logline" />
                <span class="sk-b cert-m-logtime" />
              </div>
            </div>
          </div>
          <div v-else-if="logsError" class="cert-logerr">
            <WarningOutline />
            <span>操作记录读取失败</span>
            <AButton size="sm" :loading="logsLoading" @click="retryLogs">重新读取</AButton>
          </div>
          <div v-else-if="logs.length" class="log-list">
            <div v-for="(l, i) in logs" :key="i" class="log-row">
              <span class="dot" />
              <div>
                <div class="t">{{ l.message || '操作记录' }}</div>
                <div v-if="l.time" class="m mono">{{ l.time }}</div>
              </div>
            </div>
          </div>
          <p v-else class="hint" style="margin: 0">暂无操作记录。变更会在签发、续签、部署后记录在这里。</p>

      <template #foot>
        <AButton @click="selected = null">关闭</AButton>
        <AButton v-if="Number(selected.status) === 1" @click="openDns(selected)">DNS 验证</AButton>
        <AButton
          v-if="Number(selected.status) === 3 || Number(selected.status) < 0"
          :loading="busy === selected.id"
          :disabled="busy === selected.id || !canRenew(selected)"
          @click="renew(selected)"
        >
          {{ Number(selected.status) < 0 ? '重试签发' : '立即续签' }}
        </AButton>
        <AButton variant="danger" :loading="revokeBusy" :disabled="!canRevoke(selected) || revokeBusy" @click="askRevoke(selected)">吊销</AButton>
      </template>
    </AuroraDrawer>

    <!-- ============ 批量续签 ============ -->
    <AppModal
      v-if="bulkOpen"
      :title="bulkDone ? '批量续签结果' : '批量续签'"
      :subtitle="bulkSubtitle"
      :icon="SyncOutline"
      size="lg"
      @close="hideBulk"
    >
      <div v-if="bulkRunning || bulkDone" class="bl-progress">
        <div class="bl-ptext">
          <span v-if="bulkJobRunning"><AppSpinner size="sm" />后台任务 #{{ bulkJob?.id }} 正在逐张处理</span>
          <span v-else-if="bulkBusy"><AppSpinner size="sm" />正在提交续签请求…</span>
          <span v-else>本次处理完成</span>
          <b>{{ blProgressDone }} / {{ blSelectedCount }} 张</b>
        </div>
        <div class="bl-pbar"><i :style="{ width: blProgress + '%' }" /></div>
      </div>
      <div v-if="bulkError" class="bl-error"><WarningOutline />{{ bulkError }}</div>

      <div v-if="!bulkDone" class="bl-list">
        <div v-for="g in bulkGroups" :key="g.key" class="bl-group">
          <div class="bl-ghead">
            <i class="chip" :class="GROUP_META[g.key].tone">{{ GROUP_META[g.key].title }}</i>
            <span>{{ g.rows.length }} 张</span>
          </div>
          <div
            v-for="r in g.rows"
            :key="r.o.id"
            class="bl-row"
            :class="{ off: g.key !== 'now' && !bulkRunning, muted: bulkRunning && !bulkPicked.includes(r.o.id) }"
          >
            <button
              v-if="g.key === 'now'"
              class="cbx"
              :class="{ on: bulkPicked.includes(r.o.id) }"
              :disabled="bulkRunning"
              role="checkbox"
              :aria-checked="bulkPicked.includes(r.o.id)"
              @click="toggleBulkPick(r.o.id)"
            >
              <CheckmarkOutline v-if="bulkPicked.includes(r.o.id)" />
            </button>
            <span v-else class="bl-dash">—</span>
            <div class="bl-dom">
              <b>{{ r.o.domains?.[0] }}</b>
              <span>{{ r.o.typename }} · {{ r.o.keytype }} {{ r.o.keysize }}</span>
            </div>
            <div class="bl-why">{{ blRowNote(r) }}</div>
            <div class="bl-right">
              <span class="bl-day" :class="dayTone(r.o)">{{ r.o.expiretime ? shortDay(r.o.expiretime) + ' 到期' : '—' }}</span>
              <span v-if="blRowBadge(r)" class="chip bl-state" :class="blRowBadge(r)?.cls">
                <AppSpinner v-if="blRowBadge(r)?.spin" size="sm" />{{ blRowBadge(r)?.label }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="bl-done">
        <div class="bl-done-ic"><CheckmarkOutline /></div>
        <b>本次批量续签已处理 {{ bulkDone.total }} 张</b>
        <div class="bl-stats">
          <span><b class="ok">{{ bulkDone.applied }}</b>已提交</span>
          <span><b>{{ bulkDone.skipped.length }}</b>已跳过</span>
          <span><b :class="{ bad: bulkDone.failed.length }">{{ bulkDone.failed.length }}</b>失败</span>
        </div>
        <div class="bl-results">
          <div v-for="row in bulkResultRows" :key="row.id" class="bl-res">
            <code>#{{ row.id }}</code>
            <b>{{ row.domain }}</b>
            <span class="chip" :class="row.cls">{{ row.label }}</span>
            <em>{{ row.note }}</em>
          </div>
        </div>
        <p>
          {{ bulkDone.jobMissing
            ? '续签请求已提交，后台会逐张推进；处理结果可在证书列表刷新后查看。'
            : '每张订单都在上方列出提交结果；被跳过的订单保持原状态未改动，已提交的订单由后台逐张推进并自动更新到列表。' }}
          这次操作已记入审计。
        </p>
      </div>

      <template #foot>
        <span class="left">{{ bulkRunning ? '可点「后台运行」关闭弹窗，处理会在后台继续' : bulkDone ? '结果已同步到证书列表' : '被跳过的订单不会被提交' }}</span>
        <template v-if="bulkRunning">
          <AButton @click="hideBulk">后台运行</AButton>
          <AButton variant="primary" :loading="true" disabled>{{ bulkJobRunning ? '后台处理中' : '正在提交' }}</AButton>
        </template>
        <template v-else-if="bulkDone">
          <AButton variant="primary" @click="hideBulk">知道了</AButton>
        </template>
        <template v-else>
          <AButton @click="hideBulk">取消</AButton>
          <AButton variant="primary" :loading="bulkBusy" :disabled="bulkBusy || !bulkPicked.length" @click="runBulk">
            <PlayOutline />{{ bulkError ? '重试提交' : `提交 ${bulkPicked.length} 张` }}
          </AButton>
        </template>
      </template>
    </AppModal>

    <!-- ============ DNS 验证 ============ -->
    <AuroraDrawer
      v-if="dnsTarget"
      :show="true"
      size="md"
      :meta="`${dnsTarget.domains?.[0]} · #${dnsTarget.id}`"
      title="DNS 验证记录"
      :tone="dnsCheck ? dnsStateMeta(dnsCheck.state).tone : undefined"
      @update:show="(v: boolean) => !v && closeDns()"
    >
      <template #icon><KeyOutline /></template>

      <!-- 首屏镜像骨架：与验证结果同结构（状态带 / 挑战记录卡 / 检查信息行） -->
      <div v-if="dnsChecking && !dnsCheck" class="dns-body dns-mirror" aria-busy="true" aria-label="正在查询公网 DNS">
        <div class="dns-state">
          <span class="sk-b dns-m-state-ic" />
          <div style="flex: 1; min-width: 0">
            <span class="sk-b dns-m-line" />
            <span class="sk-b dns-m-line short" />
          </div>
        </div>
        <div class="dns-sec">
          <div class="dns-label"><span class="sk-b dns-m-label" /></div>
          <div v-for="n in 2" :key="n" class="dns-rec">
            <div class="dns-rec-t">
              <span class="sk-b dns-m-chip" />
              <span class="sk-b dns-m-host" />
              <span class="sk-b dns-m-chip" />
            </div>
            <div class="dns-val"><span class="sk-b dns-m-val" /></div>
            <div class="dns-val now"><span class="sk-b dns-m-val" /></div>
          </div>
        </div>
        <div class="dns-checking"><AppSpinner size="sm" label="正在查询公网 DNS…" /></div>
      </div>

      <div v-else-if="dnsCheck" class="dns-body">
        <div class="dns-state" :class="dnsCheck.state">
          <i class="dt-dot" :class="dnsStateMeta(dnsCheck.state).tone" />
          <div>
            <b>{{ dnsStateMeta(dnsCheck.state).label }}</b>
            <p>{{ dnsStateMeta(dnsCheck.state).hint }}</p>
          </div>
        </div>

        <div v-if="dnsCheck.records.length" class="dns-sec">
          <div class="dns-label">
            挑战记录
            <em>{{ dnsCheck.records.length }} 条 · 期望值由 CA 生成 · 一致 {{ matchedCount }} 条</em>
          </div>
          <div v-for="r in dnsCheck.records" :key="r.host + r.value" class="dns-rec" :class="{ ok: r.matched }">
            <div class="dns-rec-t">
              <i class="chip neutral">{{ r.type }}</i>
              <span class="mono">{{ r.host }}</span>
              <span class="chip" :class="r.matched ? 'ok' : r.actual.length ? 'warn' : 'danger'">
                {{ r.matched ? '一致' : r.actual.length ? '值不对' : '未查到' }}
              </span>
            </div>
            <div class="dns-val">
              <em>期望值</em>
              <code>{{ r.value }}</code>
              <button
                class="icon-btn sm copy-rec"
                :class="{ copied: copied === r.value }"
                :title="copied === r.value ? '已复制' : '复制记录值'"
                :aria-label="copied === r.value ? '已复制记录值' : '复制记录值'"
                @click="copy(r.value)"
              >
                <CheckmarkOutline v-if="copied === r.value" />
                <CopyOutline v-else />
              </button>
            </div>
            <div class="dns-val now" :class="{ bad: !r.matched }">
              <em>当前解析</em>
              <code>{{ detectedText(r) }}</code>
            </div>
            <div class="dns-meta">
              主机记录 <code>{{ r.name || hostZone(r.host) }}</code> · 加在 <code>{{ r.zone || hostZone(r.host) }}</code> 的 DNS 服务商处
            </div>
          </div>
        </div>

        <div class="dns-sec">
          <div class="dns-label">检查信息</div>
          <div class="dns-kv"><span>查询链</span><b class="mono">{{ dnsCheck.resolver || '—' }}</b></div>
          <div class="dns-kv"><span>上次检查</span><b class="mono">{{ dnsCheck.checkedAt || '—' }}</b></div>
          <div class="dns-kv">
            <span>证书订单状态</span>
            <b>{{ statusTextOf({ status: dnsCheck.status }) }} · 后台已重试 {{ dnsCheck.retry }} 次</b>
          </div>
          <div v-if="dnsCheck.retrytime" class="dns-kv"><span>下次自动验证</span><b class="mono">{{ dnsCheck.retrytime }}</b></div>
          <p class="dns-note">{{ dnsCheck.note }}</p>
        </div>

        <div class="dns-tip">
          <WarningOutline />
          检查只重新查询公网 DNS，不会重新向 CA 提交申请，也不会改动任何解析记录。
        </div>
      </div>

      <div v-else class="dns-loading dns-fail">
        <WarningOutline />
        <span>{{ dnsError || '还没拿到检查结果，点下方按钮重试。' }}</span>
      </div>

      <template #foot>
        <AButton @click="closeDns">关闭</AButton>
        <AButton variant="primary" :loading="dnsChecking" @click="checkDns">
          <SyncOutline />重新检查
        </AButton>
      </template>
    </AuroraDrawer>

    <CertFilesModal v-if="filesTarget" :order="filesTarget" @close="filesTarget = null" />

    <ConfirmDialog
      v-if="revokeTarget"
      title="吊销证书"
      :subtitle="revokeTarget.domains?.[0]"
      :message="`吊销后该证书立即失效，使用它的站点会出现访问中断。确认吊销 ${revokeTarget.domains?.[0]} 的证书？`"
      confirm-text="确认吊销"
      danger
      :busy="revokeBusy"
      @close="revokeTarget = null"
      @confirm="confirmRevoke"
    />
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  AlarmOutline,
  CheckmarkOutline,
  CloseCircleOutline,
  CloudUploadOutline,
  CopyOutline,
  DocumentTextOutline,
  PlayOutline,
  RefreshOutline,
  KeyOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  SyncOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import AppSpinner from '../components/AppSpinner.vue';
import AButton from '../components/AButton.vue';
import AuroraDrawer from '../components/AuroraDrawer.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import CertFilesModal from '../components/CertFilesModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { fmtDate } from '../lib';
import { vRow } from '../a11y';
import {
  GROUP_META,
  canRenew as canRenewOrder,
  detectedText,
  dnsStateMeta,
  downloadText,
  normalizeDnsCheck,
  parseCertLogResponse,
  renewPlan,
  statusMeta,
  statusTextOf,
  toCsv,
  type CertLogRow,
  type DnsCheckResult,
} from '../certificates';

const router = useRouter();

const orders = ref<any[]>([]);
const deployments = ref<any[]>([]);
const logs = ref<CertLogRow[]>([]);
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const busy = ref<number | null>(null);
const revokeBusy = ref(false);
const autoBusy = ref<number | null>(null);
const selected = ref<any>(null);
const revokeTarget = ref<any>(null);
const filesTarget = ref<any>(null);
const kw = ref('');
const orderTotal = ref(0);
const ordersTruncated = computed(() => orderTotal.value > orders.value.length);
const status = ref('all');

const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !orders.value.length && !firstLoading.value);

/* ---------- 详情抽屉操作记录 ---------- */
const logsLoading = ref(false);
const logsError = ref(false);
let logReqSeq = 0;

/* ---------- 批量与验证 ---------- */
const picked = ref<number[]>([]);
const bulkOpen = ref(false);
const bulkBusy = ref(false);
const bulkJobRunning = ref(false);
const bulkJob = ref<{ id: number; status: string; total: number; done: number; failed: number } | null>(null);
const bulkError = ref('');
const bulkPicked = ref<number[]>([]);
const bulkAutoBusy = ref<0 | 1 | null>(null);

type BulkRowKey = 'sending' | 'sent' | 'running' | 'done' | 'skip' | 'fail';
interface BulkRowState {
  s: BulkRowKey;
  note: string;
}
interface BulkDone {
  applied: number;
  skipped: { id: number; reason: string }[];
  failed: { id: number; reason: string }[];
  total: number;
  jobMissing: boolean;
}
const bulkStates = ref<Record<number, BulkRowState>>({});
const bulkDone = ref<BulkDone | null>(null);
const bulkRunning = computed(() => bulkBusy.value || bulkJobRunning.value);

const dnsTarget = ref<any>(null);
const dnsCheck = ref<DnsCheckResult | null>(null);
const dnsChecking = ref(false);
const dnsError = ref('');
const copied = ref('');
let dnsReqSeq = 0;

const BL_STATE_META: Record<BulkRowKey, { label: string; cls: string; spin: boolean }> = {
  sending: { label: '提交中…', cls: 'info', spin: true },
  sent: { label: '已提交', cls: 'ok', spin: false },
  running: { label: '处理中', cls: 'info', spin: true },
  done: { label: '已签发', cls: 'ok', spin: false },
  skip: { label: '已跳过', cls: 'neutral', spin: false },
  fail: { label: '失败', cls: 'danger', spin: false },
};

const stat = computed(() => {
  const list = orders.value;
  return {
    valid: list.filter((o) => statusMeta(o).key === 'valid').length,
    expiring: list.filter((o) => statusMeta(o).key === 'expiring').length,
    expired: list.filter((o) => statusMeta(o).key === 'expired').length,
    pending: list.filter((o) => statusMeta(o).key === 'pending').length,
    failed: list.filter((o) => statusMeta(o).key === 'failed').length,
    revoked: list.filter((o) => statusMeta(o).key === 'revoked').length,
    auto: list.filter((o) => Number(o.isauto) === 1).length,
    deployed: list.filter((o) => deployCount(o) > 0).length,
    undeployed: list.filter((o) => deployCount(o) === 0).length,
  };
});

const facets = computed(() => {
  const list = orders.value;
  const count = (k: string) => list.filter((o) => statusMeta(o).key === k).length;
  const items = [
    { key: 'all', label: '全部', count: list.length },
    { key: 'valid', label: '有效', count: count('valid') },
    { key: 'expiring', label: '30 天内到期', count: count('expiring') },
    { key: 'expired', label: '已过期', count: count('expired') },
    { key: 'pending', label: '签发中', count: count('pending') },
    { key: 'failed', label: '失败', count: count('failed') },
  ];
  if (count('revoked')) items.push({ key: 'revoked', label: '已吊销', count: count('revoked') });
  return items;
});

const filtered = computed(() =>
  orders.value.filter((o) => {
    if (status.value !== 'all' && statusMeta(o).key !== status.value) return false;
    const k = kw.value.trim().toLowerCase();
    if (!k) return true;
    const hay = `${(o.domains || []).join(' ')} ${o.issuer || ''} ${o.typename || ''}`.toLowerCase();
    return hay.includes(k);
  }),
);

/* ---------------- 部署关联 ---------------- */
function deployRows(o: any) {
  return deployments.value.filter((d) => Number(d.oid) === Number(o.id));
}
function deployCount(o: any) {
  return deployRows(o).length;
}
function deployTargets(o: any) {
  return deployRows(o).map((d) => d.typename || d.remark || `部署 #${d.id}`);
}

/* ---------------- 到期 ---------------- */
function expiryWidth(o: any) {
  const k = statusMeta(o).key;
  if (k === 'revoked') return '0%';
  const day = o?.end_day;
  if (day === null || day === undefined) return '0%';
  return `${Math.max(3, Math.min(100, Math.round((Number(day) / 90) * 100)))}%`;
}
function expiryTone(o: any) {
  const k = statusMeta(o).key;
  if (k === 'revoked' || k === 'expired' || k === 'failed') return 'danger';
  if (k === 'expiring') return 'warn';
  if (k === 'pending') return 'muted';
  return 'ok';
}
function expiryColor(o: any) {
  const k = statusMeta(o).key;
  if (k === 'expired' || k === 'failed') return 'var(--danger)';
  if (k === 'expiring') return 'var(--warn)';
  return undefined;
}
function expiryLabel(o: any) {
  const k = statusMeta(o).key;
  if (k === 'revoked') return '已吊销';
  const day = o?.end_day;
  if (day === null || day === undefined) return k === 'pending' ? '签发中' : '—';
  return Number(day) < 0 ? `已过期 ${Math.abs(Number(day))} 天` : `剩余 ${day} 天`;
}

function canRenew(o: any) {
  return canRenewOrder(o);
}
function canRevoke(o: any) {
  return Number(o.status) === 3;
}
function shortDay(v: any) {
  const s = String(v || '');
  return s.length >= 10 ? s.slice(5, 10) : s;
}

/* ---------------- 批量选择 ---------------- */
const allPicked = computed(() => filtered.value.length > 0 && filtered.value.every((o) => picked.value.includes(o.id)));
const somePicked = computed(() => !allPicked.value && filtered.value.some((o) => picked.value.includes(o.id)));

const bulkSummary = computed(() => {
  const list = orders.value.filter((o) => picked.value.includes(o.id));
  const now = list.filter((o) => renewPlan(o).group === 'now').length;
  const blocked = list.filter((o) => renewPlan(o).group === 'blocked').length;
  return `${now} 张可立即续签${blocked ? ` · ${blocked} 张无法续签` : ''}`;
});

const bulkGroups = computed(() => {
  const list = orders.value.filter((o) => picked.value.includes(o.id)).map((o) => ({ o, plan: renewPlan(o) }));
  const order: ('now' | 'later' | 'blocked')[] = ['now', 'later', 'blocked'];
  return order.map((k) => ({ key: k, rows: list.filter((r) => r.plan.group === k) })).filter((g) => g.rows.length);
});

function togglePick(id: number) {
  picked.value = picked.value.includes(id) ? picked.value.filter((x) => x !== id) : [...picked.value, id];
}

function toggleAll() {
  const ids = filtered.value.map((o) => o.id);
  picked.value = allPicked.value ? picked.value.filter((x) => !ids.includes(x)) : Array.from(new Set([...picked.value, ...ids]));
}

const bulkSubtitle = computed(() => {
  if (bulkDone.value) return `共 ${bulkDone.value.total} 张，结果逐条列出；被跳过的订单没有改动`;
  if (bulkJobRunning.value && bulkJob.value) return `已提交续签，后台任务 #${bulkJob.value.id} 正在逐张推进；可点「后台运行」关闭弹窗`;
  if (bulkBusy.value) return '正在向服务端提交续签请求，请稍候…';
  return `${bulkPicked.value.length} 张已选，按到期情况分成三组；勾选「建议现在续签」中的订单逐张提交`;
});

const blSelectedCount = computed(() => bulkPicked.value.length);

const blProgressDone = computed(() => {
  if (bulkDone.value) return bulkDone.value.total;
  const skipped = bulkPicked.value.filter((id) => bulkStates.value[id]?.s === 'skip').length;
  if (bulkJob.value) return Math.min(bulkPicked.value.length, skipped + bulkJob.value.done);
  return skipped;
});

const blProgress = computed(() => {
  if (bulkDone.value) return 100;
  const total = Math.max(1, bulkPicked.value.length);
  return Math.min(100, Math.round((blProgressDone.value / total) * 100));
});

const bulkRunningText = computed(() => {
  if (bulkJobRunning.value && bulkJob.value) return `后台处理中 ${blProgressDone.value} / ${blSelectedCount.value} 张`;
  if (bulkBusy.value) return '正在提交续签…';
  return '续签处理中…';
});

function blRowBadge(r: { o: any; plan: { group: string; reason: string } }) {
  const st = bulkStates.value[r.o.id];
  if (st) return BL_STATE_META[st.s];
  if (bulkRunning.value) {
    return r.plan.group === 'now'
      ? { label: '未勾选', cls: 'neutral', spin: false }
      : { label: '不提交', cls: 'neutral', spin: false };
  }
  return null;
}

function blRowNote(r: { o: any; plan: { group: string; reason: string } }) {
  const st = bulkStates.value[r.o.id];
  return st ? st.note : r.plan.reason;
}

const bulkResultRows = computed(() =>
  bulkPicked.value.map((id) => {
    const o = orders.value.find((x) => x.id === id);
    const st = bulkStates.value[id] || ({ s: 'skip', note: '未提交' } as BulkRowState);
    const meta = BL_STATE_META[st.s];
    return {
      id,
      domain: o?.domains?.[0] || o?.typename || `证书订单 #${id}`,
      label: meta.label,
      cls: meta.cls,
      note: st.note || meta.label,
    };
  }),
);

function toggleBulkPick(id: number) {
  if (bulkRunning.value) return;
  bulkPicked.value = bulkPicked.value.includes(id) ? bulkPicked.value.filter((x) => x !== id) : [...bulkPicked.value, id];
}

function openBulk() {
  if (bulkRunning.value) {
    bulkOpen.value = true;
    return;
  }
  bulkDone.value = null;
  bulkError.value = '';
  bulkStates.value = {};
  bulkJob.value = null;
  bulkPicked.value = bulkGroups.value.find((g) => g.key === 'now')?.rows.map((r) => r.o.id) || [];
  bulkOpen.value = true;
}

function hideBulk() {
  bulkOpen.value = false;
  // 批量任务仍在跑：不清理选择，批量条保留「查看进度」入口；结束后再清空
  if (!bulkRunning.value && bulkDone.value) picked.value = [];
}

let bulkTimer: ReturnType<typeof setTimeout> | null = null;
let bulkPollSeq = 0;

function clearBulkTimer() {
  if (bulkTimer) {
    clearTimeout(bulkTimer);
    bulkTimer = null;
  }
}

function applyBulkJobResult(job: any) {
  const list: any[] = Array.isArray(job?.result) ? job.result : [];
  if (!list.length) return;
  const next = { ...bulkStates.value };
  for (const r of list) {
    const id = Number(r?.id);
    if (!id || !bulkPicked.value.includes(id)) continue;
    const ok = r?.ok !== false && !(Number(r?.code ?? 0) < 0);
    if (!ok) {
      next[id] = { s: 'fail', note: String(r?.error || '后台处理失败') };
      continue;
    }
    const code = Number(r?.code ?? 0);
    if (code === 3) next[id] = { s: 'done', note: '证书已签发' };
    else if (code === 1) next[id] = { s: 'sent', note: '等待 DNS 验证' };
    else if (code === 2) next[id] = { s: 'running', note: '正在验证签发' };
    else next[id] = { s: 'sent', note: '后台处理中' };
  }
  bulkStates.value = next;
}

function finishBulk(jobMissing = false) {
  clearBulkTimer();
  bulkPollSeq += 1;
  bulkJobRunning.value = false;
  bulkJob.value = null;
  const next = { ...bulkStates.value };
  for (const id of bulkPicked.value) {
    const cur = next[id];
    if (!cur) next[id] = { s: 'skip', note: '未提交' };
    else if (cur.s === 'sending') next[id] = { s: 'fail', note: '提交请求未完成' };
    else if (cur.s === 'sent' || cur.s === 'running') {
      // 轮询已写入的逐条说明（如「等待 DNS 验证」）保留，只替换初始占位文案
      const keepNote = cur.note && cur.note !== '已提交续签，等待后台处理';
      next[id] = { s: 'sent', note: keepNote ? cur.note : jobMissing ? '已提交续签，后台逐张处理中' : '已提交续签' };
    }
  }
  bulkStates.value = next;
  const skipped = bulkPicked.value
    .filter((id) => next[id]?.s === 'skip')
    .map((id) => ({ id, reason: next[id].note }));
  const failed = bulkPicked.value
    .filter((id) => next[id]?.s === 'fail')
    .map((id) => ({ id, reason: next[id].note }));
  const applied = bulkPicked.value.filter((id) => ['sent', 'running', 'done'].includes(next[id]?.s || '')).length;
  bulkDone.value = { applied, skipped, failed, total: bulkPicked.value.length, jobMissing };
  const parts = [`已提交 ${applied} 张`];
  if (skipped.length) parts.push(`跳过 ${skipped.length} 张`);
  if (failed.length) parts.push(`失败 ${failed.length} 张`);
  toast.ok(`批量续签：${parts.join('，')}`);
  void load(true);
  if (!bulkOpen.value) picked.value = [];
}

async function pollBulkJob(jobId: number) {
  const seq = bulkPollSeq;
  try {
    const res = await api<any>('GET', `/jobs/${jobId}`, undefined, { cache: false });
    if (seq !== bulkPollSeq || !bulkJobRunning.value) return;
    // 部分预览/旧后端没有作业详情：保留「已提交」逐条状态，结束轮询
    if (res?.code !== 0 || !res.data) {
      finishBulk(true);
      return;
    }
    const job = res.data;
    if (bulkJob.value) {
      bulkJob.value = {
        id: jobId,
        status: String(job.status || ''),
        total: Number(job.total || bulkJob.value.total),
        done: Number(job.done || 0),
        failed: Number(job.failed || 0),
      };
    }
    applyBulkJobResult(job);
    if (['success', 'partial', 'failed'].includes(String(job.status))) {
      finishBulk(false);
      return;
    }
    bulkTimer = setTimeout(() => {
      bulkTimer = null;
      void pollBulkJob(jobId);
    }, 1500);
  } catch {
    if (seq !== bulkPollSeq) return;
    finishBulk(true);
  }
}

async function runBulk() {
  if (bulkBusy.value || bulkJobRunning.value || !bulkPicked.value.length) return;
  bulkBusy.value = true;
  bulkDone.value = null;
  bulkError.value = '';
  const next: Record<number, BulkRowState> = {};
  bulkPicked.value.forEach((id) => {
    next[id] = { s: 'sending', note: '正在提交续签请求…' };
  });
  bulkStates.value = next;
  try {
    const res = await api<any>('POST', '/cert/orders/batch-renew', { ids: bulkPicked.value });
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '提交失败');
    const d = res?.data ?? res;
    const skipped: { id: number; reason: string }[] = Array.isArray(d?.skipped)
      ? d.skipped.map((x: any) => ({ id: Number(x?.id) || 0, reason: String(x?.reason || '无法续签') }))
      : [];
    const targets: number[] = Array.isArray(d?.ids) ? d.ids.map((x: any) => Number(x) || 0).filter(Boolean) : [];
    const skippedMap = new Map<number, string>(skipped.map((x) => [x.id, x.reason]));
    const nextRows: Record<number, BulkRowState> = { ...bulkStates.value };
    for (const id of bulkPicked.value) {
      if (skippedMap.has(id)) nextRows[id] = { s: 'skip', note: skippedMap.get(id) || '无法续签' };
      else if (targets.includes(id)) nextRows[id] = { s: 'sent', note: '已提交续签，等待后台处理' };
      else nextRows[id] = { s: 'fail', note: '服务端没有接受这张订单' };
    }
    bulkStates.value = nextRows;
    const jobId = Number(d?.job_id || 0);
    if (jobId > 0 && targets.length) {
      bulkJob.value = { id: jobId, status: 'pending', total: targets.length, done: 0, failed: 0 };
      bulkJobRunning.value = true;
      bulkPollSeq += 1;
      void pollBulkJob(jobId);
    } else {
      finishBulk();
    }
  } catch (e: any) {
    const msg = e?.message || '批量续签失败';
    const nextRows = { ...bulkStates.value };
    for (const id of bulkPicked.value) {
      if (nextRows[id]?.s === 'sending') nextRows[id] = { s: 'fail', note: msg };
    }
    bulkStates.value = nextRows;
    bulkError.value = msg;
    toast.error(msg);
  } finally {
    bulkBusy.value = false;
  }
}

async function bulkAuto(v: 0 | 1) {
  if (bulkAutoBusy.value !== null || bulkRunning.value) return;
  const ids = [...picked.value];
  bulkAutoBusy.value = v;
  let n = 0;
  let failed = 0;
  try {
    for (const id of ids) {
      const o = orders.value.find((x) => x.id === id);
      if (!o || Number(o.isauto) === v) continue;
      try {
        const res = await api<any>('POST', `/cert/orders/${id}/setauto`, { isauto: v });
        if (res?.code !== undefined && res.code !== 0) throw new Error(res?.msg || '设置失败');
        o.isauto = v;
        n++;
      } catch {
        failed++;
      }
    }
    const action = v ? '开启' : '关闭';
    if (n && failed) toast.warn(`已${action} ${n} 张的自动续签，${failed} 张设置失败`);
    else if (n) toast.ok(`已${action} ${n} 张的自动续签`);
    else if (failed) toast.error(`${failed} 张证书的自动续签设置失败`);
    else toast.warn('所选证书已经是这个状态');
  } finally {
    bulkAutoBusy.value = null;
  }
}

function exportCsv() {
  const list = orders.value
    .filter((o) => picked.value.includes(o.id))
    .map((o) => ({ ...o, deployCount: deployCount(o) }));
  downloadText(`证书清单-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(list));
  toast.ok(`已导出 ${list.length} 张证书清单`);
}

/* ---------------- DNS 验证 ---------------- */
function openDns(o: any) {
  selected.value = null;
  dnsTarget.value = o;
  dnsCheck.value = null;
  dnsError.value = '';
  copied.value = '';
  void checkDns();
}

function closeDns() {
  dnsReqSeq += 1;
  dnsTarget.value = null;
  dnsCheck.value = null;
  dnsChecking.value = false;
  dnsError.value = '';
}

function hostZone(host: string) {
  const s = String(host || '');
  const i = s.indexOf('.');
  return i > 0 ? s.slice(i + 1) : s;
}

const matchedCount = computed(() => dnsCheck.value?.records.filter((r) => r.matched).length || 0);

async function checkDns() {
  if (!dnsTarget.value || dnsChecking.value) return;
  const target = dnsTarget.value;
  const seq = ++dnsReqSeq;
  dnsChecking.value = true;
  dnsError.value = '';
  try {
    const res = await api<any>('POST', `/cert/orders/${target.id}/dns-check`, {});
    if (seq !== dnsReqSeq) return;
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '检测失败');
    dnsCheck.value = normalizeDnsCheck(res?.data, target.id);
    if (dnsCheck.value.state === 'ok') toast.ok('验证记录已生效，签发会自动继续');
    else if (dnsCheck.value.state === 'stale') toast.warn('查到了记录，但值与本次申请不一致');
    else if (dnsCheck.value.state === 'missing') toast.warn('公网 DNS 还没查到记录，稍等 TTL 生效后再查');
  } catch (e: any) {
    if (seq !== dnsReqSeq) return;
    dnsError.value = e?.message || '检测失败，请稍后重试';
    toast.error(e?.message || '检测失败');
  } finally {
    if (seq === dnsReqSeq) dnsChecking.value = false;
  }
}

let copyTimer: ReturnType<typeof setTimeout> | null = null;
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  copied.value = text;
  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copied.value = '';
    copyTimer = null;
  }, 1600);
}

function dayTone(o: any) {
  const d = o?.end_day;
  if (d === null || d === undefined) return '';
  if (Number(d) < 0) return 'bad';
  if (Number(d) <= 30) return 'warn';
  return '';
}

/* ---------------- 列表加载 ---------------- */
async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const opts = force ? { force: true, cache: false } : undefined;
    const [res, dep] = await Promise.all([
      api<any>('GET', '/cert/orders', { limit: 200, offset: 0 }, opts),
      api<any>('GET', '/deploy/tasks', { limit: 200, offset: 0 }, opts).catch(() => null),
    ]);
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '证书列表加载失败');
    orders.value = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
    orderTotal.value = Number(res?.total ?? orders.value.length);
    const depData = dep?.data !== undefined ? dep.data : dep;
    deployments.value = Array.isArray(depData) ? depData : Array.isArray(depData?.list) ? depData.list : [];
    loadedOnce.value = true;
    loadError.value = false;
    // 刷新后让已打开的详情抽屉跟随最新订单状态
    if (selected.value) {
      const fresh = orders.value.find((x) => x.id === selected.value.id);
      if (fresh) selected.value = fresh;
    }
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
      orders.value = [];
      deployments.value = [];
    } else {
      toast.error('刷新失败，当前显示的是上一次的证书列表');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

async function reload() {
  await load(true);
}

async function loadLogs(id: number) {
  const seq = ++logReqSeq;
  logsLoading.value = true;
  logsError.value = false;
  logs.value = [];
  try {
    const res = await api<any>('GET', `/cert/orders/${id}/log`, undefined, { cache: false });
    if (seq !== logReqSeq) return;
    // 后端 /log 返回文本；mock 返回 { list }；订单没有处理日志时 code=-1/msg=无日志，
    // 由 parseCertLogResponse 归一为「空记录」而不是读取失败。
    const result = parseCertLogResponse(res);
    if (result.error) throw new Error(result.error || '操作记录读取失败');
    logs.value = result.rows;
  } catch {
    if (seq !== logReqSeq) return;
    logs.value = [];
    logsError.value = true;
  } finally {
    if (seq === logReqSeq) logsLoading.value = false;
  }
}

function retryLogs() {
  if (!selected.value || logsLoading.value) return;
  void loadLogs(selected.value.id);
}

async function openDetail(o: any) {
  selected.value = o;
  logs.value = [];
  logsError.value = false;
  await loadLogs(o.id);
}

async function toggleAuto(o: any) {
  if (autoBusy.value !== null) return;
  const target = Number(o.isauto) === 1 ? 0 : 1;
  autoBusy.value = o.id;
  try {
    const res = await api<any>('POST', `/cert/orders/${o.id}/setauto`, { isauto: target });
    if (res?.code !== undefined && res.code !== 0) throw new Error(res.msg || '设置失败');
    o.isauto = target;
    const fresh = orders.value.find((x) => x.id === o.id);
    if (fresh && fresh !== o) fresh.isauto = target;
    if (selected.value?.id === o.id) selected.value = fresh || o;
    toast.ok(target ? '已开启自动续签' : '已关闭自动续签');
  } catch (e: any) {
    toast.error(e?.message || '设置失败');
  } finally {
    autoBusy.value = null;
  }
}

async function renew(o: any) {
  if (busy.value) return;
  busy.value = o.id;
  const isIssued = Number(o.status) === 3;
  try {
    // 已签发的证书 process 会直接返回 3（幂等空操作），必须先 reset 重新走签发；
    // 失败的订单保留现场从失败步骤继续，不重置。
    const res = await api<any>('POST', `/cert/orders/${o.id}/process`, isIssued ? { reset: 1 } : {});
    if (res?.code !== undefined && res.code !== 0) throw new Error(res?.msg || '续签提交失败');
    toast.ok(res?.msg || (isIssued ? '已提交续签' : '已重新提交签发'));
  } catch (e: any) {
    toast.error(e?.message || '续签提交失败');
  } finally {
    busy.value = null;
    // 处理失败时后端已经把订单状态和 error 写回库，页面必须跟着刷新，
    // 否则失败后列表还停在「已签发」，看起来像什么都没发生。
    await load(true);
    const fresh = orders.value.find((x) => x.id === o.id);
    if (fresh && selected.value?.id === o.id) selected.value = fresh;
  }
}

function askRevoke(o: any) {
  if (revokeBusy.value) return;
  revokeTarget.value = o;
}
async function confirmRevoke() {
  if (!revokeTarget.value || revokeBusy.value) return;
  const target = revokeTarget.value;
  revokeBusy.value = true;
  try {
    const res = await api<any>('POST', `/cert/orders/${target.id}/revoke`, {});
    if (res?.code !== undefined && res.code !== 0) throw new Error(res?.msg || '吊销失败');
    toast.ok('证书已吊销');
    revokeTarget.value = null;
    if (selected.value?.id === target.id) selected.value = null;
    await load(true);
  } catch (e: any) {
    toast.error(e?.message || '吊销失败');
  } finally {
    revokeBusy.value = false;
  }
}

function gotoLegacy(path: string) {
  router.push(path);
}
function clearFilter() {
  kw.value = '';
  status.value = 'all';
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (revokeTarget.value) revokeTarget.value = null;
    else if (bulkOpen.value) hideBulk();
    else selected.value = null;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  void load();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  clearBulkTimer();
  bulkPollSeq += 1;
  dnsReqSeq += 1;
  logReqSeq += 1;
  if (copyTimer) clearTimeout(copyTimer);
});
</script>

<style scoped>
.cell-cert {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.cert-ico {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--text-3);
}
.cert-ico svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.cert-ico.lg {
  width: 40px;
  height: 40px;
  border-radius: 12px;
}
.cert-ico.lg svg {
  width: 20px;
  height: 20px;
}
.cert-ico.valid {
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  color: var(--ok);
}
.cert-ico.expiring {
  background: color-mix(in srgb, var(--warn) 13%, transparent);
  color: var(--warn);
}
.cert-ico.expired,
.cert-ico.failed {
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
}
.cert-ico.pending {
  background: color-mix(in srgb, var(--info) 12%, transparent);
  color: var(--info);
}

.cell-cert .tt {
  min-width: 0;
}
.cell-cert .nline {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.cell-cert .n {
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cell-cert .sub {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 2px;
  font-size: 10.5px;
}
.issuer {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: block;
}
.status-inline {
  display: none;
}

/* 到期进度 */
.expiry {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.expiry .bar {
  flex: 1;
  height: 5px;
  min-width: 72px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
  overflow: hidden;
}
.expiry .bar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--ok);
}
.expiry.warn .bar i {
  background: var(--warn);
}
.expiry.danger .bar i {
  background: var(--danger);
}
.expiry.muted .bar i {
  background: var(--text-4);
}
.expiry .d {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  flex: 0 0 auto;
}
.expiry.warn .d {
  color: var(--warn);
}
.expiry.danger .d {
  color: var(--danger);
}

.cert-error {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 16px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 24%, transparent);
  color: var(--danger);
  font-size: 12px;
  line-height: 1.6;
}
.cert-error svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  flex: 0 0 auto;
  margin-top: 2px;
}

.domain-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.domain-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--surface-2);
  font-size: 12px;
  color: var(--text-2);
}
.domain-row .mono {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.log-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.log-row {
  display: flex;
  gap: 9px;
  font-size: 12px;
}
.log-row .dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  margin-top: 7px;
  flex: 0 0 auto;
}
.log-row .t {
  color: var(--text-2);
}
.log-row .m {
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 1px;
}






tbody tr {
  cursor: pointer;
}

@container (max-width: 1180px) {
  .status-inline {
    display: inline-flex;
  }
  .deploy-col {
    display: none !important;
  }
}

@container (max-width: 760px) {
  .kpi-row {
    grid-template-columns: 1fr 1fr;
  }
  .dtable td.deploy-col {
    display: flex !important;
  }
  .expiry .bar {
    max-width: 100px;
  }
  .cell-cert .sub .chip {
    display: none;
  }
}

/* ---------------- 批量选择 ---------------- */
.sel-col {
  width: 34px;
  padding-right: 0 !important;
}
.cbx {
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--line-2);
  border-radius: 5px;
  background: transparent;
  color: transparent;
  cursor: pointer;
  padding: 0;
  transition: all 0.14s;
}
.cbx svg {
  width: 11px;
  height: 11px;
  stroke-width: 3.4;
}
.cbx:hover {
  border-color: var(--accent);
}
.cbx.on {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.cbx .half {
  width: 7px;
  height: 1.5px;
  border-radius: 1px;
  background: var(--accent);
}
tr.is-picked td {
  background: color-mix(in srgb, var(--accent) 5%, transparent);
}

.bulkbar {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  flex-wrap: wrap;
}
.bulk-n {
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
}
.bulk-n b {
  font-family: var(--font-mono);
  font-size: 14px;
  color: var(--accent);
  margin-right: 2px;
}
.bulk-hint {
  font-size: 10px;
  color: var(--text-4);
  margin-right: auto;
  white-space: nowrap;
}

/* ---------------- 批量续签弹窗 ---------------- */
.bl-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.bl-group {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}
.bl-ghead {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 11px;
  background: color-mix(in srgb, var(--surface-2) 65%, transparent);
  border-bottom: 1px solid var(--line);
  font-size: 10px;
  color: var(--text-4);
}
.bl-row {
  display: grid;
  grid-template-columns: 17px minmax(0, 1.3fr) minmax(0, 1.5fr) minmax(86px, auto);
  align-items: center;
  gap: 10px;
  padding: 8px 11px;
  border-bottom: 1px solid var(--line);
}
.bl-row.muted {
  opacity: 0.48;
}
.bl-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.bl-state {
  height: 18px;
  font-size: 9px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.bl-state :deep(.a-spinner-ring) {
  width: 9px;
  height: 9px;
  border-width: 1.4px;
}
.bl-progress {
  margin: 0 0 12px;
  padding: 9px 11px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
}
.bl-ptext {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 10.5px;
  color: var(--text-2);
}
.bl-ptext span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.bl-ptext b {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 550;
  color: var(--text);
  white-space: nowrap;
}
.bl-pbar {
  height: 5px;
  border-radius: 99px;
  margin-top: 7px;
  overflow: hidden;
  background: color-mix(in srgb, var(--text) 9%, transparent);
}
.bl-pbar i {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--accent);
  transition: width 0.25s var(--ease);
}
.bl-error {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0 0 10px;
  padding: 8px 10px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 22%, transparent);
  color: var(--danger);
  font-size: 11px;
  line-height: 1.5;
}
.bl-error svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.bl-results {
  width: 100%;
  max-height: 196px;
  overflow: auto;
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
}
.bl-res {
  display: grid;
  grid-template-columns: 46px minmax(0, 1.25fr) 62px minmax(0, 1.5fr);
  align-items: center;
  gap: 7px;
  padding: 5px 8px;
  border-radius: 7px;
  background: var(--surface-2);
  font-size: 10.5px;
}
.bl-res code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
}
.bl-res b {
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bl-res .chip {
  height: 18px;
  padding: 0 5px;
  font-size: 9px;
  justify-content: center;
}
.bl-res em {
  font-style: normal;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bl-stats b.bad {
  color: var(--danger);
}
.bulk-run {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
  color: var(--text-2);
  white-space: nowrap;
}
.bl-row:last-child {
  border-bottom: 0;
}
.bl-row.off {
  opacity: 0.62;
}
.bl-dash {
  text-align: center;
  color: var(--text-4);
  font-size: 11px;
}
.bl-dom {
  min-width: 0;
}
.bl-dom b {
  display: block;
  font-size: 11.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bl-dom span {
  display: block;
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--text-4);
}
.bl-why {
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-3);
}
.bl-day {
  text-align: right;
  font-size: 10px;
  font-family: var(--font-mono);
  color: var(--text-4);
  white-space: nowrap;
}
.bl-day.warn {
  color: var(--warn);
}
.bl-day.bad {
  color: var(--danger);
}
.bl-done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 16px 8px 8px;
  text-align: center;
}
.bl-done-ic {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--ok) 14%, transparent);
  color: var(--ok);
  margin-bottom: 3px;
}
.bl-done-ic svg {
  width: 20px;
  height: 20px;
  stroke-width: 2.6;
}
.bl-done b {
  font-size: 13px;
}
.bl-stats {
  display: flex;
  gap: 22px;
  margin: 8px 0 2px;
}
.bl-stats span {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  font-size: 9.5px;
  color: var(--text-4);
}
.bl-stats b {
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 550;
  color: var(--text-2);
}
.bl-stats b.ok {
  color: var(--ok);
}
.bl-done p {
  margin: 4px 0 0;
  max-width: 420px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-4);
}
.bl-done code {
  font-family: var(--font-mono);
  color: var(--accent);
}

/* ---------------- DNS 验证抽屉 ---------------- */
.dns-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.dns-state {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--surface-2) 70%, transparent);
  border: 1px solid var(--line);
}
.dns-state.ok {
  background: color-mix(in srgb, var(--ok) 8%, transparent);
  border-color: color-mix(in srgb, var(--ok) 26%, transparent);
}
.dns-state.missing {
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
}
.dns-state.stale {
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  border-color: color-mix(in srgb, var(--warn) 26%, transparent);
}
.dns-state .dt-dot {
  margin-top: 5px;
}
.dns-state b {
  font-size: 13px;
}
.dns-state p {
  margin: 3px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.dns-label {
  font-size: 11px;
  font-weight: 550;
  color: var(--text-2);
  margin-bottom: 7px;
  letter-spacing: 0.02em;
}
.dns-rec {
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
}
.dns-rec-t {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 6px;
}
.dns-rec-t span {
  font-size: 11.5px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dns-val {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--surface);
  border: 1px solid var(--line-2);
}
.dns-val code {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-1);
  word-break: break-all;
  line-height: 1.5;
}
.icon-btn.sm {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
}
.icon-btn.sm svg {
  width: 12px;
  height: 12px;
}
.dns-meta {
  margin-top: 7px;
  font-size: 10px;
  color: var(--text-4);
}
.dns-meta code {
  font-family: var(--font-mono);
  color: var(--text-3);
}
.dns-kv {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px dashed var(--line);
  font-size: 11.5px;
}
.dns-kv:last-of-type {
  border-bottom: 0;
}
.dns-kv span {
  width: 84px;
  flex: 0 0 auto;
  color: var(--text-4);
}
.dns-kv b {
  font-weight: 500;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dns-kv b.bad {
  color: var(--danger);
  font-family: var(--font-mono);
  font-size: 9.5px;
}
.dns-note {
  margin: 8px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.dns-tip {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--warn) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 22%, transparent);
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.dns-tip svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  color: var(--warn);
  margin-top: 1px;
}

.dns-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 26px 4px;
  font-size: 12px;
  color: var(--text-3);
}
.dns-loading .spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 1.6px solid color-mix(in srgb, var(--accent) 26%, transparent);
  border-top-color: var(--accent);
  animation: cert-spin 0.8s linear infinite;
}
@keyframes cert-spin {
  to {
    transform: rotate(360deg);
  }
}
.dns-loading :deep(svg) {
  width: 14px;
  height: 14px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.dns-label em {
  font-style: normal;
  font-weight: 400;
  font-size: 10px;
  color: var(--text-4);
  margin-left: 6px;
}
.dns-rec.ok {
  border-color: color-mix(in srgb, var(--ok) 30%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, transparent);
}
.dns-rec-t .chip {
  margin-left: auto;
  flex: 0 0 auto;
  height: 18px;
  font-size: 9px;
  padding: 0 5px;
}
.dns-val em {
  flex: 0 0 auto;
  font-style: normal;
  font-size: 9px;
  letter-spacing: 0.04em;
  color: var(--text-4);
  width: 42px;
}
.dns-val.now {
  margin-top: 5px;
  background: color-mix(in srgb, var(--text) 3%, var(--surface));
}
.dns-val.now.bad code {
  color: var(--danger);
}
.dns-rec.ok .dns-val.now code {
  color: var(--ok);
}
.bl-skip {
  margin: 8px 0 2px;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 132px;
  overflow: auto;
  text-align: left;
  width: 100%;
  max-width: 420px;
}
.bl-skip li {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 5px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--danger) 6%, transparent);
  font-size: 10.5px;
  color: var(--text-3);
}
.bl-skip code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.warn-link {
  color: var(--warn) !important;
}

@media (max-width: 900px) {
  .sel-col,
  .bulkbar {
    display: none;
  }
}
@media (max-width: 600px) {
  .bl-row {
    grid-template-columns: 17px minmax(0, 1fr) minmax(72px, auto);
    row-gap: 3px;
  }
  .bl-why {
    grid-column: 2 / 3;
    font-size: 9.5px;
  }
  .bl-right {
    grid-column: 3;
    grid-row: 1 / span 2;
  }
  .bl-res {
    grid-template-columns: 42px minmax(0, 1fr) 58px;
  }
  .bl-res em {
    grid-column: 2 / -1;
    white-space: normal;
  }
}

/* ---------------- 阶段 8：证书域骨架与反馈 ---------------- */
.cert-m-kpi-v {
  display: inline-block;
  width: 54px;
  height: 26px;
  border-radius: 7px;
  vertical-align: middle;
}
.cert-m-kpi-d {
  display: inline-block;
  width: 118px;
  height: 10px;
  vertical-align: middle;
}
.cert-kpi-na {
  color: var(--text-4);
}
.cert-m-facet {
  display: inline-block;
  width: 14px;
  height: 10px;
  margin-left: 2px;
  vertical-align: middle;
}
.cap-pill:disabled {
  cursor: default;
}

.cert-mtable .sk-b {
  display: inline-block;
  vertical-align: middle;
}
.cert-mtable th .sk-b {
  display: block;
}
.cert-m-cbx {
  width: 17px;
  height: 17px;
  border-radius: 5px;
  margin: 0 auto;
}
.cert-mtable .cert-m-ico {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  border-radius: 9px;
}
.cert-mtable .tt {
  flex: 1;
  min-width: 0;
}
.cert-mtable .nline {
  display: flex;
  align-items: center;
  gap: 7px;
}
.cert-m-name {
  display: block;
  width: 120px;
  max-width: 46%;
  height: 12px;
}
.cert-m-chip {
  width: 40px;
  height: 15px;
  border-radius: 99px;
}
.cert-m-sub {
  display: block;
  width: 76px;
  height: 9px;
  margin-top: 6px;
}
.cert-m-line {
  width: 88px;
  height: 10px;
}
.cert-m-line.short {
  width: 50px;
}
.cert-m-bar {
  flex: 1;
  height: 5px;
  border-radius: 99px;
  max-width: 112px;
}
.cert-m-day {
  width: 46px;
  height: 9px;
}
.cert-m-sw {
  width: 30px;
  height: 16px;
  border-radius: 99px;
  vertical-align: middle;
}
.cert-m-pill {
  width: 46px;
  height: 18px;
  border-radius: 99px;
  vertical-align: middle;
}
.cert-m-act {
  width: 76px;
  height: 11px;
}
.cert-loaderr svg {
  width: 30px;
  height: 30px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.6;
}

.cert-m-logdot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-top: 6px;
  flex: 0 0 auto;
}
.cert-m-logline {
  display: block;
  width: 72%;
  height: 10px;
}
.cert-m-logtime {
  display: block;
  width: 96px;
  height: 8px;
  margin-top: 6px;
}
.cert-logerr {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 20%, transparent);
  color: var(--danger);
  font-size: 11px;
}
.cert-logerr svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.cert-logerr .btn {
  margin-left: auto;
}

.dns-mirror .dns-state {
  align-items: center;
}
.dns-m-state-ic {
  display: block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex: 0 0 auto;
  margin-top: 0;
}
.dns-m-line {
  display: block;
  width: 86px;
  height: 12px;
  margin-bottom: 6px;
}
.dns-m-line.short {
  width: 62%;
  height: 9px;
  margin-bottom: 0;
}
.dns-m-label {
  display: inline-block;
  width: 64px;
  height: 10px;
}
.dns-m-chip {
  display: inline-block;
  width: 32px;
  height: 12px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.dns-m-host {
  display: inline-block;
  width: 170px;
  max-width: 60%;
  height: 10px;
}
.dns-m-val {
  display: block;
  flex: 1;
  height: 10px;
}
.dns-checking {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2px 0 6px;
}
.dns-fail {
  padding: 16px 6px;
}
.dns-fail span {
  line-height: 1.55;
}
.dns-val .copy-rec.copied {
  color: var(--ok);
}
</style>
