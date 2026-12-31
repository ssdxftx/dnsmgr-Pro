import type { Component } from 'vue';
import {
  GridOutline,
  LayersOutline,
  ServerOutline,
  FlashOutline,
  PulseOutline,
  SettingsOutline,
  GlobeOutline,
  ShieldCheckmarkOutline,
  MapOutline,
  CloudOutline,
  TimeOutline,
  BarChartOutline,
  CalendarOutline,
  DocumentTextOutline,
  PeopleOutline,
  NotificationsOutline,
  KeyOutline,
  ArchiveOutline,
  InformationCircleOutline,
  FingerPrintOutline,
  SyncOutline,
  ColorPaletteOutline,
  CloudUploadOutline,
  CloudDownloadOutline,
  TimerOutline,
  ExtensionPuzzleOutline,
  CubeOutline,
  GitBranchOutline,
  RepeatOutline,
  SpeedometerOutline,
  AlarmOutline,
  AlertCircleOutline,
  WarningOutline,
  RadioOutline,
} from '@vicons/ionicons5';

export interface NavItem {
  label: string;
  path: string;
  icon: Component;
  count?: number;
  tag?: string;
  /** 已迁移的页面；false 时进入迁移占位页 */
  ready?: boolean;
}

export interface NavSection {
  key: string;
  label: string;
  kicker: string;
  title: string;
  icon: Component;
  items: NavItem[];
}

export const SECTIONS: NavSection[] = [
  {
    key: 'overview',
    label: '概览',
    kicker: '工作台',
    title: '概览',
    icon: GridOutline,
    items: [
      { label: '总览', path: '/v2/overview', icon: PulseOutline, ready: true },
      { label: '风险与待办', path: '/v2/inbox', icon: ShieldCheckmarkOutline, ready: true },
    ],
  },
  {
    key: 'assets',
    label: '资产',
    kicker: '域名与站点资产',
    title: '资产',
    icon: LayersOutline,
    items: [
      { label: '域名', path: '/v2/domains', icon: GlobeOutline, ready: true, count: 0 },
      { label: '加速域名', path: '/v2/cdn-domains', icon: GlobeOutline, ready: true, count: 0 },
      { label: '站点', path: '/v2/sites', icon: CloudOutline, ready: true, count: 0 },
      { label: '站点策略', path: '/v2/site-rules', icon: ExtensionPuzzleOutline, ready: true },
      { label: '边缘任务', path: '/v2/edge-tasks', icon: CloudDownloadOutline, ready: true },
      { label: '证书', path: '/v2/certificates', icon: ShieldCheckmarkOutline, ready: true },
      { label: '部署任务', path: '/v2/deploy', icon: CloudUploadOutline, ready: true },
      { label: '资产图谱', path: '/v2/graph', icon: MapOutline, ready: true },
    ],
  },
  {
    key: 'providers',
    label: '服务商',
    kicker: '账户与凭据',
    title: '服务商',
    icon: ServerOutline,
    items: [
      { label: '全部账户', path: '/v2/providers', icon: ServerOutline, ready: true, count: 0 },
      { label: '凭据轮换', path: '/v2/credentials', icon: KeyOutline, ready: true },
      { label: '域名解析', path: '/v2/providers?cap=dns', icon: GlobeOutline },
      { label: '加速与边缘', path: '/v2/providers?cap=cdn', icon: FlashOutline },
      { label: '证书颁发', path: '/v2/providers?cap=ca', icon: ShieldCheckmarkOutline },
      { label: 'ESA 接口控制台', path: '/v2/esa-console', icon: CloudOutline },
      { label: '部署账户', path: '/v2/deploy-accounts', icon: KeyOutline, ready: true },
      { label: '对象存储', path: '/v2/providers?cap=storage', icon: ServerOutline },
    ],
  },
  {
    key: 'automation',
    label: '自动化',
    kicker: '任务与调度',
    title: '自动化',
    icon: FlashOutline,
    items: [
      { label: '任务中心', path: '/v2/tasks', icon: FlashOutline, ready: true },
      { label: '定时变更', path: '/v2/schedules', icon: TimerOutline, ready: true },
      { label: '优选 IP', path: '/v2/optimize', icon: SpeedometerOutline, ready: true },
      { label: '失败重试', path: '/v2/retries', icon: RepeatOutline, ready: true },
      { label: '值班交接', path: '/v2/oncall', icon: AlarmOutline, ready: true },
      { label: '运行记录', path: '/v2/runs', icon: TimeOutline, ready: true },
      { label: '调度日历', path: '/v2/schedule', icon: CalendarOutline, ready: true },
    ],
  },
  {
    key: 'observability',
    label: '观测',
    kicker: '监控与审计',
    title: '观测',
    icon: BarChartOutline,
    items: [
      { label: '流量分析', path: '/v2/analytics', icon: BarChartOutline, ready: true },
      { label: '可用性', path: '/v2/availability', icon: PulseOutline, ready: true },
      { label: '告警中心', path: '/v2/alerts', icon: AlertCircleOutline, ready: true },
      { label: '事故复盘', path: '/v2/incidents', icon: WarningOutline, ready: true },
      { label: '解析监控', path: '/v2/probes', icon: RadioOutline, ready: true },
      { label: '审计日志', path: '/v2/audit', icon: DocumentTextOutline, ready: true },
    ],
  },
  {
    key: 'system',
    label: '系统',
    kicker: '平台管理',
    title: '系统',
    icon: SettingsOutline,
    items: [
      { label: '用户与权限', path: '/v2/users', icon: PeopleOutline, ready: true },
      { label: '变更审批', path: '/v2/approvals', icon: ShieldCheckmarkOutline, ready: true },
      { label: '单点登录', path: '/v2/sso', icon: FingerPrintOutline, ready: true },
      { label: '目录同步', path: '/v2/directory', icon: SyncOutline, ready: true },
      { label: '通知渠道', path: '/v2/notify', icon: NotificationsOutline, ready: true },
      { label: '集成与 API', path: '/v2/integrations', icon: KeyOutline, ready: true },
      { label: 'MCP 接入', path: '/v2/mcp', icon: CubeOutline, ready: true },
      { label: '备份与恢复', path: '/v2/backup', icon: ArchiveOutline, ready: true },
      { label: '系统参数', path: '/v2/settings', icon: SettingsOutline, ready: true },
      { label: '个人偏好', path: '/v2/preferences', icon: ColorPaletteOutline, ready: true },
      { label: '关于', path: '/v2/about', icon: InformationCircleOutline, ready: true },
    ],
  },
];

/**
 * 导航项是否命中当前路由。
 * 桌面侧栏、底部导航与移动端「全部功能」共用同一套判定：
 * 路径前缀命中 + 带 tab / cap 查询参数的入口按参数精确匹配。
 */
export function isNavItemActive(
  route: { path: string; query: Record<string, unknown> },
  item: NavItem,
): boolean {
  const [path, query] = item.path.split('?');
  const hit = route.path === path || (path !== '/v2/overview' && route.path.startsWith(`${path}/`));
  if (!hit) return false;
  const params = new URLSearchParams(query || '');
  const qtab = params.get('tab');
  if (qtab) return String(route.query.tab || '') === qtab;
  // 任务中心等页面用 tab 区分入口，带 tab 时不高亮父项
  if (route.query.tab) return false;
  const cap = params.get('cap');
  return String(route.query.cap || '') === String(cap || '');
}

export function sectionOf(path: string, sectionQuery?: string): NavSection {
  if (sectionQuery) {
    const found = SECTIONS.find((s) => s.key === sectionQuery);
    if (found) return found;
  }
  if (path.startsWith('/v2/providers')) return SECTIONS[2];
  if (path.startsWith('/v2/credentials')) return SECTIONS[2];
  if (path.startsWith('/v2/deploy-accounts')) return SECTIONS[2];
  if (path.startsWith('/v2/inbox')) return SECTIONS[0];
  if (path.startsWith('/v2/graph')) return SECTIONS[1];
  if (path.startsWith('/v2/domains')) return SECTIONS[1];
  if (path.startsWith('/v2/sites')) return SECTIONS[1];
  if (path.startsWith('/v2/cdn-domains')) return SECTIONS[1];
  if (path.startsWith('/v2/esa-console')) return SECTIONS[2];
  if (path.startsWith('/v2/site-rules')) return SECTIONS[1];
  if (path.startsWith('/v2/edge-tasks')) return SECTIONS[1];
  if (path.startsWith('/v2/certificates')) return SECTIONS[1];
  if (path.startsWith('/v2/deploy')) return SECTIONS[1];
  if (path.startsWith('/v2/tasks')) return SECTIONS[3];
  if (path.startsWith('/v2/schedules')) return SECTIONS[3];
  if (path.startsWith('/v2/optimize')) return SECTIONS[3];
  if (path.startsWith('/v2/retries')) return SECTIONS[3];
  if (path.startsWith('/v2/oncall')) return SECTIONS[3];
  if (path.startsWith('/v2/schedule')) return SECTIONS[3];
  if (path.startsWith('/v2/runs')) return SECTIONS[3];
  if (path.startsWith('/v2/analytics')) return SECTIONS[4];
  if (path.startsWith('/v2/audit')) return SECTIONS[4];
  if (path.startsWith('/v2/availability')) return SECTIONS[4];
  if (path.startsWith('/v2/alerts')) return SECTIONS[4];
  if (path.startsWith('/v2/incidents')) return SECTIONS[4];
  if (path.startsWith('/v2/probes')) return SECTIONS[4];
  if (path.startsWith('/v2/users')) return SECTIONS[5];
  if (path.startsWith('/v2/approvals')) return SECTIONS[5];
  if (path.startsWith('/v2/notify')) return SECTIONS[5];
  if (path.startsWith('/v2/integrations')) return SECTIONS[5];
  if (path.startsWith('/v2/mcp')) return SECTIONS[5];
  if (path.startsWith('/v2/backup')) return SECTIONS[5];
  if (path.startsWith('/v2/settings')) return SECTIONS[5];
  if (path.startsWith('/v2/about')) return SECTIONS[5];
  if (path.startsWith('/v2/account/security')) return SECTIONS[5];
  if (path.startsWith('/v2/sso')) return SECTIONS[5];
  if (path.startsWith('/v2/directory')) return SECTIONS[5];
  if (path.startsWith('/v2/preferences')) return SECTIONS[5];
  return SECTIONS[0];
}
