/**
 * 定时变更 · 数据模型
 *
 * 后端表是 sctask：一条记录一条策略，字段很直白——
 *   type=1 周期（cycle: 0 每天 / 1 每周 / 2 每月）、type≠1 单次
 *   switchtype: 0|4 修改解析、1 启用、2 暂停、3 删除
 *   switchdate: 每周 0-6（0=周日）、每月 1-31
 *   switchtime: 周期 HH:mm、单次 YYYY-MM-DD HH:mm
 *   recordinfo: 提交计划时那条记录的 JSON（Value / Line / TTL），执行修改时要用 Line 与 TTL
 *
 * 这里不做「当前值」的假装：页面能拿到的只有提交时的快照 Value，
 * 执行时也不比对人工改动。所以文案说「提交时」「执行时会写入」，不说「会跳过」。
 */

export type ChangeAction = 'modify' | 'enable' | 'pause' | 'delete';
export type PlanPattern = 'once' | 'daily' | 'weekly' | 'monthly';
export type RunResult = 'ok' | 'failed' | 'skipped';

export interface SchedulePlan {
  id: number;
  did: number;
  rr: string;
  domain: string;
  fqdn: string;
  recordId: string;
  line: string;
  /** recordinfo 里的 TTL；解析失败为 null */
  ttl: number | null;
  /** 提交计划时记录的值（recordinfo.Value），不是实时值 */
  snapshot: string | null;
  action: ChangeAction;
  /** 目标值；只有修改解析有 */
  after: string | null;
  pattern: PlanPattern;
  /** 周期计划：HH:mm */
  time: string;
  /** UI 口径 1=周一 … 7=周日；仅每周 */
  weekday?: number;
  /** 1-31；仅每月 */
  monthDay?: number;
  /** 单次计划的日期时间（本地 YYYY-MM-DD HH:mm）；仅单次 */
  onceAt?: string | null;
  active: boolean;
  remark: string;
  addtime: string;
  /** 最近一次执行时间（unix 秒，0=从未） */
  lastAt: number;
  /** 下次执行时间（unix 秒，0=无） */
  nextAt: number;
  /** 连续失败次数（后端 retry） */
  retry: number;
  /** 修改解析时 recordinfo 是否有 Line / TTL；缺了到点会直接失败 */
  recordinfoOk: boolean;
  /** 解析出的后端原始错误，用于说明 recordinfo 损坏 */
  recordinfoBad?: string;
}

export interface SwitchBeat {
  code: string;
  times: string[];
}

export interface ScheduleHealth {
  days: string[];
  beats: Record<string, SwitchBeat>;
  recordedDays?: number;
}

export const ACTION_META: Record<ChangeAction, { label: string; short: string; tone: string; verb: string }> = {
  modify: { label: '修改记录值', short: '修改', tone: 'info', verb: '改成' },
  enable: { label: '启用记录', short: '启用', tone: 'ok', verb: '启用' },
  pause: { label: '暂停解析', short: '暂停', tone: 'warn', verb: '暂停' },
  delete: { label: '删除记录', short: '删除', tone: 'danger', verb: '删除' },
};

export const WEEKDAYS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const pad = (n: number) => String(n).padStart(2, '0');

export function fmtClock(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function monthDay(d: Date): string {
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 今天 / 明天 / 周三 / 12 月 20 日 */
export function dayLabel(d: Date, from = new Date()): string {
  const diff = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
      new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) /
      86400000,
  );
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  if (diff > 2 && diff < 7) return WEEKDAYS[d.getDay() === 0 ? 7 : d.getDay()];
  return monthDay(d);
}

export function actionOfSwitchtype(v: any): ChangeAction {
  const n = Number(v);
  if (n === 1) return 'enable';
  if (n === 2) return 'pause';
  if (n === 3) return 'delete';
  return 'modify';
}

export function switchtypeOfAction(a: ChangeAction): number {
  if (a === 'enable') return 1;
  if (a === 'pause') return 2;
  if (a === 'delete') return 3;
  return 0;
}

/** 后端 switchdate 的星期是 0=周日…6=周六；页面按 1=周一…7=周日 */
export function uiWeekdayFromBackend(v: any): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 6) return 1;
  return n === 0 ? 7 : n;
}

export function backendWeekdayFromUi(v: number): number {
  return Number(v) === 7 ? 0 : Number(v);
}

function parseRecordInfo(raw: any): { ok: boolean; value: string | null; line: string; ttl: number | null; bad?: string } {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, value: null, line: '', ttl: null };
  let obj: any = null;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, value: null, line: '', ttl: null, bad: 'recordinfo 不是合法 JSON' };
  }
  if (!obj || typeof obj !== 'object') return { ok: false, value: null, line: '', ttl: null, bad: 'recordinfo 为空' };
  const line = String(obj.Line ?? '').trim();
  const ttl = Number(obj.TTL);
  const value = obj.Value === undefined || obj.Value === null ? null : String(obj.Value);
  return {
    ok: !!line && Number.isFinite(ttl) && ttl > 0,
    value,
    line,
    ttl: Number.isFinite(ttl) && ttl > 0 ? ttl : null,
  };
}

function parseOnceAt(switchtime: any): string | null {
  const s = String(switchtime ?? '').trim().replace('T', ' ');
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ ](\d{1,2}):(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]} ${pad(Number(m[4]))}:${m[5]}`;
}

function tsText(ts: any): string {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  return fmtTimestamp(n);
}

/** 后端给 unix 秒，列表里另外带 updatetimestr / nexttimestr；两者都兼容 */
function toUnix(v: any): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  const d = new Date(String(v).replace(' ', 'T'));
  const t = d.getTime();
  return Number.isNaN(t) ? 0 : Math.floor(t / 1000);
}

/** unix 秒 → 本地 YYYY-MM-DD HH:mm:ss */
export function fmtTimestamp(ts: any): string {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const d = new Date(n * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function planFromTask(r: any): SchedulePlan {
  const did = Number(r.did || 0);
  const rr = String(r.rr ?? '');
  const domain = String(r.domain || r.domain_name || '');
  const fqdn = rr === '@' ? domain : rr ? `${rr}.${domain}` : domain;
  const action = actionOfSwitchtype(r.switchtype);
  const once = Number(r.type) !== 1;
  const cycle = Number(r.cycle || 0);
  const info = parseRecordInfo(r.recordinfo);
  const pattern: PlanPattern = once ? 'once' : cycle === 1 ? 'weekly' : cycle === 2 ? 'monthly' : 'daily';
  const active = Number(r.active) === 1 || r.active === true;
  return {
    id: Number(r.id),
    did,
    rr,
    domain,
    fqdn: fqdn || `任务 #${r.id}`,
    recordId: String(r.recordid ?? ''),
    line: info.line || String(r.line || ''),
    ttl: info.ttl,
    snapshot: info.value,
    action,
    after: action === 'modify' ? String(r.value ?? '') : null,
    pattern,
    time: once ? String(parseOnceAt(r.switchtime) || '').slice(11, 16) : String(r.switchtime ?? '').slice(0, 5),
    weekday: pattern === 'weekly' ? uiWeekdayFromBackend(r.switchdate) : undefined,
    monthDay: pattern === 'monthly' ? Number(r.switchdate) || 1 : undefined,
    onceAt: once ? parseOnceAt(r.switchtime) : null,
    active,
    remark: String(r.remark ?? ''),
    addtime: String(r.addtimestr || tsText(r.addtime) || ''),
    lastAt: toUnix(r.updatetime) || toUnix(r.updatetimestr),
    nextAt: toUnix(r.nexttime) || toUnix(r.nexttimestr),
    retry: Number(r.retry) || 0,
    recordinfoOk: action === 'modify' ? info.ok : true,
    recordinfoBad: info.bad,
  };
}

function buildAt(date: Date, hhmm: string): Date {
  const [hh, mm] = String(hhmm || '00:00').split(':').map(Number);
  const d = new Date(date);
  d.setHours(Number.isFinite(hh) ? hh : 0, Number.isFinite(mm) ? mm : 0, 0, 0);
  return d;
}

function daysInMonth(y: number, mIdx: number) {
  return new Date(y, mIdx + 1, 0).getDate();
}

export function nextRunOf(p: SchedulePlan, from = new Date()): Date | null {
  if (p.pattern === 'once') {
    if (!p.onceAt) return null;
    const d = new Date(p.onceAt.replace(' ', 'T') + ':00');
    if (Number.isNaN(d.getTime()) || d.getTime() <= from.getTime()) return null;
    return d;
  }
  if (p.pattern === 'daily') {
    const d = buildAt(from, p.time);
    if (d.getTime() <= from.getTime()) d.setDate(d.getDate() + 1);
    return d;
  }
  if (p.pattern === 'weekly') {
    const d = buildAt(from, p.time);
    const target = p.weekday || 1;
    const cur = d.getDay() === 0 ? 7 : d.getDay();
    let delta = (target - cur + 7) % 7;
    if (delta === 0 && d.getTime() <= from.getTime()) delta = 7;
    d.setDate(d.getDate() + delta);
    return d;
  }
  // monthly：本月该日（超过当月天数取月末）；已过就下个月
  const day = Math.max(1, Math.min(31, p.monthDay || 1));
  const y = from.getFullYear();
  const m = from.getMonth();
  let d = buildAt(new Date(y, m, Math.min(day, daysInMonth(y, m))), p.time);
  if (d.getTime() <= from.getTime()) {
    const nm = m + 1;
    const ny = y + Math.floor(nm / 12);
    const mIdx = ((nm % 12) + 12) % 12;
    d = buildAt(new Date(ny, mIdx, Math.min(day, daysInMonth(ny, mIdx))), p.time);
  }
  return d;
}

export function nextRunsOf(p: SchedulePlan, n: number, from = new Date()): Date[] {
  const first = nextRunOf(p, from);
  if (!first) return [];
  if (p.pattern === 'once') return [first];
  const out: Date[] = [first];
  for (let i = 1; i < n; i++) {
    const prev = out[out.length - 1];
    if (p.pattern === 'daily') {
      const d = new Date(prev);
      d.setDate(d.getDate() + 1);
      out.push(d);
    } else if (p.pattern === 'weekly') {
      const d = new Date(prev);
      d.setDate(d.getDate() + 7);
      out.push(d);
    } else {
      const day = Math.max(1, Math.min(31, p.monthDay || 1));
      const nm = prev.getMonth() + 1;
      const ny = prev.getFullYear() + Math.floor(nm / 12);
      const mIdx = nm % 12;
      out.push(buildAt(new Date(ny, mIdx, Math.min(day, daysInMonth(ny, mIdx))), p.time));
    }
  }
  return out;
}

/** 计划怎么说：每天 00:00 / 每周一 09:00 / 每月 15 日 02:00 / 单次 · 12 月 20 日 02:00 */
export function patternText(p: SchedulePlan, next?: Date | null): string {
  if (p.pattern === 'daily') return `每天 ${p.time}`;
  if (p.pattern === 'weekly') return `每${WEEKDAYS[p.weekday || 1]} ${p.time}`;
  if (p.pattern === 'monthly') return `每月 ${p.monthDay || 1} 日 ${p.time}`;
  if (p.onceAt) return `单次 · ${p.onceAt.slice(5, 10).replace('-', ' 月 ')} 日 ${p.onceAt.slice(11, 16)}`;
  if (!next) return '单次 · 未排期';
  return `单次 · ${monthDay(next)} ${p.time}`;
}

export function fmtIn(min: number | null): string {
  if (min == null) return '—';
  if (min <= 0) return '即将执行';
  const m = Math.round(min);
  if (m < 60) return `${m} 分钟后`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} 小时${m % 60 ? ` ${m % 60} 分` : ''}后`;
  return `${Math.floor(h / 24)} 天后`;
}

export function fmtAgoTs(ts: number, from = Date.now()): string {
  if (!ts) return '—';
  const min = Math.max(0, (from - ts * 1000) / 60000);
  return fmtAgo(min);
}

export function fmtAgo(min: number): string {
  const m = Math.round(min);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时${m % 60 ? ` ${m % 60} 分` : ''}前`;
  return `${Math.floor(h / 24)} 天${h % 24 ? ` ${h % 24} 小时` : ''}前`;
}

export function nextText(p: SchedulePlan, from = new Date()): string {
  if (!p.active) return '已暂停';
  const next = nextRunOf(p, from);
  if (!next) return p.pattern === 'once' ? '未排期' : '—';
  return fmtIn((next.getTime() - from.getTime()) / 60000);
}

/** 这次到底改什么：一句话，抽屉和列表共用 */
export function changeText(p: SchedulePlan): string {
  if (p.action === 'modify') return p.after ? `${p.snapshot || '（无快照）'} → ${p.after}` : `改成（未填目标值）`;
  if (p.action === 'enable') return '启用这条记录';
  if (p.action === 'pause') return '暂停解析';
  return '删除这条记录';
}

/** 未来 7 天议程：按天分组，用于页面上那条横向时间轴 */
export function agendaOf(plans: SchedulePlan[], from = new Date()) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    d.setHours(0, 0, 0, 0);
    return {
      date: d,
      key: dayKey(d),
      label: dayLabel(d, from),
      weekday: WEEKDAYS[d.getDay() === 0 ? 7 : d.getDay()],
      entries: [] as { plan: SchedulePlan; at: Date }[],
    };
  });
  for (const p of plans) {
    if (!p.active) continue;
    for (const t of nextRunsOf(p, 8, from)) {
      const hit = days.find((d) => d.key === dayKey(t));
      if (hit) hit.entries.push({ plan: p, at: t });
    }
  }
  for (const d of days) d.entries.sort((a, b) => a.at.getTime() - b.at.getTime());
  return days;
}

/** 同一条记录（同域名同主机记录）、30 分钟内有两条启用的计划：后跑的会覆盖先跑的 */
export function conflictMap(plans: SchedulePlan[], from = new Date()): Map<number, { other: number; gapMin: number; message: string }> {
  const map = new Map<number, { other: number; gapMin: number; message: string }>();
  const active = plans.filter((p) => p.active);
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.fqdn !== b.fqdn) continue;
      let best: { gap: number; at: Date } | null = null;
      for (const ta of nextRunsOf(a, 8, from)) {
        for (const tb of nextRunsOf(b, 8, from)) {
          const gap = Math.abs(ta.getTime() - tb.getTime()) / 60000;
          if (gap > 30) continue;
          if (!best || ta.getTime() < best.at.getTime()) best = { gap, at: ta.getTime() <= tb.getTime() ? ta : tb };
        }
      }
      if (!best) continue;
      const msg =
        best.gap < 1
          ? `和 #${b.id} 在 ${monthDay(best.at)} ${fmtClock(best.at)} 同一分钟执行`
          : `和 #${b.id} 的执行时间只差 ${Math.round(best.gap)} 分钟（最近一次 ${monthDay(best.at)} ${fmtClock(best.at)}）`;
      if (!map.has(a.id)) map.set(a.id, { other: b.id, gapMin: best.gap, message: msg });
      if (!map.has(b.id)) map.set(b.id, { other: a.id, gapMin: best.gap, message: msg });
    }
  }
  return map;
}

export interface RiskRow {
  key: string;
  label: string;
  state: 'ok' | 'warn' | 'danger';
  note: string;
}

/** 执行前检查：只给能站得住的判断，不编「当前值」 */
export function riskOf(p: SchedulePlan, conflicts: Map<number, { message: string }>, todayFailed = false): RiskRow[] {
  const rows: RiskRow[] = [];

  if (p.action === 'modify') {
    if (!p.recordinfoOk) {
      rows.push({
        key: 'recordinfo',
        label: '解析记录信息（Line / TTL）',
        state: 'danger',
        note: p.recordinfoBad || 'recordinfo 里缺 Line 或 TTL，到点执行会直接失败并停用',
      });
    } else if (!p.after) {
      rows.push({ key: 'target', label: '目标值', state: 'danger', note: '没有填目标值，后端在创建时就会拒绝' });
    } else if (p.snapshot !== null && p.after === p.snapshot) {
      rows.push({
        key: 'target',
        label: '目标值',
        state: 'warn',
        note: '和提交计划时的记录值一样；如果这期间没人改过，执行后等于没变',
      });
    } else {
      rows.push({ key: 'target', label: '目标值', state: 'ok', note: `提交时 ${p.snapshot || '—'} → 到点写成 ${p.after}` });
    }
  } else if (p.action === 'delete') {
    rows.push({ key: 'target', label: '删除影响', state: 'danger', note: '删除后这条记录不再解析，所有依赖它的请求都会失败' });
  } else {
    rows.push({
      key: 'target',
      label: '动作',
      state: p.action === 'pause' ? 'warn' : 'ok',
      note: p.action === 'pause' ? '到点暂停解析' : '到点启用解析',
    });
  }

  if (p.active && p.pattern === 'once' && !p.onceAt) {
    rows.push({
      key: 'schedule',
      label: '下次执行时间',
      state: 'danger',
      note: '单次计划没有可解析的执行时间，后端会按「未排期」处理：永远不会执行',
    });
  } else if (p.active && !p.nextAt) {
    rows.push({
      key: 'schedule',
      label: '下次执行时间',
      state: 'danger',
      note: '后端没有算出 nexttime=0；这条计划启用中但不会被执行，重新保存一次可重算',
    });
  }

  const c = conflicts.get(p.id);
  rows.push(
    c
      ? { key: 'conflict', label: '同记录冲突', state: 'danger', note: c.message + '，后执行的会覆盖先执行的' }
      : { key: 'conflict', label: '同记录冲突', state: 'ok', note: '未来 7 天没有别的计划改这条记录' },
  );

  if (p.retry > 0 || todayFailed) {
    rows.push({
      key: 'retry',
      label: '连续失败',
      state: 'warn',
      note: p.retry > 0 ? `后端已累计失败 ${p.retry} 次，再失败会停用（瞬时错误延后 60 秒重试）` : '今天已有一次执行失败',
    });
  }

  return rows;
}

/** 未来 24 小时内会执行几次 */
export function runsIn24h(plans: SchedulePlan[], from = new Date()): number {
  const end = from.getTime() + 24 * 3600_000;
  return plans.reduce((n, p) => {
    if (!p.active) return n;
    return n + nextRunsOf(p, 3, from).filter((d) => d.getTime() <= end).length;
  }, 0);
}

export function briefOf(
  plans: SchedulePlan[],
  conflicts: Map<number, { message: string }>,
  failed7: number,
  from = new Date(),
) {
  const conflictPlans = plans.filter((p) => p.active && conflicts.has(p.id));
  const badInfo = plans.filter((p) => p.active && !p.recordinfoOk);
  const noNext = plans.filter((p) => p.active && (p.pattern === 'once' ? !p.onceAt : !p.nextAt));
  const noop = plans.filter((p) => p.active && p.action === 'modify' && p.after && p.snapshot !== null && p.after === p.snapshot);
  const retry = plans.filter((p) => p.active && p.retry > 0);
  const next = plans
    .filter((p) => p.active)
    .map((p) => ({ p, at: nextRunOf(p, from) }))
    .filter((x): x is { p: SchedulePlan; at: Date } => !!x.at)
    .sort((a, b) => a.at.getTime() - b.at.getTime())[0];

  if (conflictPlans.length) {
    const first = conflictPlans[0];
    return {
      tone: 'danger',
      title: `${conflictPlans.length} 条计划会改同一条记录，时间只差不到 30 分钟`,
      sub: `${first.fqdn}：${conflicts.get(first.id)?.message}。后跑的会覆盖先跑的，结果取决于队列顺序。`,
      cta: '看冲突',
    };
  }
  if (badInfo.length) {
    return {
      tone: 'danger',
      title: `${badInfo.length} 条修改计划缺少 Line / TTL`,
      sub: `${badInfo[0].fqdn} 的 recordinfo 不完整，到点执行会直接失败并自动停用。重新编辑保存一次即可重建。`,
      cta: '处理失效计划',
    };
  }
  if (noNext.length) {
    return {
      tone: 'danger',
      title: `${noNext.length} 条启用中的计划没有下次执行时间`,
      sub: `${noNext[0].fqdn} 的 nexttime=0，调度器不会选中它。`,
      cta: '处理失效计划',
    };
  }
  if (retry.length) {
    return {
      tone: 'warn',
      title: `${retry.length} 条计划正在重试（连续失败）`,
      sub: `${retry[0].fqdn} 已失败 ${retry[0].retry} 次；瞬时错误每分钟重试，满 5 次自动停用。`,
      cta: '检查目标值',
    };
  }
  if (noop.length) {
    return {
      tone: 'warn',
      title: `${noop.length} 条计划的目标值等于提交时的值`,
      sub: `${noop[0].fqdn}：如果这期间没人改过，跑了等于没跑。`,
      cta: '检查目标值',
    };
  }
  if (next) {
    const mins = (next.at.getTime() - from.getTime()) / 60000;
    return {
      tone: 'calm',
      title: `下一条计划在 ${fmtIn(mins)}：${next.p.fqdn} ${ACTION_META[next.p.action].short}`,
      sub: `${patternText(next.p, next.at)} · ${changeText(next.p)}。接下来 24 小时还有 ${Math.max(0, runsIn24h(plans, from) - 1)} 次${
        failed7 ? `；近 7 天有 ${failed7} 次失败记录` : ''
      }。`,
      cta: '看这一条',
    };
  }
  return {
    tone: 'calm',
    title: '没有启用中的定时变更',
    sub: '所有计划都暂停或执行完了。需要临时改解析，直接去解析工作台更快。',
    cta: '新建变更',
  };
}

/** 从 /api/tasks/health 的 switch beat 里数 7 天里有多少个失败日格 */
export function failedDaysOf(health: ScheduleHealth | null): number {
  if (!health?.beats) return 0;
  let n = 0;
  for (const [key, beat] of Object.entries(health.beats)) {
    if (!key.startsWith('switch-')) continue;
    n += (beat.code.match(/f/g) || []).length;
  }
  return n;
}

/** 某条计划今天的执行状态（取 beat 最后一格） */
export function todayStateOf(health: ScheduleHealth | null, id: number): RunResult | null {
  const beat = health?.beats?.[`switch-${id}`];
  if (!beat || !beat.code) return null;
  const ch = beat.code[beat.code.length - 1];
  if (ch === 'f') return 'failed';
  if (ch === 's' || ch === 'p') return 'ok';
  return null;
}

export const BEAT_LABEL: Record<string, string> = {
  s: '成功',
  p: '部分成功',
  f: '失败',
  m: '今天还没执行',
  '-': '当时没在运行',
  '?': '没有记录',
};
