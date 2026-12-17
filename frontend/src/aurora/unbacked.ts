/**
 * 前端调了、后端没有的接口。
 *
 * Aurora 的页面是照着设计稿做的，接口路径按新一代 REST 风格写；
 * 后端里有不少老路径能完成同样的事，只是名字对不上。开发期一直开着
 * VITE_MOCK，所以「这一页能不能用」这件事从来没有被证伪过——
 * 关掉 mock 用真实后端跑一遍，219 个调用点里有 107 个返回「接口不存在」。
 *
 * 这里按前缀登记，每条都要说清楚是哪种情况：
 *
 *   renamed  后端有等价功能，只是路径/参数不一样。改前端或加一层别名就能通，
 *            属于「联调没做完」，不是「功能没做」。
 *   missing  后端确实没有这块。要么补后端，要么这一页就不该在导航里当成品。
 *
 * 界面上的处理：renamed 与 missing 都在侧栏标「未接入」，点进去抬头有一句说明。
 * 不标的话，用户看到的是空表格和「暂无数据」——那比报错更误导。
 *
 * 这张表由 scripts/check-api-contract.mjs 校验：没登记也没后端的端点会让 CI 红。
 * 后端补齐之后从表里删一条，脚本会提示「这条已经能用了，该删了」。
 */
export interface UnbackedGroup {
  /** 端点前缀，命中即算已登记 */
  prefix: string;
  kind: 'renamed' | 'missing';
  /** 一句话：缺什么，或者后端在哪个路径 */
  note: string;
  /** 受影响的页面（路由 path），用于侧栏标记 */
  pages: string[];
}

export const UNBACKED: UnbackedGroup[] = [
  // ---- 后端已有等价功能，只是路径不一样 ----

  // ---- 后端确实没有 ----
  {
    prefix: '/api/chains',
    kind: 'missing',
    note: '依赖编排已决定砍掉（与任务中心/定时变更重叠），页面从导航收起并重定向到任务中心',
    pages: ['/v2/chains'],
  },
];

/** 路由 path → 是否未接后端，供侧栏标记用 */
export function unbackedOf(path: string): UnbackedGroup | undefined {
  return UNBACKED.find((g) => g.pages.some((p) => p === path));
}
