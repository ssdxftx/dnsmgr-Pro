// 目录同步接口（SCIM 2.0，只读拉取）：overview 只算差异不写用户表；apply 才按勾选执行。
// 不自动停用本地超管与已绑定 SSO 的账号；组→角色映射复用现有 level；每次应用写 directory_run 与审计。

import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { invalidateAuthUser } from '../lib/auth/userCache.js';
import { sqlTime } from '../lib/sqlTime.js';
import {
  computeDiff,
  ensureSourceRow,
  pullScim,
  roleLevel,
  ROLE_LABEL,
  ROLE_TONE,
  saveSource,
  sourceView,
  DIR_ROLES,
} from '../lib/directory/scim.js';

export default async function directoryRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };
  const isAdmin = (user: any) => checkLevel(user, 2);

  async function buildOverview() {
    const source = await ensureSourceRow();
    const view = sourceView(source);
    const runs: any[] = await query(`SELECT * FROM ${table('directory_run')} ORDER BY id DESC LIMIT 5`);
    const localRows: any[] = await query(`SELECT id, username, level, status FROM ${table('user')}`);
    let changes: any[] = [];
    let status: 'ok' | 'warn' | 'error' = 'ok';
    let note = '同步正常';
    let users = 0;
    let groups = 0;
    let tookMs: number | null = null;
    let pull: any = null;
    let ruleMembers = new Map<string, number>();
    if (!view.baseUrl) {
      status = 'warn';
      note = '尚未配置 SCIM Base URL 与访问令牌';
    } else if (!view.enabled) {
      status = 'warn';
      note = '同步源已停用，不会拉取目录';
    } else {
      try {
        pull = await pullScim(source);
        tookMs = pull.tookMs;
        users = pull.users.filter((u: any) => u.active).length;
        groups = pull.groupNames.length;
        changes = await computeDiff(source, pull);
        ruleMembers = new Map<string, number>();
        for (const r of view.groupMap) {
          ruleMembers.set(r.group, pull.users.filter((u: any) => u.groups.includes(r.group)).length);
        }
        note = `已拉取 ${users} 个启用成员 / ${groups} 个组，${changes.length} 项待确认`;
      } catch (e: any) {
        status = 'error';
        note = String(e?.message || '拉取目录失败').slice(0, 300);
      }
    }
    const remoteActive = new Set((pull?.users || []).filter((u: any) => u.active).map((u: any) => String(u.userName)));
    const synced = localRows.filter((u) => remoteActive.has(String(u.username))).length;
    return {
      changes,
      sources: [
        {
          key: 'scim',
          name: view.name,
          kind: 'scim',
          status,
          users,
          groups,
          tookMs,
          lastAt: view.lastSyncAt || '—',
          note,
          primary: true,
        },
      ],
      runs: runs.map((r) => ({
        id: Number(r.id),
        at: String(r.at || ''),
        trigger: String(r.trigger_type || 'manual'),
        result: String(r.result || 'ok'),
        added: Number(r.added || 0),
        disabled: Number(r.disabled || 0),
        skipped: Number(r.skipped || 0),
        ms: Number(r.ms || 0),
        note: String(r.note || ''),
      })),
      plan: {
        enabled: view.enabled,
        interval: 'manual' as const,
        nextAt: '—',
        lastAt: view.lastSyncAt || '—',
        dryRun: true,
        confirmDisable: true,
      },
      kpi: {
        synced,
        total: localRows.length,
        pending: changes.length,
        lastResult: String(source.last_result || 'ok') as 'ok' | 'partial' | 'fail',
        lastAt: view.lastSyncAt || '—',
      },
      rules: view.groupMap.map((r) => ({
        group: r.group,
        role: ROLE_LABEL[r.role] || r.role,
        tone: ROLE_TONE[r.role] || 'neutral',
        members: ruleMembers.get(r.group) || 0,
      })),
      source: {
        name: view.name,
        baseUrl: view.baseUrl,
        enabled: view.enabled,
        hasToken: view.hasToken,
        defaultRole: view.defaultRole,
        groupMap: view.groupMap,
      },
      canManage: true,
    };
  }

  app.get('/api/directory/overview', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以查看目录同步' };
    return { code: 0, data: await buildOverview() };
  });

  app.post('/api/directory/source', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以修改目录同步配置' };
    const source = await ensureSourceRow();
    const b = req.body || {};
    const baseUrl = String(b.baseUrl ?? source.base_url ?? '').trim();
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) return { code: -1, msg: 'SCIM Base URL 必须以 http(s):// 开头' };
    if (Array.isArray(b.groupMap)) {
      for (const g of b.groupMap) {
        if (!g?.group || !String(g.group).trim()) continue;
        if (!DIR_ROLES.includes(String(g?.role) as any)) return { code: -1, msg: `组「${g.group}」的角色不合法` };
      }
    }
    if (b.defaultRole !== undefined && !DIR_ROLES.includes(String(b.defaultRole) as any)) return { code: -1, msg: '默认角色不合法' };
    let updated: any;
    try {
      updated = await saveSource(source, {
        name: b.name,
        baseUrl,
        token: b.token,
        enabled: b.enabled,
        groupMap: b.groupMap,
        defaultRole: b.defaultRole,
      });
    } catch (e: any) {
      return { code: -1, msg: e?.message || '保存失败' };
    }
    const view = sourceView(updated);
    audit(req, {
      module: 'directory',
      action: 'directory.source.save',
      targetType: 'directory_source',
      targetId: Number(updated.id),
      targetName: view.name,
      summary: `保存目录同步源「${view.name}」（SCIM，${view.enabled ? '启用' : '停用'}，${view.groupMap.length} 条组规则）`,
      detail: { baseUrl: view.baseUrl, enabled: view.enabled, hasToken: view.hasToken, groupMap: view.groupMap },
    });
    return { code: 0, msg: '同步源配置已保存', data: { source: view } };
  });

  app.post('/api/directory/apply', auth, async (req: any) => {
    if (!isAdmin(req.user)) return { code: -1, msg: '只有管理员可以应用目录变更' };
    const started = Date.now();
    const source = await ensureSourceRow();
    const view = sourceView(source);
    if (!view.baseUrl || !view.enabled) return { code: -1, msg: '同步源尚未配置或已停用' };
    let pull: any;
    try {
      pull = await pullScim(source);
    } catch (e: any) {
      await query(`UPDATE ${table('directory_source')} SET last_result = 'fail', last_error = ? WHERE id = ?`, [String(e?.message || '拉取失败').slice(0, 500), Number(source.id)]);
      return { code: -1, msg: String(e?.message || '拉取目录失败') };
    }
    const changes = await computeDiff(source, pull);
    const ids: string[] = Array.isArray(req.body?.ids) ? (req.body.ids as any[]).map(String) : [];
    if (!ids.length) return { code: -1, msg: '请选择要应用的变更' };
    const selected = changes.filter((c) => ids.includes(c.id));
    let added = 0;
    let disabled = 0;
    let groupsChanged = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const c of selected) {
      if (c.kind === 'conflict') {
        skipped.push({ id: c.id, reason: c.reason || '冲突项保留本地值' });
        continue;
      }
      const user: any = await queryOne(`SELECT * FROM ${table('user')} WHERE username = ? LIMIT 1`, [c.username]);
      if (c.kind === 'add') {
        if (user) {
          skipped.push({ id: c.id, reason: '本地已存在同名账号' });
          continue;
        }
        if (c.email) {
          const dup = await queryOne(`SELECT id FROM ${table('user')} WHERE email = ? LIMIT 1`, [c.email]);
          if (dup) {
            skipped.push({ id: c.id, reason: `邮箱 ${c.email} 已被其他账号使用` });
            continue;
          }
        }
        const role = c.role && DIR_ROLES.includes(c.role as any) ? c.role : view.defaultRole;
        const hash = bcrypt.hashSync(randomBytes(24).toString('hex'), 10);
        try {
          await query(
            `INSERT INTO ${table('user')} (username, password, is_api, apikey, level, regtime, status, is_super, token_version, email, remark)
             VALUES (?, ?, 0, '', ?, NOW(), 1, 0, 0, ?, ?)`,
            [c.username, hash, roleLevel(role), c.email || null, `目录同步创建（${ROLE_LABEL[role]}）`],
          );
          added += 1;
        } catch (e: any) {
          skipped.push({ id: c.id, reason: `创建失败：${e?.message || '写入冲突'}` });
        }
        continue;
      }
      if (!user) {
        skipped.push({ id: c.id, reason: '本地账号已不存在' });
        continue;
      }
      if (Number(user.is_super || 0) === 1) {
        skipped.push({ id: c.id, reason: '本地超级管理员账号不会被目录同步修改' });
        continue;
      }
      if (c.kind === 'disable') {
        const identities = await queryOne(`SELECT id FROM ${table('user_identity')} WHERE uid = ? LIMIT 1`, [Number(user.id)]);
        if (identities) {
          skipped.push({ id: c.id, reason: '已绑定单点登录的账号不会被目录同步停用' });
          continue;
        }
        if (Number(user.status) === 0) {
          skipped.push({ id: c.id, reason: '账号已经是停用状态' });
          continue;
        }
        await query(`UPDATE ${table('user')} SET status = 0, token_version = token_version + 1 WHERE id = ?`, [Number(user.id)]);
        invalidateAuthUser(Number(user.id));
        disabled += 1;
        continue;
      }
      if (c.kind === 'group') {
        const role = c.role && DIR_ROLES.includes(c.role as any) ? c.role : '';
        if (!role) {
          skipped.push({ id: c.id, reason: '组规则未命中，保持现有角色' });
          continue;
        }
        const nextLevel = roleLevel(role);
        if (Number(user.level) === nextLevel) {
          skipped.push({ id: c.id, reason: '角色已经是目标值' });
          continue;
        }
        await query(`UPDATE ${table('user')} SET level = ? WHERE id = ?`, [nextLevel, Number(user.id)]);
        groupsChanged += 1;
      }
    }
    const applied = added + disabled + groupsChanged;
    const ms = Date.now() - started;
    const result = skipped.length && applied === 0 ? 'fail' : skipped.length ? 'partial' : 'ok';
    const now = sqlTime(new Date());
    const note = `新建 ${added} 个账号，停用 ${disabled} 人，角色调整 ${groupsChanged} 项，跳过 ${skipped.length} 项`;
    const runIns: any = await query(
      `INSERT INTO ${table('directory_run')} (at, trigger_type, result, added, disabled, skipped, ms, note, detail_json) VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?)`,
      [now, result, added, disabled, skipped.length, ms, note, JSON.stringify({ applied, skipped, groupsChanged })],
    );
    await query(`UPDATE ${table('directory_source')} SET last_sync_at = ?, last_result = ?, last_error = '' WHERE id = ?`, [now, result, Number(source.id)]);
    audit(req, {
      module: 'directory',
      action: 'directory.apply',
      targetType: 'directory_source',
      targetId: Number(source.id),
      targetName: view.name,
      summary: `应用目录同步变更：${note}`,
      detail: { added, disabled, groupsChanged, skipped: skipped.slice(0, 20) },
    });
    return {
      code: 0,
      msg: applied ? `已应用 ${applied} 项变更${skipped.length ? `，跳过 ${skipped.length} 项` : ''}` : `没有可应用的变更${skipped.length ? `，跳过 ${skipped.length} 项` : ''}`,
      data: { applied, added, disabled, groupsChanged, skipped, runId: Number(runIns?.insertId || 0), result },
    };
  });
}
