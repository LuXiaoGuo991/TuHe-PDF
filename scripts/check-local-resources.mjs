import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv.includes('--dist') ? 'dist' : 'public';
const baseDir = path.join(ROOT, target);
const ocrAssets = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/js/config/ocr-assets.json'), 'utf8')
);

const REQUIRED_ASSETS = [
  'wasm/pymupdf/dist/index.js',
  'wasm/pymupdf/assets/pyodide.js',
  'wasm/ghostscript/gs.js',
  'wasm/ghostscript/gs.wasm',
  'wasm/cpdf/coherentpdf.browser.min.js',
  'wasm/tesseract/worker.min.js',
  ...[
    '',
    '-lstm',
    '-simd',
    '-simd-lstm',
    '-relaxedsimd',
    '-relaxedsimd-lstm',
  ].flatMap((variant) =>
    ['.wasm.js', '.wasm'].map(
      (extension) => `wasm/tesseract/core/tesseract-core${variant}${extension}`
    )
  ),
  ...Object.keys(ocrAssets.languages).map(
    (lang) => `wasm/tesseract/lang/${lang}.traineddata.gz`
  ),
  'wasm/ocr/fonts/NotoSansCJKsc-Regular.otf',
  'wasm/ocr/fonts/NotoSans-Regular.ttf',
  'libreoffice-wasm/soffice.js',
  'libreoffice-wasm/soffice.worker.js',
  'libreoffice-wasm/browser.worker.global.js',
  'libreoffice-wasm/soffice.wasm.gz',
  'libreoffice-wasm/soffice.data.gz',
];

const missing = [];
const empty = [];
for (const relativePath of REQUIRED_ASSETS) {
  const filePath = path.join(baseDir, relativePath);
  if (!fs.existsSync(filePath)) {
    missing.push(relativePath);
    continue;
  }
  if (fs.statSync(filePath).size === 0) empty.push(relativePath);
}

if (target === 'public') {
  const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  const expectedServiceWorkerMarkers = [
    "pathname.includes('/wasm/')",
    'cacheFirstStrategyWithDedup',
  ];
  for (const marker of expectedServiceWorkerMarkers) {
    if (!sw.includes(marker))
      missing.push(`public/sw.js local cache: ${marker}`);
  }
  const forbiddenRemoteFallbacks = [
    'cdn.jsdelivr.net',
    'githack.com',
    'raw.githubusercontent.com',
  ];
  for (const marker of forbiddenRemoteFallbacks) {
    if (sw.includes(marker))
      missing.push(`public/sw.js remote fallback forbidden: ${marker}`);
  }
}

if (missing.length || empty.length) {
  if (missing.length)
    console.error(
      `Missing resources in ${target}/:\n- ${missing.join('\n- ')}`
    );
  if (empty.length)
    console.error(`Empty resources in ${target}/:\n- ${empty.join('\n- ')}`);
  process.exit(1);
}

console.log(
  `Local resource health check passed (${target}/, ${REQUIRED_ASSETS.length} assets).`
);
