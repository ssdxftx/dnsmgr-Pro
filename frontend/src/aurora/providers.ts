/**
 * 服务商账户 · 详情模型
 *
 * 服务商页的列表只是「有哪些账户」。这一层回答的是打开账户之后的三件事：
 *   1. 这把钥匙现在还开得了门吗（凭据状态，以及失败到底是哪一种）；
 *   2. 门后面挂了什么（影响面：多少个域名、站点、证书靠它活着）；
 *   3. 换钥匙的时候会不会把门锁死（轮换、回滚窗口、有依赖时能不能删）。
 *
 * 三种失败必须分开：凭据失效要换、权限不足要补、网络超时要等。
 * 它们在旧界面里都叫「配置异常」，但处置完全相反——混在一起就是让人乱换钥匙。
 */

export type ProbeErrorType = 'auth' | 'perm' | 'net' | 'quota' | 'unknown';

export interface ProbeError {
  type: ProbeErrorType;
  code?: string;
  text: string;
}

export interface AccountHealth {
  /** 距离上次探测多少分钟；null = 从没探测过 */
  lastProbeMinAgo: number | null;
  ok: boolean;
  /** 连续失败次数 */
  fails: number;
  ms?: number;
  error?: ProbeError | null;
}

export interface ProbeRow {
  atMinAgo: number;
  ok: boolean;
  ms?: number;
  error?: string;
}

export interface AccountRotation {
  /** 切换发生在多少分钟前 */
  atMinAgo: number;
  /** 旧凭据还能回滚多少分钟；<=0 表示窗口已过 */
  rollbackRemainMin: number;
  oldTail: string;
  newTail: string;
}

export type VaultState = 'shared' | 'locked' | 'unlocked';

export interface AccountDetail {
  health: AccountHealth;
  probes: ProbeRow[];
  rotation: AccountRotation | null;
  vault: VaultState;
}

export type ImpactKind = 'domain' | 'site' | 'cert';

export interface ImpactItem {
  kind: ImpactKind;
  id: string;
  name: string;
  sub?: string;
  /** 来自哪张表（合并账户会有多个来源） */
  source: 'dns' | 'cdn' | 'cert';
}

export interface Impact {
  domains: ImpactItem[];
  sites: ImpactItem[];
  certs: ImpactItem[];
  total: number;
}

export interface Member {
  source: 'dns' | 'cdn' | 'cert';
  id: number;
  name?: string;
}

export interface ImpactSource {
  domains: any[];
  sites: any[];
  certs: any[];
}

/**
 * 影响面按原始记录 id 关联，不按名字猜。
 * 合并账户（阿里云同时有解析与加速两条记录）会把两张表的结果并起来，
 * 每一条都标出来自哪张表——删的时候才知道自己在删什么。
 */
export function impactOf(members: Member[], src: ImpactSource): Impact {
  const domains: ImpactItem[] = [];
  const sites: ImpactItem[] = [];
  const certs: ImpactItem[] = [];
  const seen = new Set<string>();

  const push = (list: ImpactItem[], item: ImpactItem) => {
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push(item);
  };

  for (const m of members) {
    if (m.source === 'dns') {
      for (const d of src.domains) {
        if (Number(d.aid) !== m.id) continue;
        push(domains, {
          kind: 'domain',
          id: String(d.id ?? d.name),
          name: String(d.name || d.domain || ''),
          sub: d.expiretime ? `到期 ${String(d.expiretime).slice(0, 10)}` : d.category_name || '',
          source: 'dns',
        });
      }
    }
    if (m.source === 'cdn') {
      for (const s of src.sites) {
        const byId = Number(s.accountId) === m.id;
        const byName = m.name ? String(s.accountName || '') === String(m.name) : false;
        if (!byId && !byName) continue;
        push(sites, {
          kind: 'site',
          id: String(s.id),
          name: String(s.name || ''),
          sub: [s.providerName, s.plan].filter(Boolean).join(' · '),
          source: 'cdn',
        });
      }
    }
    if (m.source === 'cert') {
      for (const c of src.certs) {
        if (Number(c.aid) !== m.id) continue;
        const names = Array.isArray(c.domains) ? c.domains : [];
        push(certs, {
          kind: 'cert',
          id: String(c.id),
          name: names[0] || `证书 #${c.id}`,
          sub: names.length > 1 ? `另含 ${names.length - 1} 个域名 · ${c.typename || ''}` : c.typename || '',
          source: 'cert',
        });
      }
    }
  }

  return { domains, sites, certs, total: domains.length + sites.length + certs.length };
}

export const PROBE_META: Record<ProbeErrorType, { label: string; action: string; tone: 'danger' | 'warn' }> = {
  auth: { label: '凭据失效', action: '请轮换凭据：先验证新凭据，再切换使用。', tone: 'danger' },
  perm: { label: '权限不足', action: '建议先补充权限：为该账号添加只读权限后重试。', tone: 'danger' },
  net: { label: '网络不通', action: '建议先重试，排除代理或出口网络问题。', tone: 'warn' },
  quota: { label: '调用超限', action: '该问题与凭据无关：请等待配额恢复，或延长轮询周期。', tone: 'warn' },
  unknown: { label: '未知错误', action: '请查看错误详情：此类错误通常无法通过轮换凭据解决。', tone: 'warn' },
};

export interface Verdict {
  tone: 'ok' | 'warn' | 'danger' | 'muted';
  title: string;
  sub: string;
}

export function agoText(min: number | null): string {
  if (min == null) return '尚未检测';
  if (min < 1) return '刚刚检测';
  if (min < 60) return `${min} 分钟前探测`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前探测`;
  return `${Math.floor(h / 24)} 天前探测`;
}

/**
 * 一句话判断。顺序是有意的：
 * 锁着的保险库 > 从没探测过 > 失效 > 权限 > 网络 > 连续失败 > 没有资源 > 正常。
 * 先回答「现在能不能用」，再回答「用了它的东西会不会受影响」。
 */
export function verdictOf(detail: AccountDetail | null, impact: Impact): Verdict {
  const counts = `${impact.domains.length} 个域名 / ${impact.sites.length} 个站点 / ${impact.certs.length} 张证书`;
  if (!detail) {
    return { tone: 'muted', title: '正在读取账户状态', sub: '探测记录、影响面与轮换状态正在加载' };
  }
  if (detail.vault === 'locked') {
    return {
      tone: 'warn',
      title: '保险库已锁定，无法读取凭据',
      sub: '私有账户的凭据由主密码加密，解锁后才能检测、轮换或编辑。',
    };
  }
  const h = detail.health;
  if (h.lastProbeMinAgo == null) {
    return {
      tone: 'warn',
      title: '尚未检测该凭据的可用性',
      sub: '接入后应自动执行一次检测。尚未检测时，无法确认该凭据能否正常访问服务商。',
    };
  }
  if (!h.ok && h.error) {
    if (h.error.type === 'auth') {
      return {
        tone: 'danger',
        title: `凭据已失效${h.error.code ? `（${h.error.code}）` : ''}`,
        sub: impact.total
          ? `${counts} 依赖该账户，下一次同步将失败。`
          : '当前没有资源依赖该凭据；轮换前请确认新凭据具备相同权限。',
      };
    }
    if (h.error.type === 'perm') {
      return { tone: 'danger', title: '连接正常，但权限不足', sub: `${h.error.text}。建议补充权限后再重试。` };
    }
    if (h.error.type === 'net') {
      return { tone: 'warn', title: '无法连接服务商', sub: `${h.error.text}。该问题通常与凭据无关，建议先重试。` };
    }
    return { tone: 'warn', title: PROBE_META[h.error.type].label, sub: `${h.error.text}。${PROBE_META[h.error.type].action}` };
  }
  if (h.fails >= 2) {
    return { tone: 'danger', title: `连续 ${h.fails} 次探测失败`, sub: h.error?.text || '最近多次检测未通过，请先查看错误详情再决定是否轮换。' };
  }
  if (impact.total === 0) {
    return {
      tone: 'muted',
      title: '尚未关联任何资源',
      sub: '凭据状态正常，但该账户下没有任何域名、站点或证书。可保留账户，也可删除。',
    };
  }
  return {
    tone: 'ok',
    title: `凭据正常 · ${agoText(h.lastProbeMinAgo)}`,
    sub: `${counts} 在用；最近一次探测 ${h.ms ? `${h.ms}ms` : '通过'}。`,
  };
}

/** 有依赖就不许直接删：删掉之后是静默失败，任务第二天才报错 */
export function canRemove(impact: Impact): boolean {
  return impact.total === 0;
}

export function removeHint(impact: Impact): string {
  if (impact.total === 0) return '该账户下没有资源，可以安全移除';
  return `${impact.total} 项资源仍依赖该账户，请先停用账户或迁移资源`;
}

export interface RotationView {
  live: boolean;
  canRollback: boolean;
  text: string;
  remainText: string;
}

export function rotationOf(r: AccountRotation | null): RotationView | null {
  if (!r) return null;
  const remain = Math.max(0, r.rollbackRemainMin);
  const days = Math.floor(remain / 1440);
  const hours = Math.floor((remain % 1440) / 60);
  const remainText = remain <= 0 ? '回滚窗口已过' : days > 0 ? `还能回滚 ${days} 天` : `还能回滚 ${hours} 小时`;
  return {
    live: true,
    canRollback: remain > 0,
    text:
      remain > 0
        ? `新凭据已生效（尾号 ${r.newTail}），旧凭据（尾号 ${r.oldTail}）保留中`
        : `新凭据已生效（尾号 ${r.newTail}），旧凭据已销毁`,
    remainText,
  };
}

/** 影响面先列几条，剩下的用「全部 N 个」带走 */
export function previewItems(items: ImpactItem[], n = 3): ImpactItem[] {
  return items.slice(0, n);
}
