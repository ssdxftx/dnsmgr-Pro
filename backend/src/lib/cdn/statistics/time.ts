/**
 * 统计时间统一按北京时间（UTC+8）切分与展示。
 * 之前用 `new Date(y, m, d)` / `getHours()` 依赖进程时区：容器里 TZ=Asia/Shanghai 没问题，
 * 但裸机部署若时区不同，按天分桶、标签与「今日」判断都会整体错位。
 */

export const BEIJING_OFFSET_MS = 8 * 3_600_000;

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 平移到北京时间墙钟，再用 UTC 字段读取，结果与进程时区无关 */
function wall(d: Date): Date {
  return new Date(d.getTime() + BEIJING_OFFSET_MS);
}

export function bjParts(d: Date): { y: number; mo: number; da: number; h: number; mi: number; s: number } {
  const w = wall(d);
  return {
    y: w.getUTCFullYear(),
    mo: w.getUTCMonth() + 1,
    da: w.getUTCDate(),
    h: w.getUTCHours(),
    mi: w.getUTCMinutes(),
    s: w.getUTCSeconds(),
  };
}

/** 北京时间当天 00:00 对应的真实时间点 */
export function startOfBjDay(d: Date): Date {
  const w = wall(d);
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()) - BEIJING_OFFSET_MS);
}

/** 北京时间当前整点对应的真实时间点 */
export function startOfBjHour(d: Date): Date {
  const w = wall(d);
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours()) - BEIJING_OFFSET_MS);
}

/** YYYY-MM-DD HH:mm:ss（北京时间），与数据库里 ts 字段的格式保持一致 */
export function fmtBj(d: Date): string {
  const p = bjParts(d);
  return `${p.y}-${pad(p.mo)}-${pad(p.da)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
}

/** MM-DD（北京时间），按天标签 */
export function labelBjDay(d: Date): string {
  const p = bjParts(d);
  return `${pad(p.mo)}-${pad(p.da)}`;
}

/** MM-DD HH:00（北京时间），按小时标签 */
export function labelBjHour(d: Date): string {
  const p = bjParts(d);
  return `${pad(p.mo)}-${pad(p.da)} ${pad(p.h)}:00`;
}

/** HH:mm（北京时间），5 分钟标签 */
export function labelBjMinute(d: Date): string {
  const p = bjParts(d);
  return `${pad(p.h)}:${pad(p.mi)}`;
}
