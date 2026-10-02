import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const ocrAssets = JSON.parse(
  await readFile(path.join(repoRoot, 'src/js/config/ocr-assets.json'), 'utf8')
);
const coreFiles = {
  'tesseract-core-lstm.js':
    '6510efc4e8b45c5465df30679b9911ffe0071cd2ee982fa064e6f5136ef2de85',
  'tesseract-core-lstm.wasm':
    '66b17df6e20c5329a17ffa9c202a47eaa3e32500b253d4c7f38e7f2bc01457c3',
  'tesseract-core-lstm.wasm.js':
    'eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680',
  'tesseract-core-relaxedsimd-lstm.js':
    'a37ac78b707e8d5d3d2e532cc3c4e69b04d127ea44a608f1e7de17640402aa5c',
  'tesseract-core-relaxedsimd-lstm.wasm':
    '7985c92d4c64e7267d24cadffe1b2a1da6bf8aa55fdcaf953fe94fe122a24545',
  'tesseract-core-relaxedsimd-lstm.wasm.js':
    '861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3',
  'tesseract-core-relaxedsimd.js':
    '716be037611f21b568347421f582f1e1a6456b6d5c3a7c2406c8a2a6c0136427',
  'tesseract-core-relaxedsimd.wasm':
    '45f8c9b516df326b6ae6b493ed3a6289df5cbd10490e7b6ff8bf5b12ea42d1da',
  'tesseract-core-relaxedsimd.wasm.js':
    '843074aa5bad1cc6421b74a86201768ced9f244795e4d81435435a61a40ce535',
  'tesseract-core-simd-lstm.js':
    'e48e2f02ddae3716c8dd24bf41cd290d4efa96892d689cdc4013c2545d63f469',
  'tesseract-core-simd-lstm.wasm':
    '34e8d50cac216427d86bf397d610fdd9f49492539bbcdfbfccc4eda20c810bea',
  'tesseract-core-simd-lstm.wasm.js':
    'c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38',
  'tesseract-core-simd.js':
    'da428fd7989ba749855ea16718a83b23e7ce04016fe31866ad2735813efc7133',
  'tesseract-core-simd.wasm':
    '7d237a13edfeb0fa2f104744fccde0a00e0c076c3e23b7a8fc7af75ec9af2c3e',
  'tesseract-core-simd.wasm.js':
    '6b61ef4e911b5cf57e656bbfe983d6e2b3711a02dd164154ddda064566e8e09d',
  'tesseract-core.js':
    'a824c1b99a19e122d87e4467fe16aabb56c495d6cc9a08bc58cb8a7342636b43',
  'tesseract-core.wasm':
    'c7f5ace62ac0ad065e71e9c6725f1d7cdf82e7eda8fba532cbb9563964da7098',
  'tesseract-core.wasm.js':
    '0bc6ce3e5fbbd0cd89706cf2fd70960e3372f4f01ee24265b26990808aaeb286',
};

const packages = [
  {
    name: '@bentopdf/pymupdf-wasm@0.11.16',
    sourceRoot: 'node_modules/@bentopdf/pymupdf-wasm',
    targetRoot: 'public/wasm/pymupdf',
    copies: [
      ['assets', 'assets'],
      ['dist', 'dist'],
    ],
    files: {
      'assets/fonttools-4.56.0-py3-none-any.whl':
        'f0eb93d0f88a627151ac8bdabacce5941f616bf68119d06fd41a61c15541f852',
      'assets/lxml-5.4.0-cp313-cp313-pyodide_2025_0_wasm32.whl':
        'e5dead1eae2e4452bcddf6eaa73604fdd1ca0e35eb65e88fc4ec188e2219b8be',
      'assets/numpy-2.2.5-cp313-cp313-pyodide_2025_0_wasm32.whl':
        '125230b4c3ecd08803e5c43f1162e017c0718d9f253146225a705a952b9c16c2',
      'assets/opencv_python-4.11.0.86-cp313-cp313-pyodide_2025_0_wasm32.whl':
        '98d34430cef4a3171601811dd044d700c350373dde16f0a2dcd6d19cd4c859cf',
      'assets/pdf2docx-0.5.8-py3-none-any.whl':
        '8c5f439ba8147d59c20d33dadb275ff75a7f19b3b6179a9afda29ae2962514dc',
      'assets/pymupdf-1.26.3-cp313-none-pyodide_2025_0_wasm32.whl':
        'd1b117dff663c247f1fad2b51e5d4c8b4b5fa6fda5a105e8adcc0b43b5e86f40',
      'assets/pymupdf4llm-0.0.27-py3-none-any.whl':
        '2eaaf9419c35520efda38f3806a276f2ec6cd29564fbb60a5c9c53a49fedb13c',
      'assets/pyodide-lock.json':
        '0f0e5c5c691d6d4f6e0823335428393422320ae9b753fbddc6ba983ca9fc2ff4',
      'assets/pyodide.asm.js':
        'edf2e10c3ad0f2272e6f48456ed6a95c3a161b78cc0047d4d8520b17eda572f2',
      'assets/pyodide.asm.wasm':
        'a26051adcd0c5f3605cf7eefb285da10c0d7fd87bc2d26006e64f892015df657',
      'assets/pyodide.js':
        'f72278606dfe5864071877325bef8fa0fff30ccd1a130fdb0417a2d2ade65ce7',
      'assets/python_docx-1.2.0-py3-none-any.whl':
        '3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7',
      'assets/python_stdlib.zip':
        'fc3e769b2be058249fddc8eb2a2ea2b54589852aa0f68eae2ff8247814d5276f',
      'assets/typing_extensions-4.12.2-py3-none-any.whl':
        '844a2928e7e7f0520597139c09c5b2f3c860792f51207feffde76da544b5cb2d',
      'dist/index.js':
        '8dccc58daed71e6898edf99200334e1db665a39265c93ff7cc1ca46101b4eab7',
    },
  },
  {
    name: '@bentopdf/gs-wasm@0.1.1',
    sourceRoot: 'node_modules/@bentopdf/gs-wasm',
    targetRoot: 'public/wasm/ghostscript',
    copies: [['assets', '.']],
    files: {
      'gs.js':
        '5e7e3b3dfc7afc5e60de8dd6dab66145c75afb74f7d671f711f390b3bb69c6d0',
      'gs.wasm':
        'c3373cd4a123f05b68513b57969db485d7f60f4b90145299de8c3182ea28f9b9',
    },
  },
  {
    name: 'coherentpdf@2.5.5',
    sourceRoot: 'node_modules/coherentpdf',
    targetRoot: 'public/wasm/cpdf',
    copies: [['dist/coherentpdf.browser.min.js', 'coherentpdf.browser.min.js']],
    files: {
      'coherentpdf.browser.min.js':
        '20c488fe4c58cf0c680434192fe8f6eda2f59ffc3ee4d6f2c5de961c066c54d1',
    },
  },
  {
    name: 'tesseract.js@7.0.0',
    sourceRoot: 'node_modules/tesseract.js',
    targetRoot: 'public/wasm/tesseract',
    copies: [['dist/worker.min.js', 'worker.min.js']],
    files: {
      'worker.min.js':
        '576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d',
    },
  },
  {
    name: 'tesseract.js-core@7.0.0',
    sourceRoot: 'node_modules/tesseract.js-core',
    targetRoot: 'public/wasm/tesseract/core',
    copies: Object.keys(coreFiles).map((file) => [file, file]),
    files: coreFiles,
  },
  {
    name: `@tesseract.js-data/*@${ocrAssets.languagePackageVersion}`,
    sourceRoot: 'node_modules/@tesseract.js-data',
    targetRoot: 'public/wasm/tesseract/lang',
    copies: Object.keys(ocrAssets.languages).map((lang) => [
      `${lang}/${ocrAssets.dataDirectory}/${lang}.traineddata.gz`,
      `${lang}.traineddata.gz`,
    ]),
    files: Object.fromEntries(
      Object.entries(ocrAssets.languages).map(([lang, hash]) => [
        `${lang}.traineddata.gz`,
        hash,
      ])
    ),
  },
  {
    name: '@matbee/libreoffice-converter@2.6.0',
    sourceRoot: 'node_modules/@matbee/libreoffice-converter',
    targetRoot: 'public/libreoffice-wasm',
    copies: [
      ['wasm/soffice.js', 'soffice.js'],
      ['wasm/soffice.worker.js', 'soffice.worker.js'],
      ['wasm/soffice.wasm', 'soffice.wasm'],
      ['wasm/soffice.data', 'soffice.data'],
      ['dist/browser.worker.global.js', 'browser.worker.global.js'],
    ],
    files: {
      'soffice.js':
        'b67acadcb30171e6ec018754fcbe5b527443a3ef1c84f352e29aecff6d210e43',
      'soffice.worker.js':
        '458bc142e7f837baf44a2d186a0b65b0a11ece760e5dab79ebca2789c9feeef5',
      'soffice.wasm':
        'ea3d8f3b69bd1e586a8ea973e0dfa61c758612fcc529dc94ac2e30519f8b4f7b',
      'soffice.data':
        '8f4e98aa67e108e161cecc7906d7ac0dd3941ef9347f999c3b9dbc049f165020',
      'browser.worker.global.js':
        'ae38107967ee690140f0e64d228e0947bb46a4e1d0385484b172f0844ad051c9',
    },
    gzip: ['soffice.wasm', 'soffice.data'],
  },
];

const absolute = (relativePath) => path.join(repoRoot, relativePath);

const assertExists = async (filePath, label) => {
  try {
    await stat(filePath);
  } catch {
    throw new Error(
      `${label} 不存在：${path.relative(repoRoot, filePath)}。请先运行 npm install。`
    );
  }
};

const sha256 = async (filePath) => {
  const { createReadStream } = await import('node:fs');
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    createReadStream(filePath)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', resolve)
      .on('error', reject);
  });
  return hash.digest('hex');
};

for (const pkg of packages) {
  const sourceRoot = absolute(pkg.sourceRoot);
  const targetRoot = absolute(pkg.targetRoot);
  await assertExists(sourceRoot, pkg.name);
  await rm(targetRoot, { recursive: true, force: true });
  await mkdir(targetRoot, { recursive: true });

  for (const [source, target] of pkg.copies) {
    const sourcePath = path.join(sourceRoot, source);
    const targetPath = path.join(targetRoot, target);
    await assertExists(sourcePath, pkg.name);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await cp(sourcePath, targetPath, { recursive: true });
  }

  for (const [relativePath, expectedHash] of Object.entries(pkg.files)) {
    const targetPath = path.join(targetRoot, relativePath);
    await assertExists(targetPath, pkg.name);
    const actualHash = await sha256(targetPath);
    if (actualHash !== expectedHash) {
      throw new Error(
        `${pkg.name} 校验失败：${path.relative(repoRoot, targetPath)}\n期望 ${expectedHash}\n实际 ${actualHash}`
      );
    }
  }

  // Verify the pinned upstream bytes before creating compressed browser assets.
  for (const relativePath of pkg.gzip || []) {
    const filePath = path.join(targetRoot, relativePath);
    await pipeline(
      createReadStream(filePath),
      createGzip({ level: 9 }),
      createWriteStream(`${filePath}.gz`)
    );
    await rm(filePath);
  }

  console.log(
    `✓ ${pkg.name} → ${pkg.targetRoot}（${Object.keys(pkg.files).length} 个文件已校验）`
  );
}

console.log('WASM 本地资源准备完成。');
