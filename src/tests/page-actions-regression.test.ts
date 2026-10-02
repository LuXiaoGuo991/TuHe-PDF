import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';

const fixture = vi.hoisted(() => ({
  bytes: new Uint8Array(),
  onSortEnd: null as
    | null
    | ((event: { oldIndex: number; newIndex: number }) => void),
  download: vi.fn(),
}));

vi.mock('lucide', () => ({ createIcons: vi.fn(), icons: {} }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }));
vi.mock('sortablejs', () => ({
  default: {
    create: vi.fn((_element, options) => {
      fixture.onSortEnd = options.onEnd;
      return { destroy: vi.fn() };
    }),
  },
}));
vi.mock('../js/i18n/i18n', () => ({ t: (key: string) => key }));
vi.mock('../js/ui', () => ({
  showAlert: vi.fn(),
  showLoader: vi.fn(),
  hideLoader: vi.fn(),
}));
vi.mock('../js/utils/helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../js/utils/helpers')>()),
  downloadFile: fixture.download,
  getPDFDocument: () => ({ promise: Promise.resolve({ numPages: 4 }) }),
}));
vi.mock('../js/utils/password-prompt', () => ({
  loadPdfWithPasswordPrompt: async (file: File) => ({
    file,
    bytes: fixture.bytes,
    pdf: {
      destroy: vi.fn(),
      getPage: async () => ({
        getViewport: () => ({ width: 100, height: 150 }),
        render: () => ({ promise: Promise.resolve() }),
      }),
    },
  }),
}));
vi.mock('../js/utils/load-pdf-document', () => ({
  loadPdfDocument: (bytes: Uint8Array | ArrayBuffer) => PDFDocument.load(bytes),
}));
vi.mock('../js/logic/repair-pdf', () => ({
  repairPdfFile: async () => fixture.bytes,
}));
vi.mock('../js/utils/render-utils', () => ({
  cleanupLazyRendering: vi.fn(),
  renderPageToCanvas: vi.fn(),
  renderPagesProgressively: async (
    pdf: { numPages: number },
    container: HTMLElement,
    createCard: (canvas: HTMLCanvasElement, page: number) => HTMLElement
  ) => {
    for (let page = 1; page <= pdf.numPages; page++) {
      container.appendChild(createCard(document.createElement('canvas'), page));
    }
  },
}));
vi.mock('../js/utils/shortcuts-init', () => ({
  initializeGlobalShortcuts: vi.fn(),
}));
vi.mock('../js/utils/multi-tool-file-input', () => ({
  partitionIncomingFiles: (files: File[]) => ({
    pdfFiles: files,
    imageFiles: [] as File[],
    skipped: [] as string[],
  }),
}));
vi.mock('../js/utils/images-to-pdf-lib', () => ({
  convertImagesToPdfFile: vi.fn(),
}));

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  const pdf = await PDFDocument.create();
  // Page widths identify original pages in the exported PDF.
  for (const width of [101, 102, 103, 104]) pdf.addPage([width, 150]);
  fixture.bytes = new Uint8Array(await pdf.save());
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    'data:image/png;base64,'
  );
});

afterEach(() => vi.restoreAllMocks());

function upload(inputId: string): void {
  const input = document.getElementById(inputId) as HTMLInputElement;
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [
      new File([new Uint8Array(fixture.bytes)], 'four-pages.pdf', {
        type: 'application/pdf',
      }),
    ],
  });
  input.dispatchEvent(new Event('change'));
}

async function downloadedPdf(): Promise<PDFDocument> {
  await vi.waitFor(() => expect(fixture.download).toHaveBeenCalledOnce());
  const blob = fixture.download.mock.calls[0][0] as Blob;
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
  return PDFDocument.load(bytes);
}

describe('PDF multi tool page actions', () => {
  beforeEach(async () => {
    document.body.innerHTML = `
      <input id="pdf-file-input" type="file">
      <div id="upload-area"></div><div id="pages-container"></div>
      <div id="loading-overlay" class="hidden"><span id="loading-text"></span></div>
      <button id="export-pdf-btn">Export</button><button id="undo-btn">Undo</button>
    `;
    await import('../js/logic/pdf-multi-tool');
    upload('pdf-file-input');
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[data-page-id]')).toHaveLength(4);
      expect(
        document.getElementById('loading-overlay')!.classList.contains('hidden')
      ).toBe(true);
    });
  });

  const cards = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-page-id]'));
  const clickAction = (card: HTMLElement, icon: string) => {
    card
      .querySelector<HTMLElement>(`[data-lucide="${icon}"]`)!
      .closest('button')!
      .click();
  };

  it('deletes the visible first page twice and exports only original pages 3 and 4', async () => {
    clickAction(cards()[0], 'trash-2');
    clickAction(cards()[0], 'trash-2');
    expect(cards().map((card) => card.dataset.pageNumber)).toEqual(['3', '4']);
    document.getElementById('export-pdf-btn')!.click();
    expect(
      (await downloadedPdf()).getPages().map((page) => page.getWidth())
    ).toEqual([103, 104]);
  });

  it('keeps delete and rotate actions attached to their page after dragging', async () => {
    const container = document.getElementById('pages-container')!;
    const movedCard = cards()[3];
    container.insertBefore(movedCard, container.firstChild);
    fixture.onSortEnd!({ oldIndex: 3, newIndex: 0 });
    expect(cards().map((card) => card.dataset.pageNumber)).toEqual([
      '4',
      '1',
      '2',
      '3',
    ]);
    clickAction(cards()[1], 'rotate-cw');
    clickAction(movedCard, 'trash-2');
    document.getElementById('export-pdf-btn')!.click();
    const pages = (await downloadedPdf()).getPages();
    expect(pages.map((page) => page.getWidth())).toEqual([101, 102, 103]);
    expect(pages.map((page) => page.getRotation().angle)).toEqual([90, 0, 0]);
  });

  it('rebinds remaining actions after duplication and undo', async () => {
    clickAction(cards()[0], 'copy');
    expect(cards().map((card) => card.dataset.pageNumber)).toEqual([
      '1',
      '1',
      '2',
      '3',
      '4',
    ]);
    clickAction(cards()[2], 'trash-2');
    document.getElementById('undo-btn')!.click();
    clickAction(cards()[2], 'trash-2');
    document.getElementById('export-pdf-btn')!.click();
    expect(
      (await downloadedPdf()).getPages().map((page) => page.getWidth())
    ).toEqual([101, 101, 103, 104]);
  });
});

describe('delete pages preview selection', () => {
  beforeEach(async () => {
    document.body.innerHTML = `
      <input id="file-input" type="file"><div id="drop-zone"></div>
      <input id="pages-to-delete"><div id="delete-pages-preview"></div>
      <button id="process-btn">Delete</button>
    `;
    await import('../js/logic/delete-pages-page');
    upload('file-input');
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-page]')).toHaveLength(4)
    );
  });

  const visibleOverlays = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-delete-overlay]:not(.hidden)'
      )
    ).map((overlay) => overlay.parentElement!.dataset.page);

  it('shows and clears clicked selections, then deletes the marked page', async () => {
    const second = document.querySelector<HTMLElement>('[data-page="2"]')!;
    second.click();
    expect(visibleOverlays()).toEqual(['2']);
    expect(
      (document.getElementById('pages-to-delete') as HTMLInputElement).value
    ).toBe('2');
    second.click();
    expect(visibleOverlays()).toEqual([]);
    second.click();
    document.getElementById('process-btn')!.click();
    expect(
      (await downloadedPdf()).getPages().map((page) => page.getWidth())
    ).toEqual([101, 103, 104]);
  });

  it('updates overlays to match typed page ranges and removes previous selections', async () => {
    const input = document.getElementById(
      'pages-to-delete'
    ) as HTMLInputElement;
    input.value = '1-2';
    input.dispatchEvent(new Event('input'));
    expect(visibleOverlays()).toEqual(['1', '2']);
    input.value = '3';
    input.dispatchEvent(new Event('input'));
    expect(visibleOverlays()).toEqual(['3']);
    document.getElementById('process-btn')!.click();
    expect(
      (await downloadedPdf()).getPages().map((page) => page.getWidth())
    ).toEqual([101, 102, 104]);
  });
});
