import { WangsuDeploy } from './wangsu.js';

// CDNetworks 与网宿科技同源，共用 CDN Pro / 证书管理接口协议，仅 API 域名不同
export class CdnetworksDeploy extends WangsuDeploy {
  constructor(config: Record<string, any>) {
    super(config);
    this.baseUrl = 'https://api.cdnetworks.com';
  }
}
