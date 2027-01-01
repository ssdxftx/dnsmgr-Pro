<template>
  <section class="view is-active" data-view="cdn-domains">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />资产 / 加速域名</div>
        <h1>加速域名</h1>
        <p>所有 CDN 服务商的加速域名都在这里：接入、启停、源站、缓存、HTTPS 与访问控制，不必再逐个登录服务商控制台。</p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" @click="reload(1)"><RefreshOutline />刷新列表</AButton>
        <AButton v-if="isAdmin && accounts.length" :loading="false" @click="openSync"><CloudDownloadOutline />从云端同步</AButton>
        <AButton variant="primary" :disabled="!accounts.length" @click="openCreate()"><AddOutline />接入加速域名</AButton>
      </div>
    </div>

    <div v-if="hasFilter" class="cd-filter-note">当前已筛选，以下统计为筛选范围内的结果。</div>
    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><GlobeOutline />加速域名总数</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cd-m-kpi" /><template v-else>{{ total }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cd-m-kpi-d" /><template v-else>跨 {{ accountCount }} 个 CDN 账户</template></div>
      </div>
      <div class="kpi">
        <div class="l"><CheckmarkCircleOutline />已启用</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cd-m-kpi" /><template v-else>{{ enabledCount }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cd-m-kpi-d" /><template v-else>{{ total ? Math.round((enabledCount / total) * 100) : 0 }}% 正在对外服务</template></div>
      </div>
      <div class="kpi">
        <div class="l"><PauseCircleOutline />已停用</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cd-m-kpi" /><template v-else>{{ stoppedCount }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cd-m-kpi-d" /><template v-else>停用后节点直接拒绝请求</template></div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': certPending > 0 }">
        <div class="l"><ShieldCheckmarkOutline />证书待配置</div>
        <div class="v tnum"><span v-if="firstLoading" class="sk-b cd-m-kpi" /><template v-else>{{ certPending }}</template></div>
        <div class="d"><span v-if="firstLoading" class="sk-b cd-m-kpi-d" /><template v-else>未开启 HTTPS 且未托管证书</template></div>
      </div>
    </div>

    <div class="toolbar">
      <div class="input grow">
        <SearchOutline />
        <input v-model="kw" placeholder="搜索加速域名或 CNAME…" @keyup.enter="reload(1)" />
      </div>
      <button v-if="kw" class="btn btn-sm btn-ghost" @click="clearKw">清除关键字</button>
      <label class="cd-select">
        <select v-model="routeFilter" @change="reload(1)">
          <option value="">全部服务商</option>
          <option v-for="r in routeOptions" :key="r.route" :value="r.route">{{ r.name }}</option>
        </select>
        <ChevronDownOutline />
      </label>
      <div class="seg seg-sm">
        <button :class="{ on: statusFilter === '' }" @click="setStatus('')">全部</button>
        <button :class="{ on: statusFilter === 'online' }" @click="setStatus('online')">已启用</button>
        <button :class="{ on: statusFilter === 'offline' }" @click="setStatus('offline')">已停用</button>
      </div>
      <span class="cd-count dim">共 {{ total }} 个加速域名{{ hasFilter ? '（当前筛选）' : '' }}</span>
    </div>

    <div v-if="loadError && !rows.length" class="card empty-state">
      <WarningOutline />
      <div>加速域名列表加载失败</div>
      <span>{{ loadError }}</span>
      <AButton size="sm" variant="primary" :loading="loading" @click="reload(1)">重新加载</AButton>
    </div>

    <div v-else-if="firstLoading" class="card tablecard">
      <table class="dtable" aria-busy="true" aria-label="正在加载加速域名列表">
        <thead>
          <tr>
            <th>加速域名</th>
            <th class="hide-m">服务商</th>
            <th class="hide-s">源站</th>
            <th>状态</th>
            <th>HTTPS</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="n in 8" :key="n">
            <td><span class="sk-b cd-m-name" /></td>
            <td class="hide-m"><span class="sk-b cd-m-tag" /></td>
            <td class="hide-s"><span class="sk-b cd-m-tag" /></td>
            <td><span class="sk-b cd-m-chip" /></td>
            <td><span class="sk-b cd-m-chip" /></td>
            <td class="c-actions"><span class="sk-b cd-m-act" /></td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-else-if="rows.length">
      <div class="card tablecard">
        <table class="dtable">
          <thead>
            <tr>
              <th>加速域名</th>
              <th class="hide-m">服务商</th>
              <th class="hide-s">源站</th>
              <th>状态</th>
              <th>HTTPS</th>
              <th class="hide-m">接入时间</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id">
              <td class="c-main" data-l="加速域名">
                <div class="main-cell">
                  <span class="ava" :style="{ background: providerMeta(r.route).color }">{{ providerMeta(r.route).initial }}</span>
                  <div class="cell-name">
                    <div class="n">{{ r.name }}</div>
                    <div class="s mono">{{ r.cname || 'CNAME 待分配' }}</div>
                  </div>
                </div>
              </td>
              <td data-l="服务商"><span class="chip neutral">{{ r.routename || providerMeta(r.route).name }}</span></td>
              <td class="hide-s mono" data-l="源站">{{ r.origin || '—' }}</td>
              <td data-l="状态">
                <span class="chip" :class="r.status === 'offline' ? 'warn' : 'ok'">
                  <i class="g" />{{ r.status === 'offline' ? '已停用' : '已启用' }}
                </span>
              </td>
              <td data-l="HTTPS">
                <span class="chip" :class="r.https_enabled ? 'ok' : r.cert_mode === 'none' ? 'warn' : 'neutral'">
                  {{ r.https_enabled ? (r.force_redirect ? 'HTTPS · 强制跳转' : 'HTTPS') : r.cert_mode === 'none' ? '待配置' : '未开启' }}
                </span>
              </td>
              <td class="hide-m mono dim" data-l="接入时间">{{ fmtDate(r.addtime) }}</td>
              <td class="c-actions">
                <div class="row-actions">
                  <button v-if="canWrite(r)" class="linkbtn" :disabled="setting" @click="openSetting(r)">配置</button>
                  <button v-if="canWrite(r)" class="linkbtn" :disabled="!!togglingId || setting" @click="toggleStatus(r)">{{ r.status === 'offline' ? '启用' : '停用' }}</button>
                  <button v-if="canWrite(r)" class="linkbtn danger" @click="askDelete(r)">删除</button>
                  <span v-else class="chip neutral">只读授权</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="cd-foot">
        <span>第 {{ page }} / {{ pageCount }} 页</span>
        <div class="cd-pager">
          <button class="btn btn-sm" :disabled="page <= 1 || loading" @click="reload(page - 1)">上一页</button>
          <button class="btn btn-sm" :disabled="page >= pageCount || loading" @click="reload(page + 1)">下一页</button>
        </div>
      </div>
    </template>

    <div v-else class="card empty-state">
      <GlobeOutline />
      <div>{{ hasFilter ? '没有匹配的加速域名' : '还没有接入加速域名' }}</div>
      <span>{{ hasFilter ? '换一个服务商、状态或关键字再试' : '接入加速域名后，源站、缓存与 HTTPS 可在这里统一配置' }}</span>
      <AButton v-if="hasFilter" size="sm" @click="clearFilter">清空筛选条件</AButton>
      <AButton v-else-if="accounts.length" size="sm" variant="primary" @click="openCreate()">接入第一个加速域名</AButton>
    </div>

    <!-- 配置弹窗 -->
    <AppModal
      v-if="setting"
      :title="`配置 · ${setInfo?.name || ''}`"
      :subtitle="setInfo?.cname ? `CNAME：${setInfo.cname}` : '云端尚未返回 CNAME，保存后可刷新列表重试'"
      :icon="SettingsOutline"
      size="xl"
      :busy="saving"
      @close="setting = false"
    >
      <div v-if="setLoading" class="cd-setload"><span class="sk-b cd-m-line" /><span class="sk-b cd-m-line" /><span class="sk-b cd-m-line" /></div>
      <template v-else>
        <div class="seg cd-tabs">
          <button :class="{ on: tab === 'origin' }" :disabled="saving" @click="setTab('origin')">回源与缓存</button>
          <button :class="{ on: tab === 'https' }" :disabled="saving" @click="setTab('https')">HTTPS</button>
          <button :class="{ on: tab === 'access' }" :disabled="saving" @click="setTab('access')">访问控制</button>
          <button :class="{ on: tab === 'advanced' }" :disabled="saving" @click="setTab('advanced')">高级配置</button>
        </div>

        <div v-if="tab === 'origin'" class="cd-pane">
          <div class="field-2">
            <div class="field">
              <label>源站地址<span class="req">*</span></label>
              <div class="control"><input v-model="origin.origin" placeholder="1.2.3.4 或 origin.example.com，多个用分号分隔" /></div>
            </div>
            <div class="field">
              <label>源站类型</label>
              <div class="seg" style="width: 100%">
                <button style="flex: 1" :class="{ on: origin.origin_type === 'ipaddr' }" @click="origin.origin_type = 'ipaddr'">IP</button>
                <button style="flex: 1" :class="{ on: origin.origin_type === 'domain' }" @click="origin.origin_type = 'domain'">域名</button>
              </div>
            </div>
          </div>
          <div class="field-2">
            <div class="field">
              <label>回源 HOST</label>
              <div class="control"><input v-model="origin.origin_host" placeholder="留空则使用加速域名" /></div>
            </div>
            <div class="field">
              <label>回源协议</label>
              <div class="seg" style="width: 100%">
                <button style="flex: 1" :class="{ on: origin.origin_protocol === 'follow' }" @click="origin.origin_protocol = 'follow'">跟随</button>
                <button style="flex: 1" :class="{ on: origin.origin_protocol === 'http' }" @click="origin.origin_protocol = 'http'">HTTP</button>
                <button style="flex: 1" :class="{ on: origin.origin_protocol === 'https' }" @click="origin.origin_protocol = 'https'">HTTPS</button>
              </div>
            </div>
          </div>
          <div class="cd-ports">
            <div class="cd-port-fields">
              <div class="field">
                <label>HTTP 端口</label>
                <div class="control"><input v-model.number="origin.http_port" type="number" min="1" max="65535" /></div>
              </div>
              <div class="field">
                <label>HTTPS 端口</label>
                <div class="control"><input v-model.number="origin.https_port" type="number" min="1" max="65535" /></div>
              </div>
            </div>
            <AButton class="cd-port-save" variant="primary" :loading="savingOrigin" :disabled="saving" @click="saveOrigin">保存回源配置</AButton>
          </div>

          <div class="cd-sub">
            <div class="cd-sub-head">
              <b>缓存规则</b>
              <span>路径支持 <code>*.jpg</code>、<code>/static/</code>、<code>/index.html</code> 或 <code>*</code>；TTL 为 0 表示不缓存。</span>
            </div>
            <div v-for="(rule, idx) in cacheRules" :key="idx" class="cd-rule">
              <div class="control"><input v-model="rule.path" placeholder="路径或通配符" /></div>
              <div class="control cd-ttl"><input v-model.number="rule.ttl" type="number" min="0" placeholder="TTL（秒）" /></div>
              <AButton size="sm" :disabled="saving" @click="cacheRules.splice(idx, 1)">移除</AButton>
            </div>
            <div class="cd-rule-actions">
              <AButton size="sm" :disabled="saving" @click="cacheRules.push({ path: '', ttl: 3600 })"><AddOutline />添加规则</AButton>
              <AButton size="sm" variant="primary" :loading="savingCache" :disabled="saving" @click="saveCache">保存缓存规则</AButton>
            </div>
          </div>
        </div>

        <div v-if="tab === 'https'" class="cd-pane">
          <div class="cd-switchrow">
            <div>
              <b>开启 HTTPS</b>
              <span>{{ httpsCap ? '切换该域名在云端的 HTTPS 开关；证书需先在证书模块部署到对应服务商。' : '当前服务商不支持在此开关 HTTPS，请到控制台配置。' }}</span>
            </div>
            <button class="cd-switch" :class="{ on: httpsForm.https_enabled }" :disabled="!httpsCap || saving" :aria-pressed="httpsForm.https_enabled" @click="httpsForm.https_enabled = !httpsForm.https_enabled"><i /></button>
          </div>
          <div class="cd-switchrow">
            <div>
              <b>强制跳转 HTTPS</b>
              <span>HTTP 请求以 301 跳转到 HTTPS；需先开启 HTTPS。</span>
            </div>
            <button class="cd-switch" :class="{ on: httpsForm.force_redirect }" :disabled="!httpsCap || !httpsForm.https_enabled || saving" :aria-pressed="httpsForm.force_redirect" @click="httpsForm.force_redirect = !httpsForm.force_redirect"><i /></button>
          </div>
          <div class="cd-actions">
            <AButton variant="primary" :loading="savingHttps" :disabled="!httpsCap || saving" @click="saveHttps">保存 HTTPS 配置</AButton>
            <span class="hint">部分服务商要求云端已绑定证书才能开启，否则会明确报错。</span>
          </div>
        </div>

        <div v-if="tab === 'access'" class="cd-pane">
          <div v-if="!capsOf(setInfo?.route).accessRead" class="cd-warn">
            当前服务商暂不支持读取云端访问控制配置，可继续保存新值；如需查看现有配置，请到服务商控制台确认。
          </div>
          <div class="field">
            <label>Referer 防盗链</label>
            <div class="seg" style="width: 100%">
              <button style="flex: 1" :class="{ on: access.referer_mode === 'off' }" @click="access.referer_mode = 'off'">关闭</button>
              <button style="flex: 1" :class="{ on: access.referer_mode === 'whitelist' }" @click="access.referer_mode = 'whitelist'">白名单</button>
              <button style="flex: 1" :class="{ on: access.referer_mode === 'blacklist' }" @click="access.referer_mode = 'blacklist'">黑名单</button>
            </div>
            <div v-if="access.referer_mode !== 'off'" class="control cd-textarea" style="margin-top: 8px">
              <textarea v-model="access.referer_text" rows="3" aria-label="Referer 名单" placeholder="每行一个域名，或用逗号分隔，例如 example.com" />
            </div>
          </div>
          <div class="field">
            <label>IP 黑白名单</label>
            <div class="seg" style="width: 100%">
              <button style="flex: 1" :class="{ on: access.ip_mode === 'off' }" @click="access.ip_mode = 'off'">关闭</button>
              <button style="flex: 1" :class="{ on: access.ip_mode === 'whitelist' }" @click="access.ip_mode = 'whitelist'">白名单</button>
              <button style="flex: 1" :class="{ on: access.ip_mode === 'blacklist' }" @click="access.ip_mode = 'blacklist'">黑名单</button>
            </div>
            <div v-if="access.ip_mode !== 'off'" class="control cd-textarea" style="margin-top: 8px">
              <textarea v-model="access.ip_text" rows="3" aria-label="IP 名单" placeholder="每行一个 IP 或 CIDR，例如 1.2.3.4 或 10.0.0.0/8" />
            </div>
          </div>
          <div class="field">
            <label>User-Agent 访问控制</label>
            <div class="seg" style="width: 100%">
              <button style="flex: 1" :class="{ on: access.ua_mode === 'off' }" @click="access.ua_mode = 'off'">关闭</button>
              <template v-if="uaModeCap">
                <button style="flex: 1" :class="{ on: access.ua_mode === 'whitelist' }" @click="access.ua_mode = 'whitelist'">白名单</button>
                <button style="flex: 1" :class="{ on: access.ua_mode === 'blacklist' }" @click="access.ua_mode = 'blacklist'">黑名单</button>
              </template>
              <button v-else style="flex: 1" :class="{ on: access.ua_mode === 'blacklist' }" @click="access.ua_mode = 'blacklist'">开启拦截</button>
            </div>
            <div v-if="access.ua_mode !== 'off'" class="control cd-textarea" style="margin-top: 8px">
              <textarea v-model="access.ua_text" rows="3" aria-label="User-Agent 名单" placeholder="每行一个 User-Agent 关键字，或用分号分隔" />
            </div>
            <div v-if="!uaModeCap" class="hint">当前服务商只区分「启用 / 关闭」，保存时会按黑名单方式下发。</div>
          </div>
          <div class="cd-actions">
            <AButton variant="primary" :loading="savingAccess" :disabled="!capsOf(setInfo?.route).accessWrite || saving || accessLoadFailed" @click="saveAccess">保存访问控制</AButton>
            <span v-if="accessLoadFailed" class="hint">读取云端配置失败，为避免覆盖已有设置已禁用保存</span>
          </div>
        </div>

        <div v-if="tab === 'advanced'" class="cd-pane">
          <div v-if="!advSupported" class="cd-warn">
            当前服务商暂不支持统一高级配置，请在服务商控制台调整 TLS、压缩、回源跟随等参数。
          </div>
          <div v-else-if="advLoadFailed" class="cd-warn">
            读取云端高级配置失败，为避免把云端已有设置覆盖为默认值，已禁用保存。
            <template v-if="advLoadError">（{{ advLoadError }}）</template>
            <button class="linkbtn" type="button" :disabled="setLoading" @click="retryLoadAdvanced">重新读取</button>
          </div>
          <template v-else>
            <div v-if="advHas('https') || advHas('forceHttps') || advHas('http2') || advHas('http3') || advHas('hsts') || advHas('tlsMinVersion')" class="cd-sub">
              <div class="cd-sub-head">
                <b>传输协议与证书</b>
                <span>控制 HTTP 与 HTTPS 的切换、HTTP/2、HTTP/3、HSTS 以及 TLS 最低版本。</span>
              </div>
              <div v-if="advHas('https')" class="cd-switchrow">
                <div><b>开启 HTTPS</b><span>关闭后该域名的 HTTPS 请求将无法正常访问。</span></div>
                <button class="cd-switch" :class="{ on: adv.https }" :disabled="saving" :aria-pressed="adv.https" @click="adv.https = !adv.https"><i /></button>
              </div>
              <div v-if="advHas('forceHttps')" class="cd-switchrow">
                <div><b>强制跳转 HTTPS</b><span>HTTP 请求自动跳转到 HTTPS 地址。</span></div>
                <button class="cd-switch" :class="{ on: adv.forceHttps }" :disabled="saving" :aria-pressed="adv.forceHttps" @click="adv.forceHttps = !adv.forceHttps"><i /></button>
              </div>
              <div v-if="advHas('http2')" class="cd-switchrow">
                <div><b>启用 HTTP/2</b><span>复用连接并压缩头部，减少请求延迟。</span></div>
                <button class="cd-switch" :class="{ on: adv.http2 }" :disabled="saving" :aria-pressed="adv.http2" @click="adv.http2 = !adv.http2"><i /></button>
              </div>
              <div v-if="advHas('http3')" class="cd-switchrow">
                <div><b>启用 HTTP/3</b><span>基于 QUIC 协议，弱网环境下连接建立更快。</span></div>
                <button class="cd-switch" :class="{ on: adv.http3 }" :disabled="saving" :aria-pressed="adv.http3" @click="adv.http3 = !adv.http3"><i /></button>
              </div>
              <div v-if="advHas('hsts')" class="cd-switchrow">
                <div><b>启用 HSTS</b><span>指示浏览器在指定时间内只使用 HTTPS 访问该域名。</span></div>
                <button class="cd-switch" :class="{ on: adv.hsts }" :disabled="saving" :aria-pressed="adv.hsts" @click="adv.hsts = !adv.hsts"><i /></button>
              </div>
              <div v-if="advHas('hsts') && adv.hsts" class="field">
                <label>HSTS 有效期（秒）</label>
                <div class="control"><input v-model.number="adv.hstsMaxAge" type="number" min="0" step="3600" placeholder="31536000" /></div>
              </div>
              <div v-if="advHas('tlsMinVersion')" class="field">
                <label>TLS 最低版本</label>
                <div class="control"><input v-model="adv.tlsMinVersion" placeholder="例如 TLSv1.2，留空则使用服务商默认值" /></div>
              </div>
            </div>

            <div v-if="advHas('compression') || advHas('ignoreQuery') || advHas('followRedirect') || advHas('originTimeout') || advHas('originSni')" class="cd-sub">
              <div class="cd-sub-head">
                <b>内容优化与回源</b>
                <span>压缩响应内容、忽略 URL 查询参数、跟随源站重定向，以及回源超时与回源 SNI。</span>
              </div>
              <div v-if="advHas('compression')" class="cd-switchrow">
                <div><b>智能压缩</b><span>对文本类资源启用 Gzip 压缩，降低传输体积。</span></div>
                <button class="cd-switch" :class="{ on: adv.compression }" :disabled="saving" :aria-pressed="adv.compression" @click="adv.compression = !adv.compression"><i /></button>
              </div>
              <div v-if="advHas('ignoreQuery')" class="cd-switchrow">
                <div><b>忽略查询参数</b><span>缓存键忽略 URL 问号后的参数，提高缓存命中率。</span></div>
                <button class="cd-switch" :class="{ on: adv.ignoreQuery }" :disabled="saving" :aria-pressed="adv.ignoreQuery" @click="adv.ignoreQuery = !adv.ignoreQuery"><i /></button>
              </div>
              <div v-if="advHas('followRedirect')" class="cd-switchrow">
                <div><b>回源跟随重定向</b><span>源站返回 301 或 302 时，由节点继续请求跳转后的地址。</span></div>
                <button class="cd-switch" :class="{ on: adv.followRedirect }" :disabled="saving" :aria-pressed="adv.followRedirect" @click="adv.followRedirect = !adv.followRedirect"><i /></button>
              </div>
              <div v-if="advHas('originTimeout')" class="field">
                <label>回源超时（秒）</label>
                <div class="control"><input v-model.number="adv.originTimeout" type="number" min="1" max="300" placeholder="30" /></div>
              </div>
              <div v-if="advHas('originSni')" class="field">
                <label>回源 SNI 域名</label>
                <div class="control"><input v-model="adv.originSni" placeholder="留空则关闭回源 SNI" /></div>
              </div>
            </div>

            <div v-if="advHas('ipRateLimit') || advHas('areaBan') || advHas('urlAuth')" class="cd-sub">
              <div class="cd-sub-head">
                <b>访问限制与鉴权</b>
                <span>限制单个 IP 的访问频率、按地区封禁请求，或开启时间戳防盗链。</span>
              </div>
              <div v-if="advHas('ipRateLimit')" class="field">
                <label>单 IP 访问限频（每秒请求数，0 表示关闭）</label>
                <div class="control"><input v-model.number="adv.ipRateLimit" type="number" min="0" max="100000" placeholder="0" /></div>
              </div>
              <div v-if="advHas('areaBan')" class="field">
                <label>区域封禁（多个地区代码用逗号分隔，留空表示关闭）</label>
                <div class="control"><input v-model="adv.areaBanText" placeholder="例如 CN、US，留空表示不限制" /></div>
              </div>
              <div v-if="advHas('urlAuth')" class="field">
                <label>URL 鉴权密钥（留空表示关闭）</label>
                <div class="seg" style="width: 100%; margin-bottom: 8px">
                  <button style="flex: 1" :class="{ on: adv.urlAuthType === 'A' }" @click="adv.urlAuthType = 'A'">A 型</button>
                  <button style="flex: 1" :class="{ on: adv.urlAuthType === 'B' }" @click="adv.urlAuthType = 'B'">B 型</button>
                  <button style="flex: 1" :class="{ on: adv.urlAuthType === 'C' }" @click="adv.urlAuthType = 'C'">C 型</button>
                </div>
                <div class="control"><input v-model="adv.urlAuthKey" placeholder="共享密钥" /></div>
              </div>
              <div v-if="advHas('urlAuth') && adv.urlAuthKey" class="field">
                <label>URL 鉴权有效期（秒）</label>
                <div class="control"><input v-model.number="adv.urlAuthTtl" type="number" min="0" max="86400" placeholder="1800" /></div>
              </div>
            </div>

            <div class="cd-actions">
              <AButton variant="primary" :loading="savingAdv" :disabled="saving || advLoadFailed" @click="saveAdvanced">保存高级配置</AButton>
              <span class="hint">只会提交本次修改且服务商支持的配置项，未改动项保持云端原值。</span>
            </div>
          </template>
        </div>
      </template>
    </AppModal>

    <!-- 接入加速域名 -->
    <AppModal
      v-if="createOpen"
      title="接入加速域名"
      subtitle="填写加速域名与源站，系统会在对应 CDN 服务商创建并分配 CNAME。"
      :icon="CloudOutline"
      size="lg"
      :busy="creating"
      @close="createOpen = false"
    >
      <div class="field">
        <label>CDN 账户<span class="req">*</span></label>
        <div class="provider-pick">
          <button v-for="a in accounts" :key="a.id" class="pick" :class="{ on: createForm.aid === a.id }" @click="createForm.aid = Number(a.id)">
            <span class="lg" :style="{ background: providerMeta(a.type).color }">{{ providerMeta(a.type).initial }}</span>
            {{ a.name }}
          </button>
        </div>
        <div v-if="!accounts.length" class="hint" style="color: var(--warn)">还没有可用的 CDN 账户，请先到「服务商」添加。</div>
      </div>
      <div class="field">
        <label>加速域名<span class="req">*</span></label>
        <div class="control"><input v-model="createForm.name" placeholder="cdn.example.com" @input="matchDnsDomain" /></div>
      </div>
      <div class="field">
        <label>源站地址<span class="req">*</span></label>
        <div class="control"><input v-model="createForm.origin" placeholder="1.2.3.4 或 origin.example.com，多个用分号分隔" /></div>
      </div>
      <div class="field-2">
        <div class="field">
          <label>源站类型</label>
          <div class="seg" style="width: 100%">
            <button style="flex: 1" :class="{ on: createForm.origin_type === 'ipaddr' }" @click="createForm.origin_type = 'ipaddr'">IP</button>
            <button style="flex: 1" :class="{ on: createForm.origin_type === 'domain' }" @click="createForm.origin_type = 'domain'">域名</button>
          </div>
        </div>
        <div class="field">
          <label>加速区域</label>
          <div class="seg" style="width: 100%">
            <button style="flex: 1" :class="{ on: createForm.service_area === 'mainland_china' }" @click="createForm.service_area = 'mainland_china'">中国内地</button>
            <button style="flex: 1" :class="{ on: createForm.service_area === 'overseas' }" @click="createForm.service_area = 'overseas'">海外</button>
            <button style="flex: 1" :class="{ on: createForm.service_area === 'global' }" @click="createForm.service_area = 'global'">全球</button>
          </div>
        </div>
      </div>
      <div v-if="createForm.did" class="hint">已匹配到 DNS 域名，接入后会自动添加 CNAME 解析记录。</div>
      <div v-else class="hint">未匹配到可写的 DNS 域名，接入后请手动将域名 CNAME 指向返回的地址。</div>
      <template #foot>
        <span class="left">接入操作会调用服务商接口，可能耗时数秒</span>
        <AButton :disabled="creating" @click="createOpen = false">取消</AButton>
        <AButton variant="primary" :loading="creating" :disabled="creating || !createForm.aid || !createForm.name.trim() || !createForm.origin.trim()" @click="submitCreate">
          开始接入
        </AButton>
      </template>
    </AppModal>

    <!-- 从云端同步 -->
    <AppModal
      v-if="syncOpen"
      title="从云端同步域名"
      subtitle="把服务商控制台里已有的加速域名拉回本地，已存在的域名会更新源站与 CNAME。"
      :icon="CloudDownloadOutline"
      size="md"
      :busy="syncing"
      @close="syncOpen = false"
    >
      <div class="field">
        <label>CDN 账户<span class="req">*</span></label>
        <div class="provider-pick">
          <button v-for="a in syncAccounts" :key="a.id" class="pick" :class="{ on: syncAid === Number(a.id) }" @click="syncAid = Number(a.id)">
            <span class="lg" :style="{ background: providerMeta(a.type).color }">{{ providerMeta(a.type).initial }}</span>
            {{ a.name }}
          </button>
        </div>
        <div v-if="!syncAccounts.length" class="hint" style="color: var(--warn)">没有支持域名列表同步的 CDN 账户。</div>
        <div v-else class="hint">同步会按账户读取云端域名清单，耗时取决于域名数量。</div>
      </div>
      <template #foot>
        <span class="left">同步不会删除本地已有域名</span>
        <AButton :disabled="syncing" @click="syncOpen = false">取消</AButton>
        <AButton variant="primary" :loading="syncing" :disabled="syncing || !syncAid" @click="submitSync">开始同步</AButton>
      </template>
    </AppModal>

    <ConfirmDialog
      v-if="deleting"
      title="删除加速域名"
      :message="deleteMessage"
      confirm-text="删除"
      danger
      :busy="deleteBusy"
      @close="closeDelete"
      @confirm="confirmDelete"
    >
      <label class="cd-cloudcheck">
        <input v-model="deleteCloud" type="checkbox" :disabled="deleteBusy" />
        <span>同时删除云端加速域名与配置（不可恢复）</span>
      </label>
    </ConfirmDialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import {
  AddOutline,
  CheckmarkCircleOutline,
  ChevronDownOutline,
  CloudDownloadOutline,
  CloudOutline,
  GlobeOutline,
  PauseCircleOutline,
  RefreshOutline,
  SearchOutline,
  SettingsOutline,
  ShieldCheckmarkOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import TopProgress from '../components/TopProgress.vue';
import { api, getUser } from '../../api';
import { fmtDate, providerMeta } from '../lib';
import { toast } from '../toast';

const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref('');
const firstLoading = computed(() => loading.value && !loadedOnce.value);

const rows = ref<any[]>([]);
const total = ref(0);
const summary = ref<any>(null);
const page = ref(1);
const size = 20;
const kw = ref('');
const routeFilter = ref('');
const statusFilter = ref('');

const isAdmin = computed(() => Number(getUser()?.level || 0) >= 2);
const accounts = ref<any[]>([]);
const caps = ref<Record<string, Record<string, boolean>>>({});

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / size)));
const hasFilter = computed(() => !!(kw.value.trim() || routeFilter.value || statusFilter.value));
const accountCount = computed(() => {
  const n = Number(summary.value?.accounts ?? 0);
  return n || new Set(rows.value.map((r) => r.aid)).size;
});
const enabledCount = computed(() => {
  if (summary.value && summary.value.enabled !== undefined) return Number(summary.value.enabled);
  return rows.value.filter((r) => r.status !== 'offline').length;
});
const stoppedCount = computed(() => {
  if (summary.value && summary.value.stopped !== undefined) return Number(summary.value.stopped);
  return rows.value.filter((r) => r.status === 'offline').length;
});
const certPending = computed(() => Number(summary.value?.certPending ?? 0));

const routeOptions = computed(() => {
  const m = new Map<string, string>();
  for (const r of rows.value) m.set(String(r.route || ''), String(r.routename || providerMeta(r.route).name));
  for (const a of accounts.value) if (a.type) m.set(String(a.type), String(a.typename || providerMeta(a.type).name));
  return [...m.entries()].filter(([route]) => route).map(([route, name]) => ({ route, name }));
});

// 服务商能力清单来自 /cdn/providers；静态预览或旧账户可能没有对应条目，按「支持通用基础能力」兜底
const DEFAULT_CAPS: Record<string, boolean> = {
  create: true,
  list: true,
  origin: true,
  cacheRules: true,
  https: true,
  access: true,
  accessRead: true,
  accessWrite: true,
  advancedConfig: true,
  purge: true,
  preheat: true,
  stats: true,
  cert: true,
  taskQuery: true,
  logs: true,
  domainLogs: true,
};
function capsOf(route?: string) {
  const hit = caps.value[String(route || '')];
  if (hit) return { ...DEFAULT_CAPS, ...hit };
  // 能力清单已成功加载但该服务商不在清单里（旧账户 / 已下线厂商）：按「不支持」处理，
  // 避免把入口全亮出来、点进去才提示「该厂商暂不支持…」；清单本身没拿到时才退回宽松兜底
  return capsLoaded.value ? NO_CAPS : DEFAULT_CAPS;
}
const NO_CAPS: Record<string, boolean> = Object.fromEntries(Object.keys(DEFAULT_CAPS).map((k) => [k, false]));
const capsLoaded = ref(false);
const advFieldMap = ref<Record<string, string[]>>({});
function advFieldsOf(route?: string): string[] | null {
  const hit = advFieldMap.value[String(route || '')];
  return Array.isArray(hit) && hit.length ? hit : null;
}
function advHas(key: string) {
  if (!capsOf(setInfo.value?.route).advancedConfig) return false;
  const fields = advFieldsOf(setInfo.value?.route);
  return !fields || fields.includes(key);
}
function canWrite(r: any) {
  return ['admin', 'owner', 'write'].includes(String(r.access || ''));
}

async function loadRoles() {
  try {
    const [acc, prov] = await Promise.all([
      api<any>('GET', '/cdn/accounts', undefined, { force: true }).catch(() => ({ code: -1, data: [] })),
      api<any>('GET', '/cdn/providers').catch(() => ({ code: -1, data: {} })),
    ]);
    if (acc?.code === 0) accounts.value = Array.isArray(acc.data) ? acc.data : [];
    if (prov?.code === 0 && prov.data && typeof prov.data === 'object') {
      caps.value = Object.fromEntries(
        Object.entries(prov.data).map(([k, v]: [string, any]) => [k, v?.capabilities || {}]),
      );
      advFieldMap.value = Object.fromEntries(
        Object.entries(prov.data).map(([k, v]: [string, any]) => [k, Array.isArray(v?.advancedFields) ? v.advancedFields : []]),
      );
      capsLoaded.value = true;
    }
  } catch {
    /* 能力清单加载失败只影响提示，不影响列表 */
  }
}

let loadSeq = 0;
async function load(target = page.value) {
  const my = ++loadSeq;
  loading.value = true;
  try {
    const res = await api<any>(
      'GET',
      '/cdn/domains',
      {
        page: target,
        size,
        kw: kw.value.trim() || undefined,
        route: routeFilter.value || undefined,
        status: statusFilter.value || undefined,
      },
      { force: true },
    );
    if (my !== loadSeq) return;
    if (res?.code !== 0) throw new Error(res?.msg || '加载失败');
    const list = Array.isArray(res.data) ? res.data : [];
    const nextTotal = Number(res.total ?? list.length);
    const maxPage = Math.max(1, Math.ceil(nextTotal / size));
    // 删除 / 停用 / 筛选变化后页码可能越界，自动落到最后一页，避免停在空页误以为没有数据
    if (target > maxPage) {
      loading.value = false;
      return load(maxPage);
    }
    rows.value = list;
    total.value = nextTotal;
    summary.value = res.summary || null;
    page.value = target;
    loadedOnce.value = true;
    loadError.value = '';
  } catch (e: any) {
    if (my !== loadSeq) return;
    if (!loadedOnce.value) {
      rows.value = [];
      loadError.value = e?.message || '请检查网络或服务状态后重试';
    } else {
      toast.error('刷新失败，当前显示的是上一次的列表');
    }
  } finally {
    if (my === loadSeq) loading.value = false;
  }
}

function reload(target = 1) {
  return load(Math.min(Math.max(1, target), pageCount.value || 1));
}
function setStatus(v: string) {
  statusFilter.value = v;
  void reload(1);
}
function clearKw() {
  kw.value = '';
  void reload(1);
}
function clearFilter() {
  kw.value = '';
  routeFilter.value = '';
  statusFilter.value = '';
  void reload(1);
}

// ---- 启停 / 删除 ----
const togglingId = ref(0);
async function toggleStatus(r: any) {
  if (togglingId.value) return;
  togglingId.value = Number(r.id);
  try {
    const next = r.status === 'offline' ? 'online' : 'offline';
    const res = await api<any>('POST', `/cdn/domains/${r.id}/status`, { status: next });
    if (res?.code !== 0) throw new Error(res?.msg || '操作失败');
    toast.ok(res.msg || (next === 'offline' ? '加速域名已停用' : '加速域名已启用'));
    await load(page.value);
  } catch (e: any) {
    toast.error(e?.message || '状态更新失败');
  } finally {
    togglingId.value = 0;
  }
}

const deleting = ref<any | null>(null);
const deleteBusy = ref(false);
const deleteCloud = ref(false);
const deleteMessage = computed(() =>
  deleteCloud.value
    ? `确认删除加速域名 ${deleting.value?.name || ''}？云端加速配置会一并删除，DNS 解析记录需要自行处理。`
    : `确认删除加速域名 ${deleting.value?.name || ''}？仅删除本地记录，云端加速域名与配置会保留。`,
);
function askDelete(r: any) {
  deleteCloud.value = false;
  deleting.value = r;
}
function closeDelete() {
  if (deleteBusy.value) return;
  deleting.value = null;
}
async function confirmDelete() {
  if (!deleting.value || deleteBusy.value) return;
  deleteBusy.value = true;
  try {
    const res = await api<any>('DELETE', `/cdn/domains/${deleting.value.id}${deleteCloud.value ? '?delete_cloud=1' : ''}`);
    if (res?.code !== 0) throw new Error(res?.msg || '删除失败');
    toast.ok(res.msg || (deleteCloud.value ? '已删除加速域名（含云端）' : '已删除本地记录（云端加速域名保留）'));
    deleting.value = null;
    const remain = Math.max(0, total.value - 1);
    const target = Math.min(page.value, Math.max(1, Math.ceil(remain / size)));
    await load(target);
  } catch (e: any) {
    toast.error(e?.message || '删除失败');
  } finally {
    deleteBusy.value = false;
  }
}

// ---- 配置弹窗 ----
const setting = ref(false);
const setLoading = ref(false);
const setInfo = ref<any>(null);
const tab = ref<'origin' | 'https' | 'access' | 'advanced'>('origin');
const savingOrigin = ref(false);
const savingCache = ref(false);
const savingHttps = ref(false);
const savingAccess = ref(false);
const savingAdv = ref(false);
// 任一保存请求进行中即视为提交中：弹窗禁止关闭 / 切换页签 / 并发提交
const saving = computed(
  () => savingOrigin.value || savingCache.value || savingHttps.value || savingAccess.value || savingAdv.value,
);
const accessLoadFailed = ref(false);
const advLoadFailed = ref(false);
const advLoadError = ref('');
const advSnap = ref<Record<string, any>>({});
const httpsCap = computed(() => !!capsOf(setInfo.value?.route).https);
const advSupported = computed(() => !!capsOf(setInfo.value?.route).advancedConfig);
const uaModeCap = computed(() => setInfo.value?.route === 'aliyun_cdn');
function setTab(next: typeof tab.value) {
  if (saving.value) return;
  tab.value = next;
}
const adv = reactive({
  https: false,
  forceHttps: false,
  http2: false,
  http3: false,
  hsts: false,
  hstsMaxAge: 31536000,
  tlsMinVersion: '',
  compression: false,
  ignoreQuery: false,
  followRedirect: false,
  originTimeout: 30,
  originSni: '',
  ipRateLimit: 0,
  areaBanText: '',
  urlAuthType: 'A',
  urlAuthKey: '',
  urlAuthTtl: 1800,
});

const origin = reactive({
  origin: '',
  origin_type: 'ipaddr',
  origin_host: '',
  origin_protocol: 'follow',
  http_port: 80,
  https_port: 443,
});
const cacheRules = ref<Array<{ path: string; ttl: number }>>([]);
const httpsForm = reactive({ https_enabled: false, force_redirect: false });
const access = reactive({
  referer_mode: 'off',
  referer_text: '',
  ip_mode: 'off',
  ip_text: '',
  ua_mode: 'off',
  ua_text: '',
});

function splitList(v: string, mode: 'comma' | 'semi' = 'comma') {
  const re = mode === 'semi' ? /[;\n]+/ : /[\n,]+/;
  return String(v || '')
    .split(re)
    .map((x) => x.trim())
    .filter(Boolean);
}

async function openSetting(r: any) {
  setting.value = true;
  setLoading.value = true;
  tab.value = 'origin';
  setInfo.value = r;
  try {
    const res = await api<any>('GET', `/cdn/domains/${r.id}`, undefined, { force: true });
    if (res?.code !== 0) throw new Error(res?.msg || '加载失败');
    const info = res.data?.info || r;
    setInfo.value = info;
    Object.assign(origin, {
      origin: info.origin || '',
      origin_type: info.origin_type === 'domain' ? 'domain' : 'ipaddr',
      origin_host: info.origin_host || '',
      origin_protocol: ['http', 'https', 'follow'].includes(info.origin_protocol) ? info.origin_protocol : 'follow',
      http_port: Number(info.http_port) || 80,
      https_port: Number(info.https_port) || 443,
    });
    cacheRules.value = (res.data?.cacheRules || []).map((x: any) => ({ path: String(x.path || ''), ttl: Number(x.ttl || 0) }));
    httpsForm.https_enabled = !!info.https_enabled;
    httpsForm.force_redirect = !!info.force_redirect;
    await loadAccess(info);
    await loadAdvanced(info);
  } catch (e: any) {
    toast.error(e?.message || '读取配置失败');
    setting.value = false;
  } finally {
    setLoading.value = false;
  }
}

async function loadAccess(info: any) {
  accessLoadFailed.value = false;
  if (!info) return;
  const def = { referer_mode: 'off', referer_list: [], ip_mode: 'off', ip_list: [], ua_mode: '', ua_list: [] };
  let cfg: any = def;
  if (capsOf(info?.route).accessRead) {
    const res = await api<any>('GET', `/cdn/domains/${info.id}/access`, undefined, { force: true }).catch(() => ({ code: -1 }));
    if (res?.code === 0 && res.data) cfg = { ...def, ...res.data };
    else {
      // 读取失败时禁止保存，避免把云端已有访问控制覆盖为默认关闭
      accessLoadFailed.value = true;
      if (res?.msg) toast.warn(res.msg);
    }
  }
  const uaList = Array.isArray(cfg.ua_list) ? cfg.ua_list : [];
  // 未返回 ua_mode 的厂商只区分有 / 无名单，统一按黑名单回填，避免把已有名单显示成「关闭」
  let uaMode = ['off', 'whitelist', 'blacklist'].includes(cfg.ua_mode) ? cfg.ua_mode : uaList.length ? 'blacklist' : 'off';
  if (uaMode === 'whitelist' && !uaModeCap.value) uaMode = 'blacklist';
  Object.assign(access, {
    referer_mode: ['off', 'whitelist', 'blacklist'].includes(cfg.referer_mode) ? cfg.referer_mode : 'off',
    referer_text: (cfg.referer_list || []).join('\n'),
    ip_mode: ['off', 'whitelist', 'blacklist'].includes(cfg.ip_mode) ? cfg.ip_mode : 'off',
    ip_text: (cfg.ip_list || []).join('\n'),
    ua_mode: uaMode,
    ua_text: uaList.join('\n'),
  });
}

function resetAdvanced() {
  Object.assign(adv, {
    https: false,
    forceHttps: false,
    http2: false,
    http3: false,
    hsts: false,
    hstsMaxAge: 31536000,
    tlsMinVersion: '',
    compression: false,
    ignoreQuery: false,
    followRedirect: false,
    originTimeout: 30,
    originSni: '',
    ipRateLimit: 0,
    areaBanText: '',
    urlAuthType: 'A',
    urlAuthKey: '',
    urlAuthTtl: 1800,
  });
}

function snapshotAdv(): Record<string, any> {
  return {
    https: adv.https,
    forceHttps: adv.forceHttps,
    http2: adv.http2,
    http3: adv.http3,
    hsts: adv.hsts,
    hstsMaxAge: Number(adv.hstsMaxAge) || 0,
    tlsMinVersion: adv.tlsMinVersion.trim(),
    compression: adv.compression,
    ignoreQuery: adv.ignoreQuery,
    followRedirect: adv.followRedirect,
    originTimeout: Number(adv.originTimeout) || 30,
    originSni: adv.originSni.trim(),
    ipRateLimit: Number(adv.ipRateLimit) || 0,
    areaBanText: splitList(adv.areaBanText).join(','),
    urlAuthType: adv.urlAuthType,
    urlAuthKey: adv.urlAuthKey.trim(),
    urlAuthTtl: Number(adv.urlAuthTtl) || 1800,
  };
}

async function loadAdvanced(info: any) {
  resetAdvanced();
  advLoadFailed.value = false;
  advLoadError.value = '';
  advSnap.value = {};
  if (!capsOf(info?.route).advancedConfig) return;
  const res = await api<any>('GET', `/cdn/domains/${info.id}/advanced`, undefined, { force: true }).catch(() => ({ code: -1 }));
  if (res?.code !== 0 || !res.data) {
    advLoadFailed.value = true;
    advLoadError.value = res?.msg && res.code !== -1 ? String(res.msg) : '';
    return;
  }
  const d = res.data || {};
  Object.assign(adv, {
    https: d.https === true,
    forceHttps: d.forceHttps === true,
    http2: d.http2 === true,
    http3: d.http3 === true,
    hsts: d.hsts === true,
    hstsMaxAge: d.hstsMaxAge !== undefined ? Number(d.hstsMaxAge) : 31536000,
    tlsMinVersion: d.tlsMinVersion || '',
    compression: d.compression === true,
    ignoreQuery: d.ignoreQuery === true,
    followRedirect: d.followRedirect === true,
    originTimeout: d.originTimeout !== undefined ? Number(d.originTimeout) : 30,
    originSni: d.originSni || '',
    ipRateLimit: d.ipRateLimit !== undefined ? Number(d.ipRateLimit) : 0,
    areaBanText: Array.isArray(d.areaBan) ? d.areaBan.join(', ') : '',
    urlAuthType: d.urlAuth?.type ? String(d.urlAuth.type).toUpperCase() : 'A',
    urlAuthKey: d.urlAuth?.key || '',
    urlAuthTtl: d.urlAuth?.ttl !== undefined ? Number(d.urlAuth.ttl) : 1800,
  });
  advSnap.value = snapshotAdv();
}

async function retryLoadAdvanced() {
  if (!setInfo.value) return;
  setLoading.value = true;
  try {
    await loadAdvanced(setInfo.value);
  } finally {
    setLoading.value = false;
  }
}

async function saveAdvanced() {
  if (!setInfo.value || savingAdv.value) return;
  if (!advSupported.value) return toast.warn('当前服务商暂不支持统一高级配置');
  if (advLoadFailed.value) return toast.warn('云端高级配置尚未读取成功，请重新读取后再保存');
  const cur = snapshotAdv();
  const snap = advSnap.value || {};
  const changed = (key: string) => cur[key] !== snap[key];
  const patch: Record<string, any> = {};
  if (advHas('https') && changed('https')) patch.https = cur.https;
  if (advHas('forceHttps') && changed('forceHttps')) patch.forceHttps = cur.forceHttps;
  if (advHas('http2') && changed('http2')) patch.http2 = cur.http2;
  if (advHas('http3') && changed('http3')) patch.http3 = cur.http3;
  if (advHas('hsts') && (changed('hsts') || (cur.hsts && changed('hstsMaxAge')))) {
    patch.hsts = cur.hsts;
    if (cur.hsts) patch.hstsMaxAge = Math.max(0, cur.hstsMaxAge);
  }
  if (advHas('tlsMinVersion') && changed('tlsMinVersion')) patch.tlsMinVersion = cur.tlsMinVersion;
  if (advHas('compression') && changed('compression')) patch.compression = cur.compression;
  if (advHas('ignoreQuery') && changed('ignoreQuery')) patch.ignoreQuery = cur.ignoreQuery;
  if (advHas('followRedirect') && changed('followRedirect')) patch.followRedirect = cur.followRedirect;
  if (advHas('originTimeout') && changed('originTimeout')) patch.originTimeout = Math.max(1, cur.originTimeout);
  if (advHas('originSni') && changed('originSni')) patch.originSni = cur.originSni;
  if (advHas('ipRateLimit') && changed('ipRateLimit')) patch.ipRateLimit = Math.max(0, cur.ipRateLimit);
  if (advHas('areaBan') && changed('areaBanText')) patch.areaBan = splitList(adv.areaBanText);
  if (advHas('urlAuth') && (changed('urlAuthKey') || changed('urlAuthType') || changed('urlAuthTtl'))) {
    patch.urlAuth = cur.urlAuthKey
      ? { type: cur.urlAuthType, key: cur.urlAuthKey, ttl: Math.max(0, cur.urlAuthTtl) }
      : null;
  }
  if (!Object.keys(patch).length) return toast.warn('高级配置没有改动');
  savingAdv.value = true;
  try {
    const res = await api<any>('POST', `/cdn/domains/${setInfo.value.id}/advanced`, patch);
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    toast.ok(res.msg || '高级配置已保存');
    // 以刚提交成功的值为新基准，否则再次保存会漏提交或误报「没有改动」
    advSnap.value = snapshotAdv();
    await load(page.value);
  } catch (e: any) {
    toast.error(e?.message || '高级配置保存失败');
  } finally {
    savingAdv.value = false;
  }
}

async function saveOrigin() {
  if (!setInfo.value || savingOrigin.value) return;
  if (!origin.origin.trim()) return toast.warn('请填写源站地址');
  savingOrigin.value = true;
  try {
    const res = await api<any>('POST', `/cdn/domains/${setInfo.value.id}/origin`, {
      origin: origin.origin.trim(),
      origin_type: origin.origin_type,
      origin_host: origin.origin_host.trim(),
      origin_protocol: origin.origin_protocol,
      http_port: Number(origin.http_port) || 80,
      https_port: Number(origin.https_port) || 443,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    toast.ok(res.msg || '回源配置已保存');
    if (setInfo.value) {
      Object.assign(setInfo.value, {
        origin: origin.origin.trim(),
        origin_type: origin.origin_type,
        origin_host: origin.origin_host.trim(),
        origin_protocol: origin.origin_protocol,
        http_port: Number(origin.http_port) || 80,
        https_port: Number(origin.https_port) || 443,
      });
    }
    await load(page.value);
  } catch (e: any) {
    toast.error(e?.message || '回源配置保存失败');
  } finally {
    savingOrigin.value = false;
  }
}

async function saveCache() {
  if (!setInfo.value || savingCache.value) return;
  const rules = cacheRules.value.filter((r) => r.path.trim()).map((r) => ({ path: r.path.trim(), ttl: Number(r.ttl) || 0 }));
  savingCache.value = true;
  try {
    const res = await api<any>('POST', `/cdn/domains/${setInfo.value.id}/cache`, { rules });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    toast.ok(res.msg || '缓存规则已保存');
  } catch (e: any) {
    toast.error(e?.message || '缓存规则保存失败');
  } finally {
    savingCache.value = false;
  }
}

async function saveHttps() {
  if (!setInfo.value || savingHttps.value) return;
  savingHttps.value = true;
  try {
    const res = await api<any>('POST', `/cdn/domains/${setInfo.value.id}/https`, {
      https_enabled: httpsForm.https_enabled,
      force_redirect: httpsForm.force_redirect,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    toast.ok(res.msg || 'HTTPS 配置已保存');
    if (setInfo.value) {
      Object.assign(setInfo.value, {
        https_enabled: httpsForm.https_enabled,
        force_redirect: httpsForm.force_redirect,
      });
    }
    await load(page.value);
  } catch (e: any) {
    toast.error(e?.message || 'HTTPS 配置保存失败');
  } finally {
    savingHttps.value = false;
  }
}

async function saveAccess() {
  if (!setInfo.value || savingAccess.value) return;
  savingAccess.value = true;
  try {
    const payload = {
      referer_mode: access.referer_mode,
      referer_list: access.referer_mode === 'off' ? [] : splitList(access.referer_text),
      ip_mode: access.ip_mode,
      ip_list: access.ip_mode === 'off' ? [] : splitList(access.ip_text),
      ua_mode: access.ua_mode === 'off' ? undefined : access.ua_mode,
      ua_list: access.ua_mode === 'off' ? [] : splitList(access.ua_text, 'semi'),
    };
    const res = await api<any>('POST', `/cdn/domains/${setInfo.value.id}/access`, payload);
    if (res?.code !== 0) throw new Error(res?.msg || '保存失败');
    toast.ok(res.msg || '访问控制已保存');
    // 云端会对名单做规范化（逗号拼接、去空格、UA 只回传名单等），保存后回读一次，
    // 避免本地状态与云端漂移（其它配置保存后同样会重新拉取）
    if (setInfo.value) await loadAccess(setInfo.value);
  } catch (e: any) {
    toast.error(e?.message || '访问控制保存失败');
  } finally {
    savingAccess.value = false;
  }
}

// ---- 接入 ----
const createOpen = ref(false);
const creating = ref(false);
const createForm = reactive({
  aid: 0,
  name: '',
  origin: '',
  origin_type: 'ipaddr',
  service_area: 'mainland_china',
  did: 0,
});
let dnsCache: Array<{ id: number; name: string }> | null = null;
let matchSeq = 0;

async function matchDnsDomain() {
  const seq = ++matchSeq;
  const name = createForm.name.trim().toLowerCase();
  createForm.did = 0;
  if (!name) return;
  if (!dnsCache) {
    const res = await api<any>('GET', '/domains', { basic: 1 }, { cache: true }).catch(() => ({ code: -1, data: [] }));
    dnsCache = res?.code === 0 && Array.isArray(res.data) ? res.data.map((d: any) => ({ id: Number(d.id), name: String(d.name || '') })) : [];
  }
  let best: { id: number; name: string } | null = null;
  for (const d of dnsCache || []) {
    const dn = d.name.toLowerCase();
    if (!dn) continue;
    if (name === dn || name.endsWith('.' + dn)) {
      if (!best || dn.length > best.name.length) best = d;
    }
  }
  if (seq !== matchSeq) return;
  createForm.did = best?.id || 0;
}

function openCreate() {
  if (!accounts.value.length) return toast.warn('还没有可用的 CDN 账户，请先到「服务商」添加');
  Object.assign(createForm, {
    aid: Number(accounts.value[0]?.id || 0),
    name: '',
    origin: '',
    origin_type: 'ipaddr',
    service_area: 'mainland_china',
    did: 0,
  });
  createOpen.value = true;
}

async function submitCreate() {
  if (creating.value) return;
  const name = createForm.name.trim();
  const originText = createForm.origin.trim();
  if (!createForm.aid || !name || !originText) return;
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(name)) return toast.warn('加速域名格式不正确，请填写完整域名');
  creating.value = true;
  try {
    const res = await api<any>('POST', '/cdn/domains', {
      aid: createForm.aid,
      name,
      origin: originText,
      origin_type: createForm.origin_type,
      service_area: createForm.service_area,
      did: createForm.did || undefined,
    });
    if (res?.code !== 0) throw new Error(res?.msg || '接入失败');
    toast.ok('加速域名已接入');
    createOpen.value = false;
    await load(1);
  } catch (e: any) {
    toast.error(e?.message || '接入失败，请稍后重试');
  } finally {
    creating.value = false;
  }
}

// ---- 同步 ----
const syncOpen = ref(false);
const syncing = ref(false);
const syncAid = ref(0);
const syncAccounts = computed(() => accounts.value.filter((a) => capsOf(String(a.type)).list));

function openSync() {
  syncAid.value = Number(syncAccounts.value[0]?.id || 0);
  syncOpen.value = true;
}

async function submitSync() {
  if (!syncAid.value || syncing.value) return;
  syncing.value = true;
  try {
    const res = await api<any>('POST', '/cdn/sync', { aid: syncAid.value });
    if (res?.code !== 0) throw new Error(res?.msg || '同步失败');
    toast.ok(`同步完成：新增 ${Number(res.added || 0)}，更新 ${Number(res.updated || 0)}，跳过 ${Number(res.skipped || 0)}`);
    syncOpen.value = false;
    await load(1);
  } catch (e: any) {
    toast.error(e?.message || '同步失败，请稍后重试');
  } finally {
    syncing.value = false;
  }
}

onMounted(async () => {
  await loadRoles();
  await load(1);
});
</script>

<style scoped>
.cd-select {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 36px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface-2);
  padding: 0 28px 0 12px;
  color: var(--text-2);
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}
.cd-select:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}
.cd-select select {
  appearance: none;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12.5px;
  padding: 0 4px 0 0;
  max-width: 200px;
  cursor: pointer;
}
.cd-select svg {
  position: absolute;
  right: 9px;
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  pointer-events: none;
  color: var(--text-4);
}
.cd-count {
  margin-left: auto;
  font-size: 11.5px;
}
.kpi.kpi-warn {
  border-color: color-mix(in srgb, var(--warn) 30%, transparent);
  background: linear-gradient(150deg, color-mix(in srgb, var(--warn) 8%, var(--surface)), var(--surface) 60%);
}
.kpi.kpi-warn .v {
  color: var(--warn);
}
.cd-filter-note {
  margin: -6px 0 10px;
  font-size: 11px;
  color: var(--text-3);
}
.toolbar .input {
  height: 36px;
}
.toolbar .seg {
  height: 36px;
  align-items: center;
}
.toolbar .seg button {
  height: 28px;
}
.cd-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  font-size: 11.5px;
  color: var(--text-3);
}
.cd-pager {
  display: flex;
  gap: 8px;
}
.cd-pager .btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* 配置弹窗 */
.cd-tabs {
  margin-bottom: 14px;
  height: 36px;
  align-items: center;
}
.cd-tabs button {
  height: 28px;
}
.cd-tabs button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cd-pane {
  min-height: 120px;
}
/* 弹窗内分段按钮与 38px 输入框等高，并排时不上下错位 */
.cd-pane .seg {
  height: 38px;
  align-items: center;
}
.cd-pane .seg button {
  height: 30px;
}
.cd-pane .seg button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cd-textarea {
  height: auto !important;
  padding: 8px 12px !important;
  align-items: stretch !important;
}
.cd-textarea textarea {
  width: 100%;
  min-height: 70px;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.6;
  resize: vertical;
}
.cd-textarea:focus-within {
  border-color: var(--accent) !important;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent);
}
.cd-cloudcheck {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--danger) 22%, transparent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--danger) 5%, transparent);
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
  cursor: pointer;
}
.cd-cloudcheck input {
  margin: 2px 0 0;
  accent-color: var(--danger);
  flex: 0 0 auto;
}
.cd-sub {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}
.cd-sub-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.cd-sub-head b {
  font-size: 13px;
}
.cd-sub-head span {
  font-size: 11px;
  color: var(--text-3);
}
.cd-rule {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.cd-rule .control {
  flex: 1;
  height: 38px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface-2);
  display: flex;
  align-items: center;
  padding: 0 10px;
}
.cd-rule .control:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent);
}
.cd-rule .control input {
  width: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
}
.cd-rule .cd-ttl {
  flex: 0 0 150px;
}
.cd-rule-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}
.cd-ports {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.cd-port-fields {
  display: flex;
  gap: 12px;
  flex: 1 1 300px;
  max-width: 340px;
}
.cd-ports .field {
  flex: 1 1 0;
  min-width: 0;
  margin-bottom: 0;
}
.cd-port-save {
  margin-bottom: 1px;
}
.cd-switchrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}
.cd-switchrow b {
  display: block;
  font-size: 12.5px;
  margin-bottom: 3px;
}
.cd-switchrow span {
  display: block;
  font-size: 11px;
  line-height: 1.55;
  color: var(--text-3);
}
.cd-switch {
  flex: 0 0 auto;
  width: 40px;
  height: 22px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: color-mix(in srgb, var(--text) 8%, transparent);
  position: relative;
  cursor: pointer;
  transition: background 0.16s ease;
}
.cd-switch i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--text);
  opacity: 0.45;
  transition: transform 0.16s ease, opacity 0.16s ease;
}
.cd-switch.on {
  background: color-mix(in srgb, var(--accent) 28%, transparent);
  border-color: color-mix(in srgb, var(--accent) 42%, transparent);
}
.cd-switch.on i {
  transform: translateX(18px);
  background: var(--accent);
  opacity: 1;
}
.cd-switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.cd-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.cd-actions .hint {
  font-size: 11px;
  color: var(--text-3);
}
.cd-warn {
  margin-bottom: 12px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--warn) 28%, transparent);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-2);
}
.cd-setload {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 0;
}
.cd-m-line {
  display: block;
  width: 100%;
  height: 34px;
  border-radius: 10px;
}

/* 骨架尺寸 */
.cd-m-kpi {
  display: inline-block;
  width: 56px;
  height: 26px;
  border-radius: 8px;
}
.cd-m-kpi-d {
  display: inline-block;
  width: 120px;
  height: 12px;
  border-radius: 6px;
}
.cd-m-name {
  display: inline-block;
  width: 160px;
  height: 22px;
  border-radius: 6px;
}
.cd-m-tag {
  display: inline-block;
  width: 76px;
  height: 16px;
  border-radius: 6px;
}
.cd-m-chip {
  display: inline-block;
  width: 54px;
  height: 16px;
  border-radius: 999px;
}
.cd-m-act {
  display: inline-block;
  width: 120px;
  height: 18px;
  border-radius: 6px;
}
.provider-pick {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.pick {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 12px 0 6px;
  border: 1px solid var(--line-2);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 12.5px;
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease, transform 0.12s ease;
}
.pick .lg {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 10px;
  font-weight: 600;
}
.pick.on {
  border-color: color-mix(in srgb, var(--accent) 50%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--text);
}
.linkbtn.danger {
  color: var(--danger);
}

@media (max-width: 760px) {
  .cd-toolbar,
  .toolbar {
    flex-wrap: wrap;
  }
  .cd-count {
    margin-left: 0;
  }
  .cd-rule {
    flex-wrap: wrap;
  }
  /* 手机宽度有限：路径占满一整行，TTL 与移除按钮另起一行 */
  .cd-rule .control:first-child {
    flex: 1 1 100%;
  }
  .cd-rule .cd-ttl {
    flex: 1 1 120px;
  }
  .cd-ports {
    flex-direction: column;
    align-items: stretch;
  }
  .cd-port-fields {
    flex: 0 0 auto;
    max-width: none;
    width: 100%;
  }
  .cd-port-save {
    align-self: flex-start;
  }
}
</style>
