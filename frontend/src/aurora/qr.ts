/**
 * 真正的二维码。
 *
 * 在这之前，绑定页画的是一个「伪码」：三个定位角是真的，数据区由 seed
 * 决定的随机点阵（见 account.ts 的 qrPath）。它看起来像二维码，扫不出任何东西——
 * 用户拿验证器对着屏幕比半天，App 只会说「不是有效的二维码」。
 *
 * 这里用 qrcode 库把服务端下发的 otpauth:// URI 编成 PNG dataURL。
 * 二维码里的内容必须和「手动输入密钥」那一栏是同一个东西，否则两种方式
 * 会绑出两个不同的验证器。
 */
import QRCode from 'qrcode';

const cache = new Map<string, string>();

/**
 * otpauth URI → PNG dataURL。
 *
 * 深色固定用近黑而不是主题色：二维码扫描依赖对比度，浅色主题下的
 * --text 是深灰，但换成强调色（比如品牌蓝）就会掉识别率。
 */
export async function qrDataUrl(text: string, px = 220): Promise<string> {
  const key = `${px}:${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const url = await QRCode.toDataURL(text, {
    width: px,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#0b1017ff', light: '#ffffffff' },
  });
  // 只留最近几条：密钥每次「启用」都会换，不清理会一直涨
  if (cache.size > 8) cache.clear();
  cache.set(key, url);
  return url;
}

/** 密钥按 4 位分组，方便手抄；已经是分组格式就不动 */
export function groupSecret(secret: string): string {
  const s = String(secret || '').replace(/\s+/g, '').toUpperCase();
  return s.replace(/(.{4})/g, '$1 ').trim();
}
