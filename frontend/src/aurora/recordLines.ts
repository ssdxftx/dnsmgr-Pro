export interface RecordLineOption {
  label: string;
  value: string;
}

/**
 * 后端 `/domains/:id/lines` 返回 `{ 展示名: 线路代码 }`；
 * 预览或旧接口可能是字符串数组 / 对象数组，这里统一归一为 `{ label, value }`。
 *
 * 线路代码用于提交与筛选（如 Cloudflare 的 `0` 仅 DNS / `1` 已代理），
 * 展示名只用于界面显示，两者不能混用。
 */
export function normalizeLines(raw: any): RecordLineOption[] {
  if (!raw) return [];
  const out: RecordLineOption[] = [];
  const seen = new Set<string>();
  const add = (label: any, value: any) => {
    const text = String(label ?? '').trim();
    if (!text) return;
    const code = value === null ? '' : value === undefined ? text : String(value);
    const key = `${text}\u0000${code}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ label: text, value: code });
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const label = item.label ?? item.name ?? item.Name ?? item.line ?? '';
        const value = item.value ?? item.key ?? item.code ?? item.id ?? label;
        add(label, value);
      } else {
        add(item, item);
      }
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [label, value] of Object.entries(raw)) add(label, value);
    return out;
  }
  add(raw, raw);
  return out;
}

/** 把线路代码翻译成展示名；线路表尚未加载时保留可读兜底。 */
export function lineLabelOf(lines: RecordLineOption[], code: string | null | undefined): string {
  const raw = code === null || code === undefined ? '' : String(code);
  const hit = lines.find((line) => line.value === raw);
  if (hit) return hit.label;
  if (!raw || raw === 'default' || raw === 'Default') return '默认';
  return raw;
}

/** 默认线路：优先用后端声明的 defaultLine，其次用线路表第一项。 */
export function pickDefaultLine(lines: RecordLineOption[], preferred: string): string {
  const want = preferred === null || preferred === undefined ? '' : String(preferred);
  if (lines.some((line) => line.value === want)) return want;
  return lines.length ? lines[0].value : want;
}

export function isDefaultLine(
  lines: RecordLineOption[],
  preferred: string,
  code: string | null | undefined,
): boolean {
  const raw = code === null || code === undefined ? '' : String(code);
  return raw === pickDefaultLine(lines, preferred);
}
