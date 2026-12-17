/**
 * 解析监控（容灾切换）· 数据模型
 *
 * 这一页以前是照设计稿做的「四条线路拨测」：system / alidns / dnspod 各给一个值，
 * 比对哪个不一致。后端根本没有「线路」这个概念——它有另一套东西：
 *
 *   dmtask  一条解析记录的看护策略
 *           主值 / 备用值、检测方式（Ping / TCP / HTTP）、间隔、连续失败几次才动手
 *           type: 0 仅监控 · 1 暂停解析 · 2 主备切换 · 3 条件开启
 *   dmlog   每次动作的记录：0 失败 · 1 切到备用 / 暂停 · 2 切回主值 / 恢复
 *
 * 所以这里按后端的样子建模：一条策略 = 一条解析记录 + 一个动作。
 * 「值对不对」不是四条线路投票，而是：探这个主值通不通，连续失败 N 次后按策略动手。
 */

export type TaskState = 'ok' | 'failing' | 'switched' | 'off';

export interface DmTask {
  id: number;
  did: number;
  domain?: string;
  rr: string;
  recordid: string;
  /** 0 仅监控 / 1 暂停解析 / 2 主备切换 / 3 条件开启 */
  type: number;
  main_value: string;
  backup_value?: string | null;
  /** 0 Ping / 1 TCP / 2 HTTP */
  checktype: number;
  checkurl?: string | null;
  tcpport?: number | null;
  frequency: number;
  cycle: number;
  timeout: number;
  proxy?: number;
  cdn?: number;
  remark?: string | null;
  active: number;
  /** 0 主值正常 / 1 已切到备用（或已暂停、条件已满足） */
  status: number;
  errcount?: number;
  checktime?: number;
  checknexttime?: number;
  switchtime?: number;
  addtime?: number;
  addtimestr?: string;
  checktimestr?: string;
  switch_count?: number;
  fail_count?: number;
}

export interface DmLog {
  id: number;
  taskid: number;
  /** 0 失败 / 1 切到备用（暂停） / 2 切回主值（恢复） */
  action: number;
  errmsg?: string | null;
  date: string;
}

export interface DmOverview {
  run_count: number;
  run_time: string;
  run_state: number;
  run_error?: string | null;
  switch_count: number;
  fail_count: number;
}

export const TASK_TYPES = [
  { value: 0, label: '仅监控', short: '监控', note: '只探测并记录，不改解析。连续失败只记日志与通知' },
  { value: 1, label: '暂停解析', short: '暂停', note: '连续失败后把这条解析暂停（返回空答案）' },
  { value: 2, label: '主备切换', short: '主备', note: '连续失败后把记录值改成备用值；主值恢复后切回' },
  { value: 3, label: '条件开启', short: '条件', note: '同主机名下仍有暂停策略时，这条保持开启；没有时自动暂停' },
];

/**
 * 三种探测方式看的是不同的字段：
 *   Ping / TCP  探 main_value；checkurl 是可选的「覆盖 IP」（填了就不解析主值，直接探这个 IP）
 *   HTTP        探 checkurl（URL，必填）；main_value 是「强制解析到的 IP」（可选）
 */
export const CHECK_TYPES = [
  { value: 0, label: 'Ping', targetLabel: '覆盖 IP（可选）', placeholder: '留空则探测主值' },
  { value: 1, label: 'TCP', targetLabel: '覆盖 IP（可选）', placeholder: '留空则探测主值', hasPort: true },
  { value: 2, label: 'HTTP', targetLabel: '检测 URL（必填）', placeholder: 'https://example.com/health' },
];

export const STATE_META: Record<TaskState, { label: string; tone: string }> = {
  ok: { label: '正常', tone: 'ok' },
  failing: { label: '连续失败', tone: 'warn' },
  switched: { label: '已触发', tone: 'danger' },
  off: { label: '已停用', tone: 'muted' },
};

export function taskTypeOf(v: number) {
  return TASK_TYPES.find((x) => x.value === Number(v)) || TASK_TYPES[0];
}
export function checkTypeOf(v: number) {
  return CHECK_TYPES.find((x) => x.value === Number(v)) || CHECK_TYPES[0];
}

export function fqdnOf(t: Pick<DmTask, 'rr' | 'domain'>): string {
  const rr = String(t.rr || '').trim();
  const d = String(t.domain || '').trim();
  if (!d) return rr;
  return !rr || rr === '@' ? d : `${rr}.${d}`;
}

/** 列表与抽屉上的一句话状态 */
export function stateOf(t: DmTask): TaskState {
  if (Number(t.active) !== 1) return 'off';
  if (Number(t.status) === 1) return 'switched';
  if (Number(t.errcount || 0) > 0) return 'failing';
  return 'ok';
}

/** 已触发时，动作发生在谁身上（不同类型的「切」含义不同） */
export function switchedText(t: DmTask): string {
  if (t.type === 2) return `当前值已切到备用 ${t.backup_value || ''}`.trim();
  if (t.type === 1) return '这条解析已被暂停';
  if (t.type === 3) return '条件已满足，解析处于开启状态';
  return '仅监控，不会改解析';
}

/** 检测什么：Ping/TCP 探主值（可带端口），HTTP 探一个 URL */
export function targetOf(t: DmTask): string {
  if (Number(t.checktype) === 2) return String(t.checkurl || '—');
  const base = String(t.main_value || '—');
  const withPort = t.checktype === 1 && t.tcpport ? `${base}:${t.tcpport}` : base;
  return t.checkurl ? `${withPort}（覆盖 IP ${t.checkurl}）` : withPort;
}

/** 连续失败到第几次才动手 */
export function confirmText(t: DmTask): string {
  const n = Math.max(1, Number(t.cycle) || 1);
  if (t.type === 0) return `连续失败 ${n} 次记一条日志`;
  return `连续失败 ${n} 次${t.type === 2 ? '切到备用' : t.type === 1 ? '暂停解析' : '开启解析'}`;
}

/** 检测间隔：后端单位是秒，页面上翻成人话 */
export function fmtEvery(sec: number): string {
  const s = Math.max(1, Number(sec) || 1);
  if (s < 60) return `${s} 秒`;
  if (s % 3600 === 0) return `${s / 3600} 小时`;
  if (s % 60 === 0) return `${s / 60} 分钟`;
  return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

export function fmtAgo(unix?: number): string {
  const t = Number(unix || 0);
  if (!t) return '从未';
  const diff = Math.round(Date.now() / 1000 - t);
  if (diff < 0) return '刚刚';
  if (diff < 60) return `${diff} 秒前`;
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

export function fmtNext(unix?: number): string {
  const t = Number(unix || 0);
  if (!t) return '待调度';
  const diff = Math.round(t - Date.now() / 1000);
  if (diff <= 0) return '即将检测';
  if (diff < 60) return `${diff} 秒后`;
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m} 分钟后`;
  return `${Math.floor(m / 60)} 小时后`;
}

/** 日志动作翻译：同一个 action 在主备任务和暂停任务下含义不同 */
export function actionLabel(t: Pick<DmTask, 'type'> | null, action: number): { label: string; tone: string } {
  const type = Number(t?.type ?? 2);
  if (action === 1) {
    return type === 2
      ? { label: '切到备用', tone: 'danger' }
      : type === 1
        ? { label: '暂停解析', tone: 'danger' }
        : { label: '开启解析', tone: 'ok' };
  }
  if (action === 2) {
    return type === 2
      ? { label: '切回主值', tone: 'ok' }
      : type === 1
        ? { label: '恢复解析', tone: 'ok' }
        : { label: '暂停解析', tone: 'warn' };
  }
  return { label: '探测失败', tone: 'warn' };
}

/** 「主值 → 备用」展示用；非主备任务没有备用值 */
export function pairOf(t: DmTask): { main: string; backup: string } {
  return { main: String(t.main_value || '—'), backup: String(t.backup_value || '') };
}
