/**
 * 资产图谱 · 数据模型与布局
 *
 * 不画「全部资产」——那只会在 30 个节点之后变成一团毛线。
 * 只画一条链：域名 → 证书 → 部署任务 → 目标凭据。
 * 站点、解析、监控不在图上，挂在节点的详情里——图要回答的是「这张证书流到哪」。
 */

export type NodeKind = 'domain' | 'cert' | 'deploy' | 'cred';
export type NodeState = 'ok' | 'warn' | 'danger' | 'idle';
export type EdgeKind = 'covers' | 'deploys' | 'uses';

export interface RawNode {
  id: string;
  kind: NodeKind;
  label: string;
  sub?: string;
  state: NodeState;
  meta?: Record<string, any>;
}

export interface RawEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  state: NodeState;
}

export interface GraphStats {
  nodes: number;
  edges: number;
  domains: number;
  certs: number;
  tasks: number;
  creds: number;
  /** 已签发但没有部署任务的证书 */
  bare: number;
  expired: number;
  /** 一套凭据被 2 个以上任务使用 */
  sharedCreds: number;
  sharedTasks: number;
  failed: number;
}

export interface GraphOverview {
  nodes: RawNode[];
  edges: RawEdge[];
  stats: GraphStats;
}

export interface LaidNode extends RawNode {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const KIND_META: Record<
  NodeKind,
  { label: string; column: string; hint: string; icon: string }
> = {
  domain: { label: '域名', column: 'Domains', hint: '被这张证书覆盖的域名', icon: 'globe' },
  cert: { label: '证书', column: 'Certificates', hint: '签发出来的证书订单', icon: 'shield' },
  deploy: { label: '部署', column: 'Deployments', hint: '把证书推出去的任务', icon: 'upload' },
  cred: { label: '目标', column: 'Targets', hint: '最终落到的面板、存储或主机', icon: 'key' },
};

export const STATE_META: Record<NodeState, { label: string; tone: string }> = {
  ok: { label: '正常', tone: 'ok' },
  warn: { label: '有风险', tone: 'warn' },
  danger: { label: '有问题', tone: 'danger' },
  idle: { label: '未使用', tone: 'neutral' },
};

export const EDGE_META: Record<EdgeKind, string> = {
  covers: '覆盖',
  deploys: '部署',
  uses: '使用',
};

/* ---------------- 布局 ---------------- */

const COL = {
  domain: { x: 16, w: 218 },
  cert: { x: 300, w: 234 },
  deploy: { x: 600, w: 228 },
  cred: { x: 892, w: 212 },
};

const NODE_H = 32;
const ROW = 42;
const TOP = 64;

/** 单行截断：SVG 里没有 text-overflow，只能自己算 */
export function clip(s: string, n: number) {
  const str = String(s || '');
  let w = 0;
  let out = '';
  for (const ch of str) {
    // 中日韩字符按 2 个宽度算，避免中文长名被切得太早或太晚
    w += /[\u4e00-\u9fa5]/.test(ch) ? 2 : 1;
    if (w > n) return `${out}…`;
    out += ch;
  }
  return out;
}

export interface LayoutResult {
  nodes: LaidNode[];
  edges: (RawEdge & { path: string; id: string })[];
  width: number;
  height: number;
  columns: { kind: NodeKind; label: string; x: number; w: number; y: number }[];
}

/**
 * 四列布局 + 两轮重心排序。
 * 不追求零交叉，只要让「同一张证书的上下游」靠在一起就够了——
 * 力导向在这里反而会把同一条链打散。
 */
export function layoutGraph(data: GraphOverview): LayoutResult {
  const byKind = (k: NodeKind) => data.nodes.filter((n) => n.kind === k);
  const domains = byKind('domain');
  const certs = byKind('cert');
  const deploys = byKind('deploy');
  const creds = byKind('cred');

  const parentsOf = (id: string) => data.edges.filter((e) => e.to === id).map((e) => e.from);
  const childrenOf = (id: string) => data.edges.filter((e) => e.from === id).map((e) => e.to);

  // 域名先按「所属证书在证书列的顺序」聚在一起，再按证书分组内的顺序排
  const certOrder = new Map(certs.map((c, i) => [c.id, i]));
  domains.sort((a, b) => {
    const ca = Math.min(...childrenOf(a.id).map((id) => certOrder.get(id) ?? 99));
    const cb = Math.min(...childrenOf(b.id).map((id) => certOrder.get(id) ?? 99));
    return ca - cb || a.label.localeCompare(b.label);
  });

  const rowOf = (list: RawNode[]) => new Map(list.map((n, i) => [n.id, i]));
  const dRow = rowOf(domains);

  // 证书按下游域名的平均行号排，避免长线从最上面拉到最下面
  const bary = (n: RawNode, map: Map<string, number>, dir: 'in' | 'out') => {
    const ids = dir === 'in' ? parentsOf(n.id) : childrenOf(n.id);
    const vals = ids.map((id) => map.get(id)).filter((v): v is number => v !== undefined);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 999;
  };
  certs.sort((a, b) => bary(a, dRow, 'in') - bary(b, dRow, 'in'));
  const cRow = rowOf(certs);

  deploys.sort((a, b) => bary(a, cRow, 'in') - bary(b, cRow, 'in'));
  const tRow = rowOf(deploys);

  creds.sort((a, b) => bary(a, tRow, 'in') - bary(b, tRow, 'in'));

  // 所有列按同一中心线对齐：否则任务列会浮在图的上半部，连线从下面斜着拉上来
  const totalOf = (n: number) => Math.max(0, n * ROW - (ROW - NODE_H));
  const maxTotal = Math.max(totalOf(domains.length), totalOf(certs.length), totalOf(deploys.length), totalOf(creds.length));

  const place = (list: RawNode[], kind: NodeKind): LaidNode[] => {
    const { x, w } = COL[kind];
    const offset = TOP + Math.max(0, (maxTotal - totalOf(list.length)) / 2);
    return list.map((n, i) => ({ ...n, x, y: Math.round(offset + i * ROW), w, h: NODE_H }));
  };

  const nodes = [
    ...place(domains, 'domain'),
    ...place(certs, 'cert'),
    ...place(deploys, 'deploy'),
    ...place(creds, 'cred'),
  ];
  const map = new Map(nodes.map((n) => [n.id, n]));

  const edges = data.edges
    .map((e, i) => {
      const a = map.get(e.from);
      const b = map.get(e.to);
      if (!a || !b) return null;
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x;
      const y2 = b.y + b.h / 2;
      const mx = x1 + (x2 - x1) / 2;
      return {
        ...e,
        id: `${e.from}->${e.to}-${i}`,
        // 三段贝塞尔：起点平出、终点平入，交叉时不会糊成一团
        path: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`,
      };
    })
    .filter((e): e is NonNullable<typeof e> => !!e);

  const maxBottom = Math.max(...nodes.map((n) => n.y + n.h), 240);
  const height = Math.max(520, maxBottom + 40);
  const width = 1120;

  const columns = (['domain', 'cert', 'deploy', 'cred'] as NodeKind[]).map((k) => ({
    kind: k,
    label: KIND_META[k].column,
    x: COL[k].x,
    w: COL[k].w,
    y: TOP - 34,
  }));

  return { nodes, edges, width, height, columns };
}

/* ---------------- 选中时的链路 ---------------- */

/** 上下游各追一层就够：这条链最多四列，追两层等于全链 */
export function relatedIds(edges: RawEdge[], id: string): Set<string> {
  const set = new Set<string>([id]);
  edges.forEach((e) => {
    if (e.from === id) set.add(e.to);
    if (e.to === id) set.add(e.from);
  });
  // 第二层：域名 → 证书 → 任务 → 目标
  [...set].forEach((x) => {
    edges.forEach((e) => {
      if (e.from === x) set.add(e.to);
      if (e.to === x) set.add(e.from);
    });
  });
  return set;
}

/** 节点在图上的「一句话说明」 */
export function nodeLine(n: RawNode): string {
  if (n.kind === 'domain') return String(n.sub || '解析域名');
  if (n.kind === 'cert') return String(n.sub || '证书');
  if (n.kind === 'deploy') return String(n.sub || '部署任务');
  return String(n.sub || '目标');
}
