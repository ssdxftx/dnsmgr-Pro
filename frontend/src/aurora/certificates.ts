/* 证书 · 批量续签与 DNS 验证
 *
 * 这一页原先带两份「种子数据」：两张写死的 DNS 验证单（含虚构的检查历史、查询解析器、
 * 尝试次数），以及一套按设计稿编的续签分组。后端实际能给的只有：
 *   · 订单列表（status 0 待提交 / 1 待验证 / 2 正在验证 / 3 已签发 / 4 已吊销 / 负数失败）
 *   · 每张订单的 aid（0 = 手动导入，没有 ACME 通道）与 end_day
 *   · 订单里加密保存的 ACME 挑战记录，以及一次真实的公网 DNS 查询结果
 * 这里只保留能由这些字段与接口推导出来的判断。
 */

export interface CertOrder {
  id: number;
  aid: number;
  type?: string | null;
  typename?: string | null;
  keytype?: string;
  keysize?: string | number;
  domains?: string[];
  status: number;
  error?: string | null;
  isauto?: number;
  issuetime?: string | null;
  expiretime?: string | null;
  issuer?: string | null;
  addtime?: string;
  updatetime?: string | null;
  end_day?: number | null;
  islock?: number;
}

export type CertState = 'valid' | 'expiring' | 'expired' | 'pending' | 'failed' | 'revoked' | 'unknown';

export interface StatusMeta {
  key: CertState;
  label: string;
  cls: string;
}

/** 与后端 certService.STATUS_LABEL 对齐（0–4 与 -1..-7） */
export const STATUS_TEXT: Record<number, string> = {
  0: '待提交',
  1: '待验证',
  2: '正在验证',
  3: '已签发',
  4: '已吊销',
  [-1]: '证书订单创建失败',
  [-2]: '创建订单失败',
  [-3]: 'DNS 验证记录添加失败',
  [-4]: 'DNS 验证失败',
  [-5]: '证书订单验证失败',
  [-6]: '订单验证未通过',
  [-7]: '签发证书失败',
};

export function statusTextOf(o: Pick<CertOrder, 'status'>): string {
  return STATUS_TEXT[Number(o?.status)] || `状态 ${Number(o?.status)}`;
}

export function statusMeta(o: CertOrder): StatusMeta {
  const st = Number(o?.status);
  const day = o?.end_day;
  if (st === 3) {
    if (day !== null && day !== undefined && Number(day) < 0) return { key: 'expired', label: '已过期', cls: 'danger' };
    if (day !== null && day !== undefined && Number(day) <= 30) return { key: 'expiring', label: '即将到期', cls: 'warn' };
    return { key: 'valid', label: '有效', cls: 'ok' };
  }
  if (st === 4) return { key: 'revoked', label: '已吊销', cls: 'danger' };
  if (st < 0) return { key: 'failed', label: '签发失败', cls: 'danger' };
  if (st === 2) return { key: 'pending', label: '申请中', cls: 'info' };
  if (st === 1) return { key: 'pending', label: '待验证', cls: 'neutral' };
  if (st === 0) return { key: 'pending', label: '待提交', cls: 'neutral' };
  return { key: 'unknown', label: statusTextOf(o), cls: 'neutral' };
}

/* ---------------- 批量续签分组 ---------------- */

/** 续签分三类：可以直接提交、能提交但没必要、根本提交不了 */
export type RenewGroup = 'now' | 'later' | 'blocked';

export interface RenewPlan {
  group: RenewGroup;
  label: string;
  reason: string;
}

export function renewPlan(o: CertOrder): RenewPlan {
  const st = Number(o?.status);
  if (Number(o?.islock) === 1) {
    return { group: 'blocked', label: '无法续签', reason: '订单正在处理中，请稍后重试' };
  }
  if (st === 4) {
    return { group: 'blocked', label: '无法续签', reason: '证书已吊销，需要重新申请' };
  }
  if (st === 1) {
    return { group: 'blocked', label: '无法续签', reason: '仍在等待 DNS 验证，请先完成验证' };
  }
  if (st === 2) {
    return { group: 'blocked', label: '无法续签', reason: '上一张证书申请仍在处理中' };
  }
  if (st === 0) {
    return { group: 'blocked', label: '无法续签', reason: '已在待处理队列中' };
  }
  // aid=0 是手动上传的证书，没有 ACME 账户可走；老数据里 type 可能写成 manual
  if (Number(o?.aid) === 0 || o?.type === 'manual') {
    return { group: 'blocked', label: '无法续签', reason: '手动导入的证书无 ACME 签发通道，需重新上传' };
  }
  if (st < 0) {
    return { group: 'now', label: '立即重试', reason: '上次签发失败，可重新提交' };
  }
  const day = o?.end_day;
  if (day !== null && day !== undefined && Number(day) < 0) {
    return { group: 'now', label: '立即续签', reason: `证书已过期 ${Math.abs(Number(day))} 天，使用它的站点可能无法正常访问` };
  }
  if (day !== null && day !== undefined && Number(day) <= 30) {
    return { group: 'now', label: '立即续签', reason: `剩余 ${day} 天，进入 30 天续签窗口` };
  }
  if (day !== null && day !== undefined) {
    return {
      group: 'later',
      label: '可续签',
      reason: `剩余 ${day} 天，当前续签会消耗一次签发额度`,
    };
  }
  return { group: 'later', label: '可续签', reason: '缺少到期时间，续签前请先确认证书状态' };
}

export function canRenew(o: CertOrder): boolean {
  return renewPlan(o).group !== 'blocked';
}

export const GROUP_META: Record<RenewGroup, { title: string; tone: string }> = {
  now: { title: '建议续签', tone: 'ok' },
  later: { title: '暂无需续签', tone: 'warn' },
  blocked: { title: '无法续签', tone: 'danger' },
};

/* ---------------- DNS 验证 ---------------- */

export type DnsState = 'ok' | 'stale' | 'missing' | 'none';

export interface DnsCheckRecord {
  host: string;
  type: string;
  value: string;
  /** 记录所属域名与记录名（后端返回，缺省时界面从 host 回退） */
  zone?: string;
  name?: string;
  /** 公网 DNS 实际返回的值，可能多条 */
  actual: string[];
  matched: boolean;
}

/** POST /api/cert/orders/:id/dns-check 的返回数据 */
export interface DnsCheckResult {
  orderId: number;
  status: number;
  state: DnsState;
  records: DnsCheckRecord[];
  note: string;
  checkedAt: string;
  retry: number;
  retrytime: string;
  resolver: string;
}

export const DNS_STATE_META: Record<DnsState, { label: string; tone: string; hint: string }> = {
  ok: { label: '已生效', tone: 'ok', hint: 'DNS 验证记录已生效，证书签发将由后台任务继续完成' },
  stale: { label: '值不对', tone: 'warn', hint: '解析记录已查到，但值与本次申请不一致，可能残留自上一次申请' },
  missing: { label: '未检测到', tone: 'danger', hint: '公网 DNS 暂未查到该记录，请确认主机记录与域名后等待 TTL 生效' },
  none: { label: '没有待验证记录', tone: 'neutral', hint: '订单当前不在等待 DNS 验证状态，或验证记录尚未生成' },
};

export function dnsStateMeta(state: string) {
  return DNS_STATE_META[state as DnsState] || DNS_STATE_META.none;
}

/** 把接口返回归一到前端结构，防止缺字段导致模板报错 */
export function normalizeDnsCheck(d: any, orderId: number): DnsCheckResult {
  const state = ['ok', 'stale', 'missing', 'none'].includes(String(d?.state)) ? (String(d.state) as DnsState) : 'none';
  const records: DnsCheckRecord[] = Array.isArray(d?.records)
    ? d.records.map((r: any) => ({
        host: String(r?.host || ''),
        type: String(r?.type || 'TXT').toUpperCase(),
        value: String(r?.value ?? ''),
        zone: r?.zone ? String(r.zone) : undefined,
        name: r?.name ? String(r.name) : undefined,
        actual: Array.isArray(r?.actual) ? r.actual.map(String) : [],
        matched: !!r?.matched,
      }))
    : [];
  return {
    orderId: Number(d?.orderId || orderId),
    status: Number(d?.status || 0),
    state,
    records,
    note: String(d?.note || ''),
    checkedAt: String(d?.checkedAt || ''),
    retry: Number(d?.retry || 0),
    retrytime: String(d?.retrytime || ''),
    resolver: String(d?.resolver || ''),
  };
}

/** 当前解析到的值汇总成一行：每条记录一条，未查到写「未查到」 */
export function detectedText(rec: DnsCheckRecord): string {
  if (!rec.actual || !rec.actual.length) return '未查到';
  return rec.actual.join('、');
}

/* ---------------- 操作日志 ---------------- */

export interface CertLogRow {
  time: string;
  message: string;
}

function normLogTime(v: string): string {
  return v.replace('T', ' ').replace(/(\.\d+)?Z?$/, '').slice(0, 19);
}

/** 后端 /log 返回的是一段文本（appendLog 逐行追加），这里按行拆开并倒序 */
export function parseCertLog(raw: unknown, limit = 60): CertLogRow[] {
  if (Array.isArray(raw)) {
    return raw
      .map((r: any) => {
        if (typeof r === 'string') return parseLine(r);
        return { time: normLogTime(String(r?.time || r?.addtime || r?.created_at || '')), message: String(r?.message || r?.msg || r?.action || '') };
      })
      .filter((r) => r.message)
      .slice(0, limit);
  }
  const text = String(raw ?? '');
  if (!text.trim()) return [];
  const out: CertLogRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const row = parseLine(line);
    if (row.message) out.push(row);
  }
  return out.reverse().slice(0, limit);
}

function parseLine(line: string): CertLogRow {
  const s = String(line || '').trim();
  if (!s || /^[-=]{3,}$/.test(s)) return { time: '', message: '' };
  const m = /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s*(?:-\s*)?([\s\S]*)$/.exec(s);
  if (m) return { time: normLogTime(m[1]), message: m[2].trim() };
  return { time: '', message: s };
}

/**
 * 解析 /api/cert/orders/:id/log 的完整响应。
 * 后端在订单从未处理或历史日志已清理时会返回 code=-1、msg=「无日志」，
 * 这是正常的空记录而不是读取失败，不能把详情页打成错误态。
 */
export function parseCertLogResponse(res: any): { empty: boolean; error: string | null; rows: CertLogRow[] } {
  if (res && typeof res === 'object' && !Array.isArray(res) && res.code !== undefined && Number(res.code) !== 0) {
    const msg = String(res.msg || '').trim();
    if (msg === '无日志') return { empty: true, error: null, rows: [] };
    return { empty: false, error: msg || '操作记录读取失败', rows: [] };
  }
  const data = res && typeof res === 'object' && !Array.isArray(res) && 'data' in res ? res.data : res;
  const raw =
    data && !Array.isArray(data) && typeof data === 'object' && Array.isArray((data as any).list)
      ? (data as any).list
      : data;
  const rows = parseCertLog(raw);
  return { empty: false, error: null, rows };
}

/* ---------------- 证书文件与 PFX ---------------- */

/** 生成浏览器本地 PFX 口令（24 位十六进制，等价 96 bit 随机） */
export function randomPfxPass(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 浏览器本地生成 PKCS#12：服务端缺少 openssl 或生成失败时的兜底，
 * 保证 cert.pfx 在任何环境都能下载。node-forge 按需加载，不进入首屏包。
 */
export async function buildClientPfx(crt: string, key: string, password: string): Promise<string | null> {
  const certPems = String(crt || '').match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  if (!certPems.length || !key) return null;
  const mod: any = await import('node-forge');
  const forge = mod.default || mod;
  const certs = certPems.map((pem) => forge.pki.certificateFromPem(pem));
  const privateKey = forge.pki.privateKeyFromPem(key);
  const asn1 = forge.pkcs12.toPkcs12Asn1(privateKey, certs, password, { algorithm: '3des' });
  return forge.util.encode64(forge.asn1.toDer(asn1).getBytes());
}

/* ---------------- 导出 ---------------- */

export function toCsv(rows: any[]): string {
  const head = ['域名', '其他域名', '颁发机构', '密钥', '到期日', '剩余天数', '自动续签', '状态', '部署处数'];
  const esc = (v: any) => {
    let s = String(v ?? '');
    // 导出给 Excel/WPS 打开时，以公式前缀开头的单元格会被执行；加单引号强制按文本处理。
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((o) =>
    [
      o.domains?.[0] || '',
      (o.domains || []).slice(1).join(' '),
      o.issuer || o.typename || '',
      `${o.keytype || ''} ${o.keysize || ''}`.trim(),
      o.expiretime ? String(o.expiretime).slice(0, 10) : '',
      o.end_day === null || o.end_day === undefined ? '' : o.end_day,
      Number(o.isauto) === 1 ? '开' : '关',
      statusTextOf(o),
      o.deployCount ?? 0,
    ]
      .map(esc)
      .join(','),
  );
  return [head.join(','), ...lines].join('\n');
}

export function downloadText(name: string, text: string) {
  const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
