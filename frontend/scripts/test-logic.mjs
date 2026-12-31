#!/usr/bin/env node
/**
 * 纯逻辑单测（无测试框架、无浏览器）：
 * 挑的都是「错了用户会直接看到」的函数——旧地址翻译、定时计划的下一次执行时间、
 * 优选 IP 的状态判定、边缘任务的阶段推进。
 *
 * 这几块是页面的判断中枢，UI 只是把它们的结果画出来；这里断言一遍，
 * 就不用每次都靠截图去猜「为什么这条任务显示已暂停」。
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const modCache = new Map();

function load(rel) {
  if (modCache.has(rel)) return modCache.get(rel);
  const source = readFileSync(join(root, rel), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  // 先登记再执行：模块之间允许互相 import（credAlerts → credentials）
  modCache.set(rel, module.exports);
  const dir = dirname(rel);
  new Function('module', 'exports', 'require', code)(module, module.exports, (id) => {
    if (id.startsWith('.')) {
      let p = join(dir, id).replace(/\\/g, '/');
      if (!p.endsWith('.ts')) p += '.ts';
      return load(p);
    }
    // 图标只是组件占位：数据模型里引用它不影响逻辑断言，测试环境给空组件即可
    if (id === '@vicons/ionicons5') return new Proxy({}, { get: () => ({}) });
    throw new Error(`${rel} 不应包含运行时依赖：${id}`);
  });
  modCache.set(rel, module.exports);
  return module.exports;
}

let failed = 0;
let passed = 0;
const eq = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed += 1;
    return;
  }
  failed += 1;
  console.error(`✗ ${name}\n    实际 ${a}\n    期望 ${e}`);
};
const ok = (name, cond, detail = '') => {
  if (cond) {
    passed += 1;
    return;
  }
  failed += 1;
  console.error(`✗ ${name}${detail ? `（${detail}）` : ''}`);
};

/* ---------------- 1. 旧地址翻译：53 条一条都不能掉 ---------------- */
const { legacyTarget } = load('src/lib/v2map.ts');

const LEGACY = [
  ['/dashboard', '/v2/overview'],
  ['/my-accounts', '/v2/backup'],
  ['/my-backup', '/v2/backup'],
  ['/backup', '/v2/backup'],
  ['/domains', '/v2/domains'],
  ['/domains/101/records', '/v2/domains/101'],
  ['/domains/101/records/import', '/v2/domains/101/import'],
  ['/domains/101/weight', '/v2/domains/101'],
  ['/domains/101/alias', '/v2/domains/101'],
  ['/domains/101/recordlog', '/v2/domains/101'],
  ['/dns-accounts', '/v2/providers'],
  ['/cdn-accounts', '/v2/providers'],
  ['/cdn-domains', '/v2/cdn-domains'],
  ['/statistics', '/v2/analytics'],
  ['/statistics/province', '/v2/analytics'],
  ['/cache-refresh', '/v2/edge-tasks'],
  ['/preheat-tasks', '/v2/edge-tasks'],
  ['/dns-check', '/v2/probes'],
  ['/cdn-zones', '/v2/sites'],
  ['/cdn-accounts/5/esa-api', '/v2/providers'],
  ['/cdn-accounts/5/esa-console', '/v2/providers'],
  ['/cdn-zones/5/1000000001', '/v2/sites/1000000001'],
  ['/cf-rules', '/v2/site-rules'],
  ['/cdn-domains/12/setting', '/v2/cdn-domains'],
  ['/cloudflare/domains/12/hostnames', '/v2/sites'],
  ['/cloudflare/accounts/3/tunnels', '/v2/providers'],
  ['/expire-notice', '/v2/schedule'],
  ['/totp', '/v2/account/security'],
  ['/preferences', '/v2/preferences'],
  ['/cert-accounts', '/v2/certificates'],
  ['/cert-cname', '/v2/certificates'],
  ['/cert-orders', '/v2/certificates'],
  ['/cert-settings', '/v2/certificates'],
  ['/deploy-accounts', '/v2/deploy-accounts'],
  ['/deploy-tasks', '/v2/deploy'],
  ['/dm-overview', '/v2/probes'],
  ['/dm-tasks', '/v2/probes'],
  ['/dm-tasks/add', '/v2/probes'],
  ['/dm-tasks/7/edit', '/v2/probes'],
  ['/dm-tasks/7', '/v2/probes'],
  ['/optimize-tasks', '/v2/optimize'],
  ['/optimize-tasks/add', '/v2/optimize'],
  ['/optimize-tasks/3/edit', '/v2/optimize'],
  ['/optimize-settings', '/v2/optimize'],
  ['/schedule-tasks', '/v2/schedules'],
  ['/schedule-tasks/add', '/v2/schedules'],
  ['/schedule-tasks/9/edit', '/v2/schedules'],
  ['/system-settings', '/v2/settings'],
  ['/users', '/v2/users'],
  ['/mcp', '/v2/mcp'],
  ['/logs', '/v2/audit'],
  ['/about', '/v2/about'],
  ['/no-such-page', '/v2/overview'],
];
for (const [from, to] of LEGACY) {
  const r = legacyTarget(from);
  ok(`旧地址 ${from} → ${to}`, r.path === to, `实际 ${r.path}`);
}
// 带 query 的旧地址要把参数带过去，否则链到具体记录/站点就丢了
eq('旧地址带 query 保留参数', legacyTarget('/domains/101/records', { kw: 'www' }).query, { kw: 'www' });
eq('已在新版路径下不再二次翻译', legacyTarget('/v2/domains').path, '/v2/overview');

/* ---------------- 2. 定时变更：下一次执行时间 ---------------- */
const S = load('src/aurora/schedules.ts');
const base = new Date('2026-12-08T22:13:00');
const plan = (over) => ({
  id: 1, did: 1, rr: '@', domain: 'a.com', fqdn: 'a.com', recordId: 'a.com', line: '默认',
  ttl: 600, snapshot: '1.1.1.1', after: '2.2.2.2', action: 'modify', pattern: 'daily',
  time: '02:00', onceAt: null, active: true, remark: '', addtime: '',
  lastAt: 0, nextAt: 1790000000, retry: 0, recordinfoOk: true, ...over,
});

const daily = S.nextRunOf(plan({}), base);
// 用本地时间字段比较：CI 运行在 UTC，toISOString 会把 +08:00 的预期写成前一天
const p2 = (n) => String(n).padStart(2, '0');
const localText = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
eq('每天 02:00 从 22:13 起算 → 次日 02:00', localText(daily), '2026-12-09T02:00');

const atExactly = S.nextRunOf(plan({}), new Date('2026-12-09T02:00:00'));
ok('正好落在执行时刻要顺延到第二天', atExactly.getDate() === 10, `实际 ${atExactly.getDate()} 日`);

const once = S.nextRunOf(plan({ pattern: 'once', onceAt: '2026-12-08 23:43' }), base);
eq('单次计划按指定时刻（90 分钟后）', Math.round((once - base) / 60000), 90);
eq('单次计划没填时间返回 null', S.nextRunOf(plan({ pattern: 'once', onceAt: null }), base), null);

const weekly = S.nextRunOf(plan({ pattern: 'weekly', weekday: 1, time: '09:00' }), base);
ok('每周一 09:00 落点必须是周一', weekly.getDay() === 1, `实际周 ${weekly.getDay()}`);
ok('每周一必须晚于当前时刻', weekly > base);

eq('每天连续五次是连续五天', S.nextRunsOf(plan({}), 5, base).map((d) => d.getDate()), [9, 10, 11, 12, 13]);

// 同一条记录上两条计划相差 10 分钟 → 双方都要被标冲突
const conflict = S.conflictMap(
  [plan({ id: 1, time: '02:00' }), plan({ id: 2, time: '02:10' })],
  base,
);
ok('相差 10 分钟的两条计划互相冲突', conflict.has(1) && conflict.has(2));
ok('冲突提示里带分钟差', /10 分钟/.test(conflict.get(1)?.message || ''), conflict.get(1)?.message);

// 不同记录不算冲突
eq('不同域名不算冲突', S.conflictMap([plan({ id: 1, fqdn: 'a.com' }), plan({ id: 2, fqdn: 'b.com' })], base).size, 0);

const risks = S.riskOf(plan({ recordinfoOk: false }), new Map([[1, { message: '冲突' }]]));
eq('缺 Line/TTL + 时间冲突 → 两条高危', risks.filter((r) => r.state === 'danger').length, 2);
const same = S.riskOf(plan({ after: '1.1.1.1' }), new Map());
ok('目标值和提交时值一样要给 warn', same.some((r) => r.key === 'target' && r.state === 'warn'));

/* ---------------- 3. 优选 IP：按后端字段推导状态 ---------------- */
const O = load('src/aurora/optimize.ts');
const optTask = (over) => ({
  id: 1, did: 1, rr: '@', domain: 'a.com', fqdn: 'a.com', provider: 'cloudflare', mode: 'tri',
  ipKind: 'v4', ipRaw: 'v4', perLine: 2, ttl: 60, remark: '', active: true, status: 0,
  errmsg: '', addtime: '', updatetime: '', ...over,
});
eq('暂停优先于一切', O.stateOf(optTask({ active: false, status: 2 })), 'paused');
eq('status=2 是失败', O.stateOf(optTask({ status: 2 })), 'failed');
eq('status=1 是正常', O.stateOf(optTask({ status: 1 })), 'ok');
eq('status=0 是未执行', O.stateOf(optTask({})), 'idle');

const row = O.taskFromRow({ id: 7, did: 2, rr: 'cdn', domain: 'b.com', cdn_type: 4, type: 1, ip_type: 'v4,v6', recordnum: 3, ttl: 120, active: 0, status: 2, errmsg: 'x' });
eq('cdn_type=4 → EdgeOne', row.provider, 'edgeone');
eq('type=1 → 默认线路承载', row.mode, 'default');
eq('ip_type=v4,v6 → both', row.ipKind, 'both');
eq('fqdn 拼装：@ 根域名 / 子域名', [O.taskFromRow({ id: 1, rr: '@', domain: 'a.com' }).fqdn, O.taskFromRow({ id: 2, rr: 'www', domain: 'a.com' }).fqdn], ['a.com', 'www.a.com']);
eq('失败排最前', O.sortTasks([optTask({ id: 1, status: 1 }), optTask({ id: 2, status: 2 })])[0].id, 2);
eq('周期说人话', [O.fmtCycle(30), O.fmtCycle(120)], ['30 分钟', '2 小时']);
ok('数据源缺密钥要提醒', O.briefOf([optTask({ status: 1 })], { api: '0', key: '', proxy: '', min: 30 }).cta === '去设置');
ok('失败优先于缺密钥', O.briefOf([optTask({ status: 2, errmsg: '超时' })], { api: '0', key: '', proxy: '', min: 30 }).tone === 'danger');

/* ---------------- 4. 边缘任务：阶段推进 ---------------- */
const E = load('src/aurora/edge.ts');
const edgeTask = (over) => ({
  id: 1, kind: 'purge-url', target: 'https://a.com/x', site: 'a.com', provider: 'tencent_edgeone',
  status: 'done', total: 10, ok: 10, failed: 0, startMinAgo: 3, durSec: 40, by: 'ops',
  trigger: 'manual', nodes: 8, nodesDone: 8, ...over,
});
const stage = (t) => Object.fromEntries(E.stageOf(t).map((s) => [s.key, s.state]));

eq('排队中：排队是当前，下发还没开始', stage(edgeTask({ status: 'queued' })), {
  submit: 'done', queue: 'now', push: 'todo', live: 'todo',
});
eq('下发中：生效在跑', stage(edgeTask({ status: 'running', ok: 6 })), {
  submit: 'done', queue: 'done', push: 'done', live: 'now',
});
eq('全部失败：生效标红', stage(edgeTask({ status: 'failed', ok: 0 })), {
  submit: 'done', queue: 'done', push: 'done', live: 'bad',
});
eq('部分失败：生效是「部分」而不是失败', stage(edgeTask({ status: 'partial', ok: 7 }))['live'], 'part');
eq('没有可用节点时下发即报废', stage(edgeTask({ status: 'running', nodes: 0 }))['push'], 'bad');

/* ---------------- 5. 服务商账户：影响面、判断顺序、轮换窗口 ---------------- */
const P = load('src/aurora/providers.ts');

const src = {
  domains: [
    { id: 11, name: 'a.com', aid: 1, expiretime: '2027-01-01 00:00:00' },
    { id: 12, name: 'b.com', aid: 2 },
    { id: 13, name: 'c.com', aid: 1 },
  ],
  sites: [
    { id: 'zone-1', name: 'a.com', accountId: 1, providerName: '腾讯云 CDN', plan: '按流量' },
    { id: 'zone-2', name: 'b.com', accountId: 9 },
  ],
  certs: [
    { id: 5, aid: 1, domains: ['a.com', 'www.a.com'], typename: "Let's Encrypt" },
    { id: 6, aid: 2, domains: ['b.com'], typename: 'ZeroSSL' },
  ],
};
const imp = P.impactOf([{ source: 'dns', id: 1 }, { source: 'cdn', id: 1 }, { source: 'cert', id: 1 }], src);
eq('影响面：解析账户按 aid 关联 2 个域名', imp.domains.map((d) => d.name), ['a.com', 'c.com']);
eq('影响面：加速账户按 accountId 关联 1 个站点', imp.sites.map((d) => d.name), ['a.com']);
eq('影响面：证书账户按 aid 关联 1 张证书，副标题带域名数', [imp.certs.length, imp.certs[0].sub.includes('另含 1 个域名')], [1, true]);
eq('影响面合计', imp.total, 4);

// 同一站点同时命中 id 与名字时不能算两次
const dup = P.impactOf([{ source: 'cdn', id: 1 }, { source: 'cdn', id: 1 }], { domains: [], sites: src.sites, certs: [] });
eq('重复成员不会重复计数', dup.sites.length, 1);
eq('无依赖可以删', P.canRemove({ domains: [], sites: [], certs: [], total: 0 }), true);
eq('有依赖不能删', P.canRemove(imp), false);
ok('有依赖时的提示带数字', /4 项资源/.test(P.removeHint(imp)), P.removeHint(imp));

const detail = (over) => ({ health: { lastProbeMinAgo: 5, ok: true, fails: 0, ms: 120, error: null }, probes: [], rotation: null, vault: 'shared', ...over });
const empty = { domains: [], sites: [], certs: [], total: 0 };

eq('保险库锁定时，判断先于一切', P.verdictOf(detail({ vault: 'locked' }), imp).title, '保险库已锁定，无法读取凭据');
ok('凭据失效要说清影响面', /4 个资源|2 个域名/.test(P.verdictOf(detail({ health: { lastProbeMinAgo: 3, ok: false, fails: 3, error: { type: 'auth', code: '401', text: 'x' } } }), imp).sub));
eq('权限不足的结论不是「换钥匙」', P.verdictOf(detail({ health: { lastProbeMinAgo: 3, ok: false, fails: 2, error: { type: 'perm', text: '缺少只读权限' } } }), imp).title, '连接正常，但权限不足');
eq('网络问题只提醒重试', P.verdictOf(detail({ health: { lastProbeMinAgo: 3, ok: false, fails: 2, error: { type: 'net', text: '超时' } } }), imp).tone, 'warn');
eq('没有资源时不该说「在用」', P.verdictOf(detail({}), empty).tone, 'muted');
eq('正常态带上探测时间', P.verdictOf(detail({ health: { lastProbeMinAgo: 25, ok: true, fails: 0, ms: 88 } }), imp).title, '凭据正常 · 25 分钟前探测');

const r7 = P.rotationOf({ atMinAgo: 60, rollbackRemainMin: 7 * 1440, oldTail: 'aaaa', newTail: 'bbbb' });
eq('轮换窗口按天读', r7.remainText, '还能回滚 7 天');
eq('窗口内可以回滚', r7.canRollback, true);
eq('窗口过了就说成已销毁', P.rotationOf({ atMinAgo: 20000, rollbackRemainMin: 0, oldTail: 'a', newTail: 'b' }).text.includes('已销毁'), true);
eq('没轮换过返回 null', P.rotationOf(null), null);

/* ---------------- 6. 凭据轮换：日期、状态优先级、排期 ---------------- */
const C = load('src/aurora/credentials.ts');
const TODAY = '2026-12-08';

const ck = (over = {}) => ({
  key: 'x:1', source: 'dns', id: 1, name: 'x', type: 'aliyun', tail: 'aaaa',
  createdAt: '2024-01-01', rotatedAt: null, cycleDays: 365, owner: '陈默', scope: 'full',
  impact: { domains: 1, sites: 0, certs: 0 },
  ...over,
});

eq('今天', C.todayStr(new Date(2026, 11, 8)), '2026-12-08');
eq('跨年加天数', C.addDays('2026-12-30', 3), '2027-01-02');
eq('日期差', C.dayDiff('2026-12-01', '2026-12-08'), 7);
eq('计划日用接入日（没换过）', C.dueDayOf(ck({ createdAt: '2025-12-08', cycleDays: 365 })), '2026-12-08');
eq('换过之后按上次轮换算', C.dueDayOf(ck({ rotatedAt: '2026-06-08', cycleDays: 180 })), '2026-12-05');
eq('没设周期就没有计划日', C.dueDayOf(ck({ cycleDays: 0 })), null);

eq('停用优先于一切', C.stateOf(ck({ disabled: true, failing: true }), TODAY), 'off');
eq('豁免优先于失效', C.stateOf(ck({ exempt: '内网', failing: true }), TODAY), 'exempt');
eq('失效优先于超期', C.stateOf(ck({ failing: true, rotatedAt: '2024-01-01' }), TODAY), 'fail');
eq('超期 1 天也算超期', C.stateOf(ck({ rotatedAt: '2026-06-01', cycleDays: 180 }), TODAY), 'overdue');
eq('当天到期算即将到期', C.stateOf(ck({ rotatedAt: '2026-06-11', cycleDays: 180 }), TODAY), 'soon');
eq('14 天仍是即将到期', C.stateOf(ck({ rotatedAt: '2026-06-25', cycleDays: 180 }), TODAY), 'soon');
eq('15 天回到正常', C.stateOf(ck({ rotatedAt: '2026-06-26', cycleDays: 180 }), TODAY), 'ok');

eq('超期文案', C.leftTextOf(ck({ rotatedAt: '2026-06-01', cycleDays: 180 }), TODAY), '超期 10 天');
eq('当天到期文案', C.leftTextOf(ck({ rotatedAt: '2026-06-11', cycleDays: 180 }), TODAY), '今天到期');
eq('剩余文案', C.leftTextOf(ck({ rotatedAt: '2026-06-17', cycleDays: 180 }), TODAY), '还剩 6 天');
eq('未设轮换周期文案', C.leftTextOf(ck({ cycleDays: 0 }), TODAY), '未设轮换周期');
eq('年龄按天', C.ageTextOf(30), '30 天');
eq('年龄按年月', C.ageTextOf(400), '1 年 1 个月');

ok('失效永远排最前', C.urgencyOf(ck({ failing: true, impact: { domains: 0, sites: 0, certs: 0 } }), TODAY) > C.urgencyOf(ck({ rotatedAt: '2024-01-01', cycleDays: 30 }), TODAY));
ok('有资源的超期比没资源的超期更急', C.urgencyOf(ck({ rotatedAt: '2024-01-01', cycleDays: 30 }), TODAY) > C.urgencyOf(ck({ rotatedAt: '2024-01-01', cycleDays: 30, impact: { domains: 0, sites: 0, certs: 0 } }), TODAY));
ok('没资源的超期排在「没周期」之后', C.urgencyOf(ck({ rotatedAt: '2024-01-01', cycleDays: 30, impact: { domains: 0, sites: 0, certs: 0 } }), TODAY) < C.urgencyOf(ck({ cycleDays: 0 }), TODAY));

const q = C.queueOf([
  ck({ key: 'ok', rotatedAt: '2026-12-01', cycleDays: 365 }),
  ck({ key: 'off', disabled: true, failing: true }),
  ck({ key: 'ex', exempt: '内网', failing: true }),
  ck({ key: 'bad', failing: true }),
], TODAY);
eq('队列排除正常 / 停用 / 豁免', q.map((k) => k.key), ['bad']);

eq('月末冻结', C.frozenOf('2026-11-30'), '月末结算，不排变更');
eq('月初冻结', C.frozenOf('2026-12-01'), '月初报表，不排变更');
eq('跨年冻结', C.frozenOf('2026-12-26'), '跨年变更冻结');
eq('周末不排', C.frozenOf('2026-12-05'), '周末，只走值班');
eq('普通工作日可排', C.frozenOf('2026-12-08'), null);

const planKeys = [
  ck({ key: 'a', failing: true, impact: { domains: 2, sites: 0, certs: 0 } }),
  ck({ key: 'b', rotatedAt: '2024-06-01', cycleDays: 90, impact: { domains: 2, sites: 0, certs: 0 } }),
  ck({ key: 'c', rotatedAt: '2024-06-01', cycleDays: 90, impact: { domains: 2, sites: 0, certs: 0 } }),
  ck({ key: 'd', rotatedAt: '2024-06-01', cycleDays: 90, impact: { domains: 2, sites: 0, certs: 0 } }),
  ck({ key: 'ghost', rotatedAt: '2024-06-01', cycleDays: 90, impact: { domains: 0, sites: 0, certs: 0 } }),
];
const credPlan = C.planOf(planKeys, TODAY, 20);
eq('排期从明天开始，且失效的排第一个', [credPlan[0].date, credPlan[0].keys.map((k) => k.key)], ['2026-12-09', ['a', 'b']]);
eq('每天最多两把', credPlan[0].keys.length, 2);
eq('排期总条数（无资源的不排）', credPlan.reduce((n, d) => n + d.keys.length, 0), 4);
ok('排期不出现在周末或冻结日', credPlan.every((d) => !C.frozenOf(d.date)), JSON.stringify(credPlan.map((d) => d.date)));

const broad = C.broadKeys([
  ck({ key: 'big', scope: 'full', impact: { domains: 2, sites: 1, certs: 1 } }),
  ck({ key: 'ro', scope: 'readonly', impact: { domains: 5, sites: 0, certs: 0 } }),
  ck({ key: 'small', scope: 'full', impact: { domains: 1, sites: 0, certs: 0 } }),
]);
eq('权限过大只看全量 + 3 个资源', broad.map((k) => k.key), ['big']);

eq('已失效时结论先说失效', C.briefOf([ck({ failing: true })], TODAY).tone, 'danger');
ok('有超期时结论点名最久的那把', C.briefOf([
  ck({ name: 'A', rotatedAt: '2026-11-01', cycleDays: 90 }),
  ck({ name: 'B', rotatedAt: '2025-01-01', cycleDays: 90 }),
], TODAY).sub.includes('B'));

/* ---------------- 7. 应急吊销：步骤、可吊销判定、善后清单 ---------------- */
const R = load('src/aurora/revoke.ts');

eq('ACME 账号没有可吊销的密钥', R.revocableKey('letsencrypt'), false);
eq('自定义 ACME 也列出来但不让选', R.revocableKey('customacme'), false);
eq('云厂商账户可吊销', R.revocableKey('aliyun'), true);
const st = R.stepsOf();
eq('执行三步都是系统真做的事', st.map((x) => x.key), ['clear', 'disable', 'record']);
ok('每步都有动画时长', st.every((x) => x.ms > 0));
eq('总时长等于各步之和', R.totalMsOf(), st.reduce((n, x) => n + x.ms, 0));

const withRes = R.blindSpots('audit', { domains: 2, sites: 0, certs: 0 });
ok('有资源时提醒定时任务会失败', withRes.some((x) => x.includes('定时任务')));
ok('总会提醒厂商控制台的旧钥仍然有效', R.blindSpots('audit', { domains: 0, sites: 0, certs: 0 }).some((x) => x.includes('厂商控制台')));
ok('代码仓库泄露要提醒历史里的旧钥', R.blindSpots('repo', { domains: 0, sites: 0, certs: 0 }).some((x) => x.includes('仓库历史')));
const ac = R.aftercareOf('repo');
eq('善后七项（含去厂商控制台禁用旧钥）', ac.length, 7);
eq('禁用旧钥默认勾选', ac.find((x) => x.key === 'vendor').on, true);
eq('通知负责人的项默认勾选', ac.find((x) => x.key === 'owner').on, true);
eq('改 CI 变量默认不勾（要人去做）', ac.find((x) => x.key === 'ci').on, false);
eq('例行审计不必补工单', R.aftercareOf('audit').find((x) => x.key === 'ticket').on, false);

/* ---------------- 7b. 部署账户：字段对齐真实部署商 ---------------- */
const DA = load('src/aurora/deployAccounts.ts');
eq('支持的类型对应后端真实 provider', Object.keys(DA.TYPE_META).sort(), ['btpanel', 'qzyun', 's3storage', 'ssh']);
eq('宝塔字段用后端 url/key 而不是虚构 baseUrl/apiKey', DA.accountFields('btpanel').map((f) => f.key), ['url', 'key', 'proxy', 'expireAt']);
const sshF = DA.accountFields('ssh');
ok('SSH 密码/私钥按认证方式条件显示', typeof sshF.find((f) => f.key === 'password').when === 'function' && sshF.find((f) => f.key === 'password').when({ auth: '1' }) === false && sshF.find((f) => f.key === 'privatekey').when({ auth: '1' }) === true);
eq('SSH 轮换字段随认证方式变化', [DA.rotateFields('ssh', '1')[0].key, DA.rotateFields('ssh', '0')[0].key], ['privatekey', 'password']);
eq('未知类型有兜底元数据', DA.typeMeta('aliyun').name, 'aliyun');
const dacc = (o = {}) => ({ id: 1, type: 'btpanel', name: 'n', remark: '', owner: '', createdAt: '', status: 1, config: {}, expireAt: '', verifiedAt: null, verifyOk: false, rotateAt: null, tasks: [], history: [], ...o });
eq('目标地址显示面板 host（去协议）', DA.targetOf(dacc({ config: { url: 'https://panel.example.com:8888' } })), 'panel.example.com:8888');
eq('S3 目标显示 endpoint 与 region', DA.targetOf(dacc({ type: 's3storage', config: { endpoint: 's3.example.com', region: 'us-east-1' } })), 's3.example.com · us-east-1');
eq('到期日默认给 90 天后', DA.defaultExpireDate(new Date(2026, 11, 16)), '2027-03-16');
eq('停用优先于其他健康状态', DA.healthOf(dacc({ status: 0, expireAt: '2020-01-01' })), 'disabled');
eq('到期比验证失败更具体', DA.healthOf(dacc({ verifyOk: false, verifiedAt: '2026-01-01 00:00:00', expireAt: '2020-01-01' })), 'expired');

/* ---------------- 8. 凭据接进告警：口径、静默上限、排序 ---------------- */
const CA = load('src/aurora/credAlerts.ts');

const ckA = (over = {}) => ({
  key: 'dns:1', source: 'dns', id: 1, name: '阿里云主账号', type: 'aliyun', tail: 'Q7mK',
  createdAt: '2024-01-01', rotatedAt: null, cycleDays: 365, owner: '陈默', scope: 'full',
  impact: { domains: 2, sites: 0, certs: 0 },
  ...over,
});

const T8 = '2026-12-08';
const noLeak = {};

eq('401 是「凭据已失效」', CA.draftOf(ckA({ failing: true, errorType: 'auth' }), T8, noLeak).kind, 'failed');
eq('401 定级 P1', CA.draftOf(ckA({ failing: true, errorType: 'auth' }), T8, noLeak).sev, 'critical');
eq('403 不能也叫「凭据失效」', CA.draftOf(ckA({ failing: true, errorType: 'perm' }), T8, noLeak).kind, 'perm');
eq('403 只定 P2：换钥匙解决不了', CA.draftOf(ckA({ failing: true, errorType: 'perm' }), T8, noLeak).sev, 'major');
ok('403 的摘要点明轮换凭据无效', CA.draftOf(ckA({ failing: true, errorType: 'perm' }), T8, noLeak).summary.includes('轮换凭据无效'));

eq('停用的账户不报', CA.draftOf(ckA({ disabled: true, failing: true }), T8, noLeak), null);
eq('处置中优先于失效', CA.draftOf(ckA({ failing: true }), T8, { 'dns:1': { startMinAgo: 30 } }).kind, 'leaked');
eq('处置中定 P1', CA.draftOf(ckA(), T8, { 'dns:1': { startMinAgo: 30 } }).sev, 'critical');

eq('超期 29 天不报', CA.draftOf(ckA({ rotatedAt: '2025-11-09', cycleDays: 365 }), T8, noLeak), null);
eq('超期 30 天报出来', CA.draftOf(ckA({ rotatedAt: '2025-11-08', cycleDays: 365 }), T8, noLeak).kind, 'overdue');
eq('超期只是 P3', CA.draftOf(ckA({ rotatedAt: '2025-11-08', cycleDays: 365 }), T8, noLeak).sev, 'minor');
ok('超期摘要要说「还能用」', CA.draftOf(ckA({ rotatedAt: '2025-11-08', cycleDays: 365 }), T8, noLeak).summary.includes('仍可正常使用'));

eq('影响面只写非零项', CA.partsOf({ impact: { domains: 2, sites: 0, certs: 1 } }), '2 个域名 / 1 张证书');
eq('没资源时说清楚', CA.partsOf({ impact: { domains: 0, sites: 0, certs: 0 } }), '没有资源在用');

eq('泄露不许静默', CA.canSilenceCred('leaked', 15), false);
eq('失效最长 4 小时', CA.canSilenceCred('failed', 240), true);
eq('失效超 4 小时拒绝', CA.canSilenceCred('failed', 1440), false);
eq('超期可以静默到今天', CA.canSilenceCred('overdue', 1440), true);
ok('泄露的说明写「不允许」', CA.silenceCapText('leaked').includes('不允许'));
ok('失效的说明写「一个班次」', CA.silenceCapText('failed').includes('一个班次'));

eq('同一个 key 的编号稳定', CA.alertIdOf('dns:1'), CA.alertIdOf('dns:1'));
ok('不同 key 编号不同', CA.alertIdOf('dns:1') !== CA.alertIdOf('dns:2'));
ok('编号避开静态告警区间（701-799）', CA.alertIdOf('dns:1') > 3000);

const many = CA.buildCredAlerts(
  [
    ckA({ key: 'a', rotatedAt: '2025-11-28', cycleDays: 365 }),
    ckA({ key: 'b', failing: true, errorType: 'perm' }),
    ckA({ key: 'c', failing: true, errorType: 'auth' }),
    ckA({ key: 'd' }),
    ckA({ key: 'e', rotatedAt: '2025-01-01', cycleDays: 30 }),
  ],
  T8,
  { 'd': { startMinAgo: 20 } },
);
eq('排序：处置中 > 失效 > 权限 > 超期', many.map((x) => x.kind), ['leaked', 'failed', 'perm', 'overdue']);
eq('超期按天排，越久越前', many.filter((x) => x.kind === 'overdue').length, 1);
eq('不到 30 天的超期不占位', many.length, 4);

/* ---------------- 部署任务模型：状态与 show 表达式 ---------------- */
const D = load('src/aurora/deploy.ts');
const dTask = (over) => ({
  id: 1, oid: 2, aid: 3, type: 'btpanel', typename: '宝塔面板', config: {}, remark: '',
  status: 0, active: 1, domains: [], ...over,
});
eq('暂停优先于一切', D.stateOf(dTask({ active: 0, status: -1 })), 'paused');
eq('status=1 是已部署', D.stateOf(dTask({ status: 1 })), 'deployed');
eq('status<0 是失败', D.stateOf(dTask({ status: -1 })), 'failed');
eq('status=0 是待部署', D.stateOf(dTask({ status: 0 })), 'pending');
ok('show：带引号 &&', D.fieldVisible("product=='cdn'&&deploy_type==1", { product: 'cdn', deploy_type: '1' }));
ok('show：&& 条件不满足', !D.fieldVisible("product=='cdn'&&deploy_type==1", { product: 'cdn', deploy_type: '0' }));
ok('show：!= 与 &&', D.fieldVisible("product!='clb'&&product!='upload'", { product: 'cos' }));
ok('show：!= 命中则不显示', !D.fieldVisible("product!='clb'&&product!='upload'", { product: 'upload' }));
ok('show：|| 任一成立', D.fieldVisible("format=='pem'||uptype==0", { format: 'pfx', uptype: '0' }));
eq('radio 选项（对象）', D.fieldOptions({ options: { '0': '否', '1': '是' } }), [
  { value: '0', label: '否' }, { value: '1', label: '是' },
]);
eq('radio 选项（字符串数组按索引）', D.fieldOptions({ options: ['否', '是'] }), [
  { value: '0', label: '否' }, { value: '1', label: '是' },
]);
eq('select 选项（value/label 对象数组）', D.fieldOptions({ options: [{ value: 'cdn', label: 'CDN' }] }), [
  { value: 'cdn', label: 'CDN' },
]);

/* ---------------- 流量分析模型 ---------------- */
const A = load('src/aurora/analytics.ts');
const aw = A.statWindow('24h', new Date(2026, 11, 15, 12, 0, 0));
eq('统计时间窗口格式', [aw.startTime, aw.endTime], ['2026-12-14 12:00:00', '2026-12-15 12:00:00']);
const statDetail = {
  labels: ['a', 'b'], interval: 'hour', breakdowns: [],
  series: [
    { key: 'sc_2xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', values: [80, 100], summary: 180 },
    { key: 'sc_4xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', values: [10, 15], summary: 25 },
    { key: 'sc_5xx', group: 'status', unit: 'count', agg: 'sum', chart: 'bar', values: [0, 5], summary: 5 },
    { key: 'flux', group: 'traffic', unit: 'byte', agg: 'sum', chart: 'area', values: [100, null], summary: 100 },
  ],
  meta: { status: 'ok', dataUntil: '', delayMinutes: 5, cached: true, tookMs: 1 },
};
const sl = A.statusSlices(statDetail);
eq('响应码切片按 total 算占比', sl.map((x) => x.key), ['2xx', '4xx', '5xx']);
eq('2xx 占比', Number(sl[0].percent.toFixed(2)), 85.71);
eq('5xx 峰值下标', A.fivePeakIndex(statDetail), 1);
eq('序列汇总没有 null 就退回按 sum 算', A.seriesSummary(statDetail.series[3]), 100);
ok('有缺失值的序列仍算有数据', A.hasValue(statDetail.series[3]));
ok('全 null 序列不算有数据', !A.hasValue({ ...statDetail.series[3], values: [null, null], summary: null }));
eq('服务商 Flux 占比', A.providerShares([
  { route: 'a', basics: [{ key: 'flux', unit: 'byte', value: 75 }] },
  { route: 'b', basics: [{ key: 'flux', unit: 'byte', value: 25 }] },
]), { a: 75, b: 25 });
eq('无流量时占比为 null 不显示', A.providerShares([
  { route: 'a', basics: [{ key: 'flux', unit: 'byte', value: 0 }] },
])['a'], null);
eq('单位映射到图表口径', [A.chartUnit('byte'), A.chartUnit('bps'), A.chartUnit('ms')], ['bytes', 'bps', 'count']);

/* ---------------- 集成与 API 模型 ---------------- */
const IK = load('src/aurora/integrations.ts');
eq('模块表 21 项', IK.MODULES.length, 21);
eq('parseScope 全局只读', IK.parseScope('read').module, null);
eq('parseScope 模块读', [IK.parseScope('dns:read').module, IK.parseScope('dns:read').action], ['dns', 'read']);
eq('parseScope 裸模块等于全部', IK.parseScope('dns').action, '*');
eq('parseScope 模块通配', IK.parseScope('cdn:*').action, '*');
eq('scopeLabel 全权限', IK.scopeLabel('*'), '全部权限');
eq('scopeLabel 模块全部', IK.scopeLabel('dns:*'), '域名解析 · 全部');
eq('scopeLabel 模块读写', IK.scopeLabel('cdn:write'), 'CDN 与站点 · 读写');
eq('scopeLabel 全局读写', IK.scopeLabel('write'), '全部读写');
eq('scopeTone 全权限为危险', IK.scopeTone('*'), 'danger');
eq('scopeTone 写入为警告', IK.scopeTone('dns:write'), 'warn');
eq('scopeTone 只读为信息', IK.scopeTone('dns:read'), 'info');
eq('scopeHint 空作用域无提示', IK.scopeHint(['dns:read']), '');
ok('scopeHint 全权限提示', IK.scopeHint(['*']).includes('全部权限'));
ok('scopeHint 全局写提示', IK.scopeHint(['write']).includes('全部读写'));

const INOW = new Date(2026, 11, 15, 12, 0, 0).getTime();
const iKey = (over) => ({
  id: 1, uid: 1, name: 'k', key_prefix: 'dnsmgr_abc', scopes: ['dns:read'], ip_allowlist: [],
  active: 1, expires_at: null, last_used_at: null, last_used_ip: null,
  created_at: '2026-01-01 00:00:00', revoked_at: null, ...over,
});
eq('停用优先于过期', IK.keyState(iKey({ active: 0, expires_at: '2020-01-01 00:00:00' }), INOW), 'disabled');
eq('无过期时间是启用中', IK.keyState(iKey({}), INOW), 'active');
eq('60 天后到期仍是启用中', IK.keyState(iKey({ expires_at: '2027-02-13 23:59:59' }), INOW), 'active');
eq('20 天后到期是即将过期', IK.keyState(iKey({ expires_at: '2027-01-04 23:59:59' }), INOW), 'expiring');
eq('昨天过期为已过期', IK.keyState(iKey({ expires_at: '2026-12-14 23:59:59' }), INOW), 'expired');
eq('永不过期的文案', IK.expiryText(iKey({}), INOW), '永不过期');
eq('已过期文案', IK.expiryText(iKey({ expires_at: '2026-12-10 23:59:59' }), INOW), '已过期 5 天');
eq('即将到期文案', IK.expiryText(iKey({ expires_at: '2026-12-27 23:59:59' }), INOW), '12 天后到期');
ok('停用文案写停用日期', IK.expiryText(iKey({ active: 0, revoked_at: '2026-12-01 10:00:00' }), INOW).includes('停用于 2026-12-01'));
eq('maskPrefix 只露前缀', IK.maskPrefix('dnsmgr_abc'), 'dnsmgr_abc••••••••••');
eq('ago 从未使用', IK.ago(null, INOW), '从未使用');
eq('ago 分钟', IK.ago('2026-12-15 11:50:00', INOW), '10 分钟前');
eq('ago 小时', IK.ago('2026-12-15 09:00:00', INOW), '3 小时前');
eq('ago 天', IK.ago('2026-12-10 12:00:00', INOW), '5 天前');

const ikRows = [
  iKey({ id: 1, name: 'a', expires_at: '2026-12-25 23:59:59', last_used_at: '2026-12-15 11:00:00', last_used_ip: '1.1.1.1' }),
  iKey({ id: 2, name: 'b', expires_at: '2027-06-01 23:59:59', last_used_at: null }),
  iKey({ id: 3, name: 'c', active: 0, last_used_at: '2026-12-10 10:00:00' }),
  iKey({ id: 4, name: 'd', expires_at: '2026-12-01 23:59:59', last_used_at: '2026-12-15 11:30:00', last_used_ip: '2.2.2.2' }),
];
const ik = IK.kpiOf(ikRows, INOW);
eq('KPI：启用中含即将过期', ik.active, 2);
eq('KPI：30 天内到期', ik.expiring, 1);
eq('KPI：已过期', ik.expired, 1);
eq('KPI：已停用', ik.disabled, 1);
eq('KPI：从未使用只算启用中的', ik.neverUsed, 1);
eq('KPI：最近使用取最大时间', [ik.lastUsedAt, ik.lastUsedName, ik.lastUsedIp], ['2026-12-15 11:30:00', 'd', '2.2.2.2']);
eq('IP 列表拆分去重', IK.splitIps('1.1.1.1, 1.1.1.1' + String.fromCharCode(10) + '10.0.0.0/8；2.2.2.2'), ['1.1.1.1', '10.0.0.0/8', '2.2.2.2']);
eq('IP 列表回填换行', IK.joinIps(['1.1.1.1', '2.2.2.2']), '1.1.1.1\n2.2.2.2');
eq('日期输入截 10 位', IK.dateInput('2027-01-04 23:59:59'), '2027-01-04');
eq('加 90 天', IK.datePlusDays(90, new Date(2026, 11, 15)), '2027-03-15');

const dAll = IK.draftFromScopes(['*']);
eq('draft：全权限', [dAll.mode, IK.scopesFromDraft(dAll)], ['all', ['*']]);
const dRead = IK.draftFromScopes(['read']);
eq('draft：全局只读', [dRead.mode, IK.scopesFromDraft(dRead)], ['readAll', ['read']]);
const dWrite = IK.draftFromScopes(['write']);
eq('draft：全局读写', [dWrite.mode, IK.scopesFromDraft(dWrite)], ['writeAll', ['write']]);
const dMix = IK.draftFromScopes(['dns:read', 'cdn:write', 'cert:*']);
eq('draft：模块勾选还原', [dMix.mode, dMix.picks.dns, dMix.picks.cdn, dMix.picks.cert], [
  'custom', { read: true, write: false }, { read: false, write: true }, { read: true, write: true },
]);
eq('模块勾选提交保持原样', IK.scopesFromDraft(dMix), ['dns:read', 'cdn:write', 'cert:*']);
const dEmpty = IK.emptyDraft();
eq('空勾选提交空数组（后端拒绝）', IK.scopesFromDraft(dEmpty), []);
ok('空勾选摘要说「还没有选择」', IK.draftSummary(dEmpty).includes('还没有选择'));
const dMixed = IK.draftFromScopes(['read', 'dns:write']);
ok('混合 read 展开到全部模块读', dMixed.picks.auth.read && dMixed.picks.general.read);
ok('混合 dns:write 叠加为读写', dMixed.picks.dns.read && dMixed.picks.dns.write);
ok('混合提交包含 dns:*', IK.scopesFromDraft(dMixed).includes('dns:*'));
eq('audit 动作中文化', [IK.auditActionLabel('apikey.create'), IK.auditActionLabel('apikey.rotate'), IK.auditActionLabel('apikey.revokeAll')], ['创建令牌', '轮换令牌', '停用全部令牌']);
eq('audit 未知动作原样', IK.auditActionLabel('x.y'), 'x.y');
eq('audit 停用为危险色', IK.auditActionTone('apikey.revoke'), 'danger');

/* ---------------- 备份与恢复模型 ---------------- */
const BK = load('src/aurora/backup.ts');
eq('大小格式化', [BK.fmtSize(0), BK.fmtSize(1536), BK.fmtSize(412 * 1024 ** 2)], ['—', '1.5 KB', '412 MB']);
eq('耗时格式化', [BK.fmtCost(0), BK.fmtCost(42), BK.fmtCost(90), BK.fmtCost(125)], ['< 1 秒', '42 秒', '90 秒', '2 分 5 秒']);
eq('时间拆分', BK.splitAt('2026-12-15 03:00:42'), { day: '12-15', time: '03:00' });
const bJob = (over) => ({
  id: 1, kind: 'manual', scope: 'site', status: 'success', file_name: 'site-a.dnsmgrbk',
  file_size: 100 * 1024 ** 2, dest: 'local', dest_id: 0, include_logs: 1, schedule_id: 0,
  error: null, created_at: '2026-12-15 03:00:00', finished_at: '2026-12-15 03:00:42', ...over,
});
eq('耗时由 created_at / finished_at 算出', BK.elapsedOf(bJob({})), 42);
eq('未结束的作业耗时为空', BK.elapsedOf(bJob({ finished_at: null })), null);
eq('耗时文案', BK.elapsedText(bJob({ created_at: '2026-12-15 03:00:00', finished_at: '2026-12-15 03:02:05' })), '2 分 5 秒');
eq('大小占比按最大备份算', BK.jobSizePct(bJob({ file_size: 50 }), 100), 50);
eq('大小占比保底 4', BK.jobSizePct(bJob({ file_size: 1 }), 10000), 4);
eq('目标名取关联目的地', BK.jobTargetName(bJob({ dest_id: 2, dest: 's3' }), [{ id: 2, name: '阿里云 OSS', type: 's3', config: {}, enabled: 1, last_test_at: null, last_test_ok: null, last_test_msg: null }]), '阿里云 OSS');
eq('目标名缺关联时回退类型', BK.jobTargetName(bJob({ dest: 'webdav', dest_id: 9 }), []), 'WebDAV');
eq('目标类型 local 归一', BK.jobTargetType(bJob({ dest: '' })), 'local');
eq('可恢复点只算成功的整站备份', BK.recoverableJobs([bJob({ id: 1 }), bJob({ id: 2, status: 'failed', file_name: '' }), bJob({ id: 3, scope: 'user' }), bJob({ id: 4, file_name: '' })]).map((j) => j.id), [1]);
eq('分类标签', [BK.kindMeta('pre_restore').label, BK.kindMeta('schedule').label, BK.jobStatusMeta('failed').label], ['恢复前快照', '计划', '失败']);
eq('星期 1=周一 7=周日', [BK.weekdayText(1), BK.weekdayText(7)], ['周一', '周日']);
eq('计划时间补零', BK.schedAt({ hour: 3, minute: 5 }), '03:05');
eq('计划频率', [BK.schedFreq({ freq: 'daily' }), BK.schedFreq({ freq: 'weekly', weekday: 7 })], ['每天', '每周日']);
eq('保留策略文案', BK.schedRetention({ keep_count: 7, keep_days: 30 }), '保留 7 份 / 30 天');
const scs = [
  { id: 1, enabled: 0, next_run: '2026-12-16 03:00:00' },
  { id: 2, enabled: 1, next_run: '2026-12-18 04:30:00' },
  { id: 3, enabled: 1, next_run: '2026-12-17 03:00:00' },
];
eq('下次计划取启用中最早的一条', BK.nextRunOf(scs), '2026-12-17 03:00:00');
eq('没有启用计划时为空', BK.nextRunOf(scs.slice(0, 1)), '');
const N88 = new Date(2026, 11, 15, 12, 0, 0).getTime();
eq('下次计划相对时间（未排期）', BK.nextRunIn('', N88), '未排期');
eq('下次计划相对时间（即将）', BK.nextRunIn('2026-12-15 11:00:00', N88), '即将开始');
eq('下次计划相对时间（小时+分）', BK.nextRunIn('2026-12-15 15:30:00', N88), '3 小时 30 分后');
eq('下次计划相对时间（分钟）', BK.nextRunIn('2026-12-15 12:25:00', N88), '25 分钟后');
const vt = {
  audit_log: { inserted: 1860, reused: 0, skipped: 0, dropped: 0 },
  user: { inserted: 3, reused: 0, skipped: 0, dropped: 0 },
  config: { inserted: 38, reused: 0, skipped: 0, dropped: 0 },
  dmtask: { inserted: 0, reused: 0, skipped: 0, dropped: 0 },
};
eq('归档表按后端导出顺序排列并过滤空表', BK.verifyTables(vt).map((t) => t.name), ['config', 'user', 'audit_log']);
eq('归档表中文标签', BK.verifyTables(vt)[0].label, '系统配置');
eq('未登记表名原样显示', BK.tableLabel('custom_tbl'), 'custom_tbl');
eq('归档汇总（含空表）', BK.verifySummary(vt), { tables: 4, nonEmpty: 3, rows: 1901 });
const vres = BK.verifyFromImport({ scope: 'site', tables: vt, warnings: ['w'] }, 'up.dnsmgrbk', 1234);
eq('本地上传预检归一', [vres.jobId, vres.totalRows, vres.tableCount, vres.fromFile, vres.scope, vres.warnings.length], [0, 1901, 4, true, 'site', 1]);
eq('确认文本：整站恢复固定 RESTORE', BK.requiredConfirm('replace', false), 'RESTORE');
eq('确认文本：文件合并无需确认', BK.requiredConfirm('merge', true), '');
eq('确认文本：文件替换要 REPLACE', BK.requiredConfirm('replace', true), 'REPLACE');
eq('恢复阶段文案与进度', [BK.stageLabel('snapshot'), BK.stageLabel('import'), BK.stageLabel('failed'), BK.stagePct('done')], ['生成恢复前快照', '写入数据', '失败', 100]);
const dOk = { id: 1, name: 'd', type: 'webdav', config: { url: 'https://dav.example.com/x/' }, enabled: 1, last_test_at: '2026-12-15 02:00:00', last_test_ok: 1, last_test_msg: 'ok' };
eq('目的地状态：测试通过', BK.destState(dOk), 'ok');
eq('目的地状态：测试失败', BK.destState({ ...dOk, last_test_ok: 0 }), 'fail');
eq('目的地状态：未测试', BK.destState({ ...dOk, last_test_at: null }), 'untested');
eq('目的地状态：已停用优先', BK.destState({ ...dOk, enabled: 0, last_test_at: null }), 'off');
eq('WebDAV 地址', BK.destEndpoint(dOk), 'https://dav.example.com/x/');
eq('S3 地址拼 endpoint/bucket/prefix', BK.destEndpoint({ ...dOk, type: 's3', config: { endpoint: 'https://s3.example.com', bucket: 'bkt', prefix: 'site' } }), 'https://s3.example.com/bkt/site');
eq('S3 缺 endpoint 显示 AWS S3', BK.destEndpoint({ ...dOk, type: 's3', config: { bucket: 'bkt' } }), 'AWS S3/bkt');
eq('相对时间从未', BK.relTime(null), '从未');

/* ---------------- 证书批量续签与 DNS 校验 ---------------- */
const CT = load('src/aurora/certificates.ts');
const co = (over) => ({ id: 1, aid: 2, type: 'letsencrypt', status: 3, end_day: 60, isauto: 1, ...over });
eq('状态：有效', [CT.statusMeta(co({ end_day: 60 })).key, CT.statusMeta(co({ end_day: 60 })).label], ['valid', '有效']);
eq('状态：30 天内到期', CT.statusMeta(co({ end_day: 20 })).key, 'expiring');
eq('状态：已过期', CT.statusMeta(co({ end_day: -1 })).key, 'expired');
eq('状态：已吊销（status=4 不当成失败或未知）', [CT.statusMeta(co({ status: 4 })).key, CT.statusMeta(co({ status: 4 })).label], ['revoked', '已吊销']);
eq('状态：负数统称签发失败', CT.statusMeta(co({ status: -4 })).key, 'failed');
eq('状态：0 待提交 / 1 待验证 / 2 申请中', [CT.statusMeta(co({ status: 0 })).label, CT.statusMeta(co({ status: 1 })).label, CT.statusMeta(co({ status: 2 })).label], ['待提交', '待验证', '申请中']);
eq('状态文案与后端对齐', [CT.statusTextOf({ status: -4 }), CT.statusTextOf({ status: 4 }), CT.statusTextOf({ status: 1 })], ['DNS 验证失败', '已吊销', '待验证']);
eq('续签：剩余 60 天归 later', CT.renewPlan(co({ end_day: 60 })).group, 'later');
eq('续签：剩余 25 天归 now', CT.renewPlan(co({ end_day: 25 })).group, 'now');
eq('续签：已过期归 now', CT.renewPlan(co({ end_day: -3 })).group, 'now');
eq('续签：失败订单可重试归 now', [CT.renewPlan(co({ status: -2 })).group, CT.renewPlan(co({ status: -2 })).label], ['now', '立即重试']);
eq('续签：手动导入（aid=0）阻断', CT.renewPlan(co({ aid: 0 })).group, 'blocked');
eq('续签：老数据 type=manual 也阻断', CT.renewPlan(co({ aid: 2, type: 'manual' })).group, 'blocked');
eq('续签：待验证阻断', CT.renewPlan(co({ status: 1 })).group, 'blocked');
eq('续签：申请中阻断', CT.renewPlan(co({ status: 2 })).group, 'blocked');
eq('续签：待提交阻断', CT.renewPlan(co({ status: 0 })).group, 'blocked');
eq('续签：已吊销阻断', CT.renewPlan(co({ status: 4 })).group, 'blocked');
eq('续签：锁定中阻断', CT.renewPlan(co({ islock: 1 })).group, 'blocked');
eq('续签：缺少到期时间归 later', CT.renewPlan(co({ end_day: null })).group, 'later');
ok('canRenew 与分组一致', CT.canRenew(co({ end_day: 10 })) && !CT.canRenew(co({ aid: 0 })) && !CT.canRenew(co({ status: 1 })));

const logRows = CT.parseCertLog('2026-12-15T03:00:00.000Z - 开始处理证书订单 #1（状态 0）\nAdd DNS Record: _acme-challenge.example.com TXT tok\n[Error] 证书类型不存在\n------\n');
eq('日志解析：倒序、带时间戳的还原时间、无时间戳的保留原文', logRows.map((r) => r.message), ['[Error] 证书类型不存在', 'Add DNS Record: _acme-challenge.example.com TXT tok', '开始处理证书订单 #1（状态 0）']);
eq('日志解析：ISO 时间转本地样式', logRows[2].time, '2026-12-15 03:00:00');
eq('日志解析：空文本返回空数组', CT.parseCertLog(''), []);
eq('日志解析：兼容数组形态', CT.parseCertLog([{ time: '2026-12-15 03:00:00', message: 'a' }])[0].message, 'a');
const logEmptyRes = CT.parseCertLogResponse({ code: -1, msg: '无日志' });
eq('日志解析：无日志归一为空记录', [logEmptyRes.empty, logEmptyRes.error, logEmptyRes.rows.length], [true, null, 0]);
eq('日志解析：真实错误保留信息', CT.parseCertLogResponse({ code: -1, msg: '数据库错误' }).error, '数据库错误');
eq('日志解析：缺错误信息给默认文案', CT.parseCertLogResponse({ code: -1 }).error, '操作记录读取失败');
eq('日志解析：成功文本响应', CT.parseCertLogResponse({ code: 0, data: '2026-12-15T03:00:00Z - 处理完成' }).rows[0].message, '处理完成');
eq('日志解析：mock {list} 响应', CT.parseCertLogResponse({ list: [{ time: '2026-12-15 03:00:00', message: 'a' }] }).rows[0].message, 'a');
ok('PFX 本地口令为 24 位十六进制', /^[0-9a-f]{24}$/.test(CT.randomPfxPass()));

const dnsRaw = CT.normalizeDnsCheck({ state: 'stale', records: [{ host: '_acme-challenge.example.com', type: 'txt', value: 'v2', actual: ['v1'], matched: false }], note: 'n', checkedAt: '2026-12-15 03:00:00', retry: 2 }, 7);
eq('DNS 归一：订单号回退', dnsRaw.orderId, 7);
eq('DNS 归一：类型大写与 matched 保留', [dnsRaw.records[0].type, dnsRaw.records[0].matched, dnsRaw.records[0].actual], ['TXT', false, ['v1']]);
eq('DNS 归一：未知状态回退 none', CT.normalizeDnsCheck({ state: 'weird' }, 1).state, 'none');
eq('DNS 归一：缺 records 给空数组', CT.normalizeDnsCheck({}, 1).records, []);
eq('当前解析文案：多条用顿号', CT.detectedText({ host: 'h', type: 'TXT', value: 'v', actual: ['a', 'b'], matched: true }), 'a、b');
eq('当前解析文案：未查到', CT.detectedText({ host: 'h', type: 'TXT', value: 'v', actual: [], matched: false }), '未查到');
eq('状态元信息兜底', CT.dnsStateMeta('other').label, '没有待验证记录');
eq('CSV 状态列用真实状态文案', CT.toCsv([{ domains: ['a.com'], status: 4, end_day: null, isauto: 0 }]).split('\n')[1].includes('已吊销'), true);

/* ---------------- P0 收尾：关于 / 用户角色 ---------------- */
const AB = load('src/aurora/about.ts');
eq('运行时长：1 天 1 小时', AB.formatUptime(90061), '1 天 1 小时');
eq('运行时长：不足 1 小时', AB.formatUptime(3661), '1 小时 1 分钟');
eq('运行时长：0 秒', AB.formatUptime(0), '0 秒');
eq('运行时长：缺省按 0 秒', AB.formatUptime(undefined), '0 秒');
eq('前后端版本一致', [AB.versionState('1.37.8', '1.37.8').same, AB.versionState('1.37.8', '1.37.8').label], [true, '界面与服务版本一致']);
eq('前后端版本不一致给 warn', [AB.versionState('1.37.8', '1.37.7').same, AB.versionState('1.37.8', '1.37.7').tone], [false, 'warn']);
eq('更新状态：未检查', AB.updateLabel(null).text, '尚未检查');
eq('更新状态：检查失败', AB.updateLabel({ error: 'timeout' }).text, '检查失败');
eq('更新状态：有新版本文案', AB.updateLabel({ error: null, hasUpdate: true, latest: '1.38.0', ahead: false }).text, 'v1.38.0 可用');
eq('更新状态：本地领先', AB.updateLabel({ error: null, hasUpdate: false, latest: '1.37.0', ahead: true }).text, '本地版本领先');
eq('release notes 拆行去掉 markdown 符号', AB.releaseLines('## 修复\n- 备份超时\n\n* 新增审计'), ['修复', '备份超时', '新增审计']);
const abDiag = AB.buildDiagnostics(
  { name: '彩虹 DNS Pro', description: '', version: '1.37.8', repo: 'r', license: 'MIT', updateRepo: 'o/r', mcpLegacy: false, db: 'SQLite' },
  { version: '1.37.8', builtAt: '2026-12-16T10:00:00.000Z' },
  null,
);
ok('诊断包含真实数据库与版本', abDiag.includes('SQLite') && abDiag.includes('1.37.8'));
ok('非管理员的诊断不泄露运行环境', abDiag.includes('仅管理员可见') && !abDiag.includes('Node '));
ok('未检查更新如实写明', abDiag.includes('尚未检查'));

const U = load('src/aurora/users.ts');
eq('角色映射：owner 是管理员 level=2', U.roleLevel('owner'), 2);
eq('角色映射：ops 是管理员 level=2', U.roleLevel('ops'), 2);
eq('角色映射：viewer 是普通用户 level=1', U.roleLevel('viewer'), 1);
eq('权限矩阵支持按授权', U.permOf('grant'), 'grant');
eq('未知矩阵值按无权限处理', U.permOf('weird'), 'no');
eq('普通用户角色名对齐后端', U.roleMeta('viewer').name, '普通用户');

/* ---------------- P1 复用型：通知渠道 / MCP / 边缘回执 ---------------- */
const NT = load('src/aurora/notify.ts');
eq('渠道表为六个真实渠道', Object.keys(NT.CHANNEL_META).sort(), ['custom', 'email', 'qqbot', 'telegram', 'webhook', 'wechat']);
eq('渠道短名不虚构企业微信/钉钉/飞书三个渠道', NT.channelMeta('webhook').label, '群机器人');
eq('未知渠道回落到邮件元数据', NT.channelMeta('nope').label, '邮件');
eq('事件覆盖：只数开启的格子', NT.coverage([{ event: 'a', channel: 'email', on: true }, { event: 'a', channel: 'wechat', on: false }], 'a'), 1);
eq('24 小时柱高最小 2px', NT.barHeight(0, 10), 2);
eq('时间戳取 HH:mm', NT.hhmm('2026-12-16 09:07:33'), '09:07');
eq('渠道状态文案不含熔断', NT.CH_STATUS.error.label, '近期发送失败');

const MC = load('src/aurora/mcp.ts');
ok('作用域匹配：* 全放行', MC.scopeAllows(['*'], 'dns:write'));
ok('作用域匹配：dns:write 覆盖 dns:read 以外不覆盖 read', MC.scopeAllows(['dns:write'], 'dns:write') && !MC.scopeAllows(['dns:write'], 'dns:read'));
ok('作用域匹配：dns:* 覆盖读写', MC.scopeAllows(['dns:*'], 'dns:read') && MC.scopeAllows(['dns:*'], 'dns:write'));
ok('作用域匹配：全局 read 覆盖模块读', MC.scopeAllows(['read'], 'cert:read') && !MC.scopeAllows(['read'], 'cert:write'));
const cli = (scopes) => ({ id: 1, name: 'c', kind: 'custom', tokenPrefix: 'p', tokenName: 't', scopes, status: 'online', lastMinAgo: 1, calls24h: 1, fails24h: 0, ua: '' });
ok('hasWriteScope 识别模块写与全局写', MC.hasWriteScope(cli(['dns:write'])) && MC.hasWriteScope(cli(['*'])) && !MC.hasWriteScope(cli(['dns:read'])));
ok('hasScope 用与后端同口径匹配', MC.hasScope(cli(['dns:read']), 'dns:read') && !MC.hasScope(cli(['dns:read']), 'dns:write'));
ok('写权限客户端给出风险提示', MC.riskOf(cli(['dns:write']), []).some((r) => r.key === 'write'));
ok('自定义客户端配置片段带 X-API-Key 头', MC.configOf('custom', 'https://x/mcp', 'tok').includes('X-API-Key: tok'));
ok('Claude 配置为 mcpServers JSON', JSON.parse(MC.configOf('claude', 'https://x/mcp', 'tok')).mcpServers.dnsmgr.url === 'https://x/mcp');

const ED = load('src/aurora/edge.ts');
const et = (over = {}) => ({ id: 1, kind: 'purge-url', target: 'https://a/x', site: 'a', provider: 'p', status: 'done', total: 1, ok: 1, failed: 0, startMinAgo: 1, durSec: 1, by: 'o', trigger: 'manual', nodes: 1, nodesDone: 1, failures: [], ...over });
ok('已完成任务文案写「厂商已受理」而不是「全部生效」', ED.verdictOf(et()).includes('厂商已受理'));
eq('命中率不编造：没有回填时给出原因', ED.effectOf(et()).value, '—');
ok('预热的提交耗时来自 durSec', ED.effectOf(et({ kind: 'preheat', durSec: 2 })).value.includes('2 秒'));
eq('阶段轴第三段叫厂商受理', ED.stageOf(et())[2].label, '厂商受理');

/* ---------------- P2 新表新流程：失败重试 / 事故复盘 / 值班交接 ---------------- */
const RT = load('src/aurora/retries.ts');
eq('失败分类保留七类', Object.keys(RT.FAIL_META).sort(), ['auth', 'config', 'not-ready', 'rate-limit', 'transient', 'unknown', 'unreachable']);
eq('分类：403 → 认证', RT.classify('403 AccessDenied：密钥已过期').cls, 'auth');
eq('分类：429 → 限流', RT.classify('429 Too Many Requests，QPS 超限').cls, 'rate-limit');
eq('分类：超时 → 瞬时故障', RT.classify('请求超时 ETIMEDOUT').cls, 'transient');
eq('分类：无法识别 → 未识别', RT.classify('zzz 看不懂').cls, 'unknown');
eq('认证与配置不值得重试', [RT.retryable('auth'), RT.retryable('config'), RT.retryable('transient')], [false, false, true]);
const rp = { id: 1, name: 't', note: '', enabled: true, classes: ['transient'], kinds: [], maxAttempts: 3, mode: 'exp', baseSec: 5, factor: 6, capSec: 300, jitter: 20, onExhaust: 'notify', fallback: '', windowMin: 10 };
eq('指数退避：5 → 30 → 180 秒', [1, 2, 3].map((n) => RT.backoffSec(rp, n)), [5, 30, 180]);
eq('节奏预览：最晚 215 秒（3 分 35 秒）', RT.windowText(rp), '3 分 35 秒');
eq('调度文案按实际等待拼', RT.scheduleText(rp), '5 秒 → 30 秒 → 3 分钟');
eq('策略校验：没名字报错', RT.validatePolicy({ ...rp, name: ' ' }, [rp]).some((i) => i.level === 'error'), true);
eq('策略校验：没选失败类型报错', RT.validatePolicy({ ...rp, classes: [] }, [rp]).some((i) => i.level === 'error'), true);
eq('策略校验：抖动超过 50 报错', RT.validatePolicy({ ...rp, jitter: 60 }, [rp]).some((i) => i.level === 'error'), true);
eq('匹配策略遵守启停与任务范围', [!!RT.matchPolicy([{ ...rp, enabled: false }], 'transient'), RT.matchPolicy([{ ...rp, kinds: ['deploy'] }], 'transient', 'check'), !!RT.matchPolicy([{ ...rp, kinds: ['deploy'] }], 'transient', 'deploy')], [false, null, true]);

const IN = load('src/aurora/incidents.ts');
const mkInc = (over = {}) => ({
  id: 1, code: 'INC-1', title: 't', sev: 'sev2', state: 'ongoing', startMinAgo: 30, endMinAgo: null,
  summary: '', rootCause: '', impact: { users: 0, failRate: 0, requests: 0, sites: ['a.com'], external: false },
  curve: [], timeline: [{ atMinAgo: 30, kind: 'detect', text: '记录事故' }], whys: [], good: [], bad: [],
  actions: [], related: [], owner: 'ops', announced: false, ...over,
});
eq('复盘完成度不再依赖不存在的 5 Why：根因 50 分', IN.reviewScore(mkInc({ rootCause: 'DNS 写入延迟超过校验等待时间' })), 50);
eq('复盘完成度：根因 + 做对做错 + 行动项满分', IN.reviewScore(mkInc({ rootCause: 'DNS 写入延迟超过校验等待时间', good: ['a'], bad: ['b'], actions: [{ id: 1, text: 'x', owner: 'o', dueDay: 1, state: 'todo' }] })), 100);
ok('进行中事故结论用涉及对象数而不是编造的用户数', IN.briefOf([mkInc()], 0).sub.includes('涉及 1 项资源') && !IN.briefOf([mkInc()], 0).sub.includes('用户受影响'));
eq('进行中事故排序：级别高的更靠前', IN.briefOf([mkInc({ sev: 'sev3' }), mkInc({ id: 2, sev: 'sev1', title: 'big' })], 0).title.includes('big'), true);
eq('行动项逾期统计只算未完成', IN.actionStats(mkInc({ actions: [
  { id: 1, text: 'a', owner: 'o', dueDay: -2, state: 'todo' },
  { id: 2, text: 'b', owner: 'o', dueDay: -1, state: 'done' },
  { id: 3, text: 'c', owner: 'o', dueDay: 0, state: 'doing' },
] })).overdue, 1);

const OC = load('src/aurora/oncall.ts');
eq('换班校验：没选人 / 写自己 / 原因太短', [
  OC.validateSwap({ withWho: '', offset: 0, reason: '原因写够六个字' }, [], 'ops').some((i) => i.field === 'withWho'),
  OC.validateSwap({ withWho: 'ops', offset: 0, reason: '原因写够六个字' }, [], 'ops').some((i) => i.field === 'withWho'),
  OC.validateSwap({ withWho: 'limo', offset: 0, reason: '太短' }, [], 'ops').some((i) => i.field === 'reason'),
], [true, true, true]);
eq('静默校验：0 分钟报错，超过 2 小时只警告', [
  OC.validateSilence(0, '维护').some((i) => i.level === 'error'),
  OC.validateSilence(180, '维护').some((i) => i.level === 'warn' && i.level !== 'error'),
  OC.validateSilence(60, '').some((i) => i.field === 'reason'),
], [true, true, true]);
const hItem = (over = {}) => ({ id: 1, kind: 'watch', title: 't', why: '', risk: '', from: '系统', to: 'a', atMinAgo: 10, ack: false, escalateAfterMin: 5, nags: 0, ...over });
eq('交接确认状态：已确认 / 超时未确认 / 还在等', [OC.ackState(hItem({ ack: true })), OC.ackState(hItem({ atMinAgo: 10 })), OC.ackState(hItem({ atMinAgo: 2 }))], ['ack', 'overdue', 'wait']);
eq('待确认按时间倒序，最久的在最前', OC.pendingOf([hItem({ id: 1, atMinAgo: 2 }), hItem({ id: 2, atMinAgo: 20 })]).map((x) => x.id), [2, 1]);
eq('告警统计：未认领条数与平均响应', OC.alarmStat([{ id: 1, atMinAgo: 5, kind: '证书', title: 'a', detail: '', ackMin: 2 }, { id: 2, atMinAgo: 3, kind: '解析', title: 'b', detail: '' }]).unacked, 1);

/* ---------------- P3：站点策略 / 变更审批 / 单点登录 / 目录同步 ---------------- */
const SR = load('src/aurora/siteRules.ts');
eq('站点策略动作文案：30 天换算成天', SR.actionText({ type: 'cacheTTL', value: '2592000' }), '缓存 30 天');
eq('站点策略动作文案：强制 HTTPS 无参数', SR.actionText({ type: 'forceHttps' }), '强制 HTTPS');
eq('站点策略条件文案', SR.condText({ field: 'path', op: 'prefix', value: '/assets/' }), '路径 开头是 /assets/');
const srSites = [{ id: 's1', name: '站点一', provider: '腾讯云', status: 'active' }];
const srPol = (over = {}) => ({ id: 1, name: 'p', group: 'cache', priority: 10, enabled: true, conditions: [], action: { type: 'cacheTTL', value: '60' }, scope: 'all', siteIds: [], hits7d: 0, updatedAt: '', updatedBy: '', note: '', ...over });
eq('不适用站点不计入分母，且全不适用时覆盖率为 0 而不是 100', SR.coverageStats([srPol({ dispatch: { s1: 'na' } })], srSites), { ok: 0, total: 0, bad: 0, pct: 0 });
eq('失败站点计入 bad', SR.coverageStats([srPol({ dispatch: { s1: 'failed' } })], srSites).bad, 1);
eq('模拟请求：HTTP 命中强制 HTTPS 并终止', SR.simulate([srPol({ action: { type: 'forceHttps' } })], 's1', { scheme: 'http', host: 'a.com', path: '/', method: 'GET', ua: '', geo: '', ext: '' }).length, 1);
eq('模拟请求：HTTPS 不再命中强制 HTTPS', SR.simulate([srPol({ action: { type: 'forceHttps' } })], 's1', { scheme: 'https', host: 'a.com', path: '/', method: 'GET', ua: '', geo: '', ext: '' }).length, 0);
eq('冲突检测：强制 HTTPS 与跳回 HTTP 互斥', SR.findConflicts([srPol({ id: 1, action: { type: 'forceHttps' } }), srPol({ id: 2, action: { type: 'redirect', value: 'http://a.com/$uri' } })], srSites).length, 1);

const AP = load('src/aurora/approvals.ts');
const apChange = (over = {}) => ({ kind: 'domain', action: 'delete', label: '删除域名', target: 'a.com', diff: [], scope: { records: 1, production: true }, ...over });
eq('审批评分：删除域名 + 生产 45+18=63 高风险', [AP.scoreOf(apChange()).score, AP.scoreOf(apChange()).level], [63, 'high']);
const apRules = [
  { id: 1, name: '删除类', kinds: ['domain'], minScore: 0, priority: 40, need: 2, roles: ['运维'], excludeRequester: true, windowMin: 30, ttlHours: 48, enabled: true },
  { id: 2, name: '低风险', kinds: ['domain'], minScore: 0, priority: 0, need: 0, roles: [], excludeRequester: false, windowMin: 60, ttlHours: 24, enabled: true },
];
eq('审批规则匹配：优先级高的先命中', AP.matchRule(apChange(), 63, apRules).id, 1);
eq('审批规则匹配：停用规则不命中', AP.matchRule(apChange(), 63, [{ ...apRules[0], enabled: false }]), null);
const apBase = { id: 1, no: 'CHG-1', title: 't', reason: 'reason', requester: { name: 'me', role: '运维', dept: '' }, createdAt: '', expireInSec: 3600, ttlHours: 48, change: apChange(), risk: { level: 'high', score: 63, factors: [] }, need: { count: 2, roles: ['运维'], excludeRequester: true }, approvers: [{ name: 'a', role: '运维', state: 'ok' }], state: 'pending' };
eq('四眼原则：申请人不能批自己的单', AP.blockOf(apBase, { name: 'me', role: '运维' }), 'self');
eq('审批进度文案：已批 1 / 2', AP.progressText(apBase), '已批 1 / 2');
eq('倒计时：已过期 / 1 小时 1 分', [AP.countdown(0), AP.countdown(3661)], ['已过期', '1 小时 1 分']);
eq('审批草稿校验：理由太短报错', AP.validateDraft({ title: '改解析', reason: '短', kind: 'dns', action: 'update', target: 'a.com', records: 1, domains: 0, nodes: 0, production: false, paid: false }).some((i) => i.field === 'reason' && i.level === 'error'), true);
eq('审批草稿校验：删域名缺理由给警告', AP.validateDraft({ title: '删除域名', reason: '这是一个十来个字的理由', kind: 'domain', action: 'delete', target: 'a.com', records: 1, domains: 1, nodes: 0, production: true, paid: false }).some((i) => i.level === 'warn'), true);

const SS = load('src/aurora/sso.ts');
eq('SSO 首期协议：SAML / LDAP 置灰，OIDC 可用', SS.PROTOCOLS.map((p) => [p.key, !!p.disabled]), [['oidc', false], ['saml', true], ['ldap', true]]);
eq('SSO 角色标签', [SS.ROLE_LABEL.owner, SS.ROLE_LABEL.ops, SS.ROLE_LABEL.viewer], ['管理员', '运维', '只读']);
const ssoCfg = JSON.parse(JSON.stringify(SS.SSO_CONFIG));
ssoCfg.enabled = true;
ssoCfg.values.issuer = 'https://idp.example.com';
ssoCfg.values.clientId = 'dnsmgr';
ssoCfg.values.clientSecret = 'sec';
eq('SSO 检查清单：配置齐全且测试通过时全部满足', SS.buildChecks(ssoCfg, true).every((c) => c.ok), true);
eq('SSO 检查清单：未测试时测试项不通过', SS.buildChecks(ssoCfg, false).find((c) => c.key === 'test').ok, false);

const DIR = load('src/aurora/directory.ts');
eq('目录同步来源元数据含 SCIM', DIR.SOURCE_META.scim.label, 'SCIM');
eq('目录同步差异类型文案', [DIR.KIND_META.add.label, DIR.KIND_META.disable.label, DIR.KIND_META.group.label, DIR.KIND_META.conflict.label], ['新增', '停用', '组变更', '冲突']);
eq('目录同步概览 kpi.pending 与差异数一致', (() => { const d = DIR.buildOverview(); return d.kpi.pending === d.changes.length; })(), true);

/* ---------------- 规则引擎：条件表达式与参数结构 ---------------- */
const EO = load('src/aurora/rules/eoRuleExpr.ts');
const EOS = load('src/aurora/rules/eoRuleSchema.ts');
const EOT = load('src/aurora/rules/eoTime.ts');
const ESAR = load('src/aurora/rules/esaRuleExpr.ts');
const eoGroups = [{ items: [{ target: 'host', operator: 'equal', values: ['a.com', 'www.a.com'], ignoreCase: false }] }, { items: [{ target: 'extension', operator: 'equal', values: ['jpg'], ignoreCase: true }, { target: 'request_header', operator: 'exist', name: 'X-Test', values: [], ignoreCase: false }] }];
const eoExpr = EO.buildCondition(eoGroups);
eq('EO 条件：组间 Or / 组内 And，HOST 多值', eoExpr, "${http.request.host} in ['a.com', 'www.a.com'] or (lower(\${http.request.file_extension}) in ['jpg'] and exists(\${http.request.headers['X-Test']}))".replace(/\\/g, ''));
eq('EO 条件解析往返：匹配类型 / 运算符 / 参数名 / 忽略大小写', EO.parseCondition(eoExpr)[1].items[0].ignoreCase, true);
eq('EO 条件解析：存在运算符不取值', EO.parseCondition(eoExpr)[1].items[1].operator, 'exist');
eq('EO 不可结构化表达式返回 null（编辑器切到表达式模式保留原文）', EO.parseCondition('unknown custom syntax'), null);
eq('EO 动作参数键使用官方规则', EOS.eoParamKey('Cache'), 'CacheParameters');
eq('EO 缓存参数含自定义时间与不缓存分支', EOS.eoActionFields('Cache').some((f) => f.variants?.some((v) => v.key === 'CustomTime')) && EOS.eoActionFields('Cache').some((f) => f.variants?.some((v) => v.key === 'NoCache')), true);
eq('EO 时间单位：86400 秒自动识别为天', EOT.pickTimeUnit(86400), 'd');
const eoTimeField = [{ name: 'CacheTime', type: 'number', time: true, label: { zh: '时间', en: 'Time' } }];
const eoDisplay = EOT.timeTransform(eoTimeField, { CacheTime: 86400, __units: { CacheTime: 'h' } }, 'toDisplay');
const eoSeconds = EOT.timeTransform(eoTimeField, { CacheTime: 24, __units: { CacheTime: 'h' } }, 'toSeconds');
eq('EO 时间转换：展示按所选单位换算、写回时仍换算为秒', [eoDisplay.CacheTime, eoSeconds.CacheTime], [24, 86400]);
const esaGroups = [{ items: [{ field: 'http.host', operator: 'in', values: ['www.example.com'], name: '' }, { field: 'http.request.headers', operator: 'contains', name: 'x-test', values: ['bot'] }] }];
const esaExpr = ESAR.buildEsaExpression(esaGroups);
eq('ESA 条件表达式：组内 and、多值集合、Header 名称参数', esaExpr, '(http.host in {"www.example.com"} and http.request.headers["x-test"] contains "bot")');
eq('ESA 表达式解析往返', [ESAR.parseEsaExpression(esaExpr)[0].items[0].operator, ESAR.parseEsaExpression(esaExpr)[0].items[1].name], ['in', 'x-test']);

/* ---------------- 解析线路：对象/数组归一、展示名与线路代码 ---------------- */
const RL = load('src/aurora/recordLines.ts');
const lineMap = RL.normalizeLines({ 仅DNS: '0', 已代理: '1' });
eq('线路对象 { 名称: code } 归一为选项数组', lineMap, [
  { label: '仅DNS', value: '0' },
  { label: '已代理', value: '1' },
]);
eq('线路字段按代码翻译为展示名', [RL.lineLabelOf(lineMap, '1'), RL.lineLabelOf(lineMap, '0')], ['已代理', '仅DNS']);
eq('线路字符串数组兼容', RL.normalizeLines(['默认', '电信']), [
  { label: '默认', value: '默认' },
  { label: '电信', value: '电信' },
]);
eq('线路对象数组保留空字符串默认代码', RL.normalizeLines([{ label: '默认', value: '' }]), [{ label: '默认', value: '' }]);
eq('线路未知代码原样回显，空值兜底默认', [RL.lineLabelOf(lineMap, 'x'), RL.lineLabelOf(lineMap, '')], ['x', '默认']);
eq('默认线路优先后端声明，不在列表时退回首项', [RL.pickDefaultLine(lineMap, '1'), RL.pickDefaultLine(lineMap, 'unknown')], ['1', '0']);
eq('判定默认线路按代码而非展示名', [RL.isDefaultLine(lineMap, '0', '0'), RL.isDefaultLine(lineMap, '0', '1')], [true, false]);

/* ---------------- 输出 ---------------- */
if (failed) {
  console.error(`\n逻辑校验失败：${failed} 项未通过（通过 ${passed} 项）`);
  process.exit(1);
}
console.log(`逻辑校验通过：${passed} 项`);
