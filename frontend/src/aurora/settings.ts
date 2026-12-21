/**
 * 系统参数 · 数据模型
 *
 * 这一页以前是照设计稿做的：8 组 40 多项「登录验证码 / 失败锁定阈值 / 默认 TTL」，
 * 后端一个都不认。真实的后端配置只有 34 个扁平键（见 routes/system.ts 的
 * SETTINGS_KEYS 白名单），语义是「邮件怎么发、Telegram 走哪个反代、旧版接口开不开」。
 *
 * 所以这里不再维护一张虚构的清单，而是**按后端的键建表单**：
 *   - key 就是数据库 config 表里的键，改一个字母就对不上
 *   - 后端没有的项不编，改不了的项不摆（vcode 就在白名单里但没人读，见下）
 *   - 值的类型从后端读取处的默认值反推，不靠想象
 *
 * 两个概念要分开：
 *   value  当前表单里的值（用户可改）
 *   base   加载时后端给的值（用来算 diff）
 * 敏感项后端回的是掩码 **********，既不能当值显示，也不能原样提交——
 * 提交掩码会被后端跳过，等于「以为改了其实没改」。所以 secret 项单独处理：
 * 空输入 = 不改，点「清除」才提交空串。
 */

export type SettingKind = 'switch' | 'seg' | 'number' | 'text' | 'secret' | 'tags';

export interface SettingOption {
  value: string | number;
  label: string;
}

export interface SettingItem {
  /** 后端 config 表的键，不是界面自造的 id */
  key: string;
  label: string;
  /** 改了影响谁、偏离默认会怎样 */
  desc: string;
  kind: SettingKind;
  value: any;
  /** 加载时的值，用于算 diff */
  base: any;
  scope: string;
  options?: SettingOption[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** 后端回了掩码：已经有值，但页面看不到明文 */
  masked?: boolean;
  /** 用户点了「清除」：保存时显式提交空串 */
  cleared?: boolean;
  /** 保存时需要重输登录密码（与后端 SENSITIVE_SETTING_RE 对齐） */
  risk?: boolean;
  hint?: string;
}

export interface SettingGroup {
  key: string;
  label: string;
  kicker: string;
  note: string;
  items: SettingItem[];
  /** 这个组有可用的「测试发送」接口 */
  test?: 'mail' | 'tgbot' | 'qqbot' | 'webhook';
}

/**
 * 与后端 routes/system.ts 的 SENSITIVE_SETTING_RE 逐字一致。
 * 后端按这个正则决定「保存时要不要重输登录密码」，前端按它决定「弹窗里要不要密码框」。
 * 两边不一致的后果：前端不弹框 → 后端拒绝 → 用户看到「请输入登录密码」但页面上没有输入框。
 */
export const SENSITIVE_KEY_RE =
  /^(proxy_|mail_|webhook_|custom_webhook_|tgbot_|wechat_|qqbot_|cron_|register_|backup_|legacy_|mcp_legacy_|audit_retain_days$)/;

const MASK = '**********';

const str = (cfg: Record<string, string>, k: string, d = '') => {
  const v = cfg?.[k];
  return v === undefined || v === null ? d : String(v);
};
const num = (cfg: Record<string, string>, k: string, d: number) => {
  const raw = cfg?.[k];
  if (raw === undefined || raw === null || String(raw).trim() === '') return d;
  const n = Number(raw);
  return Number.isFinite(n) ? n : d;
};
const bool = (cfg: Record<string, string>, k: string) => String(cfg?.[k] ?? '0') === '1';

function item(
  cfg: Record<string, string>,
  key: string,
  label: string,
  desc: string,
  kind: SettingKind,
  scope: string,
  extra: Partial<SettingItem> & { def?: any } = {},
): SettingItem {
  let value: any;
  let base: any;
  let masked = false;
  if (kind === 'switch') {
    value = base = bool(cfg, key);
  } else if (kind === 'number') {
    value = base = num(cfg, key, Number(extra.def ?? 0));
  } else if (kind === 'secret') {
    masked = str(cfg, key) === MASK;
    // 掩码不落进输入框：用户看到一串星号会以为是密码本身，改起来也不知道从哪删
    value = base = '';
  } else {
    value = base = str(cfg, key, String(extra.def ?? ''));
  }
  const { def: _drop, ...rest } = extra;
  return { key, label, desc, kind, value, base, scope, masked, ...rest };
}

/**
 * 后端 SETTINGS_KEYS 里有一个 vcode —— 登录验证码开关。
 * 它在白名单里、能存进去，但**没有任何一处代码读它**：开了也不会弹验证码。
 * 这种开关放进管理页比不放进更糟（用户以为开了就安全了），所以这一页不显示它。
 * 如果以后后端接上登录验证码，在「注册与访问」组里补一条即可。
 */
export function buildGroups(cfg: Record<string, string>): SettingGroup[] {
  const withRisk = (it: SettingItem): SettingItem => ({ ...it, risk: SENSITIVE_KEY_RE.test(it.key) });

  const groups: SettingGroup[] = [
    {
      key: 'mail',
      label: '邮件通知',
      kicker: '邮件',
      note: '告警、到期提醒与注册验证码均通过此渠道发送。不同发送方式需填写不同字段。',
      test: 'mail',
      items: [
        item(cfg, 'mail_type', '发信方式', '选择邮件发送方式。切换后已填写的配置会保留，可随时切回。', 'seg', '所有邮件', {
          options: [
            { value: '0', label: 'SMTP' },
            { value: '1', label: 'Sendcloud' },
            { value: '2', label: '阿里云邮件' },
          ],
        }),
        item(cfg, 'mail_smtp', 'SMTP 服务器', '仅 SMTP 方式使用。常见值：smtp.qq.com、smtp.163.com、smtp.exmail.qq.com。', 'text', 'SMTP'),
        item(cfg, 'mail_port', '端口', '465 / 994 使用隐式 TLS，587 使用 STARTTLS。端口配置错误时表现为连接超时，而非密码错误。', 'number', 'SMTP', {
          min: 1,
          max: 65535,
          def: 465,
          unit: '端口',
        }),
        item(cfg, 'mail_name', '发件邮箱', '同时作为 SMTP 登录用户名；在 Sendcloud / 阿里云下为「发件人地址」，需已在服务商侧完成验证。', 'text', '所有邮件'),
        item(cfg, 'mail_pwd', 'SMTP 密码 / 授权码', '多数邮箱需填写「客户端授权码」而非登录密码。留空表示不修改已保存的值。', 'secret', 'SMTP'),
        item(cfg, 'mail_apiuser', 'API 用户', 'Sendcloud 的 API_USER，或阿里云邮件推送的 AccessKey ID。', 'text', 'Sendcloud / 阿里云'),
        item(cfg, 'mail_apikey', 'API 密钥', 'Sendcloud 的 API_KEY，或阿里云 AccessKey Secret。留空表示不修改。', 'secret', 'Sendcloud / 阿里云'),
        item(cfg, 'mail_recv', '收件地址', '测试邮件与系统通知的默认收件人，多个地址请用英文逗号分隔。', 'text', '所有邮件'),
      ],
    },
    {
      key: 'tgbot',
      label: 'Telegram',
      kicker: 'Telegram',
      note: '如服务器无法直连 api.telegram.org，可填写自定义反向代理地址',
      test: 'tgbot',
      items: [
        item(cfg, 'tgbot_token', 'Bot Token', '@BotFather 给的令牌，形如 123456:ABC-DEF…。留空表示不修改。', 'secret', 'Telegram'),
        item(cfg, 'tgbot_chatid', 'Chat ID', '群或频道的 ID，通常为负数（如 -1001234567890）；私聊请填写用户 ID。', 'text', 'Telegram'),
        item(cfg, 'tgbot_topicid', '话题 ID', '群开启「话题」时消息发送至对应话题，0 表示发送至主频道。', 'number', 'Telegram', { min: 0, max: 999999, unit: '话题' }),
        item(cfg, 'tgbot_proxy', 'API 地址来源', '直连使用 api.telegram.org；反向代理适用于无法直连或需要审计出口流量的场景。', 'seg', 'Telegram', {
          options: [
            { value: '0', label: '直连' },
            { value: '2', label: '自定义' },
          ],
        }),
        item(cfg, 'tgbot_url', '反代地址', '仅在「自定义」时生效，例如 https://tg.example.com，地址需支持转发 /bot<token>/sendMessage。', 'text', 'Telegram'),
      ],
    },
    {
      key: 'wechat',
      label: '微信推送',
      kicker: '微信推送',
      note: '通过 WxPusher（wxpusher.zjiecode.com）发送：关注公众号后获取 UID，无需企业微信管理员',
      items: [
        item(cfg, 'wechat_apptoken', 'AppToken', 'WxPusher 应用页里的 AT_ 开头令牌。留空表示不修改。', 'secret', '微信推送'),
        item(cfg, 'wechat_appuid', '接收者 UID', '关注应用后生成的 UID_ 开头字符串；填错时接口返回「无有效接收人」。', 'text', '微信推送'),
      ],
    },
    {
      key: 'qqbot',
      label: 'QQ 机器人',
      kicker: 'QQ 机器人',
      note: '需先在 QQ 开放平台创建机器人，再通过绑定口令绑定接收人',
      test: 'qqbot',
      items: [
        item(cfg, 'qqbot_appid', 'AppID', 'QQ 开放平台机器人页的 AppID。', 'text', 'QQ 机器人'),
        item(cfg, 'qqbot_appsecret', 'AppSecret', '与 AppID 配对。修改后系统将清空已绑定的接收人，需重新绑定。', 'secret', 'QQ 机器人'),
        item(cfg, 'qqbot_openid', '已绑定接收人', '由绑定流程自动写入，无需手动填写；清空后需重新绑定。', 'text', 'QQ 机器人'),
        item(cfg, 'qqbot_bind_code', '绑定口令', '至少 8 位。用户私聊机器人发送该口令后，系统将其添加为接收人。', 'secret', 'QQ 机器人', { hint: '绑定口令泄露后，任何人都能将自己添加为接收人' }),
      ],
    },
    {
      key: 'webhook',
      label: '群机器人 / 自定义回调',
      kicker: 'Webhook',
      note: '钉钉、企业微信、飞书将自动识别并按对应格式发送；其他地址请使用「自定义」配置',
      test: 'webhook',
      items: [
        item(cfg, 'webhook_url', '群机器人地址', '钉钉 / 企业微信 / 飞书的 Webhook 地址，系统将按域名自动选择消息格式。', 'text', '群机器人'),
        item(cfg, 'webhook_user', '@ 谁', '钉钉填写手机号（英文逗号分隔），飞书填写 user_id；all 表示 @所有人，留空则不 @。', 'text', '群机器人'),
        item(cfg, 'custom_webhook_url', '自定义地址', '不属于上述三种类型时使用此项，与群机器人地址互不影响，可同时配置。', 'text', '自定义回调'),
        item(cfg, 'custom_webhook_method', '请求方法', '多数接收端使用 POST；仅支持 GET 的接收端会将参数拼接到 URL 中。', 'seg', '自定义回调', {
          options: [
            { value: 'POST', label: 'POST' },
            { value: 'PUT', label: 'PUT' },
            { value: 'GET', label: 'GET' },
          ],
        }),
        item(cfg, 'custom_webhook_content_type', 'Content-Type', 'JSON 接口填 application/json，表单接口填 application/x-www-form-urlencoded。', 'text', '自定义回调'),
        item(cfg, 'custom_webhook_headers', '额外请求头', 'JSON 对象，例如 {"Authorization":"Bearer xxx"}。留空表示只带 Content-Type。', 'text', '自定义回调'),
        item(cfg, 'custom_webhook_body', '请求体模板', '可用占位符：{title} 标题、{content} 正文。留空时按 {content} 发送。', 'text', '自定义回调'),
        item(cfg, 'custom_webhook_content_format', '正文格式', 'text 发送纯文本；json 将标题与正文封装为 JSON 对象。', 'seg', '自定义回调', {
          options: [
            { value: 'text', label: '纯文本' },
            { value: 'json', label: 'JSON' },
          ],
        }),
      ],
    },
    {
      key: 'access',
      label: '注册与访问',
      kicker: '注册与访问',
      note: '设置是否允许访客自助注册，以及注册时的身份验证方式',
      items: [
        item(cfg, 'register_enable', '开放自助注册', '关闭后注册页将提示未开放，已有账号不受影响。', 'switch', '注册页'),
        item(cfg, 'register_mode', '注册方式', '邮箱验证：填写邮箱并接收 6 位验证码；注册码：由管理员发放，仍需验证邮箱归属。', 'seg', '注册页', {
          options: [
            { value: 'email', label: '邮箱验证' },
            { value: 'code', label: '注册码' },
          ],
        }),
      ],
    },
    {
      key: 'proxy',
      label: '出站代理',
      kicker: '出站代理',
      note: '所有对厂商 API 的请求均经此代理发出，修改后立即生效，无需重启',
      items: [
        item(cfg, 'proxy_type', '代理类型', '支持 HTTP / HTTPS / SOCKS4 / SOCKS5；类型选择错误时连接会被重置。', 'seg', '所有出站请求', {
          options: [
            { value: 'http', label: 'HTTP' },
            { value: 'https', label: 'HTTPS' },
            { value: 'sock4', label: 'SOCKS4' },
            { value: 'sock5', label: 'SOCKS5' },
          ],
        }),
        item(cfg, 'proxy_server', '代理地址', 'IP 或域名，不带协议前缀。留空表示不走代理。', 'text', '所有出站请求'),
        item(cfg, 'proxy_port', '代理端口', '与代理地址配套使用；仅填写地址未填端口时，请求将直接连接 80 端口。', 'number', '所有出站请求', {
          min: 1,
          max: 65535,
          unit: '端口',
        }),
        item(cfg, 'proxy_user', '代理用户名', '需要认证的代理才填。留空表示不认证。', 'text', '所有出站请求'),
        item(cfg, 'proxy_pwd', '代理密码', '留空表示不修改已保存的密码。', 'secret', '所有出站请求'),
      ],
    },
    {
      key: 'runtime',
      label: '定时任务与旧版兼容',
      kicker: '调度与兼容',
      note: '内置调度与外部 cron 二选一；旧版接口为兼容旧脚本保留',
      items: [
        item(cfg, 'cron_type', '调度方式', '内置调度由应用进程内定时器执行；外部调度由系统 crontab 调用 /api/system/cron。两者共用同一分布式锁。', 'seg', '定时切换 / 优选 IP', {
          options: [
            { value: '0', label: '内置' },
            { value: '1', label: '外部 cron' },
          ],
        }),
        item(cfg, 'cron_key', '外部调用密钥', '开启「外部 cron」后，请求必须带 X-Cron-Key。密钥可在下方生成或查看。', 'secret', '外部 cron'),
        item(cfg, 'legacy_api_enable', '旧版接口', '为兼容旧客户端与脚本保留，新部署应保持关闭。', 'switch', '旧地址'),
        item(cfg, 'legacy_api_v1_enable', '旧版 v1 接口', '更早版本的接口路径（/api/v1/*），仅在不兼容升级时使用。', 'switch', '旧地址'),
        item(cfg, 'mcp_legacy_enable', 'MCP 旧协议', 'MCP 客户端旧版协议，新客户端无需开启。', 'switch', 'MCP'),
      ],
    },
    {
      key: 'cache',
      label: '缓存与审计',
      kicker: '缓存与审计',
      note: '流量数据按账户缓存；审计日志到期自动清理',
      items: [
        item(cfg, 'cdn_stats_cache', '流量数据缓存', '开启后统计页读取缓存，不每次都调用厂商接口，可显著降低限流概率。', 'switch', '统计页'),
        item(cfg, 'cdn_stats_cache_interval', '缓存时长', '缓存超过该时长后重新拉取。设置过短可能触发厂商限流，过长会导致数据滞后。', 'number', '统计页', {
          min: 1,
          max: 1440,
          def: 30,
          unit: '分钟',
        }),
        item(cfg, 'audit_retain_days', '审计保留天数', '到期后自动清理。设为 0 表示永久保留；小于 7 天按 7 天处理。', 'number', '审计日志', {
          min: 0,
          max: 3650,
          def: 180,
          unit: '天',
        }),
      ],
    },
  ];

  return groups.map((g) => ({ ...g, items: g.items.map(withRisk) }));
}

/** 表单值 → 存库值（后端只认字符串） */
export function storedValue(it: SettingItem): string {
  if (it.kind === 'switch') return it.value ? '1' : '0';
  if (it.kind === 'secret') return it.cleared ? '' : String(it.value ?? '');
  if (it.kind === 'number') return String(it.value ?? '');
  return String(it.value ?? '');
}

/** 当前值 vs 加载值。secret 项只有输入了内容或点了清除才算改 */
export function isChanged(it: SettingItem): boolean {
  if (it.kind === 'secret') return !!it.cleared || String(it.value ?? '').trim() !== '';
  if (it.kind === 'switch') return !!it.value !== !!it.base;
  if (it.kind === 'number') return Number(it.value) !== Number(it.base);
  return String(it.value ?? '') !== String(it.base ?? '');
}

/** 列表里显示的值：secret 只显示「已设置 / 未设置」，不显示星号 */
export function displayValue(it: SettingItem): string {
  if (it.kind === 'secret') {
    if (it.cleared) return '（将清除）';
    if (String(it.value ?? '').trim()) return '（将更新）';
    return it.masked ? '已设置' : '未设置';
  }
  if (it.kind === 'switch') return it.value ? '开启' : '关闭';
  if (it.kind === 'seg') {
    return String(it.options?.find((o) => String(o.value) === String(it.value))?.label ?? it.value ?? '');
  }
  if (it.kind === 'number') return `${it.value}${it.unit ? ' ' + it.unit : ''}`;
  const v = String(it.value ?? '');
  return v || '（空）';
}

export function splitTags(v: string): string[] {
  return String(v || '')
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
