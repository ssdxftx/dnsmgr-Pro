// SCIM 2.0 目录源拉取与差异计算。
// 首期只读：从配置的 SCIM Base URL 拉 Users/Groups，overview 只算差异不写用户表；
// apply 才按勾选的变更执行，且不自动停用本地超管与已绑定 SSO 的账号。

import { query, queryOne, table } from '../../db.js';
import { decryptText, encryptText } from '../secret.js';
import { assertUrlAllowed } from '../netGuard.js';
import { fetchWithProxy } from '../http.js';
import { parseJson, sqlTime } from '../sqlTime.js';

export const DIR_ROLES = ['owner', 'ops', 'viewer'] as const;
export const ROLE_LABEL: Record<string, string> = { owner: '管理员', ops: '运维', viewer: '只读' };
export const ROLE_TONE: Record<string, string> = { owner: 'ok', ops: 'info', viewer: 'neutral' };

export function roleLevel(role: string): number {
  return role === 'viewer' ? 1 : 2;
}

export function levelRole(level: number): string {
  return Number(level) >= 2 ? 'ops' : 'viewer';
}

const DEFAULT_GROUP_MAP = [
  { group: 'dnsmgr-admins', role: 'owner' },
  { group: 'dnsmgr-ops', role: 'ops' },
  { group: 'dnsmgr-viewers', role: 'viewer' },
];

export async function ensureSourceRow(): Promise<any> {
  let row: any = await queryOne(`SELECT * FROM ${table('directory_source')} ORDER BY id ASC LIMIT 1`);
  if (row) return row;
  const now = sqlTime(new Date());
  await query(
    `INSERT INTO ${table('directory_source')} (name, kind, base_url, token_enc, enabled, group_map_json, default_role, created_at, updated_at)
     VALUES ('企业目录（SCIM 2.0）', 'scim', '', NULL, 0, ?, 'viewer', ?, ?)`,
    [JSON.stringify(DEFAULT_GROUP_MAP), now, now],
  );
  row = await queryOne(`SELECT * FROM ${table('directory_source')} ORDER BY id ASC LIMIT 1`);
  return row;
}

export function sourceView(row: any) {
  const map = parseJson<any[]>(row.group_map_json, DEFAULT_GROUP_MAP);
  return {
    id: Number(row.id),
    name: String(row.name || '企业目录（SCIM 2.0）'),
    kind: 'scim',
    baseUrl: String(row.base_url || ''),
    enabled: Number(row.enabled || 0) === 1,
    hasToken: !!String(row.token_enc || '').trim(),
    groupMap: map.filter((m) => m && m.group).map((m) => ({ group: String(m.group), role: (DIR_ROLES as readonly string[]).includes(m.role) ? m.role : 'viewer' })),
    defaultRole: DIR_ROLES.includes(row.default_role) ? row.default_role : 'viewer',
    lastSyncAt: row.last_sync_at ? String(row.last_sync_at) : '',
  };
}

export interface ScimUser {
  id: string;
  userName: string;
  displayName: string;
  email: string;
  active: boolean;
  groups: string[];
}

export interface ScimPull {
  users: ScimUser[];
  groupNames: string[];
  groupMembers: Map<string, string[]>;
  tookMs: number;
}

function asList(v: any): any[] {
  return Array.isArray(v) ? v : [];
}

export async function pullScim(source: any): Promise<ScimPull> {
  const base = String(source.base_url || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('尚未配置 SCIM Base URL');
  let token = '';
  try {
    token = decryptText(source.token_enc) || '';
  } catch {
    throw new Error('目录同步令牌无法解密，请重新填写');
  }
  if (!token) throw new Error('尚未配置 SCIM 访问令牌');
  const started = Date.now();
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/scim+json, application/json' };

  const fetchAll = async (resource: string): Promise<any[]> => {
    const out: any[] = [];
    for (let page = 1; page <= 10; page++) {
      const url = `${base}/${resource}?startIndex=${out.length + 1}&count=100`;
      await assertUrlAllowed(url);
      const res = await fetchWithProxy(url, { headers, signal: AbortSignal.timeout(8000) });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      if (res.status < 200 || res.status >= 300) {
        const detail = json?.detail || json?.error || text.slice(0, 120) || '';
        throw new Error(`${resource} 返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`);
      }
      const list = asList(json?.Resources);
      out.push(...list);
      const total = Number(json?.totalResults ?? out.length);
      if (!list.length || out.length >= total) break;
    }
    return out;
  };

  const rawUsers = await fetchAll('Users');
  let rawGroups: any[] = [];
  try {
    rawGroups = await fetchAll('Groups');
  } catch {
    rawGroups = [];
  }
  const groupMembers = new Map<string, string[]>();
  const groupNames: string[] = [];
  for (const g of rawGroups) {
    const name = String(g?.displayName || g?.name || '').trim();
    if (!name) continue;
    if (!groupMembers.has(name)) {
      groupMembers.set(name, []);
      groupNames.push(name);
    }
    for (const m of asList(g?.members)) {
      const v = String(m?.value ?? '').trim();
      if (v) groupMembers.get(name)!.push(v);
    }
  }

  const users: ScimUser[] = [];
  for (const u of rawUsers) {
    const id = String(u?.id ?? u?.externalId ?? '').trim();
    const userName = String(u?.userName ?? u?.emails?.[0]?.value ?? '').trim();
    if (!userName) continue;
    const email = String(asList(u?.emails)[0]?.value ?? u?.emails ?? u?.email ?? '').trim();
    const displayName = String(u?.displayName ?? u?.name?.formatted ?? `${u?.name?.givenName || ''}${u?.name?.familyName || ''}`).trim();
    const active = !(u?.active === false || String(u?.active).toLowerCase() === 'false');
    const groups: string[] = [];
    for (const g of asList(u?.groups)) {
      const n = String(g?.display ?? g?.value ?? '').trim();
      if (n && !groups.includes(n)) groups.push(n);
    }
    for (const [gname, members] of groupMembers) {
      if (id && members.includes(id) && !groups.includes(gname)) groups.push(gname);
    }
    users.push({ id, userName, displayName: displayName || userName, email, active, groups });
  }
  return { users, groupNames, groupMembers, tookMs: Date.now() - started };
}

export interface DirChangeView {
  id: string;
  kind: 'add' | 'disable' | 'group' | 'conflict';
  username: string;
  name: string;
  email: string;
  dept: string;
  groups: string[];
  from: string;
  to: string;
  reason: string;
  lastLogin: string;
  owned: number;
  defaultOn: boolean;
  detail?: string;
  role?: string;
}

function matchGroupRole(groups: string[], map: Array<{ group: string; role: string }>): { group: string; role: string } | null {
  for (const m of map) {
    if (groups.includes(String(m.group))) return { group: String(m.group), role: (DIR_ROLES as readonly string[]).includes(m.role) ? m.role : 'viewer' };
  }
  return null;
}

export async function computeDiff(source: any, pull: ScimPull): Promise<DirChangeView[]> {
  const view = sourceView(source);
  const locals: any[] = await query(`SELECT id, username, email, level, status, is_super FROM ${table('user')}`);
  const byName = new Map(locals.map((u) => [String(u.username || ''), u]));
  const identities: any[] = await query(`SELECT uid FROM ${table('user_identity')}`);
  const bound = new Set(identities.map((i) => Number(i.uid)));
  const changes: DirChangeView[] = [];
  const seen = new Set<string>();

  for (const ru of pull.users) {
    const username = ru.userName;
    seen.add(username);
    const local = byName.get(username);
    const remoteGroups = ru.groups;
    if (ru.active && !local) {
      const hit = matchGroupRole(remoteGroups, view.groupMap);
      const role = hit ? hit.role : view.defaultRole;
      changes.push({
        id: `add:${username}`,
        kind: 'add',
        username,
        name: ru.displayName,
        email: ru.email,
        dept: '',
        groups: remoteGroups,
        from: '—',
        to: ROLE_LABEL[role] || role,
        reason: hit ? `组 ${hit.group} 命中规则「${ROLE_LABEL[role]}」` : `未命中任何组规则，走默认角色「${ROLE_LABEL[role]}」`,
        lastLogin: '从未登录',
        owned: 0,
        defaultOn: !!hit,
        detail: hit ? undefined : '未命中组规则的账号默认不勾选，确认权限范围后再应用。',
        role,
      });
    } else if (!ru.active && local) {
      const uid = Number(local.id);
      if (Number(local.is_super || 0) === 1) {
        changes.push({
          id: `conflict:${username}`,
          kind: 'conflict',
          username,
          name: ru.displayName,
          email: ru.email,
          dept: '',
          groups: remoteGroups,
          from: '启用（超级管理员）',
          to: '停用',
          reason: '本地超级管理员账号不会被目录同步停用',
          lastLogin: '',
          owned: 0,
          defaultOn: false,
          detail: '需要在成员页人工确认后再处理，目录同步不会动超级管理员。',
        });
      } else if (bound.has(uid)) {
        changes.push({
          id: `conflict:${username}`,
          kind: 'conflict',
          username,
          name: ru.displayName,
          email: ru.email,
          dept: '',
          groups: remoteGroups,
          from: '启用（已绑定 SSO）',
          to: '停用',
          reason: '已绑定单点登录的账号不会被目录同步停用',
          lastLogin: '',
          owned: 0,
          defaultOn: false,
          detail: '请先在单点登录/成员页确认该账号是否应停用。',
        });
      } else if (Number(local.status) === 1) {
        changes.push({
          id: `disable:${username}`,
          kind: 'disable',
          username,
          name: ru.displayName || username,
          email: ru.email || String(local.email || ''),
          dept: '',
          groups: remoteGroups,
          from: `${ROLE_LABEL[levelRole(Number(local.level))]} · 启用`,
          to: '停用',
          reason: 'IdP 标记为已停用',
          lastLogin: '',
          owned: 0,
          defaultOn: true,
          detail: '停用会立即递增 token_version，让该账号所有已登录会话失效；账号与审计记录保留。',
        });
      }
    } else if (ru.active && local) {
      if (Number(local.is_super || 0) === 1) continue;
      const hit = matchGroupRole(remoteGroups, view.groupMap);
      if (!hit) continue;
      const curRole = levelRole(Number(local.level));
      if (roleLevel(hit.role) !== Number(local.level)) {
        changes.push({
          id: `group:${username}`,
          kind: 'group',
          username,
          name: ru.displayName || username,
          email: ru.email || String(local.email || ''),
          dept: '',
          groups: remoteGroups,
          from: ROLE_LABEL[curRole],
          to: ROLE_LABEL[hit.role],
          reason: `组 ${hit.group} 命中规则「${ROLE_LABEL[hit.role]}」`,
          lastLogin: '',
          owned: 0,
          defaultOn: true,
          role: hit.role,
        });
      }
    }
  }
  return changes;
}

export async function saveSource(source: any, patch: {
  name?: string;
  baseUrl?: string;
  token?: string;
  enabled?: boolean;
  groupMap?: Array<{ group: string; role: string }>;
  defaultRole?: string;
}): Promise<any> {
  const name = String(patch.name ?? source.name ?? '').trim().slice(0, 80) || '企业目录（SCIM 2.0）';
  const baseUrl = String(patch.baseUrl ?? source.base_url ?? '').trim().replace(/\/+$/, '');
  const tokenIn = String(patch.token ?? '').trim();
  const tokenEnc = tokenIn && !/^\*+$/.test(tokenIn) ? encryptText(tokenIn) : source.token_enc || null;
  const enabled = patch.enabled === undefined ? Number(source.enabled || 0) === 1 : !!patch.enabled;
  const defaultRole = (DIR_ROLES as readonly string[]).includes(String(patch.defaultRole)) ? String(patch.defaultRole) : sourceView(source).defaultRole;
  let groupMap = sourceView(source).groupMap;
  if (Array.isArray(patch.groupMap)) {
    groupMap = [];
    for (const g of patch.groupMap) {
      const group = String(g?.group || '').trim();
      const role = String(g?.role || '');
      if (!group) continue;
      if (!(DIR_ROLES as readonly string[]).includes(role)) throw new Error(`角色不合法：${role}`);
      if (!groupMap.some((x: any) => x.group === group)) groupMap.push({ group, role });
    }
  }
  await query(
    `UPDATE ${table('directory_source')} SET name = ?, kind = 'scim', base_url = ?, token_enc = ?, enabled = ?, group_map_json = ?, default_role = ?, updated_at = ? WHERE id = ?`,
    [name, baseUrl, tokenEnc, enabled ? 1 : 0, JSON.stringify(groupMap), defaultRole, sqlTime(new Date()), Number(source.id)],
  );
  return queryOne(`SELECT * FROM ${table('directory_source')} WHERE id = ?`, [Number(source.id)]);
}
