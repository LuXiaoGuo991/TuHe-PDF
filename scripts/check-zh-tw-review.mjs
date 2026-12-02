import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * zh-TW 结构门控。
 *
 * 2026-12-02：用户决定撤销 zh-TW 逐键人工复核要求，本脚本随之移除人工复核台账
 * （`docs/zh-TW-review-manifest.json` / `docs/zh-TW-review-checklist.md`）的
 * 读取、核对与覆盖率提示，只保留结构契约校验。决策记录见 `docs/logs/2026-12-02.md`。
 *
 * 致命校验（issues，非空则 exit 1）：
 *   1. 插值占位符（`{{...}}`）符合英文运行时参数契约与显式豁免。
 *   2. HTML 标记（`<tag>`）在 zh-TW 与 en 之间保持一致。
 *   3. 快捷键 token（Ctrl / ⌘ / Shift / Enter …）未被翻译破坏。
 *
 * 向后兼容：`--structure-only` 仍然接受（`npm run check:zh-tw-structure` 在用），
 * 与默认模式行为完全一致。
 *
 * OpenCC 仅用于生成候选 diff，绝不自动覆盖文本——本脚本不写入任何
 * locale 文件，只输出审计结果。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES = path.join(ROOT, 'public', 'locales');

function loadJson(lang, resource) {
  return JSON.parse(
    fs.readFileSync(path.join(LOCALES, lang, `${resource}.json`), 'utf8')
  );
}

function flatten(obj, prefix = '') {
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flatten(value, fullKey));
    } else {
      out[fullKey] = value;
    }
  }
  return out;
}

function placeholders(value) {
  return new Set(
    [...value.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1].trim())
  );
}

function htmlTags(value) {
  return new Set(
    [...value.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g)].map((m) =>
      m[1].toLowerCase()
    )
  );
}

const SHORTCUT_SYMBOLS = ['⌘', '⌥', '⇧', '⌫', '⌦', '↑', '↓', '←', '→'];

function shortcutTokens(value) {
  const found = new Set(
    SHORTCUT_SYMBOLS.filter((token) => value.includes(token))
  );
  const canonical = new Map(
    [
      'Ctrl',
      'Cmd',
      'Alt',
      'Option',
      'Shift',
      'Enter',
      'Tab',
      'Esc',
      'Escape',
      'Backspace',
      'Space',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ].map((token) => [token.toLowerCase(), token])
  );
  const addNamedTokens = (text) => {
    for (const token of text.match(/[A-Za-z]+/g) ?? []) {
      const normalized = canonical.get(token.toLowerCase());
      if (normalized) found.add(normalized);
    }
  };

  for (const match of value.matchAll(
    /\b(?:Ctrl|Cmd|Alt|Option|Shift)(?:\s*\+\s*(?:Ctrl|Cmd|Alt|Option|Shift|Enter|Tab|Esc|Escape|Backspace|Space|Home|End|PageUp|PageDown|[A-Z0-9]))+/gi
  )) {
    addNamedTokens(match[0]);
  }
  for (const match of value.matchAll(
    /\b(?:press|hit)\s+(Enter|Tab|Esc|Escape|Backspace|Space|Home|End|PageUp|PageDown)\b/gi
  )) {
    addNamedTokens(match[1]);
  }
  for (const match of value.matchAll(/\b(?:Ctrl|Cmd|Esc|Backspace)\b/gi)) {
    addNamedTokens(match[0]);
  }

  return [...found];
}

// Chinese does not render English plural suffixes, and this one tool name is
// already expressed by the surrounding localized noun phrase.
const APPROVED_PLACEHOLDER_OMISSIONS = new Map([
  ['batesNumbering.dynamic.c29f451ac2', new Set(['value1'])],
  ['addBlankPage.dynamic.3f3a8dab5a', new Set(['value0'])],
  ['addBlankPage.dynamic.7dffb09a71', new Set(['value1'])],
  ['addBlankPage.dynamic.bae7d9dce8', new Set(['value1'])],
  ['emailToPdf.dynamic.e2b1b6aa34', new Set(['value0'])],
]);

// issues：致命，决定退出码。
const issues = [];

const twTools = flatten(loadJson('zh-TW', 'tools'));
const enTools = flatten(loadJson('en', 'tools'));

// 1. 插值占位符一致性（zh-TW 对照英文运行时参数契约）。
for (const key of Object.keys(twTools)) {
  const tw = twTools[key];
  const en = enTools[key];
  if (typeof tw !== 'string') continue;

  const twPh = placeholders(tw);
  const enPh = placeholders(typeof en === 'string' ? en : '');
  const approvedOmissions =
    APPROVED_PLACEHOLDER_OMISSIONS.get(key) ?? new Set();
  const expectedPh = new Set(
    [...enPh].filter((placeholder) => !approvedOmissions.has(placeholder))
  );
  if (
    twPh.size !== expectedPh.size ||
    [...twPh].some((p) => !expectedPh.has(p)) ||
    [...expectedPh].some((p) => !twPh.has(p))
  ) {
    issues.push(`占位符不一致: ${key}`);
  }

  // 2. HTML 标记一致性（对照 en）。
  const twTags = htmlTags(tw);
  const enTags = htmlTags(typeof en === 'string' ? en : '');
  if (twTags.size !== enTags.size || [...enTags].some((t) => !twTags.has(t))) {
    issues.push(`HTML 标记不一致: ${key}`);
  }

  // 3. 快捷键 token 一致性（对照 en；快捷键不应被翻译）。
  const enShortcuts = shortcutTokens(typeof en === 'string' ? en : '');
  for (const token of enShortcuts) {
    if (!tw.includes(token)) {
      issues.push(`快捷键 token 缺失: ${key} (${token})`);
    }
  }
}

if (issues.length) {
  console.error(`\n${issues.length} 个结构问题：`);
  for (const issue of issues.slice(0, 100)) console.error(`- ${issue}`);
  if (issues.length > 100)
    console.error(`  … 以及另外 ${issues.length - 100} 个`);
  process.exit(1);
}

console.log(
  `zh-TW 结构门控通过：${Object.keys(twTools).length} 键，占位符 / HTML 标记 / 快捷键 token 全部一致。`
);
