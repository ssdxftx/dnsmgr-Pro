import { query, table, getDbType, columnExists, indexExists, uniqueIndexExists, listColumns } from './db.js';
import { sqliteIndexName } from './db/sqlite-dialect.js';
import { setCdnDomainIdColumnAvailable } from './lib/cert/cdnDomainIdColumn.js';
import { setDomainNormAvailable } from './lib/domainNorm.js';
import { decryptText, encryptText, isSecretKey } from './lib/secret.js';

// 启动时幂等迁移：为多用户注册系统补齐表结构与字段，已存在则跳过。
export async function migrate(): Promise<void> {
  await ensureColumn('user', 'email', 'varchar(128) DEFAULT NULL');
  await ensureColumn('user', 'remark', 'varchar(255) DEFAULT NULL');
  await ensureColumn('user', 'lang', "varchar(10) NOT NULL DEFAULT ''");
  await ensureColumn('user', 'check_whole', "tinyint(1) NOT NULL DEFAULT '0'");
  await ensureColumn('user', 'stat_cache', "tinyint(1) NOT NULL DEFAULT '0'");
  await ensureColumn('user', 'is_super', "tinyint(1) NOT NULL DEFAULT '0'");
  await ensureColumn('user', 'token_version', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('user', 'login_fail', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('user', 'login_locked_until', 'datetime DEFAULT NULL');
  await ensureColumn('user', 'totp_fail', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('user', 'totp_locked_until', 'datetime DEFAULT NULL');
  await ensureColumn('dmtask', 'owner_uid', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('sctask', 'owner_uid', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('sctask', 'retry', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('optimizeip', 'owner_uid', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('cdn_preheat_task', 'owner_uid', "int(11) NOT NULL DEFAULT '0'");
  await ensureColumn('permission', 'readonly', "tinyint(1) NOT NULL DEFAULT '0'");
  await ensureColumn('permission', 'expiretime', 'datetime DEFAULT NULL');
  // CDN 加速域名授权：按主机名把共享 CDN 账户拆分给普通用户。
  // aid=0 表示全部共享账户，aid>0 表示指定账户；include_sub=1 覆盖子域名。
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('cdn_permission')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      uid int(11) unsigned NOT NULL,
      aid int(11) unsigned NOT NULL DEFAULT '0',
      domain varchar(255) NOT NULL,
      include_sub tinyint(1) NOT NULL DEFAULT '1',
      readonly tinyint(1) NOT NULL DEFAULT '0',
      expiretime datetime DEFAULT NULL,
      addtime datetime DEFAULT NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  await ensureIndex('cdn_permission', 'idx_uid', '(`uid`)');
  await ensureIndex('cdn_permission', 'idx_domain', '(`domain`)');
  await ensureIndex('cdn_permission', 'idx_uid_domain', '(`uid`, `domain`)');
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('rate_limit')} (
      bucket varchar(191) NOT NULL,
      window_start bigint(20) NOT NULL,
      hits int(11) NOT NULL DEFAULT '0',
      PRIMARY KEY (bucket)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  await ensureIndex('rate_limit', 'idx_window', '(`window_start`)');
  // 用户名唯一约束：防止并发注册/建号绕过「先查后插」判重产生重复账号
  await ensureUniqueIndex('user', 'username', 'uniq_username');
  // 邮箱唯一：空字符串统一转 NULL，避免旧数据中的空串触发唯一冲突
  await query(`UPDATE ${table('user')} SET email = NULL WHERE email = ''`);
  await ensureUniqueIndex('user', 'email', 'uniq_email');

  await migrateBackupAndVault();
  await migrateApiGovernance();
  await migrateDomainSubcount();
  // 幂等键必须绑定请求内容：只绑定 method+path 时，同一 Key 换 body/query 会拿到旧响应。
  // 必须放在 migrateApiGovernance 之后：幂等表由它创建，新库首次启动时表还不存在。
  await ensureColumn('idempotency_key', 'request_hash', 'char(64) DEFAULT NULL');
  await ensureColumn('async_job', 'worker_id', "varchar(128) NOT NULL DEFAULT ''");
  await ensureColumn('async_job', 'heartbeat_at', 'datetime DEFAULT NULL');
  await migrateLegacyNonce();

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('totp_replay')} (
      id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
      uid int(11) unsigned NOT NULL,
      code varchar(16) NOT NULL,
      expire_at bigint(20) NOT NULL,
      created_at datetime DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_uid_code (uid, code),
      KEY idx_expire (expire_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('reg_code')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      code varchar(32) NOT NULL,
      expiretime datetime DEFAULT NULL,
      max_use int(11) NOT NULL DEFAULT '0',
      used int(11) NOT NULL DEFAULT '0',
      status tinyint(1) NOT NULL DEFAULT '1',
      remark varchar(100) DEFAULT NULL,
      addtime datetime NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY code (code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('reg_verify')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      email varchar(128) NOT NULL,
      code varchar(8) NOT NULL,
      type varchar(20) NOT NULL DEFAULT 'register',
      used tinyint(1) NOT NULL DEFAULT '0',
      expiretime datetime NOT NULL,
      addtime datetime NOT NULL,
      PRIMARY KEY (id),
      KEY email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  // 验证码校验失败次数：超过上限即作废，防止在线爆破
  await ensureColumn('reg_verify', 'attempts', "int(11) NOT NULL DEFAULT '0'");

  // 管理员公告：登录/注册页与仪表盘弹窗展示，关闭状态由前端本地记录
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('announcement')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      title varchar(120) NOT NULL,
      content text NOT NULL,
      type varchar(16) NOT NULL DEFAULT 'info',
      active tinyint(1) NOT NULL DEFAULT '1',
      sort_order int(11) NOT NULL DEFAULT '0',
      starttime datetime DEFAULT NULL,
      endtime datetime DEFAULT NULL,
      addtime datetime NOT NULL,
      updatetime datetime DEFAULT NULL,
      PRIMARY KEY (id),
      KEY idx_active_sort (active, sort_order)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('cdn_cache_task')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      url varchar(500) NOT NULL,
      type varchar(20) NOT NULL,
      provider varchar(20) NOT NULL,
      task_id varchar(255) DEFAULT NULL,
      status tinyint(1) NOT NULL DEFAULT '0',
      msg varchar(255) DEFAULT NULL,
      addtime datetime NOT NULL,
      PRIMARY KEY (id),
      KEY addtime (addtime)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  await ensureColumn('cdn_cache_task', 'owner_uid', "int(11) NOT NULL DEFAULT '0'");

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('cdn_preheat_task')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      name varchar(100) DEFAULT NULL,
      urls text NOT NULL,
      op varchar(20) NOT NULL DEFAULT 'preheat',
      cycle varchar(20) NOT NULL DEFAULT 'daily',
      interval_min int(11) NOT NULL DEFAULT '0',
      run_time varchar(5) DEFAULT NULL,
      active tinyint(1) NOT NULL DEFAULT '1',
      last_run datetime DEFAULT NULL,
      next_run datetime DEFAULT NULL,
      addtime datetime NOT NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  await ensureColumn('cdn_preheat_task', 'op', "varchar(20) NOT NULL DEFAULT 'preheat'");

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('dns_check_task')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      name varchar(100) DEFAULT NULL,
      did int(11) unsigned NOT NULL,
      uid int(11) unsigned NOT NULL DEFAULT '0',
      sub varchar(255) DEFAULT NULL,
      types varchar(255) DEFAULT NULL,
      cycle varchar(20) NOT NULL DEFAULT 'daily',
      interval_min int(11) NOT NULL DEFAULT '0',
      run_time varchar(5) DEFAULT NULL,
      notice_email varchar(255) DEFAULT NULL,
      active tinyint(1) NOT NULL DEFAULT '1',
      last_run datetime DEFAULT NULL,
      last_status tinyint(1) NOT NULL DEFAULT '0',
      issue_count int(11) NOT NULL DEFAULT '0',
      next_run datetime DEFAULT NULL,
      addtime datetime NOT NULL,
      PRIMARY KEY (id),
      KEY did (did),
      KEY uid (uid)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  await ensureColumn('dns_check_task', 'uid', "int(11) unsigned NOT NULL DEFAULT '0'");
  await ensureColumn('dns_check_task', 'sub', 'varchar(255) DEFAULT NULL');
  // 检测结果落库：last_status 0 正常 / 1 异常，issue_count 异常记录数（供运维台展示真实异常数）
  await ensureColumn('dns_check_task', 'last_status', "tinyint(1) NOT NULL DEFAULT '0'");
  await ensureColumn('dns_check_task', 'issue_count', "int(11) NOT NULL DEFAULT '0'");

  // 证书联动：签发成功后按 link 记录自动创建 CDN 部署任务
  await ensureColumn('cert_order', 'link', 'text DEFAULT NULL');
  // 处理日志标识：processid 只用于租约锁，释放时清空；last_processid 保留最近一次运行的
  // 日志文件名，供处理结束后查看与重置时清理历史日志。
  await ensureColumn('cert_order', 'last_processid', 'varchar(32) DEFAULT NULL');
  await ensureColumn('cert_deploy', 'last_processid', 'varchar(32) DEFAULT NULL');

  // CDN 加速域名的证书管理方式：freecert（平台免费证书）/ certlink（由本项目管理）/ certapply（项目申请证书）
  await ensureColumn('cdn_domain', 'cert_mode', 'varchar(20) DEFAULT NULL');

  // 证书联动执行阶段日志：让前端实时看到「订单 -> 签发 -> 部署账户 -> 部署任务 -> 部署」进度
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('cert_link_log')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      did int(11) unsigned NOT NULL,
      oid int(11) unsigned NOT NULL DEFAULT '0',
      node varchar(32) NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'doing',
      message varchar(500) DEFAULT NULL,
      addtime datetime NOT NULL,
      PRIMARY KEY (id),
      KEY did (did)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('cdn_stat_data')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      route varchar(20) NOT NULL,
      aid int(11) unsigned NOT NULL,
      granularity varchar(6) NOT NULL,
      ts datetime NOT NULL,
      data text NOT NULL,
      addtime datetime DEFAULT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY bucket (route, aid, granularity, ts)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  // Cloudflare 规则引擎专用凭证：按 Cloudflare 账户（aid）绑定，DNS 密钥权限不足时使用
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('cf_rule_credential')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      aid int(11) unsigned NOT NULL,
      config text NOT NULL,
      addtime datetime NOT NULL,
      updatetime datetime DEFAULT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY aid (aid)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await migrateLegacyEncV1();

  // 唯一超级管理员：全新安装由安装向导标记；旧库无标记时回填
  // （优先 id=1000 的原创始人，否则取最小 id 的管理员），保证恰好一人为超级管理员
  const existingSuper = await query<{ id: number }>(`SELECT id FROM ${table('user')} WHERE is_super = 1 LIMIT 1`);
  if (existingSuper.length === 0) {
    await query(`UPDATE ${table('user')} SET is_super = 1 WHERE id = 1000 AND level >= 2`);
    const after = await query<{ id: number }>(`SELECT id FROM ${table('user')} WHERE is_super = 1 LIMIT 1`);
    if (after.length === 0) {
      if (getDbType() === 'sqlite') {
        await query(`UPDATE ${table('user')} SET is_super = 1 WHERE id = (SELECT id FROM (SELECT id FROM ${table('user')} WHERE level >= 2 ORDER BY id ASC LIMIT 1) t)`);
      } else {
        await query(`UPDATE ${table('user')} SET is_super = 1 WHERE level >= 2 ORDER BY id ASC LIMIT 1`);
      }
    }
  }

  // 调度热路径索引：为按 active / 时间 / 状态过滤的定时任务补二级索引，避免随数据量增长的全表扫描
  await ensureIndex('dmtask', 'idx_check', '(`active`, `checknexttime`)');
  await ensureIndex('sctask', 'idx_check', '(`active`, `nexttime`)');
  await ensureIndex('optimizeip', 'idx_active', '(`active`)');
  await ensureIndex('dns_check_task', 'idx_check', '(`active`, `next_run`)');
  await ensureIndex('cdn_preheat_task', 'idx_check', '(`active`, `next_run`)');
  await ensureIndex('domain', 'idx_checkstatus', '(`checkstatus`)');
  await ensureIndex('domain', 'idx_expiretime', '(`expiretime`)');
  await ensureIndex('cert_order', 'idx_renew', '(`status`, `isauto`, `expiretime`)');

  // 证书联动查询索引：cdn_domain_id 为 link 中 cdnDomainId 的生成列 + 索引，
  // 替代 link LIKE '%cdnDomainId%' 的前缀通配全表扫描（CDN 列表 / 证书联动轮询热点）
  await ensureCertOrderCdnDomainId();
  await ensureDomainNameNorm();

  // CDN 统计查询/清理索引：查询条件不含唯一索引最左列 route，补 (granularity, ts) 与 (ts)
  await ensureIndex('cdn_stat_data', 'idx_gran_ts', '(`granularity`, `ts`)');
  await ensureIndex('cdn_stat_data', 'idx_ts', '(`ts`)');

  // 操作日志（审计旁路）：独立于旧 log 表，用户/域名删除后仍需留存，故不建外键
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('audit_log')} (
      id bigint unsigned NOT NULL AUTO_INCREMENT,
      uid int(11) unsigned NOT NULL DEFAULT '0',
      username varchar(64) NOT NULL DEFAULT '',
      module varchar(32) NOT NULL,
      action varchar(48) NOT NULL,
      method varchar(8) NOT NULL,
      path varchar(255) NOT NULL,
      route varchar(255) NOT NULL DEFAULT '',
      target_type varchar(32) NOT NULL DEFAULT '',
      target_id varchar(64) NOT NULL DEFAULT '',
      target_name varchar(255) NOT NULL DEFAULT '',
      summary varchar(500) NOT NULL DEFAULT '',
      detail json DEFAULT NULL,
      changes json DEFAULT NULL,
      result tinyint(1) NOT NULL DEFAULT '1',
      errmsg varchar(500) NOT NULL DEFAULT '',
      status smallint NOT NULL DEFAULT '200',
      ip varchar(64) NOT NULL DEFAULT '',
      ua varchar(255) NOT NULL DEFAULT '',
      cost_ms int NOT NULL DEFAULT '0',
      addtime datetime NOT NULL,
      PRIMARY KEY (id),
      KEY idx_time (addtime),
      KEY idx_uid_time (uid, addtime),
      KEY idx_module_time (module, addtime),
      KEY idx_result_time (result, addtime),
      KEY idx_target (target_type, target_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  );
  await ensureColumn('audit_log', 'auth_type', "varchar(16) NOT NULL DEFAULT 'session'");
  await ensureColumn('audit_log', 'api_key_id', "int(11) unsigned NOT NULL DEFAULT '0'");
  await ensureColumn('audit_log', 'api_key_name', "varchar(64) NOT NULL DEFAULT ''");

  // 高频点查/关联索引：消除按 aid / 域名 / (did,domain) 关联时的全表扫描
  await ensureIndex('cdn_domain', 'idx_aid', '(`aid`)');
  await ensureIndex('cdn_domain', 'idx_aid_zone', '(`aid`, `zone_id`)');
  await ensureIndex('domain', 'idx_aid', '(`aid`)');
  await ensureIndex('cert_deploy', 'idx_aid_oid', '(`aid`, `oid`)');
  // 以下为实际查询条件补索引：cert_deploy 按 oid 查询、cert_cname 按 domain 查询、cdn_stat_data 按 aid 清理
  await ensureIndex('cert_deploy', 'idx_oid', '(`oid`)');
  await ensureIndex('cert_cname', 'idx_domain_only', '(`domain`)');
  await ensureIndex('cdn_stat_data', 'idx_aid', '(`aid`)');
  await ensureIndex('cert_order', 'idx_aid', '(`aid`)');
  await ensureIndex('cert_domain', 'idx_domain', '(`domain`)');
  await ensureIndex('cert_cname', 'idx_did_domain', '(`did`, `domain`)');
  // 调度/统计热点：证书部署按启用+未锁+状态扫描、CDN 统计按 route 过滤、备份保留按计划筛选
  await ensureIndex('cert_deploy', 'idx_due', '(`active`, `islock`, `status`, `retry`)');
  await ensureIndex('cdn_domain', 'idx_route', '(`route`)');
  await ensureIndex('backup_job', 'idx_schedule', '(`schedule_id`, `kind`, `status`)');

  // 通知扫描、任务去重与日志清理热点索引
  await ensureIndex('cert_order', 'idx_notice', '(`status`, `issend`)');
  await ensureIndex('cert_deploy', 'idx_notice', '(`status`, `issend`)');
  await ensureIndex('async_job', 'idx_uid_type_status', '(`uid`, `type`, `status`)');
  await ensureIndex('async_job', 'idx_status_created', '(`status`, `created_at`)');
  await ensureIndex('log', 'idx_addtime', '(`addtime`)');
  await ensureIndex('domain', 'idx_checkstatus_checktime', '(`checkstatus`, `checktime`)');
}

// cert_order.link 的 cdnDomainId 生成列 + 索引：MySQL 5.7+ 生成列；
// 失败（旧版本或 link 存在非法 JSON）时记录并继续，不影响启动
async function ensureCertOrderCdnDomainId(): Promise<void> {
  if (!(await columnExists(table('cert_order'), 'cdn_domain_id'))) {
    // 生成列基于 JSON 提取：历史 link 若含非法 JSON，整个 ALTER 会失败。
    // 先清洗非法 JSON（这些行本就无法被应用解析使用），再尝试建列。
    try {
      await query(
        `UPDATE ${table('cert_order')} SET link = NULL WHERE link IS NOT NULL AND JSON_VALID(link) = 0`
      );
    } catch (e: any) {
      console.log(`[migrate] 清洗 cert_order.link 非法 JSON 失败（跳过）：${e?.message || e}`);
    }
    try {
      if (getDbType() === 'sqlite') {
        await query(
          `ALTER TABLE ${table('cert_order')} ADD COLUMN cdn_domain_id INTEGER GENERATED ALWAYS AS (CAST(CASE WHEN json_valid(link) THEN json_extract(link, '$.cdnDomainId') END AS INTEGER)) VIRTUAL`
        );
      } else {
        await query(
          `ALTER TABLE ${table('cert_order')} ADD COLUMN cdn_domain_id INT UNSIGNED GENERATED ALWAYS AS (CAST(JSON_UNQUOTE(JSON_EXTRACT(link, '$.cdnDomainId')) AS UNSIGNED)) VIRTUAL`
        );
      }
    } catch (e: any) {
      // 建列失败时标记该列不可用，查询方回退到 link LIKE + 解析，保证功能可用而非整块 500
      setCdnDomainIdColumnAvailable(false);
      console.log(`[migrate] 为 cert_order 添加 cdn_domain_id 生成列失败，已降级为 link LIKE 查询：${e?.message || e}`);
      return;
    }
  }
  setCdnDomainIdColumnAvailable(true);
  await ensureIndex('cert_order', 'idx_cdn_domain_id', '(`cdn_domain_id`)');
}

// 域名规范化生成列：把 LOWER(TRIM(TRAILING '.' FROM name)) 提前算好并建索引，
// 避免普通用户域名列表/授权查询每次对全表做表达式计算。
async function ensureDomainNameNorm(): Promise<void> {
  if (!(await columnExists(table('domain'), 'name_norm'))) {
    try {
      if (getDbType() === 'sqlite') {
        await query(
          `ALTER TABLE ${table('domain')} ADD COLUMN name_norm TEXT GENERATED ALWAYS AS (LOWER(RTRIM(name, '.'))) VIRTUAL`,
        );
      } else {
        await query(
          `ALTER TABLE ${table('domain')} ADD COLUMN name_norm varchar(255) GENERATED ALWAYS AS (LOWER(TRIM(TRAILING '.' FROM name))) VIRTUAL`,
        );
      }
    } catch (e: any) {
      setDomainNormAvailable(false);
      console.log(`[migrate] 为 domain 添加 name_norm 生成列失败，回退表达式查询：${e?.message || e}`);
      return;
    }
  }
  setDomainNormAvailable(true);
  await ensureIndex('domain', 'idx_name_norm', '(`name_norm`)');
}

async function ensureIndex(tableName: string, indexName: string, columns: string): Promise<void> {
  try {
    const sqlite = getDbType() === 'sqlite';
    const actualName = sqlite ? sqliteIndexName(table(tableName), indexName) : indexName;
    if (!(await indexExists(table(tableName), actualName))) {
      if (sqlite) {
        await query(`CREATE INDEX IF NOT EXISTS \`${actualName}\` ON ${table(tableName)} ${columns}`);
      } else {
        await query(`ALTER TABLE ${table(tableName)} ADD INDEX ${indexName} ${columns}`);
      }
    }
  } catch (e: any) {
    // 单个索引创建失败（表不存在、列缺失、权限不足等）不应中断后续索引的创建
    console.log(`[migrate] 为 ${tableName} 创建索引 ${indexName} 失败（跳过）：${e?.message || e}`);
  }
}

function noCaseColumn(tableName: string, column: string): boolean {
  const specs: Array<[string, string[]]> = [
    ['user', ['username', 'email']],
    ['reg_code', ['code']],
    ['domain', ['name']],
    ['cdn_domain', ['name']],
    ['cert_domain', ['domain']],
    ['cert_cname', ['domain']],
    ['domain_alias', ['name']],
  ];
  const hit = specs
    .filter(([name]) => tableName === name || tableName.endsWith('_' + name))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return !!hit && hit[1].includes(column);
}

// 为单列补唯一索引：已存在唯一索引则跳过；创建失败时终止迁移，避免唯一约束长期缺失
async function ensureUniqueIndex(tableName: string, column: string, indexName: string): Promise<void> {
  if (await uniqueIndexExists(table(tableName), column)) return;
  try {
    if (getDbType() === 'sqlite') {
      const actualName = sqliteIndexName(table(tableName), indexName);
      const expr = noCaseColumn(tableName, column) ? `\`${column}\` COLLATE NOCASE` : `\`${column}\``;
      await query(`CREATE UNIQUE INDEX IF NOT EXISTS \`${actualName}\` ON ${table(tableName)} (${expr})`);
    } else {
      await query(`ALTER TABLE ${table(tableName)} ADD UNIQUE INDEX ${indexName} (${column})`);
    }
  } catch (e: any) {
    throw new Error(`迁移失败：为 ${tableName}.${column} 创建唯一索引 ${indexName} — ${e?.message || e}`);
  }
}

// 复合唯一索引：消除「先查后插」在并发/双击下的重复数据；创建失败时终止迁移
async function ensureCompositeUniqueIndex(tableName: string, columns: string[], indexName: string): Promise<void> {
  try {
    const sqlite = getDbType() === 'sqlite';
    const actualName = sqlite ? sqliteIndexName(table(tableName), indexName) : indexName;
    if (await indexExists(table(tableName), actualName)) return;
    const cols = columns
      .map((c) => (sqlite && noCaseColumn(tableName, c) ? `\`${c}\` COLLATE NOCASE` : `\`${c}\``))
      .join(', ');
    if (sqlite) {
      await query(`CREATE UNIQUE INDEX IF NOT EXISTS \`${actualName}\` ON ${table(tableName)} (${cols})`);
    } else {
      await query(`ALTER TABLE ${table(tableName)} ADD UNIQUE INDEX ${indexName} (${cols})`);
    }
  } catch (e: any) {
    throw new Error(`迁移失败：为 ${tableName}(${columns.join(',')}) 创建唯一索引 ${indexName} — ${e?.message || e}`);
  }
}

/**
 * 任务表 recordid 从 varchar(60) 放宽到 text，并把唯一键改为 (did, recordid)。
 * 第六轮 Technitium 稳定 RecordId 后长度普遍超过 60，MySQL strict 模式会直接拒绝写入。
 * MySQL 的 TEXT 不能整列做唯一索引，使用 191 字符前缀；应用层同时按 did 判重。
 */
async function migrateTaskRecordIds(): Promise<void> {
  const sqlite = getDbType() === 'sqlite';
  if (!sqlite) {
    for (const col of ['frequency', 'timeout', 'cycle']) {
      try {
        const cols = await listColumns(table('dmtask'));
        const def = cols.find((c) => String(c.Field) === col);
        if (def && /tinyint/i.test(String(def.Type || ''))) {
          const fallback = col === 'frequency' ? '' : col === 'cycle' ? ' DEFAULT 3' : ' DEFAULT 2';
          await query(`ALTER TABLE ${table('dmtask')} MODIFY COLUMN ${col} INT(11) NOT NULL${fallback}`);
        }
      } catch (e: any) {
        console.log(`[migrate] 放宽 dmtask.${col} 失败（跳过）：${e?.message || e}`);
      }
    }
  }
  for (const name of ['dmtask', 'sctask']) {
    const oldIndexes = name === 'dmtask' ? ['uniq_recordid'] : ['uniq_record_switch'];
    const newIndex = name === 'dmtask' ? 'uniq_did_recordid' : 'uniq_did_record_switch';
    const actualNew = sqlite ? sqliteIndexName(table(name), newIndex) : newIndex;
    let needTypeChange = false;
    if (!sqlite) {
      const cols = await listColumns(table(name));
      const rec = cols.find((c) => String(c.Field) === 'recordid');
      needTypeChange = /^(?:var)?char\(\d+\)$/.test(String(rec?.Type || '').toLowerCase());
    }
    const dropOld = async (): Promise<void> => {
      for (const idx of oldIndexes) {
        const actual = sqlite ? sqliteIndexName(table(name), idx) : idx;
        try {
          if (!(await indexExists(table(name), actual))) continue;
          if (sqlite) await query(`DROP INDEX \`${actual}\``);
          else await query(`ALTER TABLE ${table(name)} DROP INDEX ${idx}`);
        } catch (e: any) {
          console.log(`[migrate] 删除索引 ${name}.${idx} 失败（跳过）：${e?.message || e}`);
        }
      }
    };
    const createNew = async (): Promise<void> => {
      if (await indexExists(table(name), actualNew)) return;
      if (sqlite) {
        const cols = name === 'dmtask' ? '(`did`, `recordid`)' : '(`did`, `recordid`, `switchtype`, `switchtime`)';
        await query(`CREATE UNIQUE INDEX IF NOT EXISTS \`${actualNew}\` ON ${table(name)} ${cols}`);
      } else {
        const cols =
          name === 'dmtask'
            ? '(`did`, `recordid`(255))'
            : '(`did`, `recordid`(255), `switchtype`, `switchtime`)';
        await query(`ALTER TABLE ${table(name)} ADD UNIQUE INDEX ${newIndex} ${cols}`);
      }
    };
    if (sqlite || !needTypeChange) {
      try {
        await createNew();
      } catch (e: any) {
        throw new Error(`迁移失败：创建任务唯一索引 ${name}.${newIndex} — ${e?.message || e}`);
      }
      await dropOld();
    } else {
      await dropOld();
      try {
        await query(`ALTER TABLE ${table(name)} MODIFY COLUMN recordid TEXT NOT NULL`);
        console.log(`[migrate] ${name}.recordid 已放宽为 TEXT`);
      } catch (e: any) {
        throw new Error(`迁移失败：放宽 ${name}.recordid — ${e?.message || e}`);
      }
      try {
        await createNew();
      } catch (e: any) {
        throw new Error(`迁移失败：创建任务唯一索引 ${name}.${newIndex} — ${e?.message || e}`);
      }
    }
  }
}

async function ensureColumn(tableName: string, column: string, definition: string): Promise<void> {
  if (await columnExists(table(tableName), column)) return;
  try {
    await query(`ALTER TABLE ${table(tableName)} ADD COLUMN ${column} ${definition}`);
  } catch (e: any) {
    const msg = String(e?.message || e);
    // 多副本同时启动时另一个实例可能已加列：视为成功
    if (/duplicate column|already exists/i.test(msg)) return;
    // 其余失败必须向上抛出：继续执行后续迁移会让 token_version / owner_uid / rate_limit
    // 等关键列缺失，实例带病对外服务并持续 500，比启动失败更难排查。
    throw new Error(`迁移失败：${tableName}.${column} — ${msg}`);
  }
}

// 旧版 API v2 签名的一次性 nonce 表：同一 nonce 只能成功落库一次，借此拒绝重放
async function migrateLegacyNonce(): Promise<void> {
  const sqlite = getDbType() === 'sqlite';
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('legacy_nonce')} (
      nonce varchar(128) NOT NULL,
      uid int(11) unsigned NOT NULL,
      created_at datetime NOT NULL,
      PRIMARY KEY (nonce),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  );
  if (!sqlite) {
    const cols = await listColumns(table('legacy_nonce'));
    const def = cols.find((c) => String(c.Field) === 'nonce');
    if (def && !/varchar\(128\)/i.test(String(def.Type || ''))) {
      await query(`ALTER TABLE ${table('legacy_nonce')} MODIFY COLUMN nonce varchar(128) NOT NULL`);
    }
  }
}

// API 机器身份、幂等请求、统一异步任务与事件回调（幂等）
async function migrateApiGovernance(): Promise<void> {
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('api_key')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      uid int(11) unsigned NOT NULL,
      name varchar(64) NOT NULL DEFAULT '',
      key_prefix varchar(16) NOT NULL DEFAULT '',
      key_hash char(64) NOT NULL,
      scopes text NOT NULL,
      ip_allowlist text DEFAULT NULL,
      active tinyint(1) NOT NULL DEFAULT '1',
      expires_at datetime DEFAULT NULL,
      last_used_at datetime DEFAULT NULL,
      last_used_ip varchar(64) DEFAULT NULL,
      created_at datetime NOT NULL,
      revoked_at datetime DEFAULT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_key_hash (key_hash),
      KEY idx_uid (uid),
      KEY idx_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('idempotency_key')} (
      id bigint unsigned NOT NULL AUTO_INCREMENT,
      uid int(11) unsigned NOT NULL,
      key_hash char(64) NOT NULL,
      method varchar(8) NOT NULL,
      path varchar(255) NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'processing',
      http_status smallint NOT NULL DEFAULT '0',
      response mediumtext DEFAULT NULL,
      created_at datetime NOT NULL,
      expires_at datetime NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_uid_key (uid, key_hash),
      KEY idx_expire (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('async_job')} (
      id bigint unsigned NOT NULL AUTO_INCREMENT,
      uid int(11) unsigned NOT NULL,
      type varchar(48) NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'pending',
      total int(11) NOT NULL DEFAULT '0',
      done int(11) NOT NULL DEFAULT '0',
      failed int(11) NOT NULL DEFAULT '0',
      detail text DEFAULT NULL,
      result mediumtext DEFAULT NULL,
      error varchar(500) DEFAULT NULL,
      worker_id varchar(128) NOT NULL DEFAULT '',
      heartbeat_at datetime DEFAULT NULL,
      created_at datetime NOT NULL,
      started_at datetime DEFAULT NULL,
      finished_at datetime DEFAULT NULL,
      PRIMARY KEY (id),
      KEY idx_uid_time (uid, created_at),
      KEY idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('event_subscription')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      name varchar(100) NOT NULL,
      url varchar(500) NOT NULL,
      secret varchar(128) NOT NULL,
      events text NOT NULL,
      active tinyint(1) NOT NULL DEFAULT '1',
      last_status tinyint(1) DEFAULT NULL,
      last_error varchar(300) DEFAULT NULL,
      last_sent_at datetime DEFAULT NULL,
      created_at datetime NOT NULL,
      updated_at datetime DEFAULT NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('notification_log')} (
      id bigint unsigned NOT NULL AUTO_INCREMENT,
      module varchar(32) NOT NULL,
      event varchar(64) NOT NULL,
      status tinyint(1) NOT NULL DEFAULT '1',
      message varchar(500) DEFAULT NULL,
      detail text DEFAULT NULL,
      created_at datetime NOT NULL,
      PRIMARY KEY (id),
      KEY idx_time (created_at),
      KEY idx_module (module)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('event_delivery')} (
      id bigint unsigned NOT NULL AUTO_INCREMENT,
      sub_id int(11) unsigned NOT NULL,
      event varchar(96) NOT NULL,
      status varchar(16) NOT NULL,
      http_status smallint NOT NULL DEFAULT '0',
      error varchar(500) DEFAULT NULL,
      duration_ms int(11) NOT NULL DEFAULT '0',
      created_at datetime NOT NULL,
      PRIMARY KEY (id),
      KEY idx_sub_time (sub_id, created_at),
      KEY idx_event_time (event, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  // TTL 清理按 created_at 单列过滤，复合索引无法覆盖，表大后会退化为全表扫描。
  await ensureIndex('event_delivery', 'idx_created', '(`created_at`)');

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('notice_queue')} (
      id bigint unsigned NOT NULL AUTO_INCREMENT,
      action tinyint(1) NOT NULL DEFAULT '0',
      task_json text NOT NULL,
      result_json varchar(1000) NOT NULL DEFAULT '{}',
      attempts int(11) NOT NULL DEFAULT '0',
      created_at datetime NOT NULL,
      PRIMARY KEY (id),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
}

// 备份与个人凭证保险库：表结构 + 账户归属字段（幂等）
// 普通用户子域名授权的记录数展示缓存：避免每次打开域名列表都向云端拉整个 Zone。
async function migrateDomainSubcount(): Promise<void> {
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('domain_subcount')} (
      did int(11) unsigned NOT NULL,
      sub varchar(255) NOT NULL,
      record_count int(11) NOT NULL DEFAULT '0',
      updated_at datetime NOT NULL,
      PRIMARY KEY (did, sub),
      KEY idx_updated (updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
}

async function migrateBackupAndVault(): Promise<void> {
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('backup_job')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      kind varchar(16) NOT NULL DEFAULT 'manual',
      scope varchar(8) NOT NULL DEFAULT 'site',
      owner_uid int(11) unsigned NOT NULL DEFAULT '0',
      status varchar(12) NOT NULL DEFAULT 'running',
      file_name varchar(255) DEFAULT NULL,
      file_size bigint(20) NOT NULL DEFAULT '0',
      checksum char(64) DEFAULT NULL,
      dest varchar(12) NOT NULL DEFAULT 'local',
      dest_id int(11) unsigned NOT NULL DEFAULT '0',
      include_logs tinyint(1) NOT NULL DEFAULT '1',
      schedule_id int(11) unsigned NOT NULL DEFAULT '0',
      error varchar(500) DEFAULT NULL,
      meta text DEFAULT NULL,
      created_at datetime DEFAULT NULL,
      finished_at datetime DEFAULT NULL,
      PRIMARY KEY (id),
      KEY idx_scope_owner (scope, owner_uid),
      KEY idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  // 旧库可能只有早期版本的 backup_job 列集合；列表/导出接口已改为显式列，
  // 缺失任一列都会让「立即备份」直接失败，因此逐列补齐而不是只补 schedule_id。
  for (const [column, definition] of [
    ['kind', "varchar(16) NOT NULL DEFAULT 'manual'"],
    ['scope', "varchar(8) NOT NULL DEFAULT 'site'"],
    ['owner_uid', "int(11) unsigned NOT NULL DEFAULT '0'"],
    ['status', "varchar(12) NOT NULL DEFAULT 'running'"],
    ['file_name', 'varchar(255) DEFAULT NULL'],
    ['file_size', "bigint(20) NOT NULL DEFAULT '0'"],
    ['checksum', 'char(64) DEFAULT NULL'],
    ['dest', "varchar(12) NOT NULL DEFAULT 'local'"],
    ['dest_id', "int(11) unsigned NOT NULL DEFAULT '0'"],
    ['include_logs', "tinyint(1) NOT NULL DEFAULT '1'"],
    ['schedule_id', "int(11) unsigned NOT NULL DEFAULT '0'"],
    ['error', 'varchar(500) DEFAULT NULL'],
    ['meta', 'text DEFAULT NULL'],
    ['created_at', 'datetime DEFAULT NULL'],
    ['finished_at', 'datetime DEFAULT NULL'],
  ] as Array<[string, string]>) {
    await ensureColumn('backup_job', column, definition);
  }
  await ensureIndex('backup_job', 'idx_owner_created', '(`owner_uid`,`created_at`)');

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('backup_destination')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      name varchar(100) NOT NULL,
      type varchar(10) NOT NULL,
      config text NOT NULL,
      enabled tinyint(1) NOT NULL DEFAULT '1',
      last_test_at datetime DEFAULT NULL,
      last_test_ok tinyint(1) DEFAULT NULL,
      last_test_msg varchar(300) DEFAULT NULL,
      addtime datetime DEFAULT NULL,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  for (const [column, definition] of [
    ['enabled', "tinyint(1) NOT NULL DEFAULT '1'"],
    ['last_test_at', 'datetime DEFAULT NULL'],
    ['last_test_ok', 'tinyint(1) DEFAULT NULL'],
    ['last_test_msg', 'varchar(300) DEFAULT NULL'],
    ['addtime', 'datetime DEFAULT NULL'],
  ] as Array<[string, string]>) {
    await ensureColumn('backup_destination', column, definition);
  }

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('backup_schedule')} (
      id int(11) unsigned NOT NULL AUTO_INCREMENT,
      name varchar(100) NOT NULL,
      scope varchar(8) NOT NULL DEFAULT 'site',
      freq varchar(10) NOT NULL DEFAULT 'daily',
      hour tinyint(4) NOT NULL DEFAULT '3',
      minute tinyint(4) NOT NULL DEFAULT '0',
      weekday tinyint(4) NOT NULL DEFAULT '1',
      include_logs tinyint(1) NOT NULL DEFAULT '0',
      dest_id int(11) unsigned NOT NULL DEFAULT '0',
      keep_count int(11) NOT NULL DEFAULT '7',
      keep_days int(11) NOT NULL DEFAULT '30',
      enabled tinyint(1) NOT NULL DEFAULT '1',
      next_run datetime DEFAULT NULL,
      last_run datetime DEFAULT NULL,
      last_result varchar(300) DEFAULT NULL,
      addtime datetime DEFAULT NULL,
      PRIMARY KEY (id),
      KEY idx_next (enabled, next_run)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  for (const [column, definition] of [
    ['scope', "varchar(8) NOT NULL DEFAULT 'site'"],
    ['freq', "varchar(10) NOT NULL DEFAULT 'daily'"],
    ['hour', "tinyint(4) NOT NULL DEFAULT '3'"],
    ['minute', "tinyint(4) NOT NULL DEFAULT '0'"],
    ['weekday', "tinyint(4) NOT NULL DEFAULT '1'"],
    ['include_logs', "tinyint(1) NOT NULL DEFAULT '0'"],
    ['dest_id', "int(11) unsigned NOT NULL DEFAULT '0'"],
    ['keep_count', "int(11) NOT NULL DEFAULT '7'"],
    ['keep_days', "int(11) NOT NULL DEFAULT '30'"],
    ['enabled', "tinyint(1) NOT NULL DEFAULT '1'"],
    ['next_run', 'datetime DEFAULT NULL'],
    ['last_run', 'datetime DEFAULT NULL'],
    ['last_result', 'varchar(300) DEFAULT NULL'],
    ['addtime', 'datetime DEFAULT NULL'],
  ] as Array<[string, string]>) {
    await ensureColumn('backup_schedule', column, definition);
  }
  await ensureIndex('backup_schedule', 'idx_next', '(`enabled`, `next_run`)');

  await query(
    `CREATE TABLE IF NOT EXISTS ${table('user_vault')} (
      uid int(11) unsigned NOT NULL,
      mode varchar(12) NOT NULL DEFAULT 'none',
      kdf varchar(16) NOT NULL DEFAULT 'scrypt',
      kdf_params varchar(120) NOT NULL DEFAULT '{"N":32768,"r":8,"p":1}',
      salt varbinary(32) DEFAULT NULL,
      wrapped_dek varbinary(128) DEFAULT NULL,
      wrapped_dek_sys varbinary(128) DEFAULT NULL,
      salt_recovery varbinary(32) DEFAULT NULL,
      wrapped_dek_recovery varbinary(128) DEFAULT NULL,
      recovery_hash char(64) DEFAULT NULL,
      hint varchar(100) DEFAULT NULL,
      vault_epoch int(11) NOT NULL DEFAULT '0',
      exclude_from_site_backup tinyint(1) NOT NULL DEFAULT '0',
      fail_count int(11) NOT NULL DEFAULT '0',
      locked_until datetime DEFAULT NULL,
      created_at datetime DEFAULT NULL,
      updated_at datetime DEFAULT NULL,
      PRIMARY KEY (uid),
      KEY idx_mode (mode)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await ensureColumn('user_vault', 'vault_epoch', "int(11) NOT NULL DEFAULT '0'");

  for (const t of ['account', 'cdn_account', 'cert_account']) {
    await ensureColumn(t, 'owner_uid', "int(11) unsigned NOT NULL DEFAULT '0'");
    await ensureColumn(t, 'visibility', "varchar(10) NOT NULL DEFAULT 'shared'");
    await ensureIndex(t, 'idx_owner', '(`owner_uid`, `visibility`)');
  }

  // 同一账户下域名/加速域名唯一：并发提交会绕过应用层「先查后插」创建重复记录
  await ensureCompositeUniqueIndex('domain', ['aid', 'name'], 'uniq_aid_name');
  await ensureCompositeUniqueIndex('cdn_domain', ['aid', 'name'], 'uniq_cdn_aid_name');
  // 任务去重：键必须包含 did（不同域名可能复用同一厂商内的局部 RecordId）
  await migrateTaskRecordIds();

  // 单会话令牌吊销：登出后 jti 落库，令牌在过期前立即失效
  await query(
    `CREATE TABLE IF NOT EXISTS ${table('token_revocation')} (
      jti varchar(64) NOT NULL,
      uid int(11) unsigned NOT NULL DEFAULT '0',
      expire_at datetime NOT NULL,
      addtime datetime DEFAULT NULL,
      PRIMARY KEY (jti),
      KEY idx_expire (expire_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
}


/** 按主键分批 CASE WHEN 更新，把逐行 UPDATE 压缩为每批一次往返 */
async function applyCaseUpdates(
  tableName: string,
  column: string,
  keyColumn: string,
  pairs: Array<{ rid: any; val: string }>,
): Promise<number> {
  let applied = 0;
  const keyExpr = keyColumn === '`key`' ? '`key`' : keyColumn;
  for (let i = 0; i < pairs.length; i += 100) {
    const chunk = pairs.slice(i, i + 100);
    const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
    const params: any[] = [];
    for (const p of chunk) params.push(p.rid, p.val);
    params.push(...chunk.map((p) => p.rid));
    await query(
      `UPDATE ${table(tableName)} SET ${column} = CASE ${keyExpr} ${cases} ELSE ${column} END WHERE ${keyExpr} IN (${chunk.map(() => '?').join(',')})`,
      params,
    );
    applied += chunk.length;
  }
  return applied;
}

/**
 * 历史 enc:v1 只用 sys_key 派生密钥。配置了 DNSMGR_CONFIG_KEY 后，旧数据仍可被拖库的
 * sys_key 解出，v2 的“数据库泄露无法解密”目标对历史数据不成立。启动时把常见密文字段
 * 重加密为 v2；解不开的行保持原样并告警，不阻塞启动。
 */
async function migrateLegacyEncV1(): Promise<void> {
  if (!process.env.DNSMGR_CONFIG_KEY) return;
  const specs: Array<{ table: string; column: string; keyColumn?: string }> = [
    { table: 'user', column: 'totp_secret' },
    { table: 'account', column: 'config' },
    { table: 'cdn_account', column: 'config' },
    { table: 'cert_account', column: 'config' },
    { table: 'cert_order', column: 'privatekey' },
    { table: 'cert_order', column: 'info' },
    { table: 'cert_deploy', column: 'config' },
    { table: 'cf_rule_credential', column: 'config' },
    { table: 'event_subscription', column: 'secret' },
    { table: 'backup_destination', column: 'config' },
  ];
  let migrated = 0;
  for (const spec of specs) {
    try {
      const col = spec.column;
      const keyCol = spec.keyColumn || 'id';
      const rows = await query<any>(
        `SELECT ${keyCol} AS rid, ${col} AS val FROM ${table(spec.table)} WHERE ${col} LIKE 'enc:v1:%' LIMIT 5000`,
      );
      const pairs: Array<{ rid: any; val: string }> = [];
      for (const row of rows) {
        const plain = decryptText(String(row.val || ''));
        if (plain === null) {
          console.warn(`[migrate] ${spec.table}.${col} 的 enc:v1 密文无法解密，保持原样`);
          continue;
        }
        pairs.push({ rid: row.rid, val: encryptText(plain) });
      }
      migrated += await applyCaseUpdates(spec.table, col, keyCol, pairs);
    } catch (e: any) {
      console.warn(`[migrate] 迁移 ${spec.table}.${spec.column} 的 enc:v1 失败（跳过）：${e?.message || e}`);
    }
  }
  // config 表以 key 为主键，单独处理；只迁移敏感键，避免把普通配置误加密。
  try {
    const rows = await query<any>(`SELECT \`key\` AS k, value AS val FROM ${table('config')} WHERE value LIKE 'enc:v1:%' LIMIT 5000`);
    const pairs: Array<{ rid: any; val: string }> = [];
    for (const row of rows) {
      if (!isSecretKey(String(row.k || ''))) continue;
      const plain = decryptText(String(row.val || ''));
      if (plain === null) {
        console.warn(`[migrate] config.${row.k} 的 enc:v1 密文无法解密，保持原样`);
        continue;
      }
      pairs.push({ rid: row.k, val: encryptText(plain) });
    }
    migrated += await applyCaseUpdates('config', 'value', '`key`', pairs);
  } catch (e: any) {
    console.warn('[migrate] 迁移 config 的 enc:v1 失败（跳过）：' + (e?.message || e));
  }
  if (migrated > 0) console.log(`[migrate] 已将 ${migrated} 条历史 enc:v1 密文迁移为 enc:v2`);
}
