import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const fixtures: string[] = [];

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

it.each(['/', '/pdf/'])(
  'generates and audits canonical, alternate and sitemap URLs under %s',
  (baseUrl) => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'tuhe-seo-build-'));
    fixtures.push(fixture);
    fs.mkdirSync(path.join(fixture, 'scripts'));
    for (const script of [
      'site-config.mjs',
      'generate-i18n-pages.mjs',
      'generate-sitemap.mjs',
      'seo-audit.mjs',
    ]) {
      fs.copyFileSync(
        path.join(ROOT, 'scripts', script),
        path.join(fixture, 'scripts', script)
      );
    }
    fs.mkdirSync(path.join(fixture, 'src/js/i18n'), { recursive: true });
    fs.copyFileSync(
      path.join(ROOT, 'src/js/i18n/fallback-languages.js'),
      path.join(fixture, 'src/js/i18n/fallback-languages.js')
    );
    fs.writeFileSync(path.join(fixture, 'package.json'), '{"type":"module"}');
    fs.symlinkSync(
      path.join(ROOT, 'node_modules'),
      path.join(fixture, 'node_modules'),
      'junction'
    );
    for (const language of ['en', 'zh']) {
      const localeDir = path.join(fixture, 'public/locales', language);
      fs.mkdirSync(localeDir, { recursive: true });
      fs.writeFileSync(path.join(localeDir, 'common.json'), '{}');
      fs.writeFileSync(
        path.join(localeDir, 'tools.json'),
        JSON.stringify({
          mergePdf: { name: language === 'en' ? 'Merge PDF' : '合并 PDF' },
        })
      );
    }
    const dist = path.join(fixture, 'dist');
    fs.mkdirSync(path.join(dist, 'docs/guides'), { recursive: true });
    const html =
      '<!doctype html><html><head><title>Merge PDF</title></head><body><h1 data-i18n="tools:mergePdf.name">Merge PDF</h1></body></html>';
    fs.writeFileSync(path.join(dist, 'index.html'), html);
    fs.writeFileSync(path.join(dist, 'merge-pdf.html'), html);
    fs.writeFileSync(path.join(dist, 'docs/index.html'), '<title>Docs</title>');
    fs.writeFileSync(
      path.join(dist, 'docs/guides/merge.html'),
      '<title>Merge guide</title>'
    );

    const env = {
      ...process.env,
      BASE_URL: baseUrl,
      SITE_URL: 'https://example.test/',
    };
    for (const script of ['generate-i18n-pages.mjs', 'generate-sitemap.mjs']) {
      execFileSync(process.execPath, [path.join(fixture, 'scripts', script)], {
        env,
      });
    }
    const audited = execFileSync(
      process.execPath,
      [path.join(fixture, 'scripts/seo-audit.mjs')],
      { env, encoding: 'utf8' }
    );
    expect(audited).toContain('6 HTML files passed, sitemap clean.');

    const base = `https://example.test${baseUrl === '/' ? '' : '/pdf'}`;
    const document = new DOMParser().parseFromString(
      fs.readFileSync(path.join(dist, 'zh/merge-pdf.html'), 'utf8'),
      'text/html'
    );
    expect(
      document.querySelector('link[rel="canonical"]')?.getAttribute('href')
    ).toBe(`${base}/merge-pdf`);
    // zh 收敛到根路径（2026-12-04 决策）：hreflang zh 指根，en 指 /en/。
    expect(
      document.querySelector('link[hreflang="zh"]')?.getAttribute('href')
    ).toBe(`${base}/merge-pdf`);
    expect(
      document.querySelector('link[hreflang="en"]')?.getAttribute('href')
    ).toBe(`${base}/en/merge-pdf`);
    expect(
      document.querySelector('link[hreflang="x-default"]')?.getAttribute('href')
    ).toBe(`${base}/merge-pdf`);
    // en 版本 canonical 指向自身语言版本。
    const enDocument = new DOMParser().parseFromString(
      fs.readFileSync(path.join(dist, 'en/merge-pdf.html'), 'utf8'),
      'text/html'
    );
    expect(
      enDocument.querySelector('link[rel="canonical"]')?.getAttribute('href')
    ).toBe(`${base}/en/merge-pdf`);
    // 根路径版本承载中文，canonical 指根。
    const rootDocument = new DOMParser().parseFromString(
      fs.readFileSync(path.join(dist, 'merge-pdf.html'), 'utf8'),
      'text/html'
    );
    expect(rootDocument.documentElement.getAttribute('lang')).toBe('zh');
    expect(
      rootDocument.querySelector('link[rel="canonical"]')?.getAttribute('href')
    ).toBe(`${base}/merge-pdf`);
    const organization = JSON.parse(
      document.querySelector('script[data-tuhe-pdf-organization]')!.textContent!
    );
    expect(organization.url).toBe(base);
    expect(organization.logo).toBe(`${base}/images/favicon.svg`);
    const sitemap = new DOMParser().parseFromString(
      fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8'),
      'application/xml'
    );
    expect(
      Array.from(sitemap.querySelectorAll('loc')).map(
        (node) => node.textContent
      )
    ).toEqual([
      base,
      `${base}/merge-pdf`,
      `${base}/docs/guides/merge`,
      `${base}/docs/`,
    ]);
    expect(sitemap.querySelector('[hreflang="zh"]')?.getAttribute('href')).toBe(
      base
    );
    expect(sitemap.querySelector('[hreflang="en"]')?.getAttribute('href')).toBe(
      `${base}/en`
    );
  },
  20000
);
