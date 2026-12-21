/**
 * 优选 IP · 数据模型
 *
 * 后端表是 optimizeip：一条任务 = 一个域名下的一个主机记录 + 一个 CDN 厂商（cdn_type）+ 写入方式。
 *   cdn_type: 1 CloudFlare / 2 CloudFront / 3 GCore / 4 EdgeOne
 *   type:     0 三网分开（按数据源返回的线路写）/ 1 默认线路承载（缺 DEF 时把 CT 写到 DEF）
 *   ip_type:  'v4' / 'v6' / 'v4,v6'（后端按逗号切开逐个写）
 *   recordnum 每线保留几条、ttl 记录 TTL
 *   status:   0 还没执行过 / 1 最近一次成功 / 2 最近一次失败（errmsg 有原因）
 *
 * 后端不保存每条线路当前写了哪些 IP、也没有延迟/丢包/测速曲线，
 * 执行结果只落一句话（成功添加/修改/删除了几条）与失败原因。
 * 所以这里不再有「三条线路各自的 IP 与延迟」——那些是设计稿，不是数据。
 */

export type ProviderKey = 'cloudflare' | 'cloudfront' | 'gcore' | 'edgeone';
export type LineMode = 'tri' | 'default';
export type IpKind = 'v4' | 'v6' | 'both';
export type TaskState = 'ok' | 'failed' | 'idle' | 'paused';

export interface OptTask {
  id: number;
  did: number;
  rr: string;
  domain: string;
  fqdn: string;
  provider: ProviderKey;
  mode: LineMode;
  ipKind: IpKind;
  /** 原始 ip_type 值，编辑时原样回显 */
  ipRaw: string;
  /** 每条线路保留几个 IP（后端 recordnum） */
  perLine: number;
  ttl: number;
  remark: string;
  active: boolean;
  /** 0 未执行 / 1 成功 / 2 失败 */
  status: number;
  errmsg: string;
  addtime: string;
  updatetime: string;
}

export interface OptSettings {
  /** '0' wetest.vip / '1' HostMonit / '2' xingpingcn.top */
  api: string;
  /** 回显为掩码或空串 */
  key: string;
  proxy: string;
  /** 全局最小更新间隔（分钟），所有任务共用 */
  min: number;
}

export const PROVIDERS: Record<ProviderKey, { label: string; short: string; tone: string; cdnType: number }> = {
  cloudflare: { label: 'CloudFlare', short: 'CF', tone: 'warn', cdnType: 1 },
  cloudfront: { label: 'CloudFront', short: 'CloudFront', tone: 'violet', cdnType: 2 },
  gcore: { label: 'GCore', short: 'GCore', tone: 'ok', cdnType: 3 },
  edgeone: { label: 'EdgeOne', short: 'EdgeOne', tone: 'info', cdnType: 4 },
};

export const PROVIDER_LIST: ProviderKey[] = ['cloudflare', 'cloudfront', 'gcore', 'edgeone'];

export function providerFromCdnType(v: any): ProviderKey {
  const n = Number(v);
  if (n === 2) return 'cloudfront';
  if (n === 3) return 'gcore';
  if (n === 4) return 'edgeone';
  return 'cloudflare';
}

export const MODE_META: Record<LineMode, { label: string; short: string; desc: string }> = {
  tri: {
    label: '三网分开',
    short: '三网分开',
    desc: '按数据源返回的线路（DEF / CT / CU / CM）分别写入对应线路；不支持的线路会跳过。',
  },
  default: {
    label: '默认线路承载',
    short: '默认承载',
    desc: '数据源没有 DEF 线路时，把 CT 的 IP 写进默认线路；有 DEF 时按 DEF 正常写。',
  },
};

export const IP_KIND_META: Record<IpKind, { label: string; value: string }> = {
  v4: { label: '仅 IPv4', value: 'v4' },
  v6: { label: '仅 IPv6', value: 'v6' },
  both: { label: 'IPv4 + IPv6', value: 'v4,v6' },
};

export const STATE_META: Record<TaskState, { label: string; tone: string }> = {
  ok: { label: '正常', tone: 'ok' },
  failed: { label: '执行失败', tone: 'danger' },
  idle: { label: '未执行', tone: 'muted' },
  paused: { label: '已暂停', tone: 'muted' },
};

export const API_META: Record<string, { label: string; short: string; note: string; needsKey: boolean }> = {
  '0': {
    label: 'wetest.vip',
    short: 'wetest',
    note: '按积分计费；支持 CloudFlare / CloudFront / GCore / EdgeOne；需要密钥。',
    needsKey: true,
  },
  '1': {
    label: 'HostMonit',
    short: 'HostMonit',
    note: '仅支持 CloudFlare；需要密钥。',
    needsKey: true,
  },
  '2': {
    label: 'xingpingcn.top',
    short: 'xingpingcn',
    note: '免费、无需密钥；仅支持 CloudFlare，且不支持 IPv6。',
    needsKey: false,
  },
};

export const API_LIST = ['0', '1', '2'];

function normIpKind(raw: any): IpKind {
  const s = String(raw ?? '').toLowerCase();
  const has4 = s.includes('4');
  const has6 = s.includes('6');
  if (has4 && has6) return 'both';
  if (has6) return 'v6';
  return 'v4';
}

export function taskFromRow(r: any): OptTask {
  const rr = String(r.rr ?? '');
  const domain = String(r.domain || r.domain_name || '');
  const fqdn = rr === '@' ? domain : rr ? `${rr}.${domain}` : domain;
  const ipRaw = String(r.ip_type ?? 'v4')
    .toLowerCase()
    .split(',')
    .map((x) => (x.includes('4') && !x.includes('6') ? 'v4' : x.includes('6') && !x.includes('4') ? 'v6' : x))
    .filter(Boolean)
    .join(',');
  return {
    id: Number(r.id),
    did: Number(r.did || 0),
    rr,
    domain,
    fqdn: fqdn || `任务 #${r.id}`,
    provider: providerFromCdnType(r.cdn_type),
    mode: Number(r.type) === 1 ? 'default' : 'tri',
    ipKind: normIpKind(r.ip_type),
    ipRaw: ipRaw || 'v4',
    perLine: Number(r.recordnum) || 1,
    ttl: Number(r.ttl) || 600,
    remark: String(r.remark ?? ''),
    active: Number(r.active) === 1 || r.active === true,
    status: Number(r.status) || 0,
    errmsg: String(r.errmsg ?? ''),
    addtime: String(r.addtime ?? ''),
    updatetime: String(r.updatetime ?? ''),
  };
}

export function stateOf(t: OptTask): TaskState {
  if (!t.active) return 'paused';
  if (t.status === 2) return 'failed';
  if (t.status === 1) return 'ok';
  return 'idle';
}

const STATE_ORDER: Record<TaskState, number> = { failed: 0, idle: 1, ok: 2, paused: 3 };

export function sortTasks(list: OptTask[]): OptTask[] {
  return [...list].sort((a, b) => {
    const d = STATE_ORDER[stateOf(a)] - STATE_ORDER[stateOf(b)];
    if (d !== 0) return d;
    return b.id - a.id;
  });
}

export function ipKindText(k: IpKind): string {
  return IP_KIND_META[k].label;
}

/** 'YYYY-MM-DD HH:mm:ss' → 毫秒；解析失败 0 */
export function parseStamp(s: string): number {
  const text = String(s || '').trim();
  if (!text) return 0;
  const t = new Date(text.replace(' ', 'T')).getTime();
  return Number.isNaN(t) ? 0 : t;
}

/** 多久以前（基于后端返回的本地时间字符串） */
export function agoOf(s: string, now = Date.now()): string {
  const t = parseStamp(s);
  if (!t) return '还没执行过';
  const min = Math.max(0, (now - t) / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${Math.round(min)} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  return `${d} 天前`;
}

export function fmtCycle(min: number): string {
  const m = Math.max(1, Math.round(Number(min) || 0));
  if (m < 60) return `${m} 分钟`;
  const h = m / 60;
  if (Number.isInteger(h)) return `${h} 小时`;
  return `${Math.floor(h)} 小时 ${m % 60} 分`;
}

export interface Brief {
  tone: 'calm' | 'warn' | 'danger';
  title: string;
  sub: string;
  cta: string;
  /** 点击后打开的任务，或 'settings' 表示去改数据源设置 */
  focus: number | 'settings' | null;
}

export function briefOf(tasks: OptTask[], settings: OptSettings | null): Brief {
  const failed = tasks.filter((t) => stateOf(t) === 'failed');
  if (failed.length) {
    const t = failed[0];
    return {
      tone: 'danger',
      title: `${failed.length} 条优选任务最近一次执行失败`,
      sub: `${t.fqdn}：${t.errmsg || '未返回失败原因'}。执行失败时不会写入新 IP，解析记录保持上一次的值。`,
      cta: '查看失败原因',
      focus: t.id,
    };
  }

  const meta = settings ? API_META[settings.api] || API_META['0'] : null;
  if (settings && meta?.needsKey && !settings.key) {
    return {
      tone: 'warn',
      title: `数据源 ${meta.label} 还没填密钥`,
      sub: '已启用的任务将在下一轮执行时失败，请先前往「数据源设置」填写密钥。',
      cta: '去设置',
      focus: 'settings',
    };
  }

  const idle = tasks.filter((t) => stateOf(t) === 'idle');
  if (idle.length) {
    const t = idle[0];
    return {
      tone: 'warn',
      title: `${idle.length} 条任务启用后还没执行过`,
      sub: `${t.fqdn} 尚无执行结果。系统每 ${fmtCycle(settings?.min ?? 30)} 执行一次巡检，可点击任务中的「立即执行」手动触发。`,
      cta: '查看该任务',
      focus: t.id,
    };
  }

  const active = tasks.filter((t) => t.active);
  const paused = tasks.filter((t) => !t.active);
  if (!tasks.length) {
    return {
      tone: 'calm',
      title: '还没有优选任务',
      sub: '把一条需要按线路写入优质 IP 的记录建成任务，之后按全局间隔自动更新。',
      cta: '新建任务',
      focus: null,
    };
  }
  return {
    tone: 'calm',
    title: `${active.length} 条任务运行中，无失败记录`,
    sub: paused.length ? `另有 ${paused.length} 条已暂停，不会参与自动更新。` : `全局每 ${fmtCycle(settings?.min ?? 30)} 执行一轮，最近一次失败会直接显示在列表里。`,
    cta: paused.length ? '查看已暂停任务' : '查看最新任务',
    focus: paused.length ? paused[0].id : null,
  };
}

export function settingsFromData(d: any): OptSettings {
  return {
    api: String(d?.optimize_ip_api ?? '0') || '0',
    key: String(d?.optimize_ip_key ?? ''),
    proxy: String(d?.optimize_ip_proxy ?? ''),
    min: Number(d?.optimize_ip_min) || 30,
  };
}
