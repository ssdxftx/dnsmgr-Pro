/**
 * 关于 · 数据模型
 *
 * 这一页只展示后端真实返回的信息：
 *   - GET /api/about：名称、版本、仓库、许可证、MCP 旧版开关、数据库类型；管理员另有运行时字段
 *   - POST /api/about/check-update：真实的 GitHub 标签比对结果
 * 构建信息（前端版本 / 构建时间）由 Vite 在构建期注入，不编造 commit、镜像与更新日志。
 */

export interface AboutData {
  name: string;
  description: string;
  version: string;
  repo: string;
  license: string;
  updateRepo: string;
  mcpLegacy: boolean;
  db: string;
  /** 以下仅管理员可见 */
  node?: string;
  platform?: string;
  uptime?: number;
  startedAt?: string;
}

export const EMPTY_ABOUT: AboutData = {
  name: '',
  description: '',
  version: '',
  repo: '',
  license: '',
  updateRepo: '',
  mcpLegacy: false,
  db: '',
};

export interface UpdateInfo {
  current: string;
  latest: string | null;
  latestTag: string | null;
  hasUpdate: boolean;
  ahead: boolean;
  repo: string;
  releaseUrl: string | null;
  compareUrl: string | null;
  publishedAt: string | null;
  notes: string | null;
  checkedAt: string;
  cached: boolean;
  error: string | null;
}

export interface FrontendInfo {
  version: string;
  builtAt: string;
}

/** 运行时长：秒 → 「3 天 4 小时」 */
export function formatUptime(seconds?: number | null): string {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分钟`;
  if (m > 0) return `${m} 分钟`;
  return `${s} 秒`;
}

/** 前端构建时间：ISO → 本地可读时间 */
export function formatBuiltAt(iso: string): string {
  if (!iso) return '未知';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function versionState(backend: string, frontend: string): { same: boolean; label: string; tone: string } {
  if (!backend || !frontend) return { same: false, label: '版本未知', tone: 'neutral' };
  if (backend === frontend) return { same: true, label: '界面与服务版本一致', tone: 'ok' };
  return { same: false, label: '界面与服务版本不一致', tone: 'warn' };
}

export function updateLabel(update: UpdateInfo | null): { text: string; tone: string } {
  if (!update) return { text: '尚未检查', tone: 'neutral' };
  if (update.error) return { text: '检查失败', tone: 'warn' };
  if (update.hasUpdate) return { text: `v${update.latest || ''} 可用`, tone: 'warn' };
  if (update.ahead) return { text: '本地版本领先', tone: 'info' };
  return { text: '已是最新', tone: 'ok' };
}

/** 把 release notes 拆成可读行：去掉 markdown 标题符号与空行，最多 12 行 */
export function releaseLines(notes?: string | null): string[] {
  if (!notes) return [];
  return String(notes)
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/^[-*]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 12);
}

/** 诊断包：只包含真实字段，排障时给的那几行 */
export function buildDiagnostics(about: AboutData, fe: FrontendInfo, update: UpdateInfo | null): string {
  const lines = [
    '# dnsmgr Pro 诊断包',
    '',
    `生成时间: ${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    `产品: ${about.name || '—'} v${about.version || '—'} (${about.license || '—'})`,
    `服务版本: ${about.version || '—'}`,
    `界面版本: ${fe.version || '—'} · 构建于 ${formatBuiltAt(fe.builtAt)}`,
    `数据库: ${about.db || '—'}`,
    `仓库: ${about.repo || '—'}`,
    `MCP 旧版接口: ${about.mcpLegacy ? '已开启' : '未开启'}`,
    '',
    '## 运行环境（管理员可见）',
  ];
  if (about.node || about.platform || about.uptime !== undefined) {
    lines.push(`- Node ${about.node || '—'} · ${about.platform || '—'}`);
    lines.push(`- 运行时长 ${formatUptime(about.uptime)} · 启动于 ${formatBuiltAt(about.startedAt || '')}`);
  } else {
    lines.push('- 仅管理员可见');
  }
  lines.push('', '## 更新检查');
  if (!update) {
    lines.push('- 尚未检查');
  } else if (update.error) {
    lines.push(`- 检查失败：${update.error}（${update.checkedAt}）`);
  } else {
    lines.push(`- 当前 v${update.current} · 最新 ${update.latest ? `v${update.latest}` : '未知'}`);
    lines.push(`- 检查于 ${formatBuiltAt(update.checkedAt)}${update.cached ? '（缓存）' : ''}`);
  }
  lines.push('', '（已省略：域名、账号、令牌、证书私钥等敏感字段）');
  return lines.join('\n');
}
