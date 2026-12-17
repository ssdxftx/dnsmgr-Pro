// 轮换的编排逻辑：验证新凭据 → 切换 → 留 7 天回滚窗口。
//
// 一个现实约束：各厂商「创建 AccessKey」的接口权限极高、调用后旧钥是否立即失效也不一致，
// 所以这里不做「替你建新钥」，只做「替你验新钥、替你切、替你留退路」。
// 新钥在厂商控制台建好粘进来——这一步人在场，反而比自动化更安全。

import { SECRET_MASK, isSecretKey } from '../secret.js';
import { dnsProviders } from '../dns/factory.js';
import { cdnConfig } from '../cdn/factory.js';
import { certConfig } from '../cert/factory.js';
import type { ProbeResult } from './probe.js';

export interface RequiredField {
  key: string;
  label: string;
}

/** 只认 `x=='y'` / `x!='y'` 两种形式，够用且绝不 eval */
function showOk(expr: string, config: Record<string, any>): boolean {
  const m = /^\s*(\w+)\s*(==|!=)\s*['"]([^'"]*)['"]\s*$/.exec(String(expr || ''));
  if (!m) return true;
  const cur = String(config?.[m[1]] ?? '');
  return m[2] === '==' ? cur === m[3] : cur !== m[3];
}

/** 各来源的必填字段：dns 用 config、cdn 用 config、cert 用 inputs */
export function requiredFieldsOf(source: string, type: string, config: Record<string, any> = {}): RequiredField[] {
  const pick = (defs: Record<string, any> | undefined): RequiredField[] => {
    if (!defs) return [];
    return Object.entries(defs)
      .filter(([, f]: any) => f && f.required)
      .filter(([, f]: any) => !f.show || showOk(String(f.show), config))
      .map(([key, f]: any) => ({ key, label: String(f.name || key) }));
  };

  if (source === 'dns') return pick(dnsProviders[type]?.config);
  if (source === 'cdn') return pick(cdnConfig[type]?.config as any);
  if (source === 'cert') return pick(certConfig[type]?.inputs);
  return [];
}

/** 缺失或仍是掩码的必填项：掩码意味着前端没改这一项，不能当作「已填写」 */
export function missingFieldsOf(source: string, type: string, config: Record<string, any>): RequiredField[] {
  return requiredFieldsOf(source, type, config).filter((f) => {
    const v = config?.[f.key];
    return v === undefined || v === null || v === '' || v === SECRET_MASK;
  });
}

/**
 * 取「尾号」：前端只展示后 4 位，用于让人确认换的是哪一把。
 * 优先取最后一个敏感字段——各厂商都把真正的密钥放在靠后的位置（SecretId 在前、SecretKey 在后）。
 */
export function tailOf(config: Record<string, any>): string {
  const vals = Object.entries(config || {})
    .filter(([k, v]) => isSecretKey(k) && typeof v === 'string' && v.trim() && v !== SECRET_MASK)
    .map(([, v]) => String(v).trim());
  const last = vals[vals.length - 1] || '';
  return last ? last.slice(-4) : '—';
}

export interface RotateStep {
  label: string;
  ok: boolean;
  note: string;
}

/**
 * 三步验证，对应「换了会不会断」的三个层次：
 * 1 网络能不能到 → 2 钥匙认不认 → 3 认了之后读不读得到东西。
 * 第 3 步最容易被跳过，也最容易出事：能登录但读不到资源，切过去照样断同步。
 */
export function buildSteps(probe: ProbeResult, source: string): RotateStep[] {
  const e = probe.error;
  const reachable = !(e && e.type === 'net');
  const authed = reachable && !(e && (e.type === 'auth' || e.type === 'perm'));
  const readable = probe.ok;

  const apiLabel =
    source === 'dns' ? '解析接口' : source === 'cdn' ? '加速接口' : 'ACME 目录';

  return [
    {
      label: '接口可达',
      ok: reachable,
      note: reachable ? `${apiLabel} · ${probe.ms}ms` : `连不上：${e?.text || '网络不通'}`,
    },
    {
      label: '凭据有效',
      ok: authed,
      note: authed
        ? '签名通过，未触发风控'
        : e?.type === 'auth'
          ? `签名不通过：${e.code || 'AUTH_FAILED'}`
          : e?.type === 'perm'
            ? `被拒绝：${e.text || '权限不足'}`
            : e?.type === 'quota'
              ? '厂商限流，这次结果不可信'
              : '未验证（上一步没通过）',
    },
    {
      label: '能读到资源',
      ok: readable,
      note: readable
        ? probe.resources > 0
          ? `读到 ${probe.resources} 个域名`
          : '接口返回正常'
        : e?.type === 'perm'
          ? '读不到资源：这把钥匙只有部分权限，切过去会断同步'
          : '未验证（上一步没通过）',
    },
  ];
}

/** 失败时的结论：说清「该不该重试」，别让人反复点同一个按钮 */
export function verdictOf(probe: ProbeResult): string {
  const e = probe.error;
  if (!e) return '验证通过';
  if (e.type === 'auth') return `新凭据签名不通过（${e.code || 'AUTH_FAILED'}）：按这把钥匙重试不会变好，先回厂商确认密钥`;
  if (e.type === 'perm') return '新凭据权限不足：能登录但读不到资源，切过去会断同步，先补授权';
  if (e.type === 'quota') return '厂商在限流，这次验证结果不可信：过几分钟再试，别急着换';
  if (e.type === 'net') return '连不上厂商接口：这是我们这边的网络问题，不代表新凭据有问题';
  if (e.type === 'unsupported') return e.text;
  return `验证失败：${e.text || '厂商没有给出原因'}`;
}
