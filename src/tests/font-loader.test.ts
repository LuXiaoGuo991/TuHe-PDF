import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';

import {
  getFontAssetFileName,
  languageToFontFamily,
} from '../js/config/font-mappings';
import { resolveFontUrl } from '../js/utils/font-loader';

describe('font-loader', () => {
  it('uses same-origin defaults for Chinese OCR and its English fallback font', () => {
    expect(resolveFontUrl('Noto Sans SC', {})).toBe(
      '/wasm/ocr/fonts/NotoSansCJKsc-Regular.otf'
    );
    expect(resolveFontUrl('Noto Sans', {})).toBe(
      '/wasm/ocr/fonts/NotoSans-Regular.ttf'
    );
  });

  it('ignores a configured font URL and keeps fonts same-origin', () => {
    expect(
      resolveFontUrl('Noto Sans TC', {
        VITE_OCR_FONT_BASE_URL: 'https://internal.example.com/wasm/ocr/fonts/',
      })
    ).toBe('/wasm/ocr/fonts/NotoSansCJKsc-Regular.otf');
  });

  it('rejects fonts that are not bundled instead of returning a Latin font', () => {
    expect(() => getFontAssetFileName('Noto Naskh Arabic')).toThrow(
      '未打包 OCR 字体'
    );
  });

  it.each([
    ['chi_sim', '简体中文'],
    ['chi_tra', '繁體中文'],
    ['jpn', '日本語かなカナ'],
    ['kor', '한국어'],
    ['eng', 'English'],
  ])('embeds real glyphs for bundled OCR language %s', (language, text) => {
    const filename = getFontAssetFileName(languageToFontFamily[language]);
    const font = fontkit.create(
      readFileSync(path.join(process.cwd(), 'public/wasm/ocr/fonts', filename))
    );
    for (const character of text) {
      expect(font.glyphForCodePoint(character.codePointAt(0)!).id).not.toBe(0);
    }
  });

  it('derives the bundled font asset file name from the default font URL', () => {
    expect(getFontAssetFileName('Noto Sans SC')).toBe(
      'NotoSansCJKsc-Regular.otf'
    );
  });
});
