// 凭据中心：一把钥匙一行的聚合视图。
// 与 /dns|cdn|cert/accounts 的分工：那三组接口管「凭据怎么存」，这里管「凭据该不该换、换了会牵连谁」。

import type { FastifyInstance } from 'fastify';
import { query, queryOne, table, withTransaction } from '../db.js';
import { checkLevel } from '../auth.js';
import { getVisibleAccount, type AccountTable } from '../lib/accounts/visibility.js';
import { getDekForWrite } from '../lib/vault/service.js';
import { buildCredOverview } from '../lib/credentials/overview.js';
import { buildCredAlerts, CRED_POLICY } from '../lib/credentials/alerts.js';
import { frozenOf, todayStr } from '../lib/credentials/state.js';
import { audit } from '../lib/audit/context.js';
import { probeWithRetry, type ProbeResult } from '../lib/credentials/probe.js';
import { buildSteps, missingFieldsOf, tailOf, verdictOf } from '../lib/credentials/rotate.js';
import { encryptAccountConfig, isSecretKey, mergeMaskedConfig, readAccountConfig } from '../lib/secret.js';

const MAX_SILENCE: Record<string, number> = {
  failed: 240,
  perm: 1440,
  leaked: 0,
  overdue: 1440,
};

const TABLE_OF: Record<string, AccountTable> = {
  dns: 'account',
  cdn: 'cdn_account',
  cert: 'cert_account',
};

const SOURCE_LABEL: Record<string, string> = { dns: '解析', cdn: '加速', cert: '证书' };

function splitKey(key: string): { source: string; id: number } | null {
  const m = /^(dns|cdn|cert):(\d+)$/.exec(String(key || ''));
  if (!m) return null;
  const source = m[1];
  const id = Number(m[2]);
  if (!TABLE_OF[source] || !Number.isInteger(id) || id <= 0) return null;
  return { source, id };
}

export default async function credentialRoutes(app: FastifyInstance) {
  const auth = { preHandler: (app as any).authenticate };

  /** 必须走可见性校验：私有账户只有所有者能看，共享账户只有管理员能看 */
  async function resolve(user: any, key: string) {
    const parsed = splitKey(key);
    if (!parsed) return null;
    const row = await getVisibleAccount(TABLE_OF[parsed.source], parsed.id, user);
    if (!row) return null;
    return { ...parsed, row };
  }

  app.get('/api/credentials/overview', auth, async (req: any) => {
    return { code: 0, data: await buildCredOverview(req.user) };
  });

  app.get('/api/credentials/alerts', auth, async (req: any) => {
    const ov = await buildCredOverview(req.user);
    const key = String((req.query as any)?.key || '');
    const all = buildCredAlerts(ov.keys, ov.today);
    return { code: 0, data: key ? all.filter((a) => a.target.id === key) : all };
  });

  /** 单把钥匙的历史：排期弹窗和抽屉都要看它 */
  app.get('/api/credentials/history', auth, async (req: any, reply: any) => {
    const key = String((req.query as any)?.key || '');
    const hit = await resolve(req.user, key);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    const rows = await query<any>(
      `SELECT id, cred_key, old_tail, new_tail, ok, note, by_name, addtime
         FROM ${table('cred_rotation')} WHERE cred_key = ? ORDER BY id DESC LIMIT 20`,
      [key],
    );
    return {
      code: 0,
      data: rows.map((r) => ({
        at: String(r.addtime || '').slice(0, 10),
        by: String(r.by_name || ''),
        oldTail: String(r.old_tail || ''),
        newTail: String(r.new_tail || ''),
        ok: Number(r.ok) === 1,
        note: String(r.note || ''),
      })),
    };
  });

  /**
   * 排期。约束与前端一致：一天最多 2 把、避开冻结窗口、不排今天。
   * 这里做一次服务端复核——前端校验只是提示，真正的闸门在后端。
   */
  app.post('/api/credentials/plan', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const key = String(b.key || '');
    const date = String(b.date || '').slice(0, 10);
    const win = String(b.win || b.window || 'low');
    const mode = String(b.mode || 'pair');
    const review = b.review ? 1 : 0;

    const hit = await resolve(req.user, key);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply.code(400).send({ code: -1, msg: '选一个日期' });
    if (!['low', 'noon', 'now'].includes(win)) return reply.code(400).send({ code: -1, msg: '执行窗口不合法' });
    if (!['pair', 'replace'].includes(mode)) return reply.code(400).send({ code: -1, msg: '切换方式不合法' });

    const today = todayStr();
    // 字符串比较即可：YYYY-MM-DD 字典序等价于日期序
    if (date < today) return reply.code(400).send({ code: -1, msg: '选一个未来的日期' });
    if (date === today && win !== 'now') {
      return reply.code(400).send({ code: -1, msg: '不排今天：换钥要人在旁边看着' });
    }
    const frozen = frozenOf(date);
    if (frozen && win !== 'now') return reply.code(400).send({ code: -1, msg: `${frozen}，换一天` });

    const same = await query<any>(
      `SELECT cred_key FROM ${table('cred_plan')} WHERE plan_date = ? AND cred_key <> ?`,
      [date, key],
    );
    if (same.length >= 2) {
      return reply.code(400).send({ code: -1, msg: '这天已经排了两把，超过每天 2 把就看不过来了' });
    }

    await query(
      `INSERT INTO ${table('cred_plan')} (cred_key, plan_date, run_window, switch_mode, review, by_uid, updatetime)
       VALUES (?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE plan_date = VALUES(plan_date), run_window = VALUES(run_window), switch_mode = VALUES(switch_mode),
         review = VALUES(review), by_uid = VALUES(by_uid), updatetime = NOW()`,
      [key, date, win, mode, review, Number(req.user?.uid || 0)],
    );

    audit(req, {
      targetType: 'account',
      targetName: String(hit.row?.name || key),
      summary: `排入轮换日程：${date}（${SOURCE_LABEL[hit.source] || hit.source}）`,
      detail: { key, date, win, mode, review },
    });

    return { code: 0, msg: `已排入 ${date.slice(5)} 的轮换日程` };
  });

  /**
   * 元数据：周期、负责人、权限范围、停用、豁免。
   * 这些不是凭据本身，是「我们答应怎么管这把钥匙」，所以单独一张表。
   */
  app.post('/api/credentials/meta', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const key = String(b.key || '');
    const hit = await resolve(req.user, key);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });

    // 共享账户的周期与停用属于全局策略，只有管理员能改
    if (!checkLevel(req.user, 2) && hit.row?.visibility !== 'private') {
      return reply.code(403).send({ code: -1, msg: '共享账户的轮换策略仅管理员可改' });
    }

    const cycle = b.cycleDays === undefined ? null : Math.max(0, Math.min(3650, Number(b.cycleDays) || 0));
    const owner = b.owner === undefined ? null : String(b.owner).slice(0, 64);
    const scope = b.scope === undefined ? null : String(b.scope).slice(0, 16);
    const disabled = b.disabled === undefined ? null : b.disabled ? 1 : 0;
    const exempt = b.exempt === undefined ? null : String(b.exempt).slice(0, 200);
    const note = b.note === undefined ? null : String(b.note).slice(0, 255);

    const cur: any = (await queryOne(`SELECT * FROM ${table('cred_meta')} WHERE cred_key = ?`, [key])) || {};
    const next = {
      cycle_days: cycle ?? Number(cur.cycle_days || 0),
      owner: owner ?? String(cur.owner || ''),
      scope: scope ?? String(cur.scope || 'full'),
      disabled: disabled ?? Number(cur.disabled || 0),
      exempt: exempt ?? String(cur.exempt || ''),
      note: note ?? String(cur.note || ''),
    };

    await query(
      `INSERT INTO ${table('cred_meta')} (cred_key, cycle_days, owner, scope, disabled, exempt, note, updatetime)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE cycle_days = VALUES(cycle_days), owner = VALUES(owner), scope = VALUES(scope),
         disabled = VALUES(disabled), exempt = VALUES(exempt), note = VALUES(note), updatetime = NOW()`,
      [key, next.cycle_days, next.owner, next.scope, next.disabled, next.exempt, next.note],
    );

    audit(req, {
      targetType: 'account',
      targetName: String(hit.row?.name || key),
      summary: `更新凭据策略：${key}`,
      detail: next,
    });

    return { code: 0, msg: '已保存' };
  });

  /**
   * 账户详情：账户工作台（/v2/providers 点开卡片）要的那一份。
   * 只读聚合，不触发探测——探测由手动按钮或定时任务写 cred_probe，这里只读结果。
   */
  async function detailOf(user: any, hit: any) {
    const key = `${hit.source}:${hit.id}`;
    const [probe, rot, logs] = await Promise.all([
      queryOne<any>(`SELECT * FROM ${table('cred_probe')} WHERE cred_key = ?`, [key]),
      queryOne<any>(`SELECT * FROM ${table('cred_rotation')} WHERE cred_key = ? ORDER BY id DESC LIMIT 1`, [key]),
      query<any>(
        `SELECT ok, cost_ms, checked_at FROM ${table('cred_probe_log')} WHERE cred_key = ? ORDER BY id DESC LIMIT 8`,
        [key],
      ),
    ]);
    const now = Date.now();
    const mins = (s: any) => {
      if (!s) return 0;
      const t = new Date(String(s).replace(' ', 'T')).getTime();
      return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60000)) : 0;
    };

    // 保险库锁着时解不出凭据，探测与轮换都做不了：这里如实返回 locked。
    // 注意 getDekForWrite 在「口令模式未解锁」时返回 null 而不是抛错，两种都要判。
    let vault: 'locked' | 'unlocked' | 'shared' = 'shared';
    if (hit.row?.visibility === 'private') {
      try {
        const dek = await getDekForWrite(Number(user?.uid || 0), String(user?.jti || ''));
        vault = dek ? 'unlocked' : 'locked';
      } catch {
        vault = 'locked';
      }
    }

    const rotation = rot
      ? {
          atMinAgo: mins(rot.addtime),
          rollbackRemainMin: Math.max(0, 7 * 1440 - mins(rot.addtime)),
          oldTail: String(rot.old_tail || ''),
          newTail: String(rot.new_tail || ''),
        }
      : null;

    // 历史探测：倒序取最近 8 条；没有历史（老数据或刚上线）时退回当前这一条
    const probes = logs.length
      ? logs.map((l) => ({ atMinAgo: mins(l.checked_at), ok: Number(l.ok) === 1, ms: Number(l.cost_ms || 0) }))
      : probe
        ? [{ atMinAgo: mins(probe.checked_at), ok: Number(probe.ok) === 1, ms: Number(probe.cost_ms || 0) }]
        : [];

    return {
      health: probe
        ? {
            lastProbeMinAgo: mins(probe.checked_at),
            ok: Number(probe.ok) === 1,
            fails: Number(probe.fails || 0),
            ms: Number(probe.cost_ms || 0),
            error:
              Number(probe.ok) === 1
                ? null
                : {
                    type: String(probe.error_type || 'unknown'),
                    code: String(probe.error_code || ''),
                    text: String(probe.error_text || ''),
                  },
          }
        : { lastProbeMinAgo: null, ok: false, fails: 0, ms: 0, error: null },
      probes,
      rotation,
      vault,
    };
  }

  app.get('/api/providers/account', auth, async (req: any, reply: any) => {
    const q = (req.query || {}) as any;
    const kind = String(q.kind || '');
    const id = Number(q.id || 0);
    const hit = await resolve(req.user, `${kind}:${id}`);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    return { code: 0, data: await detailOf(req.user, hit) };
  });

  /** 停用 / 恢复：只改策略，不动凭据本身 */
  for (const [action, flag] of [
    ['disable', 1],
    ['enable', 0],
  ] as const) {
    app.post(`/api/providers/account/${action}`, auth, async (req: any, reply: any) => {
      const b = req.body || {};
      const key = `${String(b.kind || '')}:${Number(b.id || 0)}`;
      const hit = await resolve(req.user, key);
      if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });
      await query(
        `INSERT INTO ${table('cred_meta')} (cred_key, disabled, updatetime) VALUES (?, ?, NOW())
         ON DUPLICATE KEY UPDATE disabled = VALUES(disabled), updatetime = NOW()`,
        [key, flag],
      );
      audit(req, {
        targetType: 'account',
        targetName: String(hit.row?.name || key),
        summary: `${flag ? '停用' : '恢复'}账户：${String(hit.row?.name || key)}`,
        detail: { key, disabled: flag },
      });
      return {
        code: 0,
        msg: flag
          ? `「${String(hit.row?.name || key)}」已停用：不再参与同步，凭据仍可恢复`
          : `「${String(hit.row?.name || key)}」已恢复启用`,
      };
    });
  }

  /** 读出可用的明文配置；解不开时把原因留给调用方，不要吞掉 */
  async function readKey(user: any, hit: any) {
    const isPrivate = hit.row?.visibility === 'private';
    let dek: Buffer | null = null;
    if (isPrivate) {
      try {
        dek = await getDekForWrite(Number(user?.uid || 0), String(user?.jti || ''));
      } catch {
        dek = null;
      }
      // 私有账户没有 DEK 就不能写回：继续往下走会在加密那一步抛 500，不如在这里说清
      if (!dek) return { isPrivate, dek: null, state: 'locked' as const, config: {} as Record<string, any> };
    }
    const { config, state } = readAccountConfig(hit.row?.config, dek);
    return { isPrivate, dek, state, config };
  }

  function probeMessage(r: ProbeResult): string {
    const e = r.error;
    if (r.ok) return `通了：${r.ms}ms${r.resources ? `，读到 ${r.resources} 个域名` : ''}`;
    if (e?.type === 'auth') return `还是签名错误（${e.code || 'AUTH_FAILED'}）：按现在的凭据重试不会变好`;
    if (e?.type === 'perm') return '权限不足：能登录但读不到资源，换钥匙也没用';
    if (e?.type === 'quota') return '厂商在限流：过几分钟再试，这不是凭据失效';
    if (e?.type === 'net') return '连不上厂商接口：先看出口网络，不代表凭据坏了';
    return `探测失败：${e?.text || '厂商没有给出原因'}`;
  }

  function sqlTime(d: Date): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  /**
   * 立即探测一次。
   * 列表页从不探测（一屏几十个账户，点开就发几十个请求、还会被厂商限流），
   * 只在人主动点「重新探测」时打这一枪。
   */
  app.post('/api/providers/account/probe', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const hit = await resolve(req.user, `${String(b.kind || '')}:${Number(b.id || 0)}`);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });

    const st = await readKey(req.user, hit);
    if (st.state === 'locked') return { code: -1, msg: '保险库已锁定：解锁后才能用这把钥匙去探测' };
    if (st.state !== 'ok') return { code: -1, msg: '这份凭据解不开（可能换过主密钥），先修好再探测' };

    const type = String(hit.row?.type || '');
    const r = await probeWithRetry(hit.source, type, st.config);

    // 不提供在线探测的类型：不落表。把「没探测」记成「正常」比不记更糟。
    if (r.error?.type === 'unsupported') {
      return { code: 0, msg: `${r.error.text}，这里不做在线探测`, data: await detailOf(req.user, hit) };
    }

    const key = `${hit.source}:${hit.id}`;
    const prev: any = await queryOne(`SELECT fails FROM ${table('cred_probe')} WHERE cred_key = ?`, [key]);
    const fails = r.ok ? 0 : Number(prev?.fails || 0) + 1;

    await query(
      `INSERT INTO ${table('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE ok = VALUES(ok), error_type = VALUES(error_type), error_code = VALUES(error_code),
         error_text = VALUES(error_text), cost_ms = VALUES(cost_ms), fails = VALUES(fails), checked_at = NOW()`,
      [key, r.ok ? 1 : 0, r.error?.type || '', r.error?.code || '', r.error?.text || '', r.ms, fails],
    );
    await query(
      `INSERT INTO ${table('cred_probe_log')} (cred_key, ok, error_type, cost_ms, checked_at) VALUES (?, ?, ?, ?, NOW())`,
      [key, r.ok ? 1 : 0, r.error?.type || '', r.ms],
    );

    return { code: r.ok ? 0 : -1, msg: probeMessage(r), data: await detailOf(req.user, hit) };
  });

  /**
   * 轮换：验证新凭据 → 切换 → 旧钥留 7 天。
   * mode=test 只验证不落库（"先试一下"是人的本能，不给这一步人就会直接切）；
   * mode=apply 会重新验证一次——test 与 apply 之间凭据可能在厂商侧被撤销。
   */
  app.post('/api/providers/account/rotate', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const hit = await resolve(req.user, `${String(b.kind || '')}:${Number(b.id || 0)}`);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });

    const mode = String(b.mode || 'test');
    if (!['test', 'apply'].includes(mode)) return reply.code(400).send({ code: -1, msg: '切换方式不合法' });
    const input = b.config && typeof b.config === 'object' && !Array.isArray(b.config) ? b.config : null;
    if (!input) return reply.code(400).send({ code: -1, msg: '新凭据不能为空' });

    const st = await readKey(req.user, hit);
    if (st.state === 'locked') return { code: -1, msg: '保险库已锁定：解锁后才能换这把钥匙' };
    if (st.state !== 'ok') return { code: -1, msg: '现有凭据解不开，先在服务商页修好再轮换' };

    const type = String(hit.row?.type || '');
    const merged = mergeMaskedConfig(input, st.config);
    // 敏感字段必须真的变了：否则「轮换」只是把旧钥重写一遍，还会把 rotated_at 推到今天，
    // 让这把其实没换过的钥匙在凭据中心消失半年。
    const changed = Object.keys(merged).some(
      (k) => isSecretKey(k) && String(st.config?.[k] ?? '') !== String(merged[k] ?? ''),
    );
    if (!changed) return reply.code(400).send({ code: -1, msg: '新凭据和现有的一样，没有可切换的内容' });

    const missing = missingFieldsOf(hit.source, type, merged);
    if (missing.length) {
      return reply.code(400).send({ code: -1, msg: `还差：${missing.map((f) => f.label).join('、')}` });
    }

    const probe = await probeWithRetry(hit.source, type, merged);
    const steps = buildSteps(probe, hit.source);
    // 验证不了就不能换：把「没验证」当成「验证通过」，等于把一次盲切包装成安全操作
    if (probe.error?.type === 'unsupported') {
      return {
        code: -1,
        msg: `${probe.error.text}，没法验证新凭据，不能在这里换；请到服务商页直接改`,
        data: { steps: [], applied: false },
      };
    }
    if (!probe.ok) return { code: -1, msg: verdictOf(probe), data: { steps, applied: false } };
    if (mode === 'test') return { code: 0, msg: '验证通过，可以切换了', data: { steps, applied: false } };

    const key = `${hit.source}:${hit.id}`;
    const isPrivate = st.isPrivate;
    const name = String(hit.row?.name || key);
    const oldTail = tailOf(st.config);
    const newTail = tailOf(merged);
    const expireAt = sqlTime(new Date(Date.now() + 7 * 24 * 3600_000));

    await withTransaction(async (q) => {
      // 旧配置重新加密后备份：口令他日更换也不会让这份回滚副本变成废纸
      const backup = encryptAccountConfig(st.config, isPrivate, st.dek);
      await q(
        `INSERT INTO ${table('cred_rollback')} (cred_key, config_enc, old_tail, new_tail, expire_at, by_uid, addtime)
         VALUES (?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE config_enc = VALUES(config_enc), old_tail = VALUES(old_tail),
           new_tail = VALUES(new_tail), expire_at = VALUES(expire_at), by_uid = VALUES(by_uid), addtime = NOW()`,
        [key, backup, oldTail, newTail, expireAt, Number(req.user?.uid || 0)],
      );
      await q(`UPDATE ${table(TABLE_OF[hit.source])} SET config = ? WHERE id = ?`, [
        encryptAccountConfig(merged, isPrivate, st.dek),
        hit.id,
      ]);
      await q(
        `INSERT INTO ${table('cred_rotation')} (cred_key, old_tail, new_tail, ok, note, by_uid, by_name, addtime)
         VALUES (?, ?, ?, 1, ?, ?, ?, NOW())`,
        [key, oldTail, newTail, '三步验证通过后切换', Number(req.user?.uid || 0), String(req.user?.username || '')],
      );
      await q(
        `INSERT INTO ${table('cred_meta')} (cred_key, rotated_at, updatetime) VALUES (?, ?, NOW())
         ON DUPLICATE KEY UPDATE rotated_at = VALUES(rotated_at), updatetime = NOW()`,
        [key, todayStr()],
      );
      // 新钥刚验过，探测状态要立刻变绿；否则凭据中心会拿旧的失败记录继续报警
      await q(
        `INSERT INTO ${table('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
         VALUES (?, 1, '', '', '', ?, 0, NOW())
         ON DUPLICATE KEY UPDATE ok = 1, error_type = '', error_code = '', error_text = '', cost_ms = VALUES(cost_ms), fails = 0, checked_at = NOW()`,
        [key, probe.ms],
      );
      await q(
        `INSERT INTO ${table('cred_probe_log')} (cred_key, ok, error_type, cost_ms, checked_at) VALUES (?, 1, '', ?, NOW())`,
        [key, probe.ms],
      );
    });

    audit(req, {
      targetType: 'account',
      targetName: name,
      summary: `轮换凭据：${name}（尾号 ${oldTail} → ${newTail}）`,
      detail: { key, oldTail, newTail, rollbackUntil: expireAt },
    });

    return {
      code: 0,
      msg: `「${name}」已换用新凭据，旧凭据保留 7 天可回滚`,
      data: {
        steps,
        applied: true,
        rotation: { atMinAgo: 0, rollbackRemainMin: 7 * 1440, oldTail, newTail },
      },
    };
  });

  /**
   * 回滚：切回 7 天内的旧凭据。
   * 切之前先探一次旧钥——回滚的目的是恢复服务，不是换成另一把坏的。
   */
  app.post('/api/providers/account/rollback', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const hit = await resolve(req.user, `${String(b.kind || '')}:${Number(b.id || 0)}`);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });

    const key = `${hit.source}:${hit.id}`;
    const rb: any = await queryOne(`SELECT * FROM ${table('cred_rollback')} WHERE cred_key = ?`, [key]);
    if (!rb) return reply.code(404).send({ code: -1, msg: '没有可回滚的轮换记录' });
    if (Number(new Date(String(rb.expire_at || '').replace(' ', 'T')).getTime()) < Date.now()) {
      await query(`DELETE FROM ${table('cred_rollback')} WHERE cred_key = ?`, [key]);
      return reply.code(410).send({ code: -1, msg: '回滚窗口已过（7 天），旧密钥副本已清除' });
    }

    const st = await readKey(req.user, hit);
    if (st.state === 'locked') return { code: -1, msg: '保险库已锁定：解锁后才能回滚' };
    const old = readAccountConfig(rb.config_enc, st.isPrivate ? st.dek : null);
    if (old.state !== 'ok') return { code: -1, msg: '旧凭据副本解不开，回滚不了；请在厂商侧把新钥权限补齐' };

    const type = String(hit.row?.type || '');
    const probe = await probeWithRetry(hit.source, type, old.config);
    if (!probe.ok && probe.error?.type !== 'unsupported') {
      return {
        code: -1,
        msg: `旧凭据现在已经不能用了：${probe.error?.type === 'auth' ? '签名不通过，可能厂商侧已删除这把钥匙' : probeMessage(probe)}`,
      };
    }

    const name = String(hit.row?.name || key);
    const current = st.config;
    await withTransaction(async (q) => {
      await q(`UPDATE ${table(TABLE_OF[hit.source])} SET config = ? WHERE id = ?`, [
        encryptAccountConfig(old.config, st.isPrivate, st.dek),
        hit.id,
      ]);
      await q(`DELETE FROM ${table('cred_rollback')} WHERE cred_key = ?`, [key]);
      await q(
        `INSERT INTO ${table('cred_rotation')} (cred_key, old_tail, new_tail, ok, note, by_uid, by_name, addtime)
         VALUES (?, ?, ?, 0, ?, ?, ?, NOW())`,
        [key, tailOf(current), String(rb.old_tail || ''), '回滚到旧凭据', Number(req.user?.uid || 0), String(req.user?.username || '')],
      );
    });

    audit(req, {
      targetType: 'account',
      targetName: name,
      summary: `回滚凭据：${name}（尾号 ${tailOf(current)} → ${rb.old_tail || ''}）`,
      detail: { key },
    });

    return { code: 0, msg: '已回滚到旧凭据，下一轮同步会重新使用旧钥匙' };
  });

  /* ---------------- 应急吊销 ---------------- */
  // 轮换是计划内的，泄露是计划外的。系统能做的是「本机隔离」：
  // 清空本地保存的密钥、停用账户、留一条处置记录；
  // 系统不能做的是「替你去厂商控制台禁用旧钥」——那一步必须由人完成并在核实页确认。

  async function impactOf(source: string, id: number): Promise<number> {
    const t = source === 'dns' ? 'domain' : source === 'cdn' ? 'cdn_domain' : 'cert_order';
    const r: any = await queryOne(`SELECT COUNT(*) AS c FROM ${table(t)} WHERE aid = ?`, [id]);
    return Number(r?.c || 0);
  }

  async function revokeVerify(user: any, hit: any, open: any | null) {
    const key = `${hit.source}:${hit.id}`;
    const meta: any = await queryOne(`SELECT disabled FROM ${table('cred_meta')} WHERE cred_key = ?`, [key]);
    const disabled = Number(meta?.disabled || 0) === 1;
    const confirmed = Number(open?.confirmed || 0) === 1;
    // 必须重新读账户行：run 在同一请求里刚清空并写回配置，手里这份 hit.row 还是旧的
    const fresh: any = await getVisibleAccount(TABLE_OF[hit.source], hit.id, user);
    const st = await readKey(user, { row: fresh || hit.row });
    let cleared = false;
    if (st.state === 'ok') {
      cleared = !Object.keys(st.config || {}).some((k) => isSecretKey(k) && String(st.config[k] ?? '') !== '');
    }
    const locked = st.state === 'locked';
    const verify = [
      {
        label: '本机凭据已清除',
        ok: cleared,
        detail: locked
          ? '保险库已锁定，无法确认本地配置'
          : st.state !== 'ok'
            ? '凭据解不开，无法确认本地配置'
            : cleared
              ? '配置里的密钥字段已清空并重新加密写回，系统内不再持有旧钥'
              : '配置里仍有密钥字段，请重新执行吊销',
      },
      {
        label: '账户已停用',
        ok: disabled,
        detail: disabled ? '状态为停用：同步、调度与部署都不会再引用它' : '账户仍处于启用状态',
      },
      {
        label: '厂商侧密钥已禁用',
        ok: confirmed,
        detail: confirmed
          ? '已确认在厂商控制台禁用旧钥'
          : '系统不会替你调用厂商控制台：请到控制台禁用旧钥后确认',
      },
    ];
    return { verify, cleared, disabled, confirmed, locked };
  }

  app.get('/api/credentials/revoke', auth, async (req: any) => {
    const rows = await query<any>(
      `SELECT * FROM ${table('cred_revoke')} WHERE state = 'closed' ORDER BY id DESC LIMIT 50`,
    );
    const history: any[] = [];
    for (const r of rows) {
      // 共享账户的处置记录只给管理员看，普通用户只看自己的私有账户
      if (!checkLevel(req.user, 2) && !(await resolve(req.user, String(r.cred_key || '')))) continue;
      history.push({
        at: String(r.addtime || '').slice(0, 16),
        keyName: String(r.key_name || ''),
        method: String(r.method || 'audit'),
        latencySec: Number(r.latency_sec || 0),
        impact: Number(r.impact || 0),
        ok: Number(r.ok) === 1,
        note: String(r.note || ''),
      });
    }
    return { code: 0, data: { history } };
  });

  app.post('/api/credentials/revoke/run', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const key = String(b.key || '');
    const method = ['repo', 'log', 'thirdparty', 'anomaly', 'audit'].includes(String(b.method))
      ? String(b.method)
      : 'audit';
    const hit = await resolve(req.user, key);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    const st = await readKey(req.user, hit);
    if (st.state === 'locked') return reply.code(423).send({ code: -1, msg: '保险库已锁定：解锁后才能清除这把钥匙' });
    if (st.state !== 'ok') return reply.code(400).send({ code: -1, msg: '这份凭据解不开（可能换过主密钥），无法在本机吊销' });
    const secrets = Object.keys(st.config || {}).filter(
      (k) => isSecretKey(k) && String(st.config[k] ?? '') !== '',
    );
    if (!secrets.length) {
      return reply.code(400).send({ code: -1, msg: '这把钥匙没有保存在本机的密钥，无法在本机吊销；请到厂商控制台处理' });
    }

    const next = { ...st.config };
    for (const k of secrets) next[k] = '';
    const name = String(hit.row?.name || key);
    const impact = await impactOf(hit.source, hit.id);
    const now = sqlTime(new Date());
    await withTransaction(async (q) => {
      await q(`UPDATE ${table(TABLE_OF[hit.source])} SET config = ? WHERE id = ?`, [
        encryptAccountConfig(next, st.isPrivate, st.dek),
        hit.id,
      ]);
      await q(
        `INSERT INTO ${table('cred_meta')} (cred_key, disabled, updatetime) VALUES (?, 1, ?)
         ON DUPLICATE KEY UPDATE disabled = 1, updatetime = VALUES(updatetime)`,
        [key, now],
      );
      // 同一把钥匙重复发起时，旧的进行中记录作废，避免核实/归档串到上一次
      await q(
        `UPDATE ${table('cred_revoke')} SET state = 'closed', ok = 0, note = ?, closetime = ? WHERE cred_key = ? AND state = 'open'`,
        ['被新的应急吊销取代', now, key],
      );
      await q(
        `INSERT INTO ${table('cred_revoke')} (cred_key, key_name, method, state, impact, ok, confirmed, note, by_uid, by_name, addtime)
         VALUES (?, ?, ?, 'open', ?, 0, 0, '', ?, ?, ?)`,
        [key, name, method, impact, Number(req.user?.uid || 0), String(req.user?.username || ''), now],
      );
    });

    audit(req, {
      targetType: 'account',
      targetName: name,
      summary: `应急吊销凭据：${name}（本机密钥已清除，账户已停用）`,
      detail: { key, method, cleared: secrets.length, impact },
    });

    const open: any = await queryOne(
      `SELECT * FROM ${table('cred_revoke')} WHERE cred_key = ? AND state = 'open' ORDER BY id DESC LIMIT 1`,
      [key],
    );
    const data = await revokeVerify(req.user, hit, open);
    return {
      code: 0,
      msg: '旧凭据已从本机清除并停用账户；请到厂商控制台禁用旧钥',
      data: { verify: data.verify, confirmed: data.confirmed },
    };
  });

  app.post('/api/credentials/revoke/check', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const key = String(b.key || '');
    const hit = await resolve(req.user, key);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    const open: any = await queryOne(
      `SELECT * FROM ${table('cred_revoke')} WHERE cred_key = ? AND state = 'open' ORDER BY id DESC LIMIT 1`,
      [key],
    );
    if (!open) return reply.code(400).send({ code: -1, msg: '没有进行中的吊销记录，请重新发起' });
    if (b.confirm === true && Number(open.confirmed) !== 1) {
      await query(`UPDATE ${table('cred_revoke')} SET confirmed = 1, note = ? WHERE id = ?`, [
        '已确认厂商侧禁用',
        open.id,
      ]);
      open.confirmed = 1;
      audit(req, {
        targetType: 'account',
        targetName: String(hit.row?.name || key),
        summary: `确认厂商侧已禁用旧钥：${String(hit.row?.name || key)}`,
        detail: { key },
      });
    }
    const data = await revokeVerify(req.user, hit, open);
    return {
      code: 0,
      msg: data.verify.every((v) => v.ok) ? '核实通过，可以归档' : '还有未确认的项',
      data: { verify: data.verify, confirmed: data.confirmed },
    };
  });

  app.post('/api/credentials/revoke/close', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const key = String(b.key || '');
    const hit = await resolve(req.user, key);
    if (!hit) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    const open: any = await queryOne(
      `SELECT * FROM ${table('cred_revoke')} WHERE cred_key = ? AND state = 'open' ORDER BY id DESC LIMIT 1`,
      [key],
    );
    if (!open) return reply.code(400).send({ code: -1, msg: '没有进行中的吊销记录，请重新发起' });
    const method = ['repo', 'log', 'thirdparty', 'anomaly', 'audit'].includes(String(b.method))
      ? String(b.method)
      : String(open.method || 'audit');
    const seconds = Math.max(0, Math.min(7 * 86400, Math.round(Number(b.seconds) || 0)));
    const after = b.after && typeof b.after === 'object' && !Array.isArray(b.after) ? b.after : {};
    const confirmed = Number(open.confirmed) === 1;
    // 归档前再核一次本机状态：不能把「清完又填回去了」写成一次成功的处置
    const state = await revokeVerify(req.user, hit, open);
    const cleared = state.cleared && state.disabled;
    const ok = confirmed && cleared;
    const note = !cleared
      ? '本机凭据未清除或账户未停用'
      : confirmed
        ? '本机凭据已清除，厂商侧已确认禁用'
        : '本机凭据已清除，厂商侧吊销未确认';
    const now = sqlTime(new Date());
    await query(
      `UPDATE ${table('cred_revoke')} SET state = 'closed', method = ?, latency_sec = ?, ok = ?, confirmed = ?,
         note = ?, verify_json = ?, after_json = ?, closetime = ? WHERE id = ?`,
      [
        method,
        seconds,
        ok ? 1 : 0,
        confirmed ? 1 : 0,
        note,
        JSON.stringify(state.verify),
        JSON.stringify(after),
        now,
        open.id,
      ],
    );
    const name = String(hit.row?.name || key);
    audit(req, {
      targetType: 'account',
      targetName: name,
      summary: `归档应急吊销：${name}（耗时 ${seconds} 秒，${ok ? '已闭环' : '有遗留'}）`,
      detail: { key, method, ok, after },
    });
    return {
      code: 0,
      msg: ok ? '已归档，观察窗口 24 小时' : '已归档，但厂商侧吊销尚未确认',
      data: { ok },
    };
  });

  /** 给前端用的口径表：静默上限由后端说了算，前端不该自己写死 */
  app.get('/api/credentials/policy', auth, async () => {
    return {
      code: 0,
      data: Object.entries(CRED_POLICY).map(([kind, p]) => ({
        kind,
        label: p.label,
        sev: p.sev,
        maxSilence: MAX_SILENCE[kind] ?? p.maxSilence,
        action: p.action,
      })),
    };
  });
}
