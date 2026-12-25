import { defineConfig } from 'vitest/config';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Connect, Plugin } from 'vite';
import { loadEnv } from 'vite';
// import basicSsl from '@vitejs/plugin-basic-ssl';
import tailwindcss from '@tailwindcss/vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import handlebars from 'vite-plugin-handlebars';
import { resolve } from 'path';
import fs from 'fs';

// 2026-12-04 决策：界面语言仅保留简体中文与英文（根路径承载中文）。
const SUPPORTED_LANGUAGES = ['zh', 'en'] as const;
const LANG_REGEX = new RegExp(
  `^/(${SUPPORTED_LANGUAGES.join('|')})(?:/(.*))?$`
);

const ROOT_PAGES = [
  'index',
  'privacy',
  'terms',
  '404',
  'about',
  'contact',
  'licensing',
];

function loadPages(): Set<string> {
  const pagesDir = resolve(__dirname, 'src/pages');
  const pages = new Set<string>();

  if (fs.existsSync(pagesDir)) {
    for (const file of fs.readdirSync(pagesDir)) {
      if (file.endsWith('.html')) {
        pages.add(file.replace('.html', ''));
      }
    }
  }

  ROOT_PAGES.forEach((p) => pages.add(p));

  return pages;
}

const PAGES = loadPages();
const ROLLUP_INPUT = Object.fromEntries(
  [...PAGES].map((page) => {
    const pagePath = ROOT_PAGES.includes(page)
      ? `${page}.html`
      : `src/pages/${page}.html`;
    return [page === 'index' ? 'main' : page, resolve(__dirname, pagePath)];
  })
);

function getBasePath(): string {
  return (process.env.BASE_URL || '/').replace(/\/$/, '');
}

function createLanguageMiddleware(isDev: boolean): Connect.NextHandleFunction {
  return (
    req: IncomingMessage,
    res: ServerResponse,
    next: Connect.NextFunction
  ): void => {
    if (!req.url) return next();

    const basePath = getBasePath();
    const [fullPathname, queryString] = req.url.split('?');

    let pathname = fullPathname;
    if (basePath && basePath !== '/' && pathname.startsWith(basePath)) {
      pathname = pathname.slice(basePath.length) || '/';
    }

    if (!pathname.startsWith('/')) {
      pathname = '/' + pathname;
    }

    const match = pathname.match(LANG_REGEX);

    if (match) {
      const lang = match[1];
      const rest = match[2] ?? '';

      if (rest === '' && !pathname.endsWith('/')) {
        const redirectUrl = basePath ? `${basePath}/${lang}/` : `/${lang}/`;
        res.statusCode = 302;
        res.setHeader(
          'Location',
          redirectUrl + (queryString ? `?${queryString}` : '')
        );
        res.end();
        return;
      }

      if (rest === '' || rest === '/') {
        if (isDev) {
          req.url = '/index.html' + (queryString ? `?${queryString}` : '');
        } else {
          const langIndexPath = resolve(__dirname, 'dist', lang, 'index.html');
          if (fs.existsSync(langIndexPath)) {
            req.url =
              `/${lang}/index.html` + (queryString ? `?${queryString}` : '');
          } else {
            req.url = '/index.html' + (queryString ? `?${queryString}` : '');
          }
        }
        return next();
      }

      const cleanPath = rest.replace(/\/$/, '').replace(/\.html$/, '');
      const pageName = cleanPath.split('/')[0];

      if (pageName && PAGES.has(pageName)) {
        if (isDev) {
          const srcPath = resolve(__dirname, 'src/pages', `${pageName}.html`);
          if (fs.existsSync(srcPath)) {
            req.url =
              `/src/pages/${pageName}.html` +
              (queryString ? `?${queryString}` : '');
          } else {
            req.url =
              `/${pageName}.html` + (queryString ? `?${queryString}` : '');
          }
        } else {
          const langPagePath = resolve(
            __dirname,
            'dist',
            lang,
            `${pageName}.html`
          );
          if (fs.existsSync(langPagePath)) {
            req.url =
              `/${lang}/${pageName}.html` +
              (queryString ? `?${queryString}` : '');
          } else {
            req.url =
              `/${pageName}.html` + (queryString ? `?${queryString}` : '');
          }
        }
      } else if (!cleanPath.includes('.')) {
        if (isDev) {
          req.url =
            `/${cleanPath}.html` + (queryString ? `?${queryString}` : '');
        } else {
          const langPagePath = resolve(
            __dirname,
            'dist',
            lang,
            `${cleanPath}.html`
          );
          if (fs.existsSync(langPagePath)) {
            req.url =
              `/${lang}/${cleanPath}.html` +
              (queryString ? `?${queryString}` : '');
          } else {
            req.url =
              `/${cleanPath}.html` + (queryString ? `?${queryString}` : '');
          }
        }
      }

      return next();
    }

    if (isDev && pathname.endsWith('.html') && !pathname.startsWith('/src/')) {
      const pageName = pathname.slice(1).replace('.html', '');
      if (PAGES.has(pageName)) {
        const srcPath = resolve(__dirname, 'src/pages', `${pageName}.html`);
        if (fs.existsSync(srcPath)) {
          req.url =
            `/src/pages/${pageName}.html` +
            (queryString ? `?${queryString}` : '');
          return next();
        }
      }
    }

    next();
  };
}

function languageRouterPlugin(): Plugin {
  return {
    name: 'language-router',
    configureServer(server) {
      server.middlewares.use(createLanguageMiddleware(true));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createLanguageMiddleware(false));
    },
  };
}

function flattenPagesPlugin(): Plugin {
  return {
    name: 'flatten-pages',
    enforce: 'post',
    writeBundle(options, bundle) {
      const outDir = options.dir;
      if (!outDir) return;

      const moves: Array<{ from: string; to: string }> = [];

      for (const fileName of Object.keys(bundle)) {
        if (fileName.startsWith('src/pages/') && fileName.endsWith('.html')) {
          moves.push({
            from: fileName,
            to: fileName.replace('src/pages/', ''),
          });
        }
      }

      for (const { from, to } of moves) {
        const oldPath = resolve(outDir, from);
        const newPath = resolve(outDir, to);
        if (!fs.existsSync(oldPath)) continue;
        fs.mkdirSync(resolve(newPath, '..'), { recursive: true });
        if (fs.existsSync(newPath)) fs.rmSync(newPath, { force: true });
        fs.renameSync(oldPath, newPath);
      }

      const pagesDir = resolve(outDir, 'src/pages');
      if (fs.existsSync(pagesDir) && fs.readdirSync(pagesDir).length === 0) {
        fs.rmdirSync(pagesDir);
      }
      const srcDir = resolve(outDir, 'src');
      if (fs.existsSync(srcDir) && fs.readdirSync(srcDir).length === 0) {
        fs.rmdirSync(srcDir);
      }
    },
  };
}

function rewriteHtmlPathsPlugin(): Plugin {
  const baseUrl = process.env.BASE_URL || '/';
  const normalizedBase = baseUrl.replace(/\/?$/, '/');

  const escapedBase = normalizedBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return {
    name: 'rewrite-html-paths',
    enforce: 'post',
    writeBundle(options, bundle) {
      if (normalizedBase === '/') return;
      const outDir = options.dir;
      if (!outDir) return;

      const hrefRegex = new RegExp(
        `href="\\/(?!${escapedBase.slice(1)}|test\\/|http|\\/\\/)`,
        'g'
      );
      const srcRegex = new RegExp(
        `src="\\/(?!${escapedBase.slice(1)}|test\\/|http|\\/\\/)`,
        'g'
      );
      const contentRegex = new RegExp(
        `content="\\/(?!${escapedBase.slice(1)}|test\\/|http|\\/\\/)`,
        'g'
      );

      for (const fileName of Object.keys(bundle)) {
        if (!fileName.endsWith('.html')) continue;
        const diskPath = resolve(outDir, fileName);
        if (!fs.existsSync(diskPath)) continue;
        const source = fs.readFileSync(diskPath, 'utf8');
        const updated = source
          .replace(hrefRegex, `href="${normalizedBase}`)
          .replace(srcRegex, `src="${normalizedBase}`)
          .replace(contentRegex, `content="${normalizedBase}`);
        if (updated !== source) {
          fs.writeFileSync(diskPath, updated);
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  // 加载 .env 文件中的品牌/构建变量（真实环境变量优先）
  const fileEnv = loadEnv(mode, __dirname, '');
  const envOf = (key: string): string => process.env[key] ?? fileEnv[key] ?? '';

  // 精简模式唯一开关：模板 context（页脚/导航 partial）与编译期 define 读同一个值，
  // 默认关闭。生产环境需要完整页脚（备案信息）与完整工具页内容。
  const simpleMode = envOf('SIMPLE_MODE') === 'true';

  console.log('[Vite] Using same-origin local assets only');

  const staticCopyTargets = [
    {
      src: 'node_modules/embedpdf-snippet/dist/pdfium.wasm',
      dest: 'embedpdf',
    },
  ];

  return {
    base: (process.env.BASE_URL || '/').replace(/\/?$/, '/'),
    plugins: [
      // basicSsl(),
      handlebars({
        partialDirectory: resolve(__dirname, 'src/partials'),
        context: {
          baseUrl: (process.env.BASE_URL || '/').replace(/\/?$/, '/'),
          simpleMode,
          brandName: envOf('VITE_BRAND_NAME'),
          brandLogo: envOf('VITE_BRAND_LOGO'),
          footerText: envOf('VITE_FOOTER_TEXT'),
          appVersion: process.env.npm_package_version || 'Unknown',
        },
      }),
      languageRouterPlugin(),
      flattenPagesPlugin(),
      rewriteHtmlPathsPlugin(),
      tailwindcss(),
      nodePolyfills({
        include: ['buffer', 'stream', 'util', 'zlib', 'process'],
        globals: {
          Buffer: true,
          global: false,
          process: true,
        },
      }),
      viteStaticCopy({
        targets: staticCopyTargets,
      }),
    ],
    define: {
      __SIMPLE_MODE__: JSON.stringify(simpleMode),
      __DISABLED_TOOLS__: JSON.stringify(
        (process.env.DISABLE_TOOLS || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      ),
    },
    resolve: {
      alias: {
        '@/types': resolve(__dirname, 'src/js/types/index.ts'),
        '@': resolve(__dirname, 'src'),
        stream: 'stream-browserify',
        zlib: 'browserify-zlib',
      },
    },
    optimizeDeps: {
      include: ['pdfkit', 'blob-stream'],
      exclude: ['coherentpdf', 'wasm-vips'],
    },
    server: {
      host: process.env.VITE_DEV_HOST || 'localhost',
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
    preview: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
    build: {
      rollupOptions: {
        input: ROLLUP_INPUT,
        output: {
          assetFileNames: (assetInfo) => {
            const name = assetInfo.names?.[0] ?? '';
            if (name.endsWith('.mjs')) {
              return 'assets/[name]-[hash].js';
            }
            return 'assets/[name]-[hash][extname]';
          },
        },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/tests/setup.ts',
      coverage: {
        provider: 'v8' as const,
        reporter: ['text', 'json', 'html'],
        exclude: [
          'node_modules/',
          'src/tests/',
          '*.config.ts',
          '**/*.d.ts',
          'dist/',
        ],
      },
    },
  };
});
