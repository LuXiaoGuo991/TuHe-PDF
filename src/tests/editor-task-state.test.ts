import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  decrypt: vi.fn<(files: File[]) => Promise<File[]>>(),
  openDocument: vi.fn(),
  opened: undefined as
    | ((data: { id: string; name: string }) => void)
    | undefined,
  closed: undefined as ((data: { id: string }) => void) | undefined,
}));

vi.mock('lucide', () => ({ createIcons: vi.fn(), icons: {} }));
vi.mock('../js/i18n/i18n', () => ({ t: (key: string) => key }));
vi.mock('../js/utils/helpers.js', () => ({
  formatBytes: () => '3 B',
  downloadFile: vi.fn(),
}));
vi.mock('../js/utils/disabled-tools.js', () => ({
  getEditorDisabledCategories: (): string[] => [],
}));
vi.mock('../js/utils/password-prompt.js', () => ({
  batchDecryptIfNeeded: fixture.decrypt,
}));
vi.mock('../js/ui.js', () => ({
  showAlert: vi.fn(),
  showLoader: () =>
    document.getElementById('loader-modal')!.classList.remove('hidden'),
  hideLoader: () =>
    document.getElementById('loader-modal')!.classList.add('hidden'),
}));
vi.mock('embedpdf-snippet', () => ({
  default: {
    init: () => ({
      registry: Promise.resolve({
        getPlugin: () => ({
          provides: () => ({
            onDocumentOpened: (callback: typeof fixture.opened) => {
              fixture.opened = callback;
            },
            onDocumentClosed: (callback: typeof fixture.closed) => {
              fixture.closed = callback;
            },
            openDocumentBuffer: fixture.openDocument,
          }),
        }),
      }),
    }),
  },
}));

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  fixture.decrypt.mockImplementation(async (files) => files);
  fixture.opened = undefined;
  fixture.closed = undefined;
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  document.body.innerHTML = `
    <input id="file-input" type="file" />
    <div id="loader-modal" class="hidden"></div>
    <div id="embed-pdf-wrapper" class="hidden"><div id="embed-pdf-container"></div></div>
    <div id="file-display-area"></div>
  `;
  await import('../js/logic/edit-pdf-page');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, '__tuheBusy');
});

function upload(name = 'document.pdf') {
  const file = new File(['pdf'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new ArrayBuffer(3),
  });
  const input = document.getElementById('file-input') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change'));
  return file;
}

const busy = () => Reflect.get(window, '__tuheBusy');

it('protects a pending password prompt and releases a cancelled upload', async () => {
  let finish!: (files: File[]) => void;
  fixture.decrypt.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  expect(busy()).toBe(false);
  upload();
  expect(
    document.getElementById('loader-modal')!.classList.contains('hidden')
  ).toBe(true);
  expect(busy()).toBe(true);
  finish([]);
  await vi.waitFor(() => expect(busy()).toBe(false));
  expect(fixture.openDocument).not.toHaveBeenCalled();
});

it('protects accepted documents until asynchronous open and close finish', async () => {
  upload();
  await vi.waitFor(() => expect(fixture.openDocument).toHaveBeenCalledOnce());
  expect(
    document.getElementById('loader-modal')!.classList.contains('hidden')
  ).toBe(true);
  expect(busy()).toBe(true);
  fixture.opened!({
    id: 'doc-1',
    name: fixture.openDocument.mock.calls[0][0].name,
  });
  expect(document.querySelector('[data-pending-name]')).toBeNull();
  expect(busy()).toBe(true);
  fixture.closed!({ id: 'doc-1' });
  expect(busy()).toBe(false);
});

it('releases a pending document removed before its open event arrives', async () => {
  upload();
  await vi.waitFor(() => expect(fixture.openDocument).toHaveBeenCalledOnce());
  document.querySelector<HTMLButtonElement>('[data-remove-btn]')!.click();
  expect(busy()).toBe(false);
});

it('retains another pending upload when the last open document closes', async () => {
  upload('first.pdf');
  await vi.waitFor(() => expect(fixture.openDocument).toHaveBeenCalledTimes(1));
  fixture.opened!({
    id: 'doc-1',
    name: fixture.openDocument.mock.calls[0][0].name,
  });
  upload('second.pdf');
  await vi.waitFor(() => expect(fixture.openDocument).toHaveBeenCalledTimes(2));
  fixture.closed!({ id: 'doc-1' });
  expect(document.querySelector('[data-pending-name]')).not.toBeNull();
  expect(busy()).toBe(true);
  fixture.opened!({
    id: 'doc-2',
    name: fixture.openDocument.mock.calls[1][0].name,
  });
  fixture.closed!({ id: 'doc-2' });
  expect(busy()).toBe(false);
});
