// 凭据中心的只读聚合：三张账户表拉平成「一把钥匙一行」。
// 关键取舍：这里不调厂商接口。18 个账户 × 每次刷新都打一遍厂商 API 必然被限流，
// 而且列表页要的是「上一次探测的结果」，不是「现在再测一次」。

import { query, table } from '../../db.js';
import { isSecretKey, readAccountConfig } from '../secret.js';
import { getDekForWrite } from '../vault/service.js';
import { listVisibleAccounts } from '../accounts/visibility.js';
import { listCdnAccountsForUser } from '../cdn/access.js';
import { todayStr, type CredKeyInput, type CredImpact } from './state.js';

const KEY_COLUMNS = ['id', 'type', 'name', 'config', 'addtime', 'visibility'];

/** 尾号：解密后取第一个密钥字段的末 4 位。解不开（保险库锁着）就给占位符 */
function tailOf(raw: string, dek: any): { tail: string; state: string } {
  try {
    const { config, state } = readAccountConfig(raw, dek);
    for (const [k, v] of Object.entries(config || {})) {
      if (isSecretKey(k) && typeof v === 'string' && v) return { tail: v.slice(-4), state };
    }
    return { tail: '····', state };
  } catch {
    return { tail: '····', state: 'error' };
  }
}

async function countMap(sql: string, params: any[] = []): Promise<Map<number, number>> {
  const rows = await query<any>(sql, params);
  const m = new Map<number, number>();
  for (const r of rows) m.set(Number(r.aid), Number(r.n || 0));
  return m;
}

export interface CredOverview {
  today: string;
  keys: CredKeyInput[];
  plans: Record<string, any>;
  history: Record<string, any[]>;
  /** 探测能力在真实后端只有部分厂商支持；为 false 时前端不该显示「失效」结论 */
  probesAvailable: boolean;
}

export async function buildCredOverview(user: any): Promise<CredOverview> {
  const today = todayStr();

  const [dnsRows, cdnRows, certRows] = await Promise.all([
    listVisibleAccounts('account', user, KEY_COLUMNS),
    listCdnAccountsForUser(user, KEY_COLUMNS),
    listVisibleAccounts('cert_account', user, [...KEY_COLUMNS, 'deploy']),
  ]);

  // deploy=1 的 cert_account 是「部署账户」，有自己的页面与接口（/api/deploy-accounts）；
  // 它们混进凭据中心会被算成证书账户，吊销页还会把它们当成解析/签发凭据去清密钥。
  const certCredRows = (certRows as any[]).filter((r: any) => Number(r.deploy || 0) !== 1);
  const visibleKeys = new Set<string>([
    ...dnsRows.map((r: any) => `dns:${Number(r.id)}`),
    ...cdnRows.map((r: any) => `cdn:${Number(r.id)}`),
    ...certCredRows.map((r: any) => `cert:${Number(r.id)}`),
  ]);
  const keyList = [...visibleKeys];
  const metaRows: any[] = [];
  const probeRows: any[] = [];
  const rotRows: any[] = [];
  const planRows: any[] = [];
  // IN 列表分块，避免大账户/多授权时超过 SQLite 参数上限
  for (let i = 0; i < keyList.length; i += 400) {
    const part = keyList.slice(i, i + 400);
    const placeholders = part.map(() => '?').join(',');
    const [m, p, r, pl] = await Promise.all([
      query<any>(`SELECT * FROM ${table('cred_meta')} WHERE cred_key IN (${placeholders})`, part),
      query<any>(`SELECT * FROM ${table('cred_probe')} WHERE cred_key IN (${placeholders})`, part),
      query<any>(
        `SELECT id, cred_key, old_tail, new_tail, ok, note, by_name, addtime
           FROM ${table('cred_rotation')} WHERE cred_key IN (${placeholders}) ORDER BY id DESC`,
        part,
      ),
      query<any>(`SELECT * FROM ${table('cred_plan')} WHERE cred_key IN (${placeholders})`, part),
    ]);
    metaRows.push(...m);
    probeRows.push(...p);
    rotRows.push(...r);
    planRows.push(...pl);
  }

  const dnsIds = dnsRows.map((r: any) => Number(r.id)).filter((n: number) => n > 0);
  const cdnIds = cdnRows.map((r: any) => Number(r.id)).filter((n: number) => n > 0);
  const certIds = certCredRows.map((r: any) => Number(r.id)).filter((n: number) => n > 0);
  const idsIn = (ids: number[]) => ids.map(() => '?').join(',');
  const [domCnt, siteCnt, certCnt] = await Promise.all([
    dnsIds.length
      ? countMap(`SELECT aid, COUNT(*) AS n FROM ${table('domain')} WHERE aid IN (${idsIn(dnsIds)}) GROUP BY aid`, dnsIds)
      : Promise.resolve(new Map<number, number>()),
    cdnIds.length
      ? countMap(`SELECT aid, COUNT(*) AS n FROM ${table('cdn_domain')} WHERE aid IN (${idsIn(cdnIds)}) GROUP BY aid`, cdnIds)
      : Promise.resolve(new Map<number, number>()),
    certIds.length
      ? countMap(`SELECT aid, COUNT(*) AS n FROM ${table('cert_order')} WHERE aid IN (${idsIn(certIds)}) GROUP BY aid`, certIds)
      : Promise.resolve(new Map<number, number>()),
  ]);

  // 保险库锁着就拿不到 dek：尾号与失效判定都退化成「未知」，但不该让整个列表失败
  let dek: any = null;
  try {
    dek = await getDekForWrite(Number(user?.uid || 0), String(user?.jti || ''));
  } catch {
    dek = null;
  }

  const metaByKey = new Map<string, any>();
  for (const m of metaRows) metaByKey.set(String(m.cred_key), m);
  const probeByKey = new Map<string, any>();
  for (const p of probeRows) probeByKey.set(String(p.cred_key), p);

  const build = (
    source: 'dns' | 'cdn' | 'cert',
    rows: any[],
    counter: Map<number, number>,
  ): CredKeyInput[] =>
    rows.map((r) => {
      const id = Number(r.id);
      const key = `${source}:${id}`;
      const meta = metaByKey.get(key) || {};
      const probe = probeByKey.get(key);
      const { tail } = tailOf(String(r.config || ''), dek);
      const impact: CredImpact = {
        domains: source === 'dns' ? Number(counter.get(id) || 0) : 0,
        sites: source === 'cdn' ? Number(counter.get(id) || 0) : 0,
        certs: source === 'cert' ? Number(counter.get(id) || 0) : 0,
      };
      return {
        key,
        source,
        id,
        name: String(r.name || ''),
        type: String(r.type || ''),
        tail: meta.tail ? String(meta.tail) : tail,
        createdAt: String(r.addtime || '').slice(0, 10) || today,
        rotatedAt: meta.rotated_at ? String(meta.rotated_at).slice(0, 10) : null,
        cycleDays: Number(meta.cycle_days || 0),
        owner: String(meta.owner || ''),
        scope: String(meta.scope || 'full'),
        impact,
        disabled: Number(meta.disabled || 0) === 1,
        failing: Boolean(probe) && Number(probe.ok) === 0,
        errorType: probe ? String(probe.error_type || '') : undefined,
        exempt: meta.exempt ? String(meta.exempt) : undefined,
        note: meta.note ? String(meta.note) : undefined,
      } as CredKeyInput;
    });

  const keys = [
    ...build('dns', dnsRows, domCnt),
    ...build('cdn', cdnRows, siteCnt),
    ...build('cert', certCredRows, certCnt),
  ];

  const plans: Record<string, any> = {};
  for (const p of planRows) {
    if (!visibleKeys.has(String(p.cred_key))) continue;
    plans[String(p.cred_key)] = {
      date: p.plan_date ? String(p.plan_date).slice(0, 10) : '',
      window: String(p.run_window || 'low'),
      mode: String(p.switch_mode || 'pair'),
      review: Number(p.review || 0) === 1,
    };
  }

  const history: Record<string, any[]> = {};
  for (const r of rotRows) {
    const k = String(r.cred_key);
    if (!visibleKeys.has(k)) continue;
    if (!history[k]) history[k] = [];
    if (history[k].length >= 12) continue;
    history[k].push({
      at: String(r.addtime || '').slice(0, 10),
      by: String(r.by_name || ''),
      oldTail: String(r.old_tail || ''),
      newTail: String(r.new_tail || ''),
      ok: Number(r.ok) === 1,
      note: String(r.note || ''),
    });
  }

  return {
    today,
    keys,
    plans,
    history,
    probesAvailable: probeRows.some((p: any) => visibleKeys.has(String(p.cred_key))),
  };
}
