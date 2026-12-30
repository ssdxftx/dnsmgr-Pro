import type { FastifyInstance } from 'fastify';
import { queryOneDomainNorm } from '../lib/domainNorm.js';
import { queryOne, table } from '../db.js';
import { checkLevel } from '../auth.js';
import { visibleDomainCondition } from '../lib/accounts/visibility.js';
import { cdnDomainFilter } from '../lib/cdn/access.js';
import { buildPulse } from '../lib/dashboard/pulse.js';

const authenticate = (app: FastifyInstance) => ({ preHandler: (app as any).authenticate });

/**
 * `/dashboard/summary` 只返回三个计数，给壳层侧栏用——首页不该为了三个数字拉全表。
 * `/dashboard/pulse` 是首屏那句话的数据：告警、任务、证书、凭据现算，缺失维度如实标 available:false。
 */
export default async function dashboardRoutes(app: FastifyInstance) {
  const auth = authenticate(app);

  app.get('/api/dashboard/summary', auth, async (req: any) => {
    const admin = checkLevel(req.user, 2);
    const domainScope = await visibleDomainCondition(req.user, 'D', 'A');
    const cdnFilter = await cdnDomainFilter(req.user);
    const [d, a, c] = await Promise.all([
      queryOneDomainNorm<{ c: number }>(
        `SELECT COUNT(*) AS c FROM ${table('domain')} D
          LEFT JOIN ${table('account')} A ON D.aid = A.id
         WHERE ${domainScope.sql}`,
        domainScope.params,
      ),
      queryOne<{ c: number }>(
        admin
          ? `SELECT COUNT(*) AS c FROM ${table('account')} WHERE visibility = 'shared' OR (visibility = 'private' AND owner_uid = ?)`
          : `SELECT COUNT(*) AS c FROM ${table('account')} WHERE visibility = 'private' AND owner_uid = ?`,
        [Number(req.user?.uid || 0)],
      ),
      queryOne<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table('cdn_domain')} WHERE ${cdnFilter.sql}`, cdnFilter.params),
    ]);
    return {
      code: 0,
      data: {
        domains: Number(d?.c || 0),
        accounts: Number(a?.c || 0),
        cdnDomains: Number(c?.c || 0),
      },
    };
  });

  app.get('/api/dashboard/pulse', auth, async (req: any) => {
    const data = await buildPulse(req.user);
    return { code: 0, data };
  });
}
