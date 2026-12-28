import { randomBytes } from 'node:crypto';
import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { query, queryOne, table } from '../db.js';
import { getCertProvider, certConfig } from './cert/factory.js';
import { addDns, delDns, verifyDns } from './certDns.js';
import { appendLog, fmtDateTime, logDir, safeProcessId } from './util.js';
import type { CertProvider } from './cert/types.js';

const LOG_DIR = logDir();
export const STATUS_LABEL: Record<number, string> = {
  0: '待提交', 1: '待验证', 2: '正在验证', 3: '已签发', 4: '已吊销',
  [-1]: '购买证书失败', [-2]: '创建订单失败', [-3]: '添加DNS失败', [-4]: '验证DNS失败',
  [-5]: '验证订单失败', [-6]: '订单验证未通过', [-7]: '签发证书失败',
};

const RETRY_INTERVAL = [60, 180, 300, 600, 600];
const DOMAIN_NAMES_TTL_MS = 60_000;
let domainNamesCache: { at: number; list: string[] } | null = null;

export function invalidateDomainNamesCache(): void {
  domainNamesCache = null;
}

import { decryptConfig, encryptConfig, encryptText } from './secret.js';
import { loadAccountConfig } from './accounts/taskConfig.js';

function safeJson(s: string | null): any {
  if (!s) return null;
  return decryptConfig(s);
}

export function genSid(): string {
  return Date.now().toString(36) + randomBytes(6).toString('hex');
}

// PFX 生成统一实现在 lib/cert/utils.ts，避免多处重复；此处仅做转发以保持既有导入路径。
export { buildPfx } from './cert/utils.js';

export class CertOrderService {
  private client!: CertProvider;
  private aid!: number;
  private atype!: string;
  private ownerUid = 0;
  private order: any;
  private info: any;
  private dnsList: any;
  private domainList!: string[];
  private cnameDomainList: number[] = [];
  private domainsAliasList: Record<string, string> = {};
  private leaseToken: string | null = null;

  constructor(private oid: number) {}

  private async load() {
    const order = await queryOne(`SELECT * FROM ${table('cert_order')} WHERE id = ?`, [this.oid]);
    if (!order) throw new Error('该证书订单不存在');
    this.order = order;
    this.aid = order.aid;

    const account = await queryOne(`SELECT * FROM ${table('cert_account')} WHERE id = ?`, [this.aid]);
    if (!account) throw new Error('该证书账户不存在');
    this.atype = account.type;
    // 证书账户的归属用户：同名域名存在于多个云账户时，用它选择正确的 DNS 账户
    this.ownerUid = Number(account.owner_uid || 0);
    const config = await loadAccountConfig(account);
    const ext = safeJson(account.ext);
    this.client = getCertProvider(account.type, config, ext);
    if (!this.client) throw new Error('该证书类型不存在');

    const domains = await query(`SELECT domain FROM ${table('cert_domain')} WHERE oid = ? ORDER BY sort ASC`, [this.oid]);
    this.domainList = domains.map((d: any) => d.domain);
    if (!this.domainList.length) throw new Error('该证书订单没有绑定域名');
    this.info = safeJson(order.info);
    this.dnsList = safeJson(order.dns);
  }

  private async ensureLoaded() {
    if (!this.client) await this.load();
  }

  private saveLog(txt: string) {
    const processid = safeProcessId(this.order.processid);
    if (!processid) return;
    appendLog(join(LOG_DIR, processid + '.log'), txt + '\n');
  }

  private async saveResult(status: number, error: string | null = null, retrytime: string | null = null) {
    this.order.status = status;
    let err = error;
    if (err && err.length > 300) err = err.slice(0, 300);
    const update: any = {
      status,
      error: err ? err.replace(/[\r\n]/g, '') : null,
      updatetime: new Date(),
      retrytime: retrytime ? new Date(retrytime) : null,
    };
    if (status < 0 || retrytime) {
      this.order.retry = (this.order.retry || 0) + 1;
      update.retry = this.order.retry;
    }
    const token = this.leaseToken;
    if (token) {
      const res: any = await query(`UPDATE ${table('cert_order')} SET ? WHERE id = ? AND processid = ?`, [update, this.oid, token]);
      if (!res || !res.affectedRows) {
        if (err) this.saveLog('[Error] ' + err);
        throw new Error('订单处理锁已失效，结果未写入');
      }
    } else {
      await query(`UPDATE ${table('cert_order')} SET ? WHERE id = ?`, [update, this.oid]);
    }
    if (err) this.saveLog('[Error] ' + err);
  }

  private async resetRetry() {
    if ((this.order.retry || 0) > 0) {
      this.order.retry = 0;
      await this.updateLeased(`UPDATE ${table('cert_order')} SET retry = 0, retrytime = NULL WHERE id = ?`, [this.oid]);
    }
  }

  private async resetRetry2() {
    if ((this.order.retry2 || 0) > 0) {
      this.order.retry2 = 0;
      await this.updateLeased(`UPDATE ${table('cert_order')} SET retry2 = 0, retrytime = NULL WHERE id = ?`, [this.oid]);
    }
  }

  /** 持租约时写回订单必须带上 processid，避免超时被抢占后旧 worker 覆盖新结果。 */
  private async updateLeased(sql: string, params: any[]): Promise<void> {
    const token = this.leaseToken;
    if (!token) {
      await query(sql, params);
      return;
    }
    const res: any = await query(`${sql} AND processid = ?`, [...params, token]);
    if (!res || !res.affectedRows) throw new Error('订单处理锁已失效，结果未写入');
  }

  private async takeLock(expectedStatus?: number): Promise<string> {
    // 每次加锁都必须换新租约令牌。若沿用数据库里旧 worker 的 processid，
    // 超时抢占后旧 worker 的 unlock 仍能匹配并释放新锁，导致第三个 worker 再次处理同一订单。
    const token = genSid();
    const statusCond = expectedStatus === undefined ? '' : ' AND status = ?';
    const params = expectedStatus === undefined ? [token, this.oid] : [token, this.oid, expectedStatus];
    const res: any = await query(
      `UPDATE ${table('cert_order')} SET islock = 1, locktime = NOW(), processid = ? WHERE id = ?${statusCond} AND (islock = 0 OR islock IS NULL OR locktime IS NULL OR locktime < DATE_SUB(NOW(), INTERVAL 1 HOUR))`,
      params,
    );
    if (!res || !res.affectedRows) throw new Error(expectedStatus === undefined ? '订单正在处理中，请稍后再试' : '订单状态已变化或正在处理中，请稍后再试');
    this.leaseToken = token;
    if (this.order) this.order.processid = token;
    return token;
  }

  private async releaseLock(token: string): Promise<void> {
    try {
      // 只释放仍属于本次租约的锁；已被超时抢占/已被重置时不再误释放他人锁。
      // 同时把本次令牌记为 last_processid，处理结束后仍能定位日志文件。
      await query(
        `UPDATE ${table('cert_order')} SET islock = 0, processid = NULL, last_processid = ? WHERE id = ? AND processid = ? AND islock = 1`,
        [token, this.oid, token],
      );
    } finally {
      if (this.leaseToken === token) this.leaseToken = null;
    }
  }

  private async lockOrder(expectedStatus?: number): Promise<string> {
    return this.takeLock(expectedStatus);
  }

  private async unlockOrder(token: string) {
    if (token) await this.releaseLock(token);
  }

  /**
   * 编辑/删除/手工重置与调度器共用同一把租约锁。
   * 调用方在回调内完成 reset/UPDATE/DELETE，锁一直持有到事务结束，避免“检查 islock 后
   * 调度器刚好抢锁，reset 又把锁清掉”的竞态。
   */
  async withMutationLock<T>(fn: () => Promise<T>): Promise<T> {
    const token = await this.takeLock();
    try {
      // 清理本订单写入的挑战记录；账户缺失/旧订单无法加载时仍允许管理员修正配置。
      try {
        await this.ensureLoaded();
        await this.delDns();
      } catch {
        /* ignore */
      }
      return await fn();
    } finally {
      await this.releaseLock(token).catch(() => undefined);
    }
  }

  private async checkDomains() {
    const cname = certConfig[this.atype]?.cname ?? false;
    for (let domain of this.domainList) {
      const mainDomain = await this.getMainDomain(domain);
      let drow = await queryOne(`SELECT name FROM ${table('domain')} WHERE name = ?`, [mainDomain]);
      if (!drow) {
        drow = await queryOne(`SELECT A.name AS alias, B.name AS maindomain FROM ${table('domain_alias')} A JOIN ${table('domain')} B ON A.did = B.id WHERE A.name = ?`, [mainDomain]);
        if (drow) {
          this.domainsAliasList[drow.alias] = drow.maindomain;
        }
      }
      if (!drow) {
        if (domain.startsWith('*.')) domain = domain.slice(2);
        const cnameRow = await queryOne(`SELECT id FROM ${table('cert_cname')} WHERE domain = ? AND status = 1`, [domain]);
        if (!cname || !cnameRow) {
          throw new Error('域名' + domain + '未在本系统添加');
        } else {
          this.cnameDomainList.push(cnameRow.id);
        }
      }
    }
  }

  private domainNames: string[] | null = null;

  private async getMainDomain(host: string): Promise<string> {
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':')) return host;
    // 域名/别名列表是站点级数据，多个订单共用同一份短 TTL 缓存；
    // 每个订单实例各查一次会在域名多、续签轮次长时放大 CPU 与内存开销。
    if (!domainNamesCache || Date.now() - domainNamesCache.at > DOMAIN_NAMES_TTL_MS) {
      const rows = await query(`SELECT name FROM ${table('domain')}`);
      const aliasRows = await query(`SELECT name FROM ${table('domain_alias')}`);
      domainNamesCache = {
        at: Date.now(),
        list: [...rows.map((r: any) => r.name), ...aliasRows.map((r: any) => r.name)].sort((a, b) => b.length - a.length),
      };
    }
    this.domainNames = domainNamesCache.list;
    for (const d of this.domainNames) {
      if (host === d || host.endsWith('.' + d)) return d;
    }
    return host;
  }

  async process(isManual = false): Promise<number> {
    const pre: any = await queryOne(`SELECT * FROM ${table('cert_order')} WHERE id = ?`, [this.oid]);
    if (!pre) throw new Error('该证书订单不存在');
    this.order = pre;
    // 已签发：直接返回成功；已吊销（4）不得被当作成功，否则会误发「签发成功」通知并创建 CDN 联动部署
    if (Number(pre.status) === 4) {
      this.saveLog('证书订单已吊销，跳过处理');
      return 4;
    }
    if (Number(pre.status) === 3) return 3;

    const expectedStatus = Number(pre.status);
    const token = await this.lockOrder(expectedStatus);
    try {
      // 拿到租约后立刻落一行日志：否则处理刚开始（或进程被重启/中断）时
      // 订单已有 processid 但日志文件还没创建，前端查看日志会提示「日志文件不存在」。
      this.saveLog(new Date().toISOString() + ' - 开始处理证书订单 #' + this.oid + '（状态 ' + expectedStatus + '）');
      try {
        await this.load();
      } catch (e: any) {
        if (this.order) await this.saveResult(-1, e?.message || '证书订单加载失败').catch(() => undefined);
        throw e;
      }
      if (Number(this.order.status) !== expectedStatus) return Number(this.order.status);

      if ((this.order.retry2 || 0) >= 3 && !isManual) {
        const msg = '已超出最大重试次数(' + (this.order.error || '未知错误') + ')';
        await this.saveResult(Number(this.order.status) < 0 ? Number(this.order.status) : -7, msg);
        await query(`UPDATE ${table('cert_order')} SET retry2 = 3, retrytime = NULL, updatetime = NOW() WHERE id = ? AND processid = ?`, [this.oid, token]);
        this.order.retry2 = 3;
        throw new Error(msg);
      }

      if (this.order.status != 1 && this.order.status != 2 && this.order.retry >= 3 && !isManual) {
        if ([-1, -2, -3, -4, -5, -6, -7].includes(this.order.status)) {
          await this.cancel();
          // -3/-4 可能已写入过挑战记录，一并清理，避免残留 TXT
          if (this.order.status <= -3) await this.delDns();
          const nextRetry2 = (this.order.retry2 || 0) + 1;
          if (nextRetry2 >= 3) {
            const msg = '已超出最大重试次数(' + (this.order.error || '未知错误') + ')';
            await this.saveResult(this.order.status, msg);
            await query(`UPDATE ${table('cert_order')} SET retry2 = ?, retrytime = NULL, updatetime = NOW() WHERE id = ? AND processid = ?`, [nextRetry2, this.oid, token]);
            this.order.retry2 = nextRetry2;
            throw new Error(msg);
          }
          const res: any = await query(
            `UPDATE ${table('cert_order')} SET status = 0, retry = 0, retrytime = NULL, updatetime = NOW(), retry2 = retry2 + 1 WHERE id = ? AND processid = ?`,
            [this.oid, token],
          );
          if (!res || !res.affectedRows) throw new Error('订单处理锁已失效，结果未写入');
          this.order.status = 0;
          this.order.retry = 0;
          this.order.retry2 = nextRetry2;
        } else {
          throw new Error('已超出最大重试次数(' + this.order.error + ')');
        }
      }

      try {
        await this.checkDomains();
      } catch (e: any) {
        await this.saveResult(-3, e?.message || '域名前置校验失败');
        throw e;
      }

      return await this.processOrder(isManual);
    } finally {
      await this.unlockOrder(token);
    }
  }

  private async processOrder(isManual: boolean): Promise<number> {
    this.client.setLogger((txt) => this.saveLog(txt));

    if (this.order.status == 0 || this.order.status == -1) {
      this.saveLog(new Date().toISOString() + ' - 开始购买证书');
      await this.buyCert();
    }
    if (this.order.status == 0 || this.order.status == -2) {
      this.saveLog(new Date().toISOString() + ' - 开始创建订单');
      await this.createOrder();
    }
    if (isManual && this.order.status == -3 && (await verifyDns(this.dnsList || {}))) {
      await this.saveResult(1);
      this.saveLog('检测到DNS记录已添加成功');
      return 1;
    }
    if (this.order.status == 0 || this.order.status == -3) {
      this.saveLog(new Date().toISOString() + ' - 开始添加DNS记录');
      await this.addDns();
      this.saveLog('添加DNS记录成功，请等待生效后进行验证...');
      if (certConfig[this.atype]?.cname) {
        await this.updateLeased(`UPDATE ${table('cert_order')} SET retrytime = ? WHERE id = ?`, [new Date(Date.now() + 180 * 1000), this.oid]);
      }
      return 1;
    }
    if (this.order.status == 1 || this.order.status == -4) {
      await this.verifyDnsStep();
    }
    if (this.order.status == 1 || this.order.status == -5) {
      this.saveLog(new Date().toISOString() + ' - 开始验证订单');
      await this.authOrder();
    }
    if (this.order.status == 2 || this.order.status == -6) {
      this.saveLog(new Date().toISOString() + ' - 开始查询验证结果');
      await this.getAuthStatus();
    }
    if (this.order.status == 2 || this.order.status == -7) {
      this.saveLog(new Date().toISOString() + ' - 开始签发证书');
      await this.finalizeOrder();
    }
    await this.delDns();
    await this.resetRetry2();
    this.saveLog('[Success] 证书签发成功');
    await query(`UPDATE ${table('cert_deploy')} SET status = 0, retry = 0, retrytime = NULL, issend = 0 WHERE oid = ?`, [this.oid]);
    return 3;
  }

  async buyCert() {
    try {
      const res = await this.client.buyCert(this.domainList, this.info);
      if (res) this.info = res;
    } catch (e: any) {
      await this.saveResult(-1, e.message);
      throw e;
    }
    if (this.info) {
      await this.updateLeased(`UPDATE ${table('cert_order')} SET info = ? WHERE id = ?`, [encryptConfig(this.info), this.oid]);
    }
    this.order.status = 0;
    await this.resetRetry();
  }

  async createOrder() {
    try {
      try {
        const { dnsList, order } = await this.client.createOrder(this.domainList, this.order.keytype, this.order.keysize, this.info);
        this.dnsList = dnsList;
        this.info = order;
      } catch (e: any) {
        if (String(e.message).includes('KeyID header contained an invalid account URL')) {
          const ext = await this.client.register();
          if (ext) {
            await query(`UPDATE ${table('cert_account')} SET ext = ? WHERE id = ?`, [encryptConfig(ext), this.aid]);
          }
          const { dnsList, order } = await this.client.createOrder(this.domainList, this.order.keytype, this.order.keysize, this.info);
          this.dnsList = dnsList;
          this.info = order;
        } else {
          throw e;
        }
      }
    } catch (e: any) {
      await this.saveResult(-2, e.message);
      throw e;
    }

    for (const [alias, mainDomain] of Object.entries(this.domainsAliasList)) {
      if (this.dnsList[alias]) {
        if (!this.dnsList[mainDomain]) this.dnsList[mainDomain] = this.dnsList[alias];
        else this.dnsList[mainDomain] = this.dnsList[mainDomain].concat(this.dnsList[alias]);
        delete this.dnsList[alias];
      }
    }

    await this.updateLeased(
      `UPDATE ${table('cert_order')} SET info = ?, dns = ? WHERE id = ?`,
      [encryptConfig(this.info), encryptConfig(this.dnsList), this.oid],
    );

    if (this.dnsList && Object.keys(this.dnsList).length) {
      let dnsTxt = '需验证的DNS记录如下:';
      for (const [mainDomain, list] of Object.entries(this.dnsList)) {
        for (const row of list as any[]) {
          dnsTxt += '\n主机记录: ' + row.name + '.' + mainDomain + ' 类型: ' + row.type + ' 记录值: ' + row.value;
        }
      }
      this.saveLog(dnsTxt);
    }
    this.order.status = 0;
    await this.resetRetry();
  }

  async verifyDnsStep() {
    const ok = await verifyDns(this.dnsList || {});
    if (!ok) {
      if (this.order.retry >= 10) {
        await this.saveResult(-4, '未查询到DNS解析记录');
      } else {
        this.saveLog('未查询到DNS解析记录(尝试第' + (this.order.retry + 1) + '次)');
        const iv = RETRY_INTERVAL[this.order.retry] ?? 1800;
        await this.saveResult(1, null, fmtDateTime(new Date(Date.now() + iv * 1000)));
      }
      throw new Error('未查询到DNS解析记录(尝试第' + this.order.retry + '次)，请稍后再试');
    }
    this.order.status = 1;
    await this.resetRetry();
  }

  async authOrder() {
    try {
      await this.client.authOrder(this.domainList, this.info);
    } catch (e: any) {
      await this.saveResult(-5, e.message);
      throw e;
    }
    await this.saveResult(2);
    await this.resetRetry();
  }

  async getAuthStatus() {
    let status: boolean;
    try {
      status = await this.client.getAuthStatus(this.domainList, this.info);
    } catch (e: any) {
      await this.saveResult(-6, e.message);
      throw e;
    }
    if (!status) {
      if (this.order.retry >= 10) {
        await this.saveResult(-6, '订单验证未通过');
      } else {
        this.saveLog('订单验证未通过(尝试第' + (this.order.retry + 1) + '次)');
        const iv = RETRY_INTERVAL[this.order.retry] ?? 1800;
        await this.saveResult(2, null, fmtDateTime(new Date(Date.now() + iv * 1000)));
      }
      throw new Error('订单验证未通过(尝试第' + this.order.retry + '次)，请稍后再试');
    }
    this.order.status = 2;
    await this.resetRetry();
  }

  async finalizeOrder() {
    let result: any;
    try {
      result = await this.client.finalizeOrder(this.domainList, this.info, this.order.keytype, this.order.keysize);
    } catch (e: any) {
      await this.saveResult(-7, e.message);
      throw e;
    }
    await this.updateLeased(
      `UPDATE ${table('cert_order')} SET fullchain = ?, privatekey = ?, issuer = ?, issuetime = ?, expiretime = ? WHERE id = ?`,
      [
        result.fullchain,
        encryptText(result.private_key),
        result.issuer,
        new Date(result.validFrom * 1000),
        new Date(result.validTo * 1000),
        this.oid,
      ],
    );
    await this.saveResult(3);
    await this.resetRetry();
  }

  async revoke() {
    // 吊销与签发/续签共用订单租约：否则 CA 吊销期间调度器仍可能写回 fullchain/privatekey。
    await this.withMutationLock(async () => {
      await this.revokeLocked();
    });
  }

  /**
   * 在「已持有订单租约」的前提下执行吊销，内部不再重复 takeLock。
   * 供 revoke() 与已在 withMutationLock 内复检的联动删除流程（certLink.ts）调用，
   * 避免同一订单嵌套加锁导致 takeLock 失败、被误报为“订单正在处理中”。
   * 注意：调用方必须已持有该订单的租约，且已完成 ensureLoaded。
   */
  async revokeLocked() {
    this.client.setLogger((txt) => this.saveLog(txt));
    await this.client.revoke(this.info, this.order.fullchain);
    await this.saveResult(4);
  }

  async cancel() {
    await this.ensureLoaded();
    this.client.setLogger((txt) => this.saveLog(txt));
    if (this.order.status == 1 || this.order.status == 2 || this.order.status < -2) {
      try {
        await this.client.cancel(this.info);
      } catch {
        // ignore
      }
    }
  }

  async addDns() {
    if (!this.dnsList || !Object.keys(this.dnsList).length) {
      await this.saveResult(1);
      return;
    }
    try {
      await addDns(this.dnsList, (txt) => this.saveLog(txt), this.cnameDomainList.length > 0, this.ownerUid);
    } catch (e: any) {
      await this.saveResult(-3, e.message);
      throw e;
    }
    await this.saveResult(1);
    await this.resetRetry();
  }

  async delDns() {
    if (!this.dnsList || !Object.keys(this.dnsList).length) return;
    try {
      await delDns(this.dnsList, (txt) => this.saveLog(txt), true, this.ownerUid);
    } catch (e: any) {
      this.saveLog('[Error] ' + e.message);
    }
  }

  async reset() {
    // 与调度器共用租约锁：正在签发/验证的订单不能被管理员重置清锁。
    await this.withMutationLock(async () => {
      const prev: any = await queryOne(`SELECT last_processid FROM ${table('cert_order')} WHERE id = ?`, [this.oid]);
      await query(
        `UPDATE ${table('cert_order')} SET status = 0, retry = 0, retry2 = 0, retrytime = NULL, processid = NULL, last_processid = NULL, updatetime = NOW(), issend = 0, islock = 0 WHERE id = ?`,
        [this.oid],
      );
      // 本次租约令牌与上一次运行的日志都清理，避免同一订单残留多份历史日志
      for (const pid of [safeProcessId(this.order?.processid), safeProcessId(prev?.last_processid)]) {
        if (!pid) continue;
        const f = join(LOG_DIR, pid + '.log');
        if (existsSync(f)) unlinkSync(f);
      }
    });
  }
}
