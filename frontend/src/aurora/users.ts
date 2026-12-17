/* 系统 · 用户与权限：模型、角色字典与展示换算 */

export type RoleKey = 'owner' | 'ops' | 'viewer';

export interface DirUser {
  id: number;
  username: string;
  name: string;
  email: string;
  role: RoleKey;
  status: number;
  pending: boolean;
  twofa: boolean;
  lastIp: string;
  client: string;
  regtime: string;
  lasttime: string;
}

export interface RoleDef {
  key: RoleKey;
  name: string;
  desc: string;
  tone: string;
  members: number;
  avatars: string[];
}

export interface MatrixItem {
  label: string;
  owner: string;
  ops: string;
  viewer: string;
}

export interface MatrixGroup {
  group: string;
  items: MatrixItem[];
}

export interface UsersOverview {
  users: DirUser[];
  roles: RoleDef[];
  matrix: MatrixGroup[];
  kpi: {
    members: number;
    admins: number;
    twofa: number;
    active7d: number;
    pending: number;
    disabled: number;
  };
  me?: number;
  meta: { tookMs: number };
}

export const ROLE_META: Record<RoleKey, { name: string; short: string; tone: string }> = {
  owner: { name: '超级管理员', short: '超管', tone: 'violet' },
  ops: { name: '管理员', short: '管理员', tone: 'ok' },
  viewer: { name: '普通用户', short: '用户', tone: 'neutral' },
};

/** 页面角色键 → 后端 level：owner / ops 都是管理员（level=2），viewer 是普通用户（level=1） */
export function roleLevel(role: string): number {
  return role === 'viewer' ? 1 : 2;
}

export function roleMeta(k: string) {
  return ROLE_META[(k as RoleKey) || 'viewer'] || ROLE_META.viewer;
}

const GRADS = [
  'linear-gradient(135deg,#2be8b0,#8ba4ff)',
  'linear-gradient(135deg,#8ba4ff,#b79bff)',
  'linear-gradient(135deg,#ffc46b,#ff8fc7)',
  'linear-gradient(135deg,#7dffd4,#2be8b0)',
  'linear-gradient(135deg,#ff8fc7,#b79bff)',
];

export function avatarGrad(id: number) {
  return GRADS[Math.abs(id) % GRADS.length];
}

export function initial(name: string) {
  return (name || '?').slice(0, 1).toUpperCase();
}

export function relative(v: string) {
  if (!v) return '从未登录';
  const d = new Date(String(v).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '—';
  const diff = Math.round((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  return `${Math.floor(diff / (86400 * 30))} 个月前`;
}

export function dateOnly(v: string) {
  return v ? String(v).slice(0, 10) : '—';
}

export function isStale(v: string, days = 30) {
  if (!v) return true;
  const d = new Date(String(v).replace(' ', 'T'));
  return Date.now() - d.getTime() > days * 86400000;
}

/** 权限格的三种状态 */
export function permOf(v: string): 'yes' | 'read' | 'no' | 'grant' {
  if (v === 'yes') return 'yes';
  if (v === 'read') return 'read';
  if (v === 'grant') return 'grant';
  return 'no';
}
