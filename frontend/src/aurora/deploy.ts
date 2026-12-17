/**
 * 部署任务 · 数据模型
 *
 * 一条任务 = 一个部署账户（cert_account deploy=1）+ 一张证书订单（cert_order）+
 * 该厂商的部署参数（cert_deploy.config）。续签之后，启用的任务会在证书更新时重新推送。
 *
 * 后端没有「节点明细」「部分成功」「运行历史」这些概念：
 *   status  1 已部署 / 0 待处理 / -1 失败，失败原因在 error 字段
 *   active  1 启用 / 0 暂停
 *   每次执行的日志从 /api/deploy/tasks/:id/logs 取
 */

export type DeployState = 'deployed' | 'pending' | 'failed' | 'paused';

export interface DeployTask {
  id: number;
  oid: number;
  aid: number;
  type: string;
  typename: string;
  aname?: string;
  aremark?: string;
  config: Record<string, any>;
  remark: string;
  status: number;
  active: number;
  error?: string | null;
  lasttime?: string | null;
  addtime?: string | null;
  domains: string[];
}

export interface DeployStats {
  active: number;
  pending: number;
  deployed: number;
  failed: number;
  last_time: string | null;
}

export const STATE_META: Record<DeployState, { label: string; tone: string; hint: string }> = {
  deployed: { label: '已部署', tone: 'ok', hint: '这张证书已经成功推送过一次' },
  pending: { label: '待部署', tone: 'info', hint: '证书已签发，但还没有成功部署过——点「部署」推一次' },
  failed: { label: '部署失败', tone: 'danger', hint: '上次部署失败，展开可看后端返回的错误与日志' },
  paused: { label: '已暂停', tone: 'neutral', hint: '任务被暂停，续签后不会自动部署' },
};

/** 状态优先级：暂停 > 已部署 > 失败 > 待部署 */
export function stateOf(t: DeployTask): DeployState {
  if (!Number(t.active)) return 'paused';
  if (Number(t.status) === 1) return 'deployed';
  if (Number(t.status) < 0) return 'failed';
  return 'pending';
}

/** 「3 天前」这类相对时间，列表里比绝对时间好读 */
export function ago(s: string | null | undefined) {
  if (!s) return '从未';
  const t = new Date(String(s).replace(/-/g, '/')).getTime();
  if (Number.isNaN(t)) return String(s);
  const diff = Date.now() - t;
  const min = Math.round(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return `${Math.floor(d / 30)} 个月前`;
}

/** 后端 deployConfig 的字段定义（只声明用到的部分） */
export interface DeployProviderField {
  name?: string;
  type?: 'input' | 'radio' | 'select' | 'textarea' | 'checkbox' | string;
  options?: any;
  placeholder?: string;
  value?: any;
  required?: boolean;
  note?: string;
  show?: string;
}

export interface DeployProvider {
  name: string;
  class?: number;
  taskinputs?: Record<string, DeployProviderField> | DeployProviderField[];
}

/** 把 options（对象 / 字符串数组 / {value,label} 数组）统一成 [{value,label}] */
export function fieldOptions(f: DeployProviderField | any): { value: string; label: string }[] {
  const o = f?.options;
  if (!o) return [];
  if (Array.isArray(o)) {
    return o.map((x: any, i: number) =>
      x && typeof x === 'object'
        ? { value: String(x.value ?? i), label: String(x.label ?? x.value ?? '') }
        : { value: String(i), label: String(x) },
    );
  }
  return Object.entries(o).map(([value, label]) => ({ value: String(value), label: String(label) }));
}

function atomTrue(expr: string, config: Record<string, any>): boolean {
  const m = expr.match(/^\s*(\w+)\s*(==|!=)\s*(?:'([^']*)'|"([^"]*)"|([\w.-]+))\s*$/);
  if (!m) return true;
  const actual = String(config[m[1]] ?? '');
  const expected = m[3] ?? m[4] ?? m[5] ?? '';
  return m[2] === '==' ? actual === expected : actual !== expected;
}

/**
 * 解析 deployConfig 里的 show 表达式。
 * 后端导出的表达式带引号、!=、&& 与 ||，比如「product=='cdn'&&deploy_type==1」，不能只认 ==。
 */
export function fieldVisible(show: string | undefined, config: Record<string, any>) {
  if (!show) return true;
  const orParts = String(show).split('||');
  return orParts.some((orPart) => orPart.split('&&').every((atom) => atomTrue(atom, config)));
}

/** 某个部署厂商的字段表（taskinputs 可能是空数组） */
export function fieldsOf(provider: DeployProvider | undefined): Record<string, DeployProviderField> {
  const raw = provider?.taskinputs;
  if (!raw || Array.isArray(raw)) return {};
  return raw;
}
