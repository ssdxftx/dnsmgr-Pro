import type { FastifyInstance } from 'fastify';
import { query, table } from '../db.js';
import { daysUntil, loadInsightScope } from '../lib/insight.js';
import { fmtDateTime } from '../lib/util.js';
import { audit } from '../lib/audit/context.js';

/**
 * 风险与待办：不是又一张表，而是把证书、域名、部署与凭据里已经存在的问题收成一张清单。
 *
 * 信号每次请求实时计算（只读底层表）；「忽略 / 稍后」只写 inbox_state，
 * 按用户隔离，绝不改动告警、证书或部署任务本身。
 * 扫描不出来源的「策略 / 站点」信号不在此列——后端没有对应数据时不编造。
 */

interface Signal {
  id: string;
  source: 'cert' | 'domain' | 'deploy' | 'credential';
  severity: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  why: string;
  evidence: string;
  action: string;
  to: string;
  deadline?: string;
  impact: number;
  impactUnit: string;
  since?: string;
  state: 'open' | 'snoozed' | 'ignored';
  snoozeUntil?: string;
}

function dayOf(v: string): string {
  return String(v || '').slice(0, 10);
}

function buildSignals(scope: any, now: Date): Signal[] {
  const out: Signal[] = [];
  const st = new Map<string, any>();
  for (const t of scope.tasks) {
    if (!st.has(t.aid)) st.set(t.aid, []);
    st.get(t.aid)!.push(t);
  }

  // ---- 证书：已过期 / 即将到期 / 签发失败 ----
  for (const c of scope.certs) {
    const names = c.domains || [];
    const first = names[0] || `订单 #${c.id}`;
    const d = daysUntil(c.expiretime, now);
    if (Number(c.status) === 3 && d !== null) {
      if (d < 0) {
        out.push({
          id: `cert:${c.id}:expired`,
          source: 'cert',
          severity: 'critical',
          title: `${first} 的证书已过期 ${-d} 天`,
          why: '使用这张证书的站点会直接报证书错误；续签成功后还需要重新部署到目标。',
          evidence: `到期 ${dayOf(c.expiretime)} · 自动续签${Number(c.isauto) === 1 ? '开启' : '关闭'} · 覆盖 ${names.length} 个域名`,
          action: '查看证书',
          to: '/v2/certificates',
          deadline: dayOf(c.expiretime),
          impact: Math.max(1, names.length),
          impactUnit: '个域名',
          since: dayOf(c.updatetime || c.addtime) || undefined,
          state: 'open',
        });
      } else if (d <= 30) {
        out.push({
          id: `cert:${c.id}:expiring`,
          source: 'cert',
          severity: d <= 7 ? 'high' : 'medium',
          title: `${first} 的证书 ${d} 天后到期`,
          why: Number(c.isauto) === 1
            ? '已开启自动续签；如果 DNS 验证失败，到期前会进入失败状态。'
            : '没有开启自动续签，到期后不会自动换新证书。',
          evidence: `到期 ${dayOf(c.expiretime)} · 自动续签${Number(c.isauto) === 1 ? '开启' : '关闭'} · 覆盖 ${names.length} 个域名`,
          action: '查看证书',
          to: '/v2/certificates',
          deadline: dayOf(c.expiretime),
          impact: Math.max(1, names.length),
          impactUnit: '个域名',
          state: 'open',
        });
      }
    }
    if (Number(c.status) < 0 && Number(c.status) !== -3 && Number(c.status) !== -4) {
      // -3/-4 是已吊销/已过期等历史状态，不作为「失败」重复提醒
      out.push({
        id: `cert:${c.id}:failed`,
        source: 'cert',
        severity: 'high',
        title: `${first} 证书处理失败`,
        why: c.error || '最近一次签发/续签没有成功，重试前不会自己恢复。',
        evidence: `订单 #${c.id} · 状态 ${c.status} · ${dayOf(c.updatetime || c.addtime) || '时间未知'}`,
        action: '查看日志',
        to: '/v2/certificates',
        impact: Math.max(1, names.length),
        impactUnit: '个域名',
        since: dayOf(c.updatetime || c.addtime) || undefined,
        state: 'open',
      });
    }
  }

  // ---- 域名到期 ----
  for (const dom of scope.domains) {
    const d = daysUntil(dom.expiretime, now);
    if (d === null) continue;
    const name = String(dom.name || '');
    if (d < 0) {
      out.push({
        id: `domain:${dom.id}:expired`,
        source: 'domain',
        severity: 'critical',
        title: `${name} 域名已过期 ${-d} 天`,
        why: '域名过期后解析随时可能被注册商停用，证书续签的 DNS 验证也会失败。',
        evidence: `到期 ${dayOf(dom.expiretime)} · ${Number(dom.recordcount || 0)} 条解析`,
        action: '查看域名',
        to: `/v2/domains/${dom.id}`,
        deadline: dayOf(dom.expiretime),
        impact: 1,
        impactUnit: '个域名',
        state: 'open',
      });
    } else if (d <= 30) {
      out.push({
        id: `domain:${dom.id}:expiring`,
        source: 'domain',
        severity: d <= 7 ? 'high' : 'medium',
        title: `${name} 域名 ${d} 天后到期`,
        why: '到期前需要在注册商处续费；过期后解析与证书验证都会受影响。',
        evidence: `到期 ${dayOf(dom.expiretime)} · ${Number(dom.recordcount || 0)} 条解析`,
        action: '查看域名',
        to: `/v2/domains/${dom.id}`,
        deadline: dayOf(dom.expiretime),
        impact: 1,
        impactUnit: '个域名',
        state: 'open',
      });
    }
  }

  // ---- 部署任务失败 ----
  const credById = new Map<number, any>();
  for (const c of scope.creds) credById.set(c.id, c);
  for (const t of scope.tasks) {
    if (Number(t.status) >= 0) continue;
    const cred = credById.get(t.aid);
    const label = cred?.name ? `「${cred.name}」` : `#${t.id}`;
    out.push({
      id: `deploy:${t.id}:failed`,
      source: 'deploy',
      severity: 'high',
      title: `部署任务${label}执行失败`,
      why: t.error || '最近一次部署没有成功，目标机器上仍然是旧证书。',
      evidence: `订单 #${t.oid} · ${t.lasttime ? `上次执行 ${t.lasttime}` : '从未成功执行'}`,
      action: '查看任务',
      to: '/v2/deploy',
      impact: 1,
      impactUnit: '个任务',
      since: dayOf(t.lasttime) || undefined,
      state: 'open',
    });
  }

  // ---- 部署账户：到期与验证失败 ----
  for (const c of scope.creds) {
    if (!Number(c.status)) continue;
    const used = (st.get(c.id) || []).length;
    const d = c.expireAt ? daysUntil(c.expireAt, now) : null;
    if (d !== null && d < 0) {
      out.push({
        id: `cred:${c.id}:expired`,
        source: 'credential',
        severity: 'high',
        title: `部署账户「${c.name}」凭据已过期 ${-d} 天`,
        why: used ? `有 ${used} 个部署任务在用这套凭据，认证失败会全部中断。` : '凭据已过期，下次部署会认证失败。',
        evidence: `到期 ${dayOf(c.expireAt)} · ${c.typename || c.type} · 最近验证 ${c.verifiedAt || '未知'}`,
        action: '去轮换',
        to: '/v2/deploy-accounts',
        deadline: dayOf(c.expireAt),
        impact: used,
        impactUnit: '个任务',
        state: 'open',
      });
    } else if (!c.verifyOk && c.verifiedAt) {
      out.push({
        id: `cred:${c.id}:verify`,
        source: 'credential',
        severity: 'high',
        title: `部署账户「${c.name}」验证失败`,
        why: used ? `有 ${used} 个部署任务依赖它，最近一次连接验证没有通过。` : '最近一次连接验证没有通过，部署前请先修复。',
        evidence: `最近验证 ${c.verifiedAt} · ${c.typename || c.type}`,
        action: '查看账户',
        to: '/v2/deploy-accounts',
        impact: used,
        impactUnit: '个任务',
        since: dayOf(c.verifiedAt) || undefined,
        state: 'open',
      });
    } else if (d !== null && d <= 30) {
      out.push({
        id: `cred:${c.id}:expiring`,
        source: 'credential',
        severity: 'medium',
        title: `部署账户「${c.name}」凭据 ${d} 天后到期`,
        why: '到期后依赖它的部署任务会开始失败；建议提前轮换。',
        evidence: `到期 ${dayOf(c.expireAt)} · ${c.typename || c.type} · 被 ${used} 个任务引用`,
        action: '去轮换',
        to: '/v2/deploy-accounts',
        deadline: dayOf(c.expireAt),
        impact: used,
        impactUnit: '个任务',
        state: 'open',
      });
    }
  }

  return out;
}

async function currentSignals(user: any): Promise<{ signals: Signal[]; scannedAt: string }> {
  const scope = await loadInsightScope(user);
  const now = new Date();
  const signals = buildSignals(scope, now);
  const rows = await query(
    `SELECT signal_key, state, snooze_until FROM ${table('inbox_state')} WHERE uid = ?`,
    [Number(user.uid)],
  ).catch(() => []);
  const stateMap = new Map<string, any>();
  for (const r of rows as any[]) stateMap.set(String(r.signal_key), r);
  for (const s of signals) {
    const row = stateMap.get(s.id);
    if (!row) continue;
    if (String(row.state) === 'ignored') {
      s.state = 'ignored';
    } else if (String(row.state) === 'snoozed') {
      const until = String(row.snooze_until || '');
      // 延后到期后自动回到未处理；过期的记录不需要人工清理
      if (until && until > fmtDateTime(now)) {
        s.state = 'snoozed';
        s.snoozeUntil = dayOf(until);
      }
    }
  }
  return { signals, scannedAt: fmtDateTime(now) };
}

export default async function inboxRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };

  app.get('/api/inbox/overview', auth, async (req: any) => {
    const data = await currentSignals(req.user);
    return { code: 0, data };
  });

  app.post('/api/inbox/snooze', auth, async (req: any) => {
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 100) : [];
    if (!ids.length) return { code: -1, msg: '没有选中任何一条' };
    const days = Math.min(30, Math.max(1, Math.round(Number(req.body?.days) || 1)));
    const { signals } = await currentSignals(req.user);
    const known = new Set(signals.map((s) => s.id));
    const hit = ids.filter((id) => known.has(id));
    if (!hit.length) return { code: -1, msg: '条目已不存在' };
    const now = new Date();
    const until = new Date(now.getTime() + days * 86400000);
    const untilStr = fmtDateTime(until);
    for (const key of hit) {
      await query(
        `INSERT INTO ${table('inbox_state')} (uid, signal_key, state, snooze_until, updated_at)
         VALUES (?, ?, 'snoozed', ?, ?)
         ON DUPLICATE KEY UPDATE state = VALUES(state), snooze_until = VALUES(snooze_until), updated_at = VALUES(updated_at)`,
        [Number(req.user.uid), key, untilStr, fmtDateTime(now)],
      );
    }
    audit(req, {
      targetType: 'inbox',
      targetName: `${hit.length} 条待办`,
      summary: `稍后处理 ${hit.length} 条待办到 ${dayOf(untilStr)}`,
      detail: { ids: hit, days },
    });
    return { code: 0, msg: `已延后到 ${dayOf(untilStr)}`, data: { count: hit.length, until: dayOf(untilStr) } };
  });

  app.post('/api/inbox/ignore', auth, async (req: any) => {
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 100) : [];
    if (!ids.length) return { code: -1, msg: '没有选中任何一条' };
    const { signals } = await currentSignals(req.user);
    const known = new Set(signals.map((s) => s.id));
    const hit = ids.filter((id) => known.has(id));
    if (!hit.length) return { code: -1, msg: '条目已不存在' };
    const now = fmtDateTime(new Date());
    for (const key of hit) {
      await query(
        `INSERT INTO ${table('inbox_state')} (uid, signal_key, state, snooze_until, updated_at)
         VALUES (?, ?, 'ignored', NULL, ?)
         ON DUPLICATE KEY UPDATE state = 'ignored', snooze_until = NULL, updated_at = VALUES(updated_at)`,
        [Number(req.user.uid), key, now],
      );
    }
    audit(req, {
      targetType: 'inbox',
      targetName: `${hit.length} 条待办`,
      summary: `忽略 ${hit.length} 条待办`,
      detail: { ids: hit },
    });
    return { code: 0, msg: '已忽略，可在「已忽略」里恢复', data: { count: hit.length } };
  });

  app.post('/api/inbox/restore', auth, async (req: any) => {
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 100) : [];
    if (!ids.length) return { code: -1, msg: '没有选中任何一条' };
    for (const key of ids) {
      await query(`DELETE FROM ${table('inbox_state')} WHERE uid = ? AND signal_key = ?`, [
        Number(req.user.uid),
        key,
      ]);
    }
    audit(req, {
      targetType: 'inbox',
      targetName: `${ids.length} 条待办`,
      summary: `恢复 ${ids.length} 条待办为未处理`,
      detail: { ids },
    });
    return { code: 0, msg: '已恢复到未处理', data: { count: ids.length } };
  });
}
