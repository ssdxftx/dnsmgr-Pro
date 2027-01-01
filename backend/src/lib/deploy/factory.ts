import { deployConfig, deployClassConfig } from './meta.js';
import type { DeployProvider } from './types.js';

export { deployConfig, deployClassConfig };

type DeployProviderCtor = new (config: Record<string, any>) => DeployProvider;

// 按需加载：52 个部署 provider 合计上万行，静态 import 会在启动时一次性解析全部模块。
// 只有真正用到某个类型时才动态 import，其余模块保持未加载。
const loaders: Record<string, () => Promise<DeployProviderCtor>> = {
  local: async () => (await import('./providers/local.js')).LocalDeploy,
  ftp: async () => (await import('./providers/ftp.js')).FtpDeploy,
  ssh: async () => (await import('./providers/ssh.js')).SshDeploy,
  btpanel: async () => (await import('./providers/btpanel.js')).BtpanelDeploy,
  nginxproxymanager: async () => (await import('./providers/nginxproxymanager.js')).NginxProxyManagerDeploy,
  lucky: async () => (await import('./providers/lucky.js')).LuckyDeploy,
  safeline: async () => (await import('./providers/safeline.js')).SafelineDeploy,
  samwaf: async () => (await import('./providers/samwaf.js')).SamwafDeploy,
  ksyun: async () => (await import('./providers/ksyun.js')).KsyunDeploy,
  baishan: async () => (await import('./providers/baishan.js')).BaishanDeploy,
  goedge: async () => (await import('./providers/goedge.js')).GoedgeDeploy,
  lecdn: async () => (await import('./providers/lecdn.js')).LecdnDeploy,
  uusec: async () => (await import('./providers/uusec.js')).UusecDeploy,
  cachefly: async () => (await import('./providers/cachefly.js')).CacheflyDeploy,
  gcore: async () => (await import('./providers/gcore.js')).GcoreDeploy,
  kuocai: async () => (await import('./providers/kuocai.js')).KuocaiDeploy,
  rainyun: async () => (await import('./providers/rainyun.js')).RainyunDeploy,
  ucloud: async () => (await import('./providers/ucloud.js')).UcloudDeploy,
  mwpanel: async () => (await import('./providers/mwpanel.js')).MwpanelDeploy,
  acepanel: async () => (await import('./providers/acepanel.js')).AcepanelDeploy,
  ratpanel: async () => (await import('./providers/ratpanel.js')).RatpanelDeploy,
  proxmox: async () => (await import('./providers/proxmox.js')).ProxmoxDeploy,
  xp: async () => (await import('./providers/xp.js')).XpDeploy,
  axisnow: async () => (await import('./providers/axisnow.js')).AxisnowDeploy,
  btwaf: async () => (await import('./providers/btwaf.js')).BtwafDeploy,
  cdnfly: async () => (await import('./providers/cdnfly.js')).CdnflyDeploy,
  synology: async () => (await import('./providers/synology.js')).SynologyDeploy,
  btwin: async () => (await import('./providers/btwin.js')).BtwinDeploy,
  fnos: async () => (await import('./providers/fnos.js')).FnosDeploy,
  opanel: async () => (await import('./providers/opanel.js')).OpanelDeploy,
  k8s: async () => (await import('./providers/k8s.js')).K8sDeploy,
  aws: async () => (await import('./providers/aws.js')).AwsDeploy,
  tencent: async () => (await import('./providers/tencent.js')).TencentDeploy,
  wangsu: async () => (await import('./providers/wangsu.js')).WangsuDeploy,
  cdnetworks: async () => (await import('./providers/cdnetworks.js')).CdnetworksDeploy,
  aliyun: async () => (await import('./providers/aliyun.js')).AliyunDeploy,
  unicloud: async () => (await import('./providers/unicloud.js')).UnicloudDeploy,
  amh: async () => (await import('./providers/amh.js')).AmhDeploy,
  baidu: async () => (await import('./providers/baidu.js')).BaiduDeploy,
  ctyun: async () => (await import('./providers/ctyun.js')).CtyunDeploy,
  directadmin: async () => (await import('./providers/directadmin.js')).DirectadminDeploy,
  cloudpanel: async () => (await import('./providers/cloudpanel.js')).CloudpanelDeploy,
  doge: async () => (await import('./providers/doge.js')).DogeDeploy,
  huawei: async () => (await import('./providers/huawei.js')).HuaweiDeploy,
  huoshan: async () => (await import('./providers/huoshan.js')).HuoshanDeploy,
  kangle: async () => (await import('./providers/kangle.js')).KangleDeploy,
  kangleadmin: async () => (await import('./providers/kangleadmin.js')).KangleadminDeploy,
  qiniu: async () => (await import('./providers/qiniu.js')).QiniuDeploy,
  qzyun: async () => (await import('./providers/qzyun.js')).QzyunDeploy,
  s3storage: async () => (await import('./providers/s3storage.js')).S3storageDeploy,
  upyun: async () => (await import('./providers/upyun.js')).UpyunDeploy,
  west: async () => (await import('./providers/west.js')).WestDeploy,
};

export function isDeployImplemented(type: string): boolean {
  return type in loaders;
}

export async function getDeployProvider(type: string, config: Record<string, any>): Promise<DeployProvider | null> {
  const load = loaders[type];
  if (!load) return null;
  const C = await load();
  return new C(config);
}
