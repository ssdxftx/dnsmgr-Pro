import type { FastifyInstance } from 'fastify';
import { query, queryOne, table } from '../db.js';
import { configGet, configSet } from '../config.js';
import { fmtDateTime, hasOwn, escapeLike, clampLimit, clampOffset } from '../lib/util.js';
import { getLicense, executeOne } from '../lib/optimize/optimizeService.js';
import { withDistributedLock } from '../lib/scheduler/distLock.js';
import { checkLevel } from '../auth.js';
import { canAccessDomainAccount, canWriteDomainAccount } from '../lib/accounts/visibility.js';
import { SECRET_MASK } from '../lib/secret.js';

// 优选IP接口仅管理员可用
const authenticate = (app: FastifyInstance) => ({
  preHandler: async (req: any, reply: any) => {
    await (app as any).authenticate(req, reply);
    if (!req.user) return;
    if (!checkLevel(req.user, 2)) return reply.code(403).send({ code: -1, msg: '无权限' });
  },
});

function isNullOrEmpty(v: any): boolean {
  return v === null || v === undefined || v === '';
}

function proxyHasCredentials(value: string): boolean {
  const v = String(value || '').trim();
  if (!v) return false;
  try {
    const u = new URL(v);
    if (u.username || u.password) return true;
  } catch {
    // 非标准 URL 由正则兜底判断是否带 userinfo
  }
  return /\/\/[^/@\s]+@/.test(v);
}

export default async function optimizeRoutes(app: FastifyInstance) {
  const auth = authenticate(app);

  // 域名列表（排除 cloudflare，用于添加任务）
  app.get('/api/optimize/domains', auth, async (req: any) => {
    const kw = String(req.query?.kw ?? '').trim();
    const conds = ["B.type <> 'cloudflare'", "(B.visibility <> 'private' OR B.owner_uid = ?)"];
    const params: any[] = [Number(req.user.uid)];
    if (kw) {
      conds.push("A.name LIKE ? ESCAPE '!'");
      params.push('%' + escapeLike(kw) + '%');
    }
    const rows = await query(
      `SELECT A.id, A.name FROM ${table('domain')} A JOIN ${table('account')} B ON A.aid = B.id WHERE ${conds.join(' AND ')} ORDER BY A.id DESC LIMIT 2000`,
      params,
    );
    return { code: 0, data: rows };
  });

  // 设置
  app.get('/api/optimize/settings', auth, async () => {
    const key = (await configGet('optimize_ip_key', '')) || '';
    const proxy = (await configGet('optimize_ip_proxy', '')) || '';
    return {
      code: 0,
      data: {
        optimize_ip_api: (await configGet('optimize_ip_api', '0')) || '0',
        // 密钥不回显明文，以掩码返回
        optimize_ip_key: key ? SECRET_MASK : '',
        // 代理地址含账号密码时不回显明文，提交掩码表示沿用原值
        optimize_ip_proxy: proxyHasCredentials(proxy) ? SECRET_MASK : proxy,
        optimize_ip_min: (await configGet('optimize_ip_min', '30')) || '30',
      },
    };
  });

  app.post('/api/optimize/settings', auth, async (req: any) => {
    const b = req.body || {};
    // 白名单：仅允许写入本模块配置项，避免越权覆盖 sys_key 等内部配置
    const allowed = ['optimize_ip_api', 'optimize_ip_key', 'optimize_ip_proxy', 'optimize_ip_min'];
    for (const key of allowed) {
      if (!(key in b)) continue;
      const value = b[key];
      // 掩码表示未修改密钥/代理地址，沿用原值
      if ((key === 'optimize_ip_key' || key === 'optimize_ip_proxy') && String(value) === SECRET_MASK) continue;
      if (key === 'optimize_ip_min') {
        const minute = Number(value);
        if (!Number.isInteger(minute) || minute < 10 || minute > 10080) {
          return { code: -1, msg: '自动更新时间间隔需为 10-10080 分钟之间的整数' };
        }
        await configSet(key, String(minute));
        continue;
      }
      await configSet(key, String(value));
    }
    return { code: 0, msg: 'succ' };
  });

  // 查询积分
  app.post('/api/optimize/queryapi', auth, async (req: any) => {
    const api = Number((req.body || {}).optimize_ip_api);
    let key = String((req.body || {}).optimize_ip_key ?? '').trim();
    // 前端未重新输入密钥时提交的是掩码，回退使用已保存的密钥
    if (key === SECRET_MASK) key = ((await configGet('optimize_ip_key', '')) || '').trim();
    if (!key) return { code: -1, msg: '参数不能为空' };
    try {
      const result = await getLicense(api, key);
      return { code: 0, msg: '当前积分余额：' + result };
    } catch (e: any) {
      return { code: -1, msg: e.message };
    }
  });

  // 任务列表
  app.get('/api/optimize/tasks', auth, async (req: any) => {
    const q = req.query || {};
    const kw = q.kw || '';
    const status = q.status;
    const searchType = Number(q.type || 1);
    const offset = clampOffset(q.offset);
    const limit = clampLimit(q.limit);
    const sort = q.sortName || '';
    const orderDir = String(q.sortOrder || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    let where = '';
    const params: any[] = [];
    if (kw) {
      if (searchType === 1) {
        where += " AND (A.rr LIKE ? ESCAPE '!' OR B.name LIKE ? ESCAPE '!')";
        params.push('%' + escapeLike(kw) + '%', '%' + escapeLike(kw) + '%');
      } else if (searchType === 2) {
        where += " AND A.remark LIKE ? ESCAPE '!'";
        params.push('%' + escapeLike(kw) + '%');
      }
    }
    if (!isNullOrEmpty(status)) {
      where += ' AND A.status = ?';
      params.push(Number(status));
    }

    const totalRow = await queryOne<{ c: number }>(
      `SELECT COUNT(*) AS c FROM ${table('optimizeip')} A JOIN ${table('domain')} B ON A.did = B.id JOIN ${table('account')} C ON B.aid = C.id WHERE 1=1 AND (C.visibility <> 'private' OR C.owner_uid = ?)${where}`,
      [Number(req.user.uid), ...params]
    );
    const total = totalRow?.c ?? 0;

    const allowedSort: Record<string, string> = {
      id: 'A.id', rr: 'A.rr', cdn_type: 'A.cdn_type', recordnum: 'A.recordnum', ip_type: 'A.ip_type',
      active: 'A.active', updatetime: 'A.updatetime', status: 'A.status',
    };
    const orderBy = hasOwn(allowedSort, sort) ? `${allowedSort[sort]} ${orderDir}` : 'A.id DESC';

    const list = await query(
      `SELECT A.*, B.name AS domain FROM ${table('optimizeip')} A JOIN ${table('domain')} B ON A.did = B.id JOIN ${table('account')} C ON B.aid = C.id WHERE 1=1 AND (C.visibility <> 'private' OR C.owner_uid = ?)${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [Number(req.user.uid), ...params, limit, offset]
    );
    return { code: 0, data: { total, list } };
  });

  // 任务详情
  app.get('/api/optimize/tasks/:id', auth, async (req: any) => {
    const id = Number(req.params.id);
    const task = await queryOne(`SELECT * FROM ${table('optimizeip')} WHERE id = ?`, [id]);
    if (!task) return { code: -1, msg: '任务不存在' };
    if (!(await canAccessDomainAccount(task.did, req.user))) return { code: -1, msg: '无权限查看该域名的私有账户任务' };
    return { code: 0, data: task };
  });

  // 添加任务
  app.post('/api/optimize/tasks', auth, async (req: any) => {
    const b = req.body || {};
    const task = {
      did: Number(b.did),
      rr: String(b.rr ?? '').trim(),
      type: Number(b.type),
      ip_type: String(b.ip_type ?? '').trim(),
      cdn_type: Number(b.cdn_type),
      recordnum: Number(b.recordnum),
      ttl: Number(b.ttl),
      remark: String(b.remark ?? '').trim(),
      addtime: fmtDateTime(),
      active: 1,
    };
    if (!task.did || !task.rr || !task.ip_type || !task.recordnum || !task.ttl) {
      return { code: -1, msg: '必填项不能为空' };
    }
    if (!Number.isInteger(task.ttl) || task.ttl < 1 || task.ttl > 604800) {
      return { code: -1, msg: 'TTL 必须是 1-604800 之间的整数' };
    }
    if (!(await canWriteDomainAccount(task.did, req.user))) return { code: -1, msg: '无权限操作该域名的私有账户' };
    if (task.recordnum < 1) return { code: -1, msg: '解析数量不能少于1个' };
    if (task.recordnum > 50) return { code: -1, msg: '解析数量不能超过50个' };
    const exists = await queryOne(`SELECT id FROM ${table('optimizeip')} WHERE did = ? AND rr = ?`, [task.did, task.rr]);
    if (exists) return { code: -1, msg: '当前域名的优选IP任务已存在' };

    await query(
      `INSERT INTO ${table('optimizeip')} (did, rr, type, ip_type, cdn_type, recordnum, ttl, remark, addtime, active, owner_uid) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [task.did, task.rr, task.type, task.ip_type, task.cdn_type, task.recordnum, task.ttl, task.remark, task.addtime, task.active, Number(req.user.uid)]
    );
    return { code: 0, msg: '添加成功' };
  });

  // 编辑任务
  app.put('/api/optimize/tasks/:id', auth, async (req: any) => {
    const id = Number(req.params.id);
    const current: any = await queryOne(`SELECT did FROM ${table('optimizeip')} WHERE id = ?`, [id]);
    if (!current) return { code: -1, msg: '任务不存在' };
    if (!(await canWriteDomainAccount(current.did, req.user))) return { code: -1, msg: '无权限操作该任务的域名账户' };
    const b = req.body || {};
    const task = {
      did: Number(b.did),
      rr: String(b.rr ?? '').trim(),
      type: Number(b.type),
      ip_type: String(b.ip_type ?? '').trim(),
      cdn_type: Number(b.cdn_type),
      recordnum: Number(b.recordnum),
      ttl: Number(b.ttl),
      remark: String(b.remark ?? '').trim(),
    };
    if (!task.did || !task.rr || !task.ip_type || !task.recordnum || !task.ttl) {
      return { code: -1, msg: '必填项不能为空' };
    }
    if (!Number.isInteger(task.ttl) || task.ttl < 1 || task.ttl > 604800) {
      return { code: -1, msg: 'TTL 必须是 1-604800 之间的整数' };
    }
    if (!(await canWriteDomainAccount(task.did, req.user))) return { code: -1, msg: '无权限操作该域名的私有账户' };
    if (task.recordnum < 1) return { code: -1, msg: '解析数量不能少于1个' };
    if (task.recordnum > 50) return { code: -1, msg: '解析数量不能超过50个' };
    const exists = await queryOne(`SELECT id FROM ${table('optimizeip')} WHERE did = ? AND rr = ? AND id <> ?`, [task.did, task.rr, id]);
    if (exists) return { code: -1, msg: '当前域名的优选IP任务已存在' };

    await query(
      `UPDATE ${table('optimizeip')} SET did=?, rr=?, type=?, ip_type=?, cdn_type=?, recordnum=?, ttl=?, remark=? WHERE id=?`,
      [task.did, task.rr, task.type, task.ip_type, task.cdn_type, task.recordnum, task.ttl, task.remark, id]
    );
    return { code: 0, msg: '修改成功' };
  });

  // 启停
  app.post('/api/optimize/tasks/:id/active', auth, async (req: any) => {
    const id = Number(req.params.id);
    const task: any = await queryOne(`SELECT did FROM ${table('optimizeip')} WHERE id = ?`, [id]);
    if (!task) return { code: -1, msg: '任务不存在' };
    if (!(await canWriteDomainAccount(task.did, req.user))) return { code: -1, msg: '无权限操作该域名的私有账户' };
    const active = Number((req.body || {}).active) === 1 ? 1 : 0;
    await query(`UPDATE ${table('optimizeip')} SET active = ? WHERE id = ?`, [active, id]);
    return { code: 0, msg: '设置成功' };
  });

  // 删除
  app.delete('/api/optimize/tasks/:id', auth, async (req: any) => {
    const id = Number(req.params.id);
    const task: any = await queryOne(`SELECT did FROM ${table('optimizeip')} WHERE id = ?`, [id]);
    if (!task) return { code: -1, msg: '任务不存在' };
    if (!(await canWriteDomainAccount(task.did, req.user))) return { code: -1, msg: '无权限操作该域名的私有账户' };
    await query(`DELETE FROM ${table('optimizeip')} WHERE id = ?`, [id]);
    return { code: 0, msg: '删除成功' };
  });

  // 立即执行
  app.post('/api/optimize/tasks/:id/run', auth, async (req: any) => {
    const id = Number(req.params.id);
    const task = await queryOne(`SELECT * FROM ${table('optimizeip')} WHERE id = ?`, [id]);
    if (!task) return { code: -1, msg: '任务不存在' };
    if (!(await canWriteDomainAccount(task.did, req.user))) return { code: -1, msg: '无权限操作该域名的私有账户' };
    // 与周期任务共享同一把分布式锁：多副本下手动执行也不会与调度器并发写同一份记录
    let ok = false;
    let message = '';
    const locked = await withDistributedLock('dnsmgr:optimize', async () => {
      try {
        const result = await executeOne(task);
        await query(`UPDATE ${table('optimizeip')} SET status = 1, errmsg = NULL, updatetime = ? WHERE id = ?`, [fmtDateTime(), id]);
        ok = true;
        message = '优选任务执行成功：' + result;
      } catch (e: any) {
        await query(`UPDATE ${table('optimizeip')} SET status = 2, errmsg = ?, updatetime = ? WHERE id = ?`, [e.message || String(e), fmtDateTime(), id]);
        message = '优选任务执行失败：' + e.message;
      }
    });
    if (!locked) return { code: -1, msg: '优选任务正在执行，请稍后再试' };
    return { code: ok ? 0 : -1, msg: message };
  });

  // 运行状态
  async function optimizeRunState(): Promise<number> {
    const runTime = await queryOne<{ updatetime: string }>(
      `SELECT updatetime FROM ${table('optimizeip')} WHERE active = 1 ORDER BY updatetime DESC LIMIT 1`
    );
    if (runTime && runTime.updatetime) {
      const t = new Date(runTime.updatetime.replace(/-/g, '/')).getTime();
      return Date.now() - t > 3600 * 1000 ? 0 : 1;
    }
    return 0;
  }

  app.get('/api/optimize/status', auth, async () => {
    return { code: 0, data: (await optimizeRunState()) === 1 ? 'ok' : 'error' };
  });

  // 原项目对外状态探测路径，返回纯文本 ok/error
  app.get('/optimizeip/status', async (_req: any, reply: any) => {
    return reply.type('text/plain').send((await optimizeRunState()) === 1 ? 'ok' : 'error');
  });
}
