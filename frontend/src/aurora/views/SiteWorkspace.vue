<template>
  <section class="view is-active" data-view="site-workspace">
    <TopProgress :active="loading && loadedOnce" />

    <!-- 首屏加载：工作台壳层（返回 / 头部 / 状态带 / 六个标签）先立住，内容区用与概览同结构的镜像骨架 -->
    <template v-if="firstLoading">
      <button class="backlink" type="button" disabled><ArrowBackOutline />站点</button>

      <div class="workspace-head" aria-busy="true" aria-label="正在加载站点信息">
        <span class="sk-b ws-m-ava" />
        <div class="ws-title">
          <h1><span class="sk-b ws-m-title" /><span class="sk-b ws-m-chip" /></h1>
          <div class="meta">
            <span v-for="n in 4" :key="n" class="sk-b ws-m-meta" />
          </div>
        </div>
        <div class="ws-actions">
          <span class="sk-b ws-m-btn" />
          <span class="sk-b ws-m-btn" />
          <span class="sk-b ws-m-btn ws-m-btn-p" />
        </div>
      </div>

      <div class="healthstrip">
        <div v-for="n in 4" :key="n" class="hs">
          <span class="sk-b ws-m-hs-ic" />
          <div>
            <div class="l"><span class="sk-b ws-m-hs-l" /></div>
            <div class="v"><span class="sk-b ws-m-hs-v" /></div>
          </div>
        </div>
      </div>

      <div class="tabs">
        <button v-for="n in 6" :key="n" type="button" class="tab tab-mirror" disabled>
          <span class="sk-b ws-m-tab" />
        </button>
      </div>

      <div class="ws-grid">
        <div>
          <div class="card">
            <div class="card-head">
              <h3><span class="sk-b ws-m-h3" /></h3>
              <span class="sk-b ws-m-sub" />
              <div class="right"><span class="sk-b ws-m-seg" /></div>
            </div>
            <div class="card-body">
              <div class="site-big"><span class="sk-b ws-m-big" /><span class="sk-b ws-m-unit" /></div>
              <div class="site-chart"><span class="sk-b ws-m-chart" /></div>
            </div>
          </div>

          <div class="site-metrics">
            <div v-for="n in 4" :key="n" class="site-metric">
              <span class="l"><span class="sk-b ws-m-ml" /></span>
              <span class="sk-b ws-m-mb" />
              <span class="sk-b ws-m-ms" />
            </div>
          </div>

          <div class="site-cols">
            <div class="card">
              <div class="card-head"><h3><span class="sk-b ws-m-h3" /></h3></div>
              <div class="card-body">
                <div v-for="n in 4" :key="n" class="mini-domain">
                  <span class="sk-b ws-m-dot" />
                  <span class="sk-b ws-m-dn" />
                  <span class="sk-b ws-m-dc" />
                </div>
              </div>
            </div>
            <div class="card">
              <div class="card-head"><h3><span class="sk-b ws-m-h3" /></h3></div>
              <div class="card-body">
                <div v-for="n in 3" :key="n" class="ev">
                  <span class="sk-b ws-m-dot" />
                  <div style="flex: 1">
                    <span class="sk-b ws-m-ev1" />
                    <span class="sk-b ws-m-ev2" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <aside class="ws-side">
          <div class="card rail-card">
            <h4><span class="sk-b ws-m-h4" /></h4>
            <div class="cert-big">
              <span class="sk-b ws-m-cert" />
              <span class="sk-b ws-m-cert-c" />
            </div>
            <span class="sk-b ws-m-meter" />
            <div v-for="n in 3" :key="n" class="info-row">
              <span class="k"><span class="sk-b ws-m-k" /></span>
              <span class="v"><span class="sk-b ws-m-vv" /></span>
            </div>
            <span class="sk-b ws-m-btn ws-m-block" />
          </div>
          <div class="card rail-card">
            <h4><span class="sk-b ws-m-h4" /></h4>
            <div v-for="n in 2" :key="n" class="quota-row">
              <div class="q-top">
                <span class="sk-b ws-m-k" />
                <b><span class="sk-b ws-m-vv" /></b>
              </div>
              <span class="sk-b ws-m-meter" />
            </div>
          </div>
          <div class="card rail-card">
            <h4><span class="sk-b ws-m-h4" /></h4>
            <div v-for="n in 3" :key="n" class="info-row">
              <span class="k"><span class="sk-b ws-m-k" /></span>
              <span class="v"><span class="sk-b ws-m-vv" /></span>
            </div>
          </div>
        </aside>
      </div>
    </template>

    <!-- 首次加载失败：保留重试，不再伪装成「站点不存在」 -->
    <div v-else-if="loadError" class="card empty-state ws-loaderr">
      <WarningOutline />
      <div>站点加载失败</div>
      <span>请检查网络或服务状态后重试；其它页面不受影响。</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="load(true)">重新加载</AButton>
    </div>

    <div v-else-if="!site" class="card empty-state ws-loaderr">
      <CloudOutline />
      <div>站点不存在或已移除</div>
      <span>它可能已经从服务商侧删除，回到列表重新选择。</span>
      <AButton size="sm" @click="router.push('/v2/sites')">返回站点列表</AButton>
    </div>

    <template v-else>
    <button class="backlink" @click="router.push('/v2/sites')"><ArrowBackOutline />站点</button>

    <div class="workspace-head">
      <span class="ava" :style="{ background: providerMeta(site.route).color }">{{ providerMeta(site.route).initial }}</span>
      <div class="ws-title">
        <h1>
          {{ site.name }}
          <span class="chip" :class="statusMeta(site).cls"><i class="g" />{{ statusMeta(site).label }}</span>
        </h1>
        <div class="meta">
          <span class="chip neutral">{{ site.providerName }}</span>
          <span class="chip neutral">{{ site.plan }}</span>
          <span class="chip neutral">{{ areaLabel(site.area) }}</span>
          <span class="mono dim">{{ site.accessType }} 接入 · {{ site.accountName }}</span>
        </div>
      </div>
      <div class="ws-actions">
        <AButton :loading="loading" @click="load(true)"><RefreshOutline />刷新站点</AButton>
        <AButton @click="router.push('/v2/site-rules')"><OpenOutline />站点策略</AButton>
        <AButton v-if="canWrite" variant="primary" @click="goPurge"><FlashOutline />刷新缓存</AButton>
      </div>
    </div>

    <div v-if="site.error" class="site-banner">
      <WarningOutline />
      <div>
        <b>配置异常</b>
        <span>{{ site.error }}</span>
      </div>
      <AButton size="sm" @click="tab = 'settings'">查看设置</AButton>
    </div>

    <div class="healthstrip">
      <div class="hs">
        <span class="ic" :class="statusMeta(site).tone"><PulseOutline /></span>
        <div>
          <div class="l">加速状态</div>
          <div class="v">{{ healthText }}</div>
        </div>
      </div>
      <div class="hs">
        <span class="ic" :class="cert.tone"><ShieldCheckmarkOutline /></span>
        <div>
          <div class="l">HTTPS 证书</div>
          <div class="v">{{ cert.text }}</div>
        </div>
      </div>
      <div class="hs">
        <span class="ic" :class="site.status === 'pending' ? 'warn' : 'ok'"><GlobeOutline /></span>
        <div>
          <div class="l">接入方式</div>
          <div class="v">{{ site.accessType }} · {{ site.status === 'pending' ? '等待归属验证' : '已生效' }}</div>
        </div>
      </div>
      <div class="hs">
        <span class="ic" :class="site.status === 'error' ? 'danger' : originInfo?.switched ? 'warn' : 'ok'"><ServerOutline /></span>
        <div>
          <div class="l">回源{{ originInfo?.switched ? ' · 已切流' : '' }}</div>
          <div class="v" :title="activeOrigin">{{ activeOrigin }}:{{ site.port }}</div>
        </div>
      </div>
    </div>

    <div class="tabs">
      <button class="tab" :class="{ on: tab === 'overview' }" @click="tab = 'overview'">概览</button>
      <button class="tab" :class="{ on: tab === 'domains' }" @click="tab = 'domains'">加速域名 <span class="count">{{ site.domains.length }}</span></button>
      <button class="tab" :class="{ on: tab === 'cache' }" @click="tab = 'cache'">缓存与刷新</button>
      <button class="tab" :class="{ on: tab === 'origin' }" @click="tab = 'origin'">
        回源
        <span v-if="originAlert" class="tab-dot" :class="originAlert" />
      </button>
      <button class="tab" :class="{ on: tab === 'security' }" @click="tab = 'security'">
        安全
        <span v-if="secAlert" class="tab-dot" :class="secAlert" />
      </button>
      <button v-if="canRules" class="tab" :class="{ on: tab === 'rules' }" @click="tab = 'rules'">规则引擎</button>
      <button v-if="canAdvanced" class="tab" :class="{ on: tab === 'advanced' }" @click="tab = 'advanced'">高级能力</button>
      <button class="tab" :class="{ on: tab === 'settings' }" @click="tab = 'settings'">设置</button>
    </div>

    <!-- ================= 概览 ================= -->
    <div v-if="tab === 'overview'" class="ws-grid">
      <div>
        <div class="card">
          <div class="card-head">
            <h3>流量与请求</h3>
            <span class="sub">最近 24 小时</span>
            <div class="right">
              <div class="seg">
                <button :class="{ on: metric === 'req' }" @click="metric = 'req'">请求</button>
                <button :class="{ on: metric === 'flux' }" @click="metric = 'flux'">流量</button>
                <button :class="{ on: metric === 'bw' }" @click="metric = 'bw'">带宽</button>
              </div>
            </div>
          </div>
          <div class="card-body">
            <template v-if="site.metrics && site.metrics.requests > 0">
              <div class="site-big">
                <b class="tnum">{{ bigValue }}</b>
                <span>{{ bigUnit }}</span>
                <em class="trend" :class="site.metrics.trend >= 0 ? 'up' : 'down'">{{ trendText(site.metrics.trend) }}</em>
                <span class="dim">较前 6 小时</span>
              </div>
              <div class="site-chart">
                <SparkChart :points="chartPoints" :height="168" :stroke="chartStroke" :show-last="false" />
                <div class="chart-axis">
                  <span v-for="(l, i) in axisLabels" :key="i">{{ l }}</span>
                </div>
              </div>
            </template>
            <div v-else class="site-empty">
              <BarChartOutline />
              <div>{{ site.status === 'pending' ? '站点尚未完成归属验证，暂时拿不到监控数据' : (site.metrics ? '近 24 小时暂无访问流量' : '暂未获取到流量统计') }}</div>
              <span>{{ site.status === 'pending' ? '完成 NS 或 CNAME 归属验证后开始统计' : '服务商暂未返回站点统计数据，或站点尚无访问流量' }}</span>
            </div>
          </div>
        </div>

        <div class="site-metrics">
          <div class="site-metric">
            <span class="l"><SwapHorizontalOutline />请求数</span>
            <b>{{ site.metrics ? fmtNum(site.metrics.requests) : '—' }}</b>
            <span class="s">最近 24 小时</span>
          </div>
          <div class="site-metric">
            <span class="l"><CloudDownloadOutline />出流量</span>
            <b>{{ site.metrics ? fmtGB(site.metrics.fluxGB) : '—' }}</b>
            <span class="s">约 {{ site.metrics ? fmtBw(site.metrics.bandwidthMbps) : '—' }} 均速</span>
          </div>
          <div class="site-metric">
            <span class="l"><FlashOutline />缓存命中</span>
            <b>{{ site.metrics && site.metrics.hitRate != null ? `${site.metrics.hitRate}%` : '—' }}</b>
            <div class="meter"><i :style="{ width: `${site.metrics?.hitRate || 0}%`, background: 'var(--accent)' }" /></div>
          </div>
          <div class="site-metric">
            <span class="l"><ServerOutline />回源带宽</span>
            <b>{{ site.metrics && site.metrics.originMbps != null ? fmtBw(site.metrics.originMbps) : '—' }}</b>
            <span class="s">错误率 {{ site.metrics && site.metrics.errorRate != null ? `${site.metrics.errorRate}%` : '—' }}</span>
          </div>
        </div>

        <div class="site-cols">
          <div class="card">
            <div class="card-head">
              <h3>加速域名</h3>
              <span class="chip neutral">{{ site.domains.length }}</span>
              <div class="right"><button class="linkbtn" @click="tab = 'domains'">全部 →</button></div>
            </div>
            <div class="card-body">
              <div v-if="site.domains.length" class="mini-domains">
                <div v-for="d in site.domains.slice(0, 4)" :key="d.id" class="mini-domain">
                  <i class="st" :class="d.status === 'online' ? 'ok' : 'off'" />
                  <span class="n" :title="d.name">{{ d.name }}</span>
                  <span class="chip" :class="certCls(d)">{{ certLabel(d) }}</span>
                </div>
              </div>
              <p v-else class="hint" style="margin: 0">还没有加速域名，去「加速域名」添加第一个子域名。</p>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3>最近事件</h3></div>
            <div class="card-body">
              <div v-if="site.events.length" class="event-list">
                <div v-for="(e, i) in site.events.slice(0, 4)" :key="i" class="ev">
                  <span class="ev-dot" :class="e.type" />
                  <div>
                    <div class="t">{{ e.text }}</div>
                    <div class="m mono">{{ e.time }}</div>
                  </div>
                </div>
              </div>
              <p v-else class="hint" style="margin: 0">暂无事件。配置变更、缓存刷新和证书续签会记录在这里。</p>
            </div>
          </div>
        </div>
      </div>

      <aside class="ws-side">
        <div class="card rail-card">
          <h4><ShieldCheckmarkOutline />HTTPS 证书</h4>
          <div class="cert-big">
            <b :style="{ color: cert.color }">{{ cert.days }}</b>
            <span>{{ cert.caption }}</span>
          </div>
          <div class="meter" style="margin-bottom: 12px"><i :style="{ width: cert.width, background: cert.bar }" /></div>
          <div class="info-row"><span class="k">状态</span><span class="v">{{ cert.text }}</span></div>
          <div class="info-row"><span class="k">颁发机构</span><span class="v">{{ site.cert?.issuer || '—' }}</span></div>
          <!-- 这里算的是 https 开关，不是证书覆盖。标签写「覆盖域名」会让人以为 3/3 是「全都有证书」 -->
          <div class="info-row">
            <span class="k">HTTPS</span>
            <span class="v">{{ site.domains.filter((d) => d.https).length }} / {{ site.domains.length }} 已启用</span>
          </div>
          <button class="btn btn-sm btn-block" style="margin-top: 10px" @click="router.push('/v2/certificates')">管理证书</button>
        </div>

        <div v-if="quotaRows.length" class="card rail-card">
          <h4><BarChartOutline />套餐配额</h4>
          <div class="quota-row" v-for="q in quotaRows" :key="q.label">
            <div class="q-top"><span>{{ q.label }}</span><b class="mono">{{ q.value }}</b></div>
            <div class="meter"><i :style="{ width: q.percent, background: q.color }" /></div>
          </div>
        </div>

        <div class="card rail-card">
          <h4><GlobeOutline />接入信息</h4>
          <template v-if="site.accessType === 'NS' && site.nameServers.length">
            <div v-for="ns in site.nameServers" :key="ns" class="ns-row">
              <span>{{ ns }}</span>
              <button class="copy" title="复制" :class="{ 'is-busy': copyingKey === `ns:${ns}` }" :disabled="!!copyingKey" @click="copy(ns, `ns:${ns}`)"><CopyOutline /></button>
            </div>
          </template>
          <div v-else class="ns-row">
            <span>{{ site.cname || '—' }}</span>
            <button v-if="site.cname && site.cname !== '—'" class="copy" title="复制" :class="{ 'is-busy': copyingKey === 'cname' }" :disabled="!!copyingKey" @click="copy(site.cname, 'cname')"><CopyOutline /></button>
          </div>
          <div v-if="site.verifyCode" class="info-row" style="margin-top: 6px">
            <span class="k">验证码</span><span class="v mono">{{ site.verifyCode }}</span>
          </div>
          <div class="info-row"><span class="k">站点 ID</span><span class="v mono">{{ site.id }}</span></div>
          <div class="info-row"><span class="k">创建于</span><span class="v mono">{{ (site.createdAt || '—').slice(0, 10) }}</span></div>
        </div>
      </aside>
    </div>

    <!-- ================= 加速域名 ================= -->
    <div v-else-if="tab === 'domains'">
      <div class="record-toolbar">
        <div class="left">
          <div class="input" style="width: 280px"><SearchOutline /><input v-model="domainKw" placeholder="搜索加速域名或源站…" /></div>
          <span class="dim" style="font-size: 11.5px">{{ filteredDomains.length }} / {{ site.domains.length }} 个域名</span>
        </div>
        <div class="right">
          <AButton size="sm" @click="openAddDomain"><AddOutline />添加域名</AButton>
        </div>
      </div>

      <div class="card tablecard">
        <table class="dtable">
          <thead>
            <tr>
              <th>加速域名</th>
              <th class="hide-m">源站</th>
              <th>证书</th>
              <th class="hide-s">HTTPS</th>
              <th>状态</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="d in filteredDomains" :key="d.id">
              <td class="c-main" data-l="加速域名">
                <div class="cell-name">
                  <div class="n">{{ d.name }}</div>
                  <div class="s">{{ d.cname }}</div>
                </div>
              </td>
              <td class="hide-m" data-l="源站">
                <div class="mono" style="font-size: 11.5px">{{ d.origin }}</div>
                <div class="dim" style="font-size: 10px">{{ d.originType === 'ipaddr' ? 'IP 源站' : '域名源站' }}</div>
              </td>
              <td data-l="证书"><span class="chip" :class="certCls(d)">{{ certLabel(d) }}</span></td>
              <td class="hide-s" data-l="HTTPS">
                <button class="switch" :class="{ on: d.https, 'is-busy': httpsBusy }" :aria-pressed="d.https" :disabled="httpsBusy" title="切换 HTTPS" @click="flipHttps(d)" />
              </td>
              <td data-l="状态">
                <span class="chip" :class="domainStatus(d.status).cls"><i class="g" />{{ domainStatus(d.status).label }}</span>
              </td>
              <td class="c-actions">
                <div class="row-actions">
                  <button class="linkbtn" :class="{ 'is-busy': copyingKey === `cname:${d.id}` }" :disabled="!!copyingKey" @click="copy(d.cname, `cname:${d.id}`)">复制 CNAME</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!filteredDomains.length" class="empty-state" style="border: 0">
          <GlobeOutline />
          <div>{{ site.domains.length ? '没有匹配的域名' : '还没有加速域名' }}</div>
          <span>{{ site.domains.length ? '换个关键词试试' : '添加域名后，按提示把 CNAME 指到边缘节点即可生效' }}</span>
          <AButton v-if="!site.domains.length" size="sm" variant="primary" @click="openAddDomain">添加域名</AButton>
        </div>
      </div>
    </div>

    <!-- ================= 缓存与刷新 ================= -->
    <div v-else-if="tab === 'cache'" class="ws-grid">
      <div>
        <div class="card">
          <div class="card-head">
            <h3>缓存规则</h3>
            <span class="sub">按优先级从上到下匹配</span>
            <div class="right">
              <button class="linkbtn" @click="openCacheEditor()">编辑规则</button>
              <button class="linkbtn" @click="router.push('/v2/site-rules')">去策略页 →</button>
            </div>
          </div>
          <div class="card-body" style="padding-top: 6px">
            <div v-if="site.cacheRules.length" class="cache-rules">
              <div v-for="r in site.cacheRules" :key="r.id" class="cache-rule">
                <div class="cr-main">
                  <div class="cr-title">
                    <span class="cr-path mono">{{ r.path }}</span>
                    <span class="chip neutral">{{ r.type }}</span>
                  </div>
                  <div class="cr-share">
                    <div class="bar"><i :style="{ width: r.size || '0%' }" /></div>
                    <span>{{ r.size || '0%' }} 命中占比</span>
                  </div>
                </div>
                <div class="cr-cell"><span class="k">缓存</span><b>{{ r.ttl }}</b></div>
                <div class="cr-cell hide-m"><span class="k">优先级</span><b class="mono">{{ r.priority }}</b></div>
                <div class="cr-cell hide-m"><span class="k">命中</span><b class="mono">{{ r.hits }}</b></div>
                <button class="linkbtn" @click="openCacheEditor(r.domain)">编辑</button>
              </div>
            </div>
            <div v-else class="site-empty">
              <LayersOutline />
              <div>还没有缓存规则</div>
              <span>默认遵循源站缓存。可以按加速域名配置路径与 TTL。</span>
              <AButton size="sm" variant="primary" @click="openCacheEditor()">配置缓存规则</AButton>
            </div>
            <p class="hint" style="margin: 14px 0 0">
              缓存规则按加速域名保存，修改后会同时下发到服务商并更新本地记录；「站点策略」用于边缘规则，不等同于 CDN 缓存规则。
            </p>
          </div>
        </div>

        <div class="card" style="margin-top: 16px">
          <div class="card-head"><h3>刷新记录</h3></div>
          <div class="card-body">
            <div v-if="purgeLogs.length" class="event-list">
              <div v-for="(t, i) in purgeLogs" :key="i" class="ev">
                <span class="ev-dot purge" />
                <div>
                  <div class="t">{{ t.text }}</div>
                  <div class="m mono">{{ t.time }} · {{ t.status }}</div>
                </div>
              </div>
            </div>
            <p v-else class="hint" style="margin: 0">还没有刷新记录。</p>
          </div>
        </div>
      </div>

      <aside class="ws-side">
        <div v-if="canWrite" class="card rail-card">
          <h4><FlashOutline />刷新缓存</h4>
          <div class="seg" style="width: 100%; margin-bottom: 10px">
            <button style="flex: 1" :class="{ on: purge.type === 'url' }" @click="purge.type = 'url'">URL</button>
            <button style="flex: 1" :class="{ on: purge.type === 'dir' }" @click="purge.type = 'dir'">目录</button>
            <button style="flex: 1" :class="{ on: purge.type === 'all' }" @click="purge.type = 'all'">全站</button>
          </div>
          <textarea
            v-if="purge.type !== 'all'"
            v-model="purge.text"
            class="site-textarea"
            :placeholder="purge.type === 'url' ? '每行一个 URL，支持通配符\nhttps://demo.com/static/app.js' : '每行一个目录\nhttps://demo.com/static/'"
          />
          <p v-else class="hint" style="margin: 0 0 10px">将清除该站点全部边缘缓存，回源压力会短时上升，请避开业务高峰。</p>
          <div class="purge-count">
            <span>{{ purge.type === 'all' ? '全站缓存' : `${purgeCount} 条${purge.type === 'url' ? ' URL' : '目录'}` }}</span>
            <span class="dim mono">配额 {{ site.quota ? site.quota.purge - site.quota.purgeUsed : '—' }} 次</span>
          </div>
          <AButton variant="primary" block :loading="purging" :disabled="purging || (purge.type !== 'all' && !purgeCount)" @click="submitPurge">
            提交刷新
          </AButton>
          <div class="info-row" style="margin-top: 12px"><span class="k">预计生效</span><span class="v">1–3 分钟</span></div>
          <div class="info-row"><span class="k">本月已用</span><span class="v mono">{{ site.quota?.purgeUsed ?? 0 }} / {{ site.quota?.purge ?? '—' }}</span></div>
        </div>

        <div class="card rail-card">
          <h4><BarChartOutline />配额</h4>
          <div class="quota-row" v-for="q in quotaRows" :key="q.label">
            <div class="q-top"><span>{{ q.label }}</span><b class="mono">{{ q.value }}</b></div>
            <div class="meter"><i :style="{ width: q.percent, background: q.color }" /></div>
          </div>
        </div>
      </aside>
    </div>

    <!-- ================= 回源 ================= -->
    <div v-else-if="tab === 'origin'" class="ws-grid">
      <div>
        <div class="og-brief" :class="originBrief.tone">
          <component :is="originBrief.icon" />
          <div class="og-brief-t">
            <b>{{ originBrief.title }}</b>
            <span>{{ originBrief.desc }}</span>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>源站</h3>
            <span class="sub">
              {{ nodes.length ? `${nodes.length} 个 · 每 30 秒探测一次` : site.origin ? '已配置 · 无探测数据' : '未配置' }}
            </span>
            <div class="right"><button class="linkbtn" @click="originOpen = true">修改</button></div>
          </div>
          <div class="card-body">
            <div v-for="n in nodes" :key="n.addr" class="og-node" :class="[n.health, { 'is-primary': n.role === 'primary' }]">
              <span class="og-role">{{ n.role === 'primary' ? '主' : '备' }}</span>
              <div class="og-node-m">
                <code>{{ n.addr }}</code>
                <p>{{ nodeNote(n) }}</p>
              </div>
              <div class="og-node-r">
                <b v-if="n.ms != null" class="tnum">{{ n.ms }}<small>ms</small></b>
                <span class="chip" :class="healthOf(n.health).cls">{{ healthOf(n.health).label }}</span>
              </div>
            </div>
            <!-- 源站配了、和源站没配，是两件完全不同的事：
                 前者只是没有探测数据，后者才会 502。混成一句会让人去重配一个已经好的源站。 -->
            <div v-if="!nodes.length" class="site-empty">
              <ServerOutline />
              <template v-if="site.origin">
                <div class="mono">{{ site.origin }} · {{ site.protocol }} {{ site.port }}</div>
                <span>源站已经配好，但回源健康探测还没有数据源，所以这里显示不了快慢和可达性。可用性那一页的探测是另一套，不覆盖 CDN 回源。</span>
              </template>
              <template v-else>
                <div>还没有配置源站</div>
                <span>请求打到边缘节点后无处可回，站点会直接返回 502。</span>
              </template>
            </div>
          </div>
        </div>

        <div v-if="originInfo?.switched" class="card">
          <div class="card-head">
            <h3>切流记录</h3>
            <span class="sub">{{ fmtAgo(originInfo.switched.atMinAgo) }}</span>
          </div>
          <div class="card-body">
            <div class="og-flow">
              <div class="og-flow-i"><span>从</span><code>{{ originInfo.switched.from }}</code></div>
              <ArrowForwardOutline class="og-arrow" />
              <div class="og-flow-i"><span>切到</span><code>{{ originInfo.switched.to }}</code></div>
            </div>
            <p class="og-reason">{{ originInfo.switched.reason }}</p>
            <p class="hint" style="margin: 10px 0 0">
              切流由平台自动完成，<b>不会自动切回</b>。主源恢复后需要手动切回，否则备用源会一直承担全部流量。
            </p>
          </div>
        </div>

        <div v-if="originInfo?.errors?.length" class="card">
          <div class="card-head"><h3>回源错误</h3><span class="sub">最近 24 小时 · 按状态码</span></div>
          <div class="card-body" style="padding-top: 4px">
            <div v-for="e in originInfo.errors" :key="e.code" class="og-err">
              <code class="og-code">{{ e.code }}</code>
              <div class="og-err-m">
                <b class="tnum">{{ fmtNum(e.count) }} 次</b>
                <span>{{ e.reason }}</span>
              </div>
              <div class="meter og-err-bar"><i :style="{ width: `${errShare(e.count)}%`, background: 'var(--danger)' }" /></div>
            </div>
          </div>
        </div>

        <div v-if="originInfo" class="card">
          <div class="card-head">
            <h3>回源带宽</h3>
            <span class="sub">{{ originInfo?.originMbps ? `最近 24 小时 · 峰值 ${fmtBw(originInfo?.originPeakMbps)}` : '最近 24 小时' }}</span>
          </div>
          <div class="card-body">
            <div v-if="originInfo?.originMbps && originTrend.length" class="og-bars">
              <i v-for="(v, i) in originTrend" :key="i" :style="{ height: `${barH(v)}%` }" :title="`${fmtBw(v)}`" />
            </div>
            <div v-else class="site-empty sm">
              <ServerOutline />
              <div>{{ originInfo?.originMbps ? '还在等第一组采样' : '没有成功的回源，所以也没有回源带宽' }}</div>
            </div>
            <div v-if="originInfo?.originMbps && originTrend.length" class="og-bars-x">
              <span>24 小时前 · {{ fmtBw(originTrend[0]) }}</span>
              <span>现在 · {{ fmtBw(originTrend[originTrend.length - 1]) }}</span>
            </div>
          </div>
        </div>
      </div>

      <aside class="ws-side">
        <!-- 没有回读数据时，把「不知道」画成数值是最坏的一种：长连接会显示成「已关闭」，
             带宽显示成「0 Mbps」。看的人会以为这是测量结果。 -->
        <div v-if="!originInfo" class="card rail-card">
          <h4><ServerOutline />回源参数</h4>
          <div class="site-empty sm">
            <ServerOutline />
            <div>这些参数要回读服务商配置</div>
            <span>源站地址在左边；超时、重试、长连接存在服务商侧，目前没有回读接口。</span>
          </div>
          <AButton block style="margin-top: 10px" @click="originOpen = true">去配置</AButton>
        </div>
        <div v-else class="card rail-card">
          <h4><ServerOutline />回源参数</h4>
          <div class="info-row"><span class="k">回源 Host</span><span class="v mono">{{ originInfo.host || site.name }}</span></div>
          <div class="info-row"><span class="k">协议 / 端口</span><span class="v mono">{{ originInfo.protocol }} : {{ originInfo.port }}</span></div>
          <div class="info-row"><span class="k">超时</span><span class="v">{{ originInfo.timeoutSec }} 秒</span></div>
          <div class="info-row"><span class="k">重试</span><span class="v">{{ originInfo.retries }} 次</span></div>
          <div class="info-row"><span class="k">长连接</span><span class="v">{{ originInfo.keepAlive ? '已开启' : '已关闭' }}</span></div>
          <AButton block style="margin-top: 10px" @click="originOpen = true">修改参数</AButton>
        </div>

        <div v-if="originInfo" class="card rail-card">
          <h4><FlashOutline />回源压力</h4>
          <div class="og-gauge">
            <div class="og-gauge-v">
              <b class="tnum"><template v-if="site.metrics && site.metrics.hitRate != null">{{ site.metrics.hitRate }}<small>%</small></template><template v-else>—</template></b>
              <span>缓存命中率</span>
            </div>
            <div class="meter"><i :style="{ width: `${site.metrics?.hitRate || 0}%`, background: 'var(--accent)' }" /></div>
            <p v-if="missCost !== '—'" class="og-gauge-n">
              每少命中 1 个百分点，回源带宽大约多
              <b>{{ missCost }} Mbps</b>。
            </p>
            <p v-else class="og-gauge-n">没有成功的回源，带宽与命中率暂时都算不出来。</p>
            <div class="info-row"><span class="k">当前回源</span><span class="v mono">{{ fmtBw(originInfo?.originMbps) }}</span></div>
            <div class="info-row"><span class="k">24h 峰值</span><span class="v mono">{{ fmtBw(originInfo?.originPeakMbps) }}</span></div>
          </div>
        </div>
      </aside>
    </div>

    <!-- ================= 安全 ================= -->
    <div v-else-if="tab === 'security'" class="ws-grid">
      <div>
        <div class="og-brief" :class="secBrief.tone">
          <component :is="secBrief.icon" />
          <div class="og-brief-t">
            <b>{{ secBrief.title }}</b>
            <span>{{ secBrief.desc }}</span>
          </div>
        </div>

        <div v-if="sec?.supported" class="site-metrics">
          <div class="site-metric">
            <span class="l"><ShieldCheckmarkOutline />{{ sec?.wafMode === 'monitor' ? '命中（未拦）' : '拦截' }}</span>
            <b>{{ fmtNum(sec?.blocked24h) }}</b>
            <span class="s">24h · 占 {{ blockShare }}%</span>
          </div>
          <div class="site-metric">
            <span class="l"><PulseOutline />挑战</span>
            <b>{{ fmtNum(sec?.challenged24h) }}</b>
            <span class="s">{{ sec?.challenged24h ? 'JS 挑战 / 验证码' : '没有触发挑战' }}</span>
          </div>
          <div class="site-metric">
            <span class="l"><CloudOutline />放行</span>
            <b>{{ fmtNum(sec?.allowed24h) }}</b>
            <span class="s">正常到达源站</span>
          </div>
          <div class="site-metric">
            <span class="l"><WarningOutline />命中规则</span>
            <b>{{ activeRules }}</b>
            <span class="s">共 {{ sec?.rules.length || 0 }} 条 · {{ sec?.rules.filter((r) => r.enabled).length || 0 }} 条启用</span>
          </div>
        </div>

        <div v-if="!sec?.supported" class="card">
          <div class="card-head"><h3>站点级安全没有可用数据源</h3></div>
          <div class="card-body">
            <p class="hint" style="margin: 0 0 8px; line-height: 1.7">
              {{ sec?.reason || '这个站点的防护配置需要在服务商侧查看。' }}
            </p>
            <p class="hint" style="margin: 0; line-height: 1.7">
              当前系统仅提供账号级安全接口（<code>/api/cdn/accounts/:aid/security/*</code>：WAF 模板/规则、DDoS、源站保护、IP 组）。
              页面不伪造拦截次数、规则命中与 IP 名单，也不提供点了不会生效的开关。
            </p>
          </div>
        </div>

        <div v-if="sec?.supported && sec?.falsePositive" class="card so-fp">
          <div class="card-head">
            <h3><WarningOutline />可能误伤</h3>
            <span class="chip warn">{{ fmtNum(sec.falsePositive.hits24h) }} 次</span>
          </div>
          <div class="card-body">
            <p class="so-fp-sample"><code>{{ sec.falsePositive.sample }}</code></p>
            <p class="so-fp-advice">{{ sec.falsePositive.advice }}</p>
            <div class="so-fp-act">
              <AButton size="sm" @click="focusRule(sec.falsePositive.ruleId)">看这条规则</AButton>
              <AButton size="sm" variant="ghost" @click="router.push('/v2/site-rules')">去策略页调整</AButton>
            </div>
          </div>
        </div>

        <div v-if="sec?.supported" class="card">
          <div class="card-head so-rules-head">
            <h3>生效的规则</h3>
            <span v-if="sec" class="sub">{{ fmtNum(sec.blocked24h) }} 次{{ sec.wafMode === 'monitor' ? '命中' : '拦截' }}里，{{ topRuleText }}</span>
            <span v-else class="sub">没有回读数据</span>
            <div class="right"><button class="linkbtn" @click="router.push('/v2/site-rules')">策略页 →</button></div>
          </div>
          <div class="card-body" style="padding-top: 4px">
            <div v-if="!sec" class="site-empty">
              <ShieldCheckmarkOutline />
              <div>这一屏还没有数据源</div>
              <span>WAF 模式、拦截次数与规则命中要从服务商的防护接口回读；目前只做了「下发站点策略」，没有回读这一半。</span>
            </div>
            <div v-else-if="!sec.rules.length" class="site-empty">
              <ShieldCheckmarkOutline />
              <div>这个站点没有生效的规则</div>
              <span>没有规则命中不代表没人打——先去「站点策略」看有没有可下发的通用策略。</span>
            </div>
            <div v-for="r in sec?.rules || []" :key="r.id" class="so-rule" :class="{ off: !r.enabled, hl: hlRule === r.id }" :data-rule="r.id">
              <div class="so-rule-m">
                <b>{{ r.name }}</b>
                <span class="so-rule-kind">{{ KIND_LABEL[r.kind] }}</span>
                <em v-if="r.note">{{ r.note }}</em>
              </div>
              <div class="so-rule-hits">
                <b class="tnum">{{ fmtNum(r.hits24h) }}</b>
                <span>24h 命中</span>
              </div>
              <span class="chip" :class="r.enabled ? 'neutral' : 'muted'">{{ r.enabled ? r.action : '停用' }}</span>
              <button class="switch" :class="{ on: r.enabled, 'is-busy': ruleBusy === r.id }" :disabled="!isAdmin || !!ruleBusy" :title="isAdmin ? (r.enabled ? '暂停这条规则' : '启用这条规则') : '站点安全配置仅管理员可用'" @click="toggleRule(r)" />
            </div>
          </div>
        </div>

        <div v-if="sec?.supported" class="card">
          <div class="card-head">
            <h3>IP 名单</h3>
            <span class="sub">允许 {{ sec?.allow.length || 0 }} · 拒绝 {{ sec?.deny.length || 0 }}</span>
          </div>
          <div class="card-body" style="padding-top: 4px">
            <div class="so-ip-group">
              <h5>放行 <em>命中后不再走 WAF</em></h5>
              <div v-for="ip in sec?.allow || []" :key="ip.ip" class="so-ip">
                <code>{{ ip.ip }}</code>
                <span>{{ ip.note }}</span>
                <em class="tnum">{{ fmtAgo(ip.lastSeenMinAgo) }}</em>
              </div>
              <p v-if="!sec?.allow.length" class="so-none">没有放行条目。压测、合作方回源这类固定来源建议加进来，免得被限速。</p>
            </div>
            <div class="so-ip-group">
              <h5>拒绝 <em>直接返回 403，不消耗回源</em></h5>
              <div v-for="ip in sec?.deny || []" :key="ip.ip" class="so-ip" :class="{ orphan: ip.lastSeenMinAgo == null }">
                <code>{{ ip.ip }}</code>
                <span>{{ ip.note }}</span>
                <em class="tnum">{{ ip.lastSeenMinAgo == null ? '30 天内没出现' : fmtAgo(ip.lastSeenMinAgo) }}</em>
              </div>
              <p v-if="!sec?.deny.length" class="so-none">没有拒绝条目。</p>
            </div>
            <p v-if="orphanCount" class="so-orphan-note">
              {{ orphanCount }} 条拒绝记录 30 天内未再出现，攻击者可能已更换 IP。保留记录不影响正确性，但名单会持续增长，建议定期清理。
            </p>
          </div>
        </div>
      </div>

      <aside class="ws-side">
        <div class="card rail-card">
          <h4><ShieldCheckmarkOutline />防护模式</h4>
          <div class="so-modes">
            <button v-for="m in WAF_MODES" :key="m.key" :class="{ on: sec?.wafMode === m.key, 'is-busy': wafBusy === m.key }" :disabled="!isAdmin || !canProtect || !!wafBusy" @click="setWaf(m.key)">
              <b>{{ m.label }}</b>
              <span>{{ m.desc }}</span>
            </button>
          </div>
          <p class="hint" style="margin: 10px 0 0">
            {{ modeHint }}
          </p>
        </div>

        <div v-if="sec?.supported" class="card rail-card">
          <h4><BarChartOutline />{{ sec?.wafMode === 'monitor' ? '命中构成' : '拦截构成' }}</h4>
          <div class="so-mix" :class="{ monitor: sec?.wafMode === 'monitor' }">
            <div class="so-mix-bar">
              <i class="block" :style="{ width: `${blockShare}%` }" />
              <i class="chal" :style="{ width: `${chalShare}%` }" />
            </div>
            <div class="so-mix-lg">
              <span><i class="block" />{{ sec?.wafMode === 'monitor' ? '命中' : '拦截' }} {{ blockShare }}%</span>
              <span><i class="chal" />挑战 {{ chalShare }}%</span>
              <span><i class="pass" />放行 {{ (100 - blockShare - chalShare).toFixed(1) }}%</span>
            </div>
          </div>
          <div class="info-row"><span class="k">WAF 模式</span><span class="v">{{ modeLabel }}</span></div>
          <div class="info-row"><span class="k">规则来源</span><span class="v">{{ canProtect ? '站点策略下发' : '—' }}</span></div>
        </div>
      </aside>
    </div>

    <!-- ================= 规则引擎 ================= -->
    <div v-else-if="tab === 'rules' && canRules" class="rp-embed">
      <RulesPanel :aid="site.accountId ?? 0" :zone-id="siteZoneId" :route="site.route" :domains="site.domains.map((d) => d.name)" />
    </div>

    <!-- ================= 高级能力 ================= -->
    <div v-else-if="tab === 'advanced' && canAdvanced" class="rp-embed">
      <SiteAdvanced
        :aid="site.accountId ?? 0"
        :zone-id="siteZoneId"
        :route-name="String(site.route || '')"
        :site-name="site.name"
        :can-write="canWrite"
      />
    </div>

    <!-- ================= 设置 ================= -->
    <div v-else class="settings-grid">
      <div class="card">
        <div class="card-head"><h3>基本信息</h3></div>
        <div class="card-body">
          <div class="info-row"><span class="k">站点名称</span><span class="v">{{ site.name }}</span></div>
          <div class="info-row"><span class="k">站点 ID</span><span class="v mono">{{ site.id }}</span></div>
          <div class="info-row"><span class="k">加速账户</span><span class="v">{{ site.providerName }} · {{ site.accountName }}</span></div>
          <div class="info-row"><span class="k">套餐</span><span class="v">{{ site.plan }}</span></div>
          <div class="info-row"><span class="k">加速区域</span><span class="v">{{ areaLabel(site.area) }}</span></div>
          <div class="info-row"><span class="k">接入方式</span><span class="v">{{ site.accessType }}</span></div>
          <div class="info-row"><span class="k">创建时间</span><span class="v mono">{{ site.createdAt || '—' }}</span></div>
          <div class="info-row"><span class="k">最近同步</span><span class="v mono">{{ site.updatedAt || '—' }}</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>接入配置</h3></div>
        <div class="card-body">
          <template v-if="site.accessType === 'NS' && site.nameServers.length">
            <p class="hint" style="margin: 0 0 8px">在域名注册商处把 NS 指向以下地址：</p>
            <div class="ns-row" v-for="ns in site.nameServers" :key="ns">
              <span>{{ ns }}</span>
              <button class="copy" :class="{ 'is-busy': copyingKey === `ns:${ns}` }" :disabled="!!copyingKey" @click="copy(ns, `ns:${ns}`)"><CopyOutline /></button>
            </div>
          </template>
          <template v-else>
            <p class="hint" style="margin: 0 0 8px">为加速域名添加 CNAME 记录：</p>
            <div class="ns-row">
              <span>{{ site.cname || '—' }}</span>
              <button v-if="site.cname && site.cname !== '—'" class="copy" :class="{ 'is-busy': copyingKey === 'cname' }" :disabled="!!copyingKey" @click="copy(site.cname, 'cname')"><CopyOutline /></button>
            </div>
          </template>
          <div v-if="site.verifyCode" class="info-row" style="margin-top: 8px">
            <span class="k">归属验证码</span><span class="v mono">{{ site.verifyCode }}</span>
          </div>
          <div class="info-row"><span class="k">验证状态</span><span class="v">{{ site.status === 'pending' ? '等待验证' : '已验证' }}</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>回源设置</h3>
          <div class="right"><button class="linkbtn" @click="originOpen = true">修改</button></div>
        </div>
        <div class="card-body">
          <div class="info-row"><span class="k">源站地址</span><span class="v mono">{{ site.origin }}</span></div>
          <div class="info-row"><span class="k">回源协议</span><span class="v">{{ site.protocol }}</span></div>
          <div class="info-row"><span class="k">回源端口</span><span class="v mono">{{ site.port }}</span></div>
          <div class="info-row"><span class="k">回源 Host</span><span class="v mono">{{ site.name }}</span></div>
          <div class="info-row"><span class="k">健康检查</span><span class="v" :style="{ color: site.status === 'error' ? 'var(--danger)' : 'var(--ok)' }">{{ site.status === 'error' ? '异常' : '正常' }}</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>套餐与配额</h3><span class="chip neutral">{{ site.plan }}</span></div>
        <div class="card-body">
          <div class="quota-row" v-for="q in quotaRows" :key="q.label" style="padding: 8px 0">
            <div class="q-top"><span>{{ q.label }}</span><b class="mono">{{ q.value }}</b></div>
            <div class="meter"><i :style="{ width: q.percent, background: q.color }" /></div>
          </div>
        </div>
      </div>

      <div class="card danger-zone">
        <div class="card-head"><h3>危险操作</h3></div>
        <div class="card-body">
          <div class="danger-row">
            <div>
              <b>{{ site.paused ? '恢复站点' : '暂停站点' }}</b>
              <span>{{ site.paused ? '恢复后边缘节点会重新接受流量。' : '暂停后所有加速域名将停止响应，解析仍然保留。' }}</span>
            </div>
            <AButton size="sm" :loading="pauseBusy" :disabled="pauseBusy" @click="flipPause">{{ site.paused ? '恢复' : '暂停' }}</AButton>
          </div>
          <div class="danger-row">
            <div>
              <b>移除站点</b>
              <span>从本系统移除管理关系，不会删除服务商侧的站点。</span>
            </div>
            <AButton size="sm" variant="danger" :disabled="removing" @click="removeOpen = true">移除</AButton>
          </div>
        </div>
      </div>
    </div>

    <!-- 添加域名 -->
    <AppModal v-if="addOpen" title="添加加速域名" subtitle="域名生效前需要把 CNAME 指向边缘节点。" :icon="GlobeOutline" @close="addOpen = false" :busy="adding">
      <div class="field">
        <label>加速域名<span class="req">*</span></label>
        <div class="domain-input">
          <input v-model="domainForm.prefix" placeholder="www" />
          <span class="suffix">.{{ site.name }}</span>
        </div>
        <div class="hint">留空则接入主域名 {{ site.name }}。</div>
      </div>
      <div class="field">
        <label>源站地址<span class="req">*</span></label>
        <div class="control"><input v-model="domainForm.origin" placeholder="203.0.113.10 或 origin.example.com" /></div>
      </div>
      <div class="field-2">
        <div class="field">
          <label>源站类型</label>
          <div class="seg" style="width: 100%">
            <button style="flex: 1" :class="{ on: domainForm.originType === 'ipaddr' }" @click="domainForm.originType = 'ipaddr'">IP</button>
            <button style="flex: 1" :class="{ on: domainForm.originType === 'domain' }" @click="domainForm.originType = 'domain'">域名</button>
          </div>
        </div>
        <div class="field">
          <label>证书</label>
          <div class="seg" style="width: 100%">
            <button
              style="flex: 1"
              :class="{ on: domainForm.cert === 'freecert' }"
              :disabled="!isAdmin"
              :title="isAdmin ? '' : '证书配置仅管理员可用'"
              @click="domainForm.cert = 'freecert'"
            >
              免费证书
            </button>
            <button style="flex: 1" :class="{ on: domainForm.cert === 'none' }" @click="domainForm.cert = 'none'">暂不启用</button>
          </div>
        </div>
      </div>
      <template #foot>
        <span class="left">{{ isAdmin ? '添加后会自动尝试创建 CNAME 记录' : '普通用户先接入域名，证书由管理员后续配置' }}</span>
        <AButton :disabled="adding" @click="addOpen = false">取消</AButton>
        <AButton variant="primary" :loading="adding" :disabled="adding || !domainForm.origin.trim()" @click="submitDomain">添加域名</AButton>
      </template>
    </AppModal>

    <!-- 修改回源 -->
    <AppModal v-if="originOpen" title="修改回源" subtitle="修改后新请求立即生效，已缓存的资源不受影响；配置按加速域名保存。" :icon="ServerOutline" :busy="originBusy" @close="originOpen = false">
      <div class="field">
        <label>加速域名</label>
        <div class="control">
          <select v-model="originForm.domainId" style="width: 100%" @change="onOriginDomainChange">
            <option v-for="d in site.domains" :key="d.id" :value="d.id">{{ d.name }}</option>
          </select>
        </div>
        <div class="hint">只修改所选加速域名的回源配置。</div>
      </div>
      <div class="field">
        <label>源站地址</label>
        <div class="control"><input v-model="originForm.origin" /></div>
      </div>
      <div class="field-2">
        <div class="field">
          <label>协议</label>
          <div class="seg" style="width: 100%">
            <button style="flex: 1" :class="{ on: originForm.protocol === 'HTTPS' }" @click="originForm.protocol = 'HTTPS'">HTTPS</button>
            <button style="flex: 1" :class="{ on: originForm.protocol === 'HTTP' }" @click="originForm.protocol = 'HTTP'">HTTP</button>
          </div>
        </div>
        <div class="field">
          <label>端口</label>
          <div class="control"><input v-model.number="originForm.port" type="number" /></div>
        </div>
      </div>
      <template #foot>
        <AButton :disabled="originBusy" @click="originOpen = false">取消</AButton>
        <AButton variant="primary" :loading="originBusy" :disabled="originBusy" @click="saveOrigin">保存</AButton>
      </template>
    </AppModal>

    <AppModal v-if="cacheOpen" title="编辑缓存规则" subtitle="按加速域名保存；路径与 TTL 每行一条，留空表示清空该域名的缓存规则。" :icon="LayersOutline" :busy="cacheBusy" @close="cacheOpen = false">
      <div class="field">
        <label>加速域名</label>
        <div class="control">
          <select v-model="cacheForm.domainId" style="width: 100%" @change="onCacheDomainChange">
            <option v-for="d in site.domains" :key="d.id" :value="d.id">{{ d.name }}</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label>规则列表</label>
        <textarea
          v-model="cacheForm.text"
          class="site-textarea"
          placeholder="/static/ 86400&#10;*.jpg 604800"
        />
        <div class="hint">格式：路径 + 空格 + TTL 秒数。TTL 支持 0 到 31536000。</div>
      </div>
      <template #foot>
        <span class="left">保存后会下发到服务商并同步本地规则</span>
        <AButton :disabled="cacheBusy" @click="cacheOpen = false">取消</AButton>
        <AButton variant="primary" :loading="cacheBusy" :disabled="cacheBusy" @click="saveCacheRules">保存规则</AButton>
      </template>
    </AppModal>

    <ConfirmDialog
      v-if="removeOpen"
      danger
      title="移除站点"
      :message="`确认从本系统移除 ${site.name}？移除后不再同步流量与证书状态，服务商侧的站点不会受影响。`"
      confirm-text="移除站点"
      hint="可随时重新接入"
      :busy="removing"
      @close="removeOpen = false"
      @confirm="removeSite"
    />
    </template>
  </section>
</template>

<script setup lang="ts">
import { toast } from '../toast';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AddOutline,
  ArrowBackOutline,
  ArrowForwardOutline,
  BarChartOutline,
  CloudDownloadOutline,
  CloudOutline,
  CopyOutline,
  FlashOutline,
  GlobeOutline,
  LayersOutline,
  OpenOutline,
  PulseOutline,
  RefreshOutline,
  SearchOutline,
  ServerOutline,
  ShieldCheckmarkOutline,
  SwapHorizontalOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import SparkChart from '../components/SparkChart.vue';
import AppModal from '../components/AppModal.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import AButton from '../components/AButton.vue';
import TopProgress from '../components/TopProgress.vue';
import RulesPanel from '../rules/RulesPanel.vue';
import SiteAdvanced from '../components/SiteAdvanced.vue';
import { api } from '../../api';
import { useAuthStore } from '../../stores/auth';
import { providerMeta } from '../lib';
import {
  areaLabel,
  fetchSite,
  fmtAgo,
  fmtBw,
  fmtGB,
  fmtNum,
  statusMeta,
  trendText,
  type OriginNode,
  type SiteDetail,
  type SiteDomain,
} from '../sites';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const site = ref<SiteDetail | null>(null);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const tab = ref<'overview' | 'domains' | 'cache' | 'origin' | 'security' | 'rules' | 'advanced' | 'settings'>('overview');
const metric = ref<'req' | 'flux' | 'bw'>('req');
const domainKw = ref('');

const addOpen = ref(false);
const adding = ref(false);
const originOpen = ref(false);
const cacheOpen = ref(false);
const cacheBusy = ref(false);
const removeOpen = ref(false);
const domainForm = ref({ prefix: '', origin: '', originType: 'ipaddr', cert: 'freecert' });
const originForm = ref({ domainId: '', origin: '', protocol: 'HTTPS', port: 443 });
const cacheForm = ref({ domainId: '', text: '' });
const isAdmin = computed(() => Number(auth.user?.level || 0) >= 2);
const canWrite = computed(() => ['admin', 'owner', 'write'].includes(String(site.value?.access || '')));

const purge = ref({ type: 'url', text: '' });
const purging = ref(false);
const purgeLogs = ref<{ text: string; time: string; status: string }[]>([]);
const copyingKey = ref('');
const ruleBusy = ref('');
const wafBusy = ref('');
const originBusy = ref(false);
const pauseBusy = ref(false);
const httpsBusy = ref(false);
const removing = ref(false);

const siteId = computed(() => String(route.params.id || ''));

/** 站点 id 形如「账户号:zoneId」，规则引擎接口需要拆开后的 zoneId */
const siteZoneId = computed(() => {
  const s = site.value;
  if (!s) return '';
  const prefix = `${s.accountId}:`;
  return s.id.startsWith(prefix) ? s.id.slice(prefix.length) : s.id.split(':').slice(1).join(':');
});

/** 规则引擎仅腾讯云 EdgeOne 与阿里云 ESA 支持（后端 provider 能力） */
const canRules = computed(() => ['tencent_edgeone', 'aliyun_esa'].includes(String(site.value?.route || '')));

/** 高级能力（源站组 / 负载均衡 / 四层代理等）仅站点级服务商 EdgeOne、ESA 提供 */
const canAdvanced = computed(() => ['tencent_edgeone', 'aliyun_esa'].includes(String(site.value?.route || '')));

const cert = computed(() => {
  const c = site.value?.cert;
  const days = c?.days ?? null;
  const width = days === null ? '0%' : `${Math.max(3, Math.min(100, Math.round((days / 90) * 100)))}%`;
  if (!c || c.status === 'none') return { days: '—', caption: '未启用 HTTPS', text: '未启用 HTTPS', color: 'var(--text-3)', width: '0%', bar: 'var(--text-4)', tone: 'muted' };
  if (c.status === 'pending') return { days: '—', caption: '证书签发中', text: '证书签发中', color: 'var(--warn)', width: '18%', bar: 'var(--warn)', tone: 'warn' };
  // 云端已配置但拿不到有效期（如 EdgeOne 平台免费证书）：不能显示成「— 天后到期」
  if (days === null) return { days: '—', caption: '有效期未知', text: c.label, color: 'var(--ok)', width: '0%', bar: 'var(--accent)', tone: 'ok' };
  if (days !== null && days <= 7) return { days, caption: '天后到期', text: `${days} 天后到期`, color: 'var(--danger)', width, bar: 'var(--danger)', tone: 'danger' };
  if (days !== null && days <= 30) return { days, caption: '天后到期', text: `${days} 天后到期`, color: 'var(--warn)', width, bar: 'var(--warn)', tone: 'warn' };
  return { days: days ?? '—', caption: '天后到期', text: c.label, color: 'var(--ok)', width, bar: 'var(--accent)', tone: 'ok' };
});

const healthText = computed(() => {
  if (!site.value) return '—';
  const tone = statusMeta(site.value).tone;
  if (tone === 'danger') return '配置异常';
  if (tone === 'warn') return '等待归属验证';
  if (site.value.paused) return '已暂停调度';
  return `运行中 · ${uptimeDays.value} 天`;
});

const uptimeDays = computed(() => {
  const start = site.value?.createdAt ? new Date(String(site.value.createdAt).replace(' ', 'T')).getTime() : NaN;
  if (Number.isNaN(start)) return '—';
  return Math.max(0, Math.floor((Date.now() - start) / 86400000));
});

const filteredDomains = computed(() => {
  const list = site.value?.domains || [];
  const q = domainKw.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((d) => `${d.name} ${d.origin}`.toLowerCase().includes(q));
});

const axisLabels = computed(() => {
  const series = site.value?.metrics?.series || [];
  if (!series.length) return [];
  const idx = [0, 5, 11, 17, 23].filter((i) => i < series.length);
  return idx.map((i) => series[i].t);
});

const chartStroke = computed(() => (metric.value === 'req' ? 'var(--accent)' : metric.value === 'flux' ? 'var(--violet)' : 'var(--info)'));

const chartPoints = computed(() => {
  const m = site.value?.metrics;
  if (!m?.series?.length) return [];
  if (metric.value === 'req') return m.series.map((p) => p.req);
  const mbPerReq = (m.fluxGB * 1024) / Math.max(m.requests, 1);
  if (metric.value === 'flux') return m.series.map((p) => +(p.req * mbPerReq).toFixed(1));
  return m.series.map((p) => +((p.req * mbPerReq * 8) / 3600).toFixed(2));
});

const bigValue = computed(() => {
  const m = site.value?.metrics;
  if (!m) return '—';
  if (metric.value === 'req') return fmtNum(m.requests);
  if (metric.value === 'flux') return fmtGB(m.fluxGB);
  return fmtBw(m.bandwidthMbps);
});

const bigUnit = computed(() => (metric.value === 'req' ? '次请求' : metric.value === 'flux' ? '总出流量' : '平均带宽'));

const quotaRows = computed(() => {
  const q = site.value?.quota;
  if (!q) return [];
  const pct = (a: number, b: number) => (b ? `${Math.min(100, Math.round((a / b) * 100))}%` : '0%');
  const tone = (p: number) => (p >= 90 ? 'var(--danger)' : p >= 70 ? 'var(--warn)' : 'var(--accent)');
  const p1 = q.flux ? Math.round((q.used / q.flux) * 100) : 0;
  const p2 = q.purge ? Math.round((q.purgeUsed / q.purge) * 100) : 0;
  const p3 = q.rules ? Math.round((q.rulesUsed / q.rules) * 100) : 0;
  return [
    { label: '流量', value: `${fmtGB(q.used)} / ${fmtGB(q.flux)}`, percent: pct(q.used, q.flux), color: tone(p1) },
    { label: '刷新次数', value: `${q.purgeUsed} / ${q.purge}`, percent: pct(q.purgeUsed, q.purge), color: tone(p2) },
    { label: '规则数', value: `${q.rulesUsed} / ${q.rules}`, percent: pct(q.rulesUsed, q.rules), color: tone(p3) },
  ];
});

const purgeCount = computed(() => purge.value.text.split('\n').map((s) => s.trim()).filter(Boolean).length);

/* ---------------- 回源 ---------------- */

const originInfo = computed(() => site.value?.originInfo || null);

const nodes = computed<OriginNode[]>(() => {
  const o = originInfo.value;
  if (!o) return [];
  return [o.primary, ...o.backups];
});

const HEALTH_META: Record<string, { label: string; cls: string }> = {
  ok: { label: '正常', cls: 'ok' },
  slow: { label: '偏慢', cls: 'warn' },
  down: { label: '不通', cls: 'danger' },
  untested: { label: '未探测', cls: 'muted' },
};

function healthOf(h: string) {
  return HEALTH_META[h] || HEALTH_META.untested;
}

function nodeNote(n: OriginNode): string {
  if (n.health === 'untested') return '只配了地址，从来没探测过——真切过去才知道能不能用';
  if (n.health === 'down') return n.note || '连接超时';
  if (n.note) return n.note;
  return n.probeMinAgo != null ? `每 30 秒探测 · 上次 ${fmtAgo(n.probeMinAgo)}` : '';
}

/** 标签上的小圆点：只在「现在有事」时亮 */
const originAlert = computed(() => {
  const o = originInfo.value;
  if (!o) return '';
  const usable = nodes.value.filter((n) => n.health === 'ok' || n.health === 'slow').length;
  if (!usable) return 'danger';
  if (o.primary.health === 'down') return 'danger';
  if (o.primary.health === 'slow' || o.backups.some((b) => b.health === 'untested')) return 'warn';
  return '';
});

/**
 * 回源的一句话判断。
 * 顺序是有意的：先说「还能不能打开」，再说「走的是谁」，最后才说配置细节。
 */
const originBrief = computed(() => {
  const o = originInfo.value;
  if (!o) {
    // 源站地址是配了的（所以在下面卡片里能看到 IP），缺的是「探测」这一半。
    // 说成「还没有回源配置」，人会去重配一个本来正常的源站。
    const addr = site.value?.origin;
    if (addr) {
      return {
        tone: 'muted',
        icon: ServerOutline,
        title: '源站已配置，但没有探测数据',
        desc: `源站写的是 ${addr}。回源快慢、切流与错误码统计都要靠主动探测，这一半还没接。`,
      };
    }
    return { tone: 'warn', icon: ServerOutline, title: '还没有配置源站', desc: '请求打到边缘节点后无处可回，站点会直接返回 502。' };
  }
  if (site.value?.status === 'pending') {
    return {
      tone: 'muted',
      icon: ServerOutline,
      title: '站点还没通过归属验证，回源探测没有开始',
      desc: `源站写的是 ${o.primary.addr}，验证通过后才会有探测数据。`,
    };
  }
  if (site.value?.paused) {
    return {
      tone: 'muted',
      icon: ServerOutline,
      title: '站点已暂停，边缘节点不再回源',
      desc: `最后一个已知状态：${o.primary.addr} ${o.primary.ms != null ? `${o.primary.ms}ms` : '未探测'}。恢复站点后会重新开始探测。`,
    };
  }
  const usable = nodes.value.filter((n) => n.health === 'ok' || n.health === 'slow');
  if (!usable.length) {
    return {
      tone: 'danger',
      icon: WarningOutline,
      title: `所有源站都探测不通，这个站点现在打不开`,
      desc: `${o.primary.addr}：${o.primary.note || '连接超时'}。${o.backups.length ? '备用源同样不可用。' : '而且没有配置备用源——没有可以切的地方。'}`,
    };
  }
  if (o.switched) {
    return {
      tone: 'warn',
      icon: ServerOutline,
      title: `${fmtAgo(o.switched.atMinAgo)}，流量切到了备用源`,
      desc: `${o.switched.from} 出问题后自动切换，现在全部请求走 ${o.switched.to}。主源恢复后不会自动切回，需要手动处理。`,
    };
  }
  const untested = o.backups.filter((b) => b.health === 'untested');
  if (untested.length) {
    return {
      tone: 'warn',
      icon: WarningOutline,
      title: '备用源配了，但从没被探测过',
      desc: `${untested[0].addr} 仅存在于配置中。切换时可能发现无法连接，等同于没有备用。`,
    };
  }
  if (o.primary.health === 'slow') {
    return {
      tone: 'warn',
      icon: WarningOutline,
      title: `主源响应 ${o.primary.ms}ms，已经明显偏慢`,
      desc: `${o.primary.note || '源站处理慢会直接拖慢首字节'}。命中率再高，未命中的那部分用户也在等。`,
    };
  }
  return {
    tone: 'ok',
    icon: ServerOutline,
    title: `主源正常，${o.primary.ms}ms`,
    desc: o.backups.length
      ? `备用 ${o.backups[0].addr} 也在线（${o.backups[0].ms}ms），切流随时可用。`
      : '没有备用源：这个源挂了，站点就挂了。至少再加一个。',
  };
});

/** 现在真正接流量的是谁：切过流就是备用，否则是配置里的主源 */
const activeOrigin = computed(() => {
  const o = originInfo.value;
  if (!o) return site.value?.origin || '—';
  return o.switched ? o.switched.to : o.primary.addr;
});

const originTrend = computed(() => originInfo.value?.trend || []);
const trendPeak = computed(() => Math.max(1, ...originTrend.value));

function barH(v: number): number {
  return Math.max(6, Math.round((v / trendPeak.value) * 100));
}

function errShare(c: number): number {
  const total = (originInfo.value?.errors || []).reduce((s, e) => s + e.count, 0);
  return total ? Math.round((c / total) * 100) : 0;
}

/** 命中率少一个点，回源带宽会多多少：B / (100 - hitRate) */
const missCost = computed(() => {
  const m = site.value?.metrics;
  const o = originInfo.value;
  if (!m || m.hitRate == null || !o || !o.originMbps) return '—';
  const gap = Math.max(1, 100 - m.hitRate);
  return Math.round((o.originMbps / gap) * 10) / 10;
});

/* ---------------- 安全 ---------------- */

const sec = computed(() => site.value?.security || null);
const hlRule = ref('');

const KIND_LABEL: Record<string, string> = { waf: 'WAF', ratelimit: '限速', hotlink: '热链', ip: 'IP', bot: 'Bot' };

const WAF_MODES = [
  { key: 'block', label: '拦截', desc: '命中即返回 403' },
  { key: 'monitor', label: '观察', desc: '只记日志，不拦' },
  { key: 'off', label: '关闭', desc: '所有规则停用' },
] as const;

const totalReq = computed(() => {
  const s = sec.value;
  if (!s) return 0;
  return s.blocked24h + s.challenged24h + s.allowed24h;
});

const blockShare = computed(() => {
  const t = totalReq.value;
  return t ? +((sec.value!.blocked24h / t) * 100).toFixed(1) : 0;
});

const chalShare = computed(() => {
  const t = totalReq.value;
  return t ? +((sec.value!.challenged24h / t) * 100).toFixed(1) : 0;
});

const passShare = computed(() => Math.max(0, +(100 - blockShare.value - chalShare.value).toFixed(1)));

const activeRules = computed(() => (sec.value?.rules || []).filter((r) => r.enabled && r.hits24h > 0).length);

/** 套餐是否带 WAF：基础版的两条规则都标着「基础版不含」，那不是「被关掉」而是「没有」 */
const canProtect = computed(() => !!sec.value?.supported && (sec.value?.rules || []).some((r) => !/基础版/.test(r.note || '')));

const orphanCount = computed(() => (sec.value?.deny || []).filter((x) => x.lastSeenMinAgo == null).length);

const topRuleText = computed(() => {
  const rs = (sec.value?.rules || []).filter((r) => r.enabled && r.hits24h > 0).sort((a, b) => b.hits24h - a.hits24h);
  if (!rs.length) return '没有规则命中';
  const total = rs.reduce((s, r) => s + r.hits24h, 0);
  return `${rs[0].name}一条占了 ${Math.round((rs[0].hits24h / total) * 100)}%`;
});

const modeHint = computed(() => {
  if (sec.value && sec.value.supported === false) {
    return `三种模式当前不可用：${sec.value.reason || '该厂商仅支持账号级安全配置'} 接口侧也会返回明确 400，不会写入一条不生效的本地状态。`;
  }
  if (!canProtect.value) return '这个套餐没有 WAF 能力，三种模式都不可用。想加防护只能升级套餐，或在「站点策略」里下发边缘侧的通用策略。';
  const m = sec.value?.wafMode;
  if (m === 'monitor') return '现在只记日志不拦。确认这批命中里确实有攻击，再切到拦截——否则会连带把正常用户挡在外面。';
  if (m === 'off') return '所有请求直接回源。扫描器和撞库会原样打到源站，源站要自己扛。';
  return '命中后返回 403。新规则上线时可先以观察模式运行，确认影响范围后再切换。';
});

const modeLabel = computed(() => {
  if (!canProtect.value) return '—';
  const m = sec.value?.wafMode;
  if (m === 'block') return '拦截';
  if (m === 'monitor') return '观察';
  if (m === 'off') return '关闭';
  return '—';
});

/** 安全标签的小圆点 */
const secAlert = computed(() => {
  const s = sec.value;
  if (!s) return '';
  if (!s.supported) return '';
  if (s.falsePositive) return 'warn';
  if (s.wafMode === 'off' && s.rules.some((r) => !r.enabled)) return 'danger';
  return '';
});

const secBrief = computed(() => {
  const s = sec.value;
  if (!s) {
    return { tone: 'muted', icon: ShieldCheckmarkOutline, title: '没有拿到防护数据', desc: '这个站点的防护配置需要在服务商侧查看。' };
  }
  if (!s.supported) {
    return {
      tone: 'muted',
      icon: ShieldCheckmarkOutline,
      title: '该厂商仅支持账号级安全配置',
      desc: s.reason || '站点级 WAF 三态模式与规则开关没有厂商接口支撑，请在账号级安全配置中管理。',
    };
  }
  if (!s.rules.length || !canProtect.value) {
    return {
      tone: 'muted',
      icon: ShieldCheckmarkOutline,
      title: '这个套餐没有防护能力',
      desc: '基础版不含 WAF 与限速，规则列表里那两条只是占位。站点会挨打的话，只能靠源站侧限流，或在「站点策略」里下发边缘策略。',
    };
  }
  if (s.wafMode === 'off') {
    return {
      tone: 'danger',
      icon: WarningOutline,
      title: '防护已关闭，所有请求直接回源',
      desc: `${s.rules.length} 条规则都在停用状态。扫描器和撞库会原样打到源站，源站要自己扛。`,
    };
  }
  if (s.wafMode === 'monitor') {
    const fp = s.falsePositive;
    return {
      tone: 'warn',
      icon: ShieldCheckmarkOutline,
      title: `观察模式：记下了 ${fmtNum(s.blocked24h)} 次命中，但一次都没拦`,
      desc: fp
        ? `其中 ${fmtNum(fp.hits24h)} 次可能打在正常用户身上。切回拦截前先把这条规则的匹配条件收窄，否则会连带把人挡在外面。`
        : '适用于新规则上线前的试运行。如命中记录中包含真实攻击，建议切换为拦截模式。',
    };
  }
  if (s.falsePositive) {
    return {
      tone: 'warn',
      icon: WarningOutline,
      title: `有 ${fmtNum(s.falsePositive.hits24h)} 次拦截可能打在了正常用户身上`,
      desc: '误伤的代价不是一条日志——是用户看到 403 就走了，而你不会收到任何反馈。',
    };
  }
  return {
    tone: 'ok',
    icon: ShieldCheckmarkOutline,
    title: `24 小时拦了 ${fmtNum(s.blocked24h)} 次，没有误伤信号`,
    desc: orphanCount.value
      ? `拦截量占全部请求的 ${blockShare.value}%。拒绝名单里有 ${orphanCount.value} 条 30 天没出现过的 IP，可以清理。`
      : `拦截量占全部请求的 ${blockShare.value}%，挑战 ${fmtNum(s.challenged24h)} 次，其余正常放行。`,
  };
});

let focusTimer: number | undefined;
function focusRule(id: string) {
  hlRule.value = id;
  const el = document.querySelector(`[data-rule="${id}"]`);
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = window.setTimeout(() => {
    if (hlRule.value === id) hlRule.value = '';
  }, 2600);
}

async function toggleRule(r: { id: string; name: string; enabled: boolean }) {
  if (!isAdmin.value) {
    toast.error('站点安全配置仅管理员可用');
    return;
  }
  if (ruleBusy.value) return;
  const next = !r.enabled;
  ruleBusy.value = r.id;
  try {
    const res: any = await api('POST', '/cdn/sites/security/rule', { id: siteId.value, ruleId: r.id, enabled: next });
    if (res?.code !== 0) throw new Error(res?.msg || '操作失败');
    r.enabled = next;
    toast.ok(next ? `已启用「${r.name}」` : `已暂停「${r.name}」，不再拦截`);
  } catch (e: any) {
    toast.error(e?.message || '操作失败');
  } finally {
    ruleBusy.value = '';
  }
}

async function setWaf(mode: string) {
  if (!isAdmin.value) {
    toast.error('站点安全配置仅管理员可用');
    return;
  }
  if (!sec.value || sec.value.wafMode === mode || wafBusy.value) return;
  wafBusy.value = mode;
  try {
    const res: any = await api('POST', '/cdn/sites/security/mode', { id: siteId.value, mode });
    if (res?.code !== 0) throw new Error(res?.msg || '切换失败');
    sec.value.wafMode = mode as any;
    toast.ok(`已切到${modeLabel.value}模式`);
  } catch (e: any) {
    toast.error(e?.message || '切换失败');
  } finally {
    wafBusy.value = '';
  }
}

function certLabel(d: SiteDomain) {
  if (!d.https) return '未启用';
  if (d.cert === 'valid') return '有效';
  if (d.cert === 'expiring') return '即将到期';
  if (d.cert === 'pending') return '签发中';
  /* 'none' 走这里。写「待配置」像是在等系统自动配，实际是「这个域名没绑证书」 */
  return '未配置';
}

function certCls(d: SiteDomain) {
  if (!d.https) return 'neutral';
  if (d.cert === 'valid') return 'ok';
  if (d.cert === 'expiring') return 'warn';
  if (d.cert === 'pending') return 'info';
  return 'neutral';
}

function domainStatus(status: string): { label: string; cls: string } {
  const s = String(status || '').toLowerCase();
  if (['online', 'active', 'applied'].includes(s)) return { label: '已生效', cls: 'ok' };
  if (['pending', 'configuring', 'verifying'].includes(s)) return { label: '配置中', cls: 'warn' };
  if (['failed', 'error'].includes(s)) return { label: '配置异常', cls: 'danger' };
  if (['offline', 'paused'].includes(s)) return { label: '已暂停', cls: 'neutral' };
  return { label: status || '未知', cls: 'neutral' };
}

function goPurge() {
  tab.value = 'cache';
}

function legacyCopy(text: string): boolean {
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(el);
  return ok;
}

async function copy(text: string, key = 'copy') {
  if (!text || text === '—' || copyingKey.value) return;
  copyingKey.value = key;
  try {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = legacyCopy(text);
    }
    if (!ok) throw new Error('copy failed');
    await new Promise((r) => window.setTimeout(r, 220));
    toast.ok('已复制');
  } catch {
    toast.warn('浏览器未授权剪贴板，请手动复制');
  } finally {
    copyingKey.value = '';
  }
}

async function flipHttps(d: SiteDomain) {
  if (httpsBusy.value) return;
  httpsBusy.value = true;
  try {
    const next = !d.https;
    const res = await api<any>('POST', `/cdn/domains/${d.id}/https`, {
      https_enabled: next,
      force_redirect: d.forceRedirect ?? false,
    });
    if (res?.code !== 0) throw new Error(res?.msg || 'HTTPS 配置更新失败');
    d.https = next;
    toast.ok(next ? '已开启 HTTPS' : '已关闭 HTTPS');
  } catch (e: any) {
    toast.error(e?.message || 'HTTPS 配置更新失败');
  } finally {
    httpsBusy.value = false;
  }
}

async function flipPause() {
  if (!site.value || pauseBusy.value) return;
  if (!Number(site.value.accountId)) {
    toast.error('站点缺少加速账户信息，请先同步站点列表后重试');
    return;
  }
  pauseBusy.value = true;
  try {
    const next = !site.value.paused;
    const res = await api<any>('POST', `/cdn/accounts/${site.value.accountId}/sites/pause`, {
      zoneId: siteZoneId.value,
      paused: next,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '站点状态更新失败');
    site.value.paused = next;
    site.value.status = next ? 'paused' : 'active';
    toast.ok(next ? '站点已暂停' : '站点已恢复');
  } catch (e: any) {
    toast.error(e?.message || '站点状态更新失败');
  } finally {
    pauseBusy.value = false;
  }
}

function openAddDomain() {
  domainForm.value = {
    prefix: '',
    origin: site.value?.origin || '',
    originType: 'ipaddr',
    cert: isAdmin.value ? 'freecert' : 'none',
  };
  addOpen.value = true;
}

function onOriginDomainChange() {
  const d = site.value?.domains.find((x) => x.id === originForm.value.domainId);
  if (d?.origin) originForm.value.origin = d.origin;
}

watch(originOpen, (open) => {
  if (!open || !site.value) return;
  const d = site.value.domains.find((x) => x.id === originForm.value.domainId) || site.value.domains[0];
  if (!d) return;
  originForm.value.domainId = d.id;
  if (d.origin) originForm.value.origin = d.origin;
});

async function submitDomain() {
  if (adding.value || !site.value || !domainForm.value.origin.trim()) return;
  if (!Number(site.value.accountId)) {
    toast.error('站点缺少加速账户信息，请先同步站点列表后重试');
    return;
  }
  adding.value = true;
  const prefix = domainForm.value.prefix.trim().replace(/^\.+|\.+$/g, '');
  const name = prefix ? `${prefix}.${site.value.name}` : site.value.name;
  try {
    const res = await api<any>('POST', '/cdn/domains', {
      aid: site.value.accountId || 0,
      name,
      origin: domainForm.value.origin.trim(),
      origin_type: domainForm.value.originType,
      cert_mode: domainForm.value.cert,
      https_enabled: domainForm.value.cert !== 'none' ? 1 : 0,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '添加失败');
    const newId = Number(res.newId || 0);
    if (newId) {
      site.value.domains.unshift({
        id: String(newId),
        name,
        origin: domainForm.value.origin.trim(),
        originType: domainForm.value.originType,
        cert: domainForm.value.cert === 'none' ? 'none' : 'pending',
        https: domainForm.value.cert !== 'none',
        status: 'online',
        cname: String(res.cname || ''),
        updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      });
      site.value.domainCount = site.value.domains.length;
    }
    if (res.originError || res.dnsError) toast.warn(String(res.msg || '域名已添加，但部分配置需要处理'));
    else toast.ok(String(res.msg || '域名已添加'));
    addOpen.value = false;
    domainForm.value = { prefix: '', origin: '', originType: 'ipaddr', cert: isAdmin.value ? 'freecert' : 'none' };
    await load(true);
  } catch (e: any) {
    toast.error(e?.message || '添加失败，请稍后重试');
  } finally {
    adding.value = false;
  }
}

async function saveOrigin() {
  if (originBusy.value || !site.value) return;
  const d = site.value.domains.find((x) => x.id === originForm.value.domainId) || site.value.domains[0];
  if (!d) {
    toast.warn('当前站点没有可修改的加速域名');
    return;
  }
  if (!originForm.value.origin.trim()) {
    toast.warn('请填写源站地址');
    return;
  }
  originBusy.value = true;
  try {
    const protocol = originForm.value.protocol === 'HTTP' ? 'http' : 'https';
    const port = Number(originForm.value.port) || (protocol === 'http' ? 80 : 443);
    const res = await api<any>('POST', `/cdn/domains/${d.id}/origin`, {
      origin: originForm.value.origin.trim(),
      origin_type: d.originType || 'ipaddr',
      origin_host: d.name,
      origin_protocol: protocol,
      http_port: protocol === 'http' ? port : 80,
      https_port: protocol === 'https' ? port : 443,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '回源配置更新失败');
    await load(true);
    originOpen.value = false;
    toast.ok('回源配置已更新');
  } catch (e: any) {
    toast.error(e?.message || '回源配置更新失败');
  } finally {
    originBusy.value = false;
  }
}

function openCacheEditor(domainName?: string) {
  if (!site.value?.domains.length) {
    toast.warn('当前站点没有可配置的加速域名');
    return;
  }
  const d = (domainName && site.value.domains.find((x) => x.name === domainName)) || site.value.domains[0];
  cacheForm.value = {
    domainId: d.id,
    text: site.value.cacheRules
      .filter((r) => r.domain === d.name)
      .map((r) => `${r.path} ${r.ttl}`)
      .join('\n'),
  };
  cacheOpen.value = true;
}

function onCacheDomainChange() {
  if (!site.value) return;
  const d = site.value.domains.find((x) => x.id === cacheForm.value.domainId);
  if (!d) return;
  cacheForm.value.text = site.value.cacheRules
    .filter((r) => r.domain === d.name)
    .map((r) => `${r.path} ${r.ttl}`)
    .join('\n');
}

async function saveCacheRules() {
  if (cacheBusy.value || !site.value || !cacheForm.value.domainId) return;
  const rules = cacheForm.value.text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/\s+/);
      return { path: parts[0], ttl: Number(parts[1]) };
    });
  if (rules.some((r) => !r.path || !Number.isFinite(r.ttl))) {
    toast.warn('每行格式应为：路径 + 空格 + TTL 秒数');
    return;
  }
  cacheBusy.value = true;
  try {
    const res = await api<any>('POST', `/cdn/domains/${cacheForm.value.domainId}/cache`, { rules });
    if (res?.code !== 0) throw new Error(res?.msg || '缓存规则更新失败');
    await load(true);
    cacheOpen.value = false;
    toast.ok('缓存规则已更新');
  } catch (e: any) {
    toast.error(e?.message || '缓存规则更新失败');
  } finally {
    cacheBusy.value = false;
  }
}

async function submitPurge() {
  if (purging.value || !site.value) return;
  purging.value = true;
  try {
    // 厂商只接受 url/dir 两种类型；“全站”用各加速域名根目录的目录刷新表达。
    const urls =
      purge.value.type === 'all'
        ? (site.value.domains || []).map((d) => `https://${d.name}/`)
        : purge.value.text.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!urls.length) throw new Error('请填写需要刷新的地址');
    const res = await api<any>('POST', '/cdn/purge', {
      type: purge.value.type === 'url' ? 'url' : 'dir',
      urls,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '提交失败');
    const label = purge.value.type === 'all' ? '全站缓存' : `${urls.length} 个${purge.value.type === 'dir' ? '目录' : ' URL'}`;
    purgeLogs.value.unshift({ text: `刷新 ${label}`, time: new Date().toLocaleString('zh-CN', { hour12: false }), status: '已提交' });
    toast.ok(`已提交刷新 ${label}，预计 1–3 分钟生效`);
    purge.value.text = '';
  } catch (e: any) {
    toast.error(e?.message || '提交失败，请稍后重试');
  } finally {
    purging.value = false;
  }
}

async function removeSite() {
  if (removing.value || !site.value) return;
  if (!site.value.domains.length) {
    toast.warn('当前站点没有可移除的本地加速域名');
    removeOpen.value = false;
    return;
  }
  removing.value = true;
  try {
    // 同站点域名并行移除（并发 4），数量多时不再一条条串行等待
    const list = [...site.value.domains];
    let cursor = 0;
    let failed: Error | null = null;
    const worker = async () => {
      while (cursor < list.length && !failed) {
        const d = list[cursor++];
        const res = await api<any>('DELETE', `/cdn/domains/${d.id}?delete_cloud=0`);
        if (res?.code !== 0) failed = new Error(res?.msg || `移除 ${d.name} 失败`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, list.length) }, () => worker()));
    if (failed) throw failed;
    removeOpen.value = false;
    toast.ok('已从本系统移除');
    router.push('/v2/sites');
  } catch (e: any) {
    toast.error(e?.message || '移除失败，请稍后重试');
    await load(true);
  } finally {
    removing.value = false;
  }
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const data = await fetchSite(siteId.value, force);
    if (data) {
      site.value = data;
      loadedOnce.value = true;
      loadError.value = false;
      originForm.value = {
        domainId: data.domains[0]?.id || '',
        origin: data.origin,
        protocol: data.protocol,
        port: data.port,
      };
      purgeLogs.value = (data.events || [])
        .filter((e) => e.type === 'purge')
        .map((e) => ({ text: e.text, time: e.time, status: '已完成' }));
      const q = String(route.query.tab || '');
      if (q === 'domains' || q === 'cache' || q === 'origin' || q === 'security' || q === 'settings' || (q === 'rules' && canRules.value)) tab.value = q;
    } else if (loadedOnce.value) {
      site.value = null;
      toast.error('站点已不存在或已从服务商侧移除');
    } else {
      site.value = null;
      loadError.value = false;
    }
  } catch (e: any) {
    if (!loadedOnce.value) {
      site.value = null;
      loadError.value = true;
    } else {
      toast.error('刷新失败，当前显示的是上一次的站点数据');
    }
    void e;
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

onMounted(() => load());
onBeforeUnmount(() => {
  if (focusTimer) clearTimeout(focusTimer);
});
</script>

<style scoped>
.domain-input {
  display: flex;
  align-items: center;
  height: 38px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface-2);
  overflow: hidden;
}
.domain-input input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  outline: 0;
  color: var(--text);
  font-size: 13px;
  padding: 0 12px;
}
.domain-input .suffix {
  flex: 0 0 auto;
  padding: 0 12px;
  height: 100%;
  display: flex;
  align-items: center;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-3);
  border-left: 1px solid var(--line);
  background: color-mix(in srgb, var(--text) 4%, transparent);
  max-width: 55%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 六个标签在手机上放不下：横向滚动，右侧留一点渐隐提示还能滑 */
.view[data-view='site-workspace'] .tabs {
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.view[data-view='site-workspace'] .tabs::-webkit-scrollbar {
  display: none;
}
@media (max-width: 760px) {
  .view[data-view='site-workspace'] .tabs {
    mask-image: linear-gradient(90deg, #000 calc(100% - 26px), transparent);
  }
}

/* ---------------- 回源与安全（两个 tab 共用一套外壳） ---------------- */

.tab-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.tab-dot.warn {
  background: var(--warn);
}
.tab-dot.danger {
  background: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 18%, transparent);
}

.og-brief {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 13px 15px;
  margin-bottom: 14px;
  border-radius: var(--r-md);
  border: 1px solid var(--line-2);
  background: var(--surface-2);
}
.og-brief > svg {
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.og-brief-t {
  min-width: 0;
}
.og-brief-t b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text);
}
.og-brief-t span {
  display: block;
  margin-top: 3px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.og-brief.ok {
  border-color: color-mix(in srgb, var(--ok) 24%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, transparent);
}
.og-brief.ok > svg {
  color: var(--ok);
}
.og-brief.warn {
  border-color: color-mix(in srgb, var(--warn) 28%, transparent);
  background: color-mix(in srgb, var(--warn) 5%, transparent);
}
.og-brief.warn > svg {
  color: var(--warn);
}
.og-brief.danger {
  border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.og-brief.danger > svg {
  color: var(--danger);
}
.og-brief.muted > svg {
  color: var(--text-4);
}

.og-node {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 0;
  border-bottom: 1px solid var(--line);
}
.og-node:last-child {
  border-bottom: 0;
}
.og-node.down {
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 6%, transparent), transparent 62%);
}
.og-role {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 600;
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.og-node.is-primary .og-role {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.og-node-m {
  flex: 1;
  min-width: 0;
}
.og-node-m code {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text);
  letter-spacing: -0.01em;
  word-break: break-all;
}
.og-node-m p {
  margin: 3px 0 0;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.og-node.down .og-node-m p {
  color: color-mix(in srgb, var(--danger) 78%, var(--text-3));
}
.og-node-r {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 9px;
}
.og-node-r b {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
}
.og-node-r b small {
  font-size: 9px;
  margin-left: 1px;
  color: var(--text-4);
}

.og-flow {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.og-flow-i {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.og-flow-i span {
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.og-flow-i code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  padding: 3px 7px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text-2);
  word-break: break-all;
}
.og-arrow {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  stroke: var(--warn);
  fill: none;
  stroke-width: 2;
}
.og-reason {
  margin: 10px 0 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-2);
}

.og-err {
  display: grid;
  grid-template-columns: 46px minmax(0, 1fr) 92px;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}
.og-err:last-child {
  border-bottom: 0;
}
.og-code {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 5px;
  text-align: center;
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 10%, transparent);
}
.og-err-m {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}
.og-err-m b {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  flex: 0 0 auto;
}
.og-err-m span {
  font-size: 10.5px;
  color: var(--text-4);
  min-width: 0;
}
.og-err-bar {
  margin: 0;
}

.og-bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 84px;
}
.og-bars i {
  flex: 1;
  min-width: 2px;
  border-radius: 2px 2px 0 0;
  background: color-mix(in srgb, var(--violet) 55%, transparent);
}
.og-bars i:hover {
  background: var(--violet);
}
.og-bars-x {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}

.og-gauge-v {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-bottom: 7px;
}
.og-gauge-v b {
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.og-gauge-v b small {
  font-size: 11px;
  color: var(--text-3);
  margin-left: 1px;
}
.og-gauge-v span {
  font-size: 10.5px;
  color: var(--text-4);
}
.og-gauge-n {
  margin: 11px 0 6px;
  font-size: 10.5px;
  line-height: 1.65;
  color: var(--text-3);
}
.og-gauge-n b {
  font-family: var(--font-mono);
  font-weight: 500;
  color: var(--text-2);
}

/* 安全 */
.so-fp .card-head h3 {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--warn);
}
.so-fp .card-head h3 svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.so-fp-sample {
  margin: 0;
}
.so-fp-sample code {
  display: block;
  font-family: var(--font-mono);
  font-size: 10.5px;
  line-height: 1.7;
  padding: 9px 11px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text-2);
  word-break: break-all;
}
.so-fp-advice {
  margin: 10px 0 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--text-2);
}
.so-fp-act {
  display: flex;
  gap: 8px;
  margin-top: 11px;
  flex-wrap: wrap;
}

.so-rule {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 88px 58px 34px;
  align-items: center;
  gap: 12px;
  padding: 11px 0;
  border-bottom: 1px solid var(--line);
  transition: background var(--dur-1) ease;
}
.so-rule:last-child {
  border-bottom: 0;
}
.so-rule.hl {
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  box-shadow: inset 2px 0 0 var(--warn);
  border-radius: 6px;
  padding-left: 9px;
  margin-left: -9px;
}
.so-rule.off {
  opacity: 0.5;
}
.so-rule-m {
  min-width: 0;
}
.so-rule-m b {
  font-size: 12px;
  font-weight: 500;
  color: var(--text);
}
.so-rule-kind {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.04em;
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 6%, transparent);
  vertical-align: 1px;
}
.so-rule-m em {
  display: block;
  margin-top: 3px;
  font-style: normal;
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-4);
}
.so-rule-hits {
  text-align: right;
}
.so-rule-hits b {
  display: block;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
}
.so-rule-hits span {
  display: block;
  font-size: 9px;
  color: var(--text-4);
  margin-top: 1px;
}
.so-rule .switch {
  justify-self: end;
}

.so-ip-group {
  margin-bottom: 14px;
}
.so-ip-group:last-of-type {
  margin-bottom: 0;
}
.so-ip-group h5 {
  margin: 0 0 6px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-3);
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.so-ip-group h5 em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
}
.so-ip {
  display: grid;
  grid-template-columns: 132px minmax(0, 1fr) 108px;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px dashed var(--line);
}
.so-ip:last-child {
  border-bottom: 0;
}
.so-ip code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-2);
}
.so-ip span {
  font-size: 10.5px;
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.so-ip em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  text-align: right;
}
.so-ip.orphan code {
  color: var(--text-4);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-4) 45%, transparent);
}
.so-ip.orphan em {
  color: var(--warn);
}
.so-none {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.so-orphan-note {
  margin: 12px 0 0;
  font-size: 10px;
  line-height: 1.65;
  color: var(--text-3);
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.so-modes {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.so-modes button {
  text-align: left;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  cursor: pointer;
  transition: all var(--dur-1) ease;
}
.so-modes button:hover:not(:disabled) {
  border-color: var(--line-3);
}
.so-modes button.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}
.so-modes button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.so-modes b {
  display: block;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
}
.so-modes button.on b {
  color: var(--text);
}
.so-modes span {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: var(--text-4);
}

.so-mix-bar {
  display: flex;
  height: 9px;
  border-radius: 5px;
  overflow: hidden;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  margin-bottom: 9px;
}
.so-mix-bar i.block {
  background: var(--danger);
}
.so-mix-bar i.chal {
  background: var(--warn);
}
.so-mix.monitor .so-mix-bar i.block {
  background: color-mix(in srgb, var(--warn) 55%, transparent);
}
.so-mix-lg {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 4px;
}
.so-mix-lg span {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  color: var(--text-3);
}
.so-mix-lg i {
  width: 6px;
  height: 6px;
  border-radius: 2px;
  flex: 0 0 auto;
}
.so-mix-lg i.block {
  background: var(--danger);
}
.so-mix-lg i.chal {
  background: var(--warn);
}
.so-mix-lg i.pass {
  background: color-mix(in srgb, var(--text) 22%, transparent);
}

.site-empty.sm {
  padding: 20px 12px;
  font-size: 11.5px;
}
.site-empty.sm svg {
  width: 20px;
  height: 20px;
}

/* 1024 左右容器还有 700px，四格比 2×2 更省纵向空间 */
@media (min-width: 761px) and (max-width: 1180px) {
  .view[data-view='site-workspace'] .site-metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 1100px) {
  .og-node-r b {
    font-size: 12px;
  }
  .so-rule {
    grid-template-columns: minmax(0, 1fr) 76px 52px 32px;
    gap: 9px;
  }
}

@media (max-width: 760px) {
  .og-brief {
    padding: 11px 12px;
  }
  .og-brief-t b {
    font-size: 12px;
  }
  .og-node {
    flex-wrap: wrap;
    row-gap: 6px;
  }
  .og-node-m {
    flex: 1 1 calc(100% - 34px);
  }
  .og-node-r {
    margin-left: 31px;
  }
  .og-err {
    grid-template-columns: 40px minmax(0, 1fr);
    row-gap: 6px;
  }
  .og-err-bar {
    grid-column: 1 / -1;
  }
  .so-rule {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 4px;
  }
  .so-rule-hits {
    grid-column: 1;
    grid-row: 2;
    display: flex;
    align-items: baseline;
    gap: 5px;
    text-align: left;
  }
  .so-rule-hits b {
    font-size: 11px;
  }
  .so-rule-hits span {
    margin: 0;
  }
  .so-rule .chip {
    grid-column: 2;
    grid-row: 2;
    justify-self: end;
  }
  .so-rule .switch {
    grid-row: 1;
    grid-column: 2;
  }
  .so-rules-head {
    flex-wrap: wrap;
    row-gap: 3px;
  }
  .so-rules-head h3 {
    white-space: nowrap;
  }
  .so-rules-head .sub {
    flex: 1 1 100%;
    order: 3;
  }
  .so-rules-head .right {
    margin-left: auto;
  }
  .so-ip {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 2px;
  }
  .so-ip span {
    grid-column: 1 / -1;
  }
  .so-ip em {
    grid-row: 1;
    grid-column: 2;
    text-align: right;
  }
}

/* ---------------- 首屏镜像骨架（阶段 7） ---------------- */
.ws-loaderr {
  margin-top: 40px;
}
.tab-mirror {
  pointer-events: none;
}
.ws-m-ava {
  width: 54px;
  height: 54px;
  border-radius: 16px;
  flex: 0 0 auto;
}
.ws-m-title {
  display: inline-block;
  width: 210px;
  height: 26px;
  border-radius: 7px;
}
.ws-m-chip {
  display: inline-block;
  width: 56px;
  height: 22px;
  border-radius: 99px;
}
.ws-m-meta {
  display: inline-block;
  width: 78px;
  height: 20px;
  border-radius: 99px;
}
.ws-m-btn {
  display: inline-block;
  width: 96px;
  height: 34px;
  border-radius: 10px;
}
.ws-m-btn-p {
  width: 102px;
}
.ws-m-hs-ic {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex: 0 0 auto;
}
.ws-m-hs-l {
  display: inline-block;
  width: 48px;
  height: 8px;
  border-radius: 4px;
}
.ws-m-hs-v {
  display: inline-block;
  width: 82px;
  height: 11px;
  border-radius: 5px;
  margin-top: 4px;
}
.ws-m-tab {
  display: inline-block;
  width: 42px;
  height: 13px;
  border-radius: 5px;
}
.ws-m-h3 {
  display: inline-block;
  width: 72px;
  height: 14px;
  border-radius: 5px;
  vertical-align: middle;
}
.ws-m-sub {
  display: inline-block;
  width: 84px;
  height: 9px;
  border-radius: 4px;
  vertical-align: middle;
}
.ws-m-seg {
  display: inline-block;
  width: 116px;
  height: 26px;
  border-radius: 8px;
}
.ws-m-big {
  display: inline-block;
  width: 128px;
  height: 31px;
  border-radius: 8px;
}
.ws-m-unit {
  display: inline-block;
  width: 56px;
  height: 13px;
  border-radius: 5px;
}
.ws-m-chart {
  display: block;
  width: 100%;
  height: 168px;
  border-radius: 10px;
}
.site-metric .ws-m-ml {
  display: inline-block;
  width: 62px;
  height: 9px;
  border-radius: 4px;
}
.site-metric .ws-m-mb {
  display: block;
  width: 78px;
  height: 22px;
  border-radius: 6px;
  margin-top: 7px;
}
.site-metric .ws-m-ms {
  display: block;
  width: 90px;
  height: 8px;
  border-radius: 4px;
  margin-top: 6px;
}
.ws-m-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
}
.ws-m-dn {
  display: inline-block;
  flex: 1;
  height: 10px;
  border-radius: 4px;
}
.ws-m-dc {
  display: inline-block;
  width: 42px;
  height: 18px;
  border-radius: 99px;
  flex: 0 0 auto;
}
.ev .ws-m-dot {
  margin-top: 4px;
}
.ws-m-ev1 {
  display: block;
  width: 80%;
  height: 10px;
  border-radius: 4px;
}
.ws-m-ev2 {
  display: block;
  width: 44%;
  height: 8px;
  border-radius: 4px;
  margin-top: 5px;
}
.ws-m-h4 {
  display: inline-block;
  width: 72px;
  height: 11px;
  border-radius: 4px;
  vertical-align: middle;
}
.ws-m-cert {
  display: inline-block;
  width: 48px;
  height: 28px;
  border-radius: 6px;
}
.ws-m-cert-c {
  display: inline-block;
  width: 54px;
  height: 10px;
  border-radius: 4px;
}
.ws-m-meter {
  display: block;
  width: 100%;
  height: 5px;
  border-radius: 99px;
  margin: 0 0 12px;
}
.ws-m-k {
  display: inline-block;
  width: 40px;
  height: 9px;
  border-radius: 4px;
  vertical-align: middle;
}
.ws-m-vv {
  display: inline-block;
  width: 64px;
  height: 10px;
  border-radius: 4px;
  vertical-align: middle;
}
.ws-m-block {
  display: block;
  width: 100%;
  height: 32px;
  border-radius: 9px;
  margin-top: 10px;
}
</style>
