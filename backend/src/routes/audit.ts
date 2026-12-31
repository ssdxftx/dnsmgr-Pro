import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { escapeLike, contentDisposition } from '../lib/util.js';

function parseJson(v: any): any {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(String(v));
  } catch {
    return null;
  }
}

const TIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/;

export default async function auditRoutes(app: FastifyInstance) {
  const auth = { preHandler: (app as any).authenticate };

  app.get('/api/audit/logs', auth, async (req: any) => {
    const q = req.query || {};
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 20));
    // 深分页上限：审计表按时间索引，翻到上万里之后没有意义且会拖慢数据库
    const offset = Math.min(10000, Math.max(0, Number(q.offset) || 0));
    const now = new Date();
    const defStart = new Date(now.getTime() - 7 * 86400_000);

    const startTime = TIME_RE.test(String(q.startTime || '')) ? String(q.startTime) : fmt(defStart);
    const endTime = TIME_RE.test(String(q.endTime || '')) ? String(q.endTime) : fmt(now);

    let where = ' WHERE addtime >= ? AND addtime <= ?';
    const params: any[] = [startTime, endTime];

    const isAdmin = checkLevel(req.user, 2);
    if (isAdmin) {
      if (q.uid !== undefined && q.uid !== '') {
        where += ' AND uid = ?';
        params.push(Number(q.uid));
      }
    } else {
      where += ' AND uid = ?';
      params.push(Number(req.user.uid));
    }
    for (const [k, col] of [
      ['module', 'module'],
      ['action', 'action'],
    ] as const) {
      if (q[k]) {
        where += ` AND ${col} = ?`;
        params.push(String(q[k]));
      }
    }
    if (q.result === '0' || q.result === '1' || q.result === 0 || q.result === 1) {
      where += ' AND result = ?';
      params.push(Number(q.result));
    }
    if (q.target) {
      where += " AND target_name LIKE ? ESCAPE '!'";
      params.push(`%${escapeLike(String(q.target))}%`);
    }
    if (q.kw) {
      where += " AND (summary LIKE ? ESCAPE '!' OR target_name LIKE ? ESCAPE '!' OR ip LIKE ? ESCAPE '!' OR username LIKE ? ESCAPE '!')";
      const like = `%${escapeLike(String(q.kw))}%`;
      params.push(like, like, like, like);
    }

    const totalRow = await queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table('audit_log')}${where}`, params);
    const rows = await query(
      `SELECT id, uid, username, auth_type, api_key_id, api_key_name, module, action, method, path, target_type, target_id, target_name,
              summary, detail, changes, result, errmsg, status, ip, ua, cost_ms, addtime
       FROM ${table('audit_log')}${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    const total = Number(totalRow?.c || 0);
    return {
      code: 0,
      data: {
        total,
        // 命中过多时提示缩小时间范围，避免前端误以为只有当前页
        truncated: total > 10000,
        // errmsg 可能包含 SQL 片段、表名、内部路径等 5xx 细节，只对管理员返回
        list: (rows as any[]).map((r) => ({
          ...r,
          errmsg: isAdmin ? r.errmsg : '',
          detail: parseJson(r.detail),
          changes: parseJson(r.changes),
        })),
      },
    };
  });

  app.get('/api/audit/logs/export', auth, async (req: any, reply: any) => {
    const q = req.query || {};
    const format = String(q.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
    const limit = Math.min(10000, Math.max(1, Number(q.limit) || 5000));
    const now = new Date();
    const defStart = new Date(now.getTime() - 7 * 86400_000);
    const startTime = TIME_RE.test(String(q.startTime || '')) ? String(q.startTime) : fmt(defStart);
    const endTime = TIME_RE.test(String(q.endTime || '')) ? String(q.endTime) : fmt(now);
    let where = ' WHERE addtime >= ? AND addtime <= ?';
    const params: any[] = [startTime, endTime];
    const isAdmin = checkLevel(req.user, 2);
    if (isAdmin) {
      if (q.uid !== undefined && q.uid !== '') {
        where += ' AND uid = ?';
        params.push(Number(q.uid));
      }
    } else {
      where += ' AND uid = ?';
      params.push(Number(req.user.uid));
    }
    for (const [k, col] of [['module', 'module'], ['action', 'action']] as const) {
      if (q[k]) {
        where += ` AND ${col} = ?`;
        params.push(String(q[k]));
      }
    }
    if (q.result === '0' || q.result === '1' || q.result === 0 || q.result === 1) {
      where += ' AND result = ?';
      params.push(Number(q.result));
    }
    if (q.kw) {
      const like = `%${escapeLike(String(q.kw))}%`;
      where += " AND (summary LIKE ? ESCAPE '!' OR target_name LIKE ? ESCAPE '!' OR username LIKE ? ESCAPE '!')";
      params.push(like, like, like);
    }
    const rows = await query(
      `SELECT id, uid, username, auth_type, api_key_id, api_key_name, module, action, method, path,
              target_type, target_id, target_name, summary, result, errmsg, status, ip, ua, cost_ms, addtime
         FROM ${table('audit_log')}${where} ORDER BY id DESC LIMIT ?`,
      [...params, limit],
    );
    // 与列表接口同口径：普通用户导出也不能带出内部错误信息
    if (!isAdmin) for (const row of rows as any[]) row.errmsg = '';
    if (format === 'json') return { code: 0, data: { total: rows.length, list: rows } };
    const header = ['id', 'uid', 'username', 'auth_type', 'api_key_id', 'api_key_name', 'module', 'action', 'method', 'path', 'target_type', 'target_id', 'target_name', 'summary', 'result', 'errmsg', 'status', 'ip', 'ua', 'cost_ms', 'addtime'];
    const lines = [header.join(',')];
    for (const row of rows as any[]) {
      lines.push(header.map((key) => csvCell(row[key])).join(','));
    }
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', contentDisposition(`audit-${startTime.slice(0, 10)}.csv`));
    return '\uFEFF' + lines.join('\r\n');
  });

  // 统计卡：今日 / 近 7 天失败 / 近 30 天活跃用户
  app.get('/api/audit/stats', auth, async (req: any) => {
    const scope = checkLevel(req.user, 2) ? '' : ' AND uid = ' + Number(req.user.uid);
    const row = await queryOne<any>(
      `SELECT COUNT(*) AS total,
              SUM(addtime >= CURDATE()) AS today,
              SUM(result = 0 AND addtime >= DATE_SUB(NOW(), INTERVAL 7 DAY)) AS failed7d,
              COUNT(DISTINCT CASE WHEN uid > 0 THEN uid END) AS users30d
       FROM ${table('audit_log')}
       WHERE addtime >= DATE_SUB(NOW(), INTERVAL 30 DAY)${scope}`,
    );
    return {
      code: 0,
      data: {
        total: Number(row?.total || 0),
        today: Number(row?.today || 0),
        failed7d: Number(row?.failed7d || 0),
        users30d: Number(row?.users30d || 0),
      },
    };
  });

  /**
   * 近 7 天活跃度：热力图要的是「哪几个小时在动」，不是每条日志。
   * 只取 7 天、只取 4 列，在内存里聚合——SQL 侧按小时分桶在 MySQL 与 SQLite 上写法不同，
   * 而这几千行数据不值得为它维护两套 SQL。
   */
  app.get('/api/audit/activity', auth, async (req: any) => {
    const isAdmin = checkLevel(req.user, 2);
    const now = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const keys: string[] = [];
    const metas: { key: string; label: string; short: string }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
      keys.push(key);
      metas.push({
        key,
        label: i === 0 ? '今天' : i === 1 ? '昨天' : WEEK[d.getDay()],
        short: `${p2(d.getMonth() + 1)}-${p2(d.getDate())}`,
      });
    }

    let where = ' WHERE addtime >= ?';
    const params: any[] = [`${keys[0]} 00:00:00`];
    if (!isAdmin) {
      where += ' AND uid = ?';
      params.push(Number(req.user.uid));
    }
    // 聚合下推到 SQL：substr 在 SQLite 与 MySQL 上语法一致，避免把 5 万行日志读进 Node 内存
    const bucketRows = await query<any>(
      `SELECT substr(addtime, 1, 10) AS d, substr(addtime, 12, 2) AS h, COUNT(*) AS c
         FROM ${table('audit_log')}${where} GROUP BY substr(addtime, 1, 10), substr(addtime, 12, 2)`,
      params,
    );
    const idx = new Map(keys.map((k, i) => [k, i]));
    const hours: number[][] = keys.map(() => Array.from({ length: 24 }, () => 0));
    let totalRows = 0;
    for (const r of bucketRows) {
      const i = idx.get(String(r.d || ''));
      const h = Number(r.h);
      const c = Number(r.c || 0);
      totalRows += c;
      if (i === undefined || !Number.isFinite(h) || h < 0 || h >= 24) continue;
      hours[i][h] += c;
    }

    const actionRows = await query<any>(
      `SELECT action, COUNT(*) AS c FROM ${table('audit_log')}${where} AND action <> '' GROUP BY action ORDER BY c DESC LIMIT 6`,
      params,
    );
    const userRows = await query<any>(
      `SELECT uid, username, COUNT(*) AS c, MAX(addtime) AS last
         FROM ${table('audit_log')}${where} AND uid <> 0 GROUP BY uid, username ORDER BY c DESC LIMIT 20`,
      params,
    );
    const users = new Map<number, any>();
    for (const r of userRows) {
      const uid = Number(r.uid || 0);
      if (!uid) continue;
      const prev = users.get(uid);
      if (!prev) {
        users.set(uid, { uid, name: String(r.username || '未知'), role: '', count: Number(r.c || 0), last: String(r.last || '') });
      } else {
        prev.count += Number(r.c || 0);
        if (String(r.last || '') > prev.last) prev.last = String(r.last || '');
      }
    }
    const topUsers = [...users.values()].sort((a, b) => b.count - a.count).slice(0, 5);

    // 角色一次查表补齐：审计表只存 username，等级在 user 表里；ID 数量有限（前 5）不需要分块
    const uids = topUsers.map((u) => u.uid);
    if (uids.length) {
      const us = await query<any>(
        `SELECT id, level, is_super FROM ${table('user')} WHERE id IN (${uids.map(() => '?').join(',')})`,
        uids,
      );
      const role = new Map<number, string>();
      for (const u of us) role.set(Number(u.id), Number(u.level) >= 2 || Number(u.is_super) === 1 ? '管理员' : '运维');
      for (const u of topUsers) u.role = role.get(u.uid) || '';
    }

    return {
      code: 0,
      data: {
        days: metas.map((m, i) => ({ ...m, hours: hours[i] })),
        users: topUsers,
        actions: actionRows.map((r) => ({ action: String(r.action || ''), count: Number(r.c || 0) })),
        truncated: totalRows >= 50000,
      },
    };
  });
}

function fmt(d: Date): string {
  const p = (n: number) => (n < 10 ? '0' + n : String(n));
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function csvCell(value: any): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // 公式注入：以 = + - @ 或制表/回车开头的单元格会被 Excel/WPS 当作公式求值（DDE/HYPERLINK 外带）。
  // 审计内容包含未认证用户可写入的用户名，必须在导出时中和。
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
