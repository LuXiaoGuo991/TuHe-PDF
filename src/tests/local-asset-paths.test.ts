import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../js/i18n/i18n', () => ({ t: (key: string) => key }));

afterEach(() => vi.unstubAllEnvs());

describe('local engine paths', () => {
  it.each(['/', '/pdf/'])(
    'keeps every processing resource under BASE_URL=%s',
    async (base) => {
      vi.stubEnv('BASE_URL', base);
      vi.resetModules();
      const { WasmProvider } = await import('../js/utils/wasm-provider');
      const { resolveTesseractAssetConfig } =
        await import('../js/utils/tesseract-runtime');
      const { resolveFontUrl } = await import('../js/utils/font-loader');

      expect(WasmProvider.getAllProviders()).toEqual({
        pymupdf: `${base}wasm/pymupdf/`,
        ghostscript: `${base}wasm/ghostscript/`,
        cpdf: `${base}wasm/cpdf/`,
      });
      expect(resolveTesseractAssetConfig()).toEqual({
        workerPath: `${base}wasm/tesseract/worker.min.js`,
        corePath: `${base}wasm/tesseract/core`,
        langPath: `${base}wasm/tesseract/lang`,
      });
      expect(resolveFontUrl('Noto Sans TC')).toBe(
        `${base}wasm/ocr/fonts/NotoSansCJKsc-Regular.otf`
      );
      expect(resolveFontUrl('Noto Sans')).toBe(
        `${base}wasm/ocr/fonts/NotoSans-Regular.ttf`
      );
    }
  );
});
