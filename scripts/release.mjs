#!/usr/bin/env node
/**
 * 发布新版本：升级版本号 -> 提交 -> 打版本标签 -> 推送代码与标签
 *
 * 用法：
 *   git add <本次改动的文件>          # 先把要发布的内容加入暂存区
 *   node scripts/release.mjs 1.0.2    # 可选：追加自定义提交信息
 *
 * 版本标签统一为 vX.Y.Z（如 v1.0.2），代码与标签在同一次推送中提交到 origin。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_FILES = ['frontend/package.json', 'frontend/package-lock.json', 'backend/package.json', 'backend/package-lock.json', 'docs-site/package.json', 'docs-site/package-lock.json'];

function git(args, opts = {}) {
  const out = execFileSync('git', args, { cwd: root, encoding: 'utf8', ...opts });
  // stdio:'inherit' 时 execFileSync 返回 null
  return out ? String(out).trim() : '';
}

function fail(msg) {
  console.error(`\n[release] 发布中止：${msg}\n`);
  process.exit(1);
}

function runCheck(label, command, args, cwd) {
  console.log(`[release] ${label} ...`);
  try {
    execFileSync(command, args, { cwd: join(root, cwd), stdio: 'inherit' });
  } catch {
    fail(`${label} 未通过`);
  }
}

const [version, ...msgParts] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  fail('请提供符合 x.y.z 的版本号，例如：node scripts/release.mjs 1.0.1');
}
const tag = `v${version}`;
const message = msgParts.join(' ').trim() || `chore(release): ${tag}`;

if (git(['tag', '-l', tag])) fail(`标签 ${tag} 已存在`);

const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'main') fail(`当前分支为 ${branch}，请在 main 分支发布`);

const status = git(['status', '--porcelain']).split('\n').filter(Boolean);
const unstaged = status.filter((line) => line.startsWith('??') || line[1] !== ' ');
if (unstaged.length) {
  fail('存在未暂存或未跟踪改动，请先提交/暂存或清理后再发布：\n' + unstaged.map((f) => '  - ' + f).join('\n'));
}

const staged = git(['diff', '--cached', '--name-only']);
if (!staged) fail('暂存区为空，请先 git add 本次要发布的改动');
const stagedFiles = staged.split('\n').filter(Boolean);
const forbidden = stagedFiles.filter((f) =>
  /^(workers\/|export\/|frontend\/dist\/|node_modules\/)/.test(f) ||
  f === 'package-lock.json' ||
  /(^|\/)\.env(\.|$)/.test(f) ||
  /\.(pem|key|p12|pfx|dnsmgrbk)$/i.test(f)
);
if (forbidden.length) {
  fail('暂存区包含禁止发布的文件：\n' + forbidden.map((f) => '  - ' + f).join('\n'));
}
console.log(`[release] 待发布改动：\n${stagedFiles.map((f) => '  - ' + f).join('\n')}`);

// 发布前必须通过构建与自检；任何一步失败都在改版本号/打标签前中止。
git(['diff', '--cached', '--check']);
runCheck('后端类型检查', 'npx', ['tsc', '--noEmit'], 'backend');
runCheck('MCP 自检', 'npm', ['run', 'check:mcp', '--silent'], 'backend');
runCheck('SQLite 安装自检', 'npm', ['run', 'check:sqlite', '--silent'], 'backend');
runCheck('备份自检', 'npm', ['run', 'check:backup', '--silent'], 'backend');
runCheck('备份接口自检', 'npm', ['run', 'check:backup-api', '--silent'], 'backend');
runCheck('证书接口自检', 'npm', ['run', 'check:cert-api', '--silent'], 'backend');
runCheck('部署与吊销接口自检', 'npm', ['run', 'check:deploy-api', '--silent'], 'backend');
runCheck('P0 接口自检', 'npm', ['run', 'check:p0-api', '--silent'], 'backend');
runCheck('P1 接口自检', 'npm', ['run', 'check:p1-api', '--silent'], 'backend');
runCheck('P2 接口自检', 'npm', ['run', 'check:p2-api', '--silent'], 'backend');
runCheck('P3 接口自检', 'npm', ['run', 'check:p3-api', '--silent'], 'backend');
runCheck('审计覆盖检查', 'npm', ['run', 'check:audit', '--silent'], 'backend');
runCheck('凭据中心自检', 'npm', ['run', 'check:credentials', '--silent'], 'backend');
runCheck('告警中心自检', 'npm', ['run', 'check:alerts', '--silent'], 'backend');
runCheck('心跳与活跃度自检', 'npm', ['run', 'check:activity', '--silent'], 'backend');
runCheck('总览脉冲自检', 'npm', ['run', 'check:pulse', '--silent'], 'backend');
runCheck('任务逐日记录自检', 'npm', ['run', 'check:taskday', '--silent'], 'backend');
runCheck('站点聚合自检', 'npm', ['run', 'check:sites', '--silent'], 'backend');
runCheck('个人设置自检', 'npm', ['run', 'check:personal', '--silent'], 'backend');
runCheck('二次验证自检', 'npm', ['run', 'check:totp', '--silent'], 'backend');
runCheck('恢复码自检', 'npm', ['run', 'check:recovery', '--silent'], 'backend');
runCheck('可信设备自检', 'npm', ['run', 'check:devices', '--silent'], 'backend');
runCheck('前端类型检查', 'npx', ['vue-tsc', '--noEmit'], 'frontend');
runCheck('前端 i18n 检查', 'npm', ['run', 'check:i18n', '--silent'], 'frontend');
runCheck('前端静态 UI 检查', 'npm', ['run', 'check:ui', '--silent'], 'frontend');
runCheck('前端 UI 打磨门禁', 'npm', ['run', 'check:polish', '--silent'], 'frontend');
runCheck('前端外壳一致性检查', 'npm', ['run', 'check:shell', '--silent'], 'frontend');
runCheck('前端接口契约检查', 'npm', ['run', 'check:api', '--silent'], 'frontend');
runCheck('前端逻辑断言', 'npm', ['run', 'test:logic', '--silent'], 'frontend');
runCheck('前端构建', 'npm', ['run', 'build', '--silent'], 'frontend');

for (const rel of VERSION_FILES) {
  const file = join(root, rel);
  let json;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`解析 ${rel} 失败：${e.message}`);
  }
  json.version = version;
  if (rel.endsWith('package-lock.json') && json.packages?.['']) json.packages[''].version = version;
  writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  console.log(`[release] ${rel} -> ${version}`);
}

git(['add', ...VERSION_FILES], { stdio: 'inherit' });
git(['commit', '-m', message], { stdio: 'inherit' });
git(['tag', '-a', tag, '-m', `${tag}: ${message}`], { stdio: 'inherit' });
git(['push', 'origin', 'main', tag], { stdio: 'inherit' });

console.log(`\n[release] 完成：${tag} 已推送（分支 main + 标签 ${tag}）`);
if (!msgParts.length) console.log('[release] 提示：可通过第二个参数自定义提交信息');
