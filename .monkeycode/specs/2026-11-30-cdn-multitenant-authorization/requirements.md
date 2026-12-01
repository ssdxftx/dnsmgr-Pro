# CDN 多用户授权需求文档

## Introduction

当前项目的 DNS 域名已经具备按域名、子域名、只读、到期时间分配用户权限的能力，CDN 加速域名仍停留在「共享账户仅管理员可见、私有账户仅所有者可见」的账户级模型。CDN 服务商本身不提供项目内的多租户拆分，因此由本项目在本地建立 CDN 加速域名授权层。

本功能目标：管理员把 `a.example.com` 这类 CDN 加速域名授权给普通用户后，该用户可以在管理员允许的共享 CDN 账户内接入、调整、删除匹配授权的加速域名；当该用户同时拥有对应 DNS 域名的写权限时，接入过程自动完成 CNAME 联动，缺少 DNS 权限时返回明确的解析指引。

## Glossary

- **CDN 加速域名**：`cdn_domain` 表中的一条记录，代表某个 CDN 账户下的一个加速域名。
- **共享 CDN 账户**：`cdn_account.visibility = 'shared'` 的账户，由管理员维护，凭证由管理员持有。
- **私有 CDN 账户**：`cdn_account.visibility = 'private'` 的账户，仅所有者可访问，凭证使用所有者保险库解密。
- **CDN 授权**：`cdn_permission` 表中的一条记录，描述某个用户可管理的 CDN 加速域名范围。
- **授权域名**：CDN 授权记录中的 `domain` 字段，按主机名保存，例如 `a.example.com`。
- **包含子域名**：CDN 授权记录中的 `include_sub` 字段，开启后 `a.example.com` 覆盖 `a.example.com` 与 `*.a.example.com`。
- **账户范围**：CDN 授权记录中的 `aid` 字段，`0` 表示全部共享 CDN 账户，大于 `0` 表示指定共享 CDN 账户。
- **可写授权**：`readonly = 0` 的 CDN 授权。
- **只读授权**：`readonly = 1` 的 CDN 授权。
- **DNS 联动**：CDN 加速域名接入时，在本地 DNS 域名下自动添加或删除指向 CNAME 的解析记录。
- **DNS 写权限**：用户对某个 DNS 域名和记录名前缀拥有非只读权限，或用户是私有 DNS 账户所有者，或用户是管理员。
- **管理员**：`user.level >= 2` 的用户。
- **普通用户**：`user.level = 1` 的用户。

## Requirements

### Requirement 1：管理员维护 CDN 授权

**User Story:** AS 管理员, I want 给普通用户授权 CDN 加速域名范围, so that 普通用户可以在授权范围内管理 CDN 加速域名。

#### Acceptance Criteria

1. WHEN 管理员创建或编辑普通用户并提交 `cdn_permission` 数组，系统应保存每条 CDN 授权的域名、账户范围、包含子域名标记、只读标记和到期时间。
2. WHEN 管理员提交的 CDN 授权域名包含大写字母、末尾点或首尾空白，系统应把域名规范化为小写并去掉末尾点后再保存。
3. IF 管理员提交的 CDN 授权域名长度为 0 或超过 253 个字符，系统应拒绝保存并返回具体字段错误。
4. WHEN 管理员提交的 CDN 授权数量超过 500 条，系统应只接受前 500 条并返回截断提示。
5. WHEN 管理员把用户等级调整为管理员，系统应清理该用户的 CDN 授权记录。
6. WHEN 管理员读取用户详情，系统应返回该用户的 CDN 授权列表。
7. WHEN CDN 授权发生新增、修改或删除，系统应在 5 秒内使该用户的 CDN 权限缓存失效。
8. WHEN 管理员保存 CDN 授权，系统应写入审计日志，记录授权数量变化和用户标识。

### Requirement 2：CDN 授权匹配

**User Story:** AS 普通用户, I want 系统按主机名判断我能否管理某个 CDN 加速域名, so that 我只能操作管理员允许的域名。

#### Acceptance Criteria

1. WHEN 系统判断用户对 CDN 加速域名 `host` 的权限，系统应匹配所有未过期且满足账户范围的 CDN 授权。
2. WHEN CDN 授权的 `include_sub = 1`，系统应把 `host = 授权域名` 和 `host` 以 `.授权域名` 结尾的情况视为匹配。
3. WHEN CDN 授权的 `include_sub = 0`，系统应只把 `host = 授权域名` 的情况视为匹配。
4. WHEN 多条 CDN 授权同时匹配，系统应选择域名最长的授权作为主授权。
5. WHEN 多条 CDN 授权同时匹配且其中任意一条为可写授权，系统应把最终权限判定为可写。
6. WHEN 用户是管理员，系统应跳过 CDN 授权匹配并直接允许访问。
7. WHEN 用户是私有 CDN 账户所有者，系统应允许该用户管理该私有账户下的全部 CDN 加速域名。
8. WHEN 用户不是私有 CDN 账户所有者，系统应拒绝对该私有账户下 CDN 加速域名的访问。
9. WHEN CDN 授权已过期，系统应把该授权视为不存在。

### Requirement 3：共享 CDN 账户可见性

**User Story:** AS 普通用户, I want 在获得 CDN 授权后看到可用的共享 CDN 账户, so that 我可以选择账户接入加速域名。

#### Acceptance Criteria

1. WHEN 普通用户拥有覆盖某个共享 CDN 账户的有效 CDN 授权，系统应在 CDN 账户列表返回该共享账户的 `id`、`type`、`name`、`remark` 和类型名称。
2. WHEN 普通用户查看共享账户，系统应隐藏该账户的 `config` 明文和可逆密文，只返回空配置或掩码状态。
3. WHEN 普通用户访问私有 CDN 账户，系统应只返回该用户自己拥有的私有账户。
4. WHEN 普通用户请求修改共享 CDN 账户资料或凭证，系统应拒绝并返回「仅账户所有者或管理员可修改」。
5. WHEN 普通用户请求查看共享账户下的云端站点列表，系统应允许返回站点标识和名称，用于接入时选择站点。
6. WHEN 普通用户请求执行共享账户级写操作，系统应拒绝并返回「账户级操作仅管理员可用」。

### Requirement 4：CDN 加速域名列表与详情隔离

**User Story:** AS 普通用户, I want 只看到我被授权的 CDN 加速域名, so that 我不会接触其他租户的数据。

#### Acceptance Criteria

1. WHEN 普通用户请求 CDN 加速域名列表，系统应返回该用户私有 CDN 账户下的域名，以及共享账户中匹配有效 CDN 授权的域名。
2. WHEN 普通用户请求 CDN 加速域名选项列表，系统应使用与列表相同的授权过滤条件。
3. WHEN 普通用户请求未授权的 CDN 加速域名详情，系统应返回 404 并提示「加速域名不存在」。
4. WHEN 普通用户请求只读授权的 CDN 加速域名详情，系统应返回详情并在响应中标记 `access = 'readonly'`。
5. WHEN 普通用户请求可写授权的 CDN 加速域名详情，系统应返回详情并在响应中标记 `access = 'write'`。
6. WHEN 普通用户是私有 CDN 账户所有者，系统应把该账户下域名的权限标记为 `owner`。
7. WHEN 管理员请求 CDN 加速域名列表，系统应保持现有的全量可见行为。
8. WHEN CDN 加速域名列表返回分页数据，系统应在过滤后计算 `total` 和状态汇总。

### Requirement 5：授权用户接入 CDN 加速域名

**User Story:** AS 普通用户, I want 在授权范围内接入新的 CDN 加速域名, so that 我可以独立完成业务接入。

#### Acceptance Criteria

1. WHEN 普通用户在共享 CDN 账户接入加速域名，系统应校验加速域名匹配该用户的可写 CDN 授权。
2. IF 加速域名不匹配可写 CDN 授权，系统应拒绝接入并返回「未获授权管理该加速域名，请联系管理员授权」。
3. WHEN 普通用户在自己的私有 CDN 账户接入加速域名，系统应允许接入。
4. WHEN 管理员接入加速域名，系统应保持现有全量允许行为。
5. WHEN 接入请求携带的 CDN 账户不在用户可见范围内，系统应返回 404 并提示账户不存在。
6. WHEN 接入成功，系统应把加速域名写入 `cdn_domain` 并记录创建者审计信息。
7. WHEN 接入过程中云端创建成功而本地写库失败，系统应删除云端加速域名和本次新增的 DNS 记录。
8. WHEN 普通用户接入加速域名，系统应限制每个用户每 10 分钟最多 30 次接入请求。

### Requirement 6：授权用户调整与删除 CDN 加速域名

**User Story:** AS 普通用户, I want 调整授权范围内的 CDN 加速域名配置, so that 我可以维护自己的业务。

#### Acceptance Criteria

1. WHEN 用户拥有 CDN 加速域名的可写授权，系统应允许修改启停状态、回源配置、缓存规则、HTTPS 开关和访问控制。
2. WHEN 用户拥有 CDN 加速域名的只读授权，系统应允许查看详情并拒绝对应的写操作，返回 403「只读授权」。
3. WHEN 用户请求删除授权范围内的 CDN 加速域名，系统应允许删除本地记录。
4. WHEN 用户请求同时删除云端加速域名，系统应校验用户对加速域名拥有可写授权后再调用 CDN 服务商。
5. WHEN 用户请求删除的加速域名关联管理员持有的证书订单，系统应拒绝删除云端资源并提示联系管理员处理证书联动。
6. WHEN 用户执行站点级配置、账户级配置、证书模式切换、证书申请或云端同步，系统应要求管理员或私有账户所有者身份。
7. WHEN 用户修改或删除加速域名成功，系统应写入包含用户标识、加速域名和目标账户的审计日志。

### Requirement 7：CDN 接入的 DNS 自动联动

**User Story:** AS 普通用户, I want 在拥有 DNS 权限时自动完成 CNAME 解析, so that 接入 CDN 不需要手工操作解析。

#### Acceptance Criteria

1. WHEN 加速域名匹配本地 DNS 域名，系统应选择名称最长的匹配 DNS 域名作为联动候选。
2. WHEN 用户对联动候选 DNS 域名和记录名前缀拥有 DNS 写权限，系统应在接入 CDN 时自动添加 CNAME 解析记录。
3. WHEN 自动添加 CNAME 成功，系统应把 DNS 域名 ID 和解析记录 ID 写入 `cdn_domain.did` 与 `cdn_domain.dns_record`。
4. WHEN 用户缺少联动候选的 DNS 写权限，系统应继续完成 CDN 接入，并把 `dns_linked` 设置为 `false`。
5. WHEN 用户缺少联动候选的 DNS 写权限，系统应返回 CNAME 记录名、目标 CNAME 和「请手动添加解析或联系管理员授权 DNS 解析」提示。
6. WHEN 本地不存在匹配的 DNS 域名，系统应继续完成 CDN 接入，并把 `dns_linked` 设置为 `false`，提示用户先添加 DNS 域名或手动完成解析。
7. WHEN 接入请求显式携带未授权或不匹配的 DNS 域名 ID，系统应忽略自动联动并返回对应提示。
8. WHEN DNS 服务商添加解析记录失败，系统应保留 CDN 接入结果，并把失败原因写入响应。
9. WHEN 用户删除加速域名并请求删除联动解析，系统应只在拥有 DNS 写权限时删除解析记录。
10. WHEN 用户缺少 DNS 写权限且请求删除联动解析，系统应保留解析记录并提示管理员或用户手动处理。

### Requirement 8：DNS 联动预检

**User Story:** AS 普通用户, I want 在提交接入前知道 DNS 是否会联动, so that 我可以提前决定手动解析或联系管理员。

#### Acceptance Criteria

1. WHEN 普通用户提交加速域名进行 DNS 联动预检，系统应返回匹配的 DNS 域名名称、记录名、是否可写和原因码。
2. WHEN 预检结果为可写，系统应返回 `can_write = true` 和自动联动提示。
3. WHEN 预检结果为不可写，系统应返回 `can_write = false` 和 `reason = 'no_dns_permission'`。
4. WHEN 本地不存在匹配的 DNS 域名，系统应返回 `can_write = false` 和 `reason = 'no_matching_domain'`。
5. WHEN 预检接口返回数据，系统应隐藏 DNS 账户凭证和与当前域名无关的 DNS 域名。

### Requirement 9：审计、数据生命周期与备份

**User Story:** AS 管理员, I want CDN 授权和操作可审计、可备份、可清理, so that 多租户数据可运维。

#### Acceptance Criteria

1. WHEN 管理员创建、修改或删除 CDN 授权，系统应写入审计日志。
2. WHEN 普通用户在授权范围内接入、修改或删除 CDN 加速域名，系统应写入包含授权来源的审计日志。
3. WHEN 删除用户，系统应删除该用户的 CDN 授权记录。
4. WHEN 导出整站备份，系统应包含 CDN 授权记录。
5. WHEN 导入整站备份，系统应恢复 CDN 授权记录并映射账户范围。
6. WHEN 用户导出或导入个人备份，系统应忽略 CDN 授权记录，防止用户自行恢复管理员授权。
7. WHEN 系统升级已有数据库，迁移应创建 `cdn_permission` 表和索引，并保持重复执行幂等。
8. WHEN 系统初始化新数据库，`schema-init.sql` 应包含 `cdn_permission` 表定义。

### Requirement 10：界面与接口一致性

**User Story:** AS 管理员和普通用户, I want 在现有界面完成 CDN 授权和接入流程, so that 功能可以直接使用。

#### Acceptance Criteria

1. WHEN 管理员编辑普通用户，用户编辑弹窗应提供 CDN 加速域名授权列表，支持手填域名、选择已有 CDN 域名、设置包含子域名、只读和到期时间。
2. WHEN 普通用户打开 CDN 加速域名页面，账户选择器应只显示自己私有账户和授权覆盖的共享账户。
3. WHEN 普通用户接入加速域名，表单应在缺少 DNS 写权限时显示黄色提示并允许继续提交。
4. WHEN 普通用户接入成功但未自动联动 DNS，页面应显示 CNAME 记录名、目标值和管理员授权提示。
5. WHEN 普通用户查看只读授权的 CDN 加速域名，页面应隐藏或禁用写操作按钮。
6. WHEN 普通用户通过 MCP 调用 CDN 工具，服务端应执行与网页接口相同的 CDN 授权校验。
7. WHEN 管理员查看授权后的用户详情，页面应展示 CDN 授权数量或列表。
8. WHEN 系统返回授权错误，错误信息应区分「未授权」「只读授权」「账户不可见」「DNS 未授权」四类原因。

### Requirement 11：回归与兼容

**User Story:** AS 项目维护者, I want 新授权模型与现有 CDN 功能兼容, so that 现有管理员和私有账户用户不受影响。

#### Acceptance Criteria

1. WHEN 管理员访问 CDN 功能，系统应保持现有的全量可见和全量操作能力。
2. WHEN 私有 CDN 账户所有者访问自己的域名，系统应保持现有的可见和操作能力。
3. WHEN 普通用户没有 CDN 授权，系统应只显示该用户自己的私有 CDN 账户和域名。
4. WHEN 现有 CDN 接入请求不携带 `cdn_permission`，系统应保持原有管理员的接入行为。
5. WHEN 现有 MCP 客户端调用 CDN 工具，管理员调用应保持原有结果，普通用户调用应受到授权过滤。
6. WHEN 系统执行 CDN 列表、详情、接入、修改、删除和 DNS 联动回归测试，现有管理员流程应全部通过。
