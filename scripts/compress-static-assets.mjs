#!/usr/bin/env node
/**
 * 在完整构建结束后为 dist 中的静态资源生成预压缩副本，配合 nginx
 * gzip_static 提供首包更小的下载。必须在文档、i18n 和 sitemap 生成之后执行，
 * 确保压缩内容与最终文件一致。
 *
 * 模式（环境变量 COMPRESSION_MODE 或第一个参数）：
 *   gz  — 仅 gzip，保留原文件（默认，生产用；nginx 无 brotli 模块，.br 不会被使用）
 *   g   — 仅 gzip，删除原文件（需要 nginx `gzip_static always` 或前置 CDN）
 *   b   — 仅 brotli，删除原文件（需要启用了 ngx_brotli 的服务器或前置 CDN）
 *   o   — 不压缩，删除由原文件生成的 .gz/.br 副本
 *   all — 同时生成 .gz 与 .br，保留原文件（CDN/边缘分发场景）
 */
import {
  createReadStream,
  createWriteStream,
  existsSync,
  readdirSync,
  statSync,
  unlinkSync,
} from 'fs';
import { join, extname } from 'path';
import { createBrotliCompress, createGzip, constants } from 'zlib';
import { pipeline } from 'stream/promises';

const DIST_DIR = './dist';

const EXTENSIONS_TO_COMPRESS = [
  '.js',
  '.mjs',
  '.json',
  '.css',
  '.html',
  '.wasm',
  '.whl',
  '.data',
  '.zip',
  '.otf',
  '.ttf',
];

const MIN_SIZE = 1024;

const mode = process.env.COMPRESSION_MODE || process.argv[2] || 'gz';

const VALID_MODES = ['gz', 'g', 'b', 'o', 'all'];
if (!VALID_MODES.includes(mode)) {
  console.error(`❌ Invalid compression mode: ${mode}`);
  console.error(
    `   Valid modes: gz (gzip, keeps originals), g (gzip only), b (brotli only), o (original only), all (all formats)`
  );
  process.exit(1);
}

console.log(`🔧 Compression mode: ${mode}`);
console.log(`   ${getModeDescription(mode)}\n`);

function getModeDescription(mode) {
  const descriptions = {
    gz: 'gzip ONLY, keeps originals (default; works with nginx gzip_static on)',
    g: 'gzip ONLY (keeps .gz, deletes originals and .br)',
    b: 'brotli ONLY (keeps .br, deletes originals and .gz)',
    o: 'original ONLY (keeps originals, deletes generated .gz and .br siblings)',
    all: 'ALL formats (keeps .gz, .br, and originals)',
  };
  return descriptions[mode];
}

function getAllFiles(dir, files = []) {
  const entries = readdirSync(dir);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      getAllFiles(fullPath, files);
    } else {
      files.push(fullPath);
    }
  }

  return files;
}

/**
 * Compress a file with Brotli (level 11)
 */
async function compressBrotli(inputPath, outputPath) {
  const brotli = createBrotliCompress({
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_GENERIC,
    },
  });

  await pipeline(
    createReadStream(inputPath),
    brotli,
    createWriteStream(outputPath)
  );
}

/**
 * Compress a file with gzip (level 9)
 */
async function compressGzip(inputPath, outputPath) {
  const gzip = createGzip({ level: 9 });

  await pipeline(
    createReadStream(inputPath),
    gzip,
    createWriteStream(outputPath)
  );
}

function deleteCompressedFiles() {
  console.log('🗑️  Deleting generated compressed files...\n');
  const allFiles = getAllFiles(DIST_DIR);
  let deletedCount = 0;

  for (const file of allFiles) {
    if (!file.endsWith('.br') && !file.endsWith('.gz')) continue;
    const originalPath = file.slice(0, file.lastIndexOf('.'));
    if (!existsSync(originalPath)) continue;
    unlinkSync(file);
    deletedCount++;
    console.log(`   Deleted: ${file}`);
  }

  console.log(`\n✅ Deleted ${deletedCount} compressed files\n`);
}

/**
 * Delete original files (keep only compressed versions)
 */
function deleteOriginalFiles(filePaths, extension) {
  console.log(`🗑️  Deleting original files (keeping only ${extension})...\n`);
  let deletedCount = 0;

  for (const file of filePaths) {
    if (!existsSync(`${file}${extension}`)) {
      console.warn(`   ⚠️  Keeping ${file}: ${extension} was not generated`);
      continue;
    }
    try {
      unlinkSync(file);
      deletedCount++;
      console.log(`   Deleted: ${file}`);
    } catch (error) {
      console.error(`   ⚠️  Failed to delete ${file}: ${error.message}`);
    }
  }

  console.log(`\n✅ Deleted ${deletedCount} original files\n`);
}

/**
 * Delete specific compressed format
 */
function deleteCompressedFormat(filePaths, extension) {
  console.log(`🗑️  Deleting generated ${extension} files...\n`);
  let deletedCount = 0;

  for (const file of filePaths) {
    const compressedPath = `${file}${extension}`;
    if (!existsSync(compressedPath)) continue;
    unlinkSync(compressedPath);
    deletedCount++;
    console.log(`   Deleted: ${compressedPath}`);
  }

  console.log(`\n✅ Deleted ${deletedCount} ${extension} files\n`);
}

async function compressStaticAssets() {
  if (mode === 'o') {
    deleteCompressedFiles();
    return;
  }

  console.log('🔍 Scanning for static assets to compress...\n');

  const allFiles = getAllFiles(DIST_DIR);
  const filesToCompress = allFiles.filter((file) => {
    const ext = extname(file);
    const stat = statSync(file);

    if (file.endsWith('.br') || file.endsWith('.gz')) {
      return false;
    }
    return EXTENSIONS_TO_COMPRESS.includes(ext) && stat.size >= MIN_SIZE;
  });

  console.log(`📦 Found ${filesToCompress.length} files to compress\n`);

  let processedCount = 0;
  const shouldCompressBrotli = mode === 'b' || mode === 'all';
  const shouldCompressGzip = mode === 'g' || mode === 'gz' || mode === 'all';

  for (const file of filesToCompress) {
    const stat = statSync(file);
    const sizeMB = (stat.size / (1024 * 1024)).toFixed(2);

    try {
      let brotliStat, gzipStat;

      if (shouldCompressBrotli) {
        await compressBrotli(file, `${file}.br`);
        brotliStat = statSync(`${file}.br`);
        // 压不小就别发：nginx gzip_static / brotli 会优先发送兄弟文件，
        // 保留比原文件更大的压缩副本只会增加下载量与镜像体积。
        if (brotliStat.size >= stat.size) {
          unlinkSync(`${file}.br`);
          brotliStat = null;
        }
      }
      if (shouldCompressGzip) {
        await compressGzip(file, `${file}.gz`);
        gzipStat = statSync(`${file}.gz`);
        if (gzipStat.size >= stat.size) {
          unlinkSync(`${file}.gz`);
          gzipStat = null;
        }
      }

      processedCount++;
      console.log(`✅ ${file}`);
      console.log(`   Original: ${sizeMB} MB`);

      if (brotliStat) {
        const brotliSizeMB = (brotliStat.size / (1024 * 1024)).toFixed(2);
        console.log(
          `   Brotli:   ${brotliSizeMB} MB (${((brotliStat.size / stat.size) * 100).toFixed(1)}%)`
        );
      }

      if (gzipStat) {
        const gzipSizeMB = (gzipStat.size / (1024 * 1024)).toFixed(2);
        console.log(
          `   Gzip:     ${gzipSizeMB} MB (${((gzipStat.size / stat.size) * 100).toFixed(1)}%)`
        );
      }

      console.log('');
    } catch (error) {
      console.error(`❌ Failed to compress ${file}:`, error.message);
    }
  }

  console.log(
    `\n🎉 Compressed ${processedCount}/${filesToCompress.length} files successfully!\n`
  );

  if (mode === 'g') {
    deleteCompressedFormat(filesToCompress, '.br');
    deleteOriginalFiles(filesToCompress, '.gz');
  } else if (mode === 'b') {
    deleteCompressedFormat(filesToCompress, '.gz');
    deleteOriginalFiles(filesToCompress, '.br');
  }
}

compressStaticAssets().catch((err) => {
  console.error('❌ Compression failed:', err);
  process.exit(1);
});
