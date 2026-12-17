import type { FastifyInstance } from 'fastify';
import { checkLevel } from '../auth.js';
import { daysUntil, loadInsightScope } from '../lib/insight.js';

/**
 * 资产图谱：只画一条链「域名 → 证书 → 部署任务 → 目标凭据」。
 *
 * 数据全部来自当前用户可见范围内的真实表：
 *   domain / cert_order + cert_domain / cert_deploy / cert_account(deploy=1) + deploy_account_meta。
 * 没有关系外键的节点不画——不用「同域名」猜关系，避免把图谱画成好看但错误的图。
 */

function certState(c: any, hasTask: boolean, now: Date): 'ok' | 'warn' | 'danger' | 'idle' {
  if (Number(c.status) === -1 || Number(c.status) === -2) return 'danger';
  if (Number(c.status) === 4) return 'danger';
  if (Number(c.status) !== 3) return 'idle';
  const d = daysUntil(c.expiretime, now);
  if (d !== null && d < 0) return 'danger';
  if (d !== null && d <= 30) return 'warn';
  if (!hasTask) return 'warn';
  return 'ok';
}

function taskState(t: any): 'ok' | 'warn' | 'danger' | 'idle' {
  if (!Number(t.active)) return 'idle';
  if (Number(t.status) === 1) return 'ok';
  if (Number(t.status) < 0) return 'danger';
  return 'warn';
}

function credState(c: any, now: Date): 'ok' | 'warn' | 'danger' | 'idle' {
  if (!Number(c.status)) return 'idle';
  const d = c.expireAt ? daysUntil(c.expireAt, now) : null;
  if (d !== null && d < 0) return 'danger';
  if (!c.verifyOk && c.verifiedAt) return 'danger';
  if (d !== null && d <= 30) return 'warn';
  return 'ok';
}

export default async function graphRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: (app as any).authenticate };

  app.get('/api/graph/overview', auth, async (req: any) => {
    const scope = await loadInsightScope(req.user);
    const now = new Date();
    const nodes: any[] = [];
    const edges: any[] = [];

    const domainRow = new Map<string, any>();
    for (const d of scope.domains) domainRow.set(String(d.name || '').toLowerCase(), d);

    const tasksByOid = new Map<number, any[]>();
    for (const t of scope.tasks) {
      if (!tasksByOid.has(t.oid)) tasksByOid.set(t.oid, []);
      tasksByOid.get(t.oid)!.push(t);
    }
    const credById = new Map<number, any>();
    for (const c of scope.creds) credById.set(c.id, c);
    const usedByCred = new Map<number, number>();
    for (const t of scope.tasks) usedByCred.set(t.aid, (usedByCred.get(t.aid) || 0) + 1);

    // ---- 域名列：取证书覆盖到的域名（去重） ----
    const domSeen = new Set<string>();
    const addDomain = (rawName: string) => {
      const key = String(rawName || '').trim().toLowerCase();
      if (!key || domSeen.has(key)) return `d:${key}`;
      domSeen.add(key);
      const row = domainRow.get(key);
      const check = row ? Number(row.checkstatus) : 0;
      nodes.push({
        id: `d:${key}`,
        kind: 'domain',
        label: String(row?.name || rawName).trim(),
        sub: row ? `${Number(row.recordcount || 0)} 条解析` : '未纳入域名管理',
        state: !row ? 'ok' : check === 1 ? 'ok' : check === 2 ? 'warn' : 'idle',
        meta: {
          recordcount: row ? Number(row.recordcount || 0) : 0,
          expiretime: row?.expiretime ? String(row.expiretime).slice(0, 10) : '',
          category: row?.category || '未分类',
          remark: row?.remark || '',
          managed: !!row,
          domainId: row ? Number(row.id) : null,
        },
      });
      return `d:${key}`;
    };

    // ---- 证书列 + 覆盖边 ----
    const certNodes: any[] = [];
    for (const c of scope.certs) {
      const names = c.domains.length ? c.domains : [];
      for (const name of names) {
        const did = addDomain(name);
        edges.push({
          from: did,
          to: `c:${c.id}`,
          kind: 'covers',
          state: c.status === 3 && (daysUntil(c.expiretime, now) ?? 0) < 0 ? 'danger' : 'ok',
        });
      }
      const d = daysUntil(c.expiretime, now);
      const hasTask = (tasksByOid.get(c.id) || []).length > 0;
      const state = certState(c, hasTask, now);
      // 未签发（status 0/1/2/负值）时 expiretime 为空，保持 null 让前端显示「未签发」
      const days = c.status === 3 && d !== null ? d : null;
      certNodes.push({
        id: `c:${c.id}`,
        kind: 'cert',
        label: `#${c.id} ${names[0] || '未绑定域名'}`,
        sub: `${names.length} 域名 · ${days === null ? '未签发' : days < 0 ? `过期 ${-days} 天` : `${days} 天`}`,
        state,
        meta: {
          oid: c.id,
          issuer: c.issuer,
          keytype: `${c.keytype || ''} ${c.keysize || ''}`.trim(),
          expiretime: c.expiretime ? c.expiretime.slice(0, 10) : '',
          days,
          status: c.status,
          isauto: c.isauto,
          domains: names,
          error: c.error,
        },
      });
    }
    nodes.push(...certNodes);

    // ---- 部署任务列 + 部署边 ----
    for (const t of scope.tasks) {
      const cred = credById.get(t.aid);
      const tState = taskState(t);
      nodes.push({
        id: `t:${t.id}`,
        kind: 'deploy',
        label: cred?.name || `部署任务 #${t.id}`,
        sub: `订单 #${t.oid}${t.lasttime ? '' : ' · 没推过'}`,
        state: tState,
        meta: {
          taskId: t.id,
          oid: t.oid,
          provider: cred?.typename || cred?.name || '未知部署商',
          nodes: [],
          lasttime: t.lasttime,
          followRenew: Number(t.active) === 1,
          error: t.error,
        },
      });
      edges.push({ from: `c:${t.oid}`, to: `t:${t.id}`, kind: 'deploys', state: tState });
      if (cred) {
        edges.push({ from: `t:${t.id}`, to: `a:${cred.id}`, kind: 'uses', state: credState(cred, now) });
      }
    }

    // ---- 凭据列 ----
    for (const c of scope.creds) {
      const used = usedByCred.get(c.id) || 0;
      const cState = credState(c, now);
      nodes.push({
        id: `a:${c.id}`,
        kind: 'cred',
        label: c.name,
        sub: `${used ? `${used} 个任务` : '没有任务'} · ${c.typename || c.type}`,
        state: cState,
        meta: {
          accId: c.id,
          type: c.type,
          used,
          expireAt: c.expireAt,
          verifyOk: c.verifyOk,
          owner: c.owner,
        },
      });
    }

    const usedCounts = scope.creds.map((c) => usedByCred.get(c.id) || 0);
    const stats = {
      nodes: nodes.length,
      edges: edges.length,
      domains: nodes.filter((n) => n.kind === 'domain').length,
      certs: nodes.filter((n) => n.kind === 'cert').length,
      tasks: nodes.filter((n) => n.kind === 'deploy').length,
      creds: nodes.filter((n) => n.kind === 'cred').length,
      bare: scope.certs.filter((c) => c.status === 3 && !(tasksByOid.get(c.id) || []).length).length,
      expired: scope.certs.filter(
        (c) => c.status === 3 && (daysUntil(c.expiretime, now) ?? 0) < 0,
      ).length,
      sharedCreds: usedCounts.filter((n) => n >= 2).length,
      sharedTasks: Math.max(0, ...usedCounts),
      failed: scope.tasks.filter((t) => t.status < 0).length,
      truncated: scope.truncated,
      canAdmin: checkLevel(req.user, 2),
    };

    return { code: 0, data: { nodes, edges, stats } };
  });
}
