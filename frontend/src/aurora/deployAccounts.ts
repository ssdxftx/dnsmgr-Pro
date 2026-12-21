/**
 * 部署账户 · 数据模型
 *
 * 这里的「账户」是一套**凭据**，不是云厂商账号本身。
 * 同一个云账号可以挂多套凭据（主账号 / 只读 / 项目级），各自独立到期、独立轮换——
 * 过去把它们拆成三个「账号」，才导致「这是哪个账号的 Key」永远对不上。
 *
 * 类型与字段必须和后端 deployConfig 的 inputs 一一对应：
 * 以前这里写的是「云 API AK/SK」「对象存储 OSS」四种虚构类型，真实宝塔 provider 要的是
 * url + key，全栈云要的是邮箱 + 密码，OSS 根本没有 deploy provider——保存时全对不上。
 */

import type { Component } from 'vue';
import { ServerOutline, CloudOutline, ArchiveOutline, TerminalOutline } from '@vicons/ionicons5';
import type { SchemaField } from './form';

export type CredType = 'btpanel' | 'qzyun' | 's3storage' | 'ssh';

/** disabled 不是「坏了」，是被人为停用——和失效区分开，避免误判成故障 */
export type CredHealth = 'ok' | 'expiring' | 'expired' | 'invalid' | 'unverified' | 'disabled';

export interface CredTask {
  id: number;
  name: string;
  state: string;
  /** 该任务里靠这套凭据跑的节点数 */
  nodes?: number;
}

export interface CredStep {
  name: string;
  ok: boolean;
  ms: number;
  note?: string;
}

export interface CredHistory {
  at: string;
  by: string;
  note: string;
  tail: string;
}

export interface DeployAccount {
  id: number;
  type: CredType;
  name: string;
  remark: string;
  owner: string;
  createdAt: string;
  status: number;
  /** 后端只回显掩码；明文密钥不会下发到前端 */
  config: Record<string, string>;
  /** 主密钥尾号，用于确认「是不是这一套」 */
  tail?: string;
  configState?: string;
  /** 凭据到期日；'' 表示不过期（SSH 私钥） */
  expireAt: string;
  verifiedAt: string | null;
  verifyOk: boolean;
  rotateAt: string | null;
  tasks: CredTask[];
  history: CredHistory[];
  steps?: CredStep[];
}

export const TYPE_META: Record<
  CredType,
  { name: string; short: string; tone: string; icon: Component; where: string; secret: string; tip: string }
> = {
  btpanel: {
    name: '宝塔面板',
    short: '宝塔',
    tone: 'violet',
    icon: ServerOutline,
    where: '面板 → 设置 → API 接口',
    secret: 'key',
    tip: '面板地址需填写完整 URL（含端口），不带路径后缀；接口密钥仅用于调用面板接口，不是面板登录密码',
  },
  qzyun: {
    name: '全栈云',
    short: '全栈云',
    tone: 'info',
    icon: CloudOutline,
    where: 'panel.qzyun.cn 账号',
    secret: 'password',
    tip: '全栈云部署使用登录邮箱和密码，由程序登录控制台更新证书，无需 AccessKey',
  },
  s3storage: {
    name: 'S3 存储',
    short: 'S3',
    tone: 'warn',
    icon: ArchiveOutline,
    where: '对象存储控制台 → 访问密钥',
    secret: 'SecretAccessKey',
    tip: '支持 AWS S3、MinIO、阿里云 OSS（S3 兼容模式）；存储桶与保存路径在部署任务里填',
  },
  ssh: {
    name: 'SSH 服务器',
    short: 'SSH',
    tone: 'ok',
    icon: TerminalOutline,
    where: '服务器上的 ~/.ssh 与登录信息',
    secret: 'privatekey',
    tip: '支持密码或私钥认证；填写主机密钥指纹后将校验服务器身份，防止中间人攻击',
  },
};

/** 后端可能还存着通过 /api/cert/accounts 建的其他部署类型，未知类型不能把页面打崩 */
export function typeMeta(type: string): {
  name: string;
  short: string;
  tone: string;
  icon: Component;
  where: string;
  secret: string;
  tip: string;
} {
  return (
    TYPE_META[type as CredType] || {
      name: type || '未知类型',
      short: (type || '未知').slice(0, 4),
      tone: 'neutral',
      icon: ServerOutline,
      where: '',
      secret: '',
      tip: '该部署类型由证书模块维护，此处仅展示状态与任务引用',
    }
  );
}

export const HEALTH_META: Record<CredHealth, { label: string; tone: string; hint: string }> = {
  ok: { label: '正常', tone: 'ok', hint: '最近一次验证通过，凭据在有效期内' },
  expiring: { label: '即将到期', tone: 'warn', hint: '30 天内到期，建议在过期前完成轮换' },
  expired: { label: '已过期', tone: 'danger', hint: '凭据已过期，认证会被直接拒绝' },
  invalid: { label: '验证失败', tone: 'danger', hint: '最近一次验证失败，可能是密钥已撤销或权限被收回' },
  unverified: { label: '未验证', tone: 'neutral', hint: '尚未验证，无法确认该凭据是否可用' },
  disabled: { label: '已停用', tone: 'neutral', hint: '账户已手动停用，引用它的任务将不再执行' },
};

/** 各类型的字段定义：与后端 deployConfig.inputs 对齐，新建与编辑共用一套 */
export function accountFields(type: string): SchemaField[] {
  const proxy: SchemaField = {
    key: 'proxy',
    label: '使用代理服务器',
    type: 'seg',
    span: 2,
    options: [
      { label: '否', value: '0' },
      { label: '是', value: '1' },
    ],
    hint: '走系统设置里的 HTTP 代理访问目标',
  };
  if (type === 'btpanel') {
    return [
      {
        key: 'url',
        label: '面板地址',
        type: 'text',
        span: 2,
        required: true,
        placeholder: 'http://192.168.1.100:8888',
        hint: '带协议和端口，不要带 /config 等后缀；本机要能直接访问',
      },
      {
        key: 'key',
        label: '接口密钥',
        type: 'password',
        span: 2,
        required: true,
        placeholder: '面板设置里生成的接口密钥',
        hint: '只用于调用面板接口，不是面板登录密码',
      },
      proxy,
      { key: 'expireAt', label: '密钥有效期至', type: 'date', span: 1, hint: '面板密钥若设了有效期，填这里以便提前提醒' },
    ];
  }
  if (type === 'qzyun') {
    return [
      {
        key: 'email',
        label: '登录邮箱',
        type: 'text',
        span: 2,
        required: true,
        placeholder: 'ops@example.com',
        hint: '全栈云控制台的登录账号',
      },
      {
        key: 'password',
        label: '登录密码',
        type: 'password',
        span: 2,
        required: true,
        placeholder: '全栈云账号登录密码',
      },
      proxy,
      { key: 'expireAt', label: '密码有效期至', type: 'date', span: 1, hint: '账号密码若设了有效期，填这里以便提前提醒' },
    ];
  }
  if (type === 's3storage') {
    return [
      { key: 'AccessKeyId', label: 'AccessKeyId', type: 'text', required: true, placeholder: '示例：AKIA…（AWS）或 LTAI…（阿里云）' },
      {
        key: 'SecretAccessKey',
        label: 'SecretAccessKey',
        type: 'password',
        required: true,
        placeholder: '仅在创建时显示一次',
      },
      {
        key: 'endpoint',
        label: 'S3 Endpoint',
        type: 'text',
        span: 2,
        required: true,
        placeholder: 's3.amazonaws.com 或 minio.example.com:9000',
        hint: 'AWS S3 填 s3.区域.amazonaws.com；其他 S3 兼容服务填对应地址（默认 HTTPS）',
      },
      { key: 'region', label: '区域', type: 'text', required: true, placeholder: 'us-east-1' },
      proxy,
      { key: 'expireAt', label: '凭据到期日', type: 'date', span: 1, hint: '云厂商访问密钥通常有效期为 90 天，过期后调用会被拒绝' },
    ];
  }
  if (type === 'ssh') {
    return [
      { key: 'host', label: '主机地址', type: 'text', required: true, placeholder: '10.0.3.11', hint: 'IP 或可解析的域名' },
      { key: 'port', label: '端口', type: 'text', required: true, placeholder: '22' },
      { key: 'username', label: '用户名', type: 'text', required: true, placeholder: 'root' },
      {
        key: 'auth',
        label: '认证方式',
        type: 'seg',
        span: 2,
        options: [
          { label: '密码认证', value: '0' },
          { label: '密钥认证', value: '1' },
        ],
      },
      {
        key: 'password',
        label: '登录密码',
        type: 'password',
        span: 2,
        required: true,
        when: (m) => String(m.auth ?? '0') !== '1',
      },
      {
        key: 'privatekey',
        label: '私钥',
        type: 'textarea',
        span: 2,
        required: true,
        rows: 5,
        placeholder: '-----BEGIN OPENSSH PRIVATE KEY-----',
        when: (m) => String(m.auth ?? '0') === '1',
      },
      {
        key: 'passphrase',
        label: '私钥口令',
        type: 'password',
        span: 2,
        placeholder: '没有就留空',
        when: (m) => String(m.auth ?? '0') === '1',
      },
      {
        key: 'host_fingerprint',
        label: '主机密钥指纹',
        type: 'text',
        span: 2,
        placeholder: '可选，形如 SHA256:xxxx',
        hint: '填写后校验服务器主机密钥，防中间人',
      },
    ];
  }
  return [];
}

/** 轮换时只需要重填秘密本身，其余配置沿用 */
export function rotateFields(type: string, auth?: string): SchemaField[] {
  if (type === 'ssh') {
    const useKey = String(auth ?? '1') === '1';
    return [
      {
        key: useKey ? 'privatekey' : 'password',
        label: useKey ? '新的私钥' : '新的登录密码',
        type: useKey ? 'textarea' : 'password',
        span: 2,
        required: true,
        rows: 5,
      },
    ];
  }
  if (type === 'btpanel') {
    return [
      { key: 'key', label: '新的接口密钥', type: 'password', span: 2, required: true },
      { key: 'expireAt', label: '新的到期日', type: 'date', span: 1, hint: '按平台设定的有效期填写，系统将据此提前提醒' },
    ];
  }
  if (type === 'qzyun') {
    return [
      { key: 'password', label: '新的登录密码', type: 'password', span: 2, required: true },
      { key: 'expireAt', label: '新的到期日', type: 'date', span: 1, hint: '按平台设定的有效期填写，系统将据此提前提醒' },
    ];
  }
  if (type === 's3storage') {
    return [
      { key: 'SecretAccessKey', label: '新的 SecretAccessKey', type: 'password', span: 2, required: true },
      { key: 'expireAt', label: '新的到期日', type: 'date', span: 1, hint: '按平台设定的有效期填写，系统将据此提前提醒' },
    ];
  }
  return [];
}

export const SECRET_LABEL: Record<string, string> = {
  btpanel: '接口密钥',
  qzyun: '登录密码',
  s3storage: 'SecretAccessKey',
  ssh: '登录凭据',
};

export function daysLeft(expireAt: string): number | null {
  if (!expireAt) return null;
  const t = new Date(`${expireAt.replace(/-/g, '/')} 00:00:00`).getTime();
  if (Number.isNaN(t)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((t - today.getTime()) / 86400000);
}

export function healthOf(a: DeployAccount): CredHealth {
  if (!Number(a.status)) return 'disabled';
  const d = daysLeft(a.expireAt);
  // 过期比「上次验证失败」更具体：直接说哪天过期，比说「验证失败」有用
  if (d !== null && d < 0) return 'expired';
  if (!a.verifyOk) return a.verifiedAt ? 'invalid' : 'unverified';
  if (d !== null && d <= 30) return 'expiring';
  return 'ok';
}

export function isCritical(h: CredHealth) {
  return h === 'expired' || h === 'invalid';
}

/** 中间固定 8 个点：既能看出是秘密，也不泄露真实长度 */
export function maskSecret(v: string) {
  if (!v) return '未设置';
  const s = String(v).replace(/\s+/g, '');
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

/** 到期条的填充比例：90 天为满格，越少越短 */
export function expirePct(expireAt: string) {
  const d = daysLeft(expireAt);
  if (d === null) return 100;
  // 过期就画满：进度条表示「有效期走完了」，不是「剩余 0」的空槽
  if (d <= 0) return 100;
  return Math.max(4, Math.min(100, Math.round((d / 90) * 100)));
}

export function expireLine(expireAt: string) {
  const d = daysLeft(expireAt);
  if (d === null) return '';
  if (d < 0) return `已过期 ${-d} 天`;
  if (d === 0) return '今天到期';
  return `${d} 天后到期`;
}

export function targetOf(a: DeployAccount) {
  if (a.type === 'btpanel') return String(a.config.url || '').replace(/^https?:\/\//, '');
  if (a.type === 'ssh') return `${a.config.host || ''}:${a.config.port || '22'} · ${a.config.username || ''}`;
  if (a.type === 's3storage') return `${a.config.endpoint || ''} · ${a.config.region || ''}`;
  if (a.type === 'qzyun') return String(a.config.email || '');
  return String(a.config.url || a.config.host || a.config.email || a.type);
}

/** 相对时间：详情里「3 天前验证过」比绝对时间更能触发判断 */
export function agoText(s: string | null) {
  if (!s) return '从未验证';
  const t = new Date(s.replace(/-/g, '/')).getTime();
  if (Number.isNaN(t)) return s;
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return `${Math.floor(d / 30)} 个月前`;
}

/** 输入框里的到期日：默认给 90 天后 */
export function defaultExpireDate(d = new Date()) {
  const t = new Date(d.getTime() + 90 * 86400000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}
