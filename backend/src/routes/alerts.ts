// 告警中心接口：一条读（overview）+ 四个动作（认领 / 静默 / 关闭 / 误报）。
//
// 所有动作都是「往 alert_state 写一行」，不碰告警本身——告警是派生的。
// 因此每个动作都必须先确认这个 id 现在还存在：否则会写出一条永远无法解除的幽灵状态，
// 下次同一个 id 再出现时，它一出生就是「已关闭」。

import type { FastifyInstance } from 'fastify';
import { findAlert } from '../lib/alerts/derive.js';
import { buildAlertOverview, silenceCapOf } from '../lib/alerts/overview.js';
import { getState, saveState, silenceUntil, nowStr } from '../lib/alerts/store.js';
import { audit } from '../lib/audit/context.js';

export default async function alertRoutes(app: FastifyInstance) {
  const auth = { preHandler: (app as any).authenticate };

  app.get('/api/alerts/overview', auth, async (req: any) => {
    const data = await buildAlertOverview(req.user);
    return { code: 0, data };
  });

  /** 认领：只表示「我接了」，不改告警的严重度和是否在响 */
  app.post('/api/alerts/ack', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    if (!id) return { code: -1, msg: '缺少告警编号' };

    const a = await findAlert(req.user, id);
    if (!a) return { code: -1, msg: '这条告警已经不在了（源头可能已恢复），刷新看看' };

    const st = await getState(id);
    if (st && (st.state === 'resolved' || st.state === 'false')) {
      return { code: -1, msg: '这条已经关闭了，不用再认领' };
    }
    if (st?.ack_at) return { code: 0, msg: '已经认领过了' };

    await saveState({
      id,
      fp: a.fp,
      state: 'acked',
      title: a.title,
      sev: a.sev,
      targetKind: a.target.kind,
      targetName: a.target.name,
      byUid: Number(req.user?.uid || 0),
      ackBy: String(req.user?.username || ''),
      ackAt: nowStr(),
    });
    audit(req, { summary: `认领告警：${a.title}`, targetType: 'alert', targetId: id });
    return { code: 0, msg: '已认领' };
  });

  /** 静默：只挡通知，不挡记录。上限由后端定，前端不自己写死 */
  app.post('/api/alerts/silence', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const minutes = Number(req.body?.minutes || 0);
    const reason = String(req.body?.reason || '').trim();
    if (!id) return { code: -1, msg: '缺少告警编号' };
    if (!minutes || minutes < 1) return { code: -1, msg: '静默时长至少 1 分钟' };
    if (!reason) return { code: -1, msg: '写一句为什么静默，方便下一个人判断' };

    const a = await findAlert(req.user, id);
    if (!a) return { code: -1, msg: '这条告警已经不在了，刷新看看' };

    const cap = silenceCapOf(a as any);
    if (!cap) return { code: -1, msg: '这类告警不允许静默' };
    if (minutes > cap) {
      return { code: -1, msg: `最长只能静默 ${cap >= 60 ? `${Math.round(cap / 60)} 小时` : `${cap} 分钟`}` };
    }

    const st = await getState(id);
    if (st && (st.state === 'resolved' || st.state === 'false')) {
      return { code: -1, msg: '这条已经关闭了，不用静默' };
    }

    await saveState({
      id,
      fp: a.fp,
      state: 'silenced',
      title: a.title,
      sev: a.sev,
      targetKind: a.target.kind,
      targetName: a.target.name,
      byUid: Number(req.user?.uid || 0),
      ackBy: st?.ack_by || String(req.user?.username || ''),
      ackAt: st?.ack_at ? String(st.ack_at) : null,
      silenceUntil: silenceUntil(minutes),
      silenceMin: minutes,
      reason: reason.slice(0, 200),
    });
    audit(req, { summary: `静默告警 ${minutes} 分钟：${a.title}`, targetType: 'alert', targetId: id, detail: { reason } });
    return { code: 0, msg: '已静默，期间仍会记录' };
  });

  /** 关闭：人判断问题已处理。必须写一句说明——三个月后回看，只有「已关闭」是没用的 */
  app.post('/api/alerts/resolve', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const note = String(req.body?.note || '').trim();
    if (!id) return { code: -1, msg: '缺少告警编号' };
    if (note.length < 2) return { code: -1, msg: '写一句怎么处理的，恢复记录里要留' };

    const a = await findAlert(req.user, id);
    if (!a) return { code: -1, msg: '这条告警已经不在了（源头可能已恢复），刷新看看' };

    await saveState({
      id,
      fp: a.fp,
      state: 'resolved',
      title: a.title,
      sev: a.sev,
      targetKind: a.target.kind,
      targetName: a.target.name,
      byUid: Number(req.user?.uid || 0),
      ackBy: String(req.user?.username || ''),
      ackAt: (await getState(id))?.ack_at || nowStr(),
      note: note.slice(0, 300),
    });
    audit(req, { summary: `关闭告警：${a.title}`, targetType: 'alert', targetId: id, detail: { note } });
    return { code: 0, msg: '已关闭' };
  });

  /** 误报：与关闭分开记。误报率高说明规则本身有问题，这条数据以后要拿来调阈值 */
  app.post('/api/alerts/false', auth, async (req: any) => {
    const id = Number(req.body?.id || 0);
    const reason = String(req.body?.reason || req.body?.note || '').trim();
    if (!id) return { code: -1, msg: '缺少告警编号' };
    if (reason.length < 2) return { code: -1, msg: '写一句为什么是误报' };

    const a = await findAlert(req.user, id);
    if (!a) return { code: -1, msg: '这条告警已经不在了（源头可能已恢复），刷新看看' };

    await saveState({
      id,
      fp: a.fp,
      state: 'false',
      title: a.title,
      sev: a.sev,
      targetKind: a.target.kind,
      targetName: a.target.name,
      byUid: Number(req.user?.uid || 0),
      ackBy: String(req.user?.username || ''),
      ackAt: (await getState(id))?.ack_at || nowStr(),
      reason: reason.slice(0, 200),
    });
    audit(req, { summary: `标记误报：${a.title}`, targetType: 'alert', targetId: id, detail: { reason } });
    return { code: 0, msg: '已记为误报' };
  });
}
