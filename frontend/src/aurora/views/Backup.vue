<template>
  <section class="view is-active">
    <TopProgress :active="loading && loadedOnce" />
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />系统 / 备份与恢复</div>
        <h1>备份与恢复</h1>
        <p>
          备份的价值不在导出成功，而在能不能恢复。<b style="color: var(--text)">恢复前先把归档解密校验、逐表看清会写入多少行</b>，
          再决定按不按下去。
        </p>
      </div>
      <div class="page-actions">
        <AButton :loading="loading" :disabled="loading" @click="load(true)">
          <RefreshOutline />{{ loading && loadedOnce ? '刷新中…' : '刷新' }}
        </AButton>
        <AButton variant="primary" :disabled="firstLoading || loadFailed" @click="openExport">
          <ArchiveOutline />立即备份
        </AButton>
      </div>
    </div>

    <div v-if="data?.restore.maintenance" class="bk-maint">
      <WarningOutline />
      <div>
        <b>系统处于维护模式</b>
        <span>{{ data.restore.message || '恢复未完成，写入请求会被拒绝' }}</span>
      </div>
      <AButton size="sm" :loading="exiting" :disabled="data.restore.running || exiting" @click="exitMaint">
        {{ exiting ? '处理中…' : '退出维护模式' }}
      </AButton>
    </div>
    <div v-else-if="data?.restore.stage === 'failed' && !data.restore.ok" class="bk-maint soft">
      <WarningOutline />
      <div>
        <b>上次恢复失败</b>
        <span>{{ data.restore.message || '未写入任何数据' }}</span>
      </div>
    </div>

    <div v-if="firstLoading" class="kpi-row" aria-busy="true" aria-label="正在加载备份与恢复统计">
      <div v-for="n in 4" :key="n" class="kpi">
        <div class="l"><span class="sk-b bk-m-kl" /></div>
        <div class="v tnum"><span class="sk-b bk-m-kv" /></div>
        <div class="d"><span class="sk-b bk-m-kd" /></div>
      </div>
    </div>
    <div v-else-if="!loadFailed" class="kpi-row">
      <div class="kpi accent">
        <div class="l"><CheckmarkCircleOutline />最近成功</div>
        <div class="v tnum">{{ kpi.lastAt ? dayWord(kpi.lastAt) : '—' }} <small>{{ kpi.lastTime }}</small></div>
        <div class="d">{{ kpi.lastAt ? `${fmtSize(kpi.lastSize)} · 用时 ${kpi.lastCost}` : '还没有成功的整站备份' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />下次计划</div>
        <div class="v tnum">{{ kpi.nextTime }}</div>
        <div class="d">{{ kpi.nextText }}<span v-if="enabledSchedules" class="wide-only"> · {{ enabledSchedules }} 个启用中</span></div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': data && !data.key.configured }">
        <div class="l"><LockClosedOutline />加密密钥</div>
        <div class="v tnum">{{ data?.key.configured ? '已就绪' : '未设置' }}</div>
        <div class="d">{{ data?.key.managedByEnv ? '由环境变量托管' : data?.key.configured ? '轮换后旧备份仍可解密' : '首次备份前需生成' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><ArchiveOutline />可恢复点</div>
        <div class="v tnum">{{ kpi.recoverable }}<small> 份</small></div>
        <div class="d">{{ kpi.earliest ? `最远可回到 ${splitAt(kpi.earliest).day}` : '还没有可恢复点' }}{{ kpi.failed ? ` · ${kpi.failed} 份失败` : '' }}</div>
      </div>
    </div>

    <template v-if="firstLoading">
      <div class="bk-grid" aria-busy="true" aria-label="正在加载备份与恢复数据">
        <div class="bk-main">
          <div class="card jb-card">
            <div class="card-head">
              <h3>备份作业</h3>
              <span class="sub">正在读取最近的整站备份</span>
              <div class="right"><span class="sk-b bk-m-chip" /></div>
            </div>
            <div class="jb-head">
              <span>时间</span><span>方式</span><span>大小</span><span>目标</span>
              <span class="h-costcol">耗时</span><span>状态</span><span />
            </div>
            <div v-for="n in 4" :key="n" class="jb-row jb-row--mirror">
              <span class="jb-at"><span class="sk-b bk-m-jday" /><span class="sk-b bk-m-jtime" /></span>
              <span class="jb-scope"><span class="sk-b bk-m-jchip" /><span class="sk-b bk-m-jnote" /></span>
              <span class="jb-size"><span class="sk-b bk-m-jsize" /><i class="sk-b bk-m-jbar" :class="{ short: n > 2 }" /></span>
              <span class="jb-target"><span class="sk-b bk-m-jtarget" /></span>
              <span class="jb-cost"><span class="sk-b bk-m-jcost" /></span>
              <span class="jb-status"><span class="sk-b bk-m-jstatus" /></span>
              <span class="jb-act"><span class="sk-b bk-m-jact" /></span>
            </div>
            <span class="sk-b bk-m-jnoteline" />
          </div>

          <div class="card rs-card">
            <div class="card-head">
              <h3>校验与恢复</h3>
              <span class="sub">正在读取可恢复点与校验能力</span>
            </div>
            <div v-for="n in 3" :key="n" class="rs-step rs-step--mirror">
              <span class="rs-n">{{ n }}</span>
              <div class="rs-body">
                <span class="sk-b bk-m-rst" />
                <span class="sk-b bk-m-rsline" :class="{ short: n > 1 }" />
                <span class="sk-b bk-m-rsline" :class="{ short: n > 1 }" />
              </div>
            </div>
          </div>
        </div>

        <aside class="bk-side">
          <div class="card ds-card">
            <div class="card-head"><h3>存储目标</h3><span class="sub">正在读取远程目标</span></div>
            <div v-for="n in 2" :key="n" class="ds ds--mirror">
              <div class="ds-top">
                <i class="bk-dot" />
                <span class="sk-b bk-m-dsname" />
                <span class="sk-b bk-m-dschip" />
              </div>
              <span class="sk-b bk-m-dsurl" />
              <div class="ds-foot">
                <span class="sk-b bk-m-dsmeta" />
                <span class="sk-b bk-m-dsact" />
              </div>
            </div>
          </div>
          <div class="card sc-card">
            <div class="card-head"><h3>计划</h3><span class="sub">正在读取备份计划</span></div>
            <div v-for="n in 2" :key="n" class="sc-row sc-row--mirror">
              <div class="sc-info">
                <span class="sk-b bk-m-scname" />
                <span class="sk-b bk-m-scline" />
                <span class="sk-b bk-m-scline short" />
              </div>
              <div class="sc-side"><span class="sk-b bk-m-sctgl" /></div>
            </div>
          </div>
          <div class="card key-card">
            <div class="card-head"><h3>加密密钥</h3><span class="sub">文件 + 密钥，缺一不可</span></div>
            <div class="key-state"><i class="bk-dot" /><span class="sk-b bk-m-keystate" /></div>
            <span class="sk-b bk-m-keymeta" />
            <span class="sk-b bk-m-keybtn" />
          </div>
        </aside>
      </div>
    </template>

    <div v-else-if="loadFailed" class="card empty-state bk-loaderr">
      <ArchiveOutline />
      <b>备份与恢复数据加载失败</b>
      <span>没有取到备份作业、存储目标、备份计划与密钥状态；此时不显示可触发的恢复入口，请检查服务后重试。</span>
      <AButton variant="primary" size="sm" style="margin-top: 10px" :loading="loading" :disabled="loading" @click="load(true)">
        <RefreshOutline />重新加载
      </AButton>
    </div>

    <template v-else>
    <div class="bk-grid">
      <div class="bk-main">
        <!-- 备份作业 -->
        <div class="card jb-card">
          <div class="card-head">
            <h3>备份作业</h3>
            <span class="sub">最近 {{ jobs.length }} 份整站备份 · 按时间倒序</span>
            <div class="right">
              <span v-if="kpi.failed" class="chip warn"><i class="g" />{{ kpi.failed }} 次失败</span>
              <span v-else class="chip ok"><i class="g" />全部成功</span>
            </div>
          </div>

          <div class="jb-head">
            <span>时间</span>
            <span>方式</span>
            <span>大小</span>
            <span>目标</span>
            <span class="h-costcol">耗时</span>
            <span>状态</span>
            <span />
          </div>

          <div v-if="!jobs.length" class="empty-state sm">
            <ArchiveOutline />
            <b>还没有整站备份</b>
            <span>点右上角「立即备份」，归档会加密写到本地备份目录。</span>
          </div>
          <template v-else>
            <div v-for="j in jobs" :key="j.id" class="jb-row" :class="j.status">
              <span class="jb-at">
                <b>{{ splitAt(j.created_at).day }}</b>
                <em>{{ splitAt(j.created_at).time }}</em>
              </span>
              <span class="jb-scope">
                <span class="chip" :class="kindMeta(j.kind).tone">{{ kindMeta(j.kind).label }}</span>
                <em>{{ j.include_logs ? '含日志' : '不含日志' }}</em>
              </span>
              <span class="jb-size">
                <span class="jb-num">
                  <b class="tnum">{{ fmtSize(j.file_size) }}</b>
                </span>
                <i v-if="j.file_size" class="jb-bar"><em :style="{ width: jobSizePct(j, maxSize) + '%' }" /></i>
              </span>
              <span class="jb-target"><i class="jb-dot" :class="jobTargetType(j)" />{{ jobTargetName(j, dests) }}</span>
              <span class="jb-cost tnum">{{ elapsedText(j) }}</span>
              <span class="jb-status">
                <span class="chip" :class="jobStatusMeta(j.status).tone">
                  <i v-if="j.status === 'success'" class="g" />{{ jobStatusMeta(j.status).label }}
                </span>
              </span>
              <span class="jb-act">
                <button v-if="j.status === 'success' && j.file_name" class="linkbtn" :disabled="phase === 'verifying'" @click="selectJob(j)">恢复</button>
                <button
                  v-if="j.status === 'success' && j.file_name"
                  class="linkbtn"
                  :class="{ 'is-busy': downloadingId === j.id }"
                  :disabled="downloadingId === j.id"
                  :aria-busy="downloadingId === j.id ? 'true' : undefined"
                  @click="download(j)"
                >
                  <DownloadOutline />下载
                </button>
                <button class="linkbtn danger" :disabled="actBusy" @click="ask({ kind: 'deleteJob', job: j })">删除</button>
              </span>
              <p v-if="j.error" class="jb-err"><WarningOutline />{{ j.error }}</p>
            </div>
          </template>

          <p class="jb-note">
            <DocumentTextOutline />
            手动备份默认保留 10 份 / 30 天，计划备份按各自的份数与天数清理，恢复前自动快照保留 5 份 / 14 天；保留策略与频控由服务端执行。
          </p>
        </div>

        <!-- 校验与恢复 -->
        <div ref="rsEl" class="card rs-card">
          <div class="card-head">
            <h3>校验与恢复</h3>
            <span class="sub">先解密校验、看清每张表多少行，再决定按不按下去</span>
            <div class="right">
              <span v-if="phase === 'done'" class="chip ok"><i class="g" />恢复完成</span>
              <span v-else-if="phase === 'verifying'" class="chip info"><i class="g" />校验中</span>
              <span v-else-if="phase === 'ready' && checkRes" class="chip ok"><i class="g" />校验通过</span>
            </div>
          </div>

          <!-- 第一步 -->
          <div class="rs-step" :class="{ on: selJobId !== null || !!upFile }">
            <span class="rs-n">1</span>
            <div class="rs-body">
              <div class="rs-t">
                选择还原点
                <em>只列成功的整站备份</em>
                <button class="rs-up" :disabled="phase === 'verifying'" @click="fileEl?.click()"><CloudUploadOutline />从文件恢复</button>
              </div>
              <div class="rs-points">
                <button
                  v-for="p in recoverable"
                  :key="p.id"
                  class="rp"
                  :class="{ on: selJobId === p.id && !upFile, 'is-busy': phase === 'verifying' && selJobId === p.id && !upFile }"
                  :disabled="phase === 'verifying' || phase === 'running'"
                  :aria-busy="phase === 'verifying' && selJobId === p.id && !upFile ? 'true' : undefined"
                  @click="selectJob(p)"
                >
                  <b>{{ splitAt(p.created_at).day }}</b>
                  <em>{{ splitAt(p.created_at).time }} · {{ shortSize(p.file_size) }}</em>
                  <i v-if="selJobId === p.id && !upFile" class="rp-on"><CheckmarkCircleOutline /></i>
                </button>
                <input ref="fileEl" type="file" accept=".dnsmgrbk" class="hidden" @change="onFile" />
              </div>
              <div v-if="!recoverable.length && !upFile" class="rs-hint">还没有成功的整站备份，可以先点右上角「立即备份」。</div>
              <div v-if="upFile" class="rs-file">
                <CloudUploadOutline />
                <b>{{ upFile.name }}</b>
                <em>{{ fmtSize(upFile.size) }}</em>
                <button class="linkbtn" @click="clearUpload">移除</button>
              </div>
              <div v-if="upFile" class="rs-key" :class="{ need: keyNeeded }">
                <div class="rs-key-h">
                  <KeyOutline />
                  <b>归档密钥</b>
                  <em v-if="keyNeeded">该归档来自其他站点，请填写导出站点的备份密钥</em>
                  <em v-else>只恢复其他站点导出的归档时需要填写</em>
                </div>
                <div class="rs-key-row">
                  <input
                    v-model.trim="archiveKey"
                    type="password"
                    autocomplete="off"
                    placeholder="源站点「备份与恢复 → 加密密钥 → 查看密钥」中的密钥"
                    @keyup.enter="reverifyFile"
                  />
                  <AButton
                    size="sm"
                    :loading="phase === 'verifying'"
                    :disabled="phase === 'verifying' || !archiveKey"
                    @click="reverifyFile"
                  >
                    用此密钥校验
                  </AButton>
                </div>
                <p v-if="keyErr" class="rs-key-err"><WarningOutline />{{ keyErr }}</p>
              </div>
            </div>
          </div>

          <!-- 第二步 -->
          <div class="rs-step" :class="{ on: phase === 'ready' || phase === 'running' || phase === 'done', locked: phase === 'idle' || phase === 'verifying' }">
            <span class="rs-n">2</span>
            <div class="rs-body">
              <div class="rs-t">
                归档清单
                <em>逐表 dryRun · 只读归档，不写当前库</em>
              </div>

              <div v-if="phase === 'verifying'" class="rs-loading">
                <i class="spin" />正在读取归档、校验密钥与校验和…
              </div>

              <template v-else-if="checkRes && (phase === 'ready' || phase === 'running' || phase === 'done')">
                <div class="vf-meta">
                  <span class="chip ok"><i class="g" />密钥与校验通过</span>
                  <span class="vf-name" :title="checkRes.fileName">{{ checkRes.fileName }}</span>
                  <span>{{ fmtSize(checkRes.size) }}</span>
                  <span v-if="checkRes.archiveCreatedAt">归档创建 {{ checkRes.archiveCreatedAt.slice(0, 16) }}</span>
                  <span v-if="checkRes.appVersion">v{{ checkRes.appVersion }}</span>
                </div>
                <div v-if="checkRes.scope !== 'site'" class="rs-warn">
                  <WarningOutline />
                  <div>归档范围是「{{ checkRes.scope }}」，本页只支持恢复整站（site）备份。</div>
                </div>
                <div class="mani">
                  <div><b class="tnum">{{ checkRes.totalRows.toLocaleString('en-US') }}</b><span>归档总行数</span></div>
                  <div><b class="tnum">{{ checkSummary.nonEmpty }}</b><span>有数据的表</span></div>
                  <div><b class="tnum">{{ checkRes.tableCount }}</b><span>归档表数</span></div>
                  <div><b class="tnum">{{ fmtSize(checkRes.size) }}</b><span>归档大小</span></div>
                </div>
                <div v-if="tableRows.length" class="vt-grid">
                  <div v-for="t in tableRows" :key="t.name" class="vt" :title="t.name">
                    <span>{{ t.label }}</span>
                    <b class="tnum">{{ t.rows.toLocaleString('en-US') }}</b>
                  </div>
                </div>
                <div v-if="checkRes.warnings.length" class="rs-warn">
                  <WarningOutline />
                  <div>
                    <b>预检提示</b>
                    <p v-for="(w, i) in checkRes.warnings" :key="i">{{ w }}</p>
                  </div>
                </div>
              </template>

              <div v-else class="rs-hint">选一个还原点或上传备份文件后，这里会列出归档里的表与行数。</div>
            </div>
          </div>

          <!-- 第三步 -->
          <div class="rs-step" :class="{ on: phase === 'running' || phase === 'done', locked: phase !== 'ready' && phase !== 'running' && phase !== 'done' }">
            <span class="rs-n">3</span>
            <div class="rs-body">
              <div class="rs-t">
                执行
                <em>写入期间进入维护模式，完成后自动退出</em>
              </div>

              <template v-if="phase === 'ready' && checkRes">
                <div class="rs-modes">
                  <button
                    v-for="m in MODES"
                    :key="m"
                    class="rs-mode"
                    :class="{ on: mode === m }"
                    :disabled="checkRes.scope !== 'site'"
                    @click="mode = m"
                  >
                    <b>{{ MODE_META[m].label }}</b>
                    <em>{{ MODE_META[m].desc }}</em>
                  </button>
                </div>
                <div class="rs-gate">
                  <label v-if="needConfirm" class="rs-field" :class="{ bad: !!confirmTxt && confirmTxt !== needConfirm }">
                    <span>输入 {{ needConfirm }} 确认</span>
                    <input v-model="confirmTxt" :placeholder="needConfirm" autocomplete="off" />
                  </label>
                  <label class="rs-field">
                    <span>登录密码</span>
                    <input v-model="pwd" type="password" placeholder="恢复会重建账号与凭据" autocomplete="new-password" />
                  </label>
                  <AButton variant="primary" class="rs-go" :loading="restoring" :disabled="!gateOk || restoring" @click="doRestore">
                    <PlayOutline />{{ restoring ? '恢复中…' : mode === 'replace' ? '开始恢复' : '开始合并导入' }}
                  </AButton>
                </div>
                <p class="rs-gate-hint">{{ gateHint }}</p>
                <div v-if="errMsg" class="fld-err">{{ errMsg }}</div>
              </template>

              <div v-else-if="phase === 'running'" class="rs-run">
                <div class="rs-run-t">
                  <span>{{ stageLabel(runStage) }}</span>
                  <b class="tnum">{{ Math.round(runProgress) }}%</b>
                </div>
                <i class="rs-bar"><em :style="{ width: runProgress + '%' }" /></i>
                <p class="rs-run-msg">{{ runMsg || '准备中…' }}</p>
              </div>

              <div v-else-if="phase === 'done' && done" class="rs-done">
                <div class="rs-done-h">
                  <CheckmarkCircleOutline />{{ done.fromFile ? '导入完成' : '恢复完成' }}
                  <em v-if="done.snapshot"> · 快照 {{ done.snapshot }}</em>
                </div>
                <div class="rs-done-g">
                  <div><span>写入行数</span><b class="tnum">{{ done.rows.toLocaleString('en-US') }}</b></div>
                  <div><span>涉及表</span><b class="tnum">{{ done.tables }}</b></div>
                  <div><span>方式</span><b>{{ done.mode === 'replace' ? '整站替换' : '合并导入' }}</b></div>
                  <div><span>来源</span><b>{{ done.fromFile ? '上传文件' : '备份目录' }}</b></div>
                </div>
                <p class="rs-done-n">
                  {{ done.sessionInvalid ? '替换恢复会让全部登录会话失效，请重新登录后继续。' : '合并导入不会让登录会话失效，可以刷新列表查看结果。' }}
                </p>
                <div class="rs-done-a">
                  <AButton v-if="done.sessionInvalid" variant="primary" @click="goLogin">重新登录</AButton>
                  <button v-else class="linkbtn" @click="finishReset">刷新列表</button>
                  <button class="linkbtn" @click="gotoAudit">在审计日志里查看</button>
                </div>
              </div>

              <div v-else class="rs-hint">归档校验通过后再解锁这一步。</div>
            </div>
          </div>
        </div>
      </div>

      <aside class="bk-side">
        <!-- 存储目标 -->
        <div class="card ds-card">
          <div class="card-head">
            <h3>存储目标</h3>
            <span class="sub">{{ dests.length }} 个</span>
            <div class="right">
              <button class="linkbtn" @click="openDest()"><AddOutline />新增</button>
            </div>
          </div>
          <div v-if="!dests.length" class="ds-empty">还没有远端目标。备份默认写到本地备份目录；要异地副本可新增 WebDAV 或 S3。</div>
          <div v-for="d in dests" :key="d.id" class="ds" :class="destState(d)">
            <div class="ds-top">
              <i class="bk-dot" :class="destState(d)" />
              <b>{{ d.name }}</b>
              <span class="chip" :class="destMeta(d.type).tone">{{ destMeta(d.type).label }}</span>
            </div>
            <code class="ds-url" :title="destEndpoint(d)">{{ destEndpoint(d) || '—' }}</code>
            <div class="ds-foot">
              <em>{{ d.last_test_at ? `${relTime(d.last_test_at)} · ${destStateMeta(destState(d)).label}` : destStateMeta(destState(d)).label }}</em>
              <span class="ds-acts">
                <button
                  class="linkbtn"
                  :class="{ 'is-busy': actBusy && act?.kind === 'testDest' && act.dest.id === d.id }"
                  :disabled="actBusy"
                  @click="ask({ kind: 'testDest', dest: d })"
                >
                  测试连接
                </button>
                <button class="linkbtn" @click="openDest(d)">编辑</button>
                <button class="linkbtn danger" @click="ask({ kind: 'deleteDest', dest: d })">删除</button>
              </span>
            </div>
            <p v-if="d.last_test_msg && Number(d.last_test_ok) !== 1" class="ds-note">{{ d.last_test_msg }}</p>
          </div>
        </div>

        <!-- 计划 -->
        <div class="card sc-card">
          <div class="card-head">
            <h3>计划</h3>
            <span class="sub">{{ schedules.length }} 个</span>
            <div class="right">
              <button class="linkbtn" @click="openSched()"><AddOutline />新增</button>
            </div>
          </div>
          <div v-if="!schedules.length" class="ds-empty">还没有自动备份计划。</div>
          <div v-for="s in schedules" :key="s.id" class="sc-row">
            <div class="sc-info">
              <button type="button" class="editable" @click="openSched(s)">{{ s.name }}</button>
              <em>{{ schedFreq(s) }} {{ schedAt(s) }} · {{ schedRetention(s) }}{{ s.dest_id ? ' · 异地' : '' }}</em>
              <em class="nx">{{ s.enabled ? `下次 ${shortAt(s.next_run)}` : '已暂停，不会触发' }}</em>
              <em v-if="s.last_result" class="res" :class="{ bad: s.last_result !== '成功' }">上次：{{ s.last_result }}</em>
            </div>
            <div class="sc-side">
              <button class="bk-tgl" :class="{ on: !!s.enabled }" type="button" :aria-checked="!!s.enabled" aria-label="切换计划" @click="ask({ kind: 'toggleSched', sched: s })"><i /></button>
              <button class="linkbtn danger sc-del" @click="ask({ kind: 'deleteSched', sched: s })">删除</button>
            </div>
          </div>
        </div>

        <!-- 加密 -->
        <div class="card key-card">
          <div class="card-head">
            <h3>加密密钥</h3>
            <span class="sub">文件 + 密钥，缺一不可</span>
          </div>
          <div class="key-state">
            <i class="bk-dot" :class="data?.key.configured ? 'ok' : 'fail'" />
            <b>{{ data?.key.configured ? '已配置' : '未配置' }}</b>
            <span v-if="data?.key.managedByEnv" class="chip info">环境变量托管</span>
            <span v-else class="chip neutral">站点密钥</span>
          </div>
          <div class="key-meta">归档用 AES-256-GCM 加密；轮换后旧密钥保留最近 5 把，用于解密历史备份。</div>
          <div class="key-acts">
            <AButton class="key-act" :disabled="!data?.key.configured || data.key.managedByEnv" @click="openReveal">
              <EyeOutline />查看密钥
            </AButton>
            <AButton class="key-act" :disabled="!data || data.key.managedByEnv" @click="ask({ kind: 'rotateKey' })">
              <RefreshOutline />{{ data?.key.configured ? '轮换密钥' : '生成密钥' }}
            </AButton>
          </div>
          <p v-if="data?.key.managedByEnv" class="key-note">
            当前密钥由环境变量 <code>DNSMGR_BACKUP_KEY</code> 托管，只能在服务端更换该变量并重启；跨站点恢复请从部署配置中取出该值。
          </p>
          <p v-else class="key-note">
            密钥单独存在配置表里，不写进备份文件。跨站点恢复时，需要在目标站点上传归档后填入这里的密钥；查看与轮换仅超级管理员可执行，且需要再次输入登录密码。
          </p>
        </div>
      </aside>
    </div>
    </template>

    <!-- 立即备份 -->
    <AppModal
      v-if="expOpen"
      title="立即备份"
      subtitle="导出整站加密归档"
      :icon="ArchiveOutline"
      :busy="expBusy"
      @close="expOpen = false"
    >
      <div class="bk-form">
        <div class="bk-row"><span>范围</span><b>整站（全部业务数据与配置，不含 sys_key 与主密钥）</b></div>
        <label class="bk-check" :class="{ on: exp.include_logs }">
          <button class="bk-cb" :class="{ on: exp.include_logs }" type="button" @click="exp.include_logs = !exp.include_logs"><CheckmarkOutline /></button>
          <span>包含审计日志<em>归档会大一些</em></span>
        </label>
        <label class="bk-fld">
          <span>同时上传到</span>
          <select v-model.number="exp.dest_id">
            <option :value="0">只写本地备份目录</option>
            <option v-for="d in enabledDests" :key="d.id" :value="d.id">{{ d.name }}（{{ destMeta(d.type).label }}）</option>
          </select>
        </label>
        <label class="bk-fld">
          <span>登录密码</span>
          <input v-model="exp.password" type="password" autocomplete="current-password" placeholder="导出需要再次确认" />
        </label>
        <p class="bk-hint">导出受频控：同一账号 10 分钟内最多 5 次。远端上传失败时本地副本仍保留。</p>
        <div v-if="expErr" class="fld-err">{{ expErr }}</div>
      </div>
      <template #foot>
        <span style="flex: 1" />
        <AButton :disabled="expBusy" @click="expOpen = false">取消</AButton>
        <AButton variant="primary" :loading="expBusy" :disabled="expBusy" @click="doExport">
          {{ expBusy ? '备份中…' : '开始备份' }}
        </AButton>
      </template>
    </AppModal>

    <!-- 简单操作确认（密码） -->
    <AppModal
      v-if="act"
      :title="actMeta.title"
      :subtitle="actMeta.subtitle"
      :icon="actMeta.danger ? WarningOutline : LockClosedOutline"
      :tone="actMeta.danger ? 'danger' : 'accent'"
      size="sm"
      @close="act = null"
      :busy="actBusy">
      <p class="act-msg">{{ actMeta.message }}</p>
      <label class="bk-fld act-pw">
        <span>登录密码</span>
        <input v-model="actPw" type="password" autocomplete="current-password" placeholder="再次输入登录密码以确认" @keyup.enter="runAct" />
      </label>
      <div v-if="actErr" class="fld-err">{{ actErr }}</div>
      <template #foot>
        <span style="flex: 1" />
        <AButton :disabled="actBusy" @click="act = null">取消</AButton>
        <AButton
          :variant="actMeta.danger ? 'danger' : 'primary'"
          :loading="actBusy"
          :disabled="actBusy"
          @click="runAct"
        >
          {{ actBusy ? '处理中…' : actMeta.confirmText }}
        </AButton>
      </template>
    </AppModal>

    <!-- 查看备份密钥 -->
    <AppModal
      v-if="revealOpen"
      title="备份密钥"
      subtitle="跨站点恢复时填入目标站点的归档密钥"
      :icon="KeyOutline"
      size="md"
      :busy="revealBusy"
      @close="closeReveal"
    >
      <div v-if="!revealed" class="bk-form">
        <p class="bk-hint">备份密钥等同于整站归档的解密口令。查看仅超级管理员可执行，并需要再次输入登录密码；操作会写入审计日志。</p>
        <label class="bk-fld">
          <span>登录密码</span>
          <input
            v-model="revealPwd"
            type="password"
            autocomplete="current-password"
            placeholder="再次输入登录密码以确认"
            @keyup.enter="doReveal"
          />
        </label>
        <div v-if="revealErr" class="fld-err">{{ revealErr }}</div>
      </div>
      <div v-else class="kr">
        <div class="kr-warn">
          <WarningOutline />
          <span>只拿到备份文件、没有这把密钥，其他站点无法解密。跨站点恢复时，在目标站点上传归档后把密钥填进「归档密钥」并重新校验。</span>
        </div>
        <div class="kr-item">
          <div class="kr-head">
            <b>当前密钥</b>
            <button class="linkbtn" @click="copySecret(revealed.key, '当前备份密钥')"><CopyOutline />复制</button>
          </div>
          <code class="kr-code">{{ revealed.key }}</code>
        </div>
        <div v-if="revealed.history.length" class="kr-item">
          <div class="kr-head">
            <b>历史密钥 <em>轮换前的旧归档使用</em></b>
            <button class="linkbtn" @click="copySecret(revealed.history.join('\n'), '历史备份密钥')"><CopyOutline />复制全部</button>
          </div>
          <code v-for="(k, i) in revealed.history" :key="k" class="kr-code">{{ k }}</code>
        </div>
        <div class="kr-actions">
          <button class="linkbtn" @click="downloadKeyFile"><DownloadOutline />下载密钥文件</button>
        </div>
      </div>
      <template #foot>
        <span style="flex: 1" />
        <AButton v-if="!revealed" :disabled="revealBusy" @click="closeReveal">取消</AButton>
        <AButton v-if="!revealed" variant="primary" :loading="revealBusy" :disabled="revealBusy" @click="doReveal">查看</AButton>
        <AButton v-else variant="primary" @click="closeReveal">关闭</AButton>
      </template>
    </AppModal>

    <!-- 存储目标表单 -->
    <AppModal
      v-if="destOpen"
      :title="destEdit ? '编辑存储目标' : '新增存储目标'"
      :subtitle="destEdit ? destEdit.name : '异地副本：WebDAV 或 S3 兼容对象存储'"
      :icon="ArchiveOutline"
      size="md"
      :busy="destBusy"
      @close="destOpen = false"
    >
      <div class="bk-form">
        <label class="bk-fld">
          <span>名称</span>
          <input v-model="destForm.name" placeholder="例如：坚果云 WebDAV" maxlength="64" />
        </label>
        <label class="bk-fld">
          <span>类型</span>
          <select v-model="destForm.type" :disabled="!!destEdit">
            <option value="webdav">WebDAV</option>
            <option value="s3">S3 对象存储</option>
          </select>
        </label>
        <template v-if="destForm.type === 'webdav'">
          <label class="bk-fld">
            <span>目录地址</span>
            <input v-model="destForm.url" placeholder="https://dav.example.com/dnsmgr/" spellcheck="false" />
          </label>
          <div class="bk-pair">
            <label class="bk-fld"><span>用户名</span><input v-model="destForm.username" autocomplete="off" /></label>
            <label class="bk-fld"><span>密码 / 应用密码</span><input v-model="destForm.wdPass" type="password" autocomplete="new-password" /></label>
          </div>
          <p class="bk-hint">编辑时留空或保持掩码会沿用原凭据；更改地址必须重新填写用户名与密码。</p>
        </template>
        <template v-else>
          <div class="bk-pair">
            <label class="bk-fld"><span>Endpoint（自建 S3 才填）</span><input v-model="destForm.endpoint" placeholder="https://s3.example.com" spellcheck="false" /></label>
            <label class="bk-fld"><span>区域</span><input v-model="destForm.region" placeholder="us-east-1" spellcheck="false" /></label>
          </div>
          <div class="bk-pair">
            <label class="bk-fld"><span>Bucket</span><input v-model="destForm.bucket" spellcheck="false" /></label>
            <label class="bk-fld"><span>前缀（可选）</span><input v-model="destForm.prefix" placeholder="dnsmgr/site" spellcheck="false" /></label>
          </div>
          <div class="bk-pair">
            <label class="bk-fld"><span>AccessKey ID</span><input v-model="destForm.accessKeyId" autocomplete="off" spellcheck="false" /></label>
            <label class="bk-fld"><span>Secret Access Key</span><input v-model="destForm.secretAccessKey" type="password" autocomplete="new-password" /></label>
          </div>
        </template>
        <label class="bk-check" :class="{ on: destForm.enabled }">
          <button class="bk-cb" :class="{ on: destForm.enabled }" type="button" @click="destForm.enabled = !destForm.enabled"><CheckmarkOutline /></button>
          <span>启用这个目标<em>停用后不会被上传</em></span>
        </label>
        <label class="bk-fld">
          <span>登录密码</span>
          <input v-model="destForm.loginPwd" type="password" autocomplete="current-password" />
        </label>
        <div v-if="destErr" class="fld-err">{{ destErr }}</div>
      </div>
      <template #foot>
        <span style="flex: 1" />
        <AButton :disabled="destBusy" @click="destOpen = false">取消</AButton>
        <AButton variant="primary" :loading="destBusy" :disabled="destBusy" @click="saveDest">
          {{ destBusy ? '保存中…' : '保存' }}
        </AButton>
      </template>
    </AppModal>

    <!-- 计划表单 -->
    <AppModal
      v-if="schedOpen"
      :title="schedEdit ? '编辑备份计划' : '新增备份计划'"
      :subtitle="schedEdit ? schedEdit.name : '按天或按周导出整站备份'"
      :icon="TimeOutline"
      size="md"
      :busy="schedBusy"
      @close="schedOpen = false"
    >
      <div class="bk-form">
        <label class="bk-fld">
          <span>名称</span>
          <input v-model="schedForm.name" placeholder="例如：每日整站备份" maxlength="64" />
        </label>
        <div class="bk-pair">
          <label class="bk-fld">
            <span>频率</span>
            <select v-model="schedForm.freq">
              <option value="daily">每天</option>
              <option value="weekly">每周</option>
            </select>
          </label>
          <label v-if="schedForm.freq === 'weekly'" class="bk-fld">
            <span>星期</span>
            <select v-model.number="schedForm.weekday">
              <option v-for="n in 7" :key="n" :value="n">{{ weekdayText(n) }}</option>
            </select>
          </label>
          <label class="bk-fld">
            <span>时间</span>
            <input v-model="schedForm.time" type="time" />
          </label>
        </div>
        <div class="bk-pair">
          <label class="bk-fld"><span>保留份数</span><input v-model.number="schedForm.keep_count" type="number" min="1" /></label>
          <label class="bk-fld"><span>保留天数</span><input v-model.number="schedForm.keep_days" type="number" min="1" /></label>
        </div>
        <label class="bk-fld">
          <span>同时上传到</span>
          <select v-model.number="schedForm.dest_id">
            <option :value="0">只写本地备份目录</option>
            <option v-for="d in enabledDests" :key="d.id" :value="d.id">{{ d.name }}（{{ destMeta(d.type).label }}）</option>
          </select>
        </label>
        <div class="bk-checks">
          <label class="bk-check" :class="{ on: schedForm.include_logs }">
            <button class="bk-cb" :class="{ on: schedForm.include_logs }" type="button" @click="schedForm.include_logs = !schedForm.include_logs"><CheckmarkOutline /></button>
            <span>包含审计日志</span>
          </label>
          <label class="bk-check" :class="{ on: schedForm.enabled }">
            <button class="bk-cb" :class="{ on: schedForm.enabled }" type="button" @click="schedForm.enabled = !schedForm.enabled"><CheckmarkOutline /></button>
            <span>保存后立即启用</span>
          </label>
        </div>
        <label class="bk-fld">
          <span>登录密码</span>
          <input v-model="schedForm.password" type="password" autocomplete="current-password" />
        </label>
        <div v-if="schedErr" class="fld-err">{{ schedErr }}</div>
      </div>
      <template #foot>
        <span style="flex: 1" />
        <AButton :disabled="schedBusy" @click="schedOpen = false">取消</AButton>
        <AButton variant="primary" :loading="schedBusy" :disabled="schedBusy" @click="saveSched">
          {{ schedBusy ? '保存中…' : '保存' }}
        </AButton>
      </template>
    </AppModal>

  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AddOutline,
  ArchiveOutline,
  CheckmarkCircleOutline,
  CheckmarkOutline,
  CloudUploadOutline,
  CopyOutline,
  DocumentTextOutline,
  DownloadOutline,
  EyeOutline,
  KeyOutline,
  LockClosedOutline,
  PlayOutline,
  RefreshOutline,
  TimeOutline,
  WarningOutline,
} from '@vicons/ionicons5';
import { api, getToken } from '../../api';
import AButton from '../components/AButton.vue';
import AppModal from '../components/AppModal.vue';
import TopProgress from '../components/TopProgress.vue';
import { toast as appToast } from '../toast';
import {
  MODE_META,
  destEndpoint,
  destMeta,
  destState,
  destStateMeta,
  dayWord,
  elapsedText,
  fmtSize,
  jobSizePct,
  jobStatusMeta,
  jobTargetName,
  jobTargetType,
  kindMeta,
  nextRunIn,
  nextRunOf,
  relTime,
  requiredConfirm,
  schedAt,
  schedFreq,
  schedRetention,
  shortSize,
  splitAt,
  stageLabel,
  stagePct,
  verifyFromImport,
  verifySummary,
  verifyTables,
  weekdayText,
  type BackupDest,
  type BackupJob,
  type BackupOverview,
  type BackupSchedule,
  type RestoreMode,
  type VerifyResult,
  type VerifyTable,
} from '../backup';

const router = useRouter();
const MODES: RestoreMode[] = ['replace', 'merge'];

const data = ref<BackupOverview | null>(null);
const loading = ref(true);
const loadedOnce = ref(false);
const loadError = ref(false);
const inflight = ref(false);
const firstLoading = computed(() => loading.value && !loadedOnce.value && !loadError.value);
const loadFailed = computed(() => loadError.value && !loading.value);
const downloadingId = ref<number | null>(null);
/** 成功类提示统一走全局 toast；失败场景在各调用点直接 appToast.error */
function toast(text: string) {
  appToast.ok(text);
}

const jobs = computed<BackupJob[]>(() => data.value?.jobs || []);
const dests = computed<BackupDest[]>(() => data.value?.dests || []);
const enabledDests = computed(() => dests.value.filter((d) => Number(d.enabled) === 1));
const schedules = computed<BackupSchedule[]>(() => data.value?.schedules || []);
const recoverable = computed(() => jobs.value.filter((j) => j.status === 'success' && j.scope === 'site' && !!j.file_name));
const maxSize = computed(() => Math.max(1, ...jobs.value.map((j) => Number(j.file_size) || 0)));
const enabledSchedules = computed(() => schedules.value.filter((s) => Number(s.enabled) === 1).length);

const kpi = computed(() => {
  const d = data.value;
  const ls = d?.last_success || null;
  let cost = '—';
  if (ls && ls.finished_at && ls.created_at) {
    const a = new Date(String(ls.created_at).replace(' ', 'T')).getTime();
    const b = new Date(String(ls.finished_at).replace(' ', 'T')).getTime();
    if (Number.isFinite(a) && Number.isFinite(b)) {
      const sec = Math.max(0, Math.round((b - a) / 1000));
      cost = sec <= 90 ? `${sec} 秒` : `${Math.floor(sec / 60)} 分 ${sec % 60 ? `${sec % 60} 秒` : ''}`.trim();
    }
  }
  const nextRun = nextRunOf(schedules.value);
  return {
    lastAt: ls?.created_at || '',
    lastTime: ls?.created_at ? splitAt(ls.created_at).time : '',
    lastSize: Number(ls?.file_size || 0),
    lastCost: cost,
    nextRun,
    nextTime: nextRun ? splitAt(nextRun).time : '—',
    nextText: nextRunIn(nextRun),
    recoverable: Number(d?.summary?.success || 0),
    failed: Number(d?.summary?.failed || 0),
    earliest: d?.earliest_success_at || '',
  };
});

async function load(force = false) {
  if (inflight.value) return;
  inflight.value = true;
  loading.value = true;
  if (!loadedOnce.value) loadError.value = false;
  try {
    const res = await api<any>('GET', '/backup/overview', undefined, { cache: force ? false : 15000, force });
    if (res?.code !== 0 && res?.code !== undefined) throw new Error(res?.msg || '加载失败');
    if (!res?.data) throw new Error('备份数据格式异常');
    data.value = res.data as BackupOverview;
    loadedOnce.value = true;
    loadError.value = false;
  } catch (e: any) {
    if (!loadedOnce.value) {
      loadError.value = true;
    } else {
      appToast.error(`刷新备份概览失败：${e?.message || '当前显示的是上一次的结果'}`);
    }
  } finally {
    loading.value = false;
    inflight.value = false;
  }
}

function shortAt(at: string) {
  if (!at) return '—';
  return `${splitAt(at).day} ${splitAt(at).time}`;
}

/* ---------------- 立即备份 ---------------- */
const expOpen = ref(false);
const expBusy = ref(false);
const expErr = ref('');
const exp = reactive({ include_logs: true, dest_id: 0, password: '' });

function openExport() {
  exp.include_logs = true;
  exp.dest_id = 0;
  exp.password = '';
  expErr.value = '';
  expOpen.value = true;
}

async function doExport() {
  if (expBusy.value) return;
  if (!exp.password) {
    expErr.value = '请输入登录密码以确认此操作';
    return;
  }
  expBusy.value = true;
  expErr.value = '';
  try {
    const res: any = await api('POST', '/backup/export', {
      scope: 'site',
      include_logs: exp.include_logs,
      dest_id: Number(exp.dest_id) || 0,
      password: exp.password,
    });
    if (res?.code !== 0) {
      expErr.value = res?.msg || '备份失败';
      return;
    }
    expOpen.value = false;
    exp.password = '';
    await load(true);
    toast(`备份完成 · ${fmtSize(res.data?.size || 0)}`);
  } catch (e: any) {
    expErr.value = String(e?.message || '备份失败');
  } finally {
    expBusy.value = false;
  }
}

/* ---------------- 下载 / 删除作业 ---------------- */
async function download(j: BackupJob) {
  if (downloadingId.value !== null) return;
  downloadingId.value = j.id;
  try {
    const res = await fetch(`/api/backup/jobs/${j.id}/download`, {
      headers: { Authorization: 'Bearer ' + getToken() },
    });
    if (!res.ok) {
      let msg = `下载失败（HTTP ${res.status}）`;
      try {
        const t = await res.json();
        if (t?.msg) msg = t.msg;
      } catch {
        /* ignore */
      }
      appToast.error(`备份 #${j.id} ${msg}`);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = j.file_name || `dnsmgr-backup-${j.id}.dnsmgrbk`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`备份 #${j.id} 已开始下载`);
  } catch (e: any) {
    appToast.error(`备份 #${j.id} 下载失败：${e?.message || '请稍后重试'}`);
  } finally {
    downloadingId.value = null;
  }
}

/* ---------------- 校验与恢复 ---------------- */
type Phase = 'idle' | 'verifying' | 'ready' | 'running' | 'done';
const phase = ref<Phase>('idle');
const selJobId = ref<number | null>(null);
const upFile = ref<File | null>(null);
const archiveKey = ref('');
const keyNeeded = ref(false);
const keyErr = ref('');
const checkRes = ref<VerifyResult | null>(null);
const mode = ref<RestoreMode>('replace');
const confirmTxt = ref('');
const pwd = ref('');
const errMsg = ref('');
const restoring = ref(false);
const runStage = ref('');
const runMsg = ref('');
const runProgress = ref(0);
const done = ref<{ snapshot: string; rows: number; tables: number; mode: RestoreMode; fromFile: boolean; sessionInvalid: boolean } | null>(null);
const rsEl = ref<HTMLElement>();
const fileEl = ref<HTMLInputElement>();
let statusTimer: number | undefined;

const tableRows = computed(() => (checkRes.value ? verifyTables(checkRes.value.tables) : []));
const checkSummary = computed(() => verifySummary(checkRes.value?.tables || {}));
const needConfirm = computed(() => requiredConfirm(mode.value, !!upFile.value));
const gateOk = computed(() => {
  if (phase.value !== 'ready' || !checkRes.value || checkRes.value.scope !== 'site') return false;
  if (!pwd.value) return false;
  if (needConfirm.value && confirmTxt.value !== needConfirm.value) return false;
  return true;
});
const gateHint = computed(() => {
  if (!checkRes.value || checkRes.value.scope !== 'site') return '';
  const parts: string[] = [];
  if (needConfirm.value) parts.push(`输入 ${needConfirm.value} 确认`);
  parts.push('填写登录密码');
  if (mode.value === 'replace' && !upFile.value) parts.push('开始前会自动生成一份恢复前快照');
  parts.push('整站恢复仅超级管理员可执行');
  return parts.join(' · ');
});

function normalizeVerify(d: any): VerifyResult {
  const tables: Record<string, VerifyTable> = {};
  for (const [k, v] of Object.entries(d?.tables || {})) {
    tables[k] = {
      inserted: Number((v as any)?.inserted || 0),
      reused: Number((v as any)?.reused || 0),
      skipped: Number((v as any)?.skipped || 0),
      dropped: Number((v as any)?.dropped || 0),
    };
  }
  const sum = verifySummary(tables);
  return {
    jobId: Number(d?.jobId || 0),
    fileName: String(d?.fileName || ''),
    size: Number(d?.size || 0),
    createdAt: String(d?.createdAt || ''),
    archiveCreatedAt: String(d?.archiveCreatedAt || ''),
    appVersion: String(d?.appVersion || ''),
    scope: String(d?.scope || ''),
    tables,
    warnings: Array.isArray(d?.warnings) ? d.warnings.map(String) : [],
    totalRows: Number(d?.totalRows ?? sum.rows),
    tableCount: Number(d?.tableCount ?? sum.tables),
    fromFile: !!d?.fromFile,
  };
}

function resetRestore() {
  stopStatusPoll();
  phase.value = 'idle';
  selJobId.value = null;
  archiveKey.value = '';
  keyNeeded.value = false;
  keyErr.value = '';
  checkRes.value = null;
  mode.value = 'replace';
  confirmTxt.value = '';
  pwd.value = '';
  errMsg.value = '';
  done.value = null;
  runStage.value = '';
  runMsg.value = '';
  runProgress.value = 0;
  restoring.value = false;
}

async function callVerify(job: BackupJob) {
  phase.value = 'verifying';
  checkRes.value = null;
  errMsg.value = '';
  done.value = null;
  try {
    const res: any = await api('POST', '/backup/restore/verify', { jobId: job.id });
    if (res?.code !== 0) throw new Error(res?.msg || '校验失败');
    checkRes.value = normalizeVerify(res.data);
    phase.value = 'ready';
  } catch (e: any) {
    phase.value = 'idle';
    selJobId.value = null;
    appToast.error(`校验失败：${e?.message || '请检查归档后重试'}`);
  }
}

function selectJob(j: BackupJob) {
  upFile.value = null;
  archiveKey.value = '';
  keyNeeded.value = false;
  keyErr.value = '';
  selJobId.value = j.id;
  mode.value = 'replace';
  confirmTxt.value = '';
  pwd.value = '';
  errMsg.value = '';
  done.value = null;
  callVerify(j);
  rsEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function uploadImport(file: File, fields: Record<string, string>): Promise<any> {
  const fd = new FormData();
  fd.append('file', file, file.name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await fetch('/api/backup/import', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + getToken() },
    body: fd,
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { code: -1, msg: `服务器响应异常（HTTP ${res.status}）` };
  }
}

async function callVerifyFile(file: File) {
  phase.value = 'verifying';
  checkRes.value = null;
  errMsg.value = '';
  keyErr.value = '';
  done.value = null;
  try {
    const fields: Record<string, string> = { dry_run: 'true', mode: 'merge' };
    if (archiveKey.value) fields.backup_key = archiveKey.value;
    const res: any = await uploadImport(file, fields);
    if (res?.code !== 0) throw new Error(res?.msg || '预检失败');
    const vr = verifyFromImport(res.data, file.name, file.size);
    checkRes.value = normalizeVerify(vr);
    phase.value = 'ready';
    keyNeeded.value = false;
    if (vr.scope !== 'site') appToast.warn('该文件不是整站备份，本页只支持恢复整站（site）归档');
  } catch (e: any) {
    phase.value = 'idle';
    const msg = String(e?.message || '请检查文件后重试');
    if (/密钥/.test(msg)) {
      // 跨站点归档：保留已选文件，等待填写导出站点的备份密钥后重新校验
      keyNeeded.value = true;
      keyErr.value = msg;
      return;
    }
    upFile.value = null;
    appToast.error(`预检失败：${msg}`);
  }
}

function reverifyFile() {
  if (!upFile.value || phase.value === 'verifying') return;
  callVerifyFile(upFile.value);
}

function onFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  if (f.size > 200 * 1024 * 1024) {
    appToast.error('文件超过 200MB 上限，请换用备份目录里的归档恢复');
    return;
  }
  upFile.value = f;
  archiveKey.value = '';
  keyNeeded.value = false;
  keyErr.value = '';
  selJobId.value = null;
  mode.value = 'replace';
  confirmTxt.value = '';
  pwd.value = '';
  errMsg.value = '';
  done.value = null;
  callVerifyFile(f);
  rsEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function clearUpload() {
  upFile.value = null;
  archiveKey.value = '';
  keyNeeded.value = false;
  keyErr.value = '';
  resetRestore();
}

function stopStatusPoll() {
  if (statusTimer) {
    window.clearInterval(statusTimer);
    statusTimer = undefined;
  }
}

let statusPolling = false;
function startStatusPoll() {
  stopStatusPoll();
  // 用原生 fetch：恢复替换会在提交时让旧令牌失效，轮询遇到 401 不能把用户踢去登录页
  statusTimer = window.setInterval(async () => {
    if (statusPolling) return;
    statusPolling = true;
    try {
      const res = await fetch('/api/backup/restore/status', {
        headers: { Authorization: 'Bearer ' + getToken() },
      });
      if (!res.ok) return;
      const j = await res.json();
      if (j?.code === 0 && j.data) {
        runStage.value = String(j.data.stage || '');
        runMsg.value = String(j.data.message || '');
        runProgress.value = Math.max(runProgress.value, stagePct(runStage.value));
      }
    } catch {
      /* 轮询失败不影响正在进行的恢复请求 */
    } finally {
      statusPolling = false;
    }
  }, 450);
}

async function doRestore() {
  if (!gateOk.value || restoring.value || !checkRes.value) return;
  const fromFile = !!upFile.value;
  const file = upFile.value;
  const m = mode.value;
  restoring.value = true;
  errMsg.value = '';
  done.value = null;
  phase.value = 'running';
  runStage.value = 'snapshot';
  runProgress.value = 6;
  runMsg.value = '准备中…';
  startStatusPoll();
  try {
    let res: any;
    if (fromFile && file) {
      const fields: Record<string, string> = { mode: m, password: pwd.value };
      if (m === 'replace') fields.confirm = confirmTxt.value;
      if (archiveKey.value) fields.backup_key = archiveKey.value;
      res = await uploadImport(file, fields);
    } else {
      res = await api('POST', '/backup/restore', {
        jobId: selJobId.value,
        mode: m,
        confirm: 'RESTORE',
        password: pwd.value,
      });
    }
    stopStatusPoll();
    if (res?.code !== 0) {
      phase.value = 'ready';
      errMsg.value = res?.msg || '恢复失败';
      restoring.value = false;
      load(true).catch(() => {});
      return;
    }
    runProgress.value = 100;
    runStage.value = 'done';
    const r = res.data || {};
    const report = r.report || r;
    const sum = verifySummary((report?.tables || {}) as Record<string, VerifyTable>);
    done.value = {
      snapshot: String(r.snapshot || ''),
      rows: sum.rows,
      tables: sum.nonEmpty,
      mode: m,
      fromFile,
      sessionInvalid: m === 'replace',
    };
    phase.value = 'done';
    restoring.value = false;
    toast(m === 'replace' ? '恢复完成，请重新登录' : '导入完成');
    // replace 会让当前会话失效：不自动再发请求，避免直接把结果页跳走
    if (m !== 'replace') await load(true).catch(() => {});
  } catch (e: any) {
    stopStatusPoll();
    phase.value = 'ready';
    errMsg.value = String(e?.message || '恢复失败');
    restoring.value = false;
    load(true).catch(() => {});
  }
}

function finishReset() {
  resetRestore();
  load(true);
}

function goLogin() {
  window.location.href = '/login';
}

function gotoAudit() {
  router.push('/v2/audit?kw=backup');
}

const exiting = ref(false);
async function exitMaint() {
  if (exiting.value) return;
  exiting.value = true;
  try {
    const res: any = await api('POST', '/backup/maintenance/exit', { confirm: 'EXIT' });
    if (res?.code !== 0) throw new Error(res?.msg || '退出失败');
    toast('已退出维护模式');
    await load(true);
  } catch (e: any) {
    appToast.error(`退出维护模式失败：${e?.message || '请稍后重试'}`);
  } finally {
    exiting.value = false;
  }
}

/* ---------------- 简单操作（密码确认） ---------------- */
type SimpleAct =
  | { kind: 'deleteJob'; job: BackupJob }
  | { kind: 'testDest'; dest: BackupDest }
  | { kind: 'deleteDest'; dest: BackupDest }
  | { kind: 'toggleSched'; sched: BackupSchedule }
  | { kind: 'deleteSched'; sched: BackupSchedule }
  | { kind: 'rotateKey' };
const act = ref<SimpleAct | null>(null);
const actPw = ref('');
const actErr = ref('');
const actBusy = ref(false);

function ask(a: SimpleAct) {
  act.value = a;
  actPw.value = '';
  actErr.value = '';
}

const actMeta = computed(() => {
  const a = act.value;
  if (!a) return { title: '', subtitle: '', message: '', confirmText: '确认', danger: false };
  if (a.kind === 'deleteJob') {
    return {
      title: '删除备份',
      subtitle: a.job.file_name || `#${a.job.id}`,
      message: '会同时删除本地归档与远端副本，删掉后无法再用于恢复。备份记录也会从列表移除。',
      confirmText: '删除',
      danger: true,
    };
  }
  if (a.kind === 'testDest') {
    return {
      title: '测试连接',
      subtitle: a.dest.name,
      message: '会真实读写目标目录确认可用（WebDAV 会写入并清理一个探测文件）。',
      confirmText: '测试连接',
      danger: false,
    };
  }
  if (a.kind === 'deleteDest') {
    return {
      title: '删除存储目标',
      subtitle: a.dest.name,
      message: '只删除目标配置，已上传的备份与现有作业不受影响；使用该目标的计划将改为只写本地。',
      confirmText: '删除',
      danger: true,
    };
  }
  if (a.kind === 'toggleSched') {
    const on = Number(a.sched.enabled) === 1;
    return {
      title: on ? '暂停备份计划' : '恢复备份计划',
      subtitle: a.sched.name,
      message: on
        ? `暂停后「${a.sched.name}」不会再自动触发；已经备份的文件不会被删除。`
        : `恢复后「${a.sched.name}」会按 ${schedFreq(a.sched)} ${schedAt(a.sched)} 自动执行。`,
      confirmText: on ? '暂停' : '启用',
      danger: false,
    };
  }
  if (a.kind === 'deleteSched') {
    return {
      title: '删除备份计划',
      subtitle: a.sched.name,
      message: '计划删除后不会再排期；已经生成的备份不会被删除。',
      confirmText: '删除',
      danger: true,
    };
  }
  return {
    title: data.value?.key.configured ? '轮换备份密钥' : '生成备份密钥',
    subtitle: '整站归档加密',
    message: data.value?.key.configured
      ? '新备份将改用新密钥；旧密钥会保留最近 5 把用于解密历史归档。轮换仅超级管理员可执行。'
      : '生成 32 字节站点密钥，之后的整站归档都会用它加密；密钥不写进备份文件。',
    confirmText: data.value?.key.configured ? '轮换' : '生成',
    danger: false,
  };
});

async function runAct() {
  const a = act.value;
  if (!a || actBusy.value) return;
  if (!actPw.value) {
    actErr.value = '请输入登录密码以确认此操作';
    return;
  }
  const pw = actPw.value;
  actBusy.value = true;
  actErr.value = '';
  try {
    let res: any;
    let msg = '';
    if (a.kind === 'deleteJob') {
      res = await api('DELETE', `/backup/jobs/${a.job.id}`, { password: pw });
      if (res?.code !== 0) throw new Error(res?.msg || '删除失败');
      if (selJobId.value === a.job.id) resetRestore();
      msg = '已删除备份';
    } else if (a.kind === 'testDest') {
      res = await api('POST', `/backup/destinations/${a.dest.id}/test`, { password: pw });
      if (res?.code !== 0) {
        const text = String(res?.msg || '');
        if (/密码|频繁|权限|未登录/.test(text)) {
          actErr.value = text || '操作失败';
          return;
        }
        act.value = null;
        actPw.value = '';
        await load(true);
        appToast.error(`存储目标「${a.dest.name}」测试失败：${text || '连接失败'}`);
        return;
      }
      msg = res?.msg || '连接正常';
    } else if (a.kind === 'deleteDest') {
      res = await api('DELETE', `/backup/destinations/${a.dest.id}`, { password: pw });
      if (res?.code !== 0) throw new Error(res?.msg || '删除失败');
      msg = `已删除「${a.dest.name}」`;
    } else if (a.kind === 'toggleSched') {
      const s = a.sched;
      const next = Number(s.enabled) === 1 ? 0 : 1;
      res = await api('PUT', `/backup/schedules/${s.id}`, {
        name: s.name,
        freq: s.freq,
        hour: s.hour,
        minute: s.minute,
        weekday: s.weekday,
        include_logs: s.include_logs,
        dest_id: s.dest_id,
        keep_count: s.keep_count,
        keep_days: s.keep_days,
        enabled: next,
        password: pw,
      });
      if (res?.code !== 0) throw new Error(res?.msg || '操作失败');
      msg = next ? `已启用「${s.name}」` : `已暂停「${s.name}」`;
    } else if (a.kind === 'deleteSched') {
      res = await api('DELETE', `/backup/schedules/${a.sched.id}`, { password: pw });
      if (res?.code !== 0) throw new Error(res?.msg || '删除失败');
      msg = `已删除计划「${a.sched.name}」`;
    } else if (a.kind === 'rotateKey') {
      res = await api('POST', '/backup/key', { password: pw });
      if (res?.code !== 0) throw new Error(res?.msg || '操作失败');
      msg = res?.msg || '密钥已轮换';
    }
    act.value = null;
    actPw.value = '';
    await load(true);
    toast(msg);
  } catch (e: any) {
    actErr.value = String(e?.message || '操作失败');
  } finally {
    actBusy.value = false;
  }
}

/* ---------------- 查看 / 导出备份密钥 ---------------- */
const revealOpen = ref(false);
const revealPwd = ref('');
const revealErr = ref('');
const revealBusy = ref(false);
const revealed = ref<{ key: string; history: string[] } | null>(null);

function openReveal() {
  if (!data.value?.key.configured || data.value.key.managedByEnv) return;
  revealPwd.value = '';
  revealErr.value = '';
  revealed.value = null;
  revealOpen.value = true;
}

function closeReveal() {
  revealOpen.value = false;
  revealPwd.value = '';
  revealErr.value = '';
  revealed.value = null;
  revealBusy.value = false;
}

async function doReveal() {
  if (revealBusy.value) return;
  if (!revealPwd.value) {
    revealErr.value = '请输入登录密码以确认此操作';
    return;
  }
  revealBusy.value = true;
  revealErr.value = '';
  try {
    const res: any = await api('POST', '/backup/key/reveal', { password: revealPwd.value });
    if (res?.code !== 0) {
      revealErr.value = res?.msg || '查看失败';
      return;
    }
    revealed.value = {
      key: String(res.data?.key || ''),
      history: Array.isArray(res.data?.history) ? res.data.history.map(String) : [],
    };
    revealPwd.value = '';
  } catch (e: any) {
    revealErr.value = String(e?.message || '查看失败');
  } finally {
    revealBusy.value = false;
  }
}

async function copySecret(text: string, label: string) {
  if (!text) return;
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(text);
    toast(`${label}已复制`);
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (!ok) throw new Error('copy failed');
      toast(`${label}已复制`);
    } catch {
      appToast.warn('浏览器未授权剪贴板，请手动选中密钥复制');
    }
  }
}

function downloadKeyFile() {
  const v = revealed.value;
  if (!v) return;
  const lines = [
    '# DNSMGR 备份密钥',
    `# 导出时间：${new Date().toLocaleString('zh-CN')}`,
    '# 跨站点恢复时，在目标站点上传归档后把下面的密钥填入「归档密钥」',
    `当前密钥：${v.key}`,
  ];
  for (const k of v.history) lines.push(`历史密钥：${k}`);
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'dnsmgr-backup-key.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('密钥文件已开始下载');
}

/* ---------------- 存储目标表单 ---------------- */
const destOpen = ref(false);
const destEdit = ref<BackupDest | null>(null);
const destBusy = ref(false);
const destErr = ref('');
const destForm = reactive({
  name: '',
  type: 'webdav' as string,
  enabled: true,
  url: '',
  username: '',
  wdPass: '',
  endpoint: '',
  region: '',
  bucket: '',
  prefix: '',
  accessKeyId: '',
  secretAccessKey: '',
  loginPwd: '',
});

function openDest(d?: BackupDest) {
  destEdit.value = d || null;
  const cfg = (d?.config || {}) as Record<string, any>;
  destForm.name = d?.name || '';
  destForm.type = d?.type === 's3' ? 's3' : 'webdav';
  destForm.enabled = d ? Number(d.enabled) === 1 : true;
  destForm.url = String(cfg.url || '');
  destForm.username = String(cfg.username || '');
  destForm.wdPass = String(cfg.password || '');
  destForm.endpoint = String(cfg.endpoint || '');
  destForm.region = String(cfg.region || '');
  destForm.bucket = String(cfg.bucket || '');
  destForm.prefix = String(cfg.prefix || '');
  destForm.accessKeyId = String(cfg.accessKeyId || '');
  destForm.secretAccessKey = String(cfg.secretAccessKey || '');
  destForm.loginPwd = '';
  destErr.value = '';
  destOpen.value = true;
}

async function saveDest() {
  if (destBusy.value) return;
  const name = destForm.name.trim();
  if (!name) {
    destErr.value = '请填写名称';
    return;
  }
  let config: Record<string, any>;
  if (destForm.type === 'webdav') {
    if (!destForm.url.trim()) {
      destErr.value = '请填写 WebDAV 目录地址';
      return;
    }
    config = { url: destForm.url.trim(), username: destForm.username.trim(), password: destForm.wdPass };
  } else {
    if (!destForm.bucket.trim()) {
      destErr.value = '请填写 Bucket';
      return;
    }
    config = {
      endpoint: destForm.endpoint.trim(),
      region: destForm.region.trim(),
      bucket: destForm.bucket.trim(),
      prefix: destForm.prefix.trim(),
      accessKeyId: destForm.accessKeyId.trim(),
      secretAccessKey: destForm.secretAccessKey,
    };
  }
  if (!destForm.loginPwd) {
    destErr.value = '请输入登录密码以确认此操作';
    return;
  }
  destBusy.value = true;
  destErr.value = '';
  try {
    const body: any = {
      name,
      type: destForm.type,
      config,
      enabled: destForm.enabled,
      password: destForm.loginPwd,
    };
    const res: any = destEdit.value
      ? await api('PUT', `/backup/destinations/${destEdit.value.id}`, body)
      : await api('POST', '/backup/destinations', body);
    if (res?.code !== 0) {
      destErr.value = res?.msg || '保存失败';
      return;
    }
    const destName = destEdit.value ? destEdit.value.name : name;
    destOpen.value = false;
    await load(true);
    toast(`存储目标「${destName}」${destEdit.value ? '已保存' : '已新增'}`);
  } catch (e: any) {
    destErr.value = String(e?.message || '保存失败');
  } finally {
    destBusy.value = false;
  }
}

/* ---------------- 计划表单 ---------------- */
const schedOpen = ref(false);
const schedEdit = ref<BackupSchedule | null>(null);
const schedBusy = ref(false);
const schedErr = ref('');
const schedForm = reactive({
  name: '',
  freq: 'daily' as string,
  time: '03:00',
  weekday: 1,
  keep_count: 7,
  keep_days: 30,
  include_logs: false,
  dest_id: 0,
  enabled: true,
  password: '',
});

function openSched(s?: BackupSchedule) {
  schedEdit.value = s || null;
  const p = (n: number) => String(Math.trunc(Number(n) || 0)).padStart(2, '0');
  schedForm.name = s?.name || '';
  schedForm.freq = s?.freq === 'weekly' ? 'weekly' : 'daily';
  schedForm.time = s ? `${p(s.hour)}:${p(s.minute)}` : '03:00';
  schedForm.weekday = Number(s?.weekday || 1);
  schedForm.keep_count = Number(s?.keep_count || 7);
  schedForm.keep_days = Number(s?.keep_days || 30);
  schedForm.include_logs = Number(s?.include_logs || 0) === 1;
  schedForm.dest_id = Number(s?.dest_id || 0);
  schedForm.enabled = s ? Number(s.enabled) === 1 : true;
  schedForm.password = '';
  schedErr.value = '';
  schedOpen.value = true;
}

async function saveSched() {
  if (schedBusy.value) return;
  const name = schedForm.name.trim();
  if (!name) {
    schedErr.value = '请填写计划名称';
    return;
  }
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(schedForm.time || ''));
  if (!m) {
    schedErr.value = '时间格式应为 HH:MM';
    return;
  }
  if (!Number(schedForm.keep_count) || Number(schedForm.keep_count) < 1 || !Number(schedForm.keep_days) || Number(schedForm.keep_days) < 1) {
    schedErr.value = '保留份数与天数至少为 1';
    return;
  }
  if (!schedForm.password) {
    schedErr.value = '请输入登录密码以确认此操作';
    return;
  }
  schedBusy.value = true;
  schedErr.value = '';
  try {
    const body: any = {
      name,
      freq: schedForm.freq === 'weekly' ? 'weekly' : 'daily',
      hour: Number(m[1]),
      minute: Number(m[2]),
      weekday: Number(schedForm.weekday) || 1,
      include_logs: schedForm.include_logs,
      dest_id: Number(schedForm.dest_id) || 0,
      keep_count: Number(schedForm.keep_count) || 7,
      keep_days: Number(schedForm.keep_days) || 30,
      enabled: schedForm.enabled,
      password: schedForm.password,
    };
    const res: any = schedEdit.value
      ? await api('PUT', `/backup/schedules/${schedEdit.value.id}`, body)
      : await api('POST', '/backup/schedules', body);
    if (res?.code !== 0) {
      schedErr.value = res?.msg || '保存失败';
      return;
    }
    schedOpen.value = false;
    await load(true);
    toast(`备份计划「${name}」${schedEdit.value ? '已保存' : '已新增'}`);
  } catch (e: any) {
    schedErr.value = String(e?.message || '保存失败');
  } finally {
    schedBusy.value = false;
  }
}

onMounted(() => load());
onBeforeUnmount(() => {
  stopStatusPoll();
});
</script>

<style scoped>
.bk-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 16px;
  align-items: start;
}
.bk-main {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.bk-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.hidden {
  display: none;
}

/* ---------------- 维护提示 ---------------- */
.bk-maint {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--warn) 35%, transparent);
  background: color-mix(in srgb, var(--warn) 9%, transparent);
}
.bk-maint.soft {
  border-color: color-mix(in srgb, var(--danger) 26%, transparent);
  background: color-mix(in srgb, var(--danger) 6%, transparent);
}
.bk-maint > :deep(svg) {
  width: 15px;
  height: 15px;
  flex: 0 0 15px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.bk-maint.soft > :deep(svg) {
  stroke: var(--danger);
}
.bk-maint > div {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.bk-maint b {
  font-size: 12px;
  color: var(--text);
}
.bk-maint span {
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.5;
}

/* ---------------- 作业表 ---------------- */
.jb-head,
.jb-row {
  display: grid;
  grid-template-columns: 66px 118px minmax(96px, 1fr) 122px 60px 62px 128px;
  align-items: center;
  gap: 10px;
  padding: 0 20px;
}
.jb-head {
  height: 32px;
  margin-top: 12px;
  border-bottom: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--text-4);
}
.jb-row {
  min-height: 50px;
  padding-top: 9px;
  padding-bottom: 9px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
}
.jb-row:last-of-type {
  border-bottom: 0;
}
.jb-row.failed {
  background: linear-gradient(90deg, color-mix(in srgb, var(--danger) 6%, transparent), transparent 62%);
}
.jb-at {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.jb-at b {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
}
.jb-at em {
  font-family: var(--font-mono);
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
}
.jb-scope {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex-wrap: wrap;
}
.jb-scope em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.jb-size {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.jb-num {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}
.jb-size b {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
}
.jb-bar {
  display: block;
  width: 100%;
  max-width: 96px;
  height: 3px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  overflow: hidden;
}
.jb-bar em {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: color-mix(in srgb, var(--accent) 62%, transparent);
}
.jb-row.failed .jb-bar em {
  background: color-mix(in srgb, var(--danger) 55%, transparent);
}
.jb-target {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-3);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jb-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--text-4);
}
.jb-dot.local {
  background: var(--text-3);
}
.jb-dot.webdav {
  background: var(--info);
}
.jb-dot.s3 {
  background: var(--violet);
}
.jb-cost {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.jb-act {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  min-width: 0;
}
.jb-act .linkbtn {
  padding: 4px 5px;
  font-size: 10.5px;
}
.jb-err {
  grid-column: 1 / -1;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 2px 0;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--danger);
}
.jb-err :deep(svg) {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.jb-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 11px 20px 15px;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
  border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.jb-note :deep(svg) {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  margin-top: 2px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.6;
}

/* ---------------- 校验与恢复 ---------------- */
.rs-card {
  scroll-margin-top: 18px;
}
.rs-step {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr);
  gap: 12px;
  padding: 16px 20px;
  border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
  transition: opacity 0.2s var(--ease);
}
.rs-step:first-of-type {
  border-top: 0;
  margin-top: 12px;
}
.rs-n {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-4);
  transition: 0.2s var(--ease);
}
.rs-step.on .rs-n {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 13%, transparent);
  color: var(--accent);
}
.rs-step.locked {
  opacity: 0.45;
  pointer-events: none;
}
.rs-body {
  min-width: 0;
}
.rs-t {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--text);
  margin-bottom: 10px;
}
.rs-t em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-4);
}
.rs-hint {
  font-size: 11px;
  color: var(--text-4);
  padding: 2px 0 4px;
  line-height: 1.6;
}

.rs-points {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-bottom: 2px;
}
.rp {
  position: relative;
  flex: 0 0 auto;
  min-width: 88px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  cursor: pointer;
  text-align: left;
  transition: 0.15s var(--ease);
}
.rp:hover {
  border-color: color-mix(in srgb, var(--accent) 32%, transparent);
}
.rp b {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
}
.rp em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.rp.on {
  border-color: color-mix(in srgb, var(--accent) 52%, transparent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface-2));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 22%, transparent);
}
.rp.on b {
  color: var(--text);
}
.rp-on {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 11px;
  height: 11px;
  color: var(--accent);
}
.rp-on :deep(svg) {
  width: 11px;
  height: 11px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.4;
}
.rs-up {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px dashed var(--line-2);
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}
.rs-up:hover {
  color: var(--text);
  border-color: color-mix(in srgb, var(--accent) 36%, transparent);
}
.rs-up :deep(svg) {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.rs-file {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 9px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px dashed color-mix(in srgb, var(--accent) 34%, transparent);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  font-size: 11px;
  color: var(--text-2);
  min-width: 0;
}
.rs-file :deep(svg) {
  width: 13px;
  height: 13px;
  flex: 0 0 13px;
  stroke: var(--accent);
  fill: none;
  stroke-width: 1.7;
}
.rs-file b {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.rs-file em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  flex: 0 0 auto;
}
.rs-file .linkbtn {
  margin-left: auto;
  font-size: 10.5px;
}

.rs-key {
  margin-top: 8px;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.rs-key.need {
  border-color: color-mix(in srgb, var(--warn) 46%, transparent);
  background: color-mix(in srgb, var(--warn) 8%, transparent);
}
.rs-key-h {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 11px;
  color: var(--text-2);
}
.rs-key-h svg {
  width: 13px;
  height: 13px;
  flex: 0 0 13px;
  stroke: var(--accent);
  fill: none;
  stroke-width: 1.7;
}
.rs-key-h b {
  font-weight: 600;
  color: var(--text);
}
.rs-key-h em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-3);
}
.rs-key.need .rs-key-h em {
  color: var(--warn);
}
.rs-key-row {
  display: flex;
  gap: 6px;
  margin-top: 7px;
}
.rs-key-row input {
  flex: 1 1 auto;
  min-width: 0;
  height: 30px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11px;
}
.rs-key-row input:focus {
  outline: none;
  border-color: color-mix(in srgb, var(--accent) 52%, transparent);
}
.rs-key-err {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin: 7px 0 0;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--danger);
}
.rs-key-err svg {
  width: 12px;
  height: 12px;
  flex: 0 0 12px;
  margin-top: 2px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}

.kr {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.kr-warn {
  display: flex;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--warn) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 34%, transparent);
  color: var(--text-2);
  font-size: 11.5px;
  line-height: 1.65;
}
.kr-warn svg {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  margin-top: 2px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.kr-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.kr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.kr-head b {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.kr-head b em {
  margin-left: 6px;
  font-style: normal;
  font-weight: 400;
  font-size: 10.5px;
  color: var(--text-3);
}
.kr-code {
  display: block;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.5;
  word-break: break-all;
}
.kr-actions {
  display: flex;
  gap: 12px;
}

.rs-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 18px 0 20px;
  font-size: 11.5px;
  color: var(--text-3);
}
.spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 1.6px solid color-mix(in srgb, var(--accent) 26%, transparent);
  border-top-color: var(--accent);
  animation: bk-spin 0.8s linear infinite;
}
@keyframes bk-spin {
  to {
    transform: rotate(360deg);
  }
}

.vf-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 10px;
  margin-bottom: 9px;
  font-size: 10px;
  color: var(--text-4);
  min-width: 0;
}
.vf-name {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  max-width: 260px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mani {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
}
.mani > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
  background: var(--surface-2);
}
.mani b {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
  line-height: 1.25;
}
.mani span {
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
}
.vt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
  gap: 5px;
  margin-top: 9px;
  max-height: 172px;
  overflow: auto;
  padding-right: 2px;
}
.vt {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--line) 62%, transparent);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
  font-size: 10px;
  color: var(--text-3);
  min-width: 0;
}
.vt span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vt b {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 500;
  color: var(--text-2);
  flex: 0 0 auto;
}
.rs-warn {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 9px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--warn) 26%, transparent);
  background: color-mix(in srgb, var(--warn) 7%, transparent);
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-2);
}
.rs-warn :deep(svg) {
  width: 12px;
  height: 12px;
  flex: 0 0 12px;
  margin-top: 2px;
  stroke: var(--warn);
  fill: none;
  stroke-width: 1.8;
}
.rs-warn b {
  display: block;
  font-size: 11px;
  margin-bottom: 2px;
}
.rs-warn p {
  margin: 2px 0 0;
  color: var(--text-3);
}

.rs-modes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
}
.rs-mode {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
  cursor: pointer;
  min-width: 0;
}
.rs-mode:hover {
  border-color: color-mix(in srgb, var(--accent) 32%, transparent);
}
.rs-mode.on {
  border-color: color-mix(in srgb, var(--accent) 46%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 18%, transparent);
}
.rs-mode:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.rs-mode b {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text);
}
.rs-mode em {
  font-style: normal;
  font-size: 10px;
  line-height: 1.5;
  color: var(--text-3);
}
.rs-gate {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 11px;
}
.rs-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 150px;
  min-width: 0;
}
.rs-field > span {
  font-size: 10px;
  color: var(--text-4);
}
.rs-field input {
  width: 100%;
  height: 30px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--text);
  font-size: 11.5px;
  padding: 0 9px;
  outline: none;
}
.rs-field input:focus {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}
.rs-field.bad input {
  border-color: color-mix(in srgb, var(--danger) 42%, transparent);
}
.rs-go {
  height: 30px;
  flex: 0 0 auto;
}
.rs-gate-hint {
  margin: 7px 0 0;
  font-size: 10px;
  color: var(--text-4);
  line-height: 1.55;
}

.rs-run-t {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11.5px;
  color: var(--text-2);
}
.rs-run-t b {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-3);
}
.rs-bar {
  display: block;
  height: 5px;
  margin-top: 8px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 9%, transparent);
  overflow: hidden;
}
.rs-bar em {
  display: block;
  height: 100%;
  border-radius: 5px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 55%, transparent), var(--accent));
  transition: width 0.35s var(--ease);
}
.rs-run-msg {
  margin: 8px 0 0;
  font-size: 10.5px;
  color: var(--text-3);
  line-height: 1.55;
}

.rs-done {
  padding: 2px 0;
}
.rs-done-h {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--ok);
}
.rs-done-h :deep(svg) {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
}
.rs-done-h em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  font-family: var(--font-mono);
  word-break: break-all;
}
.rs-done-g {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
  margin-top: 10px;
}
.rs-done-g > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.rs-done-g span {
  font-size: 9.5px;
  color: var(--text-4);
}
.rs-done-g b {
  font-size: 12px;
  font-weight: 500;
  color: var(--text);
}
.rs-done-g b.tnum {
  font-family: var(--font-mono);
  font-size: 13px;
}
.rs-done-n {
  margin: 9px 0 0;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.rs-done-a {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  flex-wrap: wrap;
}

/* ---------------- 右栏 ---------------- */
.bk-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--text-4);
}
.bk-dot.ok {
  background: var(--ok);
}
.bk-dot.fail {
  background: var(--danger);
}
.bk-dot.off,
.bk-dot.untested {
  background: var(--text-4);
}
.ds-empty {
  padding: 14px 18px 16px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--text-4);
}
.ds {
  padding: 11px 18px 10px;
  border-top: 1px solid color-mix(in srgb, var(--line) 58%, transparent);
  min-width: 0;
}
.ds.off {
  opacity: 0.62;
}
.ds-top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.ds-top b {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-top .chip {
  margin-left: auto;
  flex: 0 0 auto;
  height: 18px;
  font-size: 9px;
  padding: 0 5px;
}
.ds-url {
  display: block;
  margin-top: 4px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 10px;
  color: var(--text-3);
}
.ds-foot em {
  font-style: normal;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.ds-acts {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
}
.ds-acts .linkbtn {
  font-size: 10px;
  padding: 3px 4px;
}
.ds-note {
  margin: 5px 0 0;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--danger);
  word-break: break-word;
}

.sc-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 18px;
  border-top: 1px solid color-mix(in srgb, var(--line) 58%, transparent);
}
.sc-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sc-info b {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sc-info .editable {
  display: inline-block;
  max-width: 100%;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: 600;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}
.sc-info .editable:hover {
  color: var(--accent);
}
.sc-info em {
  font-style: normal;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-4);
}
.sc-info em.nx {
  color: var(--text-3);
}
.sc-info em.res.bad {
  color: var(--danger);
  word-break: break-word;
}
.sc-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex: 0 0 auto;
}
.sc-del {
  font-size: 9.5px;
  padding: 2px 3px;
}
.bk-tgl {
  position: relative;
  width: 30px;
  height: 17px;
  border-radius: 10px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  cursor: pointer;
  padding: 0;
  flex: 0 0 auto;
}
.bk-tgl i {
  position: absolute;
  top: 1px;
  left: 1px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--text-4);
  transition: 0.18s var(--ease);
}
.bk-tgl.on {
  border-color: color-mix(in srgb, var(--accent) 46%, transparent);
  background: color-mix(in srgb, var(--accent) 18%, transparent);
}
.bk-tgl.on i {
  left: 14px;
  background: var(--accent);
}

.key-state {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 14px 18px 0;
}
.key-state b {
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
}
.key-state .chip {
  margin-left: auto;
  height: 18px;
  font-size: 9px;
}
.key-meta {
  padding: 6px 18px 0;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
}
.key-acts {
  display: flex;
  gap: 8px;
  margin: 11px 18px 0;
}
.key-act {
  margin: 0;
  height: 28px;
  font-size: 11px;
  gap: 5px;
  flex: 1 1 0;
  min-width: 0;
}
.key-note {
  margin: 9px 18px 14px;
  font-size: 10px;
  line-height: 1.65;
  color: var(--text-4);
}
.key-note code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-3);
}

/* ---------------- 表单 / 弹窗 ---------------- */
.bk-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.bk-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--line) 62%, transparent);
  background: var(--surface-2);
  font-size: 10.5px;
  color: var(--text-4);
}
.bk-row b {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
}
.bk-fld {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
  min-width: 0;
}
.bk-fld > span {
  font-size: 10.5px;
  color: var(--text-4);
}
.bk-fld input,
.bk-fld select {
  width: 100%;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--text);
  font-size: 12px;
  padding: 0 9px;
  outline: none;
  font-family: var(--font-mono);
}
.bk-fld select {
  font-family: inherit;
  font-size: 11.5px;
}
.bk-fld input:focus,
.bk-fld select:focus {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}
.bk-fld select:disabled {
  opacity: 0.55;
}
.bk-pair {
  display: flex;
  gap: 10px;
  min-width: 0;
}
.bk-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
}
.bk-check {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 11.5px;
  color: var(--text-2);
}
.bk-check em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-4);
  margin-left: 5px;
}
.bk-cb {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--text) 26%, transparent);
  background: transparent;
  display: grid;
  place-items: center;
  color: transparent;
  cursor: pointer;
  padding: 0;
  flex: 0 0 auto;
}
.bk-cb.on {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.bk-cb :deep(svg) {
  width: 10px;
  height: 10px;
  stroke: currentColor;
  fill: none;
  stroke-width: 3;
}
.bk-hint {
  margin: 0;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
}
.act-msg {
  margin: 0 0 11px;
  font-size: 12px;
  line-height: 1.75;
  color: var(--text-2);
}
.act-pw {
  margin-bottom: 4px;
}
.fld-err {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--danger) 32%, transparent);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  font-size: 11px;
  line-height: 1.55;
  color: var(--danger);
  word-break: break-word;
}

/* ---------------- 首次加载镜像骨架 ---------------- */
.bk-m-kl, .bk-m-kv, .bk-m-kd, .bk-m-chip, .bk-m-jday, .bk-m-jtime, .bk-m-jchip,
.bk-m-jnote, .bk-m-jsize, .bk-m-jbar, .bk-m-jtarget, .bk-m-jcost, .bk-m-jstatus,
.bk-m-jact, .bk-m-jnoteline, .bk-m-rst, .bk-m-rsline, .bk-m-dsname, .bk-m-dschip,
.bk-m-dsurl, .bk-m-dsmeta, .bk-m-dsact, .bk-m-scname, .bk-m-scline, .bk-m-sctgl,
.bk-m-keystate, .bk-m-keymeta, .bk-m-keybtn {
  display: block;
}
.bk-m-kl { width: 62px; height: 9px; }
.bk-m-kv { width: 92px; height: 24px; margin-top: 4px; }
.bk-m-kd { width: 74%; height: 9px; margin-top: 6px; }
.bk-m-chip { width: 64px; height: 18px; border-radius: 999px; }
.jb-head + .jb-row--mirror { border-top: 0; }
.jb-row--mirror { pointer-events: none; min-height: 50px; }
.bk-m-jday { width: 46px; height: 11px; }
.bk-m-jtime { width: 38px; height: 9px; margin-top: 4px; }
.bk-m-jchip { width: 60px; height: 18px; border-radius: 999px; }
.bk-m-jnote { width: 34px; height: 8px; margin-top: 4px; }
.bk-m-jsize { width: 52px; height: 11px; }
.bk-m-jbar { width: 100%; height: 4px; border-radius: 3px; margin-top: 5px; }
.bk-m-jbar.short { width: 62%; }
.bk-m-jtarget { width: 84%; height: 10px; }
.bk-m-jcost { width: 36px; height: 10px; }
.bk-m-jstatus { width: 48px; height: 18px; border-radius: 5px; }
.bk-m-jact { width: 68px; height: 10px; margin-left: auto; }
.bk-m-jnoteline { width: 74%; height: 9px; margin: 0 20px 16px; }
.rs-step--mirror { pointer-events: none; }
.bk-m-rst { width: 120px; height: 13px; margin-bottom: 12px; }
.bk-m-rsline { width: 88%; height: 10px; margin-bottom: 8px; }
.bk-m-rsline.short { width: 62%; }
.ds--mirror { pointer-events: none; }
.bk-m-dsname { width: 72px; height: 12px; }
.bk-m-dschip { width: 48px; height: 17px; border-radius: 999px; margin-left: auto; }
.bk-m-dsurl { width: 100%; height: 9px; margin-top: 10px; }
.bk-m-dsmeta { width: 92px; height: 9px; }
.bk-m-dsact { width: 110px; height: 9px; }
.sc-row--mirror { pointer-events: none; }
.bk-m-scname { width: 96px; height: 12px; }
.bk-m-scline { width: 84%; height: 9px; margin-top: 7px; }
.bk-m-scline.short { width: 56%; }
.bk-m-sctgl { width: 34px; height: 19px; border-radius: 999px; }
.key-card .bk-m-keystate { width: 72px; height: 13px; }
.key-card .bk-m-keymeta { width: 92%; height: 9px; margin: 12px 16px 0; }
.bk-m-keybtn { width: calc(100% - 32px); height: 34px; border-radius: 9px; margin: 14px 16px 16px; }
.bk-loaderr { padding: 44px 20px; }
.bk-loaderr > svg { width: 26px; height: 26px; stroke: var(--text-3); fill: none; stroke-width: 1.6; }

/* ---------------- 响应式 ---------------- */
@media (max-width: 1240px) {
  .bk-grid {
    grid-template-columns: minmax(0, 1fr) 300px;
  }
}
@media (max-width: 1080px) {
  .bk-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .bk-side {
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
  }
  .ds-card {
    grid-column: 1 / -1;
  }
}
@media (max-width: 860px) {
  .jb-head {
    display: none;
  }
  .jb-row {
    grid-template-columns: 70px minmax(0, 1fr) auto;
    grid-template-areas:
      'at scope status'
      'at size target'
      'at cost act';
    gap: 4px 10px;
    padding: 10px 14px;
  }
  .jb-at {
    grid-area: at;
    align-self: start;
  }
  .jb-scope {
    grid-area: scope;
  }
  .jb-size {
    grid-area: size;
  }
  .jb-target {
    grid-area: target;
  }
  .jb-cost {
    grid-area: cost;
  }
  .jb-status {
    grid-area: status;
    justify-self: end;
  }
  .jb-act {
    grid-area: act;
  }
  .jb-err {
    grid-column: 1 / -1;
  }
  .mani,
  .rs-done-g {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .rs-modes {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 700px) {
  .view.is-active {
    padding-bottom: 84px;
  }
  .bk-side {
    grid-template-columns: 1fr;
  }
  .ds-card {
    grid-column: auto;
  }
  .jb-card .card-head,
  .rs-card .card-head {
    flex-wrap: wrap;
    row-gap: 6px;
  }
  .jb-card .card-head .right,
  .rs-card .card-head .right {
    margin-left: 0;
  }
  .rs-step {
    padding: 14px 14px;
    gap: 9px;
  }
  .rs-gate {
    align-items: stretch;
  }
  .rs-go {
    width: 100%;
  }
  .bk-pair {
    flex-direction: column;
    gap: 12px;
  }
  .rs-points {
    flex-wrap: nowrap;
    overflow-x: auto;
    padding-bottom: 4px;
    -webkit-overflow-scrolling: touch;
  }
  .vf-name {
    max-width: 100%;
  }
  .page-actions .btn {
    flex: 1 1 0;
  }
}
</style>
