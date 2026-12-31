export type Capability = 'dns' | 'cdn' | 'ca' | 'deploy' | 'storage';

export const CAP_META: Record<Capability, { label: string; cls: string }> = {
  dns: { label: '域名解析', cls: 'dns' },
  cdn: { label: '加速与边缘', cls: 'cdn' },
  ca: { label: '证书颁发', cls: 'cert' },
  deploy: { label: '部署通道', cls: 'deploy' },
  storage: { label: '对象存储', cls: 'storage' },
};

const PROVIDERS: Record<string, { name: string; initial: string; color: string }> = {
  aliyun: { name: '阿里云', initial: '阿', color: 'linear-gradient(135deg,#ffb15c,#ff6a3d)' },
  aliyun_esa: { name: '阿里云 ESA', initial: 'A', color: 'linear-gradient(135deg,#ffd08a,#f38020)' },
  aliyun_cdn: { name: '阿里云 CDN', initial: '阿', color: 'linear-gradient(135deg,#ffb15c,#ff6a3d)' },
  tencent: { name: '腾讯云', initial: '腾', color: 'linear-gradient(135deg,#7cc0ff,#3d7bff)' },
  tencent_edgeone: { name: '腾讯云 EdgeOne', initial: 'E', color: 'linear-gradient(135deg,#7cc0ff,#2f63ff)' },
  tencent_cdn: { name: '腾讯云 CDN', initial: '腾', color: 'linear-gradient(135deg,#7cc0ff,#3d7bff)' },
  volcengine_cdn: { name: '火山引擎 CDN', initial: '火', color: 'linear-gradient(135deg,#8ee9ff,#2f8dff)' },
  huawei_cdn: { name: '华为云 CDN', initial: '华', color: 'linear-gradient(135deg,#ff8a98,#e02b3c)' },
  baidu_cdn: { name: '百度智能云 CDN', initial: '百', color: 'linear-gradient(135deg,#8fc6ff,#2f6bff)' },
  qiniu_cdn: { name: '七牛云 CDN', initial: '七', color: 'linear-gradient(135deg,#8fe3ff,#1f8fff)' },
  baishan_cdn: { name: '白山云 CDN', initial: '白', color: 'linear-gradient(135deg,#9fe0d1,#0f9d8a)' },
  cdnetworks_cdn: { name: 'CDNetworks', initial: 'CN', color: 'linear-gradient(135deg,#b8c7ff,#4f63e6)' },
  wangsu_cdn: { name: '网宿 CDN', initial: '网', color: 'linear-gradient(135deg,#c9b6ff,#6b4fe6)' },
  kingsoft_cdn: { name: '金山云 CDN', initial: '金', color: 'linear-gradient(135deg,#ffd08a,#e68820)' },
  dnspod: { name: '腾讯云 DNSPod', initial: 'D', color: 'linear-gradient(135deg,#7cc0ff,#3d7bff)' },
  huawei: { name: '华为云', initial: '华', color: 'linear-gradient(135deg,#ff8a98,#e02b3c)' },
  baidu: { name: '百度云', initial: '百', color: 'linear-gradient(135deg,#8fc6ff,#2f6bff)' },
  volcengine: { name: '火山引擎', initial: '火', color: 'linear-gradient(135deg,#8ee9ff,#2f8dff)' },
  huoshan: { name: '火山引擎', initial: '火', color: 'linear-gradient(135deg,#8ee9ff,#2f8dff)' },
  jdcloud: { name: '京东云', initial: '京', color: 'linear-gradient(135deg,#ff9d9d,#e2231a)' },
  qingcloud: { name: '青云', initial: '青', color: 'linear-gradient(135deg,#8fe3c4,#0f9d63)' },
  cloudflare: { name: 'Cloudflare', initial: 'CF', color: 'linear-gradient(135deg,#ffd07a,#f38020)' },
  aws: { name: 'AWS Route 53', initial: 'AWS', color: 'linear-gradient(135deg,#cbb0ff,#8b5cf6)' },
  namesilo: { name: 'NameSilo', initial: 'N', color: 'linear-gradient(135deg,#9fd7ff,#2f8dff)' },
  spaceship: { name: 'Spaceship', initial: 'S', color: 'linear-gradient(135deg,#ffc6e5,#d6478e)' },
  goedge: { name: 'GoEdge', initial: 'G', color: 'linear-gradient(135deg,#a9f0d0,#0f9d63)' },
  baota: { name: '宝塔面板', initial: '堡', color: 'linear-gradient(135deg,#d6dff0,#5d6f89)' },
  letsencrypt: { name: "Let's Encrypt", initial: 'LE', color: 'linear-gradient(135deg,#ffe08a,#c9a227)' },
  zerossl: { name: 'ZeroSSL', initial: 'Z', color: 'linear-gradient(135deg,#9fe8ff,#1e8bd8)' },
  google: { name: 'Google SSL', initial: 'G', color: 'linear-gradient(135deg,#a8d5ff,#4285f4)' },
  litesl: { name: 'LiteSSL', initial: 'L', color: 'linear-gradient(135deg,#b8f7d4,#16a34a)' },
  manual: { name: '手动导入', initial: '手', color: 'linear-gradient(135deg,#d6dff0,#8b9bb4)' },
  ssh: { name: 'SSH', initial: 'SSH', color: 'linear-gradient(135deg,#d6dff0,#5d6f89)' },
  ftp: { name: 'FTP', initial: 'FTP', color: 'linear-gradient(135deg,#d6dff0,#5d6f89)' },
  s3: { name: 'S3 兼容存储', initial: 'S3', color: 'linear-gradient(135deg,#ffd7a8,#d97706)' },
};

export function providerMeta(type: string) {
  return (
    PROVIDERS[type] || {
      name: type || '未关联账户',
      initial: type ? type.slice(0, 2).toUpperCase() : '—',
      color: 'linear-gradient(135deg,#9fb0c9,#5d6f89)',
    }
  );
}

export function providerName(type: string) {
  return providerMeta(type).name;
}

export function visibilityLabel(v?: string) {
  return v === 'private' ? '私有账户' : '共享账户';
}

export function parseDate(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(String(v).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function daysUntil(v?: string | null): number | null {
  const d = parseDate(v);
  if (!d) return null;
  return Math.ceil((d.getTime() - Date.now()) / 86400000);
}

export function fmtDate(v?: string | null) {
  const d = parseDate(v);
  if (!d) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function expiryTone(days: number | null): 'ok' | 'warn' | 'danger' | '' {
  if (days === null) return '';
  if (days <= 7) return 'danger';
  if (days <= 30) return 'warn';
  if (days > 0) return 'ok';
  return 'danger';
}

export function accountCaps(a: any, kind: 'dns' | 'cdn' | 'cert'): Capability[] {
  if (kind === 'dns') return ['dns'];
  if (kind === 'cdn') return ['cdn'];
  const caps: Capability[] = ['ca'];
  if (Number(a?.deploy) === 1) caps.push('deploy');
  return caps;
}
