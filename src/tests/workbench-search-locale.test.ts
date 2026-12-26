import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initWorkbench } from '../js/workbench';

vi.mock('lucide', () => ({ createIcons: vi.fn(), icons: {} }));
vi.mock('@phosphor-icons/web/regular', () => ({}));
vi.mock('../js/i18n/language-switcher.js', () => ({
  createLanguageSwitcher: () => document.createElement('div'),
}));

const zhTools = {
  mergePdf: { name: '合并 PDF', subtitle: '将多个 PDF 合并为一个文件' },
  categories: { popularTools: '热门工具' },
};

function setupSearchWorkbench() {
  document.body.innerHTML = `
    <div id="tool-rail"><div id="rail-categories"></div></div>
    <button id="rail-toggle"></button>
    <div id="tab-bar"><div id="tab-list"></div></div>
    <div id="tab-panels"></div>
    <section id="tuhe-home"><div class="tuhe-search"><input id="home-tool-search"></div></section>`;
  initWorkbench({
    categories: [
      {
        name: 'Popular Tools',
        tools: [
          {
            id: 'merge-pdf',
            name: 'Merge PDF',
            subtitle: 'Combine PDFs into one file',
            icon: 'ph-file',
            href: '/merge-pdf.html',
          },
        ],
      },
    ],
    categoryTranslationKeys: {
      'Popular Tools': 'tools:categories.popularTools',
    },
    toolTranslationKeys: { 'Merge PDF': 'tools:mergePdf' },
    t: (key) => {
      if (key === 'tools:mergePdf.name') return 'Merge PDF';
      if (key === 'tools:mergePdf.subtitle')
        return 'Combine PDFs into one file';
      if (key === 'tools:categories.popularTools') return 'Popular Tools';
      return key;
    },
    isToolDisabled: () => false,
  });
}

describe('home search other-locale loading', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  });

  it('uses the active document language rather than a stale localStorage value', async () => {
    document.documentElement.lang = 'en';
    localStorage.setItem('i18nextLng', 'zh');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => zhTools,
    });
    vi.stubGlobal('fetch', fetchMock);
    setupSearchWorkbench();

    const input = document.getElementById(
      'home-tool-search'
    ) as HTMLInputElement;
    input.value = '合并';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(
        document.querySelector('.tuhe-search-option-name')?.textContent
      ).toBe('Merge PDF');
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/locales/zh/tools.json');
  });

  it('retries loading the other locale after a failed fetch on subsequent input', async () => {
    document.documentElement.lang = 'en';
    localStorage.setItem('i18nextLng', 'en');
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('network offline'))
      .mockResolvedValueOnce({ ok: true, json: async () => zhTools });
    vi.stubGlobal('fetch', fetchMock);
    setupSearchWorkbench();

    const input = document.getElementById(
      'home-tool-search'
    ) as HTMLInputElement;
    input.value = '合并';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.querySelector('.tuhe-search-empty')).not.toBeNull();

    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(
        document.querySelector('.tuhe-search-option-name')?.textContent
      ).toBe('Merge PDF');
    });
  });
});
