/**
 * 凭据泄露应急 · 吊销流程
 *
 * 轮换是计划内的，泄露是计划外的。区别不在操作，在时间压力：
 * 轮换可以等到凌晨两点，泄露是每多一分钟就多一分钟的暴露窗口。
 * 所以这个流程的顺序不是「先查原因」，而是「先停血」——清掉本机密钥只要几秒，
 * 查清它怎么泄露的通常要几天。
 *
 * 另一件必须说清的事：系统只能做「本机隔离」——清空本地保存的密钥、停用账户、留痕。
 * 它没有厂商控制台的吊销权限，也不会凭空签发新凭据；厂商侧的旧钥必须由人去控制台禁用，
 * 回来点「我已在厂商控制台禁用」之后，核实项才算通过。
 */

import type { CredImpact } from './credentials';

export type DiscoverMethod = 'repo' | 'log' | 'thirdparty' | 'anomaly' | 'audit';

/* ---------------- 能不能在本机吊销 ---------------- */

/** ACME 账号与手动导入没有保存在本机的长期密钥：列出来但不让选 */
const NO_SECRET_TYPES = new Set([
  'letsencrypt',
  'zerossl',
  'google',
  'litessec',
  'manual',
  'customacme',
]);

export function revocableKey(type: string): boolean {
  return !NO_SECRET_TYPES.has(String(type || ''));
}

/* ---------------- 发现方式 ---------------- */

export const DISCOVERY: Record<DiscoverMethod, { label: string; hint: string; advice: string }> = {
  repo: {
    label: '代码仓库',
    hint: '密钥曾被提交到代码仓库，即使后续删除，仍存在于提交历史中',
    advice: '检查提交历史与所有分支，撤销该仓库的 CI 变量，并排查镜像仓库与派生仓库。',
  },
  log: {
    label: '日志泄露',
    hint: '出现在日志、错误上报或调试输出里',
    advice: '检查日志采集链路与保留期，关闭请求体与响应头打印，并收紧日志平台权限。',
  },
  thirdparty: {
    label: '第三方告知',
    hint: '云厂商、安全团队或白帽子通知',
    advice: '调取近 24 小时调用记录，确认凭据是否被使用；如已使用，需进一步核查资源变更。',
  },
  anomaly: {
    label: '异常调用',
    hint: '账单、流量或告警出现解释不了的调用',
    advice: '该情况风险最高，说明凭据已被使用。吊销后请立即核对资源变更，不能仅查看调用量。',
  },
  audit: {
    label: '例行审计',
    hint: '安全检查时发现暴露，还没看到异常',
    advice: '确认暴露时长与可见范围；即使是内部泄露，也应按外部泄露流程处置。',
  },
};

export const DISCOVERY_ORDER: DiscoverMethod[] = ['repo', 'log', 'thirdparty', 'anomaly', 'audit'];

/* ---------------- 执行步骤 ---------------- */

export interface RevokeStep {
  key: string;
  label: string;
  detail: string;
  ms: number;
  tone: 'danger' | 'warn' | 'ok';
}

/**
 * 三步都是系统真实会做的事，顺序固定：
 * 先清本机密钥（断掉系统内的使用权），再停用账户（避免任务继续拿空密钥重试），
 * 最后写入处置记录与审计。厂商侧禁用旧钥不在这三步里——它只能由人完成。
 */
export function stepsOf(): RevokeStep[] {
  return [
    {
      key: 'clear',
      label: '清除本机凭据',
      detail: '清除系统中保存的密钥并重新加密写入配置，系统不再持有旧密钥',
      ms: 700,
      tone: 'danger',
    },
    {
      key: 'disable',
      label: '停用账户',
      detail: '将账户状态设为停用，同步、调度与部署不再引用该账户',
      ms: 500,
      tone: 'warn',
    },
    {
      key: 'record',
      label: '写入处置记录',
      detail: '记录吊销人、发现方式与影响范围，并写审计日志',
      ms: 400,
      tone: 'ok',
    },
  ];
}

export function totalMsOf(): number {
  return stepsOf().reduce((n, s) => n + s.ms, 0);
}

/* ---------------- 影响预演 ---------------- */

const IMPACT_LABEL: Record<keyof CredImpact, string> = {
  domains: '个解析域名',
  sites: '个加速站点',
  certs: '张证书',
};

export function impactLines(impact: CredImpact): { n: number; text: string }[] {
  const out: { n: number; text: string }[] = [];
  (Object.keys(IMPACT_LABEL) as (keyof CredImpact)[]).forEach((k) => {
    if (impact[k] > 0) out.push({ n: impact[k], text: IMPACT_LABEL[k] });
  });
  return out;
}

/** 吊销之后不会自己恢复的东西：这些才是真正要人盯的 */
export function blindSpots(method: DiscoverMethod, impact: CredImpact): string[] {
  const out: string[] = [];
  if (impact.domains + impact.sites + impact.certs > 0) {
    out.push('所有依赖它的定时任务会连续失败，直到你在服务商页填回新凭据并重新启用。');
  }
  if (impact.certs > 0) {
    out.push('近两天内到期的证书将首先受到影响；续签失败不会触发告警，需到续签窗口才能发现。');
  }
  out.push('系统仅清除本机保存的密钥；在手动禁用前，厂商控制台中的旧密钥仍然有效。');
  if (method === 'repo') {
    out.push('仓库历史中的旧密钥不会因吊销而消失。虽然已无法使用，但仍会被扫描工具反复告警，请在提交信息中注明已失效。');
  }
  if (method === 'anomaly') {
    out.push('已有调用记录说明凭据曾被使用。吊销仅能阻断后续调用，需单独核查此前的操作，尤其是新增与修改的解析记录。');
  }
  return out;
}

/* ---------------- 善后清单 ---------------- */

export interface AftercareItem {
  key: string;
  label: string;
  hint: string;
  /** 默认是否勾选（通知类默认勾，手工改类默认不勾） */
  on: boolean;
}

export function aftercareOf(method: DiscoverMethod): AftercareItem[] {
  return [
    { key: 'vendor', label: '到厂商控制台禁用旧钥', hint: '系统不会替你调厂商接口，这一步不做旧钥仍然有效', on: true },
    { key: 'owner', label: '通知账户负责人', hint: '站内信 + 邮件，附吊销时间与影响范围', on: true },
    { key: 'oncall', label: '同步值班群', hint: '接下来 24 小时该链路出现异常时优先查看', on: true },
    { key: 'deps', label: '通知依赖方', hint: '用过这个账户做发布或脚本的团队', on: method !== 'audit' },
    { key: 'ci', label: '改 CI / 构建变量', hint: '流水线中的旧密钥不会自动更新，下一次发布将失败', on: false },
    { key: 'local', label: '改本地配置', hint: '.env、Postman 与临时脚本中可能仍保留旧密钥', on: false },
    { key: 'ticket', label: '补一张工单 / 事故记录', hint: '写清发现方式、暴露时长、处置动作', on: method !== 'audit' },
  ];
}

/* ---------------- 历史 ---------------- */

export interface RevokeRecord {
  at: string;
  keyName: string;
  method: DiscoverMethod;
  /** 从发现到吊销用了多少秒 */
  latencySec: number;
  impact: number;
  ok: boolean;
  note: string;
}

/** 15 分钟以内算及格，1 小时以外就该复盘了 */
export function latencyTone(sec: number): 'ok' | 'warn' | 'danger' {
  if (sec <= 900) return 'ok';
  if (sec <= 3600) return 'warn';
  return 'danger';
}

export function latencyText(sec: number): string {
  if (sec < 60) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  if (m < 60) return r ? `${m} 分 ${r} 秒` : `${m} 分钟`;
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}
