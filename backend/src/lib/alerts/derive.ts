// 告警派生：从真实数据现算「现在有什么在响」。
//
// 一条铁律：告警不落库。它从监控任务、域名到期、证书到期、凭据探测四类源头派生，
// 落一份副本第二天就会与源头走偏，出现「库里有一条、页面上没有」这种最难查的不一致。
// 所以这张表（alert_state）只存人对告警做过什么，不存告警。
//
// 第二个判断：不同源的「严重」不能拍脑袋定成一样。站点已经切到备用，服务还在，
// 只是主 IP 坏了——这不是 P1。而一张证书只剩 3 天，自动续签又一直失败，那是真的要断。

import { query, table } from '../../db.js';
import { permissionMatchesDomain, sameDomain, type SubPermission } from '../../auth.js';
import { getEffectivePermissions, listVisibleAccounts } from '../accounts/visibility.js';
import { buildCredOverview } from '../credentials/overview.js';
import { buildCredAlerts } from '../credentials/alerts.js';
import { dayDiff, todayStr } from '../credentials/state.js';

export type Sev = 'critical' | 'major' | 'minor' | 'info';

export interface DerivedAlert {
  id: number;
  fp: string;
  sev: Sev;
  title: string;
  summary: string;
  target: { kind: 'site' | 'domain' | 'cert' | 'task' | 'account'; id: number | string; name: string };
  startMinAgo: number;
  ackMinAgo: null;
  resolvedMinAgo: null;
  ackBy: null;
  state: 'firing';
  runbook: string;
  auto: string[];
  events: Array<{ atMinAgo: number; kind: string; text: string }>;
  repeat7d: number;
  credKind?: string;
  /** 派生来源，便于排错与自检断言 */
  src: 'task' | 'domain' | 'cert' | 'cred';
}

/** 稳定编号：同一个对象每次派生的 id 必须一致，否则「认领」会认到另一条告警上 */
function idOf(prefix: number, key: string): number {
  let h = 17;
  for (let i = 0; i < key.length; i++) h = (h * 33 + key.charCodeAt(i)) % 9000;
  return prefix * 10000 + h;
}

/** int 时间戳（秒）→ 多少分钟前。0 / 空值返回 null，别把「没探过」当成「刚刚」 */
function minAgoFromTs(sec: any): number | null {
  const n = Number(sec || 0);
  if (!n) return null;
  const t = n > 1e12 ? n : n * 1000;
  return Math.max(0, Math.round((Date.now() - t) / 60000));
}

function minAgoFromDate(v: any): number | null {
  if (!v) return null;
  const t = new Date(String(v).replace(' ', 'T')).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((Date.now() - t) / 60000));
}

const pad2 = (n: number) => String(n).padStart(2, '0');
function dayStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

const oidLabel = (r: any) => `证书#${r.id}`;

/**
 * 没关联域名的证书，显示名本身就是「证书 #12」。
 * 标题里再拼一次「证书已过期」会读成「证书 #1 证书已过期」——像口吃。
 * 有域名时（a.com）则不能省，否则会误解成域名到期。
 */
const noDomainCert = (host: string) => /^证书\s*#\d+$/.test(host);
const certWord = (host: string) => (noDomainCert(host) ? '' : '证书');

/** 证书失败状态：与 certTaskService 的 FAIL_STATUSES 一致 */
const CERT_FAIL = new Set([-1, -2, -3, -4, -5, -6, -7]);

const normDomain = (v: any) => String(v || '').trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');

/**
 * 普通用户只看得到自己域名上的告警。管理员看全部。
 * 这一层不能省：告警标题里就带着域名，等于把别人的资产清单念出来。
 */
async function allowedOf(user: any): Promise<SubPermission[] | null> {
  if (Number(user?.level || 0) >= 2) return null;
  return getEffectivePermissions(user);
}

function inScope(
  allowed: SubPermission[] | null,
  domain: string,
  scope?: { id?: number; aid?: number },
): boolean {
  if (!allowed) return true;
  return allowed.some((p) => permissionMatchesDomain(p, normDomain(domain), scope));
}

function inScopeName(allowed: SubPermission[] | null, domain: string): boolean {
  if (!allowed) return true;
  return allowed.some((p) => sameDomain(p.domain, normDomain(domain)));
}

async function taskAlerts(allowed: SubPermission[] | null): Promise<DerivedAlert[]> {
  const domains = await query<any>(`SELECT id, aid, name FROM ${table('domain')}`);
  const dname = new Map<number, string>();
  const daid = new Map<number, number>();
  for (const d of domains) dname.set(Number(d.id), String(d.name || ''));
  for (const d of domains) daid.set(Number(d.id), Number(d.aid || 0));
  const visibleDids = allowed
    ? domains
        .filter((d) =>
          inScope(allowed, String(d.name || ''), { id: Number(d.id), aid: Number(d.aid || 0) }),
        )
        .map((d) => Number(d.id))
        .filter((n) => n > 0)
    : null;
  if (visibleDids && !visibleDids.length) return [];
  const rows = await query<any>(
    `SELECT id, did, rr, status, errcount, checktime, switchtime, remark, main_value, backup_value
       FROM ${table('dmtask')} WHERE active = 1
       ${visibleDids ? `AND did IN (${visibleDids.map(() => '?').join(',')})` : ''}`,
    visibleDids || [],
  );
  if (!rows.length) return [];

  // 近 7 天失败次数：用来判断「第一次响」还是「反复响」，两者处置优先级不同。
  // 只统计当前参与派生的任务，避免管理员视角下整表 GROUP BY。
  const since = new Date(Date.now() - 7 * 86400_000);
  const sinceStr = `${dayStr(since)} 00:00:00`;
  const taskIds = rows.map((r) => Number(r.id)).filter((n) => n > 0);
  const fail7d = new Map<number, number>();
  for (let i = 0; i < taskIds.length; i += 400) {
    const part = taskIds.slice(i, i + 400);
    const fails = await query<any>(
      `SELECT taskid, COUNT(*) AS n FROM ${table('dmlog')} WHERE action = 1 AND date >= ? AND taskid IN (${part.map(() => '?').join(',')}) GROUP BY taskid`,
      [sinceStr, ...part],
    );
    for (const f of fails) fail7d.set(Number(f.taskid), Number(f.n || 0));
  }

  const out: DerivedAlert[] = [];
  for (const r of rows) {
    const status = Number(r.status || 0);
    const errs = Number(r.errcount || 0);
    // 正常且没有累积失败：不响
    if (status === 0 && errs === 0) continue;

    const switched = Number(r.switchtime || 0) > 0 && status === 1;
    const did = Number(r.did || 0);
    const name = dname.get(did) || `域名 #${did}`;
    if (!inScope(allowed, name, { id: did, aid: daid.get(did) })) continue;
    const host = String(r.rr || '') && String(r.rr) !== '@' ? `${r.rr}.${name}` : name;
    const key = `task:${r.id}`;
    const ago = minAgoFromTs(r.checktime) ?? minAgoFromTs(r.switchtime) ?? 30;
    const repeat = Math.max(1, Number(fail7d.get(Number(r.id)) || 0));

    // status=1 的含义是「已经切到备用 IP」，不是「站点挂了」。这一列最容易读错：
    // 服务还在，坏的是主 IP，所以不是 P1；但依赖备用本身就是风险，也不该只记一条 info。
    const sev: Sev = switched ? 'major' : errs >= 3 ? 'major' : 'minor';
    out.push({
      id: idOf(61, key),
      fp: key,
      sev,
      title: switched ? `${host} 主 IP 不可用，已切到备用` : `${host} 解析探测失败`,
      summary: switched
        ? `探测连续失败后已自动切到备用 IP（${String(r.backup_value || '未配置')}），服务暂时没断。主 IP（${String(
            r.main_value || '未知',
          )}）需要人去查，备用扛不了太久。`
        : `已连续失败 ${errs || 1} 次，还没到切换阈值。现在仍有解析，但再失败就会切备用。`,
      target: { kind: 'domain', id: did, name: host },
      startMinAgo: ago,
      ackMinAgo: null,
      resolvedMinAgo: null,
      ackBy: null,
      state: 'firing',
      runbook: switched ? 'dns-failover-check' : 'dns-probe-fail',
      auto: [
        switched ? `已在 ${String(r.switchtime ? new Date(Number(r.switchtime) * 1000).toLocaleString('zh-CN') : '')} 切到备用 IP` : '尚未切换，继续按周期探测',
        repeat > 1 ? `近 7 天这条任务失败 ${repeat} 次` : '近 7 天首次失败',
      ],
      events: [
        { atMinAgo: ago, kind: 'trigger', text: switched ? '连续失败达到阈值，自动切换备用 IP' : `探测失败（第 ${errs || 1} 次）` },
      ],
      repeat7d: repeat,
      src: 'task',
    });
  }
  return out;
}

async function domainAlerts(today: string, allowed: SubPermission[] | null): Promise<DerivedAlert[]> {
  const rows = await query<any>(
    `SELECT id, aid, name, expiretime FROM ${table('domain')} WHERE expiretime IS NOT NULL AND expiretime <> ''`,
  );
  if (process.env.ALERT_DEBUG) console.log('[dbg] domain rows', rows.length, 'allowed', allowed ? [...allowed] : null, 'today', today);
  const out: DerivedAlert[] = [];
  for (const r of rows) {
    if (!inScope(allowed, String(r.name || ''), { id: Number(r.id), aid: Number(r.aid || 0) })) continue;
    const due = String(r.expiretime).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) continue;
    const left = dayDiff(today, due); // b - a：正数=还有几天
    if (process.env.ALERT_DEBUG) console.log('[dbg] expire', r.name || oidLabel(r), due, 'left', left);
    if (left > 30) continue;

    const key = `domain-expire:${r.id}`;
    const sev: Sev = left < 0 ? 'critical' : left <= 7 ? 'major' : 'minor';
    // 告警从「剩余 30 天」那一刻开始响，所以已响时长是随天数增长的
    const ago = Math.max(1, (30 - left) * 1440);
    out.push({
      id: idOf(62, key),
      fp: key,
      sev,
      title: left < 0 ? `${r.name} 已过期 ${-left} 天` : `${r.name} 还有 ${left} 天到期`,
      summary:
        left < 0
          ? '已经过了到期日，解析随时可能被注册商停掉。这不是提醒，是事故。'
          : `到期日 ${due}。域名一旦过期，解析、证书签发、CDN 回源会一起失效——恢复要重新验证所有权。`,
      target: { kind: 'domain', id: Number(r.id), name: String(r.name || '') },
      startMinAgo: ago,
      ackMinAgo: null,
      resolvedMinAgo: null,
      ackBy: null,
      state: 'firing',
      runbook: 'domain-renew',
      auto: ['已进入 30 天提醒窗口', '到期前 7 天会升级为需人工确认'],
      events: [{ atMinAgo: ago, kind: 'trigger', text: `剩余 ${left} 天，进入提醒窗口` }],
      repeat7d: 1,
      src: 'domain',
    });
  }
  return out;
}

async function certAlerts(today: string, allowed: SubPermission[] | null, user: any): Promise<DerivedAlert[]> {
  const visibleCertAids = allowed
    ? new Set((await listVisibleAccounts('cert_account', user, ['id'])).map((a: any) => Number(a.id)))
    : null;
  const domainRows = allowed
    ? await query<any>(`SELECT id, aid, name FROM ${table('domain')}`)
    : [];
  const domainByName = new Map<string, { id: number; aid: number }[]>();
  for (const d of domainRows) {
    const key = normDomain(d.name);
    const list = domainByName.get(key) || [];
    list.push({ id: Number(d.id), aid: Number(d.aid || 0) });
    domainByName.set(key, list);
  }
  const certDomainAllowed = (name: string): boolean => {
    if (!allowed) return true;
    const rows = domainByName.get(normDomain(name)) || [];
    if (rows.length) return rows.some((r) => inScope(allowed, name, r));
    // 证书域名没有对应 DNS 域名记录（例如外部证书）时，只能按未绑定账户的通配授权判断。
    return inScopeName(allowed, name);
  };
  const rows = await query<any>(
    `SELECT id, aid, status, expiretime, error, issuer, isauto, updatetime
       FROM ${table('cert_order')}`,
  );
  if (!rows.length) return [];

  const names = new Map<number, string[]>();
  const certIds = rows.map((r) => Number(r.id)).filter((n) => n > 0);
  for (let i = 0; i < certIds.length; i += 400) {
    const part = certIds.slice(i, i + 400);
    const links = await query<any>(
      `SELECT oid, domain FROM ${table('cert_domain')} WHERE oid IN (${part.map(() => '?').join(',')}) ORDER BY oid, sort`,
      part,
    );
    for (const l of links) {
      const k = Number(l.oid);
      if (!names.has(k)) names.set(k, []);
      if (names.get(k)!.length < 3) names.get(k)!.push(String(l.domain || ''));
    }
  }
  const nameOf = (id: number) => (names.get(id) || []).join(', ') || `证书 #${id}`;

  const out: DerivedAlert[] = [];
  for (const r of rows) {
    // 没有证书域名的订单也要按证书账户可见性过滤，不能因为 certNames 为空就放行。
    if (visibleCertAids && !visibleCertAids.has(Number(r.aid))) continue;
    const status = Number(r.status || 0);
    const oid = Number(r.id);
    const host = nameOf(oid);
    // 一张证书可能覆盖多个域名，任一在范围内就该看到它
    const certNames = names.get(oid) || [];
    if (allowed && certNames.length && !certNames.some(certDomainAllowed)) continue;

    if (CERT_FAIL.has(status)) {
      const key = `cert-fail:${oid}`;
      const ago = minAgoFromDate(r.updatetime) ?? 60;
      out.push({
        id: idOf(63, key),
        fp: key,
        sev: 'major',
        title: `${host} ${certWord(host)}签发失败`,
        summary: `${String(r.error || '签发过程返回失败，没有给出具体原因')}。旧证书还在用，但不会自动变好——到期那天就是中断。`,
        target: { kind: 'cert', id: oid, name: host },
        startMinAgo: ago,
        ackMinAgo: null,
        resolvedMinAgo: null,
        ackBy: null,
        state: 'firing',
        runbook: 'cert-renew-fail',
        auto: ['最近一次签发任务失败', '失败不会自动重试无限次，超过重试上限会停下'],
        events: [{ atMinAgo: ago, kind: 'trigger', text: `签发失败：${String(r.error || '未知原因').slice(0, 60)}` }],
        repeat7d: 1,
        src: 'cert',
      });
      continue;
    }

    if (status !== 3 || !r.expiretime) continue;
    const due = String(r.expiretime).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) continue;
    const left = dayDiff(today, due);
    if (process.env.ALERT_DEBUG) console.log('[dbg] expire', r.name || oidLabel(r), due, 'left', left);
    if (left > 30) continue;
    // 自动续签还开着、且离到期还有两周以上：它自己能续上，不必喊人
    if (Number(r.isauto || 0) === 1 && left > 14) continue;

    const key = `cert-expire:${oid}`;
    const sev: Sev = left <= 7 ? 'critical' : left <= 14 ? 'major' : 'minor';
    const ago = Math.max(1, (30 - left) * 1440);
    out.push({
      id: idOf(64, key),
      fp: key,
      sev,
      title:
        left < 0
          ? `${host} ${certWord(host)}已过期 ${-left} 天`
          : `${host} ${certWord(host)}还有 ${left} 天到期`,
      summary:
        Number(r.isauto || 0) === 1
          ? `自动续签开着，但只剩 ${left} 天还没续上——续签链路（DNS-01 / 文件校验）大概率有问题。`
          : `自动续签是关的。到期日 ${due}，到点浏览器会直接拦。`,
      target: { kind: 'cert', id: oid, name: host },
      startMinAgo: ago,
      ackMinAgo: null,
      resolvedMinAgo: null,
      ackBy: null,
      state: 'firing',
      runbook: 'cert-renew',
      auto: [Number(r.isauto || 0) === 1 ? '自动续签已开启' : '自动续签未开启', `签发机构：${String(r.issuer || '未知')}`],
      events: [{ atMinAgo: ago, kind: 'trigger', text: `剩余 ${left} 天，进入提醒窗口` }],
      repeat7d: 1,
      src: 'cert',
    });
  }
  return out;
}

async function credAlerts(user: any): Promise<DerivedAlert[]> {
  const ov = await buildCredOverview(user);
  // 复用凭据中心同一份派生：两边各算一次，编号与文案迟早会不一致
  return buildCredAlerts(ov.keys, ov.today || todayStr(), {}).map((a) => ({ ...a, src: 'cred' as const }));
}

const SEV_RANK: Record<string, number> = { critical: 4, major: 3, minor: 2, info: 1 };

/** 四类合并。数量上限是为了极端数据下页面不卡：1000 条告警没人看得完，也没人修得完 */
async function computeAlerts(user: any): Promise<DerivedAlert[]> {
  const today = todayStr();
  const allowed = await allowedOf(user).catch(() => []);
  const [tasks, domains, certs, creds] = await Promise.all([
    taskAlerts(allowed).catch(() => []),
    domainAlerts(today, allowed).catch(() => []),
    certAlerts(today, allowed, user).catch(() => []),
    credAlerts(user).catch(() => []),
  ]);
  const all = [...tasks, ...domains, ...certs, ...creds] as DerivedAlert[];
  all.sort((a, b) => (SEV_RANK[b.sev] || 0) - (SEV_RANK[a.sev] || 0) || b.startMinAgo - a.startMinAgo);
  return all.slice(0, 80);
}

// 同一时刻多个入口（告警中心、首页 pulse、值班扫描、动作前校验）会并发派生同一份结果：
// 做一次 in-flight 合并，避免同一秒内把全库告警数据重复算多遍。不做跨请求 TTL 缓存，
// 保证「刚续期/刚修复」后下一次读取立刻反映真实状态。
const inflight = new Map<string, Promise<DerivedAlert[]>>();

function deriveKey(user: any): string {
  if (Number(user?.level || 0) >= 2) return 'admin';
  return `u:${Number(user?.uid || 0)}:${Number(user?.level || 0)}`;
}

export async function deriveAlerts(user: any): Promise<DerivedAlert[]> {
  const key = deriveKey(user);
  const running = inflight.get(key);
  if (running) return (await running).map((a) => ({ ...a }));
  const p = computeAlerts(user);
  inflight.set(key, p);
  try {
    return (await p).map((a) => ({ ...a }));
  } finally {
    if (inflight.get(key) === p) inflight.delete(key);
  }
}

/** 单条：动作接口要先确认这个 id 现在真的存在，否则会写出一条没人能解除的「幽灵状态」 */
export async function findAlert(user: any, id: number): Promise<DerivedAlert | null> {
  const all = await deriveAlerts(user);
  return all.find((a) => Number(a.id) === Number(id)) || null;
}

/** 供自检用：把某条告警的派生结果单独取出来 */
export async function countBySource(user: any): Promise<Record<string, number>> {
  const all = await deriveAlerts(user);
  const m: Record<string, number> = {};
  for (const a of all) m[a.src] = (m[a.src] || 0) + 1;
  return m;
}
