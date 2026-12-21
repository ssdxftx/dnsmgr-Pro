/**
 * 五类调度任务的参数表单：schema、初值、校验、请求体。
 * 放在这里的目的是让「编辑」与「新建」共用同一份定义，
 * 也避免 Tasks.vue 变成五个表单的拼接。
 */
import { api } from '../api';
import { evalShow } from '../lib/safe';
import { toOptions, type FieldOption, type SchemaField } from './form';
import type { TaskKind, TaskVM } from './tasks';

export interface FormCtx {
  domains: { label: string; value: any; type: string }[];
  records: { label: string; value: any; record: any }[];
  orders: { label: string; value: any }[];
  accounts: { label: string; value: any; type: string }[];
  providers: Record<string, any>;
  /** 预热任务的完整行（含 urls），列表接口不返回大字段 */
  preheat?: any;
  /** 部署任务的完整行（含 config 掩码） */
  deploy?: any;
}

export function emptyCtx(): FormCtx {
  return { domains: [], records: [], orders: [], accounts: [], providers: {} };
}

const WEEKDAYS = [
  { label: '周日', value: '0' },
  { label: '周一', value: '1' },
  { label: '周二', value: '2' },
  { label: '周三', value: '3' },
  { label: '周四', value: '4' },
  { label: '周五', value: '5' },
  { label: '周六', value: '6' },
];

const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA'];

/* ---------------- 取数 ---------------- */

/** 编辑 preheat 需要完整 urls；编辑 deploy 需要 config 掩码 */
export async function loadFormCtx(t: TaskVM | null, kind: TaskKind): Promise<FormCtx> {
  const ctx = emptyCtx();

  // 域名列表：切换 / 检测 / 优选都需要
  if (kind !== 'deploy') {
    try {
      const res = await api<any>('GET', '/schedule/domains');
      if (res.code === 0) {
        ctx.domains = (res.data || []).map((d: any) => ({ label: d.name, value: d.id, type: String(d.type ?? '') }));
      }
    } catch {
      /* 域名列表失败不阻断表单，select 会退化为空 */
    }
  }

  if (kind === 'deploy') {
    const [orders, accounts, providers] = await Promise.all([
      api<any>('GET', '/cert/orders', { limit: 200 }).catch(() => null),
      api<any>('GET', '/cert/accounts', { deploy: 1, limit: 200 }).catch(() => null),
      api<any>('GET', '/deploy/providers').catch(() => null),
    ]);
    if (orders?.code === 0) {
      const rows = Array.isArray(orders.data) ? orders.data : orders.data?.list || [];
      ctx.orders = rows.map((o: any) => ({
        label: `${o.domains || o.domain || `证书 #${o.id}`} · #${o.id}`,
        value: o.id,
      }));
    }
    if (accounts?.code === 0) {
      const rows = Array.isArray(accounts.data) ? accounts.data : accounts.data?.list || [];
      ctx.accounts = rows.map((a: any) => ({ label: a.name || `账户 #${a.id}`, value: a.id, type: String(a.type || '') }));
    }
    if (providers?.code === 0) ctx.providers = providers.data || {};
  }

  if (kind === 'preheat' && t) {
    try {
      const res = await api<any>('GET', `/cdn/preheat-tasks/${t.id}`);
      if (res.code === 0) ctx.preheat = res.data;
    } catch {
      ctx.preheat = t.raw;
    }
  }

  if (kind === 'deploy' && t) {
    // 列表接口已经带回 config 掩码
    ctx.deploy = t.raw;
  }

  return ctx;
}

/** 拉某个域名 + 主机记录下的记录，供定时切换选择目标 */
export async function loadRecords(did: any, rr: string): Promise<FormCtx['records']> {
  if (!did) return [];
  try {
    const res = await api<any>('GET', `/domains/${did}/records`, {
      subdomain: rr || undefined,
      pagesize: 100,
    });
    if (res.code !== 0) return [];
    const list = res.data?.list || [];
    return list
      .filter((r: any) => r.RecordId)
      .map((r: any) => ({
        label: `${r.Value} (${r.Type}${r.Line && r.Line !== '默认' ? ` · ${r.Line}` : ''})`,
        value: r.RecordId,
        record: r,
      }));
  } catch {
    return [];
  }
}

/* ---------------- 初值 ---------------- */

function parseInfo(raw: string): any {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

function splitAt(v: string): { date: string; time: string } {
  const s = String(v || '').replace(' ', 'T');
  if (!s) return { date: '', time: '' };
  const [d, t] = s.split('T');
  return { date: d || '', time: (t || '').slice(0, 5) };
}

export function initModel(kind: TaskKind, t: TaskVM | null, ctx: FormCtx): Record<string, any> {
  const raw = t?.raw || {};

  if (kind === 'switch') {
    const once = t ? Number(raw.type) !== 1 : false;
    const cycle = t ? Number(raw.cycle) || 0 : 0;
    const at = splitAt(raw.switchtime);
    const info = parseInfo(String(raw.recordinfo || ''));
    return {
      did: raw.did ?? '',
      rr: raw.rr ?? '',
      recordid: raw.recordid ?? '',
      target: t ? `${raw.rr && raw.rr !== '@' ? `${raw.rr}.` : ''}${raw.domain || ''}` : '',
      recordValue: info.Value || raw.value || '—',
      mode: once ? 'once' : 'cycle',
      cycle,
      weekday: cycle === 1 ? String(raw.switchdate ?? '0') : '1',
      monthday: cycle === 2 ? Number(raw.switchdate) || 1 : 1,
      time: at.time || '00:00',
      onceAt: once ? `${at.date}T${at.time}` : '',
      switchtype: t ? Number(raw.switchtype) : 0,
      value: raw.value || '',
      line: String(raw.line ?? ''),
      remark: raw.remark || '',
    };
  }

  if (kind === 'optimize') {
    const ipTypes = String(raw.ip_type || 'ipv4')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (s === 'ipv6' || s === 'v6' ? 'v6' : 'v4'));
    return {
      did: raw.did ?? '',
      rr: raw.rr || '',
      cdn_type: Number(raw.cdn_type) || 1,
      type: Number(raw.type) || 0,
      ip_type: [...new Set(ipTypes)] as string[],
      recordnum: Number(raw.recordnum) || 2,
      ttl: Number(raw.ttl) || 600,
      remark: raw.remark || '',
    };
  }

  if (kind === 'check') {
    return {
      name: raw.name || '',
      did: raw.did ?? '',
      sub: raw.sub || '',
      types: String(raw.types || '')
        .split(/[,;，；]/)
        .map((s) => s.trim())
        .filter(Boolean),
      cycle: raw.cycle === 'interval' ? 'interval' : 'daily',
      run_time: (raw.run_time || '04:00').slice(0, 5),
      interval_min: Number(raw.interval_min) || 60,
      notice_email: raw.notice_email || '',
      active: t ? Number(raw.active) === 1 : true,
    };
  }

  if (kind === 'preheat') {
    const src = ctx.preheat || raw;
    return {
      name: src.name || '',
      op: src.op === 'purge' ? 'purge' : 'preheat',
      urls: String(src.urls || ''),
      cycle: src.cycle === 'interval' ? 'interval' : 'daily',
      run_time: (src.run_time || '03:30').slice(0, 5),
      interval_min: Number(src.interval_min) || 60,
      active: t ? Number(src.active) === 1 : true,
    };
  }

  // deploy
  const d = ctx.deploy || raw;
  return {
    aid: d.aid ?? '',
    oid: d.oid ?? '',
    cfg: { ...(d.config || {}) },
    remark: d.remark || '',
  };
}

/* ---------------- Schema ---------------- */

export function schemaFor(kind: TaskKind, m: Record<string, any>, ctx: FormCtx): SchemaField[] {
  if (kind === 'switch') return switchSchema(m, ctx);
  if (kind === 'optimize') return optimizeSchema(m, ctx);
  if (kind === 'check') return checkSchema(ctx);
  if (kind === 'preheat') return preheatSchema();
  return deploySchema(m, ctx);
}

function domainOptions(ctx: FormCtx): FieldOption[] {
  return ctx.domains.map((d) => ({ label: d.label, value: d.value }));
}

function domainType(ctx: FormCtx, did: any) {
  return ctx.domains.find((d) => String(d.value) === String(did))?.type || '';
}

function switchSchema(m: Record<string, any>, ctx: FormCtx): SchemaField[] {
  const records = ctx.records.map((r) => ({ label: r.label, value: r.value }));
  const isCf = domainType(ctx, m.did) === 'cloudflare';
  return [
    {
      key: 'did',
      label: '主域名',
      type: 'select',
      required: true,
      options: domainOptions(ctx),
      placeholder: '选择域名',
      hint: '更改目标域名后，将被视为另一个任务',
    },
    { key: 'rr', label: '主机记录', type: 'text', required: true, placeholder: '例如 www，根域名填 @' },
    {
      key: 'recordid',
      label: '解析记录',
      type: 'select',
      required: true,
      span: 2,
      options: records,
      placeholder: records.length ? '选择要切换的记录' : m.rr ? '没有匹配记录，检查主机记录' : '先填写主机记录',
      hint: '只列出该主机记录下的 A / AAAA / CNAME 记录',
    },
    {
      key: 'mode',
      label: '执行方式',
      type: 'seg',
      span: 2,
      required: true,
      options: [
        { label: '单次执行', value: 'once' },
        { label: '周期执行', value: 'cycle' },
      ],
    },
    {
      key: 'onceAt',
      label: '执行时间',
      type: 'datetime',
      required: true,
      span: 2,
      when: (x) => x.mode === 'once',
      hint: '必须晚于当前时间，执行一次后自动结束',
    },
    {
      key: 'cycle',
      label: '周期',
      type: 'seg',
      required: true,
      when: (x) => x.mode === 'cycle',
      options: [
        { label: '每天', value: 0 },
        { label: '每周', value: 1 },
        { label: '每月', value: 2 },
      ],
    },
    {
      key: 'time',
      label: '执行时刻',
      type: 'time',
      required: true,
      when: (x) => x.mode === 'cycle',
    },
    {
      key: 'weekday',
      label: '星期',
      type: 'select',
      required: true,
      when: (x) => x.mode === 'cycle' && x.cycle === 1,
      options: WEEKDAYS,
    },
    {
      key: 'monthday',
      label: '日期',
      type: 'number',
      required: true,
      min: 1,
      max: 31,
      suffix: '号',
      when: (x) => x.mode === 'cycle' && x.cycle === 2,
      hint: '每月没有该日期时跳过当月',
    },
    {
      key: 'switchtype',
      label: '到点动作',
      type: 'radio',
      span: 2,
      required: true,
      options: [
        { label: '修改解析', value: 0 },
        { label: '启用记录', value: 1 },
        { label: '暂停记录', value: 2 },
        ...(m.mode === 'once' ? [{ label: '删除记录', value: 3 }] : []),
      ],
    },
    {
      key: 'value',
      label: '新的记录值',
      type: 'text',
      span: 2,
      required: true,
      placeholder: 'IP 或目标域名',
      when: (x) => Number(x.switchtype) === 0,
      hint: '仅修改值，TTL 与线路保持不变',
    },
    {
      key: 'line',
      label: 'Cloudflare 代理',
      type: 'radio',
      span: 2,
      when: (x) => Number(x.switchtype) === 0 && isCf,
      options: [
        { label: '保持不变', value: '' },
        { label: '仅 DNS', value: '0' },
        { label: '开启代理', value: '1' },
      ],
    },
    { key: 'remark', label: '备注', type: 'text', span: 2, placeholder: '例如：大促前切到备用集群' },
  ];
}

function optimizeSchema(m: Record<string, any>, ctx: FormCtx): SchemaField[] {
  return [
    {
      key: 'did',
      label: '主域名',
      type: 'select',
      required: true,
      options: domainOptions(ctx),
      placeholder: '选择域名',
    },
    { key: 'rr', label: '主机记录', type: 'text', required: true, placeholder: '例如 cdn' },
    {
      key: 'cdn_type',
      label: 'CDN 厂商',
      type: 'seg',
      span: 2,
      required: true,
      options: [
        { label: 'Cloudflare', value: 1 },
        { label: 'CloudFront', value: 2 },
        { label: 'EdgeOne', value: 4 },
      ],
      hint: '厂商决定优选 IP 的采集来源',
    },
    {
      key: 'type',
      label: '线路类型',
      type: 'seg',
      span: 2,
      required: true,
      options: [
        { label: '默认线路', value: 0 },
        { label: '分线路写入', value: 1 },
      ],
      hint: m.type === 1 ? '按运营商线路分别写入，适合多线机房' : '所有请求共用一组记录',
    },
    {
      key: 'ip_type',
      label: 'IP 类型',
      type: 'checks',
      span: 2,
      required: true,
      options: [
        { label: 'IPv4', value: 'v4' },
        { label: 'IPv6', value: 'v6' },
      ],
    },
    {
      key: 'recordnum',
      label: '每线路记录数',
      type: 'number',
      required: true,
      min: 1,
      max: 50,
      suffix: '条',
    },
    { key: 'ttl', label: 'TTL', type: 'number', required: true, min: 1, max: 604800, suffix: '秒' },
    {
      key: 'remark',
      label: '备注',
      type: 'text',
      span: 2,
      placeholder: '可选',
    },
  ];
}

function checkSchema(ctx: FormCtx): SchemaField[] {
  return [
    { key: 'name', label: '任务名称', type: 'text', span: 2, placeholder: '例如：主站解析', hint: '留空时用域名作为名称' },
    {
      key: 'did',
      label: '域名',
      type: 'select',
      required: true,
      options: domainOptions(ctx),
      placeholder: '选择域名',
    },
    { key: 'sub', label: '子域名', type: 'text', placeholder: '留空表示检测主域名' },
    {
      key: 'types',
      label: '检测类型',
      type: 'checks',
      span: 2,
      options: DNS_TYPES.map((t) => ({ label: t, value: t })),
      hint: '不选表示检测全部常见类型',
    },
    {
      key: 'cycle',
      label: '检测频率',
      type: 'seg',
      span: 2,
      required: true,
      options: [
        { label: '每天定点', value: 'daily' },
        { label: '按间隔', value: 'interval' },
      ],
    },
    { key: 'run_time', label: '执行时刻', type: 'time', required: true, when: (x) => x.cycle === 'daily' },
    {
      key: 'interval_min',
      label: '间隔',
      type: 'number',
      required: true,
      min: 5,
      max: 10080,
      suffix: '分钟',
      when: (x) => x.cycle === 'interval',
      hint: '最短 5 分钟',
    },
    {
      key: 'notice_email',
      label: '告警邮箱',
      type: 'text',
      span: 2,
      placeholder: '留空则使用系统默认通知',
    },
    { key: 'active', label: '启用调度', type: 'switch', span: 2, hint: '暂停后不再自动检测' },
  ];
}

function preheatSchema(): SchemaField[] {
  return [
    { key: 'name', label: '任务名称', type: 'text', span: 2, placeholder: '例如：首页与商品页预热' },
    {
      key: 'op',
      label: '操作',
      type: 'seg',
      span: 2,
      required: true,
      options: [
        { label: '预热', value: 'preheat' },
        { label: '刷新', value: 'purge' },
      ],
      hint: '预热用于新内容提前回源，刷新用于让已缓存内容立即失效',
    },
    {
      key: 'urls',
      label: '链接列表',
      type: 'textarea',
      span: 2,
      required: true,
      rows: 6,
      placeholder: '每行一个完整 URL\nhttps://example.com/\nhttps://example.com/products/1',
      hint: '最多 200 条，仅接受 http / https 开头的完整地址',
    },
    {
      key: 'cycle',
      label: '执行频率',
      type: 'seg',
      span: 2,
      required: true,
      options: [
        { label: '每天定点', value: 'daily' },
        { label: '按间隔', value: 'interval' },
      ],
    },
    { key: 'run_time', label: '执行时刻', type: 'time', required: true, when: (x) => x.cycle === 'daily' },
    {
      key: 'interval_min',
      label: '间隔',
      type: 'number',
      required: true,
      min: 5,
      max: 10080,
      suffix: '分钟',
      when: (x) => x.cycle === 'interval',
    },
    { key: 'active', label: '启用调度', type: 'switch', span: 2 },
  ];
}

function deploySchema(m: Record<string, any>, ctx: FormCtx): SchemaField[] {
  const acc = ctx.accounts.find((a) => String(a.value) === String(m.aid));
  const provider = acc ? ctx.providers[acc.type] : null;
  const fields: SchemaField[] = [
    {
      key: 'oid',
      label: '证书',
      type: 'select',
      required: true,
      span: 2,
      options: ctx.orders,
      placeholder: '选择要部署的证书订单',
      hint: '只列出你可见的证书；续期后会自动用新证书重新部署',
    },
    {
      key: 'aid',
      label: '部署账户',
      type: 'select',
      span: 2,
      required: true,
      options: ctx.accounts,
      placeholder: '选择自动部署账户',
      hint: acc ? `当前账户类型：${provider?.name || acc.type}` : '只有开启了自动部署的证书账户会出现',
    },
  ];

  const inputs = provider?.taskinputs || {};
  for (const [key, f] of Object.entries<any>(inputs)) {
    if (!f) continue;
    const type = String(f.type || 'input');
    const base: SchemaField = {
      key: `cfg.${key}`,
      label: String(f.name || key),
      type: type === 'textarea' ? 'textarea' : type === 'radio' ? 'radio' : type === 'select' ? 'select' : 'text',
      placeholder: f.placeholder,
      hint: f.note || undefined,
      required: !!f.required,
      span: 2,
      options: type === 'radio' || type === 'select' ? toOptions(f.options) : undefined,
    };
    if (type === 'radio' || type === 'select') base.span = 2;
    if (f.show) {
      base.when = (model) => {
        try {
          return evalShow(String(f.show), configOf(model));
        } catch {
          return true;
        }
      };
    }
    fields.push(base);
  }

  fields.push({ key: 'remark', label: '备注', type: 'text', span: 2, placeholder: '可选，例如：生产集群' });
  return fields;
}

/** 部署商的 config 对象（字段以 cfg.xxx 的路径写在 model 上） */
function configOf(m: Record<string, any>): Record<string, any> {
  return m.cfg || {};
}

/* ---------------- 校验 / 提交 ---------------- */

export function validateForm(kind: TaskKind, m: Record<string, any>, ctx: FormCtx): Record<string, string> {
  const e: Record<string, string> = {};

  if (kind === 'switch') {
    if (!m.did) e.did = '请选择域名';
    if (!String(m.rr || '').trim()) e.rr = '请填写主机记录';
    if (!m.recordid) e.recordid = '请选择解析记录';
    if (m.mode === 'once') {
      if (!m.onceAt) e.onceAt = '请选择执行时间';
      else if (new Date(m.onceAt).getTime() <= Date.now()) e.onceAt = '执行时间必须晚于当前时间';
    } else {
      if (!m.time) e.time = '请选择执行时刻';
      if (m.cycle === 1 && m.weekday === '') e.weekday = '请选择星期';
      if (m.cycle === 2 && (Number(m.monthday) < 1 || Number(m.monthday) > 31)) e.monthday = '日期需在 1–31 之间';
    }
    if (Number(m.switchtype) === 0 && !String(m.value || '').trim()) e.value = '修改解析时必须填写新值';
  }

  if (kind === 'optimize') {
    if (!m.did) e.did = '请选择域名';
    if (!String(m.rr || '').trim()) e.rr = '请填写主机记录';
    if (!m.ip_type?.length) e.ip_type = '至少选择一种 IP 类型';
    const n = Number(m.recordnum);
    if (!n || n < 1 || n > 50) e.recordnum = '记录数需在 1–50 之间';
    const ttl = Number(m.ttl);
    if (!ttl || ttl < 1 || ttl > 604800) e.ttl = 'TTL 需在 1–604800 之间';
  }

  if (kind === 'check') {
    if (!m.did) e.did = '请选择域名';
    if (m.cycle === 'daily' && !m.run_time) e.run_time = '请选择执行时刻';
    if (m.cycle === 'interval' && Number(m.interval_min) < 5) e.interval_min = '间隔不能少于 5 分钟';
    if (m.notice_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(m.notice_email))) e.notice_email = '邮箱格式不正确';
  }

  if (kind === 'preheat') {
    const lines = String(m.urls || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) e.urls = '请填写需要提交的链接';
    else if (lines.length > 200) e.urls = '单个任务最多 200 个链接';
    else if (lines.some((u) => !/^https?:\/\//i.test(u))) e.urls = '每一行都需要以 http:// 或 https:// 开头';
    if (m.cycle === 'daily' && !m.run_time) e.run_time = '请选择执行时刻';
    if (m.cycle === 'interval' && Number(m.interval_min) < 5) e.interval_min = '间隔不能少于 5 分钟';
  }

  if (kind === 'deploy') {
    if (!m.oid) e.oid = '请选择证书';
    if (!m.aid) e.aid = '请选择部署账户';
    const acc = ctx.accounts.find((a) => String(a.value) === String(m.aid));
    const inputs = acc ? ctx.providers[acc.type]?.taskinputs || {} : {};
    for (const [key, f] of Object.entries<any>(inputs)) {
      if (!f?.required) continue;
      if (!evalShow(String(f.show || ''), configOf(m))) continue;
      const v = m.cfg?.[key];
      if (v === '' || v === undefined || v === null) e[`cfg.${key}`] = `请填写${f.name || key}`;
    }
  }

  return e;
}

export function bodyFor(kind: TaskKind, m: Record<string, any>, t: TaskVM | null): any {
  if (kind === 'switch') {
    const once = m.mode === 'once';
    const switchtime = once ? String(m.onceAt || '').replace('T', ' ') : String(m.time || '');
    const switchdate = once ? '' : m.cycle === 1 ? String(m.weekday) : m.cycle === 2 ? String(m.monthday) : '';
    return {
      did: Number(m.did),
      rr: String(m.rr || '').trim(),
      recordid: String(m.recordid || ''),
      type: once ? 0 : 1,
      cycle: once ? 0 : Number(m.cycle),
      switchtype: Number(m.switchtype),
      switchdate,
      switchtime,
      value: Number(m.switchtype) === 0 ? String(m.value || '').trim() : '',
      line: Number(m.switchtype) === 0 ? String(m.line ?? '') : '',
      remark: String(m.remark || '').trim(),
      recordinfo: t ? t.raw?.recordinfo || '' : '',
    };
  }

  if (kind === 'optimize') {
    return {
      did: Number(m.did),
      rr: String(m.rr || '').trim(),
      type: Number(m.type),
      ip_type: (m.ip_type || []).map((x: string) => (x === 'v6' ? 'ipv6' : 'ipv4')).join(','),
      cdn_type: Number(m.cdn_type),
      recordnum: Number(m.recordnum),
      ttl: Number(m.ttl),
      remark: String(m.remark || '').trim(),
    };
  }

  if (kind === 'check') {
    return {
      name: String(m.name || '').trim(),
      did: Number(m.did),
      sub: String(m.sub || '').trim() || null,
      types: (m.types || []).join(','),
      cycle: m.cycle,
      run_time: m.cycle === 'daily' ? String(m.run_time || '') : null,
      interval_min: m.cycle === 'interval' ? Number(m.interval_min) : 0,
      notice_email: String(m.notice_email || '').trim(),
      active: m.active ? 1 : 0,
    };
  }

  if (kind === 'preheat') {
    return {
      name: String(m.name || '').trim(),
      urls: String(m.urls || '').trim(),
      op: m.op,
      cycle: m.cycle,
      run_time: m.cycle === 'daily' ? String(m.run_time || '') : null,
      interval_min: m.cycle === 'interval' ? Number(m.interval_min) : 0,
      active: m.active ? 1 : 0,
    };
  }

  return {
    aid: Number(m.aid),
    oid: Number(m.oid),
    config: { ...(m.cfg || {}) },
    remark: String(m.remark || '').trim(),
  };
}

/** 编辑与新建走同一套端点，只有方法不同 */
export function endpointFor(kind: TaskKind, id?: number): { url: string; method: 'POST' | 'PUT' } {
  const base: Record<TaskKind, string> = {
    switch: '/schedule/tasks',
    optimize: '/optimize/tasks',
    check: '/dns-check/tasks',
    deploy: '/deploy/tasks',
    preheat: '/cdn/preheat-tasks',
  };
  return id ? { url: `${base[kind]}/${id}`, method: 'PUT' } : { url: base[kind], method: 'POST' };
}

/* ---------------- 辅助 ---------------- */

/** 部署字段以 cfg.xxx 形式进 model，写回 config 对象 */
export function collectConfig(kind: TaskKind, m: Record<string, any>): Record<string, any> {
  if (kind !== 'deploy') return {};
  return { ...(m.cfg || {}) };
}
