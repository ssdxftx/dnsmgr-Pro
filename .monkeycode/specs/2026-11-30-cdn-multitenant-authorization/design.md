# CDN 多用户授权技术设计

Feature Name: 2026-11-30-cdn-multitenant-authorization
Updated: 2026-11-30

## Description

在现有 CDN 账户与加速域名模型之上，增加「按 CDN 加速域名授权」的本地多租户层。管理员把 `a.example.com` 授权给普通用户后，该用户可以在授权范围内接入、调整、删除共享 CDN 账户中的匹配加速域名。DNS 联动沿用现有 `permission` 授权体系：存在 DNS 写权限时自动添加 CNAME，缺少 DNS 写权限时保留 CDN 接入结果并返回手动解析指引。

本设计保持三个既有边界：

1. 管理员保持全量 CDN 能力。
2. 私有 CDN 账户保持所有者独占。
3. 共享 CDN 账户的账户级、站点级、证书和同步能力保持管理员专属。

## Goals

- 建立独立于 CDN 服务商的本地授权层，按主机名拆分共享 CDN 账户。
- 复用现有 DNS 权限模型完成自动联动。
- 让授权用户独立完成 CDN 接入、配置调整和删除。
- 保持管理员、私有账户用户、现有 MCP 调用和备份恢复的兼容性。
- 所有授权判断落在服务端路由层，网页和 MCP 共用同一套校验。

## Non-Goals

- 不在 CDN 服务商侧创建子账号或项目。
- 不在本期实现「用户申请授权、管理员审批」工作流。
- 不在本期开放共享账户的站点级配置、账户级配置、证书申请和云端同步给普通用户。
- 不在本期实现 CDN 统计数据的按授权域名聚合；统计接口继续要求管理员或 `stat_cache` 权限。
- 不在本期支持把他人私有 CDN 账户授权给其他用户；私有账户凭证依赖所有者保险库，跨用户解密不可行。

## Current State And Gaps

| 位置 | 现状 | 影响 |
| --- | --- | --- |
| `backend/src/lib/accounts/visibility.ts` | `getVisibleAccount('cdn_account')` 对共享账户只放行管理员 | 无法把共享账户域名授权给普通用户 |
| `backend/src/routes/cdn.ts` `authCdnDomain` | 只校验账户可见性 | 域名级操作没有主机名授权 |
| `backend/src/routes/cdn.ts` 列表与选项 | 只按可见账户过滤 | 共享账户无法按域名拆分 |
| `backend/src/routes/cdn.ts` `POST /api/cdn/domains` | `did` 必填，`assertDnsDomainUsable` 必须通过 | 没有 DNS 权限时无法接入 CDN |
| `backend/src/routes/cdn.ts` `syncFromCloud` | 普通用户依赖 DNS 写权限 | 授权用户无法同步或导入未授权域名 |
| `backend/src/routes/user.ts` | 只保存 DNS `permission` | 没有 CDN 授权数据 |
| `frontend/src/views/UserList.vue` | 只有 DNS 子域名授权 UI | 管理员无法分配 CDN 授权 |
| `frontend/src/views/CdnDomain.vue` | 账户列表只来自可见账户；接入强制匹配 DNS 域名 | 授权用户看不到共享账户，也缺少 DNS 提示 |
| `backend/src/mcp/tools/cdn*.ts` | 通过 `callRoute` 调用 HTTP 路由 | 路由层收口后 MCP 自动获得同一授权 |

## Architecture

```mermaid
graph TD
    A["管理员"] --> B["用户编辑接口"]
    B --> C["cdn_permission 授权表"]
    C --> D["CDN 授权解析器"]
    E["普通用户"] --> F["CDN 账户与域名接口"]
    F --> D
    D --> G["加速域名读写守卫"]
    D --> H["账户只读可见性"]
    G --> I["CDN 服务商"]
    G --> J["DNS 联动解析器"]
    J --> K["DNS permission 与私有账户"]
    J --> L["DNS 服务商"]
    G --> M["审计日志"]
```

### Authorization Flow

```mermaid
graph TD
    A["请求携带 uid 与 aid 或 cdn_domain.id"] --> B{"管理员"}
    B -->|是| C["直接允许"]
    B -->|否| D{"私有账户所有者"}
    D -->|是| C
    D -->|否| E{"共享账户且存在有效授权"}
    E -->|否| F["404 或 403"]
    E -->|是| G{"域名匹配授权"}
    G -->|否| F
    G -->|是| H{"readonly"}
    H -->|是| I["只读 access"]
    H -->|否| J["可写 access"]
```

## Components And Interfaces

### 1. CDN 授权数据层

新增模块 `backend/src/lib/cdn/access.ts`，集中实现 CDN 授权读取、匹配、账户可见性和缓存。

```ts
export type CdnAccess = 'admin' | 'owner' | 'write' | 'readonly';

export interface CdnPermission {
  id: number;
  uid: number;
  aid: number;
  domain: string;
  include_sub: number;
  readonly: number;
  expiretime: string | null;
}

export function normalizeCdnHost(input: string): string;

export function cdnHostMatches(grant: CdnPermission, host: string): boolean;

export async function getCdnPermissions(uid: number): Promise<CdnPermission[]>;

export async function resolveCdnDomainAccess(
  user: any,
  row: { id: number; aid: number; name: string },
): Promise<CdnAccess | null>;

export async function resolveCdnCreationAccess(
  user: any,
  aid: number,
  name: string,
): Promise<CdnAccess | null>;

export async function canReadCdnAccount(user: any, account: any): Promise<boolean>;

export async function listCdnAccountsForUser(user: any): Promise<any[]>;

export async function cdnDomainFilter(user: any): Promise<{ sql: string; params: any[] }>;
```

缓存策略：

- `cdnPermsCache` 保存 `uid -> { at, rows }`，TTL 5 秒。
- 用户保存、删除、等级变化、管理员授权变更时调用 `invalidateCdnPermissions(uid)`。
- 授权数据量小，读取时按 uid 查询全部未过期记录。
- 过期判断在 SQL 中完成：`expiretime IS NULL OR expiretime > NOW()`。

### 2. 用户授权接口

修改 `backend/src/routes/user.ts`：

- 新增 `CdnPermItem` 与 `normalizeCdnPermission`。
- 创建用户、编辑用户时接受 `cdn_permission` 数组。
- 与现有 `permission` 同事务保存。
- 用户等级变为管理员时删除该用户的 CDN 授权。
- 用户详情返回 `cdn_permission`。
- 删除用户时由 `purgeUserData` 清理。

建议请求结构：

```json
{
  "username": "alice",
  "level": 1,
  "permission": [{ "domain": "example.com", "sub": "a", "readonly": 0 }],
  "cdn_permission": [
    {
      "domain": "a.example.com",
      "aid": 0,
      "include_sub": 1,
      "readonly": 0,
      "expiretime": null
    }
  ]
}
```

字段规则：

| 字段 | 规则 |
| --- | --- |
| `domain` | 必填，小写，去掉末尾点，最长 253 |
| `aid` | `0` 表示全部共享账户，正整数表示指定共享账户 |
| `include_sub` | `0` 或 `1`，默认 `1` |
| `readonly` | `0` 或 `1`，默认 `0` |
| `expiretime` | `NULL` 或 `YYYY-MM-DD HH:mm:ss` |

### 3. 路由守卫

在 `backend/src/routes/cdn.ts` 中把现有 `authCdnDomain` 扩展为访问解析：

- `authCdnDomain` 加载 `cdn_domain` 行与账户。
- 调用 `resolveCdnDomainAccess`。
- 无权限返回 404，避免泄露域名存在性。
- 只读授权允许 GET，写路由要求 `write`、`owner` 或 `admin`。
- 私有账户所有者保留全部权限。
- 管理员保留全部权限。

新增守卫：

| 守卫 | 适用路由 | 规则 |
| --- | --- | --- |
| `authCdnDomainRead` | 域名详情、证书状态、联动日志等 GET | `readonly` 及以上 |
| `authCdnDomainWrite` | 状态、回源、缓存、HTTPS、访问控制、删除 | `write`、`owner`、`admin` |
| `authCdnAccountRead` | `/api/cdn/accounts/:aid/zones`、站点列表 | 管理员、私有所有者、授权覆盖的共享账户 |
| `authCdnAccountWrite` | 账户增删改、站点增删改、套餐、函数、KV、计费等 | 管理员、私有所有者 |
| `adminAuth` | 同步、证书申请、证书模式、站点全局配置 | 管理员 |

关键点：保留 `getVisibleAccount` 供账户级写路由使用；新增 `canReadCdnAccount` 供授权用户读取共享账户站点。这样授权用户可以使用共享账户接入域名，同时无法修改账户凭证或站点级配置。

### 4. CDN 域名列表过滤

`GET /api/cdn/domains` 与 `GET /api/cdn/domains/options` 改为使用 `cdnDomainFilter`。

过滤条件由三部分组成：

1. 用户自己的私有 CDN 账户。
2. 共享账户中匹配 `aid = 0` 授权的域名。
3. 共享账户中匹配指定 `aid` 授权的域名。

建议 SQL 片段：

```sql
(
  aid IN (私有账户ID集合)
  OR (
    aid IN (共享账户ID集合)
    AND (
      (LOWER(name) = ? OR (LOWER(name) LIKE ? ESCAPE '!'))
      OR (LOWER(name) = ? OR (LOWER(name) LIKE ? ESCAPE '!'))
    )
  )
)
```

参数由 `normalizeCdnHost` 生成，子域名条件使用 `!%.` 作为 LIKE 转义前缀。授权数量上限 500，管理员路径不拼接授权条件。

列表响应增加：

```json
{
  "access": "write",
  "access_source": "grant"
}
```

`access_source` 取值：`admin`、`owner`、`grant`。若同一行被多条授权覆盖，按最长授权和可写优先确定。

### 5. 接入流程重构

`POST /api/cdn/domains` 的流程调整为：

1. 校验 `aid` 对用户可见且可读。
2. 校验 `name` 在账户下可创建：管理员、私有所有者或匹配可写 CDN 授权。
3. 校验 `name` 为合法主机名。
4. 解析 DNS 联动候选：优先显式 `did`，否则按最长后缀匹配本地 DNS 域名。
5. 调用 CDN 服务商创建加速域名。
6. 若 DNS 候选可写，自动添加 CNAME；否则跳过并生成提示。
7. 写 `cdn_domain`，保存 `did` 与 `dns_record`。
8. 非管理员不再触发账户级 `syncFromCloud`，避免把账户内其他域名带入。
9. 管理员保持现有账户同步行为。
10. 返回结构化 DNS 结果。

响应结构：

```json
{
  "code": 0,
  "msg": "接入成功",
  "data": {
    "id": 123,
    "cname": "abc.example-cdn.com",
    "dns": {
      "linked": false,
      "matched_domain": "example.com",
      "record_name": "a",
      "type": "CNAME",
      "value": "abc.example-cdn.com",
      "reason": "no_dns_permission",
      "hint": "请在 example.com 添加 CNAME a -> abc.example-cdn.com，或联系管理员授权 DNS 解析"
    }
  }
}
```

原因码：

| 原因码 | 含义 | 用户动作 |
| --- | --- | --- |
| `linked` | 已自动添加 | 无 |
| `no_dns_permission` | 有匹配 DNS 域名但无写权限 | 手动添加 CNAME 或联系管理员 |
| `no_matching_domain` | 本地没有匹配 DNS 域名 | 先添加 DNS 域名或手动解析 |
| `dns_provider_error` | DNS 服务商写入失败 | 查看错误后手动添加 |
| `invalid_did` | 显式 DNS 域名不匹配或无权限 | 手动解析或重新选择 |

### 6. DNS 联动解析器

新增 `backend/src/lib/cdn/dnsLink.ts`：

```ts
export interface DnsLinkResult {
  linked: boolean;
  dnsDomain: any | null;
  recordName: string;
  canWrite: boolean;
  reason: string;
  hint: string;
}

export async function resolveCdnDnsLink(
  user: any,
  cdnName: string,
  preferredDid?: number,
): Promise<DnsLinkResult>;
```

解析顺序：

1. 显式 `did` 存在时，加载该 DNS 域名并校验加速域名属于该域名。
2. 显式 `did` 不可写时返回 `invalid_did`，不阻断 CDN 接入。
3. 未提供 `did` 时，查询全部本地 DNS 域名，按名称长度降序匹配最长后缀。
4. 命中后校验 DNS 写权限：
   - 管理员直接通过。
   - 私有 DNS 账户所有者直接通过。
   - 其他用户使用 `matchPermission(getEffectivePermissions(user), dnsName, recordName, dnsRow) === 0`。
5. 返回记录名、CNAME 值和提示。

删除联动解析时复用同一解析器，只删除 `dns_record` 指向的记录；缺失记录 ID 时按记录名、类型、值精确兜底。无 DNS 写权限时保留解析并返回提示。

### 7. DNS 联动预检接口

新增 `GET /api/cdn/dns-link/preview?name=a.example.com&did=123`：

- 需要登录。
- 只返回匹配 DNS 域名名称、记录名、是否可写、原因码和提示。
- 不返回 DNS 账户配置。
- 用于接入表单在提交前显示提示。

### 8. 前端改动

`frontend/src/views/UserList.vue`：

- 表单新增 `cdnPermission` 数组。
- 新增「CDN 加速域名授权」区块。
- 每行包含域名输入、账户范围、包含子域名开关、只读开关、到期时间。
- 提供「选择已有 CDN 域名」按钮，数据来自 `/cdn/domains/options`。
- 保存时把 `cdn_permission` 放入用户创建/编辑请求。
- 用户详情回填 CDN 授权。

`frontend/src/views/CdnDomain.vue`：

- 账户选项来自扩展后的 `/cdn/accounts`，显示「授权账户」标识。
- 无可用账户时显示「暂无可用 CDN 账户，请联系管理员授权」。
- 接入流程移除 `form.did` 强制校验。
- 域名步骤显示 DNS 联动预检结果：
  - 可写：绿色「接入后将自动添加 CNAME」。
  - 不可写：黄色「无 DNS 解析权限，接入后需手动添加 CNAME 或联系管理员」。
  - 无匹配：蓝色「未找到本地 DNS 域名，可手动解析」。
- 接入成功但未联动时，弹窗展示记录名、CNAME 目标值和复制按钮。
- 列表增加访问标识：只读授权显示「只读」，私有账户显示「自有」。
- 只读行禁用写操作按钮。
- 同步、证书申请、站点设置的入口保持管理员可见。

### 9. MCP 与 API Key

MCP 工具通过 `callRoute` 调用 HTTP 路由，路由层授权自动生效。需要同步更新：

- `cdn_account_query` 描述改为「普通用户只能看到私有账户和授权覆盖的共享账户」。
- `cdn_domain_query` 描述补充授权过滤。
- `cdn_domain_manage` 的 `add` 说明 `did` 为可选，缺少 DNS 权限时返回解析提示。
- `cdn_domain_manage` 的证书与同步动作保持仅管理员。

API Key 用户沿用同一 `uid` 与 `level`，授权解析不区分登录方式和 API Key。

### 10. 审计

授权相关：

- 用户创建/编辑审计增加 `cdn_permission` 数量变化。
- 用户编辑详情记录授权域名、账户范围、只读和到期时间的变化摘要。

域名操作相关：

- 现有 `audit(req, ...)` 已记录目标域名、账户和操作结果。
- 新增 `access_source`，区分管理员操作、私有所有者操作和授权操作。
- DNS 联动失败时在 `detail` 中记录原因码，避免只记录成功路径。

## Data Models

### 新表 `dnsmgr_cdn_permission`

```sql
CREATE TABLE IF NOT EXISTS `dnsmgr_cdn_permission` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `uid` int(11) unsigned NOT NULL,
  `aid` int(11) unsigned NOT NULL DEFAULT '0',
  `domain` varchar(255) NOT NULL,
  `include_sub` tinyint(1) NOT NULL DEFAULT '1',
  `readonly` tinyint(1) NOT NULL DEFAULT '0',
  `expiretime` datetime DEFAULT NULL,
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `uid` (`uid`),
  KEY `domain` (`domain`),
  KEY `uid_domain` (`uid`, `domain`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

SQLite 兼容由现有 schema 转换层处理。迁移时使用 `ensureTable` 或现有建表辅助函数，并为 `uid`、`uid_domain` 建立索引。

### 关联关系

```mermaid
erDiagram
    dnsmgr_user ||--o{ dnsmgr_cdn_permission : "uid"
    dnsmgr_cdn_account ||--o{ dnsmgr_cdn_permission : "aid 可选范围"
    dnsmgr_cdn_account ||--o{ dnsmgr_cdn_domain : "aid"
    dnsmgr_domain ||--o{ dnsmgr_cdn_domain : "did 可选"
```

`cdn_permission.aid = 0` 表示授权覆盖全部共享账户，`aid > 0` 表示只覆盖指定共享账户。数据库不建立外键，账户删除后由查询忽略失效账户。

## Access Control Matrix

| 操作 | 管理员 | 私有账户所有者 | 可写授权 | 只读授权 | 无授权 |
| --- | --- | --- | --- | --- | --- |
| 查看共享账户列表 | 全部 | 仅自有私有 | 授权覆盖的共享账户 | 授权覆盖的共享账户 | 仅自有私有 |
| 查看共享账户站点 | 全部 | 仅自有私有 | 允许只读 | 允许只读 | 拒绝 |
| 修改账户凭证 | 允许 | 允许自有私有 | 拒绝 | 拒绝 | 拒绝 |
| 查看 CDN 域名列表 | 全部 | 自有私有 | 授权域名 | 授权域名 | 自有私有 |
| 查看 CDN 域名详情 | 全部 | 自有私有 | 允许 | 允许 | 404 |
| 接入 CDN 域名 | 允许 | 允许自有私有 | 授权范围 | 拒绝 | 拒绝 |
| 修改域名配置 | 允许 | 允许自有私有 | 允许 | 403 | 404 |
| 删除本地域名 | 允许 | 允许自有私有 | 允许 | 403 | 404 |
| 删除云端域名 | 允许 | 允许自有私有 | 允许，需证书预检 | 403 | 404 |
| 站点级配置 | 允许 | 允许自有私有 | 拒绝 | 拒绝 | 拒绝 |
| 证书申请与模式切换 | 允许 | 拒绝 | 拒绝 | 拒绝 | 拒绝 |
| 云端同步 | 允许 | 拒绝 | 拒绝 | 拒绝 | 拒绝 |
| DNS 自动联动 | 允许 | 按 DNS 所有权 | 按 DNS 写权限 | 按 DNS 写权限 | 按 DNS 写权限 |

## Functional Hierarchy

```mermaid
graph TD
    A["CDN 多用户授权"] --> B["授权基础层"]
    A --> C["管理员授权层"]
    A --> D["用户访问层"]
    A --> E["域名操作层"]
    A --> F["DNS 联动层"]
    A --> G["安全与运维层"]
    B --> B1["cdn_permission 表"]
    B --> B2["授权匹配与缓存"]
    B --> B3["迁移、备份、用户清理"]
    C --> C1["用户新增与编辑"]
    C --> C2["域名选择与手填"]
    C --> C3["审计与到期"]
    D --> D1["共享账户可见性"]
    D --> D2["域名列表与详情"]
    D --> D3["只读标识"]
    E --> E1["接入"]
    E --> E2["启停、回源、缓存、HTTPS、访问控制"]
    E --> E3["删除与证书预检"]
    F --> F1["最长后缀匹配"]
    F --> F2["自动 CNAME"]
    F --> F3["无权限提示"]
    F --> F4["删除联动"]
    G --> G1["账户级与站点级收口"]
    G --> G2["审计"]
    G --> G3["MCP 一致性"]
    G --> G4["回归测试"]
```

## Implementation Sequence

### Phase 1：授权基础层

目标：建立数据模型、授权解析和缓存，不改变任何界面。

1. 在 `backend/src/sql/schema-init.sql` 增加 `dnsmgr_cdn_permission`。
2. 在 `backend/src/migrate.ts` 增加建表、索引和幂等迁移。
3. 新增 `backend/src/lib/cdn/access.ts`。
4. 在 `backend/src/lib/users/purge.ts` 增加 CDN 授权清理。
5. 在 `backend/src/lib/backup/export.ts` 与 `import.ts` 增加 CDN 授权导出恢复。
6. 编写授权匹配单元测试：大小写、末尾点、子域名、精确匹配、过期、只读、账户范围、最长匹配。

验收：数据库可初始化、可迁移、可清理；授权解析单元测试通过。

### Phase 2：管理员授权层

目标：管理员可以给用户分配 CDN 授权，并能看到授权结果。

1. `user.ts` 增加 `cdn_permission` 规范化、保存、读取和等级变化清理。
2. `user.ts` 审计增加 CDN 授权变化。
3. `UserList.vue` 增加 CDN 授权编辑区块。
4. 增加中英文 i18n 文案。
5. 增加 API 集成测试：创建用户带 CDN 授权、编辑、删除、过期、只读、账户范围。

验收：管理员能在用户编辑弹窗保存和回填 CDN 授权；普通用户授权数据可被解析器读取。

### Phase 3：用户访问层

目标：普通用户只看到授权范围内的共享账户与 CDN 域名。

1. 新增 `canReadCdnAccount` 与 `listCdnAccountsForUser`。
2. 改造 `/api/cdn/accounts`：授权共享账户返回脱敏信息。
3. 改造 `/api/cdn/domains` 与 `/api/cdn/domains/options` 的过滤和分页汇总。
4. 改造 `authCdnDomain`：加入域名授权解析和 `access` 标记。
5. 改造 `GET /api/cdn/domains/:id` 返回 `access`。
6. 前端 CDN 列表显示访问标识，只读行禁用写按钮。

验收：授权用户只看到授权域名；未授权详情返回 404；只读详情可查看不可写。

### Phase 4：域名操作层

目标：授权用户完成接入、调整和删除。

1. 拆分 `authCdnAidRead` 与 `authCdnAidWrite`，保留账户级写路由的管理员/私有所有者限制。
2. 改造 `POST /api/cdn/domains` 的授权校验。
3. 改造状态、回源、缓存、HTTPS、访问控制、删除路由为写权限守卫。
4. 站点全局配置、证书、同步保持管理员或私有所有者。
5. 非管理员接入后停止账户级同步。
6. 删除域名时保留证书预检和高风险提示。
7. 增加每用户接入限流和操作审计。

验收：可写授权用户可以接入、修改、删除；只读授权用户写操作返回 403；无授权用户返回 404。

### Phase 5：DNS 联动层

目标：有 DNS 权限时自动联动，无权限时给出可执行提示。

1. 新增 `backend/src/lib/cdn/dnsLink.ts`。
2. 新增 `GET /api/cdn/dns-link/preview`。
3. 改造接入流程使用 `resolveCdnDnsLink`。
4. 改造删除流程只删除有权限的联动解析。
5. 接入响应增加 `dns` 字段。
6. 前端接入表单显示预检结果和 CNAME 提示。
7. 接入成功但未联动时展示复制指引。

验收：同时拥有 CDN 与 DNS 写权限时自动添加 CNAME；只有 CDN 权限时接入成功并返回提示；DNS 写入失败不影响 CDN 接入。

### Phase 6：收口与回归

目标：确认没有账户级越权、MCP 行为和现有功能回归。

1. 审计所有 `authAid` 路由，标记为读或写。
2. 确认站点级、账户级、证书、同步、统计仍为管理员或私有所有者。
3. 更新 MCP 工具描述。
4. 更新审计目录和文案。
5. 运行后端类型检查、SQLite/备份/MCP 自检、前端 i18n/format/build。
6. Playwright 冒烟：管理员授权、用户接入无 DNS 提示、用户接入有 DNS 自动联动、只读拒绝、未授权 404。

验收：全部自检通过，现有管理员 CDN 流程回归通过。

## Correctness Properties

1. 任意普通用户请求的 CDN 加速域名，若不属于其私有账户且没有有效授权，服务端必须返回 404。
2. 任意写操作，若目标域名只匹配只读授权，服务端必须返回 403。
3. `include_sub = 1` 时，授权 `a.example.com` 覆盖 `a.example.com` 与 `x.a.example.com`。
4. `include_sub = 0` 时，授权 `a.example.com` 只覆盖 `a.example.com`。
5. 过期授权不参与任何匹配。
6. 最长授权优先，可写授权优先于只读授权。
7. 私有 CDN 账户永远只对所有者和管理员可见。
8. 共享账户的账户级写操作永远要求管理员身份。
9. DNS 自动联动只在 DNS 写权限存在时发生。
10. CDN 接入成功与 DNS 联动成功解耦；DNS 失败不回滚 CDN 加速域名。
11. 管理员路径不拼接授权条件，保持全量行为。
12. 用户删除后，其 CDN 授权不再参与匹配。

## Error Handling

| 场景 | HTTP | 返回信息 | 附加字段 |
| --- | --- | --- | --- |
| 未授权访问域名详情 | 404 | 加速域名不存在 | 无 |
| 只读授权执行写操作 | 403 | 只读授权，无法修改 | `reason = 'readonly'` |
| 未授权接入域名 | 403 | 未获授权管理该加速域名，请联系管理员授权 | `reason = 'no_cdn_permission'` |
| 账户不可见 | 404 | CDN 账户不存在 | 无 |
| 账户级写操作 | 403 | 账户级操作仅管理员可用 | `reason = 'account_admin_only'` |
| 无 DNS 权限 | 200 | 接入成功，请手动添加 CNAME | `dns.linked = false` |
| 无匹配 DNS 域名 | 200 | 接入成功，未找到本地 DNS 域名 | `dns.reason = 'no_matching_domain'` |
| DNS 服务商失败 | 200 | 接入成功，自动添加解析失败 | `dns.reason = 'dns_provider_error'` |
| 证书订单阻止删除 | 200 或 403 | 存在管理员持有的联动证书，请联系管理员 | `reason = 'cert_order_admin_only'` |

错误信息统一使用现有 `{ code: -1, msg }` 结构；需要前端分支处理时增加 `reason` 字段。

## Test Strategy

### Unit Tests

- `normalizeCdnHost`：大小写、末尾点、首尾空白、非法字符、超长。
- `cdnHostMatches`：精确、子域名、伪后缀 `x.a.example.com.evil.com`、`include_sub = 0`。
- 授权解析：多条授权、最长匹配、只读与可写叠加、过期、指定账户、全部账户。
- 账户可见性：管理员、私有所有者、其他用户、授权共享账户。
- DNS 联动解析：显式 `did`、最长后缀、无匹配、只读 DNS、私有 DNS 账户、管理员。

### API Integration Tests

1. 管理员创建用户并写入 CDN 授权，用户详情回填一致。
2. 普通用户账户列表只出现授权共享账户，配置为空或掩码。
3. 普通用户域名列表只出现授权域名；分页 `total` 与列表一致。
4. 普通用户未授权域名详情返回 404。
5. 可写授权用户接入域名成功。
6. 未授权用户接入域名返回 403。
7. 只读授权用户修改状态返回 403。
8. 同时拥有 CDN 与 DNS 写权限时自动添加 CNAME。
9. 只有 CDN 权限时接入成功，响应包含 `dns.linked = false` 和 CNAME 提示。
10. DNS 服务商失败时 CDN 域名仍创建成功。
11. 删除域名时无 DNS 权限保留解析记录并返回提示。
12. 私有账户所有者流程保持原行为。
13. 管理员流程保持原行为。
14. 过期授权立即失效。
15. 用户删除后授权清理。
16. 整站备份导出与导入保留 CDN 授权；个人备份忽略 CDN 授权，避免自行恢复管理员授权。
17. MCP 使用普通用户 API Key 调用 CDN 工具时只返回授权域名。

### Frontend Tests

- 用户编辑弹窗新增、编辑、删除 CDN 授权行。
- CDN 页面账户选择器显示授权账户。
- 接入表单无 DNS 权限时显示黄色提示并允许提交。
- 接入成功未联动时显示 CNAME 复制指引。
- 只读域名隐藏写按钮。
- 中英文文案检查通过。

### Regression Commands

```bash
cd /workspace/backend
npx tsc --noEmit
npm run check:sqlite
npm run check:backup
npm run check:mcp
```

```bash
cd /workspace/frontend
npm run check:i18n
npm run check:format
npm run build
```

```bash
cd /workspace
git diff --check
```

## Risks And Mitigations

| 风险 | 影响 | 措施 |
| --- | --- | --- |
| 路由数量多，账户级守卫遗漏 | 授权用户越权操作站点或账户 | 逐路由分类，新增 `authCdnAidRead` 与 `authCdnAidWrite`，用测试覆盖 |
| 共享账户配置泄露 | 凭证安全 | 非所有者返回空配置或掩码，永不解密私钥 |
| 站点级配置影响同账户其他域名 | 跨租户影响 | 站点级、账户级、证书、同步保持管理员专属 |
| 列表过滤 SQL 复杂 | 性能下降或分页错误 | 授权上限 500，管理员不拼接条件，列表与汇总使用同一 where |
| 授权缓存过期 | 短期越权或误拒 | 5 秒 TTL 加显式失效，授权变更立即清理 |
| DNS 联动失败被误判为接入失败 | 用户体验差 | CDN 接入与 DNS 联动解耦，返回结构化提示 |
| 删除证书联动域名 | 破坏管理员证书订单 | 删除前执行证书订单权限预检 |
| 备份恢复缺少授权 | 租户数据丢失 | 整站备份导出与导入增加 `cdn_permission`；个人备份排除该表 |

## Confirmed Decisions

1. 已确认：授权 `a.example.com` 默认覆盖其子域名，管理员可在授权行关闭「包含子域名」。
2. 已确认：授权记录支持 `aid = 0` 覆盖全部共享账户，也支持指定单个共享 CDN 账户，默认全部共享账户。
3. 已确认：本期开放域名级配置，站点级、账户级、证书和同步继续管理员专属。

## References

[^1]: (backend/src/lib/accounts/visibility.ts) - 现有账户可见性与 DNS 有效权限实现。
[^2]: (backend/src/auth.ts) - DNS 权限匹配、只读与缓存失效实现。
[^3]: (backend/src/routes/cdn.ts) - CDN 账户、域名、DNS 联动与证书路由。
[^4]: (backend/src/routes/user.ts) - 用户与 DNS 权限保存实现。
[^5]: (backend/src/sql/schema-init.sql) - 数据库初始化表结构。
[^6]: (backend/src/migrate.ts) - 现有数据库迁移与索引。
[^7]: (backend/src/lib/users/purge.ts) - 用户数据清理。
[^8]: (backend/src/lib/backup/export.ts) - 备份导出。
[^9]: (backend/src/lib/backup/import.ts) - 备份导入。
[^10]: (frontend/src/views/UserList.vue) - 用户授权编辑界面。
[^11]: (frontend/src/views/CdnDomain.vue) - CDN 加速域名列表与接入界面。
[^12]: (backend/src/mcp/tools/cdn.ts) - CDN MCP 查询工具。
[^13]: (backend/src/mcp/tools/cdnManage.ts) - CDN MCP 管理工具。
