/** SQLite / MySQL 里 datetime 字符串与本地时间之间的换算，P2 三个模块共用 */

export function parseSqlTime(v: any): number {
  if (!v) return 0;
  if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return 0;
  const d = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4] || 0),
    Number(m[5] || 0),
    Number(m[6] || 0),
  );
  return d.getTime();
}

export function sqlTime(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function dateStr(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function minAgo(v: any, now = Date.now()): number {
  const t = parseSqlTime(v);
  return t ? Math.max(0, Math.round((now - t) / 60000)) : 0;
}

export function parseJson<T = any>(v: any, fallback: T): T {
  if (v == null) return fallback;
  if (typeof v === 'object') return v as T;
  try {
    const out = JSON.parse(String(v));
    return out == null ? fallback : (out as T);
  } catch {
    return fallback;
  }
}

/** 值班日：每天 09:00 换班，09:00 之前仍算前一天 */
export function shiftDateOf(d: Date = new Date(), startHour = 9): Date {
  const out = new Date(d);
  out.setHours(startHour, 0, 0, 0);
  if (d.getHours() < startHour) out.setDate(out.getDate() - 1);
  return out;
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}
