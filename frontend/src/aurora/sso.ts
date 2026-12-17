/**
 * 单点登录 · 数据模型
 *
 * 配置项按「能不能连上 → 能不能对上人 → 要不要兜底」三段排。
 * 右侧检查清单不是摆设：左边填一项，右边勾一项，缺什么一眼看到。
 */

export type SsoProtocol = 'oidc' | 'saml' | 'ldap';

export interface SsoField {
  key: string;
  label: string;
  placeholder: string;
  kind?: 'text' | 'url' | 'password' | 'textarea';
  secret?: boolean;
  required?: boolean;
  hint?: string;
  readonly?: boolean;
}

export interface ProtocolMeta {
  key: SsoProtocol;
  name: string;
  short: string;
  desc: string;
  recommend?: string;
  /** 首期未支持（SAML / LDAP 二期），页面上置灰并说明 */
  disabled?: boolean;
  fields: SsoField[];
}

export const PROTOCOLS: ProtocolMeta[] = [
  {
    key: 'oidc',
    name: 'OpenID Connect',
    short: 'OIDC',
    desc: '企业微信、钉钉、Keycloak、Okta、Azure AD 都支持。基于 OAuth 2.0，配置最少。',
    recommend: '推荐',
    fields: [
      { key: 'issuer', label: 'Issuer', placeholder: 'https://sso.example.com/realms/main', kind: 'url', required: true, hint: '填到 realm 或租户一级，末尾不要带斜杠' },
      { key: 'clientId', label: 'Client ID', placeholder: 'dnsmgr-pro', required: true },
      { key: 'clientSecret', label: 'Client Secret', placeholder: '留空表示沿用已保存的值', kind: 'password', secret: true, required: true, hint: '只在保存时使用，不会回显' },
      { key: 'scopes', label: 'Scopes', placeholder: 'openid profile email groups' },
      { key: 'redirectUri', label: '回调地址', placeholder: '', readonly: true, hint: '这一串要登记到 IdP 的允许回调列表里' },
    ],
  },
  {
    key: 'saml',
    name: 'SAML 2.0',
    short: 'SAML',
    desc: '传统企业 IdP 常用（ADFS、飞书 SSO、OneLogin）。需要交换元数据与签名证书。二期支持，首期暂不下发。',
    disabled: true,
    fields: [
      { key: 'metadataUrl', label: 'IdP Metadata URL', placeholder: 'https://idp.example.com/app/metadata', kind: 'url', required: true },
      { key: 'entityId', label: 'Entity ID', placeholder: 'https://dns.example.com/saml/metadata', required: true },
      { key: 'acsUrl', label: 'ACS URL', placeholder: '', readonly: true, hint: '登记到 IdP 的断言消费地址' },
      { key: 'cert', label: '签名证书', placeholder: '-----BEGIN CERTIFICATE-----', kind: 'textarea', hint: '粘贴 IdP 的 X.509 公钥证书，不含私钥' },
    ],
  },
  {
    key: 'ldap',
    name: 'LDAP / AD',
    short: 'LDAP',
    desc: '内网 AD 域控直连。不需要浏览器跳转，代价是要把域账号密码经过本系统。二期支持，首期暂不支持。',
    disabled: true,
    fields: [
      { key: 'server', label: '服务器', placeholder: 'ldaps://dc01.corp.example.com:636', kind: 'url', required: true },
      { key: 'bindDn', label: 'Bind DN', placeholder: 'CN=dnsmgr,OU=Service,DC=corp,DC=example,DC=com', required: true },
      { key: 'bindPassword', label: 'Bind 密码', placeholder: '留空表示沿用已保存的值', kind: 'password', secret: true, required: true },
      { key: 'baseDn', label: 'Base DN', placeholder: 'OU=Staff,DC=corp,DC=example,DC=com', required: true },
      { key: 'filter', label: '用户过滤器', placeholder: '(&(objectClass=person)(sAMAccountName={{username}}))' },
    ],
  },
];

export const CALLBACK = 'https://dns.example.com/api/auth/sso/callback';

export interface RoleRule {
  id: number;
  group: string;
  role: 'owner' | 'ops' | 'viewer';
}

export interface SsoPolicy {
  passwordFallback: boolean;
  autoCreate: boolean;
  defaultRole: 'owner' | 'ops' | 'viewer';
  syncInterval: 'hour' | 'day' | 'manual';
  forceSso: boolean;
}

export interface SsoConfig {
  enabled: boolean;
  protocol: SsoProtocol;
  values: Record<string, string>;
  mapping: { account: string; name: string; email: string; dept: string };
  rules: RoleRule[];
  policy: SsoPolicy;
}

export interface SsoStatus {
  connected: boolean;
  enabledAt: string;
  lastTestAt: string;
  lastSyncAt: string;
  logins24h: number;
  failed24h: number;
  lastError: string;
  members: number;
  provider: string;
}

export const SSO_CONFIG: SsoConfig = {
  enabled: false,
  protocol: 'oidc',
  values: {
    issuer: 'https://sso.example.com/realms/main',
    clientId: 'dnsmgr-pro',
    clientSecret: '',
    scopes: 'openid profile email groups',
    redirectUri: CALLBACK,
    acsUrl: 'https://dns.example.com/api/auth/sso/saml/acs',
  },
  mapping: { account: 'preferred_username', name: 'name', email: 'email', dept: 'department' },
  rules: [
    { id: 1, group: 'dnsmgr-admins', role: 'owner' },
    { id: 2, group: 'dnsmgr-ops', role: 'ops' },
    { id: 3, group: 'dnsmgr-viewers', role: 'viewer' },
  ],
  policy: { passwordFallback: true, autoCreate: true, defaultRole: 'viewer', syncInterval: 'hour', forceSso: false },
};

export const SSO_STATUS: SsoStatus = {
  connected: false,
  enabledAt: '',
  lastTestAt: '2026-12-04 16:22',
  lastSyncAt: '',
  logins24h: 0,
  failed24h: 0,
  lastError: '',
  members: 6,
  provider: 'Keycloak · main',
};

export interface CheckItem {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

/** 清单由当前表单实时算，不单独维护状态 */
export function buildChecks(cfg: SsoConfig, tested: boolean): CheckItem[] {
  const proto = PROTOCOLS.find((p) => p.key === cfg.protocol)!;
  const val = (k: string) => String(cfg.values[k] || '').trim();
  const issuerField = proto.key === 'ldap' ? 'server' : proto.key === 'saml' ? 'metadataUrl' : 'issuer';
  const idField = proto.key === 'oidc' ? 'clientId' : proto.key === 'saml' ? 'entityId' : 'bindDn';
  const secretField = proto.key === 'oidc' ? 'clientSecret' : proto.key === 'saml' ? 'cert' : 'bindPassword';

  return [
    {
      key: 'endpoint',
      label: proto.key === 'ldap' ? '服务器可达' : '发现地址已填',
      ok: /^https?:\/\//.test(val(issuerField)),
      detail: val(issuerField) || '未填写',
    },
    {
      key: 'client',
      label: proto.key === 'oidc' ? 'Client 已登记' : proto.key === 'saml' ? 'Entity ID 已填' : 'Bind DN 已填',
      ok: !!val(idField),
      detail: val(idField) || '未填写',
    },
    {
      key: 'secret',
      label: proto.key === 'saml' ? '签名证书已上传' : '密钥已保存',
      ok: !!val(secretField) || cfg.enabled,
      detail: val(secretField) ? '本次将重新写入' : cfg.enabled ? '沿用已保存值' : '未填写',
    },
    {
      key: 'callback',
      label: '回调地址已生成',
      ok: true,
      detail: CALLBACK.replace('https://', ''),
    },
    {
      key: 'test',
      label: '连接测试通过',
      ok: tested,
      detail: tested ? '刚刚通过' : '还没测过',
    },
    {
      key: 'mapping',
      label: '属性映射完整',
      ok: Object.values(cfg.mapping).every((v) => !!String(v).trim()),
      detail: `${Object.values(cfg.mapping).filter((v) => !!String(v).trim()).length} / 4 项`,
    },
    {
      key: 'rules',
      label: '角色规则至少一条',
      ok: cfg.rules.length > 0,
      detail: cfg.rules.length ? `${cfg.rules.length} 条` : '没有规则，所有人都会拿默认角色',
    },
  ];
}

export const ROLE_LABEL: Record<string, string> = { owner: '管理员', ops: '运维', viewer: '只读' };

export const SCOPE_LABEL: Record<string, string> = { hour: '每小时', day: '每天', manual: '仅手动' };
