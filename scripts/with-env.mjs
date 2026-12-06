#!/usr/bin/env node
/**
 * 跨平台环境变量前缀包装器。
 *
 * 用法：node scripts/with-env.mjs KEY=VALUE [KEY2=VALUE2 ...] <command> [args...]
 * 例如：node scripts/with-env.mjs SIMPLE_MODE=true npm run build
 *
 * 替代 POSIX 专属的 `KEY=VALUE command` 内联赋值写法——该写法在 Windows
 * PowerShell/cmd 下不可用。本脚本把前缀中的 KEY=VALUE 写入子进程环境后
 * 原样执行剩余命令，退出码透传。
 */
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const env = { ...process.env };

let i = 0;
while (i < argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) {
  const eq = argv[i].indexOf('=');
  env[argv[i].slice(0, eq)] = argv[i].slice(eq + 1);
  i++;
}

const command = argv.slice(i);
if (command.length === 0) {
  console.error(
    'Usage: node scripts/with-env.mjs KEY=VALUE <command> [args...]'
  );
  process.exit(1);
}

const result = spawnSync(command[0], command.slice(1), {
  env,
  stdio: 'inherit',
  // Windows 上 npm/npx 是 .cmd 包装脚本，必须经 shell 解析。
  shell: process.platform === 'win32',
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
