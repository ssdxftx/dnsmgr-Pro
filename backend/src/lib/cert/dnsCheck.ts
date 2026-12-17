// 证书订单 DNS 验证：把订单里保存的挑战记录拆出来，逐条去公网 DNS 查，
// 告诉用户「差在哪一条、当前解析到的是什么」。
//
// 只读：不写库、不推进订单、不重新向 CA 提交。记录以 ACME 挑战生成时的 dnsList 为准，
// 匹配规则与 certDns.verifyDns 一致（小写、去尾部点，TXT 去掉外层引号）。

export interface DnsChallengeRecord {
  host: string;
  type: string;
  value: string;
  /** 挑战记录所属的域名（dnsList 的主键）与记录名，界面据此提示加在哪 */
  zone?: string;
  name?: string;
}

export interface DnsRecordCheck extends DnsChallengeRecord {
  /** 公网 DNS 实际返回的值（可能多条） */
  actual: string[];
  matched: boolean;
}

/** none：订单当前没有可检查的挑战记录（不在待验证状态、或还没走到 CA 下单） */
export type DnsCheckState = 'ok' | 'stale' | 'missing' | 'none';

export interface DnsCheckOutcome {
  state: DnsCheckState;
  records: DnsRecordCheck[];
  note: string;
}

export type DnsResolver = (host: string, type: string) => Promise<string[]>;

/** TXT 值可能带引号、CNAME 值可能带尾点：比较前统一归一 */
export function normalizeDnsValue(v: unknown): string {
  return String(v ?? '')
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\.+$/, '')
    .toLowerCase();
}

/** 把 cert_order.dns 解密后的结构（mainDomain → 记录数组）摊平成带完整主机名的列表 */
export function flattenDnsList(dnsList: Record<string, any> | null | undefined): DnsChallengeRecord[] {
  const out: DnsChallengeRecord[] = [];
  for (const [mainDomain, list] of Object.entries(dnsList || {})) {
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (!row || !row.name || row.value === undefined || row.value === null) continue;
      const type = String(row.type || 'TXT').toUpperCase();
      // CAA 不是验证记录，verifyDns 同样跳过
      if (type === 'CAA') continue;
      out.push({
        host: `${String(row.name)}.${mainDomain}`,
        type,
        value: String(row.value),
        zone: mainDomain,
        name: String(row.name),
      });
    }
  }
  return out;
}

/**
 * 逐条查询并判定：
 *   ok      全部记录都能查到且值一致
 *   stale   查到了记录但值与本次挑战不一致（常见是上次申请残留）
 *   missing 一条都查不到
 *   none    没有可检查的记录
 */
export async function checkDnsRecords(records: DnsChallengeRecord[], resolve: DnsResolver): Promise<DnsCheckOutcome> {
  if (!records.length) {
    return { state: 'none', records: [], note: '订单还没有可检查的 DNS 挑战记录，或当前不在等待 DNS 验证。' };
  }
  const checked: DnsRecordCheck[] = [];
  let missing = 0;
  let stale = 0;
  for (const rec of records) {
    let actual: string[] = [];
    try {
      actual = (await resolve(rec.host, rec.type)) || [];
    } catch {
      actual = [];
    }
    const wanted = normalizeDnsValue(rec.value);
    const matched = actual.some((v) => normalizeDnsValue(v) === wanted);
    if (!actual.length) missing++;
    else if (!matched) stale++;
    checked.push({ ...rec, actual, matched });
  }
  if (checked.every((r) => r.matched)) {
    return {
      state: 'ok',
      records: checked,
      note: '所有验证记录都已在公网 DNS 查到且值一致。签发由后台调度器继续推进，通常 1–3 分钟完成。',
    };
  }
  if (stale > 0) {
    return {
      state: 'stale',
      records: checked,
      note: '查到了记录，但值与本次申请不一致（可能是上一次申请残留）。改成上面的记录值，TTL 临时调小可加快生效。',
    };
  }
  return {
    state: 'missing',
    records: checked,
    note: '公网 DNS 还查不到这些记录。确认记录加在了正确的域名与主机记录下，稍等 TTL 生效后再查。',
  };
}
