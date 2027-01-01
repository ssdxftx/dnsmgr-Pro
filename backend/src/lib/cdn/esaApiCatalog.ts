import { readFileSync } from 'node:fs';

export interface EsaApiParam {
  name: string;
  type: string;
  required: boolean;
  desc?: string;
  example?: string;
  format?: string;
  enum?: string[];
  properties?: EsaApiParam[];
  items?: EsaApiParam[];
  itemsType?: string;
  itemsEnum?: string[];
}

export interface EsaApiAction {
  title: string;
  summary: string;
  method: string;
  methods?: string[];
  op: string;
  deprecated: boolean;
  path: string[];
  params: EsaApiParam[];
  responseFields: { name: string; type: string; desc?: string }[];
}

export interface EsaApiCatalog {
  version: string;
  generatedAt: string;
  directories: any[];
  actions: Record<string, EsaApiAction>;
}

/** 面向前端的精简接口元数据：只保留界面渲染与执行校验用到的字段 */
export interface EsaApiParamSlim {
  name: string;
  type: string;
  required: boolean;
  desc?: string;
  example?: string;
}

export interface EsaApiActionSlim {
  title: string;
  summary: string;
  method: string;
  op: string;
  deprecated: boolean;
  path: string[];
  params: EsaApiParamSlim[];
}

export interface EsaApiCatalogSlim {
  version: string;
  generatedAt: string;
  actions: Record<string, EsaApiActionSlim>;
}

const catalogUrl = new URL('./esaApiCatalog.json', import.meta.url);
export const ESA_API_CATALOG: EsaApiCatalog = JSON.parse(readFileSync(catalogUrl, 'utf8'));

export function getEsaApi(action: string): EsaApiAction | null {
  return ESA_API_CATALOG.actions[String(action || '').trim()] || null;
}

let catalogSlim: EsaApiCatalogSlim | null = null;

/**
 * 前端控制台只需要 params 的 name/type/required/desc/example 与动作的基础信息，
 * 原目录里的 responseFields、directories 以及参数子结构（enum/format/properties/items…）
 * 占了约 40% 的响应体积且界面从未使用，按需裁剪后再下发。
 */
export function getEsaCatalogSlim(): EsaApiCatalogSlim {
  if (catalogSlim) return catalogSlim;
  const actions: Record<string, EsaApiActionSlim> = {};
  for (const [key, a] of Object.entries(ESA_API_CATALOG.actions)) {
    actions[key] = {
      title: a.title,
      summary: a.summary,
      method: a.method,
      op: a.op,
      deprecated: a.deprecated,
      path: a.path,
      params: (a.params || []).map((p) => {
        const slim: EsaApiParamSlim = { name: p.name, type: p.type, required: p.required };
        if (p.desc) slim.desc = p.desc;
        if (p.example !== undefined && p.example !== '') slim.example = p.example;
        return slim;
      }),
    };
  }
  catalogSlim = { version: ESA_API_CATALOG.version, generatedAt: ESA_API_CATALOG.generatedAt, actions };
  return catalogSlim;
}

/** 返回缺失的必填参数名（SiteId 由站点上下文注入时跳过） */
export function missingEsaApiParams(meta: EsaApiAction, params: Record<string, any>, skip: string[] = []): string[] {
  const skipSet = new Set(skip);
  return meta.params
    .filter((p) => p.required && !skipSet.has(p.name))
    .filter((p) => {
      const v = params[p.name];
      return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
    })
    .map((p) => p.name);
}

/** 把表单里的空字符串清理掉，避免可选参数被当成空值发送 */
export function cleanEsaApiParams(params: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    out[k] = v;
  }
  return out;
}
