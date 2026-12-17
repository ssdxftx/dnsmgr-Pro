# DNS 服务商 API 接口核验报告

- 报告日期：2026-12-15
- 核验对象：`backend/src/lib/dns/providers/` 下 22 个 DNS 服务商实现
- 核验目标：确认实际调用的 API 域名、Action、路径、HTTP 方法、关键参数是否与当前官方接口一致
- 代码状态：本轮只核验，未修改代码
- 核验方式：源码静态检索 + 官方文档对照 + 官方/第三方 SDK 交叉核验 + 部分端点未授权探活

## 1. 总体结论

22 个服务商中，绝大多数调用的是现行官方 API 或自建服务接口，协议版本和主要 Action 基本正确。确认存在 1 组功能性错误，另有 1 组确定的语义错误和若干处参数、接口名或方法不一致：

1. 青云写操作的状态码判断、更新字段、批量状态字段和线路查询参数与官方文档不一致，新增、更新、建 Zone 可能直接失败。
2. 阿里云 `DescribeDomainRecords` 的 `GroupId` 是域名分组 ID，被错误地当成记录分组 ID 使用；`DescribeRecordGroups`、`ChangeRecordGroup` 未收录于公开 OpenAPI，但网关可识别这两个 Action，ActionTrail 也有对应事件。
3. 华为云记录集列表使用了文档中不存在的 `records` 查询参数，记录值过滤不会生效。
4. GoEdge 记录总数调用了公开接口中没有的 `countNSRecords`，应使用 `countAllNSRecords`。
5. 宝塔 DNS 线路过滤使用了文档不支持的 `searchKey=line`。
6. 西部数码 `getdomains` 文档要求 GET，当前实现统一使用 POST。

其中青云写操作属于高优先级功能性错误。阿里云记录分组的 `GroupId` 语义错误可以确定，记录分组 Action 本身可被网关识别。

## 2. 核验范围与方法

核验覆盖以下调用路径：

- 服务商基址、API 版本、Endpoint 域名
- 主要 Action 或 REST 路径
- HTTP 方法
- 分页、过滤、排序参数
- 创建、更新、删除、启停的请求体和响应状态码
- 鉴权方式与签名版本

采用的主要依据：

- 阿里云云解析 DNS 与 ESA 官方 API 文档、OpenAPI 元数据、RAM Action 列表、ActionTrail 事件列表
- 腾讯云 DNSPod、EdgeOne 官方 API 文档
- 华为云 DNS 官方 API 文档
- 京东云云解析官方 API 文档
- 百度智能云 DNS 官方 API 文档
- 宝塔域名 API 官方文档
- 西部数码 API v2 官方文档
- 青云云解析 DNS 官方 API 文档
- GoEdge 官方 API 服务文档
- PowerDNS、Technitium、Cloudflare、AWS Route53 官方接口约定
- 火山引擎官方 API 列表与现网未授权探活
- DNSLA、Dynv6 现网未授权探活

未使用真实账号执行写入操作，因此结论以接口定义和参数结构为主，真实账号行为仍需冒烟验证。

## 3. 高优先级问题

### 3.1 阿里云记录分组：GroupId 语义错误，分组接口未公开

位置：

- `backend/src/lib/dns/providers/aliyun.ts:57`
- `backend/src/lib/dns/providers/aliyun.ts:143`
- `backend/src/lib/dns/providers/aliyun.ts:145`
- `backend/src/lib/dns/providers/aliyun.ts:150`
- `backend/src/lib/dns/providers/aliyun.ts:152`

当前实现：

- `getDomainRecords` 收到 `GroupId` 后，把它作为 `DescribeDomainRecords` 的 `GroupId` 参数下发。
- `getRecordGroups` 调用 `DescribeRecordGroups`。
- `changeRecordGroup` 调用 `ChangeRecordGroup`。

官方文档核验：

- [DescribeDomainRecords](https://help.aliyun.com/zh/dns/api-alidns-2015-01-09-describedomainrecords) 中 `GroupId` 的定义是“域名分组 ID”，值为 0、-1、-2 或具体域名分组 ID。它用于按域名分组过滤，与解析记录分组无关。阿里云 OpenAPI 元数据中该参数类型为 `integer`，描述同样是“域名分组 ID”。
- [解析记录 API 目录](https://help.aliyun.com/zh/dns/api-alidns-2015-01-09-dir-parsing-records/) 和[全部 API 参考手册](https://help.aliyun.com/document_detail/39865.html) 中没有 `DescribeRecordGroups`、`ChangeRecordGroup`。
- 阿里云 OpenAPI 元数据 `Alidns/2015-01-09` 共 261 个 Action，不包含 `DescribeRecordGroups`、`ChangeRecordGroup`；RAM Action 列表也没有这些权限点。
- 直接向 `alidns.aliyuncs.com` 发起请求时，`DescribeRecordGroups`、`ChangeRecordGroup`、`AddRecordGroup`、`UpdateRecordGroup`、`DeleteRecordGroup` 都返回 `MissingTimestamp`，而随机不存在的 Action 返回 `InvalidAction.NotFound`。这说明网关能识别这些记录分组 Action，它们属于未公开但真实存在的接口。
- [操作审计事件列表](https://help.aliyun.com/zh/actiontrail/product-overview/auditable-events-of-alibaba-cloud-dns) 中同样存在 `AddRecordGroup`、`ChangeRecordGroup`、`DeleteRecordGroup`、`DescribeRecordGroups`、`UpdateRecordGroup`。
- 上游 dnsmgr 的 `app/lib/dns/aliyun.php` 也调用 `DescribeRecordGroups`、`ChangeRecordGroup`，与网关识别结果一致。

影响：

- 前端选择记录分组时，后端会按“域名分组 ID”过滤解析记录，结果与用户选择的分组不对应。这一点由参数定义可以直接确定。
- 获取记录分组列表和批量换组使用的是真实存在的记录分组 Action，未发现接口名错误；剩余风险是未公开接口的授权和参数细节。
- 上一轮对比报告中的 M-02 需要修正 `GroupId` 透传部分，不能把记录分组 Action 本身判为不可用。

建议：

- 从 `DescribeDomainRecords` 移除 `GroupId` 透传，避免把域名分组语义当成记录分组使用。
- 保留 `DescribeRecordGroups`、`ChangeRecordGroup`，在注释中标注为非公开接口。
- 如果短期内不能确认记录分组筛选的正确参数，前端对阿里云隐藏记录分组筛选入口。
- 保留 `DescribeDomainRecords` 的主记录查询能力。

### 3.2 青云写操作与官方文档不一致

位置：

- `backend/src/lib/dns/providers/qingcloud.ts:72`：成功状态码只接受 HTTP 200
- `backend/src/lib/dns/providers/qingcloud.ts:259`：新增记录使用 `record`（字段与文档一致，问题在 201 状态码）
- `backend/src/lib/dns/providers/qingcloud.ts:305`：更新记录使用 `record`
- `backend/src/lib/dns/providers/qingcloud.ts:348`：删除记录将 `ids` 序列化为字符串
- `backend/src/lib/dns/providers/qingcloud.ts:370`：状态切换将 `ids` 序列化为字符串
- `backend/src/lib/dns/providers/qingcloud.ts:402`：线路查询使用 `type`

官方文档核验：

- [Record API](https://docsv4.qingcloud.com/user_guide/development_docs/api/api_list/dns/record/)：
  - `CreateRecord` 成功状态码为 201。
  - `UpdateRecord` 成功状态码为 201。
  - `UpdateRecord` 请求体字段为 `records`。
  - `DeleteRecord`、`UpdateRecordStatus` 的 `ids` 为数组。
- [Zone API](https://docsv4embed.qingcloud.com/user_guide/development_docs/api/api_list/dns/zone/)：
  - `CreateZone` 成功状态码为 204。
  - `DescribeZoneView` 使用 `action` 参数，取值为 `GET_FULL` 或 `GET_USING`。
- [Host API](https://docsv4.qingcloud.com/user_guide/development_docs/api/api_list/dns/host/)：
  - `ZoneHosts` 使用 `domain_name` 进行模糊搜索。

影响：

- `addDomainRecord` 收到 201 时被判定为失败，新增记录不可用。
- `updateDomainRecord` 同时存在状态码和 `records` 字段问题，修改记录不可用。
- `addDomain` 收到 204 时被判定为失败，创建 Zone 不可用。
- 删除记录和状态切换的 `ids` 类型不符，可能被接口拒绝。
- `getRecordLine` 发送 `type=GET_FULL`，接口找不到 `action`，线路列表可能为空或报错。

建议：

- `execute` 按接口区分成功状态码，至少接受 200、201、204。
- 更新记录请求体改为文档字段 `records`。
- `ids` 直接传数组，不要 `JSON.stringify`。
- `DescribeZoneView` 参数改为 `action`。
- 主机搜索参数改为 `domain_name`。

## 4. 中低优先级问题

| 问题 | 位置 | 核验结果 | 建议 |
|---|---|---|---|
| 华为云记录值过滤 | `backend/src/lib/dns/providers/huawei.ts:66` | 记录集列表接口 `ShowRecordSetByZone` 的 Query 参数列表没有 `records`。[官方文档](https://support.huaweicloud.com/api-dns/dns_api_64004.md) 支持的过滤字段包括 `name`、`type`、`line_id`、`status`、`id`、`tags`、`search_mode`、`sort_key`、`sort_dir`。 | 改为本地过滤，或确认是否存在未公开的记录值过滤字段。 |
| GoEdge 记录总数 | `backend/src/lib/dns/providers/goedge.ts:207` | 公开 [NSRecordService](https://goedge.cloud/dev/api/service/NSRecordService) 方法列表提供 `countAllNSRecords` 和 `countAllNSRecordsWithName`，没有 `countNSRecords`。 | 改为 `countAllNSRecords`，并核对请求字段。 |
| GoEdge 自定义线路 | `backend/src/lib/dns/providers/goedge.ts:358` | `findAllNSRoutes` 请求结构包含 `nsClusterId`、`nsDomainId`、`userId`、`nsRouteCategoryId`，当前传空对象。 | 至少传入 `nsClusterId`，或在已有默认线路场景下跳过该调用。 |
| 宝塔线路过滤 | `backend/src/lib/dns/providers/bt.ts:117` | [获取解析记录列表](https://docs.bt.cn/domain/api/dns-records/list-records/) 的 `searchKey` 取值为 `record`、`value`、`type`、`state`、`remark`，没有 `line`。 | 改为本地过滤，或确认是否存在线路过滤字段。 |
| 宝塔线路列表接口 | `backend/src/lib/dns/providers/bt.ts:193` | `record/get_views` 未出现在宝塔域名 API 公开索引中，公开文档只列出域名、记录 CRUD、暂停、启动等接口。 | 用真实账号确认该接口是否仍开放；不可用时改为静态线路表。 |
| 西部数码域名列表方法 | `backend/src/lib/dns/providers/west.ts:29`、`:52` | [西部数码 API v2](https://www.west.cn/CustomerCenter/doc/domain_v2.html) 中 `act=getdomains` 的请求方式为 GET，当前统一使用 POST。 | 改为 GET 后实测；若接口兼容 POST，可保留并在注释中说明。 |
| 青云主机搜索参数 | `backend/src/lib/dns/providers/qingcloud.ts:153` | [Host API](https://docsv4.qingcloud.com/user_guide/development_docs/api/api_list/dns/host/) 使用 `domain_name` 模糊搜索，当前使用 `search_word`。 | 改为 `domain_name`；当前有本地过滤，功能影响有限。 |
| 阿里云 ESA 更新记录参数 | `backend/src/lib/dns/providers/aliyunesa.ts:142` | 阿里云 ESA `UpdateRecord` 的公开参数为 `RecordId`、`Ttl`、`Proxied`、`Type`、`Data`、`SourceType`、`BizName`、`Comment` 等，不包含 `RecordName`；当前更新请求仍带 `RecordName`。 | 移除 `RecordName`；多数 RPC 接口会忽略未知参数，但应保持与文档一致。 |

## 5. 服务商逐项核验

| 服务商 | 基址与版本 | 主要调用 | 结论 |
|---|---|---|---|
| 阿里云云解析 | `alidns.aliyuncs.com`，`2015-01-09` | `DescribeDomains`、`DescribeDomainRecords`、`DescribeSubDomainRecords`、`DescribeRecordLogs`、`AddDomainRecord`、`UpdateDomainRecord`、`DeleteDomainRecord`、`SetDomainRecordStatus`、`DescribeSupportLines`、`DescribeDomainInfo`、权重相关 Action、记录分组 Action | 主记录、日志、权重 Action 均在公开接口中；记录分组 Action 未公开但网关可识别；`GroupId` 语义错误 |
| 阿里云 ESA | `esa.{region}.aliyuncs.com`，`2024-09-10` | `ListSites`、`ListRecords`、`GetRecord`、`CreateRecord`、`UpdateRecord`、`DeleteRecord` | 路径与 Action 正确；`UpdateRecord` 多传了文档没有的 `RecordName` |
| AWS Route53 | `route53.amazonaws.com`，`2013-04-01` | `GET /hostedzone`、`GET/POST /hostedzone/{id}/rrset`、`POST /hostedzone` | SigV4 与 XML 请求结构正确 |
| 百度智能云 DNS | `dns.baidubce.com`，`v1` | `/v1/dns/zone`、`/v1/dns/zone/{zone}/record` | 路径、方法、`clientToken`、状态启停参数正确 |
| 宝塔 DNS | `https://dmp.bt.cn`，`/api/v1/dns` | `list_domains`、`record/list`、`record/create`、`record/update`、`record/delete`、`record/pause`、`record/start`、`record/get_views`、`add_external_domain` | 主要接口与签名正确；线路过滤参数不被文档支持；`get_views` 未在公开文档 |
| Cloudflare | `https://api.cloudflare.com/client/v4` | `/zones`、`/zones/{zone_id}/dns_records`、`/zones/{zone_id}/dns_records/{record_id}` | 路径、方法、Bearer/Global Key 认证正确 |
| DNSLA | `https://api.dns.la` | `/api/domainList`、`/api/recordList`、`/api/record`、`/api/recordDisable`、`/api/dnsMeasures`、`/api/availableLine`、`/api/domain` | 端点存在；GET 端点未授权探活返回 401，`recordDisable` 仅 PUT 返回 401；Basic Auth 正确 |
| dnsmgr 自建 | 用户填写的站点地址 | `/api/domain`、`/api/record/data/{id}`、`/api/record/add/{id}`、`/api/record/update/{id}`、`/api/record/delete/{id}`、`/api/record/status/{id}`、`/api/record/remark/{id}` | 与自建 dnsmgr 接口一致 |
| DNSPod | `dnspod.tencentcloudapi.com`，`2021-03-23` | `DescribeDomainList`、`DescribeRecordList`、`DescribeRecordFilterList`、`CreateRecord`、`ModifyRecord`、`DeleteRecord`、`ModifyRecordStatus`、分组与别名 Action | Action 与版本正确；TC3 签名正确 |
| Dynv6 | `https://dynv6.com/api/v2` | `/zones`、`/zones/by-name/{domain}`、`/zones/{id}/records` | `/zones`、`/zones/by-name/{domain}`、`/zones/{id}/records` 未授权探活均返回 401；Bearer Token 正确 |
| GoEdge | 用户填写的 API 地址 | `/APIAccessTokenService/getAPIAccessToken`、`NSDomainService`、`NSRecordService`、`NSRouteService` | 主要接口正确；记录总数接口名错误；自定义线路请求缺少必要参数 |
| HE.NET | `https://dns.he.net/` | `index.cgi` 登录、编辑 Zone、添加/更新/删除记录 | 使用 HTML 表单，不是正式 API；当前流程与页面字段一致，稳定性依赖页面结构 |
| 华为云 DNS | `dns.myhuaweicloud.com`，`v2` / `v2.1` | `/v2/zones`、`/v2.1/zones/{id}/recordsets`、`/v2.1/recordsets/{id}/statuses/set` | 路径、Action、状态值正确；记录值过滤参数不存在 |
| 火山引擎云解析 | `open.volcengineapi.com`，`2018-08-01`，Service `DNS` | `ListZones`、`ListRecords`、`QueryRecord`、`CreateRecord`、`UpdateRecord`、`DeleteRecord`、`UpdateRecordStatus`、`QueryZone`、`ListLines`、`ListCustomLines`、`CreateZone` | Action、方法与版本与官方 Go SDK `service/dns` 一致；未授权探活返回 `InvalidCredential`，仅说明 Endpoint 可访问并要求鉴权 |
| 京东云云解析 | `domainservice.jdcloud-api.com`，`v2` | `/regions/{region}/domain`、`/domain/{id}/ResourceRecord`、`/status`、`/viewTree` | 路径、方法、`req` 请求体与 JDCLOUD2 签名正确 |
| NameSilo | `https://www.namesilo.com/api/` | `listDomains`、`dnsListRecords`、`dnsAddRecord`、`dnsUpdateRecord`、`dnsDeleteRecord` | GET 参数、`reply.code=300` 成功语义正确 |
| PowerDNS | 用户填写的 `http(s)://host:port/api/v1` | `/servers/{server_id}/zones`、`/servers/{server_id}/zones/{zone_id}` | 路径与 PATCH `rrsets` 正确 |
| 青云云解析 | `http://api.routewize.com` | `/v1/user/zones`、`/v1/dns/host/`、`/v1/dns/host_info/`、`/v1/record/`、`/v1/dr_id/{id}`、`/v1/change_record_status/`、`/v1/zone/`、`/v1/zone/view/` | 路径正确；状态码、请求字段、线路参数存在多处不一致 |
| Spaceship | `https://spaceship.dev/api/v1` | `/domains`、`/dns/records/{domain}` | 路径结构与 Spaceship v1 客户端实现一致；未做真实账号验证 |
| Technitium | 用户填写的地址 + `/api` | `/zones/list`、`/zones/records/get`、`/zones/records/add`、`/zones/records/update`、`/zones/records/delete`、`/zones/create` | 路径、token 认证、请求参数与官方 API 一致 |
| 腾讯 EdgeOne | `teo.tencentcloudapi.com` / `teo.intl.tencentcloudapi.com`，`2022-09-01` | `DescribeZones`、`DescribeDnsRecords`、`CreateDnsRecord`、`ModifyDnsRecords`、`DeleteDnsRecords`、`ModifyDnsRecordsStatus` | Action、版本、批量数组参数正确 |
| 西部数码 | `https://api.west.cn/api/v2` | `/domain/` 下的 `getdomains`、`getdnsrecord`、`adddnsrecord`、`moddnsrecord`、`deldnsrecord`、`pause` | Action 名称正确；`getdomains` 方法需按文档改为 GET |

## 6. 认证与签名核验

| 服务商 | 认证/签名 | 结论 |
|---|---|---|
| 阿里云 | RPC HMAC-SHA1，`SignatureVersion=1.0` | 与阿里云 RPC 风格接口一致；仍可用 |
| 阿里云 ESA | RPC HMAC-SHA1，`2024-09-10` | 与 ESA RPC 接口一致 |
| AWS Route53 | SigV4 + XML | 正确 |
| 百度智能云 | `bce-auth-v1` | 正确 |
| 宝塔 | HMAC-SHA256，签名串包含 account、timestamp、method、path、body | 与官方签名示例一致 |
| Cloudflare | Bearer Token 或 `X-Auth-Email` + `X-Auth-Key` | 正确 |
| DNSLA | HTTP Basic | 正确 |
| DNSPod | TC3-HMAC-SHA256 | 正确 |
| Dynv6 | Bearer Token | 正确 |
| GoEdge | `getAPIAccessToken` + `X-Edge-Access-Token` | 正确 |
| 华为云 | SDK-HMAC-SHA256 | 正确 |
| 火山引擎 | HMAC-SHA256，Service `DNS` | 正确 |
| 京东云 | JDCLOUD2-HMAC-SHA256 | 正确 |
| NameSilo | API Key Query 参数 | 正确 |
| PowerDNS | `X-API-Key` | 正确 |
| 青云 | QC-HMAC-SHA256，签名包含 method、date、path | 正确；HTTP 端点与官方文档一致，但传输层不加密 |
| Technitium | token 查询参数或表单参数 | 正确 |
| 腾讯 EdgeOne | TC3-HMAC-SHA256 | 正确 |
| 西部数码 | `token=md5(username + apiPassword + timestamp)`，公共参数 `username`、`time`、`token` | 与西部数码 v2 文档一致 |

## 7. 修复建议

按优先级建议：

1. 从阿里云 `DescribeDomainRecords` 移除 `GroupId` 透传；保留 `DescribeRecordGroups`、`ChangeRecordGroup`，并标注为非公开接口。
2. 修正青云 `execute` 状态码判断，接受 200、201、204。
3. 修正青云 `UpdateRecord` 的 `records` 字段、`change_record_status` 的 `ids` 数组、`DescribeZoneView` 的 `action` 参数。
4. 华为云、宝塔的记录值或线路过滤改为本地过滤，避免依赖不存在的查询参数。
5. 宝塔 `record/get_views` 做真实账号验证，不可用时改为静态线路表。
6. GoEdge 改用 `countAllNSRecords`，并补齐 `findAllNSRoutes` 的 `nsClusterId`。
7. 西部数码 `getdomains` 改为 GET，或补充兼容性验证。

## 8. 验证边界

- 本轮未使用真实服务商账号执行新增、修改、删除、启停操作。
- 青云写操作的结论来自官方接口定义与源码参数对照，参数和状态码差异可以直接确定。
- 阿里云 `GroupId` 语义错误来自官方参数定义；`DescribeRecordGroups`、`ChangeRecordGroup` 未收录于公开 OpenAPI，但网关探活返回 `MissingTimestamp` 而非 `InvalidAction.NotFound`，说明 Action 真实存在。授权后的返回结构和参数细节仍需账号验证。
- 火山引擎、DNSLA、Dynv6 做了未授权端点探活；探活结果只能证明域名可访问和鉴权要求，不能证明授权后的业务行为。火山引擎的 Action、方法、版本由官方 Go SDK 确认；阿里云与腾讯云探活的辨识逻辑见第 9 节。DNSLA 的 `recordDisable` 仅在实际使用的 PUT 方法下返回 401，GET/POST 返回 404。
- HE.NET 通过 HTML 表单工作，页面字段变化会影响实现，建议单独做真实账号回归。

## 9. 本轮复核证据

以下为本次实际检索和探活的关键证据：

- 阿里云 OpenAPI 元数据 `https://api.aliyun.com/meta/v1/products/Alidns/versions/2015-01-09/api-docs.json`：共 261 个 Action，不包含 `DescribeRecordGroups`、`ChangeRecordGroup`；`DescribeDomainRecords.GroupId` 类型为 `integer`，描述为“域名分组 ID”。
- 阿里云 ActionTrail 页面实际包含 `AddRecordGroup`、`ChangeRecordGroup`、`DeleteRecordGroup`、`DescribeRecordGroups`、`UpdateRecordGroup` 五个记录分组事件；RAM Action 页面 `https://help.aliyun.com/zh/dns/api-alidns-2015-01-09-ram` 不包含这些权限点。
- 阿里云网关探活：`DescribeRecordGroups`、`ChangeRecordGroup`、`AddRecordGroup`、`UpdateRecordGroup`、`DeleteRecordGroup` 返回 `MissingTimestamp`；随机 `TotallyBogusAction` 返回 `InvalidAction.NotFound`，证明上述 Action 被网关识别。
- 青云 Record API 页面：`CreateRecord`、`UpdateRecord` 成功状态码均为 201；`CreateRecord` 数据体字段为 `record`，`UpdateRecord` 数据体字段为 `records`；`DeleteRecord`、`UpdateRecordStatus` 的 `ids` 为数组。
- 青云 Zone API 页面：`CreateZone` 成功状态码为 204；`DescribeZoneView` 参数为 `action`，取值为 `GET_FULL`、`GET_USING`。
- 青云 Host API 页面：`ZoneHosts` 使用 `domain_name` 做模糊匹配。
- 华为云 `ShowRecordSetByZone` 文档：`GET /v2.1/zones/{zone_id}/recordsets` 的 Query 参数为 `limit`、`offset`、`line_id`、`tags`、`status`、`type`、`name`、`id`、`sort_key`、`sort_dir`、`search_mode`，没有 `records`。
- GoEdge `NSRecordService` 页面：存在 `countAllNSRecords`、`countAllNSRecordsWithName`，不存在 `countNSRecords`。
- GoEdge `NSRouteService` 页面：`findAllNSRoutes` 请求字段为 `nsClusterId`、`nsDomainId`、`userId`、`nsRouteCategoryId`。
- 宝塔 `list-records` 文档：`searchKey` 取值为 `record`、`value`、`type`、`state`、`remark`；宝塔域名 API 索引中没有 `record/get_views`。
- 西部数码 API v2 文档：`/domain/?act=getdomains` 的请求方式为 GET，参数为 `domain`、`limit`、`page`。
- 阿里云 ESA OpenAPI 元数据：`UpdateRecord` 参数不包含 `RecordName`。
- 火山引擎官方 Go SDK `volc-sdk-golang` 的 `service/dns/action.go` 与 `config.go`：上述 11 个 Action 均存在，请求方法与当前实现一致，`ServiceVersion=2018-08-01`。
- 西部数码 API v2 身份验证章节：服务地址 `https://api.west.cn/api/v2`，公共参数 `username`、`time`、`token`，`token = md5(username + api_password + timestamp)`，与当前实现一致。
- 现网探活：火山引擎 `ListZones` + `Version=2018-08-01` 返回 `InvalidCredential`，随机不存在的 Action 返回同一错误，因此该结果只证明 Endpoint 可访问并要求鉴权；DNSLA 各端点按实际方法探活返回 401，`recordDisable` 仅 PUT 返回 401、GET/POST 返回 404；Dynv6 三个端点均返回 401。
