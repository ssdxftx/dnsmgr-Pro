// 定时探测：让「连续失败」这件事真的会发生。
// 没有这一环，凭据中心的探测结果永远停在「上次有人手点」的那一刻——
// 而钥匙失效恰恰发生在没人的夜里。

import { query, table } from '../../db.js';
import { readAccountConfig } from '../secret.js';
import { findAnyVaultDekForUser } from '../vault/service.js';
import { probeWithRetry } from './probe.js';

const NORMAL_GAP_MIN = 360;
const FAIL_GAP_MIN = 60;
const MAX_FAIL_GAP_MIN = 240;

interface Candidate {
  key: string;
  source: 'dns' | 'cdn' | 'cert';
  id: number;
  type: string;
  config: string;
  visibility: string;
  ownerUid: number;
  lastMs: number;
  fails: number;
}

const TABLES: Array<['dns' | 'cdn' | 'cert', 'account' | 'cdn_account' | 'cert_account']> = [
  ['dns', 'account'],
  ['cdn', 'cdn_account'],
  ['cert', 'cert_account'],
];

function dueGapMin(fails: number): number {
  if (!fails) return NORMAL_GAP_MIN;
  // 指数退避：连续失败时别一轮轮地刷厂商接口，那只会把「限流」变成「封号」
  return Math.min(FAIL_GAP_MIN * 2 ** Math.max(0, fails - 1), MAX_FAIL_GAP_MIN);
}

/**
 * 一轮探测。返回实际探测数与跳过数。
 * 跳过不写库：拿不到私有账户的 DEK 是「我们没法测」，不是「钥匙坏了」。
 */
export async function probeDueCredentials(limit = 6): Promise<{ checked: number; skipped: number; failed: number }> {
  const [metaRows, probeRows] = await Promise.all([
    query<any>(`SELECT cred_key, disabled, exempt FROM ${table('cred_meta')}`),
    query<any>(`SELECT cred_key, ok, fails, checked_at FROM ${table('cred_probe')}`),
  ]);
  const metaByKey = new Map<string, any>();
  for (const m of metaRows) metaByKey.set(String(m.cred_key), m);
  const probeByKey = new Map<string, any>();
  for (const p of probeRows) probeByKey.set(String(p.cred_key), p);

  const candidates: Candidate[] = [];
  for (const [source, t] of TABLES) {
    let rows: any[] = [];
    try {
      rows = await query<any>(`SELECT id, type, config, visibility, owner_uid FROM ${table(t)}`);
    } catch {
      continue;
    }
    for (const r of rows) {
      const key = `${source}:${Number(r.id)}`;
      const meta = metaByKey.get(key);
      if (meta && Number(meta.disabled) === 1) continue;
      if (meta && String(meta.exempt || '').trim()) continue;
      const p = probeByKey.get(key);
      const lastMs = p?.checked_at ? new Date(String(p.checked_at).replace(' ', 'T')).getTime() : 0;
      candidates.push({
        key,
        source,
        id: Number(r.id),
        type: String(r.type || ''),
        config: String(r.config || ''),
        visibility: String(r.visibility || 'shared'),
        ownerUid: Number(r.owner_uid || 0),
        lastMs: Number.isFinite(lastMs) ? lastMs : 0,
        fails: Number(p?.fails || 0),
      });
    }
  }

  const now = Date.now();
  const due = candidates
    .filter((c) => !c.lastMs || now - c.lastMs >= dueGapMin(c.fails) * 60_000)
    // 从未探测的排最前：新账户接进来，人最想知道它到底通不通
    .sort((a, b) => a.lastMs - b.lastMs)
    .slice(0, Math.max(1, limit));

  let checked = 0;
  let skipped = 0;
  let failed = 0;

  for (const c of due) {
    const dek = c.visibility === 'private' ? await findAnyVaultDekForUser(c.ownerUid) : null;
    const { config, state } = readAccountConfig(c.config, dek);
    if (state === 'locked') {
      skipped += 1;
      continue;
    }
    if (state !== 'ok') {
      // 密文坏了：这不是厂商的问题，直接记一次 auth 级失败会误导人，标成 unknown 并写明原因
      await query(
        `INSERT INTO ${table('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
         VALUES (?, 0, 'unknown', 'CONFIG_BROKEN', '本地凭据解不开（可能换过主密钥）', 0, ?, NOW())
         ON DUPLICATE KEY UPDATE ok = 0, error_type = VALUES(error_type), error_code = VALUES(error_code),
           error_text = VALUES(error_text), cost_ms = VALUES(cost_ms), fails = VALUES(fails), checked_at = NOW()`,
        [c.key, c.fails + 1],
      );
      await query(
        `INSERT INTO ${table('cred_probe_log')} (cred_key, ok, error_type, cost_ms, checked_at) VALUES (?, 0, 'unknown', 0, NOW())`,
        [c.key],
      );
      checked += 1;
      failed += 1;
      continue;
    }

    const r = await probeWithRetry(c.source, c.type, config);
    if (r.error?.type === 'unsupported') {
      // 不写 cred_probe：把「不支持探测」记成「正常」，等于给一个没人看过的账户盖合格章
      skipped += 1;
      continue;
    }

    const fails = r.ok ? 0 : c.fails + 1;
    await query(
      `INSERT INTO ${table('cred_probe')} (cred_key, ok, error_type, error_code, error_text, cost_ms, fails, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE ok = VALUES(ok), error_type = VALUES(error_type), error_code = VALUES(error_code),
         error_text = VALUES(error_text), cost_ms = VALUES(cost_ms), fails = VALUES(fails), checked_at = NOW()`,
      [c.key, r.ok ? 1 : 0, r.error?.type || '', r.error?.code || '', r.error?.text || '', r.ms, fails],
    );
    await query(
      `INSERT INTO ${table('cred_probe_log')} (cred_key, ok, error_type, cost_ms, checked_at) VALUES (?, ?, ?, ?, NOW())`,
      [c.key, r.ok ? 1 : 0, r.error?.type || '', r.ms],
    );
    checked += 1;
    if (!r.ok) failed += 1;
  }

  return { checked, skipped, failed };
}

/** 清理过期回滚副本：留着一把已经不该用的旧钥匙，本身就是风险 */
export async function cleanExpiredRollbacks(): Promise<void> {
  await query(`DELETE FROM ${table('cred_rollback')} WHERE expire_at IS NOT NULL AND expire_at < NOW()`);
}
