import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT, 'dist');
const LOCALES_DIR = path.join(ROOT, 'public/locales');
const ZH_DIR = path.join(DIST_DIR, 'zh');

function flatten(obj, prefix = '') {
  return Object.entries(obj || {}).reduce((result, [key, value]) => {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flatten(value, nextKey));
    } else {
      result[nextKey] = value;
    }
    return result;
  }, {});
}

const resources = {};
for (const lang of ['zh', 'en']) {
  resources[lang] = {
    common: flatten(
      JSON.parse(
        fs.readFileSync(path.join(LOCALES_DIR, lang, 'common.json'), 'utf8')
      )
    ),
    tools: flatten(
      JSON.parse(
        fs.readFileSync(path.join(LOCALES_DIR, lang, 'tools.json'), 'utf8')
      )
    ),
  };
}

function resolve(key) {
  const toolsKey = key.startsWith('tools:');
  const resource = toolsKey ? 'tools' : 'common';
  const resourceKey = toolsKey ? key.slice('tools:'.length) : key;
  // zh/en 键完全对齐（2026-12-04 语言收敛后无缺项），候选链固定为 zh→en。
  const candidates = ['zh', 'en'];
  for (const lang of [...new Set(candidates)]) {
    const value = resources[lang][resource][resourceKey];
    if (typeof value === 'string') return value;
  }
  return null;
}

if (!fs.existsSync(ZH_DIR)) {
  console.error('Static i18n check failed: dist/zh does not exist.');
  process.exit(1);
}

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(entryPath);
    else if (entry.name.endsWith('.html')) files.push(entryPath);
  }
}
walk(ZH_DIR);
// 根路径版本同样承载中文（2026-12-04 决策），纳入同一静态文案门控。
for (const entry of fs.readdirSync(DIST_DIR, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.html')) {
    files.push(path.join(DIST_DIR, entry.name));
  }
}

const failures = [];
for (const file of files) {
  const dom = new JSDOM(fs.readFileSync(file, 'utf8'));
  const document = dom.window.document;
  document.querySelectorAll('[data-i18n-html]').forEach((element) => {
    const key = element.getAttribute('data-i18n-html');
    const expected = key ? resolve(key) : null;
    const expectedText = expected
      ? new dom.window.DOMParser().parseFromString(expected, 'text/html').body
          .textContent
      : null;
    if (expectedText === null || element.textContent !== expectedText) {
      failures.push(`${path.relative(ROOT, file)}: ${key || '(missing key)'}`);
    }
  });
  document
    .querySelectorAll('[data-i18n]:not([data-i18n-html])')
    .forEach((element) => {
      const key = element.getAttribute('data-i18n');
      const expected = key ? resolve(key) : null;
      const directText = element.children.length
        ? Array.from(element.childNodes).find(
            (node) => node.nodeType === 3 && node.textContent?.trim()
          )?.textContent
        : element.textContent;
      if (expected === null || directText !== expected) {
        failures.push(
          `${path.relative(ROOT, file)}: ${key || '(missing key)'}`
        );
      }
    });
  document
    .querySelectorAll('[data-i18n-placeholder], [data-i18n-title]')
    .forEach((element) => {
      const attribute = element.hasAttribute('data-i18n-placeholder')
        ? 'placeholder'
        : 'title';
      const key = element.getAttribute(`data-i18n-${attribute}`);
      const expected = key ? resolve(key) : null;
      if (expected === null || element.getAttribute(attribute) !== expected) {
        failures.push(
          `${path.relative(ROOT, file)}: ${key || `(missing ${attribute} key)`}`
        );
      }
    });
  if (file.endsWith(`${path.sep}index.html`)) {
    const docs = document.querySelector('[data-i18n="nav.docs"]');
    if (!docs || docs.textContent !== '文档')
      failures.push(`${path.relative(ROOT, file)}: nav.docs`);
  }
  const advanced = document.querySelector(
    '[data-i18n="footer.advancedSettings"]'
  );
  if (advanced && advanced.textContent !== '高级设置') {
    failures.push(`${path.relative(ROOT, file)}: footer.advancedSettings`);
  }
  dom.window.close();
}

if (failures.length) {
  console.error(
    `Static i18n check failed (${failures.length}):\n- ${failures.join('\n- ')}`
  );
  process.exit(1);
}

console.log(`Static zh i18n check passed (${files.length} HTML pages).`);
