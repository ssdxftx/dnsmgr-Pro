/**
 * 字段驱动的表单描述：SchemaForm 只认识这些声明，不认识业务。
 * 任务参数、站点设置、证书申请都可以落到同一套描述上。
 */

export interface FieldOption {
  label: string;
  value: any;
  /** 选项右侧的补充说明，例如「需要泛域名」 */
  note?: string;
}

export type FieldType =
  | 'text'
  | 'password'
  | 'textarea'
  | 'number'
  | 'select'
  | 'seg'
  | 'radio'
  | 'checks'
  | 'switch'
  | 'time'
  | 'date'
  | 'datetime'
  | 'static';

export interface SchemaField {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  options?: FieldOption[];
  min?: number;
  max?: number;
  step?: number;
  rows?: number;
  /** 网格占位：1 = 半宽，2 = 整行 */
  span?: 1 | 2;
  disabled?: boolean;
  suffix?: string;
  /** 只读展示值（type = static 时使用） */
  text?: string;
  mono?: boolean;
  /** 条件显示：不满足时整行隐藏 */
  when?: (model: Record<string, any>) => boolean;
}

export function showField(f: SchemaField, model: Record<string, any>): boolean {
  return f.when ? f.when(model) : true;
}

/** 把 options 对象（后端 meta 里常见 { '0': '否', '1': '是' }）统一成数组 */
export function toOptions(raw: any): FieldOption[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((v, i) => (typeof v === 'object' && v !== null && 'label' in v ? v : { label: String(v), value: String(i) }));
  }
  return Object.entries(raw).map(([value, label]) => ({ label: String(label), value }));
}

/**
 * 时间输入归一化：只保留数字和冒号，并在纯数字时自动补冒号。
 * 手机上数字键盘没有冒号键，输入 0300 就应得到 03:00。
 */
export function normalizeTime(v: string) {
  let s = v.replace(/[^\d:]/g, '');
  if (!s.includes(':') && s.length >= 3) s = `${s.slice(0, 2)}:${s.slice(2)}`;
  return s.slice(0, 5);
}

/** HH:mm 是否合法 */
export function isTime(v: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '').trim());
}
