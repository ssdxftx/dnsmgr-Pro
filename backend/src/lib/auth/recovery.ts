// 恢复码：验证器丢了、手机换了，还能进得来。
//
// 在此之前，开了 TOTP 的账号一旦丢失验证器就永久锁在门外——页面上那 10 个码
// 是前端内置常量，抄下来也登不进去。这不是小问题：它把「开二次验证」变成
// 一件有风险的事，而二次验证恰恰是最该推荐用户打开的。
//
// 三条设计取舍：
//   1. 码用 10 位 Crockford Base32（50 bit），不是 6 位数字。它是长期有效、可离线
//      保存的凭据，必须靠熵而不是靠锁定来抗爆破。
//   2. 库里存 sha256，不存明文，也不用 bcrypt。bcrypt 是给低熵口令用的慢哈希；
//      恢复码本身高熵，用慢哈希只会让每次校验多花 1 秒（10 行全要试一遍）。
//   3. 一次性：用过立刻置 used_at。**不会**因为用掉一条就作废其余九条——
//      那是「怀疑码被看见」时的处置，不该由一次正常使用触发。要作废全部，
//      重新生成即可（旧批次先删后插）。

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { query, table } from '../../db.js';
import { fmtDateTime } from '../util.js';

export const CODE_COUNT = 10;
/** Crockford Base32：去掉 I / L / O / U，避免手抄时 0 与 O、1 与 I 分不清 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LEN = 10;
const GROUP = 5;

function randomCode(): string {
  const buf = randomBytes(LEN);
  let out = '';
  // 32 能整除 256，取模不引入偏置
  for (let i = 0; i < LEN; i++) out += ALPHABET[buf[i] % ALPHABET.length];
  return `${out.slice(0, GROUP)}-${out.slice(GROUP)}`;
}

/**
 * 归一化用户输入。
 *
 * 手抄一串随机字符时 0/O、1/I/L 必然混淆，所以按 Crockford 的规则折回去：
 * 这不是放宽校验，是承认输入通道不可靠。分隔符、空格、大小写一律吃掉。
 */
export function normalizeRecoveryCode(raw: any): string {
  const s = String(raw ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
  return s.replace(/O/g, '0').replace(/[IL]/g, '1');
}

/** 形状判断：10 位且全部落在字母表内。6 位纯数字的是 TOTP，不会被认成恢复码 */
export function isRecoveryCode(raw: any): boolean {
  const s = normalizeRecoveryCode(raw);
  if (s.length !== LEN) return false;
  for (const ch of s) if (!ALPHABET.includes(ch)) return false;
  return true;
}

function hashOf(uid: number, normalized: string): string {
  // 掺 uid：同一个码出现在两个账号下也不会互相命中，省掉一张 per-user salt 表
  return createHash('sha256').update(`recovery:${Number(uid)}:${normalized}`).digest('hex');
}

function equalHash(a: string, b: string): boolean {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  if (x.length !== y.length) return false;
  return timingSafeEqual(x, y);
}

export interface RecoveryStatus {
  total: number;
  remaining: number;
  used: number;
  /** 这一批是什么时候生成的，空表示没有码 */
  generatedAt: string;
  lastUsedAt: string;
  /** 剩余太少时前端要提示；0 表示用完，必须重新生成 */
  warn: boolean;
}

export interface RecoveryItem {
  id: number;
  used: boolean;
  usedAt: string;
}

const EMPTY: RecoveryStatus = { total: 0, remaining: 0, used: 0, generatedAt: '', lastUsedAt: '', warn: false };

export async function readStatus(uid: number): Promise<{ status: RecoveryStatus; items: RecoveryItem[] }> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) return { status: { ...EMPTY }, items: [] };
  let rows: any[] = [];
  try {
    rows = await query<any>(
      `SELECT id, used_at, created_at FROM ${table('recovery_code')} WHERE uid = ? ORDER BY id`,
      [id],
    );
  } catch {
    // 表不在时报空，不抛：安全页的其他块还能正常显示
    return { status: { ...EMPTY }, items: [] };
  }
  if (!rows.length) return { status: { ...EMPTY }, items: [] };
  const items: RecoveryItem[] = rows.map((r) => ({
    id: Number(r.id),
    used: !!r.used_at,
    usedAt: String(r.used_at || '').slice(0, 16),
  }));
  const usedItems = items.filter((i) => i.used);
  const created = rows
    .map((r) => String(r.created_at || ''))
    .filter(Boolean)
    .sort()[0] || '';
  const remaining = items.length - usedItems.length;
  return {
    status: {
      total: items.length,
      remaining,
      used: usedItems.length,
      generatedAt: created.slice(0, 16),
      lastUsedAt: usedItems.map((i) => i.usedAt).sort().pop() || '',
      // 剩 2 条以内才提醒：每用一条少一条，用完就只剩验证器这一条路
      warn: remaining > 0 && remaining <= 2,
    },
    items,
  };
}

/**
 * 重新生成一批。
 *
 * 先删后插，顺序不能反：中途失败的结果必须是「没有码」，而不是「旧码还在、
 * 用户却以为手里拿的是新的」。宁可让用户重来一次，也不要让他带着一把
 * 已经不作数的码离开这个页面。
 */
export async function regenerate(uid: number): Promise<string[]> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) return [];
  const codes = Array.from({ length: CODE_COUNT }, () => randomCode());
  const now = fmtDateTime();
  await query(`DELETE FROM ${table('recovery_code')} WHERE uid = ?`, [id]);
  const params: any[] = [];
  const values = codes
    .map((c) => {
      params.push(id, hashOf(id, normalizeRecoveryCode(c)), now);
      return '(?, ?, NULL, ?)';
    })
    .join(', ');
  await query(
    `INSERT INTO ${table('recovery_code')} (uid, code_hash, used_at, created_at) VALUES ${values}`,
    params,
  );
  return codes;
}

export interface ConsumeResult {
  ok: boolean;
  reason: string;
  msg: string;
  remaining: number;
}

/**
 * 核销一条恢复码。
 *
 * 码空间是 50 bit，在线爆破不现实；但失败仍要计入 TOTP 的失败锁定——
 * 调用方负责，这里只回答「这个码对不对、是不是已经用过」。
 */
export async function consume(uid: number, raw: any): Promise<ConsumeResult> {
  const id = Number(uid);
  const norm = normalizeRecoveryCode(raw);
  if (!isRecoveryCode(norm)) {
    return { ok: false, reason: 'bad_format', msg: '恢复码格式不对，应为两组 5 位字符', remaining: -1 };
  }
  const rows = await query<any>(
    `SELECT id, code_hash, used_at FROM ${table('recovery_code')} WHERE uid = ?`,
    [id],
  ).catch(() => [] as any[]);
  const remainingOf = (list: any[]) => list.filter((r) => !r.used_at).length;
  if (!rows.length) {
    return { ok: false, reason: 'no_codes', msg: '这个账号没有恢复码，请用验证器登录后先生成', remaining: 0 };
  }
  const hash = hashOf(id, norm);
  let hit: any = null;
  for (const r of rows) if (equalHash(String(r.code_hash || ''), hash)) hit = r;
  if (!hit) {
    return { ok: false, reason: 'bad_code', msg: '恢复码不正确', remaining: remainingOf(rows) };
  }
  if (hit.used_at) {
    return { ok: false, reason: 'code_used', msg: '这个恢复码已经用过了', remaining: remainingOf(rows) };
  }
  const res: any = await query(
    `UPDATE ${table('recovery_code')} SET used_at = ? WHERE id = ? AND used_at IS NULL`,
    [fmtDateTime(), Number(hit.id)],
  );
  // 并发双花：两个请求同时拿同一张码。拿得到受影响行数就以它为准，
  // 拿不到（方言差异）时按串行处理——加锁成本比这条路径的价值高。
  const changed = Number(res?.affectedRows ?? res?.changes ?? 1);
  if (changed === 0) {
    return { ok: false, reason: 'code_used', msg: '这个恢复码已经用过了', remaining: remainingOf(rows) };
  }
  return { ok: true, reason: '', msg: '', remaining: remainingOf(rows) - 1 };
}

/** 作废全部。用户主动「全部作废」时用，与「重新生成」区别是不产生新码 */
export async function revokeAll(uid: number): Promise<number> {
  const id = Number(uid);
  if (!Number.isFinite(id) || id <= 0) return 0;
  const rows = await query<any>(
    `SELECT COUNT(*) AS c FROM ${table('recovery_code')} WHERE uid = ? AND used_at IS NULL`,
    [id],
  ).catch(() => [] as any[]);
  await query(`DELETE FROM ${table('recovery_code')} WHERE uid = ?`, [id]).catch(() => undefined);
  return Number(rows[0]?.c || 0);
}
