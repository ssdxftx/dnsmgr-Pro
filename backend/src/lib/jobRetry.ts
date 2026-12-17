import { queryOne, table, withDistributedLockResult } from '../db.js';
import { checkLevel } from '../auth.js';
import { canAccessCertOrder, canAccessDomainAccount, getVisibleAccount } from './accounts/visibility.js';
import { CertOrderService } from './certService.js';
import { CertDeployService } from './deployService.js';
import { processOrderLink } from './cdn/certLink.js';
import { certOrderSend, certDeploySend } from './monitor/msgNotice.js';
import { emitEvent } from './events.js';
import { expireNoticeTask } from './expire/expireNoticeService.js';
import { runMonitorTask } from './monitor/taskRunner.js';

export interface RetryWorker {
  total: number;
  dedupeGlobal?: boolean;
  run: (
    progress: (done: number, failed: number, result?: any) => Promise<void>,
    signal: AbortSignal,
  ) => Promise<any>;
}

export type RetryResult = Partial<RetryWorker> & { error?: string };

async function canAccessDeployTask(taskId: number, user: any): Promise<boolean> {
  const row: any = await queryOne(`SELECT aid, oid FROM ${table('cert_deploy')} WHERE id = ?`, [taskId]);
  if (!row) return false;
  const accountOk = !Number(row.aid)
    ? checkLevel(user, 2)
    : !!(await getVisibleAccount('cert_account', Number(row.aid), user));
  if (!accountOk) return false;
  return canAccessCertOrder(Number(row.oid), user);
}

/**
 * 运行记录重跑：按原作业的 type + detail 重新入队执行。
 *
 * 不是所有历史作业都能重跑——只有登记在这里的类型才有执行器。
 * 没有执行器的类型明确拒绝（前端会提示回原页面重新发起），不插一条永远 pending 的假任务。
 * 重跑以「发起人」身份执行并重新校验权限：管理员替别人重跑，也不能越过可见性拿别人的资源。
 */
export async function buildRetryWorker(type: string, detail: any, user: any): Promise<RetryResult> {
  if (type === 'cert.orders.process' || type === 'cert.orders.renew') {
    const raw = Array.isArray(detail?.ids) ? detail.ids : [];
    const ids: number[] = [];
    for (const v of raw) {
      const id = Number(v);
      if (!Number.isInteger(id) || id <= 0 || ids.includes(id)) continue;
      if (await canAccessCertOrder(id, user)) ids.push(id);
    }
    if (!ids.length) return { error: '原任务涉及的证书订单已不存在或无权访问' };
    return {
      total: ids.length,
      run: async (progress, signal) => {
        let done = 0;
        let failed = 0;
        const results: any[] = [];
        for (const id of ids) {
          if (signal.aborted) break;
          try {
            const code = await new CertOrderService(id).process(true);
            if (signal.aborted) break;
            if (code === 3) {
              await processOrderLink(id).catch(() => undefined);
              certOrderSend(id, true).catch(() => undefined);
              await emitEvent('cert.order.issued', { order_id: id });
            } else if (code < 0) {
              failed += 1;
              await emitEvent('cert.order.failed', { order_id: id, status: code });
            }
            results.push({ id, code, ok: code >= 0 });
          } catch (e: any) {
            failed += 1;
            const error = e?.message || '处理失败';
            results.push({ id, ok: false, error });
            await emitEvent('cert.order.failed', { order_id: id, error });
          }
          done += 1;
          await progress(done, failed, results);
        }
        return results;
      },
    };
  }

  if (type === 'cert.deploy.process') {
    const raw = Array.isArray(detail?.ids) ? detail.ids : [];
    const ids: number[] = [];
    for (const v of raw) {
      const id = Number(v);
      if (!Number.isInteger(id) || id <= 0 || ids.includes(id)) continue;
      if (await canAccessDeployTask(id, user)) ids.push(id);
    }
    if (!ids.length) return { error: '原任务涉及的部署任务已不存在或无权访问' };
    return {
      total: ids.length,
      run: async (progress, signal) => {
        let done = 0;
        let failed = 0;
        const results: any[] = [];
        for (const id of ids) {
          if (signal.aborted) break;
          try {
            await new CertDeployService(id).process(true);
            if (signal.aborted) break;
            const row: any = await queryOne(`SELECT status, error FROM ${table('cert_deploy')} WHERE id = ?`, [id]);
            if (Number(row?.status) === 1) {
              certDeploySend(id, true).catch(() => undefined);
              await emitEvent('cert.deploy.success', { task_id: id });
              results.push({ id, ok: true });
            } else {
              failed += 1;
              certDeploySend(id, false).catch(() => undefined);
              const error = String(row?.error || '部署未完成');
              await emitEvent('cert.deploy.failed', { task_id: id, error });
              results.push({ id, ok: false, error });
            }
          } catch (e: any) {
            failed += 1;
            const error = e?.message || '部署失败';
            certDeploySend(id, false).catch(() => undefined);
            await emitEvent('cert.deploy.failed', { task_id: id, error });
            results.push({ id, ok: false, error });
          }
          done += 1;
          await progress(done, failed, results);
        }
        return results;
      },
    };
  }

  if (type === 'expire.scan') {
    if (!checkLevel(user, 2)) return { error: '到期扫描属于管理员操作，当前账号无权重跑' };
    return {
      total: 1,
      run: async (progress) => {
        const outcome = await withDistributedLockResult('dnsmgr:expire', async () => {
          await expireNoticeTask();
        });
        if (!outcome.locked) throw new Error('已有到期扫描正在执行，请稍后再试');
        await progress(1, 0, { done: true });
        return { done: true };
      },
    };
  }

  if (type.startsWith('dmonitor.run:')) {
    const taskId = Number(type.split(':')[1] || detail?.task_id || 0);
    const task: any = await queryOne(`SELECT * FROM ${table('dmtask')} WHERE id = ?`, [taskId]);
    if (!task) return { error: '原任务对应的拨测任务已不存在' };
    if (!(await canAccessDomainAccount(Number(task.did), user))) {
      return { error: '原任务涉及的域名已无权访问' };
    }
    return {
      total: 1,
      dedupeGlobal: true,
      run: async (progress) => {
        const fresh: any = await queryOne(`SELECT * FROM ${table('dmtask')} WHERE id = ?`, [taskId]);
        if (!fresh) throw new Error('任务不存在');
        await runMonitorTask(fresh);
        const last: any = await queryOne(
          `SELECT * FROM ${table('dmlog')} WHERE taskid = ? ORDER BY id DESC LIMIT 1`,
          [taskId],
        );
        await progress(1, 0, { last: last || null });
        return { last: last || null };
      },
    };
  }

  return { error: '该类型的任务不支持从运行记录重跑，请回原页面重新发起' };
}
