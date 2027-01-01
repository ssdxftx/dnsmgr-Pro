// 构建产物里需要随 JS 一起存在的非 TS 资源：
// - src/sql/schema-init.sql：首次安装建表脚本（installer.ts 按模块相对路径读取）
// - src/lib/cdn/esaApiCatalog.json：阿里云 ESA 接口目录（esaApiCatalog.ts 按模块相对路径读取）
import { cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
cpSync(join(root, 'src/sql'), join(root, 'dist/sql'), { recursive: true });
cpSync(join(root, 'src/lib/cdn/esaApiCatalog.json'), join(root, 'dist/lib/cdn/esaApiCatalog.json'));
console.log('[build] 资源文件已复制到 dist/');
