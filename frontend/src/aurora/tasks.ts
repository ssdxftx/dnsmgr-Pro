/** 任务中心的统一模型：把五类调度任务归一成同一张表 */
import { api } from '../api';

export type TaskKind = 'switch' | 'optimize' | 'check' | 'deploy' | 'preheat';

export interface TaskVM {
  key: string;
  id: number;
  kind: TaskKind;
  title: string;
  target: string;
  schedule: string;
  active: boolean;
  lastRun: string;
  nextRun: string;
  status: 'ok' | 'warn' | 'fail' | 'idle';
  statusText: string;
  detail?: string;
  legacy: string;
  raw: any;
}

export const KIND_META: Record<TaskKind, { label: string; cls: string; tone: string }> = {
  switch: { label: '容灾切换', cls: 'deploy', tone: '#ffc46b' },
  optimize: { label: '优选 IP', cls: 'violet', tone: '#a78bfa' },
  check: { label: '解析检测', cls: 'dns', tone: '#7cc0ff' },
  deploy: { label: '证书部署', cls: 'cert', tone: '#2be8b0' },
  preheat: { label: '预热刷新', cls: 'cdn', tone: '#f472b6' },
};

export const KIND_ORDER: TaskKind[] = ['switch', 'optimize', 'check', 'deploy', 'preheat'];

/** 兼容各接口的返回形状：{code,data:{list,total}} / {code,data:[...]} / {list,total} */
function rowsOf(payload: any): any[] {
  const d = payload?.data !== undefined ? payload.data : payload;
  if (Array.isArray(d)) return d;
  if (Array.isArray(d?.list)) return d.list;
  if (Array.isArray(payload?.list)) return payload.list;
  return [];
}

function text(v: any): string {
  if (v === null || v === undefined || v === '') return '';
  return String(v);
}
function timeText(v: any): string {
  const s = text(v);
  if (!s || s === '0') return '';
  if (s === '未运行' || s === '无') return '';
  return s.replace('T', ' ').slice(0, 16);
}

/* ---------------- 容灾切换 ---------------- */
function adaptSwitch(r: any): TaskVM {
  const domain = text(r.domain || r.domain_name);
  const rr = text(r.rr);
  const active = Number(r.active) === 1 || r.active === true;
  const last = timeText(r.updatetimestr || r.updatetime);
  const next = timeText(r.nexttimestr || r.nexttime);
  const once = Number(r.type) !== 1;
  return {
    key: `switch-${r.id}`,
    id: Number(r.id),
    kind: 'switch',
    title: rr && rr !== '@' ? `${rr}.${domain}` : domain || `切换策略 #${r.id}`,
    target: `${rr || '@'} 记录切换`,
    schedule: once ? '单次执行' : text(r.cycletxt) || '周期执行',
    active,
    lastRun: last,
    nextRun: next,
    status: !active ? 'idle' : last ? 'ok' : 'idle',
    statusText: !active ? '已暂停' : last ? '已执行' : '待执行',
    detail: text(r.remark),
    legacy: '/schedule',
    raw: r,
  };
}

/* ---------------- 优选 IP ---------------- */
function adaptOptimize(r: any): TaskVM {
  const domain = text(r.domain || r.domain_name || r.rr);
  const active = Number(r.active) === 1 || r.active === true;
  const failed = Number(r.status) === 2 || !!text(r.errmsg);
  const last = timeText(r.updatetime);
  const cycleNum = Number(r.cycle || r.interval || 0);
  return {
    key: `optimize-${r.id}`,
    id: Number(r.id),
    kind: 'optimize',
    title: domain || `优选任务 #${r.id}`,
    target: [text(r.cdn_type), text(r.ip_type)].filter(Boolean).join(' · ') || 'Cloudflare',
    schedule: cycleNum > 0 ? `每 ${cycleNum >= 60 ? `${Math.round(cycleNum / 60)} 小时` : `${cycleNum} 分钟`}` : text(r.cycletxt) || '周期执行',
    active,
    lastRun: last,
    nextRun: timeText(r.nexttime),
    status: !active ? 'idle' : failed ? 'fail' : last ? 'ok' : 'idle',
    statusText: !active ? '已暂停' : failed ? '采集失败' : last ? '正常' : '待执行',
    detail: text(r.errmsg),
    legacy: '/optimize',
    raw: r,
  };
}

/* ---------------- 解析检测 ---------------- */
function adaptCheck(r: any): TaskVM {
  const domain = text(r.domain_name || r.domain);
  const sub = text(r.sub);
  const active = Number(r.active) === 1 || r.active === true;
  const issue = Number(r.issue_count || 0);
  const cycle = text(r.cycle);
  const schedule =
    cycle === 'daily'
      ? `每天 ${text(r.run_time) || '04:00'}`
      : cycle === 'interval'
        ? `每 ${Number(r.interval_min) || 30} 分钟`
        : cycle === 'hourly'
          ? '每小时'
          : cycle || '手动';
  return {
    key: `check-${r.id}`,
    id: Number(r.id),
    kind: 'check',
    title: text(r.name) || `检测任务 #${r.id}`,
    target: sub ? `${sub}.${domain}` : domain,
    schedule,
    active,
    lastRun: timeText(r.last_run),
    nextRun: timeText(r.next_run),
    status: !active ? 'idle' : issue > 0 ? 'warn' : 'ok',
    statusText: !active ? '已暂停' : issue > 0 ? `${issue} 条异常` : '解析正常',
    detail: text(r.types) ? `检测类型：${text(r.types)}` : '',
    legacy: '/dns-check',
    raw: r,
  };
}

/* ---------------- 证书部署 ---------------- */
function adaptDeploy(r: any): TaskVM {
  const active = Number(r.active) === 1 || r.active === true;
  const st = Number(r.status);
  const domains = Array.isArray(r.domains) ? r.domains.join('、') : text(r.domains);
  const status: TaskVM['status'] = !active ? 'idle' : st < 0 ? 'fail' : st === 1 ? 'ok' : 'warn';
  return {
    key: `deploy-${r.id}`,
    id: Number(r.id),
    kind: 'deploy',
    title: text(r.remark) || text(r.typename) || `部署任务 #${r.id}`,
    target: domains || '证书目标',
    schedule: '证书签发 / 续期后触发',
    active,
    lastRun: timeText(r.lasttime),
    nextRun: '',
    status,
    statusText: !active ? '已暂停' : st < 0 ? '部署失败' : st === 1 ? '已部署' : '待部署',
    detail: text(r.typename),
    legacy: '/deploy-tasks',
    raw: r,
  };
}

/* ---------------- 预热 / 刷新 ---------------- */
function adaptPreheat(r: any): TaskVM {
  const active = Number(r.active) === 1 || r.active === true;
  const raw = text(r.cycle);
  const cycle =
    raw === 'interval'
      ? `每 ${Number(r.interval_min) || 60} 分钟`
      : raw === 'daily'
        ? `每天 ${text(r.run_time) || '00:00'}`
        : raw;
  return {
    key: `preheat-${r.id}`,
    id: Number(r.id),
    kind: 'preheat',
    title: text(r.name) || `预热任务 #${r.id}`,
    target:
      [r.op === 'purge' ? '刷新' : '预热', r.url_count ? `${r.url_count} 条 URL` : ''].filter(Boolean).join(' · ') ||
      'CDN 预热',
    schedule: cycle || '周期执行',
    active,
    lastRun: timeText(r.last_run),
    nextRun: timeText(r.next_run),
    status: !active ? 'idle' : timeText(r.last_run) ? 'ok' : 'idle',
    statusText: !active ? '已暂停' : timeText(r.last_run) ? '正常' : '待执行',
    detail: '',
    legacy: '/preheat-tasks',
    raw: r,
  };
}

export interface TaskBuckets {
  switch: any[];
  optimize: any[];
  check: any[];
  deploy: any[];
  preheat: any[];
}

export function adaptTasks(buckets: TaskBuckets): TaskVM[] {
  return [
    ...buckets.switch.map(adaptSwitch),
    ...buckets.optimize.map(adaptOptimize),
    ...buckets.check.map(adaptCheck),
    ...buckets.deploy.map(adaptDeploy),
    ...buckets.preheat.map(adaptPreheat),
  ];
}

export { rowsOf };

/* ---------------- 取数与操作（任务中心 / 调度日历共用） ---------------- */
export async function fetchTasks(): Promise<TaskVM[]> {
  let failed = 0;
  const get = async (url: string) => {
    try {
      const res = await api<any>('GET', url);
      if (res && typeof res === 'object' && 'code' in res && Number(res.code) !== 0) {
        failed += 1;
        return null;
      }
      return res;
    } catch {
      failed += 1;
      return null;
    }
  };
  const [sw, op, ck, dp, ph] = await Promise.all([
    get('/schedule/tasks?limit=100&offset=0'),
    get('/optimize/tasks?limit=100&offset=0'),
    get('/dns-check/tasks'),
    get('/deploy/tasks?limit=100&offset=0'),
    get('/cdn/preheat-tasks?basic=1'),
  ]);
  // 任一类任务取不到都不能静默丢掉：任务中心 / 调度日历要区分「没有任务」与「加载失败」，
  // 少一类还显示正常列表，会让人以为那些任务被删了。
  if (failed) throw new Error('任务数据加载失败');
  return adaptTasks({
    switch: rowsOf(sw),
    optimize: rowsOf(op),
    check: rowsOf(ck),
    deploy: rowsOf(dp),
    preheat: rowsOf(ph),
  });
}

const ENDPOINTS: Record<TaskKind, { base: string; run: string; toggle: string }> = {
  switch: { base: '/schedule/tasks', run: 'run', toggle: 'active' },
  optimize: { base: '/optimize/tasks', run: 'run', toggle: 'active' },
  check: { base: '/dns-check/tasks', run: 'run', toggle: 'toggle' },
  deploy: { base: '/deploy/tasks', run: 'process', toggle: 'setactive' },
  preheat: { base: '/cdn/preheat-tasks', run: 'run', toggle: 'toggle' },
};

/** 立即运行一次；返回任务的新「上次运行」时间 */
export async function runTaskNow(t: TaskVM): Promise<string> {
  const e = ENDPOINTS[t.kind];
  await api('POST', `${e.base}/${t.id}/${e.run}`, {});
  return nowMinute();
}

export async function setTaskActiveById(kind: TaskKind, id: number, active: boolean): Promise<void> {
  const e = ENDPOINTS[kind];
  await api('POST', `${e.base}/${id}/${e.toggle}`, { active: active ? 1 : 0 });
}

export async function setTaskActive(t: TaskVM, active: boolean): Promise<void> {
  return setTaskActiveById(t.kind, t.id, active);
}

/** 删除任务：五类任务的删除接口形状一致，直接按 kind 拼 */
export async function deleteTaskById(kind: TaskKind, id: number): Promise<void> {
  const e = ENDPOINTS[kind];
  await api('DELETE', `${e.base}/${id}`);
}

/** 任务的定时形态：决定「改时间」时该动哪个字段 */
export type ScheduleForm = 'daily' | 'interval' | 'cycle' | 'once';

/**
 * 优选 IP 的周期是后端按 provider 推的，表单里没有对应字段；
 * 证书部署是事件触发；遇到不认识的周期值也返回 null，避免静默改语义。
 */
export function scheduleFormOf(t: TaskVM): ScheduleForm | null {
  if (t.kind === 'switch') return Number(t.raw?.type) === 1 ? 'cycle' : 'once';
  if (t.kind === 'check' || t.kind === 'preheat') {
    const c = String(t.raw?.cycle || 'daily');
    if (c === 'daily') return 'daily';
    if (c === 'interval') return 'interval';
  }
  return null;
}

/** 日历里的 key 形如 switch-12，用它反推任务 id */
export function taskIdOfKey(key: string): number {
  const raw = key.slice(key.lastIndexOf('-') + 1);
  return Number(raw) || 0;
}

export function kindOfKey(key: string): TaskKind {
  return key.slice(0, key.lastIndexOf('-')) as TaskKind;
}

export function nowMinute(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------------- 运行记录 ---------------- */
export const JOB_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: '排队中', cls: 'neutral' },
  running: { label: '运行中', cls: 'info' },
  success: { label: '成功', cls: 'ok' },
  partial: { label: '部分成功', cls: 'warn' },
  failed: { label: '失败', cls: 'danger' },
};

export const JOB_TYPE: Record<string, string> = {
  'cert.orders.process': '证书申请',
  'cert.deploy.process': '证书部署',
  'expire.scan': '到期扫描',
  'cdn.preheat': 'CDN 预热',
  'cdn.purge': '缓存刷新',
};

export function jobTypeLabel(t: string): string {
  if (!t) return '未知作业';
  if (JOB_TYPE[t]) return JOB_TYPE[t];
  // 任务型作业：task.<kind>:<id>，显示任务类型而不是原始 type
  const tm = /^task\.([a-z-]+):(\d+)$/.exec(t);
  if (tm) {
    const k = (tm[1] === 'schedule' ? 'switch' : tm[1] === 'dns-check' ? 'check' : tm[1]) as TaskKind;
    if (KIND_META[k]) return KIND_META[k].label;
  }
  if (t.startsWith('dmonitor.run')) return '可用性检测';
  if (t.startsWith('cdn.')) return `CDN ${t.slice(4)}`;
  return t;
}

export function jobDuration(row: any): string {
  const start = row.started_at || row.created_at;
  const end = row.finished_at;
  if (!start || !end) return '—';
  const a = new Date(String(start).replace(' ', 'T')).getTime();
  const b = new Date(String(end).replace(' ', 'T')).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '—';
  const s = Math.round((b - a) / 1000);
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
  return `${Math.floor(s / 3600)} 时 ${Math.floor((s % 3600) / 60)} 分`;
}
