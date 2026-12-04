#!/usr/bin/env node

/**
 * Caddy 访问日志字段白名单审计（交接清单 2.8 的维护守护）。
 *
 * 背景：deploy/Caddyfile 的日志最小化采用黑名单式 `filter delete`，只覆盖
 * Caddy 2.11.4 的已知默认字段。Caddy 升级新增默认字段时会静默进入日志，
 * 与「IP/时间/路径/状态/UA + 运维排障字段」的最小化承诺冲突。
 *
 * 用法：
 *   node scripts/audit-caddy-log.mjs <access.log 样本路径>
 *   npm run audit:caddy-log -- <access.log 样本路径>
 *
 * 读取 JSON-lines 日志，校验顶层字段与 request 子字段均在白名单内；
 * 发现白名单外字段即列出并 exit 1。Caddy 升级或日志配置变更后，
 * 取一段真实日志运行本脚本；若报出新字段，先判断是否需补 delete。
 */

import fs from 'node:fs';

// 与 deploy/Caddyfile 的 filter delete 后的残留字段对齐。
const ALLOWED_TOP = new Set([
  'level',
  'ts',
  'logger',
  'msg',
  'request',
  'duration',
  'size',
  'status',
  'ua', // log_append 提取的 User-Agent
]);

const ALLOWED_REQUEST = new Set([
  'remote_ip',
  'client_ip',
  'method',
  'host',
  'uri',
  'proto',
]);

const file = process.argv[2];
if (!file) {
  console.error('用法: node scripts/audit-caddy-log.mjs <access.log 样本路径>');
  process.exit(2);
}

let content;
try {
  content = fs.readFileSync(file, 'utf8');
} catch (err) {
  console.error(`无法读取日志文件: ${err.message}`);
  process.exit(2);
}

const lines = content.split('\n').filter((line) => line.trim());
const unknown = new Map();
let checked = 0;
let skipped = 0;

for (const line of lines) {
  let rec;
  try {
    rec = JSON.parse(line);
  } catch {
    skipped++;
    continue;
  }
  if (!rec || typeof rec !== 'object') {
    skipped++;
    continue;
  }
  checked++;
  for (const key of Object.keys(rec)) {
    if (!ALLOWED_TOP.has(key)) {
      unknown.set(key, (unknown.get(key) || 0) + 1);
    }
  }
  if (rec.request && typeof rec.request === 'object') {
    for (const key of Object.keys(rec.request)) {
      if (!ALLOWED_REQUEST.has(key)) {
        const label = `request>${key}`;
        unknown.set(label, (unknown.get(label) || 0) + 1);
      }
    }
  }
}

if (checked === 0) {
  console.error(
    '未解析到任何 JSON 日志记录，请确认样本为 Caddy JSON-lines 格式。'
  );
  process.exit(2);
}

if (unknown.size) {
  console.error(
    `❌ 发现 ${unknown.size} 种白名单外字段（已检查 ${checked} 条记录）：`
  );
  for (const [key, count] of unknown) {
    console.error(`  ${key}: ${count} 次`);
  }
  console.error(
    '请在 deploy/Caddyfile 的 format filter 中补齐 delete 后重启 Caddy 并复验。'
  );
  process.exit(1);
}

console.log(
  `✅ 日志字段审计通过：${checked} 条记录全部在白名单内${skipped ? `（跳过 ${skipped} 条非 JSON 行）` : ''}。`
);
