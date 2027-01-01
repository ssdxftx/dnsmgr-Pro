import type { FastifyInstance } from 'fastify';
import { createPrivateKey, randomBytes, X509Certificate } from 'node:crypto';
import { domainToASCII } from 'node:url';
import { existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { query, queryOne, table, withTransaction } from '../db.js';
import { checkLevel } from '../auth.js';
import { audit } from '../lib/audit/context.js';
import { diffFields } from '../lib/audit/mask.js';
import { certConfig, certClassConfig } from '../lib/cert/factory.js';
import { getCertProvider } from '../lib/cert/factory.js';
import { assertStrictCertPem, assertStrictKeyPem, getMainDomain } from '../lib/cert/utils.js';
import { CertOrderService, buildPfx, STATUS_LABEL } from '../lib/certService.js';
import { kickOrderProcessing, validateRenewDays } from '../lib/cert/certTaskService.js';
import { processOrderLink } from '../lib/cdn/certLink.js';
import { deployConfig, deployClassConfig, isDeployImplemented, getDeployProvider } from '../lib/deploy/factory.js';
import { CertDeployService } from '../lib/deployService.js';
import { certOrderSend, certDeploySend } from '../lib/monitor/msgNotice.js';
import { configGet, configSet } from '../config.js';
import { escapeLike, clientMessage, clampLimit, clampOffset, fmtDateTime, logDir, safeProcessId, hasOwn } from '../lib/util.js';
import { assertDeployConfigAllowed } from '../lib/netGuard.js';
import { localResolve } from '../lib/dns/localResolve.js';
import { flattenDnsList, checkDnsRecords } from '../lib/cert/dnsCheck.js';
import { requireLoginPassword } from '../lib/reauth.js';
import { hitRateLimit } from '../lib/rateLimit.js';
import { createJob, runJobInBackground } from '../lib/jobs.js';
import { emitEvent } from '../lib/events.js';
import { legacyApiAuth } from '../lib/legacyApi.js';

const LOG_DIR = logDir();
const LOG_TAIL_BYTES = 500_000;

/** 只读取日志末尾，避免证书/部署日志增长后阻塞事件循环并占用大量内存 */
async function readLogTail(file: string, maxBytes = LOG_TAIL_BYTES): Promise<string> {
  const fh = await open(file, 'r');
  try {
    const st = await fh.stat();
    const size = Math.min(st.size, maxBytes);
    if (size <= 0) return '';
    const buf = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await fh.read(buf, offset, size - offset, st.size - size + offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return buf.subarray(0, offset).toString('utf8');
  } finally {
    await fh.close();
  }
}

// 密钥类型/长度白名单：防止超大 keysize 同步生成 RSA 密钥阻塞事件循环（DoS）
const VALID_KEY_SIZES: Record<string, string[]> = { RSA: ['2048', '3072', '4096'], ECC: ['256', '384', '521'] };
function keySpecError(keytype: any, keysize: any): string | null {
  const kt = String(keytype || '');
  const ks = String(keysize ?? '');
  if (!VALID_KEY_SIZES[kt]) return '密钥类型不合法';
  if (!VALID_KEY_SIZES[kt].includes(ks)) return '密钥长度不合法';
  return null;
}

import { decryptConfig, encryptAccountConfig, encryptConfig, maskConfig, mergeMaskedConfig, readAccountConfig, encryptText, decryptText } from '../lib/secret.js';
import { canAccessCertOrder, getVisibleAccount, listVisibleAccounts } from '../lib/accounts/visibility.js';
import { getDekForWrite } from '../lib/vault/service.js';

// 批量取多个订单绑定的域名，避免证书/部署列表逐条查询（N+1）
async function fetchDomainMap(oids: number[]): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>();
  const ids = [...new Set(oids.filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return map;
  const ph = ids.map(() => '?').join(',');
  const rows = await query<any>(`SELECT oid, domain FROM ${table('cert_domain')} WHERE oid IN (${ph}) ORDER BY sort ASC`, ids);
  for (const r of rows) {
    const arr = map.get(Number(r.oid)) || [];
    arr.push(r.domain);
    map.set(Number(r.oid), arr);
  }
  return map;
}

/** 部署任务越权守卫：部署账户与证书订单均需对当前用户可见，否则按不存在处理 */
async function canAccessDeployTask(id: any, user: any): Promise<boolean> {
  const row: any = await queryOne(`SELECT aid, oid FROM ${table('cert_deploy')} WHERE id = ?`, [Number(id)]);
  if (!row) return false;
  const accountOk = !Number(row.aid) ? checkLevel(user, 2) : !!(await getVisibleAccount('cert_account', Number(row.aid), user));
  if (!accountOk) return false;
  return canAccessCertOrder(Number(row.oid), user);
}

function parseCertKey(fullchain: string, privatekey: string) {
  let cert: X509Certificate;
  let key;
  try {
    // 必须在解析前严格校验：Node 的 X509Certificate/createPrivateKey 会忽略尾部任意文本，
    // 不能让带 shell 片段的输入进入 fullchain 并随后被部署到远端配置文件。
    const certPem = assertStrictCertPem(String(fullchain ?? ''));
    const keyPem = assertStrictKeyPem(String(privatekey ?? ''));
    cert = new X509Certificate(certPem);
    key = createPrivateKey(keyPem);
  } catch (e: any) {
    const msg = String(e?.message || '');
    if (msg.startsWith('私钥')) return { code: -1, msg };
    return { code: -1, msg: msg.startsWith('证书') ? msg : '证书或私钥内容填写错误' };
  }
  try {
    if (!cert.checkPrivateKey(key)) return { code: -1, msg: 'SSL证书与私钥不匹配' };
  } catch {
    return { code: -1, msg: 'SSL证书与私钥不匹配' };
  }
  const san = cert.subjectAltName || '';
  if (!san) return { code: -1, msg: '证书内容解析失败' };

  const pub = cert.publicKey;
  let keytype = 'Unknown';
  let keysize = 0;
  if (pub.asymmetricKeyType === 'rsa') {
    keytype = 'RSA';
    keysize = pub.asymmetricKeyDetails?.modulusLength || 0;
  } else if (pub.asymmetricKeyType === 'ec') {
    keytype = 'ECC';
    const curve = (pub as any).asymmetricKeyDetails?.namedCurve || '';
    keysize = curve.includes('384') ? 384 : curve.includes('521') ? 521 : 256;
  }

  const domains: string[] = [];
  for (const line of san.split(',')) {
    const raw = line.trim();
    if (!raw.startsWith('DNS:')) continue;
    const d = raw.slice(4).trim().toLowerCase().replace(/\.$/, '');
    const wildcard = d.startsWith('*.');
    const candidate = wildcard ? d.slice(2) : d;
    if (!candidate || candidate.includes('*')) continue;
    const labels = candidate.split('.');
    const validLabel = (label: string) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
    // TLD 允许 punycode（xn--）与数字，不能限定为纯字母，否则合法 IDN 证书会被拒绝
    if (
      candidate.length > 253 ||
      labels.length < 2 ||
      !labels.every(validLabel) ||
      labels[labels.length - 1].length < 2 ||
      /^[0-9]+$/.test(labels[labels.length - 1])
    ) continue;
    if (!domains.includes(d)) domains.push(d);
  }
  if (!domains.length) return { code: -1, msg: '证书绑定域名不能为空' };

  const issuer = cert.issuer.match(/CN\s*=\s*([^,]+)/i)?.[1]?.trim() || '';
  return {
    code: 0,
    keytype,
    keysize,
    issuetime: fmtDateTime(new Date(cert.validFrom)),
    expiretime: fmtDateTime(new Date(cert.validTo)),
    issuer,
    domains,
  };
}

/** 读取库中私钥：仅历史明文允许原样返回，密文解密失败时明确报错 */
function readStoredPrivateKey(raw: any): string | null {
  const value = String(raw ?? '');
  if (!value) return '';
  if (!value.toLowerCase().startsWith('enc:')) return value;
  const plain = decryptText(value);
  if (plain === null || plain.toLowerCase().startsWith('enc:')) return null;
  return plain;
}

async function checkOrder(order: any, domains: string[]) {
  const account = await queryOne(`SELECT * FROM ${table('cert_account')} WHERE id = ?`, [order.aid]);
  if (!account) return { code: -1, msg: 'SSL证书账户不存在' };
  const meta = certConfig[account.type];
  if (!meta) return { code: -1, msg: 'SSL证书账户类型不存在' };
  const maxDomains = meta.max_domains;
  const wildcard = meta.wildcard;
  const cname = meta.cname;

  if (domains.length > maxDomains) {
    const ok = domains.length === 2 && maxDomains === 1 && domains[0].replace(/^www\./, '') === domains[1].replace(/^www\./, '');
    if (!ok) return { code: -1, msg: '域名数量不能超过' + maxDomains + '个' };
  }

  for (let domain of domains) {
    if (!wildcard && domain.includes('*')) return { code: -1, msg: '该证书账户类型不支持泛域名' };
    const mainDomain = await getMainDomain(domain);
    let drow = await queryOne(`SELECT name FROM ${table('domain')} WHERE name = ?`, [mainDomain]);
    if (!drow) {
      drow = await queryOne(`SELECT B.name FROM ${table('domain_alias')} A JOIN ${table('domain')} B ON A.did = B.id WHERE A.name = ?`, [mainDomain]);
      if (!drow) {
        if (domain.startsWith('*.')) domain = domain.slice(2);
        const cnameRow = !cname ? null : await queryOne(`SELECT id FROM ${table('cert_cname')} WHERE domain = ? AND status = 1`, [domain]);
        if (!cnameRow) return { code: -1, msg: '域名' + domain + '未在本系统添加' };
      }
    }
  }
  return true;
}

export default async function certRoutes(app: FastifyInstance) {
  // 证书与部署管理接口仅管理员可用
  const auth = {
    preHandler: async (req: any, reply: any) => {
      await (app as any).authenticate(req, reply);
      if (!req.user) return;
      if (!checkLevel(req.user, 2)) return reply.code(403).send({ code: -1, msg: '无权限' });
    },
  };

  // ============ 元数据 ============
  app.get('/api/cert/providers', auth, async () => {
    return { code: 0, data: certConfig, class_config: certClassConfig };
  });

  // ============ 证书账户 ============
  app.get('/api/cert/accounts', auth, async (req: any) => {
    const { kw, offset = 0, limit = 20, deploy = 0, sortName = '', sortOrder = 'desc' } = req.query || {};
    const isDeploy = Number(deploy) === 1;
    const admin = checkLevel(req.user, 2);
    // 管理员：共享账户 + 自己的私有；普通用户：仅自己的私有
    let where =
      (isDeploy ? 'deploy = 1' : 'deploy = 0') +
      (admin
        ? " AND (visibility = 'shared' OR (visibility = 'private' AND owner_uid = ?))"
        : " AND visibility = 'private' AND owner_uid = ?");
    const params: any[] = [req.user.uid];
    if (kw) {
      where += " AND (name LIKE ? ESCAPE '!' OR remark LIKE ? ESCAPE '!' OR id = ?)";
      params.push('%' + escapeLike(kw) + '%', '%' + escapeLike(kw) + '%', kw);
    }
    const total = (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_account')} WHERE ${where}`, params))?.c || 0;
    const accountSort: Record<string, string> = { id: 'id', typename: 'type', name: 'name', remark: 'remark', addtime: 'addtime' };
    const sortKey = hasOwn(accountSort, String(sortName)) ? accountSort[String(sortName)] : 'id';
    const sortDir = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const rows = await query(
      `SELECT id, type, name, config, remark, addtime, owner_uid, visibility
       FROM ${table('cert_account')} WHERE ${where} ORDER BY ${sortKey} ${sortDir} LIMIT ? OFFSET ?`,
      [...params, clampLimit(limit, 20), clampOffset(offset)],
    );
    const dek = await getDekForWrite(Number(req.user.uid), String(req.user.jti || ''));
    const list = rows.map((r: any) => {
      const { config, state } = readAccountConfig(r.config, dek);
      return {
      id: r.id,
      type: r.type,
      name: r.name,
      config: maskConfig(config),
      config_state: state,
      is_owner: Number(r.owner_uid) === Number(req.user.uid),
      remark: r.remark,
      addtime: r.addtime,
      typename: isDeploy ? (deployConfig[r.type]?.name || '') : (certConfig[r.type]?.name || ''),
      icon: isDeploy ? (deployConfig[r.type]?.icon || '') : (certConfig[r.type]?.icon || ''),
      };
    });
    return { code: 0, total, data: list };
  });

  app.post('/api/cert/accounts', auth, async (req: any) => {
    const { type, name, config, remark, deploy = 0 } = req.body || {};
    if (!name || !config) return { code: -1, msg: '必填参数不能为空' };
    const isDeploy = Number(deploy) === 1;
    const isPrivate = !checkLevel(req.user, 2);
    const dek = isPrivate ? await getDekForWrite(Number(req.user.uid), String(req.user.jti || '')) : null;
    if (isPrivate && !dek) return { code: -1, msg: '保险库已锁定，请先解锁' };
    // 加密使用随机 IV，密文不可直接比较，改为解密后按明文判重（仅在同一归属范围内）
    const same = await query(
      `SELECT id, config FROM ${table('cert_account')} WHERE type = ? AND deploy = ? AND visibility = ? AND owner_uid = ?`,
      [type, deploy, isPrivate ? 'private' : 'shared', isPrivate ? req.user.uid : 0],
    );
    const dup = (same as any[]).find((r: any) => JSON.stringify(readAccountConfig(r.config, dek).config) === JSON.stringify(config));
    if (dup) return { code: -1, msg: isDeploy ? '自动部署账户已存在' : 'SSL证书账户已存在' };

    if (isDeploy) {
      const provider = await getDeployProvider(type, config);
      if (!provider) return { code: -1, msg: '该部署类型暂未支持' };
      try {
        await assertDeployConfigAllowed(config);
        await provider.check();
      } catch (e: any) {
        return { code: -1, msg: '验证自动部署账户失败，' + e.message };
      }
      const ins: any = await query(
        `INSERT INTO ${table('cert_account')} (type, name, config, remark, deploy, owner_uid, visibility, addtime)
         VALUES (?, ?, ?, ?, 1, ?, ?, NOW())`,
        [type, name, encryptAccountConfig(config, isPrivate, dek), remark || '', isPrivate ? req.user.uid : 0, isPrivate ? 'private' : 'shared'],
      );
      audit(req, {
        targetType: 'cert_account',
        targetId: ins?.insertId,
        targetName: isPrivate ? '私有账户' : String(name),
        summary: isPrivate ? '新增私有自动部署账户' : `新增自动部署账户「${name}」（${type}）`,
        detail: { type, name },
        scrubBody: isPrivate,
      });
      return { code: 0, msg: '添加自动部署账户成功！' };
    }

    if (!certConfig[type]) return { code: -1, msg: '证书类型不存在' };
    const provider = getCertProvider(type, config, null);
    try {
      const ext = await provider.register();
      const id = await query(
        `INSERT INTO ${table('cert_account')} (type, name, config, remark, deploy, owner_uid, visibility, addtime)
         VALUES (?, ?, ?, ?, 0, ?, ?, NOW())`,
        [type, name, encryptAccountConfig(config, isPrivate, dek), remark || '', isPrivate ? req.user.uid : 0, isPrivate ? 'private' : 'shared'],
      ).then((r: any) => r.insertId || 0);
      if (ext && typeof ext === 'object') {
        await query(`UPDATE ${table('cert_account')} SET ext = ? WHERE id = ?`, [encryptConfig(ext), id]);
      }
      audit(req, {
        targetType: 'cert_account',
        targetId: id,
        targetName: isPrivate ? '私有账户' : String(name),
        summary: isPrivate ? '新增私有证书账户' : `新增证书账户「${name}」（${type}）`,
        detail: { type, name },
        scrubBody: isPrivate,
      });
      return { code: 0, msg: '添加SSL证书账户成功！' };
    } catch (e: any) {
      return { code: -1, msg: '验证SSL证书账户失败，' + e.message };
    }
  });

  app.put('/api/cert/accounts/:id', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    const { type, name, config, remark, deploy = 0 } = req.body || {};
    if (!name || !config) return { code: -1, msg: '必填参数不能为空' };
    const isDeploy = Number(deploy) === 1;
    const row: any = await getVisibleAccount('cert_account', Number(id), req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    const isPrivate = row.visibility === 'private';
    const dek = isPrivate ? await getDekForWrite(Number(req.user.uid), String(req.user.jti || '')) : null;
    const base = readAccountConfig(row.config, dek);
    if (base.state === 'locked') return reply.code(423).send({ code: -1, msg: '保险库已锁定，请先解锁' });
    // 前端回显的是掩码，敏感字段保持不变
    const merged = mergeMaskedConfig(config, base.config);

    if (isDeploy) {
      const provider = await getDeployProvider(type, merged);
      if (!provider) return { code: -1, msg: '该部署类型暂未支持' };
      try {
        await assertDeployConfigAllowed(merged);
        await provider.check();
      } catch (e: any) {
        return { code: -1, msg: '验证自动部署账户失败，' + e.message };
      }
      await query(`UPDATE ${table('cert_account')} SET type = ?, name = ?, config = ?, remark = ? WHERE id = ?`, [type, name, encryptAccountConfig(merged, isPrivate, dek), remark || '', id]);
      audit(req, {
        targetType: 'cert_account',
        targetId: id,
        targetName: isPrivate ? '私有账户' : String(name),
        summary: isPrivate ? '修改私有自动部署账户' : `修改自动部署账户「${name}」`,
        scrubBody: isPrivate,
        changes: diffFields({ name: row.name, remark: row.remark }, { name, remark }, { name: '名称', remark: '备注' }),
        detail: { type, name },
      });
      return { code: 0, msg: '修改自动部署账户成功！' };
    }

    if (!certConfig[type]) return { code: -1, msg: '证书类型不存在' };
    // 同一证书类型下编辑名称/备注/配置时，必须复用既有 ACME 账户密钥与 kid；
    // 传 null 会重新注册账户，导致进行中订单签名失败并留下孤儿账户。
    const existingExt = String(row.type) === String(type) ? decryptConfig(row.ext) : null;
    const provider = getCertProvider(type, merged, existingExt);
    try {
      const ext = await provider.register();
      await query(`UPDATE ${table('cert_account')} SET type = ?, name = ?, config = ?, remark = ? WHERE id = ?`, [type, name, encryptAccountConfig(merged, isPrivate, dek), remark || '', id]);
      if (ext && typeof ext === 'object') {
        await query(`UPDATE ${table('cert_account')} SET ext = ? WHERE id = ?`, [encryptConfig(ext), id]);
      }
      audit(req, {
        targetType: 'cert_account',
        targetId: id,
        targetName: isPrivate ? '私有账户' : String(name),
        summary: isPrivate ? '修改私有证书账户' : `修改证书账户「${name}」`,
        scrubBody: isPrivate,
        changes: diffFields({ name: row.name, remark: row.remark }, { name, remark }, { name: '名称', remark: '备注' }),
        detail: { type, name },
      });
      return { code: 0, msg: '修改SSL证书账户成功！' };
    } catch (e: any) {
      return { code: -1, msg: '验证SSL证书账户失败，' + e.message };
    }
  });

  app.delete('/api/cert/accounts/:id', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    const row: any = await getVisibleAccount('cert_account', Number(id), req.user);
    if (!row) return reply.code(404).send({ code: -1, msg: '账户不存在' });
    // 两项关联检查都必须执行，避免客户端通过 deploy 参数只触发其一而绕过
    const deployCount = (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_deploy')} WHERE aid = ?`, [id]))?.c || 0;
    if (deployCount > 0) return { code: -1, msg: '该账户下存在自动部署任务，无法删除' };
    const orderCount = (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_order')} WHERE aid = ?`, [id]))?.c || 0;
    if (orderCount > 0) return { code: -1, msg: '该账户下存在证书订单，无法删除' };
    await query(`DELETE FROM ${table('cert_account')} WHERE id = ?`, [id]);
    const isPrivate = row.visibility === 'private';
    audit(req, {
      targetType: 'cert_account',
      targetId: id,
      targetName: isPrivate ? '私有账户' : String(row?.name || ''),
      summary: isPrivate ? '删除私有证书账户' : `删除${Number(row?.deploy) ? '自动部署' : '证书'}账户「${row?.name || '#' + id}」`,
    });
    return { code: 0, msg: '删除成功' };
  });

  // ============ 证书订单 ============
  app.get('/api/cert/orders', auth, async (req: any) => {
    const { domain, id, aid, type, status, offset = 0, limit = 20, sortName = '', sortOrder = 'desc' } = req.query || {};
    let where = '1=1';
    const params: any[] = [];
    // 与账户列表同口径：管理员看共享 + 自己的私有，普通用户只看自己的私有
    const visibleCertAccounts = await listVisibleAccounts('cert_account', req.user, ['id']);
    const allowedCertAids = visibleCertAccounts.map((a: any) => Number(a.id));
    const certAidCond = allowedCertAids.length ? `A.aid IN (${allowedCertAids.map(() => '?').join(',')})` : '1=0';
    where += checkLevel(req.user, 2) ? ` AND (A.aid = 0 OR ${certAidCond})` : ` AND ${certAidCond}`;
    params.push(...allowedCertAids);
    if (id) {
      where += ' AND A.id = ?';
      params.push(id);
    } else if (domain) {
      // 用 EXISTS 子查询替代先查 oid 再拼 IN (...)，避免匹配域名较多时超过 SQLite 参数上限
      where += ` AND EXISTS (SELECT 1 FROM ${table('cert_domain')} CD WHERE CD.oid = A.id AND CD.domain LIKE ? ESCAPE '!')`;
      params.push('%' + escapeLike(String(domain)) + '%');
    }
    if (aid) {
      where += ' AND A.aid = ?';
      params.push(aid);
    }
    if (type) {
      where += ' AND B.type = ?';
      params.push(type);
    }
    if (status !== undefined && status !== '') {
      if (status === '5') where += ' AND A.status < 0';
      else if (status === '6') where += ' AND A.expiretime < DATE_ADD(NOW(), INTERVAL 7 DAY) AND A.expiretime >= NOW()';
      else if (status === '7') where += ' AND A.expiretime < NOW()';
      else {
        where += ' AND A.status = ?';
        params.push(status);
      }
    }
    const total = (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_order')} A LEFT JOIN ${table('cert_account')} B ON A.aid = B.id WHERE ${where}`, params))?.c || 0;
    // 统计口径必须覆盖全部筛选结果：前端分页后不能再拿当前页推算遥测数字
    const statRow: any = await queryOne(
      `SELECT SUM(CASE WHEN A.status = 3 THEN 1 ELSE 0 END) AS issued,
              SUM(CASE WHEN A.status IN (1, 2) THEN 1 ELSE 0 END) AS running,
              SUM(CASE WHEN A.status = 3 AND A.expiretime IS NOT NULL AND A.expiretime <= DATE_ADD(NOW(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS expiring
         FROM ${table('cert_order')} A LEFT JOIN ${table('cert_account')} B ON A.aid = B.id WHERE ${where}`,
      params,
    );
    const orderSort: Record<string, string> = {
      id: 'A.id', typename: 'B.type', keytype: 'A.keytype', isauto: 'A.isauto',
      issuetime: 'A.issuetime', end_day: 'A.expiretime', status: 'A.status',
    };
    const orderKey = hasOwn(orderSort, String(sortName)) ? orderSort[String(sortName)] : 'A.id';
    const orderDir = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const rows = await query(
      // 显式列清单：排除 fullchain / privatekey / info / dns 等大字段，避免每页读回 1–3MB 无用 IO 并把私钥取出到应用内存
      `SELECT A.id, A.aid, A.keytype, A.keysize, A.status, A.error, A.isauto, A.issuetime, A.expiretime, A.issuer, A.addtime, A.updatetime, B.type FROM ${table('cert_order')} A LEFT JOIN ${table('cert_account')} B ON A.aid = B.id WHERE ${where} ORDER BY ${orderKey} ${orderDir} LIMIT ? OFFSET ?`,
      [...params, clampLimit(limit, 20), clampOffset(offset)],
    );
    const list = [];
    const oidDomains = await fetchDomainMap(rows.map((r: any) => r.id));
    for (const r of rows) {
      list.push({
        id: r.id,
        aid: r.aid,
        type: r.type,
        typename: r.type ? certConfig[r.type]?.name || '' : null,
        keytype: r.keytype,
        keysize: r.keysize,
        domains: oidDomains.get(r.id) || [],
        status: r.status,
        error: r.error,
        isauto: r.isauto,
        issuetime: r.issuetime,
        expiretime: r.expiretime,
        issuer: r.issuer,
        addtime: r.addtime,
        updatetime: r.updatetime,
        end_day: r.expiretime ? Math.ceil((new Date(r.expiretime).getTime() - Date.now()) / 86400000) : null,
      });
    }
    return {
      code: 0,
      total,
      data: list,
      status_label: STATUS_LABEL,
      stats: {
        issued: Number(statRow?.issued || 0),
        in_progress: Number(statRow?.running || 0),
        expiring: Number(statRow?.expiring || 0),
      },
    };
  });

  app.post('/api/cert/orders', auth, async (req: any) => {
    const { aid, keytype, keysize, fullchain, privatekey, domains } = req.body || {};
    let order: any;
    let domList: string[] = [];

    if (aid == -1) {
      const certInfo = parseCertKey(fullchain, privatekey);
      if (certInfo.code === -1) return certInfo;
      domList = certInfo.domains || [];
      const dupIds = await query(`SELECT id FROM ${table('cert_order')} WHERE issuetime = ?`, [certInfo.issuetime]);
      for (const d of dupIds) {
        const d2 = await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ?`, [d.id]);
        const list2 = d2.map((x: any) => x.domain).sort();
        if (JSON.stringify(list2) === JSON.stringify([...domList].sort())) {
          return { code: -1, msg: '该证书已存在，无需重复添加' };
        }
      }
      order = {
        aid: 0,
        keytype: certInfo.keytype,
        keysize: certInfo.keysize,
        addtime: new Date(),
        updatetime: new Date(),
        issuetime: certInfo.issuetime,
        expiretime: certInfo.expiretime,
        issuer: certInfo.issuer,
        status: 3,
        isauto: 0,
        fullchain,
        privatekey: encryptText(privatekey),
      };
    } else {
      if (!(await getVisibleAccount('cert_account', Number(aid), req.user))) return { code: -1, msg: '证书账户不存在' };
      order = { aid, keytype, keysize, addtime: new Date(), issuer: '', status: 0, isauto: 1, retrytime: new Date() };
      const ke = keySpecError(keytype, keysize);
      if (ke) return { code: -1, msg: ke };
      domList = (domains || []).map((d: string) => d.trim()).filter(Boolean);
      domList = [...new Set(domList)];
      if (!domList.length) return { code: -1, msg: '绑定域名不能为空' };
      const res = await checkOrder(order, domList);
      if (typeof res === 'object') return res;
    }
    if (!order.keytype || !order.keysize) return { code: -1, msg: '必填参数不能为空' };

    // 订单与绑定域名必须同时成功：否则会留下无域名的待处理订单，调度器反复失败
    let id = 0;
    await withTransaction(async (q) => {
      const ins: any = await q(`INSERT INTO ${table('cert_order')} SET ?`, [order]);
      id = Number(ins?.insertId || 0);
      if (domList.length) {
        // 多值 INSERT 替代逐条插入
        const values = domList.map(() => '(?, ?, ?)').join(', ');
        const params = domList.flatMap((domain, idx) => [id, domainToASCII(domain), idx + 1]);
        await q(`INSERT INTO ${table('cert_domain')} (oid, domain, sort) VALUES ${values}`, params);
      }
    });
    // 待处理订单默认立即在后台开始申请；MCP 等调用方可传 defer=1 保持上游「先添加、后 process」语义
    if (Number(order.status) === 0 && String(req.query?.defer || '') !== '1') kickOrderProcessing(id);
    audit(req, {
      targetType: 'cert_order',
      targetId: id,
      targetName: domList.join(','),
      summary: `申请证书 ${domList.join(',')}`,
      detail: { aid, keytype, keysize, domains: domList },
    });
    return { code: 0, msg: '添加证书订单成功！', data: id };
  });

  app.put('/api/cert/orders/:id', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    const { aid, keytype, keysize, fullchain, privatekey, domains } = req.body || {};
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    const row = await queryOne(`SELECT * FROM ${table('cert_order')} WHERE id = ?`, [id]);
    if (!row) return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    if (Number(row.islock) === 1) return reply.code(409).send({ code: -1, msg: '证书订单正在处理中，请稍后再修改' });
    let order: any;
    let domList: string[] = [];

    if (aid == -1) {
      const certInfo = parseCertKey(fullchain, privatekey);
      if (certInfo.code === -1) return certInfo;
      domList = certInfo.domains || [];
      order = {
        aid: 0,
        keytype: certInfo.keytype,
        keysize: certInfo.keysize,
        updatetime: new Date(),
        issuetime: certInfo.issuetime,
        expiretime: certInfo.expiretime,
        issuer: certInfo.issuer,
        status: 3,
        // 编辑上传证书不应意外关闭已有的自动续期开关
        isauto: Number(row.isauto ?? 0),
        issend: 0,
        info: null,
        dns: null,
        retry: 0,
        retry2: 0,
        retrytime: null,
        processid: null,
        islock: 0,
        fullchain,
        privatekey: encryptText(privatekey),
      };
    } else {
      if (!(await getVisibleAccount('cert_account', Number(aid), req.user))) return { code: -1, msg: '证书账户不存在' };
      const ke = keySpecError(keytype, keysize);
      if (ke) return { code: -1, msg: ke };
      domList = (domains || []).map((d: string) => d.trim()).filter(Boolean);
      domList = [...new Set(domList)];
      if (!domList.length) return { code: -1, msg: '绑定域名不能为空' };
      order = {
        aid, keytype, keysize, status: 0, isauto: Number(row.isauto || 0), issend: 0, info: null, dns: null,
        retry: 0, retry2: 0, retrytime: null, processid: null, islock: 0, error: null,
        updatetime: new Date(),
      };
      const res = await checkOrder(order, domList);
      if (typeof res === 'object') return res;
    }

    // 全部校验通过后才重置旧订单；整个 reset + 改单过程持有与调度器相同的租约锁，
    // 避免“读到 islock=0 后调度器刚好抢锁、reset 又清锁”的竞态。
    try {
      await new CertOrderService(id).withMutationLock(async () => {
        await withTransaction(async (q) => {
          await q(`UPDATE ${table('cert_order')} SET ? WHERE id = ?`, [order, id]);
          await q(`DELETE FROM ${table('cert_domain')} WHERE oid = ?`, [id]);
          let i = 1;
          for (const domain of domList) {
            await q(`INSERT INTO ${table('cert_domain')} (oid, domain, sort) VALUES (?, ?, ?)`, [id, domainToASCII(domain), i++]);
          }
        });
      });
    } catch (e: any) {
      if (/正在处理中/.test(String(e?.message || ''))) {
        return reply.code(409).send({ code: -1, msg: '证书订单正在处理中，请稍后再修改' });
      }
      throw e;
    }
    audit(req, {
      targetType: 'cert_order',
      targetId: id,
      targetName: domList.join(','),
      summary: `修改证书订单 #${id}`,
      detail: { aid, keytype, keysize, domains: domList },
    });
    return { code: 0, msg: '修改证书订单成功！' };
  });

  app.delete('/api/cert/orders/:id', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    const count = (await queryOne(`SELECT COUNT(*) AS c FROM ${table('cert_deploy')} WHERE oid = ?`, [id]))?.c || 0;
    if (count > 0) return { code: -1, msg: '该证书关联了自动部署任务，无法删除' };
    let doms: string[] = [];
    try {
      // 删除期间持有同一把租约锁：运行中的签发 worker 不能再把证书写回已删除的订单。
      await new CertOrderService(id).withMutationLock(async () => {
        // 仅 cancel 会让待验证订单的挑战记录永久残留；withMutationLock 已负责清理 DNS。
        doms = (await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ?`, [id])).map((r: any) => r.domain);
        await withTransaction(async (q) => {
          await q(`DELETE FROM ${table('cert_order')} WHERE id = ?`, [id]);
          await q(`DELETE FROM ${table('cert_domain')} WHERE oid = ?`, [id]);
        });
      });
    } catch (e: any) {
      if (/正在处理中/.test(String(e?.message || ''))) {
        return reply.code(409).send({ code: -1, msg: '证书订单正在处理中，请稍后再删除' });
      }
      throw e;
    }
    audit(req, {
      targetType: 'cert_order',
      targetId: id,
      targetName: doms.join(','),
      summary: `删除证书订单 #${id}`,
      detail: { domains: doms },
    });
    return { code: 0, msg: '删除成功' };
  });

  app.post('/api/cert/orders/:id/process', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    const { reset = 0 } = req.body || {};
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    try {
      const service = new CertOrderService(id);
      if (reset == 1) await service.reset();
      const code = await service.process(true);
      if (code === 3) {
        // 签发成功后立即创建 CDN 联动部署任务（若订单带联动标记）
        await processOrderLink(Number(id)).catch(() => {});
        certOrderSend(Number(id), true).catch(() => {});
        audit(req, { targetType: 'cert_order', targetId: id, summary: `提交证书签发 #${id}：已签发` });
        return { code: 0, msg: '证书已签发成功！' };
      }
      if (code === 1) {
        audit(req, { targetType: 'cert_order', targetId: id, summary: `提交证书签发 #${id}：等待 DNS 验证` });
        return { code: 0, msg: '添加DNS记录成功！请等待DNS生效后点击验证' };
      }
      audit(req, { targetType: 'cert_order', targetId: id, summary: `提交证书签发 #${id}` });
      return { code: 0, msg: '证书处理完成' };
    } catch (e: any) {
      certOrderSend(Number(id), false).catch(() => {});
      return { code: -1, msg: clientMessage(e, '证书处理失败') };
    }
  });

  app.post('/api/cert/orders/batch/process', auth, async (req: any, reply: any) => {
    const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids: number[] = [...new Set<number>(raw.map((x: any) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 100);
    if (!ids.length) return { code: -1, msg: '请选择证书订单' };
    for (const id of ids) {
      if (!(await canAccessCertOrder(id, req.user))) {
        return reply.code(404).send({ code: -1, msg: `证书订单 #${id} 不存在` });
      }
    }
    // 批处理每次最多 100 个订单，每个订单都要打一次上游接口：必须限流，避免被当成放大器
    if (!hitRateLimit(`cert-batch:${req.user.uid}`, 10, 10 * 60_000)) return { code: -1, msg: '批量处理过于频繁，请稍后再试' };
    const jobId = await createJob(Number(req.user.uid), 'cert.orders.process', ids.length, { ids });
    if (!jobId) return { code: -1, msg: '已有同类批量任务在执行，或后台任务已达并发上限，请稍后再试' };
    runJobInBackground(jobId, async (progress, signal) => {
      let done = 0;
      let failed = 0;
      const results: any[] = [];
      for (const id of ids) {
        if (signal.aborted) break;
        try {
          const code = await new CertOrderService(id).process(true);
          if (signal.aborted) break;
          if (code === 3) {
            await processOrderLink(id).catch(() => undefined);
            certOrderSend(id, true).catch(() => undefined);
            await emitEvent('cert.order.issued', { order_id: id, domains: (await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ?`, [id])).map((r: any) => r.domain) });
          } else if (code < 0) {
            failed += 1;
            await emitEvent('cert.order.failed', { order_id: id, status: code });
          }
          results.push({ id, code, ok: code >= 0 });
        } catch (e: any) {
          failed += 1;
          results.push({ id, ok: false, error: clientMessage(e, '处理失败') });
          await emitEvent('cert.order.failed', { order_id: id, error: clientMessage(e, '处理失败') });
        }
        done += 1;
        await progress(done, failed, results);
      }
      return results;
    });
    audit(req, { targetType: 'job', targetId: jobId, summary: `批量推进 ${ids.length} 个证书订单`, detail: { ids } });
    return { code: 0, msg: '批量任务已启动', data: { job_id: jobId, total: ids.length } };
  });

  // 批量续签：把可以续签的订单重置为待处理并交给后台任务逐张推进。
  // 与调度器的自动续签不同，这里尊重用户明确勾选：手动导入（aid=0）、
  // 待验证/进行中、已吊销、已锁定的订单一律跳过并说明原因，不静默忽略。
  app.post('/api/cert/orders/batch-renew', auth, async (req: any, reply: any) => {
    const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids: number[] = [...new Set<number>(raw.map((x: any) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 100);
    if (!ids.length) return { code: -1, msg: '请选择要续签的证书' };
    if (!hitRateLimit(`cert-renew:${req.user.uid}`, 5, 10 * 60_000)) {
      return { code: -1, msg: '批量续签过于频繁，请 10 分钟后再试' };
    }

    const skipped: { id: number; reason: string }[] = [];
    const targets: number[] = [];
    for (const id of ids) {
      // 不存在与无权访问给同一个原因，避免泄露他人订单是否存在；单张不行就跳过，不拖垮整批
      if (!(await canAccessCertOrder(id, req.user))) {
        skipped.push({ id, reason: '证书订单不存在或无权访问' });
        continue;
      }
      const row: any = await queryOne(
        `SELECT id, aid, status, islock, retry2 FROM ${table('cert_order')} WHERE id = ?`,
        [id],
      );
      if (!row) {
        skipped.push({ id, reason: '证书订单不存在或无权访问' });
        continue;
      }
      const st = Number(row.status);
      if (Number(row.islock) === 1) {
        skipped.push({ id, reason: '订单正在处理中，稍后再试' });
        continue;
      }
      if (st === 4) {
        skipped.push({ id, reason: '证书已吊销，请重新申请' });
        continue;
      }
      if (st === 1) {
        skipped.push({ id, reason: '仍在等待 DNS 验证，先完成验证' });
        continue;
      }
      if (st === 2) {
        skipped.push({ id, reason: '上一张申请还在进行中' });
        continue;
      }
      if (st === 0) {
        skipped.push({ id, reason: '已在待处理队列中' });
        continue;
      }
      if (Number(row.aid) === 0) {
        skipped.push({ id, reason: '手动导入的证书没有 ACME 通道，需重新上传' });
        continue;
      }
      if (st !== 3 && !(st < 0)) {
        skipped.push({ id, reason: `当前状态 ${st} 无法续签` });
        continue;
      }
      // 原子重置：只有仍处于刚才读到的状态且未被锁定的订单才会被重置，
      // 避免与调度器/另一个标签页同时操作同一张订单。
      const res: any = await query(
        `UPDATE ${table('cert_order')}
            SET status = 0, retry = 0, retry2 = 0, retrytime = NOW(), processid = NULL,
                error = NULL, updatetime = NOW(), issend = 0, islock = 0
          WHERE id = ? AND status = ? AND (islock = 0 OR islock IS NULL)`,
        [id, st],
      );
      if (!res?.affectedRows) {
        skipped.push({ id, reason: '订单状态已变化，请刷新后重试' });
        continue;
      }
      targets.push(id);
    }

    if (!targets.length) {
      return { code: 0, msg: '没有可续签的订单', data: { applied: 0, skipped, ids: [], job_id: 0 } };
    }

    const jobId = await createJob(Number(req.user.uid), 'cert.orders.renew', targets.length, { ids: targets });
    if (jobId) {
      runJobInBackground(jobId, async (progress, signal) => {
        let done = 0;
        let failed = 0;
        const results: any[] = [];
        for (const id of targets) {
          if (signal.aborted) break;
          try {
            const code = await new CertOrderService(id).process(true);
            if (signal.aborted) break;
            if (code === 3) {
              await processOrderLink(id).catch(() => undefined);
              certOrderSend(id, true).catch(() => undefined);
              await emitEvent('cert.order.issued', { order_id: id });
            } else if (code < 0) {
              failed += 1;
              await emitEvent('cert.order.failed', { order_id: id, status: code });
            }
            results.push({ id, code, ok: code >= 0 });
          } catch (e: any) {
            failed += 1;
            const error = clientMessage(e, '续签失败');
            results.push({ id, ok: false, error });
            await emitEvent('cert.order.failed', { order_id: id, error });
          }
          done += 1;
          await progress(done, failed, results);
        }
        return results;
      });
    }

    // 后台任务起不来（同类任务在跑/并发额度满）时不回滚已重置的订单：
    // 它们状态为 0，调度器下一轮会继续推进（findRunningOrders 现在也会扫 isauto=0 的进行中订单）。
    audit(req, {
      targetType: 'cert_order',
      targetId: targets.length === 1 ? String(targets[0]) : '',
      targetName: `${targets.length} 张证书`,
      summary: `批量续签 ${targets.length} 张证书${skipped.length ? `，跳过 ${skipped.length} 张` : ''}`,
      detail: { ids: targets, skipped, job_id: jobId },
    });
    return {
      code: 0,
      msg: jobId ? '批量续签已启动' : '已重置为待处理，等待调度器继续',
      data: { applied: targets.length, skipped, ids: targets, job_id: jobId },
    };
  });

  app.post('/api/cert/orders/:id/reset', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    try {
      const service = new CertOrderService(id);
      await service.cancel();
      await service.reset();
      audit(req, { targetType: 'cert_order', targetId: id, summary: `重置证书订单 #${id}` });
      return { code: 0, msg: '重置成功' };
    } catch (e: any) {
      return { code: -1, msg: clientMessage(e, '重置失败') };
    }
  });

  app.post('/api/cert/orders/:id/revoke', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    try {
      await new CertOrderService(id).revoke();
      audit(req, { targetType: 'cert_order', targetId: id, summary: `吊销证书 #${id}` });
      return { code: 0, msg: '吊销成功' };
    } catch (e: any) {
      return { code: -1, msg: clientMessage(e, '吊销失败') };
    }
  });

  app.post('/api/cert/orders/:id/setauto', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    const { isauto } = req.body || {};
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    await query(`UPDATE ${table('cert_order')} SET isauto = ? WHERE id = ?`, [isauto ? 1 : 0, id]);
    audit(req, {
      targetType: 'cert_order',
      targetId: id,
      summary: `${isauto ? '开启' : '关闭'}证书 #${id} 自动续签`,
    });
    return { code: 0, msg: '操作成功' };
  });

  app.get('/api/cert/orders/:id/info', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    const b64 = req.headers['x-confirm-password-b64'];
    const rawPassword = Array.isArray(b64) ? b64[0] : b64;
    // 非 ASCII 密码无法直接放进 HTTP 头；前端改用 UTF-8 Base64 传递。
    // 仍兼容旧客户端的 X-Confirm-Password 明文头。
    const password = rawPassword
      ? Buffer.from(String(rawPassword), 'base64').toString('utf8')
      : req.headers['x-confirm-password'];
    const passwordErr = await requireLoginPassword(Number(req.user.uid), password, req, 'cert.privatekey');
    if (passwordErr) return reply.code(400).send({ code: -1, msg: passwordErr });
    const row = await queryOne(`SELECT * FROM ${table('cert_order')} WHERE id = ?`, [id]);
    if (!row) return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    const domains = await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ? ORDER BY sort ASC`, [id]);
    // 私钥为加密存储，读取时解密（兼容历史明文）
    const privateKey = readStoredPrivateKey(row.privatekey);
    if (privateKey === null) return reply.code(400).send({ code: -1, msg: '私钥解密失败，请重新保存证书' });
    let pfx = null;
    let pfxPassOut: string | null = null;
    if (row.fullchain && privateKey) {
      try {
        // PFX 口令不能放 URL query（会进入访问日志/浏览器历史），改用请求头。
        const rawB64 = req.headers['x-pfx-pass-b64'];
        const rawPlain = req.headers['x-pfx-pass'];
        const b64 = Array.isArray(rawB64) ? rawB64[0] : rawB64;
        const plain = Array.isArray(rawPlain) ? rawPlain[0] : rawPlain;
        const pfxPass = b64
          ? Buffer.from(String(b64), 'base64').toString('utf8')
          : plain
            ? String(plain)
            : '';
        // 空口令 PKCS#12 等同于明文私钥；调用方未提供口令时生成强随机口令并随响应返回，
        // 由前端提示用户，绝不生成无口令 PFX。
        const actualPass = pfxPass || randomBytes(12).toString('base64url');
        if (actualPass.length < 8) throw new Error('PFX 口令至少 8 位');
        if (!pfxPass) pfxPassOut = actualPass;
        pfx = (await buildPfx(row.fullchain, privateKey, actualPass)).toString('base64');
      } catch (e: any) {
        // 记录失败原因（如容器缺少 openssl），避免同类环境问题无声失败难以排查
        console.error('[cert] 生成 PFX 失败 order=' + id + '：', e?.message || e);
        pfx = null;
      }
    }
    return {
      code: 0,
      data: {
        id: row.id,
        crt: row.fullchain,
        key: privateKey,
        pfx,
        pfx_pass: pfxPassOut,
        issuetime: row.issuetime,
        expiretime: row.expiretime,
        domains: domains.map((d: any) => d.domain),
      },
    };
  });

  app.get('/api/cert/orders/:id/log', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    // processid 在释放租约时会清空，日志文件标识要回退到 last_processid。
    // 两个都要尝试：处理中断/重启后 processid 可能指向一个尚未创建的文件，
    // 而 last_processid 仍保留上一次运行的完整日志。
    const row = await queryOne(`SELECT processid, last_processid, islock FROM ${table('cert_order')} WHERE id = ?`, [id]);
    const candidates = [safeProcessId(row?.processid), safeProcessId(row?.last_processid)].filter(
      (v, i, arr) => !!v && arr.indexOf(v) === i,
    ) as string[];
    if (!candidates.length) return { code: -1, msg: '无日志' };
    const findLog = (): string | null => {
      for (const pid of candidates) {
        const file = join(LOG_DIR, pid + '.log');
        if (existsSync(file)) return file;
      }
      return null;
    };
    let file = findLog();
    // 日志先由 appendLog 异步落盘；处理中的订单刚拿到锁时可能还差几毫秒，短暂重试避免误报文件不存在
    for (let i = 0; !file && Number(row?.islock) === 1 && i < 5; i++) {
      await new Promise((r) => setTimeout(r, 80));
      file = findLog();
    }
    if (!file) return { code: -1, msg: Number(row?.islock) === 1 ? '日志正在生成，请稍后刷新' : '无日志' };
    return { code: 0, data: await readLogTail(file) };
  });

  // 单张订单的 DNS 验证记录与公网查询结果（只读，不推进订单）
  app.post('/api/cert/orders/:id/dns-check', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    const row: any = await queryOne(
      `SELECT id, status, dns, retry, retrytime FROM ${table('cert_order')} WHERE id = ?`,
      [id],
    );
    if (!row) return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    const status = Number(row.status);
    // 只有等待验证（1）或 DNS 相关失败（-3 添加失败 / -4 验证失败）时才去查挑战记录；
    // 已签发订单的 dns 字段是历史残留，拿它去查只会得到「未检测到」误导用户。
    const checkable = status === 1 || status === -3 || status === -4;
    const records = checkable ? flattenDnsList(decryptConfig(row.dns) || {}) : [];
    const outcome = await checkDnsRecords(records, localResolve);
    return {
      code: 0,
      data: {
        orderId: Number(row.id),
        status,
        state: outcome.state,
        records: outcome.records,
        note: outcome.note,
        checkedAt: fmtDateTime(new Date()),
        retry: Number(row.retry || 0),
        retrytime: row.retrytime ? fmtDateTime(new Date(row.retrytime)) : '',
        resolver: '本机解析 → 阿里云 DoH → DNSPod DoH',
      },
    };
  });

  // ============ CNAME 代理 ============
  app.get('/api/cert/cnames', auth, async (req: any) => {
    const q = req.query || {};
    const size = clampLimit(q.size ?? q.limit, 200, 500);
    const offset = Math.min(clampOffset(q.offset), 1_000_000);
    const kw = String(q.kw || '').trim();
    let where = `(C.visibility IS NULL OR C.visibility <> 'private' OR C.owner_uid = ?)`;
    const params: any[] = [Number(req.user.uid)];
    if (kw) {
      where += " AND A.domain LIKE ? ESCAPE '!'";
      params.push('%' + escapeLike(kw) + '%');
    }
    const sortMap: Record<string, string> = { id: 'A.id', domain: 'A.domain', status: 'A.status', addtime: 'A.addtime' };
    const sortKey = hasOwn(sortMap, String(q.sortName || '')) ? sortMap[String(q.sortName || '')] : 'A.id';
    const sortDir = String(q.sortOrder || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const rows: any[] = await query(
      `SELECT A.*, B.name AS cnamedomain, C.visibility AS account_visibility, C.owner_uid AS account_owner
         FROM ${table('cert_cname')} A LEFT JOIN ${table('domain')} B ON A.did = B.id
         LEFT JOIN ${table('account')} C ON B.aid = C.id
        WHERE ${where} ORDER BY ${sortKey} ${sortDir} LIMIT ? OFFSET ?`,
      [...params, size, offset],
    );
    const totalRow: any = await queryOne(
      `SELECT COUNT(*) AS c FROM ${table('cert_cname')} A LEFT JOIN ${table('domain')} B ON A.did = B.id
        LEFT JOIN ${table('account')} C ON B.aid = C.id WHERE ${where}`,
      params,
    );
    return { code: 0, data: rows, total: Number(totalRow?.c || 0), size };
  });

  app.post('/api/cert/cnames', auth, async (req: any) => {
    const { domain, did, rr } = req.body || {};
    if (!domain || !did || !rr) return { code: -1, msg: '必填参数不能为空' };
    const d: any = await queryOne(
      `SELECT D.name, A.visibility, A.owner_uid FROM ${table('domain')} D LEFT JOIN ${table('account')} A ON D.aid = A.id WHERE D.id = ?`,
      [Number(did)],
    );
    if (!d) return { code: -1, msg: '域名不存在' };
    if (d.visibility === 'private' && Number(d.owner_uid) !== Number(req.user.uid)) {
      return { code: -1, msg: '无权操作该域名的 CNAME 代理' };
    }
    const certDomain = String(domain).trim().toLowerCase().replace(/\.$/, '');
    const root = String(d.name || '').trim().toLowerCase().replace(/\.$/, '');
    if (certDomain !== root && !certDomain.endsWith('.' + root)) {
      return { code: -1, msg: '证书域名必须属于所选 DNS 域名' };
    }
    // 与原项目一致：新建 CNAME 代理默认「待验证」（status=0），需通过检测后才置为 1
    const dup = await queryOne(`SELECT id FROM ${table('cert_cname')} WHERE domain = ?`, [domain]);
    if (dup) return { code: -1, msg: '域名' + domain + '已存在' };
    const dup2 = await queryOne(`SELECT id FROM ${table('cert_cname')} WHERE rr = ? AND did = ?`, [rr, did]);
    if (dup2) return { code: -1, msg: '已存在相同CNAME记录值' };
    await query(`INSERT INTO ${table('cert_cname')} (domain, did, rr, addtime, status) VALUES (?, ?, ?, NOW(), 0)`, [domain, did, rr]);
    return { code: 0, msg: '添加成功' };
  });

  // 检测 CNAME 代理是否已生效（_acme-challenge 是否解析到配置的 CNAME 目标）
  app.post('/api/cert/cnames/:id/check', auth, async (req: any) => {
    const id = Number((req.params as any).id);
    const row: any = await queryOne(
      `SELECT A.*, B.name AS cnamedomain, C.visibility AS account_visibility, C.owner_uid AS account_owner
         FROM ${table('cert_cname')} A LEFT JOIN ${table('domain')} B ON A.did = B.id
         LEFT JOIN ${table('account')} C ON B.aid = C.id WHERE A.id = ?`,
      [id]
    );
    if (!row) return { code: -1, msg: 'CNAME记录不存在' };
    if (row.account_visibility === 'private' && Number(row.account_owner) !== Number(req.user.uid)) {
      return { code: -1, msg: 'CNAME记录不存在' };
    }
    const checkDomain = '_acme-challenge.' + row.domain;
    const expected = String(row.rr + '.' + (row.cnamedomain || '')).replace(/\.+$/, '').toLowerCase();
    const actual = await localResolve(checkDomain, 'CNAME');
    const status = (actual || []).some((v: string) => String(v).replace(/\.+$/, '').toLowerCase() === expected) ? 1 : 0;
    if (status !== Number(row.status)) {
      await query(`UPDATE ${table('cert_cname')} SET status = ? WHERE id = ?`, [status, id]);
    }
    return { code: 0, status };
  });

  app.delete('/api/cert/cnames/:id', auth, async (req: any) => {
    const { id } = req.params as any;
    const row: any = await queryOne(
      `SELECT A.id, C.owner_uid, C.visibility FROM ${table('cert_cname')} A
         LEFT JOIN ${table('domain')} B ON A.did = B.id LEFT JOIN ${table('account')} C ON B.aid = C.id
        WHERE A.id = ?`,
      [Number(id)],
    );
    if (!row) return { code: -1, msg: 'CNAME记录不存在' };
    if (row.visibility === 'private' && Number(row.owner_uid) !== Number(req.user.uid)) {
      return { code: -1, msg: '无权删除该 CNAME 代理' };
    }
    await query(`DELETE FROM ${table('cert_cname')} WHERE id = ?`, [id]);
    return { code: 0, msg: '删除成功' };
  });

  // ============ 自动部署 ============
  app.get('/api/deploy/providers', auth, async () => {
    const data: Record<string, any> = {};
    for (const [k, v] of Object.entries(deployConfig)) {
      data[k] = { ...v, implemented: isDeployImplemented(k) };
    }
    return { code: 0, data, class_config: deployClassConfig };
  });

  app.get('/api/deploy/tasks', auth, async (req: any) => {
    const {
      offset = 0, limit = 20, status, oid, aid, type, domain, remark,
      sortName = '', sortOrder = 'desc',
    } = req.query || {};
    let where = '1=1';
    const params: any[] = [];
    if (status !== undefined && status !== '') {
      where += ' AND A.status = ?';
      params.push(status);
    }
    if (oid) {
      where += ' AND A.oid = ?';
      params.push(oid);
    }
    if (aid) {
      where += ' AND A.aid = ?';
      params.push(aid);
    }
    if (type) {
      where += ' AND B.type = ?';
      params.push(type);
    }
    if (domain) {
      where += ` AND EXISTS (SELECT 1 FROM ${table('cert_domain')} CD WHERE CD.oid = A.oid AND CD.domain LIKE ? ESCAPE '!')`;
      params.push('%' + escapeLike(String(domain)) + '%');
    }
    if (remark) {
      where += ' AND A.remark = ?';
      params.push(remark);
    }
    const visibleCertAids = (await listVisibleAccounts('cert_account', req.user, ['id'])).map((a: any) => Number(a.id));
    if (!visibleCertAids.length) return { code: 0, total: 0, data: [] };
    const certAidPlaceholders = visibleCertAids.map(() => '?').join(',');
    where += ` AND A.aid IN (${certAidPlaceholders}) AND A.oid IN (SELECT id FROM ${table('cert_order')} WHERE aid = 0 OR aid IN (${certAidPlaceholders}))`;
    params.push(...visibleCertAids, ...visibleCertAids);
    const from = `FROM ${table('cert_deploy')} A
      LEFT JOIN ${table('cert_account')} B ON A.aid = B.id
      LEFT JOIN ${table('cert_order')} C ON A.oid = C.id
      LEFT JOIN ${table('cert_account')} D ON C.aid = D.id`;
    const total = (await queryOne(`SELECT COUNT(*) AS c ${from} WHERE ${where}`, params))?.c || 0;
    const statRow: any = await queryOne(
      `SELECT SUM(CASE WHEN A.active = 1 THEN 1 ELSE 0 END) AS active,
              SUM(CASE WHEN A.status = 0 THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN A.status = 1 THEN 1 ELSE 0 END) AS deployed,
              SUM(CASE WHEN A.status < 0 THEN 1 ELSE 0 END) AS failed,
              MAX(A.lasttime) AS last_time
         ${from} WHERE ${where}`,
      params,
    );
    const sortMap: Record<string, string> = {
      id: 'A.id', typename: 'B.type', remark: 'A.remark', active: 'A.active',
      lasttime: 'A.lasttime', status: 'A.status',
    };
    const sortKey = hasOwn(sortMap, String(sortName)) ? sortMap[String(sortName)] : 'A.id';
    const sortDir = String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const rows = await query(
      `SELECT A.*, B.type, B.remark AS aremark, B.name AS aname, C.aid AS certaid, D.type AS certtype ${from}
        WHERE ${where} ORDER BY ${sortKey} ${sortDir} LIMIT ? OFFSET ?`,
      [...params, clampLimit(limit, 20), clampOffset(offset)],
    );
    const list = [];
    const oidDomains = await fetchDomainMap(rows.map((r: any) => r.oid));
    for (const r of rows) {
      list.push({
        id: r.id,
        aid: r.aid,
        oid: r.oid,
        type: r.type,
        typename: r.type ? deployConfig[r.type]?.name || '' : '',
        icon: r.type ? deployConfig[r.type]?.icon || '' : '',
        aname: r.aname,
        aremark: r.aremark,
        certaid: r.certaid,
        certtype: r.certtype,
        certtypename: r.certtype ? certConfig[r.certtype]?.name || '' : '手动续期',
        // 回显掩码，编辑保存时后端按掩码保留原密钥
        config: maskConfig(decryptConfig(r.config)),
        remark: r.remark,
        status: r.status,
        active: r.active,
        error: r.error,
        lasttime: r.lasttime,
        addtime: r.addtime,
        domains: oidDomains.get(r.oid) || [],
      });
    }
    return {
      code: 0,
      total,
      data: list,
      stats: {
        active: Number(statRow?.active || 0),
        pending: Number(statRow?.pending || 0),
        deployed: Number(statRow?.deployed || 0),
        failed: Number(statRow?.failed || 0),
        last_time: statRow?.last_time || null,
      },
    };
  });

  app.post('/api/deploy/tasks', auth, async (req: any, reply: any) => {
    const { aid, oid, config, remark } = req.body || {};
    if (!aid || !oid || !config) return { code: -1, msg: '必填参数不能为空' };
    const deployAcct = await getVisibleAccount('cert_account', Number(aid), req.user);
    if (!deployAcct) return reply.code(404).send({ code: -1, msg: '证书账户不存在' });
    if (Number(deployAcct.deploy) !== 1) return { code: -1, msg: '该账户不是自动部署账户，不能用于部署任务' };
    const daMeta: any = await queryOne(`SELECT status FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [Number(aid)]);
    if (daMeta && Number(daMeta.status) === 0) return { code: -1, msg: '部署账户已停用，先在部署账户页启用' };
    if (!(await canAccessCertOrder(oid, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    try {
      await assertDeployConfigAllowed(config);
    } catch (e: any) {
      return { code: -1, msg: '部署配置校验失败，' + e.message };
    }
    const ins: any = await query(
      `INSERT INTO ${table('cert_deploy')} (aid, oid, config, remark, addtime, status, active) VALUES (?, ?, ?, ?, NOW(), 0, 1)`,
      [aid, oid, encryptConfig(config), remark || ''],
    );
    audit(req, {
      targetType: 'deploy_task',
      targetId: ins?.insertId,
      summary: `新建部署任务 #${ins?.insertId || '-'}（证书 #${oid}）`,
      detail: { aid, oid },
    });
    return { code: 0, msg: '添加自动部署任务成功！' };
  });

  app.put('/api/deploy/tasks/:id', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    const { aid, oid, config, remark } = req.body || {};
    if (!aid || !oid || !config) return { code: -1, msg: '必填参数不能为空' };
    if (!(await canAccessDeployTask(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '部署任务不存在' });
    }
    const deployAcct = await getVisibleAccount('cert_account', Number(aid), req.user);
    if (!deployAcct) return reply.code(404).send({ code: -1, msg: '证书账户不存在' });
    if (Number(deployAcct.deploy) !== 1) return { code: -1, msg: '该账户不是自动部署账户，不能用于部署任务' };
    const daMeta: any = await queryOne(`SELECT status FROM ${table('deploy_account_meta')} WHERE acc_id = ?`, [Number(aid)]);
    if (daMeta && Number(daMeta.status) === 0) return { code: -1, msg: '部署账户已停用，先在部署账户页启用' };
    if (!(await canAccessCertOrder(oid, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    const row = await queryOne(`SELECT config FROM ${table('cert_deploy')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '任务不存在' };
    // 前端回显的是掩码，敏感字段保持不变
    const merged = mergeMaskedConfig(config, decryptConfig(row.config));
    try {
      await assertDeployConfigAllowed(merged);
    } catch (e: any) {
      return { code: -1, msg: '部署配置校验失败，' + e.message };
    }
    // 与部署 worker 共用 islock：正在上传/绑定证书时禁止修改目标，避免旧配置继续部署后覆盖新配置。
    const upd: any = await query(
      `UPDATE ${table('cert_deploy')} SET aid = ?, oid = ?, config = ?, remark = ? WHERE id = ? AND (islock = 0 OR islock IS NULL)`,
      [aid, oid, encryptConfig(merged), remark || '', id],
    );
    if (!upd || !upd.affectedRows) return { code: -1, msg: '任务正在部署中，请稍后再修改' };
    audit(req, {
      targetType: 'deploy_task',
      targetId: id,
      summary: `修改部署任务 #${id}`,
      detail: { aid, oid },
    });
    return { code: 0, msg: '修改自动部署任务成功！' };
  });

  app.delete('/api/deploy/tasks/:id', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessDeployTask(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '部署任务不存在' });
    }
    await query(`DELETE FROM ${table('cert_deploy')} WHERE id = ?`, [id]);
    audit(req, { targetType: 'deploy_task', targetId: id, summary: `删除部署任务 #${id}` });
    return { code: 0, msg: '删除成功' };
  });

  app.post('/api/deploy/tasks/:id/process', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessDeployTask(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '部署任务不存在' });
    }
    try {
      await new CertDeployService(id).process(true);
      certDeploySend(Number(id), true).catch(() => {});
      audit(req, { targetType: 'deploy_task', targetId: id, summary: `执行部署任务 #${id}：成功` });
      return { code: 0, msg: 'SSL证书部署任务执行成功！' };
    } catch (e: any) {
      certDeploySend(Number(id), false).catch(() => {});
      return { code: -1, msg: clientMessage(e, '证书部署失败') };
    }
  });

  app.post('/api/deploy/tasks/batch/process', auth, async (req: any, reply: any) => {
    const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids: number[] = [...new Set<number>(raw.map((x: any) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 100);
    if (!ids.length) return { code: -1, msg: '请选择部署任务' };
    for (const id of ids) {
      if (!(await canAccessDeployTask(id, req.user))) {
        return reply.code(404).send({ code: -1, msg: `部署任务 #${id} 不存在` });
      }
    }
    if (!hitRateLimit(`cert-batch:${req.user.uid}`, 10, 10 * 60_000)) return { code: -1, msg: '批量处理过于频繁，请稍后再试' };
    const jobId = await createJob(Number(req.user.uid), 'cert.deploy.process', ids.length, { ids });
    if (!jobId) return { code: -1, msg: '已有同类批量任务在执行，或后台任务已达并发上限，请稍后再试' };
    runJobInBackground(jobId, async (progress, signal) => {
      let done = 0;
      let failed = 0;
      const results: any[] = [];
      for (const id of ids) {
        if (signal.aborted) break;
        try {
          await new CertDeployService(id).process(true);
          if (signal.aborted) break;
          const row: any = await queryOne(`SELECT status, error FROM ${table('cert_deploy')} WHERE id = ?`, [id]);
          if (Number(row?.status) === 1) {
            certDeploySend(id, true).catch(() => undefined);
            await emitEvent('cert.deploy.success', { task_id: id });
            results.push({ id, ok: true });
          } else {
            failed += 1;
            certDeploySend(id, false).catch(() => undefined);
            const error = String(row?.error || '部署未完成');
            await emitEvent('cert.deploy.failed', { task_id: id, error });
            results.push({ id, ok: false, error });
          }
        } catch (e: any) {
          failed += 1;
          const error = clientMessage(e, '部署失败');
          certDeploySend(id, false).catch(() => undefined);
          await emitEvent('cert.deploy.failed', { task_id: id, error });
          results.push({ id, ok: false, error });
        }
        done += 1;
        await progress(done, failed, results);
      }
      return results;
    });
    audit(req, { targetType: 'job', targetId: jobId, summary: `批量执行 ${ids.length} 个部署任务`, detail: { ids } });
    return { code: 0, msg: '批量任务已启动', data: { job_id: jobId, total: ids.length } };
  });

  app.get('/api/deploy/tasks/:id/logs', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessDeployTask(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '部署任务不存在' });
    }
    const row: any = await queryOne(`SELECT processid, last_processid FROM ${table('cert_deploy')} WHERE id = ?`, [id]);
    const processid = safeProcessId(row?.processid) || safeProcessId(row?.last_processid);
    if (!processid) return { code: 0, data: '' };
    const file = join(LOG_DIR, processid + '.log');
    if (!existsSync(file)) return { code: 0, data: '' };
    const text = await readLogTail(file);
    return { code: 0, data: text };
  });

  app.post('/api/deploy/tasks/:id/reset', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessDeployTask(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '部署任务不存在' });
    }
    try {
      await new CertDeployService(id).reset();
      audit(req, { targetType: 'deploy_task', targetId: id, summary: `重置部署任务 #${id}` });
      return { code: 0, msg: '重置成功' };
    } catch (e: any) {
      return { code: -1, msg: clientMessage(e, '重置失败') };
    }
  });

  app.post('/api/deploy/tasks/:id/setactive', auth, async (req: any, reply: any) => {
    const { id } = req.params as any;
    if (!(await canAccessDeployTask(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '部署任务不存在' });
    }
    const { active } = req.body || {};
    await query(`UPDATE ${table('cert_deploy')} SET active = ? WHERE id = ?`, [active ? 1 : 0, id]);
    audit(req, {
      targetType: 'deploy_task',
      targetId: id,
      summary: `${active ? '启用' : '停用'}部署任务 #${id}`,
    });
    return { code: 0, msg: '操作成功' };
  });

  app.post('/api/cert/order', async (req: any, reply: any) => {
    const auth = await legacyApiAuth(req);
    if (!auth.ok) {
      if (auth.status === 404) return reply.code(404).send(auth.msg);
      return reply.code(auth.status).send({ code: -1, msg: auth.msg });
    }
    if (!checkLevel(req.user, 2)) return { code: -1, msg: '无权限' };
    // 该接口返回明文私钥，绝不能被"截获的旧版请求"重放调用：只接受绑定请求路径与 nonce 的 v2 签名
    if (auth.scheme !== 'v2') {
      return reply.code(403).send({ code: -1, msg: '该接口要求 v2 签名（sign2 + nonce），旧版签名已拒绝' });
    }
    const id = Number(auth.body.id);
    if (!Number.isInteger(id) || id <= 0) return { code: -1, msg: '证书订单不存在' };
    // 与其他订单读接口保持一致：私有证书账户只对所有者可见
    if (!(await canAccessCertOrder(id, req.user))) {
      return reply.code(404).send({ code: -1, msg: '证书订单不存在' });
    }
    const row: any = await queryOne(`SELECT * FROM ${table('cert_order')} WHERE id = ?`, [id]);
    if (!row) return { code: -1, msg: '证书订单不存在' };
    // 旧版 API 同样可以导出明文私钥，必须与 UI 路径一致做二次确认，避免长期 apikey 泄露直接拖走私钥。
    const pwErr = await requireLoginPassword(Number(req.user.uid), auth.body.password, req, 'cert.privatekey');
    if (pwErr) return reply.code(400).send({ code: -1, msg: pwErr });
    // PFX 口令由调用方指定且不得为空，避免用固定弱口令导出等同于无口令的 PKCS#12
    const pfxPass = String(auth.body.pfx_pass ?? '').trim();
    if (pfxPass.length < 8) {
      return reply.code(400).send({ code: -1, msg: '请通过 pfx_pass 提供至少 8 位的 PFX 口令' });
    }
    const privateKey = readStoredPrivateKey(row.privatekey);
    if (privateKey === null) return reply.code(400).send({ code: -1, msg: '私钥解密失败，请重新保存证书' });
    let pfx: string | null = null;
    if (row.fullchain && privateKey) {
      try {
        pfx = (await buildPfx(row.fullchain, privateKey, pfxPass)).toString('base64');
      } catch {
        pfx = null;
      }
    }
    const domains = await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ? ORDER BY sort ASC`, [id]);
    audit(req, { targetType: 'cert_order', targetId: id, targetName: domains.map((d: any) => d.domain).join(','), summary: `旧版API获取证书 #${id}` });
    return {
      code: 0,
      data: {
        id: row.id,
        crt: row.fullchain,
        key: privateKey,
        pfx,
        issuetime: row.issuetime,
        expiretime: row.expiretime,
        domains: domains.map((d: any) => d.domain),
      },
    };
  });

  const SETTINGS_KEYS = ['cert_renewdays', 'deploy_hour_start', 'deploy_hour_end', 'cdn_cert_aid', 'cert_notice_mail', 'cert_notice_wxtpl', 'cert_notice_tgbot', 'cert_notice_qqbot', 'cert_notice_webhook', 'cert_notice_custom_webhook'];

  app.get('/api/cert/settings', auth, async () => {
    const data: Record<string, string | null> = {};
    for (const k of SETTINGS_KEYS) data[k] = await configGet(k, '');
    return { code: 0, data };
  });

  app.post('/api/cert/settings', auth, async (req: any) => {
    const body = req.body || {};
    if ('cert_renewdays' in body) {
      const err = validateRenewDays(body.cert_renewdays);
      if (err) return { code: -1, msg: err };
    }
    for (const k of SETTINGS_KEYS) {
      if (k in body) await configSet(k, String(body[k] ?? ''));
    }
    return { code: 0, msg: '设置保存成功' };
  });
}
