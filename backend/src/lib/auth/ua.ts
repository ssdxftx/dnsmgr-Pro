// 从 UA 里认浏览器、系统与主版本号。
//
// 只做能确定的判断，认不出来就写「未知」——比猜一个「Chrome 120」好：
// 安全页上的设备行是用来发现「这条不是我」的，写错型号反而让人以为是自己。
//
// 版本号只取主版本：完整版本在不同浏览器里含义不同，且对「是不是我的浏览器」
// 没有额外帮助；但主版本能区分同一台机器上的两个 Chrome（升级前后各一个会话）。

export interface UaInfo {
  browser: string;
  os: string;
}

function majorOf(s: string, re: RegExp): string {
  const m = s.match(re);
  return m && m[1] ? ` ${m[1]}` : '';
}

export function uaInfo(ua: string): UaInfo {
  const s = String(ua || '');
  if (!s) return { browser: '未知', os: '未知' };

  let browser = '未知';
  // 顺序有意义：Edge/Opera 的 UA 里也带 Chrome，Chrome 的带 Safari
  if (/Edg\//.test(s)) browser = 'Edge' + majorOf(s, /Edg\/(\d+)/);
  else if (/OPR\/|Opera/.test(s)) browser = 'Opera' + majorOf(s, /(?:OPR|Opera)\/(\d+)/);
  else if (/Firefox\//.test(s)) browser = 'Firefox' + majorOf(s, /Firefox\/(\d+)/);
  else if (/Chrome\//.test(s)) browser = 'Chrome' + majorOf(s, /Chrome\/(\d+)/);
  else if (/Safari\//.test(s)) browser = 'Safari' + majorOf(s, /Version\/(\d+)/);
  else if (/curl\//i.test(s)) browser = 'curl' + majorOf(s, /curl\/(\d+)/i);
  else if (/python|axios|node-fetch|Go-http|okhttp/i.test(s)) browser = '脚本';
  else if (/PostmanRuntime/i.test(s)) browser = 'Postman';

  let os = '未知';
  if (/iPhone|iPad|iPod/.test(s)) os = 'iOS';
  else if (/Android/.test(s)) os = 'Android';
  else if (/Mac OS X|Macintosh/.test(s)) os = 'macOS';
  else if (/Windows/.test(s)) os = 'Windows';
  else if (/Linux/.test(s)) os = 'Linux';

  return { browser, os };
}
