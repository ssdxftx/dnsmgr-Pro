<template>
  <section class="view is-active">
    <div class="page-head">
      <div>
        <div class="eyebrow"><i />System / Access</div>
        <h1>用户与权限</h1>
        <p>
          谁能进来、能做什么、最近动过什么。<b style="color: var(--text)">角色决定权限，审计日志留下痕迹</b>——
          两页说的是同一批人，不该对不上。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" :disabled="loading" @click="load()">
          <RefreshOutline />{{ loading ? '加载中' : '刷新' }}
        </button>
        <button class="btn btn-primary" @click="openInvite"><PersonAddOutline />邀请用户</button>
      </div>
    </div>

    <div class="kpi-row">
      <div class="kpi accent">
        <div class="l"><PeopleOutline />成员</div>
        <div class="v tnum">{{ data?.kpi.members ?? '—' }}</div>
        <div class="d">{{ data?.kpi.disabled ? `${data.kpi.disabled} 个已停用` : '全部启用中' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><LockClosedOutline />管理员</div>
        <div class="v tnum">{{ data?.kpi.admins ?? '—' }}</div>
        <div class="d">超级管理员与运维，可写操作</div>
      </div>
      <div class="kpi" :class="{ 'kpi-danger': (data?.kpi.members || 0) - (data?.kpi.twofa || 0) > 0 }">
        <div class="l"><ShieldCheckmarkOutline />双重验证</div>
        <div class="v tnum">{{ data ? `${data.kpi.twofa}/${data.kpi.members}` : '—' }}</div>
        <div class="d">{{ data && data.kpi.members - data.kpi.twofa ? `${data.kpi.members - data.kpi.twofa} 人未开启` : '全部已开启' }}</div>
      </div>
      <div class="kpi">
        <div class="l"><TimeOutline />近 7 天活跃</div>
        <div class="v tnum">{{ data?.kpi.active7d ?? '—' }}</div>
        <div class="d">{{ data?.kpi.pending ? `${data.kpi.pending} 个邀请待接受` : '没有待接受的邀请' }}</div>
      </div>
    </div>

    <div class="us-grid">
      <div class="card us-card">
        <div class="card-head">
          <h3>成员</h3>
          <span class="chip neutral">{{ data?.kpi.members ?? 0 }}</span>
          <span v-if="data?.kpi.pending" class="chip warn"><i class="g" />{{ data.kpi.pending }} 待接受</span>
          <div class="right">
            <div class="input us-search">
              <SearchOutline />
              <input v-model="kw" placeholder="搜名字或邮箱" />
            </div>
          </div>
        </div>

        <div class="card-body us-body">
          <div v-if="loading && !users.length" class="us-skeleton">
            <div v-for="n in 5" :key="n" class="sk-row"><span class="sk-a" /><span class="sk-b" /></div>
          </div>

          <div v-else-if="!filtered.length" class="us-empty">
            <PeopleOutline />
            <div>没有匹配的成员</div>
          </div>

          <div v-else class="us-list">
            <button
              v-for="u in filtered"
              :key="u.id"
              class="us-row"
              :class="{ off: !u.status, pending: u.pending }"
              @click="openUser(u)"
            >
              <span class="us-ava" :style="{ background: avatarGrad(u.id) }">{{ initial(u.name) }}</span>
              <span class="us-id">
                <span class="n">
                  {{ u.name }}
                  <em v-if="u.id === meId" class="you">你</em>
                </span>
                <span class="e">{{ u.email }}</span>
              </span>
              <span class="chip role" :class="roleMeta(u.role).tone">{{ roleMeta(u.role).name }}</span>
              <span class="us-2fa" :class="{ on: u.twofa }" :title="u.twofa ? '已开启双重验证' : '未开启双重验证'">
                <ShieldCheckmarkOutline />
                <em>{{ u.twofa ? '已开启' : '未开启' }}</em>
              </span>
              <span class="us-last">
                <template v-if="u.pending"><i class="pending-dot" />待接受邀请</template>
                <template v-else>
                  <b :class="{ stale: isStale(u.lasttime) }">{{ relative(u.lasttime) }}</b>
                  <em>{{ u.client || u.lastIp || '—' }}</em>
                </template>
              </span>
              <span class="us-status" :class="u.pending ? 'pending' : u.status ? 'on' : 'off'">
                {{ u.pending ? '待接受' : u.status ? '启用' : '停用' }}
              </span>
              <ChevronForwardOutline class="us-chev" />
            </button>
          </div>
        </div>
      </div>

      <aside class="role-col">
        <div class="card role-card">
          <div class="card-head"><h3>角色</h3><span class="sub">按权限分级</span></div>
          <div class="card-body role-body">
            <div v-for="r in roles" :key="r.key" class="rc" :class="r.tone">
              <div class="rc-top">
                <i class="rc-dot" />
                <b>{{ r.name }}</b>
                <span class="rc-cnt">{{ r.members }} 人</span>
              </div>
              <p>{{ r.desc }}</p>
              <div class="rc-people">
                <span v-for="(a, i) in r.avatars.slice(0, 5)" :key="i" class="rc-ava" :style="{ background: avatarGrad(i + 1) }">{{ initial(a) }}</span>
                <em v-if="r.avatars.length > 5">+{{ r.avatars.length - 5 }}</em>
                <em v-else-if="!r.avatars.length">暂无成员</em>
              </div>
            </div>
            <div class="role-note">
              <AlertCircleOutline />
              <span>角色改动立即生效，并会写进审计日志（<code>user.role</code>）。</span>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <div class="card mx-card">
      <div class="card-head">
        <h3>权限矩阵</h3>
        <span class="sub">按模块分组 · 只读表示能看不能改</span>
        <div class="right"><span class="chip neutral">3 个角色</span></div>
      </div>
      <div class="mx-wrap">
        <table class="mx">
          <thead>
            <tr>
              <th class="mx-name">权限</th>
              <th v-for="r in roles" :key="r.key">
                <span class="mh" :class="r.tone"><i />{{ r.name }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <template v-for="g in matrix" :key="g.group">
              <tr class="mx-group">
                <td :colspan="4">{{ g.group }}</td>
              </tr>
              <tr v-for="it in g.items" :key="it.label">
                <td class="mx-name">{{ it.label }}</td>
                <td v-for="r in roles" :key="r.key">
                  <span class="perm" :class="permOf(it[r.key])">
                    <CheckmarkCircleOutline v-if="permOf(it[r.key]) === 'yes'" />
                    <em v-else-if="permOf(it[r.key]) === 'read'">只读</em>
                    <em v-else-if="permOf(it[r.key]) === 'grant'">按授权</em>
                    <i v-else>—</i>
                  </span>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <div class="mxm">
        <template v-for="g in matrix" :key="g.group">
          <div class="mxm-g">{{ g.group }}</div>
          <div v-for="it in g.items" :key="it.label" class="mxm-row">
            <span class="mxm-l">{{ it.label }}</span>
            <span class="mxm-p">
              <span v-for="r in roles" :key="r.key" class="pc" :class="permOf(it[r.key])">
                <i class="pd" :class="r.tone" />{{ roleMeta(r.key).short }}
                <b>{{ permOf(it[r.key]) === 'yes' ? '✓' : permOf(it[r.key]) === 'read' ? '只读' : permOf(it[r.key]) === 'grant' ? '按授权' : '—' }}</b>
              </span>
            </span>
          </div>
        </template>
      </div>
    </div>

    <!-- 成员详情 -->
    <AppModal
      v-if="sel"
      :title="sel.name"
      :subtitle="`${sel.email} · ID ${sel.id}`"
      :icon="PersonCircleOutline"
      :tone="sel.pending ? 'warn' : 'accent'"
      size="lg"

      @close="sel = null"
    >
      <div class="ud-top">
        <span class="us-ava big" :style="{ background: avatarGrad(sel.id) }">{{ initial(sel.name) }}</span>
        <div class="ud-who">
          <div class="n">{{ sel.name }}<em v-if="sel.id === meId">你</em></div>
          <div class="m">{{ sel.email }}</div>
        </div>
        <span class="chip role" :class="roleMeta(sel.role).tone">{{ roleMeta(sel.role).name }}</span>
        <span class="us-status" :class="sel.pending ? 'pending' : sel.status ? 'on' : 'off'">
          {{ sel.pending ? '待接受' : sel.status ? '启用' : '停用' }}
        </span>
      </div>

      <div v-if="sel.pending" class="ud-pending">
        <MailOutline />
        <span>邀请已发出，等待对方设置密码；链接 {{ 72 }} 小时内有效，过期后需要重新邀请。</span>
      </div>

      <div class="ud-grid">
        <div class="ud-cell"><span class="k">注册时间</span><span class="v mono">{{ dateOnly(sel.regtime) }}</span></div>
        <div class="ud-cell"><span class="k">最后活跃</span><span class="v">{{ sel.pending ? '—' : relative(sel.lasttime) }}</span></div>
        <div class="ud-cell"><span class="k">来源 IP</span><span class="v mono">{{ sel.lastIp || '—' }}</span></div>
        <div class="ud-cell"><span class="k">客户端</span><span class="v">{{ sel.client || '—' }}</span></div>
      </div>

      <h4 class="ud-h">角色</h4>
      <div class="role-pick">
        <button
          v-for="r in roles"
          :key="r.key"
          class="rp"
          :class="{ on: draftRole === r.key }"
          :disabled="saving"
          @click="draftRole = r.key"
        >
          <span class="rp-top"><b>{{ r.name }}</b><i v-if="draftRole === r.key" class="rp-check">✓</i></span>
          <span class="rp-desc">{{ r.desc }}</span>
        </button>
      </div>
      <div v-if="draftRole !== sel.role" class="role-save">
        <span>角色将从「{{ roleMeta(sel.role).name }}」改为「{{ roleMeta(draftRole).name }}」，保存后立即生效。</span>
        <button class="btn btn-primary btn-sm" :disabled="saving" @click="saveRole">
          {{ saving ? '保存中…' : '保存角色' }}
        </button>
      </div>

      <div class="ud-pwd">
        <label class="ud-h" for="us-confirm-pwd">当前登录密码</label>
        <input
          id="us-confirm-pwd"
          v-model="confirmPwd"
          type="password"
          autocomplete="current-password"
          placeholder="修改角色或启停账号时，后端会校验当前登录密码"
          :disabled="saving"
        />
        <span class="ud-pwd-hint">角色 / 状态属于高权限操作，必须重输当前登录密码，不会保存在浏览器里。</span>
        <div v-if="actionErr" class="ud-err"><AlertCircleOutline />{{ actionErr }}</div>
      </div>

      <h4 class="ud-h">最近操作</h4>
      <div v-if="recentLoading" class="ud-recent-skeleton" />
      <div v-else-if="recent.length" class="ud-recent">
        <button v-for="e in recent" :key="e.id" class="ur-row" @click="gotoAudit(sel)">
          <i class="ur-dot" :class="e.result === 1 ? 'ok' : 'bad'" />
          <span class="ur-sum">{{ e.summary }}</span>
          <span class="ur-t">{{ relative(e.addtime) }}</span>
        </button>
        <button class="ur-more" @click="gotoAudit(sel)">在审计日志里看全部 →</button>
      </div>
      <div v-else class="ud-empty">这个账号近期没有产生可记录的写操作。</div>

      <template #foot>
        <button class="btn" @click="sel = null">关闭</button>
        <button
          v-if="!sel.pending && sel.id !== meId && sel.role !== 'owner'"
          class="btn"
          :class="sel.status ? 'btn-danger' : ''"
          :disabled="saving"
          @click="toggleStatus"
        >
          <PersonRemoveOutline v-if="sel.status" /><CheckmarkCircleOutline v-else />
          {{ sel.status ? '停用账号' : '重新启用' }}
        </button>
      </template>
    </AppModal>

    <!-- 邀请 -->
    <AppModal
      v-if="inviteOpen"
      :title="inviteStep === 'form' ? '邀请用户' : '邀请已发出'"
      :subtitle="inviteStep === 'form' ? '对方接受后才会出现在成员列表里' : '把链接发给对方，或让对方查收邮件'"
      :icon="inviteStep === 'form' ? PersonAddOutline : MailOutline"
      size="md"
      :mask-closable="!inviting"
      @close="closeInvite"
    >
      <template v-if="inviteStep === 'form'">
        <label class="iv-label">邮箱</label>
        <div class="input iv-input">
          <MailOutline />
          <input v-model="inviteEmail" placeholder="name@company.com" :disabled="inviting" @keyup.enter="submitInvite" />
        </div>

        <label class="iv-label">角色</label>
        <div class="iv-roles">
          <button
            v-for="r in roles"
            :key="r.key"
            class="iv-role"
            :class="{ on: inviteRole === r.key }"
            :disabled="inviting"
            @click="inviteRole = r.key"
          >
            <b>{{ r.name }}</b>
            <span>{{ r.desc }}</span>
          </button>
        </div>

        <label class="iv-label">当前登录密码</label>
        <div class="input iv-input">
          <LockClosedOutline />
          <input
            v-model="invitePwd"
            type="password"
            autocomplete="current-password"
            placeholder="发送邀请前需要重输当前登录密码"
            :disabled="inviting"
            @keyup.enter="submitInvite"
          />
        </div>

        <div v-if="inviteError" class="iv-error"><AlertCircleOutline />{{ inviteError }}</div>
        <div class="iv-hint">邀请链接 72 小时内有效；对方在 /accept-invite 设置用户名与密码后即可登录，权限按所选角色生效。</div>
      </template>

      <template v-else>
        <div class="iv-done">
          <div class="iv-check"><CheckmarkCircleOutline /></div>
          <p>已向 <b>{{ invitedEmail }}</b> 发出邀请，角色「{{ roleMeta(invitedRole).name }}」。链接 72 小时内有效。</p>
        </div>
        <label class="iv-label">邀请链接</label>
        <div class="iv-link">
          <code>{{ inviteLink }}</code>
          <button class="btn btn-sm" @click="copyLink"><CopyOutline />{{ copied ? '已复制' : '复制' }}</button>
        </div>
      </template>

      <template #foot>
        <template v-if="inviteStep === 'form'">
          <button class="btn" :disabled="inviting" @click="closeInvite">取消</button>
          <button class="btn btn-primary" :disabled="inviting" @click="submitInvite">
            {{ inviting ? '发送中…' : '发送邀请' }}
          </button>
        </template>
        <template v-else>
          <button class="btn btn-primary" @click="closeInvite">完成</button>
        </template>
      </template>
    </AppModal>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  PersonAddOutline,
  RefreshOutline,
  SearchOutline,
  ShieldCheckmarkOutline,
  LockClosedOutline,
  PeopleOutline,
  TimeOutline,
  ChevronForwardOutline,
  PersonCircleOutline,
  PersonRemoveOutline,
  MailOutline,
  CopyOutline,
  CheckmarkCircleOutline,
  AlertCircleOutline,
} from '@vicons/ionicons5';
import { api } from '../../api';
import AppModal from '../components/AppModal.vue';
import {
  roleMeta,
  avatarGrad,
  initial,
  relative,
  dateOnly,
  isStale,
  permOf,
  roleLevel,
  type DirUser,
  type RoleKey,
  type UsersOverview,
  type RoleDef,
  type MatrixGroup,
} from '../users';

const router = useRouter();

const loading = ref(true);
const users = ref<DirUser[]>([]);
const meId = ref(0);
const confirmPwd = ref('');
const actionErr = ref('');
const roles = ref<RoleDef[]>([]);
const matrix = ref<MatrixGroup[]>([]);
const kpi = ref<UsersOverview['kpi'] | null>(null);
const data = computed(() => (kpi.value ? { kpi: kpi.value } : null));

const kw = ref('');
const filtered = computed(() => {
  const q = kw.value.trim().toLowerCase();
  if (!q) return users.value;
  return users.value.filter((u) => `${u.name} ${u.email} ${u.username}`.toLowerCase().includes(q));
});

const sel = ref<DirUser | null>(null);
const draftRole = ref<RoleKey>('viewer');
const saving = ref(false);
const recent = ref<any[]>([]);
const recentLoading = ref(false);

const inviteOpen = ref(false);
const inviteStep = ref<'form' | 'done'>('form');
const inviteEmail = ref('');
const inviteRole = ref<RoleKey>('viewer');
const inviting = ref(false);
const inviteError = ref('');
const invitePwd = ref('');
const inviteLink = ref('');
const invitedEmail = ref('');
const invitedRole = ref<RoleKey>('viewer');
const copied = ref(false);

async function load() {
  loading.value = true;
  try {
    const res = await api<UsersOverview>('GET', '/users/overview', undefined, { cache: false });
    const payload = (res as any)?.data ?? res;
    if (payload?.users) {
      meId.value = Number(payload.me || 0);
      users.value = payload.users;
      roles.value = payload.roles || [];
      matrix.value = payload.matrix || [];
      kpi.value = payload.kpi;
      if (sel.value) {
        const fresh = users.value.find((u) => u.id === sel.value!.id);
        if (fresh) {
          sel.value = fresh;
          draftRole.value = fresh.role;
        }
      }
    }
  } catch {
    /* 保留上一份 */
  } finally {
    loading.value = false;
  }
}

function openUser(u: DirUser) {
  sel.value = u;
  draftRole.value = u.role;
  confirmPwd.value = '';
  actionErr.value = '';
  recent.value = [];
  loadRecent(u);
}

async function loadRecent(u: DirUser) {
  recentLoading.value = true;
  try {
    const res = await api<any>('GET', '/audit/logs', { kw: u.name, pagesize: 4 }, { cache: false });
    const payload = (res as any)?.data ?? res;
    recent.value = (payload?.list || []).slice(0, 4);
  } catch {
    recent.value = [];
  } finally {
    recentLoading.value = false;
  }
}

async function saveRole() {
  if (!sel.value) return;
  actionErr.value = '';
  saving.value = true;
  try {
    // 页面角色 → 后端 level（owner/ops=2，viewer=1），改等级必须带当前登录密码
    const res = await api<any>(
      'PUT',
      `/users/${sel.value.id}`,
      { level: roleLevel(draftRole.value), password: confirmPwd.value },
      { cache: false },
    );
    if (res?.code !== 0) {
      actionErr.value = res?.msg || '保存失败';
      return;
    }
    confirmPwd.value = '';
    await load();
    if (sel.value) {
      const fresh = users.value.find((u) => u.id === sel.value!.id);
      if (fresh) {
        sel.value = fresh;
        draftRole.value = fresh.role;
      }
    }
  } catch (e: any) {
    actionErr.value = e?.message || '网络异常，请稍后再试';
  } finally {
    saving.value = false;
  }
}

async function toggleStatus() {
  if (!sel.value) return;
  actionErr.value = '';
  saving.value = true;
  try {
    const next = sel.value.status ? 0 : 1;
    const res = await api<any>(
      'POST',
      `/users/${sel.value.id}/status`,
      { status: next, password: confirmPwd.value },
      { cache: false },
    );
    if (res?.code !== 0) {
      actionErr.value = res?.msg || '操作失败';
      return;
    }
    confirmPwd.value = '';
    await load();
    if (sel.value) {
      const fresh = users.value.find((u) => u.id === sel.value!.id);
      if (fresh) sel.value = fresh;
    }
  } catch (e: any) {
    actionErr.value = e?.message || '网络异常，请稍后再试';
  } finally {
    saving.value = false;
  }
}

function openInvite() {
  inviteOpen.value = true;
  inviteStep.value = 'form';
  inviteEmail.value = '';
  inviteRole.value = 'viewer';
  inviteError.value = '';
  invitePwd.value = '';
  copied.value = false;
}

function closeInvite() {
  if (inviting.value) return;
  inviteOpen.value = false;
}

async function submitInvite() {
  inviteError.value = '';
  const email = inviteEmail.value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    inviteError.value = '请输入有效的邮箱地址';
    return;
  }
  inviting.value = true;
  try {
    const res = await api<any>(
      'POST',
      '/users/invite',
      { email, role: inviteRole.value, confirm_password: invitePwd.value },
      { cache: false },
    );
    if (res?.code !== 0) {
      inviteError.value = res?.msg || '邀请失败，请稍后再试';
      return;
    }
    const payload = res?.data ?? {};
    invitedEmail.value = email;
    invitedRole.value = inviteRole.value;
    inviteLink.value = payload?.link || '';
    invitePwd.value = '';
    inviteStep.value = 'done';
    await load();
  } catch {
    inviteError.value = '网络异常，请稍后再试';
  } finally {
    inviting.value = false;
  }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1800);
  } catch {
    copied.value = false;
  }
}

function gotoAudit(u: DirUser) {
  sel.value = null;
  router.push(`/v2/audit?kw=${encodeURIComponent(u.name)}`);
}

onMounted(load);
</script>

<style scoped>
.us-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 16px;
  align-items: start;
  margin-bottom: 16px;
}
.us-card .card-body {
  padding: 8px 0 6px;
}
.us-search {
  height: 30px;
  width: 190px;
}
.us-search input {
  font-size: 11.5px;
}
.us-list {
  display: flex;
  flex-direction: column;
}
.us-row {
  display: grid;
  grid-template-columns: 34px minmax(0, 1.35fr) 92px 76px 108px 52px 14px;
  align-items: center;
  gap: 10px;
  padding: 10px 18px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.us-row:first-child {
  border-top: 0;
}
.us-row:hover {
  background: color-mix(in srgb, var(--text) 3.5%, transparent);
}
.us-row.off {
  opacity: 0.55;
}
.us-row.pending {
  background: color-mix(in srgb, var(--warn) 4%, transparent);
}
.us-ava {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-size: 12px;
  font-weight: 600;
  color: var(--accent-ink);
  flex: 0 0 auto;
}
.us-ava.big {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  font-size: 17px;
}
.us-id {
  min-width: 0;
}
.us-id .n {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.us-id .n .you {
  font-style: normal;
  font-size: 8.5px;
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  border-radius: 4px;
  padding: 0 4px;
  line-height: 13px;
}
.us-id .e {
  display: block;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.chip.role {
  height: 20px;
  font-size: 9.5px;
  justify-self: start;
}
.us-2fa {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 9.5px;
  color: var(--text-4);
}
.us-2fa svg {
  width: 13px;
  height: 13px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.7;
}
.us-2fa.on {
  color: var(--ok);
}
.us-last {
  min-width: 0;
}
.us-last b {
  display: block;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.us-last b.stale {
  color: var(--warn);
}
.us-last em {
  display: block;
  font-style: normal;
  font-size: 9px;
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 1px;
}
.us-last .pending-dot {
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--warn);
  margin-right: 5px;
}
.us-status {
  font-size: 9.5px;
  padding: 1px 6px;
  border-radius: 5px;
  justify-self: start;
  white-space: nowrap;
}
.us-status.on {
  color: var(--ok);
  background: color-mix(in srgb, var(--ok) 10%, transparent);
}
.us-status.off {
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}
.us-status.pending {
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 11%, transparent);
}
.us-chev {
  width: 13px;
  height: 13px;
  stroke: var(--text-4);
  fill: none;
  opacity: 0.5;
}
.us-row:hover .us-chev {
  opacity: 1;
  stroke: var(--accent);
}
.us-skeleton {
  padding: 6px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.sk-row {
  display: flex;
  gap: 10px;
  align-items: center;
}
.sk-a {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
}


.us-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 40px 0;
  color: var(--text-4);
  font-size: 12px;
}
.us-empty svg {
  width: 24px;
  height: 24px;
  stroke: currentColor;
  fill: none;
  opacity: 0.6;
}

/* 角色 */
.role-col {
  position: sticky;
  top: 4px;
}
.role-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 14px;
}
.rc {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 11px 12px;
  background: var(--surface-2);
}
.rc.violet {
  border-color: color-mix(in srgb, var(--violet) 22%, transparent);
  background: color-mix(in srgb, var(--violet) 6%, var(--surface-2));
}
.rc.ok {
  border-color: color-mix(in srgb, var(--ok) 20%, transparent);
  background: color-mix(in srgb, var(--ok) 5%, var(--surface-2));
}
.rc-top {
  display: flex;
  align-items: baseline;
  gap: 7px;
}
.rc-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-3);
}
.rc.violet .rc-dot {
  background: var(--violet);
}
.rc.ok .rc-dot {
  background: var(--ok);
}
.rc-top b {
  font-size: 12px;
  font-weight: 600;
}
.rc-cnt {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-3);
}
.rc p {
  margin: 5px 0 0;
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--text-3);
}
.rc-people {
  display: flex;
  align-items: center;
  gap: 3px;
  margin-top: 8px;
}
.rc-ava {
  width: 18px;
  height: 18px;
  border-radius: 6px;
  display: grid;
  place-items: center;
  font-size: 8.5px;
  font-weight: 600;
  color: var(--accent-ink);
  border: 1px solid var(--surface-2);
}
.rc-people em {
  font-style: normal;
  font-size: 9px;
  color: var(--text-4);
  margin-left: 3px;
}
.role-note {
  display: flex;
  gap: 7px;
  padding: 8px 10px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--info) 7%, transparent);
  font-size: 10px;
  line-height: 1.55;
  color: var(--text-3);
}
.role-note svg {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--info);
  fill: none;
  stroke-width: 1.8;
}
.role-note code {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--text-2);
}

/* 权限矩阵 */
.mx-card {
  overflow: hidden;
}
.mx-wrap {
  overflow-x: auto;
  padding: 4px 0 0;
}
.mx {
  width: 100%;
  border-collapse: collapse;
  min-width: 560px;
}
.mx th,
.mx td {
  text-align: left;
  padding: 9px 20px;
  font-size: 11.5px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.mx thead th {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.06em;
  color: var(--text-4);
  font-weight: 400;
  text-transform: uppercase;
  border-bottom: 1px solid var(--line);
}
.mx th:not(.mx-name),
.mx td:not(.mx-name) {
  width: 22%;
}
.mx .mx-name {
  color: var(--text-2);
}
.mh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-ui);
  font-size: 11px;
  letter-spacing: 0;
  color: var(--text-2);
  text-transform: none;
}
.mh i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-4);
}
.mh.violet i {
  background: var(--violet);
}
.mh.ok i {
  background: var(--ok);
}
.mx-group td {
  padding-top: 14px;
  padding-bottom: 5px;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: var(--text-4);
  text-transform: uppercase;
  border-bottom: 0;
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
}
.mx tbody tr:hover td:not(.mx-group td) {
  background: color-mix(in srgb, var(--text) 2.5%, transparent);
}
.perm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
}
.perm svg {
  width: 14px;
  height: 14px;
  stroke: var(--accent);
  fill: none;
  stroke-width: 1.9;
}
.perm em {
  font-style: normal;
  font-size: 9.5px;
  color: var(--text-3);
  border: 1px solid var(--line-2);
  border-radius: 4px;
  padding: 0 4px;
  line-height: 15px;
}
.perm i {
  font-style: normal;
  color: var(--text-4);
  opacity: 0.6;
}

.mxm {
  display: none;
  padding: 4px 14px 14px;
}
.mxm-g {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--text-4);
  padding: 12px 0 6px;
}
.mxm-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.mxm-l {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-2);
  line-height: 1.4;
}
.mxm-p {
  display: flex;
  gap: 4px;
  flex: 0 0 auto;
}
.pc {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 5px;
  border-radius: 5px;
  font-size: 9px;
  color: var(--text-4);
  background: color-mix(in srgb, var(--text) 5%, transparent);
  white-space: nowrap;
}
.pc .pd {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--text-4);
}
.pc .pd.violet {
  background: var(--violet);
}
.pc .pd.ok {
  background: var(--ok);
}
.pc b {
  font-weight: 500;
  font-family: var(--font-mono);
  font-size: 9px;
}
.pc.yes {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
}
.pc.read {
  color: var(--text-2);
  background: color-mix(in srgb, var(--text) 9%, transparent);
}

/* 抽屉 */
.ud-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ud-who {
  flex: 1;
  min-width: 0;
}
.ud-who .n {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  color: var(--text);
}
.ud-who .n em {
  font-style: normal;
  font-size: 8.5px;
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  border-radius: 4px;
  padding: 0 4px;
  line-height: 13px;
}
.ud-who .m {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-4);
  margin-top: 1px;
}
.ud-pending {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--warn) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--warn) 20%, transparent);
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-2);
}
.ud-pending svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  margin-top: 1px;
  stroke: var(--warn);
  fill: none;
}
.ud-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1px;
  background: var(--line);
  border: 1px solid var(--line);
  border-radius: 11px;
  overflow: hidden;
  margin-top: 14px;
}
.ud-cell {
  background: var(--surface);
  padding: 9px 11px;
  min-width: 0;
}
.ud-cell .k {
  display: block;
  font-size: 9.5px;
  color: var(--text-4);
}
.ud-cell .v {
  display: block;
  font-size: 12px;
  color: var(--text);
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ud-cell .v.mono {
  font-family: var(--font-mono);
  font-size: 10.5px;
}
.ud-h {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-4);
  margin: 18px 0 8px;
}
.role-pick {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.rp {
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
  padding: 10px 11px;
  text-align: left;
  cursor: pointer;
}
.rp:hover {
  border-color: var(--line-3);
}
.rp.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 7%, var(--surface-2));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 20%, transparent);
}
.rp-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.rp-top b {
  font-size: 12px;
}
.rp-check {
  margin-left: auto;
  font-style: normal;
  font-size: 11px;
  color: var(--accent);
}
.rp-desc {
  display: block;
  margin-top: 4px;
  font-size: 9.5px;
  line-height: 1.5;
  color: var(--text-3);
}
.role-save {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
}
.role-save span {
  flex: 1;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-2);
}
.ud-recent {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}
.ur-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  border: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
  background: transparent;
  cursor: pointer;
  text-align: left;
}
.ur-row:hover {
  background: color-mix(in srgb, var(--text) 3%, transparent);
}
.ur-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ok);
  flex: 0 0 auto;
}
.ur-dot.bad {
  background: var(--danger);
}
.ur-sum {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ur-t {
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--text-4);
}
.ur-more {
  padding: 8px 11px;
  border: 0;
  background: transparent;
  font-size: 10.5px;
  color: var(--text-3);
  cursor: pointer;
  text-align: left;
}
.ur-more:hover {
  color: var(--accent);
}
.ud-recent-skeleton {
  height: 96px;
  border-radius: 10px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--text) 5%, transparent), color-mix(in srgb, var(--text) 9%, transparent), color-mix(in srgb, var(--text) 5%, transparent));
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}
.ud-empty {
  padding: 14px;
  border: 1px dashed var(--line-2);
  border-radius: 10px;
  text-align: center;
  font-size: 11px;
  color: var(--text-4);
}

/* 邀请 */
.iv-label {
  display: block;
  font-size: 10px;
  font-family: var(--font-mono);
  letter-spacing: 0.05em;
  color: var(--text-4);
  margin: 4px 0 6px;
}
.iv-label + .iv-input {
  margin-bottom: 14px;
}
.iv-input {
  height: 38px;
}
.iv-roles {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.iv-role {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 11px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-2);
  text-align: left;
  cursor: pointer;
}
.iv-role b {
  font-size: 12px;
  color: var(--text);
}
.iv-role span {
  font-size: 9.5px;
  color: var(--text-3);
}
.iv-role.on {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 7%, var(--surface-2));
}
.iv-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 11px;
  color: var(--danger);
}
.iv-error svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  fill: none;
}
.iv-hint {
  margin-top: 12px;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-4);
}
.iv-done {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 0 14px;
}
.iv-check {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--ok) 12%, transparent);
  flex: 0 0 auto;
}
.iv-check svg {
  width: 18px;
  height: 18px;
  stroke: var(--ok);
  fill: none;
  stroke-width: 2;
}
.iv-done p {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-2);
}
.iv-done b {
  color: var(--text);
  font-weight: 500;
}
.iv-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.iv-link code {
  flex: 1;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1180px) {
  .us-grid {
    grid-template-columns: 1fr;
  }
  .role-col {
    position: static;
  }
  .role-body {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .role-note {
    grid-column: 1 / -1;
  }
}
@media (max-width: 900px) {
  .us-row {
    grid-template-columns: 34px minmax(0, 1fr) auto 14px;
    grid-template-areas:
      'ava id role chev'
      'ava last last last';
    row-gap: 3px;
  }
  .us-ava {
    grid-area: ava;
  }
  .us-id {
    grid-area: id;
  }
  .us-row .chip.role {
    grid-area: role;
  }
  .us-2fa {
    display: none;
  }
  .us-status {
    display: none;
  }
  /* 停用与待接受必须露出来，否则只剩一行灰字 */
  .us-status.off,
  .us-status.pending {
    display: inline-block;
    grid-column: 3;
    justify-self: end;
    margin-right: 18px;
  }
  .us-last {
    grid-area: last;
  }
  .us-chev {
    grid-area: chev;
  }
  .role-body {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 420px) {
  .pc {
    padding: 2px 4px;
    gap: 2px;
  }
  .pc b {
    font-size: 8.5px;
  }
  .mxm-row {
    gap: 6px;
  }
}
@media (max-width: 760px) {
  .us-card .card-head {
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .us-card .card-head h3 {
    white-space: nowrap;
  }
  .us-card .card-head .right {
    margin-left: 0;
    width: 100%;
  }
  .us-search {
    width: 100%;
  }
  .us-row {
    padding: 10px 14px;
  }
  .us-last em {
    display: none;
  }
  .ud-grid {
    grid-template-columns: 1fr 1fr;
  }
  .role-pick {
    grid-template-columns: 1fr;
  }
  .role-save {
    flex-direction: column;
    align-items: stretch;
  }
  .mx th,
  .mx td {
    padding: 8px 12px;
  }
  .mx-wrap {
    display: none;
  }
  .mxm {
    display: block;
  }
}
.ud-pwd {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 0 4px;
}
.ud-pwd input {
  height: 34px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--text);
  padding: 0 10px;
  font-size: 12px;
}
.ud-pwd-hint {
  font-size: 10.5px;
  color: var(--text-4);
  line-height: 1.5;
}
.ud-err {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--danger);
}
.ud-err svg {
  width: 14px;
  height: 14px;
}
.pc.grant {
  color: var(--info);
}
</style>
