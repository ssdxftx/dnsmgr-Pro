import type { Client, ConnectConfig } from 'ssh2';
import { X509Certificate } from 'node:crypto';
import { applyHostKeyVerification } from '../sshHostKey.js';
import { assertNotMetadataHost } from '../../netGuard.js';
import type { DeployProvider } from '../types.js';

// POSIX 单引号转义：整体包裹为单引号字符串，内部的单引号按 '\'' 处理。
// 用于把远端路径/证书字段安全地拼进 shell 命令，避免命令替换（$()、反引号）与分隔符注入。
function shq(s: string): string {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

// SQL 字面量单引号转义（''）
function sqlStr(s: string): string {
  return String(s).replace(/'/g, "''");
}

function positiveMs(value: any, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export class FnosDeploy implements DeployProvider {
  private config: Record<string, any>;
  private logger: ((txt: string) => void) | null = null;

  constructor(config: Record<string, any>) {
    this.config = config;
  }

  private log(txt: string) {
    if (this.logger) this.logger(txt);
  }

  private async connect(): Promise<Client> {
    const cfg = this.config;
    if (!cfg.host || !cfg.port || !cfg.username || !cfg.password) {
      throw new Error('必填参数不能为空');
    }
    if (!/^[a-zA-Z0-9.-]+$/.test(cfg.host)) {
      throw new Error('主机地址不合法');
    }
    const port = Number(cfg.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('SSH端口不合法');
    }

    const connectConfig: ConnectConfig = {
      host: cfg.host,
      port,
      username: cfg.username,
      password: cfg.password,
    };
    await assertNotMetadataHost(String(cfg.host));
    // 如配置了主机密钥指纹/公钥则严格校验，防止中间人攻击
    applyHostKeyVerification(connectConfig, cfg);

    // ssh2 体积较大且只在真正向飞牛主机部署时才会用到，按需加载以降低常驻内存
    const { Client } = await import('ssh2');
    return new Promise((resolve, reject) => {
      const conn = new Client();
      conn.on('ready', () => resolve(conn));
      conn.on('error', (err) => reject(new Error('SSH连接失败：' + err.message)));
      conn.connect(connectConfig);
    });
  }

  private exec(conn: Client, name: string, cmd: string): Promise<string> {
    return new Promise((resolve, reject) => {
      conn.exec(cmd, (err, stream) => {
        if (err) return reject(new Error(name + '执行命令失败'));
        let output = '';
        let errorOutput = '';
        let settled = false;
        const execTimeout = positiveMs(this.config.timeout, 120_000);
        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          fn();
        };
        // 远端命令不退出时不能无限挂起部署锁：超时后关闭通道并让任务进入可重试状态
        const timer = setTimeout(() => {
          try {
            stream.close();
          } catch {
            // ignore
          }
          finish(() => reject(new Error(name + '执行命令超时（' + Math.round(execTimeout / 1000) + ' 秒）')));
        }, execTimeout);
        stream.on('data', (d: Buffer) => (output += d.toString()));
        stream.stderr.on('data', (d: Buffer) => (errorOutput += d.toString()));
        // 未监听 error 时通道错误会升级为未捕获异常并中断整个部署进程
        stream.on('error', (e: any) => finish(() => reject(new Error(name + '执行命令失败：' + (e?.message || e)))));
        stream.on('close', (code: number) => {
          const errText = errorOutput.trim();
          if (errText) {
            if (errText.includes('a password is required')) {
              finish(() => reject(new Error('权限不足，请先配置 sudo 免密')));
            } else {
              finish(() => reject(new Error(name + '失败：' + errText)));
            }
            return;
          }
          if (code !== 0) {
            finish(() => reject(new Error(name + '失败：退出码 ' + code + (output.trim() ? ' ' + output.trim() : ''))));
            return;
          }
          if (output.length > 200) {
            finish(() => resolve(output));
          } else {
            this.log(name + '成功 ' + output.trim());
            finish(() => resolve(output));
          }
        });
      });
    });
  }

  async check(): Promise<void> {
    const conn = await this.connect();
    conn.end();
  }

  async deploy(fullchain: string, privatekey: string, config: Record<string, any>, _info: any): Promise<void> {
    const domains: string[] = config.domainList;
    if (!domains || domains.length === 0) throw new Error('没有设置要部署的域名');

    let certInfo: X509Certificate;
    try {
      certInfo = new X509Certificate(fullchain);
    } catch {
      throw new Error('证书解析失败');
    }

    const conn = await this.connect();
    try {
      const certAll = await this.exec(conn, '获取证书列表', 'cat /usr/trim/etc/network_cert_all.conf');
      let list: any[];
      try {
        list = JSON.parse(certAll);
      } catch {
        throw new Error('获取证书列表失败');
      }

      let success = 0;
      for (const row of list) {
        if (!row.san || !Array.isArray(row.san)) continue;
        const flag = row.san.some((domain: string) => domains.includes(domain));
        if (flag) {
          const certPath = row.certificate;
          const keyPath = row.privateKey;
          const certDir = certPath.replace(/\/[^/]*$/, '');
          const validFrom = Math.floor(new Date(certInfo.validFrom).getTime() / 1000) * 1000;
          const validTo = Math.floor(new Date(certInfo.validTo).getTime() / 1000) * 1000;
          const issuerCN = certInfo.issuer.match(/CN=([^,\n]+)/)?.[1] || '';
          // 证书/私钥内容经 base64 传输，避免内容中出现 EOF 分隔符或特殊字符破坏 heredoc
          const certB64 = Buffer.from(fullchain).toString('base64');
          const keyB64 = Buffer.from(privatekey).toString('base64');
          await this.exec(conn, '上传证书文件', 'printf %s ' + shq(certB64) + ' | base64 -d | sudo tee ' + shq(certPath) + ' > /dev/null');
          await this.exec(conn, '上传私钥文件', 'printf %s ' + shq(keyB64) + ' | base64 -d | sudo tee ' + shq(keyPath) + ' > /dev/null');
          // 目录与证书文件分别设权，私钥单独收紧为 0600，避免 -R 递归把私钥放开
          await this.exec(conn, '刷新目录权限', 'sudo chmod 0755 ' + shq(certDir));
          await this.exec(conn, '设置证书文件权限', 'sudo chmod 0644 ' + shq(certPath));
          await this.exec(conn, '设置私钥文件权限', 'sudo chmod 0600 ' + shq(keyPath));
          const psql = 'UPDATE cert SET  valid_to=' + validTo + ',valid_from=' + validFrom + ",issued_by='" + sqlStr(issuerCN) + "',updated_time=" + Date.now() + " WHERE private_key='" + sqlStr(keyPath) + "'";
          await this.exec(conn, '更新数据表', 'cd /tmp && sudo -u postgres psql -d trim_connect -c ' + shq(psql));
          this.log('证书 ' + row.domain + ' 更新成功');
          success++;
        }
      }
      if (success === 0) {
        throw new Error('没有要更新的证书');
      }
      await this.exec(conn, '重启webdav', 'sudo systemctl restart webdav.service');
      await this.exec(conn, '重启smbftpd', 'sudo systemctl restart smbftpd.service');
      await this.exec(conn, '重启trim_nginx', 'sudo systemctl restart trim_nginx.service');
    } finally {
      conn.end();
    }
  }

  setLogger(func: (txt: string) => void): void {
    this.logger = func;
  }
}
