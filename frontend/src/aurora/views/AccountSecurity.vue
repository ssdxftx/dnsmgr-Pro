<template>
  <section class="view is-active" data-view="account-security">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />Account / Security</div>
        <h1>安全设置</h1>
        <p>
          这一页只管你自己这个账号：密码、二次验证、哪些设备还登着。
          别人的权限在「用户与权限」里，改不到这里；这里改完也不会影响别人的登录。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" :disabled="loading" @click="load(true)">
          <RefreshOutline />{{ loading && loadedOnce ? '刷新中…' : '刷新' }}
        </AButton>
        <AButton :disabled="!otherSessions.length || firstLoading || loadFailed" @click="askRevokeOthers">
          <LogOutOutline />退出其他会话
        </AButton>
      </div>
    </div>

    <!-- 四张卡的说明都要能对上自己的数：
         「0 台设备 · 最近 30 天都在使用」这种自相矛盾，比空着更让人不信任整页 -->
    <template v-if="firstLoading">
      <div class="kpi-row" aria-busy="true" aria-label="正在加载安全设置统计">
        <div v-for="n in 4" :key="n" class="kpi">
          <div class="l"><span class="sk-b ac-m-kl" /></div>
          <div class="v tnum"><span class="sk-b ac-m-kv" /></div>
          <div class="d"><span class="sk-b ac-m-kd" /></div>
        </div>
      </div>
      <div class="ac-grid" aria-busy="true" aria-label="正在加载安全设置">
        <div class="ac-main">
          <div class="card ac-id">
            <span class="ac-avatar ac-m-ava" />
            <div class="ac-id-txt">
              <span class="sk-b ac-m-name" />
              <span class="sk-b ac-m-sub" />
              <span class="sk-b ac-m-meta" />
            </div>
            <span class="sk-b ac-m-smbtn" />
          </div>
          <div class="card ac-totp">
            <div class="card-head">
              <h3>二次验证</h3>
              <span class="sk-b ac-m-chip" />
              <div class="right"><span class="sk-b ac-m-smbtn" /></div>
            </div>
            <div class="ac-totp-body">
              <span class="ac-shield ac-m-shield" />
              <div class="ac-totp-info">
                <span class="sk-b ac-m-line" />
                <span class="sk-b ac-m-line short" />
                <span class="sk-b ac-m-kv2" />
              </div>
            </div>
            <div class="ac-totp-foot">
              <span class="sk-b ac-m-line short" />
              <span class="sk-b ac-m-smbtn" />
            </div>
          </div>
          <div class="card ac-codes">
            <div class="card-head">
              <h3>恢复码</h3>
              <span class="sub">正在读取恢复码状态</span>
              <div class="right"><span class="sk-b ac-m-chip" /><span class="sk-b ac-m-smbtn" /></div>
            </div>
            <div class="ac-code-grid">
              <span v-for="n in 10" :key="n" class="sk-b ac-m-code" />
            </div>
          </div>
          <div class="card ac-devices">
            <div class="card-head">
              <h3>可信设备</h3>
              <span class="sub">正在读取已记住的设备</span>
              <div class="right"><span class="sk-b ac-m-chip" /></div>
            </div>
            <div class="ac-list">
              <div v-for="n in 2" :key="n" class="ac-row ac-row--mirror">
                <span class="ac-ico ac-m-ico" />
                <div class="ac-row-main">
                  <span class="sk-b ac-m-rowt" />
                  <span class="sk-b ac-m-rows" />
                </div>
                <div class="ac-row-side"><span class="sk-b ac-m-rowd" /></div>
              </div>
            </div>
          </div>
          <div class="card ac-sessions">
            <div class="card-head">
              <h3>活跃会话</h3>
              <span class="sub">正在读取登录会话</span>
              <div class="right"><span class="sk-b ac-m-smbtn" /></div>
            </div>
            <div class="ac-list">
              <div v-for="n in 2" :key="n" class="ac-row ac-row--mirror">
                <span class="ac-ico ac-m-ico" />
                <div class="ac-row-main">
                  <span class="sk-b ac-m-rowt" />
                  <span class="sk-b ac-m-rows" />
                </div>
                <div class="ac-row-side"><span class="sk-b ac-m-rowd" /></div>
              </div>
            </div>
          </div>
        </div>
        <aside class="ac-side">
          <div class="card ac-score">
            <div class="ac-ring"><span class="sk-b ac-m-ring" /></div>
            <span class="sk-b ac-m-scoreline" />
            <div class="ac-checks">
              <div v-for="n in 5" :key="n" class="ac-check ac-check--mirror">
                <i class="ac-check-dot" />
                <div class="ac-check-txt">
                  <span class="sk-b ac-m-checkn" />
                  <span class="sk-b ac-m-checkd" />
                </div>
                <span class="sk-b ac-m-checkp" />
              </div>
            </div>
          </div>
          <div class="card ac-pwd">
            <div class="card-head"><h3>密码</h3></div>
            <div class="ac-pwd-body">
              <span class="sk-b ac-m-line" />
              <span class="sk-b ac-m-line short" />
              <span class="sk-b ac-m-blockbtn" />
            </div>
          </div>
          <div class="card ac-sso">
            <div class="card-head"><h3>单点登录</h3><span class="sk-b ac-m-chip" /></div>
            <div class="ac-sso-body">
              <span class="sk-b ac-m-line" />
              <span class="sk-b ac-m-line short" />
            </div>
          </div>
        </aside>
      </div>
      <div class="card ac-history" aria-busy="true" aria-label="正在加载登录历史">
        <div class="card-head">
          <h3>登录历史</h3>
          <span class="sub">正在读取登录记录</span>
          <div class="right"><span class="sk-b ac-m-smbtn" /></div>
        </div>
        <div class="ac-h-head">
          <span>时间</span><span>结果</span><span>方式</span><span>地点 / IP</span><span>浏览器</span><span>说明</span>
        </div>
        <div v-for="n in 4" :key="n" class="ac-h-row ac-h-row--mirror">
          <span class="sk-b ac-m-hat" /><span class="sk-b ac-m-hres" /><span class="sk-b ac-m-hm" />
          <span class="sk-b ac-m-hip" /><span class="sk-b ac-m-hbr" /><span class="sk-b ac-m-hnote" />
        </div>
      </div>
    </template>

    <div v-else-if="loadFailed" class="card empty-state ac-loaderr">
      <WarningOutline />
      <b>安全设置加载失败</b>
      <span>没有取到你的二次验证、恢复码、可信设备与登录会话；此时不展示内置示例数据，请检查服务后重试。</span>
      <AButton variant="primary" size="sm" style="margin-top: 10px" :loading="loading" :disabled="loading" @click="load(true)">
        <RefreshOutline />重新加载
      </AButton>
    </div>

    <template v-else>
    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><ShieldCheckmarkOutline />安全评分</div>
        <div class="v tnum">{{ score.got }}<small> / {{ score.max }}</small></div>
        <div class="d">
          只算有依据的 {{ score.scored }} 项<template v-if="score.total > score.scored">，另 {{ score.total - score.scored }} 项缺数据源</template>
        </div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': !totp.enabled }">
        <div class="l"><LockClosedOutline />二次验证</div>
        <div class="v">{{ totp.enabled ? '已开启' : '未开启' }}</div>
        <div class="d">
          {{ totp.enabled
            ? (recovery && recovery.remaining ? '登录要动态码，丢了可用恢复码' : '登录要动态码；没有恢复码，丢了就进不来')
            : '只有密码一道门，建议现在绑定' }}
        </div>
      </div>
      <div class="kpi" :class="{ 'kpi-warn': expiringDevice }">
        <div class="l"><LaptopOutline />可信设备</div>
        <div class="v tnum">{{ devices.length }}</div>
        <div class="d">
          <template v-if="!devices.length">没有设备能跳过动态码</template>
          <template v-else-if="expiringDevice">「{{ expiringDevice.name }}」还有 {{ expiringDevice.idleDays }} 天到期</template>
          <template v-else>{{ devices.length }} 台能跳过动态码，确认都是你自己的</template>
        </div>
      </div>
      <div class="kpi" :class="{ 'kpi-na': !sessions.length, 'kpi-warn': suspectSession }">
        <div class="l"><KeyOutline />活跃会话</div>
        <div class="v tnum">{{ sessions.length ? sessions.length : '—' }}</div>
        <div class="d">
          <template v-if="!sessions.length">没有会话记录，原因见下面</template>
          <template v-else-if="suspectSession">{{ suspectText(suspectSession) }}</template>
          <template v-else-if="sessions.length > 1">除本机外还有 {{ sessions.length - 1 }} 台登着</template>
          <template v-else>只有当前这一台</template>
        </div>
      </div>
    </div>

    <div class="ac-grid">
      <div class="ac-main">
        <!-- 身份 -->
        <div class="card ac-id">
          <div class="ac-avatar" :style="{ background: avatarBg }">{{ initial }}</div>
          <div class="ac-id-txt">
            <div class="ac-name">
              {{ profile.name }}
              <span class="chip ok">{{ profile.role }}</span>
            </div>
            <div class="ac-sub">
              <template v-if="profile.dept">{{ profile.dept }} · </template>{{ profile.email || '未填写邮箱' }}
            </div>
            <div class="ac-meta">
              <span>加入于 {{ profile.joinedAt }}</span>
              <i />
              <span>上次登录 {{ profile.lastLoginAt }} · {{ profile.lastLoginIp }}</span>
            </div>
          </div>
          <AButton size="sm" @click="goAudit"><DocumentTextOutline />我的操作记录</AButton>
        </div>

        <!-- 二次验证 -->
        <div id="ac-totp" class="card ac-totp">
          <div class="card-head">
            <h3>二次验证</h3>
            <span class="chip" :class="totp.enabled ? 'ok' : 'warn'">{{ totp.enabled ? '已开启' : '未开启' }}</span>
            <div class="right">
              <AButton v-if="totp.enabled" size="sm" :loading="bindOpening" :disabled="bindOpening" @click="startBind(true)">重新绑定</AButton>
              <AButton v-else size="sm" variant="primary" :loading="bindOpening" :disabled="bindOpening" @click="startBind(false)">立即绑定</AButton>
            </div>
          </div>

          <div class="ac-totp-body">
            <div class="ac-shield" :class="{ off: !totp.enabled }"><ShieldCheckmarkOutline /></div>
            <div class="ac-totp-info">
              <p>
                登录时在密码之后再输一次 6 位动态码。密码泄露时，这一层决定对方能不能进；
                密码没泄露时，它也是唯一能挡住「撞库成功」的东西。
              </p>
              <div v-if="totp.enabled" class="ac-kv2">
                <template v-if="totp.boundAt">
                  <span>绑定于 {{ totp.boundAt }}</span>
                  <i v-if="totp.device" />
                </template>
                <span v-if="totp.device">{{ totp.device }}</span>
                <!-- 绑定时间与设备型号都只有绑定那一刻才知道，库里没存 -->
                <span v-if="!totp.boundAt">已开启 · 绑定时间与设备未记录</span>
              </div>
              <div v-else class="ac-warnline"><WarningOutline />未绑定。绑定流程约 1 分钟，只需要一次扫码。</div>
            </div>
          </div>

          <div v-if="totp.enabled" class="ac-totp-foot">
            <span v-if="recovery && recovery.total">恢复码剩余 <b>{{ recovery.remaining }}</b> / {{ recovery.total }}</span>
            <span v-else>还没有恢复码，验证器丢了就进不来</span>
            <AButton size="sm" class="ac-btn-quiet" @click="askDisableTotp">关闭二次验证</AButton>
          </div>
        </div>

        <!-- 恢复码 -->
        <!-- 这块常驻而不是折叠：它是「验证器丢了怎么办」的唯一答案，
             藏在抽屉里等于没有 —— 真出事的时候没人会去点开看 -->
        <div id="ac-codes" class="card ac-codes">
          <div class="card-head">
            <h3>恢复码</h3>
            <span class="sub">验证器丢了、手机换了，用一次性的码进来</span>
            <div class="right">
              <span v-if="recovery && recovery.total" class="chip" :class="recovery.warn ? 'warn' : 'neutral'">
                剩 {{ recovery.remaining }} / {{ recovery.total }}
              </span>
              <AButton size="sm" :disabled="!totp.enabled" @click="askRegenCodes">
                <RefreshOutline v-if="recovery && recovery.total" /><KeyOutline v-else />
                {{ recovery && recovery.total ? '重新生成' : '生成 10 个' }}
              </AButton>
              <AButton
                v-if="recovery && recovery.remaining > 0"
                size="sm"
                class="ac-btn-quiet"
                @click="askRevokeCodes"
              >
                全部作废
              </AButton>
            </div>
          </div>

          <div v-if="!totp.enabled" class="ac-empty">
            <LockClosedOutline />
            <div>先开启二次验证</div>
            <span>恢复码是二次验证的备用入口。没开二次验证时登录不会问第二个问题，发出去的码也没有地方能用。</span>
          </div>

          <div v-else-if="!recovery || !recovery.total" class="ac-empty">
            <KeyOutline />
            <div>还没有恢复码</div>
            <span>
              开着二次验证却没有恢复码，等于把唯一的钥匙拴在手机上：手机丢了、验证器被删了，这个账号就进不来了。
              生成 10 个存在密码管理器里，不要和验证器放在同一台设备上。
            </span>
          </div>

          <template v-else>
            <div class="ac-code-grid ac-code-status">
              <div v-for="(c, i) in codes" :key="c.id" class="ac-code" :class="{ used: c.used }">
                <span class="mono">{{ String(i + 1).padStart(2, '0') }}</span>
                <em v-if="c.used">用于 {{ c.usedAt?.slice(5, 10) }}</em>
                <em v-else>未使用</em>
              </div>
            </div>
            <p class="ac-note">
              <InformationCircleOutline />
              每一条只能用一次，用掉之后这一格会灰掉。码本身在生成时只显示一次，服务端只留哈希——
              所以「看恢复码」这个动作不存在，忘了就重新生成一批。
              <template v-if="recovery.generatedAt">这一批生成于 {{ recovery.generatedAt.slice(0, 10) }}。</template>
            </p>
          </template>
        </div>

        <!-- 可信设备 -->
        <!-- 这一块和「活跃会话」是两件事，标题里就得说清：
             会话 = 现在登录着；可信设备 = 以后 30 天不用输动态码。 -->
        <div id="ac-devices" class="card ac-devices">
          <div class="card-head">
            <h3>可信设备</h3>
            <span class="sub">这段时间里输完密码就不用再输动态码</span>
            <div class="right">
              <span class="chip" :class="devices.length ? 'neutral' : 'ok'">{{ devices.length }} 台</span>
              <AButton v-if="devices.length" size="sm" @click="askRevokeAllDevices">全部撤销</AButton>
            </div>
          </div>

          <div v-if="!totp.enabled" class="ac-empty">
            <LockClosedOutline />
            <div>先开启二次验证</div>
            <span>可信设备是「跳过动态码」的名单。没开二次验证时登录本来就不会问第二个问题，记住这台设备没有意义。</span>
          </div>

          <div v-else-if="!devices.length" class="ac-empty">
            <ShieldCheckmarkOutline />
            <div>没有记住任何设备</div>
            <span>
              每次登录都要输一次动态码。这不是缺陷——少一张「能跳过第二道门」的票，就少一处被偷走后能长期使用的凭据。
              想要便利，在登录时勾选「记住这台设备」。
            </span>
          </div>

          <div v-else class="ac-list">
            <div v-for="d in devices" :key="d.id" class="ac-row">
              <div class="ac-ico" :class="{ current: d.current }">
                <PhonePortraitOutline v-if="/iOS|Android/i.test(d.os)" />
                <LaptopOutline v-else-if="/macOS|Windows|Linux/i.test(d.os)" />
                <TabletPortraitOutline v-else />
              </div>
              <div class="ac-row-main">
                <div class="ac-row-title">
                  {{ d.name }}
                  <span v-if="d.current" class="chip ok">这台</span>
                  <span v-if="d.idleDays <= 3" class="chip warn">还剩 {{ d.idleDays }} 天</span>
                </div>
                <!-- 标题已经是系统名，副标题再说一遍 macOS 是重复 -->
                <div class="ac-row-sub">
                  {{ d.browser }}<template v-if="d.ip"> · {{ d.ip }}</template> · 最近 {{ d.lastAt }}
                </div>
              </div>
              <div class="ac-row-side">
                <span class="ac-dim">到期 {{ d.expiresAt.slice(5) }}</span>
                <button class="ac-link danger" @click="askRevokeDevice(d)">撤销</button>
              </div>
            </div>
          </div>

          <p v-if="devices.length" class="ac-note">
            <WarningOutline />
            拿到这台机器的人可以跳过动态码直接登录。只在你自己独占的电脑上勾选「记住这台」，
            共用机器、借用的电脑不要勾。改密会撤销全部可信设备。
          </p>
        </div>

        <!-- 会话 -->
        <div id="ac-sessions" class="card ac-sessions">
          <div class="card-head">
            <h3>活跃会话</h3>
            <span class="sub">一次登录一行，退出或改密后消失</span>
            <div class="right">
              <AButton size="sm" :disabled="!otherSessions.length" @click="askRevokeOthers">全部退出</AButton>
            </div>
          </div>

          <div v-if="!sessions.length" class="ac-empty">
            <DesktopOutline />
            <div>没有会话记录</div>
            <span>
              会话表从这一版开始记录。你现在是登录状态却看不到自己，说明手上这张令牌是在会话表之前签发的——
              退出重登一次就会出现。下面的登录历史是另一回事：它记「发生过什么」，不记「现在谁还登着」。
            </span>
          </div>

          <div v-else class="ac-list">
            <div v-for="s in sessions" :key="s.id" class="ac-row">
              <div class="ac-ico" :class="{ current: s.current, suspect: s.suspect }"><DesktopOutline /></div>
              <div class="ac-row-main">
                <div class="ac-row-title">
                  {{ deviceText(s) }}
                  <span v-if="s.current" class="chip ok">当前会话</span>
                  <span v-else-if="s.suspectReason === 'new-ip'" class="chip warn">新 IP</span>
                  <span v-else-if="s.suspectReason === 'new-device'" class="chip warn">新设备</span>
                </div>
                <div class="ac-row-sub">
                  {{ s.ip }}<template v-if="s.city"> · {{ s.city }}</template> · {{ s.lastAt }}
                  <template v-if="s.createdAt"> · 登录于 {{ s.createdAt.slice(5) }}</template>
                </div>
              </div>
              <div class="ac-row-side">
                <button v-if="!s.current" class="ac-link danger" @click="askRevokeSession(s)">退出</button>
                <span v-else class="ac-dim">本机</span>
              </div>
            </div>
          </div>
        </div>

      </div>

      <!-- 右栏 -->
      <aside class="ac-side">
        <div class="card ac-score">
          <div class="ac-ring">
            <svg viewBox="0 0 88 88">
              <circle cx="44" cy="44" r="36" class="ac-ring-bg" />
              <circle
                cx="44"
                cy="44"
                r="36"
                class="ac-ring-fg"
                :stroke-dasharray="ringLen"
                :stroke-dashoffset="ringLen - (ringLen * score.pct) / 100"
              />
            </svg>
            <div class="ac-ring-txt">
              <!-- 环画的是完成度，不是绝对分：48 分满分时 48/48 就是 100%，
                   这里写「100 分」会和左边的「48 / 48」打架 -->
              <b>{{ score.pct }}</b>
              <span>%</span>
            </div>
          </div>
          <div class="ac-score-head">
            <b>{{ score.got }} / {{ score.max }}</b>
            <span>{{ score.scored }} / {{ score.total }} 项有依据</span>
          </div>

          <div class="ac-checks">
            <div v-for="c in checks" :key="c.key" class="ac-check" :class="c.status">
              <i class="ac-check-dot" />
              <div class="ac-check-txt">
                <b>{{ c.label }}</b>
                <em>{{ c.detail }}</em>
              </div>
              <span class="ac-check-p">{{ c.points }}/{{ c.max }}</span>
            </div>
          </div>

          <!-- 分母只有 1 项时，要说清为什么：不然 0 分和 30 分都像在骂人 -->
          <p class="ac-score-note">
            其余 {{ score.total - score.scored }} 项缺数据源（{{ missingNames }}），不计分——补上依据后才会进这个环。
          </p>

          <AButton v-if="warnCheck" size="sm" block @click="goCheck(warnCheck)">
            {{ warnCheck.key === 'totp' ? '去开启二次验证' : '去处理' }}
          </AButton>
        </div>

        <div class="card ac-pwd">
          <div class="card-head"><h3>密码</h3></div>
          <div class="ac-pwd-body">
            <!-- 密码以 bcrypt 哈希存储：库里没有明文、没有长度、没有修改时间。
                 原来这两行是写死的（2026-08-14 / 强 · 14 位），等于在安全页上摆假数据 -->
            <p class="ac-pwd-note">
              密码只存哈希，服务端看不到强度和上次修改时间。改密码会立即作废所有已签发的登录态。
            </p>
            <AButton size="sm" block @click="openPwd"><KeyOutline />修改密码</AButton>
          </div>
        </div>

        <div class="card ac-sso">
          <div class="card-head">
            <h3>单点登录</h3>
            <span class="chip neutral">未接入</span>
          </div>
          <div class="ac-sso-body">
            <p>{{ sso.note }}</p>
            <div class="ac-sso-prov">{{ sso.provider }}</div>
          </div>
        </div>
      </aside>
    </div>

    <!-- 登录历史：跨全宽，六列才放得下 -->
    <div class="card ac-history">
      <div class="card-head">
        <h3>登录历史</h3>
        <span class="sub">最近 {{ history.length }} 次 · 含失败</span>
        <div class="right">
          <AButton size="sm" @click="goAudit"><DocumentTextOutline />完整审计</AButton>
        </div>
      </div>

      <div class="ac-h-head">
        <span>时间</span>
        <span>结果</span>
        <span>方式</span>
        <span>地点 / IP</span>
        <span>浏览器</span>
        <span>说明</span>
      </div>
      <div v-if="!history.length" class="ac-empty tight">
        <DocumentTextOutline />
        <div>还没有登录记录</div>
        <span>这张表读的是审计日志里 <code>auth.login</code> 的条目。新装的实例第一条登录之后才会出现。</span>
      </div>
      <div v-for="h in history" :key="h.id" class="ac-h-row" :class="{ fail: !h.ok }">
        <span class="mono ac-h-at">{{ h.at }}</span>
        <span><i class="ac-h-dot" />{{ h.ok ? '成功' : '失败' }}</span>
        <span class="ac-h-m">{{ METHOD[h.method] }}</span>
        <span><template v-if="h.city">{{ h.city }} · </template><em class="mono">{{ h.ip || '—' }}</em></span>
        <span class="ac-h-b">{{ h.browser }}</span>
        <span class="ac-h-n">{{ h.note || '—' }}</span>
      </div>
    </div>
    </template>


    <!-- ============ 绑定向导 ============ -->
    <AppModal
      v-if="bindOpen"
      :title="rebinding ? '重新绑定验证器' : '绑定验证器'"
      :subtitle="`第 ${bindStep} 步，共 3 步`"
      :icon="QrCodeOutline"
      size="md"
      :busy="bindBusy"
      :mask-closable="false"
      @close="cancelBind"
    >
      <div class="ac-steps">
        <div v-for="n in 3" :key="n" class="ac-step" :class="{ on: bindStep === n, done: bindStep > n }">
          <i>{{ bindStep > n ? '✓' : n }}</i>
          <span>{{ ['扫码', '验证', '恢复码'][n - 1] }}</span>
        </div>
      </div>

      <div v-if="bindStep === 1" class="ac-bind1">
        <p class="ac-bind-lead">用验证器 App（Authy、1Password、Google Authenticator）扫这个码。扫不了就手动输入密钥。</p>
        <div class="ac-qr-wrap">
          <div class="ac-qr">
            <img v-if="qrImg" :src="qrImg" width="220" height="220" alt="二次验证绑定二维码" />
            <div v-else class="ac-qr-wait" :class="{ err: !!genError }">
              {{ genError || '正在向服务端申请密钥…' }}
            </div>
          </div>
          <div class="ac-qr-side">
            <div class="ac-secret-label">手动输入密钥</div>
            <!-- 密钥来自服务端本次下发的 bind_token，不是写死的示例值：
                 两边（二维码 / 手抄）必须是同一把，否则绑出两个不同的验证器 -->
            <div class="ac-secret mono">{{ secret || '—' }}</div>
            <AButton size="sm" :disabled="!secret" @click="copySecret"><CopyOutline />复制</AButton>
            <div class="ac-secret-tip">类型：基于时间（TOTP） · 30 秒刷新 · 6 位</div>
          </div>
        </div>
        <div v-if="rebinding" class="ac-warnline">
          <WarningOutline />重新绑定会换一把新密钥，旧验证器立即失效；恢复码不自动更换。
        </div>
      </div>

      <div v-else-if="bindStep === 2" class="ac-bind2">
        <p class="ac-bind-lead">输入验证器上显示的 6 位动态码，确认这台设备已经配对成功。</p>
        <div class="ac-digit-row">
          <input
            v-for="(d, i) in digits"
            :id="`acd-${i}`"
            :key="i"
            class="ac-digit"
            :value="d"
            inputmode="numeric"
            maxlength="1"
            autocomplete="one-time-code"
            @input="onDigit(i, $event)"
            @keydown="onDigitKey(i, $event)"
          />
        </div>
        <!-- 服务端要求重新校验登录密码：会话被盗时，光有会话不足以绑一把新钥匙 -->
        <div class="ac-field ac-bind-pwd">
          <label>登录密码</label>
          <input
            v-model="bindPassword"
            type="password"
            class="ac-input"
            autocomplete="current-password"
            placeholder="确认是你本人在操作"
            @keydown.enter="verifyBind"
          />
        </div>
        <!-- 已开启时换绑，还必须证明你手里有旧验证器 -->
        <div v-if="totp.enabled" class="ac-field ac-bind-pwd">
          <label>当前动态码</label>
          <input
            v-model="currentCode"
            class="ac-input"
            inputmode="numeric"
            maxlength="6"
            autocomplete="one-time-code"
            placeholder="旧验证器上现在的 6 位码"
            @keydown.enter="verifyBind"
          />
        </div>
        <div v-if="bindError" class="ac-err">{{ bindError }}</div>
        <div v-else class="ac-digit-tip">动态码 30 秒一换，输错了等下一组即可，不会锁定账号。</div>
      </div>

      <div v-else class="ac-bind3">
        <p class="ac-bind-lead">已绑定。下面 10 个恢复码只显示这一次，关掉之后需要重新生成——现在存好。</p>
        <div class="ac-code-grid tight">
          <div v-for="c in newCodes" :key="c" class="ac-code"><span class="mono">{{ c }}</span></div>
        </div>
        <div class="ac-bind3-actions">
          <AButton size="sm" @click="copyText(newCodes.join('\n'), '恢复码已复制')"><CopyOutline />复制</AButton>
          <AButton size="sm" @click="downloadNewCodes"><DownloadOutline />下载 txt</AButton>
        </div>
      </div>

      <template #foot>
        <span class="left" />
        <AButton v-if="bindStep > 1 && bindStep < 3" :disabled="bindBusy" @click="bindStep--">上一步</AButton>
        <AButton v-if="bindStep === 1" variant="primary" :disabled="!qrImg" @click="bindStep = 2">
          {{ qrImg ? '我扫好了' : '等待密钥…' }}
        </AButton>
        <AButton v-else-if="bindStep === 2" variant="primary" :loading="bindBusy" :disabled="bindBusy" @click="verifyBind">
          {{ bindBusy ? '验证中…' : '验证并绑定' }}
        </AButton>
        <AButton v-else variant="primary" :loading="bindBusy" :disabled="bindBusy" @click="finishBind">我已保存，完成</AButton>
      </template>
    </AppModal>

    <!-- ============ 关闭二次验证 ============ -->
    <AppModal
      v-if="offOpen"
      title="关闭二次验证"
      subtitle="移除第二道门"
      :icon="WarningOutline"
      tone="danger"
      size="sm"
      :busy="offBusy"
      :mask-closable="false"
      @close="cancelDisableTotp"
    >
      <p class="ac-bind-lead">
        关闭后登录只需要密码。密码在别处泄露过的话，对方可以直接进来，而且不会有任何提示。
        如果只是想换验证器，用「重新绑定」——那不会降低这道门的高度。
      </p>
      <div class="ac-field ac-bind-pwd">
        <label>登录密码</label>
        <input v-model="offPwd" type="password" class="ac-input" autocomplete="current-password" placeholder="确认是你本人在操作" />
      </div>
      <div class="ac-field ac-bind-pwd">
        <label>当前动态码</label>
        <input
          v-model="offCode"
          class="ac-input"
          inputmode="numeric"
          maxlength="6"
          autocomplete="one-time-code"
          placeholder="验证器上现在的 6 位码"
          @keydown.enter="doDisableTotp"
        />
      </div>
      <div v-if="offErr" class="ac-err">{{ offErr }}</div>
      <template #foot>
        <span class="left" />
        <AButton :disabled="offBusy" @click="cancelDisableTotp">取消</AButton>
        <AButton variant="danger" :loading="offBusy" :disabled="offBusy" @click="doDisableTotp">
          {{ offBusy ? '关闭中…' : '关闭二次验证' }}
        </AButton>
      </template>
    </AppModal>

    <!-- ============ 修改密码 ============ -->
    <AppModal v-if="pwdOpen" title="修改密码" subtitle="修改后其他会话会自动退出" :icon="KeyOutline" @close="pwdOpen = false" :busy="pwdBusy">
      <div class="ac-field">
        <label>当前密码</label>
        <input v-model="pwd.cur" type="password" class="ac-input" placeholder="用于确认是你本人" />
      </div>
      <div class="ac-field">
        <label>新密码</label>
        <input v-model="pwd.next" type="password" class="ac-input" placeholder="至少 10 位，含大小写与数字" />
        <div class="ac-strength">
          <i v-for="n in 4" :key="n" :class="{ on: pwdLevel >= n }" />
          <span>{{ ['太短', '一般', '不错', '很强'][pwdLevel - 1] || '未输入' }}</span>
        </div>
      </div>
      <div class="ac-field">
        <label>再输一次</label>
        <input v-model="pwd.confirm" type="password" class="ac-input" placeholder="两次输入要一致" />
      </div>
      <div v-if="pwdError" class="ac-err">{{ pwdError }}</div>
      <div class="ac-note-inline">
        <InformationCircleOutline />
        改完密码后，除当前设备外的所有会话会被强制下线，需要在别处重新登录。
      </div>
      <template #foot>
        <span class="left" />
        <AButton :disabled="pwdBusy" @click="pwdOpen = false">取消</AButton>
        <AButton variant="primary" :loading="pwdBusy" :disabled="pwdBusy" @click="savePwd">
          {{ pwdBusy ? '保存中…' : '修改密码' }}
        </AButton>
      </template>
    </AppModal>

    <!-- ============ 恢复码（生成后一次性展示） ============ -->
    <AppModal
      v-if="genOpen"
      title="恢复码已生成"
      subtitle="关掉就再也看不到了"
      :icon="KeyOutline"
      size="md"
      @close="closeGenerated"
    >
      <div class="ac-gen-warn">
        <WarningOutline />
        <span>这 10 个码是唯一副本。服务端只存哈希，没有「再显示一次」这个功能——忘了就只能重新生成一批。</span>
      </div>

      <div class="ac-code-grid gen">
        <div v-for="(c, i) in genCodes" :key="c" class="ac-code">
          <span class="mono">{{ c }}</span>
          <em>{{ i + 1 }}</em>
        </div>
      </div>

      <p class="ac-note">
        <InformationCircleOutline />
        登录时在动态码输入框里填其中一条就行，中间的横线可以不输，大小写也不计较。用掉一条，安全页上对应的格子会灰掉。
      </p>

      <template #foot>
        <AButton size="sm" @click="copyGenerated"><CopyOutline />复制全部</AButton>
        <AButton size="sm" @click="downloadGenerated"><DownloadOutline />下载 txt</AButton>
        <AButton variant="primary" @click="closeGenerated">我已保存</AButton>
      </template>
    </AppModal>

    <ConfirmDialog
      v-if="confirm"
      :title="confirm.title"
      :message="confirm.message"
      :confirm-text="confirm.confirmText"
      :danger="confirm.danger"
      :busy="confirmBusy"
      @close="confirm = null"
      @confirm="runConfirm"
    />

  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import {
  CopyOutline,
  DesktopOutline,
  DocumentTextOutline,
  DownloadOutline,
  EyeOffOutline,
  EyeOutline,
  InformationCircleOutline,
  KeyOutline,
  LaptopOutline,
  LockClosedOutline,
  LogOutOutline,
  PhonePortraitOutline,
  QrCodeOutline,
  RefreshOutline,
  ShieldCheckmarkOutline,
  TabletPortraitOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { useRouter } from 'vue-router';
import { api, setToken } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  scoreOf,
  unusedCodes,
  type AccountSecurity,
  type SecurityCheck,
  type Session,
  type TrustedDevice,
} from '../account';
import { groupSecret, qrDataUrl } from '../qr';

const router = useRouter();

const METHOD: Record<string, string> = { password: '密码', totp: '动态码', sso: '单点登录' };

/** 首屏未返回前的空结构：不展示内置示例账号，避免把假的二次验证状态当成自己的 */
function emptyAccount(): AccountSecurity {
  return {
    profile: { name: '', username: '', email: '', role: '', dept: '', joinedAt: '', lastLoginAt: '', lastLoginIp: '', hue: 210 },
    totp: { enabled: false, boundAt: '', app: '', device: '', lastUsedAt: '' },
    codes: [],
    recovery: null,
    devices: [],
    sessions: [],
    history: [],
    sso: { enabled: false, provider: '', note: '' },
  };
}

const data = ref<AccountSecurity>(emptyAccount());
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const profile = computed(() => data.value.profile);
const totp = computed(() => data.value.totp);
const codes = computed(() => data.value.codes);
const devices = computed(() => data.value.devices);
const sessions = computed(() => data.value.sessions);
const history = computed(() => data.value.history);
const sso = computed(() => data.value.sso);

const recovery = computed(() => data.value.recovery);
/** 剩余条数用服务端给的数：前端只拿得到「第几条、用没用过」，自己数会和后端分叉 */
const unused = computed(() => recovery.value?.remaining ?? unusedCodes(codes.value));
const initial = computed(() => (profile.value.name || '?').slice(0, 1).toUpperCase());
const avatarBg = computed(() => {
  const h = profile.value.hue;
  return `linear-gradient(140deg, hsl(${h} 62% 52%), hsl(${(h + 38) % 360} 58% 38%))`;
});
/**
 * 会话标题：系统认不出时不能直接拼出「未知 · curl 8」。
 * 认得出系统就用「系统 · 浏览器」，认不出就只写浏览器，两个都认不出才说「未知设备」。
 */
function deviceText(s: Session): string {
  const os = (s.device || '').trim();
  const br = (s.browser || '').trim();
  const osOk = !!os && os !== '未知';
  const brOk = !!br && br !== '未知';
  if (osOk && brOk) return `${os} · ${br}`;
  if (brOk) return br;
  if (osOk) return os;
  return '未知设备';
}

const otherSessions = computed(() => sessions.value.filter((s) => !s.current));
const suspectSession = computed(() => sessions.value.find((s) => s.suspect));

/** KPI 上那句话要跟 chip 一致：同出口换了浏览器不是「新 IP」 */
function suspectText(s: Session): string {
  const ip = s.ip || '未知 IP';
  if (s.suspectReason === 'new-ip') return `「${ip}」是新 IP，建议确认`;
  if (s.suspectReason === 'new-device') return `「${ip}」上有新设备登录`;
  return `有会话值得确认（${ip}）`;
}
/* 到期提醒阈值定在 3 天：还有 20 天的时候提醒等于噪音，
   真到只剩几天才需要用户决定「要不要重新记住」 */
const expiringDevice = computed(() => devices.value.find((d) => d.idleDays <= 3));

const checks = computed<SecurityCheck[]>(() => {
  /*
   * 五项里只有「二次验证」有真实依据（user.totp_open + totp_secret）。
   * 其余四项：密码是 bcrypt 哈希、恢复码/受信设备没有表、SSO 没接入——
   * 全部标 scored:false，不给分也不占分母。宁可显示 30 分满分一项，
   * 也不要给一个「88 分，其中 58 分是算的」。
   */
  const list: SecurityCheck[] = [
    {
      key: 'password',
      label: '密码强度',
      status: 'off' as const,
      detail: '无法评估：密码以哈希存储，服务端看不到长度与字典命中',
      points: 0,
      max: 22,
      scored: false,
    },
    {
      key: 'totp',
      label: '二次验证',
      status: totp.value.enabled ? ('ok' as const) : ('warn' as const),
      detail: totp.value.enabled ? 'TOTP 已绑定，登录需动态码' : '未绑定，只有密码一道门',
      points: totp.value.enabled ? 30 : 0,
      max: 30,
    },
    {
      key: 'codes',
      label: '恢复码',
      status: recovery.value?.remaining ? ('ok' as const) : ('warn' as const),
      detail: !totp.value.enabled
        ? '开了二次验证之后再谈恢复码：现在登录不会问第二个问题'
        : recovery.value?.remaining
          ? `还有 ${recovery.value.remaining} 条没用，验证器丢了能进来`
          : recovery.value?.total
            ? '全部用完了，建议重新生成一批'
            : '还没有恢复码，验证器丢了就进不来',
      points: recovery.value?.remaining ? 18 : 0,
      max: 18,
      // 没开二次验证时不评分：恢复码是 2FA 的备用入口，没有 2FA 就没有它
      scored: totp.value.enabled,
    },
    {
      key: 'devices',
      label: '可信设备',
      // 有设备不是「已具备」，而是「多了一处能跳过第二道门的地方」——所以标 warn 不标 ok
      status: devices.value.length ? ('warn' as const) : ('ok' as const),
      detail: devices.value.length
        ? `${devices.value.length} 台设备可以跳过动态码，逐台确认是不是你自己的`
        : '没有设备能跳过动态码，每次登录都要输一次',
      points: 0,
      max: 15,
      // 不进分母：可信设备降低而非提高安全性，给分就是在奖励扩大暴露面
      scored: false,
    },
    {
      key: 'sso',
      label: '单点登录',
      status: 'off' as const,
      detail: '未接入，可选；接入后这一项才参与评分',
      points: 0,
      max: 15,
      scored: false,
    },
  ];
  return list;
});

const score = computed(() => scoreOf(checks.value as any));
/** 缺失项名字从清单里取：写死的列表会和 scored 的增减对不上（开了 2FA 之后
    恢复码已经有依据，文案却还把它算在「缺数据源」里） */
const missingNames = computed(() =>
  checks.value.filter((c) => c.scored === false).map((c) => c.label).join('、') || '无',
);
const warnCount = computed(() => checks.value.filter((c) => c.status !== 'ok').length);
const warnCheck = computed(() => checks.value.find((c) => c.status === 'warn'));
const ringLen = computed(() => 2 * Math.PI * 36);

/* ---------------- 提示：统一走全局 toast ---------------- */
function toast(t: string) {
  appToast.ok(t);
}

/* ---------------- 复制 / 下载 ---------------- */
function copyText(text: string, msg: string) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => toast(msg),
      () => fallbackCopy(text, msg),
    );
  } else fallbackCopy(text, msg);
}
function fallbackCopy(text: string, msg: string) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    toast(msg);
  } catch {
    appToast.warn('复制失败，请手动选择');
  }
  document.body.removeChild(ta);
}
function download(name: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function copySecret() {
  copyText(secret.value, '密钥已复制');
}

/* ---------------- 绑定向导 ---------------- */
const bindOpen = ref(false);
const bindStep = ref(1);
const bindBusy = ref(false);
const bindOpening = ref(false);
const bindError = ref('');
const rebinding = ref(false);
const digits = ref(['', '', '', '', '', '']);
/** 服务端本次下发的密钥与一次性令牌；空字符串 = 还没拿到 */
const secret = ref('');
const bindToken = ref('');
const qrImg = ref('');
const genError = ref('');
const bindPassword = ref('');
const currentCode = ref('');
const newCodes = ref<string[]>([]);

/**
 * 打开向导就向服务端要密钥。
 *
 * 顺序不能反：密钥必须由服务端生成，再签进 bind_token 才能回绑。
 * 以前这里是「点开就显示一把写死的密钥 + 一个画出来的假二维码」——
 * 用户扫了绑不上，手动输入绑到的是别人文档里的示例值。
 */
async function startBind(again: boolean) {
  if (bindOpening.value) return;
  bindOpening.value = true;
  rebinding.value = again;
  bindStep.value = 1;
  bindError.value = '';
  digits.value = ['', '', '', '', '', ''];
  bindPassword.value = '';
  currentCode.value = '';
  secret.value = '';
  bindToken.value = '';
  qrImg.value = '';
  genError.value = '';
  bindOpen.value = true;
  try {
    const res: any = await api('POST', '/auth/totp-config', { action: 'generate' });
    if (res?.code !== 0) throw new Error(res?.msg || '生成密钥失败');
    const d = res?.data ?? {};
    const raw = String(d.secret || '');
    const token = String(d.bind_token || '');
    if (!raw || !token) throw new Error('服务端没有返回密钥，请重试');
    secret.value = groupSecret(raw);
    bindToken.value = token;
    qrImg.value = await qrDataUrl(String(d.qrcode || ''));
  } catch (e: any) {
    genError.value = e?.message || '生成密钥失败，请重试';
  } finally {
    bindOpening.value = false;
  }
}

function onDigit(i: number, e: Event) {
  const el = e.target as HTMLInputElement;
  const v = el.value.replace(/\D/g, '').slice(-1);
  el.value = v;
  digits.value[i] = v;
  bindError.value = '';
  if (v && i < 5) (document.getElementById(`acd-${i + 1}`) as HTMLInputElement | null)?.focus();
}
function onDigitKey(i: number, e: KeyboardEvent) {
  if (e.key === 'Backspace' && !digits.value[i] && i > 0) {
    (document.getElementById(`acd-${i - 1}`) as HTMLInputElement | null)?.focus();
  }
}

async function verifyBind() {
  if (bindBusy.value) return;
  const code = digits.value.join('');
  if (code.length < 6) {
    bindError.value = '输入完整的 6 位动态码';
    return;
  }
  if (!bindToken.value) {
    bindError.value = '密钥已失效，请关掉重开';
    return;
  }
  if (!bindPassword.value) {
    bindError.value = '请输入登录密码';
    return;
  }
  if (totp.value.enabled && !currentCode.value.trim()) {
    bindError.value = '请输入当前验证器上的动态码';
    return;
  }
  bindBusy.value = true;
  try {
    const payload: Record<string, string> = {
      action: 'bind',
      code,
      password: bindPassword.value,
      bind_token: bindToken.value,
    };
    if (totp.value.enabled) payload.current_code = currentCode.value.trim();
    const res = await api('POST', '/auth/totp-config', payload);
    /* 错误直接透传服务端文案：「动态口令错误」「登录密码错误」「过于频繁」
       是三件不同的事，统一成「绑定失败」等于让用户挨个试。 */
    if (res?.code !== 0) throw new Error(res?.msg || '绑定失败');
    /* 绑定会让 token_version 自增，手里这张令牌当场作废。
       后端为当前会话补发了一张新的，这里必须换掉——不换的话，
       下一步 load() 就会 401，用户刚开完 2FA 就被踢回登录页。 */
    if (res?.data?.token) setToken(String(res.data.token));
    /* 第 3 步要显示的恢复码必须在这里真的生成出来。
       以前这里读的是 res.data.codes——后端从来不返回这个字段，
       所以第三步一直是个空网格，用户以为「恢复码要稍后自己看」。 */
    const gen = await api('POST', '/account/recovery-codes', {});
    const list: string[] = gen?.code === 0 ? (gen.data?.codes || []).map(String) : [];
    if (!list.length) {
      bindOpen.value = false;
      appToast.warn('二次验证已开启，但恢复码没生成成功，请在安全页点「生成 10 个」重试');
      await load();
      return;
    }
    newCodes.value = list;
    bindStep.value = 3;
  } catch (e: any) {
    bindError.value = e?.message || '绑定失败，请重试';
  } finally {
    bindBusy.value = false;
  }
}

async function finishBind() {
  if (bindBusy.value) return;
  bindBusy.value = true;
  try {
    /* 不再本地拼一个「绑定于刚刚 / 新验证器」：绑定时间和设备型号后端都没记录，
       拼出来的字符串会让用户以为系统记着这件事。以服务端返回为准。 */
    await load();
    newCodes.value = [];
    bindOpen.value = false;
    toast(rebinding.value ? '已重新绑定，旧验证器已失效' : '二次验证已开启');
  } finally {
    bindBusy.value = false;
  }
}

function cancelBind() {
  if (bindBusy.value) return;
  bindOpen.value = false;
}

function downloadNewCodes() {
  download(
    'dnsmgr-recovery-codes.txt',
    ['dnsmgr Pro 恢复码', '每个只能用一次，用后作废', '', ...newCodes.value.map((c, i) => `${i + 1}. ${c}`)].join('\n'),
  );
  toast('已下载恢复码');
}

/* ---------------- 确认动作 ---------------- */
const confirm = ref<{ title: string; message: string; confirmText: string; danger: boolean; run: () => void } | null>(null);
const confirmBusy = ref(false);

/* ---------------- 关闭二次验证 ---------------- */
/**
 * 关闭比开启更敏感：这是一次「移除第二道门」的操作。
 * 所以单独一个表单，而不是复用通用确认框——确认框里塞输入框，
 * 密码输错时又要把框留住，两件事混在一起只会让两边都变形。
 */
const offOpen = ref(false);
const offBusy = ref(false);
const offErr = ref('');
const offPwd = ref('');
const offCode = ref('');

function askDisableTotp() {
  offPwd.value = '';
  offCode.value = '';
  offErr.value = '';
  offOpen.value = true;
}

function cancelDisableTotp() {
  if (offBusy.value) return;
  offOpen.value = false;
}

async function doDisableTotp() {
  if (offBusy.value) return;
  offErr.value = '';
  if (!offPwd.value) {
    offErr.value = '请输入登录密码';
    return;
  }
  if (!offCode.value.trim()) {
    offErr.value = '请输入验证器上当前的 6 位动态码';
    return;
  }
  offBusy.value = true;
  try {
    const res: any = await api('POST', '/auth/totp-config', {
      action: 'close',
      password: offPwd.value,
      current_code: offCode.value.trim(),
    });
    if (res?.code !== 0) {
      offErr.value = res?.msg || '关闭失败';
      return;
    }
    // 同样要换令牌：token_version 自增了
    if (res?.data?.token) setToken(String(res.data.token));
    offOpen.value = false;
    await load();
    toast('二次验证已关闭');
  } catch (e: any) {
    offErr.value = e?.message || '关闭失败，请重试';
  } finally {
    offBusy.value = false;
  }
}

/* 刚生成的那一组明文。只活在这个变量里，关掉弹窗即丢弃——
   服务端也拿不回来，所以「再给我看一次」是不可能的。 */
const genCodes = ref<string[]>([]);
const genOpen = ref(false);

function askRegenCodes() {
  const left = recovery.value?.remaining || 0;
  confirm.value = {
    title: left ? '重新生成恢复码？' : '生成恢复码？',
    message: left
      ? `现有 ${left} 个未使用的恢复码会立即作废，包括你已经打印或存起来的那份。新的一组只在下一步显示一次。`
      : '会生成 10 个一次性码，每一条都能在登录时替代动态码。它们只显示这一次，请存在密码管理器里。',
    confirmText: left ? '重新生成' : '生成',
    danger: !!left,
    run: async () => {
      const res = await api('POST', '/account/recovery-codes', {});
      if (res?.code !== 0) throw new Error(res?.msg);
      const list: string[] = (res.data?.codes || []).map(String);
      if (!list.length) throw new Error('服务端没有返回恢复码');
      genCodes.value = list;
      genOpen.value = true;
      await load();
      toast(`已生成 ${list.length} 个恢复码`);
    },
  };
}

function askRevokeCodes() {
  confirm.value = {
    title: '作废全部恢复码？',
    message: '作废之后，验证器丢了就再也进不来了，除非你手上还有管理员可以重置。建议改成「重新生成」——那会同时给你一组新的。',
    confirmText: '全部作废',
    danger: true,
    run: async () => {
      const res = await api('DELETE', '/account/recovery-codes', {});
      if (res?.code !== 0) throw new Error(res?.msg);
      await load();
      toast(res?.msg || '已作废');
    },
  };
}

function copyGenerated() {
  copyText(genCodes.value.join('\n'), '恢复码已复制');
}
function downloadGenerated() {
  const lines = [
    'dnsmgr Pro 恢复码 · ' + profile.value.username,
    '每一条只能用一次，用后作废。服务端只留哈希，这份文件是唯一副本。',
    '',
    ...genCodes.value.map((c, i) => `${i + 1}. ${c}`),
    '',
    '登录时在动态码输入框里填其中一条即可（两组 5 位，中间的横线可以不输）。',
  ];
  download('dnsmgr-recovery-codes.txt', lines.join('\n'));
  toast('已下载恢复码');
}
function closeGenerated() {
  genOpen.value = false;
  genCodes.value = [];
}

function askRevokeDevice(d: TrustedDevice) {
  confirm.value = {
    title: `撤销「${d.name}」？`,
    // 撤销的是「免动态码」的票，不是登录态：已经登录的会话不受影响，
    // 原来那句「正在进行的操作会立即中断」是错的，会让用户以为会被踢下线
    message: d.current
      ? '撤销后，这台设备下次登录要重新输动态码。当前已登录的会话不受影响，不会掉线。'
      : `撤销后，${d.name} 下次登录要重新输动态码。如果这台设备不是你的，撤销之后建议顺手改一次密码——那会清掉全部可信设备与登录会话。`,
    confirmText: '撤销',
    danger: false,
    run: async () => {
      const res = await api('DELETE', `/account/devices/${d.id}`, {});
      if (res?.code !== 0) throw new Error(res?.msg);
      data.value.devices = data.value.devices.filter((x) => x.id !== d.id);
      toast(d.current ? '已撤销，下次登录要输动态码' : '设备已撤销');
    },
  };
}

function askRevokeAllDevices() {
  const n = devices.value.length;
  if (!n) return;
  confirm.value = {
    title: '撤销全部可信设备？',
    message: `${n} 台设备都会失去「跳过动态码」的资格，之后每次登录都要输一次动态码。已经登录的会话不受影响。`,
    confirmText: '全部撤销',
    danger: true,
    run: async () => {
      const res = await api('DELETE', '/account/devices', {});
      if (res?.code !== 0) throw new Error(res?.msg);
      data.value.devices = [];
      toast(res?.msg || '已撤销全部可信设备');
    },
  };
}

function askRevokeSession(s: Session) {
  confirm.value = {
    title: '退出这个会话？',
    message: `${s.city} · ${s.ip} 上的 ${s.device} 会立即掉线，需要重新登录${s.suspect ? '。这个会话来自新 IP，如果不是你本人登录的，退出后建议顺手改一次密码。' : '。'}`,
    confirmText: '退出会话',
    danger: false,
    run: async () => {
      const res = await api('POST', `/account/sessions/${s.id}/revoke`, {});
      if (res?.code !== 0) throw new Error(res?.msg);
      data.value.sessions = data.value.sessions.filter((x) => x.id !== s.id);
      toast('会话已退出');
    },
  };
}

function askRevokeOthers() {
  const n = otherSessions.value.length;
  if (!n) return;
  confirm.value = {
    title: '退出其他所有会话？',
    message: `除当前设备外的 ${n} 个会话会立即失效。这个动作常用于「怀疑密码泄露」：先断开，再改密码。`,
    confirmText: '全部退出',
    danger: true,
    run: async () => {
      const res = await api('POST', '/account/sessions/revoke-others', {});
      if (res?.code !== 0) throw new Error(res?.msg);
      /* 用服务端返回的条数说话：会话表只认得本版签发过的令牌，
         升级前留下的会话撤不掉，这时候说「已全部退出」就是在骗人。 */
      const removed = Number(res?.data?.removed || 0);
      data.value.sessions = data.value.sessions.filter((s) => s.current);
      toast(removed ? `已退出 ${removed} 个会话` : '没有其他会话需要退出');
    },
  };
}

async function runConfirm() {
  if (!confirm.value || confirmBusy.value) return;
  const fn = confirm.value.run;
  confirmBusy.value = true;
  try {
    await fn();
    confirm.value = null;
  } catch (e: any) {
    // 失败保留确认弹窗，用户可以修正密码/条件后直接重试
    appToast.error(e?.message || '操作失败，请重试');
  } finally {
    confirmBusy.value = false;
  }
}

/* ---------------- 改密码 ---------------- */
const pwdOpen = ref(false);
const pwdBusy = ref(false);
const pwdError = ref('');
const pwd = reactive({ cur: '', next: '', confirm: '' });

const pwdLevel = computed(() => {
  const v = pwd.next;
  if (v.length < 8) return 0;
  let n = 1;
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) n++;
  if (/\d/.test(v)) n++;
  if (/[^\w]/.test(v)) n++;
  if (v.length >= 14) n = Math.min(4, n + 1);
  return Math.min(4, n);
});

function openPwd() {
  pwd.cur = '';
  pwd.next = '';
  pwd.confirm = '';
  pwdError.value = '';
  pwdOpen.value = true;
}

async function savePwd() {
  if (pwdBusy.value) return;
  if (!pwd.cur) {
    pwdError.value = '请输入当前密码';
    return;
  }
  if (pwd.next.length < 10) {
    pwdError.value = '新密码至少 10 位';
    return;
  }
  if (pwd.next !== pwd.confirm) {
    pwdError.value = '两次输入不一致';
    return;
  }
  pwdBusy.value = true;
  try {
    const res = await api('POST', '/account/password', { cur: pwd.cur, next: pwd.next });
    if (res?.code !== 0) throw new Error(res?.msg || '修改失败');
    pwdOpen.value = false;
    /* 服务端改密后会让所有旧令牌失效（含当前这张），并为当前会话补发一张新的。
       不换掉本地令牌，下一次请求就是 401，用户会以为「改密把我踢下线了」。 */
    const fresh = String(res?.data?.token || '');
    if (fresh) setToken(fresh);
    await load();
    toast('密码已修改，其他会话已退出');
  } catch (e: any) {
    pwdError.value = e?.message || '修改失败';
  } finally {
    pwdBusy.value = false;
  }
}

/* ---------------- 其他 ---------------- */

function goCheck(c: { key: string }) {
  if (c.key === 'codes') {
    document.getElementById('ac-codes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (c.key === 'devices') {
    document.getElementById('ac-devices')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (c.key === 'totp') {
    document.getElementById('ac-totp')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function goAudit() {
  router.push({ path: '/v2/audit', query: { kw: profile.value.username } });
}

function nowText() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/account/security', undefined, { cache: false, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    const d = res?.data ?? res;
    if (!d?.profile) throw new Error('安全设置数据格式异常');
    data.value = { ...data.value, ...d };
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新安全设置失败：${e?.message || '当前显示的是上一次的结果'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

onMounted(() => load());
</script>

<style scoped>
/* ---------- 布局 ---------- */
.kpi-na .v {
  color: var(--text-4);
}

.ac-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 330px;
  gap: 16px;
  align-items: start;
}
.ac-main,
.ac-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

/* ---------- 身份 ---------- */
.ac-id {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
}
.ac-avatar {
  width: 52px;
  height: 52px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
  color: var(--accent-ink);
  flex: 0 0 auto;
  box-shadow: 0 10px 26px -14px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.35);
}
.ac-id-txt {
  min-width: 0;
  flex: 1;
}
.ac-name {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.ac-sub {
  font-size: 11.5px;
  color: var(--text-3);
  margin-top: 2px;
}
.ac-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 5px;
}
.ac-meta i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--text-4);
}
.ac-id .btn {
  flex: 0 0 auto;
}

/* ---------- 二次验证 ---------- */
.ac-totp-body {
  display: flex;
  gap: 13px;
  padding: 14px 18px 4px;
}
.ac-shield {
  width: 44px;
  height: 44px;
  border-radius: 13px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 22%, transparent);
  color: var(--accent);
}
.ac-shield.off {
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
  color: var(--warn);
}
.ac-shield svg {
  width: 21px;
  height: 21px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.ac-totp-info {
  min-width: 0;
}
.ac-totp-info p {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-2);
  max-width: 640px;
}
.ac-kv2 {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--text-3);
  font-family: var(--font-mono);
}
.ac-kv2 i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--text-4);
}
.ac-warnline {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 7px;
  font-size: 11px;
  color: var(--warn);
}
.ac-warnline svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.ac-totp-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 18px 14px;
  border-top: 1px solid var(--line);
  margin-top: 12px;
  font-size: 11px;
  color: var(--text-3);
}
.ac-totp-foot b {
  color: var(--text);
  font-family: var(--font-display);
  font-size: 13px;
  margin: 0 1px;
}
.ac-totp-foot .ac-btn-quiet {
  margin-left: auto;
  color: var(--danger);
  border-color: transparent;
  background: transparent;
}
.ac-totp-foot .ac-btn-quiet:hover {
  background: color-mix(in srgb, var(--danger) 9%, transparent);
  border-color: color-mix(in srgb, var(--danger) 24%, transparent);
}

/* ---------- 恢复码 ---------- */
.ac-codes .card-head {
  flex-wrap: wrap;
  row-gap: 8px;
}
.ac-code-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  padding: 6px 18px 4px;
}
.ac-code-grid.tight {
  padding: 0;
  gap: 6px;
}
.ac-code {
  position: relative;
  padding: 9px 8px;
  border: 1px dashed var(--line-2);
  border-radius: 8px;
  background: color-mix(in srgb, var(--text) 3%, transparent);
  text-align: center;
  font-size: 11.5px;
  letter-spacing: 0.06em;
  color: var(--text);
}
.ac-code.used {
  opacity: 0.45;
  border-style: solid;
}
.ac-code.used span {
  text-decoration: line-through;
}
.ac-code em {
  position: absolute;
  right: 4px;
  top: 2px;
  font-style: normal;
  font-size: 8px;
  color: var(--text-4);
}
.ac-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 10px 0 0;
  padding: 0 18px 14px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.ac-note svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}

/* ---------- 设备 / 会话行 ---------- */
.ac-list {
  padding: 4px 0 2px;
}
.ac-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 18px;
  border-top: 1px solid var(--line);
}
.ac-list > .ac-row:first-child {
  border-top: 0;
}
.ac-ico {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text-3);
  flex: 0 0 auto;
}
.ac-ico.current {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent);
}
.ac-ico.suspect {
  background: color-mix(in srgb, var(--warn) 11%, transparent);
  color: var(--warn);
}
.ac-ico svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.ac-row-main {
  min-width: 0;
  flex: 1;
}
.ac-row-title {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--text);
}
.ac-row-sub {
  font-size: 10.5px;
  color: var(--text-4);
  margin-top: 2px;
  font-family: var(--font-mono);
}
.ac-row-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  flex: 0 0 auto;
  font-size: 10px;
  color: var(--text-4);
}
.ac-link {
  border: 0;
  background: transparent;
  font-size: 10.5px;
  cursor: pointer;
  color: var(--text-3);
  padding: 0;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.ac-link.danger {
  color: color-mix(in srgb, var(--danger) 82%, var(--text));
}
.ac-dim {
  font-size: 10px;
  color: var(--text-4);
}

/* ---------- 登录历史 ---------- */
/* 空态：这一页有好几块没有数据源，需要统一的说法，不能各写各的 */
.ac-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 26px 20px;
  text-align: center;
  color: var(--text-3);
  font-size: 11.5px;
  line-height: 1.6;
}
.ac-empty.tight {
  padding: 20px 16px;
}
.ac-empty svg {
  width: 20px;
  height: 20px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.6;
  color: var(--text-4);
}
.ac-empty > div {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-2);
}
.ac-empty span {
  max-width: 46ch;
}
.ac-empty code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
}

/* 评分环下面的说明：分母只有一两项时必须解释，不然 0 分和满分都像在胡说 */
.ac-score-note {
  margin: 2px 0 10px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}

.ac-pwd-note {
  margin: 0 0 10px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-3);
}

.ac-history {
  margin-top: 14px;
}
.ac-h-head,
.ac-h-row {
  display: grid;
  grid-template-columns: 132px 66px 58px 172px minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 10px;
  align-items: center;
  padding: 0 18px;
}
.ac-h-head {
  height: 30px;
  font-size: 9.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-4);
  border-bottom: 1px solid var(--line);
}
.ac-h-row {
  min-height: 38px;
  border-bottom: 1px solid var(--line);
  font-size: 11px;
  color: var(--text-2);
}
.ac-h-row:last-child {
  border-bottom: 0;
}
.ac-h-row.fail {
  background: color-mix(in srgb, var(--danger) 4%, transparent);
}
.ac-h-at {
  font-size: 10.5px;
  color: var(--text-3);
}
.ac-h-row > span:nth-child(2) {
  display: flex;
  align-items: center;
  gap: 5px;
}
.ac-h-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ok);
  flex: 0 0 auto;
}
.ac-h-row.fail .ac-h-dot {
  background: var(--danger);
}
.ac-h-row.fail > span:nth-child(2) {
  color: var(--danger);
}
.ac-h-m {
  color: var(--text-3);
}
.ac-h-row em {
  font-style: normal;
  color: var(--text-4);
  font-size: 10px;
}
.ac-h-b,
.ac-h-n {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ac-h-n {
  color: var(--text-4);
  font-size: 10.5px;
}

/* ---------- 评分 ---------- */
.ac-score {
  padding: 16px 16px 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.ac-ring {
  position: relative;
  width: 96px;
  height: 96px;
}
.ac-ring svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}
.ac-ring-bg {
  fill: none;
  stroke: color-mix(in srgb, var(--text) 8%, transparent);
  stroke-width: 7;
}
.ac-ring-fg {
  fill: none;
  stroke: var(--accent);
  stroke-width: 7;
  stroke-linecap: round;
  transition: stroke-dashoffset 600ms var(--ease);
  filter: drop-shadow(0 0 6px color-mix(in srgb, var(--accent) 45%, transparent));
}
.ac-ring-txt {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 2px;
  padding-top: 33px;
}
.ac-ring-txt b {
  font-family: var(--font-display);
  font-size: 27px;
  font-weight: 600;
  letter-spacing: -0.03em;
}
.ac-ring-txt span {
  font-size: 10px;
  color: var(--text-3);
}
.ac-score-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-top: 6px;
}
.ac-score-head b {
  font-size: 12px;
  color: var(--text-2);
}
.ac-score-head span {
  font-size: 10.5px;
  color: var(--text-4);
}
.ac-checks {
  width: 100%;
  margin-top: 12px;
  border-top: 1px solid var(--line);
}
.ac-check {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}
.ac-check-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ok);
  flex: 0 0 auto;
  margin-top: 4px;
}
.ac-check.warn .ac-check-dot {
  background: var(--warn);
}
.ac-check.off .ac-check-dot {
  background: var(--text-4);
}
.ac-check-txt {
  min-width: 0;
  flex: 1;
}
.ac-check-txt b {
  display: block;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-2);
}
.ac-check-txt em {
  display: block;
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  margin-top: 1px;
  line-height: 1.4;
}
.ac-check-p {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  flex: 0 0 auto;
  margin-top: 2px;
}
.ac-check.warn .ac-check-p {
  color: var(--warn);
}
.ac-score .btn {
  margin-top: 12px;
}

/* ---------- 密码 / SSO ---------- */
.ac-pwd-body {
  padding: 10px 16px 14px;
}
.ac-pwd-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 5px 0;
  font-size: 11px;
  color: var(--text-4);
}
.ac-pwd-row b {
  color: var(--text-2);
  font-weight: 500;
  font-size: 11.5px;
}
.ac-pwd-row b.ok {
  color: var(--ok);
}
.ac-pwd-body .btn {
  margin-top: 9px;
}
.ac-sso .card-head {
  padding-bottom: 4px;
}
.ac-sso .card-head .chip {
  margin-left: auto;
}
.ac-sso-body {
  padding: 4px 16px 12px;
}
.ac-sso-body p {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.ac-sso-prov {
  margin-top: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px dashed var(--line-2);
  font-size: 10.5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}

/* ---------- 绑定向导 ---------- */
.ac-steps {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 16px;
}
.ac-step {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
  color: var(--text-4);
  padding-bottom: 7px;
  border-bottom: 1px solid var(--line);
}
.ac-step i {
  width: 17px;
  height: 17px;
  border-radius: 50%;
  border: 1px solid var(--line-2);
  display: grid;
  place-items: center;
  font-style: normal;
  font-size: 9.5px;
  flex: 0 0 auto;
}
.ac-step.on {
  color: var(--text);
  border-bottom-color: var(--accent);
}
.ac-step.on i {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}
.ac-step.done {
  color: var(--text-3);
  border-bottom-color: color-mix(in srgb, var(--accent) 30%, transparent);
}
.ac-step.done i {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}
.ac-bind-lead {
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-2);
}
.ac-qr-wrap {
  display: flex;
  gap: 16px;
  align-items: center;
}
.ac-qr {
  width: 168px;
  height: 168px;
  border-radius: 10px;
  flex: 0 0 auto;
  box-shadow: 0 8px 30px -18px rgba(0, 0, 0, 0.8);
  background: #fff;
  overflow: hidden;
  display: grid;
  place-items: center;
}
/* 二维码按像素网格生成，放大时不要插值糊掉边缘 */
.ac-qr img {
  width: 100%;
  height: 100%;
  display: block;
  image-rendering: pixelated;
}
.ac-qr-wait {
  font-size: 11px;
  line-height: 1.6;
  color: #5b6472;
  text-align: center;
  padding: 0 12px;
}
.ac-qr-wait.err {
  color: #9b2c2c;
}
.ac-bind-pwd {
  margin-top: 12px;
}
.ac-qr-side {
  min-width: 0;
}
.ac-secret-label {
  font-size: 10px;
  color: var(--text-4);
}
.ac-secret {
  margin: 4px 0 7px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 12px;
  /* 32 位密钥 + 7 个分组空格，字号再大一点就会折成两行，
     第二行只剩 4 个字符，看起来像被截断了 */
  letter-spacing: 0.02em;
  color: var(--text);
}
.ac-secret-tip {
  margin-top: 8px;
  font-size: 10px;
  color: var(--text-4);
  line-height: 1.5;
}
.ac-digit-row {
  display: flex;
  gap: 9px;
  justify-content: center;
  margin: 8px 0 10px;
}
.ac-digit {
  width: 48px;
  height: 56px;
  text-align: center;
  font-family: var(--font-display);
  font-size: 22px;
  color: var(--text);
  background: var(--surface-2);
  border: 1px solid var(--line-2);
  border-radius: 10px;
  outline: none;
  transition: border-color var(--dur-1), box-shadow var(--dur-1);
}
.ac-digit:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}
.ac-digit-tip {
  text-align: center;
  font-size: 10.5px;
  color: var(--text-4);
}
.ac-note-inline {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.ac-note-inline svg {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
}
.ac-err {
  margin-top: 8px;
  font-size: 11px;
  color: var(--danger);
}
.ac-bind3 .ac-code-grid {
  margin-top: 4px;
}
.ac-bind3-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

/* ---------- 恢复码 ---------- */
/* 状态格：只显示序号与「用没用过」。码本身服务端没有，界面上也就不该有。 */
.ac-code-status .ac-code {
  border-style: solid;
  border-color: var(--line);
  background: transparent;
  padding: 10px 8px 9px;
}
.ac-code-status .ac-code span {
  font-size: 13px;
  letter-spacing: 0.08em;
  color: var(--text-3);
}
.ac-code-status .ac-code em {
  position: static;
  display: block;
  margin-top: 3px;
  font-size: 9px;
  color: var(--text-4);
}
.ac-code-status .ac-code.used span {
  text-decoration: none;
  color: var(--text-4);
}

.ac-gen-warn {
  display: flex;
  gap: 9px;
  align-items: flex-start;
  padding: 10px 12px;
  margin-bottom: 14px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--warn) 32%, transparent);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-2);
}
.ac-gen-warn svg {
  width: 16px;
  height: 16px;
  flex: none;
  margin-top: 2px;
  color: var(--warn);
}

.ac-code-grid.gen {
  padding: 0;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.ac-code-grid.gen .ac-code {
  border-style: solid;
  border-color: var(--line-2);
  background: color-mix(in srgb, var(--text) 4%, transparent);
  padding: 12px 10px;
  font-size: 13.5px;
  letter-spacing: 0.14em;
}

/* ---------- 改密码 ---------- */
.ac-field {
  margin-bottom: 12px;
}
.ac-field label {
  display: block;
  font-size: 11px;
  color: var(--text-3);
  margin-bottom: 5px;
}
.ac-input {
  width: 100%;
  height: 36px;
  padding: 0 11px;
  border-radius: 9px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  outline: none;
}
.ac-input:focus {
  border-color: color-mix(in srgb, var(--accent) 50%, transparent);
}
.ac-strength {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 7px;
}
.ac-strength i {
  height: 3px;
  flex: 1;
  border-radius: 2px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
}
.ac-strength i.on {
  background: var(--accent);
}
.ac-strength span {
  font-size: 9.5px;
  color: var(--text-4);
  margin-left: 5px;
  white-space: nowrap;
}

/* ---------- KPI ---------- */
.kpi-warn {
  border-color: color-mix(in srgb, var(--warn) 24%, transparent);
  background: linear-gradient(150deg, color-mix(in srgb, var(--warn) 7%, var(--surface)), var(--surface) 60%);
}
.kpi-warn .v {
  color: var(--warn);
}

/* ---------- 首次加载镜像骨架 ---------- */
.ac-m-kl, .ac-m-kv, .ac-m-kd, .ac-m-ava, .ac-m-name, .ac-m-sub, .ac-m-meta,
.ac-m-smbtn, .ac-m-chip, .ac-m-shield, .ac-m-line, .ac-m-kv2, .ac-m-code,
.ac-m-ico, .ac-m-rowt, .ac-m-rows, .ac-m-rowd, .ac-m-ring, .ac-m-scoreline,
.ac-m-checkn, .ac-m-checkd, .ac-m-checkp, .ac-m-blockbtn,
.ac-m-hat, .ac-m-hres, .ac-m-hm, .ac-m-hip, .ac-m-hbr, .ac-m-hnote {
  display: block;
}
.ac-m-kl { width: 62px; height: 9px; }
.ac-m-kv { width: 92px; height: 24px; margin-top: 4px; }
.ac-m-kd { width: 74%; height: 9px; margin-top: 6px; }
.ac-m-ava { background: color-mix(in srgb, var(--text) 7%, transparent); box-shadow: none; flex: 0 0 auto; }
.ac-m-name { width: 96px; height: 16px; }
.ac-m-sub { width: 152px; height: 10px; margin-top: 8px; }
.ac-m-meta { width: 62%; height: 9px; margin-top: 8px; }
.ac-m-smbtn { width: 74px; height: 28px; border-radius: 8px; flex: 0 0 auto; }
.ac-m-chip { width: 46px; height: 18px; border-radius: 999px; flex: 0 0 auto; }
.ac-m-shield { background: color-mix(in srgb, var(--text) 6%, transparent); border-color: transparent; color: transparent; }
.ac-shield.ac-m-shield { flex: 0 0 auto; }
.ac-m-line { width: 88%; height: 11px; }
.ac-m-line.short { width: 58%; }
.ac-m-kv2 { width: 44%; height: 9px; margin-top: 10px; }
.ac-m-code { height: 32px; border-radius: 8px; }
.ac-totp-foot .ac-m-smbtn { margin-left: auto; }
.ac-row--mirror { pointer-events: none; }
.ac-m-ico { background: color-mix(in srgb, var(--text) 6%, transparent); }
.ac-m-rowt { width: 118px; height: 12px; }
.ac-m-rows { width: 68%; height: 9px; margin-top: 6px; }
.ac-m-rowd { width: 42px; height: 10px; }
.ac-m-ring { width: 88px; height: 88px; border-radius: 50%; }
.ac-m-scoreline { width: 96px; height: 12px; margin: 10px auto 0; }
.ac-check--mirror { pointer-events: none; }
.ac-check--mirror .ac-check-dot { background: color-mix(in srgb, var(--text) 8%, transparent); }
.ac-check--mirror .ac-check-txt { flex: 1; }
.ac-m-checkn { width: 62px; height: 11px; }
.ac-m-checkd { width: 86%; height: 9px; margin-top: 5px; }
.ac-m-checkp { width: 30px; height: 9px; }
.ac-m-blockbtn { width: 100%; height: 30px; border-radius: 8px; }
.ac-history.ac-history { overflow: hidden; }
.ac-h-row--mirror { pointer-events: none; }
.ac-m-hat { width: 82%; height: 10px; }
.ac-m-hres { width: 34px; height: 10px; }
.ac-m-hm { width: 40px; height: 10px; }
.ac-m-hip { width: 70%; height: 10px; }
.ac-m-hbr { width: 76%; height: 10px; }
.ac-m-hnote { width: 56%; height: 10px; }
.ac-loaderr { padding: 44px 20px; }
.ac-loaderr > svg { width: 26px; height: 26px; stroke: var(--text-3); fill: none; stroke-width: 1.6; }

/* ---------- 响应式 ---------- */
@media (max-width: 1240px) {
  .ac-grid {
    grid-template-columns: 1fr;
  }
  .ac-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    align-items: start;
  }
  .ac-score {
    grid-column: 1 / -1;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px;
  }
  .ac-score .ac-checks {
    flex: 1 1 480px;
    margin-top: 0;
    border-top: 0;
  }
  .ac-score .btn {
    margin-top: 0;
  }
  .ac-score-head {
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    margin-top: 0;
  }
}
@media (max-width: 1180px) {
  .ac-side {
    grid-template-columns: 1fr;
  }
  .ac-score {
    flex-direction: column;
    align-items: center;
  }
  .ac-score .ac-checks {
    /* 竖向排列时 flex-basis 会变成高度，必须清掉 */
    flex: 0 0 auto;
    width: 100%;
  }
  .ac-h-head {
    display: none;
  }
  .ac-h-row {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 3px 10px;
    padding: 9px 16px;
    align-items: baseline;
  }
  .ac-h-row > *:nth-child(1) {
    grid-column: 1;
    grid-row: 1;
    font-size: 10.5px;
    white-space: nowrap;
  }
  .ac-h-row > *:nth-child(2) {
    grid-column: 2;
    grid-row: 1;
    justify-self: end;
  }
  .ac-h-row > *:nth-child(3) {
    grid-column: 1;
    grid-row: 2;
    font-size: 10px;
    color: var(--text-4);
  }
  .ac-h-row > *:nth-child(4) {
    grid-column: 2;
    grid-row: 2;
    justify-self: end;
    font-size: 10px;
    color: var(--text-3);
  }
  .ac-h-row > *:nth-child(5) {
    display: none;
  }
  .ac-h-row > *:nth-child(6) {
    grid-column: 1 / -1;
    grid-row: 3;
    font-size: 10px;
    color: var(--text-4);
    white-space: normal;
  }
  .ac-h-row > *:nth-child(6).empty {
    display: none;
  }
}
@media (max-width: 760px) {
  .ac-qr-wrap {
    flex-direction: column;
    align-items: flex-start;
  }
  .ac-qr {
    width: 140px;
    height: 140px;
  }
  .ac-code-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 6px 15px 4px;
  }
  .ac-totp-body,
  .ac-totp-foot,
  .ac-row,
  .ac-h-row {
    padding-left: 15px;
    padding-right: 15px;
  }
  .ac-totp-foot {
    flex-wrap: wrap;
  }
  .ac-totp-foot .ac-btn-quiet {
    margin-left: 0;
  }
  .ac-id {
    flex-wrap: wrap;
  }
  .ac-id .btn {
    width: 100%;
  }
  .ac-digit {
    width: 42px;
    height: 50px;
  }
}
@media (max-width: 600px) {
  .wide-only {
    display: none;
  }
  .ac-meta {
    gap: 5px;
  }
  .ac-digit-row {
    gap: 6px;
  }
  .ac-digit {
    width: 38px;
    height: 46px;
    font-size: 19px;
  }
  .ac-codes .card-head .right {
    width: 100%;
    margin-left: 0;
    flex-wrap: wrap;
  }
  .ac-steps .ac-step span {
    display: none;
  }
}
</style>
