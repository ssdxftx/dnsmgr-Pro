import { query, queryOne } from '../db.js';

// 域名规范化列：优先使用迁移生成的 name_norm（可走索引），迁移失败时回退到表达式查询。
let available = false;

export function setDomainNormAvailable(value: boolean): void {
  available = value;
}

export function domainNameNorm(alias = ''): string {
  const col = alias ? `${alias}.name_norm` : 'name_norm';
  if (available) return col;
  const name = alias ? `${alias}.name` : 'name';
  return `LOWER(TRIM(TRAILING '.' FROM ${name}))`;
}

const NORM_COLUMN_ERROR = /name_norm|unknown column/i;

/** 把已经拼好的 SQL 中的 name_norm 列替换为等价表达式，供列在运行期失效时重试。 */
function fallbackDomainNormSql(sql: string): string {
  return sql
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)\.name_norm\b/g, "LOWER(TRIM(TRAILING '.' FROM $1.name))")
    .replace(/(?<![.\w])name_norm(?![.\w])/g, "LOWER(TRIM(TRAILING '.' FROM name))");
}

type Runner<T> = (sql: string, params?: any[]) => Promise<T>;

/**
 * 规范化列可能在运行期失效：例如从旧库恢复数据后 domain.name_norm 不再存在，
 * 而进程内的 available 标记仍为 true。查询报未知列时关闭标记并回退表达式重试一次，
 * 避免单个域名查询把整个页面打成 500。
 */
async function runWithDomainNormFallback<T>(run: Runner<T>, sql: string, params: any[] = []): Promise<T> {
  try {
    return await run(sql, params);
  } catch (e: any) {
    if (!NORM_COLUMN_ERROR.test(String(e?.message || e))) throw e;
    setDomainNormAvailable(false);
    console.warn(`[domains] 规范化列不可用，回退表达式查询：${e?.message || e}`);
    return run(fallbackDomainNormSql(sql), params);
  }
}

export function queryDomainNorm<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  return runWithDomainNormFallback((s, p) => query<T>(s, p), sql, params);
}

export function queryOneDomainNorm<T = any>(sql: string, params: any[] = []): Promise<T | undefined> {
  return runWithDomainNormFallback((s, p) => queryOne<T>(s, p), sql, params);
}

export function runDomainNorm<T>(run: Runner<T>, sql: string, params: any[] = []): Promise<T> {
  return runWithDomainNormFallback(run, sql, params);
}
