// 失败分类：与前端 aurora/retries.ts 的 CLASS_RULES 保持同一套特征词。
// 前端用它做「试一条错误」的实时预览，后端重试引擎用它决定这条失败是否入队——
// 两边规则一致，预览才不是另一个故事。

export type FailClass = 'transient' | 'rate-limit' | 'auth' | 'not-ready' | 'config' | 'unreachable' | 'unknown';

export const FAIL_CLASSES: FailClass[] = ['transient', 'rate-limit', 'auth', 'not-ready', 'config', 'unreachable', 'unknown'];

interface Rule {
  cls: FailClass;
  weight: number;
  re: RegExp[];
}

const CLASS_RULES: Rule[] = [
  {
    cls: 'auth',
    weight: 10,
    re: [/401/, /403/, /unauthor/i, /forbidden/i, /accessdenied/i, /access denied/i, /invalidaccesskey/i, /signature/i, /签名/i, /无权/i, /未授权/i, /密钥.*(过期|失效|错误)/, /token.*(expired|invalid)/i],
  },
  {
    cls: 'rate-limit',
    weight: 9,
    re: [/429/, /too many requests/i, /rate.?limit/i, /throttl/i, /qps/i, /频率|限流|请求过快|请求过多/],
  },
  {
    cls: 'not-ready',
    weight: 8,
    re: [/nxdomain/i, /未生效/, /尚未签发/, /还没签发/, /证书.*(不存在|未就绪)/, /记录.*不存在/, /not\s*found.*dns/i, /dns.*(验证|校验).*(超时|失败|未通过)/],
  },
  {
    cls: 'unreachable',
    weight: 7,
    re: [/econnrefused/i, /connection refused/i, /连接被拒/, /源站.*(502|不可达|无响应)/, /节点.*(宕机|离线|不可达)/, /端口.*(不通|无响应)/],
  },
  {
    cls: 'transient',
    weight: 6,
    re: [/etimedout/i, /timeout/i, /超时/, /econnreset/i, /连接.*重置/, /\b50[234]\b/, /tls/i, /handshake/i, /握手/, /temporarily/i, /try again/i],
  },
  {
    cls: 'config',
    weight: 5,
    re: [/\b400\b/, /invalid[\s_-]*param(eter)?s?/i, /invalid[\s_-]*(argument|format)/i, /参数.*(非法|错误|不合法)/, /格式.*(错误|非法)/, /冲突/, /不支持/, /not supported/i, /validation/i],
  },
];

export interface Classification {
  cls: FailClass;
  hits: string[];
  confidence: 'high' | 'low';
}

export function classifyRetry(text: string): Classification {
  const s = String(text || '');
  let best: { cls: FailClass; hits: string[]; weight: number } | null = null;
  for (const rule of CLASS_RULES) {
    const hits: string[] = [];
    for (const re of rule.re) {
      const m = re.exec(s);
      if (m) hits.push(m[0]);
    }
    if (hits.length && (!best || rule.weight > best.weight || (rule.weight === best.weight && hits.length > best.hits.length))) {
      best = { cls: rule.cls, hits, weight: rule.weight };
    }
  }
  if (!best) return { cls: 'unknown', hits: [], confidence: 'low' };
  return {
    cls: best.cls,
    hits: [...new Set(best.hits)].slice(0, 3),
    confidence: best.hits.length >= 2 || best.weight >= 8 ? 'high' : 'low',
  };
}
