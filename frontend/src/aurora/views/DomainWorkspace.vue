<template>
  <section class="view is-active">
    <button type="button" class="backlink" @click="router.push('/v2/domains')">
      <ArrowBackOutline />全部域名
    </button>

    <!-- ============ 工作台头部 ============ -->
    <div class="workspace-head">
      <div class="ava" :style="{ background: provider.color }">{{ provider.initial }}</div>
      <div class="ws-title">
        <h1>
          {{ domainName || (domainLoaded ? '域名不存在' : '加载中…') }}
          <span class="chip" :class="health.cls"><i class="g" />{{ health.label }}</span>
        </h1>
        <div class="meta">
          <span class="chip dns">{{ provider.name }}</span>
          <span v-if="accountName" class="chip neutral">{{ accountName }}</span>
          <span v-if="domain?.category" class="chip neutral">{{ domain.category }}</span>
          <span class="mono dim">#{{ domainId }}</span>
        </div>
      </div>
      <div class="ws-actions">
        <button class="btn" :disabled="!records.length" @click="router.push(`/v2/domains/${domainId}/copy`)">
          <CopyOutline />复制到…
        </button>
        <button class="btn" :disabled="!records.length" @click="exportCsv">
          <DownloadOutline />导出
        </button>
        <button class="btn btn-primary" :disabled="!writable || !domain" @click="openAdd">
          <AddOutline />添加记录
        </button>
      </div>
    </div>

    <!-- ============ 状态带 ============ -->
    <div class="healthstrip">
      <div class="hs">
        <div class="ic" :style="health.tone">
          <CheckmarkCircleOutline v-if="health.ok" />
          <WarningOutline v-else />
        </div>
        <div>
          <div class="l">解析状态</div>
          <div class="v">{{ health.detail }}</div>
        </div>
      </div>
      <div class="hs">
        <div class="ic"><LayersOutline /></div>
        <div>
          <div class="l">{{ hasFilter ? '筛选结果' : '记录总数' }}</div>
          <div class="v">{{ total }} 条{{ hasFilter ? '' : ` · ${enabledCount} 启用` }}</div>
        </div>
      </div>
      <div class="hs">
        <div class="ic" style="background: color-mix(in srgb, var(--violet) 12%, transparent); color: var(--violet)">
          <GitBranchOutline />
        </div>
        <div>
          <div class="l">类型分布</div>
          <div class="v">{{ typeSummary }}</div>
        </div>
      </div>
      <div class="hs">
        <div class="ic" :style="expiryToneStyle"><TimeOutline /></div>
        <div>
          <div class="l">域名到期</div>
          <div class="v">{{ expiryText }}</div>
        </div>
      </div>
    </div>

    <!-- ============ 标签页 ============ -->
    <div class="tabs">
      <button v-for="t in tabs" :key="t.key" class="tab" :class="{ on: tab === t.key }" @click="switchTab(t)">
        {{ t.label }}
        <span v-if="t.count !== undefined" class="count">{{ t.count }}</span>
      </button>
    </div>

    <!-- ============ 解析记录 ============ -->
    <template v-if="tab === 'records'">
      <div class="ws-grid">
        <div>
          <!-- 快速添加 -->
          <div v-if="domain" class="quickadd">
            <div class="qform">
              <span class="ql">主机记录</span>
              <input v-model="quick.name" class="qh" placeholder="@" />
              <span class="ql">类型</span>
              <input v-model="quick.type" class="qt" placeholder="A" />
              <span class="ql">记录值</span>
              <input v-model="quick.value" class="qv" placeholder="203.0.113.10" @keyup.enter="submitQuick" />
            </div>
            <button class="btn btn-primary" :disabled="quickBusy || !writable" @click="submitQuick">
              {{ quickBusy ? '提交中…' : '快速添加' }}
            </button>
          </div>

          <!-- 工具栏 -->
          <div v-if="domain" class="record-toolbar">
            <div class="left">
              <div class="input" style="width: 210px">
                <SearchOutline />
                <input v-model="filter.keyword" placeholder="搜索主机记录 / 记录值" @keyup.enter="reload" />
              </div>
              <AuroraMenu :options="typeOptions" @select="setType">
                <button class="btn btn-sm">{{ filter.type || '类型：全部' }}<ChevronDownOutline /></button>
              </AuroraMenu>
              <AuroraMenu :options="lineOptions" @select="setLine">
                <button class="btn btn-sm">{{ filter.line || '线路：全部' }}<ChevronDownOutline /></button>
              </AuroraMenu>
              <button class="btn btn-sm" :class="{ on: filter.status === '0' }" @click="togglePaused">
                {{ filter.status === '0' ? '只看暂停' : '全部状态' }}
              </button>
              <button v-if="hasFilter" class="btn btn-sm btn-ghost" @click="clearFilter">清除</button>
            </div>
            <div class="right">
              <button class="btn btn-sm" @click="router.push('/v2/domains/' + domainId + '/import')">
                <CloudUploadOutline />导入
              </button>
              <button class="btn btn-sm" :disabled="!records.length" @click="exportCsv">
                <DownloadOutline />导出
              </button>
            </div>
          </div>

          <!-- 批量操作条 -->
          <div class="selbar" v-if="selectedIds.size">
            <div class="n">已选 <b>{{ selectedIds.size }}</b> 条</div>
            <button class="btn btn-sm" @click="batch('open')">启用</button>
            <button class="btn btn-sm" @click="batch('pause')">暂停</button>
            <button class="btn btn-sm" @click="openBatchRemark">改备注</button>
            <button class="btn btn-sm btn-danger" @click="askBatchDelete">删除</button>
            <button class="linkbtn" style="margin-left: auto" @click="clearSelection">取消选择</button>
          </div>

          <!-- 记录表 -->
          <div class="card tablecard">
            <div v-if="loading" class="sk-table">
              <div v-for="n in 8" :key="n" class="sk-row">
                <span class="sk-b" style="width: 22%" /><span class="sk-b" style="width: 38%" />
                <span class="sk-b" style="width: 10%" /><span class="sk-b" style="width: 12%" />
              </div>
            </div>

            <div v-else-if="!records.length" class="empty-state">
              <SearchOutline />
              <div>{{ !domain ? '域名不存在或无权访问' : hasFilter ? '没有匹配的记录' : '这个域名还没有解析记录' }}</div>
              <span>{{ !domain ? '确认域名 ID，或回到域名列表重新进入' : hasFilter ? '换个关键词或清空筛选' : '添加第一条记录，或从其他域名批量导入' }}</span>
              <button v-if="!domain" class="btn btn-sm" @click="router.push('/v2/domains')">返回域名列表</button>
              <button v-else-if="hasFilter" class="btn btn-sm" @click="clearFilter">清空筛选</button>
              <button v-else-if="writable" class="btn btn-sm btn-primary" @click="openAdd">添加记录</button>
            </div>

            <table v-else class="dtable fixed">
              <thead>
                <tr>
                  <th style="width: 34px">
                    <input type="checkbox" class="ck" :checked="allChecked" :indeterminate.prop="someChecked" @change="toggleAll" />
                  </th>
                  <th style="width: 126px">主机记录</th>
                  <th style="width: 66px">类型</th>
                  <th>记录值</th>
                  <th class="hide-m" style="width: 82px">线路</th>
                  <th class="hide-m" style="width: 64px">TTL</th>
                  <th style="width: 54px">状态</th>
                  <th style="width: 142px" />
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in records" :key="rid(r)" :class="{ sel: selectedIds.has(rid(r)), off: !isOn(r) }">
                  <td class="c-check">
                    <input type="checkbox" class="ck" :checked="selectedIds.has(rid(r))" @change="toggleOne(r)" />
                  </td>
                  <td class="c-main">
                    <div class="cell-name">
                      <span class="mono n" :title="rname(r)">{{ rname(r) || '@' }}</span>
                      <span class="rt mobile-only" :class="rtype(r)">{{ rtype(r) }}</span>
                    </div>
                  </td>
                  <td class="mobile-hide"><span class="rt" :class="rtype(r)">{{ rtype(r) }}</span></td>
                  <td class="c-value" data-l="记录值">
                    <div class="vline">
                      <span class="mono v" :title="rvalue(r)">{{ rvalue(r) }}</span>
                      <span v-if="Number(rmx(r)) > 0" class="chip neutral">MX {{ rmx(r) }}</span>
                      <span v-if="Number(rweight(r)) > 0" class="chip violet">权重 {{ rweight(r) }}</span>
                    </div>
                    <div v-if="rremark(r)" class="vremark" :title="rremark(r)">{{ rremark(r) }}</div>
                  </td>
                  <td data-l="线路">
                    <span class="chip" :class="String(rline(r)) === '默认' ? 'neutral' : 'info'">{{ rline(r) || '默认' }}</span>
                  </td>
                  <td class="mono" data-l="TTL">{{ rttl(r) }}</td>
                  <td data-l="状态" class="c-status" style="text-align: center">
                    <button class="switch" :class="{ on: isOn(r) }" :disabled="!writable" @click="toggleStatus(r)" />
                  </td>
                  <td class="c-actions">
                    <div class="row-actions">
                      <button class="linkbtn" :disabled="!writable" @click="openEdit(r)">编辑</button>
                      <button class="linkbtn" @click="copyValue(r)">复制</button>
                      <button class="linkbtn danger" :disabled="!writable" @click="askDelete(r)">删除</button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>

            <div v-if="!loading && total > pageSize" class="pager">
              <span class="dim">共 {{ total }} 条 · 第 {{ page }} / {{ pageCount }} 页</span>
              <div class="pg">
                <button class="btn btn-sm" :disabled="page <= 1" @click="goto(page - 1)">上一页</button>
                <button class="btn btn-sm" :disabled="page >= pageCount" @click="goto(page + 1)">下一页</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 右侧信息栏 -->
        <aside class="ws-side">
          <div class="card rail-card">
            <h4>域名信息</h4>
            <div class="info-row"><span class="k">解析服务商</span><span class="v">{{ provider.name }}</span></div>
            <div class="info-row"><span class="k">解析账户</span><span class="v">{{ accountName || '—' }}</span></div>
            <div class="info-row"><span class="k">记录数</span><span class="v tnum">{{ total }}</span></div>
            <div class="info-row"><span class="k">分类</span><span class="v">{{ domain?.category || '未分类' }}</span></div>
            <div class="info-row"><span class="k">到期时间</span><span class="v mono">{{ fmtDate(domain?.expiretime) }}</span></div>
          </div>

          <div class="card rail-card">
            <h4>快捷操作</h4>
            <div class="quick-actions">
              <button class="btn btn-sm btn-block" @click="router.push('/v2/certificates/new')">申请证书</button>
              <button class="btn btn-sm btn-block" @click="router.push('/v2/sites')">加入加速</button>
              <button class="btn btn-sm btn-block" @click="router.push(`/v2/tasks?new=switch&did=${domainId}`)">创建切换任务</button>
              <button class="btn btn-sm btn-block" @click="router.push('/v2/domains/' + domainId + '/import')">批量导入</button>
            </div>
          </div>

          <div class="card rail-card">
            <h4>记录类型说明</h4>
            <div class="legend-list">
              <div v-for="t in legend" :key="t.type" class="legend-row">
                <span class="rt" :class="t.type">{{ t.type }}</span>
                <span>{{ t.desc }}</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </template>

    <!-- ============ 权重解析 ============ -->
    <template v-else-if="tab === 'weight'">
      <div class="card tab-card">
        <div class="tab-intro">
          <div>
            <h3>权重解析</h3>
            <p>同一主机记录下的多条 A / AAAA 记录按权重比例分流。权重不必凑满 100，系统按占比计算。</p>
          </div>
          <span class="chip dns">阿里云专属</span>
        </div>

        <div v-if="weightLoading" class="tab-skel">
          <div v-for="i in 3" :key="i" class="tab-skel-row" />
        </div>

        <div v-else-if="!weightGroups.length" class="empty-state">
          <GitBranchOutline />
          <div>还没有可分配的权重记录</div>
          <span>在记录里为同一主机添加两条以上 A / AAAA 记录后，即可按权重分流</span>
        </div>

        <div v-else class="wg-list">
          <article v-for="wg in weightGroups" :key="wg.g.rr + (wg.g.Line || '')" class="wg">
            <header class="wg-head">
              <div class="wg-title">
                <b>{{ wg.g.rr === '@' ? '根域名' : wg.g.rr }}</b>
                <span class="mono">{{ wg.g.SubDomain || wg.g.rr + '.' + domainName }}</span>
              </div>
              <span class="chip" :class="wg.g.Open ? 'ok' : 'neutral'"><i class="g" />{{ wg.g.Open ? '分流中' : '已停用' }}</span>
              <span class="dim wg-meta">{{ wg.g.Line || '默认' }} · {{ wg.rows.length }} 条记录</span>
              <div class="wg-actions">
                <button class="btn btn-sm" :disabled="!writable" @click="openWeights(wg)">调整权重</button>
                <button class="switch" :class="{ on: wg.g.Open }" :disabled="!writable" title="启停分流" @click="toggleWeight(wg)" />
              </div>
            </header>

            <div v-if="wg.rows.length" class="wg-bar">
              <i v-for="row in wg.rows" :key="rid(row.r)" :style="{ width: row.pct + '%', background: row.color }" />
            </div>

            <div v-if="wg.rows.length" class="wg-cols">
              <span>记录值</span>
              <span>权重</span>
              <span>占比</span>
            </div>
            <div v-if="wg.rows.length" class="wg-rows">
              <div v-for="row in wg.rows" :key="rid(row.r)" class="wg-row">
                <span class="wg-sw" :style="{ background: row.color }" />
                <span class="mono wg-val">{{ rvalue(row.r) }}</span>
                <span class="wg-w">{{ row.w }}</span>
                <span class="wg-pct">{{ row.pct }}%</span>
              </div>
            </div>
            <p v-else class="hint" style="margin: 8px 0 0">该主机记录下没有可用于分流的记录。</p>
          </article>
        </div>
      </div>
    </template>

    <!-- ============ 域名别名 ============ -->
    <template v-else-if="tab === 'alias'">
      <div class="card tab-card">
        <div class="tab-intro">
          <div>
            <h3>域名别名</h3>
            <p>别名让同一个解析配置服务多个域名，不必逐条复制记录。适用于多域名指向同一套服务。</p>
          </div>
          <span class="chip dns">DNSPod 专属</span>
        </div>

        <div class="alias-add">
          <div class="input grow">
            <LinkOutline />
            <input v-model="aliasInput" placeholder="输入要指向本域名的别名，例如 shop-example.cn" @keyup.enter="addAlias" />
          </div>
          <button class="btn btn-primary" :disabled="aliasBusy || !aliasInput.trim()" @click="addAlias">
            {{ aliasBusy ? '添加中…' : '添加别名' }}
          </button>
        </div>

        <div v-if="aliasLoading" class="tab-skel">
          <div v-for="i in 3" :key="i" class="tab-skel-row" />
        </div>

        <div v-else-if="!aliasRows.length" class="empty-state">
          <LinkOutline />
          <div>还没有配置别名</div>
          <span>添加后，别名域名的解析会直接复用本域名的记录</span>
        </div>

        <div v-else class="alias-list">
          <div v-for="a in aliasRows" :key="a.DomainAliasId" class="alias-row">
            <span class="alias-ic"><LinkOutline /></span>
            <div class="alias-name">
              <b>{{ a.DomainAlias }}</b>
              <span>指向 {{ domainName }}</span>
            </div>
            <span class="chip ok"><i class="g" />已生效</span>
            <button class="linkbtn danger" @click="askRemoveAlias(a)">删除</button>
          </div>
        </div>

        <p class="hint" style="margin: 14px 0 0">
          别名生效依赖注册商侧的解析托管，通常 10 分钟内完成；删除别名不会影响本域名的记录。
        </p>
      </div>
    </template>

    <!-- ============ 变更日志 ============ -->
    <template v-else>
      <div class="card tab-card">
        <div class="tab-intro">
          <div>
            <h3>变更日志</h3>
            <p>记录级的操作审计：谁在什么时候改了哪条记录、改成了什么。</p>
          </div>
          <span class="chip neutral">{{ logTotal }} 条</span>
        </div>

        <div class="toolbar" style="margin-bottom: 6px">
          <div class="input grow">
            <SearchOutline />
            <input v-model="logKw" placeholder="搜索变更内容，例如 www、TXT、权重" @keyup.enter="reloadLog" />
          </div>
          <button class="btn btn-sm" :disabled="logLoading" @click="reloadLog">
            {{ logLoading ? '查询中' : '查询' }}
          </button>
          <button v-if="logKw" class="btn btn-sm btn-ghost" @click="clearLogKw">清除</button>
        </div>

        <div v-if="logLoading && !logRows.length" class="tab-skel">
          <div v-for="i in 5" :key="i" class="tab-skel-row" />
        </div>

        <div v-else-if="!logRows.length" class="empty-state">
          <TimeOutline />
          <div>没有匹配的变更</div>
          <span>{{ logKw ? '换个关键词，或清空筛选' : '这个域名还没有解析变更记录' }}</span>
        </div>

        <div v-else class="log-list">
          <div v-for="grp in logGroups" :key="grp.date" class="log-day">
            <div class="log-date">
              <span>{{ grp.label }}</span>
              <em>{{ grp.rows.length }}</em>
            </div>
            <div class="log-items">
              <div v-for="(row, i) in grp.rows" :key="grp.date + i" class="log-item">
                <span class="log-dot" :class="logTone(row.Remark)" />
                <div class="log-body">
                  <p>{{ row.Remark }}</p>
                  <span class="mono">{{ (row.UpdateTime || '').slice(11, 16) || '—' }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="logRows.length < logTotal" class="log-more">
          <button class="btn btn-sm" :disabled="logLoading" @click="loadLog(false)">
            {{ logLoading ? '加载中…' : `加载更多 · 还有 ${logTotal - logRows.length} 条` }}
          </button>
        </div>
      </div>
    </template>

    <!-- ============ 调整权重 ============ -->
    <AppModal
      v-if="weightEdit"
      title="调整权重"
      :subtitle="`${weightEdit.g.SubDomain || weightEdit.g.rr + '.' + domainName} · 按占比分流`"
      :icon="GitBranchOutline"
      :busy="weightSaving"
      @close="weightEdit = null"
    >
      <div class="wt-head">
        <span>记录值</span>
        <span>权重</span>
        <span>占比</span>
      </div>
      <div class="wt-list">
        <div v-for="row in weightEdit.rows" :key="rid(row.r)" class="wt-row">
          <span class="mono wt-val">{{ rvalue(row.r) }}</span>
          <div class="wt-input">
            <input
              v-model.number="weightDraft[rid(row.r)]"
              type="number"
              min="0"
              max="100"
              inputmode="numeric"
              @input="clampWeight(rid(row.r))"
            />
          </div>
          <span class="wt-pct">{{ draftPct(rid(row.r)) }}%</span>
        </div>
      </div>

      <div class="wt-sum">
        <span>权重合计</span>
        <b class="mono">{{ draftTotal }}</b>
        <span class="dim">百分比按合计实时换算</span>
      </div>

      <p class="hint" style="margin-top: 10px">
        调低某条记录的权重会减少它分到的流量，不会让记录失效；设为 0 等同于摘除。
      </p>

      <template #foot>
        <button class="btn" :disabled="weightSaving" @click="weightEdit = null">取消</button>
        <button class="btn btn-primary" :disabled="weightSaving || !draftTotal" @click="saveWeights">
          {{ weightSaving ? '保存中…' : '保存权重' }}
        </button>
      </template>
    </AppModal>

    <ConfirmDialog
      v-if="aliasTarget"
      title="删除域名别名"
      :message="`删除别名 ${aliasTarget.DomainAlias} 后，该域名的解析将不再复用本域名的配置。`"
      subtitle="本域名的解析记录不受影响"
      confirm-text="确认删除"
      danger
      :busy="aliasBusy"
      @close="aliasTarget = null"
      @confirm="removeAlias"
    />

    <!-- ============ 新增 / 编辑记录 ============ -->
    <AppModal
      v-if="formOpen"
      :title="editing ? '编辑解析记录' : '添加解析记录'"
      :subtitle="editing ? `${rtype(editing)} ${rname(editing) || '@'} → ${rvalue(editing)}` : `${domainName} · 新记录将立即生效`"
      :icon="editing ? CreateOutline : AddCircleOutline"
      size="lg"
      :busy="saving"
      @close="closeForm"
    >
      <div class="form-grid">
        <div class="field span2">
          <label>记录类型<span class="req">*</span></label>
          <div class="typepick">
            <button
              v-for="t in formTypes"
              :key="t"
              class="tp"
              :class="{ on: form.type === t }"
              :disabled="editing"
              @click="form.type = t"
            >
              {{ t }}
            </button>
          </div>
          <div class="hint">{{ typeHint }}</div>
        </div>

        <div class="field">
          <label>主机记录<span class="req">*</span></label>
          <div class="control" :class="{ focus: focusField === 'name' }">
            <input
              v-model="form.name"
              placeholder="@"
              @focus="focusField = 'name'"
              @blur="focusField = ''"
            />
          </div>
          <div class="hint">{{ form.name && form.name !== '@' ? `${form.name}.${domainName}` : domainName }}</div>
        </div>

        <div class="field">
          <label>线路</label>
          <AuroraMenu :options="lineOptions" @select="(v: string | number) => (form.line = String(v))">
            <div class="select">
              <span>{{ form.line || '默认' }}</span>
              <ChevronDownOutline class="chev" />
            </div>
          </AuroraMenu>
          <div class="hint">按运营商或地域分流，留空使用默认线路</div>
        </div>

        <div class="field span2">
          <label>记录值<span class="req">*</span></label>
          <div class="control" :class="{ focus: focusField === 'value' }">
            <input
              v-model="form.value"
              :placeholder="valuePlaceholder"
              @focus="focusField = 'value'"
              @blur="focusField = ''"
            />
          </div>
          <div class="hint">{{ valueHint }}</div>
        </div>

        <div class="field">
          <label>TTL</label>
          <div class="control">
            <input v-model.number="form.ttl" type="number" min="1" max="86400" />
            <span class="suffix">秒</span>
          </div>
          <div class="hint">越小生效越快，DNS 查询也越多</div>
        </div>

        <div v-if="form.type === 'MX'" class="field">
          <label>优先级</label>
          <div class="control">
            <input v-model.number="form.mx" type="number" min="0" max="65535" />
          </div>
          <div class="hint">数值越小优先级越高</div>
        </div>

        <div v-else class="field">
          <label>权重</label>
          <div class="control">
            <input v-model.number="form.weight" type="number" min="0" max="100" placeholder="0" />
          </div>
          <div class="hint">同主机记录多条时按权重分流</div>
        </div>

        <div class="field span2">
          <label>备注</label>
          <div class="control">
            <input v-model="form.remark" placeholder="这条记录是做什么的（可选）" maxlength="255" />
          </div>
        </div>
      </div>

      <div v-if="formError" class="form-error"><WarningOutline />{{ formError }}</div>

      <template #foot>
        <span class="left">{{ editing ? '保存后立即同步到云端' : '提交后将在几秒内生效' }}</span>
        <button class="btn" :disabled="saving" @click="closeForm">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="save">
          {{ saving ? '保存中…' : editing ? '保存修改' : '添加记录' }}
        </button>
      </template>
    </AppModal>

    <!-- ============ 批量改备注 ============ -->
    <AppModal v-if="batchRemarkOpen" title="批量修改备注" :subtitle="`将覆盖 ${selectedIds.size} 条记录的备注`" size="sm" :busy="saving" @close="batchRemarkOpen = false">
      <div class="field">
        <label>备注内容</label>
        <div class="control"><input v-model="batchRemark" placeholder="留空则清除备注" maxlength="255" /></div>
      </div>
      <template #foot>
        <button class="btn" @click="batchRemarkOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submitBatchRemark">应用</button>
      </template>
    </AppModal>

    <!-- ============ 删除确认 ============ -->
    <ConfirmDialog
      v-if="delTarget"
      :title="delTarget.many ? `删除 ${delTarget.count} 条记录` : '删除解析记录'"
      :message="delTarget.many ? '删除后这些主机记录将立即失效，无法撤销。' : `将删除 ${delTarget.name} 的 ${delTarget.type} 记录：${delTarget.value}`"
      :subtitle="delTarget.many ? '此操作会同步到云端' : '此操作会同步到云端，无法撤销'"
      confirm-text="确认删除"
      danger
      :busy="saving"
      @close="delTarget = null"
      @confirm="confirmDelete"
    />
  </section>
</template>

<script setup lang="ts">
import AuroraMenu from '../components/AuroraMenu.vue';
import { toast } from '../toast';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AddCircleOutline,
  AddOutline,
  ArrowBackOutline,
  CheckmarkCircleOutline,
  ChevronDownOutline,
  CloudUploadOutline,
  CopyOutline,
  CreateOutline,
  DownloadOutline,
  GitBranchOutline,
  LayersOutline,
  LinkOutline,
  SearchOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { daysUntil, fmtDate, providerMeta } from '../lib';

const route = useRoute();
const router = useRouter();

const domainId = computed(() => Number(route.params.id));

/* ---------------- 域名信息 ---------------- */
const domain = ref<any>(null);
const domainLoaded = ref(false);
const accountName = computed(() => domain.value?.account_name || '');
const domainName = computed(() => domain.value?.name || '');
const provider = computed(() => providerMeta(domain.value?.account_type || ''));

/* ---------------- 记录 ---------------- */
type Access = { admin: boolean; readonly: boolean; writable: boolean };
const access = ref<Access>({ admin: false, readonly: true, writable: false });
const writable = computed(() => access.value.writable !== false && !access.value.readonly);

const records = ref<any[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(50);
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
const loading = ref(false);
const saving = ref(false);

const filter = reactive({ keyword: '', type: '', line: '', status: '' });
const hasFilter = computed(() => !!(filter.keyword || filter.type || filter.line || filter.status));
const quick = reactive({ name: '@', type: 'A', value: '' });
const quickBusy = ref(false);

const tab = ref('records');
const TABS = [
  { key: 'records', label: '解析记录', icon: LayersOutline },
  { key: 'weight', label: '权重', icon: GitBranchOutline },
  { key: 'alias', label: '别名', icon: GitBranchOutline },
  { key: 'log', label: '变更日志', icon: TimeOutline },
];
const ALIAS_TYPES = ['tencent', 'dnspod'];
const tabs = computed(() =>
  TABS.filter((t) => t.key !== 'weight' || domain.value?.account_type === 'aliyun')
    .filter((t) => t.key !== 'alias' || ALIAS_TYPES.includes(domain.value?.account_type))
    .map((t) => ({
      ...t,
      count:
        t.key === 'records'
          ? total.value
          : t.key === 'weight'
            ? weightRows.value.length || undefined
            : t.key === 'alias'
              ? aliasRows.value.length || undefined
              : logTotal.value || undefined,
    })),
);

/* ---------------- 字段归一化（兼容各厂商字段差异） ---------------- */
const rid = (r: any) => String(r?.RecordId ?? r?.recordId ?? r?.id ?? '');
const rname = (r: any) => String(r?.Name ?? r?.name ?? '');
const rtype = (r: any) => String(r?.Type ?? r?.type ?? '').toUpperCase();
const rvalue = (r: any) => String(r?.Value ?? r?.value ?? '');
const rline = (r: any) => String(r?.Line ?? r?.line ?? r?.LineName ?? '');
const rttl = (r: any) => Number(r?.TTL ?? r?.ttl ?? 600);
const rmx = (r: any) => Number(r?.MX ?? r?.mx ?? 0);
const rweight = (r: any) => Number(r?.Weight ?? r?.weight ?? 0);
const rremark = (r: any) => String(r?.Remark ?? r?.remark ?? '');
const isOn = (r: any) => {
  const s = r?.Status ?? r?.status ?? r?.Enabled;
  if (s === undefined || s === null) return true;
  return ['1', 'true', 'enable', 'enabled', 'on'].includes(String(s).toLowerCase());
};

/* ---------------- 汇总 ---------------- */
const enabledCount = computed(() => records.value.filter(isOn).length);
const pausedCount = computed(() => records.value.filter((r) => !isOn(r)).length);
const typeSummary = computed(() => {
  const set = new Map<string, number>();
  records.value.forEach((r) => set.set(rtype(r), (set.get(rtype(r)) || 0) + 1));
  const list = [...set.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  return list.length ? list.map(([t, n]) => `${t} ${n}`).join(' · ') : '—';
});
const health = computed(() => {
  if (domainLoaded.value && !domain.value) {
    return {
      ok: false,
      cls: 'danger',
      label: '不可用',
      detail: '域名不存在或无权访问',
      tone: 'background:color-mix(in srgb,var(--danger) 12%,transparent);color:var(--danger)',
    };
  }
  if (hasFilter.value) {
    return {
      ok: true,
      cls: 'info',
      label: '筛选中',
      detail: `匹配 ${records.value.length} 条记录`,
      tone: 'background:color-mix(in srgb,var(--info) 12%,transparent);color:var(--info)',
    };
  }
  if (pausedCount.value > 0) {
    return {
      ok: false,
      cls: 'warn',
      label: `${pausedCount.value} 条已暂停`,
      detail: '暂停的记录不参与解析',
      tone: 'background:color-mix(in srgb,var(--warn) 12%,transparent);color:var(--warn)',
    };
  }
  return {
    ok: true,
    cls: 'ok',
    label: '解析正常',
    detail: `${enabledCount.value} 条记录全部启用`,
    tone: 'background:color-mix(in srgb,var(--ok) 12%,transparent);color:var(--ok)',
  };
});
const expiryText = computed(() => {
  const d = domain.value?.expiretime;
  if (!d) return '未设置';
  const n = daysUntil(d);
  return `${fmtDate(d)}${n === null ? '' : n > 0 ? ` · ${n} 天` : ` · 已过期 ${Math.abs(n)} 天`}`;
});
const expiryToneStyle = computed(() => {
  const n = daysUntil(domain.value?.expiretime);
  if (n !== null && n <= 7) return 'background:color-mix(in srgb,var(--danger) 12%,transparent);color:var(--danger)';
  if (n !== null && n <= 30) return 'background:color-mix(in srgb,var(--warn) 12%,transparent);color:var(--warn)';
  return '';
});

const legend = [
  { type: 'A', desc: 'IPv4 地址' },
  { type: 'CNAME', desc: '指向另一个域名' },
  { type: 'TXT', desc: '验证与邮件策略' },
];

/* ---------------- 筛选选项 ---------------- */
const TYPE_KEYS = ['', 'A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA', 'REDIRECT_URL', 'FORWARD_URL'];
const typeOptions = TYPE_KEYS.map((t) => ({ label: t || '全部类型', key: t }));
const lineList = ref<string[]>([]);
const lineOptions = computed(() => [{ label: '全部线路', key: '' }, ...lineList.value.map((l) => ({ label: l, key: l }))]);

function setType(v: string) {
  filter.type = v;
  goto(1);
}
function setLine(v: string) {
  filter.line = v;
  goto(1);
}
function togglePaused() {
  filter.status = filter.status === '0' ? '' : '0';
  goto(1);
}
function clearFilter() {
  filter.keyword = '';
  filter.type = '';
  filter.line = '';
  filter.status = '';
  goto(1);
}
/* ---------------- 权重 / 别名 / 变更日志 ---------------- */
const W_COLORS = ['var(--accent)', '#8ba4ff', 'var(--warn)', '#f472b6', '#7cc0ff'];

const weightRows = ref<any[]>([]);
const weightRecords = ref<any[]>([]);
const weightLoading = ref(false);
const weightEdit = ref<any>(null);
const weightSaving = ref(false);
const weightDraft = reactive<Record<string, number>>({});

const aliasRows = ref<any[]>([]);
const aliasLoading = ref(false);
const aliasBusy = ref(false);
const aliasInput = ref('');
const aliasTarget = ref<any>(null);

const logRows = ref<any[]>([]);
const logTotal = ref(0);
const logPage = ref(1);
const logKw = ref('');
const logLoading = ref(false);

const loadedTabs = reactive<Record<string, boolean>>({ weight: false, alias: false, log: false });

const weightGroups = computed(() =>
  weightRows.value.map((g) => {
    const list = weightRecords.value.filter(
      (r) => rname(r) === String(g.rr) && ['A', 'AAAA'].includes(rtype(r)),
    );
    const sum = list.reduce((n, r) => n + (rweight(r) || 0), 0);
    const rows = list.map((r, i) => {
      const w = rweight(r) || 0;
      const pct = sum > 0 ? Math.round((w / sum) * 100) : Math.round(100 / Math.max(1, list.length));
      return { r, w, pct, color: W_COLORS[i % W_COLORS.length] };
    });
    return { g, rows, sum };
  }),
);

async function loadWeight() {
  weightLoading.value = true;
  try {
    const [w, recs] = await Promise.all([
      api<any>('GET', `/domains/${domainId.value}/weight`, { pagesize: 200 }),
      api<any>('GET', `/domains/${domainId.value}/records`, { pagesize: 500 }),
    ]);
    if (w.code !== 0) throw new Error(w.msg || '权重列表加载失败');
    weightRows.value = w.data?.list || [];
    if (recs.code === 0) weightRecords.value = recs.data?.list || [];
    loadedTabs.weight = true;
  } catch (e: any) {
    toast.error(e?.message || '权重列表加载失败');
  } finally {
    weightLoading.value = false;
  }
}

function openWeights(wg: any) {
  for (const k of Object.keys(weightDraft)) delete weightDraft[k];
  wg.rows.forEach((row: any) => (weightDraft[rid(row.r)] = row.w || 1));
  weightEdit.value = wg;
}

function clampWeight(id: string) {
  const v = Number(weightDraft[id] || 0);
  if (!Number.isFinite(v)) weightDraft[id] = 1;
  else if (v > 100) weightDraft[id] = 100;
  else if (v < 0) weightDraft[id] = 0;
}

const draftTotal = computed(() =>
  Object.values(weightDraft).reduce((n, v) => n + (Number(v) || 0), 0),
);

function draftPct(id: string) {
  const t = draftTotal.value;
  return t > 0 ? Math.round(((Number(weightDraft[id]) || 0) / t) * 100) : 0;
}

async function saveWeights() {
  if (!weightEdit.value || weightSaving.value) return;
  const g = weightEdit.value.g;
  weightSaving.value = true;
  try {
    const res = await api('POST', `/domains/${domainId.value}/weight`, {
      act: 'update',
      subdomain: g.rr,
      status: '1',
      type: g.Type,
      line: g.Line,
      weight: { ...weightDraft },
    });
    if (res.code !== 0) throw new Error(res.msg || '保存失败');
    toast.ok('权重已更新');
    weightEdit.value = null;
    await loadWeight();
  } catch (e: any) {
    toast.error(e?.message || '保存失败');
  } finally {
    weightSaving.value = false;
  }
}

async function toggleWeight(wg: any) {
  const next = !wg.g.Open;
  try {
    const res = await api('POST', `/domains/${domainId.value}/weight`, {
      act: 'status',
      subdomain: wg.g.rr,
      status: next ? '1' : '0',
      type: wg.g.Type,
      line: wg.g.Line,
    });
    if (res.code !== 0) throw new Error(res.msg || '操作失败');
    wg.g.Open = next;
    toast.ok(next ? '已开启分流' : '已停止分流');
  } catch (e: any) {
    toast.error(e?.message || '操作失败');
  }
}

async function loadAlias() {
  aliasLoading.value = true;
  try {
    const res = await api<any>('GET', `/domains/${domainId.value}/aliases`);
    if (res.code !== 0) throw new Error(res.msg || '别名加载失败');
    aliasRows.value = res.data || [];
    loadedTabs.alias = true;
  } catch (e: any) {
    toast.error(e?.message || '别名加载失败');
  } finally {
    aliasLoading.value = false;
  }
}

async function addAlias() {
  const name = aliasInput.value.trim();
  if (!name || aliasBusy.value) return;
  aliasBusy.value = true;
  try {
    const res = await api('POST', `/domains/${domainId.value}/aliases`, { alias: name });
    if (res.code !== 0) throw new Error(res.msg || '添加失败');
    toast.ok('别名已添加');
    aliasInput.value = '';
    await loadAlias();
  } catch (e: any) {
    toast.error(e?.message || '添加失败');
  } finally {
    aliasBusy.value = false;
  }
}

function askRemoveAlias(a: any) {
  aliasTarget.value = a;
}

async function removeAlias() {
  if (!aliasTarget.value) return;
  aliasBusy.value = true;
  try {
    const res = await api('DELETE', `/domains/${domainId.value}/aliases/${aliasTarget.value.DomainAliasId}`);
    if (res.code !== 0) throw new Error(res.msg || '删除失败');
    toast.ok('别名已删除');
    aliasTarget.value = null;
    await loadAlias();
  } catch (e: any) {
    toast.error(e?.message || '删除失败');
  } finally {
    aliasBusy.value = false;
  }
}

async function loadLog(reset: boolean) {
  if (logLoading.value) return;
  if (reset) {
    logPage.value = 1;
    logRows.value = [];
  }
  logLoading.value = true;
  try {
    const res = await api<any>('GET', `/domains/${domainId.value}/recordlog`, {
      page: logPage.value,
      pagesize: 20,
      keyword: logKw.value.trim() || undefined,
    });
    if (res.code !== 0) throw new Error(res.msg || '日志加载失败');
    const list = res.data?.list || [];
    logRows.value = reset ? list : [...logRows.value, ...list];
    logTotal.value = Number(res.data?.total || 0);
    logPage.value += 1;
    loadedTabs.log = true;
  } catch (e: any) {
    toast.error(e?.message || '日志加载失败');
  } finally {
    logLoading.value = false;
  }
}

function reloadLog() {
  loadLog(true);
}

function clearLogKw() {
  logKw.value = '';
  loadLog(true);
}

const logGroups = computed(() => {
  const map = new Map<string, any[]>();
  for (const row of logRows.value) {
    const date = String(row.UpdateTime || '').slice(0, 10) || '未知日期';
    if (!map.has(date)) map.set(date, []);
    map.get(date)!.push(row);
  }
  const today = new Date();
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const yesterday = new Date(today.getTime() - 86400000);
  return [...map.entries()].map(([date, rows]) => ({
    date,
    rows,
    label: date === key(today) ? '今天' : date === key(yesterday) ? '昨天' : date,
  }));
});

function logTone(remark: string) {
  const s = String(remark || '');
  if (/删除|移除/.test(s)) return 'danger';
  if (/新增|添加/.test(s)) return 'ok';
  if (/暂停|停用|启用/.test(s)) return 'warn';
  if (/修改|调整|更新/.test(s)) return 'info';
  return 'neutral';
}

function switchTab(t: any) {
  tab.value = t.key;
  if (t.key === 'weight' && !loadedTabs.weight) loadWeight();
  else if (t.key === 'alias' && !loadedTabs.alias) loadAlias();
  else if (t.key === 'log' && !loadedTabs.log) loadLog(true);
}

/* ---------------- 选择 ---------------- */
const selectedIds = ref(new Set<string>());
const allChecked = computed(() => records.value.length > 0 && records.value.every((r) => selectedIds.value.has(rid(r))));
const someChecked = computed(() => !allChecked.value && records.value.some((r) => selectedIds.value.has(rid(r))));
function toggleAll(e: Event) {
  const on = (e.target as HTMLInputElement).checked;
  const next = new Set(selectedIds.value);
  records.value.forEach((r) => (on ? next.add(rid(r)) : next.delete(rid(r))));
  selectedIds.value = next;
}
function toggleOne(r: any) {
  const next = new Set(selectedIds.value);
  const id = rid(r);
  next.has(id) ? next.delete(id) : next.add(id);
  selectedIds.value = next;
}
function clearSelection() {
  selectedIds.value = new Set();
}
const selectedRecords = computed(() => records.value.filter((r) => selectedIds.value.has(rid(r))));

/* ---------------- 加载 ---------------- */
async function loadDomain() {
  try {
    const res = await api<any>('GET', '/domains', { limit: 0 }, { cache: true });
    const list = Array.isArray(res) ? res : res?.data || [];
    domain.value = list.find((d: any) => Number(d.id) === domainId.value) || null;
  } catch {
    domain.value = null;
  } finally {
    domainLoaded.value = true;
  }
}

async function loadRecords() {
  loading.value = true;
  try {
    const raw: any = await api<any>('GET', `/domains/${domainId.value}/records`, {
      page: page.value,
      pagesize: pageSize.value,
      keyword: filter.keyword || undefined,
      type: filter.type || undefined,
      line: filter.line || undefined,
      status: filter.status || undefined,
    });
    if (raw?.code !== undefined && raw.code !== 0) throw new Error(raw.msg || '解析记录加载失败');
    const res: any = raw?.data !== undefined ? raw.data : raw;
    records.value = Array.isArray(res?.list) ? res.list : Array.isArray(res) ? res : [];
    total.value = Number(res?.total ?? records.value.length);
    if (res?._access) access.value = res._access;
  } catch (e: any) {
    toast.error(e?.message || '解析记录加载失败');
    records.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadLines() {
  try {
    const res = await api<any>('GET', `/domains/${domainId.value}/lines`);
    const raw = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
    lineList.value = raw
      .map((x: any) => (typeof x === 'string' ? x : x?.name || x?.Name || x?.line || ''))
      .filter(Boolean);
  } catch {
    lineList.value = ['默认'];
  }
}

function reload() {
  goto(1);
}
function goto(p: number) {
  page.value = Math.min(Math.max(1, p), pageCount.value);
  selectedIds.value = new Set();
  loadRecords();
}

/* ---------------- 表单 ---------------- */
const formOpen = ref(false);
const editing = ref<any>(null);
const formError = ref('');
const focusField = ref('');
const form = reactive({ name: '@', type: 'A', value: '', line: '默认', ttl: 600, mx: 10, weight: 0, remark: '' });

const formTypes = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA'];
const typeHint = computed(() => {
  const map: Record<string, string> = {
    A: '把域名指向一个 IPv4 地址',
    AAAA: '把域名指向一个 IPv6 地址',
    CNAME: '把域名指向另一个域名，由它继续解析',
    MX: '指定接收邮件的服务器',
    TXT: '文本记录，常用于域名验证与 SPF/DMARC',
    NS: '指定该子域名由哪组名称服务器解析',
    SRV: '声明服务的主机与端口',
    CAA: '限制哪些 CA 可以为该域名签发证书',
  };
  return map[form.type] || '';
});
const valuePlaceholder = computed(() => {
  const map: Record<string, string> = {
    A: '203.0.113.10',
    AAAA: '2001:db8::1',
    CNAME: 'target.example.com.',
    MX: 'mx1.example.com.',
    TXT: 'v=spf1 include:_spf.example.com ~all',
    NS: 'ns1.example.com.',
    SRV: '10 5 5060 sip.example.com.',
    CAA: '0 issue "letsencrypt.org"',
  };
  return map[form.type] || '记录值';
});
const valueHint = computed(() => {
  if (form.type === 'CNAME' || form.type === 'MX' || form.type === 'NS') return '填写目标域名，建议以 . 结尾';
  if (form.type === 'TXT') return '多个值用引号分隔，单条最长 255 字符';
  if (form.type === 'SRV') return '格式：优先级 权重 端口 目标';
  return '';
});

function resetForm() {
  form.name = '@';
  form.type = 'A';
  form.value = '';
  form.line = '默认';
  form.ttl = 600;
  form.mx = 10;
  form.weight = 0;
  form.remark = '';
  formError.value = '';
}

function openAdd() {
  editing.value = null;
  resetForm();
  formOpen.value = true;
}

function openEdit(r: any) {
  editing.value = r;
  form.name = rname(r) || '@';
  form.type = rtype(r);
  form.value = rvalue(r);
  form.line = rline(r) || '默认';
  form.ttl = rttl(r);
  form.mx = rmx(r) || 10;
  form.weight = rweight(r);
  form.remark = rremark(r);
  formError.value = '';
  formOpen.value = true;
}

function closeForm() {
  if (saving.value) return;
  formOpen.value = false;
  editing.value = null;
}

function validate() {
  if (!form.value.trim()) return '记录值不能为空';
  if (form.type === 'A' && !/^(\d{1,3}\.){3}\d{1,3}$/.test(form.value.trim())) return 'A 记录需要合法的 IPv4 地址';
  if (form.type === 'AAAA' && !/^[0-9a-fA-F:]+$/.test(form.value.trim())) return 'AAAA 记录需要合法的 IPv6 地址';
  if (['CNAME', 'MX', 'NS'].includes(form.type) && form.value.trim() === domainName.value) return '不能指向域名自身';
  return '';
}

async function save() {
  const err = validate();
  if (err) {
    formError.value = err;
    return;
  }
  saving.value = true;
  formError.value = '';
  const body = {
    name: form.name.trim() || '@',
    type: form.type,
    value: form.value.trim(),
    line: form.line || '默认',
    ttl: Number(form.ttl) || 600,
    mx: form.type === 'MX' ? Number(form.mx) || 0 : 0,
    weight: Number(form.weight) || 0,
    remark: form.remark.trim(),
  };
  try {
    if (editing.value) {
      await api('PUT', `/domains/${domainId.value}/records/${rid(editing.value)}`, body);
      toast.ok('记录已更新');
    } else {
      await api('POST', `/domains/${domainId.value}/records`, body);
      toast.ok('记录已添加');
    }
    formOpen.value = false;
    editing.value = null;
    await loadRecords();
  } catch (e: any) {
    formError.value = e?.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

async function submitQuick() {
  if (!writable.value) return;
  if (!quick.value.trim()) {
    toast.warn('请填写记录值');
    return;
  }
  quickBusy.value = true;
  try {
    await api('POST', `/domains/${domainId.value}/records`, {
      name: quick.name.trim() || '@',
      type: quick.type.trim().toUpperCase() || 'A',
      value: quick.value.trim(),
      line: '默认',
      ttl: 600,
    });
    toast.ok('记录已添加');
    quick.value = '';
    await loadRecords();
  } catch (e: any) {
    toast.error(e?.message || '添加失败');
  } finally {
    quickBusy.value = false;
  }
}

/* ---------------- 状态 / 删除 / 批量 ---------------- */
async function toggleStatus(r: any) {
  const next = isOn(r) ? '0' : '1';
  try {
    await api('POST', `/domains/${domainId.value}/records/${rid(r)}/status`, { status: next });
    r.Status = next;
    toast.ok(next === '1' ? '已启用' : '已暂停');
  } catch (e: any) {
    toast.error(e?.message || '状态更新失败');
  }
}

type DelTarget = { many: boolean; count: number; name: string; type: string; value: string; record?: any };
const delTarget = ref<DelTarget | null>(null);

function askDelete(r: any) {
  delTarget.value = {
    many: false,
    count: 1,
    name: rname(r) || '@',
    type: rtype(r),
    value: rvalue(r),
    record: r,
  };
}
function askBatchDelete() {
  delTarget.value = { many: true, count: selectedIds.value.size, name: '', type: '', value: '' };
}

async function confirmDelete() {
  if (!delTarget.value) return;
  saving.value = true;
  try {
    if (delTarget.value.many) {
      await batch('delete');
    } else {
      await api('DELETE', `/domains/${domainId.value}/records/${rid(delTarget.value.record)}`);
      toast.ok('记录已删除');
      await loadRecords();
    }
    delTarget.value = null;
  } catch (e: any) {
    toast.error(e?.message || '删除失败');
  } finally {
    saving.value = false;
  }
}

const batchRemarkOpen = ref(false);
const batchRemark = ref('');
function openBatchRemark() {
  batchRemark.value = '';
  batchRemarkOpen.value = true;
}
async function submitBatchRemark() {
  batchRemarkOpen.value = false;
  await batch('remark', { remark: batchRemark.value });
}

async function batch(action: string, extra: Record<string, any> = {}) {
  const items = selectedRecords.value.map((r) => ({
    RecordId: rid(r),
    Name: rname(r),
    Type: rtype(r),
    Value: rvalue(r),
    Line: rline(r),
    TTL: rttl(r),
  }));
  if (!items.length) return;
  saving.value = true;
  try {
    const res: any = await api('POST', `/domains/${domainId.value}/records/batch`, {
      action,
      records: items,
      ...extra,
    });
    const label: Record<string, string> = {
      open: '启用',
      pause: '暂停',
      delete: '删除',
      remark: '修改备注',
    };
    toast.ok(res?.msg || `已${label[action] || action} ${items.length} 条记录`);
    clearSelection();
    await loadRecords();
  } catch (e: any) {
    toast.error(e?.message || '批量操作失败');
  } finally {
    saving.value = false;
  }
}

/* ---------------- 导出 / 复制 ---------------- */
function exportCsv() {
  const rows = [
    ['主机记录', '类型', '记录值', '线路', 'TTL', 'MX', '权重', '状态', '备注'],
    ...records.value.map((r) => [
      rname(r) || '@',
      rtype(r),
      rvalue(r),
      rline(r) || '默认',
      String(rttl(r)),
      String(rmx(r)),
      String(rweight(r)),
      isOn(r) ? '启用' : '暂停',
      rremark(r),
    ]),
  ];
  const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${domainName.value || 'records'}-records.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

async function copyValue(r: any) {
  const text = rvalue(r);
  try {
    await navigator.clipboard.writeText(text);
    toast.ok('已复制记录值');
  } catch {
    toast.warn('浏览器不允许自动复制');
  }
}

onMounted(async () => {
  await Promise.all([loadDomain(), loadLines()]);
  await loadRecords();
});
</script>

<style scoped>
.mobile-only {
  display: none;
}

.selbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  margin-bottom: 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  border-radius: 11px;
  animation: fade 0.18s ease;
}
.selbar .n {
  font-size: 12px;
  color: var(--text-2);
}
.selbar .n b {
  color: var(--text);
  font-family: var(--font-display);
}




.cell-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.cell-name .n {
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.c-value .vline {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.c-value .v {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.c-value .vremark {
  font-size: 11px;
  color: var(--text-4);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dtable.fixed {
  table-layout: fixed;
}
.mobile-hide {
  display: table-cell;
}
.dtable.fixed td {
  overflow: hidden;
}
tr.off td {
  opacity: 0.72;
}
tr.off td.c-value .v {
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 60%, transparent);
}

.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-top: 1px solid var(--line);
}
.pager .pg {
  display: flex;
  gap: 6px;
}

.sk-table {
  padding: 8px 16px;
}
.sk-row {
  display: flex;
  gap: 16px;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}
.sk-row:last-child {
  border-bottom: 0;
}



.placeholder-card .placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: var(--text-2);
}
.placeholder-card .placeholder > div {
  font-size: 14px;
  color: var(--text);
  margin-top: 4px;
}
.placeholder-card .placeholder svg {
  width: 28px;
  height: 28px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.4;
  opacity: 0.55;
  margin-bottom: 6px;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.form-grid .span2 {
  grid-column: span 2;
}
.form-grid .field {
  margin-bottom: 0;
}
.form-grid .control {
  display: flex;
  align-items: center;
  gap: 6px;
}
.form-grid .control input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  outline: 0;
  color: var(--text);
  font-size: 13px;
}
.form-grid .control input:focus-visible {
  outline: none;
}
.form-grid .control .suffix {
  font-size: 11px;
  color: var(--text-4);
}
.typepick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.typepick .tp {
  height: 30px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 11px;
  cursor: pointer;
}
.typepick .tp:hover {
  border-color: var(--line-3);
  color: var(--text-2);
}
.typepick .tp.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  color: var(--accent);
}
.typepick .tp:disabled {
  cursor: not-allowed;
}
.typepick .tp:disabled:not(.on) {
  opacity: 0.4;
}
.form-error {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 14px;
  padding: 9px 12px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--danger) 24%, transparent);
  color: var(--danger);
  font-size: 12px;
}
.form-error svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  flex: 0 0 auto;
}

.quick-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.legend-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.legend-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--text-3);
}

@container (max-width: 760px) {
  .mobile-only {
    display: inline-grid;
  }
  .workspace-head {
    gap: 12px;
  }
  .workspace-head .ava {
    width: 42px;
    height: 42px;
    font-size: 16px;
    border-radius: 13px;
  }
  .ws-actions {
    margin-left: 0;
    width: 100%;
  }
  .ws-actions .btn {
    flex: 1;
  }
  .form-grid {
    grid-template-columns: 1fr;
  }
  .form-grid .span2 {
    grid-column: span 1;
  }
  .record-toolbar .left {
    width: 100%;
  }
  .record-toolbar .left .input {
    width: 100% !important;
    flex: 1 0 100%;
  }
  .record-toolbar .right {
    display: none;
  }
  .mobile-hide {
    display: none !important;
  }
  .c-value .vline {
    flex-wrap: wrap;
  }
  .c-status {
    align-items: center;
  }
  .c-value .v {
    white-space: normal;
  }
  .selbar {
    position: sticky;
    bottom: 8px;
    z-index: 5;
    flex-wrap: wrap;
  }
}

/* ---------------- 权重 / 别名 / 变更日志 ---------------- */
.tab-card {
  padding: 18px 20px 20px;
}
.tab-intro {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  margin-bottom: 16px;
}
.tab-intro h3 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.tab-intro p {
  margin: 4px 0 0;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--text-3);
  max-width: 640px;
}
.tab-intro .chip {
  margin-left: auto;
  flex: 0 0 auto;
}

.tab-skel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 6px 0;
}
.tab-skel-row {
  height: 56px;
  border-radius: 10px;
  background: linear-gradient(90deg, var(--surface-2), color-mix(in srgb, var(--text) 7%, var(--surface-2)), var(--surface-2));
  background-size: 200% 100%;
  animation: shimmer 1.5s linear infinite;
}

/* 权重 */
.wg-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.wg {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px 14px;
  background: var(--surface-2);
}
.wg-head {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}
.wg-title {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}
.wg-title b {
  font-size: 13px;
  color: var(--text);
}
.wg-title span {
  font-size: 10.5px;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wg-meta {
  font-size: 10.5px;
}
.wg-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}
.wg-bar {
  display: flex;
  height: 6px;
  border-radius: 99px;
  overflow: hidden;
  margin: 11px 0 9px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.wg-bar i {
  height: 100%;
  transition: width 0.25s var(--ease);
}
.wg-cols {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) 46px 46px;
  gap: 8px;
  margin: 0 0 4px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  color: var(--text-4);
  text-transform: uppercase;
}
.wg-cols span:first-child {
  grid-column: 2;
}
.wg-cols span:nth-child(2) {
  grid-column: 3;
}
.wg-cols span:nth-child(3) {
  grid-column: 4;
  text-align: right;
}
.wg-rows {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.wg-row {
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr) 46px 46px;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}
.wg-sw {
  width: 6px;
  height: 6px;
  border-radius: 99px;
}
.wg-val {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wg-w {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
  text-align: right;
}
.wg-pct {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text);
  text-align: right;
}

/* 权重弹窗 */
.wt-head,
.wt-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 88px 54px;
  align-items: center;
  gap: 10px;
}
.wt-head {
  padding: 0 4px 7px;
  border-bottom: 1px solid var(--line);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  color: var(--text-4);
  font-family: var(--font-mono);
  text-transform: uppercase;
}
.wt-head span:last-child,
.wt-pct {
  text-align: right;
}
.wt-list {
  display: flex;
  flex-direction: column;
}
.wt-row {
  padding: 9px 4px;
  border-bottom: 1px dashed var(--line);
}
.wt-row:last-child {
  border-bottom: 0;
}
.wt-val {
  font-size: 11.5px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wt-input input {
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  outline: none;
}
.wt-input input:focus {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
}
.wt-pct {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text);
}
.wt-sum {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  font-size: 10.5px;
  color: var(--text-3);
}
.wt-sum b {
  font-size: 12px;
  color: var(--text);
}
.wt-sum .dim {
  margin-left: auto;
}

/* 别名 */
.alias-add {
  display: flex;
  gap: 8px;
  margin-bottom: 14px;
}
.alias-add .grow {
  flex: 1;
  max-width: none;
}
.alias-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
}
.alias-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 13px;
  border-bottom: 1px solid var(--line);
}
.alias-row:last-child {
  border-bottom: 0;
}
.alias-ic {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--violet) 12%, transparent);
  color: var(--violet);
}
.alias-ic svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.alias-name {
  min-width: 0;
  flex: 1;
}
.alias-name b {
  display: block;
  font-size: 12.5px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.alias-name span {
  display: block;
  font-size: 10px;
  color: var(--text-4);
  margin-top: 1px;
}
.alias-row .linkbtn {
  margin-left: 4px;
}

/* 变更日志 */
.log-list {
  display: flex;
  flex-direction: column;
  gap: 18px;
  margin-top: 12px;
}
.log-date {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 8px;
}
.log-date span {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  color: var(--text-3);
  text-transform: uppercase;
}
.log-date em {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
  padding: 0 5px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.log-items {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.log-items::before {
  content: '';
  position: absolute;
  left: 5px;
  top: 12px;
  bottom: 12px;
  width: 1px;
  background: color-mix(in srgb, var(--text) 12%, transparent);
}
.log-item {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr);
  gap: 10px;
  padding: 6px 8px 6px 0;
  border-radius: 7px;
  position: relative;
}
.log-item:hover {
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.log-dot {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  margin: 6px 0 0 2px;
  background: var(--text-4);
  box-shadow: 0 0 0 3px var(--surface);
}
.log-dot.ok {
  background: var(--ok);
}
.log-dot.danger {
  background: var(--danger);
}
.log-dot.warn {
  background: var(--warn);
}
.log-dot.info {
  background: #8ba4ff;
}
.log-body {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.log-body p {
  margin: 0;
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.6;
  min-width: 0;
}
.log-body span {
  margin-left: auto;
  flex: 0 0 auto;
  font-size: 10px;
  color: var(--text-4);
}
.log-more {
  display: flex;
  justify-content: center;
  padding-top: 14px;
}

@container (max-width: 760px) {
  .tab-card {
    padding: 14px;
  }
  .tab-intro {
    flex-direction: column;
    gap: 6px;
  }
  .tab-intro .chip {
    margin-left: 0;
  }
  .wg-head {
    gap: 6px;
  }
  .wg-actions {
    width: 100%;
    justify-content: flex-end;
    margin-top: 4px;
  }
  .wg-row {
    grid-template-columns: 8px minmax(0, 1fr) 38px 42px;
  }
  .wg-cols {
    grid-template-columns: 8px minmax(0, 1fr) 38px 42px;
  }
  .alias-add {
    flex-direction: column;
  }
  .alias-add .grow {
    max-width: none;
  }
  .alias-row .chip {
    display: none;
  }
  .log-body {
    flex-direction: column;
    gap: 2px;
  }
  .log-body span {
    margin-left: 0;
  }
}
</style>
