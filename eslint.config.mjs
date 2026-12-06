import globals from 'globals';
import pluginJs from '@eslint/js';
import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';
import security from 'eslint-plugin-security';
import noUnsanitized from 'eslint-plugin-no-unsanitized';

export default [
  { files: ['**/*.{js,mjs,cjs,ts}'] },
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'node_modules/**',
      '**/.vitepress/cache/**',
      'public/**/*.min.js',
      'vendor/**',
      'tuhe-pdf-pymupdf-wasm/**',
      'libreoffice-wasm-package/**',
      'tuhe-pdf-airgap-bundle/**',
      'public/pdfjs-viewer/**',
      'public/pdfjs-annotation-viewer/**',
      'public/coherentpdf.browser.min.js',
      'public/libreoffice-wasm/**',
      'public/workers/**',
      // setup:wasm 生成的第三方 WASM/JS 产物（.gitignore 排除，仅保留 OCR 字体），
      // 压缩代码固有 no-useless-assignment 等 error，不属于源码 lint 范围。
      'public/wasm/**',
    ],
  },
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        // vite.config.ts define 注入的编译期常量（见 src/types/globals.d.ts），
        // 否则引用它们的 .ts 文件会被 no-undef 误报。
        __SIMPLE_MODE__: 'readonly',
        __DISABLED_TOOLS__: 'readonly',
      },
    },
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  eslintConfigPrettier,
  security.configs.recommended,
  noUnsanitized.configs.recommended,
  {
    rules: {
      'no-unsanitized/method': 'warn',
      'no-unsanitized/property': 'warn',
      'security/detect-eval-with-expression': 'error',
      'security/detect-new-buffer': 'error',
      'security/detect-unsafe-regex': 'warn',
      'security/detect-pseudoRandomBytes': 'error',
      'security/detect-bidi-characters': 'error',
      'security/detect-disable-mustache-escape': 'error',
      'security/detect-possible-timing-attacks': 'off',
      'security/detect-object-injection': 'off',
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
      'security/detect-non-literal-require': 'off',
      'security/detect-child-process': 'off',
      'security/detect-no-csrf-before-method-override': 'off',
      'security/detect-buffer-noassert': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-unused-expressions': 'warn',
      'no-redeclare': 'warn',
      'no-constant-condition': 'warn',
      'no-ex-assign': 'warn',
      'no-empty': 'warn',
      'no-case-declarations': 'warn',
      '@typescript-eslint/no-this-alias': 'warn',
      'no-func-assign': 'warn',
      'no-fallthrough': 'warn',
      'no-cond-assign': 'warn',
      'no-irregular-whitespace': 'warn',
      'no-prototype-builtins': 'warn',
      'no-undef': 'warn',
      'no-useless-escape': 'warn',
      'no-unsafe-finally': 'warn',
      'no-self-assign': 'warn',
      'no-control-regex': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      'getter-return': 'warn',
      'no-constant-binary-expression': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      'no-unused-private-class-members': 'warn',
      'no-unreachable': 'warn',
      'no-setter-return': 'warn',
      'no-useless-catch': 'warn',
      'valid-typeof': 'warn',
      'no-sparse-arrays': 'warn',
      'no-misleading-character-class': 'warn',
    },
  },
  {
    // 环境声明文件（declare global / declare const …）本就不定义标识符，
    // no-undef 在这类文件上属规则错配。曾经 367 条 no-undef 告警全部来自
    // src/types/coherentpdf.global.d.ts，淹没了其余真实告警。
    // 必须放在上面的通用规则之后，后匹配的 config 才会覆盖 no-undef: 'warn'。
    files: ['**/*.d.ts'],
    rules: {
      'no-undef': 'off',
    },
  },
];
