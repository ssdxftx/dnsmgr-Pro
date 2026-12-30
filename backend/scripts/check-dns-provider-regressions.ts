// DNS provider 回归：GoEdge 线路查询参数、Cloudflare URI 更新保留 priority/weight。

import { CloudflareDns } from '../src/lib/dns/providers/cloudflare.js';
import { GoEdgeDns } from '../src/lib/dns/providers/goedge.js';

function assert(condition: any, message: string): asserts condition {
  if (!condition) {
    console.error('失败：' + message);
    process.exit(1);
  }
  console.log('通过：' + message);
}

// ---------------- GoEdge：findAllNSRoutes 必须传空对象 ----------------
const goedge = new GoEdgeDns({
  base_url: 'http://goedge.test',
  accessKeyId: 'ak',
  accessKey: 'sk',
  type: 'admin',
  nsClusterId: 9,
  domainid: '42',
  domain: 'example.com',
});
const goedgeCalls: Array<{ path: string; payload: Record<string, any> }> = [];
(goedge as any).request = async (path: string, payload: Record<string, any>) => {
  goedgeCalls.push({ path, payload });
  if (path === '/NSRouteService/findAllNSRoutes') {
    return { nsRoutes: [{ code: 'id:48', name: '自定义线路' }] };
  }
  return { nsRoutes: [] };
};
const goedgeLines = await goedge.getRecordLine();
assert(goedgeLines && goedgeLines['自定义线路'] === 'id:48', 'GoEdge 自定义线路能进入线路 Map');
const routeCall = goedgeCalls.find((call) => call.path === '/NSRouteService/findAllNSRoutes');
assert(routeCall && Object.keys(routeCall.payload).length === 0, 'GoEdge findAllNSRoutes 传空对象');

// ---------------- Cloudflare：URI 只改目标时保留现有 priority/weight ----------------
const cloudflare = new CloudflareDns({
  domain: 'example.com',
  domainid: 'zone-1',
  apikey: 'test-token',
  email: '',
  auth: 1,
});
const rawUriRecord = {
  id: 'rec-uri-1',
  type: 'URI',
  name: 'example.com',
  content: '',
  data: { priority: 20, weight: 5, target: 'https://example.com/a' },
  proxied: false,
  ttl: 600,
  comment: null,
  modified_on: '2026-12-30T00:00:00Z',
};
let patchBody: Record<string, any> | null = null;
(cloudflare as any).send = async (method: string, _path: string, _params?: any, body?: Record<string, any>) => {
  if (method === 'PATCH') {
    patchBody = body || null;
    return { result: { id: rawUriRecord.id } };
  }
  if (method === 'GET') return { result: rawUriRecord };
  return false;
};

assert(
  await cloudflare.updateDomainRecord(
    rawUriRecord.id,
    '@',
    'REDIRECT_URL',
    'https://example.com/a',
    '0',
    600,
    1,
    0,
    null,
  ),
  'Cloudflare URI 更新成功',
);
assert(
  patchBody?.data?.priority === 20 && patchBody?.data?.weight === 5,
  'Cloudflare URI 仅改目标时保留 priority/weight',
);

patchBody = null;
assert(
  await cloudflare.updateDomainRecord(
    rawUriRecord.id,
    '@',
    'REDIRECT_URL',
    '30 7 https://example.com/b',
    '0',
    600,
    1,
    0,
    null,
  ),
  'Cloudflare URI 显式优先级/权重更新成功',
);
assert(
  patchBody?.data?.priority === 30 && patchBody?.data?.weight === 7,
  'Cloudflare URI 显式优先级/权重原样提交',
);
