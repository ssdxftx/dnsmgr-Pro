CREATE TABLE IF NOT EXISTS `dnsmgr_config` (
  `key` varchar(32) NOT NULL,
  `value` TEXT DEFAULT NULL,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


CREATE TABLE IF NOT EXISTS `dnsmgr_account` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `type` varchar(20) NOT NULL,
  `name` varchar(255) NOT NULL,
  `config` text DEFAULT NULL,
  `remark` varchar(100) DEFAULT NULL,
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_domain` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `aid` int(11) unsigned NOT NULL,
  `cid` int(11) unsigned NOT NULL DEFAULT '0',
  `name` varchar(255) NOT NULL,
  `thirdid` varchar(60) DEFAULT NULL,
  `addtime` datetime DEFAULT NULL,
  `is_hide` tinyint(1) NOT NULL DEFAULT '0',
  `is_sso` tinyint(1) NOT NULL DEFAULT '0',
  `recordcount` int(1) NOT NULL DEFAULT '0',
  `remark` varchar(100) DEFAULT NULL,
  `is_notice` tinyint(1) NOT NULL DEFAULT '0',
  `regtime` datetime DEFAULT NULL,
  `expiretime` datetime DEFAULT NULL,
  `checktime` datetime DEFAULT NULL,
  `noticetime` datetime DEFAULT NULL,
  `checkstatus` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `name` (`name`),
  KEY `cid` (`cid`),
  KEY `idx_checkstatus` (`checkstatus`),
  KEY `idx_expiretime` (`expiretime`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_user` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `username` varchar(64) NOT NULL,
  `password` varchar(80) NOT NULL,
  `lang` varchar(10) NOT NULL DEFAULT '',
  `is_api` tinyint(1) NOT NULL DEFAULT '0',
  `apikey` varchar(32) DEFAULT NULL,
  `level` int(11) NOT NULL DEFAULT '0',
  `regtime` datetime DEFAULT NULL,
  `lasttime` datetime DEFAULT NULL,
  `totp_open` tinyint(1) NOT NULL DEFAULT '0',
  `totp_secret` varchar(100) DEFAULT NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `email` varchar(128) DEFAULT NULL,
  `remark` varchar(255) DEFAULT NULL,
  `check_whole` tinyint(1) NOT NULL DEFAULT '0',
  `stat_cache` tinyint(1) NOT NULL DEFAULT '0',
  `is_super` tinyint(1) NOT NULL DEFAULT '0',
  `token_version` int(11) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`),
  UNIQUE KEY `uniq_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 AUTO_INCREMENT=1000;

CREATE TABLE IF NOT EXISTS `dnsmgr_permission` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `uid` int(11) unsigned NOT NULL,
  `domain` varchar(255) NOT NULL,
  `sub` varchar(80) DEFAULT NULL,
  `readonly` tinyint(1) NOT NULL DEFAULT '0',
  `expiretime` datetime DEFAULT NULL,
  `aid` int(11) unsigned NOT NULL DEFAULT '0',
  `domain_id` int(11) unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `uid` (`uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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

CREATE TABLE IF NOT EXISTS `dnsmgr_log` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `uid` int(11) unsigned NOT NULL,
  `action` varchar(40) NOT NULL,
  `domain` varchar(255) NOT NULL DEFAULT '',
  `data` varchar(500) DEFAULT NULL,
  `addtime` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `uid` (`uid`),
  KEY `domain` (`domain`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_dmtask` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `did` int(11) unsigned NOT NULL,
  `rr` varchar(128) NOT NULL,
  `recordid` text NOT NULL,
  `type` tinyint(1) NOT NULL DEFAULT 0,
  `main_value` varchar(128) DEFAULT NULL,
  `backup_value` varchar(128) DEFAULT NULL,
  `checktype` tinyint(1) NOT NULL DEFAULT 0,
  `checkurl` varchar(512) DEFAULT NULL,
  `tcpport` int(5) DEFAULT NULL,
  `frequency` int(11) NOT NULL,
  `cycle` int(11) NOT NULL DEFAULT 3,
  `timeout` int(11) NOT NULL DEFAULT 2,
  `remark` varchar(100) DEFAULT NULL,
  `proxy` tinyint(1) NOT NULL DEFAULT 0,
  `cdn` tinyint(1) NOT NULL DEFAULT 0,
  `addtime` int(11) NOT NULL DEFAULT 0,
  `checktime` int(11) NOT NULL DEFAULT 0,
  `checknexttime` int(11) NOT NULL DEFAULT 0,
  `switchtime` int(11) NOT NULL DEFAULT 0,
  `errcount` tinyint(5) NOT NULL DEFAULT 0,
  `status` tinyint(1) NOT NULL DEFAULT 0,
  `active` tinyint(1) NOT NULL DEFAULT 0,
  `recordinfo` varchar(200) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `did` (`did`),
  KEY `idx_check` (`active`, `checknexttime`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_dmlog` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `taskid` int(11) unsigned NOT NULL,
  `action` tinyint(4) NOT NULL DEFAULT 0,
  `errmsg` varchar(100) DEFAULT NULL,
  `date` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `taskid` (`taskid`),
  KEY `date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_optimizeip` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `did` int(11) unsigned NOT NULL,
  `rr` varchar(128) NOT NULL,
  `type` tinyint(1) NOT NULL DEFAULT 0,
  `ip_type` varchar(10) NOT NULL,
  `cdn_type` tinyint(5) NOT NULL DEFAULT 1,
  `recordnum` tinyint(5) NOT NULL DEFAULT 2,
  `ttl` int(5) NOT NULL DEFAULT 600,
  `remark` varchar(100) DEFAULT NULL,
  `addtime` datetime NOT NULL,
  `updatetime` datetime DEFAULT NULL,
  `status` tinyint(1) NOT NULL DEFAULT 0,
  `active` tinyint(1) NOT NULL DEFAULT 0,
  `errmsg` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `did` (`did`),
  KEY `idx_active` (`active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cert_account` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `type` varchar(20) NOT NULL,
  `name` varchar(255) NOT NULL,
  `config` text DEFAULT NULL,
  `ext` text DEFAULT NULL,
  `remark` varchar(100) DEFAULT NULL,
  `deploy` tinyint(1) NOT NULL DEFAULT '0',
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cert_order` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `aid` int(11) unsigned NOT NULL,
  `keytype` varchar(20) DEFAULT NULL,
  `keysize` varchar(20) DEFAULT NULL,
  `addtime` datetime DEFAULT NULL,
  `updatetime` datetime DEFAULT NULL,
  `processid` varchar(32) DEFAULT NULL,
  `issuetime` datetime DEFAULT NULL,
  `expiretime` datetime DEFAULT NULL,
  `issuer` varchar(100) DEFAULT NULL,
  `status` tinyint(1) NOT NULL DEFAULT '0',
  `error` varchar(300) DEFAULT NULL,
  `isauto` tinyint(1) NOT NULL DEFAULT '0',
  `retry` tinyint(4) NOT NULL DEFAULT '0',
  `retry2` tinyint(4) NOT NULL DEFAULT '0',
  `retrytime` datetime DEFAULT NULL,
  `islock` tinyint(1) NOT NULL DEFAULT '0',
  `locktime` datetime DEFAULT NULL,
  `issend` tinyint(1) NOT NULL DEFAULT '0',
  `info` text DEFAULT NULL,
  `dns` text DEFAULT NULL,
  `fullchain` text DEFAULT NULL,
  `privatekey` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_renew` (`status`, `isauto`, `expiretime`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cert_domain` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `oid` int(11) unsigned NOT NULL,
  `domain` varchar(255) NOT NULL,
  `sort` int(11) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  KEY `oid` (`oid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cert_deploy` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `aid` int(11) unsigned NOT NULL,
  `oid` int(11) unsigned NOT NULL,
  `issuetime` datetime DEFAULT NULL,
  `config` text DEFAULT NULL,
  `remark` varchar(100) DEFAULT NULL,
  `addtime` datetime DEFAULT NULL,
  `lasttime` datetime DEFAULT NULL,
  `processid` varchar(32) DEFAULT NULL,
  `status` tinyint(1) NOT NULL DEFAULT 0,
  `error` varchar(300) DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT 0,
  `retry` tinyint(4) NOT NULL DEFAULT '0',
  `retrytime` datetime DEFAULT NULL,
  `islock` tinyint(1) NOT NULL DEFAULT '0',
  `locktime` datetime DEFAULT NULL,
  `issend` tinyint(1) NOT NULL DEFAULT '0',
  `info` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_due` (`active`, `islock`, `status`, `retry`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cert_cname` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `domain` varchar(255) NOT NULL,
  `did` int(11) unsigned NOT NULL,
  `rr` varchar(128) NOT NULL,
  `addtime` datetime DEFAULT NULL,
  `status` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_sctask` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `did` int(11) unsigned NOT NULL,
  `rr` varchar(128) NOT NULL,
  `recordid` text NOT NULL,
  `type` tinyint(1) NOT NULL DEFAULT 0,
  `cycle` tinyint(1) NOT NULL DEFAULT 0,
  `switchtype` tinyint(1) NOT NULL DEFAULT 0,
  `switchdate` varchar(10) DEFAULT NULL,
  `switchtime` varchar(20) DEFAULT NULL,
  `value` varchar(128) DEFAULT NULL,
  `line` varchar(20) DEFAULT NULL,
  `addtime` int(11) NOT NULL DEFAULT 0,
  `updatetime` int(11) NOT NULL DEFAULT 0,
  `nexttime` int(11) NOT NULL DEFAULT 0,
  `retry` int(11) NOT NULL DEFAULT 0,
  `active` tinyint(1) NOT NULL DEFAULT 0,
  `recordinfo` varchar(200) DEFAULT NULL,
  `remark` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `did` (`did`),
  KEY `idx_check` (`active`, `nexttime`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_domain_alias` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `did` int(11) unsigned NOT NULL,
  `name` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `did` (`did`),
  KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_domain_category` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `name` varchar(50) NOT NULL,
  `remark` varchar(100) DEFAULT NULL,
  `sort` int(11) NOT NULL DEFAULT '0',
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `sort` (`sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cdn_account` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `type` varchar(20) NOT NULL,
  `name` varchar(255) NOT NULL,
  `config` text DEFAULT NULL,
  `remark` varchar(100) DEFAULT NULL,
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cdn_domain` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `aid` int(11) unsigned NOT NULL,
  `did` int(11) unsigned NOT NULL DEFAULT '0',
  `name` varchar(255) NOT NULL,
  `route` varchar(20) NOT NULL,
  `zone_id` varchar(255) DEFAULT NULL,
  `origin` varchar(500) NOT NULL,
  `origin_type` varchar(20) DEFAULT 'ipaddr',
  `origin_host` varchar(255) DEFAULT NULL,
  `origin_protocol` varchar(20) DEFAULT 'follow',
  `http_port` int(11) DEFAULT '80',
  `https_port` int(11) DEFAULT '443',
  `service_area` varchar(30) DEFAULT 'mainland_china',
  `cname` varchar(255) DEFAULT NULL,
  `dns_record` varchar(255) DEFAULT NULL,
  `status` varchar(20) DEFAULT 'configuring',
  `https_enabled` tinyint(1) NOT NULL DEFAULT '0',
  `force_redirect` tinyint(1) NOT NULL DEFAULT '0',
  `remark` varchar(100) DEFAULT NULL,
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `name` (`name`),
  KEY `idx_route` (`route`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cdn_cache_rule` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `did` int(11) unsigned NOT NULL,
  `path` varchar(255) NOT NULL,
  `ttl` int(11) NOT NULL DEFAULT '0',
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `did` (`did`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cdn_preheat_task` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `name` varchar(100) DEFAULT NULL,
  `urls` text NOT NULL,
  `op` varchar(20) NOT NULL DEFAULT 'preheat',
  `cycle` varchar(20) NOT NULL DEFAULT 'daily',
  `interval_min` int(11) NOT NULL DEFAULT '0',
  `run_time` varchar(5) DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `last_run` datetime DEFAULT NULL,
  `next_run` datetime DEFAULT NULL,
  `addtime` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_check` (`active`, `next_run`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_dns_check_task` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `name` varchar(100) DEFAULT NULL,
  `did` int(11) unsigned NOT NULL,
  `uid` int(11) unsigned NOT NULL DEFAULT '0',
  `sub` varchar(255) DEFAULT NULL,
  `types` varchar(255) DEFAULT NULL,
  `cycle` varchar(20) NOT NULL DEFAULT 'daily',
  `interval_min` int(11) NOT NULL DEFAULT '0',
  `run_time` varchar(5) DEFAULT NULL,
  `notice_email` varchar(255) DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `last_run` datetime DEFAULT NULL,
  `last_status` tinyint(1) NOT NULL DEFAULT '0',
  `issue_count` int(11) NOT NULL DEFAULT '0',
  `next_run` datetime DEFAULT NULL,
  `addtime` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `did` (`did`),
  KEY `idx_check` (`active`, `next_run`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cdn_stat_data` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `route` varchar(20) NOT NULL,
  `aid` int(11) unsigned NOT NULL,
  `granularity` varchar(6) NOT NULL,
  `ts` datetime NOT NULL,
  `data` text NOT NULL,
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bucket` (`route`,`aid`,`granularity`,`ts`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cred_meta` (
  `cred_key` varchar(24) NOT NULL,
  `cycle_days` int(11) NOT NULL DEFAULT '0',
  `owner` varchar(64) NOT NULL DEFAULT '',
  `scope` varchar(16) NOT NULL DEFAULT 'full',
  `rotated_at` varchar(10) DEFAULT NULL,
  `exempt` varchar(200) NOT NULL DEFAULT '',
  `disabled` tinyint(1) NOT NULL DEFAULT '0',
  `note` varchar(255) NOT NULL DEFAULT '',
  `updatetime` datetime DEFAULT NULL,
  PRIMARY KEY (`cred_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cred_probe` (
  `cred_key` varchar(24) NOT NULL,
  `ok` tinyint(1) NOT NULL DEFAULT '0',
  `error_type` varchar(16) NOT NULL DEFAULT '',
  `error_code` varchar(64) NOT NULL DEFAULT '',
  `error_text` varchar(300) NOT NULL DEFAULT '',
  `cost_ms` int(11) NOT NULL DEFAULT '0',
  `fails` int(11) NOT NULL DEFAULT '0',
  `checked_at` datetime DEFAULT NULL,
  PRIMARY KEY (`cred_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cred_rotation` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `cred_key` varchar(24) NOT NULL,
  `old_tail` varchar(16) DEFAULT NULL,
  `new_tail` varchar(16) DEFAULT NULL,
  `ok` tinyint(1) NOT NULL DEFAULT '1',
  `note` varchar(255) NOT NULL DEFAULT '',
  `by_uid` int(11) unsigned NOT NULL DEFAULT '0',
  `by_name` varchar(64) NOT NULL DEFAULT '',
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_cred` (`cred_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cred_plan` (
  `cred_key` varchar(24) NOT NULL,
  `plan_date` varchar(10) DEFAULT NULL,
  `run_window` varchar(12) NOT NULL DEFAULT 'low',
  `switch_mode` varchar(12) NOT NULL DEFAULT 'pair',
  `review` tinyint(1) NOT NULL DEFAULT '0',
  `by_uid` int(11) unsigned NOT NULL DEFAULT '0',
  `updatetime` datetime DEFAULT NULL,
  PRIMARY KEY (`cred_key`),
  KEY `idx_date` (`plan_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cred_probe_log` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `cred_key` varchar(24) NOT NULL,
  `ok` tinyint(1) NOT NULL DEFAULT '0',
  `error_type` varchar(16) NOT NULL DEFAULT '',
  `cost_ms` int(11) NOT NULL DEFAULT '0',
  `checked_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_cred_time` (`cred_key`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cred_rollback` (
  `cred_key` varchar(24) NOT NULL,
  `config_enc` mediumtext,
  `old_tail` varchar(16) DEFAULT NULL,
  `new_tail` varchar(16) DEFAULT NULL,
  `expire_at` datetime DEFAULT NULL,
  `by_uid` int(11) unsigned NOT NULL DEFAULT '0',
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`cred_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_cred_revoke` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `cred_key` varchar(32) NOT NULL,
  `key_name` varchar(255) NOT NULL DEFAULT '',
  `method` varchar(16) NOT NULL DEFAULT 'audit',
  `state` varchar(8) NOT NULL DEFAULT 'open',
  `latency_sec` int(11) NOT NULL DEFAULT '0',
  `impact` int(11) NOT NULL DEFAULT '0',
  `ok` tinyint(1) NOT NULL DEFAULT '0',
  `confirmed` tinyint(1) NOT NULL DEFAULT '0',
  `note` varchar(255) NOT NULL DEFAULT '',
  `verify_json` text,
  `after_json` text,
  `by_uid` int(11) unsigned NOT NULL DEFAULT '0',
  `by_name` varchar(64) NOT NULL DEFAULT '',
  `addtime` datetime DEFAULT NULL,
  `closetime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_state` (`state`),
  KEY `idx_key` (`cred_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_deploy_account_meta` (
  `acc_id` int(11) unsigned NOT NULL,
  `status` tinyint(1) NOT NULL DEFAULT '1',
  `expire_at` varchar(10) NOT NULL DEFAULT '',
  `verified_at` datetime DEFAULT NULL,
  `verify_ok` tinyint(1) NOT NULL DEFAULT '0',
  `rotate_at` datetime DEFAULT NULL,
  `steps_json` text,
  `owner` varchar(64) NOT NULL DEFAULT '',
  `updatetime` datetime DEFAULT NULL,
  PRIMARY KEY (`acc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_deploy_account_log` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `acc_id` int(11) unsigned NOT NULL DEFAULT '0',
  `title` varchar(128) NOT NULL DEFAULT '',
  `detail` varchar(255) NOT NULL DEFAULT '',
  `tone` varchar(16) NOT NULL DEFAULT 'neutral',
  `by_name` varchar(64) NOT NULL DEFAULT '',
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_acc` (`acc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_deploy_account_history` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `acc_id` int(11) unsigned NOT NULL,
  `note` varchar(255) NOT NULL DEFAULT '',
  `tail` varchar(16) NOT NULL DEFAULT '',
  `by_name` varchar(64) NOT NULL DEFAULT '',
  `addtime` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_acc` (`acc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_user_invite` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `email` varchar(128) NOT NULL,
  `role` varchar(16) NOT NULL DEFAULT 'viewer',
  `token_hash` varchar(64) NOT NULL,
  `status` tinyint(1) NOT NULL DEFAULT '0',
  `expires_at` datetime DEFAULT NULL,
  `invited_by` int(11) unsigned NOT NULL DEFAULT '0',
  `accepted_uid` int(11) unsigned NOT NULL DEFAULT '0',
  `created_at` datetime DEFAULT NULL,
  `accepted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_token` (`token_hash`),
  KEY `idx_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_inbox_state` (
  `id` int(11) unsigned NOT NULL auto_increment,
  `uid` int(11) unsigned NOT NULL,
  `signal_key` varchar(160) NOT NULL,
  `state` varchar(8) NOT NULL DEFAULT 'ignored',
  `snooze_until` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_uid_signal` (`uid`, `signal_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_notify_route` (
  `event` varchar(64) NOT NULL,
  `channel` varchar(24) NOT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`event`, `channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_notify_silence` (
  `id` int(11) NOT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '0',
  `from_time` varchar(5) NOT NULL DEFAULT '23:00',
  `to_time` varchar(5) NOT NULL DEFAULT '08:00',
  `only_error` tinyint(1) NOT NULL DEFAULT '1',
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_site_security` (
  `site_key` varchar(128) NOT NULL,
  `waf_mode` varchar(12) NOT NULL DEFAULT 'off',
  `rules_json` text,
  `updated_by` int(11) unsigned NOT NULL DEFAULT '0',
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`site_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_alert_state` (
  `alert_id` int(11) unsigned NOT NULL,
  `fp` varchar(120) NOT NULL DEFAULT '',
  `state` varchar(16) NOT NULL DEFAULT 'acked',
  `ack_by` varchar(64) DEFAULT NULL,
  `ack_at` datetime DEFAULT NULL,
  `silence_until` datetime DEFAULT NULL,
  `silence_min` int(11) NOT NULL DEFAULT '0',
  `reason` varchar(255) DEFAULT NULL,
  `note` varchar(500) DEFAULT NULL,
  `title` varchar(255) NOT NULL DEFAULT '',
  `sev` varchar(8) NOT NULL DEFAULT 'minor',
  `target_kind` varchar(16) NOT NULL DEFAULT '',
  `target_name` varchar(128) NOT NULL DEFAULT '',
  `by_uid` int(11) unsigned NOT NULL DEFAULT '0',
  `updatetime` datetime DEFAULT NULL,
  PRIMARY KEY (`alert_id`),
  KEY `idx_state` (`state`),
  KEY `idx_fp` (`fp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_user_pref` (
  `uid` int(11) unsigned NOT NULL,
  `prefs` text NOT NULL,
  `updatetime` datetime DEFAULT NULL,
  PRIMARY KEY (`uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_task_day` (
  `kind` varchar(16) NOT NULL,
  `task_id` int(11) unsigned NOT NULL,
  `day` char(10) NOT NULL,
  `state` char(1) NOT NULL DEFAULT 's',
  `runs` int(11) NOT NULL DEFAULT '1',
  `last_at` datetime DEFAULT NULL,
  `note` varchar(255) NOT NULL DEFAULT '',
  `updatetime` datetime DEFAULT NULL,
  PRIMARY KEY (`kind`,`task_id`,`day`),
  KEY `idx_day` (`day`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_user_session` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `sid` varchar(64) NOT NULL,
  `uid` int(11) unsigned NOT NULL,
  `ip` varchar(64) NOT NULL DEFAULT '',
  `ua` varchar(255) NOT NULL DEFAULT '',
  `created_at` datetime DEFAULT NULL,
  `last_at` datetime DEFAULT NULL,
  `expire_at` datetime DEFAULT NULL,
  `revoked_at` datetime DEFAULT NULL,
  `revoke_by` varchar(16) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sid` (`sid`),
  KEY `idx_uid` (`uid`),
  KEY `idx_expire` (`expire_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_recovery_code` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `uid` int(11) unsigned NOT NULL,
  `code_hash` char(64) NOT NULL,
  `used_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_uid` (`uid`),
  KEY `idx_hash` (`code_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_trusted_device` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `uid` int(11) unsigned NOT NULL,
  `token_hash` char(64) NOT NULL,
  `ua` varchar(255) NOT NULL DEFAULT '',
  `ip` varchar(64) NOT NULL DEFAULT '',
  `created_at` datetime DEFAULT NULL,
  `last_used_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `revoked_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_token` (`token_hash`),
  KEY `idx_uid` (`uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_dns_probe_result` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `task_id` int(11) unsigned NOT NULL,
  `line` varchar(16) NOT NULL,
  `rtype` varchar(12) NOT NULL DEFAULT '',
  `expect` varchar(255) NOT NULL DEFAULT '',
  `status` varchar(12) NOT NULL,
  `value` varchar(255) NOT NULL DEFAULT '',
  `ms` int(11) NOT NULL DEFAULT '0',
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_task` (`task_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_retry_policy` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(80) NOT NULL DEFAULT '',
  `note` varchar(255) NOT NULL DEFAULT '',
  `enabled` tinyint(1) NOT NULL DEFAULT 1,
  `classes_json` varchar(255) NOT NULL DEFAULT '[]',
  `kinds_json` varchar(255) NOT NULL DEFAULT '[]',
  `max_attempts` int(11) NOT NULL DEFAULT 0,
  `mode` varchar(8) NOT NULL DEFAULT 'fixed',
  `base_sec` int(11) NOT NULL DEFAULT 0,
  `factor` float NOT NULL DEFAULT 1,
  `cap_sec` int(11) NOT NULL DEFAULT 0,
  `jitter` int(11) NOT NULL DEFAULT 0,
  `on_exhaust` varchar(12) NOT NULL DEFAULT 'notify',
  `fallback` varchar(120) NOT NULL DEFAULT '',
  `window_min` int(11) NOT NULL DEFAULT 0,
  `updated_by` int(11) unsigned NOT NULL DEFAULT 0,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_retry_task` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `uid` int(11) unsigned NOT NULL DEFAULT 0,
  `source_job_id` bigint unsigned NOT NULL DEFAULT 0,
  `job_id` bigint unsigned NOT NULL DEFAULT 0,
  `task_type` varchar(48) NOT NULL DEFAULT '',
  `job_detail` text,
  `title` varchar(160) NOT NULL DEFAULT '',
  `target` varchar(255) NOT NULL DEFAULT '',
  `cls` varchar(16) NOT NULL DEFAULT 'unknown',
  `error` varchar(500) NOT NULL DEFAULT '',
  `policy_id` int(11) NOT NULL DEFAULT 0,
  `attempt` int(11) NOT NULL DEFAULT 0,
  `max_attempts` int(11) NOT NULL DEFAULT 0,
  `next_at` datetime DEFAULT NULL,
  `status` varchar(12) NOT NULL DEFAULT 'waiting',
  `first_failed_at` datetime DEFAULT NULL,
  `finished_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_source_job` (`source_job_id`),
  KEY `idx_status_next` (`status`, `next_at`),
  KEY `idx_uid_time` (`uid`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_incident` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(24) NOT NULL DEFAULT '',
  `title` varchar(160) NOT NULL DEFAULT '',
  `sev` varchar(8) NOT NULL DEFAULT 'sev2',
  `state` varchar(12) NOT NULL DEFAULT 'ongoing',
  `summary` text,
  `root_cause` text,
  `good_json` text,
  `bad_json` text,
  `owner_uid` int(11) unsigned NOT NULL DEFAULT 0,
  `owner_name` varchar(64) NOT NULL DEFAULT '',
  `alert_ids_json` varchar(500) NOT NULL DEFAULT '[]',
  `related_json` varchar(255) NOT NULL DEFAULT '[]',
  `announced` tinyint(1) NOT NULL DEFAULT 0,
  `start_at` datetime DEFAULT NULL,
  `end_at` datetime DEFAULT NULL,
  `created_by` int(11) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_state` (`state`),
  KEY `idx_start` (`start_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_incident_action` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `incident_id` int(11) unsigned NOT NULL DEFAULT 0,
  `text` varchar(255) NOT NULL DEFAULT '',
  `owner` varchar(64) NOT NULL DEFAULT '',
  `due_date` varchar(10) NOT NULL DEFAULT '',
  `state` varchar(12) NOT NULL DEFAULT 'todo',
  `note` varchar(255) NOT NULL DEFAULT '',
  `created_by` int(11) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_incident` (`incident_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_incident_event` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `incident_id` int(11) unsigned NOT NULL DEFAULT 0,
  `kind` varchar(16) NOT NULL DEFAULT 'note',
  `text` varchar(500) NOT NULL DEFAULT '',
  `actor` varchar(64) NOT NULL DEFAULT '',
  `ref_label` varchar(64) NOT NULL DEFAULT '',
  `ref_to` varchar(160) NOT NULL DEFAULT '',
  `at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_incident` (`incident_id`, `at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_oncall_shift` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `shift_date` varchar(10) NOT NULL,
  `role` varchar(12) NOT NULL,
  `uid` int(11) unsigned NOT NULL DEFAULT 0,
  `username` varchar(64) NOT NULL DEFAULT '',
  `swapped` tinyint(1) NOT NULL DEFAULT 0,
  `cover_for` varchar(64) NOT NULL DEFAULT '',
  `note` varchar(255) NOT NULL DEFAULT '',
  `updated_by` int(11) unsigned NOT NULL DEFAULT 0,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_date_role` (`shift_date`, `role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_oncall_escalation` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `level` int(11) NOT NULL DEFAULT 1,
  `after_min` int(11) NOT NULL DEFAULT 5,
  `who` varchar(120) NOT NULL DEFAULT '',
  `how` varchar(80) NOT NULL DEFAULT '',
  `note` varchar(255) NOT NULL DEFAULT '',
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_level` (`level`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_oncall_silence` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `target` varchar(160) NOT NULL DEFAULT '',
  `until_at` datetime DEFAULT NULL,
  `duration_min` int(11) NOT NULL DEFAULT 0,
  `reason` varchar(255) NOT NULL DEFAULT '',
  `by_name` varchar(64) NOT NULL DEFAULT '',
  `by_uid` int(11) unsigned NOT NULL DEFAULT 0,
  `extended` int(11) NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_until` (`until_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_oncall_alert_notify` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `alert_id` int(11) unsigned NOT NULL DEFAULT 0,
  `fp` varchar(120) NOT NULL DEFAULT '',
  `title` varchar(255) NOT NULL DEFAULT '',
  `uid` int(11) unsigned NOT NULL DEFAULT 0,
  `username` varchar(64) NOT NULL DEFAULT '',
  `status` tinyint(1) NOT NULL DEFAULT 1,
  `message` varchar(500) NOT NULL DEFAULT '',
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_alert` (`alert_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_oncall_nag` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `alert_id` int(11) unsigned NOT NULL DEFAULT 0,
  `nags` int(11) NOT NULL DEFAULT 0,
  `escalated_to` varchar(64) NOT NULL DEFAULT '',
  `escalated_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_alert` (`alert_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_site_rule` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(80) NOT NULL DEFAULT '',
  `group_name` varchar(16) NOT NULL DEFAULT 'security',
  `priority` int(11) NOT NULL DEFAULT 50,
  `enabled` tinyint(1) NOT NULL DEFAULT 1,
  `conditions_json` text,
  `action_type` varchar(24) NOT NULL DEFAULT '',
  `action_value` varchar(120) NOT NULL DEFAULT '',
  `scope` varchar(8) NOT NULL DEFAULT 'all',
  `site_ids_json` text,
  `note` varchar(255) NOT NULL DEFAULT '',
  `updated_by` int(11) unsigned NOT NULL DEFAULT 0,
  `updated_by_name` varchar(64) NOT NULL DEFAULT '',
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_site_rule_apply` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `rule_id` int(11) NOT NULL DEFAULT 0,
  `site_id` varchar(120) NOT NULL DEFAULT '',
  `provider` varchar(32) NOT NULL DEFAULT '',
  `status` varchar(12) NOT NULL DEFAULT 'failed',
  `remote_rule_id` varchar(120) NOT NULL DEFAULT '',
  `request_json` text,
  `error` varchar(500) NOT NULL DEFAULT '',
  `applied_by` int(11) unsigned NOT NULL DEFAULT 0,
  `applied_at` datetime DEFAULT NULL,
  `duration_ms` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_rule_site` (`rule_id`, `site_id`),
  KEY `idx_site` (`site_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_approval_rule` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(80) NOT NULL DEFAULT '',
  `note` varchar(255) NOT NULL DEFAULT '',
  `kinds_json` varchar(255) NOT NULL DEFAULT '[]',
  `min_score` int(11) NOT NULL DEFAULT 0,
  `priority` int(11) NOT NULL DEFAULT 0,
  `need` int(11) NOT NULL DEFAULT 0,
  `roles_json` varchar(120) NOT NULL DEFAULT '[]',
  `exclude_requester` tinyint(1) NOT NULL DEFAULT 1,
  `window_min` int(11) NOT NULL DEFAULT 30,
  `ttl_hours` int(11) NOT NULL DEFAULT 48,
  `enabled` tinyint(1) NOT NULL DEFAULT 1,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_approval_request` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `no` varchar(32) NOT NULL DEFAULT '',
  `title` varchar(160) NOT NULL DEFAULT '',
  `reason` text,
  `requester_uid` int(11) unsigned NOT NULL DEFAULT 0,
  `requester_name` varchar(64) NOT NULL DEFAULT '',
  `kind` varchar(16) NOT NULL DEFAULT '',
  `action` varchar(16) NOT NULL DEFAULT '',
  `target` varchar(255) NOT NULL DEFAULT '',
  `payload_json` text,
  `diff_json` text,
  `scope_json` text,
  `risk_json` text,
  `state` varchar(12) NOT NULL DEFAULT 'pending',
  `need_count` int(11) NOT NULL DEFAULT 0,
  `need_roles_json` varchar(120) NOT NULL DEFAULT '[]',
  `exclude_requester` tinyint(1) NOT NULL DEFAULT 1,
  `ttl_hours` int(11) NOT NULL DEFAULT 48,
  `window_min` int(11) NOT NULL DEFAULT 30,
  `rule_id` int(11) NOT NULL DEFAULT 0,
  `approvers_json` text,
  `created_at` datetime DEFAULT NULL,
  `expire_at` datetime DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `window_until` datetime DEFAULT NULL,
  `executed_at` datetime DEFAULT NULL,
  `execution_json` text,
  `rejected_at` datetime DEFAULT NULL,
  `withdrawn_at` datetime DEFAULT NULL,
  `urgent` tinyint(1) NOT NULL DEFAULT 0,
  `review_due_at` datetime DEFAULT NULL,
  `review_done` tinyint(1) NOT NULL DEFAULT 0,
  `review_note` varchar(255) NOT NULL DEFAULT '',
  `review_by` varchar(64) NOT NULL DEFAULT '',
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_no` (`no`),
  KEY `idx_state` (`state`),
  KEY `idx_requester` (`requester_uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_approval_decision` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` int(11) NOT NULL DEFAULT 0,
  `at` datetime DEFAULT NULL,
  `who` varchar(64) NOT NULL DEFAULT '',
  `act` varchar(24) NOT NULL DEFAULT '',
  `note` varchar(255) NOT NULL DEFAULT '',
  `cost_min` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_request` (`request_id`),
  KEY `idx_at` (`at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_sso_provider` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `protocol` varchar(12) NOT NULL DEFAULT 'oidc',
  `enabled` tinyint(1) NOT NULL DEFAULT 0,
  `issuer` varchar(255) NOT NULL DEFAULT '',
  `client_id` varchar(160) NOT NULL DEFAULT '',
  `client_secret_enc` text,
  `scopes` varchar(255) NOT NULL DEFAULT 'openid profile email',
  `mapping_json` text,
  `rules_json` text,
  `policy_json` text,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  `enabled_at` datetime DEFAULT NULL,
  `last_test_at` datetime DEFAULT NULL,
  `last_test_ok` tinyint(1) NOT NULL DEFAULT 0,
  `last_error` varchar(500) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_user_identity` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `uid` int(11) unsigned NOT NULL DEFAULT 0,
  `provider_id` int(11) NOT NULL DEFAULT 0,
  `subject` varchar(255) NOT NULL DEFAULT '',
  `username` varchar(64) NOT NULL DEFAULT '',
  `email` varchar(128) NOT NULL DEFAULT '',
  `created_at` datetime DEFAULT NULL,
  `last_login_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_provider_subject` (`provider_id`, `subject`),
  UNIQUE KEY `uniq_provider_uid` (`provider_id`, `uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_sso_auth_state` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `state_hash` varchar(64) NOT NULL DEFAULT '',
  `nonce` varchar(120) NOT NULL DEFAULT '',
  `verifier_enc` text,
  `redirect_uri` varchar(255) NOT NULL DEFAULT '',
  `created_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `used` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_state` (`state_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_sso_ticket` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticket_hash` varchar(64) NOT NULL DEFAULT '',
  `uid` int(11) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `used` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_ticket` (`ticket_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_directory_source` (
  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(80) NOT NULL DEFAULT '',
  `kind` varchar(12) NOT NULL DEFAULT 'scim',
  `base_url` varchar(255) NOT NULL DEFAULT '',
  `token_enc` text,
  `enabled` tinyint(1) NOT NULL DEFAULT 0,
  `group_map_json` text,
  `default_role` varchar(12) NOT NULL DEFAULT 'viewer',
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  `last_sync_at` datetime DEFAULT NULL,
  `last_result` varchar(12) NOT NULL DEFAULT '',
  `last_error` varchar(500) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `dnsmgr_directory_run` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `at` datetime DEFAULT NULL,
  `trigger_type` varchar(12) NOT NULL DEFAULT 'manual',
  `result` varchar(12) NOT NULL DEFAULT 'ok',
  `added` int(11) NOT NULL DEFAULT 0,
  `disabled` int(11) NOT NULL DEFAULT 0,
  `skipped` int(11) NOT NULL DEFAULT 0,
  `ms` int(11) NOT NULL DEFAULT 0,
  `note` varchar(500) NOT NULL DEFAULT '',
  `detail_json` text,
  PRIMARY KEY (`id`),
  KEY `idx_at` (`at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
