// 部署账户：管理「证书自动部署」用的凭据（cert_account where deploy=1）。
// 与 /api/cert/accounts?deploy=1 的分工：那边是证书模块的通用增删改查，
// 这里补的是「这套凭据现在还能用吗、什么时候到期、被哪些任务引用、停用后谁会被拦下」。
//
// 凭据本身仍由 provider.check() 真实验证：保存/轮换/测试都走部署商接口，
// 页面上不会再出现「四步验证全部通过」这种没有发生过的结论。

import type { FastifyInstance } from 'fastify';
import { query, queryOne, table, withTransaction } from '../db.js';
import { checkLevel } from '../auth.js';
import { getVisibleAccount, listVisibleAccounts } from '../lib/accounts/visibility.js';
import { getDekForWrite } from '../lib/vault/service.js';
import { deployConfig, getDeployProvider } from '../lib/deploy/factory.js';
import { assertDeployConfigAllowed } from '../lib/netGuard.js';
import {
  encryptAccountConfig,
  isSecretKey,
  maskConfig,
  mergeMaskedConfig,
  readAccountConfig,
} from '../lib/secret.js';
import { audit } from '../lib/audit/context.js';

const TYPES = ['btpanel', 'qzyun', 's3storage', 'ssh'];
const PRIMARY_SECRET: Record<string, string> = {
  btpanel: 'key',
  qzyun: 'password',
  s3storage: 'SecretAccessKey',
  ssh: 'privatekey',
};

function sqlTime(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function todayStr(d = new Date()): string {
  return sqlTime(d).slice(0, 10);
}

function showOk(show: any, cfg: Record<string, any>): boolean {
  if (!show) return true;
  const m = /^\s*(\w+)\s*==\s*['"]?([^'"]+)['"]?\s*$/.exec(String(show));
  if (!m) return true;
  return String(cfg[m[1]] ?? '') === m[2];
}

/** 只保留部署商元数据里声明过的字段，避免把前端多传的东西原样落库 */
function cleanConfig(type: string, cfg: Record<string, any>): Record<string, string> {
  const inputs = deployConfig[type]?.inputs || {};
  const out: Record<string, string> = {};
  for (const k of Object.keys(inputs)) {
    if (cfg[k] !== undefined && cfg[k] !== null) out[k] = String(cfg[k]);
  }
  return out;
}

function requiredInputs(type: string, cfg: Record<string, any>): { key: string; name: string }[] {
  const inputs = deployConfig[type]?.inputs || {};
  const out: { key: string; name: string }[] = [];
  for (const [k, v] of Object.entries<any>(inputs)) {
    if (!showOk(v?.show, cfg)) continue;
    if (v?.required) out.push({ key: k, name: String(v?.name || k) });
  }
  return out;
}

function missingFields(type: string, cfg: Record<string, any>): string[] {
  return requiredInputs(type, cfg)
    .filter((f) => !String(cfg[f.key] ?? '').trim())
    .map((f) => f.name);
}

function tailOf(type: string, cfg: Record<string, any>): string {
  const primary = PRIMARY_SECRET[type];
  let v = primary ? String(cfg?.[primary] ?? '') : '';
  if (!v) {
    const first = Object.keys(deployConfig[type]?.inputs || {}).find(
      (k) => isSecretKey(k) && String(cfg?.[k] ?? '') !== '',
    );
    v = first ? String(cfg[first]) : '';
  }
  const s = v.replace(/\s+/g, '');
  const tail = s.length >= 4 ? s.slice(-4) : '';
  // PEM 私钥结尾固定是 -----，截出来没有辨识度；没有字母数字就当作「已配置」
  return /[A-Za-z0-9]/.test(tail) ? tail : '';
}

function taskState(t: any): string {
  if (!Number(t.active)) return '已暂停';
  const st = Number(t.status);
  if (st === 1) return '已部署';
  if (st < 0) return '部署失败';
  return '待部署';
}

async function readKey(user: any, row: any): Promise<{ state: string; config: Record<string, any>; dek: any; isPrivate: boolean }> {
  const isPrivate = row?.visibility === 'private';
  let dek: Buffer | null = null;
  if (isPrivate) {
    try {
      dek = await getDekForWrite(Number(user?.uid || 0), String(user?.jti || ''));
    } catch {
      dek = null;
    }
    if (!dek) return { state: 'locked', config: {}, dek: null, isPrivate };
  }
  const { config, state } = readAccountConfig(row?.config, dek);
  return { state, config, dek, isPrivate };
}

async function runCheck(type: string, cfg: Record<string, any>) {
  const t0 = Date.now();
  const steps: { name: string; ok: boolean; ms: number; note?: string }[] = [
    { name: '配置检查', ok: true, ms: 0, note: '必填字段齐全，目标地址不是云元数据地址' },
  ];
  try {
    const provider = getDeployProvider(type, cfg);
    if (!provider) throw new Error('该部署类型暂不支持验证');
    const c0 = Date.now();
    await provider.check();
    const ms = Date.now() - c0;
    steps.push({ name: '连接验证', ok: true, ms, note: '通过部署商接口验证连接与凭据' });
    return { ok: true, steps, ms: Date.now() - t0, err: '' };
  } catch (e: any) {
    const err = String(e?.message || e || '验证失败').slice(0, 200);
    steps.push({ name: '连接验证', ok: false, ms: Date.now() - t0, note: err });
    return { ok: false, steps, ms: Date.now() - t0, err };
  }
}

async function logOf(accId: number, title: string, detail: string, tone: string, by: string) {
  await query(
    `INSERT INTO ${table('deploy_account_log')} (acc_id, title, detail, tone, by_name, addtime) VALUES (?, ?, ?, ?, ?, ?)`,
    [accId, title.slice(0, 128), detail.slice(0, 255), tone, by.slice(0, 64), sqlTime()],
  );
}

async function historyOf(accId: number, note: string, tail: string, by: string) {
  await query(
    `INSERT INTO ${table('deploy_account_history')} (acc_id, note, tail, by_name, addtime) VALUES (?, ?, ?, ?, ?)`,
    [accId, note.slice(0, 255), tail, by.slice(0, 64), sqlTime()],
  );
}

async function upsertMeta(accId: number, patch: Record<string, any>, exec: any = query) {
  const cur: any = (await queryOne(`SELECT * FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [accId])) || {};
  const next = {
    status: patch.status !== undefined ? patch.status : cur.status !== undefined ? Number(cur.status) : 1,
    expire_at: patch.expire_at !== undefined ? patch.expire_at : String(cur.expire_at || ''),
    verified_at: patch.verified_at !== undefined ? patch.verified_at : cur.verified_at || null,
    verify_ok: patch.verify_ok !== undefined ? patch.verify_ok : Number(cur.verify_ok || 0),
    rotate_at: patch.rotate_at !== undefined ? patch.rotate_at : cur.rotate_at || null,
    steps_json: patch.steps_json !== undefined ? patch.steps_json : cur.steps_json || '',
    owner: patch.owner !== undefined ? patch.owner : String(cur.owner || ''),
  };
  await exec(
    `INSERT INTO ${table('deploy_account_meta')} (acc_id, status, expire_at, verified_at, verify_ok, rotate_at, steps_json, owner, updatetime)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE status = VALUES(status), expire_at = VALUES(expire_at), verified_at = VALUES(verified_at),
       verify_ok = VALUES(verify_ok), rotate_at = VALUES(rotate_at), steps_json = VALUES(steps_json),
       owner = VALUES(owner), updatetime = VALUES(updatetime)`,
    [
      accId,
      next.status ? 1 : 0,
      next.expire_at,
      next.verified_at,
      next.verify_ok ? 1 : 0,
      next.rotate_at,
      next.steps_json,
      next.owner,
      sqlTime(),
    ],
  );
}

export default async function deployAccountRoutes(app: FastifyInstance) {
  const auth = { preHandler: (app as any).authenticate };

  async function visibleDeployAccount(id: number, user: any) {
    if (!Number.isInteger(id) || id <= 0) return null;
    const row: any = await getVisibleAccount('cert_account', id, user);
    if (!row || Number(row.deploy) !== 1) return null;
    return row;
  }

  app.get('/api/deploy-accounts/overview', auth, async (req: any) => {
    const rows = (await listVisibleAccounts('cert_account', req.user, ['*'])).filter(
      (r: any) => Number(r.deploy) === 1,
    ) as any[];
    const ids = rows.map((r) => Number(r.id));
    const [metaRows, histRows, logRows, taskRows, domainRows] = await Promise.all([
      query<any>(`SELECT * FROM ${table('deploy_account_meta')}`),
      ids.length
        ? query<any>(
            `SELECT * FROM ${table('deploy_account_history')} WHERE acc_id IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC`,
            ids,
          )
        : Promise.resolve([] as any[]),
      query<any>(`SELECT * FROM ${table('deploy_account_log')} ORDER BY id DESC LIMIT 50`),
      ids.length
        ? query<any>(
            `SELECT * FROM ${table('cert_deploy')} WHERE aid IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC`,
            ids,
          )
        : Promise.resolve([] as any[]),
      query<any>(`SELECT oid, MIN(domain) AS domain FROM ${table('cert_domain')} GROUP BY oid`),
    ]);

    const metaBy = new Map<number, any>();
    for (const m of metaRows) metaBy.set(Number(m.acc_id), m);
    const histBy = new Map<number, any[]>();
    for (const h of histRows) {
      const k = Number(h.acc_id);
      if (!histBy.has(k)) histBy.set(k, []);
      histBy.get(k)!.push(h);
    }
    const domainByOid = new Map<number, string>();
    for (const d of domainRows) domainByOid.set(Number(d.oid), String(d.domain || ''));

    let dek: any = null;
    try {
      dek = await getDekForWrite(Number(req.user?.uid || 0), String(req.user?.jti || ''));
    } catch {
      dek = null;
    }

    const userNames = new Map<number, string>();
    const ownerUids = [...new Set(rows.map((r) => Number(r.owner_uid || 0)).filter(Boolean))];
    if (ownerUids.length) {
      const us = await query<any>(
        `SELECT id, username FROM ${table('user')} WHERE id IN (${ownerUids.map(() => '?').join(',')})`,
        ownerUids,
      );
      for (const u of us) userNames.set(Number(u.id), String(u.username || ''));
    }

    const accounts = rows.map((r) => {
      const id = Number(r.id);
      const meta = metaBy.get(id) || {};
      const isPrivate = r.visibility === 'private';
      const { config, state } = readAccountConfig(r.config, isPrivate ? dek : null);
      const safeConfig = state === 'ok' ? config : {};
      const steps = (() => {
        if (!meta.steps_json) return [];
        try {
          const v = JSON.parse(String(meta.steps_json));
          return Array.isArray(v) ? v : [];
        } catch {
          return [];
        }
      })();
      const type = String(r.type || '');
      const owner =
        String(meta.owner || '') ||
        (Number(r.owner_uid) ? userNames.get(Number(r.owner_uid)) || '' : '管理员');
      return {
        id,
        type,
        typename: deployConfig[type]?.name || type,
        name: String(r.name || ''),
        remark: String(r.remark || ''),
        owner,
        createdAt: String(r.addtime || '').slice(0, 10),
        status: meta.status !== undefined ? Number(meta.status) : 1,
        config: maskConfig(safeConfig),
        configState: state,
        tail: tailOf(type, safeConfig),
        expireAt: String(meta.expire_at || ''),
        verifiedAt: meta.verified_at ? sqlTime(new Date(String(meta.verified_at).replace(' ', 'T'))) : null,
        verifyOk: Number(meta.verify_ok || 0) === 1,
        rotateAt: meta.rotate_at ? sqlTime(new Date(String(meta.rotate_at).replace(' ', 'T'))) : null,
        tasks: taskRows
          .filter((t: any) => Number(t.aid) === id)
          .map((t: any) => ({
            id: Number(t.id),
            name:
              String(t.remark || '') ||
              `${deployConfig[type]?.name || type} · 订单 #${Number(t.oid)}${domainByOid.get(Number(t.oid)) ? ' ' + domainByOid.get(Number(t.oid)) : ''}`,
            state: taskState(t),
            nodes: 1,
          })),
        history: (histBy.get(id) || []).map((h: any) => ({
          at: String(h.addtime || '').slice(0, 16),
          by: String(h.by_name || ''),
          note: String(h.note || ''),
          tail: String(h.tail || ''),
        })),
        steps,
      };
    });

    const logs = logRows
      .filter((l) => ids.includes(Number(l.acc_id)))
      .map((l) => ({
        at: String(l.addtime || '').slice(0, 16),
        accId: Number(l.acc_id),
        title: String(l.title || ''),
        detail: String(l.detail || ''),
        tone: String(l.tone || 'neutral'),
      }));

    const oids = new Set(taskRows.map((t: any) => Number(t.oid)));
    return {
      code: 0,
      data: {
        accounts,
        logs,
        certsCovered: oids.size,
        coverage: { tasks: taskRows.length },
        types: TYPES.filter((t) => !!deployConfig[t]),
      },
    };
  });

  app.post('/api/deploy-accounts/save', auth, async (req: any, reply: any) => {
    const b = req.body || {};
    const id = Number(b.id || 0);
    const type = String(b.type || '');
    const name = String(b.name || '').trim();
    const remark = String(b.remark || '').trim().slice(0, 100);
    const expireAt = String(b.expireAt || '').trim().slice(0, 10);
    if (!deployConfig[type]) return reply.code(400).send({ code: -1, msg: '不支持的部署账户类型' });
    if (!name) return reply.code(400).send({ code: -1, msg: '请填写账户名称' });
    if (name.length > 100) return reply.code(400).send({ code: -1, msg: '账户名称过长' });
    if (expireAt && !/^\d{4}-\d{2}-\d{2}$/.test(expireAt)) {
      return reply.code(400).send({ code: -1, msg: '到期日格式应为 YYYY-MM-DD' });
    }
    const rawInput = b.config && typeof b.config === 'object' && !Array.isArray(b.config) ? b.config : null;
    if (!rawInput) return reply.code(400).send({ code: -1, msg: '配置不能为空' });
    if (type === 'ssh' && !rawInput.auth) rawInput.auth = '0';

    const username = String(req.user?.username || '');
    const now = sqlTime();

    if (!id) {
      const isPrivate = !checkLevel(req.user, 2);
      let dek: Buffer | null = null;
      if (isPrivate) {
        dek = await getDekForWrite(Number(req.user.uid), String(req.user.jti || ''));
        if (!dek) return reply.code(423).send({ code: -1, msg: '保险库已锁定，请先解锁' });
      }
      const cfg = cleanConfig(type, rawInput);
      const missing = missingFields(type, cfg);
      if (missing.length) return reply.code(400).send({ code: -1, msg: `还差：${missing.join('、')}` });
      try {
        await assertDeployConfigAllowed(cfg);
      } catch (e: any) {
        return reply.code(400).send({ code: -1, msg: '部署目标地址不允许：' + String(e?.message || e) });
      }

      const check = await runCheck(type, cfg);
      const ins: any = await query(
        `INSERT INTO ${table('cert_account')} (type, name, config, remark, deploy, owner_uid, visibility, addtime)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
        [
          type,
          name,
          encryptAccountConfig(cfg, isPrivate, dek),
          remark,
          isPrivate ? req.user.uid : 0,
          isPrivate ? 'private' : 'shared',
          now,
        ],
      );
      const newId = Number(ins?.insertId || 0);
      await upsertMeta(newId, {
        status: 1,
        expire_at: expireAt,
        // 保存时已经真实验证过：失败也要记下这次尝试，否则页面会一直显示「未验证」而不是「验证失败」
        verified_at: now,
        verify_ok: check.ok ? 1 : 0,
        steps_json: JSON.stringify(check.steps),
        owner: username,
      });
      await historyOf(newId, '创建账户', tailOf(type, cfg), username);
      await logOf(
        newId,
        name,
        check.ok ? '创建并验证通过' : `创建账户，首次验证失败：${check.err}`,
        check.ok ? 'ok' : 'danger',
        username,
      );
      audit(req, {
        targetType: 'deploy_account',
        targetId: newId,
        targetName: name,
        summary: `新建部署账户「${name}」（${deployConfig[type]?.name || type}）`,
        detail: { type, verifyOk: check.ok },
        scrubBody: isPrivate,
      });
      return {
        code: 0,
        msg: check.ok ? '已创建并验证通过' : `已创建，但首次验证未通过：${check.err}`,
        data: { id: newId, ok: check.ok, verified: check.ok, steps: check.steps, verifiedAt: now },
      };
    }

    const row: any = await visibleDeployAccount(id, req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '部署账户不存在' });
    if (String(row.type) !== type) {
      return reply.code(400).send({ code: -1, msg: '不能修改账户类型；换类型请新建一个账户' });
    }
    const base = await readKey(req.user, row);
    if (base.state === 'locked') return reply.code(423).send({ code: -1, msg: '保险库已锁定，请先解锁' });
    if (base.state !== 'ok') return reply.code(400).send({ code: -1, msg: '现有凭据解不开（可能换过主密钥）' });

    const mergedInput = mergeMaskedConfig(cleanConfig(type, rawInput), base.config);
    const cfg = cleanConfig(type, mergedInput);
    const missing = missingFields(type, cfg);
    if (missing.length) return reply.code(400).send({ code: -1, msg: `还差：${missing.join('、')}` });
    try {
      await assertDeployConfigAllowed(cfg);
    } catch (e: any) {
      return reply.code(400).send({ code: -1, msg: '部署目标地址不允许：' + String(e?.message || e) });
    }

    const secretChanged = Object.keys(cfg).some(
      (k) => isSecretKey(k) && String(cfg[k] ?? '') !== String(base.config[k] ?? ''),
    );
    const configChanged = JSON.stringify(cfg) !== JSON.stringify(cleanConfig(type, base.config));
    const basicChanged = name !== String(row.name || '') || remark !== String(row.remark || '');
    const curMeta: any = (await queryOne(`SELECT * FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [id])) || {};
    const expireChanged = expireAt !== String(curMeta.expire_at || '');

    let check = { ok: Number(curMeta.verify_ok || 0) === 1, steps: [] as any[], err: '', ms: 0 };
    if (configChanged || !curMeta.verified_at) {
      check = await runCheck(type, cfg);
    }

    await query(`UPDATE ${table('cert_account')} SET name = ?, config = ?, remark = ? WHERE id = ?`, [
      name,
      encryptAccountConfig(cfg, base.isPrivate, base.dek),
      remark,
      id,
    ]);
    await upsertMeta(id, {
      expire_at: expireAt,
      verified_at: check.ok ? sqlTime() : configChanged ? null : curMeta.verified_at || null,
      verify_ok: check.ok ? 1 : 0,
      steps_json: check.steps.length ? JSON.stringify(check.steps) : curMeta.steps_json || '',
    });
    if (secretChanged || basicChanged || expireChanged) {
      const note = secretChanged
        ? '修改账户配置（含密钥）'
        : basicChanged || expireChanged
          ? '修改基本信息'
          : '修改账户配置';
      await historyOf(id, note, tailOf(type, cfg), username);
    }
    await logOf(
      id,
      name,
      configChanged
        ? check.ok
          ? '配置变更后重新验证通过'
          : `配置变更后验证失败：${check.err}`
        : '修改账户信息',
      configChanged ? (check.ok ? 'ok' : 'danger') : 'info',
      username,
    );
    audit(req, {
      targetType: 'deploy_account',
      targetId: id,
      targetName: name,
      summary: `修改部署账户「${name}」`,
      detail: { type, configChanged, secretChanged, verifyOk: check.ok },
      scrubBody: base.isPrivate,
    });
    const msg = configChanged
      ? check.ok
        ? '已保存并重新验证通过'
        : `已保存，但连接验证未通过：${check.err}`
      : '已保存';
    return {
      code: 0,
      msg,
      data: { id, ok: check.ok, verified: check.ok, steps: check.steps },
    };
  });

  app.post('/api/deploy-accounts/:id/test', auth, async (req: any, reply: any) => {
    const id = Number((req.params as any)?.id || 0);
    const row = await visibleDeployAccount(id, req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '部署账户不存在' });
    const meta: any = await queryOne(`SELECT status FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [id]);
    if (meta && Number(meta.status) === 0) return reply.code(400).send({ code: -1, msg: '账户已停用，先启用再验证' });
    const st = await readKey(req.user, row);
    if (st.state === 'locked') return reply.code(423).send({ code: -1, msg: '保险库已锁定，请先解锁' });
    if (st.state !== 'ok') return reply.code(400).send({ code: -1, msg: '这份凭据解不开（可能换过主密钥）' });
    const cfg = cleanConfig(String(row.type), st.config);
    const missing = missingFields(String(row.type), cfg);
    if (missing.length) {
      const steps = [
        { name: '配置检查', ok: false, ms: 0, note: `还差：${missing.join('、')}` },
        { name: '连接验证', ok: false, ms: 0, note: '未执行' },
      ];
      const now = sqlTime();
      await upsertMeta(id, { verified_at: now, verify_ok: 0, steps_json: JSON.stringify(steps) });
      await logOf(id, String(row.name || ''), `验证失败 · 还差：${missing.join('、')}`, 'danger', String(req.user?.username || ''));
      return {
        code: 0,
        msg: `验证失败：还差 ${missing.join('、')}`,
        data: { ok: false, steps, verifiedAt: now },
      };
    }
    try {
      await assertDeployConfigAllowed(cfg);
    } catch (e: any) {
      return reply.code(400).send({ code: -1, msg: '部署目标地址不允许：' + String(e?.message || e) });
    }
    const check = await runCheck(String(row.type), cfg);
    const now = sqlTime();
    await upsertMeta(id, { verified_at: now, verify_ok: check.ok ? 1 : 0, steps_json: JSON.stringify(check.steps) });
    await logOf(
      id,
      String(row.name || ''),
      check.ok ? `验证通过 · 2 步全部通过` : `验证失败 · ${check.err}`,
      check.ok ? 'ok' : 'danger',
      String(req.user?.username || ''),
    );
    audit(req, {
      targetType: 'deploy_account',
      targetId: id,
      targetName: String(row.name || ''),
      summary: `验证部署账户「${String(row.name || '')}」：${check.ok ? '通过' : '失败'}`,
      detail: { ok: check.ok, error: check.err },
    });
    return {
      code: 0,
      msg: check.ok ? '连接正常，验证通过' : `验证失败：${check.err}`,
      data: { ok: check.ok, steps: check.steps, verifiedAt: now },
    };
  });

  app.post('/api/deploy-accounts/:id/test-new', auth, async (req: any, reply: any) => {
    const id = Number((req.params as any)?.id || 0);
    const row = await visibleDeployAccount(id, req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '部署账户不存在' });
    const base = await readKey(req.user, row);
    if (base.state === 'locked') return reply.code(423).send({ code: -1, msg: '保险库已锁定，请先解锁' });
    if (base.state !== 'ok') return reply.code(400).send({ code: -1, msg: '现有凭据解不开（可能换过主密钥）' });
    const b = req.body || {};
    const input = b.config && typeof b.config === 'object' && !Array.isArray(b.config) ? b.config : {};
    const type = String(row.type);
    if (type === 'ssh' && !input.auth) input.auth = base.config.auth || '0';
    const merged = cleanConfig(type, mergeMaskedConfig(cleanConfig(type, input), base.config));
    const missing = missingFields(type, merged);
    if (missing.length) {
      return {
        code: 0,
        msg: `还差：${missing.join('、')}`,
        data: { ok: false, steps: [{ name: '配置检查', ok: false, ms: 0, note: `还差：${missing.join('、')}` }] },
      };
    }
    try {
      await assertDeployConfigAllowed(merged);
    } catch (e: any) {
      return reply.code(400).send({ code: -1, msg: '部署目标地址不允许：' + String(e?.message || e) });
    }
    const exp = String(b.expireAt || '').slice(0, 10);
    const check = await runCheck(type, merged);
    const steps = check.steps.slice();
    let ok = check.ok;
    let msg = check.ok ? '新凭据可用' : `新凭据验证未通过：${check.err}`;
    if (ok && exp && /^\d{4}-\d{2}-\d{2}$/.test(exp) && exp < todayStr()) {
      ok = false;
      steps.push({ name: '凭据有效期', ok: false, ms: 0, note: `新凭据的到期日（${exp}）已经过了` });
      msg = `新凭据的到期日（${exp}）已经过了`;
    }
    return { code: 0, msg, data: { ok, steps } };
  });

  app.post('/api/deploy-accounts/:id/rotate', auth, async (req: any, reply: any) => {
    const id = Number((req.params as any)?.id || 0);
    const row = await visibleDeployAccount(id, req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '部署账户不存在' });
    const base = await readKey(req.user, row);
    if (base.state === 'locked') return reply.code(423).send({ code: -1, msg: '保险库已锁定，请先解锁' });
    if (base.state !== 'ok') return reply.code(400).send({ code: -1, msg: '现有凭据解不开（可能换过主密钥）' });
    const b = req.body || {};
    const input = b.config && typeof b.config === 'object' && !Array.isArray(b.config) ? b.config : {};
    const type = String(row.type);
    if (type === 'ssh' && !input.auth) input.auth = base.config.auth || '0';
    const merged = cleanConfig(type, mergeMaskedConfig(cleanConfig(type, input), base.config));
    const missing = missingFields(type, merged);
    if (missing.length) return reply.code(400).send({ code: -1, msg: `还差：${missing.join('、')}` });
    const changed = Object.keys(merged).some(
      (k) => isSecretKey(k) && String(merged[k] ?? '') !== String(base.config[k] ?? ''),
    );
    if (!changed) return reply.code(400).send({ code: -1, msg: '新凭据和现有的一样，没有可切换的内容' });
    try {
      await assertDeployConfigAllowed(merged);
    } catch (e: any) {
      return reply.code(400).send({ code: -1, msg: '部署目标地址不允许：' + String(e?.message || e) });
    }
    const exp = String(b.expireAt || '').slice(0, 10);
    if (exp && /^\d{4}-\d{2}-\d{2}$/.test(exp) && exp < todayStr()) {
      return reply.code(400).send({ code: -1, msg: `新凭据的到期日（${exp}）已经过了` });
    }
    const check = await runCheck(type, merged);
    if (!check.ok) {
      return reply.code(400).send({ code: -1, msg: `新凭据验证未通过：${check.err}`, data: { ok: false, steps: check.steps } });
    }
    const username = String(req.user?.username || '');
    const oldTail = tailOf(type, base.config);
    const newTail = tailOf(type, merged);
    const now = sqlTime();
    let retried = 0;
    await withTransaction(async (q) => {
      await q(`UPDATE ${table('cert_account')} SET config = ? WHERE id = ?`, [
        encryptAccountConfig(merged, base.isPrivate, base.dek),
        id,
      ]);
      await upsertMeta(
        id,
        {
          expire_at: exp || undefined,
          verified_at: now,
          verify_ok: 1,
          rotate_at: now,
          steps_json: JSON.stringify(check.steps),
        },
        q,
      );
      await q(
        `INSERT INTO ${table('deploy_account_history')} (acc_id, note, tail, by_name, addtime) VALUES (?, ?, ?, ?, ?)`,
        [id, '轮换凭据（旧凭据不保留）', newTail, username, now],
      );
      // 换好凭据后，因它失败的任务回到待部署；调度器会按正常节奏重试
      const upd: any = await q(
        `UPDATE ${table('cert_deploy')} SET status = 0, error = '', retry = 0, retrytime = NULL WHERE aid = ? AND status < 0 AND active = 1`,
        [id],
      );
      retried = Number(upd?.affectedRows || 0);
    });
    await logOf(
      id,
      String(row.name || ''),
      `轮换完成 · 尾号 ${oldTail || '——'} → ${newTail || '——'}${retried ? ` · ${retried} 个失败任务回到待部署` : ''}`,
      'info',
      username,
    );
    audit(req, {
      targetType: 'deploy_account',
      targetId: id,
      targetName: String(row.name || ''),
      summary: `轮换部署账户「${String(row.name || '')}」凭据（尾号 ${oldTail || '——'} → ${newTail || '——'}）`,
      detail: { retried, expireAt: exp || String((await queryOne(`SELECT expire_at FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [id]))?.expire_at || '') },
      scrubBody: base.isPrivate,
    });
    return {
      code: 0,
      msg: retried ? `已轮换，${retried} 个失败任务回到待部署` : '已轮换，旧凭据不会保留',
      data: { ok: true, retried },
    };
  });

  app.post('/api/deploy-accounts/:id/toggle', auth, async (req: any, reply: any) => {
    const id = Number((req.params as any)?.id || 0);
    const row = await visibleDeployAccount(id, req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '部署账户不存在' });
    const meta: any = (await queryOne(`SELECT status FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [id])) || {};
    const curStatus = meta.status === undefined ? 1 : Number(meta.status) || 0;
    const next = curStatus ? 0 : 1;
    await upsertMeta(id, { status: next });
    const used = Number(
      (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_deploy')} WHERE aid = ?`, [id]))?.c || 0,
    );
    const name = String(row.name || '');
    const username = String(req.user?.username || '');
    await logOf(id, name, next ? '已启用' : `已停用${used ? ` · ${used} 个任务将无法部署` : ''}`, next ? 'ok' : 'neutral', username);
    audit(req, {
      targetType: 'deploy_account',
      targetId: id,
      targetName: name,
      summary: `${next ? '启用' : '停用'}部署账户「${name}」`,
      detail: { status: next },
    });
    return {
      code: 0,
      msg: next ? '已启用' : used ? `已停用，${used} 个任务将无法部署` : '已停用',
      data: { status: next },
    };
  });

  app.post('/api/deploy-accounts/:id/delete', auth, async (req: any, reply: any) => {
    const id = Number((req.params as any)?.id || 0);
    const row = await visibleDeployAccount(id, req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '部署账户不存在' });
    const used = Number(
      (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_deploy')} WHERE aid = ?`, [id]))?.c || 0,
    );
    if (used) {
      return reply.code(400).send({ code: -1, msg: `还有 ${used} 个部署任务在用这套凭据，先把它们改绑到别的账户` });
    }
    const orders = Number(
      (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_order')} WHERE aid = ?`, [id]))?.c || 0,
    );
    if (orders) return reply.code(400).send({ code: -1, msg: '该账户下还有证书订单，无法删除' });
    await withTransaction(async (q) => {
      await q(`DELETE FROM ${table('cert_account')} WHERE id = ?`, [id]);
      await q(`DELETE FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [id]);
      await q(`DELETE FROM ${table('deploy_account_history')} WHERE acc_id = ?`, [id]);
      await q(`DELETE FROM ${table('deploy_account_log')} WHERE acc_id = ?`, [id]);
    });
    audit(req, {
      targetType: 'deploy_account',
      targetId: id,
      targetName: String(row.name || ''),
      summary: `删除部署账户「${String(row.name || '')}」`,
      detail: { type: row.type },
    });
    return { code: 0, msg: '已删除' };
  });

  /** 供其它模块引用：判断部署账户是否被停用 */
  app.get('/api/deploy-accounts/:id/status', auth, async (req: any, reply: any) => {
    const id = Number((req.params as any)?.id || 0);
    const row = await visibleDeployAccount(id, req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '部署账户不存在' });
    const meta: any = await queryOne(`SELECT status FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [id]);
    return { code: 0, data: { id, status: meta ? Number(meta.status) : 1 } };
  });
}
