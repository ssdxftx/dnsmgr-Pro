// 任务页的心跳条：一周 7 格，回答「哪一格是红的」。
// 单独一个文件的原因：它跨五类任务（切换 / 优选 / 解析检测 / 部署 / 预热），
// 塞进任何一个模块的路由里都会让人以为只覆盖那一种。

import type { FastifyInstance } from 'fastify';
import { buildTaskHealth } from '../lib/tasks/health.js';

export default async function taskHealthRoutes(app: FastifyInstance) {
  const auth = { preHandler: (app as any).authenticate };

  app.get('/api/tasks/health', auth, async (req: any) => {
    return { code: 0, data: await buildTaskHealth(req.user) };
  });
}
