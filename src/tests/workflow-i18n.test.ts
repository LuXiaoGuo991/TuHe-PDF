import { afterEach, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import enCommon from '../../public/locales/en/common.json';
import enTools from '../../public/locales/en/tools.json';
import zhCommon from '../../public/locales/zh/common.json';
import zhTools from '../../public/locales/zh/tools.json';

const { pendingReads, createEditor } = vi.hoisted(() => ({
  pendingReads: [] as Array<{
    language: string;
    namespace: string;
    complete: (error: null, resource: unknown) => void;
  }>,
  createEditor: vi.fn(async () => ({
    editor: { addPipe: vi.fn(), getNodes: vi.fn(() => []) },
    area: { addPipe: vi.fn() },
    engine: {},
  })),
}));

vi.mock('i18next-http-backend', () => ({
  default: class DelayedBackend {
    static type = 'backend';
    read(
      language: string,
      namespace: string,
      complete: (error: null, resource: unknown) => void
    ) {
      pendingReads.push({ language, namespace, complete });
    }
  },
}));
vi.mock('@/js/ui.js', () => ({ showAlert: vi.fn() }));
vi.mock('@/js/workflow/editor', () => ({
  createWorkflowEditor: createEditor,
  updateNodeDisplay: vi.fn(),
}));
vi.mock('@/js/workflow/engine', () => ({ executeWorkflow: vi.fn() }));
vi.mock('@/js/workflow/nodes', () => {
  const merge = {
    label: 'Merge PDFs',
    toolPageId: 'merge-pdf',
    icon: 'ph-files',
  };
  return {
    nodeRegistry: { MergePDFNode: merge },
    getNodesByCategory: () => ({ 'Organize & Manage': [merge] }),
  };
});
vi.mock('@/js/workflow/serialization', () => ({}));
vi.mock('@/js/utils/tesseract-language-availability.js', () => ({}));
vi.mock('@/js/config/tesseract-languages.js', () => ({}));
vi.mock('@/js/utils/disabled-tools.js', () => ({
  isToolDisabled: () => false,
}));
vi.mock('@/js/utils/image-input-utils.js', () => ({ IMAGE_ACCEPT: '' }));
vi.mock('@/js/utils/tool-task-state.js', () => ({ registerToolTask: vi.fn() }));

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it('waits for shared language loading before building searchable workflow nodes', async () => {
  localStorage.setItem('i18nextLng', 'zh');
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
  document.body.innerHTML = `
    <div id="rete-container"></div>
    <div id="toolbox-categories"></div>
    <input id="node-search" />
  `;
  const initialize = vi.spyOn(i18next, 'init');
  await import('@/js/logic/pdf-workflow-page');
  const { initI18n } = await import('@/js/i18n/i18n');
  const mainInitialization = initI18n();

  await vi.waitFor(() => expect(pendingReads).toHaveLength(4));
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(createEditor).not.toHaveBeenCalled();
  expect(document.querySelector('.toolbox-node-item')).toBeNull();

  const resources: Record<string, Record<string, unknown>> = {
    en: { common: enCommon, tools: enTools },
    zh: { common: zhCommon, tools: zhTools },
  };
  for (const request of pendingReads) {
    request.complete(null, resources[request.language][request.namespace]);
  }
  await mainInitialization;
  await vi.waitFor(() => {
    expect(document.querySelector('.toolbox-node-item')?.textContent).toBe(
      '合并 PDF'
    );
  });

  const search = document.getElementById('node-search') as HTMLInputElement;
  search.value = '合并';
  search.dispatchEvent(new Event('input'));
  expect(
    document.querySelector<HTMLElement>('.toolbox-node-item')?.style.display
  ).toBe('');
  expect(
    document.querySelector<HTMLElement>('.toolbox-category')?.style.display
  ).toBe('');
  expect(createEditor).toHaveBeenCalledTimes(1);
  await initI18n();
  expect(initialize).toHaveBeenCalledTimes(1);
});
